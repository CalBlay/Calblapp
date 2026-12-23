'use client'

import { useEffect, useState } from 'react'
import {
  calendarStagePresentation,
  matchesCalendarStageFilter,
  normalizeCalendarStageCollection,
} from '@/lib/calendar/calendarStage'

export interface Deal {
  id: string
  NomEvent: string
  Comercial: string
  ComercialIntern?: string
  Responsable?: string
  LN?: string
  Servei?: string
  StageGroup: string
  collection?: 'stage_verd' | 'stage_taronja' | 'stage_groc'
  DataInici?: string
  DataFi?: string
  Ubicacio?: string
  Color: string
  StageDot?: string
  HoraInici?: string
  HoraFi?: string
  origen?: 'zoho' | 'manual' | 'firestore'
  NumPax?: number | string | null
  PreuMenu?: number | string | null
  ObservacionsZoho?: string
  code?: string
  codeConfirmed?: boolean
  codeMatchScore?: number | null
  codeStatus?: 'confirmed' | 'review' | 'missing'
  cancelled?: boolean
  cancelledAt?: string
  cancelledByName?: string
  cancellationReason?: string
  cancellationNoticeSentAt?: string
  sourceEventId?: string
  isOptionalReservationDate?: boolean
  sourceEventIds?: string[]
  sourceEvents?: Array<{ id: string; name: string; code: string }>
  groupedMenuTasting?: boolean
  serviceBreakdown?: Array<{
    service: string
    pax: number | null
  }>
  calendarOccurrenceType?: 'menu_tasting_1' | 'menu_tasting_2' | 'menu_tasting_full' | 'menu_tasting_company'
  menuTastingStatus?: 'confirmed'
  sourceTastings?: Array<{
    id: string
    occurrenceType: 'menu_tasting_1' | 'menu_tasting_2' | 'menu_tasting_full' | 'menu_tasting_company'
    collection: 'stage_verd' | 'stage_taronja' | 'stage_groc'
  }>
  files?: {
    key: string
    url: string
    name?: string
    source?: string
    docId?: string
    field?: string
  }[]
}

