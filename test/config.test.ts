import { describe, expect, it } from "vitest";
import { capMode, ConfigError, loadConfig, loadSettings, publicConfig, validateApiKey } from "../src/config.js";
import { assertPublicHost, isPrivateAddress, normalizeStoreUrl, StoreUrlError } from "../src/store-url.js";
import { FAKE_KEY } from "./helpers.js";

describe("mağaza adresi", () => {
  it("farklı yazımları kök https adrese çevirir", () => {
    expect(normalizeStoreUrl("magazam.com")).toBe("https://magazam.com");
    expect(normalizeStoreUrl("https://www.Magazam.com/")).toBe("https://www.magazam.com");
    expect(normalizeStoreUrl(" https://www.magazam.com/Servis/UrunServis.svc?wsdl ")).toBe("https://www.magazam.com");
    expect(normalizeStoreUrl("https://www.magazam.com:443")).toBe("https://www.magazam.com");
  });

  it("http, IP, yerel ad, özel port ve kullanıcı bilgisini reddeder", () => {
    for (const bad of ["http://magazam.com", "https://127.0.0.1", "https://10.0.0.5", "https://[::1]", "https://localhost", "https://magaza.local", "https://magazam.com:8443", "https://u:p@magazam.com", "https://intranet", "ftp://x.com", "https://bad_host.com"]) {
      expect(() => normalizeStoreUrl(bad), bad).toThrow(StoreUrlError);
    }
  });

  it("özel IP aralıklarını tanır", () => {
    for (const ip of ["10.1.2.3", "172.16.0.1", "192.168.1.1", "127.0.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "185.1.2.3", "2a00:1450:4001::1"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it("özel IP'ye çözülen alan adlarını engeller (DNS rebinding / SSRF)", async () => {
    await expect(assertPublicHost("https://www.magazam.com", async () => ["10.0.0.7"])).rejects.toThrow(/özel/);
    await expect(assertPublicHost("https://www.magazam.com", async () => ["93.184.216.34", "127.0.0.1"])).rejects.toThrow();
    await expect(assertPublicHost("https://www.magazam.com", async () => ["93.184.216.34"])).resolves.toBeUndefined();
  });
});

describe("yapılandırma", () => {
  const base = { TICIMAX_STORE_URL: "www.ornek.com", TICIMAX_API_KEY: FAKE_KEY };

  it("güvenli varsayılanlarla yüklenir", () => {
    const c = loadConfig(base);
    expect(c).toMatchObject({ storeUrl: "https://www.ornek.com", mode: "readonly", allowExternal: false, allowSensitive: false, maskPersonalData: true });
  });

  it("eksik mağaza bilgilerini birlikte raporlar", () => {
    try {
      loadConfig({});
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      expect((e as Error).message).toMatch(/TICIMAX_STORE_URL/);
      expect((e as Error).message).toMatch(/TICIMAX_API_KEY/);
    }
  });

  it("geçersiz değerleri reddeder", () => {
    expect(() => loadSettings({ TICIMAX_MODE: "admin" })).toThrow(ConfigError);
    expect(() => loadSettings({ TICIMAX_ALLOW_EXTERNAL: "belki" })).toThrow(ConfigError);
    expect(() => validateApiKey("abc def ghi")).toThrow(ConfigError);
    expect(() => validateApiKey("abc<script>")).toThrow(ConfigError);
    expect(() => validateApiKey("kısa")).toThrow(ConfigError);
  });

  it("publicConfig yetki kodunu göstermez", () => {
    const text = JSON.stringify(publicConfig(loadConfig(base)));
    expect(text).not.toContain(FAKE_KEY);
    expect(text).toContain("gizlendi");
  });

  it("capMode tavanı aşmaz", () => {
    expect(capMode("full", "write")).toBe("write");
    expect(capMode("readonly", "full")).toBe("readonly");
    expect(capMode("write", "readonly")).toBe("readonly");
  });
});
