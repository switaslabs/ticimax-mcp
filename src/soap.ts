/**
 * Ticimax WCF (SOAP 1.1, BasicHttpBinding) istemcisi.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 *
 * WSDL çalışma anında indirilmez: zarf, paketle gelen katalogdaki şemaya göre
 * üretilir (WCF DataContract alanları şemadaki sırayla gönderilmelidir) ve
 * yanıt yine şemaya göre JSON'a çevrilir. Böylece sunucu, kullanıcının
 * verdiği adresten şema/kod çekmez; yalnızca /Servis/*.svc uçlarına POST atar.
 */
import { XMLParser } from "fast-xml-parser";
import type { Catalog, Field, Operation } from "./catalog.js";
import type { Store } from "./config.js";
import { PolicyError } from "./policy.js";
import { log } from "./redact.js";
import { assertPublicHost, type Resolver } from "./store-url.js";

export const NS: Record<string, string> = {
  tns: "http://tempuri.org/",
  dc: "http://schemas.datacontract.org/2004/07/",
  bl: "http://schemas.datacontract.org/2004/07/Ticimax.BL",
  ser: "http://schemas.microsoft.com/2003/10/Serialization/",
  arr: "http://schemas.microsoft.com/2003/10/Serialization/Arrays",
};

export class TicimaxError extends Error {
  override name = "TicimaxError";
  constructor(
    message: string,
    readonly status?: number,
    readonly faultCode?: string,
  ) {
    super(message);
  }
}

const MAX_RESPONSE_BYTES = 25 * 1024 * 1024;
const MAX_DEPTH = 12;

// ------------------------------------------------------------ serileştirme

const escapeXml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

const INT_TYPES: Record<string, [number, number]> = {
  int: [-2147483648, 2147483647],
  long: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  short: [-32768, 32767],
  byte: [-128, 127],
  unsignedByte: [0, 255],
  unsignedShort: [0, 65535],
  unsignedInt: [0, 4294967295],
  unsignedLong: [0, Number.MAX_SAFE_INTEGER],
};
const DATE_TIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,7})?)?(Z|[+-]\d{2}:\d{2})?)?$/;
const GUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function scalar(type: string, v: unknown, path: string): string {
  const [pfx, local] = type.split(":") as [string, string];
  const bad = (what: string) => new PolicyError(`"${path}" ${what} olmalıdır (gelen: ${JSON.stringify(v)?.slice(0, 60)})`);
  if (pfx === "xs" && local in INT_TYPES) {
    const n = typeof v === "string" && /^-?\d+$/.test(v.trim()) ? Number(v) : v;
    const [min, max] = INT_TYPES[local]!;
    if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) throw bad(`${min} ile ${max} arasında bir tam sayı`);
    return String(n);
  }
  switch (`${pfx}:${local}`) {
    case "xs:string":
    case "xs:anyURI":
      if (typeof v !== "string" && typeof v !== "number") throw bad("metin");
      return escapeXml(String(v));
    case "xs:boolean":
      if (typeof v === "boolean") return String(v);
      if (v === "true" || v === "false") return v;
      throw bad("true/false");
    case "xs:decimal":
    case "xs:double":
    case "xs:float": {
      const n = typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : v;
      if (typeof n !== "number" || !Number.isFinite(n)) throw bad("sayı");
      return String(n);
    }
    case "xs:dateTime":
      if (typeof v !== "string" || !DATE_TIME.test(v.trim())) throw bad("yyyy-MM-dd ya da yyyy-MM-ddTHH:mm:ss biçiminde tarih");
      return v.trim().length === 10 ? `${v.trim()}T00:00:00` : v.trim();
    case "ser:guid":
      if (typeof v !== "string" || !GUID.test(v)) throw bad("GUID");
      return v;
    case "ser:char":
      if (typeof v === "string" && v.length === 1) return String(v.charCodeAt(0));
      if (typeof v === "number" && Number.isInteger(v)) return String(v);
      throw bad("tek karakter");
    case "ser:duration":
    case "xs:base64Binary":
      if (typeof v !== "string") throw bad("metin");
      return escapeXml(v);
    default:
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return escapeXml(String(v));
      throw bad("basit bir değer");
  }
}

