'use client'

import { useState, useMemo, useRef, useEffect } from 'react'

// ==================== HELPERS ====================
const fmt = v => v == null || isNaN(v) ? '—' : v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 })
const fmtN = v => v == null || isNaN(v) ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: 1 })

function addDays(date, n) {
    const d = new Date(date)
    d.setDate(d.getDate() + n)
    return d
}
function formatDia(d) {
    return `${d.getDate()}/${d.getMonth() + 1}`
}
function formatDiaLargo(d) {
    const dias = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
    return `${dias[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`
}

// ==================== COMPONENT ====================
export default function CalendarioStock({ prod, coberturaDias, cpaPeriod, saldoDisponible = 0, ventasChart = [], gastosChart = [], transitOrders = [], pedidosRecibidosHist = [], compact = false }) {
    const [hoveredDay, setHoveredDay] = useState(null)
    const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 })
    const scrollRef = useRef(null)
    const containerRef = useRef(null)
    const [containerH, setContainerH] = useState(0)

    // Auto-scroll to "today" (where historical ends and projection starts)
    useEffect(() => {
        if (scrollRef.current) {
            const container = scrollRef.current
            // Scroll so "today" is about 1/4 from left
            const todayPos = (30 / (30 + 60)) * container.scrollWidth
            container.scrollLeft = Math.max(0, todayPos - container.clientWidth * 0.25)
        }
    }, [prod])

    // ==================== BUILD HISTORICAL DATA (last 30 days) ====================
    const historico = useMemo(() => {
        if (!prod || !ventasChart) return []

        const hoy = new Date()
        hoy.setHours(0, 0, 0, 0)

        // Build a map of date -> sales data
        const ventasMap = {}
        ventasChart.forEach(v => {
            ventasMap[v.fecha] = {
                udsVendidas: v.unidades_vendidas || 0,
                pedidos: v.pedidos_totales || 0,
                ingresos: parseFloat(v.ingresos_brutos) || 0,
            }
        })

        // Build a map of date -> ad spend
        const gastoMap = {}
        gastosChart.forEach(g => {
            gastoMap[g.fecha] = parseFloat(g.gasto) || 0
        })

        // Reconstruct stock backwards from today
        // IMPORTANT: use stockReal (immutable) NOT stockUsado (affected by custom overrides)
        // Historical data is PAST — it must never change when the user tweaks settings
        const dias = []
        const HIST_DAYS = 7
        const stockBase = prod.stockReal // ALWAYS real stock, never overridden

        // First pass: collect daily sold units going backwards
        const dailySold = []
        for (let d = 0; d < HIST_DAYS; d++) {
            const fecha = addDays(hoy, -d)
            const fechaStr = fecha.toISOString().split('T')[0]
            const venta = ventasMap[fechaStr]
            dailySold.push(venta?.udsVendidas || 0)
        }

        // Second pass: build days array going backwards, reconstructing stock
        for (let d = HIST_DAYS - 1; d >= 0; d--) {
            const fecha = addDays(hoy, -d)
            const fechaStr = fecha.toISOString().split('T')[0]
            const venta = ventasMap[fechaStr] || { udsVendidas: 0, pedidos: 0, ingresos: 0 }
            const gasto = gastoMap[fechaStr] || 0

            // Stock at start of this day = current real stock + sum of sales from this day onwards
            // Beeping already accounts for received inventory, so we only need to add back sold units
            const udsDesdeManana = d > 0 ? dailySold.slice(0, d).reduce((s, v) => s + v, 0) : 0
            const stockEstimado = stockBase + udsDesdeManana

            dias.push({
                d: -(HIST_DAYS - d), // negative index
                fecha,
                fechaStr,
                fase: 'historico',
                stockDia: Math.max(0, stockEstimado),
                ventasDia: venta.udsVendidas,
                pedidosDia: venta.pedidos,
                ingresosDia: venta.ingresos,
                budgetDia: gasto,
                beneficioDia: venta.ingresos - gasto, // simplified P&L
                esRiesgo: false,
                esDiaLlegada: false,
                esReorder: false,
                esLlegadaNextOrder: false,
                esHoy: d === 0,
            })
        }

        return dias
    }, [prod, ventasChart, gastosChart, pedidosRecibidosHist])

    // ==================== BUILD PROJECTION DATA (multi-delivery) ====================
    const calendario = useMemo(() => {
        if (!prod) return null

        const hoy = new Date()
        hoy.setHours(0, 0, 0, 0)

        const {
            stockUsado, velPonderada, velNeta, gastoMedioDia, cpa, beneficioPedido,
            diasHastaLlegada, fechaLlegada, udsTransito, costePorUdCPA,
            ratioUdPedidoReal, leadTime, costeUd, tasaEntrega, pvpMedio,
            costeFulPond, stockAlLlegar, postMaxBudget, hayGap
        } = prod

        const velStockDepletion = velNeta || velPonderada
        const ventasPorEuro = gastoMedioDia > 0 ? velStockDepletion / gastoMedioDia : 0
        const MARGEN_SEGURIDAD = 10
        const diasPre = diasHastaLlegada || 30
        const diasPost = 30
        const totalDias = diasPre + diasPost

        const horizonte = diasPre + MARGEN_SEGURIDAD
        const ventasDiariasObjetivo = horizonte > 0 ? stockUsado / horizonte : velStockDepletion
        const budgetOptimoPreLlegada = prod.maxBudget

        const budgetObjetivoPost = postMaxBudget
        const RAMP_DAYS = 7

        const nextOrderCost = prod.nextOrderCost || 0
        const cashInicial = saldoDisponible || 0

        // Build delivery map: diaIndex → [{proveedor, unidades}]
        const deliveryMap = {}
        if (transitOrders && transitOrders.length > 0) {
            transitOrders.forEach(t => {
                if (t.diasHasta != null) {
                    if (!deliveryMap[t.diasHasta]) deliveryMap[t.diasHasta] = []
                    deliveryMap[t.diasHasta].push({ proveedor: t.proveedor, unidades: t.unidades })
                }
            })
        }

        let diaReorderFromAnalysis = null
        if (prod.fechaPedir && prod.fechaPedir !== 'YA') {
            const fechaPedirDate = new Date(prod.fechaPedir)
            fechaPedirDate.setHours(0, 0, 0, 0)
            const diffMs = fechaPedirDate.getTime() - hoy.getTime()
            diaReorderFromAnalysis = Math.round(diffMs / (1000 * 60 * 60 * 24))
        } else if (prod.fechaPedir === 'YA' || (prod.puedesPedirYa)) {
            diaReorderFromAnalysis = 0
        }

        const diaLlegadaNextOrder = (diaReorderIdx) => diaReorderIdx != null ? diaReorderIdx + leadTime : null

        const dias = []
        let runningStock = stockUsado
        let gastoAcumulado = 0
        let beneficioAcumulado = 0
        let cashAcumulado = cashInicial

        for (let d = 0; d < totalDias; d++) {
            const fecha = addDays(hoy, d)
            const esPreLlegada = d < diasPre
            const esPostLlegada = d >= diasPre

            // Check if any deliveries arrive on this day
            const deliveriesHoy = deliveryMap[d] || null
            const esDiaLlegada = deliveriesHoy != null
            const udsLlegadasHoy = deliveriesHoy ? deliveriesHoy.reduce((s, x) => s + x.unidades, 0) : 0

            // Add delivery units to running stock BEFORE calculating today
            if (esDiaLlegada) {
                runningStock += udsLlegadasHoy
            }

            let budgetDia, ventasDia, beneficioDia, fase

            if (esPreLlegada) {
                fase = 'pre'
                budgetDia = gastoMedioDia
                ventasDia = velStockDepletion
            } else {
                fase = 'post'
                const n = d - diasPre
                const rampFactor = Math.min(1, n / RAMP_DAYS)
                budgetDia = gastoMedioDia + (budgetObjetivoPost - gastoMedioDia) * rampFactor
                ventasDia = ventasPorEuro > 0 ? budgetDia * ventasPorEuro : 0
            }

            const stockDia = Math.max(0, runningStock)
            const pedidosDia = ratioUdPedidoReal > 0 ? ventasDia / ratioUdPedidoReal : 0
            beneficioDia = beneficioPedido * pedidosDia

            // Deplete stock for today's consumption (after recording)
            runningStock -= ventasDia

            gastoAcumulado += budgetDia
            beneficioAcumulado += beneficioDia
            cashAcumulado += beneficioDia

            dias.push({
                d, fecha, fase, esDiaLlegada,
                deliveries: deliveriesHoy,            // [{proveedor, unidades}] or null
                udsLlegadasHoy,
                stockDia, budgetDia, ventasDia, beneficioDia,
                gastoAcumulado, beneficioAcumulado, cashAcumulado,
                esReorder: false,
                esLlegadaNextOrder: false,
                esRiesgo: stockDia <= 0 && !esDiaLlegada,
                esHoy: false,
            })
        }

        const finalReorderDay = diaReorderFromAnalysis != null && diaReorderFromAnalysis >= 0 && diaReorderFromAnalysis < dias.length
            ? diaReorderFromAnalysis
            : null

        if (finalReorderDay != null && finalReorderDay < dias.length) {
            dias[finalReorderDay].esReorder = true
        }
        const nextOrderArrival = diaLlegadaNextOrder(finalReorderDay)
        if (nextOrderArrival != null && nextOrderArrival < dias.length) {
            dias[nextOrderArrival].esLlegadaNextOrder = true
        }

        return {
            dias, nextOrderCost,
            budgetOptimoPreLlegada, budgetObjetivoPost,
            ventasDiariasObjetivo, ventasPorEuro,
            diasPre, diasPost, totalDias,
            diaReorder: finalReorderDay, hayGap, nextOrderArrival,
            ahorroDiario: gastoMedioDia - budgetOptimoPreLlegada,
            margenSeguridad: MARGEN_SEGURIDAD,
            cashInicial,
        }
    }, [prod, coberturaDias, saldoDisponible, transitOrders])

    if (!prod || !calendario) return null

    // ==================== MERGE: historical + projected ====================
    const allDias = [...historico, ...calendario.dias]
    const histLen = historico.length
    const { nextOrderCost, diaReorder, nextOrderArrival, diasPre } = calendario

    // SEPARATE scales: historical+pre share one scale (visual continuity), post has its own
    const maxStockHist = Math.max(...historico.map(d => d.stockDia), 1)
    const preDias = calendario.dias.filter(d => d.fase === 'pre')
    const postDias = calendario.dias.filter(d => d.fase === 'post')
    const maxStockPre = Math.max(...(preDias.length ? preDias.map(d => d.stockDia) : [1]), 1)
    const maxStockPreHist = Math.max(maxStockHist, maxStockPre) // unified scale for hist+pre
    const maxStockPost = Math.max(...(postDias.length ? postDias.map(d => d.stockDia) : [1]), 1)
    const maxBudgetHist = Math.max(...historico.map(d => d.budgetDia), 1)
    const maxBudgetProj = Math.max(...calendario.dias.map(d => d.budgetDia), 1)

    const stockColor = (stock, max) => {
        const ratio = stock / max
        if (ratio > 0.5) return '#10b981'
        if (ratio > 0.2) return '#f59e0b'
        return '#ef4444'
    }
    const faseColor = (fase) => {
        if (fase === 'historico') return '#94a3b8'
        return fase === 'pre' ? '#f59e0b' : '#3b82f6'
    }

    // Measure container height to fill available space
    useEffect(() => {
        if (containerRef.current) {
            const ro = new ResizeObserver(entries => {
                for (const e of entries) setContainerH(e.contentRect.height)
            })
            ro.observe(containerRef.current)
            return () => ro.disconnect()
        }
    }, [])

    // overhead: phase labels + x-axis + legend + icons + top margin
    const barHeight = containerH > 0 ? Math.max(100, containerH - 90) : 200

    return (
        <div ref={containerRef} className="flex flex-col h-full" style={{ flex: 1 }}>

            {/* ===== PHASE LABELS ===== */}
            <div className="relative mb-0.5">
                <div className="flex text-[8px] font-bold" style={{ color: 'var(--text-muted)' }}>
                    {histLen > 0 && (
                        <div style={{ flex: histLen, textAlign: 'center' }}>
                            <span style={{ backgroundColor: 'rgba(100,116,139,0.15)', color: '#94a3b8', padding: '1px 6px', borderRadius: 3 }}>
                                HISTÓRICO ({histLen}D)
                            </span>
                        </div>
                    )}
                    <div style={{ flex: diasPre, textAlign: 'center', overflow: 'visible' }}>
                        <span style={{ backgroundColor: 'rgba(245,158,11,0.15)', color: '#f59e0b', padding: '1px 6px', borderRadius: 3, whiteSpace: 'nowrap' }}>
                            PRE-LLEGADA ({diasPre}D)
                        </span>
                    </div>
                    <div style={{ flex: calendario.diasPost, textAlign: 'center' }}>
                        <span style={{ backgroundColor: 'rgba(59,130,246,0.15)', color: '#3b82f6', padding: '1px 6px', borderRadius: 3 }}>
                            POST-LLEGADA ({calendario.diasPost}D)
                        </span>
                    </div>
                </div>
            </div>



            {/* ===== SCROLLABLE CHART ===== */}
            <div style={{ position: 'relative' }}>
                <div
                    ref={scrollRef}
                    style={{
                        overflowX: 'hidden',
                        overflowY: 'visible',
                        paddingBottom: 4,
                    }}
                >
                    <div style={{
                        width: '100%',
                        position: 'relative',
                    }}>
                        {/* Bars */}
                        <div className="flex gap-0.5" style={{ height: barHeight, alignItems: 'flex-end' }}>
                            {allDias.map((dia, i) => {
                                // Use per-section scale: historical bars are immutable
                                const isHistorico = dia.fase === 'historico'
                                const myMaxStock = isHistorico ? maxStockPreHist : dia.fase === 'pre' ? maxStockPreHist : maxStockPost
                                const myMaxBudget = isHistorico ? maxBudgetHist : maxBudgetProj
                                const h = myMaxStock > 0 ? (dia.stockDia / myMaxStock) * barHeight : 0

                                let barColor, barGradient
                                if (isHistorico) {
                                    barColor = '#64748b'
                                    barGradient = `linear-gradient(180deg, #64748b, #47556988)`
                                } else if (dia.esRiesgo) {
                                    barColor = '#ef4444'
                                    barGradient = `linear-gradient(180deg, #ef4444, #dc262688)`
                                } else if (dia.esDiaLlegada) {
                                    barGradient = 'linear-gradient(180deg, #10b981, #059669)'
                                } else if (dia.fase === 'pre') {
                                    barColor = stockColor(dia.stockDia, myMaxStock)
                                    barGradient = `linear-gradient(180deg, ${barColor}, ${barColor}88)`
                                } else {
                                    barGradient = `linear-gradient(180deg, #3b82f6, #2563eb88)`
                                }

                                const isHovered = hoveredDay === i
                                const isToday = dia.esHoy

                                return (
                                    <div key={i}
                                        className="relative flex flex-col items-center"
                                        style={{ flex: 1, minWidth: 14, cursor: 'pointer' }}
                                        onMouseEnter={(e) => {
                                            setHoveredDay(i)
                                            const rect = e.currentTarget.getBoundingClientRect()
                                            setTooltipPos({ x: rect.left, y: rect.top })
                                        }}
                                        onMouseLeave={() => setHoveredDay(null)}
                                    >
                                        {/* Icons */}
                                        <div style={{ height: 14, fontSize: 8, lineHeight: '14px', whiteSpace: 'nowrap', overflow: 'visible', textAlign: 'center' }}>
                                            {dia.esDiaLlegada && <span title={dia.deliveries?.map(d => `${d.proveedor}: ${d.unidades}ud`).join(', ')}>📦</span>}
                                            {dia.esReorder && '🛒'}
                                            {dia.esLlegadaNextOrder && '📦🔜'}
                                            {dia.esRiesgo && !dia.esDiaLlegada && !isHistorico && '⚠️'}
                                        </div>

                                        {/* Bar */}
                                        <div style={{
                                            width: '80%',
                                            height: Math.max(2, h),
                                            borderRadius: '3px 3px 0 0',
                                            background: barGradient,
                                            transition: 'height 0.2s, opacity 0.15s',
                                            opacity: isHovered ? 1 : isHistorico ? 0.7 : 0.8,
                                            transform: isHovered ? 'scaleX(1.15)' : 'scaleX(1)',
                                            borderBottom: isToday ? '2px solid #fff' : 'none',
                                        }} />


                                    </div>
                                )
                            })}
                        </div>

                        {/* TODAY separator line */}
                        {histLen > 0 && (
                            <div style={{
                                position: 'absolute',
                                left: `${(histLen / allDias.length) * 100}%`,
                                top: 0, bottom: 0,
                                borderLeft: '2px solid rgba(255,255,255,0.4)',
                                zIndex: 10,
                                pointerEvents: 'none',
                            }}>
                                <div style={{
                                    position: 'absolute', top: -2, left: -12,
                                    backgroundColor: 'rgba(255,255,255,0.15)',
                                    color: '#fff',
                                    fontSize: 7, fontWeight: 700,
                                    padding: '1px 4px', borderRadius: 3,
                                    whiteSpace: 'nowrap',
                                }}>
                                    HOY
                                </div>
                            </div>
                        )}

                        {/* Reorder marker */}
                        {diaReorder != null && diaReorder < calendario.dias.length && (
                            <div style={{
                                position: 'absolute',
                                left: `${((histLen + diaReorder) / allDias.length) * 100}%`,
                                top: 16, bottom: 24,
                                borderLeft: '2px dashed #f59e0b',
                                zIndex: 10,
                                pointerEvents: 'none',
                            }}>
                                <div style={{
                                    position: 'absolute', top: -14, left: -30,
                                    backgroundColor: 'rgba(245,158,11,0.15)',
                                    color: '#f59e0b',
                                    fontSize: 8, fontWeight: 700,
                                    padding: '1px 4px', borderRadius: 3,
                                    whiteSpace: 'nowrap',
                                }}>
                                    🛒 Pedir {formatDia(addDays(new Date(), diaReorder))}
                                </div>
                            </div>
                        )}
                        {/* Next order arrival marker */}
                        {nextOrderArrival != null && nextOrderArrival < calendario.dias.length && (
                            <div style={{
                                position: 'absolute',
                                left: `${((histLen + nextOrderArrival) / allDias.length) * 100}%`,
                                top: 16, bottom: 24,
                                borderLeft: '2px dashed #10b981',
                                zIndex: 10,
                                pointerEvents: 'none',
                            }}>
                                <div style={{
                                    position: 'absolute', top: -14, left: -30,
                                    backgroundColor: 'rgba(16,185,129,0.15)',
                                    color: '#10b981',
                                    fontSize: 8, fontWeight: 700,
                                    padding: '1px 4px', borderRadius: 3,
                                    whiteSpace: 'nowrap',
                                }}>
                                    📦 Llega {formatDia(addDays(new Date(), nextOrderArrival))}
                                </div>
                            </div>
                        )}

                        {/* X axis */}
                        <div className="flex gap-0.5 mt-1">
                            {allDias.map((dia, i) => {
                                const showLabel = i % Math.max(1, Math.floor(allDias.length / 18)) === 0
                                    || dia.esDiaLlegada
                                    || dia.esHoy
                                return (
                                    <div key={i} className="text-center" style={{ flex: 1, minWidth: 14 }}>
                                        {showLabel && (
                                            <span className="text-[9px]" style={{
                                                color: dia.esHoy ? '#fff'
                                                    : dia.esDiaLlegada ? '#10b981'
                                                        : dia.fase === 'historico' ? '#64748b'
                                                            : 'var(--text-muted)',
                                                fontWeight: dia.esHoy || dia.esDiaLlegada ? 700 : 400,
                                                backgroundColor: dia.esHoy ? 'rgba(59,130,246,0.3)' : 'transparent',
                                                padding: dia.esHoy ? '0 3px' : '0',
                                                borderRadius: 2,
                                            }}>
                                                {formatDia(dia.fecha)}
                                            </span>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    </div>
                </div>

                {/* ===== TOOLTIP ===== */}
                {hoveredDay !== null && allDias[hoveredDay] && (
                    <div style={{
                        position: 'fixed',
                        left: Math.min(tooltipPos.x, (typeof window !== 'undefined' ? window.innerWidth : 900) - 260),
                        top: tooltipPos.y - 180,
                        zIndex: 9999,
                        backgroundColor: 'rgba(16, 20, 32, 0.82)',
                        border: '1px solid rgba(255, 255, 255, 0.10)',
                        borderRadius: 8,
                        padding: '8px 12px',
                        boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                        backdropFilter: 'blur(16px)',
                        WebkitBackdropFilter: 'blur(16px)',
                        minWidth: 210,
                        pointerEvents: 'none',
                    }}>
                        {(() => {
                            const dia = allDias[hoveredDay]
                            const isHist = dia.fase === 'historico'
                            return (
                                <div className="text-xs space-y-0.5">
                                    <div className="font-bold" style={{ color: faseColor(dia.fase) }}>
                                        {formatDiaLargo(dia.fecha)} — {isHist ? '📊 Dato real' : dia.fase === 'pre' ? 'Pre-llegada' : 'Post-llegada'}
                                        {dia.esDiaLlegada && ' 📦'}
                                        {dia.esHoy && ' (HOY)'}
                                    </div>
                                    {dia.esDiaLlegada && dia.deliveries && (
                                        <div className="py-0.5 px-1.5 rounded my-0.5" style={{ backgroundColor: 'rgba(16,185,129,0.1)', color: '#10b981' }}>
                                            {dia.deliveries.map((del, idx) => (
                                                <div key={idx} className="flex justify-between gap-3">
                                                    <span>📦 {del.proveedor}</span>
                                                    <strong>+{del.unidades.toLocaleString('es-ES')} ud</strong>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    <div className="flex justify-between" style={{ color: 'var(--text-muted)' }}>
                                        <span>Stock{isHist ? ' (real)' : ''}</span>
                                        <strong style={{ color: stockColor(dia.stockDia, isHist ? maxStockPreHist : dia.fase === 'pre' ? maxStockPreHist : maxStockPost) }}>{fmtN(dia.stockDia)} ud</strong>
                                    </div>
                                    {isHist ? (
                                        <>
                                            <div className="flex justify-between" style={{ color: 'var(--text-muted)' }}>
                                                <span>Uds vendidas</span>
                                                <strong style={{ color: '#22d3ee' }}>{dia.ventasDia} ud</strong>
                                            </div>
                                            <div className="flex justify-between" style={{ color: 'var(--text-muted)' }}>
                                                <span>Pedidos</span>
                                                <strong style={{ color: 'var(--text-primary)' }}>{dia.pedidosDia || 0}</strong>
                                            </div>
                                            <div className="flex justify-between" style={{ color: 'var(--text-muted)' }}>
                                                <span>Ingresos</span>
                                                <strong style={{ color: 'var(--text-primary)' }}>{fmt(dia.ingresosDia)}</strong>
                                            </div>
                                            <div className="flex justify-between" style={{ color: 'var(--text-muted)' }}>
                                                <span>Gasto ads</span>
                                                <strong style={{ color: '#a855f7' }}>{fmt(dia.budgetDia)}</strong>
                                            </div>
                                            {dia.budgetDia > 0 && (
                                                <div className="flex justify-between pt-0.5 border-t" style={{ borderColor: 'var(--border-light)', color: 'var(--text-muted)' }}>
                                                    <span>ROAS día</span>
                                                    <strong style={{ color: dia.ingresosDia / dia.budgetDia > 3 ? '#10b981' : '#f59e0b' }}>
                                                        {(dia.ingresosDia / dia.budgetDia).toFixed(1)}x
                                                    </strong>
                                                </div>
                                            )}
                                        </>
                                    ) : (
                                        <>
                                            <div className="flex justify-between" style={{ color: 'var(--text-muted)' }}>
                                                <span>Budget</span>
                                                <strong style={{ color: 'var(--text-primary)' }}>{fmt(dia.budgetDia)}</strong>
                                            </div>
                                            <div className="flex justify-between" style={{ color: 'var(--text-muted)' }}>
                                                <span>Consumo neto</span>
                                                <strong style={{ color: 'var(--text-primary)' }}>{fmtN(dia.ventasDia)} ud</strong>
                                            </div>
                                            <div className="flex justify-between" style={{ color: 'var(--text-muted)' }}>
                                                <span>Beneficio</span>
                                                <strong style={{ color: dia.beneficioDia >= 0 ? '#10b981' : '#ef4444' }}>{fmt(dia.beneficioDia)}</strong>
                                            </div>
                                            {nextOrderCost > 0 && (
                                                <div className="pt-0.5 border-t" style={{ borderColor: 'var(--border-light)' }}>
                                                    <div className="flex justify-between" style={{ color: 'var(--text-muted)' }}>
                                                        <span>💰 Cash</span>
                                                        <strong style={{ color: dia.cashAcumulado >= nextOrderCost ? '#10b981' : '#f59e0b' }}>{fmt(dia.cashAcumulado)}</strong>
                                                    </div>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            )
                        })()}
                    </div>
                )}
            </div>

            {/* ===== LEGEND (bottom-right) ===== */}
            <div className="flex items-center gap-3 mt-2 text-[9px] flex-wrap justify-end" style={{ color: 'var(--text-muted)' }}>
                <span className="flex items-center gap-1"><span style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: '#64748b', display: 'inline-block' }} /> Histórico (real)</span>
                <span className="flex items-center gap-1"><span style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: '#f59e0b', display: 'inline-block' }} /> Pre-llegada</span>
                <span className="flex items-center gap-1"><span style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: '#10b981', display: 'inline-block' }} /> 📦 Llegada</span>
                <span className="flex items-center gap-1"><span style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: '#3b82f6', display: 'inline-block' }} /> Post-llegada</span>
                <span className="flex items-center gap-1"><span style={{ width: 5, height: 5, borderRadius: '50%', backgroundColor: '#ef4444', display: 'inline-block' }} /> ⚠️ Riesgo</span>
                <span className="flex items-center gap-1"><span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: '#a855f7', display: 'inline-block' }} /> Budget/día</span>
            </div>
        </div>
    )
}
