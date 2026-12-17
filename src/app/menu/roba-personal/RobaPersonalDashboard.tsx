'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useUiPermissions } from '@/hooks/useUiPermissions'
import { normalizeRole } from '@/lib/roles'
import { robaTabUiPath } from '@/lib/robaPersonalPermissions'
import type { RobaOperationalSummary, TabId } from './robaPersonalTypes'
import { parseRobaTab } from './robaPersonalConstants'

const tabLoadingFallback = () => (
  <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-sm text-muted-foreground">
    Carregant pestanya...
  </div>
)

const ProductesPanel = dynamic(
  () => import('./ProductesPanel').then((mod) => ({ default: mod.ProductesPanel })),
  { loading: tabLoadingFallback }
)
const TreballadorsPanel = dynamic(
  () => import('./TreballadorsPanel').then((mod) => ({ default: mod.TreballadorsPanel })),
  { loading: tabLoadingFallback }
)
const EstocPanel = dynamic(
  () => import('./EstocPanel').then((mod) => ({ default: mod.EstocPanel })),
  { loading: tabLoadingFallback }
)
const SollicitudsPanel = dynamic(
  () => import('./SollicitudsPanel').then((mod) => ({ default: mod.SollicitudsPanel })),
  { loading: tabLoadingFallback }
)
const EntreguesPanel = dynamic(
  () => import('./EntreguesPanel').then((mod) => ({ default: mod.EntreguesPanel })),
  { loading: tabLoadingFallback }
)
const CompresPanel = dynamic(
  () => import('./CompresPanel').then((mod) => ({ default: mod.CompresPanel })),
  { loading: tabLoadingFallback }
)
const RrhhInformesPanel = dynamic(
  () =>
    import('@/components/informes/domains/RrhhInformesPanel').then((mod) => ({
      default: mod.RrhhInformesPanel,
    })),
  { loading: tabLoadingFallback }
)

