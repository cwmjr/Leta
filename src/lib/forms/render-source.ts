// Browser-only: turns an uploaded blank form (PDF or image) into page images, and reads the
// fillable fields out of a PDF that has them. Import this from client components only.

import { widgetsFromAnnotations, type PdfAnnotation, type PdfWidget } from "./acroform";

export const RENDER_DPI = 150;
export const MAX_PAGES = 50;

export type RenderedPage = { blob: Blob; width: number; height: number; ext: "png" | "jpg" };
export type RenderedSource = {
  kind: "pdf" | "image";
  pages: RenderedPage[];
  widgets: PdfWidget[];
};

type PdfJs = typeof import("pdfjs-dist");
let pdfjsPromise: Promise<PdfJs> | null = null;

/**
 * Loads pdf.js on first use (it is large) and starts its worker. The worker is served from
 * public/pdfjs/<version>/ (copied by scripts/copy-pdfjs-assets.mjs) rather than bundled, because
 * pdfjs-dist is a server-external package and the bundler can't resolve it for server rendering.
 */
function loadPdfjs(): Promise<PdfJs> {
  pdfjsPromise ??= import("pdfjs-dist").then((pdfjs) => {
    if (!pdfjs.GlobalWorkerOptions.workerPort) {
      pdfjs.GlobalWorkerOptions.workerPort = new Worker(`/pdfjs/${pdfjs.version}/pdf.worker.min.mjs`, { type: "module" });
    }
    return pdfjs;
  });
  return pdfjsPromise;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't encode the page image."))), "image/png"),
  );
}

async function imageSize(file: Blob): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

export async function renderSource(
  file: File,
  onProgress?: (message: string) => void,
): Promise<RenderedSource> {
  if (file.type === "image/png" || file.type === "image/jpeg") {
    const size = await imageSize(file);
    return { kind: "image", pages: [{ blob: file, ...size, ext: file.type === "image/png" ? "png" : "jpg" }], widgets: [] };
  }
  if (file.type !== "application/pdf") throw new Error("Upload a PDF, PNG or JPEG.");

  onProgress?.("Opening the PDF…");
  const pdfjs = await loadPdfjs();
  const assets = `/pdfjs/${pdfjs.version}`;
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    wasmUrl: `${assets}/wasm/`,
    standardFontDataUrl: `${assets}/standard_fonts/`,
    cMapUrl: `${assets}/cmaps/`,
    iccUrl: `${assets}/iccs/`,
  });
  const doc = await loadingTask.promise;

  try {
    if (doc.numPages > MAX_PAGES) throw new Error(`Forms can have at most ${MAX_PAGES} pages; this one has ${doc.numPages}.`);
    const pages: RenderedPage[] = [];
    const widgets: PdfWidget[] = [];
    const scale = RENDER_DPI / 72;

    for (let n = 1; n <= doc.numPages; n++) {
      onProgress?.(`Rendering page ${n} of ${doc.numPages}…`);
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser can't draw the PDF.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      pages.push({ blob: await canvasToBlob(canvas), width: canvas.width, height: canvas.height, ext: "png" });

      // Fillable fields: convert each widget's PDF rectangle into fractions of the page.
      const annotations = (await page.getAnnotations({ intent: "display" })) as PdfAnnotation[];
      widgets.push(...widgetsFromAnnotations(annotations, n, page.getViewport({ scale: 1 }), pdfjs.AnnotationType.WIDGET));
      page.cleanup();
    }
    return { kind: "pdf", pages, widgets };
  } finally {
    await loadingTask.destroy();
  }
}
