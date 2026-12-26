// Serveur du Ludo Galsen : sert la page (public/) et arbitre les parties en ligne via WebSocket (/ws).
// Les dés sont lancés ici : personne ne peut tricher depuis son téléphone.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { randomInt } = require("crypto");
const { attachWebSocketServer } = require("./websocket");
const Ludo = require("./public/engine.js");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const TURN_MS = +process.env.TURN_MS || 30000;  // temps pour jouer ; ensuite le robot joue à ta place
const AWAY_MS = +process.env.AWAY_MS || 4000;   // idem pour un joueur absent ou déconnecté
const BOT_MS = +process.env.BOT_MS || 1300;
const ROOM_TTL_MS = 30 * 60 * 1000;             // une partie sans personne est supprimée après 30 min
const MAX_ROOMS = 500;
const LETTERS = "ABCDEFGHJKLMNPRSTUVWXYZ";
const BOTS = ["Fatou", "Modou", "Awa", "Ibou"];
const EMOTES = 6;

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png" };

const server = http.createServer((req, res) => {
  let name;
  try { name = decodeURIComponent(new URL(req.url, "http://localhost").pathname); } catch { res.writeHead(400); return res.end(); }
  if (name === "/healthz") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("ok"); }
  const file = path.normalize(path.join(PUBLIC_DIR, name === "/" ? "index.html" : name));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }); return res.end("Page introuvable"); }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-cache", "x-content-type-options": "nosniff" });
    res.end(data);
  });
});

/* ---------- Parties ---------- */
// code -> { code, rules, seats: [{ key, name, bot, ws, away }], G, timer, dl, empty }
const rooms = new Map();
const wss = attachWebSocketServer(server, { path: "/ws", maxPayload: 4096 });
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const fail = (ws, message) => send(ws, { t: "erreur", message });
const cleanName = (s) => (typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 14) : "") || "Joueur";
const hostOf = (r) => r.seats.findIndex((s) => !s.bot && s.ws);

function push(r) {
  const base = {
    t: "etat", code: r.code, rules: r.rules, host: hostOf(r), G: r.G, dl: r.dl, now: Date.now(),
    seats: r.seats.map((s) => ({ name: s.name, bot: !!s.bot, on: !!s.ws })),
  };
  r.seats.forEach((s, you) => { if (s.ws) send(s.ws, { ...base, you }); });
}

// Fait avancer la partie d'une action (lancer ou coup).
function auto(r) {
  const G = r.G;
  if (G.phase === "lancer") Ludo.roll(G, [randomInt(1, 7), randomInt(1, 7)]);
  else Ludo.play(G, Ludo.bot(G));
}

function schedule(r) {
  clearTimeout(r.timer);
  r.dl = 0;
  if (!r.G || r.G.phase === "fini" || hostOf(r) < 0) return;
  const s = r.seats[r.G.turn];
  const slow = r.G.ev && r.G.ev.none ? 1100 : 0; // laisse voir un lancer sans coup possible
  const wait = (s.bot ? BOT_MS : !s.ws || s.away ? AWAY_MS : TURN_MS) + slow;
  if (!s.bot) r.dl = Date.now() + wait;
  r.timer = setTimeout(() => {
    if (!s.bot) s.away = true;
    auto(r); schedule(r); push(r);
  }, wait);
}
const update = (r) => { schedule(r); push(r); };

function detach(ws) {
  const r = rooms.get(ws.code);
  ws.code = null;
  const s = r && r.seats.find((x) => x.ws === ws);
  if (!s) return;
  s.ws = null;
  if (hostOf(r) < 0) { r.empty = Date.now(); clearTimeout(r.timer); r.dl = 0; }
  else if (r.G && r.G.turn === r.seats.indexOf(s)) update(r);
  else push(r);
}

