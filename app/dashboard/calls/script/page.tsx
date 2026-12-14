'use client'

import { useEffect, useState, type CSSProperties } from 'react'
import CallsHeader from '@/components/CallsHeader'
import { getAuthHeaders } from '@/lib/auth'
import { DEFAULT_SALES_SCRIPT, type SalesScriptContent } from '@/lib/salesScript'

export default function ScriptEditorPage() {
  const [content, setContent] = useState<SalesScriptContent>(DEFAULT_SALES_SCRIPT)
  const [name, setName] = useState('Default')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    ;(async () => {
      const headers = await getAuthHeaders()
      const res = await fetch('/api/scripts', { headers, cache: 'no-store' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(body.error || 'Could not load the script. Run migration 024.')
        return
      }
      setName(body.name || 'Default')
      if (body.content) setContent(body.content)
    })()
  }, [])

  const save = async () => {
    setSaving(true)
    setNotice('')
    setError('')
    try {
      const headers = await getAuthHeaders()
      const res = await fetch('/api/scripts', {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, content }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(body.error || 'Save failed')
        return
      }
      setNotice('Script saved')
    } finally {
      setSaving(false)
    }
  }

  const setDiscovery = (index: number, field: 'label' | 'detail', value: string) => {
    setContent((current) => {
      const discovery = current.discovery.map((item, i) => i === index ? { ...item, [field]: value } : item)
      return { ...current, discovery }
    })
  }
  const setObjection = (index: number, field: 'label' | 'response', value: string) => {
    setContent((current) => {
      const objections = current.objections.map((item, i) => i === index ? { ...item, [field]: value } : item)
      return { ...current, objections }
    })
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f8f9fb', color: '#0B2540', fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <CallsHeader title="Sales script" current="script" />
      <main style={{ maxWidth: 760, margin: '0 auto', padding: '16px 16px 64px' }}>
        <p style={{ color: '#64748b' }}>The opener stays on each contact. Everything else here is the shared script Austin can edit.</p>
        {error && <div style={{ background: '#fef2f2', color: '#b91c1c', padding: 12, borderRadius: 8 }}>{error}</div>}
        {notice && <div style={{ background: 'rgba(0,191,166,0.12)', padding: 12, borderRadius: 8 }}>{notice}</div>}
        <label style={lbl}>Name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} style={inp} />
        <label style={lbl}>Positioning</label>
        <textarea value={content.positioning} onChange={(e) => setContent({ ...content, positioning: e.target.value })} style={area} />
        <label style={lbl}>Proof</label>
        <textarea value={content.proof} onChange={(e) => setContent({ ...content, proof: e.target.value })} style={area} />
        <h2 style={{ fontSize: 16 }}>Discovery</h2>
        {content.discovery.map((item, index) => (
          <div key={item.id} style={{ marginBottom: 8 }}>
            <input value={item.label} onChange={(e) => setDiscovery(index, 'label', e.target.value)} style={inp} />
            <input value={item.detail || ''} onChange={(e) => setDiscovery(index, 'detail', e.target.value)} style={inp} />
          </div>
        ))}
        <h2 style={{ fontSize: 16 }}>Objections</h2>
        {content.objections.map((item, index) => (
          <div key={item.id} style={{ marginBottom: 8 }}>
            <input value={item.label} onChange={(e) => setObjection(index, 'label', e.target.value)} style={inp} />
            <textarea value={item.response} onChange={(e) => setObjection(index, 'response', e.target.value)} style={area} />
          </div>
        ))}
        <h2 style={{ fontSize: 16 }}>Close</h2>
        {content.close.map((item, index) => (
          <input key={item.id} value={item.label} onChange={(e) => {
            const close = content.close.map((point, i) => i === index ? { ...point, label: e.target.value } : point)
            setContent({ ...content, close })
          }} style={inp} />
        ))}
        <button type="button" disabled={saving} onClick={save} style={{ background: '#00BFA6', color: '#fff', border: 'none', borderRadius: 8, minHeight: 44, padding: '0 16px', fontWeight: 700, cursor: 'pointer' }}>
          {saving ? 'Saving…' : 'Save script'}
        </button>
      </main>
    </div>
  )
}

const lbl: CSSProperties = { display: 'block', fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#94a3b8', margin: '12px 0 4px' }
const inp: CSSProperties = { width: '100%', boxSizing: 'border-box', minHeight: 40, border: '1px solid #e8ecf0', borderRadius: 8, padding: '8px 10px', marginBottom: 6, font: 'inherit' }
const area: CSSProperties = { ...inp, minHeight: 80 }
