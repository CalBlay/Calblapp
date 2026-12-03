export const SUPPORTED_TASTING_MENU_CODES = ['CB2', 'CB3', 'CB4', 'CB5'] as const

export type SupportedTastingMenuCode = (typeof SUPPORTED_TASTING_MENU_CODES)[number]

export function detectTastingMenuCode(raw: unknown): SupportedTastingMenuCode | null {
  const normalized = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()

  const match = normalized.match(/(?:^|[^A-Z0-9])(CB[2-5])(?:$|[^A-Z0-9])/)
  if (!match) return null
  return match[1] as SupportedTastingMenuCode
}

export function tastingFormDocumentId(sourceEventId: string, occurrenceType: string): string {
  const safe = (value: string) =>
    value
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
  return `${safe(sourceEventId)}__${safe(occurrenceType)}`
}

