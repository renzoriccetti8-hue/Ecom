'use client'

// Página de login — autenticación con Supabase Auth — Liquid Glass
import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase'
import { useRouter } from 'next/navigation'

export default function LoginPage() {
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const router = useRouter()
    const supabase = createClient()

    // Force dark mode on login
    useEffect(() => {
        document.documentElement.setAttribute('data-theme', 'dark')
    }, [])

    // Manejar envío del formulario de login
    const handleLogin = async (e) => {
        e.preventDefault()
        setLoading(true)
        setError('')

        const { error: authError } = await supabase.auth.signInWithPassword({
            email,
            password,
        })

        if (authError) {
            setError('Credenciales incorrectas. Verifica tu email y contraseña.')
            setLoading(false)
            return
        }

        // Login exitoso, redirigir al dashboard
        router.push('/')
        router.refresh()
    }

    return (
        <div className="min-h-screen flex items-center justify-center p-4" style={{
            background: 'linear-gradient(135deg, #08090f 0%, #0d1020 30%, #111633 60%, #08090f 100%)',
        }}>
            {/* Ambient glow effects */}
            <div style={{
                position: 'fixed', top: '20%', left: '30%', width: '400px', height: '400px',
                background: 'radial-gradient(circle, rgba(59,130,246,0.08) 0%, transparent 70%)',
                borderRadius: '50%', filter: 'blur(60px)', pointerEvents: 'none',
            }} />
            <div style={{
                position: 'fixed', bottom: '20%', right: '25%', width: '300px', height: '300px',
                background: 'radial-gradient(circle, rgba(139,92,246,0.06) 0%, transparent 70%)',
                borderRadius: '50%', filter: 'blur(60px)', pointerEvents: 'none',
            }} />

            <div className="w-full max-w-sm" style={{ animation: 'glassShimmer 0.6s cubic-bezier(0.4, 0, 0.2, 1) forwards' }}>
                {/* Logo y título */}
                <div className="text-center mb-8">
                    <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4" style={{
                        background: 'linear-gradient(135deg, #3b82f6, #2563eb)',
                        boxShadow: '0 4px 24px rgba(59,130,246,0.35)',
                    }}>
                        <span className="text-white font-bold text-xl">A</span>
                    </div>
                    <h1 className="text-2xl font-bold" style={{ color: '#eef0f6' }}>Lovia Cosmetics</h1>
                    <p className="text-sm mt-1" style={{ color: '#555d73' }}>Gestión de Stock y Escalado</p>
                </div>

                {/* Formulario de login — Glass Card */}
                <div className="p-6 rounded-2xl" style={{
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.07)',
                    backdropFilter: 'blur(20px)',
                    WebkitBackdropFilter: 'blur(20px)',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.4), 0 0 60px rgba(59,130,246,0.04)',
                }}>
                    <form onSubmit={handleLogin} className="space-y-4">
                        {/* Campo email */}
                        <div>
                            <label htmlFor="email" className="block text-sm font-medium mb-1.5" style={{ color: '#8b92a5' }}>
                                Email
                            </label>
                            <input
                                id="email"
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                className="w-full px-3 py-2.5 rounded-xl text-sm outline-none transition-all duration-300"
                                style={{
                                    background: 'rgba(255,255,255,0.04)',
                                    border: '1px solid rgba(255,255,255,0.07)',
                                    color: '#eef0f6',
                                    colorScheme: 'dark',
                                }}
                                onFocus={e => { e.target.style.borderColor = 'rgba(59,130,246,0.4)'; e.target.style.boxShadow = '0 0 0 3px rgba(59,130,246,0.1), 0 0 20px rgba(59,130,246,0.06)' }}
                                onBlur={e => { e.target.style.borderColor = 'rgba(255,255,255,0.07)'; e.target.style.boxShadow = 'none' }}
                                placeholder="tu@email.com"
                                required
                                autoFocus
                            />
                        </div>

                        {/* Campo contraseña */}
                        <div>
                            <label htmlFor="password" className="block text-sm font-medium mb-1.5" style={{ color: '#8b92a5' }}>
                                Contraseña
                            </label>
                            <input
                                id="password"
                                type="password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className="w-full px-3 py-2.5 rounded-xl text-sm outline-none transition-all duration-300"
                                style={{
                                    background: 'rgba(255,255,255,0.04)',
                                    border: '1px solid rgba(255,255,255,0.07)',
                                    color: '#eef0f6',
                                    colorScheme: 'dark',
                                }}
                                onFocus={e => { e.target.style.borderColor = 'rgba(59,130,246,0.4)'; e.target.style.boxShadow = '0 0 0 3px rgba(59,130,246,0.1), 0 0 20px rgba(59,130,246,0.06)' }}
                                onBlur={e => { e.target.style.borderColor = 'rgba(255,255,255,0.07)'; e.target.style.boxShadow = 'none' }}
                                placeholder="••••••••"
                                required
                            />
                        </div>

                        {/* Mensaje de error */}
                        {error && (
                            <div className="flex items-center gap-2 text-sm rounded-xl px-3 py-2" style={{
                                background: 'rgba(239,68,68,0.1)',
                                border: '1px solid rgba(239,68,68,0.15)',
                                color: '#fca5a5',
                            }}>
                                <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                                        d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                                {error}
                            </div>
                        )}

                        {/* Botón de login */}
                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium text-white transition-all duration-300 disabled:opacity-40 disabled:cursor-not-allowed"
                            style={{
                                background: 'linear-gradient(135deg, #3b82f6, #2563eb)',
                                border: '1px solid rgba(255,255,255,0.1)',
                                boxShadow: '0 4px 16px rgba(59,130,246,0.3)',
                            }}
                            onMouseEnter={e => { if (!loading) { e.currentTarget.style.boxShadow = '0 4px 24px rgba(59,130,246,0.45)'; e.currentTarget.style.transform = 'translateY(-1px)' }}}
                            onMouseLeave={e => { e.currentTarget.style.boxShadow = '0 4px 16px rgba(59,130,246,0.3)'; e.currentTarget.style.transform = 'translateY(0)' }}
                        >
                            {loading ? (
                                <>
                                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                    </svg>
                                    Iniciando sesión...
                                </>
                            ) : (
                                'Iniciar sesión'
                            )}
                        </button>
                    </form>
                </div>

                {/* Pie */}
                <p className="text-center text-xs mt-6" style={{ color: '#3d4255' }}>
                    © 2026 Lovia Cosmetics. Panel de gestión interno.
                </p>
            </div>
        </div>
    )
}
