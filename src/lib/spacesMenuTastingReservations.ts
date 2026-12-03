import {
  buildMenuTastingOccurrence,
  MENU_TASTING_CONFIGS,
} from '@/lib/calendar/menuTastingOccurrences'

export type SpaceMenuTastingStage = 'verd' | 'taronja' | 'groc'

export type SpaceMenuTastingDetail = {
  sourceEventId: string
  code: string
  eventName: string
  commercial: string
  numPax: number
  occurrenceType: string
}

function text(value: unknown): string {
  return String(value ?? '').trim()
}

function eventCode(data: Record<string, unknown>): string {
  return text(data.code || data.Code || data.C_digo || data.codi || data.Codi)
}

export function buildSpaceMenuTastingReservation({
  sourceData,
  sourceEventId,
  configIndex,
  stage,
  rangeStart,
  rangeEnd,
  createdAtMs = 0,
}: {
  sourceData: Record<string, unknown>
  sourceEventId: string
  configIndex: number
  stage: SpaceMenuTastingStage
  rangeStart: string
  rangeEnd: string
  createdAtMs?: number
}): Record<string, unknown> | null {
  const config = MENU_TASTING_CONFIGS[configIndex]
  if (!config) return null

  const rawLocation = text(sourceData.Ubicacio)
  const location = rawLocation
    .split('(')[0]
    .split('/')[0]
    .replace(/^ZZRestaurant\s*/i, '')
    .replace(/^ZZ\s*/i, '')
    .trim()
  const eventName = text(sourceData.NomEvent).split('/')[0].trim()
  const commercial = text(sourceData.Comercial)
  const ln = text(sourceData.LN)
  const code = eventCode(sourceData)
  const service = text(sourceData.Servei || sourceData.service)
  const observacions = text(
    sourceData.ObservacionsZoho ||
      sourceData.observacionsZoho ||
      sourceData.Observacions ||
      sourceData.observacions
  )

  const occurrence = buildMenuTastingOccurrence({
    sourceEvent: {
      summary: eventName,
      location,
      lnKey: ln.toLowerCase(),
      lnLabel: ln,
      code,
      comercial: commercial,
      servei: service,
      stageGroup: 'Confirmat',
    },
    sourceData,
    sourceEventId,
    config,
    rangeStart,
    rangeEnd,
  })
  if (!occurrence) return null

  const finca = text(occurrence.location)
  const day = text(occurrence.day)
  if (!finca || !day) return null

  const summary = text(occurrence.summary) || `PM_${eventName || 'Prova de menú'}`
  const startTime = text(occurrence.HoraInici)
  const numPax = Number(occurrence.numPax) || 0

  return {
    id: text(occurrence.id),
    sourceEventId,
    finca,
    date: day,
    dateEnd: day,
    ln,
    stage,
    cancelled: false,
    eventName: summary,
    NomEvent: summary,
    commercial,
    Comercial: commercial,
    numPax,
    NumPax: numPax,
    startTime,
    HoraInici: startTime,
    code,
    service: service || 'Prova de menú',
    Servei: service || 'Prova de menú',
    observacions,
    createdAtMs,
    Ubicacio: finca,
    DataInici: day,
    spaceNames: [finca],
    multiSpaceCount: 1,
    isMenuTasting: true,
    calendarOccurrenceType: occurrence.calendarOccurrenceType,
    menuTastingStatus: 'confirmed',
    menuTastingDetails: [
      {
        sourceEventId,
        code,
        eventName,
        commercial,
        numPax,
        occurrenceType: text(occurrence.calendarOccurrenceType),
      } satisfies SpaceMenuTastingDetail,
    ],
  }
}

const STAGE_PRIORITY: Record<SpaceMenuTastingStage, number> = {
  verd: 3,
  taronja: 2,
  groc: 1,
}

function tastingDetails(event: Record<string, unknown>): SpaceMenuTastingDetail[] {
  if (!Array.isArray(event.menuTastingDetails)) return []
  return event.menuTastingDetails.filter(
    (detail): detail is SpaceMenuTastingDetail =>
      !!detail && typeof detail === 'object'
  )
}

/**
 * Reserves d'espai representa ocupacions físiques. Diversos esdeveniments que
 * comparteixen centre, dia i hora en un tast són una sola ocupació, amb els
 * pax sumats i el detall dels esdeveniments disponible al modal.
 */
export function groupSpaceMenuTastingReservations(
  events: Record<string, unknown>[]
): Record<string, unknown>[] {
  const regular: Record<string, unknown>[] = []
  const groups = new Map<string, Record<string, unknown>[]>()

  for (const event of events) {
    if (event.isMenuTasting !== true) {
      regular.push(event)
      continue
    }

    const key = [
      text(event.finca).toLocaleLowerCase('ca'),
      text(event.date),
      text(event.startTime) || '12:00',
    ].join('::')
    const current = groups.get(key) ?? []
    current.push(event)
    groups.set(key, current)
  }

  const grouped = Array.from(groups.values()).map((items) => {
    const sorted = [...items].sort((a, b) => text(a.id).localeCompare(text(b.id)))
    const representative = sorted.reduce((best, candidate) => {
      const bestStage = text(best.stage) as SpaceMenuTastingStage
      const candidateStage = text(candidate.stage) as SpaceMenuTastingStage
      return (STAGE_PRIORITY[candidateStage] || 0) > (STAGE_PRIORITY[bestStage] || 0)
        ? candidate
        : best
    }, sorted[0])
    const details = sorted.flatMap(tastingDetails)
    const numPax = details.reduce((sum, detail) => sum + detail.numPax, 0)
    const sourceEventIds = Array.from(
      new Set(details.map((detail) => detail.sourceEventId).filter(Boolean))
    )

    return {
      ...representative,
      id: `spaces-menu-tasting::${text(sorted[0].id)}`,
      eventName: 'Proves de menú',
      NomEvent: 'Proves de menú',
      commercial: '',
      Comercial: '',
      code: '',
      service: 'Proves de menú',
      Servei: 'Proves de menú',
      numPax,
      NumPax: numPax,
      groupedMenuTasting: true,
      projectOpportunityCount: sourceEventIds.length,
      sourceEventId: sourceEventIds[0] || '',
      sourceEventIds,
      menuTastingDetails: details,
    }
  })

  return [...regular, ...grouped]
}
