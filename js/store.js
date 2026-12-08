// Data layer. Two interchangeable backends with the same API:
//   live  -> Firebase Auth (Microsoft / Google) + Cloud Firestore
//   demo  -> localStorage in this browser only (until Firebase is configured)
import { FIREBASE_CONFIG, ALLOWED_DOMAINS, OWNER_EMAILS, DEFAULT_SETTINGS, MICROSOFT_TENANT, GOOGLE_SIGNIN_CLIENT_ID } from "./config.js";

export const isConfigured = () =>
  !!(FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey && !FIREBASE_CONFIG.apiKey.startsWith("PASTE"));
export const emailAllowed = (email) =>
  ALLOWED_DOMAINS.some((d) => String(email).toLowerCase().endsWith("@" + d.toLowerCase()));
export const isOwner = (user) => !!user && OWNER_EMAILS.map((x) => x.toLowerCase()).includes(user.email.toLowerCase());
export const isManager = (user, settings) =>
  !!user && (isOwner(user) || (settings?.admins || []).map((x) => x.toLowerCase()).includes(user.email.toLowerCase()));

// First person on the waitlist (earliest), if dropping `leaving` frees a spot.
function nextInLine(d, leaving) {
  const w = d.waitlist || {}; const ids = Object.keys(w).sort((a, b) => w[a].at - w[b].at);
  if (!ids.length) return null;
  const after = Object.keys(d.members || {}).filter((u) => u !== leaving).length;
  return after < d.capacity ? ids[0] : null;
}
const withDefaults = (s) => ({ ...structuredClone(DEFAULT_SETTINGS), ...(s || {}) });
const capsOf = (s) => Object.fromEntries(s.templates.map((t) => [t.id, Number(t.capacity)]));
const surveyId = (slotId, uid) => slotId + "_" + uid;

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timed out")), ms))]);
export async function createStore() {
  if (isConfigured()) {
    try { return await withTimeout(firebaseStore(), 12000); }
    catch (e) { console.error("Firebase failed to load, falling back to demo", e); }
  }
  return demoStore();
}

// ---------------------------------------------------------------- LIVE
export function staySignedIn() { try { return localStorage.getItem("n42.stay") !== "0"; } catch { return true; } }
export function setStaySignedIn(on) { try { localStorage.setItem("n42.stay", on ? "1" : "0"); } catch {} }

