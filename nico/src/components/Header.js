'use client'

// Header superior con filtros globales, toggle dark mode, y cerrar sesión
// Incluye selector de presets de fecha estilo Shopify
import { useState, useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase'

const DATE_PRESETS = [
    { label: 'Hoy', days: 0, type: 'today' },
    { label: 'Ayer', days: 1, type: 'yesterday' },
    { label: 'Últimos 7 días', days: 7 },
    { label: 'Últimos 14 días', days: 14 },
    { label: 'Últimos 30 días', days: 30 },
    { label: 'Últimos 90 días', days: 90 },
    { label: 'Este mes', type: 'this_month' },
    { label: 'Mes pasado', type: 'last_month' },
]

function getPresetDates(preset) {
    const hoy = new Date()
    const today = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())

    if (preset.type === 'today') {
        return { inicio: today, fin: today }
    }
    if (preset.type === 'yesterday') {
        const ayer = new Date(today)
        ayer.setDate(ayer.getDate() - 1)
        return { inicio: ayer, fin: ayer }
    }
    if (preset.type === 'this_month') {
        const inicioMes = new Date(today.getFullYear(), today.getMonth(), 1)
        return { inicio: inicioMes, fin: today }
    }
    if (preset.type === 'last_month') {
        const inicioMesPasado = new Date(today.getFullYear(), today.getMonth() - 1, 1)
        const finMesPasado = new Date(today.getFullYear(), today.getMonth(), 0)
        return { inicio: inicioMesPasado, fin: finMesPasado }
    }
    // Default: últimos N días
    const inicio = new Date(today)
    inicio.setDate(inicio.getDate() - (preset.days - 1))
    return { inicio, fin: today }
}

function formatDate(d) {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
}

