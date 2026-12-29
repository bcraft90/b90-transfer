'use strict';
const $=id=>document.getElementById(id), encoder=new TextEncoder(), BLOCK=512*1024, MAX_FILE=8*1024**3, MAX_ZIP=2*1024**3;
const WIRE_BLOCK=192*1024, FAST_BLOCK=1024*1024, FAST_WINDOW=4;
function toWire64(buffer){const a=new Uint8Array(buffer);if(typeof a.toBase64==='function')return a.toBase64();let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s)}
async function fromWire(d,max=BLOCK){if(typeof d.data64==='string'){if(d.data64.length>Math.ceil(max/3)*4||!/^[A-Za-z0-9+/]*={0,2}$/.test(d.data64))throw Error('Geçersiz veri parçası');if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(d.data64).buffer;const raw=atob(d.data64),a=new Uint8Array(raw.length);for(let i=0;i<a.length;i++)a[i]=raw.charCodeAt(i);return a.buffer}if(d.data instanceof ArrayBuffer)return d.data;if(ArrayBuffer.isView(d.data))return d.data.buffer.slice(d.data.byteOffset,d.data.byteOffset+d.data.byteLength);if(d.data instanceof Blob)return d.data.arrayBuffer();throw Error('Geçersiz veri parçası')}
const sleep=ms=>new Promise(r=>setTimeout(r,ms)), bytes=n=>new Uint8Array(n), hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const random=n=>hex(crypto.getRandomValues(bytes(n))), digest=async b=>hex(await crypto.subtle.digest('SHA-256',b));
const fmt=n=>!Number.isFinite(n)?'—':n<1024?n+' B':n<1024**2?(n/1024).toFixed(1)+' KB':n<1024**3?(n/1024**2).toFixed(1)+' MB':(n/1024**3).toFixed(2)+' GB';
const timeFmt=s=>!Number.isFinite(s)||s<0?'—':s<60?Math.ceil(s)+' sn':Math.floor(s/60)+' dk '+Math.ceil(s%60)+' sn';
function lsget(key,fallback){try{return JSON.parse(localStorage.getItem('b90v2:'+key))??fallback}catch{return fallback}}
function lsset(key,v){try{localStorage.setItem('b90v2:'+key,JSON.stringify(v));return true}catch{return false}}
function cleanName(s,max=160){let out=String(s||'dosya').replace(/[\\/\u0000-\u001f\u007f]/g,'_').slice(0,max).trim();return !out||out==='.'||out==='..'?'dosya':out}
const defaultName=/iPhone/i.test(navigator.userAgent)?'iPhone':/Android|Huawei|HarmonyOS/i.test(navigator.userAgent)?'Tablet':/iPad/i.test(navigator.userAgent)?'iPad':'Cihazım';
let id=lsget('id',''), name=lsget('name',defaultName), trusted=lsget('trusted',{}), history=lsget('history',[]), auto=lsget('auto',true), theme=lsget('theme','dark');
if(!/^b90-[a-f0-9]{24}$/.test(id)){id='b90-'+random(12);lsset('id',id)}
try{const alt=sessionStorage.getItem('b90-tab-id');if(/^b90-[a-f0-9]{24}$/.test(alt||''))id=alt}catch{}
let peerRecovery=0,connectDeadline,linkInitiator=false;
let peer, link=null, invite=null, inviteUntil=0, retryTimer, autoTarget=lsget('last',''), lastManual=false, approved=false, connectedName='', pairing=false, pending=new Map(), queue=[], busy=false, paused=false, incomingBusy=0, selectedUrls=[], receivedRecords=[], toastTimer, statsTimer, startTime=0, previousTick=0, previousBytes=0, speed=0, installEvent, dbPromise, storageOK=false, handshakeEpoch=0;
const notify=s=>{window.pushNotice?.(s);clearTimeout(toastTimer);$('toast').textContent=s;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,4200)};
function idleTransfer(){
 if(!$('transferPanel').hasAttribute('data-idle'))return;
 $('info').textContent=pairing?'Cihazlar bağlanıyor. Henüz veri aktarılmadı.':
  approved?'Bağlantı hazır. Dosya bekleniyor.':
  'Dosya gönderdiğinde veya aldığında ilerlemeyi burada görebilirsin.'
}
function status(s,kind=''){ idleTransfer(); $('status').textContent=s;$('signal').className='signal '+kind;refresh(); }
function setTheme(v){theme=v;document.documentElement.dataset.theme=v;$('theme').replaceChildren(window.uiIcon(v==='dark'?'sun':'moon'));$('theme').setAttribute('aria-label',v==='dark'?'Aydınlık moda geç':'Karanlık moda geç');document.querySelector('meta[name=theme-color]').content=v==='dark'?'#131512':'#f3f5ed';lsset('theme',v)}
function page(p){document.body.dataset.view=p;for(const el of document.querySelectorAll('.page'))el.hidden=el.id!=='page-'+p;for(const el of document.querySelectorAll('.tab')){const active=el.dataset.page===p;el.classList.toggle('active',active);el.setAttribute('aria-current',active?'page':'false')}if(p==='library')renderLibrary();window.onPage5?.(p);if(p==='settings')storageInfo();if(p==='history')renderHistory()}
let transferMode='link';
function refresh(){
 $('security').hidden=transferMode==='direct';$('security').disabled=busy;
 $('requestFiles').disabled=!peer?.open||approved||pairing;const shareRunning=typeof relayBusy!=='undefined'&&relayBusy;const direct=transferMode==='direct'&&approved;$('receive').disabled=!peer?.open||pairing||approved;$('send').disabled=busy||shareRunning||!queue.length;window.iconLabel($('send'),direct?'transfer':'link',direct?((paused?'Kaldığın yerden devam et':'Tümünü gönder')+' ('+queue.length+')'):'Paylaşım bağlantısı oluştur'+(queue.length?' ('+queue.length+')':''));$('sendHelp').textContent=direct?'Cihaz bağlı. Dosyalar doğrudan aktarılacak.':(transferMode==='direct'?'Önce diğer cihazla QR üzerinden bağlan.':((window.b90Account?'750':'500')+' MB / paylaşım · '+$('duration').selectedOptions[0].textContent));$('send').disabled=busy||shareRunning||!queue.length||(transferMode==='direct'&&!approved);$('pause').hidden=!busy;$('clearQueue').disabled=busy||!queue.length;$('files').disabled=busy;$('convert').disabled=busy;$('folder').disabled=busy;$('disconnect').hidden=!link;$('connect').disabled=shareRunning}
function setInfo(s){$('info').textContent=s;$('transferPanel').hidden=false}
function speedLabel(n){return n>=1e6?(n/1e6).toLocaleString('tr-TR',{maximumFractionDigits:1})+' MB/sn':n>=1000?(n/1000).toLocaleString('tr-TR',{maximumFractionDigits:1})+' KB/sn':Math.round(n)+' B/sn'}
let transferBase=0;
let retryDirect=null;
// Keep the existing transport running when the tab is hidden. A suspended
// browser can wake with expired timers before queued WebRTC messages arrive.
let foregroundAt=0,backgroundAt=document.hidden?Date.now():0;
function waitingForPage(c){
 const now=Date.now();
 return !!((backgroundAt&&now-backgroundAt<300000)||(c?.hiddenAt&&now-c.hiddenAt<300000)||now-foregroundAt<3500)
}
function pageSignal(c){
 if(!approved||c!==link||!c?.lifecycle)return;
 try{wire(c,{kind:'visibility',hidden:document.hidden})}catch{}
}
function resumeDirect(c){
 const r=retryDirect;
 if(!r||!c||!approved||link!==c||r.id!==c.peer||busy||!paused||lastManual||transferMode!=='direct')return;
 if(r.connection!==c&&(!auto||!c.remembered||!trusted[c.peer]||trusted[c.peer].secret!==r.trust))return;
 if(r.files.length!==queue.length||!r.files.every((f,i)=>queue[i]===f)||r.folder!==$('folder').value||r.convert!==$('convert').checked)return;
 if(document.hidden||c.hiddenAt||!navigator.onLine)return;
 retryDirect=null;sendAll()
}
function foreground(){
 if(document.hidden)return;
 backgroundAt=0;foregroundAt=Date.now();pageSignal(link);
 if(busy||link?.b90Incoming)keepScreen();
 retryRound=0;restoreSignal();
 if(approved)probe(link);
 else if(pairing&&link&&!link.open&&Date.now()-link.startedAt>12000)disconnect(false);
 else if(!link&&!retryDirect)scheduleRetry();
 if(!link&&retryDirect&&auto&&!lastManual&&peer?.open&&trusted[retryDirect.id]?.secret===retryDirect.trust){
  clearTimeout(retryTimer);connectTo(retryDirect.id,retryDirect.trust,true)
 }
 setTimeout(()=>resumeDirect(link),350)
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){backgroundAt=Date.now();pageSignal(link)}else foreground()
});
window.addEventListener('pageshow',e=>{if(e.persisted)foreground()});
window.addEventListener('online',foreground);

