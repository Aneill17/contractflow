import { escapeHtml } from './htmlEscape'
import {
  PROVIDER,
  QuoteCalculation,
  QuoteSchedule,
  bedroomLabel,
  bedroomTitle,
  calculateQuote,
  formatCad,
  formatCadRate,
  formatHeaderDate,
  formatMonthLabel,
  formatNumber,
  formatQuoteDate,
  formatShortDate,
} from './quoteSchedule'

const NAVY = '#0B3A5B'
const PHASE_COLORS = ['#0B3A5B', '#2B7199', '#5F8950', '#8A97A3', '#1C4532', '#A6CBEB']

function money(n: number, cents = false) {
  return formatCad(n, cents)
}

function header(schedule: QuoteSchedule, page: number, pages: number) {
  return `
    <div class="hdr">
      <div>
        <div class="brand">ELIAS RANGE STAYS</div>
        <div class="brand-sub">PROJECT HOUSING</div>
      </div>
      <div class="hdr-right">
        <div class="doc-label">${escapeHtml(schedule.documentLabel || 'TENDER PRICING')}</div>
        <div class="doc-meta">${escapeHtml(schedule.quoteNumber)} · ${escapeHtml(formatHeaderDate(schedule.quoteDate))}</div>
      </div>
    </div>
    <div class="rule"></div>
    <div class="pg">${page} / ${pages}</div>
  `
}

function footer() {
  return `<div class="ftr">Elias Range Stays · ${PROVIDER.email} · ${PROVIDER.phone} · ${PROVIDER.website}</div>`
}

function pageWrap(schedule: QuoteSchedule, page: number, pages: number, body: string) {
  return `<section class="page">${header(schedule, page, pages)}${body}${footer()}</section>`
}

function lineRows(calc: QuoteCalculation, from: number, to: number) {
  return calc.lines.slice(from, to).map(line => `
    <tr>
      <td>${escapeHtml(line.id)}</td>
      <td>${escapeHtml(line.group)}</td>
      <td>${bedroomLabel(line.type)}</td>
      <td class="num">${line.units}</td>
      <td class="num">${money(line.nightlyRate)}</td>
      <td>${escapeHtml(formatShortDate(line.start))}</td>
      <td>${escapeHtml(formatShortDate(line.billingEnds))}</td>
      <td class="num">${formatNumber(line.days)}</td>
      <td class="num">${money(line.lineTotal)}</td>
    </tr>
  `).join('')
}

function scheduleTable(calc: QuoteCalculation, from: number, to: number, showTotal = false) {
  return `
    <table class="grid">
      <thead>
        <tr>
          <th>Line</th><th>Group</th><th>Type</th><th>Units</th>
          <th>CAD / night</th><th>Start</th><th>Billing ends</th>
          <th>Days / unit</th><th>Line total</th>
        </tr>
      </thead>
      <tbody>
        ${lineRows(calc, from, to)}
        ${showTotal ? `<tr class="total-row">
          <td colspan="7">ESTIMATED PRE-TAX ACCOMMODATION TOTAL · ${calc.lines.length} pricing lines</td>
          <td class="num">${formatNumber(calc.billedUnitNights)}</td>
          <td class="num">${money(calc.preTaxTotal)}</td>
        </tr>` : ''}
      </tbody>
    </table>
  `
}

