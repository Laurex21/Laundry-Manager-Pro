import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateKeyPair, SignJWT } from "jose";
import { automationTrigger, triggerPath, verifyScheduler } from "./automation-trigger";

const { publicKey, privateKey } = await generateKeyPair("RS256");
const audience = "https://app.xpressclean.cm" + triggerPath;
const repository = "Laurex21/Laundry-Manager-Pro";
const ref = "refs/heads/main";
const path = ".github/workflows/automation-check.yml";
const workflow = readFileSync(path, "utf8");
assert(workflow.includes("endpoint=" + audience));
const minutes = Array.from({ length: 12 }, (_, index) => 2 + index * 5);
assert(workflow.includes('cron: "' + minutes.join(",") + ' * * * *"'));
assert(workflow.includes("for batch in {1..9}; do"));
assert(!workflow.includes("actions/checkout"));
const now = Math.floor(Date.now() / 1000);
const sign = async (override = {}) => "Bearer " + await new SignJWT({
  iss: "https://token.actions.githubusercontent.com", sub: "repo:" + repository + ":ref:" + ref,
  aud: audience, iat: now, exp: now + 300, event_name: "schedule", repository,
  repository_id: "1240018813", repository_owner_id: "219767811",
  ref, workflow_ref: repository + "/" + path + "@" + ref, ...override,
}).setProtectedHeader({ alg: "RS256" }).sign(privateKey);
const verify = (header?: string) => verifyScheduler(header, async () => publicKey);
assert(await verify(await sign()));
assert(await verify(await sign({event_name:"workflow_dispatch"})));
for (const invalid of [{event_name:"pull_request"}, {ref:"refs/heads/other"}, {repository_id:"2"},
  {repository_owner_id:"2"}, {repository:"someone/other"}, {workflow_ref:"other.yml"},
  {aud:"other"}, {iss:"other"}, {exp:now-1}, {iat:now-360}]) {
  assert.equal(await verify(await sign(invalid)), false);
}
assert.equal(await verify(), false);
let runs = 0;
const handler = automationTrigger(async () => {
  runs++;
  return { checked: 1, inactive: 0, failed: 0, more: false };
}, verify);
const call = async (header?: string) => {
  let status = 0;
  const response = { set() {}, status(code: number) { status = code; return this; },
    end() {}, sendStatus(code: number) { status = code; } };
  await handler({ get: () => header } as any, response as any, () => assert.fail());
  return status;
};
assert.equal(await call(), 401);
assert.equal(await call(await sign({event_name:"push"})), 401);
process.env.XPRESSPRO_AUTOMATIC_MAINTENANCE_SUSPENDED = "true";
assert.equal(await call(await sign()), 503);
const previousEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "development";
process.env.XPRESSPRO_AGENCY_CHECKS_ENABLED = "true";
assert.equal(await call(await sign()), 503);
process.env.NODE_ENV = "production";
process.env.XPRESSPRO_AUTOMATIONS_PAUSED = "true";
assert.equal(await call(await sign()), 503);
assert.equal(runs, 0);
delete process.env.XPRESSPRO_AUTOMATIONS_PAUSED;
assert.equal(await call(), 401);
assert.equal(await call(await sign()), 204);
assert.equal(process.env.XPRESSPRO_AUTOMATIC_MAINTENANCE_SUSPENDED, "true");
assert.equal(runs, 1);
delete process.env.XPRESSPRO_AGENCY_CHECKS_ENABLED;
delete process.env.XPRESSPRO_AUTOMATIC_MAINTENANCE_SUSPENDED;
if (previousEnv === undefined) delete process.env.NODE_ENV;
else process.env.NODE_ENV = previousEnv;
assert.equal(await call(await sign()), 204);
assert.equal(runs, 2);
console.log("PASS scheduler: signed workflow identity, expiry, maintenance, no anonymous check");
