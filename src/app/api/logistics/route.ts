import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { subDays, isMonday } from 'date-fns'
import { firestoreAdmin as db } from '@/lib/firebaseAdmin'
import { listWarehousePrepTasksForUser } from '@/lib/logistics/warehousePrepTasks.server'
import { normalizePreparationWarehouseMap } from '@/lib/logistics/preparationMagatzem'
import { isPreparationPlanningDateInRange } from '@/lib/logistics/preparationRange'
import { normalizeRole } from '@/lib/roles'
import { buildPreparationDayId, listEventDays } from '@/lib/logistics/preparationDays'
import { computeQuadrantsGet } from '@/lib/api/quadrantsGetRange'
import { listQuadrantEventsInRange } from '@/lib/quadrantEvents'
import {
  buildQuadrantsPageEvents,
  type QuadrantDraft,
} from '@/app/menu/quadrants/hooks/useQuadrantsPageData'
import { groupQuadrantsByDayAndEvent } from '@/lib/quadrantsGrouping'
import type { QuadrantEvent } from '@/types/QuadrantEvent'
import { isExpeditionsMonitorUser } from '@/lib/logistics/expeditionsMonitorAccess'

export const runtime = 'nodejs'

const ALLOWED_ROLES = new Set([
  'admin',
  'direccio',
  'cap',
  'supervisor_logistica',
  'treballador',
])

type RawEvent = {
  code?: string
  Code?: string
  C_digo?: string
  codi?: string
  Codi?: string
  NomEvent?: string
  PreparacioNomEvent?: string
  PreparacioObservacions?: string
  eventName?: string
  Ubicacio?: string
  finca?: string
  NumPax?: number
  numPax?: number
  Pax?: number
  DataInici?: unknown
  DataFi?: unknown
  HoraInici?: string
  HoraFi?: string
  PreparacioData?: string
  PreparacioHora?: string
  PreparacioFeta?: boolean
  PreparacioFetaPerUserId?: string
  PreparacioFetaPerNom?: string
  PreparacioFetaAt?: string
  PreparacioMagatzems?: Record<string, { userId?: string; userName?: string; at?: string }>
  PreparacioConfirmada?: boolean
  PreparacioConfirmadaAt?: string
  PreparacioConfirmadaPerUserId?: string
  PreparacioConfirmadaPerNom?: string
  planningMode?: string
  ParentEventId?: string
  ParentEventCode?: string
  ParentEventName?: string
  ParentEventDate?: string
  ParentEventTime?: string
  ServiceName?: string
  ServiceDate?: string
  ServiceTime?: string
  Servei?: string
  sourceCollection?: string
}

type LogisticsEvent = {
  id: string
  sourceCollection: 'stage_verd' | 'logistics_preparation_services'
  planningMode: 'event' | 'service' | 'day'
  generatedDay?: boolean
  EventCode: string
  NomEvent: string
  PreparacioNomEvent: string
  PreparacioObservacions: string
  Ubicacio: string
  NumPax: number
  DataInici: string
  DataVisual: string
  HoraInici: string
  DataFi: string
  HoraFi: string
  EventDate: string
  EventTime: string
  ServiceName: string
  ServiceDate: string
  ServiceTime: string
  ParentEventId: string
  PreparacioData: string
  PreparacioHora: string
  PreparacioFeta: boolean
  PreparacioFetaPerUserId: string
  PreparacioFetaPerNom: string
  PreparacioFetaAt: string
  PreparacioMagatzems: ReturnType<typeof normalizePreparationWarehouseMap>
  PreparacioConfirmada: boolean
  PreparacioConfirmadaAt: string
  PreparacioConfirmadaPerUserId: string
  PreparacioConfirmadaPerNom: string
}

const isIsoDate = (value?: string | null) =>
  /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? '').trim())

const dateToIso = (value: Date) => value.toISOString().slice(0, 10)

const parseDateOnly = (value: string) => {
  const parsed = new Date(`${value}T12:00:00`)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

const formatEventName = (value?: string | null) => {
  const raw = String(value || '').trim()
  if (!raw) return ''
  return raw.split('/')[0].trim()
}

const firstEventCode = (event: RawEvent) => {
  const candidates = [event.code, event.Code, event.C_digo, event.codi, event.Codi]
  for (const candidate of candidates) {
    const value = String(candidate ?? '').trim()
    if (value) return value
  }
  return ''
}

const normalizeDataInici = (value: unknown) => {
  if (!value) return ''

  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return ''
    if (isIsoDate(trimmed)) return trimmed
    const parsed = new Date(trimmed.replace(' ', 'T'))
    return Number.isNaN(parsed.getTime()) ? '' : dateToIso(parsed)
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : dateToIso(value)
  }

  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    const parsed = (value as { toDate: () => Date }).toDate()
    return Number.isNaN(parsed.getTime()) ? '' : dateToIso(parsed)
  }

  return ''
}

