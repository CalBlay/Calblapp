import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { NextRequest, NextResponse } from 'next/server'
import { firestoreAdmin } from '@/lib/firebaseAdmin'
import { requireTastMenuEdit, requireTastMenuView } from '@/lib/server/tastMenuAdmin'
import { sanitizeMenuTastingSelection } from '@/lib/tastMenu/selection'
import type { MenuTastingCatalogSnapshot } from '@/lib/tastMenu/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const COLLECTION = 'menu_tasting_forms'

const timestampToIso = (value: unknown) =>
  value instanceof Timestamp ? value.toDate().toISOString() : null

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireTastMenuView()
  if (!access.ok) return access.res

  const { id } = await context.params
  const snapshot = await firestoreAdmin.collection(COLLECTION).doc(id).get()
  if (!snapshot.exists) {
    return NextResponse.json({ error: 'Esborrany no trobat.' }, { status: 404 })
  }

  const data = snapshot.data() as Record<string, unknown>
  return NextResponse.json({
    form: {
      id: snapshot.id,
      ...data,
      createdAt: timestampToIso(data.createdAt),
      updatedAt: timestampToIso(data.updatedAt),
    },
  })
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireTastMenuEdit()
  if (!access.ok) return access.res

  const { id } = await context.params
  const ref = firestoreAdmin.collection(COLLECTION).doc(id)
  const snapshot = await ref.get()
  if (!snapshot.exists) {
    return NextResponse.json({ error: 'Esborrany no trobat.' }, { status: 404 })
  }

  const data = snapshot.data() as Record<string, unknown>
  const editableStatuses = new Set(['draft', 'submitted', 'under_review'])
  if (!editableStatuses.has(String(data.status || ''))) {
    return NextResponse.json(
      { error: 'Aquest formulari ja està autoritzat i no es pot modificar.' },
      { status: 409 },
    )
  }

  const catalog = data.catalogSnapshot as MenuTastingCatalogSnapshot | undefined
  if (!catalog?.aperitivos || !catalog?.stands || !catalog?.options) {
    return NextResponse.json(
      { error: 'L’esborrany no conté una còpia vàlida del catàleg.' },
      { status: 409 },
    )
  }

  const body = await req.json().catch(() => ({}))
  try {
    const { selection, complete } = sanitizeMenuTastingSelection(
      body?.selection,
      catalog,
      { allowWelcome: true },
    )
    const isReview = data.status === 'submitted' || data.status === 'under_review'
    const actorName = access.auth.user.name || access.auth.user.email || 'Administrador'
    await ref.update({
      selection,
      selectionComplete: complete,
      status: isReview ? 'under_review' : data.status,
      ...(isReview ? {
        reviewedAt: FieldValue.serverTimestamp(),
        reviewedById: access.auth.user.id,
        reviewedByName: actorName,
      } : {}),
      updatedAt: FieldValue.serverTimestamp(),
      updatedById: access.auth.user.id,
      updatedByName: actorName,
    })
    return NextResponse.json({
      ok: true,
      selectionComplete: complete,
      status: isReview ? 'under_review' : data.status,
    })
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'La selecció no és vàlida.' },
      { status: 400 },
    )
  }
}
