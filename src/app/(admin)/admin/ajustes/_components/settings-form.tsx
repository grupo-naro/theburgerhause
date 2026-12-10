"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import type { ActionState } from "@/lib/menu/action-state";
import { DEFAULT_CLOSED_MESSAGE } from "@/lib/settings/closed-message";
import { saveSettingsAction } from "../actions";

export type SettingsFormValues = {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  whatsapp: string;
  bankAlias: string;
  bankCbu: string;
  acceptingOrders: boolean;
  openingHoursText: string;
  businessDayCutoff: string;
  basePrepMinutes: number;
  deliveryTravelMinutes: number;
  closedMessage: string;
  instagram: string;
};

export function SettingsForm({ initial }: { initial: SettingsFormValues }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveSettingsAction, {});
  const fe = state.fieldErrors ?? {};
  const v = state.values;
  const pick = (key: keyof SettingsFormValues) => v?.[key] ?? String(initial[key]);

  // The quick toggle above the form changes `initial.acceptingOrders`: follow it.
  const [accepting, setAccepting] = useState(initial.acceptingOrders);
  const [seen, setSeen] = useState(initial.acceptingOrders);
  if (seen !== initial.acceptingOrders) {
    setSeen(initial.acceptingOrders);
    setAccepting(initial.acceptingOrders);
  }

  return (
    <form action={action} className="flex flex-col gap-5">
      <FormMessage>{state.error}</FormMessage>
      <FormMessage tone="success">{state.message}</FormMessage>

      <Card className="flex flex-col gap-4">
        <h2 className="font-display text-xl font-extrabold">Datos del local</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Nombre del local" htmlFor="storeName" error={fe.storeName}>
            <Input id="storeName" name="storeName" required maxLength={80} defaultValue={pick("storeName")} error={fe.storeName} />
          </Field>
          <Field label="Dirección" htmlFor="storeAddress" error={fe.storeAddress}>
            <Input id="storeAddress" name="storeAddress" maxLength={200} defaultValue={pick("storeAddress")} error={fe.storeAddress} />
          </Field>
          <Field label="Teléfono" htmlFor="storePhone" error={fe.storePhone}>
            <Input id="storePhone" name="storePhone" type="tel" inputMode="tel" maxLength={30} defaultValue={pick("storePhone")} error={fe.storePhone} />
          </Field>
          <Field
            label="WhatsApp"
            htmlFor="whatsapp"
            hint="Con código de país, sin espacios si es posible. Ej: 5491155551234"
            error={fe.whatsapp}
          >
            <Input id="whatsapp" name="whatsapp" type="tel" inputMode="tel" maxLength={30} defaultValue={pick("whatsapp")} hasHint error={fe.whatsapp} />
          </Field>
          <Field label="Instagram" htmlFor="instagram" hint="Tu usuario, sin @. Ej: theburgerhouse_828. Aparece en el pie de la tienda." error={fe.instagram}>
            <Input id="instagram" name="instagram" maxLength={200} autoCapitalize="none" spellCheck={false} defaultValue={pick("instagram")} hasHint error={fe.instagram} />
          </Field>
        </div>
        <Field label="Horarios" htmlFor="openingHoursText" hint="Texto libre que ve el cliente. Ej: Lun a Dom de 20 a 00." error={fe.openingHoursText}>
          <Textarea id="openingHoursText" name="openingHoursText" rows={3} maxLength={500} defaultValue={pick("openingHoursText")} hasHint error={fe.openingHoursText} />
        </Field>
      </Card>

      <Card className="flex flex-col gap-4">
        <h2 className="font-display text-xl font-extrabold">Pago por transferencia</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Alias" htmlFor="bankAlias" hint="Letras, números, punto, guion y guion bajo." error={fe.bankAlias}>
            <Input id="bankAlias" name="bankAlias" maxLength={40} autoCapitalize="none" spellCheck={false} defaultValue={pick("bankAlias")} hasHint error={fe.bankAlias} />
          </Field>
          <Field label="CBU / CVU" htmlFor="bankCbu" hint="22 dígitos, sin espacios." error={fe.bankCbu}>
            <Input id="bankCbu" name="bankCbu" inputMode="numeric" maxLength={22} autoComplete="off" defaultValue={pick("bankCbu")} hasHint error={fe.bankCbu} />
          </Field>
        </div>
      </Card>

      <Card className="flex flex-col gap-4">
        <h2 className="font-display text-xl font-extrabold">Pedidos</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field
            label="Cierre del día de trabajo"
            htmlFor="businessDayCutoff"
            hint="Hora (Buenos Aires) en la que el número de pedido vuelve a 1. Antes de esa hora, las ventas cuentan como del día anterior. Ej: 06:00."
            error={fe.businessDayCutoff}
          >
            <Input id="businessDayCutoff" name="businessDayCutoff" type="time" required defaultValue={pick("businessDayCutoff")} hasHint error={fe.businessDayCutoff} />
          </Field>
          <Field label="Tiempo base de preparación (min)" htmlFor="basePrepMinutes" hint="Lo que tarda un pedido sin cola. Entre 5 y 180." error={fe.basePrepMinutes}>
            <Input id="basePrepMinutes" name="basePrepMinutes" type="number" inputMode="numeric" min={5} max={180} step={1} required defaultValue={pick("basePrepMinutes")} hasHint error={fe.basePrepMinutes} />
          </Field>
          <Field label="Margen de viaje del delivery (min)" htmlFor="deliveryTravelMinutes" hint="Se suma a los pedidos con envío. Entre 0 y 120." error={fe.deliveryTravelMinutes}>
            <Input id="deliveryTravelMinutes" name="deliveryTravelMinutes" type="number" inputMode="numeric" min={0} max={120} step={1} required defaultValue={pick("deliveryTravelMinutes")} hasHint error={fe.deliveryTravelMinutes} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            name="acceptingOrders"
            checked={accepting}
            onChange={(e) => setAccepting(e.target.checked)}
            className="size-4 accent-brand-600"
          />
          Recibiendo pedidos online
        </label>
        <Field
          label="Mensaje cuando los pedidos están pausados"
          htmlFor="closedMessage"
          hint={`Lo ve el cliente en la tienda mientras los pedidos están pausados. Si lo dejás vacío se usa: "${DEFAULT_CLOSED_MESSAGE}"`}
          error={fe.closedMessage}
        >
          <Textarea id="closedMessage" name="closedMessage" rows={2} maxLength={300} defaultValue={pick("closedMessage")} hasHint error={fe.closedMessage} />
        </Field>
      </Card>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Guardando…" : "Guardar ajustes"}
        </Button>
      </div>
    </form>
  );
}
