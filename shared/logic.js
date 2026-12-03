/* shared/logic.js — pure, framework-free domain logic (LW.*), shared by BOTH apps.
   No DOM, no app state, no Node APIs, so the exact same code is used by the browser
   bundle (exposed as `LW` in the IIFE scope), require()'d by the Node unit tests in
   /test, AND require()'d by the backend (backend/src/logic.js) so frontend and
   backend classify/filter identically by construction. Put testable pure logic here. */
  var LW = (function(){
    "use strict";

    /* HTML-escape — the one helper that's both pure and used app-wide. */
    function esc(s){ return String(s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }

    /* A colour that is SAFE to interpolate into a style attribute. Admin- and
       ATS-authored colours reach these sinks (avatar tiles, partner monograms,
       quote cards, category chips), so validate the VALUE — a plain hex or
       rgb()/rgba() — and fall back rather than trusting esc() alone. Both server
       implementations narrow this too (dev-platform-web content.js safeColor and
       the backend's models.js); this is the last line, not the only one. */
    function safeColor(c, fallback){
      var s = (c == null ? "" : String(c)).trim();
      /* `fallback === undefined`, not `||`: a caller may deliberately pass "" to mean
         "render no colour at all" (the article category chip does), and `||` would
         quietly hand it the default instead — turning an opt-out into a styled chip. */
      return /^(#[0-9a-fA-F]{3,8}|rgba?\([\d.,\s%]+\))$/.test(s) ? s : (fallback === undefined ? "#5E7185" : fallback);
    }

    /* Hard cap: a candidate (identified by one email) may apply to at most this many
       DISTINCT jobs, EVER — cumulative across every visit/batch, not per session. The
       frontend picker uses it to gate selection; the backend enforces it authoritatively
       per-email so it can't be bypassed by re-selecting after hitting the limit. */
    var MAX_APPLICATIONS = 10;

    /* Canonical, ordered specialty list (drives the filter dropdown order).
       Every value classifySpec() can return MUST appear here — guarded by a test. */
    var SPECS = ["Frontend","Backend","Full-Stack","Software Engineering","Mobile","AI / ML","Machine Learning","Computer Vision","Data Engineering","SRE / Infra","Security","QA / Test","UI/UX & Design","Hardware & Mfg","Product Management","Project / Program Mgmt","Engineering Management","Consulting","Sales & BD","Management","Corporate & Ops","Other"];

    /* Non-tech specialties hidden from the public board (a tech-only board, per
       the 10/14 call). Jobs that classify into one of these are dropped in
       enrichJobs() BEFORE they reach counts/filters/pagination — reversible by
       emptying this list (nothing is deleted in the DB). "Other" is included so
       an unclassifiable row never shows; keep that in mind if the catch-all grows. */
    var HIDDEN_SPECS = ["Corporate & Ops","Management","Sales & BD","Consulting","Other"];

    /* Tech-axis vocabulary only: stripped from classification AND the tech-stack facet.
       Two kinds live here:
         - discipline/role labels that ride in on job.stack (DevOps, Engineering Manager, …)
           so a tag can't hijack the spec and the facet isn't buzzword soup;
         - "just a tool" products that aren't an engineering skill a candidate filters by
           (GitHub = Git hosting, Datadog = monitoring SaaS, Salesforce = CRM). Salesforce
           also removes a latent bug: "salesforce" contains "sales", which could mis-sort a
           generic-role job into the hidden Sales & BD bucket. */
    var NON_TECH = ["DevOps", "Data & AI", "Engineering Manager", "Backend", "Frontend", "Full-Stack", "Mobile Engineer", "Product Management", "Quality Assurance", "UI/UX", "GitHub", "Datadog", "Salesforce"];

    /* Specialty classification rules, FIRST MATCH WINS — order matters (e.g. QA
       before generic Engineering, Hardware before generic Engineering). Matched as
       substrings against " <role-before-—> <stack> " lowercased. Tune keywords here. */
    var SPEC_RULES = [
      { spec:"QA / Test", kw:["qa engineer","qa manager","qa lead","qa)"," qa ","sdet","engineer in test","quality engineer","quality assurance","test engineer","test automation","テストエンジニア","品質保証","qaエンジニア"] },
      { spec:"Engineering Management", kw:["engineering manager","engineering lead","vpoe","vp of engineering","vp of technology","vpot","head of engineering","director of engineering","senior engineering manager","エンジニアリングマネージャー","エンジニアリングマネジャー","開発責任者","技術責任者","開発部長","エンジニアリング部長"] },
      { spec:"UI/UX & Design", kw:["ui/ux","ux design","ux)","designer","product design","communication design","web design","cg design","3d / cg","3d/cg","blender","デザイナー","デザイン","フォトグラファー","video editor","動画","映像","クリエイティブ","creator","カメラ"] },
      /* Computer Vision — carved out of AI / ML so vision roles are filterable on their own.
         Placed BEFORE AI / ML (first-match-wins) so a CV title beats the generic AI/ML bucket,
         and uses "画像認識"/image-recognition (an AI signal), never bare "画像処理" (which the
         Hardware & Mfg rule owns as "image processing"). Kept off bare "cv" (résumé collision). */
      { spec:"Computer Vision", kw:["computer vision","コンピュータビジョン","コンピュータービジョン","画像認識","物体検出","object detection","image recognition","opencv"] },
      /* Machine Learning — classic ML / data science / MLOps / deep learning, split OUT of the
         combined "AI / ML" bucket so model-building ML and generative-AI (LLM / prompt / agents)
         are separately filterable. Placed before AI / ML; the AI / ML rule below has the
         ML-specific keywords REMOVED so the two never overlap. Measured on the live board
         (2026-12-03, by title): ~73 jobs move here, ~84 stay in AI / ML. */
      { spec:"Machine Learning", kw:["machine learning","ml engineer","mlエンジニア","機械学習","deep learning","ディープラーニング","mlops","ml platform","ml modeling","data scientist","data science","データサイエン"] },
      { spec:"AI / ML", kw:["ai engineer","ai/ml","ml/ai","data & ai","ai platform","ai researcher","research engineer","llm"," nlp ","agent harness","ai evaluation","ai success","ai application engineer","ai agent engineer","prompt","生成ai","aiエンジニア"] },
      { spec:"Data Engineering", kw:["data engineer","analytics engineer","data analyst","data platform","data infrastructure","data enablement"," dbt"," etl","データエンジニア","データ基盤"] },
      { spec:"SRE / Infra", kw:["sre","site reliability","infrastructure","platform engineer","platform microservices","cloud engineer","cloud security","cloud infrastructure","devops","dbre","network engineer","iam ","reliability engineer","インフラ","基盤エンジニア","ネットワークエンジニア","クラウドエンジニア"] },
      { spec:"Security", kw:["security","ciso","vulnerab","csirt","セキュリティ","情報セキュリティ","aml","金融犯罪","不正検知"] },
      { spec:"Mobile", kw:["android","ios ","ios)","mobile engineer","flutter","react native","モバイル","アプリエンジニア"] },
      { spec:"Frontend", kw:["frontend","front-end","front end","フロントエンド"] },
      { spec:"Full-Stack", kw:["full-stack","full stack","fullstack","フルスタック"] },
      { spec:"Backend", kw:["backend","back-end","server-side","server side","バックエンド","サーバーサイド"] },
      { spec:"Hardware & Mfg", kw:["electrical","mechanical","hardware","robotics","image processing","circuit","plc","automation-line","inspection equipment","field engineer","x-ray","manufacturing","cg designer","メカ","回路","車載","整備","修理","メンテナンス","cad","建築設計","機械整備","車両整備","ハードウェア","hw開発","hw ","電気設計","機械設計","衛星","航空宇宙","医療機器"] },
      { spec:"Product Management", kw:["product manager","product owner","product planner","head of product","chief product officer"," cpo","product lead","(pdm","pdm)"," pdm"," pmm","product management","プロダクトマネージャー","プロダクトマネジャー","プロダクトオーナー","プロダクト企画","hrプロダクト"] },
      { spec:"Project / Program Mgmt", kw:["project manager","project leader","program manager","scrum master","pmo","(pjm","pjm)","project promotion","プロジェクトマネージャー","スクラムマスター","プロジェクトリーダー"] },
      { spec:"Consulting", kw:["consultant","consulting","solutions architect","solution consultant","forward deployed","(fde","fde)"," fde","deployment strategist","pre-sales","presales","pre sales","コンサル"] },
      { spec:"Sales & BD", kw:[" sales","(sales","sales)","account executive","account manager","account sales","business development"," bd ","(bd","inside sales","enterprise sales","headhunter","marketer","marketing","営業","セールス","事業開発","マーケティング","broker","ブローカー","leasing","リーシング","solution partner","sns"] },
      { spec:"Software Engineering", kw:["engineer","developer","architect","programmer","swe","tech lead","テックリード","エンジニア","ソフトウェア開発","プログラマ"] },
      { spec:"Corporate & Ops", kw:["recruit"," hr ","hr ","human resources","legal","complian","accounting","accountant"," finance","fp&a"," ir ","investor","corporate","labor","general affairs","administration","secretary"," planning","planner","operations","procurement","purchasing","policy","public affairs"," pr ","public relations","talent","organizational","audit","screening","customer success","customer support","support desk","liaison","企画","人事","経理","法務","財務","総務","採用","広報","カスタマーサクセス","カスタマーサポート","コーポレート","障害者雇用","community","ドライバー","軽貨物","配送","ルート巡回","バッテリー交換","フィールドドライバー","業務推進","バックオフィス","ミドルバック","サクセス","賃貸管理","車両管理","global it","device management","オンボーディング","業務委託","債権","トレジャリー","treasury","cs部","onboarding","アシスタント","assistant","経営企画"] },
      { spec:"Management", kw:["manager","director","head of"," officer","vp of","cfo","cao","cmo","cro","executive","lead candidate","chief","strategist","マネージャー","マネジャー","部長","本部長","責任者","役員","部門長","cto","cio","coo","cpo","ディレクター","business leader"] }
    ];

    function classifySpec(job){
      /* classify on the role part BEFORE the "— Division" suffix, padded so
         leading-space keys also match at the start of the title */
      var primary = String((job && job.role) || "").split(/—|–/)[0];
      /* classify on role + REAL tech only: discipline tags (NON_TECH) carried on the
         stack were hijacking the spec — DevOps -> SRE, Data & AI -> AI/ML on hundreds of
         jobs. Real tech (e.g. dbt -> Data Engineering) still refines a generic title. */
      var tech = (((job && job.stack) || [])).filter(function(s){ return NON_TECH.indexOf(s) === -1; });
      var hay = (" " + primary + " " + tech.join(" ") + " ").toLowerCase();
      for(var i=0; i<SPEC_RULES.length; i++){
        var kw = SPEC_RULES[i].kw;
        for(var j=0; j<kw.length; j++){ if(hay.indexOf(kw[j]) > -1) return SPEC_RULES[i].spec; }
      }
      /* Last resort: a backend-supplied hint (job.domain, a SPECS value) for titles no
         keyword recognises (PR #15 + web #28, which sends the specialty as job.domain). It
         never overrides a title/tech match, and it is why the stripped display tags no
         longer need to classify on their own — the domain hint carries them instead. */
      var d = job && job.domain;
      if(typeof d === "string" && SPECS.indexOf(d) > -1) return d;
      return "Other";
    }

    /* Prefecture lookup for addresses that name a city but not the prefecture. */
    var CITY_PREF = [["札幌","北海道"],["仙台","宮城県"],["さいたま","埼玉県"],["千葉","千葉県"],["横浜","神奈川県"],["川崎","神奈川県"],["名古屋","愛知県"],["名駅","愛知県"],["京都","京都府"],["大阪","大阪府"],["神戸","兵庫県"],["広島","広島県"],["博多","福岡県"],["福岡","福岡県"],["金沢","石川県"],["宇都宮","栃木県"],["田町","東京都"],["Tamachi","東京都"]];

    /* Location label from a full address: prefecture, plus the ward (区) only when
       it sits DIRECTLY under that prefecture (Tokyo's special wards). Designated-city
       wards (under a 市) collapse to the prefecture. "" if no prefecture is found. */
    function locFromAddr(addr){
      var s = String(addr || "");
      var pm = s.match(/(東京都|北海道|京都府|大阪府|[一-鿿]{2,3}県)/);
      var pref = pm ? pm[1] : "";
      if(!pref){ for(var i=0;i<CITY_PREF.length;i++){ if(s.indexOf(CITY_PREF[i][0]) > -1){ pref = CITY_PREF[i][1]; break; } } }
      if(!pref) return "";
      var wm = s.match(new RegExp(pref + "([一-鿿]{1,3}区)"));
      return pref + (wm ? wm[1] : "");
    }

    /* Top of the salary band as a compact chip label: "¥8M – ¥13M" -> "¥13M DOE".
       Some HRMOS rows carry free-text (e.g. "conditions depend on experience")
       instead of a ¥ band; for those, show a neutral fallback (default "DOE")
       rather than dumping a whole sentence into the salary chip. Pass a localized
       negotiable label (e.g. "Negotiable"/"応相談") as the 2nd arg and a localized
       depends-on-experience suffix (e.g. "DOE"/"経験による") as the 3rd. */
    function salaryMax(job, negotiableLabel, doeLabel){
      var doe = doeLabel || "DOE";
      var s = String(job && job.salary != null ? job.salary : "");
      var m = s.match(/¥[\d.]+M/g);
      if(m) return m[m.length-1] + " " + doe;
      /* Japanese 万-yen bands from imported/scraped rows (e.g. "800万〜1300万円").
         100万 = ¥1M, so the band top in millions is (max 万 value / 100). */
      var man = s.match(/[\d,]+(?=\s*万)/g);
      if(man){
        var top = Math.max.apply(null, man.map(function(x){ return parseFloat(x.replace(/,/g,"")); }));
        if(isFinite(top) && top > 0){
          var mm = top / 100;
          return "¥" + (mm % 1 === 0 ? String(mm) : mm.toFixed(1)) + "M " + doe;
        }
      }
      return negotiableLabel || doe;
    }

    /* CSS class for the Japanese-level tag. */
    function jpTagClass(level){
      return level === "none" ? "tag--jp-none" : (level === "business" ? "tag--jp-high" : "tag--jp-mid");
    }

    /* Lowercased free-text search index for a job. Built once per job at load
       (stored as job._hay) so filtering doesn't rebuild it on every keystroke. */
    function searchHay(job, jaRole, coName){
      return (job.role + " " + (jaRole || "") + " " + (coName || "") + " " + (((job.stack) || []).join(" ")) + " " + (job.spec || "")).toLowerCase();
    }

    /* A facet selection is EITHER a scalar (legacy single-select) OR an array
       (multi-select). Empty string / empty array / falsy = no constraint. Within one
       facet, multiple picks are OR'd; across facets they AND — standard faceted search. */
    function selActive(v){ return Array.isArray(v) ? v.length > 0 : !!v; }
    function selHas(v, val){ return Array.isArray(v) ? v.indexOf(val) > -1 : v === val; }

    /* True if any facet of the filter object is set. */
    function hasActiveFilter(f){ return !!(f && (f.q || selActive(f.jp) || selActive(f.remote) || selActive(f.spec) || selActive(f.loc) || selActive(f.stack))); }

    /* Does a single job pass the filter? Uses precomputed job._hay for the text
       query when present, else builds the haystack on the fly. */
    function matchesFilter(job, f){
      if(!f) return true;
      if(selActive(f.jp)     && !selHas(f.jp, job.jp))         return false;
      if(selActive(f.remote) && !selHas(f.remote, job.remote)) return false;
      if(selActive(f.spec)   && !selHas(f.spec, job.spec))     return false;
      if(selActive(f.loc)    && !selHas(f.loc, job.loc))       return false;
      if(selActive(f.stack)){
        /* job.stack is a list; the job matches if it carries ANY selected tech */
        var js = job.stack || [];
        var ok = Array.isArray(f.stack) ? f.stack.some(function(s){ return js.indexOf(s) > -1; })
                                        : js.indexOf(f.stack) > -1;
        if(!ok) return false;
      }
      if(f.q){ var hay = job._hay || searchHay(job); if(hay.indexOf(f.q) === -1) return false; }
      return true;
    }

    /* Filter a list of jobs and sort hot roles first (stable). */
    function filterJobs(jobs, f){
      return jobs.filter(function(j){ return matchesFilter(j, f); })
                 .sort(function(a,b){ return (b.hot ? 1 : 0) - (a.hot ? 1 : 0); });
    }

    /* Sanitize a list of selected job ids (from the multi-apply UI or an API body):
       coerce to positive integers, drop junk, de-dupe, preserve first-seen order.
       Shared so the frontend builds a clean payload and the backend re-validates it. */
    var MAX_JOB_IDS = 200;   /* caps an apply batch → bounds DB work per request */
    function normalizeJobIds(ids){
      if(!Array.isArray(ids)) return [];
      var seen={}, out=[];
      for(var i=0;i<ids.length && out.length<MAX_JOB_IDS;i++){
        var n=parseInt(ids[i],10);
        if(isFinite(n) && n>0 && !seen[n]){ seen[n]=1; out.push(n); }
      }
      return out;
    }

    /* The home "Roles hiring right now" 3×3. The admin's Hot picks arrive first on
       the wire (the proxy leads /api/jobs with the featured list in its curated drag
       order) flagged job.hot — so curated picks LEAD the grid, in order, even when
       two share a company. Whatever the picks don't fill (no curation, or fewer than
       `n` picks) falls back to the original diverse spread: round-robin one role per
       company in wire order, so no single employer walls the title page. */
    function teaserPick(jobs, n){
      if(!Array.isArray(jobs)) return [];
      var picked=[], isPicked=[];
      for(var i=0;i<jobs.length && picked.length<n;i++){
        if(jobs[i] && jobs[i].hot){ picked.push(jobs[i]); isPicked[i]=true; }
      }
      if(picked.length>=n) return picked;
      var byCo={}, cos=[];
      for(var k=0;k<jobs.length;k++){
        if(isPicked[k] || !jobs[k]) continue;
        var co=jobs[k].co;
        if(!byCo[co]){ byCo[co]=[]; cos.push(co); }
        byCo[co].push(jobs[k]);
      }
      var round=0;
      while(picked.length<n){
        var added=false;
        for(var c=0;c<cos.length && picked.length<n;c++){
          var arr=byCo[cos[c]];
          if(arr[round]){ picked.push(arr[round]); added=true; }
        }
        if(!added) break; round++;
      }
      return picked;
    }

    /* Age in whole years from an ISO date string. `now` is injectable for tests.
       Returns "" for empty/invalid/out-of-range input. Parses yyyy-mm-dd in LOCAL time
       (not UTC, which new Date("yyyy-mm-dd") would use) so the age never flips a day early
       for users west of UTC — and so dob and a live `new Date()` now are compared in the
       same timezone. */
    function parseLocalDate(v){
      if(v instanceof Date) return v;
      var m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
      if(m) return new Date(+m[1], +m[2]-1, +m[3]);
      var d = new Date(String(v)); return isNaN(d.getTime()) ? null : d;
    }
    function calcAge(dob, now){
      if(!dob) return "";
      var d = parseLocalDate(dob);
      if(!d || isNaN(d.getTime())) return "";
      var n = now ? parseLocalDate(now) : new Date();
      if(!n || isNaN(n.getTime())) return "";
      var a = n.getFullYear() - d.getFullYear();
      var mm = n.getMonth() - d.getMonth();
      if(mm < 0 || (mm === 0 && n.getDate() < d.getDate())) a--;
      return (a >= 0 && a < 140) ? a : "";
    }

    /* ---------- JD text formatting ----------
       Live HRMOS/admin JD sections arrive as loosely formatted plain text (mixed bullet
       glyphs, cramped headings, stray blank runs). formatJdText() is a deterministic,
       IDEMPOTENT, language-agnostic cleanup of that text; jdBlocks() then parses the
       cleaned text into renderable blocks so the UI can build real headings/lists
       instead of a nl2br() wall. Pure string→data — the renderer owns all HTML/escaping. */

    /* Bullet marker → "- ". Graphic bullets (・•●○◦‣▪▫■) may be glued to their content
       (JP JDs write "・内容"); the dash/asterisk family (* ‐ ‑ – —) needs a following
       space so prose dashes and markdown emphasis aren't eaten — except a bare "-",
       which is normalized even when glued ("-content" → "- content"). */
    var JD_BULLET = /^[\s　]*(?:[・•●○◦‣▪▫■][ \t　]*|[*‐‑–—][ \t　]+|-[ \t　]*)(\S.*)$/;

    /* Divider line → "---". A line made ONLY of 3+ rule glyphs: markdown thematic breaks
       ("---" "***" "___", spaced "* * *" / "- - -"), plain "=====" rulers, and the JP /
       fullwidth rules the live JDs use (ーーー ――― ─── ━━━ ＝＝＝ －－－ ￣￣￣ ———).
       Tested BEFORE JD_BULLET, which would otherwise read "---" as the bullet "- --" and
       "* * *" as "- * *". A rule directly under a text line is still a divider, never a
       markdown setext heading: in the live data that shape is a rule under a sentence
       ("…duties determined by the company\n---"), not a title. Prose never matches:
       "--flag", "3-5 years", "- item" all carry a non-rule character. */
    var JD_RULE = /^[\s　]*(?:(?:[-*_=][ \t　]*){3,}|[ー―─━＝－￣—–]{3,}[\s　]*)$/;

    /* Numbered markers (1.  2)  ３．  ①…⑳) are KEPT as-is, not converted to "- ".
       "1." only counts when NOT followed by a digit, so "1.5 years" stays prose. */
    var JD_NUMBERED = /^[\s　]*(?:[①-⑳]|\d{1,4}[．）]|\d{1,4}[.)](?!\d))/;

    /* Heading detection — returns the heading TEXT (markers/wrappers and one trailing
       ：/: stripped) or "" when the line is not a heading. A heading is (a) a markdown
       ATX heading "## Title" (1–6 #, a space required so "#1" stays prose), (b) a line
       wrapped in 【…】, (c) a short (≤40 chars) non-bullet line ending with ： or :, or
       (d) a ▼/◆ marker followed by ≤30 chars of text, or (e) a short line that is
       entirely **bold** (imported JDs title their sections that way). Shared by formatJdText (which inserts
       a blank line before headings) and jdBlocks (which emits them as {t:"h"}). */
    /* One shape for every heading form. Imported JDs title sections as "### [Appeal]",
       "**■Duties**", "【募集背景】", "Overview:" and mix them inside one JD, so the
       wrapper/marker/trailing colon comes off here and the modal reads as one style. */
    function jdTitleText(x){
      var s = String(x).trim(), i;
      for(i = 0; i < 2; i++){
        s = s.replace(/[：:]$/, "").trim();
        s = s.replace(/^[\[［【](.+)[\]］】]$/, "$1").trim();
        s = s.replace(/^[・•●○◦‣▪▫■◆▼◇☆★]+[ \t　]*/, "").trim();
      }
      return s;
    }

    function jdHeading(line){
      var s = String(line).trim(), m, x;
      if(!s || JD_BULLET.test(s)) return "";
      m = s.match(/^#{1,6}[ \t　]+(.+?)[ \t　#]*$/);   /* markdown "## Working Conditions" */
      if(m) return jdTitleText(m[1].replace(/\*\*/g,""));
      m = s.match(/^【(.+)】[：:]?$/);
      if(m) return jdTitleText(m[1]);
      m = s.match(/^\*\*([^*]+)\*\*[：:]?$/);           /* "**Specific Job Duties**" */
      if(m){
        x = jdTitleText(m[1]);
        /* after unwrapping, a title must still say something: "**[]**" is not a heading */
        if(!/[0-9A-Za-z\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7a3]/.test(x)) return "";
        return (x.length <= 40) ? x : "";        /* a bolded SENTENCE stays prose */
      }
      m = s.match(/^[▼◆](.+)$/);
      if(m){
        x = jdTitleText(m[1]);
        return (x && x.length <= 30) ? x : "";
      }
      if(s.length <= 40 && /[：:]$/.test(s)){
        x = jdTitleText(s);
        return x; /* "" (a bare colon line) falls through as not-a-heading */
      }
      return "";
    }

    /* Internal ATS bookkeeping ("assigned-to:T-804QJ") leaks in from HRMOS at the tail of
       some JDs, under an "Other"/"その他" heading. It is recruiter-only and must never reach
       candidates, so formatJdText() drops those lines (and the heading they orphan). */
    var JD_ATS_TAG = /^[\s　]*assigned-to:/i;
    /* Is this line a section heading? jdHeading() already recognizes every heading form
       (markdown "## …", 【…】, ▼/◆, trailing-colon), so this is just its boolean view. */
    function jdIsHeadingLine(line){ return !!jdHeading(line); }
    /* NOTE: this module is PURE (returns plain strings/blocks). Inline emphasis — markdown
       **bold** → <strong> — is applied by the RENDERER, not here: see mdBold() in
       features/modals/modal-job.js, which runs on the escaped output of jdBlocks(). */

    /* Deterministic, idempotent cleanup of JD plain text: LF-normalized, per-line
       trailing whitespace stripped, bullet glyphs unified to "- ", divider lines unified
       to "---" (see JD_RULE), blank runs collapsed
       to one blank line, a blank line guaranteed before each heading, outer blank lines
       trimmed, and internal ATS tags (with any heading they leave empty) removed. Beyond
       those tags it never touches the words, only the layout. */
    function formatJdText(text){
      if(typeof text !== "string" || text === "") return "";
      /* markdown link [label](https://…) → just the label. The imported JDs are riddled
         with [url](url) reference dumps that otherwise render as an ugly doubled URL. */
      text = text.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1");
      var lines = text.replace(/\r\n?/g,"\n").split("\n");
      var out = [], droppedTag = false;
      for(var i=0;i<lines.length;i++){
        var line = lines[i].replace(/[ \t　]+$/,"");
        if(JD_ATS_TAG.test(line)){ droppedTag = true; continue; }   /* strip internal ATS tag */
        if(JD_RULE.test(line)) line = "---";   /* divider first: never let it become a bullet */
        else {
          var bm = line.match(JD_BULLET);
          if(bm) line = "- " + bm[1];
        }
        /* let section headings breathe: ensure one blank line before them */
        if(out.length && out[out.length-1] !== "" && jdHeading(line)) out.push("");
        out.push(line);
      }
      var s = out.join("\n").replace(/\n{3,}/g,"\n\n").replace(/^\n+/,"").replace(/\n+$/,"");
      /* Only when a tag was actually removed: if that emptied its trailing section, drop the
         now-bodyless heading(s) too. Guarded by droppedTag so a genuine trailing empty
         heading in the source is preserved unchanged. */
      if(droppedTag){
        var chunks = s.split("\n\n");
        while(chunks.length){
          var body = chunks[chunks.length-1].split("\n").filter(function(l){ return l !== ""; });
          if(body.length === 1 && jdIsHeadingLine(body[0])) chunks.pop();
          else break;
        }
        s = chunks.join("\n\n").replace(/\n+$/,"");
      }
      return s;
    }

    /* Section titles whose body is the interview / selection steps. The board is public
       and the hiring flow is the client's internal business, so these sections are not
       rendered at all: the heading and every line under it, up to the next heading, are
       dropped. Matched against the TIDIED heading text, so "【Selection Process１】" and
       "■選考フロー" both land here. A duty that merely mentions the words
       ("採用戦略の主導（…選考プロセス設計…）") is a bullet, never a heading, so it is kept. */
    var JD_PROCESS_HEADING = /^[0-9０-９\s.．、]*(?:選考(?:フロー|プロセス|の流れ|方法|ステップ|について)|採用(?:フロー|プロセス|の流れ)|面接(?:フロー|プロセス|の流れ)|面談フロー|hiring\s*process|selection\s*(?:process|flow)|interview\s*(?:process|flow|steps)|recruitment\s*process|application\s*process|screening\s*process)(?:について|の詳細)?[0-9０-９\s.．、:：・\-]*$/i;
    function jdIsProcessHeading(x){ return JD_PROCESS_HEADING.test(String(x == null ? "" : x).trim()); }

    /* Parse a JD section into renderable blocks (runs formatJdText first):
         {t:"h",  x:"…"}          heading (wrapper chars / trailing colon stripped)
         {t:"ul", items:["…"]}    run of consecutive "- " lines (prefix stripped);
                                  numbered lines join the run with their marker kept
         {t:"p",  x:"a\nb"}       remaining lines of a blank-line-delimited chunk,
                                  joined with \n (the renderer decides <br>)
         (a selection-process section is dropped entirely: see JD_PROCESS_HEADING)
         {t:"hr"}                 a divider line; it closes any open list/paragraph run.
                                  Leading, trailing and back-to-back dividers are dropped:
                                  the section label above already separates, so a rule
                                  there would only double it.
       Blank-line chunks delimit blocks. Empty input → []. */
    function jdBlocks(text){
      var blocks = [];
      var s = formatJdText(text);
      if(!s) return blocks;
      var chunks = s.split("\n\n");
      /* inside a selection-process section (never rendered). A section opened by a real
         heading runs until the NEXT heading; one opened by a plain or bulleted title line
         ("選考フロー" with the steps right under it) runs only to the end of its block,
         because what follows the blank line is usually a new section that is not a
         heading either ("■参考情報"), and eating it would swallow the rest of the JD. */
      var dropping = false, dropToBlockEnd = false;
      for(var i=0;i<chunks.length;i++){
        var lines = chunks[i].split("\n");
        if(dropToBlockEnd){ dropping = false; dropToBlockEnd = false; }
        var ul = null, para = null;   /* open runs within this chunk */
        for(var j=0;j<lines.length;j++){
          var line = lines[j];
          if(line === "") continue;
          var h = jdHeading(line);
          /* a heading ends any section being dropped, and may start a new one */
          if(h){ dropping = jdIsProcessHeading(h); dropToBlockEnd = false; }
          else if(!dropping && jdIsProcessHeading(jdTitleText(line.indexOf("- ") === 0 ? line.slice(2) : line))){
            dropping = true; dropToBlockEnd = true;   /* a bare or bulleted "選考フロー" line */
          }
          if(dropping){ ul = null; para = null; continue; }
          if(JD_RULE.test(line)){
            ul = null; para = null;
            var prev = blocks[blocks.length-1];
            if(prev && prev.t !== "hr") blocks.push({ t:"hr" });   /* none leading, none doubled */
            continue;
          }
          if(h){ ul = null; para = null; blocks.push({ t:"h", x:h }); continue; }
          if(line.indexOf("- ") === 0 || JD_NUMBERED.test(line)){
            para = null;
            if(!ul){ ul = { t:"ul", items:[] }; blocks.push(ul); }
            ul.items.push(line.indexOf("- ") === 0 ? line.slice(2) : line.trim());
            continue;
          }
          ul = null;
          if(!para){ para = { t:"p", x:line }; blocks.push(para); }
          else { para.x += "\n" + line; }
        }
      }
      if(blocks.length && blocks[blocks.length-1].t === "hr") blocks.pop();   /* none trailing */
      return blocks;
    }

    /* This list item carries its own number marker ("1." "2)" "①"), so the renderer must
       not put a disc in front of it as well. Per ITEM, not per run: live JDs mix numbered
       steps and plain bullets inside one run, and only the numbered ones double up.
       Lives here (pure, unit-tested) rather than in the renderer, which has no tests. */
    function jdItemIsNumbered(item){
      return typeof item === "string" && JD_NUMBERED.test(item);
    }

    /* Router mapping kept here (pure) so the route set lives in ONE place and the
       hash→route resolution is unit-testable without a DOM. */
    var ROUTES = { home:"#/", jobs:"#/jobs", companies:"#/companies", company:"#/company", articles:"#/articles", tools:"#/tools", team:"#/team", join:"#/join", cv:"#/cv", post:"#/post", privacy:"#/privacy" };
    /* Resolve a hash to a page. Matching is ANCHORED on the first path segment:
       a substring scan would let an article deep link like
       #/articles/engineering-jobs-in-tokyo resolve to "jobs" (the slug is
       editorial text, so this fired on ordinary titles). Trailing segments —
       #/articles/<slug> — belong to the page they are nested under. */
    function routeFor(hash){
      var h = String(hash == null ? "" : hash).replace(/^#\/?/, "");
      var first = h.split(/[\/?]/)[0].toLowerCase();
      var names = ["jobs", "companies", "company", "articles", "tools", "team", "join", "cv", "post", "privacy"];
      for(var i=0;i<names.length;i++){ if(first === names[i]) return names[i]; }
      return "home";
    }

    return {
      esc: esc,
      safeColor: safeColor,
      MAX_APPLICATIONS: MAX_APPLICATIONS,
      ROUTES: ROUTES,
      routeFor: routeFor,
      SPECS: SPECS,
      HIDDEN_SPECS: HIDDEN_SPECS,
      NON_TECH: NON_TECH,
      SPEC_RULES: SPEC_RULES,
      classifySpec: classifySpec,
      locFromAddr: locFromAddr,
      salaryMax: salaryMax,
      jpTagClass: jpTagClass,
      searchHay: searchHay,
      hasActiveFilter: hasActiveFilter,
      matchesFilter: matchesFilter,
      filterJobs: filterJobs,
      normalizeJobIds: normalizeJobIds,
      teaserPick: teaserPick,
      calcAge: calcAge,
      formatJdText: formatJdText,
      jdBlocks: jdBlocks,
      jdItemIsNumbered: jdItemIsNumbered,
      jdIsProcessHeading: jdIsProcessHeading
    };
  })();

  /* Node (unit tests) reads the module here; the browser bundle ignores this line. */
  if (typeof module !== "undefined" && module.exports) { module.exports = LW; }
