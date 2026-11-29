import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import { publicOrigin, publicPages } from "../../shared/public-seo";
import { registerPublicSeo } from "./public-seo";

test("public pages are readable in the HTTP response and only the official deployment is indexable", async t => {
  const app = express();
  const template = await readFile("client/index.html", "utf8");
  registerPublicSeo(app, async () => template);
  app.use((_req, res) => res.type("html").send(template));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const port = (server.address() as AddressInfo).port;
  const host = new URL(publicOrigin).hostname;
  function get(path: string, hostname = host, agent = "Googlebot") {
    return new Promise<{ status: number; body: string; type?: string; robots?: string }>((resolve, reject) => {
      request({ hostname: "127.0.0.1", port, path, headers: { Host: hostname, "User-Agent": agent } }, res => {
        let body = "";
        res.setEncoding("utf8").on("data", chunk => { body += chunk; });
        res.on("end", () => resolve({status: res.statusCode!, body, type: res.headers["content-type"], robots: String(res.headers["x-robots-tag"] ?? "")}));
      }).on("error", reject).end();
    });
  }
  const previous = process.env.NODE_ENV;
  t.after(() => { if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous; });
  process.env.NODE_ENV = "production";
  for (const [path, page] of Object.entries(publicPages)) {
    const result = await get(path + "?utm_source=test");
    assert.equal(result.status, 200);
    assert.equal(result.robots, "");
    assert.match(result.type!, /text\/html/);
    assert.equal((result.body.match(/<h1>/g) || []).length, 1);
    assert.ok(result.body.includes(page.fr[0]) && result.body.includes(page.fr[1]));
    assert.ok(result.body.includes('rel="canonical" href="' + publicOrigin + path + '"'));
    assert.doesNotMatch(result.body, /utm_source|<div id="root"><\/div>/);
    assert.equal(result.body, (await get(path, host, "Mozilla/5.0")).body);
  }
  const consulting = await get("/xpress-consulting/");
  assert.match(consulting.body, /57 leçons vidéo en 7 thèmes/);
  assert.match(consulting.body.replace(/\s/g, ""), /150000FCFA/);
  const sitemap = await get("/sitemap.xml");
  assert.match(sitemap.type!, /application\/xml/);
  assert.deepEqual([...sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]), Object.keys(publicPages).map(p => publicOrigin + p));
  const rules = await get("/robots.txt");
  assert.match(rules.type!, /text\/plain/);
  assert.ok(rules.body.includes("Sitemap: " + publicOrigin + "/sitemap.xml"));
  assert.doesNotMatch(rules.body, /Disallow: \/$/m);
  assert.doesNotMatch((await get("/auth")).body, /data-public-seo/);
  assert.doesNotMatch((await get("/", "superadmin.xpressclean.cm")).body, /data-public-seo/);
  for (const other of ["training-preview.replit.dev", "superadmin.xpressclean.cm"]) {
    assert.equal((await get("/", other)).robots, "noindex");
    assert.match((await get("/robots.txt", other)).body, /Disallow: \/$/m);
  }
  process.env.NODE_ENV = "development";
  assert.equal((await get("/")).robots, "noindex");
  assert.match((await get("/robots.txt")).body, /Disallow: \/$/m);
});
