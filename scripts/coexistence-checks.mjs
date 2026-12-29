// Network-free checks on Node >=22.12 using built-in type stripping.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac,randomBytes } from 'node:crypto'
import { normalizeChange, matchesBinding, startSync, signupOptions, signupEvent, verifiedPhone, finish } from '../src/lib/whatsapp/coexistence.ts'
import { captureChanges, drainChanges } from '../src/lib/whatsapp/coexistence-queue.ts'
import { exchange, optionsFor, requestSync } from '../src/lib/whatsapp/coexistence-setup.ts'
import { verifyMetaWebhookSignature } from '../src/lib/whatsapp/webhook-signature.ts'
import { readCappedBody } from '../src/lib/whatsapp/webhook-body.ts'
import { decrypt } from '../src/lib/whatsapp/encryption.ts'

process.env.ENCRYPTION_KEY=randomBytes(32).toString('hex')
process.env.META_APP_SECRET=randomBytes(32).toString('hex')
const own='12025550100', peer='12025550123', phone='11111', waba='22222'
const base={messaging_product:'whatsapp',metadata:{display_phone_number:own,phone_number_id:phone}}
const msg={from:own,to:peer,id:'wamid.test',timestamp:'1738796547',type:'text',text:{body:'Hello'}}
const echo='smb_message_echoes', book='smb_app_state_sync'
const thread=(messages,id=peer)=>normalizeChange('history',{...base,history:[
  {metadata:{phase:2,chunk_order:7,progress:100},threads:[{id,messages}]}]})
const mirror=m=>normalizeChange(echo,{...base,message_echoes:[m]})
const phoneInfo={id:phone,platform_type:'CLOUD_API',is_on_biz_app:true}
const env={COEX_APP_ID:'123',COEX_CONFIG_ID:'456',COEX_ENABLED:'true',COEX_ACCOUNT_ID:'demo',
  COEX_EXPECTED_DIGITS:own,COEX_VERIFY_TOKEN:'fixture',COEX_WEBHOOK_FIELDS_CONFIRMED:'true',
  META_APP_SECRET:process.env.META_APP_SECRET}
const now=new Date(Date.now()-5000).toISOString()
const opts=optionsFor('demo',env)