function progress(done,total,reset=false,finished=false){
 $('transferPanel').removeAttribute('data-idle');const now=performance.now();
 if(reset){startTime=previousTick=now;previousBytes=done;transferBase=done;speed=0;clearCompletion()}
 if(done<previousBytes){previousBytes=done;previousTick=now}
 if(now-previousTick>=300){const instantaneous=Math.max(0,done-previousBytes)*1000/(now-previousTick);speed=speed?speed*.5+instantaneous*.5:instantaneous;previousBytes=done;previousTick=now}
 if(finished&&now>startTime&&done>transferBase)speed=(done-transferBase)*1000/Math.max(1,now-startTime);
 // Only 100% after the final integrity/storage check, never through rounding.
 window.drawRate?.(speed,reset,finished);const pct=finished?100:total?Math.min(99,Math.floor(done/total*100)):0;
 $('progress').value=pct;$('percent').textContent=pct+'%';$('bytes').textContent=fmt(done)+' / '+fmt(total);
 $('speed').textContent=speed>0?speedLabel(speed):'—';$('speedMbps').textContent=speed>0?(speed*8/1e6).toLocaleString('tr-TR',{maximumFractionDigits:1})+' Mbps':'';
 $('speedLabel').textContent=finished?'Ortalama hız':'Anlık hız';
 $('eta').textContent=finished?'0 sn':speed>0?timeFmt((total-done)/speed):'—';
 $('transferPanel').classList.toggle('transfer-done',finished);
}
let completionAction=null;
function clearCompletion(){completionAction=null;$('transferComplete').hidden=true}
function showCompletion(title,detail,action,label='Dosyayı indir',secondary=null,secondaryLabel='Gelenler'){
 completionAction=action;$('completeName').textContent=title;$('completeName').title=title;$('completeDetail').textContent=detail;
 window.iconLabel($('completeDownload'),'download',label);$('completeDownload').disabled=false;$('completeDownload').hidden=!action;
 $('completeSecondary').hidden=!secondary;if(secondary){window.iconLabel($('completeSecondary'),'folder',secondaryLabel);$('completeSecondary').onclick=secondary}
 $('transferComplete').hidden=false;
}
$('completeDownload').onclick=async()=>{if(!completionAction)return;const act=completionAction;const button=$('completeDownload'),label=button.textContent;button.disabled=true;window.iconLabel(button,'download','Hazırlanıyor…');try{await act()}catch(e){notify(e.message||'İndirme başarısız')}finally{if(completionAction===act){button.disabled=false;window.iconLabel(button,'download',label.trim())}}};
function db(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{const req=indexedDB.open('B90Transfer2',1);req.onupgradeneeded=()=>{const d=req.result;d.createObjectStore('files',{keyPath:'key'});d.createObjectStore('blocks',{keyPath:['key','offset']})};req.onsuccess=()=>{const conn=req.result;conn.onclose=()=>{dbPromise=null};conn.onversionchange=()=>{conn.close();dbPromise=null};resolve(conn)};req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Depolama başka sekmede kilitli'))}).catch(e=>{dbPromise=null;throw e});return dbPromise}
function result(req){return new Promise((r,j)=>{req.onsuccess=()=>r(req.result);req.onerror=()=>j(req.error)})}
function complete(tx){const end=new Promise((r,j)=>{tx.oncomplete=r;tx.onabort=()=>j(tx.error||Error('Depolama işlemi iptal edildi'))});end.catch(()=>{});return end}
async function diskRecords(){const d=await db();return result(d.transaction('files').objectStore('files').getAll())}
async function diskRead(key){const d=await db();return result(d.transaction('files').objectStore('files').get(key))}
async function diskSave(rec){const d=await db(),tx=d.transaction('files','readwrite'),end=complete(tx);tx.objectStore('files').put(rec);await end}
async function diskBlock(rec,offset,data){if(rec.size>64*1024**2&&!(data instanceof Blob))data=new Blob([data]);else if(rec.size<=64*1024**2&&data instanceof Blob)data=await data.arrayBuffer();const d=await db(),tx=d.transaction(['files','blocks'],'readwrite'),end=complete(tx);tx.objectStore('blocks').put({key:rec.key,offset,data});tx.objectStore('files').put({...rec,offset:offset+(data instanceof Blob?data.size:data.byteLength),updated:Date.now()});await end}
async function diskBlob(rec){const d=await db(),v=await result(d.transaction('blocks').objectStore('blocks').getAll(IDBKeyRange.bound([rec.key,0],[rec.key,Number.MAX_SAFE_INTEGER])));let offset=0;for(const part of v){if(part.offset!==offset)throw Error('Dosya parçaları eksik');offset+=(part.data.size??part.data.byteLength)}if(offset!==rec.size)throw Error('Dosya tamamlanmamış');return new Blob(v.map(p=>p.data),{type:rec.type||'application/octet-stream'})}
async function diskRemove(rec){const d=await db(),tx=d.transaction(['files','blocks'],'readwrite'),end=complete(tx);tx.objectStore('files').delete(rec.key);tx.objectStore('blocks').delete(IDBKeyRange.bound([rec.key,0],[rec.key,Number.MAX_SAFE_INTEGER]));await end}
// Keep completed and partial disk records intact if this tab loses IndexedDB access.
const volatileFiles=new Map(),MEMORY_CAP=64*1024**2;
async function records(){
 let persisted;try{persisted=await diskRecords()}catch(e){if(!volatileFiles.size)throw e;persisted=receivedRecords.filter(r=>!r.temporary)}
 return [...persisted.filter(x=>!volatileFiles.has(x.key)),...[...volatileFiles.values()].map(v=>v.record)]
}
async function readRecord(key){return volatileFiles.get(key)?.record??await diskRead(key)}
async function inMemory(rec,err){
 if(volatileFiles.has(rec.key))return volatileFiles.get(rec.key);
 const reserved=[...volatileFiles.values()].reduce((n,x)=>n+x.record.size,0);
 if(reserved+rec.size>MEMORY_CAP)throw Error('Alıcıda kayıt için yeterli alan yok. Yer aç veya paylaşım bağlantısı kullan.');
 const parts=[];
 if(rec.offset)try{parts.push(await diskBlob({...rec,size:rec.offset}))}catch{throw Error('Kayıtlı kısma erişilemedi. Alıcı sayfayı yenileyip yeniden bağlansın.')}
 rec.temporary=true;const entry={record:rec,parts};volatileFiles.set(rec.key,entry);
 notify('Geçici aktarım. Sayfayı kapatmadan dosyayı indir.');return entry
}
async function saveRecord(rec){
 if(volatileFiles.has(rec.key)){volatileFiles.get(rec.key).record=rec;return}
 try{await diskSave(rec)}catch(e){if(rec.key.startsWith('relay:'))throw e;await inMemory(rec,e)}
}
async function saveBlock(rec,offset,data){
 if(!volatileFiles.has(rec.key))try{await diskBlock(rec,offset,data);return}catch(e){if(rec.key.startsWith('relay:'))throw e;await inMemory(rec,e)}
 const item=volatileFiles.get(rec.key);if(item.record.offset!==offset)throw Error('Parça sırası uyuşmuyor');
 item.parts.push(new Blob([data]));item.record.offset=offset+data.byteLength
}
async function getBlob(rec){
 const item=volatileFiles.get(rec.key);if(!item)return diskBlob(rec);
 const file=new Blob(item.parts,{type:rec.type||'application/octet-stream'});if(file.size!==rec.size)throw Error('Dosya eksik');return file
}
async function removeRecord(rec){
 if(quickFile?.key===rec.key)quickFile=null;
 if(volatileFiles.has(rec.key)){volatileFiles.delete(rec.key);return}
 await diskRemove(rec)
}
function log(direction,filename,amount,folder,device){window.recordMonth?.(direction,amount);history.unshift({time:Date.now(),direction,filename,amount,folder,device});history=history.slice(0,200);lsset('history',history);renderHistory()}
function element(tag,cl,text){const e=document.createElement(tag);if(cl)e.className=cl;if(text!=null)e.textContent=text;return e}
function btn(text,cl,fn){const b=element('button',cl,text);b.onclick=fn;return b}
function renderHistory(){$('historyList').replaceChildren();$('historyEmpty').hidden=history.length>0;for(const h of history){const row=element('div','list-row'),body=element('div');body.append(element('strong','',(h.direction==='in'?'↓ ':'↑ ')+h.filename),element('small','',new Date(h.time).toLocaleString('tr-TR')+' · '+h.device+' · '+h.folder));row.append(body,element('small','',fmt(h.amount)));$('historyList').append(row)}}
async function storageInfo(){try{const e=await navigator.storage?.estimate();const r=await records();$('storage').textContent=r.length+' dosya kaydı · '+fmt(r.reduce((s,x)=>s+x.offset,0))+' yerel dosya verisi'+(e?.quota?' · Tarayıcı kotası yaklaşık '+fmt(e.quota):'')}catch{$('storage').textContent='Yerel depolama kullanılamıyor.'}}
function renderTrusted(){for(const container of [$('trustedList'),$('trustedQuick')]){container.replaceChildren();const entries=Object.entries(trusted).sort((a,b)=>Number(!!b[1].fav)-Number(!!a[1].fav));if(!entries.length){if(container.id==='trustedList')container.append(element('p','hint','Henüz güvenilir cihaz yok.'));continue}for(const [rid,v] of entries){const row=element('div','list-row'),box=element('div');box.append(element('strong','',v.name),element('small','',approved&&link?.peer===rid?'Bağlı':'Kayıtlı cihaz'));const connectBtn=btn(link?.peer===rid?'Yeniden bağlan':'Bağlan','secondary compact',()=>retryDevice(rid));connectBtn.disabled=busy||!!(link&&link.peer!==rid);row.append(btn(v.fav?'★':'☆','quiet star4',()=>{v.fav=!v.fav;lsset('trusted',trusted);renderTrusted()}),box,connectBtn);row.firstChild.setAttribute('aria-label',v.fav?'Favorilerden kaldır':'Favorilere ekle');if(container.id==='trustedList')row.append(btn('Unut','quiet',()=>{delete trusted[rid];lsset('trusted',trusted);if(autoTarget===rid){autoTarget='';lsset('last','')}if(link?.peer===rid)disconnect(true);renderTrusted();notify('Cihaz unutuldu')}));container.append(row)}}}
function rememberDevice(rid,n,secret){trusted[rid]={fav:!!trusted[rid]?.fav,name:cleanName(n,40),secret,lastSeen:Date.now()};lsset('trusted',trusted);autoTarget=rid;lsset('last',rid);renderTrusted()}
function authText(sender,receiver,snonce,rnonce){return 'b90-v2|'+sender+'|'+receiver+'|'+snonce+'|'+rnonce}
async function proof(secret,sender,receiver,snonce,rnonce){const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(authText(sender,receiver,snonce,rnonce))))}
const inviteLink=()=>location.origin+location.pathname+'#pair='+encodeURIComponent(id+'~'+invite);
function makeInvite(){if(!peer?.open||approved){notify('Doğrudan bağlantı henüz hazır değil. Paylaşım bağlantısını kullanabilirsin.');return}invite=random(16);inviteUntil=Date.now()+5*60*1000;$('pairPanel').hidden=false;$('mycode').textContent=id+'~'+invite;$('qr').replaceChildren();try{new QRCode($('qr'),{text:inviteLink(),width:224,height:224,correctLevel:QRCode.CorrectLevel.M});$('qrHint').textContent='Diğer cihazın kamerasıyla okut. Kod 5 dakika geçerli.'}catch{$('qrHint').textContent='QR kütüphanesi yüklenemedi. Linki veya kodu kopyala.'}}
function invalidateInvite(){invite=null;inviteUntil=0;$('pairPanel').hidden=true;$('mycode').textContent='';$('qr').replaceChildren()}
function parsePair(s){s=s.trim();if(s.startsWith('https://')||s.startsWith('http://')){const u=new URL(s);s=new URLSearchParams(u.hash.slice(1)).get('pair')||''}const [rid,secret,...rest]=s.split('~');if(rest.length||!/^b90-[a-f0-9]{24}$/.test(rid)||!(/^[a-f0-9]{32}$/.test(secret||'')))throw Error('Geçersiz veya eski bağlantı kodu');return{rid,secret}}
async function copy(s){if(!s)throw Error('Önce QR oluştur');try{await navigator.clipboard.writeText(s);notify('Kopyalandı')}catch{window.prompt('Kopyala:',s)}}
function requestApproval(remote){return new Promise(resolve=>{const dlg=$('permission');$('permissionText').textContent=remote+' bu cihaza bağlanmak istiyor.';$('remember').checked=true;let settled=false;const finish=(ok)=>{if(settled)return;settled=true;clearTimeout(timer);dlg.oncancel=null;dlg.onclose=null;const remember=$('remember').checked;dlg.close();resolve({ok,remember})};$('allow').onclick=()=>finish(true);$('deny').onclick=()=>finish(false);dlg.oncancel=e=>{e.preventDefault();finish(false)};dlg.onclose=()=>finish(false);const timer=setTimeout(()=>finish(false),60000);dlg.showModal()})}
function wire(c,msg){if(c!==link||!c.open)throw Error('Bağlantı kesildi');c.send(msg)}
function rejectPending(message){for(const v of pending.values()){clearTimeout(v.timer);v.reject(Error(message))}pending.clear()}
function disconnect(manual=false){clearTimeout(probeTimer);if(manual){wanted='';retryRound=0}releaseScreen();if(link?.b90Incoming&&!busy&&!relayBusy){
  setInfo(manual?'Dosya alımı durdu.':'Dosya alımı kesildi. Yeniden bağlantı bekleniyor.');
  $('speed').textContent=$('eta').textContent='—';$('speedMbps').textContent=''
 }
 if(link)link.quickParts=null;clearTimeout(connectDeadline);handshakeEpoch++;if(manual){retryDirect=null;lastManual=true;clearTimeout(retryTimer)}const c=link;link=null;approved=pairing=false;connectedName='';invalidStats();if(c)try{c.close()}catch{}rejectPending('Bağlantı kesildi');if($('permission').open)$('permission').close();status(peer?.open?'Cihaz bağlı değil':'Doğrudan bağlantı servisi bekleniyor');$('network').textContent='Paylaşım bağlantısı eşleştirme gerektirmez.';renderTrusted();if(!manual)scheduleRetry()}
