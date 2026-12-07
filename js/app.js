// Écran des joueuses : calendrier, ouverture magique des cases, jeu du jour, points et flocons.
(function () {
  const { rpc, slugDepuisUrl } = window.CalAPI;
  const E = window.Effets;
  const { el } = window.Jeux;

  const contenu = document.getElementById("contenu");
  const bandeau = document.getElementById("bandeau");
  const puceScore = document.getElementById("puce-etoiles");
  const btnJoueuse = document.getElementById("btn-joueuse");
  const btnSon = document.getElementById("btn-son");

  const slug = slugDepuisUrl();
  // Mode test de l'organisatrice : lien ?t=<joueuse d'essai>, jamais enregistré sur le téléphone.
  const testId = new URLSearchParams(location.search).get("t");
  let etat = null;
  let decalage = 0; // heure du serveur moins heure du téléphone
  let joueur = null;
  let minuteur = null;

  const cleJoueuse = () => `cal-joueuse-${slug}`;
  const maintenant = () => new Date(Date.now() + decalage);

  function lireJoueuse() { try { return localStorage.getItem(cleJoueuse()); } catch (e) { return null; } }
  function ecrireJoueuse(id) { try { localStorage.setItem(cleJoueuse(), id); } catch (e) {} }

  const fmtDate = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long"});
  const fmtHeure = new Intl.DateTimeFormat("fr-FR", { hour: "numeric", minute: "2-digit"});
  const fmtNombre = new Intl.NumberFormat("fr-FR");
  function quand(iso) {
    const d = new Date(iso);
    const h = fmtHeure.format(d).replace(":00", " h").replace(":", " h ");
    return `${fmtDate.format(d).replace(/ 1 /, " 1er ")} à ${h}`;
  }
  const pts = (n) => `${fmtNombre.format(n)} point${Math.abs(n) > 1 ? "s" : ""}`;

  // Réduit une photo de défi (1 600 px au plus, JPEG) pour qu'elle passe vite, même en 4G.
  function reduirePhoto(fichier) {
    return new Promise((ok, ko) => {
      const url = URL.createObjectURL(fichier);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        let cote = 1600, qualite = 0.85, data;
        for (let i = 0; i < 6; i++) {
          const k = Math.min(1, cote / Math.max(img.naturalWidth, img.naturalHeight));
          const cv = document.createElement("canvas");
          cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
          const ctx = cv.getContext("2d");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          data = cv.toDataURL("image/jpeg", qualite);
          if (data.length < 900000) break;
          cote = Math.round(cote * 0.8); qualite = Math.max(0.6, qualite - 0.07);
        }
        ok(data);
      };
      img.onerror = () => { URL.revokeObjectURL(url); ko(new Error("Cette photo est illisible. Essaie avec une autre (JPEG ou PNG).")); };
      img.src = url;
    });
  }

  // ------------------------------------------------------------ chargement

  async function charger() {
    etat = await rpc("cal_etat", { p_slug: slug, p_joueur: joueur });
    decalage = new Date(etat.maintenant).getTime() - Date.now();
    document.getElementById("titre").textContent = etat.titre;
    document.title = etat.titre;
    appliquerTheme(etat.theme);
  }

  // Apparence choisie par l'organisatrice (« nuit-hiver » par défaut, « botanique » ou une variante « botanique-… »).
  // Une variante reprend tout le thème « botanique » et change seulement ses ornements.
  const themeDeBase = (t) => (t && t.startsWith("botanique") ? "botanique" : t);
  // Gardée sur le téléphone pour l'appliquer dès le chargement suivant, sans éclair de l'autre thème.
  const COULEUR_BARRE = { botanique: "#f3ead8" };
  function appliquerTheme(theme) {
    const t = theme && theme !== "nuit-hiver" ? theme : "";
    if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
    const couleur = COULEUR_BARRE[themeDeBase(t)] || "#0a1330";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", couleur);
    // Le raccourci de l'écran d'accueil reprend le nom et la couleur de ce calendrier.
    if (window.Raccourci) window.Raccourci.majManifeste(etat && etat.titre, couleur);
    try { if (t) localStorage.setItem(`cal-theme:${slug}`, t); else localStorage.removeItem(`cal-theme:${slug}`); } catch (e) {}
  }

  async function demarrer() {
    E.neige(document.getElementById("neige"));
    majBoutonSon();
    btnSon.addEventListener("click", () => { E.basculeSon(); majBoutonSon(); });
    if (!testId) btnJoueuse.addEventListener("click", ecranChoix);
    puceScore.addEventListener("click", () => { if (etat && etat.moi) panneauScore(); });

    if (!slug) {
      contenu.replaceChildren(el("p", { class: "bandeau", text: "Ce lien est incomplet. Demande le bon lien à l’organisatrice." }));
      return;
    }
    try {
      joueur = testId || lireJoueuse();
      await charger();
      if (testId && !etat.moi) {
        contenu.replaceChildren(el("p", { class: "bandeau", text: "Ce lien de test ne marche plus. Rouvre-le depuis l’espace parent." }));
        return;
      }
      if ((!joueur || !etat.moi) && !testId && etat.joueurs.length === 1) {
        // Une seule personne joue : pas besoin de lui demander qui elle est.
        joueur = etat.joueurs[0].id; ecrireJoueuse(joueur); await charger();
      }
      if (!joueur || !etat.moi) { joueur = null; ecranChoix(); return; }
      dessinerCalendrier();
      surveiller();
    } catch (e) {
      contenu.replaceChildren(el("p", { class: "bandeau", text: `Impossible de charger le calendrier : ${e.message}` }));
    }
  }

  function majBoutonSon() {
    const actif = E.sonActif();
    btnSon.textContent = actif ? "🔔" : "🔕";
    btnSon.classList.toggle("muet", !actif);
    btnSon.setAttribute("aria-label", actif ? "Couper le son" : "Activer le son");
  }

  // ------------------------------------------------------------ choix de la joueuse

  function ecranChoix() {
    bandeau.classList.add("masque");
    btnJoueuse.textContent = "…";
    const boutons = (etat ? etat.joueurs : []).map((j) =>
      el("button", { type: "button", text: j.prenom, onclick: async () => {
        joueur = j.id; ecrireJoueuse(j.id);
        await charger(); dessinerCalendrier(); surveiller();
      } }));
    contenu.replaceChildren(el("p", { class: "sous-titre", text: "Qui joue sur ce téléphone ?" }), el("div", { class: "choix-joueuse" }, boutons));
  }

  // ------------------------------------------------------------ calendrier

  function statut(c) {
    if (!c.disponible) return "verrouillee";
    if (c.resolue) return "terminee";
    if (c.ouverte) return "ouverte";
    return "disponible";
  }

  // Petits motifs sur certaines portes (thèmes botaniques) : motif et coin (bg, bd, hd).
  const DECOS = {
    botanique: { 6: "baies hd", 13: "pin bg", 14: "baies hd", 15: "houx bg", 23: "houx bd", 24: "grand-pin bg" },
    "botanique-chat": {
      1: "brin-baies hd", 2: "rameau bd", 3: "houx-1 bg", 6: "rameau-2 bd", 7: "brindille hd", 8: "brin-baies-2 hd", 9: "souris bg", 13: "sapin hd",
      14: "houx-2 bd", 15: "brin-g hd", 18: "houx-1 hd", 19: "branche-baies bg", 20: "brin-baies-2 bg", 21: "houx-2 bg", 23: "brin-g bd", 24: "couronne",
    },
  };

  function dessinerCalendrier() {
    btnJoueuse.textContent = etat.moi ? `${etat.moi.prenom} ▾` : "…";
    puceScore.replaceChildren(el("span", { class: "symbole-score", "aria-hidden": "true" }), fmtNombre.format(etat.moi ? etat.moi.total : 0));
    puceScore.setAttribute("aria-label", `Mon score : ${pts(etat.moi ? etat.moi.total : 0)}. Voir le détail`);

    // La case du jour (la plus récente déjà ouverte par la date) est mise en avant ; en mode test avant le début, la première à faire.
    const ouvertesParDate = etat.cases.filter((c) => new Date(c.ouverture) <= maintenant() && !c.resolue);
    const duJour = ouvertesParDate.sort((a, b) => b.numero - a.numero)[0]
      || (etat.moi && etat.moi.test ? etat.cases.filter((c) => !c.resolue).sort((a, b) => a.numero - b.numero)[0] : null);
    const grille = el("div", { class: "calendrier" }, etat.cases.map((c) => {
      const s = statut(c);
      const taille = c.numero === etat.nb_cases ? " grande" : c.numero === 1 ? " large" : "";
      const interieur = s === "terminee"
        ? [c.lettre ? el("span", { class: "flocon-case", text: c.lettre }) : el("span", { text: "✓" }), el("span", { class: "points-case", text: `${c.points}\u00a0pts` })]
        : el("span", { class: "etincelle", text: "✨" });
      const libelle = { verrouillee: "pas encore ouverte", terminee: `terminée, ${pts(c.points)}`, ouverte: "commencée", disponible: "disponible" }[s];
      const jour = duJour && duJour.numero === c.numero && s !== "verrouillee" ? " aujourdhui" : "";
      const decos = DECOS[etat.theme] || (String(etat.theme).startsWith("botanique-chat") ? DECOS["botanique-chat"] : DECOS.botanique);
      const deco = decos[c.numero] ? el("span", { class: `deco ${decos[c.numero]}`, "aria-hidden": "true" }) : null;
      const b = el("button", { class: `case c${c.numero % 4} ${s}${taille}${jour}`, type: "button", "aria-label": `Case ${c.numero}, ${libelle}` },
        el("div", { class: "interieur" }, interieur),
        el("div", { class: "porte" }, deco, el("span", { class: "numero", text: c.numero }), s === "verrouillee" ? el("span", { class: "cadenas", text: "🔒" }) : null));
      b.addEventListener("click", () => toucherCase(c, b));
      return b;
    }));
    const tout = etat.cases.length > 0 && etat.cases.every((c) => c.resolue);
    const voirImage = tout ? el("div", { class: "rangee centre", style: "margin-top:16px" },
      el("button", { class: "btn", type: "button", text: "🖼️ Voir l’image en entier", onclick: imageEntiere })) : null;
    contenu.replaceChildren(grille, voirImage || "");
    majBandeau();
    placerFond(grille);
    proposerSurprise();
    // Une fois par visite, une seconde après le calendrier : l'invitation à créer le raccourci.
    if (!raccourciPropose && window.Raccourci) {
      raccourciPropose = true;
      setTimeout(() => window.Raccourci.proposer({ nom: etat.titre, test: !!(testId || (etat.moi && etat.moi.test)) }), 1000);
    }
  }
  let raccourciPropose = false;

  // ------------------------------------------------------------ image derrière les portes
  // Chaque case terminée dévoile son morceau d'une grande image (photo choisie par l'organisatrice,
  // ou l'illustration de Noël). L'image n'est téléchargée qu'une fois, puis gardée sur le téléphone.

  const FOND_DEFAUT = "img/fond-noel.svg";
  const FONDS_THEME = { botanique: "img/fond-botanique.svg" };
  let fond = { version: undefined, src: null, img: null };

  async function chargerFond() {
    const version = etat.fond || `defaut-${etat.theme || ""}`;
    if (fond.version === version && fond.img) return fond;
    let src = FONDS_THEME[themeDeBase(etat.theme)] || FOND_DEFAUT;
    if (etat.fond) {
      const cle = `cal-fond-${slug}`;
      let cache = null;
      try { cache = JSON.parse(localStorage.getItem(cle) || "null"); } catch (e) {}
      let data = cache && cache.v === etat.fond ? cache.data : null;
      if (!data) {
        try { data = await rpc("cal_fond", { p_slug: slug }); } catch (e) {}
        if (data) { try { localStorage.setItem(cle, JSON.stringify({ v: etat.fond, data })); } catch (e) {} }
      }
      if (data) {
        // Une adresse courte (blob:) plutôt que la photo entière recopiée dans le style de 24 cases.
        try { src = URL.createObjectURL(await (await fetch(data)).blob()); } catch (e) { src = data; }
      }
    }
    const img = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
    fond = { version, src, img };
    return fond;
  }

  async function placerFond(grille) {
    const f = await chargerFond();
    if (!f.img || !grille.isConnected) return;
    const g = grille.getBoundingClientRect();
    const iw = f.img.naturalWidth || 400, ih = f.img.naturalHeight || 700;
    const k = Math.max(g.width / iw, g.height / ih);
    const bw = iw * k, bh = ih * k, ox = (bw - g.width) / 2, oy = (bh - g.height) / 2;
    for (const b of grille.querySelectorAll(".case.terminee")) {
      const r = b.getBoundingClientRect();
      const int = b.querySelector(".interieur");
      b.classList.add("avec-fond");
      int.style.backgroundImage = `url("${f.src}")`;
      int.style.backgroundSize = `${bw}px ${bh}px`;
      int.style.backgroundPosition = `${-(r.left - g.left + ox)}px ${-(r.top - g.top + oy)}px`;
    }
  }
  let finRedim = null;
  window.addEventListener("resize", () => {
    clearTimeout(finRedim);
    finRedim = setTimeout(() => { const g = document.querySelector(".calendrier"); if (g) placerFond(g); }, 150);
  });

  function imageEntiere() {
    const { fenetre, fermer } = fenetreModale("L’image en entier");
    fenetre.append(
      el("div", { class: "fenetre-entete" }, el("div", {}, el("h2", { text: "L’image en entier" })), boutonFermer(fermer)),
      el("img", { class: "image-entiere", src: fond.src || FOND_DEFAUT, alt: "L’image cachée derrière les portes" }));
  }

  // ------------------------------------------------------------ cadeau surprise
  // L'organisatrice l'envoie depuis son espace ; il s'ouvre la prochaine fois que le calendrier s'affiche.

  const surprisesMontrees = new Set();
  function proposerSurprise() {
    const s = etat && etat.surprise;
    if (!s || surprisesMontrees.has(s.id) || document.querySelector(".voile")) return;
    surprisesMontrees.add(s.id);
    const { fenetre, fermer, quandFerme } = fenetreModale("Cadeau surprise");
    const boite = el("div", { class: "cadeau-boite", "aria-hidden": "true", text: "🎁" });
    const ouvrir = el("button", { class: "btn plein", type: "button", text: "Ouvrir mon cadeau" });
    const zone = el("div", { class: "cadeau-zone" }, boite,
      el("h2", { class: "cadeau-titre", text: "Une surprise t’attend !" }),
      el("p", { class: "consigne centre-texte", text: "Quelqu’un a pensé à toi aujourd’hui…" }), ouvrir);
    let ouvert = false;
    ouvrir.addEventListener("click", () => {
      if (ouvert) return;
      ouvert = true;
      rpc("cal_surprise_vue", { p_slug: slug, p_joueur: joueur, p_id: s.id }).catch(() => {});
      boite.classList.add("ouvre");
      E.fanfare(); E.confettis(); E.vibre([20, 40, 20]);
      setTimeout(() => {
        zone.replaceChildren(
          el("p", { class: "etiquette-cadeau", text: "🎁 Ta surprise" }),
          el("p", { class: "cadeau-message", text: s.message }),
          s.image ? el("img", { class: "cadeau-image", src: s.image, alt: "" }) : "",
          el("button", { class: "btn plein", type: "button", text: "Merci !", onclick: fermer }));
      }, 700);
    });
    // Fermée sans l'ouvrir : elle reviendra au prochain affichage du calendrier.
    quandFerme(() => { if (!ouvert) surprisesMontrees.delete(s.id); });
    fenetre.append(el("div", { class: "fenetre-entete" }, el("div", {}), boutonFermer(fermer)), zone);
  }

  function majBandeau() {
    const dispo = etat.cases.filter((c) => c.disponible);
    const prochaine = etat.cases.filter((c) => !c.disponible).sort((a, b) => a.numero - b.numero)[0];
    const aJouer = dispo.filter((c) => !c.resolue).sort((a, b) => b.numero - a.numero)[0];
    bandeau.classList.remove("masque");
    if (etat.moi && etat.moi.test) {
      bandeau.replaceChildren("✎ ", el("strong", { text: "Mode test" }), " · Toutes les cases sont accessibles");
    } else if (!dispo.length && prochaine) {
      bandeau.replaceChildren("La première case s’ouvrira le ", el("strong", { text: quand(prochaine.ouverture) }), ". Patience…");
    } else if (aJouer) {
      bandeau.replaceChildren("✨ ", el("strong", { text: `La case ${aJouer.numero} t’attend !` }));
    } else if (prochaine) {
      bandeau.replaceChildren("Prochaine case : ", el("strong", { text: quand(prochaine.ouverture) }));
    } else {
      bandeau.replaceChildren(el("strong", { text: "Joyeux Noël !" }));
    }
    // Un seul bloc de texte (le thème « botanique » l'encadre de deux filets).
    bandeau.replaceChildren(el("span", { class: "texte-bandeau" }, [...bandeau.childNodes]));
  }

  // Recharge quand une nouvelle case s'ouvre, et toutes les 5 minutes.
  function surveiller() {
    clearTimeout(minuteur);
    const prochaine = etat.cases.filter((c) => !c.disponible).sort((a, b) => a.numero - b.numero)[0];
    let attente = 5 * 60 * 1000;
    if (prochaine) attente = Math.min(attente, Math.max(1000, new Date(prochaine.ouverture) - maintenant() + 1500));
    minuteur = setTimeout(async () => {
      if (!document.querySelector(".voile")) { try { await charger(); dessinerCalendrier(); } catch (e) {} }
      surveiller();
    }, attente);
  }
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "visible" && etat && joueur && !document.querySelector(".voile")) {
      try { await charger(); dessinerCalendrier(); surveiller(); } catch (e) {}
    }
  });

  async function toucherCase(c, bouton) {
    if (document.querySelector(".voile")) return; // une case est déjà ouverte
    if (!c.disponible) {
      bouton.classList.remove("secoue"); void bouton.offsetWidth; bouton.classList.add("secoue");
      E.vibre(30);
      E.toast(`Patience… rendez-vous le ${quand(c.ouverture)}.`);
      return;
    }
    const premiereFois = !c.ouverte;
    const promesse = rpc("cal_ouvrir", { p_slug: slug, p_joueur: joueur, p_numero: c.numero });
    if (premiereFois) {
      bouton.classList.add("anim-ouverture");
      const r = bouton.getBoundingClientRect();
      E.carillon();
      E.vibre([20, 40, 60]);
      setTimeout(() => E.poussiereEtoiles(r.left + r.width / 2, r.top + r.height / 2), 250);
      await new Promise((ok) => setTimeout(ok, 1000));
    }
    try {
      const donnees = await promesse;
      ouvrirFenetre(donnees, c);
    } catch (e) {
      bouton.classList.remove("anim-ouverture");
      E.toast(e.message === "pas encore" ? "Pas encore ! Reviens plus tard." : e.message);
    }
  }

  // ------------------------------------------------------------ fenêtres

  function fenetreModale(titreAria) {
    const voile = el("div", { class: "voile", role: "dialog", "aria-modal": "true", "aria-label": titreAria });
    const fenetre = el("div", { class: "fenetre", tabindex: "-1" });
    voile.appendChild(fenetre);
    document.body.appendChild(voile);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    contenu.inert = true;
    setTimeout(() => fenetre.focus({ preventScroll: true }), 50);
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => voile.classList.add("visible"));
    let surFermeture = null;
    const fermer = () => {
      voile.classList.remove("visible");
      document.body.style.overflow = "";
      if (!document.querySelectorAll(".voile.visible").length) contenu.inert = false;
      setTimeout(() => voile.remove(), 350);
      document.removeEventListener("keydown", echap);
      if (surFermeture) surFermeture();
    };
    function echap(e) { if (e.key === "Escape") fermer(); }
    voile.addEventListener("click", (e) => { if (e.target === voile) fermer(); });
    document.addEventListener("keydown", echap);
    return { fenetre, fermer, quandFerme: (f) => (surFermeture = f) };
  }

  function boutonFermer(fermer) {
    return el("button", { class: "bouton-icone", type: "button", "aria-label": "Fermer", text: "✕", onclick: fermer });
  }

  // Le détail du score : total, paliers, classement, flocons.
  function panneauScore() {
    const { fenetre, fermer } = fenetreModale("Mon score");
    const total = etat.moi.total;
    const paliers = (etat.paliers || []).slice().sort((a, b) => a.points - b.points);
    const maxi = Math.max(paliers.length ? paliers[paliers.length - 1].points : 1000, total) * 1.08;
    const prochain = paliers.find((p) => total < p.points);
    const barre = el("div", { class: "jauge" },
      el("div", { class: "jauge-remplie", style: `width:${Math.min(100, (total / maxi) * 100)}%` }),
      paliers.map((p) => el("div", { class: `jauge-palier ${total >= p.points ? "atteint" : ""}`, style: `left:${(p.points / maxi) * 100}%` })));
    const legende = el("div", { class: "legende-paliers" }, paliers.map((p, i) => el("span", { class: `palier ${total >= p.points ? "atteint" : ""}` },
      `${total >= p.points ? "✓" : i === 0 ? "🎁" : "⭐"} ${p.nom} : ${fmtNombre.format(p.points)}`)));
    const lettres = etat.cases.filter((c) => c.numero < etat.nb_cases).sort((a, b) => a.numero - b.numero);
    fenetre.append(
      el("div", { class: "fenetre-entete" }, el("div", {}, el("p", { class: "jour", text: etat.moi.prenom }), el("h2", { text: "Mon score" })), boutonFermer(fermer)),
      el("div", { class: "bloc centre-texte" },
        el("div", { class: "grand-score", text: fmtNombre.format(total) }),
        el("p", { class: "consigne", style: "margin:0", text: "points" }),
        barre, legende,
        el("p", { class: "texte-jeu", style: "margin-top:12px", text: prochain ? `Encore ${pts(prochain.points - total)} pour « ${prochain.nom} ».` : (paliers.length ? "Tous les paliers sont atteints. Bravo !" : "") })),
      etat.classement ? el("div", { class: "bloc" }, el("p", { class: "etiquette-bloc", text: "Les scores de la famille" }),
        el("ol", { class: "classement" }, etat.classement.map((x) => el("li", { class: x.prenom === etat.moi.prenom ? "moi" : null }, el("span", { text: x.prenom }), el("strong", { text: fmtNombre.format(x.total) }))))) : "",
      etat.flocons === false ? "" : el("div", { class: "bloc" }, el("p", { class: "etiquette-bloc", text: "Mes flocons" }),
        el("p", { class: "consigne", text: "Chaque jeu terminé donne un flocon et sa lettre. Garde-les précieusement : ils serviront le 24." }),
        el("div", { class: "flocons" }, lettres.map((c) => el("div", { class: `flocon ${c.lettre ? "gagne" : ""}`, title: `Case ${c.numero}` },
          el("span", { class: "lettre-flocon", text: c.lettre || "❄" }), el("span", { class: "jour-flocon", text: c.numero }))))),
      el("div", { class: "bloc" }, el("p", { class: "etiquette-bloc", text: "Comment gagner des points" }),
        el("ul", { class: "regles" },
          el("li", { text: "Chaque jeu rapporte jusqu’à 100 points." }),
          el("li", { text: "Un indice coûte 15 points." }),
          el("li", { text: "Un jeu terminé un autre jour que le sien perd 20 points." }),
          el("li", { text: "Pour les jeux à score, la meilleure tentative compte." }))));
  }

  function ouvrirFenetre(donnees, c) {
    const { fenetre, fermer, quandFerme } = fenetreModale(`Case ${c.numero}`);
    quandFerme(async () => { try { await charger(); dessinerCalendrier(); surveiller(); } catch (e) {} });

    let d = donnees;
    const zoneJeu = el("div", { class: "bloc zone-jeu" });
    const zoneBas = el("div");
    const args = (extra) => ({ p_slug: slug, p_joueur: joueur, p_numero: c.numero, ...extra });

    function traiter(r) {
      if (!r || r.numero === undefined) return r;
      const avant = d;
      d = r;
      rafraichir();
      if (!avant.resolue && d.resolue) celebrer(r);
      else if (r.etape_ok || (d.items_ok || []).length > (avant.items_ok || []).length) { E.carillon(); E.vibre([30, 50, 30]); }
      else if (r.points_obtenus !== undefined) E.toast(r.points_obtenus >= avant.points ? `Nouveau record : ${pts(r.points_obtenus)} !` : `${pts(r.points_obtenus)} pour cette partie. Ton record reste ${pts(avant.points)}.`);
      return r;
    }

    const outils = {
      repondre: async (texte, item) => traiter(await rpc("cal_repondre", args({ p_reponse: texte, p_item: item === undefined ? null : item }))),
      essai: async (texte) => traiter(await rpc("cal_essai", args({ p_essai: texte }))),
      score: async (resultat) => traiter(await rpc("cal_score", args({ p_resultat: resultat }))),
      // Finale : acheter le flocon d’une case non terminée, puis relire la case.
      flocon: async (numero) => { await rpc("cal_flocon", { p_slug: slug, p_joueur: joueur, p_numero: numero }); return traiter(await rpc("cal_ouvrir", args())); },
    };

    function celebrer(r) {
      const perdu = r && r.gagne === false;
      if (perdu) { E.carillon(); } else { E.fanfare(); E.confettis(); }
      E.vibre([60, 40, 120]);
    }

    function rafraichir() {
      window.Jeux.rendre(zoneJeu, d, outils);
      dessinerBas();
    }

    function blocIndices() {
      const indices = el("div", {}, (d.indices || []).map((t, i) => el("p", { class: "indice" }, el("strong", { text: `Indice ${i + 1} : ` }), t)));
      const restants = d.nb_indices - (d.indices || []).length;
      const btnIndice = restants > 0 ? el("button", { class: "btn secondaire plein", type: "button", text: `💡 Un indice (−15 points, ${restants} restant${restants > 1 ? "s" : ""})` }) : null;
      if (btnIndice) btnIndice.addEventListener("click", async () => {
        if (!confirm("Un indice coûte 15 points sur cette case. On y va ?")) return;
        btnIndice.disabled = true;
        try { d = await rpc("cal_indice", args()); rafraichir(); }
        catch (e) { E.toast(e.message); btnIndice.disabled = false; }
      });
      return [indices, btnIndice];
    }

    // Défi photo : la photo se dépose dans la case, se compare à l’originale et se valide.
    // Selon la case : chaque joueur valide sa photo, tous valident la même photo (photo commune),
    // ou c’est l’organisatrice qui valide depuis son espace.
    let photoDefi; // undefined : pas encore lue ; sinon la réponse de cal_photo_defi_lire
    function blocPhotoDefi() {
      const bloc = el("div", { class: "bloc photo-defi" });
      const lire = () => rpc("cal_photo_defi_lire", args()).then((r) => { photoDefi = r || {}; }, () => { photoDefi = {}; });
      const dessinerPhoto = () => {
        const ph = photoDefi || {};
        const msg = el("p", { class: "message", role: "status" });
        const entree = el("input", { type: "file", accept: "image/*", class: "fichier-cache", tabindex: "-1", "aria-hidden": "true" });
        const envoyer = el("button", { class: ph.image ? "btn secondaire plein" : "btn plein", type: "button", text: ph.image ? "📷 Changer la photo" : "📷 Déposer la photo" });
        envoyer.addEventListener("click", () => {
          if (ph.image && ph.commune && (ph.valideurs || []).some((x) => x.valide) && !confirm("Une nouvelle photo efface les validations déjà données. On la change\u202f?")) return;
          entree.click();
        });
        entree.addEventListener("change", async () => {
          const f = entree.files && entree.files[0];
          if (!f) return;
          envoyer.disabled = true; msg.className = "message"; msg.textContent = "Envoi de la photo…";
          try {
            const image = await reduirePhoto(f);
            await rpc("cal_photo_defi", args({ p_image: image }));
            await lire();
            E.carillon(); E.vibre([30, 50, 30]);
            dessinerPhoto();
            E.toast(ph.je_valide || photoDefi.je_valide ? "Photo déposée\u202f! Compare-la à l’originale avant de valider." : "Photo déposée\u202f!");
          } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; envoyer.disabled = false; entree.value = ""; }
        });

        const original = ((d.contenu || {}).images || [])[0];
        const nom = ph.par_moi || !ph.auteur ? "ta photo" : ph.auteur;
        const valider = ph.image && ph.je_valide && !ph.j_ai_valide
          ? el("button", { class: "btn plein", type: "button", text: "✅ Je valide la photo" }) : null;
        if (valider) valider.addEventListener("click", async () => {
          valider.disabled = true;
          try {
            const r = await rpc("cal_photo_valider", args());
            await lire();
            traiter(r);
            if (!r.resolue) {
              const attente = (photoDefi.valideurs || []).filter((x) => !x.valide).map((x) => x.prenom);
              E.toast(attente.length ? `Merci\u202f! Il manque encore ${attente.join(" et ")}.` : "Merci\u202f!");
            }
          } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; valider.disabled = false; }
        });

        const peutDeposer = ph.je_depose !== false;
        const qui = (ph.deposeurs || []).join(" ou ");
        let consigne;
        if (!ph.image && !peutDeposer && etat.moi && etat.moi.test) consigne = "Mode test\u00a0: la photo se dépose dans l’autre niveau (celui de la personne qui prend la photo). Reviens ensuite ici pour la comparer et la valider.";
        else if (!ph.image && !peutDeposer) consigne = `${qui ? `${qui} n’a` : "Personne n’a"} pas encore déposé la photo. Elle apparaîtra ici\u00a0: tu pourras la comparer à l’originale et la valider.`;
        else if (!ph.image) consigne = ph.commune ? "Défi relevé\u202f? Dépose ici la photo du groupe. Elle apparaîtra dans la case de chacun pour la comparer et la valider."
          : ph.je_valide ? "Défi relevé\u202f? Dépose ta photo ici, puis compare-la à l’originale et valide-la."
          : "Défi relevé\u202f? Dépose ta photo ici\u00a0: l’organisatrice la verra dans son espace et validera tes points.";
        else if (ph.je_valide && !ph.j_ai_valide) consigne = original ? "Compare la photo à l’originale avec le curseur, puis valide-la si tout y est." : "Regarde bien la photo, puis valide-la si tout y est.";
        else if (ph.je_valide) consigne = ph.commune ? "Tu as validé la photo ✓" : "Tu as validé ta photo ✓";
        else consigne = ph.commune ? `La photo est déposée. ${(() => { const n = (ph.valideurs || []).map((x) => x.prenom); return n.length > 1 ? `${n.slice(0, -1).join(", ")} et ${n[n.length - 1]} la comparent et la valident` : n.length ? `${n[0]} la compare et la valide` : "Chacun la compare et la valide"; })()} dans sa case.` : "Ta photo est bien arrivée. L’organisatrice va la regarder et valider tes points.";

        bloc.replaceChildren(...[
          el("p", { class: "consigne", style: "margin:0 0 10px", text: consigne }),
          ph.image ? (original ? window.Jeux.comparateur(original, ph.image, ph.par_moi || !ph.auteur ? "toi" : ph.auteur) : el("img", { class: "photo-envoyee", src: ph.image, alt: `Photo de ${nom}` })) : null,
          ph.image ? el("p", { class: "consigne centre-texte", style: "margin:8px 0 0", text: `Déposée${ph.commune && ph.auteur && !ph.par_moi ? ` par ${ph.auteur}` : ""} ${quand(ph.envoyee_at)}` }) : null,
          ph.commune && (ph.valideurs || []).length ? el("ul", { class: "valideurs", "aria-label": "Validations" },
            ph.valideurs.map((x) => el("li", { class: x.valide ? "ok" : null, text: `${x.valide ? "✓ " : ""}${x.prenom}` }))) : null,
          peutDeposer ? entree : null, el("div", { class: "actions" }, valider, peutDeposer ? envoyer : null), msg].filter(Boolean));
      };
      if (photoDefi === undefined) {
        bloc.append(el("p", { class: "consigne", style: "margin:0", text: "…" }));
        lire().then(dessinerPhoto);
      } else dessinerPhoto();
      return bloc;
    }

    function dessinerBas() {
      const parties = [];
      const t = d.type_score;

      if (!d.resolue) {
        if (t === "enigme" && !window.Jeux.saisieIntegree(d)) {
          const champ = el("input", { class: "champ", placeholder: "Ta réponse", autocomplete: "off", autocapitalize: "characters", "aria-label": "Ta réponse" });
          const msg = el("p", { class: "message", role: "status" });
          const valider = el("button", { class: "btn", type: "button", text: "Vérifier" });
          const envoyer = async () => {
            if (!champ.value.trim()) return;
            valider.disabled = true;
            try {
              const r = await outils.repondre(champ.value);
              if (r.attente) { msg.className = "message erreur"; msg.textContent = `Trop d’essais d’un coup : patiente ${r.attente} secondes.`; }
              else if (!r.ok) { msg.className = "message erreur"; msg.textContent = "Ce n’est pas ça… essaie encore !"; E.erreur(); E.vibre([40, 40, 40]); champ.select(); }
            } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; }
            valider.disabled = false;
          };
          valider.addEventListener("click", envoyer);
          champ.addEventListener("keydown", (e) => { if (e.key === "Enter") envoyer(); });
          const cc = d.contenu || {};
          const libelle = d.mecanique !== "escape" ? "Quelle est la réponse ?" : (d.etape || 0) >= d.nb_etapes && cc.libelle_final ? cc.libelle_final : `${cc.libelle || "Le mot qui ouvre le cadenas n°"} ${(d.etape || 0) + 1}`;
          parties.push(el("div", { class: "bloc" }, el("p", { class: "consigne", style: "margin:0", text: libelle }),
            el("div", { class: "ligne-reponse" }, champ, valider), msg, blocIndices()));
        } else if (t === "enigme" || t === "liste") {
          const extra = [];
          if (t === "liste") {
            const n = (d.items_ok || []).length;
            extra.push(el("p", { class: "consigne", style: "margin:0", text: `${n} trouvé${n > 1 ? "s" : ""} sur ${d.nb_items}.` }));
            const stop = el("button", { class: "btn secondaire plein", type: "button", text: "Je m’arrête là et je garde mes points" });
            stop.addEventListener("click", async () => {
              if (!confirm("Tu gardes les points de ce que tu as trouvé, et la case sera terminée. Sûre ?")) return;
              stop.disabled = true;
              try { traiter(await rpc("cal_terminer", args())); } catch (e) { E.toast(e.message); stop.disabled = false; }
            });
            extra.push(blocIndices(), stop);
          } else extra.push(blocIndices());
          parties.push(el("div", { class: "bloc" }, extra));
        } else if (t === "defi" && d.contenu && d.contenu.envoi_photo) {
          parties.push(blocPhotoDefi());
        } else if (t === "defi") {
          parties.push(el("div", { class: "bloc" }, el("p", { class: "consigne", style: "margin:0", text: (d.contenu && d.contenu.validation) || "Défi relevé ? Envoie ta photo sur le groupe de la famille : l’organisatrice validera tes points ici." })));
        }
      } else {
        const norm = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        const dernier = (d.essais || [])[(d.essais || []).length - 1];
        const perdu = t === "essais" && !!dernier && norm(dernier.essai) !== norm(d.solution);
        const titre = perdu ? (d.mecanique === "mastermind" ? (d.contenu && d.contenu.vignettes ? "Le coffre est resté fermé." : `Le code était ${window.Jeux.code(d.solution)}`) : `Le mot était ${d.solution}.`) : t === "defi" ? "Défi validé !" : "Bravo !";
        const resultat = el("div", { class: "revelation resultat" },
          el("div", { class: "etiquette", text: titre }),
          el("div", { class: "points-gagnes", text: `+${d.points}` }),
          el("div", { text: "points" }),
          d.lettre ? el("div", { class: "flocon-gagne" }, el("span", { class: "lettre-flocon", text: d.lettre }), el("span", { text: "Flocon gagné !" })) : null);
        parties.push(resultat);
        // Une récompense cachée dans le jeu (par exemple un bon dans un coffre), révélée à la fin.
        const cr = d.contenu || {};
        if (cr.recompense || (cr.recompense_images || []).length) {
          parties.push(el("div", { class: "revelation" }, el("div", { class: "etiquette", text: cr.recompense_titre || "🎁 Ta récompense" }),
            cr.recompense ? el("p", { class: "texte-jeu", text: cr.recompense }) : null,
            (cr.recompense_images || []).map((src) => el("img", { class: "photo-recompense", src, alt: "Ta récompense" }))));
        }
        if (t === "score" && d.tentatives < d.tentatives_max) {
          const n = d.tentatives_max - d.tentatives;
          parties.push(el("p", { class: "consigne centre-texte", text: `Tu peux rejouer pour battre ton record : encore ${n} tentative${n > 1 ? "s" : ""}.` }));
        }
        if (d.derniere && d.message_final) {
          parties.push(el("div", { class: "revelation" }, el("div", { class: "etiquette", text: "Un dernier message" }), el("p", { class: "texte-jeu", text: d.message_final })));
          parties.push(el("button", { class: "btn plein", type: "button", text: "🏆 Voir mon score final", onclick: async () => { try { await charger(); } catch (e) {} panneauScore(); } }));
        }
      }
      zoneBas.replaceChildren(...parties);
    }

    const cas = etat.cases.find((x) => x.numero === c.numero);
    fenetre.append(
      el("div", { class: "fenetre-entete" },
        el("div", {}, el("p", { class: "jour", text: `Case ${c.numero} · ${cas ? fmtDate.format(new Date(cas.ouverture)) : ""}${d.famille ? " · " + d.famille : ""}` }), el("h2", { text: d.titre || `Case ${c.numero}` })),
        boutonFermer(fermer)),
      zoneJeu, zoneBas,
      etat.moi && etat.moi.test ? el("div", { class: "bloc" }, el("button", { class: "btn secondaire plein", type: "button", text: "↺ Rejouer ce jeu depuis le début (mode test)", onclick: async (ev) => {
        const b = ev.currentTarget; b.disabled = true;
        try {
          await rpc("cal_rejouer", args());
          window.Jeux.oublier(c.numero);
          d = await rpc("cal_ouvrir", args());
          rafraichir();
          zoneJeu.scrollIntoView({ behavior: "smooth", block: "start" });
          E.toast("Jeu remis à zéro.");
        } catch (e) { E.toast(e.message); }
        b.disabled = false;
      } })) : "");
    rafraichir();
  }

  demarrer();
})();
