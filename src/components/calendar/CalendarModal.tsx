//file: src/components/calendar/CalendarModal.tsx
'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { useSession } from 'next-auth/react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import type { Deal } from '@/hooks/useCalendarData'
import { Ban, ExternalLink, Loader2, Mail, RotateCcw, Save, Trash2 } from 'lucide-react'
import SearchFincaInput from '@/components/shared/SearchFincaInput'
import SearchServeiInput from '@/components/shared/SearchServeiInput'
import AttachFileButton from '@/components/calendar/AttachFileButton'
import CalendarSendDocumentsDialog from '@/components/calendar/CalendarSendDocumentsDialog'
import { displayCalendarFileName } from '@/lib/calendar/calendarFiles'
import { useUiPermissions } from '@/hooks/useUiPermissions'
import { PERM } from '@/lib/permissionKeys'
import { CALENDAR_PERM } from '@/lib/calendar/calendarPermissions'
import { formatDateOnly } from '@/lib/date-format'
import {
  buildMenuTastingManualDelete,
  buildMenuTastingManualUpdate,
} from '@/lib/calendar/menuTastingManualUpdate'
import {
  calendarLnOptionsForScope,
  isCalendarLnAllowed,
} from '@/lib/calendar/calendarLn'

interface Props {
  deal: Deal
  trigger?: React.ReactNode
  onSaved?: () => void
  readonly?: boolean
  embedded?: boolean
  onEmbeddedClose?: () => void
  onRequestPanel?: (deal: Deal) => void
  onBack?: () => void
  backLabel?: string
}

type ComercialCandidate = {
  name: string
  departmentBucket: string
}

type SessionUserShape = {
  role?: string
  department?: string
  name?: string
  commercialName?: string
}

type CalendarEditData = {
  LN: string
  code: string
  NomEvent: string
  DataInici: string
  DataFi: string
  HoraInici: string
  HoraFi: string
  NumPax: number | string | null
  Ubicacio: string
  Servei: string
  Comercial: string
  ComercialIntern: string
  Responsable: string
}

type CalendarCodeConflict = {
  id: string
  collection: string
  name: string
  date: string
  location: string
}

type MenuTastingCodeRow = {
  id: string
  name: string
  code: string
  initialCode: string
}

type CalendarDealRecord = Deal & Record<string, unknown>

const toCalendarPax = (value: unknown): number | string | null => {
  if (typeof value === 'number' || typeof value === 'string') return value
  return ''
}

