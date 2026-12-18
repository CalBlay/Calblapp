'use client'

import { useEffect, useMemo, useState } from 'react'
import ExportMenu from '@/components/export/ExportMenu'
import { loadXlsx } from '@/lib/loadXlsx'
import { printBrandedHtmlInNewWindow } from '@/lib/exportBranding'

type Status = 'available' | 'quote' | 'provisional' | 'occupied'
type Scope = 'own' | 'external' | 'all'
type MatchMode = 'any' | 'all' | 'minimum'
type Finca = { id: string; name: string; ln: string; isOwn: boolean }
type DayFinca = Finca & { status: Status; eventCount: number }
type AvailabilityDay = { date: string; weekday: number; fincas: DayFinca[] }

const STATUS_META: Record<Status, { label: string; className: string }> = {
  available: { label: 'Disponible', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  quote: { label: 'Pressupost', className: 'bg-yellow-50 text-yellow-800 border-yellow-200' },
  provisional: { label: 'Prereserva', className: 'bg-orange-50 text-orange-800 border-orange-200' },
  occupied: { label: 'Ocupat', className: 'bg-rose-50 text-rose-800 border-rose-200' },
}

const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

const escapeHtml = (value: unknown) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')

export default function SpacesAvailabilityView() {
  const today = useMemo(() => new Date(), [])
  const defaultEnd = useMemo(() => {
    const date = new Date(today)
    date.setMonth(date.getMonth() + 6)
    return date
  }, [today])
  const [start, setStart] = useState(iso(today))
  const [end, setEnd] = useState(iso(defaultEnd))
  const [scope, setScope] = useState<Scope>('own')
  const [businessLine, setBusinessLine] = useState('all')
  const [centerSearch, setCenterSearch] = useState('')
  const [selected, setSelected] = useState<string[] | null>(null)
  const [weekdays, setWeekdays] = useState<number[]>([0, 6])
  const [mode, setMode] = useState<MatchMode>('any')
  const [minimum, setMinimum] = useState(1)
  const [fincas, setFincas] = useState<Finca[]>([])
  const [days, setDays] = useState<AvailabilityDay[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      setLoading(true)
      setError('')
      try {
        const response = await fetch(`/api/spaces/availability?start=${start}&end=${end}`, {
          signal: controller.signal,
          cache: 'no-store',
        })
        const json = await response.json()
        if (!response.ok) throw new Error(json?.error || 'No s’ha pogut calcular la disponibilitat.')
        setFincas(Array.isArray(json.fincas) ? json.fincas : [])
        setDays(Array.isArray(json.days) ? json.days : [])
      } catch (loadError) {
        if ((loadError as Error).name !== 'AbortError') {
          setError(loadError instanceof Error ? loadError.message : 'Error carregant la disponibilitat.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [end, start])

  const businessLines = useMemo(
    () => Array.from(new Set(fincas.map((finca) => finca.ln).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'ca', { sensitivity: 'base' })),
    [fincas]
  )
  const scopedFincas = useMemo(() => fincas.filter((finca) => {
    if (scope !== 'all' && finca.isOwn !== (scope === 'own')) return false
    return businessLine === 'all' || finca.ln === businessLine
  }), [businessLine, fincas, scope])
  const listedFincas = useMemo(() => {
    const needle = centerSearch.trim().toLocaleLowerCase('ca')
    return needle
      ? scopedFincas.filter((finca) => `${finca.name} ${finca.ln}`.toLocaleLowerCase('ca').includes(needle))
      : scopedFincas
  }, [centerSearch, scopedFincas])
  const selectedIds = useMemo(
    () => new Set(selected === null ? scopedFincas.map((finca) => finca.id) : selected),
    [scopedFincas, selected]
  )
  const visibleDays = useMemo(() => days.flatMap((day) => {
    if (!weekdays.includes(day.weekday)) return []
    const candidates = day.fincas.filter((finca) => selectedIds.has(finca.id))
    const availableCount = candidates.filter((finca) => finca.status === 'available').length
    const matches = mode === 'all'
      ? candidates.length > 0 && availableCount === candidates.length
      : mode === 'minimum'
        ? candidates.length > 0 && availableCount >= Math.min(minimum, candidates.length)
        : availableCount > 0
    return matches ? [{ ...day, fincas: candidates, availableCount }] : []
  }), [days, minimum, mode, selectedIds, weekdays])

  const selectedFincas = useMemo(
    () => scopedFincas.filter((finca) => selectedIds.has(finca.id)),
    [scopedFincas, selectedIds]
  )
  const exportRows = useMemo(() => visibleDays.map((day) => {
    const row: Record<string, string | number> = {
      Data: new Date(`${day.date}T12:00:00`).toLocaleDateString('ca-ES'),
      Dia: new Date(`${day.date}T12:00:00`).toLocaleDateString('ca-ES', { weekday: 'long' }),
      'Centres disponibles': day.availableCount,
      'Centres analitzats': day.fincas.length,
    }
    selectedFincas.forEach((finca) => {
      const status = day.fincas.find((item) => item.id === finca.id)?.status || 'available'
      row[finca.name] = STATUS_META[status].label
    })
    return row
  }), [selectedFincas, visibleDays])

  const exportExcel = async () => {
    const XLSX = await loadXlsx()
    const sheet = XLSX.utils.json_to_sheet(exportRows)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, sheet, 'Disponibilitat')
    XLSX.writeFile(workbook, `disponibilitat-espais-${start}-${end}.xlsx`)
  }

  const buildPrintHtml = (compact: boolean) => {
    const headers = ['Data', 'Resum', ...selectedFincas.map((finca) => finca.name)]
    const body = visibleDays.map((day) => {
      const cells = selectedFincas.map((finca) => {
        const status = day.fincas.find((item) => item.id === finca.id)?.status || 'available'
        return `<td class="${status}">${escapeHtml(STATUS_META[status].label)}</td>`
      }).join('')
      const date = new Date(`${day.date}T12:00:00`).toLocaleDateString('ca-ES', {
        weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric',
      })
      return `<tr><td>${escapeHtml(date)}</td><td>${day.availableCount} de ${day.fincas.length} lliures</td>${cells}</tr>`
    }).join('')
    return `<!doctype html><html><head><meta charset="utf-8"><title>Disponibilitat d'espais</title><style>
      body{font-family:Arial,sans-serif;color:#0f172a;margin:24px} h1{font-size:22px;margin:0 0 6px} .meta{color:#475569;font-size:12px;margin-bottom:18px}
      table{width:100%;border-collapse:collapse;font-size:${compact ? '10px' : '11px'}} th,td{border:1px solid #cbd5e1;padding:${compact ? '5px' : '8px'};text-align:left} th{background:#f1f5f9}.available{background:#ecfdf5;color:#065f46}.quote{background:#fefce8;color:#854d0e}.provisional{background:#fff7ed;color:#9a3412}.occupied{background:#fff1f2;color:#9f1239}
      @page{size:landscape;margin:12mm}
    </style></head><body><h1>Disponibilitat d'espais</h1><div class="meta">${escapeHtml(start)} — ${escapeHtml(end)} · ${escapeHtml(businessLine === 'all' ? 'Totes les línies de negoci' : businessLine)} · ${visibleDays.length} dates</div><table><thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></body></html>`
  }

  const exportItems = [
    { label: 'Excel (.xlsx)', onClick: exportExcel, disabled: exportRows.length === 0 },
    { label: 'PDF (vista)', onClick: () => printBrandedHtmlInNewWindow(buildPrintHtml(false)), disabled: visibleDays.length === 0 },
    { label: 'PDF (taula)', onClick: () => printBrandedHtmlInNewWindow(buildPrintHtml(true)), disabled: visibleDays.length === 0 },
  ]

  const toggleFinca = (id: string) => {
    const base = selected === null ? scopedFincas.map((finca) => finca.id) : selected
    setSelected(base.includes(id) ? base.filter((value) => value !== id) : [...base, id])
  }

  const changeScope = (next: Scope) => {
    setScope(next)
    setBusinessLine('all')
    setSelected(null)
    setCenterSearch('')
  }

  const changeBusinessLine = (next: string) => {
    setBusinessLine(next)
    setSelected(null)
    setCenterSearch('')
  }

  return (
    <div className="mx-2 mt-4 space-y-4 sm:mx-4">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 bg-gradient-to-r from-slate-50 to-emerald-50 px-4 py-3 sm:px-5">
          <h2 className="font-semibold text-slate-900">Criteris de disponibilitat</h2>
          <p className="mt-0.5 text-xs text-slate-500">Filtra els centres automàticament per àmbit i línia de negoci.</p>
        </div>
        <div className="grid gap-4 p-4 md:grid-cols-2 xl:grid-cols-6 sm:p-5">
        <label className="text-sm font-medium text-slate-700">Des de
          <input type="date" value={start} max={end} onChange={(event) => setStart(event.target.value)} className="mt-1 block min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3" />
        </label>
        <label className="text-sm font-medium text-slate-700">Fins a
          <input type="date" value={end} min={start} onChange={(event) => setEnd(event.target.value)} className="mt-1 block min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3" />
        </label>
        <label className="text-sm font-medium text-slate-700">Àmbit
          <select value={scope} onChange={(event) => changeScope(event.target.value as Scope)} className="mt-1 block min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3">
            <option value="own">Centres propis</option><option value="external">Centres externs</option><option value="all">Tots els centres</option>
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">Línia de negoci
          <select value={businessLine} onChange={(event) => changeBusinessLine(event.target.value)} className="mt-1 block min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3">
            <option value="all">Totes les línies</option>
            {businessLines.map((line) => <option key={line} value={line}>{line}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">Condició
          <select value={mode} onChange={(event) => setMode(event.target.value as MatchMode)} className="mt-1 block min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3">
            <option value="any">Almenys una disponible</option><option value="all">Totes disponibles</option><option value="minimum">Mínim X disponibles</option>
          </select>
        </label>
        {mode === 'minimum' ? <label className="text-sm font-medium text-slate-700">Mínim
          <input type="number" min={1} max={Math.max(1, selectedIds.size)} value={minimum} onChange={(event) => setMinimum(Math.max(1, Number(event.target.value)))} className="mt-1 block min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3" />
        </label> : null}
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(270px,340px)_1fr]">
        <aside className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div>
            <div className="mb-2 flex items-center justify-between gap-3"><div><h2 className="font-semibold text-slate-900">Centres</h2><p className="text-xs text-slate-500">{selectedIds.size} de {scopedFincas.length} seleccionats</p></div><div className="flex gap-1"><button type="button" onClick={() => setSelected([])} className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100">Cap</button><button type="button" onClick={() => setSelected(null)} className="rounded-md px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50">Tots</button></div></div>
            <input value={centerSearch} onChange={(event) => setCenterSearch(event.target.value)} placeholder="Cerca un centre..." className="mb-3 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" />
            <div className="max-h-72 space-y-1 overflow-auto pr-1">
              {listedFincas.map((finca) => <label key={finca.id} className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2 text-sm hover:bg-slate-50"><input type="checkbox" className="mt-0.5" checked={selectedIds.has(finca.id)} onChange={() => toggleFinca(finca.id)} /><span><span className="block font-medium text-slate-800">{finca.name}</span><span className="block text-xs text-slate-500">{finca.ln || 'Sense línia de negoci'} · {finca.isOwn ? 'Propi' : 'Extern'}</span></span></label>)}
              {listedFincas.length === 0 ? <p className="py-5 text-center text-sm text-slate-500">No hi ha centres amb aquests filtres.</p> : null}
            </div>
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold text-slate-900">Dies de la setmana</h2><button type="button" onClick={() => setWeekdays([0, 6])} className="rounded-md px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50">Cap de setmana</button></div>
            <div className="flex flex-wrap gap-2">{[['Dl',1],['Dt',2],['Dc',3],['Dj',4],['Dv',5],['Ds',6],['Dg',0]].map(([label, value]) => <button key={String(value)} type="button" onClick={() => setWeekdays((current) => current.includes(Number(value)) ? current.filter((day) => day !== Number(value)) : [...current, Number(value)])} className={`min-h-9 rounded-md border px-3 text-sm ${weekdays.includes(Number(value)) ? 'border-blue-300 bg-blue-50 text-blue-800' : 'bg-white text-slate-600'}`}>{label}</button>)}</div>
          </div>
        </aside>

        <div className="min-w-0">
          {loading ? <div className="rounded-xl border p-8 text-center text-sm text-slate-500">Calculant disponibilitat…</div> : null}
          {error ? <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div> : null}
          {!loading && !error ? <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-4 py-2 text-sm text-slate-600"><span><strong className="text-slate-900">{visibleDays.length}</strong> dates compleixen el criteri</span><div className="flex items-center gap-2"><span>{selectedIds.size} centres analitzats{businessLine !== 'all' ? ` · ${businessLine}` : ''}</span><ExportMenu items={exportItems} ariaLabel="Exportar disponibilitat d'espais" /></div></div>
            {visibleDays.length === 0 ? <div className="rounded-xl border p-8 text-center text-sm text-slate-500">No hi ha dates que compleixin la selecció.</div> : <div className="overflow-x-auto rounded-xl border border-slate-200"><table className="w-full min-w-[720px] border-collapse text-sm"><thead className="bg-slate-50 text-left text-slate-600"><tr><th className="p-3">Data</th><th className="p-3">Resum</th>{Array.from(selectedIds).map((id) => <th key={id} className="p-3">{fincas.find((finca) => finca.id === id)?.name}</th>)}</tr></thead><tbody>{visibleDays.map((day) => <tr key={day.date} className="border-t align-top"><td className="whitespace-nowrap p-3 font-medium">{new Date(`${day.date}T12:00:00`).toLocaleDateString('ca-ES', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}</td><td className="whitespace-nowrap p-3">{day.availableCount} de {day.fincas.length} lliures</td>{Array.from(selectedIds).map((id) => { const finca = day.fincas.find((item) => item.id === id); const meta = STATUS_META[finca?.status || 'available']; return <td key={id} className="p-3"><span className={`inline-flex rounded-full border px-2 py-1 text-xs font-medium ${meta.className}`}>{meta.label}</span></td> })}</tr>)}</tbody></table></div>}
          </> : null}
        </div>
      </div>
    </div>
  )
}
