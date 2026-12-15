
{
/* =====================================================================
   1. HOLOGRAM RENDERER
   Draws the real person (video or still) as a hologram: real colours mixed
   with the tint, fine scanlines, a glowing rim, grain, flicker and the odd
   glitch, standing on a ring disc in a light beam.
   Sources are either "stacked" (left half colour, right half a grey mask made
   on the customer's phone) or ordinary images/videos on a plain backdrop,
   which are keyed by colour.
   ===================================================================== */
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const hexRgb = h => { const n = parseInt(String(h || "").replace("#", ""), 16); return isNaN(n) ? {r: 61, g: 255, b: 194} : {r: n >> 16 & 255, g: n >> 8 & 255, b: n & 255}; };
const isLocal = u => /^(blob|data):/.test(u || "");
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
// On older iPhones, sound routed through Web Audio is muted by the silent switch, so skip the level meter there.
const METER_OK = !IOS || !!navigator.audioSession;

function loadImage(src) {
  return new Promise(res => {
    const im = new Image();
    if (!isLocal(src)) im.crossOrigin = "anonymous";
    im.onload = () => res(im); im.onerror = () => res(null); im.src = src;
  });
}
function makeVideo(src, loop) {
  const v = document.createElement("video");
  if (!isLocal(src)) v.crossOrigin = "anonymous";
  v.muted = true; v.playsInline = true; v.loop = !!loop; v.preload = "auto";
  v.setAttribute("playsinline", ""); v.setAttribute("muted", ""); v.src = src;
  return v;
}

/** Generic standing figure shown before the customer has recorded */
function silhouette() {
  const c = document.createElement("canvas"); c.width = 225; c.height = 400; const x = c.getContext("2d");
  x.fillStyle = "#00ff00"; x.fillRect(0, 0, 225, 400);
  const g = x.createLinearGradient(40, 0, 185, 0); g.addColorStop(0, "#666"); g.addColorStop(.5, "#ddd"); g.addColorStop(1, "#555");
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
    color: "#3dffc2", src: null, srcStacked: false, srcW: 9, srcH: 16, still: null, stillStacked: false, idle: null, talk: null, audio: null,
    playing: false, amp: 0, limit: 0, ar: false, framing: "full", look: "holo", yaw: 0, yawT: 0,
    pos: {x: .5, y: .8}, scale: 1, bg: null, bgAge: 0, tainted: false, onTaint: null,
    actx: null, an: null, dest: null, wired: new WeakSet(), endTimer: 0, onEnd: null, endResolve: null, glowAt: -1, glowFor: 2.6, startT: 0,
  };
  const col = document.createElement("canvas"), cx2 = col.getContext("2d", {willReadFrequently: true});
  const msk = document.createElement("canvas"), mx2 = msk.getContext("2d", {willReadFrequently: true});
  const out = document.createElement("canvas"), ox2 = out.getContext("2d");
  const small = document.createElement("canvas"), smx = small.getContext("2d");
  const td = new Uint8Array(1024);
  const NOISE = new Float32Array(8192).map(() => Math.random() - .5);
  const dust = Array.from({length: 60}, () => ({x: Math.random(), y: Math.random(), s: Math.random() * 1.8 + .6, v: Math.random() * .03 + .01, a: Math.random()}));
  let visible = true, frameNo = 0, Abuf = new Float32Array(1);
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
    const tall = S.framing === "full" ? .68 : S.framing === "knees" ? .64 : .56;
    let fh = H * tall * S.scale, fw = fh * ar;
    if (fw > W * .92) { fw = W * .92; fh = fw / ar; }
    const cx = W * S.pos.x, feet = H * S.pos.y;
    // a cut-off figure (knees/waist) floats a little above the disc and fades into the beam
    const lift = S.framing === "full" ? 0 : fh * .06;
    return {x: cx - fw / 2, y: feet - fh - lift, w: fw, h: fh, cx, feet};
  }

  function sampleBg(d, w, h) {
    const pts = [[1, 1], [w - 2, 1], [1, h >> 1], [w - 2, h >> 1], [1, h >> 2], [w - 2, h >> 2]];
    let r = 0, g = 0, b = 0;
    for (const [x, y] of pts) { const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    return {r: r / pts.length, g: g / pts.length, b: b / pts.length};
  }

  /* one hologram frame of the person at work resolution */
  function buildHolo(src, stacked, sw, sh, t, box) {
    let cols = Math.max(40, Math.round(box.w / 1.35)), rows = Math.max(70, Math.round(box.h / 1.35));
    const cap = 240000; if (cols * rows > cap) { const k = Math.sqrt(cap / (cols * rows)); cols = Math.round(cols * k); rows = Math.round(rows * k); }
    if (col.width !== cols || col.height !== rows) { col.width = msk.width = out.width = cols; col.height = msk.height = out.height = rows; }
    const still = !(src instanceof HTMLVideoElement);
    const breathe = still && !reduce;
    const br = breathe ? 1 + Math.sin(t * 1.6) * .006 : 1, sway = breathe ? Math.sin(t * .7) * .004 * cols : 0;
    for (const [c, sx] of [[cx2, 0], ...(stacked ? [[mx2, sw]] : [])]) {
      c.setTransform(1, 0, 0, br, sway, rows * (1 - br)); c.clearRect(-cols, -rows, cols * 3, rows * 3);
      c.drawImage(src, sx, 0, sw, sh, 0, 0, cols, rows); c.setTransform(1, 0, 0, 1, 0, 0);
    }
    let img, mimg;
    try { img = cx2.getImageData(0, 0, cols, rows); if (stacked) mimg = mx2.getImageData(0, 0, cols, rows); }
    catch (e) { if (!S.tainted) { S.tainted = true; S.onTaint && S.onTaint(); } return null; }
    const d = img.data, m = mimg ? mimg.data : null, n = cols * rows;
    if (Abuf.length !== n) Abuf = new Float32Array(n);
    const A = Abuf;
    // 1) alpha: from the mask, or by keying out a plain backdrop
    if (m) {
      for (let i = 0, p = 0; p < n; i += 4, p++) A[p] = clamp01((m[i] / 255 - .18) * 1.8);
    } else {
      if (!S.bg || S.bgAge++ > 45) { S.bg = sampleBg(d, cols, rows); S.bgAge = 0; }
      const bg = S.bg, greenBg = bg.g > bg.r + 40 && bg.g > bg.b + 40;
      for (let i = 0, p = 0; p < n; i += 4, p++) {
        const r = d[i], g = d[i + 1], b = d[i + 2], dr = r - bg.r, dg = g - bg.g, db = b - bg.b;
        let a = clamp01((Math.sqrt(dr * dr + dg * dg + db * db) - 46) / 40);
        if (greenBg && g > Math.max(r, b) + 28) a *= .15;
        A[p] = a * d[i + 3] / 255;
      }
    }
    // 2) colour grade, scanlines, rim glow, grain
    const c = hexRgb(S.color), amp = S.amp, fade0 = S.framing === "full" ? 1.01 : .8;
    const band = ((t * .16) % 1.4) - .2;
    const glitchAt = (!reduce && Math.sin(t * 1.7) > .992) ? Math.floor(Math.random() * rows) : -99, glitchH = 3 + (rows * .02 | 0);
    const noff = (frameNo++ * 997) & 4095;
    const K = .56;                                   // how much of the tint replaces real colour
    if (S.look === "real") return natural(img, d, A, cols, rows, fade0);
    for (let y = 0; y < rows; y++) {
      const fy = y / rows;
      const scan = (y % 3 === 0 ? .58 : 1) * (Math.abs(fy - band) < .03 ? 1.35 : 1);
      const fade = fy > fade0 ? clamp01((1 - fy) / (1 - fade0)) : 1;
      const shift = (y >= glitchAt && y < glitchAt + glitchH) ? Math.round(cols * .025) : 0;
      for (let x = 0; x < cols; x++) {
        const p = y * cols + x, a = A[p] * fade, i = p * 4;
        if (a < .02) { d[i + 3] = 0; continue; }
        const sp = shift && x >= shift ? p - shift : p, si = sp * 4;
        const r = d[si], g = d[si + 1], b = d[si + 2];
        const l = (.299 * r + .587 * g + .114 * b) / 255;
        // rim: strong where a neighbour is transparent
        const nb = Math.min(x > 0 ? A[p - 1] : 0, x < cols - 1 ? A[p + 1] : 0, y > 0 ? A[p - cols] : 0, y < rows - 1 ? A[p + cols] : 0);
        const rim = clamp01((a - nb) * 1.6);
        const gr = NOISE[(p + noff) & 8191] * 18;
        const lift = 1.08 + amp * .25;
        let R = (r * (1 - K) + c.r * l * 1.35 * K) * lift * scan + gr + rim * (c.r * .8 + 60);
        let G = (g * (1 - K) + c.g * l * 1.35 * K) * lift * scan + gr + rim * (c.g * .8 + 60);
        let B = (b * (1 - K) + c.b * l * 1.35 * K) * lift * scan + gr + rim * (c.b * .8 + 60);
        d[i] = R > 255 ? 255 : R < 0 ? 0 : R; d[i + 1] = G > 255 ? 255 : G < 0 ? 0 : G; d[i + 2] = B > 255 ? 255 : B < 0 ? 0 : B;
        d[i + 3] = Math.min(255, (a * .93 + rim * .2) * 255);
      }
    }
    ox2.putImageData(img, 0, 0);
    return out;
  }

  /* "3D" look: the real person in natural colour, lit from the side they turn towards */
  function natural(img, d, A, cols, rows, fade0) {
    const yaw = S.yaw, warm = [255, 236, 214];
    for (let y = 0; y < rows; y++) {
      const fy = y / rows, fade = fy > fade0 ? clamp01((1 - fy) / (1 - fade0)) : 1;
      for (let x = 0; x < cols; x++) {
        const p = y * cols + x, a = A[p] * fade, i = p * 4;
        if (a < .02) { d[i + 3] = 0; continue; }
        const nb = Math.min(x > 0 ? A[p - 1] : 0, x < cols - 1 ? A[p + 1] : 0, y > 0 ? A[p - cols] : 0, y < rows - 1 ? A[p + cols] : 0);
        const rim = clamp01((a - nb) * 1.4) * .35;
        const shade = 1.04 + yaw * (x / cols - .5) * .7 - .08 * fy;
        for (let k = 0; k < 3; k++) { const v = d[i + k] * shade + rim * warm[k]; d[i + k] = v > 255 ? 255 : v < 0 ? 0 : v; }
        d[i + 3] = a * 255;
      }
    }
    ox2.putImageData(img, 0, 0);
    return out;
  }

  function shadow(box) {
    const rw = Math.max(box.w * .5, W * .2);
    ctx.save(); ctx.translate(box.cx + S.yaw * box.w * .08, box.feet); ctx.scale(1, .16);
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, rw); g.addColorStop(0, "rgba(0,0,0,.65)"); g.addColorStop(.6, "rgba(0,0,0,.25)"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rw, 0, 7); ctx.fill(); ctx.restore();
  }

  function disc(box, t, amp) {
    const cx = box.cx, cy = box.feet, rw = Math.max(box.w * .62, W * .26), rh = rw * .2;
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
    const top = Math.max(0, box.y - box.h * .1), cx = box.cx, bw = Math.max(box.w * .62, W * .26);
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    const g = ctx.createLinearGradient(0, box.feet, 0, top);
    g.addColorStop(0, A((S.ar ? .12 : .2) + amp * .12)); g.addColorStop(1, A(0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(cx - bw * .5, box.feet); ctx.lineTo(cx + bw * .5, box.feet);
    ctx.lineTo(cx + bw * 1.1, top); ctx.lineTo(cx - bw * 1.1, top); ctx.closePath(); ctx.fill(); ctx.restore();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible && !S.playing) return;
    const t = reduce ? 0 : now / 1000;
    if (S.an && S.playing) { S.an.getByteTimeDomainData(td); let s = 0; for (let i = 0; i < td.length; i++) { const v = (td[i] - 128) / 128; s += v * v; } S.amp += (Math.min(1, Math.sqrt(s / td.length) * 4.5) - S.amp) * .35; }
    else if (S.playing) S.amp = .25 + .2 * Math.abs(Math.sin(t * 11) * Math.sin(t * 4.3));
    else S.amp *= .9;
    // keep the picture in step with the voice
    if (S.playing && S.talk && S.audio && !S.talk.paused && now - (S.syncAt || 0) > 1500) {
      const drift = S.talk.currentTime - S.audio.currentTime;
      if (Math.abs(drift) > .15 && S.talk.duration > S.audio.currentTime) { S.talk.currentTime = S.audio.currentTime; S.syncAt = now; }
    }
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, W, H);
    const src = S.src, stacked = S.srcStacked;
    const ready = src && (src instanceof HTMLVideoElement ? src.readyState >= 2 : true);
    if (ready) {
      const fw = src.videoWidth || src.naturalWidth || src.width, fh = src.videoHeight || src.naturalHeight || src.height;
      if (fw && fh) { S.srcW = stacked ? fw / 2 : fw; S.srcH = fh; }
    }
    S.yaw += (S.yawT - S.yaw) * .18; if (!S.dragging) S.yawT *= .9;
    const box = figureBox(), real = S.look === "real";
    if (!real) beam(box, S.amp);
    if (!reduce && !real) {
      ctx.save(); ctx.globalCompositeOperation = "lighter"; const c = hexRgb(S.color);
      for (const p of dust) {
        p.y -= p.v / 60; if (p.y < 0) { p.y = 1; p.x = Math.random(); }
        ctx.fillStyle = `rgba(${c.r},${c.g},${c.b},${.2 + .3 * Math.abs(Math.sin(t + p.a * 6))})`;
        ctx.fillRect(box.cx + (p.x - .5) * box.w * 1.5, box.y + p.y * box.h, p.s, p.s);
      }
      ctx.restore();
    }
    if (real) { if (S.framing === "full") shadow(box); else disc(box, t, S.amp * .3); } else disc(box, t, S.amp);
    if (ready && S.srcW > 1) {
      const hc = buildHolo(src, stacked, S.srcW, S.srcH, t, box);
      if (hc) {
        const flick = reduce ? 1 : (Math.sin(t * 43) > .985 ? .72 : 1) * (.97 + .03 * Math.sin(t * 7));
        // soft outer glow from a tiny copy
        small.width = Math.max(8, hc.width >> 3); small.height = Math.max(8, hc.height >> 3);
        smx.clearRect(0, 0, small.width, small.height); smx.drawImage(hc, 0, 0, small.width, small.height);
        ctx.save(); ctx.imageSmoothingEnabled = true;
        // drag-to-turn: narrow and shear the figure around its centre line
        const yaw = S.yaw; ctx.translate(box.cx, box.feet); ctx.transform(Math.cos(yaw), Math.sin(yaw) * .08, 0, 1, 0, 0); ctx.translate(-box.cx, -box.feet);
        if (real) {
          ctx.globalAlpha = 1; ctx.drawImage(hc, box.x, box.y, box.w, box.h);
        } else {
          ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = .5 * flick; ctx.drawImage(small, box.x - 10, box.y - 10, box.w + 20, box.h + 20);
          ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = flick; ctx.drawImage(hc, box.x, box.y, box.w, box.h);
          ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = .16 * flick; ctx.drawImage(hc, box.x, box.y, box.w, box.h);
        }
        ctx.restore();
      }
    }
    if (S.playing && S.glowAt >= 0 && opts.onGlow) {
      const el = (S.audio && !S.audio.paused) ? S.audio.currentTime : (now - S.startT) / 1000;
      opts.onGlow(el >= S.glowAt && el <= S.glowAt + S.glowFor);
    }
  }
  requestAnimationFrame(frame);

  async function setStill(url, stacked) {
    const im = url ? await loadImage(url) : null;
    S.still = im || silhouette(); S.stillStacked = !!(im && stacked);
    S.bg = null; if (!S.playing && (!S.idle || S.idle.readyState < 2)) { S.src = S.still; S.srcStacked = S.stillStacked; }
  }
  function setIdle(url) {
    if (!url) { S.idle = null; return; }
    S.idle = makeVideo(url, true);
    S.idle.addEventListener("canplay", () => { if (!S.playing) { S.src = S.idle; S.srcStacked = false; S.bg = null; } S.idle.play().catch(() => {}); }, {once: true});
    S.idle.load();
  }
  function rest() {
    if (S.idle && S.idle.readyState >= 2) { S.src = S.idle; S.srcStacked = false; S.idle.play().catch(() => {}); }
    else { S.src = S.still; S.srcStacked = S.stillStacked; }
    S.bg = null;
  }
  function finish() {
    if (!S.playing) return;
    S.playing = false; clearTimeout(S.endTimer);
    if (S.audio) S.audio.pause(); if (S.talk) S.talk.pause();
    opts.onGlow && opts.onGlow(false);
    rest();
    const r = S.endResolve; S.endResolve = null;
    S.onEnd && S.onEnd(S.limitHit); r && r();
  }

  /** Plays one clip: audio (required) + optional video (stacked = colour|mask side by side). */
  async function play({audioUrl, videoUrl, stacked = false, glowAt = -1, full = false, seconds = 0}) {
    if (S.playing) finish();
    const a = new Audio(); a.preload = "auto"; if (!isLocal(audioUrl)) a.crossOrigin = "anonymous"; a.src = audioUrl;
    S.audio = a;
    if (METER_OK || S.recording) { graph(a); await S.actx.resume(); }
    let v = null;
    if (videoUrl) {
      v = makeVideo(videoUrl, false); S.talk = v;
      await new Promise(r => { if (v.readyState >= 2) r(); v.addEventListener("loadeddata", r, {once: true}); v.addEventListener("error", r, {once: true}); setTimeout(r, 4000); });
    }
    S.glowAt = glowAt;
    const pv = v ? v.play().catch(() => null) : null;
    await a.play();
    if (v) { await pv; if (!v.paused) { S.src = v; S.srcStacked = !!stacked; S.bg = null; } }
    S.playing = true; S.startT = performance.now();
    const dur = isFinite(a.duration) && a.duration > 0 ? a.duration : (seconds || 10);
    const lim = full ? 0 : S.limit; S.limitHit = !!(lim && lim < dur);
    a.onended = finish;
    S.endTimer = setTimeout(finish, (S.limitHit ? lim : dur) * 1000 + 400);
  }

  /** Records the canvas + voice while a clip plays, for the WhatsApp video */
  async function record(clip, onProgress) {
    if (S.playing) finish();
    S.recording = true; graph(null); await S.actx.resume();
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...S.dest.stream.getAudioTracks()]);
    const mime = pickMime(VIDEO_TYPES);
    if (!mime) throw new Error("This browser can't record video. Try Chrome or Safari.");
    const rec = new MediaRecorder(stream, {mimeType: mime, videoBitsPerSecond: 5e6});
    const chunks = []; rec.ondataavailable = e => e.data.size && chunks.push(e.data);
    const done = new Promise(r => rec.onstop = () => r(new Blob(chunks, {type: mime.split(";")[0]})));
    rec.start(250); await new Promise(r => setTimeout(r, 700));
    const ended = new Promise(r => S.endResolve = r);
    await play({...clip, full: true});
    const t0 = performance.now(), est = (clip.seconds || 12) + 1.4;
    const tick = setInterval(() => onProgress && onProgress(Math.min(.98, (performance.now() - t0) / 1000 / est)), 200);
    await ended; await new Promise(r => setTimeout(r, 700)); clearInterval(tick); rec.stop(); S.recording = false;
    const blob = await done; onProgress && onProgress(1);
    return {blob, ext: mime.startsWith("video/mp4") ? "mp4" : "webm"};
  }

  return {S, setStill, setIdle, play, stop: finish, record, setColor(c) { S.color = c; }, figureBox, get playing() { return S.playing; }};
}

