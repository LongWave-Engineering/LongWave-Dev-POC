/* features/home/home.js (redesign v3 + fv-2612 first view): opportunities cards + hero.
   Reuses the shared helpers (LW.teaserPick, avatarHTML, roleL, salaryMax, openJob). */

  /* fv-2612: the hero job count lives in ONE place. Swap this literal for a live total
     (e.g. the served job count) when automatic counting is wired. */
  var FV_COUNT = "670";
  function renderHero(){
    /* fill every {count} slot (the big number and the search button) from the single source.
       The i18n sweep in applyLang() recreates these empty .fv-count nodes first, so this runs after. */
    var slots=document.querySelectorAll("#page-home .fv-count");
    for(var i=0;i<slots.length;i++){ slots[i].textContent=FV_COUNT; }
  }

  function renderTeaser(){
    renderHero();
    var grid=$("#hotTeaser"); if(grid){
      grid.innerHTML="";
      var list=LW.teaserPick(JOBS, 6);
      list.forEach(function(job){
        var idx=job._i, c=COMPANIES[job.co];
        var v=(job.jp||"").toString().toLowerCase();
        var none=(!v || v==="none");
        var jpTxt=none ? t("jp_none")
          : (/^n[1-5]$/.test(v) ? v.toUpperCase()
          : (job.jp.charAt(0).toUpperCase()+job.jp.slice(1)));
        var node=el("button","h-job",
          '<div class="h-job-top">'+ avatarHTML(c,"sm") +
            '<div class="h-co"><b>'+ esc(c.name) +'</b>'+ (job.loc?'<small>'+ esc(job.loc) +'</small>':'') +'</div></div>'+
          '<div class="h-role">'+ softBreak(esc(roleL(job))) +'</div>'+
          '<span class="h-jp'+(none?" none":"")+'">'+ esc(jpTxt) +'</span>'+
          '<div class="h-sal">'+ esc(salaryMax(job, t("salary_neg"), t("salary_doe"))) +'</div>'+
          '<div class="h-src">'+ esc(t("supported_lw")) +'</div>');
        node.setAttribute("aria-label", t("aria_open_role").replace("{role}", roleL(job)).replace("{co}", c.name));
        node.addEventListener("click", function(){ openJob(idx); });
        grid.appendChild(node);
      });
    }
    /* hero quick-filter → jobs board. Carry the typed skill and the chosen Japanese level
       across so the headline selector actually does something. */
    var hs=$("#homeSearch");
    if(hs && !hs._wired){
      hs._wired=1;
      hs.addEventListener("submit", function(e){
        e.preventDefault();
        /* skill/role → board search box */
        var qEl=hs.querySelector("[name=q]"); var fs=$("#filterSearch");
        if(fs) fs.value=qEl?(qEl.value||"").trim():"";
        /* Japanese level → board JP facet, INCLUSIVELY: a candidate's level qualifies them
           for that level AND every easier one (business → none+conversational+business),
           so we never hide roles they can actually take. */
        var lvl=(hs.querySelector("input[name=jp]:checked")||{}).value||"";
        var order=["none","conversational","business"], upto=order.indexOf(lvl), want={};
        if(upto>=0){ for(var i=0;i<=upto;i++){ want[order[i]]=1; } }
        var m=(typeof MSEL!=="undefined")?MSEL.filterJp:null;
        if(m && typeof mselSetOpt==="function"){
          m.opts.forEach(function(opt){ mselSetOpt(m, opt, !!want[opt._v]); });
          if(typeof mselSync==="function") mselSync(m);
        }
        location.hash="#/jobs";
        if(typeof renderJobs==="function") renderJobs();
      });
    }
  }
