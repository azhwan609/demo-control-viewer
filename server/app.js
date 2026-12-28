import express from "express";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { DEFAULT_CONTENT, mergeContent, validateContentPatch } from "./content.js";
import { cookieValue, createSessionToken, verifyPassword, verifySessionToken } from "./security.js";

const publicDir = fileURLToPath(new URL("../public/", import.meta.url));
const panelPath = path.join(publicDir, "panel.html");
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 6;

function cookieName(req) {
  return req.secure ? "__Host-demo_session" : "demo_session";
}

function setSessionCookie(res, req, token) {
  const secure = Boolean(req.secure);
  const name = cookieName(req);
  res.append("Set-Cookie", `${name}=${encodeURIComponent(token)}; Path=/; Max-Age=28800; HttpOnly; SameSite=${secure ? "None" : "Lax"}${secure ? "; Secure" : ""}`);
}

function clearSessionCookie(res, req) {
  const secure = Boolean(req.secure);
  const name = cookieName(req);
  res.append("Set-Cookie", `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=${secure ? "None" : "Lax"}${secure ? "; Secure" : ""}`);
}

function isAuthenticated(req, auth, now) {
  const token = cookieValue(req.headers.cookie, cookieName(req));
  return verifySessionToken(token, auth.sessionSecret, now());
}

function matchesOrigin(req) {
  const origin = req.get("origin");
  if (!origin) return false;
  try {
    const forwardedHost = req.get("x-forwarded-host")?.split(",")[0].trim();
    const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0].trim();
    const host = forwardedHost || req.get("host");
    const protocol = forwardedProto || req.protocol;
    return new URL(origin).origin === `${protocol}://${host}`;
  } catch {
    return false;
  }
}

function safeLogCode(error) {
  const code = typeof error?.code === "string" && /^[A-Z0-9_]{1,32}$/u.test(error.code) ? error.code : "REQUEST_FAILED";
  return code;
}

export function createApp({ repository, auth = {}, now = () => Date.now() }) {
  if (!repository) throw new Error("A repository is required.");
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Content-Security-Policy": "default-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'"
    });
    next();
  });
  app.use(express.json({ limit: "5mb", strict: true }));

  const attempts = new Map();
  function loginLimited(req) {
    const key = req.ip || "unknown";
    const current = attempts.get(key) ?? { count: 0, resetAt: now() + LOGIN_WINDOW_MS };
    if (current.resetAt <= now()) {
      current.count = 0;
      current.resetAt = now() + LOGIN_WINDOW_MS;
    }
    current.count += 1;
    attempts.set(key, current);
    if (attempts.size > 2_000) {
      for (const [storedKey, entry] of attempts) if (entry.resetAt <= now()) attempts.delete(storedKey);
    }
    return current;
  }

  app.get("/healthz", async (_req, res) => {
    try {
      await repository.health();
      res.status(200).json({ ok: true });
    } catch (error) {
      console.error("health check failed", safeLogCode(error));
      res.status(503).json({ ok: false });
    }
  });

  app.get("/api/auth", (req, res) => {
    res.set("Cache-Control", "no-store").json({
      authenticated: isAuthenticated(req, auth, now),
      configured: Boolean(auth.passwordHash && auth.passwordSalt && auth.sessionSecret)
    });
  });

  app.post("/api/login", (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!matchesOrigin(req)) return res.status(403).json({ error: "درخواست ورود از مبدأ معتبر ارسال نشده است." });
    const attempt = loginLimited(req);
    if (attempt.count > LOGIN_MAX_ATTEMPTS) {
      return res.status(429).json({ error: "تعداد تلاش‌ها زیاد است؛ ۱۵ دقیقه بعد دوباره امتحان کنید." });
    }
    if (!auth.passwordHash || !auth.passwordSalt || !auth.sessionSecret) {
      return res.status(503).json({ error: "ورود پنل هنوز پیکربندی نشده است." });
    }
    const password = req.body?.password;
    if (!verifyPassword(password, auth.passwordSalt, auth.passwordHash)) {
      return res.status(401).json({ error: "گذرواژه درست نیست." });
    }
    attempts.delete(req.ip || "unknown");
    setSessionCookie(res, req, createSessionToken(auth.sessionSecret, now()));
    return res.json({ ok: true });
  });

  app.post("/api/logout", (req, res) => {
    if (!matchesOrigin(req)) return res.status(403).json({ error: "درخواست خروج از مبدأ معتبر ارسال نشده است." });
    clearSessionCookie(res, req);
    return res.status(200).json({ ok: true });
  });

  app.get("/api/state", async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const state = await repository.read();
      const etag = `"${createHash("sha256").update(JSON.stringify(state)).digest("base64url")}"`;
      res.set("ETag", etag);
      if (req.get("if-none-match") === etag) return res.status(304).end();
      return res.json(state);
    } catch (error) {
      console.error("state read failed", safeLogCode(error));
      return res.status(503).json({ error: "خواندن محتوای نمایش در حال حاضر ممکن نیست." });
    }
  });

  app.put("/api/state", async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!matchesOrigin(req)) return res.status(403).json({ error: "درخواست از مبدأ معتبر ارسال نشده است." });
    if (!isAuthenticated(req, auth, now)) return res.status(401).json({ error: "برای ذخیره ابتدا وارد پنل شوید." });
    try {
      const patch = validateContentPatch(req.body);
      const existing = await repository.read();
      const next = mergeContent(existing, patch, new Date(now()).toISOString());
      await repository.write(next);
      return res.json({ ok: true, updatedAt: next.updatedAt });
    } catch (error) {
      if (error instanceof SyntaxError) return res.status(400).json({ error: "ساختار درخواست معتبر نیست." });
      if (error?.message && !error?.code) return res.status(400).json({ error: error.message });
      console.error("state write failed", safeLogCode(error));
      return res.status(503).json({ error: "ذخیره روی سرور انجام نشد؛ کمی بعد دوباره امتحان کنید." });
    }
  });

  app.get("/", (_req, res) => res.sendFile(path.join(publicDir, "index.html")));
  app.get("/panel", (_req, res) => res.sendFile(panelPath));
  app.use(express.static(publicDir, { index: false, dotfiles: "deny", etag: true, maxAge: "1h" }));
  app.use((_req, res) => res.status(404).send("صفحه پیدا نشد."));
  app.use((error, _req, res, _next) => {
    if (error?.type === "entity.too.large") return res.status(413).json({ error: "حجم درخواست از حد مجاز بیشتر است." });
    if (error instanceof SyntaxError) return res.status(400).json({ error: "ساختار JSON معتبر نیست." });
    console.error("request failed", safeLogCode(error));
    return res.status(500).json({ error: "خطای داخلی سرور." });
  });

  return app;
}

export { DEFAULT_CONTENT };
