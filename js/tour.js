// First-visit walkthrough: dims the page, spotlights one control at a time,
// and explains it in a small card. Steps whose target isn't on screen are skipped.
const find = (sel) => (Array.isArray(sel) ? sel : [sel]).map((q) => document.querySelector(q)).find((el) => el && el.offsetParent !== null);
export function runTour(steps, { onDone } = {}) {
  const live = steps.filter((s) => !s.sel || find(s.sel));
  if (!live.length) return;
  let i = 0;
  const root = document.createElement("div"); root.className = "tour"; root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true");
  root.innerHTML = `<div class="tour-spot"></div><div class="tour-card" aria-live="polite"></div>`;
  document.body.appendChild(root);
  const spot = root.querySelector(".tour-spot"), card = root.querySelector(".tour-card");

  const place = () => {
    const s = live[i], el = s.sel && find(s.sel);
    card.innerHTML = `<span class="tour-n">${i + 1} of ${live.length}</span><h3>${s.title}</h3><p>${s.body}</p>
      <div class="tour-btns"><button class="linkish" data-t="skip">Skip tour</button><span class="spacer"></span>
      ${i ? '<button class="btn ghost sm" data-t="back">Back</button>' : ""}<button class="btn sm" data-t="next">${i === live.length - 1 ? "Got it" : "Next"}</button></div>`;
    const vw = innerWidth, vh = innerHeight, cw = Math.min(340, vw - 32);
    card.style.width = cw + "px";
    if (!el) { // centered welcome card
      spot.style.cssText = `left:${vw / 2}px;top:${vh / 2}px;width:0;height:0`;
      card.style.left = (vw - cw) / 2 + "px"; card.style.top = Math.max(16, vh / 2 - card.offsetHeight / 2) + "px";
    } else {
      const r = el.getBoundingClientRect(), pad = 6;
      spot.style.cssText = `left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px`;
      const ch = card.offsetHeight, below = r.bottom + pad + 14, above = r.top - pad - 14 - ch;
      const top = below + ch < vh - 8 ? below : above > 8 ? above : Math.max(8, vh - ch - 8);
      card.style.top = top + "px";
      card.style.left = Math.min(Math.max(16, r.left + r.width / 2 - cw / 2), vw - cw - 16) + "px";
    }
    card.querySelector('[data-t="next"]').focus({ preventScroll: true });
  };
  const show = () => {
    const s = live[i], el = s.sel && find(s.sel);
    if (el) { el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }); }
    requestAnimationFrame(place);
  };
  const end = () => { root.remove(); removeEventListener("resize", place); removeEventListener("keydown", key); onDone?.(); };
  const key = (e) => { if (e.key === "Escape") end(); if (e.key === "ArrowRight") next(); if (e.key === "ArrowLeft" && i) { i--; show(); } };
  const next = () => { if (i < live.length - 1) { i++; show(); } else end(); };
  root.addEventListener("click", (e) => {
    const t = e.target.closest("[data-t]")?.dataset.t;
    if (t === "next") next(); else if (t === "back") { i--; show(); } else if (t === "skip") end();
  });
  addEventListener("resize", place); addEventListener("keydown", key);
  show();
}
