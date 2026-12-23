import { firestoreAdmin as db } from '@/lib/firebaseAdmin'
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
import { filterAdaLinkedMainEventDuplicates } from '@/lib/calendar/calendarAdaLinkedDuplicates'
import { isHistoricalZohoMissingCancellation } from '@/lib/calendar/calendarCancellation'

const padHhMm = (raw: unknown): string | null => {
  if (raw == null || typeof raw !== 'string') return null
  const s = raw.trim().slice(0, 5)
  return /^\d{2}:\d{2}$/.test(s) ? s : null
}

const structuredEventFiles = (
  data: FirebaseFirestore.DocumentData,
  sourceEventId: string
) =>
  Object.entries(data)
    .filter(
      ([key, value]) =>
        /^(file|zohofile)\d+$/i.test(key) &&
        typeof value === 'string' &&
        value.length > 0
    )
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([key, url]) => ({
      key: `${sourceEventId}:${key}`,
      field: key,
      docId: sourceEventId,
      url: String(url),
      name: typeof data[`${key}Name`] === 'string' ? data[`${key}Name`] : undefined,
      source: typeof data[`${key}Source`] === 'string' ? data[`${key}Source`] : undefined,
    }))

export async function computeCalendarEventsInRange(
  start: string,
  end: string
): Promise<{ events: Record<string, unknown>[] }> {
  if (!isIsoDateDayParam(start) || !isIsoDateDayParam(end)) {
    return { events: [] }
  }

  const collections = ['stage_verd', 'stage_taronja', 'stage_groc']
  const base: Record<string, unknown>[] = []
  const startMs = new Date(`${start}T00:00:00.000Z`).getTime()
  const endMs = new Date(`${end}T23:59:59.999Z`).getTime()

  const docsByCollection = await Promise.all(
    collections.map(async (coll) => ({
      coll,
      results: await Promise.all([
        queryStageCollectionDocsInDateRange(db, coll, start, end),
        queryStageCollectionDocsByDateFieldInRange(
          db,
          coll,
          'DataOpcional',
          start,
          end
        ),
        ...MENU_TASTING_CONFIGS.map(async (config) => {
          const docsByDateField = await Promise.all(
            config.dateFields.map((field) =>
              queryStageCollectionDocsByDateFieldInRange(
                db,
                coll,
                field,
                start,
                end
              )
            )
          )
          return Array.from(
            new Map(
              docsByDateField.flat().map((doc) => [doc.id, doc] as const)
            ).values()
          )
        }),
      ]),
    }))
  )

  for (const { coll, results } of docsByCollection) {
    const [docs, optionalDateDocs, ...tastingDocsByConfig] = results

    for (const doc of docs) {
      const d = doc.data() as FirebaseFirestore.DocumentData

      const dateStart =
        typeof d.DataInici === 'string' ? d.DataInici.slice(0, 10) : null
      const dateEnd =
        typeof d.DataFi === 'string' && d.DataFi.trim()
          ? d.DataFi.slice(0, 10)
          : dateStart

      if (!dateStart) continue

      const mainTimeRaw =
        d.HoraInici ??
        d.horaInici ??
        (d.origen === 'manual' ? d.Hora ?? d.hora : undefined)
      const tStart = padHhMm(mainTimeRaw) || '12:00'
      const hasExplicitStart = Boolean(padHhMm(mainTimeRaw))
      const tEnd =
        padHhMm(d.HoraFi ?? d.horaFi) ||
        (hasExplicitStart ? '23:59' : '12:00')

      const startISO = `${dateStart}T${tStart}:00`
      const endISO = `${dateEnd}T${tEnd}:00`

      const eventStartMs = new Date(startISO).getTime()
      const eventEndMs = new Date(endISO || startISO).getTime()
      if (Number.isNaN(eventStartMs) || Number.isNaN(eventEndMs)) continue
      if (eventEndMs < startMs || eventStartMs > endMs) continue

      const rawSummary =
        typeof d.NomEvent === 'string' ? d.NomEvent : '(Sense titol)'

      const summary = rawSummary.split('/')[0].trim()

      const location = (typeof d.Ubicacio === 'string' ? d.Ubicacio : '')
        .split('(')[0]
        .split('/')[0]
        .replace(/^ZZ\s*/i, '')
        .trim()

      const lnValue = typeof d.LN === 'string' ? d.LN : 'Altres'
      const historicalZohoMissingCancellation = isHistoricalZohoMissingCancellation({
        cancelled: d.cancelled,
        cancellationSource: d.cancellationSource,
        eventDate: dateStart,
      })

      const fileFields: Record<string, string> = {}
      Object.entries(d).forEach(([k, v]) => {
        const lower = k.toLowerCase()
        const isAttachmentField =
          /^(file|zohofile)\d+$/.test(lower)
        if (!isAttachmentField || typeof v !== 'string' || v.length === 0) return
        fileFields[k] = v

        const nameKey = `${k}Name`
        const sourceKey = `${k}Source`
        const mimeKey = `${k}MimeType`
        if (typeof d[nameKey] === 'string' && d[nameKey]) {
          fileFields[nameKey] = String(d[nameKey])
        }
        if (typeof d[sourceKey] === 'string' && d[sourceKey]) {
          fileFields[sourceKey] = String(d[sourceKey])
        }
        if (typeof d[mimeKey] === 'string' && d[mimeKey]) {
          fileFields[mimeKey] = String(d[mimeKey])
        }
      })

      base.push({
        id: doc.id,
        ...fileFields,

        summary,
        start: startISO,
        end: endISO,
        day: dateStart || d.DataInici || '',

        location,
        lnKey: lnValue.toLowerCase(),
        lnLabel: lnValue,
        collection: coll,

        code: d.code || d.Code || d.C_digo || d.codi || d.Codi || '',
        codeConfirmed:
          typeof d.codeConfirmed === 'boolean' ? d.codeConfirmed : undefined,
        codeMatchScore:
          typeof d.codeMatchScore === 'number' ? d.codeMatchScore : undefined,

        comercial: d.Comercial || d.comercial || '',
        ComercialIntern:
          d.ComercialIntern ||
          d.comercialIntern ||
          d.Comercial_Interna ||
          '',
        Responsable: d.Responsable || d.responsable || '',
        servei: d.Servei || d.servei || '',

        origen: d.origen || 'zoho',

        numPax:
          d.NumPax ??
          d.numPax ??
          d.PAX ??
          null,

        ObservacionsZoho:
          d.ObservacionsZoho ??
          d.observacionsZoho ??
          d.Observacions ??
          d.observacions ??
          '',

        stageGroup: d.StageGroup || d.stageGroup || '',
        HoraInici: hasExplicitStart ? tStart : '',
        HoraFi: d.HoraFi || d.horaFi || '',
        cancelled: d.cancelled === true && !historicalZohoMissingCancellation,
        cancelledAt:
          !historicalZohoMissingCancellation && typeof d.cancelledAt === 'string'
            ? d.cancelledAt
            : '',
        cancelledByName:
          !historicalZohoMissingCancellation && typeof d.cancelledByName === 'string'
            ? d.cancelledByName
            : '',
        cancellationReason:
          !historicalZohoMissingCancellation && typeof d.cancellationReason === 'string'
            ? d.cancellationReason
            : '',
        cancellationNoticeSentAt:
          typeof d.cancellationNoticeSentAt === 'string'
            ? d.cancellationNoticeSentAt
            : '',
        adaLinkedMenuTasting: d.adaLinkedMenuTasting === true,
      })
    }

    for (const doc of optionalDateDocs) {
      const d = doc.data() as FirebaseFirestore.DocumentData
      const dateStart =
        typeof d.DataOpcional === 'string' ? d.DataOpcional.slice(0, 10) : null
      const dateEnd =
        typeof d.DataFiOpcional === 'string' && d.DataFiOpcional.trim()
          ? d.DataFiOpcional.slice(0, 10)
          : dateStart
      if (!dateStart || !dateEnd) continue

      const mainTimeRaw = d.HoraInici ?? d.horaInici
      const tStart = padHhMm(mainTimeRaw) || '12:00'
      const hasExplicitStart = Boolean(padHhMm(mainTimeRaw))
      const tEnd =
        padHhMm(d.HoraFi ?? d.horaFi) ||
        (hasExplicitStart ? '23:59' : '12:00')
      const startISO = `${dateStart}T${tStart}:00`
      const endISO = `${dateEnd}T${tEnd}:00`
      const eventStartMs = new Date(startISO).getTime()
      const eventEndMs = new Date(endISO).getTime()
      if (Number.isNaN(eventStartMs) || Number.isNaN(eventEndMs)) continue
      if (eventEndMs < startMs || eventStartMs > endMs) continue

      const rawSummary =
        typeof d.NomEvent === 'string' ? d.NomEvent : '(Sense titol)'
      const lnValue = typeof d.LN === 'string' ? d.LN : 'Altres'
      const fileFields: Record<string, string> = {}
      Object.entries(d).forEach(([key, value]) => {
        if (!/^(file|zohofile)\d+$/i.test(key) || typeof value !== 'string' || !value) return
        fileFields[key] = value
        for (const suffix of ['Name', 'Source', 'MimeType']) {
          const metadataKey = `${key}${suffix}`
          if (typeof d[metadataKey] === 'string' && d[metadataKey]) {
            fileFields[metadataKey] = String(d[metadataKey])
          }
        }
      })

      base.push({
        id: `${doc.id}::optional-date`,
        sourceEventId: doc.id,
        isOptionalReservationDate: true,
        ...fileFields,
        summary: `${rawSummary.split('/')[0].trim()} · Data alternativa`,
        start: startISO,
        end: endISO,
        day: dateStart,
        location: (typeof d.Ubicacio === 'string' ? d.Ubicacio : '')
          .split('(')[0]
          .split('/')[0]
          .replace(/^ZZ\s*/i, '')
          .trim(),
        lnKey: lnValue.toLowerCase(),
        lnLabel: lnValue,
        collection: coll,
        code: d.code || d.Code || d.C_digo || d.codi || d.Codi || '',
        comercial: d.Comercial || d.comercial || '',
        ComercialIntern: d.ComercialIntern || d.comercialIntern || d.Comercial_Interna || '',
        Responsable: d.Responsable || d.responsable || '',
        servei: d.Servei || d.servei || '',
        origen: d.origen || 'zoho',
        numPax: d.NumPax ?? d.numPax ?? d.PAX ?? null,
        ObservacionsZoho: d.ObservacionsZoho ?? d.observacionsZoho ?? d.Observacions ?? d.observacions ?? '',
        stageGroup: d.StageGroup || d.stageGroup || '',
        HoraInici: hasExplicitStart ? tStart : '',
        HoraFi: d.HoraFi || d.horaFi || '',
        cancelled: d.cancelled === true,
        cancelledAt: typeof d.cancelledAt === 'string' ? d.cancelledAt : '',
        cancelledByName: typeof d.cancelledByName === 'string' ? d.cancelledByName : '',
        cancellationReason: typeof d.cancellationReason === 'string' ? d.cancellationReason : '',
      })
    }

    tastingDocsByConfig.forEach((tastingDocs, configIndex) => {
      const config = MENU_TASTING_CONFIGS[configIndex]
      if (!config) return

      for (const doc of tastingDocs) {
        const d = doc.data() as FirebaseFirestore.DocumentData
        const rawSummary =
          typeof d.NomEvent === 'string' ? d.NomEvent : '(Sense titol)'
        const summary = rawSummary.split('/')[0].trim()
        const location = (typeof d.Ubicacio === 'string' ? d.Ubicacio : '')
          .split('(')[0]
          .split('/')[0]
          .replace(/^ZZ\s*/i, '')
          .trim()
        const lnValue = typeof d.LN === 'string' ? d.LN : 'Altres'

        const sourceEvent: Record<string, unknown> = {
          collection: coll,
          summary,
          location,
          lnKey: lnValue.toLowerCase(),
          lnLabel: lnValue,
          code: d.code || d.Code || d.C_digo || d.codi || d.Codi || '',
          codeConfirmed:
            typeof d.codeConfirmed === 'boolean' ? d.codeConfirmed : undefined,
          codeMatchScore:
            typeof d.codeMatchScore === 'number' ? d.codeMatchScore : undefined,
          comercial: d.Comercial || d.comercial || '',
          ComercialIntern:
            d.ComercialIntern || d.comercialIntern || d.Comercial_Interna || '',
          Responsable: d.Responsable || d.responsable || '',
          servei: d.Servei || d.servei || '',
          PreuMenu: d.PreuMenu ?? d.preuMenu ?? null,
          origen: d.origen || 'zoho',
          ObservacionsZoho:
            d.ObservacionsZoho ??
            d.observacionsZoho ??
            d.Observacions ??
            d.observacions ??
            '',
          stageGroup: d.StageGroup || d.stageGroup || '',
          cancelled: d.cancelled === true,
          cancelledAt: typeof d.cancelledAt === 'string' ? d.cancelledAt : '',
          cancelledByName:
            typeof d.cancelledByName === 'string' ? d.cancelledByName : '',
          cancellationReason:
            typeof d.cancellationReason === 'string' ? d.cancellationReason : '',
          cancellationNoticeSentAt:
            typeof d.cancellationNoticeSentAt === 'string'
              ? d.cancellationNoticeSentAt
              : '',
          files: structuredEventFiles(d, doc.id),
        }

        const occurrence = buildMenuTastingOccurrence({
          sourceEvent,
          sourceData: d,
          sourceEventId: doc.id,
          config,
          rangeStart: start,
          rangeEnd: end,
        })
        if (occurrence) base.push(occurrence)
      }
    })
  }

  return {
    events: filterAdaLinkedMainEventDuplicates(
      groupWeddingMenuTastingOccurrences(base)
    ),
  }
}
