'use client'

import { Suspense, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import ProjectsHeader from '@/components/ProjectsHeader'
import { getAuthHeaders } from '@/lib/auth'
import {
  COMPANY_CONTRACT_LABELS,
  COMPANY_CONTRACT_STATUSES,
  COMPANY_SIDE_LABELS,
  COMPANY_SIDES,
  FOLLOW_UP_LABELS,
  FOLLOW_UP_STATUSES,
  LUNCH_AND_LEARN_LABELS,
  LUNCH_AND_LEARN_STATUSES,
  MIGRATION_HINT,
  PIPELINE_BUCKET_LABELS,
  PIPELINE_BUCKETS,
  PRESENTATION_LABELS,
  PRESENTATION_STATUSES,
  PROJECT_STAGE_LABELS,
  PROJECT_STAGES,
  QUOTE_STATUS_LABELS,
  QUOTE_STATUSES,
  RELEVANCE_LABELS,
  RELEVANCE_LEVELS,
  followUpFilterMatch,
  type CompanySide,
  type FollowUpStatus,
  type ProjectCompanyRecord,
  type ProjectContactRecord,
  type ProjectRecord,
  type RelevanceLevel,
} from '@/lib/projects'
import { externalHref, telHref } from '@/lib/sales'
import {
  CREW_TRAVEL,
  CREW_TRAVEL_LABELS,
  SIGNAL_LABELS,
  SIGNAL_TYPES,
  STRIKE_ZONE_LABELS,
  STRIKE_ZONES,
  type SignalType,
} from '@/lib/ranking'

const N = '#0B2540'
const T = '#00BFA6'

const field: CSSProperties = {
  border: '1px solid #e8ecf0',
  borderRadius: 8,
  padding: '7px 8px',
  fontSize: 12,
  background: '#fff',
  color: N,
  width: '100%',
}

interface PersonLink extends ProjectContactRecord {
  contact: {
    id: string
    name: string
    role: string | null
    phone: string | null
    email: string | null
    linkedin_url: string | null
    company: string | null
  } | null
}

interface CompanyGroup extends ProjectCompanyRecord {
  people: PersonLink[]
}

interface SignalRow {
  id: string
  signal_type: SignalType
  reason: string | null
  occurred_at: string
}

interface DraftRow {
  id: string
  subject: string
  body: string
  status: string
  suggested_send_date: string | null
  next_follow_up_date: string | null
  contacts?: { name?: string | null } | { name?: string | null }[] | null
}

interface DetailPayload {
  project: ProjectRecord
  companies: CompanyGroup[]
  contracts: { id: string; reference: string; client_name: string; stage: number }[]
  signals?: SignalRow[]
  drafts?: DraftRow[]
}

function fmtDay(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })
}

export default function ProjectDetailPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24, color: '#94a3b8' }}>Loading project…</div>}>
      <ProjectDetailInner />
    </Suspense>
  )
}

