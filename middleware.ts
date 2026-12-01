import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { LOGIN_BAJA, MENSAJE_CUENTA_DADA_DE_BAJA } from '@/utils/bajaMiembros'

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Obtener el usuario actual de forma segura
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  const pathname = request.nextUrl.pathname

  // Rutas que requieren autenticación
  const isDashboardRoute = pathname.startsWith('/dashboard')
  // Solo /login es ruta de entrada. El registro público está deshabilitado.
  const isAuthRoute = pathname === '/login'
  // El flujo de fijar contraseña llega desde el email SIN sesión previa: debe permitirse.
  const isSetPasswordFlow = pathname.startsWith('/set-password') || pathname.startsWith('/auth/confirm')
  const isApi = pathname.startsWith('/api/')
  const isProtected = isDashboardRoute || pathname.startsWith('/superadmin') ||
    pathname.startsWith('/api/guardar/') || pathname.includes('/print') || isSetPasswordFlow

  // Un access token emitido antes de la baja puede seguir vigente. Verifica
  // el estado actual del perfil antes de dejarlo entrar o ejecutar mutaciones.
  const { data: deactivated } = user && (isProtected || isAuthRoute)
    ? await supabase.rpc('is_profile_deactivated')
    : { data: false }
  if ((isProtected || isAuthRoute) &&
    (deactivated || authError?.code === 'user_banned' || (user?.banned_until && Date.parse(user.banned_until) > Date.now()))) {
    const response = isApi
      ? NextResponse.json({ error: MENSAJE_CUENTA_DADA_DE_BAJA }, { status: 403 })
      : isAuthRoute
        ? supabaseResponse
        : NextResponse.redirect(new URL(LOGIN_BAJA, request.url), 303)
    // Conserva la eliminación de cookies cuando el token ya fue rechazado por Auth.
    if (response !== supabaseResponse) {
      supabaseResponse.cookies.getAll().forEach(cookie => response.cookies.set(cookie))
    }
    return response
  }

  // Redirigir a login si intenta entrar al dashboard sin estar autenticado
  if (!user && isDashboardRoute) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  // Defensa en profundidad: /superadmin exige sesión (la autorización real la valida el RPC en la página)
  if (!user && pathname.startsWith('/superadmin')) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  // Redirigir a dashboard si intenta entrar a login estando ya autenticado
  // (no aplica al flujo de set-password, donde el usuario recién obtiene sesión para fijar su clave)
  if (user && isAuthRoute && !isSetPasswordFlow) {
    const url = request.nextUrl.clone()
    url.pathname = '/dashboard'
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}

export async function middleware(request: NextRequest) {
  return await updateSession(request)
}

export const config = {
  matcher: [
    /*
     * Coincidir con todas las rutas de solicitud excepto:
     * - _next/static (archivos estáticos)
     * - _next/image (optimización de imágenes)
     * - favicon.ico (icono de favicon)
     * - archivos con extensiones comunes (svg, png, jpg, etc.)
     * - ruta del webhook de whatsapp (importante permitir acceso público)
     * - portal público de agendamiento (/agendar) y estado de cita (/citas): son
     *   anónimas por diseño; excluirlas evita el getUser() de Supabase en ese tráfico
     * - version.json (aviso de versión nueva): cada pestaña lo consulta cada 5 min
     */
    '/((?!_next/static|_next/image|favicon.ico|version\\.json|api/whatsapp-webhook|agendar|citas|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
