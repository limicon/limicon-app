import { afterEach, expect, test, vi } from "vitest";

import { encryptPush, pushPublicKey, readPushKey, readPushTarget, sendPush } from "./web-push.server";

const b64 = (bytes: ArrayBuffer | Uint8Array) => Buffer.from(bytes as Uint8Array).toString("base64url");
const un64 = (value: string) => new Uint8Array(Buffer.from(value, "base64url"));
const utf8 = new TextEncoder();
afterEach(() => vi.unstubAllGlobals());

/** A browser's side of a subscription, which can read what's sent to it. */
async function browser() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const point = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { pair, point, secret: auth, endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: b64(point), auth: b64(auth) };
}

async function hkdf(secret: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number) {
  const { hkdfSync } = await import("node:crypto");
  return new Uint8Array(hkdfSync("sha256", secret, salt, info, length));
}

async function decrypt(to: Awaited<ReturnType<typeof browser>>, sent: Uint8Array) {
  const [salt, sender, sealed] = [sent.slice(0, 16), sent.slice(21, 86), sent.slice(86)];
  expect([...sent.slice(16, 21)]).toEqual([0, 0, 16, 0, 65]);
  const key = await crypto.subtle.importKey("raw", sender, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: key } as never, to.pair.privateKey, 256));
  const ikm = await hkdf(shared, to.secret, Buffer.concat([utf8.encode("WebPush: info\0"), to.point, sender]), 32);
  const aes = await crypto.subtle.importKey("raw", await hkdf(ikm, salt, utf8.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["decrypt"]);
  const iv = await hkdf(ikm, salt, utf8.encode("Content-Encoding: nonce\0"), 12);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aes, sealed));
  expect(plain.at(-1)).toBe(2);
  return Buffer.from(plain.slice(0, -1)).toString("utf8");
}

async function secretKey() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  return { secret: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)), verify: pair.publicKey };
}

test("only the browser a message is for can read it", async () => {
  const [ada, bo] = [await browser(), await browser()];
  const sent = await encryptPush(ada, "Which hall? 🎪");
  expect(await decrypt(ada, sent)).toBe("Which hall? 🎪");
  await expect(decrypt(bo, sent)).rejects.toThrow();
});

test("reads RFC 8291's own example, so the format here is the standard's", async () => {
  const point = un64("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4");
  const jwk = { kty: "EC", crv: "P-256", x: b64(point.slice(1, 33)), y: b64(point.slice(33)), d: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94" };
  const privateKey = await crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const reader = { ...(await browser()), point, secret: un64("BTBZMqHH6r4Tts7J_aSIgg"), pair: { privateKey } as CryptoKeyPair };
  const body = "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN";
  expect(await decrypt(reader, un64(body))).toBe("When I grow up, I want to be a watermelon");
});

test("each message is signed for its push service, and the answer says what to do next", async () => {
  const { secret, verify } = await secretKey();
  const key = await readPushKey(secret);
  const to = await browser();
  let status = 201;
  const calls: Request[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push(new Request(url, init));
    return new Response(null, { status });
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await sendPush(key, to, "Hello", "team@example.org")).toBe("sent");

  const [, token, publicKey] = /^vapid t=(.+), k=(.+)$/.exec(calls[0]!.headers.get("Authorization")!)!;
  expect(publicKey).toBe(pushPublicKey(secret));
  const [header, claims, signature] = token!.split(".");
  expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verify, un64(signature!), utf8.encode(`${header}.${claims}`))).toBe(true);
  const said = JSON.parse(Buffer.from(claims!, "base64url").toString());
  expect(said).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "mailto:team@example.org" });
  expect(said.exp).toBeLessThan(Date.now() / 1000 + 24 * 60 * 60);
  expect(await decrypt(to, new Uint8Array(await calls[0]!.arrayBuffer()))).toBe("Hello");

  for (const [answer, outcome] of [[410, "gone"], [404, "gone"], [403, "refused"], [302, "refused"], [429, "retry"], [503, "retry"]] as const) {
    status = answer;
    vi.stubGlobal("fetch", async () => new Response(null, { status }));
    expect(await sendPush(key, to, "Hello", "team@example.org")).toBe(outcome);
  }
});

test("takes only real push services' addresses and whole keys", async () => {
  const good = await browser();
  expect(readPushTarget(good)).toEqual({ endpoint: good.endpoint, p256dh: good.p256dh, auth: good.auth });
  expect(readPushTarget({ ...good, endpoint: "https://web.push.apple.com/QK" })).not.toBeNull();
  for (const endpoint of ["http://fcm.googleapis.com/x", "https://example.org/x", "https://fcm.googleapis.com.example.org/x", "https://evilpush.apple.com.co/x", "https://fcm.googleapis.com:8443/x", "https://127.0.0.1/x", "nonsense", null]) {
    expect(readPushTarget({ ...good, endpoint }), String(endpoint)).toBeNull();
  }
  expect(readPushTarget({ ...good, p256dh: "abc" })).toBeNull();
  expect(readPushTarget({ ...good, auth: "!" })).toBeNull();
  expect([pushPublicKey(null), pushPublicKey(""), pushPublicKey("{}"), pushPublicKey("not json")]).toEqual([null, null, null, null]);
});