function stackedChart(calc: QuoteCalculation, kind: 'capacity' | 'units') {
  const months = calc.monthly
  const groups = calc.groups
  const width = 980
  const height = 168
  const padL = 36
  const padR = 8
  const padT = 10
  const padB = 28
  const plotW = width - padL - padR
  const plotH = height - padT - padB
  const maxVal = Math.max(
    1,
    ...months.map(row => kind === 'capacity'
      ? Math.max(row.peopleCapacity, row.forecastStaff)
      : row.activatedUnits)
  )
  const niceMax = maxVal <= 50 ? 50
    : maxVal <= 100 ? 100
    : maxVal <= 150 ? 150
    : maxVal <= 200 ? 200
    : maxVal <= 250 ? 250
    : Math.ceil(maxVal / 50) * 50
  const barW = Math.max(8, (plotW / Math.max(months.length, 1)) * 0.62)
  const gap = plotW / Math.max(months.length, 1)

  const ticks = [0, 0.25, 0.5, 0.75, 1].map(p => Math.round(niceMax * p))
  const grid = ticks.map(tick => {
    const y = padT + plotH - (tick / niceMax) * plotH
    return `<line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="#E4EAF0" />
      <text x="${padL - 6}" y="${y + 3}" text-anchor="end" font-size="9" fill="#6B7C88">${tick}</text>`
  }).join('')

  const bars = months.map((row, i) => {
    const x = padL + i * gap + (gap - barW) / 2
    let y = padT + plotH
    const segs = groups.map((group, gi) => {
      const value = kind === 'capacity' ? (row.capacityByGroup[group] || 0) : (row.unitsByGroup[group] || 0)
      const h = (value / niceMax) * plotH
      y -= h
      return `<rect x="${x}" y="${y}" width="${barW}" height="${h}" fill="${PHASE_COLORS[gi % PHASE_COLORS.length]}" />`
    }).join('')
    const [mon, yr] = formatMonthLabel(row.month).split(' ')
    return `${segs}
      <text x="${x + barW / 2}" y="${height - 14}" text-anchor="middle" font-size="8" fill="#5B6B76">${mon}</text>
      <text x="${x + barW / 2}" y="${height - 4}" text-anchor="middle" font-size="8" fill="#5B6B76">${yr}</text>`
  }).join('')

  let line = ''
  if (kind === 'capacity') {
    const pts = months.map((row, i) => {
      const x = padL + i * gap + gap / 2
      const y = padT + plotH - (row.forecastStaff / niceMax) * plotH
      return `${x},${y}`
    }).join(' ')
    line = `<polyline fill="none" stroke="#0B3A5B" stroke-width="2" points="${pts}" />` +
      months.map((row, i) => {
        const x = padL + i * gap + gap / 2
        const y = padT + plotH - (row.forecastStaff / niceMax) * plotH
        return `<circle cx="${x}" cy="${y}" r="2.2" fill="#0B3A5B" />`
      }).join('')
  }

  const legend = [
    kind === 'capacity' ? `<span><i class="ln"></i>Estimated staff</span>` : '',
    ...groups.map((group, i) => `<span><i style="background:${PHASE_COLORS[i % PHASE_COLORS.length]}"></i>${escapeHtml(group)}</span>`),
  ].join('')

  return `
    <div class="chart-title">${kind === 'capacity' ? 'Housing capacity and estimated staffing' : 'Activated units — phased ramp-up and ramp-down'}</div>
    <div class="legend">${legend}</div>
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}">
      ${grid}
      ${bars}
      ${line}
      <text x="12" y="${padT + plotH / 2}" transform="rotate(-90 12 ${padT + plotH / 2})" text-anchor="middle" font-size="9" fill="#5B6B76">${kind === 'capacity' ? 'People / beds' : 'Units'}</text>
    </svg>
  `
}

