"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase, supabaseReady } from "@/lib/supabaseClient";
import { MIN_SHARP_SIDE, PhotoImportDialog } from "@/components/PhotoImport";

const BUCKET = "files";
/** Longest side of the stored picture. Kept small: it is shown at avatar size, and every
 *  view downloads it, which counts against the Supabase plan. */
const MAX_SIDE = 400;
/** The original-quality copy sits next to the small one: "…-123.jpg" → "…-123-hd.jpg". */
export const hdPathOf = (path: string) => path.replace(/\.jpg$/, "-hd.jpg");

/** Resizes a picture to fit maxSide (never enlarging) and re-encodes it as JPEG. */
async function shrink(
  file: Blob,
  maxSide = MAX_SIDE,
  quality = 0.85,
): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not read the picture"))),
      "image/jpeg",
      quality,
    ),
  );
}

/**
 * The picture at its original resolution, for the preview and the download (e.g. for
 * Sprout). A JPEG is kept byte-for-byte as uploaded; any other format becomes a JPEG of
 * the same pixel size, on white so transparent areas don't turn black.
 */
async function original(file: Blob): Promise<Blob> {
  if (file.type === "image/jpeg") return file;
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not read the picture"))),
      "image/jpeg",
      0.95,
    ),
  );
}

/** Signed links already fetched this session, so a list re-render asks Supabase once per photo. */
const signedUrls = new Map<string, Promise<string | null>>();
function signedUrlFor(path: string): Promise<string | null> {
  let url = signedUrls.get(path);
  if (!url) {
    url = supabase.storage
      .from(BUCKET)
      .createSignedUrl(path, 60 * 60)
      .then(({ data }) => data?.signedUrl ?? null);
    signedUrls.set(path, url);
  }
  return url;
}

/** A small round picture for lists: the photo when there is one, otherwise initials. */
export function EmployeeAvatar({
  path,
  name,
  size = 40,
}: {
  path?: string;
  name: string;
  size?: number;
}) {
  const [url, setUrl] = useState<{ path: string; url: string | null } | null>(
    null,
  );
  useEffect(() => {
    if (!path || !supabaseReady) return;
    let alive = true;
    void signedUrlFor(path).then((u) => {
      if (alive) setUrl({ path, url: u });
    });
    return () => {
      alive = false;
    };
  }, [path]);
  const shown = path && url?.path === path ? url.url : null;
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-background text-xs font-semibold text-ink-muted"
      style={{ width: size, height: size }}
    >
      {shown ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed Supabase URL, not a static asset
        <img
          src={shown}
          alt=""
          className="h-full w-full rounded-full object-cover"
        />
      ) : (
        initials || "?"
      )}
    </span>
  );
}

/**
 * The employee's profile picture: click or drag a photo onto it to set it (Edit mode),
 * stored in Supabase Storage with only its path on the employee record.
 */
