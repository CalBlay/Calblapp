export const dynamic = 'force-dynamic'

export function GET(req) {
  const {CB_MCP_ENABLED, CB_MCP_RESOURCE, CB_MCP_ISSUER} = process.env
  if (CB_MCP_ENABLED !== 'true' || !CB_MCP_ISSUER?.startsWith('https://') ||
      CB_MCP_RESOURCE !== new URL(req.url).origin+'/api/chatgpt/mcp') return new Response(null,{status:404})
  return Response.json({resource:CB_MCP_RESOURCE,authorization_servers:[CB_MCP_ISSUER],
    scopes_supported:['calblay.events.read'],bearer_methods_supported:['header']})
}
