'use client'

// Contexto global para filtros del header (fechas + producto)
import { createContext, useContext } from 'react'

const FilterContext = createContext({
    fechaInicio: '',
    fechaFin: '',
    productoId: '',
})

const FilterUpdateContext = createContext(null)

export const FilterProvider = FilterContext.Provider
export const FilterUpdateProvider = FilterUpdateContext.Provider

export function useFilters() {
    return useContext(FilterContext)
}

export function useFilterUpdate() {
    return useContext(FilterUpdateContext)
}
