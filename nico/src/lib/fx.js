// Tipos de cambio USD -> EUR vía Frankfurter (datos del BCE, gratis, sin API key)
// Devuelve el tipo "1 USD = X EUR" para convertir importes en dólares a euros.
const BASE = 'https://api.frankfurter.dev/v1'

// Cache en memoria de sesión (6h) para no repetir peticiones en cada apertura del panel
const cache = {}
const SEIS_HORAS = 6 * 60 * 60 * 1000

const ymd = (d) => d.toISOString().split('T')[0]

// Tipo de cambio actual USD -> EUR (último día hábil publicado por el BCE)
export async function getUsdEurHoy() {
    if (cache.hoy && Date.now() - cache.hoy.ts < SEIS_HORAS) return cache.hoy.data
    const res = await fetch(`${BASE}/latest?base=USD&symbols=EUR`)
    if (!res.ok) throw new Error('No se pudo obtener el tipo de cambio actual')
    const json = await res.json()
    const data = { rate: json.rates.EUR, date: json.date }
    cache.hoy = { ts: Date.now(), data }
    return data
}

// Media de los últimos ~7 días USD -> EUR (días hábiles del BCE en la última semana)
export async function getUsdEurMedia7d() {
    if (cache.media && Date.now() - cache.media.ts < SEIS_HORAS) return cache.media.data
    const hasta = new Date()
    const desde = new Date()
    desde.setDate(desde.getDate() - 7)
    const res = await fetch(`${BASE}/${ymd(desde)}..${ymd(hasta)}?base=USD&symbols=EUR`)
    if (!res.ok) throw new Error('No se pudo obtener la media de cambio')
    const json = await res.json()
    const valores = Object.values(json.rates || {}).map(r => r.EUR).filter(v => typeof v === 'number')
    if (valores.length === 0) throw new Error('Sin datos de cambio')
    const rate = valores.reduce((s, v) => s + v, 0) / valores.length
    const data = { rate, dias: valores.length, desde: json.start_date, hasta: json.end_date }
    cache.media = { ts: Date.now(), data }
    return data
}
