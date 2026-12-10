// ✅ file: src/app/api/calendar/manual/[id]/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { firestoreAdmin as db } from '@/lib/firebaseAdmin'
import { requireAuth } from '@/lib/server/apiAuth'
import { PERM } from '@/lib/permissionKeys'
import type { AccessUser } from '@/lib/accessControl'
import { isUiPermissionGranted } from '@/lib/server/permissions'
import {
  isAllowedCalendarManualAttachField,
  isAllowedCalendarManualCollection,
  pickCalendarManualPutFields,
} from '@/lib/calendar/calendarManualCollection'
import {
  CALENDAR_MANUAL_OVERRIDE_FIELDS,
  isManualOverrideChange,
  readManualOverrideValues,
} from '@/lib/calendar/manualOverrides'
import {
  normalizeAdaEventCode,
} from '@/services/sync/adaCodePolicy'
import {
  assertCalendarEventCodeAvailable,
  CalendarCodeConflictError,
} from '@/lib/calendar/eventCodeConflicts.server'
import { revalidateEventsListCache } from '@/lib/eventsListCache'
import { revalidateQuadrantsListCache } from '@/lib/quadrantsListCache'
import { allowedCalendarLnsForUser } from '@/lib/calendar/calendarLnPermissions.server'
import { isCalendarLnAllowed } from '@/lib/calendar/calendarLn'
import { buildPreparationResetForCalendarDateChange } from '@/lib/logistics/calendarPreparationReset'

function accessUserFromSession(user: {
  id: string
  role?: string | null
  department?: string | null
  canRespondSurveys?: boolean | null
  isDepartmentRobaLead?: boolean | null
  robaLinkedPersonnelId?: string | null
}): AccessUser & { id: string } {
  return {
    id: user.id,
    role: user.role ?? undefined,
    department: user.department ?? undefined,
    canRespondSurveys: Boolean(user.canRespondSurveys),
    isDepartmentRobaLead: Boolean(user.isDepartmentRobaLead),
    robaLinkedPersonnelId: user.robaLinkedPersonnelId ?? null,
  }
}


export const runtime = 'nodejs'

