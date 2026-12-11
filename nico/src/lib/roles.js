// Configuración de roles y permisos de acceso
// ─────────────────────────────────────────────
// Roles disponibles:
//   - admin: acceso completo a todo el dashboard
//   - atc:   acceso limitado a las páginas de atención al cliente

// Rutas permitidas por rol
const ROLE_PERMISSIONS = {
    admin: {
        label: 'Administrador',
        // null = acceso a todo
        allowedRoutes: ['/semaforo'],
        defaultRoute: '/semaforo',
    },
    atc: {
        label: 'Atención al Cliente',
        // Solo estas rutas (y sus sub-rutas)
        allowedRoutes: ['/semaforo'],
        defaultRoute: '/semaforo',
    },
}

// Rol por defecto si el usuario no tiene uno asignado (backwards compatible)
const DEFAULT_ROLE = 'admin'

/**
 * Obtener la configuración de un rol
 * @param {string} role - Nombre del rol
 * @returns {object} Configuración del rol
 */
export function getRoleConfig(role) {
    return ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS[DEFAULT_ROLE]
}

/**
 * Comprobar si un rol tiene acceso a una ruta
 * @param {string} role - Nombre del rol
 * @param {string} pathname - Ruta a comprobar
 * @returns {boolean}
 */
export function canAccessRoute(role, pathname) {
    const config = getRoleConfig(role)
    // Si allowedRoutes es null, acceso total
    if (config.allowedRoutes === null) return true
    // Comprobar si la ruta coincide con alguna permitida
    return config.allowedRoutes.some(
        route => pathname === route || pathname.startsWith(route + '/')
    )
}

/**
 * Obtener la ruta por defecto para un rol
 * @param {string} role
 * @returns {string}
 */
export function getDefaultRoute(role) {
    return getRoleConfig(role).defaultRoute
}

/**
 * Obtener los items de menú permitidos para un rol
 * @param {string} role
 * @param {Array} menuItems - Array de items del menú [{href, label, icon}]
 * @returns {Array} Items filtrados
 */
export function filterMenuItems(role, menuItems) {
    const config = getRoleConfig(role)
    if (config.allowedRoutes === null) return menuItems
    return menuItems.filter(item =>
        config.allowedRoutes.some(
            route => item.href === route || item.href.startsWith(route + '/')
        )
    )
}

export { ROLE_PERMISSIONS, DEFAULT_ROLE }
