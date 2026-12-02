// N42° Café & Shop: DECA SBE certification binder builder.
// Pulls evidence from the portal (staffing, sales, stock, feedback, onboarding),
// gives students the guideline prompts for every performance indicator, saves their
// writing as they go, and prints a manual in DECA's required order and format.
// Standards and indicators: DECA 2026-2027 SBE Chapter Certification and
// Re-Certification Guidelines (deca.org/sbe). Check them each year.

export const DEADLINE = "2027-01-14";
const SUBMIT_URL = "https://sbe.decaregistration.com";

const P = (id, name, prompt) => ({ id, name, prompt });

// Gold re-certification: 3 standards, 25-page body.
const RECERT = [
  { id: "psm", name: "Product/Service Management", pis: [
    P("psm-image", "Identify components of a retail image", "Describe how students, faculty, administration, the district and the community see N42°. Is it seen as community-, service- or price-oriented? Give examples, explain any image changes this year and the students' role in them."),
    P("psm-vendors", "Choose vendors", "What do students decide about vendors: adding new ones, trying new products, keeping or dropping current ones? Give specific examples of student decisions, how they affected operations and the challenges you hit."),
    P("psm-assort", "Plan merchandise assortment (e.g., styling, sizes, quantities, colors)", "Discuss the width, length, depth and consistency of the product line and the brand mix. Walk through how assortment is planned, how it affects operations and how students are involved."),
    P("psm-turn", "Determine stock turnover", "Give examples of stock turnover. Describe the student decisions and steps that prevent overstocking and understocking."),
    P("psm-reduce", "Plan reductions (e.g., anticipated markdowns, employee/other discounts, stock shortages)", "Describe student responsibilities in planning sales, discounts and markdowns. If N42° offers none, explain how it handles pricing and turnover challenges instead."),
  ] },
  { id: "price", name: "Pricing", pis: [
    P("price-scope", "Explain the nature and scope of the pricing function", "Give detailed examples of pricing strategies (seasonal, competitive, bundle, psychological, product-line, cost-based) and how they were implemented. Discuss their effect on sales and the students' roles, with timelines and tasks."),
    P("price-factors", "Explain factors affecting pricing decisions", "Explain how prices were set and how they affected the business. Include student pricing decisions across several products with the cost math: break-even point, ROI and markup. Evaluate what worked, what didn't and what students learned."),
  ] },
  { id: "promo", name: "Promotion", pis: [
    P("promo-plan", "Explain the nature of a promotional plan", "Describe this year's promotional objectives, the learning activities and tasks behind them, how the promotional budget was set and how it fits the promotional mix."),
    P("promo-visual", "Explain the use of visual merchandising in retailing", "How is visual merchandising used at N42°? Give the decisions, examples, why it matters and the students' roles."),
    P("promo-cross", "Use cross-merchandising techniques", "Describe specific cross-merchandising strategies and examples, with their impact. If one product dominates, explain how it could pair with another school organization's products."),
    P("promo-events", "Plan special events", "Describe every special event completed or planned this year and its impact on the business."),
    P("promo-track", "Identify ways to track marketing-communications activities", "Give examples of how students measured whether promotions worked, and what the students involved learned."),
  ] },
];

