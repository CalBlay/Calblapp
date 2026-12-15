import { NextRequest, NextResponse } from 'next/server'
import { firestoreAdmin as db } from '@/lib/firebaseAdmin'
import { PREPARATION_UI_PATH } from '@/lib/logistics/preparationPermissions'
import { requireAuth } from '@/lib/server/apiAuth'
import { canEditUiPath } from '@/lib/server/permissions'
import { buildPreparationDayId } from '@/lib/logistics/preparationDays'

export const runtime = 'nodejs'
const isIsoDate = (value?: string | null) => /^20\d{2}-\d{2}-\d{2}$/.test(String(value ?? '').trim())
const isTime = (value?: string | null) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value ?? '').trim())

type UpdateItem = {
  id: string
  isNew?: boolean
  sourceCollection?: 'stage_verd' | 'logistics_preparation_services'
  planningMode?: 'event' | 'service' | 'day'
  upsert?: boolean
  PreparacioData?: string
  PreparacioHora?: string
  EventCode?: string
  NomEvent?: string
  PreparacioNomEvent?: string
  PreparacioObservacions?: string
  NumPax?: string | number | null
  Ubicacio?: string
  DataInici?: string
  ParentEventId?: string
  ServiceName?: string
}

function normalizeUpdates(body: unknown): UpdateItem[] {
  if (Array.isArray(body)) return body as UpdateItem[]
  if (body && typeof body === 'object' && Array.isArray((body as { updates?: UpdateItem[] }).updates)) {
    return (body as { updates: UpdateItem[] }).updates
  }
  if (body && typeof body === 'object') return [body as UpdateItem]
  return []
}

function trimOrEmpty(value: unknown) {
  return String(value ?? '').trim()
}

function targetCollection(item: UpdateItem) {
  return item.sourceCollection === 'logistics_preparation_services'
    ? 'logistics_preparation_services'
    : 'stage_verd'
}

