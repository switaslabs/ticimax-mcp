/**
 * Genel araçlar: sunucu bilgisi, operasyon arama/tarif ve genel çağrı.
 * Bunlarla Ticimax web servislerindeki her operasyona ulaşılabilir.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 */
import { SERVICE_LABELS, type Operation } from "../catalog.js";
import { publicConfig } from "../config.js";
import { callOperation, type ExecContext, format, getOperation } from "../executor.js";
import { decide, PolicyError } from "../policy.js";
import { RISK_LABELS } from "../risk.js";
import { AUTHOR, AUTHOR_URL, NAME, REPO_URL, UNOFFICIAL, UNOFFICIAL_NOTE, VERSION } from "../version.js";
import { fieldSchema } from "./schema.js";
import type { ToolDef } from "./types.js";

const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c");

function status(op: Operation, ctx: ExecContext): string {
  const d = decide(op.risk, op.readOnly, ctx.cfg);
  if (!d.allowed) return `kapalı — ${d.reason}`;
  return d.requiresConfirm ? "açık (confirm=true gerekir)" : "açık";
}

export function metaTools(ctx: ExecContext): ToolDef[] {
  const { catalog, cfg } = ctx;

  const info: ToolDef = {
    name: "ticimax_server_info",
    title: "Sunucu ve mağaza bilgisi",
    description: `Bu MCP sunucusunun bağlı olduğu mağazayı, güvenlik ayarlarını ve servis gruplarını gösterir. ${UNOFFICIAL_NOTE}`,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    risk: "read",
    readOnly: true,
    handler: async () => {
      const services = Object.keys(catalog.raw.services).map((s) => {
        const ops = catalog.operations.filter((o) => o.service === s);
        return {
          servis: s,
          grup: ops[0]?.toolset,
          kapsam: SERVICE_LABELS[s] ?? "",
          operasyonSayisi: ops.length,
          acikOperasyonSayisi: ops.filter((o) => decide(o.risk, o.readOnly, cfg).allowed).length,
        };
      });
      return JSON.stringify(
        {
          sunucu: `${NAME} ${VERSION}`,
          durum: `${UNOFFICIAL} entegrasyon`,
          not: UNOFFICIAL_NOTE,
          gelistiren: `${AUTHOR} (${AUTHOR_URL})`,
          kaynakKod: REPO_URL,
          yapilandirma: publicConfig(cfg),
          servisler: services,
        },
        null,
        1,
      );
    },
  };

  const search: ToolDef = {
    name: "ticimax_search_operations",
    title: "Ticimax operasyonlarını ara",
    description:
      "Ticimax web servislerindeki (UrunServis, SiparisServis, UyeServis, CustomServis) operasyonları ada göre arar. Hazır araçların kapsamadığı bir işlem için önce bununla operasyonu bulun, sonra ticimax_describe_operation ile parametrelerine bakın ve ticimax_call_operation ile çağırın.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: 'Aranacak kelime(ler), ör. "kargo", "varyasyon", "iade", "SelectUrun"' },
        service: { type: "string", enum: Object.keys(catalog.raw.services), description: "Yalnızca bu serviste ara" },
        onlyAllowed: { type: "boolean", description: "true = yalnızca mevcut güvenlik ayarlarıyla çağrılabilenler" },
      },
      additionalProperties: false,
    },
    risk: "read",
    readOnly: true,
    handler: async (args) => {
      const terms = fold(String(args.query ?? ""))
        .split(/\s+/)
        .filter(Boolean);
      const results = catalog.operations
        .filter((o) => !args.service || o.service === args.service)
        .filter((o) => !args.onlyAllowed || decide(o.risk, o.readOnly, cfg).allowed)
        .map((o) => {
          const hay = fold(`${o.id} ${o.doc ?? ""} ${o.params.map((p) => `${p.name} ${p.type}`).join(" ")}`);
          const score = terms.length === 0 ? 1 : terms.reduce((n, t) => n + (fold(o.name).includes(t) ? 3 : hay.includes(t) ? 1 : 0), 0);
          return { o, score };
        })
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score || a.o.id.localeCompare(b.o.id))
        .slice(0, 40)
        .map(({ o }) => ({ operasyon: o.id, risk: RISK_LABELS[o.risk], durum: status(o, ctx), parametreler: o.params.map((p) => p.name).join(", ") }));
      return JSON.stringify({ sonucSayisi: results.length, sonuclar: results }, null, 1);
    },
  };

  const describe: ToolDef = {
    name: "ticimax_describe_operation",
    title: "Operasyonun parametrelerini göster",
    description:
      'Bir Ticimax operasyonunun parametrelerini, alan tiplerini ve dönüş tipini gösterir. Yetki kodu (UyeKodu) sunucu tarafından otomatik eklenir. Ticimax kuralı: filtre nesnelerindeki tam sayı alanlarında -1 "filtre yok" anlamına gelir; gönderilmeyen tam sayı alanları sunucuda 0 kabul edilir.',
    inputSchema: {
      type: "object",
      properties: {
        operation: { type: "string", description: 'Operasyon, ör. "UrunServis.SelectUrun" ya da "SelectUrun"' },
        depth: { type: "integer", minimum: 1, maximum: 4, description: "İç içe tiplerin ne kadar açılacağı (varsayılan 2)" },
      },
      required: ["operation"],
      additionalProperties: false,
    },
    risk: "read",
    readOnly: true,
    handler: async (args) => {
      const op = getOperation(ctx, String(args.operation ?? ""));
      const depth = typeof args.depth === "number" ? Math.min(Math.max(Math.trunc(args.depth), 1), 4) : 2;
      return JSON.stringify(
        {
          operasyon: op.id,
          risk: RISK_LABELS[op.risk],
          durum: status(op, ctx),
          parametreler: Object.fromEntries(op.params.map((p) => [p.name, { tip: catalog.describeType(op.service, p.type, depth), ...(p.nillable ? { bosOlabilir: true } : {}) }])),
          donus: Object.fromEntries(op.output.map((p) => [p.name, catalog.describeType(op.service, p.type, 1)])),
          ...(op.doc ? { aciklama: op.doc } : {}),
        },
        null,
        1,
      );
    },
  };

  const call: ToolDef = {
    name: "ticimax_call_operation",
    title: "Ticimax operasyonu çağır",
    description:
      'Herhangi bir Ticimax web servis operasyonunu çağırır. Parametreleri ticimax_describe_operation çıktısındaki adlarla "args" içinde verin; UyeKodu göndermeyin. Yazma ve müşteriye etki eden işlemler sunucunun güvenlik ayarlarına tabidir; geri alınamaz, müşteriye etki eden ya da hassas işlemler için kullanıcıdan açık onay alıp "confirm": true gönderin.',
    inputSchema: {
      type: "object",
      properties: {
        operation: { type: "string", description: 'Operasyon, ör. "SiparisServis.SelectSiparisUrun"' },
        args: { type: "object", description: "Operasyon parametreleri (ad: değer)", additionalProperties: true },
        confirm: { type: "boolean", description: "Kullanıcı bu işlemi açıkça onayladıysa true" },
        compact: { type: "boolean", description: "false = boş alanları da göster (varsayılan true)" },
      },
      required: ["operation"],
      additionalProperties: false,
    },
    // Görünürlük için "read": asıl operasyonun riski çağrı anında ayrıca denetlenir.
    risk: "read",
    readOnly: false,
    hints: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    handler: async (args) => {
      const a = args.args ?? {};
      if (typeof a !== "object" || Array.isArray(a)) throw new PolicyError('"args" bir nesne olmalıdır');
      const result = await callOperation(ctx, String(args.operation ?? ""), a as Record<string, unknown>, args.confirm);
      return format(result, cfg, { compact: args.compact !== false });
    },
  };

  return [info, search, describe, call];
}

