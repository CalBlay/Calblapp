// filename: src/app/api/torns/getTorns/route.ts

import { getToken } from 'next-auth/jwt'
import { NextRequest } from 'next/server'
import { fetchAllTorns, type Torn } from '@/services/tornsService'
import type { NormalizedWorker } from '@/utils/normalizeTornWorker'
import { firestoreAdmin as db } from '@/lib/firebaseAdmin'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const norm = (s?: string | null): string =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

function isISO(s: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s)
}

function clampISO(s: string): string {
  if (!isISO(s)) return ''
  const y = Number(s.slice(0, 4))
  return y >= 2000 && y <= 2100 ? s : ''
}

function ensureOrdered(a: string, b: string): [string, string] {
  if (!a || !b) return ['', '']
  return a <= b ? [a, b] : [b, a]
}

const TORNS_CAP_DEPARTMENTS = new Set(['logistica', 'cuina', 'serveis'])

type TokenLike = {
  sub?: string
  role?: string
  department?: string
  name?: string
  user?: {
    id?: string
    role?: string
    department?: string
    name?: string
  }
}

type ApiTorn = {
  id: string
  quadrantId?: string | null
  code?: string
  eventId: string
  eventName: string
  date: string
  dayNote?: string
  phaseLabel?: string
  time?: string
  arrivalTime?: string
  location?: string
  meetingPoint?: string
  department: string
  workerId?: string
  workerName?: string
  workerRole?: 'responsable' | 'conductor' | 'treballador' | null
  workerIsJamonero?: boolean
  workerPlate?: string
  startTime?: string
  endTime?: string
  vestimentModel?: string
  /** Des de `stage_verd` (mateix origen que el llistat d’esdeveniments) */
  fincaId?: string | null
  fincaCode?: string | null
  __rawWorkers?: NormalizedWorker[]
}

type FincaFields = { fincaId: string | null; fincaCode: string | null }

/** Llegeix FincaId / FincaCode dels documents d’agenda confirmada. */
async function fincaFieldsByStageVerdIds(eventIds: string[]): Promise<Map<string, FincaFields>> {
  const out = new Map<string, FincaFields>()
  const unique = [...new Set(eventIds.map((id) => String(id || '').trim()).filter(Boolean))]
  const CHUNK = 30

  for (let i = 0; i < unique.length; i += CHUNK) {
    const chunk = unique.slice(i, i + CHUNK)
    const refs = chunk.map((id) => db.collection('stage_verd').doc(id))
    const snaps = await db.getAll(...refs)
    for (let j = 0; j < chunk.length; j++) {
      const id = chunk[j]
      const snap = snaps[j]
      if (!snap.exists) continue
      const d = snap.data() as Record<string, unknown>
      const rawId = d.FincaId ?? d.fincaId
      const rawCode = d.FincaCode ?? d.fincaCode
      const fincaId = rawId != null && String(rawId).trim() !== '' ? String(rawId).trim() : null
      const fincaCode = rawCode != null && String(rawCode).trim() !== '' ? String(rawCode).trim() : null
      out.set(id, { fincaId, fincaCode })
    }
  }
  return out
}

type WorkerExpanded = Torn & {
  workerId?: string
  workerName?: string
  workerRole?: string | null
  workerIsJamonero?: boolean
  workerPlate?: string
  startTime?: string
  endTime?: string
}

