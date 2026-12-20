/**
 * En sık yapılan mağaza işleri için elle yazılmış iş akışı araçları.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 *
 * Ticimax servislerinin kolay yanlış kullanılan kurallarını kodda uygular:
 * - Filtre nesnelerinde tam sayı alanları gönderilmezse sunucu 0 kabul eder;
 *   bu yüzden "filtre yok" için -1 (ürün filtresindeki ID'lerde 0) açıkça doldurulur.
 * - Sayfalama Ticimax'ta BaslangicIndex/KayitSayisi iledir; burada 1'den başlayan
 *   "sayfa" ve "sayfaBoyutu" kullanılır. Dikkat: SelectSiparis'te BaslangicIndex
 *   kayıt sırası DEĞİL, 0'dan başlayan sayfa numarasıdır (canlı mağazada doğrulandı).
 * - Sipariş durum kodlarının WSDL'deki adları (OnSiparis = 0 …) mağaza panelindeki
 *   adlarla aynı değildir (0 = "Siparişiniz Alındı"); kullanıcıya SiparisDurumu
 *   alanındaki mağaza etiketi gösterilir.
 * - Stok ve fiyat güncellemeleri önce önizleme (dryRun) gösterir; mevcut değerler
 *   okunur, yalnızca istenen alanlar değişir.
 * - Sipariş durumu ve kargo takip numarası müşteriye bildirim tetikleyebileceği
 *   için "müşteriye etki eden" (external) işlemdir ve açık onay ister.
 */
import type { Catalog } from "../catalog.js";
import { assertServiceOk, callOperation, type ExecContext, format } from "../executor.js";
import { assertAllowed, PolicyError } from "../policy.js";
import { classify, isReadOnlyOperation, type Risk } from "../risk.js";
import type { JsonSchema, ToolDef } from "./types.js";

// ------------------------------------------------------------ yardımcılar

type Args = Record<string, unknown>;
type Rec = Record<string, unknown>;

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function str(a: Args, k: string, max = 200): string | undefined {
  const v = a[k];
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string" && typeof v !== "number") throw new PolicyError(`"${k}" metin olmalıdır`);
  const s = String(v).trim();
  if (s.length > max) throw new PolicyError(`"${k}" en fazla ${max} karakter olabilir`);
  return s || undefined;
}

function int(a: Args, k: string, min = 1, max = 2_147_483_647): number | undefined {
  const v = a[k];
  if (v === undefined || v === null || v === "") return undefined;
  const n = typeof v === "string" && /^-?\d+$/.test(v.trim()) ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) throw new PolicyError(`"${k}" ${min} ile ${max} arasında bir tam sayı olmalıdır`);
  return n;
}

function num(v: unknown, k: string, min = -1e12, max = 1e12): number {
  const n = typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) throw new PolicyError(`"${k}" ${min} ile ${max} arasında bir sayı olmalıdır`);
  return n;
}

function bool(a: Args, k: string, def: boolean): boolean {
  const v = a[k];
  if (v === undefined || v === null) return def;
  if (typeof v !== "boolean") throw new PolicyError(`"${k}" true/false olmalıdır`);
  return v;
}

function date(a: Args, k: string): string | undefined {
  const v = str(a, k, 10);
  if (v && !DATE.test(v)) throw new PolicyError(`"${k}" yyyy-MM-dd biçiminde olmalıdır`);
  return v;
}

/** Türkiye saatine göre bugünün tarihi (yyyy-MM-dd). */
function today(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function dateRange(a: Args, defaultDays: number, maxDays: number): [string, string] {
  const end = date(a, "bitis") ?? today();
  const start = date(a, "baslangic") ?? (date(a, "bitis") ? end : today(-(defaultDays - 1)));
  if (start > end) throw new PolicyError('"baslangic", "bitis" tarihinden sonra olamaz');
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;
  if (days > maxDays) throw new PolicyError(`Tarih aralığı en fazla ${maxDays} gün olabilir (istenen: ${days} gün). Aralığı bölün.`);
  return [`${start}T00:00:00`, `${end}T23:59:59`];
}

function paging(a: Args, defSize = 25, maxSize = 100): { index: number; size: number; page: number } {
  const page = int(a, "sayfa", 1, 100_000) ?? 1;
  const size = int(a, "sayfaBoyutu", 1, maxSize) ?? defSize;
  return { index: (page - 1) * size, size, page };
}

/** Bir filtre tipindeki tüm (boş bırakılamayan) tam sayı alanlarını verilen değerle doldurur. */
function intDefaults(catalog: Catalog, service: string, type: string, value: number): Rec {
  const out: Rec = {};
  for (const f of catalog.fields(service, type)) if (f.type === "xs:int" && !f.nillable) out[f.name] = value;
  return out;
}

function enumValues(catalog: Catalog, service: string, type: string): string[] {
  const t = catalog.type(service, type);
  return t && t.kind === "enum" ? t.values : [];
}

const asList = (v: unknown): Rec[] => (Array.isArray(v) ? (v as Rec[]) : []);
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function pick(o: Rec, keys: string[]): Rec {
  const out: Rec = {};
  for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== "") out[k] = o[k];
  return out;
}

const STATUS_NOTE =
  'Kod adları WSDL\'den gelir ve mağaza panelindeki adlardan farklı olabilir: 0 "OnSiparis" panelde "Siparişiniz Alındı" (yeni sipariş; ödemesi onaylı olabilir), 1 "Onay Bekliyor", 2 "Onaylandı". Yanıttaki SiparisDurumu alanı mağazanın kendi etiketidir; ödeme onayı için odemeDurumu filtresini kullanın.';

const PAGE_SCHEMA: Record<string, JsonSchema> = {
  sayfa: { type: "integer", minimum: 1, description: "Sayfa numarası (1'den başlar)" },
  sayfaBoyutu: { type: "integer", minimum: 1, maximum: 100, description: "Sayfadaki kayıt sayısı (varsayılan 25, en çok 100)" },
};

function tool(def: Omit<ToolDef, "risk" | "readOnly"> & { operations: string[] }): ToolDef {
  // Aracın riski, kullandığı operasyonların en yüksek riskidir.
  const order: Risk[] = ["read", "write", "destructive", "external", "sensitive"];
  const risks = def.operations.map(classify);
  const risk = risks.reduce((a, b) => (order.indexOf(b) > order.indexOf(a) ? b : a), "read" as Risk);
  const { operations, ...rest } = def;
  return { ...rest, risk, readOnly: operations.every(isReadOnlyOperation) };
}

// ------------------------------------------------------------ özetler

function productSummary(p: Rec): Rec {
  const vars = asList(p.Varyasyonlar);
  const first = vars[0] ?? {};
  return {
    ...pick(p, ["ID", "UrunAdi", "Aktif", "Marka", "AnaKategori", "ToplamStokAdedi", "UrunSayfaAdresi"]),
    ...pick(first, ["StokKodu", "Barkod", "SatisFiyati", "IndirimliFiyati", "ParaBirimi"]),
    VaryasyonSayisi: vars.length,
  };
}