async function firebaseStore() {
  const base = "https://www.gstatic.com/firebasejs/10.12.2/";
  const [appMod, A, fs] = await Promise.all([
    import(base + "firebase-app.js"), import(base + "firebase-auth.js"), import(base + "firebase-firestore.js"),
  ]);
  const app = appMod.initializeApp(FIREBASE_CONFIG);
  // Explicit persistence fallbacks: some iPhones (private mode, strict settings)
  // have broken storage, which can stall Firebase's default auth start-up.
  let auth;
  try {
    auth = A.initializeAuth(app, {
      persistence: [A.indexedDBLocalPersistence, A.browserLocalPersistence, A.browserSessionPersistence, A.inMemoryPersistence],
      popupRedirectResolver: A.browserPopupRedirectResolver,
    });
  } catch (e) { console.warn(e); auth = A.getAuth(app); }
  // "Stay signed in": on (default) keeps the sign-in on this device; off forgets it when the browser closes.
  const usePersistence = async () => {
    const stay = staySignedIn();
    try { await A.setPersistence(auth, stay ? A.indexedDBLocalPersistence : A.browserSessionPersistence); }
    catch (e) { try { await A.setPersistence(auth, stay ? A.browserLocalPersistence : A.inMemoryPersistence); } catch (e2) { console.warn(e2); } }
  };
  if (A.isSignInWithEmailLink(auth, location.href)) {
    let email = ""; try { email = localStorage.getItem("n42.linkEmail") || ""; } catch {}
    if (!email) email = (window.prompt("To finish signing in, type the school email you asked for the link with:") || "").trim();
    try { if (email) { await usePersistence(); await A.signInWithEmailLink(auth, email, location.href); try { localStorage.removeItem("n42.linkEmail"); } catch {} } }
    catch (e) { console.error(e); window.__n42LinkError = "That sign-in link has expired or was already used. Ask for a new one."; }
    history.replaceState(null, "", location.pathname);
  }
  const db = fs.getFirestore(app);
  const { doc, getDoc, setDoc, updateDoc, deleteField, runTransaction, collection,
          query, where, onSnapshot, writeBatch, getDocs, serverTimestamp } = fs;
  const settingsRef = doc(db, "config", "settings");
  const slotRef = (id) => doc(db, "slots", id);

  return {
    mode: "live",
    onAuth(cb) {
      A.onAuthStateChanged(auth, async (u) => {
        if (!u) return cb(null);
        const email = (u.email || u.providerData.find((p) => p.email)?.email || "").toLowerCase();
        if (!emailAllowed(email)) { await A.signOut(auth); return cb(null, "Sign in with your Anchor Bay school account."); }
        const user = { uid: u.uid, name: u.displayName || email.split("@")[0], email };
        cb(user); // don't wait on the network before showing the portal
        setDoc(doc(db, "users", u.uid), { name: user.name, email, lastSeen: serverTimestamp() }, { merge: true }).catch((e) => console.warn(e));
      });
    },
    // Google's own sign-in button (Google Identity Services). It signs in on this page, so it works in
    // iPhone Safari and other browsers that block the separate firebaseapp.com sign-in page's storage.
    async mountGoogleButton(el, onErr) {
      try {
        await new Promise((ok, no) => { if (window.google?.accounts?.id) return ok();
          const sc = document.querySelector("script[data-gsi]") || Object.assign(document.createElement("script"), { src: "https://accounts.google.com/gsi/client", async: true });
          sc.dataset.gsi = "1"; sc.addEventListener("load", ok); sc.addEventListener("error", () => no(new Error("Couldn't load Google sign-in."))); if (!sc.isConnected) document.head.appendChild(sc); });
        google.accounts.id.initialize({ client_id: GOOGLE_SIGNIN_CLIENT_ID, ux_mode: "popup",
          callback: async (r) => { try { await usePersistence(); await A.signInWithCredential(auth, A.GoogleAuthProvider.credential(r.credential)); } catch (e) { console.error(e); onErr?.("Sign-in didn't finish. Try again, or use the other sign-in link."); } } });
        el.innerHTML = ""; google.accounts.id.renderButton(el, { type: "standard", theme: "filled_blue", size: "large", shape: "pill", text: "signin_with", width: Math.min(360, el.clientWidth || 320) });
      } catch (e) { console.warn(e); onErr?.("", true); }
    },
    async signIn(provider) {
      let p;
      if (provider === "microsoft") {
        p = new A.OAuthProvider("microsoft.com");
        p.setCustomParameters({ prompt: "select_account", tenant: MICROSOFT_TENANT });
      } else {
        p = new A.GoogleAuthProvider();
        p.setCustomParameters({ prompt: "select_account", hd: "*" }); // school (Workspace) accounts only; domains checked below
      }
      await usePersistence(); await A.signInWithPopup(auth, p);
    },
    // Email sign-in link: for staff whose school account isn't a Google account (like @abs.misd.net)
    async sendEmailLink(email) {
      await A.sendSignInLinkToEmail(auth, email, { url: location.origin + location.pathname, handleCodeInApp: true });
      try { localStorage.setItem("n42.linkEmail", email); } catch {}
    },
    signOut: () => A.signOut(auth),
    watchSettings(cb) {
      return onSnapshot(settingsRef, (snap) => cb(snap.exists() ? withDefaults(snap.data()) : { ...withDefaults(null), _missing: true }),
        (err) => { console.error(err); cb(withDefaults(null)); });
    },
    async saveSettings(s) {
      const { _missing, ...rest } = s; const clean = { ...rest, templateCaps: capsOf(rest) };
      await setDoc(settingsRef, clean);
      const snap = await getDocs(query(collection(db, "slots"), where("date", ">=", ymd(new Date()))));
      const batch = writeBatch(db); let n = 0;
      snap.forEach((d) => { const cap = clean.templateCaps[d.data().templateId];
        if (cap != null && cap !== d.data().capacity) { batch.update(d.ref, { capacity: cap }); n++; } });
      if (n) await batch.commit();
    },
    async robotLastRun() { try { const s = await getDoc(doc(db, "config", "robot")); return s.exists() ? s.data().lastRun : null; } catch { return null; } },
    watchSlots(from, to, cb) {
      const q = query(collection(db, "slots"), where("date", ">=", from), where("date", "<=", to));
      return onSnapshot(q, (snap) => { const m = new Map(); snap.forEach((d) => m.set(d.id, d.data())); cb(m); }, (err) => console.error(err));
    },
    async claim({ id, date, templateId, capacity }, user) {
      await runTransaction(db, async (tx) => {
        const s = await tx.get(slotRef(id)); const me = { name: user.name, email: user.email, at: Date.now() };
        if (!s.exists()) return tx.set(slotRef(id), { date, templateId, capacity, members: { [user.uid]: me } });
        const members = s.data().members || {};
        if (members[user.uid]) return;
        if (Object.keys(members).length >= s.data().capacity) throw new Error("FULL");
        tx.update(slotRef(id), { ["members." + user.uid]: me });
      });
    },
    async adminAdd({ id, date, templateId, capacity }, member) {
      await runTransaction(db, async (tx) => {
        const s = await tx.get(slotRef(id)); const m = { name: member.name, email: member.email, at: Date.now() };
        if (!s.exists()) tx.set(slotRef(id), { date, templateId, capacity, members: { [member.uid]: m } });
        else tx.update(slotRef(id), { ["members." + member.uid]: m });
      });
    },
    // Leaving a shift hands the spot to the first person on the waitlist, if any.
    async drop(id, uid) {
      await runTransaction(db, async (tx) => {
        const s = await tx.get(slotRef(id)); if (!s.exists()) return;
        const d = s.data(), up = { ["members." + uid]: deleteField() };
        if (d.cover?.[uid]) up["cover." + uid] = deleteField();
        const head = nextInLine(d, uid);
        if (head) { up["members." + head] = { ...d.waitlist[head], at: Date.now(), fromWaitlist: true }; up["waitlist." + head] = deleteField(); }
        tx.update(slotRef(id), up);
      });
    },
    async joinWaitlist({ id }, user) { await updateDoc(slotRef(id), { ["waitlist." + user.uid]: { name: user.name, email: user.email, at: Date.now() } }); },
    async leaveWaitlist(id, uid) { await updateDoc(slotRef(id), { ["waitlist." + uid]: deleteField() }); },
    // ---- trades
    async createTrade(t) { await setDoc(doc(collection(db, "trades")), { ...t, status: "pending", mailedOffer: false, mailedResult: false, at: Date.now() }); },
    watchTrades(uid, cb) {
      let a = [], b = [];
      const emit = () => cb([...a, ...b]);
      const u1 = onSnapshot(query(collection(db, "trades"), where("toUid", "==", uid)), (q) => { a = q.docs.map((d) => ({ id: d.id, ...d.data() })); emit(); }, console.error);
      const u2 = onSnapshot(query(collection(db, "trades"), where("fromUid", "==", uid)), (q) => { b = q.docs.map((d) => ({ id: d.id, ...d.data() })); emit(); }, console.error);
      return () => { u1(); u2(); };
    },
    async respondTrade(t, accept) {
      const tRef = doc(db, "trades", t.id);
      if (!accept) return updateDoc(tRef, { status: "declined", decidedAt: Date.now() });
      await runTransaction(db, async (tx) => {
        const cur = (await tx.get(tRef)).data();
        if (!cur || cur.status !== "pending") throw new Error("This trade is no longer available.");
        const A = (await tx.get(slotRef(t.fromSlot))).data();
        const B = t.toSlot ? (await tx.get(slotRef(t.toSlot))).data() : null;
        if (!A?.members?.[t.fromUid]) throw new Error(t.fromName + " isn't on that shift anymore.");
        if (A.members[t.toUid]) throw new Error("You're already on that shift.");
        if (t.toSlot && (!B?.members?.[t.toUid] || B.members[t.fromUid])) throw new Error("Your shift changed, so this trade can't go through.");
        tx.update(tRef, { status: "accepted", decidedAt: Date.now() });
        tx.update(slotRef(t.fromSlot), { ["members." + t.fromUid]: deleteField(), ["members." + t.toUid]: { name: t.toName, email: t.toEmail, at: Date.now(), viaTrade: true }, lastTrade: t.id });
        if (t.toSlot) tx.update(slotRef(t.toSlot), { ["members." + t.toUid]: deleteField(), ["members." + t.fromUid]: { name: t.fromName, email: t.fromEmail, at: Date.now(), viaTrade: true }, lastTrade: t.id });
      });
    },
    async cancelTrade(id) { await updateDoc(doc(db, "trades", id), { status: "canceled", decidedAt: Date.now() }); },
    async listTrades() {
      const snap = await getDocs(query(collection(db, "trades"), where("at", ">=", Date.now() - 30 * 864e5)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.at - a.at);
    },
    // ---- profile: availability + checklist progress (self), sign-offs (managers)
    async getProfile(uid) { const s = await getDoc(doc(db, "users", uid)); return s.exists() ? s.data() : {}; },
    async saveProfile(user, patch) { await setDoc(doc(db, "users", user.uid), { ...patch, email: user.email }, { merge: true }); },
    async getSignoffs(uid) { const s = await getDoc(doc(db, "signoffs", uid)); return s.exists() ? s.data() : {}; },
    async listSignoffs() { const snap = await getDocs(collection(db, "signoffs")); return Object.fromEntries(snap.docs.map((d) => [d.id, d.data()])); },
    async signOff(uid, itemId, on, by) { await setDoc(doc(db, "signoffs", uid), { [itemId]: on ? { by: by.name, byEmail: by.email, at: Date.now() } : deleteField() }, { merge: true }); },
    async setCover(id, uid, on) { await updateDoc(slotRef(id), { ["cover." + uid]: on ? { at: Date.now() } : deleteField() }); },
    async takeCover(id, fromUid, user) {
      await runTransaction(db, async (tx) => {
        const s = await tx.get(slotRef(id)); const d = s.data() || {};
        if (!d.cover?.[fromUid] || !d.members?.[fromUid]) throw new Error("Someone already covered this shift.");
        if (d.members[user.uid]) throw new Error("You're already on this shift.");
        tx.update(slotRef(id), { ["members." + fromUid]: deleteField(), ["cover." + fromUid]: deleteField(),
          ["members." + user.uid]: { name: user.name, email: user.email, at: Date.now() } });
      });
    },
    async setAttendance(id, uid, v) { await updateDoc(slotRef(id), { ["attendance." + uid]: v || deleteField() }); },
    async logDrop(entry) { await setDoc(doc(collection(db, "drops")), { ...entry, emailed: false, at: Date.now() }); },
    async deleteDrop(id) { await fs.deleteDoc(doc(db, "drops", id)); },
    async adminLogDrop(entry) { await setDoc(doc(collection(db, "drops")), { ...entry, byAdmin: true, emailed: true, at: Date.now() }); },
    async listDrops() {
      const snap = await getDocs(query(collection(db, "drops"), where("date", ">=", ymd(new Date(Date.now() - 30 * 864e5)))));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.at - a.at);
    },
    async submitSurvey(e) { await setDoc(doc(db, "surveys", surveyId(e.slotId, e.uid)), { ...e, at: Date.now() }); },
    async mySurveys(uid) {
      const snap = await getDocs(query(collection(db, "surveys"), where("uid", "==", uid)));
      return new Set(snap.docs.map((d) => d.data().slotId));
    },
    async listSurveys() {
      const snap = await getDocs(query(collection(db, "surveys"), where("date", ">=", ymd(new Date(Date.now() - 120 * 864e5)))));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.at - a.at);
    },
    async listUsers() { const snap = await getDocs(collection(db, "users")); return snap.docs.map((d) => ({ uid: d.id, ...d.data() })); },
    async listSlots(from, to) {
      const snap = await getDocs(query(collection(db, "slots"), where("date", ">=", from), where("date", "<=", to)));
      return new Map(snap.docs.map((d) => [d.id, d.data()]));
    },
    // ---- onboarding approval (managers)
    async approveOnboarding(uid, items, by) {
      const sig = { _approved: { by: by.name, byEmail: by.email, at: Date.now() }, _returned: deleteField() };
      for (const i of items) sig[i.id] = { by: by.name, at: Date.now() };
      await setDoc(doc(db, "signoffs", uid), sig, { merge: true });
    },
    async revokeOnboarding(uid) { await setDoc(doc(db, "signoffs", uid), { _approved: deleteField() }, { merge: true }); },
    async returnOnboarding(uid, note, by) {
      await setDoc(doc(db, "signoffs", uid), { _returned: { by: by.name, note, at: Date.now() }, _approved: deleteField() }, { merge: true });
    },
    // ---- opening / closing checklists and handoff notes, one doc per shift
    async getShiftLog(slotId) { const s = await getDoc(doc(db, "shiftlogs", slotId)); return s.exists() ? s.data() : {}; },
    async listShiftLogs(from, to) {
      const snap = await getDocs(query(collection(db, "shiftlogs"), where("date", ">=", from), where("date", "<=", to)));
      return new Map(snap.docs.map((d) => [d.id, d.data()]));
    },
    async setShiftCheck(slot, kind, itemId, on, user) {
      const ref = doc(db, "shiftlogs", slot.id);
      await setDoc(ref, { date: slot.date, templateId: slot.templateId, [kind]: { [itemId]: on ? { by: user.uid, name: user.name, at: Date.now() } : deleteField() } }, { merge: true });
    },
    async addShiftNote(slot, text, user) {
      const ref = doc(db, "shiftlogs", slot.id);
      await setDoc(ref, { date: slot.date, templateId: slot.templateId, notes: { [Date.now() + "_" + user.uid]: { name: user.name, uid: user.uid, text, at: Date.now() } } }, { merge: true });
    },
    // ---- low-stock board
    async reportStock(r, user) { await setDoc(doc(collection(db, "stock")), { ...r, by: user.uid, byName: user.name, byEmail: user.email, status: "reported", at: Date.now(), date: ymd(new Date()) }); },
    async listStock() {
      const snap = await getDocs(query(collection(db, "stock"), where("at", ">=", Date.now() - 120 * 864e5)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.at - a.at);
    },
    async updateStock(id, status, by) { await updateDoc(doc(db, "stock", id), { status, [status + "At"]: Date.now(), [status + "By"]: by.name }); },
    // ---- daily sales (typed in, imported from a Square CSV, or synced by the email robot)
    async listSales(from, to) {
      const snap = await getDocs(query(collection(db, "sales"), where("date", ">=", from), where("date", "<=", to)));
      return snap.docs.map((d) => d.data()).sort((a, b) => a.date.localeCompare(b.date));
    },
    async saveSales(date, part, data, user) { await setDoc(doc(db, "sales", date), { date, [part]: data, updatedBy: user.name, updatedAt: Date.now() }, { merge: true }); },
    // Public staff profiles: display name + small photo, readable by every signed-in staff member
    watchProfiles(cb) { return onSnapshot(collection(db, "profiles"), (snap) => { const m = new Map(); snap.forEach((d) => m.set(d.id, d.data())); cb(m); }, (e) => { console.warn(e); cb(new Map()); }); },
    async saveMyProfile(user, p) { await setDoc(doc(db, "profiles", user.uid), { name: p.name, photo: p.photo || "", updatedAt: Date.now() }); },
    // SBE binder: one doc per mode (recert/full), photos stored separately to stay under Firestore's 1 MB limit
    async getBinder(mode) { const d = await getDoc(doc(db, "binder", mode)); return d.exists() ? d.data() : {}; },
    async saveBinder(mode, patch, user) { await setDoc(doc(db, "binder", mode), { ...patch, updatedBy: user.name, updatedAt: Date.now() }, { merge: true }); },
    async listBinderPhotos(mode) { const q = await getDocs(query(collection(db, "binderphotos"), where("mode", "==", mode))); const out = []; q.forEach((d) => out.push({ id: d.id, ...d.data() })); return out.sort((a, b) => a.at - b.at); },
    async addBinderPhoto(mode, p, user) { await setDoc(doc(collection(db, "binderphotos")), { ...p, mode, by: user.name, at: Date.now() }); },
    async captionBinderPhoto(id, caption) { await updateDoc(doc(db, "binderphotos", id), { caption }); },
    async deleteBinderPhoto(id) { await fs.deleteDoc(doc(db, "binderphotos", id)); },
  };
}

