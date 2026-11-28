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

  // ------------------------------------------------------------------ router (hash-based single-page app)
  const TITLES = { ask: "Ask", quiz: "Quiz", progress: "Progress", about: "About" };
  function route() {
    const view = (location.hash.replace(/^#\//, "") || "ask").split("?")[0];
    const name = TITLES[view] ? view : "ask";
    document.querySelectorAll(".view").forEach((s) => { s.hidden = s.id !== "view-" + name; });
    document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("active", a.dataset.view === name));
    document.title = TITLES[name] + " - PL-300 Study Coach";
    track("virtual_page_view", { page_path: "/" + name, page_title: TITLES[name] });
    if (name === "quiz") startQuiz();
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
  function startQuiz() {
    quizEl.innerHTML = "";
    const started = performance.now();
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
          track("quiz_answered", { skill_area: item.area, difficulty: item.difficulty, is_correct: correct ? 1 : 0,
            time_to_answer_ms: Math.round(performance.now() - shown), question_id: item.id });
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

  route();
})();
