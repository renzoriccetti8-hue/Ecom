# Panel de incidencias

Cuántos pedidos con incidencia de MRW se recuperan y cuántos se pierden.

Panel en Claude (privado): https://claude.ai/artifact/FKgZwPTDRgWhEmSKejWtXC

## Qué enseña
- Incidencias recuperadas, perdidas y abiertas, y el porcentaje recuperado.
- Entre qué mínimo y qué máximo puede quedar la recuperación según acaben las abiertas.
- En qué punto están las abiertas y el motivo de MRW en las que no responden.
- La comparación entre los pedidos de dentro y de fuera del Semáforo.
- Los contra reembolso cobrados y sin cobrar, por fecha de pedido.

## Cómo se cuenta
- **Recuperada:** MRW marcó una incidencia y el pedido acabó entregado.
- **Perdida:** MRW marcó una incidencia y el pedido acabó devuelto o destruido.
- **Abierta:** todavía sin desenlace.
- **% recuperado:** recuperadas / (recuperadas + perdidas). Las abiertas no entran.

## Cómo funciona
`index.html` es la página de un panel de datos de Claude. No funciona abierta
suelta en el navegador: la abre el panel, que le pasa los datos y los colores.

Aquí solo está el código. **Este repositorio es público: no subas pedidos, cifras,
datos de clientes ni claves.** Los datos se guardan en el panel, con estos nombres:

| Conjunto | Columnas |
|---|---|
| `incidencias` | `situacion` (Recuperadas, Abiertas, Perdidas), `ambito` (En el Semáforo, Fuera del Semáforo), `pedidos`, `euros_aprox`, `corte` (AAAA-MM-DD HH:MM) |
| `abiertas` | `estado`, `ambito`, `pedidos` |
| `motivos` | `motivo`, `ambito`, `pedidos` |
| `cobros` | `Fecha del pedido`, `Pedidos enviados (total)`, `Pagados con tarjeta`, `Cobrados por MRW`, `Sin cobrar todavía` |

`cobros` se lee en directo de la hoja de conciliación. Los otros tres son una foto
con la fecha que marca `corte`: hay que volver a cargarlos para actualizarlos.
Los textos de `index.html` dicen «diciembre»: cámbialos si cargas otro mes.

## Cambiar el panel
Edita `index.html` y vuelve a publicarlo en el mismo panel de Claude. Cambiar el
archivo aquí no cambia el panel por sí solo.

## Pendiente
Leer los estados de los pedidos en Trakium para que las incidencias se actualicen
sin copiarlas a mano. El usuario y la contraseña van en el entorno de Claude,
nunca en este repositorio.
