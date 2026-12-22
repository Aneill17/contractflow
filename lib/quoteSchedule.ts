export type BedroomType = '1bed' | '2bed'

export interface QuotePricingLine {
  id: string
  group: string
  type: BedroomType
  units: number
  nightlyRate: number
  start: string
  billingEnds: string
}

export interface QuoteMonthForecast {
  month: string
  forecastStaff: number
}

export interface QuoteClientBlock {
  name: string
  attention: string
  email: string
  addressLabel: string
  addressLine1: string
  addressLine2: string
}

export interface QuoteSchedule {
  version: 2
  quoteNumber: string
  quoteDate: string
  validityDays: number
  documentLabel: string
  title: string
  subtitle: string
  projectName: string
  location: string
  client: QuoteClientBlock
  rates: Record<BedroomType, number>
  lines: QuotePricingLine[]
  monthlyForecast: QuoteMonthForecast[]
  gstRate: number
  gstNote: string
  advancePercent: number
  hotelMean: number
  loaPayout: number
  loaNote: string
  hotelSnapshotNote: string
  illustrativeHotelRates: number[]
  cleaningHourlyRate: number
  releaseNoticeDays: number
}

export interface CalculatedLine extends QuotePricingLine {
  days: number
  unitNights: number
  lineTotal: number
}

export interface MonthlyRow {
  month: string
  label: string
  days: number
  forecastStaff: number
  forecastStaffNights: number
  oneBed: number
  twoBed: number
  activatedUnits: number
  peopleCapacity: number
  monthlyCharge: number
  unitsByGroup: Record<string, number>
  capacityByGroup: Record<string, number>
}

export interface PhaseAdvance {
  index: number
  group: string
  plannedActivation: string
  newUnits: number
  oneBed: number
  twoBed: number
  mixLabel: string
  scheduledValuePreTax: number
  advanceInclGst: number
}

export interface BedroomRollup {
  type: BedroomType
  label: string
  peakUnits: number
  nightlyRate: number
  peoplePerUnit: number
  conditionalPerPerson: number
  billedUnitNights: number
  usableCapacityNights: number
  preTaxTotal: number
}

export interface ComparisonRow {
  label: string
  rate: number
  estimatedTotal: number
  savings: number
  savingsPct: number
}

export interface QuoteCalculation {
  lines: CalculatedLine[]
  groups: string[]
  periodStart: string
  periodEnd: string
  periodMonths: number
  monthly: MonthlyRow[]
  peakUnits: number
  peakOneBed: number
  peakTwoBed: number
  peakCapacity: number
  billedUnitNights: number
  preTaxTotal: number
  gstAmount: number
  totalInclGst: number
  advanceTotal: number
  balanceAfterAdvances: number
  exemptAdvanceTotal: number
  exemptBalance: number
  forecastStaffNights: number
  usableCapacityNights: number
  preTaxPerStaffNight: number
  allInPerStaffNight: number
  fullCapacityBenchmark: number
  occupancyPct: number
  bedroomRollup: BedroomRollup[]
  phases: PhaseAdvance[]
  comparisons: ComparisonRow[]
  validityUntil: string
}

export const PROVIDER = {
  name: 'Elias Range Stays',
  contact: 'Austin Neill',
  role: 'Managing Partner',
  address1: '103-1504 Scott Cres',
  address2: 'Squamish, BC V8B 1G7 · Canada',
  email: 'austin@eliasrangestays.ca',
  phone: '250-719-8085',
  website: 'eliasrangestays.ca',
}

const MS_DAY = 86400000

export function parseISODate(value: string): Date {
  const [y, m, d] = (value || '').split('-').map(Number)
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1))
}

export function toISODate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function addDays(iso: string, days: number): string {
  const date = parseISODate(iso)
  date.setUTCDate(date.getUTCDate() + days)
  return toISODate(date)
}

export function inclusiveDays(start: string, end: string): number {
  if (!start || !end) return 0
  const days = Math.round((parseISODate(end).getTime() - parseISODate(start).getTime()) / MS_DAY) + 1
  return Math.max(0, days)
}

export function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export function peoplePerUnit(type: BedroomType): number {
  return type === '2bed' ? 2 : 1
}

export function bedroomLabel(type: BedroomType): string {
  return type === '2bed' ? '2 bed' : '1 bed'
}

export function bedroomTitle(type: BedroomType): string {
  return type === '2bed' ? 'TWO-BEDROOM' : 'ONE-BEDROOM'
}

export function formatCad(n: number, cents = false): string {
  const value = cents ? roundMoney(n) : n
  return 'CAD ' + value.toLocaleString('en-CA', {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  })
}

