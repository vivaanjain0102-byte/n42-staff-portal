/**
 * N42° Café & Shop: Email Robot (Google Apps Script)
 * ---------------------------------------------------
 * Runs every 5 minutes on Google's servers (free) and sends:
 *   - a confirmation email to each student who picks a shift (with an Apple/Outlook calendar file)
 *   - a sign-up alert to the managers (or a daily summary, set in the portal)
 *   - reminders 48 hours and 24 hours before every shift
 *   - the required drop / cover-request email, from the student to the manager they chose
 *     (skipped when the student chose to text the manager instead)
 *   - trade requests and results between coworkers
 *   - a "you got a spot" email when someone moves up from a waitlist
 *   - an alert to managers when a new hire submits onboarding (or says they're already on staff)
 *   - optional: each evening, pulls the day's Square sales into the portal (see SQUARE below)
 *   - a feedback survey link after every shift
 *   - a 7 PM summary of tomorrow's roster and this week's open spots
 *
 * SETUP (README, Part 4): paste this file and appsscript.json into a new Apps Script project
 * owned by the SAME Google account that owns the Firebase project, fill in the two lines
 * below, then run setup() once and approve the permissions.
 */
const PROJECT_ID = 'n42-staff-portal';                     // Firebase > Project settings > Project ID
const PORTAL_URL = 'https://vivaanjain0102-byte.github.io/n42-staff-portal/'; // your live link

const FROM_NAME = 'N42° Café & Shop';
// Students sign in with Google (@students.abs.misd.net) but read mail in their
// school Outlook (@absstudents.abs.misd.net). Every email is redirected there.
const MAIL_DOMAIN_MAP = { 'students.abs.misd.net': 'absstudents.abs.misd.net' };
const TZ = 'America/Detroit';
// Christmas card: one email to every portal account on Christmas morning. Stays off until approved = true.
const XMAS_CARD = { approved: true, date: '2026-12-25', catchUp: '2026-12-26', fromHour: 9, flag: 'xmas2026',
  signoff: 'Vivaan Jain and Mr. Yono' };
// Daily "open shifts" email to every portal account. Stays off until approved = true.
// Managers can also pause it from Manager > Settings (openShiftEmails).
const OPEN_SHIFTS_EMAIL = { approved: true, fromHour: 17, daysAhead: 7, startDate: '2026-12-08' };
const REMINDERS_MIN = [4320, 2880, 1440, 720]; // calendar-file alarms: 3d, 2d, 1d, 12h

// SQUARE (optional): in Apps Script > Project Settings > Script properties, add
//   SQUARE_TOKEN        = a production access token from developer.squareup.com (the café's Square account)
//   SQUARE_LOCATION_ID  = the café's location ID (Square Developer Dashboard > Locations)
// Then sales for each school day fill in automatically at 6 PM.
const SQUARE_VERSION = '2026-11-18';

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('dailyDigest').timeBased().atHour(19).everyDays(1).inTimezone(TZ).create();
  ScriptApp.newTrigger('syncSquare').timeBased().atHour(18).everyDays(1).inTimezone(TZ).create();
  tick();
  Logger.log('Email robot is running. Remaining email quota today: ' + MailApp.getRemainingDailyQuota());
}

