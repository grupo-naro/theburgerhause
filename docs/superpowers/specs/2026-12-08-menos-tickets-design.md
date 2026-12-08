# Menos tickets: el del cliente va a cocina — diseño corto

Fecha: 2026-12-08 · Tamaño: cambio chico (regla de impresión, sin base de datos).

## Intención

Ahorrar papel. El ticket del **cliente** se pasa primero a la cocina y después va pegado en la bolsa, así que el ticket
de cocina aparte sobra.

## Qué cambia

- Al **aprobar** un pedido web o al **cobrar** una venta de mostrador:
  - Delivery web: **cliente + delivery**, en ese orden (el del cliente sale primero porque va directo a cocina).
  - Retiro web y venta de mostrador (Venta): **solo el del cliente**.
  - El ticket de **cocina** ya no sale automáticamente.
- **Adicionales**: siguen igual. Sale el papelito "ADICIONAL N" (solo lo agregado, para la cocina) y, en delivery, el
  ticket de delivery actualizado.
- **Reimprimir**: el menú no cambia; "Ticket cocina" queda como respaldo manual.

## No cambia

- Dónde se imprime (la PC de Mostrador que aprueba o cobra; las PCs de Delivery nunca imprimen).
- El contenido de cada ticket.
- La tele de `/pantalla` (solo números).

## Enfoques

1. **Cambiar la regla de qué tickets salen (elegido).** Un solo lugar (`defaultPrintKinds`) decide los tickets; se
   saca "kitchen" y se pone el del cliente antes que el de delivery.
2. *Seguir imprimiendo cocina pero más corto.* Descartado: no ahorra papel, que es el objetivo.
3. *Ticket de cliente con formato de cocina.* Descartado: el cliente recibiría un ticket feo y sin precios.

## Lo que decidió el dueño

- Delivery: 2 tickets (delivery y cliente). Mostrador: 1 ticket (cliente). El del cliente pasa por cocina.

## Decisiones mías (aprobadas en la conversación)

- Orden en delivery: primero cliente, después delivery.
- Adicionales sin cambios; "Ticket cocina" queda en Reimprimir.

## Para quien construye

- La impresión de cada ticket se encola en orden de id (el agente imprime por id): el orden lo fija `enqueuePrintJobs`.
- Actualizar los tests unitarios, de integración y e2e que esperan 3 tickets en delivery o 2 en mostrador, y los
  comentarios que dicen "kitchen first".
