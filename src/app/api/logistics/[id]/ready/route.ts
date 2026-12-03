import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { firestoreAdmin as db } from '@/lib/firebaseAdmin'
import { normalizeRole } from '@/lib/roles'

export const runtime = 'nodejs'

const COLLECTIONS = ['logistics_preparation_services', 'stage_verd'] as const

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const token = await getToken({ req })
  if (!token) {
    return NextResponse.json({ ok: false, error: 'No autenticat' }, { status: 401 })
  }
  if (normalizeRole(String((token as { role?: string }).role || '')) !== 'supervisor_logistica') {
    return NextResponse.json(
      { ok: false, error: 'Només el responsable de càrrega pot confirmar la preparació' },
      { status: 403 }
    )
  }

  const { id } = await ctx.params
  const rowId = String(id || '').trim()
  const body = (await req.json().catch(() => null)) as { confirmed?: boolean } | null
  if (!rowId) {
    return NextResponse.json({ ok: false, error: 'Falta ID' }, { status: 400 })
  }

  let docRef: FirebaseFirestore.DocumentReference | null = null
  for (const collectionName of COLLECTIONS) {
    const candidate = db.collection(collectionName).doc(rowId)
    const snap = await candidate.get()
    if (snap.exists) {
      docRef = candidate
      break
    }
  }
  if (!docRef) {
    return NextResponse.json({ ok: false, error: 'Línia no trobada' }, { status: 404 })
  }

  const confirmed = body?.confirmed === true
  const nowIso = new Date().toISOString()
  const userId = String(token.sub || '').trim()
  const userName = String((token as { name?: string }).name || '').trim()
  await docRef.update({
    PreparacioConfirmada: confirmed,
    PreparacioConfirmadaAt: confirmed ? nowIso : '',
    PreparacioConfirmadaPerUserId: confirmed ? userId : '',
    PreparacioConfirmadaPerNom: confirmed ? userName : '',
    updatedAt: nowIso,
  })

  return NextResponse.json({ ok: true, confirmed })
}
