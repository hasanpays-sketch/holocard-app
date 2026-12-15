{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const https = u => /^https?:\/\//.test(u || "") ? u : "";

/* ---------- login ---------- */
const form = $("#login");
if (form) form.addEventListener("submit", async e => {
  e.preventDefault();
  const r = await fetch("/api/admin/login", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({password: form.password.value})});
  if (r.ok) location.reload(); else $("#loginErr").textContent = "Wrong password.";
});

async function call(type, payload) {
  const r = await fetch("/api/admin/rpc", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({type, payload})});
  const j = await r.json().catch(() => ({ok: false, error: "Network error"}));
  if (r.status === 401) { location.reload(); throw new Error("Please log in"); }
  if (!j.ok) throw new Error(j.error || "Error"); return j.data;
}

const root = $("#adminRoot");
if (root) {
  root.innerHTML = `<header><h1>HoloCard admin</h1>
    <div class="tabs" id="tabs">
      <button data-f="review" aria-pressed="true">Videos to review</button><button data-f="nfc" aria-pressed="false">NFC cards to send</button>
      <button data-f="all" aria-pressed="false">All paid cards</button><button data-f="plans" aria-pressed="false">Plans & prices</button><button data-f="outfits" aria-pressed="false">Outfits</button><button data-f="lab" aria-pressed="false">Voice lab</button>
    </div><button class="b" id="reload">Refresh</button></header><main id="list"></main>`;
  let tab = "review";
  const LABEL = {generating: "Generating", review: "Ready to review", needs_attention: "Needs attention", failed: "Failed", live: "Live", "": "Photo only"};
  const vid = (label, url, job, key, slug) => {
    const st = job ? `${job.status || ""}${job.tries ? ` · try ${job.tries}` : ""}` : "not started";
    const body = https(url) ? `<video src="${esc(url)}" controls muted loop playsinline preload="metadata"></video>` : `<div class="ph">${esc(st)}${job?.error ? "<br>" + esc(job.error) : ""}</div>`;
    return `<div class="m"><b>${esc(label)}</b>${body}<span class="muted">${esc(st)}</span><button class="b" data-act="regen" data-slug="${esc(slug)}" data-key="${key}">Redo this video</button></div>`;
  };

  async function loadCards() {
    const items = await call("list", {filter: tab === "all" ? "" : tab});
    if (!items.length) return '<div class="empty">Nothing here right now.</div>';
    return items.map(c => {
      const pc = c.photoCheck ? `<div class="muted">Own photo check (${esc(c.photoCheck.method)}): ${c.photoCheck.ok ? "passed" : "<b class='bad'>failed</b>"}${c.photoCheck.issues?.length ? " · " + c.photoCheck.issues.map(esc).join(" · ") : ""}</div>` : "";
      const look = c.look?.style ? `<div class="muted">Look: ${esc(c.look.style)} · ${esc(c.look.build)} · ${esc(c.look.outfit)}</div>` : "";
      const faqs = (c.faqs || []).map((f, i) => vid(`Answer: ${f.q}`, f.videoUrl, c.jobs[`faq${i}`], `faq${i}`, c.slug)).join("");
      const ship = c.shipping ? `<div class="muted"><b>Send NFC card to:</b> ${esc(c.shipping.name)}, ${esc(c.shipping.address)}, ${esc(c.shipping.city)} ${esc(c.shipping.pin)} · ${esc(c.shipping.phone)}<br>Write this link to the card: <b>${esc(c.link)}</b> · Status: <b>${esc(c.nfcStatus)}</b></div>
        <div class="row"><button class="b" data-act="nfc" data-slug="${esc(c.slug)}" data-st="shipped">Mark NFC shipped</button><button class="b" data-act="nfc" data-slug="${esc(c.slug)}" data-st="delivered">Mark delivered</button></div>` : "";
      const gen = c.genStatus !== "" ? `<div class="media">
          <div class="m"><b>${c.display === "character" ? "Character picked" : "Photo used"}</b>${https(c.charUrl || c.bodyUrl || c.faceUrl) ? `<img src="${esc(c.charUrl || c.bodyUrl || c.faceUrl)}" alt="">` : '<div class="ph">none</div>'}${https(c.voiceUrl) ? `<audio src="${esc(c.voiceUrl)}" controls style="width:100%"></audio>` : ""}${https(c.holoUrl) ? `<a href="${esc(c.holoUrl)}" target="_blank" rel="noopener">Their recording ↗</a>` : ""}</div>
          ${c.display === "character" ? "" : vid("Standing loop", c.idleVideoUrl, c.jobs.idle, "idle", c.slug)}${vid("Greeting", c.greetVideoUrl, c.jobs.greet, "greet", c.slug)}${faqs}</div>
        <div class="row"><input type="text" placeholder="Optional note for a redo, e.g. 'keep the beard', 'less arm movement'" data-note="${esc(c.slug)}" style="flex:1;min-width:240px">
          <button class="b" data-act="refresh" data-slug="${esc(c.slug)}">Check progress</button>
          ${c.genStatus === "failed" ? `<button class="b" data-act="start" data-slug="${esc(c.slug)}">Start videos again</button>` : ""}
          ${c.genStatus !== "live" ? `<button class="b p" data-act="approve" data-slug="${esc(c.slug)}">Approve and go live</button>` : ""}</div>` : "";
      return `<section class="card"><div class="top"><div><b>${esc(c.name)}</b> · ${esc(c.tierName)} · ₹${esc(c.amount)} <span class="pill ${esc(c.genStatus)}">${esc(LABEL[c.genStatus] ?? c.genStatus)}</span></div>
        <div class="muted">${esc(c.phone)} · ${esc(c.email)} · ${c.views} views · <a href="${esc(c.link)}" target="_blank" rel="noopener">open card</a></div></div>
        ${c.genError ? `<div class="bad">${esc(c.genError)}</div>` : ""}${look}${pc}${gen}${ship}</section>`;
    }).join("");
  }

  let catalog = null;
  const tierForm = (t, i) => `<section class="card" data-i="${i}"><div class="grid">
      <label class="f">Plan ID<input type="text" data-k="tierId" value="${esc(t.tierId)}"></label><label class="f">Name<input type="text" data-k="name" value="${esc(t.name)}"></label>
      <label class="f">Price ₹<input type="number" data-k="price" value="${esc(t.price)}"></label><label class="f">Was ₹ (only if really sold at it)<input type="number" data-k="mrp" value="${esc(t.mrp || "")}"></label>
      <label class="f">Order<input type="number" data-k="sortOrder" value="${esc(t.sortOrder)}"></label></div>
    <label class="f">Features (one per line)<textarea data-k="features">${esc(t.features)}</textarea></label>
    <div class="flags">${[["video", "AI video of photo (old)"], ["character", "3D character avatar"], ["faq", "4 answers"], ["nfc", "NFC card"], ["highlight", "Most popular"], ["active", "On sale"]].map(([k, l]) => `<label><input type="checkbox" data-k="${k}" ${t[k] ? "checked" : ""}>${l}</label>`).join("")}</div></section>`;
  const outfitForm = (o, i) => `<section class="card" data-i="${i}"><div class="grid">
      <label class="f">Outfit ID<input type="text" data-k="outfitId" value="${esc(o.outfitId)}"></label><label class="f">Label shown to customers<input type="text" data-k="label" value="${esc(o.label)}"></label>
      <label class="f">Order<input type="number" data-k="sortOrder" value="${esc(o.sortOrder)}"></label></div>
    <label class="f">Men's style: describe the outfit<textarea data-k="promptMen">${esc(o.promptMen)}</textarea></label>
    <label class="f">Women's style<textarea data-k="promptWomen">${esc(o.promptWomen)}</textarea></label>
    <label class="f">Neutral style<textarea data-k="promptNeutral">${esc(o.promptNeutral)}</textarea></label>
    <div class="flags"><label><input type="checkbox" data-k="active" ${o.active ? "checked" : ""}>Offered to customers</label><label><input type="checkbox" data-k="isDefault" ${o.isDefault ? "checked" : ""}>Default</label></div></section>`;
  const readForms = () => [...document.querySelectorAll("#list section[data-i]")].map(sec => {
    const o = {}; sec.querySelectorAll("[data-k]").forEach(el => o[el.dataset.k] = el.type === "checkbox" ? el.checked : el.type === "number" ? Number(el.value) : el.value); return o; });

  /* ---------- Voice lab: photo + voice sample + typed script → talking video ---------- */
  const SAMPLE = {
    en: "Hello, my name is ___. I run my own business and I love meeting new people. Every day I help my customers find exactly what they need. Thank you for taking the time to know me. Let's stay in touch and grow together.",
    hinglish: "Namaste, mera naam ___ hai. Main apna khud ka business chalata hoon aur naye logon se milna mujhe bahut accha lagta hai. Har din main apne customers ki madad karta hoon. Aapka bahut bahut dhanyavaad. Chaliye saath mein aage badhte hain.",
    te: "Namaskaram, naa peru ___. Nenu naa sontha business naduputhunnanu. Kotha vaallani kalavadam naaku chaala ishtam. Prathi roju naa customers ki help chesthanu. Thank you so much, mana contact lo undandi, kalisi grow avudaam.",
  };
  const SCRIPT = {
    en: "Hi, I'm Rajesh. I help families find their dream homes in Hyderabad. Tap save contact below and let's talk.",
    hinglish: "Namaste, main Rajesh hoon. Main Hyderabad mein families ko unka sapno ka ghar dhoondhne mein madad karta hoon. Neeche save contact dabaiye, baat karte hain.",
    te: "Namaskaram, nenu Rajesh. Hyderabad lo families ki vaalla dream home vethakadaniki help chesthanu. Kinda save contact press cheyyandi, maatlaadukundaam.",
  };
  let lab = {photo: "", voice: "", job: null, timer: 0};
  const labHtml = () => `<section class="card"><b>Voice lab</b>
    <p class="muted">Try the "photo + voice + typed script" idea before we build it for customers. Each try makes a short Higgsfield video and uses your Higgsfield credits (roughly $0.40–1 per 10 s at 720p; 480p is cheaper).</p>
    <div class="grid">
      <label class="f">1. Photo (waist-up, facing camera)<input type="file" accept="image/*" id="labPhoto"></label>
      <label class="f">Script language<select id="labLang"><option value="en">English</option><option value="hinglish">Hinglish</option><option value="te">Telugu + English</option></select></label>
      <label class="f">Seconds<input type="number" id="labSec" min="4" max="15" value="10"></label>
      <label class="f">Quality<select id="labRes"><option>720p</option><option>480p</option></select></label>
    </div>
    <div class="m" style="max-width:160px"><img id="labPhotoPrev" alt="" hidden></div>
    <div><b>2. Voice sample.</b> <span class="muted">Read this aloud (20–30 s), in a quiet room:</span><p id="labSample" style="background:#eef4f5;padding:10px;border-radius:8px"></p>
      <div class="row"><button class="b" id="labRec">● Record</button><label class="b">or upload audio<input type="file" accept="audio/*" id="labVoiceFile" hidden></label><span class="muted" id="labVoiceState"></span></div>
      <audio id="labVoicePrev" controls hidden style="width:100%;max-width:420px"></audio></div>
    <label class="f">3. What the hologram should say<textarea id="labScript"></textarea></label>
    <div class="row"><button class="b p" id="labGo">Make talking video</button><span class="muted" id="labState"></span></div>
    <div class="media" id="labOut"></div>
    <details><summary class="muted">Advanced: try another Higgsfield API model</summary>
      <p class="muted">For checking which Higgsfield models your API key can use (e.g. a talking-head or voice model). Use {image}, {audio} and {script} in the body; they're replaced with the uploads above.</p>
      <label class="f">Model path<input type="text" id="labModel" placeholder="bytedance/seedance-2.5/reference-to-video"></label>
      <label class="f">JSON body<textarea id="labBody" style="min-height:120px;font-family:monospace">{"prompt": "The person says: {script}", "image_urls": ["{image}"], "audio_urls": ["{audio}"], "duration": 8, "aspect_ratio": "9:16", "resolution": "480p"}</textarea></label>
      <button class="b" id="labGoAdv">Run this model</button>
    </details></section>`;
  async function publicCall(type, payload) {
    const r = await fetch("/api/rpc", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({type, payload})});
    const j = await r.json(); if (!j.ok) throw new Error(j.error || "Error"); return j.data;
  }
  async function upload(blob, kind) {
    const type = (blob.type || "").split(";")[0];
    const {uploadUrl, publicUrl} = await publicCall("uploadUrl", {kind, mimeType: type});
    const r = await fetch(uploadUrl, {method: "PUT", headers: {"Content-Type": type, "x-upsert": "true"}, body: blob});
    if (!r.ok) throw new Error("Upload failed (" + r.status + ")"); return publicUrl;
  }
  async function wavOf(blob) {
    const ac = new AudioContext(); const buf = await ac.decodeAudioData(await blob.arrayBuffer()); ac.close();
    const rate = 24000, len = Math.floor(buf.duration * rate);
    const off = new OfflineAudioContext(1, len, rate); const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
    const d = (await off.startRendering()).getChannelData(0); let peak = 0; for (const x of d) peak = Math.max(peak, Math.abs(x));
    const g = peak > .01 ? Math.min(4, .95 / peak) : 1, ab = new ArrayBuffer(44 + len * 2), v = new DataView(ab), ws = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    ws(0, "RIFF"); v.setUint32(4, 36 + len * 2, true); ws(8, "WAVE"); ws(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); ws(36, "data"); v.setUint32(40, len * 2, true);
    for (let i = 0; i < len; i++) { const x = Math.max(-1, Math.min(1, d[i] * g)); v.setInt16(44 + i * 2, x < 0 ? x * 32768 : x * 32767, true); }
    return {wav: new Blob([ab], {type: "audio/wav"}), seconds: buf.duration};
  }
  function labInit() {
    const lang = () => $("#labLang").value;
    const fill = () => { $("#labSample").textContent = SAMPLE[lang()]; if (!$("#labScript").dataset.touched) $("#labScript").value = SCRIPT[lang()]; };
    fill(); $("#labLang").onchange = fill; $("#labScript").oninput = () => $("#labScript").dataset.touched = "1";
    $("#labPhoto").onchange = async e => {
      const f = e.target.files[0]; if (!f) return; $("#labState").textContent = "Uploading photo…";
      try { lab.photo = await upload(f, "face"); $("#labPhotoPrev").src = URL.createObjectURL(f); $("#labPhotoPrev").hidden = false; $("#labState").textContent = "Photo ready."; }
      catch (err) { $("#labState").textContent = err.message; }
    };
    const setVoice = async blob => {
      $("#labVoiceState").textContent = "Processing…";
      try { const {wav, seconds} = await wavOf(blob); if (seconds < 5) throw new Error("Too short: read the whole paragraph.");
        lab.voice = await upload(wav, "voice"); $("#labVoicePrev").src = URL.createObjectURL(wav); $("#labVoicePrev").hidden = false;
        $("#labVoiceState").textContent = `Voice ready (${Math.round(seconds)} s).`; }
      catch (err) { $("#labVoiceState").textContent = err.message || "Couldn't read that audio."; }
    };
    let rec = null;
    $("#labRec").onclick = async () => {
      if (rec && rec.state === "recording") { rec.stop(); return; }
      try {
        const st = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}});
        const ch = []; rec = new MediaRecorder(st); rec.ondataavailable = e => ch.push(e.data);
        rec.onstop = () => { st.getTracks().forEach(t => t.stop()); $("#labRec").textContent = "● Record again"; setVoice(new Blob(ch, {type: rec.mimeType})); };
        rec.start(); $("#labRec").textContent = "■ Stop"; $("#labVoiceState").textContent = "Recording… read the paragraph, then tap Stop.";
      } catch { $("#labVoiceState").textContent = "Microphone blocked. Allow it, or upload an audio file."; }
    };
    $("#labVoiceFile").onchange = e => { const f = e.target.files[0]; if (f) setVoice(f); };
    const poll = job => {
      clearInterval(lab.timer); const t0 = Date.now();
      lab.timer = setInterval(async () => {
        try {
          const r = await call("labCheck", {job}); const secs = Math.round((Date.now() - t0) / 1000);
          $("#labState").textContent = `${r.status}… ${secs} s`;
          if (["completed", "failed", "nsfw", "canceled"].includes(r.status)) {
            clearInterval(lab.timer); $("#labGo").disabled = false;
            $("#labState").textContent = r.status === "completed" ? "Done. Play it with sound on." : `${r.status}${r.error ? ": " + r.error : ""}`;
            if (r.url) $("#labOut").insertAdjacentHTML("afterbegin", /\.(mp3|wav|ogg|m4a)(\?|$)/i.test(r.url) ? `<div class="m"><audio src="${esc(r.url)}" controls></audio><a href="${esc(r.url)}" target="_blank" rel="noopener">Open ↗</a></div>`
              : `<div class="m"><video src="${esc(r.url)}" controls playsinline></video><span class="muted">${esc($("#labLang").selectedOptions[0].text)} · ${esc($("#labScript").value.slice(0, 60))}…</span><a href="${esc(r.url)}" target="_blank" rel="noopener">Open ↗</a></div>`);
          }
        } catch (err) { clearInterval(lab.timer); $("#labState").textContent = err.message; $("#labGo").disabled = false; }
      }, 5000);
    };
    $("#labGo").onclick = async () => {
      if (!lab.photo || !lab.voice) { $("#labState").textContent = "Add a photo and a voice sample first."; return; }
      $("#labGo").disabled = true; $("#labState").textContent = "Starting…";
      try { const job = await call("labStart", {imageUrl: lab.photo, audioUrl: lab.voice, script: $("#labScript").value, lang: $("#labLang").value, seconds: $("#labSec").value, resolution: $("#labRes").value}); poll(job); }
      catch (err) { $("#labState").textContent = err.message; $("#labGo").disabled = false; }
    };
    $("#labGoAdv").onclick = async () => {
      const body = $("#labBody").value.replaceAll("{image}", lab.photo).replaceAll("{audio}", lab.voice).replaceAll("{script}", $("#labScript").value.replace(/"/g, "'"));
      $("#labState").textContent = "Starting…";
      try { const job = await call("labStart", {model: $("#labModel").value.trim(), body}); poll(job); }
      catch (err) { $("#labState").textContent = err.message; }
    };
  }

  async function load() {
    $("#list").innerHTML = '<div class="empty">Loading…</div>';
    try {
      if (tab === "plans" || tab === "outfits") {
        catalog = await call("catalog", {});
        const list = tab === "plans" ? catalog.tiers : catalog.outfits;
        $("#list").innerHTML = `<p class="muted">${tab === "plans" ? "Prices include GST if you're registered. Turning a plan off hides it from new customers." : "Customers only see outfits that are switched on. With one outfit, the picker is hidden."}</p>`
          + list.map(tab === "plans" ? tierForm : outfitForm).join("")
          + `<div class="row"><button class="b" id="addRow">+ Add ${tab === "plans" ? "plan" : "outfit"}</button><button class="b p" id="saveCat">Save changes</button><span class="muted" id="saveMsg"></span></div>`;
      } else if (tab === "lab") { $("#list").innerHTML = labHtml(); labInit(); }
      else $("#list").innerHTML = await loadCards();
    } catch (e) { $("#list").innerHTML = `<div class="empty bad">${esc(e.message)}</div>`; }
  }
  $("#tabs").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; tab = b.dataset.f; document.querySelectorAll("#tabs button").forEach(x => x.setAttribute("aria-pressed", x === b)); load(); });
  $("#reload").addEventListener("click", load);
  $("#list").addEventListener("click", async e => {
    if (e.target.id === "addRow") {
      const list = readForms(); list.push(tab === "plans" ? {tierId: "new-plan", name: "New plan", price: 999, features: "", sortOrder: list.length + 1, active: false} : {outfitId: "new-outfit", label: "New outfit", promptMen: "", promptWomen: "", promptNeutral: "", sortOrder: list.length + 1, active: false});
      $("#list").querySelectorAll("section[data-i]").forEach(s => s.remove());
      $("#addRow").parentElement.insertAdjacentHTML("beforebegin", list.map(tab === "plans" ? tierForm : outfitForm).join("")); return;
    }
    if (e.target.id === "saveCat") {
      try { await call(tab === "plans" ? "saveTiers" : "saveOutfits", tab === "plans" ? {tiers: readForms()} : {outfits: readForms()}); $("#saveMsg").textContent = "Saved ✓"; }
      catch (err) { $("#saveMsg").textContent = err.message; } return;
    }
    const b = e.target.closest("button[data-act]"); if (!b) return;
    const slug = b.dataset.slug; b.disabled = true;
    try {
      if (b.dataset.act === "regen") await call("regenerate", {slug, key: b.dataset.key, note: document.querySelector(`[data-note="${CSS.escape(slug)}"]`)?.value || ""});
      else if (b.dataset.act === "nfc") await call("nfc", {slug, status: b.dataset.st});
      else await call(b.dataset.act, {slug});
      await load();
    } catch (err) { b.disabled = false; b.textContent = err.message; }
  });
  load();
}
}