export function formatCadRate(n: number): string {
  return 'CAD ' + n.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function formatNumber(n: number): string {
  return n.toLocaleString('en-CA')
}

export function formatQuoteDate(iso: string): string {
  if (!iso) return '—'
  return parseISODate(iso).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  })
}

export function formatShortDate(iso: string): string {
  if (!iso) return '—'
  return parseISODate(iso).toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).replace('Sept', 'Sep')
}

export function formatHeaderDate(iso: string): string {
  if (!iso) return '—'
  return parseISODate(iso).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  })
}

export function formatMonthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', {
    month: 'short', year: 'numeric', timeZone: 'UTC',
  })
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7)
}

export function monthStart(month: string): string {
  return `${month}-01`
}

export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return toISODate(new Date(Date.UTC(y, m, 0)))
}

export function eachMonth(start: string, end: string): string[] {
  if (!start || !end) return []
  const months: string[] = []
  let cursor = monthKey(start)
  const last = monthKey(end)
  while (cursor <= last) {
    months.push(cursor)
    const [y, m] = cursor.split('-').map(Number)
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
    cursor = next
  }
  return months
}

export function overlapDays(aStart: string, aEnd: string, bStart: string, bEnd: string): number {
  const start = aStart > bStart ? aStart : bStart
  const end = aEnd < bEnd ? aEnd : bEnd
  return inclusiveDays(start, end)
}

export function lineIsActiveOn(line: QuotePricingLine, day: string): boolean {
  return line.start <= day && day <= line.billingEnds && line.units > 0
}

export function hasTenderSchedule(schedule: unknown): schedule is QuoteSchedule {
  if (!schedule || typeof schedule !== 'object') return false
  const value = schedule as QuoteSchedule
  return value.version === 2 && Array.isArray(value.lines) && value.lines.length > 0
}

export function emptyClient(contract?: {
  client_name?: string
  contact_name?: string
  contact_email?: string
}): QuoteClientBlock {
  return {
    name: contract?.client_name || '',
    attention: contract?.contact_name || '',
    email: contract?.contact_email || '',
    addressLabel: 'Corporate head office',
    addressLine1: '',
    addressLine2: '',
  }
}

export function defaultSchedule(contract: {
  reference?: string
  client_name?: string
  contact_name?: string
  contact_email?: string
  location?: string
  units?: number
  start_date?: string
  end_date?: string
  num_staff?: number
  hotel_comparable_rate?: number
  current_housing_rate?: number
}): QuoteSchedule {
  const today = new Date()
  const quoteDate = toISODate(new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())))
  const start = contract.start_date || quoteDate
  const end = contract.end_date || addDays(start, 364)
  const units = Math.max(1, contract.units || 1)
  const staff = contract.num_staff || units
  const months = eachMonth(start, end)
  return {
    version: 2,
    quoteNumber: contract.reference || '',
    quoteDate,
    validityDays: 60,
    documentLabel: 'TENDER PRICING',
    title: 'Workforce Housing Quote for Tender Pricing',
    subtitle: `${contract.location || 'Project location'} · Housing Proposal for Tender Pricing`,
    projectName: contract.location || '',
    location: contract.location || '',
    client: emptyClient(contract),
    rates: { '1bed': 0, '2bed': 0 },
    lines: [{
      id: 'L01',
      group: 'Core',
      type: '1bed',
      units,
      nightlyRate: 0,
      start,
      billingEnds: end,
    }],
    monthlyForecast: months.map(month => ({ month, forecastStaff: staff })),
    gstRate: 0.05,
    gstNote: 'GST is provisionally allowed at 5%. Final tax treatment must be confirmed. Qualifying exempt treatment would reduce the accommodation total and advance as shown.',
    advancePercent: 0.10,
    hotelMean: contract.hotel_comparable_rate || 0,
    loaPayout: contract.current_housing_rate || 0,
    loaNote: '',
    hotelSnapshotNote: '',
    illustrativeHotelRates: [160, 180],
    cleaningHourlyRate: 50,
    releaseNoticeDays: 30,
  }
}

export function syncForecastMonths(schedule: QuoteSchedule): QuoteSchedule {
  const calc = calculateQuote(schedule)
  const existing = new Map(schedule.monthlyForecast.map(row => [row.month, row.forecastStaff]))
  const months = eachMonth(calc.periodStart, calc.periodEnd)
  return {
    ...schedule,
    monthlyForecast: months.map(month => ({
      month,
      forecastStaff: existing.get(month) ?? 0,
    })),
  }
}

