# Envío por zona Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The delivery fee stops being a fixed automatic setting: the cashier types it (required) when approving a delivery order, may correct it while the order has not left, and the fee of a transfer order is collected in cash by the cadet.

**Architecture:** One additive column `orders.delivery_fee_set` (boolean, default true) marks whether the fee was decided; web delivery orders are born with `delivery_fee = 0, delivery_fee_set = false`, so every existing `subtotal + deliveryFee` sum keeps working. `approveOrder` takes the fee and writes it with the total; a new core `setDeliveryFee` corrects it and re-prints the delivery ticket. One pure function `cashDue` decides the cash a cadet collects per order and replaces the "cash & pending → total" rule on the board, the ticket, the cadet's en-route cash and the auto-settlement on delivery.

**Tech Stack:** Next.js 16.4.6 (read `node_modules/next/dist/docs/` before touching Next APIs), React 19, Drizzle + Postgres 16, zod, vitest (unit `pnpm test`, integration `pnpm vitest run -c vitest.int.config.mts`), Playwright (`pnpm e2e`, ~16 min, run alone; known flakes: `e2e/stock-sales.spec.ts:61`, `packages/print-agent/install/flow.test.ts`).

**Spec:** `docs/superpowers/specs/2026-12-08-envio-por-zona-design.md`

## Global Constraints

- Money is integer centavos everywhere in code/DB; the cashier types whole pesos (`pesos * 100`).
- Fee input: integer pesos `0 … 1.000.000` (cents `0 … 100_000_000`). `$0` is valid (zona sin cargo): required = entered, not "> 0".
- Migration must be additive only (deploy blocks `DROP `, `RENAME `, `SET NOT NULL` in new SQL, and rollback runs old code on the new schema): `ALTER TABLE "orders" ADD COLUMN "delivery_fee_set" boolean DEFAULT true NOT NULL;` Existing rows = decided.
- Copy (es-AR, exact):
  - checkout / cart / tracking before approval: `A confirmar según la zona`
  - transfer note to the customer (delivery): `El envío se paga en efectivo al repartidor.`
  - cashier field label: `Precio del envío ($)`; refusal when missing: `Cargá el precio del envío para aprobar`
  - approve hint when the fee is empty: `Cargá el precio del envío para aprobar`
  - delivery ticket, transfer with fee > 0: `Cobrar envío en efectivo: $X` (bold); cash pending stays `Efectivo: cobrar $total`
  - ticket / cards with a decided fee of 0: `Envío: sin cargo`
  - order event: `Envío: $X` / `Envío: $X (antes: $Y)`
- Only the cashier side (task `"content"` in `decideTask`) sets or corrects the fee; the delivery manager sees it, never edits it.
- Takeaway and counter sales: unchanged (`delivery_fee = 0`, `delivery_fee_set = true`).
- The settings key `delivery_fee` stays in the DB, unread; it leaves the Ajustes form and `CheckoutInfo`.

## Review Focus

1. **A transfer order approved with fee > 0, then delivered:** the auto-settlement must be for the fee only, and the transfer must not be counted as cash anywhere else (owed query, `inRouteCash`, en-route card). Task 4 tests it.
2. **Correcting the fee after an add-on:** the re-printed delivery ticket must keep the add-on items and the "TICKET ACTUALIZADO" header, and the total must be `subtotal + newFee` (not double-counting). Task 3 tests it.
3. **The approve race:** the cashier types the fee while another screen edits the pending order; `expectedTotal` still compares against the total before the fee, so the approval is refused as today. Task 2 tests it.
4. **Legacy orders** (`delivery_fee_set = true` with the old fixed fee) pending approval: the field comes prefilled with their fee and approving without changing it keeps it. Task 2 tests it.
5. **Tracking page before approval** for a transfer delivery: the amount to transfer is the products only, and the envío line says "A confirmar según la zona". Task 5 tests it.

---

### Task 1: Column, creation and the cash rule

