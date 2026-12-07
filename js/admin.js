// Espace organisatrice : jeu du jour, édition des cases, suivi des points, réglages.
(function () {
  const { rpc, slugDepuisUrl } = window.CalAPI;
  const E = window.Effets;
  const { el } = window.Jeux;

  const contenu = document.getElementById("contenu");
  const slug = slugDepuisUrl();
  let pin = null;
  let donnees = null;
  let onglet = "jour";

  const fmt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "Europe/Paris" });
  const fmtJour = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Paris" });
  const fmtNombre = new Intl.NumberFormat("fr-FR");

  const MECANIQUES = {
    texte: "Texte (devinette, charade…)", mot: "Mot gelé (essais colorés)", mastermind: "Coffre à code couleur", memory: "Memory",
    quiz_chrono: "Quiz chronométré", escape: "Escape game (cadenas en chaîne)", liste: "Liste (rébus, devinettes…)", defi: "Défi en vrai",
    cesar: "Code César", cryptogramme: "Cryptogramme (symboles)", rebus: "Rébus", anagramme: "Anagramme", morse: "Morse", miroir: "Texte miroir",
    acrostiche: "Mots croisés express", logique: "Panneaux logiques", photos: "Photo(s)", photos_ordre: "Photos à remettre dans l’ordre",
    cadenas: "Cadenas à code", motsmeles: "Mots mêlés", puzzle: "Puzzle photo", audio: "Sons", t9: "Vieux téléphone", finale: "Grande finale",
    grille_logique: "Enquête (grille logique)", simon: "Simon des clochettes", sudoku: "Sudoku", taquin: "Taquin (photo à reformer)",
    mots_croises: "Mots croisés", intrus: "Trouve l’intrus", compte: "Le compte est bon", bougies: "Bougies magiques", etoiles: "Attrape les étoiles", taupe: "Tape les flammes (tape-taupe)",
    equipe: "Mission d’équipe (une table chacune)", cartes: "Jeu de cartes (plus ou moins)", differences: "Jeu des différences",
  };
  const TYPES = { enigme: "Énigme (une réponse)", liste: "Liste (plusieurs réponses)", essais: "Essais corrigés", score: "Jeu à score", quiz: "Quiz", defi: "Défi validé à la main" };
  const NIVEAUX = { junior: "Junior", expert: "Expert" };

  // ------------------------------------------------------------ connexion

  function ecranConnexion(message) {
    const champ = el("input", { class: "champ", type: "password", inputmode: "numeric", placeholder: "Code PIN", autocomplete: "current-password", "aria-label": "Code PIN" });
    const msg = el("p", { class: "message erreur", text: message || "" });
    const bouton = el("button", { class: "btn plein", type: "button", text: "Entrer" });
    const go = async () => {
      bouton.disabled = true;
      try {
        pin = champ.value.trim();
        await charger();
        try { sessionStorage.setItem(`cal-pin-${slug}`, pin); } catch (e) {}
        dessiner();
      } catch (e) { msg.textContent = e.message; bouton.disabled = false; }
    };
    bouton.addEventListener("click", go);
    champ.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    contenu.replaceChildren(el("div", { class: "bloc" }, el("label", { text: "Code PIN de l’organisatrice" }), champ, msg, bouton));
    champ.focus();
  }

  async function charger() {
    donnees = await rpc("adm_tout", { p_slug: slug, p_pin: pin });
    // Les joueuses d'essai (mode test) ne sont ni dans le suivi ni dans les réglages.
    donnees.testeurs = {};
    for (const j of donnees.joueurs.filter((x) => x.test)) donnees.testeurs[j.niveau] = j;
    donnees.joueurs = donnees.joueurs.filter((x) => !x.test);
    // Photos des défis envoyées par les joueurs (base pas encore à jour : aucune).
    try { donnees.photos = (await rpc("adm_photos_defi", { p_slug: slug, p_pin: pin })) || []; } catch (e) { donnees.photos = []; }
    if (!donnees.testeurs.junior || !donnees.testeurs.expert) {
      try {
        const ids = await rpc("adm_test", { p_slug: slug, p_pin: pin });
        for (const [n, id] of Object.entries(ids || {})) donnees.testeurs[n] = { id, niveau: n };
      } catch (e) { /* base pas encore à jour : pas de mode test */ }
    }
    document.getElementById("sous-titre").textContent = donnees.occasion.titre;
  }

  async function demarrer() {
    E.neige(document.getElementById("neige"));
    if (!slug) { contenu.replaceChildren(el("p", { class: "bandeau", text: "Il manque l’identifiant du calendrier dans le lien (?c=…)." })); return; }
    try { pin = sessionStorage.getItem(`cal-pin-${slug}`); } catch (e) {}
    if (pin) { try { await charger(); dessiner(); return; } catch (e) { pin = null; } }
    ecranConnexion();
  }

  // ------------------------------------------------------------ squelette

  function dessiner() {
    const noms = { jour: "Aujourd’hui", cases: "Cases", suivi: "Suivi", reglages: "Réglages" };
    const onglets = el("div", { class: "onglets", role: "tablist" }, Object.entries(noms).map(([k, v]) =>
      el("button", { type: "button", role: "tab", class: onglet === k ? "actif" : null, "aria-selected": onglet === k ? "true" : "false", text: v,
        onclick: () => { onglet = k; dessiner(); } })));
    const vues = { jour: vueJour, cases: vueCases, suivi: vueSuivi, reglages: vueReglages };
    contenu.replaceChildren(onglets, vues[onglet]());
  }

  const maintenant = () => new Date(donnees.maintenant);
  // « Lucie, Manon et Alice », ou un seul prénom pour un calendrier à une personne.
  function prenoms() {
    const ps = donnees.joueurs.map((j) => j.prenom);
    if (!ps.length) return "les joueurs";
    return ps.length === 1 ? ps[0] : `${ps.slice(0, -1).join(", ")} et ${ps[ps.length - 1]}`;
  }
  // Les niveaux vraiment joués (un seul depuis que tout le monde est en Expert).
  function niveauxJoues() {
    const ns = Object.keys(NIVEAUX).filter((n) => donnees.joueurs.some((j) => j.niveau === n));
    return ns.length ? ns : Object.keys(NIVEAUX);
  }
  const progres = (joueurId, numero) => donnees.progression.find((p) => p.joueur_id === joueurId && p.numero === numero);
  const variante = (c, niveau) => (c.variantes || []).find((v) => v.niveau === niveau) || (c.variantes || [])[0];

  function resumeSolution(c, v) {
    if (!v) return "—";
    if (c.type_score === "liste" || c.type_score === "quiz") return (v.items || []).map((x, i) => `${i + 1}. ${x[0]}`).join(" · ");
    const etapes = (v.etapes || []).map((e) => e.code);
    return [...etapes, ...(v.reponses || []).slice(0, 1)].join(" → ") || "(pas de réponse : jeu à score ou défi)";
  }

  const photoDe = (joueurId, numero) => (donnees.photos || []).find((f) => f.joueur_id === joueurId && f.numero === numero);
  const fmtHeureCourte = (iso) => fmt.format(new Date(iso)).replace(/(\d+):(\d+)/, (m, h, mn) => `à ${h}\u00a0h\u00a0${mn}`).replace(/ à à /, " à ");

  // Une case où le joueur dépose sa photo (contenu.envoi_photo sur l’un des niveaux).
  const defiPhoto = (c) => (c.variantes || []).some((v) => (v.contenu || {}).envoi_photo);
  const aValider = (c) => (donnees.photos || []).filter((f) => f.numero === c.numero && !((progres(f.joueur_id, c.numero) || {}).resolue_at));

  // La photo reçue posée sur la photo d’origine : fondu ou rideau avec le curseur, ou l’une sous l’autre.
  function comparateur(original, photo, prenom) {
    let mode = "fondu";
    const dessus = el("img", { class: "cmp-dessus", src: photo, alt: `Photo de ${prenom}` });
    const pile = el("div", { class: "cmp-pile" }, el("img", { class: "cmp-base", src: original, alt: "Photo d’origine" }), dessus);
    const curseur = el("input", { type: "range", min: "0", max: "100", value: "50", class: "cmp-curseur", "aria-label": "De la photo d’origine à la photo reçue" });
    const legende = el("div", { class: "cmp-legende" }, el("span", { text: "◀ Original" }), el("span", { text: `${prenom} ▶` }));
    const colonne = el("div", { class: "cmp-colonne" },
      el("p", { class: "consigne", text: "Original" }), el("img", { src: original, alt: "" }),
      el("p", { class: "consigne", text: `Photo de ${prenom}` }), el("img", { src: photo, alt: "" }));
    const modes = [["fondu", "Fondu"], ["rideau", "Rideau"], ["colonne", "L’une sous l’autre"]];
    const onglets = el("div", { class: "onglets cmp-modes" }, modes.map(([k, t]) => el("button", { type: "button", "data-mode": k, text: t, onclick: () => { mode = k; appliquer(); } })));
    function appliquer() {
      const x = Number(curseur.value);
      dessus.style.opacity = mode === "fondu" ? String(x / 100) : "1";
      dessus.style.clipPath = mode === "rideau" ? `inset(0 ${100 - x}% 0 0)` : "none";
      const enColonne = mode === "colonne";
      for (const n of [pile, curseur, legende]) n.style.display = enColonne ? "none" : "";
      colonne.style.display = enColonne ? "" : "none";
      for (const b of onglets.children) b.classList.toggle("actif", b.dataset.mode === mode);
    }
    curseur.addEventListener("input", appliquer);
    appliquer();
    return el("div", { class: "comparateur" }, onglets, pile, curseur, legende, colonne,
      el("p", { class: "consigne", style: "margin-top:6px", text: "Glisse le curseur pour passer de l’original à la photo reçue." }));
  }

  // Regarder la photo d’un défi (posée sur l’original), l’enregistrer et valider les points.
  async function voirPhoto(j, c) {
    const { f, fermer } = fenetre(`Photo de ${j.prenom}, case ${c.numero}`);
    const zone = el("div", { class: "photo-a-valider" }, el("p", { class: "consigne", text: "Chargement de la photo…" }));
    const ph = photoDe(j.id, c.numero);
    const p = progres(j.id, c.numero);
    const validee = !!(p && p.resolue_at);
    const actions = el("div", { class: "actions" });
    f.append(
      el("div", { class: "fenetre-entete" },
        el("div", {}, el("p", { class: "jour", text: `Case ${c.numero} · ${j.test ? "toi (test)" : j.prenom}${ph ? ` · envoyée ${fmtHeureCourte(ph.envoyee_at)}` : ""}` }), el("h2", { text: c.titre || "Défi" })),
        el("button", { class: "bouton-icone", type: "button", "aria-label": "Fermer", text: "✕", onclick: fermer })),
      zone, actions);
    let image = null, erreur = null;
    try { image = await rpc("adm_photo_defi", { p_slug: slug, p_pin: pin, p_joueur: j.id, p_numero: c.numero }); } catch (e) { erreur = e.message; }
    const original = (((variante(c, j.niveau) || {}).contenu || {}).images || [])[0];
    zone.replaceChildren(image ? (original ? comparateur(original, image, j.test ? "toi" : j.prenom) : el("img", { src: image, alt: `Photo du défi de ${j.prenom}` }))
      : el("p", { class: erreur ? "message erreur" : "consigne", text: erreur || "Pas de photo pour ce défi." }));
    const nomFichier = `defi-case-${c.numero}-${j.prenom}.jpg`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9.-]+/g, "-");
    actions.replaceChildren(...[
      validee ? el("p", { class: "badge ok", style: "font-size:14px;padding:8px 12px", text: `Validé · ${p.points} points` }) : null,
      !validee ? el("button", { class: "btn", type: "button", text: "Valider le défi (+100)",
        onclick: () => valider(j, c, 100).then(fermer).catch((e) => E.toast(e.message)) }) : null,
      !validee ? el("button", { class: "btn secondaire", type: "button", text: "Autres points…",
        onclick: () => { const r = prompt(`Combien de points pour ${j.prenom}\u202f?`, "100"); if (r === null) return;
          valider(j, c, Math.max(0, Math.min(150, parseInt(r, 10) || 0))).then(fermer).catch((e) => E.toast(e.message)); } }) : null,
      image ? el("a", { class: "btn secondaire", href: image, download: nomFichier, text: "Enregistrer la photo" }) : null].filter(Boolean));
  }

  // Les photos reçues : à valider seulement (Aujourd’hui), ou toutes (Suivi).
  function blocPhotos(toutes) {
    const lignes = (donnees.photos || []).map((ph) => {
      const j = donnees.joueurs.find((x) => x.id === ph.joueur_id) || Object.values(donnees.testeurs || {}).find((x) => x.id === ph.joueur_id);
      const c = donnees.cases.find((x) => x.numero === ph.numero);
      if (!j || !c) return null;
      const p = progres(j.id, c.numero);
      const validee = !!(p && p.resolue_at);
      if (!toutes && validee) return null;
      return el("div", { class: "ligne-joueuse" },
        el("div", {}, el("strong", { text: `${j.test ? "Toi (test)" : j.prenom} · case ${c.numero}` }),
          el("div", { class: "s", text: `${c.titre} · envoyée ${fmtHeureCourte(ph.envoyee_at)}${validee ? ` · validé, ${p.points} points` : " · à valider"}` })),
        el("button", { class: validee ? "btn secondaire" : "btn", type: "button", text: validee ? "Voir" : "Comparer et valider", onclick: () => voirPhoto(j, c) }));
    }).filter(Boolean);
    if (!lignes.length && !toutes) return null;
    return el("div", { class: "bloc" },
      el("p", { class: "etiquette-bloc", text: toutes ? "📷 Photos des défis" : `📷 Photo${lignes.length > 1 ? "s" : ""} à valider` }),
      lignes.length ? el("div", { style: "display:grid;gap:8px" }, lignes) : el("p", { class: "consigne", text: "Aucune photo reçue pour l’instant." }));
  }

  async function valider(j, c, points) {
    await rpc("adm_progression", { p_slug: slug, p_pin: pin, p_joueur: j.id, p_numero: c.numero, p_action: "valider", p_points: points });
    await charger(); dessiner(); E.toast(`Case ${c.numero} validée pour ${j.prenom}.`);
  }

  // ------------------------------------------------------------ mode test

  function blocTest() {
    const t = donnees.testeurs || {};
    // Seulement les niveaux joués par les filles (un seul bouton si elles sont toutes au même niveau).
    const niveaux = ["junior", "expert"].filter((n) => t[n] && donnees.joueurs.some((j) => j.niveau === n));
    if (!niveaux.length) return null;
    const lien = (n) => `index.html?c=${encodeURIComponent(slug)}&t=${encodeURIComponent(t[n].id)}`;
    const raz = el("button", { class: "btn secondaire", type: "button", text: "Tout remettre à zéro" });
    raz.addEventListener("click", async () => {
      if (!confirm("Effacer tous tes essais ?")) return;
      raz.disabled = true;
      try {
        for (const n of niveaux) await rpc("cal_rejouer", { p_slug: slug, p_joueur: t[n].id, p_numero: null });
        E.toast("Tes essais sont effacés.");
      } catch (e) { E.toast(e.message); }
      raz.disabled = false;
    });
    const texte = (n) => (niveaux.length > 1 ? `Tester en ${NIVEAUX[n]}` : "Tester les jeux");
    return el("div", { class: "bloc" },
      el("p", { class: "etiquette-bloc", text: `🧪 Tester les jeux comme ${prenoms()}` }),
      el("p", { class: "consigne", text: `Un calendrier d’essai où toutes les cases sont déjà ouvertes, avec les vrais jeux et les vrais points. ${donnees.joueurs.length > 1 ? "Personne d’autre ne le voit" : `${prenoms()} ne le voit pas`}, et tes essais ne comptent pas.` }),
      el("div", { class: "actions" }, niveaux.map((n) => el("a", { class: "btn", href: lien(n), target: "_blank", rel: "noopener", text: texte(n) }))),
      el("p", { class: "consigne", style: "margin-top:10px", text: "Dans chaque jeu, un bouton en bas te permet de le rejouer depuis le début." }),
      raz);
  }

  // ------------------------------------------------------------ aujourd'hui

  function vueJour() {
    const ouvertes = donnees.cases.filter((c) => new Date(c.ouverture) <= maintenant()).sort((a, b) => b.numero - a.numero);
    const aVenir = donnees.cases.filter((c) => new Date(c.ouverture) > maintenant()).sort((a, b) => a.numero - b.numero);
    const c = ouvertes[0] || aVenir[0];
    if (!c) return el("div", { class: "bandeau", text: "Aucune case." });
    const ouverte = new Date(c.ouverture) <= maintenant();

    const lignesJoueuses = donnees.joueurs.map((j) => {
      const p = progres(j.id, c.numero);
      const ph = photoDe(j.id, c.numero);
      const etatTexte = (!p ? "pas encore ouverte" : p.resolue_at ? `terminée · ${p.points} points` : "en cours")
        + (ph ? ` · 📷 photo reçue ${fmtHeureCourte(ph.envoyee_at)}` : defiPhoto(c) && !(p && p.resolue_at) ? " · pas encore de photo" : "");
      const action = ph
        ? el("button", { class: p && p.resolue_at ? "btn secondaire" : "btn", type: "button", text: p && p.resolue_at ? "Voir la photo" : "📷 Comparer et valider", onclick: () => voirPhoto(j, c) })
        : c.type_score === "defi" && !(p && p.resolue_at)
          ? el("button", { class: "btn", type: "button", text: "Valider le défi (+100)", onclick: () => valider(j, c, 100).catch((e) => E.toast(e.message)) })
          : null;
      return el("div", { class: "ligne-joueuse" }, el("div", {}, el("strong", { text: j.prenom }), el("span", { class: "s", text: ` · ${NIVEAUX[j.niveau] || j.niveau}` }), el("div", { class: "s", text: etatTexte })), action);
    });

    return el("div", {},
      blocTest(),
      blocSurprise(),
      el("div", { class: "bloc" },
        el("p", { class: "etiquette-bloc", text: ouverte ? `Case ${c.numero} · aujourd’hui` : `Prochaine case : ${c.numero}` }),
        el("h2", { class: "titre-case", text: c.titre }),
        el("p", { style: "margin:4px 0 0", text: `${c.famille || ""} · ouverture ${fmt.format(new Date(c.ouverture))}` }),
        c.a_completer ? el("p", { class: "message erreur", text: "⚠ Ce jeu attend encore quelque chose de ta part (photo, questions…). Ouvre-le dans l’onglet Cases." }) : null,
        c.preparation ? el("p", { class: "indice", text: `À préparer : ${c.preparation}` }) : null,
        ouverte ? el("div", { style: "margin-top:12px;display:grid;gap:8px" }, lignesJoueuses) : null,
        el("details", { style: "margin-top:12px" }, el("summary", { text: "Voir les solutions" }),
          niveauxJoues().map((n) => el("p", { class: "consigne" }, niveauxJoues().length > 1 ? el("strong", { text: `${NIVEAUX[n]} : ` }) : null, resumeSolution(c, variante(c, n))))),
        el("div", { class: "actions" },
          niveauxJoues().map((n) => el("button", { class: "btn secondaire", type: "button", text: niveauxJoues().length > 1 ? `Essayer en ${NIVEAUX[n]}` : "Essayer ce jeu", onclick: () => apercu(c, n) })))),
      el("div", { class: "bloc" }, el("label", { style: "margin-top:0", text: "Les jours suivants" }),
        aVenir.filter((x) => x.numero !== c.numero).slice(0, 4).map((x) => el("p", { style: "margin:6px 0" },
          el("strong", { text: `Case ${x.numero}` }), ` · ${fmtJour.format(new Date(x.ouverture))} · ${x.titre}`,
          x.a_completer ? el("span", { class: "badge", style: "margin-left:6px", text: "à compléter" }) : null))));
  }

  // ------------------------------------------------------------ cadeau surprise

  function blocSurprise() {
    const t = donnees.testeurs || {};
    const testeur = t[niveauxJoues()[0]] || t.expert || t.junior;
    const pour = el("select", { class: "champ", "aria-label": "Pour qui ?" },
      donnees.joueurs.length > 1 ? el("option", { value: "", text: "Tout le monde" }) : null,
      donnees.joueurs.map((j) => el("option", { value: j.id, text: j.prenom })),
      testeur ? el("option", { value: testeur.id, text: "Moi, pour essayer (calendrier de test)" }) : null);
    const texte = el("textarea", { class: "champ", style: "min-height:90px", placeholder: "Ex. : Un bon pour un chocolat chaud en tête-à-tête, à utiliser quand tu veux !" });
    let image = null;
    const vignette = el("div", { class: "vignettes" });
    const fichier = el("input", { type: "file", accept: "image/*", class: "champ" });
    fichier.addEventListener("change", async () => {
      if (!fichier.files[0]) return;
      try { image = await compresserImage(fichier.files[0], 900); } catch (e) { E.toast(e.message); return; }
      vignette.replaceChildren(el("div", { class: "vignette" }, el("img", { src: image, alt: "" }),
        el("button", { type: "button", "aria-label": "Retirer", text: "✕", onclick: () => { image = null; fichier.value = ""; vignette.replaceChildren(); } })));
    });
    const quand = el("input", { class: "champ", type: "datetime-local", "aria-label": "Quand ?" });
    const msg = el("p", { class: "message" });
    const envoyer = el("button", { class: "btn", type: "button", text: "🎁 Envoyer la surprise" });
    envoyer.addEventListener("click", async () => {
      if (!texte.value.trim()) { msg.className = "message erreur"; msg.textContent = "Écris d’abord le message de la surprise."; return; }
      envoyer.disabled = true;
      try {
        await rpc("adm_surprise", { p_slug: slug, p_pin: pin, p_joueur: pour.value || null, p_message: texte.value.trim(), p_image: image,
          p_quand: quand.value ? new Date(quand.value).toISOString() : null });
        await charger(); dessiner();
        E.toast(quand.value ? "Surprise programmée !" : "Surprise envoyée ! Elle s’ouvrira à la prochaine visite du calendrier.");
      } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; envoyer.disabled = false; }
    });

    const nom = (id) => (id ? ((donnees.joueurs.find((j) => j.id === id) || {}).prenom || "Moi (test)") : "Tout le monde");
    const liste = (donnees.surprises || []).slice(0, 10).map((s) => {
      const vues = (s.vues || []).map((v) => `${nom(v.joueur_id)} (${fmt.format(new Date(v.vue_at))})`);
      const programmee = new Date(s.a_partir_de) > maintenant();
      const statutTexte = programmee ? `programmée pour ${fmt.format(new Date(s.a_partir_de))}`
        : vues.length ? `ouverte par ${vues.join(", ")}` : "pas encore ouverte";
      const suppr = el("button", { class: "btn secondaire", type: "button", text: "Supprimer" });
      suppr.addEventListener("click", async () => {
        if (!confirm("Supprimer cette surprise ?")) return;
        try { await rpc("adm_surprise_suppr", { p_slug: slug, p_pin: pin, p_id: s.id }); await charger(); dessiner(); } catch (e) { E.toast(e.message); }
      });
      return el("div", { class: "ligne-joueuse" },
        el("div", {}, el("strong", { text: `Pour ${nom(s.joueur_id)}` }), el("div", { text: `${s.message}${s.image ? " 📷" : ""}` }), el("div", { class: "s", text: statutTexte })),
        suppr);
    });

    return el("div", { class: "bloc" },
      el("p", { class: "etiquette-bloc", text: "🎁 Cadeau surprise" }),
      el("p", { class: "consigne", text: "Quand tu en as envie, offre un petit cadeau : il s’ouvrira dans une jolie fenêtre la prochaine fois que le calendrier s’affiche." }),
      el("label", { text: "Pour qui ?" }), pour,
      el("label", { text: "Le cadeau (ce qui s’affiche)" }), texte,
      el("label", { text: "Une photo, si tu veux" }), fichier, vignette,
      el("label", { text: "Quand ? (laisse vide pour tout de suite)" }), quand,
      el("div", { class: "actions" }, envoyer), msg,
      liste.length ? el("div", { style: "margin-top:12px;display:grid;gap:8px" }, el("label", { style: "margin:0", text: "Surprises déjà envoyées" }), liste) : null);
  }

  // ------------------------------------------------------------ liste des cases

  function vueCases() {
    return el("div", { class: "liste-cases" }, donnees.cases.map((c) =>
      el("button", { class: "ligne-case", type: "button", onclick: () => editer(c) },
        el("span", { class: "n", text: c.numero }),
        el("span", {}, el("div", { class: "t", text: c.titre || "Sans titre" }), el("div", { class: "s", text: `${fmtJour.format(new Date(c.ouverture))} · ${c.famille || ""} · flocon ${c.lettre || "—"}` })),
        el("span", { class: "badges" },
          aValider(c).length ? el("span", { class: "badge photo", text: `📷 ${aValider(c).length} à valider` }) : null,
          c.a_completer ? el("span", { class: "badge", text: "à compléter" }) : el("span", { class: "badge ok", text: "prête" })))));
  }

  // ------------------------------------------------------------ aperçu (sans rien enregistrer)

  function norm(t) { return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }

  function fenetre(titre) {
    const voile = el("div", { class: "voile", role: "dialog", "aria-modal": "true", "aria-label": titre });
    const f = el("div", { class: "fenetre", tabindex: "-1" });
    voile.appendChild(f);
    document.body.appendChild(voile);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    setTimeout(() => f.focus({ preventScroll: true }), 50);
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => voile.classList.add("visible"));
    const fermer = () => { voile.classList.remove("visible"); document.body.style.overflow = ""; setTimeout(() => voile.remove(), 350); };
    voile.addEventListener("click", (e) => { if (e.target === voile) fermer(); });
    return { f, fermer };
  }

  // Simule le serveur pour essayer un jeu avant le jour J.
  function apercu(c, niveau, vLocale) {
    const v = vLocale || variante(c, niveau);
    if (!v) { E.toast("Pas de version pour ce niveau."); return; }
    const { f, fermer } = fenetre("Aperçu");
    const zone = el("div", { class: "bloc zone-jeu" });
    const info = el("p", { class: "message" });
    let d = {
      apercu: true, numero: c.numero, titre: c.titre, famille: c.famille, type_score: c.type_score, niveau, mecanique: v.mecanique, contenu: v.contenu,
      nb_indices: (v.indices || []).length, indices: [], nb_etapes: (v.etapes || []).length, etape: 0, messages_etapes: [], nb_items: (v.items || []).length,
      items_ok: [], trouves: {}, essais: [], tentatives: 0, tentatives_max: (v.bareme && v.bareme.tentatives) || (c.type_score === "quiz" ? 1 : 3), meilleur: null, resolue: false, points: 0,
    };
    // Finale : les lettres de toutes les cases, comme si tout était gagné. Mission d'équipe : la part de la première joueuse.
    if (v.mecanique === "finale") {
      d.flocons = donnees.cases.filter((x) => x.lettre && x.numero !== c.numero).map((x) => ({ numero: x.numero, lettre: x.lettre }));
      d.prix_flocon = donnees.occasion.prix_flocon;
    }
    if (Array.isArray((v.contenu || {}).parties) && v.contenu.parties.length) {
      const { parties, ...reste } = v.contenu;
      d.contenu = { ...reste, partie: parties[0] };
    }
    const fini = (texte) => { d.resolue = true; d.solution = c.type_score === "essais" ? (v.reponses || [])[0] : (v.items || []).map((x) => x[0]); info.className = "message succes"; info.textContent = texte; };
    const outils = {
      repondre: async (texte, item) => {
        const r = norm(texte);
        if (item !== undefined && item !== null) {
          if ((v.items[item] || []).some((a) => norm(a) === r)) { d.items_ok = [...d.items_ok, item]; d.trouves = { ...d.trouves, [item]: v.items[item][0] }; if (d.items_ok.length === d.nb_items) fini("Tout est trouvé !"); rendre(); return { ...d, ok: true }; }
          return { ok: false };
        }
        if (d.etape < d.nb_etapes) {
          if (norm(v.etapes[d.etape].code) === r) { d.messages_etapes = [...d.messages_etapes, v.etapes[d.etape].message]; d.etape++; rendre(); return { ...d, ok: true, etape_ok: true }; }
          return { ok: false };
        }
        if ((v.reponses || []).some((a) => norm(a) === r)) { fini("Bonne réponse !"); rendre(); return { ...d, ok: true }; }
        return { ok: false };
      },
      essai: async (texte) => {
        const s = norm((v.reponses || [])[0]), e = norm(texte);
        if (e.length !== s.length) throw new Error(`Il faut exactement ${s.length} lettres`);
        const retour = Array(s.length).fill(0); const reste = [];
        for (let i = 0; i < s.length; i++) if (e[i] === s[i]) retour[i] = 2; else reste.push(s[i]);
        for (let i = 0; i < s.length; i++) if (!retour[i]) { const k = reste.indexOf(e[i]); if (k >= 0) { retour[i] = 1; reste.splice(k, 1); } }
        d.essais = [...d.essais, v.mecanique === "mastermind" ? { essai: e, bien: retour.filter((x) => x === 2).length, mal: retour.filter((x) => x === 1).length } : { essai: e, retour }];
        if (e === s) fini("Trouvé !"); else if (d.essais.length >= (v.contenu.essais_max || 6)) fini(`Perdu : c’était ${s}.`);
        rendre(); return { ...d, ok: true };
      },
      flocon: async () => { E.toast("Dans l’aperçu, tous les flocons sont déjà là."); return d; },
      score: async (res) => {
        d.tentatives++;
        if (c.type_score === "quiz") {
          d.essais = (v.items || []).map((x, i) => ({ ok: x.some((a) => norm(a) === norm(res.reponses[i]) && norm(a)), bonne: x[0] }));
          fini(`${d.essais.filter((x) => x.ok).length} bonne(s) réponse(s).`);
        } else { d.meilleur = res.valeur; fini(`Résultat envoyé : ${res.valeur}.`); }
        rendre(); return { ...d, ok: true };
      },
    };
    function rendre() { window.Jeux.rendre(zone, d, outils); }
    const champ = el("input", { class: "champ", placeholder: "Réponse à tester", "aria-label": "Réponse à tester" });
    const tester = el("button", { class: "btn", type: "button", text: "Tester" });
    tester.addEventListener("click", async () => { const r = await outils.repondre(champ.value); if (!r.ok) { info.className = "message erreur"; info.textContent = "Réponse refusée."; } });
    f.append(el("div", { class: "fenetre-entete" },
      el("div", {}, el("p", { class: "jour", text: `Aperçu ${NIVEAUX[niveau] || niveau} · case ${c.numero}` }), el("h2", { text: c.titre })),
      el("button", { class: "bouton-icone", type: "button", "aria-label": "Fermer", text: "✕", onclick: fermer })),
      zone,
      c.type_score === "enigme" ? el("div", { class: "ligne-reponse" }, champ, tester) : null,
      info,
      el("p", { class: "consigne", text: `Solution : ${resumeSolution(c, v)}` }));
    rendre();
  }

  // ------------------------------------------------------------ édition d'une case

  function compresserImage(fichier, max) {
    return new Promise((ok, ko) => {
      const lecteur = new FileReader();
      lecteur.onload = () => {
        const img = new Image();
        img.onload = () => {
          const r = Math.min(1, (max || 1100) / Math.max(img.width, img.height));
          const cv = document.createElement("canvas");
          cv.width = Math.round(img.width * r); cv.height = Math.round(img.height * r);
          cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
          ok(cv.toDataURL("image/jpeg", 0.8));
        };
        img.onerror = () => ko(new Error("Image illisible"));
        img.src = lecteur.result;
      };
      lecteur.onerror = () => ko(new Error("Fichier illisible"));
      lecteur.readAsDataURL(fichier);
    });
  }

  function editer(c) {
    const { f, fermer } = fenetre(`Case ${c.numero}`);
    const copie = (x) => JSON.parse(JSON.stringify(x));
    const vs = {};
    for (const n of Object.keys(NIVEAUX)) vs[n] = copie(variante(c, n) || { mecanique: "texte", contenu: {}, reponses: [], items: [], etapes: [], indices: [], bareme: {} });

    const titre = el("input", { class: "champ", value: c.titre || "" });
    const famille = el("input", { class: "champ", value: c.famille || "" });
    const type = el("select", { class: "champ" }, Object.entries(TYPES).map(([k, v]) => el("option", { value: k, selected: k === c.type_score, text: v })));
    const preparation = el("input", { class: "champ", value: c.preparation || "", placeholder: "Note pour toi (ce qu’il faut préparer)" });
    const aCompleter = el("input", { type: "checkbox", checked: c.a_completer });
    const envoiPhoto = el("input", { type: "checkbox", checked: !!((vs.expert.contenu || {}).envoi_photo || (vs.junior.contenu || {}).envoi_photo) });

    // Photos ajoutées aux deux niveaux : contenu.images, ou contenu.recompense_images quand le jeu cache une récompense
    // (elles ne sont alors envoyées au joueur qu'une fois le jeu terminé).
    const photos = el("div");
    const champPhotos = () => (vs.expert.contenu.recompense !== undefined || vs.junior.contenu.recompense !== undefined ? "recompense_images" : "images");
    function dessinerPhotos() {
      const cle = champPhotos();
      const imgs = vs.expert.contenu[cle] || vs.junior.contenu[cle] || [];
      const entree = el("input", { type: "file", accept: "image/*", multiple: true, class: "champ" });
      entree.addEventListener("change", async () => {
        const nouvelles = [];
        for (const fi of entree.files) nouvelles.push(await compresserImage(fi));
        for (const n of Object.keys(vs)) vs[n].contenu[cle] = [...(vs[n].contenu[cle] || []), ...nouvelles];
        majJson(); dessinerPhotos();
      });
      const libelle = cle === "images" ? "Photos affichées dans le jeu (pour les deux niveaux)" : "Photo cachée dans la récompense (dévoilée seulement une fois le jeu fini)";
      photos.replaceChildren(el("label", { text: libelle }), entree,
        el("div", { class: "vignettes" }, imgs.map((src, i) => el("div", { class: "vignette" }, el("img", { src, alt: "" }),
          el("button", { type: "button", "aria-label": "Retirer", text: "✕", onclick: () => { for (const n of Object.keys(vs)) (vs[n].contenu[cle] || []).splice(i, 1); majJson(); dessinerPhotos(); } })))));
    }

    // Une zone par niveau, en JSON pour les données du jeu.
    let niveauActif = "junior";
    const zoneNiveau = el("div");
    const champs = {};
    function majJson() { if (champs.contenu) champs.contenu.value = JSON.stringify(vs[niveauActif].contenu, null, 2); }
    function lireNiveau() {
      const v = vs[niveauActif];
      if (!champs.meca) return;
      v.mecanique = champs.meca.value;
      const lire = (champ, nom) => { try { return JSON.parse(champ.value || "null"); } catch (e) { throw new Error(`${nom} (${NIVEAUX[niveauActif]}) n’est pas un JSON valide.`); } };
      v.contenu = lire(champs.contenu, "Le contenu") || {};
      v.items = lire(champs.items, "Les réponses par élément") || [];
      v.etapes = lire(champs.etapes, "Les étapes") || [];
      v.bareme = lire(champs.bareme, "Le barème") || {};
      v.reponses = champs.reponses.value.split(",").map((s) => s.trim()).filter(Boolean);
      v.indices = champs.indices.map((x) => x.value.trim()).filter(Boolean);
    }
    function dessinerNiveau() {
      const v = vs[niveauActif];
      const zoneJson = (val) => { const t = el("textarea", { class: "champ json" }); t.value = JSON.stringify(val, null, 2); return t; };
      champs.meca = el("select", { class: "champ" }, Object.entries(MECANIQUES).map(([k, x]) => el("option", { value: k, selected: k === v.mecanique, text: x })));
      champs.contenu = zoneJson(v.contenu);
      champs.reponses = el("input", { class: "champ", value: (v.reponses || []).join(", ") });
      champs.items = zoneJson(v.items);
      champs.etapes = zoneJson(v.etapes);
      champs.bareme = zoneJson(v.bareme);
      champs.indices = [0, 1, 2].map((i) => el("input", { class: "champ", value: (v.indices || [])[i] || "", placeholder: `Indice ${i + 1}` }));
      zoneNiveau.replaceChildren(
        el("div", { class: "onglets" }, Object.entries(NIVEAUX).map(([k, x]) => el("button", { type: "button", class: k === niveauActif ? "actif" : null, text: x,
          onclick: () => { try { lireNiveau(); niveauActif = k; dessinerNiveau(); } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; } } }))),
        el("label", { text: "Type de jeu" }), champs.meca,
        el("label", { text: "Contenu affiché (JSON)" }), champs.contenu,
        el("label", { text: "Réponses acceptées, séparées par des virgules" }), champs.reponses,
        el("details", {}, el("summary", { text: "Réponses par élément, étapes, barème (avancé)" }),
          el("label", { text: "Réponses par élément (liste, quiz)" }), champs.items,
          el("label", { text: "Étapes intermédiaires (escape game)" }), champs.etapes,
          el("label", { text: "Barème (jeux à score)" }), champs.bareme),
        el("label", { text: "Indices, du plus discret au plus clair (−15 points chacun)" }), el("div", { style: "display:grid;gap:6px" }, champs.indices),
        el("div", { class: "actions" }, el("button", { class: "btn secondaire", type: "button", text: `Essayer en ${NIVEAUX[niveauActif]}`,
          onclick: () => { try { lireNiveau(); apercu({ ...c, titre: titre.value, type_score: type.value }, niveauActif, vs[niveauActif]); } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; } } })));
    }

    const msg = el("p", { class: "message" });
    const enregistrer = el("button", { class: "btn", type: "button", text: "Enregistrer" });
    enregistrer.addEventListener("click", async () => {
      enregistrer.disabled = true;
      try {
        lireNiveau();
        for (const n of Object.keys(vs)) {
          vs[n].contenu = vs[n].contenu || {};
          if (envoiPhoto.checked && type.value === "defi") vs[n].contenu.envoi_photo = true; else delete vs[n].contenu.envoi_photo;
        }
        await rpc("adm_maj_case", { p_slug: slug, p_pin: pin, p_numero: c.numero, p_data: { titre: titre.value, famille: famille.value, type_score: type.value, preparation: preparation.value, a_completer: aCompleter.checked } });
        for (const n of Object.keys(vs)) await rpc("adm_maj_variante", { p_slug: slug, p_pin: pin, p_numero: c.numero, p_niveau: n, p_data: vs[n] });
        await charger();
        fermer();
        dessiner();
        E.toast(`Case ${c.numero} enregistrée.`);
        return;
      } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; }
      enregistrer.disabled = false;
    });

    dessinerPhotos();
    dessinerNiveau();
    // Les photos déjà reçues pour ce défi, à comparer et valider sans quitter la case.
    const recues = (donnees.photos || []).filter((ph) => ph.numero === c.numero).map((ph) => {
      const j = donnees.joueurs.find((x) => x.id === ph.joueur_id) || Object.values(donnees.testeurs || {}).find((x) => x.id === ph.joueur_id);
      if (!j) return null;
      const p = progres(j.id, c.numero);
      const validee = !!(p && p.resolue_at);
      return el("div", { class: "ligne-joueuse" },
        el("div", {}, el("strong", { text: j.test ? "Toi (test)" : j.prenom }),
          el("div", { class: "s", text: `envoyée ${fmtHeureCourte(ph.envoyee_at)}${validee ? ` · validé, ${p.points} points` : " · à valider"}` })),
        el("button", { class: validee ? "btn secondaire" : "btn", type: "button", text: validee ? "Voir" : "📷 Comparer et valider",
          onclick: () => { fermer(); voirPhoto(j, c); } }));
    }).filter(Boolean);
    f.append(
      el("div", { class: "fenetre-entete" },
        el("div", {}, el("p", { class: "jour", text: `Case ${c.numero} · ${fmt.format(new Date(c.ouverture))} · flocon ${c.lettre || "—"}` }), el("h2", { text: c.titre || "Nouvelle case" })),
        el("button", { class: "bouton-icone", type: "button", "aria-label": "Fermer", text: "✕", onclick: fermer })),
      el("div", { class: "bloc", style: recues.length || defiPhoto(c) ? "" : "display:none" },
        el("p", { class: "etiquette-bloc", text: "📷 Photos reçues" }),
        recues.length ? el("div", { style: "display:grid;gap:8px" }, recues) : el("p", { class: "consigne", text: "Aucune photo reçue pour l’instant." })),
      el("label", { text: "Titre" }), titre,
      el("div", { class: "deux" }, el("div", {}, el("label", { text: "Famille" }), famille), el("div", {}, el("label", { text: "Calcul des points" }), type)),
      el("label", { text: "À préparer" }), preparation,
      photos,
      zoneNiveau,
      el("label", { style: "display:flex;gap:8px;align-items:center" }, envoiPhoto, "Défi photo\u00a0: le joueur dépose sa photo dans la case (avec «\u00a0Défi validé à la main\u00a0»)"),
      el("label", { style: "display:flex;gap:8px;align-items:center" }, aCompleter, "Jeu encore à compléter"),
      el("div", { class: "actions" }, enregistrer), msg);
  }

  // ------------------------------------------------------------ suivi

  function vueSuivi() {
    const ouvertes = donnees.cases.filter((c) => new Date(c.ouverture) <= maintenant());
    if (!ouvertes.length) return el("div", { class: "bandeau", text: "Aucune case n’est encore ouverte. Le suivi apparaîtra le 1er décembre." });
    const symbole = (p, ph) => !p ? (ph ? "📷" : "·") : p.resolue_at ? String(p.points) : ph ? "📷" : "…";
    return el("div", {}, (donnees.photos || []).length ? blocPhotos(true) : null, el("div", { class: "bloc", style: "overflow-x:auto" },
      el("p", { class: "consigne", text: "Points par case. « … » : commencée. 📷\u00a0: photo de défi à regarder. Touche une case pour la valider (défi, blocage) ou l’effacer." }),
      el("table", { class: "suivi" },
        el("thead", {}, el("tr", {}, el("th", { text: "Case" }), donnees.joueurs.map((j) => el("th", { text: j.prenom })))),
        el("tbody", {},
          el("tr", { class: "total" }, el("td", { text: "Total" }), donnees.joueurs.map((j) => el("td", {}, el("strong", { text: fmtNombre.format(j.total) })))),
          ouvertes.slice().reverse().map((c) => el("tr", {},
            el("td", { text: `${c.numero} · ${c.titre}` }),
            donnees.joueurs.map((j) => {
              const p = progres(j.id, c.numero);
              const ph = photoDe(j.id, c.numero);
              return el("td", {}, el("button", { type: "button", text: symbole(p, ph), title: ph && !(p && p.resolue_at) ? "photo à regarder" : p ? `${p.indices_utilises} indice(s), ${p.erreurs} erreur(s)` : "pas ouverte",
                onclick: async () => {
                  try {
                    if (ph && !(p && p.resolue_at)) { voirPhoto(j, c); return; }
                    if (p && p.resolue_at) {
                      if (!confirm(`Effacer la progression de ${j.prenom} sur la case ${c.numero} ?`)) return;
                      await rpc("adm_progression", { p_slug: slug, p_pin: pin, p_joueur: j.id, p_numero: c.numero, p_action: "effacer" });
                      await charger(); dessiner();
                    } else {
                      const r = prompt(`Valider la case ${c.numero} pour ${j.prenom} : combien de points ?`, "100");
                      if (r === null) return;
                      await valider(j, c, Math.max(0, Math.min(150, parseInt(r, 10) || 0)));
                    }
                  } catch (e) { E.toast(e.message); }
                } }));
            })))))));
  }

  // ------------------------------------------------------------ réglages

  function vueReglages() {
    const o = donnees.occasion;
    const titre = el("input", { class: "champ", value: o.titre });
    const THEMES = { "nuit-hiver": "Nuit d’hiver : bleu nuit et or", botanique: "Botanique : papier crème, vert sapin et or", "botanique-chat": "Botanique au chat : papier crème, chat et souris, aquarelles", "botanique-chat-mini": "Botanique au chat, compact : tout l’écran tient sur le téléphone" };
    const theme = el("select", { class: "champ", "aria-label": "Apparence du calendrier" },
      Object.entries(THEMES).map(([k, v]) => el("option", { value: k, selected: (o.theme || "nuit-hiver") === k, text: v })));
    const debut = el("input", { class: "champ", type: "date", value: o.date_debut });
    const heure = el("input", { class: "champ", type: "time", value: (o.heure_ouverture || "07:00").slice(0, 5) });
    const final = el("textarea", { class: "champ", style: "min-height:140px" }); final.value = o.message_final || "";
    // Bon cadeau : montant maximum et points qui le donnent (vide = score parfait), avec un aperçu pour chaque joueuse.
    const eurosMax = el("input", { class: "champ", type: "number", inputmode: "numeric", min: "0", value: o.euros_max ?? "" });
    const pointsMax = el("input", { class: "champ", type: "number", inputmode: "numeric", min: "1", value: o.points_pour_max ?? "", placeholder: "score parfait" });
    const parfait = 100 * (o.nb_cases || 24) + donnees.cases.reduce((t, c) => t + (c.bonus_equipe || 0), 0);
    const apercuBon = el("p", { class: "consigne" });
    const espaces = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, "\u202f");
    function majBon() {
      const m = parseInt(eurosMax.value, 10), pm = parseInt(pointsMax.value, 10) || parfait;
      if (!m) { apercuBon.textContent = "Sans montant, {euros} reste tel quel dans le message."; return; }
      const euros = (t) => Math.min(m, Math.round((m * Math.max(t, 0)) / pm));
      const vraies = donnees.joueurs.filter((j) => !j.test);
      apercuBon.textContent = `${espaces(pm)} points donnent ${m}\u00a0€ (arrondi à l’euro, jamais plus de ${m}\u00a0€). Aujourd’hui : `
        + (vraies.map((j) => `${j.prenom} ${espaces(j.total || 0)} point${(j.total || 0) >= 2 ? "s" : ""} → ${euros(j.total || 0)}\u00a0€`).join(", ") || "aucune joueuse") + ".";
    }
    eurosMax.addEventListener("input", majBon); pointsMax.addEventListener("input", majBon); majBon();
    const classement = el("input", { type: "checkbox", checked: o.classement_visible });
    const paliers = (o.paliers || []).map((p) => ({ nom: el("input", { class: "champ", value: p.nom }), points: el("input", { class: "champ", type: "number", inputmode: "numeric", value: p.points }) }));
    const joueuses = donnees.joueurs.map((j) => ({
      id: j.id,
      prenom: el("input", { class: "champ", value: j.prenom, "aria-label": "Prénom" }),
      niveau: el("select", { class: "champ", "aria-label": `Niveau de ${j.prenom}` }, Object.entries(NIVEAUX).map(([k, v]) => el("option", { value: k, selected: k === j.niveau, text: v }))),
    }));
    let fond = o.image_fond || null, fondChange = false;
    const apercuFond = el("div", { class: "apercu-fond" });
    const dessinerFond = () => apercuFond.replaceChildren(el("img", { src: fond || (theme.value.startsWith("botanique") ? "img/fond-botanique.svg" : "img/fond-noel.svg"), alt: "Image derrière les portes" }));
    theme.addEventListener("change", () => dessinerFond());
    dessinerFond();
    const fichierFond = el("input", { type: "file", accept: "image/*", class: "champ" });
    fichierFond.addEventListener("change", async () => {
      if (!fichierFond.files[0]) return;
      try { fond = await compresserImage(fichierFond.files[0], 1100); fondChange = true; dessinerFond(); E.toast("Pense à enregistrer les réglages."); } catch (e) { E.toast(e.message); }
    });
    const fondDefaut = el("button", { class: "btn secondaire", type: "button", text: "Remettre l’illustration de Noël",
      onclick: () => { fond = null; fondChange = true; fichierFond.value = ""; dessinerFond(); E.toast("Pense à enregistrer les réglages."); } });
    const msg = el("p", { class: "message" });
    const enregistrer = el("button", { class: "btn", type: "button", text: "Enregistrer les réglages" });
    enregistrer.addEventListener("click", async () => {
      enregistrer.disabled = true;
      try {
        await rpc("adm_maj_occasion", { p_slug: slug, p_pin: pin, p_data: {
          titre: titre.value, theme: theme.value, date_debut: debut.value, heure_ouverture: heure.value, message_final: final.value,
          euros_max: eurosMax.value.trim(), points_pour_max: pointsMax.value.trim(),
          classement_visible: classement.checked,
          ...(fondChange ? { image_fond: fond || "" } : {}),
          paliers: paliers.map((p) => ({ nom: p.nom.value.trim() || "Palier", points: parseInt(p.points.value, 10) || 0 })).sort((a, b) => a.points - b.points),
        } });
        for (const j of joueuses) await rpc("adm_maj_joueur", { p_slug: slug, p_pin: pin, p_joueur: j.id, p_prenom: j.prenom.value.trim(), p_niveau: j.niveau.value });
        await charger(); msg.className = "message succes"; msg.textContent = "Enregistré.";
      } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; }
      enregistrer.disabled = false;
    });
    const base = location.href.split("?")[0].replace(/admin\.html$/, "");
    const lienJeu = `${base}?c=${encodeURIComponent(slug)}`;
    const copier = el("button", { class: "btn secondaire", type: "button", text: "Copier le lien" });
    copier.addEventListener("click", async () => { try { await navigator.clipboard.writeText(lienJeu); E.toast("Lien copié !"); } catch (e) { E.toast("Copie impossible : sélectionne le lien à la main."); } });
    return el("div", {},
      el("div", { class: "bloc" },
        el("label", { style: "margin-top:0", text: `Lien à envoyer à ${prenoms()}` }), el("p", { class: "lien", text: lienJeu }), copier),
      el("div", { class: "bloc" },
        el("label", { style: "margin-top:0", text: "Image cachée derrière les portes" }),
        el("p", { class: "consigne", text: "Chaque case terminée en dévoile un morceau, et l’image est entière quand tout est fini. Une photo en hauteur marche le mieux." }),
        apercuFond, fichierFond, el("div", { class: "actions" }, fondDefaut)),
      el("div", { class: "bloc" },
        el("label", { style: "margin-top:0", text: "Joueuses : prénom et niveau" }),
        el("div", { style: "display:grid;gap:6px" }, joueuses.map((j) => el("div", { class: "deux" }, j.prenom, j.niveau))),
        el("label", { text: "Paliers du cadeau (points)" }),
        el("div", { style: "display:grid;gap:6px" }, paliers.map((p) => el("div", { class: "deux" }, p.nom, p.points))),
        donnees.joueurs.length > 1 ? el("label", { style: "display:flex;gap:8px;align-items:center" }, classement, "Chacun voit les scores des autres") : null,
        el("label", { text: "Titre du calendrier" }), titre,
        el("label", { text: "Apparence" }), theme,
        el("div", { class: "deux" }, el("div", {}, el("label", { text: "Premier jour" }), debut), el("div", {}, el("label", { text: "Heure d’ouverture" }), heure)),
        el("label", { text: "Message final (affiché le 24 à la fin de la finale)" }), final,
        el("p", { class: "consigne", text: "Dans le message, {prenom}, {points} et {euros} sont remplacés pour chaque joueuse : son prénom, son total de points et le montant de son bon." }),
        el("div", { class: "deux" }, el("div", {}, el("label", { text: "Bon cadeau : montant maximum (€)" }), eurosMax), el("div", {}, el("label", { text: "Points pour ce maximum" }), pointsMax)),
        apercuBon,
        el("div", { class: "actions" }, enregistrer), msg),
      el("button", { class: "btn secondaire plein", type: "button", text: "Se déconnecter", onclick: () => { try { sessionStorage.removeItem(`cal-pin-${slug}`); } catch (e) {} pin = null; ecranConnexion(); } }));
  }

  demarrer();
})();
