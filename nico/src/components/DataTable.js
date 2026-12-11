'use client'

// Tabla ordenable con paginación reutilizable — dark mode compatible
import { useState, useMemo } from 'react'

/**
 * Componente de tabla con ordenación y paginación
 * @param {Object} props
 * @param {Array} props.columns - Definición de columnas [{ key, label, sortable, render }]
 * @param {Array} props.data - Datos a mostrar
 * @param {number} props.pageSize - Filas por página (por defecto 10)
 * @param {string} props.emptyMessage - Mensaje cuando no hay datos
 * @param {boolean} props.loading - Estado de carga
 */
export default function DataTable({
    columns = [],
    data = [],
    pageSize = 10,
    emptyMessage = 'No hay datos para mostrar',
    loading = false,
    rowStyle,
}) {
    const [sortConfig, setSortConfig] = useState({ key: null, direction: 'asc' })
    const [currentPage, setCurrentPage] = useState(1)

    // Ordenar datos
    const sortedData = useMemo(() => {
        if (!sortConfig.key) return data
        return [...data].sort((a, b) => {
            const aVal = a[sortConfig.key]
            const bVal = b[sortConfig.key]
            if (aVal == null) return 1
            if (bVal == null) return -1
            if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1
            if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1
            return 0
        })
    }, [data, sortConfig])

    // Paginar datos
    const totalPages = Math.ceil(sortedData.length / pageSize)
    const paginatedData = sortedData.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize
    )

    // Cambiar ordenación al clicar en cabecera
    const handleSort = (key) => {
        setSortConfig(prev => ({
            key,
            direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
        }))
        setCurrentPage(1)
    }

    // Icono de ordenación
    const SortIcon = ({ columnKey }) => {
        if (sortConfig.key !== columnKey) {
            return (
                <svg className="w-4 h-4 ml-1" style={{ color: 'var(--text-muted)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
                </svg>
            )
        }
        return (
            <svg className="w-4 h-4 ml-1" style={{ color: 'var(--color-primary-500)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d={sortConfig.direction === 'asc' ? 'M5 15l7-7 7 7' : 'M19 9l-7 7-7-7'}
                />
            </svg>
        )
    }

    // Estado de carga
    if (loading) {
        return (
            <div className="card p-8 flex items-center justify-center">
                <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                    <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    <span>Cargando...</span>
                </div>
            </div>
        )
    }

    return (
        <div className="card overflow-hidden">
            <div className="overflow-x-auto">
                <table className="w-full">
                    {/* Cabecera */}
                    <thead>
                        <tr style={{ borderBottom: '1px solid var(--border-color)', backgroundColor: 'var(--bg-table-header)', backdropFilter: 'blur(8px)' }}>
                            {columns.map(col => (
                                <th
                                    key={col.key}
                                    className={`px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider ${col.sortable !== false ? 'cursor-pointer select-none' : ''
                                        }`}
                                    style={{ color: 'var(--text-secondary)' }}
                                    onClick={() => col.sortable !== false && handleSort(col.key)}
                                    onMouseEnter={e => {
                                        if (col.sortable !== false) e.currentTarget.style.backgroundColor = 'var(--bg-hover)'
                                    }}
                                    onMouseLeave={e => {
                                        if (col.sortable !== false) e.currentTarget.style.backgroundColor = 'transparent'
                                    }}
                                >
                                    <div className="flex items-center whitespace-nowrap">
                                        {col.label}
                                        {col.sortable !== false && <SortIcon columnKey={col.key} />}
                                    </div>
                                </th>
                            ))}
                        </tr>
                    </thead>

                    {/* Cuerpo */}
                    <tbody>
                        {paginatedData.length === 0 ? (
                            <tr>
                                <td colSpan={columns.length} className="px-4 py-12 text-center" style={{ color: 'var(--text-muted)' }}>
                                    {emptyMessage}
                                </td>
                            </tr>
                        ) : (
                            paginatedData.map((row, i) => (
                                <tr
                                    key={row.id || i}
                                    className="transition-colors"
                                    style={{ borderBottom: '1px solid var(--border-light)', transition: 'background-color 0.2s ease', ...(rowStyle ? rowStyle(row) : {}) }}
                                    onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)' }}
                                    onMouseLeave={e => { e.currentTarget.style.backgroundColor = rowStyle?.(row)?.backgroundColor || 'transparent' }}
                                >
                                    {columns.map(col => (
                                        <td key={col.key} className="px-4 py-3 text-sm" style={{ color: 'var(--text-primary)' }}>
                                            {col.render ? col.render(row) : row[col.key]}
                                        </td>
                                    ))}
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {/* Paginación */}
            {totalPages > 1 && (
                <div
                    className="flex items-center justify-between px-4 py-3"
                    style={{ borderTop: '1px solid var(--border-color)', backgroundColor: 'var(--bg-table-header)' }}
                >
                    <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                        Mostrando {(currentPage - 1) * pageSize + 1} a{' '}
                        {Math.min(currentPage * pageSize, sortedData.length)} de{' '}
                        {sortedData.length} registros
                    </span>
                    <div className="flex gap-1">
                        <button
                            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                            disabled={currentPage === 1}
                            className="px-3 py-1.5 text-sm rounded-md border disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                            style={{
                                borderColor: 'var(--glass-border)',
                                color: 'var(--text-secondary)',
                                backgroundColor: 'var(--bg-card)',
                                backdropFilter: 'blur(8px)',
                            }}
                        >
                            Anterior
                        </button>
                        {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
                            let page
                            if (totalPages <= 5) {
                                page = i + 1
                            } else if (currentPage <= 3) {
                                page = i + 1
                            } else if (currentPage >= totalPages - 2) {
                                page = totalPages - 4 + i
                            } else {
                                page = currentPage - 2 + i
                            }
                            return (
                                <button
                                    key={page}
                                    onClick={() => setCurrentPage(page)}
                                    className="px-3 py-1.5 text-sm rounded-md border transition-colors"
                                    style={{
                                        borderColor: currentPage === page ? 'rgba(59,130,246,0.4)' : 'var(--glass-border)',
                                        backgroundColor: currentPage === page ? 'rgba(59,130,246,0.15)' : 'var(--bg-card)',
                                        color: currentPage === page ? '#60a5fa' : 'var(--text-secondary)',
                                        boxShadow: currentPage === page ? '0 0 12px rgba(59,130,246,0.15)' : 'none',
                                        backdropFilter: 'blur(8px)',
                                    }}
                                >
                                    {page}
                                </button>
                            )
                        })}
                        <button
                            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                            disabled={currentPage === totalPages}
                            className="px-3 py-1.5 text-sm rounded-md border disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                            style={{
                                borderColor: 'var(--glass-border)',
                                color: 'var(--text-secondary)',
                                backgroundColor: 'var(--bg-card)',
                                backdropFilter: 'blur(8px)',
                            }}
                        >
                            Siguiente
                        </button>
                    </div>
                </div>
            )}
        </div>
    )
}
