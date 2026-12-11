'use client'

// Operaciones — Unifica Logística + Motor Predictivo + Gastos
import { useState } from 'react'
import dynamic from 'next/dynamic'
import ProveedoresPage from '../proveedores/page'
import PedidosProveedorPage from '../pedidos-proveedor/page'
import ProductosPage from '../productos/page'
import FulfillmentPage from '../fulfillment/page'
import KlarnaPage from '../klarna/page'
import BalearesPage from '../baleares/page'

const MotorPredictivoPage = dynamic(() => import('../motor-predictivo/page'), {
    loading: () => (
        <div className="flex items-center justify-center py-16">
            <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                <span>Cargando predicciones...</span>
            </div>
        </div>
    ),
})

const GastosPage = dynamic(() => import('../gastos/page'), {
    loading: () => (
        <div className="flex items-center justify-center py-16">
            <div className="flex items-center gap-3" style={{ color: 'var(--text-secondary)' }}>
                <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                <span>Cargando gastos...</span>
            </div>
        </div>
    ),
})

export default function ComprasPage() {
    const [tab, setTab] = useState('pedidos')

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
                    <h1 className="text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>Operaciones</h1>
                    <span style={{ fontSize: 9, fontWeight: 600, padding: '3px 8px', borderRadius: 4, background: 'var(--bg-hover)', color: 'var(--text-muted)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>Logística & Gestión</span>
                </div>
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Productos, proveedores, stock, fulfillment, predicciones y gastos operativos</p>
            </div>

            {/* Tabs */}
            <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
                <button onClick={() => setTab('pedidos')} style={tabStyle(tab === 'pedidos')}>
                    📋 Pedidos a Proveedor
                </button>
                <button onClick={() => setTab('proveedores')} style={tabStyle(tab === 'proveedores')}>
                    🏭 Proveedores
                </button>
                <button onClick={() => setTab('productos')} style={tabStyle(tab === 'productos')}>
                    📦 Productos
                </button>
                <button onClick={() => setTab('fulfillment')} style={tabStyle(tab === 'fulfillment')}>
                    🚚 Fulfillment
                </button>
                <button onClick={() => setTab('baleares')} style={tabStyle(tab === 'baleares')}>
                    🏝️ Baleares
                </button>
                <button onClick={() => setTab('klarna')} style={tabStyle(tab === 'klarna')}>
                    💳 Klarna
                </button>
                {/* Separador visual */}
                <div style={{ width: '1px', backgroundColor: 'var(--border-color)', margin: '0 4px', alignSelf: 'stretch' }} />
                <button onClick={() => setTab('predictivo')} style={tabStyle(tab === 'predictivo')}>
                    💡 Motor Predictivo
                </button>
                <button onClick={() => setTab('gastos')} style={tabStyle(tab === 'gastos')}>
                    💸 Gastos
                </button>
            </div>

            {/* Content */}
            {tab === 'pedidos' && <PedidosProveedorPage />}
            {tab === 'proveedores' && <ProveedoresPage />}
            {tab === 'productos' && <ProductosPage />}
            {tab === 'fulfillment' && <FulfillmentPage />}
            {tab === 'baleares' && <BalearesPage />}
            {tab === 'klarna' && <KlarnaPage />}
            {tab === 'predictivo' && <MotorPredictivoPage />}
            {tab === 'gastos' && <GastosPage />}
        </div>
    )
}
