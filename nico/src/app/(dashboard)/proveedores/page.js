'use client'

// CRUD de Proveedores — listar, crear, editar, asignar productos
import { useState, useEffect, useCallback, useMemo } from 'react'
import { createClient } from '@/lib/supabase'
import DataTable from '@/components/DataTable'
import SlidePanel from '@/components/SlidePanel'
import { useToast } from '@/components/Toast'

// Product color helper (matches Motor Predictivo)
const SLUG_COLORS = { arrugas: '#ec4899', ojeras: '#f59e0b' }
const FALLBACK_COLOR = '#3b82f6'
function getColor(prod) {
    if (!prod) return FALLBACK_COLOR
    if (prod.color) return prod.color
    const s = prod.slug || prod.nombre?.toLowerCase() || ''
    if (s.includes('arruga')) return SLUG_COLORS.arrugas
    if (s.includes('ojer')) return SLUG_COLORS.ojeras
    return FALLBACK_COLOR
}

export default function ProveedoresPage() {
    const supabase = createClient()
    const toast = useToast()

    // Estados principales
    const [proveedores, setProveedores] = useState([])
    const [productos, setProductos] = useState([])
    const [loading, setLoading] = useState(true)
    const [panelOpen, setPanelOpen] = useState(false)
    const [editingProveedor, setEditingProveedor] = useState(null)
    const [detailProveedor, setDetailProveedor] = useState(null)
    const [detailPanelOpen, setDetailPanelOpen] = useState(false)
    const [saving, setSaving] = useState(false)
    const [productFilter, setProductFilter] = useState('all')
    const [pedidosData, setPedidosData] = useState([])

    // Asignación de productos
    const [addingProduct, setAddingProduct] = useState(false)
    const [newProductId, setNewProductId] = useState('')
    const [newCoste, setNewCoste] = useState('')
    const [savingAssignment, setSavingAssignment] = useState(false)

    // Estado del formulario
    const [form, setForm] = useState({
        nombre: '',
        pais: '',
        tiempo_entrega_dias: '',
        contacto: '',
        notas: '',
    })

    // Cargar proveedores con conteo de productos asociados
    const cargarProveedores = useCallback(async () => {
        setLoading(true)
        const { data, error } = await supabase
            .from('proveedores')
            .select(`
        *,
        productos_proveedores (
          id,
          coste_unitario,
          producto_id,
          productos ( id, nombre, activo, color, slug )
        )
      `)
            .order('created_at', { ascending: false })

        if (error) {
            toast.error('Error al cargar proveedores: ' + error.message)
        } else {
            setProveedores(data || [])
        }
        setLoading(false)
    }, [])

    // Cargar todos los productos para el selector
    const cargarProductos = useCallback(async () => {
        const { data } = await supabase.from('productos').select('id, nombre, activo, color, slug').order('nombre')
        setProductos(data || [])
    }, [])

    useEffect(() => {
        cargarProveedores()
        cargarProductos()
        // Load purchase orders for stats
        ;(async () => {
            const { data } = await supabase
                .from('pedidos_proveedor')
                .select('proveedor_id, unidades, coste_unitario')
            setPedidosData(data || [])
        })()
    }, [cargarProveedores, cargarProductos])

    // Aggregate purchase stats per supplier
    const statsPorProveedor = useMemo(() => {
        const map = {}
        pedidosData.forEach(p => {
            const pid = p.proveedor_id
            if (!map[pid]) map[pid] = { count: 0, total: 0 }
            map[pid].count += 1
            map[pid].total += (Number(p.unidades) || 0) * (Number(p.coste_unitario) || 0)
        })
        return map
    }, [pedidosData])

    // Abrir panel para crear nuevo proveedor
    const handleNuevo = () => {
        setEditingProveedor(null)
        setForm({ nombre: '', pais: '', tiempo_entrega_dias: '', contacto: '', notas: '' })
        setPanelOpen(true)
    }

    // Abrir panel para editar proveedor
    const handleEditar = (proveedor) => {
        setEditingProveedor(proveedor)
        setForm({
            nombre: proveedor.nombre || '',
            pais: proveedor.pais || '',
            tiempo_entrega_dias: proveedor.tiempo_entrega_dias?.toString() || '',
            contacto: proveedor.contacto || '',
            notas: proveedor.notas || '',
        })
        setPanelOpen(true)
    }

    // Ver y gestionar productos asociados a un proveedor
    const handleVerProductos = (proveedor) => {
        setDetailProveedor(proveedor)
        setDetailPanelOpen(true)
        setAddingProduct(false)
        setNewProductId('')
        setNewCoste('')
    }

    // Guardar proveedor (crear o actualizar)
    const handleGuardar = async (e) => {
        e.preventDefault()
        setSaving(true)

        const proveedorData = {
            nombre: form.nombre,
            pais: form.pais,
            tiempo_entrega_dias: parseInt(form.tiempo_entrega_dias) || null,
            contacto: form.contacto,
            notas: form.notas,
        }

        if (editingProveedor) {
            const { error } = await supabase
                .from('proveedores')
                .update(proveedorData)
                .eq('id', editingProveedor.id)

            if (error) {
                toast.error('Error al actualizar: ' + error.message)
                setSaving(false)
                return
            }
            toast.success('Proveedor actualizado')
        } else {
            const { error } = await supabase
                .from('proveedores')
                .insert(proveedorData)

            if (error) {
                toast.error('Error al crear: ' + error.message)
                setSaving(false)
                return
            }
            toast.success('Proveedor creado correctamente')
        }

        setPanelOpen(false)
        setSaving(false)
        cargarProveedores()
    }

    // Asignar producto al proveedor
    const handleAsignarProducto = async () => {
        if (!newProductId || !detailProveedor) return
        setSavingAssignment(true)

        // Check if already assigned
        const yaAsignado = detailProveedor.productos_proveedores?.some(pp => pp.producto_id === newProductId)
        if (yaAsignado) {
            toast.error('Este producto ya está asignado a este proveedor')
            setSavingAssignment(false)
            return
        }

        const { error } = await supabase.from('productos_proveedores').insert({
            proveedor_id: detailProveedor.id,
            producto_id: newProductId,
            coste_unitario: parseFloat(newCoste) || null,
        })

        if (error) {
            toast.error('Error al asignar: ' + error.message)
        } else {
            toast.success('Producto asignado correctamente')
            setAddingProduct(false)
            setNewProductId('')
            setNewCoste('')
            await cargarProveedores()
            // Refresh detail panel data
            const updated = (await supabase
                .from('proveedores')
                .select('*, productos_proveedores(id, coste_unitario, producto_id, productos(id, nombre, activo))')
                .eq('id', detailProveedor.id)
                .single()).data
            if (updated) setDetailProveedor(updated)
        }
        setSavingAssignment(false)
    }

    // Eliminar asignación de producto
    const handleEliminarAsignacion = async (ppId) => {
        const { error } = await supabase.from('productos_proveedores').delete().eq('id', ppId)
        if (error) {
            toast.error('Error al eliminar: ' + error.message)
        } else {
            toast.success('Producto desasignado')
            await cargarProveedores()
            // Refresh detail
            const updated = (await supabase
                .from('proveedores')
                .select('*, productos_proveedores(id, coste_unitario, producto_id, productos(id, nombre, activo))')
                .eq('id', detailProveedor.id)
                .single()).data
            if (updated) setDetailProveedor(updated)
        }
    }

    // Actualizar coste de una asignación
    const handleActualizarCoste = async (ppId, nuevoCoste) => {
        const { error } = await supabase
            .from('productos_proveedores')
            .update({ coste_unitario: parseFloat(nuevoCoste) || null })
            .eq('id', ppId)

        if (error) {
            toast.error('Error al actualizar coste')
        } else {
            toast.success('Coste actualizado')
            await cargarProveedores()
            const updated = (await supabase
                .from('proveedores')
                .select('*, productos_proveedores(id, coste_unitario, producto_id, productos(id, nombre, activo))')
                .eq('id', detailProveedor.id)
                .single()).data
            if (updated) setDetailProveedor(updated)
        }
    }

    // Productos no asignados a este proveedor (para el selector)
    const productosDisponibles = detailProveedor
        ? productos.filter(p => !detailProveedor.productos_proveedores?.some(pp => pp.producto_id === p.id))
        : productos

    // Columnas de la tabla
    const flags = { 'China': '🇨🇳', 'España': '🇪🇸', 'Turquía': '🇹🇷', 'India': '🇮🇳', 'USA': '🇺🇸', 'UK': '🇬🇧', 'Italia': '🇮🇹', 'Portugal': '🇵🇹', 'Francia': '🇫🇷', 'Alemania': '🇩🇪' }

    const columns = [
        {
            key: 'nombre',
            label: 'Nombre',
            render: (row) => {
                const flag = flags[row.pais] || (row.pais ? '🌐' : '')
                return <span>{row.nombre} {flag}</span>
            },
        },
        {
            key: 'tiempo_entrega_dias',
            label: 'Tiempo entrega',
            render: (row) => row.tiempo_entrega_dias ? `${row.tiempo_entrega_dias} días` : '—',
        },
        {
            key: 'contacto',
            label: 'Procedencia',
            render: (row) => {
                const icons = { 'WeChat': '💬', 'Alibaba': '🏭', 'WhatsApp': '📱', 'Email': '✉️', '1688': '🏪', 'AliExpress': '🛒' }
                const icon = icons[row.contacto] || ''
                return row.contacto
                    ? <span className="text-sm">{icon} {row.contacto}</span>
                    : <span style={{ color: 'var(--text-muted)' }}>—</span>
            },
        },
        {
            key: 'productos_count',
            label: 'Productos',
            render: (row) => {
                const prods = row.productos_proveedores || []
                if (prods.length === 0) return <span style={{ color: 'var(--text-muted)' }}>—</span>
                return (
                    <div className="flex flex-wrap gap-1">
                        {prods.map(pp => {
                            const c = getColor(pp.productos)
                            return (
                                <button
                                    key={pp.id}
                                    onClick={() => handleVerProductos(row)}
                                    className="text-[10px] px-2 py-0.5 rounded-full font-medium cursor-pointer transition-opacity hover:opacity-80"
                                    style={{
                                        backgroundColor: `${c}1a`,
                                        color: c,
                                        border: `1px solid ${c}40`,
                                    }}
                                >
                                    {pp.productos?.nombre || '?'}
                                    {pp.coste_unitario ? ` · ${parseFloat(pp.coste_unitario).toFixed(2)}€` : ''}
                                </button>
                            )
                        })}
                    </div>
                )
            },
        },
        {
            key: 'compras',
            label: 'Nº Compras',
            render: (row) => {
                const s = statsPorProveedor[row.id]
                if (!s || s.count === 0) return <span style={{ color: 'var(--text-muted)' }}>—</span>
                return <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{s.count}</span>
            },
        },
        {
            key: 'valor_total',
            label: 'Valor Total',
            render: (row) => {
                const s = statsPorProveedor[row.id]
                if (!s || s.total === 0) return <span style={{ color: 'var(--text-muted)' }}>—</span>
                return <span className="font-semibold" style={{ color: 'var(--color-success)' }}>{s.total.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €</span>
            },
        },
        {
            key: 'acciones',
            label: 'Acciones',
            sortable: false,
            render: (row) => (
                <button
                    onClick={() => handleEditar(row)}
                    className="text-sm font-medium"
                    style={{ color: 'var(--color-primary-500)' }}
                >
                    Editar
                </button>
            ),
        },
    ]

    return (
        <div>
            {/* Cabecera de la página */}
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Proveedores</h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>Gestiona tus proveedores y asigna productos</p>
                </div>
                <button onClick={handleNuevo} className="btn-primary">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Nuevo Proveedor
                </button>
            </div>

            {/* Product filter + Table */}
            <div className="space-y-3">
                <div className="flex items-center gap-3">
                    <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Filtrar por producto:</span>
                    <div className="flex gap-1 flex-wrap">
                        <button
                            onClick={() => setProductFilter('all')}
                            className="text-[11px] px-2.5 py-1 rounded-full font-medium transition-colors"
                            style={{
                                backgroundColor: productFilter === 'all' ? 'var(--color-primary-500)' : 'var(--bg-hover)',
                                color: productFilter === 'all' ? '#fff' : 'var(--text-muted)',
                                border: `1px solid ${productFilter === 'all' ? 'var(--color-primary-500)' : 'var(--border-color)'}`,
                            }}
                        >Todos</button>
                        {productos.filter(p => p.activo).map(p => {
                            const c = getColor(p)
                            return (
                                <button
                                    key={p.id}
                                    onClick={() => setProductFilter(p.id)}
                                    className="text-[11px] px-2.5 py-1 rounded-full font-medium transition-colors"
                                    style={{
                                        backgroundColor: productFilter === p.id ? `${c}33` : 'var(--bg-hover)',
                                        color: productFilter === p.id ? c : 'var(--text-muted)',
                                        border: `1px solid ${productFilter === p.id ? `${c}66` : 'var(--border-color)'}`,
                                    }}
                                >{p.nombre}</button>
                            )
                        })}
                    </div>
                </div>

                <DataTable
                    columns={columns}
                    data={productFilter === 'all'
                        ? proveedores
                        : proveedores.filter(pv => pv.productos_proveedores?.some(pp => pp.producto_id === productFilter))
                    }
                    loading={loading}
                    emptyMessage="No hay proveedores registrados"
                />
            </div>

            {/* Panel lateral para crear/editar */}
            <SlidePanel
                isOpen={panelOpen}
                onClose={() => setPanelOpen(false)}
                title={editingProveedor ? 'Editar Proveedor' : 'Nuevo Proveedor'}
            >
                <form onSubmit={handleGuardar} className="space-y-5">
                    <div>
                        <label className="form-label">Nombre</label>
                        <input
                            type="text"
                            className="form-input"
                            value={form.nombre}
                            onChange={e => setForm({ ...form, nombre: e.target.value })}
                            placeholder="Ej: Liu (Alibaba)"
                            required
                        />
                    </div>

                    <div>
                        <label className="form-label">País</label>
                        <select
                            className="form-select"
                            value={['China', 'España', 'Turquía', 'India', 'USA', 'UK', 'Italia', 'Portugal', 'Francia', 'Alemania'].includes(form.pais) ? form.pais : (form.pais ? '__otro__' : '')}
                            onChange={e => {
                                if (e.target.value === '__otro__') setForm({ ...form, pais: '' })
                                else setForm({ ...form, pais: e.target.value })
                            }}
                        >
                            <option value="">Seleccionar...</option>
                            <option value="China">🇨🇳 China</option>
                            <option value="España">🇪🇸 España</option>
                            <option value="Turquía">🇹🇷 Turquía</option>
                            <option value="India">🇮🇳 India</option>
                            <option value="USA">🇺🇸 USA</option>
                            <option value="UK">🇬🇧 UK</option>
                            <option value="Italia">🇮🇹 Italia</option>
                            <option value="Portugal">🇵🇹 Portugal</option>
                            <option value="Francia">🇫🇷 Francia</option>
                            <option value="Alemania">🇩🇪 Alemania</option>
                            <option value="__otro__">✈️ Otro...</option>
                        </select>
                        {!['China', 'España', 'Turquía', 'India', 'USA', 'UK', 'Italia', 'Portugal', 'Francia', 'Alemania', ''].includes(form.pais) && (
                            <input
                                type="text"
                                className="form-input mt-2"
                                value={form.pais}
                                onChange={e => setForm({ ...form, pais: e.target.value })}
                                placeholder="Escribe el país..."
                                autoFocus
                            />
                        )}
                    </div>

                    <div>
                        <label className="form-label">Tiempo de entrega (días)</label>
                        <input
                            type="number"
                            className="form-input"
                            value={form.tiempo_entrega_dias}
                            onChange={e => setForm({ ...form, tiempo_entrega_dias: e.target.value })}
                            placeholder="Ej: 20"
                        />
                    </div>

                    <div>
                        <label className="form-label">Procedencia</label>
                        <select
                            className="form-select"
                            value={['WeChat', 'Alibaba', '1688', 'AliExpress', 'WhatsApp', 'Email'].includes(form.contacto) ? form.contacto : (form.contacto ? '__otro__' : '')}
                            onChange={e => {
                                if (e.target.value === '__otro__') setForm({ ...form, contacto: '' })
                                else setForm({ ...form, contacto: e.target.value })
                            }}
                        >
                            <option value="">Seleccionar...</option>
                            <option value="Alibaba">🏭 Alibaba</option>
                            <option value="1688">🏪 1688</option>
                            <option value="AliExpress">🛒 AliExpress</option>
                            <option value="WeChat">💬 WeChat</option>
                            <option value="WhatsApp">📱 WhatsApp</option>
                            <option value="Email">✉️ Email</option>
                            <option value="__otro__">✏️ Otro...</option>
                        </select>
                        {!['WeChat', 'Alibaba', '1688', 'AliExpress', 'WhatsApp', 'Email', ''].includes(form.contacto) && (
                            <input
                                type="text"
                                className="form-input mt-2"
                                value={form.contacto}
                                onChange={e => setForm({ ...form, contacto: e.target.value })}
                                placeholder="Escribe la procedencia..."
                                autoFocus
                            />
                        )}
                    </div>

                    <div>
                        <label className="form-label">Notas</label>
                        <textarea
                            className="form-input min-h-[80px] resize-y"
                            value={form.notas}
                            onChange={e => setForm({ ...form, notas: e.target.value })}
                            placeholder="Observaciones sobre calidad, fiabilidad..."
                        />
                    </div>

                    <div className="flex gap-3 pt-4" style={{ borderTop: '1px solid var(--border-color)' }}>
                        <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center">
                            {saving ? 'Guardando...' : editingProveedor ? 'Actualizar' : 'Crear Proveedor'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setPanelOpen(false)}
                            className="btn-secondary"
                        >
                            Cancelar
                        </button>
                    </div>
                </form>
            </SlidePanel>

            {/* Panel lateral para gestionar productos del proveedor */}
            <SlidePanel
                isOpen={detailPanelOpen}
                onClose={() => setDetailPanelOpen(false)}
                title={`Productos de ${detailProveedor?.nombre || ''}`}
            >
                <div className="space-y-4">
                    {/* Productos asignados */}
                    <div>
                        <div className="flex items-center justify-between mb-3">
                            <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                Productos asignados ({detailProveedor?.productos_proveedores?.length || 0})
                            </h3>
                        </div>

                        {detailProveedor?.productos_proveedores?.length > 0 ? (
                            <div className="space-y-2">
                                {detailProveedor.productos_proveedores.map(pp => (
                                    <div key={pp.id} className="rounded-lg p-3 border" style={{ backgroundColor: 'var(--bg-hover)', borderColor: 'var(--border-light)' }}>
                                        <div className="flex items-center justify-between">
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                                                    {pp.productos?.nombre || 'Producto eliminado'}
                                                </p>
                                                <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold"
                                                    style={{
                                                        backgroundColor: pp.productos?.activo ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                                                        color: pp.productos?.activo ? '#10b981' : '#ef4444'
                                                    }}>
                                                    {pp.productos?.activo ? 'Activo' : 'Inactivo'}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                {/* Editable cost */}
                                                <div className="flex items-center gap-1">
                                                    <input
                                                        type="number"
                                                        step="0.01"
                                                        className="form-input w-20 text-right text-sm py-1 px-2"
                                                        defaultValue={pp.coste_unitario || ''}
                                                        placeholder="0.00"
                                                        onBlur={e => {
                                                            const val = e.target.value
                                                            if (val !== (pp.coste_unitario?.toString() || '')) {
                                                                handleActualizarCoste(pp.id, val)
                                                            }
                                                        }}
                                                        onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
                                                    />
                                                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>€/ud</span>
                                                </div>
                                                {/* Remove button */}
                                                <button
                                                    onClick={() => handleEliminarAsignacion(pp.id)}
                                                    className="p-1.5 rounded-md transition-colors hover:opacity-80"
                                                    style={{ color: '#ef4444' }}
                                                    title="Desasignar producto"
                                                >
                                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                    </svg>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="text-center py-6 rounded-lg border border-dashed" style={{ borderColor: 'var(--border-color)', color: 'var(--text-muted)' }}>
                                <svg className="w-8 h-8 mx-auto mb-2 opacity-40" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                                </svg>
                                <p className="text-sm">Sin productos asignados</p>
                                <p className="text-xs mt-0.5">Usa el botón de abajo para añadir</p>
                            </div>
                        )}
                    </div>

                    {/* Add product section */}
                    <div className="pt-3" style={{ borderTop: '1px solid var(--border-color)' }}>
                        {addingProduct ? (
                            <div className="space-y-3 p-3 rounded-lg border" style={{ backgroundColor: 'var(--bg-hover)', borderColor: 'var(--border-light)' }}>
                                <h4 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                    Asignar nuevo producto
                                </h4>
                                <div>
                                    <label className="form-label text-xs">Producto</label>
                                    <select
                                        className="form-input text-sm"
                                        value={newProductId}
                                        onChange={e => setNewProductId(e.target.value)}
                                    >
                                        <option value="">Seleccionar producto...</option>
                                        {productosDisponibles.map(p => (
                                            <option key={p.id} value={p.id}>
                                                {p.nombre} {!p.activo ? '(Inactivo)' : ''}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="form-label text-xs">Coste unitario (€/ud)</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        className="form-input text-sm"
                                        value={newCoste}
                                        onChange={e => setNewCoste(e.target.value)}
                                        placeholder="Ej: 3.50"
                                    />
                                </div>
                                <div className="flex gap-2">
                                    <button
                                        onClick={handleAsignarProducto}
                                        disabled={!newProductId || savingAssignment}
                                        className="btn-primary flex-1 justify-center text-sm py-2"
                                    >
                                        {savingAssignment ? 'Asignando...' : '✓ Asignar'}
                                    </button>
                                    <button
                                        onClick={() => { setAddingProduct(false); setNewProductId(''); setNewCoste('') }}
                                        className="btn-secondary text-sm py-2"
                                    >
                                        Cancelar
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <button
                                onClick={() => setAddingProduct(true)}
                                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-dashed text-sm font-medium transition-colors"
                                style={{ borderColor: 'var(--color-primary-500)', color: 'var(--color-primary-500)' }}
                            >
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                                </svg>
                                Añadir producto
                            </button>
                        )}
                    </div>
                </div>
            </SlidePanel>
        </div>
    )
}
