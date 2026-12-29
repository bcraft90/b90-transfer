'use strict';
(()=>{
 const MiB=1024**2;
 const types={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm',mp3:'audio/mpeg',wav:'audio/wav',pdf:'application/pdf',txt:'text/plain',csv:'text/plain',json:'text/plain',zip:'application/zip'};
 const kind=e=>types[e.filename.split('.').pop().toLowerCase()]||'application/octet-stream';
 const safeName=e=>cleanName(e.filename.split(/[\\/]/).pop().replace(/[\u202a-\u202e\u2066-\u2069]/g,''));
 const allowed=e=>!e.encrypted&&!e.symlink&&Number.isSafeInteger(e.uncompressedSize)&&e.uncompressedSize>=0&&e.uncompressedSize<=MAX_FILE;
 let close=null;
 window.stopArchive=()=>{close?.();close=null};
 window.openArchive=async r=>{
  const controller=new AbortController(),signal=controller.signal;
  const host=$('viewerMedia'),info=element('p','hint','ZIP okunuyor…'),list=element('div','zipItems'),preview=element('div','zipPreview'),bar=element('div','zipActions');
  let reader,url,working=false;const entries=[],saved=new Set();
  function clear(){if(url)URL.revokeObjectURL(url);url=null;preview.replaceChildren()}
  close=()=>{controller.abort();clear();reader?.close().catch(()=>{});host.classList.remove('zipOpen');$('getPhoto').textContent='İndir'};
  $('viewerName').textContent=r.name;$('getPhoto').textContent='ZIP’i indir';host.classList.add('zipOpen');host.replaceChildren(info,bar,preview,list);$('viewer').showModal();
  async function extract(e,show){
   if(!allowed(e))throw Error('Şifreli veya desteklenmeyen dosya.');
   const size=e.uncompressedSize,type=kind(e),name=safeName(e),parts=[];
   if(show&&size>64*MiB)throw Error('Ön izleme için önce dosyayı çıkar.');
   const rec={key:'zip:'+random(16),name,size,type,folder:cleanName(r.name.replace(/\.zip$/i,''),60),updated:Date.now(),device:'ZIP',offset:0,finished:false};
   let n=0,last=0;
   async function flush(){
    if(show||n===rec.offset)return;
    const chunk=new Blob(parts);parts.length=0;
    await diskBlock(rec,rec.offset,chunk);rec.offset=n
   }
   try{
    await e.getData(new WritableStream({async write(buf){
     if(signal.aborted||n+buf.byteLength>size)throw Error('Geçersiz dosya boyutu.');
     parts.push(buf.slice());n+=buf.byteLength;
     if(n-rec.offset>=4*MiB)await flush();
     if(performance.now()-last>170){info.textContent=name+' · '+fmt(n)+' / '+fmt(size);last=performance.now()}
    }}),{signal,checkSignature:true,useWebWorkers:false});
    if(signal.aborted||n!==size)throw Error('Dosya eksik.');
    if(show)return new Blob(parts,{type});
    await flush();if(signal.aborted)throw Error();
    rec.finished=true;await diskSave(rec);saved.add(e)
   }catch(err){if(!show)await diskRemove(rec).catch(()=>{});throw err}
  }
  async function run(items,show=false){
   if(working||signal.aborted)return;
   working=true;list.inert=bar.inert=true;clear();const before=saved.size;
   try{
    if(!show)await checkSpace(items.reduce((n,e)=>n+e.uncompressedSize,0));
    for(const e of items){
     if(signal.aborted)return;
     const blob=await extract(e,show);
     if(show&&!signal.aborted){
      const type=kind(e),node=element(type==='text/plain'?'pre':type==='application/pdf'?'iframe':type.split('/')[0]==='image'?'img':type.split('/')[0]);
      if(type==='text/plain')node.textContent=await blob.slice(0,300000).text();
      else{url=URL.createObjectURL(blob);node.src=url;node.controls=true;node.playsInline=true;node.title=safeName(e);node.alt=safeName(e)}
      if(signal.aborted)return;
      preview.append(node,btn('Ön izlemeyi kapat','quiet',clear));info.textContent=safeName(e)
     }
    }
    if(!show)info.textContent=(saved.size-before)+' dosya Gelenler’e çıkarıldı.'
   }catch(err){if(!signal.aborted)info.textContent='Dosya açılamadı. '+(err.message||'ZIP’i ve boş alanı kontrol et.')}
   finally{
    working=false;list.inert=bar.inert=false;
    if(!signal.aborted)render();
    if(saved.size>before)await refreshLibrary()
   }
  }
  const search=element('input');search.type='search';search.placeholder='Arşivde ara';search.setAttribute('aria-label','Arşivde ara');
  const all=btn('Tümünü çıkar','primary compact',()=>{const files=remaining();const size=files.reduce((n,e)=>n+e.uncompressedSize,0);if(size>MAX_FILE){info.textContent='Dosyaları tek tek çıkar.';return}if(confirm(files.length+' dosya ('+fmt(size)+') Gelenler’e çıkarılsın mı?'))run(files)});
  function remaining(){return entries.filter(e=>allowed(e)&&!saved.has(e))}
  let limit=80;
  function render(){
   const q=search.value.toLocaleLowerCase('tr'),filtered=entries.filter(e=>e.filename.toLocaleLowerCase('tr').includes(q));
   list.replaceChildren();all.disabled=!remaining().length;
   for(const e of filtered.slice(0,limit)){
    const row=element('div','zipRow'),meta=element('div');
    meta.append(element('strong','',e.filename),element('small','',fmt(e.uncompressedSize)+(e.encrypted?' · Şifreli':'')));row.append(meta);
    if(allowed(e)){
     if(e.uncompressedSize<=64*MiB&&!['application/octet-stream','application/zip'].includes(kind(e)))row.append(btn('Aç','secondary compact',()=>run([e],true)));
     const out=btn(saved.has(e)?'Çıkarıldı':'Çıkar','secondary compact',()=>run([e]));out.disabled=saved.has(e);row.append(out)
    }
    list.append(row)
   }
   if(!filtered.length)list.append(element('p','hint','Dosya bulunamadı.'));
   if(filtered.length>limit)list.append(btn('Daha fazla','secondary',()=>{limit+=80;render()}))
  }
  search.oninput=()=>{limit=80;render()};
  try{
   const [{ZipReader,BlobReader},blob]=await Promise.all([import('./zipreader.js'),getBlob(r)]);
   if(signal.aborted)return;
   reader=new ZipReader(new BlobReader(blob),{useWebWorkers:false});
   let total=0,index=0;
   for await(const e of reader.getEntriesGenerator({signal})){
    if(signal.aborted)return;
    if(++index>10000)throw Error();
    if(e.directory)continue;
    entries.push(e);total+=e.uncompressedSize
   }
   if(signal.aborted)return;
   info.textContent=entries.length+' dosya · Açılmış boyut '+fmt(total);
   bar.append(search,all);render()
  }catch{if(!signal.aborted)info.textContent='ZIP okunamadı. Arşiv bozuk, şifreli veya desteklenmeyen bir biçimde olabilir.'}
 };
})();
