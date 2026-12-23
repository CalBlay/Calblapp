// file: src/services/zoho/sync.ts
import { firestoreAdmin as firestore } from '@/lib/firebaseAdmin'
import {
  SPACES_MANUAL_RESERVES_COLLECTION,
} from '@/lib/spacesPermissions'
import { syncZohoAccountsFromDeals } from '@/services/spaces/zohoClients'
import {
  applyManualCreatedAtPreserve,
  resolveManualReserveReplacements,
  stripInvalidManualMerge,
  type ManualReserveDoc,
} from '@/services/spaces/manualReserveZohoMatch'
import { zohoFetch, zohoFetchV8 } from '@/services/zoho/auth'
import { buildZohoAttachmentFields } from '@/services/zoho/sync-attachments'
import {
  buildFincaMatcher,
  hasRestaurantKeyword,
} from '@/services/zoho/sync-finca-matching'
import { syncFinquesFromDeals } from '@/services/zoho/sync-finques'
import {
  classifyZohoDealStage,
  isLostZohoStage,
  isPreReservationStage,
  normalizeZohoDeals,
} from '@/services/zoho/sync-normalization'
import { syncServeisFromDeals } from '@/services/zoho/sync-serveis'
import {
  cleanUndefined,
  type NormalizedDeal,
  type ZohoDeal,
  type ZohoNamedValue,
} from '@/services/zoho/sync-types'
import {
  buildManualOverrideRepair,
  hasAnyManualCalendarOverride,
  hasManualDateOverride,
  preserveManualCalendarOverrides,
  readManualOverrides,
} from '@/lib/calendar/manualOverrides'
import { reconcileActiveZohoDealCancellation } from '@/lib/calendar/zohoCancellation'

function preserveLocalCalendarChanges(
  incoming: Record<string, unknown>,
  existing?: FirebaseFirestore.DocumentData
): Record<string, unknown> {
  if (!existing) return incoming

  const out = reconcileActiveZohoDealCancellation(
    preserveManualCalendarOverrides(incoming, existing),
    existing
  )

  for (const [key, value] of Object.entries(existing)) {
    const lower = key.toLowerCase()
    if (lower.startsWith('file') && typeof value === 'string' && value.trim()) {
      out[key] = value
    }
  }

  for (const field of ['code', 'codeSource', 'codeConfirmed']) {
    if (existing[field] !== undefined && out[field] === undefined) {
      out[field] = existing[field]
    }
  }

  // Aquests camps nomes els escriu l'edicio manual. La sync no pot substituir
  // una versio mes nova amb la copia que havia llegit a l'inici del proces.
  for (const field of [
    'manualOverrides',
    'manualOverrideValues',
    'manualUpdatedAt',
  ]) {
    if (existing[field] !== undefined) {
      out[field] = existing[field]
    }
  }

  // Regla operativa històrica de Grups Restaurants, tret que LN s'hagi
  // canviat manualment al calendari. Té prioritat també sobre Pipeline.
  const commercial = String(out.Comercial ?? existing.Comercial ?? '')
  const lnManuallyOverridden = readManualOverrides(existing).LN === true
  if (
    isMartaGranatoCommercial(commercial) &&
    !lnManuallyOverridden
  ) {
    out.LN = 'Grups Restaurants'
    if (out.FincaLN !== undefined || existing.FincaLN !== undefined) {
      out.FincaLN = 'Grups Restaurants'
    }
  }

  return out
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// HELPERS GLOBALS
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const unaccent = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')

const stripCode = (t: string) =>
  t.replace(/\s*\([^)]+\)\s*/g, '').trim()

const slugify = (t: string) =>
  unaccent(t)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

const parseZohoDate = (raw?: string | null): string | null => {
  if (!raw) return null
  let value = String(raw).trim()
  if (!value) return null

  if (value.includes('T')) value = value.split('T')[0].trim()
  if (value.includes(' ')) value = value.split(' ')[0].trim()

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  if (/^\d{4}\/\d{2}\/\d{2}$/.test(value)) return value.replace(/\//g, '-')

  const dmy = value.match(/^(\d{2})[\/-](\d{2})[\/-](\d{4})$/)
  if (dmy) {
    const [, day, month, year] = dmy
    return `${year}-${month}-${day}`
  }

  const ymd = value.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})$/)
  if (ymd) {
    const [, year, monthRaw, dayRaw] = ymd
    const month = monthRaw.padStart(2, '0')
    const day = dayRaw.padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  const parsed = new Date(value)
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10)
  }

  return null
}

const parseZohoTime = (raw?: string | null): string | null => {
  if (!raw) return null
  const value = String(raw).trim()
  if (!value) return null

  // Datetime Zoho: "2026-09-18T12:00:00+02:00" o "2026-09-18 12:00:00"
  // Hora sola: "12:00", "12:00 h", "12:00:00"
  const timePart = value.includes('T')
    ? value.split('T')[1] || ''
    : /^\d{4}[/-]/.test(value)
      ? value.split(/\s+/)[1] || ''
      : value

  const match = timePart.match(/(\d{1,2}):(\d{2})/)
  if (!match) return null
  return `${match[1].padStart(2, '0')}:${match[2]}`
}
const normalizeCommercialName = (value?: string | null) =>
  String(value || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000]/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim()

/** Marta Granato â†’ LN Grups Restaurants (Owner / Comercial). */
const isMartaGranatoCommercial = (value?: string | null): boolean => {
  const n = normalizeCommercialName(value)
  if (!n || n === 'â€”') return false
  if (n === 'marta granato') return true
  return n.includes('marta') && n.includes('granato')
}

const lnForMartaGranatoCommercial = (
  ln: string,
  commercial?: string | null
): string => (isMartaGranatoCommercial(commercial) ? 'Grups Restaurants' : ln)