export class Serializer {
  constructor(
    private readonly catalog: Catalog,
    private readonly service: string,
  ) {}

  element(name: string, ns: string, field: Pick<Field, "type" | "nillable">, value: unknown, path: string, depth = 0): string {
    if (value === undefined) return "";
    const tag = `${ns}:${name}`;
    if (value === null) return field.nillable ? `<${tag} i:nil="true"/>` : "";
    return `<${tag}>${this.content(field.type, value, path, depth)}</${tag}>`;
  }

  content(type: string, value: unknown, path: string, depth: number): string {
    if (depth > MAX_DEPTH) throw new PolicyError(`"${path}" çok derin iç içe yapı içeriyor`);
    const [pfx] = type.split(":");
    if (pfx === "xs" || pfx === "ser") return scalar(type, value, path);
    const t = this.catalog.type(this.service, type);
    if (!t) return scalar("xs:string", value, path);
    switch (t.kind) {
      case "enum": {
        const vals = t.flags ? (Array.isArray(value) ? value : String(value).split(/[\s,]+/).filter(Boolean)) : [value];
        for (const x of vals) {
          if (typeof x !== "string" || !t.values.includes(x)) throw new PolicyError(`"${path}" şu değerlerden biri olmalıdır: ${t.values.join(", ")} (gelen: ${JSON.stringify(x)})`);
        }
        return (vals as string[]).join(" ");
      }
      case "array": {
        if (!Array.isArray(value)) throw new PolicyError(`"${path}" bir dizi (liste) olmalıdır`);
        if (value.length > 5000) throw new PolicyError(`"${path}" en fazla 5000 öğe içerebilir`);
        // WCF dizilerinde öğeler dizinin kendi ad alanında yazılır (ör. arr:int, dc:Varyasyon).
        const ns = type.split(":")[0]!;
        return value
          .map((item, i) => {
            if (item === null) return t.item.nillable ? `<${ns}:${t.item.name} i:nil="true"/>` : "";
            return `<${ns}:${t.item.name}>${this.content(t.item.type, item, `${path}[${i}]`, depth + 1)}</${ns}:${t.item.name}>`;
          })
          .join("");
      }
      case "complex": {
        if (typeof value !== "object" || Array.isArray(value)) throw new PolicyError(`"${path}" bir nesne olmalıdır`);
        const obj = value as Record<string, unknown>;
        const fields = this.catalog.fields(this.service, type);
        const known = new Map(fields.map((f) => [f.name, f]));
        const unknown = Object.keys(obj).filter((k) => !known.has(k));
        if (unknown.length) {
          const hints = unknown.map((k) => {
            const m = fields.find((f) => f.name.toLowerCase() === k.toLowerCase());
            return m ? `${k} (doğrusu: ${m.name})` : k;
          });
          throw new PolicyError(`"${path}" (${type.split(":")[1]}) için bilinmeyen alan(lar): ${hints.join(", ")}. ticimax_describe_operation ile alanları kontrol edin.`);
        }
        return fields.map((f) => this.element(f.name, f.ns, f, obj[f.name], `${path}.${f.name}`, depth + 1)).join("");
      }
    }
  }
}

export function buildEnvelope(catalog: Catalog, op: Operation, args: Record<string, unknown>, apiKey: string): string {
  const s = new Serializer(catalog, op.service);
  const parts: string[] = [];
  if (op.authParam) parts.push(`<tns:${op.authParam}>${escapeXml(apiKey)}</tns:${op.authParam}>`);
  for (const p of op.params) {
    const v = args[p.name];
    if ((v === undefined || v === null) && p.required) throw new PolicyError(`Zorunlu parametre eksik: "${p.name}"`);
    parts.push(s.element(p.name, "tns", p, v, p.name));
  }
  const xmlns = Object.entries(NS)
    .map(([k, v]) => ` xmlns:${k}="${v}"`)
    .join("");
  return `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" xmlns:i="http://www.w3.org/2001/XMLSchema-instance"${xmlns}><s:Body><tns:${op.name}>${parts.join("")}</tns:${op.name}></s:Body></s:Envelope>`;
}

