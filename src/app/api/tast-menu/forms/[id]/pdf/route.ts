import { FieldValue } from 'firebase-admin/firestore'
import { NextRequest, NextResponse } from 'next/server'
import { firestoreAdmin, storageAdmin } from '@/lib/firebaseAdmin'
import { requireTastMenuEdit, requireTastMenuView } from '@/lib/server/tastMenuAdmin'
import { generateMenuTastingPdf } from '@/lib/tastMenu/pdf'
import { sanitizeMenuTastingSelection } from '@/lib/tastMenu/selection'
import type {
  MenuTastingCatalogSnapshot,
  MenuTastingForm,
  MenuTastingPdfDocument,
} from '@/lib/tastMenu/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const COLLECTION = 'menu_tasting_forms'

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireTastMenuEdit()
  if (!access.ok) return access.res

  const { id } = await context.params
  const formRef = firestoreAdmin.collection(COLLECTION).doc(id)
  const snapshot = await formRef.get()
  if (!snapshot.exists) {
    return NextResponse.json({ error: 'Formulari no trobat.' }, { status: 404 })
  }

  const data = snapshot.data() as Record<string, unknown>
  const catalog = data.catalogSnapshot as MenuTastingCatalogSnapshot | undefined
  if (!catalog?.aperitivos || !catalog?.stands || !catalog?.options) {
    return NextResponse.json({ error: 'El formulari no conté un catàleg vàlid.' }, { status: 409 })
  }

  try {
    const body = await req.json().catch(() => ({}))
    const storedSelection = data.selection && typeof data.selection === 'object'
      ? data.selection as Record<string, unknown>
      : {}
    const { selection, complete } = sanitizeMenuTastingSelection(
      { ...storedSelection, welcome: body?.welcome === true },
      catalog,
      { allowWelcome: true },
    )
    if (!complete) {
      return NextResponse.json(
        { error: 'Cal completar i guardar tota la selecció abans de generar el PDF.' },
        { status: 409 },
      )
    }

    const form = {
      id: snapshot.id,
      ...data,
      catalogSnapshot: catalog,
      selection,
    } as MenuTastingForm
    const generated = generateMenuTastingPdf(form)
    const documentRef = formRef.collection('documents').doc()
    const storagePath = `tast-menu/${id}/documents/${documentRef.id}.pdf`
    const createdAt = new Date().toISOString()
    const actorName = access.auth.user.name || access.auth.user.email || 'Administrador'
    const pdfDocument: MenuTastingPdfDocument = {
      id: documentRef.id,
      filename: generated.filename,
      storagePath,
      createdAt,
      createdById: access.auth.user.id,
      createdByName: actorName,
    }

    await storageAdmin.bucket().file(storagePath).save(generated.bytes, {
      resumable: false,
      contentType: 'application/pdf',
      metadata: {
        cacheControl: 'private, max-age=0, no-store',
        contentDisposition: `attachment; filename="${generated.filename}"`,
      },
    })

    const batch = firestoreAdmin.batch()
    batch.set(documentRef, pdfDocument)
    batch.update(formRef, {
      selection,
      selectionComplete: true,
      status: 'approved',
      latestPdf: pdfDocument,
      approvedAt: FieldValue.serverTimestamp(),
      approvedById: access.auth.user.id,
      approvedByName: actorName,
      reviewedAt: data.reviewedAt || FieldValue.serverTimestamp(),
      reviewedById: data.reviewedById || access.auth.user.id,
      reviewedByName: data.reviewedByName || actorName,
      updatedAt: FieldValue.serverTimestamp(),
    })
    await batch.commit()

    return NextResponse.json({
      ok: true,
      document: pdfDocument,
      downloadPath: `/api/tast-menu/forms/${encodeURIComponent(id)}/pdf?documentId=${encodeURIComponent(documentRef.id)}`,
    }, { status: 201 })
  } catch (error) {
    console.error('[tast-menu/pdf] generation failed', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'No s’ha pogut generar el PDF.' },
      { status: 500 },
    )
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireTastMenuView()
  if (!access.ok) return access.res

  const { id } = await context.params
  const formRef = firestoreAdmin.collection(COLLECTION).doc(id)
  const formSnapshot = await formRef.get()
  if (!formSnapshot.exists) {
    return NextResponse.json({ error: 'Formulari no trobat.' }, { status: 404 })
  }

  const form = formSnapshot.data() as Record<string, unknown>
  const requestedId = String(req.nextUrl.searchParams.get('documentId') || '').trim()
  let document: MenuTastingPdfDocument | undefined
  if (requestedId) {
    const documentSnapshot = await formRef.collection('documents').doc(requestedId).get()
    if (documentSnapshot.exists) document = documentSnapshot.data() as MenuTastingPdfDocument
  } else {
    document = form.latestPdf as MenuTastingPdfDocument | undefined
  }
  if (!document?.storagePath) {
    return NextResponse.json({ error: 'PDF no trobat.' }, { status: 404 })
  }

  try {
    const [buffer] = await storageAdmin.bucket().file(document.storagePath).download()
    const body = buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as ArrayBuffer
    return new NextResponse(body, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${document.filename}"`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (error) {
    console.error('[tast-menu/pdf] download failed', error)
    return NextResponse.json({ error: 'No s’ha pogut descarregar el PDF.' }, { status: 500 })
  }
}
