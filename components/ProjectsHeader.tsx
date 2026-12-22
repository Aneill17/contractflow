'use client'

import { useRole } from '@/components/UserRoleContext'

const N = '#0B2540'
const T = '#00BFA6'

type NavKey = 'today' | 'projects' | 'calendar' | 'funnel' | 'calls' | 'contacts' | 'contracts'

export default function ProjectsHeader({
  title,
  current,
}: {
  title: string
  current?: NavKey
}) {
  const { signOut } = useRole()
  const link = (href: string, label: string, key: NavKey) => (
    <a
      href={href}
      aria-current={current === key ? 'page' : undefined}
      style={{
        color: current === key ? T : 'rgba(255,255,255,0.75)',
        background: current === key ? 'rgba(0,191,166,0.15)' : 'transparent',
        textDecoration: 'none',
        fontSize: 13,
        fontWeight: 600,
        padding: '8px 10px',
        borderRadius: 8,
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </a>
  )
  return (
    <header style={{ background: N, color: '#fff', padding: '14px 16px 12px' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>Contract<span style={{ color: T }}>Flow</span></div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>{title}</div>
          </div>
          <button
            type="button"
            onClick={() => signOut()}
            style={{
              background: 'transparent',
              color: 'rgba(255,255,255,0.75)',
              border: '1px solid rgba(255,255,255,0.2)',
              borderRadius: 8,
              minHeight: 40,
              padding: '0 12px',
              cursor: 'pointer',
            }}
          >
            Sign out
          </button>
        </div>
        <nav style={{ display: 'flex', gap: 4, overflowX: 'auto', marginTop: 12 }}>
          {link('/dashboard/today', 'Today', 'today')}
          {link('/dashboard/projects', 'Projects', 'projects')}
          {link('/dashboard/calendar', 'Calendar', 'calendar')}
          {link('/dashboard/funnel', 'Funnel', 'funnel')}
          {link('/dashboard/calls', 'Calls', 'calls')}
          {link('/dashboard/contacts', 'CRM', 'contacts')}
          {link('/', 'Quotes / Contracts', 'contracts')}
        </nav>
      </div>
    </header>
  )
}
