const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const originalLoad = Module._load
Module._load = function loadForDashboardAggregationTest(request, parent, isMain) {
  if (request === 'server-only') return {}
  if (request === '@/lib/firebaseAdmin') return { firestoreAdmin: {} }
  return originalLoad.call(this, request, parent, isMain)
}
const {
  buildDashboardLoadingLinesByEventKey,
} = require('../src/lib/logistics/logisticsLoading.server')
Module._load = originalLoad

function form(eventRowId, carts) {
  return {
    eventRowId,
    warehouseCode: 'BODEGA',
    carts,
    fridgeCarts: 0,
    fridgeBoxes: 0,
    boxes: 0,
    euroPallets: 0,
    americanPallets: 0,
    racks: 0,
    gelPileBags: 0,
    gelStoneBags: 0,
    gelMojitoBags: 0,
    machinery: [],
    smallMachinery: [],
    logisticsPacks: [],
    palletJacks: [],
    missingArticles: [],
    notes: '',
    status: 'completed',
  }
}

test('dashboard loading keeps a separate checklist for every service', () => {
  const records = [
    { eventKey: 'service-a', form: form('service-a', 2) },
    { eventKey: 'service-b', form: form('service-b', 3) },
  ]
  const checklists = new Map([
    ['service-a', {
      'BODEGA:carts': {
        loaded: true,
        quantity: 2,
        at: 123,
        userId: 'loader-1',
        userName: 'Carregador',
      },
    }],
  ])

  const result = buildDashboardLoadingLinesByEventKey(records, checklists)
  const serviceACarts = result.get('service-a').find((line) => line.key === 'BODEGA:carts')
  const serviceBCarts = result.get('service-b').find((line) => line.key === 'BODEGA:carts')

  assert.equal(serviceACarts.quantity, 2)
  assert.equal(serviceACarts.loaded, true)
  assert.equal(serviceACarts.loadedByName, 'Carregador')
  assert.equal(serviceBCarts.quantity, 3)
  assert.equal(serviceBCarts.loaded, false)
})

test('draft preparation forms are excluded from truck loading', () => {
  const draft = { ...form('service-draft', 4), status: 'draft' }
  const result = buildDashboardLoadingLinesByEventKey([
    { eventKey: 'service-draft', form: draft },
  ], new Map())

  assert.equal(result.has('service-draft'), false)
})

test('dashboard loading never mixes different parent events', () => {
  const result = buildDashboardLoadingLinesByEventKey([
    { eventKey: 'parent-1', form: form('service-a', 2) },
    { eventKey: 'parent-2', form: form('service-b', 7) },
  ], new Map())

  assert.equal(result.get('parent-1').find((line) => line.key === 'BODEGA:carts').quantity, 2)
  assert.equal(result.get('parent-2').find((line) => line.key === 'BODEGA:carts').quantity, 7)
})

test('Deco loading uses fridge and box counters instead of EU pallets and gel', () => {
  const decoForm = {
    ...form('service-deco', 2),
    warehouseCode: 'DECO',
    fridgeCarts: 3,
    fridgeBoxes: 4,
    boxes: 5,
    euroPallets: 6,
    gelPileBags: 7,
  }

  const lines = buildDashboardLoadingLinesByEventKey([
    { eventKey: 'parent-deco', form: decoForm },
  ], new Map()).get('parent-deco')

  assert.equal(lines.find((line) => line.key === 'DECO:fridge-carts').quantity, 3)
  assert.equal(lines.find((line) => line.key === 'DECO:fridge-boxes').quantity, 4)
  assert.equal(lines.find((line) => line.key === 'DECO:boxes').quantity, 5)
  assert.equal(lines.some((line) => line.key === 'DECO:euro-pallets'), false)
  assert.equal(lines.some((line) => line.key === 'DECO:gel-pile'), false)
})

test('unprepared articles remain visible as pending in truck loading', () => {
  const pendingForm = form('service-a', 0)
  pendingForm.missingArticles = [{
    articleCode: 'ART-001',
    articleName: 'Copa de vi',
    quantity: 12,
    reason: 'pendent',
    prepared: false,
  }]

  const result = buildDashboardLoadingLinesByEventKey([
    { eventKey: 'parent-1', form: pendingForm },
  ], new Map())
  const pendingLine = result
    .get('parent-1')
    .find((line) => line.key === 'missing:BODEGA:ART-001')

  assert.ok(pendingLine)
  assert.equal(pendingLine.label, 'Pendent de preparar · Copa de vi')
  assert.equal(pendingLine.quantity, 12)
  assert.equal(pendingLine.ready, false)
  assert.equal(pendingLine.loaded, false)
  assert.deepEqual(pendingLine.pendingRefs, [{
    eventRowId: 'service-a',
    warehouseCode: 'BODEGA',
    articleCode: 'ART-001',
  }])
})
