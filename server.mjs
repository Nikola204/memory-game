import { createServer } from "node:http";
import { randomBytes, randomInt } from "node:crypto";
import { readFile } from "node:fs/promises";

const rooms = new Map();
const roomLifetime = 2 * 60 * 60 * 1000;
const port = Number(process.env.PORT ?? 8080);
const types = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8", jpg: "image/jpeg" };

function shuffle(items) {
  for (let index = items.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [items[index], items[other]] = [items[other], items[index]];
  }
  return items;
}

function reset(room) {
  const selection = shuffle(Array.from({ length: 25 }, (_, index) => index + 1)).slice(0, 12);
  room.deck = shuffle([...selection, ...selection]);
  room.round++;
  room.revision++;
  room.turn = (room.round - 1) % 2;
  room.points = [0, 0];
  room.open = [];
  room.matched = new Set();
  room.hideAt = 0;
  room.forfeited = null;
}

function isFinished(room) {
  return room.forfeited !== null || room.matched.size === 24;
}

function advance(room) {
  if (room.hideAt && Date.now() >= room.hideAt) {
    room.open = [];
    room.hideAt = 0;
    room.turn = 1 - room.turn;
    room.revision++;
  }
}

function state(room, seat) {
  return {
    seat, round: room.round, revision: room.revision, turn: room.turn,
    names: room.players.map(player => player.name), points: room.points,
    waiting: room.players.length === 1, finished: isFinished(room), forfeited: room.forfeited,
    mismatch: room.hideAt !== 0, open: room.open,
    cards: room.deck.map((photo, index) => ({
      photo: room.open.includes(index) || room.matched.has(index) ? photo : null,
      matched: room.matched.has(index)
    }))
  };
}

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

async function body(request) {
  if (!request.headers["content-type"]?.startsWith("application/json")) {
    fail(415, "Zahtjev mora biti u JSON formatu.");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 2048) fail(413, "Zahtjev je prevelik.");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) ?? {}; }
  catch { fail(400, "Neispravan zahtjev."); }
}

function newPlayer(data) {
  const name = typeof data.name === "string" ? data.name.trim() : "";
  if (!name || name.length > 30) fail(400, "Unesi ime do 30 znakova.");
  return { name, token: randomBytes(24).toString("base64url") };
}

function json(response, value, code = 200) {
  response.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}

async function api(request, response, pathname) {
  if (pathname === "/api/rooms" && request.method === "POST") {
    const creator = newPlayer(await body(request));
    if (rooms.size >= 500) fail(503, "Trenutačno nema slobodnih soba.");
    const id = randomBytes(12).toString("base64url");
    const room = { players: [creator], round: 0, revision: 0, touched: Date.now() };
    reset(room);
    rooms.set(id, room);
    return json(response, { id, token: creator.token, state: state(room, 0) }, 201);
  }

  const match = pathname.match(/^\/api\/rooms\/([\w-]{16})(?:\/(join|flip|rematch|surrender))?$/);
  if (!match) fail(404, "Nepoznata adresa.");
  const [, id, action] = match;

  // Read the request before looking up or modifying the room so moves are applied atomically.
  const data = request.method === "POST" ? await body(request) : {};
  const room = rooms.get(id);
  if (!room || Date.now() - room.touched > roomLifetime) fail(404, "Soba je istekla ili ne postoji.");

  if (action === "join" && request.method === "POST") {
    if (room.players.length === 2) fail(409, "Soba je već puna.");
    const guest = newPlayer(data);
    room.players.push(guest);
    room.touched = Date.now();
    room.revision++;
    return json(response, { id, token: guest.token, state: state(room, 1) });
  }

  const authorization = request.headers.authorization;
  const seat = room.players.findIndex(player => authorization === "Bearer " + player.token);
  if (seat < 0) fail(401, "Otvori pozivni link za pristup sobi.");
  room.touched = Date.now();
  advance(room);
  if (!action && request.method === "GET") return json(response, state(room, seat));
  if (request.method !== "POST") fail(405, "Nepodržana radnja.");

  if (action === "surrender" && data.round === room.round && room.players.length === 2 && !isFinished(room)) {
    room.forfeited = seat;
    room.open = [];
    room.hideAt = 0;
    room.revision++;
    return json(response, state(room, seat));
  }
  if (data.revision !== room.revision) return json(response, state(room, seat));
  if (action === "rematch" && isFinished(room)) {
    reset(room);
  } else if (action === "flip" && room.players.length === 2 && !isFinished(room) && room.turn === seat && !room.hideAt) {
    const index = data.index;
    if (!Number.isInteger(index) || index < 0 || index >= 24) fail(400, "Nepoznata karta.");
    if (!room.matched.has(index) && !room.open.includes(index)) {
      room.open.push(index);
      room.revision++;
      if (room.open.length === 2) {
        const [first, second] = room.open;
        if (room.deck[first] === room.deck[second]) {
          room.matched.add(first).add(second);
          room.points[seat]++;
          room.open = [];
        } else {
          room.hideAt = Date.now() + 1500;
        }
      }
    }
  }
  json(response, state(room, seat));
}

setInterval(() => {
  const now = Date.now();
  for (const [id, room] of rooms) {
    if (now - room.touched > roomLifetime) rooms.delete(id);
  }
}, 60_000).unref();

createServer(async (request, response) => {
  try {
    const { pathname } = new URL(request.url, "http://localhost");
    if (pathname.startsWith("/api/")) return await api(request, response, pathname);
    const file = pathname === "/" ? "index.html" : pathname.slice(1);
    if (!/^(?:index\.html|game\.js|online\.js|style\.css|photos\/(?:0[1-9]|1\d|2[0-5])\.jpg)$/.test(file)) {
      fail(404, "Stranica ne postoji.");
    }
    if (request.method !== "GET" && request.method !== "HEAD") fail(405, "Nepodržana radnja.");
    const bytes = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, {
      "Content-Type": types[file.split(".").at(-1)],
      "Cache-Control": file.startsWith("photos/") ? "public, max-age=3600" : "no-cache"
    });
    response.end(request.method === "HEAD" ? undefined : bytes);
  } catch (error) {
    const code = Number.isInteger(error.code) ? error.code : 500;
    if (code === 500) console.error(error);
    json(response, { error: code === 500 ? "Došlo je do pogreške." : error.message }, code);
  }
}).listen(port, process.env.HOST ?? "127.0.0.1", () => {
  console.log("Igra je dostupna na http://localhost:" + port);
});
