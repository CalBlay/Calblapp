'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import {
  Archive,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  ClipboardList,
  Copy,
  FilePenLine,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  UtensilsCrossed,
  RotateCcw,
} from 'lucide-react'
import ModuleHeader from '@/components/layout/ModuleHeader'
import SmartFilters, { type SmartFiltersChange } from '@/components/filters/SmartFilters'
import { CorporateFiltersShell } from '@/components/layout/corporate-filters'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { colorByLN } from '@/lib/colors'
import {
  formatEventLnLabel,
  normalizeEventLnKey,
  toggleEventLnSelection,
  type EventLnKey,
} from '@/lib/events/eventsLnFilter'
import { corporateFilterBadgeClass } from '@/lib/corporate-filters'
import { cn } from '@/lib/utils'
import { detectTastingMenuCode, tastingFormDocumentId } from '@/lib/tastMenu/menuCode'
import type { MenuTastingCatalog, MenuTastingForm } from '@/lib/tastMenu/types'
import CatalogEditorDialog from './components/CatalogEditorDialog'

type SeedSummary = {
  menuCode: string
  label: string
  aperitivos: number
  stands: number
  verified: boolean
  source: string
}

type CatalogResponse = {
  catalogs: MenuTastingCatalog[]
  seedAvailable: boolean
  seedDate: string
  seedSummaries: SeedSummary[]
}

type UiPermissionsResponse = {
  map?: Record<string, boolean>
  edit?: Record<string, boolean>
}

const TAST_MENU_PATH = '/menu/tast-menu'

type SourceEvent = {
  id: string
  name: string
  code: string
  service?: string
  pax?: number | null
  occurrenceType?: string
  lnKey?: string
  lnLabel?: string
  commercial?: string
  commercialInternal?: string
}

type TastingEvent = {
  id: string
  summary: string
  start: string
  day: string
  location: string
  eventCode: string
  service?: string
  servei?: string
  pax?: number
  isMenuTasting?: boolean
  calendarOccurrenceType?: string
  lnKey?: string
  lnLabel?: string
  commercial?: string
  commercialInternal?: string
  sourceEventId?: string
  sourceEventIds?: string[]
  sourceEvents?: SourceEvent[]
}

type TastingOpportunity = {
  key: string
  sourceEventId: string
  occurrenceType: string
  groupOccurrenceId: string
  eventName: string
  eventCode: string
  service: string
  menuCode: string | null
  tastingDate: string
  tastingTime: string
  location: string
  pax: number | null
  lnKey: EventLnKey
  commercial: string
}

const EMPTY_CATALOGS: MenuTastingCatalog[] = []
const EMPTY_FORMS: MenuTastingForm[] = []
const EMPTY_EVENTS: TastingEvent[] = []

const fetcher = async (url: string) => {
  const response = await fetch(url)
  const json = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(String(json?.error || 'No s’han pogut carregar les dades.'))
  return json
}