const VIDEO_TYPES = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
const VIDEO_ONLY_TYPES = ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
const AUDIO_TYPES = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
function pickMime(list) { return window.MediaRecorder ? list.find(t => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) || "" : ""; }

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
/** seconds into a clip where "save (contact)" is said, estimated from the script and the clip length */
function glowTime(script, seconds, pad = .4) {
  const w = wordsOf(script).map(x => x.toLowerCase().replace(/[^a-z]/g, ""));
  let i = w.indexOf("save"); if (i < 0) i = w.indexOf("contact"); if (i < 0) i = Math.floor(w.length * .7);
  const speech = Math.max(1, seconds - pad * 2);
  return pad + speech * (i / Math.max(1, w.length)) - .2;
}
/** what to play for the greeting / an answer, whatever kind of card this is */
function greetClip(d) {
  if (d.look === "character") return {videoUrl: d.greetVideoUrl || "", stacked: false};
  if (d.holoUrl) return {videoUrl: d.holoUrl, stacked: true};
  if (d.greetVideoUrl) return {videoUrl: d.greetVideoUrl, stacked: false};
  return {videoUrl: "", stacked: false};
}
function faqClip(f, look) {
  if (look === "character") return {videoUrl: f.videoUrl || "", stacked: false};
  if (f.holoUrl) return {videoUrl: f.holoUrl, stacked: true};
  if (f.videoUrl) return {videoUrl: f.videoUrl, stacked: false};
  return {videoUrl: "", stacked: false};
}
const faqUsable = f => f.q && (f.voiceUrl);

