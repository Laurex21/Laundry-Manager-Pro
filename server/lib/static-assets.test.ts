import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { compressAssets } from "../../script/compress-assets";
import { serveStatic } from "../static";

test("content negotiation, cache isolation and compatibility for versioned assets", async () => {
  const folder = await mkdtemp(join(tmpdir(), "xpress-assets-"));
  const assets = join(folder,"assets");
  const app = express();
  const source = "/* compiled styles and code */\n".repeat(500);
  const name = "index-CrVDDHzb.js";
  await mkdir(assets);
  for (const file of [name, "site-1_23B-ss.css", "unversioned.js"]) await writeFile(join(assets,file),source);
  for (const file of ["index.html","sw.js","build-manifest.json"]) await writeFile(join(folder,file),source);
  await compressAssets(assets);
  await assert.rejects(readFile(join(assets,"unversioned.js.gz")), {code:"ENOENT"});
  app.get("/api/orders", (_, res) => res.json([]));
  serveStatic(app,folder);
  const server = app.listen(0,"127.0.0.1");
  try {
    await once(server,"listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const read = (path:string, encoding:string) => fetch("http://127.0.0.1:" + address.port + path, {
      headers: {"accept-encoding": encoding},
    });
    for (const [accept, expected] of [["br, gzip","br"],["gzip","gzip"],["br;q=0,gzip","gzip"],["identity",null]] as const) {
      const res = await read("/assets/"+name, accept);
      assert.equal(res.status,200);
      assert.equal(res.headers.get("content-encoding"),expected);
      assert.match(res.headers.get("content-type")!,/javascript/);
      assert.match(res.headers.get("cache-control")!,/immutable/);
      assert.match(res.headers.get("vary")!,/Accept-Encoding/i);
      if (expected) assert.ok(Number(res.headers.get("content-length")) < source.length);
      assert.equal(await res.text(),source);
    }
    const css = await read("/assets/site-1_23B-ss.css","br");
    assert.match(css.headers.get("content-type")!,/text\/css/);
    assert.equal(await css.text(),source);
    for (const file of ["index.html","orders","sw.js","build-manifest.json","assets/unversioned.js","api/orders"]) {
      const res = await read("/"+file,"br,gzip");
      assert.ok(!res.headers.get("cache-control")?.includes("immutable"));
      assert.equal(res.headers.get("content-encoding"), null);
      await res.text();
    }
  } finally {
    server.close();
    await rm(folder,{ recursive:true, force:true });
  }
});
