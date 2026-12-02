"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { pdfPagesAsPictures, picturesInPdf, type Picture } from "@/lib/pdfPictures";

/** Below this many pixels on the shorter side a photo may look blurry in Sprout. */
export const MIN_SHARP_SIDE = 1000;

type Rect = { x: number; y: number; w: number; h: number };

async function pictureFromImage(file: File): Promise<Picture> {
  const bitmap = await createImageBitmap(file);
  return { blob: file, url: URL.createObjectURL(file), width: bitmap.width, height: bitmap.height };
}

/* ------------------------------------------------------------------- dialog */

/**
 * Photo import: a JPG/PNG, or a PDF of ID pictures (the 1x1 / 2x2 sheets employees email).
 * From a PDF the embedded pictures are pulled out at full resolution to choose from; then
 * an optional crop. The whole uncropped JPEG is saved untouched; a crop is cut from the
 * full-resolution pixels. Nothing leaves the browser until Save.
 */
export function PhotoImportDialog({
  file,
  onCancel,
  onSave,
}: {
  file: File;
  onCancel: () => void;
  onSave: (blob: Blob, size: { width: number; height: number }) => void;
}) {
  const [pictures, setPictures] = useState<Picture[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Picture | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [square, setSquare] = useState(false);
  const [saving, setSaving] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const drag = useRef<{ mode: "move" | "resize"; startX: number; startY: number; start: Rect } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        let list: Picture[];
        if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          list = await picturesInPdf(bytes);
          if (list.length === 0) list = await pdfPagesAsPictures(bytes);
        } else {
          list = [await pictureFromImage(file)];
        }
        if (!alive) return;
        if (list.length === 0) throw new Error("No pictures were found in this file.");
        setPictures(list);
        if (list.length === 1) choose(list[0]);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "Could not read this file.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [file]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  function choose(p: Picture) {
    setChosen(p);
    setRect({ x: 0, y: 0, w: p.width, h: p.height });
  }

  const full = !!chosen && !!rect && rect.x === 0 && rect.y === 0 && rect.w === chosen.width && rect.h === chosen.height;

  // Dragging: pointer movement on screen, converted to the picture's own pixels.
  useEffect(() => {
    function onMove(e: PointerEvent) {
      const d = drag.current;
      const img = imgRef.current;
      if (!d || !img || !chosen) return;
      const scale = chosen.width / img.getBoundingClientRect().width;
      const dx = (e.clientX - d.startX) * scale;
      const dy = (e.clientY - d.startY) * scale;
      const s = d.start;
      if (d.mode === "move") {
        setRect({
          ...s,
          x: Math.round(Math.min(Math.max(0, s.x + dx), chosen.width - s.w)),
          y: Math.round(Math.min(Math.max(0, s.y + dy), chosen.height - s.h)),
        });
      } else {
        let w = Math.min(Math.max(60, s.w + dx), chosen.width - s.x);
        let h = Math.min(Math.max(60, s.h + dy), chosen.height - s.y);
        if (square) w = h = Math.min(w, h);
        setRect({ ...s, w: Math.round(w), h: Math.round(h) });
      }
    }
    const onUp = () => (drag.current = null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [chosen, square]);

  function startDrag(mode: "move" | "resize", e: React.PointerEvent) {
    if (!rect) return;
    e.preventDefault();
    e.stopPropagation();
    drag.current = { mode, startX: e.clientX, startY: e.clientY, start: rect };
  }

  function toggleSquare(on: boolean) {
    setSquare(on);
    if (on && chosen && rect) {
      const side = Math.min(rect.w, rect.h);
      setRect({ x: rect.x + Math.round((rect.w - side) / 2), y: rect.y + Math.round((rect.h - side) / 2), w: side, h: side });
    }
  }

  async function save() {
    if (!chosen || !rect) return;
    setSaving(true);
    try {
      if (full && chosen.blob.type === "image/jpeg") {
        onSave(chosen.blob, { width: chosen.width, height: chosen.height });
        return;
      }
      const bitmap = await createImageBitmap(chosen.blob);
      const canvas = document.createElement("canvas");
      canvas.width = rect.w;
      canvas.height = rect.h;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, rect.w, rect.h);
      ctx.drawImage(bitmap, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not crop the picture"))), "image/jpeg", 0.95)
      );
      onSave(blob, { width: rect.w, height: rect.h });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the picture.");
      setSaving(false);
    }
  }

  const lowRes = !!rect && Math.min(rect.w, rect.h) < MIN_SHARP_SIDE;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import profile picture"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <p className="font-premium text-sm font-bold text-ink">
              {chosen ? "Crop the picture (optional)" : "Choose the picture"}
            </p>
            <p className="truncate text-xs text-ink-muted">{file.name}</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg px-2 py-1 text-sm text-ink-muted hover:bg-background hover:text-ink"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto bg-background p-4">
          {error ? (
            <p className="py-10 text-center text-sm text-warn">{error}</p>
          ) : !pictures ? (
            <p className="py-10 text-center text-sm text-ink-muted">Reading the file…</p>
          ) : !chosen ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {pictures.map((p, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => choose(p)}
                  className="flex flex-col items-center gap-2 rounded-xl border border-border bg-surface p-3 transition-colors hover:border-accent"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                  <img src={p.url} alt="" className="h-36 w-full rounded-lg object-contain" />
                  <span className="text-xs text-ink-muted">
                    {p.width} × {p.height} px
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex justify-center">
              <div className="relative inline-block select-none overflow-hidden rounded-lg">
                {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                <img
                  ref={imgRef}
                  src={chosen.url}
                  alt=""
                  draggable={false}
                  className="block max-h-[55vh] w-auto max-w-full"
                />
                {rect && (
                  <div
                    onPointerDown={(e) => startDrag("move", e)}
                    className="absolute cursor-move border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]"
                    style={{
                      left: `${(rect.x / chosen.width) * 100}%`,
                      top: `${(rect.y / chosen.height) * 100}%`,
                      width: `${(rect.w / chosen.width) * 100}%`,
                      height: `${(rect.h / chosen.height) * 100}%`,
                    }}
                  >
                    <span
                      onPointerDown={(e) => startDrag("resize", e)}
                      className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-white bg-accent"
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {chosen && rect && !error && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
            <div className="flex flex-col gap-1">
              <span className={`text-xs ${lowRes ? "font-medium text-amber-600 dark:text-amber-400" : "text-ink-muted"}`}>
                {rect.w} × {rect.h} px{full ? " · whole picture, original quality" : " · cropped"}
                {lowRes && " · small — may look blurry in Sprout"}
              </span>
              <div className="flex items-center gap-3 text-xs text-ink-muted">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={square} onChange={(e) => toggleSquare(e.target.checked)} />
                  Keep square
                </label>
                {!full && (
                  <button type="button" onClick={() => choose(chosen)} className="text-accent hover:underline">
                    Reset crop
                  </button>
                )}
                {pictures && pictures.length > 1 && (
                  <button type="button" onClick={() => setChosen(null)} className="text-accent hover:underline">
                    Choose another
                  </button>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg border border-border px-3 py-1.5 text-sm text-ink-muted hover:bg-background hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void save()}
                className="rounded-lg bg-accent px-4 py-1.5 text-sm font-medium text-white shadow-sm hover:brightness-110 disabled:opacity-60"
              >
                {saving ? "Saving…" : "Save picture"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
