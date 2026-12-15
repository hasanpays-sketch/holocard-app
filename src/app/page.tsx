export const dynamic = "force-dynamic";
import { redirect } from "next/navigation";
import { env } from "@/lib/env";

export default function Home() {
  if (env.marketingUrl) redirect(env.marketingUrl);
  redirect("/create");
}
