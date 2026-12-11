'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { createClient } from '@/lib/supabase'
import SlidePanel from '@/components/SlidePanel'
import { useToast } from '@/components/Toast'

const fmtEur = (v) => v != null ? `${Number(v).toFixed(2)} €` : '—'
const fmtDate = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : null

// Proveedor = primera palabra del nombre (LOPI Plan 300 -> LOPI, Beeping >500 -> Beeping)
const proveedorDe = (emp) => (emp?.empresa || '').trim().split(/\s+/)[0] || 'Otros'

// Líneas de coste de una tarifa (con IVA)
const lineasEntrega = (e) => [
    ['Envío', Number(e.coste_envio_iva) || 0],
    ['Packing (1ª ud.)', Number(e.coste_packing_iva) || 0],
    ['Ud. adicional', Number(e.coste_unidad_adicional_iva) || 0],
    ['COD', Number(e.tarifa_cod_iva) || 0],
]
const lineasDevol = (e) => [
    ['Envío devolución', Number(e.coste_envio_devolucion_iva) || 0],
    ['Packing devolución', Number(e.coste_packing_devolucion_iva) || 0],
    ['Ud. adicional dev.', Number(e.coste_unidad_adicional_devolucion_iva) || 0],
]
const sumLineas = (arr) => arr.reduce((s, [, v]) => s + v, 0)

