'use client'

import { useEffect, useMemo, useState } from 'react'
import Image from 'next/image'
import { useParams } from 'next/navigation'
import useSWR from 'swr'
import {
  Check,
  CheckCircle2,
  CircleAlert,
  Loader2,
  LockKeyhole,
  Send,
  Sparkles,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type {
  MenuTastingCatalogSnapshot,
  MenuTastingSelection,
} from '@/lib/tastMenu/types'

type PublicTastingForm = {
  eventName: string
  eventCode: string
  tastingDate: string
  tastingTime: string
  location: string
  menuCode: string
  catalogVersion: number
  catalogSnapshot: MenuTastingCatalogSnapshot
  selection: MenuTastingSelection | null
  status: string
  submittedAt: string | null
}

const fetcher = async (url: string) => {
  const response = await fetch(url, { cache: 'no-store' })
  const json = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(String(json?.error || 'No s’ha pogut obrir el formulari.'))
  return json
}

const initialSelection = (
  catalog: MenuTastingCatalogSnapshot,
  saved: MenuTastingSelection | null,
): MenuTastingSelection => ({
  optionId: saved?.optionId || catalog.options[0]?.id || '',
  aperitivos: saved?.aperitivos ?? [],
  stands: catalog.fixedStands
    ? catalog.stands.map((_, index) => index)
    : saved?.stands ?? [],
  dishes: saved?.dishes ?? {},
  upgrades: {
    charcuteria: saved?.upgrades?.charcuteria === true,
    queseria: saved?.upgrades?.queseria === true,
  },
  welcome: false,
  observations: saved?.observations ?? '',
})

const formatDate = (day: string) => {
  const parsed = new Date(`${day}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) return day
  return new Intl.DateTimeFormat('ca-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsed)
}

export default function PublicTastingPage() {
  const params = useParams<{ token: string }>()
  const token = String(params?.token || '')
  const query = useSWR<{ form: PublicTastingForm }>(
    token ? `/api/tast-menu/public/${encodeURIComponent(token)}` : null,
    fetcher,
  )
  const form = query.data?.form
  const catalog = form?.catalogSnapshot
  const [selection, setSelection] = useState<MenuTastingSelection | null>(null)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!catalog || selection) return
    setSelection(initialSelection(catalog, form.selection))
    setSent(form.status === 'submitted' || form.status === 'approved')
  }, [catalog, form?.selection, form?.status, selection])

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
  const complete = Boolean(
    selection
    && activeOption
    && selection.aperitivos.length === activeOption.aperitivos
    && selection.stands.length === activeOption.stands
    && dishesComplete,
  )

  const toggleAperitiu = (index: number) => {
    setMessage('')
    setSelection((current) => {
      if (!current) return current
      if (current.aperitivos.includes(index)) {
        return { ...current, aperitivos: current.aperitivos.filter((item) => item !== index) }
      }
      if (current.aperitivos.length >= maxAperitivos) return current
      if (isFlexible && current.aperitivos.length === 11 && current.stands.length > 3) {
        setMessage('Per escollir 14 aperitius, primer desmarqueu una paradeta i deixeu-ne un màxim de 3.')
        return current
      }
      return { ...current, aperitivos: [...current.aperitivos, index] }
    })
  }

  const toggleStand = (index: number) => {
    if (catalog?.fixedStands) return
    setMessage('')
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

  const submit = async () => {
    if (!selection || !activeOption || !complete) return
    if (!window.confirm('Voleu enviar aquesta selecció a Cal Blay?')) return
    setSending(true)
    setMessage('')
    try {
      const response = await fetch(`/api/tast-menu/public/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selection: { ...selection, optionId: activeOption.id } }),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(String(json?.error || 'No s’ha pogut enviar la selecció.'))
      setSent(true)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No s’ha pogut enviar la selecció.')
    } finally {
      setSending(false)
    }
  }

  if (query.isLoading || !form) {
    if (query.error) return <PublicError text={query.error.message} />
    return <PublicLoading />
  }
  if (!catalog || !selection || !activeOption) {
    return <PublicError text="Aquest formulari no conté un catàleg vàlid." />
  }
  if (sent) return <SubmittedState form={form} />

  return (
    <main className="mx-auto w-full max-w-6xl pb-32 sm:px-5 sm:py-8 sm:pb-10">
      <header className="overflow-hidden bg-slate-950 text-white shadow-xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4 sm:px-7">
          <Image src="/logo.png" alt="Cal Blay" width={112} height={46} priority className="brightness-0 invert" />
          <Badge className="bg-amber-400 text-slate-950 hover:bg-amber-400">{form.menuCode}</Badge>
        </div>
        <div className="px-5 py-7 sm:px-8 sm:py-10">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-amber-300">Tast de menú</p>
          <h1 className="mt-3 break-words text-3xl font-semibold leading-tight sm:text-4xl">{form.eventName}</h1>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-base text-slate-300">
            <span>{formatDate(form.tastingDate)}{form.tastingTime ? ` · ${form.tastingTime} h` : ''}</span>
            {form.location ? <span>{form.location}</span> : null}
          </div>
          <p className="mt-6 max-w-3xl text-base leading-relaxed text-slate-200">
            Escolliu les opcions del vostre aperitiu. Podeu revisar tota la selecció abans d’enviar-la definitivament a Cal Blay.
          </p>
        </div>
      </header>

      <section className="sticky top-0 z-20 grid grid-cols-2 gap-2 border-y border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur sm:top-3 sm:mt-4 sm:grid-cols-[1fr_1fr_auto] sm:rounded-2xl sm:border-x">
        <Counter label="Aperitius" value={selection.aperitivos.length} target={activeOption.aperitivos} />
        <Counter label="Paradetes" value={selection.stands.length} target={activeOption.stands} />
        <div className="col-span-2 flex items-center justify-center rounded-xl bg-slate-100 px-4 py-2 text-center text-sm font-semibold text-slate-700 sm:col-span-1">
          {complete ? '✓ Selecció completa' : 'Selecció pendent'}
        </div>
      </section>

      {message ? (
        <div className="mx-3 mt-4 flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:mx-0">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {message}
        </div>
      ) : null}

      <section className="mx-3 mt-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:mx-0 sm:mt-5 sm:p-6">
        <h2 className="text-2xl font-semibold text-slate-950">Escolliu els aperitius</h2>
        <p className="mt-2 text-base leading-relaxed text-slate-600">
          {isFlexible
            ? 'Podeu escollir 11 aperitius i 4 paradetes, o 14 aperitius i 3 paradetes. La combinació s’ajusta automàticament.'
            : `Marqueu ${activeOption.aperitivos} aperitius del vostre menú.`}
        </p>
        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {catalog.aperitivos.map((lines, index) => {
            const checked = selection.aperitivos.includes(index)
            const limited = !checked && selection.aperitivos.length >= maxAperitivos
            return (
              <label key={`aperitiu-${index}`} className={cn(
                'flex min-h-28 cursor-pointer touch-manipulation select-none items-start gap-3 rounded-2xl border p-4 transition active:scale-[0.99]',
                checked ? 'border-amber-500 bg-amber-50 ring-1 ring-amber-500' : 'border-slate-200 hover:border-amber-300',
                limited && 'cursor-not-allowed opacity-45',
              )}>
                <input type="checkbox" checked={checked} disabled={limited} onChange={() => toggleAperitiu(index)} className="mt-0.5 h-6 w-6 shrink-0 accent-amber-600" />
                <span>
                  <strong className="block text-base text-slate-950">{lines[0]}</strong>
                  {lines.slice(1).filter(Boolean).map((line) => <span key={line} className="mt-1 block text-sm text-slate-600">{line}</span>)}
                </span>
              </label>
            )
          })}
        </div>
      </section>

      <section className="mx-3 mt-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:mx-0 sm:mt-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-2xl font-semibold text-slate-950">Paradetes gastronòmiques</h2>
          {catalog.fixedStands ? <Badge variant="outline" className="gap-1"><LockKeyhole className="h-3.5 w-3.5" /> Incloses</Badge> : null}
        </div>
        <p className="mt-2 text-base text-slate-600">
          {catalog.fixedStands ? 'Les cinc paradetes ja estan incloses en aquest menú.' : `Escolliu ${maxStands} paradetes.`}
        </p>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          {catalog.stands.map((stand, index) => {
            const checked = selection.stands.includes(index)
            const limited = !checked && selection.stands.length >= maxStands
            const upgradeKey = stand.icon === 'charcuteria' || stand.icon === 'queseria' ? stand.icon : null
            return (
              <article key={`${stand.title}-${index}`} className={cn('overflow-hidden rounded-2xl border', checked ? 'border-amber-500 ring-1 ring-amber-500' : 'border-slate-200')}>
                <label className={cn('flex min-h-28 cursor-pointer touch-manipulation select-none items-start gap-3 p-4 active:bg-amber-50', checked ? 'bg-amber-50' : 'bg-white', limited && 'opacity-45')}>
                  <input type="checkbox" checked={checked} disabled={catalog.fixedStands || limited} onChange={() => toggleStand(index)} className="mt-0.5 h-6 w-6 shrink-0 accent-amber-600" />
                  <span>
                    <strong className="block text-base text-slate-950">{stand.title}</strong>
                    {stand.lines.map((lines, lineIndex) => <span key={`${index}-${lineIndex}`} className="mt-1 block text-sm text-slate-600">{lines.filter(Boolean).join(' · ')}</span>)}
                    {stand.note ? <em className="mt-2 block text-sm text-amber-800">{stand.note}</em> : null}
                  </span>
                </label>

                {checked && upgradeKey ? (
                  <label className="flex min-h-16 cursor-pointer touch-manipulation select-none items-start gap-3 border-t border-amber-200 bg-amber-50/60 p-4 active:bg-amber-100">
                    <input
                      type="checkbox"
                      checked={selection.upgrades[upgradeKey]}
                      onChange={(event) => setSelection((current) => current ? { ...current, upgrades: { ...current.upgrades, [upgradeKey]: event.target.checked } } : current)}
                      className="mt-0.5 h-6 w-6 shrink-0 accent-amber-600"
                    />
                    <span className="text-sm text-slate-700">
                      <strong className="flex items-center gap-1 text-slate-950"><Sparkles className="h-4 w-4 text-amber-600" />{upgradeKey === 'charcuteria' ? 'Pernil ibèric de gla' : 'Formatges Xerigots'}</strong>
                      {upgradeKey === 'charcuteria' ? '+250 € d’import total' : '+2,50 € per persona'}
                    </span>
                  </label>
                ) : null}

                {checked && stand.dishes.length > 0 ? (
                  <div className="border-t border-slate-200 bg-slate-50 p-4">
                    <p className="mb-3 text-base font-semibold text-slate-900">Escolliu un plat</p>
                    <div className="space-y-2">
                      {stand.dishes.map((dish) => (
                        <label key={dish} className="flex min-h-14 cursor-pointer touch-manipulation select-none items-start gap-3 rounded-xl bg-white p-3 ring-1 ring-slate-200 active:bg-amber-50">
                          <input type="radio" name={`dish-${index}`} checked={selection.dishes[String(index)] === dish} onChange={() => setSelection((current) => current ? { ...current, dishes: { ...current.dishes, [String(index)]: dish } } : current)} className="mt-0.5 h-5 w-5 shrink-0 accent-amber-600" />
                          <span className="text-base leading-snug text-slate-700">{dish}</span>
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

      <section className="mx-3 mt-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:mx-0 sm:mt-5 sm:p-6">
        <h2 className="text-2xl font-semibold text-slate-950">Observacions</h2>
        <p className="mt-2 text-base text-slate-600">Indiqueu-nos al·lèrgies, intoleràncies o qualsevol detall que vulgueu comentar.</p>
        <Textarea value={selection.observations} onChange={(event) => setSelection((current) => current ? { ...current, observations: event.target.value } : current)} maxLength={5000} className="mt-4 min-h-36 text-base" placeholder="Escriviu aquí les observacions…" />
      </section>

      <section className="mx-3 mt-4 rounded-3xl bg-slate-950 p-5 text-white shadow-xl sm:mx-0 sm:mt-5 sm:p-7">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold">Reviseu la selecció abans d’enviar</h2>
            <p className="mt-2 text-base text-slate-300">
              {complete ? 'Tot està complet. En enviar, Cal Blay rebrà la vostra selecció.' : 'Encara falten opcions obligatòries per completar.'}
            </p>
          </div>
          <Button type="button" onClick={() => void submit()} disabled={!complete || sending} className="hidden min-h-12 bg-amber-400 px-6 text-slate-950 hover:bg-amber-300 disabled:bg-slate-700 disabled:text-slate-400 sm:inline-flex">
            {sending ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Send className="mr-2 h-5 w-5" />}
            Enviar selecció
          </Button>
        </div>
      </section>

      <div
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-3 pt-3 shadow-[0_-8px_24px_rgba(15,23,42,0.12)] backdrop-blur sm:hidden"
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        <Button
          type="button"
          onClick={() => void submit()}
          disabled={!complete || sending}
          className="min-h-12 w-full touch-manipulation bg-amber-500 text-base font-semibold text-slate-950 hover:bg-amber-400 disabled:bg-slate-200 disabled:text-slate-500"
        >
          {sending ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Send className="mr-2 h-5 w-5" />}
          {complete ? 'Enviar selecció' : 'Completa les opcions per enviar'}
        </Button>
      </div>
    </main>
  )
}

function Counter({ label, value, target }: { label: string; value: number; target: number }) {
  return (
    <div className="rounded-xl bg-slate-50 px-4 py-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="text-xl font-semibold text-slate-950">{value} <span className="text-sm text-slate-400">/ {target}</span></p>
    </div>
  )
}

function PublicLoading() {
  return <main className="flex min-h-[100dvh] items-center justify-center text-slate-600"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Carregant el vostre formulari…</main>
}

function PublicError({ text }: { text: string }) {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center px-4">
      <div className="w-full max-w-lg rounded-3xl border border-red-200 bg-white p-7 text-center shadow-lg">
        <CircleAlert className="mx-auto h-10 w-10 text-red-500" />
        <h1 className="mt-4 text-2xl font-semibold text-slate-950">No podem obrir el formulari</h1>
        <p className="mt-3 text-base text-slate-600">{text}</p>
        <p className="mt-2 text-sm text-slate-500">Contacteu amb el vostre comercial de Cal Blay per obtenir un enllaç nou.</p>
      </div>
    </main>
  )
}

function SubmittedState({ form }: { form: PublicTastingForm }) {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center px-4 py-10">
      <div className="w-full max-w-xl rounded-3xl bg-white p-7 text-center shadow-xl sm:p-10">
        <Image src="/logo.png" alt="Cal Blay" width={140} height={58} priority className="mx-auto" />
        <CheckCircle2 className="mx-auto mt-8 h-14 w-14 text-emerald-500" />
        <h1 className="mt-5 text-3xl font-semibold text-slate-950">Selecció enviada</h1>
        <p className="mt-3 text-lg text-slate-700">Gràcies, {form.eventName}.</p>
        <p className="mt-3 text-base leading-relaxed text-slate-600">Cal Blay revisarà la vostra selecció i es posarà en contacte amb vosaltres si cal confirmar algun detall.</p>
        {form.eventCode ? <p className="mt-6 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-600">Referència: <strong>{form.eventCode}</strong></p> : null}
        <div className="mt-6 flex items-center justify-center gap-2 text-sm text-emerald-700"><Check className="h-4 w-4" /> Enviament registrat correctament</div>
      </div>
    </main>
  )
}
