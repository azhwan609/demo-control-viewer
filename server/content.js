export const DEFAULT_CONTENT = Object.freeze({
  title: "نمایش آموزشی",
  subtitle: "پیش‌نمایش محتوای نمونه",
  description: "این صفحه فقط برای نمایش آزمایشی ساخته شده است.",
  labelA: "عنوان نمونه",
  valueA: "مورد نمایشی A",
  labelB: "شناسهٔ آزمایشی",
  valueB: "DEMO-0001",
  demoAmount: "۱٬۰۰۰٬۰۰۰",
  imageA: null,
  imageB: null,
  updatedAt: null
});

const TEXT_LIMITS = Object.freeze({
  title: 80,
  subtitle: 120,
  description: 280,
  labelA: 48,
  valueA: 120,
  labelB: 48,
  valueB: 120,
  demoAmount: 40
});

const ALLOWED_KEYS = new Set([...Object.keys(TEXT_LIMITS), "imageA", "imageB"]);
const MAX_IMAGE_BYTES = 1_250 * 1024;
const MAX_DATA_URL_LENGTH = Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 64;
const SENSITIVE_TEXT = /(\b(?:cvv|cvc|otp|iban|shaba|bank|card|payment|transfer|transaction|receipt)\b|شماره\s*(?:کارت|حساب|شبا)|رمز|رمزیکبارمصرف|پرداخت|واریز|انتقال|تراکنش|شاپرک|رسید|بانک|کارت)/iu;
const LONG_DIGIT_RUN = /(?:[0-9۰-۹٠-٩][\s-]*){16,}/u;
const IRAN_IBAN = /\bIR\s*[0-9۰-۹٠-٩](?:\s*[0-9۰-۹٠-٩]){23}\b/iu;

function hasValidImageSignature(mime, bytes) {
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mime === "image/webp") return bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  return false;
}

export function validateImageDataUrl(value) {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || value.length > MAX_DATA_URL_LENGTH) {
    throw new Error("حجم تصویر از حد مجاز بیشتر است.");
  }

  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/u.exec(value);
  if (!match) throw new Error("فقط تصویر JPEG، PNG یا WebP مجاز است.");

  const [, mime, base64] = match;
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES || bytes.toString("base64") !== base64) {
    throw new Error("فایل تصویر معتبر نیست یا بیش از ۱٫۲۵ مگابایت است.");
  }
  if (!hasValidImageSignature(mime, bytes)) throw new Error("ساختار تصویر با نوع فایل اعلام‌شده هم‌خوانی ندارد.");
  return value;
}

export function validateContentPatch(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("دادهٔ ارسالی معتبر نیست.");
  }

  const keys = Object.keys(input);
  if (keys.some((key) => !ALLOWED_KEYS.has(key))) throw new Error("یکی از فیلدهای ارسالی مجاز نیست.");
  if (keys.length === 0) throw new Error("تغییری برای ذخیره ارسال نشده است.");

  const patch = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === "imageA" || key === "imageB") {
      patch[key] = validateImageDataUrl(value);
      continue;
    }

    if (typeof value !== "string") throw new Error("مقدار فیلدها باید متن باشد.");
    const normalized = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, "").trim();
    if (normalized.length > TEXT_LIMITS[key]) throw new Error(`طول «${key}» بیش از حد مجاز است.`);
    if (SENSITIVE_TEXT.test(normalized) || LONG_DIGIT_RUN.test(normalized) || IRAN_IBAN.test(normalized)) {
      throw new Error("این محیط دمو برای اطلاعات بانکی، پرداخت یا شناسه‌های حساس طراحی نشده است.");
    }
    patch[key] = normalized;
  }
  return patch;
}

export function mergeContent(current, patch, updatedAt = new Date().toISOString()) {
  return { ...DEFAULT_CONTENT, ...current, ...patch, updatedAt };
}
