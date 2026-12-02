// Raccourci sur l'écran d'accueil : manifeste propre à chaque calendrier, et invitation à l'installer.
//
// Chaque page d'entrée peut régler son raccourci avec des balises <meta> (sinon, valeurs par défaut) :
//   raccourci-nom        nom court sous l'icône (12 caractères au plus)
//   raccourci-couleur    couleur de la barre et du fond au lancement
//   raccourci-icone-64 / raccourci-icone-180 / raccourci-icone-512   adresses des icônes
(function () {
  const meta = (nom, defaut) => {
    const m = document.querySelector(`meta[name="${nom}"]`);
    return (m && m.getAttribute("content")) || defaut;
  };
  const absolue = (chemin) => new URL(chemin, document.baseURI).href;
  const reglages = () => ({
    nom: meta("raccourci-nom", "Avent").slice(0, 12),
    couleur: meta("raccourci-couleur", meta("theme-color", "#f3ead8")),
    icone64: meta("raccourci-icone-64", "icone-64.png"),
    icone180: meta("raccourci-icone-180", "icone-180.png"),
    icone512: meta("raccourci-icone-512", "icone-512.png"),
  });

  function poseLien(rel, href, extra) {
    let l = document.querySelector(`link[rel="${rel}"]`);
    if (!l) { l = document.createElement("link"); l.rel = rel; document.head.appendChild(l); }
    l.href = href;
    for (const [k, v] of Object.entries(extra || {})) l.setAttribute(k, v);
  }
  function poseMeta(nom, valeur) {
    let m = document.querySelector(`meta[name="${nom}"]`);
    if (!m) { m = document.createElement("meta"); m.name = nom; document.head.appendChild(m); }
    m.setAttribute("content", valeur);
  }

  // Le manifeste est fabriqué ici pour que le raccourci rouvre exactement ce calendrier (?c=… et ?j=…).
  // couleur : celle du thème affiché, donnée par app.js une fois le calendrier chargé.
  function majManifeste(nomComplet, couleur) {
    const r = reglages();
    const fond = couleur || r.couleur;
    const depart = new URL(location.href);
    depart.searchParams.delete("t"); // jamais un lien de test dans un raccourci
    depart.hash = "";
    const manifeste = {
      id: depart.href,
      name: nomComplet || document.title || r.nom,
      short_name: r.nom,
      start_url: depart.href,
      scope: absolue("./"),
      display: "standalone",
      background_color: fond,
      theme_color: fond,
      lang: "fr",
      icons: [
        { src: absolue(r.icone180), sizes: "180x180", type: "image/png" },
        { src: absolue(r.icone512), sizes: "512x512", type: "image/png", purpose: "any" },
      ],
    };
    poseLien("manifest", "data:application/manifest+json;charset=utf-8," + encodeURIComponent(JSON.stringify(manifeste)));
    poseLien("apple-touch-icon", absolue(r.icone180), { sizes: "180x180" });
    poseLien("icon", absolue(r.icone64), { type: "image/png", sizes: "64x64" });
    poseMeta("apple-mobile-web-app-capable", "yes");
    poseMeta("mobile-web-app-capable", "yes");
    poseMeta("apple-mobile-web-app-status-bar-style", "black-translucent");
    poseMeta("apple-mobile-web-app-title", r.nom);
    if (couleur) poseMeta("theme-color", couleur);
  }

  // ------------------------------------------------------------ invitation

  const ua = navigator.userAgent || "";
  const estIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const estAndroid = /Android/i.test(ua);
  const estMobile = estIOS || estAndroid;
  const estRaccourci = () => (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;

  // Mémoire sur le téléphone : nombre d'affichages, et « fini » (fait ou installé).
  const CLE = "cal-raccourci";
  function lire() {
    try { return JSON.parse(localStorage.getItem(CLE)) || { vues: 0, fini: false }; } catch (e) { return { vues: 0, fini: false }; }
  }
  function ecrire(m) { try { localStorage.setItem(CLE, JSON.stringify(m)); } catch (e) {} }
  const terminer = () => { const m = lire(); m.fini = true; ecrire(m); };

  let invitationAndroid = null; // événement beforeinstallprompt gardé pour le bouton « Installer »
  let surInvitation = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    invitationAndroid = e;
    if (surInvitation) surInvitation();
  });
  window.addEventListener("appinstalled", terminer);

  const NS = "http://www.w3.org/2000/svg";
  function icone(chemins) {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("class", "icone-raccourci");
    s.setAttribute("aria-hidden", "true");
    for (const d of chemins) {
      const p = document.createElementNS(NS, "path");
      p.setAttribute("d", d);
      s.appendChild(p);
    }
    return s;
  }
  // Partager d'iOS : carré ouvert et flèche vers le haut. Plus : carré arrondi avec un +.
  const iconePartager = () => icone(["M8 9H6.5A1.5 1.5 0 0 0 5 10.5v9A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 17.5 9H16", "M12 15V3", "M8.5 6.5 12 3l3.5 3.5"]);
  const iconePlus = () => icone(["M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z", "M12 8.5v7", "M8.5 12h7"]);

  function noeud(tag, classe, ...enfants) {
    const n = document.createElement(tag);
    if (classe) n.className = classe;
    for (const e of enfants) if (e !== null && e !== undefined) n.append(e);
    return n;
  }
  const etape = (...morceaux) => noeud("li", null, ...morceaux);
  const guillemets = (t) => `« ${t} »`;

  // options : { nom, test }. Appelée par app.js environ une seconde après l'affichage du calendrier.
  function proposer(options) {
    const o = options || {};
    if (!estMobile || estRaccourci() || o.test) return;
    const m = lire();
    if (m.fini || m.vues >= 2) return;
    if (document.querySelector(".voile")) return; // une case ou une surprise est déjà ouverte
    m.vues += 1;
    ecrire(m);

    const nom = o.nom || document.title || "Le calendrier";
    const voile = noeud("div", "voile raccourci");
    voile.setAttribute("role", "dialog");
    voile.setAttribute("aria-modal", "true");
    voile.setAttribute("aria-label", "Ajouter à l’écran d’accueil");
    const titre = noeud("h2", null, `Garde ${guillemets(nom)} sous la main`);
    const phrase = noeud("p", "consigne", "Ajoute-le à ton écran d’accueil : une icône rien qu’à toi, et chaque matin ta case du jour en un geste.");
    const etapes = estIOS
      ? noeud("ol", "etapes-raccourci",
        etape("Touche ", iconePartager(), " ", noeud("strong", null, guillemets("Partager")), ", en bas de Safari (ou en haut à droite)."),
        etape("Fais défiler et choisis ", iconePlus(), " ", noeud("strong", null, guillemets("Sur l’écran d’accueil")), "."),
        etape("Touche ", noeud("strong", null, guillemets("Ajouter")), ". ", nom, " s’ouvrira comme une vraie appli, en plein écran."))
      : noeud("ol", "etapes-raccourci",
        etape("Touche le menu ", noeud("strong", "menu-trois-points", "⋮"), " en haut à droite de Chrome."),
        etape("Choisis ", noeud("strong", null, guillemets("Ajouter à l’écran d’accueil")), " (ou ", noeud("strong", null, guillemets("Installer l’application")), ")."),
        etape("Confirme. ", nom, " s’ouvrira comme une vraie appli."));
    const plusTard = noeud("button", "btn secondaire", "Plus tard");
    plusTard.type = "button";
    const fait = noeud("button", "btn", "C’est fait");
    fait.type = "button";
    const fenetre = noeud("div", "fenetre fenetre-raccourci", titre, phrase, etapes, noeud("div", "rangee boutons-raccourci", plusTard, fait));
    fenetre.tabIndex = -1;
    voile.appendChild(fenetre);

    const contenu = document.getElementById("contenu");
    let ferme = false;
    function fermer() {
      if (ferme) return;
      ferme = true;
      surInvitation = null;
      voile.classList.remove("visible");
      document.body.style.overflow = "";
      if (contenu && !document.querySelectorAll(".voile.visible").length) contenu.inert = false;
      document.removeEventListener("keydown", echap);
      setTimeout(() => voile.remove(), 350);
    }
    function echap(e) { if (e.key === "Escape") fermer(); }

    // Sur Android, si le navigateur le permet, « Installer » lance directement l'installation.
    let installer = false;
    function versInstaller() {
      if (!estAndroid || !invitationAndroid || installer) return;
      installer = true;
      fait.textContent = "Installer";
    }
    versInstaller();
    surInvitation = versInstaller;

    plusTard.addEventListener("click", fermer); // la visite suivante la reverra une dernière fois
    fait.addEventListener("click", async () => {
      if (installer && invitationAndroid) {
        const e = invitationAndroid;
        invitationAndroid = null;
        try {
          e.prompt();
          const choix = await e.userChoice;
          if (choix && choix.outcome === "accepted") terminer();
        } catch (err) {}
        fermer();
        return;
      }
      terminer();
      fermer();
    });
    voile.addEventListener("click", (e) => { if (e.target === voile) fermer(); }); // comme « Plus tard »
    document.addEventListener("keydown", echap);

    document.body.appendChild(voile);
    if (contenu) contenu.inert = true;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => voile.classList.add("visible"));
    setTimeout(() => fenetre.focus({ preventScroll: true }), 50);
  }

  majManifeste();
  window.Raccourci = { proposer, majManifeste };
})();
