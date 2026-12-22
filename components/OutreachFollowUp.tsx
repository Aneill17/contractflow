'use client'

import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { getAuthHeaders } from '@/lib/auth'
import { callOutcomeLabel, linkedInSearchHref, OUTREACH_MIGRATION_HINT } from '@/lib/outreach'
import { externalHref, OUTCOME_LABELS, type CallOutcome } from '@/lib/sales'

interface OutreachContact {
  id: string
  name: string
  company: string | null
  email: string | null
  linkedin_url: string | null
  linkedin_status: string | null
  project_name: string | null
}

interface OutreachActivity {
  id: string
  call_outcome: string | null
  call_took_place: boolean
  email_address: string | null
  email_draft_subject: string | null
  email_draft_body: string | null
  email_sent: boolean
  linkedin_url: string | null
  linkedin_draft_body: string | null
  linkedin_connected: boolean
  linkedin_message_sent: boolean
  contact: OutreachContact
  project_name: string | null
}

export default function OutreachFollowUp({
  contactId,
  conversationId,
  outcome,
  summary,
  logConversation = false,
  onContactSaved,
}: {
  contactId: string
  conversationId?: string | null
  outcome?: string | null
  summary?: string | null
  logConversation?: boolean
  onContactSaved?: () => void
}) {
  const [activity, setActivity] = useState<OutreachActivity | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState('')
  const [linkedinUrl, setLinkedinUrl] = useState('')
  const [emailSubject, setEmailSubject] = useState('')
  const [emailBody, setEmailBody] = useState('')
  const [linkedinBody, setLinkedinBody] = useState('')

  const apply = (row: OutreachActivity) => {
    setActivity(row)
    setEmail(row.contact.email || row.email_address || '')
    setLinkedinUrl(row.contact.linkedin_url || row.linkedin_url || '')
    setEmailSubject(row.email_draft_subject || '')
    setEmailBody(row.email_draft_body || '')
    setLinkedinBody(row.linkedin_draft_body || '')
  }

  const load = useCallback(async () => {
    setError('')
    const headers = await getAuthHeaders()
    if (outcome) {
      const created = await fetch('/api/outreach', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contact_id: contactId,
          conversation_id: conversationId || undefined,
          outcome,
          summary: summary || undefined,
          log_conversation: logConversation,
        }),
      })
      const createdBody = await created.json().catch(() => ({}))
      if (!created.ok) {
        setError(createdBody.error || OUTREACH_MIGRATION_HINT)
        return
      }
      apply(createdBody)
      return
    }
    const lookups = conversationId
      ? [`conversation_id=${conversationId}`, `contact_id=${contactId}`]
      : [`contact_id=${contactId}`]
    for (const query of lookups) {
      const existing = await fetch(`/api/outreach?${query}`, { headers, cache: 'no-store' })
      const existingBody = await existing.json().catch(() => ({}))
      if (existing.ok && existingBody.activity) {
        apply(existingBody.activity)
        return
      }
      if (!existing.ok) {
        setError(existingBody.error || OUTREACH_MIGRATION_HINT)
        return
      }
    }
  }, [contactId, conversationId, outcome, summary, logConversation])

  useEffect(() => { load() }, [load])

  const patch = async (body: Record<string, unknown>, okMessage: string) => {
    if (!activity) return
    setBusy(true)
    setNotice('')
    setError('')
    try {
      const headers = await getAuthHeaders()
      const res = await fetch(`/api/outreach/${activity.id}`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const next = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(next.error || 'Could not update outreach')
        return
      }
      apply(next)
      setNotice(okMessage)
      onContactSaved?.()
    } catch {
      setError('Network error')
    } finally {
      setBusy(false)
    }
  }

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setNotice(`${label} copied`)
    } catch {
      setError('Could not copy')
    }
  }

  if (!outcome && !activity && !error) return null

  const contact = activity?.contact
  const storedLinkedIn = contact?.linkedin_url || activity?.linkedin_url
  const storedEmail = contact?.email || activity?.email_address
  const outcomeKey = (activity?.call_outcome || outcome || '') as CallOutcome

  return (
    <section style={card}>
      <div style={label}>Follow-up · drafts only, nothing is sent from here</div>
      {error && <div style={{ background: '#fef2f2', color: '#b91c1c', padding: 10, borderRadius: 8, marginBottom: 10 }}>{error}</div>}
      {notice && <div style={{ background: 'rgba(0,191,166,0.12)', padding: 10, borderRadius: 8, marginBottom: 10 }}>{notice}</div>}
      {!activity && !error && <div style={{ color: '#94a3b8' }}>Preparing drafts…</div>}
      {activity && (
        <>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>
            {callOutcomeLabel(activity.call_outcome)}
            {outcomeKey && OUTCOME_LABELS[outcomeKey] ? ` · ${OUTCOME_LABELS[outcomeKey]}` : ''}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            <span style={chip(activity.call_took_place)}>{activity.call_took_place ? 'Call took place' : 'Call did not take place'}</span>
            <span style={chip(activity.email_sent)}>{activity.email_sent ? 'Email sent' : 'Email not marked sent'}</span>
            <span style={chip(activity.linkedin_connected)}>{activity.linkedin_connected ? 'LinkedIn connected' : 'LinkedIn not connected'}</span>
            <span style={chip(activity.linkedin_message_sent)}>{activity.linkedin_message_sent ? 'LinkedIn message sent' : 'LinkedIn message not sent'}</span>
          </div>

          <div style={{ display: 'grid', gap: 10, marginBottom: 14 }}>
            <label style={fieldLabel}>
              Email
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Add email address" style={input} />
                <button type="button" disabled={busy} onClick={() => patch({ email }, 'Email saved')} style={ghost}>Save email</button>
                {storedEmail && <a href={`mailto:${storedEmail}`} style={linkBtn}>Open email</a>}
              </div>
              {!storedEmail && <div style={hint}>No email on file. LinkedIn draft is still ready below.</div>}
            </label>
            <label style={fieldLabel}>
              LinkedIn
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                <input value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} placeholder="https://www.linkedin.com/in/..." style={input} />
                <button type="button" disabled={busy} onClick={() => patch({ linkedin_url: linkedinUrl }, 'LinkedIn saved')} style={ghost}>Save LinkedIn</button>
                {storedLinkedIn ? (
                  <a href={externalHref(storedLinkedIn)} target="_blank" rel="noreferrer" style={linkBtn}>Open LinkedIn</a>
                ) : (
                  <a href={linkedInSearchHref(contact?.name, contact?.company)} target="_blank" rel="noreferrer" style={linkBtn}>Find on LinkedIn</a>
                )}
              </div>
              {!storedLinkedIn && <div style={hint}>No LinkedIn profile saved. Add the URL, or search LinkedIn and paste it here.</div>}
            </label>
          </div>

          {storedEmail && (
            <div style={{ marginBottom: 14 }}>
              <div style={label}>Follow-up email draft</div>
              <input value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} style={{ ...input, width: '100%', marginBottom: 8 }} />
              <textarea value={emailBody} onChange={(e) => setEmailBody(e.target.value)} style={area} />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button type="button" onClick={() => copy(`Subject: ${emailSubject}\n\n${emailBody}`, 'Email draft')} style={ghost}>Copy email</button>
                <button type="button" disabled={busy} onClick={() => patch({ email_draft_subject: emailSubject, email_draft_body: emailBody }, 'Email draft saved')} style={ghost}>Save draft</button>
                <button type="button" disabled={busy || activity.email_sent} onClick={() => patch({ email_draft_subject: emailSubject, email_draft_body: emailBody, mark_email_sent: true }, 'Email marked sent')} style={primary}>
                  {activity.email_sent ? 'Email marked sent' : 'Mark email sent'}
                </button>
              </div>
            </div>
          )}

          <div>
            <div style={label}>LinkedIn message draft</div>
            <textarea value={linkedinBody} onChange={(e) => setLinkedinBody(e.target.value)} style={area} />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" onClick={() => copy(linkedinBody, 'LinkedIn message')} style={ghost}>Copy LinkedIn message</button>
              <button type="button" disabled={busy} onClick={() => patch({ linkedin_draft_body: linkedinBody }, 'LinkedIn draft saved')} style={ghost}>Save draft</button>
              <button type="button" disabled={busy || activity.linkedin_connected} onClick={() => patch({ mark_linkedin_connected: true }, 'LinkedIn marked connected')} style={ghost}>
                {activity.linkedin_connected ? 'LinkedIn connected' : 'Mark LinkedIn connected'}
              </button>
              <button type="button" disabled={busy || activity.linkedin_message_sent} onClick={() => patch({ linkedin_draft_body: linkedinBody, mark_linkedin_message_sent: true }, 'LinkedIn message marked sent')} style={primary}>
                {activity.linkedin_message_sent ? 'LinkedIn message marked sent' : 'Mark LinkedIn message sent'}
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  )
}

