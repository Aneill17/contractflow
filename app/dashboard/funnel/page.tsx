'use client'

import { useCallback, useEffect, useState } from 'react'
import ProjectsHeader from '@/components/ProjectsHeader'
import { getAuthHeaders } from '@/lib/auth'

const N = '#0B2540'
const T = '#00BFA6'

interface Step {
  key: string
  label: string
  count: number
  conversion_from_previous: number | null
}

export default function FunnelPage() {
  const [range, setRange] = useState<'week' | 'month' | 'all'>('month')
  const [steps, setSteps] = useState<Step[]>([])
  const [empty, setEmpty] = useState(true)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const headers = await getAuthHeaders()
      const res = await fetch(`/api/funnel?range=${range}`, { headers, cache: 'no-store' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(body.error || 'Could not load funnel')
        setSteps([])
        return
      }
      setSteps(body.steps || [])
      setEmpty(!!body.empty)
    } catch {
      setError('Network error')
    } finally {
      setLoading(false)
    }
  }, [range])

  useEffect(() => { load() }, [load])

  const max = Math.max(1, ...steps.map((step) => step.count))

  return (
    <div style={{ minHeight: '100vh', background: '#f8f9fb', color: N, fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <ProjectsHeader title="Outbound funnel" current="funnel" />
      <main style={{ maxWidth: 880, margin: '0 auto', padding: '20px 16px 56px' }}>
        <div style={{ fontSize: 26, fontWeight: 700 }}>Outbound Funnel</div>
        <div style={{ fontSize: 13, color: '#64748b', marginTop: 4, marginBottom: 16 }}>
          Upstream activity feeding Quotes and Active Contracts. Counts come from live call, email, meeting, quote, and contract records.
        </div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          {([
            ['week', 'This Week'],
            ['month', 'This Month'],
            ['all', 'All Time'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setRange(key)}
              style={{
                border: `1px solid ${range === key ? T : '#e8ecf0'}`,
                background: range === key ? 'rgba(0,191,166,0.12)' : '#fff',
                borderRadius: 999,
                padding: '8px 12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {error && <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', borderRadius: 10, padding: 12, marginBottom: 16 }}>{error}</div>}
        {loading && <div style={{ color: '#94a3b8' }}>Loading funnel…</div>}
        {!loading && empty && !error && (
          <div style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 24, marginBottom: 16 }}>
            No outbound activity in this range yet. Calls, emails, meetings, quotes, and signed contracts will fill this funnel as they are logged.
          </div>
        )}

        <div style={{ display: 'grid', gap: 10 }}>
          {steps.map((step, index) => (
            <div key={step.key} style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#94a3b8' }}>
                    Step {index + 1}
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>{step.label}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 28, fontWeight: 700, color: T }}>{step.count}</div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    {step.conversion_from_previous == null ? 'Start' : `${step.conversion_from_previous}% from previous`}
                  </div>
                </div>
              </div>
              <div style={{ height: 8, background: '#f1f5f9', borderRadius: 99, marginTop: 12 }}>
                <div style={{ width: `${Math.round((step.count / max) * 100)}%`, height: '100%', background: T, borderRadius: 99 }} />
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  )
}
