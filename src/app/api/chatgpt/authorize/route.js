import { randomBytes } from 'node:crypto'
import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/server/authOptions'
import { callback, clientIsPublished, config, consentProof, fail, issue, noStore, owner, validRequest } from '../mcp/auth.mjs'

export const dynamic = 'force-dynamic'
const cookie = '__Host-calblay-mcp'
const page = (html,nonce) => new Response('<!doctype html><html lang="ca"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Accés a CalBlapp</title><body><main><h1>CalBlapp · ChatGPT</h1>'+html+'</main></body></html>',{headers:{
  ...noStore,
  // Preserve Origin on the consent POST without disclosing the OAuth query in Referer.
  'Referrer-Policy':'strict-origin',
  'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://chatgpt.com",
  ...(nonce ? {'Set-Cookie':cookie+'='+nonce+'; Max-Age=300; Path=/; Secure; HttpOnly; SameSite=Lax'} : {})
}})
async function admin(c) {
  const s = await getServerSession(authOptions)
  if (s?.user?.id !== c.uid || s.user.isAdmin !== true) return null
  const db = (await import('@/services/db')).firestore
  return await owner(db,c) ? db : null
}
export async function GET(req) {
  const c = config(req)
  if (!c) return fail(404)
  const p = new URL(req.url).searchParams
  if (!validRequest(p,c)) return fail(400)
  try {
    if (!await admin(c)) return page('<p>Obre <a target="_blank" rel="noopener" href="/login">CalBlapp</a> en una altra pestanya, inicia sessió amb el compte autoritzat i actualitza aquesta pàgina. Si ja hi has entrat, revisa els permisos.</p>')
    if (!await clientIsPublished()) return fail(503)
    const nonce = randomBytes(32).toString('base64url')
    const proof = consentProof(c,nonce,p.toString())
    return page('<p>Autoritza ChatGPT a consultar les dades operatives dels mòduls de Cal Blay, inclosos personal, torns, transports, costos i incidències. Les respostes es compartiran amb ChatGPT. No podrà modificar dades de negoci.</p><p>Accés de 30 dies com a màxim. Continua només si has iniciat aquesta connexió.</p><form method="post"><input type="hidden" name="proof" value="'+proof+'"><button name="accept" value="yes">Autoritza la lectura</button> <button name="accept" value="no">Cancel·la</button></form>',nonce)
  } catch { return fail(503) }
}
export async function POST(req) {
  const c = config(req)
  if (!c) return fail(404)
  if (req.headers.get('origin') !== c.issuer || !req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return fail(403)
  const p = new URL(req.url).searchParams
  const nonce = req.cookies.get(cookie)?.value
  if (!validRequest(p,c) || !nonce) return fail(400)
  const form = new URLSearchParams(await req.text())
  if (form.get('proof') !== consentProof(c,nonce,p.toString())) return fail(403)
  try {
    const db = await admin(c)
    if (!db) return fail(403)
    const redirect = new URL(callback)
    redirect.searchParams.set('iss',c.issuer)
    redirect.searchParams.set('state',p.get('state'))
    if (form.get('accept') === 'yes') redirect.searchParams.set('code',await issue(db,c,p.get('code_challenge')))
    else redirect.searchParams.set('error','access_denied')
    return new Response(null,{status:303,headers:{...noStore,Location:redirect.href,
      'Set-Cookie':cookie+'=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax'}})
  } catch { return fail(503) }
}
