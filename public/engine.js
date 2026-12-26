// Règles du Ludo à la sénégalaise. Le même fichier sert au serveur (Node) et à la page.
//
// Plateau : 52 cases en boucle. Le joueur de couleur c part de la case c*13 et sa « porte »
// (l'entrée de son couloir) est la case c*13 - 2. Un couloir a 5 cases, puis la maison (k = 6).
//
// Un pion : { s: "base" | "piste" | "couloir" | "maison" | "jaap", p, l, k, by }
//   p = case de la piste ; l, k = couleur et case du couloir ; by = joueur qui le retient (jaap)
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Ludo = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const RULES = { des: 2, lokati: true, jaap: true, wiri: true, genat: true, barrage: true };

  const start = (c) => c * 13;
  const gate = (c) => (c * 13 + 50) % 52;
  const key = (q) => (q.s === "piste" ? "p" + q.p : q.s === "couloir" ? "c" + q.l + "-" + q.k : "");

  function cleanRules(o) {
    const r = { ...RULES };
    if (o && typeof o === "object") {
      if (o.des === 1 || o.des === 2) r.des = o.des;
      for (const k of ["lokati", "jaap", "wiri", "genat", "barrage"]) if (typeof o[k] === "boolean") r[k] = o[k];
    }
    return r;
  }

  // players : [{ name, bot, color? }], de 2 à 4. Sans couleur choisie, deux joueurs se mettent face à face.
  function create(rules, players, first = 0) {
    const colors = players.every((p) => p.color >= 0) ? players.map((p) => p.color) : players.length === 2 ? [0, 2] : [0, 1, 2, 3];
    return {
      rules: cleanRules(rules),
      players: players.map((p, i) => ({
        name: p.name, bot: !!p.bot, color: colors[i], rank: 0,
        pawns: [0, 1, 2, 3].map(() => ({ s: "base" })),
      })),
      turn: first % players.length, phase: "lancer", dice: [], left: [],
      sixes: 0, bonus: false, ranks: 0, seq: 0, ev: null,
    };
  }

  // Pions adverses sur une case, groupés par joueur.
  function enemiesAt(G, me, k) {
    const out = [];
    G.players.forEach((pl, j) => {
      if (j !== me) pl.pawns.forEach((q, i) => { if (key(q) === k) out.push([j, i]); });
    });
    return out;
  }
  const isBlock = (G, me, k) => {
    if (!G.rules.barrage) return false;
    const n = {};
    return enemiesAt(G, me, k).some(([j]) => (n[j] = (n[j] || 0) + 1) >= 2);
  };

  function moves(G) {
    if (G.phase !== "jouer") return [];
    const me = G.turn, P = G.players[me], c = P.color, R = G.rules, out = [];

    // Ajoute le coup si le chemin est libre. Un 6 passe par-dessus un barrage, mais ne s'y pose pas.
    const add = (i, v, t, path) => {
      const to = path[path.length - 1], k = to.s === "maison" ? "" : key(to);
      if (v !== 6 && path.slice(0, -1).some((q) => isBlock(G, me, key(q)))) return;
      let cap = [];
      if (k && to.s !== "base") {
        if (isBlock(G, me, k)) return;
        cap = enemiesAt(G, me, k);
        // Sans lokati, un pion est à l'abri sur sa propre case de départ.
        if (!R.lokati && cap.some(([j]) => to.s === "piste" && to.p === start(G.players[j].color))) return;
      }
      if (t === "lokati" && !cap.length) return;
      out.push({ i, v, t, path, cap });
    };

    for (const v of new Set(G.left)) {
      P.pawns.forEach((q, i) => {
        if (q.s === "base") {
          if (v === 6) add(i, v, "sortir", [{ s: "piste", p: start(c) }]);
        } else if (q.s === "jaap") {
          if (v === 6) add(i, v, "liberer", [{ s: "base" }]);
        } else if (q.s === "couloir") {
          const mine = q.l === c;
          if (q.k + v <= 6) {
            const path = [];
            for (let d = 1; d <= v; d++) path.push(q.k + d === 6 ? { s: "maison" } : { s: "couloir", l: q.l, k: q.k + d });
            if (mine) add(i, v, q.k + v === 6 ? "maison" : "avancer", path);
            else if (q.k + v < 6) add(i, v, "lokati", path);
          }
          // Un pion parti attraper chez un adversaire doit toujours pouvoir ressortir.
          if (v === 6 && (R.genat || !mine)) add(i, v, "genat", [{ s: "piste", p: gate(q.l) }]);
        } else if (q.s === "piste") {
          const track = [];
          for (let d = 1; d <= v; d++) track.push({ s: "piste", p: (q.p + d) % 52 });
          const enter = (l) => {
            const far = (gate(l) - q.p + 52) % 52;
            if (v <= far) return null;
            const path = track.slice(0, far);
            for (let k = 1; k <= v - far; k++) path.push(k === 6 ? { s: "maison" } : { s: "couloir", l, k });
            return path;
          };
          const home = enter(c);
          if (home) add(i, v, home[home.length - 1].s === "maison" ? "maison" : "entrer", home);
          if (!home || R.wiri) add(i, v, home ? "wiri" : "avancer", track);
          if (R.lokati) G.players.forEach((o, j) => {
            if (j === me) return;
            const path = enter(o.color);
            if (path && path[path.length - 1].s === "couloir") add(i, v, "lokati", path);
          });
        }
      });
    }
    return out;
  }

  function nextTurn(G) {
    const n = G.players.length;
    do G.turn = (G.turn + 1) % n; while (G.players[G.turn].rank);
    G.sixes = 0;
  }

  // Fin du lancer : on relance après un 6 ou une prise, sinon c'est au suivant.
  function endRoll(G) {
    const again = G.bonus && !G.players[G.turn].rank;
    G.phase = "lancer"; G.left = []; G.bonus = false;
    if (!again) nextTurn(G);
    G.ev.next = again ? "relance" : "suivant";
  }

  function roll(G, values) {
    if (G.phase !== "lancer") return false;
    G.dice = values.slice(0, G.rules.des);
    G.left = G.dice.slice();
    if (G.dice.includes(6)) G.sixes++; else G.sixes = 0;
    G.bonus = G.sixes > 0 && G.sixes < 3; // le troisième lancer avec un 6 ne fait plus rejouer
    G.phase = "jouer";
    G.ev = { t: "des", by: G.turn, dice: G.dice };
    G.seq++;
    if (!moves(G).length) { G.ev.none = true; endRoll(G); }
    return true;
  }

  function play(G, n) {
    const m = moves(G)[n];
    if (!m) return false;
    const me = G.turn, P = G.players[me];
    P.pawns[m.i] = { ...m.path[m.path.length - 1] };
    for (const [j, i] of m.cap) G.players[j].pawns[i] = G.rules.jaap ? { s: "jaap", by: me } : { s: "base" };
    if (m.cap.length) G.bonus = true;
    G.left.splice(G.left.indexOf(m.v), 1);
    G.ev = { t: "coup", by: me, i: m.i, v: m.v, k: m.t, path: m.path, cap: m.cap };
    G.seq++;
    if (P.pawns.every((q) => q.s === "maison")) {
      P.rank = ++G.ranks;
      G.ev.rank = P.rank;
      const rest = G.players.filter((p) => !p.rank);
      if (rest.length === 1) {
        rest[0].rank = ++G.ranks;
        G.phase = "fini"; G.left = [];
        return true;
      }
    }
    if (P.rank || !G.left.length || !moves(G).length) endRoll(G);
    return true;
  }

  // Cases parcourues depuis le départ (0 à 56), pour comparer les pions.
  const progress = (q, c) => q.s === "maison" ? 56 : q.s === "couloir" ? (q.l === c ? 50 + q.k : 30)
    : q.s === "piste" ? 50 - ((gate(c) - q.p + 52) % 52) : 0;

  // Nombre de pions adverses qui peuvent tomber sur cette case en un dé.
  function danger(G, me, q) {
    if (q.s === "couloir") return G.rules.lokati ? 0.25 : 0;
    if (q.s !== "piste") return 0;
    let n = 0;
    G.players.forEach((o, j) => {
      if (j === me) return;
      o.pawns.forEach((e) => {
        if (e.s === "piste") { const d = (q.p - e.p + 52) % 52; if (d >= 1 && d <= 6) n++; }
        else if (e.s === "base" && q.p === start(o.color)) n += 0.7;
      });
    });
    return n;
  }

  // Robot : note chaque coup et prend le meilleur.
  function bot(G) {
    const ms = moves(G), me = G.turn, P = G.players[me], c = P.color;
    let best = 0, top = -Infinity;
    ms.forEach((m, n) => {
      const from = P.pawns[m.i], to = m.path[m.path.length - 1];
      const with2 = (q, skip) => key(q) && P.pawns.some((o, i) => i !== skip && key(o) === key(q));
      let s = (progress(to, c) - progress(from, c)) * 0.3;
      for (const [j, i] of m.cap) s += 28 + progress(G.players[j].pawns[i], G.players[j].color) * 0.6;
      if (m.t === "sortir") s += 24;
      if (m.t === "liberer") s += 20;
      if (m.t === "maison") s += 26;
      if (m.t === "entrer") s += 14;
      if (m.t === "wiri" && !m.cap.length) s -= 25;
      if (m.t === "genat" && from.l === c && !m.cap.length) s -= 30;
      if (m.t === "genat" && from.l !== c) s += 12;
      const w = 6 + progress(to, c) * 0.35, w0 = 6 + progress(from, c) * 0.35;
      if (!(G.rules.barrage && with2(to, m.i))) s -= danger(G, me, to) * w; else s += 5;
      if (!(G.rules.barrage && with2(from, m.i))) s += danger(G, me, from) * w0; else s -= 3;
      if (s > top) { top = s; best = n; }
    });
    return best;
  }

  return { RULES, cleanRules, create, moves, roll, play, bot, start, gate, key };
});
