import { Archivo, Besley, Newsreader } from "next/font/google";

/**
 * Les trois caractères du bilan, hébergés avec l'application comme Inter.
 *
 * Le bilan se lit comme un journal, et un journal tient à sa typographie :
 * une égyptienne pour les titres (Besley, dessinée d'après les Clarendon des
 * affiches et des gazettes), une sérif de lecture pour les textes (Newsreader),
 * une linéale étroite pour les étiquettes et les chiffres (Archivo). Elles ne
 * sont chargées que par les pages du bilan : le reste de l'application garde
 * Inter, et son poids.
 */

export const policeTitre = Besley({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--bilan-titre",
  display: "swap",
});

export const policeTexte = Newsreader({
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["opsz"],
  variable: "--bilan-texte",
  display: "swap",
});

export const policeEtiquette = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--bilan-etiquette",
  display: "swap",
});

/** À poser sur le conteneur des pages : rend les trois variables disponibles. */
export const classesPolices = `${policeTitre.variable} ${policeTexte.variable} ${policeEtiquette.variable}`;
