const test = require('node:test')
const assert = require('node:assert/strict')

const { eventSpaceNames } = require('../src/lib/spacesEventSpaceNames.ts')

test('una oportunitat verda nomes reserva la ubicacio final', () => {
  const data = {
    Ubicacio: 'Masia Torreblanca (CEU001007)',
    Ubicacions: [
      'Casa del Mar',
      'Masia Torreblanca',
      'Mirador de les Caves',
    ],
  }

  assert.deepEqual(eventSpaceNames(data, true), ['Masia Torreblanca'])
})

test('una oportunitat no confirmada conserva totes les ubicacions candidates', () => {
  const data = {
    Ubicacio: 'Casa del Mar',
    Ubicacions: ['Casa del Mar', 'Masia Torreblanca', 'Casa del Mar'],
  }

  assert.deepEqual(eventSpaceNames(data), ['Casa del Mar', 'Masia Torreblanca'])
})

test('la llista sincronitzada substitueix els espais antics en comptes de conservar-los', () => {
  const data = {
    Ubicacio: 'Masia Torreblanca',
    Ubicacions: ['Masia Torreblanca'],
    Finca_2: ['Casa del Mar (CEU0029)'],
    Espai_2: ['Mirador de les Caves (CCE00007)'],
  }

  assert.deepEqual(eventSpaceNames(data), ['Masia Torreblanca'])
})

test('una llista sincronitzada buida elimina tambe els espais antics', () => {
  const data = {
    Ubicacio: '',
    Ubicacions: [],
    Finca_2: ['Casa del Mar (CEU0029)'],
  }

  assert.deepEqual(eventSpaceNames(data), [])
})

test('un document verd antic sense Ubicacio utilitza nomes la primera candidata', () => {
  const data = {
    Finca_2: ['Casa del Mar (CEU0029)', 'Masia Torreblanca (CEU001007)'],
  }

  assert.deepEqual(eventSpaceNames(data, true), ['Casa del Mar'])
})
