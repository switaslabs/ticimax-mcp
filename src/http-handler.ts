/**
 * Uzak (HTTP) çalışma modu — Vercel gibi sunucusuz ortamlar için.
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 *
 * İki biçim:
 *  - Çok mağazalı (TICIMAX_STORE_URL tanımlı değilse): her kullanıcı bağlantı
 *    (OAuth) ekranında kendi mağaza adresini ve yetki kodunu girer. Bilgiler
 *    şifrelenmiş erişim anahtarında taşınır; sunucu hiçbir şey saklamaz.
 *    MCP_SECRET_KEY zorunludur.
 *  - Tek mağazalı (TICIMAX_STORE_URL + TICIMAX_API_KEY tanımlı): tüm
 *    bağlantılar bu mağazayı kullanır; erişim MCP_AUTH_TOKEN ile korunur.
 *    Başlık ekleyebilen istemciler MCP_AUTH_TOKEN'ı doğrudan Bearer olarak
 *    gönderebilir.
 *
 * Güvenlik:
 * - Her istek `Authorization: Bearer <...>` taşımalıdır; karşılaştırmalar sabit sürelidir.
 * - Durumsuz Streamable HTTP: oturum tutulmaz, her istek kendi sunucu örneğini kullanır.
 * - İzinler (mod, müşteriye etki eden ve hassas işlemler) sunucu yöneticisinin
 *   ortam değişkenleriyle belirlediği tavanı aşamaz.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { capMode, type Config, ConfigError, loadSettings, loadStore, type Settings, type Store } from "./config.js";
import * as oauth from "./oauth.js";
import { log, registerSecret, setLogLevel } from "./redact.js";
import { bundledCatalog, createServer } from "./server.js";
import { verifyStore, type VerifyResult } from "./verify.js";

const MIN_SECRET_LENGTH = 32;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

interface HttpState {
  settings: Settings;
  /** Tek mağazalı moddaki mağaza. */
  store?: Store;
  /** Tek mağazalı modda MCP_AUTH_TOKEN özeti (doğrudan Bearer erişimi). */
  tokenDigest?: Buffer;
  oauth?: oauth.OAuthOptions;
}

let state: HttpState | undefined;
let stateError: string | undefined;

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

function secret(env: NodeJS.ProcessEnv, name: string): string {
  const v = env[name]?.trim() ?? "";
  if (v.length < MIN_SECRET_LENGTH || !/^[\x21-\x7E]+$/.test(v)) {
    throw new ConfigError(`${name} zorunludur ve boşluksuz en az ${MIN_SECRET_LENGTH} karakter olmalıdır (ör. "openssl rand -hex 32" ile üretin).`);
  }
  return v;
}

/** Yapılandırmayı bir kez okur; hata olursa ayrıntıyı loglar, istemciye genel mesaj döner. */
export interface HttpDeps {
  /** Testler için: mağaza doğrulamasını değiştirir. */
  verifyStore?: (s: Store) => Promise<VerifyResult>;
}

export function initHttp(env: NodeJS.ProcessEnv = process.env, deps: HttpDeps = {}): HttpState | undefined {
  if (state || stateError) return state;
  for (const k of ["TICIMAX_API_KEY", "MCP_AUTH_TOKEN", "MCP_SECRET_KEY", "MCP_ACCESS_PASSWORD"]) registerSecret(env[k]?.trim());
  try {
    const settings = loadSettings(env);
    setLogLevel(settings.logLevel);
    const single = Boolean(env.TICIMAX_STORE_URL?.trim());
    const oauthEnabled = !["0", "false", "no", "off"].includes((env.MCP_OAUTH_ENABLED ?? "true").trim().toLowerCase());
    const publicUrl = env.MCP_PUBLIC_URL?.trim() || undefined;
    if (publicUrl && !/^https:\/\/[^/\s]+$/.test(publicUrl.replace(/\/+$/, ""))) {
      throw new ConfigError("MCP_PUBLIC_URL yalnızca https:// ile başlayan bir kök adres olmalıdır (ör. https://ticimax-mcp.example.com).");
    }
    const extraRedirectUris = (env.MCP_OAUTH_REDIRECT_URIS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const u of extraRedirectUris) if (!/^https:\/\//.test(u)) throw new ConfigError(`MCP_OAUTH_REDIRECT_URIS yalnızca https adresleri içerebilir: ${u}`);

    const catalog = bundledCatalog();
    const verify = deps.verifyStore ?? ((s: Store) => verifyStore(s, catalog, { timeoutMs: Math.min(settings.timeoutMs, 15_000) }));

    let next: HttpState;
    if (single) {
      const store = loadStore(env);
      const token = secret(env, "MCP_AUTH_TOKEN");
      const key = oauth.deriveKey(env.MCP_SECRET_KEY?.trim() || token);
      next = {
        settings,
        store,
        tokenDigest: digest(token),
        oauth: oauthEnabled ? { key, singleStorePasswordDigest: digest(token), ceiling: settings, verifyStore: verify, publicUrl, extraRedirectUris } : undefined,
      };
    } else {
      if (!oauthEnabled) throw new ConfigError("Çok mağazalı uzak mod OAuth gerektirir (MCP_OAUTH_ENABLED=false yapılamaz). Tek mağaza için TICIMAX_STORE_URL ve TICIMAX_API_KEY tanımlayın.");
      const key = oauth.deriveKey(secret(env, "MCP_SECRET_KEY"));
      const access = env.MCP_ACCESS_PASSWORD?.trim();
      next = {
        settings,
        oauth: { key, accessPasswordDigest: access ? digest(access) : undefined, ceiling: settings, verifyStore: verify, publicUrl, extraRedirectUris },
      };
    }
    state = next;
    log.info(`HTTP modu hazır · ${single ? `tek mağaza (${next.store!.storeUrl})` : "çok mağazalı"} · tavan mod=${settings.mode} dış=${settings.allowExternal} hassas=${settings.allowSensitive} oauth=${Boolean(next.oauth)}`);
    return state;
  } catch (err) {
    stateError = err instanceof Error ? err.message : String(err);
    log.error(`HTTP modu başlatılamadı: ${stateError}`);
    return undefined;
  }
}

function withOAuth(fn: (req: Request, opts: oauth.OAuthOptions) => Response | Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    const s = initHttp();
    if (!s) return rpcError(503, "Sunucu yapılandırılmamış. Yöneticinin sunucu loglarını kontrol etmesi gerekiyor.");
    if (!s.oauth) return rpcError(404, "Bu sunucuda OAuth kapalı (MCP_OAUTH_ENABLED=false).");
    try {
      return await fn(req, s.oauth);
    } catch (err) {
      log.error("OAuth isteği işlenemedi", err instanceof Error ? (err.stack ?? err.message) : String(err));
      return rpcError(500, "İstek işlenirken beklenmeyen bir hata oluştu.");
    }
  };
}

