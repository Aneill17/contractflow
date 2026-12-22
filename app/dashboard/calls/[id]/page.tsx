'use client'

import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { useParams } from 'next/navigation'
import CallsHeader from '@/components/CallsHeader'
import OutreachFollowUp from '@/components/OutreachFollowUp'
import { getAuthHeaders } from '@/lib/auth'
import { CALL_OUTCOMES, OUTCOME_LABELS, externalHref, telHref, type CallOutcome } from '@/lib/sales'
import type { CallAnalysis } from '@/lib/callTypes'

interface ContactInfo {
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
}

interface CallDetail {
  id: string
  type: string
  direction: string
  summary: string
  outcome: string | null
  duration_sec: number | null
  transcript: string | null
  analysis: CallAnalysis | null
  processing_status: string | null
  processing_error: string | null
  playback_url: string | null
  contacts: ContactInfo | ContactInfo[] | null
}

function oneContact(value: CallDetail['contacts']): ContactInfo | null {
  if (!value) return null
  return Array.isArray(value) ? value[0] || null : value
}

export default function CallDetailPage() {
  const params = useParams<{ id: string }>()
  const [call, setCall] = useState<CallDetail | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [summary, setSummary] = useState('')
  const [emailSubject, setEmailSubject] = useState('')
  const [emailBody, setEmailBody] = useState('')
  const [draft, setDraft] = useState<{ id: string; subject: string; body: string; status: string; suggested_send_date: string | null; next_follow_up_date: string | null } | null>(null)

  const load = useCallback(async () => {
    const headers = await getAuthHeaders()
    const res = await fetch(`/api/calls/${params.id}`, { headers, cache: 'no-store' })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(body.error || 'Could not load this call')
      return
    }
    setCall(body)
    setSummary(body.summary || '')
    setEmailSubject(body.analysis?.follow_up_email?.subject || '')
    setEmailBody(body.analysis?.follow_up_email?.body || '')
    const draftRes = await fetch(`/api/follow-up-drafts?conversation_id=${params.id}`, { headers, cache: 'no-store' })
    const draftBody = await draftRes.json().catch(() => ({}))
    const first = Array.isArray(draftBody.drafts) ? draftBody.drafts[0] : null
    setDraft(first || null)
  }, [params.id])

  useEffect(() => { load() }, [load])

  const status = call?.processing_status
  useEffect(() => {
    if (!status || !['pending', 'transcribing', 'analyzing'].includes(status)) return
    const timer = setInterval(load, 2000)
    return () => clearInterval(timer)
  }, [status, load])

  const save = async (extra: Record<string, unknown> = {}) => {
    setNotice('')
    const headers = await getAuthHeaders()
    const analysis = {
      ...(call?.analysis || {}),
      follow_up_email: { subject: emailSubject, body: emailBody, sent: call?.analysis?.follow_up_email?.sent },
    }
    const res = await fetch(`/api/calls/${params.id}`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ summary, analysis, ...extra }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      setNotice(body.error || 'Save failed')
      return
    }
    setCall(body)
    setNotice('Saved')
  }

  const schedule = async () => {
    const headers = await getAuthHeaders()
    const res = await fetch(`/api/calls/${params.id}/schedule`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      setNotice(body.error || 'Could not create Heather\'s task')
      return
    }
    setNotice('Task assigned to Heather')
    if (body.calendar_url) window.open(body.calendar_url, '_blank', 'noopener,noreferrer')
  }

  const contact = call ? oneContact(call.contacts) : null
  const analysis = call?.analysis

  return (
    <div style={{ minHeight: '100vh', background: '#f8f9fb', color: '#0B2540', fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <CallsHeader title="Call detail" current="calls" />
      <main style={{ maxWidth: 860, margin: '0 auto', padding: '16px 16px 64px' }}>
        <a href="/dashboard/calls" style={{ color: '#00BFA6', fontSize: 13 }}>← All activity</a>
        {error && <div style={{ background: '#fef2f2', color: '#b91c1c', padding: 12, borderRadius: 8, marginTop: 12 }}>{error}</div>}
        {notice && <div style={{ background: 'rgba(0,191,166,0.12)', padding: 12, borderRadius: 8, marginTop: 12 }}>{notice}</div>}
        {!call && !error && <div style={{ marginTop: 16, color: '#94a3b8' }}>Loading…</div>}
        {call && (
          <>
            <h1 style={{ fontSize: 24, margin: '12px 0 4px' }}>{contact?.name || 'Call'}</h1>
            <div style={{ color: '#64748b', marginBottom: 12 }}>
              {[contact?.role, contact?.company, contact?.project_name, contact?.project_location, contact?.province].filter(Boolean).join(' · ')}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              {contact?.phone && <a href={telHref(contact.phone)} style={linkBtn}>Call {contact.phone}</a>}
              {contact?.email ? <a href={`mailto:${contact.email}`} style={linkBtn}>Email {contact.email}</a> : <span style={{ fontSize: 13, color: '#64748b' }}>No email on file</span>}
              {contact?.linkedin_url ? <a href={externalHref(contact.linkedin_url)} target="_blank" rel="noreferrer" style={linkBtn}>LinkedIn</a> : <span style={{ fontSize: 13, color: '#64748b' }}>No LinkedIn saved</span>}
              {contact && <a href={`/dashboard/call/${contact.id}`} style={linkBtn}>Open call screen</a>}
            </div>

            {status && status !== 'done' && (
              <div style={{ background: status === 'error' ? '#fef2f2' : '#fff7ed', borderRadius: 8, padding: 12, marginBottom: 12 }}>
                {status === 'error' ? call.processing_error || 'Processing failed' : `Processing: ${status}`}
              </div>
            )}

            <section style={card}>
              <div style={label}>Outcome</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {CALL_OUTCOMES.map((outcome) => (
                  <button key={outcome} type="button" onClick={() => save({ outcome })} style={pill(call.outcome === outcome)}>
                    {OUTCOME_LABELS[outcome]}
                  </button>
                ))}
              </div>
              {analysis?.outcome_guess && analysis.outcome_guess !== call.outcome && (
                <button type="button" onClick={() => save({ apply_suggested_outcome: true })} style={{ ...pill(false), marginTop: 8 }}>
                  Apply suggested outcome: {OUTCOME_LABELS[analysis.outcome_guess as CallOutcome] || analysis.outcome_guess}
                </button>
              )}
            </section>

            <section style={card}>
              <div style={label}>Notes</div>
              <textarea value={summary} onChange={(e) => setSummary(e.target.value)} style={area} />
              <button type="button" onClick={() => save()} style={primary}>Save notes</button>
            </section>

            {call.playback_url && (
              <section style={card}>
                <div style={label}>Recording {call.duration_sec ? `· ${Math.floor(call.duration_sec / 60)}:${String(call.duration_sec % 60).padStart(2, '0')}` : ''}</div>
                <audio controls src={call.playback_url} style={{ width: '100%' }} />
              </section>
            )}

            {call.transcript && (
              <section style={card}>
                <div style={label}>Transcript</div>
                <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{call.transcript}</div>
              </section>
            )}

            {contact && call.outcome && (
              <OutreachFollowUp
                contactId={contact.id}
                conversationId={call.id}
                outcome={call.outcome}
                summary={call.summary}
                onContactSaved={load}
              />
            )}

            {draft && !analysis && (
              <section style={card}>
                <div style={label}>Follow-up draft · not sent</div>
                <div style={{ fontWeight: 700 }}>{draft.subject}</div>
                <div style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{draft.body}</div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 8 }}>
                  Send {draft.suggested_send_date || '—'} · Next {draft.next_follow_up_date || '—'} · {draft.status}
                </div>
                <a href="/dashboard/calendar" style={{ color: '#00BFA6', fontSize: 13 }}>Open calendar drafts</a>
              </section>
            )}

            {analysis && (
              <>
                <section style={card}>
                  <div style={label}>AI summary</div>
                  <p>{analysis.summary}</p>
                  {analysis.coaching_note && <p style={{ color: '#64748b' }}>{analysis.coaching_note}</p>}
                  {analysis.learned && (
                    <ul>
                      {analysis.learned.crew_size && <li>Crew: {analysis.learned.crew_size}</li>}
                      {analysis.learned.dates && <li>Dates: {analysis.learned.dates}</li>}
                      {analysis.learned.decision_makers && <li>Decision: {analysis.learned.decision_makers}</li>}
                    </ul>
                  )}
                </section>
                <section style={card}>
                  <div style={label}>Key points</div>
                  <div>Covered: {(analysis.points_covered || []).join(', ') || '—'}</div>
                  <div>Missed: {(analysis.points_missed || []).join(', ') || '—'}</div>
                </section>
                <section style={card}>
                  <div style={label}>Objections</div>
                  {(analysis.objections || []).length === 0 && <div>None noted.</div>}
                  {(analysis.objections || []).map((item) => (
                    <div key={item.label} style={{ marginBottom: 8 }}>
                      <strong>{item.label}</strong>
                      <div>{item.handled}</div>
                      {item.suggestion && <div style={{ color: '#64748b' }}>{item.suggestion}</div>}
                    </div>
                  ))}
                </section>
                <section style={card}>
                  <div style={label}>Next step</div>
                  <div>{analysis.next_step || '—'} {analysis.next_step_date ? `· ${analysis.next_step_date}` : ''}</div>
                  <button type="button" onClick={schedule} style={{ ...primary, marginTop: 8 }}>Schedule with Heather</button>
                </section>
                {draft && (
                  <section style={card}>
                    <div style={label}>Follow-up draft · not sent</div>
                    <div style={{ fontWeight: 700 }}>{draft.subject}</div>
                    <div style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{draft.body}</div>
                    <div style={{ fontSize: 12, color: '#64748b', marginTop: 8 }}>
                      Send {draft.suggested_send_date || '—'} · Next {draft.next_follow_up_date || '—'} · {draft.status}
                    </div>
                    <a href="/dashboard/calendar" style={{ color: '#00BFA6', fontSize: 13 }}>Open calendar drafts</a>
                  </section>
                )}
                <section style={card}>
                  <div style={label}>Suggested follow-up email</div>
                  <input value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} style={{ ...area, minHeight: 40 }} />
                  <textarea value={emailBody} onChange={(e) => setEmailBody(e.target.value)} style={area} />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button type="button" onClick={() => navigator.clipboard.writeText(`Subject: ${emailSubject}\n\n${emailBody}`)} style={pill(false)}>Copy email</button>
                    <button type="button" onClick={() => save()} style={pill(false)}>Save email</button>
                    <button type="button" onClick={() => save({ mark_email_sent: true })} style={primary}>Mark sent</button>
                  </div>
                </section>
                <section style={card}>
                  <div style={label}>Discovery questions</div>
                  <ol>
                    {(analysis.discovery_questions || []).map((question) => <li key={question}>{question}</li>)}
                  </ol>
                </section>
              </>
            )}
          </>
        )}
      </main>
    </div>
  )
}

const card: CSSProperties = { background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 14, marginTop: 12 }
const label: CSSProperties = { fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#94a3b8', marginBottom: 8 }
const area: CSSProperties = { width: '100%', minHeight: 90, border: '1px solid #e8ecf0', borderRadius: 8, padding: 8, font: 'inherit', marginBottom: 8, boxSizing: 'border-box' }
const primary: CSSProperties = { background: '#00BFA6', color: '#fff', border: 'none', borderRadius: 8, minHeight: 40, padding: '0 14px', fontWeight: 700, cursor: 'pointer' }
const linkBtn: CSSProperties = { background: '#0B2540', color: '#fff', textDecoration: 'none', borderRadius: 8, minHeight: 40, display: 'inline-flex', alignItems: 'center', padding: '0 12px', fontWeight: 600 }
function pill(active: boolean): CSSProperties {
  return { minHeight: 36, padding: '0 10px', borderRadius: 8, border: active ? '1px solid #00BFA6' : '1px solid #e8ecf0', background: active ? 'rgba(0,191,166,0.12)' : '#fff', cursor: 'pointer', fontWeight: 600 }
}
