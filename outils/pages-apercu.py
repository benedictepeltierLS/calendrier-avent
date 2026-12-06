#!/usr/bin/env python3
"""Recrée les pages d'entrée propres à chaque calendrier (ex. chalendrier/index.html).

Quand on envoie un lien (Messages, WhatsApp…), l'aperçu lit le titre et l'image du HTML,
sans exécuter le JavaScript. Chaque calendrier a donc son dossier, copie de index.html
avec son titre et <base href="../"> pour charger les mêmes fichiers.
L'identifiant du calendrier reste dans le lien (?c=…), jamais dans ce dépôt public.

À relancer après chaque modification de index.html : python3 outils/pages-apercu.py
"""
import pathlib, re

RACINE = pathlib.Path(__file__).resolve().parent.parent
PAGES = {
    "mysteres": "Les Mystères de l’Avent",
    "chalendrier": "Le Calendar-love",  # ancien nom, lien déjà envoyé à Gilles
    "calendar-love": "Le Calendar-love",
    "best-sister": "My best sister",
    "helene": "L’Avent enchanté d’Hélène",
}
# Nom court sous l'icône du raccourci (12 caractères au plus), et couleur de lancement si elle diffère.
RACCOURCI = {
    "mysteres": {"nom": "Mystères"},
    "chalendrier": {"nom": "Calendar ♥"},
    "calendar-love": {"nom": "Calendar ♥"},
    "best-sister": {"nom": "Best sister"},
    "helene": {"nom": "Hélène ♥", "icone-64": "img/coeur-noel/icone-64.png", "icone-180": "img/coeur-noel/icone-180.png",
               "icone-512": "img/coeur-noel/icone-512.png"},
}

source = (RACINE / "index.html").read_text(encoding="utf-8")
for dossier, titre in PAGES.items():
    page = source.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <base href="../">', 1)
    page = re.sub(r"<title>[^<]*</title>", f"<title>{titre}</title>", page, count=1)
    page = re.sub(r'(<meta property="og:title" content=")[^"]*(">)', rf"\g<1>{titre}\g<2>", page, count=1)
    for cle, valeur in RACCOURCI.get(dossier, {}).items():
        assert cle != "nom" or len(valeur) <= 12, f"{dossier} : nom court trop long"
        page = re.sub(rf'(<meta name="raccourci-{cle}" content=")[^"]*(">)', rf"\g<1>{valeur}\g<2>", page, count=1)
        if cle == "nom":
            page = re.sub(r'(<meta name="apple-mobile-web-app-title" content=")[^"]*(">)', rf"\g<1>{valeur}\g<2>", page, count=1)
    icones = RACCOURCI.get(dossier, {})
    if "icone-64" in icones:  # icône propre au calendrier : onglet, écran d'accueil iPhone, aperçu des liens
        page = page.replace('<link rel="icon" href="icone-64.png"', f'<link rel="icon" href="{icones["icone-64"]}"', 1)
        page = page.replace('<link rel="apple-touch-icon" href="icone-180.png"', f'<link rel="apple-touch-icon" href="{icones["icone-180"]}"', 1)
        page = page.replace('calendrier-avent/icone-512.png"', f'calendrier-avent/{icones["icone-512"]}"', 1)
    page = page.replace("<!doctype html>", f"<!doctype html>\n<!-- Copie générée par outils/pages-apercu.py : ne pas modifier à la main. -->", 1)
    (RACINE / dossier).mkdir(exist_ok=True)
    (RACINE / dossier / "index.html").write_text(page, encoding="utf-8")
    print(f"{dossier}/index.html : {titre}")
