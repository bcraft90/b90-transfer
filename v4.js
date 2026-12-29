'use strict';
function lanes(){
 const c=navigator.connection;
 if(c?.saveData||['slow-2g','2g'].includes(c?.effectiveType))return 1;
 if(c?.effectiveType==='3g'||navigator.deviceMemory<=2)return 2;
 return /iPhone|iPad|Android|Huawei/i.test(navigator.userAgent)?4:c?.downlink>=8?8:6
}
async function checkSpace(bytes){
 const estimate=await navigator.storage?.estimate?.().catch(()=>null);
 if(estimate?.quota && bytes>estimate.quota-estimate.usage)throw Error('Bu cihazda yeterli alan yok. Gereken alan '+fmt(bytes)+', boş alan '+fmt(Math.max(0,estimate.quota-estimate.usage)))
}
async function protectedKey(secret,password){
 if(!password)return relayKey(secret);
 const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt:hexToBytes(secret),iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
function askPassword(){
 const dlg=$('unlock'),input=$('unlockPassword');
 return new Promise(resolve=>{
  dlg.returnValue='';input.value='';
  dlg.onclose=()=>{const p=input.value;input.value='';resolve(dlg.returnValue==='ok'?p:'')};
  dlg.showModal()
 })
}
function renderSelection(s){
 const box=$('receiveList'),all=element('input'),items=[];
 all.type='checkbox';all.checked=true;
 function update(){
  const n=items.filter(x=>x.checked).length;
  all.indeterminate=n>0&&n<items.length;all.checked=n===items.length;
  const size=s.manifest.files.reduce((sum,f,i)=>sum+(items[i].checked?f.size:0),0);
  $('receiveDownload').textContent='İndir ('+n+') · '+fmt(size);$('receiveDownload').disabled=!n
 }
 const head=element('label','pick-row');head.append(all,element('strong','','Tümünü seç'));box.append(head);
 all.onchange=()=>{items.forEach(x=>x.checked=all.checked);update()};
 for(const f of s.manifest.files){
  const row=element('label','pick-row'),check=element('input');
  check.type='checkbox';check.checked=true;check.onchange=update;items.push(check);
  let preview=window.uiIcon(fileKind(f)[0]);if(typeof f.thumb==='string'&&f.thumb.startsWith('data:image/jpeg;base64,')){preview=element('img');preview.alt='';preview.src=f.thumb;row.classList.add('has-photo')}row.append(check,preview,element('span','',cleanName(f.name)),element('small','',fmt(f.size)));box.append(row)
 }
 s.items=items;update()
}
// A file can start mid-chunk. Fetch each intersecting encrypted chunk only once.
function planTransfer(s){
 const ids=new Set(),files=[];let offset=0,size=0;
 s.manifest.files.forEach((f,index)=>{
  if(s.items[index].checked){
   files.push({...f,index,offset});size+=f.size;
   for(let i=Math.floor(offset/s.chunk);i*s.chunk<offset+f.size&&f.size;i++)ids.add(i+1)
  }
  offset+=f.size
 });
 return {files,size,ids:[...ids]}
}
function unpack(f,blocks,chunk){
 const slices=[];
 for(let pos=f.offset;pos<f.offset+f.size;){
  const i=Math.floor(pos/chunk),start=pos%chunk,n=Math.min(chunk-start,f.offset+f.size-pos);
  slices.push(blocks[i].slice(start,start+n));pos+=n
 }
 return {name:cleanName(f.name),blob:new Blob(slices,{type:f.type||'application/octet-stream'})}
}
async function claim(s){
 if(!s.once||s.claimed)return;
 s.nonce??=random(32);
 const access=await relayFetch('claim',{method:'POST',token:s.read,body:{nonce:s.nonce}});
 s.read=access.read;s.claimed=true
}
function reportDownload(s){
 if(s.track)relayFetch('receipt',{method:'POST',token:s.read}).catch(()=>{});
}
let securityVersion=0;
$('security').oninput=()=>{securityVersion++;refresh()};
$('reselect').onclick=()=>{
 if(relayBusy||!relayReceive||relayReceive.once)return;
 relayArchive=relayFilesForZip=null;clearCompletion();
 $('receiveList').replaceChildren();renderSelection(relayReceive);$('reselect').hidden=true;
 $('receiveTitle').textContent='Dosyalar hazır';$('receiveInfo').textContent='İndirmek istediğin dosyaları seç.'
};
$('addNote').onclick=()=>{
 const note=$('note');if(!note.value.trim()||busy)return;
 addFiles([new File([note.value],'B90-'+Date.now()+'.txt',{type:'text/plain'})]);note.value='';note.closest('details').open=false
};
async function addThumbnails(files,manifest){
 // Keep encrypted previews in the existing manifest so no originals are needed to browse.
 let remaining=64000-encoder.encode(JSON.stringify(manifest)).length;
 if(remaining<1000||!window.createImageBitmap)return;
 for(const [i,{f}] of files.entries()){
  if(remaining<900||paused)break;
  if(!/^image\/(png|jpeg|webp)$/.test(f.type)||f.size>16*1024**2)continue;
  let img;
  try{
   img=await createImageBitmap(f,{resizeWidth:108,resizeQuality:'medium'});
   const c=document.createElement('canvas');c.width=108;c.height=86;
   const k=Math.max(108/img.width,86/img.height),w=img.width*k,h=img.height*k;
   c.getContext('2d').drawImage(img,(108-w)/2,(86-h)/2,w,h);
   const thumb=c.toDataURL('image/jpeg',.52);
   if(thumb.length+18<remaining){manifest.files[i].thumb=thumb;remaining-=thumb.length+18}
  }catch{}finally{img?.close()}
 }
}
$('requestFiles').onclick=()=>{
 makeInvite();if(!invite)return;
 $('qrHint').textContent='Bağlantıyı gönder ve bu sekmeyi açık tut. İstek 5 dakika geçerli.';
 copy(inviteLink()+'&request=1')
};
$('searchFiles').oninput=()=>{picked.clear();renderLibrary()};
function stepViewer(delta){
 const list=visibleFiles().filter(r=>['video','image'].includes(fileKind(r)[0]));
 if(!list.length)return;
 const i=list.findIndex(r=>r.key===currentRecord?.key);
 viewRecord(list[(i+delta+list.length)%list.length])
}
$('prevPhoto').onclick=()=>stepViewer(-1);$('nextPhoto').onclick=()=>stepViewer(1);
$('getPhoto').onclick=()=>download(currentRecord);
$('viewer').onkeydown=e=>{if(e.key==='ArrowRight')stepViewer(1);if(e.key==='ArrowLeft')stepViewer(-1)};
let touchStart;
$('viewerMedia').ontouchstart=e=>touchStart=e.touches[0].clientX;
$('viewerMedia').ontouchend=e=>{const dx=e.changedTouches[0].clientX-touchStart;if(Math.abs(dx)>65)stepViewer(dx<0?1:-1)};
let samples=[],lastSample=0;
window.drawRate=(rate,reset,finished)=>{
 const now=performance.now();
 if(reset)samples=[];
 if(!reset&&!finished&&now-lastSample<250)return;
 lastSample=now;samples.push(rate);if(samples.length>80)samples.shift();
 const c=$('chart'),ctx=c.getContext('2d'),max=Math.max(1,...samples);
 ctx.clearRect(0,0,c.width,c.height);ctx.strokeStyle=getComputedStyle(c).color;ctx.lineWidth=3;ctx.beginPath();
 samples.forEach((v,i)=>ctx.lineTo(i*960/Math.max(12,samples.length-1),54-48*v/max));ctx.stroke()
};
$('alerts').checked=lsget('alerts',false);
$('alerts').onchange=async()=>{
 lsset('alerts',$('alerts').checked);
 if($('alerts').checked&&'Notification'in window)try{await Notification.requestPermission()}catch{}
};
function showProfile(user,shares){
 $('avatar4').textContent=user.username.slice(0,2).toUpperCase();
 $('profileName').textContent=user.name?user.name+' · @'+user.username:'@'+user.username;
 if(user.photo){const img=element('img');img.src=user.photo;img.alt='';$('avatar4').replaceChildren(img)}
 window.monthView?.(shares);
 $('usage4').value=shares.reduce((n,s)=>n+s.size,0);
 let total=0;
 for(const s of shares){
  if(s.downloads==null)continue;
  total+=s.downloads;
  const key='count-'+s.id,prev=lsget(key,0);
  if(s.downloads>prev&&$('alerts').checked){
   const msg=s.title+' · '+(s.downloads-prev)+' yeni indirme';
   notify(msg);
   if(window.Notification?.permission==='granted')try{new Notification('B90 Transfer',{body:msg,icon:'./icon-192.png'})}catch{}
  }
  lsset(key,s.downloads)
 }
 $('profileStats').textContent=shares.length+' paylaşım · '+total+' indirme'
}
setInterval(()=>{if(!document.hidden&&window.b90Account&&!$('page-cloud').hidden&&$('alerts').checked)window.refreshCloud()},60000);
function resumeOnline(fn){
 setInfo('Ağ bekleniyor. Bu sekmeyi açık tut.');
 window.addEventListener('online',()=>setTimeout(fn,500),{once:true})
}
