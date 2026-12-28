'use strict';
window.uiIcon=function(name){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');svg.setAttribute('class','ui-icon');svg.setAttribute('aria-hidden','true');use.setAttribute('href','#ico-'+name);svg.append(use);return svg};
window.iconLabel=function(el,name,text){el.replaceChildren(window.uiIcon(name),document.createTextNode(' '+text))};
(()=>{
 const slides=[...document.querySelectorAll('.widget-slide')],dots=[...document.querySelectorAll('[data-widget-go]')],pause=document.getElementById('widgetPause');let current=0,stopped=matchMedia('(prefers-reduced-motion: reduce)').matches,timer;
 function show(i){current=(i+slides.length)%slides.length;slides.forEach((s,j)=>{s.classList.toggle('active',j===current);s.setAttribute('aria-hidden',String(j!==current))});dots.forEach((d,j)=>{d.classList.toggle('active',j===current);d.setAttribute('aria-pressed',String(j===current))})}
 function reset(){clearInterval(timer);if(!stopped&&!document.hidden)timer=setInterval(()=>show(current+1),5200)}
 function updatePause(){pause.replaceChildren(window.uiIcon(stopped?'play':'pause'));pause.setAttribute('aria-label',stopped?'Widget geçişlerini oynat':'Widget geçişlerini duraklat');pause.setAttribute('aria-pressed',String(stopped));reset()}
 dots.forEach((d,i)=>d.onclick=()=>{show(i);reset()});pause.onclick=()=>{stopped=!stopped;updatePause()};document.addEventListener('visibilitychange',reset);updatePause();
 // Illustrative widget becomes a faithful live progress widget during a transfer.
 const progress=document.getElementById('progress'),panel=document.getElementById('transferPanel'),pct=document.getElementById('percent'),bytes=document.getElementById('bytes'),speed=document.getElementById('speed'),info=document.getElementById('info'),name=document.getElementById('widgetFileName'),size=document.getElementById('widgetFileSize'),label=document.getElementById('widgetProgressLabel'),value=document.getElementById('widgetProgressText'),bar=document.getElementById('widgetProgressBar');
 let activeTransfer=false;
 function update(){if(panel.hidden)return;const p=Math.max(0,Math.min(100,Number(progress.value)||0));name.textContent=p>=100?'Aktarım tamamlandı':'Dosya aktarımı';size.textContent=bytes.textContent;label.textContent=speed.textContent==='—'?'Aktarım durumu':speed.textContent;value.textContent=pct.textContent;bar.style.setProperty('--value',p+'%');if(p<100&&!activeTransfer){show(0);activeTransfer=true;clearInterval(timer)}else if(p>=100&&activeTransfer){activeTransfer=false;reset()}}
 const observer=new MutationObserver(update);for(const x of [panel,progress,pct,bytes,speed,info])observer.observe(x,{attributes:true,childList:true,subtree:true,characterData:true});
})();
