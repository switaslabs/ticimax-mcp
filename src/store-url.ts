/**
 * Mağaza adresinin (TICIMAX_STORE_URL) doğrulanması ve normalleştirilmesi.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 *
 * Ticimax'ta API ayrı bir sunucuda değil, her mağazanın kendi alan adında
 * çalışır: https://www.magazaniz.com/Servis/UrunServis.svc
 *
 * Sunucu, kullanıcının verdiği bir adrese istek attığı için (özellikle uzak
 * modda) adres sıkı denetlenir: yalnızca https, standart port, IP adresi ve
 * yerel/özel ağ adları yasak. Böylece sunucu iç ağa erişen bir vekile
 * (SSRF) dönüşemez. DNS ile özel IP'ye çözülen adlar ayrıca isteğin hemen
 * öncesinde engellenir (bkz. assertPublicHost).
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export class StoreUrlError extends Error {
  override name = "StoreUrlError";
}

const BLOCKED_SUFFIXES = [".local", ".localhost", ".internal", ".intranet", ".lan", ".home", ".corp", ".test", ".example", ".invalid", ".onion"];

/**
 * Kullanıcının yazdığı adresi "https://alan.adi" biçimine getirir.
 * "magazam.com", "https://www.magazam.com/", "https://www.magazam.com/Servis/UrunServis.svc?wsdl"
 * gibi girdilerin hepsini kabul eder; yol, sorgu ve parça atılır.
 */
export function normalizeStoreUrl(input: string): string {
  let raw = (input ?? "").trim();
  if (!raw) throw new StoreUrlError("Mağaza adresi boş olamaz.");
  if (raw.length > 255) throw new StoreUrlError("Mağaza adresi çok uzun.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new StoreUrlError(`Geçersiz mağaza adresi: ${input}`);
  }
  if (u.protocol !== "https:") throw new StoreUrlError("Mağaza adresi https:// ile başlamalıdır (Ticimax servisleri yalnızca TLS üzerinden kullanılır).");
  if (u.username || u.password) throw new StoreUrlError("Mağaza adresi kullanıcı adı/parola içeremez.");
  if (u.port && u.port !== "443") throw new StoreUrlError("Mağaza adresinde özel port kullanılamaz.");

  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (isIP(host.replace(/^\[|\]$/g, ""))) throw new StoreUrlError("Mağaza adresi bir IP adresi olamaz; alan adını yazın (ör. www.magazaniz.com).");
  if (!host.includes(".")) throw new StoreUrlError("Mağaza adresi tam bir alan adı olmalıdır (ör. www.magazaniz.com).");
  if (host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new StoreUrlError("Yerel veya özel ağ adresleri mağaza adresi olarak kullanılamaz.");
  }
  if (!/^[a-z0-9.-]+$/.test(host) || host.split(".").some((l) => !l || l.length > 63 || l.startsWith("-") || l.endsWith("-"))) {
    throw new StoreUrlError("Mağaza alan adı geçersiz karakter içeriyor. Türkçe karakterli alan adlarında punycode (xn--...) biçimini kullanın.");
  }
  return `https://${host}`;
}

/** IPv4/IPv6 adresi özel, yerel, ayrılmış ya da çok noktaya yayın aralığında mı? */
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number, number, number];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    if (s === "::" || s === "::1") return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (mapped) return isPrivateAddress(mapped[1]!);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s) || s.startsWith("64:ff9b:") || s.startsWith("2001:db8");
  }
  return true;
}

export type Resolver = (host: string) => Promise<string[]>;

const defaultResolver: Resolver = async (host) => (await lookup(host, { all: true, verbatim: true })).map((r) => r.address);

/** Alan adının yalnızca herkese açık IP adreslerine çözüldüğünü doğrular. */
export async function assertPublicHost(storeUrl: string, resolve: Resolver = defaultResolver): Promise<void> {
  const host = new URL(storeUrl).hostname;
  let addrs: string[];
  try {
    addrs = await resolve(host);
  } catch {
    throw new StoreUrlError(`Mağaza alan adı çözümlenemedi: ${host}`);
  }
  if (addrs.length === 0) throw new StoreUrlError(`Mağaza alan adı çözümlenemedi: ${host}`);
  if (addrs.some(isPrivateAddress)) throw new StoreUrlError(`Mağaza alan adı (${host}) özel/yerel bir ağ adresine çözülüyor; bu adrese bağlanılmaz.`);
}
