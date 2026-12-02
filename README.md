# N42° Café & Shop Staff Portal

The official staff portal for N42° Café & Shop: shift sign-up, onboarding, calendars, feedback and admin tools. Operated by Anchor Bay DECA.

**Shifts:** Before School 6:10–7:10 AM and After School 2:10–4:10 PM, Monday–Friday, 4 spots each. Students pick up to 10 a week, up to 4 weeks ahead.

---

## What it does

**For staff**
- **Schedule**: pick shifts week by week and see who you're working with. Shifts needing cover are marked. Full shifts have a **waitlist**: the first person in line gets the next open spot automatically.
- **Usual availability**: staff check the shifts they can usually work. Matching shifts get a **Usual** tag, one tap picks them all, and admins see who's available when filling gaps.
- **Trades**: swap a shift with a coworker or give it to them outright. Nothing changes until they accept.
- **Calendar**: monthly view of your shifts, open spots and days the café is closed.
- **My shifts**: drop (72+ hours ahead, with a required email or text to Vivaan or Mr. Yono), request cover (inside 72 hours), add shifts to Google, Apple or Outlook calendars, and give feedback after each shift.
- **Resources**: the new-hire checklist (staff check items off, a manager signs off each one) plus onboarding guides and links admins add.
- **Walkthrough**: first sign-in dims the page and points out each button. **Help** replays it.

**Emails (sent by the email robot, Part 4)**
- A confirmation for every shift picked, with a calendar file attached (reminders 3 days, 2 days, 1 day and 12 hours before)
- A sign-up alert to Vivaan and Mr. Yono (or one daily summary)
- Reminders 48 hours and 24 hours before every shift
- The required drop / cover email, from the student to the manager they picked, with the student CC'd (texts open in the student's Messages app instead)
- Trade requests and results, and a "you got a spot" email when someone moves up from a waitlist
- A feedback survey link after every shift
- A 7 PM summary: tomorrow's roster and this week's open spots

**New in this version**
- **Welcome screen** on first sign-in: "I'm new" or "I'm already on staff." Then the walkthrough runs, and new hires get the checklist right after it.
- **Onboarding approval:** new hires check off every item and submit. Vivaan and Mr. Yono get an email, then approve it or send it back with a note under Manager → Onboarding.
- **Opening and closing checklists:** on shift days, crew see a "Your shift today" card with the checklist, notes for the next crew, and a **Report low stock** button. Coverage shows each shift's completion.
- **Low-stock board** (Manager → Stock): items move from Reported to Ordered to Restocked. Low items from shift feedback land here automatically, and open items appear in the 7 PM summary.
- **Sales** (Manager → Sales): type in daily numbers, import a Square CSV, or let the email robot pull Square sales each evening. Includes staffing suggestions per weekday and shift.
- **SBE report** (Manager → SBE report): this month, last month or school year to date. Shows hours, coverage, attendance, sales per student hour, training, feedback and stock, plus a written summary, weekly chart, CSV export and print-to-PDF.
- **Install as an app:** "Install app" on My shifts. Works once the site is on GitHub Pages (https).

