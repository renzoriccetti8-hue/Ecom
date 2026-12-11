'use client'

// Página de Facturación — P&L diario/semanal/mensual
// Replica y mejora la lógica del Excel "Master & Commander"
import { useState, useEffect, useCallback, useMemo } from 'react'
import { createClient } from '@/lib/supabase'
import { useToast } from '@/components/Toast'
import {
    LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
    ResponsiveContainer, Area, AreaChart, ReferenceLine
} from 'recharts'

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

// Recargo por reexpediciones MRW: envíos re-expedidos vía otra franquicia (líneas "Rem.: AUREA
// LAB 2" a 4,26-4,80 € + plus) que no existen como pedidos en Nico. Jul-2026: 12 uds ≈ 1,2%
// de la línea de envíos. Se aplica como % sobre el coste de envío en la era LOPI.
const RECARGO_REEXPEDICION = 0.012

// Día "de venta" en horario español (created_at viene en UTC)
const madridDay = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })

// Agrega pedidos Baleares por día de venta → { 'YYYY-MM-DD': { enviados, devueltos } }
// (mismo criterio de "enviado" que entregas_diarias: todo lo que salió del almacén)
const buildBalearesMap = (rows) => {
    const map = {}
    ;(rows || []).forEach(p => {
        const day = madridDay(p.created_at)
        if (!map[day]) map[day] = { enviados: 0, devueltos: 0 }
        if (['enviado', 'entregado', 'devuelto', 'incidencia'].includes(p.resolution_status)) map[day].enviados++
        if (p.resolution_status === 'devuelto') map[day].devueltos++
    })
    return map
}

// Formatear euros
const fmtEur = (v) => {
    if (v == null || isNaN(v)) return '—'
    return v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
}

// Formatear porcentaje
const fmtPct = (v) => {
    if (v == null || isNaN(v) || !isFinite(v)) return '—'
    return v.toFixed(2) + '%'
}

