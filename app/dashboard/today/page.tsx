'use client'

import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { getAuthHeaders } from '@/lib/auth'
import { useRole } from '@/components/UserRoleContext'
import {
  CALL_OUTCOMES,
  CONTACT_STATUS_LABELS,
  OUTCOME_FOLLOW_UP,
  OUTCOME_LABELS,
  PROJECT_STATUS_LABELS,
  addDays,
  businessToday,
  externalHref,
  telHref,
  type CallOutcome,
} from '@/lib/sales'

interface TargetContact {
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
  priority: number | null
  call_date: string | null
  suggested_opener: string | null
  voicemail_script: string | null
  outcome: string | null
  next_step: string | null
  next_step_date: string | null
  status: string
}

interface FollowUp extends TargetContact {
  follow_up_date?: string | null
  follow_up_reason?: string | null
}

interface TodayPayload {
  date: string
  targets: TargetContact[]
  follow_ups: FollowUp[]
  summary: {
    status: Record<string, number>
    outcome: Record<string, number>
    project_status: Record<string, number>
  }
}

interface SuggestedCall {
  contact_id: string
  name: string
  company: string | null
  role: string | null
  phone: string | null
  email: string | null
  project_id: string | null
  project_name: string | null
  strike_zone: string | null
  crew_travel: string | null
  ranking_reason: string | null
  follow_up_due: boolean
  suggested_rank: number
  reason: string
}

const N = '#0B2540'
const T = '#00BFA6'

function shiftDate(iso: string, days: number): string {
  return addDays(iso, days)
}

function CountRow({ title, counts, labels }: { title: string; counts: Record<string, number>; labels?: Record<string, string> }) {
  const entries = Object.entries(counts).filter(([, n]) => n > 0)
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#94a3b8', marginBottom: 8 }}>{title}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {entries.length === 0 && <span style={{ fontSize: 12, color: '#94a3b8' }}>None yet</span>}
        {entries.map(([key, n]) => (
          <span key={key} style={{ background: '#f8f9fb', border: '1px solid #e8ecf0', borderRadius: 999, padding: '4px 10px', fontSize: 12, color: N }}>
            {labels?.[key] || key.replace(/_/g, ' ')} <strong>{n}</strong>
          </span>
        ))}
      </div>
    </div>
  )
}

