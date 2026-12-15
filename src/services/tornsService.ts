// filename: src/services/tornsService.ts

import { normalizeTornWorker, type NormalizedWorker } from '@/utils/normalizeTornWorker'
import { collectQuadrantLinePersonnel } from '@/lib/quadrantLinePersonnel'

export type Torn = {
  id: string
  /** Document concret per tancar; null indica una targeta consolidada de fase. */
  quadrantId?: string | null
  code?: string
  eventId: string
  eventName: string
  date: string
  dayNote?: string
  phaseLabel?: string
  startDate: string
  endDate: string
  startTime: string
  endTime: string
  arrivalTime?: string
  meetingPoint?: string
  location?: string
  department: string
  // Workers normalitzats
  __rawWorkers?: NormalizedWorker[]
  // Camps que omplim quan filtrem per treballador
  workerName?: string
  workerRole?: string | null
  workerIsJamonero?: boolean
  vestimentModel?: string
}

// Tipus genèric per documents de Firestore
export type FirestoreData = Record<string, unknown>

export interface RawWorker {
  id?: string
  workerId?: string
  uid?: string
  email?: string
  name?: string
  nom?: string
  displayName?: string
  startDate?: string
  endDate?: string
  serviceDate?: string
  startTime?: string
  endTime?: string
  meetingPoint?: string
  department?: string
  plate?: string
  matricula?: string
  vehiclePlate?: string
  vehicleType?: string
  groupId?: string
  isJamonero?: boolean
}

// ───────────────── Helpers bàsics ─────────────────

function toISODate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function parseAnyDateToISO(v: unknown): string {
  if (v == null || v === '') return ''
  if (typeof v === 'number' && Number.isFinite(v)) {
    const d = new Date(v)
    return isNaN(d.getTime()) ? '' : toISODate(d)
  }
  if (v instanceof Date) {
    return isNaN(v.getTime()) ? '' : toISODate(v)
  }
  if (typeof v === 'object' && v !== null && 'toDate' in v && typeof (v as { toDate: () => Date }).toDate === 'function') {
    return toISODate((v as { toDate: () => Date }).toDate())
  }
  const s = String(v).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  const d = new Date(s)
  return isNaN(d.getTime()) ? '' : toISODate(d)
}

export function splitWorkersByEffectiveDate(
  workers: NormalizedWorker[],
  fallbackDate: string
): Array<{ date: string; workers: NormalizedWorker[] }> {
  const effectiveDates = Array.from(
    new Set(
      workers
        .map((worker) => parseAnyDateToISO(worker.startDate) || fallbackDate)
        .filter(Boolean)
    )
  )
  if (effectiveDates.length === 0 && fallbackDate) effectiveDates.push(fallbackDate)

  return effectiveDates.map((date) => ({
    date,
    workers: workers.filter(
      (worker) => (parseAnyDateToISO(worker.startDate) || fallbackDate) === date
    ),
  }))
}

export function workersForServiceGroup(
  workers: NormalizedWorker[],
  groupId: string
): NormalizedWorker[] {
  return workers.filter(
    (worker) => !worker.groupId || worker.groupId === groupId
  )
}

function norm(s?: string | null): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

function canonicalEventId(value?: string | null): string {
  return String(value || '')
    .trim()
    .split('__')[0]
    .trim()
}

function tornDeduplicationKey(torn: Torn): string {
  const eventKey = canonicalEventId(torn.eventId)
    ? `event:${norm(canonicalEventId(torn.eventId))}`
    : torn.code
      ? `code:${norm(torn.code)}`
      : `doc:${torn.id}`
  const phase = norm(torn.phaseLabel || torn.dayNote)
  return [
    eventKey,
    norm(torn.department),
    torn.date || torn.startDate,
    phase,
    torn.startTime,
    torn.endTime,
    norm(torn.meetingPoint),
  ].join('|')
}

function workerDeduplicationKey(worker: NormalizedWorker): string {
  if (worker.id) return `id:${norm(worker.id)}`
  return `name:${norm(worker.name)}`
}

