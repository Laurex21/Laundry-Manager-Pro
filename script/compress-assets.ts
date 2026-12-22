import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { brotliCompress, constants, gzip } from "node:zlib";
import { promisify } from "node:util";
import { versionedAsset } from "../shared/versioned-asset";

const brotli = promisify(brotliCompress);
const deflate = promisify(gzip);

// Run once after Vite has emptied and rebuilt the assets directory, never on a request.
export async function compressAssets(dir: string) {
  for (const file of await readdir(dir)) {
    if (!versionedAsset.test(file)) continue;
    const path = join(dir, file);
    const data = await readFile(path);
    if (data.length < 1024) continue;
    const [br, gz] = await Promise.all([
      brotli(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }),
      deflate(data, { level: 6 }),
    ]);
    if (br.length < data.length) await writeFile(path + ".br", br);
    if (gz.length < data.length) await writeFile(path + ".gz", gz);
  }
}
