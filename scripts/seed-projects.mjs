#!/usr/bin/env node
/**
 * Load the 80 verified BC/AB projects and 55 priority contacts.
 *
 *   ASSISTANT_API_KEY=... NEXT_PUBLIC_APP_URL=http://localhost:3000 node scripts/seed-projects.mjs
 *
 * Requires migration 025_project_crm.sql. Existing call targets are matched, not deleted.
 */
const base = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
const key = process.env.ASSISTANT_API_KEY
if (!key) {
  console.error('Set ASSISTANT_API_KEY')
  process.exit(1)
}

const res = await fetch(`${base.replace(/\/$/, '')}/api/projects/bulk`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-api-key': key,
  },
  body: JSON.stringify({ seed: true }),
})
const body = await res.json().catch(() => ({}))
if (!res.ok) {
  console.error(body.error || res.statusText)
  process.exit(1)
}
console.log(JSON.stringify(body, null, 2))
