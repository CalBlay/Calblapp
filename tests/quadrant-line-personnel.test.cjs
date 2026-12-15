const assert = require('node:assert/strict')
const { test } = require('node:test')

const {
  attachManualWorkerLineSchedules,
  collectQuadrantLinePersonnel,
} = require('../src/lib/quadrantLinePersonnel')

test('role-line hours override quadrant header hours for every assigned person', () => {
  const rows = collectQuadrantLinePersonnel({
    startDate: '2026-11-10',
    startTime: '08:00',
    endTime: '23:00',
    meetingPoint: 'Capcalera',
    treballadors: [
      { id: 'w1', name: 'Anna', endTimeReal: '18:15' },
      { id: 'w2', name: 'Pau' },
    ],
    groups: [
      {
        id: 'line-a',
        serviceDate: '2026-11-11',
        startTime: '10:00',
        endTime: '18:00',
        meetingPoint: 'Magatzem',
        roleLines: [
          { personId: 'w1', personName: 'Anna', role: 'treballador', startTime: '10:30', endTime: '17:45' },
        ],
      },
      {
        id: 'line-b',
        serviceDate: '2026-11-11',
        startTime: '12:00',
        endTime: '20:00',
        roleLines: [
          { personId: 'w2', personName: 'Pau', role: 'conductor' },
        ],
      },
    ],
  })

  assert.deepEqual(
    rows.map((row) => ({
      name: row.name,
      role: row.role,
      startDate: row.startDate,
      startTime: row.startTime,
      endTime: row.endTime,
      groupId: row.groupId,
      endTimeReal: row.endTimeReal,
    })),
    [
      {
        name: 'Anna',
        role: 'treballador',
        startDate: '2026-11-11',
        startTime: '10:30',
        endTime: '17:45',
        groupId: 'line-a',
        endTimeReal: '18:15',
      },
      {
        name: 'Pau',
        role: 'conductor',
        startDate: '2026-11-11',
        startTime: '12:00',
        endTime: '20:00',
        groupId: 'line-b',
        endTimeReal: undefined,
      },
    ]
  )
})

test('legacy quadrants still fall back to person and header hours', () => {
  const [person] = collectQuadrantLinePersonnel({
    startDate: '2026-11-10',
    startTime: '08:00',
    endTime: '16:00',
    treballadors: [{ name: 'Anna', startTime: '09:00' }],
  })

  assert.equal(person.startTime, '09:00')
  assert.equal(person.endTime, '16:00')
})

test('jamonero role lines preserve the specialty for event personnel', () => {
  const [person] = collectQuadrantLinePersonnel({
    startDate: '2026-12-20',
    treballadors: [{ id: 'jam-1', name: 'Joan' }],
    groups: [
      {
        id: 'servei-1',
        roleLines: [
          { personId: 'jam-1', personName: 'Joan', role: 'jamonero' },
        ],
      },
    ],
  })

  assert.equal(person.role, 'treballador')
  assert.equal(person.isJamonero, true)
})

test('legacy worker isJamonero flag is preserved for event personnel', () => {
  const [person] = collectQuadrantLinePersonnel({
    startDate: '2026-12-20',
    treballadors: [{ id: 'jam-1', name: 'Joan', isJamonero: true }],
  })

  assert.equal(person.isJamonero, true)
})

test('explicit worker role overrides a stale top-level jamonero flag', () => {
  const [person] = collectQuadrantLinePersonnel({
    startDate: '2026-12-20',
    treballadors: [{ id: 'worker-1', name: 'Carolina', isJamonero: true }],
    groups: [
      {
        roleLines: [
          { personId: 'worker-1', personName: 'Carolina', role: 'treballador' },
        ],
      },
    ],
  })

  assert.equal(person.role, 'treballador')
  assert.equal(person.isJamonero, false)
})

test('arrival time follows person, group and quadrant precedence', () => {
  const rows = collectQuadrantLinePersonnel({
    startDate: '2026-11-10',
    startTime: '12:00',
    arrivalTime: '09:00',
    treballadors: [
      { id: 'w1', name: 'Anna' },
      { id: 'w2', name: 'Pau' },
    ],
    groups: [
      {
        id: 'kitchen-a',
        arrivalTime: '09:30',
        roleLines: [
          { personId: 'w1', personName: 'Anna', role: 'treballador', arrivalTime: '09:45' },
          { personId: 'w2', personName: 'Pau', role: 'treballador' },
        ],
      },
    ],
  })

  assert.deepEqual(
    rows.map((row) => ({ name: row.name, startTime: row.startTime, arrivalTime: row.arrivalTime })),
    [
      { name: 'Anna', startTime: '12:00', arrivalTime: '09:45' },
      { name: 'Pau', startTime: '12:00', arrivalTime: '09:30' },
    ]
  )
})

