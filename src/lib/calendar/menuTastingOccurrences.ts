import { isZohoManagedCancellationSource } from '@/lib/calendar/zohoCancellation'

export type MenuTastingOccurrenceType =
  | 'menu_tasting_1'
  | 'menu_tasting_2'
  | 'menu_tasting_full'
  | 'menu_tasting_company'

type MenuTastingConfig = {
  dateFields: readonly MenuTastingDateField[]
  timeFields: readonly MenuTastingTimeField[]
  paxFields: readonly MenuTastingPaxField[]
  idSuffix: 'pm1' | 'pm2' | 'pms' | 'pme'
  titlePrefix: 'PM_' | 'PM2_' | 'PMS_'
  occurrenceType: MenuTastingOccurrenceType
  filePrefix: 'TM' | 'TM2' | 'PMS' | 'PM'
  locationFields?: readonly MenuTastingLocationField[]
  confirmationField?: 'confirmar_prova'
  includeCodeInTitle?: boolean
  requiredType?: string
}

export type MenuTastingDateField =
  | 'MenuTasting1Date'
  | 'MenuTasting2Date'
  | 'MenuTastingCompanyDate'
  | 'MenuTastingFullDate'
  | 'Data_1_Prova_Men'
  | 'Auto_data_1a_part'
  | 'Data_2a_Part_Tast'
  | 'Auto_Data_2a_Part'
  | 'Data_i_hora'
  | 'Data_Tast_Sencer'
  | 'Data_Tast_Sencer1'

type MenuTastingTimeField =
  | 'Data_1_Prova_Men'
  | 'Hora'
  | 'Data_i_hora'
  | 'HoraInici'
  | 'Hora_esdeveniment'
type MenuTastingPaxField =
  | 'Comensals'
  | 'Comensals_2a'
  | 'Pax'
  | 'N_mero_de_personas_del_evento'
  | 'N_mero_de_invitados'
  | 'NumPax'
type MenuTastingLocationField =
  | 'Ubicaci_1a_Part'
  | 'Ubicaci_2a_part'
  | 'Ubicaci'
  | 'Ubiaci'
  | 'Ubicaci_Tast_Sencer'

export const MENU_TASTING_CONFIGS: readonly MenuTastingConfig[] = [
  {
    dateFields: ['MenuTasting1Date', 'Data_1_Prova_Men', 'Auto_data_1a_part'],
    timeFields: ['Data_1_Prova_Men'],
    paxFields: ['Comensals'],
    idSuffix: 'pm1',
    titlePrefix: 'PM_',
    occurrenceType: 'menu_tasting_1',
    filePrefix: 'TM',
    locationFields: ['Ubicaci_1a_Part'],
  },
  {
    dateFields: ['MenuTasting2Date', 'Data_2a_Part_Tast', 'Auto_Data_2a_Part'],
    timeFields: ['Hora'],
    paxFields: ['Comensals_2a'],
    idSuffix: 'pm2',
    titlePrefix: 'PM2_',
    occurrenceType: 'menu_tasting_2',
    filePrefix: 'TM2',
    locationFields: ['Ubicaci_2a_part'],
  },
  {
    dateFields: [
      'MenuTastingFullDate',
      'Data_Tast_Sencer1',
      'Data_Tast_Sencer',
    ],
    timeFields: ['HoraInici', 'Hora_esdeveniment'],
    paxFields: ['NumPax', 'N_mero_de_personas_del_evento', 'N_mero_de_invitados'],
    idSuffix: 'pms',
    titlePrefix: 'PMS_',
    occurrenceType: 'menu_tasting_full',
    filePrefix: 'PMS',
    locationFields: ['Ubicaci_Tast_Sencer'],
    requiredType: 'Tast sencer',
  },
  {
    dateFields: ['MenuTastingCompanyDate', 'Data_i_hora'],
    timeFields: ['Data_i_hora'],
    paxFields: ['Pax'],
    idSuffix: 'pme',
    titlePrefix: 'PM_',
    occurrenceType: 'menu_tasting_company',
    filePrefix: 'PM',
    locationFields: ['Ubicaci', 'Ubiaci'],
    confirmationField: 'confirmar_prova',
    includeCodeInTitle: false,
  },
] as const

