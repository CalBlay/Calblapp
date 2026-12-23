const assert = require('node:assert/strict')
const { test } = require('node:test')

const { generateMenuTastingPdf } = require('../src/lib/tastMenu/pdf')
const { menuTastingStandLogoDataUrl } = require('../src/lib/tastMenu/pdfStandLogos')

test('loads the extracted stand logos as printable transparent PNG data', () => {
  for (const icon of ['charcuteria', 'queseria', 'veggie', 'huevos', 'cocinados', 'showcooking']) {
    const logo = menuTastingStandLogoDataUrl(icon)
    assert.match(logo, /^data:image\/png;base64,/)
    assert.ok(logo.length > 1_000)
  }
  assert.equal(
    menuTastingStandLogoDataUrl('robata'),
    menuTastingStandLogoDataUrl('showcooking')
  )
  assert.equal(menuTastingStandLogoDataUrl('unknown'), null)
})

test('generates a valid menu tasting PDF with the selected content', () => {
  const form = {
    id: 'form-test',
    sourceEventId: 'event-test',
    occurrenceType: 'menu_tasting_1',
    eventName: 'MAR & SERGI',
    eventCode: 'C2500001',
    tastingDate: '2027-01-23',
    tastingTime: '12:30',
    location: 'Restaurant Mirador',
    service: 'MENU CASAMENT CB5',
    menuCode: 'CB5',
    catalogId: 'catalog-test',
    catalogVersion: 1,
    status: 'submitted',
    catalogSnapshot: {
      menuCode: 'CB5', name: 'CB5', version: 1, label: 'CB5', source: '', verified: true,
      fixedStands: true,
      aperitivos: Array.from({ length: 12 }, (_, index) => [`Aperitiu ${index + 1}`, 'Descripció']),
      stands: [{
        title: 'PLATS CUINATS', icon: 'cocinados', color: 'A66E43', lines: [['Selecció']],
        note: '', dishes: ['Arròs'],
      }],
      options: [{ id: '12-1', aperitivos: 12, stands: 1, label: '12 + 1' }],
    },
    selection: {
      optionId: '12-1',
      aperitivos: [...Array(12).keys()],
      stands: [0],
      dishes: { 0: 'Arròs' },
      upgrades: { charcuteria: false, queseria: false },
      welcome: true,
      observations: 'Sense gluten.',
    },
  }

  const result = generateMenuTastingPdf(form)
  assert.match(result.filename, /^Tast-Menu_MAR-SERGI_CB5\.pdf$/)
  assert.equal(result.bytes.subarray(0, 4).toString(), '%PDF')
  assert.ok(result.bytes.length > 3000)
})
