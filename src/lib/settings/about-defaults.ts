/**
 * The store's "Nosotros" section: types, defaults and visibility. Client-safe (no DB imports): the admin form
 * uses the defaults for "Restaurar textos originales".
 */

export const ABOUT_ICONS = ["team", "chef", "moto", "admin", "heart", "star"] as const;
export type AboutIcon = (typeof ABOUT_ICONS)[number];

export type AboutCard = { icon: AboutIcon; title: string; text: string };
export type About = { enabled: boolean; title: string; text: string; cards: AboutCard[] };

export const MAX_ABOUT_CARDS = 6;

/** The texts of the store's old site (spelling fixed): what a fresh install shows until the admin edits it. */
export const DEFAULT_ABOUT: About = {
  enabled: true,
  title: "Nosotros",
  text: "Somos una hamburguesería que ofrece un producto artesanal y un servicio diferente para las personas que buscan nuevas experiencias. Un equipo que hace de su pasión su trabajo.",
  cards: [
    {
      icon: "team",
      title: "Las máquinas",
      text: "Contamos con los mejores chefs hamburgueseros para que tu experiencia sea única. Los locos te cumplen tus mayores fantasías (hablando de hamburguesas).",
    },
    {
      icon: "moto",
      title: "Los héroes",
      text: "Contamos con deliverys propios, lo más parecido a héroes que vas a encontrar en la zona: dispuestos a dar hasta la última gota por entregarte el pedido. Se arriesgan a todo para que tu burger llegue a destino.",
    },
    {
      icon: "admin",
      title: "Las admins",
      text: "Contamos con la mejor administración en atención al público (según ellas), preparadas para recibir todas tus puteadas. Te atienden con la mejor onda.",
    },
  ],
};

/** Hidden when switched off, or when there is nothing to show (no text and no card). */
export function isAboutVisible(a: About): boolean {
  return a.enabled && (a.text.trim() !== "" || a.cards.length > 0);
}
