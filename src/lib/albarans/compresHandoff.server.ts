import { firestoreAdmin } from '@/lib/firebaseAdmin'

export type AlbaransHandoffResult =
  | { ok: true; url: string; centreCode: string }
  | { ok: false; error: string; status: number }

function normalizeCentreCode(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
}

export type UserAlbaransScope = {
  centreCode: string | null
  liniaNegoci: string | null
  liniaCodi: string | null
}

function scopeFromUserData(data: Record<string, unknown>): UserAlbaransScope {
  const code = normalizeCentreCode(
    data.centreCode ?? data.centre_code ?? data.codiCentre ?? data.CentreCode,
  )
  const liniaNegoci =
    String(data.liniaNegoci ?? data.linia_negoci ?? data.LN ?? data.linia ?? '').trim() ||
    null
  const liniaCodi =
    String(data.liniaCodi ?? data.linia_codi ?? data.LiniaCodi ?? '')
      .trim()
      .toUpperCase() || null
  return { centreCode: code || null, liniaNegoci, liniaCodi }
}

function scopeScore(scope: UserAlbaransScope): number {
  return (
    (scope.liniaCodi ? 4 : 0) + (scope.liniaNegoci ? 2 : 0) + (scope.centreCode ? 1 : 0)
  )
}

/**
 * Centre + LN desats a l’usuari Calblapp (codi = ADA/GestComp/Opsia).
 * Resol per docId i per camp `userId` (a vegades divergeixen) i prioritza
 * el document que tingui LN/centre.
 */
export async function readUserAlbaransScope(userId: string): Promise<UserAlbaransScope> {
  const uid = String(userId || '').trim()
  const empty: UserAlbaransScope = {
    centreCode: null,
    liniaNegoci: null,
    liniaCodi: null,
  }
  if (!uid) return empty

  const candidates: UserAlbaransScope[] = []
  const direct = await firestoreAdmin.collection('users').doc(uid).get()
  if (direct.exists) {
    candidates.push(scopeFromUserData((direct.data() || {}) as Record<string, unknown>))
  }

  const byUserId = await firestoreAdmin
    .collection('users')
    .where('userId', '==', uid)
    .limit(5)
    .get()
  for (const doc of byUserId.docs) {
    if (doc.id === uid) continue
    candidates.push(scopeFromUserData((doc.data() || {}) as Record<string, unknown>))
  }

  if (!candidates.length) return empty
  return candidates.sort((a, b) => scopeScore(b) - scopeScore(a))[0] || empty
}

/** @deprecated Prefer readUserAlbaransScope */
export async function readUserCentreCode(userId: string): Promise<string | null> {
  const scope = await readUserAlbaransScope(userId)
  return scope.centreCode
}

export async function createCompresAlbaransHandoffUrl(opts: {
  centreCode: string
  email?: string | null
  name?: string | null
  returnTo: string
}): Promise<AlbaransHandoffResult> {
  const centreCode = normalizeCentreCode(opts.centreCode)
  if (!centreCode) {
    return { ok: false, error: 'Cal el codi de centre (ex. CCF00010).', status: 400 }
  }

  const appUrl = (process.env.COMPRES_APP_URL || '').replace(/\/$/, '')
  const agentKey =
    process.env.COMPRES_CALBLAPP_KEY || process.env.COMPRES_AGENT_KEY || ''
  if (!appUrl || !agentKey) {
    return {
      ok: false,
      error:
        'Falten COMPRES_APP_URL o COMPRES_AGENT_KEY a .env.local / Vercel (calblapp).',
      status: 503,
    }
  }

  const res = await fetch(`${appUrl}/api/auth/calblapp-handoff`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-compres-calblapp-key': agentKey,
    },
    body: JSON.stringify({
      centreCode,
      email: opts.email || undefined,
      name: opts.name || undefined,
      returnTo: opts.returnTo,
    }),
    signal: AbortSignal.timeout(20000),
  })

  const text = await res.text()
  let json: { url?: string; error?: string; centreCode?: string } = {}
  try {
    json = text ? JSON.parse(text) : {}
  } catch {
    // ignore
  }

  if (!res.ok || !json.url) {
    return {
      ok: false,
      error: json.error || `Gestor Compres ${res.status}: ${text.slice(0, 200)}`,
      status: res.status >= 400 && res.status < 600 ? res.status : 502,
    }
  }

  return { ok: true, url: json.url, centreCode: json.centreCode || centreCode }
}
