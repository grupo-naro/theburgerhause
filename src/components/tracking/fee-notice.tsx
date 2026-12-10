import { InfoIcon } from "@/components/menu/icons";
import type { FeeNote } from "@/lib/orders/fee-copy";

/**
 * The envío notice under the payment instructions. With a title (transfer orders: the envío is paid to the cadet on
 * arrival) it is a highlighted box that cannot be missed; without one it is a plain line.
 */
export function FeeNotice({ note, testId = "fee-note" }: { note: FeeNote; testId?: string }) {
  if (!note.title) {
    return (
      <p data-testid={testId} className="text-sm font-medium text-ink">
        {note.text}
      </p>
    );
  }
  return (
    <div data-testid={testId} role="note" className="flex gap-3 rounded-2xl border-2 border-cheddar-600 bg-cheddar-400/25 p-3.5 text-ink">
      <InfoIcon className="mt-0.5 size-6 shrink-0 text-cheddar-600" aria-hidden />
      <div className="min-w-0">
        <p data-testid={`${testId}-title`} className="font-display text-base font-extrabold leading-snug">
          {note.title}
        </p>
        <p data-testid={`${testId}-text`} className="mt-1 text-sm font-medium leading-snug">
          {note.text}
        </p>
      </div>
    </div>
  );
}
