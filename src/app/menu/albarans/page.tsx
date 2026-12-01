'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useSession } from 'next-auth/react'
import { Camera, Loader2, Package } from 'lucide-react'
import ModuleHeader from '@/components/layout/ModuleHeader'

type CentreOption = {
  code: string
  name: string
  liniaNegoci: string
  liniaCodi: string
}
type LiniaOption = { nom: string; codi: string }

function foldLn(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

function centreInLinia(c: CentreOption, liniaCodi: string, liniaNegoci: string): boolean {
  if (liniaCodi && c.liniaCodi && c.liniaCodi === liniaCodi) return true
  if (!liniaNegoci) return false
  return foldLn(c.liniaNegoci) === foldLn(liniaNegoci)
}

/**
 * Modes segons fitxa d’usuari:
 * - centre fixat → només aquell centre
 * - només LN → triar entre centres d’aquella LN
 * - res → primer LN, després centre
 */
export default function AlbaransPage() {
  const { data: session, status } = useSession()
  const [centreCode, setCentreCode] = useState('')
  const [liniaNegoci, setLiniaNegoci] = useState('')
  const [liniaCodi, setLiniaCodi] = useState('')
  const [userCentreCode, setUserCentreCode] = useState<string | null>(null)
  const [userLiniaCodi, setUserLiniaCodi] = useState<string | null>(null)
  const [userLiniaNegoci, setUserLiniaNegoci] = useState<string | null>(null)
  const [canOverride, setCanOverride] = useState(false)
  const [linies, setLinies] = useState<LiniaOption[]>([])
  const [centres, setCentres] = useState<CentreOption[]>([])
  const [catalogHint, setCatalogHint] = useState<string | null>(null)
  const [loadingMeta, setLoadingMeta] = useState(true)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (status !== 'authenticated') return
    let cancelled = false
    const selfId = String(
      (session?.user as { id?: string } | undefined)?.id || '',
    ).trim()
    ;(async () => {
      setLoadingMeta(true)
      try {
        const [scopeRes, catRes, selfRes] = await Promise.all([
          fetch('/api/albarans/handoff', { cache: 'no-store' }),
          fetch('/api/albarans/centres', { cache: 'no-store' }),
          selfId
            ? fetch(`/api/users/${encodeURIComponent(selfId)}`, { cache: 'no-store' })
            : Promise.resolve(null),
        ])
        const scope = (await scopeRes.json()) as {
          centreCode?: string | null
          liniaNegoci?: string | null
          liniaCodi?: string | null
          canOverrideCentre?: boolean
          error?: string
        }
        if (!scopeRes.ok) throw new Error(scope.error || 'No s’ha pogut carregar l’àmbit.')

        const cat = (await catRes.json()) as {
          linies?: LiniaOption[]
          centres?: CentreOption[]
          source?: string
          opsiaError?: string | null
          error?: string
        }
        if (!catRes.ok) throw new Error(cat.error || 'No s’ha pogut carregar el catàleg de centres.')

        let selfProfile: {
          centreCode?: string | null
          liniaNegoci?: string | null
          liniaCodi?: string | null
        } | null = null
        if (selfRes?.ok) {
          selfProfile = (await selfRes.json()) as {
            centreCode?: string | null
            liniaNegoci?: string | null
            liniaCodi?: string | null
          }
        }
        if (cancelled) return

        const catalogCentres = Array.isArray(cat.centres) ? cat.centres : []
        let catalogLinies = Array.isArray(cat.linies) ? cat.linies : []
        // Si l’API no retorna LN, les derivem dels centres.
        if (!catalogLinies.length && catalogCentres.length) {
          const map = new Map<string, LiniaOption>()
          for (const c of catalogCentres) {
            const key = c.liniaCodi || foldLn(c.liniaNegoci)
            if (!key || map.has(key)) continue
            map.set(key, {
              codi: c.liniaCodi || key,
              nom: c.liniaNegoci || c.liniaCodi || key,
            })
          }
          catalogLinies = [...map.values()].sort((a, b) =>
            a.nom.localeCompare(b.nom, 'ca', { sensitivity: 'base' }),
          )
        }

        setCanOverride(Boolean(scope.canOverrideCentre))
        setLinies(catalogLinies)
        setCentres(catalogCentres)
        setCatalogHint(
          !catalogLinies.length
            ? cat.opsiaError ||
                'No hi ha línies de negoci al catàleg. Revisa COMPRES_DATABASE_URL / Opsia.'
            : cat.source === 'finques' && cat.opsiaError
              ? cat.opsiaError
              : null,
        )

        // Handoff + fitxa usuari (fallback si LN només és a users).
        const code =
          String(scope.centreCode || selfProfile?.centreCode || '')
            .toUpperCase() || null
        let lnCodi =
          String(scope.liniaCodi || selfProfile?.liniaCodi || '')
            .toUpperCase() || null
        let ln =
          String(scope.liniaNegoci || selfProfile?.liniaNegoci || '').trim() || null
        if (code) {
          const hit = catalogCentres.find((c) => c.code === code)
          if (hit) {
            lnCodi = lnCodi || hit.liniaCodi || null
            ln = ln || hit.liniaNegoci || null
          }
        }
        if (lnCodi && !ln) {
          ln =
            catalogLinies.find((l) => l.codi === lnCodi)?.nom ||
            catalogCentres.find((c) => c.liniaCodi === lnCodi)?.liniaNegoci ||
            null
        }
        if (ln && !lnCodi) {
          lnCodi =
            catalogLinies.find((l) => foldLn(l.nom) === foldLn(ln || ''))?.codi ||
            catalogCentres.find((c) => foldLn(c.liniaNegoci) === foldLn(ln || ''))
              ?.liniaCodi ||
            null
        }

        setUserCentreCode(code)
        setUserLiniaCodi(lnCodi)
        setUserLiniaNegoci(ln)
        setCentreCode(code || '')
        setLiniaCodi(lnCodi || '')
        setLiniaNegoci(ln || '')
        setError(null)
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Error de càrrega.')
        }
      } finally {
        if (!cancelled) setLoadingMeta(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [session?.user, status])

  // Centre fixat a la fitxa → tot bloquejat.
  // Només LN a la fitxa → LN bloquejada; triar centre d’aquella LN.
  // Sense LN ni centre → triar LN i després centre.
  const centreFixed = Boolean(userCentreCode) && !canOverride
  const lnFromProfile = Boolean(userLiniaCodi || userLiniaNegoci)
  const lnFixed = lnFromProfile
  const pickLnThenCentre = !centreFixed && !lnFromProfile

  const centresForLinia = useMemo(() => {
    if (!liniaCodi && !liniaNegoci) return pickLnThenCentre ? [] : centres
    return centres.filter((c) => centreInLinia(c, liniaCodi, liniaNegoci))
  }, [centres, liniaCodi, liniaNegoci, pickLnThenCentre])

  const centreLabel = useMemo(() => {
    const hit = centres.find((c) => c.code === centreCode)
    return hit ? `${hit.name} (${hit.code})` : centreCode
  }, [centres, centreCode])

  const lnLabel = useMemo(() => {
    if (liniaNegoci && liniaCodi) return `${liniaNegoci} (${liniaCodi})`
    return liniaNegoci || liniaCodi || '—'
  }, [liniaCodi, liniaNegoci])

  const openCapture = useCallback(async () => {
    setOpening(true)
    setError(null)
    try {
      const returnTo =
        typeof window !== 'undefined'
          ? `${window.location.origin}/menu/albarans`
          : undefined
      const res = await fetch('/api/albarans/handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          centreCode: centreCode || undefined,
          returnTo,
        }),
      })
      const json = (await res.json()) as { url?: string; error?: string }
      if (!res.ok || !json.url) {
        throw new Error(json.error || 'No s’ha pogut obrir la captura.')
      }
      window.location.assign(json.url)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error obrint la captura.')
      setOpening(false)
    }
  }, [centreCode])

  if (status === 'loading' || loadingMeta) {
    return (
      <div className="w-full flex flex-col gap-6 sm:gap-8">
        <ModuleHeader
          title="Albarans"
          icon={<Package className="h-8 w-8 text-amber-700" />}
          mainHref="/menu/albarans"
        />
        <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Carregant…
        </div>
      </div>
    )
  }

  return (
    <div className="w-full flex flex-col gap-6 sm:gap-8">
      <ModuleHeader
        title="Albarans"
        icon={<Package className="h-8 w-8 text-amber-700" />}
        mainHref="/menu/albarans"
      />

      <div className="mx-auto flex w-full max-w-lg flex-col gap-4 px-1">
        <section className="rounded-2xl border bg-card p-4 shadow-sm space-y-3">
          {centreFixed ? (
            <div className="space-y-1 text-sm">
              <p>
                <span className="text-muted-foreground">Línia · </span>
                <span className="font-medium">{lnLabel}</span>
              </p>
              <p>
                <span className="text-muted-foreground">Centre · </span>
                <span className="font-medium">{centreLabel || '—'}</span>
              </p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-sm font-medium text-foreground">Línia de negoci</label>
                {lnFixed ? (
                  <p className="mt-2 h-11 flex items-center rounded-xl border bg-muted/40 px-3 text-sm font-medium">
                    {lnLabel}
                  </p>
                ) : (
                  <select
                    className="mt-1 h-11 w-full rounded-xl border px-3 text-sm"
                    value={liniaCodi || liniaNegoci}
                    onChange={(e) => {
                      const next = e.target.value
                      const hit = linies.find((l) => l.codi === next || l.nom === next)
                      setLiniaCodi(
                        hit?.codi || (/^LN\d+/i.test(next) ? next.toUpperCase() : ''),
                      )
                      setLiniaNegoci(hit?.nom || next)
                      setCentreCode('')
                    }}
                  >
                    <option value="">Tria LN…</option>
                    {linies.map((l) => (
                      <option key={l.codi || l.nom} value={l.codi || l.nom}>
                        {l.nom}
                        {l.codi ? ` (${l.codi})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <label className="text-sm font-medium text-foreground">Centre</label>
                <select
                  className="mt-1 h-11 w-full rounded-xl border px-3 text-sm disabled:opacity-60"
                  value={centreCode}
                  disabled={pickLnThenCentre && !liniaCodi && !liniaNegoci}
                  onChange={(e) => {
                    const code = e.target.value.toUpperCase()
                    setCentreCode(code)
                    const match = centres.find((c) => c.code === code)
                    if (match?.liniaCodi && !lnFixed) setLiniaCodi(match.liniaCodi)
                    if (match?.liniaNegoci && !lnFixed) setLiniaNegoci(match.liniaNegoci)
                  }}
                >
                  <option value="">
                    {pickLnThenCentre && !liniaCodi && !liniaNegoci
                      ? 'Abans la LN…'
                      : 'Tria centre…'}
                  </option>
                  {centresForLinia.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </section>

        {catalogHint && !error ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {catalogHint}
          </p>
        ) : null}

        {error ? (
          <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => void openCapture()}
          disabled={opening || !centreCode.trim()}
          className="flex h-28 flex-col items-center justify-center gap-2 rounded-2xl bg-amber-600 text-white shadow-sm transition active:scale-[0.98] disabled:opacity-50"
        >
          {opening ? (
            <>
              <Loader2 className="h-7 w-7 animate-spin" />
              <span className="text-base font-semibold">Obrint…</span>
            </>
          ) : (
            <>
              <Camera className="h-8 w-8" />
              <span className="text-base font-semibold">Fer foto d’albarà</span>
            </>
          )}
        </button>
      </div>
    </div>
  )
}
