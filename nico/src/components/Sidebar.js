'use client'

// Sidebar de navegación lateral con soporte responsive y modo colapsado
// Filtra los items del menú según el rol del usuario (admin/atc)
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { filterMenuItems } from '@/lib/roles'

// Definición de los items del menú con iconos SVG inline
const menuItems = [
    {
        label: 'Panel',
        href: '/',
        icon: (
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75}
                    d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
            </svg>
        ),
    },
    {
        label: 'Semáforo',
        href: '/semaforo',
        icon: (
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75}
                    d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM12 7a1 1 0 110 2 1 1 0 010-2zm0 4a1 1 0 110 2 1 1 0 010-2zm0 4a1 1 0 110 2 1 1 0 010-2z" />
            </svg>
        ),
    },
    {
        label: 'Rendimiento',
        href: '/rendimiento',
        icon: (
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75}
                    d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
            </svg>
        ),
    },
    {
        label: 'Ads Studio',
        href: '/ads-studio',
        icon: (
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75}
                    d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
        ),
    },
    {
        label: 'Operaciones',
        href: '/compras',
        icon: (
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75}
                    d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
            </svg>
        ),
    },
]

export default function Sidebar({ isOpen, onClose, collapsed, onToggleCollapse }) {
    const pathname = usePathname()
    const [userRole, setUserRole] = useState('admin')

    // Obtener el rol del usuario autenticado
    useEffect(() => {
        const supabase = createClient()
        supabase.auth.getUser().then(({ data: { user } }) => {
            if (user?.app_metadata?.role) {
                setUserRole(user.app_metadata.role)
            }
        })
    }, [])

    // Filtrar items del menú según el rol
    const visibleItems = filterMenuItems(userRole, menuItems)

    return (
        <>
            {/* Overlay para móvil */}
            {isOpen && (
                <div
                    className="fixed inset-0 z-40 lg:hidden"
                    onClick={onClose}
                    style={{ backgroundColor: 'rgba(0,0,0,0.3)', animation: 'fadeIn 0.2s ease' }}
                />
            )}

            {/* Sidebar */}
            <aside
                className={`
                    fixed top-0 left-0 h-full z-50 flex flex-col
                    border-r transition-all duration-200 ease-in-out
                    lg:z-30
                    ${isOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
                `}
                style={{
                    width: collapsed ? 'var(--sidebar-collapsed-width)' : 'var(--sidebar-width)',
                    backgroundColor: 'var(--bg-sidebar)',
                    borderColor: 'var(--border-color)',
                    backdropFilter: 'blur(24px)',
                    WebkitBackdropFilter: 'blur(24px)',
                }}
            >
                {/* Logo / Nombre */}
                <div className="h-16 flex items-center border-b"
                    style={{
                        borderColor: 'rgba(255,255,255,0.04)',
                        padding: collapsed ? '0 0.75rem' : '0 1.5rem',
                        justifyContent: collapsed ? 'center' : 'flex-start',
                    }}
                >
                    <div
                        className="flex items-center gap-3"
                        onClick={collapsed ? onToggleCollapse : undefined}
                        style={{ cursor: collapsed ? 'pointer' : 'default' }}
                        title={collapsed ? 'Expandir menú' : undefined}
                    >
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                            style={{ background: 'linear-gradient(135deg, #3b82f6, #2563eb)', boxShadow: '0 2px 12px rgba(59,130,246,0.3)' }}>
                            <span className="text-white font-bold text-sm">A</span>
                        </div>
                        {!collapsed && (
                            <div>
                                <h1 className="text-base font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>Lovia Cosmetics</h1>
                                <p className="text-[10px] -mt-0.5" style={{ color: 'var(--text-muted)' }}>Gestión de Stock</p>
                            </div>
                        )}
                    </div>

                    {/* Botón cerrar (solo móvil) */}
                    {!collapsed && (
                        <button
                            onClick={onClose}
                            className="ml-auto p-1.5 rounded-md lg:hidden"
                            style={{ color: 'var(--text-muted)' }}
                        >
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    )}
                </div>

                {/* Navegación */}
                <nav className="flex-1 py-4 space-y-1 overflow-y-auto" style={{ padding: collapsed ? '1rem 0.5rem' : '1rem 0.75rem' }}>
                    {visibleItems.map(item => {
                        const isActive = pathname === item.href ||
                            (item.href !== '/' && pathname.startsWith(item.href))

                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                onClick={onClose}
                                title={collapsed ? item.label : undefined}
                                className={`
                                    flex items-center rounded-lg text-sm font-medium
                                    transition-all duration-150
                                `}
                                style={{
                                    gap: collapsed ? 0 : '0.75rem',
                                    padding: collapsed ? '0.625rem' : '0.625rem 0.75rem',
                                    justifyContent: collapsed ? 'center' : 'flex-start',
                                    backgroundColor: isActive ? 'rgba(59,130,246,0.1)' : 'transparent',
                                    color: isActive ? '#60a5fa' : 'var(--text-secondary)',
                                    borderLeft: isActive ? '2px solid #3b82f6' : '2px solid transparent',
                                    boxShadow: isActive ? '0 0 20px rgba(59,130,246,0.06)' : 'none',
                                }}
                                onMouseEnter={e => {
                                    if (!isActive) {
                                        e.currentTarget.style.backgroundColor = 'var(--bg-hover)'
                                        e.currentTarget.style.color = 'var(--text-primary)'
                                    }
                                }}
                                onMouseLeave={e => {
                                    if (!isActive) {
                                        e.currentTarget.style.backgroundColor = 'transparent'
                                        e.currentTarget.style.color = 'var(--text-secondary)'
                                    }
                                }}
                            >
                                <span style={{ color: isActive ? '#60a5fa' : 'var(--text-muted)', transition: 'color 0.3s ease' }}>
                                    {item.icon}
                                </span>
                                {!collapsed && item.label}
                            </Link>
                        )
                    })}
                </nav>

                {/* Pie del sidebar: botón colapsar */}
                <div className="border-t" style={{ borderColor: 'rgba(255,255,255,0.04)', padding: collapsed ? '0.75rem 0.5rem' : '0.75rem 1rem' }}>
                    <button
                        onClick={onToggleCollapse}
                        className="hidden lg:flex items-center justify-center w-full rounded-lg text-xs transition-colors"
                        style={{
                            padding: '0.5rem',
                            color: 'var(--text-muted)',
                            gap: collapsed ? 0 : '0.5rem',
                        }}
                        onMouseEnter={e => {
                            e.currentTarget.style.backgroundColor = 'var(--bg-hover)'
                            e.currentTarget.style.color = 'var(--text-secondary)'
                        }}
                        onMouseLeave={e => {
                            e.currentTarget.style.backgroundColor = 'transparent'
                            e.currentTarget.style.color = 'var(--text-muted)'
                        }}
                        title={collapsed ? 'Expandir menú' : 'Colapsar menú'}
                    >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            {collapsed ? (
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 5l7 7-7 7M5 5l7 7-7 7" />
                            ) : (
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
                            )}
                        </svg>
                        {!collapsed && 'Comprimir'}
                    </button>
                    {!collapsed && (
                        <div className="flex items-center justify-end gap-2 text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                            v1.0
                            <div className="w-2 h-2 rounded-full bg-green-400" />
                        </div>
                    )}
                </div>
            </aside>
        </>
    )
}
