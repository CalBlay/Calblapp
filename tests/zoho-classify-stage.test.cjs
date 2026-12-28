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
  businessLineFromPipeline,
  classifyStage,
  classifyStageForBusinessLine,
  classifyZohoDealStage,
  isLostZohoStage,
  normalizeZohoDeals,
  resolveZohoEndTime,
} = require('../src/services/zoho/sync-normalization')

after(() => {
  Module._load = originalLoad
})

test('businessLineFromPipeline maps Zoho business-line values', () => {
  assert.equal(businessLineFromPipeline('Bodas'), 'Casaments')
  assert.equal(businessLineFromPipeline({ id: '1', name: 'Corporativo' }), 'Empresa')
  assert.equal(businessLineFromPipeline('Fires i Festivals'), 'Foodlovers')
  assert.equal(businessLineFromPipeline('Grupos Restaurantes'), 'Grups Restaurants')
  assert.equal(businessLineFromPipeline(null), null)
})

test('Pipeline/Canal has priority over Tipo_de_lead and owner', async () => {
  const dependencies = {
    parseZohoDate: (value) => value || null,
    parseZohoTime: () => null,
    getLN: async () => 'Agenda',
    lnForMartaGranatoCommercial: (ln) => ln,
    stripCode: (value) => String(value).trim(),
    normalizeIncomingZohoCode: (value) => value || null,
    extractCodeFromName: () => null,
    isBadCode: () => false,
    hasRestaurantKeyword: () => false,
    findFincaForUbicacio: () => null,
    extractZohoDisplayName: () => null,
    operativeResponsableFromZohoDeal: () => '',
    fincaLnForDeal: (ln) => ln,
  }
  const base = {
    Deal_Name: 'Prova LN',
    Stage: 'Pagament confirmat',
    Fecha_del_evento: '2027-06-21',
    Owner: { id: 'roman', name: 'Román Gomez' },
  }
  const normalized = await normalizeZohoDeals(
    [
      { ...base, id: 'boda', Pipeline: 'Bodas', Tipo_de_lead: null },
      { ...base, id: 'empresa', Pipeline: 'Empresas', Tipo_de_lead: 'Boda' },
      { ...base, id: 'restaurants', Pipeline: 'Grupos Restaurantes' },
    ],
    dependencies
  )

  assert.deepEqual(normalized.map((deal) => deal.LN), [
    'Casaments',
    'Empresa',
    'Grups Restaurants',
  ])
})

test('restaurant centres keep priority over Pipeline when resolving LN', async () => {
  const dependencies = {
    parseZohoDate: (value) => value || null,
    parseZohoTime: () => null,
    getLN: async () => 'Agenda',
    lnForMartaGranatoCommercial: (ln, commercial) =>
      String(commercial || '').includes('Marta Granato') ? 'Grups Restaurants' : ln,
    stripCode: (value) => String(value).replace(/\s*\([^)]+\)\s*/g, '').trim(),
    normalizeIncomingZohoCode: (value) => value || null,
    extractCodeFromName: (value) => String(value).match(/\(([^)]+)\)/)?.[1] || null,
    isBadCode: () => false,
    hasRestaurantKeyword: () => false,
    findFincaForUbicacio: () => null,
    extractZohoDisplayName: () => null,
    operativeResponsableFromZohoDeal: () => '',
    fincaLnForDeal: (ln, _commercial, force) =>
      force ? 'Grups Restaurants' : ln,
  }
  const [restaurant] = await normalizeZohoDeals(
    [{
      id: 'deal-1',
      Deal_Name: 'Prova restaurant',
      Stage: 'Pagament confirmat',
      Pipeline: 'Bodas',
      Fecha_del_evento: '2027-06-21',
      Owner: { id: 'owner-1', name: 'Comercial' },
      Finca_2: ['Restaurant Mirador (CCR00006)'],
    }],
    dependencies
  )
  const [company] = await normalizeZohoDeals(
    [{
      id: 'deal-2',
      Deal_Name: 'Empresa fora restaurant',
      Stage: 'Pagament confirmat',
      Pipeline: 'Corporativo',
      Fecha_del_evento: '2027-06-22',
      Owner: { id: 'owner-2', name: 'Comercial' },
      Finca_2: ['Espai Empresa (CCE00001)'],
    }],
    dependencies
  )

  assert.equal(restaurant.LN, 'Grups Restaurants')
  assert.equal(company.LN, 'Empresa')
})

