
{
/* =====================================================================
   1. DOT-MATRIX HOLOGRAM RENDERER
   ===================================================================== */
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const hexRgb = h => { const n = parseInt(String(h || "").replace("#", ""), 16); return isNaN(n) ? {r: 61, g: 255, b: 194} : {r: n >> 16 & 255, g: n >> 8 & 255, b: n & 255}; };
let PROXY = ""; // set to "<site>/_functions/media?u=" so Wix media can be read with CORS

function proxied(u) { return PROXY && /^https:\/\/(static|video|music)\.wixstatic\.com\//.test(u) ? PROXY + encodeURIComponent(u) : u; }
function isLocal(u) { return /^(blob|data):/.test(u); }

function loadImage(src, viaProxy) {
  return new Promise((res) => {
    const im = new Image();
    if (!isLocal(src)) im.crossOrigin = "anonymous";
    im.onload = () => res(im);
    im.onerror = () => (!viaProxy && PROXY && !isLocal(src)) ? loadImage(proxied(src), true).then(res) : res(null);
    im.src = viaProxy ? src : src;
  });
}
function makeVideo(src, loop) {
  const v = document.createElement("video");
  if (!isLocal(src)) v.crossOrigin = "anonymous";
  v.muted = true; v.playsInline = true; v.loop = !!loop; v.preload = "auto";
  v.setAttribute("playsinline", ""); v.src = src;
  return v;
}

/** Generic standing figure for the sample / before a photo is added */
function silhouette() {
  const c = document.createElement("canvas"); c.width = 225; c.height = 400; const x = c.getContext("2d");
  x.fillStyle = "#00ff00"; x.fillRect(0, 0, 225, 400);
  const g = x.createLinearGradient(40, 0, 185, 0); g.addColorStop(0, "#777"); g.addColorStop(.5, "#eee"); g.addColorStop(1, "#666");
  x.fillStyle = g; x.translate(12, 0);
  x.beginPath(); x.ellipse(100, 52, 25, 30, 0, 0, 7); x.fill();
  x.beginPath(); x.moveTo(58, 100); x.quadraticCurveTo(100, 86, 142, 100); x.lineTo(156, 222); x.lineTo(141, 226); x.lineTo(133, 392); x.lineTo(108, 392);
  x.lineTo(102, 262); x.lineTo(98, 262); x.lineTo(92, 392); x.lineTo(67, 392); x.lineTo(59, 226); x.lineTo(44, 222); x.closePath(); x.fill();
  return c;
}

function Holo(canvas, opts = {}) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  const S = {
    color: "#3dffc2", src: null, srcW: 9, srcH: 16, still: null, idle: null, talk: null, audio: null,
    playing: false, amp: 0, watermark: false, limit: 0, ar: false, transparent: false,
    pos: {x: .5, y: .8}, scale: 1, bg: null, bgAge: 0, tainted: false, onTaint: null,
    actx: null, an: null, dest: null, wired: new WeakSet(), endTimer: 0, onEnd: null, endResolve: null, glowAt: -1, glowFor: 2.6, startT: 0,
  };
  const CELL = 5; // px per dot cell at canvas resolution
  const samp = document.createElement("canvas"); const sx = samp.getContext("2d", {willReadFrequently: true});
  const dots = document.createElement("canvas"); const dx = dots.getContext("2d");
  const small = document.createElement("canvas"); const smx = small.getContext("2d");
  const td = new Uint8Array(1024);
  const dust = Array.from({length: 70}, () => ({x: Math.random(), y: Math.random(), s: Math.random() * 1.8 + .6, v: Math.random() * .03 + .01, a: Math.random()}));
  let visible = true;
  new IntersectionObserver(([e]) => visible = e.isIntersecting).observe(canvas);

  function graph(el) {
    if (!S.actx) {
      const AC = window.AudioContext || window.webkitAudioContext; S.actx = new AC();
      S.an = S.actx.createAnalyser(); S.an.fftSize = 1024; S.dest = S.actx.createMediaStreamDestination();
      S.an.connect(S.actx.destination); S.an.connect(S.dest);
    }
    if (el && !S.wired.has(el)) { try { S.actx.createMediaElementSource(el).connect(S.an); S.wired.add(el); } catch (e) {} }
  }

  function figureBox() {
    const ar = S.srcW / S.srcH;
    let fh = H * .66 * S.scale, fw = fh * ar;
    if (fw > W * .9) { fw = W * .9; fh = fw / ar; }
    const cx = W * S.pos.x, feet = H * S.pos.y;
    return {x: cx - fw / 2, y: feet - fh, w: fw, h: fh, cx, feet};
  }

  // background key colour: average of the top corners and mid-sides of the source
  function sampleBg(d, w, h) {
    const pts = [[1, 1], [w - 2, 1], [1, h >> 1], [w - 2, h >> 1], [1, h >> 2], [w - 2, h >> 2]];
    let r = 0, g = 0, b = 0;
    for (const [x, y] of pts) { const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    return {r: r / pts.length, g: g / pts.length, b: b / pts.length};
  }

  function buildDots(src, sw, sh, t, box) {
    const cols = Math.max(20, Math.round(box.w / CELL)), rows = Math.max(30, Math.round(box.h / CELL));
    if (samp.width !== cols || samp.height !== rows) { samp.width = cols; samp.height = rows; }
    // idle "breathing" for still photos
    sx.clearRect(0, 0, cols, rows);
    if (S.src === S.still && !reduce) {
      const br = 1 + Math.sin(t * 1.6) * .006, sway = Math.sin(t * .7) * .004 * cols;
      sx.setTransform(1, 0, 0, br, sway, rows * (1 - br)); sx.drawImage(src, 0, 0, cols, rows); sx.setTransform(1, 0, 0, 1, 0, 0);
    } else sx.drawImage(src, 0, 0, cols, rows);
    let img;
    try { img = sx.getImageData(0, 0, cols, rows); }
    catch (e) { if (!S.tainted) { S.tainted = true; S.onTaint && S.onTaint(); } return null; }
    const d = img.data;
    if (!S.bg || S.bgAge++ > 45) { S.bg = sampleBg(d, cols, rows); S.bgAge = 0; }
    const bg = S.bg, greenBg = bg.g > bg.r + 40 && bg.g > bg.b + 40;
    const n = cols * rows, A = new Float32Array(n), L = new Float32Array(n);
    for (let i = 0, p = 0; p < n; i += 4, p++) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const dr = r - bg.r, dg = g - bg.g, db = b - bg.b;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      let a = Math.min(1, Math.max(0, (dist - 46) / 40));
      if (greenBg && g > Math.max(r, b) + 28) a *= .15;          // chroma spill
      A[p] = a * (d[i + 3] / 255);
      L[p] = (.299 * r + .587 * g + .114 * b) / 255;
    }
    // soft oval fade for photos that aren't on a plain background
    const W2 = cols * CELL, H2 = rows * CELL;
    if (dots.width !== W2 || dots.height !== H2) { dots.width = W2; dots.height = H2; }
    const out = dx.createImageData(W2, H2), o32 = new Uint32Array(out.data.buffer);
    const c = hexRgb(S.color), amp = S.amp;
    const band = ((t * .18) % 1.3) - .15;                     // bright sweeping scan band
    const glitchRow = (!reduce && Math.sin(t * 1.3) > .985) ? Math.floor(Math.random() * rows) : -9;
    for (let y = 0; y < rows; y++) {
      const fy = y / rows;
      const scan = .72 + .28 * Math.sin(y * 1.1 + t * 9) + (Math.abs(fy - band) < .025 ? .6 : 0);
      const shift = (y >= glitchRow && y < glitchRow + 6) ? 3 : 0;
      const fade = Math.min(1, (1 - fy) / .05) * Math.min(1, fy / .02);
      for (let x = 0; x < cols; x++) {
        const p = y * cols + x, a = A[p];
        if (a < .06) continue;
        // edge = this pixel solid, a neighbour transparent → bright outline like the reference
        const e = (x > 0 && A[p - 1] < .3) || (x < cols - 1 && A[p + 1] < .3) || (y > 0 && A[p - cols] < .3) || (y < rows - 1 && A[p + cols] < .3) ? 1 : 0;
        let v = (.18 + .82 * L[p]) * a * scan * fade + e * .85;
        v *= .9 + amp * .5;
        if (v < .04) continue;
        v = Math.min(1.25, v);
        const hi = Math.max(0, v - .7) * 1.6;               // white-hot highlights
        const R = Math.min(255, c.r * v + 255 * hi), G = Math.min(255, c.g * v + 255 * hi), B = Math.min(255, c.b * v + 255 * hi);
        const al = Math.min(255, v * 255) | 0;
        const col = (al << 24) | ((B | 0) << 16) | ((G | 0) << 8) | (R | 0);
        const ox = (x + shift) * CELL, oy = y * CELL;
        if (ox + 3 >= W2) continue;
        // 3x3 dot in a 5x5 cell, with a dimmer centre ring for roundness
        for (let yy = 1; yy < 4; yy++) { const row = (oy + yy) * W2 + ox; o32[row + 1] = col; o32[row + 2] = col; o32[row + 3] = col; }
      }
    }
    dx.putImageData(out, 0, 0);
    return dots;
  }

  function disc(box, t, amp) {
    const cx = box.cx, cy = box.feet, rw = box.w * .62, rh = rw * .2;
    const c = hexRgb(S.color), A = a => `rgba(${c.r},${c.g},${c.b},${a})`;
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    const gl = ctx.createRadialGradient(cx, cy, 2, cx, cy, rw * 1.2);
    gl.addColorStop(0, "rgba(255,255,255,.55)"); gl.addColorStop(.15, A(.55)); gl.addColorStop(.6, A(.1)); gl.addColorStop(1, A(0));
    ctx.fillStyle = gl; ctx.translate(cx, cy); ctx.scale(1, .2); ctx.beginPath(); ctx.arc(0, 0, rw * 1.2, 0, 7); ctx.fill(); ctx.restore();
    ctx.save(); ctx.translate(cx, cy); ctx.scale(1, rh / rw); ctx.globalCompositeOperation = "lighter";
    for (let i = 1; i <= 7; i++) {
      ctx.beginPath(); ctx.arc(0, 0, rw * i / 7, 0, 7);
      ctx.strokeStyle = i === 7 ? A(.9) : A(.22 + (i % 2) * .2 + amp * .2); ctx.lineWidth = i === 7 ? 3 : 2; ctx.stroke();
    }
    ctx.setLineDash([18, 14]); ctx.lineDashOffset = -t * 40; ctx.beginPath(); ctx.arc(0, 0, rw * .82, 0, 7); ctx.strokeStyle = A(.7); ctx.lineWidth = 3; ctx.stroke();
    ctx.setLineDash([]); ctx.beginPath(); ctx.arc(0, 0, rw * .14, 0, 7); ctx.fillStyle = "rgba(220,255,245,.9)"; ctx.fill();
    ctx.restore();
  }

  function beam(box, amp) {
    const c = hexRgb(S.color), A = a => `rgba(${c.r},${c.g},${c.b},${a})`;
    const top = Math.max(0, box.y - box.h * .12), cx = box.cx, bw = box.w * .62;
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    const g = ctx.createLinearGradient(0, box.feet, 0, top);
    g.addColorStop(0, A((S.ar ? .14 : .22) + amp * .15)); g.addColorStop(1, A(0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(cx - bw * .5, box.feet); ctx.lineTo(cx + bw * .5, box.feet);
    ctx.lineTo(cx + box.w * .75, top); ctx.lineTo(cx - box.w * .75, top); ctx.closePath(); ctx.fill(); ctx.restore();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible && !S.playing) return;
    const t = reduce ? 0 : now / 1000;
    // audio level
    if (S.an && S.playing) { S.an.getByteTimeDomainData(td); let s = 0; for (let i = 0; i < td.length; i++) { const v = (td[i] - 128) / 128; s += v * v; } S.amp += (Math.min(1, Math.sqrt(s / td.length) * 4.5) - S.amp) * .35; }
    else if (S.playing) S.amp = .3 + .2 * Math.sin(t * 12) * Math.sin(t * 5);
    else S.amp *= .9;
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, W, H);
    const box = figureBox();
    beam(box, S.amp);
    // dust
    if (!reduce) {
      ctx.save(); ctx.globalCompositeOperation = "lighter"; const c = hexRgb(S.color);
      for (const p of dust) {
        p.y -= p.v / 60; if (p.y < 0) { p.y = 1; p.x = Math.random(); }
        const x = box.cx + (p.x - .5) * box.w * 1.5, y = box.y + p.y * box.h;
        ctx.fillStyle = `rgba(${c.r},${c.g},${c.b},${.25 + .35 * Math.abs(Math.sin(t + p.a * 6))})`;
        ctx.fillRect(x, y, p.s, p.s);
      }
      ctx.restore();
    }
    // the person, as dots
    const src = S.src;
    const ready = src && (src instanceof HTMLVideoElement ? src.readyState >= 2 : true);
    if (ready) {
      const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
      if (sw && sh) { S.srcW = sw; S.srcH = sh; }
      const dc = buildDots(src, sw, sh, t, box);
      if (dc) {
        const flick = reduce ? 1 : (Math.sin(t * 47) > .975 ? .6 : 1);
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        // cheap glow: draw a tiny copy scaled up
        small.width = dc.width >> 3; small.height = dc.height >> 3;
        smx.drawImage(dc, 0, 0, small.width, small.height);
        ctx.globalAlpha = .55 * flick; ctx.imageSmoothingEnabled = true; ctx.drawImage(small, box.x - 4, box.y - 4, box.w + 8, box.h + 8);
        ctx.globalAlpha = flick; ctx.drawImage(dc, box.x, box.y, box.w, box.h);
        ctx.restore();
      }
    }
    disc(box, t, S.amp);
    // save-contact glow cue
    if (S.playing && S.glowAt >= 0 && opts.onGlow) {
      const el = (S.audio && !S.audio.paused) ? S.audio.currentTime : (now - S.startT) / 1000;
      opts.onGlow(el >= S.glowAt && el <= S.glowAt + S.glowFor);
    }
  }
  requestAnimationFrame(frame);

  async function setStill(url) {
    if (!url) { S.still = silhouette(); }
    else { const im = await loadImage(url); S.still = im || silhouette(); }
    S.bg = null; if (!S.idle || S.idle.readyState < 2) S.src = S.still;
  }
  function setIdle(url) {
    if (!url) { S.idle = null; return; }
    S.idle = makeVideo(url, true);
    S.idle.addEventListener("canplay", () => { if (!S.playing) { S.src = S.idle; S.bg = null; } S.idle.play().catch(() => {}); }, {once: true});
    S.idle.load();
  }
  function rest() { S.src = (S.idle && S.idle.readyState >= 2) ? S.idle : S.still; S.bg = null; if (S.idle) S.idle.play().catch(() => {}); }

  function finish() {
    if (!S.playing) return;
    S.playing = false; clearTimeout(S.endTimer);
    if (S.audio) S.audio.pause(); if (S.talk) S.talk.pause();
    opts.onGlow && opts.onGlow(false);
    rest();
    const r = S.endResolve; S.endResolve = null;
    S.onEnd && S.onEnd(S.limitHit); r && r();
  }

  /** Plays one clip: audio url (required) + optional talking video. */
  async function play({audioUrl, videoUrl, glowAt = -1, full = false, seconds = 0}) {
    if (S.playing) finish();
    const a = new Audio(); a.preload = "auto"; if (!isLocal(audioUrl)) a.crossOrigin = "anonymous"; a.src = audioUrl;
    S.audio = a; graph(a); await S.actx.resume();
    let v = null;
    if (videoUrl) { v = makeVideo(videoUrl, false); S.talk = v; }
    S.glowAt = glowAt;
    await a.play();
    if (v) { try { await v.play(); S.src = v; S.bg = null; } catch (e) {} }
    S.playing = true; S.startT = performance.now();
    const dur = isFinite(a.duration) && a.duration > 0 ? a.duration : (seconds || 10);
    const lim = full ? 0 : S.limit; S.limitHit = !!(lim && lim < dur);
    a.onended = finish;
    S.endTimer = setTimeout(finish, (S.limitHit ? lim : dur) * 1000 + 600);
  }

  async function record(clip, onProgress) {
    if (S.playing) finish();
    graph(null); await S.actx.resume();
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...S.dest.stream.getAudioTracks()]);
    const types = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"];
    const mime = types.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    if (!mime) throw new Error("This browser can't record video. Try Chrome or Safari.");
    const rec = new MediaRecorder(stream, {mimeType: mime, videoBitsPerSecond: 5e6});
    const chunks = []; rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    const done = new Promise(r => rec.onstop = () => r(new Blob(chunks, {type: mime.split(";")[0]})));
    rec.start(250); await new Promise(r => setTimeout(r, 900));
    const ended = new Promise(r => S.endResolve = r);
    await play({...clip, full: true});
    const t0 = performance.now(), est = (clip.seconds || 12) + 1.8;
    const tick = setInterval(() => onProgress && onProgress(Math.min(.98, (performance.now() - t0) / 1000 / est)), 200);
    await ended; await new Promise(r => setTimeout(r, 900)); clearInterval(tick); rec.stop();
    const blob = await done; onProgress && onProgress(1);
    return {blob, ext: mime.startsWith("video/mp4") ? "mp4" : "webm"};
  }

  return {S, setStill, setIdle, play, stop: finish, record, setColor(c) { S.color = c; }, figureBox, get playing() { return S.playing; }};
}