function mergeTornWorkers(
  current: NormalizedWorker[] | undefined,
  incoming: NormalizedWorker[] | undefined
): NormalizedWorker[] {
  const byWorker = new Map<string, NormalizedWorker>()
  const rolePriority: Record<NormalizedWorker['role'], number> = {
    responsable: 3,
    conductor: 2,
    treballador: 1,
  }

  for (const worker of [...(current || []), ...(incoming || [])]) {
    const key = workerDeduplicationKey(worker)
    if (key === 'name:') continue
    const existing = byWorker.get(key)
    if (!existing) {
      byWorker.set(key, worker)
      continue
    }
    const preferred =
      rolePriority[worker.role] > rolePriority[existing.role] ? worker : existing
    byWorker.set(key, {
      ...existing,
      ...preferred,
      id: existing.id || worker.id,
      plate: existing.plate || worker.plate,
      startTime: existing.startTime || worker.startTime,
      endTime: existing.endTime || worker.endTime,
      meetingPoint: existing.meetingPoint || worker.meetingPoint,
      isJamonero: existing.isJamonero === true || worker.isJamonero === true,
    })
  }

  return Array.from(byWorker.values())
}

/**
 * Reobrir i tornar a confirmar un quadrant pot deixar documents germans
 * equivalents. A Torns representen un únic servei i s'han de mostrar una sola
 * vegada, tot conservant el conjunt de persones dels documents coincidents.
 */
export function dedupeTorns(torns: Torn[]): Torn[] {
  const byShift = new Map<string, Torn>()

  for (const torn of torns) {
    const key = tornDeduplicationKey(torn)
    const existing = byShift.get(key)
    if (!existing) {
      byShift.set(key, { ...torn, __rawWorkers: mergeTornWorkers([], torn.__rawWorkers) })
      continue
    }
    byShift.set(key, {
      ...existing,
      quadrantId:
        existing.quadrantId && existing.quadrantId === torn.quadrantId
          ? existing.quadrantId
          : null,
      code: existing.code || torn.code,
      eventName: existing.eventName || torn.eventName,
      location: existing.location || torn.location,
      meetingPoint: existing.meetingPoint || torn.meetingPoint,
      vestimentModel: existing.vestimentModel || torn.vestimentModel,
      __rawWorkers: mergeTornWorkers(existing.__rawWorkers, torn.__rawWorkers),
    })
  }

  return Array.from(byShift.values())
}

function responsibleCardKey(torn: Torn) {
  const eventKey = canonicalEventId(torn.eventId)
    ? `event:${norm(canonicalEventId(torn.eventId))}`
    : torn.code
      ? `code:${norm(torn.code)}`
      : `doc:${torn.id}`
  return [
    eventKey,
    norm(torn.department),
    torn.date || torn.startDate,
    norm(torn.phaseLabel || torn.dayNote),
    norm(torn.workerName),
  ].join('|')
}

/**
 * El responsable representa tota la fase operativa de l'esdeveniment. Encara
 * que hi hagi diversos torns interns, veu una sola targeta amb l'interval
 * complet i fa un únic tancament de fase.
 */
export function consolidateResponsibleTorns(torns: Torn[]): Torn[] {
  const result: Torn[] = []
  const indexByKey = new Map<string, number>()

  for (const torn of torns) {
    if (norm(torn.workerRole) !== 'responsable') {
      result.push(torn)
      continue
    }

    const key = responsibleCardKey(torn)
    const existingIndex = indexByKey.get(key)
    if (existingIndex == null) {
      indexByKey.set(key, result.length)
      result.push({ ...torn })
      continue
    }

    const existing = result[existingIndex]
    const starts = [existing.startTime, torn.startTime].filter(Boolean).sort()
    const ends = [existing.endTime, torn.endTime].filter(Boolean).sort()
    result[existingIndex] = {
      ...existing,
      startTime: starts[0] || existing.startTime,
      endTime: ends.at(-1) || existing.endTime,
      quadrantId:
        existing.quadrantId && existing.quadrantId === torn.quadrantId
          ? existing.quadrantId
          : null,
      __rawWorkers: mergeTornWorkers(existing.__rawWorkers, torn.__rawWorkers),
    }
  }

  return result
}

function pad2(n: number | string): string {
  return String(n).padStart(2, '0')
}

