/* core/app.js — applyLang, listeners, hash router, nav, header-scroll, reveal */
  /* ---------------- i18n apply ---------------- */
  function applyLang(){
    document.documentElement.lang=lang;
    /* Fall back to English when a key is missing in the active language — same
       rule as t() — so the two never diverge (e.g. a JA gap shows EN, not blank). */
    document.querySelectorAll("[data-i18n]").forEach(function(n){ var k=n.getAttribute("data-i18n"); var v=I18N[lang][k]!=null?I18N[lang][k]:I18N.en[k]; if(v!=null) n.innerHTML=v; });
    document.querySelectorAll("[data-i18n-ph]").forEach(function(n){ var k=n.getAttribute("data-i18n-ph"); var v=I18N[lang][k]!=null?I18N[lang][k]:I18N.en[k]; if(v!=null) n.setAttribute("placeholder", v); });
    /* aria-labels must switch language with the page too — a JA screen-reader user was
       hearing "Close", "Menu", "Filters" in English while html lang said ja */
    document.querySelectorAll("[data-i18n-aria]").forEach(function(n){ var k=n.getAttribute("data-i18n-aria"); var v=I18N[lang][k]!=null?I18N[lang][k]:I18N.en[k]; if(v!=null) n.setAttribute("aria-label", v); });
    buildSpecSelect(); buildStackSelect(); buildJpSelect(); buildRemoteSelect(); buildLocSelect(); renderJobs(); renderTeaser(); renderCompanies(); renderArticles(); renderReviews(); renderHRVoices(); renderCV(); renderPartners(); renderPrivacy(); renderTools(); renderCompanyDetail();
    var jc=$("#jobCount"); if(jc) jc.innerHTML = t("jobcount").replace("{n}","<b>"+JOBS.length+"</b>");
    document.querySelectorAll(".lang button").forEach(function(b){ var on=b.getAttribute("data-lang")===lang; b.classList.toggle("active", on); b.setAttribute("aria-checked", on?"true":"false"); });
    /* an open JD modal's Save/Apply buttons hold runtime state the data-i18n sweep above
       just clobbered — repaint them in the new language */
    if(typeof repaintOpenModal==="function") repaintOpenModal();
    sizeHeadWaves();   /* text may have changed length (EN⇄JA) → re-fit the heading waves */
    setRouteMeta(currentRoute);   /* keep <title>/meta in the active language */
    polishLogos(document);   /* re-flag any colour-background logos after a full re-render */
  }
  /* --- logo polish: a company logo whose own background is a solid brand colour looks like a
     colour block floating in the white tile. Detect it at runtime (sample the four corners of the
     loaded image) and let it fill the tile as a clean brand icon instead. Canvas reads only
     same-origin / data-URI logos; a cross-origin logo throws and is simply left padded as-is. --- */
  function polishLogos(root){
    var imgs=(root||document).querySelectorAll(".avatar img:not([data-pl])");
    for(var i=0;i<imgs.length;i++){ (function(im){
      im.setAttribute("data-pl","1");
      function check(){
        try{
          var w=im.naturalWidth,h=im.naturalHeight; if(!w||!h) return;
          var cv=document.createElement("canvas"); cv.width=w; cv.height=h;
          var cx=cv.getContext("2d"); cx.drawImage(im,0,0);
          var P=[[1,1],[w-2,1],[1,h-2],[w-2,h-2]], oc=0;
          for(var j=0;j<4;j++){ var d=cx.getImageData(P[j][0],P[j][1],1,1).data; if(d[3]>200 && !(d[0]>238&&d[1]>238&&d[2]>238)) oc++; }
          if(oc>=3){ var a=im.closest(".avatar"); if(a) a.classList.add("avatar--bleed"); }
        }catch(e){}
      }
      if(im.complete && im.naturalWidth) check(); else im.addEventListener("load", check, {once:true});
    })(imgs[i]); }
  }
  if(!window.__logoPolish){
    window.__logoPolish=1;
    var _plTimer=null;
    var _plObs=new MutationObserver(function(){ if(_plTimer) return; _plTimer=setTimeout(function(){ _plTimer=null; polishLogos(document); }, 120); });
    if(document.body) _plObs.observe(document.body,{childList:true,subtree:true});
  }
  /* Language toggle: FADE-THROUGH. Crossfading old+new copy double-images the text (you see
     the old jobs/companies ghosting through the new ones — janky). Instead: fade the changing
     regions OUT, swap the copy while FULLY hidden (so the reflow is never seen and nothing
     appears to move), then fade back IN. The swap is triggered by the fade-out's transitionend
     so it lands exactly at opacity 0 — no overlap, no jump. Quick out, gentle settle in. The
     EN/JPN highlight updates instantly; prefers-reduced-motion swaps directly with no fade. */
  var langTimer=null, langEndHandler=null;
  function cancelLangFade(main){
    if(langEndHandler && main) main.removeEventListener("transitionend", langEndHandler);
    langEndHandler=null;
    if(langTimer){ clearTimeout(langTimer); langTimer=null; }
  }
  function setLang(l){
    if(l===lang) return;
    lang=l; try{ localStorage.setItem("lw_lang", l); }catch(e){}
    if(typeof lwTrack==="function") lwTrack("lang_toggle", l);   /* EN/JA preference signal (GA4-only) */
    document.querySelectorAll(".lang button").forEach(function(b){ var on=b.getAttribute("data-lang")===lang; b.classList.toggle("active", on); b.setAttribute("aria-checked", on?"true":"false"); });
    var de=document.documentElement, main=document.getElementById("main");
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    cancelLangFade(main);   /* drop any fade still in flight (rapid re-toggle) */
    if(reduce || !main){ de.classList.remove("lang-out"); applyLang(); return; }
    var done=false;
    var swapIn=function(){
      if(done) return; done=true;
      cancelLangFade(main);
      applyLang();                       /* swap all copy while fully hidden (opacity 0) */
      de.classList.remove("lang-out");   /* ...then fade the new copy back in */
    };
    /* swap the instant the fade-out finishes (opacity hits 0); setTimeout is a fallback for
       when transitionend doesn't fire — e.g. a backgrounded tab that throttles transitions */
    langEndHandler=function(e){ if(e.target===main && e.propertyName==="opacity") swapIn(); };
    main.addEventListener("transitionend", langEndHandler);
    langTimer=setTimeout(swapIn, 240);
    de.classList.add("lang-out");   /* fade the current copy out */
  }
  document.querySelectorAll(".lang button").forEach(function(b){ b.addEventListener("click", function(){ setLang(b.getAttribute("data-lang")); }); });

  /* ---------------- filters listeners ---------------- */
  /* Debounce the search box so the silky card-reveal plays once you pause typing,
     not on every keystroke. Dropdowns fire on `change`, so they animate instantly. */
  function debounce(fn,ms){ var tid; return function(){ var c=this,a=arguments; clearTimeout(tid); tid=setTimeout(function(){ fn.apply(c,a); }, ms); }; }
  var renderJobsDebounced=debounce(renderJobs,170);
  /* The five facet dropdowns are custom multi-selects (jobs.js) that call renderJobs
     themselves on change; only the free-text box is wired here. */
  var _fs=$("#filterSearch"); if(_fs) _fs.addEventListener("input", renderJobsDebounced);
  /* search intent (GA4-only): fire when the visitor pauses typing, once per distinct
     non-empty query, so GA shows what people look for (and a search that returns
     nothing is visible as a reason a result set felt empty). The query is a public
     search string, never personal; track.js trims it to 80 chars. */
  var _lastSearch="";
  var trackSearch=debounce(function(){
    var fs=$("#filterSearch"); if(!fs) return;
    var q=String(fs.value||"").trim();
    if(!q || q===_lastSearch) return;
    _lastSearch=q;
    /* the box is free text, so redact anything that looks like contact info (an email,
       a long digit run like a phone number) before it reaches GA, honoring the
       anonymous-only decision. A normal role/company/skill query is untouched. */
    var safe=q.replace(/[\w.+-]+@[\w.-]+\.\w+/g, "[email]").replace(/\d{7,}/g, "[num]");
    if(typeof lwTrack==="function") lwTrack("search", safe);
  }, 700);
  if(_fs) _fs.addEventListener("input", trackSearch);
  var _clear=$("#filterClear");
  if(_clear) _clear.addEventListener("click", function(){
    if($("#filterSearch")) $("#filterSearch").value="";
    resetMultiSelects();
    showAllJobs=false;
    renderJobs();
  });

  /* ---------------- routing ---------------- */
  /* route set + hash→route resolution now live in shared/logic.js (LW.*) so they're
     unit-tested and defined once. */
  var ROUTES=LW.ROUTES;
  function routeFromHash(){ return LW.routeFor(location.hash); }
  /* Show `route` with NO visible scroll motion, then fade the new page in from the top.
     The trick: hide every page (so nothing tall is on screen) and snap scroll to 0 with
     instant behaviour — all in one synchronous tick, before the browser paints — THEN
     reveal the chosen page, which fades in via .page.active. You never see a scroll-up;
     the only motion is the new page fading into its top. */
  /* Per-route <title> + meta description, per language, for SEO + shareability (the SPA
     served one static English title before, and document.title never updated). Set on each
     route change and on every language toggle. Counts are the current roster size. */
  var ROUTE_META={
    home:{en:{t:"Tech Jobs in Japan for Bilingual Engineers | Tokyo Samurai Dev",d:"635 engineering roles at 126 companies hiring in Japan. Bilingual and English-friendly, visa-sponsor employers, matched by a licensed Tokyo recruiter."},
          ja:{t:"日本で働くバイリンガルエンジニアの求人 | Tokyo Samurai Dev",d:"日本で働くバイリンガル・外国籍エンジニアのための求人サイト。126社・635求人を掲載。英語を活かせる・日本語不問の求人を、東京の有資格エージェントがご紹介。"}},
    jobs:{en:{t:"Software Engineer Jobs in Japan, Bilingual & English-OK | Tokyo Samurai Dev",d:"Search live engineering jobs in Japan: QA, backend, frontend, SRE and EM. Filter by no-Japanese-required, visa sponsorship, and remote. Updated daily."},
          ja:{t:"エンジニア求人一覧｜日本語不問・英語OK | Tokyo Samurai Dev",d:"日本のITエンジニア求人を職種・言語条件・勤務地で検索。QA・バックエンド・SRE・フロントエンド。日本語不問、英語を使う求人、リモート可の求人も毎日更新。"}},
    companies:{en:{t:"Tech Companies Hiring Engineers in Japan | Tokyo Samurai Dev",d:"Companies hiring software engineers in Japan. See who sponsors visas, hires in English, and needs no Japanese, with open roles per company."},
          ja:{t:"エンジニア採用企業一覧｜外資系・ビザ支援 | Tokyo Samurai Dev",d:"日本でエンジニアを募集する企業を掲載。ビザサポートあり・英語で働ける・日本語不問の企業を条件で検索。各社の募集中ポジションを確認できます。"}},
    join:{en:{t:"Work With a Bilingual Tech Recruiter in Japan | Tokyo Samurai Dev",d:"Tell us what you want and a licensed Tokyo recruiter matches you to roles across our partner companies. Free for engineers, in English or Japanese."},
          ja:{t:"エンジニアの転職相談・スカウト｜英語/日本語対応 | Tokyo Samurai Dev",d:"東京の有資格エージェントが、あなたに合う求人をご提案。英語でも日本語でも相談無料、非公開求人・スカウトにも対応。"}},
    team:{en:{t:"Our team | Tokyo Samurai Dev",d:"Meet the bilingual recruiter behind Tokyo Samurai Dev, backed by a licensed Tokyo recruiting agency."},
          ja:{t:"運営チーム | Tokyo Samurai Dev",d:"Tokyo Samurai Dev を運営する、許可を受けた東京の人材紹介会社とバイリンガル担当者をご紹介します。"}},
    tools:{en:{t:"Tools for engineers in Japan: visa, salary, rirekisho | Tokyo Samurai Dev",d:"Free tools for engineers moving to or working in Japan: a visa guide, a take-home salary estimator, and a Japanese resume (rirekisho) builder."},
          ja:{t:"日本で働くエンジニアのためのツール | Tokyo Samurai Dev",d:"日本で働くエンジニアのための無料ツール。ビザガイド、手取り給与シミュレーター、履歴書作成ツール。"}},
    articles:{en:{t:"Field notes for engineers in Japan | Tokyo Samurai Dev",d:"Guides and field notes on building an engineering career in Japan: visas, salary, Japanese resumes and more."},
          ja:{t:"日本で働くエンジニアのためのガイド | Tokyo Samurai Dev",d:"日本でエンジニアとしてキャリアを築くためのガイド。ビザ、給与、日本語の履歴書など。"}},
    post:{en:{t:"Hire bilingual engineers in Japan | Tokyo Samurai Dev",d:"Post a role and a bilingual recruiter brings you candidates pre-screened on stack and Japanese level. You only meet people who fit."},
          ja:{t:"バイリンガルエンジニアの採用 | Tokyo Samurai Dev",d:"求人を掲載いただくと、バイリンガルの担当者が技術スタックと日本語レベルで見極めた候補者をご紹介します。"}},
    cv:{en:{t:"Japanese resume (rirekisho) builder | Tokyo Samurai Dev",d:"Build a Japanese-format resume (rirekisho) for free, in English or Japanese, ready to download as a PDF."},
          ja:{t:"履歴書・職務経歴書 作成ツール | Tokyo Samurai Dev",d:"日本語形式の履歴書を無料で作成。英語でも日本語でも入力でき、PDFでダウンロードできます。"}},
    _default:{en:{t:"Tokyo Samurai Dev: Bilingual tech jobs in Japan",d:"Bilingual and English-friendly engineering jobs in Japan, with salary on every listing and a dedicated recruiter."},
          ja:{t:"Tokyo Samurai Dev｜日本のバイリンガル・テック求人",d:"日本のバイリンガル・英語OKのエンジニア求人。全求人に給与を明記し、専任の担当者が伴走します。"}}
  };
  var currentRoute="home";
  function setRouteMeta(route){
    var m=ROUTE_META[route]||ROUTE_META._default, lm=(m[lang]||m.en);
    if(lm){ document.title=lm.t; var md=document.querySelector('meta[name="description"]'); if(md&&lm.d) md.setAttribute("content", lm.d); }
  }
  function showRoute(route){
    var next=$("#page-"+route); if(!next) return;
    currentRoute=route; setRouteMeta(route);
    if(typeof resetScrollDepth==="function") resetScrollDepth();   /* new page: scroll snaps to top, so count depth afresh */
    /* the company profile is hash-slug driven (#/company/<slug>) — paint it from the slug
       before it fades in, so the content is there on first reveal, not a frame late */
    if(route==="company" && typeof renderCompanyDetail==="function") renderCompanyDetail();
    var de=document.documentElement, body=document.body;
    var prevHtml=de.style.scrollBehavior, prevBody=body.style.scrollBehavior;
    de.style.scrollBehavior="auto"; body.style.scrollBehavior="auto";   // force instant, beat html{scroll-behavior:smooth}
    ["home","jobs","companies","company","articles","tools","team","join","cv","post","privacy"].forEach(function(r){ var p=$("#page-"+r); if(p) p.classList.remove("active"); });
    window.scrollTo(0,0);
    de.style.scrollBehavior=prevHtml; body.style.scrollBehavior=prevBody;
    next.classList.add("active");                       // fades in at the top via pageFade
    next.querySelectorAll(".reveal").forEach(function(n){ n.classList.add("in"); });
    sizeHeadWaves();   /* the page's heading waves can only be measured now it's visible */
    document.querySelectorAll(".nav-links a[data-go]").forEach(function(a){ var on=a.getAttribute("data-go")===route; a.classList.toggle("active", on); if(on) a.setAttribute("aria-current","page"); else a.removeAttribute("aria-current"); });
  }
  function go(route){
    var targetHash=ROUTES[route]||"#/";
    if(location.hash===targetHash){ showRoute(route); } else { location.hash=targetHash; }
  }
  function router(){ showRoute(routeFromHash()); }
  window.addEventListener("hashchange", router);
  document.addEventListener("click", function(e){
    var link=e.target.closest("[data-go]");
    if(link){
      e.preventDefault();
      /* "View roles" on a company card → land on Jobs already filtered to that
         company (search matches the company name in each job's search index),
         instead of the empty pick-a-filter prompt. */
      var co=link.getAttribute("data-co-search");
      if(co && link.getAttribute("data-go")==="jobs"){
        var fs=$("#filterSearch"); if(fs) fs.value=co;
        showAllJobs=false; renderJobs();
      }
      go(link.getAttribute("data-go"));
      if(navLinks) navLinks.classList.remove("show");
      closeAllOverlays();   /* one registry in modals/overlay-wiring.js — no duplicate list here */
    }
  });

  /* ---------------- external links ---------------- */
  var _li=$("#linkedinBtn"); if(_li) _li.href=LINKS.linkedin;
  var _lw=$("#longwaveBtn"); if(_lw) _lw.href=LINKS.longwave;

  /* ---------------- mobile menu ---------------- */
  var menuToggle=$("#menuToggle"), navLinks=$("#navLinks");
  if(menuToggle && navLinks){
    menuToggle.addEventListener("click", function(){
      var open=navLinks.classList.toggle("show");
      menuToggle.setAttribute("aria-expanded", open?"true":"false");
    });
  }

  /* ---------------- header shadow on scroll ---------------- */
  var siteHeader=document.querySelector("header.site");
  if(siteHeader){
    var onScroll=function(){ siteHeader.classList.toggle("scrolled", window.scrollY>8); };
    window.addEventListener("scroll", onScroll, {passive:true});
    onScroll();
  }

  /* ---------------- scroll depth (GA4-only) ----------------
     How far into a page visitors actually get: the "do they scroll in, or glance at
     the top and leave" signal. Fires 25/50/75/100% once each per route visit; showRoute()
     calls resetScrollDepth() because it snaps scroll back to the top on every route change,
     so each page starts the count fresh. Not sent to the admin counter (it is an
     engagement signal, read in GA). */
  var _scrollFired={};
  function resetScrollDepth(){ _scrollFired={}; }
  function checkScrollDepth(){
    if(_scrollFired[100]) return;   /* all thresholds recorded for this route: skip the layout read */
    var de=document.documentElement, b=document.body;
    var sh=Math.max(de.scrollHeight, b?b.scrollHeight:0);
    var vh=window.innerHeight||de.clientHeight||0;
    if(sh<=vh+4) return;   /* page no taller than the viewport: nothing to scroll */
    var pct=((window.scrollY||window.pageYOffset||0)+vh)/sh*100;
    [25,50,75,100].forEach(function(m){
      if(pct>=m-0.5 && !_scrollFired[m]){ _scrollFired[m]=1; if(typeof lwTrack==="function") lwTrack("scroll_depth", currentRoute+" "+m+"%", { percent:m, route:currentRoute }); }
    });
  }
  window.addEventListener("scroll", debounce(checkScrollDepth,200), {passive:true});

  /* ---------------- heading wave sizing ----------------
     The brand wave under a centred section heading should span the WIDEST line of that
     heading block (its title or its sub), so it visually "matches the text" instead of
     being a fixed-width bar. Measured live from the rendered line boxes (Range rects) so
     it adapts to EN⇄JA line lengths and to wrapping at any viewport width. A hidden page
     yields 0 rects → we leave the CSS clamp fallback and re-measure on route/resize/lang. */
  function sizeHeadWaves(){
    document.querySelectorAll(".head.center").forEach(function(h){
      var w=0;
      h.querySelectorAll("h1,h2,.sub").forEach(function(el){
        if(!el.firstChild) return;
        var r; try{ r=document.createRange(); r.selectNodeContents(el); }catch(e){ return; }
        var rects=r.getClientRects();
        for(var i=0;i<rects.length;i++){ if(rects[i].width>w) w=rects[i].width; }
      });
      if(w>2){
        /* the heading may still be mid reveal-entrance (motion.css: .reveal starts at
           scale(.985)); getClientRects inherits that scale, so divide it out to store the
           SETTLED width — otherwise the wave stays ~1.5% narrow after the transform ends. */
        var sx=1, tf=getComputedStyle(h).transform;
        if(tf && tf.indexOf("matrix")===0){ var a=parseFloat(tf.slice(tf.indexOf("(")+1)); if(a>0.01 && a<=1.5) sx=a; }
        h.style.setProperty("--wave-w", Math.round(w/sx)+"px");
      }
    });
  }
  window.addEventListener("resize", debounce(sizeHeadWaves,150));
  /* web fonts change glyph metrics → re-fit once they're ready (fallback-safe if unsupported) */
  if(document.fonts && document.fonts.ready && document.fonts.ready.then){ document.fonts.ready.then(sizeHeadWaves).catch(function(){}); }

  /* ---------------- reveal ---------------- */
  function initReveal(){
    if("IntersectionObserver" in window){
      var io=new IntersectionObserver(function(en){ en.forEach(function(x){ if(x.isIntersecting){ x.target.classList.add("in"); io.unobserve(x.target); } }); }, {threshold:.12});
      document.querySelectorAll(".reveal").forEach(function(n){ io.observe(n); });
    } else { document.querySelectorAll(".reveal").forEach(function(n){ n.classList.add("in"); }); }
  }

  /* ---------------- lead-capture probe ----------------
     One-shot /healthz check at boot: proves THE PROXY that captures leads is present (vs. a
     static host like GitHub Pages that has no /api), so the write path is honest instead of
     firing form submits into a 404 and faking success.

     Deliberately /healthz, NOT /api/health: /healthz is the proxy's OWN liveness and stays
     200 even when the backend is napping, whereas /api/health mirrors the backend and 503s
     during a cold start. The proxy captures every lead durably BEFORE forwarding (capture-
     first), so a sleeping backend must never gate submission — probing /api/health here is
     exactly what silently switched lead capture off for the first visitor after any idle
     period. Runs early; resolves well before a user finishes a form. */
  function probeApi(){
    if(!served()) return;   /* file:// → definitely no API */
    var ctrl=(typeof AbortController!=="undefined")?new AbortController():null;
    var timer=ctrl?setTimeout(function(){ ctrl.abort(); },5000):null;
    fetch("/healthz", ctrl?{signal:ctrl.signal}:undefined)
      .then(function(r){ apiReady = !!(r && r.ok); })
      .catch(function(){ apiReady=false; })
      .then(function(){ if(timer) clearTimeout(timer); });
  }

  /* ---------------- live data (progressive enhancement) ----------------
     The bundle ships an embedded snapshot so it works offline as a single file.
     When the page is SERVED by the backend, pull live jobs + companies so admin
     edits / adds / hides show up. Any failure (offline, opened as a file, no
     backend) silently keeps the embedded snapshot — the site never breaks. */
  function hydrateFromApi(){
    if(!served()) return;   /* opened as a file → no API */
    /* time-bound each fetch so a hung/slow backend can never leave the live upgrade pending
       forever — on abort/timeout we fall back to the embedded snapshot, same as any failure. */
    var grab=function(p){
      var ctrl=(typeof AbortController!=="undefined")?new AbortController():null;
      var timer=ctrl?setTimeout(function(){ ctrl.abort(); },5000):null;
      return fetch(p, ctrl?{signal:ctrl.signal}:undefined)
        .then(function(r){ return r.ok?r.json():null; })
        .catch(function(){ return null; })
        .then(function(v){ if(timer) clearTimeout(timer); return v; });
    };
    Promise.all([grab("/api/jobs"), grab("/api/companies")]).then(function(res){
      var jobs=res[0], cos=res[1];
      /* need BOTH live jobs AND their companies — swapping in jobs without the companies
         they reference would make COMPANIES[job.co] undefined and crash every render
         (avatarHTML/cardHTML/openJob read .name/.sector). Keep the embedded snapshot instead. */
      if(!Array.isArray(jobs) || !jobs.length || !Array.isArray(cos)) return;
      cos.forEach(function(c){
        if(!c || c.id==null) return;   /* skip malformed rows so COMPANIES[undefined] can't poison lookups */
        COMPANIES[c.id]={ name:c.name||c.id, mono:c.mono, color:c.color, logo:c.logo, site:c.site,
          sector:{ en:c.sector_en||"", ja:c.sector_ja||"" }, loc:c.loc };
      });
      /* belt-and-suspenders: drop any live job whose company didn't come through */
      jobs=jobs.filter(function(j){ return COMPANIES[j.co]; });
      if(!jobs.length) return;
      JOBS=jobs;
      enrichJobs();
      selected={};   /* checkbox selection is keyed by the old _i indices — reset for the new dataset */
      selectedJob=null;   /* the inline-detail pick pointed into the old JOBS array — drop it */
      applyLang();   /* re-render everything (cards, selects, counts) from live data */
    });
    /* Partner roster hydrates INDEPENDENTLY of jobs/companies: the admin can edit the home
       "Hiring with us" marquee, the companies page and the featured wall live. An
       empty/failed fetch keeps the embedded roster (so the static GitHub Pages build is
       unaffected). */
    grab("/api/partners").then(function(list){
      if(!Array.isArray(list) || !list.length) return;
      try{
        var rows=list.filter(function(p){ return p && typeof p==="object" && !!p.name; });
        if(!rows.length) return;   /* nothing usable — keep the embedded roster */
        var logos={};
        PARTNERS = rows.map(function(p){
          /* live logo wins; an entry without one keeps its baked mark (if any), so a
             roster edit in the admin can't strip the logos already inlined in the bundle */
          if(p.logo) logos[p.name]=p.logo;
          else if(typeof PARTNER_LOGOS!=="undefined" && PARTNER_LOGOS[p.name]) logos[p.name]=PARTNER_LOGOS[p.name];
          var rec={ name:p.name, mono:p.mono||String(p.name).slice(0,2), color:p.color||"#5E7185",
            placement:!!p.placement, featured:!!p.featured,
            home:p.home===true||p.home===1||p.home==="1" };   /* hero-wall pick (admin Home toggle); tolerate 0/1 dialects */
          /* bilingual copy rides along in the same nested {en,ja} shape the baked roster uses */
          if(p.industry && typeof p.industry==="object") rec.industry=p.industry;
          if(p.blurb && typeof p.blurb==="object") rec.blurb=p.blurb;
          return rec;
        });
        PARTNER_LOGOS = logos;
        /* clear the one-time build guards so the marquee/feature walls rebuild from live data */
        document.querySelectorAll("[data-partner-marquee]").forEach(function(b){ delete b.dataset.pmBuilt; });
        document.querySelectorAll("[data-partner-feature]").forEach(function(b){ delete b.dataset.pfBuilt; });
        renderPartners();
        renderCompanies();   /* the companies page is roster-driven too — repaint it now, not on the next lang toggle */
        renderCompanyDetail();   /* and an open company profile is roster-driven (cdFindCompany reads PARTNERS) — repaint it too */
      }catch(e){ if(window.console&&console.error) console.error("[partners hydrate]", e); }
    });
    /* Testimonials hydrate the same way (independent, silent on failure): one payload
       carries both grids — `kind` partitions it into engineer stories (Jobs page) and
       HR voices (Post-a-job page). An empty/failed fetch — or an empty partition —
       keeps the baked quotes for that grid. */
    grab("/api/testimonials").then(function(list){
      if(!Array.isArray(list) || !list.length) return;
      try{
        var hr=[], eng=[];
        list.forEach(function(r){
          if(!r || typeof r!=="object" || !r.name) return;
          if(!r.role || typeof r.role!=="object" || !r.q || typeof r.q!=="object") return;   /* no bilingual copy → skip, don't crash */
          var rec={ init:r.init||String(r.name).slice(0,2), color:r.color||"#5E7185", name:r.name, role:r.role, q:r.q };
          if(r.kind==="hr") hr.push(rec); else if(r.kind==="engineer") eng.push(rec);
        });
        if(hr.length){ HR_VOICES=hr; renderHRVoices(); }
        if(eng.length){ REVIEWS=eng; renderReviews(); }
      }catch(e){ if(window.console&&console.error) console.error("[testimonials hydrate]", e); }
    });
    /* Articles hydrate the same way (independent, silent on failure): admin-managed
       posts — AI-drafted, human-published — replace the baked placeholders. A row
       needs a bilingual title and body paragraph arrays; a missing language falls
       back to the other so a half-translated post never renders an empty modal.
       Invalid rows are skipped; an empty/failed fetch keeps the baked posts. */
    grab("/api/articles").then(function(list){
      if(!Array.isArray(list) || !list.length) return;
      try{
        var rows=[];
        /* Two wire dialects reach this block: the proxy's nested rows ({title:{en,ja},
           body:{en:[…],ja:[…]}}) and the backend's flat columns (title_en/title_ja,
           body_en/body_ja as blank-line-separated text). Normalize flat → nested up
           front so the guards below treat both the same; paragraph split is CRLF-safe. */
        var paras=function(t){ return String(t||"").split(/\r?\n\s*\r?\n/).map(function(s){ return s.trim(); }).filter(Boolean); };
        list.forEach(function(a){
          if(!a || typeof a!=="object") return;
          if((!a.title || typeof a.title!=="object") && (a.title_en || a.title_ja)){
            a = {
              cat:   { en:a.cat_en||"", ja:a.cat_ja||"" },
              title: { en:a.title_en||"", ja:a.title_ja||"" },
              dek:   (a.dek_en || a.dek_ja) ? { en:a.dek_en||"", ja:a.dek_ja||"" } : null,
              body:  { en:paras(a.body_en), ja:paras(a.body_ja) },
              /* flat SEO columns → the nested sidecar the modal reads */
              seo:   { slug:a.slug||"", metaTitle:a.meta_title||"", directAnswer:a.direct_answer||"", metaDescription:a.meta_description||"", faqs:a.faqs||[] },
              /* the flat dialect carries ids, not resolved records — a backend that
                 wants bylines/images on the site must resolve them like the proxy
                 does (BACKEND-GUIDE §4.5); passing the nested keys through keeps a
                 hybrid payload working */
              author: a.author||null, image: a.image||null, category: a.category||null, tags: a.tags||[]
            };
          }
          if(!a.title || typeof a.title!=="object" || !(a.title.en || a.title.ja)) return;
          if(!a.body || typeof a.body!=="object" || !Array.isArray(a.body.en) || !Array.isArray(a.body.ja)) return;
          var isStr=function(p){ return typeof p==="string"; };
          var bodyEn=a.body.en.filter(isStr), bodyJa=a.body.ja.filter(isStr);
          if(!bodyEn.length && !bodyJa.length) return;   /* a card with an empty reading modal is worse than the placeholder */
          if(!bodyEn.length) bodyEn=bodyJa;
          if(!bodyJa.length) bodyJa=bodyEn;
          var cat=(a.cat && typeof a.cat==="object") ? a.cat : {en:"",ja:""};
          /* SEO sidecar: every piece optional, shapes forced — the modal renders
             whatever survives and simply omits what didn't. */
          var s=(a.seo && typeof a.seo==="object") ? a.seo : {};
          var faqs=(Array.isArray(s.faqs)?s.faqs:[])
            .filter(function(f){ return f && typeof f==="object" && f.q && f.a; })
            .slice(0,5)
            .map(function(f){ return { q:String(f.q), a:String(f.a) }; });
          rows.push({
            cat: { en:String(cat.en||cat.ja||""), ja:String(cat.ja||cat.en||"") },   /* renderArticles reads cat[lang] unguarded */
            title: { en:String(a.title.en||a.title.ja), ja:String(a.title.ja||a.title.en) },
            dek: (a.dek && typeof a.dek==="object") ? a.dek : null,   /* dek is optional in the renderer */
            body: { en:bodyEn, ja:bodyJa },
            seo: { slug:String(s.slug||""), metaTitle:String(s.metaTitle||""), directAnswer:String(s.directAnswer||""), metaDescription:String(s.metaDescription||""), faqs:faqs },
            /* resolved links from the proxy: shapes forced, each independently optional */
            author: (a.author && a.author.name) ? { name:String(a.author.name), role:(a.author.role&&typeof a.author.role==="object")?a.author.role:null, sameAs:String(a.author.sameAs||"")||null } : null,
            /* the proxy ships {url, alt} (bytes are fetched separately, not inlined);
               a src is still accepted so a backend speaking the older shape works */
            image: (a.image && (a.image.url || a.image.src)) ? { src:String(a.image.url || a.image.src), alt:String(a.image.alt||"") } : null,
            category: (a.category && a.category.name && typeof a.category.name==="object") ? { name:a.category.name, slug:String(a.category.slug||""), color:String(a.category.color||"")||null } : null,
            tags: (Array.isArray(a.tags)?a.tags:[]).filter(function(x){ return typeof x==="string" && x.trim(); }).slice(0,12)
          });
        });
        if(!rows.length) return;   /* nothing usable — keep the baked posts */
        ARTICLES=rows;
        renderArticles();
      }catch(e){ if(window.console&&console.error) console.error("[articles hydrate]", e); }
    });
  }



