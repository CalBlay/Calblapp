import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { NextRequest, NextResponse } from 'next/server'
import { firestoreAdmin } from '@/lib/firebaseAdmin'
import { requireTastMenuEdit, requireTastMenuView } from '@/lib/server/tastMenuAdmin'
import { detectTastingMenuCode, tastingFormDocumentId } from '@/lib/tastMenu/menuCode'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const COLLECTION = 'menu_tasting_forms'

const timestampToIso = (value: unknown) =>
  value instanceof Timestamp ? value.toDate().toISOString() : null

export async function GET() {
  const access = await requireTastMenuView()
  if (!access.ok) return access.res

  const snapshot = await firestoreAdmin.collection(COLLECTION).get()
  const forms = snapshot.docs
    .map((doc) => {
      const data = doc.data() as Record<string, unknown>
      const { catalogSnapshot: _catalogSnapshot, ...summary } = data
      return {
        id: doc.id,
        ...summary,
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      }
    })
    .sort((a, b) => String(b['tastingDate'] || '').localeCompare(String(a['tastingDate'] || '')))

  return NextResponse.json({ forms })
}

export async function POST(req: NextRequest) {
  const access = await requireTastMenuEdit()
  if (!access.ok) return access.res

  const body = await req.json().catch(() => ({}))
  const sourceEventId = String(body?.sourceEventId || '').trim()
  const occurrenceType = String(body?.occurrenceType || '').trim()
  const service = String(body?.service || '').trim()
  const menuCode = detectTastingMenuCode(body?.menuCode || service)

  if (!sourceEventId || !occurrenceType || !menuCode) {
    return NextResponse.json(
      { error: 'Falten la vinculació de la PM o un menú CB2–CB5 reconegut.' },
      { status: 400 },
    )
  }

  const catalogSnapshot = await firestoreAdmin
    .collection('menu_tasting_catalogs')
    .where('menuCode', '==', menuCode)
    .where('status', '==', 'active')
    .limit(1)
    .get()
  if (catalogSnapshot.empty) {
    return NextResponse.json(
      { error: `No hi ha cap catàleg actiu i validat per al menú ${menuCode}.` },
      { status: 409 },
    )
  }

  const catalogDoc = catalogSnapshot.docs[0]
  const catalog = catalogDoc.data()
  const id = tastingFormDocumentId(sourceEventId, occurrenceType)
  const ref = firestoreAdmin.collection(COLLECTION).doc(id)
  const existing = await ref.get()
  if (existing.exists) {
    return NextResponse.json({ ok: true, id, alreadyExists: true })
  }

  await ref.set({
    sourceEventId,
    occurrenceType,
    groupOccurrenceId: String(body?.groupOccurrenceId || ''),
    eventName: String(body?.eventName || ''),
    eventCode: String(body?.eventCode || ''),
    tastingDate: String(body?.tastingDate || ''),
    tastingTime: String(body?.tastingTime || ''),
    location: String(body?.location || ''),
    pax: Number.isFinite(Number(body?.pax)) ? Number(body.pax) : null,
    service,
    menuCode,
    catalogId: catalogDoc.id,
    catalogVersion: Number(catalog.version || 1),
    catalogSnapshot: catalog,
    status: 'draft',
    createdById: access.auth.user.id,
    createdByName: access.auth.user.name || access.auth.user.email || 'Administrador',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  })

  return NextResponse.json({ ok: true, id }, { status: 201 })
}

