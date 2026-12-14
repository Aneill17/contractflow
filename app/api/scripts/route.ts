import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { DEFAULT_SALES_SCRIPT, normalizeScript } from '@/lib/salesScript'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServerClient()
  const { data, error } = await supabase
    .from('sales_scripts')
    .select('id, name, content, updated_at')
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) {
    return NextResponse.json({ id: null, name: 'Default', content: DEFAULT_SALES_SCRIPT })
  }
  return NextResponse.json({ id: data.id, name: data.name, content: data.content }, {
    headers: { 'Cache-Control': 'private, no-store' },
  })
}

export async function PUT(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  const content = normalizeScript(body?.content ?? body)
  if (!content) return NextResponse.json({ error: 'Script needs positioning, proof, discovery, objections, and close points' }, { status: 400 })

  const supabase = createServerClient()
  const { data: current } = await supabase
    .from('sales_scripts')
    .select('id')
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (current?.id) {
    const { data, error } = await supabase
      .from('sales_scripts')
      .update({ content, name: cleanName(body?.name), updated_at: new Date().toISOString() })
      .eq('id', current.id)
      .select('id, name, content')
      .single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json(data)
  }

  const { data, error } = await supabase
    .from('sales_scripts')
    .insert({ name: cleanName(body?.name), is_active: true, content })
    .select('id, name, content')
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data, { status: 201 })
}

function cleanName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : ''
  return name || 'Default'
}
