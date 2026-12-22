'use client'

import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Contract } from '@/lib/types'
import {
  BedroomType,
  QuotePricingLine,
  QuoteSchedule,
  calculateQuote,
  defaultSchedule,
  formatCad,
  formatNumber,
  hasTenderSchedule,
  nextLineId,
  syncForecastMonths,
} from '@/lib/quoteSchedule'

interface Props {
  contract: Contract
  onUpdate: (id: string, patch: Partial<Contract>, auditMsg?: string) => Promise<void>
  onRefresh: () => Promise<void>
  showToast: (msg: string, type?: string) => void
}

const card: CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e8ecf0',
  borderRadius: 10,
  padding: 22,
  marginBottom: 14,
  boxShadow: '0 1px 4px rgba(11,37,64,0.05)',
}
const lbl: CSSProperties = {
  fontFamily: 'IBM Plex Mono, monospace',
  fontSize: 10,
  letterSpacing: '0.14em',
  textTransform: 'uppercase',
  color: '#94a3b8',
  marginBottom: 5,
}
const inp: CSSProperties = {
  background: '#f8f9fb',
  border: '1px solid #e8ecf0',
  borderRadius: 7,
  padding: '8px 10px',
  color: '#0B2540',
  fontSize: 13,
  width: '100%',
}
const btn: CSSProperties = {
  border: 'none',
  borderRadius: 7,
  cursor: 'pointer',
  fontFamily: 'IBM Plex Mono, monospace',
  fontSize: 12,
  padding: '10px 16px',
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div style={lbl}>{label}</div>
      {children}
    </div>
  )
}

