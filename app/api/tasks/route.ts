import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { withStaffNames } from '@/lib/taskRows'

export const dynamic = 'force-dynamic'
export const revalidate = 0

function missingTable(message: string): boolean {
  return /schema cache|does not exist/i.test(message)
}

export async function GET(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServerClient()
  const { searchParams } = new URL(req.url)
  const assignedTo = searchParams.get('assigned_to')
  const assignee = searchParams.get('assignee')
  const statusFilter = searchParams.get('status')

  let query = supabase
    .from('tasks')
    .select('*')
    .order('due_date', { ascending: true })
    .order('created_at', { ascending: false })

  if (assignee) {
    const safeName = assignee.replace(/[%_\\]/g, '').trim()
    if (!safeName) return NextResponse.json([])
    const { data: people, error: staffError } = await supabase
      .from('staff')
      .select('id')
      .ilike('name', `%${safeName}%`)
    if (staffError) return NextResponse.json({ error: staffError.message }, { status: 500 })
    const ids = (people || []).map((person) => person.id)
    if (!ids.length) return NextResponse.json([])
    query = query.in('assigned_to', ids)
  } else if (assignedTo) query = query.eq('assigned_to', assignedTo)
  if (statusFilter) query = query.eq('status', statusFilter)

  const { data, error } = await query

  if (error) {
    const hint = missingTable(error.message)
      ? 'Run supabase/migrations/023_sales_targets_and_tasks.sql in the Supabase SQL editor.'
      : undefined
    return NextResponse.json({ error: error.message, hint }, { status: 500 })
  }

  const rows = await withStaffNames(supabase, data || [])
  rows.sort((a, b) => {
    if (!a.due_date && b.due_date) return 1
    if (a.due_date && !b.due_date) return -1
    if (a.due_date && b.due_date && a.due_date !== b.due_date) return a.due_date < b.due_date ? -1 : 1
    return String(b.created_at || '').localeCompare(String(a.created_at || ''))
  })
  return NextResponse.json(rows, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(req: NextRequest) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json()
  const supabase = createServerClient()
  const { data, error } = await supabase
    .from('tasks')
    .insert([{
      title: body.title,
      description: body.description || null,
      assigned_to: body.assigned_to || null,
      contract_id: body.contract_id || null,
      unit_id: body.unit_id || null,
      priority: body.priority || 'normal',
      status: body.status || 'open',
      due_date: body.due_date || null,
      notes: body.notes || null,
    }])
    .select('*')
    .single()

  if (error) {
    const hint = missingTable(error.message)
      ? 'Run supabase/migrations/023_sales_targets_and_tasks.sql in the Supabase SQL editor.'
      : undefined
    return NextResponse.json({ error: error.message, hint }, { status: 500 })
  }
  const [row] = await withStaffNames(supabase, [data])
  return NextResponse.json(row)
}
