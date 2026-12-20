import { describe, expect, it } from "vitest";
import type { Config } from "../src/config.js";
import { createServer } from "../src/server.js";
import { catalog, cfg, FAKE_KEY, fakeFetch, soap } from "./helpers.js";

function setup(over: Partial<Config>, handler: Parameters<typeof fakeFetch>[0]) {
  const f = fakeFetch(handler);
  const { tools } = createServer(cfg(over), { catalog, fetch: f.impl, checkHost: false });
  const run = async (name: string, args: Record<string, unknown> = {}) => {
    const t = tools.find((x) => x.name === name);
    if (!t) throw new Error(`araç yok: ${name}`);
    return t.handler(args);
  };
  return { tools, run, calls: f.calls };
}

const VARYASYON = `<SelectVaryasyonResult><a:Varyasyon><a:ID>501</a:ID><a:IndirimliFiyati>0</a:IndirimliFiyati><a:KdvDahil>true</a:KdvDahil><a:KdvOrani>20</a:KdvOrani><a:PiyasaFiyati>0</a:PiyasaFiyati><a:SatisFiyati>100</a:SatisFiyati><a:StokAdedi>3</a:StokAdedi><a:StokKodu>KZ-1</a:StokKodu></a:Varyasyon></SelectVaryasyonResult>`;

describe("araç görünürlüğü", () => {
  it("salt-okuma modunda yazma ve müşteriye etki eden araçlar listelenmez", () => {
    const { tools } = setup({}, () => "");
    const names = tools.map((t) => t.name);
    expect(names).toContain("ticimax_search_products");
    expect(names).toContain("ticimax_sales_summary");
    expect(names).toContain("ticimax_call_operation");
    expect(names).not.toContain("ticimax_update_stock");
    expect(names).not.toContain("ticimax_set_order_status");
  });

  it("write modunda stok/fiyat araçları açılır; müşteriye etki edenler ayrı izin ister", () => {
    const names = setup({ mode: "write" }, () => "").tools.map((t) => t.name);
    expect(names).toContain("ticimax_update_stock");
    expect(names).toContain("ticimax_update_price");
    expect(names).not.toContain("ticimax_set_order_status");
    expect(setup({ mode: "write", allowExternal: true }, () => "").tools.map((t) => t.name)).toContain("ticimax_set_order_status");
  });

  it("TICIMAX_TOOLSETS ile servis bazında operasyon araçları açılır", () => {
    const names = setup({ toolsets: ["siparis"] }, () => "").tools.map((t) => t.name);
    expect(names).toContain("ticimax_siparis_SelectSiparisUrun");
    expect(names).not.toContain("ticimax_siparis_SetSiparisDurum");
    expect(names.every((n) => n.length <= 64)).toBe(true);
  });
});

describe("ürün araçları", () => {
  it("filtrede 'filtre yok' değerlerini (-1 / 0) açıkça gönderir", async () => {
    const { run, calls } = setup({}, (op) =>
      op === "SelectUrunCount" ? soap(op, "<SelectUrunCountResult>1</SelectUrunCountResult>") : soap(op, `<SelectUrunResult><a:UrunKarti><a:ID>7</a:ID><a:UrunAdi>Kazak</a:UrunAdi></a:UrunKarti></SelectUrunResult>`),
    );
    const out = JSON.parse(await run("ticimax_search_products", { markaId: 3 }));
    expect(out).toMatchObject({ toplamKayit: 1, kayitSayisi: 1, urunler: [{ ID: 7, UrunAdi: "Kazak" }] });
    const body = calls.find((c) => c.action.endsWith("/SelectUrun"))!.body;
    expect(body).toContain("<dc:Aktif>-1</dc:Aktif>");
    expect(body).toContain("<dc:Vitrin>-1</dc:Vitrin>");
    expect(body).toContain("<dc:KategoriID>0</dc:KategoriID>");
    expect(body).toContain("<dc:MarkaID>3</dc:MarkaID>");
    expect(body).toContain("<dc:KayitSayisinaGoreGetir>true</dc:KayitSayisinaGoreGetir>");
    expect(body).toContain(`<tns:UyeKodu>${FAKE_KEY}</tns:UyeKodu>`);
  });
});

