import type { Deal } from '@/hooks/useCalendarData'

export function isCalendarDealCancelled(deal: Pick<Deal, 'cancelled'>): boolean {
  return deal.cancelled === true
}

/**
 * On 5 November 2026 a partial Zoho snapshot incorrectly marked old events as
 * missing. The sync bug is fixed, but events outside the sync window keep the
 * stale flag in Firestore. Keep that data for auditing and only neutralise its
 * presentation in the calendar history.
 */
export const ZOHO_MISSING_CANCELLATION_HISTORY_CUTOFF = '2026-11-01'

export function isHistoricalZohoMissingCancellation({
  cancelled,
  cancellationSource,
  eventDate,
}: {
  cancelled: unknown
  cancellationSource: unknown
  eventDate: unknown
}): boolean {
  if (cancelled !== true) return false
  if (String(cancellationSource || '').trim() !== 'zoho-record-missing') return false

  const day = typeof eventDate === 'string' ? eventDate.trim().slice(0, 10) : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false

  return day <= ZOHO_MISSING_CANCELLATION_HISTORY_CUTOFF
}

export const CALENDAR_CANCELLED_CARD_CLASS =
  'border-red-500 bg-red-100 text-red-950 ring-1 ring-inset ring-red-500'

export const CALENDAR_CANCELLED_ROW_CLASS =
  'bg-red-100 text-red-950 hover:bg-red-100'
