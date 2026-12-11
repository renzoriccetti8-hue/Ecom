'use client'

// Página de Gastos v3 — Vista mensual unificada con tracking de pagos
import { useState, useEffect, useCallback, useMemo, useRef, Fragment } from 'react'
import { createClient } from '@/lib/supabase'
import SlidePanel from '@/components/SlidePanel'
import { useToast } from '@/components/Toast'
import { getUsdEurHoy, getUsdEurMedia7d } from '@/lib/fx'
import {
    Chart as ChartJS, CategoryScale, LinearScale, BarElement, LineElement,
    PointElement, Title, Tooltip, Legend, Filler, ArcElement, DoughnutController
} from 'chart.js'
import { Bar, Doughnut } from 'react-chartjs-2'

ChartJS.register(CategoryScale, LinearScale, BarElement, LineElement, PointElement, Title, Tooltip, Legend, Filler, ArcElement, DoughnutController)

// Read chart colors from CSS variables (adapts to dark/light mode)
const getChartColors = () => {
    if (typeof window === 'undefined') return { palette: [], distFixed: '#5C84DF', distVariable: '#FBBF24', textColor: '#111827' }
    const s = getComputedStyle(document.documentElement)
    const g = (v) => s.getPropertyValue(v).trim()
    return {
        palette: [g('--chart-1'), g('--chart-2'), g('--chart-3'), g('--chart-4'), g('--chart-5'), g('--chart-6'), g('--chart-7'), g('--chart-8')],
        distFixed: g('--chart-dist-fixed'),
        distVariable: g('--chart-dist-variable'),
        textColor: g('--text-primary'),
        mutedColor: g('--text-muted'),
    }
}

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

const fmtEur = (v) => {
    if (v == null || isNaN(v)) return '—'
    return Number(v).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100

// Categoría única (texto libre). Usa el campo libre `grupo`; si está vacío, traduce
// la antigua categoría fija a una etiqueta bonita. Así no se pierde nada y, al editar
// y guardar, el valor se consolida en `grupo`.
const PRETTY_CAT = {
    suscripcion: 'Suscripción', app: 'App', hosting: 'Hosting', dominio: 'Dominios',
    herramienta: 'Herramienta', material: 'Material', freelancer: 'Freelancers',
    foto: 'Foto / Vídeo', ads_extra: 'Ads extra', otro: 'Otro',
}
const catUnica = (g) => (g.grupo && g.grupo.trim()) || PRETTY_CAT[g.categoria] || g.categoria || ''

// Celda de importe en la tabla: muestra el EUR y, si fue un gasto en dólares,
// el importe original en $ debajo (en pequeño)
function ImporteConMoneda({ f }) {
    return (
        <>
            {fmtEur(f.importe)}
            {f.moneda === 'USD' && f.importe_original != null && (
                <span className="block text-[9px] font-normal" style={{ color: 'var(--text-muted)' }}>
                    ${Number(f.importe_original).toFixed(2)}
                </span>
            )}
        </>
    )
}

// Bloque de conversión USD->EUR dentro del formulario (toggle Hoy/Media + cambio editable)
function ConversionUsd({ usd, fxHoy, fxMedia, fxError, rateMode, setRateMode, rateManual, setRateManual, tipoActivo }) {
    const eur = (Number(usd) || 0) * (tipoActivo || 0)
    const pill = (active) => ({
        backgroundColor: active ? 'var(--color-primary-500)' : 'var(--bg-card)',
        color: active ? 'white' : 'var(--text-secondary)',
        border: '1px solid var(--border-color)',
    })
    return (
        <div className="mt-2 p-2.5 rounded-lg" style={{ backgroundColor: 'var(--bg-hover)', border: '1px solid var(--border-color)' }}>
            {fxError && !fxHoy && (
                <p className="text-[10px] mb-1.5" style={{ color: 'var(--color-danger)' }}>
                    No se pudo cargar el cambio automático. Introdúcelo a mano abajo.
                </p>
            )}
            <div className="flex items-center gap-1.5 mb-2 flex-wrap">
                <span className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: 'var(--text-muted)' }}>Cambio:</span>
                <button type="button" onClick={() => { setRateMode('hoy'); setRateManual('') }}
                    className="px-2 py-0.5 rounded text-[10px] font-semibold transition-colors"
                    style={pill(rateMode === 'hoy' && !rateManual)}>
                    Hoy{fxHoy ? ` · ${fxHoy.rate.toFixed(4)}` : ''}
                </button>
                <button type="button" onClick={() => { setRateMode('media'); setRateManual('') }}
                    className="px-2 py-0.5 rounded text-[10px] font-semibold transition-colors"
                    style={pill(rateMode === 'media' && !rateManual)}>
                    Media 7d{fxMedia ? ` · ${fxMedia.rate.toFixed(4)}` : ''}
                </button>
            </div>
            <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>1 $ =</span>
                    <input type="number" step="0.0001" min="0"
                        value={rateManual !== '' ? rateManual : (tipoActivo != null ? tipoActivo.toFixed(4) : '')}
                        onChange={e => setRateManual(e.target.value)}
                        className="form-input"
                        style={{ width: '5.5rem', padding: '2px 6px', fontSize: '11px' }} />
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>€</span>
                </div>
                <div className="text-right">
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Se guarda como </span>
                    <span className="text-sm font-bold" style={{ color: 'var(--color-primary-500)' }}>{fmtEur(eur)}</span>
                </div>
            </div>
        </div>
    )
}

