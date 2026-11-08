import type { Tx, Ctx } from "./db";

export async function audit(
  tx: Tx,
  ctx: Pick<Ctx, "orgId" | "userId">,
  action: string,
  entityType: string,
  entityId: string | null,
  data: Record<string, unknown> = {},
): Promise<void> {
  await tx.query(
    `INSERT INTO audit_log (org_id, actor_user_id, action, entity_type, entity_id, data)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [ctx.orgId, ctx.userId, action, entityType, entityId, JSON.stringify(data)],
  );
}
