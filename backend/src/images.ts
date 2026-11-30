import sharp from "sharp";
import convert from "heic-convert";

const ALLOWED = new Set(["jpeg", "png", "webp", "gif"]);

// Validate by decoding (not by trusting Content-Type or extension), strip metadata, normalise to WebP.
// SVG and anything else is rejected: it would be an XSS/SSRF surface for no benefit here.
// iPhone photos are HEIC/HEIF. sharp cannot decode HEVC, so convert those to JPEG first (pure JS/WASM, so no system libraries needed).
const isHeic = (b: Buffer) => b.length > 12 && b.toString("latin1", 4, 8) === "ftyp" && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)/.test(b.toString("latin1", 8, 12));
async function fromHeic(input: Buffer): Promise<Buffer> {
  try {
    return Buffer.from(await convert({ buffer: input, format: "JPEG", quality: 0.92 }));
  } catch {
    throw Object.assign(new Error("could not read this HEIC photo; try exporting it as JPEG"), { status: 400 });
  }
}

export async function processImage(raw: Buffer) {
  const input = isHeic(raw) ? await fromHeic(raw) : raw;
  let meta;
  try {
    meta = await sharp(input, { limitInputPixels: 50_000_000 }).metadata();
  } catch {
    throw Object.assign(new Error("not a valid image"), { status: 400 });
  }
  if (!meta.format || !ALLOWED.has(meta.format)) throw Object.assign(new Error("only JPEG, PNG, WebP or GIF images are allowed"), { status: 400 });

  const base = sharp(input, { limitInputPixels: 50_000_000 }).rotate(); // apply EXIF orientation, then metadata is dropped on output
  const full = await base.clone().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
  const thumb = await base.clone().resize({ width: 480, height: 480, fit: "cover" }).webp({ quality: 78 }).toBuffer();
  return { full: full.data, thumb, width: full.info.width, height: full.info.height };
}
