import { describe, expect, it } from "vitest";
import { assertAllowed, decide, PolicyError } from "../src/policy.js";
import { classify } from "../src/risk.js";
import { catalog } from "./helpers.js";

describe("risk sınıflandırması", () => {
  it("adlara ve açık listelere göre sınıflar", () => {
    expect(classify("SelectUrun")).toBe("read");
    expect(classify("GetKargoSecenek")).toBe("read");
    expect(classify("SiparisKargoTakipNoKontrol")).toBe("read");
    expect(classify("StokAdediGuncelle")).toBe("write");
    expect(classify("SaveUrun")).toBe("write");
    expect(classify("DeleteKategori")).toBe("destructive");
    expect(classify("SiparisAnonimlestir")).toBe("destructive");
    expect(classify("SetSiparisDurum")).toBe("external");
    expect(classify("SiparisUrunIptalIade")).toBe("external");
    expect(classify("SaveEFatura")).toBe("external");
    expect(classify("SaveUye")).toBe("sensitive");
    expect(classify("SelectWebhook")).toBe("sensitive");
    expect(classify("GirisYap")).toBe("sensitive");
  });

  it("katalogdaki her operasyonun bir riski vardır", () => {
    for (const o of catalog.operations) expect(["read", "write", "destructive", "external", "sensitive"]).toContain(o.risk);
    expect(catalog.operations.filter((o) => o.risk === "read").length).toBeGreaterThan(80);
  });
});

describe("politika", () => {
  const ro = { mode: "readonly" as const, allowExternal: false, allowSensitive: false };
  const full = { mode: "full" as const, allowExternal: true, allowSensitive: true };

  it("salt-okuma modunda yalnızca okumaya izin verir", () => {
    expect(decide("read", true, ro).allowed).toBe(true);
    expect(decide("write", false, ro).allowed).toBe(false);
    expect(decide("external", false, { ...ro, allowExternal: true }).allowed).toBe(false);
    expect(decide("sensitive", true, ro).allowed).toBe(false);
  });

  it("geri alınamaz, müşteriye etki eden ve hassas yazmalarda onay ister", () => {
    expect(() => assertAllowed("destructive", false, undefined, full, "x")).toThrow(/confirm/);
    expect(() => assertAllowed("external", false, "true", full, "x")).toThrow(PolicyError);
    expect(() => assertAllowed("external", false, true, full, "x")).not.toThrow();
    expect(() => assertAllowed("sensitive", true, undefined, full, "x")).not.toThrow();
    expect(() => assertAllowed("sensitive", false, true, { ...full, mode: "write" }, "x")).toThrow(/full/);
  });

  it("silme için full mod gerekir", () => {
    expect(decide("destructive", false, { ...full, mode: "write" }).allowed).toBe(false);
  });
});
