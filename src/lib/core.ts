/** HoloCard business logic: leads, looks, checkout, payments, live-video pipeline, admin. */
import crypto from "node:crypto";
import { db, Card, Job, Faq } from "./store";
import { BUILDS, CHARACTER_PROMPTS, DEFAULT_OUTFITS, HF, LIMITS, LOOKS, PROMPTS, STYLES, Tier } from "./config";
import { env } from "./env";
import { copyFromUrl, isOurMedia } from "./media";
import { check, isDone, submit } from "./higgsfield";
import { createOrder, verifyCheckout } from "./payments";

/* ---------------- helpers ---------------- */
export class UserError extends Error {}
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const httpsUrl = (v: unknown) => (typeof v === "string" && /^https:\/\/[^\s"'<>]+$/.test(v) && v.length < 500 ? v : "");
const num = (v: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number(v) || 0));
const token = (n = 32) => crypto.randomBytes(n).toString("base64url").slice(0, n);
const same = (a?: string, b?: string) => !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const media = (v: unknown) => (typeof v === "string" && isOurMedia(v) ? v : "");
function slugify(name: string) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "card";
  return `${base}-${crypto.randomBytes(4).toString("hex")}`;
}
const SOCIALS = ["linkedin", "instagram", "x", "youtube", "facebook"];

/* ---------------- catalogue ---------------- */
export async function activeTiers() { return (await db().getTiers()).filter((t) => t.active).sort((a, b) => a.sortOrder - b.sortOrder); }
export async function activeOutfits() {
  const o = (await db().getOutfits()).filter((x) => x.active).sort((a, b) => a.sortOrder - b.sortOrder);
  return o.length ? o : DEFAULT_OUTFITS.slice(0, 1);
}
async function tierOf(id?: string) { return (await db().getTiers()).find((t) => t.tierId === id); }
export const publicTiers = (t: Tier[]) => t.map(({ tierId, name, price, mrp, features, video, faq, nfc, highlight, character }) => ({ tierId, name, price, mrp, features, video, faq, nfc, highlight, character: !!character }));

/* ---------------- draft / lead ---------------- */
async function draftFor(slug: string, tok: string) {
  const c = await db().getCard(String(slug || ""));
  if (!c || c.status !== "draft" || !same(c.editToken, tok)) throw new UserError("Your session expired. Please refresh the page and start again.");
  return c;
}

export async function saveLead(lead: any, existing: any) {
  const name = clean(lead?.name, 60), phone = clean(lead?.phone, 20);
  const faceUrl = media(lead?.faceUrl), bodyUrl = media(lead?.bodyUrl);
  if (!name || !phone) throw new UserError("Add your name and mobile number first.");
  if (!faceUrl && !bodyUrl) throw new UserError("Record your video first.");
  if (lead?.consent !== true) throw new UserError("Please confirm the video is of you.");
  if (existing?.slug && existing?.token) {
    try {
      const c = await draftFor(existing.slug, existing.token);
      await db().saveCard({ ...c, name, phone, faceUrl: faceUrl || c.faceUrl, bodyUrl: bodyUrl || c.bodyUrl });
      return { slug: c.slug, token: c.editToken };
    } catch { /* start a new draft */ }
  }
  const c = await db().insertCard({ slug: slugify(name), status: "draft", editToken: token(32), hookToken: token(24), name, phone, faceUrl, bodyUrl, consentAt: new Date().toISOString(), looks: [], looksUsed: 0, genJobs: {}, views: 0 });
  return { slug: c.slug, token: c.editToken };
}

