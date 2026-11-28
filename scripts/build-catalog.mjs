#!/usr/bin/env node
// Ticimax WSDL/XSD dosyalarından MCP sunucusunun kullandığı sade operasyon
// kataloğunu (catalog/ticimax-catalog.json) üretir.
// ticimax-mcp · Switas Consultancy (https://switas.com)
//
// Kullanım: node scripts/build-catalog.mjs [wsdl-klasörü]
// WSDL dosyalarını güncellemek için önce: npm run wsdl:fetch
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { XMLParser } from "fast-xml-parser";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = process.argv[2] ?? join(root, "wsdl");

/** Bilinen XML ad alanları için kısa önekler (katalogda ve SOAP zarfında kullanılır). */
export const NAMESPACES = {
  "http://www.w3.org/2001/XMLSchema": "xs",
  "http://tempuri.org/": "tns",
  "http://schemas.datacontract.org/2004/07/": "dc",
  "http://schemas.datacontract.org/2004/07/Ticimax.BL": "bl",
  "http://schemas.microsoft.com/2003/10/Serialization/": "ser",
  "http://schemas.microsoft.com/2003/10/Serialization/Arrays": "arr",
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  isArray: (name) =>
    ["xs:element", "xs:complexType", "xs:simpleType", "xs:enumeration", "xs:import", "wsdl:operation", "wsdl:portType", "wsdl:message", "wsdl:part"].includes(name),
});

const arr = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

function prefixOf(uri) {
  const p = NAMESPACES[uri];
  if (!p) throw new Error(`Bilinmeyen ad alanı: ${uri}`);
  return p;
}

/** "q41:UrunFiltre" gibi bir tip adını, öğe ve şema üzerindeki xmlns bildirimleriyle çözer. */
function resolveType(qname, elAttrs, schemaAttrs) {
  if (!qname) return "xs:anyType";
  const [pfx, local] = qname.includes(":") ? qname.split(":", 2) : ["", qname];
  const key = pfx ? `@xmlns:${pfx}` : "@xmlns";
  const uri = elAttrs[key] ?? schemaAttrs[key];
  if (!uri) throw new Error(`Çözülemeyen önek: ${qname}`);
  return `${prefixOf(uri)}:${local}`;
}

function fieldsOf(seq, schemaAttrs) {
  return arr(seq?.["xs:element"]).map((e) => {
    const f = { name: e["@name"], type: resolveType(e["@type"], e, schemaAttrs) };
    if (e["@nillable"] === "true") f.nillable = true;
    if (e["@minOccurs"] !== "0") f.required = true;
    if (e["@maxOccurs"] === "unbounded") f.many = true;
    return f;
  });
}

function parseSchema(xml, types, elements) {
  const schema = parser.parse(xml)["xs:schema"];
  const attrs = Object.fromEntries(Object.entries(schema).filter(([k]) => k.startsWith("@")));
  const ns = prefixOf(schema["@targetNamespace"]);

  for (const ct of arr(schema["xs:complexType"])) {
    const name = `${ns}:${ct["@name"]}`;
    const ext = ct["xs:complexContent"]?.["xs:extension"];
    if (ext) {
      types[name] = { kind: "complex", base: resolveType(ext["@base"], ext, attrs), fields: fieldsOf(ext["xs:sequence"], attrs) };
      continue;
    }
    const fields = fieldsOf(ct["xs:sequence"], attrs);
    if (fields.length === 1 && fields[0].many && ct["@name"].startsWith("ArrayOf")) {
      types[name] = { kind: "array", item: { name: fields[0].name, type: fields[0].type, ...(fields[0].nillable ? { nillable: true } : {}) } };
    } else {
      types[name] = { kind: "complex", fields };
    }
  }
  for (const st of arr(schema["xs:simpleType"])) {
    const name = `${ns}:${st["@name"]}`;
    const r = st["xs:restriction"];
    const list = st["xs:list"];
    if (r) types[name] = { kind: "enum", values: arr(r["xs:enumeration"]).map((x) => x["@value"]) };
    else if (list) {
      // [Flags] enum'lar: boşlukla ayrılmış değer listesi
      const inner = list["xs:simpleType"]?.["xs:restriction"];
      types[name] = { kind: "enum", flags: true, values: arr(inner?.["xs:enumeration"]).map((x) => x["@value"]) };
    }
  }
  if (ns === "tns") {
    for (const el of arr(schema["xs:element"])) {
      const ct = arr(el["xs:complexType"])[0];
      if (ct) elements[el["@name"]] = fieldsOf(ct["xs:sequence"], attrs);
    }
  }
}

const SKIP_OPS = new Set([]);
const catalog = { generatedFrom: "Ticimax WSDL (demo.ticimax.com)", services: {} };
const files = readdirSync(dir);
for (const wsdlFile of files.filter((f) => f.endsWith(".wsdl")).sort()) {
  const service = wsdlFile.replace(/\.wsdl$/, "");
  const types = {};
  const elements = {};
  for (const x of files.filter((f) => f.startsWith(`${service}.xsd`)).sort()) parseSchema(readFileSync(join(dir, x), "utf8"), types, elements);

  const defs = parser.parse(readFileSync(join(dir, wsdlFile), "utf8"))["wsdl:definitions"];
  const portType = arr(defs["wsdl:portType"])[0];
  const contract = portType["@name"];
  const operations = {};
  for (const op of arr(portType["wsdl:operation"])) {
    const name = op["@name"];
    if (SKIP_OPS.has(name)) continue;
    const doc = op["wsdl:documentation"];
    operations[name] = {
      action: op["wsdl:input"]["@wsaw:Action"] ?? `http://tempuri.org/${contract}/${name}`,
      input: elements[name] ?? [],
      output: elements[`${name}Response`] ?? [],
      ...(doc ? { doc: String(doc) } : {}),
    };
  }
  catalog.services[service] = { contract, path: `/Servis/${service}.svc`, operations, types };
}

mkdirSync(join(root, "catalog"), { recursive: true });
writeFileSync(join(root, "catalog", "ticimax-catalog.json"), JSON.stringify(catalog, null, 1) + "\n");
for (const [s, v] of Object.entries(catalog.services)) {
  console.log(`${s}: ${Object.keys(v.operations).length} operasyon, ${Object.keys(v.types).length} tip`);
}
