type Stored = { bytes: Uint8Array; httpMetadata?: unknown; customMetadata?: Record<string, string>; uploaded?: Date };

const bytesOf = async (value: unknown) => new Uint8Array(await new Response(value as BodyInit).arrayBuffer());

/** The R2 bucket's calls the app makes, kept in memory. `files` is what's stored, for tests to check. */
export function fakeBucket() {
  const files = new Map<string, Stored>();
  const uploads = new Map<string, { key: string; options: any; parts: Map<number, Uint8Array> }>();
  const described = (key: string, { bytes, httpMetadata, customMetadata, uploaded = new Date() }: Stored) => ({
    key, uploaded, size: bytes.length, httpMetadata, customMetadata, httpEtag: `"${key}"`, etag: key,
  });
  const upload = (uploadId: string) => {
    const at = uploads.get(uploadId);
    return {
      key: at?.key,
      uploadId,
      async uploadPart(partNumber: number, value: unknown) {
        if (!at) throw new Error("The upload doesn't exist");
        at.parts.set(partNumber, await bytesOf(value));
        return { partNumber, etag: `part-${partNumber}` };
      },
      async complete(parts: { partNumber: number }[]) {
        if (!at) throw new Error("The upload doesn't exist");
        const bytes = new Uint8Array(await new Blob(parts.map((p) => at.parts.get(p.partNumber)! as BlobPart)).arrayBuffer());
        files.set(at.key, { bytes, ...at.options });
        uploads.delete(uploadId);
        return described(at.key, files.get(at.key)!);
      },
      async abort() {
        uploads.delete(uploadId);
      },
    };
  };
  return {
    files,
    async head(key: string) {
      const file = files.get(key);
      return file ? described(key, file) : null;
    },
    async get(key: string, options?: { range?: Headers | { offset?: number; length?: number; suffix?: number } }) {
      const file = files.get(key);
      if (!file) return null;
      let { bytes } = file;
      let range: { offset: number; length: number } | undefined;
      const asked = options?.range instanceof Headers ? /^bytes=(\d*)-(\d*)$/.exec(options.range.get("Range") ?? "") : null;
      if (asked) {
        const offset = asked[1] ? Number(asked[1]) : bytes.length - Number(asked[2]);
        const end = asked[1] && asked[2] ? Math.min(Number(asked[2]) + 1, bytes.length) : bytes.length;
        range = { offset, length: end - offset };
      } else if (options?.range && !(options.range instanceof Headers)) {
        const { offset = 0, length = bytes.length - offset } = options.range;
        range = { offset, length };
      }
      if (range) bytes = bytes.slice(range.offset, range.offset + range.length);
      return {
        ...described(key, file), range, body: new Blob([bytes as BlobPart]).stream(),
        arrayBuffer: async () => bytes.slice().buffer,
        writeHttpMetadata() {},
      };
    },
    async put(key: string, value: unknown, options: Omit<Stored, "bytes"> = {}) {
      files.set(key, { bytes: await bytesOf(value), ...options });
      return described(key, files.get(key)!);
    },
    async list({ prefix = "", delimiter }: { prefix?: string; delimiter?: string } = {}) {
      const objects = [...files].filter(([key]) => key.startsWith(prefix) && !(delimiter && key.slice(prefix.length).includes(delimiter))).map(([key, file]) => described(key, file));
      return { objects, truncated: false as const, delimitedPrefixes: [] };
    },
    async delete(keys: string | string[]) {
      for (const key of [keys].flat()) files.delete(key);
    },
    async createMultipartUpload(key: string, options: Omit<Stored, "bytes"> = {}) {
      const uploadId = crypto.randomUUID();
      uploads.set(uploadId, { key, options, parts: new Map() });
      return upload(uploadId);
    },
    resumeMultipartUpload: (_key: string, uploadId: string) => upload(uploadId),
  };
}

/** The smallest bytes the app takes for each kind of picture. */
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);
export const pngFile = (name = "picture.png", size = PNG.length) => {
  const bytes = new Uint8Array(Math.max(size, PNG.length));
  bytes.set(PNG);
  return new File([bytes], name, { type: "image/png" });
};
