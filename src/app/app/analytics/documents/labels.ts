import type { DocStatus } from "@/modules/ai/documents";

export const STATUS_AR: Record<DocStatus, string> = {
  uploaded: "مستني المراجعة", processing: "بيتقرا دلوقتي", read: "مستني مراجعتك", failed: "محتاج تكتب بياناته", posted: "اتسجّل", discarded: "اتشال",
};
