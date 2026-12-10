import { NextResponse } from "next/server";
import { requireUser } from "@/lib/server/http";
import { providerProblem } from "@/lib/integrations/oauth";
import { searchAvailable } from "@/lib/server/search";
import { env } from "@/lib/env";
import { LOCAL_MODE } from "@/lib/local/mode";
import { browserName } from "@/lib/browser/engine";

export const runtime = "nodejs";

/** Which server-side integrations are configured (never returns secrets). */
export async function GET() {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  return NextResponse.json({
    local: LOCAL_MODE, browser: browserName(),
    google: providerProblem("google"), microsoft: providerProblem("microsoft"),
    webSearch: searchAvailable(), emailNotifications: !!(env.resendKey() && env.emailFrom()),
    ai: env.aiProvider() === "openai" ? (env.openaiKey() && env.openaiModel() ? null : "OPENAI_API_KEY / OPENAI_MODEL not set") : (env.anthropicKey() ? null : "ANTHROPIC_API_KEY not set"),
  });
}