**Files:**
- Modify: `src/db/schema.ts` (orders: `deliveryFeeSet: boolean("delivery_fee_set").notNull().default(true)` next to `deliveryFee`)
- Create: `src/db/migrations/0022_delivery_fee_set.sql` + meta via `pnpm db:generate` (rename the generated file to that name and fix `_journal.json` tag if drizzle names it differently); verify the SQL is the single ADD COLUMN from Global Constraints.
- Modify: `src/lib/orders/create-order.ts:107-140` (delivery: `deliveryFee: 0, deliveryFeeSet: false`; stop reading `getSettings().deliveryFee`)
- Modify: `src/lib/despacho/cash.ts` (add `cashDue`; `cashToCollect` sums `cashDue`)
- Test: `src/lib/despacho/cash.test.ts`, `src/lib/orders/create-order.int.test.ts` (or the existing create-order int test file)

**Interfaces:**
- Produces: `type CashDueOrder = { fulfillment: "delivery" | "takeaway"; paymentMethod: "cash" | "transfer"; paymentStatus: "pending" | "paid"; total: number; deliveryFee: number }` and `cashDue(o: CashDueOrder): number` in `src/lib/despacho/cash.ts`; `cashToCollect(orders: ReadonlyArray<CashDueOrder>): number` = Σ `cashDue`.
- Produces: `orders.deliveryFeeSet` column (Drizzle field `deliveryFeeSet`).

- [ ] **Step 1: failing unit tests** in `cash.test.ts`:
  - `cashDue` cash pending delivery `{total: 2_850_000, deliveryFee: 150_000}` → `2_850_000`
  - transfer (paid) delivery `{deliveryFee: 50_000}` → `50_000`; transfer delivery fee 0 → `0`
  - cash paid → `0`; takeaway transfer with `deliveryFee: 0` → `0`; takeaway cash pending → `total` (unchanged rule)
  - `cashToCollect([cash 1000 pending, transfer fee 500])` → `1500`
- [ ] **Step 2:** `pnpm vitest run src/lib/despacho/cash.test.ts` → FAIL (`cashDue` not exported).
- [ ] **Step 3:** implement `cashDue`: cash & pending → `total`; delivery & transfer → `deliveryFee`; else 0. `assertCents` on both numbers. Update existing `cashToCollect` callers' types (they already pass DTOs; add `fulfillment`/`deliveryFee` where TS asks — DispatchOrder gains them in Task 4, so here add `deliveryFee: number` to `DispatchOrder` in `src/lib/orders/dispatch-queries.ts` and fill it from `s.orders.deliveryFee`; `fulfillment` is already there).
- [ ] **Step 4: failing int test**: a web delivery order created through `createOrder` has `deliveryFee 0`, `deliveryFeeSet false`, `total === subtotal`, even when the setting `delivery_fee` is 150_000; a takeaway order has `deliveryFeeSet true`.
- [ ] **Step 5:** schema + migration + `createOrder` change; `pnpm db:migrate` against the dev DB; run the test → PASS.
- [ ] **Step 6:** `pnpm test` and `pnpm vitest run -c vitest.int.config.mts` → record failures that are expected from the creation change (tests asserting the fixed fee on new orders): fix them in this task by asserting `total === subtotal` / fee 0 at creation. Tests that approve delivery orders keep passing here (approval does not require the fee yet).
- [ ] **Step 7: commit** `feat(orders): web delivery orders are born with the fee undecided; cashDue rule`

### Task 2: The cashier sets the fee to approve; the tickets show it

**Files:**
- Modify: `src/lib/orders/approve-order.ts` (input `deliveryFee?: number`), `src/app/(staff)/caja/actions.ts:35,73-91` (schema `deliveryFee: z.number().int().min(0).max(100_000_000).optional()`, pass through)
- Modify: `src/lib/caja/approval.ts` (+ test), `src/components/caja/order-actions.tsx`, `src/components/caja/order-card.tsx` (Totals shows `A confirmar según la zona` when `!deliveryFeeSet`), `src/lib/orders/caja-queries.ts` (CajaOrder gains `deliveryFeeSet`)
- Modify: `src/domain/print-document.ts` (ticket endings use `cashDue`; PrintableOrder already carries the fee and the service type — add `fulfillment` only if `cashDue` needs it), `src/lib/orders/printable.ts`
- Modify: `src/test-support/dispatch.ts:22`, `e2e/helpers/despacho.ts:93` (pass `deliveryFee: 150_000` for delivery orders)
- Test: `src/lib/orders/approve-order.int.test.ts`, `src/lib/caja/approval.test.ts`, `src/domain/print-document.test.ts`

