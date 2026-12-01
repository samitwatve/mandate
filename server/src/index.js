/* Mandate game server.
   One GameRoom (a Durable Object) per game: it stores the lobby and the game state, checks every
   move with the same rules the app uses (../../rules.js), hides the deck order and shuffle seed,
   and pushes fresh views to connected devices over WebSockets. Games wait indefinitely between
   moves, so play can be asynchronous. */
import { DurableObject } from "cloudflare:workers";
import { newGame, apply, has, peekChoice, forfeit, resign, drawVote } from "../../rules.js";
import { makeVapidKeys, sendPush, okEndpoint } from "./push.js";

const ORIGINS = ["https://samitwatve.github.io", "http://localhost:8766"];
const MAX_SEATS = 4, NAME_MAX = 16;
const APP_URL = "https://samitwatve.github.io/mandate/";
/* one special room keeps the server's push signing keys; it is never a game */
const KEYROOM = "__vapid";

const corsHeaders = req => {
  const o = req.headers.get("Origin");
  return o && ORIGINS.includes(o)
    ? { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" }
    : {};
};
const json = (req, body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...corsHeaders(req) } });
const newId = () => [...crypto.getRandomValues(new Uint8Array(10))].map(b => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("");
const cleanName = n => String(n || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, NAME_MAX);

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
    if (url.pathname === "/api/health") return json(req, { ok: true });
    if (url.pathname === "/api/push/key") return env.GAMES.get(env.GAMES.idFromName(KEYROOM)).fetch(new Request("https://room/vapid", req));
    if (url.pathname === "/api/games" && req.method === "POST") {
      const id = newId();
      return env.GAMES.get(env.GAMES.idFromName(id)).fetch(new Request(`https://room/create?id=${id}`, req));
    }
    const m = url.pathname.match(/^\/api\/games\/([a-z0-9]{6,16})\/(view|join|start|move|remove|ws|push|resign|draw)$/);
    if (!m) return json(req, { error: "Not found." }, 404);
    return env.GAMES.get(env.GAMES.idFromName(m[1])).fetch(new Request(`https://room/${m[2]}${url.search}`, req));
  }
};

export class GameRoom extends DurableObject {
  async load() { return (this.room ??= await this.ctx.storage.get("room")) || null; }
  async save() { await this.ctx.storage.put("room", this.room); }

  /* the player to move has a day (IDLE_MS can shorten it for local testing); a lobby nobody starts expires after a day */
  idleMs() { return Number(this.env && this.env.IDLE_MS) || 24 * 3600 * 1000; }
  async touch() { this.room.last = Date.now(); await this.save(); await this.ctx.storage.setAlarm(this.room.last + this.idleMs()); }
  async alarm() {
    const r = await this.load(); if (!r) return;
    const due = (r.last || r.created) + this.idleMs();
    if (Date.now() < due - 1000) { await this.ctx.storage.setAlarm(due); return; }
    if (!r.started) {                       /* a lobby nobody started: forget it */
      for (const ws of this.ctx.getWebSockets()) { try { ws.close(1000, "expired"); } catch (e) {} }
      this.room = null; await this.ctx.storage.deleteAll(); return;
    }
    if (r.state && !r.state.over) {        /* the idle player forfeits; the others play on with a fresh clock */
      const prev = { turn: r.state.turn, over: false }, out = r.state.turn;
      r.state = forfeit(r.state);
      r.version++; await this.touch(); this.broadcast(); this.notify(prev, -1, out, `${r.seats[out].name} made no move for 24 hours and forfeited.`);
    }
  }

