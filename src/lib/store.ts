/**
 * Data store. Supabase in production, a JSON file in demo mode.
 * Cards are stored as a JSON document plus a few indexed columns, so new fields
 * can be added later without database migrations.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { env, useSupabase } from "./env";
import { DEFAULT_OUTFITS, DEFAULT_TIERS, Outfit, Tier } from "./config";

export type Job = { requestId?: string; statusUrl?: string; status: string; url?: string; tries?: number; error?: string; startedAt?: number };
export type Faq = { q: string; voiceUrl: string; voiceSec: number; videoUrl?: string; holoUrl?: string; motionUrl?: string };
export type Card = {
  id: string; slug: string; status: "draft" | "paid" | "refunded"; createdAt: string; paidAt?: string;
  editToken: string; hookToken: string;
  orderId?: string; paymentId?: string; tierId?: string; tierName?: string; amount?: number;
  name: string; phone: string; tagline?: string; title?: string; company?: string; email?: string; website?: string;
  socials?: Record<string, string>; script?: string; color?: string;
  faceUrl?: string; bodyUrl?: string; voiceUrl?: string; voiceSeconds?: number; videoUrl?: string;
  faqs?: Faq[];
  looks?: Job[]; looksUsed?: number; lookAt?: string; lookStyle?: string; lookBuild?: string; lookOutfit?: string;
  photoCheck?: { ok: boolean; issues: string[]; method: string };
  genStatus?: "" | "generating" | "review" | "needs_attention" | "failed" | "live"; genJobs?: Record<string, Job>; genError?: string;
  idleVideoUrl?: string; greetVideoUrl?: string;
  // recorded-video cards: stacked colour|mask video, poster still, framing, display style
  holoUrl?: string; posterUrl?: string; framing?: string; look?: string;
  // character avatar: chosen character still + green-screen copies of each recording (motion source)
  charUrl?: string; motionUrl?: string;
  shipping?: { name: string; address: string; city: string; pin: string; phone: string } | null; nfcStatus?: string;
  consentAt?: string; views?: number;
};

interface Store {
  getCard(slug: string): Promise<Card | null>;
  findCardByOrder(orderId: string): Promise<Card | null>;
  insertCard(c: Omit<Card, "id" | "createdAt">): Promise<Card>;
  saveCard(c: Card): Promise<Card>;
  listCards(f: { paid?: boolean; genStatusIn?: string[]; nfcStatus?: string; limit?: number }): Promise<Card[]>;
  /** marks a draft paid only if it is still a draft; false if someone else already did */
  claimPaid(c: Card): Promise<boolean>;
  countLooksSince(since: Date): Promise<number>;
  getTiers(): Promise<Tier[]>;
  saveTiers(t: Tier[]): Promise<void>;
  getOutfits(): Promise<Outfit[]>;
  saveOutfits(o: Outfit[]): Promise<void>;
}