// Full gold certification: 10 standards, 50-page body.
const FULL = [
  { id: "fin", name: "Financial Analysis", note: "Required: include a copy of the SBE budget and copies of the financial records you use.", pis: [
    P("fin-role", "Explain the role of finance in business", "Explain how finance drives decisions at N42°: who manages money, how profit is used and how students take part."),
    P("fin-need", "Describe the need for financial information", "What financial information do managers need, how often, and which decisions does it drive? Use examples from this year."),
    P("fin-budget", "Describe the nature of budgets", "Explain how the budget is built, who is involved and how it is monitored. Include the budget itself (required)."),
    P("fin-decide", "Make responsible financial decisions", "Give specific financial decisions students made, the numbers behind them and the results."),
    P("fin-records", "Maintain the financial records", "Explain which financial records are kept, by whom and how often. Include copies (required)."),
    P("fin-tech", "Describe the use of technology in the financial-information management function", "Describe the technology used (Square POS, the staff portal, spreadsheets) and how it improves accuracy and decisions."),
  ] },
  { id: "ops", name: "Operations", pis: [
    P("ops-register", "Open/Close register/terminal", "Walk through how students open and close the register, count cash and reconcile with the POS."),
    P("ops-equip", "Follow instructions for use of equipment, tools and machinery", "Describe the equipment students use and how they are trained to use it safely and correctly."),
    P("ops-safety", "Describe health and safety regulations in business", "Explain the health, food-safety and workplace-safety rules N42° follows and how students apply them."),
    P("ops-security", "Explain routine security precautions", "Describe cash handling, locking up, access control and other security routines."),
  ] },
  { id: "mim", name: "Marketing-Information Management", pis: [
    P("mim-need", "Describe the need for marketing data", "Why does N42° collect marketing data, and which decisions has it changed?"),
    P("mim-data", "Identify data monitored for marketing decision-making", "List the data you monitor (sales by day part, transactions, customer counts, staff feedback, surveys) and how each is used."),
    P("mim-trends", "Track trends (e.g., social, buying, social media, advertising agency, etc.)", "Describe the trends students track and how the café responded to them."),
    P("mim-behavior", "Analyze customer behavior (e.g., media-consumption, buying, etc.)", "Analyze when, what and how customers buy, with data and examples."),
  ] },
  { id: "mp", name: "Market Planning", pis: [
    P("mp-profile", "Develop customer profile", "Describe N42°'s customers: students, staff and visitors, with size, habits and needs."),
    P("mp-analysis", "Conduct market analysis (market size, area, potential, etc.)", "Estimate market size, area and potential, and describe competitors."),
    P("mp-link", "Explain strategies for linking performance measures to financial outcomes", "Show how measures like staffing coverage, sales per student hour and checklist completion connect to financial results."),
  ] },
  { id: "psm", name: "Product/Service Management", pis: RECERT[0].pis.map((p) => ({ ...p, prompt: p.prompt.split(". ").slice(0, 2).join(". ") + "." })) },
  { id: "price", name: "Pricing", pis: RECERT[1].pis },
  { id: "dist", name: "Distribution/Channel Management", pis: [
    P("dist-service", "Explain the relationship between customer service and distribution", "Explain how getting products in stock and on the shelf affects customer service."),
    P("dist-receive", "Explain the receiving process", "Walk through how deliveries are received, checked, recorded and put away."),
    P("dist-counts", "Complete inventory counts", "Describe how and how often inventory is counted, and by whom."),
    P("dist-shrink", "Determine inventory shrinkage", "Explain how shrinkage is calculated, what it was and how it is reduced."),
  ] },
  { id: "promo", name: "Promotion", pis: RECERT[2].pis },
  { id: "sell", name: "Selling", pis: [
    P("sell-needs", "Determine customer/client needs", "How do staff figure out what a customer wants? Give examples."),
    P("sell-rel", "Establish relationship with customer/client", "How do staff build relationships with regulars and new customers?"),
    P("sell-suggest", "Demonstrate suggestion selling", "Give suggestion-selling examples and their effect on average ticket."),
    P("sell-docs", "Process sales documentation", "Describe receipts, POS records and end-of-day reports."),
    P("sell-returns", "Process returns/exchanges", "Explain the returns and exchanges policy and how staff handle them."),
  ] },
  { id: "hr", name: "Human Resources Management", pis: [
    P("hr-nature", "Discuss the nature of human resources management", "Explain how N42° recruits, schedules and manages its student staff, including the staffing portal's rules."),
    P("hr-env", "Foster \"right\" environment for employees", "Describe how the café builds a positive, fair workplace, with evidence from staff feedback."),
    P("hr-train", "Train staff", "Describe onboarding and ongoing training, and how training is checked and approved."),
    P("hr-assess", "Assess employee performance", "Explain how performance is measured (attendance, reliability, feedback) and recognized (Staff of the Month)."),
  ] },
];

