import { createHmac, timingSafeEqual } from 'node:crypto'
import { readCappedBody } from '../../../../../../lib/whatsapp/webhook-body.ts'

// Only the Developer dashboard test. No phone, CRM, DB or outbound access.
export async function POST(request: Request) {
  const reject = (status: number) => new Response(null, { status })
  const secret = process.env.COSEND_PING_SECRET
  if (!secret || secret.length < 16) return reject(404)
  const parts = (request.headers.get('cosend-signature') ?? '').split(',').map(p => p.trim())
  const timestamps = parts.filter(p => p.startsWith('t='))
  const t = timestamps[0]?.slice(2)
  if (timestamps.length !== 1 || !/^\d{10}$/.test(t) ||
      Math.abs(Math.floor(Date.now()/1000) - Number(t)) > 300) return reject(403)
  try {
    const raw = await readCappedBody(request, 65536)
    if (raw === null) return reject(413)
    const expected = createHmac('sha256',secret).update(t+'.'+raw).digest()
    const valid = parts.some(p => /^v1=[a-f0-9]{64}$/.test(p) &&
      timingSafeEqual(expected,Buffer.from(p.slice(3),'hex')))
    if (!valid) return reject(403)
    const event = JSON.parse(raw)
    if (event?.type !== 'ping') return reject(422)
    return Response.json({received:'ping'})
  } catch { return reject(400) }
}