/** mode "character": the customer's own frame (on green) → stylised 3D character. Older modes "look"/"cleanup" are kept for the AI photo flow. */
export async function generateLook(slug: string, tok: string, choice: any) {
  const c = await draftFor(slug, tok);
  if ((c.looksUsed || 0) >= LIMITS.looksPerDraft) throw new UserError("You've used your free tries. Pick one of the options, or upload a full-body photo.");
  if ((await db().countLooksSince(new Date(Date.now() - 864e5))) >= LIMITS.dailyLookCap) throw new UserError("We're very busy right now. Please try again in a little while.");
  let prompt: string, image: string | undefined, count = 2;
  if (choice?.mode === "character") {
    image = c.bodyUrl; prompt = CHARACTER_PROMPTS.still; count = 2;
    if (!image) throw new UserError("Record your video first.");
  } else if (choice?.mode === "cleanup") {
    image = c.bodyUrl; prompt = PROMPTS.cleanup; count = 1;
    if (!image) throw new UserError("Upload your full-body photo first.");
    c.photoCheck = { ok: !!choice?.check?.ok, issues: (choice?.check?.issues || []).slice(0, 6).map((x: unknown) => clean(x, 80)), method: clean(choice?.check?.method, 20) };
  } else {
    image = c.faceUrl;
    if (!image) throw new UserError("Upload your face photo first.");
    const style = STYLES[choice?.style] ? choice.style : "neutral", build = BUILDS[choice?.build] ? choice.build : "average";
    const outfits = await activeOutfits();
    const o = outfits.find((x) => x.outfitId === choice?.outfitId) || outfits.find((x) => x.isDefault) || outfits[0];
    const outfit = (style === "men" && o.promptMen) || (style === "women" && o.promptWomen) || o.promptNeutral;
    prompt = PROMPTS.look({ outfit, build: BUILDS[build] });
    Object.assign(c, { lookStyle: style, lookBuild: build, lookOutfit: o.outfitId });
  }
  const jobs: Job[] = [];
  for (let i = 0; i < count; i++) jobs.push(await submit(HF.lookModel, { prompt, image_urls: [image], aspect_ratio: "9:16", resolution: "1k", quality: "medium" }));
  await db().saveCard({ ...c, looks: [...(c.looks || []), ...jobs], looksUsed: (c.looksUsed || 0) + 1, lookAt: new Date().toISOString() });
  return { started: jobs.length };
}

export async function lookStatus(slug: string, tok: string) {
  const c = await draftFor(slug, tok);
  let changed = false;
  for (const j of c.looks || []) {
    if (isDone(j)) continue;
    const s = await check(j);
    if (s.status !== j.status) { j.status = s.status; changed = true; }
    if (s.status === "completed" && s.url && !j.url) {
      try { j.url = await copyFromUrl(s.url, "look", "image/png"); } catch { j.url = s.url; }
      changed = true;
    }
    if (s.error) j.error = s.error;
  }
  if (changed) await db().saveCard(c);
  const looks = c.looks || [];
  return {
    pending: looks.filter((j) => !isDone(j)).length,
    failed: looks.filter((j) => ["failed", "nsfw", "canceled"].includes(j.status)).length,
    looks: looks.filter((j) => j.url).map((j) => j.url!),
    left: Math.max(0, LIMITS.looksPerDraft - (c.looksUsed || 0)),
  };
}