function protectManualField(
  updateFields: Record<string, string | number | null | boolean>,
  field: string,
  value: string | number | null
) {
  updateFields[`manualOverrides.${field}`] = true
  updateFields[`manualOverrideValues.${field}`] = value
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth()
    if (!auth.ok) return auth.res

    const canEdit = await canEditUiPath({ user: auth.user, path: PREPARATION_UI_PATH })
    if (!canEdit) {
      return NextResponse.json({ ok: false, error: 'Sense permisos' }, { status: 403 })
    }

    const body = await req.json()
    const updates = normalizeUpdates(body)

    if (!updates.length) {
      return NextResponse.json({ ok: false, error: 'No hi ha canvis per guardar' }, { status: 400 })
    }

    const batch = db.batch()
    let applied = 0

    for (const item of updates) {
      const id = String(item?.id || '').trim()
      if (!id) {
        return NextResponse.json({ ok: false, error: 'Falta ID del document' }, { status: 400 })
      }

      const updateFields: Record<string, string | number | null | boolean> = {}

      if (item.PreparacioData !== undefined) {
        const value = trimOrEmpty(item.PreparacioData)
        if (value && !isIsoDate(value)) {
          return NextResponse.json(
            { ok: false, error: `PreparacioData invalida per ${id}` },
            { status: 400 }
          )
        }
        updateFields.PreparacioData = value
      }

      if (item.PreparacioHora !== undefined) {
        const value = trimOrEmpty(item.PreparacioHora)
        if (value && !isTime(value)) {
          return NextResponse.json(
            { ok: false, error: `PreparacioHora invalida per ${id}` },
            { status: 400 }
          )
        }
        updateFields.PreparacioHora = value
      }

      // El codi identifica l'esdeveniment d'origen i no es pot modificar
      // des de la planificació. Només s'accepta en crear una fila manual.
      if (item.isNew && item.EventCode !== undefined) {
        const value = trimOrEmpty(item.EventCode)
        updateFields.code = value
        updateFields.codeConfirmed = value !== ''
        updateFields.codeSource = value !== '' ? 'manual' : ''
        if (item.planningMode === 'service' || item.sourceCollection === 'logistics_preparation_services') {
          updateFields.ParentEventCode = value
        }
        if (targetCollection(item) === 'stage_verd') {
          protectManualField(updateFields, 'code', value)
        }
      }

      if (item.PreparacioNomEvent !== undefined) {
        updateFields.PreparacioNomEvent = trimOrEmpty(item.PreparacioNomEvent)
      }

      if (item.PreparacioObservacions !== undefined) {
        updateFields.PreparacioObservacions = trimOrEmpty(item.PreparacioObservacions)
      }

      if (item.NomEvent !== undefined) {
        const value = trimOrEmpty(item.NomEvent)
        if (item.isNew) {
          updateFields.NomEvent = value
        } else if (item.upsert) {
          updateFields.NomEvent = value
        } else {
          // Compatibilitat amb clients antics: editar el nom des de Preparació mai
          // no ha de modificar el nom global compartit amb la resta de mòduls.
          updateFields.PreparacioNomEvent = value
        }
      }

      if (item.Ubicacio !== undefined) {
        const value = trimOrEmpty(item.Ubicacio)
        updateFields.Ubicacio = value
        if (targetCollection(item) === 'stage_verd') {
          protectManualField(updateFields, 'Ubicacio', value)
        }
      }

      if (item.DataInici !== undefined) {
        const value = trimOrEmpty(item.DataInici)
        if (!value || !isIsoDate(value)) {
          return NextResponse.json(
            { ok: false, error: `DataInici invalida per ${id}` },
            { status: 400 }
          )
        }
        updateFields.DataInici = value
        updateFields.DataFi = value
        if (targetCollection(item) === 'stage_verd') {
          protectManualField(updateFields, 'DataInici', value)
          protectManualField(updateFields, 'DataFi', value)
        }
        if (item.planningMode === 'service' || item.planningMode === 'day' || item.sourceCollection === 'logistics_preparation_services') {
          updateFields.ServiceDate = value
        }
      }

      if (item.NumPax !== undefined) {
        const value = trimOrEmpty(item.NumPax)
        if (!value) {
          updateFields.NumPax = null
          if (targetCollection(item) === 'stage_verd') {
            protectManualField(updateFields, 'NumPax', null)
          }
        } else {
          const parsed = Number(value)
          if (!Number.isFinite(parsed) || parsed < 0) {
            return NextResponse.json(
              { ok: false, error: `NumPax invalid per ${id}` },
              { status: 400 }
            )
          }
          updateFields.NumPax = parsed
          if (targetCollection(item) === 'stage_verd') {
            protectManualField(updateFields, 'NumPax', parsed)
          }
        }
      }

      if (!Object.keys(updateFields).length) continue

      if (item.upsert) {
        const dataInici = trimOrEmpty(updateFields.DataInici)
        const nomEvent = trimOrEmpty(updateFields.NomEvent)
        const parentEventId = trimOrEmpty(item.ParentEventId)
        if (
          !dataInici ||
          !nomEvent ||
          !parentEventId ||
          item.planningMode !== 'day' ||
          buildPreparationDayId(parentEventId, dataInici) !== id
        ) {
          return NextResponse.json(
            { ok: false, error: `La planificacio diaria no es valida (${id})` },
            { status: 400 }
          )
        }

        const now = new Date().toISOString()
        batch.set(
          db.collection('logistics_preparation_services').doc(id),
          {
            ...updateFields,
            planningMode: 'day',
            sourceCollection: 'logistics_preparation_services',
            ParentEventId: parentEventId,
            ParentEventCode: trimOrEmpty(item.EventCode),
            ServiceName: trimOrEmpty(item.ServiceName),
            ServiceTime: '',
            updatedAt: now,
            lastWriteAt: now,
            lastWriteSource: 'logistics',
          },
          { merge: true }
        )
      } else if (item.isNew) {
        const dataInici = trimOrEmpty(updateFields.DataInici)
        const nomEvent = trimOrEmpty(updateFields.NomEvent)
        if (!dataInici || !nomEvent) {
          return NextResponse.json(
            { ok: false, error: `Les files noves necessiten NomEvent i DataInici (${id})` },
            { status: 400 }
          )
        }

        const createdId = `manual_${Date.now()}_${applied}`
        const code = trimOrEmpty(updateFields.code)
        const payload: Record<string, string | number | null | boolean> = {
          id: createdId,
          NomEvent: nomEvent,
          Servei: '',
          Comercial: '',
          LN: 'Altres',
          StageGroup: 'Confirmat',
          collection: 'stage_verd',
          origen: 'manual',
          DataInici: dataInici,
          DataFi: trimOrEmpty(updateFields.DataFi) || dataInici,
          HoraInici: '',
          HoraFi: '',
          Ubicacio: trimOrEmpty(updateFields.Ubicacio),
          NumPax: updateFields.NumPax ?? null,
          code,
          PreparacioData: trimOrEmpty(updateFields.PreparacioData),
          PreparacioHora: trimOrEmpty(updateFields.PreparacioHora),
          PreparacioObservacions: trimOrEmpty(updateFields.PreparacioObservacions),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          codeConfirmed: code !== '',
          codeSource: code !== '' ? 'manual' : '',
        }

        batch.set(db.collection('stage_verd').doc(createdId), payload)
      } else {
        const now = new Date().toISOString()
        updateFields.updatedAt = now
        updateFields.lastWriteAt = now
        updateFields.lastWriteSource = 'logistics'
        batch.update(db.collection(targetCollection(item)).doc(id), updateFields)
      }

      applied += 1
    }

    if (!applied) {
      return NextResponse.json({ ok: false, error: 'Cap canvi valid per guardar' }, { status: 400 })
    }

    await batch.commit()

    return NextResponse.json({ ok: true, updated: applied })
  } catch (err) {
    console.error('Error actualitzant preparacio logistica:', err)
    return NextResponse.json({ ok: false, error: String(err) }, { status: 500 })
  }
}
