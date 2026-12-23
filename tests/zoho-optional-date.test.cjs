const assert = require('node:assert/strict')
const Module = require('node:module')
const { after, test } = require('node:test')

const originalLoad = Module._load
Module._load = function loadWithStubs(request, parent, isMain) {
  if (request === 'server-only') return {}
  if (
    request === '@/lib/firebaseAdmin' ||
    /[\\/]src[\\/]lib[\\/]firebaseAdmin\.(ts|js|cjs|mjs)$/.test(request)
  ) {
    return { firestoreAdmin: {} }
  }
  return originalLoad.call(this, request, parent, isMain)
}

const {
  isPreReservationStage,
  normalizeZohoDeals,
} = require('../src/services/zoho/sync-normalization')
const {
  manualReserveMatchesZohoDeal,
} = require('../src/services/spaces/manualReserveZohoMatch')

after(() => {
  Module._load = originalLoad
})

const dependencies = {
  parseZohoDate: (value) => value || null,
  parseZohoTime: () => null,
  getLN: async () => 'Agenda',
  lnForMartaGranatoCommercial: (ln) => ln,
  stripCode: (value) => String(value).trim(),
  normalizeIncomingZohoCode: () => null,
  extractCodeFromName: () => null,
  isBadCode: () => false,
  hasRestaurantKeyword: () => false,
  findFincaForUbicacio: () => null,
  extractZohoDisplayName: () => null,
  operativeResponsableFromZohoDeal: () => '',
  fincaLnForDeal: (ln) => ln,
}

const baseDeal = {
  id: 'optional-date',
  Deal_Name: 'Client prova',
  Pipeline: 'Corporativo',
  Fecha_del_evento: '2027-05-10',
  Data_opcional: '2027-05-17',
  Duraci_n_del_evento: 2,
  Owner: { id: 'owner', name: 'Comercial' },
  Espai_2: ['Masia Rosas'],
}

test('detects pre-reservation stages independently of accents and separators', () => {
  assert.equal(isPreReservationStage('Prereserva'), true)
  assert.equal(isPreReservationStage('Pre-reserva'), true)
  assert.equal(isPreReservationStage('Pagament confirmat'), false)
})

test('normalizes the optional date and duration for Empresa pre-reservations', async () => {
  const [deal] = await normalizeZohoDeals(
    [{ ...baseDeal, Stage: 'Prereserva' }],
    dependencies
  )
  assert.equal(deal.DataOpcional, '2027-05-17')
  assert.equal(deal.DataFiOpcional, '2027-05-18')
})

test('normalizes the optional date for Casaments pre-reservations too', async () => {
  const [deal] = await normalizeZohoDeals(
    [{ ...baseDeal, Pipeline: 'Bodas', Stage: 'Pre-reserva' }],
    dependencies
  )
  assert.equal(deal.DataOpcional, '2027-05-17')
})

test('ignores a stale optional date after confirmation', async () => {
  const [deal] = await normalizeZohoDeals(
    [{ ...baseDeal, Stage: 'Pagament confirmat' }],
    dependencies
  )
  assert.equal(deal.DataOpcional, null)
  assert.equal(deal.DataFiOpcional, null)
})

test('manual reservations can match either the primary or optional date', () => {
  const deal = {
    idZoho: 'z1',
    Comercial: 'Comercial',
    NomEvent: 'Client prova',
    NomClient: 'Client prova',
    Ubicacio: 'Masia Rosas',
    DataInici: '2027-05-10',
    DataOpcional: '2027-05-17',
  }
  assert.equal(manualReserveMatchesZohoDeal({
    id: 'manual',
    Comercial: 'Comercial',
    NomClient: 'Client prova',
    Ubicacio: 'Masia Rosas',
    DataInici: '2027-05-17',
  }, deal), true)
})
