const test = require('node:test')
const assert = require('node:assert/strict')

const {
  filterValidatedLoadingEvents,
} = require('../src/lib/logistics/expeditionsMonitor')

test('expeditions monitor only keeps validated truck loads', () => {
  const events = [
    { eventKey: 'validated', readyForDispatch: true },
    { eventKey: 'pending', readyForDispatch: false },
  ]

  assert.deepEqual(filterValidatedLoadingEvents(events), [events[0]])
})

test('validation must be explicitly true', () => {
  const events = [
    { eventKey: 'validated', readyForDispatch: true },
    { eventKey: 'missing-validation' },
  ]

  assert.deepEqual(filterValidatedLoadingEvents(events), [events[0]])
})