test('normalizeZohoDeals preserves every current Finca_2 space for Casaments', async () => {
  const dependencies = {
    parseZohoDate: (value) => value || null,
    parseZohoTime: () => null,
    getLN: async () => 'Casaments',
    lnForMartaGranatoCommercial: (ln) => ln,
    stripCode: (value) => String(value).replace(/\s*\([^)]+\)\s*/g, '').trim(),
    normalizeIncomingZohoCode: (value) => value || null,
    extractCodeFromName: (value) => String(value).match(/\(([^)]+)\)/)?.[1] || null,
    isBadCode: () => false,
    hasRestaurantKeyword: () => false,
    findFincaForUbicacio: () => null,
    extractZohoDisplayName: () => null,
    operativeResponsableFromZohoDeal: () => '',
    fincaLnForDeal: (ln) => ln,
  }

  const [deal] = await normalizeZohoDeals(
    [{
      id: 'multi-space',
      Deal_Name: 'OMNITEL COMUNICACIONES SL',
      Stage: '2na proposta',
      Pipeline: 'Bodas',
      Fecha_del_evento: '2027-02-03',
      Owner: { id: 'owner-1', name: 'Anna Ferrete' },
      Finca_2: [
        'Casa del Mar (CEU0029)',
        'Masia Torreblanca (CEU001007)',
        'Mirador de les Caves (CCE00007)',
      ],
      Espai_2: ['Casa del Mar (CEU0029)'],
    }],
    dependencies
  )

  assert.equal(deal.Ubicacio, 'Casa del Mar')
  assert.deepEqual(deal.Ubicacions, [
    'Casa del Mar',
    'Masia Torreblanca',
    'Mirador de les Caves',
  ])
})

test('normalizeZohoDeals uses current Espai_2 for Empresa instead of lead-form Finca_2 choices', async () => {
  const dependencies = {
    parseZohoDate: (value) => value || null,
    parseZohoTime: () => null,
    getLN: async () => 'Empresa',
    lnForMartaGranatoCommercial: (ln) => ln,
    stripCode: (value) => String(value).replace(/\s*\([^)]+\)\s*/g, '').trim(),
    normalizeIncomingZohoCode: (value) => value || null,
    extractCodeFromName: (value) => String(value).match(/\(([^)]+)\)/)?.[1] || null,
    isBadCode: () => false,
    hasRestaurantKeyword: () => false,
    findFincaForUbicacio: () => null,
    extractZohoDisplayName: () => null,
    operativeResponsableFromZohoDeal: () => '',
    fincaLnForDeal: (ln) => ln,
  }

  const [deal] = await normalizeZohoDeals(
    [{
      id: 'qida',
      Deal_Name: 'QIDA / 04/06/27 / 400',
      Stage: 'Seguiment 1',
      Pipeline: 'Empresas',
      Fecha_del_evento: '2027-06-04',
      Owner: { id: 'owner-1', name: 'Anna Ferrete' },
      Finca_2: [
        'Clos la Plana (CCE00003)',
        'Font de la Canya (CCE00001)',
        "La Masia d'Esplugues (CCE00006)",
        'Josep Masachs (CCE00009)',
        'Mirador de les Caves (CCE00007)',
        'SesOliveres (CCE00008)',
      ],
      Espai_2: ['Masia Rosas (CEU0110)'],
    }],
    dependencies
  )

  assert.equal(deal.Ubicacio, 'Masia Rosas')
  assert.deepEqual(deal.Ubicacions, ['Masia Rosas'])
})

test('normalizeZohoDeals ignores stale Espai_2 locations when Finca_2 is informed', async () => {
  const dependencies = {
    parseZohoDate: (value) => value || null,
    parseZohoTime: () => null,
    getLN: async () => 'Casaments',
    lnForMartaGranatoCommercial: (ln) => ln,
    stripCode: (value) => String(value).replace(/\s*\([^)]+\)\s*/g, '').trim(),
    normalizeIncomingZohoCode: (value) => value || null,
    extractCodeFromName: (value) => String(value).match(/\(([^)]+)\)/)?.[1] || null,
    isBadCode: () => false,
    hasRestaurantKeyword: () => false,
    findFincaForUbicacio: () => null,
    extractZohoDisplayName: () => null,
    operativeResponsableFromZohoDeal: () => '',
    fincaLnForDeal: (ln) => ln,
  }

  const [deal] = await normalizeZohoDeals(
    [{
      id: 'mar-pau',
      Deal_Name: 'MAR i PAU / 16/09/28 / Josep Masachs (CCB0004)',
      Stage: 'Prereservar',
      Pipeline: 'Bodas',
      Fecha_del_evento: '2028-09-16',
      Owner: { id: 'owner-1', name: 'Raquel Queralt' },
      Finca_2: ['Josep Masachs (CCB0004)'],
      Espai_2: [
        'Clos la Plana (CCB00006)',
        'Josep Masachs (CCB0004)',
        'Mirador de les Caves (CCB00002)',
        'Otra (CEU1017)',
      ],
    }],
    dependencies
  )

  assert.equal(deal.Ubicacio, 'Josep Masachs')
  assert.deepEqual(deal.Ubicacions, ['Josep Masachs'])
})

