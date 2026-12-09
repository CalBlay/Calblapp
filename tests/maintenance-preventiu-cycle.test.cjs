const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

const route = fs.readFileSync(
  path.join(__dirname, '../src/app/api/maintenance/preventius/completed/route.ts'),
  'utf8'
)

test('a preventive maintenance cycle restarts when work becomes done', () => {
  assert.match(
    route,
    /startsNewCycle\s*=\s*normalizedStatus === 'fet' && currentStatus !== 'fet' && currentStatus !== 'validat'/
  )
  assert.match(route, /resolvedTemplateId && startsNewCycle/)
  assert.match(route, /lastDone: resolvedOn/)
})

test('validation and reopening preserve the completion cycle dates', () => {
  assert.match(
    route,
    /completedAt: startsNewCycle \? completedAt : currentRecord\?\.completedAt \|\| completedAt/
  )
  assert.match(
    route,
    /nextDue: startsNewCycle[\s\S]*currentRecord\?\.nextDue \?\? body\.nextDue \?\? null/
  )
})
