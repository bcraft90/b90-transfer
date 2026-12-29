'use strict';
window.uiIcon=function(name){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');svg.setAttribute('class','ui-icon');svg.setAttribute('aria-hidden','true');use.setAttribute('href','#ico-'+name);svg.append(use);return svg};
window.iconLabel=function(el,name,text){el.replaceChildren(window.uiIcon(name),document.createTextNode(' '+text))};
(()=>{
 let activeTransfer=false; const slides=[...document.querySelectorAll('.widget-slide')],dots=[...document.querySelectorAll('[data-widget-go]')],pause=document.getElementById('widgetPause');let current=0,stopped=matchMedia('(prefers-reduced-motion: reduce)').matches,timer;
 const hero=document.querySelector('.intro-body'),action=document.getElementById('heroUpload');
 const texts=[
 ['Dosya yükleme','Dosyalarını gönder.','Uzun yolları kısalt.','Fotoğraflarını, videolarını ve belgelerini tek seferde yükle.','Dosya yükle','upload'],
 ['Bağlantıyla paylaşım','Bir link oluştur.','Herkesle paylaş.','Bağlantıyı alan kişi hesap açmadan dosyalarını indirebilir.','Link oluştur','link'],
 ['Toplu indirme','İstediklerini seç.','Tek seferde indir.','Gelenler’de istediğin dosyaları işaretle ve tek ZIP olarak indir.','Gelenleri aç','download'],
 ['Cihazdan cihaza','QR kodu okut.','Doğrudan gönder.','Telefonunu ve bilgisayarını eşleştir. Dosyalarını doğrudan aktar.','Cihaz eşleştir','qr']
 ];
 window.paintHero=()=>{
  const [tag,title,sub,desc,label,icon]=texts[current];
  document.getElementById('heroTag').textContent=tag;
  const em=document.createElement('em');em.textContent=sub;
  hero.querySelector('h1').replaceChildren(title,document.createElement('br'),em);
  hero.querySelector('p').textContent=desc;
  window.iconLabel(action,icon,label);
  const end=window.uiIcon('chevron');end.classList.add('end-icon');action.append(end);
  document.getElementById('heroLimit').textContent=[(window.b90Account?'750':'500')+' MB / paylaşım',window.b90Account?'7 gün geçerli':'24 saat geçerli','ZIP · 2 GB’a kadar','8 GB’a kadar'][current];
 };
 action.onclick=()=>{
  if(current===2){page('library');document.querySelector('.page:not([hidden])').scrollIntoView({block:'start'});return}
  if(busy||relayBusy){document.getElementById('transferPanel').scrollIntoView({block:'center'});return}
  if(current===3){chooseMode('direct');if(!approved)makeInvite();document.querySelector('.direct-section').scrollIntoView({block:'center'});return}
  if(current===1&&relayShare){document.getElementById('shareResult').scrollIntoView({block:'center'});return}
  chooseMode('link');document.getElementById('files').click()
 };
 window.paintHero();
 function show(i){current=(i+slides.length)%slides.length;window.paintHero();slides.forEach((s,j)=>{s.classList.toggle('active',j===current);s.setAttribute('aria-hidden',String(j!==current))});dots.forEach((d,j)=>{d.classList.toggle('active',j===current);d.setAttribute('aria-pressed',String(j===current))})}
 function reset(){clearInterval(timer);if(!stopped&&!document.hidden&&!activeTransfer)timer=setInterval(()=>show(current+1),2500)}
 function updatePause(){pause.replaceChildren(window.uiIcon(stopped?'play':'pause'));pause.setAttribute('aria-label',stopped?'Widget geçişlerini oynat':'Widget geçişlerini duraklat');pause.setAttribute('aria-pressed',String(stopped));reset()}
 dots.forEach((d,i)=>d.onclick=()=>{show(i);reset()});pause.onclick=()=>{stopped=!stopped;updatePause()};document.addEventListener('visibilitychange',reset);updatePause();
 // Illustrative widget becomes a faithful live progress widget during a transfer.
 const progress=document.getElementById('progress'),panel=document.getElementById('transferPanel'),pct=document.getElementById('percent'),bytes=document.getElementById('bytes'),speed=document.getElementById('speed'),info=document.getElementById('info'),name=document.getElementById('widgetFileName'),size=document.getElementById('widgetFileSize'),label=document.getElementById('widgetProgressLabel'),value=document.getElementById('widgetProgressText'),bar=document.getElementById('widgetProgressBar');

 function update(){if(panel.hidden||panel.hasAttribute('data-idle'))return;const p=Math.max(0,Math.min(100,Number(progress.value)||0));name.textContent=p>=100?'Aktarım tamamlandı':'Dosya aktarımı';size.textContent=bytes.textContent;label.textContent=speed.textContent==='—'?'Aktarım durumu':speed.textContent;value.textContent=pct.textContent;bar.style.setProperty('--value',p+'%');if(p<100&&!activeTransfer){show(0);activeTransfer=true;clearInterval(timer)}else if(p>=100&&activeTransfer){activeTransfer=false;reset()}}
 const observer=new MutationObserver(update);for(const x of [panel,progress,pct,bytes,speed,info])observer.observe(x,{attributes:true,childList:true,subtree:true,characterData:true});
})();
