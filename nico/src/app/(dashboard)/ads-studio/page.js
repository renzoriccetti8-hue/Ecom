'use client'

// Ads Studio — Generador de Briefs
// Sube vídeos de competencia, selecciona producto y genera scripts + audio automáticamente
import { useState, useEffect, useRef, useCallback } from 'react'
import { createClient } from '@/lib/supabase'
import Link from 'next/link'

// Voces disponibles para el voice-over (ElevenLabs). Añadir aquí nuevas voces.
const VOCES = [
    { id: '0DbdtYLCBNXu5kTov3VH', nombre: 'Chica UGC 1 Aurea' },
    { id: 'FdmZmTiSL8xRaRwe5Wkx', nombre: 'UGC Morena Española' },
    { id: 'aTbJG0ZdQTT0lXCvJJWc', nombre: 'Diana López' },
    { id: 'dNjJKg63Fr5AXwIdkATa', nombre: 'Cristina (joven)' },
    { id: 'f18RlRJGEw0TaGYwmk8B', nombre: 'Alba (joven)' },
    { id: 'T4Au24Lt2uWk24Qra0No', nombre: 'Molete (madura)' },
]

export default function AdsStudioPage() {
    const supabase = createClient()
    const [productos, setProductos] = useState([])
    const [selectedProducto, setSelectedProducto] = useState(null)
    const [files, setFiles] = useState([])
    const [modo, setModo] = useState('brief') // 'brief' = guion nuevo para el editor; 'doblaje' = doblar el vídeo tal cual (traducción fiel + voz + mux)
    const [idiomaDub, setIdiomaDub] = useState('es') // idioma del doblaje: 'es' castellano | 'pt' portugués de Portugal
    const [acortar, setAcortar] = useState(false) // true = aplicar límite 1:30 (para el editor); false = respetar longitud del original
    const [voiceId, setVoiceId] = useState('') // voz seleccionada; por defecto la del producto
    const [voces, setVoces] = useState(VOCES) // catálogo de voces (de Supabase; VOCES es fallback)
    const [isDragging, setIsDragging] = useState(false)
    const [isProcessing, setIsProcessing] = useState(false)
    const [processStatus, setProcessStatus] = useState(null) // null | 'sending' | 'processing' | 'done' | 'error'
    const [statusMessage, setStatusMessage] = useState('')
    const [recentBriefs, setRecentBriefs] = useState([])
    const [productColorMap, setProductColorMap] = useState({})
    const fileInputRef = useRef(null)
    const voiceInitRef = useRef(false)

    // Cargar productos activos
    useEffect(() => {
        async function loadProductos() {
            const { data } = await supabase
                .from('ads_productos_config')
                .select('*')
                .eq('activo', true)
                .order('producto')
            if (data && data.length > 0) {
                setProductos(data)
                // Recordar último producto seleccionado
                const saved = localStorage.getItem('ads-studio-producto')
                const found = saved ? data.find(p => String(p.id) === saved) : null
                setSelectedProducto(found ? found.id : data[0].id)
            }
        }
        loadProductos()
    }, [])

    // Voz: al cargar restaura la última usada; al cambiar de producto, la del producto
    useEffect(() => {
        if (!productos.length) return
        if (!voiceInitRef.current) {
            voiceInitRef.current = true
            const savedVoice = localStorage.getItem('ads-studio-voice')
            if (savedVoice) { setVoiceId(savedVoice); return }
        }
        const prod = productos.find(p => p.id === selectedProducto)
        if (prod?.voice_id) setVoiceId(prod.voice_id)
    }, [selectedProducto, productos])

    // Persistir la voz y restaurar la casilla "Acortar" y el modo entre recargas
    useEffect(() => { if (voiceId) localStorage.setItem('ads-studio-voice', voiceId) }, [voiceId])
    useEffect(() => {
        const a = localStorage.getItem('ads-studio-acortar')
        if (a !== null) setAcortar(a === 'true')
        const m = localStorage.getItem('ads-studio-modo')
        if (m === 'brief' || m === 'doblaje') setModo(m)
        const idm = localStorage.getItem('ads-studio-dub-idioma')
        if (idm === 'es' || idm === 'pt') setIdiomaDub(idm)
    }, [])

    // Cargar catálogo de voces (fallback a VOCES si la tabla aún no existe)
    useEffect(() => {
        async function loadVoces() {
            const { data } = await supabase
                .from('ads_voces')
                .select('voice_id, nombre, orden, activo')
                .eq('activo', true)
                .order('orden')
            if (data && data.length > 0) {
                setVoces(data.map(v => ({ id: v.voice_id, nombre: v.nombre })))
            }
        }
        loadVoces()
    }, [])

    // Cargar colores de productos desde la tabla principal
    useEffect(() => {
        async function loadColors() {
            const { data } = await supabase
                .from('productos')
                .select('slug, color, nombre')
            if (data) {
                const map = {}
                data.forEach(p => {
                    if (p.slug) map[p.slug] = p.color || '#60a5fa'
                    if (p.nombre) map[p.nombre.toLowerCase()] = p.color || '#60a5fa'
                })
                setProductColorMap(map)
            }
        }
        loadColors()
    }, [])

    // Cargar últimos 5 briefs
    useEffect(() => {
        async function loadRecent() {
            const { data } = await supabase
                .from('briefs_ads')
                .select('*')
                .order('created_at', { ascending: false })
                .limit(5)
            if (data) setRecentBriefs(data)
        }
        loadRecent()
    }, [processStatus])

    // Drag & Drop handlers
    const handleDragOver = useCallback((e) => {
        e.preventDefault()
        setIsDragging(true)
    }, [])

    const handleDragLeave = useCallback((e) => {
        e.preventDefault()
        setIsDragging(false)
    }, [])

    const handleDrop = useCallback((e) => {
        e.preventDefault()
        setIsDragging(false)
        const droppedFiles = Array.from(e.dataTransfer.files).filter(f =>
            f.type.startsWith('video/') || f.name.match(/\.(mp4|mov|avi|webm|mkv)$/i)
        )
        if (droppedFiles.length > 0) {
            setFiles(prev => [...prev, ...droppedFiles])
        }
    }, [])

    const handleFileSelect = (e) => {
        const selectedFiles = Array.from(e.target.files)
        setFiles(prev => [...prev, ...selectedFiles])
    }

    const removeFile = (index) => {
        setFiles(prev => prev.filter((_, i) => i !== index))
    }

    const formatFileSize = (bytes) => {
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    }

    // Enviar directamente al webhook de n8n (sin almacenar en servidor)
    const N8N_WEBHOOK_URL = 'https://TU-N8N.example.com/webhook/ads-studio-upload'
    const N8N_WEBHOOK_DUB_URL = 'https://TU-N8N.example.com/webhook/ads-studio-dub'

    const handleGenerate = async () => {
        if (!selectedProducto || files.length === 0) return

        setIsProcessing(true)
        setProcessStatus('sending')
        setStatusMessage('Subiendo vídeos...')

        try {
            const producto = productos.find(p => p.id === selectedProducto)
            let successCount = 0

            for (let i = 0; i < files.length; i++) {
                const file = files[i]
                setStatusMessage(`Enviando vídeo ${i + 1} de ${files.length}: ${file.name}`)

                // Enviar directamente a n8n webhook (sin pasar por Supabase Storage)
                const formData = new FormData()
                formData.append('file', file)
                formData.append('producto_id', producto.id)
                formData.append('producto', producto.producto)
                formData.append('file_name', file.name)
                formData.append('acortar', acortar ? 'true' : 'false')
                formData.append('voice_id', voiceId)
                if (modo === 'doblaje') formData.append('idioma', idiomaDub)

                const response = await fetch(modo === 'doblaje' ? N8N_WEBHOOK_DUB_URL : N8N_WEBHOOK_URL, {
                    method: 'POST',
                    body: formData,
                })

                if (!response.ok) {
                    const errorText = await response.text().catch(() => 'Error desconocido')
                    throw new Error(`Error enviando ${file.name}: ${errorText}`)
                }

                successCount++
                setProcessStatus('processing')
                setStatusMessage(`Vídeo ${i + 1} de ${files.length} enviado correctamente`)
            }

            setProcessStatus('done')
            setStatusMessage(modo === 'doblaje'
                ? `${successCount} vídeo(s) enviado(s). En unos minutos el vídeo doblado aparecerá en su carpeta de Drive y en el Historial.`
                : `${successCount} vídeo(s) enviado(s) a n8n. Se procesarán automáticamente y el brief aparecerá en Drive.`)
            setFiles([])

        } catch (err) {
            console.error(err)
            setProcessStatus('error')
            setStatusMessage(`Error: ${err.message}`)
        } finally {
            setIsProcessing(false)
        }
    }

    const selectedProduct = productos.find(p => p.id === selectedProducto) || productos[0]

    // Asegura que la voz seleccionada siempre aparezca como opción aunque no esté en la lista curada
    const vocesOpts = (!voiceId || voces.some(v => v.id === voiceId))
        ? voces
        : [{ id: voiceId, nombre: 'Voz del producto' }, ...voces]

    // Resolver color dinámicamente desde la tabla productos
    const getProductColor = (name) => {
        const n = (name || '').toLowerCase()
        // Buscar match por slug en el mapa de colores
        let hex = '#60a5fa' // fallback azul
        for (const [key, color] of Object.entries(productColorMap)) {
            if (n.includes(key)) { hex = color; break }
        }
        // Convertir hex a rgba
        const r = parseInt(hex.slice(1,3), 16)
        const g = parseInt(hex.slice(3,5), 16)
        const b = parseInt(hex.slice(5,7), 16)
        return { bg: `rgba(${r}, ${g}, ${b}, 0.12)`, border: `rgba(${r}, ${g}, ${b}, 0.25)`, text: hex }
    }

    const selectedColor = selectedProduct ? getProductColor(selectedProduct.producto) : null

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>
                        🎬 Ads Studio
                    </h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                        Sube vídeos de la competencia → genera scripts + audio automáticamente
                    </p>
                </div>
                <div className="flex gap-2">
                    <Link href="/ads-studio/productos" className="btn-secondary text-sm">
                        ⚙️ Productos
                    </Link>
                    <Link href="/ads-studio/voces" className="btn-secondary text-sm">
                        🎙️ Voces
                    </Link>
                    <Link href="/ads-studio/historial" className="btn-secondary text-sm">
                        📋 Historial
                    </Link>
                </div>
            </div>

            {/* Main Card */}
            <div className="card p-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Columna izquierda: Selector + Upload */}
                    <div className="space-y-5">
                        {/* Selector de modo: brief nuevo vs doblaje fiel */}
                        <div>
                            <label className="form-label">Modo</label>
                            <div className="grid grid-cols-2 gap-2">
                                {[
                                    { id: 'brief', icon: '🧠', titulo: 'Brief nuevo', desc: 'Guion adaptado + audio para que el editor monte un vídeo nuevo' },
                                    { id: 'doblaje', icon: '🎙️', titulo: 'Doblaje fiel', desc: 'Traduce el guion tal cual al castellano, cambia las marcas y devuelve el MISMO vídeo ya doblado' },
                                ].map(m => (
                                    <button key={m.id} type="button"
                                        onClick={() => { setModo(m.id); localStorage.setItem('ads-studio-modo', m.id) }}
                                        className="p-3 rounded-xl text-left transition-all cursor-pointer"
                                        style={{
                                            background: modo === m.id ? 'rgba(59, 130, 246, 0.12)' : 'var(--bg-input)',
                                            border: `1px solid ${modo === m.id ? 'rgba(59, 130, 246, 0.45)' : 'var(--glass-border)'}`,
                                        }}>
                                        <span className="text-sm font-semibold block" style={{ color: modo === m.id ? '#93c5fd' : 'var(--text-primary)' }}>
                                            {m.icon} {m.titulo}
                                        </span>
                                        <span className="text-xs block mt-1 leading-snug" style={{ color: 'var(--text-muted)' }}>
                                            {m.desc}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Idioma del doblaje (solo modo doblaje) */}
                        {modo === 'doblaje' && (
                            <div>
                                <label className="form-label">Idioma del doblaje</label>
                                <div className="grid grid-cols-2 gap-2">
                                    {[
                                        { id: 'es', label: '🇪🇸 Castellano', desc: 'Español de España' },
                                        { id: 'pt', label: '🇵🇹 Português', desc: 'Portugués de Portugal (no brasileño)' },
                                    ].map(l => (
                                        <button key={l.id} type="button"
                                            onClick={() => { setIdiomaDub(l.id); localStorage.setItem('ads-studio-dub-idioma', l.id) }}
                                            className="p-2.5 rounded-xl text-left transition-all cursor-pointer"
                                            style={{
                                                background: idiomaDub === l.id ? 'rgba(16, 185, 129, 0.12)' : 'var(--bg-input)',
                                                border: `1px solid ${idiomaDub === l.id ? 'rgba(16, 185, 129, 0.45)' : 'var(--glass-border)'}`,
                                            }}>
                                            <span className="text-sm font-semibold block" style={{ color: idiomaDub === l.id ? '#6ee7b7' : 'var(--text-primary)' }}>
                                                {l.label}
                                            </span>
                                            <span className="text-xs block mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                                {l.desc}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                                <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                                    La carpeta de Drive incluye el vídeo doblado, el audio suelto (para CapCut), el guion y el original.
                                </p>
                            </div>
                        )}

                        {/* Selector de producto */}
                        <div>
                            <label className="form-label flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full" style={{ background: selectedColor?.text || '#60a5fa' }} />
                                Producto
                            </label>
                            <select
                                className="form-select"
                                value={selectedProducto}
                                onChange={(e) => {
                                    const val = e.target.value
                                    const found = productos.find(p => String(p.id) === val)
                                    if (found) {
                                        setSelectedProducto(found.id)
                                        localStorage.setItem('ads-studio-producto', String(found.id))
                                    }
                                }}
                            >
                                {productos.map(p => (
                                    <option key={p.id} value={p.id}>
                                        {p.producto}
                                    </option>
                                ))}
                            </select>
                            {selectedProduct && selectedProduct.descripcion_producto && (
                                <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                                    {selectedProduct.descripcion_producto}
                                </p>
                            )}
                        </div>

                        {/* Selector de voz */}
                        <div>
                            <label className="form-label">Voz (voice-over)</label>
                            <select
                                className="form-select"
                                value={voiceId}
                                onChange={(e) => setVoiceId(e.target.value)}
                            >
                                {vocesOpts.map(v => (
                                    <option key={v.id} value={v.id}>{v.nombre}</option>
                                ))}
                            </select>
                            <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                                Por defecto la voz del producto. Cámbiala para usar otra en este envío.
                            </p>
                        </div>

                        {/* Zona de upload */}
                        <div>
                            <label className="form-label">Vídeos de referencia</label>
                            <div
                                className="relative rounded-xl border-2 border-dashed transition-all duration-200 cursor-pointer"
                                style={{
                                    borderColor: isDragging ? '#3B82F6' : 'var(--glass-border)',
                                    background: isDragging ? 'rgba(59, 130, 246, 0.08)' : 'var(--bg-input)',
                                    minHeight: '180px',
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
                                    multiple
                                    className="hidden"
                                    onChange={handleFileSelect}
                                />
                                <div className="absolute inset-0 flex flex-col items-center justify-center p-6">
                                    <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-3"
                                        style={{ background: 'rgba(59, 130, 246, 0.1)' }}>
                                        <svg className="w-6 h-6" style={{ color: '#60A5FA' }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                                                d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                                        </svg>
                                    </div>
                                    <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                                        Arrastra vídeos aquí
                                    </p>
                                    <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                                        o haz click para seleccionar · MP4, MOV, AVI, WebM
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Lista de archivos seleccionados */}
                        {files.length > 0 && (
                            <div className="space-y-2">
                                {files.map((file, i) => (
                                    <div key={i} className="flex items-center gap-3 p-3 rounded-lg"
                                        style={{ background: 'var(--bg-input)', border: '1px solid var(--glass-border)' }}>
                                        <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                                            style={{ background: 'rgba(168, 85, 247, 0.1)' }}>
                                            <svg className="w-4 h-4" style={{ color: '#A78BFA' }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                                                    d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                            </svg>
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                                {file.name}
                                            </p>
                                            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                                {formatFileSize(file.size)}
                                            </p>
                                        </div>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); removeFile(i) }}
                                            className="p-1 rounded-md hover:bg-red-500/10 transition-colors"
                                            style={{ color: 'var(--text-muted)' }}
                                        >
                                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                            </svg>
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}

                        {/* Opción: acortar a 1:30 (solo en modo brief; el doblaje respeta siempre la duración del original) */}
                        {modo === 'brief' && (
                        <label className="flex items-start gap-3 p-3 rounded-lg cursor-pointer"
                            style={{ background: 'var(--bg-input)', border: '1px solid var(--glass-border)' }}>
                            <input
                                type="checkbox"
                                checked={acortar}
                                onChange={(e) => { setAcortar(e.target.checked); localStorage.setItem('ads-studio-acortar', String(e.target.checked)) }}
                                className="mt-0.5 w-4 h-4 cursor-pointer"
                                style={{ accentColor: '#3B82F6' }}
                            />
                            <span>
                                <span className="text-sm font-medium block" style={{ color: 'var(--text-primary)' }}>
                                    Acortar a 1:30 máx.
                                </span>
                                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                    Recorta el guion para el editor (evita el coste doble al llegar a 1:30). Si lo dejas sin marcar, el guion mantiene la longitud del vídeo original.
                                </span>
                            </span>
                        </label>
                        )}

                        {/* Botón generar */}
                        <button
                            className="btn-primary w-full justify-center py-3 text-base"
                            disabled={files.length === 0 || !selectedProducto || isProcessing}
                            onClick={handleGenerate}
                        >
                            {isProcessing ? (
                                <>
                                    <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                    </svg>
                                    Procesando...
                                </>
                            ) : modo === 'doblaje' ? (
                                <>
                                    🎙️ Doblar Vídeo{files.length > 1 ? 's' : ''} {idiomaDub === 'pt' ? 'en Português 🇵🇹' : 'en Castellano 🇪🇸'}
                                    {files.length > 0 && ` (${files.length} vídeo${files.length > 1 ? 's' : ''})`}
                                </>
                            ) : (
                                <>
                                    🚀 Generar Brief{files.length > 1 ? 's' : ''}
                                    {files.length > 0 && ` (${files.length} vídeo${files.length > 1 ? 's' : ''})`}
                                </>
                            )}
                        </button>

                        {/* Estado del proceso */}
                        {processStatus && (
                            <div className="p-4 rounded-xl" style={{
                                background: processStatus === 'error' ? 'rgba(239, 68, 68, 0.08)' :
                                    processStatus === 'done' ? 'rgba(16, 185, 129, 0.08)' :
                                        'rgba(59, 130, 246, 0.08)',
                                border: `1px solid ${processStatus === 'error' ? 'rgba(239, 68, 68, 0.2)' :
                                    processStatus === 'done' ? 'rgba(16, 185, 129, 0.2)' :
                                        'rgba(59, 130, 246, 0.2)'}`
                            }}>
                                <p className="text-sm" style={{
                                    color: processStatus === 'error' ? '#fca5a5' :
                                        processStatus === 'done' ? '#6ee7b7' : '#93c5fd'
                                }}>
                                    {processStatus === 'sending' && '📤 '}
                                    {processStatus === 'processing' && '⚙️ '}
                                    {processStatus === 'done' && '✅ '}
                                    {processStatus === 'error' && '❌ '}
                                    {statusMessage}
                                </p>
                            </div>
                        )}
                    </div>

                    {/* Columna derecha: Info del producto + últimos briefs */}
                    <div className="space-y-5">
                        {/* Info del producto seleccionado */}
                        {selectedProduct && (
                            <div className="p-4 rounded-xl" style={{
                                background: 'rgba(255, 255, 255, 0.03)',
                                border: '1px solid var(--glass-border)'
                            }}>
                                <h3 className="text-sm font-semibold mb-3 flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                                    <span className="w-2 h-2 rounded-full" style={{ background: selectedColor?.text || '#60a5fa' }} />
                                    {selectedProduct.producto}
                                </h3>
                                {selectedProduct.descripcion_producto && (
                                    <p className="text-xs mb-3 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                                        {selectedProduct.descripcion_producto}
                                    </p>
                                )}

                            </div>
                        )}

                        {/* Últimos briefs generados */}
                        <div>
                            <div className="flex items-center justify-between mb-3">
                                <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                                    Últimos briefs
                                </h3>
                                <Link href="/ads-studio/historial" className="text-xs" style={{ color: '#60a5fa' }}>
                                    Ver todos →
                                </Link>
                            </div>
                            {recentBriefs.length === 0 ? (
                                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                                    Aún no hay briefs generados
                                </p>
                            ) : (
                                <div className="space-y-2">
                                    {recentBriefs.map((brief) => {
                                        const bColor = getProductColor(brief.producto)
                                        return (
                                        <div key={brief.id} className="flex items-center gap-3 p-3 rounded-lg transition-colors"
                                            style={{ background: 'var(--bg-input)', border: '1px solid var(--glass-border)' }}>
                                            <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                                                style={{ background: bColor.bg, border: `1px solid ${bColor.border}` }}>
                                                <span className="text-xs font-bold" style={{ color: bColor.text }}>#{String(brief.batch_number).padStart(3, '0')}</span>
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                                    {brief.angulo_nombre || 'Sin ángulo'}
                                                </p>
                                                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                                                    {brief.producto} · {brief.duracion_estimada ? `~${brief.duracion_estimada}s` : ''}
                                                </p>
                                            </div>
                                            <div className="flex gap-1">
                                                {brief.drive_folder_url && (
                                                    <a href={brief.drive_folder_url} target="_blank" rel="noopener noreferrer"
                                                        className="p-1.5 rounded-md transition-colors" title="Abrir carpeta"
                                                        style={{ color: 'var(--text-muted)' }}
                                                        onMouseEnter={e => e.currentTarget.style.color = '#60a5fa'}
                                                        onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}>
                                                        📁
                                                    </a>
                                                )}
                                            </div>
                                        </div>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}
