"use strict";
/*
 * STSMS - Student Task and Submission Management System
 * Backend: Node.js (built-in modules only, no npm install needed).
 *
 *  - REST API under /api/*
 *  - Serves the frontend from /public
 *  - Data is stored in data/db.json, uploaded files in data/uploads/
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */
const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const DB_FILE = path.join(DATA_DIR, "db.json");

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB per uploaded file
const MAX_BODY_BYTES = 8 * 1024 * 1024; // JSON body limit (base64 file + overhead)
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const ALLOWED_EXT = new Set([
  ".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".csv",
  ".txt", ".md", ".png", ".jpg", ".jpeg", ".zip"
]);

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */
function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function newId(prefix) {
  return prefix + "_" + crypto.randomBytes(8).toString("hex");
}

function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return salt.toString("hex") + ":" + hash.toString("hex");
}

function verifyPassword(password, stored) {
  const [saltHex, hashHex] = String(stored).split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

/* ------------------------------------------------------------------ */
/* Database (JSON file)                                                */
/* ------------------------------------------------------------------ */
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function seedDb() {
  const inDays = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    d.setHours(23, 59, 0, 0);
    return d.toISOString();
  };
  const now = new Date().toISOString();
  return {
    users: [
      { id: "u_teacher1", name: "Ms. Reyes", username: "teacher", passwordHash: hashPassword("teacher123"), role: "teacher", createdAt: now },
      { id: "u_student1", name: "Juan Dela Cruz", username: "student1", passwordHash: hashPassword("student123"), role: "student", createdAt: now },
      { id: "u_student2", name: "Maria Santos", username: "student2", passwordHash: hashPassword("student123"), role: "student", createdAt: now }
    ],
    activities: [
      { id: "a_seed1", title: "Reflection Paper", description: "Write a one-page reflection on this week's lesson.", dueDate: inDays(5), points: 50, createdAt: now },
      { id: "a_seed2", title: "Group Presentation Slides", description: "Upload your slides in PDF or PPTX format.", dueDate: inDays(10), points: 100, createdAt: now }
    ],
    submissions: []
  };
}

function loadDb() {
  if (fs.existsSync(DB_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    } catch (err) {
      console.error("Could not read data/db.json. Fix or delete the file, then restart.");
      throw err;
    }
  }
  const fresh = seedDb();
  writeDb(fresh);
  return fresh;
}

function writeDb(data) {
  const tmp = DB_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, DB_FILE); // atomic replace so a crash never leaves a half-written file
}

const db = loadDb();
const saveDb = () => writeDb(db);

/* ------------------------------------------------------------------ */
/* Sessions + login throttling (in memory)                             */
/* ------------------------------------------------------------------ */
const sessions = new Map(); // token -> { userId, expires }
const loginFailures = new Map(); // ip -> { count, resetAt }

function getCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx > -1 && part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { userId, expires: Date.now() + SESSION_TTL_MS });
  res.setHeader("Set-Cookie", `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`);
}

