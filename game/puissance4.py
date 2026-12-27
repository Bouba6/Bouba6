"""Puissance 4 jouable dans le README : les visiteurs contre Gaïndé (le bot).

  python3 game/puissance4.py init    dessine le plateau à partir de etat.json
  python3 game/puissance4.py jouer   joue les tickets ouverts, écrit les réponses
  python3 game/puissance4.py repondre  répond aux tickets et les ferme

Aucune dépendance : Python 3 et, pour jouer/repondre, la commande gh.
"""
import json
import os
import random
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlencode

RACINE = Path(__file__).resolve().parent.parent
ETAT = RACINE / "game" / "etat.json"
PLATEAU = RACINE / "game" / "plateau"
README = RACINE / "README.md"
DEPOT = os.environ.get("GITHUB_REPOSITORY", "Bouba6/Bouba6")
REPONSES = Path(os.environ.get("RUNNER_TEMP", "/tmp")) / "reponses.json"

COLS, LIGNES = 7, 6
VISITEUR, BOT = 0, 1
PROFONDEUR = 4  # plus haut = Gaïndé plus fort
DEBUT, FIN = "<!-- PUISSANCE4:DEBUT -->", "<!-- PUISSANCE4:FIN -->"
TITRE = re.compile(r"^connect4: column ([1-7])$", re.I)
LOGIN = re.compile(r"^[A-Za-z0-9-]{1,39}$")

# Tous les alignements possibles de 4 cases (colonne, ligne)
ALIGNEMENTS = [
    [(c + dc * i, l + dl * i) for i in range(4)]
    for c in range(COLS) for l in range(LIGNES)
    for dc, dl in ((1, 0), (0, 1), (1, 1), (1, -1))
    if 0 <= c + 3 * dc < COLS and 0 <= l + 3 * dl < LIGNES
]


# ---------- règles ----------
def grille(coups):
    """Colonnes de jetons, de bas en haut. Le visiteur commence toujours."""
    g = [[] for _ in range(COLS)]
    for i, c in enumerate(coups):
        g[c].append(i % 2)
    return g


def case(g, c, l):
    return g[c][l] if l < len(g[c]) else None


def gagnantes(g):
    """Toutes les cases qui font partie d'un alignement gagnant."""
    cases = set()
    for a in ALIGNEMENTS:
        v = {case(g, c, l) for c, l in a}
        if len(v) == 1 and None not in v:
            cases.update(a)
    return cases


def resultat(coups):
    """None si la partie continue, sinon 'visiteurs', 'bot' ou 'nul'."""
    if gagnantes(grille(coups)):
        return "bot" if len(coups) % 2 == 0 else "visiteurs"
    return "nul" if len(coups) == COLS * LIGNES else None


# ---------- Gaïndé ----------
def gagne_ici(g, c):
    """Le dernier jeton de la colonne c termine-t-il un alignement ?"""
    l = len(g[c]) - 1
    j = g[c][l]
    for dc, dl in ((1, 0), (0, 1), (1, 1), (1, -1)):
        n = 1
        for s in (1, -1):
            x, y = c + s * dc, l + s * dl
            while 0 <= x < COLS and 0 <= y < LIGNES and case(g, x, y) == j:
                n += 1
                x, y = x + s * dc, y + s * dl
        if n >= 4:
            return True
    return False


def evaluer(g, joueur):
    score = 0
    for a in ALIGNEMENTS:
        v = [case(g, c, l) for c, l in a]
        moi, lui = v.count(joueur), v.count(1 - joueur)
        if not lui:
            score += (0, 1, 4, 16)[moi]
        elif not moi:
            score -= (0, 1, 4, 16)[lui]
    return score


def negamax(g, joueur, prof, alpha, beta):
    if all(len(col) == LIGNES for col in g):
        return 0
    if prof == 0:
        return evaluer(g, joueur)
    for c in (3, 2, 4, 1, 5, 0, 6):
        if len(g[c]) == LIGNES:
            continue
        g[c].append(joueur)
        s = 10000 + prof if gagne_ici(g, c) else -negamax(g, 1 - joueur, prof - 1, -beta, -alpha)
        g[c].pop()
        alpha = max(alpha, s)
        if alpha >= beta:
            break
    return alpha