  /* the push signing keys: made once, kept in the key room */
  async vapidKeys(withPrivate) {
    let k = await this.ctx.storage.get("vapid");
    if (!k) { k = await makeVapidKeys(); await this.ctx.storage.put("vapid", k); }
    return withPrivate ? k : { key: k.pub };
  }
  async signingKeys() {
    if (this.keys) return this.keys;
    const r = await this.env.GAMES.get(this.env.GAMES.idFromName(KEYROOM)).fetch("https://room/vapid-private");
    return (this.keys = await r.json());
  }
  /* tell players about the game without blocking the move: next player on a turn change, everyone at the end */
  /* news: a line every other player should hear ("Ana resigned."), added to their turn or game-over push,
     or sent on its own to anyone who isn't getting one */
  notify(prev, actor, gone = -1, news = "") {
    const r = this.room, st = r.state; if (!st) return;
    const host = r.seats[r.host] ? r.seats[r.host].name : "the host", url = `${APP_URL}?game=${r.id}`, tag = `mandate-${r.id}`;
    const out = [];
    if (gone >= 0) out.push([gone, { title: "Mandate: you forfeited", body: `You made no move for 24 hours in ${host}'s game, so your seat was forfeited.`, url, tag }]);
    if (st.over && !(prev && prev.over)) {
      r.seats.forEach((s, q) => { if (q !== actor) out.push([q, { title: "Mandate: game over", body: st.timedOut ? `${host}'s game ended after 24 hours without a move.` : st.drawn ? `${host}'s game ended in an agreed draw.` : st.byForfeit ? `${r.seats[st.winner].name} won ${host}'s game: every other player is out.` : st.mandate != null ? `${r.seats[st.mandate].name} won the mandate in ${host}'s game.` : `The map of ${host}'s game is full. See who took the mandate.`, url, tag }]); });
    } else if (!prev || st.turn !== prev.turn) {
      const q = st.turn;
      if (q !== actor) out.push([q, { title: "Your turn in Mandate", body: `${news ? "" : r.seats[actor] ? r.seats[actor].name + " has played. " : ""}It's your move in ${host}'s game (round ${st.round}).`, url, tag }]);
    }
    if (news) {
      for (const o of out) if (o[0] !== gone) o[1] = { ...o[1], body: news + " " + o[1].body };
      r.seats.forEach((s, q) => { if (q !== actor && q !== gone && !out.some(o => o[0] === q) && !(st.players[q] && st.players[q].out))
        out.push([q, { title: "Mandate: " + news.replace(/\.$/, ""), body: `${news} ${host}'s game carries on without them.`, url, tag }]); });
    }
    const jobs = out.filter(([q]) => r.seats[q] && r.seats[q].push).map(async ([q, data]) => {
      const res = await sendPush(await this.signingKeys(), r.seats[q].push, data);
      if (res === "gone") { delete r.seats[q].push; await this.save(); }
    });
    if (jobs.length) this.ctx.waitUntil(Promise.all(jobs).catch(() => {}));
  }

  seatOf(token) { return token ? this.room.seats.findIndex(s => s.token === token) : -1; }

  /* what one seat is allowed to see: no seed, no deck order */
  view(seat) {
    const r = this.room, st = r.state ? structuredClone(r.state) : null;
    if (st) {
      if (seat >= 0 && has(st, seat, "B")) st.peek = peekChoice(st);
      st.deckCount = st.deck.length; st.vdeckCount = st.vdeck.length;
      delete st.seed; delete st.deck; delete st.vdeck; delete st.discard; delete st.vdisc;
      if (st.undo) st.undo = true; /* only whether a placement can be undone; the saved state holds the deck */
      /* power cards stay sealed: market powers show only their price, and other players' held powers only their count */
      st.market = st.market.map(c => c && c.pw ? { pw: "sealed", price: c.price } : c);
      st.players.forEach((pl, q) => { if (q !== seat && pl.powers) pl.powers = pl.powers.map(() => "sealed"); });
    }
    return { id: r.id, version: r.version, started: r.started, host: r.host, you: seat >= 0 ? seat : null, deadline: r.started && st && !st.over ? (r.last || r.created) + this.idleMs() : null,
      seats: r.seats.map(s => ({ name: s.name })), state: st };
  }

  broadcast() {
    for (const ws of this.ctx.getWebSockets()) {
      const { seat } = ws.deserializeAttachment() || { seat: -1 };
      try { ws.send(JSON.stringify({ type: "view", view: this.view(seat) })); } catch (e) {}
    }
  }