export function useCalendarData(filters?: {
  ln?: string | string[]
  stage?: string | string[]
  commercial?: string | string[]
  location?: string | string[]
  start?: string
  end?: string
}) {
  const [deals, setDeals] = useState<Deal[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const normalize = (v = '') =>
    v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()

  const isAll = (v?: string) => {
    const n = normalize(v || '')
    if (!n) return true
    if (n === 'all') return true
    if (n.startsWith('tots') || n.startsWith('totes')) return true
    return false
  }

  const toArrayFilter = (value?: string | string[]) => {
    if (Array.isArray(value)) {
      return value.filter(
        (v) => typeof v === 'string' && v.trim() && !isAll(v)
      )
    }
    const single = String(value || '').trim()
    if (!single) return []
    if (isAll(single)) return []
    return [single]
  }

  const load = async () => {
    setLoading(true)
    try {
      const start = filters?.start
      const end = filters?.end

      const res = await fetch(
        `/api/events/calendar?start=${start}&end=${end}`,
        { cache: 'no-store' }
      )

      if (!res.ok) throw new Error(`Error ${res.status}`)
      const json = await res.json()

      if (!Array.isArray(json?.events)) {
        setDeals([])
        return
      }

      let data: Deal[] = json.events.map((raw: unknown) => {
        const ev = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
        const fileEntries = Object.entries(ev)
          .filter(
            ([k, v]) =>
              /^(file|zohofile)\d+$/.test(k.toLowerCase()) &&
              typeof v === 'string' &&
              v
          )
          .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
          .map(([key, url]) => ({
            key,
            url: url as string,
            name:
              typeof ev[`${key}Name`] === 'string'
                ? (ev[`${key}Name`] as string)
                : undefined,
            source:
              typeof ev[`${key}Source`] === 'string'
                ? (ev[`${key}Source`] as string)
                : undefined,
          }))
        const structuredFiles = Array.isArray(ev.files)
          ? ev.files.filter(
              (file): file is {
                key: string
                url: string
                name?: string
                source?: string
                docId?: string
                field?: string
              } =>
                Boolean(
                  file &&
                    typeof file === 'object' &&
                    typeof (file as { key?: unknown }).key === 'string' &&
                    typeof (file as { url?: unknown }).url === 'string'
                )
            )
          : []
        const calendarFiles = Array.from(
          new Map(
            [...fileEntries, ...structuredFiles].map((file) => [file.key, file] as const)
          ).values()
        )

        const codeValue = String(ev.code ?? '').trim()
        const codeMatchScore =
          typeof ev.codeMatchScore === 'number' ? ev.codeMatchScore : null
        const codeConfirmed =
          typeof ev.codeConfirmed === 'boolean' ? ev.codeConfirmed : undefined
        let codeStatus: Deal['codeStatus'] = 'missing'
        if (codeValue) {
          if (codeConfirmed === true) {
            codeStatus = 'confirmed'
          } else if (codeConfirmed === false || codeMatchScore === 2) {
            codeStatus = 'review'
          } else {
            codeStatus = 'confirmed'
          }
        }

        const horaRaw =
          (ev.HoraInici ??
            ev.horaInici ??
            '') as string
        const horaInici =
          typeof horaRaw === 'string' ? horaRaw.trim().slice(0, 5) : ''

        const horaFiRaw = (ev.HoraFi ?? ev.horaFi ?? '') as string
        const horaFi =
          typeof horaFiRaw === 'string' ? horaFiRaw.trim().slice(0, 5) : ''

        const startStr = typeof ev.start === 'string' ? ev.start : ''
        const endStr = typeof ev.end === 'string' ? ev.end : ''
        const collection = normalizeCalendarStageCollection(String(ev.collection ?? ''))
        const stagePresentation = calendarStagePresentation(collection || undefined)
        const calendarOccurrenceType =
          ev.calendarOccurrenceType === 'menu_tasting_1' ||
          ev.calendarOccurrenceType === 'menu_tasting_2' ||
          ev.calendarOccurrenceType === 'menu_tasting_full' ||
          ev.calendarOccurrenceType === 'menu_tasting_company'
            ? ev.calendarOccurrenceType
            : undefined
        const menuTastingStatus =
          calendarOccurrenceType && ev.menuTastingStatus === 'confirmed'
            ? 'confirmed' as const
            : undefined

        return {
          id: String(ev.id ?? ''),
          NomEvent: String(ev.summary ?? '(Sense titol)'),
          Comercial: String(ev.Comercial ?? ev.comercial ?? ''),
          ComercialIntern: String(
            ev.ComercialIntern ?? ev.comercialIntern ?? ev.Comercial_Interna ?? ''
          ),
          Responsable: String(ev.Responsable ?? ev.responsable ?? ''),
          LN: String(ev.LN ?? ev.lnLabel ?? 'Altres'),
          Servei: String(ev.Servei ?? ev.servei ?? ''),
          StageGroup:
            menuTastingStatus === 'confirmed'
              ? 'Confirmat'
              : String(ev.StageGroup ?? ev.stageGroup ?? stagePresentation?.label ?? ''),
          collection: collection || undefined,

          DataInici: startStr.slice(0, 10),
          DataFi: endStr.slice(0, 10),
          Ubicacio: String(
            ev.Ubicacio ?? ev.ubicacio ?? ev.location ?? ev.Location ?? ''
          ),
          Color: String(ev.Color ?? stagePresentation?.colorClass ?? ''),
          StageDot: String(
            menuTastingStatus === 'confirmed'
              ? calendarStagePresentation('stage_verd')?.dotClass ?? ''
              : ev.StageDot ?? stagePresentation?.dotClass ?? ''
          ),
          HoraInici: horaInici,
          HoraFi: horaFi || undefined,

          // FIX: Pax robust
          NumPax:
            ev.NumPax ??
            ev.numPax ??
            ev.pax ??
            ev.PAX ??
            null,
          PreuMenu:
            (ev.PreuMenu ?? ev.preuMenu ?? null) as number | string | null,

          // FIX: Observacions Zoho
          ObservacionsZoho:
            ev.ObservacionsZoho ??
            ev.observacionsZoho ??
            ev.Observacions ??
            ev.observacions ??
            '',

          code: codeValue,
          codeConfirmed,
          codeMatchScore,
          codeStatus,
          cancelled: menuTastingStatus === 'confirmed' ? false : ev.cancelled === true,
          cancelledAt: typeof ev.cancelledAt === 'string' ? ev.cancelledAt : undefined,
          cancelledByName:
            typeof ev.cancelledByName === 'string' ? ev.cancelledByName : undefined,
          cancellationReason:
            typeof ev.cancellationReason === 'string' ? ev.cancellationReason : undefined,
          cancellationNoticeSentAt:
            typeof ev.cancellationNoticeSentAt === 'string'
              ? ev.cancellationNoticeSentAt
              : undefined,
          sourceEventId:
            typeof ev.sourceEventId === 'string' ? ev.sourceEventId : undefined,
          isOptionalReservationDate: ev.isOptionalReservationDate === true,
          sourceEventIds: Array.isArray(ev.sourceEventIds)
            ? ev.sourceEventIds.map(String).filter(Boolean)
            : undefined,
          sourceEvents: Array.isArray(ev.sourceEvents)
            ? ev.sourceEvents
                .filter((item) => item && typeof item === 'object')
                .map((item) => {
                  const source = item as Record<string, unknown>
                  return {
                    id: String(source.id || ''),
                    name: String(source.name || ''),
                    code: String(source.code || ''),
                  }
                })
                .filter((item) => item.id)
            : undefined,
          sourceTastings: Array.isArray(ev.sourceTastings)
            ? ev.sourceTastings
                .filter((item) => item && typeof item === 'object')
                .map((item) => {
                  const source = item as Record<string, unknown>
                  const occurrenceType = source.occurrenceType
                  return {
                    id: String(source.id || ''),
                    occurrenceType:
                      occurrenceType === 'menu_tasting_2' ||
                      occurrenceType === 'menu_tasting_full' ||
                      occurrenceType === 'menu_tasting_company'
                        ? occurrenceType
                        : 'menu_tasting_1' as const,
                    collection:
                      source.collection === 'stage_taronja' || source.collection === 'stage_groc'
                        ? source.collection
                        : 'stage_verd' as const,
                  }
                })
                .filter((item) => item.id)
            : undefined,
          groupedMenuTasting: ev.groupedMenuTasting === true,
          serviceBreakdown: Array.isArray(ev.serviceBreakdown)
            ? ev.serviceBreakdown
                .filter((item) => item && typeof item === 'object')
                .map((item) => {
                  const row = item as Record<string, unknown>
                  const numericPax = Number(row.pax)
                  return {
                    service: String(row.service || '').trim(),
                    pax:
                      row.pax !== null && row.pax !== undefined && Number.isFinite(numericPax)
                        ? numericPax
                        : null,
                  }
                })
                .filter((item) => item.service)
            : undefined,
          calendarOccurrenceType,
          menuTastingStatus,
          origen: (ev.origen === 'manual' || ev.origen === 'firestore' || ev.origen === 'zoho'
            ? ev.origen
            : 'zoho') as Deal['origen'],
          files: calendarFiles,
        }
      })

      /* ---------- LN ---------- */
      const lnValues = toArrayFilter(filters?.ln)
      if (lnValues.length) {
        const lnSet = new Set(lnValues.map(normalize))
        data = data.filter((d) => lnSet.has(normalize(d.LN || '')))
      }

      /* ---------- STAGE ---------- */
      const stageValues = toArrayFilter(filters?.stage)
      if (stageValues.length) {
        data = data.filter((deal) =>
          stageValues.some((stage) => matchesCalendarStageFilter(deal, stage))
        )
      }

      /* ---------- COMERCIAL ---------- */
      const commercialValues = toArrayFilter(filters?.commercial)
      if (commercialValues.length) {
        const cSet = new Set(commercialValues.map(normalize))
        data = data.filter((d) => cSet.has(normalize(d.Comercial || '')))
      }

      /* ---------- UBICACIO ---------- */
      const locationValues = toArrayFilter(filters?.location)
      if (locationValues.length) {
        const locationSet = new Set(locationValues.map(normalize))
        data = data.filter((d) => locationSet.has(normalize(d.Ubicacio || '')))
      }

      data.sort(
        (a, b) =>
          new Date(a.DataInici || '').getTime() -
          new Date(b.DataInici || '').getTime()
      )

      setDeals(data)
      setError(null)
    } catch (e: unknown) {
      console.error(e)
      setDeals([])
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    filters?.ln,
    filters?.stage,
    filters?.commercial,
    filters?.location,
    filters?.start,
    filters?.end,
  ])

  return { deals, loading, error, reload: load }
}