export default function QuoteBuilder({ contract: c, onUpdate, onRefresh, showToast }: Props) {
  const legacyOnly = !hasTenderSchedule(c.quote_schedule) && !!c.price_per_unit
  const [schedule, setSchedule] = useState<QuoteSchedule>(() =>
    hasTenderSchedule(c.quote_schedule) ? c.quote_schedule : defaultSchedule(c as any)
  )
  const [saving, setSaving] = useState(false)
  const [sending, setSending] = useState(false)
  const calc = useMemo(() => calculateQuote(syncForecastMonths(schedule)), [schedule])

  const patchSchedule = (patch: Partial<QuoteSchedule>) => {
    setSchedule(prev => syncForecastMonths({ ...prev, ...patch }))
  }

  const updateLine = (index: number, patch: Partial<QuotePricingLine>) => {
    setSchedule(prev => {
      const lines = prev.lines.map((line, i) => {
        if (i !== index) return line
        const next = { ...line, ...patch }
        if (patch.type && !patch.nightlyRate) next.nightlyRate = prev.rates[patch.type] || next.nightlyRate
        return next
      })
      return syncForecastMonths({ ...prev, lines })
    })
  }

  const saveQuote = async () => {
    const next = syncForecastMonths(schedule)
    const computed = calculateQuote(next)
    if (!next.lines.length || computed.preTaxTotal <= 0) {
      showToast('Add pricing lines and nightly rates before saving', 'error')
      return
    }
    setSaving(true)
    const months = Math.max(1, computed.periodMonths)
    const monthlyRate = computed.peakUnits
      ? Math.round(computed.preTaxTotal / computed.peakUnits / months)
      : 0
    await onUpdate(c.id, {
      quote_schedule: next,
      price_per_unit: monthlyRate || next.rates['1bed'] || next.rates['2bed'] || 1,
      units: computed.peakUnits || c.units,
      start_date: computed.periodStart,
      end_date: computed.periodEnd,
      hotel_comparable_rate: next.hotelMean || 0,
      payment_schedule: 'Monthly calendar-night billing',
    } as any, 'Tender quote saved')
    showToast('Quote saved — offer and quote PDFs are ready to download')
    await onRefresh()
    setSaving(false)
  }

  const sendQuote = async () => {
    setSending(true)
    await saveQuote()
    await onUpdate(c.id, { stage: 1 } as any, 'Quote sent to client')
    showToast('Quote sent to client')
    await onRefresh()
    setSending(false)
  }

  return (
    <div>
      <div style={{ ...card, borderLeft: '3px solid #0B3A5B' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 700, color: '#0B2540', marginBottom: 4 }}>Offer first, quote second</div>
            <div style={{ fontSize: 13, color: '#64748b', lineHeight: 1.5 }}>
              Download the workforce housing offer for this client and project, then build the tender quote from the labour curve.
              Nothing is emailed from these download buttons.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button style={{ ...btn, background: '#0B3A5B', color: '#fff' }} onClick={() => window.open(`/api/contracts/${c.id}/offer-pdf`, '_blank')}>
              Download Offer PDF
            </button>
            <button
              style={{ ...btn, background: '#fff', color: '#0B3A5B', border: '1px solid #0B3A5B' }}
              onClick={() => window.open(`/api/contracts/${c.id}/quote-pdf`, '_blank')}
              disabled={!hasTenderSchedule(c.quote_schedule) && !c.price_per_unit}
            >
              Download Quote PDF
            </button>
          </div>
        </div>
        {legacyOnly && (
          <div style={{ marginTop: 12, padding: 12, background: '#f8f9fb', borderRadius: 8, fontSize: 12, color: '#64748b' }}>
            This contract still has a monthly-rate quote. Saving the tender schedule below switches future PDFs to the new calendar-night format.
            Existing contracts keep working until you save.
          </div>
        )}
      </div>

      <div style={card}>
        <div style={{ fontWeight: 700, color: '#0B2540', marginBottom: 14 }}>Document and client</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
          <Field label="Quote number"><input style={inp} value={schedule.quoteNumber} onChange={e => patchSchedule({ quoteNumber: e.target.value })} /></Field>
          <Field label="Quote date"><input style={inp} type="date" value={schedule.quoteDate} onChange={e => patchSchedule({ quoteDate: e.target.value })} /></Field>
          <Field label="Validity (days)"><input style={inp} type="number" value={schedule.validityDays} onChange={e => patchSchedule({ validityDays: Number(e.target.value) || 60 })} /></Field>
          <Field label="Project name"><input style={inp} value={schedule.projectName} onChange={e => patchSchedule({ projectName: e.target.value, subtitle: `${e.target.value} · Housing Proposal for Tender Pricing` })} /></Field>
          <Field label="Location"><input style={inp} value={schedule.location} onChange={e => patchSchedule({ location: e.target.value })} /></Field>
          <Field label="Document label"><input style={inp} value={schedule.documentLabel} onChange={e => patchSchedule({ documentLabel: e.target.value })} /></Field>
          <Field label="Client"><input style={inp} value={schedule.client.name} onChange={e => patchSchedule({ client: { ...schedule.client, name: e.target.value } })} /></Field>
          <Field label="Attention"><input style={inp} value={schedule.client.attention} onChange={e => patchSchedule({ client: { ...schedule.client, attention: e.target.value } })} /></Field>
          <Field label="Client email"><input style={inp} value={schedule.client.email} onChange={e => patchSchedule({ client: { ...schedule.client, email: e.target.value } })} /></Field>
          <Field label="Address label"><input style={inp} value={schedule.client.addressLabel} onChange={e => patchSchedule({ client: { ...schedule.client, addressLabel: e.target.value } })} /></Field>
          <Field label="Address line 1"><input style={inp} value={schedule.client.addressLine1} onChange={e => patchSchedule({ client: { ...schedule.client, addressLine1: e.target.value } })} /></Field>
          <Field label="Address line 2"><input style={inp} value={schedule.client.addressLine2} onChange={e => patchSchedule({ client: { ...schedule.client, addressLine2: e.target.value } })} /></Field>
        </div>
      </div>

      <div style={card}>
        <div style={{ fontWeight: 700, color: '#0B2540', marginBottom: 14 }}>Nightly unit rates</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12 }}>
          <Field label="One-bedroom CAD / night">
            <input style={inp} type="number" value={schedule.rates['1bed'] || ''} onChange={e => {
              const rate = Number(e.target.value) || 0
              setSchedule(prev => syncForecastMonths({
                ...prev,
                rates: { ...prev.rates, '1bed': rate },
                lines: prev.lines.map(line => line.type === '1bed' ? { ...line, nightlyRate: rate } : line),
              }))
            }} />
          </Field>
          <Field label="Two-bedroom CAD / night">
            <input style={inp} type="number" value={schedule.rates['2bed'] || ''} onChange={e => {
              const rate = Number(e.target.value) || 0
              setSchedule(prev => syncForecastMonths({
                ...prev,
                rates: { ...prev.rates, '2bed': rate },
                lines: prev.lines.map(line => line.type === '2bed' ? { ...line, nightlyRate: rate } : line),
              }))
            }} />
          </Field>
          <Field label="GST rate"><input style={inp} type="number" step="0.01" value={schedule.gstRate} onChange={e => patchSchedule({ gstRate: Number(e.target.value) || 0 })} /></Field>
          <Field label="Advance %"><input style={inp} type="number" step="0.01" value={schedule.advancePercent} onChange={e => patchSchedule({ advancePercent: Number(e.target.value) || 0 })} /></Field>
        </div>
      </div>

      <div style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ fontWeight: 700, color: '#0B2540' }}>Accommodation schedule</div>
          <button style={{ ...btn, background: '#fff', border: '1px solid #e8ecf0', color: '#0B2540' }} onClick={() => {
            const type: BedroomType = '1bed'
            setSchedule(prev => syncForecastMonths({
              ...prev,
              lines: [...prev.lines, {
                id: nextLineId(prev.lines),
                group: prev.lines[prev.lines.length - 1]?.group || 'Core',
                type,
                units: 1,
                nightlyRate: prev.rates[type] || 0,
                start: prev.lines[0]?.start || c.start_date,
                billingEnds: prev.lines[0]?.billingEnds || c.end_date,
              }],
            }))
          }}>+ Add line</button>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ textAlign: 'left', color: '#94a3b8', fontFamily: 'IBM Plex Mono, monospace', fontSize: 10 }}>
                {['Line', 'Group', 'Type', 'Units', 'Rate', 'Start', 'Billing ends', 'Days', 'Total', ''].map(h => <th key={h} style={{ padding: '6px 4px' }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {schedule.lines.map((line, i) => {
                const computed = calc.lines[i]
                return (
                  <tr key={line.id}>
                    <td style={{ padding: 4 }}>{line.id}</td>
                    <td style={{ padding: 4 }}><input style={inp} value={line.group} onChange={e => updateLine(i, { group: e.target.value })} /></td>
                    <td style={{ padding: 4 }}>
                      <select style={inp} value={line.type} onChange={e => updateLine(i, { type: e.target.value as BedroomType })}>
                        <option value="1bed">1 bed</option>
                        <option value="2bed">2 bed</option>
                      </select>
                    </td>
                    <td style={{ padding: 4 }}><input style={inp} type="number" value={line.units} onChange={e => updateLine(i, { units: Number(e.target.value) || 0 })} /></td>
                    <td style={{ padding: 4 }}><input style={inp} type="number" value={line.nightlyRate} onChange={e => updateLine(i, { nightlyRate: Number(e.target.value) || 0 })} /></td>
                    <td style={{ padding: 4 }}><input style={inp} type="date" value={line.start} onChange={e => updateLine(i, { start: e.target.value })} /></td>
                    <td style={{ padding: 4 }}><input style={inp} type="date" value={line.billingEnds} onChange={e => updateLine(i, { billingEnds: e.target.value })} /></td>
                    <td style={{ padding: 4 }}>{computed?.days ?? 0}</td>
                    <td style={{ padding: 4 }}>{formatCad(computed?.lineTotal || 0)}</td>
                    <td style={{ padding: 4 }}>
                      <button style={{ background: 'none', border: 'none', color: '#e74c3c', cursor: 'pointer' }} onClick={() => setSchedule(prev => syncForecastMonths({ ...prev, lines: prev.lines.filter((_, idx) => idx !== i) }))}>✕</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div style={card}>
        <div style={{ fontWeight: 700, color: '#0B2540', marginBottom: 12 }}>Monthly forecast staff</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
          {calc.monthly.map(row => (
            <Field key={row.month} label={row.label}>
              <input
                style={inp}
                type="number"
                value={row.forecastStaff || ''}
                onChange={e => {
                  const forecastStaff = Number(e.target.value) || 0
                  setSchedule(prev => ({
                    ...prev,
                    monthlyForecast: prev.monthlyForecast.map(item => item.month === row.month ? { ...item, forecastStaff } : item),
                  }))
                }}
              />
            </Field>
          ))}
        </div>
      </div>

      <div style={card}>
        <div style={{ fontWeight: 700, color: '#0B2540', marginBottom: 12 }}>Housing comparison inputs</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Retained hotel mean CAD / staff night"><input style={inp} type="number" value={schedule.hotelMean || ''} onChange={e => patchSchedule({ hotelMean: Number(e.target.value) || 0 })} /></Field>
          <Field label="LOA housing payout CAD / staff night"><input style={inp} type="number" value={schedule.loaPayout || ''} onChange={e => patchSchedule({ loaPayout: Number(e.target.value) || 0 })} /></Field>
          <Field label="Hotel snapshot note"><input style={inp} value={schedule.hotelSnapshotNote} onChange={e => patchSchedule({ hotelSnapshotNote: e.target.value })} /></Field>
          <Field label="LOA note"><input style={inp} value={schedule.loaNote} onChange={e => patchSchedule({ loaNote: e.target.value })} /></Field>
          <Field label="GST note"><input style={inp} value={schedule.gstNote} onChange={e => patchSchedule({ gstNote: e.target.value })} /></Field>
        </div>
      </div>

      <div style={{ ...card, background: '#f8f9fb', borderLeft: '3px solid #0B3A5B' }}>
        <div style={{ fontWeight: 700, color: '#0B2540', marginBottom: 12 }}>Live tender totals</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
          {[
            ['Pre-tax total', formatCad(calc.preTaxTotal)],
            ['Incl. GST', formatCad(calc.totalInclGst, true)],
            ['Peak units', String(calc.peakUnits)],
            ['Peak capacity', `${calc.peakCapacity} people`],
            ['Billed unit-nights', formatNumber(calc.billedUnitNights)],
            ['Staff nights', formatNumber(calc.forecastStaffNights)],
            ['All-in / staff night', formatCad(calc.allInPerStaffNight, true)],
            ['Scheduled advance', formatCad(calc.advanceTotal, true)],
          ].map(([label, value]) => (
            <div key={label} style={{ background: '#fff', borderRadius: 8, padding: 12 }}>
              <div style={lbl}>{label}</div>
              <div style={{ fontWeight: 700, color: '#0B3A5B' }}>{value}</div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button style={{ ...btn, background: '#fff', border: '1px solid #e8ecf0', color: '#0B2540' }} onClick={saveQuote} disabled={saving}>
          {saving ? 'Saving...' : 'Save Quote'}
        </button>
        <button style={{ ...btn, background: '#0B3A5B', color: '#fff' }} onClick={sendQuote} disabled={sending || saving}>
          {sending ? 'Sending...' : c.stage >= 1 ? 'Save and mark quote sent' : 'Send Quote to Client →'}
        </button>
      </div>
    </div>
  )
}
