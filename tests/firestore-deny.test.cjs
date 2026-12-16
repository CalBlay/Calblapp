const { test } = require('node:test')
const assert = require('node:assert/strict')
const host = process.env.FIRESTORE_EMULATOR_HOST
test('Firestore client access denied, local demo only', {skip: !host}, async () => {
  assert.match(host, /^127\.0\.0\.1:\d+$/)
  const base = 'http://' + host + '/v1/projects/demo-calblay/databases/(default)/documents/'
  const part = v => Buffer.from(JSON.stringify(v)).toString('base64url')
  const now = Math.floor(Date.now()/1000)
  const token = part({alg:'none',typ:'JWT'})+'.'+part({sub:'demo',user_id:'demo',aud:'demo-calblay',
    iss:'https://securetoken.google.com/demo-calblay',iat:now,auth_time:now,exp:now+3600,firebase:{sign_in_provider:'custom'}})+'.'
  for (const collection of ['users','_calblayMcpGrants','finques','plats','categories','family','menus','allergens',
    'stage_verd','quadrantsServeis','quadrantsCuina','quadrantsLogistica','audit_templates','other/test/nested']) {
    const url = base+collection+'/test'
    const body = JSON.stringify({fields:{demo:{booleanValue:true}}})
    const write = {method:'PATCH',body,headers:{'Content-Type':'application/json',Authorization:'Bearer owner'}}
    assert.equal((await fetch(url,write)).status,200)
    for (const auth of ['', 'Bearer '+token]) {
      const headers = auth ? {'Authorization':auth} : {}
      for(const method of ['GET','PATCH','DELETE']) {
        const res = await fetch(url,{method,headers:{...headers,'Content-Type':'application/json'},body:method==='PATCH'?body:undefined})
        assert.equal(res.status,403,collection+' '+method)
      }
      assert.equal((await fetch(base+collection,{headers})).status,403)
    }
  }
})