export const handleProtectedResourceMetadata = withOAuth(oauth.protectedResourceMetadata);
export const handleAuthorizationServerMetadata = withOAuth(oauth.authorizationServerMetadata);
export const handleRegister = withOAuth(oauth.register);
export const handleAuthorize = withOAuth(oauth.authorize);
export const handleToken = withOAuth(oauth.token);

/** Testler için önbelleği sıfırlar. */
export function resetHttpState(): void {
  state = undefined;
  stateError = undefined;
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
}

function rpcError(status: number, message: string, headers: Record<string, string> = {}): Response {
  return json(status, { jsonrpc: "2.0", error: { code: -32001, message }, id: null }, headers);
}

/** İsteğin kimliğini doğrular ve bu isteğe özel yapılandırmayı (mağaza + izinler) üretir. */
export function resolveRequestConfig(req: Request, s: HttpState): Config | undefined {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) return undefined;
  const value = m[1]!;
  if (s.store && s.tokenDigest && timingSafeEqual(digest(value), s.tokenDigest)) return { ...s.store, ...s.settings };
  if (!s.oauth) return undefined;
  const g = oauth.verifyAccessToken(req, value, s.oauth);
  if (!g) return undefined;
  const store = s.store ?? (g.s && g.k ? { storeUrl: g.s, apiKey: g.k } : undefined);
  if (!store) return undefined;
  registerSecret(store.apiKey);
  const mode = capMode(g.m, s.settings.mode);
  return {
    ...store,
    ...s.settings,
    mode,
    allowExternal: s.settings.allowExternal && g.x === true && mode !== "readonly",
    allowSensitive: s.settings.allowSensitive && g.h === true,
  };
}

/** Vercel Function (Web standardı Request/Response) giriş noktası. */
export async function handleMcpRequest(req: Request): Promise<Response> {
  const s = initHttp();
  if (!s) return rpcError(503, "Sunucu yapılandırılmamış. Yöneticinin sunucu loglarını kontrol etmesi gerekiyor.");

  const cfg = resolveRequestConfig(req, s);
  if (!cfg) {
    const challenge = s.oauth ? `Bearer realm="ticimax-mcp", resource_metadata="${oauth.protectedResourceMetadataUrl(req, s.oauth)}"` : 'Bearer realm="ticimax-mcp"';
    return rpcError(401, "Yetkisiz: geçerli bir 'Authorization: Bearer <token>' başlığı gerekli.", { "www-authenticate": challenge });
  }
  if (req.method !== "POST") return rpcError(405, "Bu sunucu durumsuz çalışır; yalnızca POST kabul edilir.", { allow: "POST" });
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return rpcError(413, "İstek gövdesi çok büyük.");

  const { server } = createServer(cfg);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: MAX_BODY_BYTES });
  try {
    await server.connect(transport);
    return await transport.handleRequest(req);
  } catch (err) {
    log.error("HTTP isteği işlenemedi", err instanceof Error ? (err.stack ?? err.message) : String(err));
    return rpcError(500, "İstek işlenirken beklenmeyen bir hata oluştu.");
  } finally {
    void transport.close().catch(() => undefined);
    void server.close().catch(() => undefined);
  }
}
