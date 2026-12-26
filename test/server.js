// Démarre le serveur et joue une partie en ligne complète à trois (deux personnes, un robot).
const assert = require("assert");
const { spawn } = require("child_process");
const PORT = 3987;
const srv = spawn(process.execPath, ["server.js"], { env: { ...process.env, PORT, BOT_MS: 1, AWAY_MS: 1, TURN_MS: 3000 }, stdio: ["ignore", "pipe", "inherit"] });
const Ludo = require("../public/engine.js");
const stop = setTimeout(() => { console.error("Trop long"); srv.kill(); process.exit(1); }, 120000);

function client(name) {
  const c = { key: name.toLowerCase().padEnd(14, "x"), waits: [], play: false };
  c.open = () => new Promise((ok) => {
    c.ws = new WebSocket(`ws://localhost:${PORT}/ws`);
    c.ws.onopen = ok;
    c.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      c.last = m; if (m.t === "etat") c.st = m;
      c.waits = c.waits.filter(([f, r]) => !(f(m) && (r(m), true)));
      const G = m.G;
      if (c.play && G && G.turn === m.you && G.phase !== "fini") setTimeout(() => {
        if (c.st !== m) return;
        c.send(G.phase === "lancer" ? { t: "des" } : { t: "coup", n: Ludo.bot(G), seq: G.seq });
      }, 55);
    };
  });
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.wait = (f) => new Promise((r) => c.waits.push([f, r]));
  return c;
}
srv.stdout.once("data", async () => {
  try {
    assert.equal(await (await fetch(`http://localhost:${PORT}/healthz`)).text(), "ok");
    assert.equal((await fetch(`http://localhost:${PORT}/..%2fserver.js`)).status, 403);
    const a = client("Samba"), b = client("Mohamed"), x = client("Intrus");
    await Promise.all([a.open(), b.open(), x.open()]);
    let w = a.wait((m) => m.t === "etat"); a.send({ t: "creer", name: "Samba", key: a.key, rules: { des: 2 } });
    const { code } = await w;
    w = a.wait((m) => m.seats?.length === 2); b.send({ t: "rejoindre", code: code.toLowerCase(), name: "Mohamed", key: b.key }); await w;
    b.send({ t: "lancerPartie" }); // pas l'hôte : ignoré
    w = b.wait((m) => m.seats?.length === 3); a.send({ t: "robot", n: 1 }); assert.equal((await w).G, null);
    assert(!JSON.stringify(b.st).includes(a.key), "les clés ne doivent pas fuiter");
    w = b.wait((m) => m.G); a.send({ t: "lancerPartie" }); await w;
    w = x.wait((m) => m.t === "erreur"); x.send({ t: "rejoindre", code, name: "Intrus", key: x.key }); await w;
    a.play = b.play = true;
    if (a.st.G.turn === a.st.you) a.send({ t: "des" });
    if (b.st.G.turn === b.st.you) b.send({ t: "des" });
    await a.wait((m) => m.G?.seq > 40);
    b.ws.close(); await a.wait((m) => m.t === "etat" && !m.seats[1].on);
    await b.open(); w = b.wait((m) => m.t === "etat"); b.send({ t: "rejoindre", code, key: b.key }); assert.equal((await w).you, 1);
    w = a.wait((m) => m.seats?.[1].bot); b.play = false; b.send({ t: "quitter" }); await w; // un robot prend sa place
    await a.wait((m) => m.G?.phase === "fini");
    w = a.wait((m) => m.t === "etat" && !m.G); a.send({ t: "salon" }); assert.equal((await w).seats.length, 2);
    console.log("Serveur : OK");
    clearTimeout(stop); srv.kill(); process.exit(0);
  } catch (e) { console.error(e); srv.kill(); process.exit(1); }
});