export function nextLineId(lines: QuotePricingLine[]): string {
  const max = lines.reduce((n, line) => {
    const match = /^L(\d+)$/.exec(line.id)
    return match ? Math.max(n, Number(match[1])) : n
  }, 0)
  return `L${String(max + 1).padStart(2, '0')}`
}

function uniqueGroups(lines: QuotePricingLine[]): string[] {
  const groups: string[] = []
  for (const line of lines) {
    const group = line.group || 'Core'
    if (!groups.includes(group)) groups.push(group)
  }
  return groups
}

export function calculateQuote(schedule: QuoteSchedule): QuoteCalculation {
  const lines: CalculatedLine[] = (schedule.lines || []).map(line => {
    const days = inclusiveDays(line.start, line.billingEnds)
    const units = Number(line.units) || 0
    const rate = Number(line.nightlyRate) || 0
    const unitNights = units * days
    return {
      ...line,
      units,
      nightlyRate: rate,
      days,
      unitNights,
      lineTotal: units * rate * days,
    }
  })

  const starts = lines.map(l => l.start).filter(Boolean).sort()
  const ends = lines.map(l => l.billingEnds).filter(Boolean).sort()
  const periodStart = starts[0] || schedule.quoteDate
  const periodEnd = ends[ends.length - 1] || schedule.quoteDate
  const groups = uniqueGroups(lines)
  const forecastMap = new Map((schedule.monthlyForecast || []).map(row => [row.month, Number(row.forecastStaff) || 0]))

  const monthly: MonthlyRow[] = eachMonth(periodStart, periodEnd).map(month => {
    const start = monthStart(month) < periodStart ? periodStart : monthStart(month)
    const end = monthEnd(month) > periodEnd ? periodEnd : monthEnd(month)
    const days = inclusiveDays(start, end)
    let oneBed = 0
    let twoBed = 0
    let monthlyCharge = 0
    const unitsByGroup: Record<string, number> = {}
    const capacityByGroup: Record<string, number> = {}
    for (const group of groups) {
      unitsByGroup[group] = 0
      capacityByGroup[group] = 0
    }
    for (const line of lines) {
      const overlap = overlapDays(line.start, line.billingEnds, start, end)
      if (overlap <= 0) continue
      monthlyCharge += line.units * line.nightlyRate * overlap
      if (line.type === '2bed') twoBed += line.units
      else oneBed += line.units
      const group = line.group || 'Core'
      unitsByGroup[group] = (unitsByGroup[group] || 0) + line.units
      capacityByGroup[group] = (capacityByGroup[group] || 0) + line.units * peoplePerUnit(line.type)
    }
    const forecastStaff = forecastMap.get(month) ?? 0
    return {
      month,
      label: formatMonthLabel(month),
      days,
      forecastStaff,
      forecastStaffNights: forecastStaff * days,
      oneBed,
      twoBed,
      activatedUnits: oneBed + twoBed,
      peopleCapacity: oneBed * 1 + twoBed * 2,
      monthlyCharge,
      unitsByGroup,
      capacityByGroup,
    }
  })

  let peakUnits = 0
  let peakOneBed = 0
  let peakTwoBed = 0
  let peakCapacity = 0
  if (periodStart && periodEnd && periodStart <= periodEnd) {
    let cursor = periodStart
    while (cursor <= periodEnd) {
      let oneBed = 0
      let twoBed = 0
      for (const line of lines) {
        if (!lineIsActiveOn(line, cursor)) continue
        if (line.type === '2bed') twoBed += line.units
        else oneBed += line.units
      }
      const units = oneBed + twoBed
      const capacity = oneBed + twoBed * 2
      if (units > peakUnits) {
        peakUnits = units
        peakOneBed = oneBed
        peakTwoBed = twoBed
      }
      if (capacity > peakCapacity) peakCapacity = capacity
      cursor = addDays(cursor, 1)
    }
  }

  const billedUnitNights = lines.reduce((sum, line) => sum + line.unitNights, 0)
  const preTaxTotal = lines.reduce((sum, line) => sum + line.lineTotal, 0)
  const gstRate = Number(schedule.gstRate) || 0
  const gstAmount = roundMoney(preTaxTotal * gstRate)
  const totalInclGst = roundMoney(preTaxTotal + gstAmount)
  const advancePercent = Number(schedule.advancePercent) || 0
  const advanceTotal = roundMoney(totalInclGst * advancePercent)
  const balanceAfterAdvances = roundMoney(totalInclGst - advanceTotal)
  const exemptAdvanceTotal = roundMoney(preTaxTotal * advancePercent)
  const exemptBalance = roundMoney(preTaxTotal - exemptAdvanceTotal)
  const forecastStaffNights = monthly.reduce((sum, row) => sum + row.forecastStaffNights, 0)
  const usableCapacityNights = monthly.reduce((sum, row) => sum + row.peopleCapacity * row.days, 0)
  const preTaxPerStaffNight = forecastStaffNights ? preTaxTotal / forecastStaffNights : 0
  const allInPerStaffNight = forecastStaffNights ? totalInclGst / forecastStaffNights : 0
  const fullCapacityBenchmark = usableCapacityNights ? preTaxTotal / usableCapacityNights : 0
  const occupancyPct = usableCapacityNights ? (forecastStaffNights / usableCapacityNights) * 100 : 0

  const bedroomRollup: BedroomRollup[] = (['1bed', '2bed'] as BedroomType[]).map(type => {
    const typed = lines.filter(line => line.type === type)
    const billed = typed.reduce((sum, line) => sum + line.unitNights, 0)
    const people = peoplePerUnit(type)
    const rate = Number(schedule.rates?.[type]) || typed[0]?.nightlyRate || 0
    return {
      type,
      label: type === '2bed' ? 'Two-bedroom' : 'One-bedroom',
      peakUnits: type === '2bed' ? peakTwoBed : peakOneBed,
      nightlyRate: rate,
      peoplePerUnit: people,
      conditionalPerPerson: people ? rate / people : 0,
      billedUnitNights: billed,
      usableCapacityNights: billed * people,
      preTaxTotal: typed.reduce((sum, line) => sum + line.lineTotal, 0),
    }
  }).filter(row => row.peakUnits > 0 || row.billedUnitNights > 0 || row.nightlyRate > 0)

  const phases: PhaseAdvance[] = groups.map((group, index) => {
    const groupLines = lines.filter(line => (line.group || 'Core') === group)
    const oneBed = groupLines.filter(l => l.type === '1bed').reduce((s, l) => s + l.units, 0)
    const twoBed = groupLines.filter(l => l.type === '2bed').reduce((s, l) => s + l.units, 0)
    const plannedActivation = groupLines.map(l => l.start).sort()[0] || periodStart
    const scheduledValuePreTax = groupLines.reduce((s, l) => s + l.lineTotal, 0)
    return {
      index: index + 1,
      group,
      plannedActivation,
      newUnits: oneBed + twoBed,
      oneBed,
      twoBed,
      mixLabel: `${oneBed + twoBed} · ${oneBed} one-bed / ${twoBed} two-bed`,
      scheduledValuePreTax,
      advanceInclGst: roundMoney(scheduledValuePreTax * advancePercent * (1 + gstRate)),
    }
  })

  if (phases.length > 0) {
    const allocated = phases.slice(0, -1).reduce((sum, phase) => sum + phase.advanceInclGst, 0)
    phases[phases.length - 1].advanceInclGst = roundMoney(advanceTotal - allocated)
  }

  const comparisonRates: Array<{ label: string; rate: number }> = []
  if (schedule.hotelMean) comparisonRates.push({ label: 'Retained hotel mean · all-in', rate: schedule.hotelMean })
  if (schedule.loaPayout) comparisonRates.push({ label: 'LOA housing payout · client input', rate: schedule.loaPayout })
  for (const rate of schedule.illustrativeHotelRates || []) {
    if (rate) comparisonRates.push({ label: 'Illustrative hotel scenario · all-in', rate })
  }
  const comparisons: ComparisonRow[] = comparisonRates.map(row => {
    const estimatedTotal = roundMoney(row.rate * forecastStaffNights)
    const savings = roundMoney(estimatedTotal - totalInclGst)
    const savingsPct = estimatedTotal ? (savings / estimatedTotal) * 100 : 0
    return { ...row, estimatedTotal, savings, savingsPct }
  })

  const validityDays = Number(schedule.validityDays) || 60
  return {
    lines,
    groups,
    periodStart,
    periodEnd,
    periodMonths: monthly.length,
    monthly,
    peakUnits,
    peakOneBed,
    peakTwoBed,
    peakCapacity,
    billedUnitNights,
    preTaxTotal,
    gstAmount,
    totalInclGst,
    advanceTotal,
    balanceAfterAdvances,
    exemptAdvanceTotal,
    exemptBalance,
    forecastStaffNights,
    usableCapacityNights,
    preTaxPerStaffNight,
    allInPerStaffNight,
    fullCapacityBenchmark,
    occupancyPct,
    bedroomRollup,
    phases,
    comparisons,
    validityUntil: addDays(schedule.quoteDate, validityDays),
  }
}

export function schedulePreTaxTotal(schedule: unknown): number | null {
  if (!hasTenderSchedule(schedule)) return null
  return calculateQuote(schedule).preTaxTotal
}