export default function GastosPage() {
    const supabaseRef = useRef(createClient())
    const supabase = supabaseRef.current
    const toast = useToast()

    // === Estado principal ===
    const [gastosFijos, setGastosFijos] = useState([])
    const [gastosVariables, setGastosVariables] = useState([])
    const [productos, setProductos] = useState([])
    const [loading, setLoading] = useState(true)

    // Navegación mensual
    const now = new Date()
    const [selectedMonth, setSelectedMonth] = useState({ year: now.getFullYear(), month: now.getMonth() })
    const mesKey = `${selectedMonth.year}-${String(selectedMonth.month + 1).padStart(2, '0')}`

    // Panel lateral
    const [panelOpen, setPanelOpen] = useState(false)
    const [panelType, setPanelType] = useState('fijo')
    const [editing, setEditing] = useState(null)
    const [saving, setSaving] = useState(false)

    // Form gastos fijos
    const [formFijo, setFormFijo] = useState({
        nombre: '', importe_mensual: '', categoria: 'otro', grupo: '', notas: '',
        fecha_inicio: '', fecha_fin: '', moneda: 'EUR',
    })

    // Form gastos variables
    const [formVariable, setFormVariable] = useState({
        nombre: '', importe: '', fecha: '', categoria: 'otro', grupo: '', producto_id: '', notas: '', moneda: 'EUR',
    })

    // === Tipo de cambio USD/EUR ===
    const [fxHoy, setFxHoy] = useState(null)        // { rate, date }
    const [fxMedia, setFxMedia] = useState(null)    // { rate, dias, desde, hasta }
    const [fxError, setFxError] = useState(false)
    const [rateMode, setRateMode] = useState('hoy') // 'hoy' | 'media'
    const [rateManual, setRateManual] = useState('') // override manual del tipo (vacío = automático)

    // Tipo de cambio USD->EUR activo según el modo elegido (o el manual si lo hay)
    const tipoActivo = (() => {
        const m = parseFloat(rateManual)
        if (!isNaN(m) && m > 0) return m
        if (rateMode === 'media' && fxMedia) return fxMedia.rate
        return fxHoy?.rate ?? null
    })()

    // Gestionar servicios colapsable
    const [showGestion, setShowGestion] = useState(false)
    // Análisis del mes (gráficas + comparativa) plegado por defecto para una vista limpia
    const [showAnalisis, setShowAnalisis] = useState(false)

    // Chart range
    const [chartRange, setChartRange] = useState(6)

    // Sort state for expenses table
    const [sortCol, setSortCol] = useState(null) // 'importe' | 'tipo' | 'categoria'
    const [sortDir, setSortDir] = useState('asc')

    // Group state for expenses table
    const [groupBy, setGroupBy] = useState('ninguno') // ninguno | grupo | categoria
    const [collapsedGroups, setCollapsedGroups] = useState(new Set())
    const toggleGroupCollapse = (key) => {
        setCollapsedGroups(prev => {
            const next = new Set(prev)
            if (next.has(key)) next.delete(key)
            else next.add(key)
            return next
        })
    }
    // Columnas numéricas: el primer clic ordena de MAYOR a MENOR (lo natural con importes)
    const COLS_NUMERICAS = ['importe']
    const toggleSort = (col) => {
        if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
        else { setSortCol(col); setSortDir(COLS_NUMERICAS.includes(col) ? 'desc' : 'asc') }
    }

    // === Navegación ===
    const prevMonth = () => setSelectedMonth(p => {
        const m = p.month - 1
        return m < 0 ? { year: p.year - 1, month: 11 } : { ...p, month: m }
    })
    const nextMonth = () => setSelectedMonth(p => {
        const m = p.month + 1
        return m > 11 ? { year: p.year + 1, month: 0 } : { ...p, month: m }
    })

    // === Cargar datos ===
    const loadGastosFijos = useCallback(async () => {
        const { data, error } = await supabase
            .from('gastos_fijos')
            .select('*')
            .order('nombre')
        if (error) toast.error('Error: ' + error.message)
        else setGastosFijos(data || [])
    }, []) // eslint-disable-line

    const loadGastosVariables = useCallback(async () => {
        const { data, error } = await supabase
            .from('gastos_variables')
            .select('*, productos(nombre)')
            .order('fecha', { ascending: false })
        if (error) toast.error('Error: ' + error.message)
        else setGastosVariables(data || [])
    }, []) // eslint-disable-line

    const loadProductos = useCallback(async () => {
        const { data } = await supabase.from('productos').select('id, nombre').eq('activo', true).order('nombre')
        setProductos(data || [])
    }, []) // eslint-disable-line

    useEffect(() => {
        Promise.all([loadGastosFijos(), loadGastosVariables(), loadProductos()])
            .then(() => setLoading(false))
    }, [loadGastosFijos, loadGastosVariables, loadProductos])

    // Cargar tipos de cambio USD->EUR (actual y media 7 días)
    useEffect(() => {
        getUsdEurHoy().then(setFxHoy).catch(() => setFxError(true))
        getUsdEurMedia7d().then(setFxMedia).catch(() => { })
    }, [])

    // === Gastos fijos del mes seleccionado ===
    const fijosMes = useMemo(() => {
        const mesStart = `${mesKey}-01`
        const mesEnd = `${mesKey}-31`
        return gastosFijos.filter(g => {
            const gStart = g.fecha_inicio || '2000-01-01'
            const gEnd = g.fecha_fin || '2099-12-31'
            return gStart <= mesEnd && gEnd >= mesStart
        })
    }, [gastosFijos, mesKey])

    // === Gastos variables del mes ===
    const variablesMes = useMemo(() => {
        return gastosVariables.filter(g => g.fecha && g.fecha.startsWith(mesKey))
    }, [gastosVariables, mesKey])

    // === Filas unificadas ===
    // Fijos: auto-pagado si el mes cae dentro de su periodo activo
    // (las suscripciones se cobran automáticamente)
    const filasUnificadas = useMemo(() => {
        const filas = []
        const today = new Date()
        const mesEnd = new Date(selectedMonth.year, selectedMonth.month + 1, 0) // último día del mes
        const mesPasadoOActual = mesEnd <= today || (selectedMonth.year === today.getFullYear() && selectedMonth.month === today.getMonth())

        fijosMes.forEach(g => {
            filas.push({
                id: g.id,
                tipo: 'fijo',
                nombre: g.nombre,
                importe: Number(g.importe_mensual) || 0,
                categoria: catUnica(g),
                grupo: g.grupo || null,
                pagado: mesPasadoOActual, // auto: si es mes actual o pasado, está pagado
                notas: g.notas,
                activo: g.activo,
                fecha_inicio: g.fecha_inicio || null,
                moneda: g.moneda || 'EUR',
                importe_original: g.importe_original,
                raw: g,
            })
        })
        variablesMes.forEach(g => {
            filas.push({
                id: g.id,
                tipo: 'variable',
                nombre: g.nombre,
                importe: Number(g.importe) || 0,
                categoria: catUnica(g),
                grupo: g.grupo || null,
                pagado: g.pagado || false,
                notas: g.notas,
                fecha: g.fecha,
                producto: g.productos?.nombre,
                moneda: g.moneda || 'EUR',
                importe_original: g.importe_original,
                raw: g,
            })
        })
        return filas
    }, [fijosMes, variablesMes, selectedMonth]) // eslint-disable-line

    // === KPIs ===
    const totalMes = filasUnificadas.reduce((s, f) => s + f.importe, 0)
    const totalFijosMes = fijosMes.reduce((s, g) => s + (Number(g.importe_mensual) || 0), 0)
    const totalVariablesMes = variablesMes.reduce((s, g) => s + (Number(g.importe) || 0), 0)

    // === Categorías existentes (para autocompletar en los forms) ===
    const gruposExistentes = useMemo(() => {
        const s = new Set()
        gastosFijos.forEach(g => { const c = catUnica(g); if (c) s.add(c) })
        gastosVariables.forEach(g => { const c = catUnica(g); if (c) s.add(c) })
        return Array.from(s).sort()
    }, [gastosFijos, gastosVariables])

    // === Filas agrupadas por categoría ===
    const filasAgrupadas = useMemo(() => {
        if (groupBy === 'ninguno') return null
        const map = {}
        filasUnificadas.forEach(f => {
            const key = f.categoria || '(sin categoría)'
            if (!map[key]) map[key] = { nombre: key, items: [], total: 0 }
            map[key].items.push(f)
            map[key].total += f.importe
        })
        return Object.values(map).sort((a, b) => b.total - a.total)
    }, [filasUnificadas, groupBy])

    // === Totales por categoría (para donut) ===
    const totalesPorGrupo = useMemo(() => {
        const map = {}
        filasUnificadas.forEach(f => {
            const key = f.categoria || '(sin categoría)'
            map[key] = (map[key] || 0) + f.importe
        })
        return Object.entries(map)
            .map(([nombre, total]) => ({ nombre, total }))
            .sort((a, b) => b.total - a.total)
    }, [filasUnificadas])

    // === Previous month data (for comparatives) ===
    const prevMonthKey = useMemo(() => {
        const pm = selectedMonth.month - 1
        const py = pm < 0 ? selectedMonth.year - 1 : selectedMonth.year
        const pmn = pm < 0 ? 11 : pm
        return `${py}-${String(pmn + 1).padStart(2, '0')}`
    }, [selectedMonth])

    const fijosMesAnterior = useMemo(() => {
        const ms = `${prevMonthKey}-01`
        const me = `${prevMonthKey}-31`
        return gastosFijos.filter(g => {
            const gStart = g.fecha_inicio || '2000-01-01'
            const gEnd = g.fecha_fin || '2099-12-31'
            return gStart <= me && gEnd >= ms
        })
    }, [gastosFijos, prevMonthKey])

    const variablesMesAnterior = useMemo(() => {
        return gastosVariables.filter(g => g.fecha && g.fecha.startsWith(prevMonthKey))
    }, [gastosVariables, prevMonthKey])

    const totalFijosAnterior = fijosMesAnterior.reduce((s, g) => s + (Number(g.importe_mensual) || 0), 0)
    const totalVariablesAnterior = variablesMesAnterior.reduce((s, g) => s + (Number(g.importe) || 0), 0)
    const totalMesAnterior = totalFijosAnterior + totalVariablesAnterior

    // Comparación con el mes anterior (para las tarjetas KPI y el análisis)
    const pctChange = (curr, prev) => prev === 0 ? (curr > 0 ? 100 : 0) : ((curr - prev) / prev * 100)
    const prevMonthName = MESES[selectedMonth.month === 0 ? 11 : selectedMonth.month - 1]
    // Mini-indicador de tendencia bajo el número de una tarjeta KPI
    const kpiDelta = (curr, prev) => {
        const pct = pctChange(curr, prev)
        const isZero = Math.abs(curr - prev) < 0.005
        const isUp = curr > prev
        const color = isZero ? 'var(--text-muted)' : isUp ? 'var(--color-danger)' : 'var(--color-success)'
        return (
            <p className="text-[10px] mt-1 font-semibold" style={{ color }}>
                {isZero ? '=' : isUp ? '↑' : '↓'} {Math.abs(pct).toFixed(1)}% <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>vs {prevMonthName.toLowerCase()}</span>
            </p>
        )
    }

    // Altas y bajas (services that changed)
    const altasServicios = useMemo(() => {
        const prevIds = new Set(fijosMesAnterior.map(g => g.id))
        return fijosMes.filter(g => !prevIds.has(g.id))
    }, [fijosMes, fijosMesAnterior])

    const bajasServicios = useMemo(() => {
        const currIds = new Set(fijosMes.map(g => g.id))
        return fijosMesAnterior.filter(g => !currIds.has(g.id))
    }, [fijosMes, fijosMesAnterior])

    // Acumulado año
    const acumuladoAnual = useMemo(() => {
        let total = 0
        for (let m = 0; m < 12; m++) {
            const mk = `${selectedMonth.year}-${String(m + 1).padStart(2, '0')}`
            const ms = `${mk}-01`
            const me = `${mk}-31`
            // Fijos activos en ese mes
            gastosFijos.forEach(g => {
                const gStart = g.fecha_inicio || '2000-01-01'
                const gEnd = g.fecha_fin || '2099-12-31'
                if (gStart <= me && gEnd >= ms) {
                    total += Number(g.importe_mensual) || 0
                }
            })
            // Variables de ese mes
            gastosVariables
                .filter(g => g.fecha && g.fecha.startsWith(mk))
                .forEach(g => { total += Number(g.importe) || 0 })
        }
        return total
    }, [gastosFijos, gastosVariables, selectedMonth.year])


    // === Chart data ===
    const chartData = useMemo(() => {
        const meses = []
        for (let i = chartRange - 1; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
            meses.push({
                key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
                label: d.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' }),
            })
        }

        const fijosPorMes = meses.map(m => {
            return gastosFijos.reduce((total, g) => {
                const mesStart = `${m.key}-01`
                const mesEnd = `${m.key}-31`
                const gStart = g.fecha_inicio || '2000-01-01'
                const gEnd = g.fecha_fin || '2099-12-31'
                if (gStart <= mesEnd && gEnd >= mesStart) {
                    return total + (Number(g.importe_mensual) || 0)
                }
                return total
            }, 0)
        })

        const variablesPorMes = meses.map(m => {
            return gastosVariables
                .filter(g => g.fecha && g.fecha.startsWith(m.key))
                .reduce((s, g) => s + (Number(g.importe) || 0), 0)
        })

        return {
            labels: meses.map(m => m.label),
            datasets: [
                {
                    label: 'Gastos Fijos',
                    data: fijosPorMes,
                    backgroundColor: 'rgba(99, 102, 241, 0.7)',
                    borderColor: 'rgb(99, 102, 241)',
                    borderWidth: 1, borderRadius: 4, stack: 'stack0',
                },
                {
                    label: 'Gastos Variables',
                    data: variablesPorMes,
                    backgroundColor: 'rgba(245, 158, 11, 0.7)',
                    borderColor: 'rgb(245, 158, 11)',
                    borderWidth: 1, borderRadius: 4, stack: 'stack0',
                },
            ],
        }
    }, [gastosFijos, gastosVariables, chartRange]) // eslint-disable-line

    const chartOptions = {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { intersect: false, mode: 'index' },
        plugins: {
            legend: {
                position: 'top',
                labels: { color: 'rgba(255,255,255,0.7)', font: { size: 11 }, usePointStyle: true, pointStyleWidth: 10, padding: 16 },
            },
            tooltip: {
                backgroundColor: 'rgba(17,24,39,0.95)',
                titleColor: '#fff', bodyColor: 'rgba(255,255,255,0.8)',
                borderColor: 'rgba(255,255,255,0.1)', borderWidth: 1,
                cornerRadius: 8, padding: 12,
                callbacks: {
                    label: (ctx) => `${ctx.dataset.label}: ${fmtEur(ctx.raw)}`,
                    footer: (items) => `Total: ${fmtEur(items.reduce((s, i) => s + i.raw, 0))}`,
                },
            },
        },
        scales: {
            x: { grid: { display: false }, ticks: { color: 'rgba(255,255,255,0.5)', font: { size: 11 } } },
            y: {
                grid: { color: 'rgba(255,255,255,0.06)' },
                ticks: { color: 'rgba(255,255,255,0.5)', font: { size: 11 }, callback: (v) => v + ' €' },
            },
        },
    }

    // === Handlers CRUD ===
    // Guarda quitando las columnas de moneda si aún no existen en la BD (migración no aplicada)
    const persist = async (table, payload, id) => {
        const run = (pl) => id
            ? supabase.from(table).update(pl).eq('id', id)
            : supabase.from(table).insert(pl)
        let res = await run(payload)
        if (res.error && /moneda|importe_original|tipo_cambio|column/i.test(res.error.message || '')) {
            const sinMeta = { ...payload }
            delete sinMeta.moneda
            delete sinMeta.importe_original
            delete sinMeta.tipo_cambio
            res = await run(sinMeta)
        }
        return res
    }

    const handleNuevoFijo = () => {
        setEditing(null)
        setPanelType('fijo')
        setFormFijo({ nombre: '', importe_mensual: '', categoria: 'otro', grupo: '', notas: '', fecha_inicio: '', fecha_fin: '', moneda: 'EUR' })
        setRateManual(''); setRateMode('hoy')
        setPanelOpen(true)
    }

    const handleEditarFijo = (gasto) => {
        setEditing(gasto)
        setPanelType('fijo')
        const esUsd = gasto.moneda === 'USD' && gasto.importe_original != null
        setFormFijo({
            nombre: gasto.nombre || '',
            importe_mensual: (esUsd ? gasto.importe_original : gasto.importe_mensual)?.toString() || '',
            categoria: gasto.categoria || 'otro', grupo: catUnica(gasto), notas: gasto.notas || '',
            fecha_inicio: gasto.fecha_inicio || '', fecha_fin: gasto.fecha_fin || '',
            moneda: esUsd ? 'USD' : 'EUR',
        })
        setRateManual(esUsd && gasto.tipo_cambio ? String(gasto.tipo_cambio) : '')
        setRateMode('hoy')
        setPanelOpen(true)
    }

    const handleNuevoVariable = () => {
        setEditing(null)
        setPanelType('variable')
        setFormVariable({
            nombre: '', importe: '',
            fecha: new Date().toISOString().split('T')[0],
            categoria: 'otro', grupo: '', producto_id: '', notas: '', moneda: 'EUR',
        })
        setRateManual(''); setRateMode('hoy')
        setPanelOpen(true)
    }

    const handleEditarVariable = (gasto) => {
        setEditing(gasto)
        setPanelType('variable')
        const esUsd = gasto.moneda === 'USD' && gasto.importe_original != null
        setFormVariable({
            nombre: gasto.nombre || '',
            importe: (esUsd ? gasto.importe_original : gasto.importe)?.toString() || '',
            fecha: gasto.fecha || '', categoria: gasto.categoria || 'otro',
            grupo: catUnica(gasto),
            producto_id: gasto.producto_id || '', notas: gasto.notas || '',
            moneda: esUsd ? 'USD' : 'EUR',
        })
        setRateManual(esUsd && gasto.tipo_cambio ? String(gasto.tipo_cambio) : '')
        setRateMode('hoy')
        setPanelOpen(true)
    }

    const handleGuardarFijo = async (e) => {
        e.preventDefault()
        const esUsd = formFijo.moneda === 'USD'
        const rate = esUsd ? tipoActivo : null
        if (esUsd && (!rate || rate <= 0)) { toast.error('Falta el tipo de cambio USD→EUR'); return }
        setSaving(true)
        const importeInput = parseFloat(formFijo.importe_mensual) || 0
        const data = {
            nombre: formFijo.nombre,
            importe_mensual: esUsd ? round2(importeInput * rate) : importeInput,
            grupo: formFijo.grupo?.trim() || null,
            notas: formFijo.notas || null,
            fecha_inicio: formFijo.fecha_inicio || null, fecha_fin: formFijo.fecha_fin || null,
            moneda: esUsd ? 'USD' : 'EUR',
            importe_original: esUsd ? importeInput : null,
            tipo_cambio: esUsd ? rate : null,
        }
        const { error } = await persist('gastos_fijos', data, editing?.id)
        if (error) toast.error('Error: ' + error.message)
        else { toast.success(editing ? 'Gasto fijo actualizado' : 'Gasto fijo creado'); setPanelOpen(false); loadGastosFijos() }
        setSaving(false)
    }

    const handleGuardarVariable = async (e) => {
        e.preventDefault()
        const esUsd = formVariable.moneda === 'USD'
        const rate = esUsd ? tipoActivo : null
        if (esUsd && (!rate || rate <= 0)) { toast.error('Falta el tipo de cambio USD→EUR'); return }
        setSaving(true)
        const importeInput = parseFloat(formVariable.importe) || 0
        const data = {
            nombre: formVariable.nombre,
            importe: esUsd ? round2(importeInput * rate) : importeInput,
            fecha: formVariable.fecha,
            grupo: formVariable.grupo?.trim() || null,
            producto_id: formVariable.producto_id || null, notas: formVariable.notas || null,
            moneda: esUsd ? 'USD' : 'EUR',
            importe_original: esUsd ? importeInput : null,
            tipo_cambio: esUsd ? rate : null,
        }
        const { error } = await persist('gastos_variables', data, editing?.id)
        if (error) toast.error('Error: ' + error.message)
        else { toast.success(editing ? 'Gasto variable actualizado' : 'Gasto variable creado'); setPanelOpen(false); loadGastosVariables() }
        setSaving(false)
    }

    const handleEliminar = async (tabla, id) => {
        if (!confirm('¿Seguro que quieres eliminar este gasto?')) return
        const { error } = await supabase.from(tabla).delete().eq('id', id)
        if (error) toast.error('Error: ' + error.message)
        else {
            toast.success('Gasto eliminado')
            tabla === 'gastos_fijos' ? loadGastosFijos() : loadGastosVariables()
        }
    }

    // Convert gasto between fijo ↔ variable
    const handleConvertirTipo = async (fila) => {
        const label = fila.tipo === 'fijo' ? 'variable' : 'fijo'
        if (!confirm(`¿Convertir "${fila.nombre}" a gasto ${label}?`)) return
        if (fila.tipo === 'fijo') {
            // fijo → variable: insert into gastos_variables, delete from gastos_fijos
            const { error: insErr } = await supabase.from('gastos_variables').insert({
                nombre: fila.nombre, importe: fila.importe,
                fecha: `${mesKey}-01`, grupo: fila.categoria || null,
                notas: fila.notas || null,
            })
            if (insErr) { toast.error('Error: ' + insErr.message); return }
            const { error: delErr } = await supabase.from('gastos_fijos').delete().eq('id', fila.id)
            if (delErr) toast.error('Error borrando fijo: ' + delErr.message)
            else { toast.success(`"${fila.nombre}" convertido a variable`); loadGastosFijos(); loadGastosVariables() }
        } else {
            // variable → fijo: insert into gastos_fijos, delete from gastos_variables
            const { error: insErr } = await supabase.from('gastos_fijos').insert({
                nombre: fila.nombre, importe_mensual: fila.importe,
                grupo: fila.categoria || null, notas: fila.notas || null,
                fecha_inicio: fila.fecha || `${mesKey}-01`,
            })
            if (insErr) { toast.error('Error: ' + insErr.message); return }
            const { error: delErr } = await supabase.from('gastos_variables').delete().eq('id', fila.id)
            if (delErr) toast.error('Error borrando variable: ' + delErr.message)
            else { toast.success(`"${fila.nombre}" convertido a fijo`); loadGastosFijos(); loadGastosVariables() }
        }
    }

    // Handle row click to edit
    const handleEditarFila = (fila) => {
        if (fila.tipo === 'fijo') handleEditarFijo(fila.raw)
        else handleEditarVariable(fila.raw)
    }

    // Badge de categoría (texto libre)
    const catBadge = (cat) => {
        if (!cat) return <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>—</span>
        return <span className="badge badge-neutral">{cat}</span>
    }

    // === RENDER ===
    return (
        <div>
            {/* Header + Navegación mensual */}
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Gastos</h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
                        Control de pagos mensuales
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    <button onClick={prevMonth}
                        className="p-2 rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-secondary)' }}>
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                        </svg>
                    </button>
                    <span className="text-lg font-bold min-w-[160px] text-center" style={{ color: 'var(--text-primary)' }}>
                        {MESES[selectedMonth.month]} {selectedMonth.year}
                    </span>
                    <button onClick={nextMonth}
                        className="p-2 rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-secondary)' }}>
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                        </svg>
                    </button>
                </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
                <div className="card p-4">
                    <p className="text-[10px] font-medium uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>
                        📊 Total mes
                    </p>
                    <p className="text-xl font-bold" style={{ color: 'var(--color-primary-500)' }}>
                        {fmtEur(totalMes)}
                    </p>
                    {kpiDelta(totalMes, totalMesAnterior)}
                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {fijosMes.length} fijos + {variablesMes.length} variables
                    </p>
                </div>
                <div className="card p-4">
                    <p className="text-[10px] font-medium uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>
                        🔄 Recurrentes
                    </p>
                    <p className="text-xl font-bold" style={{ color: 'var(--color-primary-500)' }}>
                        {fmtEur(totalFijosMes)}
                    </p>
                    {kpiDelta(totalFijosMes, totalFijosAnterior)}
                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {fijosMes.length} servicios
                    </p>
                </div>
                <div className="card p-4">
                    <p className="text-[10px] font-medium uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>
                        ⚡ Variables
                    </p>
                    <p className="text-xl font-bold" style={{ color: 'var(--color-warning)' }}>
                        {fmtEur(totalVariablesMes)}
                    </p>
                    {kpiDelta(totalVariablesMes, totalVariablesAnterior)}
                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {variablesMes.length} gastos
                    </p>
                </div>
                <div className="card p-4">
                    <p className="text-[10px] font-medium uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>
                        📈 Acumulado {selectedMonth.year}
                    </p>
                    <p className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
                        {fmtEur(acumuladoAnual)}
                    </p>
                    <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>
                        Total año
                    </p>
                </div>
            </div>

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
            ) : (
                <>
                    {/* ========== TABLA DEL MES (ancho completo) ========== */}
                    <div className="mb-6">
                        <div className="card overflow-hidden">
                            <div className="flex items-center justify-between px-4 py-3 flex-wrap gap-2" style={{ borderBottom: '1px solid var(--border-color)' }}>
                                <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                                    Gastos del mes
                                </h2>
                                <div className="flex items-center gap-2">
                                    {/* Toggle agrupar */}
                                    <div className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                        <span className="uppercase tracking-wider font-semibold mr-1">Agrupar:</span>
                                        {[
                                            { k: 'ninguno', lbl: 'No' },
                                            { k: 'categoria', lbl: 'Por categoría' },
                                        ].map(opt => (
                                            <button key={opt.k} type="button"
                                                onClick={() => setGroupBy(opt.k)}
                                                className="px-2 py-0.5 rounded font-semibold transition-colors"
                                                style={{
                                                    backgroundColor: groupBy === opt.k ? 'var(--color-primary-500)' : 'var(--bg-hover)',
                                                    color: groupBy === opt.k ? 'white' : 'var(--text-secondary)',
                                                }}>
                                                {opt.lbl}
                                            </button>
                                        ))}
                                    </div>
                                    <button onClick={handleNuevoVariable} className="btn-primary text-xs">
                                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                                        </svg>
                                        Gasto variable
                                    </button>
                                </div>
                            </div>
                            <div className="overflow-auto">
                                <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                                    <thead className="sticky top-0" style={{ zIndex: 1 }}>
                                        <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                                            {[{ key: 'nombre', label: 'Servicio' }, { key: 'tipo', label: 'Tipo' }, { key: 'importe', label: 'Importe' }, { key: 'categoria', label: 'Cat.' }, { key: 'fecha_inicio', label: 'Desde' }].map(col => (
                                                <th key={col.key}
                                                    className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                                    style={{ color: sortCol === col.key ? 'var(--color-primary-500)' : 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)', cursor: 'pointer', userSelect: 'none' }}
                                                    onClick={() => toggleSort(col.key)}>
                                                    {col.label} {sortCol === col.key ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                                                </th>
                                            ))}
                                            <th className="px-3 py-2.5 text-right text-[10px] font-semibold uppercase tracking-wider"
                                                style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)', width: '1%' }}></th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filasUnificadas.length === 0 ? (
                                            <tr><td colSpan={5} className="text-center py-8 text-sm" style={{ color: 'var(--text-muted)' }}>
                                                No hay gastos para {MESES[selectedMonth.month]} {selectedMonth.year}
                                            </td></tr>
                                        ) : filasAgrupadas ? (
                                            <>
                                                {filasAgrupadas.map(g => {
                                                    const isCollapsed = collapsedGroups.has(g.nombre)
                                                    const pct = totalMes > 0 ? (g.total / totalMes * 100) : 0
                                                    return (
                                                        <Fragment key={`grp-${g.nombre}`}>
                                                            <tr
                                                                onClick={() => toggleGroupCollapse(g.nombre)}
                                                                style={{
                                                                    backgroundColor: 'var(--bg-hover)',
                                                                    borderTop: '1px solid var(--border-color)',
                                                                    borderBottom: '1px solid var(--border-color)',
                                                                    cursor: 'pointer',
                                                                }}>
                                                                <td className="px-3 py-2" colSpan={2}>
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                                            {isCollapsed ? '▶' : '▼'}
                                                                        </span>
                                                                        <span className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-primary)' }}>
                                                                            {g.nombre}
                                                                        </span>
                                                                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                                            · {g.items.length} item{g.items.length !== 1 ? 's' : ''} · {pct.toFixed(1)}%
                                                                        </span>
                                                                    </div>
                                                                </td>
                                                                <td className="px-3 py-2 text-xs font-bold" style={{ color: 'var(--color-primary-500)' }}>
                                                                    {fmtEur(g.total)}
                                                                </td>
                                                                <td colSpan={3}></td>
                                                            </tr>
                                                            {!isCollapsed && g.items.map(f => (
                                                                <tr key={`${f.tipo}-${f.id}`}
                                                                    className="group"
                                                                    style={{ borderBottom: '1px solid var(--border-light)', cursor: 'pointer' }}
                                                                    onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)'}
                                                                    onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                                                                    onClick={() => handleEditarFila(f)}>
                                                                    <td className="px-3 py-2 pl-8">
                                                                        <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{f.nombre}</span>
                                                                        {f.notas && <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{f.notas}</p>}
                                                                    </td>
                                                                    <td className="px-3 py-2">
                                                                        <span className={`badge ${f.tipo === 'fijo' ? 'badge-info' : 'badge-warning'}`} style={{ fontSize: '9px' }}>
                                                                            {f.tipo === 'fijo' ? '🔄 Fijo' : '⚡ Var'}
                                                                        </span>
                                                                    </td>
                                                                    <td className="px-3 py-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}><ImporteConMoneda f={f} /></td>
                                                                    <td className="px-3 py-2">{catBadge(f.categoria)}</td>
                                                                    <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                                        {f.fecha_inicio ? new Date(f.fecha_inicio + 'T00:00:00').toLocaleDateString('es-ES', { month: 'short', year: 'numeric' }) : '—'}
                                                                    </td>
                                                                    <td className="px-3 py-2 text-right whitespace-nowrap">
                                                                        <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-end gap-1">
                                                                            <button onClick={(e) => { e.stopPropagation(); handleConvertirTipo(f) }}
                                                                                className="text-[9px] px-1.5 py-0.5 rounded font-medium transition-colors"
                                                                                style={{ color: 'var(--color-primary-400)', backgroundColor: 'rgba(99,102,241,0.1)' }}
                                                                                title={`Convertir a ${f.tipo === 'fijo' ? 'variable' : 'fijo'}`}>
                                                                                → {f.tipo === 'fijo' ? 'Var' : 'Fijo'}
                                                                            </button>
                                                                            <button onClick={(e) => { e.stopPropagation(); handleEliminar(f.tipo === 'fijo' ? 'gastos_fijos' : 'gastos_variables', f.id) }}
                                                                                className="text-[9px] px-1.5 py-0.5 rounded font-medium transition-colors"
                                                                                style={{ color: 'var(--color-danger)', backgroundColor: 'rgba(239,68,68,0.1)' }}
                                                                                title="Eliminar">✕</button>
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                        </Fragment>
                                                    )
                                                })}
                                                <tr style={{ backgroundColor: 'var(--bg-hover)', borderTop: '2px solid var(--border-color)' }}>
                                                    <td className="px-3 py-2.5 text-xs font-bold" style={{ color: 'var(--text-primary)' }}>TOTAL</td>
                                                    <td className="px-3 py-2.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>{filasUnificadas.length} gastos</td>
                                                    <td className="px-3 py-2.5 text-xs font-bold" style={{ color: 'var(--color-primary-500)' }}>{fmtEur(totalMes)}</td>
                                                    <td className="px-3 py-2.5"></td>
                                                    <td className="px-3 py-2.5"></td>
                                                    <td></td>
                                                </tr>
                                            </>
                                        ) : (
                                            <>
                                                {[...filasUnificadas].sort((a, b) => {
                                                    if (!sortCol) return 0
                                                    const dir = sortDir === 'asc' ? 1 : -1
                                                    if (sortCol === 'importe') return (a.importe - b.importe) * dir
                                                    if (sortCol === 'fecha_inicio') {
                                                        const fa = a.fecha_inicio || '9999-12-31'
                                                        const fb = b.fecha_inicio || '9999-12-31'
                                                        return fa.localeCompare(fb) * dir
                                                    }
                                                    const va = (a[sortCol] || '').toString()
                                                    const vb = (b[sortCol] || '').toString()
                                                    return va.localeCompare(vb) * dir
                                                }).map(f => (
                                                    <tr key={`${f.tipo}-${f.id}`}
                                                        className="group"
                                                        style={{ borderBottom: '1px solid var(--border-light)', cursor: 'pointer' }}
                                                        onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)'}
                                                        onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                                                        onClick={() => handleEditarFila(f)}
                                                    >
                                                        <td className="px-3 py-2">
                                                            <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                                                                {f.nombre}
                                                            </span>
                                                            {f.notas && <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{f.notas}</p>}
                                                        </td>
                                                        <td className="px-3 py-2">
                                                            <span className={`badge ${f.tipo === 'fijo' ? 'badge-info' : 'badge-warning'}`}
                                                                style={{ fontSize: '9px' }}>
                                                                {f.tipo === 'fijo' ? '🔄 Fijo' : '⚡ Var'}
                                                            </span>
                                                        </td>
                                                        <td className="px-3 py-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                                                            <ImporteConMoneda f={f} />
                                                        </td>
                                                        <td className="px-3 py-2">{catBadge(f.categoria)}</td>
                                                        <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                            {f.fecha_inicio ? new Date(f.fecha_inicio + 'T00:00:00').toLocaleDateString('es-ES', { month: 'short', year: 'numeric' }) : '—'}
                                                        </td>
                                                        <td className="px-3 py-2 text-right whitespace-nowrap">
                                                            <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-end gap-1">
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); handleConvertirTipo(f) }}
                                                                    className="text-[9px] px-1.5 py-0.5 rounded font-medium transition-colors"
                                                                    style={{ color: 'var(--color-primary-400)', backgroundColor: 'rgba(99,102,241,0.1)' }}
                                                                    title={`Convertir a ${f.tipo === 'fijo' ? 'variable' : 'fijo'}`}
                                                                >
                                                                    → {f.tipo === 'fijo' ? 'Var' : 'Fijo'}
                                                                </button>
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); handleEliminar(f.tipo === 'fijo' ? 'gastos_fijos' : 'gastos_variables', f.id) }}
                                                                    className="text-[9px] px-1.5 py-0.5 rounded font-medium transition-colors"
                                                                    style={{ color: 'var(--color-danger)', backgroundColor: 'rgba(239,68,68,0.1)' }}
                                                                    title="Eliminar"
                                                                >
                                                                    ✕
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                                <tr style={{ backgroundColor: 'var(--bg-hover)', borderTop: '2px solid var(--border-color)' }}>
                                                    <td className="px-3 py-2.5 text-xs font-bold" style={{ color: 'var(--text-primary)' }}>TOTAL</td>
                                                    <td className="px-3 py-2.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>{filasUnificadas.length} gastos</td>
                                                    <td className="px-3 py-2.5 text-xs font-bold" style={{ color: 'var(--color-primary-500)' }}>{fmtEur(totalMes)}</td>
                                                    <td className="px-3 py-2.5"></td>
                                                    <td className="px-3 py-2.5"></td>
                                                    <td></td>
                                                </tr>
                                            </>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>

                    {/* ========== ANÁLISIS DEL MES (Colapsable, cerrado por defecto) ========== */}
                    <div className="card overflow-hidden mb-6">
                        <button onClick={() => setShowAnalisis(!showAnalisis)}
                            className="w-full px-5 py-4 flex items-center justify-between transition-colors hover:bg-[var(--bg-hover)]">
                            <h2 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                📊 Análisis del mes
                                <span className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>· comparativa y gráficas</span>
                            </h2>
                            <svg className={`w-4 h-4 transition-transform ${showAnalisis ? 'rotate-180' : ''}`}
                                style={{ color: 'var(--text-muted)' }}
                                fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                            </svg>
                        </button>
                        {showAnalisis && (
                            <div className="px-5 pb-5 pt-5 space-y-6" style={{ borderTop: '1px solid var(--border-color)' }}>
                                {/* Comparativa vs mes anterior (compacta — el total ya está en las tarjetas de arriba) */}
                                {(() => {
                                    const ratioFijos = totalMes > 0 ? (totalFijosMes / totalMes * 100) : 0
                                    const ratioVariables = totalMes > 0 ? (totalVariablesMes / totalMes * 100) : 0
                                    return (
                                        <div>
                                            <h3 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>
                                                Comparativa vs {prevMonthName}
                                            </h3>

                                    {/* Ratio Fijos/Variables */}
                                    <div className="py-3" style={{ borderBottom: '1px solid var(--border-light)' }}>
                                        <p className="text-[10px] font-medium uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>
                                            Ratio fijos / variables
                                        </p>
                                        <div className="flex items-center gap-2 mb-1">
                                            <div className="flex-1 h-3 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-hover)' }}>
                                                <div className="h-full rounded-full" style={{
                                                    width: `${ratioFijos}%`,
                                                    backgroundColor: 'var(--color-primary-500)',
                                                    transition: 'width 0.3s ease',
                                                }} />
                                            </div>
                                        </div>
                                        <div className="flex justify-between text-[10px]">
                                            <span style={{ color: 'var(--color-primary-500)' }}>🔄 Fijos {ratioFijos.toFixed(0)}%</span>
                                            <span style={{ color: 'var(--color-warning)' }}>⚡ Variables {ratioVariables.toFixed(0)}%</span>
                                        </div>
                                    </div>

                                    {/* Nº de gastos */}
                                    <div className="py-3" style={{ borderBottom: '1px solid var(--border-light)' }}>
                                        <p className="text-[10px] font-medium uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>
                                            Nº de gastos
                                        </p>
                                        <div className="flex gap-4">
                                            <div>
                                                <span className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>{fijosMes.length}</span>
                                                <span className="text-[10px] ml-1" style={{ color: 'var(--text-muted)' }}>fijos</span>
                                            </div>
                                            <div>
                                                <span className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>{variablesMes.length}</span>
                                                <span className="text-[10px] ml-1" style={{ color: 'var(--text-muted)' }}>variables</span>
                                            </div>
                                            <div className="ml-auto text-right">
                                                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                    Anterior: {fijosMesAnterior.length}f + {variablesMesAnterior.length}v
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Altas y Bajas */}
                                    {(altasServicios.length > 0 || bajasServicios.length > 0) && (
                                        <div className="pt-3">
                                            <p className="text-[10px] font-medium uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>
                                                Altas / Bajas
                                            </p>
                                            <div className="space-y-1.5">
                                                {altasServicios.map(g => (
                                                    <div key={g.id} className="flex items-center gap-2 text-xs">
                                                        <span className="w-4 h-4 rounded flex items-center justify-center text-[10px]"
                                                            style={{ backgroundColor: 'rgba(16,185,129,0.15)', color: 'var(--color-success)' }}>+</span>
                                                        <span style={{ color: 'var(--color-success)' }}>{g.nombre}</span>
                                                        <span className="ml-auto text-[10px]" style={{ color: 'var(--text-muted)' }}>{fmtEur(g.importe_mensual)}</span>
                                                    </div>
                                                ))}
                                                {bajasServicios.map(g => (
                                                    <div key={g.id} className="flex items-center gap-2 text-xs">
                                                        <span className="w-4 h-4 rounded flex items-center justify-center text-[10px]"
                                                            style={{ backgroundColor: 'rgba(239,68,68,0.15)', color: 'var(--color-danger)' }}>−</span>
                                                        <span style={{ color: 'var(--color-danger)' }}>{g.nombre}</span>
                                                        <span className="ml-auto text-[10px]" style={{ color: 'var(--text-muted)' }}>{fmtEur(g.importe_mensual)}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )
                        })()}

                    {/* ========== GRÁFICAS CIRCULARES ========== */}
                    {(fijosMes.length > 0 || variablesMes.length > 0) && (() => {
                        const cc = getChartColors()
                        const gruposConGasto = totalesPorGrupo.filter(g => g.nombre !== '(sin categoría)')
                        const hasGroups = gruposConGasto.length > 0
                        return (
                            <div className={`grid grid-cols-1 md:grid-cols-2 ${hasGroups ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-4 mb-6`}>
                                {/* Donut Combinado */}
                                <div className="card p-5">
                                    <h3 className="text-sm font-semibold mb-3 flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                        📊 Distribución — {MESES[selectedMonth.month]}
                                    </h3>
                                    <div style={{ height: '200px', display: 'flex', justifyContent: 'center' }}>
                                        <Doughnut
                                            data={{
                                                labels: ['Recurrentes', 'Variables'],
                                                datasets: [{
                                                    data: [totalFijosMes, totalVariablesMes],
                                                    backgroundColor: [cc.distFixed, cc.distVariable],
                                                    borderWidth: 0,
                                                }]
                                            }}
                                            options={{
                                                responsive: true, maintainAspectRatio: false,
                                                plugins: {
                                                    legend: { position: 'bottom', labels: { color: cc.textColor, font: { size: 11 }, boxWidth: 12, padding: 12 } },
                                                    tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${Number(ctx.raw).toFixed(2)} €` } },
                                                },
                                                cutout: '60%',
                                            }}
                                        />
                                    </div>
                                    <p className="text-center text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                                        Total: {fmtEur(totalMes)}
                                    </p>
                                </div>
                                {/* Donut Recurrentes */}
                                {fijosMes.length > 0 && (
                                    <div className="card p-5">
                                        <h3 className="text-sm font-semibold mb-3 flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cc.distFixed }} />
                                            Recurrentes
                                        </h3>
                                        <div style={{ height: '200px', display: 'flex', justifyContent: 'center' }}>
                                            <Doughnut
                                                data={{
                                                    labels: fijosMes.map(g => g.nombre),
                                                    datasets: [{
                                                        data: fijosMes.map(g => Number(g.importe_mensual) || 0),
                                                        backgroundColor: cc.palette,
                                                        borderWidth: 0,
                                                    }]
                                                }}
                                                options={{
                                                    responsive: true, maintainAspectRatio: false,
                                                    plugins: {
                                                        legend: { position: 'right', labels: { color: cc.textColor, font: { size: 11 }, boxWidth: 10, padding: 8 } },
                                                        tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${Number(ctx.raw).toFixed(2)} €` } },
                                                    },
                                                    cutout: '55%',
                                                }}
                                            />
                                        </div>
                                        <p className="text-center text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                                            Total: {fmtEur(totalFijosMes)}
                                        </p>
                                    </div>
                                )}
                                {/* Donut Variables */}
                                {variablesMes.length > 0 && (
                                    <div className="card p-5">
                                        <h3 className="text-sm font-semibold mb-3 flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cc.distVariable }} />
                                            Variables
                                        </h3>
                                        <div style={{ height: '200px', display: 'flex', justifyContent: 'center' }}>
                                            <Doughnut
                                                data={{
                                                    labels: variablesMes.map(g => g.nombre),
                                                    datasets: [{
                                                        data: variablesMes.map(g => Number(g.importe) || 0),
                                                        backgroundColor: cc.palette,
                                                        borderWidth: 0,
                                                    }]
                                                }}
                                                options={{
                                                    responsive: true, maintainAspectRatio: false,
                                                    plugins: {
                                                        legend: { position: 'right', labels: { color: cc.textColor, font: { size: 11 }, boxWidth: 10, padding: 8 } },
                                                        tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${Number(ctx.raw).toFixed(2)} €` } },
                                                    },
                                                    cutout: '55%',
                                                }}
                                            />
                                        </div>
                                        <p className="text-center text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                                            Total: {fmtEur(totalVariablesMes)}
                                        </p>
                                    </div>
                                )}
                                {/* Donut por Grupo */}
                                {hasGroups && (
                                    <div className="card p-5">
                                        <h3 className="text-sm font-semibold mb-3 flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                            🏷️ Por categoría
                                        </h3>
                                        <div style={{ height: '200px', display: 'flex', justifyContent: 'center' }}>
                                            <Doughnut
                                                data={{
                                                    labels: totalesPorGrupo.map(g => g.nombre),
                                                    datasets: [{
                                                        data: totalesPorGrupo.map(g => g.total),
                                                        backgroundColor: cc.palette,
                                                        borderWidth: 0,
                                                    }]
                                                }}
                                                options={{
                                                    responsive: true, maintainAspectRatio: false,
                                                    plugins: {
                                                        legend: { position: 'right', labels: { color: cc.textColor, font: { size: 11 }, boxWidth: 10, padding: 8 } },
                                                        tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${Number(ctx.raw).toFixed(2)} €` } },
                                                    },
                                                    cutout: '55%',
                                                }}
                                            />
                                        </div>
                                        <p className="text-center text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                                            {gruposConGasto.length} categoría{gruposConGasto.length !== 1 ? 's' : ''}
                                        </p>
                                    </div>
                                )}
                            </div>
                        )
                    })()}

                    {/* ========== GRÁFICA DE EVOLUCIÓN ========== */}
                    <div className="card p-5 mb-6">
                        <div className="flex items-center justify-between mb-3">
                            <h2 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                📊 Evolución de gastos
                            </h2>
                            <div className="flex items-center gap-1">
                                {[3, 6, 12].map(n => (
                                    <button key={n} type="button"
                                        className="text-xs font-bold px-3 py-1 rounded-md transition-colors"
                                        style={{
                                            backgroundColor: chartRange === n ? 'var(--color-primary-500)' : 'var(--bg-hover)',
                                            color: chartRange === n ? 'white' : 'var(--text-secondary)',
                                        }}
                                        onClick={() => setChartRange(n)}>
                                        {n}M
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div style={{ height: '200px' }}>
                            <Bar data={chartData} options={chartOptions} />
                        </div>
                    </div>
                            </div>
                        )}
                    </div>

                    {/* ========== GESTIONAR SERVICIOS (Colapsable) ========== */}
                    <div className="card overflow-hidden">
                        <button
                            onClick={() => setShowGestion(!showGestion)}
                            className="w-full px-5 py-4 flex items-center justify-between transition-colors hover:bg-[var(--bg-hover)]"
                        >
                            <h2 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                ⚙️ Gestionar servicios recurrentes
                            </h2>
                            <svg className={`w-4 h-4 transition-transform ${showGestion ? 'rotate-180' : ''}`}
                                style={{ color: 'var(--text-muted)' }}
                                fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                            </svg>
                        </button>

                        {showGestion && (
                            <div className="px-5 pb-5 space-y-6" style={{ borderTop: '1px solid var(--border-color)' }}>
                                {/* Sección Gastos Fijos */}
                                <div className="pt-4">
                                    <div className="flex items-center justify-between mb-3">
                                        <h3 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--color-primary-500)' }} />
                                            Gastos Fijos Recurrentes
                                        </h3>
                                        <button onClick={handleNuevoFijo} className="btn-primary text-xs">
                                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                                            </svg>
                                            Nuevo Fijo
                                        </button>
                                    </div>
                                    <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid var(--border-color)' }}>
                                        <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                                            <thead>
                                                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                                                    {['Nombre', '€/mes', 'Periodo', 'Cat.', 'Cobros', ''].map(h => (
                                                        <th key={h} className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider"
                                                            style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>{h}</th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {gastosFijos.length === 0 ? (
                                                    <tr><td colSpan={6} className="text-center py-4 text-xs" style={{ color: 'var(--text-muted)' }}>
                                                        Sin gastos fijos
                                                    </td></tr>
                                                ) : gastosFijos.map(g => {
                                                    const sL = g.fecha_inicio ? new Date(g.fecha_inicio + 'T00:00:00').toLocaleDateString('es-ES', { month: 'short', year: '2-digit' }) : null
                                                    const eL = g.fecha_fin ? new Date(g.fecha_fin + 'T00:00:00').toLocaleDateString('es-ES', { month: 'short', year: '2-digit' }) : null
                                                    const periodo = sL && eL ? `${sL} → ${eL}` : sL ? `${sL} → hoy` : '—'
                                                    // Auto-derive active from dates
                                                    const today = new Date().toISOString().split('T')[0]
                                                    const isActive = !g.fecha_fin || g.fecha_fin >= today
                                                    // Calculate months charged
                                                    const startDate = g.fecha_inicio ? new Date(g.fecha_inicio + 'T00:00:00') : null
                                                    const endDate = g.fecha_fin ? new Date(g.fecha_fin + 'T00:00:00') : new Date()
                                                    let mesesCobrados = 0
                                                    if (startDate) {
                                                        mesesCobrados = (endDate.getFullYear() - startDate.getFullYear()) * 12 + (endDate.getMonth() - startDate.getMonth()) + 1
                                                        if (mesesCobrados < 1) mesesCobrados = 1
                                                    }
                                                    const totalPagado = mesesCobrados * (Number(g.importe_mensual) || 0)
                                                    return (
                                                        <tr key={g.id}
                                                            style={{ borderBottom: '1px solid var(--border-light)', opacity: isActive ? 1 : 0.5 }}
                                                            onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)'}
                                                            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                                                        >
                                                            <td className="px-3 py-2 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                                                                {g.nombre}
                                                            </td>
                                                            <td className="px-3 py-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                                                                {fmtEur(g.importe_mensual)}
                                                            </td>
                                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                                {periodo}
                                                            </td>
                                                            <td className="px-3 py-2">{catBadge(catUnica(g))}</td>
                                                            <td className="px-3 py-2">
                                                                {startDate ? (
                                                                    <div>
                                                                        <span className="text-[10px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                                                                            {mesesCobrados}× = {fmtEur(totalPagado)}
                                                                        </span>
                                                                        {!isActive && (
                                                                            <span className="badge badge-danger text-[9px] ml-1">fin</span>
                                                                        )}
                                                                    </div>
                                                                ) : (
                                                                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>—</span>
                                                                )}
                                                            </td>
                                                            <td className="px-3 py-2">
                                                                <div className="flex items-center gap-2">
                                                                    <button onClick={() => handleEditarFijo(g)}
                                                                        className="text-[10px] font-medium" style={{ color: 'var(--color-primary-500)' }}>Editar</button>
                                                                    <button onClick={() => handleEliminar('gastos_fijos', g.id)}
                                                                        className="text-[10px] font-medium" style={{ color: 'var(--color-danger)' }}>Eliminar</button>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </>
            )
            }

            {/* ========== PANEL LATERAL ========== */}
            <SlidePanel
                isOpen={panelOpen}
                onClose={() => setPanelOpen(false)}
                title={panelType === 'fijo'
                    ? (editing ? 'Editar Gasto Fijo' : 'Nuevo Gasto Fijo')
                    : (editing ? 'Editar Gasto Variable' : 'Nuevo Gasto Variable')
                }
            >
                {panelType === 'fijo' ? (
                    <form onSubmit={handleGuardarFijo} className="space-y-4">
                        <div>
                            <label className="form-label">Nombre</label>
                            <input type="text" className="form-input" required
                                value={formFijo.nombre}
                                onChange={e => setFormFijo({ ...formFijo, nombre: e.target.value })}
                                placeholder="Ej: Shopify, Antigravity, Google One..." />
                        </div>
                        <div>
                            <div className="flex items-center justify-between mb-1.5">
                                <label className="form-label" style={{ marginBottom: 0 }}>Importe mensual</label>
                                <div className="flex items-center gap-1">
                                    {[{ k: 'EUR', s: '€' }, { k: 'USD', s: '$' }].map(m => (
                                        <button key={m.k} type="button"
                                            onClick={() => setFormFijo({ ...formFijo, moneda: m.k })}
                                            className="px-2.5 py-1 rounded text-xs font-bold transition-colors"
                                            style={{
                                                backgroundColor: formFijo.moneda === m.k ? 'var(--color-primary-500)' : 'var(--bg-hover)',
                                                color: formFijo.moneda === m.k ? 'white' : 'var(--text-secondary)',
                                            }}>
                                            {m.s}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div style={{ position: 'relative' }}>
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold pointer-events-none" style={{ color: 'var(--text-muted)' }}>
                                    {formFijo.moneda === 'USD' ? '$' : '€'}
                                </span>
                                <input type="number" step="0.01" className="form-input" required
                                    style={{ paddingLeft: '1.75rem' }}
                                    value={formFijo.importe_mensual}
                                    onChange={e => setFormFijo({ ...formFijo, importe_mensual: e.target.value })}
                                    placeholder="29.00" />
                            </div>
                            {formFijo.moneda === 'USD' && (
                                <ConversionUsd usd={formFijo.importe_mensual}
                                    fxHoy={fxHoy} fxMedia={fxMedia} fxError={fxError}
                                    rateMode={rateMode} setRateMode={setRateMode}
                                    rateManual={rateManual} setRateManual={setRateManual}
                                    tipoActivo={tipoActivo} />
                            )}
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="form-label">Fecha inicio</label>
                                <input type="date" className="form-input"
                                    value={formFijo.fecha_inicio}
                                    onChange={e => setFormFijo({ ...formFijo, fecha_inicio: e.target.value })} />
                            </div>
                            <div>
                                <label className="form-label">Fecha fin <span className="text-xs" style={{ color: 'var(--text-muted)' }}>(vacío = vigente)</span></label>
                                <input type="date" className="form-input"
                                    value={formFijo.fecha_fin}
                                    onChange={e => setFormFijo({ ...formFijo, fecha_fin: e.target.value })} />
                            </div>
                        </div>
                        <div>
                            <label className="form-label">Categoría</label>
                            <input type="text" className="form-input" list="categorias-existentes"
                                value={formFijo.grupo}
                                onChange={e => setFormFijo({ ...formFijo, grupo: e.target.value })}
                                placeholder="Ej: Inteligencia Artificial, Shopify, Dominios..." />
                            <datalist id="categorias-existentes">
                                {gruposExistentes.map(g => <option key={g} value={g} />)}
                            </datalist>
                        </div>

                        <div>
                            <label className="form-label">Notas</label>
                            <input type="text" className="form-input"
                                value={formFijo.notas}
                                onChange={e => setFormFijo({ ...formFijo, notas: e.target.value })}
                                placeholder="Observaciones (opcional)" />
                        </div>
                        <div className="flex gap-3 pt-4" style={{ borderTop: '1px solid var(--border-color)' }}>
                            <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center">
                                {saving ? 'Guardando...' : editing ? 'Actualizar' : 'Crear Gasto'}
                            </button>
                            <button type="button" onClick={() => setPanelOpen(false)} className="btn-secondary">Cancelar</button>
                        </div>
                    </form>
                ) : (
                    <form onSubmit={handleGuardarVariable} className="space-y-4">
                        <div>
                            <label className="form-label">Nombre</label>
                            <input type="text" className="form-input" required
                                value={formVariable.nombre}
                                onChange={e => setFormVariable({ ...formVariable, nombre: e.target.value })}
                                placeholder="Ej: Sesión de fotos" />
                        </div>
                        <div>
                            <div className="flex items-center justify-between mb-1.5">
                                <label className="form-label" style={{ marginBottom: 0 }}>Importe</label>
                                <div className="flex items-center gap-1">
                                    {[{ k: 'EUR', s: '€' }, { k: 'USD', s: '$' }].map(m => (
                                        <button key={m.k} type="button"
                                            onClick={() => setFormVariable({ ...formVariable, moneda: m.k })}
                                            className="px-2.5 py-1 rounded text-xs font-bold transition-colors"
                                            style={{
                                                backgroundColor: formVariable.moneda === m.k ? 'var(--color-primary-500)' : 'var(--bg-hover)',
                                                color: formVariable.moneda === m.k ? 'white' : 'var(--text-secondary)',
                                            }}>
                                            {m.s}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div style={{ position: 'relative' }}>
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold pointer-events-none" style={{ color: 'var(--text-muted)' }}>
                                    {formVariable.moneda === 'USD' ? '$' : '€'}
                                </span>
                                <input type="number" step="0.01" className="form-input" required
                                    style={{ paddingLeft: '1.75rem' }}
                                    value={formVariable.importe}
                                    onChange={e => setFormVariable({ ...formVariable, importe: e.target.value })}
                                    placeholder="150.00" />
                            </div>
                            {formVariable.moneda === 'USD' && (
                                <ConversionUsd usd={formVariable.importe}
                                    fxHoy={fxHoy} fxMedia={fxMedia} fxError={fxError}
                                    rateMode={rateMode} setRateMode={setRateMode}
                                    rateManual={rateManual} setRateManual={setRateManual}
                                    tipoActivo={tipoActivo} />
                            )}
                        </div>
                        <div>
                            <label className="form-label">Fecha</label>
                            <input type="date" className="form-input" required
                                value={formVariable.fecha}
                                onChange={e => setFormVariable({ ...formVariable, fecha: e.target.value })} />
                        </div>
                        <div>
                            <label className="form-label">Categoría</label>
                            <input type="text" className="form-input" list="categorias-existentes-var"
                                value={formVariable.grupo}
                                onChange={e => setFormVariable({ ...formVariable, grupo: e.target.value })}
                                placeholder="Ej: Freelancers, Material, Foto / Vídeo..." />
                            <datalist id="categorias-existentes-var">
                                {gruposExistentes.map(g => <option key={g} value={g} />)}
                            </datalist>
                        </div>
                        <div>
                            <label className="form-label">Producto (opcional)</label>
                            <select className="form-select"
                                value={formVariable.producto_id}
                                onChange={e => setFormVariable({ ...formVariable, producto_id: e.target.value })}>
                                <option value="">General (ningún producto)</option>
                                {productos.map(p => (
                                    <option key={p.id} value={p.id}>{p.nombre}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="form-label">Notas</label>
                            <input type="text" className="form-input"
                                value={formVariable.notas}
                                onChange={e => setFormVariable({ ...formVariable, notas: e.target.value })}
                                placeholder="Observaciones (opcional)" />
                        </div>
                        <div className="flex gap-3 pt-4" style={{ borderTop: '1px solid var(--border-color)' }}>
                            <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center">
                                {saving ? 'Guardando...' : editing ? 'Actualizar' : 'Crear Gasto'}
                            </button>
                            <button type="button" onClick={() => setPanelOpen(false)} className="btn-secondary">Cancelar</button>
                        </div>
                    </form>
                )}
            </SlidePanel>
        </div >
    )
}
