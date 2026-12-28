const elements = {
  title: document.getElementById("pageTitle"),
  subtitle: document.getElementById("pageSubtitle"),
  description: document.getElementById("pageDescription"),
  labelA: document.getElementById("labelA"),
  valueA: document.getElementById("valueA"),
  labelB: document.getElementById("labelB"),
  valueB: document.getElementById("valueB"),
  amount: document.getElementById("demoAmount"),
  updatedAt: document.getElementById("updatedAt"),
  status: document.getElementById("syncStatus"),
  dot: document.getElementById("syncDot")
};
let etag = "";
let lastState = null;

function setConnection(online, message) {
  elements.status.textContent = message;
  elements.dot.classList.toggle("online", online);
  elements.dot.classList.toggle("offline", !online);
}

function renderImage(key, dataUrl) {
  const image = document.getElementById(key);
  const placeholder = document.getElementById(`${key}Placeholder`);
  if (typeof dataUrl === "string" && dataUrl.startsWith("data:image/")) {
    if (image.src !== dataUrl) image.src = dataUrl;
    image.hidden = false;
    placeholder.hidden = true;
  } else {
    image.removeAttribute("src");
    image.hidden = true;
    placeholder.hidden = false;
  }
}

function formatDate(value) {
  if (!value) return "هنوز به‌روزرسانی ثبت نشده";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "زمان به‌روزرسانی نامشخص";
  return `آخرین ذخیره: ${new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(date)}`;
}

function render(state) {
  if (!state || typeof state !== "object") return;
  elements.title.textContent = state.title || "نمایش آموزشی";
  elements.subtitle.textContent = state.subtitle || "";
  elements.description.textContent = state.description || "";
  elements.labelA.textContent = state.labelA || "عنوان نمونه";
  elements.valueA.textContent = state.valueA || "—";
  elements.labelB.textContent = state.labelB || "شناسهٔ آزمایشی";
  elements.valueB.textContent = state.valueB || "—";
  elements.amount.textContent = state.demoAmount || "—";
  elements.updatedAt.textContent = formatDate(state.updatedAt);
  renderImage("imageA", state.imageA);
  renderImage("imageB", state.imageB);
  lastState = state;
}

async function refresh() {
  try {
    const headers = etag ? { "If-None-Match": etag } : {};
    const response = await fetch("/api/state", { headers, cache: "no-store", credentials: "same-origin" });
    if (response.status === 304) {
      setConnection(true, "سرور متصل است؛ محتوا به‌روز است.");
      return;
    }
    if (!response.ok) throw new Error("state_unavailable");
    etag = response.headers.get("ETag") || etag;
    render(await response.json());
    setConnection(true, "آخرین محتوای ذخیره‌شده از سرور دریافت شد.");
  } catch {
    setConnection(false, lastState ? "اتصال قطع است؛ آخرین محتوای دریافت‌شده باقی مانده." : "اتصال برقرار نشد؛ در حال تلاش دوباره…");
  }
}

refresh();
window.setInterval(refresh, 3_000);
