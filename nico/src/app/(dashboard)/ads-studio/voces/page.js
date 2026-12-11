'use client'

// Gestión de Voces para Ads Studio
// CRUD del catálogo de voces (ElevenLabs) que alimenta el selector
import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase'
import Link from 'next/link'

const emptyVoz = {
    nombre: '',
    voice_id: '',
    orden: 0,
    activo: true,
}

export default function VocesPage() {
    const supabase = createClient()
    const [voces, setVoces] = useState([])
    const [loading, setLoading] = useState(true)
    const [editingVoz, setEditingVoz] = useState(null) // null = cerrado, {} = nueva, {id:...} = editando
    const [saving, setSaving] = useState(false)
    const [toast, setToast] = useState(null)

    useEffect(() => {
        loadVoces()
    }, [])

    async function loadVoces() {
        setLoading(true)
        const { data } = await supabase
            .from('ads_voces')
            .select('*')
            .order('orden')
            .order('nombre')
        if (data) setVoces(data)
        setLoading(false)
    }

    const showToast = (msg, type = 'success') => {
        setToast({ msg, type })
        setTimeout(() => setToast(null), 3000)
    }

    const handleSave = async () => {
        if (!editingVoz.nombre.trim() || !editingVoz.voice_id.trim()) return
        setSaving(true)
        try {
            const payload = {
                nombre: editingVoz.nombre.trim(),
                voice_id: editingVoz.voice_id.trim(),
                orden: Number(editingVoz.orden) || 0,
                activo: editingVoz.activo,
            }
            if (editingVoz.id) {
                const { error } = await supabase.from('ads_voces').update(payload).eq('id', editingVoz.id)
                if (error) throw error
                showToast('Voz actualizada')
            } else {
                const { error } = await supabase.from('ads_voces').insert(payload)
                if (error) throw error
                showToast('Voz creada')
            }
            setEditingVoz(null)
            loadVoces()
        } catch (err) {
            showToast(err.message, 'error')
        } finally {
            setSaving(false)
        }
    }

    const toggleActivo = async (voz) => {
        const { error } = await supabase.from('ads_voces').update({ activo: !voz.activo }).eq('id', voz.id)
        if (!error) {
            showToast(voz.activo ? 'Voz ocultada' : 'Voz activada')
            loadVoces()
        }
    }

    const handleDelete = async (voz) => {
        const { error } = await supabase.from('ads_voces').delete().eq('id', voz.id)
        if (!error) {
            showToast('Voz eliminada')
            loadVoces()
        } else {
            showToast(error.message, 'error')
        }
    }

    return (
        <div className="space-y-6">
            {/* Toast */}
            {toast && (
                <div className="fixed top-4 right-4 z-50 p-4 rounded-xl shadow-lg" style={{
                    background: toast.type === 'error' ? 'rgba(239, 68, 68, 0.9)' : 'rgba(16, 185, 129, 0.9)',
                    color: 'white',
                    animation: 'toastSlideIn 0.3s ease',
                    backdropFilter: 'blur(12px)',
                }}>
                    <p className="text-sm font-medium">{toast.type === 'error' ? '❌' : '✅'} {toast.msg}</p>
                </div>
            )}

            {/* Header */}
            <div className="flex items-center justify-between">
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
                            Voces
                        </h1>
                        <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                            Renombra y gestiona las voces del selector de Ads Studio
                        </p>
                    </div>
                </div>
                <button className="btn-primary" onClick={() => setEditingVoz({ ...emptyVoz, orden: (voces.length + 1) })}>
                    + Nueva Voz
                </button>
            </div>

            {/* Lista de voces */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {loading ? (
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Cargando...</p>
                ) : voces.length === 0 ? (
                    <div className="card p-8 text-center col-span-2">
                        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                            No hay voces. Si acabas de crear la tabla, ejecuta la migración y pulsa &quot;Nueva Voz&quot;.
                        </p>
                    </div>
                ) : (
                    voces.map(voz => (
                        <div key={voz.id} className="card p-5 space-y-3" style={{
                            borderLeft: `3px solid ${voz.activo ? '#a78bfa' : 'transparent'}`
                        }}>
                            <div className="flex items-start justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-xl flex items-center justify-center"
                                        style={{ background: voz.activo ? 'rgba(168, 85, 247, 0.12)' : 'rgba(255,255,255,0.04)' }}>
                                        <span className="text-lg">🎙️</span>
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                                            {voz.nombre}
                                        </h3>
                                        <span className="text-xs font-medium px-2 py-0.5 rounded-full" style={{
                                            background: voz.activo ? 'rgba(168, 85, 247, 0.12)' : 'rgba(255,255,255,0.06)',
                                            color: voz.activo ? '#a78bfa' : 'var(--text-muted)',
                                            border: `1px solid ${voz.activo ? 'rgba(168, 85, 247, 0.25)' : 'transparent'}`
                                        }}>
                                            {voz.activo ? 'Visible' : 'Oculta'}
                                        </span>
                                    </div>
                                </div>
                                <div className="flex gap-1">
                                    <button onClick={() => setEditingVoz({ ...voz })}
                                        className="p-1.5 rounded-md transition-colors"
                                        style={{ color: 'var(--text-muted)' }}
                                        onMouseEnter={e => e.currentTarget.style.color = '#60a5fa'}
                                        onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}
                                        title="Editar">
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                                                d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                        </svg>
                                    </button>
                                    <button onClick={() => toggleActivo(voz)}
                                        className="p-1.5 rounded-md transition-colors"
                                        style={{ color: 'var(--text-muted)' }}
                                        title={voz.activo ? 'Ocultar' : 'Mostrar'}>
                                        {voz.activo ? '⏸️' : '▶️'}
                                    </button>
                                    <button onClick={() => handleDelete(voz)}
                                        className="p-1.5 rounded-md transition-colors"
                                        style={{ color: 'var(--text-muted)' }}
                                        onMouseEnter={e => e.currentTarget.style.color = '#f87171'}
                                        onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}
                                        title="Eliminar">
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                                                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                        </svg>
                                    </button>
                                </div>
                            </div>
                            <p className="text-xs font-mono break-all" style={{ color: 'var(--text-muted)' }}>
                                {voz.voice_id}
                            </p>
                        </div>
                    ))
                )}
            </div>

            {/* Modal de edición */}
            {editingVoz && (
                <>
                    <div className="fixed inset-0 z-40" style={{ backgroundColor: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }}
                        onClick={() => setEditingVoz(null)} />
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                        <div className="w-full max-w-lg rounded-2xl p-6 space-y-4"
                            style={{
                                background: 'var(--bg-sidebar)',
                                border: '1px solid var(--glass-border)',
                                boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)',
                            }}>
                            <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                                {editingVoz.id ? 'Editar Voz' : 'Nueva Voz'}
                            </h2>

                            <div>
                                <label className="form-label">Nombre (visible en el selector) *</label>
                                <input className="form-input" placeholder="ej: Cristina (joven)"
                                    value={editingVoz.nombre}
                                    onChange={e => setEditingVoz(v => ({ ...v, nombre: e.target.value }))} />
                            </div>

                            <div>
                                <label className="form-label">Voice ID (ElevenLabs) *</label>
                                <input className="form-input" placeholder="ID de la voz en tu cuenta de ElevenLabs"
                                    value={editingVoz.voice_id}
                                    onChange={e => setEditingVoz(v => ({ ...v, voice_id: e.target.value }))} />
                                <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                                    La voz debe estar añadida a tu cuenta de ElevenLabs para que el audio se genere.
                                </p>
                            </div>

                            <div className="grid grid-cols-2 gap-4 items-end">
                                <div>
                                    <label className="form-label">Orden</label>
                                    <input type="number" className="form-input"
                                        value={editingVoz.orden}
                                        onChange={e => setEditingVoz(v => ({ ...v, orden: e.target.value }))} />
                                </div>
                                <div className="flex items-center gap-2 pb-2">
                                    <input type="checkbox" id="voz-activo" checked={editingVoz.activo}
                                        onChange={e => setEditingVoz(v => ({ ...v, activo: e.target.checked }))}
                                        className="w-4 h-4 rounded" />
                                    <label htmlFor="voz-activo" className="text-sm" style={{ color: 'var(--text-primary)' }}>
                                        Visible en el selector
                                    </label>
                                </div>
                            </div>

                            <div className="flex justify-end gap-3 pt-2">
                                <button className="btn-secondary" onClick={() => setEditingVoz(null)}>
                                    Cancelar
                                </button>
                                <button className="btn-primary" onClick={handleSave}
                                    disabled={saving || !editingVoz.nombre.trim() || !editingVoz.voice_id.trim()}>
                                    {saving ? 'Guardando...' : editingVoz.id ? 'Guardar cambios' : 'Crear voz'}
                                </button>
                            </div>
                        </div>
                    </div>
                </>
            )}
        </div>
    )
}
