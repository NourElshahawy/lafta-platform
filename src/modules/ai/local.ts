// Free, local document reading (decision D-COST-001): no API key, no network.
//
// - A PDF with text inside is read with pdftotext (poppler-utils).
// - A photo, or a scanned PDF without text, is read with Tesseract OCR in
//   Arabic and English (tesseract-ocr + tesseract-ocr-ara), when installed.
// - The text then goes through fixed rules (invoice-parser.ts).
//
// Both tools are optional programs on the server. When none is installed the
// app still works: documents wait for a person to type their fields.
//
// Each tool runs as a separate process with a time limit, one CPU thread and
// a cap on its output, and the file is never executed or opened by the app.
import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppError } from "@/server/kernel/errors";
import type { AiProvider, DocumentMediaType, DocumentReading } from "./claude";
import { parseInvoiceText, PARSER_VERSION } from "./invoice-parser";

const TIMEOUT_MS = 60_000;
const MAX_OUTPUT = 2 * 1024 * 1024;
const MAX_PDF_PAGES = 5;
const MAX_SCANNED_PAGES = 2;

function run(bin: string, args: string[], timeout = TIMEOUT_MS): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, {
      timeout, maxBuffer: MAX_OUTPUT, windowsHide: true, encoding: "utf8",
      // Only what the tools need: no secrets from the app's environment.
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin", OMP_THREAD_LIMIT: "1", LANG: "C.UTF-8",
        ...(process.env.TESSDATA_PREFIX ? { TESSDATA_PREFIX: process.env.TESSDATA_PREFIX } : {}),
      } as unknown as NodeJS.ProcessEnv,
    }, (err: Error | null, stdout: string) => (err ? reject(err) : resolve(stdout)));
  });
}

export interface LocalTools { tesseract: { bin: string; version: string; langs: string } | null; pdftotext: string | null; pdftoppm: string | null }

async function findTools(env: NodeJS.ProcessEnv): Promise<LocalTools> {
  if (env.LAFTA_LOCAL_OCR === "off") return { tesseract: null, pdftotext: null, pdftoppm: null };
  const has = async (bin: string, args: string[]) => run(bin, args, 5000).then((o) => o, (e: { stdout?: string; stderr?: string; code?: unknown }) =>
    // pdftotext -v prints to stderr and may exit non-zero; it still exists.
    typeof e.code === "number" ? String(e.stderr ?? e.stdout ?? "") : null);
  const tbin = env.LAFTA_TESSERACT_BIN || "tesseract";
  let tesseract: LocalTools["tesseract"] = null;
  const v = await has(tbin, ["--version"]);
  if (v !== null) {
    const list = (await has(tbin, ["--list-langs"])) ?? "";
    const langs = ["ara", "eng"].filter((l) => new RegExp(`^${l}$`, "m").test(list));
    if (langs.length) tesseract = { bin: tbin, version: /tesseract\s+v?([\d.]+)/i.exec(v)?.[1] ?? "unknown", langs: langs.join("+") };
  }
  const pbin = env.LAFTA_PDFTOTEXT_BIN || "pdftotext";
  const pdftotext = (await has(pbin, ["-v"])) !== null ? pbin : null;
  const rbin = env.LAFTA_PDFTOPPM_BIN || "pdftoppm";
  const pdftoppm = (await has(rbin, ["-v"])) !== null ? rbin : null;
  return { tesseract, pdftotext, pdftoppm };
}

let cached: Promise<LocalTools> | null = null;
/** Which local tools this server has. Checked once per process. */
export function localTools(env: NodeJS.ProcessEnv = process.env): Promise<LocalTools> {
  if (env !== process.env) return findTools(env);
  return (cached ??= findTools(env));
}

/** The engine name stored with each reading; a new tool version or parser reads files again instead of reusing old results. */
export function engineName(t: LocalTools): string | null {
  if (!t.tesseract && !t.pdftotext) return null;
  const parts = [t.pdftotext ? "pdftext" : "", t.tesseract ? `tesseract-${t.tesseract.version}-${t.tesseract.langs}` : ""].filter(Boolean);
  return `local:${parts.join("+")}:${PARSER_VERSION}`;
}

async function inTemp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "lafta-ocr-"));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const fail = (e: unknown): never => {
  if (e instanceof AppError) throw e;
  const x = e as { killed?: boolean; signal?: string; code?: string };
  if (x.killed || x.signal === "SIGTERM") throw new AppError(422, "ocr_timeout", "reading the file took too long");
  if (x.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") throw new AppError(422, "ocr_unreadable", "the file has too much text");
  throw new AppError(422, "ocr_unreadable", "the file could not be read");
};

/** Plain text from the file, using whatever local tools exist. */
export async function extractText(t: LocalTools, file: Buffer, type: DocumentMediaType): Promise<string> {
  try {
    return await inTemp(async (dir) => {
      const ext = type === "application/pdf" ? "pdf" : type.split("/")[1]!;
      const input = join(dir, `in.${ext}`);
      await writeFile(input, file, { mode: 0o600 });
      const ocr = async (img: string) =>
        run(t.tesseract!.bin, [img, "stdout", "-l", t.tesseract!.langs, "--psm", "4"]);
      if (type !== "application/pdf") {
        if (!t.tesseract) throw new AppError(503, "ocr_unavailable", "no OCR engine is installed for photos");
        return await ocr(input);
      }
      if (t.pdftotext) {
        const text = await run(t.pdftotext, ["-layout", "-enc", "UTF-8", "-l", String(MAX_PDF_PAGES), input, "-"]);
        if (text.replace(/\s/g, "").length >= 20) return text;
      }
      // A scanned PDF: turn the first pages into pictures and read them.
      if (!t.tesseract || !t.pdftoppm) throw new AppError(503, "ocr_unavailable", "no OCR engine is installed for scanned PDFs");
      await run(t.pdftoppm, ["-r", "200", "-l", String(MAX_SCANNED_PAGES), "-png", input, join(dir, "page")]);
      const pages = (await readdir(dir)).filter((f) => f.startsWith("page") && f.endsWith(".png")).sort();
      const texts: string[] = [];
      for (const p of pages) texts.push(await ocr(join(dir, p)));
      return texts.join("\n");
    });
  } catch (e) {
    return fail(e);
  }
}

/** The local reader, or null when this server has no reading tools (people type the fields). */
export async function localProvider(env: NodeJS.ProcessEnv = process.env): Promise<AiProvider | null> {
  const t = await localTools(env);
  const model = engineName(t);
  if (!model) return null;
  return {
    model,
    async readDocument(file, type): Promise<DocumentReading> {
      const text = await extractText(t, file, type);
      return parseInvoiceText(text).reading;
    },
  };
}
