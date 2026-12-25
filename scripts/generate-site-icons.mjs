import { writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const publicDir = resolve(dirname(fileURLToPath(import.meta.url)), "../apps/web/public");
const mark = resolve(publicDir, "csn-brand-mark.png");
const brand = await sharp(resolve(publicDir, "card-show-nation-brand-v2.png")).trim().png().toBuffer();
for (const [filename, size] of [["apple-touch-icon.png", 180], ["icon-192.png", 192]]) {
  await sharp(mark).trim().resize(size, size, { fit: "contain", background: "#ffffff" }).flatten({ background: "#ffffff" }).png().toFile(resolve(publicDir, filename));
}
const icon = await sharp(mark).trim().resize(32, 32, { fit: "contain", background: "#ffffff" }).flatten({ background: "#ffffff" }).png().toBuffer();
const header = Buffer.alloc(22);
header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4);
header[6] = 32; header[7] = 32;
header.writeUInt16LE(1, 10); header.writeUInt16LE(32, 12);
header.writeUInt32LE(icon.length, 14); header.writeUInt32LE(22, 18);
await writeFile(resolve(publicDir, "favicon.ico"), Buffer.concat([header, icon]));
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <rect width="1200" height="630" fill="#f8fafc"/>
  <rect width="1200" height="12" fill="#0284c7"/>
  <image href="data:image/png;base64,${brand.toString("base64")}" x="160" y="110" width="880" height="300"/>
  <text x="600" y="480" text-anchor="middle" font-family="sans-serif" font-size="38" font-weight="600" fill="#0f172a">Find upcoming card shows</text>
  <text x="600" y="540" text-anchor="middle" font-family="sans-serif" font-size="26" fill="#475569">Sports cards · Pokemon · TCG</text>
</svg>`;
await sharp(Buffer.from(svg)).png().toFile(resolve(publicDir, "social-card.png"));
console.log("Generated branded social image, favicon, and touch icons from existing brand assets.");