const card: CSSProperties = { background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 14, marginTop: 12 }
const label: CSSProperties = { fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#94a3b8', marginBottom: 8 }
const fieldLabel: CSSProperties = { fontSize: 13, fontWeight: 600 }
const hint: CSSProperties = { fontSize: 12, color: '#64748b', marginTop: 6 }
const input: CSSProperties = { flex: 1, minWidth: 180, minHeight: 40, border: '1px solid #e8ecf0', borderRadius: 8, padding: '0 10px', font: 'inherit' }
const area: CSSProperties = { width: '100%', minHeight: 110, border: '1px solid #e8ecf0', borderRadius: 8, padding: 8, font: 'inherit', marginBottom: 8, boxSizing: 'border-box' }
const primary: CSSProperties = { background: '#00BFA6', color: '#fff', border: 'none', borderRadius: 8, minHeight: 40, padding: '0 14px', fontWeight: 700, cursor: 'pointer' }
const ghost: CSSProperties = { background: '#fff', color: '#0B2540', border: '1px solid #e8ecf0', borderRadius: 8, minHeight: 40, padding: '0 14px', fontWeight: 600, cursor: 'pointer' }
const linkBtn: CSSProperties = { background: '#0B2540', color: '#fff', textDecoration: 'none', borderRadius: 8, minHeight: 40, display: 'inline-flex', alignItems: 'center', padding: '0 12px', fontWeight: 600 }
function chip(done: boolean): CSSProperties {
  return {
    background: done ? 'rgba(0,191,166,0.12)' : '#f8f9fb',
    color: done ? '#0f766e' : '#64748b',
    borderRadius: 8,
    padding: '4px 8px',
    fontSize: 12,
    fontWeight: 700,
  }
}
