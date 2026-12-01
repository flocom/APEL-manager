/**
 * Les encres du bilan.
 *
 * Le bilan s'imprime comme un journal : un papier, une encre noire, et une
 * seule couleur d'accompagnement — celle du logo de l'association. Un logo
 * n'est pas choisi pour être lu en petit sur un fond clair : un jaune ou un
 * turquoise vif y deviennent illisibles. La teinte est donc gardée, et
 * assombrie juste ce qu'il faut pour qu'un texte ou un filet de cette couleur
 * reste lisible sur le papier.
 */

/** Le papier, légèrement chaud : un blanc pur éblouit sur un vidéoprojecteur. */
export const PAPIER = "#f5f1e8";
/** L'encre du texte. */
export const ENCRE = "#1c1a17";
/** L'encre des mentions secondaires. */
export const ENCRE_DOUCE = "#5f594e";
/** Le bleu de l'application, quand le logo ne donne pas de couleur. */
export const ACCENT_PAR_DEFAUT = "#075d8d";
/** Son turquoise, pour la seconde couleur. */
export const ACCENT_SECOND_PAR_DEFAUT = "#12aa9e";

type Rgb = { r: number; g: number; b: number };

function lire(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function ecrire({ r, g, b }: Rgb): string {
  return `#${[r, g, b]
    .map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0"))
    .join("")}`;
}

function luminance({ r, g, b }: Rgb): number {
  const [rl, gl, bl] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
}

/** Rapport de contraste WCAG entre deux couleurs. */
export function contraste(a: string, b: string): number {
  const ca = lire(a);
  const cb = lire(b);
  if (!ca || !cb) return 1;
  const la = luminance(ca);
  const lb = luminance(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * La couleur d'accompagnement, lisible sur le papier.
 *
 * Chaque passe retire 6 % de lumière aux trois canaux : la teinte tient, la
 * couleur fonce. On s'arrête à 5,5 de contraste — au-dessus du seuil de lecture
 * (4,5), avec de la marge pour un vidéoprojecteur qui délave tout.
 */
export function encreAccent(couleur: string | null | undefined): string {
  return foncer(lire(couleur ?? "") ?? lire(ACCENT_PAR_DEFAUT)!, 5.5);
}

/**
 * La seconde couleur de l'école, pour ce qui se regarde sans se lire : un
 * pictogramme, un filet, une pastille. Trois de contraste suffisent à une
 * forme pleine ; l'exiger plus sombre éteindrait un jaune ou un orangé, qui
 * sont justement ce qui fait reconnaître un logo.
 */
export function encreSeconde(couleur: string | null | undefined): string {
  return foncer(lire(couleur ?? "") ?? lire(ACCENT_SECOND_PAR_DEFAUT)!, 3);
}

function foncer(depart: Rgb, seuil: number): string {
  let rgb = depart;
  for (let i = 0; i < 40 && contraste(ecrire(rgb), PAPIER) < seuil; i += 1) {
    rgb = { r: rgb.r * 0.94, g: rgb.g * 0.94, b: rgb.b * 0.94 };
  }
  return ecrire(rgb);
}

/** La même encre, délayée dans le papier : pour un aplat qui ne pèse pas. */
export function lavis(couleur: string, part = 0.14): string {
  const c = lire(couleur) ?? lire(ACCENT_PAR_DEFAUT)!;
  const p = lire(PAPIER)!;
  return ecrire({
    r: p.r + (c.r - p.r) * part,
    g: p.g + (c.g - p.g) * part,
    b: p.b + (c.b - p.b) * part,
  });
}