**For admins** (owners: jainv0134@absstudents.abs.misd.net and jyono@abs.misd.net)
- **Coverage**: add or remove anyone from any shift (even full ones), mark attendance (present, late, no-show), copy open shifts for the group chat, export CSV, and see every drop and cover request with the student's message
- **Feedback**: shift and crew ratings, what ran low, issues and ideas, CSV export
- **Staff**: **Staff of the Month** (ranked on attendance and feedback, you announce the winner and it shows on everyone's schedule), plus everyone's availability, shifts worked, late, no-shows and drops
- **Onboarding**: review each new hire's checklist and sign off items. Optional setting: no shift pickup until everything is signed off
- **Trades and waitlists** show on the Coverage tab
- **Shift times**, **Settings** (rules, admins, email recipients, closed days with reasons) and **Resources**
- Admins can drop their own shifts anytime with no email

---

## Files

| File | What it does |
|---|---|
| `index.html`, `css/`, `js/` | The site |
| `js/config.js` | **The only code file you edit**: Firebase keys, sign-in type, owners, starting settings |
| `firestore.rules` | Database security rules (paste into Firebase) |
| `apps-script/` | The email robot (paste into Google Apps Script) |
| `resources/` | Guides shown on the Resources tab |
| `assets/` | Put `n42-cafe-red.png` and `n42-cafe-white.png` here to replace the text logo |

---

## Part 1: GitHub (10 min)

1. On **github.com**: **+ → New repository** → name `n42-staff-portal` → **Public** → **Create repository**.
2. Click **uploading an existing file**, drag in **everything inside** the unzipped folder, **Commit changes**.
3. **Settings → Pages** → Source **Deploy from a branch**, Branch **main**, folder **/ (root)** → **Save**.
4. In 1–2 minutes your site is live at `https://YOUR-USERNAME.github.io/n42-staff-portal/` (demo mode).

## Part 2: Firebase: sign-in and the shared schedule (20 min)

1. **console.firebase.google.com** → **Create a project** (use the Google account you'll also use in Part 4).
2. **Build → Firestore Database → Create database** → `nam5 (United States)` → production mode. On the **Rules** tab, paste all of `firestore.rules` → **Publish**.
3. **Build → Authentication → Get started → Sign-in method**, then turn on the one that matches school accounts:
   - **Microsoft** (if school email is Outlook / Office 365): you need an app registration at **portal.azure.com → App registrations → New registration**. Choose "Accounts in any organizational directory", and paste the redirect URL Firebase shows you. Copy the Application (client) ID and a client secret (Certificates & secrets) back into Firebase.
   - **Google** (if school accounts are Google): just enable it.
4. **Authentication → Settings → Authorized domains** → add `YOUR-USERNAME.github.io`.
5. **Project settings → Your apps → `</>`** → register a web app → copy the config into `js/config.js` on GitHub (pencil icon → edit → commit).
6. In `config.js`, set `SIGN_IN_PROVIDERS` to `["microsoft"]`, `["google"]`, or both.
7. Open the site and sign in with an owner email. That creates the settings automatically.

## Part 3: Google Calendar sync (optional, 10 min)

Apple Calendar and Outlook work with no setup (calendar files). For automatic Google Calendar sync:
1. **console.cloud.google.com** → pick the Firebase project → **APIs & Services → Library** → enable **Google Calendar API**.
2. **OAuth consent screen** → External → app name "N42° Staff Portal" → add scope `.../auth/calendar.events` → **Publish app**.
3. **Credentials → Create credentials → OAuth client ID** → Web application → Authorized JavaScript origin `https://YOUR-USERNAME.github.io`.
4. Paste the Client ID into `GOOGLE_OAUTH_CLIENT_ID` in `config.js`.

Until Google verifies the app, students see a "Google hasn't verified this app" screen and tap **Advanced → Continue**, and only the first 100 people can connect. That's fine for café staff.

## Part 4: The email robot (15 min)

Free, runs on Google's servers every 5 minutes, sends every email listed above.
1. Go to **script.google.com** with the **same Google account that owns the Firebase project** → **New project** → name it "N42 Email Robot".
2. Paste `apps-script/Code.gs` over the default code. Fill in `PROJECT_ID` and `PORTAL_URL` at the top.
3. **Project Settings** (gear) → check **Show "appsscript.json"** → open it in the editor and paste `apps-script/appsscript.json`.
4. Choose **setup** in the function menu → **Run** → approve the permissions (Advanced → Go to N42 Email Robot).
5. In the portal: **Manager → Settings → Live portal link** → your link → **Save**. The Manager tab now shows **Email robot running**.

**Email limits:** a regular Gmail account can send to about 100 recipients a day; a Google Workspace account about 1,500. With 40 spots a week that's roughly 25–50 emails on a busy day. If you hit the limit, switch sign-up alerts to the daily summary in Settings.

Until the robot runs, the drop form opens a pre-filled email in the student's own mail app so the required email still gets sent.

## Part 5: Square sales sync (optional, 10 min)

Needs whoever owns the café's Square account (likely Mr. Yono or the school).
1. Sign in at **developer.squareup.com** with the café's Square account → **Create an application** (name it "N42 Staff Portal").
2. Switch to **Production**, copy the **Access token**, and under **Locations** copy the café's **Location ID**.
3. In your Apps Script project: **Project Settings → Script properties → Add**: `SQUARE_TOKEN` and `SQUARE_LOCATION_ID`.
4. Run `setup` again (it adds the 6 PM sync), then run `backfillSquare` once to pull the last 120 days.

The token stays inside Google's servers, never in the website. If Square isn't connected, use **Import Square CSV** (Square Dashboard → Transactions → Export → CSV) or type numbers in.

---

## Publishing it for real

Your GitHub link **is** published. Anyone you send it to can paste it into a browser and use it, as long as they sign in with a school account.

**Showing up in Google.** The site is set up to be found. In results it reads **"N42° Café & Shop Official Staffing Portal | Anchor Bay High School"** with a one-line description underneath. Google only sees the sign-in page; everything behind the school sign-in stays private. To get listed faster:
1. Go to **search.google.com/search-console**, add your site's address, and verify it (the "HTML tag" option: paste the tag Google gives you into `index.html`'s `<head>` on GitHub).
2. Use **URL inspection → Request indexing**. Listing usually takes a few days to a couple of weeks.
3. Link to the portal from somewhere Google already visits: the N42° Instagram bio, the Anchor Bay DECA site, or the school website. Links are what make it rank for searches like "N42 Cafe".
4. With a custom domain (below), change `og:image` in `index.html` to the full address of the logo (for example `https://staff.n42cafe.com/assets/n42-cafe-red.png`) so texted links show the roundel.

To make it official:
- **Custom address**: buy a domain like `n42cafe.com` (about $12/year from Namecheap, Cloudflare or Google), then in GitHub **Settings → Pages → Custom domain** enter `staff.n42cafe.com` and add the DNS record GitHub shows. Check **Enforce HTTPS**. Add the new domain to Firebase **Authorized domains** (and the Google OAuth origins).
- **Short link + QR code**: put a QR code by the register and in onboarding emails.
- **Get sign-off first**: show Mr. Yono and the district. The portal stores student names, school emails and schedules, so the district may want to review it, and **district IT has to allow the sign-in app** (Microsoft or Google). Ask them early; it's the step most likely to take time.

---

## Adding resources

- **Quick links:** Manager → Resources → **Add resource**.
- **Full guides:** add an `.html` file to `resources/` (copy `ukg-setup.html` as a template), then add an entry to `resources/index.json`:
  ```json
  { "id": "register-training", "title": "Running the register", "category": "Training",
    "summary": "Ring up orders, take cards, and close out.", "time": "10 min", "file": "register-training.html" }
  ```

## Texting a manager

Add phone numbers in **Manager → Settings → Drop contacts**, like `Vivaan Jain <jainv0134@absstudents.abs.misd.net> 586-555-0100`. Students then see an **Email / Text message** choice when they drop. Texts open in their own Messages app with the message filled in. Free systems can't send texts automatically. The portal still logs the drop and the message for admins.

## Keep in sync

Owner emails and school domains live in **both** `js/config.js` and `firestore.rules`. Change both, then re-publish the rules.

## Troubleshooting

- **Sign-in blocked / "needs admin approval"**: district IT must allow the app. Most likely blocker.
- **Popup closes, nothing happens**: add your site to Firebase **Authorized domains**.
- **"Email robot not detected"**: run `setup()` again in Apps Script and check **Executions** for errors (usually `PROJECT_ID` or the script running under a different Google account than the Firebase owner).
- **Google Calendar asks to reconnect**: Google ends access after about an hour; tapping Reconnect catches everything up.