/* =====================================================================
   2. STAGE UI (header, socials, buttons, FAQ, AR)
   ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const safeUrl = u => /^https:\/\//i.test(u || "") ? u : "";
const ICONS = {
  youtube: ["#ff2a2a", '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M10 8.5v7l6-3.5z"/></svg>', "YouTube"],
  instagram: ["#e1306c", '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="12" cy="12" r="3.6"/><circle cx="17" cy="7" r=".8" fill="currentColor"/></svg>', "Instagram"],
  facebook: ["#3b82f6", '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 21v-7h2.4l.4-2.9h-2.8V9.3c0-.8.3-1.4 1.4-1.4h1.5V5.3a19 19 0 0 0-2.2-.1c-2.2 0-3.6 1.3-3.6 3.7v2.2H8.2V14h2.4v7z"/></svg>', "Facebook"],
  linkedin: ["#3b9bff", '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 9h-3v11h3zM5 4a1.8 1.8 0 1 0 0 3.6A1.8 1.8 0 0 0 5 4zm4.5 5H12v1.6c.5-.9 1.7-1.8 3.4-1.8 3.4 0 4 2.2 4 5.1V20h-3v-5.3c0-1.3 0-2.9-1.8-2.9s-2.1 1.4-2.1 2.8V20h-3z"/></svg>', "LinkedIn"],
  x: ["#cfd8dc", '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.5 3h3.2l-7 8 8.2 10h-6.4l-5-6.3L4.8 21H1.6l7.5-8.6L1.3 3h6.5l4.5 5.8zm-1.1 16h1.8L7.7 4.9H5.8z"/></svg>', "X"],
  website: ["#3dffc2", '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 3 2.5 15 0 18M12 3c-2.5 3-2.5 15 0 18"/></svg>', "Website"],
};

function wordsOf(s) { return String(s || "").split(/\s+/).filter(Boolean); }
/** seconds into the greeting where "save (contact)" is said, from the script and the recording length */
function glowTime(script, seconds) {
  const w = wordsOf(script).map(x => x.toLowerCase().replace(/[^a-z]/g, ""));
  let i = w.indexOf("save"); if (i < 0) i = w.indexOf("contact"); if (i < 0) i = Math.floor(w.length * .7);
  const speech = Math.max(1, seconds - 1);           // 0.5 s padding each side
  return .5 + speech * (i / Math.max(1, w.length)) - .2;
}