const fincaLnForDeal = (
  ln: string,
  commercial: string | null | undefined,
  forceGrupsRestaurants: boolean,
  fincaLN?: string
): string => {
  if (forceGrupsRestaurants || isMartaGranatoCommercial(commercial)) {
    return 'Grups Restaurants'
  }
  return fincaLN || ln
}

/** Si el Responsable operatiu Ã©s un camp API diferent del `Responsable` principal, definir-lo al `.env`. */
const ZOHO_EXTRA_RESPONSABLE_FIELD = String(
  process.env.ZOHO_DEAL_FIELD_RESPONSABLE_OPERATIU || ''
).trim()

const extractZohoDisplayName = (
  value?: string | ZohoNamedValue | Array<string | ZohoNamedValue> | null
): string | null => {
  if (Array.isArray(value)) {
    for (const item of value) {
      const extracted = extractZohoDisplayName(item)
      if (extracted) return extracted
    }
    return null
  }

  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed || null
  }

  if (value && typeof value === 'object') {
    const trimmed = String(value.name || '').trim()
    return trimmed || null
  }

  return null
}

function operativeResponsableFromZohoDeal(
  d: ZohoDeal & Record<string, unknown>
): string {
  const primary = extractZohoDisplayName(d.Responsable)
  if (primary) return primary
  if (ZOHO_EXTRA_RESPONSABLE_FIELD) {
    const raw = d[ZOHO_EXTRA_RESPONSABLE_FIELD]
    return (
      extractZohoDisplayName(
        raw as
          | string
          | ZohoNamedValue
          | Array<string | ZohoNamedValue>
          | null
      ) || ''
    )
  }
  return ''
}

const isBadCode = (code?: string | null) =>
  code === 'CCB00001' || code === 'CCE00004'

const extractCodeFromName = (raw: string): string | null => {
  const value = String(raw || '').trim()
  if (!value) return null

  const inParens = value.match(/\(([A-Z]{3}\d{3,})\)\s*$/i)
  if (inParens) return inParens[1].toUpperCase()

  const trailing = value.match(/\b([A-Z]{3}\d{3,})\b\s*$/i)
  return trailing ? trailing[1].toUpperCase() : null
}

const parseCeuNumber = (code?: string | null): number | null => {
  const value = String(code || '').trim().toUpperCase()
  const m = value.match(/^CEU(\d+)$/)
  if (!m) return null
  const n = Number.parseInt(m[1], 10)
  return Number.isFinite(n) ? n : null
}

const formatCeuCode = (num: number): string => `CEU${Math.max(0, num).toString().padStart(4, '0')}`

const normalizeSyncedCode = (code?: string | null): string | null => {
  const value = String(code || '').trim().toUpperCase()
  if (!value) return null
  const ceuNum = parseCeuNumber(value)
  if (ceuNum !== null) return formatCeuCode(ceuNum)
  return value
}

const normalizeIncomingZohoCode = (code?: string | null): string | null => {
  const value = String(code || '').trim().toUpperCase()
  if (!value) return null
  if (value.startsWith('CEU')) {
    // Des de Zoho nomÃ©s acceptem CEUXXXX (4 dÃ­gits exactes)
    return /^CEU\d{4}$/.test(value) ? value : null
  }
  return value
}

