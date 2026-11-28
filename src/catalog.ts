/**
 * Ticimax web servis kataloğu (catalog/ticimax-catalog.json) — WSDL'den
 * scripts/build-catalog.mjs ile üretilir.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 */
import { readFileSync } from "node:fs";
import { dataFile } from "./paths.js";
import { classify, isReadOnlyOperation, type Risk } from "./risk.js";

export interface Field {
  name: string;
  /** "xs:int", "dc:UrunFiltre", "arr:ArrayOfint" gibi önekli tip adı. */
  type: string;
  nillable?: boolean;
  required?: boolean;
  many?: boolean;
}

export type TypeDef =
  | { kind: "complex"; base?: string; fields: Field[] }
  | { kind: "array"; item: { name: string; type: string; nillable?: boolean } }
  | { kind: "enum"; values: string[]; flags?: boolean };

interface RawOperation {
  action: string;
  input: Field[];
  output: Field[];
  doc?: string;
}
interface RawService {
  contract: string;
  path: string;
  operations: Record<string, RawOperation>;
  types: Record<string, TypeDef>;
}
export interface RawCatalog {
  generatedFrom: string;
  services: Record<string, RawService>;
}

/** Servis adından kısa grup (toolset) adına: UrunServis → urun. */
export const TOOLSETS: Record<string, string> = {
  UrunServis: "urun",
  SiparisServis: "siparis",
  UyeServis: "uye",
  CustomServis: "custom",
};

export const SERVICE_LABELS: Record<string, string> = {
  UrunServis: "Ürün, kategori, marka, varyasyon, stok ve fiyat",
  SiparisServis: "Sipariş, ödeme, kargo, sepet, iade ve e-fatura",
  UyeServis: "Üyeler (müşteriler), adresler ve üye tipleri",
  CustomServis: "Kargo firmaları, iade/değişim talepleri, kampanyalar, menüler, webhook ve diğerleri",
};

/** Yetki kodunu taşıyan parametre adları (WSDL'de büyük/küçük harf farklı yazılmış). */
const AUTH_PARAMS = new Set(["uyekodu", "membercode"]);

export interface Operation {
  /** "UrunServis.SelectUrun" */
  id: string;
  service: string;
  name: string;
  toolset: string;
  contract: string;
  path: string;
  action: string;
  /** Yetki kodunun gönderildiği parametre (yoksa undefined, ör. GirisYap). */
  authParam?: string;
  /** Kullanıcının dolduracağı parametreler (yetki kodu hariç), WSDL sırasıyla. */
  params: Field[];
  output: Field[];
  risk: Risk;
  readOnly: boolean;
  doc?: string;
}

export class Catalog {
  readonly operations: Operation[];
  private readonly byId = new Map<string, Operation>();
  private readonly byName = new Map<string, Operation[]>();

  constructor(readonly raw: RawCatalog) {
    this.operations = [];
    for (const [service, s] of Object.entries(raw.services)) {
      for (const [name, op] of Object.entries(s.operations)) {
        const auth = op.input.find((f) => AUTH_PARAMS.has(f.name.toLowerCase()));
        const o: Operation = {
          id: `${service}.${name}`,
          service,
          name,
          toolset: TOOLSETS[service] ?? service.toLowerCase(),
          contract: s.contract,
          path: s.path,
          action: op.action,
          authParam: auth?.name,
          params: op.input.filter((f) => f !== auth),
          output: op.output,
          risk: classify(name),
          readOnly: isReadOnlyOperation(name),
          doc: op.doc,
        };
        this.operations.push(o);
        this.byId.set(o.id.toLowerCase(), o);
        const list = this.byName.get(name.toLowerCase()) ?? [];
        list.push(o);
        this.byName.set(name.toLowerCase(), list);
      }
    }
  }

  static loadBundled(): Catalog {
    return new Catalog(JSON.parse(readFileSync(dataFile("catalog", "ticimax-catalog.json"), "utf8")) as RawCatalog);
  }

  /** "UrunServis.SelectUrun" ya da (tekilse) yalnızca "SelectUrun". */
  find(ref: string): Operation | undefined {
    const key = ref.trim().toLowerCase();
    const direct = this.byId.get(key);
    if (direct) return direct;
    const list = this.byName.get(key);
    return list && list.length === 1 ? list[0] : undefined;
  }

  type(service: string, ref: string): TypeDef | undefined {
    return this.raw.services[service]?.types[ref];
  }

  /** Kalıtım (base) dahil, WCF'nin beklediği sırayla tüm alanlar ve ait oldukları ad alanı öneki. */
  fields(service: string, ref: string): Array<Field & { ns: string }> {
    const t = this.type(service, ref);
    if (!t || t.kind !== "complex") return [];
    const own = t.fields.map((f) => ({ ...f, ns: ref.split(":")[0]! }));
    return t.base ? [...this.fields(service, t.base), ...own] : own;
  }

  /**
   * Bir tipin modele gösterilecek kısa tarifi: { Alan: "int", Liste: ["Tip"], Durum: "enum(A|B)" }.
   * depth sınırı, çok büyük DTO'ların açıklamayı şişirmesini önler.
   */
  describeType(service: string, ref: string, depth = 2, seen = new Set<string>()): unknown {
    if (ref.startsWith("xs:") || ref.startsWith("ser:")) return ref.split(":")[1];
    const t = this.type(service, ref);
    const short = ref.split(":")[1]!;
    if (!t) return short;
    if (t.kind === "enum") return `${t.flags ? "flags" : "enum"}(${t.values.join("|")})`;
    if (t.kind === "array") return [this.describeType(service, t.item.type, depth, seen)];
    if (depth <= 0 || seen.has(ref)) return `${short} {…}`;
    const next = new Set(seen).add(ref);
    const out: Record<string, unknown> = {};
    for (const f of this.fields(service, ref)) out[f.name] = this.describeType(service, f.type, depth - 1, next);
    return out;
  }
}
