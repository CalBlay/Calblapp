const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

const ROOT = path.join(__dirname, '..')
const page = fs.readFileSync(
  path.join(ROOT, 'src/app/menu/manteniment/preventius/planificador/page.tsx'),
  'utf8'
)
const dataHook = fs.readFileSync(
  path.join(ROOT, 'src/app/menu/manteniment/preventius/planificador/usePlannerData.ts'),
  'utf8'
)

test('planner status and quick-range filters keep multiple active values', () => {
  assert.match(page, /useState<PlannerStatusFilter\[\]>\(\[\]\)/)
  assert.match(page, /current\.includes\(status\)[\s\S]*\.\.\.current, status/)
  assert.match(page, /preventiusFilter\.includes\('due'\)/)
  assert.match(page, /ticketsAgeFilter\.includes\('days_1_2'\)/)
  assert.match(dataHook, /preventiusFilter\.includes\(t\.dueState\)/)
  assert.match(dataHook, /ticketsAgeFilter\.includes\(ticket\.ageBucket\)/)
})
