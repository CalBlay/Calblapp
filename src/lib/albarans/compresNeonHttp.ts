/**
 * Consultes SQL al Neon de GestComp via HTTP (mateix protocol que @neondatabase/serverless).
 * No cal instal·lar el paquet npm.
 */

function normalizeDatabaseUrl(raw: string): string {
  try {
    const url = new URL(raw)
    url.searchParams.delete('channel_binding')
    return url.toString()
  } catch {
    return String(raw).replace(/[&?]channel_binding=[^&]*/gi, '')
  }
}

function sqlEndpoint(databaseUrl: string): string {
  const u = new URL(normalizeDatabaseUrl(databaseUrl).replace(/^postgresql:/i, 'https:'))
  return `https://${u.hostname}/sql`
}

export async function compresNeonQuery<T extends Record<string, unknown>>(
  databaseUrl: string,
  query: string,
  params: unknown[] = [],
): Promise<T[]> {
  const conn = normalizeDatabaseUrl(databaseUrl)
  const res = await fetch(sqlEndpoint(conn), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Neon-Connection-String': conn,
    },
    body: JSON.stringify({ query, params }),
    signal: AbortSignal.timeout(25000),
    cache: 'no-store',
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`Neon Compres ${res.status}: ${text.slice(0, 200)}`)
  }
  let json: { rows?: T[]; message?: string; error?: string }
  try {
    json = text ? JSON.parse(text) : {}
  } catch {
    throw new Error(`Neon Compres: resposta no JSON (${text.slice(0, 80)})`)
  }
  if (!Array.isArray(json.rows)) {
    throw new Error(json.message || json.error || 'Neon Compres: sense files')
  }
  return json.rows
}

export function resolveCompresDatabaseUrl(): string {
  return normalizeDatabaseUrl(
    (
      process.env.COMPRES_DATABASE_URL ||
      process.env.DATABASE_URL_COMPRES ||
      ''
    ).trim(),
  )
}
