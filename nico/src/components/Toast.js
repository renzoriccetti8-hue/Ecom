'use client'

// Sistema de notificaciones toast para feedback visual al usuario
import { createContext, useContext, useState, useCallback } from 'react'

const ToastContext = createContext(null)

// Hook para usar toasts desde cualquier componente
export function useToast() {
    const context = useContext(ToastContext)
    if (!context) {
        throw new Error('useToast debe usarse dentro de ToastProvider')
    }
    return context
}

// Proveedor global de toasts - envolver la app con este componente
export function ToastProvider({ children }) {
    const [toasts, setToasts] = useState([])

    // Añadir un nuevo toast
    const addToast = useCallback((message, type = 'success') => {
        const id = Date.now()
        setToasts(prev => [...prev, { id, message, type, exiting: false }])

        // Auto-cerrar después de 3 segundos
        setTimeout(() => {
            setToasts(prev =>
                prev.map(t => (t.id === id ? { ...t, exiting: true } : t))
            )
            // Eliminar del DOM tras la animación
            setTimeout(() => {
                setToasts(prev => prev.filter(t => t.id !== id))
            }, 300)
        }, 3000)
    }, [])

    // Atajos para cada tipo de toast
    const toast = useCallback({
        success: (msg) => addToast(msg, 'success'),
        error: (msg) => addToast(msg, 'error'),
        info: (msg) => addToast(msg, 'info'),
    }, [addToast])

    // Iconos SVG para cada tipo
    const icons = {
        success: (
            <svg className="w-5 h-5 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
        ),
        error: (
            <svg className="w-5 h-5 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
        ),
        info: (
            <svg className="w-5 h-5 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
        ),
    }

    return (
        <ToastContext.Provider value={toast}>
            {children}
            {/* Contenedor de toasts - esquina superior derecha */}
            <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2">
                {toasts.map(t => (
                    <div
                        key={t.id}
                        className="flex items-center gap-3 px-4 py-3 rounded-xl min-w-[300px]"
                        style={{
                            backgroundColor: 'var(--bg-card)',
                            border: '1px solid var(--glass-border)',
                            backdropFilter: 'blur(20px)',
                            WebkitBackdropFilter: 'blur(20px)',
                            boxShadow: t.type === 'success'
                                ? '0 4px 24px rgba(16,185,129,0.15), 0 0 0 1px rgba(255,255,255,0.05)'
                                : t.type === 'error'
                                    ? '0 4px 24px rgba(239,68,68,0.15), 0 0 0 1px rgba(255,255,255,0.05)'
                                    : '0 4px 24px rgba(59,130,246,0.15), 0 0 0 1px rgba(255,255,255,0.05)',
                            animation: t.exiting
                                ? 'toastSlideOut 0.3s ease forwards'
                                : 'toastSlideIn 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                        }}
                    >
                        {icons[t.type]}
                        <span className="text-sm flex-1" style={{ color: 'var(--text-primary)' }}>{t.message}</span>
                    </div>
                ))}
            </div>
        </ToastContext.Provider>
    )
}