function Stage(mount, cfg) {
  const node = $("#stageTpl").content.firstElementChild.cloneNode(true);
  mount.innerHTML = ""; mount.appendChild(node);
  const canvas = $("canvas", node), saveBtn = $(".save", node), hear = $(".hear", node), arBtn = $(".ar", node);
  const holo = Holo(canvas, {onGlow: on => saveBtn.classList.toggle("glow", on)});
  let data = {}, faqActive = -1, cam = null, locked = false;

  /* keep the hologram standing above the buttons, below the name */
  function layout() {
    if (cam) return;
    const H = node.clientHeight || 1, ctrlTop = $(".ctrl", node).offsetTop / H, hdrBottom = ($(".hdr", node).offsetTop + $(".hdr", node).offsetHeight) / H;
    const feet = Math.max(.5, ctrlTop - .045);
    holo.S.pos = {x: .5, y: feet};
    holo.S.scale = Math.max(.45, Math.min(1, (feet - hdrBottom - .05) / .66));
    $(".soc.l", node).style.bottom = $(".soc.r", node).style.bottom = ((1 - feet) * 100 + 8) + "%";
  }
  new ResizeObserver(layout).observe(node);

  function render(d) {
    data = {...data, ...d};
    $(".tag", node).textContent = data.tagline || "";
    $(".nm", node).textContent = data.name || "Your name";
    holo.setColor(data.color || "#3dffc2");
    // socials: rise out of the disc, then float on both sides
    const list = Object.entries(data.socials || {}).filter(([k, u]) => ICONS[k] && safeUrl(u));
    if (safeUrl(data.website)) list.push(["website", data.website]);
    const left = list.filter((_, i) => i % 2 === 0), right = list.filter((_, i) => i % 2 === 1);
    const html = (arr, side) => arr.map(([k, u], i) => `<a href="${esc(u)}" target="_blank" rel="noopener" aria-label="${ICONS[k][2]}" style="--c:${ICONS[k][0]};--d:${(i * .25 + (side ? .12 : 0)).toFixed(2)}s;--fx:${side ? "-120px" : "120px"};color:${ICONS[k][0]}">${ICONS[k][1]}</a>`).join("");
    $(".soc.l", node).innerHTML = html(left, 0); $(".soc.r", node).innerHTML = html(right, 1);
    // FAQs
    const fq = (data.faqs || []).filter(f => f.q && (f.voiceUrl || f.voiceBlobUrl));
    const box = $(".faqs", node); box.hidden = !fq.length;
    box.innerHTML = fq.map((f, i) => `<button type="button" data-i="${i}" aria-pressed="false">${esc(f.q)}</button>`).join("");
    saveBtn.href = cfg.saveHref || "#";
    requestAnimationFrame(layout);
    if (!cfg.saveHref) saveBtn.removeAttribute("target");
  }
  function greet() {
    const audioUrl = data.voiceUrl; if (!audioUrl) return Promise.resolve();
    setFaq(-1);
    hear.textContent = "■ Stop";
    return holo.play({audioUrl, videoUrl: data.greetVideoUrl || "", glowAt: glowTime(data.script, data.voiceSeconds || 10), seconds: data.voiceSeconds});
  }
  function setFaq(i) { faqActive = i; node.querySelectorAll(".faqs button").forEach(b => b.setAttribute("aria-pressed", +b.dataset.i === i)); }
  holo.S.onEnd = (limitHit) => { hear.textContent = "▶ Tap to hear me"; setFaq(-1); cfg.onEnd && cfg.onEnd(limitHit); };
  hear.addEventListener("click", () => { if (holo.playing) { holo.stop(); return; } greet().catch(() => {}); });
  $(".faqs", node).addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    const i = +b.dataset.i, f = (data.faqs || []).filter(x => x.q && (x.voiceUrl || x.voiceBlobUrl))[i];
    if (holo.playing && faqActive === i) { holo.stop(); return; }
    setFaq(i); hear.textContent = "▶ Tap to hear me";
    holo.play({audioUrl: f.voiceBlobUrl || f.voiceUrl, videoUrl: f.videoUrl || "", seconds: f.voiceSec}).catch(() => {});
    setTimeout(() => setFaq(i), 0);
  });
  if (cfg.onSave) saveBtn.addEventListener("click", e => { if (cfg.onSave(e) === false) e.preventDefault(); });

  /* ---------- AR: rear camera + drag + size + lock ---------- */
  const pill = $(".arpill", node), sizer = $(".sizer", node), range = $("input", sizer);
  arBtn.hidden = !cfg.allowAR;
  arBtn.addEventListener("click", () => cam ? exitAR() : enterAR());
  async function enterAR() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: "environment"}}, audio: false});
      cam = document.createElement("video"); cam.className = "cam"; cam.playsInline = true; cam.muted = true; cam.setAttribute("playsinline", "");
      cam.srcObject = stream; node.prepend(cam); await cam.play();
      node.classList.add("ar"); holo.S.ar = true; pill.hidden = false; sizer.hidden = false; locked = false; updPill();
      arBtn.textContent = "Exit"; arBtn.classList.remove("line");
      const row = $(".arrow", node); row.insertAdjacentHTML("afterbegin", '<button class="btn line lock">🔒 Lock me here</button>');
      $(".lock", node).addEventListener("click", () => { locked = !locked; updPill(); });
      holo.S.pos = {x: .5, y: .72}; holo.S.scale = .8; range.value = 80;
    } catch (e) {
      if (cfg.onARBlocked) cfg.onARBlocked(e); else alertBox("Camera access is needed for this. Allow the camera in your browser settings and try again.");
    }
  }
  function updPill() { pill.textContent = locked ? "Locked · look around" : "Drag me anywhere"; const l = $(".lock", node); if (l) l.textContent = locked ? "✥ Move me" : "🔒 Lock me here"; }
  function exitAR() {
    if (cam) { cam.srcObject && cam.srcObject.getTracks().forEach(t => t.stop()); cam.remove(); cam = null; }
    node.classList.remove("ar"); holo.S.ar = false; pill.hidden = true; sizer.hidden = true;
    const l = $(".lock", node); l && l.remove(); arBtn.textContent = "✦ Put me anywhere"; arBtn.classList.add("line");
    layout();
  }
  range.addEventListener("input", () => holo.S.scale = range.value / 100);
  let drag = null;
  canvas.addEventListener("pointerdown", e => { if (!cam || locked) return; drag = {id: e.pointerId}; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", e => {
    if (!drag) return; const r = canvas.getBoundingClientRect();
    holo.S.pos = {x: Math.min(.95, Math.max(.05, (e.clientX - r.left) / r.width)), y: Math.min(.97, Math.max(.3, (e.clientY - r.top) / r.height + .25))};
  });
  canvas.addEventListener("pointerup", () => drag = null);
  canvas.style.touchAction = "none";

  return {node, holo, render, greet, enterAR, exitAR, get data() { return data; }};
}

