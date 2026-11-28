/**
 * Operasyon çağrısı, politika denetimi ve yanıt biçimlendirme.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 */
import type { Catalog, Operation } from "./catalog.js";
import type { Config } from "./config.js";
import { assertAllowed, PolicyError } from "./policy.js";
import { shape } from "./privacy.js";
import { redact } from "./redact.js";
import type { TicimaxClient } from "./soap.js";

export interface ExecContext {
  cfg: Config;
  catalog: Catalog;
  client: TicimaxClient;
}

export function getOperation(ctx: ExecContext, ref: string): Operation {
  const op = ctx.catalog.find(ref);
  if (!op) throw new PolicyError(`Bilinmeyen operasyon: "${ref}". ticimax_search_operations ile arayın (ör. "UrunServis.SelectUrun").`);
  return op;
}

/** Politikayı uygular ve operasyonu çağırır. confirm, kullanıcının açık onayıdır. */
export async function callOperation(ctx: ExecContext, ref: string, args: Record<string, unknown>, confirm?: unknown): Promise<unknown> {
  const op = getOperation(ctx, ref);
  assertAllowed(op.risk, op.readOnly, confirm, ctx.cfg, op.id);
  const unknown = Object.keys(args).filter((k) => !op.params.some((p) => p.name === k));
  if (unknown.length) {
    const hints = unknown.map((k) => {
      if (/^(uyekodu|membercode)$/i.test(k)) return `${k} (yetki kodu sunucu tarafından otomatik eklenir, göndermeyin)`;
      const m = op.params.find((p) => p.name.toLowerCase() === k.toLowerCase());
      return m ? `${k} (doğrusu: ${m.name})` : k;
    });
    throw new PolicyError(`${op.id} için bilinmeyen parametre(ler): ${hints.join(", ")}. Geçerli parametreler: ${op.params.map((p) => p.name).join(", ") || "(yok)"}.`);
  }
  return ctx.client.call(op, args);
}

/** WebServisResponse (IsError/ErrorMessage) döndüren yazma işlemlerinde hatayı istisnaya çevirir. */
export function assertServiceOk(result: unknown, label: string): void {
  if (result && typeof result === "object" && (result as Record<string, unknown>).IsError === true) {
    const r = result as Record<string, unknown>;
    throw new PolicyError(`${label} Ticimax tarafından reddedildi: ${String(r.ErrorMessage ?? "bilinmeyen hata")}${r.ErrorCode ? ` (kod ${String(r.ErrorCode)})` : ""}`);
  }
}

export interface FormatOptions {
  /** false = boş alanları da göster. */
  compact?: boolean;
  /** Kırpma durumunda modele gösterilecek ipucu. */
  hint?: string;
}

export function format(data: unknown, cfg: Pick<Config, "maskPersonalData" | "maxResponseChars">, opts: FormatOptions = {}): string {
  const shaped = shape(data, { maskPersonalData: cfg.maskPersonalData, compact: opts.compact });
  const text = redact(shaped === undefined ? "Tamam (boş yanıt)" : typeof shaped === "string" ? shaped : JSON.stringify(shaped, null, 1));
  if (text.length <= cfg.maxResponseChars) return text;
  return `${text.slice(0, cfg.maxResponseChars)}\n\n…[kırpıldı: yanıt ${text.length} karakterdi. ${opts.hint ?? "Daha küçük bir sayfa boyutu ya da daha dar bir filtre kullanın."}]`;
}
