import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const listeners = new Map();
const notifications = [];
const opened = [];
const messages = [];
let windows = [];
const origin = "https://development.example";
const self = {
  location: { origin },
  addEventListener: (event, fn) => listeners.set(event, fn),
  registration: { showNotification: async (title, options) => notifications.push({ title, ...options }) },
  clients: { matchAll: async () => windows, openWindow: async url => opened.push(url) }
};
vm.runInNewContext(await readFile(new URL("../../client/public/sw.js", import.meta.url), "utf8"), { self, URL });
async function fire(name, event) {
  let done;
  listeners.get(name)({ ...event, waitUntil: promise => { done = promise; } });
  await done;
}
const requestId = "ff87a10c-92dc-4159-9fbe-73b3723af470";
const order = { kind: "request", siteId: 1, siteName: "Laurepressing", requestId, silent: false };
await fire("push", { data: { json: () => order } });
assert.equal(notifications[0].title, "Nouvelle commande boutique");
assert.equal(notifications[0].body, "Laurepressing");
assert.equal(notifications[0].silent, false);
await fire("notificationclick", { notification: { data: notifications[0].data, close() {} } });
assert.deepEqual(opened, [origin + "/boutique?site=1&demande=" + requestId]);
windows = [{ focused: true, visibilityState: "visible", postMessage: m => messages.push(m) }];
await fire("push", { data: { json: () => ({ ...order, kind: "test" }) } });
assert.equal(notifications[1].silent, true);
assert.equal(messages[0].type, "agency-push-test-shown");
windows = [];
await fire("push", { data: { json: () => ({ ...order, silent: true }) } });
assert.equal(notifications[2].silent, true);
await fire("push", { data: { json: () => ({ ...order, requestId: "https://outside.invalid" }) } });
assert.equal(notifications.length, 3);
console.log("Service worker · onglets absents, clic vers la commande, test, silence et premier plan vérifiés en simulation.");