function Stage(mount, cfg) {
  const node = $("#stageTpl").content.firstElementChild.cloneNode(true);
  mount.innerHTML = ""; mount.appendChild(node);
  const canvas = $("canvas", node), saveBtn = $(".save", node), hear = $(".hear", node), arBtn = $(".ar", node);
  const holo = Holo(canvas, {onGlow: on => saveBtn.classList.toggle("glow", on)});
  let data = {}, faqActive = -1, cam = null, locked = false;

  function layout() {
    if (cam) return;
    const H = node.clientHeight || 1, ctrlTop = $(".ctrl", node).offsetTop / H, hdrBottom = ($(".hdr", node).offsetTop + $(".hdr", node).offsetHeight) / H;
    const feet = Math.max(.5, ctrlTop - .045);
    holo.S.pos = {x: .5, y: feet};
    holo.S.scale = Math.max(.45, Math.min(1, (feet - hdrBottom - .04) / .68));
    $(".soc.l", node).style.bottom = $(".soc.r", node).style.bottom = ((1 - feet) * 100 + 8) + "%";
    $(".spin", node).style.top = ((feet + .008) * 100) + "%";
  }
  new ResizeObserver(layout).observe(node);

  function render(d) {
    data = {...data, ...d};
    $(".tag", node).textContent = data.tagline || "";
    $(".nm", node).textContent = data.name || "Your name";
    holo.setColor(data.color || "#3dffc2");
    if (data.framing) holo.S.framing = data.framing;
    holo.S.look = data.look === "real" || data.look === "character" ? "real" : "holo";
    node.classList.toggle("real", holo.S.look === "real");
    const list = Object.entries(data.socials || {}).filter(([k, u]) => ICONS[k] && safeUrl(u));
    if (safeUrl(data.website)) list.push(["website", data.website]);
    const left = list.filter((_, i) => i % 2 === 0), right = list.filter((_, i) => i % 2 === 1);
    const html = (arr, side) => arr.map(([k, u], i) => `<a href="${esc(u)}" target="_blank" rel="noopener" aria-label="${ICONS[k][2]}" style="--c:${ICONS[k][0]};--d:${(i * .25 + (side ? .12 : 0)).toFixed(2)}s;--fx:${side ? "-120px" : "120px"};color:${ICONS[k][0]}">${ICONS[k][1]}</a>`).join("");
    $(".soc.l", node).innerHTML = html(left, 0); $(".soc.r", node).innerHTML = html(right, 1);
    const fq = (data.faqs || []).filter(faqUsable);
    const box = $(".faqs", node); box.hidden = !fq.length;
    box.innerHTML = fq.map((f, i) => `<button type="button" data-i="${i}" aria-pressed="false">${esc(f.q)}</button>`).join("");
    saveBtn.href = cfg.saveHref || "#";
    if (!cfg.saveHref) saveBtn.removeAttribute("target");
    requestAnimationFrame(layout);
  }
  function greet() {
    if (!data.voiceUrl) { cfg.onEmpty && cfg.onEmpty(); return Promise.resolve(); }
    setFaq(-1); hear.textContent = "■ Stop";
    return holo.play({audioUrl: data.voiceUrl, ...greetClip(data), glowAt: glowTime(data.script, data.voiceSeconds || 10, data.holoUrl ? .4 : .5), seconds: data.voiceSeconds});
  }
  function setFaq(i) { faqActive = i; node.querySelectorAll(".faqs button").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.i === i))); }
  holo.S.onEnd = limitHit => { hear.textContent = "▶ Tap to hear me"; setFaq(-1); cfg.onEnd && cfg.onEnd(limitHit); };
  hear.addEventListener("click", () => { if (holo.playing) { holo.stop(); return; } greet().catch(() => { hear.textContent = "▶ Tap to hear me"; }); });
  $(".faqs", node).addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    const i = +b.dataset.i, f = (data.faqs || []).filter(faqUsable)[i];
    if (holo.playing && faqActive === i) { holo.stop(); return; }
    hear.textContent = "▶ Tap to hear me";
    holo.play({audioUrl: f.voiceUrl, ...faqClip(f, data.look), seconds: f.voiceSec}).then(() => setFaq(i)).catch(() => {});
  });
  if (cfg.onSave) saveBtn.addEventListener("click", e => { if (cfg.onSave(e) === false) e.preventDefault(); });

  /* ---------- "Put me on your desk": rear camera + drag + size + lock ---------- */
  const pill = $(".arpill", node), sizer = $(".sizer", node), range = $("input", sizer);
  arBtn.hidden = !cfg.allowAR;
  arBtn.addEventListener("click", () => cam ? exitAR() : enterAR());
  async function enterAR() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: "environment"}}, audio: false});
      cam = document.createElement("video"); cam.className = "cam"; cam.playsInline = true; cam.muted = true; cam.setAttribute("playsinline", "");
      cam.srcObject = stream; node.prepend(cam); await cam.play();
      node.classList.add("ar"); holo.S.ar = true; canvas.style.touchAction = "none"; pill.hidden = false; sizer.hidden = false; locked = false; updPill();
      arBtn.textContent = "Exit"; arBtn.classList.remove("line");
      $(".arrow", node).insertAdjacentHTML("afterbegin", '<button class="btn line lock" type="button">🔒 Lock me here</button>');
      $(".lock", node).addEventListener("click", () => { locked = !locked; updPill(); });
      holo.S.pos = {x: .5, y: .72}; holo.S.scale = .8; range.value = 80;
    } catch (e) {
      if (cfg.onARBlocked) cfg.onARBlocked(e); else alertBox(cameraHelp(e));
    }
  }
  function updPill() { pill.textContent = locked ? "Locked · look around" : "Drag me anywhere"; const l = $(".lock", node); if (l) l.textContent = locked ? "✥ Move me" : "🔒 Lock me here"; }
  function exitAR() {
    if (cam) { cam.srcObject && cam.srcObject.getTracks().forEach(t => t.stop()); cam.remove(); cam = null; }
    node.classList.remove("ar"); holo.S.ar = false; canvas.style.touchAction = "pan-y"; pill.hidden = true; sizer.hidden = true;
    const l = $(".lock", node); l && l.remove(); arBtn.textContent = "✦ Put me on your desk"; arBtn.classList.add("line");
    layout();
  }
  range.addEventListener("input", () => holo.S.scale = range.value / 100);
  let drag = null;
  canvas.addEventListener("pointerdown", e => {
    if (cam && locked) return;
    drag = {id: e.pointerId, x0: e.clientX, spin: !cam}; canvas.setPointerCapture(e.pointerId);
    if (!cam) { holo.S.dragging = true; $(".spin", node)?.classList.add("used"); }
  });
  canvas.addEventListener("pointermove", e => {
    if (!drag) return; const r = canvas.getBoundingClientRect();
    if (drag.spin) { holo.S.yawT = Math.max(-1.05, Math.min(1.05, (e.clientX - drag.x0) / r.width * 3)); return; }
    holo.S.pos = {x: Math.min(.95, Math.max(.05, (e.clientX - r.left) / r.width)), y: Math.min(.97, Math.max(.3, (e.clientY - r.top) / r.height + .25))};
  });
  const up = () => { drag = null; holo.S.dragging = false; };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  canvas.style.touchAction = "pan-y";

  return {node, holo, render, greet, enterAR, exitAR, get data() { return data; }};
}

function alertBox(msg, ms = 4500) { const o = $("#overlay"); o.hidden = false; $("#ovTitle").textContent = msg; $("#ovText").textContent = ""; $(".bar", o).hidden = true; setTimeout(() => { o.hidden = true; $(".bar", o).hidden = false; }, ms); }

/* in-app browsers (Instagram, Facebook…) often block the camera */
const UA = navigator.userAgent || "";
const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|; wv\)/i.test(UA);
const IS_ANDROID = /Android/i.test(UA);
function openInBrowserHref() {
  const u = location.href.replace(/^https?:\/\//, "");
  return IS_ANDROID ? `intent://${u}#Intent;scheme=https;package=com.android.chrome;end` : location.href;
}
function cameraHelp(e) {
  const n = e && e.name;
  if (IN_APP) return "This app's browser can't use the camera. Tap ⋯ (top right) and choose “Open in browser”, or use “Record with phone camera” below.";
  if (n === "NotAllowedError" || n === "SecurityError") return "Camera blocked. Allow the camera and microphone for app.holocard.in in your browser settings, then try again.";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "We couldn't find a camera on this device.";
  if (n === "NotReadableError") return "Your camera is being used by another app. Close it and try again.";
  return "The camera didn't start. Use “Record with phone camera” instead.";
}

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
/** upload with progress and one automatic retry (mobile data drops) */
async function uploadBlob(blob, kind, onProgress) {
  const type = (blob.type || "").split(";")[0];
  for (let attempt = 0; ; attempt++) {
    try {
      const {uploadUrl, publicUrl} = await call("uploadUrl", {kind, mimeType: type});
      await new Promise((res, rej) => {
        const x = new XMLHttpRequest(); x.open("PUT", uploadUrl);
        x.setRequestHeader("Content-Type", type); x.setRequestHeader("x-upsert", "true");
        x.upload.onprogress = e => e.lengthComputable && onProgress && onProgress(e.loaded / e.total);
        x.onload = () => x.status < 300 ? res() : rej(new Error("Upload failed (" + x.status + ")."));
        x.onerror = () => rej(new Error("Upload failed. Check your internet and try again."));
        x.send(blob);
      });
      return publicUrl;
    } catch (e) { if (attempt >= 1) throw e; await new Promise(r => setTimeout(r, 1500)); }
  }
}

/* =====================================================================
   4. ON-PHONE VISION (MediaPipe): framing checks + background cut-out
   ===================================================================== */
const MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0";
const POSE_MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const SEG_MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite";
let poseP = null, segP = null, lastTs = 0, visionLib = null;
const nextTs = () => (lastTs = Math.max(lastTs + 1, performance.now()));
async function lib() {
  if (!visionLib) visionLib = (async () => { const V = await import(MP + "/vision_bundle.mjs"); return {V, fs: await V.FilesetResolver.forVisionTasks(MP + "/wasm")}; })();
  return visionLib;
}
async function withGpu(make) { try { return await make("GPU"); } catch { return make("CPU"); } }
const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
/** pose landmarks (framing checks, face crop, person box) */
function pose() {
  if (!poseP) poseP = timeout((async () => {
    const {V, fs} = await lib();
    return withGpu(delegate => V.PoseLandmarker.createFromOptions(fs, {baseOptions: {modelAssetPath: POSE_MODEL, delegate}, runningMode: "VIDEO", numPoses: 2, minPoseDetectionConfidence: .5}));
  })(), 30000).catch(e => { poseP = null; throw e; });
  return poseP;
}
/** person matting: background vs hair/skin/clothes. Falls back to the pose model's own mask. */
function segmenter() {
  if (!segP) segP = timeout((async () => {
    const {V, fs} = await lib();
    return withGpu(delegate => V.ImageSegmenter.createFromOptions(fs, {baseOptions: {modelAssetPath: SEG_MODEL, delegate}, runningMode: "VIDEO", outputCategoryMask: false, outputConfidenceMasks: true}));
  })(), 45000).catch(e => { segP = null; throw e; });
  return segP;
}
const LM = {nose: 0, lEye: 2, rEye: 5, lEar: 7, rEar: 8, lSh: 11, rSh: 12, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnk: 27, rAnk: 28, lHeel: 29, rHeel: 30};
const seen = (P, i, m = .01) => P[i] && (P[i].visibility ?? 1) > .5 && P[i].y > m && P[i].y < 1 - m && P[i].x > m && P[i].x < 1 - m;

/** one hint at a time for the live camera; framing: full | knees | waist */
function framingHint(poses, framing, light) {
  if (light < 55) return {ok: false, msg: "Too dark. Face a window or switch on a light."};
  if (light > 230) return {ok: false, msg: "Too bright behind you? Face the light instead."};
  if (!poses.length) return {ok: false, msg: "Step into the outline so we can see you."};
  if (poses.length > 1) return {ok: false, msg: "Only you in the frame, please."};
  const P = poses[0];
  if (!seen(P, LM.nose, .03) || P[LM.nose].y < .07) return {ok: false, msg: "Your head is cut off. Tilt the phone up or step back."};
  if (!seen(P, LM.lSh) || !seen(P, LM.rSh)) return {ok: false, msg: "Show both shoulders. Step back a little."};
  const midX = (P[LM.lSh].x + P[LM.rSh].x) / 2;
  if (Math.abs(midX - .5) > .16) return {ok: false, msg: "Move to the middle of the outline."};
  const sw = Math.abs(P[LM.lSh].x - P[LM.rSh].x);
  if (framing === "full") {
    if (!seen(P, LM.lAnk) || !seen(P, LM.rAnk) || Math.max(P[LM.lAnk].y, P[LM.rAnk].y) > .965) return {ok: false, msg: "Step back until your feet are in the frame."};
    const span = Math.max(P[LM.lAnk].y, P[LM.rAnk].y) - P[LM.nose].y;
    if (span < .6) return {ok: false, msg: "Come a little closer to fill the outline."};
  } else if (framing === "knees") {
    if (!seen(P, LM.lKnee) || !seen(P, LM.rKnee) || Math.max(P[LM.lKnee].y, P[LM.rKnee].y) > .97) return {ok: false, msg: "Step back until your knees are in the frame."};
    if (Math.max(P[LM.lKnee].y, P[LM.rKnee].y) < .75) return {ok: false, msg: "Come a little closer."};
  } else {
    if (P[LM.nose].y > .4) return {ok: false, msg: "Raise the phone to eye level."};
    if (sw < .28) return {ok: false, msg: "Come a little closer."};
    if (sw > .75) return {ok: false, msg: "Step back a little."};
  }
  const torso = Math.abs((P[LM.lHip]?.y ?? 1) - (P[LM.lSh].y)) || .3;
  if (seen(P, LM.lHip) && sw / torso < .3) return {ok: false, msg: "Turn to face the camera."};
  return {ok: true, msg: "Perfect! Tap the red button when you're ready."};
}
function meanLight(c, x) {
  const d = x.getImageData(0, 0, c.width, c.height).data; let s = 0;
  for (let i = 0; i < d.length; i += 16) s += .299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2];
  return s / (d.length / 16);
}
/** bounding box (0..1) of mask values above .5 */
function maskBox(mask, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (mask[y * w + x] > .5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : {x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h};
}
const unionBox = (a, b) => !a ? b : !b ? a : {x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1)};
/** person probability from the multiclass model: 1 − background */
function personMask(res) {
  const m = res.confidenceMasks; if (!m || !m.length) return null;
  const bg = m[0].getAsFloat32Array(), out = new Float32Array(bg.length);
  for (let i = 0; i < bg.length; i++) out[i] = 1 - bg[i];
  const w = m[0].width, h = m[0].height; m.forEach(x => x.close && x.close());
  return {mask: out, w, h};
}
function waitEvent(el, ev, ms) { return new Promise(r => { const t = setTimeout(r, ms || 8000); el.addEventListener(ev, () => { clearTimeout(t); r(); }, {once: true}); }); }

