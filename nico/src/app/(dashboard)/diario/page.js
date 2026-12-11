'use client'

// Diario Personal — vídeos hablando a cámara para mejorar la expresión oral.
// Sube el vídeo del día → n8n lo transcribe, lo evalúa con Claude (tipo,
// estructura, nota, pautas, errores concretos), lo sube a YouTube (oculto) y
// guarda todo en diario_entries. Página personal (no en el menú).
import { useState, useEffect, useRef, useCallback } from 'react'
import { createClient } from '@/lib/supabase'

const N8N_WEBHOOK_URL = 'https://TU-N8N.example.com/webhook/diario-upload'
const N8N_REEVAL_URL = 'https://TU-N8N.example.com/webhook/diario-reevaluar'

// Columnas v2 (migración 003). Si la migración aún no está ejecutada, se cae
// a las columnas v1 para que la página siga funcionando.
const COLS_V2 = 'id, fecha, titulo, resumen, youtube_url, created_at, tipo, tema, estructura, nota, notas, feedback, metricas, evaluado_at, duracion_seg'
const COLS_V1 = 'id, fecha, titulo, resumen, youtube_url, created_at'
// Foco semanal (migración 004)
const N8N_FOCO_URL = 'https://TU-N8N.example.com/webhook/diario-foco'
const COLS_FOCO = 'id, semana_inicio, clave, titulo, descripcion, reglas, criterio_exito, resumen_anterior, motivo, origen, datos, created_at'

// Fechas: semana de lunes a domingo, en la zona del navegador
const hoyISO = () => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const sumarDias = (ymd, n) => {
    const d = new Date(String(ymd).slice(0, 10) + 'T00:00:00Z')
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
}
const lunesDe = (ymd) => {
    const d = new Date(String(ymd).slice(0, 10) + 'T00:00:00Z')
    const dow = d.getUTCDay()
    return sumarDias(ymd, dow === 0 ? -6 : 1 - dow)
}

const TIPO_LABEL = { tema: 'Tema', diario: 'Diario', mixto: 'Tema + Diario' }
const TIPO_COLOR = { tema: '#a78bfa', diario: '#60a5fa', mixto: '#f472b6' }
const ESTRUCTURA_LABEL = {
    conclusion: 'Conclusión primero',
    interes: 'Algo que me interesó',
    postura: 'Defender una postura',
    ninguna: 'Sin estructura reconocible',
}
// [clave, etiqueta, qué mide]
const VARIABLES = [
    ['claridad', 'Claridad', 'Se entiende en una frase qué querías decir, y la idea llega pronto, no al final.'],
    ['estructura', 'Estructura', 'Sigues una de las tres estructuras y se distinguen los bloques. Empezar por la cronología o el contexto resta.'],
    ['concision', 'Concisión', 'Decir lo mismo con menos palabras: sin rodeos, repeticiones, arranques en falso ni relleno.'],
    ['vocabulario', 'Vocabulario', 'Palabras precisas y variadas. Restan los comodines (cosa, tema, esto, en plan) y las muletillas.'],
    ['cierre', 'Cierre', 'Terminas con una conclusión clara en vez de apagarte con "y ya está" o "poco más".'],
]
const ERROR_LABEL = {
    arranque: 'Arranque',
    cronologia: 'Cronología',
    muletilla: 'Muletilla',
    rodeo: 'Rodeo',
    comodin: 'Palabra comodín',
    cierre: 'Cierre',
    otro: 'Otro',
}
// Misma lista que n8n/lib/metricas.js, para resaltar muletillas en la transcripción
const MULETILLAS_SRC = '(?<![\\p{L}\\p{N}])(?:' + [
    'eh+m*|em+|mm+|hmm+|uhm+|ah+', 'pues', 'bueno', 'o sea', 'no s[eé]', 'en plan', 'vale', 'a ver', 'digamos',
    'sabes\\?', 'no\\?', 'la verdad', '(?:y|así que|asi que|pues|bueno)\\s+nada|nada,', 't[ií]o', 'b[aá]sicamente', '(?:pues|y)\\s+eso',
].join('|') + ')(?![\\p{L}\\p{N}])'

const notaColor = (n) => {
    if (n == null) return 'var(--text-muted)'
    if (n >= 8) return '#34d399'
    if (n >= 6.5) return '#fbbf24'
    if (n >= 5) return '#fb923c'
    return '#f87171'
}
const fmtNota = (n) => (n == null ? '–' : String(Math.round(n * 10) / 10).replace('.', ','))
const mmss = (s) => {
    if (s == null) return null
    const t = Math.round(s)
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}
const resumenMetricas = (m) => {
    if (!m) return null
    const partes = []
    if (m.duracion_seg != null) partes.push(mmss(m.duracion_seg))
    if (m.ppm != null) partes.push(`${m.ppm} pal/min`)
    if (m.muletillas_total != null) partes.push(`${m.muletillas_total} muletillas${m.muletillas_por_min != null ? ` (${fmtNota(m.muletillas_por_min)}/min)` : ''}`)
    if (m.pausas_largas != null) partes.push(`${m.pausas_largas} pausas largas`)
    return partes.join(' · ')
}
const formatFecha = (f) => {
    if (!f) return ''
    try {
        return new Date(String(f).slice(0, 10) + 'T00:00:00').toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })
    } catch { return f }
}

