'use client'

import { useMemo } from 'react'

// ==================== HELPERS ====================
const fmt = v => v == null || isNaN(v) ? '—' : v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 })
const fmtN = v => v == null || isNaN(v) ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: 1 })
const formatFecha = iso => {
    if (!iso) return '—'
    const d = new Date(iso)
    const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
    return `${d.getDate()} ${meses[d.getMonth()]}`
}
const addDays = (date, n) => {
    const d = new Date(date)
    d.setDate(d.getDate() + n)
    return d
}

// ==================== COMPONENT ====================
export default function TimelineStock({ prod }) {
    const data = useMemo(() => {
        if (!prod) return null
        const {
            stockUsado, velNeta, velPonderada, diasStock,
            transitOrders = [], stockAlLlegar, diasHastaLlegada,
            cpa, roas, diasHastaCash, puedesPedirYa,
        } = prod

        if (!velNeta || velNeta <= 0 || diasStock == null) return null

        const hoy = new Date()
        hoy.setHours(0, 0, 0, 0)

        // --- Rotura sin llegada ---
        const diasRoturaSin = Math.max(0, Math.floor(diasStock))

        // --- Llegadas: agrupar las que están a <2 días entre sí ---
        const llegadas = []
        if (transitOrders.length > 0) {
            const sorted = [...transitOrders].sort((a, b) => (a.diasHasta || 999) - (b.diasHasta || 999))
            let group = { dias: sorted[0].diasHasta || 0, unidades: sorted[0].unidades || 0, proveedores: [sorted[0].proveedor] }
            for (let i = 1; i < sorted.length; i++) {
                const t = sorted[i]
                if (Math.abs((t.diasHasta || 0) - group.dias) <= 2) {
                    group.unidades += t.unidades || 0
                    group.proveedores.push(t.proveedor)
                } else {
                    llegadas.push(group)
                    group = { dias: t.diasHasta || 0, unidades: t.unidades || 0, proveedores: [t.proveedor] }
                }
            }
            llegadas.push(group)
        }

        const primeraLlegadaDia = llegadas.length > 0 ? llegadas[0].dias : null

        // --- Rotura con llegada ---
        const diasRoturaConLlegada = diasHastaLlegada != null && stockAlLlegar != null && velNeta > 0
            ? diasHastaLlegada + (stockAlLlegar / velNeta)
            : null

        // --- Pedir ---
        const diasPedir = diasHastaCash != null && diasHastaCash > 0
            ? diasHastaCash
            : puedesPedirYa ? 0 : null

        // --- Gap: rotura antes de llegada ---
        const hayGap = primeraLlegadaDia != null && diasRoturaSin < primeraLlegadaDia

        // --- Build markers (raw days) ---
        const markers = []
        markers.push({ id: 'hoy', dias: 0, label: 'Hoy', sublabel: formatFecha(hoy.toISOString()), color: '#94a3b8', solid: true })
        markers.push({ id: 'rotura_sin', dias: diasRoturaSin, label: `Rotura`, sublabel: formatFecha(addDays(hoy, diasRoturaSin).toISOString()), color: '#ef4444', solid: false })

        llegadas.forEach((l, i) => {
            markers.push({
                id: `llegada_${i}`, dias: l.dias,
                label: `+${l.unidades.toLocaleString('es-ES')} ud`,
                sublabel: formatFecha(addDays(hoy, l.dias).toISOString()),
                color: '#EF9F27', solid: true, thick: true, isLlegada: true,
            })
        })

        if (diasPedir != null) {
            markers.push({
                id: 'pedir', dias: diasPedir,
                label: 'Pedir',
                sublabel: diasPedir === 0 ? 'YA' : formatFecha(addDays(hoy, diasPedir).toISOString()),
                color: '#BA7517', solid: false,
            })
        }

        if (diasRoturaConLlegada != null) {
            markers.push({
                id: 'rotura_con', dias: Math.round(diasRoturaConLlegada),
                label: 'Rotura',
                sublabel: formatFecha(addDays(hoy, Math.round(diasRoturaConLlegada)).toISOString()),
                color: '#10b981', solid: false,
            })
        }

        // Sort by dias
        markers.sort((a, b) => a.dias - b.dias)

        // --- Non-linear scale ---
        // Ensure pre-arrival zone gets at least 28% of width
        const lastDia = Math.max(...markers.map(m => m.dias), 15)

        // Create scale: pre-arrival occupies min 28%, post-arrival gets the rest
        const preLlegadaDias = primeraLlegadaDia != null ? primeraLlegadaDia : diasRoturaSin
        const postDias = lastDia - preLlegadaDias

        // Calculate natural proportions
        const naturalPrePct = lastDia > 0 ? (preLlegadaDias / lastDia) * 100 : 50
        const MIN_PRE_PCT = 28

        // If pre-arrival is too compressed, stretch it
        const preZonePct = Math.max(MIN_PRE_PCT, naturalPrePct)
        const postZonePct = 100 - preZonePct

        const toPercent = (dias) => {
            if (dias <= preLlegadaDias) {
                // Map to [0, preZonePct]
                return preLlegadaDias > 0 ? (dias / preLlegadaDias) * preZonePct : 0
            } else {
                // Map to [preZonePct, 100]
                return postDias > 0 ? preZonePct + ((dias - preLlegadaDias) / postDias) * postZonePct : preZonePct
            }
        }

        return {
            stockUsado, velPonderada, cpa, roas,
            diasRoturaSin, primeraLlegadaDia,
            diasRoturaConLlegada, hayGap,
            markers, toPercent, lastDia,
        }
    }, [prod])

    if (!data) return <div className="text-center p-6" style={{ color: 'var(--text-muted)', fontSize: 12 }}>Sin datos suficientes para la timeline</div>

    const {
        stockUsado, velPonderada, cpa, roas,
        diasRoturaSin, primeraLlegadaDia,
        diasRoturaConLlegada, hayGap,
        markers, toPercent,
    } = data

    // ===== Conectores activos (dinámicos) =====
    const conectores = []
    if (diasRoturaSin > 0) {
        conectores.push({
            id: 'rs',
            from: 0, to: diasRoturaSin,
            label: `${diasRoturaSin}d hasta rotura`,
            lineColor: '#ef4444',
            textColor: '#fca5a5',
            pillFill: 'rgba(239,68,68,0.92)',
            pillStroke: 'rgba(239,68,68,1)',
        })
    }
    if (primeraLlegadaDia != null && primeraLlegadaDia > 0) {
        conectores.push({
            id: 'll',
            from: 0, to: primeraLlegadaDia,
            label: `${primeraLlegadaDia}d hasta llegada`,
            lineColor: '#EF9F27',
            textColor: '#fbbf77',
            pillFill: 'rgba(239,159,39,0.92)',
            pillStroke: 'rgba(239,159,39,1)',
        })
    }
    if (primeraLlegadaDia != null && diasRoturaConLlegada != null) {
        const diasRestockAProx = Math.max(0, Math.round(diasRoturaConLlegada - primeraLlegadaDia))
        if (diasRestockAProx > 0) {
            conectores.push({
                id: 'rc',
                from: primeraLlegadaDia, to: diasRoturaConLlegada,
                label: `${diasRestockAProx}d hasta próx. rotura`,
                lineColor: '#10b981',
                textColor: '#86efac',
                pillFill: 'rgba(16,185,129,0.92)',
                pillStroke: 'rgba(16,185,129,1)',
            })
        }
    }

    // --- SVG Layout ---
    const W = 600
    const CONNECTOR_Y = 12
    const CONNECTOR_GAP = 22  // suficiente para que pills de 18px no se solapen
    const LABEL_TOP = CONNECTOR_Y + conectores.length * CONNECTOR_GAP + 12
    const SUBLABEL_OFFSET = 16
    const BAR_Y = LABEL_TOP + SUBLABEL_OFFSET + 14
    const BAR_H = 38
    const LABEL_BOT = BAR_Y + BAR_H + 22
    const SVG_H = LABEL_BOT + SUBLABEL_OFFSET + 10

    // Asignar Y a cada conector
    conectores.forEach((c, i) => { c.cy = CONNECTOR_Y + i * CONNECTOR_GAP })

    // Percentages for zones
    const pRoturaSin = toPercent(diasRoturaSin)
    const pLlegada = primeraLlegadaDia != null ? toPercent(primeraLlegadaDia) : null
    const pRoturaCon = diasRoturaConLlegada != null ? toPercent(diasRoturaConLlegada) : null

    return (
        <div className="flex flex-col h-full justify-center" style={{ flex: 1, padding: '8px 4px' }}>
            <svg
                viewBox={`0 0 ${W} ${SVG_H}`}
                width="100%"
                preserveAspectRatio="xMidYMid meet"
                style={{ overflow: 'visible', maxHeight: 200 }}
            >
                <defs>
                    <linearGradient id="redZone" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="rgba(239,68,68,0.35)" />
                        <stop offset="100%" stopColor="rgba(239,68,68,0.18)" />
                    </linearGradient>
                    <linearGradient id="greenZone" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="rgba(16,185,129,0.30)" />
                        <stop offset="100%" stopColor="rgba(16,185,129,0.10)" />
                    </linearGradient>
                </defs>

                {/* ===== ZONE 1: Red — Hoy → Rotura sin llegada ===== */}
                <rect
                    x={0} y={BAR_Y}
                    width={`${pRoturaSin}%`} height={BAR_H}
                    rx={4} ry={4}
                    fill="url(#redZone)"
                />

                {/* ===== GAP zone: intense red if rotura < llegada ===== */}
                {hayGap && pLlegada != null && (
                    <rect
                        x={`${pRoturaSin}%`} y={BAR_Y}
                        width={`${pLlegada - pRoturaSin}%`} height={BAR_H}
                        fill="rgba(239,68,68,0.5)"
                    />
                )}

                {/* ===== ZONE 2: Green — Llegada → Rotura con llegada ===== */}
                {pLlegada != null && pRoturaCon != null && (
                    <rect
                        x={`${pLlegada}%`} y={BAR_Y}
                        width={`${Math.max(0, pRoturaCon - pLlegada)}%`} height={BAR_H}
                        rx={0} ry={0}
                        fill="url(#greenZone)"
                    />
                )}

                {/* Round right edge of last zone */}
                {pRoturaCon != null && (
                    <rect
                        x={`${pRoturaCon - 0.8}%`} y={BAR_Y}
                        width="0.8%" height={BAR_H}
                        rx={4} ry={4}
                        fill="rgba(16,185,129,0.10)"
                    />
                )}

                {/* Outline */}
                <rect
                    x={0} y={BAR_Y}
                    width={`${pRoturaCon != null ? pRoturaCon : pRoturaSin}%`} height={BAR_H}
                    rx={4} ry={4}
                    fill="none"
                    stroke="rgba(255,255,255,0.06)"
                    strokeWidth={1}
                />

                {/* ===== MARKERS ===== */}
                {markers.map((m, i) => {
                    const x = toPercent(m.dias)
                    const isTop = i % 2 === 0  // alternate top/bottom
                    const labelY = isTop ? LABEL_TOP : LABEL_BOT
                    const sublabelY = isTop ? LABEL_TOP + SUBLABEL_OFFSET : LABEL_BOT + SUBLABEL_OFFSET

                    return (
                        <g key={m.id}>
                            {/* Vertical line */}
                            <line
                                x1={`${x}%`} y1={BAR_Y - 6}
                                x2={`${x}%`} y2={BAR_Y + BAR_H + 6}
                                stroke={m.color}
                                strokeWidth={m.thick ? 3 : 1.5}
                                strokeDasharray={m.solid ? 'none' : '4,3'}
                            />

                            {/* Label */}
                            <text
                                x={`${x}%`} y={labelY}
                                textAnchor={x < 5 ? 'start' : x > 95 ? 'end' : 'middle'}
                                fill={m.color}
                                fontSize={16}
                                fontWeight={700}
                            >
                                {m.label}
                            </text>

                            {/* Sublabel (date) */}
                            <text
                                x={`${x}%`} y={sublabelY}
                                textAnchor={x < 5 ? 'start' : x > 95 ? 'end' : 'middle'}
                                fill={m.color}
                                fontSize={12}
                                fontWeight={500}
                                opacity={0.85}
                            >
                                {m.sublabel}
                            </text>
                        </g>
                    )
                })}

                {/* ===== CONECTORES: primero todas las líneas (fondo) ===== */}
                {conectores.map(c => {
                    const x1 = toPercent(c.from)
                    const x2 = toPercent(c.to)
                    return (
                        <g key={`line-${c.id}`}>
                            <line x1={`${x1}%`} y1={c.cy} x2={`${x2}%`} y2={c.cy}
                                stroke={c.lineColor} strokeWidth={1.5} strokeDasharray="4,3" opacity={0.75} />
                            <line x1={`${x1}%`} y1={c.cy - 5} x2={`${x1}%`} y2={c.cy + 5}
                                stroke={c.lineColor} strokeWidth={1.5} opacity={0.85} />
                            <line x1={`${x2}%`} y1={c.cy - 5} x2={`${x2}%`} y2={c.cy + 5}
                                stroke={c.lineColor} strokeWidth={1.5} opacity={0.85} />
                        </g>
                    )
                })}

                {/* ===== CONECTORES: luego pills + textos (encima de las líneas) ===== */}
                {conectores.map(c => {
                    const x1 = toPercent(c.from)
                    const x2 = toPercent(c.to)
                    const mid = (x1 + x2) / 2
                    const pillW = Math.max(88, c.label.length * 6.8)
                    return (
                        <g key={`pill-${c.id}`}>
                            <rect
                                x={`${mid}%`} y={c.cy - 9}
                                width={pillW} height={18}
                                rx={9} ry={9}
                                transform={`translate(${-pillW / 2}, 0)`}
                                fill={c.pillFill}
                                stroke={c.pillStroke}
                                strokeWidth={1}
                            />
                            <text x={`${mid}%`} y={c.cy + 4} textAnchor="middle" fill="#fff" fontSize={12} fontWeight={700}>
                                {c.label}
                            </text>
                        </g>
                    )
                })}
            </svg>

            {/* ===== METRICS BAR ===== */}
            <div
                className="rounded-lg px-4 py-2.5 flex items-center justify-center gap-5 flex-wrap"
                style={{
                    background: 'var(--bg-secondary)',
                    fontSize: 13,
                    color: 'var(--text-muted)',
                    marginTop: 8,
                }}
            >
                <span><strong style={{ color: 'var(--text-primary)', fontSize: 16 }}>{stockUsado}</strong> ud actuales</span>
                <span style={{ opacity: 0.3 }}>·</span>
                <span><strong style={{ color: 'var(--text-primary)', fontSize: 16 }}>{fmtN(velPonderada)}</strong> ud/día</span>
                <span style={{ opacity: 0.3 }}>·</span>
                <span>CPA: <strong style={{ color: '#3b82f6', fontSize: 16 }}>{fmt(cpa)}</strong></span>
                <span style={{ opacity: 0.3 }}>·</span>
                <span>ROAS: <strong style={{ color: '#10b981', fontSize: 16 }}>{roas != null ? roas.toFixed(2) : '—'}x</strong></span>
            </div>
        </div>
    )
}
