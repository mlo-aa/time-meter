// Envío de webhooks: firma HMAC y un POST que no puede apuntar a la red interna.
import { createHmac } from "node:crypto";
import { lookup, type LookupAddress } from "node:dns";
import { request as http } from "node:http";
import { request as https } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { HttpError } from "./errors.ts";

const privateV4 = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) {
  privateV4.addSubnet(net, bits, "ipv4");
}
// En IPv6 solo se permite la parte pública (2000::/3), sin los túneles que envuelven direcciones IPv4.
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
const tunnels = new BlockList();
tunnels.addSubnet("2001::", 32, "ipv6");
tunnels.addSubnet("2001:db8::", 32, "ipv6");
tunnels.addSubnet("2002::", 16, "ipv6");

export function isPublic(address: string): boolean {
  if (isIP(address) === 4) return !privateV4.check(address, "ipv4");
  if (isIP(address) === 6) return publicV6.check(address, "ipv6") && !tunnels.check(address, "ipv6");
  return false;
}

/** Valida la URL al guardarla. `local` (solo desarrollo) permite http y direcciones internas. */
export function webhookUrl(value: unknown, local: boolean): string {
  const invalid = (message: string) => new HttpError(400, "url_invalida", message);
  let url: URL;
  try {
    url = new URL(String(value));
  } catch {
    throw invalid("La URL no es válida");
  }
  if (String(value).length > 500) throw invalid("La URL es demasiado larga");
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw invalid("La URL debe usar https");
  if (url.username || url.password) throw invalid("La URL no puede llevar usuario ni clave");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!local && (host === "localhost" || host.endsWith(".localhost") || (isIP(host) && !isPublic(host)))) {
    throw invalid("La URL debe ser pública");
  }
  return url.href;
}

export const signature = (secret: string, timestamp: number, body: string) =>
  `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;

export type Post = (url: string, headers: Record<string, string>, body: string) => Promise<number>;

/** POST sin seguir redirecciones. La dirección se comprueba al resolver, justo antes de conectar. */
export function webhookPost(local: boolean, timeoutMs = 10_000, resolve = lookup): Post {
  const guarded: LookupFunction = (hostname, options, callback) => {
    resolve(hostname, { ...options, all: true }, (error, found) => {
      const addresses = (found ?? []) as LookupAddress[];
      if (!error && (!addresses.length || (!local && !addresses.every((a) => isPublic(a.address))))) {
        error = new Error("La URL apunta a una dirección interna");
      }
      if (error) return callback(error, "", 4);
      if (options.all) return (callback as (e: null, a: LookupAddress[]) => void)(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
  };
  return (target, headers, body) => new Promise((done, fail) => {
    const url = new URL(webhookUrl(target, local)); // una IP escrita en la URL no pasa por `lookup`
    const send = url.protocol === "https:" ? https : http;
    const req = send(url, {
      method: "POST", lookup: guarded, agent: false, signal: AbortSignal.timeout(timeoutMs),
      headers: { ...headers, "content-length": String(Buffer.byteLength(body)) },
    }, (response) => {
      done(response.statusCode ?? 0);
      response.destroy(); // la respuesta no nos interesa
    });
    req.on("error", (error) => fail(error.name === "AbortError" ? new Error("Sin respuesta a tiempo") : error));
    req.end(body);
  });
}
