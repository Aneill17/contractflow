'use client'

import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import CallsHeader from '@/components/CallsHeader'
import { getAuthHeaders } from '@/lib/auth'
import { OUTCOME_LABELS, type CallOutcome } from '@/lib/sales'
import {
  periodBounds,
  shiftAnchor,
  vancouverToday,
  type Granularity,
} from '@/lib/periods'

interface Stats {
  calls: number
  connected: number
  voicemails: number
  no_answer: number
  meetings_booked: number
  quotes_requested: number
  emails_sent: number
  linkedin_messages: number
  replies: number
  connect_rate: number | null
}

interface Activity {
  id: string
  created_at: string
  type: string
  direction: string
  outcome: string | null
  summary: string
  duration_sec: number | null
  contact_name: string | null
  company: string | null
  project_name: string | null
}

interface Payload {
  from: string
  to: string
  stats: Stats
  trend: { label: string; from: string; calls: number; connected: number }[]
  days: { date: string; activities: Activity[] }[]
}

const N = '#0B2540'

function fmtDuration(seconds: number | null): string {
  if (!seconds && seconds !== 0) return '—'
  const mins = Math.floor(seconds / 60)
  const rest = seconds % 60
  return `${mins}:${String(rest).padStart(2, '0')}`
}

export default function CallsDashboardPage() {
  const [granularity, setGranularity] = useState<Granularity>('day')
  const [anchor, setAnchor] = useState(vancouverToday())
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const bounds = periodBounds(anchor, granularity)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const headers = await getAuthHeaders()
      const params = new URLSearchParams({ from: bounds.from, to: bounds.to, granularity })
      const res = await fetch(`/api/activity?${params}`, { headers, cache: 'no-store' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(body.error || 'Could not load activity')
        setData(null)
        return
      }
      setData(body)
    } catch {
      setError('Network error')
    } finally {
      setLoading(false)
    }
  }, [bounds.from, bounds.to, granularity])

  useEffect(() => { load() }, [load])

  const stats = data?.stats
  const maxCalls = Math.max(1, ...(data?.trend || []).map((bar) => bar.calls))
  const cards: [string, string][] = stats ? [
    ['Calls', String(stats.calls)],
    ['Connected', String(stats.connected)],
    ['Voicemails', String(stats.voicemails)],
    ['No answer', String(stats.no_answer)],
    ['Meetings', String(stats.meetings_booked)],
    ['Quotes', String(stats.quotes_requested)],
    ['Emails sent', String(stats.emails_sent)],
    ['LinkedIn', String(stats.linkedin_messages)],
    ['Replies', String(stats.replies)],
    ['Connect rate', stats.connect_rate === null ? '—' : `${Math.round(stats.connect_rate * 100)}%`],
  ] : []

  return (
    <div style={{ minHeight: '100vh', background: '#f8f9fb', color: N, fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <CallsHeader title="Calls and activity" current="calls" />
      <main style={{ maxWidth: 1100, margin: '0 auto', padding: '16px 16px 48px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 14 }}>
          {(['day', 'week', 'month'] as Granularity[]).map((item) => (
            <button key={item} type="button" onClick={() => setGranularity(item)} style={chip(granularity === item)}>
              {item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
          <button type="button" onClick={() => setAnchor(shiftAnchor(anchor, granularity, -1))} style={chip(false)}>Prev</button>
          <input type="date" value={anchor} onChange={(e) => e.target.value && setAnchor(e.target.value)} style={{ minHeight: 40, border: '1px solid #e8ecf0', borderRadius: 8, padding: '0 8px' }} />
          <button type="button" onClick={() => setAnchor(shiftAnchor(anchor, granularity, 1))} style={chip(false)}>Next</button>
          <span style={{ fontSize: 13, color: '#64748b' }}>{bounds.from === bounds.to ? bounds.from : `${bounds.from} – ${bounds.to}`}</span>
        </div>

        {error && <div style={{ background: '#fef2f2', color: '#b91c1c', borderRadius: 8, padding: 12, marginBottom: 12 }}>{error}</div>}
        {loading && <div style={{ color: '#94a3b8' }}>Loading…</div>}

        {stats && (
          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8, marginBottom: 16 }}>
            {cards.map(([label, value]) => (
              <div key={label} style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 10, padding: '10px 12px' }}>
                <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{label}</div>
                <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{value}</div>
              </div>
            ))}
          </section>
        )}

        {data && (
          <section style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 12, marginBottom: 18 }}>
            <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 8 }}>Calls over recent periods. Connect rate counts connected, meetings booked, and quotes requested.</div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 120 }}>
              {data.trend.map((bar) => (
                <div key={`${bar.label}-${bar.from}`} style={{ flex: 1, textAlign: 'center' }}>
                  <div style={{ height: 90, display: 'flex', alignItems: 'flex-end' }}>
                    <div style={{ width: '100%', height: `${Math.max(4, (bar.calls / maxCalls) * 90)}px`, background: '#00BFA6', borderRadius: 6 }} title={`${bar.calls} calls`} />
                  </div>
                  <div style={{ fontSize: 10, color: '#64748b', marginTop: 4 }}>{bar.label}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        <h2 style={{ fontSize: 18, margin: '0 0 10px' }}>Activity</h2>
        {data && data.days.length === 0 && <div style={{ color: '#94a3b8' }}>Nothing logged in this period.</div>}
        {data?.days.map((group) => (
          <section key={group.date} style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>{group.date}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {group.activities.map((item) => (
                <a key={item.id} href={`/dashboard/calls/${item.id}`} style={{ display: 'block', background: '#fff', border: '1px solid #e8ecf0', borderRadius: 10, padding: '10px 12px', textDecoration: 'none', color: N }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{item.contact_name || 'Unknown'}</strong>
                    <span style={{ fontSize: 12, color: '#64748b' }}>{item.type} · {item.direction} · {fmtDuration(item.duration_sec)}</span>
                  </div>
                  <div style={{ fontSize: 13, color: '#64748b', marginTop: 2 }}>
                    {[item.company, item.project_name, item.outcome ? (OUTCOME_LABELS[item.outcome as CallOutcome] || item.outcome) : null].filter(Boolean).join(' · ') || 'No project'}
                  </div>
                  <div style={{ fontSize: 14, marginTop: 4 }}>{item.summary || 'No summary'}</div>
                </a>
              ))}
            </div>
          </section>
        ))}
      </main>
    </div>
  )
}

function chip(active: boolean): CSSProperties {
  return {
    minHeight: 40,
    padding: '0 12px',
    borderRadius: 8,
    border: active ? '1px solid #00BFA6' : '1px solid #e8ecf0',
    background: active ? 'rgba(0,191,166,0.12)' : '#fff',
    fontWeight: 600,
    cursor: 'pointer',
  }
}