// ---------------------------------------------------------------- DEMO
function demoStore() {
  const P = "n42demo5.";
  const mem = {};
  const read = (k, d) => { try { const v = localStorage.getItem(P + k); return v ? JSON.parse(v) : d; } catch { return mem[k] ?? d; } };
  const write = (k, v) => { mem[k] = v; try { localStorage.setItem(P + k, JSON.stringify(v)); } catch {} };
  const subs = { settings: new Set(), slots: new Set(), auth: null };
  let settings = withDefaults(read("settings", null));
  let slots = read("slots", null);
  if (!slots) { slots = seed(settings); write("slots", slots); }
  const saveSlots = () => { write("slots", slots); subs.slots.forEach((fn) => fn()); };
  const emitSettings = () => subs.settings.forEach((fn) => fn(structuredClone(settings)));
  const ensure = ({ id, date, templateId, capacity }) => slots[id] || (slots[id] = { date, templateId, capacity, members: {} });

  return {
    mode: "demo",
    onAuth(cb) { subs.auth = cb; setTimeout(() => cb(read("user", null)), 0); },
    async signIn({ name, email, manager }) {
      email = String(email).trim().toLowerCase();
      if (!emailAllowed(email)) throw new Error("Use a school email ending in @" + ALLOWED_DOMAINS[0]);
      const user = { uid: "u_" + email.replace(/[^a-z0-9]/g, ""), name: String(name).trim() || email.split("@")[0], email };
      if (manager && !isManager(user, settings)) { settings.admins = [...settings.admins, email]; write("settings", settings); emitSettings(); }
      const reg = read("users", {}); reg[user.uid] = { uid: user.uid, name: user.name, email }; write("users", reg);
      write("user", user); subs.auth?.(user);
    },
    async signOut() { write("user", null); subs.auth?.(null); },
    watchSettings(cb) { subs.settings.add(cb); cb(structuredClone(settings)); return () => subs.settings.delete(cb); },
    async saveSettings(s) {
      const { _missing, ...rest } = s; settings = { ...rest, templateCaps: capsOf(rest) }; write("settings", settings);
      for (const v of Object.values(slots)) if (settings.templateCaps[v.templateId] != null) v.capacity = settings.templateCaps[v.templateId];
      emitSettings(); saveSlots();
    },
    async robotLastRun() { return null; },
    watchSlots(from, to, cb) {
      const fn = () => cb(new Map(structuredClone(Object.entries(slots).filter(([, v]) => v.date >= from && v.date <= to))));
      subs.slots.add(fn); fn(); return () => subs.slots.delete(fn);
    },
    async claim(slot, user) {
      const s = ensure(slot); if (s.members[user.uid]) return;
      if (Object.keys(s.members).length >= s.capacity) throw new Error("FULL");
      s.members[user.uid] = { name: user.name, email: user.email, at: Date.now() }; saveSlots();
    },
    async adminAdd(slot, m) { ensure(slot).members[m.uid] = { name: m.name, email: m.email, at: Date.now() }; saveSlots(); },
    async drop(id, uid) {
      const s = slots[id]; if (!s) return;
      const head = nextInLine(s, uid);
      delete s.members[uid]; if (s.cover) delete s.cover[uid];
      if (head) { s.members[head] = { ...s.waitlist[head], at: Date.now(), fromWaitlist: true }; delete s.waitlist[head]; }
      saveSlots();
    },
    async joinWaitlist(slot, u) { const s = ensure(slot); s.waitlist = s.waitlist || {}; s.waitlist[u.uid] = { name: u.name, email: u.email, at: Date.now() }; saveSlots(); },
    async leaveWaitlist(id, uid) { if (slots[id]?.waitlist) { delete slots[id].waitlist[uid]; saveSlots(); } },
    async createTrade(t) { const all = read("trades", []); all.unshift({ ...t, id: "t" + Date.now().toString(36), status: "pending", at: Date.now() }); write("trades", all); subs.trades?.(); },
    watchTrades(uid, cb) { subs.trades = () => cb(read("trades", []).filter((t) => t.toUid === uid || t.fromUid === uid)); subs.trades(); return () => { subs.trades = null; }; },
    async respondTrade(t, accept) {
      const all = read("trades", []), cur = all.find((x) => x.id === t.id);
      if (!cur || cur.status !== "pending") throw new Error("This trade is no longer available.");
      if (accept) {
        const A = slots[t.fromSlot], B = t.toSlot ? slots[t.toSlot] : null;
        if (!A?.members[t.fromUid]) throw new Error(t.fromName + " isn't on that shift anymore.");
        if (A.members[t.toUid]) throw new Error("You're already on that shift.");
        if (t.toSlot && (!B?.members[t.toUid] || B.members[t.fromUid])) throw new Error("Your shift changed, so this trade can't go through.");
        delete A.members[t.fromUid]; A.members[t.toUid] = { name: t.toName, email: t.toEmail, at: Date.now(), viaTrade: true };
        if (B) { delete B.members[t.toUid]; B.members[t.fromUid] = { name: t.fromName, email: t.fromEmail, at: Date.now(), viaTrade: true }; }
        saveSlots();
      }
      cur.status = accept ? "accepted" : "declined"; cur.decidedAt = Date.now(); write("trades", all); subs.trades?.();
    },
    async cancelTrade(id) { const all = read("trades", []), t = all.find((x) => x.id === id); if (t) { t.status = "canceled"; write("trades", all); subs.trades?.(); } },
    async listTrades() { return read("trades", []); },
    async getProfile(uid) { return read("profiles", {})[uid] || {}; },
    async saveProfile(user, patch) { const p = read("profiles", {}); p[user.uid] = { ...(p[user.uid] || {}), ...patch, email: user.email, name: user.name }; write("profiles", p); },
    async getSignoffs(uid) { return read("signoffs", {})[uid] || {}; },
    async listSignoffs() { return read("signoffs", {}); },
    async signOff(uid, itemId, on, by) { const all = read("signoffs", {}); all[uid] = all[uid] || {}; if (on) all[uid][itemId] = { by: by.name, at: Date.now() }; else delete all[uid][itemId]; write("signoffs", all); },
    async setCover(id, uid, on) { const s = slots[id]; if (!s) return; s.cover = s.cover || {}; if (on) s.cover[uid] = { at: Date.now() }; else delete s.cover[uid]; saveSlots(); },
    async takeCover(id, fromUid, user) {
      const s = slots[id]; if (!s?.cover?.[fromUid] || !s.members[fromUid]) throw new Error("Someone already covered this shift.");
      if (s.members[user.uid]) throw new Error("You're already on this shift.");
      delete s.members[fromUid]; delete s.cover[fromUid]; s.members[user.uid] = { name: user.name, email: user.email, at: Date.now() }; saveSlots();
    },
    async setAttendance(id, uid, v) { const s = slots[id]; if (!s) return; s.attendance = s.attendance || {}; if (v) s.attendance[uid] = v; else delete s.attendance[uid]; saveSlots(); },
    async logDrop(e) { const d = read("drops", []); d.unshift({ ...e, emailed: false, at: Date.now() }); write("drops", d.slice(0, 200)); },
    async deleteDrop(id) { write("drops", read("drops", []).filter((x) => x.id !== id && String(x.at) !== String(id))); },
    async adminLogDrop(e) { const d = read("drops", []); d.unshift({ ...e, byAdmin: true, emailed: true, at: Date.now() }); write("drops", d.slice(0, 200)); },
    async listDrops() { return read("drops", []); },
    async submitSurvey(e) { const d = read("surveys", {}); d[surveyId(e.slotId, e.uid)] = { ...e, at: Date.now() }; write("surveys", d); },
    async mySurveys(uid) { return new Set(Object.values(read("surveys", {})).filter((s) => s.uid === uid).map((s) => s.slotId)); },
    async listSurveys() { return [...Object.values(read("surveys", {})), ...SAMPLE_SURVEYS].sort((a, b) => b.at - a.at); },
    async listUsers() {
      const m = new Map(), prof = read("profiles", {});
      for (const s of Object.values(slots)) for (const [uid, v] of Object.entries(s.members)) m.set(uid, { uid, name: v.name, email: v.email });
      for (const u of Object.values(read("users", {}))) m.set(u.uid, { ...u });
      const me = read("user", null); if (me) m.set(me.uid, { ...me });
      for (const [uid, u] of m) Object.assign(u, SAMPLE_PROFILES[uid] || {}, prof[uid] || {});
      return [...m.values()];
    },
    async listSlots(from, to) { return new Map(structuredClone(Object.entries(slots).filter(([, v]) => v.date >= from && v.date <= to))); },
    async approveOnboarding(uid, items, by) { const all = read("signoffs", {}); const o = all[uid] || {}; delete o._returned; o._approved = { by: by.name, at: Date.now() }; for (const i of items) o[i.id] = { by: by.name, at: Date.now() }; all[uid] = o; write("signoffs", all); },
    async revokeOnboarding(uid) { const all = read("signoffs", {}); if (all[uid]) delete all[uid]._approved; write("signoffs", all); },
    async returnOnboarding(uid, note, by) { const all = read("signoffs", {}); const o = all[uid] || {}; delete o._approved; o._returned = { by: by.name, note, at: Date.now() }; all[uid] = o; write("signoffs", all); },
    async getShiftLog(id) { return read("logs", {})[id] || {}; },
    async listShiftLogs(from, to) { return new Map(Object.entries({ ...demoLogs(), ...read("logs", {}) }).filter(([, v]) => v.date >= from && v.date <= to)); },
    async setShiftCheck(slot, kind, itemId, on, user) { const all = read("logs", {}); const l = all[slot.id] || { date: slot.date, templateId: slot.templateId }; l[kind] = l[kind] || {}; if (on) l[kind][itemId] = { by: user.uid, name: user.name, at: Date.now() }; else delete l[kind][itemId]; all[slot.id] = l; write("logs", all); },
    async addShiftNote(slot, text, user) { const all = read("logs", {}); const l = all[slot.id] || { date: slot.date, templateId: slot.templateId }; l.notes = l.notes || {}; l.notes[Date.now() + "_" + user.uid] = { name: user.name, uid: user.uid, text, at: Date.now() }; all[slot.id] = l; write("logs", all); },
    async reportStock(r, user) { const all = read("stock", SAMPLE_STOCK()); all.unshift({ ...r, id: "k" + Date.now().toString(36), by: user.uid, byName: user.name, status: "reported", at: Date.now(), date: ymd(new Date()) }); write("stock", all); },
    async listStock() { return read("stock", SAMPLE_STOCK()); },
    async updateStock(id, status, by) { const all = read("stock", SAMPLE_STOCK()); const k = all.find((x) => x.id === id); if (k) { k.status = status; k[status + "At"] = Date.now(); k[status + "By"] = by.name; } write("stock", all); },
    async listSales(from, to) { const all = { ...demoSales(), ...read("sales", {}) }; return Object.values(all).filter((x) => x.date >= from && x.date <= to).sort((a, b) => a.date.localeCompare(b.date)); },
    async saveSales(date, part, data, user) { const all = read("sales", {}); all[date] = { ...(demoSales()[date] || {}), ...(all[date] || {}), date, [part]: data, updatedBy: user.name }; write("sales", all); },
    watchProfiles(cb) { const fn = () => cb(new Map(Object.entries(read("pubprofiles", {})))); subs.profiles = fn; fn(); return () => { subs.profiles = null; }; },
    async saveMyProfile(user, p) { const all = read("pubprofiles", {}); all[user.uid] = { name: p.name, photo: p.photo || "", updatedAt: Date.now() }; write("pubprofiles", all); subs.profiles?.(); },
    async getBinder(mode) { return read("binder." + mode, {}); },
    async saveBinder(mode, patch) { const b = read("binder." + mode, {}); for (const [g, v] of Object.entries(patch)) b[g] = { ...(b[g] || {}), ...v }; write("binder." + mode, b); },
    async listBinderPhotos(mode) { return read("binderphotos", []).filter((p) => p.mode === mode); },
    async addBinderPhoto(mode, p) { const all = read("binderphotos", []); all.push({ ...p, mode, id: "p" + Date.now().toString(36), at: Date.now() }); write("binderphotos", all); },
    async captionBinderPhoto(id, caption) { const all = read("binderphotos", []); const p = all.find((x) => x.id === id); if (p) p.caption = caption; write("binderphotos", all); },
    async deleteBinderPhoto(id) { write("binderphotos", read("binderphotos", []).filter((p) => p.id !== id)); },
    resetDemo() { Object.keys(localStorage).filter((k) => k.startsWith(P)).forEach((k) => localStorage.removeItem(k)); location.reload(); },
  };
}

