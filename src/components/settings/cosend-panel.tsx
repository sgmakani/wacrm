'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'

type Preview = {label:string,text:string}[]

export function CosendPanel() {
  const [preview,setPreview]=useState<Preview>([])
  const [enabled,setEnabled]=useState(false)
  const [busy,setBusy]=useState(false)
  const [status,setStatus]=useState('')
  async function run(action:'rehearse'|'probe') {
    setBusy(true)
    setStatus('')
    if (action==='rehearse') { setPreview([]); setEnabled(false) }
    try {
      const response=await fetch('/api/whatsapp/cosend?action='+action,{
        method:'POST',headers:{'Content-Type':'application/json'},body:'{}',
      })
      if (!response.ok) throw Error()
      const data=await response.json()
      if (action==='rehearse') {
        setPreview(data.preview)
        setEnabled(data.enabled)
        setStatus('Simulation passed. '+(data.enabled?'Provider check available.':'Provider connection disabled.'))
      } else {
        const s=data.latest?.summary
        setStatus('Cosend test number verified. '+(s ?
          'Latest signed delivery on '+new Date(data.latest.received_at).toLocaleString()+
          ' · '+s.contacts+' contacts · '+s.history+' history · '+s.incoming+' incoming · '+
          s.echoes+' phone replies · '+s.receipts+' receipts · '+s.skipped+' skipped'+
          (s.declined?' · History declined':'') : 'No signed test deliveries yet.'))
      }
    } catch {
      setStatus(action==='probe'?'Provider check failed. Check the test configuration.':'Simulation unavailable. Owner access is required.')
    } finally { setBusy(false) }
  }
  return <section className="space-y-3 rounded-xl border p-5" aria-label="Cosend test">
    <h3 className="font-semibold">Cosend test</h3>
    <p className="text-sm text-muted-foreground">Run a fictional conversation inside WACRM. Nothing is sent to WhatsApp or added to your inbox.</p>
    <div className="flex flex-wrap gap-2">
      <Button type="button" disabled={busy} onClick={()=>void run('rehearse')}>Run simulation</Button>
      {enabled && <Button type="button" variant="outline" disabled={busy} onClick={()=>void run('probe')}>Check test connection</Button>}
    </div>
    <p role="status" className="text-sm">{busy?'Checking…':status}</p>
    {preview.length>0 && <dl className="divide-y text-sm">
      {preview.map(row=><div key={row.label} className="grid gap-1 py-2 sm:grid-cols-[9rem_1fr]">
        <dt className="text-muted-foreground">{row.label}</dt><dd>{row.text}</dd>
      </div>)}
    </dl>}
  </section>
}
