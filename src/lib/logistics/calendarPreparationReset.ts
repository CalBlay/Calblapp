const EVENT_DATE_FIELDS = ['DataInici', 'DataFi'] as const

function comparableDate(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim().slice(0, 10)
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10)
  }
  if (typeof (value as { toDate?: () => Date })?.toDate === 'function') {
    const parsed = (value as { toDate: () => Date }).toDate()
    return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10)
  }
  return String(value).trim().slice(0, 10)
}

export function calendarEventDatesChanged(
  previous: Record<string, unknown>,
  update: Record<string, unknown>
) {
  return EVENT_DATE_FIELDS.some(
    (field) =>
      Object.prototype.hasOwnProperty.call(update, field) &&
      comparableDate(update[field]) !== comparableDate(previous[field])
  )
}

/**
 * Una replanificació de calendari invalida la planificació operativa anterior.
 * Deixant PreparacioData buida, la llista torna a situar l'esdeveniment segons
 * la nova DataInici fins que logística li assigni una nova data i hora.
 */
export function buildPreparationResetForCalendarDateChange(
  previous: Record<string, unknown>,
  update: Record<string, unknown>
) {
  if (!calendarEventDatesChanged(previous, update)) return {}

  return {
    PreparacioData: '',
    PreparacioHora: '',
    PreparacioFeta: false,
    PreparacioFetaPerUserId: '',
    PreparacioFetaPerNom: '',
    PreparacioFetaAt: '',
    PreparacioMagatzems: {},
    PreparacioConfirmada: false,
    PreparacioConfirmadaAt: '',
    PreparacioConfirmadaPerUserId: '',
    PreparacioConfirmadaPerNom: '',
  }
}
