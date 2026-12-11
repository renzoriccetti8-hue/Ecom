// Layout raíz de la aplicación — fuente Inter + providers globales
import './globals.css'
import { ToastProvider } from '@/components/Toast'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Lovia Cosmetics — Semáforo',
  description: 'Panel de incidencias y atención al cliente de Lovia Cosmetics',
}

export default function RootLayout({ children }) {
  const sb = { url: process.env.SUPABASE_URL || '', key: process.env.SUPABASE_ANON_KEY || '' }
  return (
    <html lang="es" style={{ fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" }} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: 'window.__SB=' + JSON.stringify(sb) + ';' }} />
        {/* Script inline para evitar flash de tema incorrecto */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var theme = localStorage.getItem('aurea-theme');
                  if (theme === 'dark') {
                    document.documentElement.setAttribute('data-theme', 'dark');
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body suppressHydrationWarning>
        <ToastProvider>
          {children}
        </ToastProvider>
      </body>
    </html>
  )
}