**Interfaces:**
- Consumes: `orders.deliveryFeeSet`, `cashDue` (Task 1).
- Produces: `ApproveOrderInput.deliveryFee?: number` (cents); `DELIVERY_FEE_REQUIRED_MESSAGE = "Cargá el precio del envío para aprobar"` exported from `approve-order.ts`; `approvalState({ paymentMethod, verified, busy, needsFee: boolean, feeValid: boolean })`.

- [ ] **Step 1: failing int tests** in `approve-order.int.test.ts`:
  - delivery order with `deliveryFeeSet false`, approve without `deliveryFee` → `{ ok:false, code:"VALIDATION", message: DELIVERY_FEE_REQUIRED_MESSAGE }`, order still `pendiente_aprobacion`, no print jobs.
  - approve with `deliveryFee: 50_000` → order `deliveryFee 50_000`, `deliveryFeeSet true`, `total = subtotal + 50_000`; the delivery job payload contains `Envío: $ 500` and `TOTAL:` with the new total.
  - `deliveryFee: 0` → ok, `deliveryFeeSet true`, delivery payload contains `Envío: sin cargo`.
  - `expectedTotal` equal to the total before the fee + `deliveryFee` → ok; `expectedTotal` stale (order edited meanwhile) → `INVALID_STATE` (Review Focus 3).
  - legacy order (`deliveryFeeSet true`, fee 150_000) approved without `deliveryFee` → ok, keeps 150_000; with `deliveryFee: 90_000` → overrides (Review Focus 4).
  - takeaway order with `deliveryFee: 50_000` → ignored (fee stays 0).
  - transfer delivery approved with fee 50_000: delivery payload contains `Cobrar envío en efectivo: $ 500` and `Pago: Transferencia (pagado)`; cash delivery: `Efectivo: cobrar` with the new total.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** core: after the sector + expectedTotal checks, for `fulfillment === "delivery"`: if `deliveryFee === undefined && !locked.deliveryFeeSet` → refuse; if defined → patch `{ deliveryFee, deliveryFeeSet: true, total: locked.subtotal + deliveryFee }` (read `subtotal`, `deliveryFeeSet` in the lock select) inside the same `transitionOrder` patch, before `loadPrintableOrder`. Ticket: `totalsBlocks` prints `Envío: sin cargo` for a delivery with fee 0, `Envío: $X` for > 0; `renderDeliveryTicket` uses `cashDue`: cash pending → `Efectivo: cobrar $total` (unchanged), transfer & fee > 0 → payment line then `Cobrar envío en efectivo: $X` bold.
- [ ] **Step 4:** run → PASS. Unit `print-document.test.ts`: cases for the three ticket endings.
- [ ] **Step 5: UI.** `approvalState` tests first: delivery with empty/invalid fee → `enabled:false`, hint `Cargá el precio del envío para aprobar` (takes precedence over the transfer hint); valid fee + transfer not verified → transfer hint; valid fee + cash → enabled. Then `OrderActions` gets `needsFee` + a numeric input (`inputMode="numeric"`, label `Precio del envío ($)`, `data-testid="delivery-fee"`, 48 px tall, prefilled with `order.deliveryFee / 100` when `deliveryFeeSet`), the transfer checkbox text shows the products total (`order.total` before the fee), and `onApprove(verified, feeCents)`. `order-card.tsx` sends `deliveryFee` for delivery orders. Parse pesos with a small pure `parseFeePesos(text): number | null` (digits only, 0…1.000.000) in `src/lib/caja/approval.ts`, unit-tested (`"500"`→50_000, `""`→null, `"5.5"`→null, `"1000001"`→null, `" 0 "`→0).
- [ ] **Step 6:** test-support + e2e helper pass `deliveryFee: 150_000` for delivery. Run unit + integration suites; fix tests that approved delivery orders without a fee by passing one (keep their expected totals: they used 150_000 from settings).
- [ ] **Step 7: commit** `feat(caja): the cashier types the delivery fee to approve; tickets show it and what the cadet collects`

### Task 3: Correcting the fee while the order has not left