// ------------------------------------------------------------------ main loop
function tick() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    const settings = getDoc_('config/settings') || {};
    const portal = settings.portalUrl || PORTAL_URL;
    const now = new Date();
    const from = ymd_(addDays_(now, -3)), to = ymd_(addDays_(now, 40));
    const tpl = {}; (settings.templates || []).forEach(function (t) { tpl[t.id] = t; });
    const closed = settings.closedDates || [];
    const slots = query_('slots', [['date', 'GREATER_THAN_OR_EQUAL', from], ['date', 'LESS_THAN_OR_EQUAL', to]]);
    const notes = {}; query_('notify', [['date', 'GREATER_THAN_OR_EQUAL', from]]).forEach(function (n) { notes[n._id] = n; });
    const seen = {};

    slots.forEach(function (slot) {
      const t = tpl[slot.templateId]; if (!t || closed.indexOf(slot.date) >= 0) return;
      const start = at_(slot.date, t.start), end = at_(slot.date, t.end);
      const shift = { id: slot._id, date: slot.date, label: t.label, start: start, end: end, startStr: t.start, endStr: t.end };
      const members = slot.members || {};
      Object.keys(members).forEach(function (uid) {
        const m = members[uid]; if (!m || !m.email) return;
        const key = slot._id + '_' + uid; seen[key] = true;
        const n = notes[key] || {}, patch = {}, hrs = (start - now) / 36e5;
        if (!quotaOk_()) return;
        if (!n.confirmed) {
          patch.confirmed = true;
          if (end > now) {
            sendConfirm_(m, shift, slot, portal);
            if ((settings.managerEmailMode || 'each') === 'each') notifyManagers_(settings, m, shift, slot);
          }
          if (hrs <= 48) patch.r48 = true;           // just signed up: the confirmation covers the 48h reminder
          if (hrs <= 24 && !n.r24) patch.r24 = true; // ...and the 24h one if it's that close
        }
        if (!n.r48 && !patch.r48 && hrs <= 48 && hrs > 24) { sendReminder_(m, shift, slot, portal, 48); patch.r48 = true; }
        if (!n.r24 && !patch.r24 && hrs <= 24 && hrs > 0) { sendReminder_(m, shift, slot, portal, 24); patch.r24 = true; patch.r48 = true; }
        const absent = (slot.attendance || {})[uid] === 'absent';
        if (settings.surveyEnabled !== false && !n.survey && now >= end && now - end < 48 * 36e5 && !absent) {
          sendSurvey_(m, shift, portal); patch.survey = true;
        }
        if (n.removed) patch.removed = false;
        if (Object.keys(patch).length) {
          patch.date = slot.date; patch.slotId = slot._id; patch.uid = uid; patch.email = m.email;
          patch_('notify/' + key, patch);
        }
      });
    });

    // People no longer on a shift they were confirmed for (dropped, removed, covered)
    Object.keys(notes).forEach(function (key) {
      const n = notes[key];
      if (seen[key] || n.removed || !n.confirmed) return;
      const slot = slots.filter(function (s) { return s._id === n.slotId; })[0];
      const t = slot && tpl[slot.templateId];
      if (t && at_(n.date, t.start) > now && quotaOk_()) {
        send_({ to: n.email, subject: 'Removed from your shift: ' + t.label + ', ' + niceDate_(n.date),
          html: card_('This shift is off your schedule', '<p><b>' + esc_(t.label) + '</b>, ' + niceDate_(n.date) + ', ' + fmt_(t.start) + ' to ' + fmt_(t.end) + ' is no longer on your schedule.</p><p>If you didn\'t expect this, message a manager.</p>', 'Open the portal', portal) });
      }
      patch_('notify/' + key, { removed: true, confirmed: false, r48: false, r24: false });
    });

    // Required drop / cover emails
    query_('drops', [['emailed', 'EQUAL', false]]).forEach(function (d) {
      if (d.method === 'text') { patch_('drops/' + d._id, { emailed: true, emailedAt: 'texted' }); return; }
      if (!quotaOk_()) return;
      const cover = d.type === 'cover';
      const subject = (cover ? 'Cover request: ' : 'Shift drop: ') + d.name + ', ' + d.label + ' ' + niceDate_(d.date);
      const body = '<p><b>' + esc_(d.name) + '</b> (' + esc_(d.email) + ') ' + (cover ? 'needs someone to cover' : 'dropped') +
        ' <b>' + esc_(d.label) + '</b> on ' + niceDate_(d.date) + ' at ' + fmt_(d.start || '00:00') + '.</p>' +
        '<blockquote style="margin:16px 0;padding:12px 16px;border-left:3px solid #cc0000;background:#f5f5f5">' + esc_(d.message || '').replace(/\n/g, '<br>') + '</blockquote>' +
        (cover ? '<p>The shift is posted in the portal for coworkers to cover. ' + esc_(d.name.split(' ')[0]) + ' stays responsible until someone takes it.</p>' : '<p>The spot is open again in the portal.</p>');
      send_({ to: d.to, cc: d.email, replyTo: d.email, subject: subject, html: card_(cover ? 'Cover request' : 'Shift dropped', body, 'Open coverage', portal) });
      patch_('drops/' + d._id, { emailed: true, emailedAt: new Date().toISOString() });
    });

    // Trades: tell the coworker about a new request, then tell the sender the result
    query_('trades', [['mailedOffer', 'EQUAL', false]]).forEach(function (t) {
      if (!quotaOk_()) return;
      if (t.status === 'pending') {
        const what = t.toSlot ? 'swap their <b>' + esc_(t.fromLabel) + ', ' + niceDate_(t.fromDate) + '</b> for your <b>' + esc_(t.toLabel) + ', ' + niceDate_(t.toDate) + '</b>'
          : 'give you their <b>' + esc_(t.fromLabel) + ', ' + niceDate_(t.fromDate) + '</b>';
        send_({ to: t.toEmail, replyTo: t.fromEmail, subject: 'Trade request from ' + t.fromName,
          html: card_('Trade request', '<p>' + esc_(t.fromName) + ' wants to ' + what + '.</p>' + (t.note ? '<p><i>"' + esc_(t.note) + '"</i></p>' : '') + '<p>Accept or decline in the portal. Nothing changes until you accept.</p>', 'Review the trade', portal) });
      }
      patch_('trades/' + t._id, { mailedOffer: true });
    });
    query_('trades', [['mailedResult', 'EQUAL', false]]).forEach(function (t) {
      if (t.status === 'pending' || !quotaOk_()) return;
      if (t.status === 'accepted' || t.status === 'declined') {
        send_({ to: t.fromEmail, subject: 'Trade ' + t.status + ': ' + t.fromLabel + ', ' + niceDate_(t.fromDate),
          html: card_('Trade ' + t.status, '<p>' + esc_(t.toName) + ' ' + t.status + ' your trade' + (t.status === 'accepted' ? '. Your schedule is updated.' : '. The shift is still yours.') + '</p>', 'View my shifts', portal) });
        if (t.status === 'accepted' && (settings.managerEmailMode || 'each') === 'each' && (settings.notifyEmails || []).length) {
          send_({ to: settings.notifyEmails.join(','), subject: 'Trade: ' + t.fromName + ' and ' + t.toName,
            html: card_('Shift trade', '<p><b>' + esc_(t.toName) + '</b> now works ' + esc_(t.fromLabel) + ', ' + niceDate_(t.fromDate) + '.' + (t.toSlot ? ' <b>' + esc_(t.fromName) + '</b> now works ' + esc_(t.toLabel) + ', ' + niceDate_(t.toDate) + '.' : '') + '</p>', 'Open coverage', portal) });
        }
      }
      patch_('trades/' + t._id, { mailedResult: true });
    });

    // Onboarding: tell managers when a new hire submits or someone says they're already on staff
    query_('users', [['onboarding.mailed', 'EQUAL', false]]).forEach(function (u) {
      if (!quotaOk_() || !(settings.notifyEmails || []).length) return;
      const existing = u.onboarding && u.onboarding.status === 'existing';
      send_({ to: settings.notifyEmails.join(','), replyTo: u.email, subject: (existing ? 'Already on staff: ' : 'Onboarding ready to approve: ') + u.name,
        html: card_(existing ? 'Confirm a returning staff member' : 'Onboarding submitted', '<p><b>' + esc_(u.name) + '</b> (' + esc_(u.email) + ') ' +
          (existing ? 'says they\'re already on N42° staff. Approve them to skip the new-hire checklist.' : 'finished the new-hire checklist and submitted it for approval.') +
          '</p><p>Review it under Manager → Onboarding. Approve it, or send it back with a note if anything is missing.</p>', 'Review onboarding', portal) });
      patch_('users/' + u._id, { 'onboarding.mailed': true });
    });

    christmasCards_(portal);
    openShiftsEmail_(settings, portal);

    patch_('config/robot', { lastRun: new Date().toISOString(), quotaLeft: MailApp.getRemainingDailyQuota() });
  } finally { lock.releaseLock(); }
}

