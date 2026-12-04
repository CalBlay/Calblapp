// â file: src/app/api/events/list/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { unstable_cache } from 'next/cache'
import { firestoreAdmin as db } from '@/lib/firebaseAdmin'
import { queryQuadrantCollectionDocsInDateRange } from '@/lib/firestoreQuadrantsRangeQuery'
import {
  isIsoDateDayParam,
  queryStageCollectionDocsByDateFieldInRange,
  queryStageCollectionDocsInDateRange,
} from '@/lib/firestoreStageRangeQuery'
import {
  buildMenuTastingOccurrence,
  groupWeddingMenuTastingOccurrences,
  MENU_TASTING_CONFIGS,
} from '@/lib/calendar/menuTastingOccurrences'
import {
  canEditUiPath,
  canViewUiPath,
  isUiPermissionGranted,
} from '@/lib/server/permissions'
import { PERM } from '@/lib/permissionKeys'
import { eventRecordHasAttachedDocuments } from '@/lib/events/eventDocumentPresence'
import { documentHasInvalidZohoAttachments } from '@/services/zoho/attachments'
import { EVENTS_LIST_CACHE_TAG } from '@/lib/eventsListCache'
import {
  eventLocationMatchesScope,
  resolveEventLocationScope,
} from '@/lib/events/eventLocationScope'
import { TAST_MENU_UI_PATH } from '@/lib/server/tastMenuAdmin'

const EVENTS_LIST_REVALIDATE_SEC = 90

export const runtime = 'nodejs'

interface TokenLike {
  sub?: string
  role?: string
  userRole?: string
  user?: { role?: string; name?: string; department?: string }
  department?: string
  userDepartment?: string
  dept?: string
  departmentName?: string
}

