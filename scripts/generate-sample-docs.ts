import fs from 'fs'
import path from 'path'
import { buildOfferHTML } from '../lib/offerPdfHtml'
import { htmlToPdf } from '../lib/pdfBrowser'
import { buildTenderQuoteHTML } from '../lib/quotePdfHtml'
import { HOULE_SAMPLE_SCHEDULE } from '../lib/quoteSample'

async function main() {
  const outDir = process.argv[2] || '/opt/cursor/artifacts'
  fs.mkdirSync(outDir, { recursive: true })

  const quoteHtml = buildTenderQuoteHTML(HOULE_SAMPLE_SCHEDULE)
  const offerHtml = buildOfferHTML({
    reference: HOULE_SAMPLE_SCHEDULE.quoteNumber,
    client_name: HOULE_SAMPLE_SCHEDULE.client.name,
    contact_name: HOULE_SAMPLE_SCHEDULE.client.attention,
    contact_email: HOULE_SAMPLE_SCHEDULE.client.email,
    location: HOULE_SAMPLE_SCHEDULE.location,
    quote_schedule: HOULE_SAMPLE_SCHEDULE,
  })

  fs.writeFileSync(path.join(outDir, 'sample-quote.html'), quoteHtml)
  fs.writeFileSync(path.join(outDir, 'sample-offer.html'), offerHtml)

  const quotePdf = await htmlToPdf(quoteHtml, { landscape: true })
  const offerPdf = await htmlToPdf(offerHtml, { landscape: true })
  fs.writeFileSync(path.join(outDir, 'ERS-EDM-2027-01-sample-quote.pdf'), quotePdf)
  fs.writeFileSync(path.join(outDir, 'ERS-EDM-2027-01-sample-offer.pdf'), offerPdf)
  console.log('Wrote sample quote and offer PDFs to', outDir)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
