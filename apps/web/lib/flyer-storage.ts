import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { isFixtureMode } from "./data-mode";

export type FlyerStorageDriver = "database" | "persistent" | "local";

const isProduction = process.env.NODE_ENV === "production";

function getFlyerStorageDriver(): FlyerStorageDriver {
  if (process.env.CSN_FLYER_DIRECTORY?.trim()) return "persistent";
  return isFixtureMode() ? "local" : "database";
}

export function isHostedFlyerAssetUrl(url: URL, appHost: string) {
  if (url.host === appHost && url.pathname.startsWith("/uploads/flyers/")) {
    return true;
  }

  return (
    url.protocol === "https:" &&
    url.hostname.endsWith(".public.blob.vercel-storage.com") &&
    url.pathname.includes("/flyers/") &&
    url.pathname.toLowerCase().endsWith(".webp")
  );
}

function flyerDirectory() {
  const directory = process.env.CSN_FLYER_DIRECTORY?.trim();
  if (!directory || !path.isAbsolute(directory) || path.resolve(directory) === path.parse(directory).root) {
    throw new Error("Configure a dedicated absolute flyer directory outside the deployed build.");
  }
  return directory;
}

function requireWebP(bytes: Buffer) {
  if (bytes.length > 10 * 1024 * 1024 || bytes.length < 16 ||
      bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP") {
    throw new Error("Expected a WebP flyer under 10 MiB.");
  }
}

export async function readStoredFlyer(filename: string) {
  if (!/^[a-f0-9]{64}\.webp$/.test(filename)) return null;
  const driver = getFlyerStorageDriver();
  if (driver === "local") return null;
  try {
    const bytes = driver === "persistent"
      ? await readFile(path.join(flyerDirectory(), filename))
      : (await (await import("./db")).db.flyerAsset.findUnique({
          where: { hash: filename.slice(0, 64) }, select: { content: true },
        }))?.content;
    if (!bytes) return null;
    requireWebP(bytes);
    if (createHash("sha256").update(bytes).digest("hex") + ".webp" !== filename) {
      throw new Error("Stored flyer content changed.");
    }
    return bytes;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function persistFlyerAsset(finalName: string, normalizedBytes: Buffer) {
  const driver = getFlyerStorageDriver();

  if (driver === "persistent") {
    requireWebP(normalizedBytes);
    const directory = flyerDirectory();
    const filename = createHash("sha256").update(normalizedBytes).digest("hex") + ".webp";
    await mkdir(directory, { recursive: true, mode: 0o700 });
    try {
      await writeFile(path.join(directory, filename), normalizedBytes, { flag: "wx", mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const saved = await readStoredFlyer(filename);
    if (!saved?.equals(normalizedBytes)) throw new Error("Flyer verification failed.");
    return `/uploads/flyers/${filename}`;
  }

  if (driver === "database") {
    requireWebP(normalizedBytes);
    const hash = createHash("sha256").update(normalizedBytes).digest("hex");
    const { db } = await import("./db");
    await db.flyerAsset.createMany({ data: [{ hash, content: normalizedBytes }], skipDuplicates: true });
    const saved = await readStoredFlyer(hash + ".webp");
    if (!saved?.equals(normalizedBytes)) throw new Error("Flyer verification failed.");
    return `/uploads/flyers/${hash}.webp`;
  }

  if (isProduction) {
    throw new Error("Flyer uploads require configured production storage.");
  }

  const uploadDirectory = path.join(process.cwd(), "public", "uploads", "flyers");
  await mkdir(uploadDirectory, { recursive: true });
  await writeFile(path.join(uploadDirectory, finalName), normalizedBytes);

  return `/uploads/flyers/${finalName}`;
}
