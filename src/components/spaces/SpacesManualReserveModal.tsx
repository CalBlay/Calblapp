'use client'

import { useEffect, useMemo, useState } from 'react'
import { useSession } from 'next-auth/react'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Plus, X } from 'lucide-react'
import SearchFincaInput from '@/components/shared/SearchFincaInput'
import SearchZohoClientInput from '@/components/shared/SearchZohoClientInput'
import { useUiPermissions } from '@/hooks/useUiPermissions'
import { PERM } from '@/lib/permissionKeys'
import {
  SPACES_ACTION,
  SPACES_RESERVES_PATH,
} from '@/lib/spacesPermissions'

type FormState = {
  Comercial: string
  NomClient: string
  Comentari: string
  Ubicacions: string[]
  Dates: string[]
}

export type ManualReserveEditPayload = {
  id: string
  Comercial: string
  NomClient: string
  Comentari: string
  Ubicacio: string
  DataInici: string
}

type SessionUserFields = {
  name?: string | null
  email?: string | null
}

function defaultComercialFromSession(user: SessionUserFields | undefined): string {
  const name = String(user?.name || '').trim()
  if (name) return name
  const email = String(user?.email || '').trim()
  if (!email.includes('@')) return email
  return email.split('@')[0] || ''
}

function emptyForm(defaultDate: string, comercialDefault = ''): FormState {
  return {
    Comercial: comercialDefault,
    NomClient: '',
    Comentari: '',
    Ubicacions: [''],
    Dates: [defaultDate],
  }
}

function formFromEdit(edit: ManualReserveEditPayload): FormState {
  return {
    Comercial: edit.Comercial,
    NomClient: edit.NomClient,
    Comentari: edit.Comentari,
    Ubicacions: [edit.Ubicacio],
    Dates: [edit.DataInici],
  }
}

