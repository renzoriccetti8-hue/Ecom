// Cliente de Supabase para el navegador (componentes cliente)
import { createBrowserClient } from '@supabase/ssr'

// Crear cliente de Supabase para uso en el navegador
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
}
