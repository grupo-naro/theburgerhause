# Delivery por tarea (cajera aprueba, encargada hace la logística) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Delivery web orders are approved, edited, extended and printed at the Mostrador station (cajera), while the Delivery station (encargada) only does logistics (tanda, Listo, cadete, En camino, Entregado/No se pudo entregar) and never prints.

**Architecture:** The sector rule in `src/lib/orders/sector.ts` changes from "the order belongs to a sector" to "this task of this order belongs to a sector(s)" (`decideTask`). Every core action asks for its own task. Printing stops depending on the station kind and refuses Delivery-kind stations. The list queries get per-screen scopes and the two workspace UIs drop the controls the role no longer owns.

**Tech Stack:** Next.js 16.4.6 (read `node_modules/next/dist/docs/` before touching app code), React 19, Drizzle ORM, Postgres 16, zod, vitest (unit + `vitest.int.config.mts`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-delivery-por-tarea-design.md`

## Global Constraints

- No database migrations; no schema changes.
- Admin and encargado stay exempt from the sector rule (sector `null`) — but nothing ever prints at a Delivery-kind station, not even for them.
- A refused task returns `WRONG_SECTOR` with `WRONG_SECTOR_MESSAGE` ("Este pedido es de otro sector: lo gestiona la otra estación.") **before any write**.
- All UI copy in es-AR Spanish, using the spec's words: "Por aprobar", "En preparación", "Listos / Despacho", "En camino", "Recientes", "Agregar productos", "Cancelar pedido", "Listo", "Delivery".
- Never run e2e and integration suites at the same time (shared Postgres on 15435).
- Security surface doc must stay in sync: run `UPDATE_SURFACE_DOC=1 pnpm test:security` if `src/lib/security/surface.ts` changes.
- Commit after each task; do not push or tag.

## Review Focus

1. **Orders approved at a Delivery station before the deploy** (still `en_preparacion`, `orders.station_id` = a Delivery PC): adding an add-on must not enqueue at that Delivery station — it prints at the acting cajera's station instead. Test in Task 2.
2. **Admin/encargado logged in at a Delivery station pressing Aprobar or Reimprimir** (via direct action call): refused with a clear message, nothing enqueued. Test in Task 2.
3. **Encargada calls the approve / edit / add-on / reprint server actions directly** (back door): `WRONG_SECTOR`, no write. Test in Task 1 (integration, one per action).
4. **Cajera calls Listo / tanda / assign / En camino / Entregado on a delivery order directly**: `WRONG_SECTOR`. Test in Task 1.
5. **Cajera's new-order alert and menu badge** must count delivery pending orders (otherwise a delivery order sits unseen because the encargada no longer gets the sound). Test in Task 4 (e2e).

---

### Task 1: Task-based sector rule in the core actions

**Files:**
- Modify: `src/lib/orders/sector.ts`
- Modify: `src/lib/orders/transition.ts` (`TransitionInput` gains `task`)
- Modify: `src/lib/orders/approve-order.ts`, `reject-order.ts`, `cancel-order.ts`, `order-edit.ts`, `addons.ts` (3 call sites), `reprint.ts` (2), `dispatch.ts` (`move` + `assignCadetInTx`), `tanda.ts`, `assign-tanda.ts`
- Test: `src/lib/orders/sector.test.ts`, and the `WRONG_SECTOR` cases in `approve-order.int.test.ts`, `reject-order.int.test.ts`, `cancel-order.int.test.ts`, `order-edit.int.test.ts`, `addons.int.test.ts`, `reprint.int.test.ts`, `dispatch.int.test.ts`, `tanda.int.test.ts`, `assign-tanda.int.test.ts`, `sector.int.test.ts`

**Interfaces:**
- Produces (in `sector.ts`):
  - `export type OrderTask = "content" | "cancel" | "logistics";`
  - `export function sectorsForTask(task: OrderTask, fulfillment: Fulfillment): Sector[]` — content → `["mostrador"]`; cancel → takeaway `["mostrador"]`, delivery `["mostrador","delivery"]`; logistics → `[sectorOfFulfillment(fulfillment)]`.
  - `export function decideTask(actor: Sector | null | undefined, task: OrderTask, fulfillment: Fulfillment): SectorDecision` — null/undefined actor always ok.
  - `isWrongSector` and `decideSector` are removed once no caller remains (`sectorOfFulfillment`, `actorSectorFor`, `stationAllowedForRole` stay).
- Produces (in `transition.ts`): `TransitionInput.task: OrderTask` (required).
- Task per action: approve, reject, order-edit, all add-on actions, reprint (order + addon) → `"content"`; cancel-order → `"cancel"`; dispatch `move` (markReady, markPickup, markDelivered, returnToDispatch), `assignCadetInTx`/en_camino, tanda, assign-tanda → `"logistics"`.

- [ ] **Step 1: Write the failing unit tests** in `sector.test.ts` — replace the `decideSector`/`isWrongSector` blocks with a table test:

```ts
describe("decideTask", () => {
  const cases: [Sector, OrderTask, Fulfillment, boolean][] = [
    ["mostrador", "content", "delivery", true],
    ["delivery", "content", "delivery", false],
    ["mostrador", "content", "takeaway", true],
    ["delivery", "content", "takeaway", false],
    ["mostrador", "cancel", "delivery", true],
    ["delivery", "cancel", "delivery", true],
    ["delivery", "cancel", "takeaway", false],
    ["mostrador", "logistics", "delivery", false],
    ["delivery", "logistics", "delivery", true],
    ["mostrador", "logistics", "takeaway", true],
    ["delivery", "logistics", "takeaway", false],
  ];
  it.each(cases)("%s doing %s on %s -> ok=%s", (actor, task, f, ok) => {
    expect(decideTask(actor, task, f).ok).toBe(ok);
  });
  it("managers (null) may do every task", () => {
    for (const t of ["content", "cancel", "logistics"] as const) expect(decideTask(null, t, "delivery")).toEqual({ ok: true });
  });
  it("refusal carries WRONG_SECTOR_MESSAGE", () => {
    expect(decideTask("delivery", "content", "delivery")).toEqual({ ok: false, code: "WRONG_SECTOR", message: WRONG_SECTOR_MESSAGE });
  });
});
```

- [ ] **Step 2: Run** `pnpm vitest run src/lib/orders/sector.test.ts` — Expected: FAIL (`decideTask` not exported).
- [ ] **Step 3: Implement** `OrderTask`, `sectorsForTask`, `decideTask` in `sector.ts`; update the file's doc comment to describe the task split.
- [ ] **Step 4: Run** the unit test — Expected: PASS.
- [ ] **Step 5: Flip the integration expectations first** (they must fail before the action change). In each `*.int.test.ts` listed above, update the existing `WRONG_SECTOR` cases to the new table and add the back-door cases from Review Focus 3–4:
  - `approve-order`: sector `"mostrador"` approves a web delivery order → ok; sector `"delivery"` → `WRONG_SECTOR`, order still `pendiente_aprobacion`, zero `print_jobs`.
  - `reject-order`, `order-edit`, `addons` (create, confirm, cancel), `reprint` (order, addon): same shape — mostrador ok on delivery, delivery refused, nothing written.
  - `cancel-order`: both sectors may cancel a delivery `en_preparacion`; `"delivery"` cancelling a takeaway → `WRONG_SECTOR`.
  - `dispatch` markReady / en_camino / markDelivered on delivery, `tanda`, `assign-tanda`: `"mostrador"` → `WRONG_SECTOR`; `"delivery"` → ok (unchanged).
- [ ] **Step 6: Run** `pnpm vitest run -c vitest.int.config.mts src/lib/orders` — Expected: the flipped cases FAIL.
- [ ] **Step 7: Switch every call site** to `decideTask(raw.sector, <task>, order.fulfillment)`; `assign-tanda.ts:69` uses `!decideTask(sector, "logistics", o.fulfillment).ok`; `transitionOrder` reads `input.task`; each `transitionOrder` caller passes its task. Delete `decideSector`/`isWrongSector` if unused (`grep -rn "decideSector\|isWrongSector" src`).
- [ ] **Step 8: Run** `pnpm vitest run -c vitest.int.config.mts src/lib/orders` and `pnpm test` — Expected: PASS. Run `pnpm tsc --noEmit` (or `pnpm lint`) — no errors.
- [ ] **Step 9: Commit** — `feat(orders): sector rule by task (cajera owns content of delivery orders, encargada owns logistics)`.

### Task 2: Printing ignores the station kind and never targets a Delivery station

**Files:**
- Modify: `src/lib/orders/print-kinds.ts`, `src/lib/orders/print-jobs.ts`, `src/lib/orders/approve-order.ts`, `src/lib/orders/reprint.ts`, `src/lib/orders/addons.ts`
- Modify: the server actions that call `confirmAddon`/add-on creation (pass the acting `stationId`) — find with `grep -rn "createAddon\|confirmAddon" src/app`
- Test: `src/lib/orders/print-kinds.test.ts`, `print-jobs.int.test.ts`, `approve-order.int.test.ts`, `reprint.int.test.ts`, `addons.int.test.ts`

**Interfaces:**
- Consumes: `decideTask` (Task 1).
- Produces:
  - `defaultPrintKinds(order: OrderShape): PrintKind[]` — web delivery → `["kitchen","customer","delivery"]`; otherwise `["kitchen","customer"]`.
  - `resolvePrintKinds(which: PrintWhich, order: OrderShape): PrintKind[] | null` (station kind parameter removed).
  - `export const DELIVERY_STATION_NO_PRINT_MESSAGE = "Esta PC de Delivery no imprime: hacelo desde una PC de Mostrador.";` in `print-kinds.ts`.
  - `OrderFailureCode` gains `"NO_PRINTER_STATION"`; `approveOrder` and `reprintOrder`/`reprintAddonTicket` return it (before any write) when the acting station's kind is `"delivery"`.
  - `enqueuePrintJobs` / `enqueueAddonPrintJobs` throw `Error("print job for a delivery station")` if the target station kind is `"delivery"` (last-line guard; actions check first).
  - Add-on input types (`CreateAddonInput`, `ConfirmAddonInput`) gain `stationId: number | null`: the add-on prints at the **acting** station when it is a Mostrador station, otherwise at `order.stationId` if that is a Mostrador station, otherwise no print job and the add-on still succeeds (manager at a Delivery PC on a legacy order). `enqueueAddonPrintJobs` adds the delivery ticket whenever `hasDeliveryTicket(order)` (no station-kind check).

- [ ] **Step 1: Write failing tests:**
  - `print-kinds.test.ts`: `defaultPrintKinds({channel:"web",fulfillment:"delivery"})` → `["kitchen","customer","delivery"]`; takeaway web and counter → `["kitchen","customer"]`; `resolvePrintKinds("both", webDelivery)` → `["customer","delivery"]`.
  - `approve-order.int.test.ts`: cajera at a Mostrador station approves a web delivery order → 3 jobs at that station with types in id order `kitchen, customer, delivery`; admin (sector null) at a Delivery station → `NO_PRINTER_STATION`, order still pending, zero jobs.
  - `reprint.int.test.ts`: reprint at a Delivery station (sector null) → `NO_PRINTER_STATION`; reprint `"delivery"` of a delivery order at Mostrador → one `delivery` job.
  - `addons.int.test.ts`: order approved at a Delivery station (seed `station_id` directly), cajera confirms an add-on from Mostrador station M → jobs `additional` + `delivery` at M, none at the Delivery station (Review Focus 1).
  - `print-jobs.int.test.ts`: `enqueuePrintJobs` with a Delivery station id rejects.
- [ ] **Step 2: Run** `pnpm vitest run src/lib/orders/print-kinds.test.ts` and `pnpm vitest run -c vitest.int.config.mts src/lib/orders/approve-order src/lib/orders/reprint src/lib/orders/addons src/lib/orders/print-jobs` — Expected: FAIL.
- [ ] **Step 3: Implement** the signatures above; update every caller of `defaultPrintKinds`/`resolvePrintKinds` (`grep -rn "defaultPrintKinds\|resolvePrintKinds" src`); pass `stationId` from the add-on server actions (they already resolve the station header for the sector).
- [ ] **Step 4: Run** the same commands plus `pnpm test` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(print): delivery orders print all three tickets at the approving counter; delivery stations never print`.

### Task 3: Per-screen list scopes

**Files:**
- Modify: `src/lib/orders/caja-queries.ts`, `src/lib/orders/dispatch-queries.ts`
- Modify: `src/components/staff/sector-workspace-page.tsx`, `src/components/staff/staff-shell.tsx`
- Test: `src/lib/orders/caja-queries.int.test.ts`, `dispatch-queries.int.test.ts`

**Interfaces:**
- Produces: `SectorScope` keeps its shape; the meaning of `sector` per query changes:
  - `listPendingApproval({sector:"mostrador"})` → all pending (any fulfillment); `{sector:"delivery"}` → empty list (no query needed).
  - `listRecentProcessed({sector:"mostrador"})` → all fulfillments; `{sector:"delivery"}` → delivery only (unchanged).
  - `listFailedPrintJobs(db, stationId, {sector:"mostrador"})` → all fulfillments.
  - `getDispatchBoard({sector:"mostrador"})` → takeaway in every board status **plus** delivery orders in `en_preparacion` only; cadets still not loaded. `{sector:"delivery"}` unchanged.
  - Implement with a `scopeFor(kind: "pending" | "recent" | "failed" | "board", scope: SectorScope): SQL | undefined` helper in `caja-queries.ts` replacing `sectorScopeSql`.
- `sector-workspace-page.tsx`: Delivery screen skips `listPendingApproval` and `listFailedPrintJobs` (pass `[]`). `staff-shell.tsx`: the pending badge/ShellOrderAlert query runs only for `sector === "mostrador"` (and managers keep today's behavior).

- [ ] **Step 1: Write failing int tests** — seed one pending web delivery, one pending web takeaway, one delivery `en_preparacion`, one delivery `listo_despacho`, one takeaway `en_preparacion`:
  - mostrador pending → both pending orders; delivery pending → `[]`.
  - mostrador board `preparing` contains the takeaway and the delivery `en_preparacion`; its `ready.delivery` is empty (the `listo_despacho` delivery is absent).
  - mostrador recent includes delivery orders.
- [ ] **Step 2: Run** `pnpm vitest run -c vitest.int.config.mts src/lib/orders/caja-queries src/lib/orders/dispatch-queries` — Expected: FAIL.
- [ ] **Step 3: Implement** `scopeFor` and wire the queries and the two pages.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(caja): the counter lists delivery orders to approve, extend and cancel; the delivery screen has no pending list`.

### Task 4: Cajera screen (Mostrador) shows and handles delivery orders

**Files:**
- Modify: `src/lib/despacho/roles.ts`, `src/components/despacho/dispatch-board.tsx`, `src/components/despacho/preparing-card.tsx`
- Modify (if they filter by fulfillment): `src/components/caja/pending-section.tsx`, `order-card.tsx`, `order-actions.tsx`
- Test: `src/lib/despacho/roles.test.ts`, `e2e/sector-workspaces.spec.ts`

**Interfaces:**
- Consumes: Task 3 board/pending contents.
- Produces: `Capabilities` gains `canEditContent: boolean` (approve-side work: Editar, Agregar productos, Reimprimir) and `canCancelDelivery: boolean`. Values: cajera `{canControlCounter:true, canEditContent:true, canCancelDelivery:true, rest false}`; encargada_delivery `{canAssign, canControlDelivery, canRender, canCancelDelivery: true, canEditContent:false, canControlCounter:false}`; managers FULL (all true); cocina all false.
- `PreparingCard` props become `{ order, now, canMarkReady: boolean, canAddProducts: boolean, canCancel: boolean, canEditTanda?: boolean }`; `DispatchBoard` computes them: delivery order → `canMarkReady = caps.canControlDelivery`, `canAddProducts = caps.canEditContent`, `canCancel = caps.canCancelDelivery`; takeaway → all three from `caps.canControlCounter`/`canEditContent`.
- On the Mostrador board, delivery cards show a "Delivery" tag (reuse the existing fulfillment chip if present) and the tanda field read-only (`canEditTanda = caps.canAssign`).

- [ ] **Step 1: Write the failing unit test** for `capabilitiesFor` with the values above.
- [ ] **Step 2: Write the failing e2e** in `e2e/sector-workspaces.spec.ts` (`test.describe("delivery por tarea — cajera")`): customer creates a web delivery order (reuse the existing order factory/helper the spec already uses) → cajera at Mostrador 1 sees it under Pendientes with the menu badge count ≥1 and tab title showing the count → approves → the card appears in the board's En preparación with text "Delivery", buttons "Agregar productos" and "Cancelar pedido" visible and **no** "Listo" button.
- [ ] **Step 3: Run** `pnpm vitest run src/lib/despacho` and `pnpm e2e e2e/sector-workspaces.spec.ts` — Expected: FAIL.
- [ ] **Step 4: Implement** roles, card props and board wiring.
- [ ] **Step 5: Run** both commands — Expected: PASS.
- [ ] **Step 6: Commit** — `feat(mostrador): the cashier approves delivery orders and can add products or cancel them while in preparation`.

### Task 5: Encargada screen (Delivery) is logistics-only and printer-less

**Files:**
- Modify: `src/lib/caja/workspaces.ts`, `src/components/staff/sector-workspace.tsx`, `src/components/staff/sector-workspace-page.tsx`, `src/components/caja/caja-board.tsx`, `src/components/caja/recent-section.tsx`, `src/components/staff/staff-shell.tsx`
- Test: `src/lib/caja/workspaces.test.ts`, `e2e/delivery-workspace.spec.ts`

**Interfaces:**
- Consumes: `Capabilities.canEditContent` (Task 4).
- Produces:
  - `TABS.delivery = [PREPARING, ready "Listos / Despacho", enroute "En camino", RECENT]`; `parseTab` defaults to `"preparing"` for delivery and maps a legacy `?tab=pending` to `"preparing"`.
  - `CajaBoard` gains props `canReprint: boolean` and `alerts: boolean` (new-order sound/title + FailedPrintAlert). Delivery screen passes both `false` and does not require a station printer (`NoStation` still shown when no station).
  - `RecentSection` hides `ReprintMenu` when `canReprint` is false.
  - `StaffShell`: when the current station kind is `"delivery"`, do not render `PrinterIndicator` nor `PrinterHeartbeatRefresh` (managers included).
- Managers on the Delivery screen also follow the tab list (no Por aprobar tab); they approve from Mostrador.

- [ ] **Step 1: Write failing unit tests** in `workspaces.test.ts`: delivery tab ids equal `["preparing","ready","enroute","recent"]`; `parseTab("delivery", undefined)` and `parseTab("delivery","pending")` → `"preparing"`.
- [ ] **Step 2: Write the failing e2e** in `e2e/delivery-workspace.spec.ts`: encargada at Delivery 1 — no "Por aprobar" tab; landing tab is "En preparación"; an approved delivery order (approved via the cajera in a second context or the DB helper) shows Tanda, "Listo" and "Cancelar pedido" but no "Agregar productos"/"Editar pedido"; Recientes has no "Reimprimir"; header has no printer indicator (`getByTestId` used by the existing printer-indicator test → count 0); with a pending web delivery order present the encargada gets no badge in the menu.
- [ ] **Step 3: Run** `pnpm vitest run src/lib/caja/workspaces.test.ts` and `pnpm e2e e2e/delivery-workspace.spec.ts` — Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** both — Expected: PASS.
- [ ] **Step 6: Commit** — `feat(delivery): the delivery manager's screen starts in preparation, has no approvals, reprints or printer`.

### Task 6: End-to-end journey, cross refusals and suite repair

**Files:**
- Modify: `e2e/journey-delivery.spec.ts`, `e2e/despacho-roles.spec.ts`, `e2e/despacho-safety.spec.ts`, plus any spec the full run breaks (`caja.spec.ts`, `despacho-flow.spec.ts`, `sector-workspaces.spec.ts`, `e2e/README.md`)
- Test: same files

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Rewrite `journey-delivery.spec.ts`** to the spec's journey: customer orders delivery → cajera (Mostrador 1) approves → exactly 3 `print_jobs` for Mostrador 1 in order kitchen, customer, delivery and none for any Delivery station (DB assertion) → encargada (Delivery 1) sets tanda and taps Listo → assigns cadet → En camino → Entregado → rendición row exists for the cadet.
- [ ] **Step 2: Cross refusals** in `despacho-roles.spec.ts`: encargada's UI has no Aprobar/Editar; cajera's board shows no Listo on a delivery card and no cadet assignment. (Server-side refusals are already pinned in Task 1.)
- [ ] **Step 3: Run** `pnpm e2e` (full, alone) — fix specs that asserted the old split (delivery pending on the Delivery screen, delivery ticket printed at Delivery). Expected: all green except the known `stock-sales.spec.ts:61` flake (re-run it alone to confirm).
- [ ] **Step 4: Run** `pnpm test`, `pnpm vitest run -c vitest.int.config.mts`, `pnpm test:security`, `pnpm lint` — Expected: PASS.
- [ ] **Step 5: Commit** — `test(e2e): delivery journey split by task (cashier approves and prints, delivery manager dispatches)`.

### Task 7: Guides, ops note and PDF manual

**Files:**
- Modify: `docs/guias/guia-cajera-mostrador.md`, `docs/guias/guia-encargada-delivery.md`, `docs/guias/primer-dia.md`, `docs/guias/uat-prueba-de-aceptacion.md`, `docs/guias/guia-administrador.md` / `guia-encargado.md` (only where they describe who approves deliveries), `docs/ops/print-agent-install.md`
- Regenerate (untracked, not committed): `docs/guias/Manual-de-uso-The-Burger-House-828.pdf` via the scratchpad `build_manual.py` (update its cajera and encargada sections and re-capture the two screens with the e2e screenshot specs)

- [ ] **Step 1:** Cajera guide: she approves/rejects delivery and takeaway, checks transfers, edits, adds products, cancels, reprints (incl. Ticket delivery); the three papers come out of her printer and go stapled to the bag.
- [ ] **Step 2:** Encargada guide: tabs En preparación · Listos / Despacho · En camino · Recientes; tanda, Listo, cancel, cadet, Entregado/No se pudo entregar, rendición automática; her PC needs no printer.
- [ ] **Step 3:** `print-agent-install.md`: Delivery PCs no longer need the print agent; support may uninstall it.
- [ ] **Step 4:** UAT and primer-día steps updated to the new split.
- [ ] **Step 5:** Regenerate the PDF; open it and check the cajera and encargada pages.
- [ ] **Step 6: Commit** the markdown docs — `docs(guias): delivery orders split by task`.