function ProjectDetailInner() {
  const params = useParams<{ id: string }>()
  const search = useSearchParams()
  const [data, setData] = useState<DetailPayload | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [side, setSide] = useState<'all' | CompanySide>('all')
  const [follow, setFollow] = useState('all')
  const [bucket, setBucket] = useState(search.get('bucket') || '')
  const [quickOpen, setQuickOpen] = useState(false)
  const [referFor, setReferFor] = useState<PersonLink | null>(null)
  const [saving, setSaving] = useState(false)
  const [signalType, setSignalType] = useState<SignalType>('quote_requested')
  const [signalReason, setSignalReason] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const headers = await getAuthHeaders()
      const res = await fetch(`/api/projects/${params.id}`, { headers, cache: 'no-store' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(body.error || MIGRATION_HINT)
        setData(null)
        return
      }
      setData(body)
    } catch {
      setError('Network error')
    } finally {
      setLoading(false)
    }
  }, [params.id])

  useEffect(() => { load() }, [load])

  const patchProject = async (patch: Record<string, unknown>) => {
    const headers = await getAuthHeaders()
    const scoreKeys = ['tier', 'fit_score', 'urgency_score', 'pain_score', 'likelihood_score']
    const recordManual = scoreKeys.some((key) => Object.prototype.hasOwnProperty.call(patch, key))
    await fetch(`/api/projects/${params.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(recordManual ? { ...patch, record_manual: true } : patch),
    })
    await load()
  }

  const addSignal = async () => {
    const headers = await getAuthHeaders()
    await fetch(`/api/projects/${params.id}/signals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ signal_type: signalType, reason: signalReason || undefined }),
    })
    setSignalReason('')
    await load()
  }

  const useSignalRanking = async () => {
    const headers = await getAuthHeaders()
    await fetch(`/api/projects/${params.id}/signals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ clear_manual_override: true }),
    })
    await load()
  }

  const patchCompany = async (id: string, patch: Record<string, unknown>) => {
    const headers = await getAuthHeaders()
    await fetch(`/api/project-companies/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(patch),
    })
    await load()
  }

  const patchPerson = async (id: string, patch: Record<string, unknown>) => {
    const headers = await getAuthHeaders()
    await fetch(`/api/project-contacts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(patch),
    })
    await load()
  }

  const companies = useMemo(() => {
    if (!data) return []
    return data.companies
      .filter((company) => side === 'all' || company.side === side)
      .map((company) => ({
        ...company,
        people: company.people.filter((person) => {
          if (bucket && person.pipeline_bucket !== bucket) return false
          return followUpFilterMatch(person.follow_up_status, person.relevance, follow)
        }),
      }))
      .filter((company) => company.people.length > 0 || side !== 'all' || follow === 'all')
  }, [data, side, follow, bucket])

  const project = data?.project

  return (
    <div style={{ minHeight: '100vh', background: '#f8f9fb', color: N, fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <ProjectsHeader title="Project detail" current="projects" />
      <main style={{ maxWidth: 1180, margin: '0 auto', padding: '20px 16px 56px' }}>
        <a href="/dashboard/projects" style={{ fontSize: 13, color: T, textDecoration: 'none' }}>← Projects Hub</a>
        {loading && <div style={{ marginTop: 16, color: '#94a3b8' }}>Loading project…</div>}
        {error && <div style={{ marginTop: 16, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', borderRadius: 10, padding: 12 }}>{error}</div>}

        {project && (
          <>
            <section style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 18, marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: T }}>{project.external_id}</div>
                  <h1 style={{ fontSize: 24, marginTop: 4 }}>{project.name}</h1>
                  <div style={{ fontSize: 13, color: '#64748b', marginTop: 6 }}>
                    {[project.province, project.city_region, project.sector, project.est_value].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <button type="button" className="ers-btn-primary" onClick={() => setQuickOpen(true)}>Quick-Add Person</button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginTop: 16 }}>
                <Meta label="Stage">
                  <select value={project.stage} onChange={(e) => patchProject({ stage: e.target.value })} style={field}>
                    {PROJECT_STAGES.map((item) => <option key={item} value={item}>{PROJECT_STAGE_LABELS[item]}</option>)}
                  </select>
                </Meta>
                <Meta label="Housing need">{project.housing_need || '—'}</Meta>
                <Meta label="Start & completion">{project.start_completion_window || '—'}</Meta>
                <Meta label="Verified source">
                  {project.source_url ? <a href={externalHref(project.source_url)} target="_blank" rel="noreferrer" style={{ color: T }}>Open source</a> : '—'}
                </Meta>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(70px, 1fr))', gap: 8, marginTop: 16 }}>
                {([
                  ['tier', 'Tier'],
                  ['fit_score', 'Fit'],
                  ['urgency_score', 'Urgency'],
                  ['pain_score', 'Pain'],
                  ['likelihood_score', 'Likelihood'],
                ] as const).map(([key, label]) => (
                  <label key={key} style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>
                    {label}
                    <select value={project[key]} onChange={(e) => patchProject({ [key]: Number(e.target.value) })} style={{ ...field, marginTop: 4 }}>
                      {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <div style={{ marginTop: 8, fontSize: 13 }}>Total score <strong>{project.total_score}/20</strong></div>
              {project.ranking_reason && (
                <div style={{ marginTop: 10, background: '#f8f9fb', borderRadius: 8, padding: '10px 12px', fontSize: 13 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#94a3b8', marginBottom: 4 }}>Latest ranking reason</div>
                  {project.ranking_reason}
                </div>
              )}
              {project.manual_override && (
                <div style={{ marginTop: 10, fontSize: 13, color: '#64748b' }}>
                  Manual override is on
                  {project.signal_tier ? ` · signal ranking is Tier ${project.signal_tier}` : ''}.
                  <button type="button" onClick={useSignalRanking} style={{ ...miniBtn, marginLeft: 8 }}>Use signal ranking</button>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginTop: 16 }}>
                <Meta label="Strike zone">
                  {project.strike_zone ? STRIKE_ZONE_LABELS[project.strike_zone] : '—'}
                </Meta>
                <Meta label="Outreach start">
                  <input type="date" value={project.outreach_start_date || ''} onChange={(e) => patchProject({ outreach_start_date: e.target.value || null })} style={field} />
                </Meta>
                <Meta label="Crew arrival">
                  <input type="date" value={project.crew_arrival_date || ''} onChange={(e) => patchProject({ crew_arrival_date: e.target.value || null })} style={field} />
                </Meta>
                <Meta label="Crew travel">
                  <select value={project.crew_travel || project.crew_travel_inferred || 'unknown'} onChange={(e) => patchProject({ crew_travel: e.target.value })} style={field}>
                    {CREW_TRAVEL.map((item) => <option key={item} value={item}>{CREW_TRAVEL_LABELS[item]}</option>)}
                  </select>
                </Meta>
                <Meta label="Zone override">
                  <select value={project.strike_zone_override || ''} onChange={(e) => patchProject({ strike_zone_override: e.target.value || null })} style={field}>
                    <option value="">From stage</option>
                    {STRIKE_ZONES.map((item) => <option key={item} value={item}>{STRIKE_ZONE_LABELS[item]}</option>)}
                  </select>
                </Meta>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(160px, 220px) 1fr auto', gap: 8, marginTop: 16, alignItems: 'end' }}>
                <label style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>
                  Add signal
                  <select value={signalType} onChange={(e) => setSignalType(e.target.value as SignalType)} style={{ ...field, marginTop: 4 }}>
                    {SIGNAL_TYPES.map((item) => <option key={item} value={item}>{SIGNAL_LABELS[item]}</option>)}
                  </select>
                </label>
                <label style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>
                  Reason
                  <input value={signalReason} onChange={(e) => setSignalReason(e.target.value)} placeholder="Matthys van Emmenis at A&H Steel asked for a UHNBC quote." style={{ ...field, marginTop: 4 }} />
                </label>
                <button type="button" className="ers-btn-primary" onClick={addSignal}>Save signal</button>
              </div>
              {(data?.signals || []).length > 0 && (
                <div style={{ marginTop: 12, display: 'grid', gap: 6 }}>
                  {(data?.signals || []).slice(0, 6).map((signal) => (
                    <div key={signal.id} style={{ fontSize: 12, color: '#64748b' }}>
                      {SIGNAL_LABELS[signal.signal_type] || signal.signal_type} · {signal.reason || 'No reason'}
                    </div>
                  ))}
                </div>
              )}
              {(data?.drafts || []).length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#94a3b8', marginBottom: 6 }}>Follow-up drafts</div>
                  {(data?.drafts || []).map((draft) => (
                    <div key={draft.id} style={{ background: '#f8f9fb', borderRadius: 8, padding: 10, marginBottom: 8, fontSize: 13 }}>
                      <strong>{draft.subject}</strong>
                      <div style={{ color: '#64748b', marginTop: 4 }}>Send {draft.suggested_send_date || '—'} · Next {draft.next_follow_up_date || '—'} · {draft.status}</div>
                    </div>
                  ))}
                </div>
              )}

              <label style={{ display: 'block', marginTop: 14, fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>
                Latest updates / notes
                <textarea
                  defaultValue={project.latest_update || project.notes || ''}
                  onBlur={(e) => patchProject({ latest_update: e.target.value, notes: e.target.value })}
                  style={{ ...field, minHeight: 80, marginTop: 6, resize: 'vertical' }}
                />
              </label>
            </section>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '16px 0 8px' }}>
              {(['all', ...COMPANY_SIDES] as const).map((item) => (
                <FilterChip key={item} active={side === item} onClick={() => setSide(item)}>
                  {item === 'all' ? 'All' : COMPANY_SIDE_LABELS[item]}
                </FilterChip>
              ))}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
              {[
                ['all', 'All'],
                ['needs_follow_up', 'Needs Follow-Up'],
                ['never_spoken_to', 'Never Spoken To'],
                ['highly_relevant', 'Highly Relevant'],
                ['warm_active', 'Warm / Active'],
              ].map(([key, label]) => (
                <FilterChip key={key} active={follow === key} onClick={() => setFollow(key)}>{label}</FilterChip>
              ))}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
              <FilterChip active={!bucket} onClick={() => setBucket('')}>All buckets</FilterChip>
              {PIPELINE_BUCKETS.map((key) => (
                <FilterChip key={key} active={bucket === key} onClick={() => setBucket(key)}>
                  {PIPELINE_BUCKET_LABELS[key]}
                </FilterChip>
              ))}
            </div>

            {companies.map((company) => (
              <section key={company.id} style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 12, padding: 16, marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                      {COMPANY_SIDE_LABELS[company.side]}
                    </div>
                    <div style={{ fontSize: 18, fontWeight: 700 }}>{company.name}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuickOpen(true)}
                    style={{ background: 'transparent', border: `1px solid ${T}`, color: T, borderRadius: 8, padding: '8px 12px', cursor: 'pointer', fontWeight: 600 }}
                  >
                    Add person
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginTop: 12 }}>
                  <Milestone
                    label="Lunch & Learn"
                    value={company.lunch_and_learn_status}
                    options={LUNCH_AND_LEARN_STATUSES}
                    labels={LUNCH_AND_LEARN_LABELS}
                    onChange={(value) => patchCompany(company.id, { lunch_and_learn_status: value })}
                  />
                  <Milestone
                    label="Presentation"
                    value={company.presentation_status}
                    options={PRESENTATION_STATUSES}
                    labels={PRESENTATION_LABELS}
                    onChange={(value) => patchCompany(company.id, { presentation_status: value })}
                  />
                  <Milestone
                    label="Quote"
                    value={company.quote_status}
                    options={QUOTE_STATUSES}
                    labels={QUOTE_STATUS_LABELS}
                    onChange={(value) => patchCompany(company.id, { quote_status: value })}
                  />
                  <Milestone
                    label="Contract"
                    value={company.contract_status}
                    options={COMPANY_CONTRACT_STATUSES}
                    labels={COMPANY_CONTRACT_LABELS}
                    onChange={(value) => patchCompany(company.id, { contract_status: value })}
                  />
                </div>
                {(company.quote_status !== 'none' || company.contract_status === 'active') && (
                  <div style={{ marginTop: 8, fontSize: 12 }}>
                    <a href="/" style={{ color: T }}>Open Quotes & Contracts pipeline →</a>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10, marginTop: 14 }}>
                  {company.people.length === 0 && (
                    <div style={{ fontSize: 13, color: '#94a3b8' }}>No people match these filters.</div>
                  )}
                  {company.people.map((person) => (
                    <PersonCard
                      key={person.id}
                      person={person}
                      onPatch={(patch) => patchPerson(person.id, patch)}
                      onRefer={() => setReferFor(person)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </>
        )}
      </main>

      {quickOpen && project && (
        <QuickAddModal
          projectId={project.id}
          companies={data?.companies || []}
          saving={saving}
          onClose={() => setQuickOpen(false)}
          onSave={async (payload) => {
            setSaving(true)
            const headers = await getAuthHeaders()
            await fetch(`/api/projects/${project.id}/contacts`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...headers },
              body: JSON.stringify(payload),
            })
            setSaving(false)
            setQuickOpen(false)
            await load()
          }}
        />
      )}

      {referFor && (
        <ReferModal
          person={referFor}
          saving={saving}
          onClose={() => setReferFor(null)}
          onSave={async (payload) => {
            setSaving(true)
            const headers = await getAuthHeaders()
            await fetch(`/api/project-contacts/${referFor.id}/refer`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...headers },
              body: JSON.stringify(payload),
            })
            setSaving(false)
            setReferFor(null)
            await load()
          }}
        />
      )}
    </div>
  )
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#94a3b8', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 13 }}>{children}</div>
    </div>
  )
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        border: `1px solid ${active ? T : '#e8ecf0'}`,
        background: active ? 'rgba(0,191,166,0.12)' : '#fff',
        color: active ? N : '#64748b',
        borderRadius: 999,
        padding: '7px 12px',
        fontSize: 12,
        fontWeight: 600,
        cursor: 'pointer',
      }}
    >
      {children}
    </button>
  )
}

function Milestone({
  label,
  value,
  options,
  labels,
  onChange,
}: {
  label: string
  value: string
  options: readonly string[]
  labels: Record<string, string>
  onChange: (value: string) => void
}) {
  return (
    <label style={{ background: '#f8f9fb', borderRadius: 10, padding: 10, fontSize: 11, fontWeight: 700, color: '#64748b' }}>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)} style={{ ...field, marginTop: 6 }}>
        {options.map((item) => <option key={item} value={item}>{labels[item]}</option>)}
      </select>
    </label>
  )
}

function PersonCard({
  person,
  onPatch,
  onRefer,
}: {
  person: PersonLink
  onPatch: (patch: Record<string, unknown>) => void
  onRefer: () => void
}) {
  const contact = person.contact
  return (
    <article style={{ border: '1px solid #e8ecf0', borderRadius: 12, padding: 14, background: '#fff' }}>
      <div style={{ fontSize: 16, fontWeight: 700 }}>{contact?.name || 'Unknown'}</div>
      <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{contact?.role || 'Role not set'}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8, fontSize: 12 }}>
        {contact?.phone && <a href={telHref(contact.phone)} style={{ color: T }}>{contact.phone}</a>}
        {contact?.email && <a href={`mailto:${contact.email}`} style={{ color: T }}>{contact.email}</a>}
        {contact?.linkedin_url && <a href={externalHref(contact.linkedin_url)} target="_blank" rel="noreferrer" style={{ color: T }}>LinkedIn</a>}
        {contact?.id && <a href={`/dashboard/call/${contact.id}`} style={{ color: T }}>Call screen</a>}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
        <label style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>
          Relevance
          <select value={person.relevance} onChange={(e) => onPatch({ relevance: e.target.value as RelevanceLevel })} style={{ ...field, marginTop: 4 }}>
            {RELEVANCE_LEVELS.map((item) => <option key={item} value={item}>{RELEVANCE_LABELS[item]}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>
          Follow-up
          <select value={person.follow_up_status} onChange={(e) => onPatch({ follow_up_status: e.target.value as FollowUpStatus })} style={{ ...field, marginTop: 4 }}>
            {FOLLOW_UP_STATUSES.map((item) => <option key={item} value={item}>{FOLLOW_UP_LABELS[item]}</option>)}
          </select>
        </label>
      </div>
      <label style={{ display: 'block', marginTop: 8, fontSize: 11, fontWeight: 700, color: '#94a3b8' }}>
        Pipeline bucket
        <select value={person.pipeline_bucket} onChange={(e) => onPatch({ pipeline_bucket: e.target.value })} style={{ ...field, marginTop: 4 }}>
          {PIPELINE_BUCKETS.map((item) => <option key={item} value={item}>{PIPELINE_BUCKET_LABELS[item]}</option>)}
        </select>
      </label>

      <div style={{ display: 'grid', gap: 6, marginTop: 10, fontSize: 12 }}>
        <label style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span>Called ({person.called_count}) · {fmtDay(person.last_called_at)}</span>
          <button type="button" onClick={() => onPatch({ called_count: person.called_count + 1, last_called_at: new Date().toISOString() })} style={miniBtn}>+ Call</button>
        </label>
        <label><input type="checkbox" checked={person.emailed} onChange={(e) => onPatch({ emailed: e.target.checked, last_emailed_at: e.target.checked ? new Date().toISOString() : null })} /> Emailed {person.emailed ? `· ${fmtDay(person.last_emailed_at)}` : ''}</label>
        <label><input type="checkbox" checked={person.linkedin_connected} onChange={(e) => onPatch({ linkedin_connected: e.target.checked })} /> LinkedIn Connected</label>
        <label><input type="checkbox" checked={person.coffee_1on1} onChange={(e) => onPatch({ coffee_1on1: e.target.checked })} /> Coffee / 1:1</label>
        <label><input type="checkbox" checked={person.lunch_and_learn_asked} onChange={(e) => onPatch({ lunch_and_learn_asked: e.target.checked })} /> Lunch & Learn Asked</label>
      </div>

      <textarea
        defaultValue={person.warm_path_note || ''}
        placeholder="Warm path / relationship context"
        onBlur={(e) => onPatch({ warm_path_note: e.target.value })}
        style={{ ...field, minHeight: 58, marginTop: 10, resize: 'vertical' }}
      />
      <button type="button" onClick={onRefer} style={{ ...miniBtn, marginTop: 10, width: '100%' }}>
        Referred / Wrong Contact
      </button>
    </article>
  )
}

const miniBtn: CSSProperties = {
  border: '1px solid #e8ecf0',
  background: '#f8f9fb',
  borderRadius: 8,
  padding: '6px 8px',
  fontSize: 11,
  fontWeight: 600,
  cursor: 'pointer',
}

function QuickAddModal({
  companies,
  saving,
  onClose,
  onSave,
}: {
  projectId: string
  companies: CompanyGroup[]
  saving: boolean
  onClose: () => void
  onSave: (payload: Record<string, unknown>) => Promise<void>
}) {
  const [side, setSide] = useState<CompanySide>('gc')
  const [companyId, setCompanyId] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const sideCompanies = companies.filter((row) => row.side === side)

  return (
    <Modal title="Quick-Add Person" onClose={onClose}>
      <label style={labelStyle}>Side
        <select value={side} onChange={(e) => { setSide(e.target.value as CompanySide); setCompanyId('') }} style={field}>
          {COMPANY_SIDES.map((item) => <option key={item} value={item}>{COMPANY_SIDE_LABELS[item]}</option>)}
        </select>
      </label>
      <label style={labelStyle}>Existing company
        <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} style={field}>
          <option value="">New company…</option>
          {sideCompanies.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>
      {!companyId && (
        <label style={labelStyle}>New company name
          <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} style={field} />
        </label>
      )}
      <label style={labelStyle}>Name<input value={name} onChange={(e) => setName(e.target.value)} style={field} /></label>
      <label style={labelStyle}>Role<input value={role} onChange={(e) => setRole(e.target.value)} style={field} placeholder="PM, Estimator, Project Director, Ops, HR" /></label>
      <label style={labelStyle}>Phone<input value={phone} onChange={(e) => setPhone(e.target.value)} style={field} /></label>
      <label style={labelStyle}>Email<input value={email} onChange={(e) => setEmail(e.target.value)} style={field} /></label>
      <button
        type="button"
        className="ers-btn-primary"
        disabled={saving || !name || (!companyId && !companyName)}
        onClick={() => onSave({
          name, role, phone, email, side,
          project_company_id: companyId || undefined,
          company: companyId ? undefined : companyName,
        })}
      >
        {saving ? 'Saving…' : 'Add to project'}
      </button>
    </Modal>
  )
}

function ReferModal({
  person,
  saving,
  onClose,
  onSave,
}: {
  person: PersonLink
  saving: boolean
  onClose: () => void
  onSave: (payload: Record<string, unknown>) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [note, setNote] = useState('')
  return (
    <Modal title={`Referral from ${person.contact?.name || 'this contact'}`} onClose={onClose}>
      <div style={{ fontSize: 13, color: '#64748b', marginBottom: 10 }}>
        The current card is marked Referred. The new person lands in Internal Referrals / Better Leads.
      </div>
      <label style={labelStyle}>Referred person<input value={name} onChange={(e) => setName(e.target.value)} style={field} /></label>
      <label style={labelStyle}>Role<input value={role} onChange={(e) => setRole(e.target.value)} style={field} /></label>
      <label style={labelStyle}>Phone<input value={phone} onChange={(e) => setPhone(e.target.value)} style={field} /></label>
      <label style={labelStyle}>Email<input value={email} onChange={(e) => setEmail(e.target.value)} style={field} /></label>
      <label style={labelStyle}>Referral discount note<input value={note} onChange={(e) => setNote(e.target.value)} style={field} /></label>
      <button type="button" className="ers-btn-primary" disabled={saving || !name} onClick={() => onSave({ name, role, phone, email, referral_discount_note: note })}>
        {saving ? 'Saving…' : 'Create referred card'}
      </button>
    </Modal>
  )
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(11,37,64,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 50 }}>
      <div style={{ background: '#fff', borderRadius: 12, padding: 18, width: '100%', maxWidth: 420, display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontWeight: 700 }}>{title}</div>
          <button type="button" onClick={onClose} style={miniBtn}>Close</button>
        </div>
        {children}
      </div>
    </div>
  )
}

const labelStyle: CSSProperties = { display: 'grid', gap: 4, fontSize: 12, fontWeight: 600, color: '#64748b' }