// ------------------------------------------------------------ çözümleme

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: false,
  processEntities: true,
  htmlEntities: false,
});

function isNil(node: unknown): boolean {
  return typeof node === "object" && node !== null && (node as Record<string, unknown>)["@nil"] === "true";
}

function textOf(node: unknown): string {
  if (node === null || node === undefined) return "";
  if (typeof node === "object") return String((node as Record<string, unknown>)["#text"] ?? "");
  return String(node);
}

export class Decoder {
  constructor(
    private readonly catalog: Catalog,
    private readonly service: string,
  ) {}

  decode(type: string, node: unknown, depth = 0): unknown {
    if (node === undefined) return undefined;
    if (isNil(node)) return null;
    if (depth > 40) return "…";
    const [pfx, local] = type.split(":") as [string, string];
    if (pfx === "xs" || pfx === "ser") {
      const s = textOf(node);
      if (pfx === "xs" && (local in INT_TYPES || ["decimal", "double", "float"].includes(local))) {
        const n = Number(s);
        return s.trim() !== "" && Number.isFinite(n) && (Math.abs(n) <= Number.MAX_SAFE_INTEGER || !Number.isInteger(n)) ? n : s;
      }
      if (type === "xs:boolean") return s === "true";
      if (type === "ser:char") return /^\d+$/.test(s) ? String.fromCharCode(Number(s)) : s;
      return s;
    }
    const t = this.catalog.type(this.service, type);
    if (!t) return typeof node === "object" ? node : textOf(node);
    switch (t.kind) {
      case "enum":
        return textOf(node);
      case "array": {
        if (typeof node !== "object" || node === null) return [];
        const items = (node as Record<string, unknown>)[t.item.name];
        const list = items === undefined ? [] : Array.isArray(items) ? items : [items];
        return list.map((x) => this.decode(t.item.type, x, depth + 1));
      }
      case "complex": {
        if (typeof node !== "object" || node === null) return textOf(node) || null;
        const obj = node as Record<string, unknown>;
        const out: Record<string, unknown> = {};
        for (const f of this.catalog.fields(this.service, type)) {
          if (f.name in obj) out[f.name] = this.decode(f.type, obj[f.name], depth + 1);
        }
        return out;
      }
    }
  }
}

export function parseResponse(catalog: Catalog, op: Operation, xml: string): unknown {
  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(xml) as Record<string, unknown>;
  } catch {
    throw new TicimaxError("Ticimax yanıtı çözümlenemedi (geçerli XML değil).");
  }
  const body = (doc.Envelope as Record<string, unknown> | undefined)?.Body as Record<string, unknown> | undefined;
  if (!body) throw new TicimaxError("Ticimax yanıtında SOAP gövdesi yok.");
  const fault = body.Fault as Record<string, unknown> | undefined;
  if (fault) throw faultError(fault);
  const resp = body[`${op.name}Response`] as Record<string, unknown> | undefined;
  if (!resp) return null;
  const dec = new Decoder(catalog, op.service);
  if (op.output.length === 1) {
    const f = op.output[0]!;
    return dec.decode(f.type, resp[f.name]);
  }
  const out: Record<string, unknown> = {};
  for (const f of op.output) if (f.name in resp) out[f.name] = dec.decode(f.type, resp[f.name]);
  return out;
}

/** Ticimax'ın yetki kodu hatası mesajları ("Hatalı Kullanıcı Kodu", "Yetki kodu hatalı." ...). */
export function isAuthMessage(msg: string): boolean {
  return /yetki|kullan[ıi]c[ıi] ?kodu|[uü]ye ?kodu|unauthori[sz]|eri[sş]im izni/i.test(msg);
}

