import { NextResponse } from 'next/server'
import { firestoreAdmin as db } from '@/lib/firebaseAdmin'
import { resolveMaintenanceTemplateName } from '@/lib/maintenanceTemplateDisplay'
import {
  buildMaintenanceTemplateSitePayload,
  normalizeMaintenanceTemplateSite,
} from '@/lib/maintenanceTemplateSite'
import { requireAuth, requireRoles } from '@/lib/server/apiAuth'
import {
  ROLES_MAINTENANCE_TEMPLATES_READ,
  ROLES_MAINTENANCE_TEMPLATES_WRITE,
} from '@/lib/server/maintenanceTemplatesAccess'
import { canViewCuinaCentralMaintenanceTickets } from '@/lib/server/maintenanceTicketsAccess'
import { requireMaintenanceDataAccess } from '@/lib/server/maintenanceApiAuth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type TemplateDocument = TemplatePayload & {
  createdAt?: number
  updatedAt?: number
  createdById?: string
  createdByName?: string
  updatedById?: string
  updatedByName?: string
}

function normalizeTemplateDocument(docId: string, data: TemplateDocument) {
  const sections = normalizeSections(data.sections)
  const site = normalizeMaintenanceTemplateSite(data)

  return {
    id: docId,
    ...data,
    center: site.center,
    location: site.location,
    zone: site.zone,
    name: resolveMaintenanceTemplateName(data as Record<string, unknown>, docId, sections),
    sections,
  }
}

function normalizePlannerTemplateDocument(docId: string, data: TemplateDocument) {
  const site = normalizeMaintenanceTemplateSite(data)
  const hasDirectName = ['name', 'Name', 'nom', 'Nom', 'title', 'Title', 'label', 'Label'].some(
    (key) => String((data as Record<string, unknown>)[key] || '').trim()
  )
  const sections = hasDirectName ? [] : normalizeSections(data.sections)

  return {
    id: docId,
    name: resolveMaintenanceTemplateName(data as Record<string, unknown>, docId, sections),
    periodicity: data.periodicity || null,
    lastDone: data.lastDone || null,
    center: site.center,
    location: site.location,
    zone: site.zone,
    primaryOperator: data.primaryOperator || '',
    backupOperator: data.backupOperator || '',
    autoPlanExcludedWeeks: Array.isArray(data.autoPlanExcludedWeeks)
      ? data.autoPlanExcludedWeeks.map(String)
      : [],
  }
}

const normalizeSections = (sections: unknown): TemplateSection[] =>
  Array.isArray(sections)
    ? sections
        .map((section) => {
          const record = section as {
            location?: unknown
            items?: Array<{ label?: unknown }> | unknown
          }
          return {
            location: String(record?.location || '').trim(),
            items: Array.isArray(record?.items)
              ? record.items
                  .map((item) => ({ label: String((item as { label?: unknown })?.label || '').trim() }))
                  .filter((item) => item.label)
              : [],
          }
        })
        .filter((section) => section.location || section.items.length > 0)
    : []

export async function GET(req: Request) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.res
  const denied = requireRoles(auth, ROLES_MAINTENANCE_TEMPLATES_READ)
  if (denied && !(await canViewCuinaCentralMaintenanceTickets(auth.user))) return denied.res

  try {
    const plannerView = new URL(req.url).searchParams.get('view') === 'planner'
    const snap = await db.collection('maintenancePreventiusTemplates').get()
    const templates = snap.docs
      .map((doc) =>
        plannerView
          ? normalizePlannerTemplateDocument(doc.id, doc.data() as TemplateDocument)
          : normalizeTemplateDocument(doc.id, doc.data() as TemplateDocument)
      )
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
    return NextResponse.json({ templates })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal error'
    return NextResponse.json({ templates: [], error: message }, { status: 500 })
  }
}

type TemplateSection = { location: string; items: { label: string }[] }
type TemplatePayload = {
  name: string
  periodicity?: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'semestral' | 'yearly'
  lastDone?: string | null
  center?: string
  location?: string
  zone?: string
  primaryOperator?: string
  backupOperator?: string
  active?: boolean
  autoPlanExcludedWeeks?: string[]
  sections?: TemplateSection[]
}

export async function POST(req: Request) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.res
  const denied = requireRoles(auth, ROLES_MAINTENANCE_TEMPLATES_WRITE)
  if (denied) {
    const dataAuth = await requireMaintenanceDataAccess('edit')
    if (!dataAuth.ok) return denied.res
  }

  const { user } = auth

  try {
    const body = (await req.json()) as TemplatePayload
    const name = (body.name || '').trim()
    if (!name) return NextResponse.json({ error: 'Falten camps obligatoris' }, { status: 400 })

    const now = Date.now()
    const sections = normalizeSections(body.sections)
    const site = buildMaintenanceTemplateSitePayload(body)
    const doc = await db.collection('maintenancePreventiusTemplates').add({
      name,
      periodicity: body.periodicity || null,
      lastDone: body.lastDone || null,
      ...site,
      primaryOperator: (body.primaryOperator || '').trim(),
      backupOperator: (body.backupOperator || '').trim(),
      active: body.active !== false,
      autoPlanExcludedWeeks: Array.isArray(body.autoPlanExcludedWeeks)
        ? body.autoPlanExcludedWeeks.map((v) => String(v))
        : [],
      sections,
      createdAt: now,
      createdById: user.id,
      createdByName: user.name || '',
      updatedAt: now,
      updatedById: user.id,
      updatedByName: user.name || '',
    })

    return NextResponse.json({ id: doc.id }, { status: 201 })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
