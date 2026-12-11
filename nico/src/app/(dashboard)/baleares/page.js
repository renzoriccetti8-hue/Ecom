'use client'

// Panel Baleares — mide si renta enviar a las Islas (CP 07xxx) vía LOPI/MRW.
// Baleares tarda 5-7 días hábiles (vs 24-48h península) → más riesgo de rechazo en COD.
// Fuente: client_risk_profiles filtrado por dirección de Illes Balears.
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'

// ── Costes/parámetros editables (ajústalos si cambian tus tarifas) ─────────────
// Validados 5-ago-2026 contra facturas MRW julio (T20261884): marítimo 6,99 + plus 17% = 8,18 €
// por MOVIMIENTO (la ida y también el retorno de una devolución).
const COST_ENVIO_BALEARES = 10.58     // envío entregado: 8,18 marítimo + 1,60 packing + 0,80 COD
const COST_DEVOLUCION_BALEARES = 17.96 // fallo completo: 8,18 ida + 8,18 retorno + 1,60 packing
const CPA = 6.5                       // ads por pedido ENVIADO (CPA real jul 5,18 × 1,25 por la parte de cancelados)
const MADURA_DIAS = 8                 // un pedido se considera "resuelto" pasados N días
// COGS por unidad según producto (coste_unitario medio real en Nico)
const COGS_UNIT = { melasma: 2.85, ojeras: 1.47, arrugas: 1.84, base: 4.20, _default: 2.5 }

