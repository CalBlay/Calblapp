const assert = require('node:assert/strict')
const { test } = require('node:test')

const { sanitizeMenuTastingSelection } = require('../src/lib/tastMenu/selection')

const aperitivos = Array.from({ length: 16 }, (_, index) => [`Aperitiu ${index + 1}`])
const stands = Array.from({ length: 5 }, (_, index) => ({
  title: `Paradeta ${index + 1}`,
  icon: index === 0 ? 'cocinados' : index === 1 ? 'charcuteria' : 'robata',
  color: 'A66E43',
  lines: [],
  note: '',
  dishes: index === 0 ? ['Arròs', 'Fideuà'] : [],
}))

test('CB5 fixes every stand and requires the cooked dish', () => {
  const catalog = {
    menuCode: 'CB5', name: 'CB5', version: 1, label: 'CB5', source: '', verified: true,
    fixedStands: true, aperitivos, stands,
    options: [{ id: '12-5', aperitivos: 12, stands: 5, label: '12 + 5' }],
  }
  const partial = sanitizeMenuTastingSelection({ aperitivos: [...Array(12).keys()] }, catalog)
  assert.deepEqual(partial.selection.stands, [0, 1, 2, 3, 4])
  assert.equal(partial.complete, false)

  const complete = sanitizeMenuTastingSelection({
    aperitivos: [...Array(12).keys()],
    dishes: { 0: 'Arròs' },
    upgrades: { charcuteria: true },
  }, catalog)
  assert.equal(complete.complete, true)
  assert.equal(complete.selection.upgrades.charcuteria, true)
})

test('CB2 derives the 11 + 4 or 14 + 3 option from the selection', () => {
  const catalog = {
    menuCode: 'CB2', name: 'CB2', version: 1, label: 'CB2', source: '', verified: true,
    fixedStands: false, aperitivos, stands,
    options: [
      { id: '11-4', aperitivos: 11, stands: 4, label: '11 + 4' },
      { id: '14-3', aperitivos: 14, stands: 3, label: '14 + 3' },
    ],
  }
  const first = sanitizeMenuTastingSelection({
    aperitivos: [...Array(11).keys()], stands: [1, 2, 3, 4],
  }, catalog)
  assert.equal(first.selection.optionId, '11-4')
  assert.equal(first.complete, true)

  const second = sanitizeMenuTastingSelection({
    aperitivos: [...Array(14).keys()], stands: [1, 2, 3],
  }, catalog)
  assert.equal(second.selection.optionId, '14-3')
  assert.equal(second.complete, true)
})