describe("sipariş araçları", () => {
  it("tüm tam sayı filtrelerini -1 ile doldurur ve son 7 günü sorgular", async () => {
    const { run, calls } = setup({}, (op) => soap(op, `<SelectSiparisResult><a:WebSiparis><a:AdiSoyadi>Ayşe Yılmaz</a:AdiSoyadi><a:ID>1</a:ID><a:SiparisNo>S-1</a:SiparisNo><a:SiparisToplamTutari>250.5</a:SiparisToplamTutari></a:WebSiparis></SelectSiparisResult>`));
    const out = await run("ticimax_search_orders", { durum: "Onaylandi" });
    expect(out).toContain("S-1");
    expect(out).not.toContain("Ayşe Yılmaz");
    expect(out).toContain("A*** Y***");
    const body = calls[0]!.body;
    expect(body).toContain("<dc:SiparisDurumu>2</dc:SiparisDurumu>");
    expect(body).toContain("<dc:OdemeDurumu>-1</dc:OdemeDurumu>");
    expect(body).toContain("<dc:SiparisID>-1</dc:SiparisID>");
    expect(body).toMatch(/<dc:SiparisTarihiBas>\d{4}-\d{2}-\d{2}T00:00:00<\/dc:SiparisTarihiBas>/);
  });

  it("satış özeti iptalleri hariç tutar ve para birimine göre toplar", async () => {
    const order = (id: number, durum: number, tutar: number) => `<a:WebSiparis><a:Durum>${durum}</a:Durum><a:ID>${id}</a:ID><a:ParaBirimi>TRY</a:ParaBirimi><a:SiparisTarihi>2025-03-0${id}T10:00:00</a:SiparisTarihi><a:SiparisToplamTutari>${tutar}</a:SiparisToplamTutari></a:WebSiparis>`;
    const { run } = setup({}, (op) => soap(op, `<SelectSiparisResult>${order(1, 2, 100)}${order(2, 7, 300)}${order(3, 8, 999)}</SelectSiparisResult>`));
    const out = JSON.parse(await run("ticimax_sales_summary", { baslangic: "2025-03-01", bitis: "2025-03-31" }));
    expect(out.hesabaKatilan).toBe(2);
    expect(out.haricTutulan).toBe(1);
    expect(out.genel).toEqual([{ paraBirimi: "TRY", siparisSayisi: 2, ciro: 400, ortalamaSepet: 200 }]);
    expect(out.kirilim).toHaveLength(2);
  });

  it("satış özeti BaslangicIndex'i sayfa numarası olarak gönderip son sayfaya kadar okur", async () => {
    // 250 siparişlik mağaza: sayfa 0 ve 1 doludur (100), sayfa 2'de 50 kayıt vardır.
    const wo = (id: number) => `<a:WebSiparis><a:Durum>0</a:Durum><a:ID>${id}</a:ID><a:ParaBirimi>TRY</a:ParaBirimi><a:SiparisDurumu>Siparişiniz Alındı</a:SiparisDurumu><a:SiparisTarihi>2026-11-27T10:00:00</a:SiparisTarihi><a:SiparisToplamTutari>10</a:SiparisToplamTutari></a:WebSiparis>`;
    const { run, calls } = setup({}, (op, body) => {
      const page = Number(/<dc:BaslangicIndex>(\d+)<\/dc:BaslangicIndex>/.exec(body)![1]);
      const size = Number(/<dc:KayitSayisi>(\d+)<\/dc:KayitSayisi>/.exec(body)![1]);
      const ids = Array.from({ length: size }, (_, i) => 250 - page * size - i).filter((id) => id > 0);
      return soap(op, `<SelectSiparisResult>${ids.map(wo).join("")}</SelectSiparisResult>`);
    });
    const out = JSON.parse(await run("ticimax_sales_summary", { baslangic: "2026-11-27", bitis: "2026-11-27", gruplama: "durum", odemeDurumu: "Onaylandi" }));
    expect(out.islenenSiparis).toBe(250);
    expect(out.uyari).toBeUndefined();
    expect(out.genel[0]).toMatchObject({ siparisSayisi: 250, ciro: 2500 });
    expect(out.kirilim).toEqual([{ anahtar: "Siparişiniz Alındı", paraBirimi: "TRY", siparisSayisi: 250, ciro: 2500 }]);
    const pages = calls.map((c) => Number(/<dc:BaslangicIndex>(\d+)</.exec(c.body)![1]));
    expect(pages).toEqual([0, 1, 2]);
    expect(calls[0]!.body).toContain("<dc:OdemeDurumu>1</dc:OdemeDurumu>");
  });

  it("sipariş listesinde 2. sayfa BaslangicIndex=1 olarak gider", async () => {
    const { run, calls } = setup({}, (op) => soap(op, "<SelectSiparisResult></SelectSiparisResult>"));
    await run("ticimax_search_orders", { sayfa: 2, sayfaBoyutu: 25 });
    expect(calls[0]!.body).toContain("<dc:BaslangicIndex>1</dc:BaslangicIndex>");
  });

  it("satış özeti saat penceresi, saatli aralık ve kampanya kırılımı verir", async () => {
    const k = (ad: string) => `<a:WebSiparisKampanya><a:KampanyaID>1</a:KampanyaID><a:KampanyaTanim>${ad}</a:KampanyaTanim></a:WebSiparisKampanya>`;
    const wo = (id: number, t: string, tutar: number, kampanyalar: string[]) =>
      `<a:WebSiparis><a:Durum>2</a:Durum><a:ID>${id}</a:ID><a:Kampanyalar>${kampanyalar.map(k).join("")}</a:Kampanyalar><a:ParaBirimi>TRY</a:ParaBirimi><a:SiparisTarihi>${t}</a:SiparisTarihi><a:SiparisToplamTutari>${tutar}</a:SiparisToplamTutari></a:WebSiparis>`;
    const orders = [
      wo(1, "2026-03-13T21:30:00", 100, []),
      wo(2, "2026-03-13T22:15:00", 1000, ["Gece 1.000 TL İndirim"]),
      wo(3, "2026-03-14T01:05:00", 2000, ["Gece 1.000 TL İndirim", "3 ve Üzeri %20"]),
      wo(4, "2026-03-14T09:59:00", 400, ["3 ve Üzeri %20"]),
      wo(5, "2026-03-14T12:00:00", 800, ["Gece 1.000 TL İndirim"]),
    ].join("");
    const { run, calls } = setup({}, (op) => soap(op, `<SelectSiparisResult>${orders}</SelectSiparisResult>`));

    const night = JSON.parse(await run("ticimax_sales_summary", { baslangic: "2026-03-13", bitis: "2026-03-14", baslangicSaati: "22:00", bitisSaati: "10:00", saatAraligi: "22-10", gruplama: "saat" }));
    expect(night.genel[0]).toMatchObject({ siparisSayisi: 3, ciro: 3400 });
    expect(night.kirilim.map((r: { anahtar: string }) => r.anahtar)).toEqual(["01", "09", "22"]);
    expect(calls[0]!.body).toContain("<dc:SiparisTarihiBas>2026-03-13T22:00:00</dc:SiparisTarihiBas>");
    expect(calls[0]!.body).toContain("<dc:SiparisTarihiSon>2026-03-14T10:00:59</dc:SiparisTarihiSon>");
    expect(calls[0]!.body).toContain("<dc:KampanyaGetir>false</dc:KampanyaGetir>");

    const byCampaign = JSON.parse(await run("ticimax_sales_summary", { baslangic: "2026-03-13", bitis: "2026-03-14", gruplama: "kampanya" }));
    expect(calls.at(-1)!.body).toContain("<dc:KampanyaGetir>true</dc:KampanyaGetir>");
    expect(byCampaign.genel[0]).toMatchObject({ siparisSayisi: 5, ciro: 4300 });
    expect(byCampaign.kirilim[0]).toMatchObject({ anahtar: "Gece 1.000 TL İndirim", siparisSayisi: 3, ciro: 3800 });
    expect(byCampaign.kirilim.find((r: { anahtar: string }) => r.anahtar === "(kampanyasız)")).toMatchObject({ ciro: 100 });

    const onlyNight = JSON.parse(await run("ticimax_sales_summary", { baslangic: "2026-03-13", bitis: "2026-03-14", saatAraligi: "22-10", kampanyaIcerir: "gece" }));
    expect(onlyNight.genel[0]).toMatchObject({ siparisSayisi: 2, ciro: 3000 });

    await expect(run("ticimax_sales_summary", { saatAraligi: "22" })).rejects.toThrow(/HH-HH/);
    await expect(run("ticimax_sales_summary", { baslangicSaati: "25:00" })).rejects.toThrow(/HH:mm/);
  });

  it("366 günden uzun aralıkları reddeder", async () => {
    const { run } = setup({}, () => "");
    await expect(run("ticimax_sales_summary", { baslangic: "2023-01-01", bitis: "2025-01-01" })).rejects.toThrow(/en fazla 366/);
  });
});

