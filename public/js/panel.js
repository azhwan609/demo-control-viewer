const loginCard = document.getElementById("loginCard");
const adminApp = document.getElementById("adminApp");
const loginForm = document.getElementById("loginForm");
const loginMessage = document.getElementById("loginMessage");
const contentForm = document.getElementById("contentForm");
const saveMessage = document.getElementById("saveMessage");
const saveButton = document.getElementById("saveButton");
const logoutButton = document.getElementById("logoutButton");
const imageState = { imageA: null, imageB: null };
let initialState = null;
let dirty = false;
let etag = "";

const fieldNames = ["title", "subtitle", "description", "labelA", "valueA", "labelB", "valueB", "demoAmount"];
const byId = (id) => document.getElementById(id);

function setMessage(element, text, type = "") {
  element.textContent = text;
  element.classList.toggle("error", type === "error");
  element.classList.toggle("success", type === "success");
}

function showLogin(message = "") {
  loginCard.hidden = false;
  adminApp.hidden = true;
  setMessage(loginMessage, message, message ? "error" : "");
}

function showEditor() {
  loginCard.hidden = true;
  adminApp.hidden = false;
}

function applyState(state) {
  initialState = state;
  for (const key of fieldNames) byId(`${key}Input`).value = state[key] ?? "";
  imageState.imageA = state.imageA || null;
  imageState.imageB = state.imageB || null;
  renderPreview("imageA", imageState.imageA);
  renderPreview("imageB", imageState.imageB);
  dirty = false;
}

function renderPreview(key, dataUrl) {
  const image = byId(`${key}Preview`);
  const empty = byId(`${key}Empty`);
  if (dataUrl) {
    image.src = dataUrl;
    image.hidden = false;
    empty.hidden = true;
  } else {
    image.removeAttribute("src");
    image.hidden = true;
    empty.hidden = false;
  }
}

async function loadAuth() {
  try {
    const response = await fetch("/api/auth", { cache: "no-store", credentials: "same-origin" });
    const auth = await response.json();
    if (!auth.configured) {
      showLogin("ورود مدیر هنوز روی سرویس پیکربندی نشده است.");
      return;
    }
    if (!auth.authenticated) {
      showLogin();
      return;
    }
    showEditor();
    await loadContent();
  } catch {
    showLogin("اتصال به سرور برقرار نشد؛ صفحه را دوباره بارگیری کنید.");
  }
}

async function loadContent() {
  const response = await fetch("/api/state", { cache: "no-store", credentials: "same-origin" });
  if (!response.ok) throw new Error("محتوای ذخیره‌شده دریافت نشد.");
  etag = response.headers.get("ETag") || etag;
  applyState(await response.json());
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(loginMessage, "در حال بررسی…");
  const password = byId("passwordInput").value;
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ password })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "ورود ناموفق بود.");
    byId("passwordInput").value = "";
    showEditor();
    await loadContent();
  } catch (error) {
    setMessage(loginMessage, error.message || "ورود انجام نشد.", "error");
  }
});

contentForm.addEventListener("input", () => { dirty = true; });

async function toSafeDataUrl(file) {
  const accepted = new Set(["image/jpeg", "image/png", "image/webp"]);
  if (!accepted.has(file.type)) throw new Error("فقط JPEG، PNG یا WebP مجاز است.");
  if (file.size > 8 * 1024 * 1024) throw new Error("فایل انتخابی برای بهینه‌سازی باید حداکثر ۸ مگابایت باشد.");

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("بهینه‌سازی تصویر در این مرورگر در دسترس نیست.");
  context.fillStyle = "#f3f8fd";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  let quality = 0.86;
  let dataUrl = canvas.toDataURL("image/webp", quality);
  while (dataUrl.length > 1_750_000 && quality > 0.48) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL("image/webp", quality);
  }
  if (dataUrl.length > 1_750_000) throw new Error("حجم تصویر پس از بهینه‌سازی هنوز بیش از حد مجاز است.");
  return dataUrl;
}

for (const key of ["imageA", "imageB"]) {
  byId(`${key}Input`).addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setMessage(saveMessage, "در حال آماده‌سازی تصویر…");
    try {
      imageState[key] = await toSafeDataUrl(file);
      renderPreview(key, imageState[key]);
      dirty = true;
      setMessage(saveMessage, "تصویر آماده است؛ برای انتشار، ذخیره را بزنید.");
    } catch (error) {
      event.target.value = "";
      setMessage(saveMessage, error.message || "آماده‌سازی تصویر ناموفق بود.", "error");
    }
  });

  byId(`remove${key === "imageA" ? "ImageA" : "ImageB"}`).addEventListener("click", () => {
    imageState[key] = null;
    byId(`${key}Input`).value = "";
    renderPreview(key, null);
    dirty = true;
    setMessage(saveMessage, "تصویر برای حذف علامت خورد؛ با ذخیره اعمال می‌شود.");
  });
}

contentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  saveButton.disabled = true;
  setMessage(saveMessage, "در حال ذخیره روی سرور…");
  const patch = {};
  for (const key of fieldNames) patch[key] = byId(`${key}Input`).value;
  patch.imageA = imageState.imageA;
  patch.imageB = imageState.imageB;

  try {
    const response = await fetch("/api/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(patch)
    });
    const result = await response.json();
    if (response.status === 401) {
      showLogin("نشست پایان یافته است؛ دوباره وارد شوید.");
      throw new Error("لطفاً دوباره وارد پنل شوید.");
    }
    if (!response.ok) throw new Error(result.error || "ذخیره انجام نشد.");
    dirty = false;
    setMessage(saveMessage, "ذخیره شد؛ نمایشگرها به‌طور خودکار به‌روز می‌شوند.", "success");
    await loadContent();
  } catch (error) {
    setMessage(saveMessage, error.message || "ذخیره ناموفق بود.", "error");
  } finally {
    saveButton.disabled = false;
  }
});

logoutButton.addEventListener("click", async () => {
  try {
    await fetch("/api/logout", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: "{}" });
  } finally {
    showLogin("از پنل خارج شدید.");
  }
});

async function checkForRemoteUpdate() {
  if (adminApp.hidden) return;
  try {
    const headers = etag ? { "If-None-Match": etag } : {};
    const response = await fetch("/api/state", { headers, cache: "no-store", credentials: "same-origin" });
    if (response.status === 304) return;
    if (!response.ok) return;
    const nextEtag = response.headers.get("ETag") || "";
    if (nextEtag && nextEtag !== etag) {
      etag = nextEtag;
      const incoming = await response.json();
      if (dirty) {
        setMessage(saveMessage, "تغییر تازه‌ای از دستگاه دیگری ذخیره شده؛ فرم فعلی شما دست‌نخورده مانده است.");
      } else {
        applyState(incoming);
        setMessage(saveMessage, "محتوا از دستگاه دیگر همگام شد.");
      }
    }
  } catch {
    // A brief network interruption does not replace local form content.
  }
}

window.setInterval(checkForRemoteUpdate, 4_000);
loadAuth();
