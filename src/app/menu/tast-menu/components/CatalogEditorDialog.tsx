'use client'

import { useEffect, useState } from 'react'
import { Loader2, Plus, Save, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type {
  MenuTastingCatalog,
  MenuTastingCatalogContent,
  MenuTastingOption,
  MenuTastingStand,
} from '@/lib/tastMenu/types'

type EditableCatalog = Pick<MenuTastingCatalog, 'name'> & MenuTastingCatalogContent

type Props = {
  catalog: MenuTastingCatalog | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => Promise<void> | void
}

const cloneCatalog = (catalog: MenuTastingCatalog): EditableCatalog => ({
  name: catalog.name,
  label: catalog.label,
  source: catalog.source,
  verified: catalog.verified,
  fixedStands: catalog.fixedStands,
  aperitivos: catalog.aperitivos.map((lines) => [...lines]),
  stands: catalog.stands.map((stand) => ({
    ...stand,
    lines: stand.lines.map((lines) => [...lines]),
    dishes: [...stand.dishes],
  })),
  options: catalog.options.map((option) => ({ ...option })),
})

const textLines = (value: string) =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

export default function CatalogEditorDialog({ catalog, open, onOpenChange, onSaved }: Props) {
  const [form, setForm] = useState<EditableCatalog | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!catalog || !open) return
    setForm(cloneCatalog(catalog))
    setError('')
  }, [catalog, open])

  if (!catalog || !form) return null

  const updateAperitiu = (index: number, lineIndex: number, value: string) => {
    setForm((current) => {
      if (!current) return current
      const aperitivos = current.aperitivos.map((lines, itemIndex) => {
        if (itemIndex !== index) return lines
        const next = [...lines]
        next[lineIndex] = value
        return next
      })
      return { ...current, aperitivos }
    })
  }

  const removeAperitiu = (index: number) => {
    setForm((current) => current
      ? { ...current, aperitivos: current.aperitivos.filter((_, itemIndex) => itemIndex !== index) }
      : current)
  }

  const updateStand = (index: number, patch: Partial<MenuTastingStand>) => {
    setForm((current) => current
      ? {
          ...current,
          stands: current.stands.map((stand, standIndex) =>
            standIndex === index ? { ...stand, ...patch } : stand,
          ),
        }
      : current)
  }

  const removeStand = (index: number) => {
    setForm((current) => current
      ? { ...current, stands: current.stands.filter((_, standIndex) => standIndex !== index) }
      : current)
  }

  const updateOption = (index: number, patch: Partial<MenuTastingOption>) => {
    setForm((current) => current
      ? {
          ...current,
          options: current.options.map((option, optionIndex) =>
            optionIndex === index ? { ...option, ...patch } : option,
          ),
        }
      : current)
  }

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      const response = await fetch(`/api/tast-menu/catalogs/${encodeURIComponent(catalog.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save-content', catalog: form }),
      })
      const json = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(String(json?.error || 'No s’ha pogut guardar el catàleg.'))
      await onSaved()
      onOpenChange(false)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No s’ha pogut guardar el catàleg.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={saving ? undefined : onOpenChange}>
      <DialogContent className="max-h-[94dvh] w-[min(96vw,92rem)] max-w-none gap-0 overflow-hidden p-0 sm:max-w-[min(96vw,92rem)]">
        <DialogHeader className="border-b border-slate-200 px-5 py-4">
          <DialogTitle>Editar {catalog.menuCode} · versió {catalog.version}</DialogTitle>
          <DialogDescription>
            Els canvis es guarden en aquesta versió d’esborrany. En activar-la, substituirà la versió activa del mateix menú.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 overflow-y-auto px-5 py-5">
          {error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
          ) : null}

          <section className="grid gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="catalog-name">Nom del catàleg</Label>
              <Input
                id="catalog-name"
                value={form.name}
                onChange={(event) => setForm((current) => current ? { ...current, name: event.target.value } : current)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="catalog-source">Origen o referència</Label>
              <Input
                id="catalog-source"
                value={form.source}
                onChange={(event) => setForm((current) => current ? { ...current, source: event.target.value } : current)}
              />
            </div>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 md:col-span-2">
              <input
                type="checkbox"
                checked={form.fixedStands}
                onChange={(event) => setForm((current) => current ? { ...current, fixedStands: event.target.checked } : current)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Totes les paradetes són fixes i incloses en aquest menú
            </label>
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Aperitius</h3>
                <p className="text-sm text-slate-500">Nom principal i descripció opcional de cada aperitiu.</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setForm((current) => current
                  ? { ...current, aperitivos: [...current.aperitivos, ['', '']] }
                  : current)}
              >
                <Plus className="mr-2 h-4 w-4" />
                Afegir aperitiu
              </Button>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {form.aperitivos.map((lines, index) => (
                <div key={`aperitiu-${index}`} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-amber-700">Aperitiu {index + 1}</span>
                    <Button type="button" variant="ghost" size="icon" onClick={() => removeAperitiu(index)} aria-label={`Eliminar aperitiu ${index + 1}`}>
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </Button>
                  </div>
                  <div className="space-y-2">
                    <Input value={lines[0] || ''} onChange={(event) => updateAperitiu(index, 0, event.target.value)} placeholder="Nom" />
                    <Input value={lines[1] || ''} onChange={(event) => updateAperitiu(index, 1, event.target.value)} placeholder="Descripció" />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Paradetes</h3>
                <p className="text-sm text-slate-500">Contingut, observacions i plats a escollir.</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setForm((current) => current
                  ? {
                      ...current,
                      stands: [...current.stands, {
                        title: 'NOVA PARADETA',
                        icon: 'cocinados',
                        color: 'A66E43',
                        lines: [],
                        note: '',
                        dishes: [],
                      }],
                    }
                  : current)}
              >
                <Plus className="mr-2 h-4 w-4" />
                Afegir paradeta
              </Button>
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              {form.stands.map((stand, index) => (
                <div key={`stand-${index}`} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-500">Paradeta {index + 1}</span>
                    <Button type="button" variant="ghost" size="icon" onClick={() => removeStand(index)} aria-label={`Eliminar paradeta ${index + 1}`}>
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[1fr_9rem_7rem]">
                    <div className="space-y-1">
                      <Label>Títol</Label>
                      <Input value={stand.title} onChange={(event) => updateStand(index, { title: event.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label>Icona</Label>
                      <Input value={stand.icon} onChange={(event) => updateStand(index, { icon: event.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label>Color</Label>
                      <Input value={stand.color} onChange={(event) => updateStand(index, { color: event.target.value })} />
                    </div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-1">
                      <Label>Contingut, una línia per element</Label>
                      <Textarea
                        value={stand.lines.map((line) => line.filter(Boolean).join(' · ')).join('\n')}
                        onChange={(event) => updateStand(index, { lines: textLines(event.target.value).map((line) => [line]) })}
                        className="min-h-28"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Plats a escollir, un per línia</Label>
                      <Textarea
                        value={stand.dishes.join('\n')}
                        onChange={(event) => updateStand(index, { dishes: textLines(event.target.value) })}
                        className="min-h-28"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label>Observació</Label>
                    <Textarea value={stand.note} onChange={(event) => updateStand(index, { note: event.target.value })} />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Regles de selecció</h3>
                <p className="text-sm text-slate-500">Quantitat d’aperitius i paradetes que pot escollir la parella.</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setForm((current) => current
                  ? {
                      ...current,
                      options: [...current.options, {
                        id: `opcio-${current.options.length + 1}`,
                        aperitivos: 1,
                        stands: 1,
                        label: 'Nova opció',
                      }],
                    }
                  : current)}
              >
                <Plus className="mr-2 h-4 w-4" />
                Afegir regla
              </Button>
            </div>
            <div className="space-y-2">
              {form.options.map((option, index) => (
                <div key={`option-${index}`} className="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_8rem_8rem_auto] sm:items-end">
                  <div className="space-y-1">
                    <Label>Etiqueta</Label>
                    <Input value={option.label} onChange={(event) => updateOption(index, { label: event.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label>Aperitius</Label>
                    <Input type="number" min={1} value={option.aperitivos} onChange={(event) => updateOption(index, { aperitivos: Number(event.target.value) })} />
                  </div>
                  <div className="space-y-1">
                    <Label>Paradetes</Label>
                    <Input type="number" min={0} value={option.stands} onChange={(event) => updateOption(index, { stands: Number(event.target.value) })} />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setForm((current) => current
                      ? { ...current, options: current.options.filter((_, optionIndex) => optionIndex !== index) }
                      : current)}
                    aria-label={`Eliminar regla ${index + 1}`}
                  >
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </div>
              ))}
            </div>
          </section>
        </div>

        <DialogFooter className="border-t border-slate-200 bg-white px-5 py-4">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel·lar</Button>
          <Button type="button" onClick={() => void save()} disabled={saving} className="bg-amber-600 text-white hover:bg-amber-700">
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Guardar catàleg
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

