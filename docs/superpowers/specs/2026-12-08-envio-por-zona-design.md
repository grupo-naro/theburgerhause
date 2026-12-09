# Envío por zona: lo carga la cajera al aprobar

**Fecha:** 2026-12-08 · **Tamaño:** cambio chico/mediano (diseño corto)

## Por qué

El precio del envío depende de la zona del cliente. Hoy el sistema suma un envío fijo (Ajustes → `delivery_fee`)
automáticamente, y eso no sirve. En el local lo manejan así: el cliente transfiere la comida, manda el comprobante por
WhatsApp, y el local le dice cuánto es el envío según la zona; el envío se paga **en efectivo al repartidor**.

## Qué cambia

**Cliente (checkout, carrito, seguimiento)**
- Un pedido delivery se crea con envío **sin definir** (no suma nada). El resumen muestra
  "Envío: a confirmar según la zona"; el total mostrado es el de los productos.
- Si paga por transferencia, se le pide transferir **solo los productos** y se le aclara que el envío se paga en
  efectivo al repartidor.
- Cuando la cajera aprueba, el seguimiento muestra el envío y el total final.

**Cajera (aprobar un delivery)**
- La tarjeta del pedido pendiente tiene un campo **obligatorio** "Precio del envío". Sin él no se puede aprobar
  (el servidor lo rechaza también). `$0` es válido (zona sin cargo): obligatorio = cargado, no "mayor que 0".
- Si es transferencia, además sigue haciendo falta "verifiqué la transferencia" (como hoy). La transferencia verificada
  cubre los productos; el envío queda a cobrar en efectivo.
- Mientras el pedido no salió (en preparación o listo), la cajera puede **corregir** el envío; eso reimprime el ticket de
  delivery actualizado en Mostrador (igual que los adicionales).
- Takeaway y ventas de mostrador: sin cambios (no tienen envío).

**Ticket del cadete, tablero de delivery y rendición**
- Efectivo a cobrar por pedido delivery:
  - pago en efectivo pendiente → el total (productos + envío), como hoy: "Efectivo: cobrar $total";
  - transferencia con envío > 0 → solo el envío: "Cobrar envío en efectivo: $X";
  - transferencia con envío $0 → nada.
- Ese mismo número alimenta el efectivo del grupo en camino, la barra de asignar y la rendición automática al marcar
  entregado (hoy se crea una rendición por el total del pedido en efectivo; con transferencia + envío se crea por el
  envío).
- La encargada **ve** el envío, no lo edita.

**Ajustes**
- El envío fijo deja de usarse y sale de la pantalla de Ajustes (el valor guardado queda en la base, ignorado).

## Fuera de alcance / sin cambios
- Pedidos ya existentes: conservan su envío y su total.
- No hay tabla de zonas ni precios sugeridos: la cajera escribe el monto.
- La encargada no edita el envío.

## Enfoques considerados
1. **Elegido: la cajera carga el envío como requisito para aprobar.** El ticket de delivery sale al aprobar, así que
   el monto ya está cuando se imprime; la cajera es quien cobra/verifica.
2. La encargada lo carga en preparación junto con la tanda: descartado por el usuario; además el ticket del cadete ya
   habría salido con el monto viejo.
3. Dejar salir pedidos sin envío ("a confirmar" en el ticket): descartado; el cadete tiene que saber cuánto cobrar.

## Decisiones del builder
- Cómo se representa "sin definir" en la base (p. ej. `delivery_fee` nullable o una marca aparte) y cómo se migra.
- Dónde vive el campo de corrección en la pantalla de la cajera.
- Textos exactos fuera de los citados arriba.
