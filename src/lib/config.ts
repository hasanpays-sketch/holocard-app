/**
 * HoloCard business settings. Prices, plans and outfits are edited in /admin;
 * this file holds AI settings, limits and the default catalogue used on first run.
 */

export const LIMITS = {
  previewSeconds: 5,        // free watermarked preview
  maxVoiceSeconds: 30,
  maxAnswerSeconds: 20,
  looksPerDraft: 3,         // free full-body generations per visitor (each makes 2 options)
  dailyLookCap: 400,        // across the whole site, per 24 h
  maxRegenerations: 3,      // per video, from the review panel
};

export const HF = {
  lookModel: "xai/grok-imagine-image-2.0",
  videoModel: "bytedance/seedance-2.5/reference-to-video",
  videoResolution: "720p" as "480p" | "720p" | "1080p",
  idleSeconds: 10,
};

export const SCREEN = "flat solid pure green (#00FF00) chroma-key studio background";

export const BUILDS: Record<string, string> = {
  slim: "a slim build",
  average: "an average build",
  athletic: "an athletic build",
  broad: "a broad, solid build",
  plus: "a plus-size, fuller build",
};
export const STYLES: Record<string, string> = { men: "men's", women: "women's", neutral: "gender-neutral" };

export const PROMPTS = {
  look: ({ outfit, build }: { outfit: string; build: string }) =>
    `Photorealistic full-body photograph, head to toe, of the exact same person as in the reference photo. Keep their face, skin tone, hair, age and identity identical. The person has ${build}: show their real body shape, size and proportions honestly; do not slim, reshape or idealise the body. They stand upright, centred, facing the camera, arms relaxed at their sides, both feet visible, friendly confident expression, mouth closed. Wearing ${outfit}, well fitted to their body. ${SCREEN} filling the whole background, even studio lighting, no shadows on the background, no props, no text. Vertical 9:16 framing with a little space above the head and below the feet.`,
  cleanup:
    `The exact same photo of the exact same person: keep their face, body shape and size, pose, clothes and identity completely unchanged. Only replace the background with a ${SCREEN}, with even studio lighting and no shadows on the background. Full body head to toe, vertical 9:16, a little space above the head and below the feet.`,
  idle:
    `Full-body, head-to-toe vertical shot of the person in the reference images, standing centred and facing the camera, against a ${SCREEN} with even lighting. Locked-off static camera: no camera movement, no zoom, no cuts. The mouth stays closed the whole time; the person does not talk. Subtle natural idle movement: looks around gently, gives a small friendly wave, briefly crosses arms, then returns to exactly the starting pose for the last second so the clip loops seamlessly. Keep the face, body shape and size, and clothing identical to the reference; do not slim or reshape the body.`,
  greet:
    `Same person, same full-body framing, same ${SCREEN}, same locked-off static camera as the reference video. The person speaks the words in the reference audio with accurate lip-sync on every word, warm and smiling. On the opening greeting they give a small friendly wave. When they say "save contact" they lean slightly and point down toward the bottom of the frame near their feet, then return upright. Keep the face, body shape and size, and clothing identical to the reference.`,
  faq:
    `Same person, same full-body framing, same ${SCREEN}, same locked-off static camera as the reference video. The person answers a question by speaking the words in the reference audio with accurate lip-sync on every word, friendly and natural, with small hand gestures. Keep the face, body shape and size, and clothing identical to the reference.`,
};

export type Tier = {
  tierId: string; name: string; price: number; mrp?: number; features: string;
  video: boolean; faq: boolean; nfc: boolean; highlight: boolean; sortOrder: number; active: boolean;
};
export type Outfit = {
  outfitId: string; label: string; promptMen: string; promptWomen: string; promptNeutral: string;
  sortOrder: number; active: boolean; isDefault: boolean;
};

export const DEFAULT_TIERS: Tier[] = [
  { tierId: "basic", name: "Hologram card", price: 499, features: "Your hologram from one face photo\nYour real voice\nSave-contact, QR code, socials\nMP4 video for WhatsApp", video: false, faq: false, nfc: false, highlight: false, sortOrder: 1, active: true },
  { tierId: "live", name: "Live hologram", price: 1499, features: "Everything in Hologram card\nMoves and talks like you (AI video)\nLip-synced greeting that points to Save contact\nReady within 24 hours", video: true, faq: false, nfc: false, highlight: true, sortOrder: 2, active: true },
  { tierId: "pro", name: "Live + answers + NFC card", price: 2999, features: "Everything in Live hologram\n4 questions answered in your voice\nNFC tap card posted to you", video: true, faq: true, nfc: true, highlight: false, sortOrder: 3, active: true },
];

export const DEFAULT_OUTFITS: Outfit[] = [
  { outfitId: "business-formal", label: "Business formals",
    promptMen: "a well-tailored dark business suit, crisp light shirt, optional tie, polished formal shoes",
    promptWomen: "a tailored business blazer with matching trousers or a knee-length skirt, an elegant blouse, closed formal shoes",
    promptNeutral: "a tailored dark blazer, crisp shirt, well-fitted formal trousers, polished formal shoes",
    sortOrder: 1, active: true, isDefault: true },
  { outfitId: "indian-formal", label: "Indian formal",
    promptMen: "an elegant bandhgala or kurta with churidar, formal footwear",
    promptWomen: "an elegant saree or formal kurta set, formal footwear",
    promptNeutral: "an elegant formal kurta set, formal footwear",
    sortOrder: 2, active: false, isDefault: false },
  { outfitId: "smart-casual", label: "Smart casual",
    promptMen: "a smart-casual outfit: fitted jacket over a plain t-shirt, chinos, clean sneakers",
    promptWomen: "a smart-casual outfit: fitted jacket over a plain top, tailored trousers, clean sneakers or flats",
    promptNeutral: "a smart-casual outfit: fitted jacket over a plain t-shirt, chinos, clean sneakers",
    sortOrder: 3, active: false, isDefault: false },
];
