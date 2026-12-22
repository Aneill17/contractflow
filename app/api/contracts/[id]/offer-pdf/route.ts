import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase-admin'
import { getAuthUser } from '@/lib/auth-server'
import { htmlToPdf } from '@/lib/pdfBrowser'
import { buildOfferHTML, offerFilename } from '@/lib/offerPdfHtml'

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServerClient()
  const { data: contract, error } = await supabase
    .from('contracts')
    .select('*')
    .eq('id', params.id)
    .single()

  if (error || !contract) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const html = buildOfferHTML(contract)
  const pdf = await htmlToPdf(html, { landscape: true })

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${offerFilename(contract)}"`,
    },
  })
}
