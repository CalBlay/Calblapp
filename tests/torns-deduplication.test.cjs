const assert = require('node:assert/strict')
const { test } = require('node:test')

const {
  consolidateResponsibleTorns,
  dedupeTorns,
  matchesTornWorkerIdentity,
} = require('../src/services/tornsService')

const worker = {
  key: 'worker-1',
  id: 'worker-1',
  name: 'Digno Belliard',
  role: 'conductor',
  startTime: '15:00',
  endTime: '19:00',
  meetingPoint: 'Masia Rosas',
  department: 'serveis',
}

const base = {
  id: 'old-doc',
  code: 'E2600527',
  eventId: 'deal-123',
  eventName: 'LIWLIG - MASIA ROSAS',
  date: '2026-11-16',
  dayNote: 'Muntatge',
  phaseLabel: 'Muntatge',
  startDate: '2026-11-16',
  endDate: '2026-11-16',
  startTime: '15:00',
  endTime: '19:00',
  meetingPoint: 'Masia Rosas',
  location: 'Masia Rosas',
  department: 'serveis',
  __rawWorkers: [worker],
}

test('reopened equivalent quadrant documents produce one shift', () => {
  const result = dedupeTorns([
    base,
    { ...base, id: 'reopened-doc-1' },
    { ...base, id: 'reopened-doc-2', eventId: 'deal-123__muntatge__2026-11-16' },
  ])

  assert.equal(result.length, 1)
  assert.equal(result[0].__rawWorkers.length, 1)
  assert.equal(result[0].__rawWorkers[0].name, 'Digno Belliard')
})

test('equivalent shift documents merge different workers without duplicating them', () => {
  const secondWorker = {
    ...worker,
    key: 'worker-2',
    id: 'worker-2',
    name: 'Anna Puig',
    role: 'treballador',
  }
  const result = dedupeTorns([
    base,
    { ...base, id: 'new-doc', __rawWorkers: [worker, secondWorker] },
  ])

  assert.equal(result.length, 1)
  assert.deepEqual(
    result[0].__rawWorkers.map((item) => item.name).sort(),
    ['Anna Puig', 'Digno Belliard']
  )
})

test('responsible role wins on the user card when the same person is also the driver', () => {
  const result = dedupeTorns([
    {
      ...base,
      __rawWorkers: [
        { ...worker, plate: '1234 ABC' },
        {
          ...worker,
          role: 'responsable',
        },
      ],
    },
  ])

  assert.equal(result[0].__rawWorkers.length, 1)
  assert.equal(result[0].__rawWorkers[0].role, 'responsable')
  assert.equal(result[0].__rawWorkers[0].plate, '1234 ABC')
})

test('different phases or schedules remain separate shifts', () => {
  const result = dedupeTorns([
    base,
    { ...base, id: 'event-doc', dayNote: 'Event', phaseLabel: 'Event' },
    { ...base, id: 'later-doc', startTime: '20:00', endTime: '23:00' },
  ])

  assert.equal(result.length, 3)
})

test('equivalent shifts preserve the jamonero specialty alongside the primary role', () => {
  const result = dedupeTorns([
    base,
    {
      ...base,
      id: 'jamonero-doc',
      __rawWorkers: [{ ...worker, role: 'treballador', isJamonero: true }],
    },
  ])

  assert.equal(result[0].__rawWorkers[0].role, 'conductor')
  assert.equal(result[0].__rawWorkers[0].isJamonero, true)
})

test('responsible sees one event card with the full interval and one phase closing', () => {
  const responsible = {
    ...worker,
    id: 'responsible-1',
    key: 'responsible-1',
    name: 'Luis Soguero',
    role: 'responsable',
  }
  const result = consolidateResponsibleTorns([
    {
      ...base,
      id: 'event-shift-1',
      quadrantId: 'event-shift-1',
      dayNote: 'Event',
      phaseLabel: 'Event',
      startTime: '09:30',
      endTime: '17:30',
      workerName: responsible.name,
      workerRole: 'responsable',
      __rawWorkers: [{ ...responsible, startTime: '09:30', endTime: '17:30' }],
    },
    {
      ...base,
      id: 'event-shift-2',
      quadrantId: 'event-shift-2',
      dayNote: 'Event',
      phaseLabel: 'Event',
      startTime: '12:30',
      endTime: '17:30',
      workerName: responsible.name,
      workerRole: 'responsable',
      __rawWorkers: [{ ...responsible, startTime: '12:30', endTime: '17:30' }],
    },
  ])

  assert.equal(result.length, 1)
  assert.equal(result[0].startTime, '09:30')
  assert.equal(result[0].endTime, '17:30')
  assert.equal(result[0].quadrantId, null)
})

test('worker shifts match the stable user ID even when account and personnel names differ', () => {
  assert.equal(
    matchesTornWorkerIdentity(
      { id: 'luz-del-alba-wz6c', name: 'Luz Belliard' },
      { id: 'luz-del-alba-wz6c', name: 'Luz Del Alba' }
    ),
    true
  )
})

test('worker shifts do not match a different ID just because the name is the same', () => {
  assert.equal(
    matchesTornWorkerIdentity(
      { id: 'worker-a', name: 'Nom Compartit' },
      { id: 'worker-b', name: 'Nom Compartit' }
    ),
    false
  )
})

test('legacy shifts without worker ID still fall back to the normalized name', () => {
  assert.equal(
    matchesTornWorkerIdentity(
      { name: 'Luz Belliard' },
      { id: 'luz-del-alba-wz6c', name: 'luz bélliard' }
    ),
    true
  )
})