function validIsoDay(year: number, month: number, day: number): string | null {
  const candidate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const parsed = new Date(`${candidate}T00:00:00.000Z`)
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() + 1 === month &&
    parsed.getUTCDate() === day
    ? candidate
    : null
}

export function menuTastingIsoDay(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  const iso = value.match(/(?:^|\D)(\d{4})-(\d{2})-(\d{2})(?!\d)/)
  if (iso) return validIsoDay(Number(iso[1]), Number(iso[2]), Number(iso[3]))

  // Zoho retorna alguns camps de Casaments amb el text visible inclòs,
  // p. ex. "Dissabte (09.01.2027 - 12:30 h)".
  const localized = value.match(/(?:^|\D)(\d{1,2})[./](\d{1,2})[./](\d{4})(?!\d)/)
  if (localized) {
    return validIsoDay(
      Number(localized[3]),
      Number(localized[2]),
      Number(localized[1])
    )
  }

  return null
}

function tastingTime(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const match = raw.trim().match(/(\d{1,2}):(\d{2})/)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return `${String(hour).padStart(2, '0')}:${match[2]}`
}

function isConfirmed(raw: unknown): boolean {
  if (raw === true || raw === 1) return true
  if (typeof raw !== 'string') return false
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
  return ['1', 'true', 'si', 'yes', 'confirmat', 'confirmada'].includes(normalized)
}

function tastingSummary({
  prefix,
  sourceEvent,
  pax,
}: {
  prefix: MenuTastingConfig['titlePrefix']
  sourceEvent: Record<string, unknown>
  pax: unknown
}): string {
  const eventName = String(sourceEvent.summary || '(Sense titol)').trim()
  const code = String(sourceEvent.code || '').trim()
  const location = String(sourceEvent.location || '').trim()
  const paxText = pax == null || String(pax).trim() === '' ? '' : `${String(pax).trim()} pax`

  return [
    `${prefix}${code ? `${code} · ` : ''}${eventName}`,
    location,
    paxText,
  ]
    .filter(Boolean)
    .join(' · ')
}

function menuTastingFiles(
  files: unknown,
  expectedPrefix: MenuTastingConfig['filePrefix']
): unknown {
  if (!Array.isArray(files)) return files

  return files.filter((file) => {
    if (!file || typeof file !== 'object') return false
    const record = file as { name?: unknown; source?: unknown }

    // Els adjunts manuals continuen visibles. Dels camps de fitxer de Zoho,
    // cada prova mostra nomes el seu tipus (TM, TM2 o PM).
    if (record.source !== 'zoho-field-attachment-v8') return true

    const name = String(record.name || '').trim().toUpperCase()
    if (expectedPrefix === 'TM') {
      return name.startsWith('TM') && !name.startsWith('TM2')
    }
    return name.startsWith(expectedPrefix)
  })
}

