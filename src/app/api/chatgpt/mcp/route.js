import { summarize, tools, validRange } from './core.mjs'

import { config, authorized, owner } from './auth.mjs'
import { readers, resolve, readRows, result as report } from './readers.mjs'
import { scope } from './core.mjs'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
const headers = {'Cache-Control':'private, no-store'}
const deny = status => new Response(null,{status,headers})
const json = data => Response.json(data,{headers})

export async function POST(req) {
  const cfg = config(req)
  if (!cfg || req.url !== cfg.resource) return deny(404)
  const origin = req.headers.get('origin')
  if (origin && origin !== new URL(cfg.resource).origin && origin !== 'https://chatgpt.com') return deny(403)
  const challenge = () => new Response(null,{status:401,headers:{...headers,
    'WWW-Authenticate':'Bearer resource_metadata="'+new URL(cfg.resource).origin+'/.well-known/oauth-protected-resource/api/chatgpt/mcp", scope="'+scope+'"'}})
  const token = req.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9._~+\/=-]{1,8192})$/i)?.[1]
  if (!token) return challenge()
  let db
  try {
    db = (await import('@/services/db')).firestore
    if (!await authorized(db,cfg,token)) return challenge()
    if (!await owner(db,cfg)) return deny(403)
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
  if (method === 'tools/list') return ok({tools:[...tools,...readers]})
  if (method !== 'tools/call') return error(-32601,'Method not found')
  const spec = resolve(params?.name,params?.arguments)
  if (spec) {
    try {
      const args=params.arguments
      const data=report(spec,args,await readRows(db,spec,args,cfg))
      const text=JSON.stringify(data)
      if (text.length>65000) return ok({isError:true,content:[{type:'text',text:'Redueix el període o aplica un filtre.'}]})
      return ok({content:[{type:'text',text}]})
    } catch (e) {
      return error(-32603,e instanceof RangeError?'Consulta massa extensa. Acota el període.':'Consulta no disponible')
    }
  }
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