function TargetCard({
  contact,
  saving,
  onOutcome,
}: {
  contact: TargetContact
  saving: boolean
  onOutcome: (outcome: CallOutcome) => void
}) {
  const place = [contact.project_name, contact.project_location, contact.province].filter(Boolean).join(' · ')
  return (
    <article style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 16, boxShadow: '0 1px 4px rgba(11,37,64,0.05)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 700, color: N }}>{contact.name}</div>
          <div style={{ fontSize: 13, color: '#64748b', marginTop: 2 }}>
            {[contact.role, contact.company].filter(Boolean).join(' · ') || 'No company'}
          </div>
          {place && <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>{place}</div>}
        </div>
        <div style={{ background: contact.priority ? 'rgba(0,191,166,0.12)' : '#f8f9fb', color: contact.priority ? T : '#94a3b8', borderRadius: 8, padding: '6px 10px', fontSize: 12, fontWeight: 700, flexShrink: 0 }}>
          {contact.priority ? `P${contact.priority}` : 'No priority'}
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
        <a href={`/dashboard/call/${contact.id}`} style={{ ...actionLink, background: '#00BFA6' }}>Start call</a>
        {contact.phone && (
          <a href={telHref(contact.phone)} style={actionLink}>Call {contact.phone}</a>
        )}
        {contact.email && (
          <a href={`mailto:${contact.email}`} style={actionLink}>Email</a>
        )}
        {contact.linkedin_url && (
          <a href={externalHref(contact.linkedin_url)} target="_blank" rel="noreferrer" style={actionLink}>LinkedIn</a>
        )}
      </div>

      {contact.suggested_opener && (
        <div style={scriptBox}>
          <div style={scriptLabel}>Opener</div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{contact.suggested_opener}</div>
        </div>
      )}
      {contact.voicemail_script && (
        <div style={scriptBox}>
          <div style={scriptLabel}>Voicemail</div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{contact.voicemail_script}</div>
        </div>
      )}

      {(contact.outcome || contact.next_step) && (
        <div style={{ marginTop: 12, fontSize: 12, color: '#64748b' }}>
          {contact.outcome ? OUTCOME_LABELS[contact.outcome as CallOutcome] || contact.outcome : 'No outcome'}
          {contact.next_step ? ` · ${contact.next_step}` : ''}
          {contact.next_step_date ? ` · ${contact.next_step_date}` : ''}
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
        {CALL_OUTCOMES.map((outcome) => (
          <button
            key={outcome}
            type="button"
            disabled={saving}
            onClick={() => onOutcome(outcome)}
            style={{
              minHeight: 44,
              padding: '8px 12px',
              borderRadius: 8,
              border: contact.outcome === outcome ? `1.5px solid ${T}` : '1px solid #e8ecf0',
              background: contact.outcome === outcome ? 'rgba(0,191,166,0.12)' : '#fff',
              color: N,
              fontSize: 13,
              fontWeight: 600,
              cursor: saving ? 'wait' : 'pointer',
            }}
          >
            {OUTCOME_LABELS[outcome]}
          </button>
        ))}
      </div>
    </article>
  )
}

const actionLink: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 44,
  padding: '0 14px',
  borderRadius: 8,
  background: N,
  color: '#fff',
  textDecoration: 'none',
  fontSize: 14,
  fontWeight: 600,
}

const scriptBox: CSSProperties = {
  marginTop: 12,
  background: '#f8f9fb',
  borderRadius: 8,
  padding: '10px 12px',
  fontSize: 14,
  lineHeight: 1.5,
  color: '#334155',
}

const scriptLabel: CSSProperties = {
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: '0.12em',
  textTransform: 'uppercase',
  color: '#94a3b8',
  marginBottom: 4,
}

export default function TodayPage() {
  const { signOut, userName } = useRole()
  const [date, setDate] = useState(businessToday())
  const [data, setData] = useState<TodayPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [suggested, setSuggested] = useState<SuggestedCall[]>([])

  const load = useCallback(async (day: string) => {
    setLoading(true)
    setError('')
    try {
      const headers = await getAuthHeaders()
      const res = await fetch(`/api/targets?date=${day}`, { headers, cache: 'no-store' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        const message = body.error || `Could not load ${day}`
        const missing = /column|schema cache|does not exist/i.test(message)
        setError(missing
          ? `${message} Run supabase/migrations/023_sales_targets_and_tasks.sql in the Supabase SQL editor, then reload.`
          : message)
        setData(null)
        return
      }
      setData(body)
      const planRes = await fetch(`/api/call-plan?date=${day}`, { headers, cache: 'no-store' })
      const planBody = await planRes.json().catch(() => ({}))
      setSuggested(planRes.ok && Array.isArray(planBody.suggested) ? planBody.suggested : [])
    } catch {
      setError('Network error')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load(date) }, [date, load])

  const logOutcome = async (contact: TargetContact, outcome: CallOutcome) => {
    const plan = OUTCOME_FOLLOW_UP[outcome]
    const nextDate = plan.days === null ? null : shiftDate(date, plan.days)
    setSavingId(contact.id)
    setNotice('')
    try {
      const headers = await getAuthHeaders()
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contact_id: contact.id,
          type: 'call',
          direction: 'outbound',
          summary: plan.summary,
          actor: userName || 'Austin',
          outcome,
          next_step: plan.next_step,
          next_step_date: nextDate,
          follow_up_date: nextDate,
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setNotice(body.error || 'Could not log that outcome')
        return
      }
      setNotice(`${contact.name}: ${OUTCOME_LABELS[outcome]}`)
      await load(date)
    } catch {
      setNotice('Network error')
    } finally {
      setSavingId(null)
    }
  }

  const summary = data?.summary

  return (
    <div style={{ minHeight: '100vh', background: '#f8f9fb', color: N, fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <style>{`
        .today-nav a { color: rgba(255,255,255,0.75); text-decoration: none; font-size: 13px; font-weight: 600; padding: 8px 10px; border-radius: 8px; }
        .today-nav a[aria-current="page"] { color: #00BFA6; background: rgba(0,191,166,0.15); }
        @media (max-width: 720px) {
          .today-summary { grid-template-columns: 1fr !important; }
        }
      `}</style>

      <header style={{ background: N, color: '#fff', padding: '14px 16px 12px' }}>
        <div style={{ maxWidth: 880, margin: '0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <div>
              <div style={{ fontSize: 18, fontWeight: 700 }}>Contract<span style={{ color: T }}>Flow</span></div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>Today · Elias Range Stays</div>
            </div>
            <button type="button" onClick={() => signOut()} style={{ background: 'transparent', color: 'rgba(255,255,255,0.7)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 8, minHeight: 40, padding: '0 12px', cursor: 'pointer' }}>
              Sign out
            </button>
          </div>
          <nav className="today-nav" style={{ display: 'flex', gap: 4, overflowX: 'auto', marginTop: 12 }}>
            <a href="/dashboard/today" aria-current="page">Today</a>
            <a href="/dashboard/projects">Projects</a>
            <a href="/dashboard/calendar">Calendar</a>
            <a href="/dashboard/funnel">Funnel</a>
            <a href="/dashboard/calls">Calls</a>
            <a href="/dashboard/calls/script">Script</a>
            <a href="/dashboard/contacts">Contacts</a>
            <a href="/">Contracts</a>
            <a href="/dashboard/pipeline">Pipeline</a>
            <a href="/dashboard/units">Units</a>
          </nav>
        </div>
      </header>

      <main style={{ maxWidth: 880, margin: '0 auto', padding: '16px 16px 48px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 16 }}>
          <button type="button" onClick={() => setDate(shiftDate(date, -1))} style={dayBtn}>Prev</button>
          <input
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            style={{ minHeight: 44, border: '1px solid #e8ecf0', borderRadius: 8, padding: '0 10px', fontSize: 16, color: N }}
          />
          <button type="button" onClick={() => setDate(shiftDate(date, 1))} style={dayBtn}>Next</button>
          <button type="button" onClick={() => setDate(businessToday())} style={dayBtn}>Today</button>
        </div>

        {notice && <div style={{ marginBottom: 12, padding: '10px 12px', background: 'rgba(0,191,166,0.1)', borderRadius: 8, color: '#0f766e', fontSize: 14 }}>{notice}</div>}
        {error && <div style={{ marginBottom: 12, padding: '10px 12px', background: '#fef2f2', borderRadius: 8, color: '#b91c1c', fontSize: 14 }}>{error}</div>}

        {summary && (
          <section className="today-summary" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14, background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 14, marginBottom: 18 }}>
            <CountRow title="Status" counts={summary.status} labels={CONTACT_STATUS_LABELS as Record<string, string>} />
            <CountRow title="Outcome" counts={summary.outcome} labels={OUTCOME_LABELS} />
            <CountRow title="Project" counts={summary.project_status} labels={PROJECT_STATUS_LABELS} />
          </section>
        )}

        <h1 style={{ fontSize: 20, margin: '0 0 10px' }}>Suggested call order</h1>
        <div style={{ fontSize: 13, color: '#64748b', marginBottom: 10 }}>
          Strike-zone projects first, then pre-strike. Travelling crews come ahead of local ones. Follow-ups due are included. Existing call records stay as they are.
        </div>
        {!loading && suggested.length === 0 && (
          <div style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 16, color: '#64748b', fontSize: 14, marginBottom: 18 }}>
            No ranked project people yet. Run 026_signal_ranking.sql, then open Projects.
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 24 }}>
          {suggested.map((row) => (
            <article key={`${row.contact_id}-${row.project_id || 'none'}`} style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{row.suggested_rank}. {row.name}</div>
                  <div style={{ fontSize: 13, color: '#64748b', marginTop: 2 }}>
                    {[row.role, row.company, row.project_name].filter(Boolean).join(' · ')}
                  </div>
                  <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>{row.reason}</div>
                  {row.ranking_reason && <div style={{ fontSize: 12, color: '#334155', marginTop: 4 }}>{row.ranking_reason}</div>}
                </div>
                {row.follow_up_due && (
                  <span style={{ background: 'rgba(245,158,11,0.15)', color: '#b45309', borderRadius: 8, padding: '4px 8px', fontSize: 11, fontWeight: 700, height: 'fit-content' }}>Follow-up</span>
                )}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                <a href={`/dashboard/call/${row.contact_id}`} style={{ ...actionLink, background: '#00BFA6' }}>Start call</a>
                {row.phone && <a href={telHref(row.phone)} style={actionLink}>Call {row.phone}</a>}
                {row.email && <a href={`mailto:${row.email}`} style={actionLink}>Email</a>}
                {row.project_id && <a href={`/dashboard/projects/${row.project_id}`} style={actionLink}>Project</a>}
              </div>
            </article>
          ))}
        </div>

        <h1 style={{ fontSize: 20, margin: '0 0 10px' }}>Call list</h1>
        {loading && <div style={{ color: '#94a3b8', fontSize: 14 }}>Loading…</div>}
        {!loading && data && data.targets.length === 0 && (
          <div style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 16, color: '#64748b', fontSize: 14 }}>
            No targets with a call date of {date}. Set a call date on a contact, or post a list to /api/targets/bulk.
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {data?.targets.map((contact) => (
            <TargetCard
              key={contact.id}
              contact={contact}
              saving={savingId === contact.id}
              onOutcome={(outcome) => logOutcome(contact, outcome)}
            />
          ))}
        </div>

        <h2 style={{ fontSize: 18, margin: '28px 0 10px' }}>Follow-ups due</h2>
        {!loading && data && data.follow_ups.length === 0 && (
          <div style={{ color: '#94a3b8', fontSize: 14 }}>Nothing due on or before {date}.</div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {data?.follow_ups.map((row) => (
            <div key={row.id} style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 10, padding: '12px 14px' }}>
              <div style={{ fontWeight: 700 }}>{row.name}</div>
              <div style={{ fontSize: 13, color: '#64748b', marginTop: 2 }}>
                {row.follow_up_date} · {row.follow_up_reason || row.next_step || 'Follow up'}
                {row.company ? ` · ${row.company}` : ''}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                {row.phone && <a href={telHref(row.phone)} style={{ ...actionLink, background: T }}>Call</a>}
                {row.email && <a href={`mailto:${row.email}`} style={actionLink}>Email</a>}
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  )
}

const dayBtn: CSSProperties = {
  minHeight: 44,
  padding: '0 14px',
  borderRadius: 8,
  border: '1px solid #e8ecf0',
  background: '#fff',
  color: N,
  fontWeight: 600,
  cursor: 'pointer',
}
