// Which document reader this server uses (decision D-COST-001).
//
// 1. The paid AI, only when the founder approved it (LAFTA_PAID_SERVICES=ai
//    and ANTHROPIC_API_KEY). Never used as a silent fallback.
// 2. Otherwise the free local reader (pdftotext / Tesseract + fixed rules).
// 3. Otherwise none: people type the fields next to the picture.
import { claudeProvider, paidAiApproved, type AiProvider } from "./claude";
import { localProvider } from "./local";

export async function documentReader(): Promise<AiProvider | null> {
  return claudeProvider() ?? (await localProvider());
}

export type ReaderKind = "paid" | "local" | "manual";

/** What the screens should say about reading. */
export async function readerKind(): Promise<ReaderKind> {
  if (paidAiApproved()) return "paid";
  return (await localProvider()) ? "local" : "manual";
}

/** The paid AI for writing notes, when approved; null means notes are written locally. */
export function paidNoteWriter(): AiProvider | null {
  return claudeProvider();
}
