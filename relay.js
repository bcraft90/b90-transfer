'use strict';
// Public share flow. The server only receives encrypted bytes and expiring capabilities.
const RELAY_MAX=50*1024*1024, RELAY_CHUNK=3*1024*1024;
let relayShare=null, relayReceive=null, relayArchive=null, relayBusy=false, relayReady=false;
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
  if(!response.ok){const result=await response.json().catch(()=>({}));throw Error(result.error||('Aktarım servisi hata verdi ('+response.status+')'))}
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
 try{new QRCode($('shareQr'),{text:relayUrl(r),width:224,height:224,correctLevel:QRCode.CorrectLevel.M})}catch{$('shareQr').append(element('p','hint','QR oluşturulamadı. Bağlantıyı kopyalayabilirsin.'))}
 $('shareExpiry').textContent='1 saat erişilebilir · '+new Date(r.expires).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'})+' zamanına kadar';$('shareNative').hidden=!navigator.share;
 $('shareResult').scrollIntoView({behavior:'smooth',block:'nearest'})
}
async function uploadShare(){
 if(busy||relayBusy||!queue.length)return;
 if(queue.length>100){notify('Bir paylaşımda en fazla 100 dosya seçebilirsin.');return}
 if(queue.reduce((s,f)=>s+f.size,0)>RELAY_MAX){notify('Bağlantı ile paylaşım toplam 50 MB. Daha büyük dosyalar için cihazları doğrudan bağla.');setInfo('50 MB üzeri için doğrudan aktarımı kullan.');return}
 busy=true;relayBusy=true;paused=false;refresh();let session;let uploaded=false;
 try{
  const files=[];for(const raw of queue){const f=await convertIfNeeded(raw);files.push({f,raw,folder:folderOf(f)})}
  const blob=new Blob(files.map(x=>x.f)),total=blob.size;if(total>RELAY_MAX)throw Error('Dönüştürme sonrasında 50 MB sınırı aşıldı');
  const secret=random(32);session=await relayFetch('start',{method:'POST',body:{size:total}});if(session.chunk!==RELAY_CHUNK||!session.id||!session.upload||!session.read)throw Error('Paylaşım servisi geçersiz yanıt verdi');
  const key=await relayKey(secret),manifest={v:1,size:total,files:files.map(({f,folder})=>({name:cleanName(f.name),type:String(f.type||'').slice(0,100),size:f.size,folder:cleanName(folder,60)}))};
  let sent=0;progress(0,total,true);setInfo('Dosyalar şifreleniyor ve yükleniyor…');
  for(let offset=0,i=1;offset<total;offset+=RELAY_CHUNK,i++){
   const part=await blob.slice(offset,offset+RELAY_CHUNK).arrayBuffer(),encrypted=await seal(key,session.id,i,part);
   await relayFetch('part',{method:'POST',token:session.upload,index:i,body:encrypted});sent+=part.byteLength;progress(sent,total);setInfo('Şifreli dosyalar yükleniyor · '+fmt(sent)+' / '+fmt(total))
  }
  const encManifest=await seal(key,session.id,0,encoder.encode(JSON.stringify(manifest)));
  await relayFetch('part',{method:'POST',token:session.upload,index:0,body:encManifest});
  uploaded=true;displayShare({...session,secret});
  for(const {f,folder} of files)log('out',f.name,f.size,folder,'Paylaşım bağlantısı');
  queue=[];paused=false;progress(total,total);if(!total){$('progress').value=100;$('percent').textContent='100%'}setInfo('Paylaşım bağlantısı hazır. Diğer cihazdan aç.');notify('Paylaşım hazır');
 }catch(e){setInfo('Paylaşım oluşturulamadı: '+relayError(e));notify(relayError(e));if(session?.upload&&!uploaded)relayFetch('remove',{method:'POST',token:session.upload}).catch(()=>{})}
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
 $('receiveResult').hidden=false;$('receiveTitle').textContent='Bağlantı açılıyor…';$('receiveSummary').textContent='';$('receiveList').replaceChildren();$('receiveDownload').disabled=true;$('receiveDownload').textContent='Dosyaları al';$('receiveInfo').textContent='Bağlantı doğrulanıyor.';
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
  for(let i=1;i<=Math.ceil(share.size/RELAY_CHUNK);i++){const enc=await relayFetch('part',{token:share.read,index:i,raw:true}),part=await unseal(share.key,share.id,i,enc);const expected=Math.min(RELAY_CHUNK,share.size-done);if(part.byteLength!==expected)throw Error('Dosya parçası eksik');parts.push(part);done+=part.byteLength;progress(done,share.size);$('receiveInfo').textContent='Alınıyor · '+fmt(done)+' / '+fmt(share.size);setInfo('Şifreli dosyalar alınıyor…')}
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
$('revokeShare').onclick=async()=>{if(!relayShare||!confirm('Bu paylaşım bağlantısı iptal edilsin mi?'))return;try{await relayFetch('remove',{method:'POST',token:relayShare.upload});relayShare=null;$('shareResult').hidden=true;notify('Paylaşım silindi')}catch(e){notify(relayError(e))}};
$('receiveDownload').onclick=receiveAll;
function shareFromHash(){const s=new URLSearchParams(location.hash.slice(1)).get('share');if(s)openShare(s)}
window.addEventListener('hashchange',shareFromHash);shareFromHash();
relayFetch('health').then(r=>{relayReady=r.available===true;refresh()}).catch(()=>{relayReady=false;refresh()});
