'use client'

// Motor Predictivo v2 — Rediseño UX: Semáforo → KPIs → Timeline → Acción
// Panel de decisión limpio. Detalles en paneles colapsables.
import { useState, useEffect, useMemo, useCallback } from 'react'
import { createClient } from '@/lib/supabase'
import TimelineStock from './TimelineStock'

// ==================== HELPERS ====================
const WEIGHTS = [4, 3, 2.5, 2, 1.5, 1, 1]
const WEIGHT_SUM = 15
const SLUG_COLORS = { arrugas: '#ec4899', ojeras: '#f59e0b', melasma: '#a78bfa', maquillaje: '#f472b6' }
const FALLBACK = ['#8b5cf6', '#10b981', '#3b82f6', '#ef4444', '#06b6d4']

const fmt = (v) => v == null ? '—' : `${Number(v).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}€`
const fmtN = (v) => v == null ? '—' : Number(v).toLocaleString('es-ES', { maximumFractionDigits: 1 })
const fmtP = (v) => v == null ? '—' : `${Number(v).toFixed(1)}%`

function weightedAvg(values) {
    if (!values?.length) return 0
    let s = 0, w = 0
    for (let i = 0; i < Math.min(values.length, 7); i++) {
        s += (values[i] || 0) * WEIGHTS[i]; w += WEIGHTS[i]
    }
    return w > 0 ? s / w : 0
}

function getColor(prod) {
    if (!prod) return FALLBACK[0]
    if (prod.color) return prod.color
    const s = prod.slug || prod.nombre?.toLowerCase() || ''
    if (s.includes('arruga')) return SLUG_COLORS.arrugas
    if (s.includes('ojer')) return SLUG_COLORS.ojeras
    return FALLBACK[0]
}

function formatFecha(f) {
    if (!f) return '—'
    const d = new Date(f)
    return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

function hexToRgba(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16)
    const g = parseInt(hex.slice(3, 5), 16)
    const b = parseInt(hex.slice(5, 7), 16)
    return `rgba(${r},${g},${b},${alpha})`
}

function formatEjeX(f) {
    if (!f) return ''
    const d = new Date(f)
    return `${d.getDate()}/${d.getMonth() + 1}`
}