function toTimeHHmm(v: unknown): string {
  if (v == null || v === '') return ''
  if (typeof v === 'number' && Number.isFinite(v)) {
    return `${pad2(Math.floor(v / 60))}:${pad2(Number(v) % 60)}`
  }
  if (v instanceof Date && !isNaN(v.getTime())) {
    return `${pad2(v.getHours())}:${pad2(v.getMinutes())}`
  }
  if (typeof v === 'object' && v !== null && 'toDate' in v && typeof (v as { toDate: () => Date }).toDate === 'function') {
    const d = (v as { toDate: () => Date }).toDate()
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  }
  const str = String(v)
  if (/^\d{2}:\d{2}$/.test(str)) return str
  if (/^\d{4}$/.test(str)) return `${str.slice(0, 2)}:${str.slice(2)}`
  const d = new Date(str)
  return isNaN(d.getTime())
    ? ''
    : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function isISODate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
}

function rangesOverlap(
  aStartISO: string,
  aEndISO: string,
  bStartISO: string,
  bEndISO: string
): boolean {
  if (!isISODate(aStartISO) || !isISODate(aEndISO) || !isISODate(bStartISO) || !isISODate(bEndISO))
    return false
  let aStart = new Date(`${aStartISO}T00:00:00`)
  let aEnd = new Date(`${aEndISO}T23:59:59`)
  let bStart = new Date(`${bStartISO}T00:00:00`)
  let bEnd = new Date(`${bEndISO}T23:59:59`)
  if (aStart > aEnd) [aStart, aEnd] = [aEnd, aStart]
  if (bStart > bEnd) [bStart, bEnd] = [bEnd, bStart]
  return aStart <= bEnd && bStart <= aEnd
}

// ───────────────── Mapping Firestore → Torn ─────────────────

type TornDoc = {
  eventId?: string
  code?: string
  eventName?: string
  summary?: string
  phaseLabel?: string
  phaseType?: string
  date?: string
  startDate?: string | { toDate: () => Date }
  endDate?: string | { toDate: () => Date }
  startTime?: string | number | Date | { toDate: () => Date }
  endTime?: string | number | Date | { toDate: () => Date }
  arrivalTime?: string | number | Date | { toDate: () => Date }
  meetingPoint?: string
  department?: string
  location?: string
  treballadors?: RawWorker[]
  conductors?: RawWorker[]
  responsables?: RawWorker[]
  responsable?: RawWorker
  responsableId?: string
  responsableName?: string
  groups?: Array<{
    id?: string | null
    serviceDate?: string
    meetingPoint?: string
    startTime?: string
    endTime?: string
    dateLabel?: string
  }>
  status?: string
  estat?: string
  confirmedAt?: unknown
  confirmada?: unknown
  confirmed?: unknown
  vestimentModel?: string
}

function isVisibleInTorns(data: FirestoreData): boolean {
  const st = String(data.status ?? data.estat ?? '')
    .toLowerCase()
    .trim()
  const hasMark = !!(data.confirmedAt ?? data.confirmada ?? data.confirmed)
  return (
    st === 'draft' ||
    st === 'esborrany' ||
    st === 'confirmed' ||
    st === 'confirmada' ||
    st === 'confirmat' ||
    st === 'ok' ||
    hasMark
  )
}

