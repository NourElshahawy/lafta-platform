// A minimal XML tokenizer for the few XLSX parts the import reads (workbook, relationships, shared
// strings, one worksheet). No library (D-COST-001). Untrusted input:
//   - a DOCTYPE or ENTITY declaration is refused (no entity expansion: no XXE, no "billion laughs");
//   - only the five predefined entities and numeric character references are decoded;
//   - processing instructions and comments are skipped; CDATA is read as text.
import { AppError } from "@/server/kernel/errors";

export type XmlEvent =
  | { kind: "open"; name: string; attrs: Record<string, string>; selfClosing: boolean }
  | { kind: "close"; name: string }
  | { kind: "text"; text: string };

const bad = (why: string) => new AppError(400, "file_unreadable", `ملف Excel ده فيه جزء مش سليم (${why}). احفظه تاني كـ«Excel Workbook (.xlsx)» أو كـCSV.`);

const ENT: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: "\"", apos: "'" };

export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-z]{2,4});/g, (m, e: string) => {
    if (e[0] === "#") {
      const cp = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(cp) || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) throw bad("character reference");
      return String.fromCodePoint(cp);
    }
    const v = ENT[e];
    if (v === undefined) throw bad("entity");
    return v;
  });
}

/** Local name of a tag or attribute: «x:sheet» is «sheet». */
const local = (n: string) => { const i = n.indexOf(":"); return i === -1 ? n : n.slice(i + 1); };

export function* xmlEvents(xml: string): Generator<XmlEvent> {
  let i = 0;
  const n = xml.length;
  while (i < n) {
    const lt = xml.indexOf("<", i);
    if (lt === -1) { const t = xml.slice(i); if (t.trim()) yield { kind: "text", text: decodeEntities(t) }; return; }
    if (lt > i) yield { kind: "text", text: decodeEntities(xml.slice(i, lt)) };
    if (xml.startsWith("<!--", lt)) { const e = xml.indexOf("-->", lt + 4); if (e === -1) throw bad("comment"); i = e + 3; continue; }
    if (xml.startsWith("<![CDATA[", lt)) { const e = xml.indexOf("]]>", lt + 9); if (e === -1) throw bad("CDATA"); yield { kind: "text", text: xml.slice(lt + 9, e) }; i = e + 3; continue; }
    if (xml.startsWith("<!", lt)) throw bad("DOCTYPE"); // DOCTYPE / ENTITY: never expanded, refused
    if (xml.startsWith("<?", lt)) { const e = xml.indexOf("?>", lt + 2); if (e === -1) throw bad("declaration"); i = e + 2; continue; }
    const gt = xml.indexOf(">", lt + 1);
    if (gt === -1) throw bad("tag");
    const body = xml.slice(lt + 1, gt);
    i = gt + 1;
    if (body.startsWith("/")) { yield { kind: "close", name: local(body.slice(1).trim()) }; continue; }
    const selfClosing = body.endsWith("/");
    const inner = selfClosing ? body.slice(0, -1) : body;
    const m = /^([A-Za-z_][\w.:-]*)/.exec(inner);
    if (!m) throw bad("tag name");
    const attrs: Record<string, string> = {};
    const re = /([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let a: RegExpExecArray | null;
    while ((a = re.exec(inner.slice(m[1]!.length)))) attrs[local(a[1]!)] = decodeEntities(a[3] ?? a[4] ?? "");
    // A namespaced relationship id (r:id) is kept under its full name too.
    const re2 = /(r:id)\s*=\s*"([^"]*)"/.exec(inner);
    if (re2) attrs["r:id"] = re2[2]!;
    yield { kind: "open", name: local(m[1]!), attrs, selfClosing };
  }
}
