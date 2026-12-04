import { NextResponse } from 'next/server'
import type { AccessUser } from '@/lib/accessControl'
import {
  requireAuth,
  type AuthFailure,
  type AuthSuccess,
  type SessionUserForApi,
} from '@/lib/server/apiAuth'
import { canEditUiPath, canViewUiPath } from '@/lib/server/permissions'

export const TAST_MENU_UI_PATH = '/menu/tast-menu'

type TastMenuAccessResult =
  | { ok: true; auth: AuthSuccess }
  | AuthFailure

function accessUserFromSession(user: SessionUserForApi): AccessUser & { id: string } {
  return {
    id: user.id,
    role: user.role ?? undefined,
    department: user.department ?? undefined,
    canRespondSurveys: Boolean(user.canRespondSurveys),
    isDepartmentRobaLead: Boolean(user.isDepartmentRobaLead),
    robaLinkedPersonnelId: user.robaLinkedPersonnelId ?? null,
    opsProjectsConfigurable:
      typeof user.opsProjectsConfigurable === 'boolean'
        ? user.opsProjectsConfigurable
        : undefined,
    isTransportLead: Boolean(user.isTransportLead),
  }
}

export async function requireTastMenuView(): Promise<TastMenuAccessResult> {
  const auth = await requireAuth()
  if (!auth.ok) return auth

  const canView = await canViewUiPath({
    user: accessUserFromSession(auth.user),
    path: TAST_MENU_UI_PATH,
  })
  if (!canView) {
    return { ok: false, res: NextResponse.json({ error: 'Sense permisos' }, { status: 403 }) }
  }
  return { ok: true, auth }
}

export async function requireTastMenuEdit(): Promise<TastMenuAccessResult> {
  const auth = await requireAuth()
  if (!auth.ok) return auth

  const user = accessUserFromSession(auth.user)
  const [canView, canEdit] = await Promise.all([
    canViewUiPath({ user, path: TAST_MENU_UI_PATH }),
    canEditUiPath({ user, path: TAST_MENU_UI_PATH }),
  ])
  if (!canView || !canEdit) {
    return { ok: false, res: NextResponse.json({ error: 'Sense permisos d\'edici\u00f3' }, { status: 403 }) }
  }
  return { ok: true, auth }
}

