import assert from "node:assert/strict";
import { mkdtemp, readdir, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { isHostedFlyerAssetUrl, persistFlyerAsset, readStoredFlyer } from "./flyer-storage";
import { GET } from "../app/uploads/flyers/[filename]/route";

test("persistent flyers survive duplicate writes and the route returns identical bytes", async () => {
  const previous = process.env.CSN_FLYER_DIRECTORY;
  const dir = await mkdtemp(join(tmpdir(), "csn-flyers-"));
  process.env.CSN_FLYER_DIRECTORY = dir;
  try {
    const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: "blue" } }).webp().toBuffer();
    const url = await persistFlyerAsset("one.webp", image);
    assert.equal(url, await persistFlyerAsset("two.webp", image));
    const filename = url.split("/").pop()!;
    assert.deepEqual(await readdir(dir), [filename]);
    const response = await GET(new Request("https://example.com" + url), { params: Promise.resolve({ filename }) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/webp");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), image);
    assert.equal(await readStoredFlyer("../outside.webp"), null);
    await assert.rejects(persistFlyerAsset("invalid.webp", Buffer.from("invalid")), /WebP/);
    assert.equal(isHostedFlyerAssetUrl(new URL("https://vercel-storage.com.example/flyers/a.webp"), "example.com"), false);
    await unlink(join(dir, filename));
    assert.equal(await readStoredFlyer(filename), null);
  } finally {
    if (previous === undefined) delete process.env.CSN_FLYER_DIRECTORY;
    else process.env.CSN_FLYER_DIRECTORY = previous;
    await rmdir(dir);
  }
});
