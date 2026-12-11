'use client'

// Layout del dashboard — contiene Sidebar + Header + contenido principal
// Gestiona los filtros globales via FilterContext
import { useState, useEffect } from 'react'
import Sidebar from '@/components/Sidebar'
import Header from '@/components/Header'
import { FilterProvider, FilterUpdateProvider } from '@/lib/FilterContext'

export default function DashboardLayout({ children }) {
    // Estado del sidebar para responsive
    const [sidebarOpen, setSidebarOpen] = useState(false)
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

    // Estado global de filtros
    const [filters, setFilters] = useState(() => {
        const hoy = new Date()
        const fin = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`
        const inicioMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1)
        const inicio = `${inicioMes.getFullYear()}-${String(inicioMes.getMonth() + 1).padStart(2, '0')}-${String(inicioMes.getDate()).padStart(2, '0')}`
        return { fechaInicio: inicio, fechaFin: fin, productoId: '' }
    })

    // Cargar preferencia de colapso desde localStorage
    useEffect(() => {
        const saved = localStorage.getItem('aurea-sidebar-collapsed')
        if (saved === 'true') setSidebarCollapsed(true)
    }, [])

    const handleToggleCollapse = () => {
        const next = !sidebarCollapsed
        setSidebarCollapsed(next)
        localStorage.setItem('aurea-sidebar-collapsed', String(next))
    }

    const handleFilterChange = (keyOrObj, value) => {
        if (typeof keyOrObj === 'object') {
            // Batch update (e.g. { fechaInicio: '...', fechaFin: '...' })
            setFilters(prev => ({ ...prev, ...keyOrObj }))
        } else {
            setFilters(prev => ({ ...prev, [keyOrObj]: value }))
        }
    }

    return (
        <FilterProvider value={filters}>
            <FilterUpdateProvider value={handleFilterChange}>
            <div className="min-h-screen" style={{ backgroundColor: 'var(--bg-page)' }}>
                {/* Sidebar de navegación */}
                <Sidebar
                    isOpen={sidebarOpen}
                    onClose={() => setSidebarOpen(false)}
                    collapsed={sidebarCollapsed}
                    onToggleCollapse={handleToggleCollapse}
                />

                {/* Contenido principal (a la derecha del sidebar) */}
                <div
                    className="min-h-screen flex flex-col content-transition"
                    style={{ paddingLeft: 0 }}
                >
                    {/* On lg+ screens, apply sidebar offset via CSS */}
                    <style>{`
                        @media (min-width: 1024px) {
                            .content-transition { padding-left: var(--sidebar-${sidebarCollapsed ? 'collapsed-' : ''}width) !important; }
                        }
                    `}</style>
                    {/* Header superior */}
                    <Header
                        onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
                        filters={filters}
                        onFilterChange={handleFilterChange}
                    />

                    {/* Área de contenido de la página */}
                    <main className="flex-1 p-4 lg:p-6">
                        {children}
                    </main>
                </div>
            </div>
            </FilterUpdateProvider>
        </FilterProvider>
    )
}
