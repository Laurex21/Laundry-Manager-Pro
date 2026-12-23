import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { RequestHandler } from "express";
import { automationPaused } from "./automation-worker";

const issuer = "https://token.actions.githubusercontent.com";
const keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks"), { timeoutDuration: 5000 });
const repository = "Laurex21/Laundry-Manager-Pro";
const ref = "refs/heads/main";
export const triggerPath = "/api/internal/automations/check";
const audience = "https://app.xpressclean.cm" + triggerPath;

export async function verifyScheduler(header: string | undefined, getKey: JWTVerifyGetKey = keys) {
  if (!header || header.length > 8192 || !header.startsWith("Bearer ")) return false;
  try {
    const { payload } = await jwtVerify(header.slice(7), getKey, {
      issuer, audience, algorithms: ["RS256"], maxTokenAge: "5m", requiredClaims: ["exp", "iat", "sub"],
    });
    return payload.repository_id === "1240018813" && payload.repository_owner_id === "219767811" &&
      payload.repository === repository && payload.ref === ref &&
      payload.workflow_ref === repository + "/.github/workflows/automation-check.yml@" + ref &&
      (payload.event_name === "schedule" || payload.event_name === "workflow_dispatch");
  } catch { return false; }
}

// Fixed operation only. Never accept a site, a message, a user or an action from the caller.
export function automationTrigger(
  run: () => Promise<{ checked: number; failed: number; inactive: number; more: boolean }>,
  authenticate = verifyScheduler,
): RequestHandler {
  return async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!(await authenticate(req.get("authorization")))) return res.sendStatus(401);
    if (automationPaused()) return res.sendStatus(503);
    try {
      const result = await run();
      console.info("[automations] background check", result);
      // No tenant data, counts, keys or customer details in the public workflow.
      return res.status(result.failed ? 503 : result.more ? 202 : 204).end();
    } catch {
      console.error("[automations] background check unavailable");
      return res.sendStatus(503);
    }
  };
}
