"use client";

import { useRef, useState } from "react";
import { api, type ProductImage } from "@/lib/api";
import { Plus } from "../Icons";

export type Pending = { key: string; file: File; preview: string; position: number };
type Tile = ProductImage | Pending;

export function orderedMedia(images: ProductImage[], pending: Pending[]) {
  const tiles: Tile[] = [...images];
  for (const file of pending) tiles.splice(file.position, 0, file);
  return tiles;
}

export function pendingMedia(tiles: Tile[]) {
  return tiles.flatMap((tile, position) => "key" in tile ? [{ ...tile, position }] : []);
}

const MAX = 10;
const MAX_BYTES = 12 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

// Existing images are edited immediately (the product exists); new files wait until the product is saved.
export function ImageManager({ productId, images, onImages, pending, onPending, disabled, onBusy }: {
  productId?: string;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  images: ProductImage[];
  onImages: (i: ProductImage[]) => void;
  pending: Pending[];
  onPending: (p: Pending[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState("");
  const [over, setOver] = useState(false);

  const [drag, setDrag] = useState<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const tiles = orderedMedia(images, pending);
  const reset = () => { setDrag(null); setTarget(null); };

  const add = (files: FileList | File[]) => {
    if (disabled) return;
    setErr("");
    const next: Pending[] = [];
    for (const f of Array.from(files)) {
      if (!TYPES.includes(f.type)) { setErr(`${f.name}: only JPEG, PNG, WebP or GIF images are allowed`); continue; }
      if (f.size > MAX_BYTES) { setErr(`${f.name} is larger than 12 MB`); continue; }
      if (images.length + pending.length + next.length >= MAX) { setErr(`Maximum ${MAX} images`); break; }
      next.push({ position: tiles.length + next.length, key: `${f.name}-${f.size}-${Math.random()}`, file: f, preview: URL.createObjectURL(f) });
    }
    if (next.length) onPending([...pending, ...next]);
  };

  const guard = async (fn: () => Promise<void>) => { setErr(""); try { await fn(); } catch (e) { setErr((e as Error).message); } };

  const move = (from: number, to: number) => guard(async () => {
    if (disabled || from === to || to < 0 || to >= tiles.length) return;
    const next = [...tiles];
    next.splice(to, 0, ...next.splice(from, 1));
    const saved = next.filter((item): item is ProductImage => "id" in item);
    if (productId && saved.some((img, i) => img.id !== images[i].id)) {
      onBusy(true);
      try {
        await api("/products/" + productId + "/images/order", { method: "PUT", json: { ids: saved.map(x => x.id) } });
        onImages(saved.map((img, position) => ({ ...img, position })));
      } finally { onBusy(false); }
    }
    onPending(pendingMedia(next));
  });

  const remove = (tile: Tile) => guard(async () => {
    if ("id" in tile) {
      if (!productId || !confirm("Delete this image?")) return;
      onBusy(true);
      try {
        await api("/products/" + productId + "/images/" + tile.id, { method: "DELETE" });
        onImages(images.filter(x => x !== tile).map((x, position) => ({ ...x, position })));
      } finally { onBusy(false); }
    } else URL.revokeObjectURL(tile.preview);
    onPending(pendingMedia(tiles.filter(x => x !== tile)));
  });

  const saveAlt = (img: ProductImage, alt: string) => guard(async () => {
    if (!productId || alt === img.alt) return;
    await api(`/products/${productId}/images/${img.id}`, { method: "PATCH", json: { alt } });
    onImages(images.map((x) => (x.id === img.id ? { ...x, alt } : x)));
  });

  return (
    <div className="card">
      <h3>Media</h3>
      <p className="muted">Drag images to reorder them or use the arrows. The first image is the cover.</p>
      <div className="imgs">
        {tiles.map((tile, i) => {
          const saved = "id" in tile;
          return <div key={saved ? tile.id : tile.key} className={"imgtile" + (saved ? "" : " pending")}
            onDragOver={e => {
              if (drag === null || disabled) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              setTarget(i);
            }}
            onDrop={e => {
              e.preventDefault();
              if (drag !== null) void move(drag, i);
              reset();
            }}>
            <div className="thumb" draggable={!disabled && tiles.length > 1}
              style={{ cursor: !disabled && tiles.length > 1 ? "grab" : undefined,
                outline: target === i && drag !== i ? "3px solid currentColor" : undefined,
                opacity: drag === i ? 0.45 : undefined }}
              onDragStart={e => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("application/x-product-media", String(i));
                setDrag(i);
              }} onDragEnd={reset}>
              <img draggable={false} src={saved ? tile.thumbUrl : tile.preview} alt={saved ? tile.alt : tile.file.name} />
              {i === 0 && <span className="cover">Cover</span>}
            </div>
            {saved ? <input placeholder="Alt text" defaultValue={tile.alt} disabled={disabled}
              onBlur={e => saveAlt(tile, e.target.value)} /> : <small>Not saved yet</small>}
            <div className="tools">
              <button type="button" title="Move earlier" disabled={disabled || i === 0} onClick={() => move(i, i - 1)}>&larr;</button>
              <button type="button" title="Move later" disabled={disabled || i === tiles.length - 1} onClick={() => move(i, i + 1)}>&rarr;</button>
              <button type="button" title={saved ? "Delete" : "Remove"} disabled={disabled} onClick={() => remove(tile)}>&times;</button>
            </div>
          </div>;
        })}
        {images.length + pending.length < MAX && (
          <div
            className={`dropzone ${over ? "over" : ""}`}
            onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); if (drag === null && !disabled) setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); if (drag === null) add(e.dataTransfer.files); }}
          >
            <b><Plus />Add images</b>
            <span>or drop files here</span>
          </div>
        )}
      </div>
      <input ref={input} disabled={disabled} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
      {err && <div className="error">{err}</div>}
      <p className="muted">JPEG, PNG, WebP or GIF up to 12 MB, max {MAX}. Images are resized and converted to WebP. Save the product to upload new images and apply their positions.</p>
    </div>
  );
}
