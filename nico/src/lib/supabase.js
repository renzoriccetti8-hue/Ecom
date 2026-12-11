// Cliente de Supabase para el navegador (componentes cliente)
// La URL y la clave anon llegan en tiempo de ejecución desde el layout raíz
// (window.__SB), así la imagen Docker no necesita la clave al compilarse.
import { createBrowserClient } from '@supabase/ssr'

function runtimeConfig() {
  if (typeof window !== 'undefined' && window.__SB && window.__SB.url) return window.__SB
  return {
    url: process.env.SUPABASE_URL || 'https://placeholder.supabase.co',
    key: process.env.SUPABASE_ANON_KEY || 'placeholder-key',
  }
}

export function createClient() {
  const { url, key } = runtimeConfig()
  return createBrowserClient(url, key)
}