/* ---------- video writers: WebCodecs + MP4 (exact timing, any speed) or MediaRecorder (real time) ---------- */
const MUXER = "https://cdn.jsdelivr.net/npm/mp4-muxer@5.1.3/build/mp4-muxer.mjs";
let muxerP = null;
async function webCodecsWriter(w, h, bitrate) {
  if (!window.VideoEncoder || !window.VideoFrame) return null;
  let cfg = null;
  for (const codec of ["avc1.4d0028", "avc1.640028", "avc1.42e028", "avc1.42001f"]) {
    const c = {codec, width: w, height: h, bitrate, framerate: 30, avc: {format: "avc"}};
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) { cfg = c; break; } } catch {}
  }
  if (!cfg) return null;
  const M = await (muxerP = muxerP || import(MUXER));
  const muxer = new M.Muxer({target: new M.ArrayBufferTarget(), video: {codec: "avc", width: w, height: h}, fastStart: "in-memory", firstTimestampBehavior: "offset"});
  let failed = null, n = 0, lastTs = -1;
  const enc = new VideoEncoder({output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => failed = e});
  enc.configure(cfg);
  return {
    exact: true,
    add(canvas, t) {
      if (failed) throw failed;
      const ts = Math.round(t * 1e6); if (ts <= lastTs) return; lastTs = ts;
      const f = new VideoFrame(canvas, {timestamp: ts, duration: 33333});
      enc.encode(f, {keyFrame: n++ % 60 === 0}); f.close();
    },
    async finish() { await enc.flush(); enc.close(); if (failed) throw failed; muxer.finalize(); return new Blob([muxer.target.buffer], {type: "video/mp4"}); },
  };
}
function recorderWriter(canvas, bitrate) {
  const mime = pickMime(VIDEO_ONLY_TYPES); if (!mime) return null;
  const rec = new MediaRecorder(canvas.captureStream(30), {mimeType: mime, videoBitsPerSecond: bitrate});
  const chunks = []; rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const stopped = new Promise(r => rec.onstop = r);
  let started = false;
  return {
    exact: false,
    add() { if (!started) { rec.start(500); started = true; } },
    async finish() { rec.stop(); await stopped; return new Blob(chunks, {type: mime.split(";")[0]}); },
  };
}
async function makeWriter(canvas, bitrate) {
  try { const w = await webCodecsWriter(canvas.width, canvas.height, bitrate); if (w) return w; } catch {}
  const r = recorderWriter(canvas, bitrate);
  if (!r) throw new Error("This browser can't make the hologram video. Please use Chrome or Safari.");
  return r;
}
const even16 = n => Math.max(16, Math.round(n / 16) * 16);

/**
 * Cuts the person out of a recorded clip, on the phone.
 * Returns a "stacked" video (left: the person in colour, right: grey mask), a stacked
 * poster frame, a face photo for the contact card, a still of the person on green
 * (for the character avatar) and, if asked, a green-screen video of the clip.
 */
async function cutout(videoBlob, {seconds = 0, framing = "waist", green = false, onProgress} = {}) {
  const [seg, pl] = await Promise.all([segmenter(), pose().catch(() => null)]);
  const url = URL.createObjectURL(videoBlob);
  const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.preload = "auto"; v.src = url;
  try {
    await waitEvent(v, "loadeddata", 15000);
    if (!v.videoWidth) throw new Error("We couldn't read that video. Try recording again.");
    const vw = v.videoWidth, vh = v.videoHeight;
    const dur = () => (isFinite(v.duration) && v.duration > 0 ? v.duration : seconds) || 15;
    // pass A: quick look (sped up) to find where the person is across the clip
    const probe = document.createElement("canvas"), pw = 256, ph = Math.round(256 * vh / vw); probe.width = pw; probe.height = ph;
    const px = probe.getContext("2d", {willReadFrequently: true});
    let box = null;
    v.playbackRate = 4; v.currentTime = 0;
    await v.play().catch(() => {});
    while (!v.ended && !v.paused) {
      px.drawImage(v, 0, 0, pw, ph);
      const pm = personMask(seg.segmentForVideo(probe, nextTs()));
      if (pm) box = unionBox(box, maskBox(pm.mask, pm.w, pm.h));
      onProgress && onProgress(.2 * Math.min(1, v.currentTime / dur()));
      await new Promise(r => setTimeout(r, 110));
    }
    v.pause();
    if (!box) throw new Error("We couldn't find you in the video. Record again in better light, facing the camera.");
    // crop with margins; full body keeps the feet on the floor line
    const padX = .1, padTop = .05, padBot = framing === "full" ? .02 : 0;
    let x0 = Math.max(0, box.x0 - padX), x1 = Math.min(1, box.x1 + padX); const y0 = Math.max(0, box.y0 - padTop), y1 = Math.min(1, box.y1 + padBot);
    const ch0 = (y1 - y0) * vh, minW = ch0 * .56;
    if ((x1 - x0) * vw < minW) { const c = (x0 + x1) / 2 * vw; x0 = Math.max(0, (c - minW / 2) / vw); x1 = Math.min(1, (c + minW / 2) / vw); }
    const sx = Math.round(x0 * vw), sy = Math.round(y0 * vh), cw = Math.round((x1 - x0) * vw), ch = Math.round(ch0);
    let OH = Math.min(960, ch), OW = OH * cw / ch;
    if (OW > 640) { OW = 640; OH = OW * ch / cw; }
    OW = even16(OW); OH = even16(OH);
    // pass B: cut out frame by frame into a stacked canvas
    const work = document.createElement("canvas"); work.width = OW; work.height = OH; const wx = work.getContext("2d", {willReadFrequently: true});
    const SW = 256, SH = Math.round(256 * OH / OW);
    const segIn = document.createElement("canvas"); segIn.width = SW; segIn.height = SH; const six = segIn.getContext("2d");
    const mc = document.createElement("canvas"); mc.width = SW; mc.height = SH; const mcx = mc.getContext("2d"); const mimg = mcx.createImageData(SW, SH);
    const soft = document.createElement("canvas"); soft.width = SW >> 1; soft.height = SH >> 1; const sfx = soft.getContext("2d");
    const outC = document.createElement("canvas"); outC.width = OW * 2; outC.height = OH; const oc = outC.getContext("2d");
    const grC = document.createElement("canvas"); grC.width = OW; grC.height = OH; const gx = grC.getContext("2d");
    const pers = document.createElement("canvas"); pers.width = OW; pers.height = OH; const pcx = pers.getContext("2d");
    oc.fillStyle = "#000"; oc.fillRect(0, 0, OW * 2, OH);
    const holoW = await makeWriter(outC, 2.6e6);
    const greenW = green ? await makeWriter(grC, 2e6) : null;
    let ema = null, poster = null, face = null, still = null, frames = 0;
    const process = t => {
      wx.drawImage(v, sx, sy, cw, ch, 0, 0, OW, OH);
      six.drawImage(work, 0, 0, SW, SH);
      const ts = nextTs(), pm = personMask(seg.segmentForVideo(segIn, ts));
      if (pm) {
        if (!ema) ema = Float32Array.from(pm.mask);
        // temporal smoothing: quick to appear, a bit slower to vanish, so edges flicker less
        for (let i = 0; i < ema.length; i++) { const m = pm.mask[i]; ema[i] += (m - ema[i]) * (m > ema[i] ? .7 : .45); }
        const d = mimg.data;
        for (let i = 0, p = 0; p < ema.length; i += 4, p++) { let m = ema[p]; m = m < .3 ? 0 : m > .7 ? 1 : (m - .3) * 2.5; d[i] = d[i + 1] = d[i + 2] = m * 255; d[i + 3] = 255; }
        mcx.putImageData(mimg, 0, 0);
        sfx.drawImage(mc, 0, 0, soft.width, soft.height);
      }
      oc.drawImage(work, 0, 0);
      oc.imageSmoothingEnabled = true; oc.drawImage(soft, 0, 0, soft.width, soft.height, OW, 0, OW, OH);
      const needGreen = greenW || !still;
      if (needGreen) {
        // person over green, using the mask as alpha
        pcx.globalCompositeOperation = "source-over"; pcx.clearRect(0, 0, OW, OH); pcx.drawImage(soft, 0, 0, soft.width, soft.height, 0, 0, OW, OH);
        const pd = pcx.getImageData(0, 0, OW, OH), q = pd.data; for (let i = 0; i < q.length; i += 4) { q[i + 3] = q[i]; } pcx.putImageData(pd, 0, 0);
        pcx.globalCompositeOperation = "source-in"; pcx.drawImage(work, 0, 0);
        gx.fillStyle = "#00ff00"; gx.fillRect(0, 0, OW, OH); gx.drawImage(pers, 0, 0);
      }
      holoW.add(outC, t); greenW && greenW.add(grC, t);
      frames++;
      if (!poster && t > .35) {
        poster = new Promise(r => outC.toBlob(r, "image/jpeg", .88));
        still = new Promise(r => grC.toBlob(r, "image/jpeg", .9));
        face = faceCrop(work, pl, ts);
      }
      onProgress && onProgress(.2 + .75 * Math.min(1, t / dur()));
    };
    v.currentTime = 0; await waitEvent(v, "seeked", 3000);
    const exact = holoW.exact && (!greenW || greenW.exact) && !!v.requestVideoFrameCallback;
    v.playbackRate = exact ? .5 : 1;     // exact timestamps let slow phones take their time
    const t0 = performance.now();
    await v.play();
    await new Promise(resolve => {
      const step = (now, meta) => {
        if (v.ended) return resolve();
        try { process(exact ? meta.mediaTime : (performance.now() - t0) / 1000); } catch (e) { console.warn(e); }
        if (v.ended || v.paused) return resolve();
        v.requestVideoFrameCallback ? v.requestVideoFrameCallback(step) : requestAnimationFrame(t => step(t, {}));
      };
      v.requestVideoFrameCallback ? v.requestVideoFrameCallback(step) : requestAnimationFrame(t => step(t, {}));
      v.addEventListener("ended", resolve, {once: true});
    });
    if (frames < 10) throw new Error("Your phone couldn't process the video. Close other apps and try again.");
    const [holoBlob, greenBlob] = await Promise.all([holoW.finish(), greenW ? greenW.finish() : null]);
    onProgress && onProgress(1);
    return {holoBlob, greenBlob, posterBlob: await poster, stillBlob: await still, faceBlob: await face, size: {w: OW, h: OH}};
  } finally { URL.revokeObjectURL(url); v.removeAttribute("src"); }
}
/** square head-and-shoulders photo for the contact card */
async function faceCrop(work, pl, ts) {
  const W = work.width, H = work.height;
  let cx = W / 2, cy = H * .14, size = Math.min(W, H) * .42;
  try {
    const P = pl && (pl.detectForVideo(work, ts + .5).landmarks || [])[0];
    if (P) {
      const ear = Math.abs(P[LM.lEar].x - P[LM.rEar].x) * W, sh = Math.abs(P[LM.lSh].x - P[LM.rSh].x) * W;
      size = Math.max(ear * 2.6, sh * 1.05, W * .2); cx = P[LM.nose].x * W; cy = P[LM.nose].y * H + size * .08;
    }
  } catch {}
  size = Math.min(size, W, H);
  const x = Math.max(0, Math.min(W - size, cx - size / 2)), y = Math.max(0, Math.min(H - size, cy - size / 2));
  const c = document.createElement("canvas"); c.width = c.height = 400; c.getContext("2d").drawImage(work, x, y, size, size, 0, 0, 400, 400);
  return new Promise(r => c.toBlob(r, "image/jpeg", .88));
}

