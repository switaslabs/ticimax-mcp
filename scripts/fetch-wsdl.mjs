#!/usr/bin/env node
// Ticimax WSDL/XSD dosyalarını indirir (varsayılan: Ticimax'ın herkese açık demo mağazası).
// ticimax-mcp · Switas Consultancy (https://switas.com)
//
// Kullanım: node scripts/fetch-wsdl.mjs [https://magaza-adresi]
// Ardından: npm run catalog
// WSDL tanımı herkese açıktır; bu betik yetki kodu kullanmaz.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const store = (process.argv[2] ?? "https://demo.ticimax.com").replace(/\/+$/, "");
if (!/^https:\/\/[a-z0-9.-]+$/i.test(store)) {
  console.error("Mağaza adresi https://alan.adi biçiminde olmalıdır.");
  process.exit(1);
}
const SERVICES = ["UrunServis", "SiparisServis", "UyeServis", "CustomServis"];
const out = join(root, "wsdl");
mkdirSync(out, { recursive: true });

async function get(url) {
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

for (const s of SERVICES) {
  const wsdl = await get(`${store}/Servis/${s}.svc?wsdl`);
  writeFileSync(join(out, `${s}.wsdl`), wsdl);
  const xsds = [...new Set([...wsdl.matchAll(/\?xsd=xsd(\d+)/g)].map((m) => m[1]))];
  for (const i of xsds) writeFileSync(join(out, `${s}.xsd${i}`), await get(`${store}/Servis/${s}.svc?xsd=xsd${i}`));
  console.log(`${s}: WSDL + ${xsds.length} XSD`);
}
console.log("Tamam. Kataloğu yeniden üretmek için: npm run catalog");
