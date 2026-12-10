const test = require('node:test')
const assert = require('node:assert/strict')

const {
  buildPreparationResetForCalendarDateChange,
  calendarEventDatesChanged,
} = require('../src/lib/logistics/calendarPreparationReset')

test('detects a real calendar date change', () => {
  const previous = { DataInici: '2026-10-27', DataFi: '2026-10-27' }

  assert.equal(
    calendarEventDatesChanged(previous, {
      DataInici: '2026-12-14',
      DataFi: '2026-12-14',
    }),
    true
  )
})

test('does not reset preparation when calendar sends the same dates', () => {
  const previous = { DataInici: '2026-12-14', DataFi: '2026-12-14' }

  assert.deepEqual(
    buildPreparationResetForCalendarDateChange(previous, {
      DataInici: '2026-12-14',
      DataFi: '2026-12-14',
    }),
    {}
  )
})

test('clears stale planning and completion state after replanning', () => {
  const reset = buildPreparationResetForCalendarDateChange(
    { DataInici: '2026-10-27', DataFi: '2026-10-27' },
    { DataInici: '2026-12-14', DataFi: '2026-12-14' }
  )

  assert.deepEqual(reset, {
    PreparacioData: '',
    PreparacioHora: '',
    PreparacioFeta: false,
    PreparacioFetaPerUserId: '',
    PreparacioFetaPerNom: '',
    PreparacioFetaAt: '',
    PreparacioMagatzems: {},
    PreparacioConfirmada: false,
    PreparacioConfirmadaAt: '',
    PreparacioConfirmadaPerUserId: '',
    PreparacioConfirmadaPerNom: '',
  })
})
