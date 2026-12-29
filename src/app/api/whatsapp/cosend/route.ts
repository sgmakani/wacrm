import { createClient } from '@supabase/supabase-js'
import { requireRole, UnauthorizedError, ForbiddenError, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { probe, testConnection } from '@/lib/whatsapp/cosend'
import { latestReceipt } from '@/lib/whatsapp/cosend-receipts'
import { rehearse } from '@/lib/whatsapp/cosend-rehearsal'
import { metaApiVersion } from '@/lib/whatsapp/meta-version'

export async function POST(request:Request) {
  const fail=(status:number)=>Response.json({error:'Test unavailable'},{status})
  try {
    const {accountId,userId}=await requireRole('owner')
    if (request.headers.get('origin')!==new URL(request.url).origin ||
      request.headers.get('content-type')!=='application/json') return fail(403)
    const limit=checkRateLimit('cosend-test:'+userId,RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)
    const action=new URL(request.url).searchParams.get('action')
    const c=testConnection(process.env)
    const enabled=!!c && process.env.COSEND_TEST_ACCOUNT_ID===accountId
    if (action==='rehearse') return Response.json({preview:await rehearse(),enabled})
    if (action!=='probe' || !enabled || !c) return fail(403)
    await probe(c,metaApiVersion())
    const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {auth:{persistSession:false,autoRefreshToken:false}})
    return Response.json({verified:true,latest:await latestReceipt(db,c,accountId)})
  } catch (e) {
    if (e instanceof UnauthorizedError || e instanceof ForbiddenError) return toErrorResponse(e)
    return fail(502)
  }
}
