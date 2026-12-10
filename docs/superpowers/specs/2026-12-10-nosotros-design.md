# Sección "Nosotros" en la tienda — diseño corto

## Por qué
El sistema viejo del cliente tenía una sección "Nosotros": un texto sobre el local y tarjetas que presentan al equipo (la cocina, los deliverys o "héroes", las admins). La quieren conservar en la tienda nueva, con el diseño actual, y poder editarla ellos.

## Objetivos
- Una sección "Nosotros" al **final del menú, antes del pie**, en la página principal (decisión del usuario).
- El admin la edita desde una sección nueva del panel, **Nosotros** (`/admin/nosotros`).
- Mismo lenguaje visual que la tienda nueva (colores, tipografías, tarjetas), no el del sitio viejo.

## No objetivos
- Fotos por tarjeta, una página aparte `/nosotros`, más de 6 tarjetas.
- Tarjetas de WhatsApp o Instagram dentro de "Nosotros": el WhatsApp ya está en el pie.

## Enfoques considerados
1. **Ajustes del local (elegido por el usuario):** claves nuevas en la tabla `settings` (clave/valor jsonb). Sin migración, misma caché (`SETTINGS_CACHE_TAG`) y mismo patrón de guardado que Ajustes.
2. Tabla propia de tarjetas: más flexible (fotos, muchas tarjetas), pero requiere migración y un CRUD completo. Descartado por ser más de lo necesario.

## Diseño
**Datos** (una sola clave `about` en `settings`, un objeto jsonb que se guarda entero):
- `enabled` (boolean, por defecto `true`): muestra u oculta la sección.
- `title` (texto ≤ 60, obligatorio, por defecto "Nosotros").
- `text` (texto ≤ 1000, saltos de línea respetados).
- `cards`: lista de hasta 6 tarjetas `{ icon, title (≤ 40), text (≤ 400) }`, con `icon` de una lista fija: `team`, `chef`, `moto`, `admin`, `heart`, `star`. Un valor dañado se ignora y se usa el valor por defecto; una tarjeta inválida se descarta.
- Por defecto vienen cargados los textos del sitio viejo, con la ortografía corregida (llave ausente = valor por defecto; si el admin las guarda vacías, quedan vacías).
- Si está desactivada, o si no hay ni texto ni tarjetas, la sección no se muestra.

**Tienda:** un componente de servidor que lee los datos cacheados (como `getPublicStoreInfo`) y se renderiza después de la carta, dentro del `<main>`. Título centrado con la línea de acento, el texto y una grilla de tarjetas (1 columna en el celular, hasta 3 en escritorio) con el ícono en un círculo de marca.

**Panel:** página `/admin/nosotros` (solo admin), en el menú lateral. Formulario: activar/desactivar, título, texto y tarjetas con agregar, quitar y subir/bajar, ícono a elegir, título y texto. Se guarda con un server action que valida con zod e invalida el tag de settings.

**Extra (mi propuesta):** campo opcional **Instagram** (usuario, sin @) en Ajustes. Si está cargado, aparece en el pie como "Instagram" con link a `https://instagram.com/<usuario>`.

## Queda a criterio de quien lo construya
La forma exacta de los íconos (SVG en línea, estilo de `icons.tsx`), el espaciado y el texto de las ayudas del formulario.
