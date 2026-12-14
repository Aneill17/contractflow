import { unstable_noStore as noStore } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { getAuthUser } from '@/lib/auth-server'
import { createServerClient } from '@/lib/supabase-admin'
import { withStaffNames } from '@/lib/taskRows'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json()
  const supabase = createServerClient()

  const allowed = [
    'title', 'description', 'assigned_to', 'contract_id', 'unit_id',
    'priority', 'status', 'due_date', 'notes', 'completed_at',
  ]
  const updateData: Record<string, unknown> = { updated_at: new Date().toISOString() }
  for (const key of allowed) {
    if (key in body) updateData[key] = body[key]
  }
  if (body.status === 'done' && !body.completed_at) {
    updateData.completed_at = new Date().toISOString()
  }

  const { data, error } = await supabase
    .from('tasks')
    .update(updateData)
    .eq('id', params.id)
    .select('*')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const [row] = await withStaffNames(supabase, [data])
  return NextResponse.json(row)
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  noStore()
  const user = await getAuthUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createServerClient()
  const { error } = await supabase
    .from('tasks')
    .delete()
    .eq('id', params.id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
