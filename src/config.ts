/**
 * Yapılandırma — ortam değişkenlerinden okunur.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 *
 * İki parçadan oluşur:
 *  - Mağaza bilgileri (Store): mağaza adresi + Ticimax web servis yetki kodu.
 *    Yerel (stdio) modda TICIMAX_STORE_URL / TICIMAX_API_KEY'den gelir. Uzak
 *    modda her kullanıcı kendi mağaza bilgisini bağlantı (OAuth) ekranında girer.
 *  - Güvenlik ve çalışma ayarları (Settings): mod, izinler, zaman aşımı...
 *
 * Gizli bilgilerin varsayılan değeri yoktur; asla loglanmaz ve modele geri
 * gönderilmez (bkz. `publicConfig`).
 */
import { z } from "zod";
import { normalizeStoreUrl, StoreUrlError } from "./store-url.js";

export type Mode = "readonly" | "write" | "full";
export const MODES: Mode[] = ["readonly", "write", "full"];

export interface Store {
  /** Normalleştirilmiş kök adres, ör. https://www.magazaniz.com */
  storeUrl: string;
  /** Ticimax web servis yetki kodu (SOAP çağrılarındaki UyeKodu). */
  apiKey: string;
}

export interface Settings {
  mode: Mode;
  allowExternal: boolean;
  allowSensitive: boolean;
  /** true = yanıtlardaki müşteri kişisel verileri (ad, e-posta, telefon, adres...) maskelenir. */
  maskPersonalData: boolean;
  /** Ayrı araç olarak açılacak servis grupları ("all" ya da grup adları). */
  toolsets: string[];
  timeoutMs: number;
  maxResponseChars: number;
  logLevel: "error" | "warn" | "info" | "debug";
}

export type Config = Store & Settings;

export class ConfigError extends Error {
  override name = "ConfigError";
}

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v.trim() === "") return def;
      const s = v.trim().toLowerCase();
      if (["1", "true", "yes", "on", "evet"].includes(s)) return true;
      if (["0", "false", "no", "off", "hayir", "hayır"].includes(s)) return false;
      ctx.addIssue({ code: "custom", message: `true/false bekleniyordu, "${v}" geldi` });
      return z.NEVER;
    });

const list = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );

/** Ticimax yetki kodu: yazdırılabilir ASCII, boşluksuz, makul uzunlukta. XML'e güvenle yazılabilmesi için <>&"' yasak. */
export function validateApiKey(value: string | undefined, name = "TICIMAX_API_KEY"): string {
  const v = (value ?? "").trim();
  if (!v) throw new ConfigError(`${name} zorunludur (Ticimax yönetim paneli > Ayarlar > Web Servis > Yetki Kodu).`);
  if (v.length < 6) throw new ConfigError(`${name} çok kısa görünüyor.`);
  if (v.length > 256) throw new ConfigError(`${name} çok uzun görünüyor.`);
  if (!/^[\x21-\x7E]+$/.test(v) || /[<>&"']/.test(v)) throw new ConfigError(`${name} boşluk, ASCII dışı karakter ya da <>&"' içermemelidir.`);
  return v;
}

export function validateStoreUrl(value: string | undefined, name = "TICIMAX_STORE_URL"): string {
  if (!value || !value.trim()) throw new ConfigError(`${name} zorunludur (ör. https://www.magazaniz.com).`);
  try {
    return normalizeStoreUrl(value);
  } catch (err) {
    throw new ConfigError(`${name}: ${err instanceof StoreUrlError ? err.message : String(err)}`);
  }
}

const settingsSchema = z.object({
  TICIMAX_MODE: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim().toLowerCase() : "readonly"))
    .pipe(z.enum(["readonly", "write", "full"], { error: 'TICIMAX_MODE "readonly", "write" ya da "full" olmalıdır' })),
  TICIMAX_ALLOW_EXTERNAL: bool(false),
  TICIMAX_ALLOW_SENSITIVE: bool(false),
  TICIMAX_MASK_PERSONAL_DATA: bool(true),
  TICIMAX_TOOLSETS: list.transform((a) => a.map((s) => s.toLowerCase())),
  TICIMAX_TIMEOUT_MS: z.coerce.number({ error: "TICIMAX_TIMEOUT_MS sayı olmalıdır" }).int().min(1000, "en az 1000 olmalıdır").max(300_000, "en fazla 300000 olabilir").optional(),
  TICIMAX_MAX_RESPONSE_CHARS: z.coerce.number({ error: "TICIMAX_MAX_RESPONSE_CHARS sayı olmalıdır" }).int().min(2_000, "en az 2000 olmalıdır").max(2_000_000, "en fazla 2000000 olabilir").optional(),
  TICIMAX_LOG_LEVEL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim().toLowerCase() : "warn"))
    .pipe(z.enum(["error", "warn", "info", "debug"], { error: 'TICIMAX_LOG_LEVEL "error", "warn", "info" ya da "debug" olmalıdır' })),
});

/** Mağazadan bağımsız güvenlik/çalışma ayarlarını okur. */
export function loadSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  const parsed = settingsSchema.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `  - ${String(i.path[0] ?? "")}: ${i.message}`).join("\n");
    throw new ConfigError(`Geçersiz yapılandırma:\n${msg}`);
  }
  const e = parsed.data;
  return {
    mode: e.TICIMAX_MODE,
    allowExternal: e.TICIMAX_ALLOW_EXTERNAL,
    allowSensitive: e.TICIMAX_ALLOW_SENSITIVE,
    maskPersonalData: e.TICIMAX_MASK_PERSONAL_DATA,
    toolsets: e.TICIMAX_TOOLSETS,
    timeoutMs: e.TICIMAX_TIMEOUT_MS ?? 30_000,
    maxResponseChars: e.TICIMAX_MAX_RESPONSE_CHARS ?? 60_000,
    logLevel: e.TICIMAX_LOG_LEVEL,
  };
}

/** Ortam değişkenlerindeki mağaza bilgilerini okur (yerel/stdio modu ve tek mağazalı uzak mod). */
export function loadStore(env: NodeJS.ProcessEnv = process.env): Store {
  const errors: string[] = [];
  let storeUrl = "";
  let apiKey = "";
  try {
    storeUrl = validateStoreUrl(env.TICIMAX_STORE_URL);
  } catch (e) {
    errors.push((e as Error).message);
  }
  try {
    apiKey = validateApiKey(env.TICIMAX_API_KEY);
  } catch (e) {
    errors.push((e as Error).message);
  }
  if (errors.length) throw new ConfigError(`Geçersiz yapılandırma:\n${errors.map((m) => `  - ${m}`).join("\n")}`);
  return { storeUrl, apiKey };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return { ...loadStore(env), ...loadSettings(env) };
}

/** İki moddan daha kısıtlayıcı olanı (uzak modda kullanıcının seçimi, sunucu tavanını aşamaz). */
export function capMode(requested: Mode, ceiling: Mode): Mode {
  return MODES[Math.min(MODES.indexOf(requested), MODES.indexOf(ceiling))]!;
}

/** Modele/kullanıcıya gösterilmesi güvenli yapılandırma. Asla gizli bilgi içermez. */
export function publicConfig(c: Config) {
  return {
    magaza: c.storeUrl,
    mod: c.mode,
    musteriyeEtkiEdenIslemlerAcik: c.allowExternal,
    hassasIslemlerAcik: c.allowSensitive,
    kisiselVeriMaskeleme: c.maskPersonalData,
    acikGruplar: c.toolsets,
    yetkiKodu: `${c.apiKey.slice(0, 2)}…(gizlendi)`,
  };
}
