import type { WarehousePrepViewRole } from '@/lib/logistics/warehousePrepVisibility'
import type { PreparationWarehouseCode } from '@/lib/logistics/preparationWarehouses'

export type PreparationWarehouseCompletion = {
  userId: string
  userName: string
  at: string
  status?: 'completed' | 'not_applicable'
  reason?: string
}

export type PreparationWarehouseCompletionMap = Partial<
  Record<PreparationWarehouseCode, PreparationWarehouseCompletion>
>

export type LogisticsEventPrepRow = {
  rowType: 'event'
  id: string
  sourceCollection?: 'stage_verd' | 'logistics_preparation_services'
  planningMode?: 'event' | 'service' | 'day'
  /** Fila diària calculada d'un esdeveniment de diversos dies, encara no desada. */
  generatedDay?: boolean
  EventCode: string
  NomEvent: string
  /** Nom personalitzat visible només dins del flux de preparació logística. */
  PreparacioNomEvent?: string
  /** Indicacions del responsable visibles per a la persona preparadora. */
  PreparacioObservacions?: string
  Ubicacio: string
  NumPax?: number
  DataInici: string
  DataVisual?: string
  HoraInici?: string
  DataFi?: string
  HoraFi?: string
  EventDate?: string
  EventTime?: string
  ServiceName?: string
  ServiceDate?: string
  ServiceTime?: string
  ParentEventId?: string
  PreparacioData?: string
  PreparacioHora?: string
  /** @deprecated Usa PreparacioMagatzems */
  PreparacioFeta?: boolean
  /** @deprecated Usa PreparacioMagatzems */
  PreparacioFetaPerUserId?: string
  /** @deprecated Usa PreparacioMagatzems */
  PreparacioFetaPerNom?: string
  /** @deprecated Usa PreparacioMagatzems */
  PreparacioFetaAt?: string
  PreparacioMagatzems?: PreparationWarehouseCompletionMap
  PreparacioConfirmada?: boolean
  PreparacioConfirmadaAt?: string
  PreparacioConfirmadaPerUserId?: string
  PreparacioConfirmadaPerNom?: string
}

export type PreparationArticleSelection = {
  articleCode: string
  articleName: string
  quantity: number
}

export type PreparationMissingArticle = PreparationArticleSelection & {
  reason?: 'sense_estoc' | 'trencat' | 'no_localitzat' | 'pendent' | 'altre'
  note?: string
  prepared?: boolean
  loadingResolution?: 'prepared' | 'left_unprepared'
  loadingResolvedAt?: number
  loadingResolvedByUserId?: string
  loadingResolvedByUserName?: string
}

export type PreparationWarehouseForm = {
  eventRowId: string
  warehouseCode: PreparationWarehouseCode
  carts: number
  fridgeCarts: number
  fridgeBoxes: number
  boxes: number
  euroPallets: number
  americanPallets: number
  racks: number
  gelPileBags: number
  gelStoneBags: number
  gelMojitoBags: number
  machinery: PreparationArticleSelection[]
  smallMachinery: PreparationArticleSelection[]
  logisticsPacks: PreparationArticleSelection[]
  palletJacks: PreparationArticleSelection[]
  missingArticles: PreparationMissingArticle[]
  notes: string
  status: 'draft' | 'completed'
  updatedAt?: number
  updatedByUserId?: string
  updatedByUserName?: string
}

export type LogisticsWarehousePrepRow = {
  rowType: 'warehouse_comanda'
  id: string
  eventId: string
  batchId: string
  viewDay: string
  viewRole: WarehousePrepViewRole
  batchKind: 'primary' | 'revision'
  batchStatus: string
  eventTitle: string
  warehouseId: string
  warehouseName: string
  warehouseCode: string
  deliveryDate: string
  deliveryTimeSlot: string
  deliverySummary: string
  orderedAt: number
  lineCount: number
}

export type LogisticsPrepRow = LogisticsEventPrepRow | LogisticsWarehousePrepRow

export function isWarehousePrepRow(row: LogisticsPrepRow): row is LogisticsWarehousePrepRow {
  return row.rowType === 'warehouse_comanda'
}

export function isEventPrepRow(row: LogisticsPrepRow): row is LogisticsEventPrepRow {
  return row.rowType === 'event'
}

export function getPreparationEventName(row: Pick<LogisticsEventPrepRow, 'NomEvent' | 'PreparacioNomEvent'>) {
  return String(row.PreparacioNomEvent || row.NomEvent || '').trim()
}
