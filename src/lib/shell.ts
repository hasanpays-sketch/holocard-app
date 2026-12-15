// Markup for the hologram app (create + card views). Behaviour is in /public/holo/app.js.
// Plain HTML in a template string: don't use backticks or "${" inside it.
export const SHELL = `
<div id="loading">Loading…</div>

<!-- ==================== THE HOLOGRAM STAGE (create preview, card, AR) ==================== -->
<template id="stageTpl">
  <div class="stage">
    <div class="bokeh"></div>
    <canvas width="720" height="1360"></canvas>
    <div class="hdr"><div class="tag"></div><div class="nm"></div></div>
    <div class="arpill" hidden></div>
    <div class="soc l"></div><div class="soc r"></div>
    <div class="spin" aria-hidden="true">↔ DRAG ME TO TURN</div>
    <div class="sizer" hidden><span>SIZE</span><input type="range" min="40" max="160" value="100" aria-label="Hologram size"></div>
    <div class="ctrl">
      <div class="faqs" hidden></div>
      <div class="row">
        <button class="btn holo hear">▶ Tap to hear me</button>
        <a class="btn gold save" id="saveBtn" target="_top">Save contact</a>
      </div>
      <div class="row arrow">
        <button class="btn line ar">✦ Put me on your desk</button>
      </div>
    </div>
  </div>
</template>

<!-- ======================= CREATE ======================= -->
<section id="createView" hidden>
  <div id="cStageBox">
    <div id="cStageMount"></div>
    <p class="muted small" id="cNote" style="text-align:center">Your preview updates as you go.</p>
  </div>
  <div style="display:grid;gap:12px">
    <nav class="stepper" id="stepper" aria-label="Steps"></nav>

    <div class="panel" data-panel="plan">
      <h2>Choose your HoloCard</h2>
      <div class="plans" id="plans"></div>
      <div class="nav"><span></span><button class="btn gold" data-next>Next: record yourself</button></div>
    </div>

    <div class="panel" data-panel="record" hidden>
      <h2>Record your hologram</h2>
      <p class="muted small">Prop your phone up (or ask a friend), stand in the outline and say a short hello. We cut out the background so the real you appears as a hologram. Nothing is shared until you pay.</p>
      <div><div class="field" style="margin-bottom:8px">Choose your style</div><div class="looksel" id="looksel"></div></div>
      <label class="field">Your name<input id="name" autocomplete="name" maxlength="60" placeholder="As you'd like it on your card"></label>
      <div><div class="field" style="margin-bottom:8px">How much of you?</div><div class="chips" id="framing"></div>
        <p class="muted small" id="framingTip" style="margin-top:6px"></p></div>
      <label class="field">What you'll say (10–20 seconds). It scrolls on screen while you record.
        <textarea id="script" maxlength="400"></textarea>
        <span class="muted small" id="scriptHint"></span>
      </label>
      <p class="muted small">Keep the words <b>"tap save contact"</b>: the Save contact button lights up when you say them.</p>
      <label class="check"><input type="checkbox" id="consent"><span>This is me, and I agree to my video and voice being used to make my HoloCard.</span></label>
      <div class="recbox" id="greetBox">
        <button class="btn holo big" id="openCam" type="button">● Record my video</button>
        <label class="btn upl small">or upload a video<input type="file" accept="video/*" id="upVideo"></label>
        <div class="recstate" id="greetState" hidden></div>
      </div>
      <p class="err" id="e-record" role="alert"></p>
      <div class="nav"><button class="btn" data-prev>Back</button><button class="btn gold" data-next>Next: your details</button></div>
    </div>

    <div class="panel" data-panel="details" hidden>
      <h2>Your card details</h2>
      <div class="grid2">
        <label class="field">Mobile / WhatsApp<input id="phone" type="tel" autocomplete="tel" maxlength="20" placeholder="+91 98xxx xxxxx"></label>
        <label class="field">Tagline (above your name)<input id="tagline" maxlength="40" placeholder="e.g. AI made easy"></label>
        <label class="field">Role<input id="title" maxlength="60" placeholder="e.g. Real estate consultant"></label>
        <label class="field">Company<input id="company" maxlength="60" autocomplete="organization"></label>
        <label class="field">Email<input id="email" type="email" autocomplete="email" maxlength="80"></label>
        <label class="field">Website<input id="website" type="url" maxlength="120" placeholder="https://"></label>
      </div>
      <div class="field">Social profiles (paste links)</div>
      <div class="grid2" id="socialInputs"></div>
      <div id="colourWrap"><div class="field" style="margin-bottom:8px">Hologram colour</div><div class="row" id="swatches"></div></div>
      <div id="charBox" class="recbox" hidden>
        <b>Your 3D character</b>
        <p class="muted small">We turn a frame of your video into a 3D animated character. Pick the one you like. After you pay, it copies your movements from your video and talks in your voice (ready within 24 hours).</p>
        <button class="btn holo" id="makeChar" type="button">✦ Make my 3D character</button>
        <span class="muted small" id="charState"></span>
        <div class="looks" id="charPicks"></div>
      </div>
      <p class="err" id="e-details" role="alert"></p>
      <div class="nav"><button class="btn" data-prev>Back</button><button class="btn gold" data-next>Next</button></div>
    </div>

    <div class="panel" data-panel="faq" hidden>
      <h2>Your 4 quick answers</h2>
      <p class="muted small">Visitors tap a question and you answer it on video. Keep each answer under 15 seconds. Same spot, same framing as your greeting.</p>
      <div id="faqRows" style="display:grid;gap:10px"></div>
      <p class="err" id="e-faq" role="alert"></p>
      <div class="nav"><button class="btn" data-prev>Back</button><button class="btn gold" data-next>Next: preview</button></div>
    </div>

    <div class="panel" data-panel="pay" hidden>
      <h2>Your free preview</h2>
      <p class="muted">Tap <b>Tap to hear me</b> on your hologram to see the first <span class="pSec">5</span> seconds.</p>
      <p class="muted small" id="liveNote" hidden>Your <b>live</b> hologram is finished by our team after payment, usually within 24 hours. Until then your card shows this version.</p>
      <div id="shipBox" hidden style="display:grid;gap:10px">
        <h3>Where should we send your NFC card?</h3>
        <div class="grid2">
          <label class="field">Full name<input id="sName" autocomplete="name" maxlength="60"></label>
          <label class="field">Phone<input id="sPhone" type="tel" autocomplete="tel" maxlength="20"></label>
          <label class="field" style="grid-column:1/-1">Address<input id="sAddr" autocomplete="street-address" maxlength="200"></label>
          <label class="field">City<input id="sCity" autocomplete="address-level2" maxlength="60"></label>
          <label class="field">PIN code<input id="sPin" inputmode="numeric" maxlength="6" autocomplete="postal-code"></label>
        </div>
      </div>
      <p class="err" id="e-pay" role="alert"></p>
      <div class="nav"><button class="btn" data-prev>Back</button><button class="btn gold" id="checkout">Unlock my card</button></div>
      <p class="muted small">Secure payment by UPI, cards or netbanking, through Razorpay. Your video and voice are used only for your card.</p>
    </div>
  </div>
</section>

<!-- ======================= CAMERA RECORDER ======================= -->
<div id="cam" hidden role="dialog" aria-modal="true" aria-label="Record your video">
  <video id="camVid" playsinline muted autoplay></video>
  <svg id="camGuide" aria-hidden="true"><path d=""/></svg>
  <div class="camTop">
    <button class="camIc" id="camClose" type="button" aria-label="Close camera">✕</button>
    <div class="chips" id="camFraming"></div>
    <button class="camIc" id="camFlip" type="button" aria-label="Switch camera">⟲</button>
  </div>
  <div id="camPrompter" aria-hidden="true"><div></div></div>
  <div id="camHint" role="status" aria-live="polite">Starting camera…</div>
  <div id="camCount" aria-live="assertive"></div>
  <div class="camBot">
    <span id="camTime"></span>
    <button class="recbtn big" id="camRec" type="button" aria-label="Start recording"><i></i></button>
    <button class="btn small" id="camAnyway" type="button" hidden>Record anyway</button>
  </div>
  <div id="camReview" hidden>
    <video id="revVid" playsinline controls></video>
    <p class="muted small" style="text-align:center">Watch it back. Happy with it?</p>
    <div class="row" style="justify-content:center"><button class="btn" id="revAgain" type="button">↺ Record again</button><button class="btn gold" id="revUse" type="button">✓ Use this video</button></div>
  </div>
</div>

<div id="overlay" hidden><div class="box"><h2 id="ovTitle">Uploading…</h2><div class="bar"><i id="ovBar"></i></div><p class="muted" id="ovText">Please keep this page open.</p></div></div>

<!-- ======================= CARD ======================= -->
<section id="cardView" hidden>
  <div id="kStageMount"></div>
  <div class="owner" id="ownerBox" hidden>
    <div class="row" style="justify-content:space-between"><h3>Your HoloCard</h3><span class="pill" id="kStatus"></span></div>
    <p class="muted small" id="kNote"></p>
    <label class="field">Your link<input id="kLink" readonly></label>
    <div class="row"><button class="btn gold" id="kCopy">Copy link</button><a class="btn" id="kWa" target="_blank" rel="noopener">Share on WhatsApp</a></div>
    <div id="qrBox"><img id="qrImg" alt="QR code for your card"><div style="display:grid;gap:8px"><b>QR code</b><span class="muted small">Print it, put it on slides, or show it from your phone. Long-press to save.</span><a class="btn" id="qrDl" download="holocard-qr.png">Download QR</a></div></div>
    <div style="display:grid;gap:8px"><b>Video for WhatsApp &amp; Instagram</b>
      <div class="row"><a class="btn" id="vidLink" target="_blank" rel="noopener" hidden>Open my video</a><button class="btn" id="vidMake">Make my video</button></div>
      <span class="muted small" id="vidNote"></span></div>
  </div>
  <p class="mk"><a id="makeOwn" target="_top" class="small">Make your own HoloCard →</a></p>
</section>
`;