/* ---------------- checkout ---------------- */
export async function createCheckout(draft: any, tierId: string, existing: any) {
  const tier = (await activeTiers()).find((t) => t.tierId === tierId);
  if (!tier) throw new UserError("That plan isn't available any more. Please refresh the page.");
  const c = await draftFor(existing?.slug, existing?.token);

  const f: Partial<Card> = {
    tagline: clean(draft?.tagline, 40), name: clean(draft?.name, 60) || c.name, title: clean(draft?.title, 60), company: clean(draft?.company, 60),
    email: clean(draft?.email, 80), phone: clean(draft?.phone, 20) || c.phone, website: httpsUrl(draft?.website), script: clean(draft?.script, 400),
    color: /^#[0-9a-fA-F]{6}$/.test(draft?.color) ? draft.color : "#3dffc2",
    bodyUrl: media(draft?.bodyUrl) || c.bodyUrl, voiceUrl: media(draft?.voiceUrl), voiceSeconds: num(draft?.voiceSeconds, 0, 35),
    faceUrl: media(draft?.faceUrl) || c.faceUrl, holoUrl: media(draft?.holoUrl), posterUrl: media(draft?.posterUrl),
    framing: ["full", "knees", "waist"].includes(draft?.framing) ? draft.framing : "waist",
    look: (LOOKS as readonly string[]).includes(draft?.look) ? draft.look : "holo",
    charUrl: media(draft?.charUrl), motionUrl: media(draft?.motionUrl),
    socials: Object.fromEntries(SOCIALS.map((k) => [k, httpsUrl(draft?.socials?.[k])]).filter(([, v]) => v)),
  };
  if (!f.holoUrl && !f.bodyUrl && !c.faceUrl) throw new UserError("Please record your video.");
  if (f.look === "character" && !tier.character) throw new UserError("The 3D character avatar comes with the higher plans. Pick another style or plan.");
  if (f.look === "character" && (!f.charUrl || !f.motionUrl)) throw new UserError("Please make and pick your 3D character first.");
  if (!f.voiceUrl) throw new UserError("Please add your voice greeting.");
  f.faqs = tier.faq ? (Array.isArray(draft?.faqs) ? draft.faqs : []).slice(0, 4)
    .map((x: any): Faq => ({ q: clean(x?.q, 40), voiceUrl: media(x?.voiceUrl), voiceSec: num(x?.voiceSec, 0, 25), holoUrl: media(x?.holoUrl), motionUrl: media(x?.motionUrl) })).filter((x: Faq) => x.q && x.voiceUrl) : [];
  if (tier.faq && (f.faqs?.length || 0) < 4) throw new UserError("Please record all 4 answers.");
  if (tier.nfc) {
    const s = draft?.shipping || {};
    const ship = { name: clean(s.name, 60), address: clean(s.address, 200), city: clean(s.city, 60), pin: clean(s.pin, 6), phone: clean(s.phone, 20) };
    if (!ship.name || !ship.address || !ship.city || !/^\d{6}$/.test(ship.pin) || !ship.phone) throw new UserError("Please fill in the delivery address for your NFC card.");
    f.shipping = ship; f.nfcStatus = "to_write";
  } else { f.shipping = null; f.nfcStatus = ""; }

  // the price always comes from the catalogue on the server
  const order = await createOrder(tier.price, c.slug, { slug: c.slug, tier: tier.tierId });
  await db().saveCard({ ...c, ...f, tierId: tier.tierId, tierName: tier.name, amount: tier.price, orderId: order.id });
  return { slug: c.slug, token: c.editToken, orderId: order.id, amountPaise: order.amount, keyId: env.rzpKey, demo: order.demo,
    prefill: { name: f.name, email: f.email, contact: String(f.phone || "").replace(/[^\d+]/g, "") }, description: `HoloCard: ${tier.name}` };
}

export async function confirmPayment(orderId: string, paymentId: string, signature: string) {
  if (!verifyCheckout(orderId, paymentId, signature)) throw new UserError("We couldn't verify the payment. If money was taken, contact us.");
  const c = await db().findCardByOrder(orderId);
  if (!c) throw new UserError("Order not found.");
  await markPaid(c, paymentId);
  return { slug: c.slug, token: c.editToken, amount: c.amount, tierId: c.tierId };
}

export async function markPaid(c: Card, paymentId: string) {
  if (c.status === "paid") return c;
  let card: Card = { ...c, status: "paid", paidAt: new Date().toISOString(), paymentId };
  if (!(await db().claimPaid(card))) return (await db().getCard(c.slug)) || card; // the webhook and the browser can arrive together
  const tier = await tierOf(card.tierId);
  if (tier?.video || card.look === "character") card = await startGeneration(card);
  return card;
}

export async function saveVideo(slug: string, tok: string, url: string) {
  const c = await db().getCard(slug);
  if (!c || !same(c.editToken, tok)) throw new UserError("Not allowed.");
  if (!media(url)) throw new UserError("Bad video link.");
  await db().saveCard({ ...c, videoUrl: url });
  return true;
}

/* ---------------- public card ---------------- */
export function publicCard(c: Card, tier?: Tier) {
  const live = c.genStatus === "live";
  return {
    slug: c.slug, status: c.status, tierId: c.tierId, tagline: c.tagline || "", name: c.name, title: c.title || "", company: c.company || "",
    email: c.email || "", phone: c.phone || "", website: c.website || "", script: c.script || "", color: c.color || "#3dffc2", socials: c.socials || {},
    bodyUrl: c.bodyUrl || "", faceUrl: c.faceUrl || "", voiceUrl: c.voiceUrl || "", voiceSeconds: c.voiceSeconds || 0, videoUrl: c.videoUrl || "",
    holoUrl: c.holoUrl || "", posterUrl: c.posterUrl || "", framing: c.framing || "full", look: c.look || "holo", charUrl: c.charUrl || "",
    idleVideoUrl: live ? c.idleVideoUrl || "" : "", greetVideoUrl: live ? c.greetVideoUrl || "" : "",
    faqs: (c.faqs || []).map((f) => ({ q: f.q, voiceUrl: f.voiceUrl, voiceSec: f.voiceSec, videoUrl: live ? f.videoUrl || "" : "", holoUrl: f.holoUrl || "" })),
    plan: { video: !!tier?.video, faq: !!tier?.faq, nfc: !!tier?.nfc, name: tier?.name || c.tierName || "" },
    genStatus: c.genStatus || "", nfcStatus: c.nfcStatus || "",
  };
}

