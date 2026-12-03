const assert = require('node:assert/strict')
const { test } = require('node:test')

const {
  detectTastingMenuCode,
  tastingFormDocumentId,
} = require('../src/lib/tastMenu/menuCode')

test('detects supported CB menu codes inside Zoho service labels', () => {
  assert.equal(detectTastingMenuCode('MENU CASAMENT CB2'), 'CB2')
  assert.equal(detectTastingMenuCode('Menú casament · cb5 2027'), 'CB5')
  assert.equal(detectTastingMenuCode('CB4: 5 pax / CB3: 4 pax'), 'CB4')
  assert.equal(detectTastingMenuCode('MENÚ EMPRESA'), null)
  assert.equal(detectTastingMenuCode('CB20'), null)
})

test('builds a stable form id from the opportunity and PM occurrence type', () => {
  assert.equal(
    tastingFormDocumentId('zoho/123', 'menu_tasting_1'),
    'zoho-123__menu_tasting_1',
  )
})

