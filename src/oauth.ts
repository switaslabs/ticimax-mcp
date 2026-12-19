/**
 * Uzak mod için OAuth 2.1 yetkilendirme sunucusu (Claude.ai bağlayıcıları vb.).
 * ticimax-mcp · Switas Consultancy (https://switas.com)
 *
 * MCP yetkilendirme spesifikasyonunu izler:
 * - RFC 9728  korunan kaynak meta verisi        (/.well-known/oauth-protected-resource)
 * - RFC 8414  yetkilendirme sunucusu meta verisi (/.well-known/oauth-authorization-server)
 * - RFC 7591  dinamik istemci kaydı             (/api/oauth/register)
 * - OAuth 2.1 yetkilendirme kodu + PKCE (S256 zorunlu) ve yenileme anahtarı
 *
 * İki çalışma biçimi vardır:
 *
 *  Çok mağazalı (varsayılan): Bağlantı ekranı kullanıcıdan kendi Ticimax
 *  mağaza adresini ve web servis yetki kodunu ister, bilgiler mağazaya
 *  canlı bir okuma isteğiyle doğrulanır. Kullanıcı ayrıca izin düzeyini
 *  (salt okuma / yazma ...) seçer; sunucu yöneticisinin belirlediği tavanı
 *  aşamaz. Mağaza bilgileri hiçbir yerde saklanmaz: AES-256-GCM ile
 *  şifrelenip erişim/yenileme anahtarının içine konur. Sunucu veritabanı
 *  kullanmaz; MCP_SECRET_KEY değişirse verilmiş tüm anahtarlar geçersiz olur.
 *
 *  Tek mağazalı: TICIMAX_STORE_URL ve TICIMAX_API_KEY ortam değişkenleriyle
 *  tanımlıysa bağlantı ekranı yalnızca erişim parolasını (MCP_AUTH_TOKEN) ister.
 */
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { capMode, type Mode, type Settings, type Store, validateApiKey, validateStoreUrl } from "./config.js";
import type { VerifyResult } from "./verify.js";

/** Kullanıcının bağlantı ekranında verdiği yetki: mağaza bilgisi (çok mağazalı mod) ve izin düzeyi. */
export interface Grant {
  /** Mağaza adresi (yalnızca çok mağazalı mod). */
  s?: string;
  /** Yetki kodu (yalnızca çok mağazalı mod). */
  k?: string;
  m: Mode;
  x: boolean;
  h: boolean;
}

export interface OAuthOptions {
  /** AES-256-GCM anahtarı (MCP_SECRET_KEY'den türetilir). */
  key: Buffer;
  /** Tek mağazalı modda erişim parolasının SHA-256 özeti. Tanımlıysa mağaza bilgisi sorulmaz. */
  singleStorePasswordDigest?: Buffer;
  /** Çok mağazalı modda isteğe bağlı ek erişim parolası (MCP_ACCESS_PASSWORD). */
  accessPasswordDigest?: Buffer;
  /** Sunucu yöneticisinin belirlediği en yüksek izinler. */
  ceiling: Pick<Settings, "mode" | "allowExternal" | "allowSensitive">;
  /** Mağaza bilgisini canlı doğrular. */
  verifyStore: (store: Store) => Promise<VerifyResult>;
  /** Sabit genel adres (MCP_PUBLIC_URL); yoksa isteğin adresi kullanılır. */
  publicUrl?: string;
  /** İzin verilen ek geri dönüş adresleri (MCP_OAUTH_REDIRECT_URIS). */
  extraRedirectUris: string[];
}

/** Claude'un resmi OAuth geri dönüş adresleri. */
export const CLAUDE_REDIRECT_URIS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];

const TTL = {
  client: 365 * 24 * 3600,
  code: 120,
  access: 3600,
  refresh: 30 * 24 * 3600,
} as const;

type TokenType = keyof typeof TTL;
const MCP_PATH = "/api/mcp";
const RESOURCE_NAME = "Ticimax MCP (Resmi Olmayan) — Switas Consultancy";
const DOCS = "https://github.com/switaslabs/ticimax-mcp";

