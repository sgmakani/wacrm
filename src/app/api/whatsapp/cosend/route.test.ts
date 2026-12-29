import { afterEach,describe,expect,it,vi } from 'vitest'
import { POST } from './route'
import { POST as relay } from './webhook/route'
import { fixture, signedRequest } from '@/lib/whatsapp/cosend-rehearsal'
import { requireRole } from '@/lib/auth/account'

vi.mock('@/lib/auth/account',()=>({
  requireRole:vi.fn(async()=>({accountId:'owner-account',userId:'fiction'})),
  UnauthorizedError:class extends Error {},ForbiddenError:class extends Error {},
  toErrorResponse:()=>new Response(null,{status:403}),
}))
vi.mock('@/lib/rate-limit',()=>({
  RATE_LIMITS:{whatsappAdmin:{}},checkRateLimit:()=>({success:true}),
  rateLimitResponse:()=>new Response(null,{status:429}),
}))
vi.mock('@supabase/supabase-js',()=>({
  createClient:()=>({from:()=>({
    select(){return this},eq(){return this},order(){return this},limit(){return this},
    maybeSingle:async()=>({data:null,error:null}),
    upsert:async()=>({error:null}),
  })}),
}))
const {c,envelope}=fixture()
function enable(account='owner-account') {
  vi.stubEnv('COSEND_TEST_ENABLED','true')
  vi.stubEnv('COSEND_TEST_ACCOUNT_ID',account)
  vi.stubEnv('COSEND_TEST_PHONE_ID',c.phoneId)
  vi.stubEnv('COSEND_TEST_WABA_ID',c.waba)
  vi.stubEnv('COSEND_TEST_RELAY_SECRET',c.secret)
  vi.stubEnv('COSEND_TEST_KEY',c.key)
}
const request=(action:string,origin='https://example.invalid')=>new Request(
  'https://example.invalid/api/whatsapp/cosend?action='+action,
  {method:'POST',headers:{origin,'Content-Type':'application/json'},body:'{}'})
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
describe('Cosend test isolation',()=>{
  it('requires owner and uses no network for rehearsal',async()=>{
    const network=vi.fn()
    vi.stubGlobal('fetch',network)
    vi.stubEnv('COSEND_TEST_ENABLED','false')
    const response=await POST(request('rehearse'))
    expect(requireRole).toHaveBeenCalledWith('owner')
    const body=await response.json()
    expect(body.enabled).toBe(false)
    expect(body.preview).toHaveLength(6)
    expect(network).not.toHaveBeenCalled()
  })
  it('rejects a different origin, live actions and another account',async()=>{
    const network=vi.fn()
    vi.stubGlobal('fetch',network)
    enable()
    expect((await POST(request('probe','https://other.invalid'))).status).toBe(403)
    for (const action of ['send','subscribe','history','register','finish'])
      expect((await POST(request(action))).status).toBe(403)
    enable('different')
    expect((await POST(request('probe'))).status).toBe(403)
    expect(network).not.toHaveBeenCalled()
  })
  it('checks only the bound test phone and returns no credential',async()=>{
    enable()
    const network=vi.fn(async()=>Response.json({id:c.phoneId}))
    vi.stubGlobal('fetch',network)
    const response=await POST(request('probe'))
    expect(await response.json()).toEqual({verified:true,latest:null})
    expect(network).toHaveBeenCalledTimes(1)
    expect(network).toHaveBeenCalledWith(expect.stringContaining('https://api.cosend.app/'),
      expect.objectContaining({method:'GET',redirect:'error'}))
  })
  it('acknowledges signed stored-mode deliveries only when configured',async()=>{
    vi.stubEnv('COSEND_TEST_ENABLED','false')
    expect((await relay(signedRequest(c.secret,envelope))).status).toBe(404)
    enable()
    expect((await relay(signedRequest('wrong',envelope))).status).toBe(403)
    expect((await relay(signedRequest(c.secret,envelope))).status).toBe(204)
    vi.stubEnv('COSEND_TEST_KEY',c.key.replace('test','live'))
    expect((await relay(signedRequest(c.secret,envelope))).status).toBe(404)
  })
})