test('normalizeZohoDeals falls back to Espai_2 for legacy records without Finca_2', async () => {
  const dependencies = {
    parseZohoDate: (value) => value || null,
    parseZohoTime: () => null,
    getLN: async () => 'Empresa',
    lnForMartaGranatoCommercial: (ln) => ln,
    stripCode: (value) => String(value).replace(/\s*\([^)]+\)\s*/g, '').trim(),
    normalizeIncomingZohoCode: (value) => value || null,
    extractCodeFromName: (value) => String(value).match(/\(([^)]+)\)/)?.[1] || null,
    isBadCode: () => false,
    hasRestaurantKeyword: () => false,
    findFincaForUbicacio: () => null,
    extractZohoDisplayName: () => null,
    operativeResponsableFromZohoDeal: () => '',
    fincaLnForDeal: (ln) => ln,
  }

  const [deal] = await normalizeZohoDeals(
    [{
      id: 'legacy-space',
      Deal_Name: 'Legacy',
      Stage: 'Propuesta',
      Pipeline: 'Corporativo',
      Fecha_del_evento: '2028-10-01',
      Owner: { id: 'owner-1', name: 'Anna Ferrete' },
      Finca_2: [],
      Espai_2: ['Mirador de les Caves (CCB00002)'],
    }],
    dependencies
  )

  assert.equal(deal.Ubicacio, 'Mirador de les Caves')
  assert.deepEqual(deal.Ubicacions, ['Mirador de les Caves'])
})

test('classifyStage routes calentet to taronja and payment/RQ to verd', () => {
  assert.equal(classifyStage('Calentet'), 'taronja')
  assert.equal(classifyStage('Prereserva'), 'taronja')
  assert.equal(classifyStage('Pre-reserva'), 'taronja')
  assert.equal(classifyStage('Prereserva calentet'), 'taronja')
  assert.equal(classifyStage('Pagament confirmat'), 'verd')
  assert.equal(classifyStage('Cerrada ganada'), 'verd')
  assert.equal(classifyStage('RQ enviada'), 'verd')
})

test('classifyStage maps proposal/pending stages to groc and drops unknown', () => {
  assert.equal(classifyStage('Pendent client'), 'groc')
  assert.equal(classifyStage('Proposta enviada'), 'groc')
  assert.equal(classifyStage('Propuesta'), 'groc')
  assert.equal(classifyStage('Pressupost'), 'groc')
  assert.equal(classifyStage('Pressupost enviat'), 'groc')
  assert.equal(classifyStage('Seguiment 1'), 'groc')
  assert.equal(classifyStage('Seguiment 2'), 'groc')
  assert.equal(classifyStage('Qualificació'), null)
  assert.equal(classifyStage(''), null)
})

test('Casaments routes Prereserva to groc without changing Empresa', () => {
  assert.equal(classifyStageForBusinessLine('Prereserva', 'Casaments'), 'groc')
  assert.equal(classifyStageForBusinessLine('Pre-reserva', 'Casaments'), 'groc')
  assert.equal(classifyStageForBusinessLine('Prereserva', 'Empresa'), 'taronja')
  assert.equal(classifyStageForBusinessLine('2na proposta', 'Casaments'), 'groc')
  assert.equal(classifyStageForBusinessLine('2ª PROPUESTA', 'Casaments'), 'groc')
  assert.equal(classifyStageForBusinessLine('2na proposta', 'Empresa'), 'groc')
  for (const stage of ['Propuesta', 'Pressupost', 'Pendent', 'Seguiment 1', 'Calentet']) {
    assert.equal(classifyStageForBusinessLine(stage, 'Casaments'), null)
  }
})

test('Casaments routes confirmed wedding stages to verd without changing Empresa', () => {
  for (const stage of [
    'Propuesta confirmada',
    'Proposta confirmada',
    'Full de dades',
    'Contracte signat',
    'Cerrada ganada',
  ]) {
    assert.equal(classifyStageForBusinessLine(stage, 'Casaments'), 'verd')
  }

  assert.equal(
    classifyStageForBusinessLine('Propuesta confirmada', 'Empresa'),
    'groc'
  )
  assert.equal(classifyStageForBusinessLine('Full de dades', 'Empresa'), null)
  assert.equal(classifyStageForBusinessLine('Contracte signat', 'Empresa'), null)
})

