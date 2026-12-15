/**
 * Higgsfield API client (https://docs.higgsfield.ai).
 * Demo mode returns sample results after a few seconds so the whole flow can be tried without a key.
 */
import { env, useHiggsfield } from "./env";
import type { Job } from "./store";

const API = "https://api.higgsfield.ai";
const headers = () => ({ Authorization: `Key ${env.hfId}:${env.hfSecret}`, "Content-Type": "application/json", Accept: "application/json" });
const TERMINAL = ["completed", "failed", "nsfw", "canceled"];
export const isDone = (j?: Job) => !!j && TERMINAL.includes(j.status);

export async function submit(model: string, body: Record<string, unknown>, webhook?: string): Promise<Job> {
  if (!useHiggsfield) return { requestId: `demo-${model.includes("image") ? "image" : "video"}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, status: "queued", startedAt: Date.now() };
  const url = `${API}/${model}${webhook ? `?hf_webhook=${encodeURIComponent(webhook)}` : ""}`;
  const r = await fetch(url, { method: "POST", headers: headers(), body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`Higgsfield ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return { requestId: j.request_id, statusUrl: j.status_url, status: j.status || "queued", startedAt: Date.now() };
}

/** Returns the job's status and, when completed, the output URL (image or video). */
export async function check(job: Job): Promise<{ status: string; url?: string; error?: string }> {
  if (!useHiggsfield || job.requestId?.startsWith("demo-")) {
    const age = Date.now() - (job.startedAt || 0);
    if (age < 6000) return { status: "in_progress" };
    const isImage = job.requestId?.startsWith("demo-image");
    return { status: "completed", url: `${env.appUrl}/demo/${isImage ? "look.png" : "idle.mp4"}` };
  }
  const r = await fetch(job.statusUrl || `${API}/requests/${encodeURIComponent(job.requestId || "")}/status`, { headers: headers(), cache: "no-store" });
  if (!r.ok) return { status: job.status };
  const s = await r.json();
  return { status: s.status, url: s.video?.url || s.images?.[0]?.url || s.audio?.url || s.audios?.[0]?.url, error: s.error ? String(s.error).slice(0, 200) : undefined };
}