async function authContext(req: NextRequest) {
  const token = await getToken({ req })
  if (!token) {
    return { error: NextResponse.json({ ok: false, error: 'No autenticat' }, { status: 401 }) }
  }

  const role = normalizeRole(String((token as { role?: string }).role || 'treballador'))
  if (!ALLOWED_ROLES.has(role) && !isExpeditionsMonitorUser(String(token.sub || ''))) {
    return { error: NextResponse.json({ ok: false, error: 'Sense permisos' }, { status: 403 }) }
  }

  const userId = String(token.sub || '').trim()
  if (!userId) {
    return { error: NextResponse.json({ ok: false, error: 'Usuari no vàlid' }, { status: 401 }) }
  }

  return { role, userId, isMonitor: isExpeditionsMonitorUser(userId) }
}

async function queryByStringRange(start: string, end: string) {
  return db
    .collection('stage_verd')
    .where('DataInici', '>=', start)
    .where('DataInici', '<=', end)
    .get()
}

async function queryByDateRange(start: string, end: string) {
  const startDate = new Date(`${start}T00:00:00.000Z`)
  const endDate = new Date(`${end}T23:59:59.999Z`)

  return db
    .collection('stage_verd')
    .where('DataInici', '>=', startDate)
    .where('DataInici', '<=', endDate)
    .get()
}

async function queryByStringEndAfter(start: string) {
  return db.collection('stage_verd').where('DataFi', '>=', start).limit(2000).get()
}

async function queryByDateEndAfter(start: string) {
  const startDate = new Date(`${start}T00:00:00.000Z`)
  return db.collection('stage_verd').where('DataFi', '>=', startDate).limit(2000).get()
}

async function queryByPreparationRange(start: string, end: string) {
  return db
    .collection('stage_verd')
    .where('PreparacioData', '>=', start)
    .where('PreparacioData', '<=', end)
    .get()
}

async function queryServiceRowsByStringRange(start: string, end: string) {
  return db
    .collection('logistics_preparation_services')
    .where('DataInici', '>=', start)
    .where('DataInici', '<=', end)
    .get()
}

async function queryServiceRowsByPreparationRange(start: string, end: string) {
  return db
    .collection('logistics_preparation_services')
    .where('PreparacioData', '>=', start)
    .where('PreparacioData', '<=', end)
    .get()
}

async function loadStageVerdRange(start: string, end: string) {
  const docs = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>()
  const [stringSnap, dateSnap, stringEndSnap, dateEndSnap, preparationSnap] = await Promise.allSettled([
    queryByStringRange(start, end),
    queryByDateRange(start, end),
    queryByStringEndAfter(start),
    queryByDateEndAfter(start),
    queryByPreparationRange(start, end),
  ])

  if (stringSnap.status === 'fulfilled') {
    stringSnap.value.forEach((doc) => docs.set(doc.id, doc))
  }

  if (dateSnap.status === 'fulfilled') {
    dateSnap.value.forEach((doc) => docs.set(doc.id, doc))
  }

  if (stringEndSnap.status === 'fulfilled') {
    stringEndSnap.value.forEach((doc) => {
      const eventStart = normalizeDataInici((doc.data() as RawEvent).DataInici)
      if (eventStart && eventStart <= end) docs.set(doc.id, doc)
    })
  }

  if (dateEndSnap.status === 'fulfilled') {
    dateEndSnap.value.forEach((doc) => {
      const eventStart = normalizeDataInici((doc.data() as RawEvent).DataInici)
      if (eventStart && eventStart <= end) docs.set(doc.id, doc)
    })
  }

  if (preparationSnap.status === 'fulfilled') {
    preparationSnap.value.forEach((doc) => docs.set(doc.id, doc))
  }

  const attempts = [stringSnap, dateSnap, stringEndSnap, dateEndSnap, preparationSnap]
  if (attempts.every((result) => result.status === 'rejected')) {
    throw new Error('No s\'ha pogut consultar cap índex de dates de stage_verd.')
  }

  return Array.from(docs.values())
}