// Probe the approved channel on wake. An "open" channel can survive a page
// freeze in JS even when the network route has already been discarded.
let probeTimer,signalTimer,retryRound=0,wanted='',signalRefreshed=false;
function stale(c){
 const pc=c?.peerConnection;
 return !c?.open||['failed','closed'].includes(pc?.connectionState)||['closing','closed'].includes(c?.dataChannel?.readyState)
}
function probe(c){
 if(!c||link!==c||!approved||document.hidden||!navigator.onLine)return;
 if(stale(c)){disconnect(false);return}
 if(!c.canProbe||c.ping)return;
 const key=random(8);c.ping=key;
 try{wire(c,{kind:'ping',key})}catch{disconnect(false);return}
 clearTimeout(probeTimer);
 probeTimer=setTimeout(()=>{
  if(link!==c||c.ping!==key)return;
  c.ping=null;
  if(document.hidden||Date.now()-c.lastRx<6000)return;
  disconnect(false)
 },6500)
}
function restoreSignal(){
 if(document.hidden||!navigator.onLine)return;
 if(peer?.open&&!peer.disconnected&&!peer.destroyed)return;
 if(!peer||peer.destroyed){initPeer();return}
 if(peer.disconnected)try{peer.reconnect()}catch{}
 clearTimeout(signalTimer);
 const old=peer;
 signalTimer=setTimeout(()=>{
  if(peer!==old||approved||pairing||document.hidden||!navigator.onLine||old.open&&!old.disconnected)return;
  peer=null;try{old.destroy()}catch{}initPeer()
 },6500)
}
function retryDevice(rid){
 if(!trusted[rid]||busy||link&&link.peer!==rid)return;
 if(approved&&link?.peer===rid&&link.b90Incoming&&!stale(link)&&Date.now()-link.lastRx<10000)return notify('Aktarım sürüyor.');
 if(link)disconnect(false);
 clearTimeout(retryTimer);lastManual=false;retryRound=0;signalRefreshed=false;wanted=rid;
 if(!peer?.open||peer.disconnected||peer.destroyed){status('Bağlantı servisi bekleniyor');restoreSignal();return}
 connectTo(rid,trusted[rid].secret,true)
}
function scheduleRetry(){
 clearTimeout(retryTimer);
 const rid=retryDirect?.id||wanted||autoTarget;
 if(!auto||lastManual||!trusted[rid]||link||retryRound>=5)return;
 const delay=Math.min(15000,1200*2**retryRound)+(id<rid?0:1300);
 retryTimer=setTimeout(()=>{
  if(link||lastManual||!auto||!trusted[rid]||document.hidden||!navigator.onLine)return;
  if(!peer?.open||peer.disconnected){restoreSignal();return}
  retryRound++;connectTo(rid,trusted[rid].secret,true)
 },delay)
}