/**
 * 🟢 POST — Desa o actualitza un fitxer adjunt (file1, file2, ...)
 * Cridat des de l'AttachFileButton
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const { id } = await params

  try {
    const auth = await requireAuth()
    if (!auth.ok) return auth.res
    const ok = await isUiPermissionGranted({
      user: accessUserFromSession(auth.user),
      permission: PERM.action('/menu/calendar', 'attach:sharepoint'),
    })
    if (!ok) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = await req.json()
    const { collection = 'stage_verd', field = 'file1', url, name } = body as {
      collection?: string
      field?: string
      url?: string
      name?: string
    }

    if (!collection || !id || !url) {
      return NextResponse.json(
        { error: 'Falten camps obligatoris (collection, id, url)' },
        { status: 400 }
      )
    }

    if (!isAllowedCalendarManualCollection(collection)) {
      return NextResponse.json({ error: 'Col·lecció invàlida' }, { status: 400 })
    }

    const allowedLns = await allowedCalendarLnsForUser(auth.user.id, 'update')
    if (allowedLns !== null) {
      const eventSnap = await db.collection(collection).doc(id).get()
      if (!eventSnap.exists || !isCalendarLnAllowed(eventSnap.data()?.LN, allowedLns)) {
        return NextResponse.json(
          { error: 'No tens permisos per editar esdeveniments en aquesta línia de negoci.' },
          { status: 403 }
        )
      }
    }

    const attachField = String(field || '').trim()
    if (!isAllowedCalendarManualAttachField(attachField)) {
      return NextResponse.json({ error: 'Camp de fitxer invàlid' }, { status: 400 })
    }

    const payload: Record<string, unknown> = {
      [attachField]: url,
      updatedAt: new Date().toISOString(),
    }
    const fileName = String(name || '').trim()
    if (fileName) {
      payload[`${attachField}Name`] = fileName
    }

    await db.collection(collection).doc(id).set(payload, { merge: true })

    console.log(`✅ Fitxer ${attachField} desat correctament a ${collection}/${id}`)
    return NextResponse.json({ ok: true, field: attachField, url })
  } catch (err) {
    console.error('❌ Error POST fitxer manual:', err)
    return NextResponse.json({ error: 'Error desant fitxer' }, { status: 500 })
  }
}

/**
 * ✏️ PUT — Actualitza camps generals de l’esdeveniment
 */
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const { id } = await params

  try {
    const auth = await requireAuth()
    if (!auth.ok) return auth.res
    const ok = await isUiPermissionGranted({
      user: accessUserFromSession(auth.user),
      permission: PERM.action('/menu/calendar', 'manual:update'),
    })
    if (!ok) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = await req.json()
    const { collection, ...data } = body as Record<string, unknown>

    if (!collection || typeof collection !== 'string') {
      console.error('❌ Falta la col·lecció o és invàlida:', collection)
      return NextResponse.json({ error: 'Falta la col·lecció' }, { status: 400 })
    }

    if (!isAllowedCalendarManualCollection(collection)) {
      console.error('❌ Col·lecció invàlida:', collection)
      return NextResponse.json({ error: 'Col·lecció invàlida' }, { status: 400 })
    }

    const safeData = pickCalendarManualPutFields(data, CALENDAR_MANUAL_OVERRIDE_FIELDS)
    const allowedLns = await allowedCalendarLnsForUser(auth.user.id, 'update')

    if (Object.prototype.hasOwnProperty.call(safeData, 'code')) {
      safeData.code = normalizeAdaEventCode(String(safeData.code || ''))
    }

    const docRef = db.collection(collection).doc(id)
    const now = new Date().toISOString()
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef)
      const previous = snap.exists ? snap.data() || {} : {}
      const nextLn = Object.prototype.hasOwnProperty.call(safeData, 'LN')
        ? safeData.LN
        : previous.LN
      if (
        !isCalendarLnAllowed(previous.LN, allowedLns) ||
        !isCalendarLnAllowed(nextLn, allowedLns)
      ) {
        throw new Error('CALENDAR_LN_FORBIDDEN')
      }
      const manualOverrides: Record<string, true> = {
        ...((previous.manualOverrides && typeof previous.manualOverrides === 'object'
          ? previous.manualOverrides
          : {}) as Record<string, true>),
      }
      const manualOverrideValues: Record<string, unknown> = {
        ...readManualOverrideValues(previous),
      }
      let codeMeta: Record<string, unknown> = {}
      const preparationReset =
        collection === 'stage_verd'
          ? buildPreparationResetForCalendarDateChange(previous, safeData)
          : {}

      if (Object.prototype.hasOwnProperty.call(safeData, 'code')) {
        const prevCode = String(previous.code || '').trim()
        const nextCode = String(safeData.code || '').trim()
        if (prevCode !== nextCode) {
          await assertCalendarEventCodeAvailable({
            db,
            transaction: tx,
            code: nextCode,
            exclude: { collection, id },
          })
          codeMeta = {
            codeSource: 'manual',
            codeConfirmed: Boolean(nextCode),
          }
        }
      }

      for (const [field, value] of Object.entries(safeData)) {
        if (!CALENDAR_MANUAL_OVERRIDE_FIELDS.has(field)) continue
        if (isManualOverrideChange(field, value, previous)) {
          manualOverrides[field] = true
        }
        if (manualOverrides[field] === true) {
          manualOverrideValues[field] = value
        }
      }

      // El rang de dates és una unitat: si es toca inici o fi, protegir les dues
      // perquè Zoho no pugui deixar un DataInici original amb un DataFi manual.
      const dateTouched =
        manualOverrides.DataInici === true || manualOverrides.DataFi === true
      if (dateTouched) {
        if (Object.prototype.hasOwnProperty.call(safeData, 'DataInici')) {
          manualOverrides.DataInici = true
          manualOverrideValues.DataInici = safeData.DataInici
        }
        if (Object.prototype.hasOwnProperty.call(safeData, 'DataFi')) {
          manualOverrides.DataFi = true
          manualOverrideValues.DataFi = safeData.DataFi
        }
      }

      tx.set(
        docRef,
        {
          ...safeData,
          ...codeMeta,
          ...preparationReset,
          manualOverrides,
          manualOverrideValues,
          manualUpdatedAt: now,
          updatedAt: now,
          lastWriteSource: 'calendar-modal',
          lastWriteAt: now,
        },
        { merge: true }
      )
    })

    revalidateEventsListCache()
    revalidateQuadrantsListCache()

    console.log(`✅ Esdeveniment ${id} actualitzat correctament a ${collection}`)
    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof Error && err.message === 'CALENDAR_LN_FORBIDDEN') {
      return NextResponse.json(
        { error: 'No tens permisos per editar esdeveniments en aquesta línia de negoci.' },
        { status: 403 }
      )
    }
    if (err instanceof CalendarCodeConflictError) {
      return NextResponse.json(
        {
          error: err.message,
          reason: 'duplicate_event_code',
          code: err.code,
          conflicts: err.conflicts,
        },
        { status: 409 }
      )
    }
    console.error('❌ Error actualitzant esdeveniment:', err)
    return NextResponse.json({ error: 'Error actualitzant esdeveniment' }, { status: 500 })
  }
}

/**
 * 🗑️ DELETE — Elimina l’esdeveniment complet
 */
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await requireAuth()
    if (!auth.ok) return auth.res
    const ok = await isUiPermissionGranted({
      user: accessUserFromSession(auth.user),
      permission: PERM.action('/menu/calendar', 'manual:delete'),
    })
    if (!ok) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { id } = await params
    const url = new URL(req.url)
    const collection = url.searchParams.get('collection')

    if (!collection || !isAllowedCalendarManualCollection(collection)) {
      console.error('❌ Col·lecció invàlida o buida:', collection)
      return NextResponse.json({ error: 'Col·lecció invàlida' }, { status: 400 })
    }

    await db.collection(collection).doc(id).delete()

    console.log(`🗑️ Esdeveniment ${id} eliminat de ${collection}`)
    return NextResponse.json({ ok: true })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error eliminant esdeveniment'
    console.error('Error DELETE:', message)
    return NextResponse.json(
      { error: message },
      { status: 500 }
    )
  }
}