export async function getPublic(slug: string) {
  const c = await db().getCard(slug);
  if (!c || c.status !== "paid") return null;
  return publicCard(c, await tierOf(c.tierId));
}

export async function cardForOwner(slug: string, tok: string) {
  let c = await db().getCard(slug);
  if (!c || !same(c.editToken, tok)) return null;
  if (c.genStatus === "generating") c = await pollCard(c);
  return publicCard(c, await tierOf(c.tierId));
}

export async function countView(slug: string) {
  const c = await db().getCard(slug); if (c && c.status === "paid") await db().saveCard({ ...c, views: (c.views || 0) + 1 });
}

/* ---------------- live video pipeline ---------------- */
const isChar = (c: Card) => c.look === "character";
const jobKeys = (c: Card) => [...(isChar(c) ? [] : ["idle"]), "greet", ...(c.faqs || []).map((_, i) => `faq${i}`)];
const hookUrl = (c: Card, key: string) => `${env.appUrl}/api/hooks/higgsfield?c=${encodeURIComponent(c.slug)}&k=${key}&t=${encodeURIComponent(c.hookToken)}`;

async function submitVideo(c: Card, key: string, note = "") {
  if (isChar(c)) { // the character copies the customer's own recording
    const src = key === "greet" ? c.motionUrl : (c.faqs || [])[Number(key.slice(3))]?.motionUrl;
    if (!src || !c.charUrl) throw new Error(`no recording for ${key}`);
    return submit(HF.motionModel, { video_url: src, image_urls: [c.charUrl], prompt: CHARACTER_PROMPTS.motion + (note ? " " + note : ""), resolution: HF.videoResolution }, hookUrl(c, key));
  }
  const images = [c.bodyUrl, c.faceUrl].filter(Boolean) as string[];
  const base = { resolution: HF.videoResolution, aspect_ratio: "9:16", bitrate_mode: "standard", generate_audio: false };
  if (key === "idle") return submit(HF.videoModel, { ...base, prompt: PROMPTS.idle + (note ? " " + note : ""), image_urls: images, duration: HF.idleSeconds }, hookUrl(c, key));
  const faq = key === "greet" ? null : (c.faqs || [])[Number(key.slice(3))];
  const audio = key === "greet" ? c.voiceUrl : faq?.voiceUrl;
  const secs = key === "greet" ? c.voiceSeconds : faq?.voiceSec;
  if (!audio) throw new Error(`no audio for ${key}`);
  return submit(HF.videoModel, {
    ...base, prompt: (key === "greet" ? PROMPTS.greet : PROMPTS.faq) + (note ? " " + note : ""),
    image_urls: images, audio_urls: [audio], ...(c.idleVideoUrl ? { video_urls: [c.idleVideoUrl] } : {}),
    duration: Math.min(30, Math.max(4, Math.ceil(secs || 10))),
  }, hookUrl(c, key));
}

export async function startGeneration(c: Card) {
  if (isChar(c)) { // every clip can start at once
    const jobs: Record<string, Job> = { ...(c.genJobs || {}) };
    for (const k of jobKeys(c)) {
      try { const j = await submitVideo(c, k); jobs[k] = { ...j, tries: (jobs[k]?.tries || 0) + 1 }; }
      catch (e: any) { jobs[k] = { status: "failed", error: String(e?.message || e).slice(0, 200) }; }
    }
    return db().saveCard({ ...c, genStatus: "generating", genJobs: jobs });
  }
  try {
    const j = await submitVideo(c, "idle");
    return db().saveCard({ ...c, genStatus: "generating", genJobs: { ...(c.genJobs || {}), idle: { ...j, tries: (c.genJobs?.idle?.tries || 0) + 1 } } });
  } catch (e: any) {
    return db().saveCard({ ...c, genStatus: "failed", genError: String(e?.message || e).slice(0, 300) });
  }
}

