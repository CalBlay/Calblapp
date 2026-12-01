import { NextResponse } from 'next/server'
import type { AccessUser } from '@/lib/accessControl'
import { listAlbaransCentresPropis } from '@/lib/albarans/centresCatalog.server'
import { PERM } from '@/lib/permissionKeys'
import { requireAuth } from '@/lib/server/apiAuth'
import { isUiPermissionGranted } from '@/lib/server/permissions'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ALBARANS_PATH = '/menu/albarans'

/**
 * Catàleg LN + centres (Opsia) per Albarans i alta d’usuari.
 * Accés: admin (fitxa usuari) o permís del mòdul Albarans (mateix criteri que handoff).
 */
export async function GET() {
  const auth = await requireAuth()
  if (!auth.ok) return auth.res

  if (auth.role !== 'admin') {
    const accessUser: AccessUser & { id: string } = {
      id: auth.user.id,
      role: auth.user.role ?? undefined,
      department: auth.user.department ?? undefined,
      canRespondSurveys: Boolean(auth.user.canRespondSurveys),
      isDepartmentRobaLead: Boolean(auth.user.isDepartmentRobaLead),
      robaLinkedPersonnelId: auth.user.robaLinkedPersonnelId ?? null,
    }
    const allowed = await isUiPermissionGranted({
      user: accessUser,
      permission: PERM.view(ALBARANS_PATH),
    })
    if (!allowed) {
      return NextResponse.json(
        { error: 'Sense permís al catàleg d’Albarans.' },
        { status: 403 },
      )
    }
  }

  try {
    const catalog = await listAlbaransCentresPropis()
    return NextResponse.json(catalog)
  } catch (error) {
    console.error('[albarans/centres] GET', error)
    return NextResponse.json({ error: 'No s’ha pogut carregar el catàleg.' }, { status: 500 })
  }
}
