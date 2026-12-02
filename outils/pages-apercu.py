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
}

source = (RACINE / "index.html").read_text(encoding="utf-8")
for dossier, titre in PAGES.items():
    page = source.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <base href="../">', 1)
    page = re.sub(r"<title>[^<]*</title>", f"<title>{titre}</title>", page, count=1)
    page = re.sub(r'(<meta property="og:title" content=")[^"]*(">)', rf"\g<1>{titre}\g<2>", page, count=1)
    page = page.replace("<!doctype html>", f"<!doctype html>\n<!-- Copie générée par outils/pages-apercu.py : ne pas modifier à la main. -->", 1)
    (RACINE / dossier).mkdir(exist_ok=True)
    (RACINE / dossier / "index.html").write_text(page, encoding="utf-8")
    print(f"{dossier}/index.html : {titre}")
