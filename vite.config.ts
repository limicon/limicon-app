import { reactRouter } from "@react-router/dev/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  // When this build was made, baked into its browser and server code alike, so an open tab can
  // tell when a deploy has replaced its code (app/lib/build-id.ts).
  define: {
    __BUILD_ID__: JSON.stringify(command === "build" ? new Date().toISOString() : "dev"),
  },
  plugins: [
    cloudflare({ viteEnvironment: { name: "ssr" } }),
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
}));
