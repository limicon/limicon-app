/**
 * Copies of each build's files under /assets, kept in the uploads bucket. A deploy reaches
 * Cloudflare's locations at slightly different moments, so for a minute or two a page from one
 * version can ask a server on another for a file that version doesn't have. The Worker then serves
 * the copy (docs/strategy-deployment.md). Vite puts a hash of each file's contents in its name, so a
 * name always means the same file.
 *
 * `scripts/copy-build-files.mjs` runs this file as it is in Node, so it imports nothing.
 */

const TYPES: Record<string, string> = {
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  woff: "font/woff",
  woff2: "font/woff2",
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
};

/**
 * Where a file's copy is kept and the type it's served as, from its address, or null for any other
 * address. Uploads share the bucket, some of them private, and none is ever stored under `build/`.
 */
export function buildFileCopy(pathname: string): { key: string; type: string } | null {
  const match = /^\/assets\/[\w-][\w.-]*\.([a-z0-9]+)$/.exec(pathname);
  const type = match && Object.hasOwn(TYPES, match[1]!) && TYPES[match[1]!];
  return type ? { key: `build${pathname}`, type } : null;
}

type Bucket = { get(key: string): Promise<{ body: ReadableStream; httpEtag: string } | null> };

/**
 * The copy of a file this version doesn't have, or null when there's none to serve. Cloudflare serves
 * the files a version does have before its Worker runs, so only missing ones get here.
 */
export async function serveBuildFile(request: Request, bucket: Bucket): Promise<Response | null> {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const copy = buildFileCopy(new URL(request.url).pathname);
  const object = copy && (await bucket.get(copy.key));
  if (!object) return null;
  return new Response(request.method === "HEAD" ? null : object.body, {
    headers: {
      "Content-Type": copy.type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      ETag: object.httpEtag,
    },
  });
}
