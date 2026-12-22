'use client'

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import ProjectsHeader from '@/components/ProjectsHeader'
import { getAuthHeaders } from '@/lib/auth'
import { RANKING_MIGRATION_HINT, STRIKE_ZONE_LABELS, type StrikeZone } from '@/lib/ranking'
import { addDays, businessToday } from '@/lib/sales'

const N = '#0B2540'
const T = '#00BFA6'

interface CalendarItem {
  id: string
  date: string
  kind: string
  title: string
  project_id: string | null
  project_name: string | null
  strike_zone: StrikeZone | null
  priority: boolean
  href: string | null
  detail: string | null
}

interface DraftRow {
  id: string
  subject: string
  body: string
  status: string
  suggested_send_date: string | null
  next_follow_up_date: string | null
  contacts?: { name?: string | null; email?: string | null } | { name?: string | null; email?: string | null }[] | null
}

function contactName(value: DraftRow['contacts']) {
  if (!value) return 'Contact'
  const row = Array.isArray(value) ? value[0] : value
  return row?.name || 'Contact'
}

export default function CalendarPage() {
  const today = businessToday()
  const [from, setFrom] = useState(addDays(today, -7))
  const [to, setTo] = useState(addDays(today, 45))
  const [items, setItems] = useState<CalendarItem[]>([])
  const [zones, setZones] = useState({ strike: 0, pre_strike: 0, later: 0 })
  const [drafts, setDrafts] = useState<DraftRow[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const headers = await getAuthHeaders()
      const [calRes, draftRes] = await Promise.all([
        fetch(`/api/calendar?from=${from}&to=${to}`, { headers, cache: 'no-store' }),
        fetch('/api/follow-up-drafts?status=draft', { headers, cache: 'no-store' }),
      ])
      const calBody = await calRes.json().catch(() => ({}))
      const draftBody = await draftRes.json().catch(() => ({}))
      if (!calRes.ok) {
        setError(calBody.error || RANKING_MIGRATION_HINT)
        setItems([])
        return
      }
      setItems(Array.isArray(calBody.items) ? calBody.items : [])
      setZones(calBody.zones || { strike: 0, pre_strike: 0, later: 0 })
      setDrafts(draftRes.ok && Array.isArray(draftBody.drafts) ? draftBody.drafts : [])
    } catch {
      setError('Network error')
    } finally {
      setLoading(false)
    }
  }, [from, to])

  useEffect(() => { load() }, [load])

  const grouped = useMemo(() => {
    const map = new Map<string, CalendarItem[]>()
    for (const item of items) {
      const list = map.get(item.date) || []
      list.push(item)
      map.set(item.date, list)
    }
    return Array.from(map.entries())
  }, [items])

  const patchDraft = async (id: string, patch: Record<string, unknown>) => {
    setSavingId(id)
    const headers = await getAuthHeaders()
    await fetch(`/api/follow-up-drafts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(patch),
    })
    setSavingId(null)
    await load()
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f8f9fb', color: N, fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <ProjectsHeader title="Calendar · strike windows and daily outreach" current="calendar" />
      <main style={{ maxWidth: 1180, margin: '0 auto', padding: '20px 16px 56px' }}>
        <div style={{ fontSize: 26, fontWeight: 700 }}>Calendar</div>
        <div style={{ fontSize: 13, color: '#64748b', marginTop: 4, marginBottom: 16 }}>
          Strike windows, scheduled calls, daily outreach outputs, follow-up drafts, and meetings. Priority items are marked.
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 16 }}>
          {([
            ['strike', zones.strike],
            ['pre_strike', zones.pre_strike],
            ['later', zones.later],
          ] as const).map(([key, count]) => (
            <div key={key} style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 14 }}>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#94a3b8' }}>
                {STRIKE_ZONE_LABELS[key]}
              </div>
              <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{count}</div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
          <input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} style={field} />
          <input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} style={field} />
        </div>

        {error && <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', borderRadius: 10, padding: 12, marginBottom: 16 }}>{error}</div>}
        {loading && <div style={{ color: '#94a3b8' }}>Loading calendar…</div>}

        {grouped.map(([date, rows]) => (
          <section key={date} style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>{date}{date === today ? ' · Today' : ''}</div>
            <div style={{ display: 'grid', gap: 8 }}>
              {rows.map((item) => (
                <article key={item.id} style={{ background: '#fff', border: `1px solid ${item.priority ? T : '#e8ecf0'}`, borderRadius: 12, padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <div>
                      {item.href ? <a href={item.href} style={{ color: N, fontWeight: 700, textDecoration: 'none' }}>{item.title}</a> : <div style={{ fontWeight: 700 }}>{item.title}</div>}
                      <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                        {[item.kind.replace(/_/g, ' '), item.project_name, item.strike_zone ? STRIKE_ZONE_LABELS[item.strike_zone] : null, item.detail].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    {item.priority && (
                      <span style={{ background: 'rgba(0,191,166,0.12)', color: T, borderRadius: 8, padding: '4px 8px', fontSize: 11, fontWeight: 700, height: 'fit-content' }}>Priority</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}

        <h2 style={{ fontSize: 18, margin: '28px 0 10px' }}>Follow-up drafts</h2>
        <div style={{ fontSize: 13, color: '#64748b', marginBottom: 10 }}>
          Drafts stay drafts until you approve them. Nothing is sent from here.
        </div>
        {drafts.length === 0 && !loading && <div style={{ color: '#94a3b8', fontSize: 14 }}>No drafts waiting.</div>}
        <div style={{ display: 'grid', gap: 10 }}>
          {drafts.map((draft) => (
            <article key={draft.id} style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 14 }}>
              <div style={{ fontWeight: 700 }}>{contactName(draft.contacts)} · {draft.subject}</div>
              <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                Send {draft.suggested_send_date || '—'} · Next follow-up {draft.next_follow_up_date || '—'}
              </div>
              <textarea
                defaultValue={draft.body}
                onBlur={(e) => patchDraft(draft.id, { body: e.target.value })}
                style={{ ...field, width: '100%', minHeight: 90, marginTop: 8, boxSizing: 'border-box' }}
              />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                <button type="button" disabled={savingId === draft.id} onClick={() => patchDraft(draft.id, { status: 'approved' })} style={primary}>Approve draft</button>
                <button type="button" disabled={savingId === draft.id} onClick={() => navigator.clipboard.writeText(`Subject: ${draft.subject}\n\n${draft.body}`)} style={ghost}>Copy</button>
                <button type="button" disabled={savingId === draft.id} onClick={() => patchDraft(draft.id, { status: 'dismissed' })} style={ghost}>Dismiss</button>
              </div>
            </article>
          ))}
        </div>
      </main>
    </div>
  )
}

const field: CSSProperties = {
  border: '1px solid #e8ecf0',
  borderRadius: 8,
  padding: '8px 10px',
  fontSize: 13,
  background: '#fff',
  color: N,
  minHeight: 40,
}
const primary: CSSProperties = { background: T, color: '#fff', border: 'none', borderRadius: 8, minHeight: 40, padding: '0 14px', fontWeight: 700, cursor: 'pointer' }
const ghost: CSSProperties = { background: '#fff', color: N, border: '1px solid #e8ecf0', borderRadius: 8, minHeight: 40, padding: '0 14px', fontWeight: 600, cursor: 'pointer' }