function connectTo(rid,secret,isTrusted=false){if(!peer?.open||approved||pairing||rid===id){notify('Bağlantı hazır değil veya cihaz zaten bağlı');return}lastManual=false;try{attach(peer.connect(rid,{reliable:true,serialization:'binary',metadata:{v:2}}),true,secret,isTrusted)}catch(e){status(e.message,'bad');scheduleRetry()}}
function attach(c,initiator,secret,isTrusted=false){
 if(link||!/^b90-[a-f0-9]{24}$/.test(c.peer)){try{c.close()}catch{}return}
 clearTimeout(retryTimer);link=c;c.startedAt=Date.now();linkInitiator=initiator;pairing=true;approved=false;const epoch=++handshakeEpoch, nonce=random(16);let remoteNonce='',remoteName='',stage='hello',shared=secret,keep=false;let chain=Promise.resolve();
 status('Cihazla bağlantı kuruluyor…');$('network').textContent='Diğer cihazı açık tut. Bağlantı kurulamazsa paylaşım bağlantısını kullan.';renderTrusted();connectDeadline=setTimeout(()=>{if(link===c&&!c.open){disconnect(false);if(!signalRefreshed&&peer?.open&&trusted[c.peer]){signalRefreshed=true;try{peer.disconnect();restoreSignal()}catch{}}status('Doğrudan bağlantı kurulamadı','bad');$('network').textContent='Paylaşım bağlantısı oluşturarak gönderebilirsin.';notify('Doğrudan bağlantı kurulamadı. Paylaşım bağlantısını kullan.')}},18000);const timeout=setTimeout(()=>{if(link===c&&!approved){notify('Eşleştirme tamamlanmadı. Paylaşım bağlantısını kullan.');disconnect(false)}},80000);
 const fail=m=>{if(link!==c)return;clearTimeout(timeout);notify(m);disconnect(true)};
 const ready=()=>{if(link!==c||epoch!==handshakeEpoch)return;clearTimeout(timeout);clearTimeout(connectDeadline);approved=true;wanted='';retryRound=0;signalRefreshed=false;pairing=false;connectedName=remoteName;if(keep)rememberDevice(c.peer,remoteName,shared);invalidateInvite();status(remoteName+' bağlandı','good');$('network').textContent='Şifreli WebRTC bağlantısı';renderTrusted();startStats(c);c.remembered=keep;pageSignal(c);setTimeout(()=>resumeDirect(c),100);
 if(paused&&queue.length)setInfo('Bağlantı geri geldi. Devam etmek için gönder butonuna bas.');};
 c.on('open',()=>{if(link!==c||epoch!==handshakeEpoch)return;clearTimeout(connectDeadline);status('Bağlantı onayı bekleniyor…');try{wire(c,{kind:'hello',v:2,nonce,name,wireFormat:'base64-v1',fastBatch:1,binaryBatch:1,lifecycle:1,probe:1})}catch(e){fail(e.message)}});
 c.on('close',()=>{clearTimeout(timeout);if(link===c){notify('Cihaz bağlantısı kesildi');disconnect(false)}});c.on('error',e=>{clearTimeout(timeout);if(link===c){notify('Bağlantı hatası: '+(e.message||e));disconnect(false)}});
 c.on('data',d=>{c.lastRx=Date.now();chain=chain.then(async()=>{
  if(link!==c||epoch!==handshakeEpoch||!d||typeof d!=='object')return;
  if(approved){
   if(d.kind==='ping'&&typeof d.key==='string'&&/^[a-f0-9]{16}$/.test(d.key)){wire(c,{kind:'pong',key:d.key});return}
   if(d.kind==='pong'){if(c.ping===d.key){clearTimeout(probeTimer);c.ping=null}return}
   if(c.lifecycle&&d.kind==='visibility'){
    if(d.hidden===true){c.hiddenAt ||= Date.now()}
    else if(d.hidden===false){c.hiddenAt=0;foregroundAt=Date.now();setTimeout(()=>resumeDirect(c),250)}
    return
   }
   await handleData(c,d);return
  }
  if(d.kind==='hello'&&stage==='hello'&&d.v===2&&/^[a-f0-9]{32}$/.test(d.nonce)){
    c.canProbe=d.probe===1;c.lifecycle=d.lifecycle===1;c.b90Base64=d.wireFormat==='base64-v1';c.b90Fast=d.fastBatch===1;c.b90Binary=c.b90Fast&&d.binaryBatch===1;remoteNonce=d.nonce;remoteName=cleanName(d.name,40);stage='proof';
    if(initiator)wire(c,{kind:'proof',mac:await proof(shared,id,c.peer,nonce,remoteNonce)});
  }else if(d.kind==='proof'&&stage==='proof'&&typeof d.mac==='string'){
    if(initiator){if(d.mac!==await proof(shared,c.peer,id,remoteNonce,nonce))return fail('Cihaz kimliği doğrulanamadı');keep=d.remember===true;wire(c,{kind:'ready'});ready()}
    else{
      const candidates=[];if(trusted[c.peer])candidates.push({secret:trusted[c.peer].secret,trusted:true});if(invite&&Date.now()<inviteUntil)candidates.push({secret:invite,trusted:false});
      let match;for(const v of candidates)if(d.mac===await proof(v.secret,c.peer,id,remoteNonce,nonce)){match=v;break}
      if(!match)return fail('Eşleştirme kodu geçersiz veya süresi dolmuş');
      shared=match.secret;stage='approval';let approval=match.trusted?{ok:true,remember:true}:await requestApproval(remoteName);
      if(link!==c||epoch!==handshakeEpoch)return;if(!approval.ok)return fail('Bağlantı reddedildi');
      keep=approval.remember;stage='ready';wire(c,{kind:'proof',mac:await proof(shared,id,c.peer,nonce,remoteNonce),remember:keep})
    }
  }else if(!initiator&&d.kind==='ready'&&stage==='ready'){ready()}
 }).catch(e=>{if(link===c)fail('Bağlantı hatası: '+e.message)})});
}
function invalidStats(){clearInterval(statsTimer)}
function startStats(c){invalidStats();const run=async()=>{try{const reports=await c.peerConnection.getStats();let pair;reports.forEach(r=>{if(r.type==='transport'&&r.selectedCandidatePairId)pair=reports.get(r.selectedCandidatePairId)});if(!pair)reports.forEach(r=>{if(r.type==='candidate-pair'&&r.nominated&&r.state==='succeeded')pair=r});if(link!==c||!pair)return;const local=reports.get(pair.localCandidateId),remote=reports.get(pair.remoteCandidateId);$('network').textContent=(local?.candidateType==='relay'||remote?.candidateType==='relay'?'Şifreli aktarıcı bağlantısı':local?.candidateType==='host'&&remote?.candidateType==='host'?'Doğrudan bağlantı · yerel aday':'Doğrudan WebRTC bağlantısı')+' · DTLS'}catch{}};run();statsTimer=setInterval(run,4000)}
function pairFromHash(){if(new URLSearchParams(location.hash.slice(1)).get('request')==='1')chooseMode('direct');const p=new URLSearchParams(location.hash.slice(1)).get('pair');if(!p||!peer?.open)return false;try{const v=parsePair(p);historyReplace();if(!approved&&!pairing)connectTo(v.rid,v.secret);else notify('Önce mevcut bağlantıyı ayır')}catch(e){notify(e.message)}return true}
window.addEventListener('hashchange',pairFromHash);
function initPeer(){try{if(!window.Peer)throw Error('Bağlantı kütüphanesi yüklenemedi. İnterneti kontrol edip yenile.');const instance=peer=new Peer(id,{debug:0});peer.on('open',()=>{
  if(peer!==instance)return;clearTimeout(signalTimer);
  if(approved||pairing){renderTrusted();return}
  if(wanted&&trusted[wanted]&&!lastManual){connectTo(wanted,trusted[wanted].secret,true);return}
  status('Cihaz bağlı değil');$('network').textContent='QR ile doğrudan aktarım hazır.';renderTrusted();if(!approved&&!pairFromHash()&&auto&&autoTarget&&trusted[autoTarget]){setTimeout(()=>{if(!link&&!lastManual&&auto&&peer?.open&&trusted[autoTarget])connectTo(autoTarget,trusted[autoTarget].secret,true)},id<autoTarget?400:1800)}});
 peer.on('connection',c=>{try{if(peer!==instance||c.metadata?.v!==2){c.close();notify('Diğer cihazda güncel B90 sürümünü aç');return}if(approved&&link?.peer===c.peer&&trusted[c.peer]&&(stale(link)||(!busy&&!link.b90Incoming)||Date.now()-link.lastRx>10000))disconnect(false);
 if(link&&!approved&&linkInitiator&&link.peer===c.peer&&id>c.peer){const old=link;link=null;pairing=false;handshakeEpoch++;try{old.close()}catch{}}attach(c,false)}catch(e){notify(e.message)}});
 peer.on('disconnected',()=>{if(peer!==instance)return;if(!approved)status('Bağlantı servisi kesildi','bad');setTimeout(()=>{if(peer===instance)restoreSignal()},1300)});
 peer.on('error',e=>{if(peer!==instance)return;if(e.type==='unavailable-id'&&peerRecovery<2){peerRecovery++;try{peer.destroy()}catch{};id='b90-'+random(12);try{sessionStorage.setItem('b90-tab-id',id)}catch{};setTimeout(initPeer,300);return}if(e.type==='unavailable-id'){status('Doğrudan bağlantı kullanılamıyor','bad');return}if(e.type==='peer-unavailable'){if(approved)return;if(link&&!approved)disconnect(false);status('Diğer cihaz çevrimdışı','bad');$('network').textContent='Diğer cihazı aç veya paylaşım bağlantısını kullan.';scheduleRetry();return}notify('Bağlantı servisi: '+(e.message||e));if(!approved)status('Bağlantı servisi hatası','bad')})
 }catch(e){status(e.message,'bad')}}
