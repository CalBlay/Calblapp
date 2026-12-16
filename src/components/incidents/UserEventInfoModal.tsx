'use client'

import React, { useEffect, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from '@/components/ui/dialog'

import { Loader2, Users, X } from 'lucide-react'

import { typography } from '@/lib/typography'
import { cn } from '@/lib/utils'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  eventCode: string | null
}

export default function EventResponsablesModal({ open, onOpenChange, eventCode }: Props) {
  const [loading, setLoading] = useState(true)

  const [failed, setFailed] = useState(false)
  const [comercial, setComercial] = useState<string | null>(null)
  const [responsables, setResponsables] = useState<{
    serveis: string | null
    logistica: string | null
    cuina: string | null
  }>({
    serveis: null,
    logistica: null,
    cuina: null,
  })

  useEffect(() => {
    if (!open || !eventCode) return

    let cancelled = false
    setLoading(true)
    setFailed(false)
    fetch('/api/private-views?view=responsables&id=' + encodeURIComponent(eventCode), { cache: 'no-store' })
      .then(res => {
        if (!res.ok) throw new Error()
        return res.json()
      })
      .then(({ comercial, serveis, logistica, cuina }) => {
        if (cancelled) return
        setComercial(comercial)
        setResponsables({ serveis, logistica, cuina })
      })
      .catch(() => { if (!cancelled) setFailed(true) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [open, eventCode])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl rounded-2xl shadow-xl border bg-white [&>button]:hidden">

        {/* BOTÓ TANCAR — mateixa tècnica que FincaModal */}
        <DialogClose asChild>
          <button
            className="absolute right-4 top-4 rounded-md p-1 text-gray-500 hover:bg-gray-200 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </DialogClose>

        <DialogHeader>
          <DialogTitle className={cn('flex items-center gap-2', typography('cardTitle'))}>
            <Users className="w-5 h-5 text-blue-700" />
            Informació assignada a l'esdeveniment
          </DialogTitle>
        </DialogHeader>

        {failed ? <p role="alert">No s’han pogut consultar els responsables.</p> : loading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className={cn('animate-spin w-6 h-6', typography('bodySm'))} />
          </div>
        ) : (
          <div className={cn('flex flex-col gap-6 mt-2', typography('bodySm'))}>

            {/* Comercial */}
            <section>
              <h3 className={cn(typography('sectionTitle'), 'text-blue-700 mb-1')}>Comercial</h3>
              <p className={typography('bodyMd')}>{comercial || '—'}</p>
            </section>

            {/* Responsables departamentals */}
            <section>
              <h3 className={cn(typography('sectionTitle'), 'text-green-700 mb-1')}>
                Responsables departamentals
              </h3>

              <p className={typography('bodyMd')}>
                <span className="font-semibold">Serveis:</span> {responsables.serveis || '—'}
              </p>
              <p className={typography('bodyMd')}>
                <span className="font-semibold">Logística:</span> {responsables.logistica || '—'}
              </p>
              <p className={typography('bodyMd')}>
                <span className="font-semibold">Cuina:</span> {responsables.cuina || '—'}
              </p>
            </section>

          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
