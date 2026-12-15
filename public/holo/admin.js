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
      <button data-f="all" aria-pressed="false">All paid cards</button><button data-f="plans" aria-pressed="false">Plans & prices</button><button data-f="outfits" aria-pressed="false">Outfits</button>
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

  async function load() {
    $("#list").innerHTML = '<div class="empty">Loading…</div>';
    try {
      if (tab === "plans" || tab === "outfits") {
        catalog = await call("catalog", {});
        const list = tab === "plans" ? catalog.tiers : catalog.outfits;
        $("#list").innerHTML = `<p class="muted">${tab === "plans" ? "Prices include GST if you're registered. Turning a plan off hides it from new customers." : "Customers only see outfits that are switched on. With one outfit, the picker is hidden."}</p>`
          + list.map(tab === "plans" ? tierForm : outfitForm).join("")
          + `<div class="row"><button class="b" id="addRow">+ Add ${tab === "plans" ? "plan" : "outfit"}</button><button class="b p" id="saveCat">Save changes</button><span class="muted" id="saveMsg"></span></div>`;
      } else $("#list").innerHTML = await loadCards();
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