// ---------------------------------------------------------------- şifreleme

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest();

export function deriveKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", Buffer.from(secret, "utf8"), Buffer.from("ticimax-mcp"), Buffer.from("oauth-token-encryption/v1"), 32));
}

/** Yükü şifreler: v1.<iv>.<şifreli metin + etiket> (base64url). Tür bilgisi ek doğrulama verisidir (AAD). */
export function seal(key: Buffer, typ: TokenType, payload: Record<string, unknown>): string {
  const now = Math.floor(Date.now() / 1000);
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(`ticimax-mcp/${typ}`));
  const body = Buffer.concat([c.update(JSON.stringify({ ...payload, iat: now, exp: now + TTL[typ] }), "utf8"), c.final(), c.getAuthTag()]);
  return `v1.${iv.toString("base64url")}.${body.toString("base64url")}`;
}

export function open<T extends Record<string, unknown>>(key: Buffer, typ: TokenType, token: string | null | undefined): T | undefined {
  if (!token || token.length > 8192) return undefined;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return undefined;
  try {
    const iv = Buffer.from(parts[1]!, "base64url");
    const data = Buffer.from(parts[2]!, "base64url");
    if (iv.length !== 12 || data.length < 17) return undefined;
    const d = createDecipheriv("aes-256-gcm", key, iv);
    d.setAAD(Buffer.from(`ticimax-mcp/${typ}`));
    d.setAuthTag(data.subarray(data.length - 16));
    const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]).toString("utf8");
    const payload = JSON.parse(plain) as T & { exp?: number };
    if (typeof payload.exp !== "number" || payload.exp < Math.floor(Date.now() / 1000)) return undefined;
    return payload;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- yardımcılar

export function origin(req: Request, opts: Pick<OAuthOptions, "publicUrl">): string {
  if (opts.publicUrl) return opts.publicUrl.replace(/\/+$/, "");
  const u = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? u.host;
  return `${proto}://${host}`;
}

export const resourceUrl = (req: Request, opts: Pick<OAuthOptions, "publicUrl">) => `${origin(req, opts)}${MCP_PATH}`;

export function protectedResourceMetadataUrl(req: Request, opts: Pick<OAuthOptions, "publicUrl">): string {
  return `${origin(req, opts)}/.well-known/oauth-protected-resource`;
}

/** Geri dönüş adresi izinli mi? Claude adresleri, yerel geri dönüş (RFC 8252) ve ek liste. */
export function isAllowedRedirect(uri: string, opts: Pick<OAuthOptions, "extraRedirectUris">): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (CLAUDE_REDIRECT_URIS.includes(uri) || opts.extraRedirectUris.includes(uri)) return true;
  const loopback = u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  return u.protocol === "http:" && loopback;
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
};

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", pragma: "no-cache", ...CORS, ...extra },
  });
}

const oauthError = (status: number, error: string, description: string) => json(status, { error, error_description: description });

function preflight(req: Request): Response | undefined {
  return req.method === "OPTIONS" ? new Response(null, { status: 204, headers: CORS }) : undefined;
}

async function readParams(req: Request): Promise<URLSearchParams> {
  const ct = (req.headers.get("content-type") ?? "").toLowerCase();
  const text = (await req.text()).slice(0, 64 * 1024);
  if (ct.includes("application/json")) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(obj)) if (typeof v === "string") p.set(k, v);
      return p;
    } catch {
      return new URLSearchParams();
    }
  }
  return new URLSearchParams(text);
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const passwordOk = (given: string, digest: Buffer) => timingSafeEqual(sha256(given), digest);
const slowDown = () => new Promise((r) => setTimeout(r, 800));

// ------------------------------------------------------------- meta veriler

export function protectedResourceMetadata(req: Request, opts: OAuthOptions): Response {
  return (
    preflight(req) ??
    json(200, {
      resource: resourceUrl(req, opts),
      authorization_servers: [origin(req, opts)],
      bearer_methods_supported: ["header"],
      resource_name: RESOURCE_NAME,
      resource_documentation: DOCS,
    })
  );
}

