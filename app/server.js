const http = require("http");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const { exec } = require("child_process");
const { URL } = require("url");

const PORT = 5510;
const HOST = "127.0.0.1";
const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, "open-register.json");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

function json(res, status, obj) {
  send(res, status, JSON.stringify(obj, null, 2), {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
}

function openBrowser(url) {
  if (process.platform === "win32") exec(`start "" "${url}"`);
  else if (process.platform === "darwin") exec(`open "${url}"`);
  else exec(`xdg-open "${url}"`);
}

function safeStaticPath(urlPath) {
  const clean = decodeURIComponent(urlPath.split("?")[0].split("#")[0]);
  const resolved = clean === "/" ? "/index.html" : clean;

  const full = path.normalize(path.join(ROOT, resolved));
  if (!full.startsWith(ROOT)) return null;
  return full;
}

async function readRegister() {
  try {
    const raw = await fsp.readFile(DATA_FILE, "utf8");
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") throw new Error("Invalid JSON root");
    if (!Array.isArray(data.projects)) data.projects = [];
    if (!data.version) data.version = 1;
    if (!data.updated) data.updated = new Date().toISOString().slice(0, 10);
    return data;
  } catch {
    return { version: 1, updated: new Date().toISOString().slice(0, 10), projects: [] };
  }
}

async function writeRegister(data) {
  data.updated = new Date().toISOString().slice(0, 10);
  const tmp = DATA_FILE + ".tmp";
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await fsp.rename(tmp, DATA_FILE);
}

function collectBody(req) {
  return new Promise((resolve, reject) => {
    let buf = "";
    req.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      if (buf.length > 1_000_000) {
        reject(new Error("Body too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(buf));
    req.on("error", reject);
  });
}

function normalizeId(id) {
  return String(id || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9\-]/g, "")
    .replace(/\-+/g, "-")
    .replace(/^\-|\-$/g, "");
}

function validateProject(p) {
  const out = {};
  const id = normalizeId(p.id);
  if (!id) return { ok: false, error: "Invalid id" };

  out.id = id;
  out.title = String(p.title ?? "").trim();
  out.summary = String(p.summary ?? "").trim();
  out.status = String(p.status ?? "active").trim().toLowerCase();
  out.stage = String(p.stage ?? "analysis").trim().toLowerCase();
  out.home = String(p.home ?? "").trim();
  out.notes = String(p.notes ?? "").trim();

  const allowedStatus = new Set(["active", "paused", "archived"]);
  const allowedStage = new Set(["analysis", "planning", "design", "implementation", "testing", "complete"]);

  if (!out.title) return { ok: false, error: "Title is required" };
  if (!allowedStatus.has(out.status)) return { ok: false, error: "Invalid status" };
  if (!allowedStage.has(out.stage)) return { ok: false, error: "Invalid stage" };

  return { ok: true, project: out };
}

async function handleApi(req, res) {
  const u = new URL(req.url, `http://${HOST}:${PORT}`);
  const pathname = u.pathname;

  // PROOF LOG:
  console.log(`[API] ${req.method} ${pathname}`);

  // GET /api/register
  if (req.method === "GET" && pathname === "/api/register") {
    const data = await readRegister();
    return json(res, 200, data);
  }

  // POST /api/projects  (create)
  if (req.method === "POST" && pathname === "/api/projects") {
    const body = await collectBody(req);
    const payload = JSON.parse(body || "{}");

    const id = payload.id ? payload.id : payload.title;
    const validated = validateProject({ ...payload, id });
    if (!validated.ok) return json(res, 400, { error: validated.error });

    const data = await readRegister();
    const exists = data.projects.some((x) => normalizeId(x.id) === validated.project.id);
    if (exists) return json(res, 409, { error: "A project with this id already exists." });

    data.projects.push(validated.project);
    await writeRegister(data);
    return json(res, 201, { ok: true, project: validated.project, updated: data.updated });
  }

  // PUT /api/projects/:id
  if (req.method === "PUT" && pathname.startsWith("/api/projects/")) {
    const id = normalizeId(pathname.replace("/api/projects/", ""));
    const body = await collectBody(req);
    const payload = JSON.parse(body || "{}");

    const validated = validateProject({ ...payload, id });
    if (!validated.ok) return json(res, 400, { error: validated.error });

    const data = await readRegister();
    const idx = data.projects.findIndex((x) => normalizeId(x.id) === id);
    if (idx === -1) return json(res, 404, { error: "Not found" });

    data.projects[idx] = validated.project;
    await writeRegister(data);
    return json(res, 200, { ok: true, project: validated.project, updated: data.updated });
  }

  // DELETE /api/projects/:id
  if (req.method === "DELETE" && pathname.startsWith("/api/projects/")) {
    const id = normalizeId(pathname.replace("/api/projects/", ""));
    const data = await readRegister();
    const before = data.projects.length;
    data.projects = data.projects.filter((x) => normalizeId(x.id) !== id);
    if (data.projects.length === before) return json(res, 404, { error: "Not found" });

    await writeRegister(data);
    return json(res, 200, { ok: true, deleted: id, updated: data.updated });
  }

  return json(res, 404, { error: "Unknown API route" });
}

const server = http.createServer((req, res) => {
  // API
  if (req.url && req.url.startsWith("/api/")) {
    handleApi(req, res).catch((err) => json(res, 500, { error: String(err.message || err) }));
    return;
  }

  // Static
  const filePath = safeStaticPath(req.url || "/");
  if (!filePath) return send(res, 403, "Forbidden");

  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, "Not found");

    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || "application/octet-stream";

    fs.readFile(filePath, (readErr, data) => {
      if (readErr) return send(res, 500, "Server error");
      send(res, 200, data, { "Content-Type": type, "Cache-Control": "no-store" });
    });
  });
});

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}/`;
  console.log(`Open Register running at: ${url}`);
  openBrowser(url);
});
