import { config, fail, json } from '../../../../../api/chatgpt/mcp/auth.mjs'
import { scope } from '../../../../../api/chatgpt/mcp/core.mjs'

export const dynamic = 'force-dynamic'
export function GET(req) {
  const c = config(req)
  if (!c) return fail(404)
  return json({resource:c.resource,authorization_servers:[c.issuer],
    scopes_supported:[scope],bearer_methods_supported:['header']})
}
