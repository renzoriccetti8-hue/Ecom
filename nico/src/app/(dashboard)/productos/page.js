'use client'

// CRUD de Productos — listar, crear, editar, desactivar
// Permite asociar proveedores con coste unitario al crear/editar
import { useState, useEffect, useCallback, useMemo } from 'react'
import { createClient } from '@/lib/supabase'
import DataTable from '@/components/DataTable'
import SlidePanel from '@/components/SlidePanel'
import { useToast } from '@/components/Toast'

export default function ProductosPage() {
    const supabase = createClient()
    const toast = useToast()

    // Estados principales
    const [productos, setProductos] = useState([])
    const [proveedores, setProveedores] = useState([])
    const [stockData, setStockData] = useState([])
    const [ventasData, setVentasData] = useState([])
    const [entregasData, setEntregasData] = useState([])
    const [loading, setLoading] = useState(true)
    const [panelOpen, setPanelOpen] = useState(false)
    const [editingProduct, setEditingProduct] = useState(null)

    // Estado del formulario
    const [form, setForm] = useState({
        nombre: '',
        slug: '',
        color: '#ec4899',
        pvp_2x1: '',
        pvp_4x2: '',
    })

    // Preset color swatches for products
    const COLOR_PRESETS = ['#ec4899', '#f59e0b', '#8b5cf6', '#10b981', '#3b82f6', '#ef4444', '#06b6d4', '#f97316']

    // Proveedores asociados al producto (para el formulario)
    const [proveedoresAsociados, setProveedoresAsociados] = useState([])
    const [saving, setSaving] = useState(false)

    // Cargar productos con sus proveedores asociados
    const cargarProductos = useCallback(async () => {
        setLoading(true)
        const { data, error } = await supabase
            .from('productos')
            .select(`
        *,
        productos_proveedores (
          id,
          coste_unitario,
          proveedor_id,
          proveedores ( id, nombre )
        )
      `)
            .order('created_at', { ascending: false })

        if (error) {
            toast.error('Error al cargar productos: ' + error.message)
        } else {
            setProductos(data || [])
        }
        setLoading(false)
    }, [])

    // Cargar lista de proveedores (para el selector del formulario)
    const cargarProveedores = useCallback(async () => {
        const { data } = await supabase
            .from('proveedores')
            .select('id, nombre')
            .order('nombre')
        setProveedores(data || [])
    }, [])

    // Cargar stock actual (with updated_at for delta calculation)
    const cargarStock = useCallback(async () => {
        const { data } = await supabase.from('stock_actual').select('producto_id, unidades_disponibles, updated_at')
        setStockData(data || [])
    }, [])

    // Cargar ventas diarias (últimos 60d for stock correction + velocity calc)
    const cargarVentas = useCallback(async () => {
        const desde = new Date()
        desde.setDate(desde.getDate() - 60)
        const { data } = await supabase
            .from('ventas_diarias')
            .select('producto_id, fecha, unidades_vendidas')
            .gte('fecha', desde.toISOString().split('T')[0])
        setVentasData(data || [])
    }, [])

    // Cargar entregas diarias (últimos 60d for devueltos correction)
    const cargarEntregas = useCallback(async () => {
        const desde = new Date()
        desde.setDate(desde.getDate() - 60)
        const { data } = await supabase
            .from('entregas_diarias')
            .select('producto_id, fecha, devueltos')
            .gte('fecha', desde.toISOString().split('T')[0])
        setEntregasData(data || [])
    }, [])


    // Compute real-time corrected stock per product
    // stock_actual is baseline; subtract units sold + add returns since updated_at
    const stockCorregido = useMemo(() => {
        const result = {}
        stockData.forEach(s => {
            const pid = s.producto_id
            const baseline = s.unidades_disponibles || 0
            const updatedAt = s.updated_at ? s.updated_at.split('T')[0] : '2020-01-01'
            // Units sold since baseline (physical units: 2 for 2x1, 4 for 4x2)
            const udsVendidas = ventasData
                .filter(v => v.producto_id === pid && v.fecha >= updatedAt)
                .reduce((sum, v) => sum + (v.unidades_vendidas || 0), 0)
            // Returns since baseline (units back to warehouse)
            const devueltos = entregasData
                .filter(e => e.producto_id === pid && e.fecha >= updatedAt)
                .reduce((sum, e) => sum + (e.devueltos || 0), 0)
            result[pid] = Math.max(0, baseline - udsVendidas + devueltos)
        })
        return result
    }, [stockData, ventasData, entregasData])

    useEffect(() => {
        cargarProductos()
        cargarProveedores()
        cargarStock()
        cargarVentas()
        cargarEntregas()
    }, [cargarProductos, cargarProveedores, cargarStock, cargarVentas, cargarEntregas])

    // Abrir panel para crear nuevo producto
    const handleNuevo = () => {
        setEditingProduct(null)
        setForm({ nombre: '', slug: '', pvp_2x1: '', pvp_4x2: '' })
        setProveedoresAsociados([])
        setPanelOpen(true)
    }

    // Abrir panel para editar producto existente
    const handleEditar = (producto) => {
        setEditingProduct(producto)
        setForm({
            nombre: producto.nombre,
            slug: producto.slug,
            color: producto.color || '#ec4899',
            pvp_2x1: producto.pvp_2x1?.toString() || '',
            pvp_4x2: producto.pvp_4x2?.toString() || '',
        })
        // Cargar proveedores asociados existentes
        setProveedoresAsociados(
            (producto.productos_proveedores || []).map(pp => ({
                proveedor_id: pp.proveedor_id,
                coste_unitario: pp.coste_unitario?.toString() || '',
                id: pp.id,
            }))
        )
        setPanelOpen(true)
    }

    // Guardar producto (crear o actualizar)
    const handleGuardar = async (e) => {
        e.preventDefault()
        setSaving(true)

        const productoData = {
            nombre: form.nombre,
            slug: form.slug,
            color: form.color || '#ec4899',
            pvp_2x1: parseFloat(form.pvp_2x1) || null,
            pvp_4x2: parseFloat(form.pvp_4x2) || null,
            activo: true,
        }

        let productoId = editingProduct?.id

        if (editingProduct) {
            // Actualizar producto existente
            const { error } = await supabase
                .from('productos')
                .update(productoData)
                .eq('id', productoId)

            if (error) {
                toast.error('Error al actualizar: ' + error.message)
                setSaving(false)
                return
            }

            // Eliminar relaciones anteriores y crear las nuevas
            await supabase
                .from('productos_proveedores')
                .delete()
                .eq('producto_id', productoId)
        } else {
            // Crear nuevo producto
            const { data, error } = await supabase
                .from('productos')
                .insert(productoData)
                .select()
                .single()

            if (error) {
                toast.error('Error al crear: ' + error.message)
                setSaving(false)
                return
            }
            productoId = data.id
        }

        // Insertar relaciones con proveedores
        if (proveedoresAsociados.length > 0) {
            const relaciones = proveedoresAsociados
                .filter(pa => pa.proveedor_id && pa.coste_unitario)
                .map(pa => ({
                    producto_id: productoId,
                    proveedor_id: pa.proveedor_id,
                    coste_unitario: parseFloat(pa.coste_unitario),
                }))

            if (relaciones.length > 0) {
                const { error: relError } = await supabase
                    .from('productos_proveedores')
                    .insert(relaciones)

                if (relError) {
                    toast.error('Error al asociar proveedores: ' + relError.message)
                }
            }
        }

        toast.success(editingProduct ? 'Producto actualizado' : 'Producto creado correctamente')
        setPanelOpen(false)
        setSaving(false)
        cargarProductos()
    }

    // Desactivar producto (soft delete)
    const handleDesactivar = async (producto) => {
        if (!confirm(`¿Estás seguro de desactivar "${producto.nombre}"?`)) return

        const { error } = await supabase
            .from('productos')
            .update({ activo: !producto.activo })
            .eq('id', producto.id)

        if (error) {
            toast.error('Error: ' + error.message)
        } else {
            toast.success(producto.activo ? 'Producto desactivado' : 'Producto reactivado')
            cargarProductos()
        }
    }

    // Añadir fila de proveedor asociado en el formulario
    const addProveedorRow = () => {
        setProveedoresAsociados(prev => [...prev, { proveedor_id: '', coste_unitario: '' }])
    }

    // Actualizar fila de proveedor asociado
    const updateProveedorRow = (index, field, value) => {
        setProveedoresAsociados(prev =>
            prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
        )
    }

    // Eliminar fila de proveedor asociado
    const removeProveedorRow = (index) => {
        setProveedoresAsociados(prev => prev.filter((_, i) => i !== index))
    }

    // Definición de columnas de la tabla
    const columns = [
        {
            key: 'nombre', label: 'Nombre',
            render: (row) => {
                const c = row.color || (row.slug === 'arrugas' ? '#ec4899' : row.slug === 'ojeras' ? '#f59e0b' : '#8b5cf6')
                return <span className="text-xs font-semibold px-2.5 py-1 rounded-full" style={{ backgroundColor: c + '22', color: c, border: `1px solid ${c}44` }}>{row.nombre}</span>
            },
        },
        { key: 'slug', label: 'Slug' },
        {
            key: 'stock',
            label: 'Stock',
            render: (row) => {
                const uds = stockCorregido[row.id] ?? null
                if (uds === null) return <span style={{ color: 'var(--text-muted)' }}>—</span>
                return <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{uds.toLocaleString('es-ES')}</span>
            },
        },

        {
            key: 'pvp_2x1',
            label: 'PVP 2x1',
            render: (row) => row.pvp_2x1 ? `${Number(row.pvp_2x1).toFixed(2)} €` : '—',
        },
        {
            key: 'pvp_4x2',
            label: 'PVP 4x2',
            render: (row) => row.pvp_4x2 ? `${Number(row.pvp_4x2).toFixed(2)} €` : '—',
        },
        {
            key: 'proveedores',
            label: 'Proveedores',
            sortable: false,
            render: (row) => {
                const provs = row.productos_proveedores || []
                return (
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {provs.map(pp => (
                            <span key={pp.id} className="text-[10px] font-medium px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(59,130,246,0.1)', color: '#60A5FA' }}>
                                {pp.proveedores?.nombre || '?'}
                            </span>
                        ))}
                        <button
                            onClick={(e) => { e.stopPropagation(); handleEditar(row) }}
                            className="text-[10px] font-bold px-1.5 py-0.5 rounded transition-colors"
                            style={{ backgroundColor: 'rgba(16,185,129,0.1)', color: '#34D399', cursor: 'pointer', border: '1px dashed rgba(16,185,129,0.3)' }}
                            title="Añadir proveedor"
                        >
                            +
                        </button>
                    </div>
                )
            },
        },
        {
            key: 'activo',
            label: 'Estado',
            render: (row) => (
                <span className={`badge ${row.activo ? 'badge-success' : 'badge-danger'}`}>
                    {row.activo ? 'Activo' : 'Inactivo'}
                </span>
            ),
        },
        {
            key: 'acciones',
            label: 'Acciones',
            sortable: false,
            render: (row) => (
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => handleEditar(row)}
                        className="text-sm font-medium"
                        style={{ color: 'var(--color-primary-500)' }}
                    >
                        Editar
                    </button>
                    <button
                        onClick={() => handleDesactivar(row)}
                        className="text-sm font-medium"
                        style={{ color: row.activo ? 'var(--badge-danger-text)' : 'var(--badge-success-text)' }}
                    >
                        {row.activo ? 'Desactivar' : 'Activar'}
                    </button>
                </div>
            ),
        },
    ]

    return (
        <div>
            {/* Cabecera de la página */}
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Productos</h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>Gestiona tu catálogo de productos</p>
                </div>
                <button onClick={handleNuevo} className="btn-primary">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Nuevo Producto
                </button>
            </div>


            {/* Tabla de productos */}
            <DataTable
                columns={columns}
                data={productos}
                loading={loading}
                emptyMessage="No hay productos registrados"
            />

            {/* Panel lateral para crear/editar */}
            <SlidePanel
                isOpen={panelOpen}
                onClose={() => setPanelOpen(false)}
                title={editingProduct ? 'Editar Producto' : 'Nuevo Producto'}
            >
                <form onSubmit={handleGuardar} className="space-y-5">
                    {/* Nombre */}
                    <div>
                        <label className="form-label">Nombre del producto</label>
                        <input
                            type="text"
                            className="form-input"
                            value={form.nombre}
                            onChange={e => setForm({ ...form, nombre: e.target.value })}
                            placeholder="Ej: Antiarrugas"
                            required
                        />
                    </div>

                    {/* Slug */}
                    <div>
                        <label className="form-label">Slug (clave para campañas)</label>
                        <input
                            type="text"
                            className="form-input"
                            value={form.slug}
                            onChange={e => setForm({ ...form, slug: e.target.value })}
                            placeholder="Ej: arrugas"
                            required
                        />
                    </div>

                    {/* Color del producto */}
                    <div>
                        <label className="form-label">Color en gráficas</label>
                        <div className="flex items-center gap-3">
                            <div className="flex gap-1.5">
                                {COLOR_PRESETS.map(c => (
                                    <button key={c} type="button" onClick={() => setForm({ ...form, color: c })}
                                        className="w-7 h-7 rounded-full border-2 transition-all hover:scale-110"
                                        style={{ backgroundColor: c, borderColor: form.color === c ? 'var(--text-primary)' : 'transparent', boxShadow: form.color === c ? '0 0 0 2px var(--bg-card)' : 'none' }} />
                                ))}
                            </div>
                            <input type="color" value={form.color} onChange={e => setForm({ ...form, color: e.target.value })}
                                className="w-7 h-7 rounded cursor-pointer border-0 p-0" style={{ backgroundColor: 'transparent' }} />
                            <span className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>{form.color}</span>
                        </div>
                    </div>

                    {/* Precios */}
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="form-label">PVP 2x1 (€)</label>
                            <input
                                type="number"
                                step="0.01"
                                className="form-input"
                                value={form.pvp_2x1}
                                onChange={e => setForm({ ...form, pvp_2x1: e.target.value })}
                                placeholder="29.99"
                            />
                        </div>
                        <div>
                            <label className="form-label">PVP 4x2 (€)</label>
                            <input
                                type="number"
                                step="0.01"
                                className="form-input"
                                value={form.pvp_4x2}
                                onChange={e => setForm({ ...form, pvp_4x2: e.target.value })}
                                placeholder="44.99"
                            />
                        </div>
                    </div>

                    {/* Proveedores asociados */}
                    <div>
                        <div className="flex items-center justify-between mb-3">
                            <label className="form-label mb-0">Proveedores asociados</label>
                            <button
                                type="button"
                                onClick={addProveedorRow}
                                className="text-sm font-medium"
                                style={{ color: 'var(--color-primary-500)' }}
                            >
                                + Añadir proveedor
                            </button>
                        </div>

                        {proveedoresAsociados.length === 0 ? (
                            <p className="text-sm italic" style={{ color: 'var(--text-muted)' }}>Sin proveedores asociados</p>
                        ) : (
                            <div className="space-y-3">
                                {proveedoresAsociados.map((pa, i) => (
                                    <div key={i} className="flex items-center gap-2 p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-hover)' }}>
                                        <select
                                            className="form-select flex-1"
                                            value={pa.proveedor_id}
                                            onChange={e => updateProveedorRow(i, 'proveedor_id', e.target.value)}
                                        >
                                            <option value="">Seleccionar proveedor</option>
                                            {proveedores.map(p => (
                                                <option key={p.id} value={p.id}>{p.nombre}</option>
                                            ))}
                                        </select>
                                        <input
                                            type="number"
                                            step="0.01"
                                            className="form-input w-28"
                                            value={pa.coste_unitario}
                                            onChange={e => updateProveedorRow(i, 'coste_unitario', e.target.value)}
                                            placeholder="Coste €"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => removeProveedorRow(i)}
                                            className="p-1.5 rounded-md"
                                            style={{ color: 'var(--text-muted)' }}
                                        >
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                            </svg>
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Botones del formulario */}
                    <div className="flex gap-3 pt-4" style={{ borderTop: '1px solid var(--border-color)' }}>
                        <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center">
                            {saving ? 'Guardando...' : editingProduct ? 'Actualizar' : 'Crear Producto'}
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
        </div>
    )
}
