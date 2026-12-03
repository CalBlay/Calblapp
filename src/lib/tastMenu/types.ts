export type MenuTastingCatalogStatus = 'draft' | 'active' | 'inactive' | 'archived'

export type MenuTastingOption = {
  id: string
  aperitivos: number
  stands: number
  label: string
}

export type MenuTastingStand = {
  title: string
  icon: string
  color: string
  lines: string[][]
  note: string
  dishes: string[]
}

export type MenuTastingCatalogContent = {
  label: string
  aperitivos: string[][]
  stands: MenuTastingStand[]
  options: MenuTastingOption[]
  fixedStands: boolean
  verified: boolean
  source: string
}

export type MenuTastingCatalog = MenuTastingCatalogContent & {
  id: string
  menuCode: string
  name: string
  version: number
  status: MenuTastingCatalogStatus
  createdAt?: string | null
  updatedAt?: string | null
  createdById?: string
  createdByName?: string
}

export type MenuTastingCatalogSnapshot = MenuTastingCatalogContent & {
  menuCode: string
  name: string
  version: number
}

export type MenuTastingSelection = {
  optionId: string
  aperitivos: number[]
  stands: number[]
  dishes: Record<string, string>
  upgrades: {
    charcuteria: boolean
    queseria: boolean
  }
  welcome: boolean
  observations: string
}

export type MenuTastingFormStatus =
  | 'draft'
  | 'ready'
  | 'sent'
  | 'in_progress'
  | 'submitted'
  | 'under_review'
  | 'approved'

export type MenuTastingForm = {
  id: string
  sourceEventId: string
  occurrenceType: string
  groupOccurrenceId?: string
  eventName: string
  eventCode: string
  tastingDate: string
  tastingTime?: string
  location?: string
  pax?: number | null
  service: string
  menuCode: string
  catalogId: string
  catalogVersion: number
  catalogSnapshot?: MenuTastingCatalogSnapshot
  selection?: MenuTastingSelection
  selectionComplete?: boolean
  publicToken?: string
  publicLinkActive?: boolean
  publicLinkCreatedAt?: string | null
  submittedAt?: string | null
  reviewedAt?: string | null
  reviewedById?: string
  reviewedByName?: string
  approvedAt?: string | null
  approvedById?: string
  approvedByName?: string
  latestPdf?: MenuTastingPdfDocument
  status: MenuTastingFormStatus
  createdAt?: string | null
  updatedAt?: string | null
  createdById?: string
  createdByName?: string
}

export type MenuTastingPdfDocument = {
  id: string
  filename: string
  storagePath: string
  createdAt?: string | null
  createdById?: string
  createdByName?: string
}

