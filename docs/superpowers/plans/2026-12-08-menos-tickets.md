# Menos tickets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Approving a web delivery order prints customer + delivery tickets; approving a web takeaway order or charging a counter sale prints only the customer ticket — no automatic kitchen comanda.

**Architecture:** One rule decides the tickets: `defaultPrintKinds(order)` in `src/lib/orders/print-kinds.ts`. `enqueuePrintJobs` already inserts in the fixed order kitchen → customer → delivery, so dropping "kitchen" yields customer → delivery with no ordering change. Add-ons and the reprint menu are untouched.

**Tech Stack:** TypeScript, vitest (unit + `vitest.int.config.mts`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-menos-tickets-design.md`

## Global Constraints

- No database changes; ticket contents unchanged.
- Delivery web on approval: `["customer","delivery"]`, customer printed first (lower job id). Takeaway web and counter sale: `["customer"]`.
- Add-ons unchanged: `additional` comanda (+ updated `delivery` ticket for web delivery).
- Reprint menu unchanged, including "Ticket cocina"; `resolvePrintKinds("both", order)` stays customer (+ delivery for web delivery).
- Never run e2e and integration suites at the same time.

## Review Focus

1. **Approve then reprint "Cliente + delivery"** must still queue exactly customer + delivery (no kitchen) — pinned by existing reprint tests; keep them green. Task 1.
2. **Failed-print alert / print chips** (`failed-rows.ts`, `printState`) when no kitchen job exists: an order with only a failed customer job must still show and reprint correctly. Task 1 (run `src/lib/caja` unit tests).
3. **Counter sale (Venta) confirmation** that may say how many tickets were printed or wait for N jobs — e2e `mostrador-sale.spec.ts` / `journey-counter.spec.ts` must assert 1 job. Task 2.
4. **The print agent's id ordering**: delivery orders must give customer a lower id than delivery. Task 1 (`approve-order.int.test.ts`).
5. **Comments that say "kitchen first" / "the comanda prints on every station"** must not survive. Task 2.

---

### Task 1: The ticket rule and its unit/integration tests

**Files:**
- Modify: `src/lib/orders/print-kinds.ts` (`defaultPrintKinds`, `resolvePrintKinds` "both" branch, file doc comment)
- Test: `src/lib/orders/print-kinds.test.ts`, and every int test asserting approval/counter-sale job lists: `src/lib/orders/approve-order.int.test.ts`, `create-counter-order.int.test.ts`, `print-jobs.int.test.ts`, `reprint.int.test.ts`, `sector.int.test.ts`, `caja-queries.int.test.ts`, `src/app/(staff)/caja/actions.int.test.ts`, `src/app/(staff)/mostrador/actions.int.test.ts`, `src/lib/print/*.int.test.ts` (find with `grep -rln '"kitchen"' src`)

**Interfaces:**
- Produces: `defaultPrintKinds(order: OrderShape): PrintKind[]` → web delivery `["customer","delivery"]`; otherwise `["customer"]`. `resolvePrintKinds("both", order)` → `defaultPrintKinds(order)` (no filter needed).

- [ ] **Step 1: Write failing unit tests** in `print-kinds.test.ts`:

```ts
expect(defaultPrintKinds({ channel: "web", fulfillment: "delivery" })).toEqual(["customer", "delivery"]);
expect(defaultPrintKinds({ channel: "web", fulfillment: "takeaway" })).toEqual(["customer"]);
expect(defaultPrintKinds({ channel: "counter", fulfillment: "takeaway" })).toEqual(["customer"]);
expect(resolvePrintKinds("both", { channel: "web", fulfillment: "delivery" })).toEqual(["customer", "delivery"]);
expect(resolvePrintKinds("kitchen", { channel: "web", fulfillment: "delivery" })).toEqual(["kitchen"]);
```

- [ ] **Step 2: Run** `pnpm vitest run src/lib/orders/print-kinds.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the rule; update the doc comment (customer ticket goes to the kitchen first, then into the bag).
- [ ] **Step 4: Update integration expectations**: approval of web delivery → job types in id order `["customer","delivery"]`; web takeaway and counter sale → `["customer"]`; job counts accordingly. Do not touch add-on (`additional`) or explicit reprint-kitchen expectations.
- [ ] **Step 5: Run** `pnpm test` and `pnpm vitest run -c vitest.int.config.mts` — Expected: PASS (known flake: print-agent `flow.test.ts`, passes alone).
- [ ] **Step 6: Commit** — `feat(print): approving prints customer (+ delivery) only; the customer ticket goes through the kitchen`.

### Task 2: e2e and stale comments

**Files:**
- Modify: e2e specs asserting kitchen jobs on approval/sale: `e2e/caja.spec.ts`, `caja-chrome.spec.ts`, `journey-counter.spec.ts`, `journey-delivery.spec.ts`, `journey-print-agent.spec.ts`, `journey-takeaway.spec.ts`, `mostrador-sale.spec.ts`, `print-agent-real.spec.ts`, `print-agent.spec.ts`, `sector-workspaces.spec.ts` (verify each with grep; only approval/sale expectations change)
- Modify: comments in `src/lib/orders/print-jobs.ts`, `approve-order.ts`, `create-counter-order.ts`, `src/components/caja/failed-print-alert.tsx`, `src/domain/print-document.ts` (`renderKitchenTicket` doc "Printed first on every station") and any other comment found by `grep -rn "kitchen first\|comanda.*every\|kitchen -> customer" src e2e`

- [ ] **Step 1: Update e2e expectations**: delivery approval → 2 jobs `customer, delivery` (journey-delivery: the real agent prints 2 files; event/“done” counts adjusted); takeaway and counter sale → 1 job `customer`. Reprint tests unchanged.
- [ ] **Step 2: Update comments** listed above.
- [ ] **Step 3: Run** `pnpm e2e` (full, alone) — Expected: all pass except the known `stock-sales.spec.ts:61` flake (re-run alone). Then `pnpm lint`.
- [ ] **Step 4: Commit** — `test(e2e): one ticket for counter orders, two for delivery`.