export function buildMenuTastingOccurrence({
  sourceEvent,
  sourceData,
  sourceEventId,
  config,
  rangeStart,
  rangeEnd,
}: {
  sourceEvent: Record<string, unknown>
  sourceData: Record<string, unknown>
  sourceEventId: string
  config: MenuTastingConfig
  rangeStart: string
  rangeEnd: string
}): Record<string, unknown> | null {
  const cancelledByZoho =
    (sourceData.cancelled === true || sourceEvent.cancelled === true) &&
    isZohoManagedCancellationSource(
      sourceData.cancellationSource ?? sourceEvent.cancellationSource
    )

  // Una cancel·lació manual de l'esdeveniment no elimina necessàriament la seva
  // prova de menú. En canvi, una baixa gestionada per Zoho indica que
  // l'oportunitat ja no és vigent i la PM no s'ha de continuar mostrant.
  if (cancelledByZoho) return null

  const tastingType = String(sourceData.Tipus_Tast_de_Men || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()

  // Un Tast sencer substitueix les antigues PM/PM2; els camps d'aquests blocs
  // poden conservar dates residuals a Zoho, però no són cites independents.
  if (
    tastingType === 'tast sencer' &&
    config.occurrenceType !== 'menu_tasting_full'
  ) {
    return null
  }

  if (
    config.requiredType &&
    tastingType !== config.requiredType.toLowerCase()
  ) {
    return null
  }

  const day = config.dateFields
    .map((field) => menuTastingIsoDay(sourceData[field]))
    .find((value): value is string => value !== null) ?? null
  if (!day || day < rangeStart || day > rangeEnd) return null

  const time = config.timeFields
    .map((field) => tastingTime(sourceData[field]))
    .find((value): value is string => value !== null) ?? '12:00'
  const pax = config.paxFields
    .map((field) => sourceData[field])
    .find((value) => value !== null && value !== undefined && String(value).trim() !== '') ?? null
  const configuredLocation = (config.locationFields || [])
    .map((field) => String(sourceData[field] ?? '').trim())
    .find(Boolean)
    ?.replace(/\s*\([^)]+\)\s*$/, '')
    .trim() || ''
  const occurrenceSourceEvent = configuredLocation
    ? { ...sourceEvent, location: configuredLocation }
    : sourceEvent
  const occurrenceFiles = menuTastingFiles(
    occurrenceSourceEvent.files,
    config.filePrefix
  )
  const summarySourceEvent = config.includeCodeInTitle === false
    ? { ...occurrenceSourceEvent, code: '' }
    : occurrenceSourceEvent

  return {
    ...occurrenceSourceEvent,
    // Una prova amb data és una cita operativa confirmada, independentment de
    // l'etapa comercial de l'esdeveniment pare.
    menuTastingStatus: 'confirmed',
    stageGroup: 'Confirmat',
    cancelled: false,
    cancelledAt: '',
    cancelledByName: '',
    cancellationNoticeSentAt: '',
    files: occurrenceFiles,
    id: `${sourceEventId}::${config.idSuffix}`,
    sourceEventId,
    sourceEventName: String(sourceEvent.summary || '').trim(),
    menuTastingConfirmed: config.confirmationField
      ? isConfirmed(sourceData[config.confirmationField])
      : true,
    calendarOccurrenceType: config.occurrenceType,
    summary: tastingSummary({
      prefix: config.titlePrefix,
      sourceEvent: summarySourceEvent,
      pax,
    }),
    start: `${day}T${time}:00`,
    end: `${day}T${time}:00`,
    day,
    numPax: pax,
    HoraInici: time,
    HoraFi: '',
  }
}

type TastingFile = {
  key: string
  url: string
  name?: string
  source?: string
}

const weddingOccurrenceTypes = new Set<MenuTastingOccurrenceType>([
  'menu_tasting_1',
  'menu_tasting_2',
  'menu_tasting_full',
])

const tastingGroupKeyPart = (raw: unknown) =>
  String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')

const uniqueStrings = (values: unknown[]) =>
  Array.from(new Set(values.map((value) => String(value || '').trim()).filter(Boolean)))

const weddingTastingGroupId = (occurrence: Record<string, unknown>) => {
  const slot = String(occurrence.start || '').replace(/[^0-9]/g, '') || 'sense-data'
  const location = tastingGroupKeyPart(occurrence.location)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'sense-ubicacio'
  return `pmw-${slot}-${location}`
}

const occurrenceFiles = (occurrence: Record<string, unknown>): TastingFile[] =>
  Array.isArray(occurrence.files)
    ? occurrence.files.filter(
        (file): file is TastingFile =>
          Boolean(
            file &&
              typeof file === 'object' &&
              typeof (file as TastingFile).key === 'string' &&
              typeof (file as TastingFile).url === 'string'
          )
      )
    : []

const occurrenceService = (occurrence: Record<string, unknown>) =>
  String(
    occurrence.Servei ?? occurrence.servei ?? occurrence.service ?? ''
  ).trim()

function groupedServiceBreakdown(items: Record<string, unknown>[]) {
  const byService = new Map<
    string,
    { service: string; pax: number; hasPax: boolean }
  >()

  for (const item of items) {
    const service = occurrenceService(item)
    if (!service) continue
    const key = tastingGroupKeyPart(service)
    const numericPax = Number(item.numPax)
    const hasPax = Number.isFinite(numericPax)
    const current = byService.get(key) || { service, pax: 0, hasPax: false }
    current.pax += hasPax ? numericPax : 0
    current.hasPax = current.hasPax || hasPax
    byService.set(key, current)
  }

  return Array.from(byService.values()).map(({ service, pax, hasPax }) => ({
    service,
    pax: hasPax ? pax : null,
  }))
}