function css() {
  return `
    @page { size: 11in 8.5in; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #1A242C; background: #fff; }
    .page { width: 11in; height: 8.5in; position: relative; overflow: hidden; padding: 0.34in 0.46in 0.38in; page-break-after: always; }
    .page:last-child { page-break-after: auto; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; }
    .brand { font-size: 18px; font-weight: 800; letter-spacing: 0.04em; color: ${NAVY}; }
    .brand-sub { font-size: 9px; letter-spacing: 0.22em; color: #7A8B97; margin-top: 2px; }
    .hdr-right { text-align: right; }
    .doc-label { font-size: 11px; font-weight: 700; letter-spacing: 0.12em; color: ${NAVY}; }
    .doc-meta { font-size: 10px; color: #5B6B76; margin-top: 3px; }
    .rule { height: 2px; background: ${NAVY}; margin: 8px 0 12px; }
    h1 { font-size: 22px; color: ${NAVY}; font-weight: 750; letter-spacing: -0.02em; }
    .sub { font-size: 12px; color: #5B6B76; margin: 3px 0 12px; }
    h2 { font-size: 18px; color: ${NAVY}; margin-bottom: 2px; }
    .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 10px; }
    .party { background: #EAF3F8; border-radius: 6px; padding: 10px 12px; min-height: 118px; }
    .kicker { font-size: 9px; letter-spacing: 0.12em; color: #5B6B76; font-weight: 700; margin-bottom: 4px; }
    .party-name { font-size: 15px; font-weight: 700; color: ${NAVY}; margin-bottom: 4px; }
    .party p { font-size: 11px; line-height: 1.45; color: #24323C; }
    .valid { display: flex; justify-content: space-between; background: #F4F7F9; border-radius: 4px; padding: 7px 12px; font-size: 11px; font-weight: 700; color: ${NAVY}; margin-bottom: 10px; }
    .rates { display: grid; grid-template-columns: 1fr 1fr 1.15fr; gap: 10px; margin-bottom: 12px; }
    .rate { background: #F4F8FB; border-radius: 6px; padding: 10px 12px; }
    .rate .amt { font-size: 22px; font-weight: 800; color: ${NAVY}; }
    .rate .unit { font-size: 11px; color: #5B6B76; }
    .rate.total { background: ${NAVY}; color: #fff; }
    .rate.total .kicker, .rate.total .amt, .rate.total .unit { color: #fff; }
    table.grid { width: 100%; border-collapse: collapse; font-size: 10px; }
    table.grid th { background: #D7E6F0; color: ${NAVY}; text-align: left; padding: 4px 6px; font-weight: 700; }
    table.grid td { padding: 3px 6px; border-bottom: 1px solid #E6EDF2; }
    table.compact { font-size: 9px; }
    table.compact th, table.compact td { padding: 2px 5px; }
    table.grid tr:nth-child(even) td { background: #F7FBFD; }
    table.grid .num { text-align: right; font-variant-numeric: tabular-nums; }
    table.grid .total-row td { background: #EAF3F8; font-weight: 800; color: ${NAVY}; border-bottom: none; }
    .notes { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 10px; }
    .notes h3 { font-size: 11px; color: ${NAVY}; margin-bottom: 3px; }
    .notes p { font-size: 10px; line-height: 1.4; color: #3A4A54; }
    .metrics { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; margin: 12px 0; }
    .metric { background: #EAF3F8; border-radius: 6px; padding: 10px 12px; }
    .metric.dark { background: ${NAVY}; color: #fff; }
    .metric .big { font-size: 22px; font-weight: 800; color: ${NAVY}; }
    .metric.dark .big, .metric.dark .kicker, .metric.dark p { color: #fff; }
    .metric p { font-size: 10px; color: #5B6B76; margin-top: 2px; }
    .fine { font-size: 10px; line-height: 1.4; color: #3A4A54; margin-top: 8px; }
    .chart-title { font-size: 12px; font-weight: 700; color: ${NAVY}; margin: 4px 0 2px; }
    .legend { display: flex; gap: 12px; font-size: 10px; color: #3A4A54; margin-bottom: 2px; }
    .legend i { display: inline-block; width: 9px; height: 9px; margin-right: 4px; vertical-align: -1px; }
    .legend i.ln { width: 14px; height: 0; border-top: 2px solid ${NAVY}; background: none; }
    .two { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 12px; }
    .page-tight h2 { font-size: 16px; }
    .page-tight .fine { font-size: 9px; }
    .page-tight table.grid { font-size: 9px; }
    .page-tight table.grid th, .page-tight table.grid td { padding: 2px 5px; }
    .box { background: #F4F8FB; border-radius: 6px; padding: 10px 12px; }
    .box h3 { font-size: 12px; color: ${NAVY}; margin-bottom: 4px; }
    .terms { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 14px; }
    .term { background: #F4F8FB; border-radius: 5px; padding: 8px 10px; }
    .term h3 { font-size: 11px; color: ${NAVY}; margin-bottom: 3px; }
    .term p { font-size: 9.5px; line-height: 1.38; color: #2C3A44; }
    .banner { background: ${NAVY}; color: #fff; border-radius: 5px; padding: 8px 12px; font-size: 11px; margin-top: 10px; }
    .ftr { position: absolute; left: 0.46in; right: 0.46in; bottom: 0.16in; font-size: 9px; color: #7A8B97; }
    .pg { position: absolute; right: 0.46in; bottom: 0.16in; font-size: 9px; color: #7A8B97; }
    .cta { display: inline-block; margin-top: 8px; background: ${NAVY}; color: #fff; padding: 7px 12px; border-radius: 4px; font-size: 11px; font-weight: 700; }
  `
}

function coverPage(schedule: QuoteSchedule, calc: QuoteCalculation, page: number, pages: number, lineEnd: number, split: boolean) {
  const rateCards = calc.bedroomRollup.map(row => `
    <div class="rate">
      <div class="kicker">${bedroomTitle(row.type)}</div>
      <div class="amt">${money(row.nightlyRate)} <span class="unit">/ unit / night</span></div>
    </div>
  `).join('')
  const client = schedule.client
  return pageWrap(schedule, page, pages, `
    <h1>${escapeHtml(schedule.title)}</h1>
    <div class="sub">${escapeHtml(schedule.subtitle)}</div>
    <div class="parties">
      <div class="party">
        <div class="kicker">PREPARED FOR · CLIENT</div>
        <div class="party-name">${escapeHtml(client.name)}</div>
        <p>Attention: ${escapeHtml(client.attention)}<br>
        Email: ${escapeHtml(client.email)}<br>
        ${escapeHtml(client.addressLabel)}<br>
        ${escapeHtml(client.addressLine1)}<br>
        ${escapeHtml(client.addressLine2)}</p>
      </div>
      <div class="party">
        <div class="kicker">PROPONENT · HOUSING PROVIDER</div>
        <div class="party-name">${PROVIDER.name}</div>
        <p>${PROVIDER.contact} · ${PROVIDER.role}<br>
        ${PROVIDER.address1}<br>
        ${PROVIDER.address2}<br>
        Email: ${PROVIDER.email}<br>
        Phone: ${PROVIDER.phone}<br>
        Website: ${PROVIDER.website}</p>
      </div>
    </div>
    <div class="valid">
      <span>QUOTE DATE · ${escapeHtml(formatQuoteDate(schedule.quoteDate))}</span>
      <span>VALID FOR ${schedule.validityDays || 60} DAYS · Until ${escapeHtml(formatQuoteDate(calc.validityUntil))}</span>
    </div>
    <div class="rates">
      ${rateCards}
      <div class="rate total">
        <div class="kicker">ESTIMATED TOTAL · PRE-TAX</div>
        <div class="amt">${money(calc.preTaxTotal)}</div>
      </div>
    </div>
    <h2 style="font-size:14px;margin-bottom:6px;">Accommodation schedule${split ? ' · detail 1 of 2' : ''}</h2>
    ${scheduleTable(calc, 0, lineEnd, !split)}
    <div class="notes">
      <div>
        <h3>Calendar-night billing</h3>
        <p>Each line uses activated units × contracted nightly unit rate × actual calendar days through its stated billing end date. Partial-month activations and releases are prorated by actual billable nights.</p>
      </div>
      <div>
        <h3>Contract period</h3>
        <p>The proposed period is ${escapeHtml(formatQuoteDate(calc.periodStart))} to ${escapeHtml(formatQuoteDate(calc.periodEnd))}. The pricing detail starts with the first activated units and follows the stated ramp-up and ramp-down schedule.</p>
      </div>
    </div>
  `)
}