/* ---------------- Supabase ---------------- */
class SupabaseStore implements Store {
  db: SupabaseClient;
  constructor() { this.db = createClient(env.supabaseUrl, env.supabaseKey, { auth: { persistSession: false } }); }
  private row(c: Card) {
    return { id: c.id, slug: c.slug, status: c.status, order_id: c.orderId || null, gen_status: c.genStatus || "", nfc_status: c.nfcStatus || "",
      look_at: c.lookAt || null, paid_at: c.paidAt || null, created_at: c.createdAt, data: c };
  }
  async getCard(slug: string) { const { data } = await this.db.from("cards").select("data").eq("slug", slug).maybeSingle(); return (data?.data as Card) || null; }
  async findCardByOrder(orderId: string) { const { data } = await this.db.from("cards").select("data").eq("order_id", orderId).maybeSingle(); return (data?.data as Card) || null; }
  async insertCard(c: Omit<Card, "id" | "createdAt">) {
    const card = { ...c, id: crypto.randomUUID(), createdAt: new Date().toISOString() } as Card;
    const { error } = await this.db.from("cards").insert(this.row(card)); if (error) throw error; return card;
  }
  async saveCard(c: Card) { const { error } = await this.db.from("cards").update(this.row(c)).eq("id", c.id); if (error) throw error; return c; }
  async listCards(f: { paid?: boolean; genStatusIn?: string[]; nfcStatus?: string; limit?: number }) {
    let q = this.db.from("cards").select("data").order("paid_at", { ascending: false, nullsFirst: false }).limit(f.limit || 100);
    if (f.paid) q = q.eq("status", "paid");
    if (f.genStatusIn) q = q.in("gen_status", f.genStatusIn);
    if (f.nfcStatus) q = q.eq("nfc_status", f.nfcStatus);
    const { data } = await q; return (data || []).map((r) => r.data as Card);
  }
  async claimPaid(c: Card) {
    const { data, error } = await this.db.from("cards").update(this.row(c)).eq("id", c.id).eq("status", "draft").select("id");
    if (error) throw error; return (data || []).length === 1;
  }
  async countLooksSince(since: Date) { const { count } = await this.db.from("cards").select("id", { count: "exact", head: true }).gt("look_at", since.toISOString()); return count || 0; }
  async getTiers() { const { data } = await this.db.from("catalog").select("data").eq("kind", "tiers").maybeSingle(); return (data?.data as Tier[]) || DEFAULT_TIERS; }
  async saveTiers(t: Tier[]) { await this.db.from("catalog").upsert({ kind: "tiers", data: t }); }
  async getOutfits() { const { data } = await this.db.from("catalog").select("data").eq("kind", "outfits").maybeSingle(); return (data?.data as Outfit[]) || DEFAULT_OUTFITS; }
  async saveOutfits(o: Outfit[]) { await this.db.from("catalog").upsert({ kind: "outfits", data: o }); }
}

/* ---------------- JSON file (demo) ---------------- */
type FileDb = { cards: Card[]; tiers?: Tier[]; outfits?: Outfit[] };
export const DATA_DIR = process.env.DATA_DIR || (process.env.VERCEL ? "/tmp/holocard" : path.join(process.cwd(), ".data"));
class FileStore implements Store {
  file = path.join(DATA_DIR, "db.json");
  private read(): FileDb { try { return JSON.parse(fs.readFileSync(this.file, "utf8")); } catch { return { cards: [] }; } }
  private write(d: FileDb) { fs.mkdirSync(DATA_DIR, { recursive: true }); const tmp = this.file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(d, null, 1)); fs.renameSync(tmp, this.file); }
  async getCard(slug: string) { return this.read().cards.find((c) => c.slug === slug) || null; }
  async findCardByOrder(orderId: string) { return this.read().cards.find((c) => c.orderId === orderId) || null; }
  async insertCard(c: Omit<Card, "id" | "createdAt">) { const d = this.read(); const card = { ...c, id: crypto.randomUUID(), createdAt: new Date().toISOString() } as Card; d.cards.push(card); this.write(d); return card; }
  async saveCard(c: Card) { const d = this.read(); const i = d.cards.findIndex((x) => x.id === c.id); if (i < 0) throw new Error("card not found"); d.cards[i] = c; this.write(d); return c; }
  async listCards(f: { paid?: boolean; genStatusIn?: string[]; nfcStatus?: string; limit?: number }) {
    return this.read().cards.filter((c) => (!f.paid || c.status === "paid") && (!f.genStatusIn || f.genStatusIn.includes(c.genStatus || "")) && (!f.nfcStatus || c.nfcStatus === f.nfcStatus))
      .sort((a, b) => (b.paidAt || "").localeCompare(a.paidAt || "")).slice(0, f.limit || 100);
  }
  async claimPaid(c: Card) { const d = this.read(); const i = d.cards.findIndex((x) => x.id === c.id); if (i < 0 || d.cards[i].status !== "draft") return false; d.cards[i] = c; this.write(d); return true; }
  async countLooksSince(since: Date) { return this.read().cards.filter((c) => c.lookAt && new Date(c.lookAt) > since).length; }
  async getTiers() { return this.read().tiers || DEFAULT_TIERS; }
  async saveTiers(t: Tier[]) { const d = this.read(); d.tiers = t; this.write(d); }
  async getOutfits() { return this.read().outfits || DEFAULT_OUTFITS; }
  async saveOutfits(o: Outfit[]) { const d = this.read(); d.outfits = o; this.write(d); }
}

let store: Store | null = null;
export function db(): Store { return store || (store = useSupabase ? new SupabaseStore() : new FileStore()); }
export function supabase(): SupabaseClient { return (db() as SupabaseStore).db; }
