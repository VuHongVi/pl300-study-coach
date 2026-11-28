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

  // ------------------------------------------------------------------ quiz (week 1: fixed demo questions)
  const DEMO = [
    { id: "demo-1", area: "model_data", difficulty: "easy", q: "In Power BI Desktop, which view is used to create and manage relationships between tables?",
      options: ["Report view", "Table view", "Model view", "Power Query Editor"], answer: 2 },
    { id: "demo-2", area: "model_data", difficulty: "easy", q: "Which language is used to write measures in Power BI?",
      options: ["M", "DAX", "SQL", "Python"], answer: 1 },
    { id: "demo-3", area: "prepare_data", difficulty: "easy", q: "Transformations in the Power Query Editor are recorded in which language?",
      options: ["DAX", "M", "R", "MDX"], answer: 1 },
    { id: "demo-4", area: "manage_secure", difficulty: "medium", q: "Which feature limits the rows of data a user can see in a published semantic model?",
      options: ["Row-level security (RLS)", "Bookmarks", "Sensitivity labels", "Drillthrough"], answer: 0 },
    { id: "demo-5", area: "visualize_analyze", difficulty: "easy", q: "Which visual is designed to show a single key number?",
      options: ["Card", "Scatter chart", "Matrix", "Ribbon chart"], answer: 0 },
  ];
  const quizEl = document.getElementById("quiz");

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

  function startQuiz() {
    quizEl.innerHTML = "";
    const started = performance.now();
    const sessionId = crypto.randomUUID();
    if (sb) ensureUser().catch(() => {});  // create the trial account early, so the first save is quick
    let answered = 0, score = 0;
    track("quiz_started", { skill_area: "mixed", quiz_length: DEMO.length });
    DEMO.forEach((item, i) => {
      const card = document.createElement("div");
      card.className = "quiz-q";
      const shown = performance.now();
      card.innerHTML = '<div class="tag"></div><div class="text"></div><div class="options"></div>';
      card.querySelector(".tag").textContent = "Question " + (i + 1) + " / " + DEMO.length + " - " + item.area.replace("_", " ");
      card.querySelector(".text").textContent = item.q;
      const opts = card.querySelector(".options");
      item.options.forEach((label, k) => {
        const b = document.createElement("button");
        b.textContent = label;
        b.addEventListener("click", () => {
          const correct = k === item.answer;
          opts.querySelectorAll("button").forEach((x, j) => {
            x.disabled = true;
            if (j === item.answer) x.classList.add("correct");
          });
          if (!correct) b.classList.add("wrong");
          answered += 1; score += correct ? 1 : 0;
          const ms = Math.round(performance.now() - shown);
          track("quiz_answered", { skill_area: item.area, difficulty: item.difficulty, is_correct: correct ? 1 : 0,
            time_to_answer_ms: ms, question_id: item.id });
          saveAttempt({ session_id: sessionId, question_id: item.id, skill_area: item.area, question_type: "single",
            mode: "practice", is_correct: correct, time_to_answer_ms: ms });
          if (answered === DEMO.length) {
            track("quiz_completed", { skill_area: "mixed", quiz_length: DEMO.length, score: score,
              duration_ms: Math.round(performance.now() - started) });
          }
        });
        opts.appendChild(b);
      });
      quizEl.appendChild(card);
    });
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
