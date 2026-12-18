import { createStore, isManager, ymd, mondayOf, staySignedIn, setStaySignedIn } from "./store.js";
import { ALLOWED_DOMAINS, SIGN_IN_PROVIDERS, HIRING, GOOGLE_SIGNIN_CLIENT_ID, OWNER_EMAILS, PENDING_CLOSURES } from "./config.js";
import { buildICS, googleAvailable, googleConnected, googleWanted, connectGoogle, disconnectGoogle, syncGoogle } from "./calendar.js";
import { runTour } from "./tour.js";
import { makeBinder } from "./binder.js";

const S = {
  store: null, user: null, settings: null, slots: new Map(), authError: "",
  tab: "schedule", mgr: "attendance", week: 0, month: null, showOpen: true,
  draft: null, users: null, drops: null, surveys: null, mySurveys: new Set(),
  res: null, resIndex: null, resHtml: {}, survey: null, unsub: null, rangeKey: "",
  robotOk: false, gcalMsg: "", wantSurvey: location.hash === "#survey",
  trades: [], profile: {}, signoffs: {}, allSignoffs: null, tradesAll: null, sotmMonth: null,
  logs: new Map(), logsKey: "", stock: null, sales: null, reportRange: "this", reportData: null, installEvt: null, salesLoaded: "",
};
const $app = document.getElementById("app");
const DAY = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const DAYL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// ------------------------------------------------------------ helpers
const h = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtTime = (t) => { let [H, M] = t.split(":").map(Number); const ap = H >= 12 ? "PM" : "AM"; H = H % 12 || 12; return `${H}:${String(M).padStart(2, "0")} ${ap}`; };
const fmtDay = (d) => `${MON[d.getMonth()]} ${d.getDate()}`;
const niceDay = (d) => `${DAY[d.getDay()][0]}${DAY[d.getDay()].slice(1).toLowerCase()}, ${MONL[d.getMonth()].slice(0, 3)} ${d.getDate()}`;
const short = (name) => { const p = String(name).trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0]; };
// ---------- people: display names + photos from public profiles
const AV_HUES = ["#cc0000", "#e8590c", "#d6336c", "#7048e8", "#1c7ed6", "#0c8599", "#2b8a3e", "#5c940d", "#495057"];
const hueOf = (k) => AV_HUES[[...String(k)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % AV_HUES.length];
const pname = (uid, fallback = "") => S.people?.get(uid)?.name || short(fallback || "Staff member");
const initials = (n) => String(n || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
function avatar(uid, fallback = "", cls = "") {
  const p = S.people?.get(uid), n = p?.name || fallback;
  return p?.photo ? `<img class="av ${cls}" src="${h(p.photo)}" alt="" loading="lazy">`
    : `<span class="av ${cls}" style="--av:${hueOf(uid || n)}" aria-hidden="true">${h(initials(n))}</span>`;
}
const person = (uid, fallback, cls = "") => `<span class="person ${cls}">${avatar(uid, fallback)}<span class="pn">${uid === S.user?.uid ? "You" : h(pname(uid, fallback))}</span></span>`;
const minutes = (a, b) => { const [h1, m1] = a.split(":").map(Number), [h2, m2] = b.split(":").map(Number); return h2 * 60 + m2 - (h1 * 60 + m1); };
const parseDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const isMgr = () => isManager(S.user, S.settings);
const now = () => new Date();
const count = (s) => Object.keys(s.members).length;
const portalUrl = () => S.settings?.portalUrl || location.href.split("#")[0];

function weekStart(i) { const m = mondayOf(now()); m.setDate(m.getDate() + i * 7); return m; }
function weekDays(i) { const m = weekStart(i); return [0, 1, 2, 3, 4].map((k) => { const d = new Date(m); d.setDate(m.getDate() + k); return d; }); }
const weekIndexOf = (date) => Math.round((mondayOf(parseDate(date)) - weekStart(0)) / (7 * 864e5));
const tpl = (id) => S.settings.templates.find((t) => t.id === id);
function mk(date, t, doc) {
  const day = parseDate(date), id = date + "_" + t.id;
  doc = doc ?? S.slots.get(id);
  return { id, date, day, t, templateId: t.id, start: new Date(`${date}T${t.start}`), end: new Date(`${date}T${t.end}`),
    capacity: doc?.capacity ?? Number(t.capacity), members: doc?.members || {}, cover: doc?.cover || {}, attendance: doc?.attendance || {}, waitlist: doc?.waitlist || {} };
}
function shiftsOn(day) {
  const date = ymd(day), dow = day.getDay();
  return S.settings.templates.filter((t) => t.days.map(Number).includes(dow)).sort((a, b) => a.start.localeCompare(b.start)).map((t) => mk(date, t));
}
const weekShifts = (i) => weekDays(i).flatMap(shiftsOn);
function slotShifts(filter = () => true) { // every shift we have a document for
  const out = [];
  for (const [id, doc] of S.slots) { const t = tpl(doc.templateId); if (t) { const s = mk(doc.date, t, doc); if (filter(s)) out.push(s); } }
  return out.sort((a, b) => a.start - b.start);
}
const closed = (date) => (S.settings.closedDates || []).includes(date);
const closedWhy = (date) => (S.settings.closedReasons || {})[date] || "Café closed";
const mine = (s) => !!s.members[S.user.uid];
const myWeekCount = (i) => weekShifts(i).filter(mine).length;
const canDrop = (s) => isMgr() || (s.start - now()) / 36e5 >= Number(S.settings.dropCutoffHours);
const coverFrom = (s) => Object.keys(s.cover).find((u) => s.members[u] && u !== S.user.uid);
const myUpcoming = () => slotShifts((s) => mine(s) && s.end > now() && !closed(s.date));
const myPast = () => slotShifts((s) => mine(s) && s.end <= now() && !closed(s.date)).reverse();
const pendingSurveys = () => !S.settings.surveyEnabled ? [] : myPast().filter((s) => !S.mySurveys.has(s.id) && s.attendance[S.user.uid] !== "absent" && now() - s.end < 14 * 864e5);

const waitIds = (s) => Object.keys(s.waitlist || {}).sort((a, b) => s.waitlist[a].at - s.waitlist[b].at);
const waitPos = (s) => waitIds(s).indexOf(S.user.uid) + 1;
const DAYS5 = [1, 2, 3, 4, 5];
const availOf = (p) => p?.availability || {};
const fits = (s, p = S.profile) => (availOf(p)[s.templateId] || []).map(Number).includes(s.day.getDay());
const hasAvail = () => Object.values(availOf(S.profile)).some((d) => d.length);
const checklist = () => S.settings.checklist || [];
const signedCount = (so = S.signoffs) => checklist().filter((i) => so?.[i.id]).length;
const approved = (so = S.signoffs) => !!so?._approved;
const obStatus = (p, so) => approved(so) ? "approved" : so?._returned && (p?.onboarding?.at || 0) <= so._returned.at ? "returned" : p?.onboarding?.status || "none";
const rate = () => Number(S.settings?.payRate) || 0;
const payOf = (sh) => (minutes(sh.t.start, sh.t.end) / 60) * rate();
const usd = (n) => "$" + (Math.round(n * 100) / 100).toFixed(n % 1 ? 2 : 0);
const blockedByChecklist = () => S.settings.requireChecklist && !isMgr() && !approved();
const availText = (p) => S.settings.templates.map((t) => { const d = (availOf(p)[t.id] || []).map(Number).sort(); return d.length ? `${t.label.split(" ")[0]}: ${d.map((x) => DAY[x].slice(0, 2)).join(" ")}` : ""; }).filter(Boolean).join(" · ") || "Not set";
const monthKey = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
const monthName = (k) => MONL[Number(k.slice(5)) - 1] + " " + k.slice(0, 4);

function statusOf(s, weekIdx) {
  if (closed(s.date)) return { key: "closed", label: closedWhy(s.date) };
  if (mine(s)) {
    if (s.end < now()) return { key: "done", label: "Worked" };
    if (s.start < now()) return { key: "locked", label: "In progress" };
    if (s.cover[S.user.uid]) return { key: "covering", label: "Cancel cover request", act: "cover-cancel" };
    if (canDrop(s)) return { key: "mine", label: "Drop shift", act: "drop" };
    return { key: "locked", label: "Request cover", act: "cover" };
  }
  if (s.start < now()) return { key: "past", label: "Past" };
  const overMax = myWeekCount(weekIdx) >= Number(S.settings.maxShiftsPerWeek);
  const clash = shiftsOn(s.day).find((o) => o.id !== s.id && mine(o) && o.t.start < s.t.end && s.t.start < o.t.end);
  const from = coverFrom(s);
  if (from && !overMax && !clash) return { key: "cover-open", label: "Cover this shift", act: "take", from };
  if (count(s) >= s.capacity) {
    if (!S.settings.waitlistEnabled) return { key: "full", label: "Full" };
    const pos = waitPos(s);
    return pos ? { key: "waiting", label: `#${pos} in line · Leave`, act: "wait-leave" } : { key: "full", label: "Join waitlist", act: "wait-join" };
  }
  if (overMax) return { key: "max", label: "Weekly max reached" };
  if (clash) return { key: "clash", label: `Overlaps ${clash.t.label}` };
  if (blockedByChecklist()) return { key: "blocked", label: ["submitted", "existing"].includes(obStatus(S.profile, S.signoffs)) ? "Waiting for approval" : "Finish onboarding first" };
  return { key: "open", label: "Pick up", act: "claim" };
}

// ------------------------------------------------------------ toast + dialogs
function toast(msg, tone = "") {
  document.querySelectorAll(".toast").forEach((t) => t.remove());
  const el = document.createElement("div"); el.className = "toast " + tone; el.setAttribute("role", "status"); el.textContent = msg;
  document.body.appendChild(el); setTimeout(() => el.remove(), 3600);
}
function dialog(title, inner, { ok = "Confirm", cancel = "Cancel", form = false, wide = false } = {}) {
  return new Promise((res) => {
    const wrap = document.createElement("div"); wrap.className = "scrim";
    wrap.innerHTML = `<form class="dialog ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-labelledby="dlg-t" novalidate>
      <h2 id="dlg-t">${h(title)}</h2><div class="dlg-body">${inner}</div>
      <div class="row end">${cancel ? `<button type="button" class="btn ghost" data-r="0">${h(cancel)}</button>` : ""}${ok ? `<button type="submit" class="btn">${h(ok)}</button>` : ""}</div></form>`;
    const f = wrap.querySelector("form");
    const done = (v) => { wrap.remove(); document.removeEventListener("keydown", esc); res(v); };
    const esc = (e) => e.key === "Escape" && done(null);
    wrap.addEventListener("click", (e) => { if (e.target === wrap || e.target.closest('[data-r="0"]')) done(null); });
    f.addEventListener("submit", (e) => { e.preventDefault(); e.stopPropagation(); if (!f.reportValidity()) return; done(form ? new FormData(f) : true); });
    document.addEventListener("keydown", esc); document.body.appendChild(wrap);
    (f.querySelector("input,textarea,select") || f.querySelector('[type="submit"]'))?.focus();
  });
}
const confirmBox = (title, body, ok = "Confirm") => dialog(title, `<p>${h(body)}</p>`, { ok });
function download(name, text, type) {
  try { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  catch { toast("Download blocked here. Try again from the live site."); }
}

// ------------------------------------------------------------ shell
let LOGO_OK = null;
const WORD = `<span class="wordmark" aria-hidden="true"><b>N42°</b><span>Café &amp;<br>Shop</span></span>`;
const logo = (cls = "") => {
  const src = cls.includes("rev") ? "assets/n42-cafe-white.png" : "assets/n42-cafe-red.png";
  return LOGO_OK === false ? `<span class="logo no-img ${cls}" role="img" aria-label="N42° Café &amp; Shop">${WORD}</span>`
    : `<span class="logo ${cls} ${LOGO_OK ? "has-img" : ""}"><img src="${src}" alt="N42° Café &amp; Shop" data-logo>${WORD}</span>`;
};
function header() {
  const tabs = [["schedule", "Schedule"], ["calendar", "Calendar"], ["my", "My shifts"], ["resources", "Resources"]].concat(isMgr() ? [["manager", "Manager"]] : []);
  const badge = pendingSurveys().length;
  return `<header class="top"><div class="wrap top-in">
    <a class="brand" href="#" data-act="tab" data-v="schedule">${logo()}<span class="brand-sub">Staff portal</span></a>
    <nav class="tabs" aria-label="Sections">${tabs.map(([k, l]) => `<button class="tab ${S.tab === k ? "on" : ""}" data-act="tab" data-v="${k}" ${S.tab === k ? 'aria-current="page"' : ""}>${l}${k === "my" && badge ? `<span class="dot" aria-label="${badge} feedback to give">${badge}</span>` : ""}</button>`).join("")}</nav>
    <div class="who"><button class="btn ghost sm help" data-act="tour" aria-label="Replay the walkthrough">Help</button><button class="who-me" data-act="profile" aria-label="Edit your profile">${avatar(S.user.uid, S.user.name)}<span class="who-name">${h(pname(S.user.uid, S.user.name))}${isMgr() ? '<span class="role">Admin</span>' : ""}</span></button><button class="btn ghost sm" data-act="signout">Sign out</button></div>
  </div></header>`;
}
const footer = () => `<footer class="foot"><div class="wrap"><span class="overline">N42° Café &amp; Shop · Operated by Anchor Bay DECA · <a href="guide/" target="_blank" rel="noopener">Staff guidebook</a></span>
  ${S.store?.mode === "demo" ? `<button class="linkish" data-act="reset-demo">Reset demo data</button>` : ""}</div></footer>`;
const demoBar = () => S.store?.mode === "demo"
  ? `<div class="demobar"><div class="wrap"><strong>Demo mode.</strong> Data stays in this browser and no emails are sent. Connect Firebase in <code>js/config.js</code> to go live.</div></div>` : "";

// ------------------------------------------------------------ sign in
const MS_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M3 3h8.5v8.5H3zM12.5 3H21v8.5h-8.5zM3 12.5h8.5V21H3zM12.5 12.5H21V21h-8.5z"/></svg>`;
const G_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3zM12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22zM6.4 14a6 6 0 0 1 0-3.9V7.5H3.1a10 10 0 0 0 0 9zM12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.5L6.4 10C7.2 7.7 9.4 5.9 12 5.9z"/></svg>`;
// In-app browsers (Instagram, Snapchat, Gmail/Google app, Outlook, etc.) block Google sign-in.
const IN_APP = (() => { const ua = navigator.userAgent || "";
  return /FBAN|FBAV|Instagram|Snapchat|Line\/|GSA\/|LinkedInApp|musical_ly|TikTok|Twitter|MicroMessenger/i.test(ua)
    || (/iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua)) || /; wv\)/.test(ua); })();
function signInChoices() {
  const linkForm = S.store?.sendEmailLink ? (S.linkSent
    ? `<p class="linksent">Check <b>${h(S.linkSent)}</b> for a sign-in link from N42° Café &amp; Shop, then tap it. Not there? Check Junk.</p>`
    : `<form id="link-form" class="row gap" novalidate><input type="email" name="email" required placeholder="you@${h(ALLOWED_DOMAINS[0])}" autocomplete="email" aria-label="School email"><button class="btn sm" type="submit">Email me a link</button></form>`) : "";
  if (IN_APP) return `<div class="inapp"><b>Open this page in Safari or Chrome to use Google sign-in.</b>
      <p>You opened the portal inside another app, and Google blocks sign-in there. Tap <b>···</b> or the share button and choose <b>Open in Safari</b> (or Chrome), or copy the link below.</p>
      <button type="button" class="btn ghost sm" data-act="copy-portal">Copy portal link</button></div>
    ${linkForm ? `<p class="or-line"><span>or sign in right here</span></p><p class="muted sm">Get a one-tap sign-in link sent to your school email.</p>${linkForm}` : ""}`;
  const google = GIS_READY() ? `<div id="gsi-btn" class="gsi-btn"></div>` : `<p class="muted sm">Google sign-in didn't load on this browser, so use an email link instead.</p>`;
  return `<p class="muted">Use your @students.abs.misd.net Google account.</p>${google}
    ${linkForm ? (GIS_READY() && !S.showLink && !S.linkSent ? `<button type="button" class="linkish" data-act="show-link">Google button not working? Get a sign-in link by email</button>`
      : `${GIS_READY() ? `<p class="or-line"><span>or</span></p><p class="muted sm">Get a one-tap sign-in link sent to your school email.</p>` : ""}${linkForm}`) : ""}`;
}
const GIS_READY = () => !String(GOOGLE_SIGNIN_CLIENT_ID || "").startsWith("PASTE") && !S.gsiFailed;
function mountGsi() {
  const el = document.getElementById("gsi-btn"); if (!el || !S.store?.mountGoogleButton) return;
  S.store.mountGoogleButton(el, (err, failed) => { if (failed) S.gsiFailed = true; S.authError = err || ""; render(); });
}
function signInView() {
  const demo = S.store.mode === "demo", st = S.settings || {};
  return `${demoBar()}<main class="signin">
    <section class="hero"><div class="hero-in">${logo("rev")}
      <h1>Official Staffing Portal</h1>
      <p>Schedules, onboarding and resources for the student staff of N42° Café &amp; Shop at Anchor Bay High School.</p>
      <ul class="hero-list">
        <li><b>Schedule</b><span>Pick before- and after-school shifts up to ${st.windowWeeks || 4} weeks ahead</span></li>
        <li><b>Flexibility</b><span>Trade shifts, join waitlists and request cover</span></li>
        <li><b>Onboarding</b><span>Your new-hire checklist, UKG setup and shift guides</span></li>
      </ul></div></section>
    <section class="panel"><div class="card signin-card">
      <h2>Staff sign in</h2>
      ${demo ? `<form id="demo-form" class="stack-form">
          <label class="field"><span>Full name</span><input name="name" required autocomplete="name" placeholder="Jordan Smith"></label>
          <label class="field"><span>School email</span><input name="email" type="email" required placeholder="name@${h(ALLOWED_DOMAINS[0])}"></label>
          <label class="check"><input type="checkbox" name="manager"><span>Sign in as an admin (demo only)</span></label>
          <button class="btn block" type="submit">Sign in</button></form>`
        : `<div class="stack-form">${signInChoices()}
          <label class="check stay"><input type="checkbox" id="stay-in" ${staySignedIn() ? "checked" : ""}><span><b>Stay signed in</b> on this device<small>Uncheck on a shared computer, like the store register or a library computer.</small></span></label></div>`}
      ${S.authError || window.__n42LinkError ? `<p class="error" role="alert">${h(S.authError || window.__n42LinkError)}</p>` : ""}
      <a class="guide-link" href="guide/" target="_blank" rel="noopener">New to N42°? Read the staff guidebook first ↗</a>
      <div class="note"><strong>How it works</strong><ol>
        <li>Pick shifts that fit your schedule, up to ${st.maxShiftsPerWeek || 10} a week between before- and after-school shifts.</li>
        <li>You'll get an email for every shift you pick, plus reminders 48 and 24 hours before.</li>
        <li>Need to drop? You must do it at least ${st.dropCutoffHours || 72} hours ahead <b>and</b> email or text a manager through the portal. Both are required.</li>
        <li>New to staff? You'll get a short checklist to finish and submit for approval.</li></ol></div>
      ${new Date() <= new Date(HIRING.closes + "T23:59:59") ? `<div class="hire"><p><b>Not on staff yet?</b> Apply on SchoolSpring for <i>${h(HIRING.title)}</i>, Job ID ${h(HIRING.jobId)}. ${h(HIRING.who)} Applications close ${h(new Date(HIRING.closes + "T12:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }))}.</p>
        <a class="btn ghost sm" href="${h(HIRING.url)}" target="_blank" rel="noopener">Open SchoolSpring</a></div>` : ""}
    </div></section></main>${footer()}`;
}

// ------------------------------------------------------------ week picker
// The booking window counts weeks that still have shifts to pick, so a break (or a week that's over)
// doesn't use it up: on Dec 18 with a 4-week window, students see this week plus the 4 weeks after break.
function windowOffsets() {
  const n = Number(S.settings.windowWeeks) || 4, out = [0];
  let bookable = weekDays(0).some((d) => ymd(d) >= ymd(now()) && !closed(ymd(d)) && shiftsOn(d).some((x) => x.start > now())) ? 1 : 0;
  for (let i = 1; i < 16 && bookable < n; i++) {
    if (weekDays(i).some((d) => !closed(ymd(d)) && shiftsOn(d).length)) { out.push(i); bookable++; }
  }
  return out;
}
function weekPicker() {
  return `<div class="weeks" role="tablist" aria-label="Week">${windowOffsets().map((i) => {
    const d = weekDays(i), sh = weekShifts(i).filter((s) => !closed(s.date) && s.start > now());
    const open = sh.reduce((a, s) => a + Math.max(0, s.capacity - count(s)), 0) + sh.filter((s) => coverFrom(s)).length;
    const me = myWeekCount(i);
    return `<button class="wk ${S.week === i ? "on" : ""}" role="tab" aria-selected="${S.week === i}" data-act="week" data-v="${i}">
      <span class="wk-t">${i === 0 ? "This week" : i === 1 ? "Next week" : "Week of " + fmtDay(d[0])}</span>
      <span class="wk-d">${fmtDay(d[0])} – ${fmtDay(d[4])}</span>
      <span class="wk-m"><b class="${open ? "red" : ""}">${open}</b> open${me ? ` · <b>${me}</b> yours` : ""}</span></button>`;
  }).join("")}</div>`;
}

// ------------------------------------------------------------ schedule
const ICON_SUN = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`;
const ICON_SET = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M17 18a5 5 0 0 0-10 0M12 2v7M4.2 10.2l1.4 1.4M1 18h2M21 18h2M18.4 11.6l1.4-1.4M23 22H1M16 5l-4 4-4-4"/></svg>`;
function shiftCard(s) {
  const st = statusOf(s, S.week), taken = count(s), am = Number(s.t.start.slice(0, 2)) < 12;
  const members = Object.entries(s.members).sort((a, b) => a[1].at - b[1].at);
  const empties = Math.max(0, s.capacity - taken), wl = waitIds(s).length;
  const usual = fits(s) && !mine(s) && s.start > now() && !closed(s.date);
  const pill = mine(s) ? (s.cover[S.user.uid] ? ["warn", "Cover requested"] : s.end < now() ? ["", "Worked"] : ["me", "You're on this shift"])
    : st.key === "past" || st.key === "done" ? ["", "Past"] : empties ? ["open", `${empties} spot${empties === 1 ? "" : "s"} left`] : ["full", wl ? `Full · ${wl} waiting` : "Full"];
  const ghost = ["drop", "cover-cancel", "cover", "wait-leave", "wait-join"].includes(st.act);
  const btn = ["past", "done"].includes(st.key) ? "" : st.act ? `<button class="btn ${ghost ? "ghost" : ""} block" data-act="${st.act}" data-id="${s.id}" ${st.from ? `data-from="${h(st.from)}"` : ""}>${h(st.label)}</button>`
    : `<span class="state">${h(st.label)}</span>`;
  return `<article class="shift s-${st.key} ${am ? "t-am" : "t-pm"} ${usual ? "fits" : ""}">
    <div class="shift-h"><span class="sico" aria-hidden="true">${am ? ICON_SUN : ICON_SET}</span>
      <div class="sh-t"><h3>${h(s.t.label)}${usual ? '<span class="usual">Fits your schedule</span>' : ""}</h3><span class="time">${fmtTime(s.t.start)} – ${fmtTime(s.t.end)}</span>
      <span class="spill ${pill[0]}">${pill[1]}</span></div></div>
    <ul class="crew" aria-label="Who's working">${members.map(([uid, m]) => `<li class="${uid === S.user.uid ? "me" : ""} ${s.cover[uid] ? "cov" : ""}">${person(uid, m.name)}${s.cover[uid] ? "<em>needs cover</em>" : ""}</li>`).join("")}${'<li class="empty"><span class="person"><span class="av ghost" aria-hidden="true">+</span><span class="pn">Open</span></span></li>'.repeat(empties)}</ul>
    ${btn}</article>`;
}
function surveyBanner() {
  const p = pendingSurveys()[0]; if (!p) return "";
  return `<div class="banner"><span><b>How was your shift?</b> ${h(p.t.label)}, ${niceDay(p.day)}. Two minutes of feedback helps us run the café better.</span><button class="btn sm" data-act="survey" data-id="${p.id}">Give feedback</button></div>`;
}
function sotmBanner() {
  const w = S.settings.staffOfMonth; if (!w?.name) return "";
  const cur = monthKey(now()), prev = monthKey(new Date(now().getFullYear(), now().getMonth() - 1, 1));
  if (w.month !== cur && w.month !== prev) return "";
  return `<div class="sotm">${avatar(w.uid, w.name, "lg")}<div class="sotm-t"><span class="sotm-k">Staff of the Month · ${h(monthName(w.month))}</span><b>${h(pname(w.uid, w.name))}</b>${w.note ? `<span>${h(w.note)}</span>` : ""}</div></div>`;
}
function tradeLine(t) {
  const giving = !t.toSlot;
  return giving ? `${avatar(t.fromUid, t.fromName, "xs")} ${h(pname(t.fromUid, t.fromName))} wants to give you <b>${h(t.fromLabel)}, ${h(niceDay(parseDate(t.fromDate)))}</b>`
    : `${avatar(t.fromUid, t.fromName, "xs")} ${h(pname(t.fromUid, t.fromName))} wants to swap their <b>${h(t.fromLabel)}, ${h(niceDay(parseDate(t.fromDate)))}</b> for your <b>${h(t.toLabel)}, ${h(niceDay(parseDate(t.toDate)))}</b>`;
}
function tradeOffers() {
  const inc = S.trades.filter((t) => t.toUid === S.user.uid && t.status === "pending" && parseDate(t.fromDate) >= mondayOf(now()));
  return inc.map((t) => `<div class="banner trade"><span>${tradeLine(t)}${t.note ? `<em>"${h(t.note)}"</em>` : ""}</span>
    <span class="row-acts"><button class="btn sm" data-act="trade-accept" data-v="${h(t.id)}">Accept</button><button class="btn ghost sm" data-act="trade-decline" data-v="${h(t.id)}">Decline</button></span></div>`).join("");
}
function nextChip() {
  const n = myUpcoming()[0];
  return `<div class="next-chip">${n ? `<span>Your next shift</span><b>${niceDay(n.day)} · ${fmtTime(n.t.start)}</b><em>${h(n.t.label)}</em>` : `<span>Your next shift</span><b>None yet</b><em>Pick one below</em>`}</div>`;
}
const bannerKey = (b) => "n42banner:" + [...String(b.text)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);
function adminBannerView() {
  const t = new Date(now()); const today = ymd(t), sh = closed(today) ? [] : shiftsOn(t);
  const live = sh.find((s) => shiftState(s) === "live"), done = sh.filter((s) => shiftState(s) === "done"), next = sh.find((s) => shiftState(s) === "upcoming");
  const unmarked = [...done, ...(live ? [live] : [])].reduce((a, s) => a + Object.keys(s.members).filter((u) => !s.attendance[u]).length, 0);
  const wi = windowOffsets().find((i) => weekShifts(i).some((s) => !closed(s.date) && s.start > now())) ?? 0;
  const wk = weekShifts(wi).filter((s) => !closed(s.date) && s.start > now()), open = wk.reduce((a, s) => a + Math.max(0, s.capacity - count(s)), 0);
  const wkName = wi === 0 ? "this week" : `the week of ${weekDays(wi)[0].toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  let msg;
  if (live) msg = `<b>${h(live.t.label)} is on now</b> until ${fmtTime(live.t.end)} · ${count(live)} of ${live.capacity} scheduled.`;
  else if (unmarked) msg = `<b>${unmarked} ${unmarked === 1 ? "person needs" : "people need"} attendance marked</b> from today's shifts.`;
  else if (next) msg = `<b>Next up: ${h(next.t.label)} at ${fmtTime(next.t.start)}</b> · ${count(next)} of ${next.capacity} spots filled.`;
  else msg = sh.length ? `<b>All of today's attendance is marked.</b>` : `<b>No shifts today.</b>`;
  msg += ` ${open ? `${open} open spot${open === 1 ? "" : "s"} left ${wkName}.` : `Every spot ${wkName} is filled.`}`;
  return `<div class="ann admin" role="status"><div class="wrap ann-in"><span class="ann-tag">Admin</span><p>${msg}</p>
    <button class="btn sm ann-btn" data-act="open-att">${live || unmarked ? "Take attendance" : "Attendance"}</button></div></div>`;
}
function bannerView() {
  if (isMgr()) return adminBannerView();
  const b = S.settings.banner;
  if (!b?.on || !String(b.text || "").trim()) return "";
  try { if (localStorage.getItem(bannerKey(b))) return ""; } catch {}
  const urgent = b.tone === "urgent";
  return `<div class="ann ${urgent ? "urgent" : ""}" role="status"><div class="wrap ann-in">
    <span class="ann-tag">${urgent ? "Important" : "Announcement"}</span><p>${h(b.text)}</p>
    <button class="ann-x" data-act="dismiss-banner" aria-label="Dismiss announcement">×</button></div></div>`;
}
function scheduleView() {
  const f = S.schedFilter || "all";
  const keep = (sh) => f === "all" ? true : f === "mine" ? mine(sh) : (sh.start > now() && !mine(sh) && count(sh) < sh.capacity && !closed(sh.date));
  const days = weekDays(S.week).map((d) => {
    const date = ymd(d), list = shiftsOn(d).filter(keep), today = date === ymd(now()), past = date < ymd(now());
    if (f !== "all" && !list.length) return "";
    if (past && !S.showPast) return "";
    return `<section class="aday ${today ? "today" : ""} ${past ? "past" : ""}"><header class="adate"><span class="dow">${DAY[d.getDay()]}</span><span class="dnum">${d.getDate()}</span><span class="dmon">${MONL[d.getMonth()].slice(0, 3)}</span>${today ? '<span class="dtoday">Today</span>' : ""}</header>
      <div class="ashifts">${closed(date) ? `<div class="closed">Closed · ${h(closedWhy(date))}${isMgr() && !past ? ` <button type="button" class="linkish" data-act="reopen-day" data-v="${date}">Reopen</button>` : ""}</div>` : list.length ? list.map(shiftCard).join("") : `<div class="closed">No shifts</div>`}
        ${isMgr() && !past && !closed(date) && shiftsOn(d).length ? `<button type="button" class="day-close" data-act="close-day" data-v="${date}">Close this day</button>` : ""}</div></section>`;
  }).join("");
  const filt = [["all", "All shifts"], ["open", "Open spots"], ["mine", "My shifts"]];
  const pastN = S.week === 0 ? weekDays(0).filter((d) => ymd(d) < ymd(now())).length : 0;
  const pastBtn = pastN ? `<button class="past-toggle" data-act="toggle-past">${S.showPast ? "Hide earlier days" : `Show earlier this week (${pastN} day${pastN === 1 ? "" : "s"})`}</button>` : "";
  return `<div class="wrap page">${tradeOffers()}${todayCard()}${surveyBanner()}${sotmBanner()}
    ${blockedByChecklist() ? (["submitted", "existing"].includes(obStatus(S.profile, S.signoffs)) ? `<div class="banner pending"><span><b>You're waiting on approval.</b> Mr. Yono or Vivaan will approve you soon, and you'll be able to pick shifts right after. You can look around in the meantime.</span></div>`
      : `<div class="banner"><span><b>Finish onboarding to pick shifts.</b> Complete your new-hire checklist and submit it. Mr. Yono or Vivaan approves it, then you can pick shifts.</span><button class="btn sm" data-act="tab" data-v="resources">Open checklist</button></div>`) : ""}
    <div class="head-row"><div>${breakNote()}<h1>Pick your shifts</h1><p class="muted head-sub">Up to ${S.settings.maxShiftsPerWeek} a week. You've picked <b>${myWeekCount(S.week)}</b> this week.</p></div>${nextChip()}</div>
    ${weekPicker()}
    <div class="sched-bar"><div class="seg" role="tablist" aria-label="Show">${filt.map(([k, l]) => `<button class="${f === k ? "on" : ""}" role="tab" aria-selected="${f === k}" data-act="sched-filter" data-v="${k}">${l}</button>`).join("")}</div>
      ${hasAvail() ? `<button class="btn ghost sm" data-act="auto-pick">Pick my usual shifts</button>` : `<button class="linkish inline" data-act="goto-avail">Set your usual availability</button>`}</div>
    ${pastBtn}<div class="agenda">${days || `<div class="empty-state"><p>${f === "mine" ? "You haven't picked any shifts this week yet." : "No open spots this week. Try next week, or join a waitlist."}</p><button class="btn sm" data-act="sched-filter" data-v="all">Show all shifts</button></div>`}</div></div>`;
}

// ------------------------------------------------------------ month calendar
function calendarView() {
  const { y, m } = S.month, first = new Date(y, m, 1), start = new Date(y, m, 1 - first.getDay());
  const last = new Date(y, m + 1, 0), cells = Math.ceil((first.getDay() + last.getDate()) / 7) * 7;
  const winEnd = weekStart(windowOffsets().slice(-1)[0] + 1), today = ymd(now());
  const monthMine = [];
  const grid = Array.from({ length: cells }, (_, i) => {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const date = ymd(d), inM = d.getMonth() === m, wkend = d.getDay() === 0 || d.getDay() === 6;
    const list = wkend ? [] : shiftsOn(d), my = list.filter(mine);
    if (inM) monthMine.push(...my);
    const inWin = d >= mondayOf(now()) && d < winEnd && !wkend && !closed(date);
    const open = S.showOpen && inWin ? list.filter((s) => s.start > now()).reduce((a, s) => a + Math.max(0, s.capacity - count(s)), 0) : 0;
    const cls = ["cal-d", inM ? "" : "out", wkend ? "wkend" : "", closed(date) ? "shut" : "", date === today ? "today" : "", inWin ? "click" : ""].join(" ");
    return `<div class="${cls}" ${inWin ? `data-act="goto-day" data-v="${date}" role="button" tabindex="0" aria-label="Open the week of ${fmtDay(d)}"` : ""}>
      <span class="cal-n">${d.getDate()}</span>
      ${closed(date) ? `<span class="cal-shut">${h(closedWhy(date))}</span>` : ""}
      ${my.map((s) => `<span class="cal-mine">${fmtTime(s.t.start).replace(":00", "")} ${h(s.t.label)}</span>`).join("")}
      ${open ? `<span class="cal-open">${open} open</span>` : ""}</div>`;
  }).join("");
  return `<div class="wrap page"><div class="head-row"><h1>Calendar</h1>
      <div class="month-nav"><button class="icon" data-act="month" data-v="-1" aria-label="Previous month">‹</button><b>${MONL[m]} ${y}</b><button class="icon" data-act="month" data-v="1" aria-label="Next month">›</button></div></div>
    <div class="row gap cal-tools"><span class="legend"><i class="lg-mine"></i>Your shift</span><span class="legend"><i class="lg-shut"></i>Café closed</span><span class="legend"><i class="lg-open"></i>Open spots</span>
      <span class="spacer"></span><label class="check"><input type="checkbox" data-act="toggle-open" ${S.showOpen ? "checked" : ""}><span>Show open spots</span></label></div>
    <div class="mcal" role="grid"><div class="cal-h">${DAY.map((d) => `<span>${d}</span>`).join("")}</div><div class="cal-g">${grid}</div></div>
    <h2 class="sub-h">Your shifts in ${MONL[m]}</h2>
    ${monthMine.length ? `<ul class="mylist compact">${monthMine.map((s) => `<li><span class="cal-mini"><b>${s.day.getDate()}</b>${DAY[s.day.getDay()]}</span><span class="mi"><strong>${h(s.t.label)}</strong><span>${fmtTime(s.t.start)} – ${fmtTime(s.t.end)}</span></span><span class="tag">${s.end < now() ? "Worked" : "Upcoming"}</span></li>`).join("")}</ul>`
      : `<p class="muted">No shifts this month. Tap a weekday in the next ${S.settings.windowWeeks} weeks to pick one.</p>`}</div>`;
}

// ------------------------------------------------------------ my shifts
function calendarPanel() {
  const g = googleAvailable();
  return `<section class="calpanel"><div><h2>Add shifts to your calendar</h2><p>Reminders are set for 3 days, 2 days, 1 day and 12 hours before each shift. <button class="linkish inline" data-act="res" data-v="calendar-setup">How to set this up</button></p></div>
    <div class="calbtns">
      ${g ? `<button class="btn sm" data-act="gcal">${googleConnected() ? "Sync Google Calendar" : googleWanted() ? "Reconnect Google Calendar" : "Connect Google Calendar"}</button>` : ""}
      <button class="btn ${g ? "ghost" : ""} sm" data-act="ics" data-v="apple">Apple Calendar</button>
      <button class="btn ghost sm" data-act="ics" data-v="outlook">Outlook</button>
      ${g && googleWanted() ? `<button class="linkish" data-act="gcal-off">Disconnect Google</button>` : ""}</div>
    ${S.gcalMsg ? `<p class="gmsg">${h(S.gcalMsg)}</p>` : ""}</section>`;
}
function myRowAction(s) {
  if (closed(s.date)) return `<span class="tag">${h(closedWhy(s.date))}</span>`;
  if (s.start < now()) return `<span class="tag">In progress</span>`;
  if (s.cover[S.user.uid]) return `<button class="btn ghost sm" data-act="cover-cancel" data-id="${s.id}">Cancel cover request</button>`;
  if (canDrop(s)) return `<button class="btn ghost sm" data-act="drop" data-id="${s.id}">Drop</button>`;
  return `<button class="btn ghost sm" data-act="cover" data-id="${s.id}" title="Inside ${h(S.settings.dropCutoffHours)} hours you can't drop, but someone can cover you">Request cover</button>`;
}
function myView() {
  const list = myUpcoming(), mins = list.reduce((a, s) => a + minutes(s.t.start, s.t.end), 0), pend = pendingSurveys(), past = myPast().slice(0, 10);
  return `<div class="wrap page"><div class="head-row"><h1>My shifts</h1></div>
    <div class="stats"><div class="stat"><b>${list.length}</b><span>Upcoming shifts</span></div>
      <div class="stat"><b>${(mins / 60).toFixed(1)}</b><span>Hours scheduled</span></div>
      ${rate() ? `<div class="stat"><b>${usd(list.reduce((a, x) => a + payOf(x), 0))}</b><span>Upcoming pay (estimate)</span></div>
      <div class="stat"><b>${usd(myPast().filter((x) => x.attendance[S.user.uid] !== "absent").reduce((a, x) => a + payOf(x), 0))}</b><span>Earned so far (estimate)</span></div>` : `<div class="stat"><b>${myWeekCount(0)}</b><span>This week</span></div>`}</div>
    ${rate() ? `<p class="muted sm pay-note">Estimates at ${usd(rate())}/hour. Your official hours and pay come from UKG.</p>` : ""}
    ${calendarPanel()}${installCard()}
    ${pend.length ? `<h2 class="sub-h">Feedback to give</h2><ul class="mylist">${pend.map((s) => `<li>
      <span class="cal"><b>${s.day.getDate()}</b>${MON[s.day.getMonth()]}</span><span class="mi"><strong>${h(s.t.label)}</strong><span>${DAY[s.day.getDay()]} · ${fmtTime(s.t.start)} – ${fmtTime(s.t.end)}</span></span>
      <button class="btn sm" data-act="survey" data-id="${s.id}">Give feedback</button></li>`).join("")}</ul>` : ""}
    <h2 class="sub-h">Upcoming</h2>
    ${list.length ? `<ul class="mylist">${list.map((s) => `<li>
        <span class="cal"><b>${s.day.getDate()}</b>${MON[s.day.getMonth()]}</span>
        <span class="mi"><strong>${h(s.t.label)}${s.cover[S.user.uid] ? ' <em class="flag">Cover requested</em>' : ""}</strong><span>${DAY[s.day.getDay()]} · ${fmtTime(s.t.start)} – ${fmtTime(s.t.end)}</span>
          <span class="with">${Object.entries(s.members).filter(([u]) => u !== S.user.uid).map(([u, m]) => person(u, m.name, "sm")).join("") || "No one else yet"}</span></span>
        <span class="row-acts"><button class="icon sm" data-act="ics-one" data-id="${s.id}" aria-label="Add this shift to your calendar" title="Add to calendar">+</button>${S.settings.tradesEnabled && s.start > now() && !closed(s.date) ? `<button class="btn ghost sm" data-act="trade" data-id="${s.id}">Trade</button>` : ""}${myRowAction(s)}</span></li>`).join("")}</ul>`
      : `<div class="empty-state"><h2>No shifts yet</h2><p>Head to the schedule and pick up a few.</p><button class="btn" data-act="tab" data-v="schedule">Open schedule</button></div>`}
    ${tradesSection()}
    ${availabilitySection()}
    ${past.length ? `<h2 class="sub-h">Recent shifts</h2><ul class="mylist compact">${past.map((s) => `<li><span class="cal-mini"><b>${s.day.getDate()}</b>${DAY[s.day.getDay()]}</span>
      <span class="mi"><strong>${h(s.t.label)}</strong><span>${fmtDay(s.day)} · ${fmtTime(s.t.start)}</span></span>
      <span class="tag">${S.mySurveys.has(s.id) ? "Feedback sent" : s.attendance[S.user.uid] === "absent" ? "Marked absent" : "Worked"}</span></li>`).join("")}</ul>` : ""}
  </div>`;
}

function tradesSection() {
  if (!S.settings.tradesEnabled) return "";
  const mineT = S.trades.filter((t) => t.status === "pending" && parseDate(t.fromDate) >= mondayOf(now())).sort((a, b) => b.at - a.at);
  const recent = S.trades.filter((t) => t.status !== "pending").sort((a, b) => (b.decidedAt || b.at) - (a.decidedAt || a.at)).slice(0, 4);
  if (!mineT.length && !recent.length) return "";
  const word = { accepted: "Accepted", declined: "Declined", canceled: "Canceled" };
  return `<h2 class="sub-h">Trades</h2><ul class="mylist compact">${mineT.map((t) => t.toUid === S.user.uid
      ? `<li><span class="cal-mini"><b>⇄</b>IN</span><span class="mi"><span>${tradeLine(t)}</span></span><span class="row-acts"><button class="btn sm" data-act="trade-accept" data-v="${h(t.id)}">Accept</button><button class="btn ghost sm" data-act="trade-decline" data-v="${h(t.id)}">Decline</button></span></li>`
      : `<li><span class="cal-mini"><b>⇄</b>OUT</span><span class="mi"><strong>Waiting on ${h(short(t.toName))}</strong><span>${t.toSlot ? `Your ${h(t.fromLabel)}, ${h(niceDay(parseDate(t.fromDate)))} for their ${h(t.toLabel)}, ${h(niceDay(parseDate(t.toDate)))}` : `Giving your ${h(t.fromLabel)}, ${h(niceDay(parseDate(t.fromDate)))}`}</span></span><button class="btn ghost sm" data-act="trade-cancel" data-v="${h(t.id)}">Cancel</button></li>`).join("")}
    ${recent.map((t) => `<li><span class="cal-mini"><b>⇄</b>${t.toUid === S.user.uid ? "IN" : "OUT"}</span><span class="mi"><span>${t.toUid === S.user.uid ? h(short(t.fromName)) : h(short(t.toName))}: ${h(t.fromLabel)}, ${h(niceDay(parseDate(t.fromDate)))}${t.toSlot ? ` ⇄ ${h(t.toLabel)}, ${h(niceDay(parseDate(t.toDate)))}` : ""}</span></span><span class="tag ${t.status === "accepted" ? "ok" : ""}">${word[t.status] || t.status}</span></li>`).join("")}</ul>`;
}
function availabilitySection() {
  const a = availOf(S.profile);
  return `<h2 class="sub-h" id="avail">My usual availability</h2>
    <form id="avail-form" class="availbox"><p class="muted sm">Check the shifts you can usually work. They get a <b>Usual</b> tag on the schedule, managers see them when filling gaps, and you can pick them all in one tap.</p>
    <table class="tbl avail"><thead><tr><th>Shift</th>${DAYS5.map((d) => `<th>${DAY[d]}</th>`).join("")}</tr></thead><tbody>
    ${S.settings.templates.map((t) => `<tr><td class="nw"><b>${h(t.label)}</b><br><span class="muted sm">${fmtTime(t.start)}</span></td>${DAYS5.map((d) => t.days.map(Number).includes(d)
      ? `<td><label class="daypick one"><input type="checkbox" name="${h(t.id)}" value="${d}" ${(a[t.id] || []).map(Number).includes(d) ? "checked" : ""} aria-label="${h(t.label)} ${DAYL[d]}"><span>✓</span></label></td>` : "<td></td>").join("")}</tr>`).join("")}</tbody></table>
    <div class="row end"><button type="submit" class="btn sm">Save availability</button></div></form>`;
}

// ------------------------------------------------------------ survey
function rating(name, label, lo, hi) {
  return `<fieldset class="rate"><legend>${label}</legend><div class="rate-row">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="${name}" value="${n}" required><span>${n}</span></label>`).join("")}</div>
    <div class="rate-ends"><span>${lo}</span><span>${hi}</span></div></fieldset>`;
}
function surveyView() {
  const s = slotShifts((x) => x.id === S.survey)[0];
  if (!s) return `<div class="wrap page"><p class="muted">That shift isn't available.</p></div>`;
  const crew = Object.entries(s.members).filter(([u]) => u !== S.user.uid).map(([, m]) => short(m.name)).join(", ");
  return `<div class="wrap page narrow"><button class="back" data-act="tab" data-v="my">← My shifts</button>
    <div class="head-row"><h1>Shift feedback</h1><span class="tag">${h(s.t.label)} · ${niceDay(s.day)}</span></div>
    <p class="lede">Our staff are our best source of feedback. Be honest: managers read every response${crew ? `, and you worked with ${h(crew)}` : ""}.</p>
    <form id="survey-form" class="stack-form survey">
      ${rating("overall", "How did the shift go?", "Rough", "Great")}
      ${rating("team", "How was working with your crew?", "Not good", "Loved it")}
      <fieldset class="rate"><legend>Did we have everything we needed?</legend><div class="seg">
        <label><input type="radio" name="stocked" value="yes" required><span>Yes, fully stocked</span></label>
        <label><input type="radio" name="stocked" value="no"><span>No, we ran low or out</span></label></div></fieldset>
      <label class="field"><span>What ran low or out?</span><input name="low" maxlength="200" placeholder="Cups, oat milk, change in the drawer…"></label>
      <label class="field"><span>Anything wrong? Equipment, rush, a problem at the counter</span><textarea name="issues" rows="3" maxlength="1000"></textarea></label>
      <label class="field"><span>Ideas to improve the café</span><textarea name="ideas" rows="3" maxlength="1000" placeholder="New menu item, better setup, promo idea…"></textarea></label>
      <div class="row end"><button type="submit" class="btn">Send feedback</button></div></form></div>`;
}

// ------------------------------------------------------------ resources
const RES_CATS = ["Onboarding", "Training", "Policies", "Forms", "General"];
const allResources = () => [...(S.resIndex || []).map((r) => ({ ...r, kind: "guide" })), ...(S.settings.resources || []).map((r) => ({ ...r, kind: "link" }))];
function loadResIndex() {
  if (S.resIndex !== null) return; S.resIndex = [];
  fetch("resources/index.json", { cache: "no-cache" }).then((r) => r.ok ? r.json() : []).then((j) => { S.resIndex = Array.isArray(j) ? j : []; render(); }).catch(() => render());
}
function resourcesView() {
  loadResIndex();
  if (S.res) return guideView(S.res);
  const all = allResources(), cats = [...new Set([...RES_CATS, ...all.map((r) => r.category || "General")])].filter((c) => all.some((r) => (r.category || "General") === c));
  return `<div class="wrap page"><div class="head-row"><h1>Resources</h1></div>
    <p class="lede">Everything you need to get set up and work a shift. New to staff? Start with the staff guidebook and your checklist.</p>
    <a class="guide-hero" href="guide/" target="_blank" rel="noopener"><span class="gh-k">Start here</span><strong>N42° Staff Guidebook</strong><span>Tap through all six steps, from applying to your first shift, with a drop helper and a quick quiz.</span><span class="res-go">Open the guidebook ↗</span></a>
    ${checklistCard()}
    ${all.length ? cats.map((c) => `<section class="res-group"><h2 class="sub-h">${h(c)}</h2><div class="res-grid">
      ${all.filter((r) => (r.category || "General") === c).map((r) => r.kind === "guide"
        ? `<button class="res-card" data-act="res" data-v="${h(r.id)}"><span class="res-k">Guide${r.time ? " · " + h(r.time) : ""}</span><strong>${h(r.title)}</strong><span>${h(r.summary)}</span><span class="res-go">Open guide</span></button>`
        : `<a class="res-card" href="${h(r.url)}" target="_blank" rel="noopener"><span class="res-k">Link</span><strong>${h(r.title)}</strong><span>${h(r.summary)}</span><span class="res-go">Open link ↗</span></a>`).join("")}
      </div></section>`).join("") : `<p class="muted">Loading resources…</p>`}</div>`;
}
function checklistCard() {
  const items = checklist(); if (!items.length) return "";
  const done = S.profile.checklist || {}, st = obStatus(S.profile, S.signoffs), n = items.filter((i) => done[i.id]).length;
  const locked = st === "submitted" || st === "approved";
  const statusLine = { approved: `<span class="tag ok">Approved by ${h(S.signoffs._approved?.by)}</span>`, submitted: `<span class="tag warn">Waiting for approval</span>`,
    existing: `<span class="tag warn">Waiting for approval (already on staff)</span>`, returned: `<span class="tag warn">Sent back</span>`, none: `<span class="tag">Not submitted</span>` }[st] || "";
  return `<section class="checkcard" id="newhire"><div class="check-head"><div><h2>New-hire checklist</h2><p class="muted sm">Finish every item, then submit it. Vivaan and Mr. Yono review it and approve your onboarding. If anything is missing, they'll send it back.${S.settings.requireChecklist ? " You can pick shifts once you're approved." : ""}</p></div>
    <div class="meter"><span>${n} of ${items.length} done</span><span class="bar"><i style="width:${items.length ? (n / items.length) * 100 : 0}%"></i></span></div></div>
    <p class="row gap ob-status">${statusLine}${st === "returned" && S.signoffs._returned?.note ? `<span class="muted sm">${h(S.signoffs._returned.by)}: "${h(S.signoffs._returned.note)}"</span>` : ""}</p>
    <ul class="checklist">${items.map((i) => `<li class="${done[i.id] ? "done" : ""}"><label class="check"><input type="checkbox" data-check="${h(i.id)}" ${done[i.id] ? "checked" : ""} ${locked ? "disabled" : ""}><span>${h(i.label)}</span></label></li>`).join("")}</ul>
    ${locked ? "" : `<div class="row end"><button class="btn sm" data-act="ob-submit" ${n < items.length ? "disabled" : ""}>Submit for approval</button></div>`}</section>`;
}
function guideView(id) {
  const r = (S.resIndex || []).find((x) => x.id === id);
  if (!r) return `<div class="wrap page"><p class="muted">Loading…</p></div>`;
  if (S.resHtml[id] === undefined) {
    S.resHtml[id] = null;
    fetch("resources/" + r.file, { cache: "no-cache" }).then((x) => x.ok ? x.text() : Promise.reject()).then((t) => { S.resHtml[id] = t; render(); })
      .catch(() => { S.resHtml[id] = "<p>Couldn't load this guide. Check your connection and try again.</p>"; render(); });
  }
  return `<div class="wrap page"><button class="back" data-act="res" data-v="">← All resources</button>
    <div class="head-row"><h1>${h(r.title)}</h1>${r.time ? `<span class="tag">${h(r.time)}</span>` : ""}</div>
    <article class="guide">${S.resHtml[id] ?? '<p class="muted">Loading…</p>'}</article></div>`;
}

// ------------------------------------------------------------ manager
function managerView() {
  const subs = [["attendance", "Attendance"], ["coverage", "Coverage"], ["stock", "Stock"], ["sales", "Sales"], ["report", "SBE report"], ["binder", "SBE binder"], ["surveys", "Feedback"], ["staff", "Staff"], ["onboard", "Onboarding"], ["shifts", "Shift times"], ["checklists", "Checklists"], ["admins", "Admins"], ["settings", "Settings"], ["mres", "Resources"]];
  const body = { attendance: attendanceView, coverage: coverageView, stock: stockView, sales: salesView, report: reportView, binder: () => binder.view(), surveys: surveysView, staff: staffView, onboard: onboardView, shifts: templatesView, checklists: checklistsView, admins: adminsView, settings: settingsView, mres: mgrResourcesView }[S.mgr]();
  return `<div class="wrap page"><div class="head-row"><h1>Manager</h1>${S.store.mode === "live" ? `<span class="tag ${S.robotOk ? "ok" : ""}">${S.robotOk ? "Email robot running" : "Email robot not detected"}</span>` : ""}</div>
    <nav class="subtabs">${subs.map(([k, l]) => `<button class="tab ${S.mgr === k ? "on" : ""}" data-act="mgr" data-v="${k}">${l}</button>`).join("")}</nav>${body}</div>`;
}
const need = (key, loader) => { if (S[key] === null) { S[key] = undefined; loader().then((v) => { S[key] = v; render(); }).catch(() => { S[key] = []; render(); }); } return S[key] || []; };
function coverageView() {
  const sh = weekShifts(S.week).filter((s) => !closed(s.date));
  const spots = sh.reduce((a, s) => a + s.capacity, 0), filled = sh.reduce((a, s) => a + Math.min(s.capacity, count(s)), 0);
  const covers = sh.filter((s) => Object.keys(s.cover).some((u) => s.members[u]) && s.start > now()).length;
  const pct = spots ? Math.round((filled / spots) * 100) : 0;
  return `${weekPicker()}
    <div class="stats"><div class="stat"><b>${spots}</b><span>Total spots</span></div><div class="stat"><b>${filled}</b><span>Filled</span></div>
      <div class="stat ${spots - filled ? "alert" : ""}"><b>${spots - filled}</b><span>Open</span></div><div class="stat"><b>${covers}</b><span>Need cover</span></div><div class="stat"><b>${pct}%</b><span>Coverage</span></div></div>
    <div class="row gap"><button class="btn sm" data-act="copy-open">Copy open shifts</button><button class="btn ghost sm" data-act="csv">Export week (CSV)</button></div>
    <div class="scroll"><table class="tbl cov"><thead><tr><th>Day</th><th>Shift</th><th class="r">Staffed</th><th>Crew</th><th></th></tr></thead><tbody>
    ${weekDays(S.week).map((d) => closed(ymd(d)) ? `<tr class="muted-row"><td class="nw">${DAY[d.getDay()]} ${fmtDay(d)}</td><td colspan="4">${h(closedWhy(ymd(d)))}</td></tr>`
      : shiftsOn(d).map((s) => { const n = count(s), gap = s.capacity - n, past = s.end < now();
        return `<tr><td class="nw">${DAY[d.getDay()]} ${fmtDay(d)}</td><td class="nw">${h(s.t.label)}<br><span class="muted sm">${fmtTime(s.t.start)}</span></td>
          <td class="r nw">${n} / ${s.capacity}${gap > 0 && !past ? ` <span class="badge">${gap} open</span>` : ""}${checkChip(s)}${waitIds(s).length ? `<br><span class="muted sm">Waitlist: ${waitIds(s).map((u) => h(short(s.waitlist[u].name))).join(", ")}</span>` : ""}</td>
          <td><div class="chips">${Object.entries(s.members).map(([uid, m]) => `<span class="chip ${s.cover[uid] ? "warn" : ""}">${avatar(uid, m.name, "xs")}${h(m.name)}${s.cover[uid] ? " · needs cover" : ""}
            ${past ? `<select aria-label="Attendance for ${h(m.name)}" data-att="${s.id}" data-uid="${h(uid)}"><option value="">Mark</option>${[["present", "Present"], ["late", "Late"], ["absent", "No-show"]].map(([v, l]) => `<option value="${v}" ${s.attendance[uid] === v ? "selected" : ""}>${l}</option>`).join("")}</select>` : ""}
            <button aria-label="Remove ${h(m.name)}" data-act="remove" data-id="${s.id}" data-uid="${h(uid)}">×</button></span>`).join("") || '<span class="muted">Nobody yet</span>'}</div></td>
          <td class="r"><button class="btn ghost sm" data-act="admin-add" data-id="${s.id}">Add</button></td></tr>`;
      }).join("")).join("")}</tbody></table></div>${dropsPanel()}`;
}
// ---------- attendance: per-shift roster, no-shows, drops
const shiftState = (s) => s.start > now() ? "upcoming" : s.end > now() ? "live" : "done";
function attendanceDay() { // today if a shift has started, else the most recent day with shifts
  const t = new Date(now()); t.setHours(0, 0, 0, 0);
  for (let i = 0; i < 14; i++) { const d = new Date(t); d.setDate(d.getDate() - i);
    const sh = closed(ymd(d)) ? [] : shiftsOn(d); if (sh.length && (i > 0 || sh.some((s) => s.start <= now()))) return ymd(d); }
  return ymd(t);
}
function attendanceView() {
  if (!S.attDay) S.attDay = attendanceDay();
  const day = parseDate(S.attDay), drops = need("drops", () => S.store.listDrops());
  const isToday = S.attDay === ymd(now()), sh = closed(S.attDay) ? [] : shiftsOn(day);
  const card = (s) => {
    const st = shiftState(s), mem = Object.entries(s.members), att = (u) => s.attendance[u] || "";
    const n = (v) => mem.filter(([u]) => att(u) === v).length, unmarked = mem.filter(([u]) => !att(u)).length;
    const gone = drops.filter((d) => d.slotId === s.id && d.type !== "cover");
    const asked = drops.filter((d) => d.slotId === s.id && d.type === "cover");
    return `<section class="card att-card ${st}"><div class="att-head"><div><span class="att-state ${st}">${st === "live" ? "On now" : st === "done" ? "Ended" : "Upcoming"}</span>
        <h2>${h(s.t.label)}</h2><p class="muted sm">${fmtTime(s.t.start)} – ${fmtTime(s.t.end)} · ${mem.length} of ${s.capacity} scheduled</p></div>
        ${st === "upcoming" ? "" : `<div class="att-counts"><span class="ok">${n("present")} present</span><span class="lt">${n("late")} late</span><span class="ns">${n("absent")} no-show</span>${st !== "upcoming" && unmarked ? `<span class="um">${unmarked} not marked</span>` : ""}</div>`}</div>
      ${mem.length ? `<ul class="att-list">${mem.map(([u, m]) => `<li class="${att(u) || "none"}">${avatar(u, m.name, "sm")}<div class="att-who"><b>${h(m.name)}</b>${s.cover[u] ? `<span class="muted sm">Asked for cover</span>` : m.fromWaitlist ? `<span class="muted sm">From the waitlist</span>` : m.viaTrade ? `<span class="muted sm">Traded in</span>` : ""}</div>
          <div class="seg att-seg" role="group" aria-label="Attendance for ${h(m.name)}">${[["present", "Present"], ["late", "Late"], ["absent", "No-show"]].map(([v, l]) => `<button type="button" class="${att(u) === v ? "on " + v : ""}" data-act="att-set" data-id="${s.id}" data-uid="${h(u)}" data-v="${v}" ${st === "upcoming" ? "disabled title=\"You can mark attendance once the shift starts\"" : ""}>${l}</button>`).join("")}</div>
          <button type="button" class="btn ghost sm att-drop" data-act="att-drop" data-id="${s.id}" data-uid="${h(u)}">Drop</button></li>`).join("")}</ul>
        ${st !== "upcoming" && unmarked ? `<button type="button" class="btn ghost sm" data-act="att-all" data-id="${s.id}">Mark everyone else present</button>` : ""}` : `<p class="muted">Nobody is on this shift.</p>`}
      <div class="att-drops"><h3 class="mini-h">Dropped this shift</h3>${gone.length ? `<ul>${gone.map((d) => `<li><span class="tag ${d.type === "noshow" ? "bad" : ""}">${d.type === "noshow" ? "No-show" : "Dropped"}</span> <b>${h(d.name)}</b> <span class="muted sm">· ${d.byAdmin ? `by ${h(short(d.by || "an admin"))}` : d.method === "text" ? "texted a manager" : d.toName ? `emailed ${h(d.toName)}` : "self"} · ${h(new Date(d.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</span>${d.message && !d.byAdmin ? `<div class="msg sm">"${h(d.message)}"</div>` : ""}</li>`).join("")}</ul>` : `<p class="muted sm">Nobody dropped this shift.</p>`}
        ${asked.length ? `<p class="muted sm">Cover requests: ${asked.map((d) => h(short(d.name))).join(", ")}</p>` : ""}</div></section>`;
  };
  return `<div class="att-bar"><button class="icon" aria-label="Previous day" data-act="att-day" data-v="-1">‹</button>
      <div class="att-date"><b>${isToday ? "Today" : h(DAY[day.getDay()][0] + DAY[day.getDay()].slice(1).toLowerCase())}</b><span>${h(niceDay(day))}</span></div>
      <button class="icon" aria-label="Next day" data-act="att-day" data-v="1">›</button>${isToday ? "" : `<button class="btn ghost sm" data-act="att-day" data-v="0">Today</button>`}
      <span class="spacer"></span>${S.attDay >= ymd(now()) ? (closed(S.attDay) ? `<button class="btn ghost sm" data-act="reopen-day" data-v="${S.attDay}">Reopen this day</button>` : `<button class="btn ghost sm" data-act="close-day" data-v="${S.attDay}">Close this day</button>`) : ""}</div>
    <p class="lede">Mark who showed up, see who dropped, and drop anyone who didn't come. A no-show stays on the shift so it counts toward their reliability. <b>Drop</b> takes them off the shift completely and opens the spot.</p>
    ${closed(S.attDay) ? `<p class="note">${h(closedWhy(S.attDay))}. No shifts this day.</p>` : sh.length ? `<div class="att-grid">${sh.map(card).join("")}</div>` : `<p class="note">No shifts on this day.</p>`}`;
}
function checkChip(s) {
  const list = shiftList(s); if (!list.length || s.start > now()) return "";
  const log = S.logs.get(s.id) || {}, done = list.filter((i) => log[s.t.checklist]?.[i.id]).length;
  const missing = list.filter((i) => !log[s.t.checklist]?.[i.id]).map((i) => i.label).join(", ");
  return `<br><span class="tag ${done === list.length ? "ok" : "warn"}" title="${h(missing ? "Missing: " + missing : "All done")}">${s.t.checklist === "opening" ? "Opening" : "Closing"} ${done}/${list.length}</span>`;
}
function dropsPanel() {
  const list = need("drops", () => S.store.listDrops()).slice(0, 15);
  return `<h2 class="sub-h">Drops and cover requests</h2>
    ${list.length ? `<div class="scroll"><table class="tbl stack"><thead><tr><th>Type</th><th>Shift</th><th>Student</th><th>Emailed</th><th>Message</th><th>When</th></tr></thead><tbody>
      ${list.map((d) => `<tr><td><span class="tag ${d.type === "cover" ? "warn" : ""}">${d.type === "cover" ? "Cover" : "Drop"}</span></td><td class="nw">${h(d.label)}, ${h(d.date)}</td><td>${h(d.name)}</td><td>${h(d.toName || d.manager || "")}</td><td class="msg">${h(d.message || d.note || "")}</td><td class="nw">${h(new Date(d.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</td></tr>`).join("")}</tbody></table></div>`
      : `<p class="muted">No drops or cover requests in the last 30 days.</p>`}${tradesPanel()}`;
}
function tradesPanel() {
  if (!S.settings.tradesEnabled) return "";
  const list = need("tradesAll", () => S.store.listTrades()).slice(0, 15);
  return `<h2 class="sub-h">Trades between staff</h2>${list.length ? `<div class="scroll"><table class="tbl stack"><thead><tr><th>From</th><th>Shift</th><th>To</th><th>Their shift</th><th>Status</th></tr></thead><tbody>
    ${list.map((t) => `<tr><td>${h(t.fromName)}</td><td class="nw">${h(t.fromLabel)}, ${h(t.fromDate)}</td><td>${h(t.toName)}</td><td class="nw">${t.toSlot ? `${h(t.toLabel)}, ${h(t.toDate)}` : "Giveaway"}</td><td><span class="tag ${t.status === "accepted" ? "ok" : t.status === "pending" ? "warn" : ""}">${h(t.status)}</span></td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">No trades in the last 30 days.</p>`}`;
}
function applyPendingClosures(s) {
  const done = s.appliedClosures || [], todo = Object.keys(PENDING_CLOSURES || {}).filter((d) => !done.includes(d) && d >= ymd(now()));
  if (!todo.length) return s;
  const out = { ...s, closedDates: [...new Set([...(s.closedDates || []), ...todo])].sort(), closedReasons: { ...(s.closedReasons || {}) }, appliedClosures: [...done, ...todo] };
  todo.forEach((d) => { if (!out.closedReasons[d]) out.closedReasons[d] = PENDING_CLOSURES[d]; });
  if (isMgr() && !s._missing) S.store.saveSettings(out).catch(console.error); // saved once by the first admin who opens the portal
  return out;
}
// ---------- close / reopen a day (admins)
async function closeDay(date) {
  const day = parseDate(date), people = [...new Map(shiftsOn(day).flatMap((sh) => Object.entries(sh.members).map(([u, m]) => [u, `${m.name} (${sh.t.label})`]))).values()];
  const fd = await dialog(`Close ${niceDay(day)}?`, `
    <label class="field"><span>Reason staff will see</span><input name="why" maxlength="60" value="Café closed" required></label>
    <label class="field"><span>Close through (optional, for more than one day)</span><input type="date" name="to" min="${date}"></label>
    ${people.length ? `<p class="note"><b>${people.length} ${people.length === 1 ? "person is" : "people are"} signed up:</b> ${people.map(h).join(", ")}. Their shift will show as closed. No email goes out, so let them know.</p>` : `<p class="muted sm">Nobody is signed up that day yet.</p>`}`, { ok: "Close day", form: true });
  if (!fd) return;
  const why = String(fd.get("why") || "").trim() || "Café closed", to = fd.get("to") ? parseDate(fd.get("to")) : day;
  const dates = [...(S.settings.closedDates || [])], reasons = { ...(S.settings.closedReasons || {}) };
  for (const d = new Date(day); d <= to; d.setDate(d.getDate() + 1)) { const k = ymd(d); if (!dates.includes(k)) dates.push(k); reasons[k] = why; }
  await S.store.saveSettings({ ...S.settings, closedDates: dates.sort(), closedReasons: reasons });
  if (S.draft) { S.draft.closedDates = dates; S.draft.closedReasons = reasons; }
  toast(ymd(to) === date ? `${niceDay(day)} is closed.` : `Closed ${niceDay(day)} to ${niceDay(to)}.`, "success"); render();
}
async function reopenDay(date) {
  if (!(await confirmBox(`Reopen ${niceDay(parseDate(date))}?`, "Shifts on this day go back on the schedule and staff can pick them again.", "Reopen"))) return;
  const dates = (S.settings.closedDates || []).filter((x) => x !== date), reasons = { ...(S.settings.closedReasons || {}) }; delete reasons[date];
  await S.store.saveSettings({ ...S.settings, closedDates: dates, closedReasons: reasons });
  if (S.draft) { S.draft.closedDates = dates; S.draft.closedReasons = reasons; }
  toast("Day reopened.", "success"); render();
}
// ---------- admins
function adminsView() {
  const users = need("users", () => S.store.listUsers()) || [];
  const who = (email) => users.find((u) => (u.email || "").toLowerCase() === email.toLowerCase());
  const row = (email, owner) => { const u = who(email), name = u?.name || "";
    return `<li>${avatar(u?.uid || email, name || email, "sm")}<div class="adm-who"><b>${h(name || email)}</b>${name ? `<span class="muted sm">${h(email)}</span>` : `<span class="muted sm">Hasn't signed in yet</span>`}</div>
      ${owner ? `<span class="tag">Owner</span>` : email.toLowerCase() === S.user.email.toLowerCase() ? `<span class="tag">You</span>` : `<button type="button" class="btn ghost sm" data-act="adm-del" data-v="${h(email)}">Remove</button>`}</li>`; };
  const extra = (S.settings.admins || []).filter((e) => !OWNER_EMAILS.map((x) => x.toLowerCase()).includes(e.toLowerCase()));
  return `<p class="lede">Admins see the Manager tab: attendance, approvals, the schedule for everyone, sales and settings. Only add people you trust with all of that.</p>
    <section class="card adm"><h2>Add an admin</h2>
      <form class="adm-add" data-form="adm-add"><input name="email" type="email" required autocomplete="off" placeholder="name@abs.misd.net" aria-label="Admin email">
        <button class="btn sm">Add admin</button></form>
      <p class="muted sm">Use their Anchor Bay school email (${ALLOWED_DOMAINS.map((d) => "@" + h(d)).join(", ")}). They get access the next time they open the portal.</p></section>
    <section class="card adm"><h2>Admins <span class="tag">${OWNER_EMAILS.length + extra.length}</span></h2><ul class="adm-list">
      ${OWNER_EMAILS.map((e) => row(e, true)).join("")}${extra.map((e) => row(e, false)).join("")}</ul>
      <p class="muted sm">Owners are built into the portal and can't be removed here.</p></section>`;
}
async function saveAdmins(list) {
  const admins = [...new Set(list.map((x) => x.trim().toLowerCase()).filter(Boolean))];
  await S.store.saveSettings({ ...S.settings, admins }); if (S.draft) S.draft.admins = admins;
}
// ---------- opening and closing checklists editor
const CL_KINDS = [["openingChecklist", "opening", "Opening checklist", "Done at the start of the shift that opens the store."],
  ["closingChecklist", "closing", "Closing checklist", "Done before the last crew of the day leaves."]];
function checklistsView() {
  if (!S.draft) S.draft = structuredClone(S.settings);
  const d = S.draft;
  const col = ([key, kind, title, sub]) => {
    const items = d[key] || [], used = d.templates.filter((t) => t.checklist === kind).map((t) => t.label);
    return `<section class="card cl-edit"><div class="cl-head"><div><h2>${title}</h2><p class="muted sm">${sub}</p></div><span class="tag">${items.length} step${items.length === 1 ? "" : "s"}</span></div>
      <p class="cl-used">${used.length ? `Shows on: ${used.map((l) => `<b>${h(l)}</b>`).join(", ")}` : `<span class="warn-t">Not on any shift yet.</span> Pick a shift below.`}</p>
      <ol class="cl-rows">${items.map((it, i) => `<li><span class="cl-n">${i + 1}</span>
        <input aria-label="Step ${i + 1}" maxlength="120" data-cl="${key}" data-ci="${i}" value="${h(it.label)}">
        <span class="cl-btns"><button type="button" class="icon" aria-label="Move up" data-act="cl-up" data-k="${key}" data-v="${i}" ${i ? "" : "disabled"}>↑</button><button type="button" class="icon" aria-label="Move down" data-act="cl-down" data-k="${key}" data-v="${i}" ${i < items.length - 1 ? "" : "disabled"}>↓</button><button type="button" class="icon" aria-label="Delete step" data-act="cl-del" data-k="${key}" data-v="${i}">×</button></span></li>`).join("")
        || `<li class="muted">No steps yet.</li>`}</ol>
      <div class="cl-add"><input id="cl-new-${kind}" maxlength="120" placeholder="Add a step, like &quot;Wipe down the counters&quot;" data-enter="cl-add" data-k="${key}"><button type="button" class="btn ghost sm" data-act="cl-add" data-k="${key}">Add step</button></div></section>`;
  };
  return `<p class="lede">These are the steps staff check off on their shift. Edit, reorder or remove any step, then save. Changes show up for everyone right away. Steps already checked off today stay checked if you only reword them.</p>
    <div class="cl-grid">${CL_KINDS.map(col).join("")}</div>
    <section class="card cl-which"><h2>Which shift uses which list</h2><div class="cl-shifts">${d.templates.map((t, i) => `<label class="field"><span>${h(t.label)} · ${fmtTime(t.start)}</span>
      <select data-t="${i}" data-f="checklist">${[["", "No checklist"], ["opening", "Opening checklist"], ["closing", "Closing checklist"]].map(([v, l]) => `<option value="${v}" ${(t.checklist || "") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>`).join("")}</div></section>
    <div class="row gap"><span class="spacer"></span><button class="btn ghost sm" data-act="discard">Discard changes</button><button class="btn sm" data-act="save">Save checklists</button></div>`;
}
function clAdd(key) {
  const kind = key.startsWith("opening") ? "opening" : "closing", inp = document.getElementById("cl-new-" + kind);
  const label = (inp?.value || "").trim(); if (!label) return toast("Type the step first.");
  const id = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32) + "-" + Date.now().toString(36).slice(-4);
  S.draft[key] = [...(S.draft[key] || []), { id, label }]; render();
  setTimeout(() => document.getElementById("cl-new-" + kind)?.focus(), 0);
}
function templatesView() {
  if (!S.draft) S.draft = structuredClone(S.settings);
  return `<p class="lede">Shifts repeat every week on the days you check. Changes apply to every week in the window. Students already signed up keep their spot.</p>
    <div class="scroll"><table class="tbl edit"><thead><tr><th>Name</th><th>Days</th><th>Start</th><th>End</th><th>Spots</th><th>Checklist</th><th></th></tr></thead><tbody>
    ${S.draft.templates.map((t, i) => `<tr>
      <td><input aria-label="Shift name" data-t="${i}" data-f="label" value="${h(t.label)}"></td>
      <td><div class="daypick">${[1, 2, 3, 4, 5].map((d) => `<label><input type="checkbox" data-t="${i}" data-f="day" data-d="${d}" ${t.days.map(Number).includes(d) ? "checked" : ""}><span>${DAY[d][0]}</span></label>`).join("")}</div></td>
      <td><input type="time" aria-label="Start" data-t="${i}" data-f="start" value="${h(t.start)}"></td>
      <td><input type="time" aria-label="End" data-t="${i}" data-f="end" value="${h(t.end)}"></td>
      <td><input type="number" min="1" max="20" aria-label="Spots" class="num-in" data-t="${i}" data-f="capacity" value="${h(t.capacity)}"></td>
      <td><select aria-label="Checklist" data-t="${i}" data-f="checklist">${[["", "None"], ["opening", "Opening"], ["closing", "Closing"]].map(([v, l]) => `<option value="${v}" ${(t.checklist || "") === v ? "selected" : ""}>${l}</option>`).join("")}</select></td>
      <td><button class="icon" aria-label="Delete shift" data-act="del-t" data-v="${i}">×</button></td></tr>`).join("")}</tbody></table></div>
    <div class="row gap"><button class="btn ghost sm" data-act="add-t">Add shift</button><span class="spacer"></span>
      <button class="btn ghost sm" data-act="discard">Discard changes</button><button class="btn sm" data-act="save">Save shift times</button></div>`;
}
function settingsView() {
  if (!S.draft) S.draft = structuredClone(S.settings);
  const d = S.draft;
  return `<form id="settings-form" class="grid2">
    <h2 class="sub-h wide">Scheduling rules</h2>
    <label class="field"><span>Booking window</span><select name="windowWeeks">${[2, 3, 4].map((n) => `<option value="${n}" ${Number(d.windowWeeks) === n ? "selected" : ""}>${n} weeks ahead</option>`).join("")}</select></label>
    <label class="field"><span>Max shifts per student, per week</span><input type="number" min="1" max="20" name="maxShiftsPerWeek" value="${h(d.maxShiftsPerWeek)}"></label>
    <label class="field"><span>Pay rate ($ per hour, for estimates)</span><input type="number" min="0" step="0.25" name="payRate" value="${h(d.payRate ?? 15)}"></label>
    <label class="field"><span>Drop cutoff (hours before shift)</span><input type="number" min="0" max="336" name="dropCutoffHours" value="${h(d.dropCutoffHours)}"></label>
    <label class="field"><span>Live portal link (used in emails)</span><input type="url" name="portalUrl" value="${h(d.portalUrl)}" placeholder="https://yourname.github.io/n42-staff-portal/"></label>
    <h2 class="sub-h wide">Announcement banner</h2>
    <label class="field wide"><span>Message (shows at the top of every page)</span><textarea name="bannerText" rows="2" maxlength="280">${h(d.banner?.text)}</textarea><small>Staff can close it. Changing the wording shows it to everyone again.</small></label>
    <label class="field"><span>Style</span><select name="bannerTone"><option value="info" ${d.banner?.tone !== "urgent" ? "selected" : ""}>Announcement (grey)</option><option value="urgent" ${d.banner?.tone === "urgent" ? "selected" : ""}>Important (red)</option></select></label>
    <label class="check"><input type="checkbox" name="bannerOn" ${d.banner?.on ? "checked" : ""}><span>Show the banner</span></label>
    <h2 class="sub-h wide">People and email</h2>
    <p class="field muted">Admins are managed on the <button type="button" class="linkish" data-act="mgr" data-v="admins">Admins tab</button>.</p>
    <label class="field"><span>Drop contacts (Name &lt;email&gt; phone, one per line)</span><textarea name="dropRecipients" rows="3">${h((d.dropRecipients || []).map((r) => `${r.name} <${r.email}>${r.phone ? " " + r.phone : ""}`).join("\n"))}</textarea><small>Students must contact one of these to drop. Add a phone number to let them text instead of email.</small></label>
    <label class="field"><span>Sign-up alerts go to (one email per line)</span><textarea name="notifyEmails" rows="3">${h((d.notifyEmails || []).join("\n"))}</textarea></label>
    <div class="field"><span>Email options</span>
      <select name="managerEmailMode">${[["each", "Email me for every sign-up"], ["digest", "One daily summary instead"], ["off", "No sign-up emails"]].map(([v, l]) => `<option value="${v}" ${d.managerEmailMode === v ? "selected" : ""}>${l}</option>`).join("")}</select>
      <label class="check"><input type="checkbox" name="dailyDigest" ${d.dailyDigest ? "checked" : ""}><span>7 PM summary: tomorrow's roster and open spots</span></label>
      <label class="check"><input type="checkbox" name="surveyEnabled" ${d.surveyEnabled ? "checked" : ""}><span>Feedback survey after every shift</span></label>
      <label class="check"><input type="checkbox" name="waitlistEnabled" ${d.waitlistEnabled ? "checked" : ""}><span>Waitlist on full shifts</span></label>
      <label class="check"><input type="checkbox" name="tradesEnabled" ${d.tradesEnabled ? "checked" : ""}><span>Let staff trade shifts with each other</span></label></div>
    <h2 class="sub-h wide">New-hire checklist</h2>
    <label class="field wide"><span>Checklist items (one per line)</span><textarea name="checklist" rows="7">${h((d.checklist || []).map((i) => i.label).join("\n"))}</textarea><small>Renaming an item keeps its sign-offs only if the wording stays the same.</small></label>
    <label class="check wide"><input type="checkbox" name="openShiftEmails" ${d.openShiftEmails !== false ? "checked" : ""}><span>Email every account once a day (5 PM) when shifts in the next week still have open spots</span></label>
    <label class="check wide"><input type="checkbox" name="requireChecklist" ${d.requireChecklist ? "checked" : ""}><span>Staff can't pick shifts until a manager approves them (admins are exempt)</span></label>
    <label class="check"><input type="checkbox" name="festiveOn" ${!d.festiveOff ? "checked" : ""}><span>Holiday theme in December (snow and lights)</span></label>
    <h2 class="sub-h wide">Opening and closing checklists</h2>
    <p class="wide muted">Edit these on the <button type="button" class="linkish" data-act="mgr" data-v="checklists">Checklists tab</button>.</p>
    <label class="field"><span>Transactions one person can handle per shift</span><input type="number" min="5" max="200" name="txnsPerStaff" value="${h(d.txnsPerStaff || 25)}"><small>Used for staffing suggestions on the Sales tab.</small></label>
    <h2 class="sub-h wide">Closed days</h2>
    <div class="field wide"><div class="row gap closed-row"><label class="field"><span>From</span><input type="date" id="cl-from"></label><label class="field"><span>To (optional)</span><input type="date" id="cl-to"></label>
      <label class="field grow"><span>Reason</span><input id="cl-why" placeholder="Winter break"></label><button type="button" class="btn ghost sm" data-act="add-closed">Add</button></div>
      <div class="chips">${(d.closedDates || []).slice().sort().map((c) => `<span class="chip">${h(niceDay(parseDate(c)))}${d.closedReasons?.[c] ? " · " + h(d.closedReasons[c]) : ""}<button type="button" aria-label="Remove ${h(c)}" data-act="del-closed" data-v="${h(c)}">×</button></span>`).join("") || '<span class="muted">None yet. Add breaks, half days and testing days. They show on everyone\'s calendar.</span>'}</div></div>
    <div class="row gap wide"><span class="spacer"></span><button type="button" class="btn ghost sm" data-act="discard">Discard changes</button><button type="submit" class="btn sm">Save settings</button></div></form>`;
}
function surveysView() {
  const all = need("surveys", () => S.store.listSurveys());
  if (S.surveys === undefined) return `<p class="muted">Loading feedback…</p>`;
  const avg = (k) => all.length ? (all.reduce((a, s) => a + Number(s[k] || 0), 0) / all.length).toFixed(1) : "–";
  const stocked = all.length ? Math.round((all.filter((s) => s.stocked === "yes").length / all.length) * 100) + "%" : "–";
  const low = all.filter((s) => s.low).slice(0, 8);
  return `<div class="stats"><div class="stat"><b>${all.length}</b><span>Responses (120 days)</span></div><div class="stat"><b>${avg("overall")}</b><span>Shift rating / 5</span></div>
      <div class="stat"><b>${avg("team")}</b><span>Crew rating / 5</span></div><div class="stat ${stocked !== "–" && parseInt(stocked) < 80 ? "alert" : ""}"><b>${stocked}</b><span>Shifts fully stocked</span></div></div>
    ${low.length ? `<div class="note big"><strong>Running low, from recent shifts</strong><ul class="lowlist">${low.map((s) => `<li><b>${h(s.low)}</b> <span class="muted">· ${h(s.label)}, ${h(s.date)}</span></li>`).join("")}</ul></div>` : ""}
    <div class="row gap"><button class="btn ghost sm" data-act="survey-csv">Export feedback (CSV)</button></div>
    ${all.length ? `<div class="scroll"><table class="tbl stack"><thead><tr><th>Shift</th><th>Student</th><th class="r">Shift</th><th class="r">Crew</th><th>Stocked</th><th>Issues</th><th>Ideas</th></tr></thead><tbody>
      ${all.map((s) => `<tr><td class="nw">${h(s.label)}<br><span class="muted sm">${h(s.date)}</span></td><td>${h(s.name)}</td><td class="r">${h(s.overall)}</td><td class="r">${h(s.team)}</td>
        <td>${s.stocked === "yes" ? "Yes" : `<span class="tag warn">No</span> ${h(s.low || "")}`}</td><td class="msg">${h(s.issues)}</td><td class="msg">${h(s.ideas)}</td></tr>`).join("")}</tbody></table></div>`
      : `<p class="muted">No feedback yet. Staff get the survey after each shift.</p>`}`;
}
function mgrResourcesView() {
  const links = S.settings.resources || [];
  return `<p class="lede">Add a link to anything staff need: a training video, a Google Doc, a form. It shows up on the Resources tab right away. Full guides (like UKG setup) live as files in the <code>resources</code> folder on GitHub. The README explains how to add one.</p>
    <form id="res-form" class="grid2">
      <label class="field"><span>Title</span><input name="title" required maxlength="80" placeholder="Register training video"></label>
      <label class="field"><span>Category</span><select name="category">${RES_CATS.map((c) => `<option>${c}</option>`).join("")}</select></label>
      <label class="field"><span>Link (https://)</span><input name="url" type="url" required placeholder="https://"></label>
      <label class="field"><span>One-line description</span><input name="summary" maxlength="140" placeholder="What it is and when to use it"></label>
      <div class="row gap wide"><span class="spacer"></span><button type="button" class="btn sm" data-act="add-res">Add resource</button></div></form>
    <h2 class="sub-h">Links you've added</h2>
    ${links.length ? `<div class="scroll"><table class="tbl stack"><thead><tr><th>Title</th><th>Category</th><th>Link</th><th></th></tr></thead><tbody>
      ${links.map((r) => `<tr><td>${h(r.title)}</td><td>${h(r.category)}</td><td><a href="${h(r.url)}" target="_blank" rel="noopener">${h(r.url.replace(/^https:\/\//, "").slice(0, 48))}</a></td>
        <td class="r"><button class="icon" aria-label="Remove ${h(r.title)}" data-act="del-res" data-v="${h(r.id)}">×</button></td></tr>`).join("")}</tbody></table></div>`
      : `<p class="muted">No links yet.</p>`}`;
}
function sotmScores(mk) {
  const r = new Map(); const g = (u, name) => r.get(u) || (r.set(u, { uid: u, name, worked: 0, late: 0, noshow: 0, drops: 0, surveys: 0, crew: [] }), r.get(u));
  for (const s of slotShifts((x) => x.date.startsWith(mk) && x.end < now() && !closed(x.date))) for (const [u, m] of Object.entries(s.members)) {
    const a = s.attendance[u], x = g(u, m.name); if (a === "absent") x.noshow++; else { x.worked++; if (a === "late") x.late++; }
  }
  for (const d of S.drops || []) if (d.type === "drop" && String(d.date).startsWith(mk)) g(d.uid, d.name).drops++;
  for (const sv of S.surveys || []) if (String(sv.date).startsWith(mk)) {
    g(sv.uid, sv.name).surveys++;
    const slot = S.slots.get(sv.slotId); if (slot) for (const [u, m] of Object.entries(slot.members)) if (u !== sv.uid) g(u, m.name).crew.push(Number(sv.team));
  }
  return [...r.values()].map((x) => { const crew = x.crew.length ? x.crew.reduce((a, b) => a + b, 0) / x.crew.length : null;
    return { ...x, crew, score: Math.round(x.worked * 10 - x.late * 4 - x.noshow * 15 - x.drops * 5 + x.surveys * 3 + (crew ? (crew - 3) * 5 : 0)) };
  }).sort((a, b) => b.score - a.score || b.worked - a.worked);
}
function sotmPanel() {
  need("surveys", () => S.store.listSurveys());
  const cur = monthKey(now()), prev = monthKey(new Date(now().getFullYear(), now().getMonth() - 1, 1));
  const mk = S.sotmMonth || cur, rows = sotmScores(mk).slice(0, 5), w = S.settings.staffOfMonth;
  return `<section class="sotm-panel"><div class="check-head"><div><h2>Staff of the Month</h2>
      <p class="muted sm">Ranked on attendance and feedback: +10 per shift worked, −4 late, −15 no-show, −5 drop, +3 per survey sent, plus or minus up to 10 for coworkers' crew ratings. You make the final call.</p></div>
      <div class="seg">${[[prev, monthName(prev)], [cur, monthName(cur)]].map(([k, l]) => `<button class="tab ${mk === k ? "on" : ""}" data-act="sotm-month" data-v="${k}">${l}</button>`).join("")}</div></div>
    ${w?.name ? `<p class="sotm-now">Announced for ${h(monthName(w.month))}: <b>${h(w.name)}</b> <button class="linkish" data-act="sotm-clear">Remove</button></p>` : ""}
    ${rows.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>#</th><th>Name</th><th class="r">Worked</th><th class="r">Late</th><th class="r">No-shows</th><th class="r">Drops</th><th class="r">Surveys</th><th class="r">Crew rating</th><th class="r">Score</th><th></th></tr></thead><tbody>
      ${rows.map((x, i) => `<tr class="${i === 0 ? "lead" : ""}"><td>${i + 1}</td><td><b>${h(x.name)}</b></td><td class="r">${x.worked}</td><td class="r">${x.late}</td><td class="r">${x.noshow}</td><td class="r">${x.drops}</td><td class="r">${x.surveys}</td><td class="r">${x.crew ? x.crew.toFixed(1) : "–"}</td><td class="r"><b>${x.score}</b></td>
        <td class="r"><button class="btn ${i === 0 ? "" : "ghost"} sm" data-act="sotm-pick" data-v="${h(x.uid)}" data-name="${h(x.name)}" data-month="${mk}">Announce</button></td></tr>`).join("")}</tbody></table></div>`
      : `<p class="muted">No finished shifts in ${h(monthName(mk))} yet.</p>`}</section>`;
}
function onboardView() {
  const users = need("users", () => S.store.listUsers()); need("allSignoffs", () => S.store.listSignoffs());
  if (S.users === undefined || S.allSignoffs === undefined) return `<p class="muted">Loading…</p>`;
  const items = checklist(), sig = S.allSignoffs || {};
  const order = { submitted: 0, existing: 1, returned: 2, none: 3, approved: 4 };
  const label = { submitted: '<span class="badge">Ready to review</span>', existing: '<span class="badge">Says already on staff</span>', returned: '<span class="tag warn">Sent back</span>', none: '<span class="muted">Not submitted</span>', approved: '<span class="tag ok">Approved</span>' };
  const rows = users.map((u) => ({ u, st: obStatus(u, sig[u.uid]), n: items.filter((i) => u.checklist?.[i.id]).length })).sort((a, b) => order[a.st] - order[b.st] || a.u.name.localeCompare(b.u.name));
  return `<p class="lede">New hires finish the checklist and submit it; returning staff say they're already on staff. Approve when everything's really done. If anything is missing, send it back with a note.${S.settings.requireChecklist ? " Staff can't pick shifts until approved." : ""} Edit the list in Settings.</p>
    <div class="scroll"><table class="tbl stack"><thead><tr><th>Name</th><th>Status</th><th>Items done</th><th></th></tr></thead><tbody>
    ${rows.map(({ u, st, n }) => `<tr><td>${h(u.name)}<br><span class="muted sm">${h(u.email)}</span></td><td>${label[st] || ""}</td>
      <td><div class="meter mini"><span>${n} of ${items.length}</span><span class="bar"><i style="width:${items.length ? (n / items.length) * 100 : 0}%"></i></span></div></td>
      <td class="r"><button class="btn ${["submitted", "existing"].includes(st) ? "" : "ghost"} sm" data-act="review-check" data-v="${h(u.uid)}">Review</button></td></tr>`).join("")}</tbody></table></div>`;
}
function staffView() {
  const users = need("users", () => S.store.listUsers()), drops = need("drops", () => S.store.listDrops());
  if (S.users === undefined) return `<p class="muted">Loading staff…</p>`;
  const st = new Map(); const get = (u) => st.get(u) || (st.set(u, { up: 0, worked: 0, noshow: 0, late: 0, drops: 0 }), st.get(u));
  for (const s of slotShifts()) for (const uid of Object.keys(s.members)) {
    const r = get(uid);
    if (s.end > now()) r.up++; else if (s.attendance[uid] === "absent") r.noshow++; else { r.worked++; if (s.attendance[uid] === "late") r.late++; }
  }
  for (const d of drops) get(d.uid).drops++;
  const rows = users.slice().sort((a, b) => (get(a.uid).up - get(b.uid).up) || a.name.localeCompare(b.name));
  return `${sotmPanel()}<h2 class="sub-h">Everyone on staff</h2><p class="lede">Sorted by fewest upcoming shifts so you can see who still needs to pick. Mark attendance on the Coverage tab to fill in reliability.</p>
    <div class="scroll"><table class="tbl stack"><thead><tr><th>Name</th><th>Email</th><th>Usually available</th><th class="r">Upcoming</th><th class="r">Worked</th><th class="r">Late</th><th class="r">No-shows</th><th class="r">Drops</th></tr></thead><tbody>
    ${rows.map((u) => { const r = get(u.uid); return `<tr><td><span class="person">${avatar(u.uid, u.name)}<span class="pn">${h(u.name)}${S.people?.get(u.uid)?.name && S.people.get(u.uid).name !== u.name ? `<br><span class="muted sm">"${h(S.people.get(u.uid).name)}"</span>` : ""}</span></span>${isManager(u, S.settings) ? ' <span class="tag">Admin</span>' : ""}</td><td>${h(u.email)}</td><td class="sm">${h(availText(u))}</td>
      <td class="r">${r.up}${r.up === 0 ? ' <span class="badge">None</span>' : ""}</td><td class="r">${r.worked}</td><td class="r">${r.late}</td><td class="r">${r.noshow ? `<span class="badge">${r.noshow}</span>` : 0}</td><td class="r">${r.drops}</td></tr>`; }).join("")}</tbody></table></div>`;
}

// ------------------------------------------------------------ welcome + onboarding modal
function welcomeFlow() {
  return new Promise((res) => {
    const wrap = document.createElement("div"); wrap.className = "scrim welcome";
    wrap.innerHTML = `<div class="dialog wide" role="dialog" aria-modal="true" aria-labelledby="wl-t">${logo()}
      <h2 id="wl-t">Welcome to N42°, ${h(S.user.name.split(" ")[0])}!</h2>
      <p>This is where you'll pick shifts, trade with coworkers and get set up. First, are you new to the café?</p>
      <div class="choice"><button class="btn" data-w="new">I'm new to N42°</button><button class="btn ghost" data-w="existing">I'm already on staff</button></div>
      <p class="muted sm">Either way, we'll show you around next.</p></div>`;
    wrap.addEventListener("click", (e) => { const b = e.target.closest("[data-w]"); if (b) { wrap.remove(); res(b.dataset.w); } });
    document.body.appendChild(wrap); wireLogos(); wrap.querySelector("[data-w]").focus();
  });
}
// ---------- profile: display name + photo
function squarePhoto(file, size = 192) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const side = Math.min(img.width, img.height), c = document.createElement("canvas"); c.width = c.height = size;
      c.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", 0.82)); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("That file isn't a photo we can read.")); }; img.src = url;
  });
}
function openProfile(first = false) {
  return new Promise((done) => {
    const cur = S.people?.get(S.user.uid) || {};
    let photo = cur.photo || "";
    const wrap = document.createElement("div"); wrap.className = "scrim";
    wrap.innerHTML = `<form class="dialog prof-dlg" role="dialog" aria-modal="true" aria-labelledby="pf-t" novalidate>
      <h2 id="pf-t">${first ? "Make your staff profile" : "Your profile"}</h2>
      <p class="muted">${first ? "Your coworkers see this next to your name on every shift, so they know who they're working with." : "This is what coworkers see on the schedule."}</p>
      <div class="prof-row"><div class="prof-pic" id="pf-pic"></div>
        <div class="prof-actions"><label class="btn ghost sm">Choose a photo<input type="file" accept="image/*" id="pf-file" hidden></label>
          <button type="button" class="linkish" id="pf-clear">Remove photo</button><span class="muted sm">A clear photo of your face works best. No group shots.</span></div></div>
      <label class="field"><span>Display name</span><input name="name" maxlength="40" required value="${h(cur.name || S.user.name)}" placeholder="What coworkers call you"><small class="muted">Your real first name is best, like "Maya R." Managers still see your full school name.</small></label>
      <p class="error" id="pf-err" hidden></p>
      <div class="row end">${first ? `<button type="button" class="btn ghost" data-r="skip">Skip for now</button>` : `<button type="button" class="btn ghost" data-r="skip">Cancel</button>`}<button type="submit" class="btn">Save profile</button></div></form>`;
    const f = wrap.querySelector("form"), pic = wrap.querySelector("#pf-pic"), err = wrap.querySelector("#pf-err");
    const draw = () => { const n = f.name.value || S.user.name; pic.innerHTML = photo ? `<img class="av xl" src="${h(photo)}" alt="Your photo">` : `<span class="av xl" style="--av:${hueOf(S.user.uid)}">${h(initials(n))}</span>`; };
    const close = (v) => { wrap.remove(); done(v); };
    draw();
    f.name.addEventListener("input", () => { if (!photo) draw(); });
    wrap.querySelector("#pf-file").addEventListener("change", async (e) => { const file = e.target.files?.[0]; if (!file) return;
      try { photo = await squarePhoto(file); err.hidden = true; draw(); } catch (x) { err.textContent = x.message; err.hidden = false; } });
    wrap.querySelector("#pf-clear").addEventListener("click", () => { photo = ""; draw(); });
    wrap.addEventListener("click", (e) => { if (e.target === wrap || e.target.closest('[data-r="skip"]')) close(false); });
    f.addEventListener("submit", async (e) => { e.preventDefault(); const name = f.name.value.trim();
      if (!name) { err.textContent = "Add a display name."; err.hidden = false; return; }
      try { await S.store.saveMyProfile(S.user, { name, photo }); toast("Profile saved.", "success"); close(true); render(); }
      catch (x) { console.error(x); err.textContent = "Couldn't save. Try a smaller photo or check your connection."; err.hidden = false; } });
    document.body.appendChild(wrap); f.name.focus();
  });
}
// First-run flow runs ONCE per person, ever: welcome, profile, tour, then (new hires only) the checklist.
// Rules that keep it from repeating:
//  - it waits until the profile AND sign-offs have loaded; if either fails to load, it does nothing this visit
//  - every step is remembered both in the person's Firestore profile and on this device
//  - the checklist pop-up never appears for anyone approved, already submitted, returning staff, or admins
const seenKey = (k) => "n42." + k + "." + S.user.uid;
const seenHere = (k) => { try { return localStorage.getItem(seenKey(k)) === "1"; } catch { return false; } };
const markSeen = (k, patch) => { try { localStorage.setItem(seenKey(k), "1"); } catch {}
  if (patch) { Object.assign(S.profile, patch); S.store.saveProfile(S.user, patch).catch(() => {}); } };
async function firstRun() {
  if (S.firstRunDone) return; S.firstRunDone = true;
  await christmasCard();
  if (isMgr() && S.tab !== "manager") { const t = new Date(now()), sh = closed(ymd(t)) ? [] : shiftsOn(t);
    if (sh.some((x) => x.start <= now())) { S.tab = "manager"; S.mgr = "attendance"; S.attDay = ymd(t); S.drops = null; render(); scrollTo(0, 0);
      toast(sh.some((x) => shiftState(x) === "live") ? "A shift is on now. Take attendance here." : "Today's shift has ended. Mark attendance here."); } }
  for (let i = 0; i < 20 && !S.people; i++) await new Promise((r) => setTimeout(r, 150));
  const [p, so] = await Promise.all([S.profileReady, S.signoffsReady]);
  if (p === null || so === null) return; // couldn't load: never guess, or we'd repeat the welcome flow
  S.profile = { ...p, ...S.profile }; S.signoffs = so || {};
  const status = obStatus(S.profile, S.signoffs);
  const settled = isMgr() || ["approved", "submitted", "existing"].includes(status);
  const welcomed = S.profile.welcomeDone || seenHere("welcome") || settled;
  const toured = S.profile.tourDone || seenHere("tour") || tourSeen();
  if (!welcomed) {
    const kind = await welcomeFlow();
    const patch = { welcomeDone: true, staffType: kind };
    if (kind === "existing") patch.onboarding = { status: "existing", at: Date.now(), mailed: false };
    markSeen("welcome", patch);
    if (!S.people?.get(S.user.uid)) await openProfile(true);
    markSeen("tour", { tourDone: true });
    startTour(() => { if (kind === "new" && !["approved", "submitted"].includes(obStatus(S.profile, S.signoffs))) openChecklistModal(); else if (kind === "existing") toast("Thanks! Vivaan and Mr. Yono will confirm you're on staff.", "success"); });
    return;
  }
  if (!S.people?.get(S.user.uid) && !seenHere("profile")) { markSeen("profile"); await openProfile(true); }
  if (!toured) { markSeen("tour", { tourDone: true }); startTour(); return; }
  // Gentle checklist reminder: new hires who haven't submitted yet, once per device
  if (!settled && status === "none" && S.profile.staffType === "new" && !seenHere("checklist")) { markSeen("checklist"); openChecklistModal(); }
}
// Christmas card: pops up once per person per device on Dec 25-26 (preview any time with ?xmas in the link)
function christmasCard() {
  const d = new Date(), key = `n42.xmas${d.getFullYear()}.${S.user.uid}`;
  const preview = new URLSearchParams(location.search).has("xmas");
  if (!preview && (S.settings?.festiveOff || d.getMonth() !== 11 || ![25, 26].includes(d.getDate()))) return;
  try { if (!preview && localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch {}
  const name = pname(S.user.uid, S.user.name).split(" ")[0];
  return new Promise((done) => {
    const wrap = document.createElement("div"); wrap.className = "scrim";
    wrap.innerHTML = `<div class="dialog xmas-card" role="dialog" aria-modal="true" aria-labelledby="xm-t">
      <div class="xm-top"><img src="assets/n42-cafe-white.png" alt="" width="76" height="76"><span class="xm-k">Happy holidays from N42°</span>
        <h2 id="xm-t">Merry Christmas,<br>${h(name)}!</h2></div>
      <div class="xm-lights" aria-hidden="true">${"<i></i>".repeat(14)}</div>
      <div class="xm-body"><p>Whether you've worked a dozen shifts or you're just getting started, thank you for being part of the N42° team this semester. Every early morning, every after-school rush and every drink you made helped turn our school store into a place students actually look forward to.</p>
        <p>Enjoy the break, get some rest, and spend time with the people you love. We'll see you back behind the counter on <b>Monday, January 4</b>.</p>
        <p class="xm-sign">Happy holidays,<br><b>Vivaan Jain and Mr. Yono</b></p>
        <button class="btn block" data-x="close">Thanks, happy holidays!</button></div></div>`;
    const close = () => { wrap.remove(); done(); };
    wrap.addEventListener("click", (e) => { if (e.target === wrap || e.target.closest("[data-x]")) close(); });
    document.body.appendChild(wrap); wrap.querySelector("[data-x]").focus();
  });
}
function openChecklistModal() {
  const items = checklist(); if (!items.length) return;
  const wrap = document.createElement("div"); wrap.className = "scrim";
  const draw = () => {
    const done = S.profile.checklist || {}, n = items.filter((i) => done[i.id]).length;
    wrap.innerHTML = `<div class="dialog wide" role="dialog" aria-modal="true" aria-labelledby="cl-t"><h2 id="cl-t">Your new-hire checklist</h2>
      <div class="dlg-body"><p>Check off each step as you finish it. When everything's done, submit it and Vivaan and Mr. Yono will approve your onboarding. If anything's missing, they'll send it back.</p>
      <div class="meter"><span>${n} of ${items.length} done</span><span class="bar"><i style="width:${(n / items.length) * 100}%"></i></span></div>
      <ul class="checklist">${items.map((i) => `<li><label class="check"><input type="checkbox" data-mcheck="${h(i.id)}" ${done[i.id] ? "checked" : ""}><span>${h(i.label)}</span></label></li>`).join("")}</ul>
      <p class="muted sm">Need help? The UKG and calendar guides are on the Resources tab.</p></div>
      <div class="row end"><button class="btn ghost" data-m="later">Finish later</button><button class="btn" data-m="submit" ${n < items.length ? "disabled" : ""}>Submit for approval</button></div></div>`;
  };
  draw();
  wrap.addEventListener("change", async (e) => { const id = e.target.dataset.mcheck; if (!id) return;
    const cl = { ...(S.profile.checklist || {}) }; if (e.target.checked) cl[id] = true; else delete cl[id];
    S.profile.checklist = cl; draw(); try { await S.store.saveProfile(S.user, { checklist: cl }); } catch {} });
  wrap.addEventListener("click", async (e) => { const m = e.target.closest("[data-m]")?.dataset.m; if (!m) return;
    wrap.remove(); if (m === "submit") await submitOnboarding(); else { toast("Your checklist is saved on the Resources tab."); render(); } });
  document.body.appendChild(wrap);
}
async function submitOnboarding() {
  const items = checklist(), done = S.profile.checklist || {};
  if (items.some((i) => !done[i.id])) return toast("Finish every item before submitting.");
  const onboarding = { status: "submitted", at: Date.now(), mailed: false };
  S.profile.onboarding = onboarding; await S.store.saveProfile(S.user, { onboarding });
  toast("Submitted! Vivaan and Mr. Yono will review it.", "success"); render();
}

// ------------------------------------------------------------ install as an app
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function installCard() {
  if (isStandalone()) return "";
  return `<section class="calpanel install"><div><h2>Install the N42° app</h2><p>Put the portal on your home screen so it opens like an app, full screen, with the N42° icon.</p></div>
    <div class="calbtns"><button class="btn sm" data-act="install">Install app</button></div></section>`;
}
async function installApp() {
  if (S.installEvt) { S.installEvt.prompt(); const r = await S.installEvt.userChoice.catch(() => ({})); S.installEvt = null; if (r?.outcome === "accepted") toast("Installed! Find N42° on your home screen.", "success"); return; }
  await dialog("Install the N42° app", isIOS()
    ? `<ol class="steps"><li><b>Open this page in Safari.</b></li><li><b>Tap the Share button</b> (the square with an arrow).</li><li><b>Tap Add to Home Screen</b>, then <b>Add</b>.</li></ol>`
    : `<ol class="steps"><li><b>Open this page in Chrome or Edge.</b></li><li><b>Tap the menu</b> (⋮) or the install icon in the address bar.</li><li><b>Tap Install app</b> or <b>Add to Home screen</b>.</li></ol>`, { ok: "Got it", cancel: "" });
}
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); S.installEvt = e; });
try { if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {}); } catch {}

// ------------------------------------------------------------ opening / closing checklists
const shiftList = (s) => s.t.checklist === "opening" ? S.settings.openingChecklist || [] : s.t.checklist === "closing" ? S.settings.closingChecklist || [] : [];
function loadLogs(from, to) {
  const key = from + "|" + to; if (S.logsKey === key) return; S.logsKey = key;
  S.store.listShiftLogs(from, to).then((m) => { S.logs = m; if (!busyForm()) render(); }).catch(() => {});
}
function todayCard() {
  const today = ymd(now()), live = shiftsOn(parseDate(today)).filter((s) => !closed(s.date) && now() < new Date(s.end.getTime() + 3 * 36e5));
  const mineToday = live.filter(mine), show = mineToday.length ? mineToday.slice(0, 2) : isMgr() ? live.filter((s) => count(s)).slice(0, 1) : [];
  if (!show.length) return "";
  loadLogs(today, today);
  return show.map((s) => {
    const list = shiftList(s), log = S.logs.get(s.id) || {}, kind = s.t.checklist, notes = Object.values(log.notes || {}).sort((a, b) => a.at - b.at);
    const prev = shiftsOn(parseDate(today)).filter((x) => x.end <= s.start).map((x) => S.logs.get(x.id)).flatMap((l) => Object.values(l?.notes || {}));
    return `<section class="todaycard"><div class="check-head"><div><span class="sotm-k">${mine(s) ? "Your shift today" : "Today"}</span><h2>${h(s.t.label)} · ${fmtTime(s.t.start)} – ${fmtTime(s.t.end)}</h2></div>
      <button class="btn ghost sm" data-act="stock-report">Report low stock</button></div>
      ${prev.length ? `<div class="note"><strong>Notes from earlier today</strong><ul class="lowlist">${prev.map((n) => `<li>${h(n.text)} <span class="muted sm">· ${h(short(n.name))}</span></li>`).join("")}</ul></div>` : ""}
      ${list.length ? `<h3 class="mini-h">${kind === "opening" ? "Opening" : "Closing"} checklist · ${list.filter((i) => log[kind]?.[i.id]).length}/${list.length}</h3>
      <ul class="checklist">${list.map((i) => { const c = log[kind]?.[i.id]; return `<li class="${c ? "done" : ""}"><label class="check"><input type="checkbox" data-scheck="${h(i.id)}" data-kind="${kind}" data-slot="${s.id}" ${c ? "checked" : ""} ${mine(s) || isMgr() ? "" : "disabled"}><span>${h(i.label)}</span></label>${c ? `<span class="muted sm">${h(short(c.name))}</span>` : ""}</li>`; }).join("")}</ul>` : ""}
      <div class="handoff"><label class="field"><span>Note for the next crew</span><input id="note-${s.id}" maxlength="200" placeholder="Out of oat milk, card reader froze twice…"></label><button class="btn sm" data-act="shift-note" data-id="${s.id}">Save note</button></div>
      ${notes.length ? `<ul class="lowlist">${notes.map((n) => `<li>${h(n.text)} <span class="muted sm">· ${h(short(n.name))}</span></li>`).join("")}</ul>` : ""}</section>`;
  }).join("");
}

// ------------------------------------------------------------ low-stock board
async function reportStockFlow() {
  const open = (S.stock || await S.store.listStock().catch(() => [])).filter((k) => k.status !== "restocked");
  const fd = await dialog("Report low stock", `${open.length ? `<p class="muted sm">Already reported: ${open.map((k) => `<b>${h(k.item)}</b> (${k.status === "ordered" ? "ordered" : k.level})`).join(", ")}</p>` : ""}
    <label class="field"><span>What's running low?</span><input name="item" required maxlength="80" placeholder="12 oz cups"></label>
    <fieldset class="rate"><legend>How low</legend><div class="seg"><label><input type="radio" name="level" value="low" checked><span>Running low</span></label><label><input type="radio" name="level" value="out"><span>All out</span></label></div></fieldset>
    <label class="field"><span>Note (optional)</span><input name="note" maxlength="140" placeholder="One sleeve left"></label>`, { ok: "Report it", form: true, wide: true });
  if (!fd) return;
  await S.store.reportStock({ item: String(fd.get("item")).trim(), level: fd.get("level"), note: String(fd.get("note") || "").trim() }, S.user);
  S.stock = null; toast("Reported. Managers will see it on the stock board.", "success"); render();
}
function stockView() {
  const all = need("stock", () => S.store.listStock());
  if (S.stock === undefined) return `<p class="muted">Loading…</p>`;
  const col = (st, title, next, nextLabel) => { const list = all.filter((k) => k.status === st && (st !== "restocked" || now() - (k.restockedAt || k.at) < 21 * 864e5));
    return `<section class="kcol"><h2 class="sub-h">${title} <span class="muted">${list.length}</span></h2>${list.map((k) => `<article class="kcard ${k.level === "out" && st === "reported" ? "out" : ""}">
      <strong>${h(k.item)}</strong>${st === "reported" ? `<span class="tag ${k.level === "out" ? "warn" : ""}">${k.level === "out" ? "All out" : "Running low"}</span>` : ""}
      ${k.note ? `<p>${h(k.note)}</p>` : ""}<span class="muted sm">${h(short(k.byName || ""))} · ${h(niceDay(new Date(k.at)))}${k.orderedBy && st !== "reported" ? ` · ordered by ${h(short(k.orderedBy))}` : ""}</span>
      ${next ? `<button class="btn ${st === "reported" ? "" : "ghost"} sm block" data-act="stock-move" data-v="${h(k.id)}" data-to="${next}">${nextLabel}</button>` : ""}</article>`).join("") || '<p class="muted sm">Nothing here.</p>'}</section>`; };
  return `<div class="row gap"><p class="lede" style="margin:0">Staff report low items from their shift card and from shift feedback. Move them along as you order and restock.</p><span class="spacer"></span><button class="btn sm" data-act="stock-report">Report an item</button></div>
    <div class="kboard">${col("reported", "Reported", "ordered", "Mark ordered")}${col("ordered", "Ordered", "restocked", "Mark restocked")}${col("restocked", "Restocked (last 3 weeks)")}</div>`;
}

// ------------------------------------------------------------ sales (manual, Square CSV, or Square sync)
const money = (n) => "$" + Number(n || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const partTotal = (d, k) => (d.before?.[k] || 0) + (d.after?.[k] || 0) + (d.day?.[k] || 0);
function loadSales(from, to) {
  const key = from + "|" + to; if (S.salesLoaded === key && S.sales) return S.sales;
  S.salesLoaded = key; S.sales = undefined;
  S.store.listSales(from, to).then((v) => { S.sales = v; render(); }).catch(() => { S.sales = []; render(); });
  return [];
}
function staffingSuggestions(sales) {
  const per = Number(S.settings.txnsPerStaff) || 25, out = {};
  for (const t of S.settings.templates) for (const d of DAYS5) {
    const part = t.start < "12:00" ? "before" : "after";
    const vals = sales.filter((x) => parseDate(x.date).getDay() === d && x[part]?.txns).map((x) => x[part].txns);
    out[t.id + d] = vals.length ? { avg: vals.reduce((a, b) => a + b, 0) / vals.length, n: vals.length, sug: Math.min(6, Math.max(2, Math.ceil(vals.reduce((a, b) => a + b, 0) / vals.length / per))) } : null;
  }
  return out;
}
function salesView() {
  const to = ymd(now()), f = new Date(now()); f.setDate(f.getDate() - 70);
  const sales = loadSales(ymd(f), to);
  if (S.sales === undefined) return `<p class="muted">Loading sales…</p>`;
  const recent = sales.slice(-20).reverse(), sug = staffingSuggestions(sales);
  const tot = sales.reduce((a, d) => a + partTotal(d, "sales"), 0), tx = sales.reduce((a, d) => a + partTotal(d, "txns"), 0);
  return `<div class="stats"><div class="stat"><b>${money(tot)}</b><span>Sales, last 10 weeks</span></div><div class="stat"><b>${tx.toLocaleString()}</b><span>Transactions</span></div>
      <div class="stat"><b>${tx ? money(tot / tx) : "–"}</b><span>Average ticket</span></div><div class="stat"><b>${sales.length}</b><span>Days recorded</span></div></div>
    <section class="calpanel"><div><h2>Square</h2><p>${S.store.mode === "live" ? "The email robot can pull each day's Square sales automatically (README, Part 5). You can also import a Square export or type numbers in below." : "Demo data shown. Live, the email robot pulls daily Square sales automatically, or you can import a Square CSV export."}</p></div>
      <div class="calbtns"><label class="btn ghost sm filebtn">Import Square CSV<input type="file" id="sales-csv" accept=".csv,text/csv" hidden></label></div></section>
    <h2 class="sub-h">Enter a day</h2>
    <form id="sales-form" class="grid4" onsubmit="return false">
      <label class="field"><span>Date</span><input type="date" name="date" value="${to}" required></label>
      <label class="field"><span>Shift</span><select name="part"><option value="before">Before School</option><option value="after">After School</option><option value="day">Whole day</option></select></label>
      <label class="field"><span>Sales ($)</span><input type="number" name="sales" step="0.01" min="0" required placeholder="182.50"></label>
      <label class="field"><span>Transactions</span><input type="number" name="txns" min="0" required placeholder="54"></label>
      <label class="field"><span>Customers (optional)</span><input type="number" name="customers" min="0"></label>
      <div class="field"><span>&nbsp;</span><button type="button" class="btn sm" data-act="sales-save">Save</button></div></form>
    <h2 class="sub-h">Suggested staffing</h2>
    <p class="lede">Based on average transactions per shift over the last 10 weeks, at ${h(S.settings.txnsPerStaff || 25)} transactions per person (change in Settings). Current spots in parentheses.</p>
    <div class="scroll"><table class="tbl sug"><thead><tr><th>Shift</th>${DAYS5.map((d) => `<th class="r">${DAY[d]}</th>`).join("")}</tr></thead><tbody>
      ${S.settings.templates.map((t) => `<tr><td class="nw"><b>${h(t.label)}</b></td>${DAYS5.map((d) => { const x = sug[t.id + d];
        return `<td class="r">${x ? `<b class="${x.sug > t.capacity ? "red" : ""}">${x.sug}</b> <span class="muted sm">(${t.capacity})</span><br><span class="muted sm">${Math.round(x.avg)} txns avg</span>` : '<span class="muted">–</span>'}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>
    <h2 class="sub-h">Recent days</h2>
    <div class="scroll"><table class="tbl stack"><thead><tr><th>Date</th><th class="r">Before School</th><th class="r">After School</th><th class="r">Total</th><th class="r">Transactions</th><th>Source</th></tr></thead><tbody>
      ${recent.map((d) => `<tr><td class="nw">${h(niceDay(parseDate(d.date)))}</td><td class="r">${d.before ? money(d.before.sales) + ` <span class="muted sm">${d.before.txns}</span>` : "–"}</td>
        <td class="r">${d.after ? money(d.after.sales) + ` <span class="muted sm">${d.after.txns}</span>` : "–"}</td><td class="r"><b>${money(partTotal(d, "sales"))}</b></td><td class="r">${partTotal(d, "txns")}</td><td class="sm">${h(d.source || d.updatedBy || "")}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">No sales yet.</td></tr>'}</tbody></table></div>`;
}
async function saveSalesEntry() {
  const f = document.getElementById("sales-form"); if (!f.reportValidity()) return;
  const fd = new FormData(f), data = { sales: Number(fd.get("sales")), txns: Number(fd.get("txns")) };
  if (fd.get("customers")) data.customers = Number(fd.get("customers"));
  await S.store.saveSales(String(fd.get("date")), String(fd.get("part")), { ...data, source: "manual" }, S.user);
  S.sales = null; S.salesLoaded = ""; toast("Saved.", "success"); render();
}
async function importSalesCSV(file) {
  const text = await file.text(), rows = parseCSV(text); if (rows.length < 2) return toast("That file looks empty.");
  const head = rows[0].map((x) => x.toLowerCase().trim()), find = (...names) => head.findIndex((c) => names.some((n) => c === n)) ;
  const iDate = find("date"), iTime = find("time"), iAmt = [find("gross sales"), find("total collected"), find("net sales"), find("amount"), find("total")].find((i) => i >= 0);
  if (iDate < 0 || iAmt === undefined) return toast("Couldn't find Date and Gross Sales columns. Export Transactions from Square Dashboard as CSV.");
  const days = {};
  for (const r of rows.slice(1)) {
    if (!r[iDate]) continue; const d = new Date(r[iDate]); if (isNaN(d)) continue;
    const date = ymd(d), hr = iTime >= 0 ? parseInt(String(r[iTime]).split(":")[0], 10) + (/pm/i.test(r[iTime]) && !/^12/.test(r[iTime]) ? 12 : 0) : 8;
    const part = hr < 12 ? "before" : "after", amt = Number(String(r[iAmt]).replace(/[$,\s]/g, "").replace(/^\((.*)\)$/, "-$1")) || 0;
    days[date] = days[date] || {}; const p = days[date][part] || (days[date][part] = { sales: 0, txns: 0, source: "square-csv" });
    p.sales = +(p.sales + amt).toFixed(2); p.txns += 1;
  }
  const dates = Object.keys(days); if (!dates.length) return toast("No sales rows found in that file.");
  for (const date of dates) for (const part of Object.keys(days[date])) await S.store.saveSales(date, part, days[date][part], S.user);
  S.sales = null; S.salesLoaded = ""; toast(`Imported ${dates.length} day${dates.length === 1 ? "" : "s"} from Square.`, "success"); render();
}
function parseCSV(t) {
  const out = []; let row = [], cur = "", q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(cur); cur = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cur); out.push(row); row = []; cur = ""; } else cur += c; }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out.filter((r) => r.some((x) => x.trim()));
}

// ------------------------------------------------------------ SBE binder
const binder = makeBinder({ S, h, money: (n) => money(n), render: () => render(), toast: (m, t) => toast(m, t), logo: (c) => logo(c), store: () => S.store, report: () => buildReport("year") });

// ------------------------------------------------------------ SBE report
function reportRangeDates(k = S.reportRange) {
  const n = now(), y = n.getFullYear(), m = n.getMonth();
  if (k === "last") return [new Date(y, m - 1, 1), new Date(y, m, 0)];
  if (k === "year") return [new Date(m >= 7 ? y : y - 1, 7, 1), n];
  return [new Date(y, m, 1), n];
}
async function buildReport(k) {
  const [f, t] = reportRangeDates(k), from = ymd(f), to = ymd(t);
  const [slots, logs, sales, users, sig, drops, trades, surveys, stock] = await Promise.all([
    S.store.listSlots(from, to), S.store.listShiftLogs(from, to), S.store.listSales(from, to), S.store.listUsers(), S.store.listSignoffs(),
    S.store.listDrops().catch(() => []), S.store.listTrades().catch(() => []), S.store.listSurveys().catch(() => []), S.store.listStock().catch(() => [])]);
  const inR = (d) => d >= from && d <= to;
  let shifts = 0, spots = 0, filled = 0, hours = 0, present = 0, late = 0, absent = 0, marked = 0, ckDone = 0, ckAll = 0;
  const staff = new Set(), byWeek = {}, wk = (d) => ymd(mondayOf(parseDate(d)));
  for (let d = new Date(f); d <= t; d.setDate(d.getDate() + 1)) {
    const date = ymd(d), dow = d.getDay(); if (!dow || dow === 6 || closed(date)) continue;
    for (const tp of S.settings.templates) { if (!tp.days.map(Number).includes(dow)) continue;
      const doc = slots.get(date + "_" + tp.id) || {}, s = mk(date, tp, doc); if (s.start > now()) continue;
      shifts++; spots += s.capacity; const mem = Object.keys(s.members); filled += Math.min(mem.length, s.capacity);
      const len = minutes(tp.start, tp.end) / 60, W = byWeek[wk(date)] || (byWeek[wk(date)] = { hours: 0, sales: 0 });
      for (const u of mem) { staff.add(u); const a = s.attendance[u]; if (a) marked++; if (a === "absent") absent++; else { hours += len; W.hours += len; if (a === "late") late++; if (a === "present") present++; } }
      const list = shiftList(s); if (list.length && mem.length) { ckAll += list.length; const lg = logs.get(s.id) || {}; ckDone += list.filter((i) => lg[tp.checklist]?.[i.id]).length; }
    } }
  const totSales = sales.reduce((a, d) => a + partTotal(d, "sales"), 0), totTx = sales.reduce((a, d) => a + partTotal(d, "txns"), 0), totCust = sales.reduce((a, d) => a + partTotal(d, "customers"), 0);
  for (const d of sales) { const W = byWeek[wk(d.date)] || (byWeek[wk(d.date)] = { hours: 0, sales: 0 }); W.sales += partTotal(d, "sales"); }
  const busiest = (() => { const b = {}; for (const d of sales) for (const p of ["before", "after"]) if (d[p]) { const k = DAYL[parseDate(d.date).getDay()] + " " + (p === "before" ? "mornings" : "afternoons"); b[k] = (b[k] || []); b[k].push(d[p].txns); }
    const e = Object.entries(b).map(([k, v]) => [k, v.reduce((a, x) => a + x, 0) / v.length]).sort((a, b) => b[1] - a[1]); return e[0] ? `${e[0][0]} (${Math.round(e[0][1])} transactions on average)` : "–"; })();
  const sv = surveys.filter((x) => inR(x.date)), avg = (k) => sv.length ? sv.reduce((a, x) => a + Number(x[k] || 0), 0) / sv.length : null;
  const dr = drops.filter((x) => inR(x.date)), tr = trades.filter((x) => x.status === "accepted" && inR(x.fromDate));
  const st = stock.filter((x) => inR(x.date)), restocked = st.filter((x) => x.restockedAt), daysToRestock = restocked.length ? restocked.reduce((a, x) => a + (x.restockedAt - x.at) / 864e5, 0) / restocked.length : null;
  const approvedN = users.filter((u) => approved(sig[u.uid])).length;
  const pct = (a, b) => b ? Math.round((a / b) * 100) + "%" : "–";
  const R = { from, to, label: `${niceDay(f)} – ${niceDay(t)}, ${t.getFullYear()}`, shifts, spots, filled, coverage: pct(filled, spots), staff: staff.size, hours: Math.round(hours * 10) / 10,
    attendance: pct(marked - absent, marked), late, absent, marked, drops: dr.filter((x) => x.type === "drop").length, covers: dr.filter((x) => x.type === "cover").length, trades: tr.length,
    onboarding: pct(approvedN, users.length), approvedN, users: users.length, checklists: pct(ckDone, ckAll),
    sales: totSales, txns: totTx, ticket: totTx ? totSales / totTx : 0, customers: totCust, perHour: hours ? totSales / hours : 0, busiest, days: sales.length,
    responses: sv.length, overall: avg("overall"), team: avg("team"), stocked: pct(sv.filter((x) => x.stocked === "yes").length, sv.length),
    ideas: sv.filter((x) => x.ideas).slice(0, 5).map((x) => x.ideas), stockReports: st.length, daysToRestock,
    stockItems: Object.entries(st.reduce((a, x) => { const n = String(x.item || "").trim(); if (n) a[n] = (a[n] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n]) => n),
    weeks: Object.entries(byWeek).sort(([a], [b]) => a.localeCompare(b)) };
  R.rows = [["Metric", "Value"], ["Period", R.label], ["Shifts run", shifts], ["Staff positions filled", `${filled} of ${spots} (${R.coverage})`], ["Student staff who worked", R.staff],
    ["Student hours worked", R.hours], ["Attendance rate (marked shifts)", R.attendance], ["Late arrivals", late], ["No-shows", absent], ["Drops", R.drops], ["Cover requests", R.covers], ["Trades", R.trades],
    ["Onboarding approved", `${approvedN} of ${users.length} (${R.onboarding})`], ["Opening/closing checklist completion", R.checklists], ["Sales", money(totSales)], ["Transactions", totTx],
    ["Average ticket", money(R.ticket)], ["Sales per student hour", money(R.perHour)], ["Busiest shift", busiest], ["Feedback responses", sv.length],
    ["Average shift rating (1-5)", R.overall?.toFixed(2) ?? "–"], ["Average crew rating (1-5)", R.team?.toFixed(2) ?? "–"], ["Shifts fully stocked", R.stocked], ["Low-stock reports", st.length],
    ["Average days to restock", daysToRestock?.toFixed(1) ?? "–"]];
  return R;
}
function reportView() {
  if (!S.reportData) { if (S.reportData !== false) { S.reportData = false; buildReport().then((r) => { S.reportData = r; render(); }).catch((e) => { console.error(e); S.reportData = null; toast("Couldn't build the report."); }); } return `<p class="muted">Building your report…</p>`; }
  const R = S.reportData, maxS = Math.max(1, ...R.weeks.map(([, w]) => w.sales)), maxH = Math.max(1, ...R.weeks.map(([, w]) => w.hours));
  const summary = `From ${R.label}, N42° Café & Shop ran ${R.shifts} shifts staffed by ${R.staff} student employees, who worked ${R.hours} hours and filled ${R.filled} of ${R.spots} positions (${R.coverage} coverage). `
    + (R.marked ? `Attendance was ${R.attendance} across marked shifts, with ${R.absent} no-show${R.absent === 1 ? "" : "s"} and ${R.late} late arrival${R.late === 1 ? "" : "s"}. ` : "")
    + (R.txns ? `The café recorded ${money(R.sales)} in sales across ${R.txns.toLocaleString()} transactions (average ticket ${money(R.ticket)}), or ${money(R.perHour)} per student hour. Busiest: ${R.busiest}. ` : "")
    + `${R.approvedN} of ${R.users} staff have completed approved onboarding${R.checklists !== "–" ? `, and crews completed ${R.checklists} of opening and closing checklist steps` : ""}. `
    + (R.responses ? `Staff submitted ${R.responses} post-shift surveys, rating shifts ${R.overall.toFixed(1)}/5 and their crews ${R.team.toFixed(1)}/5; ${R.stocked} of shifts were fully stocked. ` : "")
    + `Staff handled ${R.trades} trade${R.trades === 1 ? "" : "s"} and ${R.covers} cover request${R.covers === 1 ? "" : "s"} through the portal.`;
  const blk = (title, rows) => `<section class="rblock"><h3 class="mini-h">${title}</h3><dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl></section>`;
  return `<div class="row gap no-print">${[["this", "This month"], ["last", "Last month"], ["year", "School year to date"]].map(([k, l]) => `<button class="btn ${S.reportRange === k ? "" : "ghost"} sm" data-act="report-range" data-v="${k}">${l}</button>`).join("")}
      <span class="spacer"></span><button class="btn ghost sm" data-act="report-copy">Copy summary</button><button class="btn ghost sm" data-act="report-csv">Export CSV</button><button class="btn sm" data-act="report-print">Print / save PDF</button></div>
    <article class="report"><header class="rhead">${logo()}<div><h2>School-Based Enterprise operations report</h2><p>N42° Café &amp; Shop · Operated by Anchor Bay DECA · ${h(R.label)}</p></div></header>
      <div class="stats"><div class="stat"><b>${R.hours}</b><span>Student hours worked</span></div><div class="stat"><b>${R.coverage}</b><span>Shift coverage</span></div>
        <div class="stat"><b>${money(R.sales)}</b><span>Sales</span></div><div class="stat"><b>${R.attendance}</b><span>Attendance</span></div></div>
      <p id="report-summary" class="rsum">${h(summary)}</p>
      ${R.weeks.length ? `<h3 class="mini-h">By week</h3><div class="wkchart">${R.weeks.map(([k, w]) => `<div class="wkrow"><span class="nw">Week of ${h(fmtDay(parseDate(k)))}</span>
        <span class="wkbars"><i class="bs" style="width:${(w.sales / maxS) * 100}%"></i><i class="bh" style="width:${(w.hours / maxH) * 100}%"></i></span><span class="nw sm">${money(w.sales)} · ${Math.round(w.hours * 10) / 10} hrs</span></div>`).join("")}
        <p class="legend"><i class="lg-mine"></i>Sales <i class="lg-hours"></i>Student hours</p></div>` : ""}
      <div class="rgrid">
        ${blk("Staffing", [["Shifts run", R.shifts], ["Positions filled", `${R.filled} of ${R.spots}`], ["Student staff", R.staff], ["Hours worked", R.hours], ["Late / no-shows", `${R.late} / ${R.absent}`], ["Drops · covers · trades", `${R.drops} · ${R.covers} · ${R.trades}`]])}
        ${blk("Sales and customers", [["Sales", money(R.sales)], ["Transactions", R.txns.toLocaleString()], ["Average ticket", money(R.ticket)], ["Sales per student hour", money(R.perHour)], ["Days with sales data", R.days], ["Busiest", h(R.busiest)]])}
        ${blk("Training and operations", [["Onboarding approved", `${R.approvedN} of ${R.users}`], ["Checklist completion", R.checklists], ["Low-stock reports", R.stockReports], ["Days to restock", R.daysToRestock?.toFixed(1) ?? "–"]])}
        ${blk("Employee feedback", [["Survey responses", R.responses], ["Shift rating", R.overall ? R.overall.toFixed(1) + " / 5" : "–"], ["Crew rating", R.team ? R.team.toFixed(1) + " / 5" : "–"], ["Fully stocked", R.stocked]])}
      </div>
      ${R.ideas.length ? `<h3 class="mini-h">Ideas from staff</h3><ul class="lowlist">${R.ideas.map((x) => `<li>${h(x)}</li>`).join("")}</ul>` : ""}
      <p class="muted sm">Generated by the N42° Staff Portal on ${h(niceDay(now()))}. Hours count scheduled shift length for staff not marked as no-shows.</p></article>`;
}

// ------------------------------------------------------------ render
// ---------- holiday theme: on automatically Dec 1 – Jan 6 (managers can switch it off in Settings)
const isFestive = () => { const d = new Date(), m = d.getMonth(); return !S.settings?.festiveOff && (m === 11 || (m === 0 && d.getDate() <= 6)); };
function festiveFx() {
  const on = isFestive(); document.documentElement.classList.toggle("festive", on);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let c = document.getElementById("snow");
  if (!on || reduce) { c?.remove(); return; }
  if (c) return;
  c = Object.assign(document.createElement("canvas"), { id: "snow", ariaHidden: "true" }); document.body.appendChild(c);
  const g = c.getContext("2d"); let W, H, flakes;
  const size = () => { W = c.width = innerWidth * devicePixelRatio; H = c.height = innerHeight * devicePixelRatio;
    flakes = Array.from({ length: Math.min(70, Math.round(innerWidth / 18)) }, () => ({ x: Math.random() * W, y: Math.random() * H, r: (1 + Math.random() * 2.4) * devicePixelRatio, s: (.3 + Math.random() * .8) * devicePixelRatio, w: Math.random() * 6.28 })); };
  size(); addEventListener("resize", size);
  const tick = () => { if (!document.getElementById("snow")) return;
    if (!document.hidden) { g.clearRect(0, 0, W, H); g.fillStyle = "rgba(255,255,255,.9)";
      for (const f of flakes) { f.y += f.s; f.w += .01; f.x += Math.sin(f.w) * .4 * devicePixelRatio; if (f.y > H) { f.y = -5; f.x = Math.random() * W; }
        g.beginPath(); g.arc(f.x, f.y, f.r, 0, 6.283); g.fill(); } }
    requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
function breakNote() {
  if (!isFestive()) return "";
  const today = ymd(now()), dates = (S.settings.closedDates || []).filter((d) => d >= today && /break/i.test(closedWhy(d))).sort();
  if (!dates.length) return `<span class="holiday-chip">Happy holidays from N42°</span>`;
  const step = (d, n) => { const x = new Date(d + "T12:00"); do { x.setDate(x.getDate() + n); } while (x.getDay() === 0 || x.getDay() === 6 || closed(ymd(x))); return x; };
  const fmt = (x) => x.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const last = step(dates[0], -1), back = step(dates.at(-1), 1);
  if (today > ymd(last)) return `<span class="holiday-chip"><span>On winter break · Back <b>${fmt(back)}</b></span></span>`;
  return `<span class="holiday-chip"><span>Last shift before break: <b>${fmt(last)}</b> · Back <b>${fmt(back)}</b></span></span>`;
}
function render() {
  festiveFx();
  if (!S.store) { $app.innerHTML = `<div class="loading">${logo()}</div>`; return wireLogos(); }
  if (!S.user) { $app.innerHTML = signInView(); wireLogos(); return mountGsi(); }
  if (!S.settings?.templates) { $app.innerHTML = `<div class="loading">${logo()}</div>`; return wireLogos(); }
  if (S.tab === "manager" && !isMgr()) S.tab = "schedule";
  if (!windowOffsets().includes(S.week)) S.week = 0;
  if (!S.weekInit) { S.weekInit = true; const o = windowOffsets(); // nothing left to pick this week: open on the next week that has shifts
    if (S.week === 0 && o[1] != null && !weekDays(0).some((d) => !closed(ymd(d)) && shiftsOn(d).some((x) => x.start > now()))) S.week = o[1]; }
  if (!S.month) S.month = { y: now().getFullYear(), m: now().getMonth() };
  const main = S.survey ? surveyView() : { schedule: scheduleView, calendar: calendarView, my: myView, resources: resourcesView, manager: managerView }[S.tab]();
  const y = scrollY; $app.innerHTML = `${demoBar()}${header()}${bannerView()}<main>${main}</main>${footer()}`; scrollTo(0, y);
  wireLogos();
}
function wireLogos() {
  document.querySelectorAll("img[data-logo]").forEach((img) => {
    const fail = () => { LOGO_OK = false; img.closest(".logo")?.classList.add("no-img"); };
    const ok = () => { LOGO_OK = true; img.closest(".logo")?.classList.add("has-img"); };
    if (img.complete) (img.naturalWidth ? ok : fail)(); else { img.addEventListener("error", fail, { once: true }); img.addEventListener("load", ok, { once: true }); }
  });
}
const busyForm = () => S.survey || (S.tab === "manager" && ["shifts", "checklists", "settings", "mres", "sales", "report", "binder"].includes(S.mgr)) || (S.tab === "resources" && S.res) || !!document.querySelector(".scrim, .tour");
function subscribeSlots() {
  const n = windowOffsets().slice(-1)[0] + 1, f = mondayOf(now()); f.setDate(f.getDate() - 21);
  const firstOfMonth = new Date(now().getFullYear(), now().getMonth() - 1, 1), from = ymd(f < firstOfMonth ? f : firstOfMonth);
  const end = weekStart(n - 1); end.setDate(end.getDate() + 4);
  const key = from + "|" + ymd(end); if (key === S.rangeKey) return;
  S.rangeKey = key; S.unsub?.();
  S.unsub = S.store.watchSlots(from, ymd(end), (m) => { S.slots = m; if (!busyForm()) render(); autoSyncGoogle(); });
}
let syncTimer;
function autoSyncGoogle() {
  if (!googleConnected()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncGoogle(myUpcoming(), portalUrl()).then((n) => { S.gcalMsg = `Google Calendar is up to date (${n} shift${n === 1 ? "" : "s"}).`; }).catch(() => {}), 1200);
}

// ------------------------------------------------------------ tour
function startTour(after) {
  try { localStorage.setItem("n42.tour." + S.user.uid, "1"); } catch {}
  S.tab = "schedule"; S.survey = null; S.res = null; render();
  const steps = [
    { title: "Welcome to the N42° staff portal", body: "Here's a quick tour of where everything is. It takes 30 seconds." },
    { sel: ".who-me", title: "Your profile", body: "Tap your picture to change your photo or display name. Coworkers see it on every shift." },
    { sel: ".weeks", title: "Pick a week", body: "Switch between this week and up to " + S.settings.windowWeeks + " weeks ahead. Red numbers are open spots." },
    { sel: [".shift:has([data-act=claim])", ".shift:has([data-act=take])", ".shift"], title: "Grab a shift", body: "Tap <b>Pick up</b> to claim a spot. You'll get a confirmation email, plus reminders 48 and 24 hours before." },
    { sel: ".next-chip", title: "Your next shift", body: "Your next shift always shows up here." },
    { sel: '.tabs [data-v="calendar"]', title: "Calendar", body: "See your whole month, including days the café is closed." },
    { sel: '.tabs [data-v="my"]', title: "My shifts", body: "Trade with a coworker, set your usual availability, add shifts to Google or Apple Calendar, and drop a shift (72+ hours ahead, with an email or text to a manager)." },
    { sel: ".sched-bar", title: "Filter and auto-pick", body: "Show only open spots or just your shifts. Set your availability once, then pick every matching shift in one tap." },
    { sel: '.tabs [data-v="resources"]', title: "Resources", body: "Your new-hire checklist and onboarding guides, like setting up UKG for clocking in." },
    ...(isMgr() ? [{ sel: '.tabs [data-v="manager"]', title: "Admin tools", body: "Coverage, add or remove anyone, attendance, feedback, Staff of the Month, onboarding sign-offs, shift times and settings." }] : []),
    { sel: "[data-act=tour]", title: "Replay anytime", body: "Tap <b>Help</b> to see this tour again." },
  ];
  runTour(steps, { onDone: () => {
    try { localStorage.setItem("n42.tour." + S.user.uid, "1"); } catch {}
    if (!S.profile.tourDone) { S.profile.tourDone = true; S.store.saveProfile(S.user, { tourDone: true }).catch(() => {}); }
    if (typeof after === "function") after();
  } });
}
const tourSeen = () => { try { return localStorage.getItem("n42.tour." + S.user.uid) === "1"; } catch { return true; } };

// ------------------------------------------------------------ actions
const findShift = (id) => slotShifts((x) => x.id === id)[0] || (() => { const [date, ...rest] = id.split("_"); const t = tpl(rest.join("_")); return t ? mk(date, t) : null; })();
function emailForm(s, type) {
  const rec = S.settings.dropRecipients || [];
  const inside = type === "cover";
  return `<p>${h(s.t.label)}, ${niceDay(s.day)} at ${fmtTime(s.t.start)}.</p>
    ${inside ? `<div class="callout">You're inside the ${h(S.settings.dropCutoffHours)}-hour window, so you can't drop this shift. We'll post it for coworkers to cover. <b>You're still responsible for it until someone takes it.</b></div>`
      : `<div class="callout">Dropping requires at least ${h(S.settings.dropCutoffHours)} hours' notice <b>and</b> an email to a manager. This email is required.</div>`}
    <fieldset class="rate"><legend>Who you're contacting</legend><div class="seg">${rec.map((r, i) => `<label><input type="radio" name="to" value="${i}" ${i === 0 ? "checked" : ""} required><span>${h(r.name)}</span></label>`).join("")}</div></fieldset>
    ${rec.some((r) => r.phone) ? `<fieldset class="rate"><legend>How</legend><div class="seg"><label><input type="radio" name="how" value="email" checked><span>Email</span></label><label><input type="radio" name="how" value="text"><span>Text message</span></label></div></fieldset>` : ""}
    <label class="field"><span>Your message (why you need ${inside ? "cover" : "to drop"})</span><textarea name="message" rows="4" required minlength="20" maxlength="1000" placeholder="Hi, I can't make this shift because…"></textarea><small>At least 20 characters. Emails copy you; texts open in your Messages app, ready to send.</small></label>`;
}
async function emailFlow(s, type) {
  const fd = await dialog(type === "cover" ? "Request cover" : "Drop this shift?", emailForm(s, type), { ok: type === "cover" ? "Send and request cover" : "Send email and drop", cancel: "Keep shift", form: true, wide: true });
  if (!fd) return null;
  const r = (S.settings.dropRecipients || [])[Number(fd.get("to"))] || {};
  const how = fd.get("how") === "text" ? "text" : "email";
  if (how === "text" && !r.phone) { toast(`${r.name} doesn't have a phone number set up. Use email instead.`); return null; }
  return { to: r.email || "", toName: r.name || "", phone: how === "text" ? r.phone : "", method: how, message: String(fd.get("message")).trim() };
}
async function afterEmail(entry) {
  if (entry.method === "text") {
    const body = `${entry.type === "cover" ? "Cover request" : "Dropping my shift"}: ${entry.label}, ${niceDay(parseDate(entry.date))}. ${entry.message} (${S.user.name})`;
    const href = `sms:${entry.phone.replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(body)}`;
    await dialog("Send your text to finish", `<p>This step is required. Your text to ${h(entry.toName)} is ready. Tap below and hit send.</p>
      <p class="row gap"><a class="btn" href="${href}">Open Messages</a></p><p class="muted sm">On a computer? Text ${h(entry.phone)} from your phone with your message.</p>`, { ok: "I sent it", cancel: "" });
    return;
  }
  if (S.robotOk || !entry.to) return;
  const subject = `${entry.type === "cover" ? "Cover request" : "Shift drop"}: ${S.user.name}, ${entry.label} ${entry.date}`;
  const href = `mailto:${encodeURIComponent(entry.to)}?cc=${encodeURIComponent(S.user.email)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(entry.message)}`;
  await dialog("One more step: send your email", `<p>The automatic email system isn't running yet, so send this one yourself. Your message is already filled in.</p>
    <p class="row gap"><a class="btn" href="${href}" target="_blank" rel="noopener">Open email to ${h(entry.toName)}</a></p><p class="muted sm">To: ${h(entry.to)}</p>`, { ok: "Done", cancel: "" });
}

async function act(a, el) {
  try {
    switch (a) {
      case "tab": S.tab = el.dataset.v; S.draft = null; S.res = null; S.survey = null; if (S.tab === "manager") { S.drops = null; S.surveys = null; S.tradesAll = null; S.allSignoffs = null; } render(); scrollTo(0, 0); break;
      case "mgr": S.mgr = el.dataset.v; S.draft = null; if (S.mgr === "attendance") S.drops = null; if (S.mgr === "admins") S.users = null; if (["staff", "coverage", "onboard"].includes(S.mgr)) { S.users = null; S.drops = null; S.tradesAll = null; S.allSignoffs = null; } if (["surveys", "staff"].includes(S.mgr)) S.surveys = null; if (S.mgr === "stock") S.stock = null; if (S.mgr === "sales") S.sales = null; if (S.mgr === "report") S.reportData = null; if (S.mgr === "binder") binder.reset(); render(); break;
      case "week": S.week = Number(el.dataset.v); render(); break;
      case "month": { const m = S.month.m + Number(el.dataset.v); S.month = { y: S.month.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 }; render(); break; }
      case "goto-day": S.week = Math.max(0, weekIndexOf(el.dataset.v)); S.tab = "schedule"; render(); scrollTo(0, 0); break;
      case "toggle-open": S.showOpen = el.checked; render(); break;
      case "signin": case "show-link": S.authError = ""; S.showLink = true; render(); setTimeout(() => document.querySelector("#link-form input")?.focus(), 0); break;
      case "copy-portal": { const url = location.origin + location.pathname; try { await navigator.clipboard.writeText(url); toast("Link copied. Paste it into Safari or Chrome.", "success"); } catch { prompt("Copy this link and open it in Safari or Chrome:", url); } break; }
      case "signout": disconnectGoogle(); await S.store.signOut(); break;
      case "tour": startTour(); break;
      case "sched-filter": S.schedFilter = el.dataset.v; render(); break;
      case "toggle-past": S.showPast = !S.showPast; render(); break;
      case "profile": await openProfile(false); break;
      case "bx-mode": case "bx-preview": case "bx-edit": case "bx-print": case "bx-delphoto": await binder.act(a, el); break;
      case "adm-del": { const e = el.dataset.v;
        if (!(await confirmBox("Remove admin?", `${e} will lose access to the Manager tab. They can still use the portal as staff.`, "Remove"))) break;
        await saveAdmins((S.settings.admins || []).filter((x) => x.toLowerCase() !== e.toLowerCase())); toast("Admin removed."); render(); break; }
      case "close-day": if (isMgr()) await closeDay(el.dataset.v); break;
      case "reopen-day": if (isMgr()) await reopenDay(el.dataset.v); break;
      case "open-att": S.tab = "manager"; S.mgr = "attendance"; S.attDay = null; S.drops = null; render(); scrollTo(0, 0); break;
      case "dismiss-banner": try { localStorage.setItem(bannerKey(S.settings.banner), "1"); } catch {} S.bannerHidden = true; render(); break;
      case "ob-later": render(); break;
      case "reset-demo": if (await confirmBox("Reset demo?", "This clears demo shifts, settings and feedback in this browser.", "Reset")) S.store.resetDemo(); break;
      case "claim": {
        const s = findShift(el.dataset.id); if (!s) return;
        const st = statusOf(s, weekIndexOf(s.date)); if (st.act !== "claim") return toast(st.label);
        el.disabled = true; await S.store.claim(s, S.user);
        toast(`You're on ${s.t.label}, ${niceDay(s.day)}. Check your email for a confirmation.`, "success"); break;
      }
      case "take": {
        const s = findShift(el.dataset.id); const from = s?.members[el.dataset.from]; if (!from) return;
        if (!(await confirmBox("Cover this shift?", `You'll take ${short(from.name)}'s spot on ${s.t.label}, ${niceDay(s.day)} at ${fmtTime(s.t.start)}. It becomes your shift.`, "Cover shift"))) return;
        await S.store.takeCover(s.id, el.dataset.from, S.user); toast("Thanks for covering! It's on your schedule now.", "success"); break;
      }
      case "drop": {
        const s = findShift(el.dataset.id); if (!s) return;
        if (isMgr()) { if (await confirmBox("Drop this shift?", `${s.t.label}, ${niceDay(s.day)}. As an admin you can drop anytime.`, "Drop shift")) { await S.store.drop(s.id, S.user.uid); await clearTradesFor(s.id); toast("Shift dropped."); } break; }
        if (!canDrop(s)) return toast("Inside the drop window. Request cover instead.");
        const info = await emailFlow(s, "drop"); if (!info) break;
        await S.store.drop(s.id, S.user.uid); await clearTradesFor(s.id);
        const entry = { type: "drop", uid: S.user.uid, name: S.user.name, email: S.user.email, slotId: s.id, date: s.date, label: s.t.label, start: s.t.start, ...info };
        await S.store.logDrop(entry); S.drops = null;
        toast(info.method === "email" && S.robotOk ? `Shift dropped. Your email to ${info.toName} is on its way.` : "Shift dropped."); await afterEmail(entry); break;
      }
      case "cover": {
        const s = findShift(el.dataset.id); if (!s) return;
        const info = await emailFlow(s, "cover"); if (!info) break;
        await S.store.setCover(s.id, S.user.uid, true);
        const entry = { type: "cover", uid: S.user.uid, name: S.user.name, email: S.user.email, slotId: s.id, date: s.date, label: s.t.label, start: s.t.start, ...info };
        await S.store.logDrop(entry); S.drops = null;
        toast("Cover requested. Your shift is posted for coworkers."); await afterEmail(entry); break;
      }
      case "cover-cancel": await S.store.setCover(el.dataset.id, S.user.uid, false); toast("Cover request canceled. The shift is still yours."); break;
      case "att-day": { const v = Number(el.dataset.v); if (!v) S.attDay = ymd(now()); else { const d = parseDate(S.attDay); do { d.setDate(d.getDate() + v); } while (d.getDay() === 0 || d.getDay() === 6); S.attDay = ymd(d); } render(); break; }
      case "att-set": { const s = findShift(el.dataset.id), u = el.dataset.uid, m = s?.members[u]; if (!m) return;
        const v = s.attendance[u] === el.dataset.v ? "" : el.dataset.v;
        await S.store.setAttendance(s.id, u, v);
        if (s.attendance[u] === "absent" && v !== "absent") { const all = await S.store.listDrops().catch(() => []); for (const d of all.filter((x) => x.slotId === s.id && x.uid === u && x.type === "noshow")) await S.store.deleteDrop(d.id || d.at).catch(console.error); S.drops = null; }
        if (v === "absent") { await S.store.adminLogDrop({ type: "noshow", uid: u, name: m.name, email: m.email || "", slotId: s.id, date: s.date, label: s.t.label, start: s.t.start, by: S.user.name, byEmail: S.user.email }).catch(console.error); S.drops = null; }
        toast(v === "absent" ? `${short(m.name)} marked as a no-show.` : v ? "Saved." : "Cleared."); render(); break; }
      case "att-all": { const s = findShift(el.dataset.id); if (!s) return;
        for (const u of Object.keys(s.members)) if (!s.attendance[u]) await S.store.setAttendance(s.id, u, "present");
        toast("Everyone else marked present.", "success"); break; }
      case "att-drop": { const s = findShift(el.dataset.id), u = el.dataset.uid, m = s?.members[u]; if (!m) return;
        if (!(await confirmBox("Drop from this shift?", `Take ${m.name} off ${s.t.label} on ${niceDay(s.day)}? Their spot opens up and it's logged under "Dropped this shift." No email is sent.`, "Drop"))) break;
        await S.store.drop(s.id, u); await clearTradesFor(s.id);
        await S.store.adminLogDrop({ type: "drop", uid: u, name: m.name, email: m.email || "", slotId: s.id, date: s.date, label: s.t.label, start: s.t.start, by: S.user.name, byEmail: S.user.email }).catch(console.error);
        S.drops = null; toast(`${short(m.name)} dropped.`); render(); break; }
      case "remove": {
        const s = findShift(el.dataset.id); const m = s?.members[el.dataset.uid]; if (!m) return;
        if (await confirmBox("Remove from shift?", `Remove ${m.name} from ${s.t.label} on ${niceDay(s.day)}?`, "Remove")) { await S.store.drop(s.id, el.dataset.uid); toast("Removed."); }
        break;
      }
      case "admin-add": {
        const s = findShift(el.dataset.id); if (!s) return;
        const users = (S.users && S.users.length ? S.users : await S.store.listUsers()).filter((u) => !s.members[u.uid]).sort((a, b) => (fits(s, b) - fits(s, a)) || a.name.localeCompare(b.name));
        const fd = await dialog(`Add to ${s.t.label}, ${niceDay(s.day)}`, `
          <label class="field"><span>Staff member</span><select name="uid"><option value="">Choose someone…</option>${users.map((u) => `<option value="${h(u.uid)}">${fits(s, u) ? "★ " : ""}${h(u.name)} (${h(u.email)})${fits(s, u) ? " · usually available" : ""}</option>`).join("")}</select></label>
          <p class="muted sm">Not listed? They haven't signed in yet. Add them by name and school email:</p>
          <div class="grid2"><label class="field"><span>Name</span><input name="name"></label><label class="field"><span>School email</span><input name="email" type="email"></label></div>
          ${count(s) >= s.capacity ? `<div class="callout">This shift is full. As an admin you can still add someone.</div>` : ""}`, { ok: "Add to shift", form: true, wide: true });
        if (!fd) break;
        let m = users.find((u) => u.uid === fd.get("uid"));
        if (!m) { const email = String(fd.get("email")).trim().toLowerCase(), name = String(fd.get("name")).trim();
          if (!email || !name) return toast("Pick someone or enter a name and email.");
          m = { uid: "m_" + email.replace(/[^a-z0-9]/g, ""), name, email }; }
        await S.store.adminAdd(s, m); toast(`${m.name} added.`, "success"); break;
      }
      case "survey": S.survey = el.dataset.id; render(); scrollTo(0, 0); break;
      case "ob-submit": await submitOnboarding(); break;
      case "ob-open": openChecklistModal(); break;
      case "install": await installApp(); break;
      case "stock-report": await reportStockFlow(); break;
      case "stock-move": await S.store.updateStock(el.dataset.v, el.dataset.to, S.user); S.stock = null; toast(el.dataset.to === "ordered" ? "Marked ordered." : "Marked restocked.", "success"); render(); break;
      case "shift-note": {
        const s = findShift(el.dataset.id), inp = document.getElementById("note-" + el.dataset.id), text = inp?.value.trim();
        if (!s || !text) return toast("Write a note first.");
        await S.store.addShiftNote(s, text, S.user); S.logsKey = ""; toast("Note saved for the next crew.", "success"); render(); break;
      }
      case "sales-save": await saveSalesEntry(); break;
      case "report-range": S.reportRange = el.dataset.v; S.reportData = null; render(); break;
      case "report-print": try { window.print(); } catch { toast("Printing isn't available here. Open the live site to save a PDF."); } break;
      case "report-copy": try { await navigator.clipboard.writeText(document.getElementById("report-summary")?.innerText || ""); toast("Summary copied.", "success"); } catch { toast("Couldn't copy here."); } break;
      case "report-csv": if (S.reportData) download(`n42-sbe-report-${S.reportData.from}-to-${S.reportData.to}.csv`, toCSV(S.reportData.rows), "text/csv"); break;
      case "wait-join": { const s = findShift(el.dataset.id); if (!s) return; await S.store.joinWaitlist(s, S.user);
        toast(`You're #${waitIds(findShift(s.id)).length || 1} on the waitlist. If a spot opens, it's yours and we'll email you.`, "success"); break; }
      case "wait-leave": await S.store.leaveWaitlist(el.dataset.id, S.user.uid); toast("Left the waitlist."); break;
      case "goto-avail": S.tab = "my"; render(); document.getElementById("avail")?.scrollIntoView({ block: "start" }); break;
      case "auto-pick": {
        let n = 0;
        for (const s of weekShifts(S.week)) { if (!fits(s)) continue; const st = statusOf(s, S.week); if (st.act !== "claim") continue;
          try { await S.store.claim(s, S.user); n++; } catch {} }
        toast(n ? `Picked ${n} shift${n === 1 ? "" : "s"} that match your availability.` : "No open shifts match your availability this week.", n ? "success" : ""); break;
      }
      case "trade": {
        const s = findShift(el.dataset.id); if (!s) return;
        const people = new Map();
        for (const x of slotShifts((y) => y.start > now() && !closed(y.date))) for (const [u, m] of Object.entries(x.members)) {
          if (u === S.user.uid || s.members[u]) continue;
          const p = people.get(u) || (people.set(u, { uid: u, name: m.name, email: m.email, shifts: [] }), people.get(u));
          if (!mine(x) && x.id !== s.id) p.shifts.push(x);
        }
        if (!people.size) return toast("No coworkers to trade with yet.");
        const opts = [...people.values()].sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<optgroup label="${h(p.name)}">
          <option value="${h(p.uid)}|">Give it to ${h(short(p.name))} (no swap)</option>
          ${p.shifts.map((x) => `<option value="${h(p.uid)}|${h(x.id)}">Swap for their ${h(x.t.label)}, ${h(niceDay(x.day))}</option>`).join("")}</optgroup>`).join("");
        const fd = await dialog("Trade this shift", `<p>Your <b>${h(s.t.label)}, ${h(niceDay(s.day))}</b>. Pick a coworker and what you'd like in return. Nothing changes until they accept.</p>
          <label class="field"><span>Trade with</span><select name="pick" required><option value="">Choose a coworker…</option>${opts}</select></label>
          <label class="field"><span>Note (optional)</span><input name="note" maxlength="140" placeholder="I have a DECA meeting, can we switch?"></label>`, { ok: "Send trade request", form: true, wide: true });
        if (!fd) break;
        const [toUid, toSlot] = String(fd.get("pick")).split("|"); const p = people.get(toUid); if (!p) break;
        const tb = toSlot ? findShift(toSlot) : null;
        await S.store.createTrade({ fromUid: S.user.uid, fromName: S.user.name, fromEmail: S.user.email, fromSlot: s.id, fromLabel: s.t.label, fromDate: s.date, fromStart: s.t.start,
          toUid, toName: p.name, toEmail: p.email, toSlot: toSlot || "", toLabel: tb ? tb.t.label : "", toDate: tb ? tb.date : "", toStart: tb ? tb.t.start : "", note: String(fd.get("note") || "").trim() });
        toast(`Trade request sent to ${short(p.name)}. They'll get an email.`, "success"); break;
      }
      case "trade-accept": { const t = S.trades.find((x) => x.id === el.dataset.v); if (!t) return;
        if (!(await confirmBox("Accept this trade?", t.toSlot ? `You'll work ${t.fromLabel}, ${niceDay(parseDate(t.fromDate))} instead of ${t.toLabel}, ${niceDay(parseDate(t.toDate))}.` : `You'll take ${t.fromLabel}, ${niceDay(parseDate(t.fromDate))}.`, "Accept"))) return;
        await S.store.respondTrade(t, true); toast("Trade done. Your schedule is updated.", "success"); break; }
      case "trade-decline": { const t = S.trades.find((x) => x.id === el.dataset.v); if (t) { await S.store.respondTrade(t, false); toast("Trade declined."); } break; }
      case "trade-cancel": await S.store.cancelTrade(el.dataset.v); toast("Trade request canceled."); break;
      case "sotm-month": S.sotmMonth = el.dataset.v; render(); break;
      case "sotm-pick": {
        const fd = await dialog(`Announce ${el.dataset.name}?`, `<p>${h(el.dataset.name)} will show as Staff of the Month for ${h(monthName(el.dataset.month))} on everyone's schedule.</p>
          <label class="field"><span>Shout-out (optional)</span><input name="note" maxlength="140" placeholder="Never missed a shift and covered three for teammates."></label>`, { ok: "Announce", form: true });
        if (!fd) break;
        await S.store.saveSettings({ ...S.settings, staffOfMonth: { month: el.dataset.month, uid: el.dataset.v, name: el.dataset.name, note: String(fd.get("note") || "").trim() } });
        toast(`${el.dataset.name} is Staff of the Month!`, "success"); render(); break;
      }
      case "sotm-clear": await S.store.saveSettings({ ...S.settings, staffOfMonth: null }); toast("Removed."); render(); break;
      case "review-check": {
        const u = (S.users || []).find((x) => x.uid === el.dataset.v); if (!u) return;
        const sig = (S.allSignoffs || {})[u.uid] || {}, st = obStatus(u, sig);
        const fd = await dialog(`Onboarding: ${u.name}`, `${st === "existing" ? `<div class="callout">${h(short(u.name))} says they're <b>already on staff</b>. Approve to skip the checklist.</div>` : ""}
          <ul class="checklist">${checklist().map((i) => `<li><span>${h(i.label)}</span><span class="tag ${u.checklist?.[i.id] ? "ok" : ""}">${u.checklist?.[i.id] ? "Done" : "Not done"}</span></li>`).join("")}</ul>
          <fieldset class="rate"><legend>Decision</legend><div class="seg">
            <label><input type="radio" name="decision" value="approve" required><span>Approve onboarding</span></label>
            <label><input type="radio" name="decision" value="return"><span>Send back</span></label>${st === "approved" ? `<label><input type="radio" name="decision" value="revoke"><span>Undo approval</span></label>` : ""}</div></fieldset>
          ${st === "approved" ? `<p class="muted sm">Approved by ${h(sig._approved?.by || "an admin")}${sig._approved?.at ? " on " + h(new Date(sig._approved.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })) : ""}.</p>` : ""}
          <label class="field"><span>Note if sending back (what's missing)</span><input name="note" maxlength="200" placeholder="Still need to shadow a full shift."></label>`, { ok: "Save decision", form: true, wide: true });
        if (!fd) break;
        if (fd.get("decision") === "approve") {
          if (!(await confirmBox("Approve " + u.name + "?", `${u.name} will be able to pick shifts right away. Only approve once their HR paperwork is done and you've checked their onboarding.`, "Yes, approve"))) break;
          await S.store.approveOnboarding(u.uid, checklist(), S.user); toast(`${u.name} is approved.`, "success"); }
        else if (fd.get("decision") === "revoke") { await S.store.revokeOnboarding(u.uid); toast(`${short(u.name)} is back to waiting for approval.`); }
        else { const note = String(fd.get("note") || "").trim(); if (!note) return toast("Add a note so they know what's missing.");
          await S.store.returnOnboarding(u.uid, note, S.user); toast(`Sent back to ${short(u.name)}.`); }
        S.allSignoffs = null; render(); break;
      }
      case "copy-open": {
        const lines = weekShifts(S.week).filter((s) => !closed(s.date) && s.start > now() && (count(s) < s.capacity || coverFrom(s)))
          .map((s) => `${DAY[s.day.getDay()]} ${fmtDay(s.day)}, ${s.t.label} (${fmtTime(s.t.start)}): ${coverFrom(s) ? "needs cover" : s.capacity - count(s) + " open"}`);
        const text = lines.length ? `N42° open shifts, week of ${fmtDay(weekDays(S.week)[0])}:\n${lines.join("\n")}\nPick one up: ${portalUrl()}` : "Every shift this week is covered.";
        try { await navigator.clipboard.writeText(text); toast("Copied. Paste it in the staff group chat.", "success"); } catch { toast("Couldn't copy here."); } break;
      }
      case "csv": {
        const rows = [["Date", "Day", "Shift", "Start", "End", "Spots", "Name", "Email", "Attendance", "Needs cover"]];
        for (const s of weekShifts(S.week)) { const ms = Object.entries(s.members);
          (ms.length ? ms : [["", { name: "", email: "" }]]).forEach(([u, m]) => rows.push([s.date, DAY[s.day.getDay()], s.t.label, s.t.start, s.t.end, s.capacity, m.name, m.email, s.attendance[u] || "", s.cover[u] ? "yes" : ""])); }
        download(`n42-shifts-${ymd(weekDays(S.week)[0])}.csv`, toCSV(rows), "text/csv"); break;
      }
      case "survey-csv": {
        const rows = [["Date", "Shift", "Name", "Shift rating", "Crew rating", "Stocked", "Ran low", "Issues", "Ideas"]];
        (S.surveys || []).forEach((s) => rows.push([s.date, s.label, s.name, s.overall, s.team, s.stocked, s.low, s.issues, s.ideas]));
        download("n42-feedback.csv", toCSV(rows), "text/csv"); break;
      }
      case "ics": { const list = myUpcoming(); if (!list.length) return toast("Pick a shift first.");
        download("n42-shifts.ics", buildICS(list.map(icsShape), portalUrl()), "text/calendar");
        toast(el.dataset.v === "apple" ? "On iPhone, tap Add All to put every shift in Apple Calendar." : "Open the file to add your shifts to Outlook."); break; }
      case "ics-one": { const s = findShift(el.dataset.id); if (s) download(`n42-${s.id}.ics`, buildICS([icsShape(s)], portalUrl()), "text/calendar"); break; }
      case "gcal": {
        if (!googleConnected()) await connectGoogle();
        S.gcalMsg = "Syncing…"; render();
        const n = await syncGoogle(myUpcoming(), portalUrl());
        S.gcalMsg = `Google Calendar is up to date (${n} shift${n === 1 ? "" : "s"}). New shifts sync automatically while you're signed in.`; render(); break;
      }
      case "gcal-off": disconnectGoogle(); S.gcalMsg = "Google Calendar disconnected. Events already added stay on your calendar."; render(); break;
      case "res": S.res = el.dataset.v || null; S.tab = "resources"; render(); scrollTo(0, 0); break;
      case "copy-el": { const t = document.getElementById(el.dataset.v)?.textContent || "";
        try { await navigator.clipboard.writeText(t); toast("Copied.", "success"); } catch { toast("Couldn't copy here. Select the text instead."); } break; }
      case "add-res": {
        const f = document.getElementById("res-form"); if (!f.reportValidity()) return;
        const fd = new FormData(f), url = String(fd.get("url")).trim();
        if (!/^https:\/\//i.test(url)) return toast("Links need to start with https://");
        const r = { id: "l" + Date.now().toString(36), title: String(fd.get("title")).trim(), category: String(fd.get("category")).trim() || "General", url, summary: String(fd.get("summary")).trim() };
        await S.store.saveSettings({ ...S.settings, resources: [...(S.settings.resources || []), r] }); toast("Resource added.", "success"); render(); break;
      }
      case "del-res": if (await confirmBox("Remove resource?", "Staff will no longer see this link.", "Remove")) {
        await S.store.saveSettings({ ...S.settings, resources: (S.settings.resources || []).filter((r) => r.id !== el.dataset.v) }); toast("Removed."); render(); } break;
      case "add-t": S.draft.templates.push({ id: "s" + Date.now().toString(36), label: "New shift", days: [1, 2, 3, 4, 5], start: "12:00", end: "12:30", capacity: 4 }); render(); break;
      case "del-t": S.draft.templates.splice(Number(el.dataset.v), 1); render(); break;
      case "discard": S.draft = null; render(); break;
      case "cl-add": clAdd(el.dataset.k); break;
      case "cl-del": case "cl-up": case "cl-down": { const a = [...S.draft[el.dataset.k]], i = Number(el.dataset.v);
        if (el.dataset.act === "cl-del") a.splice(i, 1);
        else { const j = el.dataset.act === "cl-up" ? i - 1 : i + 1; if (j < 0 || j >= a.length) break; [a[i], a[j]] = [a[j], a[i]]; }
        S.draft[el.dataset.k] = a; render(); break; }
      case "save": await saveDraft(); break;
      case "add-closed": {
        const f = document.getElementById("cl-from").value, t = document.getElementById("cl-to").value || f, why = document.getElementById("cl-why").value.trim();
        if (!f) return toast("Pick a start date."); if (t < f) return toast("The end date is before the start date.");
        syncSettingsForm(); S.draft.closedReasons = S.draft.closedReasons || {};
        for (let d = parseDate(f); ymd(d) <= t; d.setDate(d.getDate() + 1)) { if (d.getDay() === 0 || d.getDay() === 6) continue;
          const k = ymd(d); if (!S.draft.closedDates.includes(k)) S.draft.closedDates.push(k); if (why) S.draft.closedReasons[k] = why; }
        render(); toast("Added. Save settings to apply."); break;
      }
      case "del-closed": syncSettingsForm(); S.draft.closedDates = S.draft.closedDates.filter((c) => c !== el.dataset.v); delete S.draft.closedReasons?.[el.dataset.v]; render(); break;
    }
  } catch (e) {
    console.error(e);
    if (e.message === "RECONNECT") { S.gcalMsg = "Google needs you to reconnect (it signs you out after an hour). Tap Reconnect."; render(); return; }
    toast(e.message === "FULL" ? "Someone just grabbed the last spot." : /permission/i.test(e.message) ? "You don't have permission to do that." : /popup/i.test(e.message) ? "Allow pop-ups for this site, then try again." : e.message || "Something went wrong.");
    render();
  }
}
// A shift you no longer have can't be traded: cancel or decline any open trades that involve it.
async function clearTradesFor(slotId) {
  for (const t of S.trades.filter((x) => x.status === "pending")) {
    try {
      if (t.fromUid === S.user.uid && t.fromSlot === slotId) await S.store.cancelTrade(t.id);
      else if (t.toUid === S.user.uid && t.toSlot === slotId) await S.store.respondTrade(t, false);
    } catch {}
  }
}
const icsShape = (s) => ({ id: s.id, start: s.start, end: s.end, label: s.t.label });
const toCSV = (rows) => rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
const listFrom = (text, old = []) => String(text || "").split("\n").map((x) => x.trim()).filter(Boolean)
  .map((label) => ({ id: old.find((i) => i.label === label)?.id || label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40), label }));
function syncSettingsForm() {
  const f = document.getElementById("settings-form"); if (!f) return;
  const fd = new FormData(f), lines = (k) => String(fd.get(k) || "").split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
  Object.assign(S.draft, {
    windowWeeks: Number(fd.get("windowWeeks")), maxShiftsPerWeek: Number(fd.get("maxShiftsPerWeek")),
    dropCutoffHours: Number(fd.get("dropCutoffHours")), banner: { on: !!fd.get("bannerOn"), tone: String(fd.get("bannerTone") || "info"), text: String(fd.get("bannerText") || "").trim() }, portalUrl: String(fd.get("portalUrl")).trim(),
    openShiftEmails: !!fd.get("openShiftEmails"), notifyEmails: lines("notifyEmails").map((x) => x.toLowerCase()),
    dropRecipients: String(fd.get("dropRecipients") || "").split("\n").map((l) => { const m = l.match(/^\s*(.*?)\s*<\s*([^>]+@[^>]+)\s*>\s*(.*)$/); return m ? { name: m[1] || m[2], email: m[2].toLowerCase(), phone: m[3].trim() } : null; }).filter(Boolean),
    managerEmailMode: String(fd.get("managerEmailMode")), dailyDigest: !!fd.get("dailyDigest"), surveyEnabled: !!fd.get("surveyEnabled"),
    waitlistEnabled: !!fd.get("waitlistEnabled"), tradesEnabled: !!fd.get("tradesEnabled"), requireChecklist: !!fd.get("requireChecklist"),
    
    txnsPerStaff: Number(fd.get("txnsPerStaff")) || 25, payRate: Number(fd.get("payRate")) || 0, festiveOff: !fd.get("festiveOn"),
    checklist: String(fd.get("checklist") || "").split("\n").map((x) => x.trim()).filter(Boolean).map((label) => ({ id: (S.draft.checklist || []).find((i) => i.label === label)?.id || label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40), label })),
  });
}
async function saveDraft() {
  syncSettingsForm();
  const bad = S.draft.templates.find((t) => !t.label.trim() || !t.start || !t.end || t.end <= t.start || !t.days.length || !(Number(t.capacity) >= 1));
  if (bad) return toast(`Check "${bad.label || "unnamed shift"}": it needs a name, a day, spots, and an end after its start.`);
  if (!(S.draft.dropRecipients || []).length) return toast("Add at least one person for drop emails, as Name <email>.");
  S.draft.templates.forEach((t) => (t.capacity = Number(t.capacity)));
  ["openingChecklist", "closingChecklist"].forEach((k) => { S.draft[k] = (S.draft[k] || []).map((i) => ({ ...i, label: String(i.label || "").trim() })).filter((i) => i.label); });
  await S.store.saveSettings(S.draft); S.draft = null; toast("Saved.", "success"); render();
}

// ------------------------------------------------------------ wiring
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]"); if (!el || el.closest(".tour")) return;
  if (el.tagName === "INPUT") return act(el.dataset.act, el);
  e.preventDefault(); act(el.dataset.act, el);
});
document.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.matches?.('[role="button"][data-act]')) { e.preventDefault(); act(e.target.dataset.act, e.target); } });
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.dataset?.enter === "cl-add") { e.preventDefault(); clAdd(e.target.dataset.k); }
});
document.addEventListener("change", async (e) => {
  const el = e.target;
  if (el.id === "stay-in") { setStaySignedIn(el.checked); return; }
  if (el.dataset.scheck) {
    const s = findShift(el.dataset.slot); if (!s) return;
    try { await S.store.setShiftCheck(s, el.dataset.kind, el.dataset.scheck, el.checked, S.user); S.logsKey = ""; render(); } catch { toast("Couldn't save. Try again."); }
    return;
  }
  if (el.id === "sales-csv" && el.files?.[0]) { await importSalesCSV(el.files[0]); el.value = ""; return; }
  if (el.dataset.check) {
    const cl = { ...(S.profile.checklist || {}) }; if (el.checked) cl[el.dataset.check] = true; else delete cl[el.dataset.check];
    S.profile.checklist = cl; try { await S.store.saveProfile(S.user, { checklist: cl }); render(); } catch { toast("Couldn't save. Try again."); }
    return;
  }
  if (el.dataset.att) { try { await S.store.setAttendance(el.dataset.att, el.dataset.uid, el.value); toast("Attendance saved."); } catch (err) { toast("Couldn't save attendance."); } }
});
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.dataset.cl && S.draft) { const it = S.draft[el.dataset.cl]?.[Number(el.dataset.ci)]; if (it) it.label = el.value; return; }
  if (!el.dataset.t || !S.draft) return;
  const t = S.draft.templates[Number(el.dataset.t)];
  if (el.dataset.f === "day") { const d = Number(el.dataset.d); t.days = el.checked ? [...new Set([...t.days.map(Number), d])].sort() : t.days.map(Number).filter((x) => x !== d); }
  else t[el.dataset.f] = el.dataset.f === "capacity" ? Number(el.value) : el.value;
});
document.addEventListener("submit", async (e) => {
  if (e.target.closest(".dialog")) return;
  e.preventDefault();
  if (e.target.id === "settings-form") return act("save");
  if (e.target.id === "res-form") return act("add-res");
  if (e.target.dataset.form === "adm-add") {
    const email = String(new FormData(e.target).get("email") || "").trim().toLowerCase();
    if (!ALLOWED_DOMAINS.some((d) => email.endsWith("@" + d))) return toast("Use an Anchor Bay school email.");
    if (OWNER_EMAILS.map((x) => x.toLowerCase()).includes(email) || (S.settings.admins || []).includes(email)) return toast("That person is already an admin.");
    if (!(await confirmBox("Make admin?", `${email} will be able to see and change everything in the Manager tab.`, "Make admin"))) return;
    try { await saveAdmins([...(S.settings.admins || []), email]); toast(`${email} is now an admin.`, "success"); render(); }
    catch (x) { console.error(x); toast("Couldn't save. Check your connection and try again."); }
    return;
  }
  if (e.target.id === "avail-form") {
    const fd = new FormData(e.target), availability = {};
    for (const t of S.settings.templates) availability[t.id] = fd.getAll(t.id).map(Number);
    S.profile.availability = availability;
    try { await S.store.saveProfile(S.user, { availability }); toast("Availability saved. Matching shifts now show a Usual tag.", "success"); render(); } catch { toast("Couldn't save availability."); }
    return;
  }
  if (e.target.id === "survey-form") {
    const s = findShift(S.survey), fd = new FormData(e.target);
    try {
      await S.store.submitSurvey({ slotId: s.id, date: s.date, label: s.t.label, uid: S.user.uid, name: S.user.name, email: S.user.email,
        overall: Number(fd.get("overall")), team: Number(fd.get("team")), stocked: fd.get("stocked"), low: String(fd.get("low")).trim(),
        issues: String(fd.get("issues")).trim(), ideas: String(fd.get("ideas")).trim() });
      const low = String(fd.get("low")).trim();
      if (low) { try { await S.store.reportStock({ item: low, level: "low", note: "From shift feedback: " + s.t.label + ", " + niceDay(s.day), source: "survey" }, S.user); } catch {} }
      S.mySurveys.add(s.id); S.survey = null; S.surveys = null; S.tab = "my"; render(); scrollTo(0, 0); toast("Thanks! Your feedback went to the managers.", "success");
    } catch (err) { console.error(err); toast("Couldn't send feedback. Try again."); }
    return;
  }
  if (e.target.id === "link-form") {
    const email = String(new FormData(e.target).get("email") || "").trim().toLowerCase();
    if (!ALLOWED_DOMAINS.some((d) => email.endsWith("@" + d))) { S.authError = "Use your Anchor Bay school email."; return render(); }
    try { S.authError = ""; await S.store.sendEmailLink(email); S.linkSent = email; render(); }
    catch (err) { console.error(err); S.authError = "Couldn't send the link. Try again in a minute."; render(); }
    return;
  }
  if (e.target.id === "demo-form") {
    const fd = new FormData(e.target);
    try { S.authError = ""; await S.store.signIn({ name: fd.get("name"), email: fd.get("email"), manager: !!fd.get("manager") }); }
    catch (err) { S.authError = err.message; render(); }
  }
});