describe("yazma araçları", () => {
  it("stok güncelleme önce önizleme yapar, dryRun=false ile uygular", async () => {
    const { run, calls } = setup({ mode: "write" }, (op) => (op === "SelectVaryasyon" ? soap(op, VARYASYON) : soap(op, "<StokAdediGuncelleResult>1</StokAdediGuncelleResult>")));
    const preview = JSON.parse(await run("ticimax_update_stock", { urunler: [{ stokKodu: "KZ-1", adet: 10 }] }));
    expect(preview.onizleme).toBe(true);
    expect(preview.degisiklikler).toEqual([{ varyasyonId: 501, stokKodu: "KZ-1", mevcutStok: 3, yeniStok: 10 }]);
    expect(calls.some((c) => c.action.endsWith("StokAdediGuncelle"))).toBe(false);

    const applied = JSON.parse(await run("ticimax_update_stock", { urunler: [{ stokKodu: "KZ-1", adet: 10 }], dryRun: false }));
    expect(applied.uygulandi).toBe(true);
    const body = calls.find((c) => c.action.endsWith("StokAdediGuncelle"))!.body;
    expect(body).toContain("<tns:urunler><dc:Varyasyon>");
    expect(body).toContain("<dc:ID>501</dc:ID>");
    expect(body).toContain("<dc:StokAdedi>10</dc:StokAdedi>");
  });

  it("fiyat güncellemede verilmeyen fiyatları mevcut değerle korur", async () => {
    const { run, calls } = setup({ mode: "write" }, (op) =>
      op === "SelectVaryasyon" ? soap(op, VARYASYON) : soap(op, "<UpdateUrunFiyatResult><a:ErrorCode>0</a:ErrorCode><a:IsError>false</a:IsError></UpdateUrunFiyatResult>"),
    );
    await run("ticimax_update_price", { urunler: [{ varyasyonId: 501, indirimliFiyat: 80 }], dryRun: false });
    const body = calls.find((c) => c.action.endsWith("UpdateUrunFiyat"))!.body;
    expect(body).toContain("<dc:IndirimliFiyat>80</dc:IndirimliFiyat>");
    expect(body).toContain("<dc:SatisFiyati>100</dc:SatisFiyati>");
    expect(body).toContain("<dc:UrunIds>501</dc:UrunIds>");
    expect(body).toContain("<dc:UrunIdGoreGuncelle>true</dc:UrunIdGoreGuncelle>");
  });

  it("indirimli fiyat satış fiyatından yüksekse reddeder", async () => {
    const { run } = setup({ mode: "write" }, (op) => soap(op, VARYASYON));
    await expect(run("ticimax_update_price", { urunler: [{ stokKodu: "KZ-1", indirimliFiyat: 150 }] })).rejects.toThrow(/indirimli fiyat/);
  });

  it("sipariş durumu açık onay olmadan değişmez ve varsayılan olarak müşteriye e-posta göndermez", async () => {
    const { run, calls } = setup({ mode: "write", allowExternal: true }, (op) => soap(op, "<SetSiparisDurumResult><a:IsError>false</a:IsError></SetSiparisDurumResult>"));
    await expect(run("ticimax_set_order_status", { siparisId: 5, durum: "KargoyaVerildi" })).rejects.toThrow(/confirm/);
    expect(calls).toHaveLength(0);
    await run("ticimax_set_order_status", { siparisId: 5, durum: "KargoyaVerildi", confirm: true });
    expect(calls[0]!.body).toContain("<dc:MailBilgilendir>false</dc:MailBilgilendir>");
  });

  it("Ticimax IsError döndürürse hatayı yüzeye çıkarır", async () => {
    const { run } = setup({ mode: "write", allowExternal: true }, (op) => soap(op, "<SetSiparisDurumResult><a:ErrorMessage>Sipariş bulunamadı</a:ErrorMessage><a:IsError>true</a:IsError></SetSiparisDurumResult>"));
    await expect(run("ticimax_set_order_status", { siparisId: 5, durum: "Iptal", confirm: true })).rejects.toThrow(/Sipariş bulunamadı/);
  });
});