def choisir(coups, prof=PROFONDEUR):
    g, joueur, notes = grille(coups), len(coups) % 2, {}
    for c in range(COLS):
        if len(g[c]) < LIGNES:
            g[c].append(joueur)
            notes[c] = (10000 + prof if gagne_ici(g, c)
                        else -negamax(g, 1 - joueur, prof - 1, -10**6, 10**6))
            g[c].pop()
    top = max(notes.values())
    # Un peu de hasard entre coups équivalents : les parties ne se répètent pas.
    return random.choice([c for c, s in notes.items() if s >= top - 2])


# ---------- déroulement ----------
def jouer(etat, col, login):
    """Joue un coup de visiteur (+ la réponse du bot). Renvoie le message."""
    if etat["resultat"]:
        etat.update(partie=etat["partie"] + 1, coups=[], resultat=None, journal=[])
    coups = etat["coups"]
    if coups.count(col) == LIGNES:
        return f"Column {col + 1} is already full. Pick another one! 🙂"

    j = etat["joueurs"].setdefault(login, {"coups": 0, "victoires": 0})
    j["coups"] += 1
    coups.append(col)
    etat["journal"].append([login, col])
    etat["resultat"] = resultat(coups)
    if etat["resultat"] == "visiteurs":
        etat["score"]["visiteurs"] += 1
        j["victoires"] += 1
        return f"🏆 **CONNECT FOUR!** Well done @{login}, you just beat Gaïndé!"

    rep = choisir(coups)
    coups.append(rep)
    etat["journal"].append([None, rep])
    etat["resultat"] = resultat(coups)
    if etat["resultat"] == "bot":
        etat["score"]["bot"] += 1
        return f"🦁 Gaïndé plays column {rep + 1} and connects four… Ready for a rematch?"
    if etat["resultat"] == "nul":
        etat["score"]["nuls"] += 1
        return "🤝 The board is full: it's a draw!"
    return f"🟡 Column {col + 1}, nice move! 🦁 Gaïndé answers with column {rep + 1}. Your turn (or a friend's)!"


# ---------- dessin ----------
L, H, BORD = 100, 700, 18  # largeur d'une colonne, hauteur totale, marge