/** Belirli bir operasyon için ayrı araç (TICIMAX_TOOLSETS ile açılır). */
export function operationTool(op: Operation, ctx: ExecContext): ToolDef {
  const props: Record<string, unknown> = {};
  for (const p of op.params) props[p.name] = fieldSchema(ctx.catalog, op.service, p, 2);
  const needsConfirm = op.risk === "destructive" || op.risk === "external" || (op.risk === "sensitive" && !op.readOnly);
  if (needsConfirm) props.confirm = { type: "boolean", description: "Kullanıcı bu işlemi açıkça onayladıysa true" };
  return {
    name: `ticimax_${op.toolset}_${op.name}`.slice(0, 64),
    title: `${op.service}.${op.name}`,
    description: `Ticimax ${op.id} operasyonu (${RISK_LABELS[op.risk]}). ${SERVICE_LABELS[op.service] ?? ""}. Tam sayı filtre alanlarında -1 = filtre yok.`,
    inputSchema: { type: "object", properties: props, required: op.params.filter((p) => p.required).map((p) => p.name), additionalProperties: false },
    risk: op.risk,
    readOnly: op.readOnly,
    handler: async (args) => {
      const { confirm, ...rest } = args;
      return format(await callOperation(ctx, op.id, rest, confirm), ctx.cfg);
    },
  };
}
