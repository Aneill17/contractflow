import { escapeHtml } from './htmlEscape'
import {
  PROVIDER,
  QuoteSchedule,
  formatHeaderDate,
  formatQuoteDate,
  hasTenderSchedule,
} from './quoteSchedule'

const NAVY = '#0B3A5B'

export interface OfferSource {
  reference?: string
  client_name?: string
  contact_name?: string
  contact_email?: string
  location?: string
  start_date?: string
  end_date?: string
  quote_schedule?: QuoteSchedule | null
}

function offerMeta(source: OfferSource) {
  const schedule = hasTenderSchedule(source.quote_schedule) ? source.quote_schedule : null
  const quoteDate = schedule?.quoteDate || new Date().toISOString().slice(0, 10)
  return {
    quoteNumber: schedule?.quoteNumber || source.reference || 'OFFER',
    quoteDate,
    clientName: schedule?.client.name || source.client_name || 'Client',
    attention: schedule?.client.attention || source.contact_name || '',
    email: schedule?.client.email || source.contact_email || '',
    addressLabel: schedule?.client.addressLabel || '',
    addressLine1: schedule?.client.addressLine1 || '',
    addressLine2: schedule?.client.addressLine2 || '',
    project: schedule?.projectName || schedule?.location || source.location || 'Project housing',
    location: schedule?.location || source.location || '',
  }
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
    h1 { font-size: 24px; color: ${NAVY}; font-weight: 750; letter-spacing: -0.02em; }
    .sub { font-size: 12px; color: #5B6B76; margin: 3px 0 12px; }
    h2 { font-size: 16px; color: ${NAVY}; margin-bottom: 8px; }
    .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px; }
    .party { background: #EAF3F8; border-radius: 6px; padding: 10px 12px; }
    .kicker { font-size: 9px; letter-spacing: 0.12em; color: #5B6B76; font-weight: 700; margin-bottom: 4px; }
    .party-name { font-size: 15px; font-weight: 700; color: ${NAVY}; margin-bottom: 4px; }
    .party p { font-size: 11px; line-height: 1.45; color: #24323C; }
    .promise { background: ${NAVY}; color: #fff; border-radius: 6px; padding: 14px 16px; margin-bottom: 12px; }
    .promise .kicker { color: #A6CBEB; }
    .promise p { font-size: 14px; line-height: 1.45; }
    .drivers { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .driver { background: #F4F8FB; border-radius: 6px; padding: 12px 14px; min-height: 148px; }
    .driver .idx { font-size: 10px; letter-spacing: 0.12em; color: #2B7199; font-weight: 700; }
    .driver h3 { font-size: 14px; color: ${NAVY}; margin: 3px 0 6px; }
    .driver p { font-size: 11.5px; line-height: 1.45; color: #2C3A44; }
    .need { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; margin-bottom: 12px; }
    .need .card { background: #EAF3F8; border-radius: 6px; padding: 12px; }
    .need h3 { font-size: 13px; color: ${NAVY}; margin-bottom: 4px; }
    .need p { font-size: 11px; line-height: 1.4; color: #2C3A44; }
    .steps { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .step { border: 1px solid #D7E6F0; border-radius: 6px; padding: 12px; }
    .step h3 { font-size: 13px; color: ${NAVY}; margin-bottom: 4px; }
    .step p { font-size: 11.5px; line-height: 1.45; }
    .banner { background: #EAF3F8; border-radius: 6px; padding: 12px 14px; margin-top: 12px; font-size: 12px; line-height: 1.45; color: ${NAVY}; }
    .ftr { position: absolute; left: 0.46in; right: 0.46in; bottom: 0.16in; font-size: 9px; color: #7A8B97; }
    .pg { position: absolute; right: 0.46in; bottom: 0.16in; font-size: 9px; color: #7A8B97; }
  `
}

function header(meta: ReturnType<typeof offerMeta>, page: number, pages: number) {
  return `
    <div class="hdr">
      <div>
        <div class="brand">ELIAS RANGE STAYS</div>
        <div class="brand-sub">PROJECT HOUSING</div>
      </div>
      <div class="hdr-right">
        <div class="doc-label">WORKFORCE HOUSING OFFER</div>
        <div class="doc-meta">${escapeHtml(meta.quoteNumber)} · ${escapeHtml(formatHeaderDate(meta.quoteDate))}</div>
      </div>
    </div>
    <div class="rule"></div>
    <div class="pg">${page} / ${pages}</div>
  `
}

function footer() {
  return `<div class="ftr">Elias Range Stays · ${PROVIDER.email} · ${PROVIDER.phone} · ${PROVIDER.website}</div>`
}

export function buildOfferHTML(source: OfferSource): string {
  const meta = offerMeta(source)
  const pages = 2
  const page1 = `
    <section class="page">
      ${header(meta, 1, pages)}
      <h1>Workforce Housing Offer</h1>
      <div class="sub">${escapeHtml(meta.project)}${meta.location && meta.location !== meta.project ? ` · ${escapeHtml(meta.location)}` : ''} · Prepared ${escapeHtml(formatQuoteDate(meta.quoteDate))}</div>
      <div class="parties">
        <div class="party">
          <div class="kicker">PREPARED FOR · CLIENT</div>
          <div class="party-name">${escapeHtml(meta.clientName)}</div>
          <p>Attention: ${escapeHtml(meta.attention)}<br>
          Email: ${escapeHtml(meta.email)}<br>
          ${escapeHtml(meta.addressLabel)}<br>
          ${escapeHtml(meta.addressLine1)}<br>
          ${escapeHtml(meta.addressLine2)}</p>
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
      <div class="promise">
        <div class="kicker">THE PROMISE</div>
        <p>A seamless, project-based workforce housing solution that takes housing completely off the team’s plate, ensures people are taken care of, and lets everyone focus on moving the project forward.</p>
      </div>
      <h2>Four value drivers</h2>
      <div class="drivers">
        <div class="driver">
          <div class="idx">01 · DREAM OUTCOME</div>
          <h3>The team focuses on the project, not housing</h3>
          <p>A seamless project where staff are perfectly housed, safe, rested, and supported. Housing is built from the labour curve and taken off the manager’s plate, so the crew can put its attention on the work.</p>
        </div>
        <div class="driver">
          <div class="idx">02 · LIKELIHOOD OF ACHIEVEMENT</div>
          <h3>A proven system across BC and Alberta</h3>
          <p>This is a delivered operating system, including large infrastructure projects lasting over two years. The same project-housing method is used to house crews, keep people supported, and stay aligned to the labour curve.</p>
        </div>
        <div class="driver">
          <div class="idx">03 · TIME DELAY</div>
          <h3>Quote in 24 hours. Housing plan in two weeks.</h3>
          <p>Once the labour curve and project dates are in hand, a quote is returned in 24 hours. After approval, a mobilized housing plan is ready in two weeks.</p>
        </div>
        <div class="driver">
          <div class="idx">04 · EFFORT AND SACRIFICE</div>
          <h3>Two emails and zero housing logistics</h3>
          <p>What the client provides is the labour curve, project start and end dates, and once approved, crew information and schedule. Housing logistics stay with Elias Range Stays.</p>
        </div>
      </div>
      ${footer()}
    </section>
  `

  const page2 = `
    <section class="page">
      ${header(meta, 2, pages)}
      <h1>How the offer works</h1>
      <div class="sub">Send the offer first. The detailed tender quote follows once the labour curve is confirmed.</div>
      <div class="need">
        <div class="card">
          <div class="kicker">FROM THE CLIENT</div>
          <h3>Labour curve</h3>
          <p>Forecast staff by month, or the crew ramp-up and ramp-down the project already uses for planning.</p>
        </div>
        <div class="card">
          <div class="kicker">FROM THE CLIENT</div>
          <h3>Project dates</h3>
          <p>Project start and end dates, including any known waves or mobilization windows.</p>
        </div>
        <div class="card">
          <div class="kicker">ONCE APPROVED</div>
          <h3>Crew information</h3>
          <p>Crew names and the working schedule, so housing can be assigned and supported.</p>
        </div>
      </div>
      <h2>What happens next</h2>
      <div class="steps">
        <div class="step">
          <h3>1. Offer</h3>
          <p>This offer sets the outcome: housing is taken off the team’s plate, people are taken care of, and the project keeps moving. No detailed pricing schedule is included here.</p>
        </div>
        <div class="step">
          <h3>2. Quote in 24 hours</h3>
          <p>With the labour curve and dates, Elias Range Stays returns a tender quote built from calendar-night unit rates, activations, and the forecast staff plan.</p>
        </div>
        <div class="step">
          <h3>3. Mobilized housing plan in two weeks</h3>
          <p>After approval, the housing plan is mobilized in two weeks, aligned to the labour curve rather than a last-minute hotel scramble.</p>
        </div>
        <div class="step">
          <h3>4. Two emails, zero housing logistics</h3>
          <p>The client stays focused on the project. Elias Range Stays handles sourcing, furnishing, activation, staff support, and the housing schedule.</p>
        </div>
      </div>
      <div class="banner">
        Next step: reply with the labour curve and project start and end dates for ${escapeHtml(meta.clientName)}${meta.project ? ` · ${escapeHtml(meta.project)}` : ''}. A detailed quote can follow this offer. Contact ${PROVIDER.contact} at ${PROVIDER.email} or ${PROVIDER.phone}.
      </div>
      ${footer()}
    </section>
  `

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${css()}</style></head><body>${page1}${page2}</body></html>`
}

export function offerFilename(source: OfferSource) {
  const meta = offerMeta(source)
  const ref = (meta.quoteNumber || source.reference || 'offer').replace(/[^A-Z0-9-]/gi, '_')
  return `Offer-${ref}.pdf`
}
