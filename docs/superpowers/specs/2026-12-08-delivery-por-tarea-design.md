# Pedidos de delivery repartidos por tarea (cajera aprueba, encargada hace la logística) — diseño

Fecha: 2026-12-08 · Tamaño: proyecto mediano (regla de sectores, dos pantallas, impresión; sin cambios de base de datos).

## Intención

Así trabaja hoy el local: hay **tres cajeras y una encargada de delivery, y todas atienden el mostrador**. Las cajeras
gestionan tanto los pedidos del local como los de delivery que entran por la página. Una cajera imprime el pedido y
salen juntos el ticket de cocina y el de delivery, que van **pegados a la bolsa**. La encargada de delivery solo hace la
logística: anota el recorrido de cada cliente, se lo asigna a un cadete y le cobra cuando vuelve.

El sistema hoy reparte los pedidos **por tipo**: un pedido de delivery es entero de la PC de Delivery (aprobar,
modificar, Listo, tanda, cadete, rendición) y uno de retiro es entero de la PC de Mostrador. El dueño quiere que el
sistema siga el trabajo real, repartiendo **por tarea**:

- **Cajera** (PC de Mostrador): aprueba o rechaza los delivery, verifica transferencias, modifica antes de aprobar,
  suma adicionales y los imprime en **su** impresora.
- **Encargada de delivery** (PC de Delivery): solo logística (tanda, Listo, cadete, entregado y rendición automática).
  **Su PC no imprime nada.**

## Objetivos

1. Los pedidos web de delivery **por aprobar** aparecen, suenan y se aprueban o rechazan en la pantalla de la cajera
   (**Mostrador**), junto con los de retiro.
2. Al aprobar un delivery, la impresora de la cajera saca **cocina + cliente + delivery**, en ese orden. Los adicionales
   y la reimpresión del ticket de delivery también salen ahí.
3. La cajera puede **modificar** un delivery (antes de aprobar: quitar y agregar; en preparación: adicionales, incluida
   la verificación de la transferencia del adicional) y **cancelarlo**.
4. La encargada ya **no aprueba ni modifica**: su pantalla arranca en **En preparación**. Ahí pone la **tanda**, toca
   **Listo** y puede **cancelar**. Sigue con Listos / Despacho (asignar cadete o tanda), En camino (Entregado, No se pudo
   entregar), Recientes y Rendición, como hoy.
5. La PC de Delivery funciona **sin programa de impresión**: no muestra el indicador de impresora ni botones de reimprimir,
   y nada se encola para imprimir en ella.

## No-objetivos

- Que la encargada venda en la pantalla **Venta**. Si atiende el mostrador, el sistema no lo cubre (no se pidió).
- Cargar en el sistema los pedidos que toma la chica del chat (siguen como hoy).
- Cambiar los permisos del administrador y del encargado: siguen pudiendo todo en cualquier pantalla.
- Cambiar la rendición: sigue automática al tocar **Entregado**, y la pantalla Rendición queda para el historial y los
  faltantes.
- Imprimir la tanda en el ticket (se sigue anotando a mano).

## Anti-objetivos (sería un fracaso aunque funcione)

- Que la encargada pueda aprobar o modificar un pedido "por la puerta de atrás" (otra URL o una acción directa): la
  regla se aplica en el servidor, no solo escondiendo botones.
- Que un delivery aprobado por la cajera **no** saque el ticket de delivery (la bolsa sale sin dirección).
- Que una cajera pueda asignar cadetes, poner tandas o marcar Listo / Entregado en un delivery.
- Que algo intente imprimir en una PC de Delivery (quedaría "pendiente" para siempre y ensuciaría los avisos).

## Enfoques

1. **Reparto por tarea (elegido).** La regla central `sector.ts` deja de decir "el pedido es de tal sector" y pasa a
   decir "**esta tarea** de este pedido es de tal sector". Contenido y cobro (aprobar, rechazar, editar, adicionales,
   cancelar, reimprimir) son de Mostrador para cualquier tipo de pedido. La logística del delivery (tanda, Listo,
   cadete, En camino, Entregado, No se pudo entregar) es de Delivery. Una sola regla, que todas las acciones consultan
   igual, con tests sobre la tabla completa.
2. *Que la cajera entre también a la pantalla de Delivery.* Descartado: la cajera tendría que cambiar de pantalla y de
   estación todo el tiempo, y la impresión volvería a salir en las PCs de Delivery.
3. *Sacar los sectores y que todas hagan todo.* Descartado: se pierde el orden que pidió el dueño (la encargada podría
   aprobar, las cajeras asignar cadetes).

## Diseño

### La regla (núcleo)

En `src/lib/orders/sector.ts`, una función pura que dice qué sector hace cada tarea:

| Tarea | Retiro / venta de mostrador | Delivery |
| --- | --- | --- |
| Aprobar, rechazar | Mostrador | **Mostrador** |
| Editar antes de aprobar, sumar adicional, confirmar o cancelar adicional | Mostrador | **Mostrador** |
| Cancelar un pedido aprobado | Mostrador | **Mostrador y Delivery** |
| Reimprimir (cliente, cocina, delivery, adicional) | Mostrador | **Mostrador** |
| Listo | Mostrador | Delivery |
| Llamar / Para retirar, Entregado de retiro (con cobro) | Mostrador | — |
| Tanda, asignar cadete o tanda, En camino, Entregado, No se pudo entregar | — | Delivery |
| Rendición | — | Delivery |

