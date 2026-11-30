import { Router, raw } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "../db.js";
import { processImage } from "../images.js";
import { imageUrls, removeFiles, saveFile } from "../storage.js";

// Customer Celebration Gallery: staff upload and pick the photos by hand; only published ones appear on the storefront.
export const galleryRouter = Router();
const bad = (msg: string, status = 400) => Object.assign(new Error(msg), { status });

const input = z.object({
  image: z.string().regex(/^\/uploads\/gallery-[\w-]+\.webp$/, "Upload a picture first"),
  width: z.number().int().min(0).max(20000).default(0),
  height: z.number().int().min(0).max(20000).default(0),
  caption: z.string().trim().max(300).default(""),
  name: z.string().trim().max(100).default(""),
  place: z.string().trim().max(100).default(""),
  year: z.number().int().min(2000).max(2100).nullable().default(null),
  productHandle: z.string().trim().max(200).default(""),
  published: z.boolean().default(true),
});
const edit = input.omit({ image: true, width: true, height: true });

// same pipeline as product images: re-encoded to WebP, EXIF (GPS, camera) stripped
galleryRouter.post("/images", raw({ type: () => true, limit: "15mb" }), async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw bad("empty upload");
  const out = await processImage(req.body);
  const id = `gallery-${randomUUID()}`;
  await saveFile(`${id}.webp`, out.full);
  await saveFile(`${id}-thumb.webp`, out.thumb);
  res.status(201).json({ ...imageUrls(id), width: out.width, height: out.height });
});

galleryRouter.get("/photos", async (_req, res) => {
  res.json(await prisma.celebrationPhoto.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }] }));
});

galleryRouter.post("/photos", async (req, res) => {
  const d = input.parse(req.body);
  const top = await prisma.celebrationPhoto.aggregate({ _min: { sortOrder: true } });
  const photo = await prisma.celebrationPhoto.create({ data: { ...d, thumb: d.image.replace(/\.webp$/, "-thumb.webp"), sortOrder: (top._min.sortOrder ?? 0) - 1 } }); // new photos go first
  res.status(201).json(photo);
});

galleryRouter.put("/photos/order", async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.string()).max(1000) }).parse(req.body);
  await prisma.$transaction(ids.map((id, i) => prisma.celebrationPhoto.update({ where: { id }, data: { sortOrder: i } })));
  res.json({ ok: true });
});

galleryRouter.put("/photos/:id", async (req, res) => {
  const d = edit.parse(req.body);
  const hit = await prisma.celebrationPhoto.findUnique({ where: { id: req.params.id } });
  if (!hit) throw bad("not found", 404);
  res.json(await prisma.celebrationPhoto.update({ where: { id: hit.id }, data: d }));
});

galleryRouter.delete("/photos/:id", async (req, res) => {
  const hit = await prisma.celebrationPhoto.findUnique({ where: { id: req.params.id } });
  if (!hit) throw bad("not found", 404);
  await prisma.celebrationPhoto.delete({ where: { id: hit.id } });
  await removeFiles([hit.image, hit.thumb].map((u) => u.replace("/uploads/", "")).filter(Boolean)).catch(() => {});
  res.json({ ok: true });
});

export const publicGallery = async () =>
  prisma.celebrationPhoto.findMany({ where: { published: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }], select: { id: true, image: true, thumb: true, width: true, height: true, caption: true, name: true, place: true, year: true, productHandle: true } });
