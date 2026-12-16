import { createHash, createHmac, randomBytes } from 'node:crypto'
import { adminAllowed, scope } from './core.mjs'

export const client = 'https://chatgpt.com/oauth/client.json'
export const callback = 'https://chatgpt.com/connector_platform_oauth_redirect'
export const digest = s => createHash('sha256').update(s).digest('base64url')
const random = () => randomBytes(32).toString('base64url')
const now = () => Math.floor(Date.now()/1000)
const accessLifetime = 3600
const grantLifetime = 30*24*3600
export const noStore = {'Cache-Control':'private, no-store', 'Referrer-Policy':'no-referrer'}
export const fail = status => new Response(null,{status,headers:noStore})
export const json = (data,status=200) => Response.json(data,{status,headers:noStore})

export function config(req, env=process.env) {
  const {CB_MCP_ENABLED:enabled, CB_MCP_RESOURCE:resource, CB_MCP_ADMIN_EMAIL:email,
    CB_MCP_USER_DOC_ID:uid, CB_MCP_SIGNING_KEY:key} = env
  if (enabled !== 'true' || !email || !uid || uid.includes('/') || !/^[a-f0-9]{64}$/i.test(key || '')) return null
  const issuer = new URL(req.url).origin
  if (!issuer.startsWith('https://') || resource !== issuer+'/api/chatgpt/mcp') return null
  return {issuer, resource, email, uid, key}
}

// Only the approved client, callback and resource. Never fetch caller-supplied URLs.
export async function clientIsPublished() {
  const r = await fetch(client,{redirect:'error',signal:AbortSignal.timeout(5000),cache:'no-store'})
  if (!r.ok) return false
  const doc = await r.json()
  return doc.client_id === client && Array.isArray(doc.redirect_uris) &&
    doc.redirect_uris.includes(callback) && Array.isArray(doc.token_endpoint_auth_methods_supported) &&
    doc.token_endpoint_auth_methods_supported.includes('none')
}
export function unique(p) {
  return new Set(p.keys()).size === Array.from(p.keys()).length
}
export function validRequest(p,c) {
  return unique(p) && p.get('client_id') === client && p.get('redirect_uri') === callback &&
    p.get('response_type') === 'code' && p.get('resource') === c.resource &&
    (p.get('scope') ?? scope) === scope && p.get('code_challenge_method') === 'S256' &&
    /^[A-Za-z0-9_-]{43}$/.test(p.get('code_challenge') || '') &&
    Boolean(p.get('state')) && p.get('state').length <= 2048
}
export async function owner(db,c) {
  const doc = await db.collection('users').doc(c.uid).get()
  return adminAllowed(doc.data(),c.email,c.uid,doc.id)
}

// Separate authorization state, one current grant per resource and owner.
// Firestore stores only keyed hashes, never reusable bearer credentials.
function ref(db,c) {
  return db.collection('_calblayMcpGrants').doc(digest(JSON.stringify([c.resource,c.uid])))
}
function mac(c,...fields) {
  return createHmac('sha256',Buffer.from(c.key,'hex'))
    .update(JSON.stringify([c.resource,c.uid,c.email,client,scope,...fields])).digest('base64url')
}
export function consentProof(c,nonce,query) {
  return mac(c,'consent',nonce,query)
}
export async function issue(db,c,challenge) {
  const code = random(), until = now()+90
  await ref(db,c).set({codeHash:mac(c,'code',code,challenge,until),codeUntil:until},{merge:true})
  return code
}
export async function redeem(db,c,p) {
  const refresh = p.get('grant_type') === 'refresh_token'
  if (!unique(p) || p.get('client_id') !== client || (p.get('scope') ?? scope) !== scope ||
      (p.get('resource') ?? c.resource) !== c.resource) return null
  const value = p.get(refresh ? 'refresh_token' : 'code') || ''
  const verifier = p.get('code_verifier') || ''
  if (!/^[\w-]{43}$/.test(value)) return null
  if (!refresh && (p.get('grant_type') !== 'authorization_code' || p.get('redirect_uri') !== callback ||
      !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier))) return null
  const doc = ref(db,c)
  return db.runTransaction(async tx => {
    const data = (await tx.get(doc)).data()
    if (!data) return null
    const time = now()
    if (refresh) {
      if (!(data.until > time) || data.refreshHash !== mac(c,'refresh',value,data.until)) return null
    } else if (!(data.codeUntil > time) ||
        data.codeHash !== mac(c,'code',value,digest(verifier),data.codeUntil)) return null
    const until = refresh ? data.until : time+grantLifetime
    const exp = Math.min(until,time+accessLifetime)
    const access = random(), renewal = random()
    const record = {until,exp,accessHash:mac(c,'access',access,exp),refreshHash:mac(c,'refresh',renewal,until)}
    if (refresh && data.codeUntil > time) Object.assign(record,{codeHash:data.codeHash,codeUntil:data.codeUntil})
    tx.set(doc,record)
    return {access_token:access,token_type:'Bearer',expires_in:exp-time,refresh_token:renewal,scope}
  })
}
export async function authorized(db,c,token) {
  if (!/^[\w-]{43}$/.test(token || '')) return false
  const data = (await ref(db,c).get()).data()
  return data?.exp > now() && data.accessHash === mac(c,'access',token,data.exp)
}
