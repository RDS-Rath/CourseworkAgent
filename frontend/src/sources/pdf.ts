import { canRecognize, recognizePage } from "./ocr";

const MAX_TEXT_LENGTH = 1048576;
const MAX_OCR_PAGES = 50;
// Fewer letters and digits than this, such as a lone page number or stamp, suggests a scanned page.
const USEFUL_CHARS = 20;

function usefulChars(text: string): number {
  return text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
}

// Returns "" when no page has any text. Every page otherwise keeps its "Page N" label, in order.
export async function extractPdf(bytes: ArrayBuffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    // The CSP blocks WebAssembly, so scanned image formats use the JavaScript decoders.
    useWasm: false,
    wasmUrl: new URL(import.meta.env.DEV ? "/node_modules/pdfjs-dist/wasm/" : "/pdfjs-wasm/", location.href).href,
  });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    let readable = false;
    let length = 0;
    let attempts = 0;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      try {
        const { items } = await page.getTextContent();
        const native = items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
        let content = native;
        let note = "";
        if (usefulChars(native) < USEFUL_CHARS) {
          if (!canRecognize()) note = "OCR needs the Windows desktop app";
          else if (attempts >= MAX_OCR_PAGES) note = `OCR limit of ${MAX_OCR_PAGES} pages reached`;
          else {
            attempts++;
            try {
              const recognized = await recognizePage(page);
              if (usefulChars(recognized) > usefulChars(native)) content = "[OCR text, check against the original]\n" + recognized;
              else if (!native) note = "OCR found no text";
            } catch (err) {
              note = "OCR failed: " + (err instanceof Error ? err.message : String(err)).slice(0, 200);
            }
          }
        }
        readable ||= Boolean(content);
        if (note) content = (content ? content + "\n" : "") + (native ? `[OCR unavailable for this page. ${note}]` : `[Unreadable page. ${note}]`);
        pages.push("Page " + i + "\n" + content);
        length += pages[pages.length - 1].length;
        if (length > MAX_TEXT_LENGTH) throw RangeError("Text limit");
      } finally { page.cleanup(); }
    }
    return readable ? pages.join("\n\n") : "";
  } finally { await task.destroy(); }
}