/** Agrupa les proves de Casaments simultànies a la mateixa ubicació. */
export function groupWeddingMenuTastingOccurrences(
  occurrences: Record<string, unknown>[]
): Record<string, unknown>[] {
  const groups = new Map<string, Record<string, unknown>[]>()
  const others: Record<string, unknown>[] = []

  for (const occurrence of occurrences) {
    const type = occurrence.calendarOccurrenceType as MenuTastingOccurrenceType | undefined
    if (!type || !weddingOccurrenceTypes.has(type)) {
      others.push(occurrence)
      continue
    }

    const key = [
      String(occurrence.start || ''),
      tastingGroupKeyPart(occurrence.location),
    ].join('::')
    const current = groups.get(key) || []
    current.push(occurrence)
    groups.set(key, current)
  }

  const grouped = Array.from(groups.values()).map((items) => {
    const first = items[0]
    const eventNames = uniqueStrings(items.map((item) => item.sourceEventName))
    const eventIds = uniqueStrings(items.map((item) => item.sourceEventId))
    const codes = uniqueStrings(items.map((item) => item.code))
    const serviceBreakdown = groupedServiceBreakdown(items)
    const combinedService = serviceBreakdown
      .map(({ service, pax }) => `${service}${pax === null ? '' : `: ${pax} pax`}`)
      .join(' / ')
    const sourceEvents = items.map((item) => {
      const commercial = String(item.comercial || item.commercial || '').trim()
      const commercialInternal = String(item.commercialInternal || '').trim()
      return {
        id: String(item.sourceEventId || ''),
        name: String(item.sourceEventName || ''),
        code: String(item.code || ''),
        service: occurrenceService(item),
        pax: Number.isFinite(Number(item.numPax)) ? Number(item.numPax) : null,
        occurrenceType: item.calendarOccurrenceType as MenuTastingOccurrenceType,
        lnKey: String(item.lnKey || '').trim().toLowerCase(),
        lnLabel: String(item.lnLabel || '').trim(),
        ...(commercial ? { commercial } : {}),
        ...(commercialInternal ? { commercialInternal } : {}),
      }
    }).filter((event) => event.id)
    const sourceTastings = items.map((item) => ({
      id: String(item.sourceEventId || ''),
      occurrenceType: item.calendarOccurrenceType as MenuTastingOccurrenceType,
      collection: String(item.collection || 'stage_verd'),
    })).filter((tasting) => tasting.id)
    if (items.length === 1) {
      return {
        ...first,
        id: weddingTastingGroupId(first),
        sourceEventIds: eventIds,
        sourceEvents,
        sourceTastings,
      }
    }

    const totalPax = items.reduce((sum, item) => {
      const value = Number(item.numPax)
      return sum + (Number.isFinite(value) ? value : 0)
    }, 0)
    const location = String(first.location || '').trim()
    const files = items.flatMap((item) => {
      const eventName = String(item.sourceEventName || '').trim()
      return occurrenceFiles(item).map((file) => ({
        ...file,
        name: [eventName, file.name || file.key].filter(Boolean).join(' · '),
      }))
    })
    const summary = [
      `PM_${eventNames.join(' + ') || 'Prova de menú'}`,
      location,
      `${totalPax} pax`,
    ]
      .filter(Boolean)
      .join(' · ')

    return {
      ...first,
      id: weddingTastingGroupId(first),
      sourceEventId: eventIds[0] || first.sourceEventId,
      sourceEventIds: eventIds,
      sourceEvents,
      sourceTastings,
      sourceEventName: eventNames.join(' + '),
      code: codes.join(', '),
      Servei: combinedService,
      servei: combinedService,
      service: combinedService,
      serviceBreakdown,
      summary,
      numPax: totalPax,
      files,
      hasDocuments: items.some((item) => item.hasDocuments === true),
      hasInvalidZohoDocuments: items.some(
        (item) => item.hasInvalidZohoDocuments === true
      ),
      groupedMenuTasting: true,
    }
  })

  return [...others, ...grouped]
}
