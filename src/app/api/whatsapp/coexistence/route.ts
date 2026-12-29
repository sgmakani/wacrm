import { createClient } from '@supabase/supabase-js'
import { requireRole, UnauthorizedError, ForbiddenError, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { encrypt, decrypt } from '@/lib/whatsapp/encryption'
import { subscribeWabaToApp } from '@/lib/whatsapp/meta-api'
import { metaApiVersion } from '@/lib/whatsapp/meta-version'
import { drainChanges } from '@/lib/whatsapp/coexistence-queue'
import { matchesBinding } from '@/lib/whatsapp/coexistence'
import { optionsFor, exchange, requestSync } from '@/lib/whatsapp/coexistence-setup'

export const maxDuration=60

export async function POST(request:Request) {
  const fail=(status:number)=>Response.json({error:'Business App setup unavailable'},{status})
  try {
    const {accountId,userId}=await requireRole('owner')
    const opts=optionsFor(accountId)
    if (!opts) return fail(403)
    if (request.headers.get('origin')!==new URL(request.url).origin ||
        request.headers.get('content-type')!=='application/json') return fail(403)
    const body=await request.json()
    if (body.action!=='status') {
      const limit=checkRateLimit('whatsapp-admin:'+userId,RATE_LIMITS.whatsappAdmin)
      if (!limit.success) return rateLimitResponse(limit)
      if (body.confirm!==true) return fail(400)
    }
    const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {auth:{persistSession:false,autoRefreshToken:false}})
    const {data:cfg,error}=await db.from('whatsapp_config').select('*').eq('account_id',accountId).maybeSingle()
    if (error) return fail(503)
    if (!cfg) {
      if (body.action==='status') return Response.json({stage:'ready',appId:opts.appId,
        configId:opts.configId,version:metaApiVersion(),suffix:opts.phone.slice(-4)})
      if (body.action!=='finish') return fail(409)
      const {id,token}=await exchange(opts,body.code,body.waba)
      const setup=await db.rpc('wa_coex_begin',{p_account:accountId,p_user:userId,
        p_phone:id,p_waba:body.waba,p_token:encrypt(token),p_verification:encrypt(opts.verify)})
      if (setup.error) return fail(409)
      return Response.json({saved:true})
    }
    const {data:s,error:lookup}=await db.from('wa_coex_sessions').select('*')
      .eq('config_id',cfg.id).eq('account_id',accountId).maybeSingle()
    if (lookup || !s || !matchesBinding(cfg,s.waba,s.phone_id)) return fail(409)
    if (body.action==='status') {
      const pending=await db.from('wa_coex_jobs').select('digest',{head:true,count:'exact'})
        .eq('config_id',cfg.id).is('completed_at',null)
      if (pending.error) return fail(503)
      return Response.json({stage:'linked',subscribed:!!cfg.subscribed_apps_at,pending:pending.count,
        contacts:s.contacts_request?'accepted':s.contacts_claimed?'check':'available',
        history:s.declined?'declined':s.history_request?'accepted':s.history_claimed?'check':'available',
        progress:s.progress,skipped:s.skipped,expired:Date.now()-Date.parse(s.started_at)>=86400000})
    }
    if (body.action==='resume') {
      await drainChanges(db,cfg.id,Date.now()+30000)
      return Response.json({processed:true})
    }
    const token=decrypt(cfg.access_token)
    if (body.action==='subscribe' && !cfg.subscribed_apps_at) {
      await subscribeWabaToApp({wabaId:s.waba,accessToken:token})
      const saved=await db.from('whatsapp_config').update({subscribed_apps_at:new Date().toISOString()})
        .eq('id',cfg.id).eq('account_id',accountId).select('id').single()
      return saved.error ? fail(503) : Response.json({subscribed:true})
    }
    const kind=body.action
    if (!cfg.subscribed_apps_at || !['history','smb_app_state_sync'].includes(kind) ||
        (kind==='history' && (!s.contacts_request || s.declined))) return fail(409)
    const key=kind==='history'?'history':'contacts'
    const claim=key+'_claimed'
    const id=await requestSync(kind,s.started_at,s.phone_id,token,async()=>{
      const locked=await db.from('wa_coex_sessions').update({[claim]:true})
        .eq('config_id',cfg.id).eq(claim,false).select('config_id').maybeSingle()
      return !!locked.data && !locked.error
    })
    const saved=await db.from('wa_coex_sessions').update({[key+'_request']:id})
      .eq('config_id',cfg.id).select('config_id').single()
    return saved.error ? fail(503) : Response.json({accepted:true})
  } catch (e) {
    if (e instanceof UnauthorizedError || e instanceof ForbiddenError) return toErrorResponse(e)
    return fail(502)
  }
}