// ------------------------------------------------------------------ 7 PM summary
function dailyDigest() {
  const settings = getDoc_('config/settings') || {};
  if (!settings.dailyDigest && settings.managerEmailMode !== 'digest') return;
  const to = (settings.notifyEmails || []).join(','); if (!to) return;
  const tpl = {}; (settings.templates || []).forEach(function (t) { tpl[t.id] = t; });
  const now = new Date(), tomorrow = ymd_(addDays_(now, 1)), weekEnd = ymd_(addDays_(now, 7));
  const slots = query_('slots', [['date', 'GREATER_THAN_OR_EQUAL', tomorrow], ['date', 'LESS_THAN_OR_EQUAL', weekEnd]]);
  const byId = {}; slots.forEach(function (s) { byId[s._id] = s; });
  let rosterHtml = '', openHtml = '';
  for (let d = 1; d <= 7; d++) {
    const day = addDays_(now, d), date = ymd_(day), dow = Number(Utilities.formatDate(day, TZ, 'u')) % 7;
    if ((settings.closedDates || []).indexOf(date) >= 0) continue;
    (settings.templates || []).forEach(function (t) {
      if (t.days.indexOf(dow) < 0) return;
      const s = byId[date + '_' + t.id] || { members: {} }, names = Object.keys(s.members || {}).map(function (u) { return s.members[u].name; });
      const open = Number(t.capacity) - names.length;
      if (d === 1) rosterHtml += '<tr><td style="padding:6px 12px 6px 0"><b>' + esc_(t.label) + '</b><br>' + fmt_(t.start) + '</td><td style="padding:6px 0">' + (names.map(esc_).join(', ') || '<i>Nobody yet</i>') + (open > 0 ? ' <span style="color:#cc0000">(' + open + ' open)</span>' : '') + '</td></tr>';
      if (open > 0) openHtml += '<li>' + niceDate_(date) + ', ' + esc_(t.label) + ': <b>' + open + ' open</b></li>';
    });
  }
  const stock = query_('stock', [['status', 'EQUAL', 'reported']]);
  const stockHtml = stock.length ? '<h3 style="margin:20px 0 8px">Low stock to order</h3><ul>' + stock.map(function (k) { return '<li><b>' + esc_(k.item) + '</b> (' + (k.level === 'out' ? 'all out' : 'running low') + ')' + (k.note ? ': ' + esc_(k.note) : '') + '</li>'; }).join('') + '</ul>' : '';
  const body = '<h3 style="margin:0 0 8px">Tomorrow, ' + niceDate_(tomorrow) + '</h3>' + (rosterHtml ? '<table>' + rosterHtml + '</table>' : '<p>No shifts tomorrow.</p>') +
    '<h3 style="margin:20px 0 8px">Open spots this week</h3>' + (openHtml ? '<ul>' + openHtml + '</ul>' : '<p>Every shift is covered.</p>') + stockHtml;
  send_({ to: to, subject: 'N42° tomorrow: ' + niceDate_(tomorrow), html: card_('Daily staffing summary', body, 'Open coverage', settings.portalUrl || PORTAL_URL) });
}