async function loadServiceRange(start: string, end: string) {
  const docs = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>()
  const [stringSnap, preparationSnap] = await Promise.allSettled([
    queryServiceRowsByStringRange(start, end),
    queryServiceRowsByPreparationRange(start, end),
  ])

  if (stringSnap.status === 'fulfilled') {
    stringSnap.value.forEach((doc) => docs.set(doc.id, doc))
  }

  if (preparationSnap.status === 'fulfilled') {
    preparationSnap.value.forEach((doc) => docs.set(doc.id, doc))
  }

  const attempts = [stringSnap, preparationSnap]
  if (attempts.every((result) => result.status === 'rejected')) {
    throw new Error('No s\'ha pogut consultar cap índex de dates dels serveis de preparació.')
  }

  return Array.from(docs.values())
}

export async function GET(req: NextRequest) {
  try {
    const auth = await authContext(req)
    if ('error' in auth) return auth.error

    const { searchParams } = new URL(req.url)
    const start = searchParams.get('start')
    const end = searchParams.get('end')
    if (!isIsoDate(start) || !isIsoDate(end)) {
      return NextResponse.json(
        { ok: false, error: 'Cal indicar start i end en format YYYY-MM-DD' },
        { status: 400 }
      )
    }

    const startStr = String(start)
    const endStr = String(end)
    const [stageDocs, serviceDocs, calendarEvents, logisticsResult] = await Promise.all([
      loadStageVerdRange(startStr, endStr),
      loadServiceRange(startStr, endStr),
      listQuadrantEventsInRange(startStr, endStr),
      computeQuadrantsGet(startStr, endStr, 'logistica'),
    ])
    const events: LogisticsEvent[] = []
    const codesWithServices = new Set<string>()
    const persistedDays = new Set<string>()
    const stageById = new Map(stageDocs.map((doc) => [doc.id, doc.data() as RawEvent]))

    serviceDocs.forEach((doc) => {
      const row = doc.data() as RawEvent
      const eventCode = firstEventCode(row) || String(row.ParentEventCode ?? '').trim()
      if (String(row.planningMode || '').trim() === 'day') {
        const parentId = String(row.ParentEventId ?? '').trim()
        const day = normalizeDataInici(row.ServiceDate ?? row.DataInici)
        if (parentId && day) persistedDays.add(`${parentId}|${day}`)
      } else if (eventCode) {
        codesWithServices.add(eventCode)
      }
    })

    serviceDocs.forEach((doc) => {
      const row = doc.data() as RawEvent
      const eventCode = firstEventCode(row) || String(row.ParentEventCode ?? '').trim()
      if (!eventCode) return

      const dataIniciIso = normalizeDataInici(row.ServiceDate ?? row.DataInici)
      if (
        !isPreparationPlanningDateInRange(
          row.PreparacioData,
          dataIniciIso,
          startStr,
          endStr
        )
      ) {
        return
      }

      const dataInici = parseDateOnly(dataIniciIso)
      if (!dataInici) return

      const parent = stageById.get(String(row.ParentEventId ?? '').trim())
      const isDayPlanning = String(row.planningMode || '').trim() === 'day'
      const horaServei =
        String(row.ServiceTime ?? row.HoraInici ?? '').trim() ||
        (isDayPlanning ? String(parent?.HoraInici ?? '').trim() : '')
      events.push({
        id: doc.id,
        sourceCollection: 'logistics_preparation_services',
        planningMode: isDayPlanning ? 'day' : 'service',
        EventCode: eventCode,
        NomEvent: formatEventName(row.ParentEventName ?? row.NomEvent ?? row.eventName ?? ''),
        PreparacioNomEvent: String(row.PreparacioNomEvent ?? '').trim(),
        PreparacioObservacions: String(row.PreparacioObservacions ?? '').trim(),
        Ubicacio: String(row.Ubicacio ?? row.finca ?? '').trim(),
        NumPax: Number(row.NumPax ?? row.numPax ?? row.Pax ?? 0) || 0,
        DataInici: dataIniciIso,
        DataVisual: dataIniciIso,
        HoraInici: horaServei,
        DataFi: normalizeDataInici(parent?.DataFi ?? parent?.DataInici ?? row.DataFi ?? row.DataInici),
        HoraFi: String(parent?.HoraFi ?? parent?.HoraInici ?? row.HoraFi ?? horaServei).trim(),
        EventDate: normalizeDataInici(row.ParentEventDate ?? (isDayPlanning ? dataIniciIso : '')),
        EventTime:
          String(row.ParentEventTime ?? '').trim() ||
          (isDayPlanning ? String(parent?.HoraInici ?? '').trim() : ''),
        ServiceName: String(row.ServiceName ?? row.Servei ?? '').trim(),
        ServiceDate: dataIniciIso,
        ServiceTime: horaServei,
        ParentEventId: String(row.ParentEventId ?? '').trim(),
        PreparacioData: row.PreparacioData ?? '',
        PreparacioHora: row.PreparacioHora ?? '',
        PreparacioFeta: Boolean(row.PreparacioFeta),
        PreparacioFetaPerUserId: String(row.PreparacioFetaPerUserId ?? '').trim(),
        PreparacioFetaPerNom: String(row.PreparacioFetaPerNom ?? '').trim(),
        PreparacioFetaAt: String(row.PreparacioFetaAt ?? '').trim(),
        PreparacioMagatzems: normalizePreparationWarehouseMap(row.PreparacioMagatzems),
        PreparacioConfirmada: Boolean(row.PreparacioConfirmada),
        PreparacioConfirmadaAt: String(row.PreparacioConfirmadaAt ?? '').trim(),
        PreparacioConfirmadaPerUserId: String(row.PreparacioConfirmadaPerUserId ?? '').trim(),
        PreparacioConfirmadaPerNom: String(row.PreparacioConfirmadaPerNom ?? '').trim(),
      })
    })

    stageDocs.forEach((doc) => {
      const ev = doc.data() as RawEvent
      const eventCode = firstEventCode(ev)
      if (!eventCode) return
      if (codesWithServices.has(eventCode)) return

      const dataIniciIso = normalizeDataInici(ev.DataInici)
      if (!dataIniciIso) return

      const dataFiIso = normalizeDataInici(ev.DataFi ?? ev.DataInici) || dataIniciIso
      const eventDays = listEventDays(dataIniciIso, dataFiIso)
      if (eventDays.length > 1) {
        eventDays.forEach((day) => {
          if (persistedDays.has(`${doc.id}|${day}`)) return
          if (!isPreparationPlanningDateInRange('', day, startStr, endStr)) return

          const horaInici = String(ev.HoraInici || '')
          events.push({
            id: buildPreparationDayId(doc.id, day),
            sourceCollection: 'logistics_preparation_services',
            planningMode: 'day',
            generatedDay: true,
            EventCode: eventCode,
            NomEvent: formatEventName(ev.NomEvent ?? ev.eventName ?? ''),
            PreparacioNomEvent: String(ev.PreparacioNomEvent ?? '').trim(),
            PreparacioObservacions: '',
            Ubicacio: ev.Ubicacio ?? ev.finca ?? '',
            NumPax: Number(ev.NumPax ?? ev.numPax ?? ev.Pax ?? 0) || 0,
            DataInici: day,
            DataVisual: day,
            HoraInici: horaInici,
            DataFi: dataFiIso,
            HoraFi: String(ev.HoraFi || ev.HoraInici || '').trim(),
            EventDate: day,
            EventTime: horaInici,
            ServiceName: `Dia ${eventDays.indexOf(day) + 1} de ${eventDays.length}`,
            ServiceDate: day,
            ServiceTime: horaInici,
            ParentEventId: doc.id,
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
        return
      }

      if (!isPreparationPlanningDateInRange(ev.PreparacioData, dataIniciIso, startStr, endStr)) return

      const dataInici = parseDateOnly(dataIniciIso)
      if (!dataInici) return

      const horaInici = String(ev.HoraInici || '')
      let dataVisual = dataInici
      if (isMonday(dataInici) && horaInici && horaInici < '10:00') {
        dataVisual = subDays(dataInici, 7)
      }

      events.push({
        id: doc.id,
        sourceCollection: 'stage_verd',
        planningMode: 'event',
        EventCode: eventCode,
        NomEvent: formatEventName(ev.NomEvent ?? ev.eventName ?? ''),
        PreparacioNomEvent: String(ev.PreparacioNomEvent ?? '').trim(),
        PreparacioObservacions: String(ev.PreparacioObservacions ?? '').trim(),
        Ubicacio: ev.Ubicacio ?? ev.finca ?? '',
        NumPax: Number(ev.NumPax ?? ev.numPax ?? ev.Pax ?? 0) || 0,
        DataInici: dataIniciIso,
        DataVisual: dateToIso(dataVisual),
        HoraInici: horaInici,
        DataFi: dataFiIso,
        HoraFi: String(ev.HoraFi || ev.HoraInici || '').trim(),
        EventDate: dataIniciIso,
        EventTime: horaInici,
        ServiceName: String(ev.ServiceName ?? ev.Servei ?? '').trim(),
        ServiceDate: '',
        ServiceTime: '',
        ParentEventId: doc.id,
        PreparacioData: ev.PreparacioData ?? '',
        PreparacioHora: ev.PreparacioHora ?? '',
        PreparacioFeta: Boolean(ev.PreparacioFeta),
        PreparacioFetaPerUserId: String(ev.PreparacioFetaPerUserId ?? '').trim(),
        PreparacioFetaPerNom: String(ev.PreparacioFetaPerNom ?? '').trim(),
        PreparacioFetaAt: String(ev.PreparacioFetaAt ?? '').trim(),
        PreparacioMagatzems: normalizePreparationWarehouseMap(ev.PreparacioMagatzems),
        PreparacioConfirmada: Boolean(ev.PreparacioConfirmada),
        PreparacioConfirmadaAt: String(ev.PreparacioConfirmadaAt ?? '').trim(),
        PreparacioConfirmadaPerUserId: String(ev.PreparacioConfirmadaPerUserId ?? '').trim(),
        PreparacioConfirmadaPerNom: String(ev.PreparacioConfirmadaPerNom ?? '').trim(),
      })
    })

    // La preparació ha de contenir, com a mínim, les mateixes targetes que
    // Quadrants > Logística. Les files ja carregades conserven les dades de
    // preparació i els serveis importats; només afegim les targetes absents.
    const logisticsCards = groupQuadrantsByDayAndEvent(
      buildQuadrantsPageEvents({
        events: calendarEvents as unknown as QuadrantEvent[],
        quadrants: logisticsResult.quadrants as QuadrantDraft[],
        filters: { start: startStr, end: endStr },
      })
    )
    const representedCards = new Set(
      events.map((event) =>
        `${String(event.EventCode || '').trim()}::${String(
          event.ServiceDate || event.EventDate || event.DataInici || ''
        ).slice(0, 10)}`
      )
    )
    const stageDocByCode = new Map<string, {
      id: string
      data: RawEvent
    }>()
    stageDocs.forEach((doc) => {
      const data = doc.data() as RawEvent
      const code = firstEventCode(data)
      if (code && !stageDocByCode.has(code)) stageDocByCode.set(code, { id: doc.id, data })
    })
    const serviceDocByCard = new Map<string, RawEvent>()
    serviceDocs.forEach((doc) => {
      const data = doc.data() as RawEvent
      const code = firstEventCode(data) || String(data.ParentEventCode ?? '').trim()
      const day = normalizeDataInici(data.ServiceDate ?? data.DataInici)
      if (code && day) serviceDocByCard.set(`${code}::${day}`, data)
    })

    logisticsCards.forEach(({ day, events: cards }) => {
      cards.forEach((card) => {
        const eventCode = String(card.eventCode || '').trim()
        if (!eventCode) return
        const cardKey = `${eventCode}::${day}`
        if (representedCards.has(cardKey)) return

        const phase = card.phases.find((item) =>
          ['', 'event'].includes(
            String(item.phaseType || item.phaseLabel || '').trim().toLowerCase()
          )
        ) || card.phases[0]
        const parentById = stageById.get(card.eventId)
        const parentEntry = parentById
          ? { id: card.eventId, data: parentById }
          : stageDocByCode.get(eventCode)
        const parent = parentEntry?.data
        const parentId = parentEntry?.id || card.eventId
        const persistedService = serviceDocByCard.get(cardKey)
        const plannedPreparationDate = String(
          persistedService?.PreparacioData ?? parent?.PreparacioData ?? ''
        ).trim()
        if (
          plannedPreparationDate &&
          !isPreparationPlanningDateInRange(
            plannedPreparationDate,
            day,
            startStr,
            endStr
          )
        ) {
          return
        }
        const parentStart = normalizeDataInici(parent?.DataInici)
        const parentEnd = normalizeDataInici(parent?.DataFi ?? parent?.DataInici) || day
        const isDirectEventRow = Boolean(parentEntry && parentStart === day && parentEnd === day)
        const eventTime = String(
          phase?.displayStartTime || phase?.horaInici || parent?.HoraInici || ''
        ).slice(0, 5)
        const eventEndTime = String(
          phase?.displayEndTime || phase?.horaFi || parent?.HoraFi || eventTime
        ).slice(0, 5)

        events.push({
          id: isDirectEventRow
            ? parentId
            : buildPreparationDayId(parentId || eventCode, day),
          sourceCollection: isDirectEventRow
            ? 'stage_verd'
            : 'logistics_preparation_services',
          planningMode: isDirectEventRow ? 'event' : 'day',
          generatedDay: !isDirectEventRow,
          EventCode: eventCode,
          NomEvent: formatEventName(card.summary || parent?.NomEvent || ''),
          PreparacioNomEvent: isDirectEventRow
            ? String(parent?.PreparacioNomEvent ?? '').trim()
            : '',
          PreparacioObservacions: isDirectEventRow
            ? String(parent?.PreparacioObservacions ?? '').trim()
            : '',
          Ubicacio: String(card.location || parent?.Ubicacio || parent?.finca || '').trim(),
          NumPax: Number(card.numPax ?? parent?.NumPax ?? parent?.numPax ?? 0) || 0,
          DataInici: day,
          DataVisual: day,
          HoraInici: eventTime,
          DataFi: parentEnd,
          HoraFi: eventEndTime,
          EventDate: day,
          EventTime: eventTime,
          ServiceName: String(
            phase?.phaseLabel || phase?.phaseType || card.service || parent?.Servei || ''
          ).trim(),
          ServiceDate: isDirectEventRow ? '' : day,
          ServiceTime: isDirectEventRow ? '' : eventTime,
          ParentEventId: parentId,
          PreparacioData: isDirectEventRow ? String(parent?.PreparacioData ?? '') : '',
          PreparacioHora: isDirectEventRow ? String(parent?.PreparacioHora ?? '') : '',
          PreparacioFeta: isDirectEventRow ? Boolean(parent?.PreparacioFeta) : false,
          PreparacioFetaPerUserId: isDirectEventRow
            ? String(parent?.PreparacioFetaPerUserId ?? '').trim()
            : '',
          PreparacioFetaPerNom: isDirectEventRow
            ? String(parent?.PreparacioFetaPerNom ?? '').trim()
            : '',
          PreparacioFetaAt: isDirectEventRow
            ? String(parent?.PreparacioFetaAt ?? '').trim()
            : '',
          PreparacioMagatzems: isDirectEventRow
            ? normalizePreparationWarehouseMap(parent?.PreparacioMagatzems)
            : {},
          PreparacioConfirmada: isDirectEventRow
            ? Boolean(parent?.PreparacioConfirmada)
            : Boolean(persistedService?.PreparacioConfirmada),
          PreparacioConfirmadaAt: String(
            isDirectEventRow
              ? parent?.PreparacioConfirmadaAt ?? ''
              : persistedService?.PreparacioConfirmadaAt ?? ''
          ).trim(),
          PreparacioConfirmadaPerUserId: String(
            isDirectEventRow
              ? parent?.PreparacioConfirmadaPerUserId ?? ''
              : persistedService?.PreparacioConfirmadaPerUserId ?? ''
          ).trim(),
          PreparacioConfirmadaPerNom: String(
            isDirectEventRow
              ? parent?.PreparacioConfirmadaPerNom ?? ''
              : persistedService?.PreparacioConfirmadaPerNom ?? ''
          ).trim(),
        })
        representedCards.add(cardKey)
      })
    })

    events.sort((a, b) => {
      if (a.DataInici !== b.DataInici) return a.DataInici.localeCompare(b.DataInici)
      return (a.HoraInici || '').localeCompare(b.HoraInici || '')
    })

    const warehouseTasks = auth.isMonitor
      ? []
      : await listWarehousePrepTasksForUser({
          userId: auth.userId,
          role: auth.role,
          rangeStart: startStr,
          rangeEnd: endStr,
        })

    return NextResponse.json({
      ok: true,
      count: events.length,
      events,
      warehouseTasks,
    })
  } catch (err) {
    console.error('Error /api/logistics:', err)
    return NextResponse.json(
      { ok: false, error: String(err) },
      { status: 500 }
    )
  }
}
