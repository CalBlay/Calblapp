'use client'

import { useEffect, useMemo, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useParams, useRouter } from 'next/navigation'
import useSWR from 'swr'
import {
  ArrowLeft,
  Check,
  CircleAlert,
  Copy,
  ExternalLink,
  FileCheck2,
  FileDown,
  Link2,
  Loader2,
  LockKeyhole,
  RotateCw,
  Save,
  Sparkles,
  UtensilsCrossed,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type {
  MenuTastingCatalogSnapshot,
  MenuTastingForm,
  MenuTastingSelection,
} from '@/lib/tastMenu/types'

const fetcher = async (url: string) => {
  const response = await fetch(url)
  const json = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(String(json?.error || 'No s’ha pogut carregar l’esborrany.'))
  return json
}

type UiPermissionsResponse = {
  map?: Record<string, boolean>
  edit?: Record<string, boolean>
}

const TAST_MENU_PATH = '/menu/tast-menu'

const emptySelection = (catalog: MenuTastingCatalogSnapshot): MenuTastingSelection => ({
  optionId: catalog.options[0]?.id || '',
  aperitivos: [],
  stands: catalog.fixedStands ? catalog.stands.map((_, index) => index) : [],
  dishes: {},
  upgrades: { charcuteria: false, queseria: false },
  welcome: false,
  observations: '',
})

const formatDate = (day: string, time?: string) => {
  const parsed = new Date(`${day}T12:00:00`)
  const label = Number.isNaN(parsed.getTime())
    ? day
    : new Intl.DateTimeFormat('ca-ES', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(parsed)
  return time ? `${label} · ${time} h` : label
}

export default function TastingDraftPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const { data: session, status } = useSession()
  const formId = String(params?.id || '')
  const permissionsQuery = useSWR<UiPermissionsResponse>(
    status === 'authenticated' ? '/api/permissions/ui' : null,
    fetcher,
  )
  const canView = permissionsQuery.data?.map?.[TAST_MENU_PATH] === true
  const canManage = permissionsQuery.data?.edit?.[TAST_MENU_PATH] === true
  const enabled = status === 'authenticated' && canView && Boolean(formId)
  const query = useSWR<{ form: MenuTastingForm }>(
    enabled ? `/api/tast-menu/forms/${encodeURIComponent(formId)}` : null,
    fetcher,
  )
  const form = query.data?.form
  const catalog = form?.catalogSnapshot
  const [selection, setSelection] = useState<MenuTastingSelection | null>(null)
  const [saving, setSaving] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [linkBusy, setLinkBusy] = useState(false)
  const [publicUrl, setPublicUrl] = useState('')
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (status === 'loading') return
    if (!session?.user) router.replace('/login')
    else if (permissionsQuery.data && !canView) router.replace('/menu')
  }, [status, session?.user, permissionsQuery.data, canView, router])

  useEffect(() => {
    if (!catalog || selection) return
    const defaults = emptySelection(catalog)
    setSelection(form?.selection
      ? {
          ...defaults,
          ...form.selection,
          upgrades: { ...defaults.upgrades, ...form.selection.upgrades },
        }
      : defaults)
  }, [catalog, form?.selection, selection])

  useEffect(() => {
    if (!form?.publicToken || form.publicLinkActive !== true) {
      setPublicUrl('')
      return
    }
    setPublicUrl(`${window.location.origin}/tast-menu/${form.publicToken}`)
  }, [form?.publicToken, form?.publicLinkActive])

  const isFlexible = catalog?.menuCode === 'CB2' || catalog?.menuCode === 'CB4'
  const activeOption = useMemo(() => {
    if (!catalog || !selection) return undefined
    if (isFlexible) {
      return catalog.options.find((option) =>
        option.aperitivos === (selection.aperitivos.length <= 11 ? 11 : 14),
      ) ?? catalog.options[0]
    }
    return catalog.options[0]
  }, [catalog, selection, isFlexible])
  const maxAperitivos = catalog && activeOption
    ? (isFlexible ? Math.max(...catalog.options.map((option) => option.aperitivos)) : activeOption.aperitivos)
    : 0
  const maxStands = activeOption?.stands ?? 0
  const dishesComplete = Boolean(catalog && selection && selection.stands.every((standIndex) => {
    const dishes = catalog.stands[standIndex]?.dishes ?? []
    return dishes.length === 0 || dishes.includes(selection.dishes[String(standIndex)] || '')
  }))
  const selectionComplete = Boolean(
    selection
    && activeOption
    && selection.aperitivos.length === activeOption.aperitivos
    && selection.stands.length === activeOption.stands
    && dishesComplete,
  )
  const formCanEdit = form?.status === 'draft' || form?.status === 'submitted' || form?.status === 'under_review'

  const toggleAperitiu = (index: number) => {
    setMessage(null)
    setSelection((current) => {
      if (!current) return current
      const selected = current.aperitivos.includes(index)
      if (selected) {
        return { ...current, aperitivos: current.aperitivos.filter((item) => item !== index) }
      }
      if (current.aperitivos.length >= maxAperitivos) return current
      if (isFlexible && current.aperitivos.length === 11 && current.stands.length > 3) {
        setMessage({
          type: 'error',
          text: 'Per passar a 14 aperitius, primer cal desmarcar una paradeta i deixar-ne un màxim de 3.',
        })
        return current
      }
      return { ...current, aperitivos: [...current.aperitivos, index] }
    })
  }

  const toggleStand = (index: number) => {
    if (catalog?.fixedStands) return
    setMessage(null)
    setSelection((current) => {
      if (!current) return current
      const selected = current.stands.includes(index)
      if (!selected && current.stands.length >= maxStands) return current
      const stands = selected
        ? current.stands.filter((item) => item !== index)
        : [...current.stands, index]
      const dishes = { ...current.dishes }
      const upgrades = { ...current.upgrades }
      if (selected) {
        delete dishes[String(index)]
        const icon = catalog?.stands[index]?.icon
        if (icon === 'charcuteria' || icon === 'queseria') upgrades[icon] = false
      }
      return { ...current, stands, dishes, upgrades }
    })
  }

  const save = async (): Promise<boolean> => {
    if (!selection || !activeOption) return false
    setSaving(true)
    setMessage(null)
    try {
      const payload = { ...selection, optionId: activeOption.id }
      const response = await fetch(`/api/tast-menu/forms/${encodeURIComponent(formId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selection: payload }),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(String(json?.error || 'No s’ha pogut desar l’esborrany.'))
      setSelection(payload)
      setMessage({
        type: 'ok',
        text: json.selectionComplete
          ? 'Selecció completa i guardada.'
          : 'Esborrany guardat. Encara falten opcions per completar-lo.',
      })
      await query.mutate()
      return true
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'No s’ha pogut desar l’esborrany.',
      })
      return false
    } finally {
      setSaving(false)
    }
  }

  const downloadPdf = async (path: string, filename: string) => {
    const response = await fetch(path)
    if (!response.ok) {
      const json = await response.json().catch(() => ({}))
      throw new Error(String(json?.error || 'No s’ha pogut descarregar el PDF.'))
    }
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  const generatePdf = async () => {
    if (!selection || !selectionComplete) {
      setMessage({ type: 'error', text: 'Cal completar tota la selecció abans de generar el PDF.' })
      return
    }
    if (form?.status !== 'approved') {
      const saved = await save()
      if (!saved) return
    }
    setPdfBusy(true)
    setMessage(null)
    try {
      const response = await fetch(`/api/tast-menu/forms/${encodeURIComponent(formId)}/pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ welcome: selection.welcome }),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(String(json?.error || 'No s’ha pogut generar el PDF.'))
      await query.mutate()
      setMessage({ type: 'ok', text: 'Selecció autoritzada i PDF guardat correctament.' })
      await downloadPdf(String(json.downloadPath), String(json.document?.filename || 'tast-menu.pdf'))
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'No s’ha pogut generar el PDF.' })
    } finally {
      setPdfBusy(false)
    }
  }

  const downloadLatestPdf = async () => {
    if (!form?.latestPdf) return
    setPdfBusy(true)
    setMessage(null)
    try {
      await downloadPdf(
        `/api/tast-menu/forms/${encodeURIComponent(formId)}/pdf?documentId=${encodeURIComponent(form.latestPdf.id)}`,
        form.latestPdf.filename,
      )
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'No s’ha pogut descarregar el PDF.' })
    } finally {
      setPdfBusy(false)
    }
  }

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setMessage({ type: 'ok', text: 'Enllaç copiat. Ja el pots enviar als nuvis.' })
    } catch {
      setMessage({ type: 'error', text: 'No s’ha pogut copiar automàticament. Selecciona l’enllaç i copia’l manualment.' })
    }
  }

  const generateLink = async (regenerate = false) => {
    if (regenerate && !window.confirm('Regenerar l’enllaç? L’enllaç anterior deixarà de funcionar.')) return
    setLinkBusy(true)
    setMessage(null)
    try {
      const response = await fetch(`/api/tast-menu/forms/${encodeURIComponent(formId)}/link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: regenerate ? 'regenerate' : 'create' }),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(String(json?.error || 'No s’ha pogut crear l’enllaç.'))
      const url = new URL(String(json.path), window.location.origin).toString()
      setPublicUrl(url)
      await query.mutate()
      await copyLink(url)
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'No s’ha pogut crear l’enllaç.' })
    } finally {
      setLinkBusy(false)
    }
  }

  const deactivateLink = async () => {
    if (!window.confirm('Desactivar l’enllaç? Els nuvis ja no podran obrir-lo.')) return
    setLinkBusy(true)
    setMessage(null)
    try {
      const response = await fetch(`/api/tast-menu/forms/${encodeURIComponent(formId)}/link`, { method: 'DELETE' })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(String(json?.error || 'No s’ha pogut desactivar l’enllaç.'))
      setPublicUrl('')
      setMessage({ type: 'ok', text: 'L’enllaç ha quedat desactivat.' })
      await query.mutate()
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'No s’ha pogut desactivar l’enllaç.' })
    } finally {
      setLinkBusy(false)
    }
  }

  if (
    status === 'loading'
    || (status === 'authenticated' && !permissionsQuery.data && !permissionsQuery.error)
  ) {
    return <LoadingState text="Comprovant l’accés…" />
  }
  if (permissionsQuery.error) {
    return <ErrorState text={permissionsQuery.error.message} onBack={() => router.push('/menu')} />
  }
  if (!session?.user || !canView) return null
  if (query.error) return <ErrorState text={query.error.message} onBack={() => router.push('/menu/tast-menu')} />
  if (query.isLoading || !form) return <LoadingState text="Carregant l’esborrany…" />
  if (!catalog || !selection || !activeOption) {
    return <ErrorState text="Aquest esborrany no conté un catàleg vàlid." onBack={() => router.push('/menu/tast-menu')} />
  }

  return (
    <main className="w-full max-w-none space-y-5 p-3 sm:p-5 lg:px-6 xl:px-8">
      <header className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <Button type="button" variant="outline" size="icon" onClick={() => router.push('/menu/tast-menu')} aria-label="Tornar a Tast de menú">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">{form.menuCode}</Badge>
                <Badge variant="outline">Catàleg v{form.catalogVersion}</Badge>
                <Badge className={selectionComplete ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-100' : 'bg-slate-100 text-slate-700 hover:bg-slate-100'}>
                  {form.status === 'approved'
                    ? 'Autoritzat'
                    : form.status === 'under_review'
                      ? 'En revisió'
                      : form.status === 'submitted'
                        ? 'Rebut dels nuvis'
                        : selectionComplete
                          ? 'Selecció completa'
                          : 'Esborrany intern'}
                </Badge>
              </div>
              <h1 className="truncate text-2xl font-semibold text-slate-950">{form.eventName}</h1>
              <p className="mt-1 text-base text-slate-600">
                {[form.eventCode, form.service].filter(Boolean).join(' · ')}
              </p>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
                <span>{formatDate(form.tastingDate, form.tastingTime)}</span>
                {form.location ? <span>{form.location}</span> : null}
                {form.pax != null ? <span>{form.pax} pax</span> : null}
              </div>
            </div>
          </div>
          <Button type="button" onClick={() => void save()} disabled={saving || !canManage || !formCanEdit} className="bg-amber-600 text-white hover:bg-amber-700">
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            {form.status === 'submitted' || form.status === 'under_review' ? 'Guardar correccions' : 'Desar esborrany'}
          </Button>
        </div>
      </header>

      <section className="rounded-3xl border border-sky-200 bg-sky-50 p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Link2 className="h-5 w-5 text-sky-700" />
              <h2 className="text-lg font-semibold text-slate-950">Enllaç per als nuvis</h2>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              Accés individual al formulari públic. No necessita usuari ni contrasenya.
            </p>
            <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border border-violet-200 bg-white/70 px-3 py-2.5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={selection.welcome}
                disabled={!canManage || !formCanEdit}
                onChange={(event) => setSelection((current) => current
                  ? { ...current, welcome: event.target.checked }
                  : current)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-violet-700"
              />
              <span>
                <strong className="block text-slate-900">Incloure copa de benvinguda al PDF</strong>
                Llimonada natural, aigua mineral i cerveses. Aquesta decisió només la pren Cal Blay.
              </span>
            </label>
          </div>
          {!publicUrl ? (
            <Button type="button" onClick={() => void generateLink()} disabled={!canManage || linkBusy || form.status === 'submitted'} className="bg-sky-700 text-white hover:bg-sky-800">
              {linkBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Link2 className="mr-2 h-4 w-4" />}
              Generar i copiar enllaç
            </Button>
          ) : null}
        </div>

        {publicUrl ? (
          <div className="mt-4 space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input value={publicUrl} readOnly aria-label="Enllaç públic per als nuvis" className="bg-white" onFocus={(event) => event.currentTarget.select()} />
              <Button type="button" variant="outline" onClick={() => void copyLink(publicUrl)} disabled={linkBusy}>
                <Copy className="mr-2 h-4 w-4" /> Copiar
              </Button>
              <Button type="button" variant="outline" onClick={() => window.open(publicUrl, '_blank', 'noopener,noreferrer')} disabled={linkBusy}>
                <ExternalLink className="mr-2 h-4 w-4" /> Previsualitzar
              </Button>
            </div>
            {!form.submittedAt && form.status !== 'approved' ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => void generateLink(true)} disabled={!canManage || linkBusy}>
                  <RotateCw className="mr-2 h-4 w-4" /> Regenerar
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => void deactivateLink()} disabled={!canManage || linkBusy} className="text-red-700 hover:bg-red-50 hover:text-red-800">
                  Desactivar enllaç
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className={cn(
        'rounded-3xl border p-4 shadow-sm sm:p-5',
        form.status === 'approved'
          ? 'border-emerald-200 bg-emerald-50'
          : 'border-violet-200 bg-violet-50',
      )}>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <FileCheck2 className={cn('h-5 w-5', form.status === 'approved' ? 'text-emerald-700' : 'text-violet-700')} />
              <h2 className="text-lg font-semibold text-slate-950">Revisió i PDF</h2>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {form.status === 'approved'
                ? 'La selecció està autoritzada i el document queda guardat a la carpeta virtual del formulari.'
                : form.status === 'submitted' || form.status === 'under_review'
                  ? 'Revisa la selecció rebuda, corregeix-la si cal i autoritza el document definitiu.'
                  : 'Completa i guarda la selecció abans d’autoritzar el document.'}
            </p>
            {form.latestPdf ? (
              <p className="mt-2 text-sm font-medium text-slate-700">Últim document: {form.latestPdf.filename}</p>
            ) : null}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            {form.latestPdf ? (
              <Button type="button" variant="outline" onClick={() => void downloadLatestPdf()} disabled={pdfBusy}>
                {pdfBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}
                Descarregar PDF
              </Button>
            ) : null}
            <Button type="button" onClick={() => void generatePdf()} disabled={!canManage || !selectionComplete || saving || pdfBusy} className="bg-violet-700 text-white hover:bg-violet-800">
              {pdfBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileCheck2 className="mr-2 h-4 w-4" />}
              {form.status === 'approved' ? 'Regenerar PDF' : 'Autoritzar i generar PDF'}
            </Button>
          </div>
        </div>
      </section>

      {message ? (
        <div className={cn(
          'flex items-start gap-2 rounded-2xl border px-4 py-3 text-sm',
          message.type === 'ok'
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
            : 'border-red-200 bg-red-50 text-red-800',
        )}>
          {message.type === 'ok' ? <Check className="mt-0.5 h-4 w-4 shrink-0" /> : <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />}
          {message.text}
        </div>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-3">
        <ProgressCard label="Aperitius" value={selection.aperitivos.length} target={activeOption.aperitivos} />
        <ProgressCard label="Paradetes" value={selection.stands.length} target={activeOption.stands} locked={catalog.fixedStands} />
        <div className={cn(
          'rounded-2xl border p-4 shadow-sm',
          selectionComplete ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50',
        )}>
          <p className="text-sm font-semibold uppercase tracking-wide text-slate-600">Estat</p>
          <p className="mt-2 text-lg font-semibold text-slate-950">
            {selectionComplete ? 'Llest per al següent pas' : 'Selecció pendent'}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {isFlexible
              ? `Modalitat automàtica: ${activeOption.label}`
              : activeOption.label}
          </p>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-4">
          <h2 className="text-xl font-semibold text-slate-950">Aperitius</h2>
          <p className="mt-1 text-base text-slate-600">
            {isFlexible
              ? 'Escolliu 11 aperitius i 4 paradetes, o 14 aperitius i 3 paradetes. La modalitat s’ajusta automàticament.'
              : `Escolliu ${activeOption.aperitivos} aperitius.`}
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {catalog.aperitivos.map((lines, index) => {
            const checked = selection.aperitivos.includes(index)
            const limitReached = !checked && selection.aperitivos.length >= maxAperitivos
            return (
              <label
                key={`aperitiu-${index}`}
                className={cn(
                  'flex min-h-24 cursor-pointer items-start gap-3 rounded-2xl border p-4 transition',
                  checked
                    ? 'border-amber-500 bg-amber-50 ring-1 ring-amber-500'
                    : 'border-slate-200 bg-white hover:border-amber-300 hover:bg-amber-50/40',
                  limitReached && 'cursor-not-allowed opacity-50',
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!canManage || !formCanEdit || limitReached}
                  onChange={() => toggleAperitiu(index)}
                  className="mt-1 h-5 w-5 shrink-0 rounded border-slate-300 accent-amber-600"
                />
                <span>
                  <strong className="block text-base font-semibold text-slate-900">{lines[0]}</strong>
                  {lines.slice(1).filter(Boolean).map((line) => (
                    <span key={line} className="mt-1 block text-sm text-slate-600">{line}</span>
                  ))}
                </span>
              </label>
            )
          })}
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold text-slate-950">Paradetes gastronòmiques</h2>
            {catalog.fixedStands ? (
              <Badge variant="outline" className="gap-1 bg-slate-50">
                <LockKeyhole className="h-3.5 w-3.5" /> Incloses i fixes
              </Badge>
            ) : null}
          </div>
          <p className="mt-1 text-base text-slate-600">
            {catalog.fixedStands
              ? 'Aquest menú inclou totes les paradetes; no es poden desmarcar.'
              : `Escolliu ${maxStands} paradetes per a aquesta modalitat.`}
          </p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {catalog.stands.map((stand, index) => {
            const checked = selection.stands.includes(index)
            const limitReached = !checked && selection.stands.length >= maxStands
            const upgradeKey = stand.icon === 'charcuteria' || stand.icon === 'queseria'
              ? stand.icon
              : null
            return (
              <article key={`${stand.title}-${index}`} className={cn(
                'overflow-hidden rounded-2xl border transition',
                checked ? 'border-amber-500 ring-1 ring-amber-500' : 'border-slate-200',
              )}>
                <label className={cn(
                  'flex cursor-pointer items-start gap-3 p-4',
                  checked ? 'bg-amber-50' : 'bg-white hover:bg-slate-50',
                  (catalog.fixedStands || limitReached) && 'cursor-default',
                  limitReached && 'opacity-50',
                )}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!canManage || !formCanEdit || catalog.fixedStands || limitReached}
                    onChange={() => toggleStand(index)}
                    className="mt-1 h-5 w-5 shrink-0 rounded border-slate-300 accent-amber-600"
                  />
                  <span className="min-w-0">
                    <strong className="block text-base font-semibold text-slate-950">{stand.title}</strong>
                    {stand.lines.map((lines, lineIndex) => (
                      <span key={`${index}-${lineIndex}`} className="mt-1 block text-sm text-slate-600">
                        {lines.filter(Boolean).join(' · ')}
                      </span>
                    ))}
                    {stand.note ? <em className="mt-2 block text-sm text-amber-800">{stand.note}</em> : null}
                  </span>
                </label>

                {checked && upgradeKey ? (
                  <label className="flex cursor-pointer items-start gap-3 border-t border-amber-200 bg-amber-50/60 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selection.upgrades[upgradeKey]}
                      disabled={!canManage || !formCanEdit}
                      onChange={(event) => setSelection((current) => current
                        ? { ...current, upgrades: { ...current.upgrades, [upgradeKey]: event.target.checked } }
                        : current)}
                      className="mt-1 h-5 w-5 rounded border-slate-300 accent-amber-600"
                    />
                    <span className="text-sm text-slate-700">
                      <strong className="flex items-center gap-1 text-slate-900">
                        <Sparkles className="h-4 w-4 text-amber-600" />
                        {upgradeKey === 'charcuteria' ? 'Millorar a pernil ibèric de gla' : 'Millorar a formatges Xerigots'}
                      </strong>
                      {upgradeKey === 'charcuteria' ? 'Suplement de +250 € (import total)' : 'Suplement de +2,50 € per persona'}
                    </span>
                  </label>
                ) : null}

                {checked && stand.dishes.length > 0 ? (
                  <div className="border-t border-slate-200 bg-slate-50 p-4">
                    <p className="mb-3 text-sm font-semibold text-slate-800">Escolliu un plat</p>
                    <div className="space-y-2">
                      {stand.dishes.map((dish) => (
                        <label key={dish} className="flex cursor-pointer items-start gap-3 rounded-xl bg-white px-3 py-2.5 ring-1 ring-slate-200">
                          <input
                            type="radio"
                            name={`dish-${index}`}
                            checked={selection.dishes[String(index)] === dish}
                            disabled={!canManage || !formCanEdit}
                            onChange={() => setSelection((current) => current
                              ? { ...current, dishes: { ...current.dishes, [String(index)]: dish } }
                              : current)}
                            className="mt-1 h-4 w-4 accent-amber-600"
                          />
                          <span className="text-sm text-slate-700">{dish}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ) : null}
              </article>
            )
          })}
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-xl font-semibold text-slate-950">Observacions</h2>
        <p className="mt-1 text-base text-slate-600">Al·lèrgies, intoleràncies, preferències o qualsevol detall que calgui revisar.</p>
        <Textarea
          value={selection.observations}
          disabled={!canManage || !formCanEdit}
          onChange={(event) => setSelection((current) => current ? { ...current, observations: event.target.value } : current)}
          placeholder="Escriviu aquí les observacions…"
          className="mt-4 min-h-36 text-base"
          maxLength={5000}
        />
      </section>

      <div className="sticky bottom-3 z-10 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-sm text-slate-600">
          <UtensilsCrossed className="h-4 w-4 text-amber-600" />
          {selectionComplete ? 'La selecció compleix totes les regles del menú.' : 'Pots desar ara i continuar completant-la més endavant.'}
        </div>
        <Button type="button" onClick={() => void save()} disabled={saving || !canManage || !formCanEdit} className="bg-amber-600 text-white hover:bg-amber-700">
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          {form.status === 'submitted' || form.status === 'under_review' ? 'Guardar correccions' : 'Desar esborrany'}
        </Button>
      </div>
    </main>
  )
}

function ProgressCard({
  label,
  value,
  target,
  locked = false,
}: {
  label: string
  value: number
  target: number
  locked?: boolean
}) {
  const complete = value === target
  return (
    <div className={cn(
      'rounded-2xl border bg-white p-4 shadow-sm',
      complete ? 'border-emerald-200' : 'border-slate-200',
    )}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-slate-600">{label}</p>
        {locked ? <LockKeyhole className="h-4 w-4 text-slate-400" /> : null}
      </div>
      <p className="mt-2 text-3xl font-semibold text-slate-950">{value} <span className="text-lg text-slate-400">/ {target}</span></p>
    </div>
  )
}

function LoadingState({ text }: { text: string }) {
  return (
    <main className="flex min-h-[50vh] items-center justify-center p-6 text-slate-600">
      <Loader2 className="mr-2 h-5 w-5 animate-spin" />
      {text}
    </main>
  )
}

function ErrorState({ text, onBack }: { text: string; onBack: () => void }) {
  return (
    <main className="mx-auto max-w-2xl p-6">
      <div className="rounded-3xl border border-red-200 bg-red-50 p-6 text-red-800">
        <CircleAlert className="mb-3 h-6 w-6" />
        <p>{text}</p>
        <Button type="button" variant="outline" onClick={onBack} className="mt-5">
          <ArrowLeft className="mr-2 h-4 w-4" /> Tornar
        </Button>
      </div>
    </main>
  )
}
