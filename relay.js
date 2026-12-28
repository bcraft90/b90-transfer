'use strict';
// Public share flow. The server only receives encrypted bytes and expiring capabilities.
const RELAY_MAX=50*1024*1024, RELAY_CHUNK=3*1024*1024;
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
 return {read:token,secret,id:info.id,size:info.size,expires:info.exp}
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
let blobImport,preferredAccess='public',directDisabled=false;
function putViaServer(session,index,encrypted,onProgress){return new Promise((resolve,reject)=>{
 const xhr=new XMLHttpRequest();xhr.open('POST',relayEndpoint('part',index));xhr.setRequestHeader('Authorization','Bearer '+session.upload);xhr.setRequestHeader('Content-Type','application/octet-stream');xhr.timeout=120000;
 xhr.upload.onprogress=e=>onProgress(e.loaded);xhr.onload=()=>{if(xhr.status>=200&&xhr.status<300)resolve();else{let msg='Yükleme hatası ('+xhr.status+')';try{msg=JSON.parse(xhr.responseText).error||msg}catch{}reject(Object.assign(Error(msg),{status:xhr.status}))}};
 xhr.onerror=()=>reject(Error('Ağ bağlantısı kesildi'));xhr.ontimeout=()=>reject(Error('Yükleme zaman aşımına uğradı'));xhr.send(encrypted);
})}
async function putDirect(session,index,data,onProgress){
 if(!session.tokens?.[index]||directDisabled)throw Error('Doğrudan depolama hazır değil');
 const {path,token}=session.tokens[index],sdk=await (blobImport??=import('./blob-client.js?v=3.0.0'));
 const one=async access=>{const ctl=new AbortController();let timer=setTimeout(()=>ctl.abort(),10000);
  try{return await sdk.put(path,new Blob([data],{type:'application/octet-stream'}),{token,access,contentType:'application/octet-stream',abortSignal:ctl.signal,onUploadProgress:e=>{clearTimeout(timer);timer=setTimeout(()=>ctl.abort(),30000);onProgress(e.loaded)}})}finally{clearTimeout(timer)}};
 try{await one(preferredAccess)}catch(e){if(/access|private|public|store/i.test(e.message||'')&&!/abort|network|fetch/i.test(e.message||'')){const opposite=preferredAccess==='public'?'private':'public';await one(opposite);preferredAccess=opposite}else throw e}
}
async function putPart(session,i,encrypted,onProgress){
 if(session.tokens?.[i]&&!directDisabled)try{await putDirect(session,i,encrypted,onProgress);return}catch{directDisabled=true;onProgress(0)}
 for(let attempt=0;attempt<3;attempt++){try{await putViaServer(session,i,encrypted,onProgress);return}catch(e){if(e.status&&e.status<500&&e.status!==429||attempt===2)throw e;onProgress(0);setInfo('Bağlantı yeniden deneniyor… '+(attempt+1)+'/2');await sleep(700*(attempt+1))}}
}
function sameDraft(d){return d&&d.session.expires>Date.now()+60000&&d.raw.length===queue.length&&d.raw.every((f,i)=>queue[i]===f)&&d.option===$('folder').value+'|'+$('convert').checked}
async function uploadShare(){
 if(busy||relayBusy||!queue.length)return;
 if(queue.length>100){notify('Bir paylaşımda en fazla 100 dosya seçebilirsin.');return}
 if(queue.reduce((s,f)=>s+f.size,0)>RELAY_MAX){notify('Bağlantı ile paylaşım toplam 50 MB. Büyük dosyalar için doğrudan aktarım.');return}
 busy=relayBusy=true;paused=false;refresh();let d;
 try{
  if(!sameDraft(relayDraft)){
   if(relayDraft){relayFetch('remove',{method:'POST',token:relayDraft.session.upload}).catch(()=>{});relayDraft=null}
   const files=[];for(const raw of queue){const f=await convertIfNeeded(raw);files.push({f,raw,folder:folderOf(f)})}
   const blob=new Blob(files.map(x=>x.f)),total=blob.size;if(total>RELAY_MAX)throw Error('Dönüştürme sonrası 50 MB sınırı aşıldı');
   const secret=random(32),session=await relayFetch('start',{method:'POST',body:{size:total,version:3}});
   if(session.chunk!==RELAY_CHUNK||!session.id||!session.upload||!session.read)throw Error('Paylaşım servisi geçersiz yanıt verdi');
   const key=await relayKey(secret),manifest={v:1,size:total,files:files.map(({f,folder})=>({name:cleanName(f.name),type:String(f.type||'').slice(0,100),size:f.size,folder:cleanName(folder,60)}))};
   d=relayDraft={files,blob,total,secret,session,key,manifest,done:new Set(),encrypted:new Map(),raw:[...queue],option:$('folder').value+'|'+$('convert').checked}
  }else d=relayDraft;
  const {files,blob,total,secret,session,key,manifest}=d;
  const count=Math.ceil(total/RELAY_CHUNK),jobIds=Array.from({length:count},(_,i)=>i+1).filter(i=>!d.done.has(i));let cursor=0,failed=null;const current=new Map();
  const sizeOf=i=>Math.min(RELAY_CHUNK,total-(i-1)*RELAY_CHUNK);
  const update=(reset=false)=>{const n=[...d.done].filter(i=>i>0).reduce((n,i)=>n+sizeOf(i),0)+[...current.values()].reduce((s,n)=>s+n,0);progress(Math.min(n,total),total,reset);if(n>=total&&total>0){$('progress').value=99;$('percent').textContent='99%'}setInfo('Şifreli dosyalar yükleniyor · '+fmt(Math.min(total,n))+' / '+fmt(total))};
  update(true);
  async function worker(){while(!paused&&!failed&&cursor<jobIds.length){const i=jobIds[cursor++],size=sizeOf(i);try{let encrypted=d.encrypted.get(i);if(!encrypted){encrypted=await seal(key,session.id,i,await blob.slice((i-1)*RELAY_CHUNK,(i-1)*RELAY_CHUNK+size).arrayBuffer());d.encrypted.set(i,encrypted)}await putPart(session,i,encrypted,n=>{current.set(i,Math.min(size,n));update()});current.delete(i);d.done.add(i);d.encrypted.delete(i);update()}catch(e){current.delete(i);failed=e}}}
  await Promise.all(Array.from({length:Math.min(3,jobIds.length)},worker));
  if(failed)throw failed;if(paused)throw Error('Aktarım duraklatıldı');
  setInfo('Bağlantı hazırlanıyor…');
  if(!d.done.has(0)){let encrypted=d.encrypted.get(0);if(!encrypted){encrypted=await seal(key,session.id,0,encoder.encode(JSON.stringify(manifest)));d.encrypted.set(0,encrypted)}await putPart(session,0,encrypted,()=>{});d.done.add(0);d.encrypted.delete(0)}
  await relayFetch('finish',{method:'POST',token:session.upload,body:{...(session.account?{secret}:{}),title:files.length===1?cleanName(files[0].f.name):files.length+' dosya',count:files.length}});
  displayShare({...session,secret});
  for(const {f,folder} of files)log('out',f.name,f.size,folder,'Paylaşım bağlantısı');
  relayDraft=null;queue=[];paused=false;progress(total,total);if(!total){$('progress').value=100;$('percent').textContent='100%'}setInfo('Paylaşım bağlantısı hazır. Linki istediğin kişiye gönder.');window.refreshCloud?.();
 }catch(e){paused=true;setInfo('Yükleme durdu: '+relayError(e)+'. Aynı dosyalarla devam edebilirsin.');notify(relayError(e))}
 finally{busy=relayBusy=false;renderQueue()}
}
function validateManifest(m,share){
 if(!m||m.v!==1||m.size!==share.size||!Array.isArray(m.files)||m.files.length<1||m.files.length>100)throw Error('Dosya listesi geçersiz');
 let offset=0;for(const f of m.files){if(!f||!Number.isSafeInteger(f.size)||f.size<0||typeof f.name!=='string'||typeof f.type!=='string')throw Error('Dosya listesi geçersiz');offset+=f.size;if(offset>share.size)throw Error('Dosya boyutu uyuşmuyor')}
 if(offset!==share.size)throw Error('Dosyalar eksik');return m
}
async function openShare(s){
 if(relayBusy){notify('Önce mevcut aktarımın bitmesini bekle.');return}
 relayBusy=true;relayArchive=null;refresh();
 $('receiveResult').hidden=false;$('receiveTitle').textContent='Bağlantı açılıyor…';$('receiveSummary').textContent='';$('receiveList').replaceChildren();$('receiveDownload').disabled=true;$('receiveDownload').textContent='İndirmeyi hazırla';$('receiveInfo').textContent='Bağlantı doğrulanıyor.';
 try{
  const share=toShare(s),key=await relayKey(share.secret),encrypted=await relayFetch('part',{token:share.read,index:0,raw:true});
  const m=validateManifest(JSON.parse(relayDecoder.decode(await unseal(key,share.id,0,encrypted))),share);
  relayReceive={...share,key,manifest:m};page('transfer');$('receiveTitle').textContent='Dosyalar hazır';$('receiveSummary').textContent=m.files.length+' dosya · '+fmt(m.size);
  for(const f of m.files){const row=element('div','list-row'),body=element('div');body.append(element('strong','',cleanName(f.name)),element('small','',fmt(f.size)));row.append(body);$('receiveList').append(row)}
  $('receiveDownload').disabled=false;$('receiveInfo').textContent='Dosyalar bu cihazda çözülecek. İstersen sonra arşivinden indirebilirsin.';$('receiveResult').scrollIntoView({behavior:'smooth',block:'nearest'});
 }catch(e){relayReceive=null;$('receiveTitle').textContent='Bağlantı açılamadı';$('receiveInfo').textContent=relayError(e);notify(relayError(e))}
 finally{relayBusy=false;refresh()}
}
async function saveToArchive(meta,blob,share,i){
 if(!storageOK)return;const key='relay:'+share.id+':'+i;
 let rec=await readRecord(key);
 if(rec?.finished)return;
 if(!rec){rec={key,fid:key,name:cleanName(meta.name),type:meta.type||'application/octet-stream',size:blob.size,folder:cleanName(meta.folder||folderOf(meta),60),offset:0,finished:false,updated:Date.now(),device:'Paylaşım bağlantısı'};await saveRecord(rec)}
 for(let offset=rec.offset;offset<blob.size;offset+=BLOCK){const b=await blob.slice(offset,offset+BLOCK).arrayBuffer();await saveBlock(rec,offset,b)}
 rec.offset=blob.size;rec.finished=true;rec.updated=Date.now();await saveRecord(rec);log('in',rec.name,rec.size,rec.folder,rec.device)
}
async function receiveAll(){
 if(!relayReceive||relayBusy)return;
 if(relayArchive){saveBlob(relayArchive.blob,relayArchive.name);return}
 const share=relayReceive;relayBusy=true;busy=true;refresh();$('receiveDownload').disabled=true;let saved=false;
 try{
  const parts=[];let done=0;progress(0,share.size,true);
  let next=1;const count=Math.ceil(share.size/RELAY_CHUNK);async function getPart(){while(next<=count){const i=next++;let part;for(let j=0;j<3;j++){try{part=await unseal(share.key,share.id,i,await relayFetch('part',{token:share.read,index:i,raw:true}));break}catch(e){if(j===2||e.status&&e.status<500&&e.status!==429)throw e;await sleep(500*(j+1))}}const expected=Math.min(RELAY_CHUNK,share.size-(i-1)*RELAY_CHUNK);if(part.byteLength!==expected)throw Error('Dosya parçası eksik');parts[i-1]=part;done+=part.byteLength;progress(done,share.size);$('receiveInfo').textContent='Alınıyor · '+fmt(done)+' / '+fmt(share.size);setInfo('Şifreli dosyalar alınıyor…')}}await Promise.all(Array.from({length:Math.min(3,count)},getPart));
  const all=new Blob(parts);if(all.size!==share.size)throw Error('Dosyalar eksik');
  const files=[];let offset=0;let archiveError=false;for(let i=0;i<share.manifest.files.length;i++){const f=share.manifest.files[i],blob=all.slice(offset,offset+f.size,f.type||'application/octet-stream');offset+=f.size;files.push({name:cleanName(f.name),blob});try{await saveToArchive(f,blob,share,i)}catch{archiveError=true}}
  // Keep exact file bytes; ZIP uses STORE and unique names.
  if(files.length===1)relayArchive=files[0];else if(window.JSZip){const z=new JSZip(),names=new Set();for(const f of files){let n=f.name,index=1;while(names.has(n))n=index+++'-'+f.name;names.add(n);z.file(n,await f.blob.arrayBuffer())}relayArchive={blob:await z.generateAsync({type:'blob',compression:'STORE'}),name:'B90-Files.zip'}}else relayArchive=null;
  $('receiveList').replaceChildren();for(const f of files){const row=element('div','list-row'),body=element('div');body.append(element('strong','',f.name),element('small','',fmt(f.blob.size)));row.append(body,btn('İndir','secondary compact',()=>saveBlob(f.blob,f.name)));$('receiveList').append(row)}
  $('receiveTitle').textContent='Dosyalar alındı';$('receiveInfo').textContent=archiveError||!storageOK?'Yerel arşive kaydedilemedi. Dosyaları şimdi indir.':'Dosyalar arşive kaydedildi. İndirme düğmesine dokun.';
  $('receiveDownload').textContent=relayArchive?(files.length>1?'Tümünü ZIP indir':'Dosyayı indir'):'Dosyaları tek tek indir';$('receiveDownload').disabled=!relayArchive;
  setInfo('Aktarım tamamlandı. Dosyaları indir.');progress(share.size,share.size);if(!share.size){$('progress').value=100;$('percent').textContent='100%'}saved=true;await refreshLibrary();notify('Dosyalar alındı');
 }catch(e){$('receiveInfo').textContent=relayError(e);setInfo('İndirme tamamlanamadı: '+relayError(e));notify(relayError(e))}
 finally{relayBusy=busy=false;if(!saved)$('receiveDownload').disabled=false;refresh()}
}
window.uploadShare=uploadShare;window.openShare=openShare;window.isShareInput=isShareInput;
$('shareCopy').onclick=()=>{if(relayShare)copy(relayUrl(relayShare)).catch(e=>notify(relayError(e)))};
$('shareNative').onclick=()=>{if(relayShare&&navigator.share)navigator.share({title:'B90 Transfer',url:relayUrl(relayShare)}).catch(()=>{})};
$('revokeShare').onclick=async()=>{if(!relayShare||!confirm('Bu paylaşım bağlantısı iptal edilsin mi?'))return;try{if(relayShare.account&&window.accountDelete)await window.accountDelete(relayShare.id);else await relayFetch('remove',{method:'POST',token:relayShare.upload});relayShare=null;$('shareResult').hidden=true;notify('Paylaşım silindi')}catch(e){notify(relayError(e))}};
$('receiveDownload').onclick=receiveAll;
function shareFromHash(){const s=new URLSearchParams(location.hash.slice(1)).get('share');if(s){document.body.classList.add('share-landing');$('newShare').hidden=false;openShare(s)}}
$('newShare').onclick=()=>{document.body.classList.remove('share-landing');$('newShare').hidden=true;historyReplace();$('receiveResult').hidden=true;window.scrollTo(0,0)};
window.addEventListener('hashchange',shareFromHash);shareFromHash();
relayFetch('health').then(r=>{relayReady=r.available===true;refresh()}).catch(()=>{relayReady=false;refresh()});
