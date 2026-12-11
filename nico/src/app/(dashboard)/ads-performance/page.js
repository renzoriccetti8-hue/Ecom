'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { createClient } from '@/lib/supabase'

// ============================================================
// LÓGICA DE SEÑALES — getAdSignal
// ============================================================
function getAdMetrics(dailyRows) {
    if (!dailyRows.length) return null
    const sorted = [...dailyRows].sort((a, b) => a.fecha.localeCompare(b.fecha))
    const totalSpend = sorted.reduce((s, x) => s + Number(x.spend), 0)
    const totalPurchases = sorted.reduce((s, x) => s + Number(x.purchases), 0)
    const avgDailySpend = totalSpend / sorted.length
    // CPA ponderado = totalSpend / totalPurchases (como Meta Ads Manager)
    // Si no hay compras, CPA = Infinity (no se puede calcular)
    const weightedCpa = totalPurchases > 0 ? totalSpend / totalPurchases : Infinity
    const lastDayCpa = Number(sorted[sorted.length - 1].cpa)
    const prevDayCpa = sorted.length >= 2 ? Number(sorted[sorted.length - 2].cpa) : lastDayCpa
    // Tendencia: calcular CPA ponderado de los últimos 3 días vs anteriores
    const last3 = sorted.slice(-3)
    const last3spend = last3.reduce((s, x) => s + Number(x.spend), 0)
    const last3purch = last3.reduce((s, x) => s + Number(x.purchases), 0)
    const last3cpa = last3purch > 0 ? last3spend / last3purch : Infinity
    const prev3 = sorted.slice(-6, -3)
    const prev3spend = prev3.reduce((s, x) => s + Number(x.spend), 0)
    const prev3purch = prev3.reduce((s, x) => s + Number(x.purchases), 0)
    const prev3cpa = prev3purch > 0 ? prev3spend / prev3purch : Infinity
    const isRising = prev3.length >= 2 && isFinite(last3cpa) && isFinite(prev3cpa) && last3cpa > prev3cpa * 1.1
    const isFalling = prev3.length >= 2 && isFinite(last3cpa) && isFinite(prev3cpa) && last3cpa < prev3cpa * 0.9
    const cpaSpike24h = prevDayCpa > 0 ? lastDayCpa / prevDayCpa : 1
    const todaySpend = Number(sorted[sorted.length - 1].spend)
    const todayPurchases = Number(sorted[sorted.length - 1].purchases)
    const totalPurchaseValue = sorted.reduce((s, x) => s + Number(x.purchase_value || 0), 0)
    // ROAS ponderado = totalPurchaseValue / totalSpend
    const weightedRoas = totalSpend > 0 && totalPurchaseValue > 0
        ? totalPurchaseValue / totalSpend
        : (totalPurchases > 0 ? (totalPurchases * 29.99) / totalSpend : 0)
    const avgCtr = sorted.reduce((s, x) => s + Number(x.ctr), 0) / sorted.length
    const totalImpressions = sorted.reduce((s, x) => s + Number(x.impressions), 0)
    const totalClicks = sorted.reduce((s, x) => s + Number(x.clicks), 0)
    // dailyCpas para sparklines: CPA ponderado ACUMULADO por día
    const dailyCpas = sorted.map(x => {
        const p = Number(x.purchases)
        const s = Number(x.spend)
        return p > 0 ? s / p : null  // null = sin ventas ese día
    })
    const firstDate = sorted[0].fecha
    const lastDate = sorted[sorted.length - 1].fecha
    return {
        totalSpend, avgDailySpend, weightedCpa, lastDayCpa, prevDayCpa, totalPurchases,
        weightedRoas, isRising, isFalling, cpaSpike24h, todaySpend, todayPurchases,
        avgCtr, totalImpressions, totalClicks, daysRunning: sorted.length,
        dailyCpas, dailySpend: sorted.map(x => Number(x.spend)),
        firstDate, lastDate,
    }
}

function getAdSignal(metrics, config) {
    if (!metrics) return { signal: 'unknown', label: '?', color: '#71717a', bg: 'transparent', desc: 'Sin datos', priority: 9 }
    const { cpa_good = 5, cpa_bad = 7, cpa_kill = 9, min_spend_judge = 15 } = config || {}
    const m = metrics
    const cpa = m.weightedCpa
    // Sin ventas: si ha gastado >= min_spend_judge → Apagar
    if (m.totalPurchases === 0 && m.totalSpend >= min_spend_judge) return { signal: 'kill', label: 'Apagar', color: '#ef4444', bg: 'rgba(239,68,68,0.08)', desc: `${m.totalSpend.toFixed(0)}\u20ac sin ventas \u2014 apagar`, priority: 0 }
    if (m.totalPurchases === 0) return { signal: 'learning', label: 'Aprendiendo', color: '#60a5fa', bg: 'rgba(59,130,246,0.1)', desc: `${m.totalSpend.toFixed(0)}\u20ac gastados \u2014 dejar hasta ${min_spend_judge}\u20ac`, priority: 5 }
    // Con ventas pero poco gasto → aprendiendo
    if (m.totalSpend < min_spend_judge) return { signal: 'learning', label: 'Aprendiendo', color: '#60a5fa', bg: 'rgba(59,130,246,0.1)', desc: `${m.totalSpend.toFixed(0)}\u20ac gastados \u2014 dejar hasta ${min_spend_judge}\u20ac`, priority: 5 }
    // CPA > 9 → Apagar (sin duda)
    if (cpa > cpa_kill) return { signal: 'kill', label: 'Apagar', color: '#ef4444', bg: 'rgba(239,68,68,0.08)', desc: `CPA ${cpa.toFixed(1)}\u20ac > ${cpa_kill}\u20ac \u2014 apagar`, priority: 0 }
    // CPA > 7 → Vigilar (zona peligro)
    if (cpa > cpa_bad) return { signal: 'warning', label: 'Vigilar', color: '#f59e0b', bg: 'rgba(245,158,11,0.08)', desc: `CPA ${cpa.toFixed(1)}\u20ac > ${cpa_bad}\u20ac \u2014 vigilar`, priority: 2 }
    // CPA <= 5 + bajando → Escalar
    if (cpa <= cpa_good && m.isFalling) return { signal: 'scale', label: 'Escalar', color: '#10b981', bg: 'rgba(16,185,129,0.08)', desc: `CPA ${cpa.toFixed(1)}\u20ac bajando \u2014 subir budget`, priority: 1 }
    // CPA <= 5 → Top
    if (cpa <= cpa_good) return { signal: 'good', label: 'Top', color: '#22c55e', bg: 'rgba(34,197,94,0.08)', desc: `CPA ${cpa.toFixed(1)}\u20ac \u2014 no tocar`, priority: 4 }
    // CPA 5-7 + subiendo → Vigilar
    if (cpa <= cpa_bad && m.isRising) return { signal: 'warning', label: 'Vigilar', color: '#f59e0b', bg: 'rgba(245,158,11,0.08)', desc: `CPA ${cpa.toFixed(1)}\u20ac subiendo \u2014 ojo`, priority: 2 }
    // CPA 5-7 estable → OK
    if (cpa <= cpa_bad) return { signal: 'ok', label: 'OK', color: '#a3a3a3', bg: 'rgba(163,163,163,0.08)', desc: `CPA ${cpa.toFixed(1)}\u20ac \u2014 mantener`, priority: 3 }
    return { signal: 'kill', label: 'Apagar', color: '#ef4444', bg: 'rgba(239,68,68,0.08)', desc: `CPA ${cpa.toFixed(1)}\u20ac alto`, priority: 0 }
}