// Sample staff so the demo looks like a real month. Fictional names.
const NAMES = ["Maya Torres", "Ethan Brooks", "Ava Patel", "Liam Nguyen", "Sofia Rossi", "Noah Kim",
  "Chloe Martin", "Jacob Hall", "Emma Lewis", "Owen Price", "Grace Young", "Lucas Reed"];
const uidOf = (n) => "u_" + n.toLowerCase().replace(/\W/g, "");
const mailOf = (n) => n.toLowerCase().replace(" ", ".") + "@absstudents.abs.misd.net";
function seed(settings) {
  const out = {}; const start = mondayOf(new Date()); start.setDate(start.getDate() - 14); let r = 11;
  const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  for (let d = 0; d < 42; d++) {
    const day = new Date(start); day.setDate(start.getDate() + d);
    const dow = day.getDay(); if (dow === 0 || dow === 6) continue;
    const wk = Math.floor(d / 7), fill = [0.95, 0.9, 0.8, 0.55, 0.3, 0.12][wk];
    for (const t of settings.templates) {
      if (!t.days.includes(dow)) continue;
      const date = ymd(day), id = date + "_" + t.id, members = {}, attendance = {};
      for (let i = 0; i < t.capacity; i++) if (rnd() < fill) {
        const n = NAMES[Math.floor(rnd() * NAMES.length)];
        members[uidOf(n)] = { name: n, email: mailOf(n), at: Date.now() };
        if (wk < 2) attendance[uidOf(n)] = rnd() < 0.9 ? "present" : rnd() < 0.5 ? "late" : "absent";
      }
      const rec = { date, templateId: t.id, capacity: t.capacity, members, attendance };
      if (Object.keys(members).length >= t.capacity && wk >= 2 && rnd() < 0.5) {
        const n = NAMES.find((x) => !members[uidOf(x)]); rec.waitlist = { [uidOf(n)]: { name: n, email: mailOf(n), at: Date.now() } };
      }
      if (Object.keys(members).length) out[id] = rec;
    }
  }
  return out;
}
const SAMPLE_PROFILES = {
  [uidOf("Maya Torres")]: { availability: { before: [1, 2, 3, 4, 5], after: [] } },
  [uidOf("Owen Price")]: { availability: { before: [], after: [1, 3, 5] } },
  [uidOf("Ava Patel")]: { availability: { before: [2, 4], after: [2, 4] } },
  [uidOf("Noah Kim")]: { availability: { before: [1, 3], after: [1, 2, 3, 4, 5] } },
};
const SAMPLE_SURVEYS = (() => {
  const m = mondayOf(new Date()); const d = (k) => { const x = new Date(m); x.setDate(m.getDate() - k); return ymd(x); };
  return [
    { slotId: d(3) + "_before", date: d(3), label: "Before School", uid: uidOf("Maya Torres"), name: "Maya Torres", overall: 5, team: 5, stocked: "yes", low: "", issues: "", ideas: "A pumpkin cold foam would sell out before first hour.", at: Date.now() - 3 * 864e5 },
    { slotId: d(4) + "_after", date: d(4), label: "After School", uid: uidOf("Owen Price"), name: "Owen Price", overall: 4, team: 4, stocked: "no", low: "12 oz cups and oat milk", issues: "Card reader froze twice.", ideas: "", at: Date.now() - 4 * 864e5 },
    { slotId: d(6) + "_before", date: d(6), label: "Before School", uid: uidOf("Ava Patel"), name: "Ava Patel", overall: 3, team: 5, stocked: "no", low: "Oat milk", issues: "Line was long at 6:50 with two people.", ideas: "Put three people on Monday mornings.", at: Date.now() - 6 * 864e5 },
  ];
})();

