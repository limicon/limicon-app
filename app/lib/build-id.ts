declare const __BUILD_ID__: string | undefined;

/**
 * When this build was made, as an ISO time, or "dev" in the dev server and tests. Vite bakes the
 * same value into the browser and server code of one build (vite.config.ts), so an open tab whose
 * build differs from the server's is running replaced code (docs/strategy-deployment.md).
 */
export const BUILD_ID: string = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev";
