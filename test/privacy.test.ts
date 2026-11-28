import { describe, expect, it } from "vitest";
import { format } from "../src/executor.js";
import { maskString, shape } from "../src/privacy.js";
import { registerSecret } from "../src/redact.js";
import { FAKE_KEY } from "./helpers.js";

describe("kişisel veri maskeleme", () => {
  it("e-posta, telefon, ad ve adresleri maskeler", () => {
    expect(maskString("Mail", "ayse.yilmaz@gmail.com")).toBe("a***@g***.com");
    expect(maskString("CepTelefonu", "0532 123 45 67")).toBe("***67");
    expect(maskString("AdiSoyadi", "Ayşe Yılmaz")).toBe("A*** Y***");
    expect(maskString("TCKimlikNo", "12345678901")).toBe("12***01");
  });

  it("iç içe adres nesnelerini ve listeleri maskeler, diğer alanlara dokunmaz", () => {
    const out = shape(
      { ID: 5, UrunAdi: "Kazak", AdiSoyadi: "Ali Veli", TeslimatAdresi: { Adres: "Atatürk Cad. No 5", Il: "İstanbul", AliciTelefon: "05321234567" }, Mail: "a@b.co" },
      { maskPersonalData: true },
    ) as Record<string, any>;
    expect(out.ID).toBe(5);
    expect(out.UrunAdi).toBe("Kazak");
    expect(out.AdiSoyadi).toBe("A*** V***");
    expect(out.TeslimatAdresi.Adres).toBe("A*** C*** N*** 5");
    expect(out.TeslimatAdresi.AliciTelefon).toBe("***67");
    expect(JSON.stringify(out)).not.toContain("Ali Veli");
  });

  it("maskeleme kapalıyken bile parola ve kart alanlarını gizler", () => {
    const out = shape({ Sifre: "gizli123", KartNo: "4111111111111111", Mail: "a@b.co" }, { maskPersonalData: false }) as Record<string, unknown>;
    expect(out).toEqual({ Sifre: "[GİZLENDİ]", KartNo: "[GİZLENDİ]", Mail: "a@b.co" });
  });

  it("boş alanları ve boş tarihleri atar, 0 ve false değerlerini korur", () => {
    expect(shape({ a: null, b: "", c: [], d: "0001-01-01T00:00:00", e: 0, f: false, g: { h: null } }, { maskPersonalData: true })).toEqual({ e: 0, f: false });
  });

  it("format çıktısında yetki kodu görünmez", () => {
    registerSecret(FAKE_KEY);
    const text = format({ not: `hata: ${FAKE_KEY}`, UyeKodu: FAKE_KEY }, { maskPersonalData: true, maxResponseChars: 10_000 });
    expect(text).not.toContain(FAKE_KEY);
  });

  it("uzun yanıtları ipucuyla kırpar", () => {
    const text = format({ x: "a".repeat(5000) }, { maskPersonalData: true, maxResponseChars: 2000 });
    expect(text).toMatch(/kırpıldı/);
  });
});