/** plays a clip silently and records its sound: works for files the browser can't decode directly */
async function captureAudio(blob, maxSec) {
  const AC = window.AudioContext || window.webkitAudioContext; const ac = new AC();
  await Promise.race([ac.resume().catch(() => {}), new Promise(r => setTimeout(r, 2500))]);
  if (ac.state !== "running") { ac.close && ac.close(); throw new Error("audio blocked"); }
  const v = document.createElement("video"); v.preload = "auto"; v.playsInline = true; v.setAttribute("playsinline", ""); v.src = URL.createObjectURL(blob);
  try {
    await waitEvent(v, "loadeddata", 15000);
    const dest = ac.createMediaStreamDestination(); ac.createMediaElementSource(v).connect(dest); // not connected to the speakers
    const mime = pickMime(AUDIO_TYPES); if (!mime) throw new Error("no audio recorder");
    const rec = new MediaRecorder(dest.stream, {mimeType: mime}); const ch = []; rec.ondataavailable = e => e.data.size && ch.push(e.data);
    const stopped = new Promise(r => rec.onstop = r);
    rec.start(250); await v.play();
    await Promise.race([waitEvent(v, "ended", (maxSec + 5) * 1000), new Promise(r => setTimeout(r, maxSec * 1000))]);
    rec.stop(); await stopped;
    return new Blob(ch, {type: mime.split(";")[0]});
  } finally { URL.revokeObjectURL(v.src); ac.close && ac.close(); }
}
/** best available sound for a recording, as WAV */
async function soundOf(rec) {
  const tries = [() => rec.audio && toWav(rec.audio, 35), () => toWav(rec.video, 35), async () => toWav(await captureAudio(rec.video, 35), 35)];
  for (const t of tries) { try { const r = await t(); if (r) return r; } catch {} }
  return null;
}
/** any audio (or a video's sound) → mono 22.05 kHz WAV. Untrimmed, so it stays in sync with the video. */
async function toWav(blob, maxSec) {
  const AC = window.AudioContext || window.webkitAudioContext; const ac = new AC();
  const buf = await new Promise((res, rej) => { blob.arrayBuffer().then(ab => { const p = ac.decodeAudioData(ab, res, rej); p && p.then && p.then(res, rej); }, rej); });
  ac.close && ac.close();
  const rate = 22050, len = Math.min(Math.floor(buf.duration * rate), maxSec * rate);
  const off = new OfflineAudioContext(1, Math.max(1, len), rate); const s = off.createBufferSource(); s.buffer = buf; s.connect(off.destination); s.start();
  const d = (await off.startRendering()).getChannelData(0);
  let peak = 0; for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  const g = peak > .02 ? Math.min(4, .95 / peak) : 1;
  const ab = new ArrayBuffer(44 + len * 2), dv = new DataView(ab), ws = (o, t) => { for (let i = 0; i < t.length; i++) dv.setUint8(o + i, t.charCodeAt(i)); };
  ws(0, "RIFF"); dv.setUint32(4, 36 + len * 2, true); ws(8, "WAVE"); ws(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); ws(36, "data"); dv.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++) { const x = Math.max(-1, Math.min(1, d[i] * g)); dv.setInt16(44 + i * 2, x < 0 ? x * 32768 : x * 32767, true); }
  return {wav: new Blob([ab], {type: "audio/wav"}), seconds: len / rate, silent: peak < .02};
}

/* =====================================================================
   5. CAMERA RECORDER (full screen): outline, live hints, countdown,
      teleprompter, review → {video, audio, seconds}
   ===================================================================== */
const FRAMINGS = [
  ["waist", "Waist up", "Easiest, and your face shows clearly. Prop the phone about 1 m away at eye level."],
  ["knees", "Knees up", "About 1.8 m away. Prop the phone up or ask a friend to film."],
  ["full", "Full body", "Head to toe, like a real hologram. About 2.5 m away: ask a friend to film with the back camera."],
];
// dashed body outline, drawn in a 100 × 200 box; framing picks how much of it fills the screen
const BODY = "M50 14c8 0 13 7 13 16s-5 17-13 17-13-8-13-17 5-16 13-16zM36 49c8-3 20-3 28 0l12 5c4 2 6 6 7 10l4 40-7 2-6-36-2 40 2 68h-11l-5-62h-4l-5 62H38l2-68-2-40-6 36-7-2 4-40c1-4 3-8 7-10z";
const VIEW = {full: [0, 6, 100, 190], knees: [10, 8, 80, 135], waist: [20, 10, 60, 90]};

