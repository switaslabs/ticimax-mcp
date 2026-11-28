import { Catalog } from "../src/catalog.js";
import type { Config } from "../src/config.js";
import { TicimaxClient } from "../src/soap.js";

// Açıkça sahte bilgiler — testler gerçek bir mağazaya asla bağlanmaz.
export const FAKE_KEY = "TESTKEY-0000-1111";
export const STORE = "https://www.ornek-magaza.com";

export const catalog = Catalog.loadBundled();

export function cfg(over: Partial<Config> = {}): Config {
  return {
    storeUrl: STORE,
    apiKey: FAKE_KEY,
    mode: "readonly",
    allowExternal: false,
    allowSensitive: false,
    maskPersonalData: true,
    toolsets: [],
    timeoutMs: 5_000,
    maxResponseChars: 60_000,
    logLevel: "error",
    ...over,
  };
}

export interface Recorded {
  url: string;
  action: string;
  body: string;
}

/** SOAP yanıt zarfı üretir. */
export function soap(op: string, inner: string): string {
  return `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><${op}Response xmlns="http://tempuri.org/" xmlns:a="http://schemas.datacontract.org/2004/07/" xmlns:i="http://www.w3.org/2001/XMLSchema-instance">${inner}</${op}Response></s:Body></s:Envelope>`;
}

export function fault(message: string): string {
  return `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><faultcode xmlns:a="http://schemas.microsoft.com/net/2005/12/windowscommunicationfoundation/dispatcher">a:InternalServiceFault</faultcode><faultstring xml:lang="tr-TR">${message}</faultstring></s:Fault></s:Body></s:Envelope>`;
}

/** SOAPAction'a göre yanıt veren sahte fetch; çağrıları kaydeder. */
export function fakeFetch(handler: (op: string, body: string) => Response | string) {
  const calls: Recorded[] = [];
  const impl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const headers = init.headers as Record<string, string>;
    const action = (headers.soapaction ?? "").replace(/"/g, "");
    const body = String(init.body ?? "");
    calls.push({ url: String(input), action, body });
    const op = action.split("/").pop() ?? "";
    const r = handler(op, body);
    return typeof r === "string" ? new Response(r, { status: 200, headers: { "content-type": "text/xml; charset=utf-8" } }) : r;
  }) as typeof fetch;
  return { impl, calls };
}

export function client(c: Config, f: typeof fetch) {
  return new TicimaxClient(c, catalog, { timeoutMs: c.timeoutMs, fetch: f, checkHost: false });
}