/**
 * GET /api/torns/getTorns
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url)
    const token = (await getToken({ req })) as TokenLike | null

    // ─────────────────────────────────────────────
    // 1. Rol i departament de sessió
    // ─────────────────────────────────────────────
    const roleRaw = norm(token?.role || token?.user?.role || '')
    const role:
      | 'Admin'
      | 'Direcció'
      | 'Cap Departament'
      | 'Treballador'
      | 'Other' =
      roleRaw.startsWith('admin')
        ? 'Admin'
        : roleRaw.includes('dire')
        ? 'Direcció'
        : roleRaw.includes('cap')
        ? 'Cap Departament'
        : roleRaw.includes('treballador') ||
          roleRaw.includes('trabajador') ||
          roleRaw.includes('worker') ||
          roleRaw.includes('empleat')
        ? 'Treballador'
        : 'Other'

    const rawDept = token?.department || token?.user?.department || ''
    const sessionDept =
      role === 'Admin' || role === 'Direcció'
        ? '' // Admin / Direcció veuen tots els departaments
        : norm(rawDept)
    if (role === 'Other') {
      return Response.json({ ok: false, error: 'Unauthorized' }, { status: 403 })
    }

    if (role === 'Cap Departament' && !TORNS_CAP_DEPARTMENTS.has(sessionDept)) {
      return Response.json({ ok: false, error: 'Unauthorized' }, { status: 403 })
    }

    const userName = String(token?.name || token?.user?.name || '')
    const userId = String(token?.sub || token?.user?.id || '')

    // ─────────────────────────────────────────────
    // 2. Rangs de dates
    // ─────────────────────────────────────────────
    const rawStart = clampISO(searchParams.get('start') || '')
    const rawEnd = clampISO(searchParams.get('end') || '')
    const [start, end] = ensureOrdered(rawStart, rawEnd)

    if (!start || !end) {
      return Response.json(
        { ok: false, error: 'Missing or invalid start/end' },
        { status: 400 }
      )
    }

    // ─────────────────────────────────────────────
    // 3. Paràmetres de filtre
    // ─────────────────────────────────────────────
    const departmentIn = searchParams.get('department') || ''
    const department = norm(departmentIn)

    const roleTypeParam =
      (searchParams.get('roleType') as
        | 'treballador'
        | 'conductor'
        | 'responsable'
        | 'all'
        | null) || null

    const workerIdParam = searchParams.get('workerId') || ''
    const workerNameParam = searchParams.get('workerName') || ''

    // ─────────────────────────────────────────────
    // 4. Obtenim els torns des del servei
    // ─────────────────────────────────────────────
    const torns = await fetchAllTorns(
      start,
      end,
      role,
      role === 'Admin' || role === 'Direcció'
        ? (department || undefined)
        : sessionDept || undefined,
      role === 'Treballador' ? userName : undefined,
      role === 'Treballador' ? userId : undefined
    )

    // ─────────────────────────────────────────────
    // 5. Construïm META (departaments + treballadors)
    // ─────────────────────────────────────────────
    const depSet = new Set<string>()
    const workerMap = new Map<string, { id?: string; name: string; role?: string }>()

    for (const t of torns) {
      if (t.department) depSet.add(t.department)

      const arr = t.__rawWorkers
      if (Array.isArray(arr)) {
        for (const w of arr) {
          const id = w.id ? String(w.id) : undefined
          const name = w.name ? String(w.name) : ''
          const roleW = w.role ? String(w.role) : undefined
          const key = id ? `id:${id}` : `name:${norm(name)}`
          if (!workerMap.has(key)) workerMap.set(key, { id, name, role: roleW })
        }
      }
    }

    const meta = {
      departments: Array.from(depSet).sort((a, b) => a.localeCompare(b, 'ca')),
      workers: Array.from(workerMap.values()).filter((w) => w.name),
    }

    // ─────────────────────────────────────────────
    // 6. Expandim per treballador (per rols no Treballador)
    // ─────────────────────────────────────────────
    let data: WorkerExpanded[] = torns

    if (role !== 'Treballador') {
      data = torns.flatMap((t: Torn) => {
        if (!Array.isArray(t.__rawWorkers) || !t.__rawWorkers.length) {
          return [
            {
              ...t,
              workerId: undefined,
              workerName: undefined,
              workerRole: null,
            } as WorkerExpanded,
          ]
        }

        return t.__rawWorkers.map((w) => {
          const obj: WorkerExpanded = {
            ...t,
            id: `${t.id}:${w.key}`,
            workerId: w.id || w.key,
            workerName: w.name,
            workerRole: w.role,
            workerIsJamonero: w.isJamonero === true,
            workerPlate: w.plate,
            startTime: w.startTime,
            endTime: w.endTime,
            meetingPoint: w.meetingPoint || t.meetingPoint,
            department: w.department || t.department,
          }
          return obj
        })
      })
    }

    // ─────────────────────────────────────────────
    // 7. Filtre per tipus de rol (treballador/conductor/responsable)
    // ─────────────────────────────────────────────
    if (roleTypeParam && roleTypeParam !== 'all') {
      const rt = norm(roleTypeParam)
      data = data.filter((t) => norm(t.workerRole || '') === rt)
    }

    // ─────────────────────────────────────────────
    // 8. Filtre per treballador (simple i robust)
    // ─────────────────────────────────────────────
    const workerSearchRaw = workerNameParam || workerIdParam
    const workerSearch = norm(workerSearchRaw || '')

    if (workerSearch) {
      data = data.filter((t) => {
        const combined = norm(`${t.workerName || ''} ${t.workerId || ''}`)
        return combined.includes(workerSearch)
      })
    }

    // ─────────────────────────────────────────────
    // 9. Mapegem a DTO per al front
    // ─────────────────────────────────────────────
    const toTimeRange = (t: WorkerExpanded): string | undefined => {
      const s = t.startTime
      const e = t.endTime
      if (s && e) return `${s} - ${e}`
      if (s) return s
      if (e) return e
      return undefined
    }

    const dto: ApiTorn[] = data.map((t) => ({
      id: String(t.id), // id de torn ja únic (event + workerKey si cal)
      quadrantId: t.quadrantId,
      code: t.code,
      eventId: t.eventId,
      eventName: t.eventName,
      date: t.date,
      dayNote: t.dayNote,
      phaseLabel: t.phaseLabel,
      time: toTimeRange(t),
      arrivalTime: t.arrivalTime,
      location: t.location,
      meetingPoint: t.meetingPoint,
      department: t.department,
      workerId: t.workerId,
      workerName: t.workerName,
      workerRole: t.workerRole as ApiTorn['workerRole'],
      workerIsJamonero: t.workerIsJamonero === true,
      workerPlate: t.workerPlate,
      startTime: t.startTime,
      endTime: t.endTime,
      vestimentModel: t.vestimentModel,
      __rawWorkers: t.__rawWorkers as NormalizedWorker[] | undefined,
    }))

    const stageIds = dto
      .map((r) => String(r.eventId || '').trim())
      .filter((id): id is string => Boolean(id))
    const fincaMap = await fincaFieldsByStageVerdIds(stageIds)

    let enriched: ApiTorn[] = dto.map((row) => {
      const key = String(row.eventId || '').trim()
      const f = key ? fincaMap.get(key) : undefined
      return {
        ...row,
        fincaId: f?.fincaId ?? null,
        fincaCode: f?.fincaCode ?? null,
      }
    })

    const codesForFallback = [
      ...new Set(
        enriched.flatMap((r) => {
          if (r.fincaId || r.fincaCode) return []
          const code = String(r.code || '').trim()
          const eid = String(r.eventId || '').trim()
          if (!code || code === eid) return []
          return [code]
        })
      ),
    ]

    if (codesForFallback.length) {
      const extra = await fincaFieldsByStageVerdIds(codesForFallback)
      enriched = enriched.map((row) => {
        if (row.fincaId || row.fincaCode) return row
        const c = String(row.code || '').trim()
        const eid = String(row.eventId || '').trim()
        if (!c || c === eid) return row
        const f = extra.get(c)
        if (!f?.fincaId && !f?.fincaCode) return row
        return { ...row, fincaId: f.fincaId, fincaCode: f.fincaCode }
      })
    }

    return Response.json({ ok: true, data: enriched, meta }, { status: 200 })
  } catch (err: unknown) {
    console.error('[api/torns/getTorns] error:', err)
    return Response.json({ ok: false, error: 'Internal Server Error' }, { status: 500 })
  }
}





