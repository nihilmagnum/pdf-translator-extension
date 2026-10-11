import { cpSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../node_modules/pdfjs-dist/", import.meta.url));
const target = fileURLToPath(new URL("../extension/vendor/pdfjs/", import.meta.url));

const files = {
  "build/pdf.min.mjs": "pdf.min.mjs",
  "build/pdf.worker.min.mjs": "pdf.worker.min.mjs",
  "web/pdf_viewer.mjs": "pdf_viewer.mjs",
  "web/pdf_viewer.css": "pdf_viewer.css",
  "web/images": "images",
  "cmaps": "cmaps",
  "standard_fonts": "standard_fonts",
  "wasm": "wasm",
  "iccs": "iccs",
  "LICENSE": "LICENSE",
};

rmSync(target, { recursive: true, force: true });
for (const [from, to] of Object.entries(files)) {
  cpSync(source + from, target + to, { recursive: true });
}
