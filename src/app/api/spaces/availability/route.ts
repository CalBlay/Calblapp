import { NextResponse } from 'next/server'
import { eachMonthOfInterval, format, isValid, parseISO } from 'date-fns'
import { firestore as db } from '@/services/db'
import { getSpacesByWeek } from '@/services/spaces/spaces'
import { requireAuth } from '@/lib/server/apiAuth'
import { requireSpacesView } from '@/lib/server/spacesApiAuth'
import { SPACES_RESERVES_PATH } from '@/lib/spacesPermissions'
import {
  indexSpaceOwnershipDocs,
  resolveSpaceKind,
} from '@/lib/costServeis/spaceOwnership'
import { isActiveSpaceReservation } from '@/lib/spacesReservationStatus'

const MAX_RANGE_DAYS = 366

const PHYSICAL_VENUE_GROUPS = [
  { name: 'Mirador de les Caves', codes: ['CCB00002', 'CCE00007', 'CCR00006'] },
  { name: 'Font de la Canya', codes: ['CCB00005', 'CCE00001', 'CCR00008'], aliases: ['Hotel Boutique Font de la Canya'] },
  { name: "La Masia d'Esplugues", codes: ['CCB00007', 'CCE00006', 'CCR00003'] },
  { name: 'SesOliveres', codes: ['CCB00008', 'CCE00008'] },
  { name: 'Josep Masachs', codes: ['CCB00004', 'CCE00009'] },
  { name: 'Juno House', codes: ['CCE00005', 'CCR00007'] },
  { name: 'Torre Can Parellada', codes: ['CCB00003', 'CCB0003', 'CCE00012'] },
  { name: 'Clos la Plana', codes: ['CCE00003', 'CCB00006'] },
  { name: 'Tarraco Arena', codes: ['CCE00002', 'CCF00002'] },
]

function locationKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ca')
}

type AvailabilityStatus = 'available' | 'quote' | 'provisional' | 'occupied'

function statusFor(events: Array<Record<string, unknown>>): AvailabilityStatus {
  const stages = events
    .filter(isActiveSpaceReservation)
    .map((event) => String(event.stage || '').toLowerCase())
  if (stages.some((stage) => stage === 'verd' || stage === 'lila')) return 'occupied'
  if (stages.includes('taronja')) return 'provisional'
  if (stages.includes('groc')) return 'quote'
  return 'available'
}

export async function GET(request: Request): Promise<Response> {
  try {
    const auth = await requireAuth()
    if (!auth.ok) return auth.res
    if (!(await requireSpacesView(auth, SPACES_RESERVES_PATH))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const params = new URL(request.url).searchParams
    const start = params.get('start') || ''
    const end = params.get('end') || ''
    const startDate = parseISO(start)
    const endDate = parseISO(end)
    const rangeDays = Math.floor((endDate.getTime() - startDate.getTime()) / 86400000) + 1
    if (!isValid(startDate) || !isValid(endDate) || rangeDays < 1 || rangeDays > MAX_RANGE_DAYS) {
      return NextResponse.json(
        { error: 'El període ha de ser vàlid i no pot superar els 366 dies.' },
        { status: 400 }
      )
    }

    const fincaDocs = await db.collection('finques').get()
    const ownership = indexSpaceOwnershipDocs(
      fincaDocs.docs.map((doc) => ({ id: doc.id, data: doc.data() }))
    )
    const entries = fincaDocs.docs
      .map((doc) => {
        const data = doc.data()
        const name = String(data.nom || data.name || '').trim()
        return {
          id: doc.id,
          code: String(data.code || data.codi || doc.id).trim().toUpperCase(),
          name,
          ln: String(data.ln || data.LN || '').trim(),
          isOwn: resolveSpaceKind(ownership, { fincaId: doc.id, location: name }) === 'Propi',
          active: data.active !== false && data.actiu !== false,
        }
      })
      .filter((finca) => finca.name)

    const groupedCodes = new Set(PHYSICAL_VENUE_GROUPS.flatMap((group) => group.codes))
    const catalog = entries
      .filter((finca) => finca.active && !groupedCodes.has(finca.code))
      .map(({ id, name, ln, isOwn }) => ({
        id, name, isOwn, lines: ln ? [ln] : [], names: [name],
      }))
    for (const group of PHYSICAL_VENUE_GROUPS) {
      const members = entries.filter((finca) => group.codes.includes(finca.code))
      const activeMembers = members.filter((finca) => finca.active)
      if (!activeMembers.length) continue
      catalog.push({
        id: `physical:${group.codes[0]}`,
        name: group.name,
        isOwn: activeMembers.some((finca) => finca.isOwn),
        lines: [...new Set(activeMembers.map((finca) => finca.ln).filter(Boolean))],
        names: [group.name, ...(group.aliases ?? []), ...members.map((finca) => finca.name)],
      })
    }
    catalog.sort((a, b) => a.name.localeCompare(b.name, 'ca', { sensitivity: 'base' }))

    const rowsByName = new Map<string, Map<string, Array<Record<string, unknown>>>>()
    for (const month of eachMonthOfInterval({ start: startDate, end: endDate })) {
      const { data } = await getSpacesByWeek(
        month.getMonth(),
        month.getFullYear(),
        '',
        '',
        format(month, 'yyyy-MM-dd'),
        'all',
        '',
        false,
        'month'
      )
      for (const finca of data) {
        const key = locationKey(finca.finca)
        if (!rowsByName.has(key)) rowsByName.set(key, new Map())
        const days = rowsByName.get(key)!
        for (const day of finca.dies) {
          if (day.date < start || day.date > end) continue
          days.set(day.date, day.events as unknown as Array<Record<string, unknown>>)
        }
      }
    }

    const days: Array<{
      date: string
      weekday: number
      fincas: Array<{ id: string; status: AvailabilityStatus; eventCount: number }>
    }> = []
    for (let cursor = new Date(`${start}T12:00:00`); format(cursor, 'yyyy-MM-dd') <= end; cursor.setDate(cursor.getDate() + 1)) {
      const date = format(cursor, 'yyyy-MM-dd')
      days.push({
        date,
        weekday: cursor.getDay(),
        fincas: catalog.map((finca) => {
          const events = Array.from(new Set(finca.names.map(locationKey))).flatMap(
            (key) => rowsByName.get(key)?.get(date) || []
          )
          const activeEvents = events.filter(isActiveSpaceReservation)
          return {
            id: finca.id,
            status: statusFor(events),
            eventCount: new Set(activeEvents.map((event) => `${event.stage}:${event.id}`)).size,
          }
        }),
      })
    }

    return NextResponse.json({ fincas: catalog, days })
  } catch (error) {
    console.error('[API-SPACES-AVAILABILITY]', error)
    return NextResponse.json({ error: 'No s’ha pogut calcular la disponibilitat.' }, { status: 500 })
  }
}