function mapDocToTorn(
  id: string,
  d: FirestoreData,
  fallbackDept: string | null
): Torn {
  const doc = d as TornDoc

  const eventId = String(doc?.eventId ?? doc?.code ?? '')
  const eventName = String(doc?.eventName ?? doc?.summary ?? '')
  const phaseLabel = String(doc?.phaseLabel ?? doc?.phaseType ?? '').trim() || undefined
  const startDate = parseAnyDateToISO(doc?.startDate ?? doc?.date)
  const endDate = doc?.endDate ? parseAnyDateToISO(doc.endDate) : ''
  const startTime = toTimeHHmm(doc?.startTime)
  const endTime = toTimeHHmm(doc?.endTime)
  const arrivalTime = toTimeHHmm(doc.arrivalTime)
  const meetingPoint = doc?.meetingPoint ?? ''
  const department = doc?.department
    ? norm(doc.department)
    : fallbackDept
    ? norm(fallbackDept)
    : 'sense departament'
  const location = doc?.location ? String(doc.location) : undefined
  const vestimentModelRaw = String(doc.vestimentModel ?? '').trim()
  const vestimentModel = vestimentModelRaw || undefined

  const unified: NormalizedWorker[] = []
  const rolePriority: Record<NormalizedWorker['role'], number> = {
    responsable: 3,
    conductor: 2,
    treballador: 1,
  }

  const pushUnified = (input: RawWorker | undefined, role: NormalizedWorker['role']) => {
    if (!input) return

    const normalized = normalizeTornWorker({
      ...input,
      role,
      startTime: input.startTime ?? doc.startTime,
      endTime: input.endTime ?? doc.endTime,
      meetingPoint: input.meetingPoint ?? meetingPoint,
      department,
    })

    if (!normalized.name && !normalized.id) return

    const normalizedName = norm(normalized.name)
    const existingIndex = unified.findIndex((candidate) => {
      const sameGroup = (candidate.groupId || '') === (normalized.groupId || '')
      if (!sameGroup) return false
      if (normalized.id && candidate.id && candidate.id === normalized.id) return true
      if (normalizedName && norm(candidate.name) === normalizedName) return true
      return false
    })

    if (existingIndex < 0) {
      unified.push(normalized)
      return
    }

    const existing = unified[existingIndex]
    const shouldReplaceRole = rolePriority[normalized.role] > rolePriority[existing.role]
    const merged: NormalizedWorker = shouldReplaceRole
      ? { ...existing, ...normalized, id: normalized.id || existing.id, plate: normalized.plate || existing.plate }
      : {
          ...existing,
          id: existing.id || normalized.id,
          plate: existing.plate || normalized.plate,
          startTime: existing.startTime || normalized.startTime,
          endTime: existing.endTime || normalized.endTime,
          meetingPoint: existing.meetingPoint || normalized.meetingPoint,
        }

    unified[existingIndex] = merged
  }

  for (const person of collectQuadrantLinePersonnel(d)) {
    pushUnified(person as RawWorker, person.role)
  }

  return {
    id: String(id || ''),
    quadrantId: String(id || ''),
    code: doc?.code ? String(doc.code) : undefined,
    eventId,
    eventName,
    date: startDate || endDate || '',
    dayNote: phaseLabel || undefined,
    startDate,
    endDate: endDate || startDate,
    startTime,
    endTime,
    arrivalTime,
    meetingPoint,
    location,
    department,
    phaseLabel,
    vestimentModel,
    __rawWorkers: unified,
  }
}

// ───────────────── Fetchs Firestore ─────────────────

const KNOWN_DEPARTMENTS = ['logistica', 'serveis', 'cuina']
const ASSIGNMENT_COLLECTION = 'transportAssignmentsV2'
const ACTIVE_ASSIGNMENT_STATUSES = new Set(['pending', 'confirmed', 'addedToTorns'])

/**
 * Resol una assignacio amb l'identificador estable de l'usuari. El nom nomes
 * s'utilitza com a compatibilitat per a quadrants antics que encara no tenen ID.
 */
export function matchesTornWorkerIdentity(
  worker: Pick<NormalizedWorker, 'id' | 'name'>,
  identity: { id?: string | null; name?: string | null }
): boolean {
  const workerId = String(worker.id || '').trim()
  const identityId = String(identity.id || '').trim()

  if (workerId && identityId) return workerId === identityId
  return Boolean(norm(worker.name) && norm(worker.name) === norm(identity.name))
}

function dayKeyRange(startISO: string, endISO: string): string[] {
  const out: string[] = []
  const start = new Date(`${startISO}T00:00:00`)
  const end = new Date(`${endISO}T00:00:00`)
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return out
  if (end < start) return out

  const cur = new Date(start)
  while (cur <= end) {
    const y = cur.getFullYear()
    const m = String(cur.getMonth() + 1).padStart(2, '0')
    const d = String(cur.getDate()).padStart(2, '0')
    out.push(`${y}-${m}-${d}`)
    cur.setDate(cur.getDate() + 1)
  }
  return out
}

