"use client";

import { QRCodeSVG } from "qrcode.react";
import type { CSSProperties, ReactNode } from "react";

import type {
  ChiffreCle,
  LigneClassement,
  PageBilan,
  PictoId,
  Silhouettes as Compte,
} from "@/lib/bilan/composition";
import { ENCRE, lavis } from "@/lib/bilan/couleurs";
import type { BilanIdentite } from "@/lib/bilan/types";
import { cn } from "@/lib/utils";

import styles from "./bilan.module.css";
import { Picto } from "./pictos";

/**
 * Le rendu d'une page du bilan.
 *
 * Ce composant ne décide de rien : la composition (`lib/bilan/composition.ts`)
 * a déjà choisi les pages et leurs textes. Il met en page, et c'est tout — le
 * même rendu sert l'aperçu de l'éditeur, la projection et l'impression.
 *
 * Chaque page tient en une idée, et la montre avant de l'écrire : des
 * silhouettes que l'on compte, une frise des mois, deux barres pour ce qui est
 * entré et sorti. Le texte vient en appui, jamais à la place.
 */

interface Cadre {
  identite: BilanIdentite;
  annee: string;
  /** « Chiffres au 12 octobre 2026 » : d'où viennent les nombres, et de quand. */
  source: string;
}

/** Les couleurs de l'école, et leurs deux tons clairs pour les fonds et les comparaisons. */
function varsEncres(identite: BilanIdentite): CSSProperties {
  return {
    "--accent": identite.accent,
    "--accent2": identite.accentSecond,
    "--lavis": lavis(identite.accent, 0.14),
    "--demi": lavis(identite.accent, 0.42),
  } as CSSProperties;
}

function Etiquette({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn(styles.etiquette, className)}>{children}</span>;
}

/** Têtière, corps, pied : le gabarit de toutes les pages sauf la une. */
function Feuille({
  page,
  cadre,
  children,
}: {
  page: PageBilan;
  cadre: Cadre;
  children: ReactNode;
}) {
  return (
    <div className={styles.feuille}>
      <header className={styles.tetiere}>
        <span className={styles.marque}>
          {cadre.identite.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cadre.identite.logoUrl} alt="" />
          ) : null}
          <Etiquette>{page.rubrique}</Etiquette>
        </span>
        <Etiquette>
          {cadre.identite.associationName} · {cadre.annee} · p. {page.folio}
        </Etiquette>
      </header>
      <div className={styles.corps}>{children}</div>
      <footer className={styles.pied}>
        <Etiquette>Le bilan de l’année</Etiquette>
        <Etiquette>{cadre.source}</Etiquette>
      </footer>
    </div>
  );
}

