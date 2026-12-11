'use client'

// Rendimiento — Fusiona Facturación (P&L) + Ads & Performance en una sola sección
import { useState } from 'react'
import dynamic from 'next/dynamic'

const FacturacionPage = dynamic(() => import('../facturacion/page'), {
    loading: () => (
        <div className="flex items-center justify-center py-16">
            <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                <span>Cargando P&L...</span>
            </div>
        </div>
    ),
})

const AdsPerformancePage = dynamic(() => import('../ads-performance/page'), {
    loading: () => (
        <div className="flex items-center justify-center py-16">
            <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                <span>Cargando Ads...</span>
            </div>
        </div>
    ),
})

export default function RendimientoPage() {
    const [tab, setTab] = useState('pnl')

    const tabStyle = (active) => ({
        fontSize: 12, fontWeight: 600, padding: '7px 14px', borderRadius: 8, border: '1px solid',
        cursor: 'pointer', transition: 'all 0.2s',
        borderColor: active ? 'var(--color-info)' : 'var(--border-color)',
        background: active ? 'rgba(59,130,246,0.1)' : 'var(--bg-card)',
        color: active ? 'var(--color-info)' : 'var(--text-muted)',
    })

    return (
        <div>
            {/* Header */}
            <div className="mb-5">
                <div className="flex items-center gap-3 mb-1">
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Rendimiento</h1>
                    <span style={{ fontSize: 9, fontWeight: 600, padding: '3px 8px', borderRadius: 4, background: 'var(--bg-hover)', color: 'var(--text-muted)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>P&L + Ads</span>
                </div>
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Facturación, costes, beneficio y rendimiento de campañas</p>
            </div>

            {/* Tabs */}
            <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
                <button onClick={() => setTab('pnl')} style={tabStyle(tab === 'pnl')}>
                    💰 P&L / Facturación
                </button>
                <button onClick={() => setTab('ads')} style={tabStyle(tab === 'ads')}>
                    📣 Ads & Performance
                </button>
            </div>

            {/* Content */}
            {tab === 'pnl' && <FacturacionPage />}
            {tab === 'ads' && <AdsPerformancePage />}
        </div>
    )
}
