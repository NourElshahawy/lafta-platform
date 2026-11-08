import { redirect } from "next/navigation";
import { currentUser } from "@/server/kernel/http";

export const dynamic = "force-dynamic";

export default async function Home() {
  redirect((await currentUser()) ? "/app" : "/login");
}
