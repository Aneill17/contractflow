export interface ScriptPoint {
  id: string
  label: string
  detail?: string
}

export interface ScriptObjection {
  id: string
  label: string
  response: string
}

export interface SalesScriptContent {
  positioning: string
  proof: string
  discovery: ScriptPoint[]
  objections: ScriptObjection[]
  close: ScriptPoint[]
}

export interface SalesScript {
  id: string | null
  name: string
  content: SalesScriptContent
}

export const DEFAULT_SALES_SCRIPT: SalesScriptContent = {
  positioning:
    'Elias Range Stays is one point of contact for crew housing, so the project manager and the team spend less time managing housing and stay focused on the build. Do not lead with cost savings. Cost is often a pass-through.',
  proof: "Maxwell Floors' crew on the Cowichan District Hospital project.",
  discovery: [
    { id: 'crew_size', label: 'Crew size and labour curve', detail: 'How many people, and how does that ramp?' },
    { id: 'dates', label: 'Start date and duration', detail: 'When do they mobilize, and for how long?' },
    { id: 'current_housing', label: 'Where crews stay now and who books it', detail: 'Hotels, rentals, or per diem — and who is stuck booking it?' },
    { id: 'pain', label: 'Pain points', detail: 'Time spent, last-minute changes, and quality of the rooms.' },
    { id: 'decision', label: 'Who decides and who pays', detail: 'GC versus the trade. Per diem versus housing provided.' },
    { id: 'other_trades', label: 'Other trades who need housing', detail: 'Who else on this project is still scrambling for rooms?' },
  ],
  objections: [
    {
      id: 'cleaning',
      label: 'Cleaning / damage',
      response: 'We deal with turnover and damage with the landlord, so supers are not chasing units. One contact, not a group text.',
    },
    {
      id: 'headcount',
      label: 'Headcount volatility',
      response: 'Crew counts move. We plan around the labour curve and adjust rooms as the job ramps, instead of you rebooking every week.',
    },
    {
      id: 'payment',
      label: 'Payment terms',
      response: 'Housing is often a pass-through. We line billing up with how the job already pays for rooms, whether that is the GC or the trade.',
    },
    {
      id: 'union',
      label: 'Union staff',
      response: 'We house the crew you are already bringing. We are the lodging desk, not a labour broker.',
    },
  ],
  close: [
    { id: 'book_meeting', label: 'Book a discovery call or meeting' },
    { id: 'case_study', label: 'Send the case study' },
    { id: 'intros', label: 'Get intros to other trades' },
  ],
}

export interface ChecklistItem {
  id: string
  group: 'positioning' | 'proof' | 'discovery' | 'objection' | 'close'
  label: string
  detail?: string
}

export function checklistItems(script: SalesScriptContent): ChecklistItem[] {
  return [
    { id: 'positioning', group: 'positioning', label: 'Positioning', detail: script.positioning },
    { id: 'proof', group: 'proof', label: 'Proof', detail: script.proof },
    ...script.discovery.map((item) => ({ id: item.id, group: 'discovery' as const, label: item.label, detail: item.detail })),
    ...script.objections.map((item) => ({ id: item.id, group: 'objection' as const, label: item.label, detail: item.response })),
    ...script.close.map((item) => ({ id: item.id, group: 'close' as const, label: item.label })),
  ]
}

export function normalizeScript(value: unknown): SalesScriptContent | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Partial<SalesScriptContent>
  if (typeof raw.positioning !== 'string' || typeof raw.proof !== 'string') return null
  if (!Array.isArray(raw.discovery) || !Array.isArray(raw.objections) || !Array.isArray(raw.close)) return null
  const discovery = raw.discovery
    .filter((item): item is ScriptPoint => !!item && typeof item.id === 'string' && typeof item.label === 'string')
    .map((item) => ({ id: item.id.trim(), label: item.label.trim(), detail: item.detail?.trim() || '' }))
    .filter((item) => item.id && item.label)
  const objections = raw.objections
    .filter((item): item is ScriptObjection => !!item && typeof item.id === 'string' && typeof item.label === 'string' && typeof item.response === 'string')
    .map((item) => ({ id: item.id.trim(), label: item.label.trim(), response: item.response.trim() }))
    .filter((item) => item.id && item.label)
  const close = raw.close
    .filter((item): item is ScriptPoint => !!item && typeof item.id === 'string' && typeof item.label === 'string')
    .map((item) => ({ id: item.id.trim(), label: item.label.trim() }))
    .filter((item) => item.id && item.label)
  if (!discovery.length || !objections.length || !close.length) return null
  return {
    positioning: raw.positioning.trim(),
    proof: raw.proof.trim(),
    discovery,
    objections,
    close,
  }
}
