/** Pulling ID pictures out of a PDF at full resolution, for the profile photo import. */

export type Picture = { blob: Blob; url: string; width: number; height: number };

/* ------------------------------------------------------------ PDF extraction */

/** Undoes PNG row prediction (Predictor 10–15), which some PDF writers apply before Flate. */
function unpredict(data: Uint8Array, colors: number, columns: number): Uint8Array {
  const bpp = colors;
  const rowLen = colors * columns;
  const rows = Math.floor(data.length / (rowLen + 1));
  const out = new Uint8Array(rows * rowLen);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowLen + 1)];
    const src = r * (rowLen + 1) + 1;
    const o = r * rowLen;
    for (let i = 0; i < rowLen; i++) {
      const raw = data[src + i];
      const left = i >= bpp ? out[o + i - bpp] : 0;
      const up = r > 0 ? out[o - rowLen + i] : 0;
      const upLeft = r > 0 && i >= bpp ? out[o - rowLen + i - bpp] : 0;
      let v = raw;
      if (type === 1) v = raw + left;
      else if (type === 2) v = raw + up;
      else if (type === 3) v = raw + ((left + up) >> 1);
      else if (type === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        v = raw + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
      }
      out[o + i] = v & 0xff;
    }
  }
  return out;
}

function pixelsToBlob(pixels: Uint8Array, width: number, height: number, colors: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(width, height);
  for (let i = 0, p = 0; i < width * height; i++, p += colors) {
    const [r, g, b] = colors === 1 ? [pixels[p], pixels[p], pixels[p]] : [pixels[p], pixels[p + 1], pixels[p + 2]];
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read a picture"))), "image/png")
  );
}

/**
 * The pictures embedded in a PDF, at the resolution they were saved with. A JPEG inside
 * the PDF comes out byte-for-byte; plain RGB/grey pixel images are decoded. A sheet of
 * twelve identical 1x1s is usually one picture placed twelve times, so it appears once.
 */
export async function picturesInPdf(bytes: Uint8Array): Promise<Picture[]> {
  const { PDFDocument, PDFName, PDFRawStream, PDFNumber, PDFArray, PDFDict } = await import("pdf-lib");
  const pako = await import("pako");
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const seen = new Set<string>();
  const found: Picture[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const dict = obj.dict;
    if (dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")) continue;
    const width = dict.lookup(PDFName.of("Width"), PDFNumber).asNumber();
    const height = dict.lookup(PDFName.of("Height"), PDFNumber).asNumber();
    if (Math.min(width, height) < 80) continue; // logos, icons
    const key = `${width}x${height}-${obj.contents.length}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const filterObj = dict.lookup(PDFName.of("Filter"));
    const filters =
      filterObj instanceof PDFArray
        ? filterObj.asArray().map((f) => String(f))
        : filterObj
          ? [String(filterObj)]
          : [];
    try {
      let data: Uint8Array = obj.contents;
      if (filters[0] === "/FlateDecode") {
        data = pako.inflate(data);
        filters.shift();
      }
      let blob: Blob | null = null;
      if (filters.length === 1 && filters[0] === "/DCTDecode") {
        blob = new Blob([new Uint8Array(data)], { type: "image/jpeg" });
      } else if (filters.length === 0) {
        const bpc = dict.lookup(PDFName.of("BitsPerComponent"), PDFNumber)?.asNumber() ?? 8;
        const cs = dict.lookup(PDFName.of("ColorSpace"));
        let colors = 0;
        if (cs === PDFName.of("DeviceRGB")) colors = 3;
        else if (cs === PDFName.of("DeviceGray")) colors = 1;
        else if (cs instanceof PDFArray && String(cs.get(0)) === "/ICCBased") {
          const icc = cs.lookup(1);
          const n = icc instanceof PDFRawStream ? icc.dict.lookup(PDFName.of("N"), PDFNumber)?.asNumber() : undefined;
          colors = n === 3 || n === 1 ? n : 0;
        }
        if (bpc === 8 && colors) {
          const parms = dict.lookup(PDFName.of("DecodeParms"));
          const predictor =
            parms instanceof PDFDict ? (parms.lookup(PDFName.of("Predictor"), PDFNumber)?.asNumber() ?? 1) : 1;
          const pixels = predictor >= 10 ? unpredict(data, colors, width) : data;
          if (pixels.length >= width * height * colors) blob = await pixelsToBlob(pixels, width, height, colors);
        }
      }
      if (blob) found.push({ blob, url: URL.createObjectURL(blob), width, height });
    } catch {
      // A picture in a format we can't decode is skipped; the page render below covers it.
    }
  }
  return found.sort((a, b) => b.width * b.height - a.width * a.height);
}

/** Fallback: each page drawn sharply (about 3000 px on its long side) to crop from. */
export async function pdfPagesAsPictures(bytes: Uint8Array): Promise<Picture[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  const out: Picture[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, 3); n++) {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 3000 / Math.max(base.width, base.height) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not draw the PDF"))), "image/jpeg", 0.95)
    );
    out.push({ blob, url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height });
  }
  return out;
}

