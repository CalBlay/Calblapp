import { createHash } from 'node:crypto'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { NextRequest, NextResponse } from 'next/server'
import { firestoreAdmin } from '@/lib/firebaseAdmin'
import { sanitizeMenuTastingSelection } from '@/lib/tastMenu/selection'
import type { MenuTastingCatalogSnapshot } from '@/lib/tastMenu/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const FORMS_COLLECTION = 'menu_tasting_forms'
const LINKS_COLLECTION = 'menu_tasting_links'
const TOKEN_PATTERN = /^[a-f0-9]{48}$/

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')
const timestampToIso = (value: unknown) =>
  value instanceof Timestamp ? value.toDate().toISOString() : null

const invalidLink = () => NextResponse.json(
  { error: 'Aquest enllaç no existeix o ja no està actiu.' },
  { status: 404 },
)

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params
  if (!TOKEN_PATTERN.test(token)) return invalidLink()

  const linkSnapshot = await firestoreAdmin.collection(LINKS_COLLECTION).doc(tokenHash(token)).get()
  const link = linkSnapshot.data()
  if (!linkSnapshot.exists || link?.active !== true || !link?.formId) return invalidLink()

  const formSnapshot = await firestoreAdmin.collection(FORMS_COLLECTION).doc(String(link.formId)).get()
  if (!formSnapshot.exists) return invalidLink()
  const form = formSnapshot.data() as Record<string, unknown>
  if (form.publicLinkActive !== true || form.publicToken !== token) return invalidLink()

  return NextResponse.json({
    form: {
      eventName: String(form.eventName || ''),
      eventCode: String(form.eventCode || ''),
      tastingDate: String(form.tastingDate || ''),
      tastingTime: String(form.tastingTime || ''),
      location: String(form.location || ''),
      menuCode: String(form.menuCode || ''),
      catalogVersion: Number(form.catalogVersion || 1),
      catalogSnapshot: form.catalogSnapshot,
      selection: form.selection ?? null,
      status: form.submittedAt ? 'submitted' : String(form.status || 'draft'),
      submittedAt: timestampToIso(form.submittedAt),
    },
  })
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params
  if (!TOKEN_PATTERN.test(token)) return invalidLink()
  const body = await req.json().catch(() => ({}))

  try {
    const result = await firestoreAdmin.runTransaction(async (transaction) => {
      const linkRef = firestoreAdmin.collection(LINKS_COLLECTION).doc(tokenHash(token))
      const linkSnapshot = await transaction.get(linkRef)
      const link = linkSnapshot.data()
      if (!linkSnapshot.exists || link?.active !== true || !link?.formId) {
        throw new Error('INVALID_LINK')
      }

      const formRef = firestoreAdmin.collection(FORMS_COLLECTION).doc(String(link.formId))
      const formSnapshot = await transaction.get(formRef)
      if (!formSnapshot.exists) throw new Error('INVALID_LINK')
      const form = formSnapshot.data() as Record<string, unknown>
      if (form.publicLinkActive !== true || form.publicToken !== token) {
        throw new Error('INVALID_LINK')
      }
      if (form.submittedAt || form.status === 'submitted' || form.status === 'approved') {
        throw new Error('ALREADY_SUBMITTED')
      }

      const catalog = form.catalogSnapshot as MenuTastingCatalogSnapshot | undefined
      if (!catalog?.aperitivos || !catalog?.stands || !catalog?.options) {
        throw new Error('INVALID_CATALOG')
      }
      const { selection, complete } = sanitizeMenuTastingSelection(body?.selection, catalog)
      if (!complete) throw new Error('INCOMPLETE')

      transaction.update(formRef, {
        selection,
        selectionComplete: true,
        status: 'submitted',
        submittedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      })
      transaction.update(linkRef, { submittedAt: FieldValue.serverTimestamp() })
      return { eventCode: String(form.eventCode || '') }
    })

    return NextResponse.json({ ok: true, reference: result.eventCode })
  } catch (error) {
    const code = error instanceof Error ? error.message : ''
    if (code === 'INVALID_LINK') return invalidLink()
    if (code === 'ALREADY_SUBMITTED') {
      return NextResponse.json({ error: 'Aquesta selecció ja ha estat enviada.' }, { status: 409 })
    }
    if (code === 'INCOMPLETE') {
      return NextResponse.json(
        { error: 'Cal completar totes les seleccions obligatòries abans d’enviar.' },
        { status: 400 },
      )
    }
    if (code === 'INVALID_CATALOG') {
      return NextResponse.json({ error: 'El formulari no conté un catàleg vàlid.' }, { status: 409 })
    }
    return NextResponse.json({ error: 'No s’ha pogut enviar la selecció.' }, { status: 500 })
  }
}