function faultError(fault: Record<string, unknown>, status?: number): TicimaxError {
  const code = textOf(fault.faultcode);
  let msg = textOf(fault.faultstring).trim() || "Bilinmeyen SOAP hatası";
  if (isAuthMessage(msg)) msg += " — Yetki kodunu (TICIMAX_API_KEY) ve web servis izinlerini kontrol edin.";
  return new TicimaxError(`Ticimax hatası: ${msg.slice(0, 2000)}`, status, code);
}

// ------------------------------------------------------------ HTTP

export interface SoapClientOptions {
  timeoutMs: number;
  fetch?: typeof fetch;
  resolver?: Resolver;
  /** false = DNS ile özel ağ denetimini atla (yalnızca testler için). */
  checkHost?: boolean;
}

const hostChecks = new Map<string, number>();
const HOST_CHECK_TTL = 60_000;

export class TicimaxClient {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly store: Store,
    private readonly catalog: Catalog,
    private readonly opts: SoapClientOptions,
  ) {
    this.fetchImpl = opts.fetch ?? globalThis.fetch;
  }

  get storeUrl(): string {
    return this.store.storeUrl;
  }

  async call(op: Operation, args: Record<string, unknown>): Promise<unknown> {
    const envelope = buildEnvelope(this.catalog, op, args, this.store.apiKey);
    if (this.opts.checkHost !== false) await this.checkHost();
    const url = `${this.store.storeUrl}${op.path}`;
    log.debug(`SOAP ${op.id} → ${url}`);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "text/xml; charset=utf-8", soapaction: `"${op.action}"`, accept: "text/xml", "user-agent": "ticimax-mcp (+https://github.com/switaslabs/ticimax-mcp)" },
        body: envelope,
        redirect: "manual",
        signal: AbortSignal.timeout(this.opts.timeoutMs),
      });
    } catch (err) {
      const e = err as Error;
      if (e.name === "TimeoutError" || e.name === "AbortError") throw new TicimaxError(`Ticimax ${this.opts.timeoutMs} ms içinde yanıt vermedi (${op.id}).`);
      throw new TicimaxError(`Mağazaya bağlanılamadı (${new URL(url).host}): ${e.message}`);
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location") ?? "";
      let hint = "";
      try {
        const u = new URL(loc, url);
        hint = ` Mağaza adresi olarak ${u.protocol}//${u.host} kullanmayı deneyin.`;
      } catch {
        /* yok say */
      }
      throw new TicimaxError(`Mağaza adresi başka bir adrese yönlendiriyor (HTTP ${res.status}).${hint}`, res.status);
    }
    const text = await readLimited(res, MAX_RESPONSE_BYTES);
    if (res.status === 404) throw new TicimaxError(`Ticimax servisi bulunamadı (HTTP 404): ${op.path}. Mağaza adresinin bir Ticimax mağazası olduğundan emin olun.`, 404);
    if (!res.ok && !/<(\w+:)?Fault[\s>]/.test(text)) {
      throw new TicimaxError(`Ticimax HTTP ${res.status} döndürdü${res.status === 403 ? " — mağaza web servis erişimini IP ya da yetki nedeniyle reddetti" : ""}.`, res.status);
    }
    return parseResponse(this.catalog, op, text);
  }

  private async checkHost(): Promise<void> {
    const host = new URL(this.store.storeUrl).host;
    const last = hostChecks.get(host);
    if (last && Date.now() - last < HOST_CHECK_TTL) return;
    await assertPublicHost(this.store.storeUrl, this.opts.resolver);
    hostChecks.set(host, Date.now());
  }
}

async function readLimited(res: Response, max: number): Promise<string> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) throw new TicimaxError(`Ticimax yanıtı çok büyük (${declared} bayt). Daha küçük sayfa boyutu (KayitSayisi) kullanın.`);
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      throw new TicimaxError(`Ticimax yanıtı ${Math.round(max / 1024 / 1024)} MB sınırını aştı. Daha küçük sayfa boyutu (KayitSayisi) kullanın.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Testler için DNS denetim önbelleğini sıfırlar. */
export function resetHostChecks(): void {
  hostChecks.clear();
}
