'use client'

// ProductSelector — Dropdown custom con bolitas de color por producto
// Reemplaza <select> nativos que no soportan elementos custom
import { useState, useRef, useEffect } from 'react'

export default function ProductSelector({ productos = [], value = '', onChange, showAll = true, size = 'sm' }) {
    const [open, setOpen] = useState(false)
    const ref = useRef(null)

    // Cerrar al hacer click fuera
    useEffect(() => {
        const handler = (e) => {
            if (ref.current && !ref.current.contains(e.target)) setOpen(false)
        }
        document.addEventListener('mousedown', handler)
        return () => document.removeEventListener('mousedown', handler)
    }, [])

    const selected = productos.find(p => p.id === value)
    const label = selected ? selected.nombre : 'Todos los productos'
    const dotColor = selected?.color || null

    const sizes = {
        sm: { fontSize: 12, padding: '5px 10px', dot: 6, dropPad: '6px 10px' },
        md: { fontSize: 13, padding: '7px 12px', dot: 8, dropPad: '8px 12px' },
    }
    const s = sizes[size] || sizes.sm

    return (
        <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
            {/* Trigger */}
            <button
                onClick={() => setOpen(!open)}
                style={{
                    display: 'flex', alignItems: 'center', gap: 6,
                    padding: s.padding, fontSize: s.fontSize,
                    fontWeight: 500, cursor: 'pointer',
                    backgroundColor: 'var(--bg-input)',
                    border: `1px solid ${open ? 'rgba(59,130,246,0.4)' : 'var(--border-color)'}`,
                    borderRadius: 8, color: 'var(--text-secondary)',
                    transition: 'border-color 0.15s',
                    whiteSpace: 'nowrap',
                }}
            >
                {dotColor && (
                    <span style={{
                        width: s.dot, height: s.dot, borderRadius: '50%',
                        backgroundColor: dotColor, display: 'inline-block', flexShrink: 0,
                    }} />
                )}
                {!dotColor && value === '' && (
                    <span style={{ fontSize: s.fontSize - 1, opacity: 0.6 }}>📊</span>
                )}
                <span>{label}</span>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    style={{ opacity: 0.5, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                </svg>
            </button>

            {/* Dropdown */}
            {open && (
                <div style={{
                    position: 'absolute', top: '100%', left: 0, marginTop: 4,
                    minWidth: '100%', width: 'max-content',
                    backgroundColor: 'var(--bg-dropdown)',
                    border: '1px solid var(--glass-border)',
                    borderRadius: 10, overflow: 'hidden',
                    backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.06)',
                    zIndex: 50,
                }}>
                    {/* Opción "Todos" */}
                    {showAll && (
                        <button
                            onClick={() => { onChange(''); setOpen(false) }}
                            style={{
                                display: 'flex', alignItems: 'center', gap: 8, width: '100%',
                                padding: s.dropPad, fontSize: s.fontSize, border: 'none',
                                cursor: 'pointer', textAlign: 'left',
                                backgroundColor: value === '' ? 'var(--bg-hover)' : 'transparent',
                                color: value === '' ? 'var(--color-primary)' : 'var(--text-secondary)',
                                transition: 'background-color 0.1s',
                            }}
                            onMouseEnter={e => { if (value !== '') e.currentTarget.style.backgroundColor = 'var(--bg-hover)' }}
                            onMouseLeave={e => { if (value !== '') e.currentTarget.style.backgroundColor = 'transparent' }}
                        >
                            {value === '' && (
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                </svg>
                            )}
                            <span style={{ fontWeight: value === '' ? 600 : 400 }}>Todos los productos</span>
                        </button>
                    )}

                    {/* Productos */}
                    {productos.map(p => (
                        <button
                            key={p.id}
                            onClick={() => { onChange(p.id); setOpen(false) }}
                            style={{
                                display: 'flex', alignItems: 'center', gap: 8, width: '100%',
                                padding: s.dropPad, fontSize: s.fontSize, border: 'none',
                                cursor: 'pointer', textAlign: 'left',
                                backgroundColor: value === p.id ? 'var(--bg-hover)' : 'transparent',
                                color: value === p.id ? 'var(--text-primary)' : 'var(--text-secondary)',
                                transition: 'background-color 0.1s',
                            }}
                            onMouseEnter={e => { if (value !== p.id) e.currentTarget.style.backgroundColor = 'var(--bg-hover)' }}
                            onMouseLeave={e => { if (value !== p.id) e.currentTarget.style.backgroundColor = 'transparent' }}
                        >
                            <span style={{
                                width: s.dot, height: s.dot, borderRadius: '50%',
                                backgroundColor: p.color || '#8b5cf6',
                                display: 'inline-block', flexShrink: 0,
                            }} />
                            <span style={{ fontWeight: value === p.id ? 600 : 400 }}>{p.nombre}</span>
                            {value === p.id && (
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" style={{ marginLeft: 'auto' }}>
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                </svg>
                            )}
                        </button>
                    ))}
                </div>
            )}
        </div>
    )
}