  async fetch(req) {
    const url = new URL(req.url), action = url.pathname.slice(1);
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const token = body.token || url.searchParams.get("token");

    if (action === "vapid") return json(req, await this.vapidKeys(false));
    if (action === "vapid-private") return new Response(JSON.stringify(await this.vapidKeys(true)), { headers: { "Content-Type": "application/json" } });

    if (action === "create") {
      if (await this.load()) return json(req, { error: "Game already exists." }, 409);
      const name = cleanName(body.name);
      if (!name) return json(req, { error: "Enter your name." }, 400);
      const t = crypto.randomUUID();
      this.room = { id: url.searchParams.get("id"), created: Date.now(), host: 0, started: false, version: 0, state: null,
        seats: [{ name, token: t }] };
      await this.touch();
      return json(req, { token: t, seat: 0, view: this.view(0) }, 201);
    }

    if (!(await this.load())) return json(req, { error: "No game with that link." }, 404);
    const r = this.room, seat = this.seatOf(token);

    if (action === "ws") {
      if (req.headers.get("Upgrade") !== "websocket") return json(req, { error: "Expected a WebSocket." }, 426);
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({ seat });
      pair[1].send(JSON.stringify({ type: "view", view: this.view(seat) }));
      return new Response(null, { status: 101, webSocket: pair[0] });
    }

    if (action === "view") return json(req, this.view(seat));

    if (action === "push") {
      if (seat < 0) return json(req, { error: "You're not a player in this game." }, 403);
      const sub = body.sub;
      if (sub === null) { delete r.seats[seat].push; await this.save(); return json(req, { ok: true, on: false }); }
      if (!sub || !okEndpoint(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return json(req, { error: "That notification subscription isn't valid." }, 400);
      r.seats[seat].push = { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } };
      await this.save();
      return json(req, { ok: true, on: true });
    }

    if (action === "join") {
      if (seat >= 0) return json(req, { token, seat, view: this.view(seat) });
      if (r.started) return json(req, { error: "This game has already started." }, 409);
      if (r.seats.length >= MAX_SEATS) return json(req, { error: "This game is full." }, 409);
      const name = cleanName(body.name);
      if (!name) return json(req, { error: "Enter your name." }, 400);
      if (r.seats.some(s => s.name.toLowerCase() === name.toLowerCase())) return json(req, { error: "That name is taken in this game." }, 409);
      const t = crypto.randomUUID();
      r.seats.push({ name, token: t }); r.version++;
      await this.touch(); this.broadcast();
      return json(req, { token: t, seat: r.seats.length - 1, view: this.view(r.seats.length - 1) }, 201);
    }

    if (action === "remove") {
      if (seat !== r.host) return json(req, { error: "Only the host can remove players." }, 403);
      if (r.started) return json(req, { error: "Removing players mid-game comes in a later update." }, 409);
      const i = Number(body.seat);
      if (!(i > 0 && i < r.seats.length)) return json(req, { error: "No player in that seat." }, 400);
      r.seats.splice(i, 1); r.version++;
      await this.touch(); this.broadcast();
      return json(req, this.view(seat));
    }

    if (action === "start") {
      if (seat !== r.host) return json(req, { error: "Only the host can start the game." }, 403);
      if (r.started) return json(req, { error: "The game has already started." }, 409);
      if (r.seats.length < 2) return json(req, { error: "Wait for at least one more player." }, 409);
      const seed = crypto.getRandomValues(new Int32Array(1))[0];
      r.state = newGame(r.seats.map(s => s.name), seed); r.started = true; r.version++;
      await this.touch(); this.broadcast(); this.notify(null, seat);
      return json(req, this.view(seat));
    }

    if (action === "move") {
      if (!r.started) return json(req, { error: "The game hasn't started yet." }, 409);
      if (seat < 0) return json(req, { error: "You're not a player in this game." }, 403);
      if (r.state.over) return json(req, { error: "The game is over." }, 409);
      if (seat !== r.state.turn) return json(req, { error: `It's ${r.seats[r.state.turn].name}'s turn.` }, 403);
      if (body.version !== r.version) return json(req, { error: "The game moved on; here's the latest.", view: this.view(seat) }, 409);
      const prev = { turn: r.state.turn, over: r.state.over };
      try { r.state = apply(r.state, body.action || {}); }
      catch (e) { return json(req, { error: e.message, view: this.view(seat) }, 400); }
      r.version++;
      await this.touch(); this.broadcast(); this.notify(prev, seat);
      return json(req, this.view(seat));
    }

    /* resign or vote on a draw: any time, whoever's turn it is. Only a resign on your own turn restarts the
       24-hour clock (for the next player); draw votes don't, so offering a draw can't be used to stall */
    if (action === "resign" || action === "draw") {
      if (!r.started) return json(req, { error: "The game hasn't started yet." }, 409);
      if (seat < 0) return json(req, { error: "You're not a player in this game." }, 403);
      if (r.state.over) return json(req, { error: "The game is over." }, 409);
      if (r.state.players[seat].out) return json(req, { error: "You're already out of this game." }, 409);
      const prev = { turn: r.state.turn, over: false };
      r.state = action === "resign" ? resign(r.state, seat) : drawVote(r.state, seat, !!body.agree);
      r.version++;
      if (r.state.turn !== prev.turn || r.state.over) await this.touch(); else await this.save();
      this.broadcast();
      this.notify(prev, seat, -1, action === "resign" ? `${r.seats[seat].name} resigned.` : "");
      if (action === "draw" && body.agree && !r.state.over) {   /* ask the others who haven't agreed yet */
        const host = r.seats[r.host] ? r.seats[r.host].name : "the host";
        this.ctx.waitUntil((async () => { const keys = await this.signingKeys();
          for (const [q, pl] of r.state.players.entries()) if (q !== seat && !pl.out && !r.state.draw[q] && r.seats[q].push)
            await sendPush(keys, r.seats[q].push, { title: "Mandate: draw offered", body: `${r.seats[seat].name} offers a draw in ${host}'s game. Open it to accept or decline.`, url: `${APP_URL}?game=${r.id}`, tag: `mandate-${r.id}` }).catch(() => {});
        })().catch(() => {}));
      }
      return json(req, this.view(seat));
    }

    return json(req, { error: "Unknown request." }, 400);
  }

  webSocketMessage(ws, msg) { if (msg === "ping") ws.send("pong"); }
  webSocketClose(ws, code) { try { ws.close(code, "bye"); } catch (e) {} }
}