function historyReplace(){window.history.replaceState(null,'',location.pathname+location.search)}
// Do not let a stuck RTC queue spin forever. Count only actual drain as progress.
async function waitForDrain(c,limit){
 const dc=c.dataChannel;if(!dc||dc.bufferedAmount<=limit)return;
 let last=dc.bufferedAmount,stamp=performance.now();
 while(dc.bufferedAmount>limit){
  if(!approved||paused||c!==link||!c.open)throw Error('Bağlantı kesildi/duraklatıldı');
  if(dc.bufferedAmount<last){stamp=performance.now();last=dc.bufferedAmount}
  if(waitingForPage(c))stamp=performance.now();
  if(performance.now()-stamp>15000)throw Error('Bağlantı ilerlemiyor. İki cihazda da aktarım ekranını açık tut');
  await sleep(16)
 }
}
// Keep the screen awake only while bytes are moving, including on the receiver.
let awake,requesting=false,awakeTimer,activeUntil=0;
function keepScreen(){
 if(!navigator.wakeLock)return;
 activeUntil=Date.now()+25000;clearTimeout(awakeTimer);
 awakeTimer=setTimeout(releaseScreen,25000);
 if(awake||requesting||document.hidden)return;
 requesting=true;navigator.wakeLock.request('screen').then(lock=>{
  if(Date.now()>=activeUntil){lock.release().catch(()=>{});return}
  awake=lock;lock.addEventListener('release',()=>{if(awake===lock)awake=null})
 }).catch(()=>{}).finally(()=>{requesting=false})
}
function releaseScreen(){clearTimeout(awakeTimer);activeUntil=0;awake?.release().catch(()=>{});awake=null}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()<activeUntil)keepScreen()});
function rpc(c,kind,payload){return new Promise((resolve,reject)=>{const req=random(8);const p={resolve,reject,kind};
 const started=Date.now();
 const expire=()=>{
  if(!pending.has(req))return;
  if(waitingForPage(c)&&Date.now()-started<320000){p.timer=setTimeout(expire,1500);return}
  pending.delete(req);reject(Object.assign(Error('Alıcı yanıt vermedi. İki cihazda da aktarım ekranını açık tut'),{timeout:true}))
 };
 p.arm=()=>{clearTimeout(p.timer);p.timer=setTimeout(expire,kind==='batch'?20000:15000)};
 p.arm();pending.set(req,p);try{wire(c,{kind,req,...payload})}catch(e){clearTimeout(p.timer);pending.delete(req);reject(e)}})}