// ============================================================
// SPARKLINE COMPONENT
// ============================================================
function Sparkline({ data, color, cpaGood = 6, cpaBad = 8, width = 90, height = 28 }) {
    if (!data || data.length < 2) return <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>—</span>
    // Filter out null values (days without purchases)
    const validData = data.map((v, i) => ({ v, i })).filter(d => d.v !== null && d.v !== undefined && isFinite(d.v))
    if (validData.length < 2) return <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>—</span>
    const vals = validData.map(d => d.v)
    const min = Math.min(...vals) * 0.85
    const max = Math.max(...vals) * 1.15
    const range = max - min || 1
    const pts = validData.map((d, idx) => `${(idx / (validData.length - 1)) * width},${height - ((d.v - min) / range) * (height - 6) - 3}`).join(' ')
    const goodY = height - ((cpaGood - min) / range) * (height - 6) - 3
    const badY = height - ((cpaBad - min) / range) * (height - 6) - 3
    const lastPt = pts.split(' ').pop().split(',')
    return (
        <svg width={width} height={height} style={{ display: 'block' }}>
            {goodY > 0 && goodY < height && <line x1="0" y1={goodY} x2={width} y2={goodY} stroke="#22c55e" strokeWidth="0.5" strokeDasharray="2,2" opacity="0.4" />}
            {badY > 0 && badY < height && <line x1="0" y1={badY} x2={width} y2={badY} stroke="#ef4444" strokeWidth="0.5" strokeDasharray="2,2" opacity="0.4" />}
            <polyline points={pts} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx={parseFloat(lastPt[0])} cy={parseFloat(lastPt[1])} r="3" fill={color} />
        </svg>
    )
}

// ============================================================
// CPA BADGE
// ============================================================
function CpaBadge({ cpa, cpaGood = 5, cpaBad = 7 }) {
    if (!isFinite(cpa)) return <span style={{ fontWeight: 600, color: 'var(--text-muted)', fontSize: 13 }}>—</span>
    const good = cpa <= cpaGood
    const ok = cpa <= cpaBad
    return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: 22, fontVariantNumeric: 'tabular-nums' }}>{cpa.toFixed(1)}€</span>
            <span style={{
                fontSize: 8, fontWeight: 700, padding: '2px 5px', borderRadius: 3,
                background: good ? 'rgba(16,185,129,0.12)' : ok ? 'rgba(245,158,11,0.12)' : 'rgba(239,68,68,0.12)',
                color: good ? '#10b981' : ok ? '#f59e0b' : '#ef4444',
                textTransform: 'uppercase'
            }}>
                {good ? 'Top' : ok ? 'Reg' : 'Mal'}
            </span>
        </div>
    )
}

// ============================================================
// PROTOCOL DATA (static)
// ============================================================
const PROTOCOL_BLOCKS = [
    { day: 'Lunes', emoji: '📊', title: 'Check rápido (2 min)', color: 'var(--color-info)',
      tasks: ['Abrir pestaña Alertas — ¿hay emergencias del finde?', 'Si hay algún 🚨 → actuar (apagar ad, pausar)', 'Si no hay emergencias → no tocar nada, seguir con tu día'] },
    { day: 'Miércoles', emoji: '👀', title: 'Vistazo medio (5 min)', color: '#8b5cf6',
      tasks: ['Abrir Revisión Semanal — mirar CPA medio por producto', '¿Algún ad pasó de 😐 Regular a 🔴 Apagar? → Apagar', '¿Algún ad nuevo en 🔄 Aprendiendo ya tiene 15€+? → Revisar señal', 'Anotar cuántos creativos nuevos necesitas para el domingo'] },
    { day: 'Viernes', emoji: '🎬', title: 'Producción de creativos (1-2h)', color: 'var(--color-warning)',
      tasks: ['Mirar plan de acción → ¿cuántos creativos nuevos necesitas?', 'Buscar referencias (TikTok Ad Library, Meta Library)', 'Traducir/adaptar scripts — máximo 3-4 creativos', 'Enviar a editores o grabar tú mismo', 'Objetivo: tener creativos LISTOS para subir el domingo'] },
    { day: 'Domingo', emoji: '🔄', title: 'Revisión semanal completa (30 min)', color: 'var(--color-success)',
      tasks: ['1. Abrir Revisión Semanal → revisar cada producto', '2. APAGAR todos los ads marcados 🔴', '3. SUBIR los creativos nuevos que preparaste el viernes', '4. ¿Algún ad 🔥 Escalar? → Subir su presupuesto +20%', '5. Verificar ratio: ¿tienes 1 ad por cada 10€/día?', '6. Comprobar: ¿CPA medio del producto está en zona verde?', '7. Si sobran creativos → guardar para la semana que viene'] },
]