- Admin y encargado siguen exentos (sector `null`).
- Cada acción de `src/lib/orders/*` (`approve-order`, `order-edit`, `addons`, `transition`, `dispatch`, `tanda`,
  `assign-tanda`, `reprint`) consulta la regla por **su** tarea en lugar de comparar con el sector del tipo de pedido. Un
  intento fuera de lugar sigue devolviendo `WRONG_SECTOR` antes de escribir nada.
- Las consultas de listas (`sectorScopeSql` y compañía) se separan por pantalla y columna: qué ve la cajera en
  pendientes, en su tablero y en recientes, y qué ve la encargada (ver abajo).

### Impresión

- `defaultPrintKinds` deja de depender del tipo de estación: un pedido web de delivery saca **cocina + cliente +
  delivery** en la estación que lo aprueba (ahora la de la cajera). Retiro y mostrador: cocina + cliente.
- Los adicionales ya se imprimen en la estación que aprobó el pedido (`order.stationId`), así que pasan solos a la
  impresora de la cajera. El ticket de delivery "TICKET ACTUALIZADO" también.
- La reimpresión se hace desde la cajera (Recientes y cuadro de impresión fallida) e incluye la opción **Ticket
  delivery** para los delivery.
- Nada se encola nunca para una estación de tipo Delivery. Si llegara a pasar, se rechaza en el servidor.

### Pantalla de la cajera (Mostrador → pantalla Mostrador)

- **Pendientes de aprobación**: retiro **y delivery**, con la misma tarjeta que hoy tiene la encargada (dirección,
  envío, **Editar pedido**, verificación de transferencia, **Aprobar** / **Aprobar y pagado**, **Rechazar**). El aviso
  (sonido, número rojo en el menú y título de la pestaña) cuenta los dos.
- **Tablero**: además de lo de hoy, los **delivery en preparación** aparecen marcados como **Delivery**, con
  **Agregar productos** y **Cancelar pedido**, pero **sin Listo**. Cuando la encargada los marca Listo, salen del
  tablero de la cajera.
- **Recientes**: incluye los delivery (para reimprimir).

### Pantalla de la encargada (Delivery → Gestión Delivery)

- Pestañas: **En preparación · Listos / Despacho · En camino · Recientes** (sin Por aprobar). Arranca en En preparación.
- **En preparación**: Tanda, **Listo** y **Cancelar pedido**. Sin Editar ni Agregar productos.
- **Recientes**: sin **Reimprimir**.
- Sin indicador de impresora ni cuadro de impresión fallida.
- No suena cuando entra un pedido web nuevo: ese aviso es de la cajera. Los pedidos aprobados le aparecen solos en
  En preparación.

### Otras piezas

- Encabezado del personal: el indicador de impresora y el refresco por latido de impresora no se muestran en
  estaciones de Delivery.
- `listFailedPrintJobs` en la pantalla de Delivery: no se consulta.
- Guías (`docs/guias/guia-cajera-mostrador.md`, `guia-encargada-delivery.md`, `primer-dia.md`, `uat-…`) y el manual en
  PDF: se actualizan al nuevo reparto.
- Operación: las PCs de Delivery ya no necesitan el programa de impresión. El soporte puede desinstalarlo
  (`docs/ops/print-agent-install.md`).

## Lo que decidió el dueño

- Enfoque 1 (reparto por tarea).
- La cajera aprueba, rechaza y modifica los delivery. La impresión (cocina, cliente y delivery) sale en la impresora de
  la cajera que aprueba.
- La encargada asigna la tanda, **marca Listo**, asigna el cadete y marca entregado, con la rendición automática.
- La PC de la encargada no imprime ningún ticket.

## Decisiones mías (a revisar)

- **Cancelar** un delivery aprobado pueden hacerlo las dos: la cajera porque habla con el cliente, la encargada porque
  maneja las entregas que fallan. Un pedido En camino se sigue cancelando primero con "No se pudo entregar".
- La encargada **no ve** los pedidos por aprobar y no tiene aviso sonoro de pedidos nuevos.
- En el tablero de la cajera, los delivery en preparación aparecen para poder sumar adicionales y cancelar, sin Listo.
- La encargada no vende en la pantalla Venta (no se pidió; sería otro cambio).
- Los **adicionales** se imprimen en la estación de la cajera que los agrega (si es una PC de Mostrador); si no, en la PC de
  Mostrador que aprobó el pedido. Esto también cambia los adicionales de retiro, que antes salían en la estación que aprobó.

## Para quien construye

- Escribir primero los tests de la tabla de tareas (unit) y después ajustar las acciones (los tests de integración de
  cada acción con `WRONG_SECTOR` ya existen y cambian de expectativa).
- e2e: el recorrido completo de un delivery (cliente pide → cajera aprueba e imprime 3 papeles en Mostrador →
  encargada pone tanda y marca Listo → asigna cadete → Entregado con rendición), más los rechazos cruzados (la
  encargada no puede aprobar ni editar; la cajera no puede asignar ni marcar Listo en un delivery).
- Los nombres internos, la forma de la función de la regla y cómo se separan las consultas quedan a criterio de quien
  construye, mientras se cumpla la tabla.