// Retain only the last small verified file for the immediate Download gesture.
// Persist every block as usual. Resumed, large and repeated files use the archive.
let quickFile=null;
function fileKey(peerId,fid){return peerId+':'+fid}
function validMeta(m){return m&&typeof m.fid==='string'&&/^[a-f0-9]{64}$/.test(m.fid)&&Number.isSafeInteger(m.size)&&m.size>=0&&m.size<=MAX_FILE}
async function handleData(c,d){
 if(d.kind==='reply'){const p=pending.get(d.req);if(!p)return;clearTimeout(p.timer);pending.delete(d.req);if(d.ok)p.resolve(d.value);else p.reject(Error(d.error||'Alıcı hata verdi'));return}
 if(typeof d.req!=='string'||!/^[a-f0-9]{16}$/.test(d.req))return;
 const answer=(ok,value,error)=>wire(c,{kind:'reply',req:d.req,ok,value,error});
 try{

  if(d.kind==='prepare'){
   if(!validMeta(d.meta))throw Error('Geçersiz dosya veya 8 GB sınırı aşıldı');const m=d.meta,key=fileKey(c.peer,m.fid);
   let rec,readError;try{rec=await readRecord(key)}catch(e){readError=e}if(rec?.deleted)throw Error('Bu dosya alıcının çöp kutusunda. Önce geri yükle veya kalıcı olarak sil.');if(rec&&(rec.size!==m.size||(rec.originalName||rec.name)!==cleanName(m.name)||(rec.originalFolder||rec.folder)!==cleanName(m.folder,60)))throw Error('Dosya bilgisi uyuşmuyor');
   if(!rec?.finished&&m.size>MEMORY_CAP)await checkSpace(m.size-(rec?.offset||0));
   if(!rec){rec={key,fid:m.fid,name:cleanName(m.name),type:String(m.type||'').slice(0,100),size:m.size,folder:cleanName(m.folder,60),offset:0,finished:false,updated:Date.now(),device:connectedName};if(readError)await inMemory(rec,readError);else await saveRecord(rec)}
   quickFile=null;
   c.quickParts=!rec.offset&&!rec.finished&&rec.size<=16*1024**2?[]:null;
   c.b90Incoming=rec;keepScreen();setInfo(rec.name+' alınıyor');if(!busy)progress(rec.offset,rec.size,true);answer(true,{offset:rec.offset,finished:rec.finished})
  }else if(d.kind==='block'||d.kind==='batch'){
   const fast=d.kind==='batch';if(fast&&!c.b90Fast)throw Error('Desteklenmeyen aktarım modu');const max=fast?FAST_BLOCK:BLOCK;const data=await fromWire(d,max);if(!/^[a-f0-9]{64}$/.test(d.fid)||!Number.isSafeInteger(d.offset)||data.byteLength<1||data.byteLength>max)throw Error('Geçersiz veri parçası');
   const key=fileKey(c.peer,d.fid),rec=c.b90Incoming?.key===key?c.b90Incoming:await readRecord(key);if(!rec||rec.finished||d.offset!==rec.offset||d.offset+data.byteLength>rec.size)throw Error('Parça sırası uyuşmuyor');
   if(await digest(data)!==d.hash)throw Error('Parça doğrulanamadı');await saveBlock(rec,d.offset,data);
   if(c.quickParts&&c.b90Incoming===rec){
    if(c.quickParts.length<128)c.quickParts.push(data);else c.quickParts=null
   }
   const offset=d.offset+data.byteLength;rec.offset=offset;c.b90Incoming=rec;keepScreen();if(!busy)progress(offset,rec.size);answer(true,{offset})
  }else if(d.kind==='finish'){
   const key=fileKey(c.peer,d.fid),rec=c.b90Incoming?.key===key?c.b90Incoming:await readRecord(key);if(!rec||rec.offset!==rec.size)throw Error('Dosya eksik');
   if(!rec.finished){rec.finished=true;rec.updated=Date.now();await saveRecord(rec);log('in',rec.name,rec.size,rec.folder,rec.device)}
   if(c.quickParts&&c.b90Incoming===rec&&link===c){
    const blob=new Blob(c.quickParts,{type:rec.type||'application/octet-stream'});
    if(blob.size===rec.size)quickFile={key:rec.key,blob}
   }
   c.quickParts=null;c.b90Incoming=null;answer(true,{finished:true});if(!busy)releaseScreen();if(!busy){showCompletion(rec.name,rec.temporary?'Geçici · Kapatmadan indir':fmt(rec.size)+' · İndirmeye hazır',()=>download(rec),'Dosyayı indir',()=>page('library'));setInfo(rec.name+(rec.temporary?' geçici olarak alındı. Sayfayı kapatmadan indir.':' alındı ve kaydedildi'));progress(rec.size,rec.size,false,true)}void refreshLibrary()
  }else throw Error('Bilinmeyen aktarım komutu')
 }catch(e){try{answer(false,null,e.name==='QuotaExceededError'?'Alıcı depolama kotası dolu':e.message)}catch{}}
}
function renderQueue(){selectedUrls.forEach(URL.revokeObjectURL);selectedUrls=[];$('preview').replaceChildren();const total=queue.reduce((s,x)=>s+x.size,0);$('selection').textContent=queue.length?queue.length+' dosya · '+fmt(total):'Dosya seçilmedi';for(const f of queue.slice(0,16)){const tile=element('div','preview-tile');if(f.type.startsWith('image/')&&!/\.hei[cf]$/i.test(f.name)){const img=element('img');img.alt=f.name;img.src=URL.createObjectURL(f);selectedUrls.push(img.src);img.onerror=()=>img.replaceWith(element('span','',f.name));tile.append(img)}else{const item=element('div','preview-file');item.append(window.uiIcon(fileKind(f)[0]),element('span','',f.name));item.title=f.name;tile.append(item)}const remove=btn('×','',()=>{if(!busy){queue=queue.filter(x=>x!==f);renderQueue()}});remove.setAttribute('aria-label',f.name+' kaldır');tile.append(remove);$('preview').append(tile)}if(queue.length>16)$('preview').append(element('div','preview-tile','+'+(queue.length-16)));refresh()}
function addFiles(files){if(busy)return;let list=[...files];const known=new Set(queue.map(f=>(f.b90Folder||'')+'|'+f.name+'|'+f.size+'|'+f.lastModified));for(const f of list){const k=(f.b90Folder||'')+'|'+f.name+'|'+f.size+'|'+f.lastModified;if(!known.has(k)){queue.push(f);known.add(k)}}paused=false;renderQueue()}
function folderOf(f){if(f.b90Folder)return f.b90Folder;return $('folder').value==='auto'?((f.type||'').startsWith('image/')||/\.(heic|heif|jpe?g|png|webp)$/i.test(f.name)?'Fotoğraflar':(f.type||'').startsWith('video/')?'Videolar':/\.(pdf|docx?|xlsx?|pptx?|txt)$/i.test(f.name)?'Belgeler':'Diğer'):$('folder').value}
let heicPromise;
function loadHeic(){if(window.heic2any)return Promise.resolve(window.heic2any);if(!heicPromise)heicPromise=new Promise((r,j)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js';s.integrity='sha384-OTofQ0MEeiSgh62havBcemCIK0gqj809wX6UA0uPISNMRnR6NZyCdGzX3SbLrgwL';s.crossOrigin='anonymous';s.onload=()=>r(window.heic2any);s.onerror=()=>{heicPromise=null;j(Error('HEIC dönüştürücü yüklenemedi'))};document.head.append(s)});return heicPromise}
const converted=new WeakMap();
async function convertIfNeeded(f){if(!$('convert').checked||!(/\.hei[cf]$/i.test(f.name)||/^image\/hei[cf]/i.test(f.type)))return f;if(converted.has(f))return converted.get(f);setInfo(f.name+' JPG formatına dönüştürülüyor…');const heic=await loadHeic(),output=await heic({blob:f,toType:'image/jpeg',quality:.94});const blob=Array.isArray(output)?output[0]:output;if(!blob?.size)throw Error('HEIC dönüştürülemedi');const resultFile=new File([blob],f.name.replace(/\.[^.]+$/,'.jpg'),{type:'image/jpeg',lastModified:f.lastModified});converted.set(f,resultFile);return resultFile}
const fingerprintCache=new WeakMap();
async function fingerprint(f,folder){let saved=fingerprintCache.get(f);if(!saved){const hashes=[];for(let p=0;p<f.size;p+=4*BLOCK){if(paused)throw Error('Aktarım duraklatıldı');
 const tasks=[];for(let start=p;start<Math.min(p+4*BLOCK,f.size);start+=BLOCK)tasks.push(f.slice(start,start+BLOCK).arrayBuffer().then(digest));
 hashes.push(...await Promise.all(tasks));if(p%(32*BLOCK)===0)setInfo(f.name+' · Dosya kimliği doğrulanıyor '+Math.round(100*p/Math.max(1,f.size))+'%')}saved=await digest(encoder.encode(hashes.join('')));fingerprintCache.set(f,saved)}return digest(encoder.encode(JSON.stringify([f.name,f.size,f.lastModified,folder,saved])))}
async function sendFast(c,f,fid,offset,onAck){
 // Two MiB of binary data in flight, with smaller initial acknowledgements on mobile.
 const binary=c.b90Binary,block=binary?BLOCK/2:FAST_BLOCK;
 const slow=navigator.connection?.saveData||['slow-2g','2g','3g'].includes(navigator.connection?.effectiveType);
 const windowSize=slow?(binary?2:1):(binary?8:FAST_WINDOW);
 let planned=offset,acked=offset;const pool=[];const interrupted=()=>paused||!approved||link!==c;
 async function waitFirst(){const task=pool.shift(),result=await task.promise;if(!result.ok)throw result.error;if(result.value?.offset!==task.end)throw Error('Aktarım parçası onaylanmadı');acked=task.end;
  // A slow but advancing connection should not time out queued blocks.
  for(const p of pending.values())if(p.kind==='batch')p.arm();
  keepScreen();onAck(task.end-task.start)}
 try{
  while(planned<f.size||pool.length){
   while(planned<f.size&&pool.length<windowSize&&!interrupted()){
    await waitForDrain(c,binary?1536*1024:4*1024**2);
    if(interrupted())break;
    const start=planned,data=await f.slice(start,start+block).arrayBuffer(),hash=await digest(data);
    if(interrupted())break;
    planned=start+data.byteLength;
    // Acknowledgements represent verified and committed receiver bytes.
    const promise=rpc(c,'batch',{fid,offset:start,...(binary?{data}:{data64:toWire64(data)}),hash}).then(value=>({ok:true,value}),error=>({ok:false,error}));
    pool.push({start,end:planned,promise})
   }
   if(pool.length)await waitFirst();else if(interrupted())break;
  }
  if(interrupted()||acked!==f.size)throw Error('Aktarım duraklatıldı veya bağlantı kesildi');
 }finally{await Promise.all(pool.map(x=>x.promise))}
}
async function sendAll(){if(busy||!approved||!queue.length)return;busy=true;paused=false;keepScreen();retryDirect=null;refresh();const c=link;let completed=0;let remaining=[...queue];try{
 let total=remaining.reduce((sum,f)=>sum+f.size,0),done=0;progress(0,total,true);const count=remaining.length;
 for(const raw of [...remaining]){if(paused)throw Error('Aktarım duraklatıldı');if(raw.size>MAX_FILE)throw Error(raw.name+' 8 GB sınırını aşıyor');const f=await convertIfNeeded(raw),folder=folderOf(raw);total+=f.size-raw.size;keepScreen();
  if(paused||!approved||link!==c)throw Error('Aktarım duraklatıldı veya bağlantı kesildi');
  const fid=await fingerprint(f,folder);setInfo(f.name+' · '+(completed+1)+'/'+count);
  let response=await rpc(c,'prepare',{meta:{fid,name:f.name,type:f.type,size:f.size,folder}});
  let offset=response?.offset;if(!Number.isSafeInteger(offset)||offset<0||offset>f.size||(response.finished&&offset!==f.size))throw Error('Alıcı geçersiz konum döndürdü');done+=offset;transferBase+=offset;previousBytes+=offset;progress(done,total);
  if(!response.finished){
   if(c.b90Fast&&c.b90FastSend!==false){
     let acknowledged=offset;
     try{await sendFast(c,f,fid,offset,n=>{acknowledged+=n;done+=n;progress(done,total)});offset=acknowledged}
     catch(e){
       if(paused||!approved||link!==c)throw e;
       const binaryRetry=c.b90Binary;c.b90Binary=false;c.b90FastSend=binaryRetry;
       setInfo('Uyumlu aktarım yoluna geçiliyor…');
       const resume=await rpc(c,'prepare',{meta:{fid,name:f.name,type:f.type,size:f.size,folder}});
       if(!Number.isSafeInteger(resume?.offset)||resume.offset<acknowledged||resume.offset>f.size)throw e;
       done+=resume.offset-acknowledged;offset=resume.offset;progress(done,total);
       if(binaryRetry&&offset<f.size){await sendFast(c,f,fid,offset,n=>{offset+=n;done+=n;progress(done,total)})}
     }
   }
   while(offset<f.size){if(paused||!approved||link!==c)throw Error('Aktarım duraklatıldı veya bağlantı kesildi');await waitForDrain(c,2*1024**2);
    const data=await f.slice(offset,offset+(c.b90Base64?WIRE_BLOCK:BLOCK)).arrayBuffer(),hash=await digest(data),ans=await rpc(c,'block',{fid,offset,...(c.b90Base64?{data64:toWire64(data)}:{data}),hash});
    if(ans?.offset!==offset+data.byteLength)throw Error('Aktarım parçası onaylanmadı');offset=ans.offset;done+=data.byteLength;progress(done,total)
   }
   await rpc(c,'finish',{fid});
  }else await rpc(c,'finish',{fid});
  window.countEvent?.('direct',f.size);completed++;remaining=remaining.filter(x=>x!==raw);queue=remaining.slice();log('out',f.name,f.size,folder,connectedName);$('selection').textContent=completed+' / '+count+' dosya gönderildi';
 }
 paused=false;progress(total,total,false,true);setInfo(completed+' dosya başarıyla gönderildi');notify('Aktarım tamamlandı');
 }catch(e){if(!paused&&!lastManual&&((trusted[c.peer]&&(!c.open||link!==c))||((document.hidden||c.hiddenAt||waitingForPage(c)||!navigator.onLine)&&e.timeout))){
    retryDirect={id:c.peer,connection:c,trust:trusted[c.peer]?.secret,files:[...queue],folder:$('folder').value,convert:$('convert').checked};
    setTimeout(()=>resumeDirect(link),500)
   }paused=true;setInfo('Durdu: '+e.message+'. Kaldığın yerden devam edebilirsin.');notify(e.message)}finally{busy=false;releaseScreen();renderQueue()}}
async function refreshLibrary(){try{receivedRecords=(await records()).filter(r=>r.finished).sort((a,b)=>b.updated-a.updated);$('countBadge').textContent=receivedRecords.filter(r=>!r.deleted).length;if(!packing)$('zip').disabled=!receivedRecords.length;const v=$('filter').value;$('filter').replaceChildren(new Option('Tümü',''));for(const f of [...new Set([...lsget('folders',[]),...receivedRecords.map(r=>r.folder)])].sort())$('filter').append(new Option(f,f));$('filter').value=[...$('filter').options].some(o=>o.value===v)?v:'';$('libraryInfo').textContent=receivedRecords.filter(r=>!r.deleted).length+' dosya · '+fmt(receivedRecords.filter(r=>!r.deleted).reduce((s,r)=>s+r.size,0));if(!$('page-library').hidden)await renderLibrary()}catch(e){notify('Arşiv açılamadı: '+e.message)}}
let libraryRender=0,packing=false;
const picked=new Set(),visibleFiles=()=>window.orderLibrary(receivedRecords.filter(r=>(!$('filter').value||r.folder===$('filter').value)&&r.name.toLocaleLowerCase('tr').includes($('searchFiles').value.trim().toLocaleLowerCase('tr'))));
let deletingSelection=false;
$('deletePicked').onclick=async()=>{
 if(packing||deletingSelection)return;
 const list=visibleFiles().filter(r=>picked.has(r.key)),bin=$('scope').value==='bin',n=list.length;
 const en=document.documentElement.lang==='en';
 if(!n||!confirm(en?(bin?'Permanently delete '+n+' selected files? This cannot be undone.':'Move '+n+' selected files to Trash?'):
   'Seçilen '+n+' dosya '+(bin?'kalıcı olarak silinsin mi? Bu işlem geri alınamaz.':'çöp kutusuna taşınsın mı?')))return;
 deletingSelection=true;selectionUI();$('page-library').inert=true;
 let failed=0;
 try{
  for(const r of list){
   try{
    if(bin){await removeRecord(r);covers.delete(r.key)}
    else await window.modifyFile(r,{deleted:true});
    picked.delete(r.key);
    if($('completeName').textContent===r.name)clearCompletion()
   }catch{failed++}
  }
  await refreshLibrary();
  notify(failed?(en?failed+' files could not be deleted.':failed+' dosya silinemedi.'):
   en?(bin?'Deleted permanently.':'Moved to Trash.'):(bin?'Kalıcı olarak silindi.':'Çöp kutusuna taşındı.'))
 }finally{deletingSelection=false;$('page-library').inert=false;selectionUI()}
};

// Decode only near the viewport, retaining small posters instead of full media.
const covers=new Map(),coverQueue=[];
let coverJobs=0,coverObserver;
async function poster(blob,video){
 const media=video?document.createElement('video'):new Image(),src=URL.createObjectURL(blob);
 let timer;
 try{
  if(video){
   media.muted=true;media.playsInline=true;media.preload='auto';
   await new Promise((resolve,reject)=>{
    timer=setTimeout(reject,8000);media.onerror=reject;
    media.onloadedmetadata=()=>{if(media.duration>.1)media.currentTime=Math.min(1,media.duration*.15)};
    media.onseeked=resolve;media.onloadeddata=()=>{if(!media.seeking)resolve()};media.src=src
   })
  }else{media.src=src;await media.decode()}
  const w=video?media.videoWidth:media.naturalWidth,h=video?media.videoHeight:media.naturalHeight;
  if(!w||!h)throw Error();
  const canvas=document.createElement('canvas'),scale=Math.min(1,600/Math.max(w,h));
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
  canvas.getContext('2d').drawImage(media,0,0,canvas.width,canvas.height);
  return await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.83))
 }finally{
  clearTimeout(timer);URL.revokeObjectURL(src);
  if(video){media.onerror=media.onloadedmetadata=media.onloadeddata=media.onseeked=null;media.removeAttribute('src');media.load()}
 }
}
async function fillCover({r,thumb,epoch,video}){
 if(epoch!==libraryRender)return;
 let small=covers.get(r.key);
 if(!small){
  const data=await getBlob(r);
  if(epoch!==libraryRender)return;
  try{small=await poster(data,video)}
  catch(err){
   if(!/\.hei[cf]$/i.test(r.name)&&!/^image\/hei[cf]/.test(r.type))throw err;
   const jpg=await (await loadHeic())({blob:data,toType:'image/jpeg',quality:.8});
   small=await poster(Array.isArray(jpg)?jpg[0]:jpg,false)
  }
  if(epoch!==libraryRender||!small)return;
  if(covers.size>=96)covers.delete(covers.keys().next().value);
  covers.set(r.key,small)
 }
 const img=new Image(),url=URL.createObjectURL(small);
 img.alt=r.name;img.onload=()=>{URL.revokeObjectURL(url);thumb.querySelector('.file-placeholder')?.remove();img.className='ready'};
 img.onerror=()=>{URL.revokeObjectURL(url);img.remove()};thumb.append(img);img.src=url
}
function pumpCovers(){
 while(coverJobs<2&&coverQueue.length){
  coverJobs++;fillCover(coverQueue.shift()).catch(()=>{}).finally(()=>{coverJobs--;pumpCovers()})
 }
}
function resetCovers(){
 coverObserver?.disconnect();coverQueue.length=0;
 coverObserver=new IntersectionObserver(entries=>{
  for(const item of entries)if(item.isIntersecting&&item.target.cover){
   coverObserver.unobserve(item.target);coverQueue.push(item.target.cover);delete item.target.cover
  }
  pumpCovers()
 },{rootMargin:'240px'})
}

