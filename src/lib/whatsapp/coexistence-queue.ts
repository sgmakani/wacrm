import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fields, matchesBinding, metaId, normalizeChange } from './coexistence.ts'
import { decrypt, encrypt } from './encryption.ts'
import type { AppBindingConfig } from './app-binding'

type Entry = {id:string,changes:{field:string,value: {metadata?:{phone_number_id?:string}}}[]}
type Config = AppBindingConfig & {phone_number_id:string,waba_id:string,status:string}

// Persist before ACK. Never fall through to the normal inbound dispatch loop.
export async function captureChanges(db: SupabaseClient, entries: Entry[],
  checkApp: (config: Config)=>Promise<boolean>) {
  const pending = new Set<string>()
  for (const entry of entries) for (const change of entry.changes) {
    if (!fields.includes(change.field)) continue
    const phone=change.value?.metadata?.phone_number_id
    if (!metaId(phone) || !metaId(entry.id)) continue
    const {data:cfg,error}=await db.from('whatsapp_config').select('*')
      .eq('phone_number_id',phone).eq('waba_id',entry.id).maybeSingle()
    if (error) throw Error('Account lookup failed')
    if (!cfg || !matchesBinding(cfg,entry.id,phone) || !await checkApp(cfg)) continue
    const session=await db.from('wa_coex_sessions').select('config_id,contacts_claimed,history_claimed,declined')
      .eq('config_id',cfg.id).eq('account_id',cfg.account_id)
      .eq('phone_id',phone).eq('waba',entry.id).maybeSingle()
    if (session.error) throw Error('Session lookup failed')
    if (!session.data) continue
    // A signed payload alone is not consent to initiate an address-book or history import.
    if (change.field==='history' && (!session.data.history_claimed || session.data.declined)) continue
    if (change.field==='smb_app_state_sync' && !session.data.contacts_claimed) continue
    const raw=JSON.stringify(change.value)
    const digest=createHash('sha256').update(change.field+'\n'+raw).digest('hex')
    const result=await db.from('wa_coex_jobs').upsert({
      config_id:cfg.id, digest, payload:encrypt(raw), field:change.field,
    },{onConflict:'config_id,digest',ignoreDuplicates:true})
    if (result.error) throw Error('Unable to queue change')
    pending.add(cfg.id)
  }
  return pending
}

export async function drainChanges(db: SupabaseClient, configId:string, deadline:number) {
  while(Date.now()<deadline) {
    const result=await db.from('wa_coex_jobs').select('digest,cursor_pos,payload,field')
      .eq('config_id',configId).is('completed_at',null).order('created_at').limit(1).maybeSingle()
    if (result.error) throw Error('Queue unavailable')
    const job=result.data
    if (!job) return
    const batch=normalizeChange(job.field,JSON.parse(decrypt(job.payload)))
    let cursor=job.cursor_pos
    do {
      const part=batch.rows.slice(cursor,cursor+100)
      const done=cursor+part.length>=batch.rows.length
      const {data,error}=await db.rpc('wa_coex_apply',{
        p_config:configId,p_digest:job.digest,p_offset:cursor,p_rows:part,p_done:done,
        p_progress:batch.progress,p_declined:batch.declined,p_skipped:batch.skipped,
      })
      if (error) throw Error('Import failed, resume from settings')
      if (!data || done) break
      cursor+=part.length
    } while(Date.now()<deadline)
  }
}