export function authorizationServerMetadata(req: Request, opts: OAuthOptions): Response {
  const o = origin(req, opts);
  return (
    preflight(req) ??
    json(200, {
      issuer: o,
      authorization_endpoint: `${o}/api/oauth/authorize`,
      token_endpoint: `${o}/api/oauth/token`,
      registration_endpoint: `${o}/api/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["mcp"],
      service_documentation: DOCS,
    })
  );
}

// ------------------------------------------------------------- istemci kaydı

interface ClientPayload extends Record<string, unknown> {
  r: string[]; // redirect_uris
  n: string; // client_name
}

export async function register(req: Request, opts: OAuthOptions): Promise<Response> {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return oauthError(405, "invalid_request", "Yalnızca POST kabul edilir.");
  let body: Record<string, unknown>;
  try {
    body = JSON.parse((await req.text()).slice(0, 32 * 1024)) as Record<string, unknown>;
  } catch {
    return oauthError(400, "invalid_client_metadata", "Gövde geçerli JSON olmalıdır.");
  }
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  if (uris.length === 0 || uris.length > 10) return oauthError(400, "invalid_redirect_uri", "1–10 adet redirect_uris gerekli.");
  const bad = uris.filter((u) => !isAllowedRedirect(u, opts));
  if (bad.length) return oauthError(400, "invalid_redirect_uri", `İzin verilmeyen geri dönüş adresi: ${bad.join(", ")}`);
  const name = typeof body.client_name === "string" ? body.client_name.slice(0, 100) : "MCP istemcisi";
  const clientId = seal(opts.key, "client", { r: uris, n: name } satisfies ClientPayload);
  return json(201, {
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name,
    redirect_uris: uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  });
}

// ---------------------------------------------------------- yetkilendirme

interface AuthRequest {
  client: ClientPayload;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  resource: string;
}

function validateAuthRequest(p: URLSearchParams, req: Request, opts: OAuthOptions): AuthRequest | string {
  const clientId = p.get("client_id") ?? "";
  const client = open<ClientPayload>(opts.key, "client", clientId);
  if (!client) return "Geçersiz ya da süresi dolmuş istemci kimliği (client_id). Bağlantıyı istemciden yeniden başlatın.";
  const redirectUri = p.get("redirect_uri") ?? (client.r.length === 1 ? client.r[0]! : "");
  if (!client.r.includes(redirectUri) || !isAllowedRedirect(redirectUri, opts)) return "Geri dönüş adresi bu istemci için kayıtlı değil.";
  if (p.get("response_type") !== "code") return "Yalnızca response_type=code desteklenir.";
  const codeChallenge = p.get("code_challenge") ?? "";
  if (p.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) return "PKCE zorunludur (code_challenge_method=S256).";
  const expected = resourceUrl(req, opts);
  const resource = p.get("resource") ?? expected;
  if (resource.replace(/\/+$/, "") !== expected) return "İstenen kaynak (resource) bu sunucuya ait değil.";
  return { client, clientId, redirectUri, state: (p.get("state") ?? "").slice(0, 512), codeChallenge, resource: expected };
}

const MODE_LABELS: Record<Mode, [string, string]> = {
  readonly: ["Salt okuma", "Ürün, sipariş, stok ve raporları görüntüleme. Mağazada hiçbir şey değiştirilmez."],
  write: ["Okuma ve yazma", "Stok, fiyat, ürün ve kategori güncelleme dahil."],
  full: ["Tam yetki", "Silme ve geri alınamaz işlemler dahil."],
};

interface FormValues {
  storeUrl?: string;
  mode?: Mode;
  external?: boolean;
  sensitive?: boolean;
}

function loginPage(ar: AuthRequest, opts: OAuthOptions, error?: string, values: FormValues = {}): Response {
  const multi = !opts.singleStorePasswordDigest;
  const redirectHost = new URL(ar.redirectUri).host;
  const hidden = (n: string, v: string) => `<input type="hidden" name="${n}" value="${escapeHtml(v)}">`;
  const modes = (["readonly", "write", "full"] as Mode[]).filter((m) => capMode(m, opts.ceiling.mode) === m);
  const selected = values.mode && modes.includes(values.mode) ? values.mode : "readonly";
  const modeHtml = modes
    .map(
      (m) =>
        `<label class="opt"><input type="radio" name="mode" value="${m}"${m === selected ? " checked" : ""}> <span><strong>${MODE_LABELS[m][0]}</strong><br><span class="muted">${MODE_LABELS[m][1]}</span></span></label>`,
    )
    .join("");
  const extras = [
    opts.ceiling.allowExternal && opts.ceiling.mode !== "readonly"
      ? `<label class="opt"><input type="checkbox" name="external" value="1"${values.external ? " checked" : ""}> <span><strong>Müşteriye etki eden işlemler</strong><br><span class="muted">Sipariş durumu, kargo takip no, iade, e-fatura. Her işlem ayrıca onay ister.</span></span></label>`
      : "",
    opts.ceiling.allowSensitive
      ? `<label class="opt"><input type="checkbox" name="sensitive" value="1"${values.sensitive ? " checked" : ""}> <span><strong>Hassas işlemler</strong><br><span class="muted">Üye kaydı, bakiye, hediye çeki, e-posta listeleri, webhook.</span></span></label>`
      : "",
  ].join("");

  const credentials = multi
    ? `<label for="s">Mağaza adresi</label>
<input id="s" name="store_url" type="text" inputmode="url" placeholder="https://www.magazaniz.com" value="${escapeHtml(values.storeUrl ?? "")}" required autofocus>
<label for="k">Web servis yetki kodu</label>
<input id="k" name="api_key" type="password" required>
<div class="muted">Ticimax yönetim paneli &gt; Ayarlar &gt; Web Servis bölümünden alınır. Kod bu sunucuda saklanmaz; şifrelenerek yalnızca bağlantı anahtarınızın içinde tutulur.</div>
${opts.accessPasswordDigest ? `<label for="p">Erişim parolası</label><input id="p" name="password" type="password" required><div class="muted">Sunucu yöneticisinin verdiği parola.</div>` : ""}`
    : `<label for="p">Erişim parolası</label>
<input id="p" name="password" type="password" required autofocus>
<div class="muted">Sunucuyu kuran kişinin belirlediği <code>MCP_AUTH_TOKEN</code> değeri.</div>`;

  const html = `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ticimax MCP (Resmi Olmayan) — Bağlantı izni</title><meta name="robots" content="noindex">
<style>
:root{--bg:#f6f8fb;--fg:#14213d;--muted:#5b6b80;--card:#fff;--line:#e2e8f0;--accent:#2563eb;--err:#b42318}
@media (prefers-color-scheme:dark){:root{--bg:#0f1722;--fg:#e6edf5;--muted:#9aa9bb;--card:#16212f;--line:#243245;--accent:#4f8cff;--err:#f97066}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:480px;margin:0 auto;padding:40px 16px}.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:24px}
h1{font-size:1.3rem;margin:0 0 4px}h2{font-size:1rem;margin:20px 0 4px}.muted{color:var(--muted);font-size:.9rem}label{display:block;margin:16px 0 6px;font-weight:600}
input[type=password],input[type=text]{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit;font:inherit}
label.opt{display:flex;gap:10px;align-items:flex-start;font-weight:400;margin:8px 0;padding:10px;border:1px solid var(--line);border-radius:8px;cursor:pointer}label.opt input{margin-top:5px}
button{margin-top:18px;width:100%;padding:11px;border:0;border-radius:8px;background:var(--accent);color:#fff;font:600 1rem system-ui;cursor:pointer}
.err{color:var(--err);margin-top:12px;font-weight:600}.tag{display:inline-block;margin:2px 0 10px;padding:2px 10px;border-radius:999px;border:1px solid var(--line);font-size:.8rem;color:var(--muted)}ul{padding-left:18px;margin:12px 0}a{color:inherit}footer{margin-top:20px;text-align:center}
</style></head><body><main><div class="card">
<h1>Ticimax MCP'ye bağlan</h1>
<div class="tag">Resmi olmayan entegrasyon · Switas Consultancy</div>
<div class="muted"><strong>${escapeHtml(ar.client.n)}</strong> uygulaması ${multi ? "Ticimax mağazanıza" : "bu sunucuya tanımlı Ticimax mağazasına"} erişmek istiyor.</div>
<ul class="muted"><li>Onaydan sonra <strong>${escapeHtml(redirectHost)}</strong> adresine yönlendirileceksiniz.</li><li>Bağlantıyı istediğiniz zaman istemciden kaldırabilir, yetki kodunu Ticimax panelinden yenileyerek tüm erişimi kesebilirsiniz.</li></ul>
<form method="post" action="/api/oauth/authorize" autocomplete="off">
${hidden("client_id", ar.clientId)}${hidden("redirect_uri", ar.redirectUri)}${hidden("state", ar.state)}
${hidden("code_challenge", ar.codeChallenge)}${hidden("code_challenge_method", "S256")}${hidden("response_type", "code")}${hidden("resource", ar.resource)}
${credentials}
<h2>İzin düzeyi</h2>
${modeHtml}${extras}
${error ? `<div class="err" role="alert">${escapeHtml(error)}</div>` : ""}
<button type="submit">${multi ? "Doğrula ve bağlan" : "İzin ver ve bağlan"}</button>
</form></div>
<footer class="muted">© <a href="https://switas.com">Switas Consultancy</a> · <a href="${DOCS}">ticimax-mcp</a> · <a href="https://www.feedance.com/tr/platform/ticimax">Ticimax ürün feed'i: Feedance</a><br>Bu sunucu Ticimax'ın resmi ürünü değildir ve Ticimax tarafından onaylanmamıştır.</footer>
</main></body></html>`;
  const formTarget = new URL(ar.redirectUri).origin;
  return new Response(html, {
    status: error ? 400 : 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${formTarget}; frame-ancestors 'none'; base-uri 'none'`,
    },
  });
}

function errorPage(status: number, message: string): Response {
  return new Response(
    `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Ticimax MCP — Hata</title><body style="font:16px system-ui;max-width:520px;margin:48px auto;padding:0 16px"><h1>Bağlantı kurulamadı</h1><p>${escapeHtml(message)}</p></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" } },
  );
}

export async function authorize(req: Request, opts: OAuthOptions): Promise<Response> {
  if (req.method === "GET") {
    const ar = validateAuthRequest(new URL(req.url).searchParams, req, opts);
    return typeof ar === "string" ? errorPage(400, ar) : loginPage(ar, opts);
  }
  if (req.method !== "POST") return errorPage(405, "Desteklenmeyen istek.");
  const p = await readParams(req);
  const ar = validateAuthRequest(p, req, opts);
  if (typeof ar === "string") return errorPage(400, ar);

  const requested = (["readonly", "write", "full"] as Mode[]).includes(p.get("mode") as Mode) ? (p.get("mode") as Mode) : "readonly";
  const mode = capMode(requested, opts.ceiling.mode);
  const grant: Grant = {
    m: mode,
    x: opts.ceiling.allowExternal && mode !== "readonly" && p.get("external") === "1",
    h: opts.ceiling.allowSensitive && p.get("sensitive") === "1",
  };
  const values: FormValues = { storeUrl: p.get("store_url") ?? "", mode, external: grant.x, sensitive: grant.h };

  if (opts.singleStorePasswordDigest) {
    if (!passwordOk(p.get("password") ?? "", opts.singleStorePasswordDigest)) {
      await slowDown();
      return loginPage(ar, opts, "Erişim parolası hatalı.", values);
    }
  } else {
    if (opts.accessPasswordDigest && !passwordOk(p.get("password") ?? "", opts.accessPasswordDigest)) {
      await slowDown();
      return loginPage(ar, opts, "Erişim parolası hatalı.", values);
    }
    let store: Store;
    try {
      store = { storeUrl: validateStoreUrl(p.get("store_url") ?? "", "Mağaza adresi"), apiKey: validateApiKey(p.get("api_key") ?? "", "Yetki kodu") };
    } catch (err) {
      return loginPage(ar, opts, (err as Error).message, values);
    }
    values.storeUrl = store.storeUrl;
    const check = await opts.verifyStore(store);
    if (!check.ok) {
      await slowDown();
      return loginPage(ar, opts, check.message, values);
    }
    grant.s = store.storeUrl;
    grant.k = store.apiKey;
  }

  const code = seal(opts.key, "code", { c: sha256(ar.clientId).toString("base64url"), u: ar.redirectUri, ch: ar.codeChallenge, res: ar.resource, g: grant });
  const target = new URL(ar.redirectUri);
  target.searchParams.set("code", code);
  if (ar.state) target.searchParams.set("state", ar.state);
  return new Response(null, { status: 302, headers: { location: target.toString(), "cache-control": "no-store" } });
}

// -------------------------------------------------------------------- token

interface CodePayload extends Record<string, unknown> {
  c: string;
  u: string;
  ch: string;
  res: string;
  g: Grant;
}
interface RefreshPayload extends Record<string, unknown> {
  c: string;
  res: string;
  g: Grant;
}
interface AccessPayload extends Record<string, unknown> {
  c: string;
  aud: string;
  g: Grant;
}

function issueTokens(opts: OAuthOptions, clientHash: string, resource: string, grant: Grant): Response {
  return json(200, {
    access_token: seal(opts.key, "access", { c: clientHash, aud: resource, g: grant } satisfies AccessPayload),
    token_type: "Bearer",
    expires_in: TTL.access,
    refresh_token: seal(opts.key, "refresh", { c: clientHash, res: resource, g: grant } satisfies RefreshPayload),
    scope: "mcp",
  });
}

export async function token(req: Request, opts: OAuthOptions): Promise<Response> {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return oauthError(405, "invalid_request", "Yalnızca POST kabul edilir.");
  const p = await readParams(req);
  const clientId = p.get("client_id") ?? "";
  if (!open<ClientPayload>(opts.key, "client", clientId)) return oauthError(401, "invalid_client", "Geçersiz istemci kimliği.");
  const clientHash = sha256(clientId).toString("base64url");

  switch (p.get("grant_type")) {
    case "authorization_code": {
      const code = open<CodePayload>(opts.key, "code", p.get("code"));
      if (!code || code.c !== clientHash) return oauthError(400, "invalid_grant", "Yetkilendirme kodu geçersiz ya da süresi dolmuş.");
      if ((p.get("redirect_uri") ?? code.u) !== code.u) return oauthError(400, "invalid_grant", "redirect_uri eşleşmiyor.");
      const verifier = p.get("code_verifier") ?? "";
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || createHash("sha256").update(verifier).digest("base64url") !== code.ch) {
        return oauthError(400, "invalid_grant", "PKCE doğrulaması başarısız.");
      }
      return issueTokens(opts, clientHash, code.res, code.g);
    }
    case "refresh_token": {
      const rt = open<RefreshPayload>(opts.key, "refresh", p.get("refresh_token"));
      if (!rt || rt.c !== clientHash) return oauthError(400, "invalid_grant", "Yenileme anahtarı geçersiz ya da süresi dolmuş.");
      return issueTokens(opts, clientHash, rt.res, rt.g);
    }
    default:
      return oauthError(400, "unsupported_grant_type", "Desteklenen grant_type değerleri: authorization_code, refresh_token.");
  }
}

/** MCP ucu için OAuth erişim anahtarını doğrular; geçerliyse kullanıcının yetkisini döndürür. */
export function verifyAccessToken(req: Request, tokenValue: string, opts: OAuthOptions): Grant | undefined {
  const t = open<AccessPayload>(opts.key, "access", tokenValue);
  if (!t || t.aud !== resourceUrl(req, opts) || !t.g || typeof t.g.m !== "string") return undefined;
  return t.g;
}
