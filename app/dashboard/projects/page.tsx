'use client'

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import ProjectsHeader from '@/components/ProjectsHeader'
import { getAuthHeaders } from '@/lib/auth'
import {
  HOUSING_NEEDS,
  MIGRATION_HINT,
  PIPELINE_BUCKET_LABELS,
  PIPELINE_BUCKETS,
  PROJECT_STAGE_LABELS,
  PROJECT_STAGES,
  type ProjectRecord,
} from '@/lib/projects'
import { STRIKE_ZONE_LABELS, STRIKE_ZONES, type StrikeZone } from '@/lib/ranking'

const N = '#0B2540'
const T = '#00BFA6'

const selectStyle: CSSProperties = {
  border: '1px solid #e8ecf0',
  borderRadius: 8,
  padding: '8px 10px',
  fontSize: 13,
  background: '#fff',
  color: N,
  minHeight: 40,
}

export default function ProjectsHubPage() {
  const [projects, setProjects] = useState<ProjectRecord[]>([])
  const [sectors, setSectors] = useState<string[]>([])
  const [buckets, setBuckets] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [seeding, setSeeding] = useState(false)
  const [province, setProvince] = useState('')
  const [sector, setSector] = useState('')
  const [stage, setStage] = useState('')
  const [housing, setHousing] = useState('')
  const [tier, setTier] = useState('')
  const [sort, setSort] = useState<'tier' | 'score'>('tier')
  const [q, setQ] = useState('')
  const [bucket, setBucket] = useState('')
  const [zone, setZone] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const headers = await getAuthHeaders()
      const params = new URLSearchParams()
      if (province) params.set('province', province)
      if (sector) params.set('sector', sector)
      if (stage) params.set('stage', stage)
      if (housing) params.set('housing_need', housing)
      if (tier) params.set('tier', tier)
      if (q) params.set('q', q)
      if (zone) params.set('strike_zone', zone)
      params.set('sort', sort)
      const res = await fetch(`/api/projects?${params}`, { headers, cache: 'no-store' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(body.error || MIGRATION_HINT)
        setProjects([])
        return
      }
      setProjects(Array.isArray(body.projects) ? body.projects : [])
      setSectors(Array.isArray(body.sectors) ? body.sectors : [])
      setBuckets(body.buckets || {})
    } catch {
      setError('Network error')
    } finally {
      setLoading(false)
    }
  }, [province, sector, stage, housing, tier, q, sort, zone])

  useEffect(() => { load() }, [load])

  const seed = async () => {
    setSeeding(true)
    setNotice('')
    try {
      const headers = await getAuthHeaders()
      const res = await fetch('/api/projects/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ seed: true }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(body.error || 'Could not load verified projects')
        return
      }
      setNotice(`Loaded ${body.totals?.projects || 80} projects. Linked ${body.contacts_linked || 0} priority contacts. Existing call targets were kept.`)
      await load()
    } catch {
      setError('Network error while seeding')
    } finally {
      setSeeding(false)
    }
  }

  const saveScore = async (id: string, patch: Record<string, number>) => {
    const headers = await getAuthHeaders()
    const res = await fetch(`/api/projects/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ ...patch, record_manual: true }),
    })
    if (res.ok) await load()
  }

  const visible = useMemo(() => projects, [projects])

  return (
    <div style={{ minHeight: '100vh', background: '#f8f9fb', color: N, fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <ProjectsHeader title="Projects · outbound CRM" current="projects" />
      <main style={{ maxWidth: 1180, margin: '0 auto', padding: '20px 16px 56px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
          <div>
            <div style={{ fontSize: 26, fontWeight: 700 }}>Projects Hub</div>
            <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>
              Rank BC and Alberta jobs, then work Owner / GC / Sub-trade people into Quotes and Contracts.
            </div>
          </div>
          <button
            type="button"
            onClick={seed}
            disabled={seeding}
            className="ers-btn-primary"
            style={{ minHeight: 42 }}
          >
            {seeding ? 'Loading verified projects…' : 'Load 80 verified projects'}
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 16 }}>
          {PIPELINE_BUCKETS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setBucket(bucket === key ? '' : key)}
              style={{
                textAlign: 'left',
                background: bucket === key ? 'rgba(0,191,166,0.1)' : '#fff',
                border: `1px solid ${bucket === key ? T : '#e8ecf0'}`,
                borderRadius: 12,
                padding: 14,
                cursor: 'pointer',
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#94a3b8' }}>
                {PIPELINE_BUCKET_LABELS[key]}
              </div>
              <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{buckets[key] || 0}</div>
            </button>
          ))}
        </div>
        {bucket && (
          <div style={{ fontSize: 12, color: '#64748b', marginBottom: 12 }}>
            Bucket filter is applied on each project’s people. Open a project to work {PIPELINE_BUCKET_LABELS[bucket as keyof typeof PIPELINE_BUCKET_LABELS]}.
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects" style={{ ...selectStyle, minWidth: 200, flex: 1 }} />
          <select value={province} onChange={(e) => setProvince(e.target.value)} style={selectStyle}>
            <option value="">All provinces</option>
            <option value="BC">BC</option>
            <option value="AB">AB</option>
          </select>
          <select value={sector} onChange={(e) => setSector(e.target.value)} style={selectStyle}>
            <option value="">All sectors</option>
            {sectors.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={stage} onChange={(e) => setStage(e.target.value)} style={selectStyle}>
            <option value="">All stages</option>
            {PROJECT_STAGES.map((item) => <option key={item} value={item}>{PROJECT_STAGE_LABELS[item]}</option>)}
          </select>
          <select value={housing} onChange={(e) => setHousing(e.target.value)} style={selectStyle}>
            <option value="">Housing fit</option>
            {HOUSING_NEEDS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={tier} onChange={(e) => setTier(e.target.value)} style={selectStyle}>
            <option value="">All tiers</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>Tier {n}</option>)}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as 'tier' | 'score')} style={selectStyle}>
            <option value="tier">Sort by Tier</option>
            <option value="score">Sort by Total Score</option>
          </select>
          <select value={zone} onChange={(e) => setZone(e.target.value)} style={selectStyle}>
            <option value="">All zones</option>
            {STRIKE_ZONES.map((item) => <option key={item} value={item}>{STRIKE_ZONE_LABELS[item]}</option>)}
          </select>
        </div>

        {error && (
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', borderRadius: 10, padding: 12, marginBottom: 16, fontSize: 13 }}>
            {error}
          </div>
        )}
        {notice && (
          <div style={{ background: '#f0fdf9', border: '1px solid #99f6e4', color: '#0f766e', borderRadius: 10, padding: 12, marginBottom: 16, fontSize: 13 }}>
            {notice}
          </div>
        )}

        {loading && <div style={{ color: '#94a3b8', fontSize: 13 }}>Loading projects…</div>}
        {!loading && visible.length === 0 && !error && (
          <div style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 28, textAlign: 'center' }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>No projects yet</div>
            <div style={{ fontSize: 13, color: '#64748b', marginBottom: 16 }}>
              Load the 80 verified BC and Alberta regional projects, plus the 55 priority contacts.
            </div>
            <button type="button" onClick={seed} className="ers-btn-primary">Load verified projects</button>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
          {visible.map((project) => (
            <article key={project.id} style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 16, boxShadow: '0 1px 4px rgba(11,37,64,0.05)' }}>
              <a href={`/dashboard/projects/${project.id}${bucket ? `?bucket=${bucket}` : ''}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: T, letterSpacing: '0.08em' }}>{project.external_id || 'PROJECT'}</div>
                  <div style={{ fontSize: 11, color: '#64748b' }}>{project.province} · {project.housing_need || '—'}</div>
                </div>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 6, lineHeight: 1.3 }}>{project.name}</div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 6 }}>{project.city_region}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                  <span className="ers-badge ers-badge-navy">{PROJECT_STAGE_LABELS[project.stage] || project.stage}</span>
                  {project.strike_zone && (
                    <span className="ers-badge ers-badge-teal">{STRIKE_ZONE_LABELS[project.strike_zone as StrikeZone] || project.strike_zone}</span>
                  )}
                  <span className="ers-badge ers-badge-gray">{project.sector}</span>
                  <span className="ers-badge ers-badge-teal">{project.est_value}</span>
                </div>
                {project.ranking_reason && (
                  <div style={{ fontSize: 12, color: '#334155', marginTop: 8, lineHeight: 1.4 }}>{project.ranking_reason}</div>
                )}
                {(project.outreach_start_date || project.crew_arrival_date) && (
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 6 }}>
                    {project.outreach_start_date ? `Outreach ${project.outreach_start_date}` : ''}
                    {project.outreach_start_date && project.crew_arrival_date ? ' · ' : ''}
                    {project.crew_arrival_date ? `Crews ${project.crew_arrival_date}` : ''}
                  </div>
                )}
              </a>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6, marginTop: 14 }}>
                {([
                  ['tier', 'Tier'],
                  ['fit_score', 'Fit'],
                  ['urgency_score', 'Urg'],
                  ['pain_score', 'Pain'],
                  ['likelihood_score', 'Like'],
                ] as const).map(([key, label]) => (
                  <label key={key} style={{ fontSize: 10, color: '#94a3b8', fontWeight: 700 }}>
                    {label}
                    <select
                      value={project[key]}
                      onChange={(e) => saveScore(project.id, { [key]: Number(e.target.value) })}
                      style={{ ...selectStyle, width: '100%', minHeight: 34, padding: '4px 6px', marginTop: 4 }}
                    >
                      {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <div style={{ marginTop: 10, fontSize: 12, color: '#64748b' }}>
                Total score <strong style={{ color: N }}>{project.total_score}/20</strong>
                {project.manual_override ? ' · Manual override kept' : ''}
              </div>
            </article>
          ))}
        </div>
      </main>
    </div>
  )
}
