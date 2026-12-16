const { test } = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const source = fs.readFileSync('src/app/api/private-views/route.ts','utf8')
const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
function fixture(role, paths) {
  const calls = []
  const data = {secret:'hidden',nom:'Finca',email:'test',produccio:{office:['A'],images:['hidden']},
    blocks:[{secret:'hidden'}],responsable:{responsableName:'Demo'},Comercial:'Demo'}
  const doc = {id:'demo',data:()=>data}
  const query = {where(...args){calls.push(args);return this},select(){return this},limit(){return this},
    doc:()=>({get:async()=>doc}),get:async()=>({docs:[doc]})}
  const mocks = {
    '@/lib/server/apiAuth': {requireAuth:async()=>role ? {ok:true,role,user:{department:'cuina'}} : {ok:false,res:new Response(null,{status:401})}},
    '@/lib/accessControl': {getVisibleModules:()=>paths.map(path=>({path:'/menu/'+path})),isMaintenanceWorkerSpacesBlocked:()=>role==='blocked'},
    '@/lib/auditDepartment': {resolveAuditDepartmentForUser:d=>d},
    '@/lib/firebaseAdmin': {firestoreAdmin:{collection:k=>{calls.push(k);return query}}}
  }
  const api = {}
  new Function('require','exports',js)(key=>mocks[key],api)
  return {calls,read:q=>api.GET(new Request('https://example.org/?view='+q))}
}
test('deny missing login, missing module, invalid IDs and cross-department access before reads',async()=>{
  for(const [role,paths,q,status] of [[null,[],'templates',401],['cap',[],'contacts&id=x',403],
    ['cap',['auditoria'],'templates&department=deco',403],['cap',['incidents'],'responsables&id=x/y',400],
    ['blocked',['spaces'],'contacts&id=x',403],['admin',[],'arbitrary&id=x',400]]) {
    const f=fixture(role,paths)
    assert.equal((await f.read(q)).status,status)
    assert.deepEqual(f.calls,[])
  }
})
test('department scope, response projections and no shared cache',async()=>{
  const f=fixture('cap',['auditoria','events','incidents'])
  for(const view of ['templates','contacts','production','responsables']){
    const res=await f.read(view+'&id=x')
    assert.equal(res.status,200)
    assert.match(res.headers.get('cache-control'),/no-store/)
    const body=await res.json()
    assert.ok(!JSON.stringify(body).includes('hidden'))
    if(view==='production') assert.equal(body.email,undefined)
    if(view==='templates') assert.equal(body[0].blocks,1)
    if(view==='responsables') assert.equal(body.cuina,'Demo')
  }
  assert.deepEqual(f.calls[1],['department','==','cuina'])
})
