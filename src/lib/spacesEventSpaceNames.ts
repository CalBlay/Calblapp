function normalizeSpaceName(value: unknown): string {
  return String(value ?? '').trim().split('(')[0].trim()
}

/**
 * Extreu les finques de Zoho mantenint compatibilitat amb documents antics.
 * Quan l'oportunitat ja es verda, Ubicacio es la finca final i les
 * multiseleccions historiques no s'han de continuar mostrant com a reserves.
 */
export function eventSpaceNames(
  data: Record<string, unknown>,
  primaryOnly = false
): string[] {
  if (primaryOnly) {
    const primary = normalizeSpaceName(data.Ubicacio)
    return primary ? [primary] : eventSpaceNames(data).slice(0, 1)
  }

  // `Ubicacions` is rebuilt from the current Zoho value on every sync. Older
  // Firestore documents can still contain stale Finca_2/Espai_2 arrays because
  // stage writes use merge mode. Once the canonical array exists (even empty),
  // never merge those legacy values back in as secondary spaces.
  const hasCanonicalLocations = Array.isArray(data.Ubicacions)
  const values: unknown[] = hasCanonicalLocations
    ? [...(data.Ubicacions as unknown[])]
    : [
        ...(Array.isArray(data.Finca_2) ? data.Finca_2 : []),
        ...(Array.isArray(data.Espai_2) ? data.Espai_2 : []),
      ]

  if (!hasCanonicalLocations && values.length === 0) values.push(data.Ubicacio)

  const byKey = new Map<string, string>()
  for (const value of values) {
    const name = normalizeSpaceName(value)
    if (!name) continue
    const key = name.toLocaleLowerCase('ca')
    if (!byKey.has(key)) byKey.set(key, name)
  }

  return Array.from(byKey.values())
}
