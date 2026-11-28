import { describe, expect, it } from "vitest";
import { PolicyError } from "../src/policy.js";
import { buildEnvelope, parseResponse, TicimaxError } from "../src/soap.js";
import { catalog, cfg, client, FAKE_KEY, fakeFetch, fault, soap } from "./helpers.js";

const op = (id: string) => catalog.find(id)!;

describe("katalog", () => {
  it("dört servisin operasyonlarını içerir ve yetki parametresini ayırır", () => {
    expect(catalog.operations.length).toBeGreaterThan(200);
    const sel = op("UrunServis.SelectUrun");
    expect(sel.authParam).toBe("UyeKodu");
    expect(sel.params.map((p) => p.name)).toEqual(["f", "s"]);
    expect(op("UrunServis.DeleteUrunOlusturmaGrup").authParam).toBe("uyeKodu");
    expect(op("SiparisServis.SelectHediyeCeki").authParam).toBe("memberCode");
    expect(op("UyeServis.GirisYap").authParam).toBeUndefined();
    expect(catalog.find("selecturun")?.id).toBe("UrunServis.SelectUrun");
  });

  it("kalıtımla gelen alanları önce sıralar", () => {
    const names = catalog.fields("UrunServis", "dc:UpdateUrunFiyatResponse").map((f) => f.name);
    expect(names).toEqual(["ErrorCode", "ErrorMessage", "IsError"]);
  });
});

describe("SOAP zarfı", () => {
  it("alanları şemadaki sıraya göre ve doğru ad alanlarıyla yazar", () => {
    const xml = buildEnvelope(catalog, op("UrunServis.SelectUrun"), { s: { KayitSayisi: 10, BaslangicIndex: 0 }, f: { MarkaID: 3, Aktif: -1, KategoriIDList: [5, 6] } }, FAKE_KEY);
    expect(xml).toContain(`<tns:SelectUrun><tns:UyeKodu>${FAKE_KEY}</tns:UyeKodu><tns:f>`);
    expect(xml.indexOf("<dc:Aktif>")).toBeLessThan(xml.indexOf("<dc:KategoriIDList>"));
    expect(xml.indexOf("<dc:KategoriIDList>")).toBeLessThan(xml.indexOf("<dc:MarkaID>"));
    expect(xml).toContain("<dc:KategoriIDList><arr:int>5</arr:int><arr:int>6</arr:int></dc:KategoriIDList>");
    expect(xml.indexOf("<dc:BaslangicIndex>")).toBeLessThan(xml.indexOf("<dc:KayitSayisi>"));
  });

  it("metinleri XML için kaçışlar ve null'ı i:nil olarak yazar", () => {
    const xml = buildEnvelope(catalog, op("UrunServis.SelectUrun"), { f: { StokKodu: `A<B>&"C'` }, s: null }, FAKE_KEY);
    expect(xml).toContain("<dc:StokKodu>A&lt;B&gt;&amp;&quot;C&apos;</dc:StokKodu>");
    expect(xml).toContain('<tns:s i:nil="true"/>');
  });

  it("tarih, enum ve sayı doğrulaması yapar", () => {
    const so = op("SiparisServis.SetSiparisDurum");
    expect(buildEnvelope(catalog, so, { request: { Durum: "KargoyaVerildi", SiparisID: 5 } }, FAKE_KEY)).toContain("<dc:Durum>KargoyaVerildi</dc:Durum>");
    expect(() => buildEnvelope(catalog, so, { request: { Durum: "Kargoda" } }, FAKE_KEY)).toThrow(/şu değerlerden biri/);
    expect(() => buildEnvelope(catalog, op("UrunServis.SelectUrun"), { f: { Aktif: 1.5 } }, FAKE_KEY)).toThrow(PolicyError);
    expect(() => buildEnvelope(catalog, op("UrunServis.SelectUrun"), { f: { EklemeTarihiBaslangic: "01.01.2025" } }, FAKE_KEY)).toThrow(/tarih/);
    expect(buildEnvelope(catalog, op("UrunServis.SelectUrun"), { f: { EklemeTarihiBaslangic: "2025-01-01" } }, FAKE_KEY)).toContain("2025-01-01T00:00:00");
  });

  it("bilinmeyen alanlarda doğru yazımı önerir", () => {
    expect(() => buildEnvelope(catalog, op("UrunServis.SelectUrun"), { f: { aktif: 1 } }, FAKE_KEY)).toThrow(/aktif \(doğrusu: Aktif\)/);
  });

  it("yetki kodundaki XML karakterlerini kaçışlar", () => {
    expect(buildEnvelope(catalog, op("SiparisServis.SelectSiparisDurumlari"), {}, "a&b")).toContain("<tns:UyeKodu>a&amp;b</tns:UyeKodu>");
  });
});