function Entree({
  surtitre,
  titre,
  chapeau,
}: {
  surtitre: string;
  titre: string;
  chapeau?: string;
}) {
  return (
    <div className={styles.entree}>
      <Etiquette className={styles.surtitre}>{surtitre}</Etiquette>
      <h2 className={cn(styles.titre, titre.length > 38 && styles.titreLong)}>{titre}</h2>
      {chapeau ? <p className={styles.chapeau}>{chapeau}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Images et graphiques
// ---------------------------------------------------------------------------

/**
 * Une quantité en silhouettes : on compte des bonshommes, on ne déchiffre pas
 * un nombre. Les silhouettes claires disent le reste d'un tout (les familles
 * de l'école qui n'adhèrent pas encore).
 */
function Silhouettes({
  compte,
  picto,
  legende,
  nom,
}: {
  compte: Compte;
  picto: PictoId;
  /** Ce que dit l'image, pour qui ne la voit pas. */
  legende: string;
  /** « bénévoles », « familles » : ce que vaut une silhouette quand elle en vaut plusieurs. */
  nom: string;
}) {
  const total = compte.pleines + compte.claires;
  return (
    <div className={styles.silhouettes}>
      <div
        className={cn(
          styles.rangs,
          total <= 18 ? styles.rangsLarges : total <= 36 && styles.rangsMoyens,
        )}
        role="img"
        aria-label={legende}
      >
        {Array.from({ length: total }, (_, index) => (
          <Picto
            key={index}
            id={picto}
            className={index < compte.pleines ? undefined : styles.claire}
          />
        ))}
      </div>
      {compte.unite > 1 ? (
        <Etiquette className={styles.legende}>
          1 silhouette = {compte.unite} {nom}
        </Etiquette>
      ) : null}
    </div>
  );
}

/**
 * Classement en barres : une seule série, donc une seule couleur. La valeur
 * est écrite au bout de chaque barre — la salle n'a pas de souris pour la
 * survoler — et reprise dans un tableau pour les lecteurs d'écran.
 */
function Barres({
  titre,
  lignes,
}: {
  titre: string;
  lignes: (LigneClassement & { ancien?: boolean })[];
}) {
  const max = Math.max(1, ...lignes.map((ligne) => ligne.valeur));
  return (
    <figure className={styles.graphique}>
      <Etiquette>{titre}</Etiquette>
      <div className={styles.barres} aria-hidden="true">
        {lignes.map((ligne, index) => (
          <div key={index} className={styles.barre} title={`${ligne.nom} : ${ligne.etiquette}`}>
            <span className={styles.nom}>{ligne.nom}</span>
            <span className={styles.piste}>
              <span
                className={cn(styles.trait, ligne.ancien && styles.traitAncien)}
                style={{ width: `calc(${(ligne.valeur / max).toFixed(4)} * (100% - 6.2em))` }}
              />
              <span className={styles.valeur}>{ligne.etiquette}</span>
            </span>
          </div>
        ))}
      </div>
      <table className={styles.lecteur}>
        <caption>{titre}</caption>
        <tbody>
          {lignes.map((ligne, index) => (
            <tr key={index}>
              <th scope="row">{ligne.nom}</th>
              <td>{ligne.etiquette}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function Jauge({ part, gauche, droite }: { part: number; gauche: string; droite: string }) {
  const pourcent = Math.max(0, Math.min(100, part * 100));
  return (
    <div className={styles.jauge} role="img" aria-label={`${gauche} : ${droite}`}>
      <div className={styles.jaugeLegende}>
        <span>{gauche}</span>
        <span className={styles.valeur}>{droite}</span>
      </div>
      <div className={styles.jaugePiste}>
        <div className={styles.jaugePart} style={{ width: `${pourcent.toFixed(2)}%` }} />
      </div>
    </div>
  );
}

/**
 * Ce qui est entré, ce qui est sorti, et l'écart entre les deux : la seule
 * image dont une assemblée a besoin pour comprendre des comptes. Les deux
 * barres partagent la même échelle ; l'écart est hachuré au bout de la plus
 * courte, là où l'œil le cherche.
 */
function Balance({ page }: { page: Extract<PageBilan, { type: "comptes" }> }) {
  const max = Math.max(1, page.recettesCents, page.depensesCents);
  const ecart = Math.abs(page.recettesCents - page.depensesCents) / max;
  const lignes = [
    { nom: "Ce qui est entré", valeur: page.recettes, part: page.recettesCents / max, sorti: false },
    { nom: "Ce qui est sorti", valeur: page.depenses, part: page.depensesCents / max, sorti: true },
  ];
  return (
    <div
      className={styles.balance}
      role="img"
      aria-label={`Recettes : ${page.recettes}. Dépenses : ${page.depenses}. ${page.phrase}`}
    >
      {lignes.map((ligne) => {
        // L'écart se lit au bout de la barre la plus courte.
        const courte = ligne.sorti === page.resultatPositif && ecart > 0.004;
        return (
          <div key={ligne.nom} className={styles.balanceLigne}>
            <span className={styles.intertitre}>{ligne.nom}</span>
            <span className={styles.balancePiste}>
              <span
                className={cn(styles.balanceTrait, ligne.sorti && styles.balanceSorti)}
                style={{ width: `calc(${ligne.part.toFixed(4)} * (100% - 9.5em))` }}
              />
              {courte ? (
                <span
                  className={styles.balanceEcart}
                  style={{ width: `calc(${ecart.toFixed(4)} * (100% - 9.5em))` }}
                />
              ) : null}
              <span className={styles.nombre}>{ligne.valeur}</span>
            </span>
          </div>
        );
      })}
      {ecart > 0.004 ? (
        <p className={styles.balanceReste}>
          <span className={styles.balanceCle} />
          {page.resultatPositif ? "Il reste" : "Il manque"}{" "}
          <strong className={styles.nombre}>{page.ecart}</strong>
        </p>
      ) : null}
    </div>
  );
}

/**
 * Résultats de part et d'autre d'un axe : un bénéfice part à droite, un
 * coût à gauche. Le sens et le signe écrit portent l'information ; la
 * couleur reste la même, pour qu'on n'ait pas à la déchiffrer.
 */
function Ecarts({
  lignes,
}: {
  lignes: { nom: string; netCents: number; etiquette: string; detail: string }[];
}) {
  const plus = Math.max(0, ...lignes.map((ligne) => ligne.netCents));
  const moins = Math.max(0, ...lignes.map((ligne) => -ligne.netCents));
  const etendue = Math.max(1, plus + moins);
  const zero = (moins / etendue) * 100;
  // La place des valeurs écrites, de chaque côté où il y en a.
  const marges = { left: moins > 0 ? "6.4em" : 0, right: "6.4em" };
  return (
    <figure className={styles.graphique}>
      <div className={styles.ecarts} aria-hidden="true">
        {lignes.map((ligne, index) => {
          const largeur = (Math.abs(ligne.netCents) / etendue) * 100;
          const positif = ligne.netCents >= 0;
          return (
            <div key={index} className={styles.ecart} title={`${ligne.nom} : ${ligne.detail}`}>
              <span className={styles.nom}>{ligne.nom}</span>
              <span className={styles.ecartPiste}>
                <span style={{ position: "absolute", top: 0, bottom: 0, ...marges }}>
                  <span className={styles.ecartAxe} style={{ left: `${zero.toFixed(3)}%` }} />
                  <span
                    className={cn(
                      styles.ecartTrait,
                      positif ? styles.ecartPlus : styles.ecartMoins,
                    )}
                    style={
                      positif
                        ? { left: `${zero.toFixed(3)}%`, width: `${largeur.toFixed(3)}%` }
                        : {
                            right: `${(100 - zero).toFixed(3)}%`,
                            width: `${largeur.toFixed(3)}%`,
                          }
                    }
                  />
                  <span
                    className={cn(styles.valeur, styles.ecartValeur)}
                    style={
                      positif
                        ? { left: `${(zero + largeur).toFixed(3)}%` }
                        : { right: `${(100 - zero + largeur).toFixed(3)}%` }
                    }
                  >
                    {ligne.etiquette}
                  </span>
                </span>
              </span>
            </div>
          );
        })}
      </div>
      <table className={styles.lecteur}>
        <caption>Résultat de chaque manifestation</caption>
        <tbody>
          {lignes.map((ligne, index) => (
            <tr key={index}>
              <th scope="row">{ligne.nom}</th>
              <td>
                {ligne.etiquette} ({ligne.detail})
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function Chiffre({ chiffre }: { chiffre: ChiffreCle }) {
  return (
    <div className={styles.chiffre}>
      <Picto id={chiffre.picto} className={styles.chiffrePicto} />
      <span className={styles.nombre}>{chiffre.valeur}</span>
      <span className={styles.intertitre}>{chiffre.libelle}</span>
      {chiffre.detail ? (
        <span className={cn(styles.italique, styles.detail)}>{chiffre.detail}</span>
      ) : null}
    </div>
  );
}

function Jour({ jour, mois }: { jour: string; mois: string }) {
  return (
    <span className={styles.jour}>
      <span className={styles.nombre}>{jour}</span>
      <Etiquette>{mois}</Etiquette>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

function Une({ page, cadre }: { page: Extract<PageBilan, { type: "une" }>; cadre: Cadre }) {
  const { identite } = cadre;
  const ecole =
    identite.schoolName && identite.schoolName !== "Votre établissement"
      ? identite.schoolName
      : "";
  return (
    <div className={cn(styles.feuille, styles.une)}>
      {/* Le bandeau de titre, à fond perdu, dans la couleur de l'école. */}
      <div className={styles.bandeTitre}>
        <div className={styles.bandeLogo}>
          {identite.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={identite.logoUrl} alt="" />
          ) : null}
          <div>
            <p className={styles.intertitre}>{identite.associationName}</p>
            {ecole ? <Etiquette>{ecole}</Etiquette> : null}
          </div>
        </div>
        <h1 className={styles.nomJournal}>Le Bilan</h1>
        <div className={styles.bandeAnnee}>
          <Etiquette>Année scolaire</Etiquette>
          <span className={styles.nombre}>{cadre.annee}</span>
        </div>
      </div>
      <div className={styles.bandeau}>
        <Etiquette>Édition de l’assemblée générale</Etiquette>
        <Etiquette>{page.ligneDate}</Etiquette>
      </div>
      <div className={cn(styles.uneCorps, page.enBref.length === 0 && styles.uneSeule)}>
        <div className={styles.uneArticle}>
          <h2 className={cn(styles.manchette, page.manchette.length > 62 && styles.manchetteLongue)}>
            {page.manchette}
          </h2>
          <p className={styles.uneChapo}>{page.chapo}</p>
          {page.emblemes.length > 0 ? (
            <ul className={styles.emblemes}>
              {page.emblemes.map((embleme) => (
                <li key={embleme.mot}>
                  <Picto id={embleme.picto} />
                  <Etiquette>{embleme.mot}</Etiquette>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {page.enBref.length > 0 ? (
          <aside className={styles.enBref}>
            <Etiquette className={styles.surtitre}>L’année en bref</Etiquette>
            {page.enBref.map((chiffre, index) => (
              <div
                key={index}
                className={cn(styles.bref, chiffre.valeur.length > 6 && styles.brefLong)}
              >
                <Picto id={chiffre.picto} />
                <span className={styles.nombre}>{chiffre.valeur}</span>
                <span className={styles.intertitre}>{chiffre.libelle}</span>
              </div>
            ))}
          </aside>
        ) : null}
      </div>
      <nav className={styles.sommaireBande} aria-label="Dans ce numéro">
        <Etiquette>Dans ce numéro</Etiquette>
        <ol className={styles.sommaire}>
          {page.sommaire.map((ligne) => (
            <li key={ligne.titre}>
              <span>{ligne.titre}</span>
              <span>{ligne.folio}</span>
            </li>
          ))}
        </ol>
      </nav>
      <footer className={styles.pied} style={{ marginTop: "0.7em" }}>
        <Etiquette>Le bilan de l’année</Etiquette>
        <Etiquette>{cadre.source}</Etiquette>
      </footer>
    </div>
  );
}

function Edito({ page }: { page: Extract<PageBilan, { type: "edito" }> }) {
  const longueur = page.paragraphes.join(" ").length;
  // Le corps du texte suit sa longueur : un mot de trois phrases remplit la
  // page comme un édito de trente lignes, sans que rien ne déborde.
  const taille =
    longueur <= 380
      ? styles.editoCourt
      : longueur <= 640
        ? styles.editoBref
        : longueur <= 950
          ? undefined
          : longueur <= 1350
            ? styles.editoMoyen
            : styles.editoLong;
  return (
    <div className={styles.edito}>
      <div className={styles.editoMarge}>
        <div className={styles.entree}>
          <Etiquette>L’édito</Etiquette>
          <h2 className={cn(styles.titre, styles.editoTitre)}>Le mot du bureau</h2>
        </div>
        {page.signataire ? (
          <div className={styles.signature}>
            <span className={styles.intertitre}>{page.signataire}</span>
            {page.fonction ? <Etiquette>{page.fonction}</Etiquette> : null}
          </div>
        ) : null}
      </div>
      <div className={cn(styles.editoTexte, taille)} lang="fr">
        {page.paragraphes.map((paragraphe, index) => (
          <p key={index}>{paragraphe}</p>
        ))}
      </div>
    </div>
  );
}

function Chiffres({ page }: { page: Extract<PageBilan, { type: "chiffres" }> }) {
  const n = page.chiffres.length;
  const grille = n === 2 ? styles.chiffres2 : n === 4 ? styles.chiffres4 : styles.chiffres3;
  return (
    <div className={styles.disposition}>
      <Entree surtitre="Repères" titre="L’année en un coup d’œil" />
      <div className={cn(styles.chiffres, grille, n >= 4 && styles.chiffresDenses)}>
        {page.chiffres.map((chiffre, index) => (
          <Chiffre key={index} chiffre={chiffre} />
        ))}
      </div>
    </div>
  );
}

function Role({ page }: { page: Extract<PageBilan, { type: "role" }> }) {
  return (
    <div className={styles.disposition}>
      <Entree surtitre="Repères" titre="À quoi sert notre association" />
      <div className={styles.colonnes}>
        {page.missions.map((mission) => (
          <div key={mission.titre} className={styles.colonne}>
            <Picto id={mission.picto} className={styles.colonnePicto} />
            <h3 className={styles.intertitre}>{mission.titre}</h3>
            <p>{mission.texte}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Agenda({ page }: { page: Extract<PageBilan, { type: "agenda" }> }) {
  const chapeau = [
    `${page.total} manifestations, mois après mois.`,
    page.annulations > 0
      ? page.annulations === 1
        ? "Une autre a dû être annulée."
        : `${page.annulations} autres ont dû être annulées.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={styles.disposition}>
      <Entree surtitre="Calendrier" titre="Le fil de l’année" chapeau={chapeau} />
      <ol className={styles.frise}>
        {page.mois.map((mois) => (
          <li
            key={mois.nom}
            className={cn(styles.moisFrise, mois.evenements.length === 0 && styles.moisVide)}
          >
            <Etiquette>{mois.nom}</Etiquette>
            <span className={styles.rail} aria-hidden="true" />
            <ul className={styles.rendezVous}>
              {mois.evenements.map((evenement, index) => (
                <li key={`${evenement.titre}-${index}`}>
                  <span className={styles.nombre}>{evenement.jour}</span>
                  <span className={styles.intertitre}>{evenement.titre}</span>
                  {evenement.benevoles > 0 ? (
                    <span className={styles.aide}>
                      <Picto id="personne" />
                      <span aria-hidden="true">{evenement.benevoles}</span>
                      {/* Le nombre seul ne dit rien à qui ne voit pas la silhouette. */}
                      <span className={styles.lecteur}>
                        {evenement.benevoles} bénévole{evenement.benevoles > 1 ? "s" : ""}
                      </span>
                    </span>
                  ) : null}
                </li>
              ))}
              {mois.enPlus > 0 ? (
                <li className={styles.italique}>
                  et {mois.enPlus} autre{mois.enPlus > 1 ? "s" : ""}
                </li>
              ) : null}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}

function TempsForts({ page }: { page: Extract<PageBilan, { type: "tempsForts" }> }) {
  if (page.items.length === 1) {
    const item = page.items[0];
    return (
      <div className={styles.disposition}>
        <Entree surtitre="Temps fort" titre={item.titre} />
        <div className={cn(styles.recitSeul, !item.photo && styles.recitSansCliche)}>
          {item.photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className={styles.cliche} src={item.photo} alt="" />
          ) : null}
          <div className={styles.texte}>
            {item.date ? <Etiquette className={styles.surtitre}>{item.date}</Etiquette> : null}
            <p>{item.texte}</p>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className={styles.disposition}>
      <Entree surtitre="Retour sur" titre="Les temps forts" />
      <div
        className={cn(
          styles.recits,
          // Le grand corps n'est donné qu'à des récits courts et sans photo :
          // un titre de trois lignes ou un texte long le feraient déborder.
          page.items.every(
            (item) => !item.photo && item.titre.length <= 28 && item.texte.length <= 220,
          ) && styles.recitsSansCliche,
        )}
      >
        {page.items.map((item, index) => (
          <article
            key={index}
            className={cn(styles.recit, item.photo && styles.recitAvecCliche)}
          >
            {item.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className={styles.cliche} src={item.photo} alt="" />
            ) : null}
            <div className={styles.entree}>
              {item.date ? <Etiquette className={styles.surtitre}>{item.date}</Etiquette> : null}
              <h3 className={styles.intertitre}>{item.titre}</h3>
            </div>
            <p>{item.texte}</p>
          </article>
        ))}
      </div>
    </div>
  );
}

function Benevoles({ page }: { page: Extract<PageBilan, { type: "benevoles" }> }) {
  return (
    <div className={styles.disposition}>
      <Entree surtitre="Coup de chapeau" titre={`${page.personnes} parents ont donné de leur temps`} />
      <div className={styles.volets}>
        <div className={styles.aplat}>
          <span className={styles.nombre}>{page.personnes}</span>
          <span className={styles.intertitre}>bénévoles mobilisés</span>
          <p>{page.detail}</p>
          {page.heures ? (
            <p className={styles.aplatFait}>
              <Picto id="horloge" />
              <span>
                <strong>{page.heures}</strong> données
              </span>
            </p>
          ) : null}
        </div>
        <div className={styles.voletPreuve}>
          <Silhouettes
            compte={page.silhouettes}
            picto="personne"
            nom="bénévoles"
            legende={`${page.personnes} bénévoles`}
          />
          {page.classement.length >= 2 ? (
            <Barres titre="Bénévoles par manifestation" lignes={page.classement} />
          ) : null}
          {page.places ? (
            <Jauge
              part={page.places.pourvues / page.places.ouvertes}
              gauche="Places de bénévoles pourvues"
              droite={`${page.places.pourvues} sur ${page.places.ouvertes}`}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Adherents({
  page,
  annee,
}: {
  page: Extract<PageBilan, { type: "adherents" }>;
  annee: string;
}) {
  const titre = page.taux
    ? `${page.taux.pourcent} % des familles de l’école adhèrent`
    : `${page.actifs} familles nous soutiennent`;
  return (
    <div className={styles.disposition}>
      <Entree surtitre="Adhésions" titre={titre} />
      <div className={styles.volets}>
        <div className={styles.aplat}>
          <span className={styles.nombre}>{page.actifs}</span>
          <span className={styles.intertitre}>familles adhérentes</span>
          {page.comparaison ? <p>{page.comparaison.phrase}</p> : null}
          {page.taux ? <p>sur {page.taux.familles} familles dans l’établissement</p> : null}
        </div>
        <div className={styles.voletPreuve}>
          <Silhouettes
            compte={page.silhouettes}
            picto="foyer"
            nom="familles"
            legende={
              page.taux
                ? `${page.actifs} familles adhérentes sur ${page.taux.familles}`
                : `${page.actifs} familles adhérentes`
            }
          />
          {page.comparaison ? (
            <Barres
              titre="D’une année sur l’autre"
              lignes={[
                {
                  nom: annee,
                  valeur: page.comparaison.actuel,
                  etiquette: String(page.comparaison.actuel),
                },
                {
                  nom: page.comparaison.annee,
                  valeur: page.comparaison.avant,
                  etiquette: String(page.comparaison.avant),
                  ancien: true,
                },
              ]}
            />
          ) : null}
          {page.cotisations || page.dons ? (
            <div className={styles.faits}>
              {page.cotisations ? (
                <div className={styles.fait}>
                  <span>Cotisations réglées</span>
                  <strong>{page.cotisations}</strong>
                </div>
              ) : null}
              {page.dons ? (
                <div className={styles.fait}>
                  <span>Dons joints aux adhésions</span>
                  <strong>{page.dons}</strong>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Comptes({ page }: { page: Extract<PageBilan, { type: "comptes" }> }) {
  return (
    <div className={styles.comptes}>
      <Entree surtitre="Rapport financier" titre="Les comptes de l’année" chapeau={page.phrase} />
      <Balance page={page} />
      <div className={styles.postes}>
        {page.parRecettes.length > 0 ? (
          <Barres titre="D’où vient l’argent" lignes={page.parRecettes} />
        ) : (
          <span />
        )}
        {page.parDepenses.length > 0 ? (
          <Barres titre="Où il est allé" lignes={page.parDepenses} />
        ) : (
          <span />
        )}
      </div>
      <div className={styles.notes}>
        {page.tresorerie ? (
          <span>
            {page.tresorerieLibelle}&nbsp;: <strong>{page.tresorerie}</strong>
          </span>
        ) : null}
        {page.comparaison ? <span>{page.comparaison}</span> : null}
        {page.brouillons > 0 ? (
          <span className={styles.reserve}>
            {page.brouillons} écriture{page.brouillons > 1 ? "s" : ""} en brouillon{" "}
            {page.brouillons > 1 ? "ne sont pas comptées" : "n’est pas comptée"}.
          </span>
        ) : null}
      </div>
    </div>
  );
}

function Manifestations({ page }: { page: Extract<PageBilan, { type: "manifestations" }> }) {
  return (
    <div className={styles.disposition}>
      <Entree
        surtitre="Rapport financier"
        titre="Ce que chaque manifestation a rapporté"
        chapeau={`À droite du trait, un bénéfice ; à gauche, un coût. Ensemble : ${page.total}.`}
      />
      <div className={styles.cadreGraphique}>
        <Ecarts lignes={page.lignes} />
      </div>
    </div>
  );
}

function Actions({ page }: { page: Extract<PageBilan, { type: "actions" }> }) {
  return (
    <div className={styles.disposition}>
      <Entree
        surtitre="Où va l’argent"
        titre={
          page.total ? `${page.total} pour les élèves et l’école` : "Ce que nous avons financé"
        }
      />
      <ul
        className={cn(
          styles.registre,
          page.items.length > 4 && styles.registreDense,
          page.items.length > 6 && styles.registreDouble,
        )}
      >
        {page.items.map((item, index) => (
          <li key={index} className={styles.ligne}>
            <span className={styles.intertitre}>{item.libelle}</span>
            {item.montant ? <span className={styles.valeur}>{item.montant}</span> : null}
            {item.detail ? (
              <span className={cn(styles.italique, styles.detail)}>{item.detail}</span>
            ) : null}
            {item.part !== null ? (
              <span className={styles.lignePart} aria-hidden="true">
                <span style={{ width: `${(item.part * 100).toFixed(2)}%` }} />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Equipe({ page }: { page: Extract<PageBilan, { type: "equipe" }> }) {
  return (
    <div className={styles.disposition}>
      <Entree
        surtitre="L’équipe"
        titre="Celles et ceux qui ont porté l’année"
        chapeau={page.faits.length > 0 ? `${page.faits.join(", ")}.` : undefined}
      />
      <ul
        className={cn(
          styles.equipe,
          page.membres.length <= 4
            ? styles.equipeGrande
            : page.membres.length <= 9 && styles.equipeMoyenne,
        )}
      >
        {page.membres.map((membre, index) => (
          <li key={`${membre.nom}-${index}`} className={styles.membre}>
            <Picto id="personne" />
            <div>
              <span className={styles.intertitre}>{membre.nom}</span>
              {membre.role ? <Etiquette>{membre.role}</Etiquette> : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Projets({ page }: { page: Extract<PageBilan, { type: "projets" }> }) {
  const seule = page.projets.length === 0 || page.aVenir.length === 0;
  return (
    <div className={styles.disposition}>
      <Entree surtitre="Et maintenant" titre="L’an prochain" />
      <div className={cn(styles.suite, seule && styles.suiteSeule)}>
        {page.projets.length > 0 ? (
          <ol className={cn(styles.projets, page.projets.length > 3 && styles.projetsNombreux)}>
            {page.projets.map((projet, index) => (
              <li key={index} className={styles.projet}>
                <span className={styles.nombre}>{index + 1}</span>
                <h3 className={styles.intertitre}>{projet.titre}</h3>
                {projet.texte ? <p>{projet.texte}</p> : null}
              </li>
            ))}
          </ol>
        ) : null}
        {page.aVenir.length > 0 ? (
          <div className={styles.calendrier}>
            <Etiquette>Déjà au calendrier</Etiquette>
            {page.aVenir.map((evenement, index) => (
              <div key={`${evenement.titre}-${index}`} className={styles.date}>
                <Jour jour={evenement.jour} mois={evenement.mois} />
                <span className={styles.intertitre}>{evenement.titre}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Merci({
  page,
  identite,
}: {
  page: Extract<PageBilan, { type: "merci" }>;
  identite: BilanIdentite;
}) {
  return (
    <div className={styles.merci}>
      <div className={cn(styles.aplat, styles.merciAplat)}>
        <div>
          <p className={styles.merciMot}>
            Merci<span>.</span>
          </p>
          <p
            className={cn(
              styles.merciTexte,
              page.texte.length > 520
                ? styles.merciTresLong
                : page.texte.length > 330 && styles.merciLong,
            )}
          >
            {page.texte}
          </p>
        </div>
        <div className={styles.merciSigne}>
          <span className={styles.intertitre}>{identite.associationName}</span>
          {page.contact ? <Etiquette>{page.contact}</Etiquette> : null}
        </div>
      </div>
      <div className={styles.rejoindre}>
        <Etiquette className={styles.surtitre}>Trois façons de prendre part</Etiquette>
        <ul className={styles.facons}>
          {page.facons.map((facon) => (
            <li key={facon.titre} className={styles.facon}>
              <Picto id={facon.picto} />
              <div>
                <h3 className={styles.intertitre}>{facon.titre}</h3>
                <p>{facon.texte}</p>
              </div>
            </li>
          ))}
        </ul>
        {page.joinUrl ? (
          <div className={styles.code}>
            <QRCodeSVG value={page.joinUrl} level="M" marginSize={0} fgColor={ENCRE} bgColor="#ffffff" />
            <div>
              <Etiquette>Nous rejoindre</Etiquette>
              <p className={styles.adresse}>{page.joinLabel}</p>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Contenu({ page, cadre }: { page: PageBilan; cadre: Cadre }) {
  switch (page.type) {
    case "edito":
      return <Edito page={page} />;
    case "chiffres":
      return <Chiffres page={page} />;
    case "role":
      return <Role page={page} />;
    case "agenda":
      return <Agenda page={page} />;
    case "tempsForts":
      return <TempsForts page={page} />;
    case "benevoles":
      return <Benevoles page={page} />;
    case "adherents":
      return <Adherents page={page} annee={cadre.annee} />;
    case "comptes":
      return <Comptes page={page} />;
    case "manifestations":
      return <Manifestations page={page} />;
    case "actions":
      return <Actions page={page} />;
    case "equipe":
      return <Equipe page={page} />;
    case "projets":
      return <Projets page={page} />;
    case "merci":
      return <Merci page={page} identite={cadre.identite} />;
    case "une":
      return null;
  }
}

/** Une page du bilan, à la largeur de son conteneur. */
export function PageDuBilan({
  page,
  identite,
  annee,
  source,
  className,
}: Cadre & { page: PageBilan; className?: string }) {
  const cadre: Cadre = { identite, annee, source };
  return (
    <section
      className={cn(styles.page, className)}
      style={varsEncres(identite)}
      aria-label={`${page.rubrique}, page ${page.folio}`}
    >
      {page.type === "une" ? (
        <Une page={page} cadre={cadre} />
      ) : (
        <Feuille page={page} cadre={cadre}>
          <Contenu page={page} cadre={cadre} />
        </Feuille>
      )}
    </section>
  );
}
