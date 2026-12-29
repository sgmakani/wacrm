import { metaId, verifiedPhone, startSync, type SyncKind } from './coexistence.ts'
import { metaApiBase } from './meta-version.ts'

export function optionsFor(account: string, env: NodeJS.ProcessEnv = process.env) {
  const appId=env.COEX_APP_ID, configId=env.COEX_CONFIG_ID
  const phone=env.COEX_EXPECTED_DIGITS, secret=env.META_APP_SECRET?.trim()
  if (env.COEX_ENABLED !== 'true' || !account || account !== env.COEX_ACCOUNT_ID ||
      !metaId(appId) || !metaId(configId) || !phone || !/^[1-9]\d{6,14}$/.test(phone) ||
      !secret || secret.includes(',') || !env.COEX_VERIFY_TOKEN ||
      env.COEX_WEBHOOK_FIELDS_CONFIRMED !== 'true') return null
  return {appId,configId,phone,secret,verify:env.COEX_VERIFY_TOKEN}
}

async function graph(path:string, init:RequestInit) {
  const res=await fetch(metaApiBase()+'/'+path,{...init,cache:'no-store',redirect:'error',
    signal:AbortSignal.timeout(10000)})
  if (!res.ok) throw Error('Meta rejected request')
  return res.json()
}

export async function exchange(opts: NonNullable<ReturnType<typeof optionsFor>>,
  code:string,waba:string) {
  if (!metaId(waba) || typeof code!=='string' || !code || code.length>4096) throw Error('Invalid session')
  const response=await graph('oauth/access_token',{method:'POST',body:new URLSearchParams({
    client_id:opts.appId,client_secret:opts.secret,code,
  })})
  const token=response.access_token
  if (typeof token!=='string' || !token) throw Error('Missing business token')
  const headers={Authorization:'Bearer '+token}
  const list=await graph(waba+'/phone_numbers?fields=id,display_phone_number&limit=100',{headers})
  const matches=list.data.filter((p:{display_phone_number?:string}) =>
    p.display_phone_number?.replace(/\D/g,'')===opts.phone)
  if (matches.length!==1 || !metaId(matches[0].id)) throw Error('Unexpected number')
  const id:string=matches[0].id
  await confirmPhone(id,token)
  return {id,token}
}
export async function confirmPhone(id:string,token:string) {
  if (!metaId(id)) throw Error('Invalid id')
  const data=await graph(id+'?fields=id,is_on_biz_app,platform_type',{
    headers:{Authorization:'Bearer '+token}})
  if (!verifiedPhone(data,id)) throw Error('Coexistence not confirmed')
}
export async function requestSync(kind:SyncKind,started:string,phone:string,token:string,claim:()=>Promise<boolean>) {
  await confirmPhone(phone,token)
  return startSync(kind,started,claim,body=>graph(phone+'/smb_app_data',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify(body),
  }))
}
