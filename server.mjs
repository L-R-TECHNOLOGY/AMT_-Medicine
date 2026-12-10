// Ansuman Memorial Trust – MediDesk web server (Cloud Run).
//   /            public home page (public/index.html)
//   /admin       MediDesk staff app (public/admin/index.html)
//   /api/login, /api/logout, /api/state   staff login and the shared MediDesk data
//   /api/file    prescription files and delivery photos (staff only)
//   /api/public, /api/enquiries           home page details and call-back requests
// Data lives in Cloud Storage (gs://$BLOB_BUCKET/amt-medidesk/...). Without BLOB_BUCKET it uses ./.data (local testing).
// Run with --max-instances 1: the data is cached in memory and saved one change at a time.
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const PORT = +process.env.PORT || 8080;
const ROOT = path.resolve("public");
const PREFIX = "amt-medidesk/";

/* ---------------- storage ---------------- */
let bucket = null;
if (process.env.BLOB_BUCKET) {
  const { Storage } = await import("@google-cloud/storage");
  bucket = new Storage().bucket(process.env.BLOB_BUCKET);
}
const LOCAL = path.resolve(".data");
const store = {
  async get(key) {
    try {
      if (bucket) return (await bucket.file(PREFIX + key).download())[0];
      return await fsp.readFile(path.join(LOCAL, key));
    } catch (e) {
      if (e.code === 404 || e.code === "ENOENT") return null;
      throw e;
    }
  },
  async set(key, buf, type) {
    if (bucket) return bucket.file(PREFIX + key).save(buf, { resumable: false, contentType: type });
    await fsp.mkdir(path.dirname(path.join(LOCAL, key)), { recursive: true });
    await fsp.writeFile(path.join(LOCAL, key), buf);
  },
};
const getJSON = async (key) => { const b = await store.get(key); return b ? JSON.parse(b.toString("utf8")) : null; };
const setJSON = (key, v) => store.set(key, Buffer.from(JSON.stringify(v)), "application/json");

