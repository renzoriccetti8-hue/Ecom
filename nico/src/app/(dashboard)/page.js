'use client'

// Dashboard principal — KPIs expandibles, gráficos con variación %, pie chart productos
import { useState, useEffect, useMemo } from 'react'
import { createClient } from '@/lib/supabase'
import { useFilters, useFilterUpdate } from '@/lib/FilterContext'
import ProductSelector from '@/components/ProductSelector'
import {
    LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
    ResponsiveContainer, Legend, Area, AreaChart,
    PieChart, Pie, Cell, ReferenceLine
} from 'recharts'

// ==================== MINI SPARKLINE ====================
function MiniSparkline({ data, color = '#3b82f6', height = 28, width = 80 }) {
    if (!data || data.length < 2) return null
    const max = Math.max(...data)
    const min = Math.min(...data)
    const range = max - min || 1
    const points = data.map((v, i) => {
        const x = (i / (data.length - 1)) * width
        const y = height - ((v - min) / range) * (height - 4) - 2
        return `${x},${y}`
    }).join(' ')
    return (
        <svg width={width} height={height} className="inline-block ml-2 opacity-70">
            <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    )
}

// ==================== PIE CHART COLORS ====================
const PIE_COLORS = ['#3b82f6', '#8b5cf6', '#f59e0b', '#10b981', '#ef4444', '#ec4899', '#06b6d4', '#84cc16']
const PRODUCT_COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444', '#ec4899', '#06b6d4', '#84cc16']

