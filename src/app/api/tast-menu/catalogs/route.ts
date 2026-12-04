import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { NextRequest, NextResponse } from 'next/server'
import { firestoreAdmin } from '@/lib/firebaseAdmin'
import {
  TASTING_CATALOG_SEED,
  TASTING_CATALOG_SEED_DATE,
  tastingCatalogSeedSummaries,
} from '@/lib/tastMenu/catalogSeed'
import { requireTastMenuEdit, requireTastMenuView } from '@/lib/server/tastMenuAdmin'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const COLLECTION = 'menu_tasting_catalogs'

const timestampToIso = (value: unknown) =>
  value instanceof Timestamp ? value.toDate().toISOString() : null

const serializeCatalog = (doc: FirebaseFirestore.QueryDocumentSnapshot) => {
  const data = doc.data() as Record<string, unknown>
  return {
    id: doc.id,
    ...data,
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  }
}

export async function GET() {
  const access = await requireTastMenuView()
  if (!access.ok) return access.res

  const snapshot = await firestoreAdmin.collection(COLLECTION).get()
  const catalogs = snapshot.docs
    .map(serializeCatalog)
    .sort((a, b) => {
      const byMenu = String(a['menuCode']).localeCompare(String(b['menuCode']), 'ca')
      return byMenu || Number(b['version'] || 0) - Number(a['version'] || 0)
    })

  return NextResponse.json({
    catalogs,
    seedAvailable: true,
    seedDate: TASTING_CATALOG_SEED_DATE,
    seedSummaries: tastingCatalogSeedSummaries(),
  })
}

export async function POST(req: NextRequest) {
  const access = await requireTastMenuEdit()
  if (!access.ok) return access.res

  const body = await req.json().catch(() => ({}))
  const action = String(body?.action || '')
  const actor = access.auth.user

  if (action === 'import-seed') {
    const batch = firestoreAdmin.batch()
    const importedIds: string[] = []

    for (const [menuCode, content] of Object.entries(TASTING_CATALOG_SEED)) {
      const id = `${menuCode.toLowerCase()}-v1-${TASTING_CATALOG_SEED_DATE.replaceAll('-', '')}`
      const ref = firestoreAdmin.collection(COLLECTION).doc(id)
      importedIds.push(id)
      batch.set(
        ref,
        {
          ...content,
          menuCode,
          name: `${menuCode} · Catàleg base`,
          version: 1,
          status: content.verified ? 'active' : 'draft',
          seedDate: TASTING_CATALOG_SEED_DATE,
          createdById: actor.id,
          createdByName: actor.name || actor.email || 'Administrador',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      )
    }

    await batch.commit()
    return NextResponse.json({ ok: true, importedIds }, { status: 201 })
  }

  if (action === 'duplicate') {
    const sourceCatalogId = String(body?.sourceCatalogId || '').trim()
    if (!sourceCatalogId) {
      return NextResponse.json({ error: 'Falta el catàleg origen.' }, { status: 400 })
    }

    const sourceSnapshot = await firestoreAdmin.collection(COLLECTION).doc(sourceCatalogId).get()
    if (!sourceSnapshot.exists) {
      return NextResponse.json({ error: 'No s’ha trobat el catàleg origen.' }, { status: 404 })
    }

    const source = sourceSnapshot.data() || {}
    const menuCode = String(source.menuCode || '').trim().toUpperCase()
    const sameMenu = await firestoreAdmin
      .collection(COLLECTION)
      .where('menuCode', '==', menuCode)
      .get()
    const version = Math.max(0, ...sameMenu.docs.map((doc) => Number(doc.data().version || 0))) + 1
    const ref = firestoreAdmin.collection(COLLECTION).doc()
    const { createdAt: _createdAt, updatedAt: _updatedAt, ...copy } = source

    await ref.set({
      ...copy,
      name: `${menuCode} · Versió ${version}`,
      version,
      status: 'draft',
      verified: false,
      duplicatedFromId: sourceCatalogId,
      createdById: actor.id,
      createdByName: actor.name || actor.email || 'Administrador',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    })

    return NextResponse.json({ ok: true, id: ref.id }, { status: 201 })
  }

  return NextResponse.json({ error: 'Acció no vàlida.' }, { status: 400 })
}