function Camera() {
  const ui = $("#cam"), vid = $("#camVid"), guide = $("#camGuide"), hint = $("#camHint"), recBtn = $("#camRec"), any = $("#camAnyway");
  const count = $("#camCount"), timeEl = $("#camTime"), prompter = $("#camPrompter"), review = $("#camReview"), rev = $("#revVid");
  let stream = null, facing = "user", framing = "full", lockFraming = false, checkT = 0, okSince = 0, failSince = 0, state = "idle";
  let resolveFn = null, recs = null, t0 = 0, tick = 0, maxSec = 30, script = "", result = null;
  let pending = "", shown = "", shownAt = 0, wasOk = false;
  const probe = document.createElement("canvas"), px = probe.getContext("2d", {willReadFrequently: true});

  function drawGuide() {
    const [x, y, w, h] = VIEW[framing];
    guide.setAttribute("viewBox", `${x} ${y} ${w} ${h}`);
    guide.setAttribute("preserveAspectRatio", "xMidYMid meet");
    $("path", guide).setAttribute("d", BODY);
    $("#camFraming").innerHTML = lockFraming ? "" : FRAMINGS.map(([k, l]) => `<button type="button" data-k="${k}" aria-pressed="${k === framing}">${l}</button>`).join("");
  }
  async function start() {
    stop();
    hint.textContent = "Starting camera…"; hint.className = "";
    stream = await navigator.mediaDevices.getUserMedia({
      video: {facingMode: facing, width: {ideal: 1080}, height: {ideal: 1920}, frameRate: {ideal: 30}},
      audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true},
    });
    vid.srcObject = stream; vid.classList.toggle("mirror", facing === "user");
    await vid.play().catch(() => {});
    state = "live"; okSince = 0; failSince = performance.now(); any.hidden = true; pending = shown = ""; shownAt = 0; wasOk = false;
    loop();
  }
  function stop() {
    clearTimeout(checkT);
    if (stream) stream.getTracks().forEach(t => t.stop()); stream = null;
  }
  async function loop() {
    clearTimeout(checkT);
    if (state !== "live" && state !== "recording") return;
    if (vid.videoWidth) {
      const w = 192, h = Math.round(192 * vid.videoHeight / vid.videoWidth);
      if (probe.width !== w || probe.height !== h) { probe.width = w; probe.height = h; }
      px.drawImage(vid, 0, 0, w, h);
      let res = {ok: true, msg: "Stand inside the outline, then tap the red button."}, ai = false;
      try {
        const p = await pose();
        const r = p.detectForVideo(probe, nextTs()); ai = true;
        res = framingHint(r.landmarks || [], framing, meanLight(probe, px));
      } catch { res = {ok: true, msg: "Stand inside the outline, then tap the red button."}; }
      if (state === "live") {
        const now = performance.now();
        // a hint must hold for two checks in a row and stay up at least 1.2 s, so it doesn't flicker
        if (res.msg === pending && (res.msg !== shown || shownAt === 0) && now - shownAt > 1200) {
          if (res.ok && !wasOk && navigator.vibrate) navigator.vibrate(40);
          wasOk = res.ok; shown = res.msg; shownAt = now;
          hint.textContent = res.msg; hint.className = res.ok ? "ok" : ""; guide.classList.toggle("ok", res.ok);
        }
        pending = res.msg;
        res = {ok: res.ok && shown === res.msg, msg: res.msg};
        if (res.ok) { okSince = okSince || now; failSince = 0; } else { okSince = 0; failSince = failSince || now; }
        recBtn.disabled = ai && !res.ok;
        any.hidden = !(ai && !res.ok && now - (failSince || now) > 9000);
      }
    }
    checkT = setTimeout(loop, 350);
  }
  function countdown(n) {
    return new Promise(res => {
      let i = n; count.hidden = false; count.textContent = i;
      const t = setInterval(() => { i--; if (i <= 0) { clearInterval(t); count.hidden = true; res(); } else count.textContent = i; }, 1000);
    });
  }
  async function record() {
    if (state !== "live") return;
    state = "count"; recBtn.disabled = true; any.hidden = true;
    hint.textContent = framing === "full" ? "Get into position…" : "Get ready…"; hint.className = "";
    await countdown(framing === "full" ? 5 : 3);
    if (state !== "count") return;
    const vm = pickMime(VIDEO_TYPES), am = pickMime(AUDIO_TYPES);
    if (!vm) { hint.textContent = "This browser can't record video. Use “Record with phone camera” instead."; state = "live"; return; }
    const vr = new MediaRecorder(stream, {mimeType: vm, videoBitsPerSecond: 4.5e6});
    let ar = null; try { if (am) ar = new MediaRecorder(new MediaStream(stream.getAudioTracks()), {mimeType: am}); } catch { ar = null; }
    const vc = [], ac = [];
    vr.ondataavailable = e => e.data.size && vc.push(e.data);
    if (ar) ar.ondataavailable = e => e.data.size && ac.push(e.data);
    const vDone = new Promise(r => vr.onstop = r); let aDone = ar ? new Promise(r => ar.onstop = r) : Promise.resolve();
    try { vr.start(500); } catch { hint.textContent = "Recording couldn't start. Use “Record with phone camera” instead."; state = "live"; loop(); return; }
    if (ar) { try { ar.start(500); } catch { ar = null; } }
    if (!ar) aDone = Promise.resolve();
    recs = {vr, ar, vDone, aDone, vc, ac, vm, am};
    state = "recording"; t0 = performance.now(); recBtn.disabled = false; recBtn.classList.add("on"); recBtn.setAttribute("aria-label", "Stop recording");
    hint.textContent = "Recording… tap the red button when you're done."; hint.className = "rec";
    startPrompter();
    tick = setInterval(() => {
      const s = (performance.now() - t0) / 1000;
      timeEl.textContent = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")} / 0:${String(maxSec).padStart(2, "0")}`;
      if (s >= maxSec) finishRec();
    }, 200);
  }
  function startPrompter() {
    const inner = $("div", prompter);
    inner.textContent = script; prompter.hidden = !script;
    inner.style.transition = "none"; inner.style.transform = "translateY(0)";
    requestAnimationFrame(() => {
      const extra = Math.max(0, inner.scrollHeight - prompter.clientHeight + 20);
      const secs = Math.max(4, wordsOf(script).length / 2.4);
      inner.style.transition = `transform ${secs}s linear 1s`; inner.style.transform = `translateY(-${extra}px)`;
    });
  }
  async function finishRec() {
    if (state !== "recording") return;
    const secs = (performance.now() - t0) / 1000;
    clearInterval(tick); recBtn.classList.remove("on"); recBtn.setAttribute("aria-label", "Start recording"); prompter.hidden = true;
    state = "stopping"; recs.vr.stop(); recs.ar && recs.ar.stop();
    await Promise.all([recs.vDone, recs.aDone]);
    if (secs < 4) { hint.textContent = "That was very short. Tap the red button and say your full message."; state = "live"; loop(); return; }
    const video = new Blob(recs.vc, {type: recs.vm.split(";")[0]}), audio = recs.ac.length ? new Blob(recs.ac, {type: recs.am.split(";")[0]}) : null;
    result = {video, audio, seconds: secs, framing};
    stop(); state = "review";
    review.hidden = false; rev.src = URL.createObjectURL(video); rev.play().catch(() => {});
  }
  function close(val) {
    state = "idle"; stop(); clearInterval(tick); ui.hidden = true; review.hidden = true; rev.pause(); rev.removeAttribute("src");
    document.body.classList.remove("camOpen");
    const r = resolveFn; resolveFn = null; r && r(val);
  }
  recBtn.addEventListener("click", () => state === "recording" ? finishRec() : record());
  any.addEventListener("click", () => { recBtn.disabled = false; record(); });
  $("#camClose").addEventListener("click", () => close(null));
  $("#camFlip").addEventListener("click", () => { if (state !== "live") return; facing = facing === "user" ? "environment" : "user"; start().catch(e => hint.textContent = cameraHelp(e)); });
  $("#camFraming").addEventListener("click", e => { const b = e.target.closest("button"); if (!b || state !== "live") return; framing = b.dataset.k; drawGuide(); });
  $("#revAgain").addEventListener("click", () => { review.hidden = true; rev.pause(); start().catch(e => hint.textContent = cameraHelp(e)); });
  $("#revUse").addEventListener("click", () => close(result));
  document.addEventListener("keydown", e => { if (!ui.hidden && e.key === "Escape") close(null); });

  return {
    /** opens the recorder; resolves with {video, audio, seconds, framing} or null */
    async open(o) {
      framing = o.framing || "waist"; lockFraming = !!o.lockFraming; maxSec = o.maxSec || 30; script = o.script || ""; facing = "user";
      drawGuide(); ui.hidden = false; review.hidden = true; prompter.hidden = true; timeEl.textContent = ""; count.hidden = true;
      document.body.classList.add("camOpen");
      pose().catch(() => {}); // start loading the checker
      try { await start(); } catch (e) { close(null); throw Object.assign(new Error(cameraHelp(e)), {camera: true}); }
      return new Promise(r => resolveFn = r);
    },
    get framing() { return framing; },
  };
}

