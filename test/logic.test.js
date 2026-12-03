/* Unit tests for the pure domain logic in shared/logic.js.
   Run with:  npm test   (or:  node --test)
   No DOM, no build step — these exercise the exact code that ships in the bundle. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const LW = require("../shared/logic.js");

test("esc() escapes HTML-significant characters", () => {
  assert.equal(LW.esc('<a href="x">&'), "&lt;a href=&quot;x&quot;&gt;&amp;");
  assert.equal(LW.esc("it's a <'quote'>"), "it&#39;s a &lt;&#39;quote&#39;&gt;");   // single quote escaped too
  assert.equal(LW.esc("plain"), "plain");
  assert.equal(LW.esc(5), "5");
});

test("classifySpec() maps roles to the right specialty (order-sensitive rules)", () => {
  const cases = [
    ["Data Engineer", "Data Engineering"],
    ["Frontend Engineer", "Frontend"],
    ["Backend Engineer", "Backend"],
    ["Full-Stack Engineer", "Full-Stack"],
    ["QA Engineer", "QA / Test"],
    ["Software Engineer in Test (SET)", "QA / Test"],   // QA wins over generic Engineering
    ["SRE & Platform Engineer", "SRE / Infra"],
    ["Engineering Manager", "Engineering Management"],
    ["Senior Product Manager (Sr. PdM)", "Product Management"],
    ["iOS Engineer", "Mobile"],
    ["Security Engineer", "Security"],
    ["AI Engineer", "AI / ML"],
    ["UI/UX Designer", "UI/UX & Design"],
    ["Mechanical Engineer", "Hardware & Mfg"],          // Hardware wins over generic Engineering
    ["Marketing Manager", "Sales & BD"],                // Sales/BD wins over generic Management
    ["Recruiter", "Corporate & Ops"],
    ["Random Unmatched Title", "Other"],
  ];
  for (const [role, spec] of cases) {
    assert.equal(LW.classifySpec({ role }), spec, `role="${role}"`);
  }
});

test("classifySpec() routes Computer Vision titles to the CV spec, before generic AI / ML", () => {
  for (const role of ["Computer Vision Engineer", "コンピュータビジョンエンジニア", "画像認識AIエンジニア", "Object Detection Researcher"]) {
    assert.equal(LW.classifySpec({ role }), "Computer Vision", `role="${role}"`);
  }
  // A plain AI/ML title with no vision signal still lands in AI / ML (CV did not swallow it).
  assert.equal(LW.classifySpec({ role: "AI Engineer" }), "AI / ML");
  // "Computer Vision" is a real, non-hidden SPECS member (an empty-but-valid filter today).
  assert.ok(LW.SPECS.includes("Computer Vision"));
  assert.ok(!LW.HIDDEN_SPECS.includes("Computer Vision"));
});

test("classifySpec() splits Machine Learning out of AI / ML; generative-AI stays AI / ML", () => {
  for (const role of ["Machine Learning Engineer", "機械学習エンジニア", "MLOps Engineer", "Data Scientist", "Deep Learning Researcher"]) {
    assert.equal(LW.classifySpec({ role }), "Machine Learning", `role="${role}"`);
  }
  // Generative / LLM / agent roles remain under AI / ML (not swallowed by the ML rule).
  for (const role of ["AI Engineer", "LLM Application Engineer", "生成AIエンジニア", "AI Agent Engineer"]) {
    assert.equal(LW.classifySpec({ role }), "AI / ML", `role="${role}"`);
  }
  assert.ok(LW.SPECS.includes("Machine Learning") && !LW.HIDDEN_SPECS.includes("Machine Learning"));
});

test("classifySpec() considers the tech stack, not just the title", () => {
  // bare "Engineer" would be Software Engineering, but a dbt stack pushes it to Data Engineering
  assert.equal(LW.classifySpec({ role: "Engineer", stack: ["dbt"] }), "Data Engineering");
  assert.equal(LW.classifySpec({ role: "Engineer" }), "Software Engineering");
});

test("classifySpec() ignores non-tech discipline tags on the stack (no DevOps->SRE / Data&AI->AI hijack)", () => {
  // the bug: discipline labels ride in on job.stack and swept hundreds of jobs into SRE/AI
  assert.equal(LW.classifySpec({ role: "Backend Engineer", stack: ["DevOps", "AWS", "Data & AI"] }), "Backend");
  assert.equal(LW.classifySpec({ role: "Product Manager", stack: ["DevOps"] }), "Product Management");
  assert.equal(LW.classifySpec({ role: "Security Engineer", stack: ["DevOps", "Data & AI"] }), "Security");
});

test("classifySpec() falls back to the backend job.domain hint for titles it can't place", () => {
  // the stripped display tags no longer classify on their own (web #28 sends job.domain)
  assert.equal(LW.classifySpec({ role: "日本語タイトルのみ", stack: ["Frontend"] }), "Other");
  // a valid domain hint rescues an otherwise-Other job; a title match still wins over it
  assert.equal(LW.classifySpec({ role: "日本語タイトルのみ", domain: "AI / ML" }), "AI / ML");
  assert.equal(LW.classifySpec({ role: "Security Engineer", domain: "AI / ML" }), "Security");
  assert.equal(LW.classifySpec({ role: "日本語タイトルのみ", domain: "NotASpec" }), "Other");
});

test("NON_TECH denylists 'just a tool' tags so they never show in the tech-stack facet", () => {
  // products/tools, not engineering skills a candidate filters by
  for (const tool of ["GitHub", "Datadog", "Salesforce"]) assert.ok(LW.NON_TECH.indexOf(tool) > -1, tool);
  // the leaked discipline label
  assert.ok(LW.NON_TECH.indexOf("Full-Stack") > -1);
  // real skills stay IN the facet
  for (const skill of ["AWS", "Python", "Kubernetes", "Terraform", "Airflow", "BigQuery", "Snowflake"]) {
    assert.ok(LW.NON_TECH.indexOf(skill) === -1, skill);
  }
  // Salesforce no longer leaks into the Sales & BD bucket via the "sales" substring
  assert.notEqual(LW.classifySpec({ role: "日本語タイトルのみ", stack: ["Salesforce"] }), "Sales & BD");
});

test("matchesFilter() supports multi-select (arrays OR within a facet, still AND across)", () => {
  const be = { spec: "Backend", stack: ["AWS", "Go"], jp: "business", loc: "Tokyo", remote: "full" };
  const fe = { spec: "Frontend", stack: ["React"], jp: "none", loc: "Osaka", remote: "no" };
  // spec array: either matches
  assert.equal(LW.matchesFilter(be, { spec: ["Backend", "Frontend"] }), true);
  assert.equal(LW.matchesFilter(fe, { spec: ["Backend", "Frontend"] }), true);
  assert.equal(LW.matchesFilter(be, { spec: ["Frontend"] }), false);
  // stack array: job matches if it carries ANY selected tech
  assert.equal(LW.matchesFilter(be, { stack: ["Go", "Rust"] }), true);
  assert.equal(LW.matchesFilter(be, { stack: ["Rust"] }), false);
  // facets AND together
  assert.equal(LW.matchesFilter(be, { spec: ["Backend"], loc: ["Osaka"] }), false);
  // empty array = no constraint; scalar form still works (back-compat)
  assert.equal(LW.matchesFilter(be, { spec: [] }), true);
  assert.equal(LW.matchesFilter(be, { spec: "Backend" }), true);
});

test("NON_TECH is exposed and lists disciplines, not technologies", () => {
  assert.ok(LW.NON_TECH.includes("DevOps") && LW.NON_TECH.includes("Engineering Manager"));
  assert.ok(!LW.NON_TECH.includes("AWS") && !LW.NON_TECH.includes("Python"));
});

test("HIDDEN_SPECS lists non-tech buckets, all members of SPECS", () => {
  for (const s of ["Corporate & Ops", "Management", "Sales & BD", "Consulting", "Other"]) {
    assert.ok(LW.HIDDEN_SPECS.includes(s), `${s} should be hidden`);
  }
  // never hide an engineering bucket, and every hidden value must be a real spec
  assert.ok(!LW.HIDDEN_SPECS.includes("Software Engineering"));
  assert.ok(!LW.HIDDEN_SPECS.includes("Security"));
  for (const s of LW.HIDDEN_SPECS) assert.ok(LW.SPECS.includes(s), `hidden "${s}" not in SPECS`);
});

test("classifySpec() handles Japanese role titles", () => {
  assert.equal(LW.classifySpec({ role: "セキュリティエンジニア" }), "Security");
  assert.equal(LW.classifySpec({ role: "プロダクトマネージャー" }), "Product Management");
  assert.equal(LW.classifySpec({ role: "データサイエンティスト" }), "Machine Learning"); // data science moved to Machine Learning (ML split, 2026-12-03)
  assert.equal(LW.classifySpec({ role: "軽貨物ドライバー" }), "Corporate & Ops");
});

test("classifySpec() classifies on the part before the — division suffix", () => {
  assert.equal(LW.classifySpec({ role: "Frontend Engineer — Platform Division" }), "Frontend");
});

test("classifySpec() falls back to job.domain only when nothing else matches", () => {
  // unrecognised title: the hint rescues it from the hidden "Other" bucket
  assert.equal(LW.classifySpec({ role: "日本語タイトルのみ", stack: [], domain: "Frontend" }), "Frontend");
  // a real title/tech match always wins over the hint (enum is unreliable on non-eng rows)
  assert.equal(LW.classifySpec({ role: "採用担当", domain: "Backend" }), "Corporate & Ops");
  assert.equal(LW.classifySpec({ role: "Backend Engineer", domain: "SRE / Infra" }), "Backend");
  // junk / non-SPECS hints are ignored
  assert.equal(LW.classifySpec({ role: "日本語タイトルのみ", domain: "Wizard" }), "Other");
  assert.equal(LW.classifySpec({ role: "日本語タイトルのみ", domain: 7 }), "Other");
  assert.equal(LW.classifySpec({ role: "日本語タイトルのみ" }), "Other");
});

test("every classifySpec() result is a member of the canonical SPECS list", () => {
  const rolesProbe = ["Data Engineer","QA Engineer","iOS Engineer","Security Lead","Marketing","Recruiter","zzz"];
  for (const role of rolesProbe) assert.ok(LW.SPECS.includes(LW.classifySpec({ role })));
  // and every rule's declared spec is in SPECS (guards future edits from drift)
  for (const rule of LW.SPEC_RULES) assert.ok(LW.SPECS.includes(rule.spec), `rule spec "${rule.spec}" not in SPECS`);
});

test("locFromAddr() returns prefecture, with a ward only directly under it", () => {
  assert.equal(LW.locFromAddr("東京都港区芝浦3-1-21"), "東京都港区");
  assert.equal(LW.locFromAddr("東京都港区芝浦3-1-21 msb Tamachi 田町ステーションタワー"), "東京都港区");
  assert.equal(LW.locFromAddr("大阪府大阪市北区梅田"), "大阪府");     // designated-city ward collapses
  assert.equal(LW.locFromAddr("神奈川県横浜市西区"), "神奈川県");
  assert.equal(LW.locFromAddr("Tamachi, Tokyo"), "東京都");           // city-name fallback, no ward
  assert.equal(LW.locFromAddr("Remote / フルリモート"), "");          // no prefecture found
  assert.equal(LW.locFromAddr(""), "");
  assert.equal(LW.locFromAddr(null), "");
  // multi-office: a ward belonging to a SECOND prefecture must not bleed onto the first
  assert.equal(LW.locFromAddr("大阪府大阪市 / 東京都港区"), "大阪府");
  assert.equal(LW.locFromAddr("大阪府 東京都港区"), "大阪府");
});

test("salaryMax() takes the top of the band, with a clean fallback for free-text", () => {
  assert.equal(LW.salaryMax({ salary: "¥8M – ¥13M" }), "¥13M DOE");
  assert.equal(LW.salaryMax({ salary: "¥6.5M – ¥12M" }), "¥12M DOE");
  assert.equal(LW.salaryMax({ salary: "¥10M" }), "¥10M DOE");
  // free-text / missing salary -> neutral fallback (never a paragraph, never "undefined DOE")
  assert.equal(LW.salaryMax({ salary: "条件は経歴により柔軟に検討" }), "DOE");
  assert.equal(LW.salaryMax({ salary: "条件は経歴により柔軟に検討" }, "Negotiable"), "Negotiable");
  assert.equal(LW.salaryMax({}), "DOE");
  assert.equal(LW.salaryMax({ salary: null }, "応相談"), "応相談");
});

test("salaryMax() converts Japanese 万-yen bands (imported/scraped rows) to ¥M", () => {
  assert.equal(LW.salaryMax({ salary: "800万〜1300万円" }), "¥13M DOE");   // top of band
  assert.equal(LW.salaryMax({ salary: "年収600万円" }), "¥6M DOE");
  assert.equal(LW.salaryMax({ salary: "1,200万円" }), "¥12M DOE");          // thousands separator
  assert.equal(LW.salaryMax({ salary: "450万〜750万" }), "¥7.5M DOE");      // non-integer millions
  // a ¥M band still wins (the 万 branch only runs when no ¥M is present)
  assert.equal(LW.salaryMax({ salary: "¥8M – ¥13M（約1300万円）" }), "¥13M DOE");
});

test("normalizeJobIds() coerces, drops junk, de-dupes, preserves order", () => {
  assert.deepEqual(LW.normalizeJobIds([1, 2, 2, 3]), [1, 2, 3]);
  assert.deepEqual(LW.normalizeJobIds(["4", "5", 5]), [4, 5]);            // strings → ints, de-duped
  assert.deepEqual(LW.normalizeJobIds([0, -1, null, undefined, "x", NaN, 7]), [7]); // junk dropped
  assert.deepEqual(LW.normalizeJobIds("not-an-array"), []);
  assert.deepEqual(LW.normalizeJobIds([]), []);
});

test("normalizeJobIds() caps the batch so one request can't drive unbounded DB work", () => {
  const huge = Array.from({ length: 1000 }, (_, i) => i + 1);
  const out = LW.normalizeJobIds(huge);
  assert.ok(out.length <= 200, `expected <=200, got ${out.length}`);
  assert.deepEqual(out.slice(0, 3), [1, 2, 3]); // keeps the first ids, in order
});

test("routeFor() maps a hash to its route name (and every route round-trips)", () => {
  assert.equal(LW.routeFor("#/"), "home");
  assert.equal(LW.routeFor(""), "home");
  assert.equal(LW.routeFor(null), "home");
  assert.equal(LW.routeFor("#/jobs"), "jobs");
  assert.equal(LW.routeFor("#/companies"), "companies");
  assert.equal(LW.routeFor("#/articles"), "articles");
  assert.equal(LW.routeFor("#/cv"), "cv");
  assert.equal(LW.routeFor("#/post"), "post");
  assert.equal(LW.routeFor("#/privacy"), "privacy");
  assert.equal(LW.routeFor("#/unknown"), "home");           // unknown → home
  // every route in the canonical table resolves back to itself
  for (const name of Object.keys(LW.ROUTES)) assert.equal(LW.routeFor(LW.ROUTES[name]), name, `route ${name}`);
});

test("jpTagClass() maps Japanese level to a CSS class", () => {
  assert.equal(LW.jpTagClass("none"), "tag--jp-none");
  assert.equal(LW.jpTagClass("business"), "tag--jp-high");
  assert.equal(LW.jpTagClass("conversational"), "tag--jp-mid");
  assert.equal(LW.jpTagClass("anything-else"), "tag--jp-mid");
});

test("hasActiveFilter() is true only when some facet is set", () => {
  assert.equal(LW.hasActiveFilter({}), false);
  assert.equal(LW.hasActiveFilter({ q: "", jp: "", spec: "" }), false);
  assert.equal(LW.hasActiveFilter({ q: "go" }), true);
  assert.equal(LW.hasActiveFilter({ jp: "none" }), true);
  assert.equal(LW.hasActiveFilter({ remote: "full" }), true);
  assert.equal(LW.hasActiveFilter({ spec: "Backend" }), true);
  assert.equal(LW.hasActiveFilter({ loc: "東京都港区" }), true);
  assert.equal(LW.hasActiveFilter({ stack: "Go" }), true);
  assert.equal(LW.hasActiveFilter(null), false);
});

test("searchHay() builds a lowercased index across role/jaRole/company/stack/spec", () => {
  const hay = LW.searchHay({ role: "Backend Engineer", stack: ["Go", "AWS"], spec: "Backend" }, "バックエンド", "TechTouch");
  assert.ok(hay.includes("backend engineer"));
  assert.ok(hay.includes("バックエンド"));
  assert.ok(hay.includes("techtouch"));
  assert.ok(hay.includes("go aws"));
  assert.equal(hay, hay.toLowerCase());
});

test("matchesFilter() honours each facet", () => {
  const job = { jp: "business", remote: "partial", spec: "Backend", loc: "東京都港区", stack: ["Go"], _hay: "backend engineer go techtouch" };
  assert.equal(LW.matchesFilter(job, {}), true);
  assert.equal(LW.matchesFilter(job, { jp: "business" }), true);
  assert.equal(LW.matchesFilter(job, { jp: "none" }), false);
  assert.equal(LW.matchesFilter(job, { remote: "partial" }), true);
  assert.equal(LW.matchesFilter(job, { remote: "full" }), false);
  assert.equal(LW.matchesFilter(job, { spec: "Backend" }), true);
  assert.equal(LW.matchesFilter(job, { spec: "Frontend" }), false);
  assert.equal(LW.matchesFilter(job, { stack: "Go" }), true);
  assert.equal(LW.matchesFilter(job, { stack: "Rust" }), false);
  assert.equal(LW.matchesFilter(job, { loc: "東京都港区" }), true);
  assert.equal(LW.matchesFilter(job, { loc: "大阪府" }), false);
  assert.equal(LW.matchesFilter(job, { q: "go" }), true);
  assert.equal(LW.matchesFilter(job, { q: "python" }), false);
});

test("matchesFilter() builds a haystack on the fly when _hay is absent", () => {
  const job = { role: "Rust Engineer", stack: ["Rust"], spec: "Backend" };
  assert.equal(LW.matchesFilter(job, { q: "rust" }), true);
});

test("filterJobs() filters then sorts hot roles first, preserving the rest", () => {
  const jobs = [
    { role: "A", spec: "Backend", hot: false },
    { role: "B", spec: "Backend", hot: true },
    { role: "C", spec: "Frontend", hot: false },
    { role: "D", spec: "Backend", hot: false },
  ];
  const out = LW.filterJobs(jobs, { spec: "Backend" });
  assert.deepEqual(out.map((j) => j.role), ["B", "A", "D"]); // B (hot) first; A,D keep order
});

test("formatJdText() returns '' for empty / non-string input", () => {
  assert.equal(LW.formatJdText(null), "");
  assert.equal(LW.formatJdText(undefined), "");
  assert.equal(LW.formatJdText(42), "");
  assert.equal(LW.formatJdText({}), "");
  assert.equal(LW.formatJdText(""), "");
});

test("formatJdText() normalizes newlines, trailing spaces, blank runs and outer blanks", () => {
  assert.equal(LW.formatJdText("a\r\nb\rc"), "a\nb\nc");                 // CRLF / CR → LF
  assert.equal(LW.formatJdText("line one   \nline two\t"), "line one\nline two"); // per-line rstrip
  assert.equal(LW.formatJdText("a\n\n\n\nb"), "a\n\nb");                 // 3+ newlines → exactly 2
  assert.equal(LW.formatJdText("\n\n  \na\n\n"), "a");                   // outer blank lines trimmed
});

test("formatJdText() unifies bullet glyphs to '- ' (JP glued and EN spaced variants)", () => {
  assert.equal(LW.formatJdText("・フロントエンド開発"), "- フロントエンド開発"); // glued JP bullet
  assert.equal(LW.formatJdText("• item"), "- item");
  assert.equal(LW.formatJdText("● item\n○ item\n◦ item\n‣ item\n▪ item\n▫ item\n■ item"),
    "- item\n- item\n- item\n- item\n- item\n- item\n- item");
  assert.equal(LW.formatJdText("* item"), "- item");
  assert.equal(LW.formatJdText("– dash item\n— em item\n‐ hyphen item"), "- dash item\n- em item\n- hyphen item");
  assert.equal(LW.formatJdText("-glued"), "- glued");                    // bare "-" glued to content
  assert.equal(LW.formatJdText("  - indented item"), "- indented item"); // indent dropped
  assert.equal(LW.formatJdText("- already fine"), "- already fine");
});

test("formatJdText() keeps numbered markers, ※ notes, and prose dashes/asterisks as-is", () => {
  assert.equal(LW.formatJdText("1. 書類選考\n2) 面接\n①応募\n②内定"), "1. 書類選考\n2) 面接\n①応募\n②内定");
  assert.equal(LW.formatJdText("※経験者優遇"), "※経験者優遇");
  assert.equal(LW.formatJdText("1.5 years of experience"), "1.5 years of experience"); // decimal ≠ marker
  assert.equal(LW.formatJdText("*emphasis* is not a bullet"), "*emphasis* is not a bullet"); // glued * kept
  assert.equal(LW.formatJdText("—glued em dash stays"), "—glued em dash stays");
});

test("formatJdText() unifies divider lines to '---' instead of reading them as bullets", () => {
  // markdown thematic breaks, plain rulers, and the JP / fullwidth rules the live JDs use
  const rules = ["---", "***", "___", "* * *", "- - -", "=====", "-------", "  ---  ", "*\t*\t*",
    "ーーーー", "ーーー", "────", "――――", "━━━━", "＝＝＝＝", "－－－－", "￣￣￣￣", "———"];
  for (const rule of rules) {
    assert.equal(LW.formatJdText("a\n" + rule + "\nb"), "a\n---\nb", `${JSON.stringify(rule)} should be a divider`);
  }
  // the regression: "---" used to become the bullet "- --", "* * *" the bullet "- * *"
  assert.equal(LW.formatJdText("---"), "---");
  assert.equal(LW.formatJdText("* * *"), "---");
  // real bullets are still bullets
  assert.equal(LW.formatJdText("- item\n* item\n・item"), "- item\n- item\n- item");
  // too short / mixed with text → not a divider
  for (const s of ["--", "ーー", "3-5 years", "a --- b", "=== Title ===", "サーバー", "**bold**"]) {
    assert.notEqual(LW.formatJdText(s), "---", `${JSON.stringify(s)} must not be a divider`);
  }
});

test("formatJdText() inserts a blank line before headings so sections breathe", () => {
  assert.equal(LW.formatJdText("intro\n【募集背景】\n増員です。"), "intro\n\n【募集背景】\n増員です。");
  assert.equal(LW.formatJdText("intro\n▼業務内容\n開発"), "intro\n\n▼業務内容\n開発");
  assert.equal(LW.formatJdText("intro\nOverview:\ntext"), "intro\n\nOverview:\ntext");
  assert.equal(LW.formatJdText("intro\n選考フロー：\n①書類選考"), "intro\n\n選考フロー：\n①書類選考");
  // already separated → unchanged; heading first line → no leading blank
  assert.equal(LW.formatJdText("intro\n\n【募集背景】"), "intro\n\n【募集背景】");
  assert.equal(LW.formatJdText("【募集背景】\ntext"), "【募集背景】\ntext");
  // NOT headings: long colon lines (>40 chars), bullets ending with a colon
  const long = "this line is way too long to be considered a heading even with a colon:";
  assert.equal(LW.formatJdText("intro\n" + long), "intro\n" + long);
  assert.equal(LW.formatJdText("intro\n- 応募資格:"), "intro\n- 応募資格:");
});

test("formatJdText() is idempotent on messy JP and EN samples", () => {
  const samples = [
    "【募集背景】  \r\n事業拡大につき増員。\n\n\n▼業務内容\n・フロントエンド開発\n・コードレビュー\n選考フロー：\n①書類選考\n②面接\n※応相談",
    "About us\nOverview:\nWe build things.\n* TypeScript\n– Teamwork\n-Ownership\n\n\n\nBenefits:\n1. Insurance\n2) Stock",
    "", "plain single line",
    "intro\n---\n・a\n* * *\nーーーー\n\n\n━━━\n- - -\ntext\n  ___  ",
    "**Perks**\n- Remote\n\n**選考フロー**\n1. 書類選考\n2) 面接",
  ];
  for (const s of samples) {
    const once = LW.formatJdText(s);
    assert.equal(LW.formatJdText(once), once, `not idempotent for: ${JSON.stringify(s)}`);
  }
});

test("formatJdText() strips internal ATS tags and the heading they orphan", () => {
  // "assigned-to:…" lines under a trailing Other/その他 section are recruiter-only → dropped,
  // and the now-bodyless heading is dropped with them.
  assert.equal(
    LW.formatJdText("## Probation\n\nYes (3 months)\n\n## Other\n\nassigned-to:T-804QJ"),
    "## Probation\n\nYes (3 months)");
  assert.equal(
    LW.formatJdText("本文\n\n## その他\n\nassigned-to:T-8421L\nassigned-to:T-804QJ"),
    "本文");
  // a tag elsewhere still goes, but a real trailing section with a body is untouched
  assert.equal(
    LW.formatJdText("assigned-to:T-1\n\n## 条件\n\n週休2日"),
    "## 条件\n\n週休2日");
  // guard: a genuine trailing empty heading (no tag) is preserved (see idempotency test)
  assert.equal(LW.formatJdText("intro\n\n【募集背景】"), "intro\n\n【募集背景】");
});

test("jdBlocks() reads markdown ## / ### as headings and strips [url](url) dumps", () => {
  assert.deepEqual(LW.jdBlocks("## Working Conditions\n\n- Flextime\n- Remote OK"), [
    { t: "h", x: "Working Conditions" },
    { t: "ul", items: ["Flextime", "Remote OK"] },
  ]);
  assert.deepEqual(LW.jdBlocks("### Probation Period\n\nYes (3 months)"), [
    { t: "h", x: "Probation Period" },
    { t: "p", x: "Yes (3 months)" },
  ]);
  // "#1" (no space after the hash) stays prose, not a heading
  assert.deepEqual(LW.jdBlocks("#1 priority is quality"), [{ t: "p", x: "#1 priority is quality" }]);
  // markdown reference link collapses to its label — kills the doubled-URL clutter
  assert.equal(LW.formatJdText("See [https://x.co/a](https://x.co/a) for more"), "See https://x.co/a for more");
  assert.equal(LW.formatJdText("Docs: [Company deck](https://x.co/deck)"), "Docs: Company deck");
});

test("jdBlocks() returns [] for empty / non-string input", () => {
  assert.deepEqual(LW.jdBlocks(""), []);
  assert.deepEqual(LW.jdBlocks(null), []);
  assert.deepEqual(LW.jdBlocks(undefined), []);
  assert.deepEqual(LW.jdBlocks(42), []);
  assert.deepEqual(LW.jdBlocks("\n\n \n"), []);
});

test("jdBlocks() parses a JP job description into heading / list / paragraph blocks", () => {
  const jd = "【募集背景】\n事業拡大につき増員します。\n\n▼業務内容\n・フロントエンド開発\n・コードレビュー\n\n選考フロー：\n①書類選考\n②面接";
  assert.deepEqual(LW.jdBlocks(jd), [
    { t: "h", x: "募集背景" },                                    // 【】 wrapper stripped
    { t: "p", x: "事業拡大につき増員します。" },
    { t: "h", x: "業務内容" },                                    // ▼ marker stripped
    { t: "ul", items: ["フロントエンド開発", "コードレビュー"] },  // "- " prefix stripped
    // the 選考フロー section is deliberately absent: see the selection-process test below
  ]);
});

test("jdBlocks() parses an EN job description with mixed bullet glyphs", () => {
  const jd = "About the role:\nWe build hiring tools.\nFor engineers moving to Japan.\n\nRequirements:\n- 5+ years of experience\n* Solid TypeScript\n– Team player\n\nProcess:\n1. Screening\n2) Interview";
  assert.deepEqual(LW.jdBlocks(jd), [
    { t: "h", x: "About the role" },
    { t: "p", x: "We build hiring tools.\nFor engineers moving to Japan." }, // \n kept; renderer does <br>
    { t: "h", x: "Requirements" },
    { t: "ul", items: ["5+ years of experience", "Solid TypeScript", "Team player"] },
    { t: "h", x: "Process" },
    { t: "ul", items: ["1. Screening", "2) Interview"] },
  ]);
});

test("jdBlocks() splits paragraph / list runs inside one blank-line chunk", () => {
  assert.deepEqual(LW.jdBlocks("Team of five.\n・Weekly 1on1\n・Hack days\n※リモート可"), [
    { t: "p", x: "Team of five." },
    { t: "ul", items: ["Weekly 1on1", "Hack days"] },
    { t: "p", x: "※リモート可" },                                  // ※ note stays plain text
  ]);
  // heading appearing mid-chunk (formatJdText splits it out with a blank line)
  assert.deepEqual(LW.jdBlocks("intro line\n福利厚生:\n・社会保険完備"), [
    { t: "p", x: "intro line" },
    { t: "h", x: "福利厚生" },
    { t: "ul", items: ["社会保険完備"] },
  ]);
});

test("jdBlocks() handles the live-data shapes: ・-joined demo items and '- '-prefixed proxy items", () => {
  // demo/fallback data builds required-points as "・" + pts.join("\n・") (see modal-job.js)
  const pts = ["3年以上の開発経験", "英語での業務経験"];
  assert.deepEqual(LW.jdBlocks("・" + pts.join("\n・")), [{ t: "ul", items: pts }]);
  // proxy (after the per-item "- " prefixing) → same tidy list
  assert.deepEqual(LW.jdBlocks("- Health insurance\n- Stock options"), [
    { t: "ul", items: ["Health insurance", "Stock options"] },
  ]);
  // today's proxy shape (newline-joined, NO markers) stays one paragraph — not a broken list
  assert.deepEqual(LW.jdBlocks("Health insurance\nStock options"), [
    { t: "p", x: "Health insurance\nStock options" },
  ]);
});

test("jdBlocks() emits {t:'hr'} for dividers, closing the open list / paragraph run", () => {
  assert.deepEqual(LW.jdBlocks("## Role\n\nWe build.\n\n---\n\n## Perks\n\n- Remote"), [
    { t: "h", x: "Role" },
    { t: "p", x: "We build." },
    { t: "hr" },
    { t: "h", x: "Perks" },
    { t: "ul", items: ["Remote"] },
  ]);
  // a rule glued to its neighbours (no blank lines) still splits the runs: both live shapes
  assert.deepEqual(LW.jdBlocks("- one\n- two\n---\nafter"), [
    { t: "ul", items: ["one", "two"] },
    { t: "hr" },
    { t: "p", x: "after" },
  ]);
  // …and a rule under a sentence is a divider, not a setext heading
  assert.deepEqual(LW.jdBlocks("line a\nline b\nーーーーーーーーー\nline c"), [
    { t: "p", x: "line a\nline b" },
    { t: "hr" },
    { t: "p", x: "line c" },
  ]);
});

test("jdBlocks() drops leading, trailing and back-to-back dividers (the section label already separates)", () => {
  assert.deepEqual(LW.jdBlocks("---\nintro\n\n* * *\n\n***\n\nbody\n\n━━━━"), [
    { t: "p", x: "intro" },
    { t: "hr" },
    { t: "p", x: "body" },
  ]);
  assert.deepEqual(LW.jdBlocks("---"), []);
  assert.deepEqual(LW.jdBlocks("---\n\n* * *"), []);
  // stripping a trailing ATS tag + its heading must not leave a dangling rule behind
  assert.deepEqual(LW.jdBlocks("body\n\n---\n\n## Other\n\nassigned-to:T-804QJ"), [{ t: "p", x: "body" }]);
});

test("jdBlocks() never reads bullets or dash-bearing prose as a divider", () => {
  assert.deepEqual(LW.jdBlocks("- item\n* item\n・item"), [{ t: "ul", items: ["item", "item", "item"] }]);
  assert.deepEqual(LW.jdBlocks("3-5 years of experience"), [{ t: "p", x: "3-5 years of experience" }]);
  for (const s of ["--flag", "-- note", "--", "a --- b", "ーー", "サーバー", "**bold**", "=== Title ==="]) {
    assert.ok(!LW.jdBlocks(s).some((b) => b.t === "hr"), `${JSON.stringify(s)} must not be a divider`);
  }
});

test("jdBlocks() reads a short all-bold line as a section title", () => {
  assert.deepEqual(LW.jdBlocks("**Team Structure**\n\nFive engineers, two designers."), [
    { t: "h", x: "Team Structure" },
    { t: "p", x: "Five engineers, two designers." },
  ]);
  assert.deepEqual(LW.jdBlocks("**具体的な業務**："), [{ t: "h", x: "具体的な業務" }]);
  // the wrapper/marker an imported title carries is stripped, like the 【…】 form
  assert.deepEqual(LW.jdBlocks("**[About DealOn]**"), [{ t: "h", x: "About DealOn" }]);
  assert.deepEqual(LW.jdBlocks("**■What work you will engage in**"), [{ t: "h", x: "What work you will engage in" }]);
  assert.deepEqual(LW.jdBlocks("**▼募集背景**"), [{ t: "h", x: "募集背景" }]);
  // …but a bracket that is the whole title keeps its words
  assert.deepEqual(LW.jdBlocks("**[]**"), [{ t: "p", x: "**[]**" }]);
  // a bolded SENTENCE stays prose, and inline bold is untouched
  const sentence = "**This bolded line is far too long to be read as a section title**";
  assert.deepEqual(LW.jdBlocks(sentence), [{ t: "p", x: sentence }]);
  assert.deepEqual(LW.jdBlocks("We write **Go** and **TypeScript** here"), [
    { t: "p", x: "We write **Go** and **TypeScript** here" },
  ]);
  // and it gets the same blank line above as every other heading form
  assert.equal(LW.formatJdText("intro\n**Perks**\n- Remote"), "intro\n\n**Perks**\n- Remote");
});

test("every heading form yields the same tidy title (wrapper, marker and trailing colon off)", () => {
  const title = (src) => LW.jdBlocks(src)[0];
  assert.deepEqual(title("### [Appeal of This Position]"), { t: "h", x: "Appeal of This Position" });
  assert.deepEqual(title("## ■Duties："), { t: "h", x: "Duties" });
  assert.deepEqual(title("【募集背景】"), { t: "h", x: "募集背景" });
  assert.deepEqual(title("▼業務内容"), { t: "h", x: "業務内容" });
  assert.deepEqual(title("Overview:"), { t: "h", x: "Overview" });
  assert.deepEqual(title("**[About DealOn]**"), { t: "h", x: "About DealOn" });
  // the words themselves are never touched, only the wrapping
  assert.deepEqual(title("## Working Conditions"), { t: "h", x: "Working Conditions" });
});

test("jdItemIsNumbered(): an item that numbers itself must not also get a disc", () => {
  // fullwidth digits ("３．") are not markers to JD_NUMBERED and never appear on the
  // board (measured 2026-09-29: 0 lines), so they stay prose, same as before.
  for (const yes of ["1. Screening", "2) Interview", "①内定", "1．書類選考"]) {
    assert.equal(LW.jdItemIsNumbered(yes), true, `${yes} numbers itself`);
  }
  for (const no of ["Health insurance", "1.5 years of experience", "", null, undefined, 42]) {
    assert.equal(LW.jdItemIsNumbered(no), false, `${String(no)} does not`);
  }
  // live JDs mix numbered steps and plain bullets in ONE run: only the numbered ones drop it
  const items = LW.jdBlocks("- Remote OK\n1. Screening\n2) Interview")[0].items;
  assert.deepEqual(items.map(LW.jdItemIsNumbered), [false, true, true]);
});

test("jdBlocks() never renders the selection-process section (the board is public)", () => {
  // opened by a real heading -> dropped until the NEXT heading
  assert.deepEqual(LW.jdBlocks("## 選考フロー\n\n1. 書類選考\n2. 面接\n\n## Benefits\n\n- Remote"), [
    { t: "h", x: "Benefits" },
    { t: "ul", items: ["Remote"] },
  ]);
  for (const title of ["選考フロー：", "【Selection Process１】", "【Hiring Process】", "## 【選考フロー】", "▼採用プロセス", "**Interview Process**"]) {
    assert.deepEqual(LW.jdBlocks(title + "\n\n1. 書類選考\n2. 面接"), [], `${title} must be dropped`);
  }
  // opened by a bare or bulleted title -> only its own block, because what follows the
  // blank line is often not a heading either ("■参考情報") and would otherwise be eaten
  assert.deepEqual(LW.jdBlocks("選考フロー\n書類 → 面接 → 内定\n\n■参考情報\n動画はこちら"), [
    { t: "ul", items: ["参考情報"] },
    { t: "p", x: "動画はこちら" },
  ]);
  // the same words inside a DUTY are not a section title, and neither is 選考基準
  assert.deepEqual(LW.jdBlocks("- 採用戦略の主導（要件定義、選考プロセス設計、候補者面接、オファー交渉）"), [
    { t: "ul", items: ["採用戦略の主導（要件定義、選考プロセス設計、候補者面接、オファー交渉）"] },
  ]);
  assert.deepEqual(LW.jdBlocks("## 選考基準\n\n実力重視"), [
    { t: "h", x: "選考基準" },
    { t: "p", x: "実力重視" },
  ]);
});

test("calcAge() computes whole years with an injectable 'now'", () => {
  assert.equal(LW.calcAge("1990-06-01", "2026-06-27"), 36);
  assert.equal(LW.calcAge("1990-12-31", "2026-06-27"), 35); // birthday not yet reached
  assert.equal(LW.calcAge("2026-06-27", "2026-06-27"), 0);
  assert.equal(LW.calcAge("", "2026-06-27"), "");
  assert.equal(LW.calcAge("not-a-date", "2026-06-27"), "");
  assert.equal(LW.calcAge("2030-01-01", "2026-06-27"), ""); // future -> out of range (lower bound)
  assert.equal(LW.calcAge("1850-01-01", "2026-06-27"), ""); // 176y -> out of range (upper 140 cap)
});

test("teaserPick(): curated hot picks lead the home 3×3 in wire order", () => {
  const J = (co, role, hot) => ({ co, role, hot: !!hot });
  // 9 hot picks scattered through the wire — including TWO from the same company
  // (the old per-company round-robin could never show both) — lead in wire order.
  const hot9 = [
    J("a","a1"), J("b","b1",1), J("a","a2",1), J("c","c1"), J("a","a3",1),
    J("d","d1",1), J("e","e1",1), J("f","f1",1), J("g","g1",1), J("h","h1",1),
    J("i","i1",1), J("j","j1"),
  ];
  const picked = LW.teaserPick(hot9, 9);
  assert.deepEqual(picked.map((j) => j.role), ["b1","a2","a3","d1","e1","f1","g1","h1","i1"]);

  // no curation → the original diverse spread: one role per company, round-robin
  const plain = [J("a","a1"), J("a","a2"), J("b","b1"), J("c","c1"), J("d","d1")];
  assert.deepEqual(LW.teaserPick(plain, 4).map((j) => j.role), ["a1","b1","c1","d1"]);
  // second round only after every company contributed
  assert.deepEqual(LW.teaserPick(plain, 5).map((j) => j.role), ["a1","b1","c1","d1","a2"]);

  // partial curation: picks lead, the diverse fill covers the rest, no duplicates
  const mixed = [J("a","a1"), J("b","b1",1), J("b","b2"), J("c","c1"), J("d","d1",1)];
  const part = LW.teaserPick(mixed, 4);
  assert.deepEqual(part.map((j) => j.role), ["b1","d1","a1","b2"]);
  assert.equal(new Set(part).size, part.length, "no job appears twice");

  // more hot than n → first n only; fewer jobs than n → all, and it terminates
  assert.equal(LW.teaserPick(hot9, 3).length, 3);
  assert.deepEqual(LW.teaserPick([J("a","a1")], 9).map((j) => j.role), ["a1"]);
  assert.deepEqual(LW.teaserPick(null, 9), []);
});

// safeColor(): admin- and ATS-authored colours reach STYLE ATTRIBUTES on the public
// page (avatar tiles, partner monograms, quote cards, category chips). esc() alone
// would keep an attacker inside the attribute; validating the VALUE keeps the sink
// closed even if a server-side guard is ever relaxed.
test("safeColor accepts real colours and refuses anything that could break out", () => {
  for (const good of ["#fff", "#FFFFFF", "#0ea5a4", "#0ea5a4ff", "rgb(1, 2, 3)", "rgba(1,2,3,.5)", "  #abc  "]) {
    assert.equal(LW.safeColor(good), good.trim(), `${good} should pass through`);
  }
  for (const bad of [
    'x"><img src=y onerror=alert(1)>',
    "red; background:url(//evil)",
    "url(javascript:alert(1))",
    "expression(alert(1))",
    "",
    null,
    undefined,
    123,
    "#12",                       // too short to be a hex colour
    "rgb(1,2,3);x:y",
  ]) {
    assert.equal(LW.safeColor(bad), "#5E7185", `${String(bad)} must fall back`);
  }
  assert.equal(LW.safeColor("nope", "#888"), "#888", "callers may choose the fallback");
  assert.equal(LW.safeColor("nope", ""), "", "…including an empty one, so a chip can opt out");
});
