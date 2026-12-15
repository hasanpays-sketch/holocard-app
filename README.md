# HoloCard app

The hologram business-card app. It runs at its own address (for example `app.holocard.in`). Your Wix site stays the marketing front door, and its "Create my card" buttons link here.

## What it does

**For the customer**
1. Pick a plan.
2. Upload one **face photo**. The app checks it: one face, front-on, sharp, well lit, big enough.
3. Pick a style (Men's / Women's / Neutral) and a body build (Slim / Average / Athletic / Broad / Plus-size). The app makes 2 full-body pictures in **business formals** on a green screen, and they pick one.
   - **Or** they upload their own **full-length photo**. The app only accepts it if one person is standing, facing the camera, head to toe in frame, not too far away, with decent light and focus. Accepted photos get their background swapped to green for the hologram.
4. Record a greeting, then add tagline, role, contacts and socials. Pro customers also record 4 short answers.
5. Watch a free 5-second watermarked preview of **their own** hologram, then pay with Razorpay (UPI, cards, netbanking).
6. They land on their card with a link, QR code, WhatsApp share and an MP4 video.

**The card page** (`/c/<name>`)
- Mint-green dot hologram on a projector disc, with tagline and name on top.
- Social icons that rise from the disc.
- **Tap to hear me**, and a yellow **Save contact** that lights up when they say "save contact". The contact file includes their photo and socials.
- 4 question buttons on the Pro plan.
- **Put me anywhere**: AR through the phone camera, with drag, size and lock.
- WhatsApp and LinkedIn link previews show their face and name.

**Live hologram (Live and Pro plans)**
- After payment, Higgsfield Seedance 2.5 makes a looping standing video, then a lip-synced greeting and the answers.
- You check them in **/admin**, then approve or redo each one with a note. Approved videos go live on the card.

**Admin** (`/admin`, password)
- Review videos.
- NFC cards to send: address, the exact link to write to the card, shipped/delivered.
- All paid cards.
- **Plans & prices** and **Outfits** editors, so there's no code to change when you adjust the business. Business formals is the only outfit switched on at launch; Indian formal and Smart casual are ready to switch on.

## Try it on your computer (no accounts needed)

```bash
npm install
cp .env.example .env.local     # keep DEMO=true, set ADMIN_PASSWORD
npm run dev                    # open http://localhost:3000/create
```

Demo mode uses sample AI results, a test payment button and local storage. Admin is at http://localhost:3000/admin.

## Go live: one-time setup (about 1 hour)

### 1. Supabase (database and file storage)
1. Create a project at supabase.com and pick the Mumbai region.
2. Go to **SQL Editor**, paste `supabase/schema.sql` and run it. This creates the tables and the `media` storage bucket.
3. Under **Project settings → API**, copy the **Project URL** and the **service_role** key.

### 2. Higgsfield API
1. Go to **console.higgsfield.ai**, top up a balance (start with $20), and create an API key (an ID and a secret).

### 3. Razorpay (or switch to Cashfree later)
1. Sign up as **Individual / Unregistered** with your personal PAN and savings account, and complete KYC.
2. Under **Account & Settings → API keys**, generate keys (use Test mode first).
3. Under **Webhooks**, add a webhook:
   - URL: `https://app.holocard.in/api/hooks/razorpay`
   - Events: `payment.captured` and `order.paid`
   - Set a webhook secret.

### 4. Vercel (hosting)
1. Put this folder in a GitHub repository, then **vercel.com → Add New Project → import it**. The Hobby plan is fine to start; upgrade to Pro (US$20/month) for commercial use and longer functions.
2. Under **Settings → Environment Variables**, add everything from `.env.example`:
   - `DEMO=false`
   - `APP_URL=https://app.holocard.in`
   - `MARKETING_URL=https://www.holocard.in`
   - a long `ADMIN_PASSWORD`
   - the Supabase, Razorpay and Higgsfield keys
   - `CRON_SECRET`
   - optional: Meta Pixel and Google tag IDs
3. Deploy.

### 5. Connect the subdomain (in Wix)
1. In Vercel, go to **Settings → Domains → add `app.holocard.in`**. It shows a CNAME target.
2. In Wix, go to **Domains → holocard.in → Manage DNS records → CNAME**: host `app`, value from Vercel. It usually works within an hour.
3. On the Wix site, point every "Create my card" button to `https://app.holocard.in/create`. Use `?tier=live` or `?tier=pro` to pre-select a plan.

### 6. Backup check for videos (recommended)
Higgsfield tells the app when each video is ready. As a safety net, schedule `https://app.holocard.in/api/cron/poll?key=CRON_SECRET` every 5 minutes. Use either:
- the SQL at the bottom of `supabase/schema.sql` (Supabase pg_cron), or
- a free uptime pinger.

### 7. Test on the live site
1. In Razorpay Test mode, do one full purchase on your phone with the Live plan.
2. Check the card turns **Active**.
3. In /admin, watch the videos arrive, then approve them.
4. Open the card on a second phone: play it, Save contact, Put me anywhere.
5. Switch Razorpay to live keys.

## Changing things later

| To change | Where |
|---|---|
| Prices, plans, features, which plan is "Most popular" | /admin → Plans & prices |
| Outfits and their descriptions per style | /admin → Outfits |
| AI prompts, video length, resolution, retry and free-look limits | `src/lib/config.ts` |
| Look of the hologram and pages | `public/holo/app.js` and `app.css` |

New card fields don't need database changes: cards are stored as JSON documents.

## Costs per customer (Higgsfield list prices, approximate)

| Item | Cost |
|---|---|
| Full-body look | 2 pictures per try, a few US cents |
| Live plan videos | about US$1.6 (≈ ₹145) per attempt |
| Pro answers | about US$3 (≈ ₹260) more |

Every **Redo** is another attempt; `maxRegenerations` caps it.

## Privacy

- Customers confirm the photo is of them before any AI image is made, and the time is stored.
- Card pages are hidden from search engines. Files are stored under random, unguessable names.
- To delete someone, remove their row from `cards` in Supabase and their files in Storage.
- Mention AI photo and voice processing in your Privacy policy.
