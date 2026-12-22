// =====================================================================
// N42° Café & Shop Staff Portal: configuration
// This is the ONLY file you need to edit to go live.
// =====================================================================

// 1) Firebase web config (Firebase console > Project settings > Your apps > Web).
//    While apiKey still says PASTE_..., the site runs in DEMO MODE
//    (fake sign-in, data saved only in that one browser).
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyCjkYrhwrHm8UYTcrIMrmiqAeW1G_JhXPA",
  authDomain: "n42-staff-portal.firebaseapp.com",
  projectId: "n42-staff-portal",
  storageBucket: "n42-staff-portal.firebasestorage.app",
  messagingSenderId: "436295894767",
  appId: "1:436295894767:web:1e619f15e73318b81efd1a"
};

// 2) Sign-in buttons, in order. Use whichever system Anchor Bay school
//    accounts run on: "microsoft" (Outlook / Office 365) or "google".
//    Keeping both is fine; only school emails get in either way.
export const SIGN_IN_PROVIDERS = ["google"]; // Anchor Bay school accounts are Google
// Microsoft only: "organizations" works for any school/work account.
// For extra safety, replace with the district's tenant domain (ask IT).
export const MICROSOFT_TENANT = "organizations";

// 3) Optional: Google Calendar sync. Paste an OAuth Web Client ID from
//    Google Cloud (same project as Firebase). Leave as-is to hide the
//    Google Calendar button (Apple/Outlook calendar files still work).
export const GOOGLE_OAUTH_CLIENT_ID = "PASTE_GOOGLE_OAUTH_CLIENT_ID";
// Google sign-in button (works in iPhone Safari): the Firebase project's "Web client (auto created by
// Google Service)" ID from Google Cloud > APIs & Services > Credentials.
export const GOOGLE_SIGNIN_CLIENT_ID = "436295894767-27sgffkje68nhaks1r1kanln4vveclkm.apps.googleusercontent.com";

// 4) Only accounts from these domains can sign in.
//    Keep this list in sync with firestore.rules.
export const ALLOWED_DOMAINS = [
  "students.abs.misd.net",    // students
  "absstudents.abs.misd.net", // students (older format)
  "abs.misd.net"              // staff / advisors
];

// 5) Owners are always full administrators and can never be locked out.
//    Keep this list in sync with firestore.rules.
// Hiring: shown on the sign-in page until the posting closes.
// One-time closures added from code. They show as closed for everyone right away, and the first admin
// to open the portal saves them into Settings. After that, admins can reopen them like any closed day.
export const PENDING_CLOSURES = { "2026-12-15": "Café closed", "2027-01-18": "Martin Luther King Jr. Day" };

export const HIRING = {
  title: "Student School Store Associates (current students only)",
  jobId: "5912500",
  url: "https://www.schoolspring.com/",
  closes: "2027-06-04",
  who: "Open to current Anchor Bay High School CTE students approved by Mr. Yono."
};

export const OWNER_EMAILS = [
  "jainv0134@students.abs.misd.net",
  "jainv0134@absstudents.abs.misd.net",
  "jyono@abs.misd.net",
  "yonojacob@abs.misd.net"
];

// 6) Starting settings. After launch, managers change these inside the
//    portal (Manager tab), so you rarely need to touch this.
export const DEFAULT_SETTINGS = {
  windowWeeks: 4,           // how far ahead students can pick (2-4 weeks)
  maxShiftsPerWeek: 10,     // per student, per week (5 before + 5 after school)
  dropCutoffHours: 72,      // inside this window students request cover instead
  announcement: "Pick your shifts for the next four weeks. Dropping a shift takes at least 72 hours' notice and an email or text to a manager.",
  // Announcement banner shown at the top of every page. Managers edit it in Manager > Settings.
  banner: { on: true, tone: "info", text: "Welcome to the N42° Café & Shop Staff Portal! Watch this space for store updates, schedule changes and team news." },
  admins: [],               // extra manager emails (owners above are automatic)
  closedDates: [],          // "YYYY-MM-DD" days the café is closed
  closedReasons: {},        // { "YYYY-MM-DD": "Winter break" }
  // Who students must contact when they drop a shift (they pick one, by email or text).
  // Add a phone number to turn on texting for that person.
  dropRecipients: [
    { name: "Vivaan Jain", email: "jainv0134@absstudents.abs.misd.net", phone: "" },
    { name: "Mr. Yono", email: "jyono@abs.misd.net", phone: "" }
  ],
  // Who gets an email every time someone signs up
  notifyEmails: ["jainv0134@absstudents.abs.misd.net", "jyono@abs.misd.net"],
  managerEmailMode: "each", // "each" = an email per sign-up, "digest" = one daily summary, "off"
  dailyDigest: true,        // 7 PM email: tomorrow's roster + open spots this week
  surveyEnabled: true,      // feedback survey after every shift
  portalUrl: "https://vivaanjain0102-byte.github.io/n42-staff-portal/",            // your live link, used in emails (set in Manager > Settings)
  // Days: 1 = Monday ... 5 = Friday. Times are 24-hour.
  templates: [
    { id: "before", label: "Before School", days: [1,2,3,4,5], start: "06:10", end: "07:10", capacity: 4, checklist: "opening" },
    { id: "after",  label: "After School",  days: [1,2,3,4,5], start: "14:10", end: "16:10", capacity: 4, checklist: "closing" }
  ],
  resources: [],            // links managers add from Manager > Resources
  waitlistEnabled: true,    // "Join waitlist" on full shifts; first in line gets the next open spot
  tradesEnabled: true,      // staff can trade or give shifts directly to a coworker
  // New-hire checklist. Staff check items off; a manager signs off each one.
  // Starter list: edit it in Manager > Settings to match how N42° actually trains.
  checklist: [
    { id: "ukg", label: "Set up the UKG app and clock in once" },
    { id: "rules", label: "Read the shift rules (Resources)" },
    { id: "calendar", label: "Add shifts to your calendar" },
    { id: "sops", label: "Review the official N42° Café & Shop SOPs (Resources)" },
    { id: "drinks", label: "Make the core drinks with a trainer" }
  ],
  requireChecklist: true,   // true = staff can't pick shifts until Mr. Yono or Vivaan approves them
  payRate: 15,              // dollars per hour, for the pay estimates students see (UKG is the official record)
  // Opening / closing checklists the crew taps through during a shift.
  // Starter lists: edit them in Manager > Settings to match the real routine.
  openingChecklist: [
    { id: "unlock", label: "Unlock, lights on, open the register drawer" },
    { id: "machine", label: "Turn on and test the espresso machine" },
    { id: "pastry", label: "Set out pastries and check dates" },
    { id: "register", label: "Count the starting cash" },
    { id: "sign", label: "Put out the menu sign" }
  ],
  closingChecklist: [
    { id: "clean", label: "Clean the espresso machine and counters" },
    { id: "restock", label: "Restock cups, lids and napkins" },
    { id: "cash", label: "Count the drawer and log the total" },
    { id: "trash", label: "Take out trash and recycling" },
    { id: "lock", label: "Lights off, lock up" }
  ],
  txnsPerStaff: 25,         // for staffing suggestions: transactions one person can handle per shift
  staffOfMonth: null        // { month: "2026-12", uid, name, note } set from Manager > Staff
};
