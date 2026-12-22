import fs from 'fs'
import chromium from '@sparticuz/chromium-min'
import puppeteer, { Browser } from 'puppeteer-core'

const LOCAL_CHROME = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean) as string[]

export async function launchPdfBrowser(): Promise<Browser> {
  const local = LOCAL_CHROME.find(path => {
    try { return fs.existsSync(path) } catch { return false }
  })

  if (local) {
    return puppeteer.launch({
      executablePath: local,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    })
  }

  const executablePath = await chromium.executablePath(
    'https://github.com/Sparticuz/chromium/releases/download/v131.0.1/chromium-v131.0.1-pack.tar'
  )

  return puppeteer.launch({
    args: chromium.args,
    defaultViewport: (chromium as any).defaultViewport ?? null,
    executablePath,
    headless: true,
  })
}

export async function htmlToPdf(html: string, options?: { landscape?: boolean }): Promise<Buffer> {
  const browser = await launchPdfBrowser()
  try {
    const page = await browser.newPage()
    await page.setContent(html, { waitUntil: 'networkidle0' })
    const pdf = await page.pdf({
      format: 'Letter',
      landscape: !!options?.landscape,
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '0', right: '0', bottom: '0', left: '0' },
    })
    return Buffer.from(pdf)
  } finally {
    await browser.close()
  }
}
