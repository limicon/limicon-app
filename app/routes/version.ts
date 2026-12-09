import { BUILD_ID } from "~/lib/build-id";

/**
 * The live build, for open tabs checking whether a deploy has replaced theirs
 * (docs/strategy-deployment.md). Tabs send their own as `?build=`, which only shows in the logs.
 */
export function loader() {
  return Response.json({ build: BUILD_ID }, { headers: { "Cache-Control": "no-store" } });
}
