import { useEffect, useState } from "react";

/**
 * The time now in milliseconds, kept current while the page is open. Starts from the server's
 * clock, so the first render matches the server's and a wrong clock on the device doesn't matter.
 */
export function useNow(serverNow: Date): number {
  const server = new Date(serverNow).getTime();
  const [now, setNow] = useState(server);
  useEffect(() => {
    const loaded = Date.now();
    setNow(server);
    const timer = window.setInterval(() => setNow(server + Date.now() - loaded), 5_000);
    return () => window.clearInterval(timer);
  }, [server]);
  return now;
}
