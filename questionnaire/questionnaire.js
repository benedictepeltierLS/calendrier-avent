// Questionnaire de création d'un calendrier « amoureux » (24 cases).
// Les réponses et les photos vont dans la base (fonctions q_* de supabase/003_questionnaire.sql),
// sous le code du lien (?q=CODE). Sauvegarde automatique, reprise possible depuis n'importe quel appareil.
(function () {
  "use strict";

  // ------------------------------------------------------------ typographie française des textes de la page
  function fr(s) {
    return String(s)
      .replace(/'/g, "’")
      .replace(/ ([?!;])/g, " $1")
      .replace(/ :/g, " :")
      .replace(/« /g, "« ").replace(/ »/g, " »")
      .replace(/\.\.\./g, "…");
  }

  // ------------------------------------------------------------ le contenu du questionnaire
  // Types de champ : texte, long, date, heure, choix, photo, photos (n), lignes (n lignes de colonnes).
  // requis : sans cette réponse, la case ne peut pas être faite. Le reste est facultatif : on s'en charge.
  const BASES = {
    id: "bases", titre: "Pour commencer", intro: "Les informations générales du calendrier.",
    champs: [
      { id: "votre_prenom", type: "texte", label: "Votre prénom", aide: "Tel qu'il apparaîtra dans les messages du calendrier.", requis: true },
      { id: "son_prenom", type: "texte", label: "Le prénom de votre chérie", requis: true },
      { id: "surnom", type: "texte", label: "Le petit nom que vous lui donnez", aide: "Facultatif. Nous l'utiliserons dans les textes des jeux." },
      { id: "contact", type: "texte", label: "Votre e-mail ou votre téléphone", aide: "Pour vous envoyer le lien du calendrier et vous poser une question si besoin.", requis: true },
      { id: "titre", type: "texte", label: "Le titre du calendrier", aide: "Facultatif. Par exemple « Mon amour d'Avent » ou « 24 jours pour toi ». Sinon, nous en proposons un." },
      { id: "debut", type: "date", label: "Le jour où s'ouvre la première case", aide: "En général le 1er décembre. Une case s'ouvre ensuite chaque jour pendant 24 jours.", requis: true },
      { id: "heure", type: "heure", label: "L'heure d'ouverture des cases", aide: "Par exemple 7 h, pour la découvrir au réveil." },
      { id: "lieu", type: "texte", label: "Dans quelle ville et quel pays vit-elle ?", aide: "Pour que les cases s'ouvrent à son heure à elle." },
      { id: "ton", type: "choix", label: "Le ton des textes", requis: true, options: [
        "Tendre et romantique", "Drôle et complice", "Un peu coquin (toujours suggéré, jamais cru)"] },
      { id: "apparence", type: "choix", label: "L'apparence du calendrier", options: [
        "Nuit d'hiver : bleu nuit, or et neige", "Botanique : papier crème, portes vert sapin", "Botanique avec un petit chat", "Choisissez pour moi"] },
      { id: "fond", type: "photo", label: "Une photo en fond d'écran", aide: "Facultatif. Une jolie photo d'elle ou de vous deux, en hauteur de préférence. Sinon, le décor de l'apparence choisie." },
      { id: "telephone", type: "choix", label: "Elle jouera surtout sur", options: ["iPhone", "Téléphone Android", "Ordinateur", "Je ne sais pas"] },
    ],
  };

  const CASES = [
    { n: 1, titre: "Le mot gelé", jeu: "Un mot est pris dans la glace : elle propose des mots, les lettres bien placées deviennent dorées, comme au Motus.",
      champs: [
        { id: "c01_mot", type: "texte", label: "Le mot à deviner (5 à 10 lettres)", aide: "Un mot qui compte pour vous deux : le nom de votre premier restaurant, de votre ville de rencontre, un surnom…", requis: true, max: 10 },
        { id: "c01_def", type: "texte", label: "Une petite définition ou un indice", aide: "Une phrase qu'elle seule peut comprendre. Exemple : « Là où tout a commencé ! »" },
      ] },
    { n: 2, titre: "Le memory de nous deux", jeu: "Elle retourne les cartes deux par deux pour reformer 8 paires de vos photos, contre la montre.",
      champs: [{ id: "c02", type: "photos", n: 8, label: "8 photos de vous deux (ou d'elle)", aide: "8 photos différentes, de préférence avec des visages bien visibles. Elles seront recadrées en carré.", requis: true }] },
    { n: 3, titre: "Le message codé", jeu: "Chaque lettre de votre message est remplacée par un symbole : elle doit le décoder.",
      champs: [
        { id: "c03_phrase", type: "texte", label: "Votre message secret (60 caractères au plus)", aide: "Exemple : « J'ai hâte de passer Noël avec toi ».", requis: true, max: 60 },
        { id: "c03_indice", type: "texte", label: "Un indice pour l'aider", aide: "Facultatif. Exemple : « Ce que je pense chaque matin… »" },
      ] },
    { n: 4, titre: "Le quiz chrono", jeu: "10 questions à 4 choix, 15 secondes chacune, sur un thème qu'elle connaît par cœur.",
      champs: [
        { id: "c04_theme", type: "texte", label: "Le thème du quiz", aide: "Sa ville, sa région, son pays d'origine, sa série préférée, son sport, sa passion…", requis: true },
        { id: "c04_questions", type: "lignes", n: 10, label: "Vos questions, si vous voulez les écrire", aide: "Facultatif : sinon nous écrivons les 10 questions sur le thème choisi.",
          colonnes: [{ id: "q", label: "Question" }, { id: "bonne", label: "Bonne réponse" }, { id: "fausses", label: "3 fausses réponses (facultatif)" }] },
      ] },
    { n: 5, titre: "Les trois cadenas du voyage", jeu: "Un petit escape game : trois devinettes, trois cadenas, et à chaque cadenas ouvert, une photo de vous dévoilée.",
      champs: [{ id: "c05", type: "lignes", n: 3, requis: true, label: "Trois voyages ou sorties que vous avez faits ensemble, dans l'ordre",
        aide: "Pour chacun : le lieu, un détail qui l'aidera, et une photo de vous là-bas.",
        colonnes: [{ id: "lieu", label: "Le lieu", requis: true }, { id: "detail", label: "Un souvenir ou un détail de ce voyage" }, { id: "photo", type: "photo", label: "La photo", requis: true }] }] },
    { n: 6, titre: "Films cultes en émojis", jeu: "8 films ou séries racontés en émojis : elle doit écrire les titres.",
      champs: [{ id: "c06", type: "lignes", n: 8, label: "8 films ou séries qu'elle adore (ou que vous avez vus ensemble)", requis: true,
        colonnes: [{ id: "titre", label: "Titre" }] }] },
    { n: 7, titre: "Rébus en images", jeu: "8 rébus dessinés : elle dit les images à voix haute et trouve les mots de votre histoire.",
      champs: [{ id: "c07", type: "lignes", n: 8, label: "Des mots de votre histoire à transformer en rébus",
        aide: "Facultatif : le nom de votre animal, de votre rue, votre plat préféré, un lieu… Sinon nous choisissons des mots d'amour et de Noël.",
        colonnes: [{ id: "mot", label: "Mot ou expression" }] }] },
    { n: 8, titre: "L'enquête : qui a volé mon cœur ?", jeu: "Une grille de logique : avec les indices, elle doit trouver le coupable parmi 5 suspects… et c'est vous !",
      champs: [
        { id: "c08_rivaux", type: "lignes", n: 4, label: "4 autres suspects", aide: "Ses coups de cœur de célébrités (acteurs, chanteurs, sportifs) ou des personnages de séries qu'elle adore.", requis: true,
          colonnes: [{ id: "nom", label: "Nom" }] },
        { id: "c08_details", type: "long", label: "Quelques détails sur vous deux", aide: "Facultatif : lieu de votre premier rendez-vous, votre petit défaut, votre plus belle bêtise… Ils serviront d'indices." },
      ] },
    { n: 9, titre: "Blind test de vos chansons", jeu: "10 extraits de musique : elle doit retrouver le bon titre le plus vite possible.",
      champs: [{ id: "c09", type: "lignes", n: 10, requis: true, label: "10 chansons de votre histoire",
        aide: "Votre chanson, celle de votre premier slow, ses préférées… Indiquez bien le titre et l'artiste.",
        colonnes: [{ id: "titre", label: "Titre", requis: true }, { id: "artiste", label: "Artiste", requis: true }] }] },
    { n: 10, titre: "Le Simon des clochettes", jeu: "Un jeu de mémoire : répéter une mélodie de clochettes qui s'allonge à chaque tour.", rien: true },
    { n: 11, titre: "Le sudoku", jeu: "Une grille de sudoku à remplir.", rien: true },
    { n: 12, titre: "Le taquin", jeu: "Une photo découpée en 16 morceaux mélangés : elle doit la reconstituer.",
      champs: [
        { id: "c12_photo", type: "photo", label: "Une photo de vous deux", aide: "Une photo nette et colorée, recadrée en carré. Elle la découvrira en entier à la fin.", requis: true },
        { id: "c12_titre", type: "texte", label: "Un petit titre pour cette photo", aide: "Facultatif. Exemple : « Notre plus beau week-end »." },
      ] },
    { n: 13, titre: "Le coffre à code en photos", jeu: "Le coffre s'ouvre avec un code de 5 photos parmi 7, à deviner comme au Mastermind.",
      champs: [
        { id: "c13", type: "photos", n: 7, label: "7 petites photos de visages", aide: "Vous, elle, vos amis, votre famille, vos animaux… 7 visages différents, recadrés en rond.", requis: true },
        { id: "c13_titre", type: "texte", label: "Un nom pour le coffre", aide: "Facultatif. Exemple : « Le coffre de la bande »." },
      ] },
    { n: 14, titre: "Les mots croisés", jeu: "Une grille de mots croisés sur son métier ou sa passion.",
      champs: [
        { id: "c14_theme", type: "texte", label: "Son métier ou sa passion", requis: true },
        { id: "c14_mots", type: "long", label: "Des mots de ce domaine, si vous en avez", aide: "Facultatif : nous écrivons la grille et les définitions." },
      ] },
    { n: 15, titre: "Les 7 différences", jeu: "Deux versions d'une même photo : elle doit trouver les 7 différences, contre la montre.",
      champs: [{ id: "c15_photo", type: "photo", label: "Une photo pleine de détails", aide: "Une photo de groupe, une pièce de la maison, un paysage… Nous faisons nous-mêmes les retouches.", requis: true }] },
    { n: 16, titre: "Le compte est bon", jeu: "Atteindre un nombre avec 6 plaques et les 4 opérations.", rien: true },
    { n: 17, titre: "Les bougies magiques", jeu: "Un casse-tête de logique : allumer toutes les bougies.", rien: true },
    { n: 18, titre: "Une photo, une légende", jeu: "8 photos de vous : pour chacune, elle doit retrouver la vraie légende parmi 4.",
      champs: [{ id: "c18", type: "lignes", n: 8, requis: true, label: "8 photos et leur vraie légende",
        aide: "Une légende courte et drôle, qui rappelle le moment. Nous inventons les fausses légendes.",
        colonnes: [{ id: "photo", type: "photo", label: "La photo", requis: true }, { id: "legende", label: "La vraie légende", requis: true }, { id: "fausses", label: "Des fausses légendes (facultatif)" }] }] },
    { n: 19, titre: "Le grand quiz de nous deux", jeu: "10 questions sur votre histoire, 20 secondes chacune.",
      champs: [{ id: "c19", type: "lignes", n: 10, requis: true, label: "10 questions sur votre couple et leur bonne réponse",
        aide: "Exemples : « Où nous sommes-nous embrassés la première fois ? », « Quel est mon plat préféré ? ». Les fausses réponses sont facultatives : nous pouvons les inventer.",
        colonnes: [{ id: "q", label: "Question", requis: true }, { id: "bonne", label: "Bonne réponse", requis: true }, { id: "fausses", label: "3 fausses réponses (facultatif)" }] }] },
    { n: 20, titre: "Attrape les étoiles", jeu: "Elle déplace une boule à neige avec votre photo dedans pour attraper les étoiles filantes.",
      champs: [{ id: "c20_photo", type: "photo", label: "Une photo de vous deux, visages bien serrés", aide: "Elle sera recadrée en rond dans la boule à neige.", requis: true }] },
    { n: 21, titre: "Les énigmes du grenier", jeu: "Six coffres, six devinettes : chaque coffre ouvert donne une lettre, et les six lettres forment un mot.",
      champs: [{ id: "c21_mot", type: "texte", label: "Un mot de 6 lettres à lui faire découvrir", aide: "Facultatif. Exemples : BISOUS, CÂLINS, AMOURS. Sinon, nous choisissons.", max: 6 }] },
    { n: 22, titre: "Répliques cultes", jeu: "10 répliques de films : elle doit retrouver le bon film.",
      champs: [
        { id: "c22_epoque", type: "choix", label: "Quels films ?", requis: true, options: ["Années 80", "Années 90", "Années 2000", "Comédies françaises", "Films romantiques", "Ses films préférés (liste ci-dessous)"] },
        { id: "c22_films", type: "long", label: "Ses films préférés", aide: "Seulement si vous avez choisi « Ses films préférés »." },
      ] },
    { n: 23, titre: "Les flèches de Cupidon", jeu: "Des cœurs sortent de la neige : elle doit toucher les cœurs fléchés de Cupidon, mais surtout pas les cœurs brisés !", rien: true },
    { n: 24, titre: "La grande finale", jeu: "Chaque jeu gagné lui a donné un flocon avec une ou deux lettres. Le 24, elle remet toutes les lettres dans l'ordre et découvre votre message secret.",
      champs: [
        { id: "c24_phrase", type: "texte", label: "Votre phrase secrète (20 à 45 lettres)", aide: "Exemple : « Je t'aime plus que tout, ma chérie ». Si vous offrez un vrai cadeau, la phrase peut dire où il est caché.", requis: true, max: 60 },
        { id: "c24_photo", type: "photo", label: "Une dernière photo, affichée à la fin", aide: "Facultatif. Votre plus belle photo ensemble." },
        { id: "c24_message", type: "long", label: "Un dernier mot pour elle", aide: "Facultatif. Affiché sous la photo, à la toute fin du calendrier." },
      ] },
  ];

  const FIN = {
    id: "fin", titre: "Pour finir",
    champs: [
      { id: "eviter", type: "long", label: "Y a-t-il un sujet ou un mot à éviter ?", aide: "Facultatif : un prénom d'ex, un souvenir douloureux, une allergie à la peinture…" },
      { id: "remarques", type: "long", label: "Autre chose à nous dire ?", aide: "Une idée, une case à changer, une date importante (son anniversaire, celui de votre rencontre)…" },
    ],
  };

  // ------------------------------------------------------------ outils
  function el(tag, attrs, ...enfants) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const e of enfants.flat()) if (e !== null && e !== undefined && e !== false) n.append(e);
    return n;
  }

  const cfg = window.CAL_CONFIG || {};
  async function rpc(fonction, args) {
    let r;
    try {
      r = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/${fonction}`, {
        method: "POST", headers: { apikey: cfg.supabaseCle, "Content-Type": "application/json" }, body: JSON.stringify(args || {}),
      });
    } catch (e) { throw new Error("Pas de connexion internet ?"); }
    const t = await r.text();
    const d = t ? JSON.parse(t) : null;
    if (!r.ok) throw new Error((d && (d.message || d.hint)) || "Erreur inattendue");
    return d;
  }

  // Réduit une photo (1 600 px au plus, JPEG) pour qu'elle passe vite, même en 4G.
  function compresser(fichier) {
    return new Promise((ok, ko) => {
      const url = URL.createObjectURL(fichier);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        let cote = 1600, qualite = 0.85, data;
        for (let i = 0; i < 6; i++) {
          const k = Math.min(1, cote / Math.max(img.naturalWidth, img.naturalHeight));
          const c = document.createElement("canvas");
          c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          data = c.toDataURL("image/jpeg", qualite);
          if (data.length < 900000) break;
          cote = Math.round(cote * 0.8); qualite = Math.max(0.6, qualite - 0.07);
        }
        ok(data);
      };
      img.onerror = () => { URL.revokeObjectURL(url); ko(new Error("Ce fichier n'est pas une image lisible. Essayez une photo en JPEG ou PNG.")); };
      img.src = url;
    });
  }

  // ------------------------------------------------------------ état
  const code = new URLSearchParams(location.search).get("q");
  const CLE_LOCALE = `questionnaire:${code}`;
  let reponses = {};
  let photos = new Set();
  let statut = "brouillon";
  const etat = document.getElementById("etat-sauvegarde");
  const avancement = document.getElementById("avancement");
  const contenu = document.getElementById("contenu");

  function dire(texte, classe) { etat.textContent = fr(texte); etat.className = `etat ${classe || ""}`; }

  let minuteur = null, enCours = Promise.resolve();
  function changer(id, valeur) {
    reponses[id] = valeur;
    try { localStorage.setItem(CLE_LOCALE, JSON.stringify(reponses)); } catch (e) {}
    dire("Modifications en cours…");
    clearTimeout(minuteur);
    minuteur = setTimeout(sauver, 1200);
    majAvancement();
  }
  function sauver() {
    clearTimeout(minuteur);
    enCours = enCours.then(() => rpc("q_enregistrer", { p_code: code, p_reponses: reponses }))
      .then(() => dire("✓ Enregistré", "ok"))
      .catch((e) => dire(`Pas enregistré : ${e.message} Vos réponses restent sur cet appareil, réessai automatique.`, "erreur"))
      .then(() => { if (etat.classList.contains("erreur")) minuteur = setTimeout(sauver, 8000); });
    return enCours;
  }
  window.addEventListener("beforeunload", (e) => { if (minuteur && !etat.classList.contains("ok")) { sauver(); e.preventDefault(); } });

  // ------------------------------------------------------------ complétude
  function photoCle(base, i) { return i === undefined ? base.replace(/_/g, "-") : `${base.replace(/_/g, "-")}-${i + 1}`; }
  function rempli(v) { return v !== undefined && v !== null && String(v).trim() !== ""; }
  function champComplet(ch) {
    if (!ch.requis) return true;
    if (ch.type === "photo") return photos.has(photoCle(ch.id));
    if (ch.type === "photos") return Array.from({ length: ch.n }, (_, i) => photos.has(photoCle(ch.id, i))).every(Boolean);
    if (ch.type === "lignes") {
      const lignes = reponses[ch.id] || [];
      const req = ch.colonnes.filter((c) => c.requis);
      return Array.from({ length: ch.n }, (_, i) => {
        const l = lignes[i] || {};
        if (!req.length) return ch.colonnes.some((c) => c.type === "photo" ? photos.has(photoCle(`${ch.id}-${c.id}`, i)) : rempli(l[c.id]));
        return req.every((c) => c.type === "photo" ? photos.has(photoCle(`${ch.id}-${c.id}`, i)) : rempli(l[c.id]));
      }).every(Boolean);
    }
    return rempli(reponses[ch.id]);
  }
  const blocs = () => [BASES, ...CASES.map((c) => ({ ...c, id: `case-${c.n}`, champs: c.champs || [] })), FIN];
  function blocComplet(b) { return b.champs.every(champComplet); }
  function majAvancement() {
    const tous = blocs().filter((b) => b.champs.some((c) => c.requis));
    const faits = tous.filter(blocComplet).length;
    avancement.textContent = `${faits} / ${tous.length} parties prêtes`;
    for (const b of blocs()) {
      const pastille = document.querySelector(`[data-pastille="${b.id}"]`);
      if (pastille) {
        const ok = blocComplet(b);
        pastille.textContent = b.rien ? "Rien à fournir" : ok ? "✓ Complet" : "À compléter";
        pastille.className = `pastille ${b.rien || ok ? "ok" : ""}`;
      }
      const lien = document.querySelector(`[data-sommaire="${b.id}"]`);
      if (lien) lien.classList.toggle("fait", b.rien || blocComplet(b));
    }
  }

  // ------------------------------------------------------------ champs
  function idDom(s) { return `f-${s}`; }

  function etiquette(ch, pour) {
    return el("label", { class: "etiquette", for: pour }, fr(ch.label), ch.requis ? el("span", { class: "requis", text: " (obligatoire)" }) : null);
  }
  function aide(ch) { return ch.aide ? el("p", { class: "aide", text: fr(ch.aide) }) : null; }

  function champTexte(ch) {
    const id = idDom(ch.id);
    const type = ch.type === "date" ? "date" : ch.type === "heure" ? "time" : "text";
    const input = ch.type === "long"
      ? el("textarea", { id, rows: "3" })
      : el("input", { id, type, maxlength: ch.max ? String(ch.max) : null, autocomplete: "off" });
    input.value = reponses[ch.id] || "";
    input.addEventListener("input", () => changer(ch.id, input.value));
    return el("div", { class: "champ" }, etiquette(ch, id), aide(ch), input);
  }

  function champChoix(ch) {
    const nom = idDom(ch.id);
    return el("fieldset", { class: "champ" },
      el("legend", { class: "etiquette" }, fr(ch.label), ch.requis ? el("span", { class: "requis", text: " (obligatoire)" }) : null),
      aide(ch),
      el("div", { class: "choix" }, ch.options.map((o) => {
        const r = el("input", { type: "radio", name: nom, value: o });
        r.checked = reponses[ch.id] === o;
        r.addEventListener("change", () => changer(ch.id, o));
        return el("label", { class: "option" }, r, el("span", { text: fr(o) }));
      })));
  }

  // Une case photo : aperçu, choisir, remplacer, enlever. Envoi immédiat dans la base.
  function casePhoto(cle, libelle) {
    const apercu = el("div", { class: "apercu", "aria-hidden": "true" }, el("span", { class: "plus", text: "+" }));
    const input = el("input", { type: "file", accept: "image/*", class: "invisible", id: `p-${cle}` });
    const statutP = el("span", { class: "statut-photo", role: "status" });
    const enlever = el("button", { type: "button", class: "lien-mini", text: "Enlever", hidden: true });
    const bouton = el("label", { class: "bouton-photo", for: `p-${cle}` }, libelle);
    const boite = el("div", { class: "photo" }, bouton, apercu, input, statutP, enlever);
    bouton.prepend(apercu);
    function montrer(data) {
      apercu.replaceChildren(data ? el("img", { src: data, alt: "" }) : el("span", { class: "plus", text: "+" }));
      boite.classList.toggle("a-photo", Boolean(data));
      enlever.hidden = !data;
    }
    if (photos.has(cle)) {
      statutP.textContent = "Chargement…";
      rpc("q_photo_lire", { p_code: code, p_cle: cle }).then((d) => { montrer(d); statutP.textContent = ""; })
        .catch(() => { statutP.textContent = "Photo enregistrée"; boite.classList.add("a-photo"); enlever.hidden = false; });
    }
    input.addEventListener("change", async () => {
      const f = input.files && input.files[0];
      input.value = "";
      if (!f) return;
      try {
        statutP.textContent = "Préparation…";
        const data = await compresser(f);
        montrer(data);
        statutP.textContent = "Envoi…";
        await rpc("q_photo", { p_code: code, p_cle: cle, p_donnees: data });
        photos.add(cle);
        statutP.textContent = "✓";
        majAvancement();
      } catch (e) {
        statutP.textContent = fr(`Échec : ${e.message}`);
        if (!photos.has(cle)) montrer(null);
      }
    });
    enlever.addEventListener("click", async () => {
      try {
        await rpc("q_photo", { p_code: code, p_cle: cle, p_donnees: null });
        photos.delete(cle); montrer(null); statutP.textContent = ""; majAvancement();
      } catch (e) { statutP.textContent = fr(`Échec : ${e.message}`); }
    });
    return boite;
  }

  function champPhoto(ch) {
    return el("div", { class: "champ" }, el("p", { class: "etiquette" }, fr(ch.label), ch.requis ? el("span", { class: "requis", text: " (obligatoire)" }) : null), aide(ch),
      el("div", { class: "photos une" }, casePhoto(photoCle(ch.id), "Choisir une photo")));
  }
  function champPhotos(ch) {
    return el("div", { class: "champ" }, el("p", { class: "etiquette" }, fr(ch.label), ch.requis ? el("span", { class: "requis", text: " (obligatoire)" }) : null), aide(ch),
      el("div", { class: "photos" }, Array.from({ length: ch.n }, (_, i) => casePhoto(photoCle(ch.id, i), `Photo ${i + 1}`))));
  }

  function champLignes(ch) {
    const lignes = Array.isArray(reponses[ch.id]) ? reponses[ch.id] : [];
    const maj = (i, col, v) => {
      const l = Array.isArray(reponses[ch.id]) ? reponses[ch.id].slice() : [];
      while (l.length < ch.n) l.push({});
      l[i] = { ...(l[i] || {}), [col]: v };
      changer(ch.id, l);
    };
    const simple = ch.colonnes.length === 1;
    return el("fieldset", { class: "champ" },
      el("legend", { class: "etiquette" }, fr(ch.label), ch.requis ? el("span", { class: "requis", text: " (obligatoire)" }) : null),
      aide(ch),
      el("ol", { class: `lignes ${simple ? "simples" : ""}` }, Array.from({ length: ch.n }, (_, i) => {
        const l = lignes[i] || {};
        return el("li", { class: "ligne" }, ch.colonnes.map((col) => {
          if (col.type === "photo") return el("div", { class: "col col-photo" }, casePhoto(photoCle(`${ch.id}-${col.id}`, i), "Photo"));
          const id = idDom(`${ch.id}-${i}-${col.id}`);
          const input = el("input", { id, type: "text", autocomplete: "off", placeholder: simple ? fr(col.label) : null });
          input.value = l[col.id] || "";
          input.addEventListener("input", () => maj(i, col.id, input.value));
          return el("div", { class: "col" }, simple ? null : el("label", { class: "mini", for: id, text: fr(col.label) }), input);
        }));
      })));
  }

  function champ(ch) {
    if (ch.type === "choix") return champChoix(ch);
    if (ch.type === "photo") return champPhoto(ch);
    if (ch.type === "photos") return champPhotos(ch);
    if (ch.type === "lignes") return champLignes(ch);
    return champTexte(ch);
  }

  // ------------------------------------------------------------ page
  function section(b, entete) {
    return el("section", { class: `bloc ${b.rien ? "rien" : ""}`, id: b.id },
      el("div", { class: "bloc-tete" }, entete, el("span", { class: "pastille", "data-pastille": b.id })),
      b.jeu ? el("p", { class: "jeu" }, el("strong", { text: "Ce qu’elle vivra : " }), fr(b.jeu)) : null,
      b.intro ? el("p", { class: "jeu", text: fr(b.intro) }) : null,
      b.rien ? el("p", { class: "aide", text: "Rien à fournir : nous préparons tout." }) : b.champs.map(champ));
  }

  function afficher(libelle) {
    const intro = el("section", { class: "bloc accueil" },
      el("h2", { text: libelle ? fr(libelle) : "Bienvenue !" }),
      el("p", { text: fr("Chaque jour du 1er au 24 décembre, votre chérie ouvrira une case et découvrira un jeu préparé avec vos souvenirs : quiz, énigmes, photos, chansons... Chaque jeu gagné lui donne une lettre, et le 24, toutes les lettres forment votre message secret.") }),
      el("ul", {},
        el("li", { text: fr("Comptez 45 minutes environ. Vos réponses s'enregistrent toutes seules : vous pouvez vous arrêter et revenir avec le même lien, même sur un autre appareil.") }),
        el("li", { text: fr("Les réponses marquées « obligatoire » nous sont nécessaires. Pour le reste, si vous ne savez pas, laissez vide : nous nous en chargeons.") }),
        el("li", { text: fr("Vos photos sont réduites avant l'envoi et ne servent qu'à votre calendrier. Elle ne verra rien avant le premier jour.") })));
    const sommaire = el("nav", { class: "bloc sommaire", "aria-label": "Sommaire" },
      el("h2", { text: "Sommaire" }),
      el("ol", { class: "liste-sommaire" },
        el("li", {}, el("a", { href: "#bases", "data-sommaire": "bases", text: "Pour commencer" })),
        CASES.map((c) => el("li", {}, el("a", { href: `#case-${c.n}`, "data-sommaire": `case-${c.n}` }, el("span", { class: "num", text: String(c.n) }), fr(c.titre)))),
        el("li", {}, el("a", { href: "#fin", "data-sommaire": "fin", text: "Pour finir" }))));
    const envoi = el("button", { type: "button", class: "btn", text: "J’ai terminé : envoyer mon questionnaire" });
    const msgEnvoi = el("p", { class: "aide", role: "status" });
    envoi.addEventListener("click", async () => {
      const manquants = blocs().filter((b) => !blocComplet(b)).map((b) => b.n ? `case ${b.n}` : b.titre.toLowerCase());
      if (manquants.length && !confirm(fr(`Il manque encore des réponses obligatoires (${manquants.join(", ")}). Envoyer quand même ? Vous pourrez compléter ensuite avec le même lien.`))) return;
      envoi.disabled = true;
      try {
        await sauver();
        await rpc("q_envoyer", { p_code: code });
        statut = "envoye";
        msgEnvoi.textContent = fr("Merci ! Votre questionnaire est bien envoyé. Nous préparons le calendrier et revenons vers vous très vite. Vous pouvez encore modifier vos réponses avec ce lien jusqu'à ce que nous commencions.");
        msgEnvoi.className = "aide merci";
      } catch (e) { msgEnvoi.textContent = fr(`L'envoi n'a pas marché : ${e.message}`); }
      envoi.disabled = false;
    });
    contenu.replaceChildren(
      intro, sommaire,
      section(BASES, el("h2", { text: BASES.titre })),
      el("h2", { class: "titre-cases", text: "Les 24 cases" }),
      ...CASES.map((c) => section({ ...c, id: `case-${c.n}`, champs: c.champs || [] },
        el("h3", {}, el("span", { class: "num", text: String(c.n) }), fr(c.titre)))),
      section(FIN, el("h2", { text: FIN.titre })),
      el("section", { class: "bloc envoi" }, envoi, msgEnvoi,
        statut === "envoye" ? el("p", { class: "aide", text: "Déjà envoyé une fois : vos nouvelles modifications sont aussi enregistrées." }) : null));
    majAvancement();
  }

  async function demarrer() {
    if (!code) {
      dire("Lien incomplet", "erreur");
      contenu.replaceChildren(el("section", { class: "bloc" }, el("h2", { text: "Il manque votre code" }),
        el("p", { text: fr("Ouvrez le lien complet que vous avez reçu (il se termine par ?q= suivi de votre code).") })));
      return;
    }
    try {
      const d = await rpc("q_lire", { p_code: code });
      reponses = d.reponses || {};
      photos = new Set(d.photos || []);
      statut = d.statut;
      // Réponses restées sur l'appareil sans avoir pu partir : on les reprend.
      try {
        const local = JSON.parse(localStorage.getItem(CLE_LOCALE) || "null");
        if (local && JSON.stringify(local) !== JSON.stringify(reponses) && Object.keys(local).length >= Object.keys(reponses).length) { reponses = local; setTimeout(sauver, 500); }
      } catch (e) {}
      if (d.statut === "verrouille") {
        dire("Questionnaire clos");
        contenu.replaceChildren(el("section", { class: "bloc" }, el("h2", { text: "Merci !" }),
          el("p", { text: fr("Votre calendrier est en préparation : le questionnaire ne peut plus être modifié. Pour un changement, écrivez-nous.") })));
        return;
      }
      dire(statut === "envoye" ? "✓ Envoyé, modifiable" : "✓ Prêt", "ok");
      afficher(d.libelle);
    } catch (e) {
      dire("Erreur", "erreur");
      contenu.replaceChildren(el("section", { class: "bloc" }, el("h2", { text: "Impossible d’ouvrir le questionnaire" }), el("p", { text: fr(e.message) })));
    }
  }
  demarrer();
})();
