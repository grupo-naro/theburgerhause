"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { setDeliveryFeeAction } from "@/app/(staff)/despacho/actions";
import { formatARS } from "@/domain/money";

type Props = {
  orderId: number;
  /** Centavos; meaningful when `feeSet`. */
  fee: number;
  feeSet: boolean;
  /** The cashier corrects it; the delivery manager only sees it. */
  canEdit: boolean;
  /** Only for the accessible name. */
  number?: number;
};

const GENERIC_ERROR = "No se pudo guardar el envío. Probá de nuevo.";

/** "Envío: $X" / "sin cargo" / "a confirmar", read-only for the label of a delivery order. */
export function feeLabel(fee: number, feeSet: boolean): string {
  if (!feeSet) return "Envío: a confirmar";
  return fee === 0 ? "Envío: sin cargo" : `Envío: ${formatARS(fee)}`;
}

/**
 * The envío of a delivery order already approved. The cashier corrects it in whole pesos; it saves on leaving the
 * field or with Enter (the server re-prints the delivery ticket). Without `canEdit` it is plain text.
 */
export function DeliveryFeeField({ orderId, fee, feeSet, canEdit, number }: Props) {
  const router = useRouter();
  const current = feeSet ? String(fee / 100) : "";
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const saving = useRef(false);

  if (!canEdit) {
    return (
      <p data-testid="delivery-fee-readonly" className="mt-2 text-base font-bold text-ink">
        {feeLabel(fee, feeSet)}
      </p>
    );
  }

  const save = () => {
    if (draft === null || saving.current) return;
    if (draft.trim() === current) {
      setDraft(null);
      return;
    }
    saving.current = true;
    const form = new FormData();
    form.set("orderId", String(orderId));
    form.set("feePesos", draft.trim());
    setError(null);
    startTransition(async () => {
      try {
        const result = await setDeliveryFeeAction(null, form);
        if (result.ok) {
          setDraft(null);
          router.refresh();
        } else setError(result.message);
      } catch {
        setError(GENERIC_ERROR);
      } finally {
        saving.current = false;
      }
    });
  };

  return (
    <div data-testid="delivery-fee-field" className="mt-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-base font-bold text-ink">Envío $</span>
        <input
          data-testid="delivery-fee-input"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={7}
          value={draft ?? current}
          disabled={pending}
          aria-label={number === undefined ? "Precio del envío" : `Precio del envío del pedido #${number}`}
          aria-invalid={error !== null}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          className="h-12 w-32 rounded-xl border-2 border-line bg-white px-3 text-center font-display text-xl font-extrabold text-ink tabular-nums focus:border-brand-600 aria-invalid:border-state-error disabled:opacity-60"
        />
      </div>
      {error && (
        <p role="alert" data-testid="delivery-fee-error" className="mt-1.5 rounded-lg border border-state-error bg-red-50 px-3 py-1.5 text-sm font-medium text-state-error">
          {error}
        </p>
      )}
    </div>
  );
}
