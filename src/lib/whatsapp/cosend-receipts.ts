import { createHmac } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { receiveRelay, type TestConnection } from './cosend.ts'

function tag(c:TestConnection, data:unknown) {
  return createHmac('sha256',c.secret).update(JSON.stringify(data)).digest('hex')
}
function binding(c:TestConnection) { return tag(c,[c.waba,c.phoneId]) }
const table='wa_cosend_test_receipts'

export async function handleRelay(request:Request, c:TestConnection, accountId:string,
  database:()=>SupabaseClient) {
  const result=await receiveRelay(request,c).catch(()=>null)
  if (!result) return new Response(null,{status:403})
  const count=(label:string)=>result.rows.filter(row=>row.label===label).length
  const summary={contacts:count('Contact'),history:count('History'),incoming:count('Incoming'),
    echoes:count('Sent from phone'),receipts:count('Receipt'),skipped:result.skipped,declined:result.declined}
  const {error}=await database().from(table).upsert({
    account_id:accountId,binding:binding(c),digest:tag(c,result),summary,
  },{onConflict:'account_id,binding,digest',ignoreDuplicates:true})
  return new Response(null,{status:error?503:204})
}

export async function latestReceipt(db:SupabaseClient,c:TestConnection, accountId:string) {
  const {data,error}=await db.from(table).select('received_at,summary')
    .eq('account_id',accountId).eq('binding',binding(c)).order('received_at',{ascending:false})
    .limit(1).maybeSingle()
  if (error) throw Error('Receipt unavailable')
  return data
}