// Divide la transcripción en trozos y resalta las muletillas
function resaltarMuletillas(texto) {
    if (!texto) return []
    let re
    try { re = new RegExp(MULETILLAS_SRC, 'giu') } catch { return [texto] }
    const out = []
    let last = 0
    let m
    let i = 0
    while ((m = re.exec(texto)) !== null) {
        if (m[0].length === 0) { re.lastIndex++; continue }
        if (m.index > last) out.push(texto.slice(last, m.index))
        out.push(<mark key={i++} style={{ background: 'rgba(248, 113, 113, 0.25)', color: '#fca5a5', borderRadius: 3, padding: '0 2px' }}>{m[0]}</mark>)
        last = m.index + m[0].length
    }
    if (last < texto.length) out.push(texto.slice(last))
    return out
}

function Barra({ valor }) {
    return (
        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
            <div className="h-full rounded-full" style={{ width: `${valor != null ? (valor / 10) * 100 : 0}%`, background: notaColor(valor) }} />
        </div>
    )
}

export default function DiarioPage() {
    const supabase = createClient()
    const [file, setFile] = useState(null)
    const [isDragging, setIsDragging] = useState(false)
    const [isProcessing, setIsProcessing] = useState(false)
    const [processStatus, setProcessStatus] = useState(null) // null | 'sending' | 'done' | 'error'
    const [statusMessage, setStatusMessage] = useState('')
    const [entries, setEntries] = useState([])
    const [loadingEntries, setLoadingEntries] = useState(true)
    const [esquemaV2, setEsquemaV2] = useState(true)
    const [expanded, setExpanded] = useState({})
    const [reevaluando, setReevaluando] = useState({})
    const [detalle, setDetalle] = useState(null)          // entrada abierta en grande
    const [transcripcion, setTranscripcion] = useState(null)
    const [focos, setFocos] = useState([])
    const [tablaFocos, setTablaFocos] = useState(true)     // false si falta la migración 004
    const [focoEstado, setFocoEstado] = useState(null)     // null | 'loading' | 'done' | 'timeout' | 'error: ...'
    const [verResumenAnterior, setVerResumenAnterior] = useState(false)
    const fileInputRef = useRef(null)

    const hoy = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

    const loadEntries = useCallback(async () => {
        setLoadingEntries(true)
        let { data, error } = await supabase
            .from('diario_entries')
            .select(COLS_V2)
            .order('fecha', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(60)
        if (error) {
            // Migración 003 pendiente: columnas nuevas inexistentes
            setEsquemaV2(false)
            const res = await supabase
                .from('diario_entries')
                .select(COLS_V1)
                .order('fecha', { ascending: false })
                .order('created_at', { ascending: false })
                .limit(60)
            data = res.data
        } else {
            setEsquemaV2(true)
        }
        if (data) setEntries(data)
        setLoadingEntries(false)
    }, [])

    const loadFocos = useCallback(async () => {
        const { data, error } = await supabase
            .from('diario_focos')
            .select(COLS_FOCO)
            .order('semana_inicio', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(12)
        if (error) { setTablaFocos(false); return [] }
        setTablaFocos(true)
        setFocos(data || [])
        return data || []
    }, [])

    useEffect(() => { loadEntries(); loadFocos() }, [loadEntries, loadFocos])

    // Pide a n8n que cierre la semana y elija el foco de la semana indicada (lunes YYYY-MM-DD).
    // El webhook responde al instante y el foco aparece en la tabla unos 40-60 s después.
    const elegirFoco = async (paraSemana) => {
        setFocoEstado('loading')
        try {
            const r = await fetch(N8N_FOCO_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(paraSemana ? { para_semana: paraSemana } : {}),
            })
            if (!r.ok) throw new Error(await r.text().catch(() => `HTTP ${r.status}`))
            const objetivo = paraSemana || lunesDe(sumarDias(hoyISO(), 1))
            const antes = new Date()
            for (let i = 0; i < 10; i++) {
                await new Promise(res => setTimeout(res, 12000))
                const lista = await loadFocos()
                const nuevo = lista.find(f => String(f.semana_inicio).slice(0, 10) === objetivo && new Date(f.created_at) > antes)
                if (nuevo) { setFocoEstado('done'); return }
            }
            setFocoEstado('timeout')
        } catch (err) {
            console.error(err)
            setFocoEstado(`error: ${err.message}`)
        }
    }

    // Cerrar el detalle con Escape
    useEffect(() => {
        if (!detalle) return
        const onKey = (ev) => { if (ev.key === 'Escape') cerrarDetalle() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [detalle])

    const abrirDetalle = async (e) => {
        setDetalle(e)
        setTranscripcion(null)
        const { data } = await supabase.from('diario_entries').select('transcripcion').eq('id', e.id).single()
        setTranscripcion(data?.transcripcion || '')
    }
    const cerrarDetalle = () => { setDetalle(null); setTranscripcion(null) }

    // Drag & Drop
    const handleDragOver = useCallback((e) => { e.preventDefault(); setIsDragging(true) }, [])
    const handleDragLeave = useCallback((e) => { e.preventDefault(); setIsDragging(false) }, [])
    const handleDrop = useCallback((e) => {
        e.preventDefault()
        setIsDragging(false)
        const dropped = Array.from(e.dataTransfer.files).find(f =>
            f.type.startsWith('video/') || f.name.match(/\.(mp4|mov|avi|webm|mkv)$/i)
        )
        if (dropped) setFile(dropped)
    }, [])

    const handleFileSelect = (e) => {
        const selected = e.target.files?.[0]
        if (selected) setFile(selected)
    }

    const formatFileSize = (bytes) => {
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    }

    const handleUpload = async () => {
        if (!file) return
        setIsProcessing(true)
        setProcessStatus('sending')
        setStatusMessage('Subiendo vídeo a n8n...')

        try {
            const formData = new FormData()
            formData.append('file', file)
            formData.append('file_name', file.name)

            const response = await fetch(N8N_WEBHOOK_URL, { method: 'POST', body: formData })
            if (!response.ok) {
                const errorText = await response.text().catch(() => 'Error desconocido')
                throw new Error(errorText)
            }

            setProcessStatus('done')
            setStatusMessage('Vídeo enviado ✅. Se está transcribiendo, evaluando y subiendo a YouTube (oculto). La nota y las pautas aparecerán en el histórico en unos minutos.')
            setFile(null)
            // Refrescar histórico varias veces (el procesado tarda 1-3 min)
            setTimeout(loadEntries, 30000)
            setTimeout(loadEntries, 90000)
            setTimeout(loadEntries, 180000)
        } catch (err) {
            console.error(err)
            setProcessStatus('error')
            setStatusMessage(`Error: ${err.message}`)
        } finally {
            setIsProcessing(false)
        }
    }

    const reevaluar = async (id) => {
        setReevaluando(s => ({ ...s, [id]: 'loading' }))
        try {
            const r = await fetch(N8N_REEVAL_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id }),
            })
            if (!r.ok) throw new Error(await r.text().catch(() => `HTTP ${r.status}`))
            const data = await r.json().catch(() => ({}))
            if (data?.guardado?.error) throw new Error(typeof data.guardado.error === 'string' ? data.guardado.error : (data.guardado.error.message || 'no se pudo guardar'))
            setReevaluando(s => ({ ...s, [id]: 'done' }))
            await loadEntries()
            setExpanded(s => ({ ...s, [id]: true }))
            // Si está abierta en grande, refrescar la entrada
            const { data: fresca } = await supabase.from('diario_entries').select(COLS_V2).eq('id', id).single()
            if (fresca) setDetalle(d => (d && d.id === id ? fresca : d))
        } catch (err) {
            console.error(err)
            setReevaluando(s => ({ ...s, [id]: `error: ${err.message}` }))
        }
    }

    const toggle = (id) => setExpanded(s => ({ ...s, [id]: !s[id] }))

    // Resumen de progreso
    const evaluadas = entries.filter(e => e.nota != null)
    const ultimas5 = evaluadas.slice(0, 5)
    const anteriores5 = evaluadas.slice(5, 10)
    const media = (arr) => arr.length ? arr.reduce((s, e) => s + Number(e.nota), 0) / arr.length : null
    const mediaUlt = media(ultimas5)
    const mediaAnt = media(anteriores5)
    const tendencia = (mediaUlt != null && mediaAnt != null) ? mediaUlt - mediaAnt : null
    const ultima = evaluadas[0] || null
    const temasCount = entries.filter(e => e.tipo === 'tema' || e.tipo === 'mixto').length

    // Foco semanal
    const hoy10 = hoyISO()
    const lunesActual = lunesDe(hoy10)
    const lunesSiguiente = sumarDias(lunesActual, 7)
    const focoActual = focos.find(f => String(f.semana_inicio).slice(0, 10) === lunesActual) || null
    const focoSiguiente = focos.find(f => String(f.semana_inicio).slice(0, 10) === lunesSiguiente) || null
    const videosSemana = entries.filter(e => e.fecha && lunesDe(String(e.fecha).slice(0, 10)) === lunesActual)
    const videosConFoco = videosSemana.filter(e => e.feedback?.foco?.nota != null)
    const mediaFoco = videosConFoco.length ? videosConFoco.reduce((s, e) => s + Number(e.feedback.foco.nota), 0) / videosConFoco.length : null
    const esDomingo = new Date().getDay() === 0

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>
                        🎙️ Diario Personal
                    </h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                        Un tema al día hablando a cámara → transcripción, nota y pautas para expresarte mejor
                    </p>
                </div>
                <button onClick={loadEntries} className="btn-secondary text-sm">🔄 Actualizar</button>
            </div>

            {!esquemaV2 && (
                <div className="p-3 rounded-xl text-sm" style={{ background: 'rgba(251, 191, 36, 0.08)', border: '1px solid rgba(251, 191, 36, 0.25)', color: '#fcd34d' }}>
                    ⚠️ Falta ejecutar la migración <code>003_evaluacion_expresion.sql</code> en Supabase: las notas y pautas no se pueden mostrar todavía.
                </div>
            )}

            {/* Foco de la semana */}
            <div className="card p-5" style={{ border: '1px solid rgba(167, 139, 250, 0.35)' }}>
                <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: '#c4b5fd' }}>
                            Foco de esta semana · {formatFecha(lunesActual)} a {formatFecha(sumarDias(lunesActual, 6))}
                        </p>
                        {!tablaFocos ? (
                            <p className="text-sm mt-2" style={{ color: '#fcd34d' }}>
                                ⚠️ Falta ejecutar la migración <code>004_diario_focos.sql</code> en Supabase para activar el foco semanal.
                            </p>
                        ) : focoActual ? (
                            <>
                                <h2 className="text-xl font-bold mt-1" style={{ color: 'var(--text-primary)' }}>{focoActual.titulo}</h2>
                                {focoActual.descripcion && <p className="text-sm mt-1 leading-relaxed" style={{ color: 'var(--text-muted)' }}>{focoActual.descripcion}</p>}
                                {Array.isArray(focoActual.reglas) && focoActual.reglas.length > 0 && (
                                    <ol className="mt-3 space-y-1.5">
                                        {focoActual.reglas.map((r, i) => (
                                            <li key={i} className="text-sm flex gap-3" style={{ color: 'var(--text-primary)' }}>
                                                <span className="font-bold flex-shrink-0" style={{ color: '#a78bfa' }}>{i + 1}</span>
                                                <span>{r}</span>
                                            </li>
                                        ))}
                                    </ol>
                                )}
                                {focoActual.criterio_exito && (
                                    <p className="text-xs mt-3" style={{ color: 'var(--text-muted)' }}>
                                        <span style={{ color: 'var(--text-primary)' }}>Cómo sabremos que ha ido bien:</span> {focoActual.criterio_exito}
                                    </p>
                                )}
                                {focoActual.resumen_anterior && (
                                    <div className="mt-2">
                                        <button onClick={() => setVerResumenAnterior(v => !v)} className="text-xs" style={{ color: '#a78bfa' }}>
                                            {verResumenAnterior ? '▾ Ocultar cómo fue la semana pasada' : '▸ Cómo fue la semana pasada'}
                                        </button>
                                        {verResumenAnterior && <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--text-muted)' }}>{focoActual.resumen_anterior}</p>}
                                    </div>
                                )}
                            </>
                        ) : (
                            <p className="text-sm mt-2" style={{ color: 'var(--text-muted)' }}>
                                Aún no hay foco para esta semana. Pulsa el botón y la IA lo elegirá a partir de tus últimos vídeos.
                            </p>
                        )}
                    </div>

                    <div className="flex flex-col items-end gap-2 flex-shrink-0">
                        {tablaFocos && focoActual && (
                            <div className="text-right">
                                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Cumplimiento esta semana</p>
                                <p className="text-3xl font-bold leading-none" style={{ color: notaColor(mediaFoco) }}>{fmtNota(mediaFoco)}</p>
                                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{videosConFoco.length} de {videosSemana.length} vídeos evaluados con foco</p>
                                {videosConFoco.length > 0 && (
                                    <div className="flex gap-1 mt-1 justify-end flex-wrap">
                                        {videosConFoco.slice().reverse().map(e => (
                                            <span key={e.id} className="text-[10px] px-1.5 py-0.5 rounded cursor-pointer" title={e.feedback.foco.comentario} onClick={() => abrirDetalle(e)} style={{ background: `${notaColor(e.feedback.foco.nota)}22`, color: notaColor(e.feedback.foco.nota) }}>
                                                {formatFecha(e.fecha).slice(0, 6)} {fmtNota(e.feedback.foco.nota)}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                        {tablaFocos && (
                            <div className="flex flex-col items-end gap-1">
                                {!focoActual && (
                                    <button onClick={() => elegirFoco(lunesActual)} disabled={focoEstado === 'loading'} className="btn-primary text-sm">
                                        {focoEstado === 'loading' ? '⏳ Eligiendo foco (1 min)...' : '✨ Elegir foco para esta semana'}
                                    </button>
                                )}
                                {focoSiguiente ? (
                                    <p className="text-xs text-right" style={{ color: 'var(--text-muted)' }}>Semana que viene: <span style={{ color: 'var(--text-primary)' }}>{focoSiguiente.titulo}</span></p>
                                ) : (
                                    <button onClick={() => elegirFoco(lunesSiguiente)} disabled={focoEstado === 'loading'} className={esDomingo ? 'btn-primary text-sm' : 'btn-secondary text-sm'} title="Revisa los vídeos de la semana y elige el foco de la siguiente. Se hace solo los domingos a las 20:00.">
                                        {focoEstado === 'loading' ? '⏳ Cerrando semana (1 min)...' : '📅 Cerrar semana y elegir el siguiente foco'}
                                    </button>
                                )}
                                {focoEstado === 'timeout' && <span className="text-xs" style={{ color: '#fcd34d' }}>Tarda más de lo normal. Pulsa Actualizar en un minuto.</span>}
                                {focoEstado && String(focoEstado).startsWith('error') && <span className="text-xs" style={{ color: '#fca5a5' }}>{focoEstado}</span>}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Progreso */}
            {evaluadas.length > 0 && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="card p-4">
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Última nota</p>
                        <p className="text-2xl font-bold" style={{ color: notaColor(ultima?.nota) }}>{fmtNota(ultima?.nota)}<span className="text-sm font-normal" style={{ color: 'var(--text-muted)' }}> /10</span></p>
                        <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{formatFecha(ultima?.fecha)} · {TIPO_LABEL[ultima?.tipo] || 'Diario'}</p>
                    </div>
                    <div className="card p-4">
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Media últimos 5</p>
                        <p className="text-2xl font-bold" style={{ color: notaColor(mediaUlt) }}>{fmtNota(mediaUlt)}</p>
                        <p className="text-xs" style={{ color: tendencia == null ? 'var(--text-muted)' : tendencia >= 0 ? '#34d399' : '#f87171' }}>
                            {tendencia == null ? 'Aún sin tendencia' : `${tendencia >= 0 ? '▲' : '▼'} ${fmtNota(Math.abs(tendencia))} vs los 5 anteriores`}
                        </p>
                    </div>
                    <div className="card p-4">
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Vídeos evaluados</p>
                        <p className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>{evaluadas.length}</p>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{temasCount} de tema</p>
                    </div>
                    <div className="card p-4">
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Punto débil (últimos 5)</p>
                        {(() => {
                            const sums = {}
                            ultimas5.forEach(e => VARIABLES.forEach(([k]) => { const v = e.notas?.[k]; if (v != null) { sums[k] = sums[k] || { s: 0, n: 0 }; sums[k].s += Number(v); sums[k].n++ } }))
                            const avgs = Object.entries(sums).map(([k, { s, n }]) => [k, s / n]).sort((a, b) => a[1] - b[1])
                            if (!avgs.length) return <p className="text-2xl font-bold" style={{ color: 'var(--text-muted)' }}>–</p>
                            const [k, v] = avgs[0]
                            const def = VARIABLES.find(x => x[0] === k)
                            return (
                                <>
                                    <p className="text-2xl font-bold" style={{ color: notaColor(v) }}>{def?.[1]}</p>
                                    <p className="text-xs" style={{ color: 'var(--text-muted)' }} title={def?.[2]}>media {fmtNota(v)}</p>
                                </>
                            )
                        })()}
                    </div>
                </div>
            )}

            <div className="card p-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Columna izquierda: subida */}
                    <div className="space-y-5">
                        <div>
                            <label className="form-label flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#60a5fa' }} />
                                {hoy.charAt(0).toUpperCase() + hoy.slice(1)}
                            </label>
                            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                La IA detecta si es tema, diario o mezcla, pone título, nota y dos pautas para el siguiente.
                            </p>
                        </div>

                        {/* Recordatorio antes de grabar */}
                        <div className="p-3 rounded-lg text-xs space-y-1" style={{ background: 'rgba(167, 139, 250, 0.08)', border: '1px solid rgba(167, 139, 250, 0.2)', color: 'var(--text-muted)' }}>
                            <p className="font-semibold" style={{ color: '#c4b5fd' }}>Antes de darle a grabar</p>
                            <p>Di en voz alta la frase de conclusión. Si no sale limpia, cambia de tema.</p>
                            <p><span style={{ color: 'var(--text-primary)' }}>Conclusión primero</span>: idea · dos razones · ejemplo · idea otra vez.</p>
                            <p><span style={{ color: 'var(--text-primary)' }}>Algo que me interesó</span>: qué es · por qué a mí · qué veo distinto ahora.</p>
                            <p><span style={{ color: 'var(--text-primary)' }}>Defender una postura</span>: postura · dos razones · mejor argumento en contra · por qué sigo igual.</p>
                            <p>Dos minutos, una toma.</p>
                        </div>

                        {/* Zona de upload */}
                        <div
                            className="relative rounded-xl border-2 border-dashed transition-all duration-200 cursor-pointer"
                            style={{
                                borderColor: isDragging ? '#3B82F6' : 'var(--glass-border)',
                                background: isDragging ? 'rgba(59, 130, 246, 0.08)' : 'var(--bg-input)',
                                minHeight: '160px',
                            }}
                            onDragOver={handleDragOver}
                            onDragLeave={handleDragLeave}
                            onDrop={handleDrop}
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="video/*,.mp4,.mov,.avi,.webm,.mkv"
                                className="hidden"
                                onChange={handleFileSelect}
                            />
                            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                                <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-3" style={{ background: 'rgba(59, 130, 246, 0.1)' }}>
                                    <svg className="w-6 h-6" style={{ color: '#60A5FA' }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                                    </svg>
                                </div>
                                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                                    Arrastra el vídeo de hoy aquí
                                </p>
                                <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                                    o haz click para seleccionar · MP4, MOV, WebM
                                </p>
                            </div>
                        </div>

                        {/* Archivo seleccionado */}
                        {file && (
                            <div className="flex items-center gap-3 p-3 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--glass-border)' }}>
                                <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(168, 85, 247, 0.1)' }}>
                                    <svg className="w-4 h-4" style={{ color: '#A78BFA' }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                    </svg>
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium truncate" style={{ color: 'var(--text-primary)' }}>{file.name}</p>
                                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{formatFileSize(file.size)}</p>
                                </div>
                                <button onClick={(e) => { e.stopPropagation(); setFile(null) }} className="p-1 rounded-md hover:bg-red-500/10 transition-colors" style={{ color: 'var(--text-muted)' }}>
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>
                        )}

                        <button className="btn-primary w-full justify-center py-3 text-base" disabled={!file || isProcessing} onClick={handleUpload}>
                            {isProcessing ? (
                                <>
                                    <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                    </svg>
                                    Subiendo...
                                </>
                            ) : '🚀 Subir vídeo de hoy'}
                        </button>

                        {processStatus && (
                            <div className="p-4 rounded-xl" style={{
                                background: processStatus === 'error' ? 'rgba(239, 68, 68, 0.08)' : processStatus === 'done' ? 'rgba(16, 185, 129, 0.08)' : 'rgba(59, 130, 246, 0.08)',
                                border: `1px solid ${processStatus === 'error' ? 'rgba(239, 68, 68, 0.2)' : processStatus === 'done' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(59, 130, 246, 0.2)'}`
                            }}>
                                <p className="text-sm" style={{ color: processStatus === 'error' ? '#fca5a5' : processStatus === 'done' ? '#6ee7b7' : '#93c5fd' }}>
                                    {statusMessage}
                                </p>
                            </div>
                        )}

                        {/* Qué mide cada nota */}
                        <div className="p-3 rounded-lg text-xs space-y-1" style={{ background: 'var(--bg-input)', border: '1px solid var(--glass-border)', color: 'var(--text-muted)' }}>
                            <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>Qué mide cada nota</p>
                            {VARIABLES.map(([k, label, desc]) => (
                                <p key={k}><span style={{ color: 'var(--text-primary)' }}>{label}</span>: {desc}</p>
                            ))}
                        </div>
                    </div>

                    {/* Columna derecha: histórico */}
                    <div className="space-y-3">
                        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Histórico</h3>
                        {loadingEntries ? (
                            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Cargando...</p>
                        ) : entries.length === 0 ? (
                            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Aún no hay vídeos. Sube el primero 🎬</p>
                        ) : (
                            <div className="space-y-2 max-h-[720px] overflow-y-auto pr-1">
                                {entries.map((e) => {
                                    const abierto = !!expanded[e.id]
                                    const fb = e.feedback || {}
                                    const estadoReeval = reevaluando[e.id]
                                    const metricasTxt = resumenMetricas(e.metricas)
                                    return (
                                        <div key={e.id} className="p-3 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--glass-border)' }}>
                                            <div className="flex items-start justify-between gap-2 mb-1">
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-2 flex-wrap mb-0.5">
                                                        {e.tipo && (
                                                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: `${TIPO_COLOR[e.tipo] || '#60a5fa'}22`, color: TIPO_COLOR[e.tipo] || '#60a5fa' }}>
                                                                {TIPO_LABEL[e.tipo] || e.tipo}
                                                            </span>
                                                        )}
                                                        {e.estructura && e.estructura !== 'ninguna' && (
                                                            <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ background: 'rgba(255,255,255,0.05)', color: 'var(--text-muted)' }}>
                                                                {ESTRUCTURA_LABEL[e.estructura]}
                                                            </span>
                                                        )}
                                                        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{formatFecha(e.fecha)}</span>
                                                    </div>
                                                    <p className="text-sm font-medium cursor-pointer hover:underline" style={{ color: 'var(--text-primary)' }} onClick={() => abrirDetalle(e)} title="Ver en grande">
                                                        {e.titulo || 'Sin título'}
                                                    </p>
                                                </div>
                                                {e.nota != null && (
                                                    <div className="text-right flex-shrink-0 cursor-pointer" onClick={() => abrirDetalle(e)} title="Ver en grande">
                                                        <p className="text-xl font-bold leading-none" style={{ color: notaColor(e.nota) }}>{fmtNota(e.nota)}</p>
                                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>/10</p>
                                                        {fb.foco && (
                                                            <p className="text-[10px] mt-0.5 whitespace-nowrap" title={fb.foco.titulo} style={{ color: notaColor(fb.foco.nota) }}>foco {fmtNota(fb.foco.nota)}</p>
                                                        )}
                                                    </div>
                                                )}
                                            </div>

                                            {e.resumen && (
                                                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>{e.resumen}</p>
                                            )}

                                            <div className="flex items-center gap-3 mt-2 flex-wrap">
                                                <button onClick={() => abrirDetalle(e)} className="text-xs font-semibold" style={{ color: '#c4b5fd' }}>
                                                    ⤢ Ver en grande
                                                </button>
                                                {e.youtube_url && (
                                                    <a href={e.youtube_url} target="_blank" rel="noopener noreferrer" className="text-xs inline-flex items-center gap-1" style={{ color: '#60a5fa' }}>
                                                        ▶️ YouTube
                                                    </a>
                                                )}
                                                {e.nota != null && (
                                                    <button onClick={() => toggle(e.id)} className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                                        {abierto ? '▾ Ocultar resumen' : '▸ Resumen rápido'}
                                                    </button>
                                                )}
                                                {esquemaV2 && e.nota == null && (
                                                    <button
                                                        onClick={() => reevaluar(e.id)}
                                                        disabled={estadoReeval === 'loading'}
                                                        className="text-xs"
                                                        style={{ color: estadoReeval === 'loading' ? 'var(--text-muted)' : '#fbbf24' }}
                                                    >
                                                        {estadoReeval === 'loading' ? '⏳ Evaluando (unos 30 s)...' : '✨ Evaluar ahora'}
                                                    </button>
                                                )}
                                                {estadoReeval && estadoReeval.startsWith('error') && (
                                                    <span className="text-xs" style={{ color: '#fca5a5' }}>{estadoReeval}</span>
                                                )}
                                            </div>

                                            {abierto && e.nota != null && (
                                                <div className="mt-3 pt-3 space-y-3" style={{ borderTop: '1px solid var(--glass-border)' }}>
                                                    <div className="grid grid-cols-5 gap-2">
                                                        {VARIABLES.map(([k, label, desc]) => {
                                                            const v = e.notas?.[k]
                                                            return (
                                                                <div key={k} title={desc}>
                                                                    <div className="flex items-center justify-between mb-1">
                                                                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{label}</span>
                                                                        <span className="text-[10px] font-semibold" style={{ color: notaColor(v) }}>{fmtNota(v)}</span>
                                                                    </div>
                                                                    <Barra valor={v} />
                                                                </div>
                                                            )
                                                        })}
                                                    </div>
                                                    {Array.isArray(fb.pautas) && fb.pautas.length > 0 && (
                                                        <ol className="space-y-1">
                                                            {fb.pautas.map((p, i) => (
                                                                <li key={i} className="text-xs leading-relaxed flex gap-2" style={{ color: 'var(--text-primary)' }}>
                                                                    <span className="font-bold flex-shrink-0" style={{ color: '#a78bfa' }}>{i + 1}.</span>
                                                                    <span>{p}</span>
                                                                </li>
                                                            ))}
                                                        </ol>
                                                    )}
                                                    {metricasTxt && (
                                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{metricasTxt}</p>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )
                                })}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* ===== Vista en grande ===== */}
            {detalle && (() => {
                const e = detalle
                const fb = e.feedback || {}
                const an = fb.analisis || {}
                const errores = Array.isArray(fb.errores) ? fb.errores : []
                const tieneDetalle = Object.values(an).some(Boolean) || errores.length > 0
                const estadoReeval = reevaluando[e.id]
                const metricasTxt = resumenMetricas(e.metricas)
                const det = e.metricas?.muletillas_detalle || {}
                return (
                    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 md:p-8" style={{ background: 'rgba(0,0,0,0.85)' }} onClick={cerrarDetalle}>
                        <div className="w-full max-w-5xl p-6 md:p-8 space-y-6 my-4 rounded-2xl" style={{ background: 'var(--bg-dropdown)', border: '1px solid var(--glass-border)', boxShadow: '0 24px 80px rgba(0,0,0,0.7)' }} onClick={(ev) => ev.stopPropagation()}>
                            {/* Cabecera */}
                            <div className="flex items-start justify-between gap-4">
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap mb-1">
                                        {e.tipo && (
                                            <span className="text-xs font-semibold px-2 py-0.5 rounded" style={{ background: `${TIPO_COLOR[e.tipo] || '#60a5fa'}22`, color: TIPO_COLOR[e.tipo] || '#60a5fa' }}>
                                                {TIPO_LABEL[e.tipo] || e.tipo}
                                            </span>
                                        )}
                                        {e.estructura && (
                                            <span className="text-xs px-2 py-0.5 rounded" style={{ background: 'rgba(255,255,255,0.05)', color: 'var(--text-muted)' }}>
                                                {ESTRUCTURA_LABEL[e.estructura] || e.estructura}
                                            </span>
                                        )}
                                        <span className="text-sm" style={{ color: 'var(--text-muted)' }}>{formatFecha(e.fecha)}</span>
                                        {e.youtube_url && (
                                            <a href={e.youtube_url} target="_blank" rel="noopener noreferrer" className="text-sm" style={{ color: '#60a5fa' }}>▶️ YouTube</a>
                                        )}
                                    </div>
                                    <h2 className="text-2xl font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>{e.titulo || 'Sin título'}</h2>
                                    {e.tema && <p className="text-sm mt-1" style={{ color: '#c4b5fd' }}>Idea: {e.tema}</p>}
                                    {e.resumen && <p className="text-sm mt-2 leading-relaxed" style={{ color: 'var(--text-muted)' }}>{e.resumen}</p>}
                                </div>
                                <div className="flex items-start gap-4 flex-shrink-0">
                                    {e.nota != null && (
                                        <div className="text-right">
                                            <p className="text-5xl font-bold leading-none" style={{ color: notaColor(e.nota) }}>{fmtNota(e.nota)}</p>
                                            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>sobre 10</p>
                                        </div>
                                    )}
                                    <button onClick={cerrarDetalle} className="p-2 rounded-lg hover:bg-white/10 transition-colors" style={{ color: 'var(--text-muted)' }} title="Cerrar (Esc)">
                                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                                    </button>
                                </div>
                            </div>

                            {e.nota == null ? (
                                <div className="p-4 rounded-xl text-sm" style={{ background: 'rgba(251, 191, 36, 0.08)', border: '1px solid rgba(251, 191, 36, 0.25)', color: '#fcd34d' }}>
                                    Este vídeo aún no está evaluado.{' '}
                                    <button onClick={() => reevaluar(e.id)} disabled={estadoReeval === 'loading'} className="underline font-semibold">
                                        {estadoReeval === 'loading' ? 'Evaluando (unos 30 s)...' : 'Evaluar ahora'}
                                    </button>
                                    {estadoReeval && estadoReeval.startsWith('error') && <span className="ml-2" style={{ color: '#fca5a5' }}>{estadoReeval}</span>}
                                </div>
                            ) : (
                                <>
                                    {!tieneDetalle && (
                                        <div className="p-3 rounded-xl text-sm flex items-center gap-3 flex-wrap" style={{ background: 'rgba(96, 165, 250, 0.08)', border: '1px solid rgba(96, 165, 250, 0.25)', color: '#93c5fd' }}>
                                            <span>Esta evaluación es de la versión básica (sin análisis por nota ni errores concretos).</span>
                                            <button onClick={() => reevaluar(e.id)} disabled={estadoReeval === 'loading'} className="underline font-semibold">
                                                {estadoReeval === 'loading' ? 'Reevaluando (unos 30 s)...' : 'Reevaluar con análisis detallado'}
                                            </button>
                                            {estadoReeval && estadoReeval.startsWith('error') && <span style={{ color: '#fca5a5' }}>{estadoReeval}</span>}
                                        </div>
                                    )}

                                    {/* Las cinco notas con explicación */}
                                    <section>
                                        <h3 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>Las cinco notas</h3>
                                        <div className="space-y-3">
                                            {VARIABLES.map(([k, label, desc]) => {
                                                const v = e.notas?.[k]
                                                return (
                                                    <div key={k} className="grid grid-cols-1 md:grid-cols-[180px_1fr] gap-2 md:gap-4 items-start p-3 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--glass-border)' }}>
                                                        <div>
                                                            <div className="flex items-center justify-between mb-1">
                                                                <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{label}</span>
                                                                <span className="text-lg font-bold" style={{ color: notaColor(v) }}>{fmtNota(v)}</span>
                                                            </div>
                                                            <Barra valor={v} />
                                                            <p className="text-[11px] mt-1.5 leading-snug" style={{ color: 'var(--text-muted)' }}>{desc}</p>
                                                        </div>
                                                        <p className="text-sm leading-relaxed" style={{ color: an[k] ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                                                            {an[k] || 'Sin análisis detallado en esta evaluación.'}
                                                        </p>
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    </section>

                                    {/* Foco de la semana en este vídeo */}
                                    {fb.foco && (
                                        <section className="p-4 rounded-xl flex items-start justify-between gap-4" style={{ background: 'rgba(167, 139, 250, 0.08)', border: '1px solid rgba(167, 139, 250, 0.25)' }}>
                                            <div className="min-w-0 flex-1">
                                                <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: '#c4b5fd' }}>Foco de la semana</p>
                                                <p className="text-base font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>{fb.foco.titulo}</p>
                                                {fb.foco.comentario && <p className="text-sm mt-1 leading-relaxed" style={{ color: 'var(--text-muted)' }}>{fb.foco.comentario}</p>}
                                            </div>
                                            <div className="text-right flex-shrink-0">
                                                <p className="text-3xl font-bold leading-none" style={{ color: notaColor(fb.foco.nota) }}>{fmtNota(fb.foco.nota)}</p>
                                                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>cumplimiento</p>
                                            </div>
                                        </section>
                                    )}

                                    {/* Errores concretos */}
                                    {errores.length > 0 && (
                                        <section>
                                            <h3 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-primary)' }}>Errores concretos, del más grave al más leve</h3>
                                            <div className="space-y-2">
                                                {errores.map((er, i) => (
                                                    <div key={i} className="p-3 rounded-lg space-y-1.5" style={{ background: 'var(--bg-input)', border: '1px solid var(--glass-border)' }}>
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: 'rgba(248, 113, 113, 0.12)', color: '#fca5a5' }}>{ERROR_LABEL[er.tipo] || 'Otro'}</span>
                                                            {er.cita && <span className="text-sm italic" style={{ color: 'var(--text-muted)' }}>“{er.cita}”</span>}
                                                        </div>
                                                        {er.problema && <p className="text-sm" style={{ color: 'var(--text-primary)' }}>{er.problema}</p>}
                                                        {er.mejor && (
                                                            <p className="text-sm leading-relaxed" style={{ color: '#6ee7b7' }}>
                                                                <span className="font-semibold">Mejor así:</span> “{er.mejor}”
                                                            </p>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </section>
                                    )}

                                    {/* Pautas */}
                                    {Array.isArray(fb.pautas) && fb.pautas.length > 0 && (
                                        <section className="p-4 rounded-xl" style={{ background: 'rgba(167, 139, 250, 0.08)', border: '1px solid rgba(167, 139, 250, 0.2)' }}>
                                            <h3 className="text-sm font-semibold mb-2" style={{ color: '#c4b5fd' }}>Para el próximo vídeo</h3>
                                            <ol className="space-y-2">
                                                {fb.pautas.map((p, i) => (
                                                    <li key={i} className="text-sm leading-relaxed flex gap-3" style={{ color: 'var(--text-primary)' }}>
                                                        <span className="font-bold flex-shrink-0 text-lg leading-none" style={{ color: '#a78bfa' }}>{i + 1}</span>
                                                        <span>{p}</span>
                                                    </li>
                                                ))}
                                            </ol>
                                        </section>
                                    )}

                                    {/* Cómo debería haber sonado */}
                                    {(fb.apertura_alternativa || fb.version_corta) && (
                                        <section className="space-y-3">
                                            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Cómo debería haber sonado</h3>
                                            {fb.apertura_alternativa && (
                                                <div className="p-3 rounded-lg" style={{ background: 'rgba(52, 211, 153, 0.06)', border: '1px solid rgba(52, 211, 153, 0.15)' }}>
                                                    <p className="text-[11px] font-semibold mb-1" style={{ color: '#6ee7b7' }}>La apertura</p>
                                                    <p className="text-sm italic leading-relaxed" style={{ color: 'var(--text-primary)' }}>“{fb.apertura_alternativa}”</p>
                                                </div>
                                            )}
                                            {fb.version_corta && (
                                                <div className="p-3 rounded-lg" style={{ background: 'rgba(52, 211, 153, 0.06)', border: '1px solid rgba(52, 211, 153, 0.15)' }}>
                                                    <p className="text-[11px] font-semibold mb-1" style={{ color: '#6ee7b7' }}>El vídeo entero en cinco frases</p>
                                                    <p className="text-sm italic leading-relaxed" style={{ color: 'var(--text-primary)' }}>“{fb.version_corta}”</p>
                                                </div>
                                            )}
                                        </section>
                                    )}

                                    {(fb.mejor_frase || fb.evolucion) && (
                                        <section className="space-y-1.5">
                                            {fb.mejor_frase && (
                                                <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                                                    <span style={{ color: 'var(--text-primary)' }}>Tu mejor frase:</span> “{fb.mejor_frase}”
                                                </p>
                                            )}
                                            {fb.evolucion && (
                                                <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                                                    <span style={{ color: 'var(--text-primary)' }}>Evolución:</span> {fb.evolucion}
                                                </p>
                                            )}
                                        </section>
                                    )}

                                    {/* Métricas */}
                                    {metricasTxt && (
                                        <section>
                                            <h3 className="text-sm font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>Métricas</h3>
                                            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{metricasTxt}</p>
                                            {Object.keys(det).length > 0 && (
                                                <div className="flex flex-wrap gap-1.5 mt-2">
                                                    {Object.entries(det).map(([k, v]) => (
                                                        <span key={k} className="text-xs px-2 py-0.5 rounded" style={{ background: 'rgba(248, 113, 113, 0.12)', color: '#fca5a5' }}>{k} ×{v}</span>
                                                    ))}
                                                </div>
                                            )}
                                        </section>
                                    )}
                                </>
                            )}

                            {/* Transcripción con muletillas resaltadas */}
                            <section>
                                <h3 className="text-sm font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>
                                    Transcripción <span className="font-normal text-xs" style={{ color: 'var(--text-muted)' }}>(muletillas resaltadas)</span>
                                </h3>
                                {transcripcion == null ? (
                                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Cargando...</p>
                                ) : (
                                    <p className="text-sm leading-relaxed whitespace-pre-wrap p-3 rounded-lg" style={{ background: 'var(--bg-input)', border: '1px solid var(--glass-border)', color: 'var(--text-primary)' }}>
                                        {resaltarMuletillas(transcripcion)}
                                    </p>
                                )}
                            </section>
                        </div>
                    </div>
                )
            })()}
        </div>
    )
}
