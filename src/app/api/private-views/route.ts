import { requireAuth } from '@/lib/server/apiAuth'
import { getVisibleModules, isMaintenanceWorkerSpacesBlocked } from '@/lib/accessControl'
import { resolveAuditDepartmentForUser } from '@/lib/auditDepartment'
import { firestoreAdmin as db } from '@/lib/firebaseAdmin'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const denied = () => reply({ error: 'Accés denegat' }, 403)
const invalid = () => reply({ error: 'Paràmetres incorrectes' }, 400)
const nameOf = (v: unknown) => typeof v === 'string' ? v : null

export async function GET(req: Request) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.res
  const p = new URL(req.url).searchParams
  const view = p.get('view')
  const id = p.get('id') || ''
  const modules = getVisibleModules(auth.user)
  const has = (path: string) => modules.some(m => m.path === '/menu/' + path)
  try {
    if (view === 'templates') {
      if (!has('auditoria') || !['admin','direccio','cap'].includes(auth.role)) return denied()
      const requested = p.get('department')
      const own = resolveAuditDepartmentForUser(auth.user.department || '')
      if (auth.role === 'cap' && (!own || (requested && requested !== own))) return denied()
      const dept = auth.role === 'cap' ? own : requested
      if (dept && !['comercial','foodlovers','serveis','cuina','logistica','deco'].includes(dept)) return invalid()
      const col = db.collection('audit_templates')
      const rows = await (dept ? col.where('department','==',dept) : col)
        .select('name','department','status','blocks','updatedAt','createdAt','isVisible').get()
      return reply(rows.docs.map(doc => {
        const d = doc.data()
        const date = d.updatedAt || d.createdAt
        return { id: doc.id, name: nameOf(d.name), department: nameOf(d.department),
          status: nameOf(d.status), blocks: Array.isArray(d.blocks) ? d.blocks.length : 0,
          updatedAt: date?.toMillis?.() ?? (typeof date === 'number' || typeof date === 'string' ? date : null),
          isVisible: Boolean(d.isVisible) }
      }))
    }
    if (!id.trim() || id.includes('/') || id === '.' || id === '..' || id.length > 300) return invalid()
    if (view === 'contacts' || view === 'production') {
      if (isMaintenanceWorkerSpacesBlocked(auth.user)) return denied()
      if (view === 'contacts' ? !has('incidents') && !has('spaces') : !has('events') && !has('calendar')) return denied()
      const doc = await db.collection('finques').doc(id).get()
      const d = doc.data()
      if (!d) return reply(null,404)
      if (view === 'contacts') {
        const keys = ['nom','ubicacio','contacte','telefon','email','observacionsComercials','observacionsProduccio']
        return reply(Object.fromEntries(keys.map(k => [k, typeof d[k] === 'number' ? String(d[k]) : nameOf(d[k])])))
      }
      const produccio = Object.fromEntries(Object.entries(d.produccio || {}).filter(([key,v]) =>
        !['fitxaUrl','images','media','updatedAt'].includes(key) &&
        (typeof v === 'string' || (Array.isArray(v) && v.every(x => typeof x === 'string')))))
      return reply({ nom: nameOf(d.nom), ln: nameOf(d.ln), produccio })
    }
    if (view !== 'responsables') return invalid()
    if (!has('incidents')) return denied()
    const [stage, ...teams] = await Promise.all([
      db.collection('stage_verd').where('code','==',id).select('Comercial').limit(1).get(),
      db.collection('quadrantsServeis').doc(id).get(),
      db.collection('quadrantsLogistica').doc(id).get(),
      db.collection('quadrantsCuina').doc(id).get(),
    ])
    const [serveis,logistica,cuina] = teams.map(t => nameOf(t.data()?.responsable?.responsableName))
    return reply({ comercial: nameOf(stage.docs[0]?.data()?.Comercial), serveis, logistica, cuina })
  } catch {
    return reply({ error: 'Consulta no disponible' }, 503)
  }
}