def svg_colonne(c, coups, fini):
    g = grille(coups)
    gagne = gagnantes(g)
    cy = lambda l: 640 - l * 100  # centre de la case
    x0 = {0: BORD}.get(c, 0)  # marges extérieures gauche et droite
    l_tot = L + (BORD if c in (0, COLS - 1) else 0)
    cx = x0 + L / 2
    # Les deux derniers jetons tombent : le visiteur, puis Gaïndé.
    dernier = len(coups) - 1
    chute = {}
    haut = [0] * COLS
    for i, col in enumerate(coups):
        if col == c and i >= dernier - 1:
            chute[haut[col]] = 0.2 if i % 2 == 0 else 1.1
        haut[col] += 1

    jetons = []
    for l, j in enumerate(g[c]):
        style = f'class="chute" style="--d:{-(cy(l) - 20)}px;animation-delay:{chute[l]}s"' if l in chute else ""
        lueur = ('<circle class="win" r="35" fill="none" stroke="#fff" stroke-width="7"/>'
                 if (c, l) in gagne else "")
        jetons.append(
            f'<g transform="translate({cx:g} {cy(l)})"><g {style}>'
            f'<circle r="42" fill="url(#j{j})"/>'
            f'<circle r="28" fill="none" stroke="{("#b98500", "#7d0c1c")[j]}" stroke-opacity=".55" stroke-width="4"/>'
            f'{lueur}</g></g>')

    trous = "".join(f'<circle cx="{cx:g}" cy="{cy(l)}" r="39" fill="#000"/>' for l in range(LIGNES))
    bagues = "".join(f'<circle cx="{cx:g}" cy="{cy(l)}" r="40.5" fill="none" stroke="#00582d" stroke-width="4"/>'
                     for l in range(LIGNES))
    # Cadre arrondi uniquement sur les bords extérieurs du plateau
    if c == 0:
        cadre = f"M{l_tot} 86H24Q0 86 0 110V676Q0 700 24 700H{l_tot}Z"
    elif c == COLS - 1:
        cadre = f"M0 86H{l_tot - 24}Q{l_tot} 86 {l_tot} 110V676Q{l_tot} 700 {l_tot - 24} 700H0Z"
    else:
        cadre = f"M0 86H{l_tot}V700H0Z"
    ouverte = fini or len(g[c]) < LIGNES
    bouton = (
        f'<g class="fleche" style="animation-delay:{c * .12:.2f}s">'
        f'<circle cx="{cx:g}" cy="36" r="25" fill="{"#fdc500" if ouverte else "#8b949e"}"/>'
        f'<text x="{cx:g}" y="46" text-anchor="middle" font-family="Verdana,Arial,sans-serif" '
        f'font-size="28" font-weight="700" fill="#1b1f24">{c + 1 if ouverte else "×"}</text>'
        + (f'<path d="M{cx - 9:g} 66h18l-9 11z" fill="#fdc500"/>' if ouverte else "") + "</g>")
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {l_tot} {H}" width="{l_tot}" height="{H}">
<style>
.chute{{animation:chute .75s cubic-bezier(.5,0,.9,.6) both}}
.fleche{{animation:saut 1.8s ease-in-out infinite}}
.win{{animation:win .8s 2s ease-in-out infinite alternate both}}
@keyframes chute{{0%{{transform:translateY(var(--d))}}62%{{transform:none}}78%{{transform:translateY(-26px)}}100%{{transform:none}}}}
@keyframes saut{{50%{{transform:translateY(5px)}}}}
@keyframes win{{from{{opacity:0}}to{{opacity:1}}}}
@media(prefers-reduced-motion:reduce){{.chute,.fleche,.win{{animation:none}}}}
</style>
<defs>
<radialGradient id="j0" cx=".35" cy=".3" r=".8"><stop stop-color="#ffe680"/><stop offset="1" stop-color="#f5b301"/></radialGradient>
<radialGradient id="j1" cx=".35" cy=".3" r=".8"><stop stop-color="#ff6b78"/><stop offset="1" stop-color="#c8102e"/></radialGradient>
<mask id="m"><path d="{cadre}" fill="#fff"/>{trous}</mask>
<clipPath id="k"><path d="{cadre}"/></clipPath>
</defs>
<path d="{cadre}" fill="#0b2a1a"/>
<g clip-path="url(#k)">{"".join(jetons)}</g>
<path d="{cadre}" fill="#00853f" mask="url(#m)"/>
{bagues}
{bouton}
</svg>
'''


def lien(c):
    q = urlencode({
        "title": f"connect4: column {c + 1}",
        "body": "Just click the green button to confirm your move. "
                "Please keep the title as it is! The board updates in about 30 seconds.",
    })
    return f"https://github.com/{DEPOT}/issues/new?{q}"


def section(etat):
    coups, res, score = etat["coups"], etat["resultat"], etat["score"]
    statut = {
        None: "**Your turn!** You play 🟡, Gaïndé plays 🔴.",
        "visiteurs": "🏆 **The visitors won!** Click a column to start a new game.",
        "bot": "🦁 **Gaïndé won…** Click a column for a rematch!",
        "nul": "🤝 **It's a draw!** Click a column to start a new game.",
    }[res]
    # Largeurs en % proportionnelles aux colonnes : le plateau suit la taille de l'écran.
    total = COLS * L + 2 * BORD
    images = "".join(
        f'<a href="{lien(c).replace("&", "&amp;")}"><img src="game/plateau/{nom(etat, c)}" '
        f'width="{(L + (BORD if c in (0, COLS - 1) else 0)) / total * 76:.3f}%" '
        f'alt="Play column {c + 1}"></a>' for c in range(COLS))
    out = [
        DEBUT, "## Connect Four: beat Gaïndé!", "",
        "A live game shared by everyone who visits this page. "
        "Connect four discs before Gaïndé, the lion, does!", "", statut, "",
        f'<p align="center">{images}</p>', "",
        "**How to play:** click a column, submit the issue that opens, "
        "then reload this page after about 30 seconds.", "",
        "| 🟡 Visitors | 🔴 Gaïndé | 🤝 Draws | Game |", "|:-:|:-:|:-:|:-:|",
        f'| **{score["visiteurs"]}** | **{score["bot"]}** | {score["nuls"]} | #{etat["partie"]} |', "",
    ]
    top = sorted(etat["joueurs"].items(), key=lambda x: (-x[1]["victoires"], -x[1]["coups"], x[0]))[:5]
    if top:
        out += ["<details><summary>🏅 Top players and latest moves</summary>", "",
                "| Player | Wins | Moves |", "|:--|:-:|:-:|"]
        out += [f'| [{n}](https://github.com/{n}) | {s["victoires"]} | {s["coups"]} |' for n, s in top]
        out += [""]
        for login, col in reversed(etat["journal"][-6:]):
            out.append(f'- {"🟡 " + login if login else "🔴 Gaïndé"} → column {col + 1}')
        out += ["", "</details>", ""]
    return "\n".join(out + [FIN])


def nom(etat, c):
    # Nom unique à chaque coup : GitHub garde les images en cache.
    return f'p{etat["partie"]}-{len(etat["coups"])}-c{c + 1}.svg'


def dessiner(etat):
    PLATEAU.mkdir(parents=True, exist_ok=True)
    for f in PLATEAU.glob("p*-c*.svg"):
        f.unlink()
    for c in range(COLS):
        (PLATEAU / nom(etat, c)).write_text(
            svg_colonne(c, etat["coups"], bool(etat["resultat"])), encoding="utf-8")
    texte = README.read_text(encoding="utf-8")
    if DEBUT not in texte or FIN not in texte:
        sys.exit("Repères PUISSANCE4 introuvables dans README.md")
    avant, reste = texte.split(DEBUT, 1)
    README.write_text(avant + section(etat) + reste.split(FIN, 1)[1], encoding="utf-8")


# ---------- tickets GitHub ----------
def gh(*args):
    return subprocess.run(["gh", *args, "--repo", DEPOT], check=True,
                          capture_output=True, text=True).stdout


def traiter(etat, tickets):
    reponses = []
    for t in sorted(tickets, key=lambda t: t["number"]):
        if not t["title"].lower().startswith("connect4"):
            continue
        n, login = t["number"], t["author"]["login"]
        m = TITRE.match(t["title"].strip())
        if n in etat["traites"]:
            msg = "This move has already been played. 👍"
        elif not m or not LOGIN.match(login):
            msg = "I didn't understand that move. Click a column on the board and keep the title as it is."
        else:
            msg = jouer(etat, int(m[1]) - 1, login)
            etat["traites"] = (etat["traites"] + [n])[-200:]
        reponses.append([n, f"{msg}\n\n[↩️ Back to the board](https://github.com/{DEPOT.split('/')[0]})"])
    return reponses


def main():
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action == "repondre":
        for n, msg in json.loads(REPONSES.read_text(encoding="utf-8")):
            gh("issue", "close", str(n), "--comment", msg)
        return
    etat = json.loads(ETAT.read_text(encoding="utf-8"))
    if action == "jouer":
        # On lit tous les tickets ouverts : aucun coup n'est perdu si plusieurs arrivent ensemble.
        tickets = json.loads(gh("issue", "list", "--state", "open", "--limit", "200",
                                "--json", "number,title,author"))
        REPONSES.write_text(json.dumps(traiter(etat, tickets)), encoding="utf-8")
    elif action != "init":
        sys.exit(__doc__)
    ETAT.write_text(json.dumps(etat, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    dessiner(etat)


if __name__ == "__main__":
    main()