function remainingSchedulePage(schedule: QuoteSchedule, calc: QuoteCalculation, page: number, pages: number, from: number) {
  return pageWrap(schedule, page, pages, `
    <h2>Accommodation schedule</h2>
    <div class="sub">${calc.lines.length} pricing lines · actual calendar nights · detail 2 of 2</div>
    ${scheduleTable(calc, from, calc.lines.length, true)}
    <div class="metrics">
      <div class="metric">
        <div class="kicker">PEAK ACTIVATION</div>
        <div class="big">${calc.peakUnits} units</div>
        <p>${calc.peakOneBed} one-bedroom · ${calc.peakTwoBed} two-bedroom</p>
      </div>
      <div class="metric">
        <div class="kicker">PEAK CAPACITY</div>
        <div class="big">${calc.peakCapacity} people</div>
        <p>Two-bedroom capacity assumes two occupants</p>
      </div>
      <div class="metric dark">
        <div class="kicker">BILLED UNIT-NIGHTS</div>
        <div class="big">${formatNumber(calc.billedUnitNights)}</div>
        <p>Pre-tax accommodation calculation</p>
      </div>
    </div>
    <p class="fine">The accommodation schedule shows pricing quantities and dates for the proposed contract. Activated units, dates and releases are confirmed through the contract process; changes affect final accommodation charges as described in the client terms.</p>
  `)
}

function peakOnlyPage(schedule: QuoteSchedule, calc: QuoteCalculation, page: number, pages: number) {
  return pageWrap(schedule, page, pages, `
    <h2>Accommodation schedule summary</h2>
    <div class="sub">${calc.lines.length} pricing line${calc.lines.length === 1 ? '' : 's'} · actual calendar nights</div>
    <div class="metrics">
      <div class="metric">
        <div class="kicker">PEAK ACTIVATION</div>
        <div class="big">${calc.peakUnits} units</div>
        <p>${calc.peakOneBed} one-bedroom · ${calc.peakTwoBed} two-bedroom</p>
      </div>
      <div class="metric">
        <div class="kicker">PEAK CAPACITY</div>
        <div class="big">${calc.peakCapacity} people</div>
        <p>Two-bedroom capacity assumes two occupants</p>
      </div>
      <div class="metric dark">
        <div class="kicker">BILLED UNIT-NIGHTS</div>
        <div class="big">${formatNumber(calc.billedUnitNights)}</div>
        <p>Pre-tax accommodation calculation</p>
      </div>
    </div>
    <p class="fine">The accommodation schedule shows pricing quantities and dates for the proposed contract. Activated units, dates and releases are confirmed through the contract process; changes affect final accommodation charges as described in the client terms.</p>
  `)
}

