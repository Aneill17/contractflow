import { NextResponse } from 'next/server'
import { OutreachSchemaError } from '@/lib/outreachDb'
import { ProjectSchemaError } from '@/lib/projectDb'
import { RankingSchemaError } from '@/lib/rankingDb'

export function projectErrorResponse(err: unknown) {
  if (err instanceof ProjectSchemaError) {
    return NextResponse.json({ error: err.message, migration: '025_project_crm.sql' }, { status: 503 })
  }
  if (err instanceof RankingSchemaError) {
    return NextResponse.json({ error: err.message, migration: '026_signal_ranking.sql' }, { status: 503 })
  }
  if (err instanceof OutreachSchemaError) {
    return NextResponse.json({ error: err.message, migration: '027_linkedin_outreach.sql' }, { status: 503 })
  }
  const status = typeof err === 'object' && err && 'status' in err ? Number((err as { status: number }).status) : 500
  const message = err instanceof Error ? err.message : 'Request failed'
  return NextResponse.json({ error: message }, { status: status || 500 })
}