export function ProfilePhoto({
  path,
  name,
  employeeId,
  editable,
  onChange,
  onError,
}: {
  path?: string;
  name: string;
  employeeId: string;
  editable: boolean;
  onChange: (path: string | undefined) => void;
  onError: (message: string) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  /** A picture or PDF chosen for import, waiting in the pick-and-crop dialog. */
  const [importFile, setImportFile] = useState<File | null>(null);

  function startImport(file: File) {
    const ok = file.type.startsWith("image/") || file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!ok) {
      onError("Please choose a picture (JPG or PNG) or a PDF of ID pictures.");
      return;
    }
    setImportFile(file);
  }
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    if (!path || !supabaseReady) return;
    supabase.storage
      .from(BUCKET)
      .createSignedUrl(path, 60 * 60)
      .then(({ data }) => {
        if (alive) setUrl(data?.signedUrl ?? null);
      });
    return () => {
      alive = false;
    };
  }, [path]);

  async function upload(file: Blob) {
    setBusy(true);
    try {
      const [blob, hd] = await Promise.all([shrink(file), original(file)]);
      const next = `profile-photos/${employeeId}-${Date.now()}.jpg`;
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(next, blob, { contentType: "image/jpeg" });
      if (error) throw error;
      const hdUpload = await supabase.storage
        .from(BUCKET)
        .upload(hdPathOf(next), hd, { contentType: "image/jpeg" });
      if (hdUpload.error) throw hdUpload.error;
      if (path)
        void supabase.storage.from(BUCKET).remove([path, hdPathOf(path)]);
      setUrl(URL.createObjectURL(blob));
      onChange(next);
    } catch (err) {
      onError(
        `Could not upload the picture: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    } finally {
      setBusy(false);
    }
  }

  function removePhoto() {
    if (path) void supabase.storage.from(BUCKET).remove([path, hdPathOf(path)]);
    setUrl(null);
    onChange(undefined);
  }

  /** Opens the viewer straight away with the small picture, then swaps in the HD copy. */
  async function openPreview() {
    if (!path) return;
    setSize(null);
    setPreview(url);
    const hd = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(hdPathOf(path), 60 * 60);
    if (hd.data?.signedUrl) setPreview(hd.data.signedUrl);
  }

  async function download() {
    if (!path) return;
    const fileName = `${name} - Profile Picture.jpg`;
    let link = (
      await supabase.storage
        .from(BUCKET)
        .createSignedUrl(hdPathOf(path), 60, { download: fileName })
    ).data?.signedUrl;
    if (!link)
      link = (
        await supabase.storage
          .from(BUCKET)
          .createSignedUrl(path, 60, { download: fileName })
      ).data?.signedUrl;
    if (!link) {
      onError("Could not download the picture.");
      return;
    }
    const a = document.createElement("a");
    a.href = link;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPreview(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview]);

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const shown = path ? url : null;

  return (
    <div className="flex flex-col items-center gap-1.5">
      <button
        type="button"
        disabled={busy || (!editable && !path)}
        onClick={() => (editable ? input.current?.click() : void openPreview())}
        onDragOver={(e) => {
          if (!editable) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (editable && file) startImport(file);
        }}
        title={
          editable
            ? "Click or drop a photo or a PDF of ID pictures here"
            : path
              ? "Click to view"
              : "Click Edit to add a photo"
        }
        className={`relative flex h-28 w-28 items-center justify-center overflow-hidden rounded-full border-2 bg-background text-2xl font-semibold text-ink-muted transition-colors ${
          dragging ? "border-accent" : "border-dashed border-border"
        } ${editable || path ? "cursor-pointer hover:border-accent" : "cursor-default"}`}
      >
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed Supabase URL, not a static asset
          <img
            src={shown}
            alt={`${name} profile picture`}
            className="h-full w-full object-cover"
          />
        ) : (
          <span>{initials || "?"}</span>
        )}
        {busy && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-xs text-white">
            Uploading…
          </span>
        )}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) startImport(file);
        }}
      />
      {importFile && (
        <PhotoImportDialog
          file={importFile}
          onCancel={() => setImportFile(null)}
          onSave={(blob, { width, height }) => {
            setImportFile(null);
            if (Math.min(width, height) < MIN_SHARP_SIDE) {
              onError(
                `Saved, but this picture is only ${width} × ${height} px and may look blurry in Sprout. Use the original file if you can.`
              );
            }
            void upload(blob);
          }}
        />
      )}
      {editable ? (
        <span className="text-center text-[11px] leading-tight text-ink-muted">
          Click or drag a photo or PDF
          {path && (
            <>
              {" · "}
              <button
                type="button"
                onClick={removePhoto}
                className="text-warn hover:underline"
              >
                Remove
              </button>
            </>
          )}
        </span>
      ) : (
        <span className="text-[11px] text-ink-muted">
          {path ? "Click to view" : "Profile Picture"}
        </span>
      )}

      {/* Portaled to <body>: a transformed parent would otherwise pin this "fixed" overlay
          inside the page, so it opened below the fold instead of over the screen. */}
      {preview &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${name} profile picture`}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={() => setPreview(null)}
          >
            <div
              className="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                <span className="font-premium truncate text-sm font-bold text-ink">
                  {name}
                </span>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="rounded-lg px-2 py-1 text-sm text-ink-muted hover:bg-background hover:text-ink"
                  aria-label="Close"
                >
                  ✕
                </button>
              </div>
              <div className="flex min-h-0 flex-1 items-center justify-center bg-background p-4">
                {/* Shown scaled down to fit; the file itself keeps its full resolution. */}
                {/* eslint-disable-next-line @next/next/no-img-element -- signed Supabase URL */}
                <img
                  src={preview}
                  alt={`${name} profile picture`}
                  onLoad={(e) =>
                    setSize({
                      w: e.currentTarget.naturalWidth,
                      h: e.currentTarget.naturalHeight,
                    })
                  }
                  className="max-h-[60vh] w-auto max-w-full rounded-xl object-contain shadow-lg"
                />
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
                <span className="text-xs text-ink-muted">
                  {size
                    ? `${size.w} × ${size.h} px · original quality`
                    : "Loading HD…"}
                </span>
                <button
                  type="button"
                  onClick={() => void download()}
                  className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:brightness-110"
                >
                  Download HD
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
