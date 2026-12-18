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
    const catalog = fincaDocs.docs
      .map((doc) => {
        const data = doc.data()
        const name = String(data.nom || data.name || '').trim()
        return {
          id: doc.id,
          name,
          ln: String(data.ln || data.LN || '').trim(),
          isOwn: resolveSpaceKind(ownership, { fincaId: doc.id, location: name }) === 'Propi',
          active: data.active !== false && data.actiu !== false,
        }
      })
      .filter((finca) => finca.name && finca.active)
      .sort((a, b) => a.name.localeCompare(b.name, 'ca', { sensitivity: 'base' }))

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
        const key = finca.finca.trim().toLocaleLowerCase('ca')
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
      fincas: Array<{ id: string; name: string; ln: string; isOwn: boolean; status: AvailabilityStatus; eventCount: number }>
    }> = []
    for (let cursor = new Date(`${start}T12:00:00`); format(cursor, 'yyyy-MM-dd') <= end; cursor.setDate(cursor.getDate() + 1)) {
      const date = format(cursor, 'yyyy-MM-dd')
      days.push({
        date,
        weekday: cursor.getDay(),
        fincas: catalog.map((finca) => {
          const events = rowsByName.get(finca.name.toLocaleLowerCase('ca'))?.get(date) || []
          return {
            id: finca.id,
            name: finca.name,
            ln: finca.ln,
            isOwn: finca.isOwn,
            status: statusFor(events),
            eventCount: events.filter(isActiveSpaceReservation).length,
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
