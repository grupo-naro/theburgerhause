import { z } from "@/lib/zod";
import { ABOUT_ICONS, MAX_ABOUT_CARDS } from "./about-defaults";

const required = (max: number, empty: string) =>
  z.string().trim().min(1, empty).max(max, `Máximo ${max} caracteres`);
const optional = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres`);

export const aboutCardSchema = z.object({
  icon: z.enum(ABOUT_ICONS, "Elegí un ícono"),
  title: required(40, "Ingresá el título de la tarjeta"),
  text: optional(400),
});

export const aboutInputSchema = z.object({
  enabled: z.boolean(),
  title: required(60, "Ingresá un título"),
  text: optional(1000),
  cards: z.array(aboutCardSchema, "No pudimos leer las tarjetas. Recargá la página.").max(MAX_ABOUT_CARDS, `Máximo ${MAX_ABOUT_CARDS} tarjetas`),
});
