import { accepts, adminAllowed, scope, summarize, tools, validRange } from './core.mjs'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
const headers = {'Cache-Control':'private, no-store'}
const deny = status => new Response(null,{status,headers})
const json = data => Response.json(data,{headers})

export async function POST(req) {
  const e = process.env
  const cfg = {issuer:e.CB_MCP_ISSUER,subject:e.CB_MCP_SUBJECT,client:e.CB_MCP_CHATGPT_CLIENT_ID,
    resource:e.CB_MCP_RESOURCE, email:e.CB_MCP_ADMIN_EMAIL, uid:e.CB_MCP_USER_DOC_ID,
    endpoint:e.CB_MCP_INTROSPECTION, basic:e.CB_MCP_INTROSPECTION_BASIC}
  if (e.CB_MCP_ENABLED !== 'true' || Object.values(cfg).some(v=>!v?.trim()) ||
      ![cfg.issuer,cfg.endpoint,cfg.resource].every(url=>url.startsWith('https://')) ||
      req.url !== cfg.resource || cfg.uid.includes('/')) return deny(404)
  const origin = req.headers.get('origin')
  if (origin && origin !== new URL(cfg.resource).origin && origin !== 'https://chatgpt.com') return deny(403)
  const challenge = () => new Response(null,{status:401,headers:{...headers,
    'WWW-Authenticate':'Bearer resource_metadata="'+new URL(cfg.resource).origin+'/.well-known/oauth-protected-resource/api/chatgpt/mcp", scope="'+scope+'"'}})
  const token = req.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9._~+\/=-]{1,8192})$/i)?.[1]
  if (!token) return challenge()
  let db
  try {
    const res = await fetch(cfg.endpoint,{method:'POST',redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(5000),headers:{Authorization:'Basic '+cfg.basic},
      body:new URLSearchParams({token,token_type_hint:'access_token'})})
    if (!res.ok) return deny(503)
    if (!accepts(await res.json(),cfg,Date.now()/1000)) return challenge()
    db = (await import('@/services/db')).firestore
    const user = await db.collection('users').doc(cfg.uid).get()
    if (!adminAllowed(user.data(),cfg.email,cfg.uid,user.id)) return deny(403)
  } catch { return deny(503) }
  if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return deny(415)
  let rpc
  try {
    const raw = await req.text()
    if (raw.length > 32768) return deny(413)
    rpc = JSON.parse(raw)
  } catch { return deny(400) }
  if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return deny(400)
  const {method,id,params} = rpc
  if (id === undefined && method.startsWith('notifications/')) return deny(202)
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) return deny(400)
  const ok = result => json({jsonrpc:'2.0',id,result})
  const error = (code,message) => json({jsonrpc:'2.0',id,error:{code,message}})
  if (method === 'initialize') return ok({
    protocolVersion:['2025-03-26','2025-06-18','2025-11-25'].includes(params?.protocolVersion)
      ? params.protocolVersion : '2025-11-25',
    capabilities:{tools:{}},serverInfo:{name:'calblay',version:'0.1.0'}})
  if (method === 'ping') return ok({})
  if (method === 'tools/list') return ok({tools})
  if (method !== 'tools/call') return error(-32601,'Method not found')
  if (!tools.some(t=>t.name===params?.name) || !validRange(params.arguments)) return error(-32602,'Invalid tool or dates')
  const {des,fins} = params.arguments
  const next = new Date(Date.parse(fins)+86400000).toISOString().slice(0,10)
  try {
    const snap = await db.collection('stage_verd').where('DataInici','>=',des).where('DataInici','<',next)
      .orderBy('DataInici').select('DataInici','NumPax','code','C_digo').limit(1001).get()
    const detail = params.name === 'llistar_confirmats'
    if (snap.size > (detail ? 100 : 1000)) return ok({isError:true,content:[{type:'text',text:'Redueix el període.'}]})
    const data = summarize(snap.docs.map(d=>d.data()),detail)
    return ok({content:[{type:'text',text:JSON.stringify({des,fins,...data})}]})
  } catch { return error(-32603,'Consulta no disponible') }
}
