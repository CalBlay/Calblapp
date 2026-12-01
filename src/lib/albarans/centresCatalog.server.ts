import { firestoreAdmin } from '@/lib/firebaseAdmin'
import {
  compresNeonQuery,
  resolveCompresDatabaseUrl,
} from '@/lib/albarans/compresNeonHttp'

export type AlbaransCentreOption = {
  code: string
  name: string
  /** Nom LN (display). */
  liniaNegoci: string
  /** Codi Opsia LN (LN00005…). */
  liniaCodi: string
}

export type AlbaransLiniaOption = {
  nom: string
  codi: string
}

export type AlbaransCatalogResult = {
  linies: AlbaransLiniaOption[]
  centres: AlbaransCentreOption[]
  source: 'opsia-neon' | 'opsia-api' | 'finques'
  opsiaError: string | null
}

export function foldLiniaNegoci(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

function fold(s: string): string {
  return foldLiniaNegoci(s)
}

/** Coincideix per codi LN o per nom (compat usuaris antics). */
export function sameLiniaNegoci(a: string, b: string): boolean {
  const left = foldLiniaNegoci(a)
  const right = foldLiniaNegoci(b)
  if (!left || !right) return false
  if (left === right) return true
  if (/^LN\d+/i.test(a) && /^LN\d+/i.test(b)) {
    return String(a).trim().toUpperCase() === String(b).trim().toUpperCase()
  }
  return left.toUpperCase() === right.toUpperCase()
}

export function centreMatchesLinia(
  centre: AlbaransCentreOption,
  liniaCodi: string | null | undefined,
  liniaNegoci: string | null | undefined,
): boolean {
  const code = String(liniaCodi || '').trim().toUpperCase()
  if (code && centre.liniaCodi && centre.liniaCodi.toUpperCase() === code) return true
  const nom = String(liniaNegoci || '').trim()
  if (nom && sameLiniaNegoci(centre.liniaNegoci, nom)) return true
  if (nom && centre.liniaCodi && sameLiniaNegoci(centre.liniaCodi, nom)) return true
  return false
}

/** Fallback LN pel prefix del codi (centres de cost). */
export function liniaFromCentreCodePrefix(code: string): string {
  const c = String(code || '').trim().toUpperCase()
  if (c.startsWith('CCB')) return 'Casaments'
  if (c.startsWith('CCE')) return 'Empresa'
  if (c.startsWith('CCR')) return 'Grups Restaurants'
  if (c.startsWith('CCF')) return 'Foodlovers'
  if (c.startsWith('CEU')) return 'Empresa'
  return ''
}

function isPropiCentre(tipus: string, code: string): boolean {
  const t = fold(tipus)
  if (t === 'propi' || t === 'propia') return true
  if (t === 'extern' || t === 'externa') return false
  return /^CC[A-Z]?\d/i.test(code) || code.startsWith('CEU')
}

type OpsiaFetchOk = {
  ok: true
  linies: AlbaransLiniaOption[]
  centres: AlbaransCentreOption[]
}
type OpsiaFetchErr = { ok: false; error: string }

/**
 * Llegeix el mirall Neon de GestComp (mateixes taules que `import:opsia`).
 * Env: COMPRES_DATABASE_URL
 */
async function fetchOpsiaFromCompresNeon(): Promise<OpsiaFetchOk | OpsiaFetchErr | null> {
  const databaseUrl = resolveCompresDatabaseUrl()
  if (!databaseUrl) return null

  try {
    const [lnRows, centreRows] = await Promise.all([
      compresNeonQuery<{ codi?: string; nom?: string; ordre?: number }>(
        databaseUrl,
        `SELECT codi, nom, ordre
         FROM opsia_linia_negoci
         WHERE is_active = true
         ORDER BY ordre ASC, codi ASC`,
      ),
      compresNeonQuery<{
        codi?: string
        nom?: string
        linia_codi?: string
        linia_nom?: string
      }>(
        databaseUrl,
        `SELECT c.codi, c.nom, ln.codi AS linia_codi, ln.nom AS linia_nom
         FROM opsia_centre c
         JOIN opsia_linia_negoci ln ON ln.id = c.linia_negoci_id
         WHERE c.is_active = true
         ORDER BY c.ordre ASC, c.codi ASC`,
      ),
    ])

    const liniaNomByCodi = new Map<string, string>()
    for (const r of lnRows) {
      const codi = String(r.codi || '').trim().toUpperCase()
      if (codi) liniaNomByCodi.set(codi, String(r.nom || codi).trim())
    }

    const byCode = new Map<string, AlbaransCentreOption>()
    for (const r of centreRows) {
      const code = String(r.codi || '').trim().toUpperCase()
      if (!code || byCode.has(code)) continue
      const liniaCodi = String(r.linia_codi || '').trim().toUpperCase()
      byCode.set(code, {
        code,
        name: String(r.nom || code).trim(),
        liniaCodi,
        liniaNegoci:
          String(r.linia_nom || '').trim() ||
          liniaNomByCodi.get(liniaCodi) ||
          liniaCodi,
      })
    }

    const centres = [...byCode.values()].sort((a, b) =>
      a.name.localeCompare(b.name, 'ca', { sensitivity: 'base' }),
    )
    const linies: AlbaransLiniaOption[] = [...liniaNomByCodi.entries()]
      .filter(([codi]) => centres.some((c) => c.liniaCodi === codi))
      .map(([codi, nom]) => ({ codi, nom }))
      .sort((a, b) => a.nom.localeCompare(b.nom, 'ca', { sensitivity: 'base' }))

    if (!linies.length && !centres.length) {
      return {
        ok: false,
        error:
          'Neon Compres sense dimensions. Executa `npm run import:opsia` a GestComp.',
      }
    }
    return { ok: true, linies, centres }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Error llegint Neon Compres',
    }
  }
}

