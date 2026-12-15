const {test} = require('node:test')
const assert = require('node:assert/strict')
const mod = import('../src/app/api/chatgpt/mcp/core.mjs')
test('one admin, issuer, subject, client, scope and audience only',async()=>{
  const {accepts,adminAllowed,scope} = await mod
  const cfg = {issuer:'https://example.org',subject:'1',client:'app',resource:'https://example.org/mcp'}
  const t = {iss:cfg.issuer,sub:'1',client_id:'app',aud:[cfg.resource],scope,active:true,exp:100}
  assert.equal(accepts(t,cfg,50),true)
  for(const field of Object.keys(t)) assert.ok(!accepts({...t,[field]:null},cfg,50))
  assert.ok(!accepts({...t,sub:'2'},cfg,50))
  assert.ok(!accepts(t,cfg,100))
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