interface Props {
  defaultDate: string
  trigger?: React.ReactNode
  onSaved?: () => void
  editReserve?: ManualReserveEditPayload | null
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export default function SpacesManualReserveModal({
  defaultDate,
  trigger,
  onSaved,
  editReserve = null,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: Props) {
  const { data: session } = useSession()
  const { canEditPath, uiActions, ready: permsReady } = useUiPermissions()
  const [internalOpen, setInternalOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  const isEditMode = Boolean(editReserve?.id)
  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : internalOpen
  const setOpen = isControlled ? controlledOnOpenChange ?? (() => {}) : setInternalOpen

  const sessionUser = session?.user as SessionUserFields | undefined
  const defaultComercial = useMemo(
    () => defaultComercialFromSession(sessionUser),
    [sessionUser]
  )

  const [form, setForm] = useState<FormState>(() =>
    editReserve ? formFromEdit(editReserve) : emptyForm(defaultDate, defaultComercial)
  )

  const canCreate = useMemo(() => {
    if (!permsReady) return true
    if (canEditPath(SPACES_RESERVES_PATH)) return true
    return (
      uiActions[
        PERM.action(SPACES_RESERVES_PATH, SPACES_ACTION.RESERVES_MANUAL_CREATE)
      ] === true
    )
  }, [permsReady, canEditPath, uiActions])

  useEffect(() => {
    if (!open) return
    if (editReserve) {
      setForm(formFromEdit(editReserve))
      return
    }
    setForm(emptyForm(defaultDate, defaultComercial))
  }, [open, editReserve, defaultDate, defaultComercial])

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (next && !editReserve) {
      setForm(emptyForm(defaultDate, defaultComercial))
    }
  }

  const handleSave = async () => {
    const comercial = form.Comercial.trim()
    const nomClient = form.NomClient.trim()
    const comentari = form.Comentari.trim()
    const ubicacions = form.Ubicacions.map((value) => value.trim())
    const dates = form.Dates.map((value) => value.trim())

    if (
      !comercial ||
      !nomClient ||
      ubicacions.some((value) => !value) ||
      dates.some((value) => !value)
    ) {
      alert('Omple tots els camps obligatoris (inclòs el client de la llista).')
      return
    }

    if (new Set(ubicacions).size !== ubicacions.length) {
      alert('No pots seleccionar el mateix espai més d’una vegada.')
      return
    }

    if (new Set(dates).size !== dates.length) {
      alert('No pots seleccionar la mateixa data més d’una vegada.')
      return
    }

    setSaving(true)
    try {
      const sharedPayload = {
        Comercial: comercial,
        NomClient: nomClient,
        Comentari: comentari,
      }
      const payload = isEditMode
        ? {
            ...sharedPayload,
            Ubicacio: ubicacions[0],
            DataInici: dates[0],
            DataFi: dates[0],
          }
        : {
            ...sharedPayload,
            Ubicacions: ubicacions,
            Dates: dates,
          }

      const res = await fetch('/api/spaces/manual-reserves', {
        method: isEditMode ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isEditMode ? { ...payload, id: editReserve!.id } : payload
        ),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Error desant la reserva')
      }

      alert(
        isEditMode
          ? 'Reserva manual actualitzada correctament'
          : `${data.count || dates.length * ubicacions.length} reserves manuals creades correctament`
      )
      setOpen(false)
      onSaved?.()
    } catch (err) {
      console.error('Error desant reserva manual:', err)
      alert(err instanceof Error ? err.message : 'Error desant la reserva manual')
    } finally {
      setSaving(false)
    }
  }

  if (!isEditMode && !canCreate) return null
  if (isEditMode && !open) return null

  const dialog = (
    <Dialog modal={false} open={open} onOpenChange={handleOpenChange}>
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent className="max-h-[90vh] w-[95vw] overflow-y-auto rounded-2xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isEditMode ? 'Editar reserva manual' : 'Nova reserva manual'}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <div>
            <label className="text-xs font-medium text-gray-600">Comercial</label>
            <Input
              value={form.Comercial}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, Comercial: e.target.value }))
              }
              placeholder="Nom del comercial"
            />
          </div>

          <div>
            <label className="text-xs font-medium text-gray-600">Client</label>
            <SearchZohoClientInput
              value={form.NomClient}
              onChange={(val) =>
                setForm((prev) => ({ ...prev, NomClient: val }))
              }
              disabled={saving}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-gray-600">
                {isEditMode ? 'Data' : `Dates (${form.Dates.length}/3)`}
              </label>
              {!isEditMode && form.Dates.length < 3 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={saving}
                  onClick={() =>
                    setForm((prev) => ({ ...prev, Dates: [...prev.Dates, ''] }))
                  }
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Afegir data
                </Button>
              ) : null}
            </div>
            {form.Dates.map((date, index) => (
              <div key={`date-${index}`} className="flex items-center gap-2">
                <Input
                  type="date"
                  value={date}
                  disabled={saving}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      Dates: prev.Dates.map((value, itemIndex) =>
                        itemIndex === index ? e.target.value : value
                      ),
                    }))
                  }
                />
                {!isEditMode && form.Dates.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="shrink-0"
                    aria-label={`Eliminar data ${index + 1}`}
                    disabled={saving}
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        Dates: prev.Dates.filter((_, itemIndex) => itemIndex !== index),
                      }))
                    }
                  >
                    <X className="h-4 w-4" />
                  </Button>
                ) : null}
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-gray-600">
                {isEditMode ? 'Ubicació' : `Espais (${form.Ubicacions.length}/3)`}
              </label>
              {!isEditMode && form.Ubicacions.length < 3 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={saving}
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      Ubicacions: [...prev.Ubicacions, ''],
                    }))
                  }
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Afegir espai
                </Button>
              ) : null}
            </div>
            {form.Ubicacions.map((ubicacio, index) => (
              <div key={`space-${index}`} className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <SearchFincaInput
                    value={ubicacio}
                    onChange={(value) =>
                      setForm((prev) => ({
                        ...prev,
                        Ubicacions: prev.Ubicacions.map((current, itemIndex) =>
                          itemIndex === index ? value : current
                        ),
                      }))
                    }
                    disabled={saving}
                  />
                </div>
                {!isEditMode && form.Ubicacions.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="shrink-0"
                    aria-label={`Eliminar espai ${index + 1}`}
                    disabled={saving}
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        Ubicacions: prev.Ubicacions.filter(
                          (_, itemIndex) => itemIndex !== index
                        ),
                      }))
                    }
                  >
                    <X className="h-4 w-4" />
                  </Button>
                ) : null}
              </div>
            ))}
            {!isEditMode ? (
              <p className="text-xs text-gray-500">
                Es crearan {form.Dates.length * form.Ubicacions.length} reserves (
                {form.Dates.length} dates × {form.Ubicacions.length} espais).
              </p>
            ) : null}
          </div>

          <div>
            <label className="text-xs font-medium text-gray-600">
              Comentari <span className="text-gray-400 font-normal">(opcional)</span>
            </label>
            <textarea
              value={form.Comentari}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, Comentari: e.target.value }))
              }
              placeholder="Comentari de la reserva"
              className="w-full min-h-[88px] rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
            Cancel·lar
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Desant…' : 'Desar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  return dialog
}
