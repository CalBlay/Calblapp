import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import type { AccessUser } from '@/lib/accessControl'
import {
  centreMatchesLinia,
  listAlbaransCentresPropis,
} from '@/lib/albarans/centresCatalog.server'
import {
  createCompresAlbaransHandoffUrl,
  readUserAlbaransScope,
} from '@/lib/albarans/compresHandoff.server'
import { PERM } from '@/lib/permissionKeys'
import { normalizeRole } from '@/lib/roles'
import { requireAuth } from '@/lib/server/apiAuth'
import { isUiPermissionGranted } from '@/lib/server/permissions'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ALBARANS_PATH = '/menu/albarans'

function canOverrideCentre(role: string): boolean {
  return ['admin', 'direccio', 'cap'].includes(normalizeRole(role))
}

async function requireAlbaransAccess(auth: Awaited<ReturnType<typeof requireAuth>> & { ok: true }) {
  const accessUser: AccessUser & { id: string } = {
    id: auth.user.id,
    role: auth.user.role ?? undefined,
    department: auth.user.department ?? undefined,
    canRespondSurveys: Boolean(auth.user.canRespondSurveys),
    isDepartmentRobaLead: Boolean(auth.user.isDepartmentRobaLead),
    robaLinkedPersonnelId: auth.user.robaLinkedPersonnelId ?? null,
  }
  const ok = await isUiPermissionGranted({
    user: accessUser,
    permission: PERM.view(ALBARANS_PATH),
  })
  if (!ok) {
    return NextResponse.json(
      { error: 'Sense permís al mòdul Albarans. Demana’l a Settings → Permisos.' },
      { status: 403 },
    )
  }
  return null
}

async function resolveReturnTo(requested?: string | null): Promise<string> {
  const hdrs = await headers()
  const host = hdrs.get('x-forwarded-host') || hdrs.get('host') || ''
  const proto = hdrs.get('x-forwarded-proto') || 'https'
  const origin =
    (process.env.NEXTAUTH_URL || '').replace(/\/$/, '') ||
    (host ? `${proto}://${host}` : '')
  const fallback = origin ? `${origin}/menu/albarans` : ''
  const candidate = String(requested || '').trim() || fallback
  if (!candidate) return fallback
  try {
    const u = new URL(candidate)
    if (origin) {
      const allowed = new URL(origin)
      if (u.origin !== allowed.origin) return fallback
    }
    return u.toString()
  } catch {
    return fallback
  }
}

/**
 * POST { centreCode?, returnTo? }
 * Resol el centre (usuari o override admin) i retorna la URL d’entrada a GestComp (/centre embed).
 */
export async function POST(request: Request) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.res
  const denied = await requireAlbaransAccess(auth)
  if (denied) return denied

  let body: { centreCode?: string; returnTo?: string } = {}
  try {
    body = await request.json()
  } catch {
    body = {}
  }

  const stored = await readUserAlbaransScope(auth.user.id)
  const requested = String(body.centreCode ?? '')
    .trim()
    .toUpperCase()
  const override = canOverrideCentre(auth.role)

  let centreCode = stored.centreCode
  if (requested) {
    if (override || !stored.centreCode) {
      centreCode = requested
    } else if (requested !== stored.centreCode) {
      return NextResponse.json(
        { error: 'Aquest usuari només pot pujar albarans del seu centre.' },
        { status: 403 },
      )
    }
  }

  if (!centreCode) {
    return NextResponse.json(
      {
        error: stored.liniaNegoci
          ? 'Tria un centre d’aquesta línia de negoci.'
          : 'Tria primer la línia de negoci i després el centre.',
      },
      { status: 400 },
    )
  }

  // Sense centre fixat a l’usuari: el triat ha d’existir al catàleg;
  // si té LN marcada, només centres d’aquella LN.
  if (!override && !stored.centreCode) {
    const { centres } = await listAlbaransCentresPropis()
    const hit = centres.find((c) => c.code === centreCode)
    if (!hit) {
      return NextResponse.json({ error: 'Centre no vàlid.' }, { status: 400 })
    }
    if (
      (stored.liniaCodi || stored.liniaNegoci) &&
      !centreMatchesLinia(hit, stored.liniaCodi, stored.liniaNegoci)
    ) {
      return NextResponse.json(
        {
          error: `Aquest centre no és de la línia «${stored.liniaNegoci || stored.liniaCodi}».`,
        },
        { status: 403 },
      )
    }
  }

  const returnTo = await resolveReturnTo(body.returnTo)
  const result = await createCompresAlbaransHandoffUrl({
    centreCode,
    email: auth.user.email,
    name: auth.user.name,
    returnTo,
  })

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status })
  }

  return NextResponse.json({
    ok: true,
    url: result.url,
    centreCode: result.centreCode,
    returnTo,
  })
}

/** GET — centreCode de l’usuari (per omplir la UI). */
export async function GET() {
  const auth = await requireAuth()
  if (!auth.ok) return auth.res
  const denied = await requireAlbaransAccess(auth)
  if (denied) return denied
  const scope = await readUserAlbaransScope(auth.user.id)
  return NextResponse.json({
    centreCode: scope.centreCode,
    liniaNegoci: scope.liniaNegoci,
    liniaCodi: scope.liniaCodi,
    canOverrideCentre: canOverrideCentre(auth.role),
  })
}