const VARIATION_KEYS = ["ID", "UrunKartiID", "StokKodu", "Barkod", "Aktif", "StokAdedi", "EksiStokAdedi", "SatisFiyati", "IndirimliFiyati", "PiyasaFiyati", "AlisFiyati", "KdvOrani", "KdvDahil", "ParaBirimi", "Desi", "Ozellikler", "TedarikciKodu", "StokGuncellemeTarihi"];

function variationSummary(v: Rec): Rec {
  return pick(v, VARIATION_KEYS);
}

function orderSummary(o: Rec): Rec {
  const lines = asList(o.Urunler);
  return {
    ...pick(o, ["ID", "SiparisNo", "SiparisTarihi", "SiparisDurumu", "Durum", "AdiSoyadi", "UyeID", "SiparisToplamTutari", "ToplamTutar", "IndirimTutari", "KargoTutari", "ParaBirimi", "SiparisKaynagi", "KargoFirmaTanim", "KargoTakipNo", "PaketlemeDurumu", "FaturaNo"]),
    ...(lines.length ? { UrunKalemSayisi: lines.length, UrunAdedi: lines.reduce((n, l) => n + (typeof l.Adet === "number" ? l.Adet : 0), 0) } : {}),
    ...(asList(o.Odemeler).length ? { OdemeTipleri: [...new Set(asList(o.Odemeler).map((x) => x.OdemeTipi))] } : {}),
  };
}

// ------------------------------------------------------------ araçlar