const ACTIONS = {
  creer(ws, m) {
    if (rooms.size >= MAX_ROOMS) return fail(ws, "Trop de parties ouvertes, réessaie plus tard.");
    let code;
    do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(""); while (rooms.has(code));
    rooms.set(code, { code, rules: Ludo.cleanRules(m.rules), seats: [], G: null, dl: 0 });
    ACTIONS.rejoindre(ws, { ...m, code });
  },
  rejoindre(ws, m) {
    const r = rooms.get(String(m.code || "").toUpperCase());
    if (!r) return fail(ws, "Aucune partie avec ce code.");
    if (typeof m.key !== "string" || !/^[a-z0-9]{12,40}$/.test(m.key)) return fail(ws, "Identifiant invalide.");
    detach(ws);
    let s = r.seats.find((x) => x.key === m.key);
    if (!s) {
      if (r.G) return fail(ws, "La partie a déjà commencé.");
      if (r.seats.length >= 4) return fail(ws, "La partie est complète.");
      s = { key: m.key, name: cleanName(m.name) };
      r.seats.push(s);
    } else if (s.ws) { s.ws.code = null; fail(s.ws, "Partie ouverte dans un autre onglet."); s.ws.close(); }
    s.ws = ws; s.away = false; ws.code = r.code; r.empty = 0;
    if (r.G) update(r); else push(r);
  },
};
const HOST = {
  regles(r, s, m) { if (!r.G) r.rules = Ludo.cleanRules(m.rules); push(r); },
  robot(r, s, m) {
    if (r.G) return;
    if (m.n > 0 && r.seats.length < 4) r.seats.push({ bot: true, name: BOTS.find((b) => !r.seats.some((x) => x.name === b)) });
    if (m.n < 0) { const i = r.seats.findLastIndex((x) => x.bot); if (i >= 0) r.seats.splice(i, 1); }
    push(r);
  },
  lancerPartie(r) {
    if (r.G) return;
    r.seats = r.seats.filter((s) => s.bot || s.ws);
    if (r.seats.length < 2) return push(r);
    r.G = Ludo.create(r.rules, r.seats, randomInt(r.seats.length));
    update(r);
  },
  salon(r) {
    if (!r.G || r.G.phase !== "fini") return;
    r.G = null;
    r.seats = r.seats.filter((s) => s.ws || (s.bot && !s.key));
    update(r);
  },
};
const PLAYER = {
  des(r, s, m) {
    const G = r.G;
    if (!G || r.seats[G.turn] !== s || G.phase !== "lancer") return;
    s.away = false; auto(r); update(r);
  },
  coup(r, s, m) {
    const G = r.G;
    // seq évite d'appliquer un coup choisi sur un plateau qui a changé entre-temps.
    if (!G || r.seats[G.turn] !== s || m.seq !== G.seq || !Number.isInteger(m.n)) return;
    s.away = false;
    if (Ludo.play(G, m.n)) update(r);
  },
  dire(r, s, m) {
    if (!Number.isInteger(m.n) || m.n < 0 || m.n >= EMOTES) return;
    const by = r.seats.indexOf(s);
    for (const x of r.seats) if (x.ws) send(x.ws, { t: "dire", by, n: m.n });
  },
  quitter(r, s) {
    const ws = s.ws;
    s.ws = null; ws.code = null;
    if (r.G) s.bot = true; else r.seats.splice(r.seats.indexOf(s), 1);
    if (r.G) r.G.players[r.seats.indexOf(s)].bot = true;
    s.key = r.G ? "parti" : s.key;
    if (hostOf(r) < 0) { clearTimeout(r.timer); r.dl = 0; r.empty = Date.now(); if (!r.seats.some((x) => !x.bot)) rooms.delete(r.code); }
    else update(r);
  },
};

wss.on("connection", (ws) => {
  ws.alive = true; ws.tokens = 40;
  ws.on("pong", () => { ws.alive = true; });
  ws.on("close", () => detach(ws));
  ws.on("message", (raw) => {
    if (--ws.tokens < 0) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== "object" || typeof m.t !== "string") return;
    if (Object.hasOwn(ACTIONS, m.t)) return ACTIONS[m.t](ws, m);
    const r = rooms.get(ws.code), s = r && r.seats.find((x) => x.ws === ws);
    if (!s) return;
    if (Object.hasOwn(PLAYER, m.t)) PLAYER[m.t](r, s, m);
    else if (Object.hasOwn(HOST, m.t) && r.seats[hostOf(r)] === s) HOST[m.t](r, s, m);
  });
});

setInterval(() => { for (const ws of wss.clients) ws.tokens = Math.min(40, ws.tokens + 10); }, 1000).unref();
setInterval(() => {
  for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
}, 25000).unref();
setInterval(() => {
  for (const [code, r] of rooms) if (r.empty && Date.now() - r.empty > ROOM_TTL_MS) { clearTimeout(r.timer); rooms.delete(code); }
}, 60000).unref();

server.listen(PORT, () => console.log(`Ludo Galsen : http://localhost:${PORT}`));