export default function FulfillmentPage() {
    const supabaseRef = useRef(createClient())
    const supabase = supabaseRef.current
    const toast = useToast()

    const [empresas, setEmpresas] = useState([])
    const [loading, setLoading] = useState(true)
    const [panelOpen, setPanelOpen] = useState(false)
    const [editing, setEditing] = useState(null)
    const [saving, setSaving] = useState(false)
    const [conIva, setConIva] = useState(true)

    // Comparador de dos tarifas (plegable, cerrado por defecto, sin preselección)
    const [showComparador, setShowComparador] = useState(false)
    const [compareA, setCompareA] = useState('')
    const [compareB, setCompareB] = useState('')

    // Simulador de beneficio por tasa de entrega (dentro del comparador)
    const [simPedidos, setSimPedidos] = useState(500)
    const [simAov, setSimAov] = useState(39)      // precio medio cobrado por pedido entregado (€)
    const [simCoste, setSimCoste] = useState(6)   // coste de producto por pedido (€)
    const [simTasaA, setSimTasaA] = useState(70)  // % entrega tarifa A
    const [simTasaB, setSimTasaB] = useState(75)  // % entrega tarifa B

    const emptyForm = {
        empresa: '', transportista: '',
        coste_envio_iva: '', coste_packing_iva: '', tarifa_cod_iva: '',
        coste_envio_devolucion_iva: '', coste_packing_devolucion_iva: '',
        coste_unidad_adicional_iva: '', coste_unidad_adicional_devolucion_iva: '',
        fecha_inicio: '', fecha_fin: '',
    }
    const [form, setForm] = useState(emptyForm)

    // === Load ===
    async function loadData() {
        setLoading(true)
        const { data } = await supabase.from('costes_fulfillment').select('*')
        const sorted = (data || []).sort((a, b) => {
            if (a.activo && !b.activo) return -1
            if (!a.activo && b.activo) return 1
            if (a.fecha_inicio && !b.fecha_inicio) return -1
            if (!a.fecha_inicio && b.fecha_inicio) return 1
            return (b.fecha_inicio || '').localeCompare(a.fecha_inicio || '')
        })
        setEmpresas(sorted)
        setLoading(false)
    }

    useEffect(() => { loadData() }, []) // eslint-disable-line

    // Current provider by today's date (use state to avoid SSR/CSR hydration mismatch)
    const [hoy, setHoy] = useState('2000-01-01')
    useEffect(() => { setHoy(new Date().toISOString().split('T')[0]) }, [])
    const actualId = empresas.find(e => {
        const s = e.fecha_inicio || '2000-01-01'
        const f = e.fecha_fin || '2099-12-31'
        return hoy >= s && hoy <= f
    })?.id

    // === Agrupación por proveedor ===
    // Cada grupo = un proveedor (LOPI, Beeping...). El que contiene la tarifa ACTUAL va primero.
    const grupos = useMemo(() => {
        const map = {}
        empresas.forEach(e => {
            const p = proveedorDe(e)
            if (!map[p]) map[p] = { nombre: p, items: [] }
            map[p].items.push(e)
        })
        const arr = Object.values(map)
        arr.forEach(g => g.tieneActual = g.items.some(e => e.id === actualId))
        return arr.sort((a, b) => (b.tieneActual ? 1 : 0) - (a.tieneActual ? 1 : 0) || a.nombre.localeCompare(b.nombre))
    }, [empresas, actualId])

    const planA = empresas.find(e => e.id === compareA)
    const planB = empresas.find(e => e.id === compareB)

    // === Handlers ===
    function handleNueva() {
        setEditing(null)
        setForm({ ...emptyForm })
        setConIva(true)
        setPanelOpen(true)
    }

    function handleEditar(emp) {
        setEditing(emp)
        setForm({
            empresa: emp.empresa || '',
            transportista: emp.transportista || '',
            coste_envio_iva: emp.coste_envio_iva?.toString() || '',
            coste_packing_iva: emp.coste_packing_iva?.toString() || '',
            tarifa_cod_iva: emp.tarifa_cod_iva?.toString() || '',
            coste_envio_devolucion_iva: emp.coste_envio_devolucion_iva?.toString() || '',
            coste_packing_devolucion_iva: emp.coste_packing_devolucion_iva?.toString() || '',
            coste_unidad_adicional_iva: emp.coste_unidad_adicional_iva?.toString() || '',
            coste_unidad_adicional_devolucion_iva: emp.coste_unidad_adicional_devolucion_iva?.toString() || '',
            fecha_inicio: emp.fecha_inicio || '',
            fecha_fin: emp.fecha_fin || '',
        })
        setConIva(true)
        setPanelOpen(true)
    }

    async function handleGuardar(e) {
        e.preventDefault()
        setSaving(true)
        // Form SIEMPRE almacena valores con IVA (la conversión se hace en onBlur del input)
        const toNum = (v) => parseFloat(String(v).replace(',', '.')) || 0
        const payload = {
            empresa: form.empresa,
            transportista: form.transportista,
            modelo: 'plano',
            coste_envio_iva: toNum(form.coste_envio_iva),
            coste_packing_iva: toNum(form.coste_packing_iva),
            tarifa_cod_iva: toNum(form.tarifa_cod_iva),
            coste_envio_devolucion_iva: toNum(form.coste_envio_devolucion_iva),
            coste_packing_devolucion_iva: toNum(form.coste_packing_devolucion_iva),
            coste_unidad_adicional_iva: toNum(form.coste_unidad_adicional_iva),
            coste_unidad_adicional_devolucion_iva: toNum(form.coste_unidad_adicional_devolucion_iva),
            fecha_inicio: form.fecha_inicio || null,
            fecha_fin: form.fecha_fin || null,
        }
        if (editing) {
            const { error } = await supabase.from('costes_fulfillment').update(payload).eq('id', editing.id)
            if (error) { toast.error('Error: ' + error.message) } else { toast.success('Actualizado'); setPanelOpen(false); loadData() }
        } else {
            payload.activo = false
            const { error } = await supabase.from('costes_fulfillment').insert(payload)
            if (error) { toast.error('Error: ' + error.message) } else { toast.success('Creado'); setPanelOpen(false); loadData() }
        }
        setSaving(false)
    }

    async function handleEliminar(emp) {
        if (!confirm(`¿Eliminar "${emp.empresa}"?`)) return
        const { error } = await supabase.from('costes_fulfillment').delete().eq('id', emp.id)
        if (error) toast.error('Error: ' + error.message)
        else { toast.success('Eliminado'); loadData() }
    }

    // === Render helpers ===
    const PRICE_FIELDS = ['coste_envio_iva', 'coste_packing_iva', 'tarifa_cod_iva', 'coste_envio_devolucion_iva', 'coste_packing_devolucion_iva', 'coste_unidad_adicional_iva', 'coste_unidad_adicional_devolucion_iva']
    const [editingField, setEditingField] = useState(null) // field currently being edited in sin IVA mode
    const [editingValue, setEditingValue] = useState('')   // raw user input while editing

    function renderInput(label, field, type) {
        const isPrice = PRICE_FIELDS.includes(field)
        const rawVal = form[field]

        // Determine display value
        let displayVal = rawVal
        if (isPrice && !conIva && editingField !== field) {
            // Not editing: show computed sin IVA value
            const num = parseFloat(String(rawVal).replace(',', '.'))
            displayVal = (!isNaN(num) && num !== 0) ? (num / 1.21).toFixed(2) : rawVal
        } else if (isPrice && !conIva && editingField === field) {
            // Currently editing in sin IVA: show raw user input
            displayVal = editingValue
        }

        return (
            <div>
                <label className="form-label">{label}</label>
                <input
                    type={isPrice ? 'text' : type}
                    inputMode={isPrice ? 'decimal' : undefined}
                    className="form-input"
                    value={displayVal}
                    onFocus={() => {
                        if (isPrice && !conIva) {
                            // Start editing: show current sin IVA value
                            const num = parseFloat(String(rawVal).replace(',', '.'))
                            const sinIva = (!isNaN(num) && num !== 0) ? (num / 1.21).toFixed(2) : rawVal
                            setEditingField(field)
                            setEditingValue(sinIva)
                        }
                    }}
                    onBlur={() => {
                        if (isPrice && !conIva && editingField === field) {
                            // Finish editing: convert sin IVA input → con IVA for storage
                            const num = parseFloat(String(editingValue).replace(',', '.'))
                            const conIvaVal = (!isNaN(num) && num !== 0)
                                ? (num * 1.21).toFixed(4).replace(/\.?0+$/, '')
                                : editingValue
                            setForm(prev => ({ ...prev, [field]: conIvaVal }))
                            setEditingField(null)
                        }
                    }}
                    onChange={e => {
                        if (isPrice && !conIva) {
                            setEditingValue(e.target.value)
                        } else {
                            setForm(prev => ({ ...prev, [field]: e.target.value }))
                        }
                    }}
                />
            </div>
        )
    }

    // Tarjeta compacta de una tarifa (apila entrega/devolución para caber en 3 columnas)
    function renderCard(emp) {
        const isActual = actualId === emp.id
        const ent = lineasEntrega(emp)
        const dev = lineasDevol(emp)
        const totalE = sumLineas(ent)
        const totalD = sumLineas(dev)
        const sL = fmtDate(emp.fecha_inicio)
        const eL = fmtDate(emp.fecha_fin)
        const periodo = sL && eL ? `${sL} → ${eL}` : sL ? `${sL} → vigente` : 'Sin periodo'

        // Tarifas "s/IVA": los importes guardados ya son el coste real (sin IVA / no sujeto),
        // así que la cifra derivada "sin IVA = total/1,21" sería un doble descuento engañoso.
        const esTarifaSinIva = /s\/\s*iva/i.test(emp.empresa || '')
        const seccion = (titulo, filas, total, color) => (
            <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>{titulo}</p>
                {filas.map(([l, v]) => (
                    <div key={l} className="flex items-center justify-between py-0.5">
                        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{l}</span>
                        <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{fmtEur(v)}</span>
                    </div>
                ))}
                <div className="mt-1 pt-1 flex items-center justify-between" style={{ borderTop: '1px solid var(--border-primary)' }}>
                    <span className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>Total</span>
                    <div className="text-right">
                        <span className="text-sm font-bold" style={{ color }}>{fmtEur(total)}</span>
                        {esTarifaSinIva
                            ? <span className="text-[9px] ml-1.5" style={{ color: 'var(--text-muted)' }}>ya sin IVA</span>
                            : <span className="text-[9px] ml-1.5" style={{ color: 'var(--text-muted)' }}>sin IVA {fmtEur(total / 1.21)}</span>}
                    </div>
                </div>
            </div>
        )

        return (
            <div key={emp.id}
                className={`card p-0 overflow-hidden ${isActual ? 'ring-2 ring-emerald-500/60' : ''}`}
                style={{ opacity: (!emp.activo && !emp.fecha_inicio) ? 0.6 : 1 }}>
                {/* Header */}
                <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--border-primary)' }}>
                    <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <h3 className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>{emp.empresa}</h3>
                                {emp.transportista ? (
                                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }}>{emp.transportista}</span>
                                ) : null}
                                {isActual ? (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(16,185,129,0.2)', color: '#10b981' }}>ACTUAL</span>
                                ) : null}
                            </div>
                            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{periodo}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                            <button type="button" onClick={() => handleEditar(emp)}
                                className="text-xs font-medium px-2.5 py-1 rounded-md"
                                style={{ color: 'var(--color-primary-500)', backgroundColor: 'rgba(59,130,246,0.1)' }}>Editar</button>
                            {!isActual ? (
                                <button type="button" onClick={() => handleEliminar(emp)}
                                    className="text-xs font-medium px-2 py-1 rounded-md"
                                    style={{ color: 'var(--color-danger)', backgroundColor: 'rgba(239,68,68,0.1)' }}>✕</button>
                            ) : null}
                        </div>
                    </div>
                </div>
                {/* Body apilado */}
                <div className="px-4 py-3 space-y-3">
                    {seccion('Coste por entrega', ent, totalE, '#10b981')}
                    {seccion('Coste por devolución', dev, totalD, '#ef4444')}
                </div>
            </div>
        )
    }

    return (
        <div>
            {/* Header */}
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Fulfillment</h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>Gestión de costes por proveedor y periodo</p>
                </div>
                <button type="button" onClick={handleNueva} className="btn-primary">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Nuevo proveedor
                </button>
            </div>

            {/* Cards */}
            {loading ? (
                <div className="flex items-center justify-center py-12">
                    <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                        <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                        <span>Cargando...</span>
                    </div>
                </div>
            ) : empresas.length === 0 ? (
                <div className="card p-12 text-center">
                    <p style={{ color: 'var(--text-muted)' }}>No hay proveedores registrados</p>
                </div>
            ) : (
                <>
                    {/* ===== COMPARADOR DE TARIFAS (plegable, cerrado por defecto) ===== */}
                    <div className="card overflow-hidden mb-6">
                        <button onClick={() => setShowComparador(!showComparador)}
                            className="w-full px-4 py-3 flex items-center justify-between transition-colors hover:bg-[var(--bg-hover)]">
                            <h2 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                ⚖️ Comparador de tarifas
                                <span className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>· compara dos tarifas línea a línea</span>
                            </h2>
                            <svg className={`w-4 h-4 transition-transform ${showComparador ? 'rotate-180' : ''}`}
                                style={{ color: 'var(--text-muted)' }}
                                fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                            </svg>
                        </button>
                        {showComparador && (() => {
                            const selectTarifa = (value, onChange) => (
                                <select className="form-select" value={value} onChange={e => onChange(e.target.value)}>
                                    <option value="">— Selecciona —</option>
                                    {grupos.map(g => (
                                        <optgroup key={g.nombre} label={g.nombre}>
                                            {g.items.map(e => (
                                                <option key={e.id} value={e.id}>{e.empresa}{e.transportista ? ` · ${e.transportista}` : ''}</option>
                                            ))}
                                        </optgroup>
                                    ))}
                                </select>
                            )
                            return (
                                <div className="px-4 py-4" style={{ borderTop: '1px solid var(--border-primary)' }}>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                                        <div>
                                            <label className="form-label">Tarifa A</label>
                                            {selectTarifa(compareA, setCompareA)}
                                        </div>
                                        <div>
                                            <label className="form-label">Tarifa B</label>
                                            {selectTarifa(compareB, setCompareB)}
                                        </div>
                                    </div>

                                    {planA && planB ? (() => {
                                        const entA = lineasEntrega(planA), entB = lineasEntrega(planB)
                                        const devA = lineasDevol(planA), devB = lineasDevol(planB)
                                        const totEA = sumLineas(entA), totEB = sumLineas(entB)
                                        const totDA = sumLineas(devA), totDB = sumLineas(devB)
                                        const fila = (label, va, vb, bold = false) => {
                                            const d = vb - va
                                            const dColor = Math.abs(d) < 0.005 ? 'var(--text-muted)' : d < 0 ? '#10b981' : '#ef4444'
                                            return (
                                                <div key={label} className="grid grid-cols-4 gap-2 items-center"
                                                    style={{ padding: bold ? '8px 12px' : '4px 12px', borderTop: bold ? '1px solid var(--border-primary)' : 'none', backgroundColor: bold ? 'var(--bg-hover)' : 'transparent' }}>
                                                    <span className="text-xs" style={{ color: bold ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: bold ? 700 : 400 }}>{label}</span>
                                                    <span className="text-xs text-right" style={{ color: 'var(--text-primary)', fontWeight: bold ? 700 : 600 }}>{fmtEur(va)}</span>
                                                    <span className="text-xs text-right" style={{ color: 'var(--text-primary)', fontWeight: bold ? 700 : 600 }}>{fmtEur(vb)}</span>
                                                    <span className="text-xs text-right font-semibold" style={{ color: dColor }}>{Math.abs(d) < 0.005 ? '=' : `${d > 0 ? '+' : ''}${d.toFixed(2)} €`}</span>
                                                </div>
                                            )
                                        }
                                        const chip = (titulo, va, vb) => {
                                            const d = vb - va
                                            if (Math.abs(d) < 0.005) return (
                                                <span className="text-xs px-2.5 py-1 rounded-full" style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-muted)' }}>{titulo}: iguales</span>
                                            )
                                            const barata = d > 0 ? planA : planB
                                            return (
                                                <span className="text-xs px-2.5 py-1 rounded-full" style={{ backgroundColor: 'rgba(16,185,129,0.12)', color: '#10b981' }}>
                                                    {titulo}: <b>{barata.empresa}</b> ahorra {Math.abs(d).toFixed(2)} €
                                                </span>
                                            )
                                        }
                                        return (
                                            <>
                                                <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border-primary)' }}>
                                                    <div className="grid grid-cols-4 gap-2 px-3 py-2" style={{ backgroundColor: 'var(--bg-hover)' }}>
                                                        <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Concepto</span>
                                                        <span className="text-[10px] font-semibold uppercase tracking-wider text-right" style={{ color: 'var(--text-muted)' }}>A</span>
                                                        <span className="text-[10px] font-semibold uppercase tracking-wider text-right" style={{ color: 'var(--text-muted)' }}>B</span>
                                                        <span className="text-[10px] font-semibold uppercase tracking-wider text-right" style={{ color: 'var(--text-muted)' }}>Dif. (B−A)</span>
                                                    </div>
                                                    {entA.map(([l, va], i) => fila(l, va, entB[i][1]))}
                                                    {fila('Total entrega', totEA, totEB, true)}
                                                    <div className="h-2"></div>
                                                    {devA.map(([l, va], i) => fila(l, va, devB[i][1]))}
                                                    {fila('Total devolución', totDA, totDB, true)}
                                                </div>
                                                <div className="flex flex-wrap gap-2 mt-3">
                                                    {chip('Entrega', totEA, totEB)}
                                                    {chip('Devolución', totDA, totDB)}
                                                </div>

                                                {/* ===== SIMULADOR: ¿compensa la tasa de entrega? ===== */}
                                                {(() => {
                                                    const N = Math.max(0, Number(simPedidos) || 0)
                                                    const P = Number(simAov) || 0
                                                    const C = Number(simCoste) || 0
                                                    const calc = (totE, totD, tasaPct) => {
                                                        const r = Math.min(100, Math.max(0, Number(tasaPct) || 0)) / 100
                                                        const entregados = N * r
                                                        const devueltos = N * (1 - r)
                                                        const ingresos = entregados * P
                                                        const cLog = entregados * totE + devueltos * totD
                                                        const cProd = entregados * C
                                                        const beneficio = ingresos - cLog - cProd
                                                        return { entregados, devueltos, ingresos, cLog, cProd, beneficio, porEnviado: N > 0 ? beneficio / N : 0 }
                                                    }
                                                    const rA = calc(totEA, totDA, simTasaA)
                                                    const rB = calc(totEB, totDB, simTasaB)
                                                    const diff = rB.beneficio - rA.beneficio // B − A
                                                    const ganador = Math.abs(diff) < 0.5 ? null : (diff > 0 ? planB : planA)

                                                    const nEur = (v) => `${Math.round(v).toLocaleString('es-ES')} €`
                                                    const nInt = (v) => Math.round(v).toLocaleString('es-ES')
                                                    const numInput = (val, setVal, { suffix, step, max } = {}) => (
                                                        <span className="inline-flex items-center gap-1">
                                                            <input type="number" inputMode="decimal" step={step || 1} min={0} max={max}
                                                                value={val}
                                                                onChange={e => setVal(e.target.value === '' ? '' : Number(e.target.value))}
                                                                className="form-input text-right"
                                                                style={{ width: 72, padding: '4px 8px', fontSize: 12 }} />
                                                            {suffix ? <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{suffix}</span> : null}
                                                        </span>
                                                    )
                                                    const simFila = (label, va, vb, { bold, hint } = {}) => (
                                                        <div key={label} className="grid grid-cols-3 gap-2 items-center"
                                                            style={{ padding: bold ? '8px 12px' : '4px 12px', borderTop: bold ? '1px solid var(--border-primary)' : 'none', backgroundColor: bold ? 'var(--bg-hover)' : 'transparent' }}>
                                                            <span className="text-xs" style={{ color: bold ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: bold ? 700 : 400 }}>
                                                                {label}{hint ? <span className="text-[10px] ml-1" style={{ color: 'var(--text-muted)' }}>{hint}</span> : null}
                                                            </span>
                                                            <span className="text-xs text-right" style={{ color: 'var(--text-primary)', fontWeight: bold ? 700 : 600 }}>{va}</span>
                                                            <span className="text-xs text-right" style={{ color: 'var(--text-primary)', fontWeight: bold ? 700 : 600 }}>{vb}</span>
                                                        </div>
                                                    )
                                                    return (
                                                        <div className="mt-4 pt-4" style={{ borderTop: '1px dashed var(--border-primary)' }}>
                                                            <h3 className="text-xs font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>🎯 ¿Compensa la tasa de entrega?</h3>
                                                            <p className="text-[11px] mb-3" style={{ color: 'var(--text-muted)' }}>
                                                                Beneficio neto sobre los mismos pedidos (cobras solo lo entregado; las devoluciones solo restan logística). El coste de publicidad es igual para ambas, así que no cambia quién gana.
                                                            </p>
                                                            {/* Parámetros globales */}
                                                            <div className="flex flex-wrap gap-x-5 gap-y-2 mb-3 items-center">
                                                                <label className="text-xs flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>Nº pedidos {numInput(simPedidos, setSimPedidos)}</label>
                                                                <label className="text-xs flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>Precio medio cobrado {numInput(simAov, setSimAov, { suffix: '€', step: 0.5 })}</label>
                                                                <label className="text-xs flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>Coste producto/pedido {numInput(simCoste, setSimCoste, { suffix: '€', step: 0.5 })}</label>
                                                            </div>
                                                            <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border-primary)' }}>
                                                                <div className="grid grid-cols-3 gap-2 px-3 py-2" style={{ backgroundColor: 'var(--bg-hover)' }}>
                                                                    <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Concepto</span>
                                                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-right truncate" style={{ color: 'var(--text-muted)' }}>{planA.empresa}</span>
                                                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-right truncate" style={{ color: 'var(--text-muted)' }}>{planB.empresa}</span>
                                                                </div>
                                                                <div className="grid grid-cols-3 gap-2 items-center" style={{ padding: '4px 12px' }}>
                                                                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Tasa de entrega</span>
                                                                    <span className="text-right">{numInput(simTasaA, setSimTasaA, { suffix: '%', max: 100 })}</span>
                                                                    <span className="text-right">{numInput(simTasaB, setSimTasaB, { suffix: '%', max: 100 })}</span>
                                                                </div>
                                                                {simFila('Entregados', nInt(rA.entregados), nInt(rB.entregados))}
                                                                {simFila('Devueltos', nInt(rA.devueltos), nInt(rB.devueltos))}
                                                                {simFila('Ingresos cobrados', nEur(rA.ingresos), nEur(rB.ingresos))}
                                                                {simFila('− Coste logístico', nEur(rA.cLog), nEur(rB.cLog), { hint: '(entregas + devoluciones)' })}
                                                                {simFila('− Coste producto', nEur(rA.cProd), nEur(rB.cProd))}
                                                                {simFila('Beneficio neto', nEur(rA.beneficio), nEur(rB.beneficio), { bold: true })}
                                                                {simFila('Por pedido enviado', `${rA.porEnviado.toFixed(2)} €`, `${rB.porEnviado.toFixed(2)} €`)}
                                                            </div>
                                                            <div className="mt-3">
                                                                {ganador ? (
                                                                    <span className="text-xs px-3 py-1.5 rounded-full font-medium" style={{ backgroundColor: 'rgba(16,185,129,0.12)', color: '#10b981' }}>
                                                                        ✅ Compensa <b>{ganador.empresa}</b>: +{nEur(Math.abs(diff))} de beneficio en {nInt(N)} pedidos ({(Math.abs(diff) / (N || 1)).toFixed(2)} €/pedido)
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-xs px-3 py-1.5 rounded-full" style={{ backgroundColor: 'var(--bg-hover)', color: 'var(--text-muted)' }}>Prácticamente iguales con estos parámetros</span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    )
                                                })()}
                                            </>
                                        )
                                    })() : (
                                        <p className="text-xs text-center py-4" style={{ color: 'var(--text-muted)' }}>
                                            Elige dos tarifas arriba para ver la comparación.
                                        </p>
                                    )}
                                </div>
                            )
                        })()}
                    </div>

                    {/* ===== TARIFAS AGRUPADAS POR PROVEEDOR ===== */}
                    {grupos.map(grupo => (
                        <div key={grupo.nombre} className="mb-6">
                            <div className="flex items-center gap-2 mb-2">
                                <h2 className="text-sm font-bold uppercase tracking-wider" style={{ color: 'var(--text-primary)' }}>{grupo.nombre}</h2>
                                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>· {grupo.items.length} tarifa{grupo.items.length !== 1 ? 's' : ''}</span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 items-start">
                                {grupo.items.map(emp => renderCard(emp))}
                            </div>
                        </div>
                    ))}
                </>
            )}

            {/* Slide Panel */}
            <SlidePanel isOpen={panelOpen} onClose={() => setPanelOpen(false)}
                title={editing ? `Editar ${editing.empresa}` : 'Nuevo proveedor'}>
                <form onSubmit={handleGuardar} className="space-y-4">
                    {renderInput('Nombre', 'empresa', 'text')}
                    {renderInput('Transportista / Empresa de envío', 'transportista', 'text')}

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="form-label">Fecha inicio</label>
                            <input type="date" className="form-input" value={form.fecha_inicio}
                                onChange={e => setForm(prev => ({ ...prev, fecha_inicio: e.target.value }))} />
                        </div>
                        <div>
                            <label className="form-label">Fecha fin <span className="text-xs" style={{ color: 'var(--text-muted)' }}>(vacío = vigente)</span></label>
                            <input type="date" className="form-input" value={form.fecha_fin}
                                onChange={e => setForm(prev => ({ ...prev, fecha_fin: e.target.value }))} />
                        </div>
                    </div>

                    <div className="flex items-center gap-2 py-1">
                        <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Precios</label>
                        <button type="button" className="text-xs font-bold px-2 py-0.5 rounded"
                            style={{ backgroundColor: conIva ? 'var(--color-primary-500)' : 'var(--bg-hover)', color: conIva ? 'white' : 'var(--text-secondary)' }}
                            onClick={() => setConIva(true)}>con IVA</button>
                        <button type="button" className="text-xs font-bold px-2 py-0.5 rounded"
                            style={{ backgroundColor: !conIva ? 'var(--color-primary-500)' : 'var(--bg-hover)', color: !conIva ? 'white' : 'var(--text-secondary)' }}
                            onClick={() => setConIva(false)}>sin IVA</button>
                    </div>

                    <div>
                        <p className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>
                            🔵 Costes de envío {conIva ? '(con IVA)' : '(sin IVA)'}
                        </p>
                        <div className="space-y-3">
                            {renderInput(`Envío ${conIva ? '(IVA inc.)' : '(+ IVA)'}`, 'coste_envio_iva')}
                            {renderInput(`Tarifa COD ${conIva ? '(IVA inc.)' : '(+ IVA)'}`, 'tarifa_cod_iva')}
                            {renderInput(`Envío devolución ${conIva ? '(IVA inc.)' : '(+ IVA)'}`, 'coste_envio_devolucion_iva')}
                        </div>
                    </div>

                    <div>
                        <p className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>
                            🟢 Costes de packing {conIva ? '(con IVA)' : '(sin IVA)'}
                        </p>
                        <div className="space-y-3">
                            {renderInput(`Packing (1ª unidad) ${conIva ? '(IVA inc.)' : '(+ IVA)'}`, 'coste_packing_iva')}
                            {renderInput(`Unidad adicional ${conIva ? '(IVA inc.)' : '(+ IVA)'}`, 'coste_unidad_adicional_iva')}
                            {renderInput(`Ud. adicional devolución ${conIva ? '(IVA inc.)' : '(+ IVA)'}`, 'coste_unidad_adicional_devolucion_iva')}
                            {renderInput(`Packing devolución ${conIva ? '(IVA inc.)' : '(+ IVA)'}`, 'coste_packing_devolucion_iva')}
                        </div>
                    </div>

                    <div className="flex gap-3 pt-2">
                        <button type="submit" disabled={saving} className="btn-primary flex-1">
                            {saving ? 'Guardando...' : 'Guardar'}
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
