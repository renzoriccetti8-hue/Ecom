'use client'

// Historial de Briefs generados
// Lista completa con filtros por producto y links a Drive
import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase'
import Link from 'next/link'

export default function HistorialPage() {
    const supabase = createClient()
    const [briefs, setBriefs] = useState([])
    const [productos, setProductos] = useState([])
    const [selectedProducto, setSelectedProducto] = useState('all')
    const [loading, setLoading] = useState(true)
    const [expandedBrief, setExpandedBrief] = useState(null)
    const [deletingId, setDeletingId] = useState(null)
    const [toast, setToast] = useState(null)
    const [productColorMap, setProductColorMap] = useState({})

    useEffect(() => {
        async function loadData() {
            setLoading(true)
            const [briefsRes, prodRes] = await Promise.all([
                supabase.from('briefs_ads').select('*').order('created_at', { ascending: false }),
                supabase.from('ads_productos_config').select('id, producto').order('producto'),
            ])
            if (briefsRes.data) setBriefs(briefsRes.data)
            if (prodRes.data) setProductos(prodRes.data)
            setLoading(false)
        }
        loadData()
    }, [])

    // Cargar colores de productos
    useEffect(() => {
        async function loadColors() {
            const { data } = await supabase.from('productos').select('slug, color, nombre')
            if (data) {
                const map = {}
                data.forEach(p => {
                    if (p.slug) map[p.slug] = p.color || '#60a5fa'
                    if (p.nombre) map[p.nombre.toLowerCase()] = p.color || '#60a5fa'
                })
                setProductColorMap(map)
            }
        }
        loadColors()
    }, [])

    const getProductColor = (name) => {
        const n = (name || '').toLowerCase()
        let hex = '#60a5fa'
        for (const [key, color] of Object.entries(productColorMap)) {
            if (n.includes(key)) { hex = color; break }
        }
        const r = parseInt(hex.slice(1,3), 16)
        const g = parseInt(hex.slice(3,5), 16)
        const b = parseInt(hex.slice(5,7), 16)
        return { bg: `rgba(${r}, ${g}, ${b}, 0.1)`, border: `rgba(${r}, ${g}, ${b}, 0.2)`, text: hex }
    }

    const filteredBriefs = selectedProducto === 'all'
        ? briefs
        : briefs.filter(b => b.producto === selectedProducto)

    const formatDate = (dateStr) => {
        if (!dateStr) return '-'
        const d = new Date(dateStr)
        return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    }

    const handleDelete = async (brief) => {
        if (!confirm(`¿Borrar brief #${String(brief.batch_number || 0).padStart(3, '0')} "${brief.angulo_nombre}"?\n\nSe borra de la base de datos. Los archivos de Drive se mantienen.`)) return
        setDeletingId(brief.id)
        const { error } = await supabase.from('briefs_ads').delete().eq('id', brief.id)
        if (error) {
            setToast({ msg: `Error: ${error.message}`, type: 'error' })
        } else {
            setBriefs(prev => prev.filter(b => b.id !== brief.id))
            setToast({ msg: 'Brief eliminado', type: 'success' })
            if (expandedBrief === brief.id) setExpandedBrief(null)
        }
        setDeletingId(null)
        setTimeout(() => setToast(null), 3000)
    }

    return (
        <div className="space-y-6">
            {/* Toast */}
            {toast && (
                <div className="fixed top-4 right-4 z-50 p-4 rounded-xl shadow-lg" style={{
                    background: toast.type === 'error' ? 'rgba(239, 68, 68, 0.9)' : 'rgba(16, 185, 129, 0.9)',
                    color: 'white', backdropFilter: 'blur(12px)',
                }}>
                    <p className="text-sm font-medium">{toast.type === 'error' ? '❌' : '✅'} {toast.msg}</p>
                </div>
            )}
            {/* Header */}
            <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-3">
                    <Link href="/ads-studio" className="p-2 rounded-lg transition-colors"
                        style={{ color: 'var(--text-muted)' }}
                        onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-hover)'}
                        onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                        </svg>
                    </Link>
                    <div>
                        <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>
                            Historial de Briefs
                        </h1>
                        <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                            {filteredBriefs.length} brief{filteredBriefs.length !== 1 ? 's' : ''} generado{filteredBriefs.length !== 1 ? 's' : ''}
                        </p>
                    </div>
                </div>

                {/* Filtro por producto */}
                <div className="flex gap-1.5 flex-wrap">
                    <button
                        className={`badge text-xs cursor-pointer transition-all ${selectedProducto === 'all' ? 'badge-info' : 'badge-neutral'}`}
                        onClick={() => setSelectedProducto('all')}
                    >
                        Todos
                    </button>
                    {productos.map(p => (
                        <button key={p.id}
                            className={`badge text-xs cursor-pointer transition-all ${selectedProducto === p.producto ? 'badge-info' : 'badge-neutral'}`}
                            onClick={() => setSelectedProducto(p.producto)}
                        >
                            {p.producto}
                        </button>
                    ))}
                </div>
            </div>

            {/* Lista de briefs */}
            {loading ? (
                <div className="card p-8 text-center">
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Cargando historial...</p>
                </div>
            ) : filteredBriefs.length === 0 ? (
                <div className="card p-8 text-center">
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                        No hay briefs {selectedProducto !== 'all' ? `para "${selectedProducto}"` : 'generados aún'}
                    </p>
                </div>
            ) : (
                <div className="space-y-3">
                    {filteredBriefs.map((brief) => {
                        const bColor = getProductColor(brief.producto)
                        return (
                        <div key={brief.id} className="card p-0 overflow-hidden">
                            {/* Fila principal */}
                            <div
                                className="flex items-center gap-4 p-4 cursor-pointer transition-colors"
                                style={{ borderBottom: expandedBrief === brief.id ? '1px solid var(--border-color)' : 'none' }}
                                onClick={() => setExpandedBrief(expandedBrief === brief.id ? null : brief.id)}
                                onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-hover)'}
                                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                            >
                                {/* Batch number con color de producto */}
                                <div className="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0"
                                    style={{ background: bColor.bg, border: `1px solid ${bColor.border}` }}>
                                    <span className="text-sm font-bold" style={{ color: bColor.text }}>
                                        #{String(brief.batch_number || 0).padStart(3, '0')}
                                    </span>
                                </div>

                                {/* Info */}
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2">
                                        <p className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                            {brief.angulo_nombre || 'Sin ángulo'}
                                        </p>
                                        <span className="badge badge-neutral text-xs">{brief.producto}</span>
                                    </div>
                                    <div className="flex items-center gap-3 mt-1">
                                        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                            {formatDate(brief.created_at)}
                                        </span>
                                        {brief.duracion_estimada && (
                                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                                ⏱ ~{brief.duracion_estimada}s
                                            </span>
                                        )}
                                        {brief.estructura_elegida && (
                                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                                📐 {brief.estructura_elegida}
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {/* Actions */}
                                <div className="flex items-center gap-2 flex-shrink-0">
                                    {brief.drive_folder_url && (
                                        <a href={brief.drive_folder_url} target="_blank" rel="noopener noreferrer"
                                            className="btn-primary text-xs py-1 px-2"
                                            onClick={e => e.stopPropagation()}>
                                            📁 Carpeta
                                        </a>
                                    )}
                                    <button
                                        onClick={e => { e.stopPropagation(); handleDelete(brief) }}
                                        disabled={deletingId === brief.id}
                                        className="p-1.5 rounded-md transition-colors"
                                        style={{ color: 'var(--text-muted)' }}
                                        onMouseEnter={e => e.currentTarget.style.color = '#f87171'}
                                        onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}
                                        title="Eliminar brief"
                                    >
                                        {deletingId === brief.id ? (
                                            <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                            </svg>
                                        ) : (
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                                                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                            </svg>
                                        )}
                                    </button>
                                    <svg className="w-4 h-4 transition-transform" style={{
                                        color: 'var(--text-muted)',
                                        transform: expandedBrief === brief.id ? 'rotate(180deg)' : 'rotate(0deg)'
                                    }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                    </svg>
                                </div>
                            </div>

                            {/* Panel expandido */}
                            {expandedBrief === brief.id && (
                                <div className="p-4 space-y-4" style={{ background: 'rgba(0,0,0,0.15)' }}>
                                    {/* Script */}
                                    {brief.script_completo && (
                                        <div>
                                            <h4 className="text-xs font-semibold uppercase mb-2" style={{ color: 'var(--text-muted)' }}>
                                                {brief.estructura_elegida === 'doblaje-fiel-pt' ? 'Guion de doblaje (pt-PT)' : brief.estructura_elegida === 'doblaje-fiel' ? 'Guion de doblaje (es-ES)' : 'Script Voice-Over'}
                                            </h4>
                                            <div className="p-3 rounded-lg text-sm leading-relaxed"
                                                style={{ background: 'var(--bg-input)', color: 'var(--text-secondary)', border: '1px solid var(--glass-border)' }}>
                                                {brief.script_completo}
                                            </div>
                                        </div>
                                    )}

                                    {/* Transcripción original */}
                                    {brief.transcripciones_input && (
                                        <div>
                                            <h4 className="text-xs font-semibold uppercase mb-2" style={{ color: 'var(--text-muted)' }}>
                                                Transcripción Original
                                            </h4>
                                            <div className="p-3 rounded-lg text-xs leading-relaxed"
                                                style={{ background: 'var(--bg-input)', color: 'var(--text-muted)', border: '1px solid var(--glass-border)' }}>
                                                {(() => {
                                                    try {
                                                        const trans = JSON.parse(brief.transcripciones_input)
                                                        return trans.map(t => t.transcripcion).join('\n\n')
                                                    } catch { return brief.transcripciones_input }
                                                })()}
                                            </div>
                                        </div>
                                    )}

                                    {/* Metadata */}
                                    <div className="flex flex-wrap gap-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                                        {brief.drive_referencia_url && (
                                            <a href={brief.drive_referencia_url} target="_blank" rel="noopener noreferrer"
                                                className="hover:underline" style={{ color: '#60a5fa' }}>
                                                {(brief.estructura_elegida || '').startsWith('doblaje-fiel') ? '🎬 Vídeo doblado' : '🎬 Vídeo referencia'}
                                            </a>
                                        )}
                                        {(brief.estructura_elegida || '').startsWith('doblaje-fiel') && brief.drive_audio_url && (
                                            <a href={brief.drive_audio_url} target="_blank" rel="noopener noreferrer"
                                                className="hover:underline" style={{ color: '#60a5fa' }}>
                                                🎧 Audio suelto (CapCut)
                                            </a>
                                        )}
                                        {brief.num_videos_analizados && (
                                            <span>📊 {brief.num_videos_analizados} vídeo(s) analizados</span>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
