/**
 * Güvenlik politikası — bir işlemin çalışıp çalışamayacağına karar veren tek yer.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 *
 * Her çağrı yolunda (servis araçları, ticimax_call_operation ve iş akışı
 * araçları) uygulanır; MCP istemcisinin neyi gösterip gizlediğinden bağımsızdır.
 */
import type { Settings } from "./config.js";
import { RISK_LABELS, type Risk } from "./risk.js";

export class PolicyError extends Error {
  override name = "PolicyError";
}

export interface PolicyDecision {
  allowed: boolean;
  requiresConfirm: boolean;
  reason?: string;
}

type PolicySettings = Pick<Settings, "mode" | "allowExternal" | "allowSensitive">;

const READONLY_REASON = "Sunucu salt-okuma modunda çalışıyor (TICIMAX_MODE=write yapın ya da bağlantıda yazma izni verin).";

export function decide(risk: Risk, readOnly: boolean, cfg: PolicySettings): PolicyDecision {
  switch (risk) {
    case "read":
      return { allowed: true, requiresConfirm: false };
    case "write":
      return cfg.mode === "readonly" ? { allowed: false, requiresConfirm: false, reason: READONLY_REASON } : { allowed: true, requiresConfirm: false };
    case "destructive":
      return cfg.mode !== "full"
        ? { allowed: false, requiresConfirm: true, reason: "Silme ve geri alınamaz işlemler için TICIMAX_MODE=full gerekir." }
        : { allowed: true, requiresConfirm: true };
    case "external":
      if (!cfg.allowExternal)
        return {
          allowed: false,
          requiresConfirm: true,
          reason: "Müşteriye ya da üçüncü taraflara etki eden işlemler (sipariş durumu, kargo, iade, e-fatura...) kapalı (açmak için TICIMAX_ALLOW_EXTERNAL=true).",
        };
      if (cfg.mode === "readonly") return { allowed: false, requiresConfirm: true, reason: READONLY_REASON };
      return { allowed: true, requiresConfirm: true };
    case "sensitive":
      if (!cfg.allowSensitive)
        return {
          allowed: false,
          requiresConfirm: !readOnly,
          reason: "Güvenlik açısından hassas işlemler (üye kaydı, bakiye, hediye çeki, e-posta listeleri, webhook...) kapalı (açmak için TICIMAX_ALLOW_SENSITIVE=true).",
        };
      if (!readOnly && cfg.mode !== "full") return { allowed: false, requiresConfirm: true, reason: "Hassas yazma işlemleri için TICIMAX_MODE=full gerekir." };
      return { allowed: true, requiresConfirm: !readOnly };
  }
}

export function assertAllowed(risk: Risk, readOnly: boolean, confirm: unknown, cfg: PolicySettings, label: string): void {
  const d = decide(risk, readOnly, cfg);
  if (!d.allowed) throw new PolicyError(`"${label}" işlemine izin verilmiyor: ${d.reason}`);
  if (d.requiresConfirm && confirm !== true) {
    throw new PolicyError(
      `"${label}" ${RISK_LABELS[risk]} bir işlemdir. Kullanıcıdan bu işlem için açık onay alın, ardından "confirm": true ile tekrar çağırın.`,
    );
  }
}
