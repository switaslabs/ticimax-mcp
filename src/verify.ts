/**
 * Mağaza adresi ve yetki kodunun gerçekten çalıştığını doğrular.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 *
 * Uzak modda bağlantı ekranında, kullanıcı mağaza bilgilerini girdiğinde
 * çağrılır. Yalnızca okuma yapan, küçük yanıtlı iki operasyon denenir;
 * Ticimax yetki kodları servis bazında yetkilendirilebildiği için biri
 * başarılıysa bilgi geçerli sayılır.
 */
import type { Catalog } from "./catalog.js";
import type { Store } from "./config.js";
import { isAuthMessage, TicimaxClient, TicimaxError, type SoapClientOptions } from "./soap.js";

export interface VerifyResult {
  ok: boolean;
  message: string;
}

const PROBES: Array<{ op: string; args: Record<string, unknown> }> = [
  { op: "SiparisServis.SelectSiparisDurumlari", args: {} },
  { op: "UrunServis.SelectUrunCount", args: { f: { Aktif: -1, Firsat: -1, Indirimli: -1, Vitrin: -1, KategoriID: 0, MarkaID: 0, UrunKartiID: 0, TedarikciID: 0 } } },
];

export async function verifyStore(store: Store, catalog: Catalog, opts: SoapClientOptions): Promise<VerifyResult> {
  const client = new TicimaxClient(store, catalog, opts);
  let lastError = "";
  for (const p of PROBES) {
    const op = catalog.find(p.op);
    if (!op) continue;
    try {
      const r = await client.call(op, p.args);
      if (r && typeof r === "object" && (r as Record<string, unknown>).IsError === true) {
        lastError = String((r as Record<string, unknown>).ErrorMessage ?? "Ticimax hata döndürdü");
        continue;
      }
      return { ok: true, message: "Mağaza bağlantısı doğrulandı." };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      // Bağlantı/adres hatalarında diğer denemeyi yapmanın anlamı yok.
      if (err instanceof TicimaxError && !err.faultCode && !isAuthMessage(lastError)) break;
      if (!(err instanceof TicimaxError)) break;
    }
  }
  if (isAuthMessage(lastError)) return { ok: false, message: "Yetki kodu kabul edilmedi. Ticimax yönetim panelinde Ayarlar > Web Servis bölümündeki yetki kodunu ve servis izinlerini kontrol edin." };
  return { ok: false, message: lastError || "Mağazaya bağlanılamadı." };
}