function alertBox(msg) { const o = $("#overlay"); o.hidden = false; $("#ovTitle").textContent = msg; $("#ovText").textContent = ""; $(".bar", o).hidden = true; setTimeout(() => { o.hidden = true; $(".bar", o).hidden = false; }, 3500); }

/* =====================================================================
   3. TALKING TO THE SERVER
   ===================================================================== */
async function call(type, payload) {
  const r = await fetch("/api/rpc", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({type, payload})});
  const j = await r.json().catch(() => ({ok: false, error: "Network error. Please try again."}));
  if (!j.ok) throw new Error(j.error || "Something went wrong");
  return j.data;
}
function track(event, data = {}) {
  try {
    const params = {value: data.value, currency: "INR", content_name: data.tier};
    window.fbq && window.fbq("track", event, params, data.id ? {eventID: data.id} : undefined);
    const g = {ViewContent: "view_item", Lead: "generate_lead", InitiateCheckout: "begin_checkout", Purchase: "purchase"}[event];
    window.gtag && window.gtag("event", g, {value: data.value, currency: "INR", transaction_id: data.id});
    const ads = window.HOLO_ADS; if (event === "Purchase" && ads && window.gtag) window.gtag("event", "conversion", {send_to: ads, value: data.value, currency: "INR", transaction_id: data.id});
  } catch {}
}
function send(m) { if (m.type === "track") track(m.event, m.data); }
async function uploadBlob(blob, kind) {
  const {uploadUrl, publicUrl} = await call("uploadUrl", {kind, mimeType: blob.type});
  const r = await fetch(uploadUrl, {method: "PUT", headers: {"Content-Type": blob.type, "x-upsert": "true"}, body: blob});
  if (!r.ok) throw new Error("Upload failed (" + r.status + "). Please try again.");
  return publicUrl;
}

/* ---------- photo quality checks (MediaPipe in the browser, with a basic fallback) ---------- */
const MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0";
const FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";
const POSE_MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
let visionP = null;
function vision() {
  if (!visionP) visionP = Promise.race([
    (async () => {
      const V = await import(MP + "/vision_bundle.mjs");
      const fs = await V.FilesetResolver.forVisionTasks(MP + "/wasm");
      const [face, pose] = await Promise.all([
        V.FaceDetector.createFromOptions(fs, {baseOptions: {modelAssetPath: FACE_MODEL}, runningMode: "IMAGE", minDetectionConfidence: .5}),
        V.PoseLandmarker.createFromOptions(fs, {baseOptions: {modelAssetPath: POSE_MODEL}, runningMode: "IMAGE", numPoses: 2}),
      ]);
      return {face, pose};
    })(),
    new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 15000)),
  ]).catch(() => null);
  return visionP;
}
function imageStats(bmp) {
  const s = Math.min(1, 320 / Math.max(bmp.width, bmp.height)), w = Math.max(8, Math.round(bmp.width * s)), h = Math.max(8, Math.round(bmp.height * s));
  const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d", {willReadFrequently: true}); x.drawImage(bmp, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
  let sum = 0; for (let i = 0, p = 0; p < w * h; i += 4, p++) { L[p] = .299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2]; sum += L[p]; }
  let lap = 0, n = 0; for (let y = 1; y < h - 1; y++) for (let xx = 1; xx < w - 1; xx++) { const p = y * w + xx; const v = 4 * L[p] - L[p - 1] - L[p + 1] - L[p - w] - L[p + w]; lap += v * v; n++; }
  return {mean: sum / (w * h), sharp: lap / Math.max(1, n)};
}
/** kind "face" or "body". Returns {ok, issues:[{level:"block"|"warn"|"ok", text}], method} */
async function checkPhoto(blob, kind) {
  const bmp = await createImageBitmap(blob), out = [], add = (level, text) => out.push({level, text});
  const st = imageStats(bmp);
  const minSide = kind === "face" ? 400 : 700;
  if (Math.min(bmp.width, bmp.height) < minSide) add("block", "The photo is too small. Use a higher-quality photo.");
  if (st.mean < 50) add("block", "The photo is too dark. Take it in better light.");
  else if (st.mean > 225) add("block", "The photo is too bright or washed out.");
  if (st.sharp < 18) add("block", "The photo is blurry. Hold the camera steady.");
  else if (st.sharp < 40) add("warn", "The photo is a little soft. A sharper one gives a better hologram.");
  const v = await vision();
  if (!v) { if (!out.some(i => i.level === "block")) add("warn", "We couldn't run the full photo check on this device. We'll review it by hand."); return finish("basic"); }
  if (kind === "face") {
    const faces = v.face.detect(bmp).detections || [];
    if (!faces.length) add("block", "We can't find a face. Use a clear, front-facing photo.");
    else if (faces.length > 1) add("block", "Only one person, please. Crop out anyone else.");
    else {
      const f = faces[0], bb = f.boundingBox, k = f.keypoints || [];
      if (bb && bb.width / bmp.width < .18) add("block", "Your face is too small in the photo. Move closer or crop it.");
      if (k.length >= 3) { const [re, le, nose] = k; const mid = (re.x + le.x) / 2, eye = Math.abs(le.x - re.x) || 1; if (Math.abs(nose.x - mid) / eye > .35) add("block", "Face the camera straight on, not to the side."); }
    }
  } else {
    const poses = v.pose.detect(bmp).landmarks || [];
    if (!poses.length) add("block", "We can't see a person. Stand in the middle of the photo.");
    else if (poses.length > 1) add("block", "Only you in the photo, please.");
    else {
      const P = poses[0], vis = i => P[i] && (P[i].visibility ?? 1) > .5 && P[i].y > .005 && P[i].y < .995 && P[i].x > .005 && P[i].x < .995;
      if (!vis(0)) add("block", "Your head is cut off or hidden. Show your whole head.");
      if (!vis(27) || !vis(28) || !vis(31) || !vis(32)) add("block", "Your feet are cut off. The photo must show you head to toe.");
      if (!vis(11) || !vis(12) || !vis(23) || !vis(24)) add("block", "Your body isn't fully visible. Stand facing the camera.");
      if (!out.some(i => i.level === "block")) {
        const span = Math.max(P[27].y, P[28].y) - P[0].y;
        if (span < .5) add("block", "You're too far away. Fill more of the photo, head to toe.");
        const sw = Math.abs(P[11].x - P[12].x), torso = Math.abs((P[23].y + P[24].y) / 2 - (P[11].y + P[12].y) / 2) || 1;
        if (sw / torso < .35) add("block", "Face the camera: you seem to be turned sideways.");
        const legs = (P[27].y + P[28].y) / 2 - (P[23].y + P[24].y) / 2;
        if (legs / torso < .9) add("block", "Please stand upright, not sitting.");
      }
    }
  }
  return finish("ai");
  function finish(method) {
    if (!out.length) out.push({level: "ok", text: kind === "face" ? "Great face photo." : "Great: head to toe, facing the camera."});
    return {ok: !out.some(i => i.level === "block"), issues: out, method};
  }
}
function showChecks(el, r) { el.innerHTML = r.issues.map(i => `<li class="${i.level}">${esc(i.text)}</li>`).join(""); }