async function checkJob(slug: string, key: string) {
  const c = await db().getCard(slug); if (!c) return null;
  const job = c.genJobs?.[key];
  if (!job || isDone(job)) return c;
  const s = await check(job);
  const fresh = (await db().getCard(slug))!; // re-read: another job may have finished meanwhile
  const jobs = { ...(fresh.genJobs || {}) }; jobs[key] = { ...job, status: s.status, error: s.error };
  let next: Card = { ...fresh, genJobs: jobs };
  if (s.status === "completed" && s.url) {
    let url = s.url; try { url = await copyFromUrl(s.url, "live", "video/mp4"); } catch { /* keep provider url (7 days) */ }
    jobs[key].url = url;
    if (key === "idle") next.idleVideoUrl = url;
    else if (key === "greet") next.greetVideoUrl = url;
    else { const faqs = [...(next.faqs || [])]; const i = Number(key.slice(3)); if (faqs[i]) faqs[i] = { ...faqs[i], videoUrl: url }; next.faqs = faqs; }
    next = await db().saveCard(next);
    if (key === "idle") { // talking videos use the finished idle video for a consistent look
      for (const k of jobKeys(next).filter((k) => k !== "idle")) {
        try { const j = await submitVideo(next, k); jobs[k] = { ...j, tries: (jobs[k]?.tries || 0) + 1 }; }
        catch (e: any) { jobs[k] = { status: "failed", error: String(e?.message || e).slice(0, 200) }; }
      }
      next = await db().saveCard({ ...next, genJobs: jobs });
    }
  } else next = await db().saveCard(next);
  return refreshGen(next);
}

async function refreshGen(c: Card) {
  if (c.genStatus === "live") return c;
  const st = jobKeys(c).map((k) => c.genJobs?.[k]?.status);
  const status: Card["genStatus"] = st.every((x) => x === "completed") ? "review" : st.some((x) => ["failed", "nsfw", "canceled"].includes(x || "")) ? "needs_attention" : "generating";
  return status !== c.genStatus ? db().saveCard({ ...c, genStatus: status }) : c;
}

export async function pollCard(c: Card) {
  let cur: Card | null = c;
  for (const k of jobKeys(c)) { cur = await checkJob(c.slug, k); if (!cur) break; }
  return cur || c;
}

export async function handleHook(slug: string, key: string, t: string) {
  const c = await db().getCard(slug);
  if (!c || !same(c.hookToken, t) || !/^(idle|greet|faq[0-3])$/.test(key)) return false;
  await checkJob(slug, key); return true;
}

export async function pollAll() {
  const list = await db().listCards({ paid: true, genStatusIn: ["generating"], limit: 30 });
  for (const c of list) await pollCard(c);
  return list.length;
}

/* ---------------- admin voice lab: try talking-photo + voice cloning before building it into the product ---------------- */
const LAB_LANG: Record<string, string> = {
  en: "in English",
  hinglish: "in Hinglish, a natural mix of Hindi and English as spoken in India",
  te: "in Telugu mixed with English, as spoken in Andhra Pradesh and Telangana",
};
export async function labStart(p: any) {
  const model = clean(p?.model, 120);
  if (model) { // advanced: any Higgsfield API model path with a JSON body
    if (!/^[a-z0-9._-]+(\/[a-z0-9._-]+)+$/i.test(model)) throw new UserError("Model path looks wrong, e.g. bytedance/seedance-2.5/reference-to-video");
    let body: any; try { body = typeof p.body === "string" ? JSON.parse(p.body) : p.body; } catch { throw new UserError("The JSON body isn't valid JSON."); }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new UserError("The JSON body must be an object.");
    try { return await submit(model, body); } catch (e: any) { throw new UserError(String(e?.message || e)); }
  }
  const image = media(p?.imageUrl), audio = media(p?.audioUrl), script = clean(p?.script, 600);
  if (!image || !audio || !script) throw new UserError("Add a photo, a voice sample and a script.");
  const lang = LAB_LANG[p?.lang] || LAB_LANG.en;
  const prompt = `The person in the reference image looks at the camera and speaks these exact words, clearly and warmly, with accurate lip-sync on every word: "${script}". Speak ${lang}, in exactly the same voice, accent, pitch and tone as the reference audio recording. Keep their face, hair, skin tone and clothes identical to the reference image. Waist-up framing, centred, locked-off static camera, small natural head and hand movements, plain dark studio background. No music, no other sounds.`;
  try {
    return await submit(HF.videoModel, { prompt, image_urls: [image], audio_urls: [audio], duration: Math.min(15, Math.max(4, Math.round(Number(p?.seconds) || 10))),
      resolution: p?.resolution === "480p" ? "480p" : "720p", aspect_ratio: "9:16", generate_audio: true });
  } catch (e: any) { throw new UserError(String(e?.message || e)); }
}
export async function labCheck(job: any) {
  if (!job?.statusUrl && !job?.requestId) throw new UserError("No job.");
  const su = httpsUrl(job.statusUrl); // only ever send our key to Higgsfield itself
  return check({ status: "queued", requestId: clean(job.requestId, 120), statusUrl: su.startsWith("https://api.higgsfield.ai/") ? su : undefined });
}