// ------------------------------------------------------------------ Square sales sync
function syncSquare(daysBack) {
  const props = PropertiesService.getScriptProperties(), token = props.getProperty('SQUARE_TOKEN'), loc = props.getProperty('SQUARE_LOCATION_ID');
  if (!token) return;
  const n = typeof daysBack === 'number' ? daysBack : 1;
  for (let k = n - 1; k >= 0; k--) {
    const day = addDays_(new Date(), -k), date = ymd_(day);
    const begin = Utilities.formatDate(at_(date, '00:00'), TZ, "yyyy-MM-dd'T'HH:mm:ssXXX"), end = Utilities.formatDate(at_(date, '23:59'), TZ, "yyyy-MM-dd'T'HH:mm:ssXXX");
    const parts = { before: { sales: 0, txns: 0, source: 'square' }, after: { sales: 0, txns: 0, source: 'square' } };
    let cursor = '';
    do {
      const url = 'https://connect.squareup.com/v2/payments?limit=100&sort_order=ASC&begin_time=' + encodeURIComponent(begin) + '&end_time=' + encodeURIComponent(end) +
        (loc ? '&location_id=' + encodeURIComponent(loc) : '') + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
      const r = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + token, 'Square-Version': SQUARE_VERSION }, muteHttpExceptions: true });
      if (r.getResponseCode() >= 300) { console.error('Square ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300)); return; }
      const j = JSON.parse(r.getContentText() || '{}');
      (j.payments || []).forEach(function (p) {
        if (p.status !== 'COMPLETED') return;
        const hour = Number(Utilities.formatDate(new Date(p.created_at), TZ, 'H')), part = hour < 12 ? 'before' : 'after';
        const cents = (p.amount_money ? p.amount_money.amount : 0) - (p.refunded_money ? p.refunded_money.amount : 0);
        parts[part].sales = Math.round((parts[part].sales + cents / 100) * 100) / 100; parts[part].txns += 1;
      });
      cursor = j.cursor || '';
    } while (cursor);
    if (parts.before.txns || parts.after.txns) patch_('sales/' + date, { date: date, before: parts.before, after: parts.after, source: 'square', updatedBy: 'Square sync' });
  }
  patch_('config/robot', { squareLastSync: new Date().toISOString() });
}
// Run once by hand to backfill the school year so far.
function backfillSquare() { syncSquare(120); }

