export const env = {
  appUrl: (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, ""),
  marketingUrl: process.env.MARKETING_URL || "",
  adminPassword: process.env.ADMIN_PASSWORD || "",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || "",
  supabaseKey: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  rzpKey: process.env.RAZORPAY_KEY_ID || "",
  rzpSecret: process.env.RAZORPAY_KEY_SECRET || "",
  rzpWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || "",
  hfId: process.env.HF_API_KEY_ID || "",
  hfSecret: process.env.HF_API_KEY_SECRET || "",
  cronSecret: process.env.CRON_SECRET || "",
};

/** DEMO=true, or no Supabase configured: run on local files with sample AI results and test payments. */
export const DEMO = process.env.DEMO === "true" || !env.supabaseUrl;
export const useSupabase = !!(env.supabaseUrl && env.supabaseKey) && process.env.DEMO !== "true";
export const useHiggsfield = !!(env.hfId && env.hfSecret) && process.env.DEMO !== "true";
export const useRazorpay = !!(env.rzpKey && env.rzpSecret) && process.env.DEMO !== "true";