function selectionUI(){
 const files=visibleFiles(),shown=new Set(files.map(r=>r.key));
 for(const key of picked)if(!shown.has(key))picked.delete(key);
 const n=picked.size,total=files.filter(r=>picked.has(r.key)).reduce((s,r)=>s+r.size,0);
 $('selectBar').hidden=!files.length;$('selectAll').checked=n>0&&n===files.length;$('selectAll').indeterminate=n>0&&n<files.length;
 $('resetSelection').hidden=!n;$('selectionInfo').textContent=n?n+' seçildi · '+fmt(total):files.length+' dosya';
 $('deletePicked').hidden=!n;$('deletePicked').disabled=packing||deletingSelection;
 if(n)window.iconLabel($('deletePicked'),'trash',($('scope').value==='bin'?'Kalıcı olarak sil':'Seçilenleri sil')+' ('+n+')');
 if(!packing){$('zip').disabled=!files.length||deletingSelection;window.iconLabel($('zip'),'download',n?'Seçilenleri indir ('+n+')':'Tümünü ZIP indir')}
 for(const input of $('received').querySelectorAll('.file-pick input')){input.checked=picked.has(input.value);input.closest('.file-card').classList.toggle('picked',input.checked)}
}
$('selectAll').onchange=e=>{picked.clear();if(e.target.checked)for(const r of visibleFiles())picked.add(r.key);selectionUI()};
$('resetSelection').onclick=()=>{picked.clear();selectionUI()};

