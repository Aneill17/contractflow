import type { SupabaseClient } from '@supabase/supabase-js'

type TaskRow = { assigned_to?: string | null }

/** Attach staff names without an embed. The embed 500s when the FK is missing. */
export async function withStaffNames<T extends TaskRow>(
  supabase: SupabaseClient,
  rows: T[],
): Promise<(T & { staff: { name: string } | null })[]> {
  const ids = Array.from(new Set(rows.map((row) => row.assigned_to).filter((id): id is string => !!id)))
  const names = new Map<string, string>()
  if (ids.length > 0) {
    const { data } = await supabase.from('staff').select('id, name').in('id', ids)
    for (const row of data || []) {
      if (row.id && row.name) names.set(row.id, row.name)
    }
  }
  return rows.map((row) => ({
    ...row,
    staff: row.assigned_to && names.has(row.assigned_to)
      ? { name: names.get(row.assigned_to)! }
      : null,
  }))
}
