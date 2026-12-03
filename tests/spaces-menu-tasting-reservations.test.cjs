const assert = require('node:assert/strict')
const { test } = require('node:test')

const {
  buildSpaceMenuTastingReservation,
  groupSpaceMenuTastingReservations,
} = require('../src/lib/spacesMenuTastingReservations')

const sourceData = {
  NomEvent: 'CASAMENT PROVA',
  Ubicacio: 'Masia de l’esdeveniment',
  LN: 'Casaments',
  Comercial: 'Anna',
  code: 'CEU0123',
  DataInici: '2027-06-20',
  Data_1_Prova_Men: '2027-01-09T12:30:00',
  Ubicaci_1a_Part: 'Orígens (CPO00001)',
  Comensals: 12,
  Data_2a_Part_Tast: '2027-02-17',
  Ubicaci_2a_part: 'Restaurant Mirador (CRM00002)',
  Comensals_2a: 5,
  Hora: '18:30 h',
}

test('pinta PM i PM2 a la data i el centre específics de cada prova', () => {
  const pm = buildSpaceMenuTastingReservation({
    sourceData,
    sourceEventId: 'zoho-1',
    configIndex: 0,
    stage: 'verd',
    rangeStart: '2027-01-01',
    rangeEnd: '2027-01-31',
  })
  const pm2 = buildSpaceMenuTastingReservation({
    sourceData,
    sourceEventId: 'zoho-1',
    configIndex: 1,
    stage: 'verd',
    rangeStart: '2027-02-01',
    rangeEnd: '2027-02-28',
  })

  assert.equal(pm.id, 'zoho-1::pm1')
  assert.equal(pm.date, '2027-01-09')
  assert.equal(pm.finca, 'Orígens')
  assert.equal(pm.numPax, 12)
  assert.equal(pm.startTime, '12:30')
  assert.equal(pm.isMenuTasting, true)

  assert.equal(pm2.id, 'zoho-1::pm2')
  assert.equal(pm2.date, '2027-02-17')
  assert.equal(pm2.finca, 'Restaurant Mirador')
  assert.equal(pm2.numPax, 5)
  assert.equal(pm2.startTime, '18:30')
})

test('un tast sencer ocupa el seu centre i elimina les PM residuals', () => {
  const fullData = {
    ...sourceData,
    Tipus_Tast_de_Men: 'Tast sencer',
    MenuTastingFullDate: '2027-03-11',
    Ubicaci_Tast_Sencer: 'Orígens',
    NumPax: 24,
    HoraInici: '13:00',
  }

  const full = buildSpaceMenuTastingReservation({
    sourceData: fullData,
    sourceEventId: 'zoho-full',
    configIndex: 2,
    stage: 'verd',
    rangeStart: '2027-03-01',
    rangeEnd: '2027-03-31',
  })
  const residualPm = buildSpaceMenuTastingReservation({
    sourceData: fullData,
    sourceEventId: 'zoho-full',
    configIndex: 0,
    stage: 'verd',
    rangeStart: '2027-01-01',
    rangeEnd: '2027-01-31',
  })

  assert.equal(full.id, 'zoho-full::pms')
  assert.equal(full.date, '2027-03-11')
  assert.equal(full.finca, 'Orígens')
  assert.equal(full.numPax, 24)
  assert.equal(residualPm, null)
})

test('la prova d’Empresa utilitza la ubicació i data dedicades', () => {
  const company = buildSpaceMenuTastingReservation({
    sourceData: {
      NomEvent: 'EMPRESA PROVA',
      Ubicacio: 'Centre de l’esdeveniment',
      LN: 'Empresa',
      Comercial: 'Marta',
      Data_i_hora: '2027-04-15T16:45:00+02:00',
      Ubicaci: 'Sala Empresa (CSE00003)',
      Pax: 30,
      confirmar_prova: true,
    },
    sourceEventId: 'zoho-company',
    configIndex: 3,
    stage: 'taronja',
    rangeStart: '2027-04-01',
    rangeEnd: '2027-04-30',
  })

  assert.equal(company.id, 'zoho-company::pme')
  assert.equal(company.date, '2027-04-15')
  assert.equal(company.finca, 'Sala Empresa')
  assert.equal(company.numPax, 30)
  assert.equal(company.startTime, '16:45')
})

test('agrupa en una targeta els tastos del mateix centre, dia i hora i suma els pax', () => {
  const first = buildSpaceMenuTastingReservation({
    sourceData,
    sourceEventId: 'zoho-1',
    configIndex: 0,
    stage: 'verd',
    rangeStart: '2027-01-01',
    rangeEnd: '2027-01-31',
  })
  const second = buildSpaceMenuTastingReservation({
    sourceData: {
      ...sourceData,
      NomEvent: 'SEGON CASAMENT',
      code: 'CEU0456',
      Comensals: 8,
    },
    sourceEventId: 'zoho-2',
    configIndex: 0,
    stage: 'taronja',
    rangeStart: '2027-01-01',
    rangeEnd: '2027-01-31',
  })

  const grouped = groupSpaceMenuTastingReservations([first, second])

  assert.equal(grouped.length, 1)
  assert.equal(grouped[0].eventName, 'Proves de menú')
  assert.equal(grouped[0].numPax, 20)
  assert.equal(grouped[0].projectOpportunityCount, 2)
  assert.equal(grouped[0].stage, 'verd')
  assert.deepEqual(
    grouped[0].menuTastingDetails.map(({ code, numPax }) => ({ code, numPax })),
    [
      { code: 'CEU0123', numPax: 12 },
      { code: 'CEU0456', numPax: 8 },
    ]
  )
})

test('manté separades dues sessions de tast a hores diferents', () => {
  const first = buildSpaceMenuTastingReservation({
    sourceData,
    sourceEventId: 'zoho-1',
    configIndex: 0,
    stage: 'verd',
    rangeStart: '2027-01-01',
    rangeEnd: '2027-01-31',
  })
  const second = {
    ...first,
    id: 'zoho-2::pm1',
    sourceEventId: 'zoho-2',
    startTime: '18:30',
    HoraInici: '18:30',
    menuTastingDetails: [
      {
        ...first.menuTastingDetails[0],
        sourceEventId: 'zoho-2',
        code: 'CEU0456',
      },
    ],
  }

  assert.equal(groupSpaceMenuTastingReservations([first, second]).length, 2)
})
