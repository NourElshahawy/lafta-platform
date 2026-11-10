import { orgRoute } from "@/server/kernel/http";
import { createCustomer, listCustomers } from "@/modules/catalog/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ customers: await listCustomers(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createCustomer(tx, ctx, body as never) }));
