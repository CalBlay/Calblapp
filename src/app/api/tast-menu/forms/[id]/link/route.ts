import { createHash, randomBytes } from 'node:crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { NextRequest, NextResponse } from 'next/server'
import { firestoreAdmin } from '@/lib/firebaseAdmin'
import { requireTastMenuAdmin } from '@/lib/server/tastMenuAdmin'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const FORMS_COLLECTION = 'menu_tasting_forms'
const LINKS_COLLECTION = 'menu_tasting_links'

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireTastMenuAdmin()
  if (!access.ok) return access.res

  const { id } = await context.params
  const formRef = firestoreAdmin.collection(FORMS_COLLECTION).doc(id)
  const snapshot = await formRef.get()
  if (!snapshot.exists) {
    return NextResponse.json({ error: 'Esborrany no trobat.' }, { status: 404 })
  }

  const data = snapshot.data() as Record<string, unknown>
  if (data.submittedAt || data.status === 'submitted' || data.status === 'approved') {
    return NextResponse.json(
      { error: 'La selecció ja ha estat enviada i aquest enllaç no es pot regenerar.' },
      { status: 409 },
    )
  }

  const body = await req.json().catch(() => ({}))
  const regenerate = body?.action === 'regenerate'
  const existingToken = String(data.publicToken || '')
  if (existingToken && data.publicLinkActive === true && !regenerate) {
    return NextResponse.json({
      ok: true,
      token: existingToken,
      path: `/tast-menu/${existingToken}`,
      existing: true,
    })
  }

  const token = randomBytes(24).toString('hex')
  const batch = firestoreAdmin.batch()
  if (existingToken) {
    batch.delete(firestoreAdmin.collection(LINKS_COLLECTION).doc(tokenHash(existingToken)))
  }
  batch.set(firestoreAdmin.collection(LINKS_COLLECTION).doc(tokenHash(token)), {
    formId: id,
    active: true,
    createdAt: FieldValue.serverTimestamp(),
    createdById: access.auth.user.id,
  })
  batch.update(formRef, {
    publicToken: token,
    publicLinkActive: true,
    publicLinkCreatedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    updatedById: access.auth.user.id,
    updatedByName: access.auth.user.name || access.auth.user.email || 'Administrador',
  })
  await batch.commit()

  return NextResponse.json({ ok: true, token, path: `/tast-menu/${token}` }, { status: 201 })
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireTastMenuAdmin()
  if (!access.ok) return access.res

  const { id } = await context.params
  const formRef = firestoreAdmin.collection(FORMS_COLLECTION).doc(id)
  const snapshot = await formRef.get()
  if (!snapshot.exists) {
    return NextResponse.json({ error: 'Esborrany no trobat.' }, { status: 404 })
  }

  const token = String(snapshot.data()?.publicToken || '')
  const batch = firestoreAdmin.batch()
  if (token) batch.delete(firestoreAdmin.collection(LINKS_COLLECTION).doc(tokenHash(token)))
  batch.update(formRef, {
    publicToken: FieldValue.delete(),
    publicLinkActive: false,
    updatedAt: FieldValue.serverTimestamp(),
    updatedById: access.auth.user.id,
    updatedByName: access.auth.user.name || access.auth.user.email || 'Administrador',
  })
  await batch.commit()

  return NextResponse.json({ ok: true })
}
