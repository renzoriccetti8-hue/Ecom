'use client'

// Gestión de Productos para Ads Studio
// CRUD de productos con descripción, visual y voice IDs
import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase'
import Link from 'next/link'

const emptyProduct = {
    producto: '',
    descripcion_producto: '',
    descripcion_visual: '',
    voice_id: '',
    drive_input_folder_id: '',
    drive_output_parent_id: '',
    activo: true,
}

export default function ProductosPage() {
    const supabase = createClient()
    const [productos, setProductos] = useState([])
    const [loading, setLoading] = useState(true)
    const [editingProduct, setEditingProduct] = useState(null) // null = cerrado, {} = nuevo, {id:...} = editando
    const [saving, setSaving] = useState(false)
    const [toast, setToast] = useState(null)
    const [productColorMap, setProductColorMap] = useState({})

    useEffect(() => {
        loadProductos()
        // Cargar colores desde la tabla principal de productos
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

    async function loadProductos() {
        setLoading(true)
        const { data } = await supabase
            .from('ads_productos_config')
            .select('*')
            .order('producto')
        if (data) setProductos(data)
        setLoading(false)
    }

    const showToast = (msg, type = 'success') => {
        setToast({ msg, type })
        setTimeout(() => setToast(null), 3000)
    }

    const handleSave = async () => {
        if (!editingProduct.producto.trim()) return
        setSaving(true)

        try {
            if (editingProduct.id) {
                // Update
                const { error } = await supabase
                    .from('ads_productos_config')
                    .update({
                        producto: editingProduct.producto,
                        descripcion_producto: editingProduct.descripcion_producto,
                        descripcion_visual: editingProduct.descripcion_visual,
                        voice_id: editingProduct.voice_id,
                        drive_input_folder_id: editingProduct.drive_input_folder_id,
                        drive_output_parent_id: editingProduct.drive_output_parent_id,
                        activo: editingProduct.activo,
                    })
                    .eq('id', editingProduct.id)
                if (error) throw error
                showToast('Producto actualizado')
            } else {
                // Insert
                const { error } = await supabase
                    .from('ads_productos_config')
                    .insert({
                        producto: editingProduct.producto,
                        descripcion_producto: editingProduct.descripcion_producto,
                        descripcion_visual: editingProduct.descripcion_visual,
                        voice_id: editingProduct.voice_id,
                        drive_input_folder_id: editingProduct.drive_input_folder_id,
                        drive_output_parent_id: editingProduct.drive_output_parent_id,
                        activo: editingProduct.activo,
                    })
                if (error) throw error
                showToast('Producto creado')
            }
            setEditingProduct(null)
            loadProductos()
        } catch (err) {
            showToast(err.message, 'error')
        } finally {
            setSaving(false)
        }
    }

    const toggleActivo = async (product) => {
        const { error } = await supabase
            .from('ads_productos_config')
            .update({ activo: !product.activo })
            .eq('id', product.id)
        if (!error) {
            showToast(product.activo ? 'Producto desactivado' : 'Producto activado')
            loadProductos()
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
                            Productos
                        </h1>
                        <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                            Configura los productos para el generador de briefs
                        </p>
                    </div>
                </div>
                <button className="btn-primary" onClick={() => setEditingProduct({ ...emptyProduct })}>
                    + Nuevo Producto
                </button>
            </div>

            {/* Lista de productos */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {loading ? (
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Cargando...</p>
                ) : productos.length === 0 ? (
                    <div className="card p-8 text-center col-span-2">
                        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                            No hay productos configurados. Crea el primero.
                        </p>
                    </div>
                ) : (
                    productos.map(product => {
                        // Colores de marca por producto
                        const getProductColor = (name) => {
                            const n = (name || '').toLowerCase()
                            let hex = '#60a5fa'
                            for (const [key, color] of Object.entries(productColorMap)) {
                                if (n.includes(key)) { hex = color; break }
                            }
                            const r = parseInt(hex.slice(1,3), 16)
                            const g = parseInt(hex.slice(3,5), 16)
                            const b = parseInt(hex.slice(5,7), 16)
                            return { bg: `rgba(${r}, ${g}, ${b}, 0.12)`, border: `rgba(${r}, ${g}, ${b}, 0.25)`, text: hex, emoji: n.includes('arrug') ? '✨' : n.includes('ojera') ? '👁️' : n.includes('melasma') ? '🌸' : n.includes('maquillaje') || n.includes('base') ? '💄' : '💎' }
                        }
                        const pColor = getProductColor(product.producto)

                        return (
                        <div key={product.id} className="card p-5 space-y-3" style={{
                            borderLeft: `3px solid ${product.activo ? pColor.text : 'transparent'}`
                        }}>
                            <div className="flex items-start justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-xl flex items-center justify-center"
                                        style={{ background: product.activo ? pColor.bg : 'rgba(255,255,255,0.04)' }}>
                                        <span className="text-lg">{pColor.emoji}</span>
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                                            {product.producto}
                                        </h3>
                                        <span className="text-xs font-medium px-2 py-0.5 rounded-full" style={{
                                            background: product.activo ? pColor.bg : 'rgba(255,255,255,0.06)',
                                            color: product.activo ? pColor.text : 'var(--text-muted)',
                                            border: `1px solid ${product.activo ? pColor.border : 'transparent'}`
                                        }}>
                                            {product.activo ? 'Activo' : 'Inactivo'}
                                        </span>
                                    </div>
                                </div>
                                <div className="flex gap-1">
                                    <button onClick={() => setEditingProduct({ ...product })}
                                        className="p-1.5 rounded-md transition-colors"
                                        style={{ color: 'var(--text-muted)' }}
                                        onMouseEnter={e => e.currentTarget.style.color = '#60a5fa'}
                                        onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}>
                                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                                                d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                        </svg>
                                    </button>
                                    <button onClick={() => toggleActivo(product)}
                                        className="p-1.5 rounded-md transition-colors"
                                        style={{ color: 'var(--text-muted)' }}
                                        title={product.activo ? 'Desactivar' : 'Activar'}>
                                        {product.activo ? '⏸️' : '▶️'}
                                    </button>
                                </div>
                            </div>
                            {product.descripcion_producto && (
                                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                                    {product.descripcion_producto}
                                </p>
                            )}

                        </div>
                        )
                    })
                )}
            </div>

            {/* Modal de edición */}
            {editingProduct && (
                <>
                    <div className="fixed inset-0 z-40" style={{ backgroundColor: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }}
                        onClick={() => setEditingProduct(null)} />
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                        <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl p-6 space-y-4"
                            style={{
                                background: 'var(--bg-sidebar)',
                                border: '1px solid var(--glass-border)',
                                boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)',
                            }}>
                            <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                                {editingProduct.id ? 'Editar Producto' : 'Nuevo Producto'}
                            </h2>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label className="form-label">Nombre del producto *</label>
                                    <input className="form-input" placeholder="ej: anti-ojeras"
                                        value={editingProduct.producto}
                                        onChange={e => setEditingProduct(p => ({ ...p, producto: e.target.value }))} />
                                </div>
                                <div>
                                    <label className="form-label">Voice ID (ElevenLabs)</label>
                                    <input className="form-input" placeholder="ID de la voz"
                                        value={editingProduct.voice_id}
                                        onChange={e => setEditingProduct(p => ({ ...p, voice_id: e.target.value }))} />
                                </div>
                            </div>

                            <div>
                                <label className="form-label">Descripción del producto</label>
                                <textarea className="form-input" rows={3}
                                    placeholder="Descripción para que la IA entienda el producto (ej: Contorno de ojos con vitamina C...)"
                                    value={editingProduct.descripcion_producto}
                                    onChange={e => setEditingProduct(p => ({ ...p, descripcion_producto: e.target.value }))}
                                    style={{ resize: 'vertical' }} />
                            </div>



                            <div>
                                <label className="form-label">Descripción visual (EN, para Veo 3.1)</label>
                                <textarea className="form-input" rows={2}
                                    placeholder="ej: small eye contour tube, premium skincare, soft natural lighting"
                                    value={editingProduct.descripcion_visual}
                                    onChange={e => setEditingProduct(p => ({ ...p, descripcion_visual: e.target.value }))}
                                    style={{ resize: 'vertical' }} />
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label className="form-label">Carpeta Drive Input (ID)</label>
                                    <input className="form-input" placeholder="ID de la carpeta de vídeos"
                                        value={editingProduct.drive_input_folder_id}
                                        onChange={e => setEditingProduct(p => ({ ...p, drive_input_folder_id: e.target.value }))} />
                                </div>
                                <div>
                                    <label className="form-label">Carpeta Drive Output (ID)</label>
                                    <input className="form-input" placeholder="ID de la carpeta de briefs"
                                        value={editingProduct.drive_output_parent_id}
                                        onChange={e => setEditingProduct(p => ({ ...p, drive_output_parent_id: e.target.value }))} />
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <input type="checkbox" id="activo" checked={editingProduct.activo}
                                    onChange={e => setEditingProduct(p => ({ ...p, activo: e.target.checked }))}
                                    className="w-4 h-4 rounded" />
                                <label htmlFor="activo" className="text-sm" style={{ color: 'var(--text-primary)' }}>
                                    Producto activo
                                </label>
                            </div>

                            <div className="flex justify-end gap-3 pt-2">
                                <button className="btn-secondary" onClick={() => setEditingProduct(null)}>
                                    Cancelar
                                </button>
                                <button className="btn-primary" onClick={handleSave} disabled={saving || !editingProduct.producto.trim()}>
                                    {saving ? 'Guardando...' : editingProduct.id ? 'Guardar cambios' : 'Crear producto'}
                                </button>
                            </div>
                        </div>
                    </div>
                </>
            )}
        </div>
    )
}