function monthlyPage(schedule: QuoteSchedule, calc: QuoteCalculation, page: number, pages: number) {
  const rows = calc.monthly.map(row => `
    <tr>
      <td>${escapeHtml(row.label)}</td>
      <td class="num">${row.days}</td>
      <td class="num">${formatNumber(row.forecastStaff)}</td>
      <td class="num">${formatNumber(row.forecastStaffNights)}</td>
      <td class="num">${row.oneBed} / ${row.twoBed}</td>
      <td class="num">${row.activatedUnits}</td>
      <td class="num">${row.peopleCapacity}</td>
      <td class="num">${money(row.monthlyCharge)}</td>
    </tr>
  `).join('')
  return pageWrap(schedule, page, pages, `
    <h2>Monthly accommodation schedule</h2>
    <div class="sub">${escapeHtml(formatMonthLabel(calc.monthly[0]?.month || ''))} through ${escapeHtml(formatMonthLabel(calc.monthly[calc.monthly.length - 1]?.month || ''))} · activated unit mix and actual calendar days</div>
    <table class="grid compact">
      <thead>
        <tr>
          <th>Month</th><th>Days</th><th>Forecast staff</th><th>Forecast staff nights</th>
          <th>1 bed / 2 bed</th><th>Activated units</th><th>People capacity</th><th>Monthly accommodation charge</th>
        </tr>
      </thead>
      <tbody>
        ${rows}
        <tr class="total-row">
          <td colspan="3">ESTIMATED TOTAL</td>
          <td class="num">${formatNumber(calc.forecastStaffNights)}</td>
          <td colspan="3"></td>
          <td class="num">${money(calc.preTaxTotal)}</td>
        </tr>
      </tbody>
    </table>
    <div class="notes">
      <div>
        <h3>Forecast staff nights</h3>
        <p>Forecast staff nights apply each monthly forecast through its actual calendar days. They are an indicative planning measure—not a unique-worker count or observed occupancy.</p>
      </div>
      <div>
        <h3>Capacity and roster controls</h3>
        <p>Capacity is a planning constraint, not a roster guarantee. Several ramp-down months have no aggregate spare-bed buffer, and two-bedroom capacity assumes two eligible occupants can share. Confirm arrivals, departures and sharing eligibility before assigning accommodation.</p>
      </div>
    </div>
  `)
}

function chartPage(schedule: QuoteSchedule, calc: QuoteCalculation, page: number, pages: number) {
  return pageWrap(schedule, page, pages, `
    <h2>Housing capacity</h2>
    <div class="sub">Activated units and usable people capacity alongside forecast staff</div>
    ${stackedChart(calc, 'capacity')}
    ${stackedChart(calc, 'units')}
    <div class="notes">
      <div>
        <h3>How to read the schedule</h3>
        <p>The chart follows the monthly schedule: capacity rises with activations and reduces as units are released. It is a planning view of the proposed dates and quantities, not an accommodation assignment roster.</p>
      </div>
      <div>
        <h3>Occupancy roster caveat</h3>
        <p>The schedule depends on timely sharing in two-bedroom units where capacity is shown for two people. Confirm staff-change requests, arrival and departure dates, and sharing eligibility before finalizing accommodation assignments.</p>
      </div>
    </div>
    <div class="banner">Peak planned capacity: ${calc.peakUnits} activated units support ${calc.peakCapacity} people. The chart and schedule use forecast staff counts to make the capacity constraint visible; confirmed activations and releases remain subject to availability and agreed notice requirements.</div>
  `)
}

