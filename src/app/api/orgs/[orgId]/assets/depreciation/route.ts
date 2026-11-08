import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { runDepreciation } from "@/modules/assets/service";

export const POST = orgRoute(async ({ tx, ctx, body }) => runDepreciation(tx, ctx, z.object({ period: z.string() }).parse(body).period));
