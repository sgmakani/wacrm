'use client'

import { useEffect, useRef, useState } from 'react'
import { signupEvent, signupOptions } from '@/lib/whatsapp/coexistence'
import { Button } from '@/components/ui/button'

type SDK = {
  init: (config:{appId:string,version:string,xfbml:boolean,cookie:boolean})=>void
  login: (cb:(res:{authResponse?:{code?:string}})=>void, options:ReturnType<typeof signupOptions>)=>void
}
type State = {stage:'ready',appId:string,version:string,configId:string,suffix:string}
  | {stage:'linked',subscribed:boolean,pending:number,contacts:string,history:string,
     progress:number,skipped:number,expired:boolean}

async function call(action:string, extras:Record<string,string>={}) {
  const res=await fetch('/api/whatsapp/coexistence',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({action,confirm:action!=='status',...extras})})
  if (!res.ok) throw Error('Unavailable')
  return res.json()
}

export function CoexistencePanel() {
  const [state,setState]=useState<State|null>(null)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [ready,setReady]=useState(false)
  const cleanup=useRef<()=>void>(()=>{})
  const sdk=useRef<SDK|null>(null)
  useEffect(()=>()=>cleanup.current(),[])

  async function run(action:string, extras?:Record<string,string>) {
    setBusy(true)
    setNotice('')
    try {
      if (action!=='status') await call(action,extras)
      setState(await call('status'))
    } catch {
      setNotice('Setup locked or request incomplete. Check status before continuing. Never repeat a pending sync.')
    } finally { setBusy(false) }
  }
  function loadSDK(config:Extract<State,{stage:'ready'}>) {
    setBusy(true)
    const tag=document.createElement('script')
    tag.src='https://connect.facebook.net/en_US/sdk.js'
    tag.async=true
    tag.onerror=()=>{ setNotice('Meta SDK unavailable.'); setBusy(false) }
    tag.onload=()=>{
      try {
        const fb=(window as Window & {FB?:SDK}).FB
        if (!fb) throw Error()
        fb.init({appId:config.appId,version:config.version,cookie:false,xfbml:false})
        sdk.current=fb
        setReady(true)
      } catch { setNotice('Could not initialize Meta.') }
      finally { setBusy(false) }
    }
    document.head.appendChild(tag)
  }
  function launch(config:Extract<State,{stage:'ready'}>) {
    if (!sdk.current || !window.confirm('Start live Meta Business App onboarding for the number ending '+config.suffix+'? This changes the connection on your phone.')) return
    setBusy(true)
    setNotice('')
    let waba='',code='',closed=false
    const stop=()=>{
      closed=true
      window.removeEventListener('message',receive)
      window.clearTimeout(timer)
    }
    function finish() {
      if (closed || !waba || !code) return
      stop()
      void run('finish',{waba,code})
    }
    function receive(e:MessageEvent) {
      const verified=signupEvent(e.origin,e.data)
      if (verified) { waba=verified; finish() }
    }
    const cancel=()=>{
      if (closed) return
      stop()
      setNotice('Signup incomplete. Confirm account status in Meta before retrying.')
      setBusy(false)
    }
    const timer=window.setTimeout(cancel,300000)
    cleanup.current=stop
    window.addEventListener('message',receive)
    try {
      sdk.current.login(res=>{
        if (!res.authResponse?.code) return cancel()
        code=res.authResponse.code
        finish()
      },signupOptions(config.configId))
    } catch { cancel() }
  }
  function action(label:string,id:string) {
    return <Button type="button" variant="outline" disabled={busy}
      onClick={()=>{ if (window.confirm(label+'? This accesses WhatsApp data. Sync requests can only run once.')) void run(id) }}>{label}</Button>
  }
  return <section className="space-y-3 rounded-xl border p-5" aria-label="WhatsApp Coexistence">
    <h3 className="font-semibold">Keep WhatsApp Business on your phone</h3>
    <p className="text-sm text-muted-foreground">Coexistence requires an eligible Meta provider. Use this path only. Leave the standard registration form and PIN below untouched.</p>
    <Button type="button" variant="outline" disabled={busy} onClick={()=>void run('status')}>
      {busy?'Checking…':state?'Refresh status':'Check setup availability'}
    </Button>
    {state?.stage==='ready' && <div className="space-y-2">
      <p>Owner setup for the number ending {state.suffix}. Loading Meta shares your browser connection with Meta.</p>
      <Button type="button" disabled={busy} onClick={()=>ready?launch(state):loadSDK(state)}>
        {ready?'Start live Embedded Signup':'Load Meta signup'}
      </Button>
    </div>}
    {state?.stage==='linked' && <div className="space-y-3 text-sm">
      <p>Contacts: {state.contacts} · History: {state.history}
        {state.progress>=0 && state.history!=='declined'?' ('+state.progress+'%)':''}</p>
      <p>Pending deliveries: {state.pending} · Skipped records: {state.skipped}</p>
      <p>{state.expired?'The 24-hour sync request window has closed.':'Request each permitted sync once within 24 hours of signup. If a request says “check”, review its status with the provider before continuing.'}</p>
      <div className="flex flex-wrap gap-2">
        {!state.subscribed && action('Subscribe this account','subscribe')}
        {state.subscribed && !state.expired && state.contacts==='available' && action('Import contacts','smb_app_state_sync')}
        {state.subscribed && !state.expired && state.contacts==='accepted' && state.history==='available' && action('Request approved history','history')}
        {state.pending>0 && action('Resume stored deliveries','resume')}
      </div>
    </div>}
    <p role="status" className="text-sm">{notice}</p>
  </section>
}