export const MODES = {
  recert: { label: "Gold re-certification", short: "Re-certification", pages: 25, standards: RECERT },
  full: { label: "Gold certification (full)", short: "Full certification", pages: 50, standards: FULL },
};

const LINE_PX = 864; // 9in printable height at 96dpi (letter, 1in margins)

export function makeBinder(ctx) {
  const { S, h, money, render, toast, logo, store, report } = ctx;
  const B = { mode: "recert", data: null, photos: null, R: null, view: "edit", open: null, loading: false };

  const mode = () => MODES[B.mode];
  const allPis = () => mode().standards.flatMap((s) => s.pis);
  const text = (id) => B.data?.text?.[id] || "";
  const words = (t) => (String(t).trim().match(/\S+/g) || []).length;
  const meta = () => ({ chapter: "Anchor Bay DECA", state: "Michigan", sbe: "N42° Café & Shop", advisor: "Mr. Jacob Yono", advisorEmail: "jyono@abs.misd.net",
    category: "Food Operations", date: "", ...(B.data?.meta || {}) });
  const desc = () => B.data?.desc || {};
  const photosFor = (pi) => (B.photos || []).filter((p) => p.pi === pi);
  const daysLeft = () => Math.ceil((new Date(DEADLINE + "T23:59:00") - new Date()) / 864e5);

  async function load() {
    if (B.loading) return; B.loading = true;
    try {
      const [d, ph, R] = await Promise.all([store().getBinder(B.mode), store().listBinderPhotos(B.mode), B.R ? B.R : report()]);
      B.data = d || {}; B.photos = ph || []; B.R = R;
    } catch (e) { console.error(e); toast("Couldn't load the binder."); B.data = B.data || {}; B.photos = B.photos || []; }
    B.loading = false; render();
  }

  // ---------------------------------------------------------- evidence
  const T = (rows) => `<table class="evtbl"><tbody>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("")}</tbody></table>`;
  const list = (items) => items.length ? `<ul class="evlist">${items.map((i) => `<li>${h(i)}</li>`).join("")}</ul>` : "";
  function evidence(id) {
    const R = B.R; if (!R) return "";
    const st = S.settings, cl = (k) => (st[k] || []).map((i) => i.label);
    const weekly = R.weeks.length ? `<table class="evtbl wide"><thead><tr><th>Week of</th><th>Sales</th><th>Student hours</th></tr></thead><tbody>${R.weeks.map(([k, w]) => `<tr><td>${h(k)}</td><td>${money(w.sales)}</td><td>${Math.round(w.hours * 10) / 10}</td></tr>`).join("")}</tbody></table>` : "";
    const sales = R.txns ? T([["Sales, school year to date", money(R.sales)], ["Transactions", R.txns.toLocaleString()], ["Average ticket", money(R.ticket)], ["Sales per student hour", money(R.perHour)], ["Busiest shift", h(R.busiest)]]) : "";
    const stock = R.stockReports ? T([["Low-stock reports from staff", R.stockReports], ["Average days from report to restock", R.daysToRestock?.toFixed(1) ?? "–"], ["Shifts fully stocked (staff surveys)", R.stocked]]) + (R.stockItems?.length ? `<p class="evcap">Items most often reported low: ${h(R.stockItems.join(", "))}</p>` : "") : "";
    const feedback = R.responses ? T([["Post-shift surveys", R.responses], ["Average shift rating", R.overall?.toFixed(1) + " / 5"], ["Average crew rating", R.team?.toFixed(1) + " / 5"], ["Shifts fully stocked", R.stocked]]) : "";
    const staffing = T([["Shifts run", R.shifts], ["Positions filled", `${R.filled} of ${R.spots} (${R.coverage})`], ["Student staff", R.staff], ["Student hours worked", R.hours]]);
    const map = {
      "psm-turn": stock, "psm-assort": R.stockItems?.length ? `<p class="evcap">Products staff tracked on the low-stock board: ${h(R.stockItems.join(", "))}</p>` : "",
      "price-scope": sales, "price-factors": sales, "promo-track": weekly ? `<p class="evcap">Weekly sales, to compare against promotion and event dates:</p>${weekly}` : "", "promo-events": "",
      "fin-role": sales, "fin-need": sales, "fin-decide": sales, "fin-records": weekly ? `<p class="evcap">Weekly sales and labor record from the staff portal:</p>${weekly}` : "",
      "fin-tech": T([["Days of sales logged in the portal", R.days], ["Scheduling and timekeeping", "N42° staff portal and UKG"]]),
      "ops-register": list(cl("openingChecklist")) + list(cl("closingChecklist")) + (R.checklists !== "–" ? `<p class="evcap">Opening and closing checklist completion: ${R.checklists}</p>` : ""),
      "ops-equip": list(cl("openingChecklist")), "ops-security": list(cl("closingChecklist")),
      "mim-data": sales + feedback, "mim-behavior": sales, "mp-profile": R.customers ? T([["Customers counted", R.customers.toLocaleString()], ["Transactions", R.txns.toLocaleString()]]) : "",
      "mp-link": T([["Shift coverage", R.coverage], ["Sales per student hour", money(R.perHour)], ["Checklist completion", R.checklists], ["Attendance", R.attendance]]),
      "dist-counts": stock, "dist-shrink": "", "sell-suggest": R.txns ? T([["Average ticket", money(R.ticket)]]) : "", "sell-docs": sales,
      "hr-nature": staffing + T([["Booking window", `${st.windowWeeks} weeks ahead`], ["Weekly shift limit", st.maxShiftsPerWeek], ["Drop notice required", `${st.dropCutoffHours} hours, plus an email or text to a manager`], ["Trades and covers handled in the portal", `${R.trades} trades, ${R.covers} cover requests`]]),
      "hr-env": feedback, "hr-train": T([["Staff with approved onboarding", `${R.approvedN} of ${R.users} (${R.onboarding})`]]) + list(cl("checklist")),
      "hr-assess": T([["Attendance (marked shifts)", R.attendance], ["Late arrivals", R.late], ["No-shows", R.absent], ["Staff of the Month", st.staffOfMonth?.name ? h(st.staffOfMonth.name) : "–"]]),
    };
    return map[id] || "";
  }

  // ---------------------------------------------------------- editor
  function editorView() {
    const pis = allPis(), done = pis.filter((p) => words(text(p.id)) >= 60).length, m = meta(), d = desc(), dl = daysLeft();
    const est = estPages();
    return `<div class="binder">
      <div class="row gap no-print">${Object.entries(MODES).map(([k, v]) => `<button class="btn ${B.mode === k ? "" : "ghost"} sm" data-act="bx-mode" data-v="${k}">${v.label}</button>`).join("")}
        <span class="spacer"></span><button class="btn sm" data-act="bx-preview">Preview and save PDF</button></div>
      <div class="stats"><div class="stat ${dl < 14 ? "alert" : ""}"><b>${dl > 0 ? dl : 0}</b><span>Days until Jan 14 deadline</span></div>
        <div class="stat"><b>${done} / ${pis.length}</b><span>Indicators drafted</span></div>
        <div class="stat ${est > mode().pages ? "alert" : ""}"><b>~${est} / ${mode().pages}</b><span>Body pages (estimate)</span></div>
        <div class="stat"><b>${(B.photos || []).length}</b><span>Photos added</span></div></div>
      <div class="note big"><strong>How this works</strong><br>The portal fills in your data. Students write the story. Every indicator has DECA's prompt, the evidence the portal already has, and a box to write in. Writing saves when you click out of the box, so the whole team can work on it. Judges rate each indicator on <b>depth and evidence</b>, <b>student involvement</b> and <b>overall impression</b>, and gold needs every one at Proficient or better, so name the students and the decisions they made.</div>

      <details class="bx-card" ${B.open === "setup" ? "open" : ""} data-bx-open="setup"><summary><b>Title page and SBE description</b><span class="muted">${["target", "revenue", "mix", "location", "goals"].filter((k) => (d[k] || "").trim()).length} of 5 description topics</span></summary>
        <div class="grid2">
          ${[["chapter", "DECA chapter"], ["state", "State (for the footer)"], ["sbe", "SBE name"], ["advisor", "Chapter advisor"], ["advisorEmail", "Advisor email"], ["date", "Date on the title page"]].map(([k, l]) => `<label class="field"><span>${l}</span><input data-bx="meta.${k}" value="${h(m[k])}" ${k === "date" ? 'placeholder="January 2027"' : ""}></label>`).join("")}
          <label class="field"><span>Operation type</span><select data-bx="meta.category">${["Food Operations", "Retail Operations"].map((c) => `<option ${m.category === c ? "selected" : ""}>${c}</option>`).join("")}</select><small>Food if food and drinks are most of your items or sales.</small></label>
          ${[["target", "Target market"], ["revenue", "Revenue"], ["mix", "Product mix"], ["location", "Location"], ["goals", "Strategic goals for the school year"]].map(([k, l]) => `<label class="field wide"><span>${l}</span><textarea rows="2" data-bx="desc.${k}">${h(d[k])}</textarea>${k === "revenue" && B.R?.sales ? `<small>Portal sales so far this school year: ${money(B.R.sales)} across ${B.R.txns.toLocaleString()} transactions.</small>` : ""}</label>`).join("")}
          <div class="field wide"><span>SBE photo (required: a photo of your store)</span>${photoBlock("cover")}</div>
        </div></details>

      ${mode().standards.map((s, si) => `<h2 class="sub-h">${si + 1}. ${h(s.name)}</h2>${s.note ? `<p class="muted">${h(s.note)}</p>` : ""}
        ${s.pis.map((p) => { const w = words(text(p.id)), ev = evidence(p.id);
          return `<details class="bx-card" ${B.open === p.id ? "open" : ""} data-bx-open="${p.id}"><summary><b>${h(p.name)}</b><span class="bx-wc ${w >= 60 ? "ok" : ""}" id="wc-${p.id}">${w ? w + " words" : "Not started"}</span></summary>
            <p class="bx-prompt"><b>What DECA wants:</b> ${h(p.prompt)}</p>
            ${ev ? `<div class="bx-ev"><span class="mini-h">From the portal, school year to date</span>${ev}<p class="muted sm">This prints with the section. Explain what the numbers mean and what students did about them.</p></div>` : ""}
            <label class="field"><span>Written by students</span><textarea rows="9" data-bx="text.${p.id}" placeholder="Who did what, the decisions students made, the results and what you learned.">${h(text(p.id))}</textarea></label>
            ${photoBlock(p.id)}</details>`; }).join("")}`).join("")}

      <div class="note big"><strong>Before your advisor submits</strong><ul class="lowlist">
        <li>${done === pis.length ? "✓" : "○"} Every indicator written, with specific student names, decisions and results</li>
        <li>${(B.photos || []).some((p) => p.pi === "cover") ? "✓" : "○"} SBE photo added</li>
        ${B.mode === "full" ? "<li>○ Budget and financial records added under Financial Analysis (required)</li>" : ""}
        <li>${est <= mode().pages ? "✓" : "○"} Body is ${mode().pages} pages or fewer (check the PDF)</li>
        <li>○ Page numbers in the table of contents match the PDF</li>
        <li>○ Mr. Yono reviews it. Nothing can be added after submitting.</li>
        <li>○ Advisor submits at <a href="${SUBMIT_URL}" target="_blank" rel="noopener">sbe.decaregistration.com</a> by 11:59 PM, January 14, 2027, and pays the $25 fee</li></ul></div>
    </div>`;
  }
  function photoBlock(pi) {
    return `<div class="bx-photos">${photosFor(pi).map((p) => `<figure><img src="${p.data}" alt=""><figcaption><input data-bx-cap="${p.id}" value="${h(p.caption || "")}" placeholder="Caption"><button class="btn ghost sm" data-act="bx-delphoto" data-v="${p.id}">Remove</button></figcaption></figure>`).join("")}
      <label class="btn ghost sm bx-add">Add photo<input type="file" accept="image/*" data-bx-photo="${pi}" hidden></label></div>`;
  }

  // ---------------------------------------------------------- printable manual
  function para(t) { return String(t || "").split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean).map((x) => `<p>${h(x).replace(/\n/g, "<br>")}</p>`).join(""); }
  function figs(pi) { return photosFor(pi).map((p) => `<figure class="bfig"><img src="${p.data}" alt="${h(p.caption || "")}">${p.caption ? `<figcaption>${h(p.caption)}</figcaption>` : ""}</figure>`).join(""); }
  function docView() {
    const m = meta(), d = desc(), stds = mode().standards;
    return `<div class="row gap no-print"><button class="btn ghost sm" data-act="bx-edit">Back to editing</button><span class="spacer"></span>
        <span class="muted sm">Use Chrome on a computer, set paper to Letter and turn on headers and footers only if the page numbers don't appear.</span><button class="btn sm" data-act="bx-print">Save as PDF</button></div>
      <div class="bdoc" id="bdoc">
        <section class="bpage btitle">${logo()}<p class="bkicker">School-Based Enterprise Certification Program</p>
          <h1>${h(m.sbe)}</h1><dl>
          <div><dt>Level of certification desired</dt><dd>Gold${B.mode === "recert" ? " (Re-certification)" : ""}</dd></div>
          <div><dt>DECA chapter</dt><dd>${h(m.chapter)}</dd></div><div><dt>Chapter advisor</dt><dd>${h(m.advisor)}</dd></div>
          <div><dt>Advisor email</dt><dd>${h(m.advisorEmail)}</dd></div><div><dt>Date</dt><dd>${h(m.date || new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }))}</dd></div>
          <div><dt>Operation type</dt><dd>${h(m.category)}</dd></div></dl>${figs("cover")}</section>
        <section class="bpage bdesc"><h2>SBE Description</h2>${[["target", "Target market"], ["revenue", "Revenue"], ["mix", "Product mix"], ["location", "Location"], ["goals", "Strategic goals for the school year"]].map(([k, l]) => `<h3>${l}</h3>${para(d[k]) || '<p class="bmissing">Not written yet.</p>'}`).join("")}</section>
        <section class="bpage btoc"><h2>Table of Contents</h2><ol>${stds.map((s, i) => `<li><span>Standard ${i + 1}: ${h(s.name)}</span><i></i><b data-toc="${i}">–</b></li>`).join("")}</ol></section>
        <div class="bbody">${stds.map((s, i) => `<section class="bsec" data-sec="${i}"><h2>Standard ${i + 1}: ${h(s.name)}</h2>
          ${s.pis.map((p) => `<h3>${h(p.name)}</h3>${para(text(p.id)) || '<p class="bmissing">Not written yet.</p>'}${evidence(p.id) ? `<div class="bev">${evidence(p.id)}</div>` : ""}${figs(p.id)}`).join("")}</section>`).join("")}</div>
      </div>`;
  }
  // Page numbers: title, description and contents are pages 1-3; each standard starts on a new page.
  function numberPages() {
    const secs = [...document.querySelectorAll(".bsec")]; if (!secs.length) return;
    let page = 4; secs.forEach((s) => { const el = document.querySelector(`[data-toc="${s.dataset.sec}"]`); if (el) el.textContent = page; page += Math.max(1, Math.ceil(s.scrollHeight / LINE_PX)); });
  }
  function estPages() {
    // ~500 words of 12pt single-spaced text per page, plus room for evidence tables and photos
    const pis = allPis(); let pages = 0;
    for (const s of mode().standards) { let w = 0, extra = 0; for (const p of s.pis) { w += words(text(p.id)); extra += (evidence(p.id) ? 0.25 : 0) + photosFor(p.id).length * 0.35; } pages += Math.max(1, Math.ceil(w / 500 + extra)); }
    return pis.length ? pages : 0;
  }

  // ---------------------------------------------------------- saving
  async function saveField(path, value) {
    const [group, key] = path.split(".");
    B.data = B.data || {}; B.data[group] = { ...(B.data[group] || {}), [key]: value };
    try { await store().saveBinder(B.mode, { [group]: { [key]: value } }, S.user); }
    catch (e) { console.error(e); toast("Couldn't save. Check your connection and try again."); }
    if (group === "text") { const w = words(value), el = document.getElementById("wc-" + key); if (el) { el.textContent = w ? w + " words" : "Not started"; el.classList.toggle("ok", w >= 60); } }
  }
  async function addPhoto(pi, file) {
    try {
      const data = await shrink(file, 1100, 0.72);
      if (data.length > 700000) return toast("That photo is too large. Try a smaller one.");
      await store().addBinderPhoto(B.mode, { pi, data, caption: "" }, S.user);
      B.photos = await store().listBinderPhotos(B.mode); B.open = pi; render(); toast("Photo added.", "success");
    } catch (e) { console.error(e); toast("Couldn't add that photo."); }
  }
  function shrink(file, max, q) {
    return new Promise((res, rej) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { const r = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * r); c.height = Math.round(img.height * r); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", q)); };
      img.onerror = rej; img.src = url;
    });
  }

  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el.dataset.bx) return saveField(el.dataset.bx, el.value);
    if (el.dataset.bxPhoto && el.files?.[0]) { addPhoto(el.dataset.bxPhoto, el.files[0]); el.value = ""; return; }
    if (el.dataset.bxCap) { const p = (B.photos || []).find((x) => x.id === el.dataset.bxCap); if (p) { p.caption = el.value; store().captionBinderPhoto(p.id, el.value).catch(() => toast("Couldn't save the caption.")); } }
  });
  document.addEventListener("toggle", (e) => { const d = e.target; if (d.matches?.("details[data-bx-open]") && d.open) B.open = d.dataset.bxOpen; }, true);

  return {
    view() {
      if (!B.data && !B.loading) { load(); }
      if (!B.data || !B.R) return `<p class="muted">Building your binder…</p>`;
      if (B.view === "doc") { setTimeout(numberPages, 50); return docView(); }
      return editorView();
    },
    busy: () => !!document.activeElement?.closest?.(".binder"),
    async act(a, el) {
      if (a === "bx-mode") { B.mode = el.dataset.v; B.data = null; B.photos = null; B.open = null; render(); }
      else if (a === "bx-preview") { B.view = "doc"; render(); scrollTo(0, 0); }
      else if (a === "bx-edit") { B.view = "edit"; render(); }
      else if (a === "bx-print") { numberPages(); try { window.print(); } catch { toast("Printing isn't available here. Open the portal in Chrome on a computer."); } }
      else if (a === "bx-delphoto") { await store().deleteBinderPhoto(el.dataset.v); B.photos = (B.photos || []).filter((p) => p.id !== el.dataset.v); render(); }
    },
    reset() { B.R = null; B.data = null; B.photos = null; },
  };
}
