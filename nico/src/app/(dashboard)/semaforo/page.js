'use client'

// Página Semáforo — Panel de decisión de pedidos con datos de Beeping + Codify
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { createClient } from '@/lib/supabase'

// URL de seguimiento según courier: MRW lleva letras en el tracking (04308I...),
// Correos Express es solo dígitos
const trackingUrl = (t) =>
    /^\d+$/.test(String(t || ''))
        ? `https://s.correosexpress.com/SeguimientoSinCP/search?n=${t}`
        : `https://www.mrw.es/seguimiento_envios/MRW_resultados_consultas.asp?modo=nacional&envio=${t}`

const courierLabel = (t) =>
    /^\d+$/.test(String(t || '')) ? 'Correos Express' : 'MRW'

const fmtDate = (iso) => {
    if (!iso) return '—'
    const d = new Date(iso)
    const dd = String(d.getDate()).padStart(2, '0')
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const hh = String(d.getHours()).padStart(2, '0')
    const min = String(d.getMinutes()).padStart(2, '0')
    return `${dd}/${mm}, ${hh}:${min}`
}

// Acorta nombres de producto: "2 x Bálsamo Antiojeras" → "2x Antiojeras"
const fmtProduct = (raw) => {
    if (!raw) return '—'
    // Mapeo de keywords a nombres cortos
    const KEYWORDS = [
        [/antiojeras/i, 'Antiojeras'],
        [/antiarrugas/i, 'Antiarrugas'],
        [/melasma/i, 'Melasma'],
        [/maquillaje/i, 'Maquillaje'],
        [/anti[\s-]?ojeras/i, 'Antiojeras'],
        [/anti[\s-]?arrugas/i, 'Antiarrugas'],
    ]
    // Puede tener múltiples productos separados por coma o +
    const parts = raw.split(/[,+]/).map(part => {
        const trimmed = part.trim()
        // Extraer cantidad: "2 x ..." o "2x ..."
        const qtyMatch = trimmed.match(/^(\d+)\s*x\s*/i)
        const qty = qtyMatch ? qtyMatch[1] : '1'
        const rest = qtyMatch ? trimmed.slice(qtyMatch[0].length) : trimmed
        // Buscar keyword conocido
        for (const [regex, label] of KEYWORDS) {
            if (regex.test(rest)) return `${qty}x ${label}`
        }
        // Fallback: acortar a primera palabra significativa después de "Aurea Lab" / "Bálsamo"
        const cleaned = rest.replace(/^(Aurea\s+Lab\s+|Bálsamo\s+)/i, '').trim()
        return `${qty}x ${cleaned.length > 15 ? cleaned.slice(0, 15) + '…' : cleaned}`
    })
    return parts.join(', ')
}

// Formatea "lunes por la tarde" → "Lunes (14-19h)"
const fmtFranja = (raw) => {
    if (!raw) return null
    const FRANJAS = { 'mañana': '9-14h', 'tarde': '14-19h', 'mediodía': '12-15h', 'noche': '19-22h' }
    const DIAS = { 'lunes': 'Lunes', 'martes': 'Martes', 'miércoles': 'Miércoles', 'jueves': 'Jueves', 'viernes': 'Viernes', 'sábado': 'Sábado', 'domingo': 'Domingo', 'mañana': 'Mañana', 'hoy': 'Hoy' }
    const lower = raw.toLowerCase()
    let dia = null, franja = null
    for (const [k, v] of Object.entries(DIAS)) { if (lower.includes(k)) { dia = v; break } }
    for (const [k, v] of Object.entries(FRANJAS)) { if (lower.includes(k)) { franja = v; break } }
    // Also detect numeric hour ranges: "16 a 19", "16-19", "de 10 a 13", "10:00-13:00"
    if (!franja) {
        const m = lower.match(/(\d{1,2})[\s:h]*(?:a|[-–])\s*(\d{1,2})/)
        if (m) franja = `${m[1]}-${m[2]}h`
    }
    if (dia && franja) return `${dia} ${franja}`
    if (dia) return dia
    if (franja) return franja
    return raw
}

const SEMAFORO_CONFIG = {
    verde: { color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)', label: 'Verde', emoji: '🟢' },
    amarillo: { color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.12)', label: 'Amarillo', emoji: '🟡' },
    rojo: { color: '#EF4444', bg: 'rgba(239, 68, 68, 0.12)', label: 'Rojo', emoji: '🔴' },
    nuevo: { color: '#6B7280', bg: 'rgba(107, 114, 128, 0.12)', label: 'Nuevo', emoji: '⚪' },
    enviar: { color: '#22C55E', bg: 'rgba(34, 197, 94, 0.12)', label: 'Enviar', emoji: '✅' },
    cancelar: { color: '#EF4444', bg: 'rgba(239, 68, 68, 0.12)', label: 'Cancelar', emoji: '🚫' },
    revisar: { color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.12)', label: 'Revisar', emoji: '⚠️' },
    incidencia: { color: '#FB923C', bg: 'rgba(251, 146, 60, 0.12)', label: 'Incidencia', emoji: '📦' },
}

const CHATWOOT_CONFIG = {
    sin_contacto: { color: '#6B7280', bg: 'rgba(107, 114, 128, 0.12)', label: 'Sin contacto', emoji: '⏳' },
    esperando: { color: '#3B82F6', bg: 'rgba(59, 130, 246, 0.12)', label: 'Esperando', emoji: '📩' },
    confirmado: { color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)', label: 'Confirmado', emoji: '✅' },
    cancelar: { color: '#EF4444', bg: 'rgba(239, 68, 68, 0.12)', label: 'Cancelar', emoji: '❌' },
    cambiar_dir: { color: '#8B5CF6', bg: 'rgba(139, 92, 246, 0.12)', label: 'Cambiar dir', emoji: '📍' },
    revisar: { color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.12)', label: 'Revisar', emoji: '⚠️' },
    reprogramar: { color: '#06B6D4', bg: 'rgba(6, 182, 212, 0.12)', label: 'Reprogramar', emoji: '🔄' },
    urgente_recuperar: { color: '#F97316', bg: 'rgba(249, 115, 22, 0.12)', label: 'Recuperar', emoji: '🆘' },
}

// Estado logístico normalizado de Beeping (beeping_shipment_status 1-10),
// con fallback a resolution_status para pedidos antiguos sin ese dato
const SHIPMENT_STATUS = {
    1: { emoji: '📦', label: 'Sin estado', color: '#9CA3AF', bg: 'rgba(107,114,128,0.12)' },
    2: { emoji: '🚛', label: 'En Tránsito', color: '#60A5FA', bg: 'rgba(59,130,246,0.12)' },
    3: { emoji: '🚚', label: 'En Reparto', color: '#FBBF24', bg: 'rgba(251,191,36,0.12)' },
    4: { emoji: '🏪', label: 'Punto recogida', color: '#A78BFA', bg: 'rgba(167,139,250,0.12)' },
    5: { emoji: '✅', label: 'Entregado', color: '#22C55E', bg: 'rgba(34,197,94,0.12)' },
    6: { emoji: '↩️', label: 'Devuelto', color: '#EF4444', bg: 'rgba(239,68,68,0.12)' },
    7: { emoji: '🚫', label: 'Cancelado', color: '#9CA3AF', bg: 'rgba(107,114,128,0.12)' },
    8: { emoji: '💥', label: 'Siniestro', color: '#DC2626', bg: 'rgba(220,38,38,0.15)' },
    9: { emoji: '🔁', label: 'Reexpedido', color: '#60A5FA', bg: 'rgba(59,130,246,0.12)' },
    10: { emoji: '🗑️', label: 'Destruido', color: '#DC2626', bg: 'rgba(220,38,38,0.15)' },
}

// Un pedido se considera "ya enviado/salido" si tiene estado de envío real
const SCHED_SHIPPED_STATES = ['enviado', 'entregado', 'devuelto', 'incidencia']
const isShippedOrder = (p) => SCHED_SHIPPED_STATES.includes(p.resolution_status) || p.beeping_shipment_status != null || !!p.beeping_tracking_state
// Un envío programado sigue "vigente" salvo que su día ya pasó Y el pedido ya salió
// (se manda en su día → al día siguiente desaparece). Un programado vencido SIN enviar sí sigue mostrándose.
const isSchedulePending = (p, todayStr) => !!(p.scheduled_ship_at && !(p.scheduled_ship_at < todayStr && isShippedOrder(p)))

// Mapea el ÚLTIMO estado real de MRW (/tracking, guardado por el detector cada 30 min) a un chip
const trackingChip = (txt) => {
    const u = (txt || '').toUpperCase()
    if (u.includes('CONCERTAD')) return { emoji: '📅', label: 'Concertada', color: '#06B6D4', bg: 'rgba(6,182,212,0.12)' }
    if (u.includes('FRANQUICIA') || u.includes('PUDO')) return { emoji: '🏪', label: 'Recoger franquicia', color: '#A78BFA', bg: 'rgba(167,139,250,0.12)' }
    if (u.includes('ENTREGAD')) return { emoji: '✅', label: 'Entregado', color: '#22C55E', bg: 'rgba(34,197,94,0.12)' }
    if (u.includes('DEVUEL') || u.includes('DEVOL')) return { emoji: '↩️', label: 'Devuelto', color: '#EF4444', bg: 'rgba(239,68,68,0.12)' }
    if (u.includes('NO ACEPTA') || u.includes('REHUS') || u.includes('RECHAZ')) return { emoji: '🚫', label: 'Rechazado', color: '#EF4444', bg: 'rgba(239,68,68,0.12)' }
    if (u.includes('INCOMPLET') || u.includes('INCORRECT') || u.includes('DIRECCION') || u.includes('DESCONOCID') || u.includes('LOCALIZ')) return { emoji: '📍', label: 'Dir. incompleta', color: '#FB923C', bg: 'rgba(251,146,60,0.12)' }
    if (u.includes('AUSENTE') || u.includes('CERRAD') || u.includes('FALLID')) return { emoji: '🚪', label: 'Ausente', color: '#FB923C', bg: 'rgba(251,146,60,0.12)' }
    if (u.includes('REPARTO') || (u.includes('ENTREGA') && !u.includes('INCOMPLET'))) return { emoji: '🚚', label: 'En Reparto', color: '#FBBF24', bg: 'rgba(251,191,36,0.12)' }
    if (u.includes('TRANSIT') || u.includes('TRÁNSIT') || u.includes('PLATAFORMA') || u.includes('RECOGID') || u.includes('PENDIENTE DE RECOGER')) return { emoji: '🚛', label: 'En Tránsito', color: '#60A5FA', bg: 'rgba(59,130,246,0.12)' }
    return { emoji: '📦', label: txt.length > 24 ? txt.slice(0, 24) + '…' : txt, color: '#9CA3AF', bg: 'rgba(107,114,128,0.12)' }
}

const shipmentChip = (p) => {
    if (p.beeping_tracking_state) return trackingChip(p.beeping_tracking_state)
    let st = SHIPMENT_STATUS[p.beeping_shipment_status]
    if (!st && p.resolution_status === 'entregado') st = SHIPMENT_STATUS[5]
    if (!st && p.resolution_status === 'devuelto') st = SHIPMENT_STATUS[6]
    if (!st && p.resolution_status === 'enviado') st = SHIPMENT_STATUS[2]
    return st || null
}

// Chip de motivo de incidencia desde incident_category (Trakium llega por webhook, sin beeping_tracking_state)
const incidentCategoryChip = (cat) => {
    switch ((cat || '').toLowerCase()) {
        case 'ausente': return { emoji: '🚪', label: 'Ausente', color: '#FB923C', bg: 'rgba(251,146,60,0.12)' }
        case 'direccion_incorrecta': return { emoji: '📍', label: 'Dir. incorrecta', color: '#FB923C', bg: 'rgba(251,146,60,0.12)' }
        case 'rehusado': return { emoji: '🚫', label: 'No acepta', color: '#EF4444', bg: 'rgba(239,68,68,0.12)' }
        case 'danado': return { emoji: '💥', label: 'Dañado', color: '#EF4444', bg: 'rgba(239,68,68,0.12)' }
        case 'datos_faltantes': return { emoji: '📍', label: 'Faltan datos', color: '#FB923C', bg: 'rgba(251,146,60,0.12)' }
        case 'franquicia': return { emoji: '🏪', label: 'Oficina', color: '#A78BFA', bg: 'rgba(167,139,250,0.12)' }
        case 'aplazada': return { emoji: '📅', label: 'Aplazada', color: '#60A5FA', bg: 'rgba(59,130,246,0.12)' }
        case 'robo': return { emoji: '🚨', label: 'Robo', color: '#EF4444', bg: 'rgba(239,68,68,0.15)' }
        default: return null
    }
}

// Resultado de entrega a partir del estado real de MRW (beeping_tracking_state)
const deliveryOutcome = (p) => {
    const s = (p.beeping_tracking_state || '').toUpperCase()
    if (s.includes('ENTREGAD') || p.resolution_status === 'entregado' || p.beeping_shipment_status === 5) return 'entregado'
    if (s.includes('DEVUEL') || s.includes('DEVOL') || s.includes('NO ACEPTA') || s.includes('REHUS') || s.includes('RECHAZ') || s.includes('SINIESTR') || p.resolution_status === 'devuelto' || p.beeping_shipment_status === 6) return 'devuelto'
    return 'por_entregar'
}

// === Respuesta del cliente a una incidencia (la escribe el cerebro de n8n: Tally o WhatsApp) ===
const esRespondidaCliente = (p) => !!(p && p.incident_response_summary && String(p.incident_response_summary).trim())
const pideCambioDireccion = (p) => !!(p && p.manual_review && /direcci/i.test(p.manual_review_note || ''))
// Resolución derivada de la respuesta: cambio de dirección → 'direccion_incorrecta'; si no → 'reprogramar'
const resolucionPorRespuesta = (p) => esRespondidaCliente(p) ? (pideCambioDireccion(p) ? 'direccion_incorrecta' : 'reprogramar') : null

const INCIDENT_RESOLUTION = {
    reprogramar: { color: '#06B6D4', bg: 'rgba(6, 182, 212, 0.12)', label: 'Reprogramar', emoji: '🔄' },
    urgente_recuperar: { color: '#EF4444', bg: 'rgba(239, 68, 68, 0.12)', label: 'Perdido', emoji: '💀' },
    falso_reparto: { color: '#DC2626', bg: 'rgba(220, 38, 38, 0.15)', label: 'Reclamar', emoji: '🚩' },
    revisar: { color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.12)', label: 'Revisar', emoji: '⚠️' },
    incidencia_resuelta: { color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)', label: 'Resuelta', emoji: '✅' },
    direccion_incorrecta: { color: '#A855F7', bg: 'rgba(168, 85, 247, 0.12)', label: 'Cambiar Dir.', emoji: '📍' },
}

const RESOLUCION = {
    enviar:   { color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)', label: 'Enviar',    emoji: '✅' },
    pend_envio:{ color: '#A78BFA', bg: 'rgba(167, 139, 250, 0.12)', label: 'Pend. envío', emoji: '' },
    enviado:  { color: '#3B82F6', bg: 'rgba(59, 130, 246, 0.12)', label: 'Enviado',   emoji: '📦' },
    entregado:{ color: '#22C55E', bg: 'rgba(34, 197, 94, 0.12)',  label: 'Entregado', emoji: '✅' },
    devuelto: { color: '#EF4444', bg: 'rgba(239, 68, 68, 0.12)',  label: 'Devuelto',  emoji: '📦↩️' },
    cancelado:{ color: '#9CA3AF', bg: 'rgba(156, 163, 175, 0.12)',label: 'Cancelado', emoji: '🚫' },
    incidencia:{ color: '#FB923C', bg: 'rgba(251, 146, 60, 0.12)',label: 'Incidencia',emoji: '⚠️' },
    probable: { color: '#3B82F6', bg: 'rgba(59, 130, 246, 0.12)', label: 'Probable',  emoji: '👍' },
    revisar:  { color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.12)', label: 'Revisar',   emoji: '⚠️' },
    cancelar: { color: '#EF4444', bg: 'rgba(239, 68, 68, 0.12)', label: 'Cancelar',  emoji: '🚫' },
    pendiente:{ color: '#6B7280', bg: 'rgba(107, 114, 128, 0.12)',label: 'Pendiente', emoji: '⏳' },
}

function getResolucion(p) {
    // Override: si n8n ya fijó el estado en Supabase, respetar
    if (p.resolution_status === 'enviado') return 'enviado'
    if (p.resolution_status === 'entregado') return 'entregado'
    if (p.resolution_status === 'devuelto') return 'devuelto'
    if (p.resolution_status === 'incidencia' || p.resolution_status === 'respondida') return 'incidencia'
    if (p.resolution_status === 'pend_envio') return 'pend_envio'
    if (p.resolution_status === 'cancelado') return 'cancelado'
    // La resolución = estado de TRACKING del envío; lo que decide el bot/cliente
    // (cancelar/revisar) NO la define: eso se ve en la columna Kanal y los badges.
    return 'pendiente'
}
/* Lógica antigua de resolución (desactivada — ahora la resolución es SOLO tracking):
    // 0a. Marcado manualmente para revisar
    if (p.manual_review) return 'revisar'
    // 0b. Falta número en dirección → revisar (supervisión manual)
    if (p.falta_numero) return 'revisar'
    // 1. Kanal dice cancelar → cancelar directo
    if (p.chatwoot_status === 'cancelar') return 'cancelar'
    // Kanal dice revisar o cambiar dir → revisar
    if (p.chatwoot_status === 'revisar' || p.chatwoot_status === 'cambiar_dir') return 'revisar'
    
    const pct = p.combined_delivery_pct ?? p.beeping_delivery_pct ?? p.codify_delivery_pct
    const cw = p.chatwoot_status || 'sin_contacto'
    const hasHistory = pct !== null && pct !== undefined
    
    // Número de envíos totales
    const totalSent = (p.beeping_sent || 0) + (p.codify_sent || 0)
    const totalDelivered = (p.beeping_delivered || 0) + (p.codify_delivered || 0)
    const deliveryRate = totalSent > 0 ? (totalDelivered / totalSent) * 100 : null
    
    // 2. Historial terrible → cancelar SIN IMPORTAR confirmación
    // Muchos envíos (5+) con tasa < 30% = patrón claro, no se entrega
    if (totalSent >= 5 && deliveryRate < 30) return 'cancelar'
    // 3+ envíos con 0% entregado → cancelar
    if (totalSent >= 3 && totalDelivered === 0) return 'cancelar'
    
    // Lopi: STORE_ACCEPTED = aceptado por la tienda, aún no enviado por Lopi
    if (p.resolution_status === 'pend_envio') return 'pend_envio'
    // 3. Confirmado pero aún no procesado por Lobby → pendiente (nada hecho aún sobre el envío)
    if (cw === 'confirmado') return 'pendiente'
    
    // 4. Sin historial de entregas
    if (!hasHistory) {
        return 'pendiente'
    }
    
    // 5. Con historial de entregas
    if (totalDelivered > 0) return 'pendiente'
    
    // 0% entregado con 1-2 envíos → revisar (datos insuficientes)
    if (totalSent <= 2) return 'revisar'
    
    return 'cancelar'
*/

const PROVINCIAS = {
    '01': 'Álava', '02': 'Albacete', '03': 'Alicante', '04': 'Almería', '05': 'Ávila',
    '06': 'Badajoz', '07': 'Baleares', '08': 'Barcelona', '09': 'Burgos',
    '10': 'Cáceres', '11': 'Cádiz', '12': 'Castellón', '13': 'Ciudad Real', '14': 'Córdoba', '15': 'A Coruña',
    '16': 'Cuenca', '17': 'Girona', '18': 'Granada', '19': 'Guadalajara', '20': 'Guipúzcoa',
    '21': 'Huelva', '22': 'Huesca', '23': 'Jaén', '24': 'León', '25': 'Lleida',
    '26': 'La Rioja', '27': 'Lugo', '28': 'Madrid', '29': 'Málaga', '30': 'Murcia',
    '31': 'Navarra', '32': 'Ourense', '33': 'Asturias', '34': 'Palencia', '35': 'Las Palmas',
    '36': 'Pontevedra', '37': 'Salamanca', '38': 'S/C Tenerife', '39': 'Cantabria', '40': 'Segovia',
    '41': 'Sevilla', '42': 'Soria', '43': 'Tarragona', '44': 'Teruel', '45': 'Toledo',
    '46': 'Valencia', '47': 'Valladolid', '48': 'Vizcaya', '49': 'Zamora', '50': 'Zaragoza',
    '51': 'Ceuta', '52': 'Melilla',
}

function extractCP(address) {
    if (!address) return null
    const match = address.match(/\b(\d{5})\b/)
    if (!match) return null
    const cp = match[1]
    const prefix = parseInt(cp.substring(0, 2))
    if (prefix < 1 || prefix > 52) return null
    return cp
}

function parseOrderTotal(val) {
    if (!val) return 0
    const n = parseFloat(String(val).replace(/[^0-9.,]/g, '').replace(',', '.'))
    return isNaN(n) ? 0 : n
}

// ============================================================
// === MRW · Email de incidencias (compositor desde Nico) ===
// El detector y el Cerebro ya gestionan el lado del CLIENTE (mensaje + fecha
// dinámica). Esto es el canal hacia MRW: enviamos el correo nosotros, con la
// fecha recalculada en el momento del envío según el horario de incidencias.
// ============================================================
const MRW_EMAIL = 'incidenciasmrw@mensajeriahuelva2020.es'
const MRW_WEBHOOK = 'https://n8n.srv1263185.hstgr.cloud/webhook/mrw-incidencia'
const DIAS_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
// Tramos de reparto de MRW (L-V), en pasos de 30 min: mañana 09:00–14:00 y tarde 14:00–19:00.
// El repartidor necesita 3-4 h de margen → la entrega nunca es el mismo día (ver mrwEarliestDelivery).
const MRW_TIME_SLOTS = (() => {
    const s = []
    for (let m = 540; m <= 840; m += 30) s.push(m)   // 09:00 → 14:00
    for (let m = 870; m <= 1140; m += 30) s.push(m)  // 14:30 → 19:00 (tarde 14-19)
    return s.map(m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
})()

// Fecha actual en hora de Madrid
function nowMadrid() {
    return new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Madrid' }))
}
// Siguiente día laborable (salta sábado y domingo)
function nextWorkingDay(d) {
    const r = new Date(d)
    do { r.setDate(r.getDate() + 1) } while (r.getDay() === 0 || r.getDay() === 6)
    return r
}

// ============================================================
// === LOPI · Calendario de cobro del contrareembolso (COD) ===
// LOPI ingresa el dinero que cobra a tus clientes ~3 días HÁBILES después de
// entregar cada pedido (rolling, NO liquidación semanal). Verificado con Pablo
// (1-jul-2026): viernes entregado → miércoles ingresado = 3 días hábiles.
// Beeping va a OTRA cuenta bancaria, por eso separamos siempre ambos importes.
// ============================================================
const LOPI_PAYOUT_BIZ_DAYS = 3
const COD_FEE_LOPI = 0.80 // MRW/LOPI descuenta esta tarifa s/IVA de cada COD antes de depositar

// Suma n días hábiles a una fecha (salta sábados y domingos; no contempla festivos).
function addBusinessDays(from, n) {
    const r = new Date(from)
    let added = 0
    while (added < n) {
        r.setDate(r.getDate() + 1)
        const dow = r.getDay()
        if (dow !== 0 && dow !== 6) added++
    }
    return r
}
// Fecha en la que LOPI ingresa el COD de una entrega = fecha de entrega + 3 días hábiles
function lopiPayoutDate(deliveredIso) {
    return addBusinessDays(new Date(deliveredIso), LOPI_PAYOUT_BIZ_DAYS)
}
// Clave YYYY-MM-DD (hora local) para agrupar por día
function dayKey(d) {
    const x = new Date(d)
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}
// Transportista de un pedido: 'beeping' | 'lopi' | null (misma lógica que el badge del modal)
// Señales Trakium/LOPI PRIMERO: desde ago-2026 beeping_tracking_number guarda también los
// nº de envío MRW de pedidos LOPI (para buscar por tracking), así que esa columna por sí
// sola ya no identifica al transportista. OJO: raw_data.source NO sirve como señal — una
// migración de junio estampó source='trakium_scrape' también en perfiles de la era Beeping.
function carrierOf(p) {
    if (p.raw_data?.trakium_order_id || p.raw_data?.trakium_status || p.has_trakium_incident || p.raw_data?.tracking_number) return 'lopi'
    if (p.beeping_tracking_number) return 'beeping'
    return null
}

// Días hábiles COMPLETOS transcurridos desde una fecha (para plazos de reparto MRW):
// email → gestión → reparto al día hábil siguiente ⇒ con 2+ días hábiles sin entrega, reclamar.
function bizDaysSince(t, now = new Date()) {
    const d = new Date(t); d.setHours(0, 0, 0, 0)
    const today = new Date(now); today.setHours(0, 0, 0, 0)
    let n = 0
    while (d < today) {
        d.setDate(d.getDate() + 1)
        if (d.getDay() !== 0 && d.getDay() !== 6) n++
    }
    return n
}
// Entrega más temprana posible según el horario de incidencias de MRW.
// Reglas: oficina L-V 9-14 y 16:30-19:30. Correo tras el corte (19:30) o en fin de
// semana → se gestiona el siguiente día laborable. NUNCA mismo día → la entrega es el
// día laborable siguiente al de gestión. Ej.: miércoles mañana → jueves; viernes
// 20:00 / sábado / domingo → martes.
function mrwEarliestDelivery(now = nowMadrid()) {
    const dow = now.getDay()
    const isWeekend = dow === 0 || dow === 6
    const afterCutoff = now.getHours() > 19 || (now.getHours() === 19 && now.getMinutes() >= 30)
    const processDay = (isWeekend || afterCutoff) ? nextWorkingDay(now) : new Date(now)
    return nextWorkingDay(processDay)
}
// "Viernes 26 de 09:00 a 14:00"
function mrwFechaTexto(date, hI = 9, hF = 14) {
    const dn = DIAS_ES[date.getDay()]
    const cap = dn.charAt(0).toUpperCase() + dn.slice(1)
    const pad = n => String(n).padStart(2, '0')
    return `${cap} ${date.getDate()} de ${pad(hI)}:00 a ${pad(hF)}:00`
}
// Resuelve la fecha a poner en el correo. Si el cliente pidió día/franja
// (incident_dia_franja = "Viernes 10 (16-20)") se respeta; si no, el primer hueco MRW.
function mrwDateFromProfile(p) {
    const earliest = mrwFechaTexto(mrwEarliestDelivery())
    const raw = (p?.incident_dia_franja || '').trim()
    // Acepta franjas con o sin minutos: "(16-20)" o "(16:00-18:30)"
    const m = raw.match(/^([A-Za-zÁÉÍÓÚáéíóúñ]+)\s+(\d{1,2})\s*\((\d{1,2})(?::(\d{2}))?\s*-\s*(\d{1,2})(?::(\d{2}))?\)/)
    // Formato del formulario Tally / cerebro: "2026-12-15 · Mañana (9:00 – 14:00)"
    const DIAS_SEM = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
    const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})[^(]*\((\d{1,2})(?::(\d{2}))?\s*[–-]\s*(\d{1,2})(?::(\d{2}))?\)/)
    // MRW no reparte el mismo día ni en fin de semana: si el cliente pide hoy, un día pasado
    // o un sábado/domingo, se pide el primer día laborable posible.
    const ajustar = (dt) => {
        // Fecha pedida por el cliente: se respeta si es, como pronto, el siguiente día laborable.
        // (El corte de las 19:30 solo se aplica a la sugerencia 'lo antes posible'.)
        const min = nextWorkingDay(nowMadrid()); min.setHours(0, 0, 0, 0)
        let d = new Date(dt); d.setHours(0, 0, 0, 0)
        if (d < min) d = min
        while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1)
        return d
    }
    if (iso) {
        const dt = ajustar(new Date(+iso[1], +iso[2] - 1, +iso[3]))
        const pad = n => String(n).padStart(2, '0')
        return { texto: `${DIAS_SEM[dt.getDay()]} ${dt.getDate()} de ${pad(+iso[4])}:${iso[5] || '00'} a ${pad(+iso[6])}:${iso[7] || '00'}`, earliest, pidioCliente: true }
    }
    const isoDia = raw.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (isoDia) {
        const dt = ajustar(new Date(+isoDia[1], +isoDia[2] - 1, +isoDia[3]))
        // Franja en palabras (WhatsApp): "2026-12-16 · tarde" → tramos MRW
        const resto = raw.slice(isoDia[0].length).toLowerCase()
        const franja = /tarde/.test(resto) ? ' de 14:00 a 19:00' : /ma(ñ|n)ana/.test(resto) ? ' de 09:00 a 14:00' : ''
        return { texto: `${DIAS_SEM[dt.getDay()]} ${dt.getDate()}${franja}`, earliest, pidioCliente: true }
    }
    if (m) {
        const dia = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase()
        const pad = n => String(n).padStart(2, '0')
        return { texto: `${dia} ${m[2]} de ${pad(+m[3])}:${m[4] || '00'} a ${pad(+m[5])}:${m[6] || '00'}`, earliest, pidioCliente: true }
    }
    return { texto: earliest, earliest, pidioCliente: false }
}

// Borrador del mensaje a MRW con lo que respondió el cliente (editable antes de enviar)
function draftMrwMensaje(p) {
    if (!esRespondidaCliente(p)) return ''
    const partes = String(p.incident_response_summary).split('|').map(x => x.trim()).filter(Boolean)
    const get = (pref) => { const x = partes.find(t => t.toLowerCase().startsWith(pref)); return x ? x.slice(x.indexOf(':') + 1).trim() : '' }
    const f = mrwDateFromProfile(p)
    const dirNueva = get('nueva dirección') || (pideCambioDireccion(p) ? (p.shipping_address_clean || '') : '')
    const recibe = get('recibe')
    const llamar = partes.some(t => /llamar antes/i.test(t))
    const nota = get('nota')
    // Mensaje redactado por la IA a partir de lo que escribió el cliente por WhatsApp
    const msgMrw = get('mensaje mrw')
    const tel = String(p.phone || '').replace(/[^0-9]/g, '').replace(/^34(?=\d{9}$)/, '')
    // El cliente rechazó también la oferta con descuento → devolver
    if (partes.some(t => /^devolver al remitente/i.test(t))) {
        return 'El cliente rechaza el pedido. Por favor, devolver el envío al remitente.'
    }
    // Aceptó la oferta con descuento → nuevo importe contra reembolso
    const nuevoImporte = get('nuevo importe')
    const lineas = []
    if (dirNueva) lineas.push(`El cliente nos indica la dirección completa correcta:\n${dirNueva.replace(/\s*\n\s*/g, ', ')}`)
    if (msgMrw) lineas.push(msgMrw)
    if (!dirNueva && !msgMrw) lineas.push('El cliente confirma que la dirección de entrega es correcta.')
    lineas.push(f.pidioCliente ? `Por favor, reprogramar la entrega para el ${f.texto}.` : 'Por favor, reprogramar la entrega lo antes posible.')
    if (recibe) lineas.push(`Recibe: ${recibe}.`)
    if (llamar) lineas.push(`Llamar antes de ir${tel ? ` al ${tel}` : ''}.`)
    if (nota) lineas.push(`Nota del cliente: ${nota}`)
    if (nuevoImporte) lineas.push(`Por favor, cobrar el nuevo importe de ${nuevoImporte} contra reembolso.`)
    return lineas.join('\n')
}

// Compositor general: cabecera fija (Nº envío / Pedido / Destinatario, auto y visible)
// + mensaje libre donde se escribe lo que toque (reprogramar, dirección, falso reparto…).
function composeMrwBody({ tracking, pedido, destinatario, mensaje }) {
    return `Buenas,\n\nNº de envío: ${tracking || '—'}\nPedido: ${pedido || '—'}\nDestinatario: ${destinatario || '—'}\n\n${(mensaje || '').trim()}\n\nGracias.`
}

export default function SemaforoPage() {
    const supabaseRef = useRef(createClient())
    const supabase = supabaseRef.current

    const [profiles, setProfiles] = useState([])
    const [loading, setLoading] = useState(true)
    const [filter, setFilter] = useState('todos') // todos | verde | amarillo | rojo | nuevo
    const [expandedId, setExpandedId] = useState(null)
    const [timeRange, setTimeRange] = useState('hoy') // hoy | ayer | anteayer | semana | mes | custom | range
    const [customDate, setCustomDate] = useState('') // YYYY-MM-DD for calendar picker (single day or range start)
    const [customDateEnd, setCustomDateEnd] = useState('') // YYYY-MM-DD for range end date
    const [showCalendar, setShowCalendar] = useState(false) // mostrar/ocultar calendario custom
    const calViewRef = useRef({ year: new Date().getFullYear(), month: new Date().getMonth() })
    const [, forceCalUpdate] = useState(0)
    const [searchQuery, setSearchQuery] = useState('') // buscador de pedidos
    const [globalSearchResults, setGlobalSearchResults] = useState([]) // resultados globales (sin filtro de fecha/categoría)
    const [searching, setSearching] = useState(false) // fetch en curso del buscador global
    const [allIncidents, setAllIncidents] = useState([]) // incidencias activas (independientes del filtro temporal)
    const [archivedIncidents, setArchivedIncidents] = useState([]) // incidencias archivadas por admin (recogida en oficina, vacaciones…)
    const [resolvedIncidentsMonth, setResolvedIncidentsMonth] = useState([]) // incidencias resueltas últimos 30 días
    const [incidentSubtab, setIncidentSubtab] = useState('respondidas') // activas | gestionadas
    const [incidentCatFilter, setIncidentCatFilter] = useState(null) // filtro por categoría de resolución (chips clicables)
    const [outcomeFilter, setOutcomeFilter] = useState(null) // filtro por resultado de entrega (gestionadas); null = ocultar entregadas
    const [showCatChips, setShowCatChips] = useState(false) // chips de motivo plegados por defecto
    const [showTabMenu, setShowTabMenu] = useState(false) // menú ⋮ de vistas secundarias (códigos/histórico/resoluciones)
    const [incidentMonth, setIncidentMonth] = useState(() => {
        const d = new Date() // hora local = Madrid; reinicia el día 1 de cada mes
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    })
    const [incidentSort, setIncidentSort] = useState('prioridad') // prioridad | fecha_desc | fecha_asc | pedido_desc | pedido_asc
    const [incidentStats, setIncidentStats] = useState([]) // datos de incident_notifications para analytics
    const [deliveryStats, setDeliveryStats] = useState({ entregados: [], devueltos: [] }) // entregas/devoluciones hoy
    const [payoutRecent, setPayoutRecent] = useState([]) // entregas últimos ~14 días → calendario de cobros LOPI (COD entra +3 días hábiles)
    const [showCobrosCal, setShowCobrosCal] = useState(false) // botón: desplegar el calendario de cobros LOPI por días
    const [incidentKpis, setIncidentKpis] = useState({ pctEntrega: null, pctConversion: null, pctIncEntregadas: null, ordersM: 0, sentM: 0, edSent: 0, reachedM: 0, entrM: 0, devM: 0, incM: 0, incEntregadasM: 0, enTransitoM: 0 }) // KPIs del mes seleccionado
    const [showDeliveryModal, setShowDeliveryModal] = useState(null) // 'entregados' | 'devueltos' | null
    const [recoveryStats, setRecoveryStats] = useState({ total: 0, recovered: 0, replied: 0, pending: 0, allCarts: [], recoveredByOrder: {} }) // carritos abandonados del rango
    const [showRecoveryModal, setShowRecoveryModal] = useState(false)
    const [cartAlerts, setCartAlerts] = useState([]) // 💬 respuestas de carrito SIN atender → banner ATC (últimos 7 días, ajeno al filtro temporal)
    const [userRole, setUserRole] = useState('admin') // admin | atc
    const [reviewModalId, setReviewModalId] = useState(null) // ID del pedido para el modal de revisar
    const [reviewNote, setReviewNote] = useState('') // nota del modal
    const [pinnedOrders, setPinnedOrders] = useState([]) // pedidos fijados para revisión (NO caducan)
    const [pinnedResolved, setPinnedResolved] = useState([]) // pedidos fijados YA resueltos
    const [pinnedModalId, setPinnedModalId] = useState(null) // ID del pedido para el modal de fijar
    const [pinnedNote, setPinnedNote] = useState('') // nota del modal de fijar
    const [scheduledOrders, setScheduledOrders] = useState([]) // pedidos con envío programado (fecha futura o pasada sin enviar)
    const [scheduledHistory, setScheduledHistory] = useState([]) // historial: programados ya completados
    const [confirmedPending, setConfirmedPending] = useState([]) // confirmados en Kanal con resolución aún pendiente — carga independiente del rango
    const [stuckShipped, setStuckShipped] = useState([]) // enviados >7 días sin resolver (reexpedidos zombis, recompras por no-entrega) — carga independiente del rango
    const [stuckAccepted, setStuckAccepted] = useState([]) // aceptados en Lobby (pend_envio) hace +48h sin envío generado — lotes que LOPI se salta
    const [copiedLopi, setCopiedLopi] = useState(false) // feedback del botón copiar del banner rojo de aceptados sin salir
    const [scheduleModalId, setScheduleModalId] = useState(null) // ID del pedido para el modal de programar envío
    const [scheduleDate, setScheduleDate] = useState('') // fecha YYYY-MM-DD del modal
    const [scheduleNote, setScheduleNote] = useState('') // nota del modal de programar
    const [resolveModalId, setResolveModalId] = useState(null) // ID del pedido fijado para resolver
    const [resolveNote, setResolveNote] = useState('') // nota de resolución

    // === WhatsApp Reactivación ===
    const [waModalProfile, setWaModalProfile] = useState(null) // perfil para el modal de WhatsApp
    const [waSending, setWaSending] = useState(false)
    const [waNote, setWaNote] = useState('')
    const [waPhone, setWaPhone] = useState('')
    const [waToast, setWaToast] = useState(null) // { type: 'success' | 'error', message }

    // === Notas de incidencia ===
    const [editingNoteId, setEditingNoteId] = useState(null) // ID del pedido cuya nota se está editando
    const [editingNoteText, setEditingNoteText] = useState('') // texto temporal de la nota
    const [savingNote, setSavingNote] = useState(false)
    // === MRW Email (compositor de incidencias) ===
    const [mrwModalProfile, setMrwModalProfile] = useState(null)
    const [mrwTo, setMrwTo] = useState(MRW_EMAIL)
    const [mrwSubject, setMrwSubject] = useState('')
    const [mrwTracking, setMrwTracking] = useState('') // Nº de envío (auto, editable, lo verifica antes de enviar)
    const [mrwPedido, setMrwPedido] = useState('')      // Pedido (auto, editable)
    const [mrwDestinatario, setMrwDestinatario] = useState('') // Destinatario (auto, editable)
    const [mrwMensaje, setMrwMensaje] = useState('')    // Campo libre: reprogramar / dirección / falso reparto / etc.
    const [mrwSending, setMrwSending] = useState(false)
    const [mrwInfoOpen, setMrwInfoOpen] = useState(false) // despliega horario/reglas de MRW (ayuda)
    const [mrwFiles, setMrwFiles] = useState([]) // imágenes/capturas adjuntas (opcional) para el email a MRW
    const [mrwReDate, setMrwReDate] = useState('') // selector reprogramar: fecha
    const [mrwReFrom, setMrwReFrom] = useState('') // selector reprogramar: hora desde
    const [mrwReTo, setMrwReTo] = useState('')     // selector reprogramar: hora hasta
    const [expandedNotes, setExpandedNotes] = useState({}) // notas de seguimiento desplegadas (clave `${id}-${i}`)

    // Detectar rol del usuario
    useEffect(() => {
        supabase.auth.getUser().then(({ data }) => {
            if (data?.user?.app_metadata?.role) setUserRole(data.user.app_metadata.role)
        })
    }, [supabase])
    const isAtc = userRole === 'atc'

    // === Histórico Incidencias tab ===
    const [historicoData, setHistoricoData] = useState([])
    const [historicoLoading, setHistoricoLoading] = useState(false)
    const [historicoRange, setHistoricoRange] = useState('30') // 7 | 14 | 30 | 60 | 90
    const [historicoFilter, setHistoricoFilter] = useState('todos') // todos | entregado | devuelto | reprogramar | esperando
    const [historicoSort, setHistoricoSort] = useState({ col: 'fecha', dir: 'desc' })

    // === Códigos Postales tab ===
    const [activeTab, setActiveTab] = useState('pedidos') // pedidos | codigos | historico | resoluciones
    // === Historial Resoluciones tab ===
    const [resolucionesData, setResolucionesData] = useState([])
    const [resolucionesLoading, setResolucionesLoading] = useState(false)
    const [resolucionesRange, setResolucionesRange] = useState('30')
    const [resolucionesFilter, setResolucionesFilter] = useState('todos')
    const [cpData, setCpData] = useState([])
    const [cpLoading, setCpLoading] = useState(false)
    const [cpRange, setCpRange] = useState('90') // 30 | 60 | 90 | todo
    const [cpProducto, setCpProducto] = useState('todos')
    const [cpMinPedidos, setCpMinPedidos] = useState(3)
    const [cpSort, setCpSort] = useState({ col: 'total', dir: 'desc' })
    const [cpExpandedProv, setCpExpandedProv] = useState(null)

    // Calcular fecha "desde" y "hasta" según el rango seleccionado
    const getDateRange = useCallback((range) => {
        const now = new Date()
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
        const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000)
        switch (range) {
            case 'hoy': return { since: today.toISOString(), until: tomorrow.toISOString() }
            case 'ayer': {
                const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000)
                return { since: yesterday.toISOString(), until: today.toISOString() }
            }
            case 'anteayer': {
                const anteayer = new Date(today.getTime() - 2 * 24 * 60 * 60 * 1000)
                const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000)
                return { since: anteayer.toISOString(), until: yesterday.toISOString() }
            }
            case 'semana': return { since: new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString(), until: null }
            case 'mes': return { since: new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString(), until: null }
            case 'custom': {
                if (!customDate) return { since: today.toISOString(), until: tomorrow.toISOString() }
                const d = new Date(customDate + 'T00:00:00')
                const dNext = new Date(d.getTime() + 24 * 60 * 60 * 1000)
                return { since: d.toISOString(), until: dNext.toISOString() }
            }
            case 'range': {
                if (!customDate) return { since: today.toISOString(), until: tomorrow.toISOString() }
                const dStart = new Date(customDate + 'T00:00:00')
                if (!customDateEnd) {
                    // Solo fecha inicio seleccionada: mostrar desde ese día hasta hoy
                    return { since: dStart.toISOString(), until: tomorrow.toISOString() }
                }
                const dEnd = new Date(customDateEnd + 'T00:00:00')
                const dEndNext = new Date(dEnd.getTime() + 24 * 60 * 60 * 1000)
                return { since: dStart.toISOString(), until: dEndNext.toISOString() }
            }
            default: return { since: today.toISOString(), until: tomorrow.toISOString() }
        }
    }, [customDate, customDateEnd])

    // Cargar datos
    const loadProfiles = useCallback(async () => {
        const { since, until } = getDateRange(timeRange)
        let query = supabase
            .from('client_risk_profiles')
            .select('*')
            .gte('created_at', since)
        if (until) query = query.lt('created_at', until)
        query = query.order('created_at', { ascending: false })

        const { data, error } = await query

        if (error) {
            console.error('Error loading profiles:', error)
        } else {
            setProfiles(data || [])
        }

        // === INCIDENCIAS: carga basada en PERFILES con incidencia activa (como Beeping) ===

        // 1. Cargar perfiles con incidencia activa de Beeping/Trakium
        const { data: activeProfiles } = await supabase
            .from('client_risk_profiles')
            .select('*')
            .or('has_beeping_incident.eq.true,has_trakium_incident.eq.true')
            .order('created_at', { ascending: false })

        // 2. Cargar incident_notifications para enriquecer datos (motivo, fecha inc., etc.)
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
        const { data: notifData } = await supabase
            .from('incident_notifications')
            .select('*')
            .gte('created_at', thirtyDaysAgo)
            .order('created_at', { ascending: false })
        setIncidentStats(notifData || [])

        // 3. Contar intentos por pedido (cuántas notificaciones → detectar 2º+ incidencias)
        const attemptCounts = {}
        ;(notifData || []).forEach(n => {
            if (n.shopify_order_name) {
                attemptCounts[n.shopify_order_name] = (attemptCounts[n.shopify_order_name] || 0) + 1
            }
        })

        // 4. has_beeping_incident ya es la fuente de verdad (limpia en DB)
        // Excluir entregados y devueltos como safety check
        const incidentsFromProfiles = (activeProfiles || []).filter(p => {
            if (p.resolution_status === 'entregado') return false
            if (p.resolution_status === 'devuelto') return false
            // Ya resuelta (courier concertó nueva entrega, entregada, o cliente respondió)
            // → va a Gestionadas, no a Activas
            if (p.incident_resolved_at) return false
            return true
        })

        // 5. Marcar nº de intentos y ordenar
        incidentsFromProfiles.forEach(p => {
            const notifCount = attemptCounts[p.shopify_order_name] || 0
            // Si fue reprogramado y está en enviado/incidencia → es mínimo 2º intento
            const isReIncident = p.incident_resolution === 'reprogramar' && p.resolution_status === 'enviado'
            // ¿Entró una incidencia NUEVA después de que ya emailáramos a MRW?
            // incident_notifications tiene UNIQUE por pedido → una 2ª incidencia no crea otra fila:
            // se detecta porque la notif (con created_at refrescado) es posterior al último correo a MRW.
            // → cuenta como re-incidencia (≥2 intentos) y hay que reemailar la resolución.
            const notif = (notifData || []).find(n => n.shopify_order_name === p.shopify_order_name)
            const mrwEmails = Array.isArray(p.notes_log) ? p.notes_log.filter(n => n.type === 'mrw_email') : []
            const lastMrwEmailAt = mrwEmails.length ? Math.max(...mrwEmails.map(n => new Date(n.d).getTime())) : null
            const lastIncidentAt = notif ? new Date(notif.created_at).getTime() : null
            const reIncidentAfterEmail = lastMrwEmailAt !== null && lastIncidentAt !== null && lastIncidentAt > lastMrwEmailAt
            p._reIncidentAfterEmail = reIncidentAfterEmail
            p._attemptCount = (isReIncident || reIncidentAfterEmail) ? Math.max(notifCount, 2) : Math.max(notifCount, 1)
            p._lastMrwEmailAt = lastMrwEmailAt
            p._bizDaysSinceEmail = lastMrwEmailAt !== null ? bizDaysSince(lastMrwEmailAt) : null
        })
        // Ordenar por fecha de INCIDENCIA (más reciente primero, como en Beeping)
        incidentsFromProfiles.sort((a, b) => {
            const notifA = (notifData || []).find(n => n.shopify_order_name === a.shopify_order_name)
            const notifB = (notifData || []).find(n => n.shopify_order_name === b.shopify_order_name)
            const dateA = notifA ? new Date(notifA.created_at) : new Date(0) // sin notificación → al final
            const dateB = notifB ? new Date(notifB.created_at) : new Date(0)
            return dateB - dateA
        })
        // Archivadas por admin (recogida en oficina, vacaciones…) → fuera de las listas de trabajo,
        // van a su propia pestaña. NO están resueltas: si se entregan/resuelven salen solas.
        setAllIncidents(incidentsFromProfiles.filter(p => !p.incident_archived_at))
        setArchivedIncidents(incidentsFromProfiles.filter(p => p.incident_archived_at))

        // === ENTREGAS RANGO SELECCIONADO: entregados y devueltos según timeRange ===
        const { since: deliverySince, until: deliveryUntil } = getDateRange(timeRange)
        let deliveryQuery = supabase
            .from('client_risk_profiles')
            .select('*')
            .in('resolution_status', ['entregado', 'devuelto'])
            .gte('resolution_changed_at', deliverySince)
        if (deliveryUntil) deliveryQuery = deliveryQuery.lt('resolution_changed_at', deliveryUntil)
        deliveryQuery = deliveryQuery.order('resolution_changed_at', { ascending: false })
        const { data: deliveredInRange } = await deliveryQuery

        const entregados = (deliveredInRange || []).filter(p => p.resolution_status === 'entregado')
        const devueltos = (deliveredInRange || []).filter(p => p.resolution_status === 'devuelto')
        setDeliveryStats({ entregados, devueltos })

        // === COBROS LOPI: entregas de los últimos ~14 días (ventana fija, ajena al filtro
        // temporal) para calcular cuándo entra el dinero del contrareembolso (COD → +3 días
        // hábiles). Beeping va a otra cuenta; el cálculo se hace al renderizar el modal. ===
        const payoutSince = new Date()
        payoutSince.setDate(payoutSince.getDate() - 14)
        const { data: recentDelivered } = await supabase
            .from('client_risk_profiles')
            .select('id, shopify_order_name, client_name, order_total, resolution_changed_at, beeping_tracking_number, has_trakium_incident, raw_data')
            .eq('resolution_status', 'entregado')
            .gte('resolution_changed_at', payoutSince.toISOString())
            .order('resolution_changed_at', { ascending: false })
        setPayoutRecent(recentDelivered || [])

        // === RECUPERACIONES RANGO: carritos abandonados + tasa recuperación ===
        const { since: cartsSince, until: cartsUntil } = getDateRange(timeRange)
        let cartsQuery = supabase
            .from('abandoned_carts')
            .select('*')
            .gte('recovery_sent_at', cartsSince)
        if (cartsUntil) cartsQuery = cartsQuery.lt('recovery_sent_at', cartsUntil)
        cartsQuery = cartsQuery.order('recovery_sent_at', { ascending: false })
        const { data: cartsInRange } = await cartsQuery

        const totalSent = (cartsInRange || []).length
        const recoveredCarts = (cartsInRange || []).filter(c => c.recovery_outcome === 'recuperado')
        const repliedCarts = (cartsInRange || []).filter(c => c.client_replied_at)
        const pendingCarts = (cartsInRange || []).filter(c => c.recovery_outcome === 'pendiente')
        // Respondieron pero todavía NO han comprado → son las que hay que atender
        const repliedPendingCarts = repliedCarts.filter(c => c.recovery_outcome !== 'recuperado')
        const recoveredByOrder = {}
        recoveredCarts.forEach(c => {
            if (c.recovered_order_name) recoveredByOrder[c.recovered_order_name] = c
        })
        setRecoveryStats({
            total: totalSent,
            recovered: recoveredCarts.length,
            replied: repliedCarts.length,
            repliedPending: repliedPendingCarts.length,
            pending: pendingCarts.length,
            allCarts: cartsInRange || [],
            recoveredByOrder,
        })

        // === BANNER ATC: respuestas de carrito dentro de la ventana de 24h de WhatsApp
        // (ajeno al filtro temporal). El flujo 0.5 actualiza client_replied_at con CADA
        // mensaje del cliente, así que si responde de nuevo tras marcarla atendida
        // (client_replied_at > atendido_at) la fila reaparece. Fuera de 24h no se
        // muestra: ya solo cabe plantilla. ===
        const cartAlertsSince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
        const { data: cartAlertData } = await supabase
            .from('abandoned_carts')
            .select('*')
            .eq('recovery_outcome', 'pendiente')
            .gte('client_replied_at', cartAlertsSince)
            .order('client_replied_at', { ascending: false })
        setCartAlerts((cartAlertData || []).filter(c =>
            !c.atendido_at || new Date(c.client_replied_at) > new Date(c.atendido_at)
        ))

        // === PEDIDOS FIJADOS (PINNED): carga independiente del rango temporal ===
        const { data: pinnedData } = await supabase
            .from('client_risk_profiles')
            .select('*')
            .eq('pinned_review', true)
            .is('pinned_resolved_at', null)
            .order('pinned_review_at', { ascending: false })
        setPinnedOrders(pinnedData || [])

        // Cargar pedidos fijados YA resueltos (últimos 30 días)
        const thirtyDaysAgoPinned = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
        const { data: resolvedPinnedData } = await supabase
            .from('client_risk_profiles')
            .select('*')
            .eq('pinned_review', true)
            .not('pinned_resolved_at', 'is', null)
            .gte('pinned_resolved_at', thirtyDaysAgoPinned)
            .order('pinned_resolved_at', { ascending: false })
        setPinnedResolved(resolvedPinnedData || [])


        // === ENVÍO PROGRAMADO: carga independiente del rango temporal ===
        // Intentar con columna scheduled_ship_done_at (historial)
        let scheduledResult = await supabase
            .from('client_risk_profiles')
            .select('*')
            .not('scheduled_ship_at', 'is', null)
            .is('scheduled_ship_done_at', null)
            .order('scheduled_ship_at', { ascending: true })
        // Fallback: si la columna no existe aún, query sin filtro done_at
        if (scheduledResult.error) {
            scheduledResult = await supabase
                .from('client_risk_profiles')
                .select('*')
                .not('scheduled_ship_at', 'is', null)
                .order('scheduled_ship_at', { ascending: true })
        }
        setScheduledOrders(scheduledResult.data || [])

        // Historial de programados completados
        const { data: historyData } = await supabase
            .from('client_risk_profiles')
            .select('*')
            .not('scheduled_ship_done_at', 'is', null)
            .not('scheduled_ship_at', 'is', null)
            .order('scheduled_ship_done_at', { ascending: false })
            .limit(50)
        setScheduledHistory(historyData || []) // vacío si columna no existe

        // === CONFIRMADOS SIN ENVIAR: Kanal=confirmado pero resolución aún pendiente ===
        // Carga independiente del rango temporal: si el cliente confirma días después, el pedido
        // ya no sale en "Hoy"/"Ayer" y se escapaba. Corte fijo 1-jul-2026 (antes hay históricos
        // de la era Beeping sin resolution_status). Los que tienen envío programado van en 📅 PROG.
        const { data: confirmedData } = await supabase
            .from('client_risk_profiles')
            .select('*')
            .eq('chatwoot_status', 'confirmado')
            .or('resolution_status.is.null,resolution_status.eq.pendiente')
            .gte('created_at', '2026-07-01')
            .order('created_at', { ascending: true })
        setConfirmedPending((confirmedData || []).filter(p => !p.scheduled_ship_at))

        // === ENVIADOS >7 DÍAS SIN RESOLVER: el envío salió pero lleva más de una semana sin
        // entregarse/devolverse ni entrar en incidencia. Aquí caen los reexpedidos vía otra
        // franquicia MRW (Trakium se queda congelado en ON_TRANSIT y el poller no ve la 2ª
        // expedición) y los clientes que recompran porque el paquete nunca llega (caso María
        // Pérez ago-2026). resolution_changed_at = cuándo pasó a 'enviado'. Corte 20-jun (era LOPI).
        const stuckCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
        const { data: stuckData } = await supabase
            .from('client_risk_profiles')
            .select('*')
            .eq('resolution_status', 'enviado')
            .not('resolution_changed_at', 'is', null)
            .lt('resolution_changed_at', stuckCutoff)
            .gte('created_at', '2026-06-20')
            .order('resolution_changed_at', { ascending: true })
        // Baleares tarda 5-7 días de tránsito normal → allí el umbral es 10 días, no 7
        const esBaleares = (p) => /\b07\d{3}\b/.test(p.shipping_address_clean || '')
        const hace10d = Date.now() - 10 * 24 * 60 * 60 * 1000
        setStuckShipped((stuckData || []).filter(p => !esBaleares(p) || new Date(p.resolution_changed_at).getTime() <= hace10d))

        // === ACEPTADOS SIN SALIR: ATC los aceptó en Lobby (pend_envio) pero LOPI no generó
        // el envío en 48h. Los pedidos posteriores les adelantan y nadie los ve — así se
        // perdió el lote de Baleares de ago-2026 (15 pedidos, uno 9 días en el limbo).
        // resolution_changed_at = cuándo se aceptó. Los programados a futuro no cuentan.
        const acceptedCutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()
        const { data: acceptedStuckData } = await supabase
            .from('client_risk_profiles')
            .select('*')
            .eq('resolution_status', 'pend_envio')
            .not('resolution_changed_at', 'is', null)
            .lt('resolution_changed_at', acceptedCutoff)
            .gte('created_at', '2026-07-01')
            .order('resolution_changed_at', { ascending: true })
        setStuckAccepted((acceptedStuckData || []).filter(p => !p.scheduled_ship_at))

        setLoading(false)
    }, [timeRange, getDateRange]) // eslint-disable-line

    useEffect(() => {
        loadProfiles()
        // Polling cada 5 minutos
        const interval = setInterval(loadProfiles, 5 * 60 * 1000)
        return () => clearInterval(interval)
    }, [loadProfiles])

    // Incidencias gestionadas del MES seleccionado (independiente del rango temporal)
    useEffect(() => {
        let cancel = false
        ;(async () => {
            const [imY, imM] = incidentMonth.split('-').map(Number)
            const mesInicio = new Date(imY, imM - 1, 1, 0, 0, 0).toISOString()
            const mesFin = new Date(imY, imM, 1, 0, 0, 0).toISOString()
            // Ocultar gestionadas pre-migración (Beeping antiguo): nada anterior al 10-jun-2026
            const legacyCutoff = new Date(2026, 5, 10, 0, 0, 0).toISOString()
            let startGestionadas = mesInicio > legacyCutoff ? mesInicio : legacyCutoff
            // Seguimiento continuo: en el mes ACTUAL arrastra hasta 30 días atrás, para que a principio
            // de mes NO se corte y se sigan viendo las gestionadas de días anteriores (aún "por ahí").
            const _actualStr = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`
            if (incidentMonth === _actualStr) {
                const rolling = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
                const rollingB = rolling > legacyCutoff ? rolling : legacyCutoff
                if (rollingB < startGestionadas) startGestionadas = rollingB
            }
            const { data } = await supabase
                .from('client_risk_profiles')
                .select('*')
                .not('incident_resolved_at', 'is', null)
                .gte('incident_resolved_at', startGestionadas)
                .lt('incident_resolved_at', mesFin)
                .order('incident_resolved_at', { ascending: false })
                .limit(500)
            if (!cancel) setResolvedIncidentsMonth(data || [])

            // KPIs del mes — TODO sobre la MISMA cohorte (pedidos CREADOS en el mes) para que cuadre.
            // % entrega = entregados/enviados desde entregas_diarias (= Facturación).
            // % a incidencia y % recuperadas = sobre los pedidos del mes que tuvieron incidencia
            //   (incident_notifications = registro permanente; un pedido entregado/gestionado SIGUE siendo incidencia).
            const mesInicioDate = `${imY}-${String(imM).padStart(2, '0')}-01`
            const nY = imM === 12 ? imY + 1 : imY, nM = imM === 12 ? 1 : imM + 1
            const mesFinDate = `${nY}-${String(nM).padStart(2, '0')}-01`
            // Corte pre-migración (Beeping antiguo): KPIs solo desde el 10-jun-2026 (miércoles) incluido
            const startFechaDate = mesInicioDate > '2026-06-10' ? mesInicioDate : '2026-06-10'
            const SHIPPED = ['enviado', 'entregado', 'devuelto', 'incidencia']
            // % a incidencia sobre el MES COMPLETO (no la ventana corta desde 10-jun): la ventana
            // reciente sobre-representa incidencias (se registran al instante; las entregas limpias
            // tardan en marcarse → lag COD), inflando el ratio (~74%). El mes completo da ~49,5%.
            const [profRes, incNamesRes, edRes] = await Promise.all([
                supabase.from('client_risk_profiles').select('shopify_order_name,resolution_status').gte('created_at', mesInicio).lt('created_at', mesFin),
                supabase.from('incident_notifications').select('shopify_order_name'),
                supabase.from('entregas_diarias').select('enviados,entregados,devueltos').gte('fecha', startFechaDate).lt('fecha', mesFinDate),
            ])
            if (!cancel) {
                const incSet = new Set((incNamesRes.data || []).map(n => n.shopify_order_name).filter(Boolean))
                const prof = profRes.data || []
                const ordersM = prof.length
                const profSent = prof.filter(p => SHIPPED.includes(p.resolution_status))
                const sentM = profSent.length
                // "Llegaron a entrega" = tuvieron un intento real (entregado, devuelto, o con incidencia).
                // Los que siguen 'enviado' SIN incidencia están aún en tránsito → no pueden fallar todavía.
                const reachedM = prof.filter(p => p.resolution_status === 'entregado' || p.resolution_status === 'devuelto' || incSet.has(p.shopify_order_name)).length
                const incM = profSent.filter(p => incSet.has(p.shopify_order_name)).length
                const incEntregadasM = prof.filter(p => p.resolution_status === 'entregado' && incSet.has(p.shopify_order_name)).length
                const enTransitoM = sentM - reachedM
                const ed = edRes.data || []
                const edSent = ed.reduce((s, r) => s + (r.enviados || 0), 0)
                const entrM = ed.reduce((s, r) => s + (r.entregados || 0), 0)
                const devM = ed.reduce((s, r) => s + (r.devueltos || 0), 0)
                setIncidentKpis({
                    ordersM, sentM, edSent, reachedM, entrM, devM, incM, incEntregadasM, enTransitoM,
                    pctEntrega: edSent > 0 ? Math.round(100 * entrM / edSent) : null,
                    // % a incidencia = incidencias sobre el total de ENVIADOS (creíble; antes dividía
                    // solo entre los que llegaron a entrega → inflaba a ~85%).
                    pctConversion: sentM > 0 ? Math.round(100 * incM / sentM) : null,
                    pctIncEntregadas: incM > 0 ? Math.round(100 * incEntregadasM / incM) : null,
                })
            }
        })()
        return () => { cancel = true }
    }, [incidentMonth, supabase])

    // Búsqueda global: cuando hay query, fetch a Supabase sin filtro de fecha (debounce 300ms)
    useEffect(() => {
        const q = searchQuery.trim()
        if (!q) {
            setGlobalSearchResults([])
            setSearching(false)
            return
        }
        setSearching(true)
        const timer = setTimeout(async () => {
            const escaped = q.replace(/[%,]/g, ' ')
            const pattern = `%${escaped}%`
            const { data, error } = await supabase
                .from('client_risk_profiles')
                .select('*')
                .or(`shopify_order_name.ilike.${pattern},client_name.ilike.${pattern},phone.ilike.${pattern},product_summary.ilike.${pattern},shipping_address_clean.ilike.${pattern},beeping_tracking_number.ilike.${pattern},raw_data->>tracking_number.ilike.${pattern}`)
                .order('created_at', { ascending: false })
                .limit(100)
            if (error) {
                console.error('Error en búsqueda global:', error)
                setGlobalSearchResults([])
            } else {
                setGlobalSearchResults(data || [])
            }
            setSearching(false)
        }, 300)
        return () => clearTimeout(timer)
    }, [searchQuery])

    // Detectar duplicados: desde BD (is_duplicate) + detección local (mismo teléfono con 2+ pedidos)
    const duplicatePhones = useMemo(() => {
        const dupes = {}
        // 1. Marcar los que vienen de la BD como duplicados
        profiles.forEach(p => {
            if (p.is_duplicate) {
                dupes[p.id] = {
                    others: p.duplicate_of || '',
                    sameProduct: true, // si la BD dice duplicado, es de producto
                }
            }
        })
        // 2. Detección local: mismo teléfono con mismo producto
        const phoneMap = {}
        profiles.forEach(p => {
            if (!p.phone) return
            if (!phoneMap[p.phone]) phoneMap[p.phone] = []
            phoneMap[p.phone].push(p)
        })
        Object.entries(phoneMap).forEach(([phone, orders]) => {
            if (orders.length < 2) return
            // Ordenar por fecha: más antiguo primero (el original)
            const sorted = orders.sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
            const hasSameProduct = sorted.some((a, ai) => 
                sorted.some((b, bi) => ai !== bi && 
                    a.product_summary && b.product_summary && 
                    a.product_summary === b.product_summary
                )
            )
            const original = sorted[0] // El más antiguo es el original
            // Solo marcar como duplicado los POSTERIORES, no el original
            sorted.forEach((o, idx) => {
                if (idx === 0) {
                    // El original: solo indicar que tiene duplicados (sin cancelar)
                    if (!dupes[o.id]) {
                        dupes[o.id] = {
                            others: sorted.filter(x => x.id !== o.id).map(x => x.shopify_order_name).join(', '),
                            sameProduct: false, // El original NO se cancela
                            isOriginal: true,
                        }
                    }
                } else {
                    // Los posteriores: sí son duplicados reales
                    if (!dupes[o.id]) {
                        dupes[o.id] = {
                            others: original.shopify_order_name,
                            sameProduct: hasSameProduct,
                            isOriginal: false,
                        }
                    }
                }
            })
        })
        return dupes
    }, [profiles])

    // Resolver resolución para cada perfil (incluyendo duplicados)
    const getResolucionWithDupes = useCallback((p) => {
        // La resolución = estado de TRACKING (el duplicado se marca con su propio badge, no aquí).
        return getResolucion(p)
    }, [duplicatePhones])

    // Filtrar
    const getLocalSemaforo = (p) => {
        // Falta número en dirección → amarillo (requiere supervisión)
        if (p.falta_numero) return 'amarillo'
        const bPct = p.beeping_delivery_pct
        const cPct = p.codify_delivery_pct
        const bSent = p.beeping_sent || 0
        const cSent = p.codify_sent || 0
        let combinedPct = null
        if (bPct !== null && bPct !== undefined && cPct !== null && cPct !== undefined && (bSent + cSent) > 0) {
            combinedPct = (bPct * bSent + cPct * cSent) / (bSent + cSent)
        } else {
            combinedPct = bPct ?? cPct ?? null
        }
        let s = p.semaforo || 'nuevo'
        if (combinedPct !== null && combinedPct !== undefined) {
            if (combinedPct >= 70) s = 'verde'
            else if (combinedPct >= 40) s = 'amarillo'
            else s = 'rojo'
        }
        return s
    }

    // Hoy en formato YYYY-MM-DD (zona local) para comparar con scheduled_ship_at (DATE)
    const todayStr = useMemo(() => {
        const d = new Date()
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }, [])

    // Split programados: hoy vs vencidos vs futuros
    const scheduledDue = useMemo(() => scheduledOrders.filter(p => p.scheduled_ship_at && p.scheduled_ship_at <= todayStr && isSchedulePending(p, todayStr)), [scheduledOrders, todayStr])
    const scheduledToday = useMemo(() => scheduledOrders.filter(p => p.scheduled_ship_at && p.scheduled_ship_at === todayStr), [scheduledOrders, todayStr])
    const scheduledPast = useMemo(() => scheduledOrders.filter(p => p.scheduled_ship_at && p.scheduled_ship_at < todayStr && isSchedulePending(p, todayStr)).sort((a, b) => b.scheduled_ship_at.localeCompare(a.scheduled_ship_at)), [scheduledOrders, todayStr])
    const scheduledFuture = useMemo(() => scheduledOrders.filter(p => p.scheduled_ship_at && p.scheduled_ship_at > todayStr), [scheduledOrders, todayStr])

    // Incidencias resueltas hoy (subset de la semana cargada)
    const resolvedIncidentsToday = useMemo(
        () => resolvedIncidentsMonth.filter(p => {
            if (!p.incident_resolved_at) return false
            const d = new Date(p.incident_resolved_at)
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === todayStr
        }),
        [resolvedIncidentsMonth, todayStr]
    )

    // Incidencias ACTIVAS que entraron HOY (por fecha de la notificación; fallback created_at del perfil).
    // Misma lógica de fecha que el separador "⚠️ Incidencias activas" de la tabla.
    const activeIncidentsToday = useMemo(() => {
        const incDateMap = {}
        incidentStats.forEach(n => { if (n.shopify_order_name && !incDateMap[n.shopify_order_name]) incDateMap[n.shopify_order_name] = n.created_at })
        return allIncidents.filter(p => {
            const base = incDateMap[p.shopify_order_name] || p.created_at
            if (!base) return false
            const d = new Date(base)
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === todayStr
        })
    }, [allIncidents, incidentStats, todayStr])

    // Metadatos del mes de incidencias seleccionado (label "Junio 2026", si es el mes actual)
    const incidentMonthMeta = useMemo(() => {
        const [y, m] = incidentMonth.split('-').map(Number)
        const now = new Date()
        const actualStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
        const lbl = new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
        return { label: lbl.charAt(0).toUpperCase() + lbl.slice(1), esActual: incidentMonth === actualStr, actualStr }
    }, [incidentMonth])

    const cambiarIncidentMonth = useCallback((delta) => {
        const [y, m] = incidentMonth.split('-').map(Number)
        const d = new Date(y, m - 1 + delta, 1)
        setIncidentMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
        setIncidentCatFilter(null)
    }, [incidentMonth])

    // Categoría de resolución de una incidencia (para los chips-filtro de la barra)
    const getIncidentCat = useCallback((p) => {
        let r = p.incident_resolution
        if (!r && p.chatwoot_status === 'reprogramar') r = 'reprogramar'
        if (!r) r = resolucionPorRespuesta(p)
        if (['reprogramar', 'direccion_incorrecta', 'revisar', 'falso_reparto', 'urgente_recuperar', 'incidencia_resuelta'].includes(r)) return r
        const notif = incidentStats.find(n => n.shopify_order_name === p.shopify_order_name)
        const cws = p.chatwoot_status
        const hasResponded = cws && cws !== 'sin_contacto' && cws !== 'esperando'
        if (notif || cws === 'esperando' || hasResponded) return 'esperando'
        return 'sin_contactar'
    }, [incidentStats])

    // Incidencia "de Beeping" = misma lógica que el badge de la fila (fuente de la incidencia,
    // NO el transportista): hay pedidos con trakium_order_id cuya incidencia la detectó Beeping
    // y sin beeping_tracking_number → deben ir a la pestaña Beeping igualmente.
    const esIncidenciaBeeping = useCallback((p) => {
        if (p.has_trakium_incident) return false
        const notif = incidentStats.find(n => n.shopify_order_name === p.shopify_order_name)
        return notif?.source !== 'trakium'
    }, [incidentStats])

    // Profiles con burbuja: incluye scheduledDue que no estén ya en profiles del rango actual
    const profilesWithBubble = useMemo(() => {
        const ids = new Set(profiles.map(p => p.id))
        const extra = scheduledDue.filter(p => !ids.has(p.id))
        return extra.length ? [...extra, ...profiles] : profiles
    }, [profiles, scheduledDue])

    const filtered = useMemo(() => {
        // Búsqueda global: ignora filtros de fecha y categoría
        if (searchQuery.trim()) {
            return globalSearchResults
        }

        if (filter === 'todos') return profilesWithBubble
        // "Revisar" engloba ambos casos que necesitan atención humana (revisar + cancelar)
        if (filter === 'revisar') return profilesWithBubble.filter(p => { const r = getResolucionWithDupes(p); return r === 'revisar' || r === 'cancelar' })
        if (filter === 'ok') return profilesWithBubble.filter(p => { const r = getResolucionWithDupes(p); return r !== 'cancelar' && r !== 'revisar' })
        if (filter === 'incidencia') {
            if (incidentSubtab === 'pendientes') return pinnedOrders.filter(p => (p.has_beeping_incident || p.has_trakium_incident) && !p.incident_archived_at)
            const esGestionadas = incidentSubtab === 'gestionadas'
            const esReprogramadas = incidentSubtab === 'reprogramadas'
            const esBeeping = incidentSubtab === 'beeping'
            const esArchivadas = incidentSubtab === 'archivadas'
            // Reprogramada = ya avisada a MRW por correo (y sin re-incidencia nueva posterior)
            const yaAvisadaMrw = (p) => Array.isArray(p.notes_log) && p.notes_log.some(n => n.type === 'mrw_email') && !p._reIncidentAfterEmail
            // Beeping vive en su propia pestaña (fuera de Activas/Reprogramadas)
            const esRespondidas = incidentSubtab === 'respondidas'
            let incList = esGestionadas ? resolvedIncidentsMonth
                : esArchivadas ? archivedIncidents
                : esBeeping ? allIncidents.filter(esIncidenciaBeeping)
                : esReprogramadas ? allIncidents.filter(p => yaAvisadaMrw(p) && !esIncidenciaBeeping(p))
                : esRespondidas ? allIncidents.filter(p => !yaAvisadaMrw(p) && !esIncidenciaBeeping(p) && esRespondidaCliente(p))
                : allIncidents.filter(p => !yaAvisadaMrw(p) && !esIncidenciaBeeping(p) && !esRespondidaCliente(p))
            // Filtro por categoría de resolución (chips clicables de la barra)
            if (incidentCatFilter) incList = incList.filter(p => getIncidentCat(p) === incidentCatFilter)
            if (esGestionadas) {
                if (outcomeFilter === 'todas') { /* mostrar todo */ }
                else if (outcomeFilter) incList = incList.filter(p => deliveryOutcome(p) === outcomeFilter)
                else incList = incList.filter(p => deliveryOutcome(p) !== 'entregado') // por defecto: ocultar entregadas
            }
            // Build lookup: shopify_order_name → incident notification date
            const incDateMap = {}
            incidentStats.forEach(n => {
                if (n.shopify_order_name && !incDateMap[n.shopify_order_name]) {
                    incDateMap[n.shopify_order_name] = n.created_at
                }
            })
            const getOrderNum = (p) => parseInt((p.shopify_order_name || '').replace(/\D/g, '')) || 0
            const sorted = [...incList]
            // Gestionadas: SIEMPRE por fecha de resolución (cuándo se cerró), lo más reciente primero
            if (esGestionadas) {
                const getResDate = (p) => p.incident_resolved_at || incDateMap[p.shopify_order_name] || p.created_at
                if (incidentSort === 'pedido_desc') sorted.sort((a, b) => getOrderNum(b) - getOrderNum(a))
                else if (incidentSort === 'pedido_asc') sorted.sort((a, b) => getOrderNum(a) - getOrderNum(b))
                else sorted.sort((a, b) => { // por fecha de resolución, lo más reciente primero
                    const diff = new Date(getResDate(b)) - new Date(getResDate(a))
                    return diff !== 0 ? diff : getOrderNum(b) - getOrderNum(a)
                })
                return sorted
            }
            // Activas: orden seleccionable por fecha de incidencia
            const getIncDate = (p) => incDateMap[p.shopify_order_name] || p.created_at
            const dayKeyOf = (p) => { const d = new Date(getIncDate(p)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
            // Ya gestionada por nosotros = correo a MRW enviado y sin re-incidencia posterior → al fondo de su día
            const mrwEmailed = (p) => Array.isArray(p.notes_log) && p.notes_log.some(n => n.type === 'mrw_email') && !p._reIncidentAfterEmail
            if (incidentSort === 'prioridad') {
                if (esBeeping || esArchivadas) {
                    // Pestañas Beeping/Archivadas: sin grupos de prioridad, solo por día (reciente primero)
                    sorted.sort((a, b) => new Date(getIncDate(b)) - new Date(getIncDate(a))
                        || getOrderNum(b) - getOrderNum(a))
                } else if (esReprogramadas) {
                    // Reprogramadas: arriba las avisadas hace 2+ días hábiles y aún sin entregar
                    // (MRW no las sacó a reparto → reclamar por WhatsApp); el resto por fecha de aviso
                    sorted.forEach(p => { p._prio = (p._bizDaysSinceEmail ?? 0) >= 2 ? 0 : 1 })
                    sorted.sort((a, b) => a._prio - b._prio
                        || (a._prio === 0
                            ? (b._bizDaysSinceEmail ?? 0) - (a._bizDaysSinceEmail ?? 0)
                            : (b._lastMrwEmailAt ?? 0) - (a._lastMrwEmailAt ?? 0))
                        || getOrderNum(b) - getOrderNum(a))
                } else {
                    // Activas: 1º re-incidencias (2º+ intento), 2º LOPI con respuesta del cliente
                    // (accionable → avisar a MRW), 3º LOPI esperando respuesta. Beeping va en su pestaña.
                    // Dentro de cada grupo, por día (más reciente primero, como el orden clásico).
                    const respondida = (p) => !['esperando', 'sin_contactar'].includes(getIncidentCat(p))
                    sorted.forEach(p => {
                        p._prio = (p._attemptCount || 1) >= 2 ? 0
                            : respondida(p) ? 1 : 2
                    })
                    sorted.sort((a, b) => a._prio - b._prio
                        || new Date(getIncDate(b)) - new Date(getIncDate(a))
                        || getOrderNum(b) - getOrderNum(a))
                }
                return sorted
            }
            if (incidentSort === 'fecha_desc') sorted.sort((a, b) => {
                if (dayKeyOf(a) !== dayKeyOf(b)) return new Date(getIncDate(b)) - new Date(getIncDate(a)) // día más reciente primero
                const ea = mrwEmailed(a) ? 1 : 0, eb = mrwEmailed(b) ? 1 : 0
                if (ea !== eb) return ea - eb // dentro del día: pendientes (0) antes que emailadas (1)
                const diff = new Date(getIncDate(b)) - new Date(getIncDate(a))
                return diff !== 0 ? diff : getOrderNum(b) - getOrderNum(a)
            })
            else if (incidentSort === 'fecha_asc') sorted.sort((a, b) => {
                if (dayKeyOf(a) !== dayKeyOf(b)) return new Date(getIncDate(a)) - new Date(getIncDate(b)) // día más antiguo primero
                const ea = mrwEmailed(a) ? 1 : 0, eb = mrwEmailed(b) ? 1 : 0
                if (ea !== eb) return ea - eb // dentro del día: pendientes antes que emailadas
                const diff = new Date(getIncDate(a)) - new Date(getIncDate(b))
                return diff !== 0 ? diff : getOrderNum(a) - getOrderNum(b)
            })
            else if (incidentSort === 'pedido_desc') sorted.sort((a, b) => getOrderNum(b) - getOrderNum(a))
            else if (incidentSort === 'pedido_asc') sorted.sort((a, b) => getOrderNum(a) - getOrderNum(b))
            // Activas = solo to-do (sin avisar a MRW). Las gestionadas van en su propia pestaña.
            return sorted
        }
        if (filter === 'pendiente') return pinnedOrders.filter(p => !(p.has_beeping_incident || p.has_trakium_incident))
        if (filter === 'programado') return scheduledDue // listado principal solo hoy + vencidos; los futuros van en la sección "Próximos"
        if (filter === 'conf_pend') return confirmedPending // confirmados sin enviar — ya vienen ordenados del más viejo al más nuevo
        if (filter === 'env_atascado') return stuckShipped // enviados >7 días sin resolver — del más antiguo al más nuevo
        if (filter === 'acept_pend') return stuckAccepted // aceptados en Lobby +48h sin envío generado — del más antiguo al más nuevo
        // Filtro por ESTADO DE ENVÍO (tracking): st_pendiente / st_pend_envio / st_enviado / st_entregado / st_devuelto / st_cancelado
        if (filter.startsWith('st_')) { const st = filter.slice(3); return profilesWithBubble.filter(p => getResolucion(p) === st) }
        return profilesWithBubble.filter(p => getLocalSemaforo(p) === filter)
    }, [profilesWithBubble, allIncidents, archivedIncidents, resolvedIncidentsToday, resolvedIncidentsMonth, incidentSubtab, incidentSort, incidentCatFilter, outcomeFilter, getIncidentCat, esIncidenciaBeeping, incidentStats, pinnedOrders, scheduledDue, confirmedPending, stuckShipped, stuckAccepted, filter, searchQuery, globalSearchResults, getResolucionWithDupes])

    // KPIs — "revisar" agrupa los que necesitan atención humana (revisar + cancelar)
    const counts = useMemo(() => {
        const c = { total: profiles.length, verde: 0, revisar: 0, nuevo: 0, incidencia: 0, ok: 0, pendiente: 0, programado: 0, t_pendiente: 0, t_pend_envio: 0, t_enviado: 0, t_entregado: 0, t_devuelto: 0, t_cancelado: 0 }
        profiles.forEach(p => {
            const s = getLocalSemaforo(p)
            if (s === 'verde') c.verde++
            else if (s === 'nuevo') c.nuevo++
            const res = getResolucionWithDupes(p)
            if (res === 'cancelar' || res === 'revisar') c.revisar++
            else c.ok++
            if (c['t_' + res] !== undefined) c['t_' + res]++
        })
        c.incidencia = allIncidents.length
        c.pendiente = pinnedOrders.filter(p => !(p.has_beeping_incident || p.has_trakium_incident)).length
        c.programado = scheduledOrders.filter(p => isSchedulePending(p, todayStr)).length
        return c
    }, [profiles, allIncidents, pinnedOrders, getResolucionWithDupes, scheduledOrders, todayStr])

    // Toggle expandir fila
    const toggleExpand = (id) => {
        setExpandedId(prev => prev === id ? null : id)
    }

    // Marcar respuesta de carrito abandonado como atendida → desaparece del banner ATC
    const markCartAtendido = useCallback(async (cartId) => {
        const { error } = await supabase
            .from('abandoned_carts')
            .update({ atendido_at: new Date().toISOString() })
            .eq('id', cartId)
        if (!error) setCartAlerts(prev => prev.filter(c => c.id !== cartId))
    }, [supabase])

    // Marcar/desmarcar pedido para revisión manual
    const toggleManualReview = useCallback(async (profileId, currentlyReviewed, note = '') => {
        const newValue = !currentlyReviewed
        const updates = { manual_review: newValue }
        if (newValue && note) updates.manual_review_note = note
        if (!newValue) updates.manual_review_note = null
        const { error } = await supabase
            .from('client_risk_profiles')
            .update(updates)
            .eq('id', profileId)
        if (!error) {
            setProfiles(prev => prev.map(p => p.id === profileId ? { ...p, ...updates } : p))
            setAllIncidents(prev => prev.map(p => p.id === profileId ? { ...p, ...updates } : p))
        }
        setReviewModalId(null)
        setReviewNote('')
    }, [supabase])

    // Marcar/desmarcar pedido como fijado para revisión (persistente, NO caduca)
    const togglePinnedReview = useCallback(async (profileId, currentlyPinned, note = '') => {
        const newValue = !currentlyPinned
        const updates = { pinned_review: newValue }
        if (newValue) {
            updates.pinned_review_note = note || null
            updates.pinned_review_at = new Date().toISOString()
        } else {
            updates.pinned_review_note = null
            updates.pinned_review_at = null
        }
        const { error } = await supabase
            .from('client_risk_profiles')
            .update(updates)
            .eq('id', profileId)
        if (!error) {
            const updater = prev => prev.map(p => p.id === profileId ? { ...p, ...updates } : p)
            setProfiles(updater)
            setAllIncidents(updater)
            if (newValue) {
                // Añadir a pinnedOrders si no existe
                const existing = [...pinnedOrders, ...profiles, ...allIncidents].find(p => p.id === profileId)
                if (existing) {
                    setPinnedOrders(prev => {
                        if (prev.some(p => p.id === profileId)) return prev.map(p => p.id === profileId ? { ...p, ...updates } : p)
                        return [{ ...existing, ...updates }, ...prev]
                    })
                }
            } else {
                setPinnedOrders(prev => prev.filter(p => p.id !== profileId))
            }
        }
        setPinnedModalId(null)
        setPinnedNote('')
    }, [supabase, pinnedOrders, profiles, allIncidents])

    // Resolver un pedido fijado (moverlo a resueltos)
    const resolvePinnedOrder = useCallback(async (profileId, note = '') => {
        const profile = pinnedOrders.find(p => p.id === profileId)
        if (!profile) return
        const updates = {
            pinned_resolved_at: new Date().toISOString(),
            pinned_review_note: note ? `${profile.pinned_review_note ? profile.pinned_review_note + ' → ' : ''}Resuelto: ${note}` : profile.pinned_review_note,
        }
        const { error } = await supabase
            .from('client_risk_profiles')
            .update(updates)
            .eq('id', profileId)
        if (!error) {
            // Mover de activos a resueltos
            const resolved = { ...profile, ...updates }
            setPinnedOrders(prev => prev.filter(p => p.id !== profileId))
            setPinnedResolved(prev => [resolved, ...prev])
            // Log en historial de resoluciones
            await supabase.from('resolution_history').insert({
                profile_id: profile.id,
                shopify_order_name: profile.shopify_order_name,
                client_name: profile.client_name,
                phone: profile.phone,
                product_summary: profile.product_summary,
                order_total: profile.order_total,
                previous_resolution: 'pinned',
                previous_status: profile.pinned_review_note || 'Fijado',
                new_resolution: 'pinned_resolved',
                new_status: note || 'Resuelto',
                resolved_by: 'manual',
                note: note || null,
            })
        }
        setResolveModalId(null)
        setResolveNote('')
    }, [supabase, pinnedOrders])

    // Programar / desprogramar envío en una fecha futura
    const toggleScheduledShip = useCallback(async (profileId, date, note = '') => {
        // date null o '' = marcar como completado (mantiene historial)
        const updates = date
            ? { scheduled_ship_at: date, scheduled_ship_note: note || null, scheduled_ship_set_at: new Date().toISOString(), scheduled_ship_done_at: null }
            : { scheduled_ship_done_at: new Date().toISOString() }
        const { error } = await supabase
            .from('client_risk_profiles')
            .update(updates)
            .eq('id', profileId)
        if (!error) {
            const updater = prev => prev.map(p => p.id === profileId ? { ...p, ...updates } : p)
            setProfiles(updater)
            setAllIncidents(updater)
            setPinnedOrders(updater)
            if (date) {
                // Añadir/actualizar en scheduledOrders
                const existing = [...scheduledOrders, ...profiles, ...allIncidents, ...pinnedOrders].find(p => p.id === profileId)
                if (existing) {
                    setScheduledOrders(prev => {
                        if (prev.some(p => p.id === profileId)) return prev.map(p => p.id === profileId ? { ...p, ...updates } : p).sort((a, b) => (a.scheduled_ship_at || '').localeCompare(b.scheduled_ship_at || ''))
                        return [...prev, { ...existing, ...updates }].sort((a, b) => (a.scheduled_ship_at || '').localeCompare(b.scheduled_ship_at || ''))
                    })
                }
            } else {
                // Mover a historial (quitar de activos)
                setScheduledOrders(prev => prev.filter(p => p.id !== profileId))
                // Añadir al historial local
                const done = [...scheduledOrders, ...profiles, ...allIncidents, ...pinnedOrders].find(p => p.id === profileId)
                if (done) setScheduledHistory(prev => [{ ...done, ...updates }, ...prev])
            }
        }
        setScheduleModalId(null)
        setScheduleDate('')
        setScheduleNote('')
    }, [supabase, scheduledOrders, profiles, allIncidents, pinnedOrders])

    // Registrar resolución en historial
    const logResolution = useCallback(async (profile, newResolution, newStatus, note = '') => {
        await supabase.from('resolution_history').insert({
            profile_id: profile.id,
            shopify_order_name: profile.shopify_order_name,
            client_name: profile.client_name,
            phone: profile.phone,
            product_summary: profile.product_summary,
            order_total: profile.order_total,
            previous_resolution: profile.resolution_status || null,
            previous_status: profile.semaforo || null,
            new_resolution: newResolution,
            new_status: newStatus,
            resolved_by: 'manual',
            note: note || null,
        })
    }, [supabase])

    // === Archivar incidencia (solo admin) ===
    // La aparta a la pestaña 🗃️ Archivadas SIN resolverla (recogida en oficina, vacaciones…).
    // No toca incident_resolution ni notes_log: el flujo de ATC/Cerebro sigue intacto.
    const archiveIncident = useCallback(async (p) => {
        const note = window.prompt(`Archivar ${p.shopify_order_name || 'incidencia'} — motivo (opcional):`, p.incident_archive_note || '')
        if (note === null) return // cancelado
        const archivedAt = new Date().toISOString()
        const archiveNote = note.trim() || null
        const { error } = await supabase
            .from('client_risk_profiles')
            .update({ incident_archived_at: archivedAt, incident_archive_note: archiveNote })
            .eq('id', p.id)
        if (error) { alert('Error al archivar: ' + error.message); return }
        const updated = { ...p, incident_archived_at: archivedAt, incident_archive_note: archiveNote }
        setAllIncidents(prev => prev.filter(x => x.id !== p.id))
        setArchivedIncidents(prev => [updated, ...prev.filter(x => x.id !== p.id)])
    }, [supabase])

    const unarchiveIncident = useCallback(async (p) => {
        const { error } = await supabase
            .from('client_risk_profiles')
            .update({ incident_archived_at: null, incident_archive_note: null })
            .eq('id', p.id)
        if (error) { alert('Error al desarchivar: ' + error.message); return }
        const updated = { ...p, incident_archived_at: null, incident_archive_note: null }
        setArchivedIncidents(prev => prev.filter(x => x.id !== p.id))
        setAllIncidents(prev => [updated, ...prev.filter(x => x.id !== p.id)])
    }, [supabase])

    // === Guardar nota de incidencia ===
    // Añade una entrada nueva al log de notas (notes_log jsonb), sin sobrescribir las anteriores
    const addIncidentNote = useCallback(async (profileId, noteText, currentLog) => {
        const trimmed = (noteText || '').trim()
        if (!trimmed) { setEditingNoteId(null); setEditingNoteText(''); return }
        setSavingNote(true)
        // Releer notes_log de BD justo antes de escribir: la fila en pantalla puede ser una
        // copia vieja (p. ej. resultados del buscador global, que no se re-parchean) y el
        // guardado machacaría notas añadidas entre medias — así se perdían las notas 📧 de MRW.
        const { data: freshRow } = await supabase
            .from('client_risk_profiles')
            .select('notes_log')
            .eq('id', profileId)
            .single()
        const baseLog = Array.isArray(freshRow?.notes_log) ? freshRow.notes_log : (Array.isArray(currentLog) ? currentLog : [])
        const newLog = [...baseLog, { d: new Date().toISOString(), t: trimmed }]
        const { error } = await supabase
            .from('client_risk_profiles')
            .update({ notes_log: newLog })
            .eq('id', profileId)
        if (!error) {
            const patch = p => p.id === profileId ? { ...p, notes_log: newLog } : p
            setProfiles(prev => prev.map(patch))
            setAllIncidents(prev => prev.map(patch))
            setResolvedIncidentsMonth(prev => prev.map(patch))
            setPinnedOrders(prev => prev.map(patch))
            setGlobalSearchResults(prev => prev.map(patch))
        } else {
            setWaToast({ type: 'error', message: `❌ No se pudo guardar la nota (${error.message}) — reintenta` })
            setTimeout(() => setWaToast(null), 5000)
        }
        setSavingNote(false)
        setEditingNoteId(null)
        setEditingNoteText('')
    }, [supabase])

    // === WhatsApp Reactivación — enviar plantilla ===
    const sendWhatsAppTemplate = useCallback(async (phone, note, profile) => {
        setWaSending(true)
        try {
            const resp = await fetch('https://n8n.srv1263185.hstgr.cloud/webhook/lovia-wa-reactivacion', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    phone: phone,
                    note: note || '',
                    chatwoot_conversation_id: profile?.chatwoot_conversation_id || '',
                    order_name: profile?.shopify_order_name || '',
                    client_name: profile?.client_name || '',
                }),
            })
            if (resp.ok) {
                setWaToast({ type: 'success', message: `✅ Plantilla enviada a ${phone}` })
                // Actualizar estado local para mostrar 📨
                const now = new Date().toISOString()
                setProfiles(prev => prev.map(pr =>
                    pr.id === profile?.id ? { ...pr, wa_reactivation_sent_at: now } : pr
                ))
            } else {
                setWaToast({ type: 'error', message: `❌ Error al enviar (${resp.status})` })
            }
        } catch (e) {
            setWaToast({ type: 'error', message: `❌ Error de conexión: ${e.message}` })
        }
        setWaSending(false)
        setWaModalProfile(null)
        setWaNote('')
        setWaPhone('')
        // Auto-dismiss toast
        setTimeout(() => setWaToast(null), 4000)
    }, [])

    // === Email a MRW — enviar correo + dejar nota de seguimiento ===
    const sendMrwEmail = useCallback(async (profile, { to, subject, tracking, pedido, destinatario, mensaje, files }) => {
        if (!profile) return
        // Evita doble envío por doble clic (el estado de React tarda un render en bloquear el botón)
        if (typeof window !== 'undefined') {
            if (window.__mrwSendingLock) return
            window.__mrwSendingLock = true
        }
        setMrwSending(true)
        try {
            const body = composeMrwBody({ tracking, pedido, destinatario, mensaje })
            const orderName = pedido || profile.shopify_order_name || ''
            const fileList = Array.isArray(files) ? files : []
            let resp
            if (fileList.length) {
                // Con adjunto: FormData. El nodo Gmail adjunta TODOS los binarios (data0, data1, …)
                const fd = new FormData()
                fd.append('to', to); fd.append('subject', subject); fd.append('body', body)
                fd.append('order_name', orderName); fd.append('tracking', tracking || '')
                fd.append('profile_id', profile.id || ''); fd.append('has_file', 'true')
                fileList.forEach((f, i) => fd.append(`data${i}`, f, f.name))
                resp = await fetch(MRW_WEBHOOK, { method: 'POST', body: fd })
            } else {
                resp = await fetch(MRW_WEBHOOK, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ to, subject, body, order_name: orderName, tracking: tracking || '', profile_id: profile.id || '' }),
                })
            }
            if (resp.ok) {
                // Nota de seguimiento tipo 'mrw_email' → emoji 📧 + badge en la fila
                // Guardar el CUERPO COMPLETO del correo tal cual se envía (cabecera Nº envío/Pedido/
                // Destinatario + mensaje), no solo lo tecleado, para que la nota refleje el email entero.
                const noteText = `Correo a MRW → ${to}${fileList.length ? ` 📎 ${fileList.length} imagen${fileList.length > 1 ? 'es' : ''}` : ''}\n${body}`
                // Releer notes_log fresco de BD antes de anexar: el perfil del modal puede ser una
                // copia vieja (buscador global) y sobrescribiría notas añadidas después.
                const { data: freshRow } = await supabase
                    .from('client_risk_profiles')
                    .select('notes_log')
                    .eq('id', profile.id)
                    .single()
                const baseLog = Array.isArray(freshRow?.notes_log) ? freshRow.notes_log : (Array.isArray(profile.notes_log) ? profile.notes_log : [])
                const newLog = [...baseLog, { d: new Date().toISOString(), t: noteText, type: 'mrw_email' }]
                const { error: noteError } = await supabase.from('client_risk_profiles').update({ notes_log: newLog }).eq('id', profile.id)
                const patch = pr => pr.id === profile.id ? { ...pr, notes_log: newLog } : pr
                setProfiles(prev => prev.map(patch))
                setAllIncidents(prev => prev.map(patch))
                setResolvedIncidentsMonth(prev => prev.map(patch))
                setPinnedOrders(prev => prev.map(patch))
                setGlobalSearchResults(prev => prev.map(patch))
                if (noteError) {
                    // El correo SÍ salió — avisar de que solo falló el registro para que no lo reenvíe
                    setWaToast({ type: 'error', message: `📧 Correo ENVIADO a MRW, pero no se pudo registrar la nota (${noteError.message}). NO reenviar.` })
                } else {
                    setWaToast({ type: 'success', message: `📧 Correo enviado a MRW (${to})` })
                }
            } else {
                setWaToast({ type: 'error', message: `❌ Error al enviar correo (${resp.status})` })
            }
        } catch (e) {
            // Ojo: si falla la conexión al recibir la respuesta, el correo puede haber salido igualmente
            setWaToast({ type: 'error', message: (Array.isArray(files) && files.length)
                ? `❌ No se pudo subir la imagen adjunta (${e.message}). Si no aparece el badge 📧, el correo no salió: quita la imagen, vuelve a adjuntarla y reenvía.`
                : `❌ Error de conexión: ${e.message}. El correo PUEDE haberse enviado — comprueba el badge 📧 antes de reenviar.` })
        }
        setMrwSending(false)
        if (typeof window !== 'undefined') window.__mrwSendingLock = false
        setMrwModalProfile(null)
        setMrwFiles([])
        setTimeout(() => setWaToast(null), 4500)
    }, [supabase])

    // === Códigos Postales — data loading ===
    const loadCpData = useCallback(async () => {
        setCpLoading(true)
        const now = new Date()
        let since = null
        if (cpRange !== 'todo') {
            const days = parseInt(cpRange)
            since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString()
        }
        let query = supabase
            .from('client_risk_profiles')
            .select('shipping_address_raw, order_total, product_summary, beeping_sent, beeping_delivered, beeping_returned, codify_sent, codify_delivered, codify_returned, resolution_status, created_at')
        if (since) query = query.gte('created_at', since)
        query = query.order('created_at', { ascending: false })
        const { data, error } = await query
        if (!error) setCpData(data || [])
        setCpLoading(false)
    }, [cpRange]) // eslint-disable-line

    useEffect(() => {
        if (activeTab === 'codigos') loadCpData()
    }, [activeTab, loadCpData])

    // Extraer productos únicos de cpData
    const cpProducts = useMemo(() => {
        const set = new Set()
        cpData.forEach(p => { if (p.product_summary) set.add(p.product_summary) })
        return [...set].sort()
    }, [cpData])

    // === Códigos Postales — aggregation ===
    const cpAggregated = useMemo(() => {
        // Filter by product
        let data = cpData
        if (cpProducto !== 'todos') data = data.filter(p => p.product_summary === cpProducto)

        // Build province map
        const provMap = {} // key: prefix (2 digits)
        const cpMap = {}   // key: full CP (5 digits)

        data.forEach(p => {
            const cp = extractCP(p.shipping_address_raw)
            if (!cp) return
            const prefix = cp.substring(0, 2)
            const precio = parseOrderTotal(p.order_total)
            const totalSent = (p.beeping_sent || 0) + (p.codify_sent || 0)
            const delivered = (p.beeping_delivered || 0) + (p.codify_delivered || 0)
            const returned = (p.beeping_returned || 0) + (p.codify_returned || 0)
            // Skip if never sent (cancelados pre-envío)
            const isEntregado = delivered > 0 || p.resolution_status === 'entregado'
            const isDevuelto = returned > 0
            const isPending = totalSent > 0 && !isEntregado && !isDevuelto

            // Province
            if (!provMap[prefix]) provMap[prefix] = { prefix, nombre: PROVINCIAS[prefix] || prefix, total: 0, entregados: 0, devueltos: 0, pendientes: 0, ingresos: 0, perdido: 0, cps: {} }
            const prov = provMap[prefix]
            prov.total++
            if (isEntregado) { prov.entregados++; prov.ingresos += precio }
            if (isDevuelto) { prov.devueltos++; prov.perdido += precio }
            if (isPending) prov.pendientes++

            // CP detail
            if (!prov.cps[cp]) prov.cps[cp] = { cp, total: 0, entregados: 0, devueltos: 0, pendientes: 0, ingresos: 0, perdido: 0 }
            const cpRow = prov.cps[cp]
            cpRow.total++
            if (isEntregado) { cpRow.entregados++; cpRow.ingresos += precio }
            if (isDevuelto) { cpRow.devueltos++; cpRow.perdido += precio }
            if (isPending) cpRow.pendientes++
        })

        // Convert to array, compute rates, filter by min
        let provArr = Object.values(provMap)
            .map(p => ({
                ...p,
                tasa: (p.entregados + p.devueltos) > 0 ? (p.entregados / (p.entregados + p.devueltos)) * 100 : null,
                cps: Object.values(p.cps).map(c => ({
                    ...c,
                    tasa: (c.entregados + c.devueltos) > 0 ? (c.entregados / (c.entregados + c.devueltos)) * 100 : null,
                })),
            }))
            .filter(p => p.total >= cpMinPedidos)

        // Sort
        const { col, dir } = cpSort
        const sortKey = { provincia: 'nombre', pedidos: 'total', entregados: 'entregados', devueltos: 'devueltos', tasa: 'tasa', ingresos: 'ingresos', perdido: 'perdido' }[col] || 'total'
        provArr.sort((a, b) => {
            const va = a[sortKey] ?? -1, vb = b[sortKey] ?? -1
            return dir === 'asc' ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1)
        })

        // Sort CPs inside each province
        provArr.forEach(p => p.cps.sort((a, b) => b.total - a.total))

        return provArr
    }, [cpData, cpProducto, cpMinPedidos, cpSort])

    // CP KPIs
    const cpKpis = useMemo(() => {
        const totalProv = cpAggregated.length
        const allEnt = cpAggregated.reduce((s, p) => s + p.entregados, 0)
        const allDev = cpAggregated.reduce((s, p) => s + p.devueltos, 0)
        const globalTasa = (allEnt + allDev) > 0 ? (allEnt / (allEnt + allDev)) * 100 : null
        const withMin5 = cpAggregated.filter(p => p.total >= 5 && p.tasa !== null)
        const mejor = withMin5.length > 0 ? withMin5.reduce((best, p) => p.tasa > best.tasa ? p : best, withMin5[0]) : null
        const peor = withMin5.length > 0 ? withMin5.reduce((worst, p) => p.tasa < worst.tasa ? p : worst, withMin5[0]) : null
        const totalIngresos = cpAggregated.reduce((s, p) => s + p.ingresos, 0)
        const totalPerdido = cpAggregated.reduce((s, p) => s + p.perdido, 0)
        return { totalProv, globalTasa, mejor, peor, totalIngresos, totalPerdido, allEnt, allDev }
    }, [cpAggregated])

    const handleCpSort = (col) => {
        setCpSort(prev => prev.col === col ? { col, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { col, dir: 'desc' })
    }
    const fmtEur = (v) => v.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' €'
    const tasaColor = (t) => t === null ? 'var(--text-muted)' : t >= 75 ? '#10B981' : t >= 50 ? '#F59E0B' : '#EF4444'

    return (
        <div>
            {/* Header */}
            <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
                <div>
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>
                        🚦 Semáforo
                    </h1>
                    <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
                        datos de Beeping
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    {/* Entregados/Devueltos hoy */}
                    <button onClick={() => { setShowDeliveryModal(showDeliveryModal === 'entregados' ? null : 'entregados'); setShowRecoveryModal(false) }}
                        className="card transition-all flex items-center gap-1.5"
                        style={{
                            padding: '0.35rem 0.6rem',
                            borderColor: showDeliveryModal === 'entregados' ? '#10B981' : undefined,
                            boxShadow: showDeliveryModal === 'entregados' ? '0 0 12px rgba(16,185,129,0.15)' : undefined,
                        }}>
                        <span className="text-base font-bold" style={{ color: '#10B981' }}>{deliveryStats.entregados.length}</span>
                        <span className="text-[9px] uppercase font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>Entregados</span>
                    </button>
                    <button onClick={() => { setShowDeliveryModal(showDeliveryModal === 'devueltos' ? null : 'devueltos'); setShowRecoveryModal(false) }}
                        className="card transition-all flex items-center gap-1.5"
                        style={{
                            padding: '0.35rem 0.6rem',
                            borderColor: showDeliveryModal === 'devueltos' ? '#EF4444' : undefined,
                            boxShadow: showDeliveryModal === 'devueltos' ? '0 0 12px rgba(239,68,68,0.15)' : undefined,
                        }}>
                        <span className="text-base font-bold" style={{ color: '#EF4444' }}>{deliveryStats.devueltos.length}</span>
                        <span className="text-[9px] uppercase font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>Devueltos</span>
                    </button>
                    {/* Recuperados (carritos abandonados) */}
                    <button onClick={() => { setShowRecoveryModal(!showRecoveryModal); setShowDeliveryModal(null) }}
                        className="card transition-all flex items-center gap-1.5"
                        style={{
                            padding: '0.35rem 0.6rem',
                            borderColor: showRecoveryModal ? '#8B5CF6' : undefined,
                            boxShadow: showRecoveryModal ? '0 0 12px rgba(139,92,246,0.18)' : undefined,
                        }}
                        title={`${recoveryStats.recovered} recuperados · ${recoveryStats.replied} respondieron · ${recoveryStats.total} WAs enviados · ${recoveryStats.pending} pendientes`}
                    >
                        <span className="text-base font-bold" style={{ color: '#8B5CF6' }}>{recoveryStats.recovered}/{recoveryStats.total}</span>
                        <span className="text-[9px] uppercase font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>
                            ♻️ Recup · {recoveryStats.total > 0 ? Math.round((recoveryStats.recovered / recoveryStats.total) * 100) : 0}%
                        </span>
                        {recoveryStats.repliedPending > 0 && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded animate-pulse"
                                style={{ backgroundColor: 'rgba(16,185,129,0.18)', color: '#10B981' }}
                                title={`${recoveryStats.repliedPending} cliente(s) respondieron y siguen sin comprar — atiéndelos`}>
                                💬 {recoveryStats.repliedPending}
                            </span>
                        )}
                    </button>
                    {/* (botón de WhatsApp manual eliminado — cada pedido ya tiene sus propios botones) */}
                    {/* Buscador de pedidos */}
                    <div style={{ position: 'relative' }}>
                        <input
                            type="text"
                            className="form-input text-xs"
                            placeholder="🔍 Buscar pedido, cliente, tfno, tracking..."
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            style={{
                                width: '200px',
                                paddingRight: searchQuery ? '28px' : '8px',
                                backgroundColor: searchQuery ? 'rgba(59,130,246,0.08)' : undefined,
                                borderColor: searchQuery ? 'rgba(59,130,246,0.3)' : undefined,
                            }}
                        />
                        {searchQuery && (
                            <button
                                onClick={() => setSearchQuery('')}
                                style={{
                                    position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)',
                                    background: 'none', border: 'none', cursor: 'pointer',
                                    color: 'var(--text-muted)', fontSize: '14px', lineHeight: 1,
                                }}
                            >✕</button>
                        )}
                    </div>
                    {/* Separador */}
                    <div style={{ width: '1px', backgroundColor: 'var(--border-color)', margin: '0 2px', alignSelf: 'stretch' }} />
                    {/* Chips de fecha rápidos + calendario custom */}
                    <div className="flex items-center gap-1" style={{ flexWrap: 'wrap' }}>
                        {[
                            { key: 'hoy', label: 'Hoy' },
                            { key: 'ayer', label: 'Ayer' },
                        ].map(opt => (
                            <button key={opt.key}
                                onClick={() => { setTimeRange(opt.key); setCustomDate(''); setCustomDateEnd(''); setShowCalendar(false); setLoading(true) }}
                                className="text-[10px] font-semibold px-2 py-1 rounded transition-all"
                                style={{
                                    backgroundColor: timeRange === opt.key ? 'rgba(59,130,246,0.15)' : 'transparent',
                                    color: timeRange === opt.key ? '#60A5FA' : 'var(--text-muted)',
                                    border: timeRange === opt.key ? '1px solid rgba(59,130,246,0.3)' : '1px solid transparent',
                                    cursor: 'pointer',
                                }}
                            >{opt.label}</button>
                        ))}
                        {/* Botón calendario + label de período */}
                        <div style={{ position: 'relative' }}>
                            <button
                                onClick={() => setShowCalendar(!showCalendar)}
                                className="text-[10px] font-semibold px-2 py-1 rounded transition-all flex items-center gap-1"
                                style={{
                                    backgroundColor: (timeRange === 'custom' || timeRange === 'range' || timeRange === 'semana' || timeRange === 'mes') ? 'rgba(59,130,246,0.15)' : 'transparent',
                                    color: (timeRange === 'custom' || timeRange === 'range' || timeRange === 'semana' || timeRange === 'mes') ? '#60A5FA' : 'var(--text-muted)',
                                    border: (timeRange === 'custom' || timeRange === 'range' || timeRange === 'semana' || timeRange === 'mes') ? '1px solid rgba(59,130,246,0.3)' : '1px solid transparent',
                                    cursor: 'pointer',
                                }}
                            >
                                📅 {(timeRange === 'custom' && customDate)
                                    ? new Date(customDate + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
                                    : (timeRange === 'range' && customDate)
                                        ? `${new Date(customDate + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })} → ${customDateEnd ? new Date(customDateEnd + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : 'hoy'}`
                                        : timeRange === 'semana' ? '7 días'
                                        : timeRange === 'mes' ? '30 días'
                                        : 'Fecha'
                                }
                            </button>
                            {/* Calendario dropdown */}
                            {showCalendar && (() => {
                                const todayDate = new Date()
                                const todayStr = todayDate.toISOString().split('T')[0]
                                const cy = calViewRef.current.year
                                const cm = calViewRef.current.month
                                const firstDay = new Date(cy, cm, 1)
                                const startWeekday = (firstDay.getDay() + 6) % 7
                                const daysInMonth = new Date(cy, cm + 1, 0).getDate()
                                const prevMonthDays = new Date(cy, cm, 0).getDate()
                                const cells = []
                                for (let i = startWeekday - 1; i >= 0; i--) cells.push({ day: prevMonthDays - i, current: false, date: null })
                                for (let d = 1; d <= daysInMonth; d++) {
                                    const dateStr = `${cy}-${String(cm + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
                                    cells.push({ day: d, current: true, date: dateStr, future: dateStr > todayStr })
                                }
                                const remaining = 7 - (cells.length % 7)
                                if (remaining < 7) for (let i = 1; i <= remaining; i++) cells.push({ day: i, current: false, date: null })

                                const isSelected = (ds) => ds === customDate || ds === customDateEnd
                                const isInRange = (ds) => ds && customDate && customDateEnd && ds >= customDate && ds <= customDateEnd
                                const monthNames = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

                                const handleDayClick = (dateStr) => {
                                    if (!dateStr) return
                                    if (!customDate || (customDate && customDateEnd)) {
                                        setCustomDate(dateStr); setCustomDateEnd(''); setTimeRange('custom'); setLoading(true)
                                    } else {
                                        const start = dateStr < customDate ? dateStr : customDate
                                        const end = dateStr > customDate ? dateStr : customDate
                                        if (start === end) {
                                            setCustomDate(start); setCustomDateEnd(''); setTimeRange('custom')
                                        } else {
                                            setCustomDate(start); setCustomDateEnd(end); setTimeRange('range')
                                        }
                                        setLoading(true); setShowCalendar(false)
                                    }
                                }

                                // Shortcuts helper
                                const applyShortcut = (key) => {
                                    setTimeRange(key); setCustomDate(''); setCustomDateEnd(''); setShowCalendar(false); setLoading(true)
                                }
                                const applyRangeShortcut = (startDate, endDate) => {
                                    setCustomDate(startDate); setCustomDateEnd(endDate); setTimeRange('range'); setShowCalendar(false); setLoading(true)
                                }
                                // "Este mes" = 1 del mes actual → hoy
                                const thisMonthStart = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-01`
                                // "Mes pasado" = 1 del mes pasado → último día del mes pasado
                                const lastMonthDate = new Date(todayDate.getFullYear(), todayDate.getMonth() - 1, 1)
                                const lastMonthStart = `${lastMonthDate.getFullYear()}-${String(lastMonthDate.getMonth() + 1).padStart(2, '0')}-01`
                                const lastMonthEnd = `${lastMonthDate.getFullYear()}-${String(lastMonthDate.getMonth() + 1).padStart(2, '0')}-${String(new Date(lastMonthDate.getFullYear(), lastMonthDate.getMonth() + 1, 0).getDate()).padStart(2, '0')}`

                                const shortcuts = [
                                    { label: '7 días', action: () => applyShortcut('semana'), active: timeRange === 'semana' },
                                    { label: '15 días', action: () => { const d = new Date(); d.setDate(d.getDate() - 14); applyRangeShortcut(d.toISOString().split('T')[0], todayStr) }, active: false },
                                    { label: '30 días', action: () => applyShortcut('mes'), active: timeRange === 'mes' },
                                    { label: 'Este mes', action: () => applyRangeShortcut(thisMonthStart, todayStr), active: false },
                                    { label: 'Mes pasado', action: () => applyRangeShortcut(lastMonthStart, lastMonthEnd), active: false },
                                ]

                                return (
                                    <>
                                        <div style={{ position: 'fixed', inset: 0, zIndex: 998 }} onClick={() => setShowCalendar(false)} />
                                        <div style={{
                                            position: 'absolute', top: '100%', right: 0, marginTop: '6px', zIndex: 999,
                                            backgroundColor: '#1a1d23', border: '1px solid rgba(255,255,255,0.12)',
                                            borderRadius: '12px', padding: '12px', width: '320px',
                                            boxShadow: '0 20px 50px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,255,255,0.05)',
                                            display: 'flex', gap: '10px',
                                        }}>
                                            {/* Shortcuts laterales */}
                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', borderRight: '1px solid rgba(255,255,255,0.08)', paddingRight: '10px', minWidth: '80px' }}>
                                                {shortcuts.map(s => (
                                                    <button key={s.label} onClick={s.action}
                                                        style={{
                                                            background: s.active ? 'rgba(59,130,246,0.15)' : 'none',
                                                            border: 'none', color: s.active ? '#60A5FA' : 'var(--text-muted)',
                                                            fontSize: '10px', fontWeight: s.active ? 700 : 500,
                                                            padding: '5px 8px', borderRadius: '6px',
                                                            cursor: 'pointer', textAlign: 'left', whiteSpace: 'nowrap',
                                                            transition: 'all 0.1s',
                                                        }}
                                                        onMouseEnter={e => { if (!s.active) e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.05)' }}
                                                        onMouseLeave={e => { if (!s.active) e.currentTarget.style.backgroundColor = 'transparent' }}
                                                    >{s.label}</button>
                                                ))}
                                            </div>
                                            {/* Calendario */}
                                            <div style={{ flex: 1 }}>
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                                                    <button onClick={() => { calViewRef.current.month--; if (calViewRef.current.month < 0) { calViewRef.current.month = 11; calViewRef.current.year-- }; forceCalUpdate(n => n + 1) }}
                                                        style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '14px', padding: '2px 6px' }}>‹</button>
                                                    <span style={{ color: 'var(--text-primary)', fontSize: '12px', fontWeight: 600 }}>{monthNames[cm]} {cy}</span>
                                                    <button onClick={() => { calViewRef.current.month++; if (calViewRef.current.month > 11) { calViewRef.current.month = 0; calViewRef.current.year++ }; forceCalUpdate(n => n + 1) }}
                                                        style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '14px', padding: '2px 6px' }}>›</button>
                                                </div>
                                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '1px', marginBottom: '3px' }}>
                                                    {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(d => (
                                                        <div key={d} style={{ textAlign: 'center', fontSize: '9px', fontWeight: 600, color: 'var(--text-muted)', padding: '3px 0' }}>{d}</div>
                                                    ))}
                                                </div>
                                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '1px' }}>
                                                    {cells.map((c, i) => {
                                                        const sel = isSelected(c.date)
                                                        const range = isInRange(c.date)
                                                        const tod = c.date === todayStr
                                                        const off = !c.current || c.future
                                                        return (
                                                            <button key={i} onClick={() => !off && handleDayClick(c.date)} disabled={off}
                                                                style={{
                                                                    width: '100%', aspectRatio: '1', border: 'none',
                                                                    borderRadius: sel ? '6px' : range ? '3px' : '6px',
                                                                    backgroundColor: sel ? '#3B82F6' : range ? 'rgba(59,130,246,0.2)' : 'transparent',
                                                                    color: off ? 'rgba(255,255,255,0.15)' : sel ? '#fff' : range ? '#93C5FD' : tod ? '#60A5FA' : 'var(--text-primary)',
                                                                    fontWeight: sel || tod ? 700 : 400, fontSize: '11px',
                                                                    cursor: off ? 'default' : 'pointer',
                                                                    outline: tod && !sel ? '1px solid rgba(59,130,246,0.4)' : 'none',
                                                                    transition: 'all 0.1s',
                                                                }}
                                                            >{c.day}</button>
                                                        )
                                                    })}
                                                </div>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '6px' }}>
                                                    <button onClick={() => { setCustomDate(''); setCustomDateEnd(''); setTimeRange('hoy'); setShowCalendar(false); setLoading(true) }}
                                                        style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '10px', cursor: 'pointer' }}>Borrar</button>
                                                    {customDate && !customDateEnd && (
                                                        <span style={{ fontSize: '8px', color: '#60A5FA' }}>Pulsa otro día para período</span>
                                                    )}
                                                    <button onClick={() => { setCustomDate(''); setCustomDateEnd(''); setTimeRange('hoy'); setShowCalendar(false); setLoading(true) }}
                                                        style={{ background: 'none', border: 'none', color: '#60A5FA', fontSize: '10px', cursor: 'pointer', fontWeight: 600 }}>Hoy</button>
                                                </div>
                                            </div>
                                        </div>
                                    </>
                                )
                            })()}
                        </div>
                        {/* Botón limpiar */}
                        {(timeRange === 'custom' || timeRange === 'range') && (
                            <button
                                onClick={() => { setTimeRange('hoy'); setCustomDate(''); setCustomDateEnd(''); setShowCalendar(false); setLoading(true) }}
                                className="text-[10px] px-1.5 py-0.5 rounded transition-all"
                                style={{
                                    background: 'rgba(239, 68, 68, 0.1)',
                                    color: '#F87171',
                                    border: '1px solid rgba(239, 68, 68, 0.2)',
                                    cursor: 'pointer',
                                    lineHeight: 1,
                                }}
                                title="Limpiar"
                            >✕</button>
                        )}
                    </div>
                    {/* Botón refrescar */}
                    <button
                        onClick={() => { setLoading(true); loadProfiles() }}
                        className="btn-secondary text-xs"
                        style={{ padding: '0.4rem 0.75rem' }}
                    >
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                        </svg>
                    </button>
                </div>
            </div>

            {/* 🛒💬 Banner ATC: clientes de carrito abandonado que respondieron y nadie ha atendido,
                DENTRO de la ventana de 24h de WhatsApp (fuera de ella no se muestra: solo cabe
                plantilla). Si el cliente vuelve a escribir tras marcarla atendida, reaparece.
                Solo en la vista Total de entrantes — no en incidencias/entregados/etc. */}
            {activeTab === 'pedidos' && filter === 'todos' && !showDeliveryModal && cartAlerts.length > 0 && (() => {
                const nowMs = Date.now()
                const H24 = 24 * 60 * 60 * 1000
                // Menos tiempo restante de ventana = más urgente arriba
                const activas = cartAlerts
                    .map(c => ({ ...c, msLeft: new Date(c.client_replied_at).getTime() + H24 - nowMs }))
                    .filter(c => c.msLeft > 0)
                    .sort((a, b) => a.msLeft - b.msLeft)
                if (activas.length === 0) return null
                const fmtLeft = (ms) => {
                    const h = Math.floor(ms / 3600000)
                    const m = Math.floor((ms % 3600000) / 60000)
                    return h > 0 ? `${h}h ${m}m` : `${m} min`
                }
                const fmtAgo = (iso) => {
                    const h = Math.floor((nowMs - new Date(iso).getTime()) / 3600000)
                    if (h < 1) return `hace ${Math.max(1, Math.floor((nowMs - new Date(iso).getTime()) / 60000))} min`
                    return `hace ${h}h`
                }
                return (
                    <div className="mb-4 rounded-lg overflow-hidden" style={{ border: '2px solid rgba(16,185,129,0.55)', backgroundColor: 'var(--bg-card)', boxShadow: '0 0 20px rgba(16,185,129,0.15)' }}>
                        <div className="flex items-center justify-between gap-2 flex-wrap px-4 py-2.5" style={{ backgroundColor: 'rgba(16,185,129,0.10)' }}>
                            <span className="text-sm font-bold" style={{ color: '#10B981' }}>
                                💬 {activas.length} cliente{activas.length > 1 ? 's' : ''} de carrito abandonado esperando respuesta — ¡cada uno es una venta!
                            </span>
                            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                WhatsApp da 24h para responder desde que el cliente escribe · pulsa ✓ Atendido al contestar
                            </span>
                        </div>
                        {activas.map(c => {
                            const urgente = c.msLeft <= 6 * 3600000
                            const url = c.chatwoot_conversation_id ? `https://app.getkanal.com/inbox` : null
                            return (
                                <div key={c.id} className="flex items-center gap-2 flex-wrap px-4 py-2 border-t" style={{ borderColor: 'var(--border-light)' }}>
                                    <span className="text-[10px] font-bold px-2 py-1 rounded whitespace-nowrap"
                                        style={{ backgroundColor: urgente ? 'rgba(245,158,11,0.18)' : 'rgba(16,185,129,0.15)', color: urgente ? '#F59E0B' : '#10B981' }}
                                        title="Tiempo que queda de la ventana de 24h de WhatsApp para responder libre">
                                        {urgente ? '⚠️' : '⏳'} quedan {fmtLeft(c.msLeft)}
                                    </span>
                                    <div className="flex-1 min-w-0" style={{ minWidth: '200px' }}>
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{c.client_name || 'Sin nombre'}</span>
                                            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{fmtProduct(c.product_summary)}</span>
                                            {c.cart_total && <span className="text-[11px] font-bold" style={{ color: '#10B981' }}>{c.cart_total}</span>}
                                            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{fmtAgo(c.client_replied_at)}</span>
                                        </div>
                                        {c.client_reply_text && (
                                            <div className="text-xs italic truncate" style={{ color: 'var(--text-secondary)', maxWidth: '520px' }} title={c.client_reply_text}>
                                                &ldquo;{c.client_reply_text}&rdquo;
                                            </div>
                                        )}
                                    </div>
                                    {url && (
                                        <a href={url} target="_blank" rel="noopener noreferrer"
                                            className="text-xs font-bold px-3 py-1.5 rounded-lg whitespace-nowrap"
                                            style={{ backgroundColor: '#10B981', color: '#fff', textDecoration: 'none' }}>
                                            💬 Abrir en Kanal
                                        </a>
                                    )}
                                    <button onClick={() => markCartAtendido(c.id)}
                                        className="text-[11px] font-semibold px-2.5 py-1.5 rounded-lg whitespace-nowrap"
                                        style={{ backgroundColor: 'transparent', color: 'var(--text-muted)', border: '1px solid var(--border-color)', cursor: 'pointer' }}
                                        title="Ya le he respondido en Kanal — quitar del panel">
                                        ✓ Atendido
                                    </button>
                                </div>
                            )
                        })}
                    </div>
                )
            })()}

            {/* 🚨 Banner: pedidos aceptados en Lobby que llevan 4+ días sin que LOPI los saque.
                Visible en cualquier filtro de la vista pedidos — el chip 🚚 ACEPT SIN SALIR no
                bastó en el stock-out de melasma de ago-2026 (18 pedidos 6-11 días en el limbo).
                Acción: reclamar a LOPI; si el pedido se quedó sin stock al salir, LOPI necesita
                que se reinicie y acepte de nuevo en Lobby para que les vuelva a aparecer. */}
            {activeTab === 'pedidos' && !showDeliveryModal && (() => {
                const viejos = stuckAccepted
                    .map(p => ({ ...p, dias: Math.floor((Date.now() - new Date(p.resolution_changed_at).getTime()) / 86400000) }))
                    .filter(p => p.dias >= 4)
                    .sort((a, b) => b.dias - a.dias)
                if (viejos.length === 0) return null
                const copiarLista = () => {
                    const txt = viejos.map(p => `${p.shopify_order_name} (${p.dias} días)`).join(', ')
                    navigator.clipboard?.writeText(`Hola, estos pedidos están aceptados en Lobby pero llevan días en pendiente de recoger: ${txt}. ¿Podéis sacarlos hoy o decirnos si hay que reiniciar alguno?`)
                    setCopiedLopi(true)
                    setTimeout(() => setCopiedLopi(false), 2500)
                }
                return (
                    <div className="mb-4 rounded-lg overflow-hidden" style={{ border: '2px solid rgba(239,68,68,0.6)', backgroundColor: 'var(--bg-card)', boxShadow: '0 0 20px rgba(239,68,68,0.18)' }}>
                        <div className="flex items-center justify-between gap-2 flex-wrap px-4 py-2.5" style={{ backgroundColor: 'rgba(239,68,68,0.10)' }}>
                            <span className="text-sm font-bold" style={{ color: '#EF4444' }}>
                                🚨 {viejos.length} pedido{viejos.length > 1 ? 's' : ''} aceptado{viejos.length > 1 ? 's' : ''} en Lobby {viejos.length > 1 ? 'llevan' : 'lleva'} 4+ días sin salir del almacén — el peor, {viejos[0].dias} días
                            </span>
                            <div className="flex items-center gap-2 flex-wrap">
                                <button onClick={copiarLista}
                                    className="text-[11px] font-semibold px-2.5 py-1.5 rounded-lg whitespace-nowrap"
                                    style={{ backgroundColor: 'transparent', color: copiedLopi ? '#10B981' : 'var(--text-secondary)', border: `1px solid ${copiedLopi ? 'rgba(16,185,129,0.5)' : 'var(--border-color)'}`, cursor: 'pointer' }}
                                    title="Copia la lista de pedidos con sus días para pegarla en el WhatsApp de LOPI">
                                    {copiedLopi ? '✓ Copiado' : '📋 Copiar para LOPI'}
                                </button>
                                <button onClick={() => { setFilter('acept_pend'); setShowDeliveryModal(null) }}
                                    className="text-xs font-bold px-3 py-1.5 rounded-lg whitespace-nowrap"
                                    style={{ backgroundColor: '#EF4444', color: '#fff', border: 'none', cursor: 'pointer' }}>
                                    Ver lista →
                                </button>
                            </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5 px-4 py-2.5">
                            {viejos.map(p => {
                                const url = p.raw_data?.trakium_order_id
                                    ? `https://app.trakiumcrm.com/orders/${p.raw_data.trakium_order_id}?source=orders/all`
                                    : `https://app.trakiumcrm.com/orders/all?search=${encodeURIComponent(p.shopify_order_name || '')}`
                                const muyViejo = p.dias >= 7
                                return (
                                    <a key={p.id} href={url} target="_blank" rel="noopener noreferrer"
                                        className="text-[10px] font-bold px-2 py-1 rounded whitespace-nowrap"
                                        style={{
                                            backgroundColor: muyViejo ? 'rgba(239,68,68,0.18)' : 'rgba(249,115,22,0.15)',
                                            color: muyViejo ? '#EF4444' : '#F97316',
                                            border: `1px solid ${muyViejo ? 'rgba(239,68,68,0.35)' : 'rgba(249,115,22,0.3)'}`,
                                            textDecoration: 'none',
                                        }}
                                        title={`${p.client_name || ''} · ${p.product_summary || ''} — abrir en Trakium`}>
                                        {p.shopify_order_name} · {p.dias}d{(p.country === 'PT' || String(p.phone || '').startsWith('+351')) ? ' 🇵🇹' : ''}
                                    </a>
                                )
                            })}
                        </div>
                        <div className="px-4 pb-2.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            Reclamar a LOPI por WhatsApp. Si un pedido salió cuando no había stock, hay que reiniciarlo y aceptarlo de nuevo en Lobby para que les vuelva a aparecer en almacén.
                        </div>
                    </div>
                )
            })()}

            {/* Modal entregas/devoluciones */}
            {showDeliveryModal && (() => {
                const isEntregados = showDeliveryModal === 'entregados'
                const items = isEntregados ? deliveryStats.entregados : deliveryStats.devueltos
                const color = isEntregados ? '#10B981' : '#EF4444'
                const label = isEntregados ? 'Entregados' : 'Devueltos'
                const emoji = isEntregados ? '✅' : '📦↩️'
                // === Panel de cobros (solo admin; atc = atención al cliente, sin dinero):
                //   Por defecto: lo que genera el día visible (desglose LOPI/Beeping/tarjeta
                //   + qué día se deposita lo de LOPI). Botón "📅 Cobros por día": despliega el
                //   calendario de lo que ingresas cada día (LOPI, entrega +3 días hábiles).
                //   Beeping va a OTRA cuenta; tarjeta ya cobrada online (no genera COD). ===
                const eur = (n) => Math.round(n).toLocaleString('es-ES')
                const codOf = (p) => parseOrderTotal(p.order_total)
                // Desglose de las entregas mostradas (items = día/rango seleccionado)
                let lopiGross = 0, lopiCount = 0, beepGross = 0, beepCount = 0, cardCount = 0
                items.forEach(p => {
                    const val = codOf(p)
                    if (val <= 0) { cardCount++; return }
                    if (carrierOf(p) === 'beeping') { beepGross += val; beepCount++ }
                    else { lopiGross += val; lopiCount++ } // LOPI (o sin carrier claro) → tu cuenta
                })
                const lopiNet = lopiGross - lopiCount * COD_FEE_LOPI
                const fmtDay = (k) => {
                    const [y, m, d] = k.split('-').map(Number)
                    const s = new Date(y, m - 1, d).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' })
                    return s.charAt(0).toUpperCase() + s.slice(1)
                }
                const fmtDayLong = (k) => {
                    const [y, m, d] = k.split('-').map(Number)
                    const s = new Date(y, m - 1, d).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
                    return s.charAt(0).toUpperCase() + s.slice(1)
                }
                // Día(s) en que se depositará lo de LOPI de estas entregas (entrega +3 hábiles)
                const lopiPayKeys = [...new Set(items.filter(p => codOf(p) > 0 && carrierOf(p) !== 'beeping')
                    .map(p => dayKey(lopiPayoutDate(p.resolution_changed_at))))].sort()
                // Calendario de cobros LOPI por día (para el botón), desde la ventana ~14 días
                const cal = {}
                ;(payoutRecent || []).forEach(p => {
                    if (codOf(p) <= 0 || carrierOf(p) === 'beeping') return
                    const key = dayKey(lopiPayoutDate(p.resolution_changed_at))
                    if (!cal[key]) cal[key] = { net: 0, count: 0 }
                    cal[key].net += codOf(p) - COD_FEE_LOPI
                    cal[key].count++
                })
                const todayKey = dayKey(nowMadrid())
                const tomKey = dayKey(nextWorkingDay(nowMadrid()))
                const calTom = new Date(nowMadrid()); calTom.setDate(calTom.getDate() + 1)
                const fmtCalLabel = (k) => k === todayKey ? 'Hoy' : (k === tomKey && k === dayKey(calTom) ? 'Mañana' : fmtDay(k))
                const cobroKeys = Object.keys(cal).filter(k => k >= todayKey).sort().slice(0, 7)
                const showCobros = isEntregados && !isAtc && (lopiCount > 0 || beepCount > 0 || cardCount > 0)
                return (
                    <div className="mb-4 rounded-lg overflow-hidden" style={{ border: `1px solid ${color}33`, backgroundColor: 'var(--bg-card)' }}>
                        <div className="flex items-center justify-between px-4 py-2.5" style={{ borderBottom: `1px solid ${color}22` }}>
                            <div className="flex items-center gap-2">
                                <span className="text-sm font-bold" style={{ color }}>{emoji} {items.length} {label}</span>
                                {!isEntregados && (
                                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>— actualizado por Tracking Poller</span>
                                )}
                            </div>
                            <button onClick={() => setShowDeliveryModal(null)} className="text-xs" style={{ color: 'var(--text-muted)' }}>✕ Cerrar</button>
                        </div>
                        {showCobros && (
                            <div className="px-4 py-3 flex flex-col gap-2" style={{ borderBottom: `1px solid ${color}22`, background: 'rgba(20,184,166,0.05)' }}>
                                {/* Desglose de lo entregado + qué día se deposita lo de LOPI */}
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
                                        <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>Entregado:</span>
                                        {lopiCount > 0 && (
                                            <span className="text-xs font-bold" style={{ color: '#14B8A6' }}>💰 ~{eur(lopiNet)}€ LOPI<span className="text-[10px] font-normal ml-1" style={{ color: 'var(--text-muted)' }}>({lopiCount})</span></span>
                                        )}
                                        {beepCount > 0 && (
                                            <span className="text-xs font-bold" style={{ color: '#60A5FA' }}>💳 ~{eur(beepGross)}€ Beeping<span className="text-[10px] font-normal ml-1" style={{ color: 'var(--text-muted)' }}>({beepCount} · otra cuenta)</span></span>
                                        )}
                                        {cardCount > 0 && (
                                            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>🪪 {cardCount} tarjeta<span className="text-[10px] ml-1" style={{ color: 'var(--text-muted)' }}>(ya cobrado)</span></span>
                                        )}
                                        {lopiCount > 0 && lopiPayKeys.length > 0 && (
                                            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>· LOPI se deposita el {lopiPayKeys.map(fmtDayLong).join(' · ')}</span>
                                        )}
                                    </div>
                                    <button onClick={() => setShowCobrosCal(v => !v)} className="text-[10px] font-semibold px-2 py-1 rounded transition-all" style={{ color: '#14B8A6', border: '1px solid rgba(20,184,166,0.4)', backgroundColor: showCobrosCal ? 'rgba(20,184,166,0.14)' : 'transparent' }}>
                                        📅 Cobros por día {showCobrosCal ? '▴' : '▾'}
                                    </button>
                                </div>
                                {/* Botón desplegado: calendario de cobros LOPI por día */}
                                {showCobrosCal && (
                                    <div className="pt-2" style={{ borderTop: '1px dashed var(--border-light)' }}>
                                        <span className="text-[10px] uppercase font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>Ingresos LOPI previstos por día</span>
                                        {cobroKeys.length === 0 ? (
                                            <div className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>Sin cobros previstos en los próximos días</div>
                                        ) : (
                                            <div className="flex flex-wrap items-stretch gap-2 mt-1.5">
                                                {cobroKeys.map(k => {
                                                    const isTom = k === tomKey
                                                    return (
                                                        <div key={k} className="px-2.5 py-1.5 rounded-lg text-center" style={{ minWidth: '82px', backgroundColor: isTom ? 'rgba(20,184,166,0.16)' : 'var(--bg-table-header)', border: `1px solid ${isTom ? 'rgba(20,184,166,0.5)' : 'var(--border-light)'}` }}>
                                                            <div className="text-[10px] font-semibold" style={{ color: '#14B8A6' }}>{fmtCalLabel(k)}</div>
                                                            <div className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>~{eur(cal[k].net)}€</div>
                                                            <div className="text-[8px]" style={{ color: 'var(--text-muted)' }}>{cal[k].count} entregas</div>
                                                        </div>
                                                    )
                                                })}
                                            </div>
                                        )}
                                    </div>
                                )}
                                <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>Estimado · LOPI paga ~3 días hábiles tras entregar. Beeping va a otra cuenta.</span>
                            </div>
                        )}
                        {items.length === 0 ? (
                            <div className="px-4 py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Sin {showDeliveryModal} por el momento</div>
                        ) : (
                            <table className="w-full">
                                <thead>
                                    <tr>
                                        {['Pedido', 'Cliente', 'Producto', 'Importe', 'Tracking', 'Fue Incidencia', 'Hora'].map(h => (
                                            <th key={h} className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>{h}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {items.map(p => {
                                        const wasIncident = p.has_beeping_incident || p.incident_resolution != null
                                        const hora = p.resolution_changed_at ? new Date(p.resolution_changed_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '—'
                                        return (
                                            <tr key={p.id} className="border-t" style={{ borderColor: 'var(--border-light)' }}>
                                                <td className="px-3 py-2">
                                                    <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>{p.shopify_order_name}</span>
                                                    {(() => {
                                                        const carrier = carrierOf(p)
                                                        const esLopi = carrier === 'lopi'
                                                        const esBeeping = carrier === 'beeping'
                                                        if (!esBeeping && !esLopi) return null
                                                        return (
                                                            <span className="ml-1.5 text-[8px] font-bold px-1 py-0.5 rounded" style={esLopi ? { backgroundColor: 'rgba(20,184,166,0.14)', color: '#14B8A6' } : { backgroundColor: 'rgba(59,130,246,0.12)', color: '#60A5FA' }} title={esLopi ? 'Pedido gestionado por LOPI (Trakium)' : 'Pedido gestionado por Beeping'}>
                                                                {esLopi ? 'LOPI' : 'Beeping'}
                                                            </span>
                                                        )
                                                    })()}
                                                </td>
                                                <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{p.client_name || '—'}</td>
                                                <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-secondary)', maxWidth: '200px' }}>{fmtProduct(p.product_summary)}</td>
                                                <td className="px-3 py-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{p.order_total || '—'}</td>
                                                <td className="px-3 py-2">
                                                    {(() => {
                                                        const tn = p.beeping_tracking_number || p.raw_data?.tracking_number
                                                        return tn ? (
                                                            <a href={trackingUrl(tn)}
                                                                target="_blank" rel="noopener noreferrer"
                                                                className="text-[10px] font-mono transition-all"
                                                                style={{ color: '#60A5FA', textDecoration: 'none' }}
                                                                onMouseEnter={e => e.currentTarget.style.textDecoration = 'underline'}
                                                                onMouseLeave={e => e.currentTarget.style.textDecoration = 'none'}
                                                                title={`Ver tracking en ${courierLabel(tn)}: ${tn}`}
                                                            >
                                                                {tn} 🔗
                                                            </a>
                                                        ) : (
                                                            <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>—</span>
                                                        )
                                                    })()}
                                                </td>
                                                <td className="px-3 py-2">
                                                    <div className="flex items-center gap-1.5">
                                                    {wasIncident ? (
                                                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(251,146,60,0.15)', color: '#FB923C' }}>
                                                            ⚠️ Sí{p.incident_resolution ? ` (${p.incident_resolution})` : ''}
                                                        </span>
                                                    ) : (
                                                        <span className="text-[9px] font-medium px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(16,185,129,0.1)', color: '#6EE7B7' }}>Directo</span>
                                                    )}
                                                    {p.chatwoot_conversation_id && (
                                                        <a
                                                            href={`https://app.getkanal.com/inbox`}
                                                            target="_blank" rel="noopener noreferrer"
                                                            className="text-[9px] font-bold px-1.5 py-0.5 rounded transition-all"
                                                            style={{ backgroundColor: 'rgba(31,147,255,0.12)', color: '#1F93FF', textDecoration: 'none' }}
                                                            onClick={e => e.stopPropagation()}
                                                            title="Abrir en Kanal"
                                                        >💬</a>
                                                    )}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>{hora}</td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        )}
                    </div>
                )
            })()}

            {/* Modal recuperaciones (carritos abandonados) */}
            {showRecoveryModal && (
                <div className="mb-4 rounded-lg overflow-hidden" style={{ border: '1px solid rgba(139,92,246,0.3)', backgroundColor: 'var(--bg-card)' }}>
                    <div className="flex items-center justify-between px-4 py-2.5" style={{ borderBottom: '1px solid rgba(139,92,246,0.2)' }}>
                        <div className="flex items-center gap-2">
                            <span className="text-sm font-bold" style={{ color: '#8B5CF6' }}>
                                ♻️ {recoveryStats.recovered} recuperados · 💬 {recoveryStats.replied} respondieron · {recoveryStats.total} WAs enviados · {recoveryStats.pending} pendientes
                            </span>
                            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                — tasa {recoveryStats.total > 0 ? Math.round((recoveryStats.recovered / recoveryStats.total) * 100) : 0}%
                            </span>
                        </div>
                        <button onClick={() => setShowRecoveryModal(false)} className="text-xs" style={{ color: 'var(--text-muted)' }}>✕ Cerrar</button>
                    </div>
                    {recoveryStats.allCarts.length === 0 ? (
                        <div className="px-4 py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                            Sin mensajes de recuperación enviados en este rango
                        </div>
                    ) : (
                        <table className="w-full">
                            <thead>
                                <tr>
                                    {['Estado', 'Respuesta', 'Teléfono', 'Cliente', 'Producto', 'Importe', 'Tipo abandono', 'Pedido recuperado', 'Enviado'].map(h => (
                                        <th key={h} className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>{h}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {recoveryStats.allCarts.map(c => {
                                    const isRec = c.recovery_outcome === 'recuperado'
                                    const isPend = c.recovery_outcome === 'pendiente'
                                    const statusColor = isRec ? '#10B981' : isPend ? '#F59E0B' : '#6B7280'
                                    const statusLabel = isRec ? '✅ Recuperado' : isPend ? '⏳ Pendiente' : '❌ No recup.'
                                    const replyHora = c.client_replied_at ? new Date(c.client_replied_at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null
                                    const hora = c.recovery_sent_at ? new Date(c.recovery_sent_at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'
                                    return (
                                        <tr key={c.id} className="border-t" style={{ borderColor: 'var(--border-light)' }}>
                                            <td className="px-3 py-2">
                                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: `${statusColor}22`, color: statusColor }}>
                                                    {statusLabel}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2">
                                                {replyHora ? (
                                                    c.chatwoot_conversation_id ? (
                                                        <a href={`https://app.getkanal.com/inbox`} target="_blank" rel="noopener noreferrer" className="text-[9px] font-bold px-1.5 py-0.5 rounded hover:underline" style={{ backgroundColor: 'rgba(59,130,246,0.15)', color: '#3B82F6', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '3px' }} title={(c.client_reply_text || '') + ' · Abrir en Kanal'}>
                                                        💬 {replyHora}
                                                    </a>
                                                    ) : (
                                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(59,130,246,0.15)', color: '#3B82F6' }} title={c.client_reply_text || ''}>
                                                        💬 {replyHora}
                                                    </span>
                                                    )
                                                ) : (
                                                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>—</span>
                                                )}
                                            </td>
                                            <td className="px-3 py-2 text-[10px] font-mono" style={{ color: 'var(--text-secondary)' }}>{c.phone || '—'}</td>
                                            <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{c.client_name || '—'}</td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-secondary)', maxWidth: '220px' }}>{fmtProduct(c.product_summary)}</td>
                                            <td className="px-3 py-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{c.cart_total || '—'}</td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>{c.tipo_abandono || '—'}</td>
                                            <td className="px-3 py-2 text-xs font-bold" style={{ color: isRec ? '#10B981' : 'var(--text-muted)' }}>{c.recovered_order_name || '—'}</td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                {c.chatwoot_conversation_id ? (
                                                    <a href={`https://app.getkanal.com/inbox`} target="_blank" rel="noopener noreferrer" className="hover:underline" style={{ color: '#60A5FA', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }} title="Abrir conversación en Kanal">
                                                        💬 {hora}
                                                    </a>
                                                ) : hora}
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    )}
                </div>
            )}

            {/* Modal marcar para revisar */}
            {reviewModalId && (() => {
                const targetOrder = profiles.find(p => p.id === reviewModalId) || allIncidents.find(p => p.id === reviewModalId)
                return (
                    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.8)' }}
                        onClick={() => { setReviewModalId(null); setReviewNote('') }}>
                        <div className="card" style={{ padding: '1.25rem', width: '340px', maxWidth: '90vw' }}
                            onClick={e => e.stopPropagation()}>
                            <p className="text-sm font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
                                🚩 Marcar para revisar
                            </p>
                            <p className="text-[10px] mb-3" style={{ color: 'var(--text-muted)' }}>
                                {targetOrder?.shopify_order_name} — {targetOrder?.client_name}
                            </p>
                            <input
                                type="text"
                                className="form-input text-xs mb-3"
                                placeholder="Motivo (opcional): dirección mal, llamar antes..."
                                value={reviewNote}
                                onChange={e => setReviewNote(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') toggleManualReview(reviewModalId, false, reviewNote) }}
                                autoFocus
                                style={{ width: '100%' }}
                            />
                            <div className="flex gap-2 justify-end">
                                <button className="btn-secondary text-xs" style={{ padding: '0.35rem 0.75rem' }}
                                    onClick={() => { setReviewModalId(null); setReviewNote('') }}>
                                    Cancelar
                                </button>
                                <button className="text-xs font-bold" style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', border: 'none', backgroundColor: 'rgba(245,158,11,0.2)', color: '#F59E0B', cursor: 'pointer' }}
                                    onClick={() => toggleManualReview(reviewModalId, false, reviewNote)}>
                                    🚩 Marcar
                                </button>
                            </div>
                        </div>
                    </div>
                )
            })()}

            {/* Modal fijar pedido para revisión persistente */}
            {/* Modal programar envío */}
            {scheduleModalId && (() => {
                const targetOrder = profiles.find(p => p.id === scheduleModalId)
                    || allIncidents.find(p => p.id === scheduleModalId)
                    || pinnedOrders.find(p => p.id === scheduleModalId)
                    || scheduledOrders.find(p => p.id === scheduleModalId)
                const isUpdating = !!targetOrder?.scheduled_ship_at
                const minDate = todayStr
                return (
                    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.8)' }}
                        onClick={() => { setScheduleModalId(null); setScheduleDate(''); setScheduleNote('') }}>
                        <div className="card" style={{ padding: '1.25rem', width: '360px', maxWidth: '90vw' }}
                            onClick={e => e.stopPropagation()}>
                            <p className="text-sm font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
                                📅 {isUpdating ? 'Reprogramar envío' : 'Programar envío'}
                            </p>
                            <p className="text-[10px] mb-1" style={{ color: 'var(--text-muted)' }}>
                                {targetOrder?.shopify_order_name} — {targetOrder?.client_name}
                            </p>
                            <p className="text-[9px] mb-3" style={{ color: '#A78BFA' }}>
                                Cuando llegue el día, el pedido sube automáticamente al listado de hoy.
                            </p>
                            <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: 'var(--text-muted)' }}>Fecha de envío</label>
                            <input
                                type="date"
                                className="form-input text-xs mb-3"
                                value={scheduleDate}
                                onChange={e => setScheduleDate(e.target.value)}
                                min={minDate}
                                style={{ width: '100%', colorScheme: 'dark' }}
                                autoFocus
                            />
                            <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: 'var(--text-muted)' }}>Nota (opcional)</label>
                            <input
                                type="text"
                                className="form-input text-xs mb-3"
                                placeholder="Cliente de vacaciones, pidió fin de mes…"
                                value={scheduleNote}
                                onChange={e => setScheduleNote(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter' && scheduleDate) toggleScheduledShip(scheduleModalId, scheduleDate, scheduleNote) }}
                                style={{ width: '100%' }}
                            />
                            <div className="flex gap-2 justify-end items-center">
                                {isUpdating && (
                                    <button className="text-xs font-bold mr-auto" style={{ padding: '0.35rem 0.6rem', borderRadius: '6px', border: 'none', backgroundColor: 'rgba(239,68,68,0.15)', color: '#EF4444', cursor: 'pointer' }}
                                        onClick={() => toggleScheduledShip(scheduleModalId, null)}>
                                        🗑 Desprogramar
                                    </button>
                                )}
                                <button className="btn-secondary text-xs" style={{ padding: '0.35rem 0.75rem' }}
                                    onClick={() => { setScheduleModalId(null); setScheduleDate(''); setScheduleNote('') }}>
                                    Cancelar
                                </button>
                                <button className="text-xs font-bold"
                                    disabled={!scheduleDate}
                                    style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', border: 'none', backgroundColor: scheduleDate ? 'rgba(167,139,250,0.2)' : 'rgba(167,139,250,0.05)', color: scheduleDate ? '#A78BFA' : 'var(--text-muted)', cursor: scheduleDate ? 'pointer' : 'not-allowed' }}
                                    onClick={() => toggleScheduledShip(scheduleModalId, scheduleDate, scheduleNote)}>
                                    📅 {isUpdating ? 'Actualizar' : 'Programar'}
                                </button>
                            </div>
                        </div>
                    </div>
                )
            })()}

            {pinnedModalId && (() => {
                const targetOrder = profiles.find(p => p.id === pinnedModalId) || allIncidents.find(p => p.id === pinnedModalId) || pinnedOrders.find(p => p.id === pinnedModalId)
                return (
                    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.8)' }}
                        onClick={() => { setPinnedModalId(null); setPinnedNote('') }}>
                        <div className="card" style={{ padding: '1.25rem', width: '340px', maxWidth: '90vw' }}
                            onClick={e => e.stopPropagation()}>
                            <p className="text-sm font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
                                📌 Fijar para revisión
                            </p>
                            <p className="text-[10px] mb-1" style={{ color: 'var(--text-muted)' }}>
                                {targetOrder?.shopify_order_name} — {targetOrder?.client_name}
                            </p>
                            <p className="text-[9px] mb-3" style={{ color: '#06B6D4' }}>
                                Este pedido se mantendrá fijado hasta que lo quites manualmente (no caduca)
                            </p>
                            <input
                                type="text"
                                className="form-input text-xs mb-3"
                                placeholder="Motivo: esperando respuesta, revisar dirección..."
                                value={pinnedNote}
                                onChange={e => setPinnedNote(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') togglePinnedReview(pinnedModalId, false, pinnedNote) }}
                                autoFocus
                                style={{ width: '100%' }}
                            />
                            <div className="flex gap-2 justify-end">
                                <button className="btn-secondary text-xs" style={{ padding: '0.35rem 0.75rem' }}
                                    onClick={() => { setPinnedModalId(null); setPinnedNote('') }}>
                                    Cancelar
                                </button>
                                <button className="text-xs font-bold" style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', border: 'none', backgroundColor: 'rgba(6,182,212,0.2)', color: '#06B6D4', cursor: 'pointer' }}
                                    onClick={() => togglePinnedReview(pinnedModalId, false, pinnedNote)}>
                                    📌 Fijar
                                </button>
                            </div>
                        </div>
                    </div>
                )
            })()}

            {/* Modal resolver pedido fijado */}
            {resolveModalId && (() => {
                const targetOrder = pinnedOrders.find(p => p.id === resolveModalId)
                return (
                    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.8)' }}
                        onClick={() => { setResolveModalId(null); setResolveNote('') }}>
                        <div className="card" style={{ padding: '1.25rem', width: '340px', maxWidth: '90vw' }}
                            onClick={e => e.stopPropagation()}>
                            <p className="text-sm font-bold mb-1" style={{ color: 'var(--text-primary)' }}>
                                ✅ Resolver pedido fijado
                            </p>
                            <p className="text-[10px] mb-1" style={{ color: 'var(--text-muted)' }}>
                                {targetOrder?.shopify_order_name} — {targetOrder?.client_name}
                            </p>
                            {targetOrder?.pinned_review_note && (
                                <p className="text-[9px] mb-2 px-2 py-1 rounded" style={{ backgroundColor: 'rgba(6,182,212,0.08)', color: '#06B6D4' }}>
                                    📌 {targetOrder.pinned_review_note}
                                </p>
                            )}
                            <input
                                type="text"
                                className="form-input text-xs mb-3"
                                placeholder="Resolución: ya respondió, dirección corregida, enviado..."
                                value={resolveNote}
                                onChange={e => setResolveNote(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') resolvePinnedOrder(resolveModalId, resolveNote) }}
                                autoFocus
                                style={{ width: '100%' }}
                            />
                            <div className="flex gap-2 justify-end">
                                <button className="btn-secondary text-xs" style={{ padding: '0.35rem 0.75rem' }}
                                    onClick={() => { setResolveModalId(null); setResolveNote('') }}>
                                    Cancelar
                                </button>
                                <button className="text-xs font-bold" style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', border: 'none', backgroundColor: 'rgba(16,185,129,0.2)', color: '#10B981', cursor: 'pointer' }}
                                    onClick={() => resolvePinnedOrder(resolveModalId, resolveNote)}>
                                    ✅ Resolver
                                </button>
                            </div>
                        </div>
                    </div>
                )
            })()}

            {/* Modal WhatsApp Reactivación */}
            {waModalProfile && (
                <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.95)' }}
                    onClick={() => { setWaModalProfile(null); setWaNote(''); setWaPhone(''); }}>
                    <div className="card" style={{ padding: '1.25rem', width: '380px', maxWidth: '90vw' }}
                        onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                            <span style={{ fontSize: '20px' }}>📨</span>
                            <div>
                                <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Enviar WhatsApp</p>
                                <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                    {String(waPhone || '').replace(/[^0-9]/g, '').replace(/^0+/, '').startsWith('351') ? 'Plantilla: mensaje_reminder_pt (pt-PT) 🇵🇹' : 'Plantilla: mensaje_reminder (es)'}
                                </p>
                            </div>
                        </div>

                        {/* Info del pedido — o envío libre */}
                        {waModalProfile?._manual ? (
                            <div style={{ backgroundColor: 'rgba(37, 211, 102, 0.06)', border: '1px solid rgba(37, 211, 102, 0.12)', borderRadius: '8px', padding: '10px', marginBottom: '12px' }}>
                                <span className="text-xs" style={{ color: '#25D366' }}>Envío libre — escribe el número al que quieres enviar</span>
                            </div>
                        ) : (
                            <div style={{ backgroundColor: 'rgba(37, 211, 102, 0.06)', border: '1px solid rgba(37, 211, 102, 0.12)', borderRadius: '8px', padding: '10px', marginBottom: '12px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>{waModalProfile.shopify_order_name || '—'}</span>
                                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{waModalProfile.client_name || '—'}</span>
                                </div>
                            </div>
                        )}

                        {/* Teléfono */}
                        <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: 'var(--text-muted)' }}>Teléfono</label>
                        <input
                            type="text"
                            className="form-input text-xs mb-3"
                            value={waPhone}
                            onChange={e => setWaPhone(e.target.value)}
                            placeholder="+34 600 000 000"
                            autoFocus
                            style={{ width: '100%' }}
                        />

                        {/* Nota interna */}
                        <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: 'var(--text-muted)' }}>Nota interna (opcional)</label>
                        <input
                            type="text"
                            className="form-input text-xs mb-3"
                            value={waNote}
                            onChange={e => setWaNote(e.target.value)}
                            placeholder="Cliente no responde desde hace 3 días..."
                            onKeyDown={e => { if (e.key === 'Enter' && waPhone) sendWhatsAppTemplate(waPhone, waNote, waModalProfile) }}
                            style={{ width: '100%' }}
                        />

                        <p className="text-[9px] mb-3" style={{ color: '#25D366' }}>
                            Se enviará la plantilla aprobada de reactivación por WhatsApp y se añadirá una nota interna en Kanal.
                        </p>

                        <div className="flex gap-2 justify-end">
                            <button className="btn-secondary text-xs" style={{ padding: '0.35rem 0.75rem' }}
                                onClick={() => { setWaModalProfile(null); setWaNote(''); setWaPhone(''); }}>
                                Cancelar
                            </button>
                            <button className="text-xs font-bold"
                                disabled={!waPhone || waSending}
                                style={{
                                    padding: '0.35rem 0.75rem', borderRadius: '6px', border: 'none',
                                    backgroundColor: waPhone && !waSending ? 'rgba(37, 211, 102, 0.2)' : 'rgba(37, 211, 102, 0.05)',
                                    color: waPhone && !waSending ? '#25D366' : 'var(--text-muted)',
                                    cursor: waPhone && !waSending ? 'pointer' : 'not-allowed',
                                }}
                                onClick={() => sendWhatsAppTemplate(waPhone, waNote, waModalProfile)}>
                                {waSending ? '⏳ Enviando...' : '📨 Enviar'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Email a MRW */}
            {mrwModalProfile && (
                <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.95)' }}
                    onClick={() => setMrwModalProfile(null)}>
                    <div className="card" style={{ padding: '1.25rem', width: '560px', maxWidth: '94vw', maxHeight: '90vh', overflowY: 'auto' }}
                        onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                            <span style={{ fontSize: '20px' }}>📧</span>
                            <div>
                                <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>Email a MRW</p>
                                <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                    {mrwModalProfile.shopify_order_name || '—'} · {mrwModalProfile.client_name || '—'} · Tracking {mrwModalProfile.beeping_tracking_number || mrwModalProfile.raw_data?.tracking_number || '—'}
                                </p>
                            </div>
                        </div>

                        {/* Cabecera fija (auto, editable) — verifícala antes de enviar */}
                        <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                            <div style={{ flex: 1 }}>
                                <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: '#C084FC' }}>Nº de envío</label>
                                <input type="text" className="form-input text-xs" style={{ width: '100%' }} value={mrwTracking} onChange={e => setMrwTracking(e.target.value)} />
                            </div>
                            <div style={{ flex: 1 }}>
                                <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: 'var(--text-muted)' }}>Pedido</label>
                                <input type="text" className="form-input text-xs" style={{ width: '100%' }} value={mrwPedido} onChange={e => setMrwPedido(e.target.value)} />
                            </div>
                        </div>
                        <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: 'var(--text-muted)' }}>Destinatario</label>
                        <input type="text" className="form-input text-xs mb-3" style={{ width: '100%' }} value={mrwDestinatario} onChange={e => setMrwDestinatario(e.target.value)} />

                        {/* Lo que pidió el cliente (de la etiqueta) + ayuda con el horario de MRW */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: mrwInfoOpen ? '8px' : '12px', flexWrap: 'wrap' }}>
                            {(() => {
                                const f = mrwDateFromProfile(mrwModalProfile)
                                return f.pidioCliente ? (
                                    <button type="button"
                                        onClick={() => {
                                            const linea = `Reprogramar entrega para el ${f.texto}.`
                                            setMrwMensaje(prev => (prev && prev.trim()) ? (prev.trim() + '\n' + linea) : linea)
                                        }}
                                        title="Clic para poner esta fecha en el mensaje"
                                        className="text-[11px] font-bold px-2 py-1 rounded" style={{ backgroundColor: 'rgba(16,185,129,0.12)', color: '#34D399', display: 'inline-flex', alignItems: 'center', gap: '4px', border: '1px solid rgba(16,185,129,0.35)', cursor: 'pointer' }}>
                                        📅 El cliente dijo: {f.texto} ➕
                                    </button>
                                ) : (
                                    <span className="text-[11px] px-2 py-1 rounded" style={{ backgroundColor: 'rgba(107,114,128,0.12)', color: 'var(--text-muted)' }}>
                                        El cliente no especificó día/franja
                                    </span>
                                )
                            })()}
                            <button type="button" onClick={() => setMrwInfoOpen(v => !v)}
                                title="Horario y reglas de MRW para reprogramar"
                                style={{ fontSize: '14px', background: 'none', border: 'none', cursor: 'pointer', lineHeight: 1, padding: '2px' }}>
                                💡
                            </button>
                        </div>
                        {mrwInfoOpen && (
                            <p className="text-[10px] mb-3" style={{ color: 'var(--text-secondary)', backgroundColor: 'rgba(168,85,247,0.06)', border: '1px solid rgba(168,85,247,0.15)', borderRadius: '6px', padding: '8px 10px', lineHeight: 1.6 }}>
                                <b>Horario MRW (incidencias):</b> L-V 9:00–14:00 y 16:30–19:30.<br />
                                Lo que entre <b>después de las 19:30</b> se gestiona al día siguiente laborable (no se puede entregar el mismo día).<br />
                                <b>Viernes noche / sábado / domingo</b> → se gestiona el lunes, entrega del martes en adelante.<br />
                                El repartidor necesita 3–4 h de margen y reparte L-V 9–14 y 14–19.
                            </p>
                        )}

                        {/* Reprogramar: selector de fecha + franja (9-21, tramos 30min) → inserta la línea en el mensaje */}
                        <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: 'var(--text-muted)' }}>Reprogramar (opcional)</label>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '12px', flexWrap: 'wrap' }}>
                            <input type="date" className="form-input text-xs" style={{ width: 'auto' }} value={mrwReDate} onChange={e => setMrwReDate(e.target.value)} />
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>de</span>
                            <select className="form-input text-xs" style={{ width: 'auto' }} value={mrwReFrom} onChange={e => setMrwReFrom(e.target.value)}>
                                <option value="">--:--</option>
                                {MRW_TIME_SLOTS.map(t => <option key={t} value={t}>{t}</option>)}
                            </select>
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>a</span>
                            <select className="form-input text-xs" style={{ width: 'auto' }} value={mrwReTo} onChange={e => setMrwReTo(e.target.value)}>
                                <option value="">--:--</option>
                                {MRW_TIME_SLOTS.map(t => <option key={t} value={t}>{t}</option>)}
                            </select>
                            <button type="button" disabled={!mrwReDate}
                                onClick={() => {
                                    const d = new Date(mrwReDate + 'T00:00:00')
                                    const dia = DIAS_ES[d.getDay()]; const diaCap = dia.charAt(0).toUpperCase() + dia.slice(1)
                                    const dd = String(d.getDate()).padStart(2, '0'); const mm = String(d.getMonth() + 1).padStart(2, '0')
                                    const franja = (mrwReFrom && mrwReTo) ? ` de ${mrwReFrom} a ${mrwReTo}` : (mrwReFrom ? ` a partir de las ${mrwReFrom}` : '')
                                    const linea = `Reprogramar entrega para el ${diaCap} ${dd}/${mm}${franja}.`
                                    setMrwMensaje(prev => (prev && prev.trim()) ? (prev.trim() + '\n' + linea) : linea)
                                    setMrwReDate(''); setMrwReFrom(''); setMrwReTo('')
                                }}
                                style={{ fontSize: '11px', fontWeight: 700, padding: '5px 10px', borderRadius: '6px', border: 'none', cursor: mrwReDate ? 'pointer' : 'not-allowed', background: mrwReDate ? 'rgba(16,185,129,0.15)' : 'rgba(255,255,255,0.05)', color: mrwReDate ? '#10B981' : 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                                ➕ Insertar
                            </button>
                        </div>

                        {/* Mensaje libre — aquí va lo que toque (reprogramar, dirección, falso reparto…) */}
                        <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: 'var(--text-muted)' }}>Mensaje a MRW</label>
                        <textarea className="form-input text-xs mb-3" rows={6} style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit' }}
                            value={mrwMensaje} onChange={e => setMrwMensaje(e.target.value)}
                            placeholder={"Ej: Reprogramar entrega para el jueves de 9 a 14h.\nO: Dirección correcta: Calle ... nº ... piso ...\nO: Falso reparto — el cliente estaba en casa, reintentar."} />

                        {/* Adjuntar capturas/imágenes — añade (no reemplaza) y resetea el input,
                            así cancelar el selector de archivos NO borra lo ya adjuntado. */}
                        <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: 'var(--text-muted)' }}>Adjuntar imágenes / captura (opcional)</label>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '12px' }}>
                            <label className="text-xs font-bold" style={{ padding: '5px 10px', borderRadius: '6px', cursor: 'pointer', background: 'rgba(168,85,247,0.10)', border: '1px solid rgba(168,85,247,0.25)', color: '#C084FC', whiteSpace: 'nowrap', width: 'fit-content' }}>
                                📎 Añadir captura/imagen
                                <input type="file" accept="image/*" multiple style={{ display: 'none' }}
                                    onChange={async e => {
                                        const fs = Array.from(e.target.files || []); e.target.value = ''
                                        if (!fs.length) return
                                        // Copiar la imagen a memoria YA: si el archivo del disco cambia/se sincroniza
                                        // (OneDrive, captura recién guardada…) antes de enviar, Chrome aborta la subida
                                        // con "Failed to fetch" sin que llegue a n8n.
                                        try {
                                            const copies = await Promise.all(fs.map(async f => new File([await f.arrayBuffer()], f.name, { type: f.type || 'image/png' })))
                                            setMrwFiles(prev => [...prev, ...copies])
                                        } catch (err) {
                                            setWaToast({ type: 'error', message: `❌ No se pudo leer la imagen (${err.message}). Guárdala en el Escritorio y vuelve a adjuntarla.` })
                                        }
                                    }} />
                            </label>
                            {mrwFiles.length > 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                    {mrwFiles.map((f, i) => (
                                        <span key={i} className="text-[11px]" style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '300px' }}>🖼️ {f.name}</span>
                                            <button type="button" onClick={() => setMrwFiles(prev => prev.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', color: '#EF4444', cursor: 'pointer', fontSize: '12px' }}>✕</button>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div style={{ display: 'flex', gap: '8px' }}>
                            <div style={{ flex: 1 }}>
                                <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: 'var(--text-muted)' }}>Para</label>
                                <input type="text" className="form-input text-xs mb-3" style={{ width: '100%' }} value={mrwTo} onChange={e => setMrwTo(e.target.value)} />
                            </div>
                            <div style={{ flex: 1 }}>
                                <label className="text-[10px] font-semibold uppercase tracking-wider block mb-1" style={{ color: 'var(--text-muted)' }}>Asunto</label>
                                <input type="text" className="form-input text-xs mb-3" style={{ width: '100%' }} value={mrwSubject} onChange={e => setMrwSubject(e.target.value)} />
                            </div>
                        </div>

                        <p className="text-[9px] mb-3" style={{ color: '#C084FC' }}>
                            Se envía: cabecera (Nº envío · Pedido · Destinatario) + tu mensaje. Y se añade una nota 📧 al pedido.
                        </p>

                        <div className="flex gap-2 justify-end">
                            <button className="btn-secondary text-xs" style={{ padding: '0.35rem 0.75rem' }} onClick={() => setMrwModalProfile(null)}>Cancelar</button>
                            <button className="text-xs font-bold"
                                disabled={!mrwTo || !mrwTracking || !mrwMensaje.trim() || mrwSending}
                                style={{
                                    padding: '0.35rem 0.75rem', borderRadius: '6px', border: 'none',
                                    backgroundColor: (mrwTo && mrwTracking && mrwMensaje.trim() && !mrwSending) ? 'rgba(168,85,247,0.2)' : 'rgba(168,85,247,0.05)',
                                    color: (mrwTo && mrwTracking && mrwMensaje.trim() && !mrwSending) ? '#C084FC' : 'var(--text-muted)',
                                    cursor: (mrwTo && mrwTracking && mrwMensaje.trim() && !mrwSending) ? 'pointer' : 'not-allowed',
                                }}
                                onClick={() => sendMrwEmail(mrwModalProfile, { to: mrwTo, subject: mrwSubject, tracking: mrwTracking, pedido: mrwPedido, destinatario: mrwDestinatario, mensaje: mrwMensaje, files: mrwFiles })}>
                                {mrwSending ? '⏳ Enviando...' : '📧 Enviar a MRW'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Toast WhatsApp */}
            {waToast && (
                <div style={{
                    position: 'fixed', bottom: '24px', right: '24px', zIndex: 100,
                    padding: '12px 20px', borderRadius: '10px',
                    backgroundColor: waToast.type === 'success' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                    border: `1px solid ${waToast.type === 'success' ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
                    color: waToast.type === 'success' ? '#10B981' : '#EF4444',
                    fontSize: '13px', fontWeight: 600,
                    boxShadow: '0 10px 30px rgba(0,0,0,0.4)',
                    backdropFilter: 'blur(12px)',
                    animation: 'slideInRight 0.3s ease-out',
                }}
                    onClick={() => setWaToast(null)}>
                    {waToast.message}
                </div>
            )}

            {/* Tab Navigation — Pedidos principal + menú ⋮ para vistas secundarias */}
            <div className="flex items-center gap-1 mb-4" style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '0' }}>
                <button onClick={() => setActiveTab('pedidos')}
                    className="text-xs font-semibold px-4 py-2.5 transition-all"
                    style={{
                        color: activeTab === 'pedidos' ? 'var(--text-primary)' : 'var(--text-muted)',
                        borderBottom: activeTab === 'pedidos' ? '2px solid var(--color-primary-500)' : '2px solid transparent',
                        marginBottom: '-1px',
                    }}>
                    📋 Pedidos
                </button>
                {(() => {
                    const secondary = [
                        { key: 'codigos', label: '📍 Códigos Postales' },
                        { key: 'historico', label: '📊 Histórico Inc.' },
                        { key: 'resoluciones', label: '📋 Resoluciones' },
                    ]
                    const activeSec = secondary.find(t => t.key === activeTab)
                    return (
                        <div style={{ marginLeft: 'auto', position: 'relative' }}>
                            <button onClick={() => setShowTabMenu(v => !v)}
                                className="text-xs font-semibold px-3 py-2.5 transition-all flex items-center gap-1.5"
                                title="Más vistas"
                                style={{
                                    color: activeSec ? 'var(--text-primary)' : 'var(--text-muted)',
                                    borderBottom: activeSec ? '2px solid var(--color-primary-500)' : '2px solid transparent',
                                    marginBottom: '-1px',
                                }}>
                                {activeSec ? activeSec.label : '⋮ Más'} <span style={{ fontSize: '8px', opacity: 0.7 }}>▾</span>
                            </button>
                            {showTabMenu && (
                                <>
                                    <div onClick={() => setShowTabMenu(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                                    <div style={{ position: 'absolute', right: 0, top: '100%', marginTop: '6px', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '8px', boxShadow: '0 6px 20px rgba(0,0,0,0.35)', zIndex: 50, minWidth: '190px', overflow: 'hidden' }}>
                                        {secondary.map(t => (
                                            <button key={t.key} onClick={() => { setActiveTab(t.key); setShowTabMenu(false) }}
                                                className="w-full text-left text-xs font-semibold px-4 py-2.5 transition-all"
                                                style={{
                                                    color: activeTab === t.key ? 'var(--color-primary-500)' : 'var(--text-secondary)',
                                                    backgroundColor: activeTab === t.key ? 'rgba(255,255,255,0.05)' : 'transparent',
                                                    border: 'none', cursor: 'pointer', display: 'block',
                                                }}>
                                                {t.label}
                                            </button>
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>
                    )
                })()}
            </div>

            {activeTab === 'pedidos' ? (
            <>
            {/* KPI Cards — agrupados: del rango temporal | persistentes (no dependen de día) | incidencias */}
            <div className="flex gap-1.5 mb-4 overflow-x-auto items-stretch" style={{ WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', paddingBottom: 2 }}>
                {/* Grupo 1: dependen del rango temporal */}
                {[
                    { key: 'todos', label: 'Total', value: counts.total, color: 'var(--text-primary)' },
                ].map(kpi => (
                    <button key={kpi.key} onClick={() => { setFilter(kpi.key); setShowDeliveryModal(null) }}
                        className="card transition-all flex items-center gap-1.5"
                        style={{
                            padding: '0.35rem 0.6rem',
                            borderColor: filter === kpi.key ? kpi.color : undefined,
                            boxShadow: filter === kpi.key ? `0 0 12px ${kpi.color}22` : undefined,
                        }}>
                        <span className="text-base font-bold" style={{ color: kpi.color }}>{kpi.value}</span>
                        <span className="text-[9px] uppercase font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>{kpi.label}</span>
                    </button>
                ))}

                {/* Grupo 1 (pedidos): Total + Pendiente + Programados van juntos */}
                <button onClick={() => { setFilter('pendiente'); setShowDeliveryModal(null) }}
                    className="card transition-all flex items-center gap-1.5"
                    style={{
                        padding: '0.35rem 0.6rem',
                        borderColor: filter === 'pendiente' ? '#06B6D4' : undefined,
                        boxShadow: filter === 'pendiente' ? `0 0 12px #06B6D422` : undefined,
                    }}
                    title="Pedidos fijados manualmente — no caducan al cambiar de día">
                    <span className="text-base font-bold" style={{ color: '#06B6D4' }}>{counts.pendiente}</span>
                    <span className="text-[9px] uppercase font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>📌 PEND</span>
                </button>
                <button onClick={() => { setFilter('programado'); setShowDeliveryModal(null) }}
                    className="card transition-all flex items-center gap-1.5"
                    style={{
                        padding: '0.35rem 0.6rem',
                        borderColor: filter === 'programado' ? '#A78BFA' : undefined,
                        boxShadow: filter === 'programado' ? `0 0 12px #A78BFA22` : undefined,
                    }}
                    title={scheduledDue.length > 0 ? `${scheduledDue.length} para enviar HOY o vencidos` : 'Envíos programados a futuro — independientes del día'}>
                    <span className="text-base font-bold" style={{ color: '#A78BFA' }}>{counts.programado}</span>
                    <span className="text-[9px] uppercase font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        📅 PROG{scheduledDue.length > 0 ? ` · ${scheduledDue.length} hoy` : ''}
                    </span>
                </button>
                {/* Confirmados sin enviar: el cliente confirmó en Kanal pero el envío no se ha creado.
                    Independiente del día — aquí caen los que confirman tarde y ya no salen en "Hoy"/"Ayer" */}
                {(() => {
                    const nOld = confirmedPending.filter(p => {
                        const t = new Date(p.chatwoot_updated_at || p.created_at).getTime()
                        return (Date.now() - t) >= 2 * 24 * 60 * 60 * 1000
                    }).length
                    const color = nOld > 0 ? '#F97316' : '#10B981'
                    return (
                        <button onClick={() => { setFilter('conf_pend'); setShowDeliveryModal(null) }}
                            className="card transition-all flex items-center gap-1.5"
                            style={{
                                padding: '0.35rem 0.6rem',
                                borderColor: filter === 'conf_pend' ? color : undefined,
                                boxShadow: filter === 'conf_pend' ? `0 0 12px ${color}22` : undefined,
                            }}
                            title={nOld > 0
                                ? `${confirmedPending.length} confirmados sin enviar · ${nOld} llevan 2+ días confirmados sin salir`
                                : 'Confirmados por el cliente cuyo envío aún no se ha creado — no caducan al cambiar de día'}>
                            <span className="text-base font-bold" style={{ color }}>{confirmedPending.length}</span>
                            <span className="text-[9px] uppercase font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                ✅ CONF SIN ENVIAR{nOld > 0 ? ` · ${nOld} ⚠️` : ''}
                            </span>
                        </button>
                    )
                })()}
                {/* Aceptados sin salir: ATC aceptó en Lobby pero LOPI no generó el envío en 48h.
                    Los pedidos nuevos les adelantan sin que nadie lo vea — así se perdió el
                    lote de Baleares de ago-2026 (15 pedidos, uno 9 días en el limbo). */}
                {(() => {
                    const nOld = stuckAccepted.filter(p => {
                        const t = new Date(p.resolution_changed_at).getTime()
                        return (Date.now() - t) >= 4 * 24 * 60 * 60 * 1000
                    }).length
                    const nBal = stuckAccepted.filter(p => /\b07\d{3}\b/.test(p.shipping_address_clean || '')).length
                    const color = nOld > 0 ? '#EF4444' : stuckAccepted.length > 0 ? '#F97316' : '#10B981'
                    return (
                        <button onClick={() => { setFilter('acept_pend'); setShowDeliveryModal(null) }}
                            className="card transition-all flex items-center gap-1.5"
                            style={{
                                padding: '0.35rem 0.6rem',
                                borderColor: filter === 'acept_pend' ? color : undefined,
                                boxShadow: filter === 'acept_pend' ? `0 0 12px ${color}22` : undefined,
                            }}
                            title={stuckAccepted.length > 0
                                ? `${stuckAccepted.length} aceptados en Lobby hace +48h sin envío generado${nBal > 0 ? ` · ${nBal} de Baleares` : ''}${nOld > 0 ? ` · ${nOld} llevan +4 días → reclamar a LOPI` : ''} — pedidos posteriores ya han salido`
                                : 'Aceptados en Lobby cuyo envío no se genera en 48h — detecta lotes que LOPI se salta'}>
                            <span className="text-base font-bold" style={{ color }}>{stuckAccepted.length}</span>
                            <span className="text-[9px] uppercase font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                🚚 ACEPT SIN SALIR{nOld > 0 ? ` · ${nOld} 🔴` : ''}
                            </span>
                        </button>
                    )
                })()}
                {/* Enviados >7 días sin resolver: reexpedidos que Trakium deja congelados en
                    ON_TRANSIT y paquetes perdidos/acumulados en franquicia (caso María Pérez).
                    Cada uno ya está pagado a MRW: hay que reclamarlo o pedir devolución. */}
                {(() => {
                    const nVeryOld = stuckShipped.filter(p => {
                        const t = new Date(p.resolution_changed_at).getTime()
                        return (Date.now() - t) >= 14 * 24 * 60 * 60 * 1000
                    }).length
                    const color = nVeryOld > 0 ? '#EF4444' : '#F59E0B'
                    return (
                        <button onClick={() => { setFilter('env_atascado'); setShowDeliveryModal(null) }}
                            className="card transition-all flex items-center gap-1.5"
                            style={{
                                padding: '0.35rem 0.6rem',
                                borderColor: filter === 'env_atascado' ? color : undefined,
                                boxShadow: filter === 'env_atascado' ? `0 0 12px ${color}22` : undefined,
                            }}
                            title={nVeryOld > 0
                                ? `${stuckShipped.length} envíos llevan +7 días en tránsito sin entregarse ni devolverse · ${nVeryOld} llevan +14 días (reclamar a MRW/LOPI)`
                                : 'Envíos con +7 días en tránsito sin resolverse — reexpedidos congelados o paquetes parados en la franquicia'}>
                            <span className="text-base font-bold" style={{ color }}>{stuckShipped.length}</span>
                            <span className="text-[9px] uppercase font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>
                                🐢 ENV +7D{nVeryOld > 0 ? ` · ${nVeryOld} 🔴` : ''}
                            </span>
                        </button>
                    )
                })()}

                {/* Separador PRINCIPAL — incidencias es OTRA categoría (no son pedidos) */}
                <div style={{ width: '2px', backgroundColor: 'var(--border-color)', margin: '0 14px', alignSelf: 'stretch', borderRadius: '1px' }} />

                {/* Grupo 2 (incidencias): Incidencias + Inc. pendientes van juntos */}
                <button onClick={() => { setFilter('incidencia'); setIncidentSubtab('respondidas'); setShowDeliveryModal(null) }}
                    className="card transition-all flex items-center gap-1.5"
                    style={{
                        padding: '0.35rem 0.6rem',
                        borderColor: (filter === 'incidencia' && incidentSubtab !== 'pendientes') ? '#FB923C' : undefined,
                        boxShadow: (filter === 'incidencia' && incidentSubtab !== 'pendientes') ? `0 0 12px #FB923C22` : undefined,
                    }}
                    title={`${activeIncidentsToday.length} incidencias entraron hoy · ${counts.incidencia} activas en total`}>
                    <span className="text-base font-bold" style={{ color: '#FB923C' }}>{activeIncidentsToday.length}</span>
                    <span className="text-[9px] uppercase font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        ⚠️ INC HOY · <span style={{ color: 'var(--text-secondary)' }}>{counts.incidencia} total</span>
                    </span>
                    {(() => {
                        const nResp = allIncidents.filter(p => esRespondidaCliente(p) && !esIncidenciaBeeping(p) && !(Array.isArray(p.notes_log) && p.notes_log.some(n => n.type === 'mrw_email') && !p._reIncidentAfterEmail)).length
                        return nResp > 0 ? (
                            <span className="text-[10px] font-bold" title={`${nResp} incidencias respondidas por el cliente, pendientes de avisar a MRW`}
                                style={{ backgroundColor: '#EF4444', color: '#fff', borderRadius: '999px', padding: '1px 7px', marginLeft: '4px' }}>📩 {nResp}</span>
                        ) : null
                    })()}
                </button>
                {/* Incidencias pendientes (fijadas) — pegado a Incidencias */}
                {(() => {
                    const nIncPend = pinnedOrders.filter(p => p.has_beeping_incident || p.has_trakium_incident).length
                    const act = filter === 'incidencia' && incidentSubtab === 'pendientes'
                    return (
                        <button onClick={() => { setFilter('incidencia'); setIncidentSubtab('pendientes'); setIncidentCatFilter(null); setShowDeliveryModal(null) }}
                            className="card transition-all flex items-center gap-1.5"
                            style={{
                                padding: '0.35rem 0.6rem',
                                borderColor: act ? '#06B6D4' : undefined,
                                boxShadow: act ? `0 0 12px #06B6D422` : undefined,
                            }}
                            title="Incidencias fijadas manualmente (pendientes de revisar)">
                            <span className="text-base font-bold" style={{ color: '#06B6D4' }}>{nIncPend}</span>
                            <span className="text-[9px] uppercase font-semibold tracking-wider" style={{ color: 'var(--text-muted)' }}>📌 INC PEND</span>
                        </button>
                    )
                })()}
            </div>

            {/* Filtro por ESTADO DE ENVÍO (tracking) — SOLO en Total (o con un estado ya seleccionado); no en pendientes/programados/incidencias */}
            {(filter === 'todos' || filter.startsWith('st_')) && (
            <div className="flex items-center gap-2 mb-4 overflow-x-auto" style={{ WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', paddingBottom: 2 }}>
                <span className="text-[10px] font-bold uppercase tracking-wider self-center" style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>📦 Estado del envío</span>
                <div className="flex items-center gap-1" style={{ padding: '3px', borderRadius: '10px', backgroundColor: 'rgba(255,255,255,0.035)', border: '1px solid var(--border-light)' }}>
                    {[
                        { key: 'st_pendiente', label: 'Pendiente', value: counts.t_pendiente, color: '#9CA3AF' },
                        { key: 'st_pend_envio', label: 'Pend. envío', value: counts.t_pend_envio, color: '#A78BFA' },
                        { key: 'st_enviado', label: 'Enviado', value: counts.t_enviado, color: '#3B82F6' },
                        { key: 'st_entregado', label: 'Entregado', value: counts.t_entregado, color: '#22C55E' },
                        { key: 'st_devuelto', label: 'Devuelto', value: counts.t_devuelto, color: '#EF4444' },
                        { key: 'st_cancelado', label: 'Cancelado', value: counts.t_cancelado, color: '#6B7280' },
                    ].map(chip => {
                        const active = filter === chip.key
                        return (
                            <button key={chip.key} onClick={() => { setFilter(active ? 'todos' : chip.key); setShowDeliveryModal(null) }}
                                className="transition-all flex items-center gap-1.5"
                                style={{
                                    padding: '0.3rem 0.7rem', borderRadius: '999px', cursor: 'pointer', whiteSpace: 'nowrap',
                                    border: `1px solid ${active ? chip.color : 'transparent'}`,
                                    backgroundColor: active ? `${chip.color}22` : 'transparent',
                                }}
                                title={`Filtrar: ${chip.label}`}>
                                <span style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: chip.color, display: 'inline-block', flexShrink: 0 }} />
                                <span className="text-sm font-bold" style={{ color: chip.color }}>{chip.value}</span>
                                <span className="text-[10px] font-medium" style={{ color: active ? chip.color : 'var(--text-secondary)' }}>{chip.label}</span>
                            </button>
                        )
                    })}
                </div>
            </div>
            )}

            {/* Mini-tabs Activas / Resueltas — visibles solo con filtro Incidencias */}
            {filter === 'incidencia' && (
                <div className="flex items-center gap-1.5 mb-3" style={{ flexWrap: 'wrap' }}>
                    {(() => {
                        const yaAvisadaMrw = (p) => Array.isArray(p.notes_log) && p.notes_log.some(n => n.type === 'mrw_email') && !p._reIncidentAfterEmail
                        const beepingList = allIncidents.filter(esIncidenciaBeeping)
                        const respList = allIncidents.filter(p => !yaAvisadaMrw(p) && !esIncidenciaBeeping(p) && esRespondidaCliente(p))
                        const activasList = allIncidents.filter(p => !yaAvisadaMrw(p) && !esIncidenciaBeeping(p) && !esRespondidaCliente(p))
                        const reprogList = allIncidents.filter(p => yaAvisadaMrw(p) && !esIncidenciaBeeping(p))
                        return [
                            { key: 'respondidas', label: '📩 Respondidas', value: respList.length, color: '#10B981', sub: 'el cliente respondió · avisar a MRW', alert: respList.length },
                            { key: 'activas', label: '🟠 Activas', value: activasList.length, color: '#FB923C', sub: 'esperando respuesta del cliente' },
                            { key: 'reprogramadas', label: '🔄 Reprogramadas', value: reprogList.length, color: '#A78BFA', sub: 'avisadas a MRW · seguimiento' },
                            { key: 'gestionadas', label: '✅ Gestionadas', value: resolvedIncidentsMonth.length, color: '#10B981', sub: incidentMonthMeta.esActual ? `${resolvedIncidentsToday.length} hoy · últimos 30 días` : incidentMonthMeta.label },
                            // Beeping aparte: la pestaña desaparece sola cuando no quede ninguna
                            ...(beepingList.length > 0 || incidentSubtab === 'beeping'
                                ? [{ key: 'beeping', label: '📦 Beeping', value: beepingList.length, color: '#60A5FA', sub: 'antiguas · aparte' }]
                                : []),
                            // Archivadas: solo la ve el admin (recogida en oficina, vacaciones…)
                            ...(!isAtc
                                ? [{ key: 'archivadas', label: '🗃️ Archivadas', value: archivedIncidents.length, color: '#64748B', sub: 'aparcadas · solo tú' }]
                                : []),
                        ]
                    })().map(t => (
                        <button key={t.key} onClick={() => { setIncidentSubtab(t.key); setIncidentCatFilter(null) }}
                            className="text-xs font-semibold transition-all"
                            style={{
                                padding: '0.35rem 0.7rem',
                                borderRadius: '6px',
                                border: `1px solid ${incidentSubtab === t.key ? t.color : 'var(--border-color)'}`,
                                backgroundColor: incidentSubtab === t.key ? `${t.color}15` : 'transparent',
                                color: incidentSubtab === t.key ? t.color : 'var(--text-secondary)',
                                cursor: 'pointer',
                            }}>
                            {t.label} {t.alert > 0
                                ? <span className="font-bold ml-1" style={{ backgroundColor: '#EF4444', color: '#fff', borderRadius: '999px', padding: '0 6px', fontSize: '11px', display: 'inline-block', minWidth: '18px', textAlign: 'center' }}>{t.value}</span>
                                : <span className="font-bold ml-1">{t.value}</span>}
                            {t.sub && <span className="text-[9px] ml-1.5 font-normal opacity-70">· {t.sub}</span>}
                        </button>
                    ))}
                    {/* (Ordenar movido a la barra de incidencias de abajo) */}
                    {/* Selector de mes (Gestionadas) — a la derecha, solo para comparar */}
                    {incidentSubtab === 'gestionadas' && (
                        <div className="flex items-center gap-1.5" style={{ marginLeft: 'auto' }}>
                            <div className="flex items-center gap-0.5 rounded-lg" style={{ border: '1px solid var(--border-color)', padding: '1px' }}>
                                <button onClick={() => cambiarIncidentMonth(-1)} className="px-1.5 rounded" style={{ color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '13px', fontWeight: 700 }} title="Mes anterior">‹</button>
                                <span className="text-[11px] font-bold px-1" style={{ minWidth: '92px', textAlign: 'center', color: 'var(--text-primary)' }}>{incidentMonthMeta.esActual ? 'Recientes · 30d' : incidentMonthMeta.label}</span>
                                <button onClick={() => { if (!incidentMonthMeta.esActual) cambiarIncidentMonth(1) }} disabled={incidentMonthMeta.esActual} className="px-1.5 rounded" style={{ color: 'var(--text-secondary)', cursor: incidentMonthMeta.esActual ? 'default' : 'pointer', opacity: incidentMonthMeta.esActual ? 0.35 : 1, fontSize: '13px', fontWeight: 700 }} title="Mes siguiente">›</button>
                            </div>
                            {!incidentMonthMeta.esActual && (
                                <button onClick={() => { setIncidentMonth(incidentMonthMeta.actualStr); setIncidentCatFilter(null) }} className="text-[9px] font-semibold px-1.5 py-0.5 rounded" style={{ color: '#60A5FA', backgroundColor: 'rgba(59,130,246,0.12)', cursor: 'pointer' }}>Actual</button>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Aviso cuando no hay incidencias gestionadas hoy (solo en el mes actual) */}
            {filter === 'incidencia' && incidentSubtab === 'gestionadas' && incidentMonthMeta.esActual && resolvedIncidentsToday.length === 0 && resolvedIncidentsMonth.length > 0 && (
                <div className="mb-3 text-xs text-center" style={{ padding: '8px 12px', borderRadius: '6px', border: '1px dashed var(--border-color)', color: 'var(--text-muted)' }}>
                    🙌 Sin incidencias gestionadas hoy · mostrando las de {incidentMonthMeta.label}
                </div>
            )}

            {/* Tabla de pedidos */}
            <div className="card" style={{ overflowX: 'auto' }}>
                <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid var(--border-color)' }}>
                    <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        Pedidos recientes
                        {filter !== 'todos' && (
                            <span className="ml-2 text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                                — filtro: {filter.startsWith('st_') ? (RESOLUCION[filter.slice(3)]?.label || filter.slice(3)) : filter === 'pendiente' ? '📌 Pendiente' : filter === 'programado' ? '📅 Programados' : filter === 'conf_pend' ? '✅ Confirmados sin enviar' : filter === 'acept_pend' ? '🚚 Aceptados en Lobby sin envío generado (+48h)' : filter === 'env_atascado' ? '🐢 Enviados +7 días sin resolver' : filter === 'incidencia' ? (incidentSubtab === 'gestionadas' ? `✅ Incidencias gestionadas · ${incidentMonthMeta.label}` : incidentSubtab === 'pendientes' ? '📌 Incidencias pendientes' : incidentSubtab === 'beeping' ? '📦 Incidencias Beeping' : incidentSubtab === 'archivadas' ? '🗃️ Incidencias archivadas' : '⚠️ Incidencias activas') : filter === 'ok' ? '✅ OK' : filter === 'revisar' ? '⚠️ Revisar' : `${SEMAFORO_CONFIG[filter]?.emoji || ''} ${SEMAFORO_CONFIG[filter]?.label || filter}`}
                            </span>
                        )}
                        {searchQuery.trim() && (
                            <span className="ml-2 text-xs font-normal" style={{ color: '#60A5FA' }}>
                                — buscando en todo el histórico: &ldquo;{searchQuery.trim()}&rdquo;{searching ? ' · cargando…' : ''}
                            </span>
                        )}
                    </h2>
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {searchQuery.trim()
                            ? `${filtered.length} resultados${filtered.length >= 100 ? ' (límite 100 — afina la búsqueda)' : ''}`
                            : `${filtered.length} pedidos${timeRange === 'custom' && customDate ? ` · ${new Date(customDate + 'T00:00:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}${timeRange === 'range' && customDate ? ` · ${new Date(customDate + 'T00:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}${customDateEnd ? ` → ${new Date(customDateEnd + 'T00:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}` : ' → hoy'}` : ''} · auto-refresco 5min`
                        }
                    </span>
                </div>

                {/* Analytics de Incidencias — compacta */}
                {filter === 'incidencia' && (allIncidents.length > 0 || resolvedIncidentsMonth.length > 0) && (() => {
                    const total = filtered.length
                    // Contar contactados vs no contactados desde datos reales
                    let respondido = 0, esperando = 0, noContactado = 0, resueltos = 0
                    let byRes = { reprogramar: 0, urgente_recuperar: 0, revisar: 0 }
                    let totalImporte = 0

                    filtered.forEach(p => {
                        const notif = incidentStats.find(n => n.shopify_order_name === p.shopify_order_name)
                        const cws = p.chatwoot_status
                        const hasResponded = cws && cws !== 'sin_contacto' && cws !== 'esperando'
                        if (p.incident_resolution) {
                            resueltos++
                            byRes[p.incident_resolution] = (byRes[p.incident_resolution] || 0) + 1
                        } else if (hasResponded) {
                            respondido++
                        } else if (notif || cws === 'esperando') {
                            esperando++
                        } else {
                            noContactado++
                        }
                        const imp = parseFloat((p.order_total || '0').replace(/[^0-9.,]/g, '').replace(',', '.'))
                        if (!isNaN(imp)) totalImporte += imp
                    })

                    const motivoMap = {}
                    incidentStats.forEach(n => {
                        const m = n.motivo || n.incident_description || 'Sin motivo'
                        motivoMap[m] = (motivoMap[m] || 0) + 1
                    })
                    const topMotivos = Object.entries(motivoMap).sort((a, b) => b[1] - a[1]).slice(0, 3)

                    // % de incidencias que FINALMENTE acabaron entregadas (tasa de recuperación)
                    // Se mide sobre todas las incidencias del periodo: activas + gestionadas (30 días)
                    const _seenInc = new Set()
                    const incDedup = [...allIncidents, ...resolvedIncidentsMonth].filter(p => {
                        if (_seenInc.has(p.id)) return false
                        _seenInc.add(p.id); return true
                    })
                    const incEntregadas = incDedup.filter(p => p.resolution_status === 'entregado' || p.beeping_shipment_status === 5).length
                    const pctEntregadas = incDedup.length > 0 ? Math.round(100 * incEntregadas / incDedup.length) : null

                    // Conteo por CATEGORÍA de resolución (chips clicables) sobre la base del subtab
                    const _yaAvisadaMrw = (p) => Array.isArray(p.notes_log) && p.notes_log.some(n => n.type === 'mrw_email') && !p._reIncidentAfterEmail
                    const baseInc = incidentSubtab === 'gestionadas' ? resolvedIncidentsMonth
                        : incidentSubtab === 'archivadas' ? archivedIncidents
                        : incidentSubtab === 'beeping' ? allIncidents.filter(esIncidenciaBeeping)
                        : incidentSubtab === 'reprogramadas' ? allIncidents.filter(p => _yaAvisadaMrw(p) && !esIncidenciaBeeping(p))
                        : incidentSubtab === 'respondidas' ? allIncidents.filter(p => !_yaAvisadaMrw(p) && !esIncidenciaBeeping(p) && esRespondidaCliente(p))
                        : allIncidents.filter(p => !_yaAvisadaMrw(p) && !esIncidenciaBeeping(p) && !esRespondidaCliente(p))
                    const catCounts = {}
                    baseInc.forEach(p => { const c = getIncidentCat(p); catCounts[c] = (catCounts[c] || 0) + 1 })
                    const CAT_META = {
                        reprogramar: { label: 'Reprogramar', color: '#06B6D4' },
                        direccion_incorrecta: { label: 'Cambiar dir.', color: '#A855F7' },
                        revisar: { label: 'Revisar', color: '#F59E0B' },
                        falso_reparto: { label: 'Reclamar', color: '#DC2626' },
                        urgente_recuperar: { label: 'Perdido', color: '#EF4444' },
                        incidencia_resuelta: { label: 'Resuelta', color: '#10B981' },
                        esperando: { label: 'Esperando resp.', color: '#60A5FA' },
                        sin_contactar: { label: 'Sin contactar', color: '#9CA3AF' },
                    }
                    const CAT_ORDER = ['reprogramar', 'direccion_incorrecta', 'revisar', 'falso_reparto', 'urgente_recuperar', 'incidencia_resuelta', 'esperando', 'sin_contactar']

                    return (
                        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg px-4 py-2.5" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)' }}>
                            {/* Total */}
                            <div className="flex items-center gap-2">
                                <span className="text-lg font-black" style={{ color: '#EF4444' }}>{total}</span>
                                <span className="text-[10px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>incidencias</span>
                            </div>
                            <span style={{ color: 'var(--border-color)' }}>|</span>
                            {/* Filtro por RESULTADO de entrega (solo gestionadas; entregadas ocultas por defecto) */}
                            {incidentSubtab === 'gestionadas' && (() => {
                                const oc = { por_entregar: 0, devuelto: 0, entregado: 0 }
                                baseInc.forEach(p => { const o = deliveryOutcome(p); oc[o] = (oc[o] || 0) + 1 })
                                const OUT_META = [
                                    { key: 'por_entregar', label: '📦 Por entregar', color: '#60A5FA' },
                                    { key: 'devuelto', label: '↩️ Devueltas', color: '#EF4444' },
                                    { key: 'entregado', label: '✅ Entregadas', color: '#22C55E' },
                                ]
                                return (
                                    <div className="flex items-center gap-1.5" style={{ flexWrap: 'wrap' }}>
                                        {OUT_META.map(o => {
                                            const activo = outcomeFilter === o.key
                                            return (
                                                <button key={o.key} onClick={() => setOutcomeFilter(activo ? null : o.key)}
                                                    className="text-[11px] font-bold px-2 py-1 rounded transition-all"
                                                    title={activo ? 'Quitar filtro' : `Ver solo: ${o.label}`}
                                                    style={{ backgroundColor: `${o.color}${activo ? '33' : '1f'}`, color: o.color, border: `1px solid ${activo ? o.color : 'transparent'}`, cursor: 'pointer', opacity: (o.key === 'entregado' && !activo) ? 0.55 : 1 }}>
                                                    {oc[o.key] || 0} {o.label}
                                                </button>
                                            )
                                        })}
                                        {outcomeFilter && (
                                            <button onClick={() => setOutcomeFilter(null)} className="text-[10px] px-1.5 py-1 rounded" style={{ color: 'var(--text-muted)', cursor: 'pointer' }} title="Por defecto (ocultar entregadas)">✕</button>
                                        )}
                                        <span style={{ color: 'var(--border-color)' }}>·</span>
                                    </div>
                                )
                            })()}
                            {/* Categorías de resolución (motivo) — desplegadas en Activas; plegadas (botón) en el resto */}
                            <div className="flex items-center gap-1.5" style={{ flexWrap: 'wrap' }}>
                                {incidentSubtab !== 'activas' && (
                                    <button onClick={() => setShowCatChips(v => !v)}
                                        className="text-[11px] font-bold px-2 py-1 rounded transition-all"
                                        title="Filtrar por motivo de la incidencia"
                                        style={{ backgroundColor: (showCatChips || incidentCatFilter) ? 'rgba(255,255,255,0.08)' : 'transparent', color: incidentCatFilter ? (CAT_META[incidentCatFilter]?.color || 'var(--text-secondary)') : 'var(--text-secondary)', border: '1px solid var(--border-color)', cursor: 'pointer' }}>
                                        🏷️ Motivo{incidentCatFilter ? `: ${CAT_META[incidentCatFilter]?.label || ''}` : ''} {showCatChips ? '▴' : '▾'}
                                    </button>
                                )}
                                {(incidentSubtab === 'activas' || incidentSubtab === 'respondidas' || showCatChips) && CAT_ORDER.filter(c => catCounts[c] > 0).map(c => {
                                    const meta = CAT_META[c]
                                    const activo = incidentCatFilter === c
                                    return (
                                        <button key={c} onClick={() => setIncidentCatFilter(activo ? null : c)}
                                            className="text-[11px] font-bold px-2 py-1 rounded transition-all"
                                            title={activo ? 'Quitar filtro' : `Filtrar: ${meta.label}`}
                                            style={{
                                                backgroundColor: `${meta.color}${activo ? '33' : '1f'}`,
                                                color: meta.color,
                                                border: `1px solid ${activo ? meta.color : 'transparent'}`,
                                                cursor: 'pointer',
                                            }}>
                                            {catCounts[c]} {meta.label}
                                        </button>
                                    )
                                })}
                                {incidentCatFilter && (
                                    <button onClick={() => setIncidentCatFilter(null)} className="text-[10px] px-1.5 py-1 rounded" style={{ color: 'var(--text-muted)', cursor: 'pointer' }} title="Quitar filtro">✕</button>
                                )}
                            </div>
                            {/* Ordenar — movido aquí desde los subtabs */}
                            <div className="flex items-center gap-1" style={{ flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.05em', marginRight: '2px' }}>Ordenar:</span>
                                {[
                                    // Gestionadas y Pendientes no tienen orden por prioridad (usan fecha)
                                    ...(incidentSubtab === 'activas' || incidentSubtab === 'respondidas' || incidentSubtab === 'reprogramadas' ? [{ key: 'prioridad', label: '⚡ Prioridad' }] : []),
                                    { key: 'fecha_desc', label: incidentSubtab === 'gestionadas' ? '📅 Recientes (resueltas)' : '📅 Recientes' },
                                    { key: 'pedido_desc', label: '# Mayor' },
                                    { key: 'pedido_asc', label: '# Menor' },
                                ].map(s => {
                                    const effSort = (incidentSort === 'prioridad' && incidentSubtab !== 'activas' && incidentSubtab !== 'reprogramadas') ? 'fecha_desc' : incidentSort
                                    return (
                                    <button key={s.key} onClick={() => setIncidentSort(s.key)} className="text-[10px] font-semibold transition-all" style={{ padding: '0.25rem 0.5rem', borderRadius: '5px', border: `1px solid ${effSort === s.key ? 'rgba(59,130,246,0.3)' : 'transparent'}`, backgroundColor: effSort === s.key ? 'rgba(59,130,246,0.12)' : 'transparent', color: effSort === s.key ? '#60A5FA' : 'var(--text-muted)', cursor: 'pointer' }}>{s.label}</button>
                                    )
                                })}
                            </div>
                            {/* === KPIs del mes — a la derecha; Entrega general separado de los de incidencias === */}
                            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'stretch', gap: '14px' }}>
                                {/* Entrega general (dato global) — caja propia */}
                                <div className="flex flex-col items-center justify-center px-3 py-1 rounded-lg" style={{ minWidth: '92px', border: '1px solid rgba(34,197,94,0.4)', backgroundColor: 'rgba(34,197,94,0.07)' }}
                                    title={`${incidentKpis.entrM} entregados de ${incidentKpis.edSent} enviados · ${incidentKpis.devM} devueltos · ${incidentKpis.enTransitoM} aún en tránsito · ${incidentMonthMeta.label}`}>
                                    <span className="text-base font-black leading-none" style={{ color: '#22C55E' }}>{incidentKpis.pctEntrega !== null ? `${incidentKpis.pctEntrega}%` : '—'}</span>
                                    <span className="text-[8px] uppercase font-bold mt-0.5" style={{ color: '#22C55E', opacity: 0.85 }}>Entrega</span>
                                </div>
                                {/* Métricas de incidencias — caja agrupada */}
                                <div className="flex items-stretch rounded-lg overflow-hidden" style={{ border: '1px solid rgba(251,146,60,0.35)', backgroundColor: 'rgba(251,146,60,0.05)' }}>
                                    {[
                                        { label: '% A incidencia', val: incidentKpis.pctConversion, color: '#FB923C', tip: `${incidentKpis.incM} incidencias de ${incidentKpis.sentM} pedidos enviados · ${incidentMonthMeta.label}` },
                                        { label: 'Inc. entregadas', val: incidentKpis.pctIncEntregadas, color: '#06B6D4', tip: `${incidentKpis.incEntregadasM} de ${incidentKpis.incM} incidencias acabaron entregadas (siguen contando como incidencia) · ${incidentMonthMeta.label}` },
                                    ].map((k, i) => (
                                        <div key={k.label} className="flex flex-col items-center justify-center px-3 py-1" style={{ minWidth: '82px', borderLeft: i > 0 ? '1px solid rgba(251,146,60,0.25)' : 'none' }} title={k.tip}>
                                            <span className="text-sm font-black leading-none" style={{ color: k.color }}>{k.val !== null && k.val !== undefined ? `${k.val}%` : '—'}</span>
                                            <span className="text-[8px] uppercase font-semibold mt-0.5 text-center" style={{ color: 'var(--text-muted)' }}>{k.label}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )
                })()}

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
                ) : filter === 'pendiente' && pinnedOrders.length === 0 && pinnedResolved.length === 0 ? (
                    <div className="text-center py-12 text-sm" style={{ color: 'var(--text-muted)' }}>
                        No hay pedidos fijados — usa 📌 en cualquier pedido para fijarlo para revisión
                    </div>
                ) : filter === 'pendiente' && pinnedOrders.length === 0 && pinnedResolved.length > 0 ? (
                    <div className="text-center py-6 text-sm" style={{ color: 'var(--text-muted)' }}>
                        🎉 Todos los pedidos fijados han sido resueltos
                    </div>
                ) : filter === 'conf_pend' && confirmedPending.length === 0 ? (
                    <div className="text-center py-12 text-sm" style={{ color: 'var(--text-muted)' }}>
                        🎉 Ningún confirmado sin enviar — todos los confirmados están ya en curso
                    </div>
                ) : filter === 'acept_pend' && stuckAccepted.length === 0 ? (
                    <div className="text-center py-12 text-sm" style={{ color: 'var(--text-muted)' }}>
                        🎉 Ningún aceptado sin salir — LOPI está generando todos los envíos en menos de 48h
                    </div>
                ) : filter === 'programado' && scheduledOrders.length === 0 ? (
                    <div className="text-center py-12 text-sm" style={{ color: 'var(--text-muted)' }}>
                        No hay envíos programados — usa 📅 en cualquier pedido para programar fecha de envío
                    </div>
                ) : filter === 'programado' && scheduledDue.length === 0 && scheduledFuture.length > 0 ? (
                    <div className="text-center py-6 text-sm" style={{ color: 'var(--text-muted)' }}>
                        ✅ Ninguno para enviar hoy — {scheduledFuture.length} próximo{scheduledFuture.length === 1 ? '' : 's'} abajo
                    </div>
                ) : filtered.length === 0 ? (
                    <div className="text-center py-12 text-sm" style={{ color: 'var(--text-muted)' }}>
                        {filter === 'incidencia' && incidentSubtab === 'gestionadas'
                            ? `Sin incidencias gestionadas en ${incidentMonthMeta.label}`
                            : `No hay pedidos ${filter !== 'todos' ? `con filtro ${filter}` : ''} para el rango seleccionado`}
                    </div>
                ) : (
                    <div className="overflow-x-auto" style={{ WebkitOverflowScrolling: 'touch' }}>
                        {filter === 'incidencia' ? (
                            /* ===== TABLA ESPECÍFICA DE INCIDENCIAS — misma estructura que pedidos + campos incidencia ===== */
                            <table className="w-full" style={{ borderCollapse: 'separate', borderSpacing: '0 5px', minWidth: '1100px' }}>
                                <thead className="sticky top-0" style={{ zIndex: 10 }}>
                                    <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                                        <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                            style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)', width: '40px' }}></th>
                                        {['Pedido', 'Cliente', 'Dirección', 'Producto', 'Precio', 'Entrega', 'Kanal', 'Fecha'].map(h => (
                                            <th key={h} className="px-2 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                                style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>{h}</th>
                                        ))}
                                        {/* Incident-specific columns — visually distinct with separator */}
                                        {['Motivo Inc.', 'Resolución Inc.', 'Fecha Inc.'].map((h, i) => (
                                            <th key={h} className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                                style={{ color: '#D4A574', backgroundColor: 'var(--bg-table-header)', ...(i === 0 ? { borderLeft: '1px solid rgba(251,146,60,0.12)' } : {}) }}>{h}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {(() => {
                                        let lastIncDateGroup = null
                                        const incDateMap = {}
                                        incidentStats.forEach(n => {
                                            if (n.shopify_order_name && !incDateMap[n.shopify_order_name]) incDateMap[n.shopify_order_name] = n.created_at
                                        })
                                        return filtered.map(p => {
                                        const notif = incidentStats.find(n => n.shopify_order_name === p.shopify_order_name)
                                        // Separador de día. En "Gestionadas" agrupa por fecha de RESOLUCIÓN
                                        // (cuándo se cerró); en "Activas" por fecha de la incidencia.
                                        const esGestionadas = incidentSubtab === 'gestionadas'
                                        let incDaySeparator = null
                                        if (p._gestionadaHoy) {
                                            if (lastIncDateGroup !== '__gestionadas_hoy__') {
                                                lastIncDateGroup = '__gestionadas_hoy__'
                                                incDaySeparator = (
                                                    <tr key="inc-sep-gestionadas-hoy">
                                                        <td colSpan={13} style={{ padding: '22px 12px 10px' }}>
                                                            <span className="text-xs font-extrabold uppercase tracking-wider" style={{ display: 'inline-flex', alignItems: 'center', padding: '5px 14px', borderRadius: '7px', color: '#10B981', backgroundColor: 'rgba(16,185,129,0.14)', border: '1px solid rgba(16,185,129,0.4)' }}>✅ Gestionadas hoy</span>
                                                        </td>
                                                    </tr>
                                                )
                                            }
                                        } else if (incidentSort === 'prioridad' && !esGestionadas && incidentSubtab !== 'pendientes' && incidentSubtab !== 'beeping' && incidentSubtab !== 'archivadas' && p._prio !== undefined) {
                                            // Separadores por grupo de prioridad + sub-separadores por día dentro del grupo
                                            const PRIO_META = incidentSubtab === 'reprogramadas' ? {
                                                0: { label: '⚠️ Avisadas a MRW hace 2+ días hábiles y SIN entregar — reclamar por WhatsApp', color: '#EF4444' },
                                                1: { label: '📧 Avisadas a MRW · en plazo de reparto', color: '#A78BFA' },
                                            } : {
                                                0: { label: '🔁 2ª incidencia — ya reprogramada y MRW no la sacó a reparto → reclamar', color: '#EF4444' },
                                                1: { label: '🚚 LOPI/MRW · cliente ya respondió → avisar a MRW', color: '#FB923C' },
                                                2: { label: '⏳ LOPI/MRW · esperando respuesta del cliente', color: '#94A3B8' },
                                                3: { label: '📦 Beeping · antiguas', color: '#60A5FA' },
                                            }
                                            // Día de referencia: en Reprogramadas el del aviso a MRW; en Activas el de la incidencia
                                            const baseDate = (incidentSubtab === 'reprogramadas' && p._lastMrwEmailAt)
                                                ? p._lastMrwEmailAt
                                                : (incDateMap[p.shopify_order_name] || p.created_at)
                                            const bd = new Date(baseDate)
                                            const rowDateStr = `${bd.getFullYear()}-${String(bd.getMonth() + 1).padStart(2, '0')}-${String(bd.getDate()).padStart(2, '0')}`
                                            const groupKey = `prio-${p._prio}::${rowDateStr}`
                                            if (groupKey !== lastIncDateGroup) {
                                                const prevPrioKey = (typeof lastIncDateGroup === 'string' && lastIncDateGroup.startsWith('prio-')) ? lastIncDateGroup.split('::')[0] : null
                                                const showGroupHeader = prevPrioKey !== `prio-${p._prio}`
                                                lastIncDateGroup = groupKey
                                                const meta = PRIO_META[p._prio] || PRIO_META[1]
                                                const now = new Date()
                                                const todayS = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
                                                const yest = new Date(); yest.setDate(yest.getDate() - 1)
                                                const yestS = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`
                                                const d = new Date(rowDateStr + 'T00:00:00')
                                                const _daysAgo = Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000))
                                                const dLabel = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
                                                const pref = incidentSubtab === 'reprogramadas' ? '📧 Avisadas' : '📅'
                                                const dayLabel = rowDateStr === todayS ? `${pref} hoy` : rowDateStr === yestS ? `${pref} ayer · hace 1d` : `${pref} ${dLabel} · hace ${_daysAgo}d`
                                                incDaySeparator = [
                                                    showGroupHeader ? (
                                                        <tr key={`inc-sep-grupo-${p._prio}`}>
                                                            <td colSpan={13} style={{ padding: '22px 12px 4px' }}>
                                                                <span className="text-xs font-extrabold uppercase tracking-wider" style={{ display: 'inline-flex', alignItems: 'center', padding: '5px 14px', borderRadius: '7px', color: meta.color, backgroundColor: `${meta.color}24`, border: `1px solid ${meta.color}66` }}>{meta.label}</span>
                                                            </td>
                                                        </tr>
                                                    ) : null,
                                                    <tr key={`inc-sep-${groupKey}`}>
                                                        <td colSpan={13} style={{ padding: showGroupHeader ? '4px 12px 6px' : '12px 12px 6px' }}>
                                                            <span className="text-[10px] font-bold uppercase tracking-wider" style={{ display: 'inline-flex', alignItems: 'center', padding: '3px 10px', borderRadius: '6px', color: '#94A3B8', backgroundColor: 'rgba(148,163,184,0.10)', border: '1px dashed rgba(148,163,184,0.35)' }}>{dayLabel}</span>
                                                        </td>
                                                    </tr>,
                                                ]
                                            }
                                        } else if (incidentSort === 'fecha_desc' || (incidentSort === 'prioridad' && (esGestionadas || incidentSubtab === 'pendientes' || incidentSubtab === 'beeping' || incidentSubtab === 'archivadas'))) {
                                            const baseDate = esGestionadas
                                                ? (p.incident_resolved_at || incDateMap[p.shopify_order_name] || p.created_at)
                                                : (incDateMap[p.shopify_order_name] || p.created_at)
                                            let rowDateStr = null
                                            if (baseDate) {
                                                const bd = new Date(baseDate)
                                                rowDateStr = `${bd.getFullYear()}-${String(bd.getMonth() + 1).padStart(2, '0')}-${String(bd.getDate()).padStart(2, '0')}`
                                            }
                                            // Activas / Reprogramadas / Gestionadas van en pestañas separadas → sin sub-corte dentro del día
                                            const emailedBucket = false
                                            const groupKey = rowDateStr ? `${rowDateStr}::${emailedBucket ? 'mrw' : 'pend'}` : null
                                            if (groupKey && groupKey !== lastIncDateGroup) {
                                                const prevDate = lastIncDateGroup ? lastIncDateGroup.split('::')[0] : null
                                                lastIncDateGroup = groupKey
                                                if (rowDateStr !== prevDate) {
                                                    const d = new Date(rowDateStr + 'T00:00:00')
                                                    const now = new Date()
                                                    const todayS = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
                                                    const yest = new Date(); yest.setDate(yest.getDate() - 1)
                                                    const yestS = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`
                                                    const dLabel = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
                                                    const isHoy = rowDateStr === todayS
                                                    const _daysAgo = Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000))
                                                    const label = isHoy ? (esGestionadas ? '✅ Gestionadas hoy' : incidentSubtab === 'reprogramadas' ? '🔄 Reprogramadas hoy' : incidentSubtab === 'pendientes' ? '📌 Incidencias pendientes' : incidentSubtab === 'beeping' ? '📦 Beeping hoy' : incidentSubtab === 'archivadas' ? '🗃️ Archivadas' : '⚠️ Incidencias activas') : rowDateStr === yestS ? '📅 Ayer · hace 1d' : `📅 ${dLabel} · hace ${_daysAgo}d`
                                                    const labelColor = isHoy ? (esGestionadas ? '#10B981' : incidentSubtab === 'reprogramadas' ? '#A78BFA' : incidentSubtab === 'beeping' ? '#60A5FA' : incidentSubtab === 'archivadas' ? '#64748B' : '#FB923C') : '#94A3B8'
                                                    incDaySeparator = (
                                                        <tr key={`inc-sep-${rowDateStr}`}>
                                                            <td colSpan={13} style={{ padding: '22px 12px 10px' }}>
                                                                <span className="text-xs font-extrabold uppercase tracking-wider" style={{ display: 'inline-flex', alignItems: 'center', padding: '5px 14px', borderRadius: '7px', color: labelColor, backgroundColor: `${labelColor}24`, border: `1px solid ${labelColor}66` }}>{label}</span>
                                                            </td>
                                                        </tr>
                                                    )
                                                } else {
                                                    // Mismo día, pasamos al bloque de las ya emailadas a MRW
                                                    incDaySeparator = (
                                                        <tr key={`inc-sep-${rowDateStr}-mrw`}>
                                                            <td colSpan={13} style={{ padding: '14px 12px 8px' }}>
                                                                <span className="text-[11px] font-bold uppercase tracking-wider" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 12px', borderRadius: '7px', color: '#C084FC', backgroundColor: 'rgba(168,85,247,0.12)', border: '1px solid rgba(168,85,247,0.35)' }}>📧 Emailadas a MRW</span>
                                                            </td>
                                                        </tr>
                                                    )
                                                }
                                            }
                                        }
                                        // Derive incident_resolution from multiple sources
                                        let effectiveIncRes = p.incident_resolution
                                        // Fallback 1: Kanal status indicates Cerebro already resolved
                                        if (!effectiveIncRes && p.chatwoot_status === 'reprogramar') effectiveIncRes = 'reprogramar'
                                        // Fallback 2: respuesta del cliente (formulario o WhatsApp) vía cerebro n8n
                                        if (!effectiveIncRes) effectiveIncRes = resolucionPorRespuesta(p)
                                        // Motivo for display purposes only (not used for resolution)
                                        const motivo = notif?.motivo || notif?.incident_description || ''
                                        const ir = INCIDENT_RESOLUTION[effectiveIncRes]
                                        const cw = ((esRespondidaCliente(p) && (!p.chatwoot_status || p.chatwoot_status === 'sin_contacto' || p.chatwoot_status === 'esperando')) ? { color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)', label: 'Respondió', emoji: '📩' } : (CHATWOOT_CONFIG[p.chatwoot_status] || CHATWOOT_CONFIG.sin_contacto))
                                        // Semáforo calc
                                        const bPct = p.beeping_delivery_pct
                                        const cPct = p.codify_delivery_pct
                                        const bSent = p.beeping_sent || 0
                                        const cSent = p.codify_sent || 0
                                        let combinedPct = null
                                        if (bPct !== null && bPct !== undefined && cPct !== null && cPct !== undefined && (bSent + cSent) > 0) {
                                            combinedPct = (bPct * bSent + cPct * cSent) / (bSent + cSent)
                                        } else {
                                            combinedPct = bPct ?? cPct ?? null
                                        }
                                        let localSemaforo = p.semaforo || 'nuevo'
                                        if (p.falta_numero) localSemaforo = 'amarillo'
                                        else if (combinedPct !== null && combinedPct !== undefined) {
                                            if (combinedPct >= 70) localSemaforo = 'verde'
                                            else if (combinedPct >= 40) localSemaforo = 'amarillo'
                                            else localSemaforo = 'rojo'
                                        }
                                        const s = SEMAFORO_CONFIG[localSemaforo] || SEMAFORO_CONFIG.nuevo
                                        const isExpanded = expandedId === p.id
                                        const totalSentRow = bSent + cSent
                                        const totalDeliveredRow = (p.beeping_delivered || 0) + (p.codify_delivered || 0)
                                        const entregaText = combinedPct !== null && combinedPct !== undefined
                                            ? `${Math.round(combinedPct)}% (${totalDeliveredRow}/${totalSentRow})`
                                            : '—'
                                        const beepingUrl = p.raw_data?.beeping_order_id
                                            ? `https://newapp.gobeeping.com/orders/view/${p.raw_data.beeping_order_id}`
                                            : 'https://newapp.gobeeping.com'
                                        const r = RESOLUCION[getResolucionWithDupes(p)] || RESOLUCION.pendiente
                                        // ¿Ya gestionada por nuestra parte? (correo a MRW enviado) → atenuar la fila.
                                        // Salvo que haya entrado una incidencia NUEVA después del último correo:
                                        // entonces toca reemailar la resolución, así que NO la atenuamos.
                                        const mrwHandled = Array.isArray(p.notes_log) && p.notes_log.some(n => n.type === 'mrw_email') && !p._reIncidentAfterEmail

                                        return (
                                            <>
                                            {incDaySeparator}
                                            <tr key={p.id}
                                                className="group"
                                                style={{
                                                    borderBottom: isExpanded ? 'none' : '1px solid var(--border-light)',
                                                    cursor: 'pointer',
                                                    backgroundColor: isExpanded ? 'var(--bg-hover)' : 'transparent',
                                                    outline: p.pinned_review && !p.pinned_resolved_at ? '1.5px solid rgba(6,182,212,0.5)'
                                                        : isSchedulePending(p, todayStr) ? '1.5px solid rgba(167,139,250,0.35)'
                                                        : '1px solid rgba(255,255,255,0.035)',
                                                    outlineOffset: '-1px',
                                                    borderRadius: '4px',
                                                    opacity: (mrwHandled && incidentSubtab !== 'reprogramadas') ? 0.58 : 1,
                                                }}
                                                onMouseEnter={e => { if (!isExpanded) e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)' }}
                                                onMouseLeave={e => { if (!isExpanded) e.currentTarget.style.backgroundColor = 'transparent' }}
                                                onClick={() => toggleExpand(p.id)}
                                            >
                                                {/* Semáforo dot */}
                                                <td className="px-3 py-2.5 text-center">
                                                    <div className="w-3 h-3 rounded-full mx-auto" style={{
                                                        backgroundColor: s.color,
                                                        boxShadow: `0 0 8px ${s.color}55`,
                                                    }} />
                                                </td>

                                                {/* Pedido */}
                                                <td className="px-2 py-2">
                                                    <div>
                                                        <div className="flex items-center gap-1">
                                                            <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                                                                {p.shopify_order_name || '—'}
                                                            </span>
                                                            {(p._attemptCount || 1) >= 2 && (
                                                                <span className="text-[8px] font-bold px-1 py-0.5 rounded-full"
                                                                    style={{ backgroundColor: (p._attemptCount || 1) >= 3 ? 'rgba(239,68,68,0.2)' : 'rgba(107,114,128,0.2)', color: (p._attemptCount || 1) >= 3 ? '#EF4444' : '#9CA3AF', whiteSpace: 'nowrap' }}>
                                                                    🔁 {p._attemptCount}º
                                                                </span>
                                                            )}
                                                            {(notif?.source === 'trakium' || p.has_trakium_incident) ? (
                                                                <a href={p.raw_data?.trakium_order_id ? `https://app.trakiumcrm.com/orders/${p.raw_data.trakium_order_id}?source=orders/all` : `https://app.trakiumcrm.com/orders/all?search=${encodeURIComponent(p.shopify_order_name || '')}`}
                                                                    target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}
                                                                    className="text-[8px] font-medium px-1 py-0.5 rounded hover:underline"
                                                                    style={{ backgroundColor: 'rgba(20,184,166,0.14)', color: '#14B8A6' }}
                                                                    title="Abrir en Trakium (LOPI)">Trakium</a>
                                                            ) : (
                                                                <a href={beepingUrl} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}
                                                                    className="text-[8px] font-medium px-1 py-0.5 rounded hover:underline"
                                                                    style={{ backgroundColor: 'rgba(59,130,246,0.1)', color: '#60A5FA' }}
                                                                    title="Abrir en Beeping">Beeping</a>
                                                            )}
                                                            {Array.isArray(p.notes_log) && (() => {
                                                                const nNotas = p.notes_log.filter(n => n.type !== 'mrw_email').length
                                                                return nNotas > 0 ? (
                                                                    <span className="text-[8px] font-bold px-1 py-0.5 rounded" style={{ backgroundColor: 'rgba(251,191,36,0.15)', color: '#FBBF24', whiteSpace: 'nowrap' }} title={`${nNotas} nota(s) de seguimiento`}>
                                                                        📝{nNotas > 1 ? ` x${nNotas}` : ''}
                                                                    </span>
                                                                ) : null
                                                            })()}
                                                            {Array.isArray(p.notes_log) && (() => {
                                                                const nMails = p.notes_log.filter(n => n.type === 'mrw_email').length
                                                                return nMails > 0 ? (
                                                                    <span className="font-bold px-1 py-0.5 rounded" style={{ fontSize: '13px', lineHeight: 1, backgroundColor: 'rgba(168,85,247,0.18)', color: '#C084FC', whiteSpace: 'nowrap' }} title={`${nMails} correo(s) enviado(s) a MRW`}>
                                                                        📧{nMails > 1 ? <span style={{ fontSize: '9px' }}> x{nMails}</span> : ''}
                                                                    </span>
                                                                ) : null
                                                            })()}
                                                            {p._bizDaysSinceEmail != null && p._bizDaysSinceEmail >= 2 && (
                                                                <span className="text-[8px] font-bold px-1 py-0.5 rounded"
                                                                    style={{ backgroundColor: 'rgba(239,68,68,0.18)', color: '#EF4444', whiteSpace: 'nowrap' }}
                                                                    title={`Avisada a MRW hace ${p._bizDaysSinceEmail} días hábiles y sigue sin entregar → reclamar por WhatsApp`}>
                                                                    ⏱️ {p._bizDaysSinceEmail}d sin reparto
                                                                </span>
                                                            )}
                                                            {recoveryStats.recoveredByOrder[p.shopify_order_name] && (() => {
                                                                const cart = recoveryStats.recoveredByOrder[p.shopify_order_name]
                                                                const sentAt = cart.recovery_sent_at ? new Date(cart.recovery_sent_at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'
                                                                return (
                                                                    <span className="text-[8px] font-bold px-1 py-0.5 rounded"
                                                                        style={{ backgroundColor: 'rgba(139,92,246,0.18)', color: '#8B5CF6', whiteSpace: 'nowrap' }}
                                                                        title={`Recuperado de carrito abandonado · WA enviado ${sentAt}${cart.tipo_abandono ? ` · ${cart.tipo_abandono}` : ''}`}>
                                                                        ♻️ Recuperado
                                                                    </span>
                                                                )
                                                            })()}
                                                            {(p.is_duplicate || duplicatePhones[p.id]) && (
                                                                <span className="text-[8px] font-bold px-1 py-0.5 rounded-full"
                                                                    style={{
                                                                        backgroundColor: (p.is_duplicate || (duplicatePhones[p.id]?.sameProduct && !duplicatePhones[p.id]?.isOriginal)) ? 'rgba(239,68,68,0.15)' : 'rgba(139,92,246,0.15)',
                                                                        color: (p.is_duplicate || (duplicatePhones[p.id]?.sameProduct && !duplicatePhones[p.id]?.isOriginal)) ? '#EF4444' : '#8B5CF6',
                                                                        whiteSpace: 'nowrap',
                                                                    }}
                                                                    title={p.duplicate_of ? `Duplicado de ${p.duplicate_of}` : duplicatePhones[p.id]?.others ? `Pedidos relacionados: ${duplicatePhones[p.id].others}` : ''}>
                                                                    {duplicatePhones[p.id]?.isOriginal ? `📋 Original (${duplicatePhones[p.id]?.others})` : (p.is_duplicate || duplicatePhones[p.id]?.sameProduct) ? '🚫 Duplicado' : '👥 Duplicado'}
                                                                </span>
                                                            )}
                                                            {p.chatwoot_status === 'cancelar' && !p.is_duplicate && !duplicatePhones[p.id] && (
                                                                <span className="text-[8px] font-bold px-1 py-0.5 rounded-full"
                                                                    style={{ backgroundColor: 'rgba(239,68,68,0.18)', color: '#EF4444', border: '1px solid rgba(239,68,68,0.35)', whiteSpace: 'nowrap' }}
                                                                    title="El cliente pidió cancelar — rechazar manualmente en Trakium (no se puede por API)">
                                                                    🚫 Pedir cancelar
                                                                </span>
                                                            )}
                                                            {p.incident_note && (
                                                                <span className="text-[8px] font-bold px-1 py-0.5 rounded"
                                                                    style={{ backgroundColor: 'rgba(251,191,36,0.15)', color: '#FBBF24', whiteSpace: 'nowrap' }}
                                                                    title={p.incident_note}>
                                                                    📝
                                                                </span>
                                                            )}
                                                        </div>
                                                        {(p.duplicate_of || (duplicatePhones[p.id]?.others)) && (
                                                            <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                                                de {p.duplicate_of || duplicatePhones[p.id]?.others}
                                                            </p>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Cliente */}
                                                <td className="px-2 py-2">
                                                    <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{(p.client_name || '—').split(' ')[0]}</span>
                                                    {(p.country === 'PT' || String(p.phone || '').startsWith('+351')) && <span title="Cliente de Portugal" style={{ marginLeft: '4px', fontSize: '11px' }}>🇵🇹</span>}
                                                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{p.phone || ''}</p>
                                                </td>

                                                {/* Dirección (clickable) */}
                                                <td className="px-2 py-2">
                                                    {p.shipping_address_raw || p.shipping_address_clean ? (
                                                        <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.shipping_address_clean || p.shipping_address_raw)}`}
                                                            target="_blank" rel="noopener noreferrer"
                                                            className="text-[10px] hover:underline"
                                                            style={{ color: '#60A5FA', maxWidth: '170px', display: 'inline-block', lineHeight: '1.3' }}
                                                            onClick={e => e.stopPropagation()}>
                                                            {p.shipping_address_raw || p.shipping_address_clean}
                                                        </a>
                                                    ) : (
                                                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>—</span>
                                                    )}
                                                </td>

                                                {/* Producto */}
                                                <td className="px-2 py-2" style={{ maxWidth: '130px' }}>
                                                    <span className="text-[10px]" style={{ color: 'var(--text-muted)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                        {fmtProduct(p.product_summary)}
                                                    </span>
                                                </td>

                                                {/* Precio */}
                                                <td className="px-2 py-2">
                                                    <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                                                        {p.order_total || '—'}
                                                    </span>
                                                </td>

                                                {/* Entrega (combinada) */}
                                                <td className="px-2 py-2">
                                                    <span className="text-[10px] font-bold" style={{
                                                        color: combinedPct === null || combinedPct === undefined ? 'var(--text-muted)'
                                                            : combinedPct >= 70 ? '#10B981' : combinedPct >= 40 ? '#F59E0B' : '#EF4444'
                                                    }}>
                                                        {entregaText}
                                                    </span>
                                                </td>

                                                {/* Kanal */}
                                                <td className="px-2 py-2">
                                                    <div className="flex items-center gap-1">
                                                        {(() => {
                                                            const chatwootUrl = p.chatwoot_conversation_id
                                                                ? `https://app.getkanal.com/inbox`
                                                                : p.phone
                                                                    ? `https://app.getkanal.com/inbox`
                                                                    : null
                                                            return chatwootUrl ? (
                                                                <a
                                                                    href={chatwootUrl}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="badge transition-all"
                                                                    style={{
                                                                        backgroundColor: cw.bg,
                                                                        color: cw.color,
                                                                        fontSize: '10px',
                                                                        textDecoration: 'none',
                                                                        cursor: 'pointer',
                                                                        display: 'inline-flex',
                                                                        alignItems: 'center',
                                                                        gap: '2px',
                                                                    }}
                                                                    onClick={e => e.stopPropagation()}
                                                                    onMouseEnter={e => { e.currentTarget.style.filter = 'brightness(1.3)'; e.currentTarget.style.textDecoration = 'underline'; }}
                                                                    onMouseLeave={e => { e.currentTarget.style.filter = 'none'; e.currentTarget.style.textDecoration = 'none'; }}
                                                                    title="Abrir en Kanal"
                                                                >
                                                                    {cw.emoji}{filter === 'incidencia' ? '' : ' ' + cw.label}
                                                                    <svg className="w-2.5 h-2.5 ml-0.5" style={{ opacity: 0.6 }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                                                                </a>
                                                            ) : (
                                                                <span className="badge" style={{ backgroundColor: cw.bg, color: cw.color, fontSize: '10px' }}>
                                                                    {cw.emoji}{filter === 'incidencia' ? '' : ' ' + cw.label}
                                                                </span>
                                                            )
                                                        })()}
                                                        {p.wa_reactivation_sent_at && (
                                                            <span
                                                                title={`📨 Reactivación enviada: ${new Date(p.wa_reactivation_sent_at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`}
                                                                style={{ cursor: 'default', fontSize: '13px', lineHeight: 1 }}
                                                            >📨</span>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Fecha pedido */}
                                                <td className="px-2 py-2">
                                                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{fmtDate(p.created_at)}</span>
                                                </td>


                                                {/* === CAMPOS INCIDENCIA (visually distinct) === */}
                                                {/* Motivo Incidencia */}
                                                <td className="px-3 py-2" style={{ maxWidth: '180px', borderLeft: '1px solid rgba(251,146,60,0.12)', backgroundColor: 'rgba(251,146,60,0.02)' }}>
                                                    {(() => {
                                                        const mot = notif?.motivo || notif?.incident_description || '—'
                                                        const isDir = mot.toLowerCase().includes('direcci') || mot.toLowerCase().includes('incompleta')
                                                        return isDir ? (
                                                            <span className="text-[11px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(168, 85, 247, 0.15)', color: '#C084FC', display: 'inline-block' }}>
                                                                📍 {mot}
                                                            </span>
                                                        ) : (
                                                            <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                                                                {mot}
                                                            </span>
                                                        )
                                                    })()}
                                                </td>

                                                {/* Resolución Incidencia — SOLO datos del flujo de incidencias */}
                                                <td className="px-3 py-2" style={{ backgroundColor: 'rgba(251,146,60,0.02)' }}>
                                                    {ir ? (
                                                        <div className="flex flex-col gap-1" style={{ alignItems: 'flex-start' }}>
                                                            {effectiveIncRes !== 'reprogramar' && (
                                                                <span className="text-[11px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: ir.bg, color: ir.color, display: 'inline-flex', alignItems: 'center', gap: '3px', width: 'fit-content' }}>
                                                                    {ir.emoji} {ir.label}
                                                                </span>
                                                            )}
                                                            {p.incident_dia_franja && p.incident_dia_franja !== 'No especificó' && (
                                                                <span className="text-[11px] font-bold px-2 py-0.5 rounded" style={{ backgroundColor: 'rgba(16, 185, 129, 0.12)', color: '#34D399', display: 'inline-flex', alignItems: 'center', gap: '3px', width: 'fit-content' }}>
                                                                    📅 {p.incident_dia_franja}
                                                                </span>
                                                            )}
                                                            {effectiveIncRes === 'reprogramar' && (!p.incident_dia_franja || p.incident_dia_franja === 'No especificó') && (
                                                                <span className="text-[11px] font-bold px-2 py-0.5 rounded" style={{ backgroundColor: 'rgba(16, 185, 129, 0.12)', color: '#34D399', display: 'inline-flex', alignItems: 'center', gap: '3px', width: 'fit-content' }}>
                                                                    📅 Reprogramar
                                                                </span>
                                                            )}

                                                        </div>
                                                    ) : (
                                                        <div className="flex flex-col gap-0.5" style={{ alignItems: 'flex-start' }}>
                                                            {notif ? (
                                                                <>
                                                                    <span className="text-[11px] font-medium px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(59,130,246,0.12)', color: '#60A5FA', display: 'inline-flex', width: 'fit-content' }}>
                                                                        ⏳ Esperando resp.
                                                                    </span>
                                                                    {(p.incident_followup_count || 0) > 0 && (
                                                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(167,139,250,0.15)', color: '#A78BFA', display: 'inline-flex', width: 'fit-content' }} title={`Se han enviado ${p.incident_followup_count} follow-up(s) automáticos`}>
                                                                            📨 {p.incident_followup_count}x follow-up
                                                                        </span>
                                                                    )}
                                                                </>
                                                            ) : (
                                                                <span className="text-[11px] font-medium px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(239,68,68,0.12)', color: '#EF4444', display: 'inline-flex', width: 'fit-content' }}>
                                                                    ❌ Sin contactar
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </td>

                                                {/* Fecha Incidencia + link al tracking de Correos Express */}
                                                <td className="px-3 py-2" style={{ backgroundColor: 'rgba(251,146,60,0.02)' }}>
                                                    <div className="flex flex-col gap-1" style={{ alignItems: 'flex-start' }}>
                                                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                            {notif ? fmtDate(notif.created_at) : '—'}
                                                        </span>
                                                        {(() => { const tn = p.beeping_tracking_number || p.raw_data?.tracking_number; return tn ? (
                                                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', width: 'fit-content' }}>
                                                                {/* Nº de tracking — clic = copiar al portapapeles */}
                                                                <button type="button"
                                                                    onClick={e => { e.stopPropagation(); navigator.clipboard?.writeText(tn); setWaToast({ type: 'success', message: `📋 Tracking copiado: ${tn}` }); setTimeout(() => setWaToast(null), 2000) }}
                                                                    className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded transition-all"
                                                                    style={{ backgroundColor: 'rgba(59,130,246,0.15)', color: '#60A5FA', border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                                                                    title={`${courierLabel(tn)}: ${tn} — clic para copiar`}
                                                                >
                                                                    📋 {tn}
                                                                </button>
                                                                {/* Botón aparte — abrir seguimiento del courier */}
                                                                <a href={trackingUrl(tn)} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}
                                                                    className="text-[9px] font-bold px-1 py-0.5 rounded transition-all"
                                                                    style={{ backgroundColor: 'rgba(59,130,246,0.15)', color: '#60A5FA', textDecoration: 'none' }}
                                                                    title={`Abrir seguimiento en ${courierLabel(tn)}`}
                                                                >
                                                                    🔗
                                                                </a>
                                                            </span>
                                                        ) : (
                                                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(107,114,128,0.15)', color: '#9CA3AF', display: 'inline-flex', alignItems: 'center', gap: '3px', width: 'fit-content' }} title="Sin tracking number en BD — revisar Flujo 4">
                                                                ⚠️ Sin tracking
                                                            </span>
                                                        ) })()}
                                                        {(() => {
                                                            const st = shipmentChip(p) || incidentCategoryChip(notif?.incident_category)
                                                            return st ? (
                                                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: st.bg, color: st.color, display: 'inline-flex', alignItems: 'center', gap: '3px', width: 'fit-content' }} title="Estado del envío / motivo de la incidencia">
                                                                    {st.emoji} {st.label}
                                                                </span>
                                                            ) : null
                                                        })()}
                                                    </div>
                                                </td>
                                            </tr>

                                            {/* Fila expandida con detalles — REDISEÑADO */}
                                            {isExpanded && (
                                                <tr key={`${p.id}-detail`} style={{ borderBottom: '1px solid var(--border-light)' }}>
                                                    <td colSpan={13} style={{ backgroundColor: 'var(--bg-hover)' }}>
                                                        <div style={{ padding: '12px 16px' }}>
                                                            {/* Row 1: Info compacta en flex horizontal */}
                                                            <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start', flexWrap: 'wrap' }}>

                                                                {/* Envíos — mini cards */}
                                                                <div style={{ display: 'flex', gap: '8px', alignItems: 'stretch' }}>
                                                                    {/* Beeping card */}
                                                                    <div style={{
                                                                        backgroundColor: 'rgba(251,146,60,0.06)',
                                                                        border: '1px solid rgba(251,146,60,0.12)',
                                                                        borderRadius: '8px', padding: '8px 12px',
                                                                        minWidth: '120px',
                                                                    }}>
                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '4px' }}>
                                                                            <span style={{ fontSize: '10px', fontWeight: 700, color: '#FB923C' }}>📦 Beeping</span>
                                                                        </div>
                                                                        {bPct != null ? (
                                                                            <div>
                                                                                <span style={{ fontSize: '16px', fontWeight: 800, color: s.color, lineHeight: 1 }}>{bPct}%</span>
                                                                                <span style={{ fontSize: '10px', color: 'var(--text-muted)', marginLeft: '4px' }}>✓{p.beeping_delivered ?? 0}/{p.beeping_sent ?? 0}</span>
                                                                                {p.beeping_returned > 0 && <span style={{ fontSize: '9px', color: '#EF4444', marginLeft: '3px' }}>↩{p.beeping_returned}</span>}
                                                                            </div>
                                                                        ) : (
                                                                            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>sin envíos</span>
                                                                        )}
                                                                    </div>

                                                                </div>

                                                                {/* Kanal status — compact */}
                                                                {(() => {
                                                                    const chatwootUrl = p.chatwoot_conversation_id
                                                                        ? `https://app.getkanal.com/inbox`
                                                                        : p.phone
                                                                            ? `https://app.getkanal.com/inbox`
                                                                            : null
                                                                    return (
                                                                        <div style={{
                                                                            backgroundColor: `${cw.color}08`,
                                                                            border: `1px solid ${cw.color}20`,
                                                                            borderRadius: '8px', padding: '8px 12px',
                                                                            minWidth: '130px',
                                                                        }}>
                                                                            <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.03em', display: 'block', marginBottom: '4px' }}>Estado Kanal</span>
                                                                            <a href={chatwootUrl || '#'} target="_blank" rel="noopener noreferrer"
                                                                                style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '6px', cursor: chatwootUrl ? 'pointer' : 'default' }}
                                                                                onClick={e => { e.stopPropagation(); if (!chatwootUrl) e.preventDefault(); }}>
                                                                                <span style={{ fontSize: '14px' }}>{cw.emoji}</span>
                                                                                <span style={{ fontSize: '12px', fontWeight: 700, color: cw.color }}>{cw.label}</span>
                                                                                {chatwootUrl && <svg style={{ width: 10, height: 10, color: '#1F93FF', opacity: 0.7 }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>}
                                                                            </a>
                                                                            {p.chatwoot_updated_at && <span style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '2px', display: 'block' }}>{fmtDate(p.chatwoot_updated_at)}</span>}
                                                                        </div>
                                                                    )
                                                                })()}

                                                                {/* Links rápidos — botones icono compactos */}
                                                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', alignSelf: 'center' }}>
                                                                    {p.shopify_order_name && (
                                                                        <a href={`https://admin.shopify.com/store/bcdhd6-wf/orders?query=${encodeURIComponent(p.shopify_order_name)}`}
                                                                            target="_blank" rel="noopener noreferrer"
                                                                            onClick={e => e.stopPropagation()}
                                                                            style={{
                                                                                display: 'flex', alignItems: 'center', gap: '4px',
                                                                                padding: '5px 10px', borderRadius: '6px',
                                                                                backgroundColor: 'rgba(96, 165, 250, 0.08)', border: '1px solid rgba(96, 165, 250, 0.15)',
                                                                                color: '#60A5FA', fontSize: '10px', fontWeight: 600,
                                                                                textDecoration: 'none', whiteSpace: 'nowrap',
                                                                            }}
                                                                            title="Ver en Shopify"
                                                                        >🛍️ Shopify</a>
                                                                    )}
                                                                    <a href={beepingUrl}
                                                                        target="_blank" rel="noopener noreferrer"
                                                                        onClick={e => e.stopPropagation()}
                                                                        style={{
                                                                            display: 'flex', alignItems: 'center', gap: '4px',
                                                                            padding: '5px 10px', borderRadius: '6px',
                                                                            backgroundColor: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.15)',
                                                                            color: '#F59E0B', fontSize: '10px', fontWeight: 600,
                                                                            textDecoration: 'none', whiteSpace: 'nowrap',
                                                                        }}
                                                                        title="Ver en Beeping"
                                                                    >📦 Beeping</a>
                                                                    <a href={p.raw_data?.trakium_order_id ? `https://app.trakiumcrm.com/orders/${p.raw_data.trakium_order_id}?source=orders/all` : `https://app.trakiumcrm.com/orders/all?search=${encodeURIComponent(p.shopify_order_name || '')}`}
                                                                        target="_blank" rel="noopener noreferrer"
                                                                        onClick={e => e.stopPropagation()}
                                                                        style={{
                                                                            display: 'flex', alignItems: 'center', gap: '4px',
                                                                            padding: '5px 10px', borderRadius: '6px',
                                                                            backgroundColor: 'rgba(20, 184, 166, 0.08)', border: '1px solid rgba(20, 184, 166, 0.18)',
                                                                            color: '#14B8A6', fontSize: '10px', fontWeight: 600,
                                                                            textDecoration: 'none', whiteSpace: 'nowrap',
                                                                        }}
                                                                        title="Ver en Trakium (LOPI)"
                                                                    >📦 Trakium</a>

                                                                </div>
                                                            </div>

                                                            {/* Row 2: Gestión + Notas lado a lado */}
                                                            <div style={{ display: 'flex', gap: '16px', marginTop: '10px', paddingTop: '10px', borderTop: '1px solid var(--border-light)', alignItems: 'flex-start' }}>
                                                                {/* Acciones */}
                                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '180px' }}>
                                                                    <span style={{ fontSize: '9px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Gestión:</span>
                                                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                                                        {p.pinned_review && !p.pinned_resolved_at ? (
                                                                            <button onClick={e => { e.stopPropagation(); setResolveModalId(p.id) }}
                                                                                className="transition-all"
                                                                                style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, padding: '5px 12px', borderRadius: '6px', backgroundColor: 'rgba(16,185,129,0.12)', color: '#10B981', border: 'none', cursor: 'pointer' }}>
                                                                                ✅ Resolver{p.pinned_review_note ? ` · ${p.pinned_review_note}` : ''}
                                                                            </button>
                                                                        ) : !p.pinned_review && (
                                                                            <button onClick={e => { e.stopPropagation(); setPinnedModalId(p.id) }}
                                                                                className="transition-all"
                                                                                style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, padding: '5px 12px', borderRadius: '6px', backgroundColor: 'rgba(6,182,212,0.10)', color: '#06B6D4', border: 'none', cursor: 'pointer' }}>
                                                                                📌 Fijar revisión
                                                                            </button>
                                                                        )}
                                                                        {p.phone && (
                                                                            <button onClick={e => { e.stopPropagation(); setWaModalProfile(p); setWaPhone(p.phone); setWaNote(''); }}
                                                                                className="transition-all"
                                                                                style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, padding: '5px 12px', borderRadius: '6px', background: 'rgba(37, 211, 102, 0.10)', border: '1px solid rgba(37, 211, 102, 0.20)', color: '#25D366', cursor: 'pointer' }}
                                                                                onMouseEnter={e => { e.currentTarget.style.background = 'rgba(37, 211, 102, 0.20)'; }}
                                                                                onMouseLeave={e => { e.currentTarget.style.background = 'rgba(37, 211, 102, 0.10)'; }}
                                                                                title="Enviar plantilla WhatsApp de reactivación vía API">
                                                                                📨 Enviar WhatsApp API
                                                                            </button>
                                                                        )}
                                                                        {p.phone && (
                                                                            <a href={`https://wa.me/${p.phone.replace(/[^0-9]/g, '')}`}
                                                                                target="_blank" rel="noopener noreferrer"
                                                                                onClick={e => e.stopPropagation()}
                                                                                className="transition-all"
                                                                                style={{
                                                                                    display: 'flex', alignItems: 'center', gap: '4px',
                                                                                    fontSize: '11px', fontWeight: 700, padding: '5px 12px', borderRadius: '6px',
                                                                                    background: 'transparent', border: '1px solid rgba(37, 211, 102, 0.35)',
                                                                                    color: '#25D366', cursor: 'pointer', textDecoration: 'none',
                                                                                }}
                                                                                onMouseEnter={e => { e.currentTarget.style.background = 'rgba(37, 211, 102, 0.08)'; }}
                                                                                onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
                                                                                title="Abrir chat directo en WhatsApp Business">
                                                                                💬 WA Directo
                                                                            </a>
                                                                        )}
                                                                        <button onClick={e => {
                                                                            e.stopPropagation();
                                                                            const tracking = p.beeping_tracking_number || p.raw_data?.tracking_number || '';
                                                                            setMrwTracking(tracking);
                                                                            setMrwPedido(p.shopify_order_name || '');
                                                                            setMrwDestinatario(p.client_name || '');
                                                                            setMrwMensaje(draftMrwMensaje(p));
                                                                            setMrwTo(MRW_EMAIL);
                                                                            setMrwSubject(`Incidencia envío ${tracking}${p.shopify_order_name ? ' — ' + p.shopify_order_name : ''}`);
                                                                            setMrwInfoOpen(false);
                                                                            setMrwFiles([]);
                                                                            setMrwReDate(''); setMrwReFrom(''); setMrwReTo('');
                                                                            setMrwModalProfile(p);
                                                                        }}
                                                                            className="transition-all"
                                                                            style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, padding: '5px 12px', borderRadius: '6px', background: 'rgba(168,85,247,0.10)', border: '1px solid rgba(168,85,247,0.20)', color: '#C084FC', cursor: 'pointer' }}
                                                                            onMouseEnter={e => { e.currentTarget.style.background = 'rgba(168,85,247,0.20)'; }}
                                                                            onMouseLeave={e => { e.currentTarget.style.background = 'rgba(168,85,247,0.10)'; }}
                                                                            title="Componer y enviar un email a MRW sobre este pedido">
                                                                            📧 Email a MRW
                                                                        </button>
                                                                        {/* Archivar (solo admin): aparcar sin resolver — recogida en oficina, vacaciones… */}
                                                                        {!isAtc && (p.incident_archived_at ? (
                                                                            <button onClick={e => { e.stopPropagation(); unarchiveIncident(p) }}
                                                                                className="transition-all"
                                                                                style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, padding: '5px 12px', borderRadius: '6px', background: 'rgba(100,116,139,0.12)', border: '1px solid rgba(100,116,139,0.25)', color: '#94A3B8', cursor: 'pointer' }}
                                                                                title="Devolver esta incidencia a sus listas normales">
                                                                                ↩️ Desarchivar
                                                                            </button>
                                                                        ) : (
                                                                            <button onClick={e => { e.stopPropagation(); archiveIncident(p) }}
                                                                                className="transition-all"
                                                                                style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, padding: '5px 12px', borderRadius: '6px', background: 'rgba(100,116,139,0.12)', border: '1px solid rgba(100,116,139,0.25)', color: '#94A3B8', cursor: 'pointer' }}
                                                                                title="Aparcarla en 🗃️ Archivadas sin resolverla (recogida en oficina, vacaciones…). No afecta al flujo de ATC.">
                                                                                🗃️ Archivar
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                    {p.incident_archived_at && (
                                                                        <span style={{ fontSize: '10px', color: '#94A3B8' }}>
                                                                            🗃️ Archivada el {new Date(p.incident_archived_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}{p.incident_archive_note ? ` — ${p.incident_archive_note}` : ''}
                                                                        </span>
                                                                    )}
                                                                </div>

                                                                {/* Seguimiento — log de notas con fecha (notes_log) */}
                                                                <div style={{ flex: 1, minWidth: '200px' }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                                                                        <span style={{ fontSize: '9px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>📝 Seguimiento:</span>
                                                                        {editingNoteId !== p.id && (
                                                                            <button
                                                                                onClick={e => { e.stopPropagation(); setEditingNoteId(p.id); setEditingNoteText(''); }}
                                                                                style={{ fontSize: '9px', color: '#60A5FA', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>
                                                                                ➕ Añadir nota
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                    {editingNoteId === p.id && (
                                                                        <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-start', marginBottom: '6px' }} onClick={e => e.stopPropagation()}>
                                                                            <textarea
                                                                                value={editingNoteText}
                                                                                onChange={e => setEditingNoteText(e.target.value)}
                                                                                placeholder="Nueva nota de seguimiento..."
                                                                                rows={2}
                                                                                style={{
                                                                                    flex: 1, fontSize: '12px', padding: '8px 10px', borderRadius: '6px',
                                                                                    backgroundColor: 'rgba(255,255,255,0.04)', border: '1px solid var(--border-light)',
                                                                                    color: 'var(--text-primary)', resize: 'vertical', minHeight: '44px',
                                                                                    fontFamily: 'inherit',
                                                                                }}
                                                                                autoFocus
                                                                            />
                                                                            <button
                                                                                onClick={() => addIncidentNote(p.id, editingNoteText, p.notes_log)}
                                                                                disabled={savingNote}
                                                                                style={{
                                                                                    fontSize: '11px', fontWeight: 700, padding: '8px 14px', borderRadius: '6px',
                                                                                    backgroundColor: 'rgba(16,185,129,0.15)', color: '#10B981',
                                                                                    border: 'none', cursor: savingNote ? 'wait' : 'pointer', whiteSpace: 'nowrap',
                                                                                }}>
                                                                                {savingNote ? '...' : '💾 Guardar'}
                                                                            </button>
                                                                            <button
                                                                                onClick={() => { setEditingNoteId(null); setEditingNoteText(''); }}
                                                                                style={{
                                                                                    fontSize: '11px', fontWeight: 700, padding: '8px 10px', borderRadius: '6px',
                                                                                    backgroundColor: 'rgba(239,68,68,0.1)', color: '#EF4444',
                                                                                    border: 'none', cursor: 'pointer',
                                                                                }}>
                                                                                ✕
                                                                            </button>
                                                                        </div>
                                                                    )}
                                                                    {(() => {
                                                                        const log = Array.isArray(p.notes_log) ? p.notes_log : []
                                                                        const items = [...log].reverse()
                                                                        if (items.length === 0 && !p.incident_note) {
                                                                            return <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0, fontStyle: 'italic' }}>Sin notas</p>
                                                                        }
                                                                        const fmt = d => { try { return new Date(d).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) } catch { return '' } }
                                                                        return (
                                                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                                                {items.map((n, i) => {
                                                                                    const isMrw = n.type === 'mrw_email'
                                                                                    const ico = isMrw ? '📧' : '📌'
                                                                                    const col = isMrw ? '#C084FC' : '#FBBF24'
                                                                                    const bdr = isMrw ? 'rgba(168,85,247,0.18)' : 'rgba(251,191,36,0.1)'
                                                                                    const bg = isMrw ? 'rgba(168,85,247,0.05)' : 'rgba(251,191,36,0.04)'
                                                                                    const txt = n.t || ''
                                                                                    const key = `${p.id}-${i}`
                                                                                    // Nota larga (mensaje completo a MRW) → plegada por defecto, con "ver más/menos"
                                                                                    const isLong = txt.length > 120 || (txt.match(/\n/g) || []).length >= 2
                                                                                    const open = !!expandedNotes[key]
                                                                                    return (
                                                                                        <div key={i} style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.4, padding: '5px 9px', backgroundColor: bg, borderRadius: '6px', border: `1px solid ${bdr}` }}>
                                                                                            <span style={{ fontSize: '9px', fontWeight: 700, color: col, marginRight: '6px', whiteSpace: 'nowrap' }}>{ico} {fmt(n.d)}</span>
                                                                                            <span style={{ whiteSpace: 'pre-wrap', ...(isLong && !open ? { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : {}) }}>{txt}</span>
                                                                                            {isLong && (
                                                                                                <button type="button" onClick={e => { e.stopPropagation(); setExpandedNotes(prev => ({ ...prev, [key]: !prev[key] })) }}
                                                                                                    style={{ display: 'block', marginTop: '3px', background: 'none', border: 'none', color: col, cursor: 'pointer', fontSize: '10px', fontWeight: 700, padding: 0 }}>
                                                                                                    {open ? '▴ ver menos' : '▾ ver más'}
                                                                                                </button>
                                                                                            )}
                                                                                        </div>
                                                                                    )
                                                                                })}
                                                                                {p.incident_note && (
                                                                                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.4, padding: '5px 9px', backgroundColor: 'rgba(255,255,255,0.02)', borderRadius: '6px', border: '1px solid var(--border-light)' }}>
                                                                                        <span style={{ fontSize: '9px', fontWeight: 700, color: 'var(--text-muted)', marginRight: '6px' }}>📝 nota anterior</span>
                                                                                        <span style={{ whiteSpace: 'pre-wrap' }}>{p.incident_note}</span>
                                                                                    </div>
                                                                                )}
                                                                            </div>
                                                                        )
                                                                    })()}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                            </>
                                        )
                                    })})()}
                                </tbody>
                            </table>
                        ) : (
                        /* ===== TABLA NORMAL DE PEDIDOS ===== */
                        <table className="w-full" style={{ borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed', minWidth: '1100px' }}>
                            <thead className="sticky top-0" style={{ zIndex: 10 }}>
                                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                                    <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                        style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)', width: '28px' }}>
                                    </th>
                                    <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                        style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)', width: '110px' }}>Pedido</th>
                                    <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                        style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>Cliente</th>
                                    <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                        style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>Dirección</th>
                                    <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                        style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>Producto</th>
                                    <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                        style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>Precio</th>
                                    <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                        style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>Entrega</th>
                                    <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                        style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>Kanal</th>
                                    <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                        style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>Fecha</th>
                                    <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                        style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>Resolución</th>
                                    <th className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                        style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>Incidencias</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(() => {
                                    let lastDateGroup = null
                                    return filtered.map(p => {
                                    // Day separator
                                    const rowDate = p.created_at ? p.created_at.slice(0, 10) : null
                                    let daySeparator = null
                                    if ((filter === 'pendiente' || filter === 'conf_pend') && rowDate && rowDate !== lastDateGroup) {
                                        lastDateGroup = rowDate
                                        const d = new Date(rowDate + 'T00:00:00')
                                        const isToday = rowDate === todayStr
                                        const yest = new Date(); yest.setDate(yest.getDate() - 1)
                                        const yestStr = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`
                                        const isYesterday = rowDate === yestStr
                                        let label = isToday ? '📅 Hoy' : isYesterday ? '📅 Ayer' : `📅 ${d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}`
                                        if (filter === 'conf_pend' && !isToday && !isYesterday) {
                                            const days = Math.round((new Date(todayStr + 'T00:00:00') - d) / 86400000)
                                            label += ` · hace ${days}d`
                                        }
                                        daySeparator = (
                                            <tr key={`sep-${rowDate}`}>
                                                <td colSpan={11} style={{ padding: '10px 12px 6px', borderBottom: '1px solid var(--border-color)' }}>
                                                    <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{label}</span>
                                                </td>
                                            </tr>
                                        )
                                    }
                                    const bPct = p.beeping_delivery_pct
                                    const cPct = p.codify_delivery_pct
                                    const bSent = p.beeping_sent || 0
                                    const cSent = p.codify_sent || 0
                                    let combinedPct = null
                                    if (bPct !== null && bPct !== undefined && cPct !== null && cPct !== undefined && (bSent + cSent) > 0) {
                                        // Media ponderada: Beeping 14/16 pesa más que Codify 1/2
                                        combinedPct = (bPct * bSent + cPct * cSent) / (bSent + cSent)
                                    } else {
                                        combinedPct = bPct ?? cPct ?? null
                                    }
                                    let localSemaforo = p.semaforo || 'nuevo'
                                    // Falta número en dirección → amarillo
                                    if (p.falta_numero) localSemaforo = 'amarillo'
                                    else if (combinedPct !== null && combinedPct !== undefined) {
                                        if (combinedPct >= 70) localSemaforo = 'verde'
                                        else if (combinedPct >= 40) localSemaforo = 'amarillo'
                                        else localSemaforo = 'rojo'
                                    }
                                    const s = SEMAFORO_CONFIG[localSemaforo] || SEMAFORO_CONFIG.nuevo
                                    const isExpanded = expandedId === p.id
                                    const totalSentRow = (p.beeping_sent || 0) + (p.codify_sent || 0)
                                    const totalDeliveredRow = (p.beeping_delivered || 0) + (p.codify_delivered || 0)
                                    const entregaPct = combinedPct
                                    const entregaText = entregaPct !== null && entregaPct !== undefined
                                        ? `${Math.round(entregaPct)}% (${totalDeliveredRow}/${totalSentRow})`
                                        : '—'
                                    const beepingUrl = p.raw_data?.beeping_order_id
                                        ? `https://newapp.gobeeping.com/orders/view/${p.raw_data.beeping_order_id}`
                                        : 'https://newapp.gobeeping.com'
                                    const trakiumUrl = p.raw_data?.trakium_order_id
                                        ? `https://app.trakiumcrm.com/orders/${p.raw_data.trakium_order_id}?source=orders/all`
                                        : `https://app.trakiumcrm.com/orders/all?search=${encodeURIComponent(p.shopify_order_name || '')}`

                                    return (
                                        <>
                                            {daySeparator}
                                            <tr key={p.id}
                                                className="group"
                                                style={{
                                                    borderBottom: isExpanded ? 'none' : '1px solid var(--border-light)',
                                                    cursor: 'pointer',
                                                    backgroundColor: isExpanded ? 'var(--bg-hover)'
                                                        : p.pinned_review && !p.pinned_resolved_at ? 'rgba(6,182,212,0.04)'
                                                        : isSchedulePending(p, todayStr) && p.scheduled_ship_at <= todayStr ? 'rgba(167,139,250,0.04)'
                                                        : 'transparent',
                                                    outline: p.pinned_review && !p.pinned_resolved_at ? '1.5px solid rgba(6,182,212,0.5)'
                                                        : isSchedulePending(p, todayStr) ? '1.5px solid rgba(167,139,250,0.35)'
                                                        : '1px solid rgba(255,255,255,0.035)',
                                                    outlineOffset: '-1px',
                                                    borderRadius: '4px',
                                                }}
                                                onMouseEnter={e => { if (!isExpanded) e.currentTarget.style.backgroundColor = p.pinned_review && !p.pinned_resolved_at ? 'rgba(6,182,212,0.08)' : isSchedulePending(p, todayStr) && p.scheduled_ship_at <= todayStr ? 'rgba(167,139,250,0.08)' : 'var(--bg-table-row-hover)' }}
                                                onMouseLeave={e => { if (!isExpanded) e.currentTarget.style.backgroundColor = p.pinned_review && !p.pinned_resolved_at ? 'rgba(6,182,212,0.04)' : isSchedulePending(p, todayStr) && p.scheduled_ship_at <= todayStr ? 'rgba(167,139,250,0.04)' : 'transparent' }}
                                                onClick={() => toggleExpand(p.id)}
                                            >
                                                {/* Semáforo dot */}
                                                <td className="px-3 py-2.5 text-center">
                                                    <div className="w-3 h-3 rounded-full mx-auto" style={{
                                                        backgroundColor: s.color,
                                                        boxShadow: `0 0 8px ${s.color}55`,
                                                    }} />
                                                </td>

                                                {/* Pedido */}
                                                <td className="px-3 py-2">
                                                    <div>
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                                                                {p.shopify_order_name || '—'}
                                                            </span>

                                                            {recoveryStats.recoveredByOrder[p.shopify_order_name] && (() => {
                                                                const cart = recoveryStats.recoveredByOrder[p.shopify_order_name]
                                                                const sentAt = cart.recovery_sent_at ? new Date(cart.recovery_sent_at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'
                                                                return (
                                                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                                                                        style={{
                                                                            backgroundColor: 'rgba(139,92,246,0.18)',
                                                                            color: '#8B5CF6',
                                                                            border: '1px solid rgba(139,92,246,0.3)',
                                                                            whiteSpace: 'nowrap',
                                                                        }}
                                                                        title={`Recuperado de carrito abandonado · WA enviado ${sentAt}${cart.tipo_abandono ? ` · ${cart.tipo_abandono}` : ''}`}>
                                                                        ♻️ Recuperado
                                                                    </span>
                                                                )
                                                            })()}
                                                            {(p.is_duplicate || duplicatePhones[p.id]) && (
                                                                <span
                                                                    className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                                                                    style={{
                                                                        backgroundColor: (p.is_duplicate || (duplicatePhones[p.id]?.sameProduct && !duplicatePhones[p.id]?.isOriginal)) ? 'rgba(239, 68, 68, 0.15)' : 'rgba(139, 92, 246, 0.15)',
                                                                        color: (p.is_duplicate || (duplicatePhones[p.id]?.sameProduct && !duplicatePhones[p.id]?.isOriginal)) ? '#EF4444' : '#8B5CF6',
                                                                        border: `1px solid ${(p.is_duplicate || (duplicatePhones[p.id]?.sameProduct && !duplicatePhones[p.id]?.isOriginal)) ? 'rgba(239, 68, 68, 0.3)' : 'rgba(139, 92, 246, 0.3)'}`,
                                                                        whiteSpace: 'nowrap',
                                                                    }}
                                                                    title={p.duplicate_of ? `Duplicado de ${p.duplicate_of}` : duplicatePhones[p.id]?.others ? `Pedidos relacionados: ${duplicatePhones[p.id].others}` : 'Pedido duplicado'}
                                                                >
                                                                    {duplicatePhones[p.id]?.isOriginal ? '📋 OG' : (p.is_duplicate || duplicatePhones[p.id]?.sameProduct) ? '🚫 Dupl.' : '👥 Dupl.'}
                                                                </span>
                                                            )}
                                                            {/* Días atascado: en aceptados-sin-salir desde la aceptación en Lobby,
                                                                en enviados-atascados desde que salió el envío */}
                                                            {(filter === 'acept_pend' || filter === 'env_atascado') && p.resolution_changed_at && (() => {
                                                                const dias = Math.floor((Date.now() - new Date(p.resolution_changed_at).getTime()) / 86400000)
                                                                const rojo = dias >= (filter === 'acept_pend' ? 4 : 14)
                                                                const desde = new Date(p.resolution_changed_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
                                                                return (
                                                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                                                                        style={{
                                                                            backgroundColor: rojo ? 'rgba(239,68,68,0.15)' : 'rgba(249,115,22,0.15)',
                                                                            color: rojo ? '#EF4444' : '#F97316',
                                                                            border: `1px solid ${rojo ? 'rgba(239,68,68,0.3)' : 'rgba(249,115,22,0.3)'}`,
                                                                            whiteSpace: 'nowrap',
                                                                        }}
                                                                        title={filter === 'acept_pend'
                                                                            ? `Aceptado en Lobby el ${desde} y LOPI aún no ha sacado el envío`
                                                                            : `El envío salió el ${desde} y sigue sin entregarse ni resolverse`}>
                                                                        ⏱ {dias} días {filter === 'acept_pend' ? 'sin salir' : 'en tránsito'}
                                                                    </span>
                                                                )
                                                            })()}
                                                            {p.chatwoot_status === 'cancelar' && !p.is_duplicate && !duplicatePhones[p.id] && (
                                                                <span
                                                                    className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                                                                    style={{ backgroundColor: 'rgba(239, 68, 68, 0.18)', color: '#EF4444', border: '1px solid rgba(239, 68, 68, 0.35)', whiteSpace: 'nowrap' }}
                                                                    title="El cliente pidió cancelar — rechazar manualmente en Trakium (no se puede por API)"
                                                                >
                                                                    🚫 Cancelar
                                                                </span>
                                                            )}
                                                        </div>
                                                        {/* Referencia al pedido original */}
                                                        {(p.duplicate_of || (duplicatePhones[p.id]?.others)) && (
                                                            <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                                                de {p.duplicate_of || duplicatePhones[p.id]?.others}
                                                            </p>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Cliente */}
                                                <td className="px-3 py-2">
                                                    <div>
                                                        <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                                                            {(p.client_name || '—').split(' ')[0]}
                                                        </span>
                                                        {(p.country === 'PT' || String(p.phone || '').startsWith('+351')) && <span title="Cliente de Portugal" style={{ marginLeft: '4px', fontSize: '11px' }}>🇵🇹</span>}
                                                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                            {p.phone || ''}
                                                        </p>
                                                    </div>
                                                </td>

                                                {/* Dirección */}
                                                <td className="px-3 py-2">
                                                    {p.shipping_address_raw || p.shipping_address_clean ? (
                                                        <div>
                                                            <a
                                                                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.shipping_address_clean || p.shipping_address_raw)}`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="text-[10px] hover:underline"
                                                                style={{ color: '#60A5FA', maxWidth: '200px', display: 'inline-block', lineHeight: '1.4' }}
                                                                onClick={e => e.stopPropagation()}
                                                            >
                                                                {p.shipping_address_raw || p.shipping_address_clean}
                                                            </a>
                                                            {p.falta_numero && (
                                                                <span
                                                                    className="text-[8px] font-bold px-1 py-0.5 rounded mt-0.5 inline-block"
                                                                    style={{ backgroundColor: 'rgba(245, 158, 11, 0.15)', color: '#F59E0B', border: '1px solid rgba(245, 158, 11, 0.3)' }}
                                                                >⚠️ Sin número</span>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>—</span>
                                                    )}
                                                </td>

                                                {/* Producto */}
                                                <td className="px-3 py-2" style={{ maxWidth: '150px' }}>
                                                    <span className="text-[10px]" style={{ color: 'var(--text-muted)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                        {fmtProduct(p.product_summary)}
                                                    </span>
                                                </td>

                                                {/* Precio */}
                                                <td className="px-3 py-2">
                                                    <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                                                        {p.order_total || '—'}
                                                    </span>
                                                </td>

                                                {/* Entrega (combinada) */}
                                                <td className="px-3 py-2">
                                                    <span className="text-[10px] font-bold" style={{
                                                        color: entregaPct === null || entregaPct === undefined ? 'var(--text-muted)'
                                                            : entregaPct >= 70 ? '#10B981' : entregaPct >= 40 ? '#F59E0B' : '#EF4444'
                                                    }}>
                                                        {entregaText}
                                                    </span>
                                                </td>

                                                {/* Kanal status — clickable link */}
                                                <td className="px-3 py-2">
                                                    {(() => {
                                                        const cw = ((esRespondidaCliente(p) && (!p.chatwoot_status || p.chatwoot_status === 'sin_contacto' || p.chatwoot_status === 'esperando')) ? { color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)', label: 'Respondió', emoji: '📩' } : (CHATWOOT_CONFIG[p.chatwoot_status] || CHATWOOT_CONFIG.sin_contacto))
                                                        const chatwootUrl = p.chatwoot_conversation_id
                                                            ? `https://app.getkanal.com/inbox`
                                                            : p.phone
                                                                ? `https://app.getkanal.com/inbox`
                                                                : null
                                                        return chatwootUrl ? (
                                                            <a
                                                                href={chatwootUrl}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="badge transition-all"
                                                                style={{
                                                                    backgroundColor: cw.bg,
                                                                    color: cw.color,
                                                                    fontSize: '10px',
                                                                    textDecoration: 'none',
                                                                    cursor: 'pointer',
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: '2px',
                                                                }}
                                                                onClick={e => e.stopPropagation()}
                                                                onMouseEnter={e => { e.currentTarget.style.filter = 'brightness(1.3)'; e.currentTarget.style.textDecoration = 'underline'; }}
                                                                onMouseLeave={e => { e.currentTarget.style.filter = 'none'; e.currentTarget.style.textDecoration = 'none'; }}
                                                                title="Abrir en Kanal"
                                                            >
                                                                {cw.emoji}{filter === 'incidencia' ? '' : ' ' + cw.label}
                                                                <svg className="w-2.5 h-2.5 ml-0.5" style={{ opacity: 0.6 }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                                                            </a>
                                                        ) : (
                                                            <span className="badge" style={{
                                                                backgroundColor: cw.bg,
                                                                color: cw.color,
                                                                fontSize: '10px',
                                                            }}>
                                                                {cw.emoji}{filter === 'incidencia' ? '' : ' ' + cw.label}
                                                            </span>
                                                        )
                                                    })()}
                                                    {p.wa_reactivation_sent_at && (
                                                        <span
                                                            title={`📨 Reactivación enviada: ${new Date(p.wa_reactivation_sent_at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`}
                                                            style={{ cursor: 'default', fontSize: '13px', marginLeft: '4px' }}
                                                        >📨</span>
                                                    )}
                                                </td>

                                                {/* Fecha */}
                                                <td className="px-3 py-2">
                                                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                                        {fmtDate(p.created_at)}
                                                    </span>
                                                </td>

                                                {/* Resolución — simplificado para pendientes */}
                                                <td className="px-3 py-2">
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                                        {p.pinned_review && !p.pinned_resolved_at && (
                                                            <>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                    <button onClick={e => { e.stopPropagation(); setResolveModalId(p.id) }}
                                                                        className="text-[9px] font-bold px-2 py-1 rounded transition-all"
                                                                        style={{ backgroundColor: 'rgba(16,185,129,0.15)', color: '#10B981', border: 'none', cursor: 'pointer' }}
                                                                        title="Resolver pedido fijado">
                                                                        ✅ Resolver
                                                                    </button>
                                                                    <a href={trakiumUrl} target="_blank" rel="noopener noreferrer"
                                                                        onClick={e => e.stopPropagation()}
                                                                        className="text-[8px] font-medium px-1.5 py-0.5 rounded transition-all"
                                                                        style={{ backgroundColor: 'rgba(20,184,166,0.10)', color: '#14B8A6', textDecoration: 'none' }}
                                                                        onMouseEnter={e => e.currentTarget.style.textDecoration = 'underline'}
                                                                        onMouseLeave={e => e.currentTarget.style.textDecoration = 'none'}
                                                                        title="Abrir en Trakium (LOPI)">📦 Trakium</a>
                                                                </div>
                                                                {p.pinned_review_note && (
                                                                    <span style={{ fontSize: '9px', color: '#06B6D4', opacity: 0.85, lineHeight: 1.3 }}>
                                                                        📝 {p.pinned_review_note}
                                                                    </span>
                                                                )}
                                                            </>
                                                        )}
                                                        {isSchedulePending(p, todayStr) && (() => {
                                                            const isToday = p.scheduled_ship_at === todayStr
                                                            const isPast = p.scheduled_ship_at < todayStr
                                                            const isFuture = p.scheduled_ship_at > todayStr
                                                            const color = isPast ? '#EF4444' : isToday ? '#F59E0B' : '#A78BFA'
                                                            const bg = isPast ? 'rgba(239,68,68,0.15)' : isToday ? 'rgba(245,158,11,0.15)' : 'rgba(167,139,250,0.15)'
                                                            const dateLabel = p.scheduled_ship_at.slice(8, 10) + '/' + p.scheduled_ship_at.slice(5, 7)
                                                            const label = isPast ? `⚠️ Programado ${dateLabel}` : isToday ? `🔔 HOY (${dateLabel})` : `📅 ${dateLabel}`
                                                            const titleTxt = (isFuture ? 'Envío programado para ' : isToday ? 'Programado para hoy: ' : 'Vencido sin enviar: ') + p.scheduled_ship_at + (p.scheduled_ship_note ? ` — ${p.scheduled_ship_note}` : '')
                                                            return (
                                                                <span className="text-[8px] font-bold px-1 py-0.5 rounded" style={{ backgroundColor: bg, color, alignSelf: 'flex-start' }} title={titleTxt}>
                                                                    {label}
                                                                </span>
                                                            )
                                                        })()}
                                                        {!p.pinned_review && !p.scheduled_ship_at && (() => {
                                                            const r = RESOLUCION[getResolucionWithDupes(p)] || RESOLUCION.pendiente
                                                            return (
                                                                <a href={trakiumUrl} target="_blank" rel="noopener noreferrer"
                                                                    className="badge transition-all"
                                                                    style={{ backgroundColor: r.bg, color: r.color, fontSize: '10px', textDecoration: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '2px' }}
                                                                    onClick={e => e.stopPropagation()}
                                                                    onMouseEnter={e => { e.currentTarget.style.filter = 'brightness(1.3)'; e.currentTarget.style.textDecoration = 'underline'; }}
                                                                    onMouseLeave={e => { e.currentTarget.style.filter = 'none'; e.currentTarget.style.textDecoration = 'none'; }}
                                                                    title="Abrir en Trakium (LOPI)">
                                                                    {r.emoji} {r.label}
                                                                    <svg className="w-2.5 h-2.5 ml-0.5" style={{ opacity: 0.6 }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                                                                </a>
                                                            )
                                                        })()}
                                                    </div>
                                                </td>

                                                {/* Incidencias (Beeping + Trakium) */}
                                                <td className="px-3 py-2">
                                                    <div className="flex flex-col gap-0.5">
                                                        {p.has_beeping_incident && (
                                                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(251, 146, 60, 0.15)', color: '#FB923C' }}>🟠 Beeping</span>
                                                        )}
                                                        {p.has_trakium_incident && (
                                                            <a
                                                                href={p.raw_data?.trakium_order_id ? `https://app.trakiumcrm.com/orders/${p.raw_data.trakium_order_id}?source=orders/all` : '#'}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="text-[9px] font-bold px-1.5 py-0.5 rounded hover:underline"
                                                                style={{ backgroundColor: 'rgba(239, 68, 68, 0.15)', color: '#EF4444' }}
                                                                onClick={e => e.stopPropagation()}
                                                            >🔴 LOPI</a>
                                                        )}
                                                        {!p.has_beeping_incident && !p.has_trakium_incident && (
                                                            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>—</span>
                                                        )}
                                                        {/* Franja o resolución (no reprogramar) en 1 línea */}
                                                        {p.incident_dia_franja && p.incident_dia_franja !== 'No especificó' && (
                                                            <span className="text-[8px] font-bold px-1 py-0.5 rounded" style={{ backgroundColor: 'rgba(6, 182, 212, 0.15)', color: '#06B6D4' }}>
                                                                📅 {p.incident_dia_franja}
                                                            </span>
                                                        )}
                                                        {p.incident_resolution && p.incident_resolution !== 'reprogramar' && (() => {
                                                            const ir = INCIDENT_RESOLUTION[p.incident_resolution] || { color: '#6B7280', bg: 'rgba(107,114,128,0.12)', label: p.incident_resolution, emoji: '❓' }
                                                            return (
                                                                <span className="text-[8px] font-bold px-1 py-0.5 rounded" style={{ backgroundColor: ir.bg, color: ir.color }}>
                                                                    {ir.emoji} {ir.label}
                                                                </span>
                                                            )
                                                        })()}
                                                    </div>
                                                </td>
                                            </tr>

                                            {/* Fila expandida con detalles — REDISEÑADO */}
                                            {isExpanded && (
                                                <tr key={`${p.id}-detail`} style={{ borderBottom: '1px solid var(--border-light)' }}>
                                                    <td colSpan={12} style={{ backgroundColor: 'var(--bg-hover)' }}>
                                                        <div style={{ padding: '12px 16px' }}>
                                                            {/* Row 1: Info compacta */}
                                                            <div style={{ display: 'flex', gap: '10px', alignItems: 'stretch', flexWrap: 'wrap' }}>

                                                                {/* Beeping card */}
                                                                <div style={{
                                                                    backgroundColor: 'rgba(251,146,60,0.06)',
                                                                    border: '1px solid rgba(251,146,60,0.12)',
                                                                    borderRadius: '8px', padding: '8px 12px',
                                                                    minWidth: '120px',
                                                                }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '4px' }}>
                                                                        <span style={{ fontSize: '10px', fontWeight: 700, color: '#FB923C' }}>📦 Beeping</span>
                                                                    </div>
                                                                    {p.beeping_delivery_pct != null ? (
                                                                        <div>
                                                                            <span style={{ fontSize: '16px', fontWeight: 800, color: s.color, lineHeight: 1 }}>{p.beeping_delivery_pct}%</span>
                                                                            <span style={{ fontSize: '10px', color: 'var(--text-muted)', marginLeft: '4px' }}>✓{p.beeping_delivered ?? 0}/{p.beeping_sent ?? 0}</span>
                                                                            {p.beeping_returned > 0 && <span style={{ fontSize: '9px', color: '#EF4444', marginLeft: '3px' }}>↩{p.beeping_returned}</span>}
                                                                        </div>
                                                                    ) : (
                                                                        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>sin envíos</span>
                                                                    )}
                                                                </div>

                                                                {/* Kanal status */}
                                                                {(() => {
                                                                    const cw = ((esRespondidaCliente(p) && (!p.chatwoot_status || p.chatwoot_status === 'sin_contacto' || p.chatwoot_status === 'esperando')) ? { color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)', label: 'Respondió', emoji: '📩' } : (CHATWOOT_CONFIG[p.chatwoot_status] || CHATWOOT_CONFIG.sin_contacto))
                                                                    const chatwootUrl = p.chatwoot_conversation_id
                                                                        ? `https://app.getkanal.com/inbox`
                                                                        : p.phone
                                                                            ? `https://app.getkanal.com/inbox`
                                                                            : null
                                                                    return (
                                                                        <div style={{
                                                                            backgroundColor: `${cw.color}08`,
                                                                            border: `1px solid ${cw.color}20`,
                                                                            borderRadius: '8px', padding: '8px 12px',
                                                                            minWidth: '130px',
                                                                        }}>
                                                                            <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.03em', display: 'block', marginBottom: '4px' }}>Estado Kanal</span>
                                                                            <a href={chatwootUrl || '#'} target="_blank" rel="noopener noreferrer"
                                                                                style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '6px', cursor: chatwootUrl ? 'pointer' : 'default' }}
                                                                                onClick={e => { e.stopPropagation(); if (!chatwootUrl) e.preventDefault(); }}>
                                                                                <span style={{ fontSize: '14px' }}>{cw.emoji}</span>
                                                                                <span style={{ fontSize: '12px', fontWeight: 700, color: cw.color }}>{cw.label}</span>
                                                                                {chatwootUrl && <svg style={{ width: 10, height: 10, color: '#1F93FF', opacity: 0.7 }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>}
                                                                            </a>
                                                                            {p.chatwoot_updated_at && <span style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '2px', display: 'block' }}>{fmtDate(p.chatwoot_updated_at)}</span>}
                                                                            {p.wa_reactivation_sent_at && (
                                                                                <span style={{ fontSize: '9px', color: '#25D366', marginTop: '2px', display: 'block' }}
                                                                                    title={`📨 Reactivación enviada: ${new Date(p.wa_reactivation_sent_at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`}
                                                                                >📨 Reactivación {new Date(p.wa_reactivation_sent_at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                                                                            )}
                                                                        </div>
                                                                    )
                                                                })()}

                                                                {/* Links rápidos */}
                                                                {p.shopify_order_name && (
                                                                    <a href={`https://admin.shopify.com/store/bcdhd6-wf/orders?query=${encodeURIComponent(p.shopify_order_name)}`}
                                                                        target="_blank" rel="noopener noreferrer"
                                                                        onClick={e => e.stopPropagation()}
                                                                        style={{
                                                                            display: 'flex', alignItems: 'center', gap: '4px',
                                                                            padding: '5px 10px', borderRadius: '6px', alignSelf: 'center',
                                                                            backgroundColor: 'rgba(96, 165, 250, 0.08)', border: '1px solid rgba(96, 165, 250, 0.15)',
                                                                            color: '#60A5FA', fontSize: '10px', fontWeight: 600,
                                                                            textDecoration: 'none', whiteSpace: 'nowrap',
                                                                        }}
                                                                        title="Ver en Shopify"
                                                                    >🛍️ Shopify</a>
                                                                )}
                                                                <a href={p.raw_data?.beeping_order_id ? `https://newapp.gobeeping.com/orders/view/${p.raw_data.beeping_order_id}` : 'https://newapp.gobeeping.com'}
                                                                    target="_blank" rel="noopener noreferrer"
                                                                    onClick={e => e.stopPropagation()}
                                                                    style={{
                                                                        display: 'flex', alignItems: 'center', gap: '4px',
                                                                        padding: '5px 10px', borderRadius: '6px', alignSelf: 'center',
                                                                        backgroundColor: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.15)',
                                                                        color: '#F59E0B', fontSize: '10px', fontWeight: 600,
                                                                        textDecoration: 'none', whiteSpace: 'nowrap',
                                                                    }}
                                                                    title="Ver en Beeping"
                                                                >📦 Beeping</a>
                                                                <a href={p.raw_data?.trakium_order_id ? `https://app.trakiumcrm.com/orders/${p.raw_data.trakium_order_id}?source=orders/all` : `https://app.trakiumcrm.com/orders/all?search=${encodeURIComponent(p.shopify_order_name || '')}`}
                                                                    target="_blank" rel="noopener noreferrer"
                                                                    onClick={e => e.stopPropagation()}
                                                                    style={{
                                                                        display: 'flex', alignItems: 'center', gap: '4px',
                                                                        padding: '5px 10px', borderRadius: '6px', alignSelf: 'center',
                                                                        backgroundColor: 'rgba(20, 184, 166, 0.08)', border: '1px solid rgba(20, 184, 166, 0.18)',
                                                                        color: '#14B8A6', fontSize: '10px', fontWeight: 600,
                                                                        textDecoration: 'none', whiteSpace: 'nowrap',
                                                                    }}
                                                                    title="Ver en Trakium (LOPI)"
                                                                >📦 Trakium</a>
                                                            </div>

                                                            {/* Row 2: Barra de gestión — todas las acciones en 1 fila */}
                                                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginTop: '10px', paddingTop: '10px', borderTop: '1px solid var(--border-light)' }}>
                                                                <span style={{ fontSize: '9px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginRight: '2px' }}>Gestión:</span>
                                                                {p.pinned_review && !p.pinned_resolved_at ? (
                                                                    <button onClick={e => { e.stopPropagation(); setResolveModalId(p.id) }}
                                                                        className="transition-all"
                                                                        style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, padding: '5px 12px', borderRadius: '6px', backgroundColor: 'rgba(16,185,129,0.12)', color: '#10B981', border: 'none', cursor: 'pointer' }}>
                                                                        ✅ Resolver{p.pinned_review_note ? ` · ${p.pinned_review_note}` : ''}
                                                                    </button>
                                                                ) : !p.pinned_review && (
                                                                    <button onClick={e => { e.stopPropagation(); setPinnedModalId(p.id) }}
                                                                        className="transition-all"
                                                                        style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, padding: '5px 12px', borderRadius: '6px', backgroundColor: 'rgba(6,182,212,0.10)', color: '#06B6D4', border: 'none', cursor: 'pointer' }}>
                                                                        📌 Fijar revisión
                                                                    </button>
                                                                )}
                                                                <button onClick={e => {
                                                                        e.stopPropagation()
                                                                        setScheduleModalId(p.id)
                                                                        setScheduleDate(p.scheduled_ship_at || '')
                                                                        setScheduleNote(p.scheduled_ship_note || '')
                                                                    }}
                                                                    className="transition-all"
                                                                    style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, padding: '5px 12px', borderRadius: '6px', backgroundColor: isSchedulePending(p, todayStr) ? 'rgba(167,139,250,0.20)' : 'rgba(167,139,250,0.10)', color: '#A78BFA', border: 'none', cursor: 'pointer' }}>
                                                                    📅 {isSchedulePending(p, todayStr) ? `Reprogramar (${p.scheduled_ship_at.slice(8,10)}/${p.scheduled_ship_at.slice(5,7)})` : 'Programar envío'}
                                                                </button>
                                                                {p.phone && (
                                                                    <button onClick={e => { e.stopPropagation(); setWaModalProfile(p); setWaPhone(p.phone); setWaNote(''); }}
                                                                        className="transition-all"
                                                                        style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, padding: '5px 12px', borderRadius: '6px', background: 'rgba(37, 211, 102, 0.10)', border: '1px solid rgba(37, 211, 102, 0.20)', color: '#25D366', cursor: 'pointer' }}
                                                                        onMouseEnter={e => { e.currentTarget.style.background = 'rgba(37, 211, 102, 0.20)'; }}
                                                                        onMouseLeave={e => { e.currentTarget.style.background = 'rgba(37, 211, 102, 0.10)'; }}
                                                                        title="Enviar plantilla WhatsApp de reactivación vía API">
                                                                        📨 Enviar WhatsApp API
                                                                    </button>
                                                                )}
                                                                {p.phone && (
                                                                    <a href={`https://wa.me/${p.phone.replace(/[^0-9]/g, '')}`}
                                                                        target="_blank" rel="noopener noreferrer"
                                                                        onClick={e => e.stopPropagation()}
                                                                        className="transition-all"
                                                                        style={{
                                                                            display: 'flex', alignItems: 'center', gap: '4px',
                                                                            fontSize: '11px', fontWeight: 700, padding: '5px 12px', borderRadius: '6px',
                                                                            background: 'transparent', border: '1px solid rgba(37, 211, 102, 0.35)',
                                                                            color: '#25D366', cursor: 'pointer', textDecoration: 'none',
                                                                        }}
                                                                        onMouseEnter={e => { e.currentTarget.style.background = 'rgba(37, 211, 102, 0.08)'; }}
                                                                        onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
                                                                        title="Abrir chat directo en WhatsApp Business">
                                                                        💬 WA Directo
                                                                    </a>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </>
                                    )
                                })
                                })()}
                            </tbody>
                        </table>
                        )}
                    </div>
                )}
            </div>
            </>
            ) : null}

            {/* Sección de pedidos programados FUTUROS — solo visible con filtro programado */}
            {filter === 'programado' && scheduledFuture.length > 0 && activeTab === 'pedidos' && (
                <div className="card mt-4 overflow-hidden">
                    <div className="flex items-center gap-2 px-4 py-2.5" style={{ borderBottom: '1px solid var(--border-color)', backgroundColor: 'var(--bg-hover)' }}>
                        <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: '#A78BFA' }}>📅 Próximos ({scheduledFuture.length})</span>
                        <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>subirán arriba el día programado</span>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full" style={{ minWidth: '800px' }}>
                            <thead>
                                <tr>
                                    {['Fecha', 'En', 'Pedido', 'Cliente', 'Producto', 'Precio', 'Nota', ''].map(h => (
                                        <th key={h} className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider"
                                            style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>{h}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {scheduledFuture.map(p => {
                                    const dias = Math.ceil((new Date(p.scheduled_ship_at + 'T00:00:00').getTime() - new Date(todayStr + 'T00:00:00').getTime()) / (1000 * 60 * 60 * 24))
                                    const fechaLabel = new Date(p.scheduled_ship_at + 'T00:00:00').toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: 'short' })
                                    return (
                                        <tr key={p.id} className="border-t" style={{ borderColor: 'var(--border-light)' }}>
                                            <td className="px-3 py-2 text-xs font-bold" style={{ color: '#A78BFA' }}>{fechaLabel}</td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>{dias === 1 ? 'mañana' : `en ${dias} días`}</td>
                                            <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{p.shopify_order_name}</td>
                                            <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{p.client_name || '—'}</td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)', maxWidth: '200px' }}>{fmtProduct(p.product_summary)}</td>
                                            <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{p.order_total || '—'}</td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)', maxWidth: '180px' }}>{p.scheduled_ship_note || '—'}</td>
                                            <td className="px-3 py-2">
                                                <button onClick={e => { e.stopPropagation(); setScheduleModalId(p.id); setScheduleDate(p.scheduled_ship_at || ''); setScheduleNote(p.scheduled_ship_note || '') }}
                                                    className="text-[9px] font-bold px-2 py-0.5 rounded transition-all"
                                                    style={{ backgroundColor: 'rgba(167,139,250,0.15)', color: '#A78BFA', border: 'none', cursor: 'pointer' }}>
                                                    Editar
                                                </button>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
            {/* Sección de pedidos programados VENCIDOS (pasados) — solo visible con filtro programado */}
            {filter === 'programado' && scheduledPast.length > 0 && activeTab === 'pedidos' && (
                <div className="card mt-4 overflow-hidden" style={{ opacity: 0.8 }}>
                    <div className="flex items-center gap-2 px-4 py-2.5" style={{ borderBottom: '1px solid var(--border-color)', backgroundColor: 'var(--bg-hover)' }}>
                        <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: '#F59E0B' }}>⏰ Vencidos ({scheduledPast.length})</span>
                        <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>programados para días anteriores — pendientes de envío o desprogramar</span>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full" style={{ minWidth: '800px' }}>
                            <thead>
                                <tr>
                                    {['Fecha prog.', 'Hace', 'Pedido', 'Cliente', 'Producto', 'Precio', 'Nota', ''].map(h => (
                                        <th key={h} className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider"
                                            style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>{h}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {scheduledPast.map(p => {
                                    const diasPasados = Math.ceil((new Date(todayStr + 'T00:00:00').getTime() - new Date(p.scheduled_ship_at + 'T00:00:00').getTime()) / (1000 * 60 * 60 * 24))
                                    const fechaLabel = new Date(p.scheduled_ship_at + 'T00:00:00').toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: 'short' })
                                    return (
                                        <tr key={p.id} className="border-t" style={{ borderColor: 'var(--border-light)' }}>
                                            <td className="px-3 py-2 text-xs font-bold" style={{ color: '#F59E0B' }}>{fechaLabel}</td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: '#F59E0B' }}>hace {diasPasados} día{diasPasados !== 1 ? 's' : ''}</td>
                                            <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{p.shopify_order_name}</td>
                                            <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{p.client_name || '—'}</td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)', maxWidth: '200px' }}>{fmtProduct(p.product_summary)}</td>
                                            <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{p.order_total || '—'}</td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)', maxWidth: '180px' }}>{p.scheduled_ship_note || '—'}</td>
                                            <td className="px-3 py-2">
                                                <button onClick={e => { e.stopPropagation(); setScheduleModalId(p.id); setScheduleDate(p.scheduled_ship_at || ''); setScheduleNote(p.scheduled_ship_note || '') }}
                                                    className="text-[9px] font-bold px-2 py-0.5 rounded transition-all"
                                                    style={{ backgroundColor: 'rgba(245,158,11,0.15)', color: '#F59E0B', border: 'none', cursor: 'pointer' }}>
                                                    Editar
                                                </button>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Sección HISTORIAL de programados completados — solo visible con filtro programado */}
            {filter === 'programado' && scheduledHistory.length > 0 && activeTab === 'pedidos' && (
                <div className="card mt-4 overflow-hidden" style={{ opacity: 0.7 }}>
                    <div className="flex items-center gap-2 px-4 py-2.5" style={{ borderBottom: '1px solid var(--border-color)', backgroundColor: 'var(--bg-hover)' }}>
                        <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: '#10B981' }}>📋 Historial ({scheduledHistory.length})</span>
                        <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>programados completados o desprogramados</span>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full" style={{ minWidth: '800px' }}>
                            <thead>
                                <tr>
                                    {['Fecha prog.', 'Completado', 'Pedido', 'Cliente', 'Producto', 'Precio', 'Nota', 'Estado'].map(h => (
                                        <th key={h} className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider"
                                            style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>{h}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {scheduledHistory.map(p => {
                                    const fechaProg = new Date(p.scheduled_ship_at + 'T00:00:00').toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: 'short' })
                                    const fechaDone = p.scheduled_ship_done_at
                                        ? new Date(p.scheduled_ship_done_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
                                        : '—'
                                    const status = p.resolution_status === 'entregado' ? '✅ Entregado'
                                        : p.resolution_status === 'confirmado' ? '✅ Confirmado'
                                        : p.resolution_status === 'cancelado' ? '❌ Cancelado'
                                        : p.resolution_status === 'devuelto' ? '🔄 Devuelto'
                                        : '📦 Enviado'
                                    return (
                                        <tr key={p.id} className="border-t" style={{ borderColor: 'var(--border-light)' }}>
                                            <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-muted)' }}>{fechaProg}</td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: '#10B981' }}>{fechaDone}</td>
                                            <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{p.shopify_order_name}</td>
                                            <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{p.client_name || '—'}</td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)', maxWidth: '200px' }}>{fmtProduct(p.product_summary)}</td>
                                            <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{p.order_total || '—'}</td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)', maxWidth: '180px' }}>{p.scheduled_ship_note || '—'}</td>
                                            <td className="px-3 py-2">
                                                <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(16,185,129,0.08)', color: '#10B981' }}>
                                                    {status}
                                                </span>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Sección de pedidos fijados RESUELTOS — solo visible con filtro pendiente */}
            {filter === 'pendiente' && pinnedResolved.length > 0 && activeTab === 'pedidos' && (
                <div className="card mt-4 overflow-hidden" style={{ opacity: 0.75 }}>
                    <div className="flex items-center gap-2 px-4 py-2.5" style={{ borderBottom: '1px solid var(--border-color)', backgroundColor: 'var(--bg-hover)' }}>
                        <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: '#10B981' }}>✅ Resueltos ({pinnedResolved.length})</span>
                        <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>últimos 30 días</span>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full" style={{ minWidth: '1000px' }}>
                            <thead>
                                <tr>
                                    {['Pedido', 'Cliente', 'Dirección', 'Producto', 'Precio', 'Entrega', 'Estado', 'Nota', 'Resuelto'].map(h => (
                                        <th key={h} className="px-3 py-2 text-left text-[10px] font-semibold uppercase tracking-wider"
                                            style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>{h}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {pinnedResolved.map(p => {
                                    const fechaResuelto = p.pinned_resolved_at
                                        ? new Date(p.pinned_resolved_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
                                        : '—'
                                    const totalSentR = (p.beeping_sent || 0) + (p.codify_sent || 0)
                                    const totalDelivR = (p.beeping_delivered || 0) + (p.codify_delivered || 0)
                                    const bPctR = p.beeping_delivery_pct
                                    const cPctR = p.codify_delivery_pct
                                    const bSentR = p.beeping_sent || 0
                                    const cSentR = p.codify_sent || 0
                                    let combPct = null
                                    if (bPctR !== null && bPctR !== undefined && cPctR !== null && cPctR !== undefined && (bSentR + cSentR) > 0) {
                                        combPct = (bPctR * bSentR + cPctR * cSentR) / (bSentR + cSentR)
                                    } else { combPct = bPctR ?? cPctR ?? null }
                                    const entregaR = combPct !== null && combPct !== undefined ? `${Math.round(combPct)}% (${totalDelivR}/${totalSentR})` : '—'
                                    const entregaColor = combPct === null ? 'var(--text-muted)' : combPct >= 70 ? '#10B981' : combPct >= 40 ? '#F59E0B' : '#EF4444'
                                    // Estado del pedido
                                    const rs = p.resolution_status
                                    const statusCfg = rs === 'entregado' ? { label: '✅ Entregado', color: '#22C55E', bg: 'rgba(34,197,94,0.12)' }
                                        : rs === 'enviado' ? { label: '📦 Enviado', color: '#3B82F6', bg: 'rgba(59,130,246,0.12)' }
                                        : rs === 'devuelto' ? { label: '↩️ Devuelto', color: '#EF4444', bg: 'rgba(239,68,68,0.12)' }
                                        : rs === 'cancelado' ? { label: '🚫 Cancelado', color: '#EF4444', bg: 'rgba(239,68,68,0.12)' }
                                        : rs === 'confirmado' ? { label: '✅ Confirmado', color: '#10B981', bg: 'rgba(16,185,129,0.12)' }
                                        : rs === 'incidencia' ? { label: '⚠️ Incidencia', color: '#FB923C', bg: 'rgba(251,146,60,0.12)' }
                                        : { label: rs || '—', color: 'var(--text-muted)', bg: 'rgba(107,114,128,0.08)' }
                                    return (
                                        <tr key={p.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                                            <td className="px-3 py-2 text-xs font-bold" style={{ color: 'var(--text-primary)' }}>{p.shopify_order_name}</td>
                                            <td className="px-3 py-2">
                                                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{p.client_name || '—'}</p>
                                                <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{p.phone || ''}</p>
                                            </td>
                                            <td className="px-3 py-2">
                                                {p.shipping_address_raw || p.shipping_address_clean ? (
                                                    <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.shipping_address_clean || p.shipping_address_raw)}`}
                                                        target="_blank" rel="noopener noreferrer"
                                                        className="text-[10px] hover:underline"
                                                        style={{ color: '#60A5FA', maxWidth: '180px', display: 'inline-block', lineHeight: '1.4' }}>
                                                        {p.shipping_address_raw || p.shipping_address_clean}
                                                    </a>
                                                ) : <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>—</span>}
                                            </td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)', maxWidth: '150px' }}>{fmtProduct(p.product_summary)}</td>
                                            <td className="px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{p.order_total ? `${p.order_total} €` : '—'}</td>
                                            <td className="px-3 py-2 text-[10px] font-bold" style={{ color: entregaColor }}>{entregaR}</td>
                                            <td className="px-3 py-2">
                                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ backgroundColor: statusCfg.bg, color: statusCfg.color }}>
                                                    {statusCfg.label}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2">
                                                <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(16,185,129,0.08)', color: '#10B981' }}>
                                                    {p.pinned_review_note || 'Resuelto'}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>{fechaResuelto}</td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {activeTab === 'codigos' && (
            /* ===== PESTAÑA CÓDIGOS POSTALES ===== */
            <div>
                {/* KPI Cards CP */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                    <div className="card" style={{ padding: '0.75rem 1rem' }}>
                        <p className="text-[10px] uppercase font-semibold tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>Provincias activas</p>
                        <span className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>{cpKpis.totalProv}</span>
                    </div>
                    <div className="card" style={{ padding: '0.75rem 1rem' }}>
                        <p className="text-[10px] uppercase font-semibold tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>Tasa entrega global</p>
                        <span className="text-xl font-bold" style={{ color: tasaColor(cpKpis.globalTasa) }}>
                            {cpKpis.globalTasa !== null ? `${cpKpis.globalTasa.toFixed(1)}%` : '—'}
                        </span>
                        <span className="text-[10px] ml-1.5" style={{ color: 'var(--text-muted)' }}>{cpKpis.allEnt} ent. / {cpKpis.allDev} dev.</span>
                    </div>
                    <div className="card" style={{ padding: '0.75rem 1rem' }}>
                        <p className="text-[10px] uppercase font-semibold tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>🏆 Mejor provincia</p>
                        {cpKpis.mejor ? (
                            <div>
                                <span className="text-sm font-bold" style={{ color: '#10B981' }}>{cpKpis.mejor.nombre}</span>
                                <span className="text-xs ml-1.5" style={{ color: '#10B981' }}>{cpKpis.mejor.tasa.toFixed(0)}%</span>
                                <span className="text-[10px] ml-1" style={{ color: 'var(--text-muted)' }}>({cpKpis.mejor.total} ped.)</span>
                            </div>
                        ) : <span className="text-sm" style={{ color: 'var(--text-muted)' }}>—</span>}
                    </div>
                    <div className="card" style={{ padding: '0.75rem 1rem' }}>
                        <p className="text-[10px] uppercase font-semibold tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>⚠️ Peor provincia</p>
                        {cpKpis.peor ? (
                            <div>
                                <span className="text-sm font-bold" style={{ color: '#EF4444' }}>{cpKpis.peor.nombre}</span>
                                <span className="text-xs ml-1.5" style={{ color: '#EF4444' }}>{cpKpis.peor.tasa.toFixed(0)}%</span>
                                <span className="text-[10px] ml-1" style={{ color: 'var(--text-muted)' }}>({cpKpis.peor.total} ped.)</span>
                            </div>
                        ) : <span className="text-sm" style={{ color: 'var(--text-muted)' }}>—</span>}
                    </div>
                </div>

                {/* Filtros CP */}
                <div className="flex flex-wrap items-center gap-3 mb-4">
                    <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Periodo:</span>
                        <select className="form-select text-xs" style={{ width: 'auto', minWidth: '100px' }}
                            value={cpRange} onChange={e => setCpRange(e.target.value)}>
                            <option value="30">30 días</option>
                            <option value="60">60 días</option>
                            <option value="90">90 días</option>
                            <option value="todo">Todo</option>
                        </select>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Producto:</span>
                        <select className="form-select text-xs" style={{ width: 'auto', minWidth: '120px' }}
                            value={cpProducto} onChange={e => setCpProducto(e.target.value)}>
                            <option value="todos">Todos</option>
                            {cpProducts.map(p => <option key={p} value={p}>{p}</option>)}
                        </select>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>Mín. pedidos:</span>
                        <input type="number" className="form-select text-xs" style={{ width: '60px' }}
                            value={cpMinPedidos} min={1} max={50}
                            onChange={e => setCpMinPedidos(Math.max(1, parseInt(e.target.value) || 1))} />
                    </div>
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {cpData.length} pedidos cargados · {cpAggregated.reduce((s, p) => s + p.total, 0)} con CP válido
                    </span>
                </div>

                {/* Tabla Provincias */}
                <div className="card overflow-hidden">
                    {cpLoading ? (
                        <div className="flex items-center justify-center py-12">
                            <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                                <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                </svg>
                                <span>Cargando datos...</span>
                            </div>
                        </div>
                    ) : (
                        <div className="overflow-auto" style={{ maxHeight: '600px' }}>
                            <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                                <thead className="sticky top-0" style={{ zIndex: 1 }}>
                                    <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                                        {[
                                            { key: 'provincia', label: 'Provincia' },
                                            { key: 'pedidos', label: 'Pedidos' },
                                            { key: 'entregados', label: 'Entregados' },
                                            { key: 'devueltos', label: 'Devueltos' },
                                            { key: 'tasa', label: 'Tasa entrega' },
                                            { key: 'ingresos', label: 'Ingresos' },
                                            { key: 'perdido', label: 'Perdido' },
                                        ].map(h => (
                                            <th key={h.key}
                                                className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider cursor-pointer hover:opacity-80"
                                                style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}
                                                onClick={() => handleCpSort(h.key)}>
                                                {h.label}
                                                {cpSort.col === h.key && <span className="ml-0.5">{cpSort.dir === 'desc' ? '▼' : '▲'}</span>}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {cpAggregated.length === 0 ? (
                                        <tr><td colSpan={7} className="text-center py-8 text-sm" style={{ color: 'var(--text-muted)' }}>No hay datos para los filtros seleccionados</td></tr>
                                    ) : (
                                        <>
                                        {cpAggregated.map(prov => (
                                            <React.Fragment key={prov.prefix}>
                                                <tr
                                                    className="group cursor-pointer"
                                                    style={{ borderBottom: cpExpandedProv === prov.prefix ? 'none' : '1px solid var(--border-light)' }}
                                                    onClick={() => setCpExpandedProv(prev => prev === prov.prefix ? null : prov.prefix)}
                                                    onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-table-row-hover)'}
                                                    onMouseLeave={e => e.currentTarget.style.backgroundColor = cpExpandedProv === prov.prefix ? 'var(--bg-hover)' : 'transparent'}
                                                >
                                                    <td className="px-3 py-2.5">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-[10px]" style={{ color: 'var(--text-muted)', transition: 'transform 0.2s', transform: cpExpandedProv === prov.prefix ? 'rotate(90deg)' : 'rotate(0)' }}>▶</span>
                                                            <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>{prov.nombre}</span>
                                                            <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>({prov.prefix})</span>
                                                            {prov.total >= 10 && prov.tasa !== null && prov.tasa < 50 && (
                                                                <span className="text-[8px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(239,68,68,0.15)', color: '#EF4444', border: '1px solid rgba(239,68,68,0.3)' }}>🔴 EXCLUIR</span>
                                                            )}
                                                            {prov.total >= 10 && prov.tasa !== null && prov.tasa >= 50 && prov.tasa < 60 && (
                                                                <span className="text-[8px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(245,158,11,0.15)', color: '#F59E0B', border: '1px solid rgba(245,158,11,0.3)' }}>⚠️ VIGILAR</span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-2.5 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{prov.total}</td>
                                                    <td className="px-3 py-2.5 text-xs" style={{ color: '#10B981' }}>{prov.entregados}</td>
                                                    <td className="px-3 py-2.5 text-xs" style={{ color: '#EF4444' }}>{prov.devueltos}</td>
                                                    <td className="px-3 py-2.5">
                                                        <div className="flex items-center gap-1.5">
                                                            <div className="w-10 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'rgba(255,255,255,0.06)' }}>
                                                                <div className="h-full rounded-full" style={{ width: `${Math.min(prov.tasa || 0, 100)}%`, backgroundColor: tasaColor(prov.tasa) }} />
                                                            </div>
                                                            <span className="text-xs font-bold" style={{ color: tasaColor(prov.tasa) }}>
                                                                {prov.tasa !== null ? `${prov.tasa.toFixed(0)}%` : '—'}
                                                            </span>
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-2.5 text-xs font-medium" style={{ color: '#10B981' }}>{fmtEur(prov.ingresos)}</td>
                                                    <td className="px-3 py-2.5 text-xs font-medium" style={{ color: 'rgba(239,68,68,0.7)' }}>{fmtEur(prov.perdido)}</td>
                                                </tr>
                                                {/* Desglose por CP */}
                                                {cpExpandedProv === prov.prefix && prov.cps.map(cp => (
                                                    <tr key={cp.cp} style={{ borderBottom: '1px solid var(--border-light)', backgroundColor: 'var(--bg-hover)' }}>
                                                        <td className="px-3 py-2 pl-10">
                                                            <span className="text-[11px] font-mono font-medium" style={{ color: 'var(--text-secondary)' }}>{cp.cp}</span>
                                                        </td>
                                                        <td className="px-3 py-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>{cp.total}</td>
                                                        <td className="px-3 py-2 text-[11px]" style={{ color: '#10B981' }}>{cp.entregados}</td>
                                                        <td className="px-3 py-2 text-[11px]" style={{ color: '#EF4444' }}>{cp.devueltos}</td>
                                                        <td className="px-3 py-2">
                                                            <span className="text-[11px] font-medium" style={{ color: tasaColor(cp.tasa) }}>
                                                                {cp.tasa !== null ? `${cp.tasa.toFixed(0)}%` : '—'}
                                                            </span>
                                                        </td>
                                                        <td className="px-3 py-2 text-[11px]" style={{ color: '#10B981' }}>{fmtEur(cp.ingresos)}</td>
                                                        <td className="px-3 py-2 text-[11px]" style={{ color: 'rgba(239,68,68,0.6)' }}>{fmtEur(cp.perdido)}</td>
                                                    </tr>
                                                ))}
                                            </React.Fragment>
                                        ))}
                                        {/* Fila de TOTALES */}
                                        <tr style={{ borderTop: '2px solid var(--border-color)', backgroundColor: 'var(--bg-table-header)' }}>
                                            <td className="px-3 py-2.5 text-xs font-bold uppercase" style={{ color: 'var(--text-primary)' }}>Total</td>
                                            <td className="px-3 py-2.5 text-xs font-bold" style={{ color: 'var(--text-primary)' }}>{cpAggregated.reduce((s, p) => s + p.total, 0)}</td>
                                            <td className="px-3 py-2.5 text-xs font-bold" style={{ color: '#10B981' }}>{cpKpis.allEnt}</td>
                                            <td className="px-3 py-2.5 text-xs font-bold" style={{ color: '#EF4444' }}>{cpKpis.allDev}</td>
                                            <td className="px-3 py-2.5">
                                                <span className="text-xs font-bold" style={{ color: tasaColor(cpKpis.globalTasa) }}>
                                                    {cpKpis.globalTasa !== null ? `${cpKpis.globalTasa.toFixed(1)}%` : '—'}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2.5 text-xs font-bold" style={{ color: '#10B981' }}>{fmtEur(cpKpis.totalIngresos)}</td>
                                            <td className="px-3 py-2.5 text-xs font-bold" style={{ color: 'rgba(239,68,68,0.7)' }}>{fmtEur(cpKpis.totalPerdido)}</td>
                                        </tr>
                                        </>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
            )}

            {/* === TAB: HISTORICO INCIDENCIAS === */}
            {activeTab === 'historico' && (() => {

                const STATUS_CONFIG = {
                    entregado: { color: '#10B981', bg: 'rgba(16,185,129,0.12)', label: '✅ Entregado', emoji: '✅' },
                    devuelto: { color: '#EF4444', bg: 'rgba(239,68,68,0.12)', label: '📦↩️ Devuelto', emoji: '📦↩️' },
                    reprogramado: { color: '#06B6D4', bg: 'rgba(6,182,212,0.12)', label: '🔄 Reprogramado', emoji: '🔄' },
                    perdido: { color: '#EF4444', bg: 'rgba(239,68,68,0.12)', label: '💔 Perdido', emoji: '💔' },
                    esperando: { color: '#F59E0B', bg: 'rgba(245,158,11,0.12)', label: '⏳ Esperando', emoji: '⏳' },
                    revisar: { color: '#A855F7', bg: 'rgba(168,85,247,0.12)', label: '⚠️ Revisar', emoji: '⚠️' },
                    cancelar: { color: '#EF4444', bg: 'rgba(239,68,68,0.12)', label: '🚫 Cancelar', emoji: '🚫' },
                    direccion_incorrecta: { color: '#A855F7', bg: 'rgba(168,85,247,0.12)', label: '📍 Dirección', emoji: '📍' },
                }

                // Filter
                let filtered = historicoData
                if (historicoFilter !== 'todos') {
                    filtered = filtered.filter(p => p._finalStatus === historicoFilter)
                }

                // Sort
                const sortFn = (a, b) => {
                    const { col, dir } = historicoSort
                    let va, vb
                    if (col === 'fecha') {
                        va = a._incidentDate || a.resolution_changed_at || ''
                        vb = b._incidentDate || b.resolution_changed_at || ''
                    } else if (col === 'pedido') {
                        va = a.shopify_order_name || ''; vb = b.shopify_order_name || ''
                    } else if (col === 'estado') {
                        va = a._finalStatus || ''; vb = b._finalStatus || ''
                    } else {
                        va = a[col] || ''; vb = b[col] || ''
                    }
                    if (va < vb) return dir === 'asc' ? -1 : 1
                    if (va > vb) return dir === 'asc' ? 1 : -1
                    return 0
                }
                filtered = [...filtered].sort(sortFn)

                // Stats
                const stats = {
                    total: historicoData.length,
                    entregado: historicoData.filter(p => p._finalStatus === 'entregado').length,
                    devuelto: historicoData.filter(p => p._finalStatus === 'devuelto').length,
                    reprogramado: historicoData.filter(p => p._finalStatus === 'reprogramado').length,
                    perdido: historicoData.filter(p => p._finalStatus === 'perdido').length,
                    esperando: historicoData.filter(p => p._finalStatus === 'esperando').length,
                }
                const totalResueltas = stats.entregado + stats.devuelto
                const tasaResolucion = totalResueltas > 0
                    ? ((stats.entregado / totalResueltas) * 100).toFixed(1)
                    : '—'

                const handleSort = (col) => {
                    setHistoricoSort(prev => prev.col === col ? { col, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { col, dir: 'desc' })
                }

                const reloadHistorico = async () => {
                    setHistoricoData([])
                    setHistoricoLoading(true)
                    const days = parseInt(historicoRange) || 30
                    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

                    // 1. incident_notifications is the permanent record — use as primary source
                    const { data: notifs } = await supabase
                        .from('incident_notifications')
                        .select('shopify_order_name, motivo, incident_description, incident_category, created_at, order_total, producto, client_name')
                        .gte('created_at', since)
                        .order('created_at', { ascending: false })
                        .limit(500)

                    if (!notifs || notifs.length === 0) {
                        setHistoricoData([])
                        setHistoricoLoading(false)
                        return
                    }

                    // 2. Get unique order names from notifications
                    const orderNames = [...new Set(notifs.map(n => n.shopify_order_name).filter(Boolean))]

                    // 3. Fetch profiles for those orders to get current resolution_status
                    const { data: profiles } = await supabase
                        .from('client_risk_profiles')
                        .select('shopify_order_name, resolution_status, incident_resolution, incident_dia_franja, incident_response_summary, client_name, order_total, product_summary, phone, chatwoot_conversation_id')
                        .in('shopify_order_name', orderNames)

                    const profileMap = {}
                    ;(profiles || []).forEach(p => {
                        profileMap[p.shopify_order_name] = p
                    })

                    // 4. Build enriched data: notification + profile status
                    // Dedup by order name (take first = most recent notification)
                    const seen = new Set()
                    const enriched = notifs.filter(n => {
                        if (!n.shopify_order_name || seen.has(n.shopify_order_name)) return false
                        seen.add(n.shopify_order_name)
                        return true
                    }).map(n => {
                        const p = profileMap[n.shopify_order_name] || {}
                        const resStatus = p.resolution_status || 'esperando'
                        const incRes = p.incident_resolution
                        return {
                            ...p,
                            shopify_order_name: n.shopify_order_name,
                            client_name: p.client_name || n.client_name,
                            order_total: p.order_total || n.order_total,
                            product_summary: p.product_summary || n.producto,
                            _notif: n,
                            _motivo: n.incident_description || n.motivo || '—',
                            _finalStatus: resStatus === 'entregado' ? 'entregado'
                                : resStatus === 'devuelto' ? 'devuelto'
                                : incRes === 'reprogramar' ? 'reprogramado'
                                : incRes === 'urgente_recuperar' ? 'perdido'
                                : incRes ? incRes
                                : 'esperando',
                            _incidentDate: n.created_at,
                        }
                    })

                    setHistoricoData(enriched)
                    setHistoricoLoading(false)
                }

                // Auto-load on tab switch
                if (historicoData.length === 0 && !historicoLoading) reloadHistorico()

                return (
                    <div className="card overflow-hidden">
                        {/* Header */}
                        <div className="flex items-center justify-between px-4 py-3 flex-wrap gap-2" style={{ borderBottom: '1px solid var(--border-color)' }}>
                            <div className="flex items-center gap-3">
                                <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Histórico de Incidencias</h2>
                                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{filtered.length} incidencias</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <select value={historicoRange} onChange={e => { setHistoricoRange(e.target.value); setHistoricoData([]); }} className="form-select text-xs" style={{ width: 'auto' }}>
                                    <option value="7">7 días</option>
                                    <option value="14">14 días</option>
                                    <option value="30">30 días</option>
                                    <option value="60">60 días</option>
                                    <option value="90">90 días</option>
                                </select>
                                <button onClick={reloadHistorico} className="btn-secondary text-xs" style={{ padding: '0.35rem 0.6rem' }}>
                                    🔄
                                </button>
                            </div>
                        </div>

                        {/* KPI summary */}
                        <div className="flex flex-wrap items-center gap-3 px-4 py-3" style={{ borderBottom: '1px solid var(--border-color)', backgroundColor: 'var(--bg-hover)' }}>
                            {[
                                { key: 'todos', label: 'Total', value: stats.total, color: 'var(--text-primary)' },
                                { key: 'entregado', label: 'Entregados', value: stats.entregado, color: '#10B981' },
                                { key: 'devuelto', label: 'Devueltos', value: stats.devuelto, color: '#EF4444' },
                                { key: 'reprogramado', label: 'Reprogramados', value: stats.reprogramado, color: '#06B6D4' },
                                { key: 'perdido', label: 'Perdidos', value: stats.perdido, color: '#EF4444' },
                                { key: 'esperando', label: 'Esperando', value: stats.esperando, color: '#F59E0B' },
                            ].map(s => (
                                <button key={s.key} onClick={() => setHistoricoFilter(s.key)}
                                    className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-all text-xs font-semibold"
                                    style={{
                                        backgroundColor: historicoFilter === s.key ? `${s.color}15` : 'transparent',
                                        border: historicoFilter === s.key ? `1px solid ${s.color}40` : '1px solid transparent',
                                        color: s.color,
                                    }}>
                                    <span className="font-bold">{s.value}</span>
                                    <span className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>{s.label}</span>
                                </button>
                            ))}
                            <span style={{ color: 'var(--border-color)' }}>|</span>
                            <span className="text-xs font-bold px-2.5 py-1 rounded-lg" style={{
                                backgroundColor: parseFloat(tasaResolucion) >= 70 ? 'rgba(16,185,129,0.12)' : parseFloat(tasaResolucion) >= 50 ? 'rgba(245,158,11,0.12)' : 'rgba(239,68,68,0.12)',
                                color: parseFloat(tasaResolucion) >= 70 ? '#10B981' : parseFloat(tasaResolucion) >= 50 ? '#F59E0B' : '#EF4444',
                            }}>
                                📈 {tasaResolucion}% tasa entrega (de resueltas)
                            </span>
                        </div>

                        {/* Table */}
                        {historicoLoading ? (
                            <div className="flex items-center justify-center py-12">
                                <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                                    <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                                    <span>Cargando histórico...</span>
                                </div>
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full">
                                    <thead>
                                        <tr>
                                            {[
                                                { key: 'pedido', label: 'Pedido' },
                                                { key: 'cliente', label: 'Cliente' },
                                                { key: 'producto', label: 'Producto' },
                                                { key: 'importe', label: 'Importe' },
                                                { key: 'motivo', label: 'Motivo Inc.' },
                                                { key: 'estado', label: 'Estado Final' },
                                                { key: 'resolucion', label: 'Resolución Inc.' },
                                                { key: 'fecha', label: 'Fecha Resolución' },
                                            ].map(h => (
                                                <th key={h.key} onClick={() => handleSort(h.key)}
                                                    className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider cursor-pointer"
                                                    style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>
                                                    {h.label} {historicoSort.col === h.key ? (historicoSort.dir === 'desc' ? '↓' : '↑') : ''}
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filtered.map(p => {
                                            const st = STATUS_CONFIG[p._finalStatus] || STATUS_CONFIG.esperando
                                            const incRes = p.incident_resolution
                                            const incResConf = INCIDENT_RESOLUTION[incRes] || null
                                            const fechaRes = p._incidentDate
                                                ? new Date(p._incidentDate).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
                                                : p.resolution_changed_at
                                                    ? new Date(p.resolution_changed_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
                                                    : '—'
                                            return (
                                                <tr key={p.shopify_order_name} className="border-t transition-colors" style={{ borderColor: 'var(--border-light)' }}
                                                    onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-hover)'}
                                                    onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                                                    <td className="px-3 py-2.5">
                                                        <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>{p.shopify_order_name}</span>
                                                        {p.beeping_tracking_number && (
                                                            <a href={trackingUrl(p.beeping_tracking_number)} target="_blank" rel="noopener noreferrer" className="ml-1">
                                                                <span className="text-[8px] px-1 py-0.5 rounded" style={{ backgroundColor: 'rgba(59,130,246,0.12)', color: '#60A5FA' }}>🔗</span>
                                                            </a>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>{p.client_name || '—'}</td>
                                                    <td className="px-3 py-2.5 text-[10px]" style={{ color: 'var(--text-secondary)', maxWidth: '150px' }}>{fmtProduct(p.product_summary)}</td>
                                                    <td className="px-3 py-2.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{p.order_total || '—'}</td>
                                                    <td className="px-3 py-2.5">
                                                        <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(139,92,246,0.1)', color: '#A78BFA' }}>
                                                            {(p._motivo || '—').length > 30 ? (p._motivo).slice(0, 30) + '…' : p._motivo}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <span className="text-[11px] font-bold px-2 py-1 rounded" style={{ backgroundColor: st.bg, color: st.color }}>
                                                            {st.label}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        {incResConf ? (
                                                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: incResConf.bg, color: incResConf.color }}>
                                                                {incResConf.emoji} {incResConf.label}
                                                                {incRes === 'reprogramar' && p.incident_response_day && (
                                                                    <span className="ml-1 font-normal">→ {fmtFranja(p.incident_response_day)}</span>
                                                                )}
                                                            </span>
                                                        ) : (
                                                            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>—</span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-2.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>{fechaRes}</td>
                                                </tr>
                                            )
                                        })}
                                        {filtered.length === 0 && (
                                            <tr><td colSpan={8} className="px-4 py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Sin incidencias en el periodo seleccionado</td></tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )
            })()}

            {/* === TAB: HISTORIAL DE RESOLUCIONES === */}
            {activeTab === 'resoluciones' && (() => {
                const RES_STATUS = {
                    enviar: { color: '#10B981', bg: 'rgba(16,185,129,0.12)', label: '✅ Enviar' },
                    pend_envio: { color: '#A78BFA', bg: 'rgba(167,139,250,0.12)', label: 'Pend. envío' },
                    enviado: { color: '#3B82F6', bg: 'rgba(59,130,246,0.12)', label: '📦 Enviado' },
                    entregado: { color: '#22C55E', bg: 'rgba(34,197,94,0.12)', label: '✅ Entregado' },
                    devuelto: { color: '#EF4444', bg: 'rgba(239,68,68,0.12)', label: '📦↩️ Devuelto' },
                    cancelar: { color: '#EF4444', bg: 'rgba(239,68,68,0.12)', label: '🚫 Cancelar' },
                    revisar: { color: '#F59E0B', bg: 'rgba(245,158,11,0.12)', label: '⚠️ Revisar' },
                    pendiente: { color: '#6B7280', bg: 'rgba(107,114,128,0.12)', label: '⏳ Pendiente' },
                    probable: { color: '#3B82F6', bg: 'rgba(59,130,246,0.12)', label: '👍 Probable' },
                    incidencia: { color: '#FB923C', bg: 'rgba(251,146,60,0.12)', label: '📦 Incidencia' },
                    pinned: { color: '#06B6D4', bg: 'rgba(6,182,212,0.12)', label: '📌 Fijado' },
                    unpinned: { color: '#6B7280', bg: 'rgba(107,114,128,0.12)', label: '📌 Desfijado' },
                }

                let filtered = resolucionesData
                if (resolucionesFilter !== 'todos') {
                    filtered = filtered.filter(r => r.new_resolution === resolucionesFilter || r.new_status === resolucionesFilter)
                }

                // Stats
                const stats = { total: resolucionesData.length }
                const byType = {}
                resolucionesData.forEach(r => {
                    const key = r.new_resolution || r.new_status || 'otro'
                    byType[key] = (byType[key] || 0) + 1
                })

                const reloadResoluciones = async () => {
                    setResolucionesLoading(true)
                    const days = parseInt(resolucionesRange) || 30
                    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
                    const { data, error } = await supabase
                        .from('resolution_history')
                        .select('*')
                        .gte('created_at', since)
                        .order('created_at', { ascending: false })
                        .limit(500)
                    if (!error) setResolucionesData(data || [])
                    setResolucionesLoading(false)
                }

                if (resolucionesData.length === 0 && !resolucionesLoading) reloadResoluciones()

                return (
                    <div className="card overflow-hidden">
                        {/* Header */}
                        <div className="flex items-center justify-between px-4 py-3 flex-wrap gap-2" style={{ borderBottom: '1px solid var(--border-color)' }}>
                            <div className="flex items-center gap-3">
                                <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Historial de Resoluciones</h2>
                                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{filtered.length} cambios</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <select value={resolucionesRange} onChange={e => { setResolucionesRange(e.target.value); setResolucionesData([]) }} className="form-select text-xs" style={{ width: 'auto' }}>
                                    <option value="7">7 días</option>
                                    <option value="14">14 días</option>
                                    <option value="30">30 días</option>
                                    <option value="60">60 días</option>
                                    <option value="90">90 días</option>
                                </select>
                                <button onClick={reloadResoluciones} className="btn-secondary text-xs" style={{ padding: '0.35rem 0.6rem' }}>
                                    🔄
                                </button>
                            </div>
                        </div>

                        {/* KPI summary */}
                        <div className="flex flex-wrap items-center gap-2 px-4 py-3" style={{ borderBottom: '1px solid var(--border-color)', backgroundColor: 'var(--bg-hover)' }}>
                            <button onClick={() => setResolucionesFilter('todos')}
                                className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-all text-xs font-semibold"
                                style={{
                                    backgroundColor: resolucionesFilter === 'todos' ? 'rgba(255,255,255,0.08)' : 'transparent',
                                    border: resolucionesFilter === 'todos' ? '1px solid var(--border-color)' : '1px solid transparent',
                                    color: 'var(--text-primary)',
                                }}>
                                <span className="font-bold">{stats.total}</span>
                                <span className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>Total</span>
                            </button>
                            {Object.entries(byType).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([key, count]) => {
                                const conf = RES_STATUS[key] || { color: '#6B7280', bg: 'rgba(107,114,128,0.12)', label: key }
                                return (
                                    <button key={key} onClick={() => setResolucionesFilter(key)}
                                        className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-all text-xs font-semibold"
                                        style={{
                                            backgroundColor: resolucionesFilter === key ? `${conf.color}15` : 'transparent',
                                            border: resolucionesFilter === key ? `1px solid ${conf.color}40` : '1px solid transparent',
                                            color: conf.color,
                                        }}>
                                        <span className="font-bold">{count}</span>
                                        <span className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>{conf.label}</span>
                                    </button>
                                )
                            })}
                        </div>

                        {/* Table */}
                        {resolucionesLoading ? (
                            <div className="flex items-center justify-center py-12">
                                <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                                    <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                                    <span>Cargando historial...</span>
                                </div>
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full">
                                    <thead>
                                        <tr>
                                            {['Pedido', 'Cliente', 'Producto', 'Importe', 'Anterior', 'Nuevo', 'Quién', 'Nota', 'Fecha'].map(h => (
                                                <th key={h} className="px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider"
                                                    style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-table-header)' }}>{h}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filtered.map(r => {
                                            const prevConf = RES_STATUS[r.previous_resolution] || RES_STATUS[r.previous_status] || { color: '#6B7280', bg: 'rgba(107,114,128,0.12)', label: r.previous_resolution || r.previous_status || '—' }
                                            const newConf = RES_STATUS[r.new_resolution] || RES_STATUS[r.new_status] || { color: '#6B7280', bg: 'rgba(107,114,128,0.12)', label: r.new_resolution || r.new_status || '—' }
                                            const fecha = r.created_at
                                                ? new Date(r.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
                                                : '—'
                                            return (
                                                <tr key={r.id} className="border-t transition-colors" style={{ borderColor: 'var(--border-light)' }}
                                                    onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--bg-hover)'}
                                                    onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
                                                    <td className="px-3 py-2.5">
                                                        <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>{r.shopify_order_name || '—'}</span>
                                                    </td>
                                                    <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>{r.client_name || '—'}</td>
                                                    <td className="px-3 py-2.5 text-[10px]" style={{ color: 'var(--text-secondary)', maxWidth: '150px' }}>{fmtProduct(r.product_summary)}</td>
                                                    <td className="px-3 py-2.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{r.order_total || '—'}</td>
                                                    <td className="px-3 py-2.5">
                                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: prevConf.bg, color: prevConf.color }}>
                                                            {prevConf.label}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: newConf.bg, color: newConf.color }}>
                                                            {newConf.label}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-2.5">
                                                        <span className="text-[9px] font-medium px-1.5 py-0.5 rounded" style={{
                                                            backgroundColor: r.resolved_by === 'manual' ? 'rgba(139,92,246,0.1)' : r.resolved_by === 'n8n' ? 'rgba(59,130,246,0.1)' : 'rgba(107,114,128,0.1)',
                                                            color: r.resolved_by === 'manual' ? '#A78BFA' : r.resolved_by === 'n8n' ? '#60A5FA' : '#9CA3AF',
                                                        }}>
                                                            {r.resolved_by === 'manual' ? '👤 Manual' : r.resolved_by === 'n8n' ? '🤖 Auto' : r.resolved_by || '—'}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-2.5 text-[10px]" style={{ color: 'var(--text-muted)', maxWidth: '200px' }}>
                                                        {r.note ? (r.note.length > 40 ? r.note.slice(0, 40) + '…' : r.note) : '—'}
                                                    </td>
                                                    <td className="px-3 py-2.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>{fecha}</td>
                                                </tr>
                                            )
                                        })}
                                        {filtered.length === 0 && (
                                            <tr><td colSpan={9} className="px-4 py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Sin resoluciones en el periodo seleccionado</td></tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )
            })()}
        </div>
    )
}