test('phone echo is outbound',()=>assert.equal(mirror(msg).rows[0].sender,'agent'))
test('customer cannot be an outgoing echo',()=>assert.equal(mirror({...msg,from:peer,to:own}).skipped,1))
test('thread directions, timestamps, statuses and progress',()=>{
  const b=thread([msg,{...msg,id:'two',from:peer,to:own,history_context:{status:'played'}}])
  assert.deepEqual(b.rows.map(r=>r.sender),['agent','customer'])
  assert.equal(b.rows[1].status,'read')
  assert.equal(b.rows[1].ts,1738796547)
  assert.deepEqual(b.chunks,[{phase:2,order:7}])
  assert.equal(b.progress,100)
})
test('reject group, unrelated sender and malformed messages',()=>{
  assert.equal(thread([msg],peer+'@g.us').rows.length,0)
  assert.equal(thread([{...msg,from:'12025550188'},null,{...msg,timestamp:'bad'}]).skipped,3)
})
test('refusal wins over bundled history',()=>{
  const batch=normalizeChange('history',{...base,history:[{errors:[{code:2593109}]},{threads:[{id:peer,messages:[msg]}]}]})
  assert.equal(batch.declined,true)
  assert.equal(batch.rows.length,0)
})
test('late image delivery for a placeholder',()=>{
  assert.equal(thread([{...msg,type:'media_placeholder'}]).rows[0].placeholder,true)
  const asset=normalizeChange('history',{...base,message_echoes:[{...msg,type:'image',image:{id:'123',caption:'Photo'}}]})
  assert.equal(asset.rows[0].media,'123')
  assert.equal(asset.rows[0].id,msg.id)
})
test('reject arbitrary asset links',()=>assert.equal(mirror({...msg,type:'image',image:{id:'https://example.invalid'}}).rows[0].media,null))
test('phone and scoped identities, edits and removal',()=>{
  const item={type:'contact',metadata:{timestamp:msg.timestamp},action:'add',contact:{phone_number:'+1 202 555 0123',full_name:'Person'}}
  const b=normalizeChange(book,{...base,state_sync:[item,{...item,action:'remove'},{...item,contact:{user_id:'US.12345678'}},{...item,action:'unknown'}]})
  assert.equal(b.rows[0].number,peer)
  assert.equal(b.rows[1].action,'remove')
  assert.equal(b.rows[2].uid,'US.12345678')
  assert.equal(b.skipped,1)
})
test('echo to scoped recipient without phone',()=>assert.equal(mirror({...msg,to:undefined,to_user_id:'US.12345678'}).rows[0].number,''))
test('unrecognized fields fail closed',()=>assert.throws(()=>normalizeChange('messages',base)))
test('app-only or Cloud-only phone cannot pass',()=>{
  assert.equal(verifiedPhone({...phoneInfo,is_on_biz_app:false},phone),false)
  assert.equal(verifiedPhone({...phoneInfo,platform_type:'OTHER'},phone),false)
  assert.equal(verifiedPhone(phoneInfo,'000'),false)
})
test('owner config locked by default, wrong tenant or incomplete fields',()=>{
  assert.ok(opts)
  for (const key of Object.keys(env)) assert.equal(optionsFor('demo',{...env,[key]:''}),null)
  assert.equal(optionsFor('different',env),null)
})
test('only exact Meta origins and Business App success event accepted',()=>{
  const data={type:'WA_EMBEDDED_SIGNUP',event:finish,data:{waba_id:waba}}
  assert.equal(signupOptions('123').extras.featureType,'whatsapp_business_app_onboarding')
  assert.equal(signupEvent('https://www.facebook.com',JSON.stringify(data)),waba)
  for(const origin of ['https://fakefacebook.com','https://www.facebook.com.invalid','http://www.facebook.com'])
    assert.equal(signupEvent(origin,data),null)
  assert.equal(signupEvent('https://www.facebook.com',{...data,event:'FINISH'}),null)
  assert.equal(signupEvent('https://www.facebook.com','broken'),null)
})
test('reject expired, future and invalid sync windows',async()=>{
  for(const date of ['invalid',new Date(Date.now()+300000).toISOString(),new Date(Date.now()-86400000).toISOString()])
    await assert.rejects(startSync(book,date,()=>assert.fail(),()=>assert.fail()),/window/)
})
test('ambiguous submission is never repeated',async()=>{
  let attempts=0,claimed=false
  const submit=()=>startSync(book,now,async()=>{if(claimed)return false;claimed=true;return true},
    async()=>{attempts++;throw Error('timeout')})
  await assert.rejects(submit(),/timeout/)
  await assert.rejects(submit(),/eligible/)
  assert.equal(attempts,1)
})
test('mock signup, verification, contacts and history never register or send',async t=>{
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const path=new URL(url).pathname.split('/').pop()
    calls.push(path)
    assert.equal(init.redirect,'error')
    if(path==='access_token') return Response.json({access_token:'fixture'})
    assert.equal(init.headers.Authorization,'Bearer fixture')
    if(path==='phone_numbers') return Response.json({data:[{id:phone,display_phone_number:own}]})
    if(path===phone) return Response.json(phoneInfo)
    if(path==='smb_app_data') return Response.json({request_id:JSON.parse(init.body).sync_type})
    assert.fail('Unexpected path')
  })
  assert.equal((await exchange(opts,'code',waba)).id,phone)
  for(const kind of [book,'history']) assert.equal(await requestSync(kind,now,phone,'fixture',async()=>true),kind)
  assert.deepEqual(calls,['access_token','phone_numbers',phone,phone,'smb_app_data',phone,'smb_app_data'])
  await assert.rejects(exchange({...opts,phone:peer},'code',waba),/Unexpected number/)
})
test('webhook verification rejects changed bytes and oversized bodies',async()=>{
  const raw=JSON.stringify(base)
  const sig='sha256='+createHmac('sha256',process.env.META_APP_SECRET).update(raw).digest('hex')
  assert.ok(verifyMetaWebhookSignature(raw,sig))
  assert.equal(verifyMetaWebhookSignature(raw+' ',sig),null)
  assert.equal(await readCappedBody(new Request('https://example.invalid',{method:'POST',body:raw}),5),null)
})
test('signed account binding, durable encrypted capture, retries, large import and cleanup',async()=>{
  const cfg={id:'demo',account_id:'account',phone_number_id:phone,waba_id:waba,status:'connected'}
  assert.ok(matchesBinding(cfg,waba,phone))
  assert.ok(!matchesBinding(cfg,'123',phone))
  const jobs=new Map(), batches=[]
  let fail=true,allowed=false
  const db={from(table){return {
    select(){return this},eq(){return this},is(){return this},order(){return this},limit(){return this},
    maybeSingle(){return {data:table==='whatsapp_config'?cfg:table==='wa_coex_sessions'?{config_id:'demo',history_claimed:allowed}:[...jobs.values()][0]}},
    upsert(row){if(!jobs.has(row.digest)) jobs.set(row.digest,{...row,cursor_pos:0});return {}}
  }},rpc(name,p){
    assert.equal(name,'wa_coex_apply')
    const job=jobs.get(p.p_digest)
    assert.equal(job.cursor_pos,p.p_offset)
    if(fail && job.cursor_pos===100) { fail=false;return {error:'temporary'} }
    batches.push(p.p_rows.length)
    job.cursor_pos+=p.p_rows.length
    if(p.p_done) jobs.delete(p.p_digest)
    return {data:true}
  }}
  const messages=Array.from({length:1205},(_,i)=>({...msg,id:'id'+i}))
  const change={field:'history',value:{...base,history:[{threads:[{id:peer,messages}]}]}}
  const entries=[{id:waba,changes:[change,change,{field:'messages',value:base}]}]
  await captureChanges(db,entries,async()=>false)
  assert.equal(jobs.size,0)
  await captureChanges(db,entries,async()=>true)
  assert.equal(jobs.size,0)
  allowed=true
  await captureChanges(db,entries,async()=>true)
  assert.equal(jobs.size,1)
  const raw=[...jobs.values()][0].payload
  assert.ok(!raw.includes('Hello') && decrypt(raw).includes('Hello'))
  await assert.rejects(drainChanges(db,'demo',Date.now()+5000),/Import failed/)
  await drainChanges(db,'demo',Date.now()+5000)
  assert.equal(batches.length,13)
  assert.equal(batches.reduce((a,b)=>a+b),1205)
  assert.equal(jobs.size,0)
})
