const {test} = require('node:test')
const assert = require('node:assert/strict')
const mod = import('../src/app/api/chatgpt/mcp/core.mjs')
test('only the configured active admin',async()=>{
  const {adminAllowed} = await mod
  const u = {email:'test@example.org',role:'admin'}
  assert.ok(adminAllowed(u,u.email,'owner','owner'))
  assert.ok(!adminAllowed({...u,userId:"other"},u.email,"owner","owner"))
  assert.ok(!adminAllowed(u,u.email,"owner","other"))
  assert.ok(!adminAllowed(u,'other@example.org','owner','owner'))
  assert.ok(!adminAllowed({...u,role:'cap'},u.email,'owner','owner'))
  assert.ok(!adminAllowed({...u,disabled:true},u.email,'owner','owner'))
})
test('date bounds, minimization, missing pax and no silent truncation',async()=>{
  const {validRange,summarize} = await mod
  const range = {des:'2026-01-01',fins:'2026-01-31'}
  assert.ok(validRange(range))
  for (const patch of [{fins:'2026-02-01'},{des:'2026-01-32'},{filter:'x'},{des:'2026-02-02'}])
    assert.ok(!validRange({...range,...patch}))
  const result = summarize([{NumPax:0},{NumPax:'12'},{email:'hidden'}],true)
  assert.equal(result.serveis,3)
  assert.equal(result.comensalsConeguts,12)
  assert.equal(result.sensePax,1)
  assert.ok(!JSON.stringify(result).includes('hidden'))
  assert.throws(()=>summarize(Array(101).fill({}),true))
})

test('closed by default, pinned client, PKCE, one-use codes and rotation',async()=>{
  const m=await import('../src/app/api/chatgpt/mcp/auth.mjs')
  const url='https://example.org/api/chatgpt/mcp'
  const env={CB_MCP_RESOURCE:url,CB_MCP_ADMIN_EMAIL:'a@example.org',CB_MCP_USER_DOC_ID:'a',CB_MCP_SIGNING_KEY:'a'.repeat(64)}
  assert.equal(m.config({url},env),null)
  env.CB_MCP_ENABLED='true'
  assert.equal(m.config({url:'https://other.example'},env),null)
  const c=m.config({url},env)
  let data
  const ref={set:v=>{data=v},get:()=>({data:()=>data})}
  const db={collection:()=>({doc:()=>ref}),runTransaction:cb=>cb({get:ref.get,set:(_,v)=>{data=v}})}
  const verifier='a'.repeat(43)
  const common={redirect_uri:m.callback,client_id:m.client,resource:url}
  const p=new URLSearchParams({...common,response_type:'code',state:'test',code_challenge:m.digest(verifier),code_challenge_method:'S256'})
  assert.ok(m.validRequest(p,c))
  p.set('redirect_uri','https://other.example')
  assert.ok(!m.validRequest(p,c))
  const code=await m.issue(db,c,m.digest(verifier))
  const q=new URLSearchParams({...common,code,grant_type:'authorization_code',code_verifier:'b'.repeat(43)})
  assert.equal(await m.redeem(db,c,q),null)
  q.set('code_verifier',verifier)
  const t=await m.redeem(db,c,q)
  assert.equal(await m.redeem(db,c,q),null)
  assert.ok(await m.authorized(db,c,t.access_token))
  assert.ok(!await m.authorized(db,{...c,uid:'b'},t.access_token))
  const r=new URLSearchParams({client_id:m.client,grant_type:'refresh_token',refresh_token:t.refresh_token})
  const next=await m.redeem(db,c,r)
  assert.ok(await m.authorized(db,c,next.access_token))
  assert.ok(!await m.authorized(db,c,t.access_token))
  assert.equal(await m.redeem(db,c,r),null)
})
test('all queries scoped, projected and bounded',async()=>{
  const {readers,resolve,result}=await import('../src/app/api/chatgpt/mcp/readers.mjs')
  const {catalog}=await import('../src/app/api/chatgpt/mcp/catalog.mjs')
  const seen=new Set()
  for(const tool of readers) for(const consulta of tool.inputSchema.properties.consulta.enum){
    const s=catalog[consulta]
    seen.add(consulta)
    const a=s.date?{consulta,des:'2026-01-01',fins:'2026-01-02'}:{consulta}
    assert.equal(resolve(tool.name,a),s)
    assert.equal(resolve(tool.name,{...a,filtre:{password:'x'}}),null)
    assert.equal(resolve(tool.name,{...a,source:'users'}),null)
    assert.equal(result(s,{...a,cerca:'secret'},[{password:'secret'}]).total,0)
    assert.throws(()=>result(s,a,Array(3001)),RangeError)
  }
  assert.equal(seen.size,Object.keys(catalog).length)
  const out=result(catalog.confirmats,{consulta:'confirmats'},[{Import:0},{Import:12},{}])
  assert.deepEqual(out.totals.Import,{suma:12,senseValor:1})
  console.log(readers.length,seen.size)
})
