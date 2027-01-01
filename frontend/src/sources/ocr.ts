import { invoke, isTauri } from "@tauri-apps/api/core";
import type { PDFPageProxy } from "pdfjs-dist";

const OCR_DPI = 200;
const MAX_SIDE = 2600;

export function canRecognize(): boolean {
  return isTauri();
}

// Renders one page and hands its grayscale pixels to the Windows recognizer. Nothing leaves this computer.
export async function recognizePage(page: PDFPageProxy): Promise<string> {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(OCR_DPI / 72, MAX_SIDE / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const width = Math.max(1, Math.floor(viewport.width));
  const height = Math.max(1, Math.floor(viewport.height));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    // The print intent keeps rendering going while the window is hidden.
    await page.render({ canvas, viewport, background: "#ffffff", intent: "print" }).promise;
    const context = canvas.getContext("2d");
    if (!context) throw Error("Canvas unavailable");
    const rgba = context.getImageData(0, 0, width, height).data;
    const gray = new Uint8Array(width * height);
    for (let i = 0; i < gray.length; i++) {
      gray[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
    }
    const text = await invoke<string>("ocr_page", gray, {
      headers: { "x-width": String(width), "x-height": String(height) },
    });
    return text.trim();
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
