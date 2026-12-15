/**
 * File storage: Supabase Storage (public bucket "media", random paths) in production,
 * a local folder in demo mode. Browsers upload directly with a signed URL.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { env, useSupabase } from "./env";
import { DATA_DIR, supabase } from "./store";

const BUCKET = "media";
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "audio/wav": "wav", "audio/x-wav": "wav", "audio/mpeg": "mp3", "video/mp4": "mp4", "video/webm": "webm" };
export const ALLOWED_MIME = Object.keys(EXT);
const KINDS = ["face", "body", "voice", "answer", "video", "look", "live", "holo", "poster", "motion"];

const sign = (p: string) => crypto.createHmac("sha256", env.adminPassword || "demo").update(p).digest("hex").slice(0, 32);
export const localDir = () => path.join(DATA_DIR, "media");
export const localSigOk = (p: string, s: string) => s === sign(p);

export async function signedUpload(kind: string, mime: string) {
  if (!ALLOWED_MIME.includes(mime)) throw new Error("This file type is not allowed.");
  if (!KINDS.includes(kind)) throw new Error("Bad upload kind.");
  const p = `${kind}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${EXT[mime]}`;
  if (useSupabase) {
    const { data, error } = await supabase().storage.from(BUCKET).createSignedUploadUrl(p);
    if (error || !data) throw new Error("Upload is not available right now.");
    return { uploadUrl: data.signedUrl, publicUrl: supabase().storage.from(BUCKET).getPublicUrl(p).data.publicUrl };
  }
  return { uploadUrl: `${env.appUrl}/api/media-upload?p=${encodeURIComponent(p)}&s=${sign(p)}`, publicUrl: `${env.appUrl}/api/media/${p}` };
}

/** Copies a provider result (e.g. a Higgsfield video, kept only 7 days there) into our storage. */
export async function copyFromUrl(url: string, kind: string, mime: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`download failed ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const p = `${kind}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${EXT[mime] || "bin"}`;
  if (useSupabase) {
    const { error } = await supabase().storage.from(BUCKET).upload(p, buf, { contentType: mime, upsert: true });
    if (error) throw error;
    return supabase().storage.from(BUCKET).getPublicUrl(p).data.publicUrl;
  }
  const full = path.join(localDir(), p); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, buf);
  return `${env.appUrl}/api/media/${p}`;
}

/** True for URLs we issued (so customers can't point the app at arbitrary sites). */
export function isOurMedia(u: string | undefined) {
  if (!u) return false;
  if (useSupabase) return u.startsWith(`${env.supabaseUrl}/storage/v1/object/public/${BUCKET}/`);
  return u.startsWith(`${env.appUrl}/api/media/`) || u.startsWith(`${env.appUrl}/demo/`);
}
