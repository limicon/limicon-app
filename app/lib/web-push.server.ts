/**
 * Web Push, the standard every browser's notifications use: encrypts a message for one browser
 * (RFC 8291), signs the request with the app's own key (VAPID, RFC 8292), and posts it to that
 * browser's push service. Apple, Google and the rest carry the message but can't read it.
 */

/** Where a browser takes messages, as `PushSubscription.toJSON()` gives it. */
export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushKey = { signing: CryptoKey; publicKey: string };

const text = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** The public half browsers subscribe with, from the `PUSH_KEY` secret (`npm run push:key`), or null when it isn't a key. */
export function pushPublicKey(secret: string | null | undefined): string | null {
  try {
    const { x, y, d } = JSON.parse(secret ?? "") as JsonWebKey;
    const point = join(new Uint8Array([4]), fromBase64Url(x!), fromBase64Url(y!));
    return d && point.length === 65 ? toBase64Url(point) : null;
  } catch {
    return null;
  }
}

/** The signing key in the `PUSH_KEY` secret. */
export async function readPushKey(secret: string): Promise<PushKey> {
  const publicKey = pushPublicKey(secret);
  if (!publicKey) throw new Error("PUSH_KEY isn't a key from npm run push:key");
  const { x, y, d } = JSON.parse(secret) as JsonWebKey;
  const signing = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x, y, d }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return { signing, publicKey };
}

/**
 * The browsers' push services. The server posts to an address the browser gave it, so one
 * anywhere else is refused rather than let someone aim the server at another site.
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

/** What a browser sent as its subscription, checked, or null. */
export function readPushTarget(value: { endpoint?: unknown; p256dh?: unknown; auth?: unknown }): PushTarget | null {
  const { endpoint, p256dh, auth } = value;
  if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string" || endpoint.length > 2000) return null;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.port || url.username || !PUSH_HOSTS.some((host) => host.test(url.hostname))) return null;
    const point = fromBase64Url(p256dh);
    if (point.length !== 65 || point[0] !== 4 || fromBase64Url(auth).length !== 16) return null;
  } catch {
    return null;
  }
  return { endpoint, p256dh, auth };
}

async function hkdf(secret: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** `message` encrypted for one browser, as one aes128gcm record (RFC 8188) with its header. */
export async function encryptPush(target: Pick<PushTarget, "p256dh" | "auth">, message: string): Promise<Uint8Array<ArrayBuffer>> {
  const theirs = fromBase64Url(target.p256dh);
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const ours = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const theirKey = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
  // Node's types name the other side `public`; the Workers types, `$public`.
  const algorithm = { name: "ECDH", public: theirKey } as unknown as Parameters<typeof crypto.subtle.deriveBits>[0];
  const shared = new Uint8Array(await crypto.subtle.deriveBits(algorithm, pair.privateKey, 256));
  const ikm = await hkdf(shared, fromBase64Url(target.auth), join(text.encode("WebPush: info\0"), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", await hkdf(ikm, salt, join(text.encode("Content-Encoding: aes128gcm\0")), 16), "AES-GCM", false, ["encrypt"]);
  const nonce = await hkdf(ikm, salt, join(text.encode("Content-Encoding: nonce\0")), 12);
  // A 2 after the message marks the last, and only, record.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, join(text.encode(message), new Uint8Array([2]))));
  // The header: the salt, the record size (4096) and our public key with its length.
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, sealed);
}

async function authorization(key: PushKey, endpoint: string, contact: string): Promise<string> {
  const part = (value: object) => toBase64Url(text.encode(JSON.stringify(value)));
  const expires = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: expires, sub: `mailto:${contact}` })}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.signing, text.encode(unsigned));
  return `vapid t=${unsigned}.${toBase64Url(new Uint8Array(signature))}, k=${key.publicKey}`;
}

/** Sent; gone, when the browser turned notifications off or was removed; refused for good; or worth trying again. */
export type PushResult = "sent" | "gone" | "refused" | "retry";

/** Sends one message. `contact` is the address a push service can write to about the app's messages. */
export async function sendPush(key: PushKey, target: PushTarget, message: string, contact: string): Promise<PushResult> {
  try {
    const response = await fetch(target.endpoint, {
      method: "POST",
      redirect: "manual",
      headers: {
        Authorization: await authorization(key, target.endpoint, contact),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        // A phone that's off gets it within a day, or not at all.
        TTL: "86400",
        Urgency: "high",
      },
      body: await encryptPush(target, message),
      signal: AbortSignal.timeout(10_000),
    });
    await response.body?.cancel();
    if (response.ok) return "sent";
    if (response.status === 404 || response.status === 410) return "gone";
    console.error({ message: "Phone alert not accepted", service: new URL(target.endpoint).hostname, status: response.status });
    return response.status === 429 || response.status >= 500 ? "retry" : "refused";
  } catch (cause) {
    console.error({ message: "Phone alert not sent", service: new URL(target.endpoint).hostname, error: cause instanceof Error ? cause.message : String(cause) });
    return "retry";
  }
}