test('normalizeZohoDeals applies the Prereserva exception from Pipeline', async () => {
  const dependencies = {
    parseZohoDate: (value) => value || null,
    parseZohoTime: () => null,
    getLN: async () => 'Agenda',
    lnForMartaGranatoCommercial: (ln) => ln,
    stripCode: (value) => String(value).trim(),
    normalizeIncomingZohoCode: (value) => value || null,
    extractCodeFromName: () => null,
    isBadCode: () => false,
    hasRestaurantKeyword: () => false,
    findFincaForUbicacio: () => null,
    extractZohoDisplayName: () => null,
    operativeResponsableFromZohoDeal: () => '',
    fincaLnForDeal: (ln) => ln,
  }
  const base = {
    Deal_Name: 'Prereserva',
    Stage: 'Prereserva',
    Fecha_del_evento: '2027-06-21',
    Owner: { id: 'owner', name: 'Comercial' },
  }

  const normalized = await normalizeZohoDeals(
    [
      { ...base, id: 'casaments', Pipeline: 'Bodas' },
      { ...base, id: 'empresa', Pipeline: 'Corporativo' },
    ],
    dependencies
  )

  assert.deepEqual(
    normalized.map(({ LN, collection }) => ({ LN, collection })),
    [
      { LN: 'Casaments', collection: 'groc' },
      { LN: 'Empresa', collection: 'taronja' },
    ]
  )
})

test('normalizeZohoDeals imports Casaments confirmed stages as verd', async () => {
  const dependencies = {
    parseZohoDate: (value) => value || null,
    parseZohoTime: () => null,
    getLN: async () => 'Agenda',
    lnForMartaGranatoCommercial: (ln) => ln,
    stripCode: (value) => String(value).trim(),
    normalizeIncomingZohoCode: (value) => value || null,
    extractCodeFromName: () => null,
    isBadCode: () => false,
    hasRestaurantKeyword: () => false,
    findFincaForUbicacio: () => null,
    extractZohoDisplayName: () => null,
    operativeResponsableFromZohoDeal: () => '',
    fincaLnForDeal: (ln) => ln,
  }
  const stages = [
    'Propuesta confirmada',
    'Full de dades',
    'Contracte signat',
    'Cerrada ganada',
  ]
  const deals = stages.map((Stage, index) => ({
    id: `casaments-confirmat-${index}`,
    Deal_Name: Stage,
    Stage,
    Pipeline: 'Bodas',
    Fecha_del_evento: '2027-06-21',
    Owner: { id: 'owner', name: 'Comercial' },
  }))

  const normalized = await normalizeZohoDeals(deals, dependencies)

  assert.equal(normalized.length, stages.length)
  assert.deepEqual(
    normalized.map(({ LN, collection }) => ({ LN, collection })),
    stages.map(() => ({ LN: 'Casaments', collection: 'verd' }))
  )
})

test('a dated Tast sencer remains eligible outside the standard commercial stages', () => {
  assert.equal(
    classifyZohoDealStage({
      Stage: 'Full de dades',
      Tipus_Tast_de_Men: 'Tast sencer',
      Data_Tast_Sencer: '2026-11-26',
      Data_Tast_Sencer1: null,
    }),
    'groc'
  )
  assert.equal(
    classifyZohoDealStage({
      Stage: 'Full de dades',
      Tipus_Tast_de_Men: 'Tast sencer',
      Data_Tast_Sencer: null,
      Data_Tast_Sencer1: null,
    }),
    null
  )
  assert.equal(
    classifyZohoDealStage({
      Stage: 'Full de dades',
      Tipus_Tast_de_Men: null,
      Data_Tast_Sencer: '2026-11-26',
      Data_Tast_Sencer1: null,
    }),
    null
  )
})

test('isLostZohoStage recognizes Spanish and Catalan lost stages', () => {
  assert.equal(isLostZohoStage('Cerrada perdida'), true)
  assert.equal(isLostZohoStage('PÉRDIDA'), true)
  assert.equal(isLostZohoStage('Oportunitat perduda'), true)
  assert.equal(isLostZohoStage('Cerrada ganada'), false)
  assert.equal(isLostZohoStage('Propuesta enviada'), false)
})

test('resolveZohoEndTime prioritizes wedding end time and falls back to event end time', () => {
  const parseTime = (value) => {
    const match = String(value || '').match(/(\d{1,2}):(\d{2})/)
    return match ? `${match[1].padStart(2, '0')}:${match[2]}` : null
  }

  assert.equal(
    resolveZohoEndTime(
      { Hora_Fi_Boda: '01:30 h', Hora_Fi_Evento: '23:00' },
      parseTime
    ),
    '01:30'
  )
  assert.equal(
    resolveZohoEndTime(
      { Hora_Fi_Boda: '', Hora_Fi_Evento: '9:15' },
      parseTime
    ),
    '09:15'
  )
  assert.equal(resolveZohoEndTime({}, parseTime), null)
})
