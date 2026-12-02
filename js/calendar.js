// Calendar helpers: Apple / Outlook (.ics files) and Google Calendar sync.
import { GOOGLE_OAUTH_CLIENT_ID } from "./config.js";

// Reminders Vivaan asked for: 3 days, 2 days, 1 day and 12 hours before.
export const REMINDER_MINUTES = [4320, 2880, 1440, 720];
const LOCATION = "N42° Café & Shop, Anchor Bay High School";
const TZ = "America/Detroit";

// ---------- .ics (Apple Calendar, Outlook, anything else)
const z = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
const esc = (s) => String(s).replace(/[\\;,]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
export function buildICS(shifts, portalUrl = "") {
  const alarms = REMINDER_MINUTES.map((m) => `BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:N42° shift reminder\r\nTRIGGER:-PT${m}M\r\nEND:VALARM`).join("\r\n");
  const ev = shifts.map((s) => [
    "BEGIN:VEVENT", `UID:${s.id}@n42cafe`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(s.start)}`, `DTEND:${z(s.end)}`,
    `SUMMARY:${esc("N42° shift: " + s.label)}`, `LOCATION:${esc(LOCATION)}`,
    `DESCRIPTION:${esc("Your shift at N42° Café & Shop. Need to drop? Use the staff portal at least 72 hours ahead." + (portalUrl ? "\n" + portalUrl : ""))}`,
    alarms, "END:VEVENT"].join("\r\n"));
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//N42 Cafe//Staff Portal//EN\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\nX-WR-CALNAME:N42° Shifts\r\n${ev.join("\r\n")}\r\nEND:VCALENDAR`;
}

// ---------- Google Calendar (adds events to the person's own calendar with our reminders)
let token = null, expires = 0;
export const googleAvailable = () => !!GOOGLE_OAUTH_CLIENT_ID && !GOOGLE_OAUTH_CLIENT_ID.startsWith("PASTE");
export const googleConnected = () => !!token && Date.now() < expires;
export const googleWanted = () => { try { return localStorage.getItem("n42.gcal") === "on"; } catch { return false; } };

function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client";
    s.onload = res; s.onerror = () => rej(new Error("Couldn't reach Google. Check your connection."));
    document.head.appendChild(s);
  });
}
export async function connectGoogle() {
  await loadGis();
  await new Promise((res, rej) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_OAUTH_CLIENT_ID, scope: "https://www.googleapis.com/auth/calendar.events",
      callback: (r) => {
        if (r.error) return rej(new Error("Google Calendar wasn't connected."));
        token = r.access_token; expires = Date.now() + (Number(r.expires_in || 3600) - 60) * 1000;
        try { localStorage.setItem("n42.gcal", "on"); } catch {}
        res();
      },
      error_callback: () => rej(new Error("Google Calendar wasn't connected.")),
    });
    client.requestAccessToken({ prompt: googleWanted() ? "" : "consent" });
  });
}
export function disconnectGoogle() { token = null; expires = 0; try { localStorage.removeItem("n42.gcal"); } catch {} }

const hex = (s) => Array.from(new TextEncoder().encode(s)).map((b) => b.toString(16).padStart(2, "0")).join("");
const eventId = (slotId) => "n42" + hex(slotId); // Google allows a-v + 0-9
async function g(method, path, body) {
  const r = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events" + path, {
    method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 404 || r.status === 410) return null;
  if (!r.ok) throw new Error("Google Calendar error " + r.status);
  return r.status === 204 ? {} : r.json();
}
// Makes the person's Google Calendar match their upcoming N42° shifts exactly.
export async function syncGoogle(shifts, portalUrl = "") {
  if (!googleConnected()) throw new Error("RECONNECT");
  const now = new Date().toISOString();
  const existing = await g("GET", `?privateExtendedProperty=${encodeURIComponent("n42app=1")}&timeMin=${encodeURIComponent(now)}&maxResults=250&singleEvents=true`);
  const want = new Set(shifts.map((s) => eventId(s.id)));
  for (const s of shifts) {
    const body = {
      id: eventId(s.id), status: "confirmed", summary: "N42° shift: " + s.label, location: LOCATION, colorId: "11",
      description: "Your shift at N42° Café & Shop." + (portalUrl ? "\nStaff portal: " + portalUrl : ""),
      start: { dateTime: s.date + "T" + s.t.start + ":00", timeZone: TZ }, end: { dateTime: s.date + "T" + s.t.end + ":00", timeZone: TZ },
      reminders: { useDefault: false, overrides: REMINDER_MINUTES.map((minutes) => ({ method: "popup", minutes })) },
      extendedProperties: { private: { n42app: "1", slot: s.id } },
    };
    const updated = await g("PUT", "/" + body.id, body);
    if (!updated) await g("POST", "", body);
  }
  for (const e of existing?.items || []) if (!want.has(e.id)) await g("DELETE", "/" + e.id);
  return shifts.length;
}