const isoDay = (date: Date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const addDays = (date: Date, days: number) => {
  const result = new Date(date)
  result.setDate(result.getDate() + days)
  return result
}

const formatDay = (raw: string) => {
  if (!raw) return 'Sense data'
  const parsed = new Date(`${raw.slice(0, 10)}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) return raw
  return new Intl.DateTimeFormat('ca-ES', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed)
}

const formStatusLabel: Record<string, string> = {
  draft: 'Esborrany intern',
  ready: 'Preparat',
  sent: 'Enviat',
  in_progress: 'En curs',
  submitted: 'Rebut',
  under_review: 'En revisió',
  approved: 'Autoritzat',
}

function flattenTastingEvents(events: TastingEvent[]): TastingOpportunity[] {
  return events.flatMap((event) => {
    if (!event.isMenuTasting) return []
    const tastingDate = String(event.day || event.start || '').slice(0, 10)
    const tastingTime = String(event.start || '').slice(11, 16)
    const sources = Array.isArray(event.sourceEvents) && event.sourceEvents.length > 0
      ? event.sourceEvents
      : [{
          id: String(event.sourceEventId || ''),
          name: event.summary,
          code: event.eventCode,
          service: event.service || event.servei || '',
          pax: event.pax ?? null,
          occurrenceType: event.calendarOccurrenceType,
          lnKey: event.lnKey,
          lnLabel: event.lnLabel,
          commercial: event.commercial,
          commercialInternal: event.commercialInternal,
        }]

    return sources
      .filter((source) => source.id)
      .map((source) => {
        const service = String(source.service || event.service || event.servei || '')
        const occurrenceType = String(
          source.occurrenceType || event.calendarOccurrenceType || 'menu_tasting_1',
        )
        return {
          key: tastingFormDocumentId(source.id, occurrenceType),
          sourceEventId: source.id,
          occurrenceType,
          groupOccurrenceId: event.id,
          eventName: source.name || event.summary,
          eventCode: source.code || event.eventCode || '',
          service,
          menuCode: detectTastingMenuCode(service),
          tastingDate,
          tastingTime,
          location: event.location || '',
          pax: source.pax ?? event.pax ?? null,
          lnKey: normalizeEventLnKey(
            source.lnKey || source.lnLabel || event.lnKey || event.lnLabel,
          ),
          commercial: String(
            source.commercial
            || source.commercialInternal
            || event.commercial
            || event.commercialInternal
            || 'Sense comercial',
          ).trim(),
        }
      })
  })
}

export default function TastMenuAdminPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const [tab, setTab] = useState<'tastings' | 'catalogs'>('tastings')
  const [expandedCatalogId, setExpandedCatalogId] = useState<string | null>(null)
  const [editingCatalog, setEditingCatalog] = useState<MenuTastingCatalog | null>(null)
  const [busyKey, setBusyKey] = useState('')
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null)
  const defaultDateRange = useMemo(() => {
    const today = new Date()
    return { start: isoDay(addDays(today, -60)), end: isoDay(addDays(today, 365)) }
  }, [])
  const [dateRange, setDateRange] = useState(defaultDateRange)
  const [selectedLns, setSelectedLns] = useState<EventLnKey[]>([])
  const [selectedCommercial, setSelectedCommercial] = useState('')
  const [smartFiltersKey, setSmartFiltersKey] = useState(0)
  const permissionsQuery = useSWR<UiPermissionsResponse>(
    status === 'authenticated' ? '/api/permissions/ui' : null,
    fetcher,
  )
  const canView = permissionsQuery.data?.map?.[TAST_MENU_PATH] === true
  const canManage = permissionsQuery.data?.edit?.[TAST_MENU_PATH] === true

  useEffect(() => {
    if (status === 'loading') return
    if (!session?.user) router.replace('/login')
    else if (permissionsQuery.data && !canView) router.replace('/menu')
  }, [status, session?.user, permissionsQuery.data, canView, router])

  const enabled = status === 'authenticated' && canView
  const catalogsQuery = useSWR<CatalogResponse>(enabled ? '/api/tast-menu/catalogs' : null, fetcher)
  const formsQuery = useSWR<{ forms: MenuTastingForm[] }>(
    enabled ? '/api/tast-menu/forms' : null,
    fetcher,
  )
  const eventsQuery = useSWR<{ events: TastingEvent[] }>(
    enabled
      ? `/api/events/list?start=${dateRange.start}&end=${dateRange.end}&scope=all&consumer=tast-menu`
      : null,
    fetcher,
  )

  const catalogs = catalogsQuery.data?.catalogs ?? EMPTY_CATALOGS
  const forms = formsQuery.data?.forms ?? EMPTY_FORMS
  const events = eventsQuery.data?.events ?? EMPTY_EVENTS
  const opportunities = useMemo(
    () => flattenTastingEvents(events).sort((a, b) =>
      `${a.tastingDate}${a.tastingTime}`.localeCompare(`${b.tastingDate}${b.tastingTime}`),
    ),
    [events],
  )
  const lnOptions = useMemo(
    () => Array.from(new Set(opportunities.map((opportunity) => opportunity.lnKey))).sort((a, b) =>
      formatEventLnLabel(a).localeCompare(formatEventLnLabel(b), 'ca'),
    ),
    [opportunities],
  )
  const commercialOptions = useMemo(
    () => Array.from(new Set(opportunities.map((opportunity) => opportunity.commercial).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'ca', { sensitivity: 'base' })),
    [opportunities],
  )
  const filteredOpportunities = useMemo(() => {
    const selected = new Set(selectedLns)
    return opportunities.filter((opportunity) =>
      (selectedLns.length === 0 || selected.has(opportunity.lnKey))
      && (!selectedCommercial || opportunity.commercial === selectedCommercial),
    )
  }, [opportunities, selectedLns, selectedCommercial])
  const formById = useMemo(() => new Map(forms.map((form) => [form.id, form])), [forms])
  const activeCatalogByMenu = useMemo(
    () => new Map(catalogs.filter((catalog) => catalog.status === 'active').map((catalog) => [catalog.menuCode, catalog])),
    [catalogs],
  )
  const visibleFormCount = useMemo(() => {
    const visibleKeys = new Set(filteredOpportunities.map((opportunity) => opportunity.key))
    return forms.filter((form) => visibleKeys.has(form.id)).length
  }, [filteredOpportunities, forms])

  const handleSmartFiltersChange = useCallback((filters: SmartFiltersChange) => {
    if (!filters.start || !filters.end) return
    setDateRange((current) =>
      current.start === filters.start && current.end === filters.end
        ? current
        : { start: filters.start as string, end: filters.end as string },
    )
    setSelectedCommercial(filters.commercial || '')
  }, [])

  const resetFilters = useCallback(() => {
    setDateRange(defaultDateRange)
    setSelectedLns([])
    setSelectedCommercial('')
    setSmartFiltersKey((current) => current + 1)
  }, [defaultDateRange])

  const runAction = async (key: string, action: () => Promise<Response>, success: string) => {
    setBusyKey(key)
    setNotice(null)
    try {
      const response = await action()
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(String(json?.error || 'No s’ha pogut completar l’acció.'))
      setNotice({ type: 'ok', text: success })
      await Promise.all([catalogsQuery.mutate(), formsQuery.mutate()])
    } catch (error) {
      setNotice({
        type: 'error',
        text: error instanceof Error ? error.message : 'No s’ha pogut completar l’acció.',
      })
    } finally {
      setBusyKey('')
    }
  }

  const importSeed = () =>
    runAction(
      'import-seed',
      () => fetch('/api/tast-menu/catalogs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'import-seed' }),
      }),
      'S’han carregat els catàlegs del ZIP. CB2 queda actiu; CB3–CB5 queden pendents de revisar.',
    )

  const updateCatalogStatus = (catalog: MenuTastingCatalog, nextStatus: string) =>
    runAction(
      `status-${catalog.id}`,
      () => fetch(`/api/tast-menu/catalogs/${encodeURIComponent(catalog.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      }),
      nextStatus === 'active'
        ? `${catalog.menuCode} versió ${catalog.version} és ara el catàleg actiu.`
        : 'S’ha actualitzat l’estat del catàleg.',
    )

  const duplicateCatalog = (catalog: MenuTastingCatalog) =>
    runAction(
      `duplicate-${catalog.id}`,
      () => fetch('/api/tast-menu/catalogs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'duplicate', sourceCatalogId: catalog.id }),
      }),
      `S’ha creat una nova versió en esborrany de ${catalog.menuCode}.`,
    )

  const deleteCatalog = (catalog: MenuTastingCatalog) => {
    if (!window.confirm(`Eliminar ${catalog.name}, versió ${catalog.version}?`)) return
    void runAction(
      `delete-${catalog.id}`,
      () => fetch(`/api/tast-menu/catalogs/${encodeURIComponent(catalog.id)}`, { method: 'DELETE' }),
      'S’ha eliminat el catàleg.',
    )
  }

  const createDraft = (opportunity: TastingOpportunity) =>
    runAction(
      `form-${opportunity.key}`,
      () => fetch('/api/tast-menu/forms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opportunity),
      }),
      'S’ha creat l’esborrany i ha quedat vinculat a la PM i a l’oportunitat.',
    )

  if (
    status === 'loading'
    || (status === 'authenticated' && !permissionsQuery.data && !permissionsQuery.error)
  ) {
    return <p className="p-6 text-sm text-slate-600">Comprovant l’accés…</p>
  }
  if (permissionsQuery.error) {
    return <ErrorCard text={permissionsQuery.error.message} />
  }
  if (!session?.user || !canView) return null

  const loading = catalogsQuery.isLoading || formsQuery.isLoading || eventsQuery.isLoading

  return (
    <main className="flex w-full max-w-none flex-col gap-5 p-3 sm:p-5 lg:px-6 xl:px-8">
      <ModuleHeader
        title="Tast de menú"
        subtitle="Formularis vinculats a les PM i catàlegs versionats. Accés controlat des de Configuració → Permisos."
        icon={<UtensilsCrossed className="h-6 w-6 text-amber-700" />}
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void Promise.all([catalogsQuery.mutate(), formsQuery.mutate(), eventsQuery.mutate()])
            }}
            disabled={loading}
          >
            <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} />
            Actualitzar
          </Button>
        }
      />

      <div className="flex gap-1 rounded-2xl border border-slate-200 bg-white p-1 shadow-sm" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'tastings'}
          onClick={() => setTab('tastings')}
          className={cn(
            'flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition',
            tab === 'tastings' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50',
          )}
        >
          <CalendarDays className="h-4 w-4" />
          Proves de menú
          <Badge variant="secondary" className="ml-1">{filteredOpportunities.length}</Badge>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'catalogs'}
          onClick={() => setTab('catalogs')}
          className={cn(
            'flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition',
            tab === 'catalogs' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50',
          )}
        >
          <ClipboardList className="h-4 w-4" />
          Catàlegs
          <Badge variant="secondary" className="ml-1">{catalogs.length}</Badge>
        </button>
      </div>

      {notice ? (
        <div className={cn(
          'flex items-start gap-2 rounded-2xl border px-4 py-3 text-sm',
          notice.type === 'ok'
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
            : 'border-red-200 bg-red-50 text-red-800',
        )}>
          {notice.type === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />}
          {notice.text}
        </div>
      ) : null}

      {tab === 'tastings' ? (
        <CorporateFiltersShell
          variant="toolbar"
          showHeader={false}
          className="w-full"
          bodyClassName="overflow-x-auto px-3 py-2.5 sm:px-4 lg:px-5"
        >
          <div className="flex min-w-max items-center gap-2.5 lg:min-w-0 lg:w-full lg:flex-nowrap">
            <div className="shrink-0">
              <SmartFilters
                key={smartFiltersKey}
                modeDefault="range"
                modeOptions={['week', 'day', 'month', 'year', 'range']}
                role="Admin"
                showDepartment={false}
                showWorker={false}
                showLocation={false}
                showStatus={false}
                showCommercial
                commercialOptions={commercialOptions}
                renderLabels={{ commercial: 'Comercial oportunitat' }}
                showImportance={false}
                showAdvanced={false}
                compact
                initialStart={dateRange.start}
                initialEnd={dateRange.end}
                onChange={handleSmartFiltersChange}
              />
            </div>

            <div className="hidden h-7 w-px shrink-0 bg-slate-200 sm:block" aria-hidden />
            <div className="flex min-w-0 shrink flex-nowrap items-center gap-2 overflow-x-auto">
              <span className="shrink-0 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Línia de negoci
              </span>
              <button
                type="button"
                aria-pressed={selectedLns.length === 0}
                onClick={() => setSelectedLns([])}
                className={corporateFilterBadgeClass(selectedLns.length === 0)}
              >
                Totes
              </button>
              {lnOptions.map((ln) => {
                const active = selectedLns.includes(ln)
                return (
                  <button
                    key={ln}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedLns((current) => toggleEventLnSelection(current, ln))}
                    className={corporateFilterBadgeClass(active, active ? colorByLN(ln) : undefined)}
                  >
                    {formatEventLnLabel(ln)}
                  </button>
                )
              })}
            </div>

            <div className="min-w-2 flex-1" />
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={resetFilters}
              aria-label="Restablir filtres"
              title="Restablir filtres"
              className="h-10 w-10 shrink-0 rounded-xl"
            >
              <RotateCcw className="h-4 w-4" />
            </Button>
          </div>
        </CorporateFiltersShell>
      ) : null}

      {tab === 'tastings' ? (
        <section className="space-y-4" aria-label="Proves de menú">
          <div className="grid gap-3 sm:grid-cols-3">
            <SummaryCard label="PM localitzades" value={filteredOpportunities.length} helper={`${dateRange.start} — ${dateRange.end}`} />
            <SummaryCard label="Esborranys creats" value={visibleFormCount} helper="Dins dels filtres actuals" />
            <SummaryCard label="Catàlegs actius" value={activeCatalogByMenu.size} helper="Dels 4 menús previstos" />
          </div>

          {eventsQuery.error ? <ErrorCard text={eventsQuery.error.message} /> : null}
          {eventsQuery.isLoading ? <LoadingCard text="Carregant les proves de menú existents…" /> : null}
          {!eventsQuery.isLoading && filteredOpportunities.length === 0 ? (
            <EmptyCard text="No s’han trobat PM amb el període i la línia de negoci seleccionats." />
          ) : null}

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {filteredOpportunities.map((opportunity) => {
              const existingForm = formById.get(opportunity.key)
              const activeCatalog = opportunity.menuCode
                ? activeCatalogByMenu.get(opportunity.menuCode)
                : undefined
              return (
                <article key={opportunity.key} className="flex h-full flex-col rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex h-full flex-col gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <Badge className={colorByLN(opportunity.lnKey)}>
                          {formatEventLnLabel(opportunity.lnKey)}
                        </Badge>
                        {opportunity.menuCode ? (
                          <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">{opportunity.menuCode}</Badge>
                        ) : (
                          <Badge variant="destructive">Menú no reconegut</Badge>
                        )}
                        {existingForm ? (
                          <Badge className={cn(
                            existingForm.status === 'approved'
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-100'
                              : existingForm.status === 'submitted' || existingForm.status === 'under_review'
                                ? 'bg-violet-100 text-violet-800 hover:bg-violet-100'
                              : existingForm.publicLinkActive
                                ? 'bg-sky-100 text-sky-800 hover:bg-sky-100'
                                : existingForm.selectionComplete
                                  ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-100'
                              : 'bg-amber-100 text-amber-800 hover:bg-amber-100',
                          )}>
                            {existingForm.status === 'approved'
                              ? 'Autoritzat'
                              : existingForm.status === 'under_review'
                                ? 'En revisió'
                                : existingForm.status === 'submitted'
                                  ? 'Rebut dels nuvis'
                              : existingForm.publicLinkActive
                                ? 'Enllaç actiu'
                                : existingForm.selectionComplete
                                  ? 'Selecció completa'
                                  : formStatusLabel[existingForm.status] || existingForm.status}
                          </Badge>
                        ) : (
                          <Badge variant="outline">Sense formulari</Badge>
                        )}
                      </div>
                      <h2 className="truncate text-lg font-semibold text-slate-900">{opportunity.eventName}</h2>
                      <p className="mt-1 text-sm text-slate-600">
                        {[opportunity.eventCode, opportunity.service].filter(Boolean).join(' · ') || 'Sense codi ni servei'}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
                        <span>{formatDay(opportunity.tastingDate)}{opportunity.tastingTime ? ` · ${opportunity.tastingTime} h` : ''}</span>
                        {opportunity.location ? <span>{opportunity.location}</span> : null}
                        {opportunity.pax != null ? <span>{opportunity.pax} pax</span> : null}
                        <span>Comercial: {opportunity.commercial}</span>
                      </div>
                    </div>

                    {!existingForm && opportunity.menuCode && !activeCatalog ? (
                      <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
                        Cal revisar i activar una versió del catàleg {opportunity.menuCode} abans de generar el formulari.
                      </p>
                    ) : null}

                    <div className="mt-auto flex shrink-0 flex-col items-stretch gap-2">
                      {existingForm ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full"
                          onClick={() => router.push(`/menu/tast-menu/forms/${encodeURIComponent(existingForm.id)}`)}
                        >
                          <FilePenLine className="mr-2 h-4 w-4" />
                          {existingForm.status === 'approved'
                            ? 'Veure document'
                            : existingForm.status === 'submitted' || existingForm.status === 'under_review'
                              ? 'Revisar selecció'
                              : 'Obrir esborrany'}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          onClick={() => void createDraft(opportunity)}
                          disabled={!canManage || !opportunity.menuCode || !activeCatalog || Boolean(busyKey)}
                          title={!activeCatalog && opportunity.menuCode ? `Falta activar el catàleg ${opportunity.menuCode}` : undefined}
                          className="w-full bg-amber-600 text-white hover:bg-amber-700"
                        >
                          {busyKey === `form-${opportunity.key}` ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FilePenLine className="mr-2 h-4 w-4" />}
                          Crear esborrany
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      ) : (
        <section className="space-y-4" aria-label="Catàlegs de tast de menú">
          <div className="rounded-3xl border border-amber-200 bg-amber-50 p-4 sm:flex sm:items-center sm:justify-between sm:gap-4">
            <div>
              <h2 className="font-semibold text-amber-950">Catàlegs disponibles al ZIP</h2>
              <p className="mt-1 text-sm text-amber-800">
                CB2 està marcat com a verificat. CB3, CB4 i CB5 s’importaran en esborrany perquè el fitxer indica que s’han de contrastar.
              </p>
              <p className="mt-2 text-xs text-amber-700">
                {(catalogsQuery.data?.seedSummaries ?? []).map((item) => `${item.menuCode}: ${item.aperitivos} aperitius i ${item.stands} paradetes`).join(' · ')}
              </p>
            </div>
            <Button
              type="button"
              onClick={() => void importSeed()}
              disabled={!canManage || Boolean(busyKey)}
              className="mt-4 w-full bg-amber-700 text-white hover:bg-amber-800 sm:mt-0 sm:w-auto"
            >
              {busyKey === 'import-seed' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ClipboardList className="mr-2 h-4 w-4" />}
              {catalogs.length > 0 ? 'Restaurar base del ZIP' : 'Carregar catàlegs del ZIP'}
            </Button>
          </div>

          {catalogsQuery.error ? <ErrorCard text={catalogsQuery.error.message} /> : null}
          {catalogsQuery.isLoading ? <LoadingCard text="Carregant catàlegs…" /> : null}
          {!catalogsQuery.isLoading && catalogs.length === 0 ? (
            <EmptyCard text="Encara no hi ha cap catàleg guardat. Pots carregar la base CB2–CB5 del ZIP." />
          ) : null}

          <div className="grid gap-3">
            {catalogs.map((catalog) => {
              const expanded = expandedCatalogId === catalog.id
              const isBusy = busyKey.endsWith(catalog.id)
              return (
                <article key={catalog.id} className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
                  <div className="p-4 sm:p-5">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <Badge className="bg-slate-900 text-white hover:bg-slate-900">{catalog.menuCode}</Badge>
                          <CatalogStatusBadge status={catalog.status} />
                          {catalog.verified ? (
                            <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">Validat</Badge>
                          ) : (
                            <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">Pendent de contrastar</Badge>
                          )}
                        </div>
                        <h2 className="text-lg font-semibold text-slate-900">{catalog.name}</h2>
                        <p className="mt-1 text-sm text-slate-600">
                          Versió {catalog.version} · {catalog.aperitivos.length} aperitius · {catalog.stands.length} paradetes
                        </p>
                        <p className="mt-1 text-xs text-slate-500">{catalog.source}</p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {catalog.status === 'draft' ? (
                          <Button type="button" size="sm" onClick={() => setEditingCatalog(catalog)} disabled={!canManage || Boolean(busyKey)} className="bg-amber-600 text-white hover:bg-amber-700">
                            <Pencil className="mr-2 h-4 w-4" />
                            Editar
                          </Button>
                        ) : null}
                        <Button type="button" variant="outline" size="sm" onClick={() => setExpandedCatalogId(expanded ? null : catalog.id)}>
                          {expanded ? <ChevronUp className="mr-2 h-4 w-4" /> : <ChevronDown className="mr-2 h-4 w-4" />}
                          {expanded ? 'Amagar' : 'Veure contingut'}
                        </Button>
                        <Button type="button" variant="outline" size="sm" onClick={() => void duplicateCatalog(catalog)} disabled={!canManage || Boolean(busyKey)}>
                          <Copy className="mr-2 h-4 w-4" />
                          Nova versió
                        </Button>
                        {catalog.status !== 'active' ? (
                          <Button type="button" size="sm" onClick={() => void updateCatalogStatus(catalog, 'active')} disabled={!canManage || Boolean(busyKey)} className="bg-emerald-600 text-white hover:bg-emerald-700">
                            {isBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                            Activar
                          </Button>
                        ) : (
                          <Button type="button" variant="outline" size="sm" onClick={() => void updateCatalogStatus(catalog, 'inactive')} disabled={!canManage || Boolean(busyKey)}>
                            Desactivar
                          </Button>
                        )}
                        <Button type="button" variant="outline" size="sm" onClick={() => void updateCatalogStatus(catalog, 'archived')} disabled={!canManage || Boolean(busyKey)}>
                          <Archive className="mr-2 h-4 w-4" />
                          Arxivar
                        </Button>
                        <Button type="button" variant="outline" size="sm" onClick={() => deleteCatalog(catalog)} disabled={!canManage || Boolean(busyKey)} className="text-red-700 hover:bg-red-50 hover:text-red-800">
                          <Trash2 className="mr-2 h-4 w-4" />
                          Eliminar
                        </Button>
                      </div>
                    </div>
                  </div>

                  {expanded ? (
                    <div className="border-t border-slate-200 bg-slate-50 p-4 sm:p-5">
                      <div className="grid gap-5 lg:grid-cols-2">
                        <div>
                          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Aperitius</h3>
                          <ol className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
                            {catalog.aperitivos.map((lines, index) => (
                              <li key={`${catalog.id}-aperitiu-${index}`} className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200">
                                <span className="mr-2 font-semibold text-amber-700">{index + 1}.</span>
                                {lines.filter(Boolean).join(' · ')}
                              </li>
                            ))}
                          </ol>
                        </div>
                        <div>
                          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Paradetes i regles</h3>
                          <div className="mt-3 space-y-2">
                            {catalog.stands.map((stand) => (
                              <div key={`${catalog.id}-${stand.title}`} className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200">
                                <p className="font-semibold text-slate-800">{stand.title}</p>
                                <p className="mt-1 text-sm text-slate-600">
                                  {stand.lines.flat().filter(Boolean).join(' · ') || stand.dishes.join(' · ') || 'Sense detall'}
                                </p>
                              </div>
                            ))}
                          </div>
                          <div className="mt-4 flex flex-wrap gap-2">
                            {catalog.options.map((option) => (
                              <Badge key={option.id} variant="outline" className="bg-white">{option.label}</Badge>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </article>
              )
            })}
          </div>
        </section>
      )}

      <CatalogEditorDialog
        catalog={editingCatalog}
        open={Boolean(editingCatalog)}
        onOpenChange={(open) => {
          if (!open) setEditingCatalog(null)
        }}
        onSaved={async () => {
          await catalogsQuery.mutate()
          setNotice({ type: 'ok', text: 'S’ha guardat el contingut del catàleg.' })
        }}
      />
    </main>
  )
}

function SummaryCard({ label, value, helper }: { label: string; value: number; helper: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-3xl font-semibold text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{helper}</p>
    </div>
  )
}

function CatalogStatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    active: 'bg-emerald-100 text-emerald-800 hover:bg-emerald-100',
    draft: 'bg-amber-100 text-amber-800 hover:bg-amber-100',
    inactive: 'bg-slate-100 text-slate-700 hover:bg-slate-100',
    archived: 'bg-violet-100 text-violet-800 hover:bg-violet-100',
  }
  const labels: Record<string, string> = {
    active: 'Actiu',
    draft: 'Esborrany',
    inactive: 'Inactiu',
    archived: 'Arxivat',
  }
  return <Badge className={styles[status] || styles.inactive}>{labels[status] || status}</Badge>
}

function LoadingCard({ text }: { text: string }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-3xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
      <Loader2 className="h-4 w-4 animate-spin" />
      {text}
    </div>
  )
}

function EmptyCard({ text }: { text: string }) {
  return <div className="rounded-3xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-600">{text}</div>
}

function ErrorCard({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2 rounded-3xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
      {text}
    </div>
  )
}

