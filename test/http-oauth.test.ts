import { createHash, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { Store } from "../src/config.js";
import { handleAuthorize, handleAuthorizationServerMetadata, handleMcpRequest, handleProtectedResourceMetadata, handleRegister, handleToken, initHttp, resetHttpState, resolveRequestConfig } from "../src/http-handler.js";
import { FAKE_KEY } from "./helpers.js";

// Testlere özel sahte değerler.
const SECRET = "s".repeat(48);
const TOKEN = "t".repeat(40);
const ACCESS_PW = "beta-parolasi-123";
const BASE = "https://ornek.vercel.app";
const CB = "https://claude.ai/api/mcp/auth_callback";
const MULTI = { MCP_SECRET_KEY: SECRET, TICIMAX_LOG_LEVEL: "error", TICIMAX_MODE: "write", TICIMAX_ALLOW_EXTERNAL: "true" };
const SINGLE = { TICIMAX_STORE_URL: "https://www.tek-magaza.com", TICIMAX_API_KEY: FAKE_KEY, MCP_AUTH_TOKEN: TOKEN, TICIMAX_LOG_LEVEL: "error" };

const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");
const INIT = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } };

function rpc(body: unknown, token: string | null, method = "POST") {
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(`${BASE}/api/mcp`, { method, headers, body: method === "POST" ? JSON.stringify(body) : undefined });
}

async function registerClient() {
  const res = await handleRegister(new Request(`${BASE}/api/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: [CB] }) }));
  return (await res.json()).client_id as string;
}

const authBase = (clientId: string) => ({ client_id: clientId, redirect_uri: CB, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", state: "xyz", resource: `${BASE}/api/mcp` });

async function authorize(form: Record<string, string>) {
  return handleAuthorize(new Request(`${BASE}/api/oauth/authorize`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() }));
}

async function exchange(clientId: string, code: string) {
  const res = await handleToken(
    new Request(`${BASE}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: clientId, code, code_verifier: verifier, redirect_uri: CB }).toString() }),
  );
  return { status: res.status, body: await res.json() };
}

const verified: Store[] = [];
const fakeVerify = async (s: Store) => {
  verified.push(s);
  return s.apiKey === FAKE_KEY ? { ok: true, message: "ok" } : { ok: false, message: "Yetki kodu kabul edilmedi." };
};

afterEach(() => {
  resetHttpState();
  verified.length = 0;
});