// If start-up ever stalls or crashes, show a message and a Reload button
// instead of leaving people staring at the logo.
S.bootErr = "";
const bootFail = (msg) => {
  if (S.user || (S.store && S.authSeen)) return;
  S.bootErr = msg;
  $app.innerHTML = `<div class="loading"><div style="text-align:center;max-width:340px;padding:24px">${logo()}
    <p style="margin:24px 0 8px"><b>The portal is having trouble loading.</b></p>
    <p class="muted" style="margin:0 0 16px">Check your Wi-Fi or turn off any content blocker, then reload. If it keeps happening, send a screenshot of this to a manager.</p>
    <button class="btn" onclick="location.reload()">Reload</button>
    <p class="muted" style="font-size:12px;margin-top:16px;word-break:break-word">${h(String(msg).slice(0, 200))}</p></div></div>`;
  wireLogos();
};
addEventListener("error", (e) => { if (!S.authSeen) bootFail(e.message || "Script error"); });
addEventListener("unhandledrejection", (e) => { if (!S.authSeen) bootFail(e.reason?.message || String(e.reason)); });

(async () => {
  render();
  try { S.store = await createStore(); }
  catch (e) { return bootFail(e.message || String(e)); }
  // Firebase normally answers within a second; if it hasn't in 8, show sign-in anyway.
  setTimeout(() => { if (!S.authSeen) { S.authSeen = true; render(); } }, 8000);
  S.store.onAuth((user, err) => {
    S.authSeen = true;
    S.user = user; S.authError = err || ""; S.users = null; S.drops = null; S.surveys = null; S.allSignoffs = null; S.tradesAll = null; S.tab = "schedule"; S.week = 0; S.weekInit = false; S.survey = null; S.mySurveys = new Set();
    if (user && !S.settingsUnsub) {
      S.settings = null;
      S.peopleUnsub = S.store.watchProfiles((m) => { S.people = m; if (S.settings && !S.draft && !busyForm()) render(); });
      S.settingsUnsub = S.store.watchSettings((s) => {
        S.settings = s = applyPendingClosures(s);
        if (s._missing && isMgr()) S.store.saveSettings(s).catch(console.error); /* first admin sign-in creates the settings doc */
        subscribeSlots(); if (!S.draft && !busyForm()) render();
      });
      S.store.mySurveys(user.uid).then((set) => { S.mySurveys = set; if (S.wantSurvey) { S.wantSurvey = false; const p = pendingSurveys()[0]; if (p) S.survey = p.id; else S.tab = "my"; } if (!busyForm() || S.survey) render(); }).catch(() => {});
      S.store.getProfile(user.uid).then((p) => { S.profile = p || {}; if (!busyForm()) render(); }).catch(() => {});
      S.signoffsReady = S.store.getSignoffs(user.uid).then((p) => { S.signoffs = p || {}; if (!busyForm()) render(); return S.signoffs; }).catch(() => null);
      S.tradesUnsub = S.store.watchTrades(user.uid, (list) => { S.trades = list; if (!busyForm()) render(); });
      S.store.robotLastRun().then((t) => { S.robotOk = !!t && Date.now() - new Date(t).getTime() < 30 * 60e3; }).catch(() => {});
      S.profileReady = S.store.getProfile(user.uid).catch(() => null);
      Promise.all([S.profileReady, new Promise((r) => setTimeout(r, 700))]).then(() => { if (S.user && S.settings && !S.survey) firstRun(); });
    }
    if (!user) { S.tradesUnsub?.(); S.tradesUnsub = null; S.trades = []; S.profile = {}; S.signoffs = {}; S.settingsUnsub?.(); S.settingsUnsub = null; S.peopleUnsub?.(); S.peopleUnsub = null; S.people = new Map(); S.firstRunDone = false; S.unsub?.(); S.unsub = null; S.rangeKey = ""; }
    render();
  });
  setInterval(() => { if (S.user && S.settings && !S.draft && !busyForm() && ["schedule", "my", "calendar"].includes(S.tab)) render(); }, 60000);
})();
