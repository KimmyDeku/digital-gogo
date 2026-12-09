import "server-only";
import { env } from "@/lib/env";
import { BrowserError, type BrowserProvider } from "./provider";
import { MockBrowserProvider } from "./mock";

export * from "./provider";
export * from "./guard";

// The mock keeps its sessions in memory, so it must be one shared instance. Real vendors are remote and stateless here.
let mock: MockBrowserProvider | null = null;

/** Picks the cloud-browser vendor from BROWSER_PROVIDER. Real vendors register here once one is chosen. */
export function getBrowserProvider(): BrowserProvider {
  const name = env.browserProvider();
  if (name === "mock" && process.env.NODE_ENV !== "production") return (mock ??= new MockBrowserProvider());
  throw new BrowserError("config", false, "The browser agent isn't set up yet. Ask the app owner to set BROWSER_PROVIDER on the server.");
}

/** True when a browser provider is configured, so the browser_* tools should be offered to the model. */
export function browserAvailable(): boolean {
  try { getBrowserProvider(); return true; } catch { return false; }
}