describe("çok mağazalı uzak mod", () => {
  it("MCP_SECRET_KEY olmadan başlamaz", async () => {
    expect(initHttp({ TICIMAX_LOG_LEVEL: "error" })).toBeUndefined();
    expect((await handleMcpRequest(rpc(INIT, "x"))).status).toBe(503);
  });

  it("meta verileri yayınlar ve yetkisiz isteği 401 + resource_metadata ile reddeder", async () => {
    initHttp(MULTI, { verifyStore: fakeVerify });
    expect((await (await handleProtectedResourceMetadata(new Request(`${BASE}/.well-known/oauth-protected-resource`))).json()).resource).toBe(`${BASE}/api/mcp`);
    expect((await (await handleAuthorizationServerMetadata(new Request(`${BASE}/.well-known/oauth-authorization-server`))).json()).code_challenge_methods_supported).toEqual(["S256"]);
    const res = await handleMcpRequest(rpc(INIT, null));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("resource_metadata=");
  });

  it("bağlantı ekranı mağaza adresi ve yetki kodu ister", async () => {
    initHttp(MULTI, { verifyStore: fakeVerify });
    const clientId = await registerClient();
    const page = await (await handleAuthorize(new Request(`${BASE}/api/oauth/authorize?${new URLSearchParams(authBase(clientId))}`))).text();
    expect(page).toContain('name="store_url"');
    expect(page).toContain('name="api_key"');
    expect(page).toContain("Resmi olmayan");
    expect(page).toContain('value="write"');
    expect(page).not.toContain('value="full"'); // sunucu tavanı write
  });

  it("geçersiz yetki kodunda hata gösterir, kod vermez", async () => {
    initHttp(MULTI, { verifyStore: fakeVerify });
    const clientId = await registerClient();
    const res = await authorize({ ...authBase(clientId), store_url: "magazam.com", api_key: "YANLIS-KOD-123" });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Yetki kodu kabul edilmedi");
    expect(verified[0]!.storeUrl).toBe("https://magazam.com");
  });

  it("yerel/özel adresleri doğrulamaya göndermeden reddeder", async () => {
    initHttp(MULTI, { verifyStore: fakeVerify });
    const clientId = await registerClient();
    const res = await authorize({ ...authBase(clientId), store_url: "https://169.254.169.254", api_key: FAKE_KEY });
    expect(res.status).toBe(400);
    expect(verified).toHaveLength(0);
  });

  it("tam akış: doğrulama → kod → token → mağazaya özel yapılandırma; yetki kodu anahtarda açık metin olarak görünmez", async () => {
    initHttp(MULTI, { verifyStore: fakeVerify });
    const clientId = await registerClient();
    const res = await authorize({ ...authBase(clientId), store_url: "https://www.magazam.com/", api_key: FAKE_KEY, mode: "full", external: "1", sensitive: "1" });
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.origin + loc.pathname).toBe(CB);
    expect(loc.searchParams.get("state")).toBe("xyz");
    const code = loc.searchParams.get("code")!;
    expect(code).not.toContain(FAKE_KEY);

    const { status, body } = await exchange(clientId, code);
    expect(status).toBe(200);
    for (const t of [body.access_token, body.refresh_token]) {
      expect(t).not.toContain(FAKE_KEY);
      expect(Buffer.from(t.split(".")[2], "base64url").toString("latin1")).not.toContain(FAKE_KEY);
    }

    const s = initHttp(MULTI)!;
    const cfg = resolveRequestConfig(rpc(INIT, body.access_token), s)!;
    expect(cfg.storeUrl).toBe("https://www.magazam.com");
    expect(cfg.apiKey).toBe(FAKE_KEY);
    expect(cfg.mode).toBe("write"); // full istendi ama tavan write
    expect(cfg.allowExternal).toBe(true);
    expect(cfg.allowSensitive).toBe(false); // sunucu izin vermiyor

    const init = await handleMcpRequest(rpc(INIT, body.access_token));
    expect(init.status).toBe(200);
    const initBody = await init.json();
    expect(initBody.result.serverInfo.title).toContain("Resmi Olmayan");
    expect(initBody.result.instructions).toContain("https://www.magazam.com");
    expect(JSON.stringify(initBody)).not.toContain(FAKE_KEY);
  });

  it("değiştirilmiş ya da başka sunucunun anahtarlarını reddeder", async () => {
    initHttp(MULTI, { verifyStore: fakeVerify });
    const clientId = await registerClient();
    const res = await authorize({ ...authBase(clientId), store_url: "www.magazam.com", api_key: FAKE_KEY });
    const { body } = await exchange(clientId, new URL(res.headers.get("location")!).searchParams.get("code")!);
    const tampered = body.access_token.slice(0, -4) + (body.access_token.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect((await handleMcpRequest(rpc(INIT, tampered))).status).toBe(401);
    resetHttpState();
    initHttp({ ...MULTI, MCP_SECRET_KEY: "z".repeat(48) }, { verifyStore: fakeVerify });
    expect((await handleMcpRequest(rpc(INIT, body.access_token))).status).toBe(401);
  });

  it("PKCE doğrulayıcısı yanlışsa token vermez", async () => {
    initHttp(MULTI, { verifyStore: fakeVerify });
    const clientId = await registerClient();
    const res = await authorize({ ...authBase(clientId), store_url: "www.magazam.com", api_key: FAKE_KEY });
    const code = new URL(res.headers.get("location")!).searchParams.get("code")!;
    const bad = await handleToken(new Request(`${BASE}/api/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", client_id: clientId, code, code_verifier: "x".repeat(50) }) }));
    expect(bad.status).toBe(400);
  });

  it("MCP_ACCESS_PASSWORD tanımlıysa parolasız bağlantıyı reddeder", async () => {
    initHttp({ ...MULTI, MCP_ACCESS_PASSWORD: ACCESS_PW }, { verifyStore: fakeVerify });
    const clientId = await registerClient();
    const res = await authorize({ ...authBase(clientId), store_url: "www.magazam.com", api_key: FAKE_KEY, password: "yanlis" });
    expect(res.status).toBe(400);
    expect(verified).toHaveLength(0);
    const ok = await authorize({ ...authBase(clientId), store_url: "www.magazam.com", api_key: FAKE_KEY, password: ACCESS_PW });
    expect(ok.status).toBe(302);
  });

  it("izin verilmeyen geri dönüş adresini kaydetmez", async () => {
    initHttp(MULTI, { verifyStore: fakeVerify });
    const res = await handleRegister(new Request(`${BASE}/api/oauth/register`, { method: "POST", body: JSON.stringify({ redirect_uris: ["https://kotu.example.com/cb"] }) }));
    expect(res.status).toBe(400);
  });
});

describe("tek mağazalı uzak mod", () => {
  it("MCP_AUTH_TOKEN ile doğrudan erişim ve parola ekranı", async () => {
    initHttp(SINGLE, { verifyStore: fakeVerify });
    expect((await handleMcpRequest(rpc(INIT, "y".repeat(40)))).status).toBe(401);
    const res = await handleMcpRequest(rpc(INIT, TOKEN));
    expect(res.status).toBe(200);
    expect((await res.json()).result.instructions).toContain("https://www.tek-magaza.com");

    const clientId = await registerClient();
    const page = await (await handleAuthorize(new Request(`${BASE}/api/oauth/authorize?${new URLSearchParams(authBase(clientId))}`))).text();
    expect(page).not.toContain('name="store_url"');
    expect(page).toContain('name="password"');
    expect((await authorize({ ...authBase(clientId), password: "yanlis" })).status).toBe(400);
    const ok = await authorize({ ...authBase(clientId), password: TOKEN });
    expect(ok.status).toBe(302);
    const { body } = await exchange(clientId, new URL(ok.headers.get("location")!).searchParams.get("code")!);
    const cfg = resolveRequestConfig(rpc(INIT, body.access_token), initHttp(SINGLE)!)!;
    expect(cfg.storeUrl).toBe("https://www.tek-magaza.com");
    expect(cfg.mode).toBe("readonly");
  });

  it("yanıtlarda gizli bilgi bulunmaz", async () => {
    initHttp(SINGLE);
    const text = await (await handleMcpRequest(rpc({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "ticimax_server_info", arguments: {} } }, TOKEN))).text();
    expect(text).not.toContain(FAKE_KEY);
    expect(text).not.toContain(TOKEN);
  });
});
