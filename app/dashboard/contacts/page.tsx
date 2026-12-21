'use client'

import { useEffect, useState, useCallback, useRef } from 'react'
import { getAuthHeaders } from '@/lib/auth'

// ─── Types ──────────────────────────────────────────────────────────────────

type ContactStatus = 'prospect' | 'quoted' | 'active' | 'inactive'
type ContactSource = 'direct' | 'referral' | 'event' | 'cold'
type ConvType = 'call' | 'text' | 'email' | 'meeting' | 'in_person' | 'voicemail' | 'other' | 'linkedin'
type HowMet = 'cold_outreach' | 'in_person' | 'referral_intro' | 'event' | 'existing_relationship' | 'inbound_inquiry'
type ConvDirection = 'outbound' | 'inbound'

interface Conversation {
  id: string
  contact_id: string
  contract_id: string | null
  type: ConvType
  direction: ConvDirection
  summary: string
  next_action: string | null
  follow_up_date: string | null
  actor: string
  created_at: string
  contacts?: { id: string; name: string; company: string | null; status: ContactStatus }
  contracts?: { id: string; reference: string; client_name: string } | null
}

interface Contact {
  id: string
  name: string
  company: string | null
  role: string | null
  email: string | null
  phone: string | null
  source: ContactSource
  referred_by: string | null
  contract_id: string | null
  quoted: boolean
  status: ContactStatus
  notes: string | null
  linkedin_url?: string | null
  project_name?: string | null
  project_location?: string | null
  province?: 'BC' | 'AB' | null
  project_status?: 'tendering' | 'awarded' | 'preconstruction' | 'underway' | 'pipeline' | null
  project_est_start?: string | null
  priority?: number | null
  call_date?: string | null
  suggested_opener?: string | null
  voicemail_script?: string | null
  outcome?: string | null
  next_step?: string | null
  next_step_date?: string | null
  linkedin_status?: string | null
  source_url?: string | null
  created_at: string
  updated_at: string
  // Relationship context fields (migration 022)
  relationship_start_date?: string | null
  first_meeting_location?: string | null
  first_meeting_event?: string | null
  first_meeting_context?: string | null
  contracts?: { id: string; reference: string; client_name: string; stage: number } | null
  conversations?: Conversation[]
  latest_conversation?: Conversation | null
}

interface ContractRef {
  id: string
  reference: string
  client_name: string
  stage: number
}

// ─── Constants ──────────────────────────────────────────────────────────────

const N = '#0B2540', T = '#00BFA6', A = '#F59E0B'

const STATUS_META: Record<ContactStatus, { label: string; color: string; bg: string }> = {
  prospect:  { label: 'Prospect',  color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' },
  quoted:    { label: 'Quoted',    color: '#3B82F6', bg: 'rgba(59,130,246,0.12)' },
  active:    { label: 'Active',    color: '#00BFA6', bg: 'rgba(0,191,166,0.12)'  },
  inactive:  { label: 'Inactive',  color: '#94a3b8', bg: 'rgba(148,163,184,0.1)' },
}

const CONV_ICONS: Record<ConvType, string> = {
  call:      '📞',
  text:      '💬',
  email:     '📧',
  meeting:   '🤝',
  in_person: '🤝',
  voicemail: '📳',
  linkedin:  '💼',
  other:     '📝',
}

const CONV_TYPE_LABELS: Record<ConvType, string> = {
  call: 'Call', text: 'Text', email: 'Email',
  meeting: 'Meeting', in_person: 'In Person', voicemail: 'Voicemail', linkedin: 'LinkedIn', other: 'Other',
}

const HOW_MET_LABELS: Record<HowMet, string> = {
  cold_outreach: 'Cold Outreach',
  in_person: 'In Person',
  referral_intro: 'Referral Intro',
  event: 'Event',
  existing_relationship: 'Existing Relationship',
  inbound_inquiry: 'Inbound Inquiry',
}

const SOURCE_LABELS: Record<ContactSource, string> = {
  direct: 'Direct', referral: 'Referral', event: 'Event', cold: 'Cold Outreach',
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })
}

function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function isOverdue(date: string | null | undefined): boolean {
  if (!date) return false
  return new Date(date) <= new Date()
}

// ─── Voice-to-text hook ─────────────────────────────────────────────────────

function useVoiceTranscribe(onTranscript: (text: string) => void) {
  const [listening, setListening] = useState(false)
  const recRef = useRef<any>(null)

  const start = useCallback(() => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) { alert('Speech recognition not supported in this browser.'); return }
    const rec = new SR()
    recRef.current = rec
    rec.continuous = true
    rec.interimResults = true
    rec.lang = 'en-CA'
    let final = ''
    rec.onresult = (e: any) => {
      let transcript = ''
      for (let i = 0; i < e.results.length; i++) {
        transcript += e.results[i][0].transcript
      }
      final = transcript
      onTranscript(final)
    }
    rec.onend = () => setListening(false)
    rec.start()
    setListening(true)
  }, [onTranscript])

  const stop = useCallback(() => {
    recRef.current?.stop()
    setListening(false)
  }, [])

  return { listening, start, stop }
}

// ─── Parse transcript for hints ─────────────────────────────────────────────

function parseTranscript(text: string): { type?: ConvType; contactHint?: string; nextAction?: string } {
  const t = text.toLowerCase()
  let type: ConvType | undefined
  if (/\bcalled?\b|\bphone call\b/.test(t)) type = 'call'
  else if (/\btext(ed|ing)?\b|\bsms\b/.test(t)) type = 'text'
  else if (/\bemail(ed|ing)?\b/.test(t)) type = 'email'
  else if (/\bmet with\b|\bmeeting\b|\bsit down\b/.test(t)) type = 'meeting'
  else if (/\bvoicemail\b/.test(t)) type = 'voicemail'
  else if (/\blinkedin\b/.test(t)) type = 'linkedin'

  // Extract "follow up" or "call back" as next action
  const naMatch = text.match(/(?:follow up|call back|send|email|reach out)[^.,]*/i)
  const nextAction = naMatch ? naMatch[0].trim() : undefined

  return { type, nextAction }
}

// ─── Add/Edit Contact Modal ──────────────────────────────────────────────────

interface ContactFormData {
  name: string; company: string; role: string; email: string; phone: string
  source: ContactSource; referred_by: string; contract_id: string
  quoted: boolean; status: ContactStatus; notes: string
  relationship_start_date: string
  first_meeting_location: string
  first_meeting_event: string
  first_meeting_context: string
  linkedin_url: string
  project_name: string
  project_location: string
  province: string
  project_status: string
  project_est_start: string
  priority: string
  call_date: string
  suggested_opener: string
  voicemail_script: string
  outcome: string
  next_step: string
  next_step_date: string
  linkedin_status: string
  source_url: string
}

