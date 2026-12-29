import { createClient } from '@supabase/supabase-js'
import { testConnection } from '@/lib/whatsapp/cosend'
import { handleRelay } from '@/lib/whatsapp/cosend-receipts'

export async function POST(request:Request) {
  const c=testConnection(process.env)
  if (!c) return new Response(null,{status:404})
  try {
    return await handleRelay(request,c,process.env.COSEND_TEST_ACCOUNT_ID!,()=>createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {auth:{persistSession:false,autoRefreshToken:false}}))
  } catch { return new Response(null,{status:503}) }
}
