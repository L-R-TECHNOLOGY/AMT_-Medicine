/* Ansuman Memorial Trust – automatic chat assistant (floating button above WhatsApp, bottom right).
   Rule-based, runs in the browser. Answers from the page FAQ and the contact details set in /admin
   (Website & enquiries). Call-back requests post to /api/enquiries with the chat transcript. */
(function () {
  if (window.__amtChat) return;
  window.__amtChat = true;
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
  const digits = (p) => String(p || "").replace(/\D/g, "");
  let SET = {}, AREAS = [];
  const waNum = () => { const d = digits(SET.whatsapp); return d.length === 10 ? "91" + d : d.length > 10 ? d : ""; };
  fetch("/api/public").then((r) => r.json()).then((j) => { SET = j.settings || {}; AREAS = j.areas || []; refreshWa(); }).catch(() => {});

  const css = `
.amfl{position:fixed;right:14px;bottom:calc(16px + env(safe-area-inset-bottom,0px));display:grid;gap:10px;z-index:40}
.amfl>a,.amfl>button{display:grid;place-items:center;width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;color:#fff;box-shadow:0 8px 22px rgba(0,0,0,.28);transition:transform .2s;text-decoration:none;position:relative}
.amfl>a:hover,.amfl>button:hover{transform:scale(1.07)}
.amfl svg{width:28px;height:28px}
.amwa{background:#25d366}
.ambtn{background:linear-gradient(135deg,#2f5fc4,#7c3aed 50%,#03a84e)}
.amdot{position:absolute;top:2px;right:2px;width:13px;height:13px;border-radius:50%;background:#ef4444;border:2px solid #fff}
.amtip{position:absolute;right:68px;top:50%;transform:translateY(-50%);background:#fff;color:#2b1a0b;font:600 13.5px/1.35 Figtree,system-ui,sans-serif;padding:9px 13px;border-radius:14px 14px 4px 14px;width:210px;text-align:left;box-shadow:0 10px 28px rgba(0,0,0,.25)}
.amtip[hidden],.amdot[hidden],#amcb[hidden]{display:none}
#amcb{position:fixed;right:84px;bottom:calc(14px + env(safe-area-inset-bottom,0px));width:370px;max-width:calc(100vw - 100px);height:min(580px,calc(100dvh - 40px));display:flex;flex-direction:column;background:#fff;color:#2b1a0b;border:1px solid #f0dcc4;border-radius:22px;box-shadow:0 30px 70px -20px rgba(0,0,0,.45);z-index:60;overflow:hidden;font:14.5px/1.45 Figtree,system-ui,sans-serif}
.amhd{display:flex;align-items:center;gap:11px;padding:12px 12px 12px 14px;background:linear-gradient(120deg,#9c4106,#c2570a 55%,#1f6fb5);color:#fff}
.amhd img{width:42px;height:42px;border-radius:50%;background:#fff;object-fit:contain;padding:3px}
.amhd b{display:block;font-size:16px}.amhd small{opacity:.9}.amhd div{flex:1}
.amx{background:rgba(255,255,255,.2);border:0;color:#fff;width:34px;height:34px;border-radius:50%;cursor:pointer;font-size:20px}
.amlog{flex:1;overflow-y:auto;padding:14px 12px 8px;display:flex;flex-direction:column;gap:9px;background:#fff8ef;overscroll-behavior:contain}
.amm{max-width:86%;padding:9px 12px;border-radius:16px;word-wrap:break-word}
.amm.b{align-self:flex-start;background:#fff;border:1px solid #f0dcc4;border-bottom-left-radius:5px}
.amm.u{align-self:flex-end;background:#c2570a;color:#fff;border-bottom-right-radius:5px}
.amm a{color:#1f6fb5;font-weight:700}
.amchips{display:flex;flex-wrap:wrap;gap:7px}
.amchips button,.amchips a{border:2px solid #c2570a;background:#fff;color:#9c4106;border-radius:99px;padding:6px 12px;font:700 13px Figtree,system-ui,sans-serif;cursor:pointer;text-decoration:none}
.amchips button:hover,.amchips a:hover{background:#c2570a;color:#fff}
.amf{display:flex;gap:8px;padding:10px 12px;border-top:1px solid #f0dcc4;background:#fff}
.amf input{flex:1;min-width:0;border:1px solid #f0dcc4;border-radius:99px;padding:10px 14px;font:inherit;margin:0;background:#fff;color:#2b1a0b}
.amf button{border:0;border-radius:50%;width:42px;height:42px;background:#c2570a;color:#fff;font-size:18px;cursor:pointer}
@media(prefers-color-scheme:dark){#amcb{background:#261a10;color:#f6ebdd;border-color:#4a3320}.amlog{background:#1a120a}.amm.b{background:#261a10;border-color:#4a3320}.amm a{color:#6fb6ee}.amchips button,.amchips a{background:#261a10;color:#ffa23d;border-color:#ffa23d}.amf{background:#261a10;border-color:#4a3320}.amf input{background:#1a120a;color:#f6ebdd;border-color:#4a3320}}
@media(max-width:560px){#amcb{inset:0;width:auto;max-width:none;height:100dvh;border-radius:0}.amtip{width:180px}}
@media print{.amfl,#amcb{display:none!important}}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  const bot = `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 16.5h6"/><circle cx="12" cy="3.5" r="1"/></svg>`;
  const wa = `<svg viewBox="0 0 24 24" fill="#fff"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2s.2-1.1.1-1.2-.2-.2-.4-.3z"/></svg>`;

  const fl = document.createElement("div"); fl.className = "amfl";
  fl.innerHTML = `<button class="ambtn" type="button" aria-label="Open chat assistant">${bot}<span class="amdot"></span><span class="amtip" hidden>👋 Hi! Need medicines delivered? Chat with us</span></button><a class="amwa" href="#" aria-label="WhatsApp us">${wa}</a>`;
  document.body.appendChild(fl);
  const btn = fl.querySelector(".ambtn"), waBtn = fl.querySelector(".amwa"), tip = fl.querySelector(".amtip"), dot = fl.querySelector(".amdot");
  function refreshWa() {
    if (waNum()) { waBtn.href = "https://wa.me/" + waNum() + "?text=" + encodeURIComponent("Hello Ansuman Memorial Trust, I need help with medicine delivery."); waBtn.target = "_blank"; waBtn.rel = "noopener"; }
  }
  waBtn.addEventListener("click", (e) => { if (!waNum()) { e.preventDefault(); open(); talk(); } });

  const panel = document.createElement("div"); panel.id = "amcb"; panel.hidden = true;
  panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Ansuman Assistant");
  panel.innerHTML = `<div class="amhd"><img src="/logo.png" alt=""><div><b>Ansuman Assistant</b><small>Usually replies instantly</small></div><button class="amx" type="button" aria-label="Close chat">×</button></div><div class="amlog" aria-live="polite"></div><form class="amf"><input placeholder="Type your question…" aria-label="Your message" maxlength="400"><button aria-label="Send">➤</button></form>`;
  document.body.appendChild(panel);
  const log = panel.querySelector(".amlog"), form = panel.querySelector(".amf"), inp = form.querySelector("input");
  const T = []; // transcript
  const say = (html, who = "b", plain) => {
    const d = document.createElement("div"); d.className = "amm " + who; d.innerHTML = html; log.appendChild(d);
    T.push([who, plain || d.textContent]); log.scrollTop = log.scrollHeight;
  };
  const chips = (list) => {
    const d = document.createElement("div"); d.className = "amchips";
    list.forEach(([label, fn]) => {
      if (typeof fn === "string") { const a = document.createElement("a"); a.href = fn; a.textContent = label; if (/^http/.test(fn)) { a.target = "_blank"; a.rel = "noopener"; } d.appendChild(a); }
      else { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.onclick = () => { say(esc(label), "u"); fn(); }; d.appendChild(b); }
    });
    log.appendChild(d); log.scrollTop = log.scrollHeight;
  };
  const menu = () => chips([["How it works", how], ["Register a patient", register], ["Areas we serve", areas], ["Payment", pay], ["Delivery status", status], ["Talk to our team", talk]]);

  let started = false, flow = null;
  function open() {
    panel.hidden = false; tip.hidden = true; dot.hidden = true; sessionStorage.setItem("amSeen", "1");
    if (!started) {
      started = true;
      const h = new Date().getHours(), g = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
      say(`${g}! 🙏 I’m the assistant of <b>Ansuman Memorial Trust</b>. We deliver prescribed medicines to patients at home. How can I help?`);
      menu();
    }
    if (matchMedia("(min-width:561px)").matches) inp.focus();
  }
  const close = () => { panel.hidden = true; };
  btn.onclick = () => (panel.hidden ? open() : close());
  panel.querySelector(".amx").onclick = close;
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) close(); });
  if (!sessionStorage.getItem("amSeen")) setTimeout(() => { if (panel.hidden) tip.hidden = false; }, 3000);

  function how() {
    say(`It’s simple:<ol style="margin:6px 0 0;padding-left:20px"><li>Our team registers the patient with the prescription.</li><li>A pharmacist verifies it.</li><li>Medicines are packed with a bill.</li><li>A volunteer delivers to your door.</li><li>You confirm with a one-time code.</li></ol>`);
    chips([["Register a patient", register], ["Main menu", menu]]);
  }
  function register() {
    say(`To register we need the patient’s <b>name</b>, a <b>mobile number</b>, the <b>full address with village or ward</b>, and a clear <b>photo or PDF of the prescription</b>. Shall I ask our team to call you?`);
    chips([["Yes, call me", callback], ["Main menu", menu]]);
  }
  function areas() {
    say(AREAS.length ? `We currently deliver in <b>${AREAS.map(esc).join(", ")}</b>. If your village is nearby, ask us. We may still be able to help.` : `Our service area is growing. Leave your number and we’ll tell you whether we deliver to your village.`);
    chips([["Ask about my village", callback], ["Main menu", menu]]);
  }
  function pay() { say(`No payment is collected at the door. You get a printed bill showing every medicine and its value.`); chips([["Register a patient", register], ["Main menu", menu]]); }
  function status() { say(`For the status of a delivery, share your name and mobile number and our team will call you with an update.`); chips([["Request a call", callback], ["Main menu", menu]]); }
  function talk() {
    const ph = digits(SET.phone), list = [["Request a call back", callback]];
    if (ph.length >= 10) list.unshift(["📞 Call " + SET.phone, "tel:" + ph]);
    if (waNum()) list.unshift(["💬 WhatsApp", "https://wa.me/" + waNum()]);
    say(ph.length >= 10 || waNum() ? `You can reach our team directly, or leave your number and we’ll call you.` : `Leave your name and number and our team will call you back.`);
    chips(list);
  }
  function callback() { flow = { step: "name", d: {} }; say(`Sure! What is your <b>name</b>?`); inp.focus(); }
  async function stepFlow(t) {
    const f = flow;
    if (f.step === "name") { f.d.name = t.slice(0, 80); f.step = "mobile"; return say(`Thanks, ${esc(f.d.name)}. Your <b>10-digit mobile number</b>?`); }
    if (f.step === "mobile") {
      const m = digits(t).slice(-10);
      if (m.length !== 10) return say(`That doesn’t look like a 10-digit mobile number. Please type it again.`);
      f.d.mobile = m; f.step = "area"; return say(`Which <b>village or area</b> are you in?`);
    }
    if (f.step === "area") { f.d.area = t.slice(0, 120); f.step = "msg"; return say(`Anything you’d like to tell us? (Type “no” to skip.)`); }
    if (f.step === "msg") {
      f.d.msg = /^(no|nothing|skip|na|n\/a)$/i.test(t) ? "" : t; flow = null;
      try {
        const r = await fetch("/api/enquiries", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...f.d, need: "Chat call back", source: "chat", chat: T }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error);
        say(`✅ Done! Our team will call <b>${esc(f.d.mobile)}</b> soon. Thank you for reaching Ansuman Memorial Trust. 🙏`);
      } catch (e) { say(esc(e.message || "Sorry, I couldn’t send that. Please check your internet and try again.")); }
      return chips([["Main menu", menu]]);
    }
  }
  // Free-text answers: keywords, then the page FAQ.
  function answer(t) {
    const q = t.toLowerCase();
    if (/\b(hi|hello|hey|namaste|namaskar)\b/.test(q)) { say(`Hello! 🙏 How can I help you today?`); return menu(); }
    if (/(pay|cost|price|charge|fee|free|money|bill)/.test(q)) return pay();
    if (/(area|village|where|location|deliver to|serve|district|block)/.test(q)) return areas();
    if (/(status|track|when|late|not received|arriv)/.test(q)) return status();
    if (/(register|join|sign ?up|prescription|document|need)/.test(q)) return register();
    if (/(how|process|work|step)/.test(q)) return how();
    if (/(call|phone|contact|whatsapp|talk|number|address|office|email)/.test(q)) return talk();
    if (/(thank|thanks|dhanyavad)/.test(q)) return say(`You’re welcome! 🙏`);
    const words = q.split(/\W+/).filter((w) => w.length > 3);
    let best = null, score = 0;
    document.querySelectorAll("details").forEach((d) => {
      const s = (d.textContent || "").toLowerCase(), n = words.filter((w) => s.includes(w)).length;
      if (n > score) { score = n; best = d; }
    });
    if (best && score) {
      const sm = best.querySelector("summary"), p = best.querySelector("p");
      say(`<b>${esc(sm ? sm.textContent : "")}</b><br>${esc(p ? p.textContent : "")}`);
      return chips([["Talk to our team", talk], ["Main menu", menu]]);
    }
    say(`I’m not sure about that one. Our team can help: leave your number and they’ll call you.`);
    chips([["Request a call back", callback], ["Main menu", menu]]);
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    const t = inp.value.trim(); if (!t) return; inp.value = "";
    say(esc(t), "u");
    setTimeout(() => (flow ? stepFlow(t) : answer(t)), 350);
  };
})();
