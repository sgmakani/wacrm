// Pure boundary for the three additional Meta Business App webhook fields.
// Never dispatch historical messages or phone echoes to customer automations.
export const fields = ['history', 'smb_app_state_sync', 'smb_message_echoes']
export const finish = 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'
export const metaId = (s: unknown): s is string => typeof s === 'string' && /^\d{1,32}$/.test(s)
type Obj = Record<string, unknown>
function object(v: unknown): Obj {
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {}
}
function list(v: unknown): Obj[] {
  return Array.isArray(v) ? v.map(object) : []
}
function clean(v: unknown, max = 200) {
  return typeof v === 'string' ? v.replace(/\0/g, '').trim().slice(0, max) : ''
}
function phone(v: unknown) {
  const s = clean(v)
  return /^\+?[\d ()-]+$/.test(s) && /^\d{5,15}$/.test(s.replace(/\D/g, ''))
    ? s.replace(/\D/g, '') : ''
}
function scoped(v: unknown) {
  const s = clean(v)
  return /^[a-z]{2}\.(?:ENT\.)?[a-z0-9]{4,100}$/i.test(s) ? s : ''
}
function time(v: unknown) {
  const n = Number(v)
  return Number.isSafeInteger(n) && n >= 1230768000 && n <= Date.now()/1000 + 300 ? n : 0
}
export function signupOptions(config: string) {
  if (!metaId(config)) throw Error('Missing Meta configuration')
  return { config_id: config, response_type: 'code', override_default_response_type: true,
    extras: { setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' } }
}
export function signupEvent(origin: string, payload: unknown) {
  if (!['https://www.facebook.com','https://web.facebook.com'].includes(origin)) return null
  try {
    const event = object(typeof payload === 'string' ? JSON.parse(payload) : payload)
    const id = object(event.data).waba_id
    return event.type === 'WA_EMBEDDED_SIGNUP' && event.event === finish && metaId(id) ? id : null
  } catch { return null }
}
export function verifiedPhone(info: unknown, id: string) {
  const v = object(info)
  return metaId(id) && v.id === id && v.platform_type === 'CLOUD_API' && v.is_on_biz_app === true
}
export function matchesBinding(config: {phone_number_id: string, waba_id: string, status: string},
  waba: string, id: string) {
  return metaId(waba) && metaId(id) && config.status === 'connected' &&
    config.phone_number_id === id && config.waba_id === waba
}
export function normalizeChange(field: string, value: unknown) {
  const v = object(value)
  const own = phone(object(v.metadata).display_phone_number)
  const rows: Obj[] = []
  let skipped = 0, progress = -1
  let declined = false
  const chunks: {phase: number, order: number}[] = []
  if (!fields.includes(field) || v.messaging_product !== 'whatsapp') throw Error('Unknown event')
  if (field === 'smb_app_state_sync') {
    for (const item of list(v.state_sync)) {
      const c = object(item.contact)
      const number = phone(c.phone_number), uid = scoped(c.user_id)
      const ts = time(object(item.metadata).timestamp)
      if (!ts || (!number && !uid) || (number && number === own) || item.type !== 'contact' ||
        (item.action !== 'add' && item.action !== 'remove')) { skipped++; continue }
      rows.push({number, uid, ts, action:item.action, name:clean(c.full_name) || clean(c.first_name)})
    }
  }
  function message(m: Obj, thread?: Obj) {
    const from = phone(m.from), to = phone(m.to)
    const group = thread && clean(thread.id).includes('@')
    const number = thread ? phone(thread.id) : from === own ? to : from
    const uid = scoped(thread?.user_id ?? (from === own ? m.to_user_id : m.from_user_id))
    const outgoing = !!own && from === own
    const ts = time(m.timestamp), id = clean(m.id, 512)
    const incoming = from ? from === number : uid && uid === scoped(m.from_user_id)
    if (!own || group || (!number && !uid) || number === own || !id || !ts ||
        (!outgoing && (!incoming || (field !== 'history') || ((!thread || to) && to !== own))) ||
        (outgoing && to && number !== to)) { skipped++; return }
    const type = clean(m.type, 48)
    const body = object(m[type])
    const media = ['image','audio','document','video'].includes(type) && metaId(body.id)
    const status = clean(object(m.history_context).status)
    const content = type === 'text' && typeof body.body === 'string'
      ? body.body.replace(/\0/g, '') : clean(body.caption,4096) || clean(body.filename) || '['+(type || 'unsupported')+']'
    rows.push({number, uid, ts, id, sender:outgoing ? 'agent' : 'customer', content,
      kind:media ? type : 'text', media:media ? body.id : null,
      placeholder:type === 'media_placeholder',
      status:status === 'played' ? 'read' : ['read','delivered','sent','failed'].includes(status)
        ? status : outgoing ? 'sent' : 'delivered'})
  }
  if (field === 'history') {
    for (const h of list(v.history)) {
      const info = object(h.metadata)
      if (list(h.errors).some(e=>Number(e.code) === 2593109)) { declined=true; continue }
      if (list(h.errors).length) { skipped++; continue }
      const phase = Number(info.phase), order = Number(info.chunk_order)
      if ([0,1,2].includes(phase) && Number.isSafeInteger(order) && order >= 0) chunks.push({phase,order})
      const p = Number(info.progress)
      if (Number.isInteger(p) && p >= 0 && p <= 100) progress = Math.max(progress,p)
      for (const t of list(h.threads)) for (const m of list(t.messages)) message(m,t)
    }
  }
  if (field !== 'smb_app_state_sync') for (const m of list(v.message_echoes)) message(m)
  if (!rows.length && !declined && !chunks.length && !skipped) skipped++
  return {rows:declined ? [] : rows, skipped, progress, declined, chunks}
}

export type SyncKind = 'history' | 'smb_app_state_sync'
export async function startSync(
  kind: SyncKind, connectedAt: string, claim: () => Promise<boolean>,
  post: (data: {messaging_product:string, sync_type:SyncKind}) => Promise<unknown>,
) {
  const age = Date.now() - Date.parse(connectedAt)
  if (!Number.isFinite(age) || age < 0 || age >= 86400000) throw Error('Outside onboarding window')
  if (!['smb_app_state_sync','history'].includes(kind) || !await claim()) throw Error('Not eligible')
  // Do not retry on an ambiguous network outcome. Meta accepts only one request per type.
  const id = object(await post({ messaging_product:'whatsapp', sync_type: kind })).request_id
  if (typeof id !== 'string' || !id.trim()) throw Error('Missing request confirmation')
  return id
}
