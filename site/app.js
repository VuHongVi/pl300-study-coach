// PL-300 Study Coach - front end. Every analytics event follows docs/01_tracking_plan.md.
(function () {
  "use strict";
  const CFG = window.APP_CONFIG;

  // ================================================================== small helpers
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function btn(label, onClick, cls) {
    const b = el("button", cls || null);
    if (label instanceof Node) b.appendChild(label); else b.textContent = label;
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  // Tiny, safe Markdown for the bank's text: escape first, then **bold**, `code`, lists and paragraphs.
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
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function pct(ok, n) { return n ? Math.round((ok / n) * 100) : 0; }
  function dayKey(d) { const x = new Date(d); return x.getFullYear() + "-" + (x.getMonth() + 1) + "-" + x.getDate(); }
  function mmss(ms) { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
  function ring(value, label, cls) {
    const r = el("div", "ring " + (cls || ""));
    r.style.setProperty("--p", value === null ? 0 : value);
    const s = el("span", null, value === null ? "–" : value + "%");
    if (label) s.appendChild(el("small", null, label));
    r.appendChild(s);
    r.setAttribute("role", "img");
    r.setAttribute("aria-label", (label ? label + ": " : "") + (value === null ? "chưa có dữ liệu" : value + "%"));
    return r;
  }
  function meter(value) { const m = el("div", "meter"); const i = el("i"); i.style.width = (value || 0) + "%"; m.appendChild(i); return m; }
  const ICON = {
    retry: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    flag: '<path d="M5 21V4h11l-1.5 4L16 12H5"/>',
    exam: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    practice: '<path d="M4 19.5V5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2"/><path d="M8 7h6"/>',
  };
  function icon(name) {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", "2"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round");
    s.setAttribute("aria-hidden", "true"); s.innerHTML = ICON[name];
    return s;
  }
  const toastEl = document.getElementById("toast");
  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }

  // ================================================================== tracking
  function track(event, params) {
    const payload = Object.assign({ event: event, app_version: CFG.appVersion }, params || {});
    window.dataLayer.push(payload);
    if (CFG.debug) console.debug("[dataLayer]", payload);
  }
  function gtag() { window.dataLayer.push(arguments); }

  // ================================================================== consent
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

  // ================================================================== account (Supabase Auth, Google only)
  // The app is for signed-in learners: every visitor first sees the sign-in screen, and progress is stored
  // per Google account. An older anonymous trial session in this browser is linked to Google on sign-in,
  // so its answers are kept.
  const sb = window.supabase && CFG.supabaseUrl
    ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { flowType: "pkce" } })
    : null;
  let user = null;
  const accountEl = document.getElementById("account");
  const loginEl = document.getElementById("login");
  const authReady = sb
    ? sb.auth.getSession().then(({ data }) => { user = data.session ? data.session.user : null; })
    : Promise.resolve();
  let loginError = null;
  let signingIn = false;

  function signedIn() { return !!(user && !user.is_anonymous); }
  function returnUrl() { return location.origin + location.pathname + location.hash; }

  async function ensureUser() {
    await authReady;
    if (signedIn()) return user;
    throw new Error("not signed in");
  }

  async function signInWithGoogle() {
    await authReady;
    signingIn = true; loginError = null; renderLogin();
    track("login_started", { method: "google" });
    // An old trial session: attach Google to it. Otherwise (or if that Google account already exists) a normal sign-in.
    let error = null;
    if (user && user.is_anonymous) {
      ({ error } = await sb.auth.linkIdentity({ provider: "google", options: { redirectTo: returnUrl() } }));
      if (!error) return;
    }
    ({ error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: returnUrl() } }));
    if (error) {
      signingIn = false;
      loginError = "Không mở được trang đăng nhập Google. Kiểm tra kết nối mạng rồi thử lại.";
      track("error_shown", { error_type: "sign_in", provider: "google" });
      renderLogin();
    }
  }

  function displayName() {
    if (!signedIn()) return null;
    const meta = user.user_metadata || {};
    return meta.full_name || meta.name || user.email || "Bạn";
  }

  function renderAccount() {
    if (!sb) return;
    accountEl.innerHTML = "";
    const name = displayName();
    if (!name) return;
    const meta = user.user_metadata || {};
    const av = el("span", "avatar", name.trim().slice(0, 1).toUpperCase());
    av.setAttribute("aria-hidden", "true");
    if (meta.avatar_url && /^https:\/\//.test(meta.avatar_url)) {
      const img = el("img"); img.src = meta.avatar_url; img.alt = ""; img.referrerPolicy = "no-referrer";
      img.addEventListener("error", () => img.remove());
      av.appendChild(img);
    }
    const out = btn("Đăng xuất", async () => {
      if (session && !session.finished && !confirm("Bạn đang làm bài. Đăng xuất bây giờ?")) return;
      await sb.auth.signOut();
      toast("Đã đăng xuất.");
    }, "ghost small");
    accountEl.append(av, el("span", "who", name), out);
  }

  // ---------------------------------------------------------------- sign-in screen
  const G_LOGO = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

  function renderLogin() {
    const busy = signingIn || location.search.includes("code=");
    loginEl.innerHTML = `
      <div class="login-wrap">
        <section class="login-intro" aria-labelledby="login-title">
          <div class="brand"><span class="logo" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 19V11M12 19V5M18 19v-6"/></svg></span>
            <span>PL-300 Study Coach<small>Power BI Data Analyst</small></span></div>
          <h1 id="login-title">Ôn thi PL-300<br><span class="grad">chắc chắn hơn mỗi ngày</span></h1>
          <p class="lead">Ngân hàng câu hỏi sát đề thật, giải thích bằng tiếng Việt và theo dõi tiến độ theo từng domain của đề thi Microsoft PL-300.</p>
          <ul class="features">
            <li><span class="fi" aria-hidden="true">📝</span><span><strong>486 câu hỏi, 5 dạng như đề thật</strong>Chọn một, chọn nhiều, sắp xếp, Yes/No, điền vào code DAX/M, kèm case study.</span></li>
            <li><span class="fi" aria-hidden="true">💡</span><span><strong>Giải thích và mẹo thi tiếng Việt</strong>Mỗi câu có lời giải, mẹo nhận diện bẫy và link Microsoft Learn.</span></li>
            <li><span class="fi" aria-hidden="true">📊</span><span><strong>Biết mình yếu ở đâu</strong>Độ chính xác theo 4 domain và 20 module, ôn lại câu sai và câu đã đánh dấu.</span></li>
            <li><span class="fi" aria-hidden="true">⏱️</span><span><strong>Thi thử tính giờ</strong>50 câu trong 100 phút, chấm điểm như đề thi, đạt từ 70%.</span></li>
          </ul>
          <div class="domain-strip" aria-hidden="true">
            <span class="d-prepare">Chuẩn bị dữ liệu</span><span class="d-model">Mô hình hóa</span><span class="d-visualize">Trực quan hóa</span><span class="d-manage">Quản lý &amp; bảo mật</span>
          </div>
        </section>
        <section class="login-card card" aria-labelledby="login-card-title">
          <div class="login-badge" aria-hidden="true">🎓</div>
          <h2 id="login-card-title">Đăng nhập để bắt đầu</h2>
          <p class="muted">Dùng tài khoản Google để lưu tiến độ và học tiếp trên mọi thiết bị.</p>
          <button type="button" class="google-btn" id="google-login" ${busy ? "disabled" : ""}>
            ${G_LOGO}<span>${busy ? "Đang chuyển tới Google..." : "Tiếp tục với Google"}</span>
          </button>
          <p class="login-error" role="alert" ${loginError ? "" : "hidden"}>${loginError ? esc(loginError) : ""}</p>
          <ul class="login-points">
            <li>Miễn phí, không cần tạo mật khẩu.</li>
            <li>Ứng dụng chỉ nhận tên, email và ảnh đại diện Google của bạn.</li>
            <li>Bạn có thể xóa toàn bộ dữ liệu học bất cứ lúc nào.</li>
          </ul>
          <p class="small muted login-foot">Khi tiếp tục, bạn đồng ý với <a href="privacy.html">chính sách quyền riêng tư</a>
            · <a href="https://github.com/VuHongVi/pl300-study-coach" target="_blank" rel="noopener">Mã nguồn</a></p>
        </section>
      </div>`;
    const b = document.getElementById("google-login");
    if (b) b.addEventListener("click", () => signInWithGoogle());
  }

  // Signed-out visitors see only the sign-in screen.
  let gateShown = false;
  function applyGate() {
    const gated = !!sb && !signedIn();
    document.body.classList.remove("booting");
    document.body.classList.toggle("gated", gated);
    loginEl.hidden = !gated;
    if (gated) {
      renderLogin();
      document.title = "Đăng nhập · PL-300 Study Coach";
      if (!gateShown) { gateShown = true; track("virtual_page_view", { page_path: "/login", page_title: "Login" }); }
    } else {
      gateShown = false;
    }
    return gated;
  }

  if (sb) {
    // Coming back from Google: Supabase reports a failed link in the URL (?error_code=identity_already_exists).
    const back = new URLSearchParams(location.search);
    if (back.get("error_code") === "identity_already_exists") {
      history.replaceState(null, "", location.pathname + location.hash);
      signingIn = true;
      sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: returnUrl() } });
    } else if (back.get("error")) {
      history.replaceState(null, "", location.pathname + location.hash);
      track("error_shown", { error_type: "sign_in", provider: "google" });
      loginError = back.get("error") === "access_denied"
        ? "Bạn đã hủy đăng nhập Google. Bấm nút bên dưới để thử lại."
        : "Đăng nhập Google chưa hoàn tất, hãy thử lại.";
    }
    sb.auth.onAuthStateChange((event, authSession) => {
      const before = user;
      user = authSession ? authSession.user : null;
      if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        if (signedIn() && (!before || before.is_anonymous)) track("login", { method: "google" });
        if (location.search.includes("code=")) history.replaceState(null, "", location.pathname + location.hash);
      }
      const changed = (before && before.id) !== (user && user.id) ||
        !!(before && before.is_anonymous) !== !!(user && user.is_anonymous);
      if (!changed) return;
      signingIn = false;
      renderAccount();
      if (session && !session.finished && signedIn()) { staleStudy = true; return; }  // reload the history after the quiz
      studyData = null; studyPromise = null;
      if (!signedIn()) session = null;
      // Supabase advises against awaiting its own calls inside this callback.
      setTimeout(() => { refreshAdmin(); route(true); }, 0);
    });
    authReady.then(() => { renderAccount(); refreshAdmin(); });
  }

  // ================================================================== study data (question bank + history)
  const DOMAINS = {
    prepare: { area: "prepare_data", vi: "Chuẩn bị dữ liệu", en: "Prepare the data", weight: "25–30%" },
    model: { area: "model_data", vi: "Mô hình hóa dữ liệu", en: "Model the data", weight: "25–30%" },
    visualize: { area: "visualize_analyze", vi: "Trực quan hóa & phân tích", en: "Visualize and analyze the data", weight: "25–30%" },
    manage: { area: "manage_secure", vi: "Quản lý & bảo mật", en: "Manage and secure Power BI", weight: "15–20%" },
  };
  const DOMAIN_KEYS = Object.keys(DOMAINS);
  const AREA_TO_DOMAIN = Object.fromEntries(DOMAIN_KEYS.map((k) => [DOMAINS[k].area, k]));

  let bank = null;           // { questions, byId, cases, moduleTitle, moduleDomain }
  let studyData = null;      // { attempts: [...], last: {qid: bool}, flags: Set }
  let studyPromise = null;
  let staleStudy = false;    // the signed-in account changed during a quiz
  function emptyStudy() { return { attempts: [], last: {}, flags: new Set() }; }
  function study() { if (!studyData) studyData = emptyStudy(); return studyData; }

  async function loadBank() {
    if (bank) return bank;
    const r = await fetch("data/questions.json?v=" + CFG.appVersion);
    if (!r.ok) throw new Error("question bank " + r.status);
    const d = await r.json();
    const moduleTitle = {}, moduleDomain = {};
    d.paths.forEach((p) => p.modules.forEach((m) => { moduleTitle[m.id] = m.title; }));
    // A module can hold questions from several domains: label it with the domain most of them belong to.
    const tally = {};
    d.questions.forEach((q) => { const t = tally[q.module] = tally[q.module] || {}; t[q.domain] = (t[q.domain] || 0) + 1; });
    Object.entries(tally).forEach(([m, t]) => { moduleDomain[m] = Object.entries(t).sort((x, y) => y[1] - x[1])[0][0]; });
    bank = { questions: d.questions, byId: Object.fromEntries(d.questions.map((q) => [q.id, q])),
      cases: Object.fromEntries(d.cases.map((c) => [c.id, c])), moduleTitle, moduleDomain };
    return bank;
  }

  // The learner's answers and flags from Supabase (empty until the first saved answer).
  async function loadStudy() {
    if (studyData) return studyData;
    if (!studyPromise) {
      const forUser = user ? user.id : null;
      studyPromise = (async () => {
        const data = emptyStudy();
        if (sb) {
          await authReady;
          if (user) {
            const [a, f] = await Promise.all([
              sb.from("quiz_attempts").select("question_id,is_correct,created_at,skill_area,module")
                .order("created_at", { ascending: true }).limit(10000),
              sb.from("flags").select("question_id"),
            ]);
            if (a.error) throw a.error;
            data.attempts = a.data || [];
            (f.data || []).forEach((x) => data.flags.add(x.question_id));
          }
        }
        data.attempts.forEach((x) => { data.last[x.question_id] = x.is_correct; });
        studyPromise = null;
        if ((user ? user.id : null) !== forUser) return study();  // the account changed meanwhile: drop this result
        studyData = data;
        return data;
      })().catch((e) => { studyPromise = null; throw e; });
    }
    return studyPromise;
  }

  // Aggregates used by the home and progress pages. "Mastery" = share of answered questions whose latest answer is right.
  function summary() {
    const s = studyData, today = dayKey(Date.now());
    const byDomain = {}, byModule = {};
    DOMAIN_KEYS.forEach((d) => { byDomain[d] = { seen: 0, ok: 0, total: 0 }; });
    bank.questions.forEach((q) => {
      byDomain[q.domain].total += 1;
      const m = byModule[q.module] = byModule[q.module] || { seen: 0, ok: 0, total: 0, last: null };
      m.total += 1;
      if (q.id in s.last) {
        byDomain[q.domain].seen += 1; m.seen += 1;
        if (s.last[q.id]) { byDomain[q.domain].ok += 1; m.ok += 1; }
      }
    });
    const days = new Set();
    let todayCount = 0, okAll = 0;
    s.attempts.forEach((a) => {
      const k = dayKey(a.created_at); days.add(k);
      if (k === today) todayCount += 1;
      if (a.is_correct) okAll += 1;
      if (byModule[a.module]) byModule[a.module].last = a.created_at;
    });
    let streak = 0; const d = new Date();
    if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);   // a streak survives until the end of today
    while (days.has(dayKey(d))) { streak += 1; d.setDate(d.getDate() - 1); }
    const seen = Object.keys(s.last).filter((id) => bank.byId[id]).length;
    const wrong = Object.keys(s.last).filter((id) => bank.byId[id] && s.last[id] === false).length;
    return { byDomain, byModule, todayCount, streak, seen, wrong, flags: s.flags.size,
      accuracy: s.attempts.length ? pct(okAll, s.attempts.length) : null, answers: s.attempts.length };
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
      toast("Chưa lưu được câu trả lời. Kiểm tra kết nối mạng.");
      console.warn("[progress] attempt not saved", e);
    }
  }

  // ================================================================== router (hash-based single-page app)
  const TITLES = { home: "Home", quiz: "Quiz", progress: "Progress", ask: "Ask", about: "About", admin: "Admin" };  // analytics names
  const VI_TITLES = { home: "Tổng quan", quiz: "Luyện đề", progress: "Tiến độ", ask: "Hỏi AI", about: "Giới thiệu", admin: "Quản trị" };
  function currentView() {
    const view = (location.hash.replace(/^#\//, "") || "home").split("?")[0];
    return TITLES[view] ? view : "home";
  }
  function go(view) { if (currentView() === view) route(); else location.hash = "#/" + view; }
  function route(silent) {
    if (applyGate()) return;
    const name = currentView();
    document.querySelectorAll(".view").forEach((s) => { s.hidden = s.id !== "view-" + name; });
    document.querySelectorAll(".nav a").forEach((a) => {
      const on = a.dataset.view === name;
      a.classList.toggle("active", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    document.title = VI_TITLES[name] + " · PL-300 Study Coach";
    if (silent !== true) {
      track("virtual_page_view", { page_path: "/" + name, page_title: TITLES[name] });
      window.scrollTo(0, 0);
    }
    if (name === "home") renderHome();
    if (name === "quiz") startQuiz();
    if (name === "progress") renderProgress();
    if (name === "admin") renderAdmin();
  }
  window.addEventListener("hashchange", () => route());

  async function withData(target, draw) {
    if (!bank || !studyData) target.replaceChildren(el("p", "skeleton", "Đang tải dữ liệu..."));
    try {
      await Promise.all([loadBank(), loadStudy()]);
    } catch (e) {
      track("error_shown", { error_type: bank ? "progress_load" : "bank_load", provider: bank ? "supabase" : "site" });
      target.replaceChildren(el("p", "error", "Không tải được dữ liệu. Hãy tải lại trang."));
      return;
    }
    draw();
  }

  // ================================================================== home
  const homeEl = document.getElementById("home");

  function renderHome() { withData(homeEl, drawHome); }

  function drawHome() {
    const s = summary();
    const name = displayName();
    const frag = document.createDocumentFragment();

    // hero
    const hero = el("div", "card hero");
    const left = el("div");
    const h1 = el("h1", null, (name ? "Chào " + name.trim() + ", " + (s.answers ? "tiếp tục ôn PL-300 nhé!" : "bắt đầu ôn thi PL-300 nào!") : (s.answers ? "Tiếp tục ôn PL-300 nhé!" : "Bắt đầu ôn thi PL-300")));
    h1.id = "home-title";
    left.append(h1, el("p", null, s.answers
      ? "Bạn đã làm " + s.seen + " / " + bank.questions.length + " câu trong ngân hàng. Mỗi ngày một ít, tập trung vào phần còn yếu."
      : "486 câu hỏi sát đề thật, chia theo 4 domain và 20 module Microsoft Learn, có giải thích tiếng Việt cho từng câu."));
    const actions = el("div", "actions");
    actions.append(
      btn("Luyện 10 câu ngay", () => quickQuiz({ mode: "practice", pool: s.seen < bank.questions.length ? "new" : "all", length: 10 })),
      btn("Thi thử 50 câu", () => quickQuiz({ mode: "exam", pool: "all", length: 50 }), "secondary"));
    left.appendChild(actions);
    const mastery = s.seen ? pct(Object.values(s.byDomain).reduce((a, d) => a + d.ok, 0), s.seen) : null;
    const rw = el("div", "ring-wrap");
    rw.appendChild(ring(mastery, "độ chính xác", "lg"));
    hero.append(left, rw);
    frag.appendChild(hero);

    // stats
    const stats = el("div", "stats");
    [[s.todayCount, "câu hôm nay"], [s.streak + " ngày", "chuỗi ngày học"], [s.seen + "/" + bank.questions.length, "câu đã làm"],
      [s.accuracy === null ? "–" : s.accuracy + "%", "đúng trên mọi lượt"]].forEach(([v, k]) => {
      const st = el("div", "stat"); st.append(el("div", "v", String(v)), el("div", "k", k)); stats.appendChild(st);
    });
    frag.appendChild(stats);

    // domains
    const sec = el("div", "section");
    const t = el("div", "section-title"); t.append(el("h2", null, "4 domain của đề thi"), el("span", "small muted", "Độ chính xác tính theo lần làm gần nhất mỗi câu"));
    const grid = el("div", "grid cols-4");
    DOMAIN_KEYS.forEach((k) => {
      const d = DOMAINS[k], st = s.byDomain[k];
      const card = el("div", "card domain-card d-" + k);
      const row = el("div", "row");
      const head = el("div");
      head.append(el("h3", null, d.vi), el("div", "en", d.en + " · " + d.weight + " đề thi"));
      row.append(head, ring(st.seen ? pct(st.ok, st.seen) : null, null, "sm"));
      card.append(row, meter(pct(st.seen, st.total)),
        el("div", "facts", "Đã làm " + st.seen + "/" + st.total + " câu"),
        btn("Luyện domain này", () => quickQuiz({ mode: "practice", domain: k, pool: st.seen < st.total ? "new" : "all", length: 10 }), "secondary small"));
      grid.appendChild(card);
    });
    sec.append(t, grid);
    frag.appendChild(sec);

    // what next
    const next = el("div", "section");
    next.appendChild(el("div", "section-title")).appendChild(el("h2", null, "Gợi ý cho bạn"));
    const list = el("div", "next-list");
    const weak = Object.entries(s.byModule).filter(([, m]) => m.seen >= 3).sort((a, b) => pct(a[1].ok, a[1].seen) - pct(b[1].ok, b[1].seen))[0];
    const items = [];
    if (weak && pct(weak[1].ok, weak[1].seen) < 80) {
      items.push(["target", "Ôn phần yếu nhất: " + weak[0], (bank.moduleTitle[weak[0]] || "") + " · đúng " + pct(weak[1].ok, weak[1].seen) + "%",
        () => quickQuiz({ mode: "practice", module: weak[0], domain: "all", pool: "all", length: 10 })]);
    }
    items.push(["retry", "Làm lại câu sai", s.wrong ? s.wrong + " câu lần gần nhất bạn trả lời sai" : "Chưa có câu sai nào",
      s.wrong ? () => quickQuiz({ mode: "practice", pool: "wrong", length: Math.min(s.wrong, 20) }) : null]);
    items.push(["flag", "Câu đã đánh dấu", s.flags ? s.flags + " câu bạn muốn xem lại" : "Nhấn Đánh dấu khi làm bài để lưu câu cần xem lại",
      s.flags ? () => quickQuiz({ mode: "practice", pool: "flagged", length: Math.min(s.flags, 30) }) : null]);
    items.push(["exam", "Thi thử như thật", "50 câu ngẫu nhiên, 100 phút, cần 70% để đạt",
      () => quickQuiz({ mode: "exam", pool: "all", length: 50 })]);
    items.forEach(([ic, title, sub, fn]) => {
      const b = el("button", "next-item");
      b.type = "button";
      const i = el("span", "ic"); i.appendChild(icon(ic));
      const tx = el("span", "txt"); tx.append(el("strong", null, title), el("span", null, sub));
      b.append(i, tx, el("span", "go", "›"));
      if (fn) b.addEventListener("click", fn); else b.disabled = true;
      list.appendChild(b);
    });
    next.appendChild(list);
    frag.appendChild(next);

    homeEl.replaceChildren(frag);
  }

  // ================================================================== quiz
  // 486 exam-style questions in five formats (single, multi, order, yesno, dropdown), tagged by exam domain
  // and Microsoft Learn module. Practice mode checks each answer; exam mode is timed and scored at the end.
  const TYPE_HINT = {
    single: "Chọn 1 đáp án.",
    multi: "Chọn {n} đáp án.",
    order: "Chọn {n} bước theo đúng thứ tự (bấm vào bước đã chọn để bỏ).",
    yesno: "Chọn Yes hoặc No cho từng mệnh đề.",
    dropdown: "Chọn giá trị đúng cho từng chỗ trống.",
  };
  const EXAM_SECONDS_PER_QUESTION = 120;
  const PASS_PCT = 70;
  const quizEl = document.getElementById("quiz");
  let session = null;        // the running quiz, or null
  let showVi = false;
  const setup = { mode: "practice", domain: "all", modules: [], pool: "all", length: "10" };  // modules: [] = all

  function startQuiz() {
    if (session && !session.finished) { renderQuestion(); return; }
    if (session && session.finished && session.resultNode) { quizEl.replaceChildren(session.resultNode); return; }
    withData(quizEl, renderSetup);
  }

  function matching(o) {
    const s = studyData;
    return bank.questions.filter((q) =>
      (o.domain === "all" || !o.domain || q.domain === o.domain) &&
      (o.modules && o.modules.length ? o.modules.includes(q.module) : (o.module === "all" || !o.module || q.module === o.module)) &&
      (o.pool === "all" || !o.pool ||
        (o.pool === "new" && !(q.id in s.last)) ||
        (o.pool === "wrong" && s.last[q.id] === false) ||
        (o.pool === "flagged" && s.flags.has(q.id))));
  }

  // Start a quiz straight from the home or progress page.
  async function quickQuiz(o) {
    await Promise.all([loadBank(), loadStudy()]).catch(() => {});
    if (!bank) return;
    const opts = Object.assign({ mode: "practice", domain: "all", module: "all", pool: "all", length: 10 }, o);
    const pool = matching(opts);
    if (!pool.length) { toast("Không có câu nào phù hợp."); return; }
    Object.assign(setup, { mode: opts.mode, domain: opts.domain, modules: opts.module && opts.module !== "all" ? [opts.module] : [],
      pool: opts.pool, length: String(opts.length) });
    beginSession(shuffle(pool.slice()).slice(0, Math.min(pool.length, opts.length)), opts);
    go("quiz");
  }

  function chip(label, count, pressed, onClick, cls) {
    const b = el("button", "chip" + (cls ? " " + cls : ""));
    b.type = "button";
    b.setAttribute("aria-pressed", pressed ? "true" : "false");
    b.append(label);
    if (count !== null && count !== undefined) b.append(" ", el("span", "n", String(count)));
    b.addEventListener("click", onClick);
    return b;
  }

  function renderSetup() {
    const s = studyData;
    const wrap = el("div");
    const head = el("div", "page-head");
    head.append(el("h1", null, "Luyện đề PL-300"),
      el("p", null, bank.questions.length + " câu hỏi theo 4 domain và 20 module Microsoft Learn. Chọn cách bạn muốn ôn rồi bấm Bắt đầu."));
    const card = el("div", "card setup");

    const redraw = () => renderSetup();
    // mode
    const modeBox = el("div");
    modeBox.appendChild(el("div", "label", "Chế độ"));
    const modes = el("div", "mode-cards");
    [["practice", "practice", "Luyện tập", "Chấm từng câu, xem giải thích và mẹo thi ngay."],
      ["exam", "exam", "Thi thử", "Tính giờ 2 phút/câu, chấm điểm cuối bài, đạt từ " + PASS_PCT + "%."]].forEach(([v, ic, title, sub]) => {
      const b = el("button", "mode-card");
      b.type = "button";
      b.setAttribute("aria-pressed", setup.mode === v ? "true" : "false");
      const i = el("span", "ic"); i.appendChild(icon(ic));
      const tx = el("span"); tx.append(el("strong", null, title), el("span", null, sub));
      b.append(i, tx);
      b.addEventListener("click", () => { setup.mode = v; redraw(); });
      modes.appendChild(b);
    });
    modeBox.appendChild(modes);

    // domain
    const domBox = el("div");
    domBox.appendChild(el("div", "label", "Domain"));
    const domChips = el("div", "chips");
    domChips.appendChild(chip("Tất cả", bank.questions.length, setup.domain === "all", () => { setup.domain = "all"; setup.modules = []; redraw(); }));
    DOMAIN_KEYS.forEach((k) => {
      const n = bank.questions.filter((q) => q.domain === k).length;
      domChips.appendChild(chip(DOMAINS[k].vi, n, setup.domain === k, () => { setup.domain = k; setup.modules = []; redraw(); }, "d-" + k));
    });
    domBox.appendChild(domChips);

    // module
    // module: tick any number of Microsoft Learn modules; none ticked = all modules
    const modBox = el("fieldset", "modules");
    const legend = el("legend", "label", "Module Microsoft Learn ");
    legend.appendChild(el("span", "sel-count", setup.modules.length ? "· đã chọn " + setup.modules.length : "· tất cả"));
    modBox.appendChild(legend);
    const inDomain = bank.questions.filter((q) => setup.domain === "all" || q.domain === setup.domain);
    const perModule = {};
    inDomain.forEach((q) => { perModule[q.module] = (perModule[q.module] || 0) + 1; });
    const grid = el("div", "module-grid");
    Object.keys(perModule).sort().forEach((id) => {
      const row = el("label", "module-opt d-" + bank.moduleDomain[id]);
      const cb = el("input"); cb.type = "checkbox"; cb.value = id; cb.checked = setup.modules.includes(id);
      cb.addEventListener("change", () => {
        setup.modules = cb.checked ? setup.modules.concat(id) : setup.modules.filter((m) => m !== id);
        redraw();
      });
      const txt = el("span", "mt");
      txt.append(el("strong", null, id), " " + (bank.moduleTitle[id] || ""));
      row.append(cb, txt, el("span", "n", String(perModule[id])));
      grid.appendChild(row);
    });
    modBox.appendChild(grid);
    if (setup.modules.length) {
      modBox.appendChild(btn("Bỏ chọn tất cả module", () => { setup.modules = []; redraw(); }, "ghost small"));
    }

    // pool
    const base = { domain: setup.domain, modules: setup.modules };
    const poolBox = el("div");
    poolBox.appendChild(el("div", "label", "Câu hỏi"));
    const poolChips = el("div", "chips");
    [["all", "Tất cả"], ["new", "Chưa làm"], ["wrong", "Làm sai lần trước"], ["flagged", "Đã đánh dấu"]].forEach(([v, t]) => {
      poolChips.appendChild(chip(t, matching(Object.assign({ pool: v }, base)).length, setup.pool === v, () => { setup.pool = v; redraw(); }));
    });
    poolBox.appendChild(poolChips);

    // length
    const lenBox = el("div");
    lenBox.appendChild(el("div", "label", "Số câu"));
    const lenChips = el("div", "chips");
    [["10", "10"], ["20", "20"], ["30", "30"], ["50", "50"], ["all", "Tất cả"]].forEach(([v, t]) => {
      lenChips.appendChild(chip(t, null, setup.length === v, () => { setup.length = v; redraw(); }));
    });
    lenBox.appendChild(lenChips);

    // start
    const pool = matching(Object.assign({ pool: setup.pool }, base));
    const n = setup.length === "all" ? pool.length : Math.min(pool.length, Number(setup.length));
    const bar = el("div", "start-bar");
    const start = btn("Bắt đầu " + n + " câu", () => {
      beginSession(shuffle(pool.slice()).slice(0, n),
        { mode: setup.mode, pool: setup.pool, domain: setup.domain, modules: setup.modules.slice(),
          module: setup.modules.length ? setup.modules.slice().sort().join(",") : "all" });
    });
    start.disabled = n === 0;
    bar.append(start, el("span", "small muted", n === 0 ? "Không có câu nào khớp bộ lọc." :
      setup.mode === "exam" ? "Thời gian: " + Math.round(n * EXAM_SECONDS_PER_QUESTION / 60) + " phút." :
      summary().seen ? "Bạn đã làm " + summary().seen + "/" + bank.questions.length + " câu trong ngân hàng." : ""));

    card.append(modeBox, domBox, modBox, poolBox, lenBox, bar);
    wrap.append(head, card);
    quizEl.replaceChildren(wrap);
  }

  function beginSession(questions, opts) {
    session = {
      id: crypto.randomUUID(), questions, opts, i: 0, answers: [], started: performance.now(),
      deadline: opts.mode === "exam" ? Date.now() + questions.length * EXAM_SECONDS_PER_QUESTION * 1000 : null,
      finished: false, checked: false,
    };
    const area = opts.domain === "all" || !opts.domain ? "mixed" : DOMAINS[opts.domain].area;
    track("quiz_started", { skill_area: area, quiz_length: questions.length, quiz_mode: opts.mode,
      pool: opts.pool || "all", module: opts.module || "all" });
    if (session.deadline) tickTimer();
    if (currentView() === "quiz") renderQuestion();
  }

  function updateTimer() {
    if (!session || !session.deadline) return 1;
    const left = Math.max(0, session.deadline - Date.now());
    const t = document.getElementById("q-timer");
    if (t) { t.textContent = mmss(left); t.classList.toggle("low", left < 60000); }
    return left;
  }
  function tickTimer() {  // one loop per exam session
    if (!session || session.finished || !session.deadline) return;
    if (updateTimer() === 0) { finishSession(true); return; }
    setTimeout(tickTimer, 1000);
  }

  function renderQuestion() {
    const q = session.questions[session.i];
    const d = DOMAINS[q.domain];
    session.shown = performance.now();
    session.response = initialResponse(q);
    session.checked = false;
    session.retrying = false;
    const wrap = el("div", "runner");

    const head = el("div", "run-head");
    head.append(el("span", "count", "Câu " + (session.i + 1) + "/" + session.questions.length),
      el("span", "badge d-" + q.domain, d.vi),
      el("span", "mod", q.module + " · " + (bank.moduleTitle[q.module] || "")));
    const tools = el("div", "tools");
    if (session.opts.mode === "practice" && session.answers.length) {
      tools.appendChild(el("span", "score-live", "Đúng " + session.answers.filter((a) => a.correct).length + "/" + session.answers.length));
    }
    if (session.deadline) { const t = el("span", "timer"); t.id = "q-timer"; t.setAttribute("aria-label", "Thời gian còn lại"); tools.appendChild(t); }
    const vi = btn(showVi ? "EN" : "VI", () => { showVi = !showVi; rerenderStem(q); vi.textContent = showVi ? "EN" : "VI"; }, "secondary small");
    vi.title = "Dịch đề sang tiếng Việt (phím V)"; vi.id = "btn-vi";
    const flagged = study().flags.has(q.id);
    const fl = btn(flagged ? "Đã đánh dấu" : "Đánh dấu", () => toggleFlag(q, fl), flagged ? "flagged small" : "secondary small");
    fl.title = "Lưu câu này để xem lại (phím F)"; fl.id = "btn-flag";
    const rp = btn("Báo lỗi", () => openReport(q), "ghost small");
    rp.title = "Báo cho admin nếu câu hỏi hoặc đáp án có vấn đề";
    tools.append(vi, fl, rp);
    head.appendChild(tools);
    const prog = el("div", "progressbar"); const pi = el("i");
    pi.style.width = pct(session.i, session.questions.length) + "%"; prog.appendChild(pi);
    prog.setAttribute("role", "progressbar"); prog.setAttribute("aria-valuenow", String(session.i)); prog.setAttribute("aria-valuemax", String(session.questions.length));
    const map = el("div", "qmap"); map.id = "q-map";
    map.setAttribute("aria-label", "Bản đồ câu hỏi");

    const card = el("div", "card qcard");
    card.id = "qcard";
    const stemBox = el("div"); stemBox.id = "stem-box";
    card.appendChild(stemBox);
    const n = q.type === "multi" || q.type === "order" ? q.answer.length : 0;
    card.appendChild(el("p", "hint", TYPE_HINT[q.type].replace("{n}", n)));
    const body = el("div", "answer-area");
    card.appendChild(body);

    const actions = el("div", "actionbar");
    actions.id = "q-actions";
    wrap.append(head, prog, map, card, actions);
    quizEl.replaceChildren(wrap);
    drawMap();
    rerenderStem(q);
    renderAnswerInputs(q, body, false);
    drawActions(q);
    updateTimer();
    window.scrollTo(0, 0);
  }

  function rerenderStem(q) {
    const box = document.getElementById("stem-box");
    if (!box) return;
    box.innerHTML = "";
    if (q.case && bank.cases[q.case]) {
      const c = bank.cases[q.case];
      const det = el("details", "case");
      det.appendChild(el("summary", null, "Case study: " + c.title));
      const body = el("div"); body.innerHTML = md(showVi && c.body_vi ? c.body_vi : c.body_en);
      det.appendChild(body);
      box.appendChild(det);
    }
    const stem = el("div", "stem"); stem.innerHTML = md(showVi && q.stem_vi ? q.stem_vi : q.stem);
    box.appendChild(stem);
    if (q.code) box.appendChild(el("pre", "code", q.code));
    if (q.type === "yesno" && !session.checked) { const a = document.querySelector(".answer-area"); if (a) renderAnswerInputs(q, a, false); }
  }

  // One square per question. Practice: green/red once checked, click to review it. Exam: answered or not, no verdict.
  function drawMap() {
    const map = document.getElementById("q-map");
    if (!map) return;
    map.innerHTML = "";
    const practice = session.opts.mode === "practice";
    session.questions.forEach((q, k) => {
      const a = session.answers.find((x) => x.q === q);
      const b = el("button", "dot", String(k + 1));
      b.type = "button";
      let state = "chưa làm";
      if (a && practice) {
        const fixed = a.retry && a.retry.correct;
        b.classList.add(a.correct ? "ok" : fixed ? "fixed" : "ko");
        state = a.correct ? "đúng" : fixed ? "sai, làm lại đúng" : "sai";
      } else if (a) { b.classList.add("done"); state = "đã trả lời"; }
      if (k === session.i) b.classList.add("current");
      b.title = "Câu " + (k + 1) + ": " + state + (a && practice && k !== session.i ? " · bấm để xem lại" : "");
      b.setAttribute("aria-label", b.title);
      if (a && practice && k !== session.i) b.addEventListener("click", () => openReview(a, k));
      else b.disabled = true;
      map.appendChild(b);
    });
  }

  // Read-only look back at an answered practice question, without leaving the current one.
  function openReview(a, k) {
    let dlg = document.getElementById("review-dialog");
    if (!dlg) {
      dlg = el("dialog", "dialog review-dialog"); dlg.id = "review-dialog";
      dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
      document.body.appendChild(dlg);
    }
    dlg.innerHTML = "";
    const head = el("div", "review-head");
    head.append(el("h2", null, "Câu " + (k + 1)), el("span", "badge d-" + a.q.domain, DOMAINS[a.q.domain].vi),
      el("span", "muted small", a.q.module), el("span", "spacer"), btn("Đóng", () => dlg.close(), "secondary small"));
    const stem = el("div", "stem"); stem.innerHTML = md(showVi && a.q.stem_vi ? a.q.stem_vi : a.q.stem);
    const box = el("div", "answer-area");
    const shown = a.retry || a;
    renderAnswerInputs(a.q, box, true, shown.response);
    dlg.append(head, stem);
    if (a.q.code) dlg.appendChild(el("pre", "code", a.q.code));
    if (a.retry) dlg.appendChild(el("p", "hint", "Lần đầu: " + (a.correct ? "đúng" : "sai") + ". Bên dưới là lần làm lại gần nhất."));
    dlg.append(box, explanation(a.q, shown.correct));
    dlg.showModal();
    dlg.scrollTop = 0;
  }

  // Practice only: answer the same question again. The first try stays the score (and the saved attempt).
  function retryQuestion(q) {
    session.response = initialResponse(q);
    session.checked = false;
    session.retrying = true;
    session.shown = performance.now();
    const card = document.getElementById("qcard");
    const ex = card.querySelector(".explain"); if (ex) ex.remove();
    renderAnswerInputs(q, card.querySelector(".answer-area"), false);
    drawActions(q);
    card.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function drawActions(q) {
    const a = document.getElementById("q-actions");
    a.innerHTML = "";
    const last = session.i === session.questions.length - 1;
    const practice = session.opts.mode === "practice";
    let primary, retry = null;
    if (practice && !session.checked) primary = btn(session.retrying ? "Kiểm tra lại" : "Kiểm tra", () => submitAnswer(q));
    else if (practice) {
      primary = btn(last ? "Xem kết quả" : "Câu tiếp theo", nextQuestion);
      const ans = session.answers.find((x) => x.q === q);
      if (ans && !(ans.retry ? ans.retry.correct : ans.correct)) {
        retry = btn("Làm lại câu này", () => retryQuestion(q), "secondary");
        retry.id = "q-retry"; retry.title = "Trả lời lại câu này (phím R). Điểm vẫn tính lần đầu.";
      }
    }
    else primary = btn(last ? "Nộp bài" : "Câu tiếp theo", () => submitAnswer(q));
    primary.id = "q-primary";
    const end = btn(session.opts.mode === "exam" ? "Nộp bài sớm" : "Kết thúc", () => {
      if (session.opts.mode === "exam" && !confirm("Nộp bài bây giờ? Các câu chưa làm sẽ tính là sai.")) return;
      finishSession(false);
    }, "secondary");
    const keys = el("span", "shortcuts");
    keys.innerHTML = "<span><kbd>1</kbd>–<kbd>5</kbd> chọn</span><span><kbd>Enter</kbd> " +
      (practice ? "kiểm tra / tiếp" : "tiếp") + "</span>" + (retry ? "<span><kbd>R</kbd> làm lại</span>" : "") +
      "<span><kbd>F</kbd> đánh dấu</span><span><kbd>V</kbd> tiếng Việt</span>";
    a.append(primary);
    if (retry) a.append(retry);
    a.append(end, el("span", "spacer"), keys);
  }

  function nextQuestion() {
    if (session.i === session.questions.length - 1) { finishSession(false); return; }
    session.i += 1;
    renderQuestion();
  }

  function initialResponse(q) {
    if (q.type === "yesno") return q.statements.map(() => null);
    if (q.type === "dropdown") return q.blanks.map(() => null);
    return [];
  }

  function optionButton(text, key, selected, onClick, disabled) {
    const b = el("button", "opt" + (selected ? " selected" : ""));
    b.type = "button";
    if (key) b.appendChild(el("span", "key", key));
    const t = el("span"); t.innerHTML = inline(text); b.appendChild(t);
    b.disabled = !!disabled;
    b.setAttribute("aria-pressed", selected ? "true" : "false");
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
      list.setAttribute("role", q.type === "single" ? "radiogroup" : "group");
      q.options.forEach((o) => {
        const chosen = resp.includes(o.id);
        const b = optionButton(o.text, o.id, chosen, () => {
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
      seq.setAttribute("aria-label", "Thứ tự bạn đã chọn");
      resp.forEach((id, k) => {
        const o = q.options.find((x) => x.id === id);
        const li = mdEl("li", review ? (q.answer[k] === id ? "correct" : "wrong") : null, o.text);
        if (!review) { li.title = "Bấm để bỏ bước này"; li.addEventListener("click", () => { resp.splice(k, 1); redraw(); }); }
        seq.appendChild(li);
      });
      if (!resp.length) seq.appendChild(el("li", "placeholder", "Các bước bạn chọn sẽ hiện ở đây, theo thứ tự."));
      const list = el("div", "options");
      q.options.filter((o) => !resp.includes(o.id)).forEach((o, k) => {
        list.appendChild(optionButton(o.text, review ? null : String(k + 1), false,
          () => { if (resp.length < q.answer.length) { resp.push(o.id); redraw(); } },
          review || resp.length >= q.answer.length));
      });
      box.append(seq, list);
      if (review) {
        const right = el("ol", "sequence key");
        q.answer.forEach((id) => right.appendChild(mdEl("li", "correct", q.options.find((x) => x.id === id).text)));
        box.append(el("p", "hint", "Thứ tự đúng:"), right);
      }
    } else if (q.type === "yesno") {
      q.statements.forEach((s, k) => {
        const row = el("div", "statement");
        row.appendChild(mdEl("div", null, showVi && s.text_vi ? s.text_vi : s.text));
        const yn = el("div", "yn");
        [["Yes", true], ["No", false]].forEach(([label, v]) => {
          const b = optionButton(label, null, resp[k] === v, () => { resp[k] = v; redraw(); }, review);
          if (review && resp[k] === v) b.classList.add(v === s.answer ? "correct" : "wrong");
          if (review && v === s.answer && resp[k] !== v) b.classList.add("correct");
          yn.appendChild(b);
        });
        row.appendChild(yn);
        box.appendChild(row);
      });
    } else if (q.type === "dropdown") {
      q.blanks.forEach((b, k) => {
        const row = el("label", "blank");
        row.appendChild(el("span", "code-label", b.label));
        const s = el("select");
        s.disabled = review;
        const ph = el("option", null, "Chọn..."); ph.value = ""; s.appendChild(ph);
        b.options.forEach((t, j) => { const o = el("option", null, t); o.value = j; s.appendChild(o); });
        s.value = resp[k] === null ? "" : String(resp[k]);
        s.addEventListener("change", () => { resp[k] = s.value === "" ? null : Number(s.value); });
        row.appendChild(s);
        if (review) row.appendChild(el("span", resp[k] === b.answer ? "correct" : "wrong",
          resp[k] === b.answer ? "✓ Đúng" : "Đáp án: " + b.options[b.answer]));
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

  function submitAnswer(q) {
    const r = session.response;
    const actions = document.getElementById("q-actions");
    if (!isComplete(q, r)) {
      const old = actions.querySelector(".error"); if (old) old.remove();
      actions.insertBefore(el("span", "error", q.type === "multi" ? "Hãy chọn đáp án trước." : "Hãy hoàn thành câu trả lời trước."), actions.querySelector(".spacer"));
      return;
    }
    const correct = isCorrect(q, r);
    const ms = Math.round(performance.now() - session.shown);
    if (session.retrying) {  // not saved or tracked: the learner has already seen the answer
      session.retrying = false;
      session.answers.find((x) => x.q === q).retry = { response: r.slice(), correct };
      session.checked = true;
      const card = document.getElementById("qcard");
      renderAnswerInputs(q, card.querySelector(".answer-area"), true, r);
      const ex = explanation(q, correct);
      ex.querySelector(".verdict").textContent = correct ? "✓ Làm lại: chính xác!" : "✗ Làm lại: vẫn chưa đúng";
      card.appendChild(ex);
      drawActions(q); drawMap();
      ex.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }
    session.answers.push({ q, response: r.slice(), correct, ms });
    const area = DOMAINS[q.domain].area;
    track("quiz_answered", { skill_area: area, question_type: q.type, module: q.module, quiz_mode: session.opts.mode,
      is_correct: correct ? 1 : 0, time_to_answer_ms: ms, question_id: q.id });
    saveAttempt({ session_id: session.id, question_id: q.id, skill_area: area, module: q.module, question_type: q.type,
      mode: session.opts.mode, is_correct: correct, time_to_answer_ms: ms });
    study().last[q.id] = correct;
    study().attempts.push({ question_id: q.id, is_correct: correct, created_at: new Date().toISOString(), skill_area: area, module: q.module });
    if (session.opts.mode === "exam") { nextQuestion(); return; }

    // Practice: show the result and the explanation, then Next.
    session.checked = true;
    const card = document.getElementById("qcard");
    renderAnswerInputs(q, card.querySelector(".answer-area"), true, r);
    const ex = explanation(q, correct);
    card.appendChild(ex);
    drawActions(q); drawMap();
    ex.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function explanation(q, correct) {
    const box = el("div", "explain " + (correct ? "ok" : "ko"));
    box.appendChild(el("div", "verdict", correct ? "✓ Chính xác!" : "✗ Chưa đúng"));
    const ex = el("div"); ex.innerHTML = md(q.explain_vi); box.appendChild(ex);
    if (q.tip_vi) {
      const tip = el("div", "tip");
      tip.innerHTML = '<span class="lbl">💡 Mẹo thi</span>' + md(q.tip_vi);
      box.appendChild(tip);
    }
    if (q.ref && q.ref.url) {
      const a = el("a", null, "Đọc thêm trên Microsoft Learn: " + q.ref.title + " ↗");
      a.href = q.ref.url; a.target = "_blank"; a.rel = "noopener";
      a.addEventListener("click", () => {
        const u = new URL(q.ref.url);
        track("doc_link_clicked", { link_domain: u.hostname, link_path: u.pathname.slice(0, 100), provider: "quiz" });
      });
      box.appendChild(a);
    }
    return box;
  }

  async function toggleFlag(q, button) {
    const on = !study().flags.has(q.id);
    if (on) study().flags.add(q.id); else study().flags.delete(q.id);
    track("question_flagged", { question_id: q.id, skill_area: DOMAINS[q.domain].area, flagged: on ? 1 : 0 });
    if (button) { button.textContent = on ? "Đã đánh dấu" : "Đánh dấu"; button.className = on ? "flagged small" : "secondary small"; }
    toast(on ? "Đã đánh dấu câu " + q.id + " để xem lại." : "Đã bỏ đánh dấu.");
    if (!sb) return;
    try {
      await ensureUser();
      const res = on ? await sb.from("flags").insert({ question_id: q.id })
        : await sb.from("flags").delete().eq("question_id", q.id);
      if (res.error && res.error.code !== "23505") throw res.error;  // 23505: already flagged
    } catch (e) {
      track("error_shown", { error_type: "save_failed", provider: "supabase" });
      toast("Chưa lưu được đánh dấu. Kiểm tra kết nối mạng.");
    }
  }

  // Keyboard: 1-9 choose, Enter check/next, F flag, V Vietnamese.
  document.addEventListener("keydown", (e) => {
    if (currentView() !== "quiz" || !session || session.finished || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.getElementById("report-dialog").open) return;
    const rv = document.getElementById("review-dialog");
    if (rv && rv.open) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "select" || tag === "textarea" || tag === "input") return;
    const k = e.key.toLowerCase();
    if (k === "enter") {
      const p = document.getElementById("q-primary");
      if (p && e.target !== p) { e.preventDefault(); p.click(); }
      return;
    }
    if (k === "f") { const b = document.getElementById("btn-flag"); if (b) b.click(); return; }
    if (k === "v") { const b = document.getElementById("btn-vi"); if (b) b.click(); return; }
    if (k === "r") { const b = document.getElementById("q-retry"); if (b) b.click(); return; }
    const n = /^[1-9]$/.test(k) ? Number(k) : null;
    if (n && !session.checked) {
      const opts = [...document.querySelectorAll(".answer-area .options .opt:not(:disabled)")];
      if (opts[n - 1]) { opts[n - 1].click(); e.preventDefault(); }
    }
  });

  // ---------------------------------------------------------------- results
  function finishSession(timedOut) {
    if (!session || session.finished) return;
    session.finished = true;
    if (staleStudy) { staleStudy = false; studyData = null; studyPromise = null; }
    const s = session;
    const total = s.questions.length;
    const score = s.answers.filter((a) => a.correct).length;
    const p = pct(score, total);
    const passed = p >= PASS_PCT;
    const duration = performance.now() - s.started;
    const area = s.opts.domain === "all" || !s.opts.domain ? "mixed" : DOMAINS[s.opts.domain].area;
    track("quiz_completed", { skill_area: area, quiz_length: total, score, duration_ms: Math.round(duration),
      quiz_mode: s.opts.mode, passed: passed ? 1 : 0 });

    const wrap = el("div", "runner");
    const top = el("div", "card result");
    top.appendChild(ring(p, "điểm", "lg " + (passed ? "ok" : "ko")));
    const info = el("div");
    if (s.opts.mode === "exam") info.appendChild(el("span", "verdict-badge " + (passed ? "ok" : "ko"), passed ? "Đạt" : "Chưa đạt (cần " + PASS_PCT + "%)"));
    info.append(el("h1", null, score + "/" + total + " câu đúng"),
      el("p", "muted", "Thời gian " + mmss(duration) +
        (s.answers.length < total ? " · " + (total - s.answers.length) + " câu chưa làm" : "") +
        (timedOut ? " · hết giờ" : "") + "."));
    const acts = el("div", "actionbar");
    const wrong = s.answers.filter((a) => !a.correct).map((a) => a.q);
    if (wrong.length) acts.appendChild(btn("Làm lại " + wrong.length + " câu sai", () =>
      beginSession(shuffle(wrong.slice()), Object.assign({}, s.opts, { pool: "retry" }))));
    acts.appendChild(btn("Bài mới", () => { session = null; startQuiz(); }, wrong.length ? "secondary" : null));
    acts.appendChild(btn("Về tổng quan", () => { session = null; go("home"); }, "ghost"));
    info.appendChild(acts);
    top.appendChild(info);
    wrap.appendChild(top);

    const byDomain = {};
    s.answers.forEach((a) => { const d = byDomain[a.q.domain] = byDomain[a.q.domain] || [0, 0]; d[1] += 1; if (a.correct) d[0] += 1; });
    if (Object.keys(byDomain).length) {
      const sec = el("div", "section card");
      sec.appendChild(el("h2", null, "Theo domain"));
      const rows = el("div", "domain-rows");
      DOMAIN_KEYS.filter((d) => byDomain[d]).forEach((d) => {
        const [ok, n] = byDomain[d];
        const r = el("div", "domain-row d-" + d);
        const line = el("div", "top-line"); line.append(el("span", "badge d-" + d, DOMAINS[d].vi), el("strong", null, ok + "/" + n + " · " + pct(ok, n) + "%"));
        r.append(line, meter(pct(ok, n)));
        rows.appendChild(r);
      });
      sec.appendChild(rows);
      wrap.appendChild(sec);
    }

    const review = el("div", "section");
    review.appendChild(el("div", "section-title")).appendChild(el("h2", null, "Xem lại từng câu"));
    const list = el("div", "review-list");
    s.answers.forEach((a, k) => {
      const det = el("details");
      const sum = el("summary");
      sum.append(el("span", "mark " + (a.correct ? "ok" : "ko"), a.correct ? "✓" : "✗"),
        el("span", "t", (k + 1) + ". " + a.q.stem.split("\n")[0]));
      if (a.retry) sum.appendChild(el("span", "retry-note " + (a.retry.correct ? "ok" : "ko"), a.retry.correct ? "làm lại đúng" : "làm lại vẫn sai"));
      det.appendChild(sum);
      det.addEventListener("toggle", () => {
        if (!det.open || det.dataset.drawn) return;
        det.dataset.drawn = "1";
        const body = el("div", "body");
        const stem = el("div", "stem"); stem.innerHTML = md(a.q.stem);
        const box = el("div", "answer-area");
        renderAnswerInputs(a.q, box, true, a.response);
        body.append(stem, a.q.code ? el("pre", "code", a.q.code) : el("span"), box, explanation(a.q, a.correct));
        det.appendChild(body);
      });
      list.appendChild(det);
    });
    if (!s.answers.length) list.appendChild(el("p", "muted", "Chưa có câu nào được trả lời."));
    review.appendChild(list);
    wrap.appendChild(review);
    s.resultNode = wrap;
    quizEl.replaceChildren(wrap);
    window.scrollTo(0, 0);
  }

  // ================================================================== progress
  const progressEl = document.getElementById("progress");

  function renderProgress() { withData(progressEl, drawProgress); }

  function drawProgress() {
    const s = summary();
    const frag = document.createDocumentFragment();
    if (!s.answers) {
      const e = el("div", "card empty");
      e.append(el("h2", null, "Chưa có dữ liệu"), el("p", null, "Làm vài câu hỏi, tiến độ của bạn sẽ hiện ở đây."),
        btn("Luyện 10 câu", () => quickQuiz({ mode: "practice", pool: "new", length: 10 })));
      progressEl.replaceChildren(e);
      return;
    }
    const stats = el("div", "stats");
    [[s.answers, "lượt trả lời"], [s.seen + "/" + bank.questions.length, "câu đã làm"], [s.accuracy + "%", "đúng trên mọi lượt"],
      [s.streak + " ngày", "chuỗi ngày học"]].forEach(([v, k]) => {
      const st = el("div", "stat"); st.append(el("div", "v", String(v)), el("div", "k", k)); stats.appendChild(st);
    });
    frag.appendChild(stats);

    // domains + activity
    const two = el("div", "grid cols-2 section");
    const dc = el("div", "card");
    dc.appendChild(el("h2", null, "Theo domain"));
    const rows = el("div", "domain-rows");
    DOMAIN_KEYS.forEach((k) => {
      const d = s.byDomain[k];
      const r = el("div", "domain-row d-" + k);
      const line = el("div", "top-line");
      line.append(el("span", "badge d-" + k, DOMAINS[k].vi), el("span", "small muted", d.seen ? pct(d.ok, d.seen) + "% đúng · " + d.seen + "/" + d.total + " câu" : "chưa làm"));
      r.append(line, meter(d.seen ? pct(d.ok, d.seen) : 0));
      rows.appendChild(r);
    });
    dc.appendChild(rows);
    const ac = el("div", "card");
    ac.appendChild(el("h2", null, "Hoạt động 14 ngày"));
    const counts = {};
    studyData.attempts.forEach((a) => { const k = dayKey(a.created_at); counts[k] = (counts[k] || 0) + 1; });
    const days = [];
    for (let i = 13; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); days.push(d); }
    const max = Math.max(1, ...days.map((d) => counts[dayKey(d)] || 0));
    const act = el("div", "activity");
    act.setAttribute("role", "img");
    act.setAttribute("aria-label", "Số câu trả lời mỗi ngày trong 14 ngày qua");
    days.forEach((d) => {
      const c = counts[dayKey(d)] || 0;
      const col = el("div", "day");
      const bar = el("i", c ? null : "zero"); bar.style.height = Math.max(3, (c / max) * 86) + "px"; bar.title = d.getDate() + "/" + (d.getMonth() + 1) + ": " + c + " câu";
      col.append(bar, el("span", null, String(d.getDate())));
      act.appendChild(col);
    });
    ac.appendChild(act);
    two.append(dc, ac);
    frag.appendChild(two);

    // modules
    const mc = el("div", "card section");
    const mt = el("div", "section-title"); mt.append(el("h2", null, "Theo module Microsoft Learn"), el("span", "small muted", "Sắp xếp từ yếu đến mạnh"));
    mc.appendChild(mt);
    const tw = el("div", "table-wrap");
    const table = el("table", "table");
    table.innerHTML = '<thead><tr><th>Module</th><th>Domain</th><th class="num">Đã làm</th><th class="num">Đúng</th><th></th></tr></thead>';
    const tb = el("tbody");
    Object.entries(s.byModule).sort((a, b) => {
      const pa = a[1].seen ? pct(a[1].ok, a[1].seen) : 101, pb = b[1].seen ? pct(b[1].ok, b[1].seen) : 101;
      return pa - pb || a[0].localeCompare(b[0]);
    }).forEach(([id, m]) => {
      const dom = bank.moduleDomain[id];
      const tr = el("tr");
      const name = el("td"); name.append(el("strong", null, id + " "), el("span", "small", bank.moduleTitle[id] || ""));
      const dtd = el("td"); dtd.appendChild(el("span", "badge d-" + dom, DOMAINS[dom].vi));
      const acc = el("td", "num");
      if (m.seen) { const mm = meter(pct(m.ok, m.seen)); mm.classList.add("d-" + dom); acc.append(mm, " " + pct(m.ok, m.seen) + "%"); } else acc.textContent = "–";
      const go = el("td", "num"); go.appendChild(btn("Luyện", () => quickQuiz({ mode: "practice", domain: "all", module: id, pool: "all", length: 10 }), "secondary small"));
      tr.append(name, dtd, el("td", "num", m.seen + "/" + m.total), acc, go);
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    tw.appendChild(table);
    mc.appendChild(tw);
    frag.appendChild(mc);

    const foot = el("div", "section");
    foot.appendChild(btn("Xóa toàn bộ tiến độ", deleteProgress, "danger small"));
    frag.appendChild(foot);
    progressEl.replaceChildren(frag);
  }

  async function deleteProgress() {
    if (!confirm("Xóa toàn bộ câu trả lời, câu đã đánh dấu và lịch sử hỏi AI của bạn? Không thể hoàn tác.")) return;
    const results = await Promise.all(["quiz_attempts", "flags", "chat_messages"].map((t) =>
      sb.from(t).delete().eq("user_id", user.id)));
    if (results.find((r) => r.error)) { toast("Chưa xóa được hết dữ liệu, hãy thử lại."); return; }
    track("progress_deleted", {});
    studyData = null;
    toast("Đã xóa tiến độ.");
    renderProgress();
  }

  // ================================================================== report a question
  const REASONS = {
    wrong_answer: "Đáp án có vẻ sai", unclear: "Đề khó hiểu / thiếu thông tin", typo: "Lỗi chính tả, hiển thị",
    outdated: "Nội dung đã cũ", other: "Khác",
  };
  const reportDialog = document.getElementById("report-dialog");
  const reportForm = document.getElementById("report-form");
  let reportFor = null;

  function openReport(q) {
    reportFor = q;
    reportForm.reset();
    document.getElementById("report-qid").textContent = q.id;
    if (typeof reportDialog.showModal === "function") reportDialog.showModal(); else reportDialog.setAttribute("open", "");
  }
  document.getElementById("report-cancel").addEventListener("click", () => reportDialog.close());
  reportForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const reason = (reportForm.querySelector("input[name=reason]:checked") || {}).value;
    if (!reason || !reportFor) return;
    const note = document.getElementById("report-note").value.trim();
    const send = document.getElementById("report-send");
    send.disabled = true;
    try {
      await ensureUser();
      const { error } = await sb.from("question_reports").insert({ question_id: reportFor.id, reason, note: note || null });
      if (error) throw error;
      track("question_reported", { question_id: reportFor.id, skill_area: DOMAINS[reportFor.domain].area, error_type: reason });
      reportDialog.close();
      toast("Đã gửi báo lỗi câu " + reportFor.id + ". Cảm ơn bạn!");
    } catch (err) {
      track("error_shown", { error_type: "save_failed", provider: "supabase" });
      toast("Chưa gửi được báo lỗi. Hãy thử lại.");
    } finally {
      send.disabled = false;
    }
  });

  // ================================================================== admin
  // Visible only when the database says this account is an admin (public.is_admin()); every admin query is
  // also checked by the database, so hiding the page is a convenience, not the security.
  let isAdmin = false;
  const navAdmin = document.getElementById("nav-admin");
  const adminEl = document.getElementById("admin");
  let adminTab = "overview";
  const adminState = { userQuery: "", userSort: "active", minAttempts: 3, reportStatus: "open" };

  async function refreshAdmin() {
    let ok = false;
    if (sb && signedIn()) {
      const { data, error } = await sb.rpc("is_admin");
      ok = !error && data === true;
    }
    isAdmin = ok;
    navAdmin.hidden = !ok;
    if (!ok && currentView() === "admin") go("home");
  }

  function fmtDate(d) { return d ? new Date(d).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" }) : "–"; }
  function ago(d) {
    if (!d) return "chưa hoạt động";
    const m = Math.round((Date.now() - new Date(d)) / 60000);
    if (m < 2) return "vừa xong";
    if (m < 60) return m + " phút trước";
    if (m < 1440) return Math.round(m / 60) + " giờ trước";
    return Math.round(m / 1440) + " ngày trước";
  }
  function correctResponse(q) {
    if (q.type === "yesno") return q.statements.map((s) => s.answer);
    if (q.type === "dropdown") return q.blanks.map((b) => b.answer);
    return q.answer.slice();
  }
  // Full question with its correct answer and explanation, for reviewing a reported or suspicious question.
  function questionDetail(q) {
    const box = el("div", "q-detail");
    if (q.case && bank.cases[q.case]) box.appendChild(el("p", "small muted", "Case study: " + bank.cases[q.case].title));
    const stem = el("div", "stem"); stem.innerHTML = md(q.stem); box.appendChild(stem);
    if (q.code) box.appendChild(el("pre", "code", q.code));
    const ans = el("div", "answer-area"); renderAnswerInputs(q, ans, true, correctResponse(q)); box.appendChild(ans);
    box.appendChild(explanation(q, true));
    return box;
  }

  function adminError(e) {
    track("error_shown", { error_type: "admin_load", provider: "supabase" });
    adminEl.appendChild(el("p", "error", "Không tải được dữ liệu quản trị: " + (e && e.message ? e.message : "lỗi không rõ")));
  }

  async function renderAdmin() {
    if (!isAdmin) { go("home"); return; }
    adminEl.replaceChildren(el("p", "skeleton", "Đang tải dữ liệu quản trị..."));
    try { await loadBank(); } catch (e) { adminEl.replaceChildren(); adminError(e); return; }
    const head = el("div", "page-head");
    head.append(el("h1", null, "Quản trị"), el("p", null, "Số liệu của mọi người học (không tính tài khoản dùng thử cũ). Chỉ tài khoản admin xem được trang này."));
    const tabs = el("div", "tabs");
    tabs.setAttribute("role", "tablist");
    [["overview", "Tổng quan"], ["users", "Người dùng"], ["questions", "Câu hỏi"], ["reports", "Báo lỗi"]].forEach(([k, t]) => {
      const b = btn(t, () => { adminTab = k; renderAdmin(); }, "tab");
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", adminTab === k ? "true" : "false");
      b.id = "tab-" + k;
      tabs.appendChild(b);
    });
    const body = el("div", "admin-body");
    adminEl.replaceChildren(head, tabs, body);
    body.appendChild(el("p", "skeleton", "Đang tải..."));
    try {
      if (adminTab === "overview") await adminOverview(body);
      if (adminTab === "users") await adminUsers(body);
      if (adminTab === "questions") await adminQuestions(body);
      if (adminTab === "reports") await adminReports(body);
    } catch (e) { body.replaceChildren(); adminError(e); }
    // badge with the open reports count on the Reports tab
    const { data } = await sb.from("question_reports").select("id", { count: "exact", head: false }).eq("status", "open");
    const n = (data || []).length;
    if (n) document.getElementById("tab-reports").appendChild(el("span", "count-badge", String(n)));
  }

  function statCards(items) {
    const stats = el("div", "stats");
    items.forEach(([v, k, sub]) => {
      const st = el("div", "stat");
      st.append(el("div", "v", String(v)), el("div", "k", k));
      if (sub) st.appendChild(el("div", "k small", sub));
      stats.appendChild(st);
    });
    return stats;
  }

  async function adminOverview(body) {
    const { data: o, error } = await sb.rpc("admin_overview");
    if (error) throw error;
    const frag = document.createDocumentFragment();
    frag.appendChild(statCards([
      [o.users_total, "người dùng", "+" + o.users_new_7d + " trong 7 ngày"],
      [o.active_today, "hoạt động hôm nay"],
      [o.active_7d + " / " + o.active_30d, "hoạt động 7 / 30 ngày"],
      [o.answers_today, "câu trả lời hôm nay", o.answers_total + " tổng cộng"],
      [o.accuracy_pct === null ? "–" : o.accuracy_pct + "%", "tỉ lệ đúng chung"],
      [o.learners_with_answers ? pct(o.returning_users, o.learners_with_answers) + "%" : "–", "quay lại học ≥ 2 ngày",
        o.returning_users + "/" + o.learners_with_answers + " người"],
    ]));
    const two = el("div", "grid cols-2 section");
    const c1 = el("div", "card");
    c1.appendChild(el("h2", null, "Câu trả lời mỗi ngày (30 ngày)"));
    c1.appendChild(barChart(o.daily || [], "answers", (r) => fmtDate(r.day) + ": " + r.answers + " câu, " + r.users + " người"));
    const c2 = el("div", "card");
    c2.appendChild(el("h2", null, "Người học hoạt động / đăng ký mới"));
    c2.appendChild(barChart(o.daily || [], "users", (r) => fmtDate(r.day) + ": " + r.users + " người hoạt động, " + r.signups + " đăng ký mới", "signups"));
    two.append(c1, c2);
    frag.appendChild(two);
    const c3 = el("div", "card section");
    c3.appendChild(el("h2", null, "Theo domain (mọi người học)"));
    const rows = el("div", "domain-rows");
    const byArea = Object.fromEntries((o.by_domain || []).map((r) => [r.skill_area, r]));
    DOMAIN_KEYS.forEach((k) => {
      const r = byArea[DOMAINS[k].area];
      const row = el("div", "domain-row d-" + k);
      const line = el("div", "top-line");
      line.append(el("span", "badge d-" + k, DOMAINS[k].vi), el("span", "small muted", r ? r.accuracy_pct + "% đúng · " + r.answers + " câu trả lời" : "chưa có"));
      row.append(line, meter(r ? r.accuracy_pct : 0));
      rows.appendChild(row);
    });
    c3.appendChild(rows);
    frag.appendChild(c3);
    if (o.open_reports) {
      const n = el("button", "next-item section");
      n.type = "button";
      const i = el("span", "ic"); i.appendChild(icon("flag"));
      const t = el("span", "txt"); t.append(el("strong", null, o.open_reports + " báo lỗi câu hỏi đang chờ xử lý"), el("span", null, "Xem và đánh dấu đã sửa"));
      n.append(i, t, el("span", "go", "›"));
      n.addEventListener("click", () => { adminTab = "reports"; renderAdmin(); });
      frag.appendChild(n);
    }
    body.replaceChildren(frag);
  }

  function barChart(rows, key, label, key2) {
    const max = Math.max(1, ...rows.map((r) => Math.max(r[key] || 0, key2 ? r[key2] || 0 : 0)));
    const chart = el("div", "activity tall");
    chart.setAttribute("role", "img");
    chart.setAttribute("aria-label", "Biểu đồ 30 ngày");
    rows.forEach((r, i) => {
      const col = el("div", "day");
      const stack = el("div", "bars");
      const b = el("i", r[key] ? null : "zero"); b.style.height = Math.max(3, (r[key] / max) * 120) + "px";
      stack.appendChild(b);
      if (key2) { const b2 = el("i", "alt" + (r[key2] ? "" : " zero")); b2.style.height = Math.max(3, (r[key2] / max) * 120) + "px"; stack.appendChild(b2); }
      col.title = label(r);
      col.append(stack, el("span", null, i % 5 === 4 || i === rows.length - 1 ? String(new Date(r.day).getDate()) : ""));
      chart.appendChild(col);
    });
    if (key2) {
      const wrap = el("div");
      const legend = el("div", "legend small muted");
      legend.innerHTML = '<span><i class="sw"></i>hoạt động</span><span><i class="sw alt"></i>đăng ký mới</span>';
      wrap.append(chart, legend);
      return wrap;
    }
    return chart;
  }

  async function adminUsers(body) {
    const { data, error } = await sb.rpc("admin_users");
    if (error) throw error;
    const users = data || [];
    const draw = () => {
      const q = adminState.userQuery.toLowerCase();
      let list = users.filter((u) => !q || (u.name || "").toLowerCase().includes(q) || (u.email || "").toLowerCase().includes(q));
      const by = { active: (a, b) => new Date(b.last_active_at || 0) - new Date(a.last_active_at || 0),
        answers: (a, b) => b.answers - a.answers, joined: (a, b) => new Date(b.joined_at) - new Date(a.joined_at) };
      list = list.slice().sort(by[adminState.userSort]);
      tbody.replaceChildren();
      list.forEach((u) => {
        const tr = el("tr");
        const who = el("td");
        const line = el("div", "user-cell");
        const av = el("span", "avatar", (u.name || u.email || "?").trim().slice(0, 1).toUpperCase());
        if (u.avatar_url && /^https:\/\//.test(u.avatar_url)) { const img = el("img"); img.src = u.avatar_url; img.alt = ""; img.referrerPolicy = "no-referrer"; img.addEventListener("error", () => img.remove()); av.appendChild(img); }
        const nm = el("div"); nm.append(el("strong", null, (u.name || "(chưa có tên)") + (u.is_admin ? " · admin" : "")), el("div", "small muted", u.email || ""));
        line.append(av, nm); who.appendChild(line);
        const acc = el("td", "num");
        if (u.answers) { acc.append(meter(u.accuracy_pct), " " + u.accuracy_pct + "%"); } else acc.textContent = "–";
        tr.append(who, el("td", null, fmtDate(u.joined_at)), el("td", null, ago(u.last_active_at)),
          el("td", "num", String(u.answers)), el("td", "num", u.questions_seen + "/" + bank.questions.length),
          el("td", "num", String(u.active_days)), acc);
        tbody.appendChild(tr);
      });
      count.textContent = list.length + " / " + users.length + " người dùng";
    };
    const bar = el("div", "toolbar");
    const search = el("input"); search.type = "search"; search.placeholder = "Tìm theo tên hoặc email"; search.value = adminState.userQuery;
    search.setAttribute("aria-label", "Tìm người dùng");
    search.addEventListener("input", () => { adminState.userQuery = search.value; draw(); });
    const sort = el("select"); sort.setAttribute("aria-label", "Sắp xếp");
    [["active", "Hoạt động gần nhất"], ["answers", "Làm nhiều câu nhất"], ["joined", "Mới tham gia"]].forEach(([v, t]) => { const o = el("option", null, t); o.value = v; sort.appendChild(o); });
    sort.value = adminState.userSort;
    sort.addEventListener("change", () => { adminState.userSort = sort.value; draw(); });
    const count = el("span", "small muted");
    bar.append(search, sort, count);
    const card = el("div", "card");
    const tw = el("div", "table-wrap");
    const table = el("table", "table");
    table.innerHTML = '<thead><tr><th>Người dùng</th><th>Tham gia</th><th>Hoạt động</th><th class="num">Lượt trả lời</th><th class="num">Câu đã làm</th><th class="num">Số ngày học</th><th class="num">Đúng</th></tr></thead>';
    const tbody = el("tbody"); table.appendChild(tbody); tw.appendChild(table); card.append(bar, tw);
    body.replaceChildren(card);
    draw();
  }

  async function adminQuestions(body) {
    const { data, error } = await sb.rpc("admin_question_stats");
    if (error) throw error;
    const stats = Object.fromEntries((data || []).map((r) => [r.question_id, r]));
    const draw = () => {
      const rows = bank.questions.map((q) => Object.assign({ q }, stats[q.id] || { attempts: 0, learners: 0, accuracy_pct: null, flags: 0, open_reports: 0 }))
        .filter((r) => r.open_reports > 0 || r.attempts >= adminState.minAttempts)
        .sort((a, b) => (b.open_reports - a.open_reports) || ((a.accuracy_pct ?? 101) - (b.accuracy_pct ?? 101)) || (b.flags - a.flags));
      list.replaceChildren();
      rows.slice(0, 100).forEach((r) => {
        const q = r.q;
        const det = el("details", "q-row");
        const sum = el("summary");
        const left = el("div", "q-main");
        left.append(el("span", "badge d-" + q.domain, q.id + " · " + q.module), el("span", "t", q.stem.split("\n")[0]));
        const nums = el("div", "q-nums small");
        const acc = r.accuracy_pct === null ? "–" : r.accuracy_pct + "%";
        nums.append(el("span", r.accuracy_pct !== null && r.accuracy_pct < 30 ? "warn-text" : null, "đúng " + acc),
          el("span", null, r.attempts + " lượt · " + r.learners + " người"),
          el("span", null, "⚑ " + r.flags));
        if (r.open_reports) nums.appendChild(el("span", "count-badge", r.open_reports + " báo lỗi"));
        sum.append(left, nums);
        det.appendChild(sum);
        det.addEventListener("toggle", () => { if (det.open && !det.dataset.drawn) { det.dataset.drawn = "1"; det.appendChild(questionDetail(q)); } });
        list.appendChild(det);
      });
      if (!rows.length) list.appendChild(el("p", "muted", "Chưa có câu nào đủ " + adminState.minAttempts + " lượt trả lời."));
      info.textContent = rows.length + " câu, sắp xếp: có báo lỗi trước, rồi tỉ lệ đúng thấp nhất." + (rows.length > 100 ? " Hiện 100 câu đầu." : "");
    };
    const bar = el("div", "toolbar");
    const chips = el("div", "chips");
    chips.appendChild(el("span", "small muted", "Ít nhất"));
    [1, 3, 5, 10].forEach((n) => chips.appendChild(chip(n + " lượt", null, adminState.minAttempts === n, () => { adminState.minAttempts = n; adminQuestions(body); })));
    const info = el("span", "small muted");
    bar.append(chips, info);
    const list = el("div", "review-list");
    const card = el("div", "card");
    card.append(bar, list);
    body.replaceChildren(card);
    draw();
  }

  async function adminReports(body) {
    const { data, error } = await sb.rpc("admin_reports");
    if (error) throw error;
    const all = data || [];
    const bar = el("div", "toolbar");
    const chips = el("div", "chips");
    [["open", "Đang mở"], ["fixed", "Đã sửa"], ["dismissed", "Bỏ qua"], ["all", "Tất cả"]].forEach(([v, t]) => {
      chips.appendChild(chip(t, v === "all" ? all.length : all.filter((r) => r.status === v).length, adminState.reportStatus === v,
        () => { adminState.reportStatus = v; adminReports(body); }));
    });
    bar.appendChild(chips);
    const list = el("div", "report-list");
    const shown = all.filter((r) => adminState.reportStatus === "all" || r.status === adminState.reportStatus);
    shown.forEach((r) => {
      const q = bank.byId[r.question_id];
      const card = el("div", "report-card status-" + r.status);
      const top = el("div", "report-top");
      top.append(el("span", q ? "badge d-" + q.domain : "badge", r.question_id + (q ? " · " + q.module : "")),
        el("strong", null, REASONS[r.reason] || r.reason),
        el("span", "small muted", fmtDate(r.created_at) + " · " + (r.reporter_name || r.reporter_email || "người dùng")),
        el("span", "status-pill " + r.status, { open: "Đang mở", fixed: "Đã sửa", dismissed: "Bỏ qua" }[r.status]));
      card.appendChild(top);
      if (q) card.appendChild(el("p", "small", q.stem.split("\n")[0]));
      if (r.note) card.appendChild(el("blockquote", "note", r.note));
      const acts = el("div", "actionbar");
      const detailBox = el("div");
      if (q) acts.appendChild(btn("Xem câu hỏi", () => { if (detailBox.childNodes.length) detailBox.replaceChildren(); else detailBox.replaceChildren(questionDetail(q)); }, "secondary small"));
      const setStatus = (status) => async () => {
        const { error: e } = await sb.from("question_reports")
          .update({ status, resolved_at: status === "open" ? null : new Date().toISOString() }).eq("id", r.id);
        if (e) { toast("Chưa cập nhật được: " + e.message); return; }
        track("report_resolved", { question_id: r.question_id, error_type: status });
        toast(status === "fixed" ? "Đã đánh dấu đã sửa." : status === "dismissed" ? "Đã bỏ qua báo lỗi." : "Đã mở lại báo lỗi.");
        renderAdmin();
      };
      if (r.status === "open") acts.append(btn("Đã sửa", setStatus("fixed"), "small"), btn("Bỏ qua", setStatus("dismissed"), "ghost small"));
      else acts.appendChild(btn("Mở lại", setStatus("open"), "ghost small"));
      card.append(acts, detailBox);
      list.appendChild(card);
    });
    if (!shown.length) list.appendChild(el("p", "muted", adminState.reportStatus === "open" ? "Không có báo lỗi nào đang chờ. 🎉" : "Không có báo lỗi nào."));
    const card = el("div", "card");
    card.append(bar, list);
    body.replaceChildren(card);
  }

  // ================================================================== ask the coach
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

  const chat = document.getElementById("chat");
  const form = document.getElementById("ask-form");
  const box = document.getElementById("question");
  let questionIndex = 0;
  const suggest = document.getElementById("ask-suggest");
  ["Khi nào dùng calculated column thay vì measure?", "CALCULATE thay đổi filter context như thế nào?", "Cách cấu hình row-level security (RLS)?"].forEach((t) => {
    suggest.appendChild(chip(t, null, false, () => { box.value = t; box.focus(); }));
  });

  function bubble(cls, text) {
    const b = el("div", "msg " + cls, text);
    chat.appendChild(b);
    b.scrollIntoView({ behavior: "smooth", block: "end" });
    return b;
  }

  async function callCoach(question, area, deeper) {
    if (!CFG.coachApiUrl) {
      return { provider: "stub", model: "none", skill_area: area, input_tokens: 0, output_tokens: 0, is_fallback: 0,
        answer: "AI coach đang được phát triển. Trong lúc chờ, bạn có thể xem hướng dẫn ôn thi chính thức của PL-300 bên dưới, hoặc luyện câu hỏi theo đúng chủ đề ở trang Luyện đề.",
        links: [{ title: "PL-300 study guide (Microsoft Learn)", url: "https://learn.microsoft.com/credentials/certifications/resources/study-guides/pl-300" }] };
    }
    const r = await fetch(CFG.coachApiUrl, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: question, skill_area: area, deeper: !!deeper }) });
    if (r.status === 429) throw Object.assign(new Error("rate limited"), { type: "rate_limit" });
    if (!r.ok) throw Object.assign(new Error("provider error"), { type: "provider" });
    return r.json();
  }

  function renderAnswer(res, question, area) {
    const b = bubble("bot", res.answer);
    if (res.links && res.links.length) {
      const list = el("div", "meta");
      list.append("Nguồn:");
      res.links.forEach((l) => {
        const a = el("a", null, l.title);
        a.href = l.url; a.target = "_blank"; a.rel = "noopener";
        a.addEventListener("click", () => {
          const u = new URL(l.url);
          track("doc_link_clicked", { link_domain: u.hostname, link_path: u.pathname.slice(0, 100), provider: res.provider });
        });
        list.appendChild(a);
      });
      b.appendChild(list);
    }
    const meta = el("div", "meta");
    meta.append("Câu trả lời có hữu ích không?");
    const rate = (rating) => () => {
      track("answer_rated", { rating: rating, provider: res.provider, model: res.model, skill_area: area });
      meta.textContent = "Cảm ơn bạn đã đánh giá!";
    };
    meta.append(btn("Có", rate("helpful"), "secondary"), btn("Không", rate("not_helpful"), "secondary"),
      btn("Giải thích sâu hơn", () => { track("explain_more_clicked", { provider: res.provider, skill_area: area }); ask(question, true); }, "secondary"));
    b.appendChild(meta);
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
      bubble("bot", "Xin lỗi, chưa trả lời được (" + type + "). Hãy thử lại.");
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

  authReady.then(() => route());
})();
