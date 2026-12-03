import { NextResponse } from 'next/server'
import { requireAuth, requireRoles, type AuthSuccess } from '@/lib/server/apiAuth'

type TastMenuAdminResult =
  | { ok: true; auth: AuthSuccess }
  | { ok: false; res: NextResponse }

export async function requireTastMenuAdmin(): Promise<TastMenuAdminResult> {
  const auth = await requireAuth()
  if (!auth.ok) return auth
  const denied = requireRoles(auth, ['admin'])
  if (denied) return denied
  return { ok: true, auth }
}