async function shrink(file, max) {
  const bmp = await createImageBitmap(file); const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); return new Promise(r => c.toBlob(r, "image/jpeg", .9));
}
/** any audio → mono 22.05 kHz WAV, trimmed of long silences, with 0.5 s of silence at each end */
async function toWav(blob, maxSec) {
  const AC = window.AudioContext || window.webkitAudioContext; const ac = new AC();
  const buf = await ac.decodeAudioData(await blob.arrayBuffer()); ac.close && ac.close();
  const rate = 22050, raw = Math.min(Math.floor(buf.duration * rate), maxSec * rate);
  const off = new OfflineAudioContext(1, raw, rate); const s = off.createBufferSource(); s.buffer = buf; s.connect(off.destination); s.start();
  const d = (await off.startRendering()).getChannelData(0);
  let peak = 0; for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  const thr = peak * .06; let a = 0, b = d.length - 1;
  while (a < b && Math.abs(d[a]) < thr) a++; while (b > a && Math.abs(d[b]) < thr) b--;
  a = Math.max(0, a - rate * .08 | 0); b = Math.min(d.length - 1, b + rate * .12 | 0);
  const pad = rate / 2 | 0, len = (b - a + 1) + pad * 2, g = peak > 0 ? Math.min(4, .95 / peak) : 1;
  const ab = new ArrayBuffer(44 + len * 2), v = new DataView(ab), ws = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  ws(0, "RIFF"); v.setUint32(4, 36 + len * 2, true); ws(8, "WAVE"); ws(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); ws(36, "data"); v.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++) { const j = i - pad + a; const x = (j >= a && j <= b) ? Math.max(-1, Math.min(1, d[j] * g)) : 0; v.setInt16(44 + i * 2, x < 0 ? x * 32768 : x * 32767, true); }
  return {wav: new Blob([ab], {type: "audio/wav"}), seconds: len / rate};
}

