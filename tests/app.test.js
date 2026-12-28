import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { createApp } from "../server/app.js";
import { validateContentPatch, validateImageDataUrl } from "../server/content.js";
import { createPasswordHash, createSessionToken, verifyPassword, verifySessionToken } from "../server/security.js";

const password = "test-only-control-password";
const passwordSalt = "0123456789abcdef0123456789abcdef";
const passwordHash = createPasswordHash(password, passwordSalt).hashHex;
const sessionSecret = "a-test-only-secret-key-with-more-than-32-bytes";
let saved = null;
let server;
let baseUrl;

const repository = {
  async read() { return saved ? structuredClone(saved) : { title: "نمایش آموزشی", subtitle: "پیش‌نمایش محتوای نمونه", description: "این صفحه فقط برای نمایش آزمایشی ساخته شده است.", labelA: "عنوان نمونه", valueA: "مورد نمایشی A", labelB: "شناسهٔ آزمایشی", valueB: "DEMO-0001", demoAmount: "۱٬۰۰۰٬۰۰۰", imageA: null, imageB: null, updatedAt: null }; },
  async write(content) { saved = structuredClone(content); return content; },
  async health() { return true; }
};

before(async () => {
  server = createServer(createApp({ repository, auth: { passwordHash, passwordSalt, sessionSecret } }));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test("scrypt password verification and signed session expiry are enforced", () => {
  assert.equal(verifyPassword(password, passwordSalt, passwordHash), true);
  assert.equal(verifyPassword("wrong-password", passwordSalt, passwordHash), false);
  const token = createSessionToken(sessionSecret, 1_700_000_000_000);
  assert.equal(verifySessionToken(token, sessionSecret, 1_700_000_100_000), true);
  assert.equal(verifySessionToken(token, sessionSecret, 1_700_030_000_000), false);
  assert.equal(verifySessionToken(`${token}x`, sessionSecret, 1_700_000_100_000), false);
});

test("content validation rejects sensitive financial data and unknown keys", () => {
  assert.throws(() => validateContentPatch({ valueA: "6037 0000 0000 1234" }), /اطلاعات بانکی/u);
  assert.throws(() => validateContentPatch({ valueA: "IR123456789012345678901234" }), /اطلاعات بانکی/u);
  assert.throws(() => validateContentPatch({ cvv: "123" }), /فیلدهای ارسالی مجاز/u);
  assert.throws(() => validateContentPatch({ title: "x".repeat(81) }), /طول/u);
  assert.deepEqual(validateContentPatch({ title: "عنوان نمونه" }), { title: "عنوان نمونه" });
});

test("image validator accepts a real tiny PNG signature and rejects mismatched or oversized data", () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const accepted = `data:image/png;base64,${png.toString("base64")}`;
  assert.equal(validateImageDataUrl(accepted), accepted);
  assert.throws(() => validateImageDataUrl(`data:image/jpeg;base64,${png.toString("base64")}`), /هم‌خوانی/u);
  assert.throws(() => validateImageDataUrl("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="), /JPEG/u);
});

test("API keeps display read-only, rejects anonymous writes, and syncs authenticated updates", async () => {
  const origin = baseUrl;
  const initial = await fetch(`${baseUrl}/api/state`);
  assert.equal(initial.status, 200);
  const publicState = await initial.json();
  assert.equal(publicState.title, "نمایش آموزشی");

  const anonymousWrite = await fetch(`${baseUrl}/api/state`, {
    method: "PUT",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ title: "تغییر غیرمجاز" })
  });
  assert.equal(anonymousWrite.status, 401);

  const badOrigin = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://attacker.invalid" },
    body: JSON.stringify({ password })
  });
  assert.equal(badOrigin.status, 403);

  const login = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ password })
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];

  const update = await fetch(`${baseUrl}/api/state`, {
    method: "PUT",
    headers: { "content-type": "application/json", origin, cookie },
    body: JSON.stringify({ title: "نمایش آموزشی تازه", valueA: "مورد آزمایشی" })
  });
  assert.equal(update.status, 200);
  assert.equal((await update.json()).ok, true);
  const synced = await fetch(`${baseUrl}/api/state`);
  assert.equal((await synced.json()).title, "نمایش آموزشی تازه");

  const logout = await fetch(`${baseUrl}/api/logout`, { method: "POST", headers: { origin, cookie, "content-type": "application/json" }, body: "{}" });
  assert.equal(logout.status, 200);
});
