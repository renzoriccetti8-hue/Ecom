// Cliente de Supabase para el servidor (middleware, server components)
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

// Crear cliente de Supabase para uso en el servidor
export async function createServerSupabaseClient() {
    const cookieStore = await cookies()

    return createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        {
            cookies: {
                getAll() {
                    return cookieStore.getAll()
                },
                setAll(cookiesToSet) {
                    try {
                        cookiesToSet.forEach(({ name, value, options }) =>
                            cookieStore.set(name, value, options)
                        )
                    } catch {
                        // setAll se llama desde Server Components donde no se puede setear cookies
                        // Se puede ignorar si el middleware ya refresca la sesión
                    }
                },
            },
        }
    )
}
