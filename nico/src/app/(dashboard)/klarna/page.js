'use client'

// Klarna / Cashflow — gestión de pagos a plazos y visión de liquidez
import { useState, useEffect, useCallback, useMemo } from 'react'
import { createClient } from '@/lib/supabase'
import SlidePanel from '@/components/SlidePanel'
import { useToast } from '@/components/Toast'

export default function KlarnaPage() {
    const supabase = createClient()
    const toast = useToast()

    // State
    const [pagos, setPagos] = useState([])
    const [pedidos, setPedidos] = useState([])
    const [loading, setLoading] = useState(true)
    const [panelOpen, setPanelOpen] = useState(false)
    const [saving, setSaving] = useState(false)

    // Form for new Klarna payment
    const [form, setForm] = useState({
        pedido_proveedor_id: '',
        concepto: '',
        importe_total: '',
        pago_inicial: '', // lo que Klarna cobra de golpe (depende del límite)
        num_plazos: '3',
        fecha_primer_pago: new Date().toISOString().split('T')[0],
        notas: '',
    })

    // Load data
    const cargarDatos = useCallback(async () => {
        setLoading(true)
        const [pagosRes, pedidosRes] = await Promise.all([
            supabase
                .from('pagos_klarna')
                .select(`
                    *,
                    pedidos_proveedor ( id, referencia, coste_total, coste_envio, productos(nombre, color, slug), proveedores(nombre, pais) ),
                    plazos_klarna ( * )
                `)
                .order('created_at', { ascending: false }),
            supabase
                .from('pedidos_proveedor')
                .select('id, referencia, coste_total, coste_envio, metodo_pago, productos(nombre, color, slug), proveedores(nombre, pais)')
                .eq('metodo_pago', 'Klarna')
                .order('fecha_pedido', { ascending: false }),
        ])

        if (pagosRes.error) toast.error('Error cargando pagos: ' + pagosRes.error.message)
        setPagos(pagosRes.data || [])
        setPedidos(pedidosRes.data || [])
        setLoading(false)
    }, [])

    useEffect(() => { cargarDatos() }, [cargarDatos])

    // KPIs
    const kpis = useMemo(() => {
        let deudaTotal = 0
        let pagadoTotal = 0
        let proximoPago = null
        const proximos30 = []
        const hoy = new Date()
        const en30 = new Date()
        en30.setDate(en30.getDate() + 30)

        pagos.forEach(p => {
            (p.plazos_klarna || []).forEach(pl => {
                if (pl.pagado) {
                    pagadoTotal += parseFloat(pl.importe)
                } else {
                    deudaTotal += parseFloat(pl.importe)
                    const fv = new Date(pl.fecha_vencimiento)
                    if (!proximoPago || fv < new Date(proximoPago.fecha_vencimiento)) {
                        proximoPago = pl
                    }
                    if (fv <= en30) {
                        proximos30.push({ ...pl, concepto: p.concepto })
                    }
                }
            })
        })

        return { deudaTotal, pagadoTotal, proximoPago, proximos30, totalCompromisos: pagos.length }
    }, [pagos])

    // Create new Klarna payment with auto-generated installments
    const handleCrear = async (e) => {
        e.preventDefault()
        setSaving(true)

        const total = parseFloat(form.importe_total)
        const numPlazos = parseInt(form.num_plazos) || 3

        if (!total || total <= 0) {
            toast.error('Introduce un importe válido')
            setSaving(false)
            return
        }

        // Create the payment
        const { data: pago, error } = await supabase
            .from('pagos_klarna')
            .insert({
                pedido_proveedor_id: form.pedido_proveedor_id || null,
                concepto: form.concepto || 'Pago Klarna',
                importe_total: total,
                num_plazos: numPlazos,
                fecha_primer_pago: form.fecha_primer_pago,
                notas: form.notas || null,
            })
            .select()
            .single()

        if (error) {
            toast.error('Error creando pago: ' + error.message)
            setSaving(false)
            return
        }

        // Auto-generate installments with custom first payment
        const pagoInicial = parseFloat(form.pago_inicial) || parseFloat((total / numPlazos).toFixed(2))
        const restante = total - pagoInicial
        const plazosRestantes = numPlazos - 1
        const importePorPlazoRestante = plazosRestantes > 0 ? parseFloat((restante / plazosRestantes).toFixed(2)) : 0
        const plazos = []

        for (let i = 0; i < numPlazos; i++) {
            const fechaVenc = new Date(form.fecha_primer_pago)
            fechaVenc.setMonth(fechaVenc.getMonth() + i)

            let importe
            if (i === 0) {
                importe = pagoInicial
            } else if (i === numPlazos - 1) {
                // Last installment picks up rounding difference
                importe = parseFloat((restante - importePorPlazoRestante * (plazosRestantes - 1)).toFixed(2))
            } else {
                importe = importePorPlazoRestante
            }

            plazos.push({
                pago_klarna_id: pago.id,
                numero_plazo: i + 1,
                importe,
                fecha_vencimiento: fechaVenc.toISOString().split('T')[0],
                pagado: false,
            })
        }

        const { error: plazosError } = await supabase.from('plazos_klarna').insert(plazos)
        if (plazosError) {
            toast.error('Error generando plazos: ' + plazosError.message)
        } else {
            toast.success(`Pago Klarna creado con ${numPlazos} plazos`)
        }

        setSaving(false)
        setPanelOpen(false)
        setForm({
            pedido_proveedor_id: '',
            concepto: '',
            importe_total: '',
            pago_inicial: '',
            num_plazos: '3',
            fecha_primer_pago: new Date().toISOString().split('T')[0],
            notas: '',
        })
        cargarDatos()
    }

    // Mark installment as paid
    const marcarPagado = async (plazoId) => {
        const { error } = await supabase
            .from('plazos_klarna')
            .update({ pagado: true, fecha_pago: new Date().toISOString().split('T')[0] })
            .eq('id', plazoId)

        if (error) {
            toast.error('Error: ' + error.message)
        } else {
            toast.success('Plazo marcado como pagado')
            cargarDatos()
        }
    }

    // Delete a payment plan
    const eliminarPago = async (pagoId) => {
        const { error } = await supabase.from('pagos_klarna').delete().eq('id', pagoId)
        if (error) {
            toast.error('Error: ' + error.message)
        } else {
            toast.success('Pago eliminado')
            cargarDatos()
        }
    }

    // Pre-fill from pedido
    const handleDesdesPedido = (pedido) => {
        const totalReal = (parseFloat(pedido.coste_total || 0) + parseFloat(pedido.coste_envio || 0)).toFixed(2)
        setForm({
            pedido_proveedor_id: pedido.id,
            concepto: `${pedido.productos?.nombre || 'Pedido'} — ${pedido.proveedores?.nombre || ''}`,
            importe_total: totalReal,
            pago_inicial: '', // user fills in what Klarna actually charged
            num_plazos: '3',
            fecha_primer_pago: new Date().toISOString().split('T')[0],
            notas: `Ref: ${pedido.referencia || '—'}`,
        })
        setPanelOpen(true)
    }

    // Format date in Spanish
    const formatFecha = (f) => {
        if (!f) return '—'
        const d = new Date(f + 'T12:00:00')
        const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
        return `${d.getDate()} ${meses[d.getMonth()]} ${d.getFullYear()}`
    }

    // Country flags & product badge helpers (same as pedidos-proveedor)
    const flags = { 'China': '🇨🇳', 'España': '🇪🇸', 'Turquía': '🇹🇷', 'India': '🇮🇳', 'USA': '🇺🇸', 'UK': '🇬🇧', 'Italia': '🇮🇹', 'Portugal': '🇵🇹', 'Francia': '🇫🇷', 'Alemania': '🇩🇪', 'Corea del Sur': '🇰🇷' }
    const renderProveedor = (prov) => {
        if (!prov?.nombre) return '—'
        const flag = flags[prov.pais] || (prov.pais ? '🌐' : '')
        return <span className="whitespace-nowrap">{prov.nombre} {flag}</span>
    }
    const renderProducto = (prod) => {
        if (!prod?.nombre) return '—'
        const c = prod.color || (prod.slug === 'arrugas' ? '#ec4899' : prod.slug === 'ojeras' ? '#f59e0b' : '#8b5cf6')
        return <span className="text-xs font-semibold px-2.5 py-1 rounded-full whitespace-nowrap" style={{ backgroundColor: c + '22', color: c, border: `1px solid ${c}44` }}>{prod.nombre}</span>
    }

    // Preview installments (with custom first payment)
    const previewPlazos = useMemo(() => {
        const total = parseFloat(form.importe_total) || 0
        const n = parseInt(form.num_plazos) || 3
        if (total <= 0 || n <= 0) return []

        const primerPago = parseFloat(form.pago_inicial) || parseFloat((total / n).toFixed(2))
        const restante = total - primerPago
        const plazosRestantes = n - 1
        const perPlazoRest = plazosRestantes > 0 ? parseFloat((restante / plazosRestantes).toFixed(2)) : 0

        return Array.from({ length: n }, (_, i) => {
            const fecha = new Date(form.fecha_primer_pago || new Date())
            fecha.setMonth(fecha.getMonth() + i)
            let importe
            if (i === 0) {
                importe = primerPago
            } else if (i === n - 1) {
                importe = parseFloat((restante - perPlazoRest * (plazosRestantes - 1)).toFixed(2))
            } else {
                importe = perPlazoRest
            }
            return { num: i + 1, importe, fecha: fecha.toISOString().split('T')[0] }
        })
    }, [form.importe_total, form.pago_inicial, form.num_plazos, form.fecha_primer_pago])

    // Pedidos sin pago klarna asociado todavía
    const pedidosSinKlarna = pedidos.filter(p =>
        !pagos.some(pk => pk.pedido_proveedor_id === p.id)
    )

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-[60vh]">
                <div className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: 'var(--color-primary-500)', borderTopColor: 'transparent' }} />
            </div>
        )
    }

    return (
        <div>
            {/* Header */}
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Klarna / Cashflow</h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>Control de pagos a plazos y liquidez disponible</p>
                </div>
                <button onClick={() => setPanelOpen(true)} className="btn-primary">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Nuevo pago a plazos
                </button>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                {/* Deuda pendiente */}
                <div className="card p-4">
                    <span className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Deuda pendiente</span>
                    <div className="mt-1">
                        <span className="text-2xl font-bold" style={{ color: kpis.deudaTotal > 0 ? '#ef4444' : '#10b981' }}>
                            {kpis.deudaTotal.toFixed(2)} €
                        </span>
                    </div>
                </div>

                {/* Total pagado */}
                <div className="card p-4">
                    <span className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Total pagado</span>
                    <div className="mt-1">
                        <span className="text-2xl font-bold" style={{ color: '#10b981' }}>
                            {kpis.pagadoTotal.toFixed(2)} €
                        </span>
                    </div>
                </div>

                {/* Próximo pago */}
                <div className="card p-4">
                    <span className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Próximo pago</span>
                    <div className="mt-1">
                        {kpis.proximoPago ? (
                            <>
                                <span className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>
                                    {parseFloat(kpis.proximoPago.importe).toFixed(2)} €
                                </span>
                                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                                    {formatFecha(kpis.proximoPago.fecha_vencimiento)}
                                </p>
                            </>
                        ) : (
                            <span className="text-lg" style={{ color: 'var(--text-muted)' }}>Sin pagos</span>
                        )}
                    </div>
                </div>

                {/* Compromisos próx. 30 días */}
                <div className="card p-4">
                    <span className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Próximos 30 días</span>
                    <div className="mt-1">
                        <span className="text-2xl font-bold" style={{ color: kpis.proximos30.length > 0 ? '#f59e0b' : 'var(--text-primary)' }}>
                            {kpis.proximos30.reduce((s, p) => s + parseFloat(p.importe), 0).toFixed(2)} €
                        </span>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {kpis.proximos30.length} plazo{kpis.proximos30.length !== 1 ? 's' : ''}
                        </p>
                    </div>
                </div>
            </div>

            {/* Pedidos Klarna sin plan de pago */}
            {pedidosSinKlarna.length > 0 && (
                <div className="card p-4 mb-6">
                    <h3 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>
                        ⚠️ Pedidos Klarna sin plan de pago ({pedidosSinKlarna.length})
                    </h3>
                    <div className="space-y-2">
                        {pedidosSinKlarna.map(p => (
                            <div key={p.id} className="flex items-center justify-between p-3 rounded-lg border" style={{ backgroundColor: 'var(--bg-hover)', borderColor: 'var(--border-light)' }}>
                                <div>
                                    <p className="text-sm font-medium flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                        {renderProducto(p.productos)} — {renderProveedor(p.proveedores)}
                                    </p>
                                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Ref: {p.referencia || '—'}</p>
                                </div>
                                <div className="flex items-center gap-3">
                                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                                        {(parseFloat(p.coste_total || 0) + parseFloat(p.coste_envio || 0)).toFixed(2)} €
                                    </span>
                                    <button
                                        onClick={() => handleDesdesPedido(p)}
                                        className="text-xs font-medium px-3 py-1.5 rounded-md"
                                        style={{ backgroundColor: 'var(--color-primary-500)', color: '#fff' }}
                                    >
                                        Crear plan
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Pagos registrados */}
            <div className="space-y-4">
                <h3 className="text-sm font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Planes de pago ({pagos.length})
                </h3>

                {pagos.length === 0 ? (
                    <div className="card p-8 text-center">
                        <svg className="w-10 h-10 mx-auto mb-3 opacity-30" fill="none" viewBox="0 0 24 24" stroke="currentColor" style={{ color: 'var(--text-muted)' }}>
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No hay planes de pago registrados</p>
                        <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Crea uno para empezar a controlar tu cashflow</p>
                    </div>
                ) : (
                    pagos.map(pago => {
                        const plazos = (pago.plazos_klarna || []).sort((a, b) => a.numero_plazo - b.numero_plazo)
                        const pagadosCount = plazos.filter(p => p.pagado).length
                        const totalPagado = plazos.filter(p => p.pagado).reduce((s, p) => s + parseFloat(p.importe), 0)
                        const pendiente = parseFloat(pago.importe_total) - totalPagado
                        const progreso = plazos.length > 0 ? (pagadosCount / plazos.length) * 100 : 0

                        return (
                            <div key={pago.id} className="card overflow-hidden">
                                {/* Header */}
                                <div className="p-4 flex items-center justify-between" style={{ borderBottom: '1px solid var(--border-light)' }}>
                                    <div>
                                        <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{pago.concepto}</h4>
                                        {pago.pedidos_proveedor && (
                                            <p className="text-xs flex items-center gap-2 mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                                {renderProducto(pago.pedidos_proveedor.productos)} — {renderProveedor(pago.pedidos_proveedor.proveedores)}
                                            </p>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <span className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                                            {parseFloat(pago.importe_total).toFixed(2)} €
                                        </span>
                                        <button onClick={() => eliminarPago(pago.id)} className="p-1.5 rounded-md" style={{ color: '#ef4444' }} title="Eliminar plan">
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                            </svg>
                                        </button>
                                    </div>
                                </div>

                                {/* Progress bar */}
                                <div className="px-4 pt-3 pb-1">
                                    <div className="flex items-center justify-between text-xs mb-1">
                                        <span style={{ color: 'var(--text-muted)' }}>{pagadosCount}/{plazos.length} plazos pagados</span>
                                        <span style={{ color: pendiente > 0 ? '#f59e0b' : '#10b981' }}>Pendiente: {pendiente.toFixed(2)} €</span>
                                    </div>
                                    <div className="w-full h-2 rounded-full" style={{ backgroundColor: 'var(--bg-hover)' }}>
                                        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${progreso}%`, backgroundColor: progreso >= 100 ? '#10b981' : '#3b82f6' }} />
                                    </div>
                                </div>

                                {/* Installments */}
                                <div className="p-4 space-y-2">
                                    {plazos.map(pl => {
                                        const vencido = !pl.pagado && new Date(pl.fecha_vencimiento) < new Date()
                                        return (
                                            <div key={pl.id} className="flex items-center justify-between p-2.5 rounded-lg" style={{ backgroundColor: pl.pagado ? 'rgba(16,185,129,0.08)' : vencido ? 'rgba(239,68,68,0.08)' : 'var(--bg-hover)' }}>
                                                <div className="flex items-center gap-3">
                                                    <div className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold"
                                                        style={{
                                                            backgroundColor: pl.pagado ? 'rgba(16,185,129,0.2)' : vencido ? 'rgba(239,68,68,0.2)' : 'rgba(59,130,246,0.15)',
                                                            color: pl.pagado ? '#10b981' : vencido ? '#ef4444' : '#3b82f6'
                                                        }}>
                                                        {pl.pagado ? '✓' : pl.numero_plazo}
                                                    </div>
                                                    <div>
                                                        <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                                                            Plazo {pl.numero_plazo} — {parseFloat(pl.importe).toFixed(2)} €
                                                        </p>
                                                        <p className="text-xs" style={{ color: pl.pagado ? '#10b981' : vencido ? '#ef4444' : 'var(--text-muted)' }}>
                                                            {pl.pagado
                                                                ? `Pagado el ${formatFecha(pl.fecha_pago)}`
                                                                : vencido
                                                                    ? `⚠️ Vencido: ${formatFecha(pl.fecha_vencimiento)}`
                                                                    : `Vence: ${formatFecha(pl.fecha_vencimiento)}`
                                                            }
                                                        </p>
                                                    </div>
                                                </div>
                                                {!pl.pagado && (
                                                    <button
                                                        onClick={() => marcarPagado(pl.id)}
                                                        className="text-xs font-medium px-3 py-1.5 rounded-md transition-colors"
                                                        style={{ backgroundColor: 'rgba(16,185,129,0.15)', color: '#10b981' }}
                                                    >
                                                        Marcar pagado
                                                    </button>
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>

                                {/* Notes */}
                                {pago.notas && (
                                    <div className="px-4 pb-3">
                                        <p className="text-xs italic" style={{ color: 'var(--text-muted)' }}>💬 {pago.notas}</p>
                                    </div>
                                )}
                            </div>
                        )
                    })
                )}
            </div>

            {/* Create Panel */}
            <SlidePanel
                isOpen={panelOpen}
                onClose={() => setPanelOpen(false)}
                title="Nuevo pago a plazos"
            >
                <form onSubmit={handleCrear} className="space-y-5">
                    {/* Link to pedido (optional) */}
                    <div>
                        <label className="form-label">Pedido asociado <span className="text-xs" style={{ color: 'var(--text-muted)' }}>(opcional)</span></label>
                        <select
                            className="form-input text-sm"
                            value={form.pedido_proveedor_id}
                            onChange={e => {
                                const pid = e.target.value
                                setForm(f => ({ ...f, pedido_proveedor_id: pid }))
                                if (pid) {
                                    const ped = pedidos.find(p => p.id === pid)
                                    if (ped) {
                                        setForm(f => ({
                                            ...f,
                                            pedido_proveedor_id: pid,
                                            concepto: `${ped.productos?.nombre || 'Pedido'} — ${ped.proveedores?.nombre || ''}`,
                                            importe_total: ped.coste_total?.toString() || f.importe_total,
                                        }))
                                    }
                                }
                            }}
                        >
                            <option value="">Sin vincular a pedido</option>
                            {pedidos.map(p => (
                                <option key={p.id} value={p.id}>
                                    {p.productos?.nombre} — {p.proveedores?.nombre} ({(parseFloat(p.coste_total || 0) + parseFloat(p.coste_envio || 0)).toFixed(2)}€)
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="form-label">Concepto</label>
                        <input
                            type="text"
                            className="form-input"
                            value={form.concepto}
                            onChange={e => setForm({ ...form, concepto: e.target.value })}
                            placeholder="Ej: Pedido Antiarrugas Lili"
                            required
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="form-label">Importe total (€)</label>
                            <input
                                type="number"
                                step="0.01"
                                className="form-input"
                                value={form.importe_total}
                                onChange={e => setForm({ ...form, importe_total: e.target.value })}
                                placeholder="Ej: 1000.00"
                                required
                            />
                        </div>
                        <div>
                            <label className="form-label">Nº de plazos</label>
                            <select
                                className="form-input"
                                value={form.num_plazos}
                                onChange={e => setForm({ ...form, num_plazos: e.target.value })}
                            >
                                <option value="2">2 plazos</option>
                                <option value="3">3 plazos</option>
                                <option value="4">4 plazos</option>
                                <option value="6">6 plazos</option>
                            </select>
                        </div>
                    </div>

                    <div>
                        <label className="form-label">Pago inicial (€) <span className="text-xs" style={{ color: 'var(--text-muted)' }}>— lo que Klarna cobra hoy</span></label>
                        <input
                            type="number"
                            step="0.01"
                            className="form-input"
                            value={form.pago_inicial}
                            onChange={e => setForm({ ...form, pago_inicial: e.target.value })}
                            placeholder={`Auto: ${(parseFloat(form.importe_total || 0) / (parseInt(form.num_plazos) || 3)).toFixed(2)}`}
                        />
                        {form.pago_inicial && parseFloat(form.importe_total) > 0 && (
                            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                                Restante: {(parseFloat(form.importe_total) - parseFloat(form.pago_inicial || 0)).toFixed(2)}€ en {(parseInt(form.num_plazos) || 3) - 1} plazos
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="form-label">Fecha 1er pago</label>
                        <input
                            type="date"
                            className="form-input"
                            value={form.fecha_primer_pago}
                            onChange={e => setForm({ ...form, fecha_primer_pago: e.target.value })}
                            required
                        />
                    </div>

                    <div>
                        <label className="form-label">Notas</label>
                        <textarea
                            className="form-input min-h-[60px] resize-y"
                            value={form.notas}
                            onChange={e => setForm({ ...form, notas: e.target.value })}
                            placeholder="Observaciones..."
                        />
                    </div>

                    {/* Preview installments */}
                    {previewPlazos.length > 0 && (
                        <div className="rounded-lg p-3 border" style={{ backgroundColor: 'var(--bg-hover)', borderColor: 'var(--border-light)' }}>
                            <h4 className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>
                                Vista previa de plazos
                            </h4>
                            <div className="space-y-1.5">
                                {previewPlazos.map(p => (
                                    <div key={p.num} className="flex justify-between text-sm">
                                        <span style={{ color: 'var(--text-secondary)' }}>Plazo {p.num} — {formatFecha(p.fecha)}</span>
                                        <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{p.importe.toFixed(2)} €</span>
                                    </div>
                                ))}
                                <div className="flex justify-between text-sm pt-1.5 mt-1.5" style={{ borderTop: '1px solid var(--border-light)' }}>
                                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>Total</span>
                                    <span className="font-bold" style={{ color: 'var(--text-primary)' }}>{parseFloat(form.importe_total || 0).toFixed(2)} €</span>
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="flex gap-3 pt-4" style={{ borderTop: '1px solid var(--border-color)' }}>
                        <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center">
                            {saving ? 'Creando...' : 'Crear plan de pago'}
                        </button>
                        <button type="button" onClick={() => setPanelOpen(false)} className="btn-secondary">
                            Cancelar
                        </button>
                    </div>
                </form>
            </SlidePanel>
        </div>
    )
}
