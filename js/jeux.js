// Affichage des jeux de chaque case. Chaque mécanique lit son « contenu » et dessine le jeu.
// Aucun jeu ne connaît la solution : la vérification et les points sont calculés sur le serveur.
(function () {
  function el(tag, attrs, ...enfants) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const e of enfants.flat(Infinity)) if (e !== null && e !== undefined) n.append(e.nodeType ? e : document.createTextNode(e));
    return n;
  }

  function melange(liste, graine) {
    const a = liste.slice();
    let s = graine || 7;
    for (let i = a.length - 1; i > 0; i--) {
      s = (s * 9301 + 49297) % 233280;
      const j = Math.floor((s / 233280) * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function hasard(liste) {
    const a = liste.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // Petite mémoire locale (ce que la joueuse a tapé), pour ne rien perdre quand le jeu se redessine.
  const memoire = {};
  function lireLocal(cle) { try { return JSON.parse(localStorage.getItem(cle) || "null"); } catch (e) { return null; } }
  function ecrireLocal(cle, val) { try { if (val === null) localStorage.removeItem(cle); else localStorage.setItem(cle, JSON.stringify(val)); } catch (e) {} }

  function zoom(src) {
    const z = el("div", { class: "zoom", onclick: () => z.remove() }, el("img", { src, alt: "Photo agrandie" }));
    document.body.appendChild(z);
  }

  function galerie(images) {
    if (!images || !images.length) return null;
    return el("div", { class: "galerie" },
      images.map((src, i) => el("img", { src, alt: `Photo ${i + 1}`, loading: "lazy", onclick: () => zoom(src) })));
  }

  function audios(liste) {
    if (!liste || !liste.length) return null;
    return el("div", { class: "rangee", style: "flex-direction:column;align-items:stretch" },
      liste.map((src, i) => el("div", {}, el("div", { class: "consigne", text: `Son n° ${i + 1}` }), el("audio", { src, controls: true, preload: "none", style: "width:100%" }))));
  }

  function base(c) {
    return [
      c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null,
      c.texte ? el("p", { class: "texte-jeu", text: c.texte }) : null,
      galerie(c.images),
      audios(c.audios),
    ];
  }

  function aCompleter() {
    return el("p", { class: "consigne", text: "Ce jeu n’est pas encore tout à fait prêt. Patience, il arrive !" });
  }

  function message(texte, genre) {
    return el("p", { class: `message ${genre || ""}`, role: "status", text: texte || "" });
  }
  function erreurJeu(msg, r) {
    msg.className = "message erreur";
    msg.textContent = r && r.attente ? `Trop d’essais d’un coup : patiente ${r.attente} secondes.` : "Ce n’est pas ça… essaie encore !";
    window.Effets.erreur(); window.Effets.vibre([40, 40, 40]);
  }

  // Échange de deux éléments au toucher (anagramme, photos, puzzle).
  function echangeur(conteneur, elements, rendu) {
    let choisi = null;
    function dessine() {
      conteneur.replaceChildren(...elements.map((e, i) => {
        const b = rendu(e, i);
        if (choisi === i) b.classList.add("choisie");
        b.addEventListener("click", () => {
          if (choisi === null) { choisi = i; }
          else if (choisi === i) { choisi = null; }
          else { [elements[choisi], elements[i]] = [elements[i], elements[choisi]]; choisi = null; }
          dessine();
          conteneur.dispatchEvent(new CustomEvent("change-ordre"));
        });
        return b;
      }));
    }
    dessine();
    return () => elements;
  }

  // Fait défiler la fenêtre pour que le jeu soit entièrement visible quand la partie démarre.
  function voir(n) { setTimeout(() => { try { n.scrollIntoView({ block: "start", behavior: "smooth" }); } catch (e) {} }, 60); }

  function chrono(secondes) {
    const m = Math.floor(secondes / 60), s = Math.floor(secondes % 60);
    return m ? `${m} min ${String(s).padStart(2, "0")} s` : `${s} s`;
  }

  // Clavier AZERTY à l'écran (mot gelé).
  function clavier(onTouche, etats) {
    const rangs = ["AZERTYUIOP", "QSDFGHJKLM", "WXCVBN"];
    return el("div", { class: "clavier" }, rangs.map((r, i) => el("div", { class: "clavier-rang" },
      i === 2 ? el("button", { type: "button", class: "touche large", text: "Entrée", onclick: () => onTouche("ENTREE") }) : null,
      r.split("").map((l) => el("button", { type: "button", class: `touche ${etats[l] || ""}`, text: l, onclick: () => onTouche(l) })),
      i === 2 ? el("button", { type: "button", class: "touche large", "aria-label": "Effacer", text: "⌫", onclick: () => onTouche("EFFACER") }) : null)));
  }

  // Extraits musicaux : un seul lecteur audio, pour toutes les chansons.
  // Sur iPhone, un son ne démarre que s'il est lancé pendant un toucher : les adresses des extraits sont donc cherchées
  // sur iTunes dès l'affichage du jeu, et chaque chanson est lancée directement dans le toucher qui la demande
  // (« C'est parti », une réponse, « Réécouter »). Le premier lancement débloque aussi le lecteur pour la suite.
  const lecteur = new Audio();
  lecteur.preload = "auto";
  const SILENCE = "data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";
  function lire(src) {
    try {
      if (lecteur.src === src) lecteur.currentTime = 0; else lecteur.src = src;
      const p = lecteur.play();
      return p && p.then ? p : Promise.resolve();
    } catch (e) { return Promise.reject(e); }
  }
  function debloquerSon() {
    // iPhone (iOS 17 et plus) : la musique passe même si le téléphone est en mode silencieux.
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}
    lire(SILENCE).catch(() => {});
    window.Effets.contexte();
  }
  // Ligne d'état sous la question : où en est la chanson (pour comprendre ce qui bloque sur un téléphone).
  let statutCourant = null;
  const EN_LECTURE = "♪ En lecture… Rien entendu ? Monte le volume et enlève le mode silencieux.";
  const etatSon = (texte) => { if (statutCourant) statutCourant.textContent = texte; };
  // Branche la ligne d'état d'une question sur une chanson déjà lancée.
  function brancherStatut(statut) { statutCourant = statut; etatSon(!lecteur.paused && !lecteur.src.startsWith("data:") ? EN_LECTURE : "♪ Recherche de la chanson…"); }
  lecteur.addEventListener("playing", () => { if (!lecteur.src.startsWith("data:")) etatSon(EN_LECTURE); });
  lecteur.addEventListener("waiting", () => etatSon("♪ Chargement de la chanson…"));

  // Recherche d'un extrait de 30 secondes : iTunes d'abord, Deezer si iTunes ne répond pas.
  function jsonp(adresse, delai) {
    return new Promise((ok, ko) => {
      const nom = `cal_son_${Math.random().toString(36).slice(2)}`;
      const s = document.createElement("script");
      const fin = () => { delete window[nom]; s.remove(); };
      const minuteur = setTimeout(() => { fin(); ko(new Error("délai")); }, delai);
      window[nom] = (r) => { clearTimeout(minuteur); fin(); ok(r); };
      s.src = adresse + nom;
      s.onerror = () => { clearTimeout(minuteur); fin(); ko(new Error("réseau")); };
      document.head.appendChild(s);
    });
  }
  const norme = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  function meilleurResultat(res, artiste, titre, url) {
    return (res.find((t) => url(t) && norme(artiste(t)).includes(norme(artiste.x)) && norme(titre(t)).includes(norme(titre.x).slice(0, 8)))
      || res.find((t) => url(t) && norme(artiste(t)).includes(norme(artiste.x))) || res.find((t) => url(t)));
  }
  function chercheItunes(x) {
    const terme = encodeURIComponent(`${x.artiste} ${x.titre}`);
    return jsonp(`https://itunes.apple.com/search?term=${terme}&media=music&entity=song&limit=10&country=FR&callback=`, 6000).then((r) => {
      const a = Object.assign((t) => t.artistName, { x: x.artiste }), t = Object.assign((u) => u.trackName, { x: x.titre });
      const bon = meilleurResultat((r && r.results) || [], a, t, (u) => u.previewUrl);
      if (!bon) throw new Error("introuvable"); return bon.previewUrl;
    });
  }
  function chercheDeezer(x) {
    const terme = encodeURIComponent(`${x.artiste} ${x.titre}`);
    return jsonp(`https://api.deezer.com/search?q=${terme}&limit=10&output=jsonp&callback=`, 6000).then((r) => {
      const a = Object.assign((t) => t.artist && t.artist.name, { x: x.artiste }), t = Object.assign((u) => u.title, { x: x.titre });
      const bon = meilleurResultat((r && r.data) || [], a, t, (u) => u.preview);
      if (!bon) throw new Error("introuvable"); return bon.preview;
    });
  }
  const cacheExtraits = {}, adressesExtraits = {};
  let deezerDabord = false; // devient vrai si les extraits iTunes ne se lisent pas sur ce téléphone
  const cleExtrait = (x) => `${x.artiste}|${x.titre}`;
  function chercheExtrait(x, deezerSeulement) {
    const cle = cleExtrait(x) + (deezerSeulement || deezerDabord ? "|deezer" : "");
    if (x.url && !deezerSeulement && !deezerDabord) return Promise.resolve(x.url);
    if (cacheExtraits[cle]) return cacheExtraits[cle];
    const promesse = (deezerSeulement || deezerDabord ? chercheDeezer(x) : chercheItunes(x).catch(() => chercheDeezer(x)))
      .then((url) => { adressesExtraits[cle] = url; return url; });
    cacheExtraits[cle] = promesse;
    promesse.catch(() => { delete cacheExtraits[cle]; });
    return promesse;
  }
  // statut : la ligne d'état de la question (facultative).
  function extrait(x, statut) {
    let arrete = false, secours = false;
    if (statut) statutCourant = statut;
    const echec = (texte) => { if (!arrete) { etatSon(texte); window.Effets.toast(texte); } };
    const lancer = (url) => lire(url).catch((e) => {
      if (arrete || (e && e.name === "AbortError")) return;
      if (e && e.name === "NotAllowedError") { echec("Touche « Réécouter » pour lancer la musique."); return; }
      // L'extrait ne se lit pas (adresse bloquée sur ce téléphone…) : on essaie celui de Deezer.
      if (!secours) {
        secours = true; deezerDabord = true; etatSon("♪ Recherche d'une autre version…");
        chercheExtrait(x, true).then((u) => { if (!arrete) lancer(u); }).catch(() => echec("Cette chanson ne se lit pas sur ce téléphone."));
      } else echec("Cette chanson ne se lit pas sur ce téléphone.");
    });
    const connue = (deezerDabord ? null : x.url) || adressesExtraits[cleExtrait(x) + (deezerDabord ? "|deezer" : "")];
    etatSon("♪ Recherche de la chanson…");
    if (connue) lancer(connue); // tout de suite, pendant le toucher : indispensable sur iPhone
    else chercheExtrait(x).then((url) => { if (!arrete) lancer(url); })
      .catch(() => echec("La musique ne se charge pas. Vérifie ta connexion, puis touche « Réécouter »."));
    return { duree: 30, arreter: () => { arrete = true; try { lecteur.pause(); } catch (e) {} } };
  }

  // Coffre à code couleur : une lettre par couleur.
  const NOMS_COULEURS = { R: "rouge", V: "vert", B: "bleu", J: "jaune", O: "orange", P: "violet", W: "blanc", M: "marron" };
  const EMOJI_COULEURS = { R: "🔴", V: "🟢", B: "🔵", J: "🟡", O: "🟠", P: "🟣", W: "⚪", M: "🟤" };
  const code = (texte) => String(texte || "").split("").map((l) => EMOJI_COULEURS[l] || l).join(" ");

  // Image du taquin quand l'organisatrice n'a pas mis de photo : une nuit de Noël.
  const IMAGE_TAQUIN = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
<defs><linearGradient id="ciel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1d4a"/><stop offset="1" stop-color="#4161b5"/></linearGradient>
<radialGradient id="lune" cx="0.4" cy="0.4" r="0.7"><stop offset="0" stop-color="#fff8d8"/><stop offset="1" stop-color="#f0d27a"/></radialGradient></defs>
<rect width="400" height="400" fill="url(#ciel)"/>
<circle cx="330" cy="70" r="40" fill="url(#lune)"/><circle cx="348" cy="58" r="34" fill="#13265a"/>
<g fill="#fff8d8"><circle cx="40" cy="40" r="3"/><circle cx="95" cy="85" r="2"/><circle cx="150" cy="30" r="2.5"/><circle cx="260" cy="40" r="2"/><circle cx="285" cy="130" r="3"/><circle cx="60" cy="140" r="2.5"/><circle cx="370" cy="170" r="2"/><circle cx="25" cy="210" r="2"/><circle cx="120" cy="190" r="2"/></g>
<path d="M0 290 Q90 262 200 285 T400 280 V400 H0Z" fill="#eaf1ff"/>
<path d="M0 330 Q120 310 230 335 T400 325 V400 H0Z" fill="#cfdcf7"/>
<rect x="186" y="318" width="28" height="34" fill="#7a4a24"/>
<polygon points="200,78 150,160 172,160 128,232 160,232 108,322 292,322 240,232 272,232 228,160 250,160" fill="#1d7a41" stroke="#0f5a2d" stroke-width="3"/>
<polygon points="200,46 208,68 232,68 213,82 220,105 200,91 180,105 187,82 168,68 192,68" fill="#ffd34d" stroke="#e0a800" stroke-width="2"/>
<path d="M160 168 Q200 190 240 168 M140 244 Q200 270 262 244" stroke="#f3e3a1" stroke-width="5" fill="none"/>
<g><circle cx="182" cy="140" r="8" fill="#e23b3b"/><circle cx="222" cy="190" r="9" fill="#3b7be2"/><circle cx="168" cy="210" r="8" fill="#f2c230"/><circle cx="240" cy="280" r="10" fill="#e23b3b"/><circle cx="150" cy="292" r="9" fill="#b04fd8"/><circle cx="205" cy="250" r="8" fill="#f28c30"/><circle cx="262" cy="214" r="7" fill="#f2c230"/></g>
<g><circle cx="62" cy="318" r="36" fill="#fff"/><circle cx="62" cy="262" r="25" fill="#fff"/><rect x="44" y="222" width="36" height="20" fill="#222"/><rect x="36" y="238" width="52" height="6" fill="#222"/><circle cx="54" cy="258" r="3" fill="#222"/><circle cx="70" cy="258" r="3" fill="#222"/><polygon points="62,265 86,270 62,272" fill="#f28c30"/><path d="M40 284 Q62 296 84 284" stroke="#e23b3b" stroke-width="8" fill="none"/><circle cx="62" cy="310" r="4" fill="#222"/><circle cx="62" cy="330" r="4" fill="#222"/></g>
<g><rect x="296" y="300" width="46" height="40" rx="3" fill="#e23b3b"/><rect x="315" y="300" width="8" height="40" fill="#ffd34d"/><rect x="296" y="315" width="46" height="8" fill="#ffd34d"/>
<rect x="346" y="318" width="38" height="30" rx="3" fill="#3b7be2"/><rect x="361" y="318" width="7" height="30" fill="#fff"/><rect x="346" y="329" width="38" height="7" fill="#fff"/></g>
<text x="200" y="385" text-anchor="middle" font-family="Georgia, serif" font-size="34" font-weight="bold" fill="#b3202a">JOYEUX NOËL</text>
</svg>`);

  const jeux = {
    texte: (c) => base(c),
    defi: (c) => {
      if (!c.tirage || !(c.tirage.cartes || []).length) return base(c);
      const t = c.tirage, cartes = t.cartes;
      const suite = t.ordre === "suite";
      let pioche = [], k = 0;
      const carte = el("div", { class: "carte-tiree", "aria-live": "polite" });
      const compteur = el("p", { class: "consigne centre-texte", style: "margin:6px 0 0" });
      const bouton = el("button", { class: "btn", type: "button", text: t.bouton || "Tirer une carte" });
      bouton.addEventListener("click", () => {
        let x;
        if (suite) { x = cartes[k % cartes.length]; k++; }
        else { if (!pioche.length) pioche = hasard(cartes); x = pioche.pop(); k++; }
        const o = typeof x === "string" ? { texte: x } : x;
        carte.replaceChildren(o.type ? el("div", { class: "etiquette", text: o.type }) : "", el("p", { class: "texte-jeu", text: o.texte }));
        carte.classList.remove("nouvelle"); void carte.offsetWidth; carte.classList.add("nouvelle");
        compteur.textContent = suite ? `${Math.min(k, cartes.length)} sur ${cartes.length}` : "";
        if (suite && k >= cartes.length) { bouton.disabled = true; bouton.textContent = t.fin || "C’était la dernière\u202f!"; }
        window.Effets.clochette(784, 0.2);
      });
      return [base(c), el("div", { class: "rangee centre", style: "margin-top:12px" }, bouton), carte, compteur];
    },

    rebus: (c) => [
      c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null,
      el("p", { class: "grand-texte", text: c.texte || "" }),
    ],

    anagramme: (c) => {
      const lettres = (c.lettres || "").split("");
      const zone = el("div", { class: "rangee centre" });
      echangeur(zone, lettres, (l) => el("button", { class: "tuile", type: "button", text: l }));
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone];
    },

    cesar: (c) => {
      const texte = (c.texte || "").toUpperCase();
      const sortie = el("p", { class: "code-texte", text: texte });
      const valeur = el("span", { text: "0" });
      const curseur = el("input", { type: "range", min: "-13", max: "13", value: "0", style: "width:100%", "aria-label": "Décalage" });
      curseur.addEventListener("input", () => {
        const d = Number(curseur.value);
        valeur.textContent = (d > 0 ? "+" : "") + d;
        sortie.textContent = texte.replace(/[A-Z]/g, (ch) => String.fromCharCode(((ch.charCodeAt(0) - 65 + d + 26) % 26) + 65));
      });
      const outil = el("details", { class: "bloc" },
        el("summary", { text: "La roue de décodage" }),
        el("p", { class: "consigne", style: "margin-top:10px" }, "Décalage : ", valeur),
        curseur);
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, sortie, outil];
    },

    // Chaque lettre remplacée par un symbole. Taper une lettre sous un symbole la recopie partout.
    cryptogramme: (c, etat, outils) => {
      const cle = `crypto-${etat.numero}`;
      const table = memoire[cle] || (memoire[cle] = { ...(lireLocal(cle) || {}), ...(c.donnees || {}) });
      const champs = [];
      const PONCTUATION = /^[’',.;:!?…-]$/;
      const mots = (c.mots || []).map((mot) => el("div", { class: "crypto-mot" }, mot.map((sym) => {
        if (PONCTUATION.test(sym)) return el("div", { class: "crypto-case ponctuation" }, el("span", { class: "sym", text: " " }), el("span", { class: "ponct", text: sym }));
        const fixe = c.donnees && c.donnees[sym];
        const inp = el("input", { maxlength: "1", autocapitalize: "characters", autocomplete: "off", value: table[sym] || "", readonly: fixe ? true : null, class: fixe ? "fixe" : null, "aria-label": `Lettre pour le symbole ${sym}` });
        inp.dataset.sym = sym;
        champs.push(inp);
        inp.addEventListener("focus", () => champs.forEach((x) => x.parentNode.classList.toggle("meme", x.dataset.sym === sym)));
        inp.addEventListener("input", () => {
          const l = inp.value.toUpperCase().replace(/[^A-Z]/g, "").slice(-1);
          table[sym] = l;
          ecrireLocal(cle, table);
          champs.forEach((x) => { if (x.dataset.sym === sym) x.value = l; });
        });
        return el("div", { class: "crypto-case" }, el("span", { class: "sym", text: sym }), inp);
      })));
      const parts = [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, el("div", { class: "crypto" }, mots)];
      if (c.verifier && !etat.resolue) {
        // Le message décodé part au serveur, lettre par lettre dans l'ordre.
        const msg = message();
        const bouton = el("button", { class: "btn plein", type: "button", text: "Vérifier mon message décodé" });
        bouton.addEventListener("click", async () => {
          const lettres = (c.mots || []).flat().filter((s) => !PONCTUATION.test(s)).map((s) => table[s] || "");
          const manque = lettres.filter((l) => !l).length;
          if (manque) { msg.className = "message erreur"; msg.textContent = `Il manque encore ${manque} lettre${manque > 1 ? "s" : ""}.`; return; }
          bouton.disabled = true;
          try { const r = await outils.repondre(lettres.join("")); if (!r.ok) erreurJeu(msg, r); }
          catch (e) { msg.className = "message erreur"; msg.textContent = e.message; }
          bouton.disabled = false;
        });
        parts.push(el("div", { style: "margin-top:14px" }, bouton), msg);
      }
      if (etat.resolue) parts.push(el("div", { class: "revelation" }, el("div", { class: "etiquette", text: "✓ Message décodé !" })));
      return parts;
    },

    morse: (c) => {
      const bouton = el("button", { class: "btn secondaire", type: "button", text: "🔊 Écouter le message" });
      bouton.addEventListener("click", () => {
        bouton.disabled = true;
        const duree = window.Effets.morse(c.code || "");
        if (!duree) window.Effets.toast("Active le son (la cloche en haut) pour écouter.");
        setTimeout(() => (bouton.disabled = false), duree * 1000 + 300);
      });
      return [
        c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null,
        c.cache ? null : el("p", { class: "morse-code", text: c.code || "" }),
        el("div", { class: "rangee centre" }, bouton),
        c.alphabet ? el("details", { class: "bloc" }, el("summary", { text: "L’alphabet morse" }), el("p", { class: "alphabet-morse", text: c.alphabet })) : null,
      ];
    },

    miroir: (c) => [
      el("p", { class: "consigne", text: c.consigne || "Ce message a traversé un miroir…" }),
      el("p", { class: "miroir", text: c.texte || "" }),
    ],

    acrostiche: (c) => {
      const defs = c.definitions || [];
      const initiales = el("p", { class: "code-texte", text: defs.map(() => "_").join(" ") });
      const lignes = defs.map((d, i) => {
        const cases = Array.from({ length: d.longueur }, (_, k) =>
          el("input", { maxlength: "1", inputmode: "text", autocapitalize: "characters", class: k === 0 ? "premiere" : null, "aria-label": `Mot ${i + 1}, lettre ${k + 1}` }));
        cases.forEach((inp, k) => {
          inp.addEventListener("input", () => {
            inp.value = inp.value.toUpperCase().slice(-1);
            if (inp.value && cases[k + 1]) cases[k + 1].focus();
            majInitiales();
          });
          inp.addEventListener("keydown", (e) => { if (e.key === "Backspace" && !inp.value && cases[k - 1]) cases[k - 1].focus(); });
        });
        return { cases, noeud: el("div", { class: "acrostiche-ligne" }, el("div", { class: "definition", text: `${i + 1}. ${d.def} (${d.longueur} lettres)` }), el("div", { class: "cases-lettres" }, cases)) };
      });
      function majInitiales() { initiales.textContent = lignes.map((l) => l.cases[0].value || "_").join(" "); }
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, lignes.map((l) => l.noeud), el("p", { class: "consigne", style: "margin-top:12px", text: "Premières lettres :" }), initiales];
    },

    logique: (c) => [
      c.texte ? el("p", { class: "texte-jeu", text: c.texte }) : null,
      el("div", { class: "panneaux", style: "margin-top:12px" },
        (c.panneaux || []).map((p) => el("div", { class: "panneau" }, el("div", { class: "nom", text: p.piece }), el("div", { class: "dit", text: `« ${p.dit} »` })))),
    ],

    photos: (c) => (c.images && c.images.length ? base(c) : [base(c), aCompleter()]),

    audio: (c) => (c.audios && c.audios.length ? base(c) : [base(c), aCompleter()]),

    photos_ordre: (c) => {
      const photos = melange(c.photos || [], 11);
      if (!photos.length) return [base({ texte: c.texte }), aCompleter()];
      const zone = el("div", { class: "galerie" });
      const mot = el("p", { class: "code-texte" });
      const lire = echangeur(zone, photos, (p, i) =>
        el("button", { class: "photo-ordre", type: "button", "aria-label": `Photo ${i + 1}` }, el("img", { src: p.img, alt: "" }), el("span", { class: "lettre", text: p.lettre || "?" })));
      const maj = () => (mot.textContent = lire().map((p) => p.lettre || "?").join(""));
      zone.addEventListener("change-ordre", maj);
      maj();
      return [c.texte ? el("p", { class: "consigne", text: c.texte }) : null, el("p", { class: "consigne", text: "Touche deux photos pour les échanger." }), zone, mot];
    },

    motsmeles: (c) => {
      const grille = c.grille || [];
      const n = grille.length ? grille[0].length : 0;
      const zone = el("div", { class: "grille-mots", style: `grid-template-columns:repeat(${n},1fr)` },
        grille.flatMap((ligne, r) => ligne.split("").map((ch, k) => {
          const b = el("button", { type: "button", text: ch, "aria-label": `Ligne ${r + 1}, colonne ${k + 1}, ${ch}` });
          b.addEventListener("click", () => b.classList.toggle("barree"));
          return b;
        })));
      const mots = el("div", { class: "liste-mots" }, (c.mots || []).map((m) => {
        const b = el("button", { type: "button", text: m });
        b.addEventListener("click", () => b.classList.toggle("trouve"));
        return b;
      }));
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone, mots,
        el("p", { class: "consigne", style: "margin-top:10px;text-align:center", text: "Touche une lettre pour la barrer, et un mot quand tu l’as trouvé." })];
    },

    puzzle: (c) => {
      if (!c.image) return [base({ texte: c.texte }), aCompleter()];
      const morceaux = melange([0, 1, 2, 3, 4, 5, 6, 7, 8], 5);
      const zone = el("div", { class: "puzzle" });
      const bravo = el("p", { class: "message succes", style: "text-align:center" });
      const lire = echangeur(zone, morceaux, (m) => {
        const x = (m % 3) * 50, y = Math.floor(m / 3) * 50;
        return el("button", { type: "button", "aria-label": "Morceau de puzzle", style: `background-image:url(${c.image});background-position:${x}% ${y}%` });
      });
      zone.addEventListener("change-ordre", () => {
        bravo.textContent = lire().every((m, i) => m === i) ? "Bravo !" : "";
      });
      return [c.texte ? el("p", { class: "consigne", text: c.texte }) : null, zone, bravo];
    },

    t9: (c) => {
      const touches = [["1", ""], ["2", "ABC"], ["3", "DEF"], ["4", "GHI"], ["5", "JKL"], ["6", "MNO"], ["7", "PQRS"], ["8", "TUV"], ["9", "WXYZ"], ["*", ""], ["0", "␣"], ["#", ""]];
      return [
        c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null,
        el("p", { class: "code-texte", text: c.code || "" }),
        el("div", { class: "clavier-t9" }, touches.map(([ch, l]) => el("div", {}, el("div", { class: "chiffre", text: ch }), el("div", { class: "lettres", text: l })))),
      ];
    },

    // Cadenas à 4 chiffres : la réponse part directement au serveur.
    cadenas: (c, etat, outils) => {
      const chiffres = [0, 0, 0, 0];
      const vues = chiffres.map(() => el("div", { class: "chiffre", text: "0" }));
      const roues = chiffres.map((_, i) => el("div", { class: "roue" },
        el("button", { type: "button", "aria-label": `Chiffre ${i + 1} plus`, text: "▲", onclick: () => { chiffres[i] = (chiffres[i] + 1) % 10; vues[i].textContent = chiffres[i]; } }),
        vues[i],
        el("button", { type: "button", "aria-label": `Chiffre ${i + 1} moins`, text: "▼", onclick: () => { chiffres[i] = (chiffres[i] + 9) % 10; vues[i].textContent = chiffres[i]; } })));
      const msg = message();
      const bouton = el("button", { class: "btn plein", type: "button", text: "Essayer ce code" });
      bouton.addEventListener("click", async () => {
        bouton.disabled = true;
        try {
          const r = await outils.repondre(chiffres.join(""));
          if (!r.ok) erreurJeu(msg, r);
        } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; }
        bouton.disabled = false;
      });
      if (etat.resolue) return [base(c), el("div", { class: "revelation" }, el("div", { class: "etiquette", text: "🔓 Ouvert !" }))];
      return [base(c), el("div", { class: "cadenas-roues" }, roues), bouton, msg];
    },

    // ------------------------------------------------------------ nouveaux jeux

    // Le mot gelé : chaque essai part au serveur, qui colore les lettres.
    mot: (c, etat, outils) => {
      const n = c.longueur || 5, max = c.essais_max || 6;
      const essais = etat.essais || [];
      const fini = etat.resolue;
      let saisie = "";
      const etats = {};
      for (const e of essais) e.essai.split("").forEach((l, k) => {
        const val = ["absente", "ailleurs", "bonne"][e.retour[k]];
        const rang = { absente: 0, ailleurs: 1, bonne: 2 };
        if (!etats[l] || rang[val] > rang[etats[l]]) etats[l] = val;
      });
      const grille = el("div", { class: `mot-grille${n > 8 ? " long" : ""}`, style: `--n:${n}` });
      const msg = message();
      let occupe = false;
      function dessine() {
        const lignes = [];
        for (let i = 0; i < max; i++) {
          const e = essais[i];
          const cases = [];
          for (let k = 0; k < n; k++) {
            let ch = "", cls = "mot-case";
            if (e) { ch = e.essai[k]; cls += " " + ["absente", "ailleurs", "bonne"][e.retour[k]]; }
            else if (i === essais.length && !fini) { ch = saisie[k] || ""; if (ch) cls += " tapee"; }
            cases.push(el("div", { class: cls, text: ch }));
          }
          lignes.push(el("div", { class: "mot-ligne", "aria-label": e ? `Essai ${i + 1} : ${e.essai}` : null }, cases));
        }
        grille.replaceChildren(...lignes);
      }
      async function touche(t) {
        if (fini || occupe) return;
        if (t === "EFFACER") saisie = saisie.slice(0, -1);
        else if (t === "ENTREE") {
          if (saisie.length < n) { msg.className = "message erreur"; msg.textContent = `Il faut ${n} lettres.`; return; }
          occupe = true;
          try { await outils.essai(saisie); } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; occupe = false; }
          return;
        } else if (saisie.length < n) saisie += t;
        msg.textContent = "";
        dessine();
      }
      dessine();
      if (!fini) {
        const physique = (e) => {
          if (!document.body.contains(grille)) { document.removeEventListener("keydown", physique); return; }
          if (e.target && e.target.tagName === "INPUT") return;
          if (e.metaKey || e.ctrlKey || e.altKey) return;
          if (e.key === "Enter") { e.preventDefault(); touche("ENTREE"); }
          else if (e.key === "Backspace") { e.preventDefault(); touche("EFFACER"); }
          else if (/^[a-zA-Z]$/.test(e.key)) { e.preventDefault(); touche(e.key.toUpperCase()); }
        };
        document.addEventListener("keydown", physique);
      }
      const reste = max - essais.length;
      return [
        c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null,
        c.definition ? el("p", { class: "definition-mot" }, "Définition : ", el("strong", { text: c.definition })) : null,
        el("p", { class: "legende-mot" }, el("span", { class: "pastille bonne" }), " bien placée ", el("span", { class: "pastille ailleurs" }), " ailleurs ", el("span", { class: "pastille absente" }), " absente"),
        grille,
        fini ? null : el("p", { class: "consigne centre-texte", text: `${reste} essai${reste > 1 ? "s" : ""} restant${reste > 1 ? "s" : ""}` }),
        msg,
        fini ? null : clavier(touche, etats),
      ];
    },

    // Memory : le temps de la partie est envoyé au serveur, qui calcule les points.
    memory: (c, etat, outils) => {
      const zone = el("div");
      const restant = etat.tentatives_max - etat.tentatives;
      function accueil() {
        const parts = [];
        if (etat.meilleur !== null && etat.meilleur !== undefined) parts.push(el("p", { class: "consigne centre-texte", text: `Ton meilleur temps : ${chrono(Number(etat.meilleur))}` }));
        if (restant > 0) parts.push(el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: etat.tentatives ? `Rejouer (${restant} tentative${restant > 1 ? "s" : ""})` : "Commencer", onclick: partie })));
        zone.replaceChildren(...parts);
      }
      function partie() {
        const photos = (c.images || []).slice(0, c.max_photos || 10);
        const avecPhotos = photos.length >= 4;
        const paires = avecPhotos ? photos : (c.cartes || []);
        const jeu = hasard([...paires.keys(), ...paires.keys()]);
        const cols = avecPhotos ? 4 : (c.colonnes || 4);
        const affichage = el("p", { class: "chrono", text: "0 s" });
        let debut = null, minuteur = null, premiere = null, bloque = false, trouvees = 0;
        const grille = el("div", { class: "memory", style: `grid-template-columns:repeat(${cols},1fr)` });
        const cartes = jeu.map((k, i) => {
          const face = avecPhotos ? el("span", { class: "face photo" }, el("img", { src: paires[k], alt: "" })) : el("span", { class: "face", text: paires[k] });
          const b = el("button", { type: "button", class: `carte-memory${avecPhotos ? " carte-photo" : ""}`, "aria-label": `Carte ${i + 1}` }, el("span", { class: "dos", text: "❄" }), face);
          b.dataset.k = k;
          b.addEventListener("click", () => {
            if (bloque || b.classList.contains("retournee")) return;
            if (!debut) { debut = performance.now(); minuteur = setInterval(() => (affichage.textContent = chrono((performance.now() - debut) / 1000)), 250); }
            b.classList.add("retournee");
            if (!premiere) { premiere = b; return; }
            if (premiere.dataset.k === b.dataset.k) {
              premiere.classList.add("trouvee"); b.classList.add("trouvee"); premiere = null; trouvees++;
              window.Effets.vibre(15);
              if (trouvees === paires.length) {
                clearInterval(minuteur);
                const secondes = Math.round((performance.now() - debut) / 100) / 10;
                affichage.textContent = `Terminé en ${chrono(secondes)} !`;
                outils.score({ valeur: secondes }).catch((e) => window.Effets.toast(e.message));
              }
            } else {
              bloque = true;
              const autre = premiere; premiere = null;
              setTimeout(() => { autre.classList.remove("retournee"); b.classList.remove("retournee"); bloque = false; }, 750);
            }
          });
          return b;
        });
        grille.append(...cartes);
        zone.replaceChildren(affichage, grille);
      }
      accueil();
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone];
    },

    // Quiz chronométré : les réponses sont corrigées par le serveur à la fin.
    quiz_chrono: (c, etat, outils) => {
      const questions = c.questions || [];
      const duree = c.duree || 15;
      const zone = el("div");
      // « version » dans le contenu : la changer remet à zéro une partie commencée sur le téléphone (pas encore envoyée).
      const cle = `quiz-${etat.apercu ? "apercu-" : ""}${window.CalAPI.slugDepuisUrl()}-${etat.numero}-${etat.niveau}${c.version ? `-v${c.version}` : ""}`;

      if (etat.resolue) {
        const corr = etat.essais || [];
        const bons = corr.filter((x) => x.ok).length;
        ecrireLocal(cle, null);
        return [el("p", { class: "consigne centre-texte", text: `${bons} bonne${bons > 1 ? "s" : ""} réponse${bons > 1 ? "s" : ""} sur ${questions.length}` }),
          el("div", { class: "correction" }, questions.map((q, i) => el("div", { class: `ligne-correction ${corr[i] && corr[i].ok ? "ok" : "ko"}` },
            el("span", { class: "marque", text: corr[i] && corr[i].ok ? "✓" : "✗" }),
            el("div", {}, el("div", { class: "q", text: q.q }), corr[i] && !corr[i].ok ? el("div", { class: "bonne", text: `Réponse : ${corr[i].bonne}` }) : null))))];
      }

      const partie = lireLocal(cle) || { reponses: [], temps: [] };
      // Les extraits sont cherchés dès le départ, pour que chaque chanson démarre sans attendre.
      const precharger = () => questions.forEach((x) => { if (x.extrait) chercheExtrait(x.extrait).catch(() => {}); });
      function envoyer() {
        zone.replaceChildren(el("p", { class: "chargement", text: "Correction…" }));
        outils.score({ reponses: partie.reponses, temps: partie.temps }).catch((e) => { zone.replaceChildren(message(e.message, "erreur")); });
      }
      // ecouteLancee : la chanson de cette question, déjà lancée pendant le toucher de la réponse précédente.
      function question(i, ecouteLancee) {
        if (i >= questions.length) { if (ecouteLancee) ecouteLancee.arreter(); envoyer(); return; }
        const q = questions[i];
        const t0 = performance.now();
        let fait = false;
        const barre = el("div", { class: "barre-temps" }, el("div", { class: "remplissage" }));
        const repondre = (val, toucher) => {
          if (fait) return; fait = true;
          clearInterval(tic);
          if (ecoute) ecoute.arreter();
          partie.reponses[i] = val;
          partie.temps[i] = Math.min(duree, Math.round((performance.now() - t0) / 100) / 10);
          ecrireLocal(cle, partie);
          // Après un toucher, la chanson suivante démarre tout de suite, pendant ce toucher (sinon l'iPhone peut la bloquer).
          const suivante = questions[i + 1];
          const lancee = toucher && suivante && suivante.extrait ? extrait(suivante.extrait) : null; // sa ligne d'état est branchée à l'affichage
          setTimeout(() => question(i + 1, lancee), 250);
        };
        const tic = setInterval(() => {
          const ecoule = (performance.now() - t0) / 1000;
          barre.firstChild.style.width = `${Math.max(0, 100 - (ecoule / duree) * 100)}%`;
          if (ecoule >= duree) repondre("");
        }, 100);
        let ecoute = ecouteLancee || null;
        const statut = q.extrait ? el("p", { class: "statut-son", role: "status" }) : null;
        if (ecouteLancee && statut) brancherStatut(statut);
        const rejouer = q.melodie || q.extrait ? el("button", { class: "btn secondaire", type: "button", text: "🔁 Réécouter" }) : null;
        const jouer = () => {
          if (ecoute) ecoute.arreter();
          if (q.extrait) { ecoute = extrait(q.extrait, statut); return; }
          ecoute = window.Effets.melodie(q.melodie, q.tempo);
          if (!ecoute.duree) window.Effets.toast("Le son ne marche pas sur ce téléphone.");
        };
        if (rejouer) { rejouer.addEventListener("click", jouer); if (!ecoute) jouer(); }
        let reponse;
        if (q.choix && q.choix.length) {
          reponse = el("div", { class: "quiz-choix" }, q.choix.map((ch) => el("button", { type: "button", text: ch, onclick: (e) => { e.currentTarget.classList.add("choisie"); repondre(ch, true); } })));
        } else {
          const champ = el("input", { class: "champ", autocomplete: "off", placeholder: "Ta réponse", "aria-label": "Ta réponse" });
          champ.addEventListener("keydown", (e) => { if (e.key === "Enter") repondre(champ.value, true); });
          reponse = el("div", { class: "ligne-reponse" }, champ, el("button", { class: "btn", type: "button", text: "OK", onclick: () => repondre(champ.value, true) }));
          setTimeout(() => champ.focus(), 50);
        }
        zone.replaceChildren(el("p", { class: "compteur-quiz", text: `Question ${i + 1} / ${questions.length}` }), barre,
          el("div", { class: "quiz-question" }, q.image ? el("img", { src: q.image, alt: "", class: "quiz-image" }) : null, el("div", { class: "q", text: q.q }), rejouer ? el("div", { class: "rangee centre", style: "margin:10px 0" }, rejouer) : null, statut, reponse));
      }
      precharger(); // adresses des extraits cherchées pendant la lecture de la consigne
      if (partie.reponses.length) {
        // Partie commencée puis fermée : on reprend là où elle s'est arrêtée (la question en cours est perdue).
        const suivante = partie.reponses.length;
        zone.replaceChildren(el("p", { class: "consigne centre-texte", text: `Tu avais commencé : on reprend à la question ${Math.min(suivante + 1, questions.length)}.` }),
          el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: "Continuer", onclick: () => { debloquerSon(); precharger(); question(suivante); } })));
      } else {
        zone.replaceChildren(el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: "C’est parti !", onclick: () => {
          debloquerSon(); precharger();
          partie.reponses = []; partie.temps = []; ecrireLocal(cle, partie); question(0);
        } })));
      }
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone];
    },

    // Escape game : plusieurs cadenas à la suite, chacun avec son propre jeu.
    escape: (c, etat, outils) => {
      const etapes = c.etapes || [];
      const k = etat.resolue ? etapes.length : Math.min(etat.etape || 0, etapes.length - 1);
      const faites = etapes.slice(0, k).map((e, i) => el("div", { class: "etape-faite" },
        el("div", { class: "titre-etape", text: `🔓 ${e.titre}` }),
        etat.messages_etapes && etat.messages_etapes[i] ? el("p", { class: "texte-jeu", text: etat.messages_etapes[i] }) : null,
        // Photo souvenir de l'étape (contenu.images, dans l'ordre des étapes), dévoilée une fois l'étape réussie.
        c.images && c.images[i] ? el("img", { src: c.images[i], alt: "", class: "photo-etape", onclick: () => zoom(c.images[i]) }) : null));
      const courante = !etat.resolue && etapes[k]
        ? el("div", { class: "etape-courante" }, el("div", { class: "titre-etape", text: `🔒 ${etapes[k].titre}` }),
          [(jeux[etapes[k].mecanique] || jeux.texte)(etapes[k].contenu || {}, { ...etat, resolue: false }, outils)].flat(3).filter(Boolean))
        : null;
      return [c.intro ? el("p", { class: "texte-jeu", text: c.intro }) : null, faites, courante,
        etat.resolue ? el("div", { class: "revelation" }, el("div", { class: "etiquette", text: c.fin_titre || "🚪 La porte s’ouvre !" }), el("p", { class: "texte-jeu", text: c.fin_texte || "Le Père Noël peut rentrer à l’atelier. Merci !" })) : null];
    },

    // Une liste d'éléments (rébus, devinettes, films…) : chaque réponse est vérifiée à part.
    liste: (c, etat, outils) => {
      const elements = c.elements || [];
      const ok = etat.items_ok || [];
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null,
        el("div", { class: "liste-jeu" }, elements.map((e, i) => {
          const cle = `liste-${etat.numero}-${i}`;
          const trouve = ok.includes(i);
          const tete = el("div", { class: "element-tete" },
            el("span", { class: "numero-element", text: `${i + 1}` }),
            e.grand ? el("span", { class: "grand-element", text: e.grand }) : null,
            e.texte ? el("span", { class: "texte-element", text: e.texte }) : null,
            e.rebus ? el("span", { class: "rebus-illustre" }, e.rebus.map((m, j) => [
              j ? el("span", { class: "plus", text: "+" }) : null,
              m.img ? el("img", { src: m.img, alt: "", class: "rebus-img" }) : el("span", { class: "rebus-lettre", text: m.lettre || "" })])) : null);
          const img = e.image ? el("img", { src: e.image, alt: "", class: "image-element", onclick: () => zoom(e.image) }) : null;
          if (trouve) return el("div", { class: "element ok" }, tete, img, el("p", { class: "message succes", text: `✓ ${memoire[cle] || (etat.solution ? etat.solution[i] : "Trouvé !")}` }));
          if (etat.resolue) return el("div", { class: "element" }, tete, img, el("p", { class: "message", text: `Réponse : ${etat.solution ? etat.solution[i] : "?"}` }));
          const champ = el("input", { class: "champ", autocomplete: "off", placeholder: "Ta réponse", "aria-label": `Réponse ${i + 1}` });
          const msg = message();
          const bouton = el("button", { class: "btn", type: "button", text: "OK" });
          const envoyer = async () => {
            if (!champ.value.trim()) return;
            bouton.disabled = true;
            try {
              memoire[cle] = champ.value.trim();
              const r = await outils.repondre(champ.value, i);
              if (!r.ok) { erreurJeu(msg, r); champ.select(); }
            } catch (err) { msg.className = "message erreur"; msg.textContent = err.message; }
            bouton.disabled = false;
          };
          bouton.addEventListener("click", envoyer);
          champ.addEventListener("keydown", (ev) => { if (ev.key === "Enter") envoyer(); });
          return el("div", { class: "element" }, tete, img, el("div", { class: "ligne-reponse" }, champ, bouton), msg);
        }))];
    },
    // ------------------------------------------------------------ jeux 8 à 14

    // Enquête : des indices à barrer et des grilles à cocher (✗ puis ✓). La réponse s'écrit en bas.
    grille_logique: (c, etat) => {
      const personnes = c.personnes || [];
      const attributs = c.attributs || [];
      const cle = `logique-${etat.apercu ? "apercu-" : ""}${window.CalAPI.slugDepuisUrl()}-${etat.numero}-${etat.niveau}`;
      const zone = el("div");
      const symbole = (v) => (v === 1 ? "✗" : v === 2 ? "✓" : "");
      function dessine() {
        const marques = lireLocal(cle) || { cases: {}, barres: [] };
        const sauver = () => ecrireLocal(cle, marques);
        const indices = el("ol", { class: "indices-enquete" }, (c.enquete || []).map((t, i) => {
          const li = el("li", { class: marques.barres.includes(i) ? "barre" : null, text: t });
          li.addEventListener("click", () => {
            const k = marques.barres.indexOf(i);
            if (k >= 0) marques.barres.splice(k, 1); else marques.barres.push(i);
            li.classList.toggle("barre");
            sauver();
          });
          return li;
        }));
        const grilles = attributs.map((a, ia) => {
          const boutons = {};
          const poser = (k, v) => { marques.cases[k] = v; boutons[k].className = `marque m${v}`; boutons[k].textContent = symbole(v); };
          const table = el("table", { class: "grille-enquete" },
            el("thead", {}, el("tr", {}, el("th", {}), a.valeurs.map((v) => el("th", { scope: "col" }, el("span", { text: v }))))),
            el("tbody", {}, personnes.map((p, ip) => el("tr", {}, el("th", { scope: "row", text: p }), a.valeurs.map((v, iv) => {
              const k = `${ia}-${ip}-${iv}`;
              const b = el("button", { type: "button", class: `marque m${marques.cases[k] || 0}`, "aria-label": `${p} et ${v}`, text: symbole(marques.cases[k]) });
              boutons[k] = b;
              b.addEventListener("click", () => {
                const nv = ((marques.cases[k] || 0) + 1) % 3;
                poser(k, nv);
                if (nv === 2) {
                  // Un ✓ exclut le reste de sa ligne et de sa colonne.
                  personnes.forEach((_, jp) => { const k2 = `${ia}-${jp}-${iv}`; if (jp !== ip && !marques.cases[k2]) poser(k2, 1); });
                  a.valeurs.forEach((_, jv) => { const k2 = `${ia}-${ip}-${jv}`; if (jv !== iv && !marques.cases[k2]) poser(k2, 1); });
                }
                sauver();
              });
              return el("td", {}, b);
            })))));
          return el("div", { class: "bloc-enquete" }, el("p", { class: "etiquette-bloc", text: a.nom }), el("div", { class: "defile" }, table));
        });
        const effacer = el("button", { class: "btn secondaire", type: "button", text: "Effacer mes croix", onclick: () => {
          if (!confirm("Effacer toutes tes croix et tes indices barrés ?")) return;
          ecrireLocal(cle, null); dessine();
        } });
        zone.replaceChildren(
          el("p", { class: "etiquette-bloc", style: "margin-top:14px", text: "Les indices" }), indices,
          el("p", { class: "consigne", style: "margin-top:14px", text: "Touche une case une fois pour ✗ (impossible), deux fois pour ✓ (c’est ça), trois fois pour l’effacer. Touche un indice pour le barrer." }),
          ...grilles, el("div", { class: "rangee centre", style: "margin-top:10px" }, effacer));
      }
      dessine();
      return [c.texte ? el("p", { class: "texte-jeu", text: c.texte }) : null, zone,
        c.question ? el("p", { class: "grand-texte", style: "font-size:1.3rem;margin-top:14px", text: c.question }) : null];
    },

    // Simon : répète la suite des clochettes, qui s'allonge d'une note à chaque tour.
    simon: (c, etat, outils) => {
      const n = c.cloches || 4;
      const unite = c.unite || "clochette";
      const freqs = n <= 4 ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
      const zone = el("div");
      const restant = etat.tentatives_max - etat.tentatives;
      function accueil() {
        const parts = [];
        if (etat.meilleur !== null && etat.meilleur !== undefined) parts.push(el("p", { class: "consigne centre-texte", text: `Ton record : ${Number(etat.meilleur)} ${unite}${Number(etat.meilleur) > 1 ? "s" : ""} retenu${c.unite_masculin ? "" : "e"}${Number(etat.meilleur) > 1 ? "s" : ""}` }));
        if (restant > 0) parts.push(el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: etat.tentatives ? `Rejouer (${restant} tentative${restant > 1 ? "s" : ""})` : "Commencer", onclick: partie })));
        zone.replaceChildren(...parts);
      }
      function partie() {
        const suite = [];
        let pos = 0, ecoute = false;
        const info = el("p", { class: "chrono", text: "Écoute bien…" });
        const cloches = Array.from({ length: n }, (_, i) => el("button", { type: "button", class: `cloche-simon k${i}`, "aria-label": `${unite} ${i + 1}`, text: (c.symboles || [])[i] || "🔔" }));
        const allume = (i, ms) => {
          cloches[i].classList.add("allumee");
          window.Effets.clochette(freqs[i], ms / 1000 + 0.25);
          setTimeout(() => cloches[i].classList.remove("allumee"), ms);
        };
        const vitesse = () => Math.max(280, (c.vitesse || 600) - suite.length * 20);
        function tour() {
          suite.push(Math.floor(Math.random() * n));
          pos = 0; ecoute = false;
          info.textContent = `Écoute… ${suite.length} ${unite}${suite.length > 1 ? "s" : ""}`;
          const ms = vitesse();
          suite.forEach((k, j) => setTimeout(() => allume(k, ms * 0.7), 700 + j * ms));
          setTimeout(() => { ecoute = true; info.textContent = "À toi !"; }, 700 + suite.length * ms);
        }
        function fin() {
          ecoute = false;
          const score = suite.length - 1;
          window.Effets.erreur(); window.Effets.vibre([60, 40, 60]);
          info.textContent = `Raté ! Tu as retenu ${score} ${unite}${score > 1 ? "s" : ""}.`;
          setTimeout(() => outils.score({ valeur: score }).catch((e) => window.Effets.toast(e.message)), 1400);
        }
        cloches.forEach((b, i) => b.addEventListener("click", () => {
          if (!ecoute) return;
          allume(i, 230);
          if (i !== suite[pos]) { fin(); return; }
          pos++;
          if (pos === suite.length) { ecoute = false; window.Effets.vibre(15); info.textContent = "Bravo ! Une de plus…"; setTimeout(tour, 900); }
        }));
        zone.replaceChildren(info, el("div", { class: `simon simon-${n}` }, cloches));
        tour();
      }
      accueil();
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone];
    },

    // Sudoku : la grille complète part au serveur, qui la compare à la solution.
    sudoku: (c, etat, outils) => {
      const n = c.taille || 9;
      const [br, bc] = c.blocs || [3, 3];
      const depart = (c.grille || "").split("");
      const cle = `sudoku-${etat.apercu ? "apercu-" : ""}${window.CalAPI.slugDepuisUrl()}-${etat.numero}-${etat.niveau}`;
      const lu = lireLocal(cle);
      const saisie = depart.map((x, i) => (x !== "." ? x : (lu && lu[i]) || ""));
      let choisie = null;
      const cases = depart.map((x, i) => {
        const r = Math.floor(i / n), k = i % n;
        const cls = ["sudoku-case", x !== "." ? "donnee" : "", (k + 1) % bc === 0 && k < n - 1 ? "bord-d" : "", (r + 1) % br === 0 && r < n - 1 ? "bord-b" : ""].join(" ");
        const b = el("button", { type: "button", class: cls, "aria-label": `Ligne ${r + 1}, colonne ${k + 1}` });
        b.addEventListener("click", () => { choisie = x === "." && !etat.resolue ? i : null; maj(saisie[i]); });
        return b;
      });
      function groupes() {
        const g = [];
        for (let r = 0; r < n; r++) g.push(Array.from({ length: n }, (_, k) => r * n + k));
        for (let k = 0; k < n; k++) g.push(Array.from({ length: n }, (_, r) => r * n + k));
        for (let R = 0; R < n; R += br) for (let K = 0; K < n; K += bc) {
          const b = [];
          for (let r = R; r < R + br; r++) for (let k = K; k < K + bc; k++) b.push(r * n + k);
          g.push(b);
        }
        return g;
      }
      const GROUPES = groupes();
      function maj(surbrillance) {
        const conflits = new Set();
        for (const g of GROUPES) {
          const vus = {};
          for (const i of g) if (saisie[i]) (vus[saisie[i]] = vus[saisie[i]] || []).push(i);
          for (const v in vus) if (vus[v].length > 1) vus[v].forEach((i) => conflits.add(i));
        }
        const v = surbrillance || (choisie !== null ? saisie[choisie] : "");
        cases.forEach((b, i) => {
          b.textContent = saisie[i] || "";
          b.classList.toggle("choisie", i === choisie);
          b.classList.toggle("conflit", conflits.has(i) && depart[i] === ".");
          b.classList.toggle("meme", !!v && saisie[i] === v && i !== choisie);
        });
      }
      const grille = el("div", { class: `sudoku s${n}`, style: `grid-template-columns:repeat(${n},1fr)` }, cases);
      maj();
      const consigne = c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null;
      if (etat.resolue) return [consigne, grille, el("div", { class: "revelation" }, el("div", { class: "etiquette", text: "✓ Grille parfaite !" }))];
      const ecrire = (t) => {
        if (choisie === null) { window.Effets.toast("Touche d’abord une case vide de la grille."); return; }
        saisie[choisie] = t;
        ecrireLocal(cle, saisie);
        maj();
      };
      const pave = el("div", { class: "pave-sudoku", style: `grid-template-columns:repeat(${n <= 6 ? n + 1 : 5},1fr)` },
        Array.from({ length: n }, (_, j) => el("button", { type: "button", class: "touche", text: String(j + 1), onclick: () => ecrire(String(j + 1)) })),
        el("button", { type: "button", class: "touche", "aria-label": "Effacer la case", text: "⌫", onclick: () => ecrire("") }));
      const msg = message();
      const verifier = el("button", { class: "btn plein", type: "button", text: "Vérifier ma grille" });
      verifier.addEventListener("click", async () => {
        const vides = saisie.filter((x) => !x).length;
        if (vides) { msg.className = "message erreur"; msg.textContent = `Il reste ${vides} case${vides > 1 ? "s" : ""} vide${vides > 1 ? "s" : ""}.`; return; }
        verifier.disabled = true;
        try {
          const r = await outils.repondre(saisie.join(""));
          if (!r.ok) erreurJeu(msg, r);
        } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; }
        verifier.disabled = false;
      });
      return [consigne, grille, pave, el("p", { class: "consigne centre-texte", style: "font-size:.9rem", text: "Les chiffres en double sur une ligne, une colonne ou un bloc s’affichent en rouge." }), verifier, msg];
    },

    // Taquin : fais glisser les morceaux pour reformer l'image. Le nombre de coups compte (moins, c'est mieux).
    taquin: (c, etat, outils) => {
      const n = c.taille || 3;
      const zone = el("div");
      const restant = etat.tentatives_max - etat.tentatives;
      const source = (c.images && c.images[0]) || IMAGE_TAQUIN;
      const voisines = (i) => {
        const r = Math.floor(i / n), k = i % n, v = [];
        if (r > 0) v.push(i - n); if (r < n - 1) v.push(i + n); if (k > 0) v.push(i - 1); if (k < n - 1) v.push(i + 1);
        return v;
      };
      async function carree(src) {
        if (src.startsWith("data:image/svg")) return src;
        try {
          const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });
          const cote = Math.min(img.naturalWidth, img.naturalHeight);
          const cv = document.createElement("canvas");
          cv.width = cv.height = Math.min(cote, 900);
          cv.getContext("2d").drawImage(img, (img.naturalWidth - cote) / 2, (img.naturalHeight - cote) / 2, cote, cote, 0, 0, cv.width, cv.height);
          return cv.toDataURL("image/jpeg", 0.85);
        } catch (e) { return src; }
      }
      function accueil() {
        const parts = [el("img", { class: "taquin-modele", src: source, alt: "L’image à reconstituer" })];
        if (etat.meilleur !== null && etat.meilleur !== undefined) parts.push(el("p", { class: "consigne centre-texte", text: `Ton meilleur score : ${Number(etat.meilleur)} coups` }));
        if (restant > 0) parts.push(el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: etat.tentatives ? `Rejouer (${restant} tentative${restant > 1 ? "s" : ""})` : "Mélanger et commencer", onclick: partie })));
        zone.replaceChildren(...parts);
      }
      async function partie() {
        zone.replaceChildren(el("p", { class: "chargement", text: "Je mélange…" }));
        const img = await carree(source);
        const pos = Array.from({ length: n * n }, (_, i) => i); // pos[place] = morceau ; le dernier morceau est le trou
        let trou = n * n - 1, avant = -1;
        do {
          for (let k = 0; k < (c.melange || n * n * 8); k++) {
            const v = voisines(trou).filter((x) => x !== avant);
            const x = v[Math.floor(Math.random() * v.length)];
            [pos[trou], pos[x]] = [pos[x], pos[trou]];
            avant = trou; trou = x;
          }
        } while (pos.every((m, i) => m === i));
        let coups = 0, fini = false;
        const info = el("p", { class: "chrono", text: "0 coup" });
        const plateau = el("div", { class: "taquin", style: `--n:${n}` });
        const morceaux = {};
        for (let m = 0; m < n * n - 1; m++) {
          const x = m % n, y = Math.floor(m / n);
          const b = el("button", { type: "button", class: "morceau", "aria-label": `Morceau ${m + 1}`,
            style: `background-image:url("${img}");background-position:${(x / (n - 1)) * 100}% ${(y / (n - 1)) * 100}%` },
            c.numeros ? el("span", { class: "num", text: m + 1 }) : null);
          b.addEventListener("click", () => bouger(m));
          morceaux[m] = b;
          plateau.append(b);
        }
        function placer() {
          pos.forEach((m, i) => { if (morceaux[m]) { morceaux[m].style.left = `${((i % n) * 100) / n}%`; morceaux[m].style.top = `${(Math.floor(i / n) * 100) / n}%`; } });
        }
        function bouger(m) {
          if (fini) return;
          const i = pos.indexOf(m);
          const ri = Math.floor(i / n), ki = i % n, rt = Math.floor(trou / n), kt = trou % n;
          if (ri !== rt && ki !== kt) { window.Effets.vibre(20); return; }
          // Toute la rangée glisse vers le trou (chaque morceau déplacé compte pour un coup).
          const pas = ri === rt ? (ki > kt ? 1 : -1) : (ri > rt ? n : -n);
          while (trou !== i) { const s = trou + pas; [pos[trou], pos[s]] = [pos[s], pos[trou]]; trou = s; coups++; }
          info.textContent = `${coups} coup${coups > 1 ? "s" : ""}`;
          placer();
          if (pos.every((x, k) => x === k)) {
            fini = true;
            plateau.append(el("div", { class: "taquin-complet", style: `background-image:url("${img}")` }));
            info.textContent = `Image reformée en ${coups} coups !`;
            setTimeout(() => outils.score({ valeur: coups }).catch((e) => window.Effets.toast(e.message)), 1300);
          }
        }
        placer();
        zone.replaceChildren(info, plateau);
      }
      accueil();
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone];
    },

    // Coffre à code couleur : le serveur compte les pions bien placés et mal placés.
    mastermind: (c, etat, outils) => {
      const n = c.longueur || 4, max = c.essais_max || 10;
      const palette = (c.couleurs || "RVBJOP").split("");
      const essais = etat.essais || [];
      const fini = etat.resolue;
      const saisie = [];
      let occupe = false;
      const msg = message();
      const lignes = el("div", { class: "mm-lignes" });
      // Des bouts de photos peuvent remplacer les couleurs : c.vignettes = { R: "data:image/…" }, c.noms = { R: "Maman" }.
      const vign = c.vignettes || {}, noms = c.noms || {};
      const nom = (l) => noms[l] || NOMS_COULEURS[l] || l;
      const pion = (l, attrs) => el(attrs && attrs.onclick ? "button" : "span", { class: `mm-pion p${l}${vign[l] ? " photo" : ""}`, style: vign[l] ? `background-image:url("${vign[l]}")` : null, title: nom(l), "aria-label": nom(l), type: attrs && attrs.onclick ? "button" : null, ...(attrs || {}) });
      function dessine() {
        const rangs = essais.map((e, i) => el("div", { class: "mm-ligne" },
          el("span", { class: "mm-num", text: i + 1 }),
          el("div", { class: "mm-pions" }, e.essai.split("").map((l) => pion(l))),
          el("div", { class: "mm-retour", "aria-label": `${e.bien} bien placé${e.bien > 1 ? "s" : ""}, ${e.mal} mal placé${e.mal > 1 ? "s" : ""}` },
            Array.from({ length: e.bien }, () => el("span", { class: "mm-bien" })), Array.from({ length: e.mal }, () => el("span", { class: "mm-mal" })))));
        if (!fini) rangs.push(el("div", { class: "mm-ligne courante" },
          el("span", { class: "mm-num", text: essais.length + 1 }),
          el("div", { class: "mm-pions" }, Array.from({ length: n }, (_, k) => saisie[k]
            ? pion(saisie[k], { onclick: () => { saisie.splice(k, 1); dessine(); }, "aria-label": `Retirer ${nom(saisie[k])}` })
            : el("span", { class: "mm-pion vide" })))));
        lignes.replaceChildren(...rangs);
      }
      async function essayer() {
        if (occupe) return;
        if (saisie.length < n) { msg.className = "message erreur"; msg.textContent = c.vignettes ? `Il faut ${n} photos.` : `Il faut ${n} couleurs.`; return; }
        occupe = true;
        try { await outils.essai(saisie.join("")); } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; occupe = false; }
      }
      dessine();
      const reste = max - essais.length;
      return [
        c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null,
        el("p", { class: "legende-mot" }, el("span", { class: "leg" }, el("span", { class: "mm-bien" }), " bonne couleur bien placée"), el("span", { class: "leg" }, el("span", { class: "mm-mal" }), " bonne couleur mal placée")),
        lignes,
        fini ? null : el("p", { class: "consigne centre-texte", text: `${reste} essai${reste > 1 ? "s" : ""} restant${reste > 1 ? "s" : ""}` }),
        msg,
        fini ? null : el("div", { class: "mm-palette" }, palette.map((l) => pion(l, { onclick: () => { if (saisie.length < n) { saisie.push(l); msg.textContent = ""; dessine(); } } }))),
        fini ? null : el("div", { class: "rangee centre" },
          el("button", { class: "btn secondaire", type: "button", text: "Effacer", onclick: () => { saisie.length = 0; dessine(); } }),
          el("button", { class: "btn", type: "button", text: "Essayer ce code", onclick: essayer })),
      ];
    },

    // ------------------------------------------------------------ jeux 15 à 24

    // Mots croisés : chaque mot complété part au serveur, qui le vérifie (comme une liste).
    // Les mots trouvés restent écrits, même sur un autre téléphone (le serveur les renvoie).
    mots_croises: (c, etat, outils) => {
      const mots = c.mots || [];
      const L = c.largeur || 9, H = c.hauteur || 9;
      const cle = `croises-${etat.apercu ? "apercu-" : ""}${window.CalAPI.slugDepuisUrl()}-${etat.numero}`;
      const ok = new Set(etat.items_ok || []);
      const trouves = etat.trouves || {};
      const solution = etat.resolue && etat.solution ? etat.solution : null;
      const lettres = lireLocal(cle) || {};
      const verrou = {};
      const cellules = {};
      const casesDe = (i) => Array.from({ length: mots[i].lg }, (_, k) => `${mots[i].x + (mots[i].dir === "h" ? k : 0)},${mots[i].y + (mots[i].dir === "v" ? k : 0)}`);
      mots.forEach((m, i) => casesDe(i).forEach((id, k) => {
        (cellules[id] = cellules[id] || []).push(i);
        const mot = ok.has(i) ? trouves[i] : solution ? solution[i] : null;
        if (mot) { lettres[id] = String(mot).toUpperCase()[k]; verrou[id] = true; }
      }));
      const fini = etat.resolue;
      const premierLibre = () => { const i = mots.findIndex((m, j) => !ok.has(j)); return i < 0 ? 0 : i; };
      let sel = memoire[cle] && !ok.has(memoire[cle].mot) ? memoire[cle] : { mot: premierLibre(), pos: 0 };
      memoire[cle] = sel;
      const msg = message();
      const boutons = {};
      const grille = el("div", { class: "croises", style: `grid-template-columns:repeat(${L},1fr)` });
      for (let y = 0; y < H; y++) for (let x = 0; x < L; x++) {
        const id = `${x},${y}`;
        if (!cellules[id]) { grille.append(el("span", { class: "cc vide" })); continue; }
        const num = mots.find((m) => m.x === x && m.y === y);
        const b = el("button", { type: "button", class: "cc", "aria-label": `Ligne ${y + 1}, colonne ${x + 1}` },
          num ? el("span", { class: "num", text: num.n }) : null, el("span", { class: "l" }));
        b.addEventListener("click", () => choisirCase(id));
        boutons[id] = b;
        grille.append(b);
      }
      const definition = el("p", { class: "definition-croises" });
      const lignesDef = mots.map((m, i) => {
        const b = el("button", { type: "button", class: "def-croises" }, el("strong", { text: `${m.n}. ` }), m.def, el("span", { class: "lg", text: ` (${m.lg})` }));
        b.addEventListener("click", () => { if (!fini) { sel = memoire[cle] = { mot: i, pos: premiereVide(i) }; maj(); } });
        return b;
      });
      const listeDefs = el("div", { class: "defs-croises" },
        ["h", "v"].map((d) => el("div", {}, el("p", { class: "etiquette-defs", text: d === "h" ? "Horizontalement" : "Verticalement" }),
          mots.map((m, i) => (m.dir === d ? lignesDef[i] : null)))));

      function premiereVide(i) {
        const ids = casesDe(i);
        const k = ids.findIndex((id) => !lettres[id] && !verrou[id]);
        return k < 0 ? 0 : k;
      }
      function choisirCase(id) {
        if (fini) return;
        const ici = cellules[id];
        const actuels = casesDe(sel.mot);
        if (ici.includes(sel.mot)) {
          const k = actuels.indexOf(id);
          const autre = ici.find((i) => i !== sel.mot && !ok.has(i));
          if (k === sel.pos && autre !== undefined) sel = { mot: autre, pos: casesDe(autre).indexOf(id) };
          else sel = { mot: sel.mot, pos: k };
        } else {
          const i = ici.find((j) => !ok.has(j));
          const mot = i === undefined ? ici[0] : i;
          sel = { mot, pos: casesDe(mot).indexOf(id) };
        }
        memoire[cle] = sel;
        maj();
      }
      function maj(erreur) {
        const actuels = casesDe(sel.mot);
        for (const [id, b] of Object.entries(boutons)) {
          b.lastChild.textContent = lettres[id] || "";
          b.classList.toggle("ok", !!verrou[id]);
          b.classList.toggle("mot", !fini && actuels.includes(id));
          b.classList.toggle("courante", !fini && actuels[sel.pos] === id);
          b.classList.toggle("faux", !!erreur && actuels.includes(id) && !verrou[id]);
        }
        lignesDef.forEach((b, i) => { b.classList.toggle("trouve", ok.has(i)); b.classList.toggle("choisie", !fini && i === sel.mot); });
        const m = mots[sel.mot];
        definition.replaceChildren(el("strong", { text: `${m.n} ${m.dir === "h" ? "horizontal" : "vertical"} (${m.lg} lettres) : ` }), m.def);
      }
      async function verifier() {
        if (ok.has(sel.mot)) return;
        const ids = casesDe(sel.mot);
        const mot = ids.map((id) => lettres[id] || "").join("");
        if (mot.length < ids.length) { msg.className = "message erreur"; msg.textContent = "Complète le mot avant de le vérifier."; return; }
        try {
          const r = await outils.repondre(mot, sel.mot);
          if (!r.ok) { erreurJeu(msg, r); maj(true); setTimeout(() => maj(), 900); }
        } catch (e) { msg.className = "message erreur"; msg.textContent = e.message; }
      }
      function touche(t) {
        if (fini) return;
        const ids = casesDe(sel.mot);
        msg.textContent = "";
        if (t === "ENTREE") { verifier(); return; }
        if (t === "EFFACER") {
          let k = sel.pos;
          if (!lettres[ids[k]] || verrou[ids[k]]) { k--; while (k >= 0 && verrou[ids[k]]) k--; }
          if (k >= 0 && !verrou[ids[k]]) { delete lettres[ids[k]]; sel.pos = k; }
        } else {
          let k = sel.pos;
          while (k < ids.length && verrou[ids[k]]) k++;
          if (k >= ids.length) return;
          lettres[ids[k]] = t;
          let s = k + 1;
          while (s < ids.length && verrou[ids[s]]) s++;
          sel.pos = s < ids.length ? s : k;
          const complet = ids.every((id) => lettres[id]);
          ecrireLocal(cle, Object.fromEntries(Object.entries(lettres).filter(([id]) => !verrou[id])));
          maj();
          if (complet && s >= ids.length) verifier();
          return;
        }
        ecrireLocal(cle, Object.fromEntries(Object.entries(lettres).filter(([id]) => !verrou[id])));
        maj();
      }
      maj();
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, grille,
        fini ? null : definition, fini ? null : msg, fini ? null : clavier(touche, {}), listeDefs];
    },

    // Trouve l'intrus : dans chaque grille, un seul dessin est différent. Le score, c'est le nombre d'intrus trouvés.
    intrus: (c, etat, outils) => {
      const zone = el("div");
      const restant = etat.tentatives_max - etat.tentatives;
      const duree = c.duree || 60;
      function accueil() {
        const parts = [];
        if (etat.meilleur !== null && etat.meilleur !== undefined) parts.push(el("p", { class: "consigne centre-texte", text: `Ton record : ${Number(etat.meilleur)} intrus trouvé${Number(etat.meilleur) > 1 ? "s" : ""}` }));
        if (restant > 0) parts.push(el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: etat.tentatives ? `Rejouer (${restant} tentative${restant > 1 ? "s" : ""})` : "Commencer", onclick: partie })));
        zone.replaceChildren(...parts);
      }
      function partie() {
        let trouves = 0, fini = false;
        let fin = performance.now() + duree * 1000;
        const info = el("p", { class: "chrono" });
        const plateau = el("div", { class: "intrus" });
        const paires = c.paires || [], miroirs = c.miroirs || [];
        let derniere = -1;
        function majTemps() {
          const r = Math.max(0, (fin - performance.now()) / 1000);
          info.textContent = `⏱ ${Math.ceil(r)} s · ${trouves} trouvé${trouves > 1 ? "s" : ""}`;
          if (r <= 0) terminer();
        }
        function terminer() {
          if (fini) return;
          fini = true; clearInterval(tic);
          plateau.classList.add("fini");
          info.textContent = `Temps écoulé : ${trouves} intrus trouvé${trouves > 1 ? "s" : ""} !`;
          window.Effets.carillon();
          setTimeout(() => outils.score({ valeur: trouves }).catch((e) => window.Effets.toast(e.message)), 1300);
        }
        function grille() {
          const n = Math.min(c.taille_max || 8, (c.taille_min || 3) + Math.floor(trouves / (c.par_taille || 2)));
          const total = paires.length + miroirs.length;
          let k;
          do { k = Math.floor(Math.random() * total); } while (total > 1 && k === derniere);
          derniere = k;
          let normal, autre, miroir = false;
          if (k < paires.length) { [normal, autre] = Math.random() < 0.5 ? paires[k] : [paires[k][1], paires[k][0]]; }
          else { normal = autre = miroirs[k - paires.length]; miroir = true; }
          const cible = Math.floor(Math.random() * n * n);
          plateau.style.setProperty("--n", n);
          plateau.replaceChildren(...Array.from({ length: n * n }, (_, i) => {
            const b = el("button", { type: "button", class: `intrus-case${i === cible && miroir ? " retourne" : ""}`, "aria-label": `Case ${i + 1}` }, el("span", { text: i === cible ? autre : normal }));
            b.addEventListener("click", () => {
              if (fini) return;
              if (i === cible) { trouves++; window.Effets.vibre(15); window.Effets.clochette(880, 0.25); grille(); majTemps(); }
              else {
                fin -= (c.penalite || 3) * 1000;
                b.classList.add("rate"); window.Effets.erreur(); window.Effets.vibre([40, 40, 40]);
                setTimeout(() => b.classList.remove("rate"), 450);
                majTemps();
              }
            });
            return b;
          }));
        }
        const tic = setInterval(majTemps, 100);
        zone.replaceChildren(info, plateau);
        voir(zone);
        grille(); majTemps();
      }
      accueil();
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone];
    },

    // Le compte est bon : 3 manches, 6 plaques, les 4 opérations. Chaque tentative a ses propres tirages.
    compte: (c, etat, outils) => {
      const zone = el("div");
      const restant = etat.tentatives_max - etat.tentatives;
      const manches = c.manches || 3, duree = c.duree || 120;
      const bareme = (d) => (d === 0 ? 10 : d === 1 ? 8 : d === 2 ? 7 : d === 3 ? 6 : d <= 5 ? 5 : d <= 10 ? 3 : d <= 25 ? 1 : 0);
      const SYMB = { "+": "+", "-": "−", "*": "×", "/": "÷" };
      function accueil() {
        const parts = [];
        if (etat.meilleur !== null && etat.meilleur !== undefined) parts.push(el("p", { class: "consigne centre-texte", text: `Ton record : ${Number(etat.meilleur)} sur ${manches * 10}` }));
        if (restant > 0) parts.push(el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: etat.tentatives ? `Rejouer avec de nouveaux tirages (${restant} tentative${restant > 1 ? "s" : ""})` : "Commencer", onclick: partie })));
        zone.replaceChildren(...parts);
      }
      function partie() {
        const t = etat.tentatives || 0;
        const tous = c.tirages || [];
        let tirages = tous.slice(t * manches, t * manches + manches);
        if (tirages.length < manches) tirages = hasard(tous).slice(0, manches);
        let m = 0, total = 0;
        function manche() {
          if (m >= tirages.length) {
            zone.replaceChildren(el("p", { class: "chrono", text: `Total : ${total} sur ${manches * 10}` }), el("p", { class: "chargement", text: "J’envoie ton score…" }));
            outils.score({ valeur: total }).catch((e) => window.Effets.toast(e.message));
            return;
          }
          const [depart, cible] = tirages[m];
          let suivant = depart.length;
          let plaques = depart.map((v, i) => ({ v, id: i }));
          const lignes = [];
          const histo = [];
          let choix = null, op = null, finie = false;
          const fin = performance.now() + duree * 1000;
          const msg = message();
          const barre = el("div", { class: "barre-temps" }, el("div", { class: "remplissage" }));
          const zPlaques = el("div", { class: "plaques" });
          const zOps = el("div", { class: "ops-compte" }, Object.entries(SYMB).map(([k, s]) => {
            const b = el("button", { type: "button", class: "touche op", text: s, "aria-label": { "+": "plus", "-": "moins", "*": "fois", "/": "divisé par" }[k] });
            b.dataset.op = k;
            b.addEventListener("click", () => { if (finie || choix === null) return; op = k; dessine(); });
            return b;
          }));
          const zLignes = el("div", { class: "lignes-compte" });
          const proche = () => plaques.reduce((a, p) => (Math.abs(p.v - cible) < Math.abs(a - cible) ? p.v : a), plaques[0].v);
          const valider = el("button", { class: "btn", type: "button", text: "Valider" });
          const annuler = el("button", { class: "btn secondaire", type: "button", text: "↶ Annuler" });
          function dessine() {
            zPlaques.replaceChildren(...plaques.map((p) => {
              const b = el("button", { type: "button", class: `plaque${choix === p.id ? " choisie" : ""}${p.id >= depart.length ? " calculee" : ""}`, text: p.v });
              b.addEventListener("click", () => toucher(p));
              return b;
            }));
            zOps.querySelectorAll("button").forEach((b) => b.classList.toggle("choisie", b.dataset.op === op));
            zLignes.replaceChildren(...lignes.map((l) => el("div", { text: l })));
            annuler.disabled = !histo.length || finie;
            valider.textContent = `Valider ${proche()}`;
          }
          function toucher(p) {
            if (finie) return;
            msg.textContent = "";
            if (choix === null || op === null) { choix = choix === p.id && op === null ? null : p.id; dessine(); return; }
            if (p.id === choix) { op = null; dessine(); return; }
            const a = plaques.find((x) => x.id === choix).v, b = p.v;
            let r = null;
            if (op === "+") r = a + b;
            else if (op === "*") r = a * b;
            else if (op === "-") { if (a - b <= 0) { msg.className = "message erreur"; msg.textContent = "Le résultat doit être positif : commence par le plus grand nombre."; return; } r = a - b; }
            else { if (a % b !== 0) { msg.className = "message erreur"; msg.textContent = "La division doit tomber juste."; return; } r = a / b; }
            histo.push({ plaques: plaques.slice(), lignes: lignes.length });
            plaques = plaques.filter((x) => x.id !== choix && x.id !== p.id);
            const nouvelle = { v: r, id: suivant++ };
            plaques.push(nouvelle);
            lignes.push(`${a} ${SYMB[op]} ${b} = ${r}`);
            choix = null; op = null;
            window.Effets.vibre(10);
            dessine();
            if (r === cible) terminer();
          }
          annuler.addEventListener("click", () => {
            if (finie || !histo.length) return;
            const h = histo.pop();
            plaques = h.plaques; lignes.length = h.lignes; choix = null; op = null; msg.textContent = "";
            dessine();
          });
          function terminer() {
            if (finie) return;
            finie = true; clearInterval(tic);
            const meilleur = proche(), d = Math.abs(meilleur - cible), pts = bareme(d);
            total += pts;
            if (d === 0) { window.Effets.fanfare(); window.Effets.confettis(); } else window.Effets.carillon();
            msg.className = `message ${d === 0 ? "succes" : ""}`;
            msg.textContent = d === 0 ? `Le compte est bon ! +${pts} points.` : `Tu arrives à ${meilleur}, à ${d} de ${cible} : +${pts} point${pts > 1 ? "s" : ""}.`;
            dessine();
            valider.replaceWith(el("button", { class: "btn", type: "button", text: m + 1 < tirages.length ? "Manche suivante" : "Voir mon score", onclick: () => { m++; manche(); } }));
          }
          valider.addEventListener("click", terminer);
          const tic = setInterval(() => {
            const r = Math.max(0, fin - performance.now()) / 1000;
            barre.firstChild.style.width = `${(r / duree) * 100}%`;
            if (r <= 0) terminer();
          }, 200);
          zone.replaceChildren(
            el("p", { class: "compteur-quiz", text: `Manche ${m + 1} / ${tirages.length} · ${total} point${total > 1 ? "s" : ""}` }),
            barre, el("div", { class: "cible-compte", text: cible }),
            zPlaques, zOps, zLignes, msg, el("div", { class: "rangee centre" }, annuler, valider));
          dessine();
          voir(zone);
        }
        manche();
      }
      accueil();
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone];
    },

    // Les bougies magiques : toucher une bougie l'inverse avec ses voisines. Il faut toutes les allumer.
    bougies: (c, etat, outils) => {
      const zone = el("div");
      const restant = etat.tentatives_max - etat.tentatives;
      const voisins = (i, n) => { const x = i % n, y = Math.floor(i / n); return [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [x + dx, y + dy]).filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n).map(([a, b]) => b * n + a); };
      const bits = (v) => { let k = 0; while (v) { v &= v - 1; k++; } return k; };
      // Plus courte solution : celle qu'on a tirée, corrigée par les combinaisons « qui ne changent rien » (noyau).
      function optimal(appuis, n) {
        const N = n * n, M = Array.from({ length: N }, (_, i) => voisins(i, n).reduce((m, j) => m | (1 << j), 0));
        const piv = []; let r = 0;
        for (let col = 0; col < N && r < N; col++) {
          let p = -1; for (let i = r; i < N; i++) if ((M[i] >> col) & 1) { p = i; break; }
          if (p < 0) continue;
          [M[r], M[p]] = [M[p], M[r]];
          for (let i = 0; i < N; i++) if (i !== r && ((M[i] >> col) & 1)) M[i] ^= M[r];
          piv.push(col); r++;
        }
        const libres = [...Array(N).keys()].filter((col) => !piv.includes(col));
        const noyau = libres.map((f) => piv.reduce((v, col, k) => (((M[k] >> f) & 1) ? v | (1 << col) : v), 1 << f));
        const x0 = appuis.reduce((m, i) => m | (1 << i), 0);
        let best = bits(x0);
        for (let s = 1; s < 1 << noyau.length; s++) {
          let v = x0; noyau.forEach((b, k) => { if ((s >> k) & 1) v ^= b; });
          best = Math.min(best, bits(v));
        }
        return best;
      }
      function accueil() {
        const parts = [];
        if (etat.meilleur !== null && etat.meilleur !== undefined) parts.push(el("p", { class: "consigne centre-texte", text: `Ton record : ${Number(etat.meilleur)} sur ${(c.grilles || []).length * 10}` }));
        if (restant > 0) parts.push(el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: etat.tentatives ? `Rejouer avec de nouvelles grilles (${restant} tentative${restant > 1 ? "s" : ""})` : "Commencer", onclick: partie })));
        zone.replaceChildren(...parts);
      }
      function partie() {
        const grilles = c.grilles || [{ taille: 4, appuis: 4 }, { taille: 5, appuis: 5 }, { taille: 5, appuis: 7 }];
        let g = 0, total = 0;
        function grille() {
          if (g >= grilles.length) {
            zone.replaceChildren(el("p", { class: "chrono", text: `Total : ${total} sur ${grilles.length * 10}` }), el("p", { class: "chargement", text: "J’envoie ton score…" }));
            outils.score({ valeur: total }).catch((e) => window.Effets.toast(e.message));
            return;
          }
          const n = grilles[g].taille;
          let allumees, appuis;
          do {
            allumees = Array(n * n).fill(true);
            appuis = hasard([...Array(n * n).keys()]).slice(0, grilles[g].appuis);
            appuis.forEach((i) => voisins(i, n).forEach((j) => (allumees[j] = !allumees[j])));
          } while (allumees.every(Boolean));
          const opt = optimal(appuis, n), limite = opt + (c.marge || 6);
          let coups = 0, finie = false;
          const info = el("p", { class: "consigne centre-texte" });
          const msg = message();
          const plateau = el("div", { class: "bougies", style: `grid-template-columns:repeat(${n},1fr)` });
          const suite = el("div", { class: "rangee centre" });
          const cases = allumees.map((_, i) => {
            const b = el("button", { type: "button", class: "bougie", "aria-label": `Bougie ${i + 1}` }, el("span", { class: "flamme" }), el("span", { class: "cire" }));
            b.addEventListener("click", () => {
              if (finie) return;
              voisins(i, n).forEach((j) => (allumees[j] = !allumees[j]));
              coups++;
              window.Effets.vibre(8);
              dessine();
              if (allumees.every(Boolean)) {
                finie = true;
                const pts = Math.max(4, 10 - (coups - opt));
                total += pts;
                window.Effets.fanfare(); window.Effets.confettis();
                msg.className = "message succes";
                msg.textContent = `Toutes allumées en ${coups} coup${coups > 1 ? "s" : ""} ! +${pts} points.`;
                suivante();
              } else if (coups >= limite) {
                finie = true;
                window.Effets.erreur();
                msg.className = "message erreur";
                msg.textContent = `${limite} coups, c’est le maximum : cette grille est perdue.`;
                suivante();
              }
            });
            return b;
          });
          function dessine() {
            cases.forEach((b, i) => b.classList.toggle("allumee", allumees[i]));
            info.textContent = `Grille ${g + 1} / ${grilles.length} · ${coups} coup${coups > 1 ? "s" : ""} · solution la plus courte : ${opt} · maximum : ${limite}`;
          }
          function suivante() {
            suite.replaceChildren(el("button", { class: "btn", type: "button", text: g + 1 < grilles.length ? "Grille suivante" : "Voir mon score", onclick: () => { g++; grille(); } }));
          }
          plateau.append(...cases);
          zone.replaceChildren(info, plateau, msg, suite);
          dessine();
          voir(zone);
        }
        grille();
      }
      accueil();
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone];
    },

    // Attrape les étoiles : déplace la hotte du doigt, attrape les étoiles, évite le charbon.
    etoiles: (c, etat, outils) => {
      const zone = el("div");
      const restant = etat.tentatives_max - etat.tentatives;
      // Personnage : une image détourée (c.images[0], PNG transparent) ou, à défaut, un émoji (c.personnage).
      // c.boule : le personnage est dans une boule à neige au lieu d'un panier.
      const perso = c.images && c.images[0] ? Object.assign(new Image(), { src: c.images[0] }) : null;
      function accueil() {
        const parts = [];
        if (etat.meilleur !== null && etat.meilleur !== undefined) parts.push(el("p", { class: "consigne centre-texte", text: `Ton record : ${Number(etat.meilleur)} point${Number(etat.meilleur) > 1 ? "s" : ""} d’étoiles` }));
        if (restant > 0) parts.push(el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: etat.tentatives ? `Rejouer (${restant} tentative${restant > 1 ? "s" : ""})` : "Commencer", onclick: partie })));
        zone.replaceChildren(...parts);
      }
      function partie() {
        const larg = Math.max(260, Math.min(zone.clientWidth || 320, 480)), haut = Math.max(300, Math.round(Math.min(larg * 1.3, (window.innerHeight || 700) - 130)));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cv = el("canvas", { class: "ciel-etoiles", width: Math.round(larg * dpr), height: Math.round(haut * dpr), style: `width:${larg}px;height:${haut}px` });
        const ctx = cv.getContext("2d");
        ctx.scale(dpr, dpr);
        const duree = (c.duree || 60) * 1000;
        const v0 = c.vitesse || 170, accel = c.acceleration || 0.8;
        const pCharbon = c.charbon || 0.28, pOr = c.or || 0.08;
        const demi = 34, yHotte = haut - 46;
        let x = larg / 2, score = 0, flash = 0, fini = false;
        const objets = [];
        const t0 = performance.now();
        let prec = t0, prochain = t0 + 600;
        const deplace = (e) => { const r = cv.getBoundingClientRect(); x = Math.max(demi, Math.min(larg - demi, e.clientX - r.left)); e.preventDefault(); };
        cv.addEventListener("pointerdown", deplace);
        cv.addEventListener("pointermove", deplace);
        cv.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
        const info = el("p", { class: "chrono", text: "Attrape les étoiles !" });
        // Variante « boule à neige » (c.boule) : le personnage est dans une boule de verre posée sur un socle.
        const rB = 46, yB = yHotte - 28;
        const flocons = Array.from({ length: 14 }, () => ({ a: Math.random() * Math.PI * 2, d: Math.random() * 0.8, v: 0.4 + Math.random() * 0.6 }));
        function boule(maintenant) {
          const t = maintenant / 1000;
          // Socle en bois avec un filet doré.
          ctx.fillStyle = "#6b3b22";
          ctx.beginPath(); ctx.moveTo(x - 34, yB + rB - 8); ctx.lineTo(x + 34, yB + rB - 8); ctx.lineTo(x + 42, yB + rB + 16); ctx.lineTo(x - 42, yB + rB + 16); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "#e8c470"; ctx.fillRect(x - 38, yB + rB + 2, 76, 3);
          // Intérieur de la boule : fond bleuté, personnage, neige qui tourbillonne.
          ctx.save();
          ctx.beginPath(); ctx.arc(x, yB, rB, 0, Math.PI * 2); ctx.clip();
          const fond = ctx.createRadialGradient(x, yB - 10, 4, x, yB, rB);
          fond.addColorStop(0, "#dfeefe"); fond.addColorStop(1, "#8fb3e0");
          ctx.fillStyle = fond; ctx.fillRect(x - rB, yB - rB, rB * 2, rB * 2);
          if (perso && perso.complete && perso.naturalWidth) {
            const h = rB * 1.9, w = (h * perso.naturalWidth) / perso.naturalHeight;
            ctx.drawImage(perso, x - w / 2, yB - h / 2 + 2, w, h);
          } else {
            ctx.font = "44px system-ui, sans-serif"; ctx.fillText(c.personnage || "🎅", x, yB + 2);
          }
          ctx.fillStyle = "rgba(255,255,255,0.95)";
          for (const f of flocons) {
            const ang = f.a + t * f.v, dist = rB * (0.2 + f.d * 0.75);
            ctx.beginPath(); ctx.arc(x + Math.cos(ang) * dist, yB + Math.sin(ang * 1.3) * dist * 0.8, 1.8, 0, Math.PI * 2); ctx.fill();
          }
          ctx.restore();
          // Verre : contour et reflet.
          ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(x, yB, rB, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = 5;
          ctx.beginPath(); ctx.arc(x, yB, rB - 8, Math.PI * 1.1, Math.PI * 1.45); ctx.stroke();
        }
        function dessiner(maintenant) {
          const ecoule = maintenant - t0;
          const ciel = ctx.createLinearGradient(0, 0, 0, haut);
          ciel.addColorStop(0, "#081236"); ciel.addColorStop(1, "#24387a");
          ctx.fillStyle = ciel; ctx.fillRect(0, 0, larg, haut);
          if (flash > 0) { ctx.fillStyle = `rgba(255,80,80,${flash})`; ctx.fillRect(0, 0, larg, haut); }
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          for (const o of objets) {
            if (o.type === "charbon") {
              ctx.fillStyle = "#15151c"; ctx.beginPath(); ctx.ellipse(o.x, o.y, 15, 12, 0.4, 0, Math.PI * 2); ctx.fill();
              ctx.fillStyle = "#4a4a58"; ctx.beginPath(); ctx.ellipse(o.x - 5, o.y - 4, 5, 3, 0.4, 0, Math.PI * 2); ctx.fill();
            } else { ctx.font = `${o.type === "or" ? 32 : 26}px system-ui, sans-serif`; ctx.fillText(o.type === "or" ? "🌟" : "⭐", o.x, o.y); }
          }
          if (c.boule) {
            boule(maintenant);
          } else if (perso && perso.complete && perso.naturalWidth) {
            const h = 68, w = (h * perso.naturalWidth) / perso.naturalHeight;
            ctx.drawImage(perso, x - w / 2, yHotte - 54, w, h);
            ctx.font = "42px system-ui, sans-serif"; ctx.fillText("🧺", x, yHotte + 18);
          } else {
            ctx.font = "50px system-ui, sans-serif"; ctx.fillText(c.personnage || "🎅", x, yHotte - 4);
            ctx.font = "34px system-ui, sans-serif"; ctx.fillText("🧺", x, yHotte + 16);
          }
          const reste = Math.max(0, Math.ceil((duree - ecoule) / 1000));
          info.textContent = `⭐ ${score} · ⏱ ${reste} s`;
        }
        function image(maintenant) {
          if (fini) return;
          const dt = Math.min(0.05, (maintenant - prec) / 1000);
          prec = maintenant;
          const ecoule = maintenant - t0, f = Math.min(1, ecoule / duree);
          if (maintenant >= prochain) {
            const r = Math.random();
            const type = r < pCharbon ? "charbon" : r < pCharbon + pOr ? "or" : "etoile";
            objets.push({ type, x: 18 + Math.random() * (larg - 36), y: -20, v: v0 * (1 + accel * f) * (0.85 + Math.random() * 0.3) });
            prochain = maintenant + (520 - 240 * f) * (0.7 + Math.random() * 0.6);
          }
          for (let i = objets.length - 1; i >= 0; i--) {
            const o = objets[i];
            o.y += o.v * dt;
            const attrape = c.boule ? o.y > yB - rB - 8 && o.y < yB + 10 && Math.abs(o.x - x) < rB + 6 : o.y > yHotte - 10 && o.y < yHotte + 22 && Math.abs(o.x - x) < demi;
            if (attrape) {
              objets.splice(i, 1);
              if (o.type === "charbon") { score = Math.max(0, score - 3); flash = 0.45; window.Effets.erreur(); window.Effets.vibre(60); }
              else { score += o.type === "or" ? 3 : 1; window.Effets.clochette(o.type === "or" ? 1320 : 990, 0.15); }
            } else if (o.y > haut + 20) objets.splice(i, 1);
          }
          flash = Math.max(0, flash - dt * 1.5);
          dessiner(maintenant);
          if (ecoule >= duree) {
            fini = true;
            info.textContent = `Terminé : ${score} point${score > 1 ? "s" : ""} d’étoiles !`;
            window.Effets.carillon();
            setTimeout(() => outils.score({ valeur: score }).catch((e) => window.Effets.toast(e.message)), 1200);
            return;
          }
          requestAnimationFrame(image);
        }
        zone.replaceChildren(info, cv);
        voir(zone);
        requestAnimationFrame(image);
      }
      accueil();
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone];
    },

    // Tape-taupe : des flammes et des cœurs surgissent de trous dans la neige.
    // Taper une flamme rapporte un point, taper un cœur en fait perdre (c.malus, 2 par défaut).
    taupe: (c, etat, outils) => {
      const zone = el("div");
      const restant = etat.tentatives_max - etat.tentatives;
      const FLAMME = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#fd297b"/><stop offset=".5" stop-color="#ff5864"/><stop offset="1" stop-color="#ff8f4f"/></linearGradient></defs><path fill="url(#g)" d="M33 4c2 10-3 15-7 20-3 4-5 3-6-1-6 6-10 14-10 22 0 11 10 17 22 17s22-6 22-18C54 27 41 18 33 4z"/></svg>`);
      const COEURS = c.coeurs || ["❤️", "💖", "💘", "💕"];
      // Variante possible : c.cible (émoji à toucher à la place de la flamme), c.titre, c.compteur (émoji du score).
      const CIBLE = c.cible || null, PUCE = c.compteur || "🔥";
      const malus = c.malus === undefined ? 2 : c.malus;
      function accueil() {
        const parts = [];
        if (etat.meilleur !== null && etat.meilleur !== undefined) parts.push(el("p", { class: "consigne centre-texte", text: `Ton record : ${Number(etat.meilleur)} point${Number(etat.meilleur) > 1 ? "s" : ""}` }));
        if (restant > 0) parts.push(el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: etat.tentatives ? `Rejouer (${restant} tentative${restant > 1 ? "s" : ""})` : "Commencer", onclick: partie })));
        zone.replaceChildren(...parts);
      }
      function partie() {
        const duree = (c.duree || 45) * 1000;
        const pCoeur = c.coeur === undefined ? 0.35 : c.coeur;
        const n = 9;
        let score = 0, serie = 0, fini = false;
        const MOTS = c.mots || ["Next !", "Bye !", "Au suivant !", "Ciao !", "Swipe !", "Dégage !", "Ouste !", "+1"];
        const compteur = el("span", { class: "taupe-puce", text: `${PUCE} 0` });
        const chrono = el("span", { class: "taupe-puce", text: "⏱ 45 s" });
        const info = el("div", { class: "taupe-barre" }, compteur, el("span", { class: "taupe-titre", text: c.titre || "Tape les flammes !" }), chrono);
        function bulle(t, texte, classe) {
          const b = el("span", { class: `taupe-bulle ${classe}`, text: texte });
          t.trou.appendChild(b);
          setTimeout(() => b.remove(), 750);
        }
        const trous = Array.from({ length: n }, () => {
          const cible = el("button", { type: "button", class: "taupe-cible", "aria-label": "Vide", tabindex: "-1" });
          const trou = el("div", { class: "taupe-trou" }, cible);
          return { trou, cible, type: null, fin: 0 };
        });
        const plateau = el("div", { class: "taupe-plateau" }, trous.map((t) => t.trou));
        const t0 = performance.now();
        let prochain = t0 + 500;
        function cacher(t) {
          t.type = null;
          t.cible.className = "taupe-cible";
          t.cible.replaceChildren();
          t.cible.setAttribute("aria-label", "Vide");
        }
        function montrer(t, type, maintenant, f) {
          t.type = type;
          t.fin = maintenant + (1150 - 550 * f) * (0.8 + Math.random() * 0.4);
          t.cible.className = `taupe-cible sort ${type}`;
          if (type === "flamme") { t.cible.replaceChildren(CIBLE ? el("span", { text: CIBLE }) : el("img", { src: FLAMME, alt: "", draggable: "false" })); t.cible.setAttribute("aria-label", CIBLE ? "Cible" : "Flamme"); }
          else { t.cible.replaceChildren(el("span", { text: COEURS[Math.floor(Math.random() * COEURS.length)] })); t.cible.setAttribute("aria-label", "Cœur"); }
        }
        for (const t of trous) {
          t.cible.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            if (fini || !t.type) return;
            if (t.type === "flamme") {
              score += 1; serie += 1; window.Effets.clochette(1000 + Math.min(serie, 8) * 40, 0.12); window.Effets.vibre(15);
              t.cible.classList.add("touchee");
              bulle(t, serie >= 5 && serie % 5 === 0 ? `Série de ${serie} !` : MOTS[Math.floor(Math.random() * MOTS.length)], "bon");
            } else {
              score = Math.max(0, score - malus); serie = 0; window.Effets.erreur(); window.Effets.vibre(60);
              t.cible.replaceChildren(el("span", { text: "💔" }));
              t.cible.classList.add("brise");
              bulle(t, `−${malus}`, "mauvais");
              plateau.classList.remove("rate"); void plateau.offsetWidth; plateau.classList.add("rate");
            }
            t.type = null;
            setTimeout(() => { if (!t.type) cacher(t); }, 260);
          });
        }
        function image(maintenant) {
          if (fini) return;
          const ecoule = maintenant - t0, f = Math.min(1, ecoule / duree);
          for (const t of trous) if (t.type && maintenant > t.fin) cacher(t);
          if (maintenant >= prochain) {
            const libres = trous.filter((t) => !t.type && !t.cible.classList.contains("touchee"));
            const actifs = n - libres.length;
            if (libres.length && actifs < 2 + Math.round(f * 2)) {
              const t = libres[Math.floor(Math.random() * libres.length)];
              montrer(t, Math.random() < pCoeur ? "coeur" : "flamme", maintenant, f);
            }
            prochain = maintenant + (720 - 380 * f) * (0.7 + Math.random() * 0.6);
          }
          const reste = Math.max(0, Math.ceil((duree - ecoule) / 1000));
          compteur.textContent = `${PUCE} ${score}`;
          chrono.textContent = `⏱ ${reste} s`;
          chrono.classList.toggle("urgent", reste <= 10);
          if (ecoule >= duree) {
            fini = true;
            trous.forEach(cacher);
            info.replaceChildren(el("span", { class: "taupe-titre", text: `Terminé : ${score} point${score > 1 ? "s" : ""} !` }));
            window.Effets.carillon();
            setTimeout(() => outils.score({ valeur: score }).catch((e) => window.Effets.toast(e.message)), 1200);
            return;
          }
          requestAnimationFrame(image);
        }
        zone.replaceChildren(el("div", { class: "taupe-ecran" }, info, plateau));
        voir(zone);
        requestAnimationFrame(image);
      }
      accueil();
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone];
    },

    // Plus ou moins avec un jeu de 52 cartes : la suivante sera-t-elle plus haute ou plus basse ?
    // Chaque bonne réponse fait tomber une pièce de la liste « tenue » (ou la fait gagner, si style_liste vaut « gagne ») ;
    // au bout de « vies » erreurs, la partie s'arrête.
    cartes: (c, etat, outils) => {
      const zone = el("div");
      const restant = etat.tentatives_max - etat.tentatives;
      const tenue = c.tenue || [];
      const objectif = c.objectif || tenue.length || 10;
      const vies = c.vies || 3;
      const NOMS = { 11: "V", 12: "D", 13: "R", 14: "A" };
      const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
      function carte(k, nouvelle) {
        if (!k) return el("div", { class: "carte-jeu dos", "aria-label": "Carte cachée" });
        const nom = `${NOMS[k.v] || k.v}${k.s}`;
        return el("div", { class: `carte-jeu${k.s === "♥" || k.s === "♦" ? " rouge" : ""}${nouvelle ? " nouvelle" : ""}`, "aria-label": nom },
          el("span", { class: "coin", text: nom }), el("span", { class: "centre-carte", text: k.s }), el("span", { class: "coin bas", text: nom }));
      }
      function accueil() {
        const parts = [];
        if (etat.meilleur !== null && etat.meilleur !== undefined) parts.push(el("p", { class: "consigne centre-texte", text: `Ton record : ${pluriel(Number(etat.meilleur), "bonne réponse")}` }));
        if (restant > 0) parts.push(el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: etat.tentatives ? `Rejouer (${pluriel(restant, "tentative")})` : "Distribuer les cartes", onclick: partie })));
        zone.replaceChildren(...parts);
      }
      function partie() {
        const paquet = hasard(["♠", "♥", "♦", "♣"].flatMap((s) => Array.from({ length: 13 }, (_, i) => ({ v: i + 2, s }))));
        let pos = 0, bons = 0, erreurs = 0, fini = false, occupe = false;
        const info = el("p", { class: "chrono" });
        const table = el("div", { class: "table-cartes" });
        const msg = el("p", { class: "message centre-texte", role: "status" });
        const liste = el("ul", { class: "tenue" }, tenue.map((t) => el("li", {}, el("span", { class: "tenue-emoji", text: t.e }), el("span", { text: t.n }))));
        const haut = el("button", { class: "btn", type: "button", text: "⬆ Plus haute" });
        const bas = el("button", { class: "btn", type: "button", text: "⬇ Plus basse" });
        const majInfo = () => { info.textContent = `${"❤️".repeat(vies - erreurs)}${"🖤".repeat(erreurs)} · ${bons} sur ${objectif}`; };
        function terminer() {
          fini = true; haut.disabled = bas.disabled = true;
          msg.className = "message centre-texte";
          msg.textContent = bons >= objectif ? (c.fin_gagne || "Gagné !") : `${c.fin_perdu || "Je me rhabille…"} ${pluriel(bons, "bonne réponse")}.`;
          window.Effets.carillon();
          setTimeout(() => outils.score({ valeur: bons }).catch((e) => window.Effets.toast(e.message)), 2200);
        }
        function choisir(plusHaute) {
          if (fini || occupe) return;
          occupe = true;
          const a = paquet[pos], b = paquet[pos + 1];
          const ok = b.v === a.v || (plusHaute ? b.v > a.v : b.v < a.v);
          table.replaceChildren(carte(a), carte(b, true));
          if (ok) {
            bons++;
            const t = tenue[bons - 1];
            if (t && liste.children[bons - 1]) liste.children[bons - 1].classList.add(c.style_liste === "gagne" ? "gagnee" : "tombee");
            msg.className = "message centre-texte succes";
            msg.textContent = `${b.v === a.v ? "Égalité, je te l’accorde. " : ""}${t ? `${t.e} ${t.phrase || t.n}` : "Bien vu !"}`;
            window.Effets.clochette(880, 0.25); window.Effets.vibre(15);
          } else {
            erreurs++;
            msg.className = "message centre-texte erreur";
            msg.textContent = c.message_erreur || "Raté !";
            window.Effets.erreur(); window.Effets.vibre([40, 40, 40]);
          }
          majInfo();
          setTimeout(() => {
            pos++;
            if (bons >= objectif || erreurs >= vies || pos >= paquet.length - 1) { terminer(); return; }
            table.replaceChildren(carte(paquet[pos]), carte(null));
            occupe = false;
          }, 1300);
        }
        haut.addEventListener("click", () => choisir(true));
        bas.addEventListener("click", () => choisir(false));
        table.replaceChildren(carte(paquet[0]), carte(null));
        zone.replaceChildren(info, table, el("div", { class: "rangee centre" }, haut, bas), msg, tenue.length ? liste : "");
        majInfo(); voir(zone);
      }
      accueil();
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone];
    },

    // Le jeu des différences : deux images (l'originale et la retouchée) et des zones à toucher, en % de la largeur :
    // un rond {x, y, r} ou un rectangle {x, y, l, h} (centre, largeur, hauteur). Chaque erreur coûte c.penalite secondes.
    // Les différences manquées ne sont montrées qu'après la dernière tentative.
    differences: (c, etat, outils) => {
      const zone = el("div");
      const restant = etat.tentatives_max - etat.tentatives;
      const zones = c.zones || [];
      const [srcA, srcB] = c.images || [];
      const duree = c.duree || 180;
      const penalite = c.penalite === undefined ? 5 : c.penalite;
      const marge = c.marge === undefined ? 3 : c.marge;
      if (!srcA || !srcB || !zones.length) return [base(c), el("p", { class: "consigne", text: "Les images arrivent bientôt dans cette case." })];
      // Distance d'un point au bord de la zone (négative à l'intérieur).
      const ecart = (z, x, y) => (z.l ? Math.max(Math.abs(x - z.x) - z.l / 2, Math.abs(y - z.y) - z.h / 2) : Math.hypot(x - z.x, y - z.y) - z.r);
      function accueil() {
        const parts = [];
        if (etat.meilleur !== null && etat.meilleur !== undefined) parts.push(el("p", { class: "consigne centre-texte", text: `Ton record : ${Number(etat.meilleur)} différence${Number(etat.meilleur) > 1 ? "s" : ""} sur ${zones.length}` }));
        if (restant > 0) parts.push(el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: etat.tentatives ? `Rejouer (${restant} tentative${restant > 1 ? "s" : ""})` : "Commencer", onclick: partie })));
        zone.replaceChildren(...parts);
      }
      function partie() {
        const trouvees = new Set();
        const derniere = restant <= 1;
        const NIVEAUX = [1, 1.5, 2, 3];
        let fini = false, niveau = 0;
        let fin = performance.now() + duree * 1000;
        const info = el("p", { class: "chrono" });
        // Chaque photo : un cadre qui défile (quand on zoome) et, dedans, une toile qui porte l'image et les marques.
        const toiles = [srcA, srcB].map((src, k) => el("div", { class: "toile-diff" }, el("img", { src, alt: k ? "Image à fouiller" : "Image d’origine", draggable: "false" })));
        const cadres = toiles.map((t) => el("div", { class: "cadre-diff" }, t));
        for (const t of toiles) {
          const img = t.querySelector("img");
          const cale = () => { if (img.naturalWidth) for (const c2 of cadres) c2.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`; };
          if (img.complete) cale(); else img.addEventListener("load", cale, { once: true });
        }
        const majInfo = () => { info.textContent = `⏱ ${Math.max(0, Math.ceil((fin - performance.now()) / 1000))} s · ${trouvees.size} sur ${zones.length}`; };
        // Hauteur de l'image rapportée à sa largeur (les zones sont en % de la largeur).
        const ratio = (toile) => { const img = toile.querySelector("img"); return img && img.naturalWidth ? img.naturalHeight / img.naturalWidth : toile.clientHeight / toile.clientWidth || 1; };
        const rond = (toile, z, classe) => {
          const r = ratio(toile);
          const taille = z.l ? `width:${z.l}%;height:${z.h / r}%;aspect-ratio:auto;border-radius:14px;` : `width:${2 * z.r}%;`;
          return el("span", { class: classe, style: `left:${z.x}%;top:${z.y / r}%;${taille}` });
        };
        function marque(i) {
          for (const t of toiles) t.append(rond(t, zones[i], "rond-diff"));
        }
        // Zoom : les deux photos grossissent ensemble, autour du même point, et défilent ensemble.
        const etiquette = el("span", { class: "zoom-niveau" });
        const moins = el("button", { class: "btn btn-zoom", type: "button", "aria-label": "Dézoomer", text: "−", onclick: () => zoomer(niveau - 1) });
        const plus = el("button", { class: "btn btn-zoom", type: "button", "aria-label": "Zoomer", text: "+", onclick: () => zoomer(niveau + 1) });
        function zoomer(n) {
          n = Math.max(0, Math.min(NIVEAUX.length - 1, n));
          const c0 = cadres[0];
          const fx = c0.scrollWidth ? (c0.scrollLeft + c0.clientWidth / 2) / c0.scrollWidth : 0.5;
          const fy = c0.scrollHeight ? (c0.scrollTop + c0.clientHeight / 2) / c0.scrollHeight : 0.5;
          niveau = n;
          for (const t of toiles) t.style.width = `${NIVEAUX[n] * 100}%`;
          for (const c2 of cadres) { c2.classList.toggle("zoome", n > 0); c2.scrollLeft = fx * c2.scrollWidth - c2.clientWidth / 2; c2.scrollTop = fy * c2.scrollHeight - c2.clientHeight / 2; }
          etiquette.textContent = `Zoom ×${String(NIVEAUX[n]).replace(".", ",")}`;
          moins.disabled = n === 0; plus.disabled = n === NIVEAUX.length - 1;
        }
        let synchro = false;
        for (const c2 of cadres) {
          c2.addEventListener("scroll", () => {
            if (synchro) return;
            synchro = true;
            for (const autre of cadres) if (autre !== c2) { autre.scrollLeft = c2.scrollLeft; autre.scrollTop = c2.scrollTop; }
            requestAnimationFrame(() => { synchro = false; });
          });
          // À la souris : glisser pour se déplacer dans la photo zoomée (un vrai glissé ne compte pas comme un clic).
          let glisse = null;
          c2.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" && niveau > 0) glisse = { x: e.clientX, y: e.clientY, l: c2.scrollLeft, t: c2.scrollTop, bouge: false }; });
          c2.addEventListener("pointermove", (e) => {
            if (!glisse || !(e.buttons & 1)) return;
            const dx = e.clientX - glisse.x, dy = e.clientY - glisse.y;
            if (Math.abs(dx) + Math.abs(dy) > 6) glisse.bouge = true;
            if (glisse.bouge) { c2.scrollLeft = glisse.l - dx; c2.scrollTop = glisse.t - dy; c2.classList.add("glisse"); }
          });
          c2.addEventListener("pointerup", () => { setTimeout(() => { glisse = null; c2.classList.remove("glisse"); }, 0); });
          c2.addEventListener("click", (e) => { if (glisse && glisse.bouge) { e.stopPropagation(); e.preventDefault(); } }, true);
        }
        function terminer() {
          if (fini) return;
          fini = true; clearInterval(tic);
          const manquees = zones.length - trouvees.size;
          if (derniere) zones.forEach((z, i) => { if (!trouvees.has(i)) for (const t of toiles) t.append(rond(t, z, "rond-diff manque")); });
          info.textContent = !manquees ? `Bravo, les ${zones.length} différences !`
            : `Temps écoulé : ${trouvees.size} sur ${zones.length}.` + (derniere ? "" : ` Les ${manquees} autres restent cachées pour ta prochaine tentative.`);
          window.Effets.carillon();
          setTimeout(() => outils.score({ valeur: trouvees.size }).catch((e) => window.Effets.toast(e.message)), derniere ? 6000 : 3000);
        }
        for (const toile of toiles) {
          toile.addEventListener("click", (e) => {
            if (fini) return;
            const r = toile.getBoundingClientRect();
            const x = ((e.clientX - r.left) / r.width) * 100, y = ((e.clientY - r.top) / r.width) * 100;
            let i = -1, meilleur = marge / NIVEAUX[niveau];
            zones.forEach((z, k) => { const d = ecart(z, x, y); if (d <= meilleur) { meilleur = d; i = k; } });
            if (i >= 0 && trouvees.has(i)) return; // déjà trouvée : rien ne se passe
            if (i >= 0) {
              trouvees.add(i); marque(i); window.Effets.clochette(880, 0.25); window.Effets.vibre(15); majInfo();
              if (trouvees.size === zones.length) terminer();
            } else {
              window.Effets.erreur(); window.Effets.vibre([40, 40, 40]);
              fin -= penalite * 1000; majInfo();
              const croix = el("span", { class: "croix-diff", text: penalite ? `✕ −${penalite} s` : "✕", style: `left:${x}%;top:${(y * r.width) / r.height}%` });
              toile.append(croix); setTimeout(() => croix.remove(), 700);
              if (performance.now() >= fin) terminer();
            }
          });
        }
        const tic = setInterval(() => { majInfo(); if (performance.now() >= fin) terminer(); }, 250);
        zone.replaceChildren(info, el("div", { class: "zoom-diff" }, moins, etiquette, plus), el("div", { class: "deux-images" }, cadres));
        zoomer(0); majInfo(); voir(zone);
      }
      accueil();
      return [c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null, zone];
    },

    // Mission d'équipe : un message codé avec trois familles de symboles. Chacune ne reçoit qu'une table.
    equipe: (c, etat, outils) => {
      const p = c.partie || {};
      const table = p.table || {};
      return [
        c.intro ? el("p", { class: "texte-jeu", text: c.intro }) : null,
        el("div", { class: "bloc-equipe" },
          el("p", { class: "etiquette-bloc", text: p.titre || "Ta table secrète" }),
          p.texte ? el("p", { class: "consigne", text: p.texte }) : null,
          el("div", { class: "paires-equipe" }, Object.entries(table).sort((a, b) => a[1].localeCompare(b[1])).map(([s, l]) => el("span", { class: "paire-equipe" }, el("span", { class: "sym", text: s }), el("span", { text: "=" }), el("strong", { text: l }))))),
        jeux.cryptogramme({ ...c, consigne: c.consigne_message, donnees: table, verifier: true }, etat, outils),
      ];
    },

    // La grande finale : les lettres des flocons gagnés, à remettre dans l'ordre sur la grille à trous.
    finale: (c, etat, outils) => {
      const flocons = etat.flocons;
      if (!flocons) return base(c);
      const motif = c.motif || [];
      const total = motif.reduce((a, b) => a + b, 0);
      const cle = `finale-${etat.apercu ? "apercu-" : ""}${window.CalAPI.slugDepuisUrl()}-${etat.numero}`;
      const lettres = [];
      flocons.forEach((f) => String(f.lettre || "").split("").forEach((l, k) => lettres.push({ l, id: `${f.numero}-${k}` })));
      const enVrac = melange(lettres, 2412);
      const ids = new Set(lettres.map((x) => x.id));
      const lu = lireLocal(cle);
      const places = Array.from({ length: total }, (_, i) => (lu && ids.has(lu[i]) ? lu[i] : null));
      const manquants = flocons.filter((f) => !f.lettre);
      const msg = message();
      const zoneGrille = el("div", { class: "grille-finale" });
      const zoneVrac = el("div", { class: "vrac-finale" });
      const lettreDe = (id) => (lettres.find((x) => x.id === id) || {}).l || "";
      let choisie = null;
      function dessine() {
        let k = 0;
        zoneGrille.replaceChildren(...motif.map((lg) => el("div", { class: "mot-finale" }, Array.from({ length: lg }, () => {
          const i = k++;
          const b = el("button", { type: "button", class: `trou${places[i] ? " plein" : ""}${choisie === i ? " choisi" : ""}`, text: places[i] ? lettreDe(places[i]) : "", "aria-label": `Case ${i + 1}` });
          b.addEventListener("click", () => {
            if (etat.resolue) return;
            if (places[i]) { places[i] = null; choisie = i; }
            else choisie = choisie === i ? null : i;
            ecrireLocal(cle, places); dessine();
          });
          return b;
        }))));
        const utilisees = new Set(places.filter(Boolean));
        zoneVrac.replaceChildren(...enVrac.map((x) => el("button", { type: "button", class: "flocon-vrac", disabled: utilisees.has(x.id) || etat.resolue ? true : null, text: x.l, onclick: () => {
          let i = choisie !== null && !places[choisie] ? choisie : places.findIndex((p) => !p);
          if (i < 0) return;
          places[i] = x.id;
          choisie = null;
          const suite = places.findIndex((p, j) => !p && j > i);
          if (suite >= 0) choisie = suite;
          ecrireLocal(cle, places); dessine();
        } })));
      }
      async function verifier(texte) {
        if (!texte.replace(/\s/g, "")) return;
        try { const r = await outils.repondre(texte); if (!r.ok) erreurJeu(msg, r); }
        catch (e) { msg.className = "message erreur"; msg.textContent = e.message; }
      }
      dessine();
      if (etat.resolue) return [el("div", { class: "revelation" }, el("div", { class: "etiquette", text: c.fin_titre || "🎁 Tu as trouvé la cachette !" }), c.fin_texte ? el("p", { class: "texte-jeu", text: c.fin_texte }) : null)];
      const champ = el("input", { class: "champ", autocomplete: "off", autocapitalize: "characters", placeholder: "La phrase entière", "aria-label": "La phrase entière" });
      return [
        c.consigne ? el("p", { class: "consigne", text: c.consigne }) : null,
        el("p", { class: "etiquette-bloc", text: `Mes flocons : ${lettres.length} lettre${lettres.length > 1 ? "s" : ""} sur ${total}` }),
        zoneVrac,
        manquants.length ? el("div", { class: "manquants" },
          el("p", { class: "consigne", text: `Il te manque ${manquants.length} flocon${manquants.length > 1 ? "s" : ""}. Tu peux en acheter (${etat.prix_flocon || 50} points chacun), ou chercher sans.` }),
          el("div", { class: "rangee" }, manquants.map((f) => el("button", { type: "button", class: "btn secondaire petit", text: `❄ Case ${f.numero}`, onclick: async (e) => {
            if (!confirm(`Acheter le flocon de la case ${f.numero} pour ${etat.prix_flocon || 50} points ?`)) return;
            e.currentTarget.disabled = true;
            try { await outils.flocon(f.numero); } catch (err) { window.Effets.toast(err.message); e.currentTarget.disabled = false; }
          } })))) : null,
        el("p", { class: "etiquette-bloc", style: "margin-top:16px", text: "La phrase cachée" }),
        zoneGrille,
        el("div", { class: "rangee centre", style: "margin-top:12px" },
          el("button", { class: "btn secondaire", type: "button", text: "Tout effacer", onclick: () => { places.fill(null); choisie = null; ecrireLocal(cle, places); dessine(); } }),
          el("button", { class: "btn", type: "button", text: "Vérifier la phrase", onclick: () => {
            const manque = places.filter((x) => !x).length;
            if (manque) { msg.className = "message erreur"; msg.textContent = `Il manque encore ${manque} lettre${manque > 1 ? "s" : ""}.`; return; }
            verifier(places.map(lettreDe).join(""));
          } })),
        msg,
        el("details", { class: "autre-saisie" }, el("summary", { text: "Il te manque des lettres ? Écris directement la phrase" }),
          el("div", { class: "ligne-reponse" }, champ, el("button", { class: "btn", type: "button", text: "OK", onclick: () => verifier(champ.value) }))),
      ];
    },
  };

  // Les jeux qui ont leur propre façon de répondre (pas de champ « Ta réponse » en bas).
  function saisieIntegree(etat) {
    if (["liste", "essais", "score", "quiz", "defi"].includes(etat.type_score)) return true;
    if (["cadenas", "sudoku", "equipe", "mots_croises"].includes(etat.mecanique)) return true;
    if (etat.mecanique === "finale" && etat.flocons) return true;
    if (etat.mecanique === "cryptogramme" && (etat.contenu || {}).verifier) return true;
    if (etat.mecanique === "escape") {
      const e = ((etat.contenu || {}).etapes || [])[etat.etape || 0];
      return !!(e && e.mecanique === "cadenas");
    }
    return false;
  }

  // Mode test : oublie ce qui a été tapé localement pour une case (avant de la rejouer).
  function oublier(numero) {
    for (const k of Object.keys(memoire)) if (k === `crypto-${numero}` || k.startsWith(`liste-${numero}-`) || (k.startsWith("croises-") && k.endsWith(`-${numero}`))) delete memoire[k];
    try {
      const motif = new RegExp(`-${numero}-(junior|expert)$`);
      for (const k of Object.keys(localStorage)) if (/^(quiz|sudoku|logique)-/.test(k) && motif.test(k)) localStorage.removeItem(k);
        if (/^(croises|finale)-/.test(k) && k.endsWith(`-${numero}`)) localStorage.removeItem(k);
      localStorage.removeItem(`crypto-${numero}`);
    } catch (e) {}
  }

  function rendre(conteneur, etat, outils) {
    const c = etat.contenu || {};
    if (etat.mecanique && !jeux[etat.mecanique]) {
      conteneur.replaceChildren(el("p", { class: "consigne", text: "Ce jeu vient d’être mis à jour : recharge la page pour y jouer." }),
        el("div", { class: "rangee centre" }, el("button", { class: "btn", type: "button", text: "Recharger", onclick: () => location.reload() })));
      return;
    }
    const f = jeux[etat.mecanique] || jeux.texte;
    conteneur.replaceChildren(...[f(c, etat, outils || {})].flat(3).filter(Boolean));
  }

  // Défi photo : la photo reçue posée sur la photo d’origine, en fondu ou en rideau avec un curseur, ou l’une sous l’autre.
  function comparateur(original, photo, nom) {
    let mode = "fondu";
    const dessus = el("img", { class: "cmp-dessus", src: photo, alt: `Photo de ${nom}` });
    const pile = el("div", { class: "cmp-pile" }, el("img", { class: "cmp-base", src: original, alt: "Photo d’origine" }), dessus);
    const curseur = el("input", { type: "range", min: "0", max: "100", value: "50", class: "cmp-curseur", "aria-label": "De la photo d’origine à la nouvelle photo" });
    const legende = el("div", { class: "cmp-legende" }, el("span", { text: "◀ Original" }), el("span", { text: `${nom} ▶` }));
    const colonne = el("div", { class: "cmp-colonne" },
      el("p", { class: "consigne", text: "Original" }), el("img", { src: original, alt: "" }),
      el("p", { class: "consigne", text: `Photo de ${nom}` }), el("img", { src: photo, alt: "" }));
    const modes = [["fondu", "Fondu"], ["rideau", "Rideau"], ["colonne", "L’une sous l’autre"]];
    const boutons = el("div", { class: "cmp-modes" }, modes.map(([k, t]) => el("button", { type: "button", "data-mode": k, text: t, onclick: () => { mode = k; appliquer(); } })));
    function appliquer() {
      const x = Number(curseur.value);
      dessus.style.opacity = mode === "fondu" ? String(x / 100) : "1";
      dessus.style.clipPath = mode === "rideau" ? `inset(0 ${100 - x}% 0 0)` : "none";
      const enColonne = mode === "colonne";
      for (const n of [pile, curseur, legende]) n.style.display = enColonne ? "none" : "";
      colonne.style.display = enColonne ? "" : "none";
      for (const b of boutons.children) b.classList.toggle("actif", b.dataset.mode === mode);
    }
    curseur.addEventListener("input", appliquer);
    appliquer();
    return el("div", { class: "comparateur" }, boutons, pile, curseur, legende, colonne);
  }

  window.Jeux = { rendre, el, saisieIntegree, oublier, code, comparateur, mecaniques: Object.keys(jeux) };
})();