function demoSales() { // ~10 weeks of believable sample sales so charts and suggestions have data
  const out = {}; let r = 5; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  for (let k = 70; k >= 1; k--) {
    const d = new Date(); d.setDate(d.getDate() - k); const dow = d.getDay(); if (!dow || dow === 6) continue;
    const busy = [0, 1.25, 1, 1.05, 0.95, 0.8][dow];
    const bt = Math.round((48 + rnd() * 22) * busy), at = Math.round((26 + rnd() * 16) * busy);
    out[ymd(d)] = { date: ymd(d), source: "demo", before: { sales: +(bt * (3.1 + rnd())).toFixed(2), txns: bt }, after: { sales: +(at * (3.4 + rnd())).toFixed(2), txns: at } };
  }
  return out;
}
function demoLogs() {
  const out = {}; const m = mondayOf(new Date());
  for (let k = 1; k <= 10; k++) { const d = new Date(m); d.setDate(m.getDate() - k); if (!d.getDay() || d.getDay() === 6) continue;
    const date = ymd(d);
    out[date + "_before"] = { date, templateId: "before", opening: Object.fromEntries(["unlock", "machine", "pastry", "register", "sign"].slice(0, 3 + (k % 3)).map((i) => [i, { name: "Maya Torres", at: Date.now() }])) };
    out[date + "_after"] = { date, templateId: "after", closing: Object.fromEntries(["clean", "restock", "cash", "trash", "lock"].slice(0, 4 + (k % 2)).map((i) => [i, { name: "Owen Price", at: Date.now() }])) };
  }
  return out;
}
const SAMPLE_STOCK = () => [
  { id: "k1", item: "12 oz cups", level: "out", note: "Used the last sleeve at 7:00", byName: "Owen Price", status: "reported", at: Date.now() - 864e5, date: ymd(new Date(Date.now() - 864e5)) },
  { id: "k2", item: "Oat milk", level: "low", note: "One carton left", byName: "Ava Patel", status: "ordered", orderedBy: "Vivaan Jain", orderedAt: Date.now() - 2 * 864e5, at: Date.now() - 3 * 864e5, date: ymd(new Date(Date.now() - 3 * 864e5)) },
  { id: "k3", item: "Vanilla syrup", level: "low", note: "", byName: "Maya Torres", status: "restocked", restockedBy: "Vivaan Jain", restockedAt: Date.now() - 4 * 864e5, at: Date.now() - 7 * 864e5, date: ymd(new Date(Date.now() - 7 * 864e5)) },
];

// ---------------------------------------------------------------- dates
export function ymd(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
export function mondayOf(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = x.getDay(); x.setDate(x.getDate() + (dow === 0 ? 1 : dow === 6 ? 2 : 1 - dow));
  return x;
}
