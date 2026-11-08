import { orgRoute } from "@/server/kernel/http";
import { createCustomer, listCustomers } from "@/modules/catalog/service";

export const GET = orgRoute(async ({ tx }) => ({ customers: await listCustomers(tx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createCustomer(tx, ctx, body as never) }));
