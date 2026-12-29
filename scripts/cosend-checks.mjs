import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture, rehearse, signedRequest } from '../src/lib/whatsapp/cosend-rehearsal.ts'
import { probe, receiveRelay, sampleSend, testConnection, fictionalRecipient } from '../src/lib/whatsapp/cosend.ts'
import { handleRelay } from '../src/lib/whatsapp/cosend-receipts.ts'

const {c,envelope}=fixture()
const env={COSEND_TEST_ENABLED:'true',COSEND_TEST_ACCOUNT_ID:'fiction',
  COSEND_TEST_PHONE_ID:c.phoneId,COSEND_TEST_WABA_ID:c.waba,COSEND_TEST_RELAY_SECRET:c.secret,COSEND_TEST_KEY:c.key}
const request=(e=envelope)=>signedRequest(c.secret,e)
test('complete preview without a fetch call',async()=>{
  const prior=globalThis.fetch
  globalThis.fetch=()=>{throw Error('External fetch')}
  try {
    assert.deepEqual((await rehearse()).map(x=>x.label),
      ['Contact','History','Incoming','Sent from phone','CRM reply','Receipt'])
  } finally {globalThis.fetch=prior}
})
test('no partial configuration',()=>{
  assert.deepEqual(testConnection(env),c)
  for (const k of Object.keys(env)) assert.equal(testConnection({...env,[k]:''}),null)
})
for (const key of [c.key.replace('test','live'),c.key.replace('csk','cok'),'token','csk_test_x']) {
  test('deny wrong credential class or length '+key.slice(0,5)+' '+key.length,async()=>{
    let calls=0
    await assert.rejects(probe({...c,key},'v26.0',()=>{calls++}))
    assert.equal(calls,0)
  })
}
test('read only test probe with scoped key',async()=>{
  assert.equal(await probe(c,'v26.0',async(url,init)=>{
    assert.equal(url,'https://api.cosend.app/v26.0/'+c.phoneId+'?fields=id')
    assert.equal(init.headers.Authorization,'Bearer '+c.key)
    assert.equal(init.redirect,'error')
    assert.equal(init.method,'GET')
    assert.equal(init.body,undefined)
    return Response.json({id:c.phoneId})
  }),c.phoneId)
})
test('reject unverified number',async()=>{
  await assert.rejects(probe(c,'v26.0',async()=>Response.json({id:'999'})),/mismatch/)
})
test('reject path and version overrides before transport',async()=>{
  let calls=0
  for (const [version,phoneId] of [['v26.0/../',c.phoneId],['v26.0','123/overrides']])
    await assert.rejects(probe({...c,phoneId},version,()=>{calls++}))
  assert.equal(calls,0)
})
test('only fictional destination and one request, incl. uncertain delivery',async()=>{
  for (const status of [401,402,403,404,429,500,504,0,200]) {
    let calls=0
    await assert.rejects(sampleSend(c,'v26.0',async(url,init)=>{
      calls++
      assert.equal(JSON.parse(init.body).to,fictionalRecipient)
      if (!status) throw Error('Timeout')
      return Response.json({},{status})
    }),status===402?/Quota/:/failed|Timeout|Unconfirmed/)
    assert.equal(calls,1)
  }
})
test('duplicate inbound item appears once',async()=>{
  const {rows}=await receiveRelay(request(),c)
  assert.equal(rows.filter(x=>x.label==='Incoming').length,1)
})
test('bad signature, Meta-only signature and changed body rejected',async()=>{
  const r=request()
  for (const headers of [{},{'X-Hub-Signature-256':r.headers.get('X-Cosend-Signature-256')},
    {'X-Cosend-Signature-256':'sha256=x'},r.headers]) {
    await assert.rejects(receiveRelay(new Request(r.url,{method:'POST',headers,body:JSON.stringify(envelope)+' '}),c))
  }
})
test('different relay secret rejected',async()=>{
  await assert.rejects(receiveRelay(request(),fixture().c))
})
test('size cap enforced',async()=>{
  const r=request()
  r.headers.set('content-length','4194305')
  await assert.rejects(receiveRelay(r,c),/Oversize/)
})
for (const kind of ['waba','phone','product','field','empty']) {
  test('reject whole mixed batch for '+kind,async()=>{
    const bad=structuredClone(envelope)
    const entry=bad.entry[0], last=entry.changes.at(-1)
    if (kind==='waba') bad.entry.push({...entry,id:'123'})
    if (kind==='phone') last.value.metadata={phone_number_id:'999'}
    if (kind==='product') last.value.messaging_product='other'
    if (kind==='field') last.field='other'
    if (kind==='empty') entry.changes=[]
    await assert.rejects(receiveRelay(request(bad),c))
  })
}
test('declined history excluded',async()=>{
  const bad=structuredClone(envelope)
  bad.entry[0].changes[1].value.history.push({errors:[{code:2593109}]})
  const result=await receiveRelay(request(bad),c)
  assert.equal(result.declined,true)
  assert.ok(!result.rows.some(x=>x.label==='History'))
})
test('1205 messages across 20 threads',async()=>{
  const e=structuredClone(envelope)
  const h=e.entry[0].changes[1].value.history[0]
  const original=h.threads[0].messages[0]
  h.threads=Array.from({length:20},(_,i)=>{
    const id=String(12025550150+i)
    return {id,messages:Array.from({length:i<5?61:60},(_,j)=>({...original,id:'wamid.'+i+'.'+j,from:id}))}
  })
  const result=await receiveRelay(request(e),c)
  assert.equal(result.rows.filter(r=>r.label==='History').length,1205)
})
test('header failure never touches storage',async()=>{
  const result=await handleRelay(request(),fixture().c,'fiction',()=>{throw Error('Unexpected write')})
  assert.equal(result.status,403)
})
test('replays produce identical counts and digest, no text or credentials at rest',async()=>{
  const calls=[]
  const db=()=>({from:table=>({upsert:(row,options)=>{calls.push({table,row,options});return {error:null}}})})
  for(let i=0;i<2;i++) assert.equal((await handleRelay(request(),c,'fiction',db)).status,204)
  assert.deepEqual(calls[0],calls[1])
  const {row,table,options}=calls[0]
  assert.equal(table,'wa_cosend_test_receipts')
  assert.ok(options.ignoreDuplicates)
  assert.deepEqual(row.summary,{contacts:1,history:1,incoming:1,echoes:1,receipts:1,skipped:0,declined:false})
  for(const value of [fictionalRecipient,'Alex Example',c.secret,c.key,'Friday']) assert.ok(!JSON.stringify(row).includes(value))
})
test('storage error asks provider to retry',async()=>{
  const db=()=>({from:()=>({upsert:()=>({error:true})})})
  assert.equal((await handleRelay(request(),c,'fiction',db)).status,503)
})
