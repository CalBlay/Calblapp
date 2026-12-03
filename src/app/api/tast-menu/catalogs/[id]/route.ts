import { FieldValue } from 'firebase-admin/firestore'
import { NextRequest, NextResponse } from 'next/server'
import { firestoreAdmin } from '@/lib/firebaseAdmin'
import { requireTastMenuAdmin } from '@/lib/server/tastMenuAdmin'
import type { MenuTastingCatalogStatus } from '@/lib/tastMenu/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const COLLECTION = 'menu_tasting_catalogs'
const VALID_STATUSES = new Set<MenuTastingCatalogStatus>([
  'draft',
  'active',
  'inactive',
  'archived',
])

const cleanText = (value: unknown, maxLength: number) => String(value ?? '').trim().slice(0, maxLength)

function sanitizeCatalogContent(raw: unknown, menuCode: string) {
  if (!raw || typeof raw !== 'object') throw new Error('El contingut del catàleg no és vàlid.')
  const input = raw as Record<string, unknown>
  const name = cleanText(input.name, 120)
  const source = cleanText(input.source, 300)
  if (!name) throw new Error('El catàleg ha de tenir un nom.')

  if (!Array.isArray(input.aperitivos) || input.aperitivos.length === 0 || input.aperitivos.length > 100) {
    throw new Error('El catàleg ha de tenir entre 1 i 100 aperitius.')
  }
  const aperitivos = input.aperitivos.map((row) => {
    if (!Array.isArray(row)) throw new Error('Hi ha un aperitiu no vàlid.')
    const lines = row.map((line) => cleanText(line, 240)).filter(Boolean).slice(0, 4)
    if (lines.length === 0) throw new Error('Tots els aperitius han de tenir nom.')
    return lines
  })

  if (!Array.isArray(input.stands) || input.stands.length === 0 || input.stands.length > 50) {
    throw new Error('El catàleg ha de tenir entre 1 i 50 paradetes.')
  }
  const stands = input.stands.map((rawStand) => {
    if (!rawStand || typeof rawStand !== 'object') throw new Error('Hi ha una paradeta no vàlida.')
    const stand = rawStand as Record<string, unknown>
    const title = cleanText(stand.title, 120)
    if (!title) throw new Error('Totes les paradetes han de tenir títol.')
    const rawLines = Array.isArray(stand.lines) ? stand.lines : []
    const lines = rawLines.slice(0, 50).map((row) => {
      const values = Array.isArray(row) ? row : [row]
      return values.map((value) => cleanText(value, 240)).filter(Boolean).slice(0, 4)
    }).filter((row) => row.length > 0)
    const dishes = (Array.isArray(stand.dishes) ? stand.dishes : [])
      .map((dish) => cleanText(dish, 240))
      .filter(Boolean)
      .slice(0, 50)
    return {
      title,
      icon: cleanText(stand.icon, 50) || 'cocinados',
      color: cleanText(stand.color, 12).replace(/^#/, '') || 'A66E43',
      lines,
      note: cleanText(stand.note, 500),
      dishes,
    }
  })

  if (!Array.isArray(input.options) || input.options.length === 0 || input.options.length > 20) {
    throw new Error('El catàleg ha de tenir entre 1 i 20 regles de selecció.')
  }
  const usedIds = new Set<string>()
  const options = input.options.map((rawOption, index) => {
    if (!rawOption || typeof rawOption !== 'object') throw new Error('Hi ha una regla no vàlida.')
    const option = rawOption as Record<string, unknown>
    const aperitiuCount = Number(option.aperitivos)
    const standCount = Number(option.stands)
    if (!Number.isInteger(aperitiuCount) || aperitiuCount < 1 || aperitiuCount > aperitivos.length) {
      throw new Error('La quantitat d’aperitius d’una regla no és vàlida.')
    }
    if (!Number.isInteger(standCount) || standCount < 0 || standCount > stands.length) {
      throw new Error('La quantitat de paradetes d’una regla no és vàlida.')
    }
    const baseId = cleanText(option.id, 60).replace(/[^a-zA-Z0-9_-]+/g, '-') || `opcio-${index + 1}`
    let id = baseId
    let suffix = 2
    while (usedIds.has(id)) id = `${baseId}-${suffix++}`
    usedIds.add(id)
    return {
      id,
      aperitivos: aperitiuCount,
      stands: standCount,
      label: cleanText(option.label, 160) || `${aperitiuCount} aperitius + ${standCount} paradetes`,
    }
  })

  return {
    name,
    label: menuCode,
    source,
    fixedStands: input.fixedStands === true,
    verified: false,
    aperitivos,
    stands,
    options,
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireTastMenuAdmin()
  if (!access.ok) return access.res

  const { id } = await context.params
  const ref = firestoreAdmin.collection(COLLECTION).doc(id)
  const currentSnapshot = await ref.get()
  if (!currentSnapshot.exists) {
    return NextResponse.json({ error: 'Catàleg no trobat.' }, { status: 404 })
  }

  const body = await req.json().catch(() => ({}))
  const action = String(body?.action || '')
  const current = currentSnapshot.data() || {}

  if (action === 'save-content') {
    if (current.status !== 'draft') {
      return NextResponse.json(
        { error: 'Només es poden editar catàlegs en estat Esborrany. Crea una nova versió.' },
        { status: 409 },
      )
    }
    try {
      const catalog = sanitizeCatalogContent(body?.catalog, String(current.menuCode || ''))
      await ref.update({
        ...catalog,
        updatedAt: FieldValue.serverTimestamp(),
        updatedById: access.auth.user.id,
        updatedByName: access.auth.user.name || access.auth.user.email || 'Administrador',
      })
      return NextResponse.json({ ok: true })
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'El contingut del catàleg no és vàlid.' },
        { status: 400 },
      )
    }
  }

  const status = String(body?.status || '') as MenuTastingCatalogStatus
  if (!VALID_STATUSES.has(status)) {
    return NextResponse.json({ error: 'Estat no vàlid.' }, { status: 400 })
  }

  const batch = firestoreAdmin.batch()

  if (status === 'active') {
    const menuCode = String(current.menuCode || '')
    const activeSnapshot = await firestoreAdmin
      .collection(COLLECTION)
      .where('menuCode', '==', menuCode)
      .where('status', '==', 'active')
      .get()
    activeSnapshot.docs.forEach((doc) => {
      if (doc.id !== id) {
        batch.update(doc.ref, {
          status: 'inactive',
          updatedAt: FieldValue.serverTimestamp(),
        })
      }
    })
  }

  batch.update(ref, {
    status,
    verified: status === 'active' ? true : current.verified === true,
    updatedAt: FieldValue.serverTimestamp(),
    updatedById: access.auth.user.id,
    updatedByName: access.auth.user.name || access.auth.user.email || 'Administrador',
  })
  await batch.commit()

  return NextResponse.json({ ok: true })
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const access = await requireTastMenuAdmin()
  if (!access.ok) return access.res

  const { id } = await context.params
  const ref = firestoreAdmin.collection(COLLECTION).doc(id)
  const snapshot = await ref.get()
  if (!snapshot.exists) {
    return NextResponse.json({ error: 'Catàleg no trobat.' }, { status: 404 })
  }

  const used = await firestoreAdmin
    .collection('menu_tasting_forms')
    .where('catalogId', '==', id)
    .limit(1)
    .get()
  if (!used.empty) {
    return NextResponse.json(
      { error: 'Aquest catàleg ja s’ha utilitzat. Arxiva’l per conservar l’històric.' },
      { status: 409 },
    )
  }

  await ref.delete()
  return NextResponse.json({ ok: true })
}