/* Recorder widget: record on the page or upload; returns {blob,url,seconds} through onChange */
function Recorder(box, maxSec, onChange, label = "Read it aloud") {
  box.innerHTML = `<div class="row"><button class="recbtn" type="button" aria-label="Start recording"><i></i></button>
    <div><div class="rt" style="font:400 22px var(--d)">0:00</div><div class="muted small rs">Tap to record. ${label}.</div></div></div>
    <audio controls hidden style="width:100%"></audio>
    <label class="btn upl" style="justify-self:start;min-height:42px">or upload a voice note<input type="file" accept="audio/*"></label>`;
  const btn = $(".recbtn", box), rt = $(".rt", box), rs = $(".rs", box), player = $("audio", box);
  let mr = null, t0 = 0, timer = 0, chunks = [];
  async function set(blob) {
    rs.textContent = "Processing…";
    try {
      const {wav, seconds} = await toWav(blob, maxSec);
      if (seconds < 2) { rs.textContent = "That was too short. Try again."; return; }
      const url = URL.createObjectURL(wav); player.src = url; player.hidden = false;
      rs.textContent = `Saved, ${Math.round(seconds)} s. Play it back or record again.`;
      onChange({blob: wav, url, seconds});
    } catch { rs.textContent = "That audio couldn't be read. Record here, or upload an MP3/WAV."; }
  }
  btn.addEventListener("click", async () => {
    if (mr && mr.state === "recording") { mr.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}});
      chunks = []; mr = new MediaRecorder(stream); mr.ondataavailable = e => e.data.size && chunks.push(e.data);
      mr.onstop = () => { stream.getTracks().forEach(t => t.stop()); clearInterval(timer); btn.classList.remove("on"); set(new Blob(chunks, {type: mr.mimeType})); };
      mr.start(); t0 = Date.now(); btn.classList.add("on"); rs.textContent = "Recording… tap again to stop.";
      timer = setInterval(() => { const s = (Date.now() - t0) / 1000; rt.textContent = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`; if (s >= maxSec) mr.stop(); }, 250);
    } catch { rs.textContent = "The microphone isn't available here. Record a voice note on your phone and upload it."; }
  });
  $("input", box).addEventListener("change", e => { const f = e.target.files[0]; if (f) set(f); });
}

/* =====================================================================
   4. INIT (config is written into the page by the server)
   ===================================================================== */
{
  const cfg = window.HOLO_INIT || {};
  $("#loading").hidden = true;
  const site = String(cfg.appUrl || location.origin).replace(/\/$/, "");
  if (cfg.mode === "card") initCard(cfg, site); else initCreate(cfg, site);
}

/* ---------- payment windows ---------- */
function razorpayPay(co) {
  return new Promise(resolve => {
    if (!window.Razorpay) { resolve({status: "Failed"}); return; }
    const rz = new window.Razorpay({
      key: co.keyId, amount: co.amountPaise, currency: "INR", order_id: co.orderId, name: "HoloCard", description: co.description,
      prefill: co.prefill, theme: {color: "#3dffc2"},
      handler: r => resolve({status: "Successful", paymentId: r.razorpay_payment_id, signature: r.razorpay_signature}),
      modal: {ondismiss: () => resolve({status: "Cancelled"})},
    });
    rz.open();
  });
}
function demoPay(co) {
  return new Promise(resolve => {
    const o = $("#overlay"); o.hidden = false; $(".bar", o).hidden = true;
    $("#ovTitle").textContent = `Test payment: ₹${(co.amountPaise / 100).toLocaleString("en-IN")}`;
    $("#ovText").innerHTML = 'Demo mode: no money is taken.<div class="row" style="justify-content:center;margin-top:14px"><button class="btn gold" id="dpOk">Pay (test)</button><button class="btn" id="dpNo">Cancel</button></div>';
    const done = status => { o.hidden = true; $(".bar", o).hidden = false; resolve({status, paymentId: "demo_pay", signature: ""}); };
    $("#dpOk").onclick = () => done("Successful"); $("#dpNo").onclick = () => done("Cancelled");
  });
}

/* ======================= CREATE ======================= */
function initCreate(cfg, site) {
  $("#createView").hidden = false;
  const tiers = (cfg.tiers || []);
  const preview = cfg.previewSeconds || 5;
  document.querySelectorAll(".pSec").forEach(e => e.textContent = preview);
  const COLORS = ["#3dffc2", "#5ef2ff", "#b28bff", "#ffb24d", "#ff6fb5"];
  const SOCIALS = [["linkedin", "LinkedIn"], ["instagram", "Instagram"], ["x", "X (Twitter)"], ["youtube", "YouTube"], ["facebook", "Facebook"]];
  const OUTFITS = (cfg.outfits && cfg.outfits.length ? cfg.outfits : [{outfitId: "business-formal", label: "Business formals", isDefault: true}]).map(o => [o.outfitId, o.label, o.isDefault]);
  const STYLES = [["men", "Men's"], ["women", "Women's"], ["neutral", "Neutral"]];
  const BUILDS = [["slim", "Slim"], ["average", "Average"], ["athletic", "Athletic"], ["broad", "Broad"], ["plus", "Plus-size"]];
  const DEFAULT_Q = ["What do you do?", "How can you help me?", "Where can I find you?", "Where do I start?"];
  const st = {tier: (tiers.find(t => t.tierId === cfg.preselect) || tiers.find(t => t.highlight) || tiers[0] || {}).tierId,
    face: null, body: null, look: "", outfit: (OUTFITS.find(o => o[2]) || OUTFITS[0])[0], style: "", build: "", voice: null, color: COLORS[0], faqs: DEFAULT_Q.map(q => ({q, voice: null})), lead: null, uploaded: {}, draft: null};
  const tier = () => tiers.find(t => t.tierId === st.tier) || {};

  const stage = Stage($("#cStageMount"), {allowAR: false, saveHref: "", onSave: () => false, onEnd: hit => { if (hit) $("#cNote").textContent = `That's your free ${preview}-second preview. Unlock to hear it all.`; }});
  stage.holo.S.limit = preview;
  stage.node.insertAdjacentHTML("beforeend", `<div class="wm"><span>HOLOCARD PREVIEW<br>HOLOCARD PREVIEW<br>HOLOCARD PREVIEW<br>HOLOCARD PREVIEW</span></div><span class="prevtag">PREVIEW</span>`);
  stage.holo.setStill("");

  const val = id => $("#" + id).value.trim();
  $("#script").value = "Hey, I'm Aarav! Thanks for scanning my card. I help small businesses grow online, so tap save contact right down here and let's build something together.";
  function sync() {
    const socials = {}; SOCIALS.forEach(([k]) => { const u = val("s_" + k); if (/^https:\/\//i.test(u)) socials[k] = u; });
    const d = {name: val("name"), tagline: val("tagline"), title: val("title"), company: val("company"), email: val("email"), website: val("website"), phone: val("phone"),
      script: val("script"), color: st.color, socials, voiceUrl: st.voice?.url || "", voiceSeconds: st.voice?.seconds || 0,
      faqs: tier().faq ? st.faqs.map(f => ({q: f.q, voiceBlobUrl: f.voice?.url || "", voiceSec: f.voice?.seconds || 0})) : []};
    stage.render(d);
    const wc = wordsOf(d.script).length; $("#scriptHint").textContent = `${wc} words ≈ ${Math.round(wc * .38)} seconds.`;
    return d;
  }

  /* steps (FAQ step only for plans that include it) */
  const ALL = [["plan", "1 · Plan"], ["photo", "2 · Photo"], ["voice", "3 · Voice"], ["details", "4 · Details"], ["faq", "Answers"], ["pay", "Unlock"]];
  let steps = [], cur = 0;
  function buildSteps() {
    steps = ALL.filter(([k]) => k !== "faq" || tier().faq);
    $("#stepper").innerHTML = steps.map(([k, l], i) => `<button type="button" data-i="${i}">${l.replace(/^\d · /, (i + 1) + " · ").replace(/^Answers|^Unlock/, m => (i + 1) + " · " + m)}</button>`).join("");
    go(Math.min(cur, steps.length - 1), true);
  }
  function go(i, force) {
    if (!force && i > cur) for (let j = cur; j < i; j++) if (!validate(steps[j][0])) { i = j; break; }
    cur = i; const key = steps[i][0];
    document.querySelectorAll("[data-panel]").forEach(p => p.hidden = p.dataset.panel !== key);
    document.querySelectorAll("#stepper button").forEach((b, j) => { b.toggleAttribute("aria-current", j === i); if (j === i) b.setAttribute("aria-current", "step"); b.classList.toggle("done", j < i); });
    if (key === "pay") { send({type: "track", event: "ViewContent"}); $("#liveNote").hidden = !tier().video; $("#shipBox").hidden = !tier().nfc; if (!val("sName")) $("#sName").value = val("name"); if (!val("sPhone")) $("#sPhone").value = val("phone"); const t = tier(); $("#checkout").textContent = t.price ? `Unlock for ₹${Number(t.price).toLocaleString("en-IN")}` : "Unlock my card"; }
    window.scrollTo({top: 0, behavior: "smooth"});
  }
  function err(key, msg) { const e = $("#e-" + key); if (e) e.textContent = msg || ""; return !msg; }
  function validate(key) {
    if (key === "photo") {
      if (!st.face && !st.body) return err("photo", "Add a face photo to continue.");
      if (!st.look) return err("photo", "Make your full-body look and pick one, or use your own full-length photo.");
      return err("photo");
    }
    if (key === "voice") { if (!st.voice) return err("voice", "Record or upload your greeting."); if (!val("script")) return err("voice", "Type what you say, for the captions and the pointing moment."); return err("voice"); }
    if (key === "details") { if (!val("email") && !val("phone")) return err("details", "Add an email or phone."); return err("details"); }
    if (key === "faq") { const ok = st.faqs.every(f => f.q.trim() && f.voice); return ok ? err("faq") : err("faq", "Add a question and a recorded answer for all 4."); }
    return true;
  }
  document.addEventListener("click", e => {
    if (e.target.closest("[data-next]")) go(cur + 1);
    if (e.target.closest("[data-prev]")) go(cur - 1, true);
    const sb = e.target.closest("#stepper button"); if (sb) go(+sb.dataset.i, +sb.dataset.i < cur);
  });

  /* plan */
  function renderPlans() {
    $("#plans").innerHTML = tiers.map(t => `<label class="plan"><input type="radio" name="plan" value="${esc(t.tierId)}" ${t.tierId === st.tier ? "checked" : ""}>
      <b>${esc(t.name)}</b><span class="pr">₹${Number(t.price).toLocaleString("en-IN")}${t.mrp ? `<s>₹${Number(t.mrp).toLocaleString("en-IN")}</s>` : ""}</span>
      ${t.highlight ? '<span class="pop">Most popular</span>' : ""}
      <ul>${String(t.features || "").split("\n").filter(Boolean).map(f => `<li>${esc(f)}</li>`).join("")}</ul></label>`).join("");
  }
  $("#plans").addEventListener("change", e => { if (e.target.name === "plan") { st.tier = e.target.value; buildSteps(); sync(); } });
  renderPlans();

  /* photo + full-body look */
  function chips(id, list, key) {
    $("#" + id).innerHTML = list.map(([k, l]) => `<button type="button" data-k="${esc(k)}" aria-pressed="${k === st[key]}">${esc(l)}</button>`).join("");
    $("#" + id).addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; st[key] = b.dataset.k; document.querySelectorAll(`#${id} button`).forEach(x => x.setAttribute("aria-pressed", x === b)); });
  }
  chips("styles", STYLES, "style"); chips("builds", BUILDS, "build"); chips("outfits", OUTFITS, "outfit");
  $("#outfitWrap").hidden = OUTFITS.length < 2; // with one outfit there's nothing to choose
  $("#fFace").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return; err("photo");
    try { const blob = await shrink(f, 1000); st.face = {blob, url: URL.createObjectURL(blob)}; delete st.uploaded.face; st.faceOk = false;
      const d = $("#dFace"); d.classList.add("has"); d.style.backgroundImage = `url("${st.face.url}")`; $("span", d).innerHTML = "<strong>Checking…</strong>";
      $("#faceChecks").innerHTML = '<li class="warn">Checking your photo…</li>';
      const r = await checkPhoto(blob, "face"); st.faceOk = r.ok; showChecks($("#faceChecks"), r);
      $("span", d).innerHTML = r.ok ? "<strong>✓ Looks good</strong>tap to change" : "<strong>Try another photo</strong>tap to change";
      if (!st.look && r.ok) await stage.holo.setStill(st.face.url);
    } catch { err("photo", "That photo couldn't be read. Try a JPG or PNG."); }
  });
  $("#fBody").addEventListener("change", async e => {
    const f = e.target.files[0]; if (!f) return; err("photo");
    try {
      const blob = await shrink(f, 1600); st.body = {blob, url: URL.createObjectURL(blob)}; delete st.uploaded.body; st.bodyCheck = null; $("#useBody").disabled = true;
      const d = $("#dBody"); d.classList.add("has"); d.style.backgroundImage = `url("${st.body.url}")`; $("span", d).innerHTML = "<strong>Checking…</strong>";
      $("#bodyChecks").innerHTML = '<li class="warn">Checking your photo… (first time takes a few seconds)</li>';
      const r = await checkPhoto(blob, "body"); st.bodyCheck = r; showChecks($("#bodyChecks"), r);
      $("span", d).innerHTML = r.ok ? "<strong>✓ This photo works</strong>tap to change" : "<strong>This photo won't work</strong>tap to try another";
      $("#useBody").disabled = !r.ok;
    } catch { err("photo", "That photo couldn't be read. Try a JPG or PNG."); }
  });
  function needLead() {
    if (!val("name") || !val("phone")) return "Add your name and mobile number first.";
    if (!$("#consent").checked) return "Please confirm the photo is of you.";
    return "";
  }
  let pollT = 0;
  async function startLooks(choice, upload) {
    $("#makeLook").disabled = true; $("#useBody").disabled = true; $("#lookState").textContent = "Uploading your photo…";
    try {
      const lead = {name: val("name"), phone: val("phone"), consent: true};
      if (upload === "face") { if (!st.uploaded.face) st.uploaded.face = await uploadBlob(st.face.blob, "face"); lead.faceUrl = st.uploaded.face; }
      else { if (!st.uploaded.body) st.uploaded.body = await uploadBlob(st.body.blob, "body"); lead.bodyUrl = st.uploaded.body; if (st.uploaded.face) lead.faceUrl = st.uploaded.face; }
      st.lead = await call("saveLead", {lead, existing: st.lead || st.draft}); st.draft = st.lead;
      send({type: "track", event: "Lead"});
      $("#lookState").textContent = upload === "face" ? "Creating your full-body look… about 20–40 seconds." : "Preparing your photo for the hologram… about 20 seconds.";
      await call("generateLook", {slug: st.lead.slug, token: st.lead.token, choice});
      $("#looks").insertAdjacentHTML("beforeend", '<div class="ph">Creating…</div>'.repeat(upload === "face" ? 2 : 1));
      clearInterval(pollT);
      pollT = setInterval(async () => {
        try {
          const s = await call("lookStatus", {slug: st.lead.slug, token: st.lead.token});
          renderLooks(s.looks, s.pending);
          if (!s.pending) { clearInterval(pollT); $("#makeLook").disabled = s.left <= 0; $("#useBody").disabled = !(st.bodyCheck && st.bodyCheck.ok) || s.left <= 0;
            $("#lookState").textContent = s.looks.length ? `Tap the one you like.${s.left ? " You can try again if you want." : ""}` : "That didn't work. Please try again."; }
        } catch (e) { clearInterval(pollT); $("#lookState").textContent = e.message; $("#makeLook").disabled = false; }
      }, 3500);
    } catch (e) { $("#lookState").textContent = ""; err("photo", e.message); $("#makeLook").disabled = false; $("#useBody").disabled = !(st.bodyCheck && st.bodyCheck.ok); }
  }
  $("#makeLook").addEventListener("click", () => {
    err("photo");
    if (!st.face) return err("photo", "Add your face photo first.");
    if (!st.faceOk) return err("photo", "Please use a photo that passes the checks.");
    const n = needLead(); if (n) return err("photo", n);
    if (!st.style) return err("photo", "Choose a style: Men's, Women's or Neutral.");
    if (!st.build) return err("photo", "Choose your body build, so the hologram looks like you.");
    startLooks({outfitId: st.outfit, style: st.style, build: st.build}, "face");
  });
  $("#useBody").addEventListener("click", () => {
    err("photo");
    if (!st.bodyCheck || !st.bodyCheck.ok) return err("photo", "Please use a photo that passes the checks.");
    const n = needLead(); if (n) return err("photo", n);
    startLooks({mode: "cleanup", check: {ok: st.bodyCheck.ok, method: st.bodyCheck.method, issues: st.bodyCheck.issues.map(i => i.text)}}, "body");
  });
  function renderLooks(looks, pending) {
    $("#looks").innerHTML = looks.map(u => `<button type="button" data-u="${esc(u)}" aria-pressed="${u === st.look}" style="background-image:url('${esc(u)}')" aria-label="Choose this look"></button>`).join("") + '<div class="ph">Creating…</div>'.repeat(pending);
  }
  $("#looks").addEventListener("click", async e => {
    const b = e.target.closest("button[data-u]"); if (!b) return;
    st.look = b.dataset.u;
    document.querySelectorAll("#looks button").forEach(x => x.setAttribute("aria-pressed", x === b));
    await stage.holo.setStill(st.look); err("photo");
  });

  /* voice */
  Recorder($('[data-rec="greet"]'), 30, v => { st.voice = v; delete st.uploaded.voice; sync(); }, "Read your greeting aloud");

  /* details */
  $("#socialInputs").innerHTML = SOCIALS.map(([k, l]) => `<label class="field">${l}<input id="s_${k}" type="url" placeholder="https://" maxlength="200"></label>`).join("");
  $("#swatches").innerHTML = COLORS.map(c => `<button class="sw" type="button" data-c="${c}" style="background:${c}" aria-label="Colour ${c}" aria-pressed="${c === st.color}"></button>`).join("");
  $("#swatches").addEventListener("click", e => { const b = e.target.closest(".sw"); if (!b) return; st.color = b.dataset.c; document.querySelectorAll(".sw").forEach(x => x.setAttribute("aria-pressed", x === b)); sync(); });
  document.querySelectorAll("#createView input, #createView textarea").forEach(i => i.addEventListener("input", sync));

  /* FAQ answers */
  $("#faqRows").innerHTML = st.faqs.map((f, i) => `<div class="faqrow"><label class="field">Question ${i + 1}<input data-q="${i}" maxlength="40" value="${esc(f.q)}"></label><div class="rec" data-fr="${i}"></div></div>`).join("");
  st.faqs.forEach((f, i) => Recorder($(`[data-fr="${i}"]`), 20, v => { f.voice = v; f.uploaded = ""; sync(); }, "Answer in a few sentences"));
  $("#faqRows").addEventListener("input", e => { const i = e.target.dataset.q; if (i != null) { st.faqs[i].q = e.target.value; sync(); } });

  /* checkout */
  const ov = (t, x, p) => { $("#overlay").hidden = false; $("#ovTitle").textContent = t; $("#ovText").textContent = x || ""; $("#ovBar").style.width = Math.round((p || 0) * 100) + "%"; };
  $("#checkout").addEventListener("click", async () => {
    for (let j = 0; j < steps.length - 1; j++) if (!validate(steps[j][0])) { go(j, true); return; }
    const t = tier();
    if (t.nfc && !(val("sName") && val("sAddr") && val("sCity") && /^\d{6}$/.test(val("sPin")) && val("sPhone"))) return err("pay", "Fill in the delivery address (6-digit PIN).");
    err("pay"); $("#checkout").disabled = true;
    try {
      const jobs = [];
      if (st.face && !st.uploaded.face) jobs.push(["face", st.face.blob, "face.jpg"]);
      if (!st.uploaded.voice) jobs.push(["voice", st.voice.blob, "greeting.wav"]);
      if (t.faq) st.faqs.forEach((f, i) => { if (!f.uploaded) jobs.push(["faq" + i, f.voice.blob, `answer-${i + 1}.wav`]); });
      for (let i = 0; i < jobs.length; i++) {
        const [k, blob, name] = jobs[i]; ov("Uploading your files…", "Please keep this page open.", i / jobs.length * .9);
        const url = await uploadBlob(blob, k.startsWith("faq") ? "answer" : k);
        if (k.startsWith("faq")) st.faqs[+k.slice(3)].uploaded = url; else st.uploaded[k] = url;
      }
      ov("Opening secure payment…", "", 1);
      const d = sync();
      send({type: "track", event: "InitiateCheckout", data: {value: t.price, tier: t.tierId}});
      const draft = {...d, faceUrl: st.uploaded.face || "", bodyUrl: st.look || "", voiceUrl: st.uploaded.voice, voiceSeconds: st.voice.seconds,
        faqs: t.faq ? st.faqs.map(f => ({q: f.q, voiceUrl: f.uploaded, voiceSec: f.voice.seconds})) : [],
        shipping: t.nfc ? {name: val("sName"), address: val("sAddr"), city: val("sCity"), pin: val("sPin"), phone: val("sPhone")} : null};
      const co = await call("checkout", {draft, tierId: t.tierId, existing: st.draft});
      st.draft = {slug: co.slug, token: co.token};
      $("#overlay").hidden = true;
      const pay = co.demo ? await demoPay(co) : await razorpayPay(co);
      if (pay.status !== "Successful") { err("pay", pay.status === "Cancelled" ? "Payment cancelled. You can try again any time." : "The payment didn't go through. Please try again."); return; }
      ov("Confirming payment…", "", 1);
      const res = await call("confirmPayment", {orderId: co.orderId, paymentId: pay.paymentId, signature: pay.signature});
      track("Purchase", {value: res.amount, tier: res.tierId, id: co.orderId});
      // record the full greeting as a shareable video (no watermark) and attach it
      ov("Making your video…", "Recording your hologram with your voice.", 0);
      try {
        stage.node.querySelector(".wm")?.remove(); stage.node.querySelector(".prevtag")?.remove();
        const {blob, ext} = await stage.holo.record({audioUrl: st.voice.url, glowAt: glowTime(d.script, st.voice.seconds), seconds: st.voice.seconds}, p => $("#ovBar").style.width = Math.round(p * 80) + "%");
        ov("Saving your video…", "", .85);
        const url = await uploadBlob(blob, "video");
        await call("saveVideo", {slug: res.slug, token: res.token, videoUrl: url});
      } catch (e) { console.warn(e); }
      ov("Done!", "Opening your card…", 1);
      location.href = `/c/${encodeURIComponent(res.slug)}?k=${encodeURIComponent(res.token)}&new=1`;
    } catch (e) { $("#overlay").hidden = true; err("pay", e.message || "Something went wrong. Please try again."); }
    finally { $("#checkout").disabled = false; }
  });

  buildSteps(); sync();
}

/* ======================= CARD ======================= */
async function initCard(cfg, site) {
  $("#cardView").hidden = false;
  let card = cfg.card, owner = false;
  if (cfg.ownerToken) { try { const c = await call("cardOwner", {slug: cfg.slug, token: cfg.ownerToken}); if (c) { card = c; owner = true; } } catch {} }
  if (!card) { $("#cardView").innerHTML = '<p class="muted" style="text-align:center;padding:60px 20px">This card isn\'t available.</p>'; return; }
  const link = site + "/c/" + card.slug;
  $("#makeOwn").href = cfg.makeOwnUrl || "/create";
  const stage = Stage($("#kStageMount"), {
    allowAR: true,
    saveHref: `/api/vcard/${encodeURIComponent(card.slug)}`,
    onARBlocked: () => alertBox("Please allow the camera for this site to place the hologram in your room."),
  });
  function apply() {
    stage.render(card);
    stage.holo.setStill(card.bodyUrl || card.faceUrl);
    if (card.idleVideoUrl) stage.holo.setIdle(card.idleVideoUrl);
  }
  // If Wix media can't be read directly, switch to the CORS proxy once.
  stage.holo.S.onTaint = () => { if (!PROXY) return; const c = {...card};
    ["bodyUrl", "faceUrl", "voiceUrl", "idleVideoUrl", "greetVideoUrl"].forEach(k => c[k] && (c[k] = proxied(c[k])));
    c.faqs = (c.faqs || []).map(f => ({...f, voiceUrl: f.voiceUrl && proxied(f.voiceUrl), videoUrl: f.videoUrl && proxied(f.videoUrl)}));
    card = c; stage.holo.S.tainted = false; apply(); };
  apply();
  if (cfg.autoAR) setTimeout(() => stage.enterAR(), 300);
  if (!owner) return;

  $("#ownerBox").hidden = false; $("#kLink").value = link;
  $("#kWa").href = "https://wa.me/?text=" + encodeURIComponent(`Here's my hologram business card 👋 ${link}`);
  $("#kCopy").addEventListener("click", async () => { try { await navigator.clipboard.writeText(link); } catch { $("#kLink").select(); document.execCommand && document.execCommand("copy"); } $("#kCopy").textContent = "Copied ✓"; });
  try { const q = qrcode(0, "M"); q.addData(link); q.make(); const url = q.createDataURL(8, 2); $("#qrImg").src = url; $("#qrDl").href = url; } catch { $("#qrBox").hidden = true; }
  function renderOwner() {
    const paid = card.status === "paid";
    $("#kStatus").textContent = paid ? "Active" : "Payment pending"; $("#kStatus").className = "pill " + (paid ? "ok" : "wait");
    const g = card.genStatus;
    $("#kNote").textContent = !paid ? "Confirming your payment… this page updates by itself."
      : card.plan?.video && g !== "live" ? "Your live hologram (real movement + lip-sync) is being made. It's usually ready within 24 hours; your card updates by itself. Until then visitors see this version."
      : card.plan?.nfc ? "Your NFC card will be programmed with your link and posted to you." : "Share your link or QR code. Visitors can save you in one tap.";
    $("#vidLink").hidden = !card.videoUrl; if (card.videoUrl) $("#vidLink").href = card.videoUrl;
    $("#vidMake").textContent = card.videoUrl ? "Make it again" : "Make my video";
  }
  renderOwner();
  const waiting = () => card.status !== "paid" || (card.plan?.video && card.genStatus !== "live");
  if (waiting()) { const t = setInterval(async () => { try { const c = await call("cardOwner", {slug: card.slug, token: cfg.ownerToken}); if (c) window.__onCardUpdate(c); if (!waiting()) clearInterval(t); } catch {} }, 15000); }
  window.__onCardUpdate = c => { const wasLive = card.genStatus === "live"; card = {...card, ...c}; renderOwner(); if (!wasLive && c.genStatus === "live") apply(); };
  $("#vidMake").addEventListener("click", async () => {
    $("#vidMake").disabled = true; $("#vidNote").textContent = "Recording… keep this tab open.";
    try {
      const {blob, ext} = await stage.holo.record({audioUrl: card.voiceUrl, videoUrl: card.greetVideoUrl || "", glowAt: glowTime(card.script, card.voiceSeconds || 10), seconds: card.voiceSeconds}, p => $("#vidNote").textContent = `Recording… ${Math.round(p * 100)}%`);
      $("#vidNote").textContent = "Saving…"; const url = await uploadBlob(blob, "video");
      await call("saveVideo", {slug: card.slug, token: cfg.ownerToken, videoUrl: url}); card.videoUrl = url; renderOwner();
      $("#vidNote").textContent = "Saved. Open it, then Share or Save to keep it on your phone.";
    } catch (e) { $("#vidNote").textContent = e.message || "Couldn't make the video."; }
    finally { $("#vidMake").disabled = false; }
  });
}
}
