import { orgRoute } from "@/server/kernel/http";
import { createRegister, listRegisters } from "@/modules/pos/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ registers: await listRegisters(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createRegister(tx, ctx, body as never) }));