function fileKind(r){return r.type?.startsWith('image/')||/\.(heic|heif|jpg|jpeg|png|webp|gif)$/i.test(r.name)?['image','Fotoğraf']:r.type?.startsWith('video/')||/\.(mp4|mov|mkv|webm)$/i.test(r.name)?['video','Video']:r.type?.startsWith('audio/')?['audio','Ses']:r.type==='application/pdf'?['pdf','PDF']:/\.(zip|rar|7z|tar|gz)$/i.test(r.name)?['archive','Arşiv']:['file','Dosya']}
function iconButton(label,icon,cl,fn){const b=btn(label,cl,fn);window.iconLabel(b,icon,label);b.setAttribute('aria-label',label);b.title=label;return b}
async function renderLibrary(){const epoch=++libraryRender;resetCovers();$('received').replaceChildren();const list=visibleFiles();$('filesEmpty').hidden=list.length>0;selectionUI();
 for(const r of list){if(epoch!==libraryRender)return;
  const [icon,kind]=fileKind(r),card=element('article','file-card'),thumb=element('div','file-thumb'),placeholder=element('div','file-placeholder');
  thumb.dataset.kind=icon;thumb.onclick=()=>viewRecord(r);placeholder.append(window.uiIcon(icon),element('span','',kind));thumb.append(placeholder);
  const tag=element('span','file-type-tag',r.name.includes('.')?r.name.split('.').pop().slice(0,8).toUpperCase():kind);thumb.append(tag);
  const title=element('strong','file-name',r.name);title.title=r.name;const details=element('div','file-details');details.append(title,element('small','file-meta',(r.temporary?'Geçici':r.folder)+' · '+fmt(r.size)));
  const controls=element('div','file-actions');const open=iconButton('Aç',icon,'file-tool',()=>viewRecord(r)),del=iconButton('Sil','trash','file-tool file-delete',async()=>{if(!r.deleted||confirm(r.name+' kalıcı olarak silinsin mi?')){try{if(r.deleted)await removeRecord(r);else await window.modifyFile(r,{deleted:true});if($('completeName').textContent===r.name)clearCompletion();await refreshLibrary()}catch(e){notify(e.message)}}});
  controls.append(iconButton('İndir','download','file-download',()=>download(r)),open,del);const select=element('label','file-pick'),check=element('input');check.type='checkbox';check.value=r.key;check.setAttribute('aria-label',r.name+' seç');check.checked=picked.has(r.key);card.classList.toggle('picked',check.checked);check.onchange=()=>{if(check.checked)picked.add(r.key);else picked.delete(r.key);selectionUI()};select.append(check);card.append(select,details,thumb,controls);window.fileTools(card,r);$('received').append(card);
  thumb.tabIndex=0;thumb.setAttribute('role','button');thumb.setAttribute('aria-label',r.name);
  thumb.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();thumb.click()}};
  if((icon==='image'&&r.size<=64*1024**2)||(icon==='video'&&r.size<=500*1024**2)){
   thumb.cover={r,thumb,epoch,video:icon==='video'};coverObserver.observe(thumb)
  }
 }
}
let viewerUrl,currentRecord;
function closeView(){window.stopArchive?.();if(viewerUrl){URL.revokeObjectURL(viewerUrl);viewerUrl=null}$('viewerMedia').replaceChildren();if($('viewer').open)$('viewer').close()}
async function viewRecord(r){try{
 if(/\.zip$/i.test(r.name)||r.type==='application/zip'){closeView();currentRecord=r;await window.openArchive(r);return}
 if(r.size>500*1024**2){notify('Büyük video/dosya: ön izleme yerine indir.');return}closeView();currentRecord=r;let b=await getBlob(r);if(/\.hei[cf]$/i.test(r.name)||/^image\/hei[cf]/i.test(r.type)){notify('HEIC ön izlemesi hazırlanıyor');let v=await (await loadHeic())({blob:b,toType:'image/jpeg'});b=Array.isArray(v)?v[0]:v}viewerUrl=URL.createObjectURL(b);let media;if(b.type==='application/pdf'||/\.pdf$/i.test(r.name)){
  media=element('object');media.type='application/pdf';media.title=r.name;media.textContent='PDF ön izleme desteklenmiyor. İndirerek açabilirsin.';URL.revokeObjectURL(viewerUrl);viewerUrl=URL.createObjectURL(new Blob([b],{type:'application/pdf'}));media.data=viewerUrl
 }else if(b.type.startsWith('audio/')||/\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(r.name)){media=element('audio');media.controls=true;media.src=viewerUrl}
 else if(fileKind(r)[0]==='image'){media=element('img');media.alt=r.name;media.src=viewerUrl}else if(fileKind(r)[0]==='video'){media=element('video');media.controls=true;media.playsInline=true;media.src=viewerUrl}else if(r.name.endsWith('.txt')&&r.size<300000){media=element('div');const text=await b.text();media.append(element('pre','',text),btn('Kopyala','secondary',()=>copy(text)))}else{media=element('p','','Bu dosya türü ön izlenemiyor. İndirerek açabilirsin.')}$('viewerName').textContent=r.name;$('viewerMedia').append(media);$('viewer').showModal()}catch(e){notify('Ön izleme başarısız: '+e.message)}}
function saveBlob(blob,name){const a=element('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),120000)}
async function download(r){try{
 if(quickFile?.key===r.key&&quickFile.blob.size===r.size){saveBlob(quickFile.blob,r.name);return}
 if(r.size>=100*1024**2&&window.showSaveFilePicker){
  let stream;
  try{
   const file=await showSaveFilePicker({suggestedName:cleanName(r.name)});
   stream=await file.createWritable();const d=await db();let pos=0;
   while(pos<r.size){
    const parts=await result(d.transaction('blocks').objectStore('blocks').getAll(IDBKeyRange.bound([r.key,pos],[r.key,r.size]),8));
    if(!parts.length)throw Error('Dosya eksik');
    for(const p of parts){
     if(p.offset!==pos)throw Error('Dosya eksik');
     await stream.write(p.data);pos+=p.data.size??p.data.byteLength
    }
   }
   if(pos!==r.size)throw Error('Dosya boyutu uyuşmuyor');
   await stream.close();notify('Dosya kaydedildi');return
  }catch(e){if(stream){await stream.abort().catch(()=>{});throw e}if(e.name==='AbortError')return}
 }
 saveBlob(await getBlob(r),r.name)}catch(e){notify(e.message)}}
async function downloadZip(){
 if(packing)return;
 const list=visibleFiles().filter(r=>!picked.size||picked.has(r.key));
 if(!list.length)return;
 if(picked.size===1)return download(list[0]);
 if(list.length>65535||list.reduce((s,r)=>s+r.size,0)>MAX_ZIP){notify('ZIP için 2 GB sınırı. Daha az dosya seç.');return}
 packing=true;$('zip').disabled=true;selectionUI();
 try{
  const files=[],names=new Set();
  for(const r of list){
   const folder=cleanName(r.folder),base=cleanName(r.name);let name=base,i=1;
   while(names.has(folder+'/'+name))name=(i++)+'-'+base;
   names.add(folder+'/'+name);
   files.push({name:folder+'/'+name,blob:await getBlob(r)});
   $('zip').textContent='Hazırlanıyor '+files.length+' / '+list.length
  }
  saveBlob(await storedZip(files),'B90-Transfer-'+new Date().toISOString().slice(0,10)+'.zip');notify('ZIP hazır')
 }catch(e){notify('ZIP oluşturulamadı. '+e.message)}finally{packing=false;selectionUI()}
}
$('theme').onclick=()=>setTheme(theme==='dark'?'light':'dark');document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>page(b.dataset.page));$('receive').onclick=makeInvite;$('copyLink').onclick=()=>copy(inviteLink()).catch(e=>notify(e.message));$('copyCode').onclick=()=>copy(id+'~'+invite).catch(e=>notify(e.message));$('connect').onclick=()=>{const value=$('code').value.trim();if(!value){notify('Önce paylaşım bağlantısını yapıştır.');return}if(window.isShareInput?.(value)){window.openShare(value);return}try{const v=parsePair(value);connectTo(v.rid,v.secret)}catch(e){notify(e.message)}};$('disconnect').onclick=()=>disconnect(true);$('files').onchange=()=>{addFiles($('files').files);$('files').value=''};$('clearQueue').onclick=()=>{retryDirect=null;queue=[];paused=false;renderQueue()};$('drop').ondragover=e=>e.preventDefault();$('drop').ondrop=e=>{e.preventDefault();addFiles(e.dataTransfer.files)};$('send').onclick=()=>{if(transferMode==='direct'&&approved)sendAll();else if(transferMode==='link'&&window.uploadShare)window.uploadShare();else notify('Paylaşım kütüphanesi yüklenmedi. Sayfayı yenile.')};$('pause').onclick=()=>{retryDirect=null;paused=true;setInfo('Mevcut parçalar tamamlanınca duraklatılıyor…')};$('filter').onchange=()=>{picked.clear();renderLibrary()};$('zip').onclick=downloadZip;$('closeViewer').onclick=closeView;$('viewer').onclose=()=>{if(!$('viewer').open)closeView()};$('deviceName').value=name;$('saveName').onclick=()=>{name=cleanName($('deviceName').value.trim()||defaultName,40);$('deviceName').value=name;lsset('name',name);notify('Cihaz adı kaydedildi')};$('autoConnect').checked=auto;$('autoConnect').onchange=()=>{auto=$('autoConnect').checked;lsset('auto',auto);if(auto){lastManual=false;scheduleRetry()}else clearTimeout(retryTimer)};$('clearHistory').onclick=()=>{if(confirm('Aktarım geçmişi silinsin mi? Dosyalar kalacak.')){history=[];lsset('history',history);renderHistory()}};$('persist').onclick=async()=>{try{notify(await navigator.storage?.persist?.()?'Kalıcı depolama izni verildi':'Tarayıcı kalıcı depolamaya izin vermedi')}catch(e){notify(e.message)}};$('clearPartial').onclick=async()=>{if(approved||busy){notify('Önce bağlantıyı kapat');return}if(confirm('Yarım kalan dosyalar silinsin mi?')){try{for(const r of await records())if(!r.finished)await removeRecord(r);await storageInfo();notify('Yarım kalan dosyalar silindi')}catch(e){notify(e.message)}}};window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('install').hidden=false});$('install').onclick=async()=>{if(installEvent){await installEvent.prompt();installEvent=null;$('install').hidden=true}};
function chooseMode(mode){transferMode=mode;for(const b of document.querySelectorAll('[data-mode]')){b.classList.toggle('selected',b.dataset.mode===mode);b.setAttribute('aria-pressed',String(b.dataset.mode===mode))}refresh()}
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{if(!busy)chooseMode(b.dataset.mode)};
setTheme(theme);renderQueue();renderHistory();renderTrusted();db().then(async()=>{storageOK=true;refresh();await refreshLibrary()}).catch(e=>notify('Yerel arşiv açılamadı. Dosyaları doğrudan indirebilirsin.'));initPeer();
if('serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