async function fetchDeptCollectionRange(
  db: FirebaseFirestore.Firestore,
  dep: string,
  startISO: string,
  endISO: string,
  out: Torn[]
) {
  const cap = dep.charAt(0).toUpperCase() + dep.slice(1)
  const collName = `quadrants${cap}`

  let snap: FirebaseFirestore.QuerySnapshot
  try {
    snap = await db
      .collection(collName)
      .where('startDate', '>=', startISO)
      .where('startDate', '<=', endISO)
      .get()
  } catch {
    snap = await db.collection(collName).get()
  }

  snap.forEach((doc) => {
    const data = doc.data() as FirestoreData
    if (!isVisibleInTorns(data)) return

    const t = mapDocToTorn(doc.id, data, dep)
    if (!t.startDate && !t.endDate) return

    if (dep === 'serveis') {
      const tornDoc = data as TornDoc
      const groups = Array.isArray(tornDoc.groups) ? tornDoc.groups : []
      const seen = new Set<string>()
      let pushed = false

      for (const g of groups) {
        const gDate = parseAnyDateToISO(g?.serviceDate)
        if (!gDate) continue
        const gStart = toTimeHHmm(g?.startTime)
        const gEnd = toTimeHHmm(g?.endTime)
        const gMeeting = g?.meetingPoint || t.meetingPoint || ''
        const key = `${gDate}|${gStart}|${gEnd}|${gMeeting}`
        if (seen.has(key)) continue
        seen.add(key)

        if (!rangesOverlap(gDate, gDate, startISO, endISO)) continue
        const groupWorkers = workersForServiceGroup(
          Array.isArray(t.__rawWorkers) ? t.__rawWorkers : [],
          String(g?.id || '')
        ).map((w) => ({
          ...w,
          startTime: w.startTime || gStart,
          endTime: w.endTime || gEnd,
          meetingPoint: w.meetingPoint || gMeeting,
        }))

        const effectiveSchedules = splitWorkersByEffectiveDate(groupWorkers || [], gDate)
        for (const schedule of effectiveSchedules) {
          const effectiveDate = schedule.date
          if (!rangesOverlap(effectiveDate, effectiveDate, startISO, endISO)) continue
          out.push({
            ...t,
            date: effectiveDate,
            dayNote: String(g?.dateLabel || '').trim() || undefined,
            startDate: effectiveDate,
            endDate: effectiveDate,
            startTime: gStart,
            endTime: gEnd,
            meetingPoint: gMeeting,
            __rawWorkers: schedule.workers,
          })
          pushed = true
        }
      }

      if (pushed) return
    }

    if (rangesOverlap(t.startDate || t.endDate, t.endDate || t.startDate, startISO, endISO)) {
      const cur = new Date(t.startDate)
      const realEnd = new Date(t.endDate)
      while (cur <= realEnd) {
        const iso = toISODate(cur)
        out.push({ ...t, date: iso })
        cur.setDate(cur.getDate() + 1)
      }
    }
  })
}