export default function RobaPersonalDashboard() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const { data: session, status: sessionStatus } = useSession()
  const tabParam = searchParams?.get('tab') ?? null
  const urlTab = parseRobaTab(tabParam)
  const requestIdFromUrl = String(searchParams?.get('requestId') || '').trim()
  const deliveryIdFromUrl = String(searchParams?.get('deliveryId') || '').trim()

  const sessionRoleNorm = normalizeRole((session?.user as { role?: string })?.role)
  const { canViewPath, ready: permsReady, data: uiPermissionData } = useUiPermissions()
  const effectiveDepartment = String(
    uiPermissionData?.profile?.department ??
      (session?.user as { department?: string })?.department ??
      ''
  )
  const sessionDeptNorm = effectiveDepartment
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
  const isRobaFullUser =
    sessionRoleNorm === 'admin' || sessionDeptNorm === 'recursos humans'
  const isDeptLeadLimited =
    Boolean(
      uiPermissionData?.profile?.isDepartmentRobaLead ??
        (session?.user as { isDepartmentRobaLead?: boolean })?.isDepartmentRobaLead
    ) &&
    !isRobaFullUser
  const isRobaWorkerSelf =
    Boolean(
      String(
        (session?.user as { robaLinkedPersonnelId?: string | null })?.robaLinkedPersonnelId || ''
      ).trim()
    ) &&
    !isRobaFullUser &&
    !isDeptLeadLimited
  const isRobaDeptLeadTabs = isDeptLeadLimited

  const roleTabDefs = useMemo((): ReadonlyArray<readonly [TabId, string]> => {
    if (isRobaWorkerSelf) {
      return [
        ['sollicituds', 'Sol·licituds'],
        ['entregues', 'Entregues'],
      ] as const
    }
    if (isRobaDeptLeadTabs) {
      return [
        ['sollicituds', 'Sol·licituds'],
        ['recollides', 'Recepcions'],
        ['entregues', 'Entregues'],
      ] as const
    }
    return [
      ['productes', 'Productes'],
      ['treballadors', 'Treballadors'],
      ['estoc', 'Estoc'],
      ['informes', 'Informes'],
      ['sollicituds', 'Sol·licituds'],
      ['preparacio', 'Preparació'],
      ...(isRobaFullUser ? [] : ([['recollides', 'Recepcions']] as const)),
      ['entregues', 'Entregues'],
      ['compres', 'Compres'],
    ] as const
  }, [isRobaWorkerSelf, isRobaDeptLeadTabs, isRobaFullUser])

  const visibleTabs = useMemo(() => {
    return roleTabDefs.filter(([id]) => {
      if (id === 'informes' && !isRobaFullUser) return false
      // El circuit operatiu de RRHH és una cua compartida: cap configuració
      // individual de permisos pot ocultar-ne una etapa a un membre de l'equip.
      if (
        isRobaFullUser &&
        (id === 'sollicituds' ||
          id === 'preparacio' ||
          id === 'entregues')
      ) {
        return true
      }
      if (!permsReady) return true
      return canViewPath(robaTabUiPath(id))
    })
  }, [roleTabDefs, isRobaFullUser, permsReady, canViewPath])

  const canRenderTab = useCallback(
    (id: TabId) => {
      if (
        isRobaFullUser &&
        (id === 'sollicituds' ||
          id === 'preparacio' ||
          id === 'entregues')
      ) {
        return true
      }
      return !permsReady || canViewPath(robaTabUiPath(id))
    },
    [isRobaFullUser, permsReady, canViewPath]
  )

  const visibleTabIds = useMemo(() => new Set(visibleTabs.map(([id]) => id)), [visibleTabs])

  const tabGroups = useMemo(() => {
    const operationalIds = new Set<TabId>([
      'sollicituds',
      'preparacio',
      'recollides',
      'entregues',
    ])
    return [
      {
        id: 'operativa',
        label: isRobaWorkerSelf ? 'La meva roba' : 'Operativa',
        tabs: visibleTabs.filter(([id]) => operationalIds.has(id)),
      },
      {
        id: 'gestio',
        label: 'Gestió',
        tabs: visibleTabs.filter(([id]) => !operationalIds.has(id)),
      },
    ].filter((group) => group.tabs.length > 0)
  }, [visibleTabs, isRobaWorkerSelf])

  const [tab, setTab] = useState<TabId>('productes')
  const [operationalSummary, setOperationalSummary] = useState<RobaOperationalSummary | null>(null)

  const handleOperationalSummaryChange = useCallback((summary: RobaOperationalSummary) => {
    setOperationalSummary(summary)
  }, [])

  const operationalCards = useMemo(() => {
    if (!operationalSummary || isRobaWorkerSelf) return []
    const cards: Array<{ tab: TabId; label: string; value: number; tone: string }> = [
      {
        tab: 'recollides',
        label: isDeptLeadLimited ? 'Per enviar a RRHH' : 'Noves sol·licituds',
        value: operationalSummary.submitted,
        tone: 'border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-100',
      },
      {
        tab: 'preparacio',
        label: 'Per preparar',
        // En el circuit directe de RRHH, tant les sol·licitades com les que
        // ja consten enviades a RRHH són feina pendent de preparació.
        value: operationalSummary.submitted + operationalSummary.sentToRrhh,
        tone: 'border-indigo-200 bg-indigo-50 text-indigo-950 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-100',
      },
      {
        tab: isRobaFullUser ? 'preparacio' : 'recollides',
        label: isRobaFullUser ? 'Preparades per entregar' : 'Per recollir',
        value: operationalSummary.prepared,
        tone: 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100',
      },
      {
        tab: 'entregues',
        label: 'Per entregar',
        value: operationalSummary.readyForDelivery,
        tone: 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100',
      },
      {
        tab: 'recollides',
        label: 'Incidències',
        value: operationalSummary.disputes,
        tone: 'border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-100',
      },
    ]
    return cards.filter((card) => visibleTabIds.has(card.tab))
  }, [operationalSummary, isRobaWorkerSelf, isDeptLeadLimited, isRobaFullUser, visibleTabIds])

  const operationalCountByTab = useMemo(() => {
    if (!operationalSummary) return new Map<TabId, number>()
    const pendingPreparation = operationalSummary.submitted + operationalSummary.sentToRrhh
    return new Map<TabId, number>([
      ['sollicituds', pendingPreparation],
      ['preparacio', pendingPreparation],
      ['recollides', operationalSummary.prepared],
      ['entregues', operationalSummary.prepared + operationalSummary.readyForDelivery],
    ])
  }, [operationalSummary])

  useEffect(() => {
    if (urlTab) setTab(urlTab)
  }, [urlTab])

  useEffect(() => {
    if (tabParam || sessionStatus === 'loading' || !permsReady) return
    const preferredTab: TabId = isRobaWorkerSelf
      ? 'sollicituds'
      : isDeptLeadLimited
        ? 'recollides'
        : 'preparacio'
    const fallback = visibleTabIds.has(preferredTab) ? preferredTab : visibleTabs[0]?.[0]
    if (!fallback) return
    setTab(fallback)
    const p = new URLSearchParams(searchParams?.toString() || '')
    p.set('tab', fallback)
    router.replace(`/menu/roba-personal?${p.toString()}`, { scroll: false })
  }, [
    tabParam,
    sessionStatus,
    permsReady,
    isRobaWorkerSelf,
    isDeptLeadLimited,
    visibleTabIds,
    visibleTabs,
    router,
    searchParams,
  ])

  useEffect(() => {
    if (!permsReady) return
    if (canRenderTab(tab)) return
    const fallback = visibleTabs[0]?.[0]
    if (!fallback) return
    setTab(fallback)
    const p = new URLSearchParams(searchParams?.toString() || '')
    p.set('tab', fallback)
    if (fallback !== 'entregues' && fallback !== 'sollicituds' && fallback !== 'preparacio' && fallback !== 'recollides') {
      p.delete('requestId')
      p.delete('deliveryId')
    }
    router.replace(`/menu/roba-personal?${p.toString()}`, { scroll: false })
  }, [permsReady, canRenderTab, tab, visibleTabs, router, searchParams])

  useEffect(() => {
    if (isRobaWorkerSelf) {
      if (tab === 'sollicituds' || tab === 'entregues') return
      setTab('sollicituds')
      const p = new URLSearchParams(searchParams?.toString() || '')
      p.set('tab', 'sollicituds')
      router.replace(`/menu/roba-personal?${p.toString()}`, { scroll: false })
      return
    }
    if (!isDeptLeadLimited) return
    if (tab === 'sollicituds' || tab === 'recollides' || tab === 'entregues') return
    setTab('recollides')
    const p = new URLSearchParams(searchParams?.toString() || '')
    p.set('tab', 'recollides')
    p.delete('requestId')
    p.delete('deliveryId')
    router.replace(`/menu/roba-personal?${p.toString()}`, { scroll: false })
  }, [isRobaWorkerSelf, isDeptLeadLimited, tab, router, searchParams])

  const setRobaTab = (id: TabId) => {
    setTab(id)
    const p = new URLSearchParams(searchParams?.toString() || '')
    p.set('tab', id)
    if (
      id !== 'entregues' &&
      id !== 'sollicituds' &&
      id !== 'preparacio' &&
      id !== 'recollides'
    ) {
      p.delete('requestId')
      p.delete('deliveryId')
    }
    router.replace(`/menu/roba-personal?${p.toString()}`, { scroll: false })
  }

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    groupTabs: ReadonlyArray<readonly [TabId, string]>,
    currentId: TabId
  ) => {
    const currentIndex = groupTabs.findIndex(([id]) => id === currentId)
    if (currentIndex < 0) return
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % groupTabs.length
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + groupTabs.length) % groupTabs.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = groupTabs.length - 1
    if (nextIndex === null) return
    event.preventDefault()
    const nextId = groupTabs[nextIndex]?.[0]
    if (!nextId) return
    setRobaTab(nextId)
    window.requestAnimationFrame(() => document.getElementById(`roba-tab-${nextId}`)?.focus())
  }

  return (
    <div className="space-y-2 px-2 pb-3 sm:px-3">
      <nav
        className="rounded-xl border border-slate-200 bg-card p-2 shadow-sm dark:border-slate-800"
        aria-label="Seccions de Roba personal"
      >
        <div role="tablist" aria-label="Seccions de Roba personal" className="flex flex-wrap items-center gap-2">
          {tabGroups.map((group) => (
            <div
              key={group.id}
              role="presentation"
              className="flex min-w-0 flex-wrap items-center gap-2"
            >
              <div className="sr-only">
                <span>
                  {group.id === 'operativa' && isRobaFullUser ? 'Circuit RRHH' : group.label}
                </span>
              </div>
              <div role="presentation" className={group.id === 'operativa'
                ? 'flex flex-wrap gap-1.5'
                : 'ml-1 flex flex-wrap gap-1 border-l border-slate-200 pl-2 dark:border-slate-700'}>
                {group.tabs.map(([id, label], index) => {
                  const operational = group.id === 'operativa'
                  const count = operationalCountByTab.get(id)
                  return (
                  <button
                    key={id}
                    id={`roba-tab-${id}`}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    aria-controls={`roba-panel-${id}`}
                    tabIndex={tab === id ? 0 : -1}
                    onClick={() => setRobaTab(id)}
                    onKeyDown={(event) => handleTabKeyDown(event, visibleTabs, id)}
                    className={operational
                      ? `group flex h-10 items-center gap-2 rounded-lg border px-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 ${
                          tab === id
                            ? 'border-indigo-600 bg-indigo-600 text-white shadow-md shadow-indigo-600/15'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/30'
                        }`
                      : `h-9 rounded-lg border px-2.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                          tab === id
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-transparent bg-muted text-muted-foreground hover:border-slate-300 hover:bg-muted/80'
                        }`}
                  >
                    {operational ? (
                      <>
                        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${tab === id ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'}`}>
                          {index + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold">{label}</span>
                        </span>
                        {typeof count === 'number' ? (
                          <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${tab === id ? 'bg-white text-indigo-700' : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'}`}>
                            {count}
                          </span>
                        ) : null}
                      </>
                    ) : label}
                  </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
        {permsReady && visibleTabs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No tens cap pestanya de Roba personal habilitada.
          </p>
        ) : null}
        <p className="sr-only">
          {isRobaWorkerSelf
            ? "Demana material, consulta'n l'estat i confirma'n la recepció des d'aquí."
            : isDeptLeadLimited
              ? 'Flux: sol·licitud → enviament a RRHH → recollida del material → entrega al treballador.'
              : 'Flux RRHH: rebre la sol·licitud → preparar-la → entregar-la.'}
        </p>
      </nav>

      {operationalCards.length > 0 && !isRobaFullUser ? (
        <section aria-labelledby="roba-operational-summary-title" className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <h2 id="roba-operational-summary-title" className="text-sm font-semibold">
              Feina pendent
            </h2>
            <span className="text-xs text-muted-foreground">Selecciona un bloc per obrir la cua</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
            {operationalCards.map((card) => (
              <button
                key={`${card.tab}-${card.label}`}
                type="button"
                onClick={() => setRobaTab(card.tab)}
                className={`rounded-xl border px-3 py-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 ${card.tone}`}
              >
                <span className="block text-2xl font-semibold tabular-nums">{card.value}</span>
                <span className="mt-0.5 block text-xs font-medium">{card.label}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section
        id={`roba-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`roba-tab-${tab}`}
      >
        {tab === 'productes' && (!permsReady || canViewPath(robaTabUiPath('productes'))) && (
          <ProductesPanel />
        )}
        {tab === 'treballadors' && (!permsReady || canViewPath(robaTabUiPath('treballadors'))) && (
          <TreballadorsPanel />
        )}
        {tab === 'estoc' && (!permsReady || canViewPath(robaTabUiPath('estoc'))) && <EstocPanel />}
        {tab === 'informes' &&
          isRobaFullUser &&
          (!permsReady || canViewPath(robaTabUiPath('informes'))) && <RrhhInformesPanel />}
        {tab === 'sollicituds' && canRenderTab('sollicituds') && (
          <SollicitudsPanel
            mode="requests"
            highlightRequestId={requestIdFromUrl}
            isDepartmentRobaLeadOverride={isDeptLeadLimited}
            onOperationalSummaryChange={handleOperationalSummaryChange}
          />
        )}
        {tab === 'preparacio' && canRenderTab('preparacio') && (
          <SollicitudsPanel
            mode="prepare"
            highlightRequestId={requestIdFromUrl}
            isDepartmentRobaLeadOverride={isDeptLeadLimited}
            onOperationalSummaryChange={handleOperationalSummaryChange}
          />
        )}
        {tab === 'recollides' && canRenderTab('recollides') && (
          <SollicitudsPanel
            mode="pickup"
            highlightRequestId={requestIdFromUrl}
            highlightDeliveryId={deliveryIdFromUrl}
            isDepartmentRobaLeadOverride={isDeptLeadLimited}
            onOperationalSummaryChange={handleOperationalSummaryChange}
          />
        )}
        {tab === 'entregues' && canRenderTab('entregues') && (
          <EntreguesPanel
            prefillRequestId={requestIdFromUrl}
            prefillDeliveryId={deliveryIdFromUrl}
            isDepartmentRobaLeadOverride={isDeptLeadLimited}
          />
        )}
        {tab === 'compres' && (!permsReady || canViewPath(robaTabUiPath('compres'))) && <CompresPanel />}
      </section>
    </div>
  )
}
