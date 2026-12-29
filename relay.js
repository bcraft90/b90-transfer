'use strict';
// Public share flow. The server only receives encrypted bytes and expiring capabilities.
const RELAY_MIB=1024*1024, GUEST_LIMIT=500*RELAY_MIB, MEMBER_LIMIT=750*RELAY_MIB, RELAY_MAX=MEMBER_LIMIT, RELAY_CHUNK=4*RELAY_MIB, LEGACY_RELAY_CHUNK=3*RELAY_MIB;
const parallelism=lanes;
function shareLimit(){return window.b90Account?MEMBER_LIMIT:GUEST_LIMIT}
let relayShare=null, relayReceive=null, relayArchive=null, relayBusy=false, relayReady=false, relayDraft=null;
const relayDecoder=new TextDecoder();
const hexToBytes=h=>Uint8Array.from(h.match(/.{2}/g)||[],x=>parseInt(x,16));
const relayEndpoint=(action,index)=>'/api/relay?action='+action+(index===undefined?'':'&i='+index);
function relayError(error){return error?.message||'Aktarım tamamlanamadı'}
async function relayFetch(action,{method='GET',token,index,body,raw=false}={}){
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),45000);
 try{
  const headers={};if(token)headers.Authorization='Bearer '+token;
  if(body instanceof ArrayBuffer||ArrayBuffer.isView(body))headers['Content-Type']='application/octet-stream';else if(body!==undefined){headers['Content-Type']='application/json';body=JSON.stringify(body)}
  const response=await fetch(relayEndpoint(action,index),{method,headers,body,cache:'no-store',signal:abort.signal});
  if(!response.ok){const result=await response.json().catch(()=>({}));throw Object.assign(Error(result.error||('Aktarım servisi hata verdi ('+response.status+')')),{status:response.status})}
  if(raw)return response.arrayBuffer();return response.json();
 }catch(e){if(e.name==='AbortError')throw Error('Sunucu yanıtı zaman aşımına uğradı');throw e}finally{clearTimeout(timer)}
}
async function relayKey(secret){return crypto.subtle.importKey('raw',hexToBytes(secret),{name:'AES-GCM'},false,['encrypt','decrypt'])}
function relayAAD(id,i){return encoder.encode('B90-share-v1|'+id+'|'+i)}
async function seal(key,id,i,data){const iv=crypto.getRandomValues(new Uint8Array(12)),c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:relayAAD(id,i)},key,data));const out=new Uint8Array(12+c.length);out.set(iv);out.set(c,12);return out.buffer}
async function unseal(key,id,i,data){const b=new Uint8Array(data);if(b.length<28)throw Error('Geçersiz şifreli dosya');try{return await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12),additionalData:relayAAD(id,i)},key,b.slice(12))}catch{throw Error('Bağlantı anahtarı hatalı veya veri bozulmuş')}}
function relayUrl(r){return location.origin+location.pathname+'#share='+encodeURIComponent(r.read+'~'+r.secret)}
function toShare(s){
 let candidate=String(s||'').trim();
 if(/^https?:\/\//i.test(candidate)){const u=new URL(candidate);if(u.origin!==location.origin)throw Error('Bu uygulamanın paylaşım bağlantısını kullanın');candidate=new URLSearchParams(u.hash.slice(1)).get('share')||''}
 else if(candidate.startsWith('#'))candidate=new URLSearchParams(candidate.slice(1)).get('share')||'';
 const [token,secret,...rest]=candidate.split('~');if(rest.length||!(/^[a-f0-9]{64}$/.test(secret||''))||!(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token||'')))throw Error('Geçersiz paylaşım bağlantısı');
 let info;try{const t=token.split('.')[0],decoded=atob(t.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(t.length/4)*4,'='));info=JSON.parse(decoded)}catch{throw Error('Geçersiz paylaşım bağlantısı')}
 if(info.mode!=='r'||!(/^[a-f0-9]{32}$/.test(info.id))||!Number.isSafeInteger(info.size)||info.size<0||info.size>RELAY_MAX||!Number.isFinite(info.exp)||Date.now()>info.exp)throw Error('Bağlantı geçersiz veya süresi dolmuş.');
 return {once:info.once,locked:info.locked,track:info.track,read:token,secret,id:info.id,size:info.size,expires:info.exp,chunk:info.v===4?RELAY_CHUNK:LEGACY_RELAY_CHUNK}
}
function isShareInput(s){try{if(/^https?:\/\//i.test(s.trim()))return !!new URLSearchParams(new URL(s.trim()).hash.slice(1)).get('share');return s.trim().startsWith('#share=')||/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+~[a-f0-9]{64}$/.test(s.trim())}catch{return false}}
function displayShare(r){
 relayShare=r;$('shareResult').hidden=false;$('shareQr').replaceChildren();
 try{new QRCode($('shareQr'),{text:relayUrl(r),width:256,height:256,correctLevel:QRCode.CorrectLevel.L})}catch{$('shareQr').append(element('p','hint','QR oluşturulamadı. Bağlantıyı kopyalayabilirsin.'))}
 $('shareExpiry').textContent='Son kullanım: '+new Date(r.expires).toLocaleString('tr-TR');$('shareUrl').value=relayUrl(r);$('shareNative').hidden=!navigator.share;
 $('shareResult').scrollIntoView({behavior:'smooth',block:'nearest'})
}
// Direct browser-to-storage upload removes the extra server hop. A bounded, parallel
// same-origin upload remains available when the network blocks the storage endpoint.
let blobImport,preferredAccess='public',directDisabled=false,renewing=null;
try{preferredAccess=sessionStorage.getItem('b90-blob-access')==='private'?'private':'public';directDisabled=Number(sessionStorage.getItem('b90-direct-retry')||0)>Date.now()}catch{}
async function renewTokens(session,indices){if(!session.tokens||session.tokensExpire>Date.now()+120000)return;if(!renewing)renewing=relayFetch('renew',{method:'POST',token:session.upload,body:{indices}}).then(r=>{session.tokens=r.tokens;session.tokensExpire=r.tokensExpire}).catch(()=>{session.tokens=null}).finally(()=>renewing=null);await renewing}
function putViaServer(session,index,encrypted,onProgress){return new Promise((resolve,reject)=>{
 const xhr=new XMLHttpRequest();xhr.open('POST',relayEndpoint('part',index));xhr.setRequestHeader('Authorization','Bearer '+session.upload);xhr.setRequestHeader('Content-Type','application/octet-stream');xhr.timeout=120000;
 xhr.upload.onprogress=e=>onProgress(e.loaded);xhr.onload=()=>{if(xhr.status>=200&&xhr.status<300)resolve();else{let msg='Yükleme hatası ('+xhr.status+')';try{msg=JSON.parse(xhr.responseText).error||msg}catch{}reject(Object.assign(Error(msg),{status:xhr.status}))}};
 xhr.onerror=()=>reject(Error('Ağ bağlantısı kesildi'));xhr.ontimeout=()=>reject(Error('Yükleme zaman aşımına uğradı'));xhr.send(encrypted);
})}
async function putDirect(session,index,data,onProgress){
 if(!session.tokens?.[index]||directDisabled)throw Error('Doğrudan depolama hazır değil');
 const {path,token}=session.tokens[index],sdk=await (blobImport??=import('./blob-client.js?v=5.0.0'));
 const one=async access=>{const ctl=new AbortController();let timer,expire;
  const deadline=new Promise((_,reject)=>{expire=()=>{ctl.abort();reject(Error('Doğrudan bağlantı zaman aşımı'))}});
  // Upload progress may reach 100% before the storage responds. Never extend
  // the tiny capability probe; bound the actual wait even if the SDK retries.
  const wait=ms=>{clearTimeout(timer);timer=setTimeout(expire,ms)};wait(index===0?2500:12000);
  try{return await Promise.race([deadline,sdk.put(path,new Blob([data],{type:'application/octet-stream'}),{token,access,contentType:'application/octet-stream',abortSignal:ctl.signal,onUploadProgress:e=>{if(index!==0&&!ctl.signal.aborted)wait(20000);if(!ctl.signal.aborted)onProgress(e.loaded)}})])}finally{clearTimeout(timer)}};
 try{await one(preferredAccess)}catch(e){if(/access|private|public|store/i.test(e.message||'')&&!/abort|network|fetch|zaman aşımı/i.test(e.message||'')){const opposite=preferredAccess==='public'?'private':'public';await one(opposite);preferredAccess=opposite}else throw e}try{sessionStorage.setItem('b90-blob-access',preferredAccess);sessionStorage.removeItem('b90-direct-retry')}catch{}
}
async function putPart(session,i,encrypted,onProgress){
 if(session.tokens?.[i]&&!directDisabled)try{await putDirect(session,i,encrypted,onProgress);return}catch{directDisabled=true;try{sessionStorage.setItem('b90-direct-retry',String(Date.now()+5*60*1000))}catch{}onProgress(0)}
 for(let attempt=0;attempt<3;attempt++){try{await putViaServer(session,i,encrypted,onProgress);return}catch(e){if(e.status&&e.status<500&&e.status!==429||attempt===2)throw e;onProgress(0);setInfo('Bağlantı yeniden deneniyor… '+(attempt+1)+'/2');await sleep(700*(attempt+1))}}
}
function sameDraft(d){return d&&d.security===securityVersion&&d.session.expires>Date.now()+60000&&d.raw.length===queue.length&&d.raw.every((f,i)=>queue[i]===f)&&d.option===$('folder').value+'|'+$('convert').checked}
let relayRetry=null,relayEpoch=0;
function continueRelay(){
 if(document.hidden||!navigator.onLine||!relayRetry||busy||relayBusy)return;
 const task=relayRetry;relayRetry=null;task()
}
function onReturn(epoch,task){
 relayRetry=()=>{if(epoch===relayEpoch)task()};
 if(document.hidden||!navigator.onLine)setInfo('Bağlantı geri geldiğinde aktarım sürecek.');
 else setTimeout(continueRelay,500)
}
for(const event of ['online','pageshow','visibilitychange']){
 (event==='visibilitychange'?document:window).addEventListener(event,()=>setTimeout(continueRelay,400))
}
async function uploadShare(){
 if(busy||relayBusy||!queue.length)return;
 if(queue.length>100){notify('Bir paylaşımda en fazla 100 dosya seçebilirsin.');return}
 if(queue.reduce((s,f)=>s+f.size,0)>shareLimit()){notify('Paylaşım sınırı '+(shareLimit()/RELAY_MIB)+' MB. Daha büyük dosyalarda doğrudan aktarımı kullan.');return}
 const epoch=++relayEpoch;relayRetry=null;busy=relayBusy=true;paused=false;refresh();let d;
 try{
  if(!sameDraft(relayDraft)){
   if(relayDraft){relayFetch('remove',{method:'POST',token:relayDraft.session.upload}).catch(()=>{});relayDraft=null}
   const files=[];for(const raw of queue){const f=await convertIfNeeded(raw);files.push({f,raw,folder:folderOf(raw)})}
   const blob=new Blob(files.map(x=>x.f)),total=blob.size;if(total>shareLimit())throw Error('Dönüştürme sonrası paylaşım sınırı aşıldı');
   const password=$('linkPass').value;
   if(password&&password.length<8)throw Error('Bağlantı parolası en az 8 karakter olmalı.');
   const secret=random(32),session=await relayFetch('start',{method:'POST',body:{size:total,version:4,hours:Number($('duration').value),locked:!!password,once:$('once').checked}});
   if(session.chunk!==RELAY_CHUNK||!session.id||!session.upload||!session.read)throw Error('Paylaşım servisi geçersiz yanıt verdi');
   const key=await protectedKey(secret,password),manifest={v:1,size:total,files:files.map(({f,folder})=>({name:cleanName(f.name),type:String(f.type||'').slice(0,100),size:f.size,folder:cleanName(folder,60)}))};
   await addThumbnails(files,manifest);d=relayDraft={security:securityVersion,files,blob,total,secret,session,key,manifest,done:new Set(),encrypted:new Map(),raw:[...queue],option:$('folder').value+'|'+$('convert').checked}
  }else d=relayDraft;
  const {files,blob,total,secret,session,key,manifest}=d;
  const chunk=session.chunk,count=Math.ceil(total/chunk),jobIds=Array.from({length:count},(_,i)=>i+1).filter(i=>!d.done.has(i));let cursor=0,failed=null;const current=new Map();
  const sizeOf=i=>Math.min(chunk,total-(i-1)*chunk);
  let lastPaint=0;const update=(reset=false)=>{const now=performance.now();if(!reset&&now-lastPaint<100)return;lastPaint=now;const n=[...d.done].filter(i=>i>0).reduce((n,i)=>n+sizeOf(i),0)+[...current.values()].reduce((s,n)=>s+n,0);progress(Math.min(n,total),total,reset);if(n>=total&&total>0){$('progress').value=99;$('percent').textContent='99%'}setInfo('Şifreli dosyalar yükleniyor · '+fmt(Math.min(total,n))+' / '+fmt(total))};
  update(true);
  // The small encrypted manifest doubles as a real connectivity probe: don't make
  // every data chunk wait for a blocked storage endpoint.
  let manifestTask=Promise.resolve();if(!d.done.has(0)){setInfo('Yükleme yolu hazırlanıyor…');await renewTokens(session,[0,...jobIds]);let encrypted=d.encrypted.get(0);if(!encrypted){encrypted=await seal(key,session.id,0,encoder.encode(JSON.stringify(manifest)));d.encrypted.set(0,encrypted)}
   const completeManifest=()=>{d.done.add(0);d.encrypted.delete(0)};
   if(session.tokens?.[0]&&!directDisabled)try{await putDirect(session,0,encrypted,()=>{});completeManifest()}catch{directDisabled=true;try{sessionStorage.setItem('b90-direct-retry',String(Date.now()+5*60*1000))}catch{}}
   // In fallback mode send the manifest together with the data, not before it.
   if(!d.done.has(0))manifestTask=putPart(session,0,encrypted,()=>{}).then(completeManifest).catch(e=>{failed=e})
  }
  async function worker(){while(!paused&&!failed&&cursor<jobIds.length){const i=jobIds[cursor++],size=sizeOf(i);try{await renewTokens(session,jobIds.filter(x=>!d.done.has(x)));let encrypted=d.encrypted.get(i);if(!encrypted){encrypted=await seal(key,session.id,i,await blob.slice((i-1)*chunk,(i-1)*chunk+size).arrayBuffer());d.encrypted.set(i,encrypted)}await putPart(session,i,encrypted,n=>{current.set(i,Math.min(size,n));update()});current.delete(i);d.done.add(i);d.encrypted.delete(i);update()}catch(e){current.delete(i);failed=e}}}
  await Promise.all([manifestTask,...Array.from({length:Math.min(parallelism(),jobIds.length)},worker)]);
  if(failed)throw failed;if(paused)throw Error('Aktarım duraklatıldı');
  setInfo('Bağlantı hazırlanıyor…');
  await relayFetch('finish',{method:'POST',token:session.upload,body:{...(session.account?{secret}:{}),title:files.length===1?cleanName(files[0].f.name):files.length+' dosya',count:files.length}});
  displayShare({...session,secret});window.countEvent?.('share',total);$('linkPass').value='';$('once').checked=false;
  for(const {f,folder} of files)log('out',f.name,f.size,folder,'Paylaşım bağlantısı');
  relayDraft=null;queue=[];paused=false;progress(total,total,false,true);setInfo('Paylaşım bağlantısı hazır. Linki istediğin kişiye gönder.');window.refreshCloud?.();
 }catch(e){
 if((!navigator.onLine||document.hidden)&&!paused&&d)onReturn(epoch,()=>{if(paused&&relayDraft===d&&sameDraft(d)&&transferMode==='link'&&!busy)uploadShare()});
 paused=true;setInfo('Yükleme durdu: '+relayError(e)+'. Aynı dosyalarla devam edebilirsin.');notify(relayError(e))}
 finally{busy=relayBusy=false;renderQueue()}
}
function validateManifest(m,share){
 if(!m||m.v!==1||m.size!==share.size||!Array.isArray(m.files)||m.files.length<1||m.files.length>100)throw Error('Dosya listesi geçersiz');
 let offset=0;for(const f of m.files){if(!f||!Number.isSafeInteger(f.size)||f.size<0||typeof f.name!=='string'||typeof f.type!=='string')throw Error('Dosya listesi geçersiz');offset+=f.size;if(offset>share.size)throw Error('Dosya boyutu uyuşmuyor')}
 if(offset!==share.size)throw Error('Dosyalar eksik');return m
}
async function openShare(s){
 if(relayBusy||busy){notify('Önce mevcut aktarımın bitmesini bekle.');return}
 $('report5').hidden=true;clearCompletion();relayBusy=true;relayArchive=null;relayFilesForZip=null;refresh();
 $('receiveResult').hidden=false;$('receiveTitle').textContent='Bağlantı açılıyor…';$('receiveSummary').textContent='';$('receiveList').replaceChildren();$('receiveDownload').disabled=true;$('receiveDownload').textContent='İndirmeyi başlat';$('receiveInfo').textContent='Bağlantı doğrulanıyor.';
 try{
  $('reselect').hidden=true;
  const share=toShare(s),password=share.locked?await askPassword():'';
  if(share.locked&&!password)throw Error('Parola gerekli.');
  const key=await protectedKey(share.secret,password),encrypted=await relayFetch('part',{token:share.read,index:0,raw:true});
  const m=validateManifest(JSON.parse(relayDecoder.decode(await unseal(key,share.id,0,encrypted).catch(e=>{throw share.locked?Error('Parola hatalı veya bağlantı bozuk.'):e}))),share);
  relayReceive={...share,key,manifest:m,urls:null};const incoming=relayReceive;incoming.linkPromise=relayFetch('links',{token:share.read}).then(async r=>{incoming.urls=r.urls||{};if(incoming.urls[0])try{await fetchPartBytes(incoming,0,()=>{},true)}catch{incoming.cdnFailed=true}}).catch(()=>{incoming.urls={}});page('transfer');$('receiveTitle').textContent='Dosyalar hazır';$('receiveSummary').textContent=m.files.length+' dosya · '+fmt(m.size);
  renderSelection(incoming);$('report5').hidden=false;
  $('receiveDownload').disabled=false;$('receiveInfo').textContent=share.once?'Tek oturum. İndirmeye başladıktan sonra sayfayı kapatma.':'İndirmek istediğin dosyaları seç.';$('receiveResult').scrollIntoView({behavior:'smooth',block:'nearest'});
 }catch(e){relayReceive=null;$('receiveTitle').textContent='Bağlantı açılamadı';$('receiveInfo').textContent=relayError(e);notify(relayError(e))}
 finally{relayBusy=false;refresh()}
}
async function saveToArchive(meta,blob,share,i){
 if(!storageOK)return;const key='relay:'+share.id+':'+i;
 let rec=await readRecord(key);
 if(rec?.finished)return;
 if(!rec){rec={key,fid:key,name:cleanName(meta.name),type:meta.type||'application/octet-stream',size:blob.size,folder:cleanName(meta.folder||folderOf(meta),60),offset:0,finished:false,updated:Date.now(),device:'Paylaşım bağlantısı'};await saveRecord(rec)}
 for(let offset=rec.offset;offset<blob.size;offset+=RELAY_CHUNK){const b=blob.slice(offset,offset+RELAY_CHUNK);await saveBlock(rec,offset,b)}
 rec.offset=blob.size;rec.finished=true;rec.updated=Date.now();await saveRecord(rec);log('in',rec.name,rec.size,rec.folder,rec.device)
}
// Direct CDN URLs contain only encrypted bytes. The private-store fallback never
// exposes the store credential. Bound the wait for blocked CDN/CORS requests.
async function fetchPartBytes(share,i,onBytes,probe=false){
 const url=share.urls?.[i];const load=async(direct)=>{const ctl=new AbortController();let timer=setTimeout(()=>ctl.abort(),direct?(probe?2200:4500):30000);
  try{const r=await fetch(direct?url:relayEndpoint('part',i),{headers:direct?{}:{Authorization:'Bearer '+share.read},cache:direct?'default':'no-store',credentials:direct?'omit':'same-origin',signal:ctl.signal,referrerPolicy:'no-referrer'});if(!r.ok)throw Object.assign(Error('Dosya parçası alınamadı ('+r.status+')'),{status:r.status});clearTimeout(timer);timer=setTimeout(()=>ctl.abort(),60000);
   if(!r.body?.getReader)return await r.arrayBuffer();const reader=r.body.getReader(),chunks=[];let n=0;while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>share.chunk+28&&i!==0||i===0&&n>65564)throw Error('Geçersiz parça boyutu');chunks.push(value);onBytes?.(n);clearTimeout(timer);timer=setTimeout(()=>ctl.abort(),60000)}const out=new Uint8Array(n);let off=0;for(const c of chunks){out.set(c,off);off+=c.byteLength}return out.buffer
  }finally{clearTimeout(timer)}};
 if(url&&!share.cdnFailed)try{return await load(true)}catch{share.cdnFailed=true;onBytes?.(0);if(probe)throw Error('CDN erişilemiyor')}
 if(probe)return null;return load(false)
}
async function tempPart(key,i,b){const d=await db(),tx=d.transaction('blocks','readwrite'),end=complete(tx);tx.objectStore('blocks').put({key,offset:i,data:new Blob([b])});await end}
async function tempRead(key){const d=await db();return result(d.transaction('blocks').objectStore('blocks').getAll(IDBKeyRange.bound([key,0],[key,Number.MAX_SAFE_INTEGER])))}
async function tempClear(key){const d=await db(),tx=d.transaction('blocks','readwrite'),end=complete(tx);tx.objectStore('blocks').delete(IDBKeyRange.bound([key,0],[key,Number.MAX_SAFE_INTEGER]));await end}
// ZIP STORE uses Blob references, avoiding a second large in-memory copy. CRC is
// calculated in bounded 4 MiB windows, and only when an archive is requested.
const CRC_TABLE=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
async function zipCRC(blob){let crc=0xffffffff;for(let o=0;o<blob.size;o+=RELAY_CHUNK){const a=new Uint8Array(await blob.slice(o,o+RELAY_CHUNK).arrayBuffer());for(const b of a)crc=CRC_TABLE[(crc^b)&255]^(crc>>>8)}return (crc^0xffffffff)>>>0}
async function storedZip(files){const chunks=[],central=[],names=new Set();let pos=0,cd=0;for(let i=0;i<files.length;i++){const f=files[i];let name=f.name,j=2;while(names.has(name))name=j+++'-'+f.name;names.add(name);const n=encoder.encode(name),crc=await zipCRC(f.blob),local=new Uint8Array(30+n.length),l=new DataView(local.buffer),entry=new Uint8Array(46+n.length),e=new DataView(entry.buffer);l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,f.blob.size,true);l.setUint32(22,f.blob.size,true);l.setUint16(26,n.length,true);local.set(n,30);e.setUint32(0,0x02014b50,true);e.setUint16(4,20,true);e.setUint16(6,20,true);e.setUint16(8,0x800,true);e.setUint16(14,33,true);e.setUint32(16,crc,true);e.setUint32(20,f.blob.size,true);e.setUint32(24,f.blob.size,true);e.setUint16(28,n.length,true);e.setUint32(42,pos,true);entry.set(n,46);chunks.push(local,f.blob);central.push(entry);pos+=local.length+f.blob.size;cd+=entry.length;setInfo('ZIP hazırlanıyor · '+(i+1)+' / '+files.length)}
 const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,cd,true);v.setUint32(16,pos,true);return new Blob([...chunks,...central,end],{type:'application/zip'})
}
let relayFilesForZip=null,pendingDownload=false;
async function receiveAll(){
 if(!relayReceive)return;if(relayBusy){if(relayFilesForZip||relayArchive)pendingDownload=true;return}
 if(relayArchive){saveBlob(relayArchive.blob,relayArchive.name);return}
 if(relayFilesForZip){relayBusy=true;$('receiveDownload').disabled=true;$('receiveDownload').textContent='ZIP hazırlanıyor…';try{relayArchive={blob:await storedZip(relayFilesForZip),name:'B90-Files.zip'};$('receiveDownload').textContent='Tümünü ZIP indir';setInfo('ZIP hazır. İndirme başlatılıyor.');saveBlob(relayArchive.blob,relayArchive.name)}catch(e){notify(relayError(e));$('receiveDownload').textContent='ZIP hazırla'}finally{relayBusy=false;$('receiveDownload').disabled=false}return}
 const epoch=++relayEpoch;relayRetry=null;const share=relayReceive,plan=planTransfer(share);if(!plan.files.length)return;
 const total=plan.ids.reduce((n,i)=>n+Math.min(share.chunk,share.size-(i-1)*share.chunk),0);
 $('receiveList').inert=true;$('reselect').hidden=true;relayBusy=busy=true;paused=false;refresh();$('receiveDownload').disabled=true;let saved=false,writer=null,cacheKey=null;
 try{
  // On supported desktop browsers, large single files stream directly to disk.
  if(total>=100*RELAY_MIB&&plan.files.length===1&&window.showSaveFilePicker){try{const handle=await window.showSaveFilePicker({suggestedName:cleanName(plan.files[0].name)});writer=await handle.createWritable()}catch(e){if(e.name==='AbortError')throw Error('İndirme iptal edildi')}}
  if(!writer&&total>=100*RELAY_MIB&&storageOK){await checkSpace(total-(share.cachedBytes||0));cacheKey=share.cacheKey??='relay-tmp:'+Date.now()+':'+random(8)}
  await claim(share);
  if(share.linkPromise)await Promise.race([share.linkPromise,sleep(1500)]);else if(!share.urls){try{share.urls=(await relayFetch('links',{token:share.read})).urls||{}}catch{share.urls={}}}
  const parts=share.parts??=[],current=new Map(),completed=share.completed??=new Set();
  const jobs=plan.ids.filter(i=>writer||!completed.has(i));
  let done=total-jobs.reduce((n,i)=>n+Math.min(share.chunk,share.size-(i-1)*share.chunk),0);progress(done,total,true);
  let lastPaint=0;const update=()=>{const now=performance.now();if(now-lastPaint<100)return;lastPaint=now;const n=Math.min(total,done+[...current.values()].reduce((s,x)=>s+x,0));progress(n,total);$('receiveInfo').textContent='İndiriliyor · '+fmt(n)+' / '+fmt(total);setInfo('Şifreli dosyalar alınıyor…')};
  let next=0,failed=null;const count=jobs.length;
  // Probe the first data part to determine whether the direct CDN is accessible.
  async function getPart(){while(!failed&&!paused&&next<count){const i=jobs[next++],expected=Math.min(share.chunk,share.size-(i-1)*share.chunk);try{let part;for(let j=0;j<3;j++){try{const enc=await fetchPartBytes(share,i,n=>{current.set(i,Math.min(expected,n));update()});part=await unseal(share.key,share.id,i,enc);break}catch(e){if(j===2||e.status&&e.status<500&&e.status!==429)throw e;current.delete(i);await sleep(400*(j+1))}}if(part.byteLength!==expected)throw Error('Dosya parçası eksik');if(writer){
    const f=plan.files[0],start=(i-1)*share.chunk;
    await writer.write({type:'write',position:Math.max(0,start-f.offset),data:part.slice(Math.max(0,f.offset-start),Math.min(expected,f.offset+f.size-start))})
   }else{
    if(cacheKey)await tempPart(cacheKey,i,part);else parts[i-1]=new Blob([part]);
    completed.add(i);share.cachedBytes=(share.cachedBytes||0)+part.byteLength
   }current.delete(i);done+=part.byteLength;update()}catch(e){current.delete(i);failed=e}}}
  await Promise.all(Array.from({length:Math.min(parallelism(),count)},getPart));if(failed)throw failed;if(paused)throw Error('İndirme duraklatıldı');if(done!==total)throw Error('Dosyalar eksik');
  if(writer){await writer.close();reportDownload(share);writer=null;$('receiveTitle').textContent='Dosya kaydedildi';$('receiveInfo').textContent='Dosya seçtiğin klasöre indirildi.';$('receiveDownload').textContent='Tekrar indir';saved=true;$('receiveDownload').disabled=false;setInfo('Aktarım tamamlandı.');progress(total,total,false,true);showCompletion(plan.files[0].name,'Dosya seçtiğin klasöre kaydedildi',()=>receiveAll(),'Tekrar indir');return}
  if(share.cacheKey)for(const p of await tempRead(share.cacheKey))parts[p.offset-1]=p.data;
  const files=plan.files.map(f=>unpack(f,parts,share.chunk));
  if(files.some((f,i)=>f.blob.size!==plan.files[i].size))throw Error('Dosyalar eksik');
  reportDownload(share);$('reselect').hidden=share.once||share.manifest.files.length<2;
  if(files.length===1)relayArchive=files[0];else relayFilesForZip=files;
  $('receiveList').replaceChildren();for(const f of files){const row=element('div','list-row'),body=element('div');body.append(element('strong','',f.name),element('small','',fmt(f.blob.size)));row.append(body,btn('İndir','secondary compact',()=>saveBlob(f.blob,f.name)));$('receiveList').append(row)}
  $('receiveTitle').textContent='Dosyalar alındı';$('receiveInfo').textContent='Dosyalar hazır. İndirme başlamazsa düğmeye tekrar dokun.';
  $('receiveDownload').textContent=relayArchive?(files.length>1?'Tümünü ZIP indir':'Dosyayı indir'):'Tümünü ZIP hazırla';$('receiveDownload').disabled=false;
  setInfo('Aktarım tamamlandı. Dosyaları indir.');showCompletion(files.length===1?files[0].name:files.length+' dosya',fmt(plan.size)+' · İndirmeye hazır',()=>relayArchive?saveBlob(relayArchive.blob,relayArchive.name):receiveAll(),files.length===1?'Dosyayı indir':relayArchive?'ZIP indir':'ZIP hazırla');progress(total,total,false,true);saved=true;if(relayArchive)try{saveBlob(relayArchive.blob,relayArchive.name)}catch{}
  // Archive only small transfers automatically; large files can be saved immediately.
  if(total<=100*RELAY_MIB&&storageOK){let archiveError=false;for(let i=0;i<files.length;i++)try{await saveToArchive(plan.files[i],files[i].blob,share,plan.files[i].index)}catch{archiveError=true}if(!archiveError)$('receiveInfo').textContent='Dosyalar hazır ve yerel arşive kaydedildi.';await refreshLibrary()}else if(total>100*RELAY_MIB)$('receiveInfo').textContent='Büyük dosyalar hazır; indirme başlamadıysa düğmeye tekrar dokun. Yerel arşive kopyalanmadı.';
 }catch(e){
 if((!navigator.onLine||document.hidden)&&!paused&&!writer)onReturn(epoch,()=>{if(relayReceive===share&&!busy&&!relayBusy&&!relayArchive&&!relayFilesForZip&&share.items.every((item,i)=>item.checked===plan.files.some(f=>f.index===i)))receiveAll()});
 if(writer)try{await writer.abort()}catch{}$('receiveInfo').textContent=relayError(e);setInfo('İndirme tamamlanamadı: '+relayError(e));notify(relayError(e))}
 finally{$('receiveList').inert=false;if(saved){
   if(share.cacheKey)tempClear(share.cacheKey).catch(()=>{});
   share.cacheKey=null;share.cachedBytes=0;share.parts=[];share.completed=new Set()
  }relayBusy=busy=false;if(pendingDownload){pendingDownload=false;queueMicrotask(receiveAll)}if(!saved)$('receiveDownload').textContent='Tekrar dene';$('receiveDownload').disabled=false;refresh()}
}
async function clearOldRelayCache(){try{const d=await db(),tx=d.transaction('blocks','readwrite'),end=complete(tx),st=tx.objectStore('blocks'),range=IDBKeyRange.bound(['relay-tmp:',0],['relay-tmp;'],false,true),r=st.openCursor(range);r.onsuccess=()=>{const c=r.result;if(!c)return;const ts=Number(String(c.value.key).split(':')[1]);if(ts<Date.now()-86400000)c.delete();c.continue()};await end}catch{}}
clearOldRelayCache();
window.uploadShare=uploadShare;window.openShare=openShare;window.isShareInput=isShareInput;
$('shareCopy').onclick=()=>{if(relayShare)copy(relayUrl(relayShare)).catch(e=>notify(relayError(e)))};
$('shareNative').onclick=()=>{if(relayShare&&navigator.share)navigator.share({title:'B90 Transfer',url:relayUrl(relayShare)}).catch(()=>{})};
$('revokeShare').onclick=async()=>{if(!relayShare||!confirm('Bu paylaşım bağlantısı iptal edilsin mi?'))return;try{if(relayShare.account&&window.accountDelete)await window.accountDelete(relayShare.id);else await relayFetch('remove',{method:'POST',token:relayShare.upload});relayShare=null;$('shareResult').hidden=true;notify('Paylaşım silindi')}catch(e){notify(relayError(e))}};
$('receiveDownload').onclick=receiveAll;
function shareFromHash(){const s=new URLSearchParams(location.hash.slice(1)).get('share');if(s){document.body.classList.add('share-landing');$('newShare').hidden=false;openShare(s)}}
$('newShare').onclick=()=>{document.body.classList.remove('share-landing');$('newShare').hidden=true;historyReplace();$('receiveResult').hidden=true;window.scrollTo(0,0)};
window.addEventListener('hashchange',shareFromHash);shareFromHash();
relayFetch('health').then(r=>{relayReady=r.available===true;refresh()}).catch(()=>{relayReady=false;refresh()});
