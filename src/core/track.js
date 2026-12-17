/* core/track.js — first-party + GA4 event beacon.
   In-page actions the URL can't show — opening a job (the JD renders inline, no
   hash change), clicking apply, using a tool — are invisible to page-view
   analytics. lwTrack records them two ways, both fire-and-forget and both safe
   when absent:
     - a same-origin POST to /api/ev -> the proxy's cookieless counter, which
       feeds the admin Dashboard (dev-platform-web server/traffic.js). No cookie,
       no identifier, nothing about the visitor is stored.
     - gtag('event', ...) -> GA4, when the live proxy has injected it.
   `label` is a short PUBLIC display string (a company - role, a tool name), never
   anything personal. It never throws into the handler that called it: a metric is
   not worth breaking a click. Hoisted within the one shared IIFE, so every
   feature file can call it. */
  /* Events the first-party counter (admin Dashboard) records. Everything else is
     GA4-only: the richer engagement signals (search terms, scroll depth, filter use,
     the language toggle) that would either blow the cookieless counter's cardinality
     caps or just add noise to the operator's at-a-glance view. The server keeps the
     authoritative allowlist (dev-platform-web server.js EV_NAMES); this mirror only
     avoids POSTing a beacon the server would drop, so no free text (a search query)
     ever rides the first-party beacon. */
  var LW_COUNTED = { job_open:1, apply_click:1, apply_submit:1, tool_use:1 };
  function lwTrack(name, label, params){
    try{
      name = String(name || "");
      label = String(label == null ? "" : label).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 80);
      if(!name || !label) return;
      if(typeof window.gtag === "function"){
        var ev = { label: label };
        /* optional GA4 params (job_id, route, percent) ride along as event params;
           register them as custom dimensions in GA to report on them. Values are
           bounded and never personal: callers pass public ids and labels only. */
        if(params){ for(var k in params){ if(Object.prototype.hasOwnProperty.call(params,k)){ var v=params[k]; if(v!=null) ev[k] = (typeof v==="number") ? v : String(v).slice(0,100); } } }
        window.gtag("event", name, ev);
      }
      if(LW_COUNTED[name] && navigator.sendBeacon) navigator.sendBeacon("/api/ev", JSON.stringify({ e: name, l: label }));
    }catch(_){ /* never break the UI for a metric */ }
  }
