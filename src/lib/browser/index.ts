import "server-only";
import { env } from "@/lib/env";
import { BrowserError, type BrowserProvider } from "./provider";
import { MockBrowserProvider } from "./mock";

export * from "./provider";

/** Picks the cloud-browser vendor from BROWSER_PROVIDER. Real vendors register here once one is chosen. */
export function getBrowserProvider(): BrowserProvider {
  const name = env.browserProvider();
  if (name === "mock" && process.env.NODE_ENV !== "production") return new MockBrowserProvider();
  throw new BrowserError("config", false, "The browser agent isn't set up yet. Ask the app owner to set BROWSER_PROVIDER on the server.");
}