async function cleanupGrocTaronjaStageDocs(
  idsVerd: Set<string>,
  idsGroc: Set<string>,
  idsTaronja: Set<string>,
  eligibleZohoIds: ReadonlySet<string>,
  zohoById: ReadonlyMap<string, ZohoDeal>,
  existingDocs?: {
    groc?: StageSnapshotMap
    taronja?: StageSnapshotMap
  }
): Promise<void> {
  const colNeteja = [
    {
      name: 'stage_groc',
      idsActuals: idsGroc,
      docs: existingDocs?.groc ? Array.from(existingDocs.groc.values()) : null,
    },
    {
      name: 'stage_taronja',
      idsActuals: idsTaronja,
      docs: existingDocs?.taronja ? Array.from(existingDocs.taronja.values()) : null,
    },
  ] as const

  for (const { name, idsActuals, docs } of colNeteja) {
    const stageDocs = docs ?? (await firestore.collection(name).get()).docs
    let batch = firestore.batch()
    let pendingWrites = 0

    const flush = async () => {
      if (pendingWrites === 0) return
      await batch.commit()
      batch = firestore.batch()
      pendingWrites = 0
    }

    for (const doc of stageDocs) {
      const id = doc.id
      const data = doc.data()

      if (idsVerd.has(id)) {
        batch.delete(doc.ref)
        pendingWrites += 1
        console.log(`ðŸ§¹ Eliminat de ${name} (ara Ã©s verd): ${id}`)
      } else if (!idsActuals.has(id)) {
        const isLostZohoTaronja =
          name === 'stage_taronja' &&
          data?.origen === 'zoho' &&
          isLostZohoStage(zohoById.get(id)?.Stage || '')
        if (isLostZohoTaronja) continue

        const absentFromSyncedStages =
          !idsVerd.has(id) && !idsGroc.has(id) && !idsTaronja.has(id)
        if (
          absentFromSyncedStages &&
          eligibleZohoIds.has(id) &&
          hasAnyManualCalendarOverride(data)
        ) {
          console.info(
            `[zoho-sync] Conservat ${name}/${id}: canvis manuals de calendari tenen prioritat`
          )
          continue
        }
        batch.delete(doc.ref)
        pendingWrites += 1
        console.log(`ðŸ§¹ Eliminat de ${name} (ja no Ã©s ${name} a Zoho): ${id}`)
      }

      if (pendingWrites >= MAX_BATCH_WRITES) {
        await flush()
      }
    }

    await flush()
  }

  console.info('âœ¨ Neteja stage_groc i stage_taronja completada')
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// SYNC PRINCIPAL
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

type SyncZohoDealsOptions = {
  includeAttachments?: boolean
  forceFullSync?: boolean
}

const EMPTY_ATTACHMENT_SYNC_RESULT = {
  fields: {} as Record<string, unknown>,
  stats: {
    checked: 0,
    downloaded: 0,
    reused: 0,
    deletedFromStorage: 0,
  },
}

type AttachmentSyncTotals = {
  attachmentsChecked: number
  attachmentsDownloaded: number
  attachmentsReused: number
  attachmentsDeletedFromStorage: number
}

const MAX_BATCH_WRITES = 450
const ZOHO_SYNC_CONCURRENCY = 4
const ZOHO_SYNC_STATE_COLLECTION = 'internal_sync_state'
const ZOHO_SYNC_STATE_DOC_ID = 'zoho_deals'
const ZOHO_SYNC_OVERLAP_MS = 15 * 60 * 1000

type StageSnapshotMap = Map<string, FirebaseFirestore.QueryDocumentSnapshot>

type ZohoSyncState = {
  lastSuccessfulSyncAt?: string
  lastAttemptedSyncAt?: string
  lastMode?: 'full' | 'incremental'
  updatedAt?: string
}

type ManualReplacementMap = Map<
  string,
  { createdAt: string; mergedFromManualId: string }
>

type StageDealToWrite = {
  collection: 'stage_verd' | 'stage_groc' | 'stage_taronja'
  deal: NormalizedDeal
  dataToSave: Record<string, unknown>
}

const STAGE_TRANSACTION_WRITES = 40

/**
 * Confirma els canvis de Zoho contra la versio mes recent de Firestore.
 *
 * La sincronitzacio pot tardar prou (especialment amb adjunts) perque un usuari
 * editi el calendari despres de la lectura inicial. Fer aquesta ultima lectura
 * dins la mateixa transaccio evita que una escriptura de Zoho feta amb dades
 * obsoletes sobreescrigui una modificacio manual concurrent.
 */
async function commitStageDealsPreservingLatestManualChanges(
  writes: StageDealToWrite[]
): Promise<void> {
  if (writes.length === 0) return

  await firestore.runTransaction(async (tx) => {
    const refs = writes.map(({ collection, deal }) =>
      firestore.collection(collection).doc(deal.idZoho)
    )
    const latestSnapshots = await tx.getAll(...refs)

    writes.forEach(({ dataToSave }, index) => {
      const latest = latestSnapshots[index]
      const latestData = latest.exists ? latest.data() : undefined
      tx.set(
        refs[index],
        preserveLocalCalendarChanges(dataToSave, latestData),
        { merge: true }
      )
    })
  })
}

async function readStageDocs(collection: string): Promise<StageSnapshotMap> {
  const snap = await firestore.collection(collection).get()
  return new Map(snap.docs.map((doc) => [doc.id, doc]))
}

async function cancelLostZohoDealsInStage(
  collectionName: 'stage_verd' | 'stage_taronja',
  existingDocs: StageSnapshotMap,
  zohoById: ReadonlyMap<string, ZohoDeal>
): Promise<number> {
  let batch = firestore.batch()
  let pending = 0
  let cancelled = 0

  const flush = async () => {
    if (pending === 0) return
    await batch.commit()
    batch = firestore.batch()
    pending = 0
  }

  for (const doc of existingDocs.values()) {
    const data = doc.data()
    if (data?.origen !== 'zoho') continue

    const zohoDeal = zohoById.get(doc.id)
    if (!zohoDeal || !isLostZohoStage(zohoDeal.Stage)) continue

    const now = new Date().toISOString()
    const wasAlreadyCancelled = data.cancelled === true
    batch.set(
      doc.ref,
      {
        Stage: zohoDeal.Stage,
        cancelled: true,
        cancelledAt:
          wasAlreadyCancelled && typeof data.cancelledAt === 'string'
            ? data.cancelledAt
            : now,
        cancelledByUserId: wasAlreadyCancelled
          ? (data.cancelledByUserId ?? null)
          : null,
        cancelledByName: wasAlreadyCancelled
          ? (data.cancelledByName ?? 'Zoho')
          : 'Zoho',
        cancellationSource: wasAlreadyCancelled
          ? (data.cancellationSource ?? null)
          : 'zoho-stage-lost',
        updatedAt: now,
        lastWriteSource: 'zoho-sync',
        lastWriteAt: now,
      },
      { merge: true }
    )
    pending += 1
    if (!wasAlreadyCancelled) cancelled += 1

    if (pending >= MAX_BATCH_WRITES) await flush()
  }

  await flush()
  if (cancelled > 0) {
    console.info(
      `[zoho-sync] Cancel·lats ${cancelled} esdeveniments de ${collectionName} per etapa perduda a Zoho`
    )
  }
  return cancelled
}

async function repairStoredManualOverrides(
  existingVerd: StageSnapshotMap,
  todayISO: string
): Promise<number> {
  let batch = firestore.batch()
  let pending = 0
  let repaired = 0

  const flush = async () => {
    if (pending === 0) return
    await batch.commit()
    batch = firestore.batch()
    pending = 0
  }

  for (const doc of existingVerd.values()) {
    const data = doc.data()
    const eventDate = String(data.DataInici || '').slice(0, 10)
    if (!eventDate || eventDate < todayISO) continue

    const fields = buildManualOverrideRepair(data)
    if (Object.keys(fields).length === 0) continue

    const now = new Date().toISOString()
    batch.update(firestore.collection('stage_verd').doc(doc.id), {
      ...fields,
      updatedAt: now,
      lastWriteSource: 'manual-override-repair',
      lastWriteAt: now,
    })
    pending += 1
    repaired += 1
    if (pending >= MAX_BATCH_WRITES) await flush()
  }

  await flush()
  if (repaired > 0) {
    console.warn(
      `[zoho-sync] Reparats ${repaired} documents sobreescrits per un escriptor antic`
    )
  }
  return repaired
}

function parseZohoModifiedTimeMs(value?: string | null): number | null {
  const raw = String(value || '').trim()
  if (!raw) return null
  const ms = Date.parse(raw)
  return Number.isFinite(ms) ? ms : null
}

async function readZohoSyncState(): Promise<ZohoSyncState> {
  const snap = await firestore
    .collection(ZOHO_SYNC_STATE_COLLECTION)
    .doc(ZOHO_SYNC_STATE_DOC_ID)
    .get()
  return (snap.data() as ZohoSyncState | undefined) || {}
}

async function writeZohoSyncState(state: ZohoSyncState): Promise<void> {
  await firestore
    .collection(ZOHO_SYNC_STATE_COLLECTION)
    .doc(ZOHO_SYNC_STATE_DOC_ID)
    .set(
      {
        ...state,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    )
}

function addAttachmentStats(
  totals: AttachmentSyncTotals,
  stats: typeof EMPTY_ATTACHMENT_SYNC_RESULT.stats
) {
  totals.attachmentsChecked += stats.checked
  totals.attachmentsDownloaded += stats.downloaded
  totals.attachmentsReused += stats.reused
  totals.attachmentsDeletedFromStorage += stats.deletedFromStorage
}

async function buildStageDataToSave({
  deal,
  existingDoc,
  includeAttachments,
  moduleName,
  zohoById,
  manualReplacements,
  manuals,
  totals,
}: {
  deal: NormalizedDeal
  existingDoc?: FirebaseFirestore.DocumentData
  includeAttachments: boolean
  moduleName: string
  zohoById: Map<string, ZohoDeal>
  manualReplacements: ManualReplacementMap
  manuals: ManualReserveDoc[]
  totals: AttachmentSyncTotals
}) {
  const zohoAttachments = includeAttachments
    ? await buildZohoAttachmentFields(
        moduleName,
        deal.idZoho,
        zohoById.get(deal.idZoho),
        existingDoc
      )
    : EMPTY_ATTACHMENT_SYNC_RESULT

  addAttachmentStats(totals, zohoAttachments.stats)

  const now = new Date().toISOString()
  return applyManualCreatedAtPreserve(
    {
      ...preserveLocalCalendarChanges(cleanUndefined(deal), existingDoc),
      ...zohoAttachments.fields,
      lastWriteSource: 'zoho-sync',
      lastWriteAt: now,
    },
    deal.idZoho,
    manualReplacements,
    stripInvalidManualMerge(
      existingDoc,
      {
        idZoho: deal.idZoho,
        Comercial: deal.Comercial,
        NomEvent: deal.NomEvent,
        NomClient: deal.NomClient,
        Ubicacio: deal.Ubicacio,
        DataInici: deal.DataInici,
        DataOpcional: deal.DataOpcional,
      },
      manuals
    )
  )
}

async function refreshExistingZohoStageAttachments({
  includeAttachments,
  moduleName,
  zohoById,
  totals,
  existingByCollection,
  skipDealIds,
}: {
  includeAttachments: boolean
  moduleName: string
  zohoById: Map<string, ZohoDeal>
  totals: AttachmentSyncTotals
  existingByCollection: Record<string, StageSnapshotMap>
  skipDealIds: ReadonlySet<string>
}) {
  if (!includeAttachments) return

  let batch = firestore.batch()
  let batchCount = 0

  const flushBatch = async () => {
    if (batchCount === 0) return
    await batch.commit()
    batch = firestore.batch()
    batchCount = 0
  }

  for (const [collectionName, docs] of Object.entries(existingByCollection)) {
    for (const doc of docs.values()) {
      const existingDoc = doc.data()
      if (existingDoc?.origen !== 'zoho') continue
      if (skipDealIds.has(doc.id)) continue

      const zohoDeal = zohoById.get(doc.id)
      if (!zohoDeal) continue

      const zohoAttachments = await buildZohoAttachmentFields(
        moduleName,
        doc.id,
        zohoDeal,
        existingDoc
      )
      addAttachmentStats(totals, zohoAttachments.stats)

      if (Object.keys(zohoAttachments.fields).length === 0) continue
      batch.set(
        firestore.collection(collectionName).doc(doc.id),
        zohoAttachments.fields,
        { merge: true }
      )
      batchCount += 1

      if (batchCount >= MAX_BATCH_WRITES) {
        await flushBatch()
      }
    }
  }

  await flushBatch()
}

async function syncStageCollections({
  normalized,
  zohoById,
  includeAttachments,
  moduleName,
  manualReplacements,
  manuals,
  totals,
  fullSync,
}: {
  normalized: NormalizedDeal[]
  zohoById: Map<string, ZohoDeal>
  includeAttachments: boolean
  moduleName: string
  manualReplacements: ManualReplacementMap
  manuals: ManualReserveDoc[]
  totals: AttachmentSyncTotals
  fullSync: boolean
}) {
  const idsVerd = new Set<string>()
  const idsGroc = new Set<string>()
  const idsTaronja = new Set<string>()

  for (const deal of normalized) {
    if (deal.collection === 'verd') idsVerd.add(deal.idZoho)
    else if (deal.collection === 'groc') idsGroc.add(deal.idZoho)
    else if (deal.collection === 'taronja') idsTaronja.add(deal.idZoho)
  }

  const [existingVerd, existingGroc, existingTaronja] = await Promise.all([
    readStageDocs('stage_verd'),
    readStageDocs('stage_groc'),
    readStageDocs('stage_taronja'),
  ])

  await repairStoredManualOverrides(existingVerd, new Date().toISOString().slice(0, 10))
  await cancelLostZohoDealsInStage('stage_verd', existingVerd, zohoById)
  await cancelLostZohoDealsInStage('stage_taronja', existingTaronja, zohoById)

  const getExistingStageDoc = (id: string) =>
    existingVerd.get(id)?.data() ||
    existingGroc.get(id)?.data() ||
    existingTaronja.get(id)?.data()

  const buildDealsData = (deals: NormalizedDeal[]) =>
    Promise.all(
      deals.map(async (deal) => ({
        deal,
        dataToSave: await buildStageDataToSave({
          deal,
          existingDoc: getExistingStageDoc(deal.idZoho),
          includeAttachments,
          moduleName,
          zohoById,
          manualReplacements,
          manuals,
          totals,
        }),
      }))
    )

  let pendingVerd: StageDealToWrite[] = []

  const flushVerd = async () => {
    if (pendingVerd.length === 0) return
    const writes = pendingVerd
    pendingVerd = []
    await commitStageDealsPreservingLatestManualChanges(writes)
  }

  const verdDeals = normalized.filter((deal) => deal.collection === 'verd')
  for (let offset = 0; offset < verdDeals.length; offset += ZOHO_SYNC_CONCURRENCY) {
    const builtDeals = await buildDealsData(
      verdDeals.slice(offset, offset + ZOHO_SYNC_CONCURRENCY)
    )
    for (const { deal, dataToSave } of builtDeals) {
      pendingVerd.push({ collection: 'stage_verd', deal, dataToSave })
      if (pendingVerd.length >= STAGE_TRANSACTION_WRITES) {
        await flushVerd()
      }
    }
  }

  await flushVerd()
  console.info(`stage_verd actualitzat: ${idsVerd.size} deals`)

  let pendingOthers: StageDealToWrite[] = []
  let wroteOthers = false

  const flushOthers = async () => {
    if (pendingOthers.length === 0) return
    const writes = pendingOthers
    pendingOthers = []
    await commitStageDealsPreservingLatestManualChanges(writes)
    wroteOthers = true
  }

  const otherDeals = normalized.filter(
    (deal) =>
      !idsVerd.has(deal.idZoho) &&
      (deal.collection === 'groc' || deal.collection === 'taronja')
  )
  for (let offset = 0; offset < otherDeals.length; offset += ZOHO_SYNC_CONCURRENCY) {
    const builtDeals = await buildDealsData(
      otherDeals.slice(offset, offset + ZOHO_SYNC_CONCURRENCY)
    )
    for (const { deal, dataToSave } of builtDeals) {
      const collection = deal.collection === 'groc' ? 'stage_groc' : 'stage_taronja'
      pendingOthers.push({ collection, deal, dataToSave })

      if (pendingOthers.length >= STAGE_TRANSACTION_WRITES) {
        await flushOthers()
      }
    }
  }

  await flushOthers()
  if (wroteOthers) {
    console.info('Groc/taronja escrits respectant la prioritat de verd')
  } else {
    console.info('Cap actualitzacio groc/taronja en aquest sync')
  }

  if (fullSync) {
    const eligibleZohoIds = new Set(
      Array.from(zohoById.entries())
        .filter(([, zohoDeal]) => classifyZohoDealStage(zohoDeal) !== null)
        .map(([id]) => id)
    )
    await cleanupGrocTaronjaStageDocs(
      idsVerd,
      idsGroc,
      idsTaronja,
      eligibleZohoIds,
      zohoById,
      {
        groc: existingGroc,
        taronja: existingTaronja,
      }
    )

    let verdCleanupBatch = firestore.batch()
    let verdCleanupCount = 0
    let verdMissingFromZohoSnapshot = 0
    const flushVerdCleanup = async () => {
      if (verdCleanupCount === 0) return
      await verdCleanupBatch.commit()
      verdCleanupBatch = firestore.batch()
      verdCleanupCount = 0
    }

    for (const doc of existingVerd.values()) {
      const id = doc.id
      const data = doc.data() as { origen?: string }
      if (data?.origen !== 'zoho') continue

      // La normalització ja incorpora les excepcions específiques de cada LN.
      // Si l'objectiu calculat és verd, la regla genèrica (que no coneix la LN)
      // no ha de tornar a classificar ni eliminar aquest document.
      if (idsVerd.has(id)) continue

      const zoho = zohoById.get(id)
      if (!zoho) {
        // Una resposta paginada incompleta o una incidència temporal de Zoho no
        // demostra que l'oportunitat s'hagi eliminat. Conservem el document; les
        // etapes explícitament perdudes ja es cancel·len més amunt.
        verdMissingFromZohoSnapshot += 1
        continue
      }

      const group = classifyZohoDealStage(zoho)
      if (group !== 'verd') {
        if (isLostZohoStage(zoho.Stage || '')) {
          continue
        }
        const movedToSyncedStage = idsGroc.has(id) || idsTaronja.has(id)
        if (
          group !== null &&
          !movedToSyncedStage &&
          hasAnyManualCalendarOverride(doc.data())
        ) {
          console.info(
            `[zoho-sync] Conservat stage_verd/${id}: canvis manuals de calendari tenen prioritat`
          )
          continue
        }
        verdCleanupBatch.delete(doc.ref)
        verdCleanupCount += 1
        const reason =
          group === 'groc'
            ? 'ara es groc'
            : group === 'taronja'
              ? 'ara es taronja'
              : 'ja no es verd'
        console.log(`Eliminat de stage_verd (${reason}): ${id}`)
        if (verdCleanupCount >= MAX_BATCH_WRITES) {
          await flushVerdCleanup()
        }
      }
    }

    await flushVerdCleanup()
    if (verdMissingFromZohoSnapshot > 0) {
      console.warn(
        `[zoho-sync] Conservats ${verdMissingFromZohoSnapshot} documents de stage_verd absents de la instantània de Zoho`
      )
    }
    return
  }

  let moveBatch = firestore.batch()
  let moveBatchCount = 0
  const flushMoveBatch = async () => {
    if (moveBatchCount === 0) return
    await moveBatch.commit()
    moveBatch = firestore.batch()
    moveBatchCount = 0
  }

  for (const deal of normalized) {
    const id = deal.idZoho
    const targetCollection =
      deal.collection === 'verd'
        ? 'stage_verd'
        : deal.collection === 'groc'
          ? 'stage_groc'
          : deal.collection === 'taronja'
            ? 'stage_taronja'
            : null
    if (!targetCollection) continue

    for (const collectionName of ['stage_verd', 'stage_groc', 'stage_taronja'] as const) {
      if (collectionName === targetCollection) continue
      const existingDoc =
        collectionName === 'stage_verd'
          ? existingVerd.get(id)
          : collectionName === 'stage_groc'
            ? existingGroc.get(id)
            : existingTaronja.get(id)
      if (!existingDoc) continue
      moveBatch.delete(existingDoc.ref)
      moveBatchCount += 1
      if (moveBatchCount >= MAX_BATCH_WRITES) {
        await flushMoveBatch()
      }
    }
  }

  await flushMoveBatch()

  await refreshExistingZohoStageAttachments({
    includeAttachments,
    moduleName,
    zohoById,
    totals,
    existingByCollection: {
      stage_verd: existingVerd,
      stage_groc: existingGroc,
      stage_taronja: existingTaronja,
    },
    skipDealIds: new Set(normalized.map((deal) => deal.idZoho)),
  })
}

export async function syncZohoDealsToFirestore(options: SyncZohoDealsOptions = {}): Promise<{
  totalCount: number
  createdCount: number
  deletedCount: number
  manualReplacedCount: number
  attachmentsChecked: number
  attachmentsDownloaded: number
  attachmentsReused: number
  attachmentsDeletedFromStorage: number
}> {
  console.info('ðŸš€ Iniciant sincronitzaciÃ³ Zoho â†’ Firestore')
  const includeAttachments = options.includeAttachments === true
  const syncStartedAt = Date.now()

  const todayISO = new Date().toISOString().slice(0, 10)
  const syncStartedAtIso = new Date(syncStartedAt).toISOString()
  const moduleName = process.env.ZOHO_CRM_MODULE || 'Deals'
  const attachmentTotals: AttachmentSyncTotals = {
    attachmentsChecked: 0,
    attachmentsDownloaded: 0,
    attachmentsReused: 0,
    attachmentsDeletedFromStorage: 0,
  }
  const baseFields =
    'id,Deal_Name,Modified_Time,Account_Name,Stage,Tipo_de_lead,Pipeline,Servicio_texto,Men_texto,Data_opcional,N_mero_de_invitados,N_mero_de_personas_del_evento,Finca_2,Espai_2,Fecha_del_evento,Fecha_y_hora_del_evento,Hora_esdeveniment,Hora_Fi_Boda,Hora_Fi_Evento,Duraci_n_del_evento,Owner,Responsable,Comercial_Interna,Data_i_hora,Ubicaci,Ubicaci_1a_Part,Ubicaci_2a_part,Pax,Data_1_Prova_Men,Auto_data_1a_part,Data_enviament_Forms,Comensals,Data_2a_Part_Tast,Auto_Data_2a_Part,Hora,Observacions_2a_Part,Comensals_2a,Tipus_Tast_de_Men,Fecha_de_petici_n,Precio_Total,Amount,Observacions,Description,Fulla_d_enc_rrec,Full_de_Tast,Full_de_modificacions,Full_modificacions,Arxiu_PM,Arxiu_TM,Arxiu_TM2'
  const fullTastingFields =
    'id,Ubicaci_Tast_Sencer,Data_Tast_Sencer,Data_Tast_Sencer1,Arxiu_PM3'
  const fields = ZOHO_EXTRA_RESPONSABLE_FIELD
    ? `${baseFields},${ZOHO_EXTRA_RESPONSABLE_FIELD}`
    : baseFields

  const previousSyncState = await readZohoSyncState()
  const previousSyncMs = options.forceFullSync
    ? null
    : parseZohoModifiedTimeMs(previousSyncState.lastSuccessfulSyncAt)
  const incrementalCutoffMs =
    previousSyncMs !== null ? Math.max(0, previousSyncMs - ZOHO_SYNC_OVERLAP_MS) : null
  const fullSync = incrementalCutoffMs === null

  await writeZohoSyncState({
    lastAttemptedSyncAt: syncStartedAtIso,
    lastMode: fullSync ? 'full' : 'incremental',
  })

  // 1ï¸âƒ£ Llegir oportunitats amb paginaciÃ³
  const allDeals: ZohoDeal[] = []
  let stoppedByIncrementalCutoff = false
  let pageToken: string | null = null
  const usedPageTokens = new Set<string>()
  for (;;) {
    const paginationParam = pageToken
      ? `page_token=${encodeURIComponent(pageToken)}`
      : 'page=1'
    const res = await zohoFetchV8<{
      data?: ZohoDeal[]
      info?: {
        more_records?: boolean
        next_page_token?: string | null
      }
    }>(
      `/${moduleName}?fields=${fields}&${paginationParam}&per_page=200&sort_by=Modified_Time&sort_order=desc`
    )
    const data = res.data ?? []
    if (data.length === 0) break

    if (incrementalCutoffMs === null) {
      allDeals.push(...data)
    } else {
      const pageRecords = data.filter((deal) => {
        const modifiedMs = parseZohoModifiedTimeMs(deal.Modified_Time)
        return modifiedMs === null || modifiedMs >= incrementalCutoffMs
      })
      allDeals.push(...pageRecords)

      const oldestRecord = data[data.length - 1]
      const oldestModifiedMs = parseZohoModifiedTimeMs(oldestRecord?.Modified_Time)
      if (oldestModifiedMs !== null && oldestModifiedMs < incrementalCutoffMs) {
        stoppedByIncrementalCutoff = true
        break
      }
    }

    const nextPageToken = String(res.info?.next_page_token || '').trim()
    if (res.info?.more_records === false || !nextPageToken) break
    if (usedPageTokens.has(nextPageToken)) {
      throw new Error('Zoho ha retornat un page_token repetit')
    }
    usedPageTokens.add(nextPageToken)
    pageToken = nextPageToken
  }

  console.info(`ðŸ“¦ Rebudes ${allDeals.length} oportunitats`)

  // 2ï¸âƒ£ Filtrar nomÃ©s oportunitats amb data dâ€™avui o futura
  const today = new Date().toISOString().slice(0, 10)
  const filteredDeals = allDeals.filter((d) => {
    const eventDate =
      parseZohoDate(d.Fecha_del_evento) ||
      parseZohoDate(d.Fecha_y_hora_del_evento)
    const optionalDate = isPreReservationStage(d.Stage)
      ? parseZohoDate(d.Data_opcional)
      : null
    return Boolean(
      (eventDate && eventDate >= today) ||
      (optionalDate && optionalDate >= today)
    )
  })

  // Zoho v8 limita `fields` a 50. El llistat principal en demana exactament
  // 50 i només completem els quatre camps exclusius del Tast sencer per a les
  // oportunitats que realment els necessiten.
  const fullTastingDeals = filteredDeals.filter((deal) =>
    String(deal.Tipus_Tast_de_Men || '').trim().toLocaleLowerCase('ca') ===
      'tast sencer'
  )
  for (
    let offset = 0;
    offset < fullTastingDeals.length;
    offset += ZOHO_SYNC_CONCURRENCY
  ) {
    await Promise.all(
      fullTastingDeals
        .slice(offset, offset + ZOHO_SYNC_CONCURRENCY)
        .map(async (deal) => {
          const detail = await zohoFetchV8<{ data?: ZohoDeal[] }>(
            `/${moduleName}/${encodeURIComponent(String(deal.id))}?fields=${fullTastingFields}`
          )
          Object.assign(deal, detail.data?.[0] || {})
        })
    )
  }
  console.info(
    `[zoho-sync] mode=${fullSync ? 'full' : 'incremental'} dealsCarregats=${allDeals.length} futurs=${filteredDeals.length} tastSencer=${fullTastingDeals.length} includeAttachments=${includeAttachments} cutoff=${incrementalCutoffMs ? new Date(incrementalCutoffMs).toISOString() : 'none'} stoppedByCutoff=${stoppedByIncrementalCutoff}`
  )

  // 3ï¸âƒ£ FunciÃ³ per determinar LN segons propietari (Owner)
  const ownerLnCache = new Map<string, Promise<string>>()
  const getLN = (ownerId?: string): Promise<string> => {
    if (!ownerId) return Promise.resolve('Altres')

    const cached = ownerLnCache.get(ownerId)
    if (cached) return cached

    const pending = (async () => {
      try {
        const res = await zohoFetch<{ users: { role?: { name?: string } }[] }>(
          `/users/${ownerId}`
        )
        const role = res.users?.[0]?.role?.name?.toLowerCase() ?? ''

        if (role.includes('bodas')) return 'Casaments'
        if (role.includes('corporativo') || role.includes('empresa')) return 'Empresa'
        if (role.includes('comida preparada') || role.includes('preparada')) {
          return 'Menjar Preparat'
        }
        return 'Agenda'
      } catch {
        return 'Agenda'
      }
    })()

    ownerLnCache.set(ownerId, pending)
    return pending
  }

  // 3ï¸âƒ£ bis â€“ Index de finques per matching avanÃ§at (per bloc 5 i bloc 8)
  const finquesMatchSnap = await firestore.collection('finques').get()

  const findFincaForUbicacio = buildFincaMatcher({
    docs: finquesMatchSnap.docs,
    normalizeSyncedCode,
    normalizeIncomingZohoCode,
    extractCodeFromName,
    isBadCode,
  })

  const normalized = await normalizeZohoDeals(filteredDeals, {
    parseZohoDate,
    parseZohoTime,
    getLN,
    lnForMartaGranatoCommercial,
    stripCode,
    normalizeIncomingZohoCode,
    extractCodeFromName,
    isBadCode,
    hasRestaurantKeyword,
    findFincaForUbicacio,
    extractZohoDisplayName,
    operativeResponsableFromZohoDeal,
    fincaLnForDeal,
  })

  console.info(`âœ… Oportunitats vÃ lides: ${normalized.length}`)
  console.info(
    `[zoho-sync] Normalitzats=${normalized.length} stageVerd=${normalized.filter((deal) => deal.collection === 'verd').length} stageGroc=${normalized.filter((deal) => deal.collection === 'groc').length} stageTaronja=${normalized.filter((deal) => deal.collection === 'taronja').length}`
  )

  let manualReplacedCount = 0
  let manualReplacements = new Map<
    string,
    { createdAt: string; mergedFromManualId: string }
  >()
  let manualIdsToDeleteAfterStageWrite: string[] = []
  let manuals: ManualReserveDoc[] = []

  try {
    const manualSnap = await firestore
      .collection(SPACES_MANUAL_RESERVES_COLLECTION)
      .get()
    manuals = manualSnap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<ManualReserveDoc, 'id'>),
    }))
    const replacementResult = resolveManualReserveReplacements(
      manuals,
      normalized.map((deal) => ({
        idZoho: deal.idZoho,
        Comercial: deal.Comercial,
        NomEvent: deal.NomEvent,
        NomClient: deal.NomClient,
        Ubicacio: deal.Ubicacio,
        DataInici: deal.DataInici,
        DataOpcional: deal.DataOpcional,
      }))
    )
    manualReplacements = replacementResult.byZohoId
    manualReplacedCount = replacementResult.replacedCount
    manualIdsToDeleteAfterStageWrite = replacementResult.manualIdsToDelete
  } catch (manualErr) {
    console.error(
      'âš ï¸ Error reconciliant reserves manuals amb Zoho (sync continua):',
      manualErr
    )
  }

  const zohoById = new Map<string, ZohoDeal>()
  for (const d of allDeals) {
    if (d?.id) zohoById.set(String(d.id), d)
  }

  // 6ï¸âƒ£ Esborrar antics (nomÃ©s taronja i groc per DataInici < avui)
  let deleted = 0
  for (const col of ['stage_taronja', 'stage_groc']) {
    const snap = await firestore.collection(col).get()
    let deleteBatch = firestore.batch()
    let deleteBatchCount = 0

    const flushDeleteBatch = async () => {
      if (deleteBatchCount === 0) return
      await deleteBatch.commit()
      deleteBatch = firestore.batch()
      deleteBatchCount = 0
    }

    for (const doc of snap.docs) {
      const data = doc.data()
      const primaryDate = String(data.DataInici || '').slice(0, 10)
      const optionalDate = String(data.DataOpcional || '').slice(0, 10)
      if (primaryDate >= todayISO || optionalDate >= todayISO) continue
      if (hasManualDateOverride(data)) {
        console.info(
          `[zoho-sync] Conservat ${col}/${doc.id}: la data passada es una modificacio manual`
        )
        continue
      }
      deleteBatch.delete(doc.ref)
      deleteBatchCount += 1
      deleted += 1

      if (deleteBatchCount >= MAX_BATCH_WRITES) {
        await flushDeleteBatch()
      }
    }

    await flushDeleteBatch()
  }

  await syncStageCollections({
    normalized,
    zohoById,
    includeAttachments,
    moduleName,
    manualReplacements,
    manuals,
    totals: attachmentTotals,
    fullSync,
  })

  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // 8ï¸âƒ£ Actualitzar colÂ·lecciÃ³ FINQUES (matching avanÃ§at)
  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  try {
    const created = await syncFinquesFromDeals({
      deals: normalized,
      normalizeSyncedCode,
      normalizeIncomingZohoCode,
      isBadCode,
      stripCode,
    })
    if (created > 0) {
      console.info(`ðŸ¡ Finques: afegides ${created} noves (sense duplicats).`)
    } else {
      console.info('ðŸ¡ Finques: cap alta nova (matching correcte).')
    }
  } catch (err) {
    console.error('âš ï¸ Error actualitzant finques:', err)
  }

  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // 9ï¸âƒ£ Actualitzar colÂ·lecciÃ³ SERVEIS
  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  try {
    const created = await syncServeisFromDeals({
      deals: allDeals,
      slugify,
    })
    if (created > 0) {
      console.info(`ðŸ§¾ Serveis: afegits ${created} nous (sense esborrar).`)
    } else {
      console.info('ðŸ§¾ Serveis: cap alta nova.')
    }
  } catch (err) {
    console.error('âš ï¸ Error actualitzant serveis:', err)
  }

  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // ðŸ”Ÿ Actualitzar colÂ·lecciÃ³ COMPTES (Account_Name)
  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  try {
    const { upserted } = await syncZohoAccountsFromDeals(allDeals)
    if (upserted > 0) {
      console.info(
        `ðŸ‘¤ Comptes Zoho: ${upserted} actualitzats a spaces_zoho_accounts.`
      )
    } else {
      console.info('ðŸ‘¤ Comptes Zoho: cap Account_Name nou per desar.')
    }
  } catch (err) {
    console.error('âš ï¸ Error actualitzant comptes Zoho:', err)
  }

  if (manualIdsToDeleteAfterStageWrite.length > 0) {
    let manualDeleteBatch = firestore.batch()
    let manualDeleteCount = 0

    const flushManualDeletes = async () => {
      if (manualDeleteCount === 0) return
      await manualDeleteBatch.commit()
      manualDeleteBatch = firestore.batch()
      manualDeleteCount = 0
    }

    for (const manualId of manualIdsToDeleteAfterStageWrite) {
      manualDeleteBatch.delete(
        firestore.collection(SPACES_MANUAL_RESERVES_COLLECTION).doc(manualId)
      )
      manualDeleteCount += 1
      if (manualDeleteCount >= MAX_BATCH_WRITES) {
        await flushManualDeletes()
      }
    }
    await flushManualDeletes()
    console.info(
      `ðŸŸ£ Reserves manuals substituÃ¯des per Zoho: ${manualReplacedCount}`
    )
  }

  console.info('ðŸ”¥ Firestore sincronitzat correctament')
  const durationMs = Date.now() - syncStartedAt
  console.info(
    `[zoho-sync] resum durationMs=${durationMs} totalDeals=${allDeals.length} normalized=${normalized.length} deleted=${deleted} manualReplaced=${manualReplacedCount} attachmentsChecked=${attachmentTotals.attachmentsChecked} attachmentsDownloaded=${attachmentTotals.attachmentsDownloaded} attachmentsReused=${attachmentTotals.attachmentsReused} attachmentsDeletedFromStorage=${attachmentTotals.attachmentsDeletedFromStorage}`
  )
  await writeZohoSyncState({
    lastSuccessfulSyncAt: syncStartedAtIso,
    lastAttemptedSyncAt: syncStartedAtIso,
    lastMode: fullSync ? 'full' : 'incremental',
  })
  return {
    totalCount: allDeals.length,
    createdCount: normalized.length,
    deletedCount: deleted,
    manualReplacedCount,
    attachmentsChecked: attachmentTotals.attachmentsChecked,
    attachmentsDownloaded: attachmentTotals.attachmentsDownloaded,
    attachmentsReused: attachmentTotals.attachmentsReused,
    attachmentsDeletedFromStorage: attachmentTotals.attachmentsDeletedFromStorage,
  }
}