function totalsPage(schedule: QuoteSchedule, calc: QuoteCalculation, page: number, pages: number) {
  const gstPct = Math.round((schedule.gstRate || 0) * 100)
  const advPct = Math.round((schedule.advancePercent || 0) * 100)
  const comparisonRows = calc.comparisons.map(row => `
    <tr>
      <td>${escapeHtml(row.label)}</td>
      <td class="num">${formatCadRate(row.rate)}</td>
      <td class="num">${money(row.estimatedTotal)}</td>
      <td class="num">${money(row.savings)}</td>
      <td class="num">${row.savingsPct.toFixed(4)}%</td>
    </tr>
  `).join('')
  const phaseRows = calc.phases.map(phase => `
    <tr>
      <td>${phase.index} · ${escapeHtml(phase.group)}</td>
      <td>${escapeHtml(formatShortDate(phase.plannedActivation))}</td>
      <td>${escapeHtml(phase.mixLabel)}</td>
      <td class="num">${money(phase.scheduledValuePreTax, true)}</td>
      <td class="num">${money(phase.advanceInclGst, true)}</td>
    </tr>
  `).join('')
  const comparability = [
    schedule.hotelSnapshotNote,
    schedule.loaNote,
    calc.forecastStaffNights
      ? `All comparisons use the same indicative ${formatNumber(calc.forecastStaffNights)} staff-night forecast; not a unique-worker count or observed occupancy.`
      : '',
  ].filter(Boolean).join(' ')

  return pageWrap(schedule, page, pages, `
    <div class="page-tight">
    <h2>Estimated total, scheduled advances &amp; comparison</h2>
    <div class="sub">Provisional GST · wave-based advances · retained dated comparison basis</div>
    <div class="two">
      <div>
        <h3 style="font-size:12px;color:${NAVY};margin-bottom:6px;">Estimated total and scheduled advances</h3>
        <table class="grid">
          <thead><tr><th>Pricing component</th><th>Amount CAD</th></tr></thead>
          <tbody>
            <tr><td>Accommodation subtotal</td><td class="num">${money(calc.preTaxTotal, true)}</td></tr>
            <tr><td>GST allowance · ${gstPct}%, provisional</td><td class="num">${money(calc.gstAmount, true)}</td></tr>
            <tr class="total-row"><td>ESTIMATED TOTAL · INCLUDING PROVISIONAL GST</td><td class="num">${money(calc.totalInclGst, true)}</td></tr>
            <tr><td>Total scheduled advances · ${advPct}%, credited</td><td class="num">${money(calc.advanceTotal, true)}</td></tr>
            <tr><td>Balance after all scheduled advances</td><td class="num">${money(calc.balanceAfterAdvances, true)}</td></tr>
          </tbody>
        </table>
        <p class="fine">GST-exempt alternative: Estimated total ${money(calc.preTaxTotal, true)}; total scheduled advance ${money(calc.exemptAdvanceTotal, true)}; balance ${money(calc.exemptBalance, true)}.</p>
      </div>
      <div>
        <h3 style="font-size:12px;color:${NAVY};margin-bottom:6px;">Tax and advance</h3>
        <p class="fine">${escapeHtml(schedule.gstNote)}</p>
        <div class="box" style="margin-top:8px;">
          <h3>All-in forecast rate</h3>
          <div class="amt" style="font-size:20px;font-weight:800;color:${NAVY};">${formatCadRate(calc.allInPerStaffNight)} <span class="unit">per Forecast staff night, including provisional GST</span></div>
          <p class="fine">${formatCadRate(calc.preTaxPerStaffNight)} before tax across ${formatNumber(calc.forecastStaffNights)} Forecast staff nights.</p>
        </div>
      </div>
    </div>
    ${calc.comparisons.length ? `
      <h3 style="font-size:12px;color:${NAVY};margin:10px 0 6px;">Housing comparison · ${formatNumber(calc.forecastStaffNights)} Forecast staff nights</h3>
      <table class="grid">
        <thead><tr><th>Housing benchmark</th><th>CAD / staff night</th><th>Estimated total</th><th>Savings with ERS</th><th>Savings %</th></tr></thead>
        <tbody>${comparisonRows}</tbody>
      </table>
      <p class="fine">Comparability note: ${escapeHtml(comparability)}</p>
    ` : ''}
    <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:10px;">
      <h3 style="font-size:13px;color:${NAVY};">${calc.phases.length} scheduled advances · new units online only</h3>
      <span class="fine">Advance terms · ${escapeHtml(formatHeaderDate(schedule.quoteDate))}</span>
    </div>
    <div class="valid" style="margin-top:6px;">
      <span>TOTAL SCHEDULED ADVANCE</span>
      <span>${advPct}% of scheduled contract value · credited, not an extra charge</span>
      <span>${money(calc.advanceTotal, true)}</span>
    </div>
    <table class="grid">
      <thead><tr><th>Advance</th><th>Planned activation*</th><th>New units / bedroom mix</th><th>Scheduled value · pre-tax</th><th>${advPct}% advance · incl. GST</th></tr></thead>
      <tbody>${phaseRows}</tbody>
    </table>
    <p class="fine" style="margin-top:6px;">Online-only payment: Each advance is payable only when the new units in that phase are confirmed activated and available for client accommodation. No advance is taken for units not yet online; delayed or partial activations defer or reduce the applicable installment. Calculation: ${advPct}% of the confirmed new units’ contracted accommodation value (nightly rate × billable nights), plus applicable GST; not ${advPct}% of a monthly invoice or cumulative units. *Dates are planned activation triggers, not unconditional due dates. Final installment reconciles cent rounding.</p>
    <div class="cta">Book a quote on our website</div>
    </div>
  `)
}

