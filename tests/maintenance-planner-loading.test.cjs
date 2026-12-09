const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

const ROOT = path.join(__dirname, '..')
const plannerData = fs.readFileSync(
  path.join(ROOT, 'src/app/menu/manteniment/preventius/planificador/usePlannerData.ts'),
  'utf8'
)
const templatesRoute = fs.readFileSync(
  path.join(ROOT, 'src/app/api/maintenance/templates/route.ts'),
  'utf8'
)

test('planner waits for master data and loads ticket data only once per calendar refresh', () => {
  assert.match(plannerData, /if \(!masterDataReady\) return/)
  assert.equal(
    (plannerData.match(/loadTicketsData\(\{ start: startStr, end: endStr \}\)/g) || []).length,
    1
  )
})

test('planner requests lightweight templates and paints preventive items before tickets finish', () => {
  assert.match(plannerData, /maintenance\/templates\?view=planner/)
  assert.match(
    plannerData,
    /const plannedRes = await plannedRequest[\s\S]*setScheduledItems\(plannedMapped\)[\s\S]*const ticketsData = await ticketsDataRequest/
  )
  assert.match(templatesRoute, /plannerView[\s\S]*normalizePlannerTemplateDocument/)
})