export default function DashboardPage() {
    const supabase = createClient()
    const filters = useFilters()
    const updateFilter = useFilterUpdate()
    const [productos, setProductos] = useState([])

    const [ventas, setVentas] = useState([])
    const [ventasPrev, setVentasPrev] = useState([])
    const [gastoAds, setGastoAds] = useState([])
    const [gastoAdsPrev, setGastoAdsPrev] = useState([])
    const [entregas, setEntregas] = useState([])
    const [entregasPrev, setEntregasPrev] = useState([])
    const [stock, setStock] = useState([])
    const [pedidosTransito, setPedidosTransito] = useState([])
    const [ventasStock30d, setVentasStock30d] = useState([])
    const [proveedores, setProveedores] = useState([])
    const [costesFul, setCostesFul] = useState([])
    const [comprasProv, setComprasProv] = useState([])
    const [entregasStock60d, setEntregasStock60d] = useState([])
    const [gastosFijos, setGastosFijos] = useState([])
    const [gastosVariables, setGastosVariables] = useState([])
    const [loading, setLoading] = useState(true)
    const [alertasVisible, setAlertasVisible] = useState(true)
    const [chartMode, setChartMode] = useState('pedidos') // 'pedidos' or 'pnl'
    const [expandedKpi, setExpandedKpi] = useState(null)
    const [stockVelMode, setStockVelMode] = useState('ud') // 'ud' or 'ped'
    const [cpaFilter, setCpaFilter] = useState('all')
    const [gastoFilter, setGastoFilter] = useState('all')
    const [roasFilter, setRoasFilter] = useState('all')
    const [ctrFilter, setCtrFilter] = useState('all')
    const [pedidosFilter, setPedidosFilter] = useState('all')
    const [pnlFilter, setPnlFilter] = useState('all')
    const [stockVelPeriod, setStockVelPeriod] = useState(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('velPeriod')
            return saved ? Number(saved) : 14
        }
        return 14
    })

    // Cargar productos
    useEffect(() => {
        async function loadProducts() {
            const { data } = await supabase.from('productos').select('id, nombre, color, slug').eq('activo', true).order('nombre')
            if (data) setProductos(data)
        }
        loadProducts()
    }, [])

    // Cargar datos
    useEffect(() => {
        if (!filters.fechaInicio || !filters.fechaFin) return

        const cargarDatos = async () => {
            setLoading(true)
            const pf = filters.productoId || null

            // Calculate previous period inline to avoid stale closures
            const inicio = new Date(filters.fechaInicio)
            const fin = new Date(filters.fechaFin)
            const dias = Math.ceil((fin - inicio) / (1000 * 60 * 60 * 24))
            const prevFin = new Date(inicio)
            prevFin.setDate(prevFin.getDate() - 1)
            const prevInicio = new Date(prevFin)
            prevInicio.setDate(prevInicio.getDate() - dias)
            const prevInicioStr = prevInicio.toISOString().split('T')[0]
            const prevFinStr = prevFin.toISOString().split('T')[0]

            const [ventasRes, ventasPrevRes, gastoRes, gastoPrevRes, entregasRes, entregasPrevRes, stockRes, provRes, pedidosTransitoRes, ventasStock30dRes, costesFulRes, comprasProvRes, entregasStock60dRes] = await Promise.all([
                (() => { let q = supabase.from('ventas_diarias').select('*').gte('fecha', filters.fechaInicio).lte('fecha', filters.fechaFin).order('fecha'); if (pf) q = q.eq('producto_id', pf); return q })(),
                (() => { let q = supabase.from('ventas_diarias').select('*').gte('fecha', prevInicioStr).lte('fecha', prevFinStr).order('fecha'); if (pf) q = q.eq('producto_id', pf); return q })(),
                (() => { let q = supabase.from('gasto_ads_diario').select('*').gte('fecha', filters.fechaInicio).lte('fecha', filters.fechaFin).order('fecha'); if (pf) q = q.eq('producto_id', pf); return q })(),
                (() => { let q = supabase.from('gasto_ads_diario').select('*').gte('fecha', prevInicioStr).lte('fecha', prevFinStr).order('fecha'); if (pf) q = q.eq('producto_id', pf); return q })(),
                (() => { let q = supabase.from('entregas_diarias').select('*').gte('fecha', filters.fechaInicio).lte('fecha', filters.fechaFin).order('fecha'); if (pf) q = q.eq('producto_id', pf); return q })(),
                (() => { let q = supabase.from('entregas_diarias').select('*').gte('fecha', prevInicioStr).lte('fecha', prevFinStr).order('fecha'); if (pf) q = q.eq('producto_id', pf); return q })(),
                supabase.from('stock_actual').select('*, productos(nombre, color, slug)'),
                supabase.from('proveedores').select('id, nombre, pais, tiempo_envio_dias'),
                supabase.from('pedidos_proveedor').select('producto_id, unidades, estado, fecha_estimada_llegada').eq('estado', 'en_transito'),
                (() => {
                    const d = new Date(); d.setDate(d.getDate() - 60)
                    return supabase.from('ventas_diarias').select('producto_id, fecha, unidades_vendidas').gte('fecha', d.toISOString().split('T')[0])
                })(),
                supabase.from('costes_fulfillment').select('*').order('fecha_inicio', { ascending: false }),
                supabase.from('pedidos_proveedor').select('producto_id, unidades, coste_unitario, fecha_real_llegada').eq('estado', 'recibido'),
                (() => {
                    const d = new Date(); d.setDate(d.getDate() - 60)
                    return supabase.from('entregas_diarias').select('producto_id, fecha, devueltos').gte('fecha', d.toISOString().split('T')[0])
                })(),
            ])

            setVentas(ventasRes.data || [])
            setVentasPrev(ventasPrevRes.data || [])
            setGastoAds(gastoRes.data || [])
            setGastoAdsPrev(gastoPrevRes.data || [])
            setEntregas(entregasRes.data || [])
            setEntregasPrev(entregasPrevRes.data || [])
            setStock(stockRes.data || [])
            setPedidosTransito(pedidosTransitoRes.data || [])
            setVentasStock30d(ventasStock30dRes.data || [])
            setProveedores(provRes.data || [])
            setCostesFul(costesFulRes.data || [])
            setComprasProv(comprasProvRes.data || [])
            setEntregasStock60d(entregasStock60dRes.data || [])

            // Cargar gastos (siempre trae todos, filtramos en memo)
            const [gfRes, gvRes] = await Promise.all([
                supabase.from('gastos_fijos').select('*').order('nombre'),
                supabase.from('gastos_variables').select('*').order('fecha', { ascending: false }),
            ])
            setGastosFijos(gfRes.data || [])
            setGastosVariables(gvRes.data || [])

            setLoading(false)
        }

        cargarDatos()
    }, [filters.fechaInicio, filters.fechaFin, filters.productoId])

    // ==================== KPI CALCULATIONS ====================

    const kpis = useMemo(() => {
        const totalPedidos = ventas.reduce((s, v) => s + (v.pedidos_totales || 0), 0)
        const totalUnidades = ventas.reduce((s, v) => s + (v.unidades_vendidas || 0), 0)
        const totalIngresos = ventas.reduce((s, v) => s + (parseFloat(v.ingresos_brutos) || 0), 0)
        const totalGasto = gastoAds.reduce((s, v) => s + (parseFloat(v.gasto) || 0), 0)
        const totalEnviados = entregas.reduce((s, v) => s + (v.enviados || 0), 0)
        const totalEntregados = entregas.reduce((s, v) => s + (v.entregados || 0), 0)
        const totalDevueltos = entregas.reduce((s, v) => s + (v.devueltos || 0), 0)
        const pendientes = Math.max(0, totalEnviados - totalEntregados - totalDevueltos)

        const cpa = totalPedidos > 0 ? totalGasto / totalPedidos : 0
        const roas = totalGasto > 0 ? totalIngresos / totalGasto : 0
        const tasaEntrega = totalEnviados > 0 ? (totalEntregados / totalEnviados) * 100 : 0
        const aov = totalPedidos > 0 ? totalIngresos / totalPedidos : 0

        // Previous period
        const prevPedidos = ventasPrev.reduce((s, v) => s + (v.pedidos_totales || 0), 0)
        const prevUnidades = ventasPrev.reduce((s, v) => s + (v.unidades_vendidas || 0), 0)
        const prevIngresos = ventasPrev.reduce((s, v) => s + (parseFloat(v.ingresos_brutos) || 0), 0)
        const prevGasto = gastoAdsPrev.reduce((s, v) => s + (parseFloat(v.gasto) || 0), 0)
        const prevEnviados = entregasPrev.reduce((s, v) => s + (v.enviados || 0), 0)
        const prevEntregados = entregasPrev.reduce((s, v) => s + (v.entregados || 0), 0)
        const prevCpa = prevPedidos > 0 ? prevGasto / prevPedidos : 0
        const prevRoas = prevGasto > 0 ? prevIngresos / prevGasto : 0
        const prevTasaEntrega = prevEnviados > 0 ? (prevEntregados / prevEnviados) * 100 : 0
        const prevAov = prevPedidos > 0 ? prevIngresos / prevPedidos : 0

        const variacion = (actual, anterior) => {
            if (!anterior || anterior === 0) return null
            return ((actual - anterior) / anterior) * 100
        }

        // Sparklines
        const pedidosPorDia = {}
        ventas.forEach(v => { pedidosPorDia[v.fecha] = (pedidosPorDia[v.fecha] || 0) + (v.pedidos_totales || 0) })
        const sparkPedidos = Object.keys(pedidosPorDia).sort().map(f => pedidosPorDia[f])

        const gastoPorDia = {}
        gastoAds.forEach(v => { gastoPorDia[v.fecha] = (gastoPorDia[v.fecha] || 0) + (parseFloat(v.gasto) || 0) })
        const sparkCpa = Object.keys(pedidosPorDia).sort().map(f => {
            const g = gastoPorDia[f] || 0; const p = pedidosPorDia[f] || 0
            return p > 0 ? g / p : 0
        })

        const ingresosPorDia = {}
        ventas.forEach(v => { ingresosPorDia[v.fecha] = (ingresosPorDia[v.fecha] || 0) + (parseFloat(v.ingresos_brutos) || 0) })
        const sparkRoas = Object.keys(gastoPorDia).sort().map(f => {
            const g = gastoPorDia[f] || 0; const i = ingresosPorDia[f] || 0
            return g > 0 ? i / g : 0
        })

        const envPorDia = {}; const entPorDia = {}
        entregas.forEach(v => {
            envPorDia[v.fecha] = (envPorDia[v.fecha] || 0) + (v.enviados || 0)
            entPorDia[v.fecha] = (entPorDia[v.fecha] || 0) + (v.entregados || 0)
        })
        const sparkEntrega = Object.keys(envPorDia).sort().map(f => envPorDia[f] > 0 ? (entPorDia[f] / envPorDia[f]) * 100 : 0)

        // Product-level sales + delivery for detailed breakdown
        const ventasPorProducto = {}
        const initProd = () => ({ unidades: 0, pedidos: 0, ingresos: 0, gasto: 0, clics: 0, impresiones: 0, nombre: '', enviados: 0, entregados: 0, devueltos: 0 })
        ventas.forEach(v => {
            const pid = v.producto_id
            if (!ventasPorProducto[pid]) ventasPorProducto[pid] = initProd()
            ventasPorProducto[pid].unidades += (v.unidades_vendidas || v.pedidos_totales || 0)
            ventasPorProducto[pid].pedidos += (v.pedidos_totales || 0)
            ventasPorProducto[pid].ingresos += (parseFloat(v.ingresos_brutos) || 0)
        })
        entregas.forEach(v => {
            const pid = v.producto_id
            if (!ventasPorProducto[pid]) ventasPorProducto[pid] = initProd()
            ventasPorProducto[pid].enviados += (v.enviados || 0)
            ventasPorProducto[pid].entregados += (v.entregados || 0)
            ventasPorProducto[pid].devueltos += (v.devueltos || 0)
        })
        gastoAds.forEach(g => {
            const pid = g.producto_id
            if (!ventasPorProducto[pid]) ventasPorProducto[pid] = initProd()
            ventasPorProducto[pid].gasto += (parseFloat(g.gasto) || 0)
            ventasPorProducto[pid].clics += (g.clics || 0)
            ventasPorProducto[pid].impresiones += (g.impresiones || 0)
        })
        // Resolve product names from stock data AND productos table
        stock.forEach(s => {
            if (ventasPorProducto[s.producto_id]) {
                ventasPorProducto[s.producto_id].nombre = s.productos?.nombre || 'Sin asignar'
            }
        })
        // Also resolve from productos list (covers products without stock entries)
        productos.forEach(p => {
            if (ventasPorProducto[p.id] && !ventasPorProducto[p.id].nombre) {
                ventasPorProducto[p.id].nombre = p.nombre
            }
        })

        const pieData = Object.entries(ventasPorProducto)
            .map(([pid, d]) => ({
                name: d.nombre || 'Sin asignar', value: d.unidades, pid,
                pedidos: d.pedidos, ingresos: d.ingresos, gasto: d.gasto,
                clics: d.clics, impresiones: d.impresiones,
                enviados: d.enviados, entregados: d.entregados, devueltos: d.devueltos,
                cpa: d.pedidos > 0 ? d.gasto / d.pedidos : 0,
            }))
            .filter(d => d.value > 0 || d.gasto > 0)
            .sort((a, b) => b.value - a.value)

        return {
            totalPedidos, totalUnidades, totalIngresos, totalGasto,
            totalEnviados, totalEntregados, totalDevueltos, pendientes,
            cpa, roas, tasaEntrega, aov,
            varPedidos: variacion(totalPedidos, prevPedidos),
            varUnidades: variacion(totalUnidades, prevUnidades),
            varVentas: variacion(totalIngresos, prevIngresos),
            varGasto: variacion(totalGasto, prevGasto),
            varCpa: variacion(cpa, prevCpa),
            varRoas: variacion(roas, prevRoas),
            varTasaEntrega: variacion(tasaEntrega, prevTasaEntrega),
            varAov: variacion(aov, prevAov),
            sparkPedidos, sparkCpa, sparkRoas, sparkEntrega,
            pieData,
            // Per CPA sub-metrics
            cpaEnviado: totalEnviados > 0 ? totalGasto / totalEnviados : 0,
            cpaEntregado: totalEntregados > 0 ? totalGasto / totalEntregados : 0,
            totalImpresiones: gastoAds.reduce((s, v) => s + (v.impresiones || 0), 0),
            totalClics: gastoAds.reduce((s, v) => s + (v.clics || 0), 0),
            ctr: (() => { const imp = gastoAds.reduce((s, v) => s + (v.impresiones || 0), 0); const cl = gastoAds.reduce((s, v) => s + (v.clics || 0), 0); return imp > 0 ? (cl / imp * 100) : 0 })(),
        }
    }, [ventas, ventasPrev, gastoAds, gastoAdsPrev, entregas, entregasPrev, stock])

    // ==================== CHART DATA ====================

    const formatFechaCompleta = (fechaStr) => {
        const d = new Date(fechaStr + 'T12:00:00')
        const dias = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
        const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
        return `${dias[d.getDay()]} ${d.getDate()} de ${meses[d.getMonth()]}`
    }

    const formatEjeX = (fechaStr) => {
        const d = new Date(fechaStr + 'T12:00:00')
        const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
        return `${d.getDate()} ${meses[d.getMonth()]}`
    }

    // Multi-line chart: Total pedidos + Enviados + Entregados + Devueltos + Pendientes
    const chartPedidos = useMemo(() => {
        const filteredVentas = pedidosFilter === 'all' ? ventas : ventas.filter(v => v.producto_id === pedidosFilter)
        const filteredEntregas = pedidosFilter === 'all' ? entregas : entregas.filter(v => v.producto_id === pedidosFilter)
        const porDia = {}
        // Aggregate pedidos totales
        filteredVentas.forEach(v => {
            if (!porDia[v.fecha]) porDia[v.fecha] = { total: 0, enviados: 0, entregados: 0, devueltos: 0 }
            porDia[v.fecha].total += (v.pedidos_totales || 0)
        })
        // Merge entregas data
        filteredEntregas.forEach(v => {
            if (!porDia[v.fecha]) porDia[v.fecha] = { total: 0, enviados: 0, entregados: 0, devueltos: 0 }
            porDia[v.fecha].enviados += (v.enviados || 0)
            porDia[v.fecha].entregados += (v.entregados || 0)
            porDia[v.fecha].devueltos += (v.devueltos || 0)
        })
        return Object.keys(porDia).sort().map(f => {
            const d = porDia[f]
            const pendientes = Math.max(0, d.enviados - d.entregados - d.devueltos)
            const tasaEntrega = d.enviados > 0 ? ((d.entregados / d.enviados) * 100) : 0
            return {
                dia: formatEjeX(f),
                fechaCompleta: formatFechaCompleta(f),
                total: d.total,
                enviados: d.enviados,
                entregados: d.entregados,
                devueltos: d.devueltos,
                pendientes,
                tasaEntrega: parseFloat(tasaEntrega.toFixed(1)),
            }
        })
    }, [ventas, entregas, pedidosFilter])

    const chartGasto = useMemo(() => {
        const actual = {}, anterior = {}
        const perProduct = {}, perProductPrev = {}
        const allPids = new Set()
        gastoAds.forEach(v => {
            actual[v.fecha] = (actual[v.fecha] || 0) + (parseFloat(v.gasto) || 0)
            if (v.producto_id) {
                allPids.add(v.producto_id)
                if (!perProduct[v.fecha]) perProduct[v.fecha] = {}
                perProduct[v.fecha][v.producto_id] = (perProduct[v.fecha][v.producto_id] || 0) + (parseFloat(v.gasto) || 0)
            }
        })
        gastoAdsPrev.forEach(v => {
            anterior[v.fecha] = (anterior[v.fecha] || 0) + (parseFloat(v.gasto) || 0)
            if (v.producto_id) {
                allPids.add(v.producto_id)
                if (!perProductPrev[v.fecha]) perProductPrev[v.fecha] = {}
                perProductPrev[v.fecha][v.producto_id] = (perProductPrev[v.fecha][v.producto_id] || 0) + (parseFloat(v.gasto) || 0)
            }
        })
        const fechasActual = Object.keys(actual).sort()
        const fechasAnterior = Object.keys(anterior).sort()
        const pids = Array.from(allPids)
        return fechasActual.map((f, i) => {
            const row = {
                dia: formatEjeX(f), fechaCompleta: formatFechaCompleta(f),
                actual: parseFloat((actual[f] || 0).toFixed(2)),
                anterior: i < fechasAnterior.length ? parseFloat((anterior[fechasAnterior[i]] || 0).toFixed(2)) : null,
            }
            const pf = i < fechasAnterior.length ? fechasAnterior[i] : null
            pids.forEach(pid => {
                if (perProduct[f]?.[pid]) row[`gasto_${pid}`] = parseFloat(perProduct[f][pid].toFixed(2))
                if (pf && perProductPrev[pf]?.[pid]) row[`gastoPrev_${pid}`] = parseFloat(perProductPrev[pf][pid].toFixed(2))
            })
            return row
        })
    }, [gastoAds, gastoAdsPrev])

    const chartEntregas = useMemo(() => {
        const porDia = {}
        entregas.forEach(v => {
            if (!porDia[v.fecha]) porDia[v.fecha] = { env: 0, ent: 0 }
            porDia[v.fecha].env += v.enviados || 0
            porDia[v.fecha].ent += v.entregados || 0
        })
        const porDiaPrev = {}
        entregasPrev.forEach(v => {
            if (!porDiaPrev[v.fecha]) porDiaPrev[v.fecha] = { env: 0, ent: 0 }
            porDiaPrev[v.fecha].env += v.enviados || 0
            porDiaPrev[v.fecha].ent += v.entregados || 0
        })
        const fechas = Object.keys(porDia).sort()
        const fechasPrev = Object.keys(porDiaPrev).sort()
        return fechas.map((f, i) => ({
            dia: formatEjeX(f), fechaCompleta: formatFechaCompleta(f),
            tasa: porDia[f].env > 0 ? parseFloat(((porDia[f].ent / porDia[f].env) * 100).toFixed(1)) : 0,
            enviados: porDia[f].env,
            entregados: porDia[f].ent,
            tasaAnterior: i < fechasPrev.length && porDiaPrev[fechasPrev[i]]?.env > 0
                ? parseFloat(((porDiaPrev[fechasPrev[i]].ent / porDiaPrev[fechasPrev[i]].env) * 100).toFixed(1))
                : null,
        }))
    }, [entregas, entregasPrev])

    // Chart variation totals
    const chartVariaciones = useMemo(() => {
        const totalVentasActual = ventas.reduce((s, v) => s + (v.pedidos_totales || 0), 0)
        const totalVentasPrev = ventasPrev.reduce((s, v) => s + (v.pedidos_totales || 0), 0)
        const totalGastoActual = gastoAds.reduce((s, v) => s + (parseFloat(v.gasto) || 0), 0)
        const totalGastoPrev = gastoAdsPrev.reduce((s, v) => s + (parseFloat(v.gasto) || 0), 0)

        const pctVentas = totalVentasPrev > 0 ? ((totalVentasActual - totalVentasPrev) / totalVentasPrev * 100) : null
        const pctGasto = totalGastoPrev > 0 ? ((totalGastoActual - totalGastoPrev) / totalGastoPrev * 100) : null

        return { pctVentas, pctGasto }
    }, [ventas, ventasPrev, gastoAds, gastoAdsPrev])

    // ==================== P&L CHART DATA ====================
    const chartPnL = useMemo(() => {
        // Resolve fulfillment rates for a given date
        const getFulForDate = (fechaStr) => {
            return costesFul.find(ff => {
                if (!ff.fecha_inicio) return false
                const end = ff.fecha_fin || '2099-12-31'
                return fechaStr >= ff.fecha_inicio && fechaStr <= end
            }) || null
        }
        // Weighted avg product cost
        const getCosteMedioUd = (productoId, fechaStr) => {
            const rel = comprasProv.filter(c => c.producto_id === productoId && (c.fecha_real_llegada || '2000-01-01') <= fechaStr)
            const totalUds = rel.reduce((s, c) => s + (Number(c.unidades) || 0), 0)
            const totalCoste = rel.reduce((s, c) => s + ((Number(c.unidades) || 0) * (Number(c.coste_unitario) || 0)), 0)
            return totalUds > 0 ? totalCoste / totalUds : 0
        }

        // Aggregate per day (filtered by product if selected)
        const fVentas = pnlFilter === 'all' ? ventas : ventas.filter(v => v.producto_id === pnlFilter)
        const fEntregas = pnlFilter === 'all' ? entregas : entregas.filter(v => v.producto_id === pnlFilter)
        const fGasto = pnlFilter === 'all' ? gastoAds : gastoAds.filter(v => v.producto_id === pnlFilter)
        const porDia = {}
        fVentas.forEach(v => {
            if (!porDia[v.fecha]) porDia[v.fecha] = { ventas: [], gastoAds: 0, enviados: 0, entregados: 0, devueltos: 0, entregas: [] }
            porDia[v.fecha].ventas.push(v)
        })
        fEntregas.forEach(v => {
            if (!porDia[v.fecha]) porDia[v.fecha] = { ventas: [], gastoAds: 0, enviados: 0, entregados: 0, devueltos: 0, entregas: [] }
            porDia[v.fecha].enviados += (v.enviados || 0)
            porDia[v.fecha].entregados += (v.entregados || 0)
            porDia[v.fecha].devueltos += (v.devueltos || 0)
            porDia[v.fecha].entregas.push(v)
        })
        fGasto.forEach(v => {
            if (!porDia[v.fecha]) porDia[v.fecha] = { ventas: [], gastoAds: 0, enviados: 0, entregados: 0, devueltos: 0, entregas: [] }
            porDia[v.fecha].gastoAds += (parseFloat(v.gasto) || 0)
        })

        return Object.keys(porDia).sort().map(f => {
            const d = porDia[f]
            // Per-day avg price from ACTIVE orders (matching facturacion logic exactly)
            const dayRevenue = d.ventas.reduce((s, v) => s + (Number(v.ingresos_brutos) || 0), 0)
            const dayActiveOrders = d.ventas.reduce((s, v) => s + (Number(v.pedidos_2x1) || 0) + (Number(v.pedidos_4x2) || 0), 0)
            const avgPrice = dayActiveOrders > 0 ? dayRevenue / dayActiveOrders : 0
            // Physical units per order: calculated directly from 2x1/4x2 counts
            const day2x1 = d.ventas.reduce((s, v) => s + (Number(v.pedidos_2x1) || 0), 0)
            const day4x2 = d.ventas.reduce((s, v) => s + (Number(v.pedidos_4x2) || 0), 0)
            const physicalUnitsPerOrder = (day2x1 + day4x2) > 0 ? (day2x1 * 2 + day4x2 * 4) / (day2x1 + day4x2) : 2

            const facturacion = d.entregados * avgPrice
            const ff = getFulForDate(f)
            const packingBase = Number(ff?.coste_packing_iva) || 0
            const udAdicional = Number(ff?.coste_unidad_adicional_iva) || 0
            const envioRate = Number(ff?.coste_envio_iva) || 0
            const codRate = Number(ff?.tarifa_cod_iva) || 0
            const devolRate = Number(ff?.coste_total_devolucion) || (Number(ff?.coste_envio_devolucion_iva) || 0) + (Number(ff?.coste_packing_devolucion_iva) || 0)
            const packingPerOrder = packingBase + Math.max(0, physicalUnitsPerOrder - 1) * udAdicional
            // Product cost
            let costePack = 0
            d.entregas.forEach(e => {
                const uds = Number(e.entregados) || 0
                costePack += uds * physicalUnitsPerOrder * getCosteMedioUd(e.producto_id, f)
            })
            const costePacking = d.enviados * packingPerOrder
            const costeEnvio = d.enviados * envioRate
            const costeCOD = d.entregados * codRate
            const costeDevolucion = d.devueltos * devolRate
            const gastosOp = costePack + costePacking + costeEnvio + costeCOD + costeDevolucion
            const beneficio = facturacion - d.gastoAds - gastosOp

            return {
                dia: formatEjeX(f), fechaCompleta: formatFechaCompleta(f),
                facturacion: parseFloat(facturacion.toFixed(2)),
                gastoMeta: parseFloat(d.gastoAds.toFixed(2)),
                fulEnvio: parseFloat(gastosOp.toFixed(2)),
                gastos: parseFloat((d.gastoAds + gastosOp).toFixed(2)),
                beneficio: parseFloat(beneficio.toFixed(2)),
            }
        })
    }, [ventas, entregas, gastoAds, costesFul, comprasProv, pnlFilter])

    // ==================== PRODUCT NAME & COLOR RESOLUTION ====================
    // Default colors based on slug (packaging-inspired)
    const SLUG_COLORS = { arrugas: '#ec4899', ojeras: '#f59e0b' }
    const FALLBACK_COLORS = ['#8b5cf6', '#10b981', '#3b82f6', '#ef4444', '#06b6d4', '#f97316']

    const { productNames, productColors } = useMemo(() => {
        const names = {}, colors = {}
        let fallbackIdx = 0
        // First: from stock_actual (has joined productos data)
        stock.forEach(s => {
            if (s.producto_id) {
                names[s.producto_id] = s.productos?.nombre || 'Sin asignar'
                colors[s.producto_id] = s.productos?.color || SLUG_COLORS[s.productos?.slug] || FALLBACK_COLORS[fallbackIdx++ % FALLBACK_COLORS.length]
            }
        })
        // Second: from productos table (covers products without stock entries)
        productos.forEach(p => {
            if (!names[p.id]) {
                names[p.id] = p.nombre
                colors[p.id] = p.color || FALLBACK_COLORS[fallbackIdx++ % FALLBACK_COLORS.length]
            }
        })
        return { productNames: names, productColors: colors }
    }, [stock, productos])

    const getProductColor = (pid) => productColors[pid] || FALLBACK_COLORS[0]

    // ==================== CPA POR PRODUCTO (gasto / pedidos) ====================
    const { chartCPA, chartROAS, chartCTR, chartProductIds } = useMemo(() => {
        // Build per-product per-day maps for CURRENT period
        const gastoMap = {}, pedidosMap = {}, ingresosMap = {}, ctrMap = {}, impresionesMap = {}, clicsMap = {}
        const allProductIds = new Set()
        const allFechas = new Set()

        gastoAds.forEach(v => {
            const f = v.fecha, pid = v.producto_id
            if (!f || !pid) return
            allProductIds.add(pid)
            allFechas.add(f)
            if (!gastoMap[f]) gastoMap[f] = {}
            gastoMap[f][pid] = (gastoMap[f][pid] || 0) + (parseFloat(v.gasto) || 0)
            if (!ctrMap[f]) ctrMap[f] = {}
            ctrMap[f][pid] = parseFloat(v.ctr) || 0
            if (!impresionesMap[f]) impresionesMap[f] = {}
            impresionesMap[f][pid] = (impresionesMap[f][pid] || 0) + (v.impresiones || 0)
            if (!clicsMap[f]) clicsMap[f] = {}
            clicsMap[f][pid] = (clicsMap[f][pid] || 0) + (v.clics || 0)
        })
        ventas.forEach(v => {
            const f = v.fecha, pid = v.producto_id
            if (!f || !pid) return
            allProductIds.add(pid)
            allFechas.add(f)
            if (!pedidosMap[f]) pedidosMap[f] = {}
            pedidosMap[f][pid] = (pedidosMap[f][pid] || 0) + (v.pedidos_totales || 0)
            if (!ingresosMap[f]) ingresosMap[f] = {}
            ingresosMap[f][pid] = (ingresosMap[f][pid] || 0) + (parseFloat(v.ingresos_brutos) || 0)
        })

        // Build PREVIOUS period maps
        const prevGastoMap = {}, prevPedidosMap = {}, prevIngresosMap = {}, prevCtrMap = {}
        gastoAdsPrev.forEach(v => {
            const f = v.fecha, pid = v.producto_id
            if (!f || !pid) return
            allProductIds.add(pid)
            if (!prevGastoMap[f]) prevGastoMap[f] = {}
            prevGastoMap[f][pid] = (prevGastoMap[f][pid] || 0) + (parseFloat(v.gasto) || 0)
            if (!prevCtrMap[f]) prevCtrMap[f] = {}
            prevCtrMap[f][pid] = parseFloat(v.ctr) || 0
        })
        ventasPrev.forEach(v => {
            const f = v.fecha, pid = v.producto_id
            if (!f || !pid) return
            if (!prevPedidosMap[f]) prevPedidosMap[f] = {}
            prevPedidosMap[f][pid] = (prevPedidosMap[f][pid] || 0) + (v.pedidos_totales || 0)
            if (!prevIngresosMap[f]) prevIngresosMap[f] = {}
            prevIngresosMap[f][pid] = (prevIngresosMap[f][pid] || 0) + (parseFloat(v.ingresos_brutos) || 0)
        })

        const pids = Array.from(allProductIds)
        const fechas = Array.from(allFechas).sort()
        const fechasPrev = Object.keys(prevGastoMap).sort()

        const cpa = fechas.map((f, idx) => {
            const row = { dia: formatEjeX(f), fechaCompleta: formatFechaCompleta(f), _fecha: f }
            const pf = idx < fechasPrev.length ? fechasPrev[idx] : null
            pids.forEach(pid => {
                const g = gastoMap[f]?.[pid] || 0, p = pedidosMap[f]?.[pid] || 0
                if (p > 0) { row[`cpa_${pid}`] = parseFloat((g / p).toFixed(2)); row[`gasto_${pid}`] = parseFloat(g.toFixed(2)); row[`pedidos_${pid}`] = p }
                if (pf) { const pg = prevGastoMap[pf]?.[pid] || 0, pp = prevPedidosMap[pf]?.[pid] || 0; if (pp > 0) row[`cpaPrev_${pid}`] = parseFloat((pg / pp).toFixed(2)) }
            })
            return row
        })

        const roas = fechas.map((f, idx) => {
            const row = { dia: formatEjeX(f), fechaCompleta: formatFechaCompleta(f), _fecha: f }
            const pf = idx < fechasPrev.length ? fechasPrev[idx] : null
            pids.forEach(pid => {
                const g = gastoMap[f]?.[pid] || 0, ing = ingresosMap[f]?.[pid] || 0
                if (g > 0) { row[`roas_${pid}`] = parseFloat((ing / g).toFixed(2)); row[`ingresos_${pid}`] = parseFloat(ing.toFixed(2)); row[`gasto_${pid}`] = parseFloat(g.toFixed(2)) }
                if (pf) { const pg = prevGastoMap[pf]?.[pid] || 0, pi = prevIngresosMap[pf]?.[pid] || 0; if (pg > 0) row[`roasPrev_${pid}`] = parseFloat((pi / pg).toFixed(2)) }
            })
            return row
        })

        const ctr = fechas.map((f, idx) => {
            const row = { dia: formatEjeX(f), fechaCompleta: formatFechaCompleta(f), _fecha: f }
            const pf = idx < fechasPrev.length ? fechasPrev[idx] : null
            pids.forEach(pid => {
                if (ctrMap[f]?.[pid] != null) { row[`ctr_${pid}`] = parseFloat((ctrMap[f][pid]).toFixed(2)); row[`impresiones_${pid}`] = impresionesMap[f]?.[pid] || 0; row[`clics_${pid}`] = clicsMap[f]?.[pid] || 0 }
                if (pf && prevCtrMap[pf]?.[pid] != null) row[`ctrPrev_${pid}`] = parseFloat((prevCtrMap[pf][pid]).toFixed(2))
            })
            return row
        })

        return { chartCPA: cpa, chartROAS: roas, chartCTR: ctr, chartProductIds: pids }
    }, [ventas, gastoAds, ventasPrev, gastoAdsPrev])

    // ==================== REAL TRANSIT CALC ====================
    const stockConTransito = useMemo(() => {
        // Sum transit units and find earliest arrival date per product
        const transitoPorProducto = {}
        const llegadaPorProducto = {}
        pedidosTransito.forEach(p => {
            if (p.producto_id) {
                transitoPorProducto[p.producto_id] = (transitoPorProducto[p.producto_id] || 0) + (p.unidades || 0)
                if (p.fecha_estimada_llegada) {
                    const prev = llegadaPorProducto[p.producto_id]
                    if (!prev || p.fecha_estimada_llegada < prev) {
                        llegadaPorProducto[p.producto_id] = p.fecha_estimada_llegada
                    }
                }
            }
        })
        return stock.map(s => {
            // Correct stock: baseline - units sold + returns since updated_at
            const baseline = s.unidades_disponibles || 0
            const updatedAt = s.updated_at ? s.updated_at.split('T')[0] : '2020-01-01'
            // Units sold since baseline (physical units: 2 for 2x1, 4 for 4x2)
            const udsVendidas = ventasStock30d
                .filter(v => v.producto_id === s.producto_id && v.fecha >= updatedAt)
                .reduce((sum, v) => sum + (v.unidades_vendidas || 0), 0)
            const devueltos = entregasStock60d
                .filter(e => e.producto_id === s.producto_id && e.fecha >= updatedAt)
                .reduce((sum, e) => sum + (e.devueltos || 0), 0)
            const correctedStock = Math.max(0, baseline - udsVendidas + devueltos)
            return {
                ...s,
                unidades_disponibles: correctedStock,
                unidades_en_transito: transitoPorProducto[s.producto_id] ?? s.unidades_en_transito ?? 0,
                llegada_estimada: llegadaPorProducto[s.producto_id] || null,
            }
        })
    }, [stock, pedidosTransito, ventasStock30d, entregasStock60d])

    // Dynamic velocity per product for stock table
    const velStockPorProducto = useMemo(() => {
        const desde = new Date()
        desde.setDate(desde.getDate() - stockVelPeriod)
        const fechaDesde = desde.toISOString().split('T')[0]
        const map = {}
        ventasStock30d.forEach(v => {
            if (v.fecha >= fechaDesde) {
                map[v.producto_id] = (map[v.producto_id] || 0) + (v.unidades_vendidas || 0)
            }
        })
        const result = {}
        Object.entries(map).forEach(([pid, total]) => {
            result[pid] = total / stockVelPeriod
        })
        return result
    }, [ventasStock30d, stockVelPeriod])

    // ==================== META BUDGET ANALYSIS ====================
    const metaStockData = useMemo(() => {
        // Per product: gasto/día (avg 7d), CPA, max budget before stock break
        const hace7d = new Date()
        hace7d.setDate(hace7d.getDate() - 7)
        const fecha7d = hace7d.toISOString().split('T')[0]

        const result = {}
        // Avg daily spend last 7d
        const spendByProduct = {}
        const ordersByProduct = {}
        const revenueByProduct = {}
        gastoAds.forEach(g => {
            if (g.fecha >= fecha7d) {
                const pid = g.producto_id
                if (!spendByProduct[pid]) spendByProduct[pid] = { total: 0, dias: new Set() }
                spendByProduct[pid].total += parseFloat(g.gasto) || 0
                spendByProduct[pid].dias.add(g.fecha)
            }
        })
        ventas.forEach(v => {
            if (v.fecha >= fecha7d) {
                const pid = v.producto_id
                if (!ordersByProduct[pid]) ordersByProduct[pid] = { total: 0, dias: new Set() }
                ordersByProduct[pid].total += (v.pedidos_totales || 0)
                ordersByProduct[pid].dias.add(v.fecha)
                revenueByProduct[pid] = (revenueByProduct[pid] || 0) + (parseFloat(v.ingresos_brutos) || 0)
            }
        })

        stockConTransito.forEach(s => {
            const pid = s.producto_id
            const spend = spendByProduct[pid]
            const orders = ordersByProduct[pid]
            const gastoMediaDia = spend ? spend.total / Math.max(spend.dias.size, 1) : 0
            const pedidosMediaDia = orders ? orders.total / Math.max(orders.dias.size, 1) : 0
            const cpa = pedidosMediaDia > 0 ? gastoMediaDia / pedidosMediaDia : 0
            const roas = spend && spend.total > 0 ? (revenueByProduct[pid] || 0) / spend.total : 0

            // Calculate max budget: how much can we spend without breaking stock before transit arrives
            const velUd = velStockPorProducto[pid] ?? 0
            const stock = s.unidades_disponibles ?? 0
            const diasHastaLlegada = s.llegada_estimada
                ? Math.max(1, Math.round((new Date(s.llegada_estimada) - new Date()) / 86400000))
                : 30 // Default 30-day horizon if no transit
            // Max velocity to stretch stock until arrival
            const velMaxParaLlegar = stock / diasHastaLlegada
            // Proportional budget: if we need to slow down, reduce budget proportionally
            let maxBudgetDia = 0
            if (velUd > 0 && gastoMediaDia > 0) {
                const ratio = velMaxParaLlegar / velUd
                maxBudgetDia = gastoMediaDia * ratio
            } else if (cpa > 0) {
                maxBudgetDia = velMaxParaLlegar * cpa
            }
            // Scale recommendation
            let escalar = 'neutral' // neutral, up, down, optimal
            if (gastoMediaDia > 0 && maxBudgetDia > 0) {
                const ratio = gastoMediaDia / maxBudgetDia
                if (ratio < 0.7) escalar = 'up'        // Can scale up
                else if (ratio <= 1.05) escalar = 'optimal' // Optimal zone
                else escalar = 'down'                    // Need to reduce
            }

            result[pid] = { gastoMediaDia, pedidosMediaDia, cpa, roas, maxBudgetDia, escalar }
        })
        return result
    }, [gastoAds, ventas, stockConTransito, velStockPorProducto])

    // ==================== DÍAS DEL PERIODO ====================
    // Nº de días incluidos en el filtro activo (para normalizar a métricas diarias)
    const diasPeriodo = useMemo(() => {
        if (!filters.fechaInicio || !filters.fechaFin) return 1
        const inicio = new Date(filters.fechaInicio + 'T00:00:00')
        const fin = new Date(filters.fechaFin + 'T00:00:00')
        const diff = Math.round((fin - inicio) / (1000 * 60 * 60 * 24)) + 1
        return Math.max(1, diff)
    }, [filters.fechaInicio, filters.fechaFin])

    // ==================== ROAS PIE DATA ====================
    // Segmento proporcional al ROAS del producto. Label = ROAS (x).
    const roasPieData = useMemo(() => {
        return (kpis.pieData || [])
            .map(d => ({
                ...d,
                value: metaStockData[d.pid]?.roas || 0,
            }))
            .filter(d => d.value > 0)
            .sort((a, b) => b.value - a.value)
    }, [kpis.pieData, metaStockData])

    // ==================== TASA ENTREGA PIE DATA ====================
    // Segmento proporcional a la tasa de entrega % (no al volumen).
    // Solo productos con >=10 enviados (muestra estadísticamente relevante).
    const tasaEntregaPieData = useMemo(() => {
        return (kpis.pieData || [])
            .filter(d => (d.enviados || 0) >= 10)
            .map(d => {
                const tasa = d.enviados > 0 ? (d.entregados / d.enviados) * 100 : 0
                return { ...d, value: tasa, tasaEntrega: tasa }
            })
            .sort((a, b) => b.value - a.value)
    }, [kpis.pieData])

    // ==================== VENTAS (€) PIE DATA ====================
    // Facturación bruta por producto
    const ventasPieData = useMemo(() => {
        return (kpis.pieData || [])
            .map(d => ({ ...d, value: d.ingresos || 0 }))
            .filter(d => d.value > 0)
            .sort((a, b) => b.value - a.value)
    }, [kpis.pieData])

    // ==================== GASTO META DIARIO (€/día) PIE DATA ====================
    // Gasto medio diario por producto en el periodo seleccionado.
    const gastoPieData = useMemo(() => {
        return (kpis.pieData || [])
            .map(d => ({ ...d, value: (d.gasto || 0) / diasPeriodo, gastoTotal: d.gasto || 0 }))
            .filter(d => d.value > 0)
            .sort((a, b) => b.value - a.value)
    }, [kpis.pieData, diasPeriodo])

    // ==================== CPA PIE DATA ====================
    // Segmento proporcional al CPA del producto. Cuanto más bajo, mejor.
    const cpaPieData = useMemo(() => {
        return (kpis.pieData || [])
            .map(d => ({ ...d, value: d.cpa || 0, cpaValor: d.cpa || 0 }))
            .filter(d => d.value > 0)
            .sort((a, b) => b.value - a.value)
    }, [kpis.pieData])

    // ==================== PEDIDOS PIE DATA ====================
    // Número de pedidos por producto
    const pedidosPieData = useMemo(() => {
        return (kpis.pieData || [])
            .map(d => ({ ...d, value: d.pedidos || 0 }))
            .filter(d => d.value > 0)
            .sort((a, b) => b.value - a.value)
    }, [kpis.pieData])

    // ==================== CLICS META PIE DATA ====================
    // Share de clics en Meta Ads por producto (magnitud pura).
    const clicsPieData = useMemo(() => {
        return (kpis.pieData || [])
            .map(d => ({ ...d, value: d.clics || 0 }))
            .filter(d => d.value > 0)
            .sort((a, b) => b.value - a.value)
    }, [kpis.pieData])

    // ==================== ALERTS ====================

    const alertas = useMemo(() => {
        const items = []
        stockConTransito.forEach(s => {
            const dias = s.dias_stock_restante
            const nombre = s.productos?.nombre || 'Producto'
            const velocidad = s.velocidad_venta_diaria ? Number(s.velocidad_venta_diaria) : 0
            const disponible = s.unidades_disponibles ?? 0
            const transito = s.unidades_en_transito ?? 0
            if (dias !== null && dias < 20) {
                const esCritico = dias < 10
                const unidadesNecesarias = Math.ceil(velocidad * 30) - disponible - transito
                const proveedorInfo = proveedores.length > 0
                    ? proveedores.map(p => `${p.nombre} (${p.pais}, ~${p.tiempo_envio_dias || '?'}d)`).join(' · ')
                    : null
                items.push({
                    icono: esCritico ? '🔴' : '🟡',
                    titulo: esCritico ? `Stock CRÍTICO: ${nombre}` : `Stock bajo: ${nombre}`,
                    descripcion: `${disponible} ud disponibles, ${transito} en tránsito. A ${velocidad.toFixed(1)} ud/día, quedan ~${dias} días.`,
                    recomendacion: unidadesNecesarias > 0
                        ? `Pedir ~${unidadesNecesarias} ud para cubrir 30d.${proveedorInfo ? ` Proveedores: ${proveedorInfo}` : ''}`
                        : 'Stock en tránsito debería cubrir la demanda.',
                    borderColor: esCritico ? '#ef4444' : '#f59e0b',
                })
            }
        })
        const ultimos7 = gastoAds.slice(-7)
        const ventas7 = ventas.slice(-7)
        if (ultimos7.length > 0 && ventas7.length > 0) {
            const g7 = ultimos7.reduce((s, v) => s + (parseFloat(v.gasto) || 0), 0)
            const p7 = ventas7.reduce((s, v) => s + (v.pedidos_totales || 0), 0)
            const cpa7 = p7 > 0 ? g7 / p7 : 0
            if (cpa7 > 0 && kpis.cpa > cpa7 * 1.3) {
                items.push({
                    icono: '📈', titulo: 'CPA disparado',
                    descripcion: `CPA: ${kpis.cpa.toFixed(2)}€ vs media 7d: ${cpa7.toFixed(2)}€ (+${(((kpis.cpa / cpa7) - 1) * 100).toFixed(0)}%).`,
                    recomendacion: 'Revisar campañas de Meta Ads. Pausar las de peor rendimiento.',
                    borderColor: '#f59e0b',
                })
            }
        }
        if (kpis.tasaEntrega > 0 && kpis.tasaEntrega < 70) {
            items.push({
                icono: '📦', titulo: 'Tasa de entrega baja',
                descripcion: `Solo ${kpis.tasaEntrega.toFixed(1)}% de envíos entregados.`,
                recomendacion: 'Revisar con fulfillment. Verificar direcciones.',
                borderColor: '#ef4444',
            })
        }
        return items
    }, [stockConTransito, proveedores, gastoAds, ventas, kpis])

    // ==================== RENDER HELPERS ====================

    const stockColor = (dias) => {
        if (dias === null || dias === undefined) return 'var(--text-muted)'
        if (dias < 10) return '#ef4444'
        if (dias < 20) return '#f59e0b'
        return '#10b981'
    }

    const stockBadge = (dias) => {
        if (dias === null || dias === undefined) return { text: 'Sin datos', bg: 'var(--bg-hover)', color: 'var(--text-muted)' }
        if (dias < 10) return { text: 'Crítico', bg: '#fef2f2', color: '#dc2626' }
        if (dias < 20) return { text: 'Bajo', bg: '#fffbeb', color: '#d97706' }
        return { text: 'OK', bg: '#f0fdf4', color: '#16a34a' }
    }

    const VariacionBadge = ({ valor, invertido = false }) => {
        if (valor === null || valor === undefined) return <span className="text-xs" style={{ color: 'var(--text-muted)' }}>—</span>
        const positive = invertido ? valor <= 0 : valor >= 0
        return (
            <span className="text-xs font-semibold" style={{ color: positive ? '#10b981' : '#ef4444' }}>
                {valor > 0 ? '↑' : '↓'} {Math.abs(valor).toFixed(1)}%
            </span>
        )
    }

    const CustomTooltip = ({ active, payload, label }) => {
        if (active && payload && payload.length) {
            const fechaCompleta = payload[0]?.payload?.fechaCompleta || label
            return (
                <div className="rounded-lg p-2.5 text-xs shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)' }}>
                    <p className="mb-1.5 font-semibold" style={{ color: 'var(--text-primary)' }}>{fechaCompleta}</p>
                    {payload.map((p, i) => (
                        <p key={i} className="flex items-center gap-1.5" style={{ color: p.color }}>
                            <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: p.color }} />
                            {p.name}: <strong>{typeof p.value === 'number' ? p.value.toLocaleString('es-ES') : p.value}</strong>
                        </p>
                    ))}
                </div>
            )
        }
        return null
    }

    // Pie chart custom label
    const renderPieLabel = ({ name, percent }) => {
        if (percent < 0.05) return null
        return `${name} ${(percent * 100).toFixed(0)}%`
    }

    // Helper: renderiza una fila de cards (donuts o barras horizontales)
    const renderDonutRow = (donuts, titulo, gridCols = 4) => {
        const gridClass = gridCols === 3
            ? 'grid grid-cols-1 md:grid-cols-3 gap-4'
            : 'grid grid-cols-2 md:grid-cols-4 gap-4'
        return (
        <div>
            {titulo && (
                <p className="text-[10px] font-semibold uppercase tracking-[0.15em] mb-2" style={{ color: 'var(--text-muted)' }}>
                    {titulo}
                </p>
            )}
            <div className={gridClass}>
                {donuts.map((donut, dIdx) => {
                    const totalValue = donut.data.reduce((s, d) => s + (d.value || 0), 0)
                    const hero = donut.heroFormat(donut.data)

                    // ==== BARRAS HORIZONTALES ====
                    if (donut.type === 'bars') {
                        return (
                            <div key={dIdx} className="card p-3 flex flex-col min-w-0">
                                <div className="flex items-center justify-between mb-1">
                                    <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                        <span className="mr-1">{donut.icon}</span>{donut.label}
                                    </p>
                                    <VariacionBadge valor={donut.variation} invertido={donut.invertido} />
                                </div>
                                <div className="flex items-baseline gap-1.5 mb-3">
                                    <span className="text-2xl font-bold leading-none" style={{ color: 'var(--text-primary)' }}>{hero.main}</span>
                                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{hero.sub}</span>
                                </div>
                                <div className="flex-1 space-y-3 mt-1">
                                    {donut.data.length === 0 && (
                                        <div className="flex items-center justify-center h-24 text-xs" style={{ color: 'var(--text-muted)' }}>
                                            Sin datos
                                        </div>
                                    )}
                                    {donut.data.slice(0, 6).map(d => {
                                        const color = getProductColor(d.pid)
                                        const valor = donut.barValue ? donut.barValue(d) : (d.value || 0)
                                        const maxPct = donut.barMax || 100
                                        return (
                                            <div key={d.pid}>
                                                <div className="flex justify-between items-baseline mb-1 gap-2">
                                                    <span className="text-[13px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{d.name}</span>
                                                    <span className="text-[13px] font-bold flex-shrink-0" style={{ color }}>{donut.fmtValue(valor, d)}</span>
                                                </div>
                                                <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-color)' }}>
                                                    <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, (valor / maxPct) * 100)}%`, backgroundColor: color }} />
                                                </div>
                                                {donut.renderBarFooter && (
                                                    <div className="flex justify-between mt-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                        {donut.renderBarFooter(d)}
                                                    </div>
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>
                            </div>
                        )
                    }

                    // ==== DONUT (default) ====
                    return (
                        <div key={dIdx} className="card p-3 flex flex-col min-w-0">
                            {/* Header: icono + label + variación vs periodo anterior */}
                            <div className="flex items-center justify-between mb-1">
                                <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                    <span className="mr-1">{donut.icon}</span>{donut.label}
                                </p>
                                <VariacionBadge valor={donut.variation} invertido={donut.invertido} />
                            </div>

                            {/* Hero value + sublabel en línea */}
                            <div className="flex items-baseline gap-1.5 mb-1">
                                <span className="text-2xl font-bold leading-none" style={{ color: 'var(--text-primary)' }}>{hero.main}</span>
                                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{hero.sub}</span>
                            </div>

                            {/* Donut */}
                            <div className="w-full" style={{ height: 180 }}>
                                {donut.data.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <PieChart margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
                                            <Pie data={donut.data} cx="50%" cy="50%" innerRadius="52%" outerRadius="96%" paddingAngle={3} dataKey="value"
                                                labelLine={false}
                                                label={({ cx, cy, midAngle, innerRadius, outerRadius, percent, payload, value }) => {
                                                    if (percent < 0.07) return null
                                                    const RADIAN = Math.PI / 180
                                                    const r = (innerRadius + outerRadius) / 2
                                                    const x = cx + r * Math.cos(-midAngle * RADIAN)
                                                    const y = cy + r * Math.sin(-midAngle * RADIAN)
                                                    return (
                                                        <text x={x} y={y} fill="#fff" textAnchor="middle" dominantBaseline="central" fontSize={14} fontWeight={700}>
                                                            {donut.fmtPieLabel({ percent, payload, value })}
                                                        </text>
                                                    )
                                                }}>
                                                {donut.data.map((d, idx) => (
                                                    <Cell key={idx} fill={getProductColor(d.pid)} />
                                                ))}
                                            </Pie>
                                            <Tooltip content={({ active, payload }) => {
                                                if (active && payload && payload.length) {
                                                    const p = payload[0]
                                                    const pct = totalValue > 0 ? (p.value / totalValue * 100).toFixed(1) : '0'
                                                    return (
                                                        <div className="rounded-lg p-2 text-xs shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)' }}>
                                                            <p className="font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                                                                <span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ backgroundColor: p.payload.fill }} />
                                                                {p.name}
                                                            </p>
                                                            <div className="flex justify-between gap-3">
                                                                <span style={{ color: 'var(--text-muted)' }}>Valor</span>
                                                                <strong style={{ color: p.payload.fill }}>{donut.fmtValue(p.value, p.payload)}</strong>
                                                            </div>
                                                            <div className="flex justify-between gap-3">
                                                                <span style={{ color: 'var(--text-muted)' }}>Share</span>
                                                                <strong style={{ color: 'var(--text-primary)' }}>{pct}%</strong>
                                                            </div>
                                                        </div>
                                                    )
                                                }
                                                return null
                                            }} />
                                        </PieChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="flex items-center justify-center h-full text-xs text-center" style={{ color: 'var(--text-muted)' }}>
                                        Sin datos
                                    </div>
                                )}
                            </div>

                            {/* Leyenda: producto + valor + % */}
                            {donut.data.length > 0 && (
                                <div className="mt-3 pt-3 border-t space-y-1.5" style={{ borderColor: 'var(--border-color)' }}>
                                    {donut.data.slice(0, 4).map((d, idx) => {
                                        const pct = totalValue > 0 ? (d.value / totalValue * 100) : 0
                                        const isTop = idx === 0
                                        return (
                                            <div key={d.pid || idx} className="flex items-center justify-between gap-2 min-w-0">
                                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                                    <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: getProductColor(d.pid) }} />
                                                    <span className="text-[13px] truncate" style={{ color: 'var(--text-primary)', fontWeight: isTop ? 700 : 500 }}>
                                                        {d.name}
                                                    </span>
                                                </div>
                                                <div className="flex items-baseline gap-1.5 flex-shrink-0">
                                                    <span className="text-[13px] font-bold" style={{ color: getProductColor(d.pid) }}>
                                                        {donut.fmtValue(d.value, d)}
                                                    </span>
                                                    <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                                                        {pct.toFixed(0)}%
                                                    </span>
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>
        </div>
        )
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                    <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    <span>Cargando dashboard...</span>
                </div>
            </div>
        )
    }

    return (
        <div className="space-y-5">
            {/* Título + Selector de producto */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
                <div>
                    <h1 className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>Dashboard</h1>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        {filters.fechaInicio} — {filters.fechaFin}
                    </p>
                </div>
                <ProductSelector
                    productos={productos}
                    value={filters.productoId || ''}
                    onChange={(val) => updateFilter?.('productoId', val)}
                />
            </div>

            {/* ==================== ROW: Donuts VOLUMEN (magnitudes) ==================== */}
            {kpis.pieData.length > 0 && renderDonutRow([
                {
                    label: 'Pedidos',
                    icon: '📦',
                    data: pedidosPieData,
                    fmtValue: (v) => `${v.toLocaleString('es-ES')}`,
                    fmtPieLabel: ({ value }) => value >= 1000 ? `${(value / 1000).toFixed(1)}k` : `${value}`,
                    heroFormat: (data) => {
                        const total = data.reduce((s, d) => s + d.value, 0)
                        return { main: total.toLocaleString('es-ES'), sub: 'pedidos totales' }
                    },
                    variation: kpis.varPedidos,
                    invertido: false,
                },
                {
                    label: 'Ventas',
                    icon: '💶',
                    data: ventasPieData,
                    fmtValue: (v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k€` : `${Math.round(v)}€`,
                    fmtPieLabel: ({ value }) => value >= 1000 ? `${(value / 1000).toFixed(1)}k` : `${Math.round(value)}`,
                    heroFormat: (data) => {
                        const total = data.reduce((s, d) => s + d.value, 0)
                        const main = total >= 1000 ? `${(total / 1000).toFixed(1)}k€` : `${Math.round(total)}€`
                        return { main, sub: 'facturado total' }
                    },
                    variation: kpis.varVentas,
                    invertido: false,
                },
                {
                    label: 'Gasto Meta diario',
                    icon: '💸',
                    data: gastoPieData,
                    fmtValue: (v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k€/d` : `${v.toFixed(v < 10 ? 2 : 0)}€/d`,
                    fmtPieLabel: ({ value }) => value >= 1000 ? `${(value / 1000).toFixed(1)}k€` : `${value.toFixed(value < 10 ? 1 : 0)}€`,
                    heroFormat: (data) => {
                        const totalDiario = data.reduce((s, d) => s + d.value, 0)
                        const main = totalDiario >= 1000 ? `${(totalDiario / 1000).toFixed(1)}k€` : `${totalDiario.toFixed(totalDiario < 10 ? 2 : 0)}€`
                        return { main, sub: `gasto medio / día (${diasPeriodo}d)` }
                    },
                    variation: kpis.varGasto,
                    invertido: false,
                },
                {
                    label: 'Clics Meta',
                    icon: '🖱️',
                    data: clicsPieData,
                    fmtValue: (v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v).toLocaleString('es-ES')}`,
                    fmtPieLabel: ({ value }) => value >= 1000 ? `${(value / 1000).toFixed(1)}k` : `${Math.round(value)}`,
                    heroFormat: (data) => {
                        const total = data.reduce((s, d) => s + d.value, 0)
                        const main = total >= 1000 ? `${(total / 1000).toFixed(1)}k` : total.toLocaleString('es-ES')
                        return { main, sub: 'clics totales' }
                    },
                    variation: null,
                    invertido: false,
                },
            ], '📊 Volumen — ¿cuánto hay?')}

            {/* ==================== ROW: Pedidos/P&L + CPA por producto ==================== */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card p-4 flex flex-col">
                <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                        {/* Tab toggle */}
                        <div className="flex rounded-lg overflow-hidden border" style={{ borderColor: 'var(--border-color)' }}>
                            <button className="text-[11px] font-semibold px-3 py-1 transition-all"
                                style={{ backgroundColor: chartMode === 'pedidos' ? 'var(--color-primary-500)' : 'transparent', color: chartMode === 'pedidos' ? '#fff' : 'var(--text-muted)' }}
                                onClick={() => setChartMode('pedidos')}>📦 Pedidos</button>
                            <button className="text-[11px] font-semibold px-3 py-1 transition-all"
                                style={{ backgroundColor: chartMode === 'pnl' ? 'var(--color-primary-500)' : 'transparent', color: chartMode === 'pnl' ? '#fff' : 'var(--text-muted)' }}
                                onClick={() => setChartMode('pnl')}>💰 P&L</button>
                        </div>
                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{filters.fechaInicio && filters.fechaFin ? `${formatEjeX(filters.fechaInicio)} — ${formatEjeX(filters.fechaFin)}` : ''}</span>
                    </div>
                    {chartMode === 'pedidos' && chartVariaciones.pctVentas !== null && (
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full"
                            style={{
                                backgroundColor: chartVariaciones.pctVentas >= 0 ? '#f0fdf4' : '#fef2f2',
                                color: chartVariaciones.pctVentas >= 0 ? '#16a34a' : '#dc2626',
                            }}>
                            {chartVariaciones.pctVentas >= 0 ? '↑' : '↓'} {Math.abs(chartVariaciones.pctVentas).toFixed(1)}% vs anterior
                        </span>
                    )}
                    {chartMode === 'pnl' && (() => {
                        const totalFact = chartPnL.reduce((s, d) => s + d.facturacion, 0)
                        const totalBen = chartPnL.reduce((s, d) => s + d.beneficio, 0)
                        const pctMargen = totalFact > 0 ? (totalBen / totalFact * 100) : 0
                        return totalFact > 0 ? (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full"
                                style={{
                                    backgroundColor: totalBen >= 0 ? '#f0fdf4' : '#fef2f2',
                                    color: totalBen >= 0 ? '#16a34a' : '#dc2626',
                                }}>
                                {totalBen >= 0 ? '↑' : '↓'} {pctMargen.toFixed(1)}% margen
                            </span>
                        ) : null
                    })()}
                </div>
                {/* Product filter — shared */}
                <div className="flex gap-1 mb-2 flex-wrap">
                    {chartMode === 'pedidos' ? (
                        <>
                            <button className="text-[10px] px-2 py-0.5 rounded-full font-semibold transition-all"
                                style={{ backgroundColor: pedidosFilter === 'all' ? 'var(--color-primary-500)' : 'transparent', color: pedidosFilter === 'all' ? '#fff' : 'var(--text-muted)', border: `1px solid ${pedidosFilter === 'all' ? 'var(--color-primary-500)' : 'var(--border-color)'}` }}
                                onClick={() => setPedidosFilter('all')}>Todos</button>
                            {chartProductIds.map(pid => (
                                <button key={pid} className="text-[10px] px-2 py-0.5 rounded-full font-semibold transition-all flex items-center gap-1"
                                    style={{ backgroundColor: pedidosFilter === pid ? getProductColor(pid) + '22' : 'transparent', color: pedidosFilter === pid ? getProductColor(pid) : 'var(--text-muted)', border: `1px solid ${pedidosFilter === pid ? getProductColor(pid) : 'var(--border-color)'}` }}
                                    onClick={() => setPedidosFilter(pid)}>
                                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getProductColor(pid) }} />
                                    {productNames[pid] || 'Sin asignar'}
                                </button>
                            ))}
                        </>
                    ) : (
                        <>
                            <button className="text-[10px] px-2 py-0.5 rounded-full font-semibold transition-all"
                                style={{ backgroundColor: pnlFilter === 'all' ? 'var(--color-primary-500)' : 'transparent', color: pnlFilter === 'all' ? '#fff' : 'var(--text-muted)', border: `1px solid ${pnlFilter === 'all' ? 'var(--color-primary-500)' : 'var(--border-color)'}` }}
                                onClick={() => setPnlFilter('all')}>Todos</button>
                            {chartProductIds.map(pid => (
                                <button key={pid} className="text-[10px] px-2 py-0.5 rounded-full font-semibold transition-all flex items-center gap-1"
                                    style={{ backgroundColor: pnlFilter === pid ? getProductColor(pid) + '22' : 'transparent', color: pnlFilter === pid ? getProductColor(pid) : 'var(--text-muted)', border: `1px solid ${pnlFilter === pid ? getProductColor(pid) : 'var(--border-color)'}` }}
                                    onClick={() => setPnlFilter(pid)}>
                                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getProductColor(pid) }} />
                                    {productNames[pid] || 'Sin asignar'}
                                </button>
                            ))}
                        </>
                    )}
                </div>

                {/* ===== PEDIDOS CHART ===== */}
                {chartMode === 'pedidos' && (
                    <>
                        <div className="flex-1" style={{ minHeight: 240 }}>
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={chartPedidos}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                    <XAxis dataKey="dia" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                                    <YAxis tick={{ fontSize: 10, fill: 'var(--text-muted)' }} width={30} />
                                    <Tooltip content={({ active, payload }) => {
                                        if (active && payload && payload.length) {
                                            const d = payload[0]?.payload
                                            return (
                                                <div className="rounded-lg p-3 text-xs shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', minWidth: 180 }}>
                                                    <p className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{d.fechaCompleta}</p>
                                                    <div className="space-y-1">
                                                        <div className="flex justify-between gap-4"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#3b82f6' }} />Total</span><strong style={{ color: 'var(--text-primary)' }}>{d.total}</strong></div>
                                                        <div className="flex justify-between gap-4"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#f59e0b' }} />Enviados</span><strong style={{ color: 'var(--text-primary)' }}>{d.enviados}</strong></div>
                                                        <div className="flex justify-between gap-4"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#94a3b8' }} />Pendientes</span><strong style={{ color: 'var(--text-secondary)' }}>{d.pendientes}</strong></div>
                                                        <div className="flex justify-between gap-4"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#ef4444' }} />Devueltos</span><strong style={{ color: '#ef4444' }}>{d.devueltos}</strong></div>
                                                        <div className="flex justify-between gap-4"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#10b981' }} />Entregados</span><strong style={{ color: '#10b981' }}>{d.entregados}</strong></div>
                                                        <div className="border-t pt-1 mt-1 flex justify-between gap-4" style={{ borderColor: 'var(--border-light)' }}>
                                                            <span style={{ color: 'var(--text-muted)' }}>Tasa entrega</span>
                                                            <strong style={{ color: d.tasaEntrega >= 80 ? '#10b981' : d.tasaEntrega >= 70 ? 'var(--text-primary)' : '#ef4444' }}>{d.tasaEntrega}%</strong>
                                                        </div>
                                                    </div>
                                                </div>
                                            )
                                        }
                                        return null
                                    }} />
                                    <Line type="monotone" dataKey="total" name="Total" stroke="#3b82f6" strokeWidth={2.5} dot={false} />
                                    <Line type="monotone" dataKey="enviados" name="Enviados" stroke="#f59e0b" strokeWidth={1.5} dot={false} />
                                    <Line type="monotone" dataKey="pendientes" name="Pendientes" stroke="#94a3b8" strokeWidth={1} strokeDasharray="3 3" dot={false} />
                                    <Line type="monotone" dataKey="devueltos" name="Devueltos" stroke="#ef4444" strokeWidth={1.5} strokeDasharray="4 4" dot={false} />
                                    <Line type="monotone" dataKey="entregados" name="Entregados" stroke="#10b981" strokeWidth={1.5} dot={false} />
                                </LineChart>
                            </ResponsiveContainer>
                        </div>
                        {(() => {
                            const tTotal = chartPedidos.reduce((s, d) => s + d.total, 0)
                            const tEnviados = chartPedidos.reduce((s, d) => s + d.enviados, 0)
                            const tPendientes = chartPedidos.reduce((s, d) => s + d.pendientes, 0)
                            const tDevueltos = chartPedidos.reduce((s, d) => s + d.devueltos, 0)
                            const tEntregados = chartPedidos.reduce((s, d) => s + d.entregados, 0)
                            const pctEnv = tTotal > 0 ? (tEnviados / tTotal * 100).toFixed(1) : '0'
                            const pctPend = tEnviados > 0 ? (tPendientes / tEnviados * 100).toFixed(1) : '0'
                            const pctDev = tEnviados > 0 ? (tDevueltos / tEnviados * 100).toFixed(1) : '0'
                            const pctEnt = tEnviados > 0 ? (tEntregados / tEnviados * 100).toFixed(1) : '0'
                            const items = [
                                { label: 'Total', value: tTotal.toLocaleString('es-ES'), pct: null, color: '#3b82f6' },
                                { label: 'Enviados', value: tEnviados.toLocaleString('es-ES'), pct: pctEnv, color: '#f59e0b' },
                                { label: 'Pendientes', value: tPendientes.toLocaleString('es-ES'), pct: pctPend, color: '#94a3b8' },
                                { label: 'Devueltos', value: tDevueltos.toLocaleString('es-ES'), pct: pctDev, color: '#ef4444' },
                                { label: 'Entregados', value: tEntregados.toLocaleString('es-ES'), pct: pctEnt, color: '#10b981' },
                            ]
                            return (
                                <div className="flex justify-around gap-2 mt-3 flex-wrap">
                                    {items.map(it => (
                                        <div key={it.label} className="flex flex-col items-center">
                                            <span className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: it.color }} />{it.label}
                                            </span>
                                            <span className="text-xs font-bold" style={{ color: it.color }}>
                                                {it.value}{it.pct !== null ? <span className="font-normal text-[10px]" style={{ color: 'var(--text-muted)' }}> ({it.pct}%)</span> : null}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )
                        })()}
                    </>
                )}

                {/* ===== P&L CHART ===== */}
                {chartMode === 'pnl' && (
                    <>
                        <div className="flex-1" style={{ minHeight: 240 }}>
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={chartPnL}>
                                    <defs>
                                        <linearGradient id="colorFact" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.15} />
                                            <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                                        </linearGradient>
                                        <linearGradient id="colorBenef" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#10b981" stopOpacity={0.15} />
                                            <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                    <XAxis dataKey="dia" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                                    <YAxis tick={{ fontSize: 10, fill: 'var(--text-muted)' }} width={45}
                                        tickFormatter={v => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(0)} />
                                    <Tooltip content={({ active, payload }) => {
                                        if (active && payload && payload.length) {
                                            const d = payload[0]?.payload
                                            const fmt = v => v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '€'
                                            return (
                                                <div className="rounded-lg p-3 text-xs shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', minWidth: 200 }}>
                                                    <p className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{d.fechaCompleta}</p>
                                                    <div className="space-y-1">
                                                        <div className="flex justify-between gap-4"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#3b82f6' }} />Facturación</span><strong style={{ color: '#3b82f6' }}>{fmt(d.facturacion)}</strong></div>
                                                        <div className="flex justify-between gap-4"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#ef4444' }} />Gasto Meta</span><strong style={{ color: '#ef4444' }}>{fmt(d.gastoMeta)}</strong></div>
                                                        <div className="flex justify-between gap-4"><span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#f59e0b' }} />Ful + Envío</span><strong style={{ color: '#f59e0b' }}>{fmt(d.fulEnvio)}</strong></div>
                                                        <div className="border-t pt-1 mt-1 flex justify-between gap-4" style={{ borderColor: 'var(--border-light)' }}>
                                                            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#10b981' }} />Beneficio</span>
                                                            <strong style={{ color: d.beneficio >= 0 ? '#10b981' : '#ef4444' }}>{fmt(d.beneficio)}</strong>
                                                        </div>
                                                    </div>
                                                </div>
                                            )
                                        }
                                        return null
                                    }} />
                                    <Area type="monotone" dataKey="facturacion" name="Facturación" stroke="#3b82f6" fill="url(#colorFact)" strokeWidth={2} />
                                    <Line type="monotone" dataKey="gastoMeta" name="Gasto Meta" stroke="#ef4444" strokeWidth={1.5} dot={false} />
                                    <Line type="monotone" dataKey="fulEnvio" name="Ful + Envío" stroke="#f59e0b" strokeWidth={1.5} dot={false} />
                                    <Area type="monotone" dataKey="beneficio" name="Beneficio" stroke="#10b981" fill="url(#colorBenef)" strokeWidth={2} />
                                    <ReferenceLine y={0} stroke="var(--text-muted)" strokeDasharray="3 3" />
                                </AreaChart>
                            </ResponsiveContainer>
                        </div>
                        {(() => {
                            const tFact = chartPnL.reduce((s, d) => s + d.facturacion, 0)
                            const tMeta = chartPnL.reduce((s, d) => s + d.gastoMeta, 0)
                            const tFul = chartPnL.reduce((s, d) => s + d.fulEnvio, 0)
                            const tBenef = chartPnL.reduce((s, d) => s + d.beneficio, 0)
                            const fmt = v => v.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + '€'
                            const pct = v => tFact > 0 ? (v / tFact * 100).toFixed(1) : '0'
                            const items = [
                                { label: 'Facturación', value: fmt(tFact), pct: null, color: '#3b82f6' },
                                { label: 'Gasto Meta', value: fmt(tMeta), pct: pct(tMeta), color: '#ef4444' },
                                { label: 'Ful + Envío', value: fmt(tFul), pct: pct(tFul), color: '#f59e0b' },
                                { label: 'Beneficio', value: fmt(tBenef), pct: pct(tBenef), color: '#10b981' },
                            ]
                            return (
                                <div className="flex justify-around gap-2 mt-3 flex-wrap">
                                    {items.map(it => (
                                        <div key={it.label} className="flex flex-col items-center">
                                            <span className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: it.color }} />{it.label}
                                            </span>
                                            <span className="text-xs font-bold" style={{ color: it.color }}>
                                                {it.value}{it.pct !== null ? <span className="font-normal text-[10px]" style={{ color: 'var(--text-muted)' }}> ({it.pct}%)</span> : null}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )
                        })()}
                    </>
                )}
            </div>

                {/* CPA por producto — with product filter */}
                <div className="card p-4 flex flex-col">
                    <div className="flex items-start justify-between mb-3">
                        <div>
                            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>🎯 CPA por producto</h3>
                            <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>Coste por adquisición — Gasto / Pedidos</p>
                        </div>
                        {/* Average CPA badge */}
                        {(() => {
                            const pidsToShow = cpaFilter === 'all' ? chartProductIds : [cpaFilter]
                            let totalG = 0, totalP = 0
                            chartCPA.forEach(d => pidsToShow.forEach(pid => { totalG += d[`gasto_${pid}`] || 0; totalP += d[`pedidos_${pid}`] || 0 }))
                            const avg = totalP > 0 ? totalG / totalP : 0
                            return avg > 0 ? (
                                <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--color-primary-500)22', color: 'var(--color-primary-500)' }}>
                                    Media: {avg.toFixed(2)}€
                                </span>
                            ) : null
                        })()}
                    </div>
                    {/* Product filter tabs */}
                    <div className="flex gap-1 mb-3 flex-wrap">
                        <button
                            className="text-[10px] px-2.5 py-1 rounded-full font-semibold transition-all"
                            style={{
                                backgroundColor: cpaFilter === 'all' ? 'var(--color-primary-500)' : 'transparent',
                                color: cpaFilter === 'all' ? '#fff' : 'var(--text-muted)',
                                border: `1px solid ${cpaFilter === 'all' ? 'var(--color-primary-500)' : 'var(--border-color)'}`,
                            }}
                            onClick={() => setCpaFilter('all')}
                        >Todos</button>
                        {chartProductIds.map(pid => (
                            <button key={pid}
                                className="text-[10px] px-2.5 py-1 rounded-full font-semibold transition-all flex items-center gap-1"
                                style={{
                                    backgroundColor: cpaFilter === pid ? getProductColor(pid) + '22' : 'transparent',
                                    color: cpaFilter === pid ? getProductColor(pid) : 'var(--text-muted)',
                                    border: `1px solid ${cpaFilter === pid ? getProductColor(pid) : 'var(--border-color)'}`,
                                }}
                                onClick={() => setCpaFilter(pid)}
                            >
                                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getProductColor(pid) }} />
                                {productNames[pid] || 'Sin asignar'}
                            </button>
                        ))}
                    </div>
                    <div className="flex-1" style={{ minHeight: 280 }}>
                        {chartCPA.length > 0 ? (
                            <ResponsiveContainer width="100%" height="100%">
                                {cpaFilter === 'all' ? (
                                    <LineChart data={chartCPA}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                        <XAxis dataKey="dia" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                                        <YAxis tick={{ fontSize: 10, fill: 'var(--text-muted)' }} width={40} tickFormatter={v => `${v}€`} />
                                        <Tooltip content={({ active, payload }) => {
                                            if (active && payload && payload.length) {
                                                const d = payload[0]?.payload
                                                return (
                                                    <div className="rounded-lg p-3 text-xs shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', minWidth: 200 }}>
                                                        <p className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{d.fechaCompleta}</p>
                                                        <div className="space-y-1.5">
                                                            {chartProductIds.map(pid => {
                                                                const cpaVal = d[`cpa_${pid}`]
                                                                if (cpaVal == null) return null
                                                                return (
                                                                    <div key={pid} className="flex justify-between gap-4">
                                                                        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: getProductColor(pid) }} />{productNames[pid]}</span>
                                                                        <strong style={{ color: 'var(--text-primary)' }}>{cpaVal.toFixed(2)}€</strong>
                                                                    </div>
                                                                )
                                                            })}
                                                        </div>
                                                    </div>
                                                )
                                            }
                                            return null
                                        }} />
                                        <Legend wrapperStyle={{ fontSize: 10 }} />
                                        {chartProductIds.map(pid => (
                                            <Line key={pid} type="monotone" dataKey={`cpa_${pid}`} name={productNames[pid] || 'Sin asignar'}
                                                stroke={getProductColor(pid)} strokeWidth={2.5} dot={false} connectNulls />
                                        ))}
                                    </LineChart>
                                ) : (
                                    <AreaChart data={chartCPA}>
                                        <defs>
                                            <linearGradient id={`cpaGrad_${cpaFilter}`} x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor={getProductColor(cpaFilter)} stopOpacity={0.25} />
                                                <stop offset="95%" stopColor={getProductColor(cpaFilter)} stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                        <XAxis dataKey="dia" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                                        <YAxis tick={{ fontSize: 10, fill: 'var(--text-muted)' }} width={40} tickFormatter={v => `${v}€`}
                                            allowDataOverflow={true} domain={[0, 12]} />
                                        <Tooltip content={({ active, payload }) => {
                                            if (active && payload && payload.length) {
                                                const d = payload[0]?.payload
                                                const cpaVal = d[`cpa_${cpaFilter}`]
                                                const cpaPrev = d[`cpaPrev_${cpaFilter}`]
                                                const gasto = d[`gasto_${cpaFilter}`]
                                                const pedidos = d[`pedidos_${cpaFilter}`]
                                                return (
                                                    <div className="rounded-lg p-3 text-xs shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', minWidth: 200 }}>
                                                        <p className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{d.fechaCompleta}</p>
                                                        <div className="space-y-1.5">
                                                            <div className="flex justify-between gap-4">
                                                                <span className="flex items-center gap-1.5">
                                                                    <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: getProductColor(cpaFilter) }} />
                                                                    CPA actual
                                                                </span>
                                                                <strong style={{ color: 'var(--text-primary)' }}>{cpaVal != null ? `${cpaVal.toFixed(2)}€` : '—'}</strong>
                                                            </div>
                                                            {cpaPrev != null && (
                                                                <div className="flex justify-between gap-4">
                                                                    <span className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                                                                        <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#94a3b8' }} />
                                                                        Periodo anterior
                                                                    </span>
                                                                    <span style={{ color: 'var(--text-muted)' }}>{cpaPrev.toFixed(2)}€</span>
                                                                </div>
                                                            )}
                                                            {cpaVal != null && cpaPrev != null && cpaPrev > 0 && (
                                                                <div className="flex justify-between gap-4 pt-1 border-t" style={{ borderColor: 'var(--border-light)' }}>
                                                                    <span style={{ color: 'var(--text-muted)' }}>Variación</span>
                                                                    <span style={{ color: cpaVal <= cpaPrev ? '#10b981' : '#ef4444', fontWeight: 600 }}>
                                                                        {cpaVal <= cpaPrev ? '↓' : '↑'} {Math.abs(((cpaVal - cpaPrev) / cpaPrev) * 100).toFixed(0)}%
                                                                    </span>
                                                                </div>
                                                            )}
                                                            <div className="flex justify-between gap-4 pt-1 border-t" style={{ borderColor: 'var(--border-light)', color: 'var(--text-muted)' }}>
                                                                <span>Gasto: {gasto != null ? `${gasto.toFixed(2)}€` : '—'}</span>
                                                                <span>Pedidos: {pedidos ?? '—'}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                )
                                            }
                                            return null
                                        }} />
                                        <Legend wrapperStyle={{ fontSize: 10 }} />
                                        <Area type="monotone" dataKey={`cpa_${cpaFilter}`} name="Actual"
                                            stroke={getProductColor(cpaFilter)} fill={`url(#cpaGrad_${cpaFilter})`} strokeWidth={2.5} dot={false} connectNulls />
                                        <Line type="monotone" dataKey={`cpaPrev_${cpaFilter}`} name="Periodo anterior"
                                            stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="5 5" dot={false} connectNulls />
                                    </AreaChart>
                                )}
                            </ResponsiveContainer>
                        ) : (
                            <div className="flex items-center justify-center h-full" style={{ color: 'var(--text-muted)' }}>No hay datos de CPA</div>
                        )}
                    </div>
                </div>
            </div>

            {/* ==================== ROW: Donuts EFICIENCIA (ratios) ==================== */}
            {kpis.pieData.length > 0 && renderDonutRow([
                {
                    label: 'ROAS',
                    icon: '📈',
                    data: roasPieData,
                    fmtValue: (v) => `${Number(v).toFixed(2)}x`,
                    fmtPieLabel: ({ payload }) => `${Number(payload.value).toFixed(1)}x`,
                    heroFormat: () => ({ main: `${kpis.roas.toFixed(2)}x`, sub: 'retorno medio' }),
                    variation: kpis.varRoas,
                    invertido: false,
                },
                {
                    label: 'CPA',
                    icon: '🎯',
                    data: cpaPieData,
                    fmtValue: (v, payload) => `${(payload?.cpaValor ?? 0).toFixed(2)}€`,
                    fmtPieLabel: ({ payload }) => `${(payload.cpaValor || 0).toFixed(2)}€`,
                    heroFormat: () => ({ main: `${kpis.cpa.toFixed(2)}€`, sub: 'coste por pedido' }),
                    variation: kpis.varCpa,
                    invertido: true,
                },
                {
                    label: 'T. entrega',
                    icon: '📬',
                    type: 'bars',
                    data: tasaEntregaPieData,
                    barValue: (d) => d.tasaEntrega || 0,
                    barMax: 100,
                    fmtValue: (v) => `${v.toFixed(1)}%`,
                    renderBarFooter: (d) => (
                        <>
                            <span>📤 {(d.enviados || 0).toLocaleString('es-ES')} enviados</span>
                            <span>✅ {(d.entregados || 0).toLocaleString('es-ES')} entregados</span>
                        </>
                    ),
                    heroFormat: (data) => {
                        const totEnv = data.reduce((s, d) => s + (d.enviados || 0), 0)
                        const totEnt = data.reduce((s, d) => s + (d.entregados || 0), 0)
                        const tasa = totEnv > 0 ? (totEnt / totEnv) * 100 : 0
                        return { main: `${tasa.toFixed(1)}%`, sub: `${totEnt.toLocaleString('es-ES')} entregados` }
                    },
                    variation: kpis.varTasaEntrega,
                    invertido: false,
                },
            ], '⚡ Eficiencia — ratios y calidad', 3)}

            {/* ==================== ROW: Stock + Productos vendidos ==================== */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* ==================== STOCK DECISION CENTER ==================== */}
            <div className="card overflow-hidden min-w-0">
                <div className="p-3 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-color)' }}>
                    <div>
                        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>📋 Stock por producto — Centro de decisiones</h3>
                        <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>Stock • Velocidad • Meta Ads • Escalado • Tránsito</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Vel:</span>
                        {[7, 14, 30].map(d => (
                            <button key={d}
                                className="text-[10px] px-2 py-0.5 rounded-full font-medium transition-colors"
                                style={{
                                    backgroundColor: stockVelPeriod === d ? 'var(--color-primary-500)' : 'transparent',
                                    color: stockVelPeriod === d ? '#fff' : 'var(--text-muted)',
                                    border: `1px solid ${stockVelPeriod === d ? 'var(--color-primary-500)' : 'var(--border-color)'}`,
                                }}
                                onClick={() => setStockVelPeriod(d)}
                            >{d}d</button>
                        ))}
                    </div>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-xs" style={{ tableLayout: 'auto' }}>
                        <thead>
                            <tr style={{ backgroundColor: 'var(--bg-table-header)' }}>
                                {['Producto', 'Stock'].map(h => (
                                    <th key={h} className="text-left px-2 py-2 text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{h}</th>
                                ))}
                                <th className="text-left px-2 py-2 text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                                    <span className="flex items-center gap-0.5">
                                        {stockVelMode === 'ud' ? 'V ud/día' : 'V ped/día'}
                                        <button onClick={() => setStockVelMode(m => m === 'ud' ? 'ped' : 'ud')}
                                            className="text-[9px] px-0.5 rounded hover:opacity-80" style={{ color: 'var(--color-primary-500)' }}>⇄</button>
                                    </span>
                                </th>
                                {['Días', 'Rotura', 'Estado'].map(h => (
                                    <th key={h} className="text-left px-2 py-2 text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{h}</th>
                                ))}
                                {/* Meta Budget columns */}
                                {['Meta €/día', 'CPA', 'Max €/día', 'Escalar'].map(h => (
                                    <th key={h} className="text-left px-2 py-2 text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap" style={{ color: 'var(--text-muted)', backgroundColor: 'rgba(59,130,246,0.05)' }}>{h}</th>
                                ))}
                                {/* Transit columns */}
                                {['Tránsito', 'Llegada', 'Cobertura'].map(h => (
                                    <th key={h} className="text-left px-2 py-2 text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap" style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-hover)' }}>{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {stockConTransito.length === 0 ? (
                                <tr><td colSpan={13} className="text-center py-6" style={{ color: 'var(--text-muted)' }}>No hay datos</td></tr>
                            ) : stockConTransito.map((s, i) => {
                                const velUd = velStockPorProducto[s.producto_id] ?? null
                                const velPed = velUd != null ? velUd / 2 : null
                                const vel = stockVelMode === 'ud' ? velUd : velPed
                                const uds = s.unidades_disponibles ?? 0
                                const diasCalc = velUd && velUd > 0 ? uds / velUd : null
                                const badge = diasCalc != null ? stockBadge(diasCalc) : stockBadge(s.dias_stock_restante)
                                // Estimated break date
                                let roturaLabel = '—'
                                const mesesCorto = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
                                const hoy = new Date()
                                let fechaRotura = null
                                if (diasCalc != null && diasCalc < 9999) {
                                    fechaRotura = new Date(hoy.getTime() + diasCalc * 86400000)
                                    if (diasCalc <= 30) {
                                        roturaLabel = `~${fechaRotura.getDate()} ${mesesCorto[fechaRotura.getMonth()]}`
                                    } else if (diasCalc <= 90) {
                                        const fin = new Date(hoy.getTime() + (diasCalc * 1.2) * 86400000)
                                        roturaLabel = `${mesesCorto[fechaRotura.getMonth()]}–${mesesCorto[fin.getMonth()]}`
                                    } else {
                                        roturaLabel = `${mesesCorto[fechaRotura.getMonth()]} ${fechaRotura.getFullYear()}`
                                    }
                                }

                                // Coverage analysis: will transit arrive before stock breaks?
                                let coberturaLabel = '—'
                                let coberturaColor = 'var(--text-muted)'
                                let coberturaBg = 'transparent'
                                if (s.llegada_estimada && fechaRotura) {
                                    const llegada = new Date(s.llegada_estimada)
                                    const diffDias = Math.round((llegada - fechaRotura) / 86400000)
                                    if (diffDias < -5) {
                                        // Transit arrives well before stock breaks
                                        coberturaLabel = '✓ Cubierto'
                                        coberturaColor = '#10b981'
                                        coberturaBg = 'rgba(16,185,129,0.08)'
                                    } else if (diffDias <= 5) {
                                        // Very tight — within 5 days margin
                                        coberturaLabel = '⚡ Ajustado'
                                        coberturaColor = '#f59e0b'
                                        coberturaBg = 'rgba(245,158,11,0.08)'
                                    } else {
                                        // Stock breaks before transit arrives
                                        coberturaLabel = `⚠ Rotura ~${diffDias}d`
                                        coberturaColor = '#ef4444'
                                        coberturaBg = 'rgba(239,68,68,0.08)'
                                    }
                                } else if (s.unidades_en_transito > 0 && !s.llegada_estimada) {
                                    coberturaLabel = 'Sin fecha'
                                    coberturaColor = 'var(--text-muted)'
                                } else if (!s.unidades_en_transito && diasCalc != null && diasCalc <= 30) {
                                    coberturaLabel = '⚠ Sin pedido'
                                    coberturaColor = '#ef4444'
                                    coberturaBg = 'rgba(239,68,68,0.08)'
                                }

                                return (
                                    <tr key={s.id || i} className="border-t transition-colors" style={{ borderColor: 'var(--border-light)' }}
                                        onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-hover)'}
                                        onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                                        <td className="px-3 py-2 font-medium whitespace-nowrap">
                                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ backgroundColor: getProductColor(s.producto_id) + '22', color: getProductColor(s.producto_id), border: `1px solid ${getProductColor(s.producto_id)}44` }}>{s.productos?.nombre || '—'}</span>
                                        </td>
                                        <td className="px-3 py-2 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>{s.unidades_disponibles?.toLocaleString('es-ES') ?? '—'}</td>
                                        <td className="px-2 py-2 whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>{vel != null ? vel.toFixed(1) : '—'}</td>
                                        <td className="px-2 py-2 font-semibold whitespace-nowrap" style={{ color: stockColor(diasCalc ?? s.dias_stock_restante) }}>{diasCalc != null ? diasCalc.toFixed(1) : (s.dias_stock_restante ?? '—')}</td>
                                        <td className="px-2 py-2 text-[10px] whitespace-nowrap" style={{ color: diasCalc != null && diasCalc <= 30 ? '#ef4444' : 'var(--text-muted)' }}>{roturaLabel}</td>
                                        <td className="px-2 py-2 whitespace-nowrap">
                                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full" style={{ backgroundColor: badge.bg, color: badge.color }}>{badge.text}</span>
                                        </td>
                                        {/* Meta Budget columns */}
                                        {(() => {
                                            const meta = metaStockData[s.producto_id] || {}
                                            const escBadge = {
                                                up: { text: '↑ Escalar', bg: 'rgba(16,185,129,0.12)', color: '#10b981' },
                                                optimal: { text: '● Óptimo', bg: 'rgba(59,130,246,0.12)', color: '#3b82f6' },
                                                down: { text: '↓ Reducir', bg: 'rgba(239,68,68,0.12)', color: '#ef4444' },
                                                neutral: { text: '—', bg: 'transparent', color: 'var(--text-muted)' },
                                            }[meta.escalar || 'neutral']
                                            return (
                                                <>
                                                    <td className="px-2 py-2 whitespace-nowrap" style={{ color: 'var(--text-secondary)', backgroundColor: 'rgba(59,130,246,0.03)' }}>{meta.gastoMediaDia ? `${meta.gastoMediaDia.toFixed(0)}€` : '—'}</td>
                                                    <td className="px-2 py-2 whitespace-nowrap" style={{ color: 'var(--text-secondary)', backgroundColor: 'rgba(59,130,246,0.03)' }}>{meta.cpa ? `${meta.cpa.toFixed(1)}€` : '—'}</td>
                                                    <td className="px-2 py-2 whitespace-nowrap font-semibold" style={{ color: meta.maxBudgetDia > 0 && meta.gastoMediaDia > meta.maxBudgetDia ? '#ef4444' : '#10b981', backgroundColor: 'rgba(59,130,246,0.03)' }}>{meta.maxBudgetDia ? `${meta.maxBudgetDia.toFixed(0)}€` : '—'}</td>
                                                    <td className="px-2 py-2 whitespace-nowrap" style={{ backgroundColor: 'rgba(59,130,246,0.03)' }}>
                                                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full whitespace-nowrap" style={{ backgroundColor: escBadge.bg, color: escBadge.color }}>{escBadge.text}</span>
                                                    </td>
                                                </>
                                            )
                                        })()}
                                        {/* Transit columns */}
                                        <td className="px-2 py-2 whitespace-nowrap" style={{ color: 'var(--text-secondary)', backgroundColor: 'rgba(99,102,241,0.04)' }}>{s.unidades_en_transito ? s.unidades_en_transito.toLocaleString('es-ES') : '—'}</td>
                                        <td className="px-2 py-2 text-[10px] whitespace-nowrap" style={{ color: s.llegada_estimada ? '#3b82f6' : 'var(--text-muted)', backgroundColor: 'rgba(99,102,241,0.04)' }}>
                                            {s.llegada_estimada ? new Date(s.llegada_estimada).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : '—'}
                                        </td>
                                        <td className="px-2 py-2 whitespace-nowrap" style={{ backgroundColor: 'rgba(99,102,241,0.04)' }}>
                                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full whitespace-nowrap" style={{ backgroundColor: coberturaBg, color: coberturaColor }}>{coberturaLabel}</span>
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

                {/* Productos vendidos (tabla resumen — los donuts están en la fila superior) */}
                <div className="card p-4 min-w-0 flex flex-col">
                    <h3 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>🛒 Productos vendidos</h3>
                    {kpis.pieData.length > 0 ? (
                        <div className="flex flex-col gap-4 flex-1">
                            <div className="w-full overflow-x-auto">
                                <table className="w-full text-xs" style={{ borderCollapse: 'collapse' }}>
                                    <thead>
                                        <tr>
                                            {['Producto', 'Ud', 'Ped', 'Env', 'Ent', 'Dev'].map(h => (
                                                <th key={h} className="text-left px-1 py-1 text-[9px] font-semibold uppercase tracking-wider whitespace-nowrap" style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border-color)' }}>{h}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {kpis.pieData.map((d, i) => {
                                            const totalUd = kpis.pieData.reduce((s, x) => s + x.value, 0)
                                            const pctEnv = d.pedidos > 0 ? ((d.enviados / d.pedidos) * 100).toFixed(0) : '—'
                                            const pctEnt = d.enviados > 0 ? ((d.entregados / d.enviados) * 100).toFixed(0) : '—'
                                            const pctDev = d.enviados > 0 ? ((d.devueltos / d.enviados) * 100).toFixed(0) : '—'
                                            return (
                                                <tr key={i} className="border-t" style={{ borderColor: 'var(--border-light)' }}>
                                                    <td className="px-1 py-1.5">
                                                        <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full whitespace-nowrap" style={{ backgroundColor: getProductColor(d.pid) + '22', color: getProductColor(d.pid) }}>{d.name}</span>
                                                    </td>
                                                    <td className="px-1 py-1.5 whitespace-nowrap text-[11px]" style={{ color: 'var(--text-primary)' }}>
                                                        <span className="font-semibold">{d.value.toLocaleString('es-ES')}</span>
                                                        <span className="ml-0.5 text-[8px]" style={{ color: 'var(--text-muted)' }}>{totalUd > 0 ? `${((d.value / totalUd) * 100).toFixed(0)}%` : ''}</span>
                                                    </td>
                                                    <td className="px-1 py-1.5 whitespace-nowrap text-[11px]" style={{ color: 'var(--text-primary)' }}>{d.pedidos.toLocaleString('es-ES')}</td>
                                                    <td className="px-1 py-1.5 whitespace-nowrap text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                                        {d.enviados.toLocaleString('es-ES')} <span className="text-[8px]" style={{ color: 'var(--text-muted)' }}>{pctEnv !== '—' ? `${pctEnv}%` : ''}</span>
                                                    </td>
                                                    <td className="px-1 py-1.5 whitespace-nowrap text-[11px]" style={{ color: '#10b981' }}>
                                                        {d.entregados.toLocaleString('es-ES')} <span className="text-[8px]" style={{ color: 'var(--text-muted)' }}>{pctEnt !== '—' ? `${pctEnt}%` : ''}</span>
                                                    </td>
                                                    <td className="px-1 py-1.5 whitespace-nowrap text-[11px]" style={{ color: d.devueltos > 0 ? '#ef4444' : 'var(--text-muted)' }}>
                                                        {d.devueltos.toLocaleString('es-ES')} <span className="text-[8px]" style={{ color: 'var(--text-muted)' }}>{pctDev !== '—' ? `${pctDev}%` : ''}</span>
                                                    </td>
                                                </tr>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    ) : (
                        <div className="flex items-center justify-center" style={{ height: 180, color: 'var(--text-muted)' }}>
                            No hay datos de ventas por producto
                        </div>
                    )}
                </div>
            </div>

            {/* ==================== ROW: Tasa de entrega + Gasto ads ==================== */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Tasa de entrega */}
                <div className="card p-4 flex flex-col">
                    <h3 className="text-sm font-semibold mb-4" style={{ color: 'var(--text-primary)' }}>📦 Tasa de entrega (%)</h3>
                    <div className="flex-1" style={{ minHeight: 200 }}>
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={chartEntregas}>
                                <defs>
                                    <linearGradient id="colorEntrega" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                <XAxis dataKey="dia" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: 'var(--text-muted)' }} width={30} />
                                <Tooltip content={({ active, payload }) => {
                                    if (active && payload && payload.length) {
                                        const d = payload[0]?.payload
                                        return (
                                            <div className="rounded-lg p-3 text-xs shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', minWidth: 180 }}>
                                                <p className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{d.fechaCompleta}</p>
                                                <div className="space-y-1.5">
                                                    <div className="flex justify-between gap-4">
                                                        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#10b981' }} />Actual</span>
                                                        <strong style={{ color: '#10b981' }}>{d.tasa}%</strong>
                                                    </div>
                                                    {d.tasaAnterior != null && (
                                                        <div className="flex justify-between gap-4">
                                                            <span className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#94a3b8' }} />Anterior</span>
                                                            <span style={{ color: 'var(--text-muted)' }}>{d.tasaAnterior}%</span>
                                                        </div>
                                                    )}
                                                    <div className="flex justify-between gap-4 pt-1 border-t" style={{ borderColor: 'var(--border-light)', color: 'var(--text-muted)' }}>
                                                        <span>Entregados: {d.entregados}</span>
                                                        <span>Enviados: {d.enviados}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        )
                                    }
                                    return null
                                }} />
                                <Legend wrapperStyle={{ fontSize: 10 }} />
                                <Area type="monotone" dataKey="tasa" name="Actual" stroke="#10b981" fill="url(#colorEntrega)" strokeWidth={2} />
                                <Line type="monotone" dataKey="tasaAnterior" name="Anterior" stroke="#94a3b8" strokeDasharray="5 5" strokeWidth={1.5} dot={false} connectNulls />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                {/* Gasto ads — with product filter */}
                <div className="card p-4">
                    <div className="flex items-start justify-between mb-3">
                        <div>
                            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>💸 Gasto ads diario (€)</h3>
                            <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>Inversión publicitaria por producto</p>
                        </div>
                        {chartVariaciones.pctGasto !== null && (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full"
                                style={{
                                    backgroundColor: chartVariaciones.pctGasto <= 0 ? '#f0fdf4' : '#fef2f2',
                                    color: chartVariaciones.pctGasto <= 0 ? '#16a34a' : '#dc2626',
                                }}>
                                {chartVariaciones.pctGasto >= 0 ? '↑' : '↓'} {Math.abs(chartVariaciones.pctGasto).toFixed(1)}% vs anterior
                            </span>
                        )}
                    </div>
                    {/* Product filter tabs */}
                    <div className="flex gap-1 mb-3 flex-wrap">
                        <button className="text-[10px] px-2.5 py-1 rounded-full font-semibold transition-all"
                            style={{ backgroundColor: gastoFilter === 'all' ? 'var(--color-primary-500)' : 'transparent', color: gastoFilter === 'all' ? '#fff' : 'var(--text-muted)', border: `1px solid ${gastoFilter === 'all' ? 'var(--color-primary-500)' : 'var(--border-color)'}` }}
                            onClick={() => setGastoFilter('all')}>Todos</button>
                        {chartProductIds.map(pid => (
                            <button key={pid} className="text-[10px] px-2.5 py-1 rounded-full font-semibold transition-all flex items-center gap-1"
                                style={{ backgroundColor: gastoFilter === pid ? getProductColor(pid) + '22' : 'transparent', color: gastoFilter === pid ? getProductColor(pid) : 'var(--text-muted)', border: `1px solid ${gastoFilter === pid ? getProductColor(pid) : 'var(--border-color)'}` }}
                                onClick={() => setGastoFilter(pid)}>
                                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getProductColor(pid) }} />
                                {productNames[pid] || 'Sin asignar'}
                            </button>
                        ))}
                    </div>
                    <div style={{ height: 200 }}>
                        <ResponsiveContainer width="100%" height="100%">
                            {gastoFilter === 'all' ? (
                                <AreaChart data={chartGasto}>
                                    <defs>
                                        <linearGradient id="colorGasto" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.3} />
                                            <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                    <XAxis dataKey="dia" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                                    <YAxis tick={{ fontSize: 10, fill: 'var(--text-muted)' }} width={40} tickFormatter={v => `${v}€`} />
                                    <Tooltip content={<CustomTooltip />} />
                                    <Legend wrapperStyle={{ fontSize: 10 }} />
                                    <Area type="monotone" dataKey="actual" name="Actual" stroke="#8b5cf6" fill="url(#colorGasto)" strokeWidth={2} />
                                    <Line type="monotone" dataKey="anterior" name="Anterior" stroke="#94a3b8" strokeDasharray="5 5" strokeWidth={1.5} dot={false} />
                                </AreaChart>
                            ) : (
                                <AreaChart data={chartGasto}>
                                    <defs>
                                        <linearGradient id={`gastoGrad_${gastoFilter}`} x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor={getProductColor(gastoFilter)} stopOpacity={0.25} />
                                            <stop offset="95%" stopColor={getProductColor(gastoFilter)} stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                    <XAxis dataKey="dia" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                                    <YAxis tick={{ fontSize: 10, fill: 'var(--text-muted)' }} width={40} tickFormatter={v => `${v}€`} />
                                    <Tooltip content={({ active, payload }) => {
                                        if (active && payload && payload.length) {
                                            const d = payload[0]?.payload
                                            const val = d[`gasto_${gastoFilter}`]
                                            const prev = d[`gastoPrev_${gastoFilter}`]
                                            return (
                                                <div className="rounded-lg p-3 text-xs shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', minWidth: 180 }}>
                                                    <p className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{d.fechaCompleta}</p>
                                                    <div className="space-y-1.5">
                                                        <div className="flex justify-between gap-4">
                                                            <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: getProductColor(gastoFilter) }} />Actual</span>
                                                            <strong style={{ color: 'var(--text-primary)' }}>{val != null ? `${val.toFixed(2)}€` : '—'}</strong>
                                                        </div>
                                                        {prev != null && (
                                                            <div className="flex justify-between gap-4">
                                                                <span className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#94a3b8' }} />Anterior</span>
                                                                <span style={{ color: 'var(--text-muted)' }}>{prev.toFixed(2)}€</span>
                                                            </div>
                                                        )}
                                                        {val != null && prev != null && prev > 0 && (
                                                            <div className="flex justify-between gap-4 pt-1 border-t" style={{ borderColor: 'var(--border-light)' }}>
                                                                <span style={{ color: 'var(--text-muted)' }}>Variación</span>
                                                                <span style={{ color: val <= prev ? '#10b981' : '#ef4444', fontWeight: 600 }}>
                                                                    {val <= prev ? '↓' : '↑'} {Math.abs(((val - prev) / prev) * 100).toFixed(0)}%
                                                                </span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            )
                                        }
                                        return null
                                    }} />
                                    <Legend wrapperStyle={{ fontSize: 10 }} />
                                    <Area type="monotone" dataKey={`gasto_${gastoFilter}`} name="Actual"
                                        stroke={getProductColor(gastoFilter)} fill={`url(#gastoGrad_${gastoFilter})`} strokeWidth={2.5} dot={false} connectNulls />
                                    <Line type="monotone" dataKey={`gastoPrev_${gastoFilter}`} name="Periodo anterior"
                                        stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="5 5" dot={false} connectNulls />
                                </AreaChart>
                            )}
                        </ResponsiveContainer>
                    </div>
                </div>
            </div >

            {/* ==================== ROAS y CTR ==================== */}
            < div className="grid grid-cols-1 lg:grid-cols-2 gap-4" >
                {/* ROAS Real — with product filter */}
                <div className="card p-4">
                    <div className="flex items-start justify-between mb-3">
                        <div>
                            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>📈 ROAS real (evolución diaria)</h3>
                            <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>Ingresos / Gasto ads — línea roja = breakeven (1x)</p>
                        </div>
                    </div>
                    {/* Product filter tabs */}
                    <div className="flex gap-1 mb-3 flex-wrap">
                        <button className="text-[10px] px-2.5 py-1 rounded-full font-semibold transition-all"
                            style={{ backgroundColor: roasFilter === 'all' ? 'var(--color-primary-500)' : 'transparent', color: roasFilter === 'all' ? '#fff' : 'var(--text-muted)', border: `1px solid ${roasFilter === 'all' ? 'var(--color-primary-500)' : 'var(--border-color)'}` }}
                            onClick={() => setRoasFilter('all')}>Todos</button>
                        {chartProductIds.map(pid => (
                            <button key={pid} className="text-[10px] px-2.5 py-1 rounded-full font-semibold transition-all flex items-center gap-1"
                                style={{ backgroundColor: roasFilter === pid ? getProductColor(pid) + '22' : 'transparent', color: roasFilter === pid ? getProductColor(pid) : 'var(--text-muted)', border: `1px solid ${roasFilter === pid ? getProductColor(pid) : 'var(--border-color)'}` }}
                                onClick={() => setRoasFilter(pid)}>
                                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getProductColor(pid) }} />
                                {productNames[pid] || 'Sin asignar'}
                            </button>
                        ))}
                    </div>
                    <div style={{ height: 200 }}>
                        {chartROAS.length > 0 ? (
                            <ResponsiveContainer width="100%" height="100%">
                                {roasFilter === 'all' ? (
                                    <LineChart data={chartROAS}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                        <XAxis dataKey="dia" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                                        <YAxis tick={{ fontSize: 10, fill: 'var(--text-muted)' }} width={35} tickFormatter={v => `${v}x`} />
                                        <ReferenceLine y={1} stroke="#ef4444" strokeDasharray="6 3" strokeWidth={1.5} label={{ value: 'Breakeven', position: 'right', fill: '#ef4444', fontSize: 10 }} />
                                        <Tooltip content={({ active, payload }) => {
                                            if (active && payload && payload.length) {
                                                const d = payload[0]?.payload
                                                return (
                                                    <div className="rounded-lg p-3 text-xs shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', minWidth: 200 }}>
                                                        <p className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{d.fechaCompleta}</p>
                                                        <div className="space-y-1.5">
                                                            {chartProductIds.map(pid => {
                                                                const roas = d[`roas_${pid}`]
                                                                if (roas == null) return null
                                                                return (
                                                                    <div key={pid} className="flex justify-between gap-4">
                                                                        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: getProductColor(pid) }} />{productNames[pid]}</span>
                                                                        <strong style={{ color: roas >= 1 ? '#10b981' : '#ef4444' }}>{roas.toFixed(2)}x</strong>
                                                                    </div>
                                                                )
                                                            })}
                                                        </div>
                                                    </div>
                                                )
                                            }
                                            return null
                                        }} />
                                        <Legend wrapperStyle={{ fontSize: 10 }} />
                                        {chartProductIds.map(pid => (
                                            <Line key={pid} type="monotone" dataKey={`roas_${pid}`} name={productNames[pid] || 'Sin asignar'}
                                                stroke={getProductColor(pid)} strokeWidth={2.5} dot={false} connectNulls />
                                        ))}
                                    </LineChart>
                                ) : (
                                    <AreaChart data={chartROAS}>
                                        <defs>
                                            <linearGradient id={`roasGrad_${roasFilter}`} x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor={getProductColor(roasFilter)} stopOpacity={0.25} />
                                                <stop offset="95%" stopColor={getProductColor(roasFilter)} stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                        <XAxis dataKey="dia" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                                        <YAxis tick={{ fontSize: 10, fill: 'var(--text-muted)' }} width={35} tickFormatter={v => `${v}x`} />
                                        <ReferenceLine y={1} stroke="#ef4444" strokeDasharray="6 3" strokeWidth={1.5} label={{ value: 'Breakeven', position: 'right', fill: '#ef4444', fontSize: 10 }} />
                                        <Tooltip content={({ active, payload }) => {
                                            if (active && payload && payload.length) {
                                                const d = payload[0]?.payload
                                                const val = d[`roas_${roasFilter}`]
                                                const prev = d[`roasPrev_${roasFilter}`]
                                                return (
                                                    <div className="rounded-lg p-3 text-xs shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', minWidth: 200 }}>
                                                        <p className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{d.fechaCompleta}</p>
                                                        <div className="space-y-1.5">
                                                            <div className="flex justify-between gap-4">
                                                                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: getProductColor(roasFilter) }} />ROAS actual</span>
                                                                <strong style={{ color: val >= 1 ? '#10b981' : '#ef4444' }}>{val != null ? `${val.toFixed(2)}x` : '—'}</strong>
                                                            </div>
                                                            {prev != null && (
                                                                <div className="flex justify-between gap-4">
                                                                    <span className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#94a3b8' }} />Anterior</span>
                                                                    <span style={{ color: 'var(--text-muted)' }}>{prev.toFixed(2)}x</span>
                                                                </div>
                                                            )}
                                                            {val != null && prev != null && prev > 0 && (
                                                                <div className="flex justify-between gap-4 pt-1 border-t" style={{ borderColor: 'var(--border-light)' }}>
                                                                    <span style={{ color: 'var(--text-muted)' }}>Variación</span>
                                                                    <span style={{ color: val >= prev ? '#10b981' : '#ef4444', fontWeight: 600 }}>
                                                                        {val >= prev ? '↑' : '↓'} {Math.abs(((val - prev) / prev) * 100).toFixed(0)}%
                                                                    </span>
                                                                </div>
                                                            )}
                                                            <div className="flex justify-between gap-4 pt-1 border-t" style={{ borderColor: 'var(--border-light)', color: 'var(--text-muted)' }}>
                                                                <span>Ingresos: {d[`ingresos_${roasFilter}`]?.toFixed(2) ?? '—'}€</span>
                                                                <span>Gasto: {d[`gasto_${roasFilter}`]?.toFixed(2) ?? '—'}€</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                )
                                            }
                                            return null
                                        }} />
                                        <Legend wrapperStyle={{ fontSize: 10 }} />
                                        <Area type="monotone" dataKey={`roas_${roasFilter}`} name="Actual"
                                            stroke={getProductColor(roasFilter)} fill={`url(#roasGrad_${roasFilter})`} strokeWidth={2.5} dot={false} connectNulls />
                                        <Line type="monotone" dataKey={`roasPrev_${roasFilter}`} name="Periodo anterior"
                                            stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="5 5" dot={false} connectNulls />
                                    </AreaChart>
                                )}
                            </ResponsiveContainer>
                        ) : (
                            <div className="flex items-center justify-center h-full" style={{ color: 'var(--text-muted)' }}>No hay datos de ROAS</div>
                        )}
                    </div>
                </div>

                {/* CTR — with product filter */}
                <div className="card p-4">
                    <div className="flex items-start justify-between mb-3">
                        <div>
                            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>🖱️ CTR (evolución diaria)</h3>
                            <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>Click-through rate de las campañas</p>
                        </div>
                    </div>
                    {/* Product filter tabs */}
                    <div className="flex gap-1 mb-3 flex-wrap">
                        <button className="text-[10px] px-2.5 py-1 rounded-full font-semibold transition-all"
                            style={{ backgroundColor: ctrFilter === 'all' ? 'var(--color-primary-500)' : 'transparent', color: ctrFilter === 'all' ? '#fff' : 'var(--text-muted)', border: `1px solid ${ctrFilter === 'all' ? 'var(--color-primary-500)' : 'var(--border-color)'}` }}
                            onClick={() => setCtrFilter('all')}>Todos</button>
                        {chartProductIds.map(pid => (
                            <button key={pid} className="text-[10px] px-2.5 py-1 rounded-full font-semibold transition-all flex items-center gap-1"
                                style={{ backgroundColor: ctrFilter === pid ? getProductColor(pid) + '22' : 'transparent', color: ctrFilter === pid ? getProductColor(pid) : 'var(--text-muted)', border: `1px solid ${ctrFilter === pid ? getProductColor(pid) : 'var(--border-color)'}` }}
                                onClick={() => setCtrFilter(pid)}>
                                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getProductColor(pid) }} />
                                {productNames[pid] || 'Sin asignar'}
                            </button>
                        ))}
                    </div>
                    <div style={{ height: 200 }}>
                        {chartCTR.length > 0 ? (
                            <ResponsiveContainer width="100%" height="100%">
                                {ctrFilter === 'all' ? (
                                    <LineChart data={chartCTR}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                        <XAxis dataKey="dia" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                                        <YAxis tick={{ fontSize: 10, fill: 'var(--text-muted)' }} width={35} tickFormatter={v => `${v}%`} />
                                        <Tooltip content={({ active, payload }) => {
                                            if (active && payload && payload.length) {
                                                const d = payload[0]?.payload
                                                return (
                                                    <div className="rounded-lg p-3 text-xs shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', minWidth: 200 }}>
                                                        <p className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{d.fechaCompleta}</p>
                                                        <div className="space-y-1.5">
                                                            {chartProductIds.map(pid => {
                                                                const ctr = d[`ctr_${pid}`]
                                                                if (ctr == null) return null
                                                                return (
                                                                    <div key={pid} className="flex justify-between gap-4">
                                                                        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: getProductColor(pid) }} />{productNames[pid]}</span>
                                                                        <strong style={{ color: 'var(--text-primary)' }}>{ctr.toFixed(2)}%</strong>
                                                                    </div>
                                                                )
                                                            })}
                                                        </div>
                                                    </div>
                                                )
                                            }
                                            return null
                                        }} />
                                        <Legend wrapperStyle={{ fontSize: 10 }} />
                                        {chartProductIds.map(pid => (
                                            <Line key={pid} type="monotone" dataKey={`ctr_${pid}`} name={productNames[pid] || 'Sin asignar'}
                                                stroke={getProductColor(pid)} strokeWidth={2.5} dot={false} connectNulls />
                                        ))}
                                    </LineChart>
                                ) : (
                                    <AreaChart data={chartCTR}>
                                        <defs>
                                            <linearGradient id={`ctrGrad_${ctrFilter}`} x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor={getProductColor(ctrFilter)} stopOpacity={0.25} />
                                                <stop offset="95%" stopColor={getProductColor(ctrFilter)} stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                        <XAxis dataKey="dia" tick={{ fontSize: 10, fill: 'var(--text-muted)' }} />
                                        <YAxis tick={{ fontSize: 10, fill: 'var(--text-muted)' }} width={35} tickFormatter={v => `${v}%`} />
                                        <Tooltip content={({ active, payload }) => {
                                            if (active && payload && payload.length) {
                                                const d = payload[0]?.payload
                                                const val = d[`ctr_${ctrFilter}`]
                                                const prev = d[`ctrPrev_${ctrFilter}`]
                                                return (
                                                    <div className="rounded-lg p-3 text-xs shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', minWidth: 200 }}>
                                                        <p className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>{d.fechaCompleta}</p>
                                                        <div className="space-y-1.5">
                                                            <div className="flex justify-between gap-4">
                                                                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: getProductColor(ctrFilter) }} />CTR actual</span>
                                                                <strong style={{ color: 'var(--text-primary)' }}>{val != null ? `${val.toFixed(2)}%` : '—'}</strong>
                                                            </div>
                                                            {prev != null && (
                                                                <div className="flex justify-between gap-4">
                                                                    <span className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}><span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: '#94a3b8' }} />Anterior</span>
                                                                    <span style={{ color: 'var(--text-muted)' }}>{prev.toFixed(2)}%</span>
                                                                </div>
                                                            )}
                                                            {val != null && prev != null && prev > 0 && (
                                                                <div className="flex justify-between gap-4 pt-1 border-t" style={{ borderColor: 'var(--border-light)' }}>
                                                                    <span style={{ color: 'var(--text-muted)' }}>Variación</span>
                                                                    <span style={{ color: val >= prev ? '#10b981' : '#ef4444', fontWeight: 600 }}>
                                                                        {val >= prev ? '↑' : '↓'} {Math.abs(((val - prev) / prev) * 100).toFixed(0)}%
                                                                    </span>
                                                                </div>
                                                            )}
                                                            <div className="flex justify-between gap-4 pt-1 border-t" style={{ borderColor: 'var(--border-light)', color: 'var(--text-muted)' }}>
                                                                <span>Impresiones: {(d[`impresiones_${ctrFilter}`] || 0).toLocaleString('es-ES')}</span>
                                                                <span>Clics: {(d[`clics_${ctrFilter}`] || 0).toLocaleString('es-ES')}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                )
                                            }
                                            return null
                                        }} />
                                        <Legend wrapperStyle={{ fontSize: 10 }} />
                                        <Area type="monotone" dataKey={`ctr_${ctrFilter}`} name="Actual"
                                            stroke={getProductColor(ctrFilter)} fill={`url(#ctrGrad_${ctrFilter})`} strokeWidth={2.5} dot={false} connectNulls />
                                        <Line type="monotone" dataKey={`ctrPrev_${ctrFilter}`} name="Periodo anterior"
                                            stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="5 5" dot={false} connectNulls />
                                    </AreaChart>
                                )}
                            </ResponsiveContainer>
                        ) : (
                            <div className="flex items-center justify-center h-full" style={{ color: 'var(--text-muted)' }}>No hay datos de CTR</div>
                        )}
                    </div>
                </div>
            </div >


        </div >
    )
}
