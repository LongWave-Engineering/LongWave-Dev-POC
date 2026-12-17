/* features/modals/lead-forms.js — the four lead-capture modals: candidate signup,
   company inquiry, contact / enquiry, and post-a-job. They share the form helpers +
   Japan-residence gate from overlay-core.js and all POST through postLead/leadDone. */

  /* ---------------- signup modal (candidates only) ----------------
     Everyone who signs up here is a job-seeker / candidate (kind:"job"). Companies that
     want to hire use the separate "Post a job" form (openPostJob below), so candidates
     and companies stay two clean groups in the CRM. */
  var suOverlay=$("#suOverlay");
  bindLocWarn("#suLoc","#suLocWarn","#suSubmit");
  var pendingApplyJobs=[];     /* the roles (objects) the signup will apply to (empty = plain signup) */
  var pendingApplyJobIds=[];   /* their DB ids, for the backend (jobs may lack one offline) */
  var suSubmitting=false;      /* in-flight guard: a double-click or Enter key-repeat must not re-enter submitSignup during the async resume read and double-fire apply_submit / double-POST the application */
  /* `preset` is accepted (call sites still pass "job") but ignored — the signup is always a candidate.
     `jobs` is an array of job OBJECTS (so we can mark them against the cap even without a DB id). */
  function openSignup(preset, jobs){
    var arr = Array.isArray(jobs) ? jobs.filter(Boolean) : [];
    /* hard cap safety-net: never carry more than the applications left, even if a control
       slips through — the picker/modal already gate this; this is defence-in-depth. */
    if(arr.length && typeof remainingApplies==="function") arr = arr.slice(0, remainingApplies());
    pendingApplyJobs = arr;
    /* one apply_click per role being applied to (first-party + GA4) — the admin
       Dashboard ranks roles by apply intent. No-op when no roles are carried. */
    if(arr.length && typeof lwTrack==="function" && typeof jobLabel==="function"){
      arr.forEach(function(j){ lwTrack("apply_click", jobLabel(j), { job_id: (j && j.id!=null) ? String(j.id) : undefined }); });
    }
    pendingApplyJobIds = LW.normalizeJobIds(arr.map(function(j){ return j.id; }));
    $("#suSuccess").style.display="none"; $("#suForm").style.display="";
    /* clear every field so a returning visitor (or a second person on the same device)
       never sees the previous applicant's name / email / links / attached CV */
    clearFields(["#suName","#suEmail","#suEng","#suComments","#suLinkedin","#suGithub"]);
    if($("#suResume")){ $("#suResume").value=""; $("#suResume").setCustomValidity(""); }
    if($("#suLoc")) $("#suLoc").value=""; if($("#suLocWarn")) $("#suLocWarn").style.display="none";
    if($("#suSubmit")) $("#suSubmit").disabled=false;
    suSubmitting=false;   /* a freshly opened form is always submittable */
    if($("#suJp")) $("#suJp").value=""; if($("#suYears")) $("#suYears").value="";
    var titleEl=$("#suTitle");
    if(titleEl) titleEl.textContent = pendingApplyJobs.length ? t("apply_title").replace("{n}",pendingApplyJobs.length) : t("su_title");
    openOverlay(suOverlay); $("#suClose").focus();
  }
  document.addEventListener("click", function(e){
    var trig=e.target.closest("[data-signup]");
    if(trig){ e.preventDefault(); openSignup(trig.getAttribute("data-signup")); }
  });
  /* The resume travels inline as base64 on the same JSON post as the rest of the signup, so the
     proxy needs no multipart handling. Type comes from the extension (a browser's f.type is
     often empty for .doc/.docx); the backend re-checks the real bytes, so this is for the
     candidate's benefit — a clear message now instead of a silent drop later. */
  var RESUME_MAX=5*1024*1024;
  var RESUME_TYPES={ pdf:"application/pdf", doc:"application/msword", docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  function resumeExt(f){ var m=/\.([a-z0-9]+)$/i.exec(f.name||""); return m ? m[1].toLowerCase() : ""; }
  function resumeProblem(f){
    if(!f) return "";
    if(!RESUME_TYPES[resumeExt(f)]) return t("su_resume_type");
    if(f.size>RESUME_MAX) return t("su_resume_big");
    return "";
  }
  var resumeInput=$("#suResume");
  if(resumeInput) resumeInput.addEventListener("change", function(){
    /* native validity: the required field then blocks submit and shows the message */
    resumeInput.setCustomValidity(resumeProblem(resumeInput.files && resumeInput.files[0]));
  });
  function readResume(){
    var f=resumeInput && resumeInput.files && resumeInput.files[0];
    if(!f || resumeProblem(f)) return Promise.resolve(null);
    return new Promise(function(resolve){
      var fr=new FileReader();
      fr.onload=function(){ var s=String(fr.result), i=s.indexOf(","); resolve(i<0 ? null : { content_type:RESUME_TYPES[resumeExt(f)], data_base64:s.slice(i+1) }); };
      fr.onerror=function(){ resolve(null); };   /* the signup must still go through without the file */
      fr.readAsDataURL(f);
    });
  }
  function collectSignup(resumeFile){
    var resume=$("#suResume");
    /* fold the free-text answers (engineer type, residence, comments) into the lead message,
       same as the company/contact forms — one human-readable line for the recruiter. */
    var eng=val("#suEng"), comments=val("#suComments");
    var loc=($("#suLoc") && LOC_LABEL[$("#suLoc").value]) ? LOC_LABEL[$("#suLoc").value] : "";
    var parts=[];
    if(eng) parts.push("Engineer type: "+eng);
    if(loc) parts.push("Based: "+loc);
    if(comments) parts.push("Comments: "+comments);
    return {
      kind: "job",
      name: val("#suName")||undefined, email: val("#suEmail")||undefined,
      linkedin: val("#suLinkedin")||undefined, github: val("#suGithub")||undefined,
      jp_level: ($("#suJp") && $("#suJp").value) ? $("#suJp").value : undefined,
      years_exp: ($("#suYears") && $("#suYears").value!=="") ? $("#suYears").value : undefined,
      message: parts.length ? parts.join(" · ") : undefined,
      resume_filename: (resume && resume.files && resume.files[0]) ? resume.files[0].name : undefined,
      resume_file: resumeFile || undefined,
      source_channel: "signup"
    };
  }
  /* Submit: when the site is SERVED, POST to /api/applications (applying to one or
     many selected jobs) or /api/leads (plain signup). Opened as a standalone file →
     no backend → just confirm. Fire-and-forget; the user always sees a success state. */
  function submitSignup(){ if(suSubmitting) return; suSubmitting=true; readResume().then(doSubmitSignup); }
  function doSubmitSignup(resumeFile){
    if(isAbroad("#suLoc")){ var w=$("#suLocWarn"); if(w) w.style.display=""; if($("#suSubmit")) $("#suSubmit").disabled=true; suSubmitting=false; return; }
    var n=pendingApplyJobs.length;
    var appliedJobs=pendingApplyJobs.slice();   /* snapshot: markAppliedJobs/clearSelection reset the live array */
    /* apply_submit: the applicant actually submitted, as opposed to apply_click which
       only means they opened this form. One per role, fired after the residence gate
       (so abroad-and-blocked never counts), so the admin can compare apply intent to
       completed applications and GA can close the job_open -> apply_click -> apply_submit
       funnel. Counted event (first-party + GA4). */
    if(n && typeof lwTrack==="function" && typeof jobLabel==="function"){
      appliedJobs.forEach(function(j){ lwTrack("apply_submit", jobLabel(j), { job_id: (j && j.id!=null) ? String(j.id) : undefined }); });
    }
    var succ=$("#suSuccess");
    if(pendingApplyJobIds.length){
      /* applying to specific roles → /api/applications; read the response so we can honour
         the backend's authoritative remaining count AND only mark roles as applied when the
         backend confirms it recorded them ({forwarded:N}) — a swallowed application must
         neither consume the lifetime cap nor show a fake "Applied" state */
      if(apiReady){
        var body=collectSignup(resumeFile); body.job_ids=pendingApplyJobIds;
        fetch("/api/applications", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body) })
          .then(function(r){
            var captured = !!(r && r.ok);   /* 200 = the capture-first proxy has it durably */
            return (captured ? r.json().catch(function(){ return null; }) : Promise.resolve(null))
              .then(function(d){
                if(d && typeof syncAppliesFromServer==="function") syncAppliesFromServer(d.remaining);
                /* mark roles applied (and spend the lifetime cap) only when the BACKEND
                   confirms it recorded them — a capture that hasn't forwarded yet must not
                   fake an "Applied" state or burn the cap. */
                if(d && d.forwarded){ if(typeof markAppliedJobs==="function") markAppliedJobs(appliedJobs); repaintOpenModal(); }
                /* but the applicant succeeded the moment the proxy captured it; only a genuine
                   non-delivery (network error / proxy !ok) asks them to retry. */
                return captured;
              });
          })
          .catch(function(){ return false; })
          .then(function(delivered){ if(!delivered && succ){ var m=succ.querySelector(".msg")||succ; m.textContent=t("lead_retry"); } });
      }
    } else {
      leadConfirm(postLead(collectSignup(resumeFile)), succ);   /* plain signup → a lead */
    }
    /* honest confirmation: only claim it went through if a backend actually received it */
    if(succ){ var sm=succ.querySelector(".msg")||succ; sm.textContent = !apiReady ? t("lead_offline") : (n ? t("apply_success").replace("{n}",n) : t("su_success")); succ.style.display="block"; }
    $("#suForm").style.display="none";
    /* move focus to the confirmation: the submit button just vanished with its form, which
       silently dropped keyboard/screen-reader users onto <body> — and focusing the status
       node is also what makes AT reliably announce it */
    if(succ){ succ.setAttribute("tabindex","-1"); succ.focus(); }
    /* if this apply came from a JD modal (still open behind the signup), flip its Apply
       button to "Applied" so it isn't a stale, re-openable CTA once the signup closes */
    repaintOpenModal();
  }
  $("#suForm").addEventListener("submit", function(e){ e.preventDefault(); submitSignup(); });

  /* ---------------- company modal (companies page) ----------------
     Clicking a company card shows what they do + an inquiry form capturing the role
     the candidate wants, where they came across it, and an optional link. */
  var coOverlay=$("#coOverlay");
  bindLocWarn("#coLoc","#coLocWarn","#coSubmit");
  var currentCompany=null;
  function findPartner(name){ if(typeof PARTNERS==="undefined") return null; for(var i=0;i<PARTNERS.length;i++){ if(PARTNERS[i].name===name) return PARTNERS[i]; } return null; }
  function openCompany(name){
    var p=findPartner(name); if(!p || !coOverlay) return;
    currentCompany=name; var logo=(typeof PARTNER_LOGOS!=="undefined") ? PARTNER_LOGOS[name] : null;
    var av=$("#coAvatar");
    if(logo){ av.innerHTML='<img src="'+ esc(logo) +'" alt="">'; av.style.background="#fff"; }
    else { av.innerHTML=""; av.textContent=p.mono||"?"; av.style.background=p.color||"#888"; }
    $("#coTitle").textContent=name;
    $("#coIndustry").textContent=(p.industry && p.industry[lang]) || "";
    var blurb=(p.blurb && p.blurb[lang]) || "";
    var b=$("#coBlurb"); b.textContent=blurb; b.style.display=blurb?"":"none";
    $("#coForm").style.display=""; $("#coSuccess").style.display="none";
    clearFields(["#coRole","#coLink","#coName","#coEmail"]);
    if($("#coSource")) $("#coSource").value="";
    if($("#coLoc")) $("#coLoc").value=""; if($("#coLocWarn")) $("#coLocWarn").style.display="none";
    if($("#coSubmit")) $("#coSubmit").disabled=false;
    openOverlay(coOverlay); $("#coClose").focus();
  }
  function submitCompanyInquiry(){
    if(isAbroad("#coLoc")){ var w=$("#coLocWarn"); if(w) w.style.display=""; if($("#coSubmit")) $("#coSubmit").disabled=true; return; }
    var role=val("#coRole"), source=val("#coSource"), link=val("#coLink"), loc=val("#coLoc");
    var parts=["Interested in "+(role||"roles")+" at "+currentCompany];   /* captured into the lead message for the recruiter */
    if(source) parts.push("heard via "+source);
    if(link) parts.push("link: "+link);
    if(loc && LOC_LABEL[loc]) parts.push("based: "+LOC_LABEL[loc]);
    var body={ kind:"job", name:val("#coName")||undefined, email:val("#coEmail")||undefined, message:parts.join(" · "),
      source_channel:"company", heard_via: source||undefined };
    var coP=postLead(body);
    leadDone($("#coSuccess"), t("co_success").replace("{co}",currentCompany));
    $("#coForm").style.display="none";
    var coS=$("#coSuccess"); if(coS){ coS.setAttribute("tabindex","-1"); coS.focus(); }
    leadConfirm(coP, coS);
  }
  if($("#coForm")) $("#coForm").addEventListener("submit", function(e){ e.preventDefault(); submitCompanyInquiry(); });
  document.addEventListener("click", function(e){
    var card=e.target.closest("[data-company]");
    if(card){ e.preventDefault(); openCompany(card.getAttribute("data-company")); }
  });
  document.addEventListener("keydown", function(e){
    if(e.key!=="Enter" && e.key!==" ") return;
    var card=e.target.closest ? e.target.closest("[data-company]") : null;
    if(card && document.activeElement===card){ e.preventDefault(); openCompany(card.getAttribute("data-company")); }
  });

  /* ---------------- contact / enquiry modal ----------------
     Routes the lead by reason so it lands in the right CRM group: looking-for-a-job →
     kind:"job", post-a-job/hire → kind:"hire", anything else → kind:"contact". */
  var ctOverlay=$("#ctOverlay");
  var CT_KIND={ job:"job", hire:"hire", other:"contact" };
  var CT_LABEL={ job:"Looking for a job", hire:"Wants to post a job / hire", other:"General enquiry" };
  function ctToggleCompany(){ var f=$("#ctCompanyField"); if(f) f.style.display = ($("#ctReason") && $("#ctReason").value==="hire") ? "" : "none"; }
  if($("#ctReason")) $("#ctReason").addEventListener("change", ctToggleCompany);
  function openContact(preset){
    if(!ctOverlay) return;
    $("#ctForm").style.display=""; $("#ctSuccess").style.display="none";
    clearFields(["#ctName","#ctEmail","#ctPhone","#ctCompany","#ctMessage"]);
    if($("#ctReason")) $("#ctReason").value = (preset==="job"||preset==="hire"||preset==="other") ? preset : "";
    ctToggleCompany();
    openOverlay(ctOverlay); $("#ctClose").focus();
  }
  function submitContact(){
    var reason=val("#ctReason"), msg=val("#ctMessage"), company=val("#ctCompany");
    var label=CT_LABEL[reason]||"General enquiry";
    var body={ kind:CT_KIND[reason]||"contact", name:val("#ctName")||undefined, email:val("#ctEmail")||undefined,
      phone:val("#ctPhone")||undefined, company:company||undefined, message:"["+label+"] "+msg, source_channel:"contact" };
    var ctP=postLead(body);
    $("#ctForm").style.display="none"; leadDone($("#ctSuccess"));
    var ctS=$("#ctSuccess"); if(ctS){ ctS.setAttribute("tabindex","-1"); ctS.focus(); }
    leadConfirm(ctP, ctS);
  }
  if($("#ctForm")) $("#ctForm").addEventListener("submit", function(e){ e.preventDefault(); submitContact(); });
  document.addEventListener("click", function(e){ var c=e.target.closest("[data-contact]"); if(c){ e.preventDefault(); openContact(c.getAttribute("data-contact")||undefined); } });

  /* ---------------- post-a-job (company) modal ----------------
     Companies that want to hire / partner with us submit here — a SEPARATE group from
     candidates. Captured as kind:"hire" leads with phone, company and website. */
  var pjOverlay=$("#pjOverlay");
  function openPostJob(){
    if(!pjOverlay) return;
    $("#pjForm").style.display=""; $("#pjSuccess").style.display="none";
    clearFields(["#pjCompany","#pjName","#pjRole","#pjEmail","#pjPhone","#pjSite","#pjLooking","#pjServices","#pjNeeds","#pjNotes"]);
    if($("#pjUsing")) $("#pjUsing").value="";
    openOverlay(pjOverlay); $("#pjClose").focus();
  }
  function submitPostJob(){
    var looking=val("#pjLooking"), role=val("#pjRole"), site=val("#pjSite"), notes=val("#pjNotes");
    var using=val("#pjUsing"), services=val("#pjServices"), needs=val("#pjNeeds");
    var parts=["Hiring for: "+(looking||"(not specified)")];
    if(role) parts.push("Contact role: "+role);
    if(site) parts.push("Website: "+site);
    if(using) parts.push("Currently using: "+using);
    if(services) parts.push("Tools/services: "+services);
    if(needs) parts.push("Needs from us: "+needs);
    if(notes) parts.push("Notes: "+notes);
    var body={ kind:"hire", name:val("#pjName")||undefined, email:val("#pjEmail")||undefined,
      phone:val("#pjPhone")||undefined, company:val("#pjCompany")||undefined, message:parts.join("\n"), source_channel:"post_job" };
    var pjP=postLead(body);
    $("#pjForm").style.display="none"; leadDone($("#pjSuccess"));
    var pjS=$("#pjSuccess"); if(pjS){ pjS.setAttribute("tabindex","-1"); pjS.focus(); }
    leadConfirm(pjP, pjS);
  }
  if($("#pjForm")) $("#pjForm").addEventListener("submit", function(e){ e.preventDefault(); submitPostJob(); });
  document.addEventListener("click", function(e){ var p=e.target.closest("[data-postjob]"); if(p){ e.preventDefault(); openPostJob(); } });
