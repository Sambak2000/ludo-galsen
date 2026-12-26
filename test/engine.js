// Vérifie les règles, puis joue des milliers de parties entre robots.
const assert = require("assert");
const L = require("../public/engine.js");
const g = (rules, n = 2) => L.create(rules, Array.from({ length: n }, (_, i) => ({ name: "J" + i, bot: true })));
const at = (p) => ({ s: "piste", p });
const lane = (l, k) => ({ s: "couloir", l, k });
const kinds = (G) => L.moves(G).map((m) => m.t).sort();
const only = (G, me, q) => { G.players[me].pawns = [q, { s: "maison" }, { s: "maison" }, { s: "maison" }]; };
let G;

// Sortie avec un 6 seulement
G = g({ des: 1 }); L.roll(G, [5]); assert.equal(G.turn, 1); assert(G.ev.none);
G = g({ des: 1 }); L.roll(G, [6]); assert.equal(kinds(G)[0], "sortir"); L.play(G, 0);
assert.equal(G.players[0].pawns[0].p, 0); assert.equal(G.turn, 0); assert.equal(G.phase, "lancer");

// Prise + jaap : le pion est retenu, un 6 le libère ; la prise fait rejouer
G = g({ des: 1 }); only(G, 0, at(3)); G.players[1].pawns[0] = at(7); L.roll(G, [4]); L.play(G, 0);
assert.deepEqual(G.players[1].pawns[0], { s: "jaap", by: 0 }); assert.equal(G.turn, 0);
G.turn = 1; only(G, 1, { s: "jaap", by: 0 }); L.roll(G, [6]); assert.deepEqual(kinds(G), ["liberer"]);
L.play(G, 0); assert.equal(G.players[1].pawns[0].s, "base");
G = g({ des: 1, jaap: false }); only(G, 0, at(3)); G.players[1].pawns[0] = at(7); L.roll(G, [4]); L.play(G, 0);
assert.equal(G.players[1].pawns[0].s, "base");

// Wiri : devant sa porte, on rentre ou on refait un tour
G = g({ des: 1 }); only(G, 0, at(49)); L.roll(G, [3]); assert.deepEqual(kinds(G), ["entrer", "wiri"]);
G = g({ des: 1, wiri: false }); only(G, 0, at(49)); L.roll(G, [3]); assert.deepEqual(kinds(G), ["entrer"]);
G = g({ des: 1, wiri: false }); only(G, 0, at(50)); L.roll(G, [6]); assert.deepEqual(kinds(G), ["maison"]);

// Lokati : on attrape dans le couloir adverse et sur la case de départ
G = g({ des: 1 }); only(G, 0, at(23)); G.players[1].pawns[0] = lane(2, 2); L.roll(G, [3]);
assert.deepEqual(kinds(G), ["avancer", "lokati"]); L.play(G, L.moves(G).findIndex((m) => m.t === "lokati"));
assert.equal(G.players[1].pawns[0].s, "jaap"); L.roll(G, [6]); assert.deepEqual(kinds(G), ["genat"]);
G = g({ des: 1, lokati: false }); only(G, 0, at(23)); G.players[1].pawns[0] = lane(2, 2); L.roll(G, [3]); assert.deepEqual(kinds(G), ["avancer"]);
G = g({ des: 1, lokati: false }); only(G, 0, at(23)); G.players[1].pawns[0] = at(26); L.roll(G, [3]); assert(G.ev.none);
G = g({ des: 1 }); only(G, 0, at(23)); G.players[1].pawns[0] = at(26); L.roll(G, [3]); assert.equal(L.moves(G)[0].cap.length, 1);

// Barrage : on ne passe pas, sauf avec un 6 ; on ne s'y pose jamais
const wall = (p, r) => { const G = g({ des: 1, ...r }); only(G, 0, at(2)); G.players[1].pawns[0] = at(p); G.players[1].pawns[1] = at(p); return G; };
G = wall(4); L.roll(G, [4]); assert(G.ev.none);
G = wall(4); L.roll(G, [6]); assert.equal(L.moves(G).length, 1);
G = wall(8); L.roll(G, [6]); assert(G.ev.none);
G = wall(4, { barrage: false }); L.roll(G, [4]); assert.equal(L.moves(G).length, 1);

// Genat : un 6 fait ressortir du couloir ; arrivée au compte exact
G = g({ des: 1 }); only(G, 0, lane(0, 3)); L.roll(G, [6]); assert.deepEqual(kinds(G), ["genat"]); L.play(G, 0); assert.equal(G.players[0].pawns[0].p, 50);
G = g({ des: 1 }); only(G, 0, lane(0, 3)); L.roll(G, [4]); assert(G.ev.none);
G = g({ des: 1 }); only(G, 0, lane(0, 3)); L.roll(G, [3]); L.play(G, 0); assert.equal(G.phase, "fini");

// Deux dés : chaque dé se joue séparément ; trois lancers avec un 6 : on passe la main
G = g({}); L.roll(G, [6, 3]); L.play(G, 0); assert.deepEqual(G.left, [3]); L.play(G, 0); assert.equal(G.players[0].pawns[0].p, 3); assert.equal(G.phase, "lancer"); assert.equal(G.turn, 0);
G = g({ des: 1 }); for (let i = 0; i < 3; i++) { assert.equal(G.turn, 0); L.roll(G, [6]); L.play(G, 0); } assert.equal(G.turn, 1);

// Parties complètes entre robots, avec toutes les combinaisons de règles
const d = () => 1 + Math.floor(Math.random() * 6);
const stats = {};
for (let n = 0; n < 1920; n++) {
  const b = (k) => !!(n & (1 << k));
  G = g({ des: b(5) ? 2 : 1, lokati: b(0), jaap: b(1), wiri: b(2), genat: b(3), barrage: b(4) }, 2 + (n % 3));
  let k = 0;
  while (G.phase !== "fini" && k++ < 30000) {
    if (G.phase === "lancer") L.roll(G, [d(), d()]);
    else { const m = L.moves(G); assert(m.length); L.play(G, n % 7 ? L.bot(G) : Math.floor(Math.random() * m.length)); }
  }
  assert.equal(G.phase, "fini", "partie " + n + " sans fin");
  if (n % 7) { const s = (stats[G.players.length + "j" + G.rules.des + "d"] ||= []); s.push(k); }
}
for (const s in stats) console.log(s, "actions moyennes", Math.round(stats[s].reduce((a, b) => a + b) / stats[s].length));
console.log("Règles : OK");
