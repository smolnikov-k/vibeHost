import { Router, Request, Response } from 'express';

const router = Router();

// GET /api/vibe-analytics.js - lightweight JS pixel + opt-in Shadow DOM badge for FREE sites
router.get('/vibe-analytics.js', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');

  const script = `(function(){
  if(typeof window==='undefined')return;
  var s=document.currentScript;
  var slug=(s&&s.getAttribute('data-slug'))||'';
  if(!slug){
    var h=location.hostname;
    var m=h.match(/^([a-z0-9-]+)\\.hostingvibe\\.ru$/);
    if(m)slug=m[1];
  }
  if(!slug)return;
  var data=JSON.stringify({
    slug:slug,
    path:location.pathname,
    referrer:document.referrer||undefined
  });
  if(navigator.sendBeacon){
    navigator.sendBeacon('https://hostingvibe.ru/api/track',new Blob([data],{type:'application/json'}));
  }else{
    var x=new XMLHttpRequest();
    x.open('POST','https://hostingvibe.ru/api/track');
    x.setRequestHeader('Content-Type','application/json');
    x.send(data);
  }
  try{
    if(typeof fetch!=='function'||!document.createElement('div').attachShadow)return;
    if(window.sessionStorage&&sessionStorage.getItem('vh_badge_closed')==='1')return;
    var tpl=document.createElement('template');
    tpl.innerHTML='<style>:host{position:fixed;right:12px;bottom:12px;z-index:2147483000;display:block;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}.vh-pill{display:inline-flex;align-items:center;gap:8px;padding:6px 10px;border-radius:999px;background:rgba(17,24,39,0.92);color:#f9fafb;border:1px solid rgba(255,255,255,0.14);box-shadow:0 4px 14px rgba(0,0,0,0.22);font-size:12px;line-height:1.2}.vh-link{color:#f9fafb;text-decoration:none;font-weight:500}.vh-link:hover,.vh-link:focus-visible{color:#34d399;outline:none}.vh-close{background:none;border:0;color:#9ca3af;cursor:pointer;font-size:14px;line-height:1;padding:0 2px}.vh-close:hover,.vh-close:focus-visible{color:#fff;outline:none}</style><div class="vh-pill"><a class="vh-link" target="_blank" rel="noopener noreferrer">Сделано на VibeHosting</a><button type="button" class="vh-close" aria-label="Скрыть">×</button></div>';
    fetch('https://hostingvibe.ru/api/site-context?host='+encodeURIComponent(location.hostname))
      .then(function(r){return r.ok?r.json():null;})
      .then(function(ctx){
        if(!ctx||ctx.showBadge!==true||!document.body)return;
        if(document.getElementById('vh-free-badge-host'))return;
        var host=document.createElement('div');
        host.id='vh-free-badge-host';
        var shadow=host.attachShadow({mode:'open',delegatesFocus:true});
        shadow.append(tpl.content.cloneNode(true));
        var link=shadow.querySelector('.vh-link');
        if(link)link.href='https://hostingvibe.ru/?utm_source=badge&utm_medium=referral&utm_campaign='+encodeURIComponent(ctx.slug||slug);
        var btn=shadow.querySelector('.vh-close');
        if(btn)btn.addEventListener('click',function(){
          try{if(window.sessionStorage)sessionStorage.setItem('vh_badge_closed','1');}catch(e){}
          host.remove();
        });
        document.body.appendChild(host);
      })
      .catch(function(){});
  }catch(e){}
})();`;

  res.send(script);
});

export default router;