export default function Header({ onToggleSidebar, filters, onFilterChange }) {
    const [productos, setProductos] = useState([])
    const [darkMode, setDarkMode] = useState(false)
    const [showPresets, setShowPresets] = useState(false)
    const [activePreset, setActivePreset] = useState('Este mes')
    const dropdownRef = useRef(null)
    const supabase = createClient()

    // Cargar lista de productos para el selector global
    useEffect(() => {
        async function cargarProductos() {
            const { data } = await supabase
                .from('productos')
                .select('id, nombre')
                .eq('activo', true)
                .order('nombre')
            if (data) setProductos(data)
        }
        cargarProductos()

        // Leer tema actual
        const theme = document.documentElement.getAttribute('data-theme')
        setDarkMode(theme === 'dark')
    }, [])

    // Cerrar dropdown al hacer click fuera
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
                setShowPresets(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    // Toggle dark mode
    const toggleDarkMode = () => {
        const next = !darkMode
        setDarkMode(next)
        if (next) {
            document.documentElement.setAttribute('data-theme', 'dark')
            localStorage.setItem('aurea-theme', 'dark')
        } else {
            document.documentElement.removeAttribute('data-theme')
            localStorage.setItem('aurea-theme', 'light')
        }
    }

    // Cerrar sesión
    const handleLogout = async () => {
        await supabase.auth.signOut()
        window.location.href = '/login'
    }

    // Seleccionar un preset de fecha
    const selectPreset = (preset) => {
        const { inicio, fin } = getPresetDates(preset)
        onFilterChange?.({ fechaInicio: formatDate(inicio), fechaFin: formatDate(fin) })
        setActivePreset(preset.label)
        setShowPresets(false)
    }

    return (
        <header
            className="h-14 flex items-center justify-between px-4 lg:px-6 sticky top-0 z-20 border-b"
            style={{
                backgroundColor: 'var(--bg-header)',
                borderColor: 'var(--border-color)',
                backdropFilter: 'blur(20px)',
                WebkitBackdropFilter: 'blur(20px)',
            }}
        >
            {/* Lado izquierdo: hamburguesa + título */}
            <div className="flex items-center gap-3">
                {/* Botón hamburguesa (solo móvil) */}
                <button
                    onClick={onToggleSidebar}
                    className="p-2 rounded-md lg:hidden"
                    style={{ color: 'var(--text-secondary)' }}
                >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                    </svg>
                </button>

                <h2 className="text-sm font-medium hidden sm:block" style={{ color: 'var(--text-secondary)' }}>
                    Panel de Gestión
                </h2>
            </div>

            {/* Filtros globales + acciones */}
            <div className="flex items-center gap-2">
                {/* Selector de rango de fechas con presets */}
                <div className="relative" ref={dropdownRef}>
                    <button
                        onClick={() => setShowPresets(!showPresets)}
                        className="flex items-center gap-2 rounded-lg px-3 py-1.5 border text-xs font-medium transition-colors"
                        style={{
                            backgroundColor: 'var(--bg-input)',
                            borderColor: showPresets ? 'rgba(59,130,246,0.4)' : 'var(--glass-border)',
                            color: 'var(--text-secondary)',
                            backdropFilter: 'blur(8px)',
                            WebkitBackdropFilter: 'blur(8px)',
                        }}
                    >
                        <svg className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                                d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                        <span>{activePreset}</span>
                        <svg className="w-3 h-3" style={{ color: 'var(--text-muted)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                        </svg>
                    </button>

                    {/* Dropdown de presets */}
                    {showPresets && (
                        <div
                            className="absolute right-0 top-full mt-1 rounded-xl overflow-hidden"
                            style={{
                                backgroundColor: 'var(--bg-dropdown)',
                                border: '1px solid var(--glass-border)',
                                backdropFilter: 'blur(24px)',
                                WebkitBackdropFilter: 'blur(24px)',
                                boxShadow: '0 8px 32px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.08)',
                                width: 'min(340px, calc(100vw - 2rem))',
                                zIndex: 50,
                            }}
                        >
                            <div className="flex">
                                {/* Lista de presets */}
                                <div className="w-[160px] border-r py-1" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                                    {DATE_PRESETS.map((preset) => (
                                        <button
                                            key={preset.label}
                                            onClick={() => selectPreset(preset)}
                                            className="w-full text-left px-3 py-2 text-xs transition-colors flex items-center justify-between"
                                            style={{
                                                color: activePreset === preset.label ? 'var(--color-primary)' : 'var(--text-secondary)',
                                                backgroundColor: activePreset === preset.label ? 'var(--bg-hover)' : 'transparent',
                                            }}
                                            onMouseEnter={e => { if (activePreset !== preset.label) e.currentTarget.style.backgroundColor = 'var(--bg-hover)' }}
                                            onMouseLeave={e => { if (activePreset !== preset.label) e.currentTarget.style.backgroundColor = 'transparent' }}
                                        >
                                            <span>{preset.label}</span>
                                            {activePreset === preset.label && (
                                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                                </svg>
                                            )}
                                        </button>
                                    ))}
                                </div>
                                {/* Fechas personalizadas */}
                                <div className="flex-1 p-3 flex flex-col gap-2">
                                    <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                        Rango personalizado
                                    </span>
                                    <div className="flex flex-col gap-1.5">
                                        <label className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Desde</label>
                                        <input
                                            type="date"
                                            className="w-full rounded-md px-2 py-1.5 text-xs outline-none border"
                                            style={{
                                                backgroundColor: 'var(--bg-input)',
                                                borderColor: 'var(--border-color)',
                                                color: 'var(--text-secondary)',
                                                colorScheme: darkMode ? 'dark' : 'light',
                                            }}
                                            value={filters?.fechaInicio || ''}
                                            onChange={e => {
                                                onFilterChange?.('fechaInicio', e.target.value)
                                                setActivePreset('Personalizado')
                                            }}
                                        />
                                    </div>
                                    <div className="flex flex-col gap-1.5">
                                        <label className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Hasta</label>
                                        <input
                                            type="date"
                                            className="w-full rounded-md px-2 py-1.5 text-xs outline-none border"
                                            style={{
                                                backgroundColor: 'var(--bg-input)',
                                                borderColor: 'var(--border-color)',
                                                color: 'var(--text-secondary)',
                                                colorScheme: darkMode ? 'dark' : 'light',
                                            }}
                                            value={filters?.fechaFin || ''}
                                            onChange={e => {
                                                onFilterChange?.('fechaFin', e.target.value)
                                                setActivePreset('Personalizado')
                                            }}
                                        />
                                    </div>
                                    <button
                                        onClick={() => setShowPresets(false)}
                                        className="mt-1 w-full rounded-md px-3 py-1.5 text-xs font-medium text-white transition-colors"
                                        style={{ backgroundColor: 'var(--color-primary)' }}
                                        onMouseEnter={e => e.currentTarget.style.opacity = '0.9'}
                                        onMouseLeave={e => e.currentTarget.style.opacity = '1'}
                                    >
                                        Aplicar
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Selector de producto movido a cada página individual */}

                {/* Toggle dark mode */}
                <button
                    onClick={toggleDarkMode}
                    className="p-2 rounded-md transition-colors"
                    style={{ color: 'var(--text-muted)' }}
                    onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'var(--bg-hover)' }}
                    onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent' }}
                    title={darkMode ? 'Modo claro' : 'Modo oscuro'}
                >
                    {darkMode ? (
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75}
                                d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                        </svg>
                    ) : (
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75}
                                d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                        </svg>
                    )}
                </button>

                {/* Botón cerrar sesión */}
                <button
                    onClick={handleLogout}
                    className="p-2 rounded-md transition-colors"
                    style={{ color: 'var(--text-muted)' }}
                    onMouseEnter={e => {
                        e.currentTarget.style.color = 'var(--color-danger)'
                        e.currentTarget.style.backgroundColor = 'var(--bg-hover)'
                    }}
                    onMouseLeave={e => {
                        e.currentTarget.style.color = 'var(--text-muted)'
                        e.currentTarget.style.backgroundColor = 'transparent'
                    }}
                    title="Cerrar sesión"
                >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75}
                            d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                    </svg>
                </button>
            </div>
        </header>
    )
}
