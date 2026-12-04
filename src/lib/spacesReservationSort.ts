export type SortableSpaceReservationRow = {
  finca: string
  isOwn?: boolean
  dies?: Array<{
    events?: Array<{
      stage?: unknown
      StageGroup?: unknown
      cancelled?: unknown
      isMenuTasting?: unknown
    }>
  }>
}

const SPACE_STAGE_PRIORITY: Record<string, number> = {
  verd: 0,
  confirmat: 0,
  taronja: 1,
  calentet: 1,
  prereserva: 1,
  groc: 2,
  pressupost: 2,
  pendent: 2,
}

function normalizedStage(value: unknown): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('ca')
    .trim()
}

function spaceStagePriority(row: SortableSpaceReservationRow): number {
  let priority: number | null = null
  let hasCancelledEvent = false
  let hasActiveStage = false

  for (const day of row.dies || []) {
    for (const event of day.events || []) {
      if (event.isMenuTasting === true) continue
      if (event.cancelled === true) {
        hasCancelledEvent = true
        continue
      }

      const stage = normalizedStage(event.stage ?? event.StageGroup)
      for (const [label, candidatePriority] of Object.entries(SPACE_STAGE_PRIORITY)) {
        if (stage === label || stage.includes(label)) {
          hasActiveStage = true
          priority = Math.max(priority ?? candidatePriority, candidatePriority)
        }
      }
    }
  }

  if (!hasActiveStage && hasCancelledEvent) return 4
  return priority ?? 3
}

/** Tipus d'espai primer; dins de cada bloc, verd, taronja, groc i alfabet. */
export function compareSpaceReservationRows(
  a: SortableSpaceReservationRow,
  b: SortableSpaceReservationRow
): number {
  const ownershipOrder = Number(b.isOwn === true) - Number(a.isOwn === true)
  if (ownershipOrder !== 0) return ownershipOrder

  const stageOrder = spaceStagePriority(a) - spaceStagePriority(b)
  if (stageOrder !== 0) return stageOrder

  return a.finca.localeCompare(b.finca, 'ca', { sensitivity: 'base' })
}
