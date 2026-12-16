import { config, fail, json } from '../../api/chatgpt/mcp/auth.mjs'
import { scope } from '../../api/chatgpt/mcp/core.mjs'

export const dynamic = 'force-dynamic'
export function GET(req) {
  const c = config(req)
  if (!c) return fail(404)
  return json({issuer:c.issuer,authorization_endpoint:c.issuer+'/api/chatgpt/authorize',
    token_endpoint:c.issuer+'/api/chatgpt/token',scopes_supported:[scope],
    response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],
    token_endpoint_auth_methods_supported:['none'],code_challenge_methods_supported:['S256'],
    authorization_response_iss_parameter_supported:true,client_id_metadata_document_supported:true})
}