const eur = (n) => (n ?? 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
const pct = (n) => (n == null ? '—' : Math.round(n) + '%')

function unitCost(summary) {
    const s = (summary || '').toLowerCase()
    if (s.includes('melasma')) return COGS_UNIT.melasma
    if (s.includes('ojeras')) return COGS_UNIT.ojeras
    if (s.includes('arrugas')) return COGS_UNIT.arrugas
    if (s.includes('base')) return COGS_UNIT.base
    return COGS_UNIT._default
}
function parseUnits(summary) {
    const m = (summary || '').match(/^\s*(\d+)\s*x/i)
    return m ? parseInt(m[1], 10) : 1
}
function parseImporte(total) {
    if (!total) return 0
    const n = parseFloat(String(total).replace(/[^\d,.-]/g, '').replace('.', '').replace(',', '.'))
    return isNaN(n) ? 0 : n
}

// Estado normalizado del pedido
const ESTADOS = {
    entregado: { label: 'Entregado', color: 'var(--color-success)', emoji: '✅' },
    enviado: { label: 'En tránsito', color: 'var(--color-info)', emoji: '🚚' },
    incidencia: { label: 'Incidencia', color: 'var(--color-warning)', emoji: '⚠️' },
    cancelado: { label: 'Cancelado', color: 'var(--color-danger)', emoji: '❌' },
    pend_envio: { label: 'Sin enviar', color: 'var(--text-muted)', emoji: '📦' },
    pendiente: { label: 'Sin enviar', color: 'var(--text-muted)', emoji: '📦' },
    _null: { label: 'Sin estado', color: 'var(--text-muted)', emoji: '·' },
}
const estadoOf = (s) => ESTADOS[s] || ESTADOS._null

export default function BalearesPage() {
    const [loading, setLoading] = useState(true)
    const [orders, setOrders] = useState([])
    const [totalOrders30, setTotalOrders30] = useState(null)
    const [error, setError] = useState(null)

    useEffect(() => {
        const load = async () => {
            const supabase = createClient()
            const since = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString()
            const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
            try {
                const [{ data, error: e1 }, { count }] = await Promise.all([
                    supabase
                        .from('client_risk_profiles')
                        .select('id, shopify_order_name, created_at, order_total, product_summary, resolution_status, has_trakium_incident, has_beeping_incident, shipping_address_clean')
                        .or('shipping_address_raw.ilike.%Illes Balears%,shipping_address_raw.ilike.% 07___ %')
                        .gte('created_at', since)
                        .order('created_at', { ascending: false }),
                    supabase
                        .from('client_risk_profiles')
                        .select('*', { count: 'exact', head: true })
                        .gte('created_at', since30),
                ])
                if (e1) throw e1
                setOrders(data || [])
                setTotalOrders30(count ?? null)
            } catch (err) {
                setError(err.message || String(err))
            } finally {
                setLoading(false)
            }
        }
        load()
    }, [])

    if (loading) return <Loader />
    if (error) return <div style={{ color: 'var(--color-danger)', fontSize: 13 }}>Error cargando Baleares: {error}</div>

    const now = Date.now()
    const days = (o) => (now - new Date(o.created_at).getTime()) / 86400000
    const in30 = orders.filter(o => days(o) <= 30)
    const in7 = orders.filter(o => days(o) <= 7)

    // Conteo por estado (todos los últimos 120d)
    const byStatus = orders.reduce((acc, o) => {
        const k = o.resolution_status || '_null'
        acc[k] = (acc[k] || 0) + 1
        return acc
    }, {})
    const nEntregado = byStatus.entregado || 0
    const nEnviado = byStatus.enviado || 0
    const nIncidencia = byStatus.incidencia || 0
    const nCancelado = byStatus.cancelado || 0
    const nSinEnviar = (byStatus.pend_envio || 0) + (byStatus.pendiente || 0) + (byStatus._null || 0)

    // Tasa de entrega SOLO sobre cohorte madura (≥ MADURA_DIAS días) y con desenlace claro
    const maduros = orders.filter(o => days(o) >= MADURA_DIAS)
    const madEntregado = maduros.filter(o => o.resolution_status === 'entregado').length
    const madFallidos = maduros.filter(o => ['cancelado', 'incidencia'].includes(o.resolution_status) || (o.resolution_status === 'enviado' && days(o) >= 14)).length
    const madBase = madEntregado + madFallidos
    const tasaEntrega = madBase > 0 ? (100 * madEntregado / madBase) : null

    // Economía media / punto de equilibrio
    const withEcon = orders.map(o => {
        const rev = parseImporte(o.order_total)
        const units = parseUnits(o.product_summary)
        const cogs = units * unitCost(o.product_summary)
        return { ...o, rev, cogs }
    })
    const avgRev = avg(withEcon.map(o => o.rev).filter(v => v > 0))
    const avgCogs = avg(withEcon.map(o => o.cogs).filter(v => v > 0))
    // margen entregado (antes de ads) y break-even incluyendo ads
    const margenOK = avgRev - avgCogs - COST_ENVIO_BALEARES
    const breakeven = (COST_DEVOLUCION_BALEARES + CPA) / (avgRev - avgCogs - COST_ENVIO_BALEARES + COST_DEVOLUCION_BALEARES)
    const breakevenPct = breakeven * 100

    const pctBaleares = totalOrders30 ? (100 * in30.length / totalOrders30) : null

    // Veredicto
    let veredicto, verColor
    if (tasaEntrega == null || madBase < 5) {
        veredicto = 'Datos aún inmaduros — la mayoría sigue en tránsito. Reevaluar cuando haya ≥5 pedidos resueltos.'
        verColor = 'var(--text-secondary)'
    } else if (tasaEntrega >= breakevenPct + 10) {
        veredicto = `RENTA. Entregas al ${pct(tasaEntrega)}, muy por encima del punto de equilibrio (${pct(breakevenPct)}).`
        verColor = 'var(--color-success)'
    } else if (tasaEntrega >= breakevenPct) {
        veredicto = `Justo por encima del equilibrio (${pct(breakevenPct)}). Renta pero con poco margen: vigila.`
        verColor = 'var(--color-warning)'
    } else {
        veredicto = `PIERDE. Entregas al ${pct(tasaEntrega)}, por debajo del equilibrio (${pct(breakevenPct)}). Plantéate apagar o pasar a prepago.`
        verColor = 'var(--color-danger)'
    }

    return (
        <div>
            {/* Header */}
            <div className="mb-5">
                <div className="flex items-center gap-3 mb-1">
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>🏝️ Baleares</h1>
                    <span style={{ fontSize: 9, fontWeight: 600, padding: '3px 8px', borderRadius: 4, background: 'var(--bg-hover)', color: 'var(--text-muted)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>CP 07xxx · LOPI/MRW</span>
                </div>
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                    ¿Renta enviar a las Islas? Baleares tarda 5-7 días hábiles (vs 24-48h península) → más riesgo de rechazo en contrareembolso.
                </p>
            </div>

            {/* KPIs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 16 }}>
                <Kpi label="Pedidos (30d)" value={in30.length} sub={pctBaleares != null ? `${pct(pctBaleares)} del total` : `${in7.length} en 7d`} />
                <Kpi label="Tasa de entrega" value={tasaEntrega == null ? '—' : pct(tasaEntrega)} sub={`madura ≥${MADURA_DIAS}d · n=${madBase}`} color={tasaEntrega == null ? undefined : (tasaEntrega >= breakevenPct ? 'var(--color-success)' : 'var(--color-danger)')} />
                <Kpi label="Equilibrio" value={pct(breakevenPct)} sub="entrega mín. para no perder" />
                <Kpi label="En tránsito" value={nEnviado} sub="aún sin resolver" color="var(--color-info)" />
                <Kpi label="Incidencias" value={nIncidencia} sub="retenidos/problema" color={nIncidencia ? 'var(--color-warning)' : undefined} />
                <Kpi label="Cancelados" value={nCancelado} sub="rechazados" color={nCancelado ? 'var(--color-danger)' : undefined} />
            </div>

            {/* Veredicto */}
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderLeft: `3px solid ${verColor}`, borderRadius: 10, padding: '12px 16px', marginBottom: 16 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>Veredicto</div>
                <div style={{ fontSize: 14, fontWeight: 600, color: verColor }}>{veredicto}</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
                    Pedido medio {eur(avgRev)} · COGS {eur(avgCogs)} · envío {eur(COST_ENVIO_BALEARES)} → margen si entrega ≈ <b style={{ color: 'var(--text-primary)' }}>{eur(margenOK)}</b> (antes de ads).
                    Con {eur(CPA)} de ads y {eur(COST_DEVOLUCION_BALEARES)} de devolución, el punto de equilibrio son <b style={{ color: 'var(--text-primary)' }}>{pct(breakevenPct)}</b> de entregas.
                </div>
            </div>

            {/* Barra de estados */}
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 10, padding: 16, marginBottom: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 10 }}>Estado de los {orders.length} pedidos (120d)</div>
                <StatusBar segments={[
                    { n: nEntregado, ...ESTADOS.entregado },
                    { n: nEnviado, ...ESTADOS.enviado },
                    { n: nIncidencia, ...ESTADOS.incidencia },
                    { n: nCancelado, ...ESTADOS.cancelado },
                    { n: nSinEnviar, label: 'Sin enviar', color: 'var(--text-muted)', emoji: '📦' },
                ]} total={orders.length} />
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 10 }}>
                    ℹ️ Costes reales de factura MRW: entrega {eur(COST_ENVIO_BALEARES)} · fallo completo {eur(COST_DEVOLUCION_BALEARES)} (ida + retorno marítimo). Desde ago-2026 la página de Facturación ya aplica este recargo (península 5,90 €).
                </div>
            </div>

            {/* Tabla */}
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 10, overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                        <tr style={{ background: 'var(--bg-table-header, var(--bg-hover))', textAlign: 'left' }}>
                            <Th>Pedido</Th><Th>Fecha</Th><Th>Producto</Th><Th>Importe</Th><Th>CP / Ciudad</Th><Th>Estado</Th>
                        </tr>
                    </thead>
                    <tbody>
                        {orders.map(o => {
                            const e = estadoOf(o.resolution_status)
                            const cpCiudad = (o.shipping_address_clean || '').split(',').slice(-3, -1).map(s => s.trim()).reverse().join(' · ')
                            return (
                                <tr key={o.id} style={{ borderTop: '1px solid var(--border-color)' }}>
                                    <Td><b style={{ color: 'var(--text-primary)' }}>{o.shopify_order_name}</b></Td>
                                    <Td>{new Date(o.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</Td>
                                    <Td>{o.product_summary}</Td>
                                    <Td>{o.order_total}</Td>
                                    <Td style={{ color: 'var(--text-muted)' }}>{cpCiudad}</Td>
                                    <Td><span style={{ color: e.color, fontWeight: 600 }}>{e.emoji} {e.label}</span></Td>
                                </tr>
                            )
                        })}
                        {orders.length === 0 && (
                            <tr><Td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>Sin pedidos a Baleares en los últimos 120 días.</Td></tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    )
}

// ── Helpers de UI ──────────────────────────────────────────────────────────────
function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0 }

function Kpi({ label, value, sub, color }) {
    return (
        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 10, padding: '12px 14px' }}>
            <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: color || 'var(--text-primary)', lineHeight: 1.2, marginTop: 2 }}>{value}</div>
            {sub && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{sub}</div>}
        </div>
    )
}

function StatusBar({ segments, total }) {
    const segs = segments.filter(s => s.n > 0)
    return (
        <div>
            <div style={{ display: 'flex', height: 22, borderRadius: 6, overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                {segs.map((s, i) => (
                    <div key={i} title={`${s.label}: ${s.n}`} style={{ width: `${100 * s.n / total}%`, background: s.color, opacity: 0.85 }} />
                ))}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8 }}>
                {segs.map((s, i) => (
                    <span key={i} style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: s.color, marginRight: 5 }} />
                        {s.emoji} {s.label} <b style={{ color: 'var(--text-primary)' }}>{s.n}</b>
                    </span>
                ))}
            </div>
        </div>
    )
}

const Th = ({ children }) => <th style={{ padding: '8px 12px', fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{children}</th>
const Td = ({ children, style, colSpan }) => <td colSpan={colSpan} style={{ padding: '8px 12px', color: 'var(--text-secondary)', ...style }}>{children}</td>

function Loader() {
    return (
        <div className="flex items-center justify-center py-16">
            <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                <span>Cargando Baleares...</span>
            </div>
        </div>
    )
}