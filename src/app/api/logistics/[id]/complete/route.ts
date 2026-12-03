import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { firestoreAdmin as db } from '@/lib/firebaseAdmin'
import { listPreparationWarehousesForUser } from '@/lib/logistics/preparationAccess.server'
import { normalizePreparationWarehouseMap } from '@/lib/logistics/preparationMagatzem'
import {
  isPreparationWarehouseCode,
  PREPARATION_WAREHOUSE_CODES,
} from '@/lib/logistics/preparationWarehouses'
import { normalizeRole } from '@/lib/roles'

export const runtime = 'nodejs'

const ALLOWED_ROLES = new Set([
  'admin',
  'direccio',
  'cap',
  'supervisor_logistica',
  'treballador',
])
const COLLECTIONS = ['logistics_preparation_services', 'stage_verd'] as const

async function authContext(req: NextRequest) {
  const token = await getToken({ req })
  if (!token) {
    return { error: NextResponse.json({ ok: false, error: 'No autenticat' }, { status: 401 }) }
  }

  const role = normalizeRole(String((token as { role?: string }).role || 'treballador'))
  if (!ALLOWED_ROLES.has(role)) {
    return { error: NextResponse.json({ ok: false, error: 'Sense permisos' }, { status: 403 }) }
  }

  const userId = String(token.sub || '').trim()
  const userName = String((token as { name?: string }).name || '').trim()

  return { role, userId, userName }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authContext(req)
    if ('error' in auth) return auth.error

    const { id } = await ctx.params
    const trimmedId = String(id || '').trim()
    if (!trimmedId) {
      return NextResponse.json({ ok: false, error: 'Falta ID' }, { status: 400 })
    }

    const body = (await req.json().catch(() => null)) as
      | {
          warehouse?: string
          done?: boolean
          state?: 'pending' | 'prepared' | 'not_applicable'
          reason?: string
          scope?: string
        }
      | null
    const warehouseRaw = String(body?.warehouse || '').trim().toUpperCase()
    if (!isPreparationWarehouseCode(warehouseRaw)) {
      return NextResponse.json({ ok: false, error: 'Magatzem no valid' }, { status: 400 })
    }
    const state =
      body?.state === 'pending' ||
      body?.state === 'prepared' ||
      body?.state === 'not_applicable'
        ? body.state
        : body?.done
          ? 'prepared'
          : 'pending'
    const reason = String(body?.reason || '').trim().slice(0, 500)
    const isLogisticsSupervisor = auth.role === 'supervisor_logistica'
    if (state === 'not_applicable' && !isLogisticsSupervisor) {
      return NextResponse.json(
        { ok: false, error: 'Només un supervisor de logística pot marcar No aplica' },
        { status: 403 }
      )
    }
    if (state === 'not_applicable' && reason.length < 3) {
      return NextResponse.json(
        { ok: false, error: 'Cal indicar el motiu de No aplica' },
        { status: 400 }
      )
    }

    const scope = body?.scope === 'deco' ? 'deco' : undefined
    const allowedWarehouses = await listPreparationWarehousesForUser(auth.userId, auth.role, {
      scope,
    })
    if (!allowedWarehouses.includes(warehouseRaw)) {
      return NextResponse.json(
        { ok: false, error: 'No tens permis per aquest magatzem' },
        { status: 403 }
      )
    }

    let docRef: FirebaseFirestore.DocumentReference | null = null
    let snap: FirebaseFirestore.DocumentSnapshot | null = null
    for (const collectionName of COLLECTIONS) {
      const candidate = db.collection(collectionName).doc(trimmedId)
      const candidateSnap = await candidate.get()
      if (candidateSnap.exists) {
        docRef = candidate
        snap = candidateSnap
        break
      }
    }

    if (!docRef || !snap?.exists) {
      return NextResponse.json({ ok: false, error: 'Linia no trobada' }, { status: 404 })
    }

    const currentMap = normalizePreparationWarehouseMap(snap.data()?.PreparacioMagatzems)
    if (
      currentMap[warehouseRaw]?.status === 'not_applicable' &&
      state !== 'not_applicable' &&
      !isLogisticsSupervisor
    ) {
      return NextResponse.json(
        { ok: false, error: 'Només un supervisor de logística pot retirar el No aplica' },
        { status: 403 }
      )
    }
    const nextMap = { ...currentMap }
    const nowIso = new Date().toISOString()

    if (state === 'prepared') {
      nextMap[warehouseRaw] = {
        userId: auth.userId,
        userName: auth.userName,
        at: nowIso,
        status: 'completed',
      }
    } else if (state === 'not_applicable') {
      nextMap[warehouseRaw] = {
        userId: auth.userId,
        userName: auth.userName,
        at: nowIso,
        status: 'not_applicable',
        reason,
      }
    } else {
      delete nextMap[warehouseRaw]
    }

    const completedCount = Object.keys(nextMap).length
    const legacyDone = completedCount >= PREPARATION_WAREHOUSE_CODES.length

    await docRef.update({
      PreparacioMagatzems: nextMap,
      PreparacioFeta: legacyDone,
      PreparacioFetaAt: legacyDone ? nowIso : '',
      PreparacioFetaPerUserId: legacyDone ? auth.userId : '',
      PreparacioFetaPerNom: legacyDone ? auth.userName : '',
      PreparacioConfirmada: false,
      PreparacioConfirmadaAt: '',
      PreparacioConfirmadaPerUserId: '',
      PreparacioConfirmadaPerNom: '',
      updatedAt: nowIso,
    })

    return NextResponse.json({ ok: true, warehouses: nextMap })
  } catch (error) {
    console.error('[logistics/[id]/complete] PATCH error', error)
    return NextResponse.json({ ok: false, error: 'Error actualitzant l estat' }, { status: 500 })
  }
}