// ============================================================
// MAIN PAGE
// ============================================================
export default function AdsPerformancePage() {
    const supabase = createClient()
    const [view, setView] = useState('review')
    const [filterProduct, setFilterProduct] = useState('all')
    const [sortBy, setSortBy] = useState('signal')
    const [sortDir, setSortDir] = useState('asc')
    const [loading, setLoading] = useState(true)
    const [period, setPeriod] = useState(7)  // 7, 14, 30

    // Data
    const [adsRaw, setAdsRaw] = useState([])
    const [configs, setConfigs] = useState([])
    const [productos, setProductos] = useState([])
    const [alerts, setAlerts] = useState([])
    const [pausedAds, setPausedAds] = useState([])  // ad_ids that are paused
    const [pausingId, setPausingId] = useState(null) // ad_id currently being toggled

    // Load data
    const loadData = useCallback(async () => {
        setLoading(true)
        const now = new Date()
        const from = new Date(now); from.setDate(from.getDate() - period)
        const fromStr = from.toISOString().split('T')[0]

        const [adsRes, configRes, prodRes, alertRes, pausedRes] = await Promise.all([
            supabase.from('meta_ads_daily').select('*').gte('fecha', fromStr).order('fecha'),
            supabase.from('products_config').select('*, productos(id, nombre, slug, color)'),
            supabase.from('productos').select('id, nombre, slug, color, presupuesto_ads_diario').eq('activo', true),
            supabase.from('ads_alerts').select('*').eq('activa', true).order('created_at', { ascending: false }).limit(50),
            supabase.from('ads_paused').select('*').order('paused_at', { ascending: false }),
        ])

        setAdsRaw(adsRes.data || [])
        setConfigs(configRes.data || [])
        setProductos(prodRes.data || [])
        setAlerts(alertRes.data || [])
        setPausedAds(pausedRes.data || [])
        setLoading(false)
    }, [period])

    useEffect(() => { loadData() }, [loadData, period])

    // Get config for a product
    const getConfig = useCallback((productoId) => {
        const cfg = configs.find(c => c.producto_id === productoId)
        return cfg || { cpa_good: 5, cpa_bad: 7, cpa_kill: 9, min_spend_judge: 15, euro_per_creative: 10, daily_budget: 60 }
    }, [configs])

    // Group ads by ad_id (campaign)
    const adGroups = useMemo(() => {
        const groups = {}
        for (const row of adsRaw) {
            if (!groups[row.ad_id]) groups[row.ad_id] = { ad_id: row.ad_id, ad_name: row.ad_name, campaign_name: row.campaign_name, producto_id: row.producto_id, rows: [] }
            groups[row.ad_id].rows.push(row)
        }
        return Object.values(groups)
    }, [adsRaw])

    // Resolve producto_id from campaign_name if null
    const resolveProducto = useCallback((group) => {
        if (group.producto_id) return group.producto_id
        const name = (group.campaign_name || '').toLowerCase()
        // Buscar match por slug o keywords conocidas en el nombre de campaña
        for (const p of productos) {
            if (name.includes(p.slug)) return p.id
        }
        // Fallback keywords legacy
        const ojeras = productos.find(p => p.slug === 'ojeras')
        if (name.includes('ojeras') || name.includes('corrector')) return ojeras?.id
        const arrugas = productos.find(p => p.slug === 'arrugas')
        return arrugas?.id
    }, [productos])

    // Set of paused ad_ids for quick lookup
    const pausedSet = useMemo(() => new Set(pausedAds.map(p => p.ad_id)), [pausedAds])

    // Build enriched ads with metrics + signals
    const enrichedAds = useMemo(() => {
        return adGroups.map(group => {
            const productoId = resolveProducto(group)
            const config = getConfig(productoId)
            const metrics = getAdMetrics(group.rows)
            const signal = getAdSignal(metrics, config)
            const producto = productos.find(p => p.id === productoId)
            const isPaused = pausedSet.has(group.ad_id)
            return { ...group, productoId, config, metrics, signal, producto, isPaused }
        })
    }, [adGroups, resolveProducto, getConfig, productos, pausedSet])

    // Active ads (not paused)
    const activeAds = useMemo(() => enrichedAds.filter(a => !a.isPaused), [enrichedAds])
    // Paused ads
    const pausedEnrichedAds = useMemo(() => enrichedAds.filter(a => a.isPaused), [enrichedAds])

    // Filtered + sorted (only active)
    const filteredAds = useMemo(() => {
        let ads = activeAds
        if (filterProduct !== 'all') ads = ads.filter(a => a.productoId === filterProduct)
        return [...ads].sort((a, b) => {
            const mult = sortDir === 'asc' ? 1 : -1
            if (sortBy === 'signal') return (a.signal.priority - b.signal.priority) * mult
            if (sortBy === 'cpa') { const aCpa = isFinite(a.metrics?.weightedCpa) ? a.metrics.weightedCpa : 9999; const bCpa = isFinite(b.metrics?.weightedCpa) ? b.metrics.weightedCpa : 9999; return (aCpa - bCpa) * mult }
            if (sortBy === 'roas') return ((a.metrics?.weightedRoas || 0) - (b.metrics?.weightedRoas || 0)) * mult
            if (sortBy === 'spend') return ((a.metrics?.avgDailySpend || 0) - (b.metrics?.avgDailySpend || 0)) * mult
            return 0
        })
    }, [activeAds, filterProduct, sortBy, sortDir])

    // Filtered paused ads
    const filteredPausedAds = useMemo(() => {
        let ads = pausedEnrichedAds
        if (filterProduct !== 'all') ads = ads.filter(a => a.productoId === filterProduct)
        return ads
    }, [pausedEnrichedAds, filterProduct])

    // Pause an ad
    const pauseAd = async (ad) => {
        setPausingId(ad.ad_id)
        const { error } = await supabase.from('ads_paused').insert({
            ad_id: ad.ad_id,
            ad_name: ad.ad_name,
            producto_id: ad.productoId || null,
            motivo: ad.signal?.desc || 'Apagado manualmente',
        })
        if (!error) {
            setPausedAds(prev => [{ ad_id: ad.ad_id, ad_name: ad.ad_name, producto_id: ad.productoId, motivo: ad.signal?.desc, paused_at: new Date().toISOString() }, ...prev])
        }
        setPausingId(null)
    }

    // Resume (un-pause) an ad
    const resumeAd = async (adId) => {
        setPausingId(adId)
        const { error } = await supabase.from('ads_paused').delete().eq('ad_id', adId)
        if (!error) {
            setPausedAds(prev => prev.filter(p => p.ad_id !== adId))
        }
        setPausingId(null)
    }

    // Product stats for snapshot cards (only active ads, exclude sin_asignar)
    const productStats = useMemo(() => {
        return productos
            .filter(p => p.slug !== 'sin_asignar')
            .map(p => {
                const pAds = activeAds.filter(a => a.productoId === p.id)
                const pPaused = pausedEnrichedAds.filter(a => a.productoId === p.id)
                const cfg = getConfig(p.id)
                const allMetrics = pAds.map(a => a.metrics).filter(Boolean)
                const totalSpend = allMetrics.reduce((s, m) => s + m.totalSpend, 0)
                const totalPurch = allMetrics.reduce((s, m) => s + m.totalPurchases, 0)
                const avgDaily = allMetrics.reduce((s, m) => s + m.avgDailySpend, 0)
                const weightedCpa = totalPurch > 0 ? totalSpend / totalPurch : 0
                const avgRoas = allMetrics.length > 0 ? allMetrics.reduce((s, m) => s + m.weightedRoas, 0) / allMetrics.length : 0
                const recommended = Math.round(cfg.daily_budget / cfg.euro_per_creative)
                const toKill = pAds.filter(a => a.signal.signal === 'kill').length
                const needNew = Math.max(0, recommended - (pAds.length - toKill))
                return { ...p, config: cfg, activeCount: pAds.length, pausedCount: pPaused.length, recommended, toKill, weightedCpa, avgRoas, totalSpend, avgDaily, needNew }
            })
    }, [productos, activeAds, pausedEnrichedAds, getConfig])

    const toggleSort = (col) => {
        if (sortBy === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
        else { setSortBy(col); setSortDir(col === 'roas' ? 'desc' : 'asc') }
    }

    // Generate frontend alerts from active ads only
    const computedAlerts = useMemo(() => {
        const result = []
        activeAds.forEach(ad => {
            if (!ad.metrics) return
            const m = ad.metrics; const sig = ad.signal
            if (m.cpaSpike24h >= (ad.config.emergency_cpa_spike || 1.5) && m.totalSpend >= ad.config.min_spend_judge)
                result.push({ type: 'emergency', icon: '🚨', title: `CPA disparado en ${ad.ad_name}`, desc: `CPA subió de ${m.prevDayCpa.toFixed(1)}€ a ${m.lastDayCpa.toFixed(1)}€ en 24h (+${((m.cpaSpike24h - 1) * 100).toFixed(0)}%). Apagar inmediatamente.`, product: ad.producto?.nombre, time: 'Hace 2h', action: 'Apagar este ad ahora', actionColor: '#ef4444' })
            if (m.todaySpend >= (ad.config.emergency_spend_no_sale || 20) && m.todayPurchases === 0)
                result.push({ type: 'emergency', icon: '🚨', title: `${m.todaySpend.toFixed(0)}€ gastados hoy sin ventas`, desc: `${ad.ad_name} lleva ${m.todaySpend.toFixed(0)}€ gastados hoy con 0 ventas. Considera pausar.`, product: ad.producto?.nombre, time: 'Ahora', action: 'Pausar ad', actionColor: '#ef4444' })
            if (sig.signal === 'kill')
                result.push({ type: 'action', icon: '🔴', title: `Apagar: ${ad.ad_name}`, desc: sig.desc, product: ad.producto?.nombre, time: 'Revisión semanal', action: 'Apagar y reemplazar', actionColor: '#ef4444' })
            if (sig.signal === 'scale')
                result.push({ type: 'positive', icon: '🔥', title: `Escalar: ${ad.ad_name}`, desc: sig.desc, product: ad.producto?.nombre, time: 'Revisión semanal', action: 'Subir presupuesto +20%', actionColor: '#10b981' })
        })
        // Creative pipeline alerts
        productStats.forEach(p => {
            if (p.needNew > 0)
                result.push({ type: 'info', icon: '📝', title: `${p.nombre}: necesitas ${p.needNew} creativo${p.needNew > 1 ? 's' : ''}`, desc: `Tras apagar ${p.toKill}, quedan ${p.activeCount - p.toKill}/${p.recommended} ads. Prepara ${p.needNew} nuevo${p.needNew > 1 ? 's' : ''} para el domingo.`, product: p.nombre, time: 'Viernes', action: `Preparar ${p.needNew} creativos`, actionColor: '#60a5fa' })
        })
        return result.sort((a, b) => ({ emergency: 0, action: 1, info: 2, positive: 3 }[a.type] || 4) - ({ emergency: 0, action: 1, info: 2, positive: 3 }[b.type] || 4))
    }, [activeAds, productStats])

    const emergencyCount = computedAlerts.filter(a => a.type === 'emergency').length

    // Dismiss DB alert
    const dismissAlert = async (id) => {
        await supabase.from('ads_alerts').update({ activa: false }).eq('id', id)
        setAlerts(prev => prev.filter(a => a.id !== id))
    }

    // Tab style
    const tabStyle = (active) => ({
        fontSize: 12, fontWeight: 600, padding: '7px 14px', borderRadius: 8, border: '1px solid',
        cursor: 'pointer', position: 'relative', transition: 'all 0.2s',
        borderColor: active ? 'var(--color-info)' : 'var(--border-color)',
        background: active ? 'rgba(59,130,246,0.1)' : 'var(--bg-card)',
        color: active ? 'var(--color-info)' : 'var(--text-muted)',
    })

    if (loading) return (
        <div className="flex items-center justify-center py-16">
            <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                <span>Cargando datos de Ads...</span>
            </div>
        </div>
    )

    return (
        <div>
            {/* HEADER */}
            <div className="mb-5">
                <div className="flex items-center gap-3 mb-1">
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Ads & Performance</h1>
                    <span style={{ fontSize: 9, fontWeight: 600, padding: '3px 8px', borderRadius: 4, background: 'var(--bg-hover)', color: 'var(--text-muted)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>AureaDashboard</span>
                </div>
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Sistema operativo de ads · Revisión semanal</p>
            </div>

            {/* NAV TABS + PERIOD SELECTOR */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button onClick={() => setView('review')} style={tabStyle(view === 'review')}>
                        📊 Revisión Semanal {activeAds.length > 0 && <span style={{ position: 'absolute', top: -4, right: -4, background: '#3b82f6', color: '#fff', fontSize: 9, fontWeight: 800, width: 16, height: 16, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{activeAds.length}</span>}
                    </button>
                    <button onClick={() => setView('paused')} style={tabStyle(view === 'paused')}>
                        ⏸️ Apagados {pausedAds.length > 0 && <span style={{ position: 'absolute', top: -4, right: -4, background: '#71717a', color: '#fff', fontSize: 9, fontWeight: 800, width: 16, height: 16, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{pausedAds.length}</span>}
                    </button>
                    <button onClick={() => setView('protocol')} style={tabStyle(view === 'protocol')}>📅 Protocolo</button>
                    <button onClick={() => setView('rules')} style={tabStyle(view === 'rules')}>⚙️ Reglas</button>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                    {[7, 14, 30].map(d => (
                        <button key={d} onClick={() => setPeriod(d)} style={{
                            fontSize: 11, fontWeight: 600, padding: '5px 10px', borderRadius: 6, cursor: 'pointer',
                            border: '1px solid', transition: 'all 0.2s',
                            borderColor: period === d ? 'var(--color-info)' : 'var(--border-color)',
                            background: period === d ? 'rgba(59,130,246,0.1)' : 'var(--bg-card)',
                            color: period === d ? 'var(--color-info)' : 'var(--text-muted)',
                        }}>{d}d</button>
                    ))}
                </div>
            </div>



            {/* ============ REVIEW VIEW ============ */}
            {view === 'review' && (
                <div>
                    {/* Product Filter Pills — above cards */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
                        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', paddingBottom: 2 }}>
                            {['all', ...productos.filter(p => p.slug !== 'sin_asignar').map(p => p.id)].map(val => (
                                <button key={val} onClick={() => setFilterProduct(val)} className="badge" style={{
                                    cursor: 'pointer', padding: '4px 10px',
                                    background: filterProduct === val ? 'rgba(59,130,246,0.12)' : 'var(--bg-hover)',
                                    color: filterProduct === val ? 'var(--color-info)' : 'var(--text-muted)',
                                    border: `1px solid ${filterProduct === val ? 'var(--color-info)' : 'var(--border-color)'}`,
                                }}>
                                    {val === 'all' ? '📊 Todos' : <><span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: productos.find(p => p.id === val)?.color || '#8b5cf6', marginRight: 4 }}></span>{productos.find(p => p.id === val)?.nombre}</>}
                                </button>
                            ))}
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{filteredAds.length} activos{filteredPausedAds.length > 0 && ` · ${filteredPausedAds.length} apagados`}</div>
                    </div>

                    {/* Product Snapshot Cards — only show selected or all */}
                    <div className="grid grid-cols-2 gap-3 mb-5">
                        {productStats
                            .filter(p => filterProduct === 'all' || filterProduct === p.id)
                            .map(p => (
                            <div key={p.id} className="card" onClick={() => setFilterProduct(filterProduct === p.id ? 'all' : p.id)}
                                style={{ cursor: 'pointer', padding: '16px 18px', borderColor: filterProduct === p.id ? 'var(--color-info)' : undefined }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                                    <div>
                                        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                                            <span style={{ width: 8, height: 8, borderRadius: '50%', background: p.color || '#8b5cf6', display: 'inline-block', flexShrink: 0 }}></span>
                                            {p.nombre}
                                        </div>
                                        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
                                            {p.activeCount} activos · {p.recommended} ideal · {p.config.daily_budget}€/día
                                            {p.pausedCount > 0 && <span style={{ color: '#71717a' }}> · {p.pausedCount} apagados</span>}
                                        </div>
                                    </div>
                                    <span className="badge badge-info" style={{ height: 'fit-content', fontSize: 10 }}>
                                        {filterProduct === p.id ? '✓ Filtrado' : 'Filtrar'}
                                    </span>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
                                    {[
                                        { l: 'CPA medio', v: isFinite(p.weightedCpa) ? <CpaBadge cpa={p.weightedCpa} cpaGood={p.config.cpa_good} cpaBad={p.config.cpa_bad} /> : '—' },
                                        { l: 'ROAS', v: `${p.avgRoas.toFixed(1)}x`, c: p.avgRoas >= 3 ? 'var(--color-success)' : 'var(--color-warning)' },
                                        { l: '€/día real', v: `${p.avgDaily.toFixed(0)}€`, c: 'var(--text-secondary)' },
                                        { l: 'Ads ratio', v: `${p.activeCount - p.toKill}/${p.recommended}`, c: (p.activeCount - p.toKill) >= p.recommended ? 'var(--color-success)' : 'var(--color-danger)' },
                                    ].map((kpi, i) => (
                                        <div key={i}>
                                            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{kpi.l}</div>
                                            <div style={{ fontSize: typeof kpi.v === 'string' ? 24 : 20, fontWeight: 700, color: kpi.c || 'var(--text-primary)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{kpi.v}</div>
                                        </div>
                                    ))}
                                </div>
                                {(p.toKill > 0 || p.needNew > 0) && (
                                    <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border-color)', fontSize: 11, color: 'var(--text-secondary)' }}>
                                        {p.toKill > 0 && <span style={{ color: 'var(--color-danger)' }}>Apagar {p.toKill} </span>}
                                        {p.needNew > 0 && <span style={{ color: 'var(--color-info)' }}>→ Meter {p.needNew} nuevos</span>}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>

                    {/* Ads Table Header */}

                    {/* Ads Table */}
                    {filteredAds.length > 0 ? (
                    <div className="card" style={{ overflow: 'hidden', padding: 0 }}>
                        <div style={{ overflowX: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                                <thead>
                                    <tr>
                                        {[
                                            { key: null, label: 'Creativo' },
                                            { key: 'signal', label: 'Estado' },
                                            { key: 'cpa', label: 'CPA' },
                                            { key: 'roas', label: 'ROAS' },
                                            { key: 'spend', label: '€/día' },
                                            { key: null, label: 'CPA 7d' },
                                            { key: null, label: 'Acción' },
                                            { key: null, label: '' },
                                        ].map((col, i) => (
                                            <th key={i} onClick={() => col.key && toggleSort(col.key)}
                                                style={{
                                                    textAlign: 'left', padding: '9px 10px', fontSize: 9, fontWeight: 600,
                                                    color: sortBy === col.key ? 'var(--text-primary)' : 'var(--text-muted)',
                                                    textTransform: 'uppercase', letterSpacing: '0.06em',
                                                    borderBottom: '1px solid var(--border-color)',
                                                    cursor: col.key ? 'pointer' : 'default', userSelect: 'none',
                                                    background: sortBy === col.key ? 'var(--bg-hover)' : 'var(--bg-table-header)', whiteSpace: 'nowrap',
                                                }}>
                                                {col.label} {col.key && <span style={{ fontSize: 8, opacity: sortBy === col.key ? 1 : 0.3 }}>{sortBy === col.key ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}</span>}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredAds.map((ad, idx) => {
                                        const m = ad.metrics; const sig = ad.signal
                                        if (!m) return null
                                        return (
                                            <tr key={ad.ad_id} style={{
                                                borderBottom: '1px solid var(--border-light)',
                                                borderLeft: `3px solid ${sig.signal === 'kill' ? '#ef4444' : sig.signal === 'scale' ? '#10b981' : sig.signal === 'warning' ? '#f59e0b' : 'transparent'}`,
                                            }}
                                                onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)'}
                                                onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                                                <td style={{ padding: '9px 10px' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                                        <div style={{ fontWeight: 500, color: 'var(--text-primary)', fontSize: 12 }}>{ad.ad_name}</div>
                                                        <span style={{
                                                            fontSize: 9, fontWeight: 600, padding: '2px 6px', borderRadius: 4,
                                                            background: `${ad.producto?.color || '#8b5cf6'}1f`,
                                                            color: ad.producto?.color || '#8b5cf6',
                                                            whiteSpace: 'nowrap',
                                                        }}>{ad.producto?.nombre || ad.producto?.slug || '?'}</span>
                                                    </div>
                                                    <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>
                                                        {m.daysRunning}d · {m.totalSpend.toFixed(0)}€ total · {m.totalPurchases} ventas
                                                    </div>
                                                </td>
                                                <td style={{ padding: '9px 10px' }}>
                                                    <span style={{ fontSize: 10, fontWeight: 600, padding: '3px 7px', borderRadius: 5, background: sig.bg, color: sig.color, whiteSpace: 'nowrap' }}>{sig.label}</span>
                                                </td>
                                                <td style={{ padding: '9px 10px' }}><CpaBadge cpa={m.weightedCpa} cpaGood={ad.config.cpa_good} cpaBad={ad.config.cpa_bad} /></td>
                                                <td style={{ padding: '9px 10px', fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: m.totalPurchases === 0 ? 'var(--text-muted)' : m.weightedRoas >= 3.5 ? 'var(--color-success)' : m.weightedRoas >= 2 ? 'var(--text-primary)' : 'var(--color-danger)' }}>{m.totalPurchases === 0 ? '—' : `${m.weightedRoas.toFixed(1)}x`}</td>
                                                <td style={{ padding: '9px 10px', fontVariantNumeric: 'tabular-nums', color: 'var(--text-secondary)' }}>{m.avgDailySpend.toFixed(1)}€</td>
                                                <td style={{ padding: '9px 10px' }}>
                                                    <Sparkline data={m.dailyCpas} color={sig.signal === 'kill' ? '#ef4444' : sig.signal === 'scale' || sig.signal === 'good' ? '#10b981' : sig.signal === 'warning' ? '#f59e0b' : '#71717a'} cpaGood={ad.config.cpa_good} cpaBad={ad.config.cpa_bad} />
                                                </td>
                                                <td style={{ padding: '9px 10px' }}>
                                                    <div style={{ fontSize: 11, color: sig.color, fontWeight: 500, lineHeight: 1.4 }}>{sig.desc}</div>
                                                </td>
                                                <td style={{ padding: '9px 10px', textAlign: 'center' }}>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); pauseAd(ad) }}
                                                        disabled={pausingId === ad.ad_id}
                                                        title="Marcar como apagado"
                                                        style={{
                                                            width: 30, height: 30, borderRadius: 6, border: '1px solid var(--border-color)',
                                                            background: 'transparent', cursor: pausingId === ad.ad_id ? 'wait' : 'pointer',
                                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                            color: 'var(--text-muted)', transition: 'all 0.2s',
                                                            opacity: pausingId === ad.ad_id ? 0.5 : 1,
                                                        }}
                                                        onMouseEnter={e => { e.currentTarget.style.background = 'rgba(239,68,68,0.1)'; e.currentTarget.style.borderColor = '#ef4444'; e.currentTarget.style.color = '#ef4444' }}
                                                        onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.borderColor = 'var(--border-color)'; e.currentTarget.style.color = 'var(--text-muted)' }}
                                                    >
                                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                            <path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/>
                                                        </svg>
                                                    </button>
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                    ) : (
                        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
                            <div style={{ fontSize: 32, marginBottom: 8 }}>📊</div>
                            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>Sin datos de ads</div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Ejecuta el flow n8n "META Ads → meta_ads_daily" para sincronizar datos de Meta.</div>
                        </div>
                    )}
                </div>
            )}

            {/* ============ PAUSED VIEW ============ */}
            {view === 'paused' && (
                <div>
                    {/* Summary banner */}
                    <div className="card" style={{ marginBottom: 16, padding: '16px 18px', display: 'flex', alignItems: 'center', gap: 12 }}>
                        <span style={{ fontSize: 24 }}>⏸️</span>
                        <div>
                            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                                {pausedAds.length} ad{pausedAds.length !== 1 ? 's' : ''} apagado{pausedAds.length !== 1 ? 's' : ''}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                                Ads que has marcado como apagados en Meta. Se excluyen de los activos y de las métricas.
                            </div>
                        </div>
                    </div>

                    {/* Product filter for paused too */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                        <div style={{ display: 'flex', gap: 6 }}>
                            {['all', ...productos.map(p => p.id)].map(val => (
                                <button key={val} onClick={() => setFilterProduct(val)} className="badge" style={{
                                    cursor: 'pointer', padding: '4px 10px',
                                    background: filterProduct === val ? 'rgba(59,130,246,0.12)' : 'var(--bg-hover)',
                                    color: filterProduct === val ? 'var(--color-info)' : 'var(--text-muted)',
                                    border: `1px solid ${filterProduct === val ? 'var(--color-info)' : 'var(--border-color)'}`,
                                }}>
                                    {val === 'all' ? '📊 Todos' : <><span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: productos.find(p => p.id === val)?.color || '#8b5cf6', marginRight: 4 }}></span>{productos.find(p => p.id === val)?.nombre}</>}
                                </button>
                            ))}
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{filteredPausedAds.length} apagados</div>
                    </div>

                    {filteredPausedAds.length > 0 ? (
                        <div className="card" style={{ overflow: 'hidden', padding: 0 }}>
                            <div style={{ overflowX: 'auto' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                                    <thead>
                                        <tr>
                                            {['Creativo', 'Último estado', 'CPA', 'ROAS', '€/día', 'Motivo', ''].map((label, i) => (
                                                <th key={i} style={{
                                                    textAlign: 'left', padding: '9px 10px', fontSize: 9, fontWeight: 600,
                                                    color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em',
                                                    borderBottom: '1px solid var(--border-color)',
                                                    background: 'var(--bg-table-header)', whiteSpace: 'nowrap',
                                                }}>{label}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredPausedAds.map((ad, idx) => {
                                            const m = ad.metrics; const sig = ad.signal
                                            const pausedInfo = pausedAds.find(p => p.ad_id === ad.ad_id)
                                            const pausedDate = pausedInfo ? new Date(pausedInfo.paused_at) : null
                                            const daysAgo = pausedDate ? Math.floor((Date.now() - pausedDate.getTime()) / 86400000) : null
                                            return (
                                                <tr key={ad.ad_id} style={{
                                                    borderBottom: '1px solid var(--border-light)',
                                                    opacity: 0.7,
                                                }}
                                                    onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)'; e.currentTarget.style.opacity = '1' }}
                                                    onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.opacity = '0.7' }}>
                                                    <td style={{ padding: '9px 10px' }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                                            <div style={{ fontWeight: 500, color: 'var(--text-primary)', fontSize: 12 }}>{ad.ad_name}</div>
                                                            <span style={{
                                                                fontSize: 9, fontWeight: 600, padding: '2px 6px', borderRadius: 4,
                                                                background: `${ad.producto?.color || '#8b5cf6'}1f`,
                                                                color: ad.producto?.color || '#8b5cf6',
                                                                whiteSpace: 'nowrap',
                                                            }}>{ad.producto?.nombre || ad.producto?.slug || '?'}</span>
                                                        </div>
                                                        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>
                                                            {m ? `${m.totalSpend.toFixed(0)}€ total · ${m.totalPurchases} ventas` : '—'}
                                                            {pausedDate && <span> · Apagado {pausedDate.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</span>}
                                                        </div>
                                                    </td>
                                                    <td style={{ padding: '9px 10px' }}>
                                                        <span style={{ fontSize: 10, fontWeight: 600, padding: '3px 7px', borderRadius: 5, background: 'rgba(113,113,122,0.1)', color: '#71717a', whiteSpace: 'nowrap' }}>⏸️ Apagado</span>
                                                    </td>
                                                    <td style={{ padding: '9px 10px' }}>{m ? <CpaBadge cpa={m.weightedCpa} cpaGood={ad.config.cpa_good} cpaBad={ad.config.cpa_bad} /> : '—'}</td>
                                                    <td style={{ padding: '9px 10px', fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: m && m.weightedRoas >= 3.5 ? 'var(--color-success)' : m && m.weightedRoas >= 2 ? 'var(--text-primary)' : 'var(--color-danger)' }}>{m ? `${m.weightedRoas.toFixed(1)}x` : '—'}</td>
                                                    <td style={{ padding: '9px 10px', fontVariantNumeric: 'tabular-nums', color: 'var(--text-secondary)' }}>{m ? `${m.avgDailySpend.toFixed(1)}€` : '—'}</td>
                                                    <td style={{ padding: '9px 10px' }}>
                                                        <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400, lineHeight: 1.4, maxWidth: 200 }}>{pausedInfo?.motivo || '—'}</div>
                                                    </td>
                                                    <td style={{ padding: '9px 10px', textAlign: 'center' }}>
                                                        <button
                                                            onClick={() => resumeAd(ad.ad_id)}
                                                            disabled={pausingId === ad.ad_id}
                                                            title="Reactivar ad"
                                                            style={{
                                                                fontSize: 10, fontWeight: 600, padding: '5px 12px', borderRadius: 6,
                                                                border: '1px solid rgba(16,185,129,0.3)', cursor: pausingId === ad.ad_id ? 'wait' : 'pointer',
                                                                background: 'rgba(16,185,129,0.08)', color: '#10b981',
                                                                transition: 'all 0.2s', opacity: pausingId === ad.ad_id ? 0.5 : 1,
                                                                whiteSpace: 'nowrap',
                                                            }}
                                                            onMouseEnter={e => { e.currentTarget.style.background = 'rgba(16,185,129,0.18)' }}
                                                            onMouseLeave={e => { e.currentTarget.style.background = 'rgba(16,185,129,0.08)' }}
                                                        >
                                                            ↩ Reactivar
                                                        </button>
                                                    </td>
                                                </tr>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    ) : (
                        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
                            <div style={{ fontSize: 32, marginBottom: 8 }}>✅</div>
                            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>No hay ads apagados</div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Todos los ads están activos. Usa el botón ⏻ en la tabla para apagar un ad.</div>
                        </div>
                    )}
                </div>
            )}

            {/* ============ PROTOCOL VIEW ============ */}
            {view === 'protocol' && (
                <div>
                    <div className="card" style={{ marginBottom: 16, padding: '16px 18px', borderLeftWidth: 3, borderLeftColor: 'var(--color-info)' }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>Tu semana de ads en piloto automático</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Capacidad: 4 creativos nuevos/semana · Revisión: Domingo · Preparación: Viernes</div>
                    </div>
                    {PROTOCOL_BLOCKS.map((block, i) => (
                        <div key={i} className="card" style={{ marginBottom: 12, padding: '16px 18px', borderLeftWidth: 3, borderLeftColor: block.color }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                                <span style={{ fontSize: 18 }}>{block.emoji}</span>
                                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{block.day} — {block.title}</div>
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                {block.tasks.map((task, j) => (
                                    <div key={j} style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5, paddingLeft: 12, borderLeft: `2px solid ${block.color}33` }}>
                                        {task}
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                    {/* Vacation Mode */}
                    <div className="card" style={{ marginTop: 8, background: 'rgba(16,185,129,0.05)', borderColor: 'rgba(16,185,129,0.2)', padding: '16px 18px' }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--color-success)', marginBottom: 8 }}>🏖️ Modo Vacaciones</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.7 }}>
                            <div style={{ marginBottom: 6 }}>Si te vas de vacaciones y no quieres tocar nada:</div>
                            <div style={{ paddingLeft: 12, borderLeft: '2px solid rgba(16,185,129,0.2)' }}>
                                <div>1. Antes de irte: apaga todos los ads 🔴 y ⚠️</div>
                                <div>2. Deja SOLO los ✅ Top y 🔥 Escalar corriendo</div>
                                <div>3. Baja presupuesto diario un 30% como seguro</div>
                                <div>4. Las alertas de emergencia seguirán activas</div>
                                <div>5. Si recibes un 🚨 → entra y apaga ese ad (2 min)</div>
                                <div>6. Al volver: revisión completa + subir creativos nuevos</div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ============ RULES VIEW ============ */}
            {view === 'rules' && (
                <div>
                    <div className="card" style={{ padding: '16px 18px' }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 12 }}>⚙️ Reglas del algoritmo</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 16, lineHeight: 1.5 }}>
                            Reglas exactas del sistema de clasificación. Umbrales configurables en Supabase (products_config).
                        </div>
                        {[
                            { title: 'Clasificaci\u00f3n por CPA', icon: '\ud83c\udfaf', items: [
                                { label: 'Top', desc: 'CPA \u2264 5\u20ac', detail: 'Rendimiento excelente. No tocar. Candidato a escalar.', color: '#10b981' },
                                { label: 'OK', desc: 'CPA 5\u20ac\u20137\u20ac', detail: 'Funciona. Mantener y vigilar tendencia.', color: '#a3a3a3' },
                                { label: 'Vigilar', desc: 'CPA > 7\u20ac', detail: 'Zona peligro. Si sigue subiendo, apagar.', color: '#f59e0b' },
                                { label: 'Apagar', desc: 'CPA > 9\u20ac', detail: 'No es rentable. Apagar ya.', color: '#ef4444' },
                            ]},
                            { title: 'Se\u00f1ales de acci\u00f3n', icon: '\ud83d\udea6', items: [
                                { label: 'Escalar', desc: 'CPA \u2264 5\u20ac + bajando', detail: 'Subir presupuesto un 20%.', color: '#10b981' },
                                { label: 'Top', desc: 'CPA \u2264 5\u20ac estable', detail: 'D\u00e9jalo correr. No cambies nada.', color: '#22c55e' },
                                { label: 'OK', desc: 'CPA 5\u20137\u20ac estable', detail: 'Mantener. Vigilar si sube.', color: '#a3a3a3' },
                                { label: 'Vigilar', desc: 'CPA > 7\u20ac', detail: 'Si pasa de 9\u20ac, apagar.', color: '#f59e0b' },
                                { label: 'Apagar', desc: 'CPA > 9\u20ac \u00f3 +15\u20ac sin ventas', detail: 'Apagar y reemplazar con creativo nuevo.', color: '#ef4444' },
                                { label: 'Aprendiendo', desc: 'Gasto < 15\u20ac', detail: 'Meta optimizando. No tocar hasta 15\u20ac.', color: '#60a5fa' },
                            ]},
                            { title: 'Alertas de emergencia', icon: '🚨', items: [
                                { label: 'CPA spike', desc: 'CPA sube +50% en 24h', detail: 'Apagar inmediatamente.', color: '#ef4444' },
                                { label: 'Sin ventas', desc: '20€+ gastados hoy, 0 ventas', detail: 'Pausar y revisar.', color: '#ef4444' },
                            ]},
                            { title: 'Ratio de creativos', icon: '📐', items: [
                                { label: 'Regla base', desc: '1 creativo / 10€ día', detail: '60€/día → 6 creativos. 40€/día → 4 creativos.', color: 'var(--color-info)' },
                                { label: 'Al apagar', desc: 'Reemplazar 1:1', detail: 'Cada ad apagado → uno nuevo listo.', color: 'var(--color-info)' },
                            ]},
                        ].map((section, i) => (
                            <div key={i} style={{ marginBottom: 20 }}>
                                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <span>{section.icon}</span> {section.title}
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                    {section.items.map((item, j) => (
                                        <div key={j} style={{ display: 'flex', gap: 12, padding: '8px 12px', background: 'var(--bg-hover)', borderRadius: 6, borderLeft: `3px solid ${item.color}` }}>
                                            <div style={{ minWidth: 100 }}>
                                                <div style={{ fontSize: 11, fontWeight: 600, color: item.color }}>{item.label}</div>
                                                <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>{item.desc}</div>
                                            </div>
                                            <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{item.detail}</div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
}
