'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useParams, useRouter } from 'next/navigation'
import CallsHeader from '@/components/CallsHeader'
import OutreachFollowUp from '@/components/OutreachFollowUp'
import { getAuthHeaders } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { CALL_OUTCOMES, OUTCOME_FOLLOW_UP, OUTCOME_LABELS, addDays, businessToday, externalHref, telHref, type CallOutcome } from '@/lib/sales'
import { checklistItems, DEFAULT_SALES_SCRIPT, type SalesScriptContent } from '@/lib/salesScript'
import { RECORDING_BUCKET } from '@/lib/callTypes'

interface Contact {
  id: string
  name: string
  company: string | null
  role: string | null
  email: string | null
  phone: string | null
  linkedin_url: string | null
  project_name: string | null
  project_location: string | null
  province: string | null
  project_status: string | null
  project_est_start: string | null
  outcome?: string | null
  suggested_opener: string | null
  conversations?: { id: string; type: string; summary: string; created_at: string; outcome?: string | null }[]
}

export default function CallCenterPage() {
  const params = useParams<{ contactId: string }>()
  const router = useRouter()
  const [contact, setContact] = useState<Contact | null>(null)
  const [script, setScript] = useState<SalesScriptContent>(DEFAULT_SALES_SCRIPT)
  const [checks, setChecks] = useState<string[]>([])
  const [notes, setNotes] = useState('')
  const [outcome, setOutcome] = useState<CallOutcome | null>(null)
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [level, setLevel] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const timer = useRef<number | null>(null)
  const meter = useRef<number | null>(null)

  useEffect(() => {
    ;(async () => {
      const headers = await getAuthHeaders()
      const [contactRes, scriptRes] = await Promise.all([
        fetch(`/api/contacts/${params.contactId}`, { headers, cache: 'no-store' }),
        fetch('/api/scripts', { headers, cache: 'no-store' }),
      ])
      const contactBody = await contactRes.json().catch(() => ({}))
      if (!contactRes.ok) {
        setError(contactBody.error || 'Contact not found')
        return
      }
      setContact(contactBody)
      if (contactBody.outcome) setOutcome(contactBody.outcome as CallOutcome)
      const scriptBody = await scriptRes.json().catch(() => ({}))
      if (scriptRes.ok && scriptBody.content) setScript(scriptBody.content)
    })()
    return () => stopMeter()
  }, [params.contactId])

  const stopMeter = () => {
    if (timer.current) window.clearInterval(timer.current)
    if (meter.current) window.cancelAnimationFrame(meter.current)
    streamRef.current?.getTracks().forEach((track) => track.stop())
    timer.current = null
    meter.current = null
  }

  const start = async () => {
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : ''
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      chunks.current = []
      rec.ondataavailable = (event) => { if (event.data.size) chunks.current.push(event.data) }
      rec.start()
      recorder.current = rec
      setRecording(true)
      setSeconds(0)
      timer.current = window.setInterval(() => setSeconds((value) => value + 1), 1000)
      const audio = new AudioContext()
      const source = audio.createMediaStreamSource(stream)
      const analyser = audio.createAnalyser()
      analyser.fftSize = 256
      source.connect(analyser)
      const data = new Uint8Array(analyser.frequencyBinCount)
      const tick = () => {
        analyser.getByteTimeDomainData(data)
        let sum = 0
        for (let i = 0; i < data.length; i++) {
          const centered = ((data[i] || 0) - 128) / 128
          sum += centered * centered
        }
        setLevel(Math.min(100, Math.sqrt(sum / data.length) * 180))
        meter.current = window.requestAnimationFrame(tick)
      }
      tick()
    } catch {
      setError('Microphone permission was blocked. Upload a recording instead, or allow the mic and use speakerphone.')
    }
  }

  const finishBlob = () => new Promise<Blob>((resolve) => {
    const rec = recorder.current
    if (!rec) {
      resolve(new Blob())
      return
    }
    rec.onstop = () => {
      const type = rec.mimeType || 'audio/webm'
      resolve(new Blob(chunks.current, { type }))
    }
    rec.stop()
    setRecording(false)
    stopMeter()
  })

  const saveAudio = async (file: Blob, filename: string) => {
    if (!contact) return
    if (file.size > 25 * 1024 * 1024) {
      setError('That file is over 25MB.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const headers = await getAuthHeaders()
      const created = await fetch('/api/calls', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contact_id: contact.id,
          summary: notes,
          outcome,
          duration_sec: seconds,
          script_checks: checks,
          content_type: file.type,
          filename,
        }),
      })
      const createdBody = await created.json().catch(() => ({}))
      if (!created.ok || !createdBody.upload) {
        setError(createdBody.error || 'Could not start the upload')
        return
      }
      const upload = createdBody.upload as { path: string; token: string }
      const { error: uploadError } = await supabase.storage.from(RECORDING_BUCKET).uploadToSignedUrl(upload.path, upload.token, file, {
        contentType: file.type || 'audio/webm',
        upsert: true,
      })
      if (uploadError) {
        setError(uploadError.message)
        return
      }
      const processed = await fetch(`/api/calls/${createdBody.conversation_id}/audio`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ storage_path: upload.path, duration_sec: seconds }),
      })
      if (!processed.ok) {
        const body = await processed.json().catch(() => ({}))
        setError(body.error || 'Recording saved, but transcription failed')
      }
      router.push(`/dashboard/calls/${createdBody.conversation_id}`)
    } catch {
      setError('Network error')
    } finally {
      setBusy(false)
    }
  }

  const stop = async () => {
    const blob = await finishBlob()
    const ext = blob.type.includes('mp4') ? 'm4a' : 'webm'
    await saveAudio(blob, `call.${ext}`)
  }

  const logOutcome = async (next: CallOutcome) => {
    setOutcome(next)
    if (!contact) return
    const plan = OUTCOME_FOLLOW_UP[next]
    const headers = await getAuthHeaders()
    await fetch(`/api/contacts/${contact.id}`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        outcome: next,
        next_step: plan.next_step,
        next_step_date: plan.days === null ? null : addDays(businessToday(), plan.days),
      }),
    })
    await fetch('/api/outreach', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contact_id: contact.id,
        outcome: next,
        summary: notes || plan.summary,
        log_conversation: true,
      }),
    })
  }

  const toggle = (id: string) => {
    setChecks((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  }

  const items = checklistItems(script)
  const place = [contact?.project_name, contact?.project_location, contact?.province].filter(Boolean).join(' · ')

  return (
    <div style={{ minHeight: '100vh', background: '#f8f9fb', color: '#0B2540', fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <CallsHeader title={contact ? `Call ${contact.name}` : 'Call'} current="calls" />
      <main style={{ maxWidth: 1200, margin: '0 auto', padding: 16 }}>
        {error && <div style={{ background: '#fef2f2', color: '#b91c1c', padding: 12, borderRadius: 8, marginBottom: 12 }}>{error}</div>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 12 }}>
          {!recording ? (
            <button type="button" onClick={start} disabled={busy} style={recordBtn}>Record</button>
          ) : (
            <button type="button" onClick={stop} disabled={busy} style={{ ...recordBtn, background: '#b91c1c' }}>Stop</button>
          )}
          <strong style={{ fontVariantNumeric: 'tabular-nums', fontSize: 20 }}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</strong>
          <div style={{ width: 120, height: 12, background: '#e8ecf0', borderRadius: 99, overflow: 'hidden' }}>
            <div style={{ width: `${level}%`, height: '100%', background: '#00BFA6' }} />
          </div>
          <label style={{ fontSize: 13, color: '#64748b' }}>
            Upload a recording
            <input type="file" accept="audio/*,video/webm,.m4a,.mp3,.wav,.caf" style={{ display: 'block', marginTop: 4 }} onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) saveAudio(file, file.name)
            }} />
          </label>
        </div>
        <p style={{ fontSize: 13, color: '#64748b', marginTop: 0 }}>
          Dial from your phone with the call link, then record here on speakerphone so both sides are captured. iOS cannot record the cellular call inside the browser — upload a Voice Memo or call recording instead.
        </p>
        <div className="call-grid" style={{ display: 'grid', gap: 12 }}>
          <style>{`@media (min-width: 1000px) { .call-grid { grid-template-columns: 280px 1fr 300px; } }`}</style>
          <aside style={panel}>
            <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>{contact?.name || '…'}</h2>
            <div style={{ color: '#64748b', fontSize: 13 }}>{[contact?.role, contact?.company].filter(Boolean).join(' · ')}</div>
            <div style={{ marginTop: 8 }}>{place}</div>
            <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>
              {[contact?.project_status, contact?.project_est_start ? `Start ${contact.project_est_start}` : ''].filter(Boolean).join(' · ')}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}>
              {contact?.phone && <a href={telHref(contact.phone)} style={link}>Call {contact.phone}</a>}
              {contact?.email ? <a href={`mailto:${contact.email}`} style={link}>Email {contact.email}</a> : <div style={{ fontSize: 13, color: '#64748b' }}>No email on file</div>}
              {contact?.linkedin_url ? <a href={externalHref(contact.linkedin_url)} target="_blank" rel="noreferrer" style={link}>LinkedIn</a> : <div style={{ fontSize: 13, color: '#64748b' }}>No LinkedIn saved</div>}
            </div>
            <h3 style={{ fontSize: 13, marginTop: 16 }}>Previous</h3>
            {(contact?.conversations || []).slice(0, 6).map((item) => (
              <a key={item.id} href={`/dashboard/calls/${item.id}`} style={{ display: 'block', fontSize: 12, color: '#334155', marginBottom: 6 }}>
                {item.type} · {item.summary?.slice(0, 80) || 'No summary'}
              </a>
            ))}
          </aside>
          <section style={panel}>
            <h2 style={{ marginTop: 0, fontSize: 16 }}>Script</h2>
            <div style={block}><strong>Opener.</strong> {contact?.suggested_opener || 'No opener saved on this contact yet.'}</div>
            {items.map((item) => (
              <label key={item.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 10 }}>
                <input type="checkbox" checked={checks.includes(item.id)} onChange={() => toggle(item.id)} style={{ marginTop: 4 }} />
                <span>
                  <strong>{item.label}</strong>
                  {item.detail && <div style={{ color: '#64748b', fontSize: 13 }}>{item.detail}</div>}
                </span>
              </label>
            ))}
            <a href="/dashboard/calls/script" style={{ fontSize: 13, color: '#00BFA6' }}>Edit script</a>
          </section>
          <aside style={panel}>
            <h2 style={{ marginTop: 0, fontSize: 16 }}>Notes</h2>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} style={{ width: '100%', minHeight: 140, boxSizing: 'border-box', border: '1px solid #e8ecf0', borderRadius: 8, padding: 8, font: 'inherit' }} />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
              {CALL_OUTCOMES.map((item) => (
                <button key={item} type="button" onClick={() => logOutcome(item)} style={{
                  minHeight: 40, padding: '0 8px', borderRadius: 8, cursor: 'pointer', fontWeight: 600,
                  border: outcome === item ? '1px solid #00BFA6' : '1px solid #e8ecf0',
                  background: outcome === item ? 'rgba(0,191,166,0.12)' : '#fff',
                }}>{OUTCOME_LABELS[item]}</button>
              ))}
            </div>
          </aside>
        </div>
        {contact && outcome && (
          <OutreachFollowUp
            contactId={contact.id}
            outcome={outcome}
            summary={notes}
            onContactSaved={async () => {
              const headers = await getAuthHeaders()
              const contactRes = await fetch(`/api/contacts/${params.contactId}`, { headers, cache: 'no-store' })
              const contactBody = await contactRes.json().catch(() => ({}))
              if (contactRes.ok) setContact(contactBody)
            }}
          />
        )}
      </main>
    </div>
  )
}

const panel: CSSProperties = { background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 14 }
const block: CSSProperties = { background: '#f8f9fb', borderRadius: 8, padding: 10, marginBottom: 12, lineHeight: 1.45 }
const link: CSSProperties = { background: '#0B2540', color: '#fff', textDecoration: 'none', borderRadius: 8, minHeight: 40, display: 'inline-flex', alignItems: 'center', padding: '0 10px', fontWeight: 600 }
const recordBtn: CSSProperties = { background: '#00BFA6', color: '#fff', border: 'none', borderRadius: 12, minHeight: 64, minWidth: 140, fontSize: 20, fontWeight: 800, cursor: 'pointer' }