/* =====================================================================
   6. INIT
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
    rz.on && rz.on("payment.failed", () => {});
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
  const tiers = cfg.tiers || [];
  const preview = cfg.previewSeconds || 5;
  document.querySelectorAll(".pSec").forEach(e => e.textContent = preview);
  const COLORS = ["#3dffc2", "#5ef2ff", "#b28bff", "#ffb24d", "#ff6fb5"];
  const SOCIALS = [["linkedin", "LinkedIn"], ["instagram", "Instagram"], ["x", "X (Twitter)"], ["youtube", "YouTube"], ["facebook", "Facebook"]];
  const DEFAULT_Q = ["What do you do?", "How can you help me?", "Where can I find you?", "Where do I start?"];
  const st = {tier: (tiers.find(t => t.tierId === cfg.preselect) || tiers.find(t => t.highlight) || tiers[0] || {}).tierId,
    framing: "waist", look: "holo", greet: null, color: COLORS[0], char: null, faqs: DEFAULT_Q.map(q => ({q, clip: null})), lead: null, draft: null, uploaded: {}};
  const tier = () => tiers.find(t => t.tierId === st.tier) || {};
  const cam = Camera();

  const stage = Stage($("#cStageMount"), {allowAR: false, saveHref: "", onSave: () => false,
    onEmpty: () => { $("#cNote").textContent = "Record your video first, then tap here to see yourself."; },
    onEnd: hit => { if (hit) $("#cNote").textContent = `That's your free ${preview}-second preview. Unlock to see it all.`; }});
  stage.holo.S.limit = preview;
  stage.node.insertAdjacentHTML("beforeend", `<div class="wm"><span>HOLOCARD PREVIEW<br>HOLOCARD PREVIEW<br>HOLOCARD PREVIEW<br>HOLOCARD PREVIEW</span></div><span class="prevtag">PREVIEW</span>`);
  stage.holo.setStill("");

  const val = id => $("#" + id).value.trim();
  const scriptFor = n => `Hi, I'm ${n || "[your name]"}! Thanks for scanning my card. I help small businesses grow online. Tap save contact right below, and let's build something together.`;
  let autoScript = scriptFor(""); $("#script").value = autoScript;
  $("#name").addEventListener("input", () => { if ($("#script").value === autoScript) { autoScript = scriptFor(val("name")); $("#script").value = autoScript; sync(); } });
  function sync() {
    const socials = {}; SOCIALS.forEach(([k]) => { const u = val("s_" + k); if (/^https:\/\//i.test(u)) socials[k] = u; });
    const g = st.greet;
    const d = {name: val("name"), tagline: val("tagline"), title: val("title"), company: val("company"), email: val("email"), website: val("website"), phone: val("phone"),
      script: val("script"), color: st.color, socials, framing: g ? g.framing : st.framing, look: st.look,
      greetVideoUrl: "",
      voiceUrl: g?.voiceUrl || "", voiceSeconds: g?.seconds || 0, holoUrl: g?.holoUrl || "",
      faqs: tier().faq ? st.faqs.filter(f => f.clip).map(f => ({q: f.q, voiceUrl: f.clip.voiceUrl, voiceSec: f.clip.seconds, holoUrl: f.clip.holoUrl})) : []};
    stage.render(d);
    const wc = wordsOf(d.script).length, secs = Math.round(wc / 2.4);
    $("#scriptHint").textContent = `${wc} words ≈ ${secs} seconds${secs > 25 ? ": a bit long, try to keep it under 20 seconds" : ""}.`;
    return d;
  }

  /* steps */
  const ALL = [["plan", "Plan"], ["record", "Record"], ["details", "Details"], ["faq", "Answers"], ["pay", "Unlock"]];
  let steps = [], cur = 0;
  function buildSteps() {
    steps = ALL.filter(([k]) => k !== "faq" || tier().faq);
    $("#stepper").innerHTML = steps.map(([k, l], i) => `<button type="button" data-i="${i}">${i + 1} · ${l}</button>`).join("");
    go(Math.min(cur, steps.length - 1), true);
  }
  function go(i, force) {
    if (!force && i > cur) for (let j = cur; j < i; j++) if (!validate(steps[j][0])) { i = j; break; }
    cur = i; const key = steps[i][0];
    document.querySelectorAll("[data-panel]").forEach(p => p.hidden = p.dataset.panel !== key);
    document.querySelectorAll("#stepper button").forEach((b, j) => { b.removeAttribute("aria-current"); if (j === i) b.setAttribute("aria-current", "step"); b.classList.toggle("done", j < i); });
    $("#createView").dataset.step = key;
    if ((key === "faq" || key === "pay") && st.greet) saveLead().catch(() => {});
    if (key === "record") { segmenter().catch(() => {}); pose().catch(() => {}); } // start downloading the cut-out models early
    if (key === "pay") {
      if (!st.viewed) { st.viewed = true; track("ViewContent", {value: tier().price, tier: tier().tierId}); }
      $("#liveNote").hidden = !tier().video; $("#shipBox").hidden = !tier().nfc;
      if (!val("sName")) $("#sName").value = val("name"); if (!val("sPhone")) $("#sPhone").value = val("phone");
      const t = tier(); $("#checkout").textContent = t.price ? `Unlock for ₹${Number(t.price).toLocaleString("en-IN")}` : "Unlock my card";
    }
    const panel = document.querySelector(`[data-panel="${key}"]`);
    (matchMedia("(max-width:820px)").matches ? panel : document.body).scrollIntoView({behavior: "smooth", block: "start"});
  }
  function err(key, msg) { const e = $("#e-" + key); if (e) e.textContent = msg || ""; return !msg; }
  function validate(key) {
    if (key === "record") {
      if (!val("name")) return err("record", "Add your name.");
      if (!val("script") || /\[your name\]/.test(val("script"))) return err("record", "Write what you'll say (put your name in it). It scrolls on screen while you record.");
      if (!$("#consent").checked) return err("record", "Please tick the box to confirm this is you.");
      if (!st.greet) return err("record", "Record your video to continue.");
      if (st.look === "character" && !st.greet.greenBlob) return err("record", "For the 3D character, please record your video again.");
      return err("record");
    }
    if (key === "details") {
      if (!val("name")) return err("details", "Add your name.");
      if (!/^\+?[0-9 ()-]{8,}$/.test(val("phone"))) return err("details", "Add your mobile number.");
      if (val("email") && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(val("email"))) return err("details", "That email doesn't look right.");
      if (st.look === "character" && !st.char) return err("details", "Make your 3D character and tap the one you like.");
      return err("details");
    }
    if (key === "faq") { const ok = st.faqs.every(f => f.q.trim() && f.clip); return ok ? err("faq") : err("faq", "Add a question and record an answer for all 4."); }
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
  $("#plans").addEventListener("change", e => { if (e.target.name === "plan") { st.tier = e.target.value; buildSteps(); renderLooksel(); applyPreviewLook(); sync(); } });
  renderPlans();

  /* style: hologram / 3D natural / 3D character (character needs a plan that includes it) */
  const LOOKSEL = [["holo", "✦ Hologram", "Glowing sci-fi you"], ["real", "◐ 3D natural", "Real colours, depth"], ["character", "☺ 3D character", "Animated avatar of you"]];
  function renderLooksel() {
    const canChar = !!tier().character;
    if (!canChar && st.look === "character") st.look = "holo";
    $("#looksel").innerHTML = LOOKSEL.map(([k, l, d]) => `<button type="button" data-k="${k}" aria-pressed="${k === st.look}"><b>${l}</b><span>${k === "character" && !canChar ? '<span class="lock">🔒 ₹' + Number((tiers.find(t => t.character) || {}).price || 0).toLocaleString("en-IN") + ' plan</span>' : d}</span></button>`).join("");
    $("#colourWrap").hidden = st.look !== "holo";
    $("#charBox").hidden = st.look !== "character";
  }
  $("#looksel").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.k === "character" && !tier().character) {
      const up = tiers.find(t => t.character); if (!up) return;
      st.tier = up.tierId; renderPlans(); buildSteps();
      err("record", `Switched to the ${up.name} plan (₹${Number(up.price).toLocaleString("en-IN")}) for the 3D character.`);
    }
    st.look = b.dataset.k; renderLooksel(); applyPreviewLook(); sync();
  });
  function applyPreviewLook() {
    if (st.look === "character" && st.char) stage.holo.setStill(st.char, false);
    else if (st.greet) stage.holo.setStill(st.greet.posterUrl, true);
  }

  /* framing */
  function renderFraming() {
    $("#framing").innerHTML = FRAMINGS.map(([k, l]) => `<button type="button" data-k="${k}" aria-pressed="${k === st.framing}">${l}</button>`).join("");
    $("#framingTip").textContent = FRAMINGS.find(f => f[0] === st.framing)[2];
  }
  $("#framing").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; st.framing = b.dataset.k; renderFraming(); });
  renderFraming();

  /* turning a recording into a hologram clip */
  const ov = (t, x, p) => { $("#overlay").hidden = false; $(".bar", $("#overlay")).hidden = false; $("#ovTitle").textContent = t; $("#ovText").textContent = x || ""; $("#ovBar").style.width = Math.round((p || 0) * 100) + "%"; };
  async function makeClip(rec, label) {
    ov(`Turning ${label} into a hologram…`, "Cutting out the background on your phone. Takes a little longer than the video. Keep this page open.", .02);
    try {
      const sound = await soundOf(rec);
      if (!sound) throw new Error("We couldn't read the sound. Record again, and allow the microphone.");
      if (sound.silent) throw new Error("We couldn't hear you. Check the microphone isn't blocked and record again.");
      if (sound.seconds < 4) throw new Error("Please record at least 4 seconds.");
      const c = await cutout(rec.video, {seconds: rec.seconds || sound.seconds, framing: rec.framing, green: st.look === "character", onProgress: p => $("#ovBar").style.width = Math.round(p * 100) + "%"});
      return {framing: rec.framing, seconds: sound.seconds, voiceBlob: sound.wav, voiceUrl: URL.createObjectURL(sound.wav),
        holoBlob: c.holoBlob, holoUrl: URL.createObjectURL(c.holoBlob), posterBlob: c.posterBlob, posterUrl: URL.createObjectURL(c.posterBlob),
        faceBlob: c.faceBlob, stillBlob: c.stillBlob, greenBlob: c.greenBlob};
    } finally { $("#overlay").hidden = true; }
  }
  async function recordGreeting(fromFile) {
    err("record");
    if (!val("name")) return err("record", "Add your name first.");
    if (!val("script") || /\[your name\]/.test(val("script"))) return err("record", "Write what you'll say first (put your name in it). It scrolls on screen while you record.");
    if (!$("#consent").checked) return err("record", "Please tick the box to confirm this is you.");
    let rec = null;
    try {
      if (fromFile) rec = {video: fromFile, audio: null, seconds: 0, framing: st.framing};
      else rec = await cam.open({framing: st.framing, script: val("script"), maxSec: 30});
      if (!rec) return;
      st.framing = rec.framing; renderFraming();
      const clip = await makeClip(rec, "your video");
      st.greet = clip; st.uploaded = {}; st.char = null; $("#charPicks").innerHTML = ""; st.lead = null;
      stage.holo.S.framing = clip.framing;
      await stage.holo.setStill(clip.posterUrl, true);
      sync();
      showGreetState();
      $("#cNote").textContent = "Tap ▶ Tap to hear me to watch your hologram.";
    } catch (e) {
      err("record", e.message || "Something went wrong. Please try again.");
      if (e.camera) showCamFallback();
    }
  }
  function showGreetState() {
    const s = $("#greetState"); s.hidden = !st.greet;
    if (!st.greet) return;
    s.innerHTML = `<span class="ok">✓ Your hologram is ready (${Math.round(st.greet.seconds)} s).</span> <button type="button" class="btn small" id="playGreet">▶ Watch it</button>`;
    $("#openCam").textContent = "↺ Record again";
    $("#playGreet").onclick = () => { stage.node.scrollIntoView({behavior: "smooth", block: "center"}); stage.greet().catch(() => {}); };
  }
  function showCamFallback() {
    if ($("#nativeCam")) return;
    $("#greetBox").insertAdjacentHTML("beforeend", `<label class="btn small upl" id="nativeCam">Record with phone camera<input type="file" accept="video/*" capture="user"></label>
      ${IN_APP ? `<a class="btn small" href="${esc(openInBrowserHref())}">Open in ${IS_ANDROID ? "Chrome" : "Safari"}</a>` : ""}`);
    $("#nativeCam input").addEventListener("change", e => { const f = e.target.files[0]; if (f) recordGreeting(f); e.target.value = ""; });
  }
  if (IN_APP) showCamFallback();
  renderLooksel();
  $("#openCam").addEventListener("click", () => recordGreeting(null));
  $("#upVideo").addEventListener("change", e => { const f = e.target.files[0]; if (f) recordGreeting(f); e.target.value = ""; });

  /* lead: saved as soon as we have a name, phone and the face photo */
  async function saveLead(force) {
    if (!val("name") || !/^\+?[0-9 ()-]{8,}$/.test(val("phone")) || !st.greet) return;
    if (st.lead && !force) return;
    if (!st.uploaded.face && st.greet.faceBlob) st.uploaded.face = await uploadBlob(st.greet.faceBlob, "face");
    if (!st.uploaded.face) return;
    st.lead = await call("saveLead", {lead: {name: val("name"), phone: val("phone"), faceUrl: st.uploaded.face, bodyUrl: st.uploaded.still || "", consent: true}, existing: st.lead || st.draft});
    st.draft = st.lead;
    if (!st.leadTracked) { st.leadTracked = true; track("Lead", {tier: tier().tierId}); }
  }

  /* 3D character: made from a frame of their own video */
  let charPoll = 0;
  $("#makeChar").addEventListener("click", async () => {
    err("details");
    if (!st.greet || !st.greet.stillBlob) return err("details", "Record your video first.");
    if (!/^\+?[0-9 ()-]{8,}$/.test(val("phone"))) return err("details", "Add your mobile number first.");
    $("#makeChar").disabled = true; $("#charState").textContent = "Uploading…";
    try {
      if (!st.uploaded.still) st.uploaded.still = await uploadBlob(st.greet.stillBlob, "body");
      await saveLead(true);
      await call("generateLook", {slug: st.lead.slug, token: st.lead.token, choice: {mode: "character"}});
      $("#charState").textContent = "Creating your character… about 30 seconds.";
      $("#charPicks").insertAdjacentHTML("beforeend", '<div class="ph">Creating…</div>'.repeat(2));
      clearInterval(charPoll);
      charPoll = setInterval(async () => {
        try {
          const r = await call("lookStatus", {slug: st.lead.slug, token: st.lead.token});
          $("#charPicks").innerHTML = r.looks.map(u => `<button type="button" data-u="${esc(u)}" aria-pressed="${u === st.char}" style="background-image:url('${esc(u)}')" aria-label="Choose this character"></button>`).join("") + '<div class="ph">Creating…</div>'.repeat(r.pending);
          if (!r.pending) { clearInterval(charPoll); $("#makeChar").disabled = r.left <= 0; $("#makeChar").textContent = r.left ? `↺ Make more (${r.left} left)` : "No tries left";
            $("#charState").textContent = r.looks.length ? "Tap the one you like." : "That didn't work. Please try again."; }
        } catch (e) { clearInterval(charPoll); $("#charState").textContent = e.message; $("#makeChar").disabled = false; }
      }, 3500);
    } catch (e) { $("#charState").textContent = ""; err("details", e.message); $("#makeChar").disabled = false; }
  });
  $("#charPicks").addEventListener("click", e => {
    const b = e.target.closest("button[data-u]"); if (!b) return;
    st.char = b.dataset.u; document.querySelectorAll("#charPicks button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    applyPreviewLook(); err("details");
  });

  /* details */
  $("#socialInputs").innerHTML = SOCIALS.map(([k, l]) => `<label class="field">${l}<input id="s_${k}" type="url" placeholder="https://" maxlength="200"></label>`).join("");
  $("#swatches").innerHTML = COLORS.map(c => `<button class="sw" type="button" data-c="${c}" style="background:${c}" aria-label="Colour ${c}" aria-pressed="${c === st.color}"></button>`).join("");
  $("#swatches").addEventListener("click", e => { const b = e.target.closest(".sw"); if (!b) return; st.color = b.dataset.c; document.querySelectorAll(".sw").forEach(x => x.setAttribute("aria-pressed", String(x === b))); sync(); });
  document.querySelectorAll("#createView input, #createView textarea").forEach(i => i.addEventListener("input", sync));

  /* FAQ answers: recorded on video with the same framing */
  function renderFaqs() {
    $("#faqRows").innerHTML = st.faqs.map((f, i) => `<div class="faqrow"><label class="field">Question ${i + 1}<input data-q="${i}" maxlength="40" value="${esc(f.q)}"></label>
      <div class="row"><button type="button" class="btn small ${f.clip ? "" : "holo"}" data-rec="${i}">${f.clip ? "↺ Record again" : "● Record answer"}</button>
      ${f.clip ? `<span class="ok small">✓ ${Math.round(f.clip.seconds)} s</span><button type="button" class="btn small" data-play="${i}">▶ Watch</button>` : ""}</div></div>`).join("");
  }
  renderFaqs();
  $("#faqRows").addEventListener("input", e => { const i = e.target.dataset.q; if (i != null) { st.faqs[i].q = e.target.value; sync(); } });
  $("#faqRows").addEventListener("click", async e => {
    const r = e.target.closest("[data-rec]"), p = e.target.closest("[data-play]");
    if (p) { const f = st.faqs[+p.dataset.play]; stage.node.scrollIntoView({behavior: "smooth", block: "center"}); stage.holo.play({audioUrl: f.clip.voiceUrl, videoUrl: f.clip.holoUrl, stacked: true, seconds: f.clip.seconds}).catch(() => {}); return; }
    if (!r) return;
    const i = +r.dataset.rec, f = st.faqs[i]; err("faq");
    if (!f.q.trim()) return err("faq", `Type question ${i + 1} first.`);
    try {
      const rec = await cam.open({framing: st.greet?.framing || st.framing, lockFraming: true, script: `Answer: ${f.q}`, maxSec: 20});
      if (!rec) return;
      f.clip = await makeClip(rec, "your answer");
      renderFaqs(); sync();
    } catch (e2) { err("faq", e2.message || "Something went wrong."); }
  });

  /* checkout */
  $("#checkout").addEventListener("click", async () => {
    for (let j = 0; j < steps.length - 1; j++) if (!validate(steps[j][0])) { go(j, true); return; }
    const t = tier();
    if (t.nfc && !(val("sName") && val("sAddr") && val("sCity") && /^\d{6}$/.test(val("sPin")) && val("sPhone"))) return err("pay", "Fill in the delivery address (6-digit PIN).");
    err("pay"); $("#checkout").disabled = true;
    try {
      const g = st.greet, jobs = [];
      const need = (key, blob, kind) => { if (!st.uploaded[key] && blob) jobs.push([key, blob, kind]); };
      need("face", g.faceBlob, "face"); need("voice", g.voiceBlob, "voice"); need("holo", g.holoBlob, "holo"); need("poster", g.posterBlob, "poster");
      if (t.faq) st.faqs.forEach((f, i) => { need("fv" + i, f.clip.voiceBlob, "answer"); need("fh" + i, f.clip.holoBlob, "holo"); });
      if (st.look === "character") {
        need("motion", g.greenBlob, "motion");
        if (t.faq) st.faqs.forEach((f, i) => { if (!f.clip.greenBlob) throw new Error(`Please record answer ${i + 1} again for the 3D character.`); need("fm" + i, f.clip.greenBlob, "motion"); });
      }
      const total = jobs.reduce((s, j) => s + j[1].size, 0) || 1; let done = 0;
      for (const [key, blob, kind] of jobs) {
        ov("Uploading your hologram…", `${(total / 1048576).toFixed(1)} MB. Please keep this page open.`, done / total);
        st.uploaded[key] = await uploadBlob(blob, kind, p => $("#ovBar").style.width = Math.round((done + blob.size * p) / total * 100) + "%");
        done += blob.size;
      }
      ov("Opening secure payment…", "", 1);
      if (!st.draft) await saveLead(true);
      if (!st.draft) throw new Error("Please add your name and mobile number.");
      const d = sync(), U = st.uploaded;
      track("InitiateCheckout", {value: t.price, tier: t.tierId});
      const draft = {...d, faceUrl: U.face || "", posterUrl: U.poster, holoUrl: U.holo, voiceUrl: U.voice, voiceSeconds: g.seconds, framing: g.framing,
        look: st.look, charUrl: st.look === "character" ? st.char : "", motionUrl: st.look === "character" ? U.motion : "", bodyUrl: U.still || "",
        faqs: t.faq ? st.faqs.map((f, i) => ({q: f.q, voiceUrl: U["fv" + i], voiceSec: f.clip.seconds, holoUrl: U["fh" + i], motionUrl: U["fm" + i] || ""})) : [],
        shipping: t.nfc ? {name: val("sName"), address: val("sAddr"), city: val("sCity"), pin: val("sPin"), phone: val("sPhone")} : null};
      const co = await call("checkout", {draft, tierId: t.tierId, existing: st.draft});
      st.draft = {slug: co.slug, token: co.token};
      try { localStorage.setItem("hc_pending", JSON.stringify({slug: co.slug, token: co.token, at: Date.now()})); } catch {}
      $("#overlay").hidden = true;
      const pay = co.demo ? await demoPay(co) : await razorpayPay(co);
      if (pay.status !== "Successful") { err("pay", pay.status === "Cancelled" ? "Payment cancelled. Your hologram is saved: tap Unlock again any time." : "The payment didn't go through. Please try again."); return; }
      ov("Confirming payment…", "", 1);
      const res = await call("confirmPayment", {orderId: co.orderId, paymentId: pay.paymentId, signature: pay.signature});
      track("Purchase", {value: res.amount, tier: res.tierId, id: co.orderId});
      ov("Making your WhatsApp video…", "Almost done.", 0);
      try {
        stage.node.querySelector(".wm")?.remove(); stage.node.querySelector(".prevtag")?.remove();
        const {blob} = await stage.holo.record({audioUrl: g.voiceUrl, videoUrl: g.holoUrl, stacked: true, glowAt: glowTime(d.script, g.seconds, .4), seconds: g.seconds}, p => $("#ovBar").style.width = Math.round(p * 80) + "%");
        ov("Saving your video…", "", .85);
        await call("saveVideo", {slug: res.slug, token: res.token, videoUrl: await uploadBlob(blob, "video")});
      } catch (e) { console.warn(e); }
      ov("Done!", "Opening your card…", 1);
      try { localStorage.removeItem("hc_pending"); localStorage.setItem("hc_owner_" + res.slug, res.token); } catch {}
      location.href = `/c/${encodeURIComponent(res.slug)}?k=${encodeURIComponent(res.token)}&new=1`;
    } catch (e) { $("#overlay").hidden = true; err("pay", e.message || "Something went wrong. Please try again."); }
    finally { $("#checkout").disabled = false; }
  });

  buildSteps(); sync();
  // came back after paying in another app (UPI)? offer the card
  (async () => {
    let p = null; try { p = JSON.parse(localStorage.getItem("hc_pending") || "null"); } catch {}
    if (!p || Date.now() - p.at > 7 * 864e5) return;
    try {
      const c = await call("cardOwner", {slug: p.slug, token: p.token});
      if (c && c.status === "paid") {
        localStorage.removeItem("hc_pending"); localStorage.setItem("hc_owner_" + p.slug, p.token);
        $("#createView").insertAdjacentHTML("afterbegin", `<div class="panel" style="grid-column:1/-1;border-color:var(--ok)"><b>✓ Your payment went through.</b><a class="btn gold" href="/c/${esc(p.slug)}?k=${esc(p.token)}">Open my HoloCard</a></div>`);
      }
    } catch {}
  })();
}

