const test = require('node:test')
const assert = require('node:assert/strict')

const { compareSpaceReservationRows } = require('../src/lib/spacesReservationSort.ts')
const {
  indexSpaceOwnershipDocs,
  resolveSpaceKind,
} = require('../src/lib/costServeis/spaceOwnership.ts')

test('ordena primer els centres propis i alfabèticament dins de cada grup', () => {
  const rows = [
    { finca: 'Zoo extern', isOwn: false },
    { finca: 'Àgora pròpia', isOwn: true },
    { finca: 'Bosc propi', isOwn: true },
    { finca: 'Àtic extern', isOwn: false },
  ]

  assert.deepEqual(rows.sort(compareSpaceReservationRows).map((row) => row.finca), [
    'Àgora pròpia',
    'Bosc propi',
    'Àtic extern',
    'Zoo extern',
  ])
})

test('els centres sense classificació queden després dels propis', () => {
  const rows = [
    { finca: 'Centre desconegut' },
    { finca: 'Masia pròpia', isOwn: true },
  ]

  assert.equal(rows.sort(compareSpaceReservationRows)[0].finca, 'Masia pròpia')
})

test('una variant abreujada del nom conserva la classificació de finca pròpia', () => {
  const index = indexSpaceOwnershipDocs([
    {
      id: 'batllori',
      data: {
        nom: 'Finca Batllori (CCH00123)',
        code: 'CCH00123',
        tipus: 'Propi',
      },
    },
  ])

  assert.equal(resolveSpaceKind(index, { location: 'Finca Batllori' }), 'Propi')
})

test('prioritza propis i externs, i dins de cada bloc verd, taronja i groc', () => {
  const row = (finca, isOwn, stage) => ({
    finca,
    isOwn,
    dies: [{ events: [{ stage }] }],
  })
  const rows = [
    row('Extern groc', false, 'groc'),
    row('Propi groc', true, 'groc'),
    row('Extern verd', false, 'verd'),
    row('Propi taronja', true, 'taronja'),
    row('Propi verd', true, 'verd'),
    row('Extern taronja', false, 'taronja'),
  ]

  assert.deepEqual(rows.sort(compareSpaceReservationRows).map((item) => item.finca), [
    'Propi verd',
    'Propi taronja',
    'Propi groc',
    'Extern verd',
    'Extern taronja',
    'Extern groc',
  ])
})

test('en una fila mixta mana lestat actiu mes pendent', () => {
  const rows = [
    {
      finca: 'Masia taronja',
      isOwn: true,
      dies: [{ events: [{ stage: 'verd', cancelled: true }, { stage: 'taronja' }] }],
    },
    {
      finca: 'Masia verda',
      isOwn: true,
      dies: [{ events: [{ stage: 'groc' }, { stage: 'verd' }] }],
    },
  ]

  assert.deepEqual(rows.sort(compareSpaceReservationRows).map((item) => item.finca), [
    'Masia taronja',
    'Masia verda',
  ])
})

test('les proves de menu no decideixen el color dordenacio de lespai', () => {
  const rows = [
    {
      finca: 'Espai amb pressupost',
      isOwn: true,
      dies: [{ events: [
        { stage: 'groc' },
        { stage: 'verd', isMenuTasting: true },
      ] }],
    },
    {
      finca: 'Espai calentet',
      isOwn: true,
      dies: [{ events: [{ stage: 'taronja' }] }],
    },
    {
      finca: 'Espai amb prova verda',
      isOwn: true,
      dies: [{ events: [{ stage: 'verd', isMenuTasting: true }] }],
    },
  ]

  assert.deepEqual(rows.sort(compareSpaceReservationRows).map((item) => item.finca), [
    'Espai calentet',
    'Espai amb pressupost',
    'Espai amb prova verda',
  ])
})

test('els externs sordenen per color i alfabeticament dins de cada color', () => {
  const external = (finca, stage) => ({
    finca,
    isOwn: false,
    dies: [{ events: [{ stage }] }],
  })
  const rows = [
    external('Zulu groc', 'groc'),
    external('Beta taronja', 'taronja'),
    external('Alfa groc', 'groc'),
    external('Marina verda', 'verd'),
    external('Alfa taronja', 'taronja'),
  ]

  assert.deepEqual(rows.sort(compareSpaceReservationRows).map((item) => item.finca), [
    'Marina verda',
    'Alfa taronja',
    'Beta taronja',
    'Alfa groc',
    'Zulu groc',
  ])
})

test('un extern verd va abans dun extern que barreja verd i groc', () => {
  const rows = [
    {
      finca: 'Auditori Illa',
      isOwn: false,
      dies: [{ events: [{ stage: 'groc' }, { stage: 'verd' }] }],
    },
    {
      finca: 'El Vilar de la Duquesa',
      isOwn: false,
      dies: [{ events: [{ stage: 'verd' }] }],
    },
  ]

  assert.deepEqual(rows.sort(compareSpaceReservationRows).map((item) => item.finca), [
    'El Vilar de la Duquesa',
    'Auditori Illa',
  ])
})

test('els cancel·lats queden al final de cada bloc propi i extern', () => {
  const row = (finca, isOwn, stage, cancelled = false) => ({
    finca,
    isOwn,
    dies: [{ events: [{ stage, cancelled }] }],
  })
  const rows = [
    row('Extern cancel·lat B', false, 'verd', true),
    row('Propi groc', true, 'groc'),
    row('Extern groc', false, 'groc'),
    row('Propi cancel·lat', true, 'verd', true),
    row('Extern cancel·lat A', false, 'taronja', true),
    row('Propi verd', true, 'verd'),
  ]

  assert.deepEqual(rows.sort(compareSpaceReservationRows).map((item) => item.finca), [
    'Propi verd',
    'Propi groc',
    'Propi cancel·lat',
    'Extern groc',
    'Extern cancel·lat A',
    'Extern cancel·lat B',
  ])
})

test('un espai amb reserves actives i cancel·lades sordena per lactiva', () => {
  const rows = [
    {
      finca: 'Espai mixt verd',
      isOwn: false,
      dies: [{ events: [
        { stage: 'groc', cancelled: true },
        { stage: 'verd', cancelled: false },
      ] }],
    },
    {
      finca: 'Espai groc',
      isOwn: false,
      dies: [{ events: [{ stage: 'groc' }] }],
    },
  ]

  assert.deepEqual(rows.sort(compareSpaceReservationRows).map((item) => item.finca), [
    'Espai mixt verd',
    'Espai groc',
  ])
})
