import { createHmac, randomBytes } from 'node:crypto'
import { fictionalRecipient, probe, receiveRelay, sampleSend, sampleText, type TestConnection } from './cosend.ts'

export function fixture() {
  const c:TestConnection = {waba:'910001',phoneId:'910002',key:'csk_test_'+randomBytes(16).toString('hex'),
    secret:randomBytes(32).toString('hex')}
  const own='12025550135', timestamp='1710000000'
  const metadata={phone_number_id:c.phoneId,display_phone_number:own}
  const base={messaging_product:'whatsapp',metadata}
  const incoming={id:'wamid.in',timestamp,from:fictionalRecipient,to:own,type:'text',text:{body:'Is delivery confirmed?'}}
  const echo={...incoming,id:'wamid.phone',from:own,to:fictionalRecipient,text:{body:'I will check.'}}
  const history={...incoming,id:'wamid.earlier',text:{body:'Please deliver on Friday.'}}
  const changes=[
    {field:'smb_app_state_sync',value:{...base,state_sync:[{type:'contact',action:'add',metadata:{timestamp},
      contact:{phone_number:fictionalRecipient,full_name:'Alex Example'}}]}},
    {field:'history',value:{...base,history:[{metadata:{phase:0,chunk_order:0,progress:100},
      threads:[{id:fictionalRecipient,messages:[history]}]}]}},
    {field:'messages',value:{...base,messages:[incoming,incoming]}},
    {field:'smb_message_echoes',value:{...base,message_echoes:[echo]}},
    {field:'messages',value:{...base,statuses:[{id:'wamid.sample',status:'delivered',timestamp}]}},
  ]
  return {c,envelope:{object:'whatsapp_business_account',entry:[{id:c.waba,changes}]}}
}

export function signedRequest(secret:string, payload:unknown) {
  const body=JSON.stringify(payload)
  const signature='sha256='+createHmac('sha256',secret).update(body).digest('hex')
  return new Request('https://example.invalid/api/whatsapp/cosend/webhook',
    {method:'POST',body,headers:{'X-Cosend-Signature-256':signature}})
}

// No caller input, server credentials, database or external transport.
export async function rehearse() {
  const {c,envelope}=fixture()
  const version='v26.0'
  const base='https://api.cosend.app/'+version+'/'+c.phoneId
  await probe(c,version,async (url,init)=>{
    if (url!==base+'?fields=id' || init.method!=='GET') throw Error('Invalid lookup')
    return Response.json({id:c.phoneId})
  })
  const id=await sampleSend(c,version,async (url,init)=>{
    if (url!==base+'/messages' || init.method!=='POST' ||
      JSON.parse(String(init.body)).to!==fictionalRecipient) throw Error('Invalid sample')
    return Response.json({messages:[{id:'wamid.sample'}]})
  })
  const result=await receiveRelay(signedRequest(c.secret,envelope),c)
  if (result.skipped || result.rows.length!==5 ||
    !result.rows.some(row=>row.id===id && row.text==='delivered')) throw Error('Incomplete rehearsal')
  const preview=result.rows.map(({label,text})=>({label,text}))
  preview.splice(4,0,{label:'CRM reply',text:sampleText})
  return preview
}
