import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { notFound } from "@/server/kernel/errors";
import { answerInspection, completeInspection, listInspections } from "@/modules/operations/service";

type P = { orgId: string; inspectionId: string };

export const GET = orgRoute<P>(async ({ tx, ctx, params }) => {
  const inspection = (await listInspections(tx, ctx, { id: params.inspectionId }))[0];
  if (!inspection) throw notFound("inspection");
  return { inspection };
});

const input = z.object({ answers: z.array(z.unknown()).default([]), complete: z.boolean().default(false), incompleteReason: z.string().optional() });

/** Saves answers, and with complete: true closes the inspection. */
export const POST = orgRoute<P>(async ({ tx, ctx, params, body }) => {
  const d = input.parse(body);
  if (d.answers.length) await answerInspection(tx, ctx, params.inspectionId, d.answers as never);
  if (!d.complete) return { ok: true };
  return completeInspection(tx, ctx, params.inspectionId, { incompleteReason: d.incompleteReason });
});
