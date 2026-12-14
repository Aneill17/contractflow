import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

export async function GET(req: NextRequest) {
  const { searchParams, origin } = new URL(req.url)
  const code = searchParams.get('code')
  const requested = searchParams.get('next') ?? '/dashboard/today'
  const next = requested.startsWith('/') && !requested.startsWith('//') ? requested : '/dashboard/today'

  if (code) {
    const cookieStore = cookies()
    let cacheHeaders: Record<string, string> = {}
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() { return cookieStore.getAll() },
          setAll(cookiesToSet, headers) {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
            cacheHeaders = headers
          },
        },
      }
    )

    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      const redirect = NextResponse.redirect(`${origin}${next}`)
      Object.entries(cacheHeaders).forEach(([key, value]) => redirect.headers.set(key, value))
      return redirect
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth`)
}