describe("yanıt çözümleme", () => {
  it("dizileri, iç içe nesneleri, sayıları ve nil değerleri çözer", () => {
    const xml = soap(
      "SelectUrun",
      `<SelectUrunResult><a:UrunKarti><a:Aktif>true</a:Aktif><a:ID>12</a:ID><a:UrunAdi>Kazak &amp; Hırka</a:UrunAdi><a:Varyasyonlar><a:Varyasyon><a:ID>99</a:ID><a:SatisFiyati>149.9</a:SatisFiyati><a:StokKodu>KZ-1</a:StokKodu></a:Varyasyon></a:Varyasyonlar><a:Marka i:nil="true"/></a:UrunKarti></SelectUrunResult>`,
    );
    const r = parseResponse(catalog, op("UrunServis.SelectUrun"), xml) as Array<Record<string, unknown>>;
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ Aktif: true, ID: 12, UrunAdi: "Kazak & Hırka", Marka: null, Varyasyonlar: [{ ID: 99, SatisFiyati: 149.9, StokKodu: "KZ-1" }] });
  });

  it("tek öğeli ve boş dizileri doğru çözer", () => {
    const empty = parseResponse(catalog, op("UrunServis.SelectUrun"), soap("SelectUrun", "<SelectUrunResult/>"));
    expect(empty).toEqual([]);
  });

  it("SOAP hatasını anlaşılır mesaja çevirir", () => {
    expect(() => parseResponse(catalog, op("UrunServis.SelectUrunCount"), fault("Hatalı Kullanıcı Kodu"))).toThrow(/Yetki kodunu/);
  });
});

describe("HTTP istemcisi", () => {
  it("doğru adres ve SOAPAction ile istek atar", async () => {
    const f = fakeFetch(() => soap("SelectUrunCount", "<SelectUrunCountResult>42</SelectUrunCountResult>"));
    const r = await client(cfg(), f.impl).call(op("UrunServis.SelectUrunCount"), { f: { Aktif: -1 } });
    expect(r).toBe(42);
    expect(f.calls[0]!.url).toBe("https://www.ornek-magaza.com/Servis/UrunServis.svc");
    expect(f.calls[0]!.action).toBe("http://tempuri.org/IUrunServis/SelectUrunCount");
  });

  it("yönlendirmeyi takip etmez, doğru adresi önerir", async () => {
    const f = fakeFetch(() => new Response(null, { status: 301, headers: { location: "https://www.ornek-magaza.com.tr/Servis/UrunServis.svc" } }));
    await expect(client(cfg(), f.impl).call(op("UrunServis.SelectUrunCount"), {})).rejects.toThrow(/https:\/\/www\.ornek-magaza\.com\.tr/);
  });

  it("404 ve HTTP hatalarını açıklar, 500 + Fault'u çözer", async () => {
    await expect(client(cfg(), fakeFetch(() => new Response("yok", { status: 404 })).impl).call(op("UrunServis.SelectUrunCount"), {})).rejects.toThrow(/Ticimax mağazası/);
    await expect(client(cfg(), fakeFetch(() => new Response("x", { status: 403 })).impl).call(op("UrunServis.SelectUrunCount"), {})).rejects.toThrow(TicimaxError);
    await expect(client(cfg(), fakeFetch(() => new Response(fault("Kayıt bulunamadı"), { status: 500 })).impl).call(op("UrunServis.SelectUrunCount"), {})).rejects.toThrow(/Kayıt bulunamadı/);
  });
});
