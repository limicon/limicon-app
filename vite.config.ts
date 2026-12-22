import { existsSync, readFileSync } from "node:fs";

import { reactRouter } from "@react-router/dev/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

// `vite preview` serves whatever was built last, and a hosted build holds the hosted Supabase's
// address, so serving one from a computer would sign people in against the live site.
function refuseHostedBuild() {
  const output = ".cloudflare/output/v1/config.json";
  if (!existsSync(output)) return;
  const { buildContext } = JSON.parse(readFileSync(output, "utf8"));
  if (buildContext?.mode === "hosted") {
    throw new Error("The last build is for the hosted app. Run `npm run build` first.");
  }
}

const TYPES: Record<string, string> = {
  js: "text/javascript", css: "text/css", woff2: "font/woff2", png: "image/png", jpg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml",
};

/**
 * Serves the build's scripts, styles, fonts and pictures from `vite preview` itself, as Cloudflare
 * serves them ahead of the Worker. Otherwise each goes through the one local Worker thread, about 40
 * for a first page load, which held up every browser of an e2e run.
 */
function previewStaticFiles(): Plugin {
  const root = ".cloudflare/output/v1/workers/default/assets";
  return {
    name: "limicon-preview-static-files",
    enforce: "pre",
    configurePreviewServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = /^\/(?:assets|images)\/(?:[\w-]+\/)*[\w-][\w.-]*\.(\w+)$/.exec(request.url?.split("?")[0] ?? "");
        const type = path && TYPES[path[1]!];
        if (!type || request.method !== "GET" || !existsSync(root + path[0])) return next();
        // Built files carry a hash of their contents in their name, so they never change.
        response.setHeader("Cache-Control", path[0].startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
        response.setHeader("Content-Type", type);
        response.end(readFileSync(root + path[0]));
      });
    },
  };
}

export default defineConfig(({ command, isPreview }) => {
  if (isPreview) refuseHostedBuild();
  return {
    // When this build was made, baked into its browser and server code alike, so an open tab can
    // tell when a deploy has replaced its code (app/lib/build-id.ts).
    define: {
      __BUILD_ID__: JSON.stringify(command === "build" ? new Date().toISOString() : "dev"),
    },
    plugins: [
      previewStaticFiles(),
      cloudflare(),
      tailwindcss(),
      reactRouter(),
    ],
    resolve: {
      tsconfigPaths: true,
    },
    // The rich text editor's packages are only reached through a lazy import, which Vite would find
    // late and bundle a second copy of React for, breaking hooks. Bundling them up front avoids it.
    optimizeDeps: {
      include: [
        "@tiptap/react",
        "@tiptap/starter-kit",
        "@tiptap/extension-image",
        "@tiptap/extension-text-align",
        "@tiptap/pm/state",
        "@tiptap/pm/view",
        "@tiptap/pm/model",
      ],
    },
  };
});