/* ================== Utils ================== */
const unaccent = (s?: string | null) =>
  (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')

const normalize = (s?: string | null) => unaccent(s).toLowerCase().trim()

const normCode = (s?: string | null) =>
  (s ? unaccent(String(s)).toLowerCase().trim().replace(/\s+/g, '') : '')

const dayKey = (iso?: string) => (iso || '').slice(0, 10)

const addDaysUTC = (isoDate: string, days: number) => {
  const d = new Date(`${isoDate}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString()
}

const minIsoDay = (a: string, b: string) => (a <= b ? a : b)

const maxIsoDay = (a: string, b: string) => (a >= b ? a : b)

function listIsoDaysBetween(startDay: string, endDay: string): string[] {
  const out: string[] = []
  let cursor = startDay
  while (cursor <= endDay) {
    out.push(cursor)
    cursor = addDaysUTC(cursor, 1).slice(0, 10)
  }
  return out
}

function normalizeColId(id: string): string {
  const rest = id.replace(/^quadrants?/i, '')
  return rest
    .replace(/[_\-\s]/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

/* ================== Tipus ================== */
interface QuadrantDoc {
  id: string
  code?: string
  eventId?: string
  status?: string
  responsable?: { name?: string }
  conductors?: Array<{ name?: string }>
  treballadors?: Array<{ name?: string }>
}

type AvisoSummary = {
  content: string
  department: string
  createdAt: string
}

type StageVerdDoc = Record<string, unknown>

/** Primer valor string (o número convertit) no buit entre claus d’un doc Firestore. */
function firstDocString(d: StageVerdDoc, keys: string[]): string | null {
  for (const k of keys) {
    const v = d[k]
    if (typeof v === 'string') {
      const t = v.trim()
      if (t) return t
    }
    if (typeof v === 'number' && Number.isFinite(v)) {
      const t = String(v).trim()
      if (t) return t
    }
  }
  return null
}

/* ================== Collections map ================== */
const COLS_MAP: Record<string, string> = {}
let lastMapBuiltAt = 0
const COLS_MAP_TTL_MS = 5 * 60_000

async function loadCollectionsMap() {
  const now = Date.now()
  if (now - lastMapBuiltAt < COLS_MAP_TTL_MS && Object.keys(COLS_MAP).length > 0) return
  const { listAllCollectionIds } = await import('@/lib/firestoreCollections')
  const ids = await listAllCollectionIds()
  ids.forEach((id) => {
    const key = normalizeColId(id)
    if (key) COLS_MAP[key] = id
  })
  lastMapBuiltAt = now
}

async function resolveColForDept(dept: string): Promise<string | undefined> {
  await loadCollectionsMap()
  const normDept = normalize(dept)
  let result = COLS_MAP[normDept]
  if (!result) {
    const alt = Object.entries(COLS_MAP).find(([k]) => k.includes(normDept))
    if (alt) {
      result = alt[1]
      console.log('[resolveColForDept] â ï¸ Fallback match:', { dept, normDept, result })
    } else {
      console.log('[resolveColForDept] â No colÂ·lecciÃ³ per dept:', { dept, normDept })
    }
  }
  return result
}

/* ================== Quadrants query ================== */
async function fetchQuadrantsRange(
  coll: string,
  start: string,
  end: string
): Promise<QuadrantDoc[]> {
  const { docs, usedFullCollectionScan } = await queryQuadrantCollectionDocsInDateRange(
    db.collection(coll),
    start,
    end
  )
  if (usedFullCollectionScan) {
    console.warn(`[events/list] ${coll}: lectura completa quadrants (índexs)`)
  }
  const out: QuadrantDoc[] = docs.map((doc) => {
    const data = doc.data() as unknown as Omit<QuadrantDoc, 'id'>
    return { id: doc.id, ...data }
  })
  console.log(`[events/list] ð ${coll} â ${out.length} docs`)
  return out
}

async function fetchLatestAvisosByCodes(codes: string[]): Promise<Map<string, AvisoSummary>> {
  const normalizedCodes = Array.from(
    new Set(codes.map((code) => String(code || '').trim()).filter(Boolean))
  )
  const out = new Map<string, AvisoSummary>()
  if (normalizedCodes.length === 0) return out

  for (let i = 0; i < normalizedCodes.length; i += 10) {
    const chunk = normalizedCodes.slice(i, i + 10)
    const snap = await db.collection('avisos').where('code', 'in', chunk).get()

    snap.forEach((doc) => {
      const data = doc.data() as {
        code?: string
        content?: string
        department?: string
        createdAt?: { toDate?: () => Date } | string
        editedAt?: { toDate?: () => Date } | string
        createdBy?: { department?: string }
      }
      const code = String(data.code || '').trim()
      if (!code) return

      const createdAtValue =
        typeof data.editedAt === 'object' && data.editedAt?.toDate
          ? data.editedAt.toDate().toISOString()
          : typeof data.editedAt === 'string'
          ? data.editedAt
          : typeof data.createdAt === 'object' && data.createdAt?.toDate
          ? data.createdAt.toDate().toISOString()
          : typeof data.createdAt === 'string'
          ? data.createdAt
          : ''

      const current = out.get(code)
      if (current && current.createdAt >= createdAtValue) return

      out.set(code, {
        content: String(data.content || ''),
        department: String(data.createdBy?.department || data.department || ''),
        createdAt: createdAtValue,
      })
    })
  }

  return out
}

/* ================== Roles ================== */
type Role = 'admin' | 'direccio' | 'cap' | 'treballador' | 'comercial' | 'usuari'

function roleFrom(token: TokenLike | null): Role {
  const raw = token?.role ?? token?.userRole ?? token?.user?.role ?? ''
  const r = normalize(raw)

  if (r === 'admin') return 'admin'
  if (r === 'direccio' || r.includes('dir')) return 'direccio'
  if (r === 'cap' || r.includes('head')) return 'cap'
  if (r === 'comercial' || r === 'commercial' || r === 'sales') return 'comercial'
  if (r === 'usuari' || r === 'user' || r === 'invitado' || r === 'usuario') return 'usuari'

  return 'treballador'
}

type EventsListCachedPayload = {
  events: Record<string, unknown>[]
  responsables: string[]
  responsablesDetailed: Array<{ name: string; department: string }>
  locations: string[]
  _log: { baseRows: number; filteredRows: number; quadrantCollections: number }
}

const getEventsListCached = unstable_cache(
  async (
    start: string,
    end: string,
    role: Role,
    userNameNorm: string,
    qsDept: string,
    sessDept: string,
    hasFullEventsAccess: boolean,
    locationScope: string
  ): Promise<EventsListCachedPayload> => {
    let deptsToUse: string[] = []
    const isProductionOperationalWorker = role === 'treballador' && sessDept === 'produccio'
    if (role === 'cap' || isProductionOperationalWorker) {
      if (!sessDept) {
        return {
          events: [],
          responsables: [],
          responsablesDetailed: [],
          locations: [],
          _log: { baseRows: 0, filteredRows: 0, quadrantCollections: 0 },
        }
      }
      deptsToUse = [sessDept]
    } else if (role === 'admin' || role === 'direccio') {
      if (qsDept && qsDept !== 'total') deptsToUse = [qsDept]
      else deptsToUse = []
    }

    const tastingStageCollections = ['stage_groc', 'stage_taronja', 'stage_verd']
    const [stageDocs, finquesSnapshot, tastingDocsByConfig] = await Promise.all([
      queryStageCollectionDocsInDateRange(
        db,
        'stage_verd',
        start.slice(0, 10),
        end.slice(0, 10)
      ),
      db.collection('finques').get(),
      Promise.all(
        MENU_TASTING_CONFIGS.map(async (config) => {
          const docsByCollection = await Promise.all(
            tastingStageCollections.map(async (collection) => {
              const docsByField = await Promise.all(
                config.dateFields.map((field) =>
                  queryStageCollectionDocsByDateFieldInRange(
                    db,
                    collection,
                    field,
                    start.slice(0, 10),
                    end.slice(0, 10)
                  )
                )
              )
              return docsByField.flat()
            })
          )
          return Array.from(
            new Map(docsByCollection.flat().map((doc) => [doc.id, doc] as const)).values()
          )
        })
      ),
    ])

    const fincaAddressById = new Map<string, string>()
    const fincaAddressByCode = new Map<string, string>()
    const fincaAddressByName = new Map<string, string>()

    finquesSnapshot.forEach((doc) => {
      const finca = doc.data() as Record<string, unknown>
      const address = firstDocString(finca, ['ubicacio', 'Ubicacio', 'address', 'Address'])
      if (!address) return

      fincaAddressById.set(doc.id, address)

      const code = firstDocString(finca, ['code', 'Code', 'codi', 'Codi'])
      if (code) fincaAddressByCode.set(normCode(code), address)

      const name = firstDocString(finca, ['nom', 'Nom', 'name', 'Name'])
      if (name) fincaAddressByName.set(normalize(name), address)
    })

    const base = stageDocs.flatMap((doc) => {
      const d = doc.data() as StageVerdDoc
      if (d.cancelled === true) return []

      const startISO = d?.DataInici ? `${d.DataInici}T00:00:00.000Z` : null
      const endISO = d?.DataFi ? `${d.DataFi}T00:00:00.000Z` : startISO
      const pax = Number(d?.NumPax ?? 0) || 0
      const importAmount = Number(d?.Import ?? d?.import ?? d?.importAmount ?? 0) || 0
      const eventCode = firstDocString(d, [
        'code',
        'Code',
        'C_digo',
        'codi',
        'Codi',
      ])
      const commercial = firstDocString(d, [
        'Comercial',
        'COMERCIAL',
        'comercial',
        'comercialNom',
        'Comercial_nom',
        'Commercial',
        'Sales',
        'ResponsableComercial',
        'ComercialName',
        'ComercialNom',
      ])
      const commercialInternal = firstDocString(d, [
        'ComercialIntern',
        'comercialIntern',
        'Comercial_Interna',
      ])
      const codeConfirmed =
        typeof d?.codeConfirmed === 'boolean' ? d.codeConfirmed : undefined
      const codeMatchScore =
        typeof d?.codeMatchScore === 'number' ? d.codeMatchScore : null

      const rawSummary = String(d?.NomEvent ?? '(Sense títol)')
      const summary = rawSummary.split('/')[0].trim()

      const rawLocation = typeof d?.Ubicacio === 'string' ? d.Ubicacio : String(d?.Ubicacio ?? '')
      const location = rawLocation
        .split('(')[0]
        .split('/')[0]
        .replace(/^ZZRestaurant\s*/i, '')
        .replace(/^ZZ\s*/i, '')
        .trim()
      const fincaId = firstDocString(d, ['FincaId', 'fincaId'])
      const fincaCode = firstDocString(d, ['FincaCode', 'fincaCode'])
      const mapsLocation =
        (fincaId ? fincaAddressById.get(fincaId) : undefined) ||
        (fincaCode ? fincaAddressByCode.get(normCode(fincaCode)) : undefined) ||
        fincaAddressByName.get(normalize(location)) ||
        location

      const rawHora =
        typeof d?.HoraInici === 'string'
          ? d.HoraInici
          : typeof d?.horaInici === 'string'
          ? d.horaInici
          : typeof d?.Hora === 'string'
          ? d.Hora
          : typeof d?.hora === 'string'
          ? d.hora
          : ''
      const horaInici =
        typeof rawHora === 'string' ? rawHora.trim().slice(0, 5) : ''
      const lnValue = d?.LN != null && d.LN !== '' ? String(d.LN) : 'Altres'
      const responsableZoho =
        firstDocString(d, ['Responsable', 'RESPONSABLE', 'responsable']) || ''
      const servei = String(d.Servei || d.Servicio || '')

      return [{
        id: doc.id,
        summary,
        start: startISO,
        end: endISO,
        day: startISO ? dayKey(startISO) : '',
        location,
        mapsLocation,
        pax,
        importAmount,
        eventCode,
        commercial,
        commercialInternal,
        responsableZoho,
        servei,
        codeConfirmed,
        codeMatchScore,
        htmlLink: null,
        lnKey: lnValue.toLowerCase(),
        lnLabel: lnValue,
        horaInici,
        fincaId: fincaId ?? null,
        fincaCode: fincaCode ?? null,
        hasDocuments: eventRecordHasAttachedDocuments(d),
        hasInvalidZohoDocuments: documentHasInvalidZohoAttachments(d),
      }]
    })

    const expandedByRange = base.flatMap((ev) => {
      const startDay = dayKey(typeof ev.start === 'string' ? ev.start : '')
      const rawEndDay = dayKey(typeof ev.end === 'string' ? ev.end : '')
      if (!startDay) return []

      const endDay = rawEndDay || startDay
      const normalizedEndDay = endDay < startDay ? startDay : endDay
      const visibleStart = maxIsoDay(startDay, start)
      const visibleEnd = minIsoDay(normalizedEndDay, end)

      if (visibleStart > visibleEnd) return []

      return listIsoDaysBetween(visibleStart, visibleEnd).map((occurrenceDay) => ({
        ...ev,
        day: occurrenceDay,
        occurrenceKey: `${ev.id}__${occurrenceDay}`,
      }))
    })

    const tastingOccurrences: Record<string, unknown>[] = []
    tastingDocsByConfig.forEach((docs, configIndex) => {
      const config = MENU_TASTING_CONFIGS[configIndex]
      if (!config) return

      docs.forEach((doc) => {
        const d = doc.data() as StageVerdDoc
        const rawSummary = String(d.NomEvent || '(Sense títol)')
        const summary = rawSummary.split('/')[0].trim()
        const rawLocation = String(d.Ubicacio || '')
        const location = rawLocation
          .split('(')[0]
          .split('/')[0]
          .replace(/^ZZRestaurant\s*/i, '')
          .replace(/^ZZ\s*/i, '')
          .trim()
        const lnLabel = String(d.LN || 'Altres')

        const occurrence = buildMenuTastingOccurrence({
          sourceEvent: {
            collection: 'stage_verd',
            summary,
            location,
            lnKey: lnLabel.toLowerCase(),
            lnLabel,
            code: String(d.code || d.C_digo || ''),
            servei: String(d.Servei || d.Servicio || ''),
            preuMenu: d.PreuMenu ?? null,
            comercial: String(d.Comercial || ''),
            commercialInternal: String(
              d.ComercialIntern || d.comercialIntern || d.Comercial_Interna || ''
            ),
            responsableZoho:
              firstDocString(d, ['Responsable', 'RESPONSABLE', 'responsable']) || '',
            hasDocuments: eventRecordHasAttachedDocuments(d),
            hasInvalidZohoDocuments: documentHasInvalidZohoAttachments(d),
          },
          sourceData: d,
          sourceEventId: doc.id,
          config,
          rangeStart: start.slice(0, 10),
          rangeEnd: end.slice(0, 10),
        })
        if (occurrence) tastingOccurrences.push(occurrence)
      })
    })

    const codedTastingOccurrences = tastingOccurrences.filter((occurrence) =>
      Boolean(String(occurrence.code || '').trim())
    )
    const menuTastings = groupWeddingMenuTastingOccurrences(codedTastingOccurrences).map(
      (occurrence) => {
        const startIso = String(occurrence.start || '')
        const day = String(occurrence.day || startIso.slice(0, 10))
        const location = String(occurrence.location || '')
        const sourceEventIds = Array.isArray(occurrence.sourceEventIds)
          ? occurrence.sourceEventIds.map(String).filter(Boolean)
          : [String(occurrence.sourceEventId || '')].filter(Boolean)
        const sourceEvents = Array.isArray(occurrence.sourceEvents)
          ? occurrence.sourceEvents
          : undefined

        return {
          id: String(occurrence.id || ''),
          summary: String(occurrence.summary || 'PM_Prova de menú'),
          start: startIso,
          end: String(occurrence.end || startIso),
          day,
          occurrenceKey: `${String(occurrence.id || '')}__${day}`,
          location,
          mapsLocation: fincaAddressByName.get(normalize(location)) || location,
          pax: Number(occurrence.numPax) || 0,
          importAmount: 0,
          eventCode: String(occurrence.code || ''),
          commercial: String(occurrence.comercial || occurrence.commercial || ''),
          commercialInternal: String(occurrence.commercialInternal || ''),
          responsableZoho: String(occurrence.responsableZoho || ''),
          codeConfirmed: true,
          codeMatchScore: null,
          htmlLink: null,
          lnKey: String(occurrence.lnKey || '').toLowerCase(),
          lnLabel: String(occurrence.lnLabel || 'Altres'),
          horaInici: String(occurrence.HoraInici || startIso.slice(11, 16)),
          fincaId: null,
          fincaCode: null,
          servei: String(
            occurrence.servei || occurrence.service || occurrence.Servei || 'Prova de menú'
          ),
          preuMenu: Number(occurrence.preuMenu ?? occurrence.PreuMenu) || 0,
          hasDocuments: occurrence.hasDocuments === true,
          hasInvalidZohoDocuments: occurrence.hasInvalidZohoDocuments === true,
          calendarOccurrenceType: occurrence.calendarOccurrenceType,
          isMenuTasting: true,
          sourceEventId: String(occurrence.sourceEventId || sourceEventIds[0] || ''),
          sourceEventIds,
          sourceEvents,
        }
      }
    )

    const eventsInRange = [...expandedByRange, ...menuTastings]

    await loadCollectionsMap()
    let collNames: string[] = []
    if (deptsToUse.length > 0) {
      collNames = (await Promise.all(deptsToUse.map(resolveColForDept))).filter(Boolean) as string[]
    } else {
      collNames = Object.values(COLS_MAP).filter((c) => c.toLowerCase().startsWith('quadrants'))
    }

    const responsablesSet: Set<string> = new Set()
    const responsablesMap: Map<string, Set<string>> = new Map()
    const responsablesByEventId: Map<string, Set<string>> = new Map()
    const stateMap: Map<string, 'pending' | 'draft' | 'confirmed'> = new Map()
    const stateByEventId: Map<string, 'pending' | 'draft' | 'confirmed'> = new Map()
    const responsablesDetailedSet: Set<string> = new Set()
    const myEvents: Set<string> = new Set()

    for (const coll of collNames) {
      const rows = await fetchQuadrantsRange(coll, start, end)
      const dept = normalizeColId(coll)
      const foundInColl: string[] = []

      for (const q of rows) {
        if (q?.responsable?.name && q?.code) {
          const name = String(q.responsable.name).trim()
          const c = normCode(String(q.code))

          if (!responsablesMap.has(c)) responsablesMap.set(c, new Set())
          responsablesMap.get(c)!.add(name)
          if (q.eventId) {
            const eventId = String(q.eventId)
            if (!responsablesByEventId.has(eventId)) {
              responsablesByEventId.set(eventId, new Set())
            }
            responsablesByEventId.get(eventId)!.add(name)
          }

          responsablesSet.add(name)
          responsablesDetailedSet.add(JSON.stringify({ name, department: dept }))
          foundInColl.push(name)

          const allNames: string[] = [
            q?.responsable?.name,
            ...(q?.conductors || []).map((c) => c.name),
            ...(q?.treballadors || []).map((t) => t.name),
          ].filter(Boolean) as string[]

          if (role === 'treballador' && !isProductionOperationalWorker && allNames.some((n) => normalize(n) === userNameNorm)) {
            if (q?.code) myEvents.add(normCode(String(q.code)))
            if (q?.eventId) myEvents.add(String(q.eventId))

            const isResp = normalize(q?.responsable?.name) === userNameNorm
            if (isResp) {
              if (q?.code) myEvents.add(`RESP:${normCode(String(q.code))}`)
              if (q?.eventId) myEvents.add(`RESP:${String(q.eventId)}`)
            }
          }

          stateMap.set(c, q?.status === 'confirmed' ? 'confirmed' : 'draft')
          if (q.eventId) {
            stateByEventId.set(
              String(q.eventId),
              q?.status === 'confirmed' ? 'confirmed' : 'draft'
            )
          }
        }
      }

      console.log(`[events/list] ð Responsables trobats a ${coll} (${dept}):`, foundInColl)
    }

    const avisoMap = await fetchLatestAvisosByCodes(
      eventsInRange.map((ev) => String(ev.eventCode || '').trim()).filter(Boolean)
    )

    const enriched = eventsInRange.map((ev) => {
      const keyByCode = normCode(ev.eventCode || '')
      const responsablesForCode = Array.from(responsablesMap.get(keyByCode) || [])
      const responsablesForEvent = Array.from(
        responsablesByEventId.get(String(ev.id || '')) || []
      )
      const fromZoho = String((ev as { responsableZoho?: string }).responsableZoho || '').trim()
      const merged = [
        ...new Set(
          [fromZoho, ...responsablesForEvent, ...responsablesForCode].filter(Boolean)
        ),
      ]
      const responsableName = merged.join(', ')
      const state = stateByEventId.get(String(ev.id || '')) || stateMap.get(keyByCode) || 'pending'
      const aviso = ev.eventCode ? avisoMap.get(String(ev.eventCode).trim()) ?? null : null
      return { ...ev, responsableName, state, lastAviso: aviso }
    })

    for (const ev of enriched) {
      const z = String((ev as { responsableZoho?: string }).responsableZoho || '').trim()
      if (!z) continue
      responsablesSet.add(z)
      responsablesDetailedSet.add(
        JSON.stringify({
          name: z,
          department: String(ev.lnLabel || ev.lnKey || '').toLowerCase(),
        })
      )
    }

    let finalEvents = enriched
    if (locationScope) {
      finalEvents = enriched
        .filter((ev) => eventLocationMatchesScope(ev.location, locationScope))
        .map((ev) => ({ ...ev, isResponsible: false }))
    } else if (role === 'treballador' && !isProductionOperationalWorker && !hasFullEventsAccess) {
      finalEvents = enriched
        .filter((ev) => myEvents.has(normCode(ev.eventCode || '')) || myEvents.has(ev.id as string))
        .map((ev) => {
          const isResp =
            myEvents.has(`RESP:${normCode(ev.eventCode || '')}`) ||
            myEvents.has(`RESP:${ev.id as string}`)
          return { ...ev, isResponsible: isResp }
        })
    } else {
      finalEvents = enriched.map((ev) => ({ ...ev, isResponsible: false }))
    }

    return {
      events: finalEvents,
      responsables: Array.from(responsablesSet),
      responsablesDetailed: Array.from(responsablesDetailedSet).map((r) => JSON.parse(r)),
      locations: Array.from(new Set(finalEvents.map((e) => e.location).filter(Boolean) as string[])),
      _log: {
        baseRows: base.length,
        filteredRows: expandedByRange.length,
        quadrantCollections: collNames.length,
      },
    }
  },
  ['api-events-list-v10-location-scoped-users'],
  { revalidate: EVENTS_LIST_REVALIDATE_SEC, tags: [EVENTS_LIST_CACHE_TAG] }
)

/* ================== Handler ================== */
export async function GET(req: NextRequest) {
  const startedAt = Date.now()
  try {
    const url = new URL(req.url)
    const start = url.searchParams.get('start')
    const end = url.searchParams.get('end')
    const scope = url.searchParams.get('scope') as 'all' | 'mine' | null
    const isTastMenuConsumer = url.searchParams.get('consumer') === 'tast-menu'
    const qsDeptRaw = url.searchParams.get('department') || ''
    let qsDept = normalize(qsDeptRaw)
    if (qsDept === 'unused') qsDept = ''

    if (!start || !end) {
      return NextResponse.json({ error: 'Falten start i end' }, { status: 400 })
    }
    if (!isIsoDateDayParam(start) || !isIsoDateDayParam(end)) {
      return NextResponse.json(
        { error: 'start i end han de ser dates YYYY-MM-DD' },
        { status: 400 }
      )
    }

    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET })
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const role: Role = roleFrom(token)
    const userName: string =
      (token as { name?: string; user?: { name?: string } })?.name ||
      (token as { user?: { name?: string } })?.user?.name || ''

    const sessDept = normalize(
      (token as {
        department?: string
        userDepartment?: string
        dept?: string
        departmentName?: string
      }).department ??
        (token as { userDepartment?: string }).userDepartment ??
        (token as { dept?: string }).dept ??
        (token as { departmentName?: string }).departmentName ??
        ''
    )

    const userId = String(token.sub || '').trim()
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const permissionUser = {
      id: userId,
      role,
      department: sessDept,
    }
    const [canViewEvents, canViewTastMenu] = await Promise.all([
      canViewUiPath({
        user: permissionUser,
        path: '/menu/events',
      }),
      isTastMenuConsumer
        ? canViewUiPath({ user: permissionUser, path: TAST_MENU_UI_PATH })
        : Promise.resolve(false),
    ])
    if (!canViewEvents && !canViewTastMenu) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    const canEditEvents = await canEditUiPath({
      user: permissionUser,
      path: '/menu/events',
    })
    // El consumidor Tast de menú rep únicament PM, però necessita veure-les totes
    // independentment de l'abast operatiu del mòdul general d'esdeveniments.
    const hasFullEventsAccess = canEditEvents || canViewTastMenu
    const canViewBudget = await isUiPermissionGranted({
      user: permissionUser,
      permission: PERM.action('/menu/events', 'budget:view'),
    })
    const locationScope = resolveEventLocationScope({
      userName,
      role,
      department: sessDept,
    }) || ''

    console.log('[events/list] ð¢ Token info:', {
      role,
      sessDept,
      qsDept,
      scope,
      userName,
      hasFullEventsAccess,
      locationScope,
    })

    if (role === 'cap' && !sessDept) {
      return NextResponse.json(
        { events: [], responsables: [], responsablesDetailed: [], locations: [] },
        { status: 200 }
      )
    }

    const userNameNorm = role === 'treballador' && sessDept !== 'produccio' ? normalize(userName) : ''
    const cached = await getEventsListCached(
      start,
      end,
      role,
      userNameNorm,
      qsDept,
      sessDept,
      hasFullEventsAccess,
      locationScope
    )
    const { _log, ...cachedPayload } = cached
    const consumerPayload = isTastMenuConsumer
      ? (() => {
          const events = cachedPayload.events.filter((event) => event.isMenuTasting === true)
          return {
            events,
            responsables: [],
            responsablesDetailed: [],
            locations: Array.from(
              new Set(events.map((event) => String(event.location || '')).filter(Boolean))
            ),
          }
        })()
      : cachedPayload
    const payload = canViewBudget
      ? consumerPayload
      : {
          ...consumerPayload,
          events: consumerPayload.events.map((event) => ({
            ...event,
            importAmount: 0,
          })),
        }

    console.info('[events/list] completed', {
      durationMs: Date.now() - startedAt,
      role,
      scope,
      department: qsDept || sessDept || '',
      start,
      end,
      returned: payload.events.length,
      baseRows: _log.baseRows,
      filteredRows: _log.filteredRows,
      quadrantCollections: _log.quadrantCollections,
    })

    return NextResponse.json(payload, { status: 200 })
  } catch (err: unknown) {
    console.error('[api/events/list] â error', err)
    if (err instanceof Error) {
      return NextResponse.json({ error: err.message }, { status: 500 })
    }
    return NextResponse.json({ error: 'Internal Error' }, { status: 500 })
  }
}
