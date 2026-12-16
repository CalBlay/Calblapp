import { config, fail, json, owner, redeem } from '../mcp/auth.mjs'
export const dynamic = 'force-dynamic'
export async function POST(req) {
  const c = config(req)
  if (!c) return fail(404)
  if (!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return json({error:'invalid_request'},400)
  const raw = await req.text()
  if (raw.length > 8192) return fail(413)
  try {
    const db = (await import('@/services/db')).firestore
    const result = await redeem(db,c,new URLSearchParams(raw))
    if (!result || !await owner(db,c)) return json({error:'invalid_grant'},400)
    return json(result)
  } catch { return json({error:'temporarily_unavailable'},503) }
}