describe("genel çağrı aracı", () => {
  it("salt-okuma modunda yazma operasyonlarını engeller", async () => {
    const { run, calls } = setup({}, () => "");
    await expect(run("ticimax_call_operation", { operation: "UrunServis.SaveUrun", args: {} })).rejects.toThrow(/salt-okuma/);
    expect(calls).toHaveLength(0);
  });

  it("UyeKodu gönderilmesine izin vermez ve doğru yazımı önerir", async () => {
    const { run } = setup({}, () => "");
    await expect(run("ticimax_call_operation", { operation: "SelectSiparisUrun", args: { UyeKodu: "x" } })).rejects.toThrow(/otomatik eklenir/);
    await expect(run("ticimax_call_operation", { operation: "SelectSiparisUrun", args: { SiparisId: 1 } })).rejects.toThrow(/doğrusu: siparisId/);
  });

  it("arama ve tarif araçları çalışır", async () => {
    const { run } = setup({}, () => "");
    const found = JSON.parse(await run("ticimax_search_operations", { query: "kargo takip" }));
    expect(found.sonuclar.map((r: { operasyon: string }) => r.operasyon)).toContain("SiparisServis.SaveKargoTakipNo");
    const desc = JSON.parse(await run("ticimax_describe_operation", { operation: "SiparisServis.SetSiparisDurum" }));
    expect(desc.durum).toMatch(/kapalı/);
    expect(desc.parametreler.request.tip.Durum).toMatch(/^enum\(/);
    const info = await run("ticimax_server_info");
    expect(info).toContain("Resmi Olmayan");
    expect(info).not.toContain(FAKE_KEY);
  });
});