**Files:**
- Create: `src/lib/orders/delivery-fee.ts` (+ `delivery-fee.int.test.ts`)
- Modify: `src/lib/orders/print-jobs.ts` (export `enqueueUpdatedDeliveryTicket(tx, { orderId, stationId })`; `renderDeliveryTicket`'s `updated` accepts `addonSeqs: []` and still prints the `TICKET ACTUALIZADO - reemplaza al anterior` header)
- Modify: `src/app/(staff)/despacho/actions.ts` (`setDeliveryFeeAction(_prev, formData)` with `orderId`, `feePesos`; roles = those that may edit content: cajera, encargado, admin — reuse the roles list `addOrderAddon`'s action uses), `src/components/despacho/preparing-card.tsx` (a `DeliveryFeeField` beside `TandaField`, editable when `canAddProducts && delivery`, read-only text otherwise: `Envío: $X` / `Envío: sin cargo`)
- Modify: `src/lib/orders/addons.ts` (export the existing `addonPrintStation` logic or move it to `print-jobs.ts` as `printStationFor(tx, acting, orderStation)` and use it from both)

**Interfaces:**
- Consumes: Task 2's ticket rules; `decideTask(sector, "content", fulfillment)`.
- Produces: `setDeliveryFee(db, { orderId: number; userId: number; sector: Sector | null; stationId: number | null; fee: number }): Promise<OrderResult<{ orderId: number; deliveryFee: number; total: number; printJobIds: number[] }>>`.

- [ ] **Step 1: failing int tests** (`delivery-fee.int.test.ts`):
  - en_preparacion delivery fee 50_000 → set 80_000: order `deliveryFee 80_000`, `total = subtotal + 80_000`, event note `Envío: $ 800 (antes: $ 500)`, ONE new `delivery` job at the Mostrador station whose payload has `TICKET ACTUALIZADO` and `TOTAL:` with the new total; notify "updated".
  - after a confirmed add-on (Review Focus 2): the re-printed ticket lists the add-on items, header includes `(incluye ADICIONAL 1)`, total = subtotal (with add-on) + new fee.
  - same value → ok no-op (no event, no job).
  - delivery-manager sector → `WRONG_SECTOR`; takeaway → `VALIDATION`; `en_camino` → `INVALID_STATE` ("El envío solo se puede cambiar mientras el pedido está en preparación o listo para despacho."); fee `-1` or `100_000_001` → `VALIDATION`.
  - acting station is a Delivery station and the order's station is Mostrador → the job goes to the order's Mostrador station.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement (lock row, sector, fulfillment, status in `["en_preparacion","listo_despacho"]`, update fee/set/total, event, ticket, notify; pattern of `setOrderTanda`). **Step 4:** run → PASS.
- [ ] **Step 5: UI + action**: the field is a small form like `TandaField` (`useActionState`), shows the server message on refusal; unit-test the pesos parsing reuse (`parseFeePesos` from Task 2).
- [ ] **Step 6:** unit + integration suites green. **Step 7: commit** `feat(delivery): the cashier corrects the delivery fee before the order leaves; the delivery ticket is re-printed`

### Task 4: Cash on the delivery board, en route and the auto-settlement

**Files:**
- Modify: `src/lib/orders/dispatch-queries.ts:205-245` (en-route `cashPending` = Σ `cashDue`), `src/lib/orders/dispatch.ts:200-235` (markDelivered) and `:388-396` (assign `cashToCollect` = Σ `cashDue`, select `fulfillment`/`deliveryFee`), `src/lib/settlements/queries.ts:106` (`inRouteCash` adds transfer delivery fees en route) and the cadet detail `inRoute` rows (add `deliveryFee`, `fulfillment`)
- Modify: `src/components/despacho/en-route-card.tsx:83` (`hasCash` = some `cashDue > 0`), `src/components/despacho/card-parts.tsx` (`PaymentBadge`: transfer with fee > 0 adds a second chip `Envío en efectivo $X`), `delivery-ready-card.tsx` / `preparing-card.tsx` show `Envío: $X` or `A confirmar` read-only for the delivery manager
- Test: `src/lib/orders/dispatch.int.test.ts`, `dispatch-assign.int.test.ts`, `dispatch-queries.int.test.ts`, `src/lib/settlements/queries.int.test.ts`

**Interfaces:**
- Consumes: `cashDue` (Task 1), `DispatchOrder.deliveryFee` (Task 1).

- [ ] **Step 1: failing int tests:**
  - transfer delivery, fee 50_000, assigned + delivered → one settlement `amount 50_000, receivedAmount 50_000`, settlement_orders amount 50_000, paymentStatus stays `paid`; event `Rendición #N`.
  - transfer delivery fee 0 delivered → no settlement.
  - cash delivery fee 50_000 delivered → settlement for the whole total (unchanged).
  - `assignCadet` with one cash order (total T) and one transfer fee 50_000 → `cashToCollect = T + 50_000`.
  - board en-route group `cashPending` includes the transfer fee; `settlements` cadet summary `inRouteCash` too; the owed query (`entregado & cash & pending`) is unchanged (Review Focus 1).
- [ ] **Step 2:** run → FAIL. **Step 3:** implement: in `markDelivered` replace `cadetCash(o)` by `due = cashDue(o)` computed from the locked row (select `deliveryFee`); the paymentStatus patch stays cash-only; the settlement `after` runs when `due > 0 && o.cadetId !== null && o.fulfillment === "delivery"` with `amount: due`. **Step 4:** PASS.
- [ ] **Step 5:** UI changes; unit tests for any new pure helper. **Step 6:** suites green. **Step 7: commit** `feat(delivery): the cadet collects the delivery fee of transfer orders in cash; settlements follow`

### Task 5: Customer side and Ajustes

**Files:**
- Modify: `src/lib/checkout/preview.ts` (+ test: `checkoutPreview(lines, index, fulfillment)` → `{ subtotal, total: subtotal, feePending: fulfillment === "delivery" }`), `src/components/checkout/use-checkout.ts`, `checkout-content.tsx`, `summary-panel.tsx` (envío row `A confirmar según la zona`), `src/components/cart/cart-summary.tsx:42` (`El envío se confirma según la zona.`)
- Modify: `src/lib/settings/checkout-info.ts` (drop `deliveryFee`), `src/lib/settings/schemas.ts`, `form-data.ts`, `admin.ts`, `src/app/(admin)/admin/ajustes/_components/settings-form.tsx` + `page.tsx` (remove the fee field; the section keeps its other fields; heading `Pedidos`)
- Modify: `src/lib/orders/tracking.ts` (DTO gains `deliveryFeeSet`), `src/components/tracking/order-summary.tsx:54-56` (`A confirmar según la zona` when not set, `Gratis` when 0, amount otherwise), `src/components/tracking/payment-block.tsx` (transfer + delivery: `El envío se paga en efectivo al repartidor.` under the transfer instruction)
- Test: `preview.test.ts`, `tracking.int.test.ts`, `src/lib/settings/*.test.ts`, `checkout-info.int.test.ts`

- [ ] **Step 1: failing tests:** preview (delivery: `total === subtotal`, `feePending true`; takeaway: `feePending false`); tracking DTO of a fresh web delivery order `deliveryFeeSet false`, after approval with fee 50_000 `true` and total includes it; settings schema accepts a form without `deliveryFeePesos`; `CheckoutInfo` has no `deliveryFee`.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS. **Step 5:** `pnpm test`, integration suite, `pnpm lint`, `pnpm tsc --noEmit -p .` green.
- [ ] **Step 6: commit** `feat(store): the customer sees "Envío: a confirmar según la zona"; the fixed fee leaves Ajustes`

### Task 6: End-to-end

**Files:** e2e specs that approve delivery orders through the UI or assert totals with the fixed fee (grep `approve`, `Envío`, `deliveryFee`, `currentSettings` in `e2e/`), `e2e/journey-delivery.spec.ts`, `e2e/caja*.spec.ts`, `e2e/store-checkout*.spec.ts`, `e2e/store-tracking*.spec.ts`, `e2e/admin*ajustes*`.

- [ ] **Step 1:** update the journey: the customer sees `A confirmar según la zona` at checkout and on tracking, transfers the products total; the cashier types `500` in `delivery-fee`, ticks the transfer, approves; the delivery ticket shows `Envío: $ 500`, `Cobrar envío en efectivo: $ 500`; the delivery manager's en-route cash shows `$ 500`; delivered → settlement of `$ 500`. Add: the cashier corrects the fee on the preparing card and one updated delivery ticket prints.
- [ ] **Step 2:** every other UI approval of a delivery order types a fee first; checkout/tracking specs expect the new copy; Ajustes spec no longer fills the fee.
- [ ] **Step 3:** full `pnpm e2e` alone → all green except known flakes, re-run alone. `pnpm lint`.
- [ ] **Step 4: commit** `test(e2e): delivery fee typed by the cashier, collected in cash on transfer orders`
