// Prints a new key for phone alerts, the PUSH_KEY secret (docs/feature-admin-console.md → Phone
// alerts). Pipe it straight into Cloudflare's CLI so it's never on the screen:
//   node scripts/make-push-key.mjs | npm run secret:put PUSH_KEY
// Replacing the key turns alerts off on every device until its owner turns them on again.
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
process.stdout.write(JSON.stringify({ kty, crv, x, y, d }));
