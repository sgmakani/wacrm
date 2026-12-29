import { createHmac, timingSafeEqual } from 'node:crypto'
import { fields, metaId, normalizeChange } from './coexistence.ts'
import { readCappedBody } from './webhook-body.ts'

// A separate test transport. Never reuse the Meta credential, host or app secret.
export type Binding = { phoneId: string, waba: string }
export type TestConnection = Binding & { key: string, secret: string }
type Transport = (url: string, init: RequestInit) => Promise<Response>
export const fictionalRecipient = '12025550142'
export const sampleText = 'Fictional delivery confirmed'

function valid(c: TestConnection) {
  return metaId(c.phoneId) && metaId(c.waba) && /^csk_test_[A-Za-z0-9_-]{32}$/.test(c.key) &&
    typeof c.secret === 'string' && c.secret.trim().length >= 16 && c.secret !== c.key
}

export function testConnection(env: Record<string,string|undefined>) {
  const c = {key:env.COSEND_TEST_KEY ?? '', secret:env.COSEND_TEST_RELAY_SECRET ?? '',
    phoneId:env.COSEND_TEST_PHONE_ID ?? '', waba:env.COSEND_TEST_WABA_ID ?? ''}
  if (env.COSEND_TEST_ENABLED !== 'true' || !env.COSEND_TEST_ACCOUNT_ID || !valid(c)) return null
  return c
}

// Only the read probe gets a network transport by default. There is no arbitrary
// endpoint, recipient, registration, import or subscription operation.
async function runtime(c: TestConnection, version: string, transport: Transport, send: boolean) {
  if (!valid(c) || !/^v\d{1,2}\.\d{1,2}$/.test(version)) throw Error('Invalid test connection')
  const url = 'https://api.cosend.app/'+version+'/'+c.phoneId+(send ? '/messages' : '?fields=id')
  const response = await transport(url, {
    method: send ? 'POST' : 'GET', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+c.key, 'Content-Type':'application/json'},
    body:send ? JSON.stringify({messaging_product:'whatsapp', to:fictionalRecipient,
      type:'text', text:{body:sampleText}}) : undefined,
  })
  if (response.status === 402) throw Error('Quota stopped')
  if (!response.ok) throw Error('Test request failed')
  const data = await response.json()
  if (send) {
    const id = data?.messages?.[0]?.id
    if (typeof id !== 'string' || !id.startsWith('wamid.') || id.length <= 6) throw Error('Unconfirmed send')
    return id as string
  }
  if (data?.id !== c.phoneId) throw Error('Test number mismatch')
  return c.phoneId
}

export function probe(c: TestConnection, version: string, transport: Transport = fetch) {
  return runtime(c, version, transport, false)
}
export function sampleSend(c: TestConnection, version: string, transport: Transport) {
  return runtime(c, version, transport, true)
}

type Row = {kind:string, id:string, label:string, text:string}
type ObjectMap = Record<string,unknown>
function object(value:unknown):ObjectMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid object')
  return value as ObjectMap
}
function list(value:unknown) {
  if (!Array.isArray(value)) throw Error('Invalid list')
  return value.map(object)
}
function string(value:unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) throw Error('Invalid value')
  return value
}

// Stored mode uses Meta envelopes but a separate, per-connection relay signature.
// Validate every change before returning any rows. Nothing goes to automations.
export async function receiveRelay(request:Request, c:TestConnection) {
  if (!valid(c)) throw Error('Invalid test connection')
  const signature = request.headers.get('x-cosend-signature-256')
  if (!signature || !/^sha256=[0-9a-f]{64}$/.test(signature)) throw Error('Invalid signature')
  const raw = await readCappedBody(request)
  if (raw === null) throw Error('Oversize')
  const expected = createHmac('sha256',c.secret).update(raw).digest()
  if (!timingSafeEqual(expected,Buffer.from(signature.slice(7),'hex'))) throw Error('Invalid signature')
  const envelope = object(JSON.parse(raw))
  if (envelope.object !== 'whatsapp_business_account') throw Error('Wrong product')
  const rows = new Map<string,Row>()
  const put = (row:Row) => rows.set(JSON.stringify([row.kind,row.id]),row)
  let changes=0, skipped=0, declined=false
  for (const entry of list(envelope.entry)) {
    if (entry.id !== c.waba) throw Error('Wrong account')
    for (const change of list(entry.changes)) {
      const v = object(change.value)
      const field = string(change.field)
      if (object(v.metadata).phone_number_id !== c.phoneId || v.messaging_product !== 'whatsapp')
        throw Error('Wrong phone')
      changes++
      if (field === 'messages') {
        for (const m of list(v.messages ?? [])) {
          if (m.type !== 'text') { skipped++; continue }
          put({kind:'message',id:string(m.id),label:'Incoming',text:string(object(m.text).body)})
        }
        for (const s of list(v.statuses ?? [])) {
          const status = string(s.status)
          if (!['sent','delivered','read','failed'].includes(status)) { skipped++; continue }
          put({kind:'status',id:string(s.id),label:'Receipt',text:status})
        }
      } else if (fields.includes(field)) {
        const batch = normalizeChange(field,v)
        skipped += batch.skipped
        declined ||= batch.declined
        for (const row of batch.rows) {
          if (field === 'smb_app_state_sync') {
            put({kind:'contact',id:string(row.number || row.uid),label:'Contact',
              text:row.action === 'remove' ? 'Removed on phone' : String(row.name || 'Added on phone')})
          } else {
            put({kind:'message',id:string(row.id),label:field === 'history' ? 'History' : 'Sent from phone',
              text:String(row.content)})
          }
        }
      } else throw Error('Unsupported field')
    }
  }
  if (!changes) throw Error('No changes')
  if (declined) for (const [key,row] of rows) if (row.label === 'History') rows.delete(key)
  return {rows:[...rows.values()],skipped,declined}
}