function occupancyPage(schedule: QuoteSchedule, calc: QuoteCalculation, page: number, pages: number) {
  const rows = calc.bedroomRollup.map(row => `
    <tr>
      <td>${escapeHtml(row.label)}</td>
      <td class="num">${row.peakUnits}</td>
      <td class="num">${formatCadRate(row.nightlyRate)}</td>
      <td class="num">${row.peoplePerUnit}</td>
      <td class="num">${formatCadRate(row.conditionalPerPerson)}</td>
      <td class="num">${formatNumber(row.billedUnitNights)}</td>
      <td class="num">${formatNumber(row.usableCapacityNights)}</td>
      <td class="num">${money(row.preTaxTotal)}</td>
    </tr>
  `).join('')
  const one = calc.bedroomRollup.find(r => r.type === '1bed')
  const two = calc.bedroomRollup.find(r => r.type === '2bed')
  return pageWrap(schedule, page, pages, `
    <h2>Per-person pricing &amp; occupancy</h2>
    <div class="sub">Conditional unit rates, capacity benchmark and Forecast staff nights</div>
    <h3 style="font-size:12px;color:${NAVY};margin-bottom:6px;">Conditional full-occupancy unit pricing · pre-tax</h3>
    <table class="grid">
      <thead>
        <tr>
          <th>Unit type</th><th>Peak units</th><th>CAD / unit / night</th><th>People / full unit</th>
          <th>Conditional CAD / person / night</th><th>Billed unit-nights</th><th>Usable capacity nights</th><th>Pre-tax accommodation total</th>
        </tr>
      </thead>
      <tbody>
        ${rows}
        <tr class="total-row">
          <td colspan="5">TOTAL</td>
          <td class="num">${formatNumber(calc.billedUnitNights)}</td>
          <td class="num">${formatNumber(calc.usableCapacityNights)}</td>
          <td class="num">${money(calc.preTaxTotal)}</td>
        </tr>
      </tbody>
    </table>
    <p class="fine">${one ? `${formatCadRate(one.nightlyRate)} per person per night applies only to a one-bedroom occupied by one person.` : ''} ${two ? `${formatCadRate(two.conditionalPerPerson)} per person per night applies only where two people share a two-bedroom.` : ''} These are conditional full-occupancy unit prices, not a separate per-person billing method.</p>
    <div class="two" style="margin-top:12px;">
      <div class="box">
        <h3>Full-capacity benchmark · pre-tax</h3>
        <div style="font-size:22px;font-weight:800;color:${NAVY};">${formatCadRate(calc.fullCapacityBenchmark)} <span class="unit">per usable capacity night</span></div>
        <p class="fine">${money(calc.preTaxTotal)} ÷ ${formatNumber(calc.usableCapacityNights)} usable capacity nights.</p>
      </div>
      <div>
        <h3 style="font-size:12px;color:${NAVY};margin-bottom:6px;">Forecast staff-night budget</h3>
        <table class="grid">
          <thead><tr><th>Forecast staff nights</th><th>Pre-tax / night</th><th>All-in / night</th></tr></thead>
          <tbody><tr>
            <td class="num">${formatNumber(calc.forecastStaffNights)}</td>
            <td class="num">${formatCadRate(calc.preTaxPerStaffNight)}</td>
            <td class="num">${formatCadRate(calc.allInPerStaffNight)}</td>
          </tr></tbody>
        </table>
        <p class="fine">Forecast staff nights use monthly forecast staff counts across actual calendar days. Actual usage, roster allocation and bedroom-sharing outcomes require confirmation.</p>
      </div>
    </div>
    <div class="banner">Occupancy planning: Peak capacity is ${calc.peakCapacity} people. The estimated ${formatNumber(calc.forecastStaffNights)} Forecast staff nights equal ${calc.occupancyPct.toFixed(4)}% of usable capacity nights; this is an indicative forecast, not observed occupancy.</div>
  `)
}