async function fetchOpsiaMirrorFromGestCompApi(): Promise<OpsiaFetchOk | OpsiaFetchErr | null> {
  const appUrl = (process.env.COMPRES_APP_URL || '').replace(/\/$/, '')
  const agentKey =
    process.env.COMPRES_CALBLAPP_KEY || process.env.COMPRES_AGENT_KEY || ''
  if (!appUrl || !agentKey) return null

  try {
    const res = await fetch(`${appUrl}/api/opsia/dimensions`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-compres-calblapp-key': agentKey,
        'x-compres-agent-key': agentKey,
      },
      signal: AbortSignal.timeout(20000),
      cache: 'no-store',
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      return {
        ok: false,
        error: `GestComp /api/opsia/dimensions → ${res.status}${body ? `: ${body.slice(0, 120)}` : ''} (cal desplegar GestComp amb aquest endpoint)`,
      }
    }
    const json = (await res.json()) as {
      linies?: Array<{ codi?: string; nom?: string }>
      centres?: Array<{
        code?: string
        name?: string
        liniaCodi?: string
        liniaNegoci?: string
      }>
    }
    const linies: AlbaransLiniaOption[] = (json.linies || [])
      .map((l) => ({
        codi: String(l.codi || '').trim().toUpperCase(),
        nom: String(l.nom || l.codi || '').trim(),
      }))
      .filter((l) => l.codi && l.nom)
    const centres: AlbaransCentreOption[] = (json.centres || [])
      .map((c) => ({
        code: String(c.code || '').trim().toUpperCase(),
        name: String(c.name || c.code || '').trim(),
        liniaCodi: String(c.liniaCodi || '').trim().toUpperCase(),
        liniaNegoci: String(c.liniaNegoci || c.liniaCodi || '').trim(),
      }))
      .filter((c) => c.code)
    if (!linies.length && !centres.length) {
      return {
        ok: false,
        error: 'GestComp ha respost sense línies/centres (arbre Opsia buit?).',
      }
    }
    return { ok: true, linies, centres }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Error cridant GestComp dimensions',
    }
  }
}

async function listFromFinques(): Promise<{
  linies: AlbaransLiniaOption[]
  centres: AlbaransCentreOption[]
}> {
  const snap = await firestoreAdmin.collection('finques').get()
  const byCode = new Map<string, AlbaransCentreOption>()

  for (const doc of snap.docs) {
    const d = doc.data() as Record<string, unknown>
    const code = String(d.code ?? d.codi ?? doc.id ?? '')
      .trim()
      .toUpperCase()
    if (!code) continue
    const tipus = String(d.tipus ?? '')
    if (!isPropiCentre(tipus, code)) continue

    const name = String(d.nom ?? d.name ?? code).trim() || code
    const lnRaw = String(d.ln ?? d.LN ?? d.liniaNegoci ?? '').trim()
    const liniaNegoci = lnRaw || liniaFromCentreCodePrefix(code)
    if (!byCode.has(code)) {
      byCode.set(code, {
        code,
        name,
        liniaNegoci,
        liniaCodi: String(d.liniaCodi ?? d.lnCodi ?? '').trim().toUpperCase(),
      })
    }
  }

  const centres = [...byCode.values()].sort((a, b) =>
    a.name.localeCompare(b.name, 'ca', { sensitivity: 'base' }),
  )

  const lnMap = new Map<string, AlbaransLiniaOption>()
  for (const c of centres) {
    if (!c.liniaNegoci && !c.liniaCodi) continue
    const key = c.liniaCodi || fold(c.liniaNegoci)
    if (!lnMap.has(key)) {
      lnMap.set(key, {
        codi: c.liniaCodi || key,
        nom: c.liniaNegoci || c.liniaCodi,
      })
    }
  }
  const linies = [...lnMap.values()].sort((a, b) =>
    a.nom.localeCompare(b.nom, 'ca', { sensitivity: 'base' }),
  )

  return { linies, centres }
}

/**
 * 1) Neon Compres (mateix mirall Opsia que GestComp)
 * 2) API GestComp /api/opsia/dimensions
 * 3) Fallback Espais — amb avís (no és l’arbre de dimensions)
 */
export async function listAlbaransCentresPropis(): Promise<AlbaransCatalogResult> {
  const errors: string[] = []

  const fromNeon = await fetchOpsiaFromCompresNeon()
  if (fromNeon?.ok) {
    return { ...fromNeon, source: 'opsia-neon', opsiaError: null }
  }
  if (fromNeon && !fromNeon.ok) errors.push(fromNeon.error)

  const fromApi = await fetchOpsiaMirrorFromGestCompApi()
  if (fromApi?.ok) {
    return { ...fromApi, source: 'opsia-api', opsiaError: null }
  }
  if (fromApi && !fromApi.ok) errors.push(fromApi.error)

  const fromFinques = await listFromFinques()
  const opsiaError =
    errors.join(' · ') ||
    'Falta COMPRES_DATABASE_URL (Neon de GestComp) per carregar l’arbre Opsia.'

  return {
    ...fromFinques,
    source: 'finques',
    opsiaError,
  }
}