function ContactModal({
  initial, contracts, onClose, onSave,
}: {
  initial?: Contact | null
  contracts: ContractRef[]
  onClose: () => void
  onSave: (c: Contact) => void
}) {
  const [form, setForm] = useState<ContactFormData>({
    name: initial?.name ?? '',
    company: initial?.company ?? '',
    role: initial?.role ?? '',
    email: initial?.email ?? '',
    phone: initial?.phone ?? '',
    source: initial?.source ?? 'direct',
    referred_by: initial?.referred_by ?? '',
    contract_id: initial?.contract_id ?? '',
    quoted: initial?.quoted ?? false,
    status: initial?.status ?? 'prospect',
    notes: initial?.notes ?? '',
    relationship_start_date: initial?.relationship_start_date ?? '',
    first_meeting_location: initial?.first_meeting_location ?? '',
    first_meeting_event: initial?.first_meeting_event ?? '',
    first_meeting_context: initial?.first_meeting_context ?? '',
    linkedin_url: initial?.linkedin_url ?? '',
    project_name: initial?.project_name ?? '',
    project_location: initial?.project_location ?? '',
    province: initial?.province ?? '',
    project_status: initial?.project_status ?? '',
    project_est_start: initial?.project_est_start ?? '',
    priority: initial?.priority ? String(initial.priority) : '',
    call_date: initial?.call_date ?? '',
    suggested_opener: initial?.suggested_opener ?? '',
    voicemail_script: initial?.voicemail_script ?? '',
    outcome: initial?.outcome ?? '',
    next_step: initial?.next_step ?? '',
    next_step_date: initial?.next_step_date ?? '',
    linkedin_status: initial?.linkedin_status ?? '',
    source_url: initial?.source_url ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const set = (k: keyof ContactFormData, v: any) => setForm(f => ({ ...f, [k]: v }))

  const handleSave = async () => {
    if (!form.name.trim()) { setErr('Name is required'); return }
    setSaving(true)
    setErr('')
    try {
      const headers = await getAuthHeaders()
      const url = initial ? `/api/contacts/${initial.id}` : '/api/contacts'
      const method = initial ? 'PATCH' : 'POST'
      const body: Record<string, unknown> = {
        name: form.name,
        company: form.company || null,
        role: form.role || null,
        email: form.email || null,
        phone: form.phone || null,
        source: form.source,
        referred_by: form.referred_by || null,
        contract_id: form.contract_id || null,
        quoted: form.quoted,
        status: form.status,
        notes: form.notes || null,
        relationship_start_date: form.relationship_start_date || null,
        first_meeting_location: form.first_meeting_location || null,
        first_meeting_event: form.first_meeting_event || null,
        first_meeting_context: form.first_meeting_context || null,
      }
      const salesKeys = [
        'linkedin_url', 'project_name', 'project_location', 'province', 'project_status',
        'project_est_start', 'priority', 'call_date', 'suggested_opener', 'voicemail_script',
        'outcome', 'next_step', 'next_step_date', 'linkedin_status', 'source_url',
      ] as const
      for (const key of salesKeys) {
        const value = form[key]
        const previous = initial?.[key]
        if (value) body[key] = key === 'priority' ? Number(value) : value
        else if (previous) body[key] = null
      }
      const r = await fetch(url, { method, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (!r.ok) { const d = await r.json(); setErr(d.error || 'Save failed'); return }
      const data = await r.json()
      onSave(data)
    } catch { setErr('Network error') }
    finally { setSaving(false) }
  }

  return (
    <div style={overlayStyle}>
      <div style={modalStyle}>
        <div style={modalHeader}>
          <span style={{ fontSize: 15, fontWeight: 700, color: N }}>{initial ? 'Edit Contact' : 'Add Contact'}</span>
          <button style={closeBtnStyle} onClick={onClose}>×</button>
        </div>

        <div style={{ padding: '20px 24px', overflowY: 'auto', maxHeight: 'calc(90vh - 120px)' }}>
          {err && <div style={errStyle}>{err}</div>}

          <div style={grid2}>
            <div>
              <div style={lbl}>Name *</div>
              <input style={inp} value={form.name} onChange={e => set('name', e.target.value)} placeholder="Full name" />
            </div>
            <div>
              <div style={lbl}>Company</div>
              <input style={inp} value={form.company} onChange={e => set('company', e.target.value)} placeholder="Company name" />
            </div>
            <div>
              <div style={lbl}>Role / Title</div>
              <input style={inp} value={form.role} onChange={e => set('role', e.target.value)} placeholder="e.g. Project Manager" />
            </div>
            <div>
              <div style={lbl}>Email</div>
              <input style={inp} type="email" value={form.email} onChange={e => set('email', e.target.value)} placeholder="email@company.com" />
            </div>
            <div>
              <div style={lbl}>Phone</div>
              <input style={inp} value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="604-555-0100" />
            </div>
            <div>
              <div style={lbl}>Source</div>
              <select style={inp} value={form.source} onChange={e => set('source', e.target.value as ContactSource)}>
                {(Object.entries(SOURCE_LABELS) as [ContactSource, string][]).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </div>
            <div>
              <div style={lbl}>Referred By</div>
              <input style={inp} value={form.referred_by} onChange={e => set('referred_by', e.target.value)} placeholder="Who sent them?" />
            </div>
            <div>
              <div style={lbl}>Status</div>
              <select style={inp} value={form.status} onChange={e => set('status', e.target.value as ContactStatus)}>
                {(Object.keys(STATUS_META) as ContactStatus[]).map(s => (
                  <option key={s} value={s}>{STATUS_META[s].label}</option>
                ))}
              </select>
            </div>
            <div>
              <div style={lbl}>Link to Contract</div>
              <select style={inp} value={form.contract_id} onChange={e => set('contract_id', e.target.value)}>
                <option value="">— None —</option>
                {contracts.map(c => (
                  <option key={c.id} value={c.id}>{c.reference} · {c.client_name}</option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 20 }}>
              <input type="checkbox" id="quoted-cb" checked={form.quoted} onChange={e => set('quoted', e.target.checked)} style={{ width: 16, height: 16, accentColor: T }} />
              <label htmlFor="quoted-cb" style={{ ...lbl, marginBottom: 0, cursor: 'pointer' }}>Quoted</label>
            </div>
          </div>

          <div style={{ marginTop: 14 }}>
            <div style={lbl}>Notes</div>
            <textarea style={{ ...inp, minHeight: 72, resize: 'vertical' }} value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Background, context, anything useful..." />
          </div>

          <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid #e8ecf0' }}>
            <div style={{ ...lbl, fontSize: 10, marginBottom: 12, color: T }}>Sales target</div>
            <div style={grid2}>
              <div>
                <div style={lbl}>Project</div>
                <input style={inp} value={form.project_name} onChange={e => set('project_name', e.target.value)} placeholder="Site or project name" />
              </div>
              <div>
                <div style={lbl}>Project location</div>
                <input style={inp} value={form.project_location} onChange={e => set('project_location', e.target.value)} placeholder="Kitimat, BC" />
              </div>
              <div>
                <div style={lbl}>Province</div>
                <select style={inp} value={form.province} onChange={e => set('province', e.target.value)}>
                  <option value="">—</option>
                  <option value="BC">BC</option>
                  <option value="AB">AB</option>
                </select>
              </div>
              <div>
                <div style={lbl}>Project status</div>
                <select style={inp} value={form.project_status} onChange={e => set('project_status', e.target.value)}>
                  <option value="">—</option>
                  <option value="tendering">Tendering</option>
                  <option value="awarded">Awarded</option>
                  <option value="preconstruction">Preconstruction</option>
                  <option value="underway">Underway</option>
                  <option value="pipeline">Pipeline</option>
                </select>
              </div>
              <div>
                <div style={lbl}>Est. start</div>
                <input style={{ ...inp, colorScheme: 'light' }} type="date" value={form.project_est_start} onChange={e => set('project_est_start', e.target.value)} />
              </div>
              <div>
                <div style={lbl}>Call date</div>
                <input style={{ ...inp, colorScheme: 'light' }} type="date" value={form.call_date} onChange={e => set('call_date', e.target.value)} />
              </div>
              <div>
                <div style={lbl}>Priority</div>
                <select style={inp} value={form.priority} onChange={e => set('priority', e.target.value)}>
                  <option value="">—</option>
                  <option value="1">1 — highest</option>
                  <option value="2">2</option>
                  <option value="3">3</option>
                  <option value="4">4</option>
                </select>
              </div>
              <div>
                <div style={lbl}>Outcome</div>
                <select style={inp} value={form.outcome} onChange={e => set('outcome', e.target.value)}>
                  <option value="">—</option>
                  <option value="no_answer">No answer</option>
                  <option value="voicemail">Voicemail</option>
                  <option value="connected">Connected</option>
                  <option value="meeting_booked">Meeting booked</option>
                  <option value="not_interested">Not interested</option>
                  <option value="wrong_contact">Wrong contact</option>
                  <option value="follow_up">Follow up</option>
                  <option value="quote_requested">Quote requested</option>
                </select>
              </div>
              <div>
                <div style={lbl}>LinkedIn status</div>
                <select style={inp} value={form.linkedin_status} onChange={e => set('linkedin_status', e.target.value)}>
                  <option value="">—</option>
                  <option value="not_connected">Not connected</option>
                  <option value="requested">Requested</option>
                  <option value="connected">Connected</option>
                  <option value="messaged">Messaged</option>
                  <option value="replied">Replied</option>
                </select>
              </div>
              <div>
                <div style={lbl}>Next step date</div>
                <input style={{ ...inp, colorScheme: 'light' }} type="date" value={form.next_step_date} onChange={e => set('next_step_date', e.target.value)} />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <div style={lbl}>LinkedIn URL</div>
                <input style={inp} value={form.linkedin_url} onChange={e => set('linkedin_url', e.target.value)} placeholder="https://www.linkedin.com/in/..." />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <div style={lbl}>Source URL</div>
                <input style={inp} value={form.source_url} onChange={e => set('source_url', e.target.value)} placeholder="Where this target was found" />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <div style={lbl}>Next step</div>
                <input style={inp} value={form.next_step} onChange={e => set('next_step', e.target.value)} placeholder="Send the crew-housing one-pager" />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <div style={lbl}>Suggested opener</div>
                <textarea style={{ ...inp, minHeight: 60, resize: 'vertical' }} value={form.suggested_opener} onChange={e => set('suggested_opener', e.target.value)} />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <div style={lbl}>Voicemail script</div>
                <textarea style={{ ...inp, minHeight: 60, resize: 'vertical' }} value={form.voicemail_script} onChange={e => set('voicemail_script', e.target.value)} />
              </div>
            </div>
          </div>

          {/* Relationship fields */}
          <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid #e8ecf0' }}>
            <div style={{ ...lbl, fontSize: 10, marginBottom: 12, color: '#6366f1' }}>Relationship Context</div>
            <div style={grid2}>
              <div>
                <div style={lbl}>Relationship Start Date</div>
                <input style={{ ...inp, colorScheme: 'light' }} type="date" value={form.relationship_start_date} onChange={e => set('relationship_start_date', e.target.value)} />
              </div>
              <div>
                <div style={lbl}>First Meeting Location</div>
                <input style={inp} placeholder="e.g. Vancouver, BC" value={form.first_meeting_location} onChange={e => set('first_meeting_location', e.target.value)} />
              </div>
              <div>
                <div style={lbl}>First Meeting Event</div>
                <input style={inp} placeholder="e.g. Construction Housing Summit 2024" value={form.first_meeting_event} onChange={e => set('first_meeting_event', e.target.value)} />
              </div>
            </div>
            <div style={{ marginTop: 10 }}>
              <div style={lbl}>First Meeting Context</div>
              <textarea style={{ ...inp, minHeight: 60, resize: 'vertical' }} value={form.first_meeting_context} onChange={e => set('first_meeting_context', e.target.value)} placeholder="e.g. Met at the ERS booth — she was looking for Whistler crew housing" />
            </div>
          </div>
        </div>

        <div style={modalFooter}>
          <button style={btnGhost} onClick={onClose}>Cancel</button>
          <button style={btnPrimary} onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : initial ? 'Save Changes' : 'Add Contact'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Log Conversation Modal ──────────────────────────────────────────────────

function ConversationModal({
  contacts, contracts, prefillContactId, prefillContractId,
  onClose, onSave,
}: {
  contacts: Contact[]
  contracts: ContractRef[]
  prefillContactId?: string
  prefillContractId?: string
  onClose: () => void
  onSave: (conv: Conversation) => void
}) {
  const [contactId, setContactId] = useState(prefillContactId ?? '')
  const [contactSearch, setContactSearch] = useState('')
  const [showContactDrop, setShowContactDrop] = useState(false)
  const [contractId, setContractId] = useState(prefillContractId ?? '')
  const [type, setType] = useState<ConvType>('call')
  const [direction, setDirection] = useState<ConvDirection>('outbound')
  const [summary, setSummary] = useState('')
  const [nextAction, setNextAction] = useState('')
  const [followUpDate, setFollowUpDate] = useState('')
  const [actor] = useState('Austin')
  const [howMet, setHowMet] = useState<HowMet | ''>('')
  const [whereMet, setWhereMet] = useState('')
  const [businessCard, setBusinessCard] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  // Set display name when prefilling
  const prefillContact = contacts.find(c => c.id === prefillContactId)
  const [selectedContactName, setSelectedContactName] = useState(
    prefillContact ? `${prefillContact.name}${prefillContact.company ? ` · ${prefillContact.company}` : ''}` : ''
  )

  const filteredContacts = contactSearch
    ? contacts.filter(c =>
        c.name.toLowerCase().includes(contactSearch.toLowerCase()) ||
        (c.company && c.company.toLowerCase().includes(contactSearch.toLowerCase()))
      )
    : contacts.slice(0, 12)

  const handleVoiceTranscript = useCallback((text: string) => {
    setSummary(text)
    const hints = parseTranscript(text)
    if (hints.type) setType(hints.type)
    if (hints.nextAction) setNextAction(hints.nextAction)
  }, [])

  const { listening, start, stop } = useVoiceTranscribe(handleVoiceTranscript)

  const handleSave = async () => {
    if (!contactId) { setErr('Select a contact'); return }
    if (!summary.trim()) { setErr('Summary is required'); return }
    setSaving(true); setErr('')
    try {
      const headers = await getAuthHeaders()
      const r = await fetch('/api/conversations', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contact_id: contactId,
          contract_id: contractId || null,
          type, direction, summary,
          next_action: nextAction || null,
          follow_up_date: followUpDate || null,
          actor,
          how_met: howMet || null,
          where_met: whereMet || null,
          business_card: businessCard,
        }),
      })
      if (!r.ok) { const d = await r.json(); setErr(d.error || 'Failed'); return }
      const data = await r.json()
      onSave(data)
    } catch { setErr('Network error') }
    finally { setSaving(false) }
  }

  return (
    <div style={overlayStyle}>
      <div style={{ ...modalStyle, maxWidth: 560 }}>
        <div style={modalHeader}>
          <span style={{ fontSize: 15, fontWeight: 700, color: N }}>Log Conversation</span>
          <button style={closeBtnStyle} onClick={onClose}>×</button>
        </div>

        <div style={{ padding: '20px 24px', overflowY: 'auto', maxHeight: 'calc(90vh - 120px)' }}>
          {err && <div style={errStyle}>{err}</div>}

          {/* Voice to text */}
          <div style={{ marginBottom: 18, padding: '12px 16px', background: listening ? 'rgba(239,68,68,0.06)' : 'rgba(0,191,166,0.04)', border: `1px solid ${listening ? 'rgba(239,68,68,0.25)' : 'rgba(0,191,166,0.15)'}`, borderRadius: 8, display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              style={{ ...btnGhost, padding: '7px 14px', fontSize: 12, borderColor: listening ? 'rgba(239,68,68,0.4)' : 'rgba(0,191,166,0.3)', color: listening ? '#ef4444' : T, display: 'flex', alignItems: 'center', gap: 7 }}
              onClick={listening ? stop : start}
            >
              {listening ? (
                <>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#ef4444', display: 'inline-block', animation: 'crm-pulse 1s infinite' }} />
                  Stop Recording
                </>
              ) : (
                <>🎤 Voice to Text</>
              )}
            </button>
            <span style={{ fontSize: 11, color: '#94a3b8', fontFamily: 'IBM Plex Mono, monospace' }}>
              {listening ? 'Listening... speak now' : 'Tap to transcribe directly into Summary'}
            </span>
          </div>

          {/* Contact picker */}
          <div style={{ marginBottom: 14, position: 'relative' }}>
            <div style={lbl}>Contact *</div>
            {prefillContactId ? (
              <div style={{ ...inp, color: '#334155', cursor: 'default' }}>{selectedContactName || 'Selected'}</div>
            ) : (
              <>
                <input
                  style={inp}
                  placeholder="Search contacts..."
                  value={showContactDrop ? contactSearch : selectedContactName}
                  onFocus={() => { setShowContactDrop(true); setContactSearch('') }}
                  onBlur={() => setTimeout(() => setShowContactDrop(false), 150)}
                  onChange={e => { setContactSearch(e.target.value); setShowContactDrop(true) }}
                />
                {showContactDrop && (
                  <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#fff', border: '1px solid #e8ecf0', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.1)', zIndex: 50, maxHeight: 220, overflowY: 'auto' }}>
                    {filteredContacts.length === 0 && (
                      <div style={{ padding: '12px 16px', fontSize: 12, color: '#94a3b8' }}>No contacts found</div>
                    )}
                    {filteredContacts.map(c => (
                      <div
                        key={c.id}
                        style={{ padding: '10px 16px', cursor: 'pointer', fontSize: 13, borderBottom: '1px solid #f1f4f8' }}
                        onMouseEnter={e => (e.currentTarget as HTMLDivElement).style.background = '#f8f9fb'}
                        onMouseLeave={e => (e.currentTarget as HTMLDivElement).style.background = 'transparent'}
                        onMouseDown={() => {
                          setContactId(c.id)
                          setSelectedContactName(`${c.name}${c.company ? ` · ${c.company}` : ''}`)
                          setShowContactDrop(false)
                        }}
                      >
                        <div style={{ fontWeight: 500, color: N }}>{c.name}</div>
                        {c.company && <div style={{ fontSize: 11, color: '#94a3b8' }}>{c.company}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div style={grid2}>
            {/* Type */}
            <div>
              <div style={lbl}>Type</div>
              <select style={inp} value={type} onChange={e => setType(e.target.value as ConvType)}>
                {(Object.entries(CONV_TYPE_LABELS) as [ConvType, string][]).map(([v, l]) => (
                  <option key={v} value={v}>{CONV_ICONS[v]} {l}</option>
                ))}
              </select>
            </div>
            {/* Direction */}
            <div>
              <div style={lbl}>Direction</div>
              <select style={inp} value={direction} onChange={e => setDirection(e.target.value as ConvDirection)}>
                <option value="outbound">→ Outbound</option>
                <option value="inbound">← Inbound</option>
              </select>
            </div>
          </div>

          {/* Summary */}
          <div style={{ marginTop: 14 }}>
            <div style={lbl}>Summary *</div>
            <textarea
              style={{ ...inp, minHeight: 90, resize: 'vertical' }}
              value={summary}
              onChange={e => setSummary(e.target.value)}
              placeholder="What was discussed? Key points, decisions made, tone of call..."
            />
          </div>

          <div style={{ ...grid2, marginTop: 14 }}>
            {/* Next action */}
            <div>
              <div style={lbl}>Next Action</div>
              <input style={inp} value={nextAction} onChange={e => setNextAction(e.target.value)} placeholder="e.g. Send quote by Friday" />
            </div>
            {/* Follow-up date */}
            <div>
              <div style={lbl}>Follow-Up Date</div>
              <input style={{ ...inp, colorScheme: 'light' }} type="date" value={followUpDate} onChange={e => setFollowUpDate(e.target.value)} />
            </div>
          </div>

          {/* How Met */}
          <div style={{ ...grid2, marginTop: 14 }}>
            <div>
              <div style={lbl}>How You Met</div>
              <select style={inp} value={howMet} onChange={e => setHowMet(e.target.value as HowMet | '')}>
                <option value="">— Select —</option>
                {(Object.entries(HOW_MET_LABELS) as [HowMet, string][]).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </div>
            {(howMet === 'in_person' || howMet === 'event') && (
              <div>
                <div style={lbl}>Where / Event Name</div>
                <input
                  style={inp}
                  value={whereMet}
                  onChange={e => setWhereMet(e.target.value)}
                  placeholder={howMet === 'event' ? 'e.g. Vancouver Real Estate Mixer' : 'e.g. Tim Hortons on Main St'}
                />
              </div>
            )}
          </div>

          {/* Business card */}
          <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              id="bcard-cb"
              checked={businessCard}
              onChange={e => setBusinessCard(e.target.checked)}
              style={{ width: 16, height: 16, accentColor: T }}
            />
            <label htmlFor="bcard-cb" style={{ ...lbl, marginBottom: 0, cursor: 'pointer', fontSize: 12, textTransform: 'none', letterSpacing: 0 }}>
              📇 Business card received
            </label>
          </div>

          {/* Contract link */}
          <div style={{ marginTop: 14 }}>
            <div style={lbl}>Link to Contract <span style={{ fontWeight: 400, opacity: 0.6 }}>(optional)</span></div>
            <select style={inp} value={contractId} onChange={e => setContractId(e.target.value)}>
              <option value="">— None —</option>
              {contracts.map(c => (
                <option key={c.id} value={c.id}>{c.reference} · {c.client_name}</option>
              ))}
            </select>
          </div>
        </div>

        <div style={modalFooter}>
          <button style={btnGhost} onClick={onClose}>Cancel</button>
          <button style={btnPrimary} onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Log Conversation'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Contact Card ────────────────────────────────────────────────────────────

function ContactCard({
  contact, onLogConversation, onEdit, onClick,
}: {
  contact: Contact
  onLogConversation: (id: string) => void
  onEdit: (c: Contact) => void
  onClick: (c: Contact) => void
}) {
  const sm = STATUS_META[contact.status]
  const latest = contact.latest_conversation
  const hasFollowUp = latest?.follow_up_date && isOverdue(latest.follow_up_date)

  return (
    <div
      style={{
        background: '#fff',
        border: `1px solid ${hasFollowUp ? 'rgba(245,158,11,0.4)' : '#e8ecf0'}`,
        borderRadius: 10,
        padding: '16px 18px',
        cursor: 'pointer',
        transition: 'box-shadow 0.15s, border-color 0.15s',
        boxShadow: hasFollowUp ? '0 2px 12px rgba(245,158,11,0.08)' : '0 1px 4px rgba(11,37,64,0.05)',
      }}
      onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = '0 4px 16px rgba(0,191,166,0.1)'; (e.currentTarget as HTMLDivElement).style.borderColor = 'rgba(0,191,166,0.35)' }}
      onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.boxShadow = hasFollowUp ? '0 2px 12px rgba(245,158,11,0.08)' : '0 1px 4px rgba(11,37,64,0.05)'; (e.currentTarget as HTMLDivElement).style.borderColor = hasFollowUp ? 'rgba(245,158,11,0.4)' : '#e8ecf0' }}
      onClick={() => onClick(contact)}
    >
      {/* Header row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, color: N, marginBottom: 2 }}>{contact.name}</div>
          {contact.company && <div style={{ fontSize: 12, color: '#64748b' }}>{contact.company}</div>}
          {contact.role && <div style={{ fontSize: 11, color: '#94a3b8', fontStyle: 'italic' }}>{contact.role}</div>}
        </div>
        <span style={{ background: sm.bg, color: sm.color, border: `1px solid ${sm.color}44`, padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 600, fontFamily: 'IBM Plex Mono, monospace', whiteSpace: 'nowrap', flexShrink: 0 }}>
          {sm.label}
        </span>
      </div>

      {/* Meta row */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
        {contact.email && (
          <a href={`mailto:${contact.email}`} onClick={e => e.stopPropagation()} style={{ fontSize: 11, color: T, textDecoration: 'none' }}>
            📧 {contact.email}
          </a>
        )}
        {contact.phone && (
          <a href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`} onClick={e => e.stopPropagation()} style={{ fontSize: 11, color: T, textDecoration: 'none' }}>
            📞 {contact.phone}
          </a>
        )}
        {contact.linkedin_url && (
          <a href={/^https?:\/\//i.test(contact.linkedin_url) ? contact.linkedin_url : `https://${contact.linkedin_url}`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ fontSize: 11, color: T, textDecoration: 'none' }}>
            💼 LinkedIn
          </a>
        )}
        {contact.referred_by && (
          <span style={{ fontSize: 11, color: '#94a3b8' }}>👤 via {contact.referred_by}</span>
        )}
      </div>

      {/* Latest conversation snippet */}
      {latest ? (
        <div style={{ background: '#f8f9fb', border: '1px solid #e8ecf0', borderRadius: 7, padding: '8px 12px', marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
            <span style={{ fontSize: 11, color: '#64748b' }}>
              {CONV_ICONS[latest.type]} {CONV_TYPE_LABELS[latest.type]} · {fmtDateTime(latest.created_at)}
            </span>
            {latest.follow_up_date && (
              <span style={{ fontSize: 11, color: isOverdue(latest.follow_up_date) ? '#F59E0B' : '#94a3b8', fontFamily: 'IBM Plex Mono, monospace' }}>
                {isOverdue(latest.follow_up_date) ? '⚠ ' : ''}Follow up {fmtDate(latest.follow_up_date)}
              </span>
            )}
          </div>
          <div style={{ fontSize: 12, color: '#334155', lineHeight: 1.5, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
            {latest.summary || <em style={{ color: '#94a3b8' }}>No summary</em>}
          </div>
          {latest.next_action && (
            <div style={{ fontSize: 11, color: T, marginTop: 4 }}>→ {latest.next_action}</div>
          )}
        </div>
      ) : (
        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 10, fontStyle: 'italic' }}>No conversations logged yet</div>
      )}

      {/* Contract link + actions */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          {contact.contracts && (
            <span style={{ fontSize: 11, color: T, fontFamily: 'IBM Plex Mono, monospace' }}>
              🔗 {contact.contracts.reference}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            style={{ ...btnGhost, fontSize: 11, padding: '5px 11px' }}
            onClick={e => { e.stopPropagation(); onEdit(contact) }}
          >✎ Edit</button>
          <button
            style={{ background: T, color: '#fff', border: 'none', borderRadius: 7, fontSize: 11, padding: '5px 12px', cursor: 'pointer', fontWeight: 600 }}
            onClick={e => { e.stopPropagation(); onLogConversation(contact.id) }}
          >+ Log</button>
        </div>
      </div>
    </div>
  )
}

// ─── Contact Detail Panel ────────────────────────────────────────────────────

function ContactDetail({
  contact, contracts, onClose, onUpdate,
  onLogConversation,
}: {
  contact: Contact
  contracts: ContractRef[]
  onClose: () => void
  onUpdate: () => void
  onLogConversation: (id: string) => void
}) {
  const sm = STATUS_META[contact.status]
  const [deleting, setDeleting] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)

  const handleDeleteConv = async (id: string) => {
    setDeleteId(id)
    setDeleting(true)
    try {
      const headers = await getAuthHeaders()
      await fetch(`/api/conversations/${id}`, { method: 'DELETE', headers })
      onUpdate()
    } finally { setDeleting(false); setDeleteId(null) }
  }

  return (
    <div style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 10, padding: '24px', boxShadow: '0 2px 12px rgba(11,37,64,0.06)' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18 }}>
        <div>
          <div style={{ fontSize: 20, fontWeight: 700, color: N, marginBottom: 3 }}>{contact.name}</div>
          {contact.company && <div style={{ fontSize: 14, color: '#64748b' }}>{contact.company}</div>}
          {contact.role && <div style={{ fontSize: 12, color: '#94a3b8', fontStyle: 'italic' }}>{contact.role}</div>}
          <span style={{ marginTop: 8, display: 'inline-block', background: sm.bg, color: sm.color, border: `1px solid ${sm.color}44`, padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 600 }}>
            {sm.label}
          </span>
        </div>
        <button style={closeBtnStyle} onClick={onClose}>×</button>
      </div>

      {/* Details grid */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px 20px', marginBottom: 18, paddingBottom: 18, borderBottom: '1px solid #e8ecf0' }}>
        {[
          ['Email', contact.email ? <a href={`mailto:${contact.email}`} style={{ color: T }}>{contact.email}</a> : '—'],
          ['Phone', contact.phone ? <a href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`} style={{ color: T }}>{contact.phone}</a> : '—'],
          ['LinkedIn', contact.linkedin_url ? <a href={/^https?:\/\//i.test(contact.linkedin_url) ? contact.linkedin_url : `https://${contact.linkedin_url}`} target="_blank" rel="noreferrer" style={{ color: T }}>Profile</a> : '—'],
          ['Project', [contact.project_name, contact.province].filter(Boolean).join(' · ') || '—'],
          ['Call date', contact.call_date || '—'],
          ['Priority', contact.priority ? String(contact.priority) : '—'],
          ['Outcome', contact.outcome || '—'],
          ['Source', SOURCE_LABELS[contact.source]],
          ['Referred By', contact.referred_by || '—'],
          ['Contract', contact.contracts ? `${contact.contracts.reference} · ${contact.contracts.client_name}` : '—'],
          ['Quoted', contact.quoted ? '✓ Yes' : 'No'],
        ].map(([label, val]) => (
          <div key={String(label)}>
            <div style={lbl}>{label}</div>
            <div style={{ fontSize: 13, color: '#334155', marginTop: 2 }}>{val as any}</div>
          </div>
        ))}
      </div>

      {(contact.suggested_opener || contact.voicemail_script || contact.next_step) && (
        <div style={{ marginBottom: 18, paddingBottom: 18, borderBottom: '1px solid #e8ecf0' }}>
          <div style={{ ...lbl, color: T, marginBottom: 10 }}>Sales target</div>
          {contact.next_step && <div style={{ fontSize: 13, color: '#334155', marginBottom: 8 }}>Next: {contact.next_step}{contact.next_step_date ? ` · ${contact.next_step_date}` : ''}</div>}
          {contact.suggested_opener && <div style={{ fontSize: 13, color: '#64748b', lineHeight: 1.6, marginBottom: 8 }}>{contact.suggested_opener}</div>}
          {contact.voicemail_script && <div style={{ fontSize: 13, color: '#64748b', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{contact.voicemail_script}</div>}
        </div>
      )}

      {contact.notes && (
        <div style={{ marginBottom: 18, paddingBottom: 18, borderBottom: '1px solid #e8ecf0' }}>
          <div style={lbl}>Notes</div>
          <div style={{ fontSize: 13, color: '#64748b', lineHeight: 1.7, marginTop: 4 }}>{contact.notes}</div>
        </div>
      )}

      {(contact.relationship_start_date || contact.first_meeting_location || contact.first_meeting_event || contact.first_meeting_context) && (
        <div style={{ marginBottom: 18, paddingBottom: 18, borderBottom: '1px solid #e8ecf0' }}>
          <div style={{ ...lbl, color: '#6366f1', marginBottom: 10 }}>Relationship Context</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px' }}>
            {contact.relationship_start_date && (
              <div>
                <div style={lbl}>Relationship Start</div>
                <div style={{ fontSize: 13, color: '#334155', marginTop: 2 }}>
                  {new Date(contact.relationship_start_date).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' })}
                </div>
              </div>
            )}
            {contact.first_meeting_location && (
              <div>
                <div style={lbl}>First Meeting Location</div>
                <div style={{ fontSize: 13, color: '#334155', marginTop: 2 }}>{contact.first_meeting_location}</div>
              </div>
            )}
            {contact.first_meeting_event && (
              <div style={{ gridColumn: '1 / -1' }}>
                <div style={lbl}>First Meeting Event</div>
                <div style={{ fontSize: 13, color: '#334155', marginTop: 2 }}>{contact.first_meeting_event}</div>
              </div>
            )}
            {contact.first_meeting_context && (
              <div style={{ gridColumn: '1 / -1' }}>
                <div style={lbl}>Context</div>
                <div style={{ fontSize: 13, color: '#64748b', lineHeight: 1.6, marginTop: 2, fontStyle: 'italic' }}>"{contact.first_meeting_context}"</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Conversations */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            Conversations ({contact.conversations?.length ?? 0})
          </div>
          <button
            style={{ background: T, color: '#fff', border: 'none', borderRadius: 7, fontSize: 11, padding: '6px 14px', cursor: 'pointer', fontWeight: 600 }}
            onClick={() => onLogConversation(contact.id)}
          >+ Log Conversation</button>
        </div>

        {(!contact.conversations || contact.conversations.length === 0) && (
          <div style={{ fontSize: 12, color: '#94a3b8', fontStyle: 'italic', padding: '16px 0' }}>No conversations logged yet.</div>
        )}

        {contact.conversations?.map((conv) => (
          <div key={conv.id} style={{ padding: '14px 0', borderBottom: '1px solid #f1f4f8' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: 16 }}>{CONV_ICONS[conv.type]}</span>
                <span style={{ fontSize: 12, fontWeight: 600, color: N }}>{CONV_TYPE_LABELS[conv.type]}</span>
                <span style={{ fontSize: 11, color: '#94a3b8' }}>{conv.direction === 'outbound' ? '→ Out' : '← In'}</span>
                {conv.contracts && (
                  <span style={{ fontSize: 11, color: T, fontFamily: 'IBM Plex Mono, monospace' }}>🔗 {conv.contracts.reference}</span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: 11, color: '#94a3b8', fontFamily: 'IBM Plex Mono, monospace' }}>{fmtDateTime(conv.created_at)}</span>
                <button
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#e74c3c', fontSize: 15, padding: '0 4px' }}
                  onClick={() => handleDeleteConv(conv.id)}
                  disabled={deleting && deleteId === conv.id}
                  title="Delete"
                >×</button>
              </div>
            </div>
            <div style={{ fontSize: 13, color: '#334155', lineHeight: 1.6, marginBottom: conv.next_action || conv.follow_up_date ? 6 : 0 }}>
              {conv.summary}
            </div>
            {conv.next_action && (
              <div style={{ fontSize: 12, color: T, marginTop: 4 }}>→ <strong>Next:</strong> {conv.next_action}</div>
            )}
            {conv.follow_up_date && (
              <div style={{ fontSize: 11, color: isOverdue(conv.follow_up_date) ? A : '#94a3b8', marginTop: 3, fontFamily: 'IBM Plex Mono, monospace' }}>
                {isOverdue(conv.follow_up_date) ? '⚠ OVERDUE — ' : '📅 '}Follow up: {fmtDate(conv.follow_up_date)}
              </div>
            )}
            {((conv as any).how_met || (conv as any).where_met || (conv as any).business_card) && (
              <div style={{ marginTop: 6, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {(conv as any).how_met && (
                  <span style={{ fontSize: 10, color: '#6366f1', background: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.2)', padding: '2px 8px', borderRadius: 10 }}>
                    {HOW_MET_LABELS[(conv as any).how_met as HowMet] ?? (conv as any).how_met}
                  </span>
                )}
                {(conv as any).where_met && (
                  <span style={{ fontSize: 10, color: '#64748b', background: '#f8f9fb', border: '1px solid #e8ecf0', padding: '2px 8px', borderRadius: 10 }}>
                    📍 {(conv as any).where_met}
                  </span>
                )}
                {(conv as any).business_card && (
                  <span style={{ fontSize: 10, color: T, background: 'rgba(0,191,166,0.08)', border: '1px solid rgba(0,191,166,0.2)', padding: '2px 8px', borderRadius: 10 }}>
                    📇 Card received
                  </span>
                )}
              </div>
            )}
            <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 3 }}>— {conv.actor}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Conversations Feed Tab ──────────────────────────────────────────────────

function ConversationsFeed({
  conversations, contacts, contracts, onLogConversation,
}: {
  conversations: Conversation[]
  contacts: Contact[]
  contracts: ContractRef[]
  onLogConversation: () => void
}) {
  const [filterCompany, setFilterCompany] = useState('')
  const [filterContact, setFilterContact] = useState('')
  const [filterContract, setFilterContract] = useState('')
  const [filterType, setFilterType] = useState('')
  const [filterFrom, setFilterFrom] = useState('')
  const [filterTo, setFilterTo] = useState('')

  // Unique companies from contacts for filter dropdown
  const uniqueCompanies = Array.from(new Set(
    contacts.map(c => c.company).filter(Boolean)
  )).sort() as string[]

  const filtered = conversations.filter(c => {
    if (filterContact && c.contact_id !== filterContact) return false
    if (filterContract && c.contract_id !== filterContract) return false
    if (filterType && c.type !== filterType) return false
    if (filterFrom && new Date(c.created_at) < new Date(filterFrom)) return false
    if (filterTo && new Date(c.created_at) > new Date(filterTo + 'T23:59:59')) return false
    // Company filter — filter by contacts that belong to this company
    if (filterCompany) {
      const contactsAtCompany = contacts.filter(ct => ct.company === filterCompany)
      if (!contactsAtCompany.some(ct => ct.id === c.contact_id)) return false
    }
    return true
  })

  return (
    <div>
      {/* Filters */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 20, padding: '14px 18px', background: '#f8f9fb', border: '1px solid #e8ecf0', borderRadius: 8 }}>
        {/* Company filter */}
        <select style={{ ...inp, flex: '1 1 160px', maxWidth: 200 }} value={filterCompany} onChange={e => { setFilterCompany(e.target.value); setFilterContact('') }}>
          <option value="">All Companies</option>
          {uniqueCompanies.map(co => <option key={co} value={co}>{co}</option>)}
        </select>
        <select style={{ ...inp, flex: '1 1 160px', maxWidth: 220 }} value={filterContact} onChange={e => setFilterContact(e.target.value)}>
          <option value="">All Contacts</option>
          {(filterCompany ? contacts.filter(c => c.company === filterCompany) : contacts).map(c => <option key={c.id} value={c.id}>{c.name}{c.company ? ` · ${c.company}` : ''}</option>)}
        </select>
        <select style={{ ...inp, flex: '1 1 160px', maxWidth: 220 }} value={filterContract} onChange={e => setFilterContract(e.target.value)}>
          <option value="">All Contracts</option>
          {contracts.map(c => <option key={c.id} value={c.id}>{c.reference} · {c.client_name}</option>)}
        </select>
        <select style={{ ...inp, flex: '0 0 130px' }} value={filterType} onChange={e => setFilterType(e.target.value)}>
          <option value="">All Types</option>
          {(Object.entries(CONV_TYPE_LABELS) as [ConvType, string][]).map(([v, l]) => (
            <option key={v} value={v}>{CONV_ICONS[v]} {l}</option>
          ))}
        </select>
        <input style={{ ...inp, flex: '0 0 130px', colorScheme: 'light' }} type="date" value={filterFrom} onChange={e => setFilterFrom(e.target.value)} placeholder="From" title="From date" />
        <input style={{ ...inp, flex: '0 0 130px', colorScheme: 'light' }} type="date" value={filterTo} onChange={e => setFilterTo(e.target.value)} placeholder="To" title="To date" />
        {(filterCompany || filterContact || filterContract || filterType || filterFrom || filterTo) && (
          <button style={{ ...btnGhost, padding: '7px 14px', fontSize: 11 }} onClick={() => { setFilterCompany(''); setFilterContact(''); setFilterContract(''); setFilterType(''); setFilterFrom(''); setFilterTo('') }}>
            Clear Filters
          </button>
        )}
        <div style={{ marginLeft: 'auto' }}>
          <button style={{ ...btnPrimary, padding: '7px 16px', fontSize: 12 }} onClick={onLogConversation}>
            + Log Conversation
          </button>
        </div>
      </div>

      {filtered.length === 0 && (
        <div style={{ textAlign: 'center', padding: '48px 0', color: '#94a3b8', fontSize: 13 }}>
          No conversations yet. <button style={{ background: 'none', border: 'none', color: T, cursor: 'pointer', fontSize: 13, padding: 0 }} onClick={onLogConversation}>Log the first one →</button>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
        {filtered.map((conv, i) => (
          <div key={conv.id} style={{ padding: '16px 0', borderBottom: i < filtered.length - 1 ? '1px solid #f1f4f8' : 'none', display: 'flex', gap: 16 }}>
            {/* Date column */}
            <div style={{ flexShrink: 0, width: 100, paddingTop: 2 }}>
              <div style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 10, color: '#94a3b8' }}>
                {new Date(conv.created_at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })}
              </div>
              <div style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 10, color: '#94a3b8' }}>
                {new Date(conv.created_at).toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>

            {/* Icon */}
            <div style={{ fontSize: 20, flexShrink: 0, width: 32, paddingTop: 1 }}>{CONV_ICONS[conv.type]}</div>

            {/* Content */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: N }}>{conv.contacts?.name ?? '—'}</span>
                {conv.contacts?.company && <span style={{ fontSize: 12, color: '#94a3b8' }}>{conv.contacts.company}</span>}
                <span style={{ fontSize: 11, color: '#64748b' }}>{CONV_TYPE_LABELS[conv.type]} · {conv.direction === 'outbound' ? '→ Out' : '← In'}</span>
                {conv.contracts && (
                  <span style={{ fontSize: 11, color: T, fontFamily: 'IBM Plex Mono, monospace' }}>🔗 {conv.contracts.reference}</span>
                )}
                {conv.contacts && (
                  <span style={{ background: STATUS_META[conv.contacts.status]?.bg, color: STATUS_META[conv.contacts.status]?.color, padding: '2px 8px', borderRadius: 10, fontSize: 10, fontWeight: 600 }}>
                    {STATUS_META[conv.contacts.status]?.label}
                  </span>
                )}
              </div>
              <div style={{ fontSize: 13, color: '#334155', lineHeight: 1.6, marginBottom: 4 }}>{conv.summary}</div>
              {conv.next_action && (
                <div style={{ fontSize: 12, color: T }}>→ <strong>Next:</strong> {conv.next_action}</div>
              )}
              {conv.follow_up_date && (
                <div style={{ fontSize: 11, color: isOverdue(conv.follow_up_date) ? A : '#94a3b8', marginTop: 3, fontFamily: 'IBM Plex Mono, monospace' }}>
                  {isOverdue(conv.follow_up_date) ? '⚠ OVERDUE — ' : '📅 '}Follow up: {fmtDate(conv.follow_up_date)}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Shared style tokens ─────────────────────────────────────────────────────

const lbl: React.CSSProperties = {
  fontSize: 10, fontWeight: 700, letterSpacing: '0.1em',
  textTransform: 'uppercase', color: '#94a3b8', marginBottom: 5,
  fontFamily: 'IBM Plex Mono, monospace',
}
const inp: React.CSSProperties = {
  width: '100%', background: '#f8f9fb', border: '1px solid #e8ecf0',
  borderRadius: 7, padding: '8px 12px', fontSize: 13, color: '#334155',
  fontFamily: "'Segoe UI', system-ui, sans-serif", outline: 'none',
  boxSizing: 'border-box',
}
const grid2: React.CSSProperties = {
  display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12,
}
const btnPrimary: React.CSSProperties = {
  background: T, color: '#fff', border: 'none', borderRadius: 8,
  padding: '9px 20px', fontSize: 12, fontWeight: 600, cursor: 'pointer',
  fontFamily: "'Segoe UI', system-ui, sans-serif",
}
const btnGhost: React.CSSProperties = {
  background: 'transparent', color: '#64748b', border: '1px solid #e8ecf0',
  borderRadius: 8, padding: '8px 16px', fontSize: 12, cursor: 'pointer',
  fontFamily: "'Segoe UI', system-ui, sans-serif",
}
const overlayStyle: React.CSSProperties = {
  position: 'fixed', inset: 0, background: 'rgba(11,37,64,0.45)',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  zIndex: 1000, padding: 20,
}
const modalStyle: React.CSSProperties = {
  background: '#fff', borderRadius: 12, boxShadow: '0 20px 60px rgba(11,37,64,0.15)',
  width: '100%', maxWidth: 640, maxHeight: '90vh', overflow: 'hidden',
  display: 'flex', flexDirection: 'column',
}
const modalHeader: React.CSSProperties = {
  padding: '18px 24px 14px', borderBottom: '1px solid #e8ecf0',
  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
}
const modalFooter: React.CSSProperties = {
  padding: '14px 24px', borderTop: '1px solid #e8ecf0',
  display: 'flex', justifyContent: 'flex-end', gap: 10,
}
const closeBtnStyle: React.CSSProperties = {
  background: 'none', border: 'none', fontSize: 22, color: '#94a3b8',
  cursor: 'pointer', lineHeight: 1, padding: '0 4px',
}
const errStyle: React.CSSProperties = {
  background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.25)',
  color: '#ef4444', padding: '10px 14px', borderRadius: 7,
  fontSize: 13, marginBottom: 14,
}

// ─── Main Page ───────────────────────────────────────────────────────────────

// ─── Companies Tab ──────────────────────────────────────────────────────────

function CompaniesTab({ contacts, contracts, onSelectContact }: {
  contacts: Contact[]
  contracts: ContractRef[]
  onSelectContact: (c: Contact) => void
}) {
  const [expandedCompany, setExpandedCompany] = useState<string | null>(null)

  // Group contacts by company
  const byCompany = contacts.reduce((acc, c) => {
    const key = c.company || '(No Company)'
    if (!acc[key]) acc[key] = []
    acc[key].push(c)
    return acc
  }, {} as Record<string, Contact[]>)

  const companies = Object.entries(byCompany).sort((a, b) => a[0].localeCompare(b[0]))

  return (
    <div>
      {companies.length === 0 && (
        <div style={{ textAlign: 'center', padding: '48px 0', color: '#94a3b8', fontSize: 13 }}>No contacts yet.</div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {companies.map(([company, compContacts]) => {
          const isExpanded = expandedCompany === company
          // Find linked contracts
          const linkedContracts = contracts.filter(ct =>
            compContacts.some(c => c.contract_id === ct.id)
          )
          // Last conversation
          const allConvs = compContacts.flatMap(c => c.conversations || [])
          const lastConv = allConvs.sort((a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          )[0]

          return (
            <div key={company} style={{ background: '#fff', border: '1px solid #e8ecf0', borderRadius: 10, overflow: 'hidden' }}>
              <div
                style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer' }}
                onClick={() => setExpandedCompany(isExpanded ? null : company)}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: N }}>{company}</div>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>
                    {compContacts.length} contact{compContacts.length !== 1 ? 's' : ''}
                    {linkedContracts.length > 0 && (
                      <> · {linkedContracts.map(ct => (
                        <span key={ct.id} style={{ fontFamily: 'monospace', color: T, marginLeft: 4 }}>{ct.reference}</span>
                      ))}</>
                    )}
                    {lastConv && (
                      <> · Last conv: {new Date(lastConv.created_at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })}</>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {compContacts.slice(0, 3).map(c => (
                    <span key={c.id} style={{ background: STATUS_META[c.status]?.bg, color: STATUS_META[c.status]?.color, fontSize: 10, fontWeight: 600, borderRadius: 12, padding: '2px 8px' }}>
                      {c.name.split(' ')[0]}
                    </span>
                  ))}
                  {compContacts.length > 3 && <span style={{ fontSize: 11, color: '#94a3b8' }}>+{compContacts.length - 3}</span>}
                </div>
                <div style={{ fontSize: 16, color: '#94a3b8' }}>{isExpanded ? '▲' : '▼'}</div>
              </div>

              {isExpanded && (
                <div style={{ borderTop: '1px solid #f1f4f8', padding: '12px 18px 16px', background: '#fafbfc' }}>
                  {compContacts.map(contact => {
                    const sm = STATUS_META[contact.status]
                    const latest = contact.latest_conversation
                    return (
                      <div
                        key={contact.id}
                        style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '10px 0', borderBottom: '1px solid #f1f4f8', cursor: 'pointer' }}
                        onClick={() => onSelectContact(contact)}
                      >
                        <div style={{ width: 30, height: 30, borderRadius: '50%', background: `linear-gradient(135deg, ${N} 0%, ${T} 100%)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: '#fff', flexShrink: 0 }}>
                          {contact.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <span style={{ fontSize: 13, fontWeight: 600, color: N }}>{contact.name}</span>
                            {contact.role && <span style={{ fontSize: 11, color: '#94a3b8', fontStyle: 'italic' }}>{contact.role}</span>}
                            <span style={{ background: sm.bg, color: sm.color, fontSize: 10, fontWeight: 600, borderRadius: 10, padding: '2px 7px' }}>{sm.label}</span>
                          </div>
                          {latest && (
                            <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>
                              {CONV_ICONS[latest.type]} {latest.summary?.slice(0, 80)}{(latest.summary?.length ?? 0) > 80 ? '...' : ''}
                            </div>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: T, fontWeight: 600, flexShrink: 0 }}>View →</div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function ContactsPage() {
  const [tab, setTab] = useState<'contacts' | 'conversations' | 'companies'>('contacts')
  const [contacts, setContacts] = useState<Contact[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [contracts, setContracts] = useState<ContractRef[]>([])
  const [loading, setLoading] = useState(true)
  const [showAddContact, setShowAddContact] = useState(false)
  const [editContact, setEditContact] = useState<Contact | null>(null)
  const [showLogConv, setShowLogConv] = useState(false)
  const [prefillContactId, setPrefillContactId] = useState<string | undefined>()
  const [prefillContractId] = useState<string | undefined>()
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null)
  const [filterCompany, setFilterCompany] = useState('')
  const [filterStatus, setFilterStatus] = useState<ContactStatus | 'all'>('all')
  const [filterFollowUpDue, setFilterFollowUpDue] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [searchQ, setSearchQ] = useState('')

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(null), 3200)
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const headers = await getAuthHeaders()
      const [cr, convR, ctR] = await Promise.all([
        fetch('/api/contacts', { headers, cache: 'no-store' }),
        fetch('/api/conversations', { headers, cache: 'no-store' }),
        fetch('/api/contracts', { headers, cache: 'no-store' }),
      ])
      if (cr.ok) setContacts(await cr.json())
      if (convR.ok) setConversations(await convR.json())
      if (ctR.ok) {
        const data = await ctR.json()
        setContracts(Array.isArray(data) ? data.map((c: any) => ({ id: c.id, reference: c.reference, client_name: c.client_name, stage: c.stage })) : [])
      }
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  // Refresh selected contact detail when data reloads
  useEffect(() => {
    if (selectedContact) {
      const updated = contacts.find(c => c.id === selectedContact.id)
      if (updated) setSelectedContact(updated)
    }
  }, [contacts])

  // Follow-up due count
  const today = new Date().toISOString().split('T')[0]
  const followUpDue = contacts.filter(c =>
    c.latest_conversation?.follow_up_date &&
    c.latest_conversation.follow_up_date <= today
  )

  // Filtered contacts
  const filteredContacts = contacts.filter(c => {
    if (filterFollowUpDue) {
      if (!c.latest_conversation?.follow_up_date || c.latest_conversation.follow_up_date > today) return false
    }
    if (filterStatus !== 'all' && c.status !== filterStatus) return false
    if (searchQ) {
      const q = searchQ.toLowerCase()
      return (
        c.name.toLowerCase().includes(q) ||
        (c.company && c.company.toLowerCase().includes(q)) ||
        (c.email && c.email.toLowerCase().includes(q))
      )
    }
    return true
  })

  const handleLogConv = (contactId?: string) => {
    setPrefillContactId(contactId)
    setShowLogConv(true)
  }

  const handleContactSaved = (c: Contact) => {
    setShowAddContact(false)
    setEditContact(null)
    load()
    showToast(editContact ? 'Contact updated' : 'Contact added')
  }

  const handleConvSaved = (conv: Conversation) => {
    setShowLogConv(false)
    load()
    showToast('Conversation logged')
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f8f9fb', fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <style>{`
        @keyframes crm-pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
        .crm-nav-link { text-decoration: none; }
      `}</style>

      {/* ── Sidebar ── */}
      <div style={{ display: 'flex', minHeight: '100vh' }}>
        <div style={{ width: 230, background: N, padding: '20px 14px', display: 'flex', flexDirection: 'column', gap: 3, flexShrink: 0, minHeight: '100vh', position: 'sticky', top: 0 }}>
          <a href="/" style={{ display: 'block', textDecoration: 'none', marginBottom: 20 }}>
            <div style={{ background: '#fff', borderRadius: 8, padding: '8px 12px' }}>
              <img src="/logo.png" alt="ERS" style={{ height: 44, width: 'auto', display: 'block' }} />
            </div>
          </a>
          <div style={{ padding: '0 10px 16px' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#fff', letterSpacing: '-0.01em' }}>
              Contract<span style={{ color: T }}>Flow</span>
            </div>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', letterSpacing: '0.1em', marginTop: 2 }}>HOUSING MGMT</div>
          </div>

          {[
            { href: '/dashboard/today', icon: '☎', label: 'Today' },
            { href: '/dashboard/projects', icon: '▣', label: 'Projects' },
            { href: '/dashboard/funnel', icon: '▽', label: 'Funnel' },
            { href: '/dashboard/calls', icon: '🎧', label: 'Calls' },
            { href: '/dashboard/calls/script', icon: '✎', label: 'Script' },
            { href: '/', icon: '▦', label: 'Dashboard' },
            { href: '/dashboard/contacts', icon: '👥', label: 'CRM / Contacts', active: true },
            { href: '/dashboard/kpi', icon: '📊', label: 'KPI' },
            { href: '/dashboard/pipeline', icon: '🚀', label: 'Pipeline' },
            { href: '/dashboard/units', icon: '🏘️', label: 'Units' },
            { href: '/dashboard/ap-ar', icon: '💰', label: 'AP / AR' },
            { href: '/dashboard/sourcing', icon: '🔍', label: 'Sourcing' },
            { href: '/dashboard/referrals', icon: '🤝', label: 'Referrals' },
          ].map(n => (
            <a key={n.href} href={n.href} className="crm-nav-link" style={{
              padding: '8px 14px', borderRadius: 7, fontSize: 12, fontWeight: 500,
              color: n.active ? T : 'rgba(255,255,255,0.55)',
              background: n.active ? 'rgba(0,191,166,0.18)' : 'transparent',
              display: 'flex', alignItems: 'center', gap: 8, transition: 'all 0.15s',
            }}>
              <span style={{ fontSize: 14 }}>{n.icon}</span>{n.label}
            </a>
          ))}

          <div style={{ marginTop: 'auto', paddingTop: 16, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
            <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.2)', paddingLeft: 10, fontFamily: 'IBM Plex Mono, monospace' }}>
              CRM v1
            </div>
          </div>
        </div>

        {/* ── Main content ── */}
        <div style={{ flex: 1, padding: '36px 40px', overflow: 'auto' }}>

          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
            <div>
              <div style={{ fontSize: 26, fontWeight: 700, color: N, letterSpacing: '-0.02em' }}>CRM · Contacts</div>
              <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 3 }}>
                {contacts.length} contacts · {conversations.length} conversations logged
              </div>
            </div>
            <button style={{ ...btnPrimary, padding: '10px 22px', fontSize: 13 }} onClick={() => { setEditContact(null); setShowAddContact(true) }}>
              + Add Contact
            </button>
          </div>

          {/* Follow-up due banner */}
          {followUpDue.length > 0 && (
            <div
              style={{ background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.3)', borderRadius: 9, padding: '12px 18px', marginBottom: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}
              onClick={() => { setFilterFollowUpDue(!filterFollowUpDue); setTab('contacts') }}
            >
              <div>
                <span style={{ fontFamily: 'IBM Plex Mono, monospace', fontSize: 12, fontWeight: 600, color: A }}>
                  ⚠ {followUpDue.length} follow-up{followUpDue.length !== 1 ? 's' : ''} due or overdue
                </span>
                <span style={{ fontSize: 12, color: '#94a3b8', marginLeft: 10 }}>
                  {followUpDue.slice(0, 3).map(c => c.name).join(', ')}{followUpDue.length > 3 ? ` +${followUpDue.length - 3} more` : ''}
                </span>
              </div>
              <button style={{ ...btnGhost, fontSize: 11, padding: '5px 12px', borderColor: 'rgba(245,158,11,0.4)', color: A }}>
                {filterFollowUpDue ? 'Show All' : 'Filter →'}
              </button>
            </div>
          )}

          {/* Tabs */}
          <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid #e8ecf0', marginBottom: 24 }}>
            {([
              ['contacts', '👥 Contacts'],
              ['conversations', '💬 Conversations'],
              ['companies', '🏢 Companies'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                style={{ background: 'none', border: 'none', borderBottom: tab === key ? `2px solid ${T}` : '2px solid transparent', color: tab === key ? T : '#94a3b8', fontFamily: 'IBM Plex Mono, monospace', fontSize: 11, fontWeight: tab === key ? 600 : 400, padding: '8px 18px 12px', cursor: 'pointer', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: -1, transition: 'all 0.15s' }}
              >
                {label}
              </button>
            ))}
          </div>

          {loading && (
            <div style={{ textAlign: 'center', padding: '60px 0', color: '#94a3b8', fontSize: 13 }}>Loading...</div>
          )}

          {/* ── Contacts Tab ── */}
          {!loading && tab === 'contacts' && (
            <div>
              {/* Filters row */}
              <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  style={{ ...inp, flex: '1 1 200px', maxWidth: 280 }}
                  placeholder="Search contacts..."
                  value={searchQ}
                  onChange={e => setSearchQ(e.target.value)}
                />
                <div style={{ display: 'flex', gap: 6 }}>
                  {([['all', 'All'], ['prospect', 'Prospect'], ['quoted', 'Quoted'], ['active', 'Active'], ['inactive', 'Inactive']] as [ContactStatus | 'all', string][]).map(([s, l]) => (
                    <button
                      key={s}
                      onClick={() => setFilterStatus(s)}
                      style={{
                        background: filterStatus === s ? (s === 'all' ? N : STATUS_META[s as ContactStatus]?.color ?? N) : 'transparent',
                        color: filterStatus === s ? '#fff' : '#64748b',
                        border: `1px solid ${filterStatus === s ? 'transparent' : '#e8ecf0'}`,
                        borderRadius: 20, padding: '5px 14px', fontSize: 11, cursor: 'pointer', fontWeight: 500,
                        transition: 'all 0.15s',
                      }}
                    >{l} {s !== 'all' ? `(${contacts.filter(c => c.status === s).length})` : `(${contacts.length})`}</button>
                  ))}
                </div>
              </div>

              {filteredContacts.length === 0 && (
                <div style={{ textAlign: 'center', padding: '60px 0', color: '#94a3b8', fontSize: 13 }}>
                  {contacts.length === 0
                    ? <span>No contacts yet. <button style={{ background: 'none', border: 'none', color: T, cursor: 'pointer', fontSize: 13, padding: 0 }} onClick={() => setShowAddContact(true)}>Add your first contact →</button></span>
                    : 'No contacts match the current filters.'
                  }
                </div>
              )}

              {/* Two-column layout: cards + detail */}
              <div style={{ display: 'grid', gridTemplateColumns: selectedContact ? '1fr 1.1fr' : '1fr', gap: 20 }}>
                <div style={{ display: 'grid', gridTemplateColumns: selectedContact ? '1fr' : 'repeat(auto-fill, minmax(320px, 1fr))', gap: 14, alignContent: 'start' }}>
                  {filteredContacts.map(contact => (
                    <ContactCard
                      key={contact.id}
                      contact={contact}
                      onLogConversation={(id) => handleLogConv(id)}
                      onEdit={(c) => { setEditContact(c); setShowAddContact(true) }}
                      onClick={(c) => setSelectedContact(prev => prev?.id === c.id ? null : c)}
                    />
                  ))}
                </div>

                {selectedContact && (
                  <div style={{ position: 'sticky', top: 20, height: 'fit-content' }}>
                    <ContactDetail
                      contact={selectedContact}
                      contracts={contracts}
                      onClose={() => setSelectedContact(null)}
                      onUpdate={() => load()}
                      onLogConversation={(id) => handleLogConv(id)}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── Conversations Tab ── */}
          {!loading && tab === 'conversations' && (
            <ConversationsFeed
              conversations={conversations}
              contacts={contacts}
              contracts={contracts}
              onLogConversation={() => handleLogConv(undefined)}
            />
          )}

          {/* ── Companies Tab ── */}
          {!loading && tab === 'companies' && (
            <CompaniesTab
              contacts={contacts}
              contracts={contracts}
              onSelectContact={(c) => {
                setSelectedContact(c)
                setTab('contacts')
              }}
            />
          )}
        </div>
      </div>

      {/* ── Modals ── */}
      {showAddContact && (
        <ContactModal
          initial={editContact}
          contracts={contracts}
          onClose={() => { setShowAddContact(false); setEditContact(null) }}
          onSave={handleContactSaved}
        />
      )}

      {showLogConv && (
        <ConversationModal
          contacts={contacts}
          contracts={contracts}
          prefillContactId={prefillContactId}
          prefillContractId={prefillContractId}
          onClose={() => setShowLogConv(false)}
          onSave={handleConvSaved}
        />
      )}

      {/* ── Toast ── */}
      {toast && (
        <div style={{ position: 'fixed', bottom: 28, right: 28, background: '#f0fdf9', border: '1px solid #00BFA655', color: '#00a892', padding: '12px 20px', borderRadius: 8, fontSize: 13, fontWeight: 500, zIndex: 9999, boxShadow: '0 4px 16px rgba(0,0,0,0.1)' }}>
          ✓ {toast}
        </div>
      )}
    </div>
  )
}
