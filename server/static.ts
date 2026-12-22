import { versionedAsset } from "../shared/versioned-asset";
import express, { type Express } from "express";
import fs from "fs";
import path from "path";

import { registerPublicSeo } from "./lib/public-seo";

export function serveStatic(app: Express, distPath = path.resolve(__dirname, "public")) {
  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`,
    );
  }

  const template = fs.readFileSync(path.join(distPath, "index.html"), "utf8");
  registerPublicSeo(app, async () => template);
  const assets = path.join(distPath, "assets");
  const files = new Set(fs.existsSync(assets) ? fs.readdirSync(assets) : []);
  app.get("/assets/:file", (req, res, next) => {
    const name = req.params.file;
    if (!versionedAsset.test(name) || !files.has(name)) return next();
    const variants = [
      ...(files.has(name + ".br") ? ["br"] : []),
      ...(files.has(name + ".gz") ? ["gzip"] : []),
      "identity",
    ];
    res.vary("Accept-Encoding");
    const encoding = req.acceptsEncodings(...variants);
    if (!encoding) return res.sendStatus(406);
    const suffix = encoding === "br" ? ".br" : encoding === "gzip" ? ".gz" : "";
    if (suffix) res.set("Content-Encoding", encoding);
    res.type(path.extname(name));
    res.sendFile(path.join(assets, name + suffix), { immutable: true, maxAge: "1y" });
  });
  app.use(express.static(distPath));

  // fall through to index.html if the file doesn't exist
  app.use("/{*path}", (_req, res) => {
    res.sendFile(path.resolve(distPath, "index.html"));
  });
}