async function fetchTransportAssignmentsRange(
  db: FirebaseFirestore.Firestore,
  startISO: string,
  endISO: string,
  out: Torn[],
  deptFilter?: string | null
) {
  const dayKeys = dayKeyRange(startISO, endISO)
  if (!dayKeys.length) return

  let docs: FirebaseFirestore.QueryDocumentSnapshot[] = []
  try {
    const chunks: string[][] = []
    for (let i = 0; i < dayKeys.length; i += 10) {
      chunks.push(dayKeys.slice(i, i + 10))
    }
    for (const chunk of chunks) {
      const snap = await db
        .collection(ASSIGNMENT_COLLECTION)
        .where('dayKeys', 'array-contains-any', chunk)
        .get()
      docs.push(...snap.docs)
    }
  } catch {
    const snap = await db.collection(ASSIGNMENT_COLLECTION).get()
    docs = snap.docs
  }

  for (const doc of docs) {
    const data = doc.data() as FirestoreData
    const status = String(data?.status || 'pending')
    if (!ACTIVE_ASSIGNMENT_STATUSES.has(status)) continue

    const department = norm(String(data?.department ?? 'logistica'))
    if (deptFilter && norm(deptFilter) !== department) continue

    const startDate = parseAnyDateToISO(data?.startDate)
    const endDate = parseAnyDateToISO(data?.endDate || data?.startDate)
    if (!startDate) continue
    const realEnd = endDate || startDate

    if (!rangesOverlap(startDate, realEnd, startISO, endISO)) continue

    const eventName = data?.destination
      ? `Transport - ${String(data.destination)}`
      : `Transport ${String(data?.plate || '').trim()}`

    const worker = normalizeTornWorker({
      id: data?.conductorId,
      name: data?.conductorName,
      role: 'conductor',
      startTime: data?.startTime,
      endTime: data?.endTime,
      department,
    })

    const base: Torn = {
      id: `assign:${doc.id}`,
      eventId: '',
      eventName,
      date: startDate,
      startDate,
      endDate: realEnd,
      startTime: toTimeHHmm(data?.startTime),
      endTime: toTimeHHmm(data?.endTime),
      arrivalTime: '',
      meetingPoint: '',
      location: data?.destination ? String(data.destination) : undefined,
      department,
      __rawWorkers: [worker],
    }

    const cur = new Date(startDate)
    const endLoop = new Date(realEnd)
    while (cur <= endLoop) {
      const iso = toISODate(cur)
      out.push({ ...base, date: iso })
      cur.setDate(cur.getDate() + 1)
    }
  }
}

export async function fetchAllTorns(
  startISO: string,
  endISO: string,
  role: 'Admin' | 'Direcció' | 'Cap Departament' | 'Treballador',
  department?: string | null,
  workerName?: string,
  workerId?: string
): Promise<Torn[]> {
  const dep = department ? norm(department) : null
  console.log('[fetchAllTorns] range', { startISO, endISO, role, department })

  try {
    const { getFirestore } = await import('firebase-admin/firestore')
    const admin = await import('firebase-admin')
    if (admin.apps.length === 0) admin.initializeApp({})
    const db = getFirestore()

    const out: Torn[] = []

    // Treballador
    if (role === 'Treballador') {
      if (dep) {
        await Promise.all([
          fetchDeptCollectionRange(db, dep, startISO, endISO, out),
          fetchTransportAssignmentsRange(db, startISO, endISO, out, dep),
        ])
        const assignedTorns = dedupeTorns(out).filter((t) => {
          if (!Array.isArray(t.__rawWorkers)) return false
          const matchWorker = t.__rawWorkers.find((w) =>
            matchesTornWorkerIdentity(w, { id: workerId, name: workerName })
          )
          if (matchWorker) {
            t.workerName = matchWorker.name
            t.workerRole = matchWorker.role
            t.workerIsJamonero = matchWorker.isJamonero === true
            t.startTime = matchWorker.startTime || t.startTime
            t.endTime = matchWorker.endTime || t.endTime
            t.meetingPoint = matchWorker.meetingPoint || t.meetingPoint
            return true
          }
          return false
        })
        return consolidateResponsibleTorns(assignedTorns)
      }
      return []
    }

    // Cap Departament
    if (role === 'Cap Departament') {
      if (dep) {
        await Promise.all([
          fetchDeptCollectionRange(db, dep, startISO, endISO, out),
          fetchTransportAssignmentsRange(db, startISO, endISO, out, dep),
        ])
        return dedupeTorns(out)
      }
      return []
    }

    // Admin / Direcció
    if (role === 'Admin' || role === 'Direcció') {
      if (dep) {
        await fetchDeptCollectionRange(db, dep, startISO, endISO, out)
      } else {
        // Tots els departaments en paral·lel (3x mes rapid).
        // Eliminada lectura legacy de la col·leccio "quadrants"
        // (substituida per quadrants{Departament}*).
        await Promise.all(
          KNOWN_DEPARTMENTS.map((d) =>
            fetchDeptCollectionRange(db, d, startISO, endISO, out)
          )
        )
      }
      return dedupeTorns(out)
    }

    return []
  } catch (e) {
    console.error('[tornsService] Firestore error:', e)
    return []
  }
}
