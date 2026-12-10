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
  function lwTrack(name, label){
    try{
      name = String(name || "");
      label = String(label == null ? "" : label).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 80);
      if(!name || !label) return;
      if(typeof window.gtag === "function") window.gtag("event", name, { label: label });
      if(navigator.sendBeacon) navigator.sendBeacon("/api/ev", JSON.stringify({ e: name, l: label }));
    }catch(_){ /* never break the UI for a metric */ }
  }