function endSession(req, res) {
  const token = getCookie(req, "sid");
  if (token) sessions.delete(token);
  res.setHeader("Set-Cookie", "sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
}

function getSessionUser(req) {
  const token = getCookie(req, "sid");
  if (!token) return null;
  const s = sessions.get(token);
  if (!s) return null;
  if (s.expires < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return db.users.find((u) => u.id === s.userId) || null;
}

function isThrottled(ip) {
  const e = loginFailures.get(ip);
  return !!e && e.resetAt > Date.now() && e.count >= 10;
}
function recordFailure(ip) {
  const now = Date.now();
  const e = loginFailures.get(ip);
  if (!e || e.resetAt < now) loginFailures.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
  else e.count++;
}

setInterval(() => {
  const now = Date.now();
  for (const [t, s] of sessions) if (s.expires < now) sessions.delete(t);
  for (const [ip, e] of loginFailures) if (e.resetAt < now) loginFailures.delete(ip);
}, 10 * 60 * 1000).unref();

/* ------------------------------------------------------------------ */
/* Domain helpers                                                      */
/* ------------------------------------------------------------------ */
const publicUser = (u) => ({ id: u.id, name: u.name, username: u.username, role: u.role });

const publicSub = (s) => ({
  id: s.id,
  fileName: s.fileName,
  fileSize: s.fileSize,
  note: s.note,
  submittedAt: s.submittedAt,
  grade: s.grade,
  feedback: s.feedback,
  gradedAt: s.gradedAt
});

const isGraded = (sub) => !!sub && sub.grade !== null && sub.grade !== undefined;
const findActivity = (id) => db.activities.find((a) => a.id === id);
const findSub = (activityId, studentId) =>
  db.submissions.find((s) => s.activityId === activityId && s.studentId === studentId);
const students = () => db.users.filter((u) => u.role === "student");

function statusOf(activity, sub) {
  if (sub) {
    if (isGraded(sub)) return { key: "graded", label: "Graded" };
    return new Date(sub.submittedAt) > new Date(activity.dueDate)
      ? { key: "late", label: "Submitted (Late)" }
      : { key: "submitted", label: "Submitted" };
  }
  return new Date(activity.dueDate) < new Date()
    ? { key: "missing", label: "Missing" }
    : { key: "pending", label: "Not Submitted" };
}

function removeStoredFile(storedName) {
  if (!storedName) return;
  try { fs.unlinkSync(path.join(UPLOAD_DIR, storedName)); } catch (e) { /* already gone */ }
}

function parseActivity(body) {
  const title = String(body.title ?? "").trim();
  const description = String(body.description ?? "").trim();
  const points = Number(body.points);
  const due = typeof body.dueDate === "string" ? new Date(body.dueDate) : new Date(NaN);
  if (!title || title.length > 120) throw httpError(400, "Title is required (max 120 characters).");
  if (description.length > 2000) throw httpError(400, "Description is too long (max 2000 characters).");
  if (Number.isNaN(due.getTime())) throw httpError(400, "Please provide a valid due date.");
  if (!Number.isInteger(points) || points < 1 || points > 1000) throw httpError(400, "Points must be a whole number from 1 to 1000.");
  return { title, description, dueDate: due.toISOString(), points };
}

function cleanFileName(name) {
  const base = path.basename(String(name || "").replace(/\\/g, "/"));
  return base.replace(/[^\p{L}\p{N}.\-_ ()]/gu, "_").trim().slice(-100);
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */
const routes = [];
/** roles: null = public, "any" = any logged-in user, "teacher" / "student" = that role only */
function route(method, pattern, roles, handler) {
  const re = new RegExp("^" + pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "$");
  routes.push({ method, re, roles, handler });
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"] || 0);
    if (declared > MAX_BODY_BYTES) return reject(httpError(413, "Request is too large."));
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(httpError(413, "Request is too large."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(parsed && typeof parsed === "object" ? parsed : {});
      } catch (e) {
        reject(httpError(400, "Invalid JSON."));
      }
    });
    req.on("error", reject);
  });
}

async function handleApi(req, res, url) {
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = r.re.exec(url.pathname);
    if (!m) continue;

    // CSRF guard: state-changing requests must carry a custom header (browsers block this cross-site).
    if (req.method !== "GET" && req.headers["x-requested-with"] !== "stsms") {
      throw httpError(403, "Missing request header.");
    }

    const user = getSessionUser(req);
    if (r.roles && !user) throw httpError(401, "Please log in.");
    if (r.roles && r.roles !== "any" && user.role !== r.roles) {
      throw httpError(403, "You do not have permission to do that.");
    }

    let body = {};
    if (req.method === "POST" || req.method === "PUT") {
      if (!(req.headers["content-type"] || "").includes("application/json")) {
        throw httpError(415, "Content-Type must be application/json.");
      }
      body = await readJson(req);
    }
    return r.handler({ req, res, params: m.groups || {}, user, body, url });
  }
  throw httpError(404, "Not found.");
}

/* ------------------------------------------------------------------ */
/* API: config + auth                                                  */
/* ------------------------------------------------------------------ */
route("GET", "/api/config", null, ({ res }) => {
  send(res, 200, { maxFileBytes: MAX_FILE_BYTES, allowedExtensions: [...ALLOWED_EXT] });
});

route("POST", "/api/signup", null, ({ res, body }) => {
  const name = String(body.name ?? "").trim();
  const username = String(body.username ?? "").trim();
  const password = String(body.password ?? "");
  if (name.length < 2 || name.length > 80) throw httpError(400, "Please enter your full name.");
  if (!/^[A-Za-z0-9_.-]{3,30}$/.test(username)) {
    throw httpError(400, "Username must be 3-30 characters: letters, numbers, dot, dash or underscore.");
  }
  if (password.length < 6 || password.length > 100) throw httpError(400, "Password must be 6-100 characters.");
  if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    throw httpError(409, "That username is already taken.");
  }
  const user = {
    id: newId("u"), name, username, passwordHash: hashPassword(password),
    role: "student", createdAt: new Date().toISOString()
  };
  db.users.push(user);
  saveDb();
  startSession(res, user.id);
  send(res, 201, { user: publicUser(user) });
});

