'use client'

// Panel lateral deslizante (slide-in) reutilizable para formularios — dark mode compatible
import { useEffect } from 'react'

export default function SlidePanel({ isOpen, onClose, title, children }) {
    // Cerrar con tecla Escape
    useEffect(() => {
        const handleEscape = (e) => {
            if (e.key === 'Escape') onClose()
        }
        if (isOpen) {
            document.addEventListener('keydown', handleEscape)
            document.body.style.overflow = 'hidden'
        }
        return () => {
            document.removeEventListener('keydown', handleEscape)
            document.body.style.overflow = ''
        }
    }, [isOpen, onClose])

    if (!isOpen) return null

    return (
        <div className="fixed inset-0 z-50">
            {/* Overlay oscuro */}
            <div
                className="absolute inset-0 transition-opacity"
                style={{ backgroundColor: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)', WebkitBackdropFilter: 'blur(4px)', animation: 'fadeIn 0.2s ease' }}
                onClick={onClose}
            />

            {/* Panel lateral */}
            <div
                className="absolute right-0 top-0 h-full w-full max-w-lg flex flex-col"
                style={{
                    backgroundColor: 'var(--bg-card)',
                    backdropFilter: 'blur(24px)',
                    WebkitBackdropFilter: 'blur(24px)',
                    borderLeft: '1px solid var(--glass-border)',
                    boxShadow: '-8px 0 32px rgba(0,0,0,0.4)',
                    animation: 'slideIn 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                }}
            >
                {/* Cabecera del panel */}
                <div
                    className="flex items-center justify-between px-6 py-4"
                    style={{ borderBottom: '1px solid var(--glass-border)' }}
                >
                    <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>
                    <button
                        onClick={onClose}
                        className="p-1 rounded-md transition-colors"
                        style={{ color: 'var(--text-muted)' }}
                        onMouseEnter={e => {
                            e.currentTarget.style.color = 'var(--text-primary)'
                            e.currentTarget.style.backgroundColor = 'var(--bg-hover)'
                        }}
                        onMouseLeave={e => {
                            e.currentTarget.style.color = 'var(--text-muted)'
                            e.currentTarget.style.backgroundColor = 'transparent'
                        }}
                    >
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                {/* Contenido del panel (scrollable) */}
                <div className="flex-1 overflow-y-auto p-6">
                    {children}
                </div>
            </div>
        </div>
    )
}