const normalizeLoose = (value?: string | null) =>
  (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

const normalizeDept = (value?: string | null) => {
  const base = normalizeLoose(value)
  const compact = base.replace(/\s+/g, '')
  if (compact === 'foodlover' || compact === 'foodlovers') return 'foodlovers'
  if (compact === 'grupsrestaurants') return 'grups restaurants'
  return base
}

function bindTriggerClick(
  trigger: React.ReactNode,
  onTrigger: (e: React.MouseEvent) => void
) {
  if (!React.isValidElement(trigger)) return trigger
  const child = trigger as React.ReactElement<{ onClick?: (e: React.MouseEvent) => void }>
  const prevOnClick = child.props.onClick
  return React.cloneElement(child, {
    onClick: (e: React.MouseEvent) => {
      prevOnClick?.(e)
      onTrigger(e)
    },
  })
}

const normalizeDeptForLnBucket = (value?: string | null) => {
  const base = normalizeDept(value)
  if (!base) return ''
  const compact = base.replace(/\s+/g, '')
  if (compact === 'restauracio' || compact === 'restaurants') return 'grups restaurants'
  if (base === 'altres') return ''
  if (base.includes('menjar')) return 'foodlovers'
  return base
}

/**
 * CalendarModal (consulta i enllaços SharePoint)
 * - No puja fitxers. Guarda enllaços (file1, file2, ...)
 * - Llista enllaços guardats i permet obrir-los / eliminar-los
 * - Manté l’edició de camps bàsics si l’esdeveniment és Confirmat o manual
 */
export default function CalendarModal({
  deal,
  trigger,
  onSaved,
  readonly: readonlyProp,
  embedded = false,
  onEmbeddedClose,
  onRequestPanel,
  onBack,
  backLabel = 'Tornar',
}: Props) {
  const dealRecord = deal as CalendarDealRecord
  const readonly = Boolean(readonlyProp)
  const isMenuTasting = Boolean(deal.calendarOccurrenceType)
  const sourceEventIds = Array.from(
    new Set(
      [
        ...(Array.isArray(deal.sourceEventIds) ? deal.sourceEventIds : []),
        deal.sourceEventId,
      ].filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    )
  )
  const mutationTargets = isMenuTasting
    ? Array.isArray(deal.sourceTastings) && deal.sourceTastings.length > 0
      ? deal.sourceTastings
      : sourceEventIds.map((id) => ({
          id,
          occurrenceType: deal.calendarOccurrenceType || 'menu_tasting_1',
          collection: deal.collection || 'stage_verd',
        }))
    : [{
        id: deal.isOptionalReservationDate && deal.sourceEventId
          ? deal.sourceEventId
          : deal.id,
        occurrenceType: undefined,
        collection: deal.collection || 'stage_verd',
      }]
  const mutationDocIds = mutationTargets.map((target) => target.id)
  const mutationDocId = mutationDocIds[0] || deal.id
  const isGroupedMenuTasting = isMenuTasting && mutationDocIds.length > 1
  const { data: session } = useSession()
  const {
    uiEdit,
    uiActions,
    data: uiPermissionData,
    ready: permsReady,
  } = useUiPermissions()
  const [open, setOpen] = useState(false)
  const [preferPanel, setPreferPanel] = useState(
    () =>
      typeof window !== 'undefined' &&
      Boolean(onRequestPanel) &&
      window.innerWidth >= 1024
  )

  useEffect(() => {
    if (!onRequestPanel) {
      setPreferPanel(false)
      return
    }
    const update = () => setPreferPanel(window.innerWidth >= 1024)
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [onRequestPanel])

  useEffect(() => {
    if (preferPanel && open) setOpen(false)
  }, [preferPanel, open])
  const [comercialPool, setComercialPool] = useState<ComercialCandidate[]>([])
  const [comercialLoading, setComercialLoading] = useState(false)
  const [codeDirty, setCodeDirty] = useState(false)
  const [codeConflicts, setCodeConflicts] = useState<CalendarCodeConflict[]>([])
  const [menuTastingCodes, setMenuTastingCodes] = useState<MenuTastingCodeRow[]>(() =>
    Array.isArray(deal.sourceEvents)
      ? deal.sourceEvents.map((event) => ({
          id: event.id,
          name: event.name,
          code: event.code,
          initialCode: event.code,
        }))
      : []
  )

  // Helper per recuperar camps sense importar majúscules/minúscules
  const get = (obj: Record<string, unknown> | null | undefined, ...keys: string[]) => {
    if (!obj) return undefined
    for (const k of keys) {
      const foundKey = Object.keys(obj).find(
        (key) => key.toLowerCase() === k.toLowerCase()
      )
      if (foundKey) return obj[foundKey]
    }
    return undefined
  }

  // ✅ Dades del formulari de l’esdeveniment (estat inicial)
  const [editData, setEditData] = useState<CalendarEditData>(() => ({
    // 🔧 FIX: abans hi havia get('ev.code'...) amb string literal. Ara és get(deal,...)
    LN: String(get(dealRecord, 'LN', 'ln', 'liniaNegoci') || 'Altres'),
    code: String(get(dealRecord, 'code', 'codi', 'eventcode', 'codigo', 'C_digo') || ''),
    NomEvent: String(get(dealRecord, 'NomEvent', 'nomEvent', 'summary') || ''),
    DataInici: String(get(dealRecord, 'DataInici', 'dataInici', 'Data', 'dateStart') || ''),
    DataFi: String(get(dealRecord, 'DataFi', 'dataFi', 'dateEnd') || ''),
    HoraInici: String(get(dealRecord, 'HoraInici', 'horaInici', 'Hora', 'hora') || ''),
    HoraFi: String(get(dealRecord, 'HoraFi', 'horaFi') || ''),
    NumPax: toCalendarPax(get(dealRecord, 'NumPax', 'numPax', 'pax')),
    Ubicacio: String(get(dealRecord, 'Ubicacio', 'ubicacio', 'location') || ''),
    Servei: String(get(dealRecord, 'Servei', 'servei', 'service') || ''),
    Comercial: String(get(dealRecord, 'Comercial', 'comercial') || ''),
    ComercialIntern: String(
      get(dealRecord, 'ComercialIntern', 'comercialIntern', 'Comercial_Interna') || ''
    ),
    Responsable: String(get(dealRecord, 'Responsable', 'responsable') || ''),
  }))

  // Guarda una còpia per poder fer reset si cal
  const [initialData, setInitialData] = useState(editData)

  // Fitxers (file1, file2, ...) llegits del deal
  const [files, setFiles] = useState<
    Array<{
      key: string
      url: string
      name?: string
      source?: string
      docId?: string
      field?: string
    }>
  >([])
  const [sendDocumentsOpen, setSendDocumentsOpen] = useState(false)
  const [sendCancellationOpen, setSendCancellationOpen] = useState(false)
  const [cancelReasonOpen, setCancelReasonOpen] = useState(false)
  const [cancelReasonDraft, setCancelReasonDraft] = useState('')
  const [updatingCancellation, setUpdatingCancellation] = useState(false)
  const [cancelled, setCancelled] = useState(deal.cancelled === true)
  const [cancellationReason, setCancellationReason] = useState(
    String(deal.cancellationReason || '')
  )
  const [deletingFileKey, setDeletingFileKey] = useState<string | null>(null)
  const [multiDay, setMultiDay] = useState(false)

  // Només editable si és Confirmat o manual (respectant readonly si ve informat)
  const isZohoVerd =
    ['verd', 'stage_verd'].includes(String(deal?.collection || '')) &&
    deal.origen === 'zoho'
  const isManual = deal.origen !== 'zoho'

  const sessionUser = (session?.user ?? null) as SessionUserShape | null
  const role = normalizeLoose(sessionUser?.role)
  const department = normalizeDept(sessionUser?.department)
  const sessionName = String(sessionUser?.name || '').trim()
  const sessionCommercialName = String(sessionUser?.commercialName || '').trim()
  const isAdmin = role === 'admin'
  const isDireccio = role === 'direccio' || role === 'direccion'
  const isProduccio = department === 'produccio'
  const isComercial = department === 'comercial'
  const isComercialRole = role === 'comercial'
  const isCap = role.includes('cap')
  const isCapProduccio = isCap && department === 'produccio'
  const isProductionOperationalWorker = role === 'treballador' && department === 'produccio'
  const isCapCalendarDept =
    isCap &&
    [
      'casaments',
      'empresa',
      'restauracio',
      'restaurants',
      'grups restaurants',
      'foodlovers',
      'food lover',
    ].includes(department)

  const canEditStageVerd =
    isZohoVerd &&
    (isAdmin || isDireccio || isProduccio || isComercial || isCapCalendarDept)
  const canEditManual =
    isManual &&
    (isAdmin || isDireccio || isProduccio || isComercial || isCapCalendarDept)

  const calendarPath = '/menu/calendar'
  const permCalendarEdit = uiEdit[calendarPath] === true
  const baseCanEdit = !readonly && (canEditStageVerd || canEditManual)
  const canUpdate = useMemo(() => {
    if (!permsReady) return true
    return (
      permCalendarEdit ||
      uiActions[PERM.action(calendarPath, 'manual:update')] === true
    )
  }, [permsReady, uiActions, permCalendarEdit])
  const canAttach = useMemo(() => {
    if (!permsReady) return true
    return (
      permCalendarEdit ||
      uiActions[PERM.action(calendarPath, 'attach:sharepoint')] === true
    )
  }, [permsReady, uiActions, permCalendarEdit])
  const canDeleteManual = useMemo(() => {
    if (!permsReady) return true
    return uiActions[PERM.action(calendarPath, 'manual:delete')] === true
  }, [permsReady, uiActions])
  const allowedUpdateLns = uiPermissionData?.calendarLnScopes?.update
  const canMutateCurrentLn = isCalendarLnAllowed(
    get(dealRecord, 'LN', 'ln', 'liniaNegoci') || 'Altres',
    allowedUpdateLns
  )
  const lnOptions = useMemo(
    () => calendarLnOptionsForScope(allowedUpdateLns),
    [allowedUpdateLns]
  )
  const canEdit = useMemo(() => {
    if (!canMutateCurrentLn) return false
    if (!permsReady) return baseCanEdit
    if (uiEdit[calendarPath] === false) return false
    if (permCalendarEdit && !readonly && (isManual || isZohoVerd)) return true
    return baseCanEdit && canUpdate
  }, [canMutateCurrentLn, permsReady, uiEdit, baseCanEdit, canUpdate, permCalendarEdit, isManual, isZohoVerd, readonly])
  const isOwnCommercialEvent = useMemo(() => {
    if (!isComercialRole) return false
    const eventCommercial = normalizeLoose(editData.Comercial)
    if (!eventCommercial) return false
    const aliases = [sessionCommercialName, sessionName].map(normalizeLoose).filter(Boolean)
    return aliases.includes(eventCommercial)
  }, [editData.Comercial, isComercialRole, sessionCommercialName, sessionName])
  const canEditCode =
    !readonly &&
    !isGroupedMenuTasting &&
    (isZohoVerd || isManual || isMenuTasting) &&
    canUpdate &&
    canMutateCurrentLn
  const canEditGroupedMenuTastingCodes =
    !readonly && isGroupedMenuTasting && canUpdate && canMutateCurrentLn
  const canEditComercialIntern =
    !readonly && !isMenuTasting && (isZohoVerd || isManual) && (isAdmin || isCapProduccio) && canMutateCurrentLn
  const canManageDocuments =
    !readonly && canAttach && canMutateCurrentLn && (canEdit || isOwnCommercialEvent)
  const canDeleteDocuments =
    !readonly &&
    (isAdmin || (permsReady && uiActions[CALENDAR_PERM.deleteDocuments] === true))
  const canSendEmail = useMemo(() => {
    if (!permsReady) return canManageDocuments
    return uiActions[CALENDAR_PERM.sendDocuments] === true
  }, [permsReady, uiActions, canManageDocuments])
  const canManageMailGroups = useMemo(() => {
    if (!permsReady) return false
    return uiActions[CALENDAR_PERM.manageMailGroups] === true
  }, [permsReady, uiActions])
  const canCancelEvent =
    !readonly && !isMenuTasting && permsReady && uiActions[CALENDAR_PERM.cancelEvent] === true
  const canSendCancellation =
    permsReady && uiActions[CALENDAR_PERM.sendCancellation] === true
  const canSendDocuments = canSendEmail && files.length > 0
  const canSave =
    (canEdit || canEditCode || canEditGroupedMenuTastingCodes || canEditComercialIntern) &&
    canUpdate
  const canDeleteEvent =
    canEdit && canDeleteManual && !isProductionOperationalWorker
  const canEditEventFields = canEdit && !isMenuTasting
  const canEditMenuTastingFields = canEdit && isMenuTasting

  const emailRecipientCandidates = useMemo(() => {
    const items = [
      { key: 'comercial', role: 'Comercial', name: String(editData.Comercial || '').trim() },
      {
        key: 'comercial-intern',
        role: 'Comercial intern',
        name: String(editData.ComercialIntern || '').trim(),
      },
      { key: 'responsable', role: 'Responsable', name: String(editData.Responsable || '').trim() },
    ]
    return items.filter((item) => item.name)
  }, [editData.Comercial, editData.ComercialIntern, editData.Responsable])

  const allowedDepartments = useMemo(() => {
    const bucket = normalizeDeptForLnBucket(editData.LN)
    return bucket ? [bucket] : []
  }, [editData.LN])

  const filteredComercialOptions = useMemo(() => {
    const names = comercialPool
      .filter((candidate) => {
        if (allowedDepartments.length === 0) return true
        return allowedDepartments.includes(candidate.departmentBucket)
      })
      .map((candidate) => candidate.name)
    return names.sort((a, b) => a.localeCompare(b, 'ca'))
  }, [comercialPool, allowedDepartments])

  const comercialOptionsWithCurrent = useMemo(() => {
    const current = String(editData.Comercial || '').trim()
    if (!current) return filteredComercialOptions
    const exists = filteredComercialOptions.some(
      (n) => normalizeLoose(n) === normalizeLoose(current)
    )
    return exists ? filteredComercialOptions : [current, ...filteredComercialOptions]
  }, [filteredComercialOptions, editData.Comercial])

  const isActive = embedded || open

  useEffect(() => {
    if (!isActive) return
    if (comercialPool.length > 0) return

    let active = true
    const load = async () => {
      try {
        setComercialLoading(true)
        const res = await fetch('/api/users?view=commercial-options')
        const data = await res.json()
        if (!Array.isArray(data)) return

        const candidates: ComercialCandidate[] = data
          .filter((u: { role?: string }) => {
            const roleRaw = u?.role ?? ''
            const r = normalizeLoose(String(roleRaw))
            return (
              r === 'comercial' ||
              r === 'cap' ||
              r === 'cap departament' ||
              r === 'capdepartament'
            )
          })
          .map((u: { name?: string; department?: string }) => ({
            name: String(u?.name || '').trim(),
            departmentBucket: normalizeDeptForLnBucket(u?.department),
          }))
          .filter((candidate) => candidate.name.length > 0)

        const uniq = Array.from(
          new Map<string, ComercialCandidate>(
            candidates.map((candidate) => [normalizeLoose(candidate.name), candidate])
          ).values()
        ).sort((a, b) => a.name.localeCompare(b.name, 'ca'))

        if (active) setComercialPool(uniq)
      } catch (err) {
        console.error('Error carregant comercials:', err)
      } finally {
        if (active) setComercialLoading(false)
      }
    }

    load()
    return () => {
      active = false
    }
  }, [isActive, comercialPool.length])

  // Conservem la col·lecció real de l'esdeveniment.
  const COLLECTION = deal.collection || 'stage_verd'

  // 📝 Observacions Zoho (read-only)
  const ObservacionsZoho = useMemo(() => {
    return String(
      get(
        dealRecord,
        'ObservacionsZoho',
        'observacionsZoho',
        'Observacions',
        'observacions'
      ) || ''
    )
  }, [dealRecord])

  // ✅ Pax display robust (mostra també 0)
  const paxDisplay = useMemo(() => {
    const raw =
      get(
        dealRecord,
        'NumPax',
        'numPax',
        'pax',
        'Num_Pax',
        'num_pax',
        'PAX'
      ) ?? editData.NumPax

    if (raw === 0) return '0'
    const s = String(raw ?? '').trim()
    return s
  }, [dealRecord, editData.NumPax])

  const groupedServiceBreakdown = useMemo(
    () =>
      Array.isArray(deal.serviceBreakdown)
        ? deal.serviceBreakdown.filter((item) => item.service)
        : [],
    [deal.serviceBreakdown]
  )

  // 🧩 Sincronitza el formulari quan canviï el deal
  useEffect(() => {
    const NomEventRaw = String(get(dealRecord, 'NomEvent', 'nomEvent', 'summary') || '')
    const LN = String(get(dealRecord, 'LN', 'ln', 'liniaNegoci') || 'Altres')
    const Servei =
      String(get(
        dealRecord,
        'Servei',
        'servei',
        'service',
        'TipusServei',
        'tipusservei'
      ) || '')
    const Comercial =
      String(get(
        dealRecord,
        'Comercial',
        'comercial',
        'salesperson',
        'Salesperson'
      ) || '')
    const ComercialIntern = String(
      get(dealRecord, 'ComercialIntern', 'comercialIntern', 'Comercial_Interna') || ''
    )
    const Responsable =
      String(get(dealRecord, 'Responsable', 'responsable', 'ResponsableZoho') || '')
    const NumPax = toCalendarPax(
      get(
        dealRecord,
        'NumPax',
        'numPax',
        'pax',
        'Num_Pax',
        'num_pax',
        'PAX'
      )
    )
    const Ubicacio = String(get(dealRecord, 'Ubicacio', 'ubicacio', 'location') || '')
    const Code = String(get(dealRecord, 'code', 'C_digo', 'codi') || '')
    const DataInici =
      String(get(dealRecord, 'DataInici', 'dataInici', 'Data', 'dateStart') || '')
    const DataFi = String(get(dealRecord, 'DataFi', 'dataFi', 'dateEnd') || '')
    const HoraInici =
      String(get(dealRecord, 'HoraInici', 'horaInici', 'Hora', 'hora') || '')
    const HoraFi = String(get(dealRecord, 'HoraFi', 'horaFi') || '')

    console.log('📊 Extracte camps:', {
      NomEvent: dealRecord.NomEvent,
      Comercial: dealRecord.Comercial,
      Servei: dealRecord.Servei,
      NumPax: dealRecord.NumPax,
      LN: dealRecord.LN,
      origen: dealRecord.origen,
      collection: dealRecord.collection,
      ObservacionsZoho: dealRecord?.ObservacionsZoho,
    })

    const next: CalendarEditData = {
      LN,
      code: Code,
      // No tallar pel "/": el llistat ja ho fa per mostrar; aquí cal el valor real
      // per no marcar NomEvent com a canvi manual en desar sense haver-lo editat.
      NomEvent: NomEventRaw.trim(),
      DataInici,
      DataFi,
      HoraInici,
      HoraFi,
      NumPax,
      Ubicacio,
      Servei,
      Comercial,
      ComercialIntern,
      Responsable,
    }

    setEditData(next)
    setInitialData(next)
    setMultiDay(Boolean(DataFi && DataFi !== DataInici))
    setCodeDirty(false)
    setCodeConflicts([])
    setMenuTastingCodes(
      Array.isArray(deal.sourceEvents)
        ? deal.sourceEvents.map((event) => ({
            id: event.id,
            name: event.name,
            code: event.code,
            initialCode: event.code,
          }))
        : []
    )
    setCancelled(deal.cancelled === true)
  }, [dealRecord, deal.cancelled, deal.sourceEvents])

  // 🔄 Quan canviï el deal, carregar directament els adjunts estructurats
  useEffect(() => {
    const nextFiles = Array.isArray(dealRecord?.files) ? dealRecord.files : []
    setFiles(nextFiles)
  }, [dealRecord])

  // Helpers
  const handleChange = (field: string, value: string) => {
    if (field === 'DataInici') {
      setEditData((prev) => {
        const next = { ...prev, [field]: value }
        if (!multiDay) {
          next.DataFi = value
        }
        return next
      })
      return
    }
    if (field === 'code') {
      setCodeConflicts([])
      const prevCode = String(initialData?.code || '').trim()
      const nextCode = String(value || '').trim()
      if (prevCode !== nextCode) setCodeDirty(true)
    }
    setEditData((prev) => ({ ...prev, [field]: value }))
  }

  // 💾 Desa canvis generals de l’esdeveniment (sense tocar fitxers)
  const handleSave = async (e?: React.MouseEvent) => {
    e?.stopPropagation()
    if (!canSave) return

    try {
      const startDate = String(editData.DataInici || '').trim()
      const endDate = String(editData.DataFi || '').trim()
      if (canEdit && startDate && endDate && endDate < startDate) {
        alert("❌ La data de fi no pot ser anterior a la data d'inici.")
        return
      }

      const prevCode = String(initialData?.code || '').trim()
      const nextCode = String(editData?.code || '').trim()
      const normalizedDataFi = multiDay
        ? endDate || startDate || null
        : startDate || null
      const regularPayload: Record<string, unknown> = {
        ...editData,
        DataFi: normalizedDataFi,
        // 🔧 FIX: si ve buit, deixem null (igual que abans però més robust)
        NumPax:
          editData.NumPax === '' || editData.NumPax === null || editData.NumPax === undefined
            ? null
            : Number(editData.NumPax),
        collection: COLLECTION,
        updatedAt: new Date().toISOString(),
      }
      if (!canEdit) {
        Object.keys(regularPayload).forEach((key) => {
          if (
            ![
              'code',
              'ComercialIntern',
              'collection',
              'updatedAt',
            ].includes(key)
          ) {
            delete regularPayload[key]
          }
        })
      }
      if (canEditCode && (codeDirty || prevCode !== nextCode)) {
        regularPayload.codeConfirmed = Boolean(nextCode)
      }

      const responses = await Promise.all(
        mutationTargets.map((target) => {
          const groupedCodeRow = isGroupedMenuTasting
            ? menuTastingCodes.find((row) => row.id === target.id)
            : undefined
          const targetCode = groupedCodeRow
            ? String(groupedCodeRow.code || '').trim()
            : nextCode
          const targetCodeChanged = groupedCodeRow
            ? targetCode !== String(groupedCodeRow.initialCode || '').trim()
            : codeDirty || prevCode !== nextCode
          const payload = isMenuTasting && target.occurrenceType
            ? {
                ...(canEdit
                  ? buildMenuTastingManualUpdate(target.occurrenceType, editData, {
                      includePax: !isGroupedMenuTasting,
                    })
                  : {}),
                ...((canEditCode || canEditGroupedMenuTastingCodes) && targetCodeChanged
                  ? { code: targetCode }
                  : {}),
                ...((canEditCode || canEditGroupedMenuTastingCodes) && targetCodeChanged
                  ? { codeConfirmed: Boolean(targetCode) }
                  : {}),
                collection: target.collection || COLLECTION,
                updatedAt: new Date().toISOString(),
              }
            : regularPayload
          return fetch(`/api/calendar/manual/${target.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        })
      )

      const responseResults = await Promise.all(
        responses.map(async (response) => ({
          response,
          data: await response.json().catch(() => ({})),
        }))
      )
      const codeConflictResult = responseResults.find(
        ({ response, data }) =>
          response.status === 409 && data?.reason === 'duplicate_event_code'
      )
      if (codeConflictResult) {
        const conflicts = Array.isArray(codeConflictResult.data?.conflicts)
          ? (codeConflictResult.data.conflicts as CalendarCodeConflict[])
          : []
        setCodeConflicts(conflicts)
        const details = conflicts
          .map((conflict) =>
            [conflict.name, conflict.date, conflict.location].filter(Boolean).join(' · ')
          )
          .join('\n')
        alert(
          `${String(codeConflictResult.data?.error || 'Aquest codi ja existeix.')}\n\n${details}`.trim()
        )
        return
      }

      const failedResult = responseResults.find(({ response }) => !response.ok)
      if (failedResult) {
        throw new Error(String(failedResult.data?.error || 'Error desant dades'))
      }

      alert('✅ Canvis desats correctament')
      setCodeConflicts([])
      setOpen(false)
      onSaved?.()
      document.dispatchEvent(new CustomEvent('calendar:reload'))
    } catch (err) {
      console.error('❌ Error desant:', err)
      alert('❌ No s’han pogut desar els canvis.')
    }
  }

  // 🗑️ Eliminar un enllaç (fileN) de Firestore
  const handleDeleteFile = async (file: {
    key: string
    docId?: string
    field?: string
  }) => {
    if (!canDeleteDocuments || deletingFileKey) return
    if (!confirm('Vols eliminar aquest enllaç del document?')) return

    const field = file.field || file.key
    const docId = file.docId || mutationDocId
    try {
      setDeletingFileKey(file.key)
      const res = await fetch(
        `/api/calendar/manual/${docId}/attachments/${encodeURIComponent(field)}?collection=${encodeURIComponent(COLLECTION)}`,
        { method: 'DELETE' }
      )
      if (!res.ok) throw new Error('Error eliminant l’enllaç')

      setFiles((prev) => prev.filter((f) => f.key !== file.key))
      onSaved?.()
      document.dispatchEvent(new CustomEvent('calendar:reload'))
    } catch (err) {
      console.error('❌ Error eliminant enllaç:', err)
      alert('❌ No s’ha pogut eliminar l’enllaç.')
    } finally {
      setDeletingFileKey(null)
    }
  }

  // 🔁 Restaura canvis locals no desats
  const handleCancellationChange = async (
    nextCancelled: boolean,
    reason = ''
  ) => {
    if (!canCancelEvent || updatingCancellation) return
    if (!nextCancelled && !confirm('Vols reactivar aquest esdeveniment?')) return

    try {
      setUpdatingCancellation(true)
      const res = await fetch(`/api/calendar/manual/${mutationDocId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collection: COLLECTION,
          cancelled: nextCancelled,
          cancellationReason: nextCancelled ? reason.trim() : '',
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(String(data?.error || 'No s\'ha pogut actualitzar'))

      setCancelled(nextCancelled)
      setCancellationReason(nextCancelled ? reason.trim() : '')
      if (nextCancelled) setCancelReasonOpen(false)
      document.dispatchEvent(new CustomEvent('calendar:reload'))
      onSaved?.()
      if (nextCancelled && canSendCancellation) setSendCancellationOpen(true)
    } catch (error) {
      console.error('Error actualitzant la cancel·lació:', error)
      alert(error instanceof Error ? error.message : 'No s\'ha pogut actualitzar la cancel·lació.')
    } finally {
      setUpdatingCancellation(false)
    }
  }

  const openCancellationReason = () => {
    if (!canCancelEvent || updatingCancellation) return
    setCancelReasonDraft('')
    setCancelReasonOpen(true)
  }

  // Elimina l'esdeveniment o buida la data de la PM virtual al document origen.
  const handleDeleteEvent = async (e?: React.MouseEvent) => {
    e?.stopPropagation()
    if (!canDeleteEvent) return
    const deleteLabel = isMenuTasting
      ? isGroupedMenuTasting
        ? 'totes les proves de menú agrupades'
        : 'aquesta prova de menú'
      : 'aquest esdeveniment'
    if (!confirm(`Vols eliminar ${deleteLabel}?`)) return

    try {
      if (isMenuTasting) {
        const responses = await Promise.all(
          mutationTargets.map((target) =>
            fetch(`/api/calendar/manual/${target.id}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                collection: COLLECTION,
                ...buildMenuTastingManualDelete(target.occurrenceType),
              }),
            })
          )
        )
        if (responses.some((response) => !response.ok)) {
          throw new Error('Error eliminant la prova de menú')
        }
        alert('🗑️ Prova de menú eliminada correctament')
        handleClose()
        document.dispatchEvent(new CustomEvent('calendar:reload'))
        onSaved?.()
        return
      }

      const res = await fetch(
        `/api/calendar/manual/${mutationDocId}?collection=${COLLECTION}`,
        { method: 'DELETE' }
      )
      if (!res.ok) throw new Error('Error eliminant')
      alert('🗑️ Esdeveniment eliminat correctament')
      handleClose()
      document.dispatchEvent(new CustomEvent('calendar:reload'))
      onSaved?.()
    } catch (err) {
      console.error('❌ Error eliminant:', err)
      alert('❌ No s’ha pogut eliminar l’esdeveniment.')
    }
  }

  const handleRestore = (e?: React.MouseEvent) => {
    e?.stopPropagation()
    if (!canEdit) return
    setEditData(initialData)
    alert('🔁 Canvis restaurats')
  }

  const handleClose = () => {
    if (embedded) onEmbeddedClose?.()
    else setOpen(false)
  }

  const handleTriggerClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    const usePanel =
      Boolean(onRequestPanel) &&
      typeof window !== 'undefined' &&
      window.innerWidth >= 1024
    if (usePanel && onRequestPanel) {
      onRequestPanel(deal)
      return
    }
    setOpen(true)
  }

  const title = editData.NomEvent || 'Esdeveniment'

  const body = (
        <div className="space-y-3 text-sm text-gray-700">
          {cancelled && (
            <div className="rounded-md border border-red-500 bg-red-100 p-3 text-red-950">
              <div className="flex items-center gap-2 font-semibold">
                <Ban className="h-4 w-4" />
                Esdeveniment cancel·lat
              </div>
              {(deal.cancelledAt || deal.cancelledByName) && (
                <p className="mt-1 text-xs text-red-800">
                  {deal.cancelledAt
                    ? new Date(deal.cancelledAt).toLocaleString('ca-ES')
                    : ''}
                  {deal.cancelledAt && deal.cancelledByName ? ' · ' : ''}
                  {deal.cancelledByName || ''}
                </p>
              )}
              {cancellationReason && (
                <p className="mt-2 whitespace-pre-wrap text-sm text-red-900">
                  <span className="font-medium">Motiu:</span> {cancellationReason}
                </p>
              )}
            </div>
          )}
        

          {/* 📝 Observacions Zoho */}
          {ObservacionsZoho && (
            <div className="bg-yellow-50 border border-yellow-200 rounded-md p-3">
              <label className="block text-xs font-medium text-yellow-800 mb-1">
                Observacions (Zoho)
              </label>
              <p className="text-sm text-yellow-900 whitespace-pre-wrap">
                {ObservacionsZoho}
              </p>
            </div>
          )}

          {/* Línia de negoci */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">
              Línia de negoci
            </label>
            {canEditEventFields ? (
              <select
                value={editData.LN}
                onChange={(e) => handleChange('LN', e.target.value)}
                className="w-full border border-gray-300 rounded-md px-2 py-1 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              >
                {lnOptions.map((option) => (
                  <option key={option.key} value={option.label}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <p>{String(get(dealRecord, 'LN', 'ln') || editData.LN || '—')}</p>
            )}
          </div>

          {/* Nom */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Nom</label>
            {canEditEventFields ? (
              <Input
                value={editData.NomEvent}
                onChange={(e) => handleChange('NomEvent', e.target.value)}
              />
            ) : (
              <p>{editData.NomEvent}</p>
            )}
          </div>

          {isGroupedMenuTasting ? (
            <div>
              <label className="block text-xs text-gray-500 mb-1">
                Projectes/oportunitats
              </label>
              <p className="font-semibold text-gray-800">
                {sourceEventIds.length} projectes/oportunitats
              </p>
            </div>
          ) : null}

          {/* Codi */}
          {canEditGroupedMenuTastingCodes ? (
            <div className="space-y-2">
              <label className="block text-xs text-gray-500">Codis</label>
              {menuTastingCodes.map((row) => (
                <div key={row.id} className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center">
                  <span className="truncate text-xs text-gray-600" title={row.name}>
                    {row.name || 'Prova de menú'}
                  </span>
                  <Input
                    value={row.code}
                    onChange={(event) => {
                      const value = event.target.value
                      setCodeConflicts([])
                      setMenuTastingCodes((current) =>
                        current.map((item) =>
                          item.id === row.id ? { ...item, code: value } : item
                        )
                      )
                    }}
                    placeholder="Codi del projecte"
                    aria-label={`Codi de ${row.name || 'la prova de menú'}`}
                    aria-invalid={codeConflicts.length > 0}
                  />
                </div>
              ))}
              {codeConflicts.length > 0 && (
                <p role="alert" className="text-xs text-red-700">
                  Aquest codi ja està assignat a un altre esdeveniment.
                </p>
              )}
            </div>
          ) : canEditCode ? (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Codi</label>
              <Input
                value={editData.code}
                onChange={(e) => handleChange('code', e.target.value)}
                placeholder="Codi intern o de document"
                aria-invalid={codeConflicts.length > 0}
                aria-describedby={
                  codeConflicts.length > 0 ? `code-conflicts-${deal.id}` : undefined
                }
              />
              {codeConflicts.length > 0 && (
                <div
                  id={`code-conflicts-${deal.id}`}
                  role="alert"
                  className="mt-2 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800"
                >
                  <p className="font-semibold">Aquest codi ja el tenen:</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    {codeConflicts.map((conflict) => (
                      <li key={`${conflict.collection}-${conflict.id}`}>
                        <span className="font-medium">{conflict.name}</span>
                        {conflict.date
                          ? ` · ${formatDateOnly(conflict.date, conflict.date)}`
                          : ''}
                        {conflict.location ? ` · ${conflict.location}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            editData.code && (
              <div>
                <label className="block text-xs text-gray-500 mb-1">Codi</label>
                <p>{editData.code}</p>
              </div>
            )
          )}

          {/* Data inici */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Data</label>
            {(canEditEventFields || canEditMenuTastingFields) ? (
              <Input
                type="date"
                value={editData.DataInici}
                onChange={(e) => handleChange('DataInici', e.target.value)}
              />
            ) : (
              <p>{formatDateOnly(editData.DataInici, '—')}</p>
            )}
          </div>

          {/* Multi-dia + Data fi editable */}
          {canEditEventFields ? (
            <>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={multiDay}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setMultiDay(checked)
                    if (!checked) {
                      const start = String(editData.DataInici || '').trim()
                      setEditData((prev) => ({ ...prev, DataFi: start }))
                    }
                  }}
                  id={`calendar-multi-day-${deal.id}`}
                  className="w-4 h-4"
                />
                <label htmlFor={`calendar-multi-day-${deal.id}`} className="text-xs text-gray-600">
                  L'esdeveniment dura més d'un dia
                </label>
              </div>

              {multiDay ? (
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Data fi</label>
                  <Input
                    type="date"
                    value={editData.DataFi || ''}
                    min={editData.DataInici || undefined}
                    onChange={(e) => handleChange('DataFi', e.target.value)}
                  />
                </div>
              ) : null}
            </>
          ) : null}

          {/* Hora inici (manual o Zoho confirmat editable) */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Hora inici</label>
            {(canEditEventFields || canEditMenuTastingFields) ? (
              <Input
                type="time"
                value={editData.HoraInici || ''}
                onChange={(e) => handleChange('HoraInici', e.target.value)}
              />
            ) : (
              <p>{editData.HoraInici || '—'}</p>
            )}
          </div>

          {/* Hora fi */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Hora fi</label>
            {canEditEventFields ? (
              <Input
                type="time"
                value={editData.HoraFi || ''}
                onChange={(e) => handleChange('HoraFi', e.target.value)}
              />
            ) : (
              <p>{editData.HoraFi || '—'}</p>
            )}
          </div>

          {/* Data fi (només lectura si no es pot editar) */}
          {!canEditEventFields &&
            editData.DataFi &&
            editData.DataFi !== editData.DataInici && (
            <div>
              <label className="block text-xs text-gray-500 mb-1">
                Data fi
              </label>
              <p>{formatDateOnly(editData.DataFi, '—')}</p>
            </div>
          )}

          {/* Ubicació */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Ubicació</label>
            {(canEditEventFields || canEditMenuTastingFields) ? (
              <SearchFincaInput
                value={editData.Ubicacio}
                onChange={(val) => {
                  console.log('Ubicació seleccionada:', val)
                  handleChange('Ubicacio', val)
                }}
              />
            ) : (
              <p>{editData.Ubicacio || '—'}</p>
            )}
          </div>

          {/* Servei */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">
              Tipus de Servei
            </label>
            {canEditEventFields ? (
              <SearchServeiInput
                value={editData.Servei}
                onChange={(val) => handleChange('Servei', val)}
              />
            ) : isGroupedMenuTasting && groupedServiceBreakdown.length > 0 ? (
              <div className="space-y-1">
                {groupedServiceBreakdown.map((item, index) => (
                  <p key={`${item.service}-${index}`}>
                    {item.service}
                    {item.pax === null ? '' : `: ${item.pax} pax`}
                  </p>
                ))}
              </div>
            ) : (
              <p>{editData.Servei || '—'}</p>
            )}
          </div>

          {/* Nombre de convidats */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">
              Nombre de Pax
            </label>
            {(canEditEventFields || (canEditMenuTastingFields && !isGroupedMenuTasting)) ? (
              <div className="relative">
                <Input
                  type="number"
                  value={editData.NumPax ?? ''}
                  onChange={(e) => handleChange('NumPax', e.target.value)}
                  className="pr-12"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm">
                  Pax
                </span>
              </div>
            ) : (
              <p>{paxDisplay !== '' ? `${paxDisplay} Pax` : '—'}</p>
            )}
          </div>

          {/* Comercial (propietari oportunitat / venda — Zoho Owner) */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">
              Comercial
              <span className="text-gray-400 font-normal"> (oportunitat)</span>
            </label>
            {canEditEventFields ? (
              <select
                value={editData.Comercial}
                onChange={(e) => handleChange('Comercial', e.target.value)}
                className="w-full border border-gray-300 rounded-md px-2 py-1 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                disabled={comercialLoading}
              >
                <option value="">
                  {comercialLoading ? 'Carregant...' : '-- Selecciona --'}
                </option>
                {comercialOptionsWithCurrent.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            ) : (
              <p>{editData.Comercial || '—'}</p>
            )}
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1">
              Comercial intern
              <span className="text-gray-400 font-normal"> (Zoho)</span>
            </label>
            {canEditComercialIntern ? (
              <Input
                value={editData.ComercialIntern}
                onChange={(e) => handleChange('ComercialIntern', e.target.value)}
                placeholder="Nom del comercial intern"
              />
            ) : (
              <p>{editData.ComercialIntern || '—'}</p>
            )}
          </div>

          {/* Responsable (seguiment operatiu — Zoho Responsable) */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">
              Responsable
              <span className="text-gray-400 font-normal"> (seguiment)</span>
            </label>
            {canEditEventFields ? (
              <Input
                value={editData.Responsable}
                onChange={(e) => handleChange('Responsable', e.target.value)}
                placeholder="Nom del responsable de seguiment"
              />
            ) : (
              <p>{editData.Responsable || '—'}</p>
            )}
          </div>

          {/* 📎 Adjuntar fitxer des de SharePoint */}
          {canManageDocuments && (
            <div className="pt-3 border-t mt-4 space-y-3">
              <label className="block text-xs text-gray-500 mb-2">
                📎 Documents de l’esdeveniment (SharePoint)
              </label>

              <div className="mt-2">
                <AttachFileButton
                  collection={COLLECTION}
                  docId={mutationDocId}
                  existingKeys={files
                    .filter((file) => !file.docId || file.docId === mutationDocId)
                    .map((file) => file.field || file.key)}
                  onAdded={(att) => {
                    setFiles((prev) => [
                      ...prev,
                      {
                        key: att.key,
                        field: att.key,
                        docId: mutationDocId,
                        url: att.url,
                        name: att.name,
                      },
                    ])
                  }}
                />
              </div>
            </div>
          )}

          {/* Llista de fitxers adjuntats */}
          <div className="border rounded-md p-2 bg-gray-50">
            {files.length === 0 ? (
              <p className="text-sm text-gray-400 text-center">
                No hi ha documents afegits
              </p>
            ) : (
              <ul className="space-y-1">
                {files.map((file) => (
                  <li
                    key={`${file.key}-${file.url}`}
                    className="flex items-center justify-between text-sm bg-white px-2 py-1 rounded-md shadow-sm hover:bg-gray-100"
                  >
                    <a
                      href={file.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:underline flex-1 break-all flex items-center gap-1"
                    >
                      <ExternalLink className="w-4 h-4 shrink-0" />
                      {displayCalendarFileName({
                        key: file.field || file.key,
                        url: file.url,
                        name: file.name,
                      })}
                    </a>

                    {canDeleteDocuments && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="shrink-0 text-red-500 hover:bg-red-50 hover:text-red-700"
                        onClick={() => handleDeleteFile(file)}
                        disabled={deletingFileKey !== null}
                        aria-label={`Eliminar ${displayCalendarFileName({
                          key: file.field || file.key,
                          url: file.url,
                          name: file.name,
                        })}`}
                        title="Eliminar document"
                      >
                        {deletingFileKey === file.key ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {canSendDocuments && (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => setSendDocumentsOpen(true)}
            >
              <Mail className="mr-2 h-4 w-4" />
              Enviar documents per correu
            </Button>
          )}
        </div>
  )

  const footer = (
        <div className="grid grid-cols-3 gap-1.5">
          {canCancelEvent && (
            <Button
              type="button"
              variant={cancelled ? 'outline' : 'destructive'}
              className="h-8 min-w-0 px-2 text-xs"
              disabled={updatingCancellation}
              onClick={() =>
                cancelled
                  ? void handleCancellationChange(false)
                  : openCancellationReason()
              }
            >
              {updatingCancellation ? (
                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
              ) : cancelled ? (
                <RotateCcw className="mr-1 h-3.5 w-3.5" />
              ) : (
                <Ban className="mr-1 h-3.5 w-3.5" />
              )}
              {cancelled ? 'Reactivar' : 'Cancel·lar'}
            </Button>
          )}
          {cancelled && canSendCancellation && (
            <Button
              type="button"
              variant="outline"
              className="col-span-3 h-8 border-red-300 px-2 text-xs text-red-700 hover:bg-red-50"
              onClick={() => setSendCancellationOpen(true)}
            >
              <Mail className="mr-1 h-3.5 w-3.5" />
              Enviar avís de cancel·lació
            </Button>
          )}
          {canSave && (
            <>
              <Button
                onClick={handleSave}
                className="h-8 min-w-0 px-2 text-xs"
                title="Desa canvis"
              >
                <Save className="mr-1 h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Desar</span>
              </Button>
              {canEdit && (
                <Button
                  onClick={handleRestore}
                  variant="outline"
                  className="h-8 min-w-0 px-2 text-xs"
                  title="Restaura els canvis"
                >
                  <RotateCcw className="mr-1 h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Restaurar</span>
                </Button>
              )}
            </>
          )}
          {canDeleteEvent && (
            <Button
              type="button"
              onClick={handleDeleteEvent}
              variant="default"
              className="h-8 min-w-0 bg-red-600 px-2 text-xs text-white hover:bg-red-700"
              title={isMenuTasting ? 'Eliminar prova de menú' : 'Eliminar esdeveniment'}
            >
              <Trash2 className="mr-1 h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Eliminar</span>
            </Button>
          )}

          {!canSave && (
            <Button variant="outline" className="col-span-3 h-8 px-2 text-xs" onClick={handleClose}>
              Tancar
            </Button>
          )}
        </div>
  )

  const sendDocumentsDialog = (
    <CalendarSendDocumentsDialog
      open={sendDocumentsOpen}
      onOpenChange={setSendDocumentsOpen}
      eventId={mutationDocId}
      collection={COLLECTION}
      eventTitle={editData.NomEvent}
      eventCode={editData.code}
      files={files}
      recipientCandidates={emailRecipientCandidates}
      eventLN={editData.LN}
      canManageMailGroups={canManageMailGroups}
    />
  )

  const sendCancellationDialog = (
    <CalendarSendDocumentsDialog
      open={sendCancellationOpen}
      onOpenChange={setSendCancellationOpen}
      mode="cancellation"
      eventId={mutationDocId}
      collection={COLLECTION}
      eventTitle={editData.NomEvent}
      eventCode={editData.code}
      eventDate={editData.DataInici}
      eventLocation={editData.Ubicacio}
      cancellationReason={cancellationReason}
      files={[]}
      recipientCandidates={emailRecipientCandidates}
      eventLN={editData.LN}
      canManageMailGroups={canManageMailGroups}
    />
  )

  const cancelEventDialog = (
    <Dialog open={cancelReasonOpen} onOpenChange={setCancelReasonOpen}>
      <DialogContent className="w-[94vw] max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel·lar esdeveniment</DialogTitle>
          <DialogDescription>
            L’esdeveniment deixarà d’aparèixer als mòduls d’esdeveniments i quadrants.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <label htmlFor="calendar-cancellation-reason" className="text-sm font-medium">
            Motiu de cancel·lació
          </label>
          <Textarea
            id="calendar-cancellation-reason"
            value={cancelReasonDraft}
            onChange={(event) => setCancelReasonDraft(event.target.value)}
            maxLength={300}
            rows={3}
            className="min-h-20 resize-none"
            placeholder="Escriu una breu descripció (opcional)"
            autoFocus
          />
          <p className="text-right text-xs text-slate-500">
            {cancelReasonDraft.length}/300
          </p>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setCancelReasonOpen(false)}
            disabled={updatingCancellation}
          >
            Tornar
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => void handleCancellationChange(true, cancelReasonDraft)}
            disabled={updatingCancellation}
          >
            {updatingCancellation && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Confirmar cancel·lació
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  if (embedded) {
    return (
      <>
        {sendDocumentsDialog}
        {sendCancellationDialog}
        {cancelEventDialog}
      <div className="flex h-full min-h-0 w-full flex-col bg-white">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3">
          <div className="min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="mb-1 text-xs font-medium text-blue-600 hover:text-blue-800"
              >
                ← {backLabel}
              </button>
            )}
            <h2 className="truncate text-base font-semibold">{title}</h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="shrink-0 rounded-full p-1.5 text-gray-500 hover:bg-gray-100"
            aria-label="Tancar detall"
          >
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{body}</div>
        <div className="shrink-0 border-t px-4 py-2">{footer}</div>
      </div>
      </>
    )
  }

  if (preferPanel && onRequestPanel && trigger) {
    return bindTriggerClick(trigger, handleTriggerClick)
  }

  return (
    <>
      {sendDocumentsDialog}
      {sendCancellationDialog}
      {cancelEventDialog}

      <Dialog modal={false} open={open} onOpenChange={setOpen}>
      {trigger ? (
        <DialogTrigger asChild>
          {bindTriggerClick(trigger, handleTriggerClick)}
        </DialogTrigger>
      ) : null}

      <DialogContent
        className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:h-auto sm:max-h-[85vh] sm:w-full sm:max-w-lg sm:rounded-lg sm:border sm:p-6 sm:pt-6"
        onClick={(e) => e.stopPropagation()}
      >
        <DialogHeader className="shrink-0 border-b px-4 py-3 sm:border-b-0 sm:px-0 sm:py-0">
          <DialogTitle className="text-base font-semibold">{title}</DialogTitle>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-0 sm:py-0">
          {body}
        </div>

        <DialogFooter className="shrink-0 border-t px-4 py-2 sm:border-t-0 sm:px-0 sm:py-0">
          {footer}
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  )
}