route("POST", "/api/login", null, ({ req, res, body }) => {
  const ip = req.socket.remoteAddress || "unknown";
  if (isThrottled(ip)) throw httpError(429, "Too many failed attempts. Please wait a few minutes and try again.");
  const username = String(body.username ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const role = String(body.role ?? "");
  const user = db.users.find((u) => u.username.toLowerCase() === username && u.role === role);
  // Always run a hash check so response time doesn't reveal whether the username exists.
  const ok = user ? verifyPassword(password, user.passwordHash) : (hashPassword(password), false);
  if (!ok) {
    recordFailure(ip);
    throw httpError(401, "Invalid username, password, or role.");
  }
  loginFailures.delete(ip);
  startSession(res, user.id);
  send(res, 200, { user: publicUser(user) });
});

route("POST", "/api/logout", null, ({ req, res }) => {
  endSession(req, res);
  send(res, 200, { ok: true });
});

route("GET", "/api/me", "any", ({ res, user }) => {
  send(res, 200, { user: publicUser(user) });
});

/* ------------------------------------------------------------------ */
/* API: activities                                                     */
/* ------------------------------------------------------------------ */
route("GET", "/api/activities", "any", ({ res, user }) => {
  const sorted = [...db.activities].sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
  if (user.role === "teacher") {
    const total = students().length;
    return send(res, 200, {
      activities: sorted.map((a) => {
        const subs = db.submissions.filter((s) => s.activityId === a.id);
        return { ...a, studentCount: total, submittedCount: subs.length, gradedCount: subs.filter(isGraded).length };
      })
    });
  }
  send(res, 200, {
    activities: sorted.map((a) => {
      const sub = findSub(a.id, user.id);
      return { ...a, status: statusOf(a, sub), submission: sub ? publicSub(sub) : null };
    })
  });
});

route("POST", "/api/activities", "teacher", ({ res, body }) => {
  const activity = { id: newId("a"), ...parseActivity(body), createdAt: new Date().toISOString() };
  db.activities.push(activity);
  saveDb();
  send(res, 201, { activity });
});

route("PUT", "/api/activities/:id", "teacher", ({ res, params, body }) => {
  const activity = findActivity(params.id);
  if (!activity) throw httpError(404, "Activity not found.");
  Object.assign(activity, parseActivity(body));
  saveDb();
  send(res, 200, { activity });
});

route("DELETE", "/api/activities/:id", "teacher", ({ res, params }) => {
  const activity = findActivity(params.id);
  if (!activity) throw httpError(404, "Activity not found.");
  db.submissions.filter((s) => s.activityId === activity.id).forEach((s) => removeStoredFile(s.storedName));
  db.submissions = db.submissions.filter((s) => s.activityId !== activity.id);
  db.activities = db.activities.filter((a) => a.id !== activity.id);
  saveDb();
  send(res, 200, { ok: true });
});

/* ------------------------------------------------------------------ */
/* API: submissions                                                    */
/* ------------------------------------------------------------------ */
route("GET", "/api/stats", "teacher", ({ res }) => {
  const list = students();
  const now = new Date();
  let missing = 0;
  for (const a of db.activities) {
    if (new Date(a.dueDate) < now) {
      for (const s of list) if (!findSub(a.id, s.id)) missing++;
    }
  }
  send(res, 200, {
    activities: db.activities.length,
    students: list.length,
    submissions: db.submissions.length,
    expectedSubmissions: list.length * db.activities.length,
    awaitingGrade: db.submissions.filter((s) => !isGraded(s)).length,
    missing
  });
});

route("GET", "/api/activities/:id/submissions", "teacher", ({ res, params }) => {
  const activity = findActivity(params.id);
  if (!activity) throw httpError(404, "Activity not found.");
  const rows = students()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((s) => {
      const sub = findSub(activity.id, s.id);
      return { student: { id: s.id, name: s.name }, status: statusOf(activity, sub), submission: sub ? publicSub(sub) : null };
    });
  send(res, 200, { activity, rows });
});

route("POST", "/api/activities/:id/submission", "student", ({ res, params, user, body }) => {
  const activity = findActivity(params.id);
  if (!activity) throw httpError(404, "Activity not found.");
  const existing = findSub(activity.id, user.id);
  if (isGraded(existing)) throw httpError(409, "This work was already graded and can no longer be changed.");

  const fileName = cleanFileName(body.fileName);
  const ext = path.extname(fileName).toLowerCase();
  if (!fileName || !ALLOWED_EXT.has(ext)) {
    throw httpError(400, "That file type is not allowed. Allowed: " + [...ALLOWED_EXT].join(", "));
  }
  const b64 = String(body.fileData ?? "").replace(/^data:[^,]*,/, "");
  if (b64.length > Math.ceil((MAX_FILE_BYTES * 4) / 3) + 8) throw httpError(413, "File is too large (max 5 MB).");
  const buf = Buffer.from(b64, "base64");
  if (buf.length === 0) throw httpError(400, "The file is empty.");
  if (buf.length > MAX_FILE_BYTES) throw httpError(413, "File is too large (max 5 MB).");
  const note = String(body.note ?? "").trim();
  if (note.length > 1000) throw httpError(400, "Note is too long (max 1000 characters).");

  const storedName = crypto.randomBytes(16).toString("hex");
  fs.writeFileSync(path.join(UPLOAD_DIR, storedName), buf);

  const fields = {
    fileName, storedName, fileSize: buf.length, note,
    submittedAt: new Date().toISOString(), grade: null, feedback: "", gradedAt: null
  };
  let sub = existing;
  if (existing) {
    removeStoredFile(existing.storedName);
    Object.assign(existing, fields);
  } else {
    sub = { id: newId("s"), activityId: activity.id, studentId: user.id, ...fields };
    db.submissions.push(sub);
  }
  saveDb();
  send(res, existing ? 200 : 201, { submission: publicSub(sub), status: statusOf(activity, sub) });
});

route("PUT", "/api/submissions/:id/review", "teacher", ({ res, params, body }) => {
  const sub = db.submissions.find((s) => s.id === params.id);
  if (!sub) throw httpError(404, "Submission not found.");
  const activity = findActivity(sub.activityId);
  const grade = Number(body.grade);
  const feedback = String(body.feedback ?? "").trim();
  if (body.grade === "" || body.grade === null || !Number.isFinite(grade) || grade < 0 || grade > activity.points) {
    throw httpError(400, `Grade must be a number from 0 to ${activity.points}.`);
  }
  if (feedback.length > 2000) throw httpError(400, "Feedback is too long (max 2000 characters).");
  sub.grade = grade;
  sub.feedback = feedback;
  sub.gradedAt = new Date().toISOString();
  saveDb();
  send(res, 200, { submission: publicSub(sub), status: statusOf(activity, sub) });
});

route("GET", "/api/submissions/:id/file", "any", ({ res, params, user }) => {
  const sub = db.submissions.find((s) => s.id === params.id);
  // Students can only download their own file; others get "not found" rather than "forbidden".
  if (!sub || (user.role === "student" && sub.studentId !== user.id)) throw httpError(404, "File not found.");
  const filePath = path.join(UPLOAD_DIR, sub.storedName);
  let stat;
  try { stat = fs.statSync(filePath); } catch (e) { throw httpError(404, "File not found."); }
  const ascii = sub.fileName.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  res.writeHead(200, {
    "Content-Type": "application/octet-stream",
    "Content-Length": stat.size,
    "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(sub.fileName)}`,
    "Cache-Control": "private, no-store"
  });
  fs.createReadStream(filePath).pipe(res);
});

/* ------------------------------------------------------------------ */
/* Static files                                                        */
/* ------------------------------------------------------------------ */
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

function serveStatic(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") throw httpError(405, "Method not allowed.");
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch (e) { throw httpError(400, "Bad request."); }
  if (rel.includes("\0")) throw httpError(400, "Bad request.");
  if (rel === "/") rel = "/index.html";
  const filePath = path.join(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) throw httpError(403, "Forbidden.");
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Content-Length": stat.size,
      "Cache-Control": "no-cache"
    });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

/* ------------------------------------------------------------------ */
/* HTTP server                                                         */
/* ------------------------------------------------------------------ */
function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; " +
    "font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; " +
    "frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
  );
}

const server = http.createServer(async (req, res) => {
  setSecurityHeaders(res);
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
    else serveStatic(req, res, url);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) send(res, status, { error: status === 500 ? "Internal server error." : err.message });
    else res.end();
  }
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") console.error(`Port ${PORT} is already in use. Start with another port, e.g. PORT=3001 node server.js`);
  else console.error(err);
  process.exit(1);
});

server.listen(PORT, () => {
  console.log(`STSMS is running at http://localhost:${PORT}`);
  console.log("Demo logins -> teacher / teacher123   student1 / student123");
});
