'use client'

// CRUD de Pedidos a Proveedor — listar con filtros, crear, editar, duplicar, cambiar estado
import { useState, useEffect, useCallback } from 'react'
import { createClient } from '@/lib/supabase'
import DataTable from '@/components/DataTable'
import SlidePanel from '@/components/SlidePanel'
import { useToast } from '@/components/Toast'

export default function PedidosProveedorPage() {
    const supabase = createClient()
    const toast = useToast()

    // Estados principales
    const [pedidos, setPedidos] = useState([])
    const [productos, setProductos] = useState([])
    const [proveedores, setProveedores] = useState([])
    const [loading, setLoading] = useState(true)
    const [panelOpen, setPanelOpen] = useState(false)
    const [saving, setSaving] = useState(false)
    const [editingPedido, setEditingPedido] = useState(null)

    // Filtros
    const [filtroEstado, setFiltroEstado] = useState('')
    const [filtroProducto, setFiltroProducto] = useState('')
    const [filtroProveedor, setFiltroProveedor] = useState('')

    // Modal para fecha real de llegada (al marcar como recibido)
    const [modalRecibido, setModalRecibido] = useState(null)
    const [fechaRealLlegada, setFechaRealLlegada] = useState('')

    // Estado del formulario de nuevo pedido
    const [form, setForm] = useState({
        referencia: '',
        producto_id: '',
        proveedor_id: '',
        unidades: '',
        coste_unitario: '',
        coste_total: '',
        modo_coste: 'total', // 'unitario' o 'total' — solo UI (default: total)
        coste_envio: '',
        envio_incluido: false, // true = el coste total ya incluye envío
        metodo_envio: '',
        metodo_pago: '',
        klarna_num_plazos: '3',
        klarna_pago_inicial: '',
        fecha_pedido: new Date().toISOString().split('T')[0],
        fecha_estimada_llegada: '',
        notas: '',
    })

    const formVacio = {
        referencia: '',
        producto_id: '',
        proveedor_id: '',
        unidades: '',
        coste_unitario: '',
        coste_total: '',
        modo_coste: 'total',
        coste_envio: '',
        envio_incluido: false,
        metodo_envio: '',
        metodo_pago: '',
        klarna_num_plazos: '3',
        klarna_pago_inicial: '',
        fecha_pedido: new Date().toISOString().split('T')[0],
        fecha_estimada_llegada: '',
        notas: '',
    }

    // Cargar pedidos con relaciones
    const cargarPedidos = useCallback(async () => {
        setLoading(true)
        let query = supabase
            .from('pedidos_proveedor')
            .select(`
        *,
        productos ( id, nombre, color, slug ),
        proveedores ( id, nombre, pais ),
        pagos_klarna ( id, importe_total, num_plazos, plazos_klarna ( id, importe, pagado ) )
      `)
            .order('fecha_pedido', { ascending: false })

        // Aplicar filtros
        if (filtroEstado) query = query.eq('estado', filtroEstado)
        if (filtroProducto) query = query.eq('producto_id', filtroProducto)
        if (filtroProveedor) query = query.eq('proveedor_id', filtroProveedor)

        const { data, error } = await query

        if (error) {
            toast.error('Error al cargar pedidos: ' + error.message)
        } else {
            setPedidos(data || [])
        }
        setLoading(false)
    }, [filtroEstado, filtroProducto, filtroProveedor])

    // Cargar productos y proveedores para selectores
    const cargarCatalogos = useCallback(async () => {
        const [prodRes, provRes] = await Promise.all([
            supabase.from('productos').select('id, nombre, color, slug').eq('activo', true).order('nombre'),
            supabase.from('proveedores').select('id, nombre').order('nombre'),
        ])
        setProductos(prodRes.data || [])
        setProveedores(provRes.data || [])
    }, [])

    useEffect(() => {
        cargarPedidos()
        cargarCatalogos()
    }, [cargarPedidos, cargarCatalogos])

    // Auto-sugerir coste unitario al seleccionar producto + proveedor
    const sugerirCoste = async (productoId, proveedorId) => {
        if (!productoId || !proveedorId) return
        const { data } = await supabase
            .from('productos_proveedores')
            .select('coste_unitario')
            .eq('producto_id', productoId)
            .eq('proveedor_id', proveedorId)
            .single()
        if (data?.coste_unitario) {
            setForm(prev => ({ ...prev, coste_unitario: data.coste_unitario.toString() }))
        }
    }

    // --- Cálculo flexible de costes ---
    // Calcula el coste real de producto (descontando envío si está incluido)
    const calcularCosteProducto = (total, envio, incluido) => {
        if (incluido && envio) return parseFloat(total) - parseFloat(envio)
        return parseFloat(total)
    }

    const handleCosteUnitarioChange = (value) => {
        const newForm = { ...form, coste_unitario: value }
        if (value && form.unidades) {
            newForm.coste_total = (parseFloat(value) * parseInt(form.unidades)).toFixed(2)
        } else {
            newForm.coste_total = ''
        }
        setForm(newForm)
    }

    const handleCosteTotalChange = (value) => {
        const newForm = { ...form, coste_total: value }
        const uds = parseInt(form.unidades)
        if (value && uds > 0) {
            // Si envío incluido, el unitario de producto = (total - envío) / uds
            const costoProducto = form.envio_incluido && form.coste_envio
                ? (parseFloat(value) - parseFloat(form.coste_envio))
                : parseFloat(value)
            newForm.coste_unitario = (costoProducto / uds).toFixed(4)
        } else {
            newForm.coste_unitario = ''
        }
        setForm(newForm)
    }

    const handleUnidadesChange = (value) => {
        const newForm = { ...form, unidades: value }
        if (form.modo_coste === 'unitario' && form.coste_unitario && value) {
            newForm.coste_total = (parseFloat(form.coste_unitario) * parseInt(value)).toFixed(2)
        } else if (form.modo_coste === 'total' && form.coste_total && value && parseInt(value) > 0) {
            const costoProducto = form.envio_incluido && form.coste_envio
                ? (parseFloat(form.coste_total) - parseFloat(form.coste_envio))
                : parseFloat(form.coste_total)
            newForm.coste_unitario = (costoProducto / parseInt(value)).toFixed(4)
        }
        setForm(newForm)
    }

    // Cuando cambia coste_envio y envío incluido, recalcular unitario
    const handleCosteEnvioChange = (value) => {
        const newForm = { ...form, coste_envio: value }
        if (form.envio_incluido && form.modo_coste === 'total' && form.coste_total && form.unidades) {
            const uds = parseInt(form.unidades)
            const costoProducto = parseFloat(form.coste_total) - (parseFloat(value) || 0)
            if (uds > 0) newForm.coste_unitario = (costoProducto / uds).toFixed(4)
        }
        setForm(newForm)
    }

    // Cuando cambia el toggle envio_incluido, recalcular
    const handleEnvioIncluidoChange = (checked) => {
        const newForm = { ...form, envio_incluido: checked }
        if (form.modo_coste === 'total' && form.coste_total && form.unidades) {
            const uds = parseInt(form.unidades)
            const envio = parseFloat(form.coste_envio) || 0
            if (uds > 0) {
                const costoProducto = checked
                    ? (parseFloat(form.coste_total) - envio)
                    : parseFloat(form.coste_total)
                newForm.coste_unitario = (costoProducto / uds).toFixed(4)
            }
        }
        setForm(newForm)
    }

    // Abrir panel para crear nuevo pedido
    const handleNuevo = () => {
        setEditingPedido(null)
        setForm({ ...formVacio })
        setPanelOpen(true)
    }

    // Abrir panel para editar pedido existente
    const handleEditar = (pedido) => {
        setEditingPedido(pedido)
        const unidades = pedido.unidades || 0
        const costeTotal = pedido.coste_total || 0
        const costeUnitario = pedido.coste_unitario || 0

        // Load existing Klarna plan data if available
        const klarnaPlan = pedido.pagos_klarna?.[0]
        const klarnaPlazos = klarnaPlan?.num_plazos?.toString() || '3'
        const klarnaPagoInicial = klarnaPlan?.plazos_klarna?.[0]?.importe?.toString() || ''

        setForm({
            referencia: pedido.referencia || '',
            producto_id: pedido.producto_id || '',
            proveedor_id: pedido.proveedor_id || '',
            unidades: unidades.toString(),
            coste_unitario: costeUnitario.toString(),
            coste_total: costeTotal.toString(),
            modo_coste: 'unitario',
            coste_envio: pedido.coste_envio?.toString() || '',
            envio_incluido: false,
            metodo_envio: pedido.metodo_envio || '',
            metodo_pago: pedido.metodo_pago || '',
            klarna_num_plazos: klarnaPlazos,
            klarna_pago_inicial: klarnaPagoInicial,
            fecha_pedido: pedido.fecha_pedido || new Date().toISOString().split('T')[0],
            fecha_estimada_llegada: pedido.fecha_estimada_llegada || '',
            notas: pedido.notas || '',
        })
        setPanelOpen(true)
    }

    // Duplicar pedido existente como nuevo
    const handleDuplicar = (pedido) => {
        setEditingPedido(null) // Es un pedido nuevo
        const unidades = pedido.unidades || 0
        const costeTotal = pedido.coste_total || 0
        const costeUnitario = pedido.coste_unitario || 0
        setForm({
            referencia: '', // Referencia nueva
            producto_id: pedido.producto_id || '',
            proveedor_id: pedido.proveedor_id || '',
            unidades: unidades.toString(),
            coste_unitario: costeUnitario.toString(),
            coste_total: costeTotal.toString(),
            modo_coste: 'unitario',
            coste_envio: pedido.coste_envio?.toString() || '',
            envio_incluido: false,
            metodo_envio: pedido.metodo_envio || '',
            metodo_pago: pedido.metodo_pago || '',
            klarna_num_plazos: '3',
            klarna_pago_inicial: '',
            fecha_pedido: new Date().toISOString().split('T')[0],
            fecha_estimada_llegada: '',
            notas: pedido.notas || '',
        })
        setPanelOpen(true)
        toast.success('Datos del pedido copiados — completa y guarda como nuevo')
    }

    // Guardar pedido (crear o actualizar)
    const handleGuardar = async (e) => {
        e.preventDefault()
        setSaving(true)

        const unidades = parseInt(form.unidades)
        const costeEnvio = form.coste_envio ? parseFloat(form.coste_envio) : null

        // Si envío incluido y modo total: el coste_total del form es el precio TOTAL con envío
        // Necesitamos guardar el coste de PRODUCTO (sin envío)
        let costeProducto, costeUnitario
        if (form.envio_incluido && form.modo_coste === 'total') {
            const totalConEnvio = parseFloat(form.coste_total) || 0
            costeProducto = totalConEnvio - (costeEnvio || 0)
            costeUnitario = unidades > 0 ? costeProducto / unidades : 0
        } else {
            costeUnitario = parseFloat(form.coste_unitario) || 0
            costeProducto = parseFloat(form.coste_total) || (unidades * costeUnitario)
        }

        const pedidoData = {
            referencia: form.referencia || null,
            producto_id: form.producto_id,
            proveedor_id: form.proveedor_id,
            unidades,
            coste_unitario: costeUnitario,
            coste_total: costeProducto,
            coste_envio: costeEnvio,
            metodo_envio: form.metodo_envio || null,
            metodo_pago: form.metodo_pago,
            fecha_pedido: form.fecha_pedido || new Date().toISOString().split('T')[0],
            fecha_estimada_llegada: form.fecha_estimada_llegada || null,
            notas: form.notas,
        }

        let error

        if (editingPedido) {
            // Actualizar pedido existente
            const res = await supabase
                .from('pedidos_proveedor')
                .update(pedidoData)
                .eq('id', editingPedido.id)
            error = res.error
        } else {
            // Crear nuevo pedido
            pedidoData.estado = 'en_transito'
            const res = await supabase
                .from('pedidos_proveedor')
                .insert(pedidoData)
                .select('id')
                .single()
            error = res.error
            if (res.data) pedidoData._insertedId = res.data.id
        }

        if (error) {
            toast.error(`Error al ${editingPedido ? 'actualizar' : 'crear'} pedido: ` + error.message)
            setSaving(false)
            return
        }

        // Auto-crear relación productos_proveedores si no existe
        if (form.producto_id && form.proveedor_id) {
            const { data: existente } = await supabase
                .from('productos_proveedores')
                .select('id')
                .eq('producto_id', form.producto_id)
                .eq('proveedor_id', form.proveedor_id)
                .maybeSingle()

            if (!existente) {
                await supabase
                    .from('productos_proveedores')
                    .insert({
                        producto_id: form.producto_id,
                        proveedor_id: form.proveedor_id,
                        coste_unitario: costeUnitario,
                    })
            }
        }

        toast.success(editingPedido ? 'Pedido actualizado' : 'Pedido creado correctamente')

        // Auto-crear plan Klarna si el método de pago es Klarna
        if (form.metodo_pago === 'Klarna') {
            let pedidoId = null

            if (editingPedido) {
                // Check if a plan already exists for this pedido
                const { data: existingPlan } = await supabase
                    .from('pagos_klarna')
                    .select('id')
                    .eq('pedido_proveedor_id', editingPedido.id)
                    .maybeSingle()
                if (!existingPlan) pedidoId = editingPedido.id
            } else if (pedidoData._insertedId) {
                pedidoId = pedidoData._insertedId
            }

            if (pedidoId) {
                const totalReal = (parseFloat(pedidoData.coste_total) || 0) + (parseFloat(pedidoData.coste_envio) || 0)
                const numPlazos = parseInt(form.klarna_num_plazos) || 3
                const pagoInicial = parseFloat(form.klarna_pago_inicial) || parseFloat((totalReal / numPlazos).toFixed(2))
                const restante = totalReal - pagoInicial
                const plazosRestantes = numPlazos - 1
                const importePorPlazo = plazosRestantes > 0 ? parseFloat((restante / plazosRestantes).toFixed(2)) : 0

                const productoNombre = productos.find(p => p.id === form.producto_id)?.nombre || 'Pedido'
                const proveedorNombre = proveedores.find(p => p.id === form.proveedor_id)?.nombre || ''

                const { data: pago } = await supabase
                    .from('pagos_klarna')
                    .insert({
                        pedido_proveedor_id: pedidoId,
                        concepto: `${productoNombre} — ${proveedorNombre}`,
                        importe_total: totalReal,
                        num_plazos: numPlazos,
                        fecha_primer_pago: new Date().toISOString().split('T')[0],
                        notas: `Ref: ${pedidoData.referencia || '—'}`,
                    })
                    .select()
                    .single()

                if (pago) {
                    const plazos = []
                    for (let i = 0; i < numPlazos; i++) {
                        const fechaVenc = new Date()
                        fechaVenc.setMonth(fechaVenc.getMonth() + i)
                        let importe
                        if (i === 0) importe = pagoInicial
                        else if (i === numPlazos - 1) importe = parseFloat((restante - importePorPlazo * (plazosRestantes - 1)).toFixed(2))
                        else importe = importePorPlazo

                        plazos.push({
                            pago_klarna_id: pago.id,
                            numero_plazo: i + 1,
                            importe,
                            fecha_vencimiento: fechaVenc.toISOString().split('T')[0],
                            pagado: i === 0,
                            fecha_pago: i === 0 ? new Date().toISOString().split('T')[0] : null,
                        })
                    }
                    await supabase.from('plazos_klarna').insert(plazos)
                    toast.info(`Plan Klarna creado: ${numPlazos} plazos`)
                }
            }
        }

        setPanelOpen(false)
        cargarPedidos()
        setSaving(false)
    }

    // Cambiar estado del pedido
    const handleCambiarEstado = async (pedido, nuevoEstado) => {
        // Si el nuevo estado es "recibido", pedir fecha real de llegada
        if (nuevoEstado === 'recibido') {
            setModalRecibido(pedido)
            setFechaRealLlegada(new Date().toISOString().split('T')[0])
            return
        }

        // Si revertimos de recibido → en_transito, descontar stock
        if (pedido.estado === 'recibido' && nuevoEstado === 'en_transito') {
            const udsRecibidas = parseInt(pedido.unidades) || 0
            if (pedido.producto_id && udsRecibidas > 0) {
                const { data: stockRow } = await supabase
                    .from('stock_actual')
                    .select('unidades_disponibles')
                    .eq('producto_id', pedido.producto_id)
                    .maybeSingle()

                const stockActual = stockRow?.unidades_disponibles || 0
                const nuevoStock = Math.max(0, stockActual - udsRecibidas)

                await supabase
                    .from('stock_actual')
                    .upsert({
                        producto_id: pedido.producto_id,
                        unidades_disponibles: nuevoStock,
                        updated_at: new Date().toISOString(),
                    }, { onConflict: 'producto_id' })
            }

            const { error } = await supabase
                .from('pedidos_proveedor')
                .update({ estado: 'en_transito', fecha_real_llegada: null })
                .eq('id', pedido.id)

            if (error) {
                toast.error('Error al revertir estado: ' + error.message)
            } else {
                toast.success(`Pedido revertido a "En tránsito" — Stock ajustado`)
                cargarPedidos()
            }
            return
        }

        const { error } = await supabase
            .from('pedidos_proveedor')
            .update({ estado: nuevoEstado })
            .eq('id', pedido.id)

        if (error) {
            toast.error('Error al cambiar estado: ' + error.message)
        } else {
            toast.success(`Estado cambiado a "${nuevoEstado.replace('_', ' ')}"`)
            cargarPedidos()
        }
    }

    // Confirmar recepción con fecha real
    const handleConfirmarRecibido = async () => {
        if (!modalRecibido) return

        const { error } = await supabase
            .from('pedidos_proveedor')
            .update({
                estado: 'recibido',
                fecha_real_llegada: fechaRealLlegada || null,
            })
            .eq('id', modalRecibido.id)

        if (error) {
            toast.error('Error: ' + error.message)
        } else {
            // Update stock_actual: add received units to current stock
            const productoId = modalRecibido.producto_id
            const udsRecibidas = parseInt(modalRecibido.unidades) || 0

            if (productoId && udsRecibidas > 0) {
                // Fetch current stock
                const { data: stockRow } = await supabase
                    .from('stock_actual')
                    .select('unidades_disponibles')
                    .eq('producto_id', productoId)
                    .maybeSingle()

                const stockActual = stockRow?.unidades_disponibles || 0
                const nuevoStock = stockActual + udsRecibidas

                // Upsert: update if exists, create if not
                const { error: stockError } = await supabase
                    .from('stock_actual')
                    .upsert({
                        producto_id: productoId,
                        unidades_disponibles: nuevoStock,
                        updated_at: new Date().toISOString(),
                    }, { onConflict: 'producto_id' })

                if (stockError) {
                    toast.error('Pedido recibido, pero error al actualizar stock: ' + stockError.message)
                } else {
                    toast.success(`Pedido recibido — Stock actualizado: +${udsRecibidas} ud (total: ${nuevoStock} ud)`)
                }
            } else {
                toast.success('Pedido marcado como recibido')
            }

            setModalRecibido(null)
            cargarPedidos()
        }
    }

    // Colores para badges de estado
    const estadoBadge = (estado) => {
        const estilos = {
            pendiente: 'badge-warning',
            en_transito: 'badge-info',
            recibido: 'badge-success',
            cancelado: 'badge-danger',
        }
        const labels = {
            pendiente: 'Pendiente',
            en_transito: 'En tránsito',
            recibido: 'Recibido',
            cancelado: 'Cancelado',
        }
        return (
            <span className={`badge ${estilos[estado] || 'badge-neutral'}`}>
                {labels[estado] || estado}
            </span>
        )
    }

    // Badge de envío
    const envioBadge = (metodo) => {
        if (!metodo) return <span style={{ color: 'var(--text-muted)' }}>—</span>
        const isAereo = metodo === 'aereo'
        return (
            <span className={`badge ${isAereo ? 'badge-info' : 'badge-neutral'}`}>
                {isAereo ? '✈ Aéreo' : '🚢 Mar.'}
            </span>
        )
    }

    const flags = { 'China': '🇨🇳', 'España': '🇪🇸', 'Turquía': '🇹🇷', 'India': '🇮🇳', 'USA': '🇺🇸', 'UK': '🇬🇧', 'Italia': '🇮🇹', 'Portugal': '🇵🇹', 'Francia': '🇫🇷', 'Alemania': '🇩🇪' }

    // Columnas de la tabla
    const columns = [
        {
            key: 'fecha_pedido',
            label: 'Fecha',
            render: (row) => row.fecha_pedido ? new Date(row.fecha_pedido).toLocaleDateString('es-ES') : '—',
        },
        {
            key: 'unidades',
            label: 'Uds.',
            render: (row) => row.unidades?.toLocaleString('es-ES') || '—',
        },
        {
            key: 'fecha_estimada_llegada',
            label: 'Llegada est.',
            render: (row) => {
                if (!row.fecha_estimada_llegada) return <span style={{ color: 'var(--text-muted)' }}>—</span>
                const fecha = new Date(row.fecha_estimada_llegada)
                return <span className="whitespace-nowrap text-xs">{fecha.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</span>
            },
        },
        {
            key: 'fecha_real_llegada',
            label: 'Llegada real',
            render: (row) => {
                if (!row.fecha_real_llegada) return <span style={{ color: 'var(--text-muted)' }}>—</span>
                const fecha = new Date(row.fecha_real_llegada)
                return <span className="whitespace-nowrap text-xs font-medium">{fecha.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</span>
            },
        },
        {
            key: 'retraso',
            label: 'Retraso',
            render: (row) => {
                if (!row.fecha_real_llegada || !row.fecha_estimada_llegada) return <span style={{ color: 'var(--text-muted)' }}>—</span>
                const real = new Date(row.fecha_real_llegada)
                const est = new Date(row.fecha_estimada_llegada)
                const diffDays = Math.round((real - est) / (1000 * 60 * 60 * 24))
                if (diffDays <= 0) {
                    return <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(16,185,129,0.15)', color: '#10b981' }}>
                        {diffDays === 0 ? 'A tiempo' : `${Math.abs(diffDays)}d antes`}
                    </span>
                }
                return <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(239,68,68,0.15)', color: '#ef4444' }}>
                    +{diffDays}d tarde
                </span>
            },
        },
        {
            key: 'producto',
            label: 'Producto',
            render: (row) => {
                const p = row.productos
                if (!p?.nombre) return '—'
                const c = p.color || (p.slug === 'arrugas' ? '#ec4899' : p.slug === 'ojeras' ? '#f59e0b' : '#8b5cf6')
                return <span className="text-xs font-semibold px-2.5 py-1 rounded-full whitespace-nowrap" style={{ backgroundColor: c + '22', color: c, border: `1px solid ${c}44` }}>{p.nombre}</span>
            },
        },
        {
            key: 'proveedor',
            label: 'Proveedor',
            render: (row) => {
                const prov = row.proveedores
                if (!prov?.nombre) return '—'
                const flag = flags[prov.pais] || (prov.pais ? '🌐' : '')
                return <span className="whitespace-nowrap">{prov.nombre} {flag}</span>
            },
        },
        {
            key: 'coste_total',
            label: 'Coste',
            render: (row) => {
                const producto = parseFloat(row.coste_total) || 0
                const envio = parseFloat(row.coste_envio) || 0
                const total = producto + envio
                return (
                    <div className="whitespace-nowrap">
                        <span className="font-medium">{total.toFixed(2)} €</span>
                        {envio > 0 && <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>envío: {envio.toFixed(0)}€</p>}
                    </div>
                )
            },
        },
        {
            key: 'precio_medio_ud',
            label: '€/ud',
            render: (row) => {
                const producto = parseFloat(row.coste_total) || 0
                const envio = parseFloat(row.coste_envio) || 0
                const total = producto + envio
                const uds = parseInt(row.unidades) || 0
                if (uds === 0) return '—'
                const precioMedio = total / uds
                return <span className="font-medium text-xs">{precioMedio.toFixed(2)} €</span>
            },
        },
        {
            key: 'metodo_pago',
            label: 'Pago',
            render: (row) => {
                if (!row.metodo_pago) return <span style={{ color: 'var(--text-muted)' }}>—</span>
                const isKlarna = row.metodo_pago === 'Klarna'
                return (
                    <span className="text-[11px] px-2 py-0.5 rounded-full font-medium whitespace-nowrap"
                        style={{
                            backgroundColor: isKlarna ? 'rgba(236,72,153,0.15)' : 'rgba(107,114,128,0.15)',
                            color: isKlarna ? '#ec4899' : 'var(--text-secondary)',
                        }}>
                        {row.metodo_pago}
                    </span>
                )
            },
        },
        {
            key: 'estado_pago',
            label: 'Est. Pago',
            render: (row) => {
                const klarnaPlan = row.pagos_klarna?.[0]
                if (!row.metodo_pago) return <span style={{ color: 'var(--text-muted)' }}>—</span>
                if (row.metodo_pago !== 'Klarna') {
                    return <span className="text-[11px] px-2 py-0.5 rounded-full font-medium" style={{ backgroundColor: 'rgba(16,185,129,0.15)', color: '#10b981' }}>Pagado</span>
                }
                if (!klarnaPlan) {
                    return <span className="text-[11px] px-2 py-0.5 rounded-full font-medium" style={{ backgroundColor: 'rgba(245,158,11,0.15)', color: '#f59e0b' }}>Sin plan</span>
                }
                const plazos = klarnaPlan.plazos_klarna || []
                const pagados = plazos.filter(p => p.pagado).length
                const totalPlazos = plazos.length
                const pendiente = plazos.filter(p => !p.pagado).reduce((s, p) => s + parseFloat(p.importe), 0)
                if (pagados === totalPlazos) {
                    return <span className="text-[11px] px-2 py-0.5 rounded-full font-medium" style={{ backgroundColor: 'rgba(16,185,129,0.15)', color: '#10b981' }}>Pagado</span>
                }
                return (
                    <div className="whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                            <div className="w-12 h-1.5 rounded-full" style={{ backgroundColor: 'var(--bg-hover)' }}>
                                <div className="h-full rounded-full" style={{ width: `${(pagados / totalPlazos) * 100}%`, backgroundColor: '#f59e0b' }} />
                            </div>
                            <span className="text-[10px] font-medium" style={{ color: '#f59e0b' }}>{pagados}/{totalPlazos}</span>
                        </div>
                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>-{pendiente.toFixed(0)}€ pte</p>
                    </div>
                )
            },
        },
        {
            key: 'metodo_envio',
            label: 'Envío',
            render: (row) => envioBadge(row.metodo_envio),
        },
        {
            key: 'referencia',
            label: 'Ref.',
            render: (row) => row.referencia ? (
                <span className="text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>{row.referencia}</span>
            ) : <span style={{ color: 'var(--text-muted)' }}>—</span>,
        },
        {
            key: 'estado',
            label: 'Estado',
            render: (row) => estadoBadge(row.estado),
        },
        {
            key: 'acciones',
            label: 'Acciones',
            sortable: false,
            render: (row) => {
                return (
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => handleEditar(row)}
                            className="text-sm font-medium"
                            style={{ color: 'var(--color-primary-500)' }}
                        >
                            Editar
                        </button>
                        <button
                            onClick={() => handleDuplicar(row)}
                            className="text-sm font-medium"
                            style={{ color: 'var(--text-secondary)' }}
                            title="Duplicar pedido"
                        >
                            Duplicar
                        </button>
                        {row.estado !== 'cancelado' && (
                            <select
                                className="text-xs rounded-md px-2 py-1 cursor-pointer"
                                style={{ border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-input)', color: 'var(--text-primary)' }}
                                value=""
                                onChange={(e) => {
                                    if (e.target.value) handleCambiarEstado(row, e.target.value)
                                }}
                            >
                                <option value="">Estado...</option>
                                {row.estado === 'pendiente' && (
                                    <>
                                        <option value="en_transito">→ En tránsito</option>
                                        <option value="cancelado">→ Cancelado</option>
                                    </>
                                )}
                                {row.estado === 'en_transito' && (
                                    <>
                                        <option value="recibido">→ Recibido</option>
                                        <option value="cancelado">→ Cancelado</option>
                                    </>
                                )}
                                {row.estado === 'recibido' && (
                                    <option value="en_transito">→ En tránsito</option>
                                )}
                            </select>
                        )}
                    </div>
                )
            },
        },
    ]

    // Calcular resumen de costes para el formulario
    const resumenCoste = () => {
        const unitario = parseFloat(form.coste_unitario) || 0
        const uds = parseInt(form.unidades) || 0
        const totalForm = parseFloat(form.coste_total) || (unitario * uds)
        const envio = parseFloat(form.coste_envio) || 0

        if (!unitario && !totalForm) return null

        // Si envío incluido: el total del form YA tiene envío dentro
        // Coste producto = total - envío
        // Gran total = total del form (ya incluye envío)
        if (form.envio_incluido && envio > 0) {
            const costoProducto = totalForm - envio
            const unitarioReal = uds > 0 ? costoProducto / uds : 0
            return {
                unitario: unitarioReal,
                uds,
                total: costoProducto,   // coste solo producto
                envio,
                granTotal: totalForm,    // total que pagó (incluye envío)
                envioIncluido: true,
            }
        }

        // Envío aparte: total es solo producto, gran total = producto + envío
        const granTotal = totalForm + envio
        return { unitario, uds, total: totalForm, envio, granTotal, envioIncluido: false }
    }

    return (
        <div>
            {/* Cabecera de la página */}
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Pedidos a Proveedor</h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>Registro y seguimiento de pedidos de stock</p>
                </div>
                <button onClick={handleNuevo} className="btn-primary">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Nuevo Pedido
                </button>
            </div>

            {/* Barra de filtros */}
            <div className="flex flex-wrap gap-3 mb-4">
                <select
                    className="form-select w-auto min-w-[150px]"
                    value={filtroEstado}
                    onChange={e => setFiltroEstado(e.target.value)}
                >
                    <option value="">Todos los estados</option>
                    <option value="pendiente">Pendiente</option>
                    <option value="en_transito">En tránsito</option>
                    <option value="recibido">Recibido</option>
                    <option value="cancelado">Cancelado</option>
                </select>

                <select
                    className="form-select w-auto min-w-[150px]"
                    value={filtroProducto}
                    onChange={e => setFiltroProducto(e.target.value)}
                >
                    <option value="">Todos los productos</option>
                    {productos.map(p => (
                        <option key={p.id} value={p.id}>{p.nombre}</option>
                    ))}
                </select>

                <select
                    className="form-select w-auto min-w-[150px]"
                    value={filtroProveedor}
                    onChange={e => setFiltroProveedor(e.target.value)}
                >
                    <option value="">Todos los proveedores</option>
                    {proveedores.map(p => (
                        <option key={p.id} value={p.id}>{p.nombre}</option>
                    ))}
                </select>

                {(filtroEstado || filtroProducto || filtroProveedor) && (
                    <button
                        onClick={() => { setFiltroEstado(''); setFiltroProducto(''); setFiltroProveedor('') }}
                        className="text-sm underline"
                        style={{ color: 'var(--text-secondary)' }}
                    >
                        Limpiar filtros
                    </button>
                )}
            </div>

            {/* Tabla de pedidos */}
            <DataTable
                columns={columns}
                data={pedidos}
                loading={loading}
                emptyMessage="No hay pedidos registrados"
                rowStyle={(row) => row.estado === 'recibido' ? { opacity: 0.45 } : {}}
            />

            {/* Panel lateral para crear/editar pedido */}
            <SlidePanel
                isOpen={panelOpen}
                onClose={() => setPanelOpen(false)}
                title={editingPedido ? 'Editar Pedido a Proveedor' : 'Nuevo Pedido a Proveedor'}
            >
                <form onSubmit={handleGuardar} className="space-y-5">
                    {/* Referencia */}
                    <div>
                        <label className="form-label">Referencia (opcional)</label>
                        <input
                            type="text"
                            className="form-input"
                            value={form.referencia}
                            onChange={e => setForm({ ...form, referencia: e.target.value })}
                            placeholder="Ej: ALI-2026-003"
                        />
                    </div>

                    {/* Producto */}
                    <div>
                        <label className="form-label">Producto</label>
                        <select
                            className="form-select"
                            value={form.producto_id}
                            onChange={e => {
                                setForm({ ...form, producto_id: e.target.value })
                                sugerirCoste(e.target.value, form.proveedor_id)
                            }}
                            required
                        >
                            <option value="">Seleccionar producto</option>
                            {productos.map(p => (
                                <option key={p.id} value={p.id}>{p.nombre}</option>
                            ))}
                        </select>
                    </div>

                    {/* Proveedor */}
                    <div>
                        <label className="form-label">Proveedor</label>
                        <select
                            className="form-select"
                            value={form.proveedor_id}
                            onChange={e => {
                                setForm({ ...form, proveedor_id: e.target.value })
                                sugerirCoste(form.producto_id, e.target.value)
                            }}
                            required
                        >
                            <option value="">Seleccionar proveedor</option>
                            {proveedores.map(p => (
                                <option key={p.id} value={p.id}>{p.nombre}</option>
                            ))}
                        </select>
                    </div>

                    {/* Unidades */}
                    <div>
                        <label className="form-label">Unidades</label>
                        <input
                            type="number"
                            className="form-input"
                            value={form.unidades}
                            onChange={e => handleUnidadesChange(e.target.value)}
                            placeholder="Ej: 1000"
                            required
                        />
                    </div>

                    {/* Toggle modo coste */}
                    <div>
                        <label className="form-label mb-2">Modo de coste</label>
                        <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid var(--border-color)' }}>
                            <button
                                type="button"
                                className="flex-1 px-3 py-2 text-sm font-medium transition-colors"
                                style={{
                                    backgroundColor: form.modo_coste === 'unitario' ? 'var(--color-primary-500)' : 'var(--bg-input)',
                                    color: form.modo_coste === 'unitario' ? 'white' : 'var(--text-secondary)',
                                }}
                                onClick={() => setForm({ ...form, modo_coste: 'unitario' })}
                            >
                                Coste unitario
                            </button>
                            <button
                                type="button"
                                className="flex-1 px-3 py-2 text-sm font-medium transition-colors"
                                style={{
                                    backgroundColor: form.modo_coste === 'total' ? 'var(--color-primary-500)' : 'var(--bg-input)',
                                    color: form.modo_coste === 'total' ? 'white' : 'var(--text-secondary)',
                                }}
                                onClick={() => setForm({ ...form, modo_coste: 'total' })}
                            >
                                Coste total
                            </button>
                        </div>
                    </div>

                    {/* Costes */}
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="form-label">
                                Coste unitario (€)
                                {form.modo_coste === 'total' && (
                                    <span className="text-xs ml-1" style={{ color: 'var(--text-muted)' }}>— calculado</span>
                                )}
                            </label>
                            <input
                                type="number"
                                step="0.0001"
                                className="form-input"
                                style={form.modo_coste === 'total' ? { backgroundColor: 'var(--bg-hover)', color: 'var(--text-muted)' } : {}}
                                value={form.coste_unitario}
                                onChange={e => handleCosteUnitarioChange(e.target.value)}
                                placeholder={form.modo_coste === 'unitario' ? 'Ej: 1.15' : 'Auto'}
                                readOnly={form.modo_coste === 'total'}
                                required={form.modo_coste === 'unitario'}
                            />
                        </div>
                        <div>
                            <label className="form-label">
                                Coste total (€)
                                {form.modo_coste === 'unitario' && (
                                    <span className="text-xs ml-1" style={{ color: 'var(--text-muted)' }}>— calculado</span>
                                )}
                            </label>
                            <input
                                type="number"
                                step="0.01"
                                className="form-input"
                                style={form.modo_coste === 'unitario' ? { backgroundColor: 'var(--bg-hover)', color: 'var(--text-muted)' } : {}}
                                value={form.coste_total}
                                onChange={e => handleCosteTotalChange(e.target.value)}
                                placeholder={form.modo_coste === 'total' ? 'Ej: 1150.00' : 'Auto'}
                                readOnly={form.modo_coste === 'unitario'}
                                required={form.modo_coste === 'total'}
                            />
                        </div>
                    </div>

                    {/* Coste envío */}
                    <div>
                        <label className="form-label">Coste de envío (€) <span className="text-xs" style={{ color: 'var(--text-muted)' }}>— opcional</span></label>
                        <input
                            type="number"
                            step="0.01"
                            className="form-input"
                            value={form.coste_envio}
                            onChange={e => handleCosteEnvioChange(e.target.value)}
                            placeholder="Ej: 250.00"
                        />
                    </div>

                    {/* Toggle envío incluido */}
                    {form.coste_envio && (
                        <label className="flex items-center gap-2 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={form.envio_incluido}
                                onChange={e => handleEnvioIncluidoChange(e.target.checked)}
                                className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                            />
                            <span className="text-sm" style={{ color: 'var(--text-primary)' }}>Envío incluido en el coste total</span>
                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>(descontará el envío para calcular coste de producto)</span>
                        </label>
                    )}

                    {/* Resumen de costes */}
                    {resumenCoste() && (
                        <div className="rounded-lg p-3 text-sm space-y-1" style={{ backgroundColor: 'var(--summary-bg)' }}>
                            {resumenCoste().envioIncluido ? (
                                <>
                                    <div className="flex justify-between" style={{ color: 'var(--text-secondary)' }}>
                                        <span>Total pagado (con envío):</span>
                                        <span>{resumenCoste().granTotal.toFixed(2)} €</span>
                                    </div>
                                    <div className="flex justify-between" style={{ color: 'var(--text-secondary)' }}>
                                        <span>− Envío:</span>
                                        <span>−{resumenCoste().envio.toFixed(2)} €</span>
                                    </div>
                                    <div className="flex justify-between pt-1 mt-1" style={{ borderTop: '1px solid var(--summary-border)' }}>
                                        <span className="font-semibold" style={{ color: 'var(--summary-text)' }}>
                                            Coste producto ({resumenCoste().uds} uds × {resumenCoste().unitario.toFixed(4)} €):
                                        </span>
                                        <span className="font-bold" style={{ color: 'var(--summary-text)' }}>{resumenCoste().total.toFixed(2)} €</span>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className="flex justify-between">
                                        <span style={{ color: 'var(--text-secondary)' }}>Producto ({resumenCoste().uds} uds × {resumenCoste().unitario.toFixed(4)} €):</span>
                                        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{resumenCoste().total.toFixed(2)} €</span>
                                    </div>
                                    {resumenCoste().envio > 0 && (
                                        <div className="flex justify-between">
                                            <span style={{ color: 'var(--text-secondary)' }}>Envío:</span>
                                            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{resumenCoste().envio.toFixed(2)} €</span>
                                        </div>
                                    )}
                                    {resumenCoste().envio > 0 && (
                                        <div className="flex justify-between pt-1 mt-1" style={{ borderTop: '1px solid var(--summary-border)' }}>
                                            <span className="font-semibold" style={{ color: 'var(--summary-text)' }}>Total pedido:</span>
                                            <span className="font-bold" style={{ color: 'var(--summary-text)' }}>{resumenCoste().granTotal.toFixed(2)} €</span>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    )}

                    {/* Método de envío */}
                    <div>
                        <label className="form-label">Método de envío</label>
                        <select
                            className="form-select"
                            value={form.metodo_envio}
                            onChange={e => setForm({ ...form, metodo_envio: e.target.value })}
                        >
                            <option value="">Seleccionar...</option>
                            <option value="aereo">✈ Aéreo</option>
                            <option value="maritimo">🚢 Marítimo</option>
                        </select>
                    </div>

                    {/* Método de pago */}
                    <div>
                        <label className="form-label">Método de pago</label>
                        <select
                            className="form-select"
                            value={form.metodo_pago}
                            onChange={e => setForm({ ...form, metodo_pago: e.target.value })}
                        >
                            <option value="">Seleccionar...</option>
                            <option value="Klarna">Klarna</option>
                            <option value="Trade Assurance">Trade Assurance</option>
                            <option value="Transferencia">Transferencia</option>
                            <option value="PayPal">PayPal</option>
                            <option value="Otro">Otro</option>
                        </select>
                    </div>

                    {/* Klarna plan fields - shown when Klarna is selected */}
                    {form.metodo_pago === 'Klarna' && (
                        <div className="rounded-lg p-3 border space-y-3" style={{ backgroundColor: 'rgba(236,72,153,0.05)', borderColor: 'rgba(236,72,153,0.2)' }}>
                            <h4 className="text-xs font-semibold uppercase tracking-wider" style={{ color: '#ec4899' }}>Plan de pago Klarna</h4>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="form-label text-xs">Nº plazos</label>
                                    <select
                                        className="form-select text-sm"
                                        value={form.klarna_num_plazos}
                                        onChange={e => setForm({ ...form, klarna_num_plazos: e.target.value })}
                                    >
                                        <option value="2">2 plazos</option>
                                        <option value="3">3 plazos</option>
                                        <option value="4">4 plazos</option>
                                        <option value="6">6 plazos</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="form-label text-xs">Pago inicial (€)</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        className="form-input text-sm"
                                        value={form.klarna_pago_inicial}
                                        onChange={e => setForm({ ...form, klarna_pago_inicial: e.target.value })}
                                        placeholder="Auto-calculado"
                                    />
                                </div>
                            </div>
                            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                Se creará automáticamente el plan de pago al guardar. El 1er plazo se marca como pagado.
                            </p>
                        </div>
                    )}

                    {/* Fechas */}
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="form-label">Fecha de pedido</label>
                            <input
                                type="date"
                                className="form-input"
                                value={form.fecha_pedido}
                                onChange={e => setForm({ ...form, fecha_pedido: e.target.value })}
                                required
                            />
                        </div>
                        <div>
                            <label className="form-label">Fecha estimada llegada</label>
                            <input
                                type="date"
                                className="form-input"
                                value={form.fecha_estimada_llegada}
                                onChange={e => setForm({ ...form, fecha_estimada_llegada: e.target.value })}
                            />
                        </div>
                    </div>

                    {/* Notas */}
                    <div>
                        <label className="form-label">Notas</label>
                        <textarea
                            className="form-input min-h-[60px] resize-y"
                            value={form.notas}
                            onChange={e => setForm({ ...form, notas: e.target.value })}
                            placeholder="Observaciones del pedido..."
                        />
                    </div>

                    <div className="flex gap-3 pt-4" style={{ borderTop: '1px solid var(--border-color)' }}>
                        <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center">
                            {saving ? 'Guardando...' : editingPedido ? 'Actualizar Pedido' : 'Crear Pedido'}
                        </button>
                        <button type="button" onClick={() => setPanelOpen(false)} className="btn-secondary">
                            Cancelar
                        </button>
                    </div>
                </form>
            </SlidePanel>

            {/* Modal para confirmar recepción con fecha real */}
            {modalRecibido && (
                <div className="fixed inset-0 z-50 flex items-center justify-center">
                    <div
                        className="absolute inset-0"
                        onClick={() => setModalRecibido(null)}
                        style={{ backgroundColor: 'rgba(0,0,0,0.4)', animation: 'fadeIn 0.2s ease' }}
                    />
                    <div
                        className="relative rounded-xl shadow-xl p-6 w-full max-w-sm mx-4"
                        style={{ backgroundColor: 'var(--bg-card)', animation: 'toastSlideIn 0.3s ease' }}
                    >
                        <h3 className="text-lg font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>Confirmar recepción</h3>
                        <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
                            Introduce la fecha real de llegada del pedido de{' '}
                            <strong>{modalRecibido.productos?.nombre}</strong>
                        </p>
                        <div className="mb-4">
                            <label className="form-label">Fecha real de llegada</label>
                            <input
                                type="date"
                                className="form-input"
                                value={fechaRealLlegada}
                                onChange={e => setFechaRealLlegada(e.target.value)}
                            />
                        </div>
                        <div className="flex gap-3">
                            <button onClick={handleConfirmarRecibido} className="btn-primary flex-1 justify-center">
                                Confirmar
                            </button>
                            <button onClick={() => setModalRecibido(null)} className="btn-secondary">
                                Cancelar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