/* ---------------- helpers ---------------- */
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".svg": "image/svg+xml", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".pdf": "application/pdf",
};
const SEC = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", "X-Frame-Options": "SAMEORIGIN" };
const send = (res, code, body, h = {}) => { res.writeHead(code, { ...SEC, ...h }); res.end(body); };
const json = (res, code, obj, h = {}) =>
  send(res, code, JSON.stringify(obj), { "Content-Type": "application/json", "Cache-Control": "no-store", ...h });

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on("data", (c) => {
      n += c.length;
      if (n > limit) { reject(Object.assign(new Error("Too large"), { status: 413 })); req.destroy(); return; }
      parts.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(parts)));
    req.on("error", reject);
  });
}
const readJSON = async (req, limit) => {
  try { return JSON.parse((await readBody(req, limit)).toString("utf8") || "null"); }
  catch (e) { if (e.status) throw e; throw Object.assign(new Error("Bad JSON"), { status: 400 }); }
};
const same = (a, b) => {
  const x = crypto.createHash("sha256").update(String(a)).digest(), y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
const clip = (s, n) => String(s ?? "").trim().slice(0, n);

// One write at a time, so two saves never overwrite each other.
let LOCK = Promise.resolve();
const serial = (fn) => { const p = LOCK.then(fn, fn); LOCK = p.catch(() => {}); return p; };

// Slow down password guessing: 10 failed logins per IP per 15 minutes.
const FAILS = new Map();
const ipOf = (req) => (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
const blocked = (req) => { const f = FAILS.get(ipOf(req)); return f && f.n >= 10 && Date.now() - f.t < 15 * 60e3; };
function failed(req) {
  const ip = ipOf(req), f = FAILS.get(ip);
  if (!f || Date.now() - f.t > 15 * 60e3) FAILS.set(ip, { n: 1, t: Date.now() }); else f.n++;
}

/* ---------------- sessions (signed cookie) ---------------- */
let SECRET = process.env.SESSION_SECRET || "";
async function secret() {
  if (SECRET) return SECRET;
  const s = await getJSON("config/auth-secret.json");
  if (s && s.key) return (SECRET = s.key);
  SECRET = crypto.randomBytes(32).toString("base64url");
  await setJSON("config/auth-secret.json", { key: SECRET });
  return SECRET;
}
const sign = async (s) => crypto.createHmac("sha256", await secret()).update(s).digest("base64url");
const pwTag = (p) => crypto.createHash("sha256").update("pw:" + p).digest("base64url").slice(0, 10);
const COOKIE = "md_s";
const secureFlag = (req) => (req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "");
async function makeCookie(req, staff) {
  const p = Buffer.from(JSON.stringify({ u: staff.u, pv: pwTag(staff.p), exp: Date.now() + 14 * 864e5 })).toString("base64url");
  return `${COOKIE}=${p}.${await sign(p)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${14 * 86400}${secureFlag(req)}`;
}
// Returns the staff record of the signed-in user, or null. Changing a password or deleting the user ends their session.
async function me(req) {
  const m = new RegExp("(?:^|;\\s*)" + COOKIE + "=([^;]+)").exec(req.headers.cookie || "");
  if (!m) return null;
  const [p, s] = m[1].split(".");
  if (!p || !s) return null;
  const good = await sign(p);
  if (s.length !== good.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(good))) return null;
  let t; try { t = JSON.parse(Buffer.from(p, "base64url").toString()); } catch { return null; }
  if (!(t.exp > Date.now())) return null;
  const db = await getDB();
  const u = (db.data.staff || []).find((x) => x.u === t.u);
  return u && pwTag(u.p) === t.pv ? u : null;
}

/* ---------------- MediDesk data ---------------- */
// First run: staff accounts only. The admin page adds the demo patient, order and medicines on first login.
const SEED_STAFF = [
  { u: "admin", p: "Demo", name: "Super Admin", role: "Super Admin" },
  { u: "entry", p: "entry123", name: "Anita Roy", role: "Entry Operator" },
  { u: "medicine", p: "med123", name: "Pharmacist Team", role: "Medicine Team" },
  { u: "supervisor", p: "sup123", name: "Delivery Supervisor", role: "Delivery Supervisor" },
  { u: "ravi", p: "ravi123", name: "Ravi Kumar", role: "Delivery Boy" },
  { u: "sunil", p: "sunil123", name: "Sunil Das", role: "Delivery Boy" },
  { u: "accounts", p: "acc123", name: "Accountant", role: "Accountant" },
];
let DB; // { v, data }
async function getDB() {
  if (!DB) DB = (await getJSON("medidesk.json")) || { v: 1, data: { staff: SEED_STAFF } };
  return DB;
}
const isAdmin = (u) => u.role === "Super Admin";
// Only the Super Admin sees staff passwords.
const view = (data, u) => (isAdmin(u) ? data : { ...data, staff: (data.staff || []).map(({ p, ...x }) => x) });

async function stateApi(req, res, p) {
  if (p === "/api/login" && req.method === "POST") {
    if (blocked(req)) return json(res, 429, { error: "Too many attempts. Please wait 15 minutes." });
    const b = (await readJSON(req, 10e3)) || {};
    const db = await getDB();
    const u = (db.data.staff || []).find((x) => x.u === clip(b.u, 60).toLowerCase());
    if (!u || !same(u.p, String(b.p ?? ""))) { failed(req); return json(res, 401, { error: "Wrong username or password" }); }
    return json(res, 200, { me: { u: u.u, name: u.name, role: u.role }, v: db.v, data: view(db.data, u) }, { "Set-Cookie": await makeCookie(req, u) });
  }
  if (p === "/api/logout" && req.method === "POST")
    return json(res, 200, { ok: true }, { "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secureFlag(req)}` });

  const u = await me(req);
  if (!u) return json(res, 401, { error: "Please log in" });

  if (p === "/api/state" && req.method === "GET") {
    const db = await getDB();
    if (url(req).searchParams.get("since") == db.v) return json(res, 200, { v: db.v, same: true });
    return json(res, 200, { me: { u: u.u, name: u.name, role: u.role }, v: db.v, data: view(db.data, u) });
  }
  if (p === "/api/state" && req.method === "PUT") {
    const b = await readJSON(req, 25e6);
    if (!b || typeof b.data !== "object" || !b.data) return json(res, 400, { error: "Nothing to save" });
    return serial(async () => {
      const db = await getDB();
      if (b.v !== db.v) return json(res, 409, { error: "Changed by someone else", v: db.v, data: view(db.data, u) });
      const d = b.data;
      if (!isAdmin(u)) { d.staff = db.data.staff; d.loc = db.data.loc; d.settings = db.data.settings; }
      else {
        // Passwords are required; at least one Super Admin must stay.
        if (!Array.isArray(d.staff) || !d.staff.some((x) => x.role === "Super Admin") || d.staff.some((x) => !x.u || !x.p))
          return json(res, 400, { error: "Staff list is not valid" });
      }
      const next = { v: db.v + 1, data: d };
      await setJSON("medidesk.json", next);
      DB = next;
      const self = d.staff.find((x) => x.u === u.u);
      const h = self && self.p !== u.p ? { "Set-Cookie": await makeCookie(req, self) } : {};
      return json(res, 200, { v: next.v }, h);
    });
  }
  // Prescription files and delivery photos.
  if (p === "/api/file" && req.method === "POST") {
    const type = String(req.headers["content-type"] || "").split(";")[0];
    const ext = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "application/pdf": ".pdf" }[type];
    if (!ext) return json(res, 415, { error: "Only photos and PDF files can be uploaded" });
    const buf = await readBody(req, 10e6);
    if (!buf.length) return json(res, 400, { error: "Empty file" });
    const id = new Date().toISOString().slice(0, 10) + "-" + crypto.randomBytes(9).toString("base64url") + ext;
    await store.set("files/" + id, buf, type);
    return json(res, 200, { url: "/api/file/" + id });
  }
  const fm = /^\/api\/file\/([\w-]+\.(jpg|png|webp|pdf))$/.exec(p);
  if (fm && req.method === "GET") {
    const buf = await store.get("files/" + fm[1]);
    if (!buf) return send(res, 404, "Not found");
    return send(res, 200, buf, { "Content-Type": TYPES["." + fm[2]], "Cache-Control": "private, max-age=86400" });
  }
  // Call-back requests from the home page and chat.
  if (p === "/api/enquiries" && req.method === "GET") {
    if (!isAdmin(u)) return json(res, 403, { error: "Super Admin only" });
    return json(res, 200, { list: (await getJSON("enquiries.json")) || [] });
  }
  if (p === "/api/enquiries" && req.method === "PATCH") {
    if (!isAdmin(u)) return json(res, 403, { error: "Super Admin only" });
    const b = (await readJSON(req, 10e3)) || {};
    return serial(async () => {
      let list = (await getJSON("enquiries.json")) || [];
      if (b.del) list = list.filter((x) => x.id !== b.id);
      else list.forEach((x) => { if (x.id === b.id) { x.status = clip(b.status, 30); x.note = clip(b.note, 500); } });
      await setJSON("enquiries.json", list);
      return json(res, 200, { list });
    });
  }
  return json(res, 404, { error: "Not found" });
}

/* ---------------- public API ---------------- */
const ENQ = new Map(); // 5 requests per IP per hour
async function publicApi(req, res, p) {
  if (p === "/api/public" && req.method === "GET") {
    const d = (await getDB()).data;
    const areas = [];
    for (const [st, dist] of Object.entries(d.loc || {})) for (const di of Object.keys(dist || {})) areas.push(di + ", " + st);
    return json(res, 200, { settings: d.settings || {}, areas });
  }
  if (p === "/api/enquiries" && req.method === "POST") {
    const ip = ipOf(req), e = ENQ.get(ip);
    if (e && e.n >= 5 && Date.now() - e.t < 3600e3) return json(res, 429, { error: "Too many requests. Please call us instead." });
    if (!e || Date.now() - e.t > 3600e3) ENQ.set(ip, { n: 1, t: Date.now() }); else e.n++;
    const b = (await readJSON(req, 20e3)) || {};
    const name = clip(b.name, 80), mobile = String(b.mobile ?? "").replace(/\D/g, "").slice(-10);
    if (!name || mobile.length !== 10) return json(res, 400, { error: "Please give your name and a 10-digit mobile number" });
    const item = { id: crypto.randomBytes(6).toString("hex"), t: new Date().toISOString(), name, mobile,
      area: clip(b.area, 120), need: clip(b.need, 60), msg: clip(b.msg, 1000), source: b.source === "chat" ? "chat" : "form",
      chat: Array.isArray(b.chat) ? b.chat.slice(-40).map((m) => [m[0] === "u" ? "u" : "b", clip(m[1], 600)]) : undefined, status: "New" };
    await serial(async () => {
      const list = (await getJSON("enquiries.json")) || [];
      list.unshift(item);
      await setJSON("enquiries.json", list.slice(0, 2000));
    });
    return json(res, 200, { ok: true });
  }
  return null;
}

/* ---------------- static files ---------------- */
const url = (req) => new URL(req.url, "http://x");
async function serveStatic(req, res, p) {
  if (p === "/admin") p = "/admin/index.html";
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(ROOT, path.normalize(decodeURIComponent(p)).replace(/^([/\\])+/, ""));
  if (!f.startsWith(ROOT + path.sep)) return send(res, 400, "Bad path");
  try {
    const st = await fsp.stat(f);
    if (!st.isFile()) throw 0;
    const ext = path.extname(f);
    res.writeHead(200, { ...SEC, "Content-Type": TYPES[ext] || "application/octet-stream", "Content-Length": st.size,
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600" });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(f).pipe(res);
  } catch {
    send(res, 404, "<!DOCTYPE html><meta charset=utf-8><title>Not found</title><p style='font-family:sans-serif;padding:40px'>Page not found. <a href='/'>Go to the home page</a></p>", { "Content-Type": "text/html; charset=utf-8" });
  }
}

http.createServer(async (req, res) => {
  try {
    const p = url(req).pathname;
    if (p.startsWith("/api/")) {
      // Block cross-site form posts: API writes must come from this site.
      if (req.method !== "GET" && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)
        return json(res, 403, { error: "Not allowed" });
      if ((await publicApi(req, res, p)) !== null) return;
      return await stateApi(req, res, p);
    }
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed");
    return await serveStatic(req, res, p);
  } catch (e) {
    if (!res.headersSent) json(res, e.status || 500, { error: e.status ? e.message : "Server error" });
    if (!e.status) console.error(e);
  }
}).listen(PORT, () => console.log("MediDesk on :" + PORT));