// ------------------------------------------------------------------ emails
function sendConfirm_(m, s, slot, portal) {
  const crew = otherNames_(slot, m.email);
  const body = '<p>Hi ' + esc_(first_(m.name)) + ', you\'re on the schedule:</p>' + shiftBox_(s) +
    (crew ? '<p>Working with: ' + esc_(crew) + '</p>' : '') +
    '<p>The attached calendar file adds this shift to Apple Calendar or Outlook with reminders 3 days, 2 days, 1 day and 12 hours before. We\'ll also email you 48 and 24 hours ahead.</p>' +
    '<p style="color:#4d4d4d;font-size:14px">Can\'t make it? Drop it in the portal at least 72 hours ahead; the portal will have you email a manager. Inside 72 hours, request cover instead.</p>';
  const up = m.fromWaitlist ? 'You got a spot off the waitlist: ' : m.viaTrade ? 'Traded shift: ' : 'You\'re on: ';
  send_({ to: m.email, subject: up + s.label + ', ' + niceDate_(s.date), html: card_(m.fromWaitlist ? 'You\'re off the waitlist' : 'Shift confirmed', body, 'View my shifts', portal),
    attachments: [Utilities.newBlob(ics_(s, portal), 'text/calendar', 'n42-shift.ics')] });
}
function notifyManagers_(settings, m, s, slot) {
  const to = (settings.notifyEmails || []).join(','); if (!to) return;
  const count = Object.keys(slot.members || {}).length;
  send_({ to: to, subject: 'Sign-up: ' + m.name + ', ' + s.label + ' ' + niceDate_(s.date),
    html: card_('New sign-up', '<p><b>' + esc_(m.name) + '</b> (' + esc_(m.email) + ') picked up a shift.</p>' + shiftBox_(s) + '<p>Staffed: ' + count + ' of ' + (slot.capacity || '?') + '</p>', 'Open coverage', settings.portalUrl || PORTAL_URL) });
}
function sendReminder_(m, s, slot, portal, hours) {
  const crew = otherNames_(slot, m.email);
  send_({ to: m.email, subject: 'Reminder: ' + s.label + ' ' + (hours === 24 ? 'tomorrow' : 'in 2 days') + ', ' + fmt_(s.startStr),
    html: card_(hours === 24 ? 'Your shift is tomorrow' : 'Your shift is in 2 days', '<p>Hi ' + esc_(first_(m.name)) + ', quick reminder:</p>' + shiftBox_(s) + (crew ? '<p>Working with: ' + esc_(crew) + '</p>' : '') +
      (hours === 48 ? '<p style="color:#4d4d4d;font-size:14px">You\'re inside the 72-hour window, so if something comes up, use <b>Request cover</b> in the portal and email a manager.</p>' : '<p>Remember to clock in with UKG when you get there.</p>'), 'View my shifts', portal) });
}
function sendSurvey_(m, s, portal) {
  send_({ to: m.email, subject: 'How was your shift? ' + s.label + ', ' + niceDate_(s.date),
    html: card_('Thanks for working today', '<p>Hi ' + esc_(first_(m.name)) + ', thanks for your shift. Tell us how it went: how your crew was, whether we ran low on anything, and any ideas for the café. It takes 2 minutes.</p>' + shiftBox_(s), 'Give feedback', portal.replace(/#.*$/, '') + '#survey') });
}

// ------------------------------------------------------------------ helpers
function mailAddr_(list) {
  return String(list || '').split(',').map(function (a) {
    a = a.trim(); const at = a.lastIndexOf('@'); if (at < 0) return a;
    const dom = a.slice(at + 1).toLowerCase();
    return MAIL_DOMAIN_MAP[dom] ? a.slice(0, at + 1) + MAIL_DOMAIN_MAP[dom] : a;
  }).filter(String).join(',');
}
function send_(o) {
  const msg = { to: mailAddr_(o.to), subject: o.subject, htmlBody: o.html, name: FROM_NAME };
  if (o.cc) msg.cc = mailAddr_(o.cc); if (o.replyTo) msg.replyTo = mailAddr_(o.replyTo); if (o.attachments) msg.attachments = o.attachments;
  try { MailApp.sendEmail(msg); } catch (e) { console.error('Email failed: ' + o.subject + ' ' + e); }
}
function quotaOk_() { return MailApp.getRemainingDailyQuota() > 5; }
function card_(title, inner, cta, url) {
  return '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#4d4d4d;font-size:15px;line-height:1.55">' +
    '<div style="background:#cc0000;color:#fff;padding:14px 24px;font-weight:bold;font-size:18px;letter-spacing:.02em"><img src="' + PORTAL_URL + 'assets/n42-cafe-white.png" width="44" height="44" alt="" style="vertical-align:middle;margin-right:12px;border:0">N42° Café &amp; Shop</div>' +
    '<div style="border:1px solid #e0e0e0;border-top:0;padding:24px">' +
    '<h2 style="margin:0 0 14px;color:#000;font-size:20px;text-transform:uppercase">' + esc_(title) + '</h2>' + inner +
    (cta ? '<p style="margin:22px 0 4px"><a href="' + url + '" style="background:#cc0000;color:#fff;padding:12px 20px;text-decoration:none;font-weight:bold;font-size:13px;letter-spacing:.08em;text-transform:uppercase">' + esc_(cta) + '</a></p>' : '') +
    '</div><p style="font-size:11px;color:#999;letter-spacing:.12em;text-transform:uppercase;margin:14px 0">N42° Café &amp; Shop · Operated by Anchor Bay DECA</p></div>';
}
function shiftBox_(s) {
  return '<div style="border-left:3px solid #cc0000;background:#f5f5f5;padding:12px 16px;margin:12px 0"><b style="color:#000;text-transform:uppercase">' + esc_(s.label) + '</b><br>' +
    niceDate_(s.date) + ' · ' + fmt_(s.startStr) + ' to ' + fmt_(s.endStr) + '<br>N42° Café &amp; Shop, Anchor Bay High School</div>';
}
function ics_(s, portal) {
  const z = function (d) { return Utilities.formatDate(d, 'UTC', "yyyyMMdd'T'HHmmss'Z'"); };
  const alarms = REMINDERS_MIN.map(function (m) { return 'BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:N42 shift reminder\r\nTRIGGER:-PT' + m + 'M\r\nEND:VALARM'; }).join('\r\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//N42 Cafe//Email Robot//EN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', 'UID:' + s.id + '@n42cafe', 'DTSTAMP:' + z(new Date()),
    'DTSTART:' + z(s.start), 'DTEND:' + z(s.end), 'SUMMARY:N42° shift: ' + s.label, 'LOCATION:N42° Café & Shop\\, Anchor Bay High School',
    'DESCRIPTION:Staff portal: ' + portal, alarms, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
function otherNames_(slot, email) {
  const m = slot.members || {}; return Object.keys(m).filter(function (u) { return m[u].email !== email; }).map(function (u) { return m[u].name; }).join(', ');
}
function first_(n) { return String(n || '').split(' ')[0]; }
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function at_(date, hhmm) { const p = date.split('-').map(Number), t = hhmm.split(':').map(Number); return new Date(p[0], p[1] - 1, p[2], t[0], t[1]); }
function addDays_(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function ymd_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }
function niceDate_(date) { return Utilities.formatDate(at_(date, '12:00'), TZ, 'EEE, MMM d'); }
function fmt_(hhmm) { let p = hhmm.split(':').map(Number), h = p[0] % 12 || 12; return h + ':' + ('0' + p[1]).slice(-2) + (p[0] >= 12 ? ' PM' : ' AM'); }

// ------------------------------------------------------------------ Firestore REST (uses this account's access)
function base_() { return 'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID + '/databases/(default)/documents'; }
function req_(method, url, body) {
  const r = UrlFetchApp.fetch(url, { method: method, contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, payload: body ? JSON.stringify(body) : undefined });
  const c = r.getResponseCode(); if (c === 404) return null;
  if (c >= 300) throw new Error('Firestore ' + c + ': ' + r.getContentText().slice(0, 300));
  return JSON.parse(r.getContentText() || '{}');
}
function dec_(v) {
  if ('stringValue' in v) return v.stringValue; if ('integerValue' in v) return Number(v.integerValue); if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue; if ('timestampValue' in v) return v.timestampValue; if ('nullValue' in v) return null;
  if ('mapValue' in v) { const o = {}, f = v.mapValue.fields || {}; Object.keys(f).forEach(function (k) { o[k] = dec_(f[k]); }); return o; }
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec_); return null;
}
function enc_(x) {
  if (x === null || x === undefined) return { nullValue: null }; if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (typeof x === 'string') return { stringValue: x }; if (Array.isArray(x)) return { arrayValue: { values: x.map(enc_) } };
  const f = {}; Object.keys(x).forEach(function (k) { f[k] = enc_(x[k]); }); return { mapValue: { fields: f } };
}
function docObj_(d) { const o = dec_({ mapValue: { fields: d.fields || {} } }); o._id = d.name.split('/').pop(); return o; }
function getDoc_(path) { const d = req_('get', base_() + '/' + path); return d ? docObj_(d) : null; }
function query_(coll, filters) {
  const ff = filters.map(function (f) { return { fieldFilter: { field: { fieldPath: f[0] }, op: f[1], value: enc_(f[2]) } }; });
  const where = ff.length === 1 ? ff[0] : { compositeFilter: { op: 'AND', filters: ff } };
  const sq = { from: [{ collectionId: coll }], limit: 2000 }; if (ff.length) sq.where = where;
  const res = req_('post', base_() + ':runQuery', { structuredQuery: sq }) || [];
  return res.filter(function (r) { return r.document; }).map(function (r) { return docObj_(r.document); });
}
function patch_(path, obj) {
  const mask = Object.keys(obj).map(function (k) { return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');
  const fields = {};
  Object.keys(obj).forEach(function (k) { // "a.b" writes a nested field
    const parts = k.split('.'); let f = fields;
    for (let i = 0; i < parts.length - 1; i++) { f[parts[i]] = f[parts[i]] || { mapValue: { fields: {} } }; f = f[parts[i]].mapValue.fields; }
    f[parts[parts.length - 1]] = enc_(obj[k]);
  });
  req_('patch', base_() + '/' + path + '?' + mask, { fields: fields });
}


// ------------------------------------------------------------------ Christmas card
// Runs inside tick(). On XMAS_CARD.date after fromHour it emails each account once (marked on users/{uid}),
// picking up where it left off on the next run if the daily email quota runs low.
function christmasCards_(portal) {
  if (!XMAS_CARD.approved) return;
  const now = new Date();
  const today = ymd_(now);
  if (today === XMAS_CARD.catchUp) { /* finish anyone the quota missed */ } else if (today !== XMAS_CARD.date || Number(Utilities.formatDate(now, TZ, 'H')) < XMAS_CARD.fromHour) return;
  query_('users', []).forEach(function (u) {
    if (!u.email || u[XMAS_CARD.flag] || !quotaOk_()) return;
    send_({ to: u.email, subject: 'Merry Christmas from N42° Café & Shop', html: xmasHtml_(first_(u.name) || 'there', portal) });
    const o = {}; o[XMAS_CARD.flag] = true; patch_('users/' + u._id, o);
  });
}
function previewChristmasCard() { // emails the card to you only, to see it in your inbox
  const me = Session.getEffectiveUser().getEmail();
  MailApp.sendEmail({ to: me, subject: '[Preview] Merry Christmas from N42° Café & Shop', htmlBody: xmasHtml_('Vivaan', PORTAL_URL), name: FROM_NAME });
}
function xmasHtml_(name, portal) {
  const dots = ['#cc0000', '#ffffff', '#e0a526', '#2f6fd6'];
  let lights = ''; for (let i = 0; i < 18; i++) lights += '<span style="display:inline-block;width:10px;height:10px;border-radius:50%;margin:0 6px;background:' + dots[i % 4] + '"></span>';
  return '<div style="background:#f4efe6;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">' +
    '<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,.08)">' +
      '<div style="background:#cc0000;padding:30px 24px 22px;text-align:center;color:#fff">' +
        '<img src="' + PORTAL_URL + 'assets/n42-cafe-white.png" width="84" height="84" alt="N42° Café &amp; Shop" style="border:0;display:block;margin:0 auto 14px">' +
        '<div style="font-size:12px;letter-spacing:.24em;text-transform:uppercase;opacity:.85">Happy holidays from N42°</div>' +
        '<div style="font-family:Georgia,\'Times New Roman\',serif;font-size:34px;line-height:1.15;margin-top:8px">Merry Christmas,<br>' + esc_(name) + '!</div>' +
      '</div>' +
      '<div style="background:#1f7a4d;padding:9px 0;text-align:center;line-height:10px">' + lights + '</div>' +
      '<div style="padding:28px 30px 8px;color:#3d3d3d;font-size:16px;line-height:1.6">' +
        '<p style="margin:0 0 14px">Whether you\'ve worked a dozen shifts or you\'re just getting started, thank you for being part of the N42° team this semester. Every early morning, every after-school rush and every drink you made helped turn our school store into a place students actually look forward to.</p>' +
        '<p style="margin:0 0 14px">Enjoy the break, get some rest, and spend time with the people you love. We\'ll see you back behind the counter on <b>Monday, January 4</b>.</p>' +
        '<p style="margin:22px 0 0">Happy holidays,<br><b style="color:#000">' + esc_(XMAS_CARD.signoff) + '</b></p>' +
      '</div>' +
      '<div style="padding:22px 30px 30px"><a href="' + portal + '" style="display:inline-block;background:#cc0000;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold;font-size:14px">Open the staff portal</a></div>' +
    '</div>' +
    '<p style="text-align:center;font-size:11px;color:#8a8a8a;letter-spacing:.12em;text-transform:uppercase;margin:16px 0 0">N42° Café &amp; Shop · Operated by Anchor Bay DECA</p>' +
  '</div>';
}


// ------------------------------------------------------------------ daily open-shifts email
// Runs inside tick(): once a day after fromHour, if any shift in the next daysAhead days has open spots,
// every account gets a list of those shifts (leaving out ones they're already on).
function openShiftsEmail_(settings, portal) {
  if (!OPEN_SHIFTS_EMAIL.approved || settings.openShiftEmails === false) return;
  const now = new Date(), today = ymd_(now), props = PropertiesService.getScriptProperties();
  if (today < OPEN_SHIFTS_EMAIL.startDate) return;
  if (Number(Utilities.formatDate(now, TZ, 'H')) < OPEN_SHIFTS_EMAIL.fromHour || props.getProperty('openShiftsSent') === today) return;
  const open = openShiftList_(settings, now);
  props.setProperty('openShiftsSent', today);
  if (!open.length) return;
  const signoffs = {}; query_('signoffs', []).forEach(function (d) { signoffs[d._id] = d; });
  query_('users', []).forEach(function (u) {
    if (!u.email || !quotaOk_()) return;
    const mine = open.filter(function (o) { return !o.members[u._id]; });
    if (!mine.length) return;
    const approved = !settings.requireChecklist || !!(signoffs[u._id] && signoffs[u._id]._approved);
    send_({ to: u.email, subject: openSubject_(mine), html: openShiftsHtml_(first_(u.name) || 'there', mine, approved, settings, portal) });
  });
}
function openShiftList_(settings, now) {
  const end = ymd_(addDays_(now, OPEN_SHIFTS_EMAIL.daysAhead));
  const slots = query_('slots', [['date', 'GREATER_THAN_OR_EQUAL', ymd_(now)], ['date', 'LESS_THAN_OR_EQUAL', end]]);
  const byId = {}; slots.forEach(function (x) { byId[x._id] = x; });
  const out = [];
  for (let d = 0; d <= OPEN_SHIFTS_EMAIL.daysAhead; d++) {
    const day = addDays_(now, d), date = ymd_(day), dow = Number(Utilities.formatDate(day, TZ, 'u')) % 7;
    if ((settings.closedDates || []).indexOf(date) >= 0) continue;
    (settings.templates || []).slice().sort(function (a, b) { return a.start < b.start ? -1 : 1; }).forEach(function (t) {
      if ((t.days || []).map(Number).indexOf(dow) < 0 || at_(date, t.start) <= now) return;
      const x = byId[date + '_' + t.id] || {}, members = x.members || {}, cap = Number(x.capacity || t.capacity);
      const left = cap - Object.keys(members).length;
      if (left > 0) out.push({ date: date, label: t.label, start: t.start, end: t.end, left: left, cap: cap, members: members });
    });
  }
  return out;
}
function openSubject_(list) {
  const spots = list.reduce(function (a, o) { return a + o.left; }, 0);
  return spots + ' open spot' + (spots === 1 ? '' : 's') + ' at N42° this week';
}
function openShiftsHtml_(name, list, approved, settings, portal) {
  const rows = list.map(function (o) {
    return '<tr><td style="padding:10px 12px;border-bottom:1px solid #eee;white-space:nowrap"><b style="color:#000">' + niceDate_(o.date) + '</b></td>' +
      '<td style="padding:10px 12px;border-bottom:1px solid #eee">' + esc_(o.label) + '<br><span style="color:#777;font-size:13px">' + fmt_(o.start) + ' to ' + fmt_(o.end) + '</span></td>' +
      '<td style="padding:10px 0 10px 12px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap"><span style="background:#fbe9e9;color:#cc0000;font-weight:bold;font-size:13px;padding:4px 10px;border-radius:999px">' + o.left + ' of ' + o.cap + ' open</span></td></tr>';
  }).join('');
  const inner = '<p style="margin:0 0 6px">Hi ' + esc_(name) + ',</p><p style="margin:0 0 14px">These shifts still need people. Grab one before they fill up.</p>' +
    '<table style="width:100%;border-collapse:collapse;font-size:15px">' + rows + '</table>' +
    '<p style="margin:16px 0 0;font-size:13px;color:#777">You can pick up to ' + (settings.maxShiftsPerWeek || 10) + ' shifts a week. Dropping a shift takes ' + (settings.dropCutoffHours || 72) + ' hours\' notice and an email or text to a manager.</p>' +
    (approved ? '' : '<p style="margin:10px 0 0;font-size:13px;color:#777"><b>Not approved yet?</b> You can pick shifts once Mr. Yono or Vivaan approves your onboarding.</p>');
  return card_('Open shifts this week', inner, 'Pick a shift', settings.portalUrl || portal);
}
function previewOpenShiftsEmail() { // emails today's version to you only
  const settings = getDoc_('config/settings') || {}, open = openShiftList_(settings, new Date());
  if (!open.length) { Logger.log('No open spots in the next ' + OPEN_SHIFTS_EMAIL.daysAhead + ' days, so nothing would send today.'); return; }
  MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: '[Preview] ' + openSubject_(open), htmlBody: openShiftsHtml_('Vivaan', open, false, settings, PORTAL_URL), name: FROM_NAME });
}
