/**
 * Yanıtların modele gönderilmeden önce sadeleştirilmesi ve kişisel verilerin maskelenmesi.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 *
 * - Ticimax DTO'ları çok sayıda boş alan içerir; null, boş metin, boş liste
 *   ve "0001-01-01" gibi boş tarihler atılır (yanıt boyutu ciddi küçülür).
 * - TICIMAX_MASK_PERSONAL_DATA=true (varsayılan) iken müşteri adı, e-posta,
 *   telefon, adres, T.C. kimlik no, IP, doğum tarihi, IBAN gibi alanlar
 *   KVKK'ya uygun biçimde kısmen maskelenir.
 * - Parola, kart numarası, yetki kodu gibi alanlar maskeleme ayarından
 *   bağımsız olarak her zaman gizlenir.
 */

/** Her zaman tamamen gizlenen alanlar (büyük/küçük harf duyarsız). */
const SECRET_FIELDS = new Set(["sifre", "apisifre", "kartno", "kartnumarasi", "cvc", "cvv", "uyekodu", "membercode", "password", "token", "accesstoken", "secret", "apikey"]);

/** Kişisel veri içeren alanlar (büyük/küçük harf duyarsız). */
const PERSONAL_FIELDS = new Set(
  [
    "Mail", "MailAddress", "Email", "EMail", "UyeMail", "MusteriMail", "AliciMail",
    "Telefon", "TelefonNo", "CepTelefonu", "Gsm", "UyeCep", "UyeTelefon", "AliciTelefon", "SiparisTeslimatTelefon", "AranacakTelefonNo", "MobilTelefon",
    "Adres", "AdresTarifi", "AcikAdres", "FaturaAdres", "FaturaAdresi", "TeslimatAdres", "TeslimatAdresi",
    "AdiSoyadi", "AdSoyad", "Isim", "Soyisim", "Ad", "Soyad", "UyeAdi", "UyeSoyadi", "AliciAdi", "AliciAdiSoyadi", "MusteriAdi", "MusteriAdiSoyadi",
    "IbanAdiSoyadi", "IbanIsimSoyisim", "KartUzerindekiIsim",
    "TCKimlikNo", "TcKimlikNo", "TCNo", "TcNo", "Tckn",
    "IBAN", "Iban",
    "DogumTarihi",
    "IPAdresi", "IpAdresi", "SonGirisIp",
  ].map((s) => s.toLowerCase()),
);

const EMPTY_DATES = /^0001-01-01(T00:00:00(\.0+)?)?Z?$/;

export interface ShapeOptions {
  maskPersonalData: boolean;
  /** false = boş alanlar da korunur. */
  compact?: boolean;
}

export function maskString(key: string, v: string): string {
  const s = v.trim();
  if (!s) return s;
  const k = key.toLowerCase();
  if (k.includes("mail") && s.includes("@")) {
    const [user, domain] = s.split("@") as [string, string];
    const dot = domain.lastIndexOf(".");
    const tld = dot > 0 ? domain.slice(dot) : "";
    return `${user.slice(0, 1)}***@${domain.slice(0, 1)}***${tld}`;
  }
  if (/tel|gsm|cep/.test(k)) {
    const digits = s.replace(/\D/g, "");
    return digits.length >= 4 ? `***${digits.slice(-2)}` : "***";
  }
  if (/iban|tc|ip/.test(k)) return s.length > 4 ? `${s.slice(0, 2)}***${s.slice(-2)}` : "***";
  if (k === "dogumtarihi") return "***";
  // Ad, soyad, adres: her kelimenin ilk harfi kalır.
  return s
    .split(/\s+/)
    .map((w) => (w.length <= 1 ? w : `${w.slice(0, 1)}***`))
    .join(" ");
}

function maskAll(key: string, v: unknown): unknown {
  if (typeof v === "string") return maskString(key, v);
  if (Array.isArray(v)) return v.map((x) => maskAll(key, x));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === "string" ? maskString(PERSONAL_FIELDS.has(k.toLowerCase()) ? k : key, x) : maskAll(k, x)]));
  return v;
}

export function shape(value: unknown, opts: ShapeOptions, key = ""): unknown {
  const compact = opts.compact !== false;
  if (value === null || value === undefined) return compact ? undefined : value;
  const k = key.toLowerCase();
  if (k && SECRET_FIELDS.has(k)) return "[GİZLENDİ]";
  if (Array.isArray(value)) {
    const arr = value.map((x) => shape(x, opts, key)).filter((x) => x !== undefined);
    return compact && arr.length === 0 ? undefined : arr;
  }
  if (typeof value === "object") {
    if (k && opts.maskPersonalData && PERSONAL_FIELDS.has(k)) return maskAll(key, shape(value, { ...opts, maskPersonalData: false }, ""));
    const out: Record<string, unknown> = {};
    for (const [kk, vv] of Object.entries(value as Record<string, unknown>)) {
      const s = shape(vv, opts, kk);
      if (s !== undefined) out[kk] = s;
    }
    return compact && Object.keys(out).length === 0 ? undefined : out;
  }
  if (typeof value === "string") {
    if (compact && (value === "" || EMPTY_DATES.test(value))) return undefined;
    if (k && opts.maskPersonalData && PERSONAL_FIELDS.has(k)) return maskString(key, value);
  }
  return value;
}
