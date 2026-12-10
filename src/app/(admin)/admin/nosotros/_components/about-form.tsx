"use client";

import { useActionState, useRef, useState, useSyncExternalStore } from "react";
import { AboutIconSvg } from "@/components/about/about-icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/field";
import { FormMessage } from "@/components/ui/form-message";
import type { ActionState } from "@/lib/menu/action-state";
import {
  ABOUT_ICONS,
  DEFAULT_ABOUT,
  MAX_ABOUT_CARDS,
  type About,
  type AboutCard,
  type AboutIcon,
} from "@/lib/settings/about-defaults";
import { saveAboutAction } from "../actions";

const ICON_LABELS: Record<AboutIcon, string> = {
  team: "Equipo",
  chef: "Chef",
  moto: "Moto",
  admin: "Admin",
  heart: "Corazón",
  star: "Estrella",
};

/** Client-side ids keep each card's inputs attached to it while the list is reordered. */
type DraftCard = AboutCard & { id: number };
const withIds = (cards: AboutCard[], start: number): DraftCard[] => cards.map((c, i) => ({ ...c, id: start + i }));

const noopSubscribe = () => () => {};

export function AboutForm({ initial }: { initial: About }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveAboutAction, {});
  const fe = state.fieldErrors ?? {};
  // `true` once hydrated (e2e waits on it: the form is controlled).
  const ready = useSyncExternalStore(noopSubscribe, () => true, () => false);

  const [enabled, setEnabled] = useState(initial.enabled);
  const [title, setTitle] = useState(initial.title);
  const [text, setText] = useState(initial.text);
  // Deterministic ids (same on the server and the client); new cards continue from the counter.
  const [cards, setCards] = useState<DraftCard[]>(() => withIds(initial.cards, 0));
  const nextId = useRef(initial.cards.length);
  const takeIds = (n: number) => {
    const start = nextId.current;
    nextId.current += n;
    return start;
  };

  const update = (id: number, patch: Partial<AboutCard>) =>
    setCards((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const move = (from: number, to: number) =>
    setCards((cs) => {
      if (to < 0 || to >= cs.length) return cs;
      const next = [...cs];
      const [c] = next.splice(from, 1);
      next.splice(to, 0, c);
      return next;
    });
  const restore = () => {
    setEnabled(DEFAULT_ABOUT.enabled);
    setTitle(DEFAULT_ABOUT.title);
    setText(DEFAULT_ABOUT.text);
    setCards(withIds(DEFAULT_ABOUT.cards, takeIds(DEFAULT_ABOUT.cards.length)));
  };
  const payload = JSON.stringify(cards.map(({ icon, title, text }) => ({ icon, title, text })));

  return (
    <form action={action} data-testid="about-form" data-ready={ready} className="flex flex-col gap-5">
      <FormMessage>{state.error}</FormMessage>
      <FormMessage tone="success">{state.message}</FormMessage>
      <input type="hidden" name="cards" value={payload} />

      <Card className="flex flex-col gap-4">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            name="enabled"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="size-4 accent-brand-600"
          />
          Mostrar la sección en la tienda
        </label>
        <Field label="Título" htmlFor="title" error={fe.title}>
          <Input id="title" name="title" required maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} error={fe.title} />
        </Field>
        <Field label="Texto" htmlFor="text" hint="Quiénes son y qué hace distinto al local. Los saltos de línea se respetan." error={fe.text}>
          <Textarea id="text" name="text" rows={4} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} hasHint error={fe.text} />
        </Field>
      </Card>

      <div className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-extrabold">Tarjetas del equipo</h2>
        <FormMessage>{fe.cards}</FormMessage>
        {cards.map((c, i) => {
          const n = i + 1;
          const err = (f: "title" | "text") => fe[`cards.${i}.${f}`];
          return (
            <Card key={c.id}>
              <fieldset className="flex flex-col gap-4">
                <legend className="sr-only">{`Tarjeta ${n}`}</legend>
                <div className="flex flex-wrap items-center gap-2">
                  <p aria-hidden="true" className="font-display text-lg font-extrabold">
                    Tarjeta {n}
                  </p>
                  <div className="ml-auto flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" aria-label={`Subir tarjeta ${n}`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                      Subir
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={`Bajar tarjeta ${n}`}
                      disabled={i === cards.length - 1}
                      onClick={() => move(i, i + 1)}
                    >
                      Bajar
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      aria-label={`Quitar tarjeta ${n}`}
                      onClick={() => setCards((cs) => cs.filter((x) => x.id !== c.id))}
                    >
                      Quitar
                    </Button>
                  </div>
                </div>
                <div role="radiogroup" aria-label={`Ícono de la tarjeta ${n}`} className="flex flex-wrap gap-2">
                  {ABOUT_ICONS.map((icon) => (
                    <label
                      key={icon}
                      className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-line px-3 py-2 text-xs font-semibold has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-300"
                    >
                      <input
                        type="radio"
                        name={`icon-${c.id}`}
                        value={icon}
                        checked={c.icon === icon}
                        onChange={() => update(c.id, { icon })}
                        className="sr-only"
                      />
                      <span className="flex size-9 items-center justify-center rounded-full bg-brand-600 text-white">
                        <AboutIconSvg icon={icon} className="size-5" />
                      </span>
                      {ICON_LABELS[icon]}
                    </label>
                  ))}
                </div>
                <Field label="Título de la tarjeta" htmlFor={`card-${c.id}-title`} error={err("title")}>
                  <Input
                    id={`card-${c.id}-title`}
                    maxLength={40}
                    value={c.title}
                    onChange={(e) => update(c.id, { title: e.target.value })}
                    error={err("title")}
                  />
                </Field>
                <Field label="Texto de la tarjeta" htmlFor={`card-${c.id}-text`} error={err("text")}>
                  <Textarea
                    id={`card-${c.id}-text`}
                    rows={3}
                    maxLength={400}
                    value={c.text}
                    onChange={(e) => update(c.id, { text: e.target.value })}
                    error={err("text")}
                  />
                </Field>
              </fieldset>
            </Card>
          );
        })}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            disabled={cards.length >= MAX_ABOUT_CARDS}
            onClick={() => setCards((cs) => [...cs, { id: takeIds(1), icon: "star", title: "", text: "" }])}
          >
            Agregar tarjeta
          </Button>
          <p className="text-xs text-ink-muted">Máximo {MAX_ABOUT_CARDS} tarjetas.</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Guardando…" : "Guardar"}
        </Button>
        <Button variant="ghost" onClick={restore}>
          Restaurar textos originales
        </Button>
        <p className="text-xs text-ink-muted">Restaurar vuelve a cargar los textos de siempre; después tocá Guardar.</p>
      </div>
    </form>
  );
}
