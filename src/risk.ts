/**
 * Her Ticimax web servis operasyonunun risk sınıflandırması.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 *
 *  read        – durum değiştirmez (Select*, Get* ve aşağıdaki kontrol uçları)
 *  write       – mağaza içinde kayıt oluşturur/günceller (ürün, stok, fiyat, kategori...)
 *  destructive – kayıt siler ya da geri dönüşsüz değiştirir (Delete*, Remove*, anonimleştirme)
 *  external    – müşteriye ya da üçüncü taraflara etki eder: sipariş durumu
 *                (müşteriye e-posta/SMS gidebilir), kargoya verme, kargo
 *                entegrasyonu, e-fatura (GİB), iade/ödeme/provizyon, iade ve
 *                değişim taleplerini yanıtlama, pazaryeri işlemleri, Ticimax
 *                destek talepleri
 *  sensitive   – güvenlik açısından önemli: üye kaydı/silme, üye girişi
 *                (parola doğrulama), bakiye/para puan, hediye çeki, e-posta
 *                listeleri, silinen üye listesi, webhook (veri çıkışı)
 *
 * Bilinmeyen (ileride eklenecek) operasyonlar ada göre varsayılan alır
 * (Select/Get → read, Delete/Remove → destructive, diğerleri → write);
 * aşağıdaki açık listeler varsayılanların önüne geçer.
 */
export type Risk = "read" | "write" | "destructive" | "external" | "sensitive";

/** Okuma niteliğinde olup adı Select/Get ile başlamayan uçlar. */
const READ_OPS = new Set(["SiparisKargoTakipNoKontrol", "GetProductStatus"]);

const EXTERNAL_OPS = new Set([
  // Sipariş yaşam döngüsü — müşteriye bildirim gidebilir
  "SetSiparisDurum",
  "SetSiparisDurumListe",
  "SetSiparisUrunDurum",
  "SetSiparisKargoyaVerildi",
  "SetSiparisTeslimEdildi",
  "SaveKargoTakipNo",
  "SaveSiparisKargoPaketKargoTakipNo",
  "SiparisPaketleKargoyaGonder",
  "SetSiparisPaketlemeDurum",
  // Para hareketleri
  "SiparisUrunIptalIade",
  "OdemeOnProvizyonKapat",
  "SaveIadeOdeme",
  "SaveCariOdemeIade",
  "SetSiparisOdemeDurum",
  "SaveSiparisOdeme",
  // e-Fatura (GİB)
  "SaveEFatura",
  "UpdateEFatura",
  "SetEFaturaIptal",
  "SetSiparisFaturaUrl",
  // Müşteri talepleri ve iletişim
  "UpdateIadeTalebi",
  "UpdateDegisimTalebi",
  "UpdateTelefonlaSiparisDurum",
  "SaveOdemeBildirimDurum",
  // Pazaryerleri
  "MarketplaceParamsIslem",
  "UpdateMarketplaceAreas",
  // Ticimax destek sistemi
  "SaveSupportTicket",
  "SaveSupportTicketAnswer",
  "UpdateTicketStatus",
]);

const SENSITIVE_OPS = new Set([
  // Üyeler
  "GirisYap",
  "SaveUye",
  "DeleteUye",
  "UpdateUyeIzin",
  "BulkUpdateUyeIzin",
  "UpdateBakiye",
  "ParaPuanGucelle",
  "SaveUyeTuru",
  "SaveUyeAdres",
  // Hediye çekleri
  "HediyeCekiOlustur",
  "SetHediyeCekiKullanildi",
  // E-posta listeleri ve toplu kişisel veri
  "SelectMailList",
  "GetMailList",
  "SaveMailList",
  "DeleteMailList",
  "SelectSilinenUyeList",
  // Webhook: mağaza verisini dışarı aktarır
  "SaveWebhook",
  "SelectWebhook",
  "DeleteWebhook",
]);

const DESTRUCTIVE_OPS = new Set(["SiparisAnonimlestir"]);

export function classify(operation: string): Risk {
  if (SENSITIVE_OPS.has(operation)) return "sensitive";
  if (EXTERNAL_OPS.has(operation)) return "external";
  if (DESTRUCTIVE_OPS.has(operation)) return "destructive";
  if (READ_OPS.has(operation)) return "read";
  if (/^(Select|Get)/.test(operation)) return "read";
  if (/^(Delete|Remove)/.test(operation)) return "destructive";
  return "write";
}

/** Sensitive operasyonların okuma mı yazma mı olduğunu ayırt eder. */
export function isReadOnlyOperation(operation: string): boolean {
  return /^(Select|Get)/.test(operation) || READ_OPS.has(operation);
}

export const RISK_LABELS: Record<Risk, string> = {
  read: "salt-okuma",
  write: "yazma",
  destructive: "silme / geri alınamaz",
  external: "müşteriye ya da üçüncü taraflara etki eden",
  sensitive: "güvenlik açısından hassas",
};
