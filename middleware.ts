import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { getClientSessionFromRequest } from '@/lib/clientAuth'
import { secretsMatch } from '@/lib/secretCompare'
import { isStaffProfile, type StaffProfile } from '@/lib/staffAccess'

const CLIENT_PORTAL_PREFIX = '/client/portal'

function isPublicPath(pathname: string): boolean {
  if (
    pathname === '/login' ||
    pathname === '/reset-password' ||
    pathname === '/request' ||
    pathname === '/book'
  ) {
    return true
  }
  if (pathname === '/client' || pathname.startsWith('/client/')) return true
  if (pathname === '/api/book' || pathname.startsWith('/api/book/')) return true
  if (pathname === '/api/booking' || pathname.startsWith('/api/booking/')) return true
  if (pathname === '/api/client' || pathname.startsWith('/api/client/')) return true
  if (pathname.startsWith('/api/client-portal')) return true
  if (pathname.startsWith('/api/auth/')) return true
  if (pathname === '/api/units/proximity' || pathname.startsWith('/api/units/proximity/')) return true
  if (pathname === '/api/docuseal/webhook' || pathname.startsWith('/api/docuseal/webhook/')) return true
  return false
}

function safeNext(raw: string | null): string {
  if (
    !raw ||
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    raw.startsWith('/\\') ||
    raw.includes('\\') ||
    raw.includes('://') ||
    raw.startsWith('/login')
  ) {
    return '/dashboard/today'
  }
  return raw
}

function redirectWithCookies(url: URL, sessionResponse: NextResponse) {
  const redirect = NextResponse.redirect(url)
  sessionResponse.cookies.getAll().forEach((cookie) => {
    redirect.cookies.set(cookie)
  })
  return redirect
}

async function loadStaff(req: NextRequest): Promise<{ response: NextResponse; staff: boolean; signedIn: boolean }> {
  let response = NextResponse.next({ request: req })
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !anonKey) return { response, staff: false, signedIn: false }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return req.cookies.getAll()
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value))
        response = NextResponse.next({ request: req })
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value))
      },
    },
  })

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { response, staff: false, signedIn: false }

  const first = await supabase
    .from('user_profiles')
    .select('role, role_type')
    .eq('id', user.id)
    .maybeSingle()

  let profile: StaffProfile | null = first.data
  if (first.error && /role_type/i.test(first.error.message)) {
    const second = await supabase.from('user_profiles').select('role').eq('id', user.id).maybeSingle()
    profile = second.data ? { role: second.data.role, role_type: null } : null
  } else if (first.error) {
    profile = null
  }

  return { response, staff: isStaffProfile(profile), signedIn: true }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl

  if (
    pathname.startsWith(CLIENT_PORTAL_PREFIX) &&
    !pathname.startsWith('/client/portal/login')
  ) {
    const session = getClientSessionFromRequest(req)
    if (!session) {
      return NextResponse.redirect(new URL('/client/portal/login', req.url))
    }
  }

  if (isPublicPath(pathname) && pathname !== '/login') {
    return NextResponse.next()
  }

  const { response, staff, signedIn } = await loadStaff(req)

  if (pathname === '/login') {
    if (staff) {
      const next = safeNext(req.nextUrl.searchParams.get('next'))
      return redirectWithCookies(new URL(next, req.url), response)
    }
    return response
  }

  const apiKeyOk = pathname.startsWith('/api/')
    && await secretsMatch(req.headers.get('x-api-key'), process.env.ASSISTANT_API_KEY)

  if (staff || apiKeyOk) return response

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const loginUrl = new URL('/login', req.url)
  const nextPath = pathname === '/' ? '/dashboard/today' : `${pathname}${req.nextUrl.search}`
  loginUrl.searchParams.set('next', nextPath)
  if (signedIn) loginUrl.searchParams.set('error', 'no-profile')
  return redirectWithCookies(loginUrl, response)
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.html$|.*\\.png$|.*\\.jpg$|.*\\.svg$|.*\\.ico$).*)'],
}