test('ETT slots stored as external workers are included in closing personnel', () => {
  const rows = collectQuadrantLinePersonnel({
    startDate: '2026-11-25',
    externalWorkers: [
      {
        id: 'serveis-event-1',
        name: 'ETT',
        isExternal: true,
        externalType: 'ett',
        startTime: '10:00',
        endTime: '18:00',
        meetingPoint: 'Sala',
      },
      {
        id: 'serveis-event-2',
        name: 'ETT',
        isExternal: true,
        externalType: 'ett',
        startTime: '11:00',
        endTime: '19:00',
        meetingPoint: 'Sala',
      },
      {
        id: 'external-extra-1',
        name: 'Extra C.Extern - MEBOTA',
        isExternal: true,
        externalType: 'centerExternalExtra',
      },
    ],
  })

  assert.deepEqual(
    rows.map((row) => ({ id: row.id, name: row.name, startTime: row.startTime, endTime: row.endTime })),
    [
      { id: 'serveis-event-1', name: 'ETT', startTime: '10:00', endTime: '18:00' },
      { id: 'serveis-event-2', name: 'ETT', startTime: '11:00', endTime: '19:00' },
    ]
  )
})

test('real arrival time overrides the effective start but preserves the planned call time', () => {
  const [person] = collectQuadrantLinePersonnel({
    startDate: '2026-11-16',
    treballadors: [
      {
        name: 'Anna',
        startTime: '09:00',
        startTimeReal: '09:27',
        lateArrival: true,
      },
    ],
  })

  assert.equal(person.startTime, '09:27')
  assert.equal(person.plannedStartTime, '09:00')
  assert.equal(person.startTimeReal, '09:27')
  assert.equal(person.lateArrival, true)
})

test('legacy top-level responsible belongs to only the first service group', () => {
  const rows = collectQuadrantLinePersonnel({
    startDate: '2026-11-17',
    responsable: { id: 'resp-1', name: 'Digno Belliard' },
    groups: [
      {
        id: 'group-muntatge',
        serviceDate: '2026-11-16',
        startTime: '15:00',
        endTime: '19:00',
      },
      {
        id: 'group-event',
        serviceDate: '2026-11-17',
        startTime: '07:00',
        endTime: '15:00',
      },
    ],
  })

  assert.deepEqual(
    rows.map((row) => ({ name: row.name, groupId: row.groupId, startDate: row.startDate })),
    [{ name: 'Digno Belliard', groupId: 'group-muntatge', startDate: '2026-11-16' }]
  )
})

test('top-level driver is linked only to the service shift matching their schedule', () => {
  const rows = collectQuadrantLinePersonnel({
    startDate: '2026-11-17',
    conductors: [
      {
        id: 'driver-1',
        name: 'Marc',
        startDate: '2026-11-17',
        startTime: '18:00',
        endTime: '23:00',
      },
    ],
    groups: [
      {
        id: 'shift-lunch',
        serviceDate: '2026-11-17',
        startTime: '08:00',
        endTime: '16:00',
      },
      {
        id: 'shift-dinner',
        serviceDate: '2026-11-17',
        startTime: '18:00',
        endTime: '23:00',
      },
    ],
  })

  assert.deepEqual(
    rows.map((row) => ({ name: row.name, role: row.role, groupId: row.groupId })),
    [{ name: 'Marc', role: 'conductor', groupId: 'shift-dinner' }]
  )
})

test('manual responsible is preserved when the same person also has the driver line', () => {
  const rows = collectQuadrantLinePersonnel({
    startDate: '2026-11-25',
    startTime: '12:00',
    endTime: '23:59',
    manualResponsibleId: 'toni-1',
    manualResponsibleName: 'Toni Perez',
    groups: [
      {
        id: 'group-1',
        wantsResponsible: true,
        roleLines: [
          {
            role: 'conductor',
            personId: 'toni-1',
            personName: 'Toni Perez',
          },
        ],
      },
    ],
  })

  assert.deepEqual(
    rows.map((row) => ({ name: row.name, role: row.role, groupId: row.groupId })),
    [
      { name: 'Toni Perez', role: 'conductor', groupId: 'group-1' },
      { name: 'Toni Perez', role: 'responsable', groupId: 'group-1' },
    ]
  )
})

test('logistics manual worker lines keep their own schedule when saved', () => {
  const [worker] = attachManualWorkerLineSchedules(
    [{ name: 'Anna' }],
    [
      {
        name: 'Anna',
        serviceDate: '2026-11-10',
        startTime: '10:30',
        endTime: '17:45',
        meetingPoint: 'Magatzem',
      },
    ],
    { startTime: '08:00', endTime: '22:00', meetingPoint: 'Capcalera' }
  )

  assert.equal(worker.startTime, '10:30')
  assert.equal(worker.endTime, '17:45')
  assert.equal(worker.meetingPoint, 'Magatzem')
})