export function workflowTools(ctx: ExecContext): ToolDef[] {
  const { catalog, cfg } = ctx;
  const orderStatuses = enumValues(catalog, "SiparisServis", "dc:WebSiparisDurumlari");
  const paymentStatuses = enumValues(catalog, "SiparisServis", "dc:WebOdemeDurumlari");

  function productFilter(a: Args): Rec {
    const f: Rec = { ...intDefaults(catalog, "UrunServis", "dc:UrunFiltre", -1), KategoriID: 0, MarkaID: 0, UrunKartiID: 0, TedarikciID: 0 };
    const aktif = a.aktif;
    if (aktif !== undefined && aktif !== null && aktif !== "hepsi") f.Aktif = aktif === true || aktif === "aktif" ? 1 : 0;
    const set = (k: string, v: unknown) => v !== undefined && (f[k] = v);
    set("UrunKartiID", int(a, "urunKartiId"));
    set("KategoriID", int(a, "kategoriId"));
    set("MarkaID", int(a, "markaId"));
    set("TedarikciID", int(a, "tedarikciId"));
    set("StokKodu", str(a, "stokKodu"));
    set("Barkod", str(a, "barkod"));
    set("Dil", str(a, "dil", 10));
    const sMin = a.stokMin === undefined ? undefined : num(a.stokMin, "stokMin");
    const sMax = a.stokMax === undefined ? undefined : num(a.stokMax, "stokMax");
    if (sMin !== undefined || sMax !== undefined) {
      f.ToplamStokAdediBas = sMin ?? -1e9;
      f.ToplamStokAdediSon = sMax ?? 1e9;
    }
    const eb = date(a, "eklemeBaslangic");
    const es = date(a, "eklemeBitis");
    if (eb) f.EklemeTarihiBaslangic = `${eb}T00:00:00`;
    if (es) f.EklemeTarihiBitis = `${es}T23:59:59`;
    const gb = date(a, "guncellemeBaslangic");
    if (gb) f.DuzenlemeTarihiBaslangic = `${gb}T00:00:00`;
    return f;
  }

  function variationFilter(extra: Rec = {}): Rec {
    return { ...intDefaults(catalog, "UrunServis", "dc:VaryasyonFiltre", -1), ...extra };
  }

  function orderFilter(extra: Rec): Rec {
    return {
      ...intDefaults(catalog, "SiparisServis", "dc:WebSiparisFiltre", -1),
      // Ticimax dokümanındaki örnekle aynı: entegrasyon parametresi boş ama etkin gönderilir.
      EntegrasyonParams: { AlanDeger: "", Deger: "", EntegrasyonKodu: "", EntegrasyonParamsAktif: true, TabloAlan: "", Tanim: "" },
      IptalEdilmisUrunler: true,
      ...extra,
    };
  }

  /** pageIndex 0'dan başlayan sayfa numarasıdır; Ticimax BaslangicIndex'i sayfa olarak yorumlar. */
  async function selectOrders(filter: Rec, pageIndex: number, size: number, sort = "ID", dir = "DESC"): Promise<Rec[]> {
    const r = await callOperation(ctx, "SiparisServis.SelectSiparis", {
      f: orderFilter(filter),
      s: { BaslangicIndex: pageIndex, KayitSayisi: size, SiralamaDegeri: sort, SiralamaYonu: dir },
    });
    return asList(r);
  }

  async function findVariations(a: { varyasyonId?: number; stokKodu?: string; barkod?: string }): Promise<Rec[]> {
    const f = variationFilter();
    if (a.varyasyonId) f.UrunID = a.varyasyonId;
    if (a.stokKodu) f.StokKodu = a.stokKodu;
    if (a.barkod) f.Barkod = a.barkod;
    const r = await callOperation(ctx, "UrunServis.SelectVaryasyon", {
      f,
      s: { BaslangicIndex: 0, KayitSayisi: 5, KayitSayisinaGoreGetir: true, SiralamaDegeri: "ID", SiralamaYonu: "ASC" },
      varyasyonAyar: { KategoriGetir: false },
    });
    return asList(r);
  }

  const statusIndex = (name: string, list: string[], k: string) => {
    const i = list.indexOf(name);
    if (i < 0) throw new PolicyError(`"${k}" şu değerlerden biri olmalıdır: ${list.join(", ")}`);
    return i;
  };

  // ------------------------------------------------ ürünler

  const searchProducts = tool({
    name: "ticimax_search_products",
    title: "Ürün ara / listele",
    description:
      "Ürün kartlarını filtreleyerek listeler (ID, ad, stok kodu, fiyat, toplam stok, varyasyon sayısı) ve toplam kayıt sayısını verir. Ticimax servisleri ürün adıyla aramayı desteklemez; stok kodu, barkod, kategori, marka, tedarikçi, stok aralığı ve tarih filtrelerini kullanın.",
    operations: ["SelectUrun", "SelectUrunCount"],
    inputSchema: {
      type: "object",
      properties: {
        stokKodu: { type: "string" },
        barkod: { type: "string" },
        urunKartiId: { type: "integer", minimum: 1 },
        kategoriId: { type: "integer", minimum: 1, description: "Bkz. ticimax_list_categories" },
        markaId: { type: "integer", minimum: 1, description: "Bkz. ticimax_list_brands" },
        tedarikciId: { type: "integer", minimum: 1 },
        aktif: { type: "string", enum: ["aktif", "pasif", "hepsi"], description: "Varsayılan: hepsi" },
        stokMin: { type: "number", description: "Toplam stok alt sınırı" },
        stokMax: { type: "number", description: "Toplam stok üst sınırı" },
        eklemeBaslangic: { type: "string", description: "yyyy-MM-dd" },
        eklemeBitis: { type: "string", description: "yyyy-MM-dd" },
        guncellemeBaslangic: { type: "string", description: "Bu tarihten sonra düzenlenenler (yyyy-MM-dd)" },
        dil: { type: "string", description: 'Çok dilli mağazalarda dil kodu, ör. "tr", "en"' },
        siralama: { type: "string", enum: ["ID", "UrunAdi", "Sira", "EklemeTarihi"], description: "Varsayılan ID" },
        yon: { type: "string", enum: ["ASC", "DESC"], description: "Varsayılan DESC (en yeni önce)" },
        ...PAGE_SCHEMA,
      },
      additionalProperties: false,
    },
    handler: async (a) => {
      const f = productFilter(a);
      const { index, size, page } = paging(a);
      const [list, count] = await Promise.all([
        callOperation(ctx, "UrunServis.SelectUrun", {
          f,
          s: { BaslangicIndex: index, KayitSayisi: size, KayitSayisinaGoreGetir: true, SiralamaDegeri: str(a, "siralama", 30) ?? "ID", SiralamaYonu: str(a, "yon", 4) ?? "DESC" },
        }),
        callOperation(ctx, "UrunServis.SelectUrunCount", { f }).catch(() => undefined),
      ]);
      const items = asList(list).map(productSummary);
      return format({ toplamKayit: typeof count === "number" ? count : undefined, sayfa: page, sayfaBoyutu: size, kayitSayisi: items.length, urunler: items }, cfg);
    },
  });

  const getProduct = tool({
    name: "ticimax_get_product",
    title: "Ürün detayı",
    description: "Tek bir ürün kartını varyasyonları (stok kodu, barkod, stok, fiyatlar, özellikler) ile getirir. Ürün kartı ID'si, stok kodu ya da barkodla arayın.",
    operations: ["SelectUrun"],
    inputSchema: {
      type: "object",
      properties: {
        urunKartiId: { type: "integer", minimum: 1 },
        stokKodu: { type: "string" },
        barkod: { type: "string" },
        detay: { type: "boolean", description: "true = tüm alanları (SEO, pazaryeri ayarları, üye tipi fiyatları...) göster" },
      },
      additionalProperties: false,
    },
    handler: async (a) => {
      if (!a.urunKartiId && !a.stokKodu && !a.barkod) throw new PolicyError('"urunKartiId", "stokKodu" ya da "barkod" verin');
      const list = asList(
        await callOperation(ctx, "UrunServis.SelectUrun", {
          f: productFilter(a),
          s: { BaslangicIndex: 0, KayitSayisi: 2, KayitSayisinaGoreGetir: true, SiralamaDegeri: "ID", SiralamaYonu: "ASC" },
        }),
      );
      if (list.length === 0) return "Ürün bulunamadı.";
      const p = list[0]!;
      if (bool(a, "detay", false)) return format(p, cfg);
      const card = pick(p, ["ID", "UrunAdi", "Aktif", "Marka", "MarkaID", "AnaKategori", "AnaKategoriID", "Kategoriler", "TedarikciID", "TedarikciKodu", "ToplamStokAdedi", "SatisBirimi", "UrunSayfaAdresi", "Resimler", "OnYazi", "Aciklama", "Vitrin", "FirsatUrunu", "YeniUrun", "UcretsizKargo", "EklemeTarihi", "YayinTarihi"]);
      if (typeof card.Aciklama === "string" && card.Aciklama.length > 1500) card.Aciklama = `${card.Aciklama.slice(0, 1500)}… (kısaltıldı; tamamı için detay=true)`;
      return format({ ...card, Varyasyonlar: asList(p.Varyasyonlar).map(variationSummary), ...(list.length > 1 ? { not: "Filtreye birden fazla ürün uydu; ilki gösteriliyor." } : {}) }, cfg);
    },
  });

  const listCategories = tool({
    name: "ticimax_list_categories",
    title: "Kategorileri listele",
    description: "Mağazanın kategorilerini (ID, üst kategori PID, ad, aktiflik, alt kategori sayısı, URL) listeler. parentId verilirse yalnızca o kategorinin alt kategorileri gelir.",
    operations: ["SelectKategori"],
    inputSchema: {
      type: "object",
      properties: {
        parentId: { type: "integer", minimum: 0, description: "0 = yalnızca ana kategoriler" },
        dil: { type: "string" },
      },
      additionalProperties: false,
    },
    handler: async (a) => {
      const parent = int(a, "parentId", 0);
      const list = asList(await callOperation(ctx, "UrunServis.SelectKategori", { kategoriID: 0, dil: str(a, "dil", 10) ?? null, parentID: parent ?? null }));
      const items = list.map((k) => pick(k, ["ID", "PID", "Tanim", "Aktif", "Sira", "AltKategoriSayisi", "Kod", "Url"]));
      return format({ kayitSayisi: items.length, kategoriler: items }, cfg, { hint: "parentId ile alt kategorilere inin." });
    },
  });

  const listBrands = tool({
    name: "ticimax_list_brands",
    title: "Markaları listele",
    description: "Mağazadaki markaları (ID, ad, aktiflik, URL) listeler.",
    operations: ["SelectMarka"],
    inputSchema: { type: "object", properties: { kategoriId: { type: "integer", minimum: 1, description: "Yalnızca bu kategorideki markalar" } }, additionalProperties: false },
    handler: async (a) => {
      const list = asList(await callOperation(ctx, "UrunServis.SelectMarka", { markaID: 0, kategoriID: int(a, "kategoriId") ?? 0 }));
      return format({ kayitSayisi: list.length, markalar: list.map((m) => pick(m, ["ID", "Tanim", "Aktif", "Sira", "Url"])) }, cfg);
    },
  });

  const lowStock = tool({
    name: "ticimax_low_stock_report",
    title: "Düşük stok raporu",
    description: "Stok adedi eşik değerin altına düşmüş varyasyonları listeler (varsayılan eşik 5, yalnızca aktif ürünler). Büyük kataloglarda en fazla maxTarama varyasyon taranır.",
    operations: ["SelectUrunStokFiyat"],
    inputSchema: {
      type: "object",
      properties: {
        esik: { type: "number", description: "Bu değere eşit ya da altındaki stoklar (varsayılan 5)" },
        sadeceAktif: { type: "boolean", description: "Varsayılan true" },
        kategoriId: { type: "integer", minimum: 1 },
        maxTarama: { type: "integer", minimum: 100, maximum: 20000, description: "Taranacak en fazla varyasyon (varsayılan 3000)" },
        maxSonuc: { type: "integer", minimum: 1, maximum: 500, description: "Döndürülecek en fazla satır (varsayılan 100)" },
      },
      additionalProperties: false,
    },
    handler: async (a) => {
      const esik = a.esik === undefined ? 5 : num(a.esik, "esik");
      const onlyActive = bool(a, "sadeceAktif", true);
      const maxScan = int(a, "maxTarama", 100, 20000) ?? 3000;
      const maxOut = int(a, "maxSonuc", 1, 500) ?? 100;
      const kat = int(a, "kategoriId");
      const f = variationFilter(onlyActive ? { Aktif: 1 } : {});
      if (kat) f.UrunKartKategoriIdList = [kat];
      const pageSize = 200;
      const hits: Rec[] = [];
      let scanned = 0;
      for (let index = 0; index < maxScan; index += pageSize) {
        const page = asList(
          await callOperation(ctx, "UrunServis.SelectUrunStokFiyat", {
            f,
            s: { BaslangicIndex: index, KayitSayisi: pageSize, KayitSayisinaGoreGetir: true, SiralamaDegeri: "ID", SiralamaYonu: "ASC" },
            varyasyonAyar: { KategoriGetir: false },
          }),
        );
        scanned += page.length;
        for (const v of page) if (typeof v.StokAdedi === "number" && v.StokAdedi <= esik && (!onlyActive || v.UrunKartiAktif !== false)) hits.push(pick(v, ["ID", "UrunKartiID", "StokKodu", "Barkod", "StokAdedi", "SatisFiyati", "Aktif"]));
        if (page.length < pageSize) break;
      }
      hits.sort((x, y) => (x.StokAdedi as number) - (y.StokAdedi as number));
      return format(
        {
          esik,
          taranan: scanned,
          taramaTamamlandi: scanned < maxScan,
          bulunan: hits.length,
          varyasyonlar: hits.slice(0, maxOut),
          ...(scanned >= maxScan ? { not: `Katalog ${maxScan} varyasyondan büyük; tamamı için maxTarama değerini artırın ya da kategoriId ile daraltın.` } : {}),
        },
        cfg,
      );
    },
  });

  // ------------------------------------------------ siparişler

  const searchOrders = tool({
    name: "ticimax_search_orders",
    title: "Sipariş ara / listele",
    description: `Siparişleri tarih aralığı, durum, ödeme durumu, sipariş no, üye ve kargo takip numarasına göre listeler (en yeni önce). Tarih verilmezse son 7 gün. Durum kodları (sırasıyla 0, 1, 2 …): ${orderStatuses.join(", ")}. ${STATUS_NOTE}`,
    operations: ["SelectSiparis"],
    inputSchema: {
      type: "object",
      properties: {
        baslangic: { type: "string", description: "yyyy-MM-dd (varsayılan: 6 gün önce)" },
        bitis: { type: "string", description: "yyyy-MM-dd (varsayılan: bugün)" },
        durum: { type: "string", enum: orderStatuses },
        odemeDurumu: { type: "string", enum: paymentStatuses },
        siparisNo: { type: "string" },
        siparisId: { type: "integer", minimum: 1 },
        uyeId: { type: "integer", minimum: 1 },
        kargoTakipNo: { type: "string" },
        entegrasyonaAktarildi: { type: "boolean", description: "ERP/entegrasyona aktarılmış (true) ya da aktarılmamış (false) siparişler" },
        urunleriGetir: { type: "boolean", description: "true = sipariş kalemlerini de getir (yanıt büyür)" },
        ...PAGE_SCHEMA,
      },
      additionalProperties: false,
    },
    handler: async (a) => {
      const { size, page } = paging(a);
      const byId = int(a, "siparisId");
      const byNo = str(a, "siparisNo", 60);
      const filter: Rec = {};
      if (!byId && !byNo) {
        const [s, e] = dateRange(a, 7, 366);
        filter.SiparisTarihiBas = s;
        filter.SiparisTarihiSon = e;
      }
      if (byId) filter.SiparisID = byId;
      if (byNo) filter.SiparisNo = byNo;
      if (str(a, "durum")) filter.SiparisDurumu = statusIndex(str(a, "durum")!, orderStatuses, "durum");
      if (str(a, "odemeDurumu")) filter.OdemeDurumu = statusIndex(str(a, "odemeDurumu")!, paymentStatuses, "odemeDurumu");
      if (int(a, "uyeId")) filter.UyeID = int(a, "uyeId");
      if (str(a, "kargoTakipNo")) filter.KargoTakipNo = str(a, "kargoTakipNo");
      if (typeof a.entegrasyonaAktarildi === "boolean") filter.EntegrasyonAktarildi = a.entegrasyonaAktarildi ? 1 : 0;
      const withLines = bool(a, "urunleriGetir", false);
      filter.UrunGetir = withLines;
      filter.OdemeGetir = true;
      const list = await selectOrders(filter, page - 1, size);
      const items = list.map((o) => {
        const s = orderSummary(o);
        if (withLines) s.Urunler = asList(o.Urunler).map((l) => pick(l, ["UrunAdi", "StokKodu", "Adet", "Tutar", "KdvOrani", "DurumAd"]));
        return s;
      });
      return format({ sayfa: page, sayfaBoyutu: size, kayitSayisi: items.length, ...(items.length === size ? { not: "Daha fazla kayıt olabilir; sonraki sayfayı isteyin." } : {}), siparisler: items }, cfg);
    },
  });

  const getOrder = tool({
    name: "ticimax_get_order",
    title: "Sipariş detayı",
    description: "Tek bir siparişi kalemleri, ödemeleri, fatura/teslimat adresi ve kargo bilgileriyle getirir. Müşteri kişisel verileri sunucu ayarına göre maskelenir.",
    operations: ["SelectSiparis"],
    inputSchema: {
      type: "object",
      properties: { siparisId: { type: "integer", minimum: 1 }, siparisNo: { type: "string" } },
      additionalProperties: false,
    },
    handler: async (a) => {
      const id = int(a, "siparisId");
      const no = str(a, "siparisNo", 60);
      if (!id && !no) throw new PolicyError('"siparisId" ya da "siparisNo" verin');
      const list = await selectOrders({ ...(id ? { SiparisID: id } : {}), ...(no ? { SiparisNo: no } : {}), UrunGetir: true, OdemeGetir: true, KampanyaGetir: true }, 0, 2);
      if (list.length === 0) return "Sipariş bulunamadı.";
      return format(list[0], cfg);
    },
  });

  const salesSummary = tool({
    name: "ticimax_sales_summary",
    title: "Satış özeti raporu",
    description:
      `Tarih aralığındaki TÜM siparişleri sayfa sayfa okuyup ciro, sipariş sayısı, ortalama sepet ve ürün adedini hesaplar; güne, sipariş durumuna, ödeme tipine, kaynağa (kanal) ya da ürüne göre kırılım verir. İptal/iade/silinmiş siparişler varsayılan olarak hariç tutulur. Kesinleşen ciro için odemeDurumu="Onaylandi" verin. Tutarlar SiparisToplamTutari alanından, para birimine göre ayrı hesaplanır. ${STATUS_NOTE}`,
    operations: ["SelectSiparis"],
    inputSchema: {
      type: "object",
      properties: {
        baslangic: { type: "string", description: "yyyy-MM-dd (varsayılan: 29 gün önce)" },
        bitis: { type: "string", description: "yyyy-MM-dd (varsayılan: bugün)" },
        gruplama: { type: "string", enum: ["gun", "saat", "durum", "odemeTipi", "kaynak", "urun", "kampanya"], description: "Varsayılan gun. saat = sipariş saatine (00–23) göre; kampanya = siparişe uygulanan kampanya adına göre (birden çok kampanyalı sipariş her kampanyada sayılır, toplamlar 'genel' alanındadır)" },
        baslangicSaati: { type: "string", description: "HH:mm — aralık baslangic tarihinin bu saatinde başlar (varsayılan 00:00). Ör. gece kampanyası için 22:00" },
        bitisSaati: { type: "string", description: "HH:mm — aralık bitis tarihinin bu saatinde biter (varsayılan 23:59). Ör. 10:00" },
        saatAraligi: { type: "string", description: "Her gün için tekrarlayan saat penceresi \"HH-HH\" (bitiş hariç); gece yarısını geçebilir. Ör. \"22-10\" yalnızca 22:00–09:59 arası siparişleri sayar" },
        kampanyaIcerir: { type: "string", description: "Yalnızca adı bu metni içeren bir kampanyanın uygulandığı siparişleri say (büyük/küçük harf duyarsız)" },
        iptalIadeDahil: { type: "boolean", description: "true = iptal/iade/silinmiş siparişleri de say" },
        odemeDurumu: { type: "string", enum: paymentStatuses, description: "Yalnızca bu ödeme durumundaki siparişler (kesinleşen ciro için Onaylandi)" },
        maxSiparis: { type: "integer", minimum: 100, maximum: 20000, description: "İşlenecek en fazla sipariş (varsayılan 3000)" },
        ilkN: { type: "integer", minimum: 1, maximum: 200, description: "urun ve kampanya gruplamasında gösterilecek satır sayısı (varsayılan 25)" },
      },
      additionalProperties: false,
    },
    handler: async (a) => {
      let [start, end] = dateRange(a, 30, 366);
      const hm = (k: string) => {
        const v = str(a, k, 5);
        if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new PolicyError(`"${k}" HH:mm biçiminde olmalıdır`);
        return v;
      };
      const startTime = hm("baslangicSaati");
      const endTime = hm("bitisSaati");
      if (startTime) start = `${start.slice(0, 10)}T${startTime}:00`;
      if (endTime) end = `${end.slice(0, 10)}T${endTime}:59`;
      if (start > end) throw new PolicyError("Aralığın başlangıcı bitişinden sonra olamaz");
      const window = str(a, "saatAraligi", 5);
      let hourFrom = -1;
      let hourTo = -1;
      if (window) {
        const m = /^([01]?\d|2[0-3])-([01]?\d|2[0-4])$/.exec(window);
        if (!m) throw new PolicyError('"saatAraligi" "HH-HH" biçiminde olmalıdır, ör. "22-10"');
        hourFrom = Number(m[1]);
        hourTo = Number(m[2]) % 24;
        if (hourFrom === hourTo) throw new PolicyError('"saatAraligi" başlangıç ve bitiş saati aynı olamaz');
      }
      const inWindow = (h: number) => hourFrom < 0 || (hourFrom < hourTo ? h >= hourFrom && h < hourTo : h >= hourFrom || h < hourTo);
      const campaignText = str(a, "kampanyaIcerir", 100)?.toLocaleLowerCase("tr");
      const group = str(a, "gruplama", 20) ?? "gun";
      const includeCancelled = bool(a, "iptalIadeDahil", false);
      const maxOrders = int(a, "maxSiparis", 100, 20000) ?? 3000;
      const topN = int(a, "ilkN", 1, 200) ?? 25;
      const excluded = new Set(["Iptal", "Iade", "Silinmis", "TeslimOncesiIptal", "IptalTalebi", "IadeOdemeYapildi", "CuzdanaIade"]);
      const payment = str(a, "odemeDurumu");
      const needCampaigns = group === "kampanya" || !!campaignText;
      const filter: Rec = { SiparisTarihiBas: start, SiparisTarihiSon: end, UrunGetir: group === "urun", OdemeGetir: group === "odemeTipi", KampanyaGetir: needCampaigns };
      if (payment) filter.OdemeDurumu = statusIndex(payment, paymentStatuses, "odemeDurumu");
      const pageSize = 100;
      const maxPages = Math.ceil(maxOrders / pageSize);
      const parallel = 3;
      // Sayfalar sabit bir sırayla (ID azalan) okunur; aynı sipariş iki sayfaya
      // düşerse (okuma sırasında yeni sipariş gelirse) ID ile tekilleştirilir.
      const byId = new Map<unknown, Rec>();
      let complete = false;
      for (let p = 0; p < maxPages && !complete; p += parallel) {
        const batch = await Promise.all(
          Array.from({ length: Math.min(parallel, maxPages - p) }, (_, i) => selectOrders(filter, p + i, pageSize, "ID", "DESC")),
        );
        for (const page of batch) {
          for (const o of page) byId.set(o.ID ?? `${byId.size}`, o);
          if (page.length < pageSize) complete = true;
        }
      }
      const orders = [...byId.values()];
      const fetched = orders.length;
      const codeName = (o: Rec) => (typeof o.Durum === "number" ? orderStatuses[o.Durum] : undefined) ?? "";
      const statusName = (o: Rec) => String(o.SiparisDurumu ?? "") || codeName(o) || "bilinmiyor";
      const hourOf = (o: Rec) => {
        const m = /T(\d{2}):/.exec(String(o.SiparisTarihi ?? ""));
        return m ? Number(m[1]) : -1;
      };
      const campaignNames = (o: Rec) => [...new Set(asList(o.Kampanyalar).map((k) => String(k.KampanyaTanim ?? k.KampanyaID ?? "").trim()).filter(Boolean))];
      const counted = orders.filter(
        (o) =>
          (includeCancelled || !excluded.has(codeName(o))) &&
          inWindow(hourOf(o)) &&
          (!campaignText || campaignNames(o).some((n) => n.toLocaleLowerCase("tr").includes(campaignText))),
      );
      const total = (o: Rec) => (typeof o.SiparisToplamTutari === "number" ? o.SiparisToplamTutari : typeof o.ToplamTutar === "number" ? o.ToplamTutar : 0);

      const byCurrency = new Map<string, { siparis: number; ciro: number }>();
      for (const o of counted) {
        const c = String(o.ParaBirimi ?? "TRY") || "TRY";
        const r = byCurrency.get(c) ?? { siparis: 0, ciro: 0 };
        r.siparis++;
        r.ciro += total(o);
        byCurrency.set(c, r);
      }
      const genel = [...byCurrency].map(([paraBirimi, r]) => ({ paraBirimi, siparisSayisi: r.siparis, ciro: round2(r.ciro), ortalamaSepet: round2(r.ciro / Math.max(r.siparis, 1)) }));

      const groups = new Map<string, { siparis: number; ciro: number; adet: number; paraBirimi: string }>();
      const add = (key: string, ciro: number, adet: number, pb: string) => {
        const g = groups.get(`${key}\u0000${pb}`) ?? { siparis: 0, ciro: 0, adet: 0, paraBirimi: pb };
        g.siparis++;
        g.ciro += ciro;
        g.adet += adet;
        groups.set(`${key}\u0000${pb}`, g);
      };
      for (const o of counted) {
        const pb = String(o.ParaBirimi ?? "TRY") || "TRY";
        if (group === "gun") add(String(o.SiparisTarihi ?? "").slice(0, 10), total(o), 0, pb);
        else if (group === "saat") add(hourOf(o) < 0 ? "bilinmiyor" : String(hourOf(o)).padStart(2, "0"), total(o), 0, pb);
        else if (group === "kampanya") {
          const names = campaignNames(o);
          for (const n of names.length ? names : ["(kampanyasız)"]) add(n, total(o), 0, pb);
        }
        else if (group === "durum") add(statusName(o), total(o), 0, pb);
        else if (group === "kaynak") add(String(o.SiparisKaynagi ?? "bilinmiyor") || "bilinmiyor", total(o), 0, pb);
        else if (group === "odemeTipi") {
          const types = [...new Set(asList(o.Odemeler).map((p) => String(p.OdemeTipi)))];
          add(types.length ? types.join("+") : "bilinmiyor", total(o), 0, pb);
        } else if (group === "urun") {
          for (const l of asList(o.Urunler)) add(`${String(l.StokKodu ?? "")} · ${String(l.UrunAdi ?? "")}`, typeof l.Tutar === "number" ? l.Tutar : 0, typeof l.Adet === "number" ? l.Adet : 0, pb);
        }
      }
      let rows = [...groups].map(([k, g]) => ({ anahtar: k.split("\u0000")[0], paraBirimi: g.paraBirimi, siparisSayisi: g.siparis, ciro: round2(g.ciro), ...(group === "urun" ? { adet: g.adet } : {}) }));
      if (group === "urun" || group === "kampanya") rows = rows.sort((x, y) => y.ciro - x.ciro).slice(0, topN);
      else rows = rows.sort((x, y) => String(x.anahtar).localeCompare(String(y.anahtar)));

      return format(
        {
          aralik: { baslangic: startTime ? start.slice(0, 16) : start.slice(0, 10), bitis: endTime ? end.slice(0, 16) : end.slice(0, 10), ...(window ? { saatAraligi: window } : {}), ...(campaignText ? { kampanyaIcerir: str(a, "kampanyaIcerir", 100) } : {}) },
          ...(payment ? { odemeDurumu: payment } : {}),
          islenenSiparis: fetched,
          hesabaKatilan: counted.length,
          haricTutulan: orders.length - counted.length,
          ...(!complete ? { uyari: `Sipariş sayısı ${maxOrders} sınırına ulaştı; sonuçlar eksik olabilir. maxSiparis değerini artırın ya da aralığı daraltın.` } : {}),
          genel,
          gruplama: group,
          kirilim: rows,
          ...(group === "odemeTipi" ? { odemeTipiNotu: "OdemeTipi kodları: 0 kredi kartı, 1 havale, 2 kapıda nakit, 3 kapıda kredi kartı, 7 cari, 10 nakit, 20 hediye çeki, 27 mağazada öde (tam liste: ticimax_reference_data tur=odeme_tipleri)" } : {}),
        },
        cfg,
      );
    },
  });

  // ------------------------------------------------ üyeler ve referans veriler

  const searchCustomers = tool({
    name: "ticimax_search_customers",
    title: "Üye (müşteri) ara",
    description: "Üyeleri e-posta, telefon, üye ID, müşteri kodu ya da üyelik tarihine göre arar. Kişisel veriler sunucu ayarına göre maskelenir; parola alanı hiçbir zaman gösterilmez.",
    operations: ["SelectUyeler"],
    inputSchema: {
      type: "object",
      properties: {
        mail: { type: "string" },
        telefon: { type: "string" },
        uyeId: { type: "integer", minimum: 1 },
        musteriKodu: { type: "string" },
        uyelikBaslangic: { type: "string", description: "yyyy-MM-dd" },
        uyelikBitis: { type: "string", description: "yyyy-MM-dd" },
        ...PAGE_SCHEMA,
      },
      additionalProperties: false,
    },
    handler: async (a) => {
      const { size, page } = paging(a);
      const f: Rec = intDefaults(catalog, "UyeServis", "dc:UyeFiltre", -1);
      if (str(a, "mail")) f.Mail = str(a, "mail");
      if (str(a, "telefon")) f.Telefon = str(a, "telefon");
      if (int(a, "uyeId")) f.UyeID = int(a, "uyeId");
      if (str(a, "musteriKodu")) f.MusteriKodu = str(a, "musteriKodu");
      const ub = date(a, "uyelikBaslangic");
      const us = date(a, "uyelikBitis");
      if (ub) f.UyelikTarihi1 = `${ub}T00:00:00`;
      if (us) f.UyelikTarihi2 = `${us}T23:59:59`;
      const list = asList(await callOperation(ctx, "UyeServis.SelectUyeler", { filtre: f, sayfalama: { KayitSayisi: size, SayfaNo: page, SiralamaDegeri: "id", SiralamaYonu: "Desc" } }));
      const items = list.map((u) => pick(u, ["ID", "Isim", "Soyisim", "Mail", "CepTelefonu", "Telefon", "Aktif", "Onay", "UyeTuru", "Il", "Ilce", "UyelikTarihi", "SonGirisTarihi", "MailIzin", "SmsIzin", "ParaPuan", "MusteriKodu"]));
      return format({ sayfa: page, sayfaBoyutu: size, kayitSayisi: items.length, uyeler: items }, cfg);
    },
  });

  const REFERENCE: Record<string, { op: string; args: Rec; label: string }> = {
    siparis_durumlari: { op: "SiparisServis.SelectSiparisDurumlari", args: {}, label: "Sipariş durumları (kod → ad)" },
    odeme_tipleri: { op: "SiparisServis.SelectOdemeTipleri", args: {}, label: "Ödeme tipleri (kod → ad)" },
    kargo_firmalari: { op: "CustomServis.SelectKargoFirmalari", args: {}, label: "Kargo firmaları" },
    siparis_kaynaklari: { op: "CustomServis.SelectSiparisKaynaklari", args: {}, label: "Sipariş kaynakları" },
    para_birimleri: { op: "UrunServis.SelectParaBirimi", args: { ParaBirimiID: 0 }, label: "Para birimleri" },
    tedarikciler: { op: "UrunServis.SelectTedarikci", args: { tedarikciID: 0, kategoriID: 0 }, label: "Tedarikçiler" },
    uye_turleri: { op: "UyeServis.SelectUyeTuru", args: { uyeTuruId: 0 }, label: "Üye türleri (fiyat grupları)" },
  };

  const referenceData = tool({
    name: "ticimax_reference_data",
    title: "Tanım listeleri",
    description: `Mağazanın tanım listelerini getirir: ${Object.entries(REFERENCE)
      .map(([k, v]) => `${k} (${v.label})`)
      .join(", ")}.`,
    operations: Object.values(REFERENCE).map((r) => r.op.split(".")[1]!),
    inputSchema: { type: "object", properties: { tur: { type: "string", enum: Object.keys(REFERENCE) } }, required: ["tur"], additionalProperties: false },
    handler: async (a) => {
      const r = REFERENCE[str(a, "tur", 40) ?? ""];
      if (!r) throw new PolicyError(`"tur" şu değerlerden biri olmalıdır: ${Object.keys(REFERENCE).join(", ")}`);
      const res = await callOperation(ctx, r.op, r.args);
      assertServiceOk(res, r.op);
      return format(res, cfg);
    },
  });

  // ------------------------------------------------ yazma işlemleri

  interface StockItem {
    varyasyonId?: number;
    stokKodu?: string;
    barkod?: string;
    adet: number;
  }

  function parseItems<T>(a: Args, max: number, parse: (x: Rec, i: number) => T): T[] {
    const items = a.urunler;
    if (!Array.isArray(items) || items.length === 0) throw new PolicyError('"urunler" en az bir öğe içeren bir liste olmalıdır');
    if (items.length > max) throw new PolicyError(`Tek seferde en fazla ${max} varyasyon güncellenebilir`);
    return items.map((x, i) => {
      if (!x || typeof x !== "object") throw new PolicyError(`urunler[${i}] bir nesne olmalıdır`);
      return parse(x as Rec, i);
    });
  }

  function identity(x: Rec, i: number) {
    const varyasyonId = int(x, "varyasyonId");
    const stokKodu = str(x, "stokKodu", 100);
    const barkod = str(x, "barkod", 100);
    if (!varyasyonId && !stokKodu && !barkod) throw new PolicyError(`urunler[${i}]: "varyasyonId", "stokKodu" ya da "barkod" verin`);
    return { varyasyonId, stokKodu, barkod };
  }

  async function resolveOne(item: { varyasyonId?: number; stokKodu?: string; barkod?: string }, i: number): Promise<Rec> {
    const found = await findVariations(item);
    const match = found.filter((v) => (!item.varyasyonId || v.ID === item.varyasyonId) && (!item.stokKodu || v.StokKodu === item.stokKodu) && (!item.barkod || v.Barkod === item.barkod));
    if (match.length === 0) throw new PolicyError(`urunler[${i}] için varyasyon bulunamadı (${JSON.stringify(item)})`);
    if (match.length > 1) throw new PolicyError(`urunler[${i}] birden fazla varyasyonla eşleşti; varyasyonId kullanın`);
    return match[0]!;
  }

  const itemIdentityProps = {
    varyasyonId: { type: "integer", minimum: 1, description: "Varyasyon ID'si (ürün kartı ID'si değil)" },
    stokKodu: { type: "string" },
    barkod: { type: "string" },
  };

  const updateStock = tool({
    name: "ticimax_update_stock",
    title: "Stok adedi güncelle",
    description:
      'Bir ya da birden çok varyasyonun stok adedini günceller. Varsayılan olarak yalnızca önizleme yapar (mevcut → yeni stok); değişikliği uygulamak için kullanıcı onayından sonra "dryRun": false gönderin.',
    operations: ["StokAdediGuncelle", "SelectVaryasyon"],
    inputSchema: {
      type: "object",
      properties: {
        urunler: {
          type: "array",
          minItems: 1,
          maxItems: 200,
          items: { type: "object", properties: { ...itemIdentityProps, adet: { type: "number", minimum: 0, description: "Yeni stok adedi" } }, required: ["adet"], additionalProperties: false },
        },
        dryRun: { type: "boolean", description: "true (varsayılan) = yalnızca önizleme, false = uygula" },
      },
      required: ["urunler"],
      additionalProperties: false,
    },
    handler: async (a) => {
      assertAllowed("write", false, undefined, cfg, "ticimax_update_stock");
      const items = parseItems<StockItem>(a, 200, (x, i) => ({ ...identity(x, i), adet: num(x.adet, `urunler[${i}].adet`, 0, 1e9) }));
      const resolved = [];
      for (const [i, it] of items.entries()) resolved.push({ it, v: await resolveOne(it, i) });
      const preview = resolved.map(({ it, v }) => ({ varyasyonId: v.ID, stokKodu: v.StokKodu, mevcutStok: v.StokAdedi, yeniStok: it.adet }));
      if (bool(a, "dryRun", true)) return format({ onizleme: true, not: 'Değişiklik uygulanmadı. Kullanıcı onaylarsa aynı istekle "dryRun": false gönderin.', degisiklikler: preview }, cfg);
      const result = await callOperation(ctx, "UrunServis.StokAdediGuncelle", { urunler: resolved.map(({ it, v }) => ({ ID: v.ID, StokAdedi: it.adet })) });
      return format({ uygulandi: true, ticimaxSonucu: result, degisiklikler: preview }, cfg);
    },
  });

  interface PriceItem {
    varyasyonId?: number;
    stokKodu?: string;
    barkod?: string;
    satisFiyati?: number;
    indirimliFiyat?: number;
    piyasaFiyati?: number;
  }

  const updatePrice = tool({
    name: "ticimax_update_price",
    title: "Fiyat güncelle",
    description:
      'Varyasyonların satış, indirimli ve piyasa fiyatlarını günceller. Verilmeyen fiyatlar mevcut değerinde kalır (mevcut değerler önce okunur). İndirimi kaldırmak için indirimliFiyat: 0 gönderin. Varsayılan olarak yalnızca önizleme yapar; uygulamak için kullanıcı onayından sonra "dryRun": false gönderin.',
    operations: ["UpdateUrunFiyat", "SelectVaryasyon"],
    inputSchema: {
      type: "object",
      properties: {
        urunler: {
          type: "array",
          minItems: 1,
          maxItems: 100,
          items: {
            type: "object",
            properties: {
              ...itemIdentityProps,
              satisFiyati: { type: "number", minimum: 0 },
              indirimliFiyat: { type: "number", minimum: 0 },
              piyasaFiyati: { type: "number", minimum: 0 },
            },
            additionalProperties: false,
          },
        },
        dryRun: { type: "boolean", description: "true (varsayılan) = yalnızca önizleme, false = uygula" },
      },
      required: ["urunler"],
      additionalProperties: false,
    },
    handler: async (a) => {
      assertAllowed("write", false, undefined, cfg, "ticimax_update_price");
      const items = parseItems<PriceItem>(a, 100, (x, i) => {
        const p = (k: string) => (x[k] === undefined || x[k] === null ? undefined : num(x[k], `urunler[${i}].${k}`, 0, 1e9));
        const it = { ...identity(x, i), satisFiyati: p("satisFiyati"), indirimliFiyat: p("indirimliFiyat"), piyasaFiyati: p("piyasaFiyati") };
        if (it.satisFiyati === undefined && it.indirimliFiyat === undefined && it.piyasaFiyati === undefined) throw new PolicyError(`urunler[${i}]: en az bir fiyat alanı verin`);
        return it;
      });
      const rows = [];
      for (const [i, it] of items.entries()) {
        const v = await resolveOne(it, i);
        const yeni = {
          SatisFiyati: it.satisFiyati ?? (v.SatisFiyati as number),
          IndirimliFiyat: it.indirimliFiyat ?? (v.IndirimliFiyati as number),
          PiyasaFiyati: it.piyasaFiyati ?? (v.PiyasaFiyati as number),
        };
        if (yeni.IndirimliFiyat > 0 && yeni.IndirimliFiyat >= yeni.SatisFiyati) throw new PolicyError(`urunler[${i}] (${String(v.StokKodu)}): indirimli fiyat satış fiyatından düşük olmalıdır`);
        rows.push({ v, yeni, mevcut: { SatisFiyati: v.SatisFiyati, IndirimliFiyat: v.IndirimliFiyati, PiyasaFiyati: v.PiyasaFiyati, KdvOrani: v.KdvOrani, KdvDahil: v.KdvDahil, ParaBirimi: v.ParaBirimi } });
      }
      const preview = rows.map(({ v, yeni, mevcut }) => ({ varyasyonId: v.ID, stokKodu: v.StokKodu, mevcut, yeni }));
      if (bool(a, "dryRun", true)) return format({ onizleme: true, not: 'Değişiklik uygulanmadı. Kullanıcı onaylarsa aynı istekle "dryRun": false gönderin.', degisiklikler: preview }, cfg);
      const result = await callOperation(ctx, "UrunServis.UpdateUrunFiyat", {
        request: rows.map(({ v, yeni }) => ({
          UrunIds: String(v.ID),
          Fiyatlar: {
            SatisFiyati: yeni.SatisFiyati,
            IndirimliFiyat: yeni.IndirimliFiyat,
            PiyasaFiyati: yeni.PiyasaFiyati,
            KdvOrani: typeof v.KdvOrani === "number" ? Math.round(v.KdvOrani) : 0,
            KDVDahil: v.KdvDahil === true,
          },
        })),
        ayar: { UrunIdGoreGuncelle: true, IndirimliFiyatGuncelle: true, PiyasaFiyatiGuncelle: true },
      });
      assertServiceOk(result, "UpdateUrunFiyat");
      return format({ uygulandi: true, degisiklikler: preview }, cfg);
    },
  });

  const setOrderStatus = tool({
    name: "ticimax_set_order_status",
    title: "Sipariş durumunu değiştir",
    description: `Siparişin durumunu değiştirir (${orderStatuses.join(", ")}). Müşteriye bildirim gidebilir ve stok hareketi oluşabilir; bu yüzden müşteriye etki eden bir işlemdir: kullanıcıdan açık onay alıp "confirm": true gönderin. Varsayılan olarak müşteriye e-posta gönderilmez.`,
    operations: ["SetSiparisDurum"],
    inputSchema: {
      type: "object",
      properties: {
        siparisId: { type: "integer", minimum: 1 },
        siparisNo: { type: "string" },
        durum: { type: "string", enum: orderStatuses },
        musteriyeMailGonder: { type: "boolean", description: "true = müşteriye durum e-postası gönder (varsayılan false)" },
        stokIslemiYapma: { type: "boolean", description: "true = bu değişiklik stokları etkilemesin (varsayılan false)" },
        kargoTakipNo: { type: "string" },
        kargoTakipLink: { type: "string" },
        confirm: { type: "boolean" },
      },
      required: ["durum"],
      additionalProperties: false,
    },
    handler: async (a) => {
      assertAllowed("external", false, a.confirm, cfg, "ticimax_set_order_status");
      const id = int(a, "siparisId");
      const no = str(a, "siparisNo", 60);
      if (!id && !no) throw new PolicyError('"siparisId" ya da "siparisNo" verin');
      const durum = str(a, "durum", 40)!;
      statusIndex(durum, orderStatuses, "durum");
      const result = await callOperation(
        ctx,
        "SiparisServis.SetSiparisDurum",
        {
          request: {
            Durum: durum,
            SiparisID: id ?? 0,
            SiparisNo: no ?? null,
            MailBilgilendir: bool(a, "musteriyeMailGonder", false),
            PreventStockOperation: bool(a, "stokIslemiYapma", false),
            KargoTakipNo: str(a, "kargoTakipNo", 100) ?? null,
            KargoTakipLink: str(a, "kargoTakipLink", 500) ?? null,
          },
        },
        true,
      );
      assertServiceOk(result, "SetSiparisDurum");
      return format({ uygulandi: true, siparis: id ?? no, yeniDurum: durum }, cfg);
    },
  });

  const setCargo = tool({
    name: "ticimax_set_cargo_tracking",
    title: "Kargo takip numarası kaydet",
    description: 'Siparişe kargo takip numarası (ve isteğe bağlı takip linki) kaydeder. Müşteriye bildirim gidebileceği için kullanıcıdan açık onay alıp "confirm": true gönderin.',
    operations: ["SaveKargoTakipNo"],
    inputSchema: {
      type: "object",
      properties: {
        siparisId: { type: "integer", minimum: 1 },
        kargoTakipNo: { type: "string" },
        kargoKodu: { type: "string", description: "Kargo firması kodu (bkz. ticimax_reference_data tur=kargo_firmalari)" },
        kargoTakipLink: { type: "string" },
        takipLinkiGoster: { type: "boolean", description: "Takip linki müşteriye gösterilsin mi (varsayılan true)" },
        confirm: { type: "boolean" },
      },
      required: ["siparisId", "kargoTakipNo"],
      additionalProperties: false,
    },
    handler: async (a) => {
      assertAllowed("external", false, a.confirm, cfg, "ticimax_set_cargo_tracking");
      const id = int(a, "siparisId");
      const no = str(a, "kargoTakipNo", 100);
      if (!id || !no) throw new PolicyError('"siparisId" ve "kargoTakipNo" zorunludur');
      const link = str(a, "kargoTakipLink", 500);
      if (link && !/^https?:\/\//i.test(link)) throw new PolicyError('"kargoTakipLink" http(s) ile başlayan bir adres olmalıdır');
      const result = await callOperation(
        ctx,
        "SiparisServis.SaveKargoTakipNo",
        { siparisId: id, kargoKodu: str(a, "kargoKodu", 50) ?? null, kargoTakipNo: no, kargoTakipLink: link ?? null, BarkodBilgisi: null, KargoTakipLinkGoster: bool(a, "takipLinkiGoster", true) },
        true,
      );
      return format({ uygulandi: true, siparisId: id, kargoTakipNo: no, ticimaxSonucu: result }, cfg);
    },
  });

  return [searchProducts, getProduct, listCategories, listBrands, lowStock, searchOrders, getOrder, salesSummary, searchCustomers, referenceData, updateStock, updatePrice, setOrderStatus, setCargo];
}
