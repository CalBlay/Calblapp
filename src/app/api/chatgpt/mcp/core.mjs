// CalBlay MCP pilot. All calls are read-only and scoped to one OAuth subject.
export const scope = 'calblay.events.read'
export const tools = ['resum_confirmats', 'llistar_confirmats'].map(name => ({
  name,
  description: (name === 'resum_confirmats' ? 'Nombre de serveis i comensals coneguts' : 'Codi, data i comensals, màxim 100 serveis') +
    " dels confirmats per data d'inici registrada, ambdós extrems inclosos. Màxim 31 dies.",
  inputSchema: { type:'object', additionalProperties:false, required:['des','fins'],
    properties:{ des:{type:'string',format:'date'}, fins:{type:'string',format:'date'} } },
  annotations:{ readOnlyHint:true, destructiveHint:false, openWorldHint:false },
  securitySchemes:[{type:'oauth2', scopes:[scope]}]
}))

export function validRange(args) {
  if (!args || Object.keys(args).length !== 2) return false
  for (const date of [args.des,args.fins]) {
    if (typeof date !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) return false
  }
  return args.des <= args.fins && Date.parse(args.fins)-Date.parse(args.des) <= 30*86400000
}

export function accepts(t, cfg, now) {
  return t?.active === true && t.iss === cfg.issuer && t.sub === cfg.subject &&
    t.client_id === cfg.client && Number.isSafeInteger(t.exp) && t.exp > now &&
    (t.nbf === undefined || (Number.isSafeInteger(t.nbf) && t.nbf <= now)) &&
    (Array.isArray(t.aud) ? t.aud : [t.aud]).includes(cfg.resource) &&
    typeof t.scope === 'string' && t.scope.split(' ').includes(scope)
}

export function adminAllowed(user, email, sessionId, documentId) {
  return Boolean(sessionId && documentId === sessionId && user && (user.userId || documentId) === sessionId &&
    email && user.email === email && user.disabled !== true &&
    user.active !== false && user.isActive !== false &&
    (user.role === 'admin' || user.isAdmin === true))
}

export function summarize(rows, detail) {
  if (rows.length > 1000 || (detail && rows.length > 100)) throw new Error('Narrow range')
  const items = rows.map(row => {
    const value = row.NumPax
    const n = typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value.trim())) ? Number(value) : NaN
    const code = String(row.code || row.C_digo || '')
    return { data:String(row.DataInici).slice(0,10), codi:/^[A-Za-z0-9._/-]{1,60}$/.test(code) ? code : null,
      pax:Number.isSafeInteger(n) && n >= 0 ? n : null }
  })
  return { serveis:items.length, comensalsConeguts:items.reduce((sum,i)=>sum+(i.pax ?? 0),0),
    sensePax:items.filter(i=>i.pax === null).length, ...(detail ? {items} : {}) }
}
