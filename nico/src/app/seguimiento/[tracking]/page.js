// Página PÚBLICA de seguimiento de envíos para clientes (botón "Consultar
// Seguimiento" de WhatsApp). Lee el historial real del courier desde la API
// de Beeping, así funciona igual para MRW, Correos Express o futuros couriers.
// No muestra datos personales: solo tracking, courier y eventos del envío.

export const dynamic = 'force-dynamic'

export const metadata = {
    title: 'Aurea Lab — Seguimiento de tu pedido',
    robots: { index: false, follow: false },
}

const BEEPING_AUTH = 'Basic __RELLENAR__BEEPING_BASIC_AUTH__'
const BEEPING_API = 'https://api.gobeeping.com/api/v1/client'

// Los trackings de MRW llevan una letra I que en los emails parece un 1
// (04308I605536 vs 043081605536): probamos ambas variantes.
function candidatosTracking(raw) {
    const t = String(raw || '').trim().toUpperCase()
    const set = new Set([t])
    if (/^04308[1I]/.test(t)) {
        set.add(t.slice(0, 5) + 'I' + t.slice(6))
        set.add(t.slice(0, 5) + '1' + t.slice(6))
    }
    return [...set]
}

async function beepingGet(path) {
    const res = await fetch(`${BEEPING_API}${path}`, {
        headers: { Authorization: BEEPING_AUTH },
        cache: 'no-store',
    })
    if (!res.ok) return null
    return res.json()
}

async function buscarEnvio(tracking) {
    for (const cand of candidatosTracking(tracking)) {
        const data = await beepingGet(`/orders?search=${encodeURIComponent(cand)}`)
        const order = data?.data?.find(
            o => (o.shipment?.tracking_number || '').toUpperCase() === cand
        ) || data?.data?.[0]
        if (!order || !order.shipment?.tracking_number) continue
        const eventos = await beepingGet(`/orders/${order.id}/shipment-statuses`)
        return {
            tracking: order.shipment.tracking_number,
            courier: order.shipment.courier?.name || 'transportista',
            eventos: (Array.isArray(eventos) ? eventos : eventos?.data || [])
                .slice()
                .sort((a, b) => String(b.date_hour_status || '').localeCompare(String(a.date_hour_status || ''))),
        }
    }
    return null
}

function fmtFecha(s) {
    if (!s) return ''
    const d = new Date(String(s).replace(' ', 'T'))
    if (isNaN(d)) return s
    return d.toLocaleString('es-ES', {
        day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
    })
}

function iconoEvento(ev) {
    const desc = String(ev.status_description || '').toUpperCase()
    const sid = ev.shipment_status?.id
    if (sid === 5 || desc.includes('ENTREGADO')) return '✅'
    if (/(AUSENTE|FALLID|REHUSAD|INCORRECT|INCIDEN|DEVUEL|DEVOL|SINIESTR)/.test(desc)) return '⚠️'
    if (sid === 3 || desc.includes('REPARTO')) return '🚚'
    return '📦'
}

const S = {
    page: { minHeight: '100vh', background: '#f6f4f1', fontFamily: 'inherit', padding: '24px 16px', color: '#2b2b2b' },
    card: { maxWidth: 480, margin: '0 auto', background: '#fff', borderRadius: 16, boxShadow: '0 2px 16px rgba(0,0,0,.07)', overflow: 'hidden' },
    header: { background: '#1f1b16', color: '#f3e9d8', padding: '20px 24px' },
    body: { padding: '20px 24px 28px' },
    evento: { display: 'flex', gap: 12, padding: '10px 0', borderBottom: '1px solid #f0ece6', alignItems: 'baseline' },
}

export default async function SeguimientoPage({ params }) {
    const { tracking } = await params
    let envio = null
    try {
        envio = await buscarEnvio(tracking)
    } catch (e) {
        envio = null
    }

    const ultimo = envio?.eventos?.[0]

    return (
        <div style={S.page}>
            <div style={S.card}>
                <div style={S.header}>
                    <div style={{ fontSize: 13, letterSpacing: 2, opacity: 0.8 }}>AUREA LAB</div>
                    <div style={{ fontSize: 20, fontWeight: 600, marginTop: 4 }}>Seguimiento de tu pedido</div>
                </div>
                <div style={S.body}>
                    {!envio ? (
                        <>
                            <p style={{ fontSize: 15 }}>
                                No encontramos ningún envío con el número{' '}
                                <strong>{String(tracking || '').toUpperCase()}</strong>.
                            </p>
                            <p style={{ fontSize: 14, color: '#777' }}>
                                Puede que el envío aún no esté registrado. Si crees que es un
                                error, respóndenos por WhatsApp y lo miramos.
                            </p>
                        </>
                    ) : (
                        <>
                            <div style={{ fontSize: 13, color: '#999' }}>
                                Nº de envío <strong style={{ color: '#555' }}>{envio.tracking}</strong>
                                {' · '}{envio.courier}
                            </div>
                            {ultimo && (
                                <div style={{ margin: '14px 0 18px', padding: '14px 16px', background: '#faf7f2', borderRadius: 12, fontSize: 16 }}>
                                    {iconoEvento(ultimo)}{' '}
                                    <strong>{ultimo.status_description}</strong>
                                    <div style={{ fontSize: 13, color: '#999', marginTop: 2 }}>
                                        {fmtFecha(ultimo.date_hour_status)}
                                    </div>
                                </div>
                            )}
                            <div style={{ fontSize: 13, color: '#999', marginBottom: 6 }}>Historial</div>
                            {envio.eventos.map((ev, i) => (
                                <div key={i} style={{ ...S.evento, opacity: i === 0 ? 1 : 0.75 }}>
                                    <span>{iconoEvento(ev)}</span>
                                    <span style={{ flex: 1, fontSize: 14 }}>{ev.status_description}</span>
                                    <span style={{ fontSize: 12, color: '#aaa', whiteSpace: 'nowrap' }}>
                                        {fmtFecha(ev.date_hour_status)}
                                    </span>
                                </div>
                            ))}
                            <p style={{ fontSize: 13, color: '#999', marginTop: 18 }}>
                                Pedido contra reembolso: recuerda tener el efectivo preparado
                                para el repartidor. Cualquier duda, respóndenos por WhatsApp.
                            </p>
                        </>
                    )}
                </div>
            </div>
        </div>
    )
}