/* ---------------- admin ---------------- */
export async function adminList(filter: string) {
  const list = await db().listCards({ paid: true, genStatusIn: filter === "review" ? ["generating", "review", "needs_attention", "failed"] : undefined, nfcStatus: filter === "nfc" ? "to_write" : undefined });
  return list.map((c) => ({
    slug: c.slug, name: c.name, tierName: c.tierName, amount: c.amount, paidAt: c.paidAt, email: c.email, phone: c.phone,
    genStatus: c.genStatus || "", genError: c.genError || "", jobs: c.genJobs || {}, bodyUrl: c.bodyUrl, faceUrl: c.faceUrl, voiceUrl: c.voiceUrl,
    idleVideoUrl: c.idleVideoUrl || "", greetVideoUrl: c.greetVideoUrl || "", faqs: c.faqs || [], shipping: c.shipping || null, nfcStatus: c.nfcStatus || "",
    photoCheck: c.photoCheck || null, look: { style: c.lookStyle, build: c.lookBuild, outfit: c.lookOutfit }, display: c.look || "holo",
    holoUrl: c.holoUrl || "", posterUrl: c.posterUrl || "", charUrl: c.charUrl || "", framing: c.framing || "",
    link: `${env.appUrl}/c/${c.slug}`, views: c.views || 0,
  }));
}
export async function adminRefresh(slug: string) { const c = await db().getCard(slug); if (!c) throw new UserError("Card not found"); await pollCard(c); return true; }
export async function adminApprove(slug: string) {
  const c = await db().getCard(slug); if (!c) throw new UserError("Card not found");
  if (isChar(c) ? !c.greetVideoUrl : !c.idleVideoUrl) throw new UserError(isChar(c) ? "The greeting video isn't ready yet." : "The standing video isn't ready yet.");
  await db().saveCard({ ...c, genStatus: "live" }); return true;
}
export async function adminRegenerate(slug: string, key: string, note: string) {
  let c = await db().getCard(slug); if (!c) throw new UserError("Card not found");
  if (!/^(idle|greet|faq[0-3])$/.test(key)) throw new UserError("Unknown video");
  const jobs = { ...(c.genJobs || {}) };
  if ((jobs[key]?.tries || 0) >= LIMITS.maxRegenerations) throw new UserError(`Already made ${LIMITS.maxRegenerations} times.`);
  if (key === "idle") c = { ...c, idleVideoUrl: "" };
  const j = await submitVideo(c, key, clean(note, 300));
  jobs[key] = { ...j, tries: (jobs[key]?.tries || 0) + 1 };
  await db().saveCard({ ...c, genJobs: jobs, genStatus: c.genStatus === "live" ? "live" : "generating" }); return true;
}
export async function adminStart(slug: string) { const c = await db().getCard(slug); if (!c) throw new UserError("Card not found"); await startGeneration(c); return true; }
export async function adminSetNfc(slug: string, status: string) {
  const c = await db().getCard(slug); if (!c) throw new UserError("Card not found");
  if (!["to_write", "shipped", "delivered"].includes(status)) throw new UserError("Bad status");
  await db().saveCard({ ...c, nfcStatus: status }); return true;
}