// ==================== COMPONENT ====================
export default function MotorPredictivoPage() {
    const supabase = createClient()

    const [productos, setProductos] = useState([])
    const [stockActual, setStockActual] = useState([])
    const [ventas60d, setVentas60d] = useState([])
    const [gastoAds30d, setGastoAds30d] = useState([])
    const [entregas60d, setEntregas60d] = useState([])
    const [pedidosTransito, setPedidosTransito] = useState([])
    const [pedidosRecibidos, setPedidosRecibidos] = useState([])
    const [proveedores, setProveedores] = useState([])
    const [prodProveedores, setProdProveedores] = useState([])
    const [costes, setCostes] = useState([])
    const [gastosFijos, setGastosFijos] = useState([])
    const [loading, setLoading] = useState(true)
    const [overrides, setOverrides] = useState({})
    const [saldoDisponible, setSaldoDisponible] = useState(0)
    const [editingSaldo, setEditingSaldo] = useState(false)
    const [saldoInput, setSaldoInput] = useState('')

    // Hydrate from localStorage after mount (avoids SSR mismatch)
    useEffect(() => {
        try {
            const savedOvr = localStorage.getItem('motorPredictivo_overrides')
            if (savedOvr) setOverrides(JSON.parse(savedOvr))
            const savedSaldo = localStorage.getItem('motorPredictivo_saldo')
            if (savedSaldo) setSaldoDisponible(Number(savedSaldo))
        } catch (e) { /* ignore */ }
    }, [])


    const [cpaPeriod, setCpaPeriod] = useState(7) // 7, 14, or 30 days
    const [coberturaDias, setCoberturaDias] = useState(30) // 30, 45, or 60 days coverage target
    const [selectedProduct, setSelectedProduct] = useState(null)
    const [panelTransito, setPanelTransito] = useState(false)
    const [panelEscalado, setPanelEscalado] = useState(false)
    const [panelSimulacion, setPanelSimulacion] = useState(false)

    // ==================== LOAD DATA ====================
    useEffect(() => {
        const cargar = async () => {
            setLoading(true)
            const hoy = new Date()
            const hace60 = new Date(hoy); hace60.setDate(hace60.getDate() - 60)
            const hace30 = new Date(hoy); hace30.setDate(hace30.getDate() - 30)
            const f60 = hace60.toISOString().split('T')[0]
            const f30 = hace30.toISOString().split('T')[0]

            const [prodR, stockR, ventasR, gastoR, entregasR, transitoR, recibidosR, provR, ppR, costR, gastosR] = await Promise.all([
                supabase.from('productos').select('*').eq('activo', true).order('nombre'),
                supabase.from('stock_actual').select('*, productos(nombre, color, slug, pvp_2x1, pvp_4x2, fase, presupuesto_ads_diario, presupuesto_ads_objetivo)'),
                supabase.from('ventas_diarias').select('*').gte('fecha', f60).order('fecha'),
                supabase.from('gasto_ads_diario').select('*').gte('fecha', f30).order('fecha'),
                supabase.from('entregas_diarias').select('*').gte('fecha', f60).order('fecha'),
                supabase.from('pedidos_proveedor').select('producto_id, unidades, estado, fecha_estimada_llegada, proveedor_id').eq('estado', 'en_transito'),
                supabase.from('pedidos_proveedor').select('producto_id, unidades, estado, fecha_real_llegada').eq('estado', 'recibido'),
                supabase.from('proveedores').select('*'),
                supabase.from('productos_proveedores').select('*'),
                supabase.from('costes_fulfillment').select('*').eq('activo', true).limit(1),
                supabase.from('gastos_fijos').select('*').eq('activo', true),
            ])

            setProductos(prodR.data || [])
            setStockActual(stockR.data || [])
            setVentas60d(ventasR.data || [])
            setGastoAds30d(gastoR.data || [])
            setEntregas60d(entregasR.data || [])
            setPedidosTransito(transitoR.data || [])
            setPedidosRecibidos(recibidosR.data || [])
            setProveedores(provR.data || [])
            setProdProveedores(ppR.data || [])
            setCostes(costR.data || [])
            setGastosFijos(gastosR.data || [])
            setLoading(false)
        }
        cargar()
    }, [])

    // ==================== OVERRIDES (stock + gasto independent toggles) ====================
    const updateOverride = (pid, field, val) => {
        const newOvr = { ...overrides }
        if (!newOvr[pid]) newOvr[pid] = {}
        newOvr[pid][field] = val
        setOverrides(newOvr)
        localStorage.setItem('motorPredictivo_overrides', JSON.stringify(newOvr))
    }
    const toggleField = (pid, field) => {
        const newOvr = { ...overrides }
        if (!newOvr[pid]) newOvr[pid] = {}
        newOvr[pid][field] = !newOvr[pid][field]
        // Clean up
        if (!newOvr[pid][field]) {
            delete newOvr[pid][field]
            delete newOvr[pid][field.replace('On', 'Val')]
        }
        if (Object.keys(newOvr[pid]).length === 0) delete newOvr[pid]
        setOverrides(newOvr)
        localStorage.setItem('motorPredictivo_overrides', JSON.stringify(newOvr))
    }

    // ==================== SAVE SALDO ====================
    const guardarSaldo = () => {
        const val = parseFloat(saldoInput)
        if (isNaN(val)) return
        setSaldoDisponible(val)
        localStorage.setItem('motorPredictivo_saldo', String(val))
        setEditingSaldo(false)
    }

    // ==================== PER-PRODUCT ANALYSIS ====================
    const analysis = useMemo(() => {
        const hoy = new Date()
        const hoyStr = hoy.toISOString().split('T')[0]
        const hace7 = new Date(hoy); hace7.setDate(hace7.getDate() - 7)
        const f7 = hace7.toISOString().split('T')[0]
        const hace14 = new Date(hoy); hace14.setDate(hace14.getDate() - 14)
        const f14 = hace14.toISOString().split('T')[0]
        const hace3 = new Date(hoy); hace3.setDate(hace3.getDate() - 3)
        const f3 = hace3.toISOString().split('T')[0]
        const hace30 = new Date(hoy); hace30.setDate(hace30.getDate() - 30)
        const f30 = hace30.toISOString().split('T')[0]
        const coste = costes[0] || {}

        return stockActual.map(s => {
            const pid = s.producto_id
            const prod = s.productos || {}
            const color = getColor(prod)
            const stockBase = s.unidades_disponibles || 0

            // --- Real-time stock: Beeping baseline - ventas desde última actualización ---
            // Beeping actualiza stock_available 3x/día (9h, 16h, 22h)
            // Solo restamos ventas posteriores. Devoluciones y recepciones ya están en stock_available de Beeping.
            const updatedAt = s.updated_at ? s.updated_at.split('T')[0] : '2020-01-01'
            const ventasDesde = ventas60d.filter(v => v.producto_id === pid && v.fecha >= updatedAt)
            const udsVendidasDesde = ventasDesde.reduce((sum, v) => sum + (v.unidades_vendidas || 0), 0)
            const stockReal = Math.max(0, stockBase - udsVendidasDesde)

            // --- Override mode ---
            const ovr = overrides[pid] || {}
            const stockCustomOn = !!ovr.stockOn
            const gastoCustomOn = !!ovr.gastoOn
            const stockUsado = stockCustomOn && ovr.stockVal != null ? ovr.stockVal : stockReal

            // --- Ads: gasto/día (7d — reflects current spend level) ---
            const gastoProd7d = gastoAds30d.filter(g => g.producto_id === pid && g.fecha >= f7)
            const gastoTotal7d = gastoProd7d.reduce((s, g) => s + (parseFloat(g.gasto) || 0), 0)
            const diasConGasto7d = new Set(gastoProd7d.map(g => g.fecha)).size
            const gastoMedioDiaReal = diasConGasto7d > 0 ? gastoTotal7d / diasConGasto7d : 0
            const gastoMedioDia = gastoCustomOn && ovr.gastoVal != null ? ovr.gastoVal : gastoMedioDiaReal

            // --- Is product active in Meta? (gasto in last 3 days) ---
            const gastoReciente = gastoAds30d.filter(g => g.producto_id === pid && g.fecha >= f3)
            const metaActivo = gastoReciente.length > 0 && gastoReciente.reduce((s, g) => s + (parseFloat(g.gasto) || 0), 0) > 0

            // --- Velocity (30d weighted, but organic-only if Meta is paused) ---
            const ventasProd = ventas60d.filter(v => v.producto_id === pid)
            const gastoProdAll = gastoAds30d.filter(g => g.producto_id === pid && (parseFloat(g.gasto) || 0) > 0)
            const diasConGastoSet = new Set(gastoProdAll.map(g => g.fecha))
            // Last day with ad spend
            const ultimoDiaGasto = gastoProdAll.length > 0 ? gastoProdAll.map(g => g.fecha).sort().reverse()[0] : null

            // --- CPA, ROAS, velocity — ALL from the same selected period ---
            const fCpa = cpaPeriod === 3 ? f3 : cpaPeriod === 7 ? f7 : cpaPeriod === 14 ? f14 : f30
            const gastoTotalPeriod = gastoAds30d.filter(g => g.producto_id === pid && g.fecha >= fCpa).reduce((s, g) => s + (parseFloat(g.gasto) || 0), 0)
            const ventasProdPeriod = ventas60d.filter(v => v.producto_id === pid && v.fecha >= fCpa)
            const pedidosPeriod = ventasProdPeriod.reduce((s, v) => s + (v.pedidos_totales || 0), 0)
            const ingresosPeriod = ventasProdPeriod.reduce((s, v) => s + (parseFloat(v.ingresos_brutos) || 0), 0)
            const udsVendidasPeriod = ventasProdPeriod.reduce((s, v) => s + (v.unidades_vendidas || 0), 0)
            // Use days with actual data as divisor (prevents diluting velocity for new products)
            const diasConDatos = new Set(ventasProdPeriod.map(v => v.fecha)).size
            const diasPeriod = Math.max(1, Math.min(cpaPeriod, diasConDatos || cpaPeriod))

            const cpa = pedidosPeriod > 0 ? gastoTotalPeriod / pedidosPeriod : 0
            // ROAS uses COD model: only delivered orders generate revenue
            // tasaEntrega is calculated below, so we compute roas after tasa (moved below)
            const pedidos30d = pedidosPeriod
            const ingresos30d = ingresosPeriod
            const ratioUdPedidoReal = pedidosPeriod > 0 ? udsVendidasPeriod / pedidosPeriod : 2.5

            // Velocity from SAME period (daily avg) — consistent with CPA
            const gastoMedioDiaRealPeriod = gastoTotalPeriod / diasPeriod
            const velPedidosBase = pedidosPeriod / diasPeriod
            const velPonderadaBase = udsVendidasPeriod / diasPeriod

            // --- Scale velocity proportionally when custom budget is set ---
            // factor = customBudget / realBudget (from same period)
            // Guarantees: lower budget → lower velocity, AND CPA × pedidos/día ≈ budget
            let velPonderada, velPedidos
            if (gastoCustomOn && ovr.gastoVal != null && gastoMedioDiaRealPeriod > 0) {
                const factor = gastoMedioDia / gastoMedioDiaRealPeriod
                velPonderada = velPonderadaBase * factor
                velPedidos = velPedidosBase * factor
            } else {
                velPonderada = velPonderadaBase
                velPedidos = velPedidosBase
            }

            // --- Delivery rate: CPA period with 7-day lag (orders need ~7d to deliver) ---
            // Window: [cpaPeriod + 7 days ago, 7 days ago) — responsive to period selector
            const fTasaEnd = f7 // exclude last 7 days (delivery lag)
            const fTasaStart = (() => {
                const d = new Date(hoy); d.setDate(d.getDate() - (cpaPeriod + 7))
                return d.toISOString().split('T')[0]
            })()
            const entProd = entregas60d.filter(e => e.producto_id === pid && e.fecha >= fTasaStart && e.fecha < fTasaEnd)
            const totEnv = entProd.reduce((s, e) => s + (e.enviados || 0), 0)
            const totEnt = entProd.reduce((s, e) => s + (e.entregados || 0), 0)
            const tasaEntregaReal = totEnv > 0 ? (totEnt / totEnv) * 100 : 0
            const tasaEntrega = gastoCustomOn && ovr.tasaVal != null ? ovr.tasaVal : tasaEntregaReal

            // --- ROAS (COD model): only revenue from delivered orders ---
            const roas = gastoTotalPeriod > 0 ? (ingresosPeriod * (tasaEntrega / 100)) / gastoTotalPeriod : 0

            // --- Days of stock (NET depletion: shipped minus returns) ---
            // Stock depletes at velPonderada (units shipped/day)
            // But returns come back to warehouse: ~(1-tasa)% of shipped units
            // Net stock burn = velPonderada × tasa (higher tasa = fewer returns = faster depletion)
            const tasaFactor = tasaEntrega > 0 ? tasaEntrega / 100 : 1
            const velNeta = velPonderada * tasaFactor
            const diasStock = velNeta > 0 ? stockUsado / velNeta : null
            const fechaRotura = diasStock != null ? (() => { const d = new Date(); d.setDate(d.getDate() + Math.floor(diasStock)); return d.toISOString().split('T')[0] })() : null

            // --- Transit (individual orders enriched with provider names) ---
            const transit = pedidosTransito.filter(p => p.producto_id === pid)
            const transitOrders = transit.map(t => {
                const pv = proveedores.find(p => p.id === t.proveedor_id)
                const llegada = t.fecha_estimada_llegada ? new Date(t.fecha_estimada_llegada) : null
                const hoyDate = new Date(); hoyDate.setHours(0,0,0,0)
                const diasHasta = llegada ? Math.max(0, Math.ceil((llegada - hoyDate) / 86400000)) : null
                return {
                    unidades: t.unidades || 0,
                    fechaLlegada: t.fecha_estimada_llegada,
                    diasHasta,
                    proveedor: pv?.nombre || '?',
                    pais: pv?.pais || '',
                }
            }).filter(t => t.fechaLlegada).sort((a, b) => a.diasHasta - b.diasHasta)
            const udsTransito = transit.reduce((sum, p) => sum + (p.unidades || 0), 0)
            const fechaLlegada = transit.length > 0 ? transit.map(p => p.fecha_estimada_llegada).filter(Boolean).sort()[0] : null
            const hayGap = fechaRotura && fechaLlegada ? fechaRotura < fechaLlegada : (fechaRotura && !fechaLlegada && diasStock != null && diasStock < 30)

            // --- Provider info: multi-supplier selection ---
            const pp = prodProveedores.filter(x => x.producto_id === pid)
            // Enrich with provider data, sort by cost (cheapest first)
            const suppliersAll = pp.map(rel => {
                const pv = proveedores.find(p => p.id === rel.proveedor_id)
                return {
                    ...rel,
                    nombre: pv?.nombre || '—',
                    pais: pv?.pais || '',
                    leadTime: pv?.tiempo_envio_dias || pv?.tiempo_entrega_dias || 25,
                    costeUd: parseFloat(rel.coste_unitario) || 0,
                }
            }).sort((a, b) => {
                // Score = cost × leadTime — lower is better (balances price vs speed)
                const scoreA = a.costeUd * a.leadTime
                const scoreB = b.costeUd * b.leadTime
                return scoreA - scoreB
            })

            // 🏆 Principal = best score (cost × leadTime, lower = better for scaling)
            const supplierPrincipal = suppliersAll[0] || null
            // ⚡ Rápido = fastest delivery (for emergencies), must be different from principal
            const supplierEmergencia = suppliersAll.find(s => s !== supplierPrincipal && s.leadTime < supplierPrincipal?.leadTime) || null

            const prov = supplierPrincipal ? proveedores.find(p => p.id === supplierPrincipal.proveedor_id) : null
            const leadTime = supplierPrincipal?.leadTime || 25
            const costeUd = supplierPrincipal?.costeUd || 0

            // --- PVP: use actual revenue per order from real data ---
            const pvpTeorico = ((prod.pvp_2x1 || 29.99) + (prod.pvp_4x2 || 44.99)) / 2
            const pvpMedio = pedidosPeriod > 0 ? ingresosPeriod / pedidosPeriod : pvpTeorico

            // --- Fulfillment cost (desglosado, alineado con facturación) ---
            const packingBase = parseFloat(coste.coste_packing_iva) || 0
            const udAdicional = parseFloat(coste.coste_unidad_adicional_iva) || 0
            const envioRate = parseFloat(coste.coste_envio_iva) || 0
            const codRate = parseFloat(coste.tarifa_cod_iva) || 0
            const devolRate = parseFloat(coste.coste_total_devolucion) || (parseFloat(coste.coste_envio_devolucion_iva) || 0) + (parseFloat(coste.coste_packing_devolucion_iva) || 0)
            // Physical units per order (same logic as facturación)
            const physicalUnitsPerOrder = pvpMedio >= 37 ? 4 : 2
            const packingPerOrder = packingBase + Math.max(0, physicalUnitsPerOrder - 1) * udAdicional
            // Legacy blended cost (kept for backward compat in projections)
            const costeFulOk = parseFloat(coste.coste_total_entrega_ok) || 7.50
            const costeFulDev = parseFloat(coste.coste_total_devolucion) || 4.24
            const costeFulPond = (costeFulOk * (tasaEntrega / 100)) + (costeFulDev * (1 - tasaEntrega / 100))

            // --- SCALING CAPACITY with safety margin ---
            const MARGEN_SEGURIDAD = 10
            const diasHastaLlegada = fechaLlegada
                ? Math.max(1, Math.ceil((new Date(fechaLlegada) - new Date()) / 86400000))
                : null
            const horizonte = diasHastaLlegada
                ? diasHastaLlegada + MARGEN_SEGURIDAD
                : leadTime + MARGEN_SEGURIDAD
            const maxVelUd = stockUsado / horizonte
            // Max budget uses CPA-based ratio (more accurate)
            const costePorUdCPA = cpa > 0 && ratioUdPedidoReal > 0 ? cpa / ratioUdPedidoReal : 0
            const maxBudget = costePorUdCPA > 0 ? maxVelUd * costePorUdCPA : 0
            const margenEscalado = gastoMedioDia > 0 ? ((maxBudget / gastoMedioDia) - 1) * 100 : 0
            const margenDias = diasStock != null && diasHastaLlegada != null
                ? diasStock - diasHastaLlegada
                : diasStock != null ? diasStock : null
            let recomendacion = '→ Mantener'
            let recColor = '#f59e0b'
            if (margenDias != null && margenDias < MARGEN_SEGURIDAD) {
                recomendacion = '↓ Reducir gasto'
                recColor = '#ef4444'
            } else if (margenDias != null && margenDias < 10) {
                recomendacion = '→ Mantener'
                recColor = '#f59e0b'
            } else if (margenEscalado > 15 && margenDias != null && margenDias >= 10) {
                recomendacion = `↑ Puedes escalar +${Math.min(margenEscalado, 30).toFixed(0)}%`
                recColor = '#10b981'
            }

            // --- Profit per order (COD model, alineado con facturación) ---
            // Desglose idéntico a facturación/page.js:
            //   Facturación = entregados × pvpMedio
            //   Mercancía  = entregados × uds × costeUd
            //   Packing    = enviados × packingPerOrder (se paga al enviar)
            //   Envío      = enviados × envioRate (se paga al enviar)
            //   COD        = entregados × codRate (solo pedidos cobrados)
            //   Devolución = devueltos × devolRate
            const tasa = tasaEntrega / 100
            const costeProductoPorPedido = costeUd * ratioUdPedidoReal
            // Per-order P&L (normalized to 1 order):
            const ingresoPorPedido = tasa * pvpMedio                      // solo se cobra lo entregado
            const costeMercanciaPorPedido = tasa * costeProductoPorPedido  // devueltos vuelven al almacén
            const costePackingPorPedido = packingPerOrder                  // se paga al enviar (todos)
            const costeEnvioPorPedido = envioRate                         // se paga al enviar (todos)
            const costeCodPorPedido = tasa * codRate                      // solo entregados
            const costeDevolPorPedido = (1 - tasa) * devolRate             // solo devueltos
            const beneficioPedido = ingresoPorPedido - cpa - costeMercanciaPorPedido - costePackingPorPedido - costeEnvioPorPedido - costeCodPorPedido - costeDevolPorPedido
            const beneficioDiario = beneficioPedido * velPedidos

            // --- POST-ARRIVAL PROJECTION ---
            // Use velNeta (net after returns) to project remaining stock at arrival
            const stockAlLlegar = diasHastaLlegada != null
                ? Math.max(0, stockUsado - (velNeta * diasHastaLlegada)) + udsTransito
                : stockUsado
            // Post-arrival: CPA-based velocity projection for new stock
            const TARGET_DIAS_COBERTURA = coberturaDias
            const postMaxVelUd = stockAlLlegar / TARGET_DIAS_COBERTURA
            const postMaxBudget = costePorUdCPA > 0 ? postMaxVelUd * costePorUdCPA : 0
            const postVelPedidos = cpa > 0 ? postMaxBudget / cpa : 0
            const postIngresosMes = postVelPedidos * tasa * pvpMedio * 30
            const postGastoAdsMes = postMaxBudget * 30
            const postGastoFulMes = postVelPedidos * costeFulPond * 30
            const postGastoStockMes = postVelPedidos * costeProductoPorPedido * tasa * 30
            const postBenefMes = postIngresosMes - postGastoAdsMes - postGastoFulMes - postGastoStockMes

            // --- NEXT ORDER: cash-flow based (snowball) ---
            // Order enough for TARGET_DIAS_COBERTURA at post-arrival velocity
            const nextOrderUds = Math.max(0, Math.ceil(postMaxVelUd * TARGET_DIAS_COBERTURA))
            const nextOrderCost = nextOrderUds * costeUd
            // Day-by-day cash accumulation with 7-day ramp-up post-arrival
            // Pre-arrival: current benefit rate. Post-arrival: ramp from current to projected.
            const postBenefDiario = beneficioPedido * postVelPedidos
            const RAMP_DAYS = 7
            let cashAccum = saldoDisponible
            let diasHastaCash = null
            if (nextOrderCost > 0 && (beneficioDiario > 0 || postBenefDiario > 0)) {
                const maxDias = 120
                const diasPreLleg = diasHastaLlegada || 30
                for (let dd = 0; dd < maxDias; dd++) {
                    let rate
                    if (dd < diasPreLleg) {
                        rate = beneficioDiario // current actual earning
                    } else {
                        // 7-day ramp from current to projected (same as calendar)
                        const n = dd - diasPreLleg
                        const rampFactor = Math.min(1, n / RAMP_DAYS)
                        rate = beneficioDiario + (postBenefDiario - beneficioDiario) * rampFactor
                    }
                    cashAccum += rate
                    if (cashAccum >= nextOrderCost) {
                        diasHastaCash = dd
                        break
                    }
                }
            }
            const fechaPedir = diasHastaCash != null && diasHastaCash > 0
                ? (() => { const d = new Date(); d.setDate(d.getDate() + diasHastaCash); return d.toISOString().split('T')[0] })()
                : (saldoDisponible >= nextOrderCost && nextOrderCost > 0) || (beneficioDiario > 0 && nextOrderCost <= 0) ? 'YA' : null
            const puedesPedirYa = fechaPedir === 'YA'

            // --- Sales chart data (30d) ---
            const ventasChart = ventas60d.filter(v => v.producto_id === pid && v.fecha >= f30)
            const gastosChart = gastoAds30d.filter(g => g.producto_id === pid)

            // --- Received orders for historical reconstruction (last 15 days) ---
            const hace15 = new Date(hoy); hace15.setDate(hace15.getDate() - 15)
            const f15 = hace15.toISOString().split('T')[0]
            const pedidosRecibidosHist = pedidosRecibidos.filter(p => p.producto_id === pid && p.fecha_real_llegada && p.fecha_real_llegada >= f15)

            // --- EMERGENCY SUPPLIER ANALYSIS ---
            let emergencia = null
            if (supplierEmergencia && margenDias != null && margenDias < 4) {
                const eCosteUd = supplierEmergencia.costeUd
                const eCosteProductoPorPedido = eCosteUd * ratioUdPedidoReal
                // Emergency P&L uses same desglosado as main (aligned with facturación)
                const eIngresoPorPedido = tasa * pvpMedio
                const eCosteMercanciaPorPedido = tasa * eCosteProductoPorPedido
                const eBenefPedido = eIngresoPorPedido - cpa - eCosteMercanciaPorPedido - costePackingPorPedido - costeEnvioPorPedido - costeCodPorPedido - costeDevolPorPedido
                // How many units to cover the gap?
                const diasGap = diasHastaLlegada != null ? Math.max(0, diasHastaLlegada - diasStock + 10) : 10
                const eUds = Math.ceil(velNeta * diasGap)
                const eCosteTotal = eUds * eCosteUd
                const eBenefDiario = eBenefPedido * velPedidos
                // Benefit these units would generate
                const ePedidosFromUds = ratioUdPedidoReal > 0 ? eUds / ratioUdPedidoReal : 0
                const eBenefTotal = eBenefPedido * ePedidosFromUds
                const eMargenPerdido = (beneficioPedido - eBenefPedido) * ePedidosFromUds
                emergencia = {
                    nombre: supplierEmergencia.nombre,
                    costeUd: eCosteUd,
                    leadTime: supplierEmergencia.leadTime,
                    benefPedido: eBenefPedido,
                    benefDiario: eBenefDiario,
                    udsRecomendadas: eUds,
                    costeTotal: eCosteTotal,
                    benefTotal: eBenefTotal,
                    margenPerdido: eMargenPerdido,
                    rentable: eBenefPedido > 0,
                    diasGap,
                }
            }

            return {
                pid, prod, color, stockBase, stockReal, stockUsado, stockCustomOn, gastoCustomOn, updatedAt,
                velPonderada, velPonderadaBase, velPedidos, velNeta, diasStock, fechaRotura,
                udsTransito, fechaLlegada, hayGap, leadTime, horizonte, diasHastaLlegada,
                gastoMedioDia, gastoMedioDiaReal, metaActivo, cpa, roas, pedidos30d, ingresos30d,
                tasaEntrega, tasaEntregaReal, costeUd, pvpMedio, costeFulPond, ratioUdPedidoReal, costePorUdCPA,
                maxBudget, margenEscalado, margenDias, beneficioPedido, beneficioDiario,
                recomendacion, recColor,
                // Suppliers
                supplierPrincipal, supplierEmergencia, suppliersAll, emergencia,
                // Post-arrival
                stockAlLlegar, postMaxBudget, postVelPedidos, postIngresosMes,
                postGastoAdsMes, postBenefMes,
                // Next order (cash-flow based)
                nextOrderUds, nextOrderCost, diasHastaCash, fechaPedir, puedesPedirYa,
                ventasChart, gastosChart, transitOrders, pedidosRecibidosHist,
            }
        })
    }, [stockActual, ventas60d, gastoAds30d, entregas60d, pedidosTransito, pedidosRecibidos, proveedores, prodProveedores, costes, overrides, cpaPeriod, coberturaDias, saldoDisponible])


    // ==================== SEMÁFORO HELPERS ====================
    const slugify = (name) => {
        if (!name) return ''
        return name.toLowerCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, '-')
            .replace(/[^a-z0-9-]/g, '')
    }

    const getSemaforo = (a) => {
        const ds = a.diasStock
        const hayTransito = a.udsTransito > 0
        // Agotado: sin unidades disponibles ahora
        if ((a.stockUsado ?? 0) <= 0) return 'negro'
        if (ds != null && ds > 30 && hayTransito) return 'verde'
        if (ds != null && ds < 7 && !hayTransito) return 'rojo'
        return 'amarillo'
    }

    const semaforoConfig = {
        verde: { bg: '#065F46', text: '#10B981', bgBanner: 'rgba(16,185,129,0.10)', border: 'rgba(16,185,129,0.25)', dot: '#10B981', emoji: '🟢' },
        amarillo: { bg: '#78350F', text: '#F59E0B', bgBanner: 'rgba(245,158,11,0.10)', border: 'rgba(245,158,11,0.25)', dot: '#F59E0B', emoji: '🟡' },
        rojo: { bg: '#7F1D1D', text: '#EF4444', bgBanner: 'rgba(239,68,68,0.10)', border: 'rgba(239,68,68,0.25)', dot: '#EF4444', emoji: '🔴' },
        negro: { bg: '#1F2937', text: '#6B7280', bgBanner: 'rgba(17,24,39,0.30)', border: 'rgba(107,114,128,0.35)', dot: '#111827', emoji: '⚫' },
    }

    const getSemaforoFrase = (a, sem) => {
        const dias = a.diasStock != null ? Math.floor(a.diasStock) : null
        if (sem === 'negro') {
            const tr = a.udsTransito > 0 ? ` ${a.udsTransito} uds en tránsito.` : ' Sin tránsito.'
            return `Agotado.${tr} Pausa ads.`
        }
        if (sem === 'verde') {
            const escalar = a.margenEscalado > 0 ? ` Puedes escalar +${Math.min(a.margenEscalado, 30).toFixed(0)}%.` : ''
            return `Stock para ${dias} días.${escalar}`
        }
        if (sem === 'rojo') {
            return dias != null && dias > 0
                ? `Stock para ${dias} días. Sin tránsito. Reduce gasto inmediatamente.`
                : 'Sin tránsito. Reduce gasto inmediatamente.'
        }
        return dias != null
            ? `Stock para ${dias} días. Mantén budget actual.`
            : 'Datos insuficientes. Mantén budget actual.'
    }

    // ==================== RENDER ====================
    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                    <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    <span>Cargando motor predictivo...</span>
                </div>
            </div>
        )
    }

    // Sort: active products first
    const sortedAnalysis = [...analysis].sort((a, b) => (b.metaActivo ? 1 : 0) - (a.metaActivo ? 1 : 0))
    const effectiveProduct = selectedProduct || (sortedAnalysis[0] ? slugify(sortedAnalysis[0].prod.nombre) : 'resumen')
    const selectedA = effectiveProduct === 'resumen'
        ? null
        : sortedAnalysis.find(a => slugify(a.prod.nombre) === effectiveProduct) || sortedAnalysis[0]

    // Collapsible panel component
    const CollapsiblePanel = ({ title, icon, open, onToggle, children, accentColor }) => (
        <div className="card overflow-hidden">
            <button
                onClick={onToggle}
                className="w-full px-5 py-3 flex items-center justify-between"
                style={{ borderBottom: open ? '1px solid var(--border-light)' : 'none', background: 'none', cursor: 'pointer', border: 'none', borderBottom: open ? '1px solid var(--border-light)' : 'none' }}
            >
                <div className="flex items-center gap-2">
                    {icon && <span className="text-sm">{icon}</span>}
                    <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: accentColor || 'var(--text-muted)' }}>
                        {title}
                    </span>
                </div>
                <svg width="12" height="12" viewBox="0 0 12 12" style={{
                    color: 'var(--text-muted)',
                    transition: 'transform 0.2s',
                    transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
                }}>
                    <path d="M2 4l4 4 4-4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
                </svg>
            </button>
            {open && (
                <div className="px-5 pb-4 pt-3">
                    {children}
                </div>
            )}
        </div>
    )

    return (
        <div className="space-y-4">
            {/* ===== HEADER ===== */}
            <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                    <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>Motor Predictivo</h1>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>Panel de decisión — escala sin romper stock</p>
                </div>
                <div className="flex items-center gap-4">
                    {/* CPA Period selector */}
                    <div className="flex items-center gap-1">
                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Periodo:</span>
                        {[3, 7, 14, 30].map(d => (
                            <button key={d}
                                className="text-[9px] px-1.5 py-0.5 rounded font-medium"
                                style={{
                                    backgroundColor: cpaPeriod === d ? 'var(--color-primary-500)' : 'transparent',
                                    color: cpaPeriod === d ? '#fff' : 'var(--text-muted)',
                                    border: `1px solid ${cpaPeriod === d ? 'var(--color-primary-500)' : 'var(--border-color)'}`,
                                    cursor: 'pointer',
                                }}
                                onClick={() => setCpaPeriod(d)}
                            >{d}d</button>
                        ))}
                    </div>
                </div>
            </div>

            {/* ===== TABS ===== */}
            <div className="flex gap-1 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
                {sortedAnalysis.map(a => {
                    const slug = slugify(a.prod.nombre)
                    const sem = getSemaforo(a)
                    const config = semaforoConfig[sem]
                    const isSelected = effectiveProduct === slug
                    const prodColor = a.color || '#3b82f6'
                    const tooltip = getSemaforoFrase(a, sem)
                    return (
                        <button key={a.pid}
                            onClick={() => setSelectedProduct(slug)}
                            title={tooltip}
                            className="flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap"
                            style={{
                                backgroundColor: isSelected ? hexToRgba(prodColor, 0.15) : 'var(--bg-card)',
                                border: `1.5px solid ${isSelected ? prodColor : 'var(--border-light)'}`,
                                color: isSelected ? prodColor : 'var(--text-secondary)',
                                opacity: a.metaActivo ? 1 : 0.55,
                                cursor: 'pointer',
                                transition: 'all 0.15s ease',
                            }}
                        >
                            {/* Punto de identidad: color del producto */}
                            <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', backgroundColor: prodColor, flexShrink: 0 }} />
                            {/* Punto de situación: semáforo de stock */}
                            <span style={{
                                display: 'inline-block',
                                width: 8,
                                height: 8,
                                borderRadius: '50%',
                                backgroundColor: config.dot,
                                flexShrink: 0,
                                boxShadow: sem === 'negro' ? '0 0 0 1px rgba(255,255,255,0.25)' : `0 0 0 2px ${hexToRgba(config.dot, 0.2)}`,
                            }} />
                            <span>{a.prod.nombre || '—'}</span>
                            {!a.metaActivo && <span className="text-[9px] opacity-60">⏸</span>}
                        </button>
                    )
                })}
                <button
                    onClick={() => setSelectedProduct('resumen')}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap"
                    style={{
                        backgroundColor: effectiveProduct === 'resumen' ? 'rgba(59,130,246,0.12)' : 'var(--bg-card)',
                        border: `1.5px solid ${effectiveProduct === 'resumen' ? 'rgba(59,130,246,0.3)' : 'var(--border-light)'}`,
                        color: effectiveProduct === 'resumen' ? '#3b82f6' : 'var(--text-secondary)',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                    }}
                >
                    <span>📊</span>
                    <span>Resumen</span>
                </button>
            </div>

            {/* ===== CONTENT ===== */}
            {effectiveProduct === 'resumen' ? (
                /* ==================== RESUMEN VIEW ==================== */
                <div className="card overflow-hidden">
                    <div className="px-5 py-3" style={{ borderBottom: '1px solid var(--border-light)' }}>
                        <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                            Vista general — {sortedAnalysis.length} productos
                        </span>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs" style={{ borderCollapse: 'collapse' }}>
                            <thead>
                                <tr style={{ borderBottom: '1px solid var(--border-light)' }}>
                                    {['Producto', 'Estado', 'Stock', 'Días', 'Velocidad', 'Rotura', 'Acción'].map(h => (
                                        <th key={h} className="px-4 py-2.5 text-left font-semibold" style={{ color: 'var(--text-muted)' }}>{h}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {sortedAnalysis.map(a => {
                                    const sem = getSemaforo(a)
                                    const config = semaforoConfig[sem]
                                    return (
                                        <tr key={a.pid}
                                            onClick={() => setSelectedProduct(slugify(a.prod.nombre))}
                                            className="cursor-pointer"
                                            style={{ borderBottom: '1px solid var(--border-light)', opacity: a.metaActivo ? 1 : 0.55 }}
                                            onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-hover)'}
                                            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                                        >
                                            <td className="px-4 py-3">
                                                <span className="font-bold text-sm" style={{ color: a.color }}>{a.prod.nombre}</span>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold"
                                                    style={{ backgroundColor: config.bgBanner, color: config.text }}>
                                                    {config.emoji} {getSemaforoFrase(a, sem).split('.')[0]}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 font-bold" style={{ color: 'var(--text-primary)' }}>{a.stockUsado} ud</td>
                                            <td className="px-4 py-3">
                                                <span style={{ color: a.diasStock != null && a.diasStock < 10 ? '#ef4444' : a.diasStock != null && a.diasStock < 20 ? '#f59e0b' : '#10b981', fontWeight: 700 }}>
                                                    {a.diasStock != null ? `${a.diasStock.toFixed(0)}d` : '—'}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3" style={{ color: 'var(--text-primary)' }}>{fmtN(a.velPonderada)}/d</td>
                                            <td className="px-4 py-3" style={{ color: a.diasStock != null && a.diasStock < 15 ? '#ef4444' : 'var(--text-primary)' }}>{formatFecha(a.fechaRotura)}</td>
                                            <td className="px-4 py-3">
                                                <span className="text-[10px] font-medium px-2 py-1 rounded-md" style={{
                                                    backgroundColor: a.puedesPedirYa ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.1)',
                                                    color: a.puedesPedirYa ? '#10b981' : '#f59e0b',
                                                }}>
                                                    {a.puedesPedirYa ? '✅ Pedir ya' : a.fechaPedir ? `Pedir ${formatFecha(a.fechaPedir)}` : '—'}
                                                </span>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            ) : selectedA ? (
                /* ==================== INDIVIDUAL PRODUCT VIEW ==================== */
                <div className="space-y-4">
                    {/* --- Semáforo Banner --- */}
                    {(() => {
                        const sem = getSemaforo(selectedA)
                        const config = semaforoConfig[sem]
                        return (
                            <div className="rounded-xl px-5 py-4 flex items-center gap-3" style={{
                                backgroundColor: config.bgBanner,
                                border: `1.5px solid ${config.border}`,
                            }}>
                                <span className="text-2xl">{config.emoji}</span>
                                <div>
                                    <p className="text-sm font-bold" style={{ color: config.text }}>
                                        {getSemaforoFrase(selectedA, sem)}
                                    </p>
                                    {!selectedA.metaActivo && (
                                        <p className="text-[10px] mt-0.5" style={{ color: '#94a3b8' }}>⏸ Sin gasto Meta activo</p>
                                    )}
                                </div>
                            </div>
                        )
                    })()}

                    {/* --- Panel principal: Métricas + Gráfica --- */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {/* LEFT: Panel de decisión */}
                        <div className="card p-4 flex flex-col gap-3">
                            {/* Fila principal: Stock | Gasto/día | Velocidad | Rotura */}
                            <div className="grid grid-cols-4 gap-3">
                                <div>
                                    <p className="text-[9px] font-semibold uppercase tracking-wider mb-0.5" style={{ color: 'var(--text-muted)' }}>Stock</p>
                                    <p className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
                                        {selectedA.stockUsado.toLocaleString('es-ES')}
                                    </p>
                                    <p className="text-[10px] font-semibold" style={{
                                        color: selectedA.diasStock != null && selectedA.diasStock < 10 ? '#ef4444'
                                            : selectedA.diasStock != null && selectedA.diasStock < 20 ? '#f59e0b' : '#10b981',
                                    }}>
                                        {selectedA.diasStock != null ? `${selectedA.diasStock.toFixed(0)} días` : '—'}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-[9px] font-semibold uppercase tracking-wider mb-0.5" style={{ color: 'var(--text-muted)' }}>Gasto/día</p>
                                    <p className="text-xl font-bold" style={{ color: '#3b82f6' }}>
                                        {fmt(selectedA.gastoMedioDia)}
                                    </p>
                                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>ads ({cpaPeriod}d)</p>
                                </div>
                                <div>
                                    <p className="text-[9px] font-semibold uppercase tracking-wider mb-0.5" style={{ color: 'var(--text-muted)' }}>Velocidad</p>
                                    <p className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
                                        {fmtN(selectedA.velPonderada)}
                                    </p>
                                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>ud/día ({cpaPeriod}d)</p>
                                </div>
                                <div>
                                    <p className="text-[9px] font-semibold uppercase tracking-wider mb-0.5" style={{ color: 'var(--text-muted)' }}>Rotura</p>
                                    <p className="text-xl font-bold" style={{
                                        color: selectedA.diasStock != null && selectedA.diasStock < 15 ? '#ef4444' : 'var(--text-primary)'
                                    }}>
                                        {formatFecha(selectedA.fechaRotura)}
                                    </p>
                                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                        en {selectedA.diasStock != null ? `${selectedA.diasStock.toFixed(0)}d` : '—'}
                                    </p>
                                </div>
                            </div>

                            {/* CPA + ROAS + Tasa entrega — between metrics and mercancía */}
                            <div className="flex items-center gap-4 text-[11px] px-1">
                                <span style={{ color: 'var(--text-muted)' }}>
                                    CPA: <strong style={{ color: selectedA.cpa > 0 && selectedA.cpa < selectedA.pvpMedio * 0.4 ? '#10b981' : '#f59e0b' }}>{fmt(selectedA.cpa)}</strong>
                                </span>
                                <span style={{ color: 'var(--text-muted)' }}>
                                    ROAS: <strong style={{ color: selectedA.roas >= 2.5 ? '#10b981' : selectedA.roas >= 1.5 ? '#f59e0b' : '#ef4444' }}>{selectedA.roas > 0 ? `${selectedA.roas.toFixed(2)}x` : '—'}</strong>
                                </span>
                                <span className="ml-auto" style={{ color: 'var(--text-muted)' }}>
                                    Entrega: <strong style={{ color: selectedA.tasaEntrega >= 80 ? '#10b981' : selectedA.tasaEntrega >= 70 ? '#f59e0b' : '#ef4444' }}>{fmtP(selectedA.tasaEntrega)}</strong>
                                    <span className="text-[9px] ml-0.5">(d7→d14)</span>
                                </span>
                            </div>

                            {/* Divider */}
                            <div style={{ borderTop: '1px solid var(--border-light)' }} />

                            {/* Próxima mercancía — same grid style as metrics */}
                            <div>
                                <p className="text-[9px] font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-muted)' }}>📦 Próxima mercancía</p>
                                {selectedA.transitOrders && selectedA.transitOrders.length > 0 ? (
                                    <div className="grid grid-cols-4 gap-3">
                                        {selectedA.transitOrders.map((t, idx) => {
                                            const flag = t.pais === 'China' ? '🇨🇳' : t.pais === 'España' ? '🇪🇸' : t.pais === 'Portugal' ? '🇵🇹' : t.pais === 'Italia' ? '🇮🇹' : '📦'
                                            return (
                                                <div key={idx}>
                                                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{flag} {t.proveedor}</p>
                                                    <p className="text-lg font-bold" style={{ color: '#3b82f6' }}>
                                                        {t.unidades.toLocaleString('es-ES')}
                                                    </p>
                                                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                        {formatFecha(t.fechaLlegada)} {t.diasHasta != null ? `(${t.diasHasta}d)` : ''}
                                                    </p>
                                                </div>
                                            )
                                        })}
                                        {/* Stock post-llegada in remaining cols */}
                                        {selectedA.transitOrders.length < 4 && (
                                            <div>
                                                <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Post-llegada</p>
                                                <p className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                                                    {Math.round(selectedA.stockAlLlegar).toLocaleString('es-ES')}
                                                </p>
                                                <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>ud total</p>
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>📭 Sin mercancía en tránsito</p>
                                )}
                            </div>

                            {/* Divider */}
                            <div style={{ borderTop: '1px solid var(--border-light)' }} />

                            {/* Siguiente pedido — bigger, clearer */}
                            <div>
                                <div className="flex items-center gap-2 mb-2">
                                    <p className="text-[9px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>🛒 Siguiente pedido</p>
                                    <div className="flex items-center gap-1 ml-auto">
                                        {[30, 45, 60].map(d => (
                                            <button key={d} className="text-[9px] px-1.5 py-0.5 rounded font-medium"
                                                style={{
                                                    backgroundColor: coberturaDias === d ? '#3b82f6' : 'transparent',
                                                    color: coberturaDias === d ? '#fff' : 'var(--text-muted)',
                                                    border: `1px solid ${coberturaDias === d ? '#3b82f6' : 'var(--border-color)'}`,
                                                    cursor: 'pointer',
                                                }}
                                                onClick={() => setCoberturaDias(d)}
                                            >{d}d</button>
                                        ))}
                                    </div>
                                </div>
                                <div className="grid grid-cols-4 gap-3">
                                    <div>
                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Unidades</p>
                                        <p className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                                            {selectedA.nextOrderUds.toLocaleString('es-ES')}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Coste</p>
                                        <p className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                                            {fmt(selectedA.nextOrderCost)}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Escalar a</p>
                                        <p className="text-lg font-bold" style={{ color: '#10b981' }}>
                                            {fmt(selectedA.postMaxBudget || selectedA.maxBudget)}/d
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Pedir el</p>
                                        <p className="text-lg font-bold" style={{ color: selectedA.puedesPedirYa ? '#10b981' : '#f59e0b' }}>
                                            {selectedA.puedesPedirYa ? '✅ Ya' : selectedA.fechaPedir ? formatFecha(selectedA.fechaPedir) : '—'}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* RIGHT: Timeline — fills full height */}
                        <div className="card p-3 overflow-hidden flex flex-col" style={{ minHeight: 200 }}>
                            <TimelineStock prod={selectedA} />
                        </div>
                    </div>

                    {/* --- Capacidad de escalado (full width, prominent) --- */}
                    <div className="rounded-xl p-5" style={{
                        backgroundColor: 'rgba(59,130,246,0.04)',
                        border: '1.5px solid rgba(59,130,246,0.15)',
                    }}>
                        <div className="flex items-center justify-between mb-4">
                            <p style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: selectedA.recColor || '#3b82f6' }}>📈 Capacidad de escalado</p>
                            <div className="flex items-center gap-1">
                                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Cobertura:</span>
                                {[30, 45, 60].map(d => (
                                    <button key={d} className="px-2 py-0.5 rounded font-medium"
                                        style={{
                                            fontSize: 11,
                                            backgroundColor: coberturaDias === d ? '#3b82f6' : 'transparent',
                                            color: coberturaDias === d ? '#fff' : 'var(--text-muted)',
                                            border: `1px solid ${coberturaDias === d ? '#3b82f6' : 'var(--border-color)'}`,
                                            cursor: 'pointer',
                                        }}
                                        onClick={() => setCoberturaDias(d)}
                                    >{d}d</button>
                                ))}
                            </div>
                        </div>
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
                            <div>
                                <p style={{ fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 4, fontWeight: 600 }}>Budget actual</p>
                                <p style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{fmt(selectedA.gastoMedioDia)}<span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)', marginLeft: 2 }}>/día</span></p>
                            </div>
                            <div>
                                <p style={{ fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 4, fontWeight: 600 }}>Budget máx seguro</p>
                                <p style={{ fontSize: 20, fontWeight: 700, color: selectedA.recColor, fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{fmt(selectedA.maxBudget)}<span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)', marginLeft: 2 }}>/día</span></p>
                            </div>
                            <div>
                                <p style={{ fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 4, fontWeight: 600 }}>Tasa entrega</p>
                                <p style={{ fontSize: 20, fontWeight: 700, color: selectedA.tasaEntrega >= 80 ? '#10b981' : selectedA.tasaEntrega >= 70 ? 'var(--text-primary)' : '#ef4444', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{fmtP(selectedA.tasaEntrega)}</p>
                            </div>
                            <div>
                                <p style={{ fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 4, fontWeight: 600 }}>Pedidos ({cpaPeriod}d)</p>
                                <p style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{selectedA.pedidos30d}</p>
                            </div>
                            <div>
                                <p style={{ fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 4, fontWeight: 600 }}>Margen seguridad</p>
                                <p style={{
                                    fontSize: 20, fontWeight: 700, fontVariantNumeric: 'tabular-nums', lineHeight: 1.1,
                                    color: selectedA.margenDias != null && selectedA.margenDias < 4 ? '#ef4444'
                                        : selectedA.margenDias != null && selectedA.margenDias < 10 ? '#f59e0b' : '#10b981'
                                }}>
                                    {selectedA.margenDias != null ? `${selectedA.margenDias.toFixed(0)}d` : '—'}
                                </p>
                            </div>
                            <div>
                                <p style={{ fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 4, fontWeight: 600 }}>Llegada mercancía</p>
                                <p style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
                                    {selectedA.fechaLlegada ? formatFecha(selectedA.fechaLlegada) : <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>Sin tránsito</span>}
                                </p>
                            </div>
                            {selectedA.udsTransito > 0 && (
                                <>
                                    <div>
                                        <p style={{ fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 4, fontWeight: 600 }}>Subir Meta a</p>
                                        <p style={{ fontSize: 20, fontWeight: 700, color: '#10b981', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{fmt(selectedA.postMaxBudget)}<span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)', marginLeft: 2 }}>/día</span></p>
                                    </div>
                                    <div>
                                        <p style={{ fontSize: 11, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 4, fontWeight: 600 }}>Beneficio/mes</p>
                                        <p style={{ fontSize: 20, fontWeight: 700, color: selectedA.postBenefMes >= 0 ? '#10b981' : '#ef4444', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{fmt(selectedA.postBenefMes)}</p>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>

                    {/* --- Emergency order (if applicable) --- */}
                    {selectedA.emergencia && selectedA.emergencia.rentable && (
                        <div className="rounded-xl p-4" style={{
                            backgroundColor: 'rgba(245,158,11,0.06)',
                            border: '1px solid rgba(245,158,11,0.2)',
                        }}>
                            <div className="flex items-center gap-2 mb-2 flex-wrap">
                                <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: '#f59e0b' }}>
                                    ⚡ Pedido emergencia
                                </span>
                                <span className="text-[9px] px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(245,158,11,0.12)', color: '#f59e0b' }}>
                                    {selectedA.emergencia.nombre} — {fmt(selectedA.emergencia.costeUd)}/ud — {selectedA.emergencia.leadTime}d
                                </span>
                            </div>
                            <div className="grid grid-cols-3 gap-4 text-xs">
                                <div className="flex justify-between">
                                    <span style={{ color: 'var(--text-muted)' }}>Uds. recomendadas</span>
                                    <strong style={{ color: '#f59e0b' }}>{selectedA.emergencia.udsRecomendadas.toLocaleString('es-ES')} ud</strong>
                                </div>
                                <div className="flex justify-between">
                                    <span style={{ color: 'var(--text-muted)' }}>Coste total</span>
                                    <strong style={{ color: 'var(--text-primary)' }}>{fmt(selectedA.emergencia.costeTotal)}</strong>
                                </div>
                                <div className="flex justify-between">
                                    <span style={{ color: 'var(--text-muted)' }}>Benef/ped</span>
                                    <strong style={{ color: selectedA.emergencia.benefPedido > 0 ? '#10b981' : '#ef4444' }}>
                                        {fmt(selectedA.emergencia.benefPedido)}
                                        <span style={{ color: 'var(--text-muted)', fontWeight: 'normal' }}> vs {fmt(selectedA.beneficioPedido)}</span>
                                    </strong>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* --- Collapsible: Ajustes avanzados / Modo simulación --- */}
                    <CollapsiblePanel
                        title="Ajustes avanzados — Modo simulación"
                        icon="⚙️"
                        open={panelSimulacion}
                        onToggle={() => setPanelSimulacion(!panelSimulacion)}
                    >
                        <div className="space-y-3 text-xs">
                            <p style={{ color: 'var(--text-muted)' }}>
                                Modifica los valores para simular escenarios. Los cambios se guardan localmente.
                            </p>
                            {/* Stock Override */}
                            <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-hover)', border: '1px solid var(--border-light)' }}>
                                <div className="flex items-center justify-between mb-2">
                                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Stock personalizado</span>
                                    <button
                                        onClick={() => toggleField(selectedA.pid, 'stockOn')}
                                        style={{
                                            width: 32, height: 18, borderRadius: 9, padding: 2,
                                            backgroundColor: selectedA.stockCustomOn ? '#3b82f6' : 'rgba(120,120,128,0.32)',
                                            transition: 'background-color 0.2s',
                                            display: 'flex', alignItems: 'center', cursor: 'pointer', border: 'none',
                                        }}
                                    >
                                        <span style={{
                                            width: 14, height: 14, borderRadius: '50%', backgroundColor: '#fff',
                                            transition: 'transform 0.2s',
                                            transform: selectedA.stockCustomOn ? 'translateX(14px)' : 'translateX(0)',
                                            boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
                                        }} />
                                    </button>
                                </div>
                                {selectedA.stockCustomOn && (
                                    <div className="flex items-center gap-2">
                                        <span style={{ color: 'var(--text-muted)' }}>Stock:</span>
                                        <input type="number" placeholder={String(selectedA.stockReal)}
                                            value={overrides[selectedA.pid]?.stockVal ?? ''}
                                            onChange={e => updateOverride(selectedA.pid, 'stockVal', e.target.value === '' ? null : Number(e.target.value))}
                                            className="w-20 rounded border px-2 py-1 text-center font-bold"
                                            style={{ backgroundColor: 'var(--bg-card)', borderColor: '#3b82f6', color: 'var(--text-primary)' }}
                                        />
                                        <span style={{ color: 'var(--text-muted)' }}>ud (real: {selectedA.stockReal})</span>
                                    </div>
                                )}
                            </div>
                            {/* Budget Override */}
                            <div className="p-3 rounded-lg" style={{ backgroundColor: 'var(--bg-hover)', border: '1px solid var(--border-light)' }}>
                                <div className="flex items-center justify-between mb-2">
                                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Budget personalizado</span>
                                    <button
                                        onClick={() => toggleField(selectedA.pid, 'gastoOn')}
                                        style={{
                                            width: 32, height: 18, borderRadius: 9, padding: 2,
                                            backgroundColor: selectedA.gastoCustomOn ? '#3b82f6' : 'rgba(120,120,128,0.32)',
                                            transition: 'background-color 0.2s',
                                            display: 'flex', alignItems: 'center', cursor: 'pointer', border: 'none',
                                        }}
                                    >
                                        <span style={{
                                            width: 14, height: 14, borderRadius: '50%', backgroundColor: '#fff',
                                            transition: 'transform 0.2s',
                                            transform: selectedA.gastoCustomOn ? 'translateX(14px)' : 'translateX(0)',
                                            boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
                                        }} />
                                    </button>
                                </div>
                                {selectedA.gastoCustomOn && (
                                    <div className="space-y-2">
                                        <div className="flex items-center gap-2">
                                            <span style={{ color: 'var(--text-muted)' }}>Gasto/día:</span>
                                            <input type="number" step="0.01"
                                                placeholder={selectedA.gastoMedioDiaReal.toFixed(2)}
                                                value={overrides[selectedA.pid]?.gastoVal ?? ''}
                                                onChange={e => updateOverride(selectedA.pid, 'gastoVal', e.target.value === '' ? null : Number(e.target.value))}
                                                className="w-20 rounded border px-2 py-1 text-center font-bold"
                                                style={{ backgroundColor: 'var(--bg-card)', borderColor: '#3b82f6', color: 'var(--text-primary)' }}
                                            />
                                            <span style={{ color: 'var(--text-muted)' }}>€ (real: {fmt(selectedA.gastoMedioDiaReal)})</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span style={{ color: 'var(--text-muted)' }}>Tasa entrega:</span>
                                            <input type="number" step="0.1" min="0" max="100"
                                                placeholder={selectedA.tasaEntregaReal.toFixed(1)}
                                                value={overrides[selectedA.pid]?.tasaVal ?? ''}
                                                onChange={e => updateOverride(selectedA.pid, 'tasaVal', e.target.value === '' ? null : Math.min(100, Math.max(0, Number(e.target.value))))}
                                                className="w-20 rounded border px-2 py-1 text-center font-bold"
                                                style={{ backgroundColor: 'var(--bg-card)', borderColor: '#3b82f6', color: 'var(--text-primary)' }}
                                            />
                                            <span style={{ color: 'var(--text-muted)' }}>% (real: {fmtP(selectedA.tasaEntregaReal)})</span>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </CollapsiblePanel>
                </div>
            ) : (
                <div className="card p-12 text-center" style={{ color: 'var(--text-muted)' }}>
                    <p className="text-sm">No hay datos en <code>stock_actual</code>. Asegúrate de que hay productos con stock registrado.</p>
                </div>
            )}
        </div>
    )
}
