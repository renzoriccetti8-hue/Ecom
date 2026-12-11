// Middleware de Next.js para proteger rutas y refrescar sesión de Supabase
// Incluye control de acceso por rol (admin/atc) via app_metadata
import { createServerClient } from '@supabase/ssr'
import { NextResponse } from 'next/server'

// Permisos por rol (duplicados del lib/roles.js para evitar import issues en edge)
const ROLE_PERMISSIONS = {
    admin: { allowedRoutes: ['/semaforo'], defaultRoute: '/semaforo' },
    atc: { allowedRoutes: ['/semaforo'], defaultRoute: '/semaforo' },
}

function canAccessRoute(role, pathname) {
    const config = ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS['admin']
    if (config.allowedRoutes === null) return true
    return config.allowedRoutes.some(
        route => pathname === route || pathname.startsWith(route + '/')
    )
}

function getDefaultRoute(role) {
    const config = ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS['admin']
    return config.defaultRoute
}

export async function middleware(request) {
    // Si no hay variables de entorno reales, dejar pasar (evita errores en build)
    if (
        !process.env.NEXT_PUBLIC_SUPABASE_URL ||
        !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY === 'placeholder-key'
    ) {
        return NextResponse.next()
    }

    let supabaseResponse = NextResponse.next({
        request,
    })

    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        {
            cookies: {
                getAll() {
                    return request.cookies.getAll()
                },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value }) =>
                        request.cookies.set(name, value)
                    )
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

    // Refrescar sesión (importante para mantener la sesión activa)
    const {
        data: { user },
    } = await supabase.auth.getUser()

    // Si no hay usuario y no está en la página de login, redirigir a login
    // /seguimiento es público: página de tracking para clientes (botón WhatsApp)
    if (
        !user &&
        !request.nextUrl.pathname.startsWith('/login') &&
        !request.nextUrl.pathname.startsWith('/auth') &&
        !request.nextUrl.pathname.startsWith('/seguimiento')
    ) {
        const url = request.nextUrl.clone()
        url.pathname = '/login'
        return NextResponse.redirect(url)
    }

    // Si hay usuario y está en login, redirigir a su ruta por defecto
    if (user && request.nextUrl.pathname.startsWith('/login')) {
        const role = user.app_metadata?.role || 'admin'
        const url = request.nextUrl.clone()
        url.pathname = getDefaultRoute(role)
        return NextResponse.redirect(url)
    }

    // ── Control de acceso por rol ──
    // Si hay usuario y está en una ruta del dashboard, comprobar permisos
    if (
        user &&
        !request.nextUrl.pathname.startsWith('/login') &&
        !request.nextUrl.pathname.startsWith('/auth') &&
        !request.nextUrl.pathname.startsWith('/api')
    ) {
        const role = user.app_metadata?.role || 'admin'
        const pathname = request.nextUrl.pathname

        if (!canAccessRoute(role, pathname)) {
            // Redirigir a la ruta por defecto del rol
            const url = request.nextUrl.clone()
            url.pathname = getDefaultRoute(role)
            return NextResponse.redirect(url)
        }
    }

    return supabaseResponse
}

// Aplicar middleware a todas las rutas excepto assets estáticos
export const config = {
    matcher: [
        '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
    ],
}
