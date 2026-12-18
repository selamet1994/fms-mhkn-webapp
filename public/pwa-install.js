/* Install Aplikasi PWA — tombol kecil hanya bila browser mendukung, tanpa banner mengganggu. © 2026 Selamet Efendi MHKN. */
(function(){
  if(window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone) return;
  var deferred=null,btn=null;
  function ensure(){
    if(btn) return btn;
    btn=document.createElement('button');btn.type='button';btn.id='btn-install-aplikasi';btn.textContent='⬇ Install Aplikasi';
    btn.setAttribute('aria-label','Install aplikasi ini di HP atau PC');
    btn.style.cssText='position:fixed;left:14px;bottom:14px;z-index:9998;display:none;align-items:center;gap:6px;padding:10px 14px;border:0;border-radius:999px;background:#0b2140;color:#fff;font:700 13px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.28);cursor:pointer';
    btn.addEventListener('click',function(){
      if(deferred){deferred.prompt();deferred.userChoice.then(function(){deferred=null;btn.style.display='none';});}
      else alert('Di iPhone/iPad: ketuk tombol Bagikan, lalu pilih “Tambah ke Layar Utama”. Di Android/PC Chrome: buka menu ⋮ lalu pilih “Install aplikasi”.');
    });
    document.body.appendChild(btn);return btn;
  }
  window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();deferred=e;ensure().style.display='inline-flex';});
  window.addEventListener('appinstalled',function(){deferred=null;if(btn)btn.style.display='none';});
  if(/iphone|ipad|ipod/i.test(navigator.userAgent)&&/safari/i.test(navigator.userAgent)) document.addEventListener('DOMContentLoaded',function(){ensure().style.display='inline-flex';});
})();
