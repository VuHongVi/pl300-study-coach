// PL-300 Study Coach - front end. Every analytics event follows docs/01_tracking_plan.md.
(function () {
  "use strict";
  const CFG = window.APP_CONFIG;

  // ------------------------------------------------------------------ tracking
  function track(event, params) {
    const payload = Object.assign({ event: event, app_version: CFG.appVersion }, params || {});
    window.dataLayer.push(payload);
    if (CFG.debug) console.debug("[dataLayer]", payload);
  }
  function gtag() { window.dataLayer.push(arguments); }

  // ------------------------------------------------------------------ consent
  const banner = document.getElementById("consent");
  function storedConsent() { try { return localStorage.getItem("analytics_consent"); } catch (e) { return null; } }
  function setConsent(value) {
    try { localStorage.setItem("analytics_consent", value); } catch (e) { /* private mode: ask again next time */ }
    gtag("consent", "update", { analytics_storage: value });
    track("consent_updated", { analytics_consent: value });
    if (value === "granted") window.loadGTM();  // GTM replays the dataLayer pushed so far
    banner.hidden = true;
  }
  if (!storedConsent()) banner.hidden = false;
  document.getElementById("consent-accept").addEventListener("click", () => setConsent("granted"));
  document.getElementById("consent-decline").addEventListener("click", () => setConsent("denied"));
  document.getElementById("consent-reopen").addEventListener("click", (e) => { e.preventDefault(); banner.hidden = false; });

  // ------------------------------------------------------------------ account (Supabase Auth)
  // A visitor gets an anonymous trial account the first time something needs saving. "Sign in with Google"
  // links Google to that same account, so the trial progress is kept and follows them to other devices.
  const sb = window.supabase && CFG.supabaseUrl
    ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { flowType: "pkce" } })
    : null;
  let user = null;
  let anonPending = null;
  const accountEl = document.getElementById("account");
  const authReady = sb
    ? sb.auth.getSession().then(({ data }) => { user = data.session ? data.session.user : null; })
    : Promise.resolve();

  function returnUrl() { return location.origin + location.pathname + location.hash; }

  async function ensureUser() {
    await authReady;
    if (user) return user;
    if (!anonPending) {
      anonPending = sb.auth.signInAnonymously().then(({ data, error }) => {
        anonPending = null;
        if (error) throw error;
        user = data.user;
        track("sign_up", { method: "anonymous" });
        return user;
      });
    }
    return anonPending;
  }

  async function signInWithGoogle() {
    await authReady;
    track("login_started", { method: "google" });
    // Trial account: attach Google to it. Otherwise (or if that Google account already exists) a normal sign-in.
    if (user && user.is_anonymous) {
      const { error } = await sb.auth.linkIdentity({ provider: "google", options: { redirectTo: returnUrl() } });
      if (!error) return;
    }
    await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: returnUrl() } });
  }

  function accountButton(label, onClick, cls) {
    const b = document.createElement("button");
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener("click", onClick);
    return b;
  }

  function renderAccount(note) {
    if (!sb) return;
    accountEl.innerHTML = "";
    const label = document.createElement("span");
    label.className = "who";
    if (user && !user.is_anonymous) {
      const meta = user.user_metadata || {};
      label.textContent = meta.full_name || meta.name || user.email || "Signed in";
      accountEl.append(label, accountButton("Sign out", async () => { await sb.auth.signOut(); }, "secondary"));
    } else {
      label.textContent = user ? "Trial account" : "Not signed in";
      label.title = "Progress is saved to a trial account on this browser. Sign in with Google to keep it on any device.";
      accountEl.append(label, accountButton("Sign in with Google", signInWithGoogle));
    }
    if (note) {
      const n = document.createElement("span");
      n.className = "note";
      n.textContent = note;
      accountEl.appendChild(n);
    }
  }

  if (sb) {
    // Coming back from Google: Supabase reports a failed link in the URL (?error_code=identity_already_exists).
    const back = new URLSearchParams(location.search);
    if (back.get("error_code") === "identity_already_exists") {
      history.replaceState(null, "", location.pathname + location.hash);
      sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: returnUrl() } });
    } else if (back.get("error")) {
      history.replaceState(null, "", location.pathname + location.hash);
      track("error_shown", { error_type: "sign_in", provider: "google" });
      authReady.then(() => renderAccount("Google sign-in did not finish. Please try again."));
    }
    sb.auth.onAuthStateChange((event, session) => {
      const before = user;
      user = session ? session.user : null;
      if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        if (user && !user.is_anonymous && (!before || before.is_anonymous)) track("login", { method: "google" });
        if (location.search.includes("code=")) history.replaceState(null, "", location.pathname + location.hash);
      }
      renderAccount();
      // Supabase advises against awaiting its own calls inside this callback.
      if (currentView() === "progress") setTimeout(loadProgress, 0);
    });
    authReady.then(() => renderAccount());
  }

  // ------------------------------------------------------------------ router (hash-based single-page app)
  const TITLES = { ask: "Ask", quiz: "Quiz", progress: "Progress", about: "About" };
  function currentView() {
    const view = (location.hash.replace(/^#\//, "") || "ask").split("?")[0];
    return TITLES[view] ? view : "ask";
  }
  function route() {
    const name = currentView();
    document.querySelectorAll(".view").forEach((s) => { s.hidden = s.id !== "view-" + name; });
    document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("active", a.dataset.view === name));
    document.title = TITLES[name] + " - PL-300 Study Coach";
    track("virtual_page_view", { page_path: "/" + name, page_title: TITLES[name] });
    if (name === "quiz") startQuiz();
    if (name === "progress") loadProgress();
  }
  window.addEventListener("hashchange", route);

  // ------------------------------------------------------------------ skill area (client-side guess; the coach API will return its own)
  const AREAS = [
    ["manage_secure", /\b(workspace|row[- ]level security|\brls\b|gateway|scheduled refresh|sensitivity label|deployment pipeline|permission|share|publish|power bi service app)\b/i],
    ["prepare_data", /\b(power query|\bm\b language|transform|clean|merge|append|data source|dataflow|data profil|unpivot|null value)/i],
    ["model_data", /\b(relationship|dax|measure|calculated column|calculated table|star schema|cardinality|storage mode|directquery|filter context|row context|time intelligence|calculate\()/i],
    ["visualize_analyze", /\b(visual|report|chart|slicer|bookmark|drill[- ]?through|tooltip|key influencers|decomposition tree|theme|accessib|dashboard)/i],
  ];
  function skillArea(text) {
    for (const [area, re] of AREAS) if (re.test(text)) return area;
    return "other";
  }

  // ------------------------------------------------------------------ ask the coach
  const chat = document.getElementById("chat");
  const form = document.getElementById("ask-form");
  const box = document.getElementById("question");
  let questionIndex = 0;

  function bubble(cls, text) {
    const el = document.createElement("div");
    el.className = "msg " + cls;
    el.textContent = text;
    chat.appendChild(el);
    el.scrollIntoView({ behavior: "smooth", block: "end" });
    return el;
  }

  async function callCoach(question, area, deeper) {
    if (!CFG.coachApiUrl) {
      return { provider: "stub", model: "none", skill_area: area, input_tokens: 0, output_tokens: 0, is_fallback: 0,
        answer: "The AI coach goes live in week 2. This placeholder lets the tracking be tested end to end.",
        links: [{ title: "PL-300 study guide (Microsoft Learn)", url: "https://learn.microsoft.com/credentials/certifications/resources/study-guides/pl-300" }] };
    }
    const r = await fetch(CFG.coachApiUrl, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: question, skill_area: area, deeper: !!deeper }) });
    if (r.status === 429) throw Object.assign(new Error("rate limited"), { type: "rate_limit" });
    if (!r.ok) throw Object.assign(new Error("provider error"), { type: "provider" });
    return r.json();
  }

  function renderAnswer(res, question, area) {
    const el = bubble("bot", res.answer);
    if (res.links && res.links.length) {
      const list = document.createElement("div");
      list.className = "meta";
      list.append("Sources:");
      res.links.forEach((l) => {
        const a = document.createElement("a");
        a.href = l.url; a.textContent = l.title; a.target = "_blank"; a.rel = "noopener";
        a.addEventListener("click", () => {
          const u = new URL(l.url);
          track("doc_link_clicked", { link_domain: u.hostname, link_path: u.pathname.slice(0, 100), provider: res.provider });
        });
        list.appendChild(a);
      });
      el.appendChild(list);
    }
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.append("Was this helpful?");
    const rate = (rating) => () => {
      track("answer_rated", { rating: rating, provider: res.provider, model: res.model, skill_area: area });
      meta.textContent = rating === "helpful" ? "Thanks - noted as helpful." : "Thanks - noted as not helpful.";
    };
    [["Yes", "helpful"], ["No", "not_helpful"]].forEach(([label, value]) => {
      const b = document.createElement("button");
      b.className = "secondary"; b.textContent = label; b.addEventListener("click", rate(value));
      meta.appendChild(b);
    });
    const more = document.createElement("button");
    more.className = "secondary"; more.textContent = "Explain in more depth";
    more.addEventListener("click", () => {
      track("explain_more_clicked", { provider: res.provider, skill_area: area });
      ask(question, true);
    });
    meta.appendChild(more);
    el.appendChild(meta);
  }

  async function ask(question, deeper) {
    const area = skillArea(question);
    questionIndex += 1;
    track("question_asked", { question_length: question.length, question_index: questionIndex, skill_area: area });
    const t0 = performance.now();
    try {
      const res = await callCoach(question, area, deeper);
      const latency = Math.round(performance.now() - t0);
      track("answer_received", {
        provider: res.provider, model: res.model, latency_ms: latency, answer_length: (res.answer || "").length,
        doc_links: (res.links || []).length, input_tokens: res.input_tokens || 0, output_tokens: res.output_tokens || 0,
        skill_area: res.skill_area || area, is_fallback: res.is_fallback ? 1 : 0,
      });
      renderAnswer(res, question, res.skill_area || area);
    } catch (err) {
      const type = err.type || (err.name === "AbortError" ? "timeout" : "network");
      track("error_shown", { error_type: type, provider: "unknown" });
      bubble("bot", "Sorry - the coach could not answer (" + type + "). Please try again.");
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = box.value.trim();
    if (!q) return;
    bubble("user", q);
    box.value = "";
    ask(q, false);
  });

  // ------------------------------------------------------------------ quiz (question bank: site/data/questions.json)
  // 486 exam-style questions in five formats (single, multi, order, yesno, dropdown), tagged by exam domain
  // and Microsoft Learn module. Practice mode checks each answer; exam mode is timed and scored at the end.
  const DOMAINS = {
    prepare: { area: "prepare_data", label: "Prepare the data" },
    model: { area: "model_data", label: "Model the data" },
    visualize: { area: "visualize_analyze", label: "Visualize and analyze the data" },
    manage: { area: "manage_secure", label: "Manage and secure Power BI" },
  };
  const TYPE_HINT = {
    single: "Choose one answer.",
    multi: "Choose {n} answers.",
    order: "Put {n} actions in the right order: click them in sequence.",
    yesno: "Answer Yes or No for each statement.",
    dropdown: "Choose the right option for each blank.",
  };
  const EXAM_SECONDS_PER_QUESTION = 120;
  const PASS_PCT = 70;
  const quizEl = document.getElementById("quiz");
  let bank = null;           // { questions, cases, paths, moduleTitle }
  let session = null;        // the running quiz, or null
  let history = { last: {}, flags: new Set() };
  let showVi = false;

  async function loadBank() {
    if (bank) return bank;
    const r = await fetch("data/questions.json?v=" + CFG.appVersion);
    if (!r.ok) throw new Error("question bank " + r.status);
    const d = await r.json();
    const moduleTitle = {};
    d.paths.forEach((p) => p.modules.forEach((m) => { moduleTitle[m.id] = m.title; }));
    bank = { questions: d.questions, cases: Object.fromEntries(d.cases.map((c) => [c.id, c])), paths: d.paths, moduleTitle };
    return bank;
  }

  // The learner's last result per question and their flags, from Supabase (empty before the first save).
  async function loadHistory() {
    history = { last: {}, flags: new Set() };
    if (!sb) return;
    await authReady;
    if (!user) return;
    const [attempts, flags] = await Promise.all([
      sb.from("quiz_attempts").select("question_id,is_correct,created_at").order("created_at", { ascending: true }).limit(5000),
      sb.from("flags").select("question_id"),
    ]);
    (attempts.data || []).forEach((a) => { history.last[a.question_id] = a.is_correct; });
    (flags.data || []).forEach((f) => history.flags.add(f.question_id));
  }

  // Tiny, safe Markdown for the explanations: escape first, then **bold**, `code`, lists and line breaks.
  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function inline(s) { return esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>"); }
  function mdEl(tag, cls, text) { const e = el(tag, cls); e.innerHTML = inline(text); return e; }
  function md(text) {
    const out = []; let list = null;
    String(text || "").split("\n").forEach((line) => {
      const m = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);
      if (m) { if (!list) { list = []; out.push(list); } list.push(inline(m[1])); return; }
      list = null;
      if (line.trim()) out.push("<p>" + inline(line) + "</p>");
    });
    return out.map((x) => (Array.isArray(x) ? "<ul>" + x.map((li) => "<li>" + li + "</li>").join("") + "</ul>" : x)).join("");
  }

  // One row per answer in quiz_attempts; Row Level Security fills and checks user_id.
  async function saveAttempt(row) {
    if (!sb) return;
    try {
      await ensureUser();
      const { error } = await sb.from("quiz_attempts").insert(row);
      if (error) throw error;
    } catch (e) {
      track("error_shown", { error_type: "save_failed", provider: "supabase" });
      console.warn("[progress] attempt not saved", e);
    }
  }

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // ---------------------------------------------------------------- setup screen
  async function startQuiz() {
    if (session && !session.finished) { renderQuestion(); return; }
    quizEl.innerHTML = "";
    quizEl.append(el("p", "muted", "Loading the question bank..."));
    try {
      await Promise.all([loadBank(), loadHistory()]);
    } catch (e) {
      track("error_shown", { error_type: "bank_load", provider: "site" });
      quizEl.innerHTML = ""; quizEl.append(el("p", "error", "Could not load the questions. Please reload the page."));
      return;
    }
    renderSetup();
  }

  function selectField(id, label, options) {
    const wrap = el("label", "field");
    wrap.append(el("span", null, label));
    const s = document.createElement("select");
    s.id = id;
    options.forEach(([value, text]) => { const o = document.createElement("option"); o.value = value; o.textContent = text; s.appendChild(o); });
    wrap.appendChild(s);
    return [wrap, s];
  }

  function renderSetup() {
    quizEl.innerHTML = "";
    const form = el("div", "setup");
    const [dWrap, dSel] = selectField("q-domain", "Exam domain",
      [["all", "All domains"]].concat(Object.entries(DOMAINS).map(([k, v]) => [k, v.label])));
    const [mWrap, mSel] = selectField("q-module", "Learn module", [["all", "All modules"]]);
    const [pWrap, pSel] = selectField("q-pool", "Questions",
      [["all", "All"], ["new", "Not answered yet"], ["wrong", "Answered wrong last time"], ["flagged", "Flagged"]]);
    const [lWrap, lSel] = selectField("q-length", "Length", [["10", "10"], ["20", "20"], ["30", "30"], ["all", "All matching"]]);
    const [xWrap, xSel] = selectField("q-mode", "Mode",
      [["practice", "Practice: check each answer"], ["exam", "Exam: timed, " + PASS_PCT + "% to pass"]]);
    const count = el("p", "muted small");
    const start = accountButton("Start", () => {
      const pool = matching();
      if (!pool.length) return;
      const n = lSel.value === "all" ? pool.length : Math.min(pool.length, Number(lSel.value));
      beginSession(shuffle(pool.slice()).slice(0, n), {
        mode: xSel.value, pool: pSel.value, domain: dSel.value, module: mSel.value,
      });
    });

    const modulesFor = (domain) => {
      const ids = new Set(bank.questions.filter((q) => domain === "all" || q.domain === domain).map((q) => q.module));
      return [...ids].sort().map((id) => [id, id + " - " + (bank.moduleTitle[id] || id)]);
    };
    const fillModules = () => {
      mSel.innerHTML = "";
      [["all", "All modules"]].concat(modulesFor(dSel.value)).forEach(([v, t]) => {
        const o = document.createElement("option"); o.value = v; o.textContent = t; mSel.appendChild(o);
      });
    };
    function matching() {
      return bank.questions.filter((q) =>
        (dSel.value === "all" || q.domain === dSel.value) &&
        (mSel.value === "all" || q.module === mSel.value) &&
        (pSel.value === "all" ||
          (pSel.value === "new" && !(q.id in history.last)) ||
          (pSel.value === "wrong" && history.last[q.id] === false) ||
          (pSel.value === "flagged" && history.flags.has(q.id))));
    }
    const refresh = () => {
      const n = matching().length;
      count.textContent = n + " matching question" + (n === 1 ? "" : "s") + ".";
      start.disabled = n === 0;
    };
    dSel.addEventListener("change", () => { fillModules(); refresh(); });
    [mSel, pSel].forEach((s) => s.addEventListener("change", refresh));
    fillModules(); refresh();

    const answered = Object.keys(history.last).length;
    form.append(dWrap, mWrap, pWrap, lWrap, xWrap);
    quizEl.append(
      el("p", "muted small", bank.questions.length + " questions in the bank" +
        (answered ? ", " + answered + " answered so far." : ".")),
      form, count, start);
  }

  // ---------------------------------------------------------------- running a quiz
  function beginSession(questions, opts) {
    session = {
      id: crypto.randomUUID(), questions, opts, i: 0, answers: [], started: performance.now(),
      deadline: opts.mode === "exam" ? Date.now() + questions.length * EXAM_SECONDS_PER_QUESTION * 1000 : null,
      finished: false,
    };
    if (sb) ensureUser().catch(() => {});
    const area = opts.domain === "all" ? "mixed" : DOMAINS[opts.domain].area;
    track("quiz_started", { skill_area: area, quiz_length: questions.length, quiz_mode: opts.mode,
      pool: opts.pool, module: opts.module });
    if (session.deadline) tickTimer();
    renderQuestion();
  }

  function updateTimer() {
    if (!session || !session.deadline) return 1;
    const left = Math.max(0, session.deadline - Date.now());
    const t = document.getElementById("q-timer");
    if (t) t.textContent = Math.floor(left / 60000) + ":" + String(Math.floor(left / 1000) % 60).padStart(2, "0");
    return left;
  }
  function tickTimer() {  // one loop per exam session
    if (!session || session.finished || !session.deadline) return;
    if (updateTimer() === 0) { finishSession(true); return; }
    setTimeout(tickTimer, 1000);
  }

  function renderQuestion() {
    const q = session.questions[session.i];
    const dom = DOMAINS[q.domain];
    session.shown = performance.now();
    session.response = initialResponse(q);
    quizEl.innerHTML = "";

    const bar = el("div", "q-bar");
    bar.append(el("span", "tag", "Question " + (session.i + 1) + " / " + session.questions.length + " - " + dom.label +
      " - " + q.module + " " + (bank.moduleTitle[q.module] || "")));
    const tools = el("span", "q-tools");
    if (session.deadline) { const t = el("span", "timer"); t.id = "q-timer"; tools.appendChild(t); }
    const flagged = history.flags.has(q.id);
    tools.append(
      accountButton(showVi ? "English" : "Tiếng Việt", () => { showVi = !showVi; renderQuestion(); }, "secondary"),
      accountButton(flagged ? "Flagged" : "Flag", () => toggleFlag(q), flagged ? "flagged" : "secondary"));
    bar.appendChild(tools);
    quizEl.appendChild(bar);
    updateTimer();

    const card = el("div", "quiz-q");
    if (q.case && bank.cases[q.case]) {
      const c = bank.cases[q.case];
      const det = document.createElement("details");
      det.className = "case";
      det.append(el("summary", null, "Case study: " + c.title));
      det.insertAdjacentHTML("beforeend", md(showVi && c.body_vi ? c.body_vi : c.body_en));
      card.appendChild(det);
    }
    const stem = el("div", "text");
    stem.innerHTML = md(showVi && q.stem_vi ? q.stem_vi : q.stem);
    card.appendChild(stem);
    if (q.code) card.appendChild(el("pre", "code", q.code));
    const n = q.type === "multi" || q.type === "order" ? q.answer.length : 0;
    card.appendChild(el("p", "muted small", TYPE_HINT[q.type].replace("{n}", n)));
    const body = el("div", "answer-area");
    card.appendChild(body);
    renderAnswerInputs(q, body, false);
    quizEl.appendChild(card);

    const actions = el("div", "q-actions");
    const last = session.i === session.questions.length - 1;
    if (session.opts.mode === "practice") {
      actions.appendChild(accountButton("Check", () => submitAnswer(q, card, actions)));
    } else {
      actions.appendChild(accountButton(last ? "Finish" : "Next", () => { submitAnswer(q, card, actions); }));
    }
    actions.appendChild(accountButton("End quiz", () => finishSession(false), "secondary"));
    quizEl.appendChild(actions);
  }

  function initialResponse(q) {
    if (q.type === "yesno") return q.statements.map(() => null);
    if (q.type === "dropdown") return q.blanks.map(() => null);
    return [];
  }

  function optionButton(text, selected, onClick, disabled) {
    const b = document.createElement("button");
    b.className = "opt" + (selected ? " selected" : "");
    b.innerHTML = inline(text);
    b.disabled = !!disabled;
    b.addEventListener("click", onClick);
    return b;
  }

  // Draws the inputs for one question. With `review`, shows the learner's answer against the correct one.
  function renderAnswerInputs(q, box, review, response) {
    const resp = response || session.response;
    box.innerHTML = "";
    const redraw = () => renderAnswerInputs(q, box, review, response);
    if (q.type === "single" || q.type === "multi") {
      const list = el("div", "options");
      q.options.forEach((o) => {
        const chosen = resp.includes(o.id);
        const b = optionButton(o.id + ". " + o.text, chosen, () => {
          if (q.type === "single") resp.splice(0, resp.length, o.id);
          else if (chosen) resp.splice(resp.indexOf(o.id), 1); else resp.push(o.id);
          redraw();
        }, review);
        if (review) b.classList.add(q.answer.includes(o.id) ? "correct" : chosen ? "wrong" : "plain");
        list.appendChild(b);
      });
      box.appendChild(list);
    } else if (q.type === "order") {
      const seq = el("ol", "sequence");
      resp.forEach((id, k) => {
        const o = q.options.find((x) => x.id === id);
        const li = mdEl("li", review ? (q.answer[k] === id ? "correct" : "wrong") : null, o.text);
        if (!review) { li.title = "Click to remove"; li.addEventListener("click", () => { resp.splice(k, 1); redraw(); }); }
        seq.appendChild(li);
      });
      if (!resp.length) seq.appendChild(el("li", "placeholder", "Your sequence appears here."));
      const list = el("div", "options");
      q.options.filter((o) => !resp.includes(o.id)).forEach((o) => {
        list.appendChild(optionButton(o.text, false, () => { if (resp.length < q.answer.length) { resp.push(o.id); redraw(); } },
          review || resp.length >= q.answer.length));
      });
      box.append(seq, list);
      if (review) {
        const right = el("ol", "sequence key");
        q.answer.forEach((id) => right.appendChild(mdEl("li", "correct", q.options.find((x) => x.id === id).text)));
        box.append(el("p", "muted small", "Correct order:"), right);
      }
    } else if (q.type === "yesno") {
      q.statements.forEach((s, k) => {
        const row = el("div", "statement");
        row.appendChild(mdEl("div", null, showVi && s.text_vi ? s.text_vi : s.text));
        const btns = el("div", "yn");
        [["Yes", true], ["No", false]].forEach(([label, v]) => {
          const b = optionButton(label, resp[k] === v, () => { resp[k] = v; redraw(); }, review);
          if (review && resp[k] === v) b.classList.add(v === s.answer ? "correct" : "wrong");
          if (review && v === s.answer && resp[k] !== v) b.classList.add("correct");
          btns.appendChild(b);
        });
        row.appendChild(btns);
        box.appendChild(row);
      });
    } else if (q.type === "dropdown") {
      q.blanks.forEach((b, k) => {
        const row = el("label", "blank");
        row.appendChild(el("span", "code-label", b.label));
        const s = document.createElement("select");
        s.disabled = review;
        const ph = document.createElement("option"); ph.value = ""; ph.textContent = "Select..."; s.appendChild(ph);
        b.options.forEach((t, j) => { const o = document.createElement("option"); o.value = j; o.textContent = t; s.appendChild(o); });
        s.value = resp[k] === null ? "" : String(resp[k]);
        s.addEventListener("change", () => { resp[k] = s.value === "" ? null : Number(s.value); });
        row.appendChild(s);
        if (review) row.appendChild(el("span", resp[k] === b.answer ? "correct" : "wrong",
          resp[k] === b.answer ? "Correct" : "Answer: " + b.options[b.answer]));
        box.appendChild(row);
      });
    }
  }

  function isComplete(q, r) {
    if (q.type === "single") return r.length === 1;
    if (q.type === "multi") return r.length > 0;
    if (q.type === "order") return r.length === q.answer.length;
    return r.every((x) => x !== null);
  }
  function isCorrect(q, r) {
    if (q.type === "single" || q.type === "order") return r.join() === q.answer.join();
    if (q.type === "multi") return r.slice().sort().join() === q.answer.slice().sort().join();
    if (q.type === "yesno") return q.statements.every((s, k) => r[k] === s.answer);
    return q.blanks.every((b, k) => r[k] === b.answer);
  }

  function submitAnswer(q, card, actions) {
    const r = session.response;
    if (!isComplete(q, r)) { flash(actions, "Please complete your answer first."); return; }
    const correct = isCorrect(q, r);
    const ms = Math.round(performance.now() - session.shown);
    session.answers.push({ q, response: r.slice(), correct, ms });
    const area = DOMAINS[q.domain].area;
    track("quiz_answered", { skill_area: area, question_type: q.type, module: q.module, quiz_mode: session.opts.mode,
      is_correct: correct ? 1 : 0, time_to_answer_ms: ms, question_id: q.id });
    saveAttempt({ session_id: session.id, question_id: q.id, skill_area: area, module: q.module, question_type: q.type,
      mode: session.opts.mode, is_correct: correct, time_to_answer_ms: ms });
    history.last[q.id] = correct;
    const last = session.i === session.questions.length - 1;
    if (session.opts.mode === "exam") { if (last) finishSession(false); else { session.i += 1; renderQuestion(); } return; }

    // Practice: show the result and the explanation, then Next.
    renderAnswerInputs(q, card.querySelector(".answer-area"), true, r);
    card.appendChild(explanation(q, correct));
    actions.innerHTML = "";
    actions.append(accountButton(last ? "See results" : "Next question", () => {
      if (last) finishSession(false); else { session.i += 1; renderQuestion(); }
    }), accountButton("End quiz", () => finishSession(false), "secondary"));
  }

  function flash(box, text) {
    const old = box.querySelector(".error"); if (old) old.remove();
    box.appendChild(el("span", "error", text));
  }

  function explanation(q, correct) {
    const box = el("div", "explain " + (correct ? "ok" : "ko"));
    box.appendChild(el("strong", null, correct ? "Correct" : "Not quite"));
    const ex = el("div"); ex.innerHTML = md(q.explain_vi); box.appendChild(ex);
    if (q.tip_vi) { const tip = el("div", "tip"); tip.innerHTML = "<strong>Mẹo thi:</strong> " + md(q.tip_vi); box.appendChild(tip); }
    if (q.ref && q.ref.url) {
      const a = document.createElement("a");
      a.href = q.ref.url; a.target = "_blank"; a.rel = "noopener";
      a.textContent = "Microsoft Learn: " + q.ref.title;
      a.addEventListener("click", () => {
        const u = new URL(q.ref.url);
        track("doc_link_clicked", { link_domain: u.hostname, link_path: u.pathname.slice(0, 100), provider: "quiz" });
      });
      box.appendChild(a);
    }
    return box;
  }

  async function toggleFlag(q) {
    const on = !history.flags.has(q.id);
    if (on) history.flags.add(q.id); else history.flags.delete(q.id);
    track("question_flagged", { question_id: q.id, skill_area: DOMAINS[q.domain].area, flagged: on ? 1 : 0 });
    if (session && !session.finished) {
      const btn = [...quizEl.querySelectorAll(".q-tools button")].pop();
      if (btn) { btn.textContent = on ? "Flagged" : "Flag"; btn.className = on ? "flagged" : "secondary"; }
    }
    if (!sb) return;
    try {
      await ensureUser();
      const res = on ? await sb.from("flags").insert({ question_id: q.id })
        : await sb.from("flags").delete().eq("question_id", q.id);
      if (res.error && res.error.code !== "23505") throw res.error;  // 23505: already flagged
    } catch (e) {
      track("error_shown", { error_type: "save_failed", provider: "supabase" });
    }
  }

  // ---------------------------------------------------------------- results
  function finishSession(timedOut) {
    if (!session || session.finished) return;
    session.finished = true;
    const s = session;
    const total = s.questions.length;
    const score = s.answers.filter((a) => a.correct).length;
    const pct = Math.round((score / total) * 100);
    const passed = pct >= PASS_PCT;
    const area = s.opts.domain === "all" ? "mixed" : DOMAINS[s.opts.domain].area;
    track("quiz_completed", { skill_area: area, quiz_length: total, score, duration_ms: Math.round(performance.now() - s.started),
      quiz_mode: s.opts.mode, passed: passed ? 1 : 0 });

    quizEl.innerHTML = "";
    const head = el("div", "result-head");
    head.append(el("div", "score " + (passed ? "ok" : "ko"), pct + "%"),
      el("div", null, score + " of " + total + " correct" + (s.answers.length < total ? " (" + (total - s.answers.length) + " not answered)" : "") +
        (s.opts.mode === "exam" ? (passed ? " - passed" : " - below the " + PASS_PCT + "% pass mark") : "") +
        (timedOut ? ". Time ran out." : ".")));
    quizEl.appendChild(head);

    const byDomain = {};
    s.answers.forEach((a) => { const d = byDomain[a.q.domain] = byDomain[a.q.domain] || [0, 0]; d[1] += 1; if (a.correct) d[0] += 1; });
    const table = el("div", "skills");
    Object.entries(byDomain).forEach(([d, [ok, n]]) => {
      const row = el("div", "skill");
      const h = el("div", "skill-head"); h.append(el("strong", null, DOMAINS[d].label), el("span", "muted", ok + " / " + n));
      const bar = el("div", "bar"); const f = el("div", "fill"); f.style.width = Math.round((ok / n) * 100) + "%"; bar.appendChild(f);
      row.append(h, bar); table.appendChild(row);
    });
    quizEl.appendChild(table);

    const review = el("div", "review");
    review.appendChild(el("h2", null, "Review"));
    s.answers.forEach((a, k) => {
      const det = document.createElement("details");
      det.append(el("summary", a.correct ? "correct" : "wrong", (a.correct ? "Correct" : "Wrong") + " - Q" + (k + 1) + " " + a.q.id + ": " +
        a.q.stem.split("\n")[0].slice(0, 110)));
      det.addEventListener("toggle", () => {
        if (!det.open || det.dataset.drawn) return;
        det.dataset.drawn = "1";
        const box = el("div", "answer-area");
        renderAnswerInputs(a.q, box, true, a.response);
        det.append(box, explanation(a.q, a.correct));
      }, { once: false });
      review.appendChild(det);
    });
    quizEl.appendChild(review);

    const wrong = s.answers.filter((a) => !a.correct).map((a) => a.q);
    const actions = el("div", "q-actions");
    if (wrong.length) actions.appendChild(accountButton("Retry the " + wrong.length + " wrong", () =>
      beginSession(shuffle(wrong.slice()), Object.assign({}, s.opts, { pool: "retry" }))));
    actions.appendChild(accountButton("New quiz", () => { session = null; startQuiz(); }, wrong.length ? "secondary" : null));
    quizEl.appendChild(actions);
  }

  // ------------------------------------------------------------------ progress (reads the v_progress_by_skill view)
  const AREA_LABELS = [
    ["prepare_data", "Prepare the data", "25-30%"],
    ["model_data", "Model the data", "25-30%"],
    ["visualize_analyze", "Visualize and analyze the data", "25-30%"],
    ["manage_secure", "Manage and secure Power BI", "15-20%"],
  ];
  const progressEl = document.getElementById("progress");

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  async function loadProgress() {
    if (!sb) { progressEl.textContent = "Progress tracking is not configured."; return; }
    await authReady;
    if (!user) {
      progressEl.innerHTML = "";
      progressEl.append(el("p", null, "No progress yet. Answer a few quiz questions and they appear here."),
        accountButton("Start the quiz", () => { location.hash = "#/quiz"; }));
      return;
    }
    progressEl.textContent = "Loading...";
    const { data, error } = await sb.from("v_progress_by_skill").select("*");
    if (error) {
      track("error_shown", { error_type: "progress_load", provider: "supabase" });
      progressEl.textContent = "Could not load your progress. Please try again.";
      return;
    }
    const byArea = Object.fromEntries((data || []).map((r) => [r.skill_area, r]));
    progressEl.innerHTML = "";
    const list = el("div", "skills");
    AREA_LABELS.forEach(([key, label, weight]) => {
      const r = byArea[key];
      const row = el("div", "skill");
      const head = el("div", "skill-head");
      head.append(el("strong", null, label), el("span", "muted", "exam weight " + weight));
      const bar = el("div", "bar");
      const fill = el("div", "fill");
      fill.style.width = (r ? r.accuracy_pct : 0) + "%";
      bar.appendChild(fill);
      const facts = r
        ? r.accuracy_pct + "% correct over " + r.attempts + " answers (" + r.questions_seen + " questions)" +
          (r.accuracy_7d_pct !== null ? ", last 7 days " + r.accuracy_7d_pct + "%" : "")
        : "Not practised yet";
      row.append(head, bar, el("div", "muted small", facts));
      list.appendChild(row);
    });
    progressEl.appendChild(list);
    if (user.is_anonymous) {
      progressEl.appendChild(el("p", "muted small",
        "This progress is saved to a trial account on this browser. Sign in with Google (at the top) to keep it on any device."));
    }
    progressEl.appendChild(accountButton("Delete my progress", deleteProgress, "secondary danger"));
  }

  async function deleteProgress() {
    if (!confirm("Delete all your quiz answers, flagged questions and coach history? This cannot be undone.")) return;
    const results = await Promise.all(["quiz_attempts", "flags", "chat_messages"].map((t) =>
      sb.from(t).delete().eq("user_id", user.id)));
    const failed = results.find((r) => r.error);
    if (failed) { progressEl.prepend(el("p", "error", "Some data could not be deleted. Please try again.")); return; }
    track("progress_deleted", {});
    loadProgress();
  }

  route();
})();
