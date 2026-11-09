/**
 * Business activities: a starting list. Decision D-ORG-002 approves one primary
 * and many secondary activities per company; the final list itself is still an
 * open question, so this list can change without a database change.
 */
export const ACTIVITIES = {
  clinic: "عيادة", salon: "صالون تجميل", spa: "سبا", gym: "جيم", retail: "محل بيع", restaurant: "مطعم أو كافيه",
  education: "تعليم وتدريب", services: "خدمات", other: "نشاط تاني",
} as const;
export type Activity = keyof typeof ACTIVITIES;