// Formatear número (ROAS, CPA)
const fmtNum = (v) => {
    if (v == null || isNaN(v) || !isFinite(v)) return '—'
    return v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// Color según valor positivo/negativo
const colorVal = (v) => {
    if (v == null || isNaN(v)) return 'var(--text-muted)'
    if (v > 0) return 'var(--color-success)'
    if (v < 0) return 'var(--color-danger)'
    return 'var(--text-secondary)'
}

// Color para % entrega
const colorEntrega = (v) => {
    if (v == null) return 'var(--text-muted)'
    if (v >= 80) return 'var(--color-success)'
    if (v >= 60) return 'var(--color-warning)'
    return 'var(--color-danger)'
}

// Color para ROAS
const colorRoas = (v) => {
    if (v == null) return 'var(--text-muted)'
    if (v >= 2) return 'var(--color-success)'
    if (v >= 1) return 'var(--color-warning)'
    return 'var(--color-danger)'
}

export default function FacturacionPage() {
    const supabase = createClient()
    const toast = useToast()

    // === Estado ===
    const [tab, setTab] = useState('diaria')
    const [selectedMonth, setSelectedMonth] = useState(() => {
        const now = new Date()
        return { year: now.getFullYear(), month: now.getMonth() }
    })
    const [productoBase, setProductoBase] = useState('') // slug base ('arrugas', 'melasma'...) — '' = todos
    const [pais, setPais] = useState('') // '' = todos, 'ES', 'PT'
    const [productos, setProductos] = useState([])
    const [ventasRaw, setVentasRaw] = useState([])
    const [adsRaw, setAdsRaw] = useState([])
    const [entregasRaw, setEntregasRaw] = useState([])
    const [fulfillments, setFulfillments] = useState([]) // ALL entries, not just active
    const [allPlans, setAllPlans] = useState([]) // ALL plans
    const [allTarifas, setAllTarifas] = useState([]) // ALL shipping tariffs
    const [comprasRaw, setComprasRaw] = useState([]) // Pedidos proveedor recibidos
    const [prevVentasRaw, setPrevVentasRaw] = useState([])
    const [prevAdsRaw, setPrevAdsRaw] = useState([])
    const [prevEntregasRaw, setPrevEntregasRaw] = useState([])
    const [balearesRaw, setBalearesRaw] = useState([]) // pedidos Baleares del periodo (recargo marítimo MRW)
    const [prevBalearesRaw, setPrevBalearesRaw] = useState([])
    const [loading, setLoading] = useState(true)
    const [showKpiBlock, setShowKpiBlock] = useState(false)
    const [showChartBlock, setShowChartBlock] = useState(false)
    const [gastosFijos, setGastosFijos] = useState([])
    const [gastosVariables, setGastosVariables] = useState([])
    const [yesterdayCpa, setYesterdayCpa] = useState({}) // { productoId: { pedidos, gasto } } — CPA 3d se agrega por chip

    // === Rango de fechas según tab ===
    const dateRange = useMemo(() => {
        const { year, month } = selectedMonth
        if (tab === 'mensual' || tab === 'cierre') {
            return { inicio: `${year}-01-01`, fin: `${year}-12-31` }
        }
        const m = String(month + 1).padStart(2, '0')
        const lastDay = new Date(year, month + 1, 0).getDate()
        return {
            inicio: `${year}-${m}-01`,
            fin: `${year}-${m}-${String(lastDay).padStart(2, '0')}`
        }
    }, [tab, selectedMonth])

    // === Rango de fechas del periodo anterior ===
    const prevDateRange = useMemo(() => {
        const { year, month } = selectedMonth
        if (tab === 'mensual' || tab === 'cierre') {
            return { inicio: `${year - 1}-01-01`, fin: `${year - 1}-12-31` }
        }
        const pm = month === 0 ? 11 : month - 1
        const py = month === 0 ? year - 1 : year
        const pmStr = String(pm + 1).padStart(2, '0')
        const lastDay = new Date(py, pm + 1, 0).getDate()
        return {
            inicio: `${py}-${pmStr}-01`,
            fin: `${py}-${pmStr}-${String(lastDay).padStart(2, '0')}`
        }
    }, [tab, selectedMonth])

    // === Cargar productos (una vez) ===
    const loadProductos = useCallback(async () => {
        const { data } = await supabase
            .from('productos')
            .select('id, nombre, color, slug')
            .eq('activo', true)
            .order('nombre')
        setProductos(data || [])
    }, [])

    // === País/base de producto: los productos PT son duplicados con slug *_pt ===
    const esProductoPT = useCallback((slug) => String(slug || '').endsWith('_pt'), [])
    const slugBase = useCallback((slug) => String(slug || '').replace(/_pt$/, ''), [])

    // Un "producto base" agrupa la variante ES y la PT (mismo producto físico)
    const productosBase = useMemo(() => {
        const seen = new Map()
        productos.forEach(p => {
            const b = slugBase(p.slug)
            if (!seen.has(b)) seen.set(b, { base: b, nombre: p.nombre.replace(' 🇵🇹', ''), color: p.color, ids: [], esId: null, ptId: null })
            const entry = seen.get(b)
            entry.ids.push(p.id)
            if (esProductoPT(p.slug)) entry.ptId = p.id
            else { entry.esId = p.id; entry.nombre = p.nombre; entry.color = p.color }
        })
        return [...seen.values()]
    }, [productos, esProductoPT, slugBase])

    // IDs de producto que entran en el filtro actual (chip base + país)
    const selectedIds = useMemo(() => {
        let list = productos
        if (pais === 'ES') list = list.filter(p => !esProductoPT(p.slug))
        if (pais === 'PT') list = list.filter(p => esProductoPT(p.slug))
        if (productoBase) list = list.filter(p => slugBase(p.slug) === productoBase)
        return list.map(p => p.id)
    }, [productos, pais, productoBase, esProductoPT, slugBase])
    const filtroActivo = Boolean(productoBase || pais)

    // Variante PT → id del producto ES equivalente (comparten stock físico: las
    // compras a proveedor solo existen bajo el producto ES)
    const baseIdMap = useMemo(() => {
        const map = {}
        productos.forEach(p => {
            if (esProductoPT(p.slug)) {
                const esProd = productos.find(q => q.slug === slugBase(p.slug))
                if (esProd) map[p.id] = esProd.id
            }
        })
        return map
    }, [productos, esProductoPT, slugBase])

    // === Cargar fulfillment (modelo plano, sin planes/tarifas) ===
    const loadFulfillment = useCallback(async () => {
        const { data } = await supabase
            .from('costes_fulfillment').select('*')
            .order('fecha_inicio', { ascending: false })
        setFulfillments(data || [])
    }, [])

    // === Resolver fulfillment para una fecha concreta ===
    // Estricto por periodo: debe tener fecha_inicio para aplicar.
    // Sin fecha_fin = sigue vigente (abierto). Sin fechas = nunca aplica.
    const getFulfillmentForDate = useCallback((fechaStr) => {
        const match = fulfillments.find(ff => {
            if (!ff.fecha_inicio) return false
            const end = ff.fecha_fin || '2099-12-31'
            return fechaStr >= ff.fecha_inicio && fechaStr <= end
        }) || null

        return { ff: match }
    }, [fulfillments])

    // === Tarifa Baleares (auditoría facturas MRW jul-2026) ===
    // MRW factura el marítimo a 6,99 + plus 17% = 8,18 € por MOVIMIENTO: la ida Y también el
    // retorno de una devolución. Se lee de la fila "LOPI Baleares" de costes_fulfillment
    // (plantilla sin fecha_inicio → getFulfillmentForDate nunca la elige por periodo).
    const balearesRates = useMemo(() => {
        const row = fulfillments.find(f => /baleares/i.test(f.empresa || ''))
        return {
            envio: Number(row?.coste_envio_iva) || 8.18,
            devol: Number(row?.coste_envio_devolucion_iva) || 8.18,
        }
    }, [fulfillments])

    const balMap = useMemo(() => buildBalearesMap(balearesRaw), [balearesRaw])
    const prevBalMap = useMemo(() => buildBalearesMap(prevBalearesRaw), [prevBalearesRaw])

    // === Cargar datos del periodo ===
    const loadData = useCallback(async () => {
        setLoading(true)
        const { inicio, fin } = dateRange

        let ventasQ = supabase.from('ventas_diarias').select('*')
            .gte('fecha', inicio).lte('fecha', fin)
        let adsQ = supabase.from('gasto_ads_diario').select('*')
            .gte('fecha', inicio).lte('fecha', fin)
        let entregasQ = supabase.from('entregas_diarias').select('*')
            .gte('fecha', inicio).lte('fecha', fin)

        if (filtroActivo) {
            ventasQ = ventasQ.in('producto_id', selectedIds)
            adsQ = adsQ.in('producto_id', selectedIds)
            entregasQ = entregasQ.in('producto_id', selectedIds)
        }

        const [ventasRes, adsRes, entregasRes] = await Promise.all([ventasQ, adsQ, entregasQ])

        setVentasRaw(ventasRes.data || [])
        setAdsRaw(adsRes.data || [])
        setEntregasRaw(entregasRes.data || [])

        // Cargar datos del periodo anterior
        const { inicio: prevInicio, fin: prevFin } = prevDateRange
        let prevVQ = supabase.from('ventas_diarias').select('*').gte('fecha', prevInicio).lte('fecha', prevFin)
        let prevAQ = supabase.from('gasto_ads_diario').select('*').gte('fecha', prevInicio).lte('fecha', prevFin)
        let prevEQ = supabase.from('entregas_diarias').select('*').gte('fecha', prevInicio).lte('fecha', prevFin)
        if (filtroActivo) {
            prevVQ = prevVQ.in('producto_id', selectedIds)
            prevAQ = prevAQ.in('producto_id', selectedIds)
            prevEQ = prevEQ.in('producto_id', selectedIds)
        }
        const [prevVRes, prevARes, prevERes] = await Promise.all([prevVQ, prevAQ, prevEQ])
        setPrevVentasRaw(prevVRes.data || [])
        setPrevAdsRaw(prevARes.data || [])
        setPrevEntregasRaw(prevERes.data || [])

        // Pedidos Baleares del periodo y el anterior (recargo marítimo MRW). Ventana ±1 día
        // por el desfase UTC/Madrid; buildBalearesMap ya asigna cada pedido a su día local.
        // Mismo filtro de dirección que el panel /baleares.
        const widenDay = (dstr, days) => {
            const d = new Date(dstr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days)
            return d.toISOString().slice(0, 10)
        }
        const balFilter = 'shipping_address_raw.ilike.%Illes Balears%,shipping_address_raw.ilike.% 07___ %'
        const [balRes, prevBalRes] = await Promise.all([
            supabase.from('client_risk_profiles').select('created_at, resolution_status')
                .or(balFilter)
                .gte('created_at', `${widenDay(inicio, -1)}T00:00:00Z`)
                .lte('created_at', `${widenDay(fin, 1)}T23:59:59Z`),
            supabase.from('client_risk_profiles').select('created_at, resolution_status')
                .or(balFilter)
                .gte('created_at', `${widenDay(prevInicio, -1)}T00:00:00Z`)
                .lte('created_at', `${widenDay(prevFin, 1)}T23:59:59Z`),
        ])
        setBalearesRaw(balRes.data || [])
        setPrevBalearesRaw(prevBalRes.data || [])

        // Cargar pedidos a proveedor recibidos (para coste medio ponderado)
        const { data: comprasData } = await supabase
            .from('pedidos_proveedor')
            .select('producto_id, unidades, coste_unitario, fecha_real_llegada')
            .eq('estado', 'recibido')
        setComprasRaw(comprasData || [])

        // Cargar gastos fijos y variables (para pestaña Cierre)
        const [gfRes, gvRes] = await Promise.all([
            supabase.from('gastos_fijos').select('*').order('nombre'),
            supabase.from('gastos_variables').select('*').order('fecha', { ascending: false }),
        ])
        setGastosFijos(gfRes.data || [])
        setGastosVariables(gvRes.data || [])

        setLoading(false)
    }, [dateRange, prevDateRange, filtroActivo, selectedIds]) // eslint-disable-line

    useEffect(() => { loadProductos(); loadFulfillment() }, [loadProductos, loadFulfillment])
    useEffect(() => { loadData() }, [loadData])

    // === Cargar CPA media 72h (ayer + anteayer + ante-anteayer) ===
    useEffect(() => {
        if (!productos.length) return
        const fmtDate = (daysAgo) => {
            const d = new Date(); d.setDate(d.getDate() - daysAgo)
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        }
        // Fechas: ayer(-1), anteayer(-2), ante-anteayer(-3)
        const dates = [fmtDate(1), fmtDate(2), fmtDate(3)]
        Promise.all([
            supabase.from('ventas_diarias').select('producto_id, pedidos_totales, fecha').in('fecha', dates),
            supabase.from('gasto_ads_diario').select('producto_id, gasto, fecha').in('fecha', dates),
        ]).then(([ventasRes, adsRes]) => {
            const ventas = ventasRes.data || []
            const ads = adsRes.data || []
            const cpaMap = {}
            productos.forEach(p => {
                const pVentas = ventas.filter(v => v.producto_id === p.id)
                const pAds = ads.filter(a => a.producto_id === p.id)
                // Si no hay datos de ayer, usar solo anteayer + ante-anteayer
                const hasYesterday = pVentas.some(v => v.fecha === dates[0]) || pAds.some(a => a.fecha === dates[0])
                const useDates = hasYesterday ? dates : [dates[1], dates[2]]
                const pedidos = pVentas.filter(v => useDates.includes(v.fecha)).reduce((s, v) => s + (Number(v.pedidos_totales) || 0), 0)
                const gasto = pAds.filter(a => useDates.includes(a.fecha)).reduce((s, a) => s + (Number(a.gasto) || 0), 0)
                cpaMap[p.id] = { pedidos, gasto }
            })
            setYesterdayCpa(cpaMap)
        })
    }, [productos]) // eslint-disable-line

    // === Coste medio ponderado por producto ===
    const costeMedioPonderado = useCallback((productoIdIn, fechaStr) => {
        // Las variantes PT no tienen compras propias: resolver al producto ES (mismo stock)
        const productoId = baseIdMap[productoIdIn] || productoIdIn
        // Primero intentar con filtro de fecha (compras recibidas hasta esa fecha)
        const relevantes = comprasRaw.filter(c =>
            c.producto_id === productoId &&
            (c.fecha_real_llegada || '2000-01-01') <= fechaStr
        )
        let totalUds = relevantes.reduce((s, c) => s + (Number(c.unidades) || 0), 0)
        let totalCoste = relevantes.reduce((s, c) => s + ((Number(c.unidades) || 0) * (Number(c.coste_unitario) || 0)), 0)
        if (totalUds > 0) return totalCoste / totalUds
        // Fallback: usar TODAS las compras del producto (sin filtro de fecha)
        // Esto cubre productos cuya primera compra se registró con fecha posterior
        const todas = comprasRaw.filter(c => c.producto_id === productoId)
        totalUds = todas.reduce((s, c) => s + (Number(c.unidades) || 0), 0)
        totalCoste = todas.reduce((s, c) => s + ((Number(c.unidades) || 0) * (Number(c.coste_unitario) || 0)), 0)
        return totalUds > 0 ? totalCoste / totalUds : 0
    }, [comprasRaw, baseIdMap])

    // === DATOS DIARIOS ===
    const dailyData = useMemo(() => {
        const { year, month } = selectedMonth
        const daysInMonth = new Date(year, month + 1, 0).getDate()
        const rows = []

        for (let d = 1; d <= daysInMonth; d++) {
            const fecha = new Date(year, month, d)
            const fechaStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`

            // Filtrar por fecha (producto ya filtrado a nivel SQL en loadData)
            const vDia = ventasRaw.filter(v => v.fecha === fechaStr)
            const aDia = adsRaw.filter(a => a.fecha === fechaStr)
            const eDia = entregasRaw.filter(e => e.fecha === fechaStr)

            const pedidos = vDia.reduce((s, v) => s + (Number(v.pedidos_totales) || 0), 0)
            const gastoAds = aDia.reduce((s, a) => s + (Number(a.gasto) || 0), 0)
            const enviados = eDia.reduce((s, e) => s + (Number(e.enviados) || 0), 0)
            const entregados = eDia.reduce((s, e) => s + (Number(e.entregados) || 0), 0)
            const devueltos = eDia.reduce((s, e) => s + (Number(e.devueltos) || 0), 0)

            // Facturación = solo entregados (contrareembolso: se cobra al entregar)
            // Precio medio POR DÍA usando pedidos activos (2x1+4x2, excluye cancelados)
            const avgPricePerOrder = (() => {
                const totalRev = vDia.reduce((s, v) => s + (Number(v.ingresos_brutos) || 0), 0)
                const activeOrd = vDia.reduce((s, v) => s + (Number(v.pedidos_2x1) || 0) + (Number(v.pedidos_4x2) || 0), 0)
                return activeOrd > 0 ? totalRev / activeOrd : 0
            })()
            const facturacion = entregados * avgPricePerOrder

            // Resolver fulfillment para esta fecha (modelo plano directo)
            const { ff } = getFulfillmentForDate(fechaStr)
            const packingBase = Number(ff?.coste_packing_iva) || 0
            const udAdicional = Number(ff?.coste_unidad_adicional_iva) || 0
            const envioRate = Number(ff?.coste_envio_iva) || 0
            const codRate = Number(ff?.tarifa_cod_iva) || 0
            const devolRate = Number(ff?.coste_total_devolucion) || (Number(ff?.coste_envio_devolucion_iva) || 0) + (Number(ff?.coste_packing_devolucion_iva) || 0)

            // Unidades FÍSICAS por pedido: calculado directamente de los conteos 2x1/4x2
            const total2x1 = vDia.reduce((s, v) => s + (Number(v.pedidos_2x1) || 0), 0)
            const total4x2 = vDia.reduce((s, v) => s + (Number(v.pedidos_4x2) || 0), 0)
            const physicalUnitsPerOrder = (total2x1 + total4x2) > 0 ? (total2x1 * 2 + total4x2 * 4) / (total2x1 + total4x2) : 2

            // Packing = base (1ª ud) + extras × coste_unidad_adicional
            const packingPerOrder = packingBase + Math.max(0, physicalUnitsPerOrder - 1) * udAdicional

            // Mercancía = coste de producto (solo entregados, producto vuelve en rehusados)
            // Media ponderada por las entregas del día (PT resuelve al coste del producto ES)
            const costeMedioUd = (() => {
                let totalCM = 0, totalUdsA = 0
                eDia.forEach(e => {
                    const uds = Number(e.entregados) || 0
                    const cm = costeMedioPonderado(e.producto_id, fechaStr)
                    totalCM += uds * cm
                    totalUdsA += uds
                })
                return totalUdsA > 0 ? totalCM / totalUdsA : 0
            })()
            const costePack = entregados * physicalUnitsPerOrder * costeMedioUd

            // Packing (se paga al enviar)
            const costePacking = enviados * packingPerOrder
            // Envío (solo tarifa de envío, sin packing)
            let costeEnvio = enviados * envioRate
            // COD = solo entregados (no hay COD en devoluciones)
            const costeCOD = entregados * codRate
            let costeDevolucion = devueltos * devolRate

            // Recargo Baleares + reexpediciones (solo era LOPI y vista global: con filtro de
            // producto no se puede repartir porque client_risk_profiles no tiene producto_id)
            if (!filtroActivo && /^LOPI/i.test(ff?.empresa || '')) {
                const bal = balMap[fechaStr]
                if (bal) {
                    costeEnvio += bal.enviados * Math.max(0, balearesRates.envio - envioRate)
                    costeDevolucion += bal.devueltos * Math.max(0, balearesRates.devol - devolRate)
                }
                costeEnvio += enviados * envioRate * RECARGO_REEXPEDICION
            }

            const roas = gastoAds > 0 ? facturacion / gastoAds : null
            const beneficio = facturacion - gastoAds - costePack - costePacking - costeEnvio - costeCOD - costeDevolucion
            const pctBeneficio = facturacion > 0 ? (beneficio / facturacion) * 100 : null
            const cpaRecibido = pedidos > 0 ? gastoAds / pedidos : null
            const cpaEnvio = enviados > 0 ? gastoAds / enviados : null
            const cpaEntrega = entregados > 0 ? gastoAds / entregados : null
            const pctEnvRec = pedidos > 0 ? (enviados / pedidos) * 100 : null
            const pctEntrega = enviados > 0 ? (entregados / enviados) * 100 : null
            const pctDevol = enviados > 0 ? (devueltos / enviados) * 100 : null
            const pendientes = Math.max(0, enviados - entregados - devueltos)

            rows.push({
                fecha: fechaStr, fechaObj: fecha,
                diaSemana: DIAS_SEMANA[fecha.getDay()],
                facturacion, gastoAds, roas, costePack, costePacking, costeEnvio, costeCOD,
                beneficio, pctBeneficio, cpaRecibido, cpaEnvio, cpaEntrega,
                pctEnvRec, pctEntrega, pctDevol, costeDevolucion,
                recibidos: pedidos, enviados, pendientes, devueltos, entregados,
            })
        }
        return rows
    }, [ventasRaw, adsRaw, entregasRaw, getFulfillmentForDate, selectedMonth, costeMedioPonderado, comprasRaw, balMap, balearesRates, filtroActivo])

    // === TOTALES ===
    const computeTotals = (rows) => {
        const t = rows.reduce((acc, r) => ({
            facturacion: acc.facturacion + r.facturacion,
            gastoAds: acc.gastoAds + r.gastoAds,
            costePack: acc.costePack + (r.costePack || 0),
            costePacking: acc.costePacking + (r.costePacking || 0),
            costeEnvio: acc.costeEnvio + r.costeEnvio,
            costeCOD: acc.costeCOD + r.costeCOD,
            costeDevolucion: acc.costeDevolucion + (r.costeDevolucion || 0),
            beneficio: acc.beneficio + r.beneficio,
            recibidos: acc.recibidos + r.recibidos,
            enviados: acc.enviados + r.enviados,
            pendientes: acc.pendientes + r.pendientes,
            devueltos: acc.devueltos + r.devueltos,
            entregados: acc.entregados + r.entregados,
        }), {
            facturacion: 0, gastoAds: 0, costePack: 0, costePacking: 0, costeEnvio: 0, costeCOD: 0, costeDevolucion: 0,
            beneficio: 0, recibidos: 0, enviados: 0, pendientes: 0, devueltos: 0, entregados: 0,
        })
        t.roas = t.gastoAds > 0 ? t.facturacion / t.gastoAds : null
        t.pctBeneficio = t.facturacion > 0 ? (t.beneficio / t.facturacion) * 100 : null
        t.cpaRecibido = t.recibidos > 0 ? t.gastoAds / t.recibidos : null
        t.cpaEnvio = t.enviados > 0 ? t.gastoAds / t.enviados : null
        t.cpaEntrega = t.entregados > 0 ? t.gastoAds / t.entregados : null
        t.pctEnvRec = t.recibidos > 0 ? (t.enviados / t.recibidos) * 100 : null
        t.pctEntrega = t.enviados > 0 ? (t.entregados / t.enviados) * 100 : null
        t.pctDevol = t.enviados > 0 ? (t.devueltos / t.enviados) * 100 : null
        return t
    }

    const dailyTotals = useMemo(() => computeTotals(dailyData), [dailyData])

    // === TOTALES PERIODO ANTERIOR ===
    const prevTotals = useMemo(() => {
        // Build prev daily rows the same way as dailyData but with prev raw data
        const { year, month } = selectedMonth
        const pm = month === 0 ? 11 : month - 1
        const py = month === 0 ? year - 1 : year
        const daysInPrevMonth = new Date(py, pm + 1, 0).getDate()
        const rows = []
        for (let d = 1; d <= daysInPrevMonth; d++) {
            const fechaStr = `${py}-${String(pm + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
            const vDia = prevVentasRaw.filter(v => v.fecha === fechaStr)
            const aDia = prevAdsRaw.filter(a => a.fecha === fechaStr)
            const eDia = prevEntregasRaw.filter(e => e.fecha === fechaStr)
            const pedidos = vDia.reduce((s, v) => s + (Number(v.pedidos_totales) || 0), 0)
            const gastoAds = aDia.reduce((s, a) => s + (Number(a.gasto) || 0), 0)
            const enviados = eDia.reduce((s, e) => s + (Number(e.enviados) || 0), 0)
            const entregados = eDia.reduce((s, e) => s + (Number(e.entregados) || 0), 0)
            const devueltos = eDia.reduce((s, e) => s + (Number(e.devueltos) || 0), 0)
            const avgPricePerOrder = (() => {
                const tRev = vDia.reduce((s, v) => s + (Number(v.ingresos_brutos) || 0), 0)
                const activeOrd = vDia.reduce((s, v) => s + (Number(v.pedidos_2x1) || 0) + (Number(v.pedidos_4x2) || 0), 0)
                return activeOrd > 0 ? tRev / activeOrd : 0
            })()
            const facturacion = entregados * avgPricePerOrder
            const { ff } = getFulfillmentForDate(fechaStr)
            const packingBase = Number(ff?.coste_packing_iva) || 0
            const udAdicional = Number(ff?.coste_unidad_adicional_iva) || 0
            const envioRate = Number(ff?.coste_envio_iva) || 0
            const codRate = Number(ff?.tarifa_cod_iva) || 0
            const devolRate = Number(ff?.coste_total_devolucion) || (Number(ff?.coste_envio_devolucion_iva) || 0) + (Number(ff?.coste_packing_devolucion_iva) || 0)
            const t2x1 = vDia.reduce((s, v) => s + (Number(v.pedidos_2x1) || 0), 0)
            const t4x2 = vDia.reduce((s, v) => s + (Number(v.pedidos_4x2) || 0), 0)
            const physicalUnitsPerOrder = (t2x1 + t4x2) > 0 ? (t2x1 * 2 + t4x2 * 4) / (t2x1 + t4x2) : 2
            const packingPerOrder = packingBase + Math.max(0, physicalUnitsPerOrder - 1) * udAdicional
            const costeMedioUd = (() => {
                let tc = 0, tu = 0
                eDia.forEach(e => { const u = Number(e.entregados) || 0; tc += u * costeMedioPonderado(e.producto_id, fechaStr); tu += u })
                return tu > 0 ? tc / tu : 0
            })()
            const costePack = entregados * physicalUnitsPerOrder * costeMedioUd
            const costePacking = enviados * packingPerOrder
            let costeEnvio = enviados * envioRate
            const costeCOD = entregados * codRate
            let costeDevolucion = devueltos * devolRate
            // Recargo Baleares + reexpediciones (mismo criterio que dailyData)
            if (!filtroActivo && /^LOPI/i.test(ff?.empresa || '')) {
                const bal = prevBalMap[fechaStr]
                if (bal) {
                    costeEnvio += bal.enviados * Math.max(0, balearesRates.envio - envioRate)
                    costeDevolucion += bal.devueltos * Math.max(0, balearesRates.devol - devolRate)
                }
                costeEnvio += enviados * envioRate * RECARGO_REEXPEDICION
            }
            const beneficio = facturacion - gastoAds - costePack - costePacking - costeEnvio - costeCOD - costeDevolucion
            rows.push({ facturacion, gastoAds, costePack, costePacking, costeEnvio, costeCOD, costeDevolucion, beneficio, recibidos: pedidos, enviados, pendientes: Math.max(0, enviados - entregados - devueltos), devueltos, entregados })
        }
        return computeTotals(rows)
    }, [prevVentasRaw, prevAdsRaw, prevEntregasRaw, getFulfillmentForDate, selectedMonth, costeMedioPonderado, comprasRaw, prevBalMap, balearesRates, filtroActivo])

    // === DATOS SEMANALES (bloques fijos: 1-7, 8-14, 15-21, 22-28, 29+) ===
    const weeklyData = useMemo(() => {
        if (!dailyData.length) return []
        const { year, month } = selectedMonth
        const daysInMonth = new Date(year, month + 1, 0).getDate()
        // Definir bloques de semanas fijas
        const weekRanges = [
            [1, 7], [8, 14], [15, 21], [22, 28],
        ]
        if (daysInMonth > 28) weekRanges.push([29, daysInMonth])

        return weekRanges.map((range, i) => {
            const [start, end] = range
            const days = dailyData.filter(d => {
                const dayNum = new Date(d.fecha).getDate()
                return dayNum >= start && dayNum <= end
            })
            const t = computeTotals(days)
            const inversion = t.gastoAds + t.costePack + (t.costePacking || 0) + t.costeEnvio + t.costeCOD + (t.costeDevolucion || 0)
            const roi = inversion > 0 ? (t.beneficio / inversion) * 100 : null
            return {
                label: `W${i + 1}`,
                dateRange: `${start}-${end}`,
                ...t,
                roi,
            }
        })
    }, [dailyData, selectedMonth])

    // === DATOS MENSUALES ===
    const monthlyData = useMemo(() => {
        if (tab !== 'mensual' && tab !== 'cierre') return []
        // Agrupar por mes
        const meses = {}
        const allDates = new Set()

        // Generar todos los días del año
        const year = selectedMonth.year
        for (let m = 0; m < 12; m++) {
            const daysInM = new Date(year, m + 1, 0).getDate()
            for (let d = 1; d <= daysInM; d++) {
                const fechaStr = `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
                allDates.add(fechaStr)
                if (!meses[m]) meses[m] = []
            }
        }

        // Construir datos como dailyData pero para todo el año
        const yearRows = {}
        allDates.forEach(fechaStr => {
            const fecha = new Date(fechaStr + 'T00:00:00')
            const m = fecha.getMonth()

            const vDia = ventasRaw.filter(v => v.fecha === fechaStr)
            const aDia = adsRaw.filter(a => a.fecha === fechaStr)
            const eDia = entregasRaw.filter(e => e.fecha === fechaStr)

            const pedidos = vDia.reduce((s, v) => s + (Number(v.pedidos_totales) || 0), 0)
            const gastoAds = aDia.reduce((s, a) => s + (Number(a.gasto) || 0), 0)
            const enviados = eDia.reduce((s, e) => s + (Number(e.enviados) || 0), 0)
            const entregados = eDia.reduce((s, e) => s + (Number(e.entregados) || 0), 0)
            const devueltos = eDia.reduce((s, e) => s + (Number(e.devueltos) || 0), 0)

            // Facturación = entregados × precio medio POR DÍA (pedidos activos)
            const avgPricePerOrder = (() => {
                const totalRev = vDia.reduce((s, v) => s + (Number(v.ingresos_brutos) || 0), 0)
                const activeOrd = vDia.reduce((s, v) => s + (Number(v.pedidos_2x1) || 0) + (Number(v.pedidos_4x2) || 0), 0)
                return activeOrd > 0 ? totalRev / activeOrd : 0
            })()
            const facturacion = entregados * avgPricePerOrder

            // Resolver fulfillment para esta fecha
            const { ff } = getFulfillmentForDate(fechaStr)
            const packingBase = Number(ff?.coste_packing_iva) || 0
            const udAdicional = Number(ff?.coste_unidad_adicional_iva) || 0
            const envioRate = Number(ff?.coste_envio_iva) || 0
            const codRate = Number(ff?.tarifa_cod_iva) || 0
            const devolRate = Number(ff?.coste_total_devolucion) || (Number(ff?.coste_envio_devolucion_iva) || 0) + (Number(ff?.coste_packing_devolucion_iva) || 0)

            // Unidades FÍSICAS por pedido: calculado directamente de los conteos 2x1/4x2
            const total2x1m = vDia.reduce((s, v) => s + (Number(v.pedidos_2x1) || 0), 0)
            const total4x2m = vDia.reduce((s, v) => s + (Number(v.pedidos_4x2) || 0), 0)
            const physicalUnitsPerOrder = (total2x1m + total4x2m) > 0 ? (total2x1m * 2 + total4x2m * 4) / (total2x1m + total4x2m) : 2

            const packingPerOrder = packingBase + Math.max(0, physicalUnitsPerOrder - 1) * udAdicional

            // Mercancía = coste de producto (solo entregados)
            const costeMedioUd = (() => {
                let totalCM = 0, totalUdsA = 0
                eDia.forEach(e => {
                    const uds = Number(e.entregados) || 0
                    const cm = costeMedioPonderado(e.producto_id, fechaStr)
                    totalCM += uds * cm
                    totalUdsA += uds
                })
                return totalUdsA > 0 ? totalCM / totalUdsA : 0
            })()
            const costePack = entregados * physicalUnitsPerOrder * costeMedioUd

            // Packing (se paga al enviar)
            const costePacking = enviados * packingPerOrder
            // Envío (solo tarifa de envío)
            let costeEnvio = enviados * envioRate
            // COD = solo entregados
            const costeCOD = entregados * codRate
            let costeDevolucion = devueltos * devolRate

            // Recargo Baleares + reexpediciones (mismo criterio que dailyData; el rango de
            // carga en la vista anual es el año completo, así que balMap lo cubre)
            if (!filtroActivo && /^LOPI/i.test(ff?.empresa || '')) {
                const bal = balMap[fechaStr]
                if (bal) {
                    costeEnvio += bal.enviados * Math.max(0, balearesRates.envio - envioRate)
                    costeDevolucion += bal.devueltos * Math.max(0, balearesRates.devol - devolRate)
                }
                costeEnvio += enviados * envioRate * RECARGO_REEXPEDICION
            }

            const beneficio = facturacion - gastoAds - costePack - costePacking - costeEnvio - costeCOD - costeDevolucion

            if (!yearRows[m]) yearRows[m] = []
            yearRows[m].push({
                facturacion, gastoAds, costePack, costePacking, costeEnvio, costeCOD, costeDevolucion, beneficio,
                recibidos: pedidos, enviados, pendientes: Math.max(0, enviados - entregados - devueltos),
                devueltos, entregados,
            })
        })

        return Object.entries(yearRows)
            .map(([m, rows]) => {
                const t = computeTotals(rows)
                const inversion = t.gastoAds + t.costePack + (t.costePacking || 0) + t.costeEnvio + t.costeCOD + (t.costeDevolucion || 0)
                const roi = inversion > 0 ? (t.beneficio / inversion) * 100 : null
                return { label: MESES[Number(m)], month: Number(m), ...t, roi }
            })
            .filter(m => m.facturacion > 0 || m.gastoAds > 0 || m.enviados > 0)
    }, [tab, ventasRaw, adsRaw, entregasRaw, getFulfillmentForDate, selectedMonth, comprasRaw, productos, costeMedioPonderado, balMap, balearesRates, filtroActivo])

    const monthlyTotals = useMemo(() => {
        if (!monthlyData.length) return null
        const t = computeTotals(monthlyData)
        const inversion = t.gastoAds + t.costePack + (t.costePacking || 0) + t.costeEnvio + t.costeCOD + (t.costeDevolucion || 0)
        t.roi = inversion > 0 ? (t.beneficio / inversion) * 100 : null
        return t
    }, [monthlyData])

    // === DATOS CIERRE (P&L mensual + gastos fijos/variables) ===
    const cierreData = useMemo(() => {
        if (tab !== 'cierre' || !monthlyData.length) return []
        const year = selectedMonth.year
        return monthlyData.map(m => {
            const mesKey = `${year}-${String(m.month + 1).padStart(2, '0')}`
            const mesStart = `${mesKey}-01`
            const mesEnd = `${mesKey}-31`
            // Gastos fijos activos en ese mes
            const gfMes = gastosFijos.reduce((sum, g) => {
                const gStart = g.fecha_inicio || '2000-01-01'
                const gEnd = g.fecha_fin || '2099-12-31'
                if (gStart <= mesEnd && gEnd >= mesStart) {
                    return sum + (Number(g.importe_mensual) || 0)
                }
                return sum
            }, 0)
            // Gastos variables de ese mes
            const gvMes = gastosVariables
                .filter(g => g.fecha && g.fecha.startsWith(mesKey))
                .reduce((sum, g) => sum + (Number(g.importe) || 0), 0)
            const totalGastos = gfMes + gvMes
            const resultadoNeto = m.beneficio - totalGastos
            const pctNeto = m.facturacion > 0 ? (resultadoNeto / m.facturacion) * 100 : null
            const beeping = (m.costePacking || 0) + m.costeEnvio + m.costeCOD + (m.costeDevolucion || 0)
            return {
                ...m,
                beeping,
                gastosFijos: gfMes,
                gastosVariables: gvMes,
                totalGastos,
                resultadoNeto,
                pctNeto,
            }
        })
    }, [tab, monthlyData, gastosFijos, gastosVariables, selectedMonth])

    const cierreTotals = useMemo(() => {
        if (!cierreData.length) return null
        const t = cierreData.reduce((acc, r) => ({
            facturacion: acc.facturacion + r.facturacion,
            beneficio: acc.beneficio + r.beneficio,
            gastosFijos: acc.gastosFijos + r.gastosFijos,
            gastosVariables: acc.gastosVariables + r.gastosVariables,
            totalGastos: acc.totalGastos + r.totalGastos,
            resultadoNeto: acc.resultadoNeto + r.resultadoNeto,
            gastoAds: acc.gastoAds + r.gastoAds,
            costePack: acc.costePack + (r.costePack || 0),
            beeping: acc.beeping + (r.beeping || 0),
        }), { facturacion: 0, beneficio: 0, gastosFijos: 0, gastosVariables: 0, totalGastos: 0, resultadoNeto: 0, gastoAds: 0, costePack: 0, beeping: 0 })
        t.pctNeto = t.facturacion > 0 ? (t.resultadoNeto / t.facturacion) * 100 : null
        t.pctBeneficio = t.facturacion > 0 ? (t.beneficio / t.facturacion) * 100 : null
        return t
    }, [cierreData])

    // === Navegación de meses ===
    const prevMonth = () => setSelectedMonth(p => {
        const m = p.month - 1
        return m < 0 ? { year: p.year - 1, month: 11 } : { ...p, month: m }
    })
    const nextMonth = () => setSelectedMonth(p => {
        const m = p.month + 1
        return m > 11 ? { year: p.year + 1, month: 0 } : { ...p, month: m }
    })

    // === Celda de tabla estilizada ===
    const Td = ({ children, align = 'right', color, bold, style: extra }) => (
        <td className="px-2 py-1.5 text-xs whitespace-nowrap" style={{
            textAlign: align, color: color || 'var(--text-primary)',
            fontWeight: bold ? 600 : 400, ...extra,
        }}>{children}</td>
    )

    // === Fila de totales ===
    const TotalRowPnL = ({ t, label = 'TOTAL' }) => (
        <tr style={{ backgroundColor: 'var(--bg-hover)', borderTop: '2px solid var(--border-color)' }}>
            <Td align="left" bold color="var(--text-primary)">{label}</Td>
            <Td bold color="var(--color-primary-500)">{fmtEur(t.facturacion)}</Td>
            <Td bold color="var(--color-danger)">{fmtEur(-t.gastoAds)}</Td>
            <Td bold color={colorRoas(t.roas)}>{fmtNum(t.roas)}</Td>
            <Td bold>{fmtEur(-t.costePack)}</Td>
            <Td bold>{fmtEur(-(t.costePacking || 0))}</Td>
            <Td bold>{fmtEur(-t.costeEnvio)}</Td>
            <Td bold>{fmtEur(-t.costeCOD)}</Td>
            <Td bold>{fmtEur(-(t.costeDevolucion || 0))}</Td>
            <Td bold color={colorVal(t.beneficio)}>{fmtEur(t.beneficio)}</Td>
            <Td bold color={colorVal(t.pctBeneficio)}>{fmtPct(t.pctBeneficio)}</Td>
            <Td bold color="var(--text-muted)">{fmtPct(t.pctEnvRec)}</Td>
            <Td bold color={colorEntrega(t.pctEntrega)}>{fmtPct(t.pctEntrega)}</Td>
            <Td bold>{fmtEur(t.cpaRecibido)}</Td>
            <Td bold>{fmtEur(t.cpaEnvio)}</Td>
            <Td bold>{fmtEur(t.cpaEntrega)}</Td>
        </tr>
    )

    const TotalRowTracking = ({ t }) => (
        <tr style={{ backgroundColor: 'var(--bg-hover)', borderTop: '2px solid var(--border-color)' }}>
            <Td align="left" bold>Total</Td>
            <Td bold>{t.recibidos}</Td>
            <Td bold>{t.enviados}</Td>
            <Td bold>{t.pendientes}</Td>
            <Td bold>{t.devueltos}</Td>
            <Td bold>{t.entregados}</Td>
        </tr>
    )

    // === Encabezado de tabla ===
    const Th = ({ children, align = 'right' }) => (
        <th className="px-2 py-2 text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap"
            style={{ textAlign: align, color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>
            {children}
        </th>
    )

    // === RENDER ===
    return (
        <div>
            {/* Header */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-5">
                <div>
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Facturación</h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
                        {tab === 'cierre' ? 'Cierre mensual — Resultado neto del ejercicio' : `P&L ${tab === 'mensual' ? 'anual' : 'mensual'} — ${tab === 'diaria' ? 'Vista diaria' : tab === 'semanal' ? 'Vista semanal' : 'Vista mensual'}`}
                    </p>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                    {/* Selector de país */}
                    <div className="flex items-center gap-1 rounded-lg px-1 py-0.5" style={{ backgroundColor: 'var(--bg-hover)' }}>
                        {[{ v: '', label: '🌍 Todos' }, { v: 'ES', label: '🇪🇸 España' }, { v: 'PT', label: '🇵🇹 Portugal' }].map(opt => {
                            const isActive = pais === opt.v
                            return (
                                <button
                                    key={opt.v || 'todos'}
                                    onClick={() => setPais(opt.v)}
                                    style={{
                                        padding: '4px 10px', fontSize: 11, fontWeight: 600,
                                        borderRadius: 7, border: 'none', cursor: 'pointer', transition: 'all 0.15s',
                                        backgroundColor: isActive ? 'rgba(99,102,241,0.2)' : 'transparent',
                                        color: isActive ? 'var(--color-primary-400)' : 'var(--text-muted)',
                                    }}
                                >
                                    {opt.label}
                                </button>
                            )
                        })}
                    </div>

                    {/* Selector de producto — un chip por producto base (ES+PT juntos) */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                            onClick={() => setProductoBase('')}
                            style={{
                                display: 'flex', alignItems: 'center', gap: 5,
                                padding: '5px 10px', fontSize: 11, fontWeight: 600,
                                borderRadius: 8, border: '1px solid',
                                cursor: 'pointer', transition: 'all 0.15s',
                                borderColor: productoBase === '' ? 'var(--color-primary-500)' : 'var(--border-color)',
                                backgroundColor: productoBase === '' ? 'rgba(99,102,241,0.15)' : 'var(--bg-card)',
                                color: productoBase === '' ? 'var(--color-primary-400)' : 'var(--text-muted)',
                            }}
                        >
                            📊 Todos
                        </button>
                        {productosBase.filter(bp => {
                            if (pais === 'PT') return bp.ptId != null
                            if (pais === 'ES') return bp.esId != null
                            return true
                        }).map(bp => {
                            const isActive = productoBase === bp.base
                            // CPA 3d por país (badge 🇪🇸 y 🇵🇹 separados, a simple vista)
                            const cpaOf = (id) => {
                                const r = id ? yesterdayCpa[id] : null
                                return r && r.pedidos > 0 ? r.gasto / r.pedidos : null
                            }
                            const cpaES = pais !== 'PT' ? cpaOf(bp.esId) : null
                            const cpaPT = pais !== 'ES' ? cpaOf(bp.ptId) : null
                            const badgeStyle = (v) => ({
                                fontSize: 9, fontWeight: 600, marginLeft: 2,
                                padding: '1px 4px', borderRadius: 4,
                                backgroundColor: 'rgba(255,255,255,0.06)',
                                color: v < 7 ? '#10b981' : v <= 9 ? '#f59e0b' : '#ef4444',
                                cursor: 'pointer',
                            })
                            return (
                                <button
                                    key={bp.base}
                                    onClick={() => setProductoBase(isActive ? '' : bp.base)}
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: 5,
                                        padding: '5px 10px', fontSize: 11, fontWeight: isActive ? 600 : 500,
                                        borderRadius: 8, border: '1px solid',
                                        cursor: 'pointer', transition: 'all 0.15s',
                                        borderColor: isActive ? (bp.color || '#8b5cf6') : 'var(--border-color)',
                                        backgroundColor: isActive ? `${bp.color || '#8b5cf6'}22` : 'var(--bg-card)',
                                        color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                                    }}
                                >
                                    <span style={{
                                        width: 7, height: 7, borderRadius: '50%',
                                        backgroundColor: bp.color || '#8b5cf6',
                                        display: 'inline-block', flexShrink: 0,
                                    }} />
                                    <span>{bp.nombre}</span>
                                    {cpaES != null && (
                                        <span style={badgeStyle(cpaES)} title="Ver este producto solo España (1 clic)"
                                            onClick={e => { e.stopPropagation(); setProductoBase(bp.base); setPais('ES') }}>
                                            {cpaPT != null ? '🇪🇸 ' : ''}{cpaES.toFixed(1)}€
                                        </span>
                                    )}
                                    {cpaPT != null && (
                                        <span style={badgeStyle(cpaPT)} title="Ver este producto solo Portugal (1 clic)"
                                            onClick={e => { e.stopPropagation(); setProductoBase(bp.base); setPais('PT') }}>
                                            🇵🇹 {cpaPT.toFixed(1)}€
                                        </span>
                                    )}
                                </button>
                            )
                        })}
                        <span style={{ fontSize: 9, color: 'var(--text-muted)', alignSelf: 'center', marginLeft: 4 }}>CPA 3d</span>
                    </div>

                    {/* Navegación de mes */}
                    <div className="flex items-center gap-1 rounded-lg px-1 py-0.5" style={{ backgroundColor: 'var(--bg-hover)' }}>
                        <button onClick={prevMonth} className="p-1.5 rounded-md hover:opacity-70 transition-opacity"
                            style={{ color: 'var(--text-secondary)' }}>
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                            </svg>
                        </button>
                        <span className="text-sm font-semibold px-2 min-w-[130px] text-center" style={{ color: 'var(--text-primary)' }}>
                            {(tab === 'mensual' || tab === 'cierre') ? selectedMonth.year : `${MESES[selectedMonth.month]} ${selectedMonth.year}`}
                        </span>
                        <button onClick={nextMonth} className="p-1.5 rounded-md hover:opacity-70 transition-opacity"
                            style={{ color: 'var(--text-secondary)' }}>
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                            </svg>
                        </button>
                    </div>
                </div>
            </div>

            {/* KPI Summary + Charts Section */}
            {!loading && tab !== 'cierre' && (() => {
                const sourceData = (tab === 'mensual') ? monthlyData : dailyData
                const totals = (tab === 'mensual') ? monthlyTotals : dailyTotals
                if (!totals) return null
                const prev = prevTotals

                // Calcular CMP del periodo (ámbito = filtro actual; variantes PT resuelven al producto ES)
                const cmpPeriodo = (() => {
                    const scope = filtroActivo ? selectedIds : productos.map(p => p.id)
                    const baseIds = [...new Set(scope.map(id => baseIdMap[id] || id))]
                    let totalCoste = 0, totalUds = 0
                    baseIds.forEach(pid => {
                        const relevantes = comprasRaw.filter(c =>
                            c.producto_id === pid && (c.fecha_real_llegada || '2000-01-01') <= dateRange.fin
                        )
                        totalUds += relevantes.reduce((s, c) => s + (Number(c.unidades) || 0), 0)
                        totalCoste += relevantes.reduce((s, c) => s + ((Number(c.unidades) || 0) * (Number(c.coste_unitario) || 0)), 0)
                    })
                    if (totalUds > 0) return totalCoste / totalUds
                    // Fallback sin filtro de fecha (mismo criterio que costeMedioPonderado)
                    baseIds.forEach(pid => {
                        const todas = comprasRaw.filter(c => c.producto_id === pid)
                        totalUds += todas.reduce((s, c) => s + (Number(c.unidades) || 0), 0)
                        totalCoste += todas.reduce((s, c) => s + ((Number(c.unidades) || 0) * (Number(c.coste_unitario) || 0)), 0)
                    })
                    return totalUds > 0 ? totalCoste / totalUds : 0
                })()

                const ticketMedio = totals.entregados > 0 ? totals.facturacion / totals.entregados : 0
                const beneficioPorPedido = totals.entregados > 0 ? totals.beneficio / totals.entregados : 0
                const costeMedioEnvioPack = totals.enviados > 0 ? (totals.costeEnvio + (totals.costePacking || 0)) / totals.enviados : 0

                const prevTicketMedio = prev && prev.entregados > 0 ? prev.facturacion / prev.entregados : 0
                const prevBeneficioPorPedido = prev && prev.entregados > 0 ? prev.beneficio / prev.entregados : 0
                const prevCosteMedioEnvioPack = prev && prev.enviados > 0 ? (prev.costeEnvio + (prev.costePacking || 0)) / prev.enviados : 0

                const delta = (curr, prevVal, invertColor = false) => {
                    if (prevVal == null || prevVal === 0 || curr == null) return null
                    const pct = ((curr - prevVal) / Math.abs(prevVal)) * 100
                    const isUp = pct > 0
                    const isGood = invertColor ? !isUp : isUp
                    return { pct, label: `${isUp ? '+' : ''}${pct.toFixed(1)}%`, color: isGood ? '#10b981' : '#ef4444', arrow: isUp ? '▲' : '▼' }
                }
                const deltaPP = (curr, prevVal) => {
                    if (prevVal == null || curr == null) return null
                    const diff = curr - prevVal
                    const isUp = diff > 0
                    return { pct: diff, label: `${isUp ? '+' : ''}${diff.toFixed(1)}pp`, color: isUp ? '#10b981' : '#ef4444', arrow: isUp ? '▲' : '▼' }
                }

                // === Per-product breakdown (only when "Todos" selected) ===
                // Agrupa por producto base (ES+PT) respetando el filtro de país
                const byProd = !productoBase ? productosBase.map(bp => {
                    const idsScope = (pais === 'PT' ? [bp.ptId] : pais === 'ES' ? [bp.esId] : bp.ids).filter(Boolean)
                    const idsSet = new Set(idsScope)
                    if (!idsScope.length) return null
                    const p = { id: bp.esId || idsScope[0], nombre: bp.nombre, color: bp.color, slug: bp.base }
                    const pVentas = ventasRaw.filter(v => idsSet.has(v.producto_id))
                    const pAds = adsRaw.filter(a => idsSet.has(a.producto_id))
                    const pEntregas = entregasRaw.filter(e => idsSet.has(e.producto_id))
                    const pedidos = pVentas.reduce((s, v) => s + (Number(v.pedidos_totales) || 0), 0)
                    const gasto = pAds.reduce((s, a) => s + (Number(a.gasto) || 0), 0)
                    const enviados = pEntregas.reduce((s, e) => s + (Number(e.enviados) || 0), 0)
                    const entregados = pEntregas.reduce((s, e) => s + (Number(e.entregados) || 0), 0)
                    const devueltos = pEntregas.reduce((s, e) => s + (Number(e.devueltos) || 0), 0)
                    const avgPrice = (() => {
                        const tr = pVentas.reduce((s, v) => s + (Number(v.ingresos_brutos) || 0), 0)
                        const activeOrd = pVentas.reduce((s, v) => s + (Number(v.pedidos_2x1) || 0) + (Number(v.pedidos_4x2) || 0), 0)
                        return activeOrd > 0 ? tr / activeOrd : 0
                    })()
                    const facturacion = entregados * avgPrice
                    const c = p.color || (p.slug === 'arrugas' ? '#ec4899' : p.slug === 'ojeras' ? '#f59e0b' : '#8b5cf6')
                    const cpa = pedidos > 0 ? gasto / pedidos : null
                    const ticket = entregados > 0 ? facturacion / entregados : 0
                    const pctEntrega = enviados > 0 ? (entregados / enviados) * 100 : null

                    const bp2x1 = pVentas.reduce((s, v) => s + (Number(v.pedidos_2x1) || 0), 0)
                    const bp4x2 = pVentas.reduce((s, v) => s + (Number(v.pedidos_4x2) || 0), 0)
                    const physicalUnitsPerOrder = (bp2x1 + bp4x2) > 0 ? (bp2x1 * 2 + bp4x2 * 4) / (bp2x1 + bp4x2) : 2
                    let totalCostePack = 0, totalPacking = 0, totalEnvio = 0, totalCOD = 0, totalDevol = 0
                    const fechasEntregas = [...new Set(pEntregas.map(e => e.fecha))]
                    fechasEntregas.forEach(fecha => {
                        const dayEntregas = pEntregas.filter(e => e.fecha === fecha)
                        const dayEnviados = dayEntregas.reduce((s, e) => s + (Number(e.enviados) || 0), 0)
                        const dayEntregados = dayEntregas.reduce((s, e) => s + (Number(e.entregados) || 0), 0)
                        const dayDevueltos = dayEntregas.reduce((s, e) => s + (Number(e.devueltos) || 0), 0)
                        const cmpAtDate = costeMedioPonderado(p.id, fecha)
                        totalCostePack += dayEntregados * physicalUnitsPerOrder * cmpAtDate
                        const { ff } = getFulfillmentForDate(fecha)
                        const packingBase = Number(ff?.coste_packing_iva) || 0
                        const udAdicional = Number(ff?.coste_unidad_adicional_iva) || 0
                        const envioRate = Number(ff?.coste_envio_iva) || 0
                        const codRate = Number(ff?.tarifa_cod_iva) || 0
                        const devolRate = Number(ff?.coste_total_devolucion) || (Number(ff?.coste_envio_devolucion_iva) || 0) + (Number(ff?.coste_packing_devolucion_iva) || 0)
                        const packPerOrder = packingBase + Math.max(0, physicalUnitsPerOrder - 1) * udAdicional
                        totalPacking += dayEnviados * packPerOrder
                        totalEnvio += dayEnviados * envioRate
                        totalCOD += dayEntregados * codRate
                        totalDevol += dayDevueltos * devolRate
                    })
                    const beneficio = facturacion - gasto - totalCostePack - totalPacking - totalEnvio - totalCOD - totalDevol
                    const beneficioPed = entregados > 0 ? beneficio / entregados : 0
                    const margenNeto = facturacion > 0 ? (beneficio / facturacion) * 100 : 0

                    return { nombre: p.nombre, color: c, facturacion, pedidos, gasto, enviados, entregados, devueltos, cpa, ticket, pctEntrega, beneficio, beneficioPed, margenNeto, _esId: p.id, _ids: idsScope }
                }).filter(p => p && (p.facturacion > 0 || p.pedidos > 0)) : []

                // Helper: filter out zero-value byProduct items to save space
                const filterBP = (items, opts = {}) => {
                    const { valueField = 'value', keepNonZeroOnly = true } = opts
                    if (!keepNonZeroOnly) return items
                    return items.filter(p => {
                        const v = p[valueField]
                        if (v === '—' || v === '0,00 €' || v === '0.00 €' || v === '0 env.' || v === '0,00%') return false
                        // Parse numeric: "1,35 €" → 1.35
                        const num = parseFloat(String(v).replace(/[^0-9,.-]/g, '').replace(',', '.'))
                        if (!isNaN(num) && num === 0) return false
                        return true
                    })
                }

                const allKpis = [
                    {
                        label: 'Facturación Total',
                        value: fmtEur(totals.facturacion),
                        sub: `${totals.entregados || 0} pedidos entregados`,
                        icon: '💳',
                        color: 'var(--color-primary-500)',
                        delta: delta(totals.facturacion, prev?.facturacion),
                        byProduct: filterBP(byProd.map(p => ({ nombre: p.nombre, color: p.color, value: fmtEur(p.facturacion), pct: totals.facturacion > 0 ? `${((p.facturacion / totals.facturacion) * 100).toFixed(0)}%` : '' }))),
                    },
                    {
                        label: 'Ticket Medio',
                        value: fmtEur(ticketMedio),
                        sub: 'Por pedido entregado',
                        icon: '🎫',
                        color: 'var(--color-info)',
                        delta: delta(ticketMedio, prevTicketMedio),
                        byProduct: filterBP(byProd.map(p => ({ nombre: p.nombre, color: p.color, value: fmtEur(p.ticket) }))),
                    },
                    {
                        label: 'CPA Recibido',
                        value: fmtEur(totals.cpaRecibido),
                        sub: `${totals.recibidos || 0} pedidos recibidos`,
                        icon: '🎯',
                        color: totals.cpaRecibido != null && totals.cpaRecibido < 5 ? 'var(--color-success)' : 'var(--color-warning)',
                        delta: delta(totals.cpaRecibido, prev?.cpaRecibido, true),
                        byProduct: filterBP(byProd.map(p => ({ nombre: p.nombre, color: p.color, value: p.cpa != null ? fmtEur(p.cpa) : '—' }))),
                    },
                    {
                        label: 'Tasa Entrega',
                        value: fmtPct(totals.pctEntrega),
                        sub: `${totals.entregados || 0} / ${totals.enviados || 0} enviados`,
                        icon: '📬',
                        color: colorEntrega(totals.pctEntrega),
                        delta: deltaPP(totals.pctEntrega, prev?.pctEntrega),
                        byProduct: filterBP(byProd.map(p => ({ nombre: p.nombre, color: p.color, value: p.pctEntrega != null ? fmtPct(p.pctEntrega) : '—' }))),
                    },
                    {
                        label: 'Beneficio Total',
                        value: fmtEur(totals.beneficio),
                        sub: totals.facturacion > 0 ? `${((totals.beneficio / totals.facturacion) * 100).toFixed(1)}% sobre facturación` : '—',
                        icon: '📈',
                        color: totals.beneficio > 0 ? 'var(--color-success)' : 'var(--color-danger)',
                        delta: delta(totals.beneficio, prev?.beneficio),
                        byProduct: filterBP(byProd.map(p => ({ nombre: p.nombre, color: p.beneficio >= 0 ? p.color : 'var(--color-danger)', value: fmtEur(p.beneficio), pct: `${p.margenNeto.toFixed(0)}%` }))),
                    },
                    {
                        label: 'Beneficio/Pedido',
                        value: fmtEur(beneficioPorPedido),
                        sub: beneficioPorPedido > 0
                            ? `${((beneficioPorPedido / ticketMedio) * 100).toFixed(1)}% margen neto`
                            : 'Margen negativo',
                        icon: '💰',
                        color: beneficioPorPedido > 0 ? 'var(--color-success)' : 'var(--color-danger)',
                        delta: delta(beneficioPorPedido, prevBeneficioPorPedido),
                        byProduct: filterBP(byProd.map(p => ({ nombre: p.nombre, color: p.beneficioPed >= 0 ? p.color : 'var(--color-danger)', value: fmtEur(p.beneficioPed), pct: `${p.margenNeto.toFixed(0)}%` }))),
                    },
                    (() => {
                        // Calcular unidades físicas medias por pedido para el periodo
                        const t2x1 = ventasRaw.reduce((s, v) => s + (Number(v.pedidos_2x1) || 0), 0)
                        const t4x2 = ventasRaw.reduce((s, v) => s + (Number(v.pedidos_4x2) || 0), 0)
                        const udsPerOrder = (t2x1 + t4x2) > 0 ? (t2x1 * 2 + t4x2 * 4) / (t2x1 + t4x2) : 2
                        const costePack = cmpPeriodo * udsPerOrder
                        return {
                            label: 'Coste Mercancía/ped',
                            value: fmtEur(costePack),
                            sub: `${fmtEur(cmpPeriodo)}/ud × ${udsPerOrder % 1 === 0 ? udsPerOrder : udsPerOrder.toFixed(1)} ud/ped`,
                            icon: '📦',
                            color: 'var(--color-warning)',
                            byProduct: filterBP(byProd.map(p => {
                                const cmp = costeMedioPonderado(p._esId, dateRange.fin)
                                const pV = ventasRaw.filter(v => p._ids.includes(v.producto_id))
                                const p2x1 = pV.reduce((s, v) => s + (Number(v.pedidos_2x1) || 0), 0)
                                const p4x2 = pV.reduce((s, v) => s + (Number(v.pedidos_4x2) || 0), 0)
                                const pUds = (p2x1 + p4x2) > 0 ? (p2x1 * 2 + p4x2 * 4) / (p2x1 + p4x2) : 2
                                return { nombre: p.nombre, color: p.color, value: fmtEur(cmp * pUds) }
                            })),
                        }
                    })(),
                    {
                        label: 'Coste Envío+Pack/ped',
                        value: fmtEur(costeMedioEnvioPack),
                        sub: `${totals.enviados || 0} envíos realizados`,
                        icon: '🚚',
                        color: 'var(--text-secondary)',
                        delta: delta(costeMedioEnvioPack, prevCosteMedioEnvioPack, true),
                        byProduct: filterBP(byProd.map(p => ({ nombre: p.nombre, color: p.color, value: `${p.enviados} env.` }))),
                    },
                ]

                // === Chart data from dailyData ===
                const chartData = sourceData.filter(r => r.recibidos > 0 || r.enviados > 0 || r.entregados > 0 || r.facturacion > 0).map(r => {
                    const d = new Date(r.fecha)
                    const dia = `${d.getDate()} ${MESES[d.getMonth()]?.slice(0, 3).toLowerCase()}`
                    return {
                        dia,
                        fecha: r.fecha,
                        total: r.recibidos,
                        enviados: r.enviados,
                        pendientes: r.pendientes,
                        devueltos: r.devueltos,
                        entregados: r.entregados,
                        facturacion: r.facturacion,
                        gastoMeta: r.gastoAds,
                        fulEnvio: (r.costePacking || 0) + r.costeEnvio,
                        beneficio: r.beneficio,
                    }
                })

                // Totals for chart legends
                const cTotalPed = chartData.reduce((s, d) => s + d.total, 0)
                const cEnviados = chartData.reduce((s, d) => s + d.enviados, 0)
                const cDevueltos = chartData.reduce((s, d) => s + d.devueltos, 0)
                const cEntregados = chartData.reduce((s, d) => s + d.entregados, 0)
                const cTotalFact = chartData.reduce((s, d) => s + d.facturacion, 0)
                const cTotalBen = chartData.reduce((s, d) => s + d.beneficio, 0)
                const cPctMargen = cTotalFact > 0 ? (cTotalBen / cTotalFact * 100) : 0

                // Variation vs previous period
                const prevTotal = prev ? prev.recibidos : 0
                const pctVarPedidos = prevTotal > 0 ? ((cTotalPed - prevTotal) / prevTotal * 100) : null

                const KpiCard = ({ kpi }) => (
                    <div className="card px-3 py-2.5" style={{ overflow: 'hidden' }}>
                        <div className="flex items-center gap-1.5 mb-0.5">
                            <span className="text-sm flex-shrink-0">{kpi.icon}</span>
                            <span className="text-[10px] font-medium uppercase tracking-wider whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                                {kpi.label}
                            </span>
                        </div>
                        <div className="flex items-baseline gap-1.5">
                            <div className="text-lg font-bold whitespace-nowrap" style={{ color: kpi.color }}>
                                {kpi.value}
                            </div>
                            {kpi.delta && (
                                <span className="text-[10px] font-semibold whitespace-nowrap" style={{ color: kpi.delta.color }}>
                                    {kpi.delta.arrow} {kpi.delta.label}
                                </span>
                            )}
                        </div>
                        <div className="text-[10px] mt-0.5 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                            {kpi.sub}
                        </div>
                        {kpi.byProduct && kpi.byProduct.length > 0 && (
                            <div className="flex items-center gap-2 mt-1.5 pt-1.5 flex-wrap" style={{ borderTop: '1px solid var(--border-light)' }}>
                                {kpi.byProduct.map((p, j) => (
                                    <div key={j} className="flex items-center gap-1 whitespace-nowrap">
                                        <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>{p.nombre?.split(' ')[0]}</span>
                                        <span className="text-[10px] font-semibold" style={{ color: p.color }}>{p.value}</span>
                                        {p.pct && <span className="text-[8px]" style={{ color: 'var(--text-muted)' }}>({p.pct})</span>}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )

                const fmtDia = (d) => `${new Date(d).getDate()} ${MESES[new Date(d).getMonth()]?.slice(0, 3).toLowerCase()}`

                // Block toggle header component
                const BlockHeader = ({ label, icon, open, onToggle, badge, compact }) => (
                    <div
                        onClick={onToggle}
                        className="flex items-center justify-between px-2 py-1 rounded-md"
                        style={{ cursor: 'pointer', backgroundColor: 'var(--bg-hover)', userSelect: 'none', marginBottom: open ? 6 : 0 }}>
                        <div className="flex items-center gap-1.5">
                            <span style={{ fontSize: 8, color: 'var(--text-muted)', transition: 'transform 0.2s', transform: open ? 'rotate(90deg)' : 'rotate(0deg)', display: 'inline-block' }}>▶</span>
                            <span className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>{icon} {label}</span>
                        </div>
                        {badge}
                    </div>
                )

                // Determine grid layout
                const bothOpen = showKpiBlock && showChartBlock
                const noneOpen = !showKpiBlock && !showChartBlock

                return (
                    <div className="mb-3">
                        {/* Collapsed headers row (when both closed) */}
                        {noneOpen && (
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: 6 }}>
                                <BlockHeader
                                    label="KPIs" icon="📊" open={false}
                                    onToggle={() => setShowKpiBlock(true)}
                                    badge={<span className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(59,130,246,0.12)', color: '#3b82f6' }}>Fact. {fmtEur(totals.facturacion)} · Benef. {fmtEur(totals.beneficio)}</span>}
                                />
                                <BlockHeader
                                    label="Gráficos" icon="📈" open={false}
                                    onToggle={() => setShowChartBlock(true)}
                                    badge={<span className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(16,185,129,0.12)', color: '#10b981' }}>{cTotalPed} ped. · {cPctMargen.toFixed(1)}% margen</span>}
                                />
                            </div>
                        )}

                        {/* Grid container for the two blocks */}
                        {!noneOpen && (
                        <div style={{
                            display: 'grid',
                            gridTemplateColumns: bothOpen ? 'minmax(0, 1fr) minmax(0, 1fr)' : '1fr',
                            gap: '12px',
                        }} className="facturacion-kpi-grid">

                            {/* BLOCK 1: KPIs */}
                            <div>
                                <BlockHeader
                                    label="KPIs del periodo" icon="📊"
                                    open={showKpiBlock}
                                    onToggle={() => setShowKpiBlock(v => !v)}
                                    badge={showKpiBlock ? null : (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(59,130,246,0.12)', color: '#3b82f6' }}>
                                            Fact. {fmtEur(totals.facturacion)} · Benef. {fmtEur(totals.beneficio)}
                                        </span>
                                    )}
                                />
                                {showKpiBlock && (
                                    <div style={{ display: 'grid', gridTemplateColumns: bothOpen ? '1fr 1fr' : 'repeat(4, 1fr)', gap: '10px', alignContent: 'start' }}>
                                        {allKpis.map((kpi, i) => <KpiCard key={i} kpi={kpi} />)}
                                    </div>
                                )}
                            </div>

                            {/* BLOCK 2: Charts */}
                            <div>
                                <BlockHeader
                                    label="Gráficos del periodo" icon="📈"
                                    open={showChartBlock}
                                    onToggle={() => setShowChartBlock(v => !v)}
                                    badge={showChartBlock ? null : (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ backgroundColor: 'rgba(16,185,129,0.12)', color: '#10b981' }}>
                                            {cTotalPed} ped. · {cPctMargen.toFixed(1)}% margen
                                        </span>
                                    )}
                                />
                                {showChartBlock && (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                        {/* Pedidos del periodo */}
                                        <div className="card" style={{ padding: '12px 14px' }}>
                                            <div className="flex items-center justify-between mb-1">
                                                <div className="flex items-center gap-2">
                                                    <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>📦 Pedidos del periodo</h3>
                                                    <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>{dateRange.inicio && dateRange.fin ? `${fmtDia(dateRange.inicio)} — ${fmtDia(dateRange.fin)}` : ''}</span>
                                                </div>
                                                {pctVarPedidos !== null && (
                                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                                                        style={{
                                                            backgroundColor: pctVarPedidos >= 0 ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
                                                            color: pctVarPedidos >= 0 ? '#10b981' : '#ef4444',
                                                        }}>
                                                        {pctVarPedidos >= 0 ? '↑' : '↓'} {Math.abs(pctVarPedidos).toFixed(1)}% vs ant.
                                                    </span>
                                                )}
                                            </div>
                                            <div style={{ height: 140 }}>
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <LineChart data={chartData}>
                                                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                                        <XAxis dataKey="dia" tick={{ fontSize: 9, fill: 'var(--text-muted)' }} interval="preserveStartEnd" />
                                                        <YAxis tick={{ fontSize: 9, fill: 'var(--text-muted)' }} width={25} />
                                                        <Tooltip content={({ active, payload }) => {
                                                            if (active && payload && payload.length) {
                                                                const d = payload[0]?.payload
                                                                return (
                                                                    <div className="rounded-lg p-2 text-[10px] shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', minWidth: 150 }}>
                                                                        <p className="font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>{d.dia}</p>
                                                                        <div className="space-y-0.5">
                                                                            <div className="flex justify-between gap-3"><span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: '#3b82f6' }} />Total</span><strong>{d.total}</strong></div>
                                                                            <div className="flex justify-between gap-3"><span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: '#f59e0b' }} />Enviados</span><strong>{d.enviados}</strong></div>
                                                                            <div className="flex justify-between gap-3"><span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: '#ef4444' }} />Devueltos</span><strong style={{ color: '#ef4444' }}>{d.devueltos}</strong></div>
                                                                            <div className="flex justify-between gap-3"><span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: '#10b981' }} />Entregados</span><strong style={{ color: '#10b981' }}>{d.entregados}</strong></div>
                                                                        </div>
                                                                    </div>
                                                                )
                                                            }
                                                            return null
                                                        }} />
                                                        <Line type="monotone" dataKey="total" stroke="#3b82f6" strokeWidth={2} dot={false} />
                                                        <Line type="monotone" dataKey="enviados" stroke="#f59e0b" strokeWidth={1.5} dot={false} />
                                                        <Line type="monotone" dataKey="devueltos" stroke="#ef4444" strokeWidth={1} strokeDasharray="4 4" dot={false} />
                                                        <Line type="monotone" dataKey="entregados" stroke="#10b981" strokeWidth={1.5} dot={false} />
                                                    </LineChart>
                                                </ResponsiveContainer>
                                            </div>
                                            <div className="flex gap-3 mt-1 flex-wrap">
                                                {[
                                                    { label: 'Total', value: cTotalPed, color: '#3b82f6' },
                                                    { label: 'Env.', value: cEnviados, color: '#f59e0b' },
                                                    { label: 'Dev.', value: cDevueltos, color: '#ef4444' },
                                                    { label: 'Entg.', value: cEntregados, color: '#10b981' },
                                                ].map(it => (
                                                    <div key={it.label} className="flex items-center gap-1">
                                                        <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: it.color }} />
                                                        <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>{it.label}</span>
                                                        <span className="text-[10px] font-bold" style={{ color: it.color }}>{it.value}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>

                                        {/* P&L del periodo */}
                                        <div className="card" style={{ padding: '12px 14px' }}>
                                            <div className="flex items-center justify-between mb-1">
                                                <div className="flex items-center gap-2">
                                                    <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>💰 P&L del periodo</h3>
                                                </div>
                                                {cTotalFact > 0 && (
                                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                                                        style={{
                                                            backgroundColor: cTotalBen >= 0 ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
                                                            color: cTotalBen >= 0 ? '#10b981' : '#ef4444',
                                                        }}>
                                                        {cTotalBen >= 0 ? '↑' : '↓'} {cPctMargen.toFixed(1)}% margen
                                                    </span>
                                                )}
                                            </div>
                                            <div style={{ height: 140 }}>
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <AreaChart data={chartData}>
                                                        <defs>
                                                            <linearGradient id="colorFactF" x1="0" y1="0" x2="0" y2="1">
                                                                <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.15} />
                                                                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                                                            </linearGradient>
                                                            <linearGradient id="colorBenefF" x1="0" y1="0" x2="0" y2="1">
                                                                <stop offset="5%" stopColor="#10b981" stopOpacity={0.15} />
                                                                <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                                                            </linearGradient>
                                                        </defs>
                                                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                                                        <XAxis dataKey="dia" tick={{ fontSize: 9, fill: 'var(--text-muted)' }} interval="preserveStartEnd" />
                                                        <YAxis tick={{ fontSize: 9, fill: 'var(--text-muted)' }} width={35}
                                                            tickFormatter={v => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(0)} />
                                                        <Tooltip content={({ active, payload }) => {
                                                            if (active && payload && payload.length) {
                                                                const d = payload[0]?.payload
                                                                const fmtT = v => v.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + '€'
                                                                return (
                                                                    <div className="rounded-lg p-2 text-[10px] shadow-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', minWidth: 160 }}>
                                                                        <p className="font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>{d.dia}</p>
                                                                        <div className="space-y-0.5">
                                                                            <div className="flex justify-between gap-3"><span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: '#3b82f6' }} />Fact.</span><strong style={{ color: '#3b82f6' }}>{fmtT(d.facturacion)}</strong></div>
                                                                            <div className="flex justify-between gap-3"><span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: '#ef4444' }} />Ads</span><strong style={{ color: '#ef4444' }}>{fmtT(d.gastoMeta)}</strong></div>
                                                                            <div className="flex justify-between gap-3"><span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: '#f59e0b' }} />Ful+Env</span><strong style={{ color: '#f59e0b' }}>{fmtT(d.fulEnvio)}</strong></div>
                                                                            <div className="flex justify-between gap-3 pt-0.5 mt-0.5" style={{ borderTop: '1px solid var(--border-light)' }}>
                                                                                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: '#10b981' }} />Benef.</span>
                                                                                <strong style={{ color: d.beneficio >= 0 ? '#10b981' : '#ef4444' }}>{fmtT(d.beneficio)}</strong>
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                )
                                                            }
                                                            return null
                                                        }} />
                                                        <Area type="monotone" dataKey="facturacion" stroke="#3b82f6" fill="url(#colorFactF)" strokeWidth={2} />
                                                        <Line type="monotone" dataKey="gastoMeta" stroke="#ef4444" strokeWidth={1.5} dot={false} />
                                                        <Line type="monotone" dataKey="fulEnvio" stroke="#f59e0b" strokeWidth={1.5} dot={false} />
                                                        <Area type="monotone" dataKey="beneficio" stroke="#10b981" fill="url(#colorBenefF)" strokeWidth={2} />
                                                        <ReferenceLine y={0} stroke="var(--text-muted)" strokeDasharray="3 3" />
                                                    </AreaChart>
                                                </ResponsiveContainer>
                                            </div>
                                            <div className="flex gap-3 mt-1 flex-wrap">
                                                {[
                                                    { label: 'Fact.', value: cTotalFact, color: '#3b82f6' },
                                                    { label: 'Ads', value: chartData.reduce((s, d) => s + d.gastoMeta, 0), color: '#ef4444' },
                                                    { label: 'Ful+Env', value: chartData.reduce((s, d) => s + d.fulEnvio, 0), color: '#f59e0b' },
                                                    { label: 'Benef.', value: cTotalBen, color: '#10b981' },
                                                ].map(it => (
                                                    <div key={it.label} className="flex items-center gap-1">
                                                        <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: it.color }} />
                                                        <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>{it.label}</span>
                                                        <span className="text-[10px] font-bold" style={{ color: it.color }}>
                                                            {it.value.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}€
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                        )}
                    </div>
                )
            })()}

            {/* Responsive CSS for facturacion grid */}
            <style jsx>{`
                @media (max-width: 1024px) {
                    .facturacion-kpi-grid {
                        grid-template-columns: 1fr !important;
                    }
                }
            `}</style>

            {/* Tabs */}
            <div className="flex gap-1 mb-4 p-1 rounded-lg" style={{ backgroundColor: 'var(--bg-hover)', display: 'inline-flex' }}>
                {[
                    { key: 'diaria', label: 'Diaria' },
                    { key: 'semanal', label: 'Semanal' },
                    { key: 'mensual', label: 'Mensual' },
                    { key: 'cierre', label: '📊 Cierre' },
                ].map(t => (
                    <button
                        key={t.key}
                        onClick={() => setTab(t.key)}
                        className="px-4 py-1.5 rounded-md text-sm font-medium transition-all"
                        style={{
                            backgroundColor: tab === t.key ? 'var(--bg-card)' : 'transparent',
                            color: tab === t.key ? 'var(--text-primary)' : 'var(--text-muted)',
                            boxShadow: tab === t.key ? 'var(--shadow-sm)' : 'none',
                        }}
                    >{t.label}</button>
                ))}
            </div>

            {/* Loading */}
            {loading ? (
                <div className="flex items-center justify-center py-16">
                    <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                        <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                        <span>Cargando datos...</span>
                    </div>
                </div>
            ) : (
                <>
                    {/* ========== VISTA DIARIA ========== */}
                    {tab === 'diaria' && (
                        <div className="flex gap-4 items-start">
                            {/* Tabla P&L principal */}
                            <div className="card flex-1 overflow-hidden" style={{ minWidth: 0 }}>
                                <div className="overflow-x-auto">
                                    <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                                        <thead>
                                            <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                                                <Th align="left">Fecha</Th>
                                                <Th>Facturación</Th>
                                                <Th>Ads</Th>
                                                <Th>ROAS</Th>
                                                <Th>Mercancía</Th>
                                                <Th>Packing</Th>
                                                <Th>Envío</Th>
                                                <Th>COD</Th>
                                                <Th>Devol</Th>
                                                <Th>Beneficio (€)</Th>
                                                <Th>% Beneficio</Th>
                                                <Th>% Envío</Th>
                                                <Th>% Entrega</Th>
                                                <Th>CPA Recib</Th>
                                                <Th>CPA Envío</Th>
                                                <Th>CPA Entrega</Th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {dailyData.map((row, i) => {
                                                const hasData = row.facturacion > 0 || row.gastoAds > 0 || row.enviados > 0
                                                return (
                                                    <tr key={row.fecha}
                                                        style={{
                                                            borderBottom: '1px solid var(--border-light)',
                                                            opacity: hasData ? 1 : 0.4,
                                                        }}
                                                        onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)'}
                                                        onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                                                    >
                                                        <Td align="left" color="var(--text-secondary)">
                                                            {row.fechaObj.getDate()}-{MESES[row.fechaObj.getMonth()].slice(0, 3).toLowerCase()}
                                                        </Td>
                                                        <Td color="var(--text-primary)" bold={row.facturacion > 0}>
                                                            {hasData ? fmtEur(row.facturacion) : ''}
                                                        </Td>
                                                        <Td color="var(--color-danger)">
                                                            {row.gastoAds > 0 ? fmtEur(-row.gastoAds) : hasData ? '0,00 €' : ''}
                                                        </Td>
                                                        <Td color={colorRoas(row.roas)}>{hasData ? fmtNum(row.roas) : ''}</Td>
                                                        <Td>{row.costePack > 0 ? fmtEur(-row.costePack) : hasData ? '0,00 €' : ''}</Td>
                                                        <Td>{row.costePacking > 0 ? fmtEur(-row.costePacking) : hasData ? '0,00 €' : ''}</Td>
                                                        <Td>{row.costeEnvio > 0 ? fmtEur(-row.costeEnvio) : hasData ? '0,00 €' : ''}</Td>
                                                        <Td>{row.costeCOD > 0 ? fmtEur(-row.costeCOD) : hasData ? '0,00 €' : ''}</Td>
                                                        <Td>{row.costeDevolucion > 0 ? fmtEur(-row.costeDevolucion) : hasData ? '0,00 €' : ''}</Td>
                                                        <Td color={colorVal(row.beneficio)} bold>
                                                            {hasData ? fmtEur(row.beneficio) : ''}
                                                        </Td>
                                                        <Td color={colorVal(row.pctBeneficio)}>{hasData ? fmtPct(row.pctBeneficio) : ''}</Td>
                                                        <Td color="var(--text-muted)">{hasData ? fmtPct(row.pctEnvRec) : ''}</Td>
                                                        <Td color={colorEntrega(row.pctEntrega)}>{hasData ? fmtPct(row.pctEntrega) : ''}</Td>
                                                        <Td>{hasData ? fmtEur(row.cpaRecibido) : ''}</Td>
                                                        <Td>{hasData ? fmtEur(row.cpaEnvio) : ''}</Td>
                                                        <Td>{hasData ? fmtEur(row.cpaEntrega) : ''}</Td>
                                                    </tr>
                                                )
                                            })}
                                            <TotalRowPnL t={dailyTotals} />
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            {/* Tabla lateral: Tracking */}
                            <div className="card overflow-hidden hidden xl:block" style={{ width: '320px', flexShrink: 0 }}>
                                <div className="overflow-x-auto">
                                    <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                                        <thead>
                                            <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                                                <Th align="left">Día</Th>
                                                <Th>Recib</Th>
                                                <Th>Env</Th>
                                                <Th>Pend</Th>
                                                <Th>Dev</Th>
                                                <Th>Entreg</Th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {dailyData.map(row => {
                                                const hasData = row.recibidos > 0 || row.enviados > 0
                                                return (
                                                    <tr key={row.fecha + '_t'}
                                                        style={{
                                                            borderBottom: '1px solid var(--border-light)',
                                                            opacity: hasData ? 1 : 0.4,
                                                        }}
                                                        onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)'}
                                                        onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                                                    >
                                                        <Td align="left" color="var(--text-muted)">{row.diaSemana}</Td>
                                                        <Td>{hasData ? row.recibidos : ''}</Td>
                                                        <Td color="var(--color-info)">{hasData ? row.enviados : ''}</Td>
                                                        <Td color="var(--color-warning)">{row.pendientes > 0 ? row.pendientes : hasData ? '' : ''}</Td>
                                                        <Td color={row.devueltos > 0 ? 'var(--color-danger)' : undefined}>
                                                            {hasData ? row.devueltos : ''}
                                                        </Td>
                                                        <Td color={row.entregados > 0 ? 'var(--color-success)' : undefined}>
                                                            {hasData ? row.entregados : ''}
                                                        </Td>
                                                    </tr>
                                                )
                                            })}
                                            <TotalRowTracking t={dailyTotals} />
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ========== VISTA SEMANAL ========== */}
                    {tab === 'semanal' && (
                        <div className="card overflow-hidden">
                            <div className="overflow-x-auto">
                                <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                                    <thead>
                                        <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                                            <Th align="left">Semana</Th>
                                            <Th>Facturación</Th>
                                            <Th>Ads</Th>
                                            <Th>ROAS</Th>
                                            <Th>Mercancía</Th>
                                            <Th>Packing</Th>
                                            <Th>Envío</Th>
                                            <Th>COD</Th>
                                            <Th>Devol</Th>
                                            <Th>Beneficio (€)</Th>
                                            <Th>% Beneficio</Th>
                                            <Th>ROI</Th>
                                            <Th>% Envío</Th>
                                            <Th>% Entrega</Th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {weeklyData.map(w => (
                                            <tr key={w.label}
                                                style={{ borderBottom: '1px solid var(--border-light)' }}
                                                onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)'}
                                                onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                                            >
                                                <Td align="left" bold color="var(--color-primary-500)">
                                                    {w.label} <span style={{ fontSize: '10px', fontWeight: 400, color: 'var(--text-muted)' }}>{w.dateRange}</span>
                                                </Td>
                                                <Td bold>{fmtEur(w.facturacion)}</Td>
                                                <Td color="var(--color-danger)">{fmtEur(-w.gastoAds)}</Td>
                                                <Td color={colorRoas(w.roas)}>{fmtNum(w.roas)}</Td>
                                                <Td>{fmtEur(-w.costePack)}</Td>
                                                <Td>{fmtEur(-(w.costePacking || 0))}</Td>
                                                <Td>{fmtEur(-w.costeEnvio)}</Td>
                                                <Td>{fmtEur(-w.costeCOD)}</Td>
                                                <Td>{fmtEur(-(w.costeDevolucion || 0))}</Td>
                                                <Td color={colorVal(w.beneficio)} bold>{fmtEur(w.beneficio)}</Td>
                                                <Td color={colorVal(w.pctBeneficio)}>{fmtPct(w.pctBeneficio)}</Td>
                                                <Td color={colorVal(w.roi)}>{fmtPct(w.roi)}</Td>
                                                <Td color="var(--text-muted)">{fmtPct(w.pctEnvRec)}</Td>
                                                <Td color={colorEntrega(w.pctEntrega)}>{fmtPct(w.pctEntrega)}</Td>
                                            </tr>
                                        ))}
                                        {weeklyData.length > 0 && (
                                            <tr style={{ backgroundColor: 'var(--bg-hover)', borderTop: '2px solid var(--border-color)' }}>
                                                <Td align="left" bold>TOTAL</Td>
                                                <Td bold color="var(--color-primary-500)">{fmtEur(dailyTotals.facturacion)}</Td>
                                                <Td bold color="var(--color-danger)">{fmtEur(-dailyTotals.gastoAds)}</Td>
                                                <Td bold color={colorRoas(dailyTotals.roas)}>{fmtNum(dailyTotals.roas)}</Td>
                                                <Td bold>{fmtEur(-dailyTotals.costePack)}</Td>
                                                <Td bold>{fmtEur(-(dailyTotals.costePacking || 0))}</Td>
                                                <Td bold>{fmtEur(-dailyTotals.costeEnvio)}</Td>
                                                <Td bold>{fmtEur(-dailyTotals.costeCOD)}</Td>
                                                <Td bold>{fmtEur(-(dailyTotals.costeDevolucion || 0))}</Td>
                                                <Td bold color={colorVal(dailyTotals.beneficio)}>{fmtEur(dailyTotals.beneficio)}</Td>
                                                <Td bold color={colorVal(dailyTotals.pctBeneficio)}>{fmtPct(dailyTotals.pctBeneficio)}</Td>
                                                <Td bold>—</Td>
                                                <Td bold color="var(--text-muted)">{fmtPct(dailyTotals.pctEnvRec)}</Td>
                                                <Td bold color={colorEntrega(dailyTotals.pctEntrega)}>{fmtPct(dailyTotals.pctEntrega)}</Td>
                                            </tr>
                                        )}
                                        {weeklyData.length === 0 && (
                                            <tr><td colSpan={13} className="text-center py-8" style={{ color: 'var(--text-muted)' }}>No hay datos para este periodo</td></tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {/* ========== VISTA MENSUAL ========== */}
                    {tab === 'mensual' && (
                        <div className="card overflow-hidden">
                            <div className="overflow-x-auto">
                                <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                                    <thead>
                                        <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                                            <Th align="left">Mes</Th>
                                            <Th>Facturación</Th>
                                            <Th>Ads</Th>
                                            <Th>ROAS</Th>
                                            <Th>Mercancía</Th>
                                            <Th>Packing</Th>
                                            <Th>Envío</Th>
                                            <Th>COD</Th>
                                            <Th>Devol</Th>
                                            <Th>Beneficio (€)</Th>
                                            <Th>% Beneficio</Th>
                                            <Th>ROI</Th>
                                            <Th>% Envío</Th>
                                            <Th>% Entrega</Th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {monthlyData.map(m => (
                                            <tr key={m.label}
                                                style={{ borderBottom: '1px solid var(--border-light)' }}
                                                onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)'}
                                                onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                                            >
                                                <Td align="left" bold color="var(--text-primary)">{m.label}</Td>
                                                <Td bold>{fmtEur(m.facturacion)}</Td>
                                                <Td color="var(--color-danger)">{fmtEur(-m.gastoAds)}</Td>
                                                <Td color={colorRoas(m.roas)}>{fmtNum(m.roas)}</Td>
                                                <Td>{fmtEur(-m.costePack)}</Td>
                                                <Td>{fmtEur(-(m.costePacking || 0))}</Td>
                                                <Td>{fmtEur(-m.costeEnvio)}</Td>
                                                <Td>{fmtEur(-m.costeCOD)}</Td>
                                                <Td>{fmtEur(-(m.costeDevolucion || 0))}</Td>
                                                <Td color={colorVal(m.beneficio)} bold>{fmtEur(m.beneficio)}</Td>
                                                <Td color={colorVal(m.pctBeneficio)}>{fmtPct(m.pctBeneficio)}</Td>
                                                <Td color={colorVal(m.roi)}>{fmtPct(m.roi)}</Td>
                                                <Td color="var(--text-muted)">{fmtPct(m.pctEnvRec)}</Td>
                                                <Td color={colorEntrega(m.pctEntrega)}>{fmtPct(m.pctEntrega)}</Td>
                                            </tr>
                                        ))}
                                        {monthlyTotals && (
                                            <tr style={{ backgroundColor: 'var(--bg-hover)', borderTop: '2px solid var(--border-color)' }}>
                                                <Td align="left" bold>TOTAL ANUAL</Td>
                                                <Td bold color="var(--color-primary-500)">{fmtEur(monthlyTotals.facturacion)}</Td>
                                                <Td bold color="var(--color-danger)">{fmtEur(-monthlyTotals.gastoAds)}</Td>
                                                <Td bold color={colorRoas(monthlyTotals.roas)}>{fmtNum(monthlyTotals.roas)}</Td>
                                                <Td bold>{fmtEur(-monthlyTotals.costePack)}</Td>
                                                <Td bold>{fmtEur(-(monthlyTotals.costePacking || 0))}</Td>
                                                <Td bold>{fmtEur(-monthlyTotals.costeEnvio)}</Td>
                                                <Td bold>{fmtEur(-monthlyTotals.costeCOD)}</Td>
                                                <Td bold>{fmtEur(-(monthlyTotals.costeDevolucion || 0))}</Td>
                                                <Td bold color={colorVal(monthlyTotals.beneficio)}>{fmtEur(monthlyTotals.beneficio)}</Td>
                                                <Td bold color={colorVal(monthlyTotals.pctBeneficio)}>{fmtPct(monthlyTotals.pctBeneficio)}</Td>
                                                <Td bold color={colorVal(monthlyTotals.roi)}>{fmtPct(monthlyTotals.roi)}</Td>
                                                <Td bold color="var(--text-muted)">{fmtPct(monthlyTotals.pctEnvRec)}</Td>
                                                <Td bold color={colorEntrega(monthlyTotals.pctEntrega)}>{fmtPct(monthlyTotals.pctEntrega)}</Td>
                                            </tr>
                                        )}
                                        {monthlyData.length === 0 && (
                                            <tr><td colSpan={13} className="text-center py-8" style={{ color: 'var(--text-muted)' }}>No hay datos para {selectedMonth.year}</td></tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {/* ========== VISTA CIERRE ========== */}
                    {tab === 'cierre' && (() => {
                        const showGastos = !filtroActivo // Solo mostrar gastos estructura en vista global (sin filtro de producto ni país)
                        return (
                        <div className="card overflow-hidden">
                            {/* Cierre KPI summary */}
                            {cierreTotals && (
                                <div className={`grid grid-cols-2 ${showGastos ? 'sm:grid-cols-4' : 'sm:grid-cols-2'} gap-4 p-4`} style={{ borderBottom: '1px solid var(--border-color)' }}>
                                    <div>
                                        <p className="text-[10px] font-medium uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>💳 Facturación</p>
                                        <p className="text-xl font-bold" style={{ color: 'var(--color-primary-500)' }}>{fmtEur(cierreTotals.facturacion)}</p>
                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Ads {fmtEur(cierreTotals.gastoAds)} · Merc. {fmtEur(cierreTotals.costePack)} · Beep. {fmtEur(cierreTotals.beeping)}</p>
                                    </div>
                                    <div>
                                        <p className="text-[10px] font-medium uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>📦 Margen Operativo</p>
                                        <p className="text-xl font-bold" style={{ color: colorVal(cierreTotals.beneficio) }}>{fmtEur(cierreTotals.beneficio)}</p>
                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{fmtPct(cierreTotals.pctBeneficio)} sobre fact.</p>
                                    </div>
                                    {showGastos && (
                                    <>
                                    <div>
                                        <p className="text-[10px] font-medium uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>💸 Gastos Estructura</p>
                                        <p className="text-xl font-bold" style={{ color: 'var(--color-danger)' }}>-{fmtEur(cierreTotals.totalGastos)}</p>
                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{fmtEur(cierreTotals.gastosFijos)} fijos + {fmtEur(cierreTotals.gastosVariables)} var.</p>
                                    </div>
                                    <div>
                                        <p className="text-[10px] font-medium uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>✅ Resultado Neto</p>
                                        <p className="text-2xl font-bold" style={{ color: colorVal(cierreTotals.resultadoNeto) }}>{fmtEur(cierreTotals.resultadoNeto)}</p>
                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{fmtPct(cierreTotals.pctNeto)} margen neto</p>
                                    </div>
                                    </>
                                    )}
                                </div>
                            )}
                            <div className="overflow-x-auto">
                                <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                                    <thead>
                                        <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                                            <Th align="left">Mes</Th>
                                            <Th>Facturación</Th>
                                            <Th>Ads</Th>
                                            <Th>Mercancía</Th>
                                            <Th>Beeping</Th>
                                            <Th>Margen Op.</Th>
                                            <Th>% Margen</Th>
                                            {showGastos && <><Th>G. Fijos</Th><Th>G. Variables</Th><Th>Total Gastos</Th><Th>Resultado Neto</Th><Th>% Neto</Th></>}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {cierreData.map(m => (
                                            <tr key={m.label}
                                                style={{ borderBottom: '1px solid var(--border-light)' }}
                                                onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)'}
                                                onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                                            >
                                                <Td align="left" bold color="var(--text-primary)">{m.label}</Td>
                                                <Td bold>{fmtEur(m.facturacion)}</Td>
                                                <Td color="var(--color-danger)">{fmtEur(-m.gastoAds)}</Td>
                                                <Td color="var(--text-muted)">{fmtEur(-(m.costePack || 0))}</Td>
                                                <Td color="var(--text-muted)">{fmtEur(-m.beeping)}</Td>
                                                <Td color={colorVal(m.beneficio)} bold>{fmtEur(m.beneficio)}</Td>
                                                <Td color={colorVal(m.pctBeneficio)}>{fmtPct(m.pctBeneficio)}</Td>
                                                {showGastos && <>
                                                <Td color="var(--text-muted)">{fmtEur(-m.gastosFijos)}</Td>
                                                <Td color="var(--text-muted)">{fmtEur(-m.gastosVariables)}</Td>
                                                <Td bold>{fmtEur(-m.totalGastos)}</Td>
                                                <Td color={colorVal(m.resultadoNeto)} bold style={{ fontSize: '13px' }}>{fmtEur(m.resultadoNeto)}</Td>
                                                <Td color={colorVal(m.pctNeto)} bold>{fmtPct(m.pctNeto)}</Td>
                                                </>}
                                            </tr>
                                        ))}
                                        {cierreTotals && (
                                            <tr style={{ backgroundColor: 'var(--bg-hover)', borderTop: '2px solid var(--border-color)' }}>
                                                <Td align="left" bold>TOTAL ANUAL</Td>
                                                <Td bold color="var(--color-primary-500)">{fmtEur(cierreTotals.facturacion)}</Td>
                                                <Td bold color="var(--color-danger)">{fmtEur(-cierreTotals.gastoAds)}</Td>
                                                <Td bold color="var(--text-muted)">{fmtEur(-cierreTotals.costePack)}</Td>
                                                <Td bold color="var(--text-muted)">{fmtEur(-cierreTotals.beeping)}</Td>
                                                <Td bold color={colorVal(cierreTotals.beneficio)}>{fmtEur(cierreTotals.beneficio)}</Td>
                                                <Td bold color={colorVal(cierreTotals.pctBeneficio)}>{fmtPct(cierreTotals.pctBeneficio)}</Td>
                                                {showGastos && <>
                                                <Td bold color="var(--text-muted)">{fmtEur(-cierreTotals.gastosFijos)}</Td>
                                                <Td bold color="var(--text-muted)">{fmtEur(-cierreTotals.gastosVariables)}</Td>
                                                <Td bold>{fmtEur(-cierreTotals.totalGastos)}</Td>
                                                <Td bold color={colorVal(cierreTotals.resultadoNeto)} style={{ fontSize: '14px' }}>{fmtEur(cierreTotals.resultadoNeto)}</Td>
                                                <Td bold color={colorVal(cierreTotals.pctNeto)}>{fmtPct(cierreTotals.pctNeto)}</Td>
                                                </>}
                                            </tr>
                                        )}
                                        {cierreData.length === 0 && (
                                            <tr><td colSpan={showGastos ? 12 : 7} className="text-center py-8" style={{ color: 'var(--text-muted)' }}>No hay datos para {selectedMonth.year}</td></tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                        )
                    })()}
                </>
            )}
        </div>
    )
}