/* ======================= CARD ======================= */
async function initCard(cfg, site) {
  $("#cardView").hidden = false;
  let card = cfg.card, owner = false;
  try {
    if (cfg.ownerToken) localStorage.setItem("hc_owner_" + cfg.slug, cfg.ownerToken);
    else cfg.ownerToken = localStorage.getItem("hc_owner_" + cfg.slug) || "";
  } catch {}
  if (/[?&]k=/.test(location.search)) history.replaceState(null, "", location.pathname); // don't let the private link be copied and shared
  if (cfg.ownerToken) { try { const c = await call("cardOwner", {slug: cfg.slug, token: cfg.ownerToken}); if (c) { card = c; owner = true; } } catch {} }
  if (!card) { $("#cardView").innerHTML = '<p class="muted" style="text-align:center;padding:60px 20px">This card isn\'t available.</p>'; return; }
  const link = site + "/c/" + card.slug;
  $("#makeOwn").href = cfg.makeOwnUrl || "/create";
  const stage = Stage($("#kStageMount"), {
    allowAR: true,
    saveHref: `/api/vcard/${encodeURIComponent(card.slug)}`,
    onARBlocked: e => alertBox(cameraHelp(e)),
  });
  function apply() {
    stage.render(card);
    stage.holo.S.framing = card.framing || "full";
    if (card.look === "character" && card.charUrl) stage.holo.setStill(card.charUrl, false);
    else if (card.posterUrl) stage.holo.setStill(card.posterUrl, true); else stage.holo.setStill(card.bodyUrl || card.faceUrl);
    if (card.idleVideoUrl) stage.holo.setIdle(card.idleVideoUrl);
  }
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
      : (card.plan?.video || card.look === "character") && g !== "live" ? "Your 3D character is being animated, usually within 24 hours. Your card updates by itself; until then it shows your character still with your voice."
      : card.plan?.nfc ? "Your NFC card will be programmed with your link and posted to you." : "Share your link or QR code. Visitors can save you in one tap.";
    $("#vidLink").hidden = !card.videoUrl; if (card.videoUrl) $("#vidLink").href = card.videoUrl;
    $("#vidMake").textContent = card.videoUrl ? "Make it again" : "Make my video";
  }
  renderOwner();
  const waiting = () => card.status !== "paid" || ((card.plan?.video || card.look === "character") && card.genStatus !== "live");
  if (waiting()) { const t = setInterval(async () => { try { const c = await call("cardOwner", {slug: card.slug, token: cfg.ownerToken}); if (c) window.__onCardUpdate(c); if (!waiting()) clearInterval(t); } catch {} }, 15000); }
  window.__onCardUpdate = c => { const wasLive = card.genStatus === "live"; card = {...card, ...c}; renderOwner(); if (!wasLive && c.genStatus === "live") apply(); };
  $("#vidMake").addEventListener("click", async () => {
    $("#vidMake").disabled = true; $("#vidNote").textContent = "Recording… keep this tab open.";
    try {
      const {blob} = await stage.holo.record({audioUrl: card.voiceUrl, ...greetClip(card), glowAt: glowTime(card.script, card.voiceSeconds || 10, card.holoUrl ? .4 : .5), seconds: card.voiceSeconds}, p => $("#vidNote").textContent = `Recording… ${Math.round(p * 100)}%`);
      $("#vidNote").textContent = "Saving…"; const url = await uploadBlob(blob, "video");
      await call("saveVideo", {slug: card.slug, token: cfg.ownerToken, videoUrl: url}); card.videoUrl = url; renderOwner();
      $("#vidNote").textContent = "Saved. Open it, then Share or Save to keep it on your phone.";
    } catch (e) { $("#vidNote").textContent = e.message || "Couldn't make the video."; }
    finally { $("#vidMake").disabled = false; }
  });
}


}
