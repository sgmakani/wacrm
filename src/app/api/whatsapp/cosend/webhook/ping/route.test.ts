import { createHmac, randomBytes } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { POST } from './route'

const key = randomBytes(32).toString('hex')
const body = '{ "type": "ping", "object": "event" }'
function req(offset=0, raw=body, alter=false, rotate=false) {
  const t = Math.floor(Date.now()/1000)+offset
  const sig = createHmac('sha256',key).update(t+'.'+raw).digest('hex')
  const old = rotate ? 'v1='+'0'.repeat(64)+',' : ''
  return new Request('https://example.invalid/', {method:'POST',body:alter?raw+' ':raw,
    headers:{'Cosend-Signature':'t='+t+','+old+'v1='+sig}})
}
afterEach(()=>vi.unstubAllEnvs())
it('locks without the dedicated signing secret',async()=>{
  vi.stubEnv('COSEND_PING_SECRET','')
  expect((await POST(req())).status).toBe(404)
})
it('accepts only a signed current ping, including during rotation',async()=>{
  vi.stubEnv('COSEND_PING_SECRET',key)
  expect((await POST(req())).status).toBe(200)
  expect((await POST(req(0,body,false,true))).status).toBe(200)
  expect((await POST(req(0,body,true))).status).toBe(403)
  expect((await POST(req(-360))).status).toBe(403)
  expect((await POST(req(360))).status).toBe(403)
  expect((await POST(req(0,'{"type":"message.received"}'))).status).toBe(422)
  expect((await POST(req(0,'{'))).status).toBe(400)
  expect((await POST(req(0,' '.repeat(65537)))).status).toBe(413)
})
