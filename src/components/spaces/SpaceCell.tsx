// file: src/components/spaces/SpaceCell.tsx
'use client'

import { colorByStage } from '@/lib/colors'
import type { Stage } from '@/services/spaces/spaces'
import { AlertTriangle, MapPinned } from 'lucide-react'

export interface SpaceCellEvent {
  eventName?: string
  NomEvent?: string
  commercial?: string
  Comercial?: string
  numPax?: number
  NumPax?: number
  stage?: Stage
  Stage?: Stage
  discarded?: boolean
  reason?: string
  warning?: boolean
  cancelled?: boolean
  projectOpportunityCount?: number
  multiSpaceCount?: number
  spaceNames?: string[]
}

interface SpaceCellProps {
  event: SpaceCellEvent
}

/**
 * 🔹 SpaceCell
 * Targeta d’esdeveniment dins la graella setmanal d’Espais.
 *
 * Disseny:
 * - Colors suaus, zero fatiga visual
 * - Text fosc (mai blanc)
 * - Mobile-first, lectura ràpida
 * - Totalment alineat amb Calendar (StageDot)
 */
export default function SpaceCell({ event }: SpaceCellProps) {
  /* ──────────────────────────────
     Normalització de dades
     ────────────────────────────── */
  const eventName = event.eventName || event.NomEvent || ''
  const commercial = event.commercial || event.Comercial || ''
  const numPax = event.numPax ?? event.NumPax ?? 0
  const stage = event.stage || event.Stage || 'verd'

  const isDiscarded = event.discarded ?? false
  const hasWarning = event.warning ?? false
  const reason = event.reason ?? ''
  const isCancelled = event.cancelled === true
  const projectOpportunityCount = event.projectOpportunityCount ?? 0
  const multiSpaceCount = event.multiSpaceCount ?? 0
  const spaceNames = event.spaceNames ?? []

  /* ──────────────────────────────
     Colors i estats visuals
     ────────────────────────────── */
  const baseColor = isCancelled
    ? 'border border-red-500 bg-red-100 text-red-950 ring-1 ring-inset ring-red-500'
    : isDiscarded
      ? 'bg-red-50 text-red-800 border border-red-200'
      : colorByStage(stage)

  /* ──────────────────────────────
     Textos i tooltip
     ────────────────────────────── */
  const shortEventMobile =
    eventName.length > 34 ? `${eventName.slice(0, 34).trim()}…` : eventName
  const shortEventDesktop =
    eventName.length > 48 ? `${eventName.slice(0, 48).trim()}…` : eventName

  const tooltip = [
    eventName,
    commercial,
    numPax ? `${numPax} pax` : '',
    isCancelled ? 'CANCEL·LADA' : '',
    multiSpaceCount > 1 ? `${multiSpaceCount} espais: ${spaceNames.join(', ')}` : '',
    hasWarning && reason ? `⚠️ ${reason}` : '',
  ]
    .filter(Boolean)
    .join(' · ')

  /* ──────────────────────────────
     Render
     ────────────────────────────── */
  return (
    <div
      className={`
        rounded-md
        px-2 py-1 lg:px-2.5 lg:py-1.5
        min-h-[44px] lg:min-h-[44px]
        flex flex-col justify-center
        text-xs lg:text-xs
        ${baseColor}
        cursor-pointer
        shadow-sm
        hover:shadow
        transition
      `}
      title={tooltip || 'Esdeveniment'}
      aria-label={isCancelled ? `${eventName || 'Esdeveniment'} · Cancel·lada` : undefined}
    >
      {isCancelled ? (
        <span className="mb-0.5 text-[9px] font-bold uppercase tracking-wide text-red-800 lg:text-[10px]">
          Cancel·lada
        </span>
      ) : null}

      {multiSpaceCount > 1 ? (
        <span className="mb-1 inline-flex w-fit items-center gap-1 self-start rounded-full bg-white/70 px-1.5 py-0.5 text-[9px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 lg:text-[10px]">
          <MapPinned className="h-3 w-3" aria-hidden="true" />
          {multiSpaceCount} espais
        </span>
      ) : null}

      {/* Nom de l’esdeveniment */}
      {eventName && (
        <div className="flex items-center justify-center sm:justify-start gap-1 leading-tight">
          <span
            className={`font-semibold lg:hidden truncate ${
              isDiscarded ? 'text-red-800' : 'text-inherit'
            } ${isCancelled ? 'line-through decoration-red-700' : ''}`}
          >
            {shortEventMobile}
          </span>
          <span
            className={`font-semibold hidden lg:block line-clamp-2 ${
              isDiscarded ? 'text-red-800' : 'text-inherit'
            } ${isCancelled ? 'line-through decoration-red-700' : ''}`}
          >
            {shortEventDesktop}
          </span>

          {hasWarning && (
           <AlertTriangle
  className="w-3 h-3 text-red-600 shrink-0"
  {...({ title: reason || 'Possible conflicte' } as React.SVGProps<SVGSVGElement>)}
/>

          )}
        </div>
      )}

      {/* Comercial */}
      {commercial && (
        <span
          className={`text-[10px] lg:text-[11px] truncate opacity-70 ${
            isDiscarded ? 'text-red-700' : ''
          }`}
        >
          {commercial}
        </span>
      )}

      {/* PAX */}
      {(numPax > 0 || projectOpportunityCount > 0) && (
        <span
          className={`text-[10px] lg:text-[11px] font-medium opacity-80 ${
            isDiscarded ? 'text-red-700' : ''
          }`}
        >
          {numPax > 0 ? `${numPax} pax` : ''}
          {projectOpportunityCount > 0
            ? `${numPax > 0 ? ' · ' : ''}${projectOpportunityCount} ${
                projectOpportunityCount === 1
                  ? 'projecte/oportunitat'
                  : 'projectes/oportunitats'
              }`
            : ''}
        </span>
      )}
    </div>
  )
}