function termsPage(schedule: QuoteSchedule, calc: QuoteCalculation, page: number, pages: number) {
  const rates = calc.bedroomRollup.map(r => `${money(r.nightlyRate)} per ${r.label.toLowerCase()} unit per night`).join(' and ')
  const gstPct = Math.round((schedule.gstRate || 0) * 100)
  const advPct = Math.round((schedule.advancePercent || 0) * 100)
  return pageWrap(schedule, page, pages, `
    <h2>Client terms</h2>
    <div class="sub">Accommodation, activation and occupancy conditions</div>
    <div class="box" style="margin-bottom:8px;"><strong>Accommodation total note:</strong> The pre-tax accommodation total excludes additional cleaning and damage charges that cannot be quantified in advance. These are handled only as stated below.</div>
    <div class="terms">
      <div class="term"><h3>1. Contract period and extensions</h3><p>The proposed contract period is ${calc.periodMonths} months, from ${escapeHtml(formatQuoteDate(calc.periodStart))} to ${escapeHtml(formatQuoteDate(calc.periodEnd))}. The client may extend for additional months at the same contracted nightly unit rates, subject to unit availability and written confirmation of the extension.</p></div>
      <div class="term"><h3>6. Scheduled ${advPct}% advance</h3><p>Total scheduled advance: ${money(calc.advanceTotal, true)} including provisional GST, credited against accommodation charges, not an extra fee. ${calc.phases.length} installment${calc.phases.length === 1 ? '' : 's'} follow ${calc.groups.join(', ')}. Each is ${advPct}% of the contracted value of new units confirmed online in that phase, plus applicable GST. No advance is taken for units not yet online. Delayed or partial activations defer or reduce that installment. Any separate damage/security deposit and other payment terms will be confirmed in the contract.</p></div>
      <div class="term"><h3>2. Capacity and additional units</h3><p>The planned peak is ${calc.peakUnits} units with capacity for ${calc.peakCapacity} people. Additional units may be added at the same contracted rates of ${escapeHtml(rates)}, subject to availability and written confirmation. These are unit rates, not per-person billing rates.</p></div>
      <div class="term"><h3>7. Included and additional cleaning</h3><p>One clean per activated unit is included over its contracted period. Additional cleaning, including requested staff-change or turnover cleans, is arranged by Elias Range Stays at CAD ${schedule.cleaningHourlyRate || 50} per hour, based on actual labour hours, plus applicable tax. The client requests cleaning and staff changes through the Elias Range Stays team. Additional cleaning is itemized on the next monthly invoice. No additional cleaning hours are assumed in the accommodation total.</p></div>
      <div class="term"><h3>3. Activated units and monthly billing</h3><p>Only activated units are billed, following the agreed ramp-up and ramp-down schedule. The client does not pay for all peak units from the start. Monthly accommodation charges equal activated units multiplied by their contracted nightly rates and actual calendar nights. Partial-month activations and releases are prorated by actual billable nights.</p></div>
      <div class="term"><h3>8. Staff changes and occupancy</h3><p>Staff-change requests, arrival and departure dates, and cleaning requirements must be communicated to the Elias Range Stays team. Capacity is a planning constraint, not a roster guarantee. Several ramp-down months have no aggregate spare-bed buffer; two-bedroom capacity assumes two occupants can share. Confirm arrivals, departures and sharing eligibility before finalizing accommodation assignments.</p></div>
      <div class="term"><h3>4. ${schedule.releaseNoticeDays || 30}-day release notice</h3><p>A unit or batch release requires ${schedule.releaseNoticeDays || 30} calendar days’ written notice to Elias Range Stays. The notice period starts when the client identifies the units or batch to be closed and Elias Range Stays receives the request. Units remain activated and billable through the confirmed release date. Notice may be given in advance of departure so that the notice period ends on the planned release date; it is not an automatic additional month after that date. The quoted schedule assumes timely notice. Late notice or later release dates may change the final accommodation charges.</p></div>
      <div class="term"><h3>9. Damage notification and recovery</h3><p>The client will be notified when damage is identified, with supporting details and available documentation. Recoverable damage costs may be deducted from any separately agreed damage/security deposit or billed directly to the client. Elias Range Stays will provide details to assist the client in pursuing recovery from the responsible staff member(s). The ${advPct}% advance is an accommodation credit, not a stated damage deposit.</p></div>
      <div class="term"><h3>5. Staff-requested unit changes</h3><p>Staff may request a unit change for roommate compatibility, suitability or any other reason, subject to availability and confirmation by Elias Range Stays. Where no suitable already-activated unit is available, a replacement may be newly activated if available. If the move requires releasing the outgoing unit and activating a replacement, the existing ${schedule.releaseNoticeDays || 30}-calendar-day written notice requirement applies. The outgoing unit remains billable through its confirmed release date. The replacement unit is billed from activation at its contracted nightly rate; charges for both units may overlap in the same month. Applicable turnover or staff-change cleaning is charged under the additional cleaning terms.</p></div>
      <div class="term"><h3>10. Availability, forecast and tax</h3><p>Activations, releases, extensions and additional units remain subject to unit availability and agreed notice requirements. The accommodation total is based on the proposed schedule; confirmed changes in unit quantities or dates change the final amount. GST is provisionally allowed at ${gstPct}%. Final tax treatment must be confirmed. Qualifying exempt treatment would reduce the accommodation total and advance as shown in the quote.</p></div>
    </div>
    <p class="fine" style="margin-top:10px;">Quote validity: ${schedule.validityDays || 60} days from ${escapeHtml(formatQuoteDate(schedule.quoteDate))}, through ${escapeHtml(formatQuoteDate(calc.validityUntil))}.</p>
  `)
}

export function buildTenderQuoteHTML(schedule: QuoteSchedule): string {
  const calc = calculateQuote(schedule)
  const split = calc.lines.length > 10
  const firstChunk = split ? 10 : calc.lines.length
  const pages: string[] = []
  const builders: Array<(page: number, total: number) => string> = []

  builders.push((page, total) => coverPage(schedule, calc, page, total, firstChunk, split))
  if (split) builders.push((page, total) => remainingSchedulePage(schedule, calc, page, total, firstChunk))
  else builders.push((page, total) => peakOnlyPage(schedule, calc, page, total))
  builders.push((page, total) => monthlyPage(schedule, calc, page, total))
  builders.push((page, total) => chartPage(schedule, calc, page, total))
  builders.push((page, total) => totalsPage(schedule, calc, page, total))
  builders.push((page, total) => occupancyPage(schedule, calc, page, total))
  builders.push((page, total) => termsPage(schedule, calc, page, total))

  const total = builders.length
  builders.forEach((build, i) => pages.push(build(i + 1, total)))

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${css()}</style></head><body>${pages.join('')}</body></html>`
}

export function tenderQuoteFilename(schedule: QuoteSchedule, fallback: string) {
  const ref = (schedule.quoteNumber || fallback || 'quote').replace(/[^A-Z0-9-]/gi, '_')
  return `Quote-${ref}.pdf`
}
