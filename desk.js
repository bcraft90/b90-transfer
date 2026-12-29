'use strict';
(()=>{
 const modal=$('desk5'),panel=$('deskBody'),message=$('deskMessage');
 const en=()=>document.documentElement.lang==='en';
 const tr=(a,b)=>en()?b:a;
 const info=text=>element('p','hint',text);
 const field=(type,placeholder)=>{const input=element('input');input.type=type;input.placeholder=placeholder;input.setAttribute('aria-label',placeholder);return input};
 function open(title,template){
  $('deskTitle').textContent=title;message.textContent='';panel.replaceChildren();
  if(template)panel.append($(template).content.cloneNode(true));
  if(!modal.open)modal.showModal()
 }
 $('deskClose').onclick=()=>modal.close();
 modal.onclose=()=>{if(!modal.open){panel.replaceChildren();message.textContent=''}};
 function submit(form,job){
  form.onsubmit=async e=>{
   e.preventDefault();const button=form.querySelector('button:not([type=button])');
   if(button.disabled)return;button.disabled=true;message.textContent=tr('İşleniyor…','Working…');
   try{await job()}catch(err){message.textContent=err.message}finally{button.disabled=false}
  }
 }
 function stats(target,rows){
  target.replaceChildren();
  for(const [label,value] of rows){
   const box=element('div');box.append(element('small','',label),element('strong','',String(value)));target.append(box)
  }
 }
 const month=()=>new Date().toISOString().slice(0,7);
 const monthly=()=>lsget('totals-'+month(),{in:0,out:0,n:0});
 window.recordMonth=(direction,amount)=>{
  const m=monthly();m[direction]+=amount;m.n++;lsset('totals-'+month(),m)
 };
 let used=0;
 window.monthView=shares=>{
  if(shares)used=shares.reduce((n,x)=>n+x.size,0);
  const m=monthly();
  stats($('monthly'),[[tr('Bu ay · bu cihaz','Month · device'),m.n+' '+tr('dosya','files')],[tr('Gönderilen','Sent'),fmt(m.out)],[tr('Alınan','Received'),fmt(m.in)],[tr('Kalan hesap kotası','Remaining quota'),fmt(Math.max(0,1024**3-used))]])
 };
 window.onPage5=p=>{
  if(p==='cloud')window.monthView();
  if(matchMedia('(min-width: 1000px)').matches)window.scrollTo({top:0,behavior:'instant'})
 };
 window.userChanged=user=>{
  $('accountBox').hidden=!user;used=0;
  if(!user){$('profileName').textContent='';$('avatar4').replaceChildren();$('profileStats').textContent='';$('monthly').replaceChildren()}
 };
 window.userChanged(window.b90Account);
 async function avatar(file){
  if(!file||file.size>12*1024**2||!/^image\/(png|jpeg|webp)$/.test(file.type))throw Error('JPG, PNG veya WebP seç (en fazla 12 MB).');
  const image=await createImageBitmap(file);
  try{
   const canvas=document.createElement('canvas'),size=Math.min(image.width,image.height);
   canvas.width=canvas.height=168;
   canvas.getContext('2d').drawImage(image,(image.width-size)/2,(image.height-size)/2,size,size,0,0,168,168);
   return canvas.toDataURL('image/jpeg',.8)
  }finally{image.close()}
 }
 $('editProfile').onclick=async()=>{
  if(!accountUser)return;
  open(tr('Hesap ve güvenlik','Account & security'),'accountTools');
  let photo=accountUser.photo||'';
  const sessions=$('sessions5'),portrait=$('portrait');
  const show=()=>{portrait.hidden=!photo;if(photo)portrait.src=photo;else portrait.removeAttribute('src')};
  show();$('displayName').value=accountUser.name||'';
  $('photoInput').onchange=async e=>{
   try{photo=await avatar(e.target.files[0]);show()}catch(err){message.textContent=err.message}
  };
  $('clearPhoto').onclick=()=>{photo='';$('photoInput').value='';show()};
  submit($('profileForm'),async()=>{
   const {user}=await accountApi('profile',{photo,name:$('displayName').value});
   setAccount(user);message.textContent=tr('Profil kaydedildi.','Profile saved.')
  });
  const load=async()=>{
   sessions.textContent='…';
   try{
    const result=await accountApi('devices',{});sessions.replaceChildren();
    for(const d of result.sessions){
     const row=element('div','session5');row.append(window.uiIcon('devices'),element('span','',d.device),element('small','',d.current?tr('Bu oturum','Current'):new Date(d.started).toLocaleDateString()));sessions.append(row)
    }
   }catch(e){sessions.textContent=e.message}
  };
  $('secureAction').onchange=()=>{
   $('nextPass').required=$('secureAction').value==='password';$('nextWrap').hidden=!$('nextPass').required;$('nextPass').disabled=$('nextWrap').hidden;
   $('safeCopy').hidden=true;$('oneCode').textContent=''
  };
  submit($('secureForm'),async()=>{
   const action=$('secureAction').value;
   const r=await accountApi(action,{password:$('currentPass').value,next:$('nextPass').value});
   if(!sessions.isConnected)return;
   $('currentPass').value=$('nextPass').value='';
   if(r.code){$('oneCode').textContent=r.code;$('safeCopy').hidden=false;$('copyKey').onclick=()=>copy(r.code);$('safeCopy').scrollIntoView({block:'nearest'})}
   else{setAccount(r.user);await load()}
   message.textContent=tr('İşlem tamamlandı.','Done.')
  });
  await load()
 };
 $('forgot').onclick=()=>{
  $('authDialog').close();open(tr('Şifremi unuttum','Reset password'),'resetTools');$('resetName').value=$('authUser').value;
  submit($('resetForm'),async()=>{
   const r=await accountApi('reset',{username:$('resetName').value,code:$('resetCode').value,next:$('resetPass').value});
   setAccount(r.user);modal.close();page('cloud');notify(tr('Şifre yenilendi. Yeni kurtarma kodu oluştur.','Password reset. Generate a new recovery code.'))
  })
 };
 const folders=()=>lsget('folders',[]);
 function addFolder(name){
  const folder=cleanName(name,60),all=folders();
  if(!all.includes(folder)&&!lsset('folders',all.concat(folder)))throw Error('Klasör kaydedilemedi');
  return folder
 }
 function resetLibrary(){
  picked.clear();renderLibrary()
 }
 $('order5').onchange=resetLibrary;
 $('scope').onchange=()=>{$('filter').value='';$('searchFiles').value='';resetLibrary()};
 window.orderLibrary=list=>{
  const scope=$('scope').value,sort=$('order5').value;
  const filtered=list.filter(r=>scope==='bin'?r.deleted:!r.deleted&&(scope!=='star'||r.favorite));
  $('filesEmpty').textContent=scope==='bin'?tr('Çöp kutusu boş.','Trash is empty.'):tr('Bu görünümde dosya yok.','No files in this view.');
  return filtered.sort((a,b)=>sort==='name'?a.name.localeCompare(b.name):sort==='size'?b.size-a.size:sort==='type'?a.type.localeCompare(b.type):sort==='old'?a.updated-b.updated:b.updated-a.updated)
 };
 window.modifyFile=async(r,patch)=>{
  const updated={...r,originalName:r.originalName||r.name,originalFolder:r.originalFolder||r.folder,...patch};
  if(volatileFiles.has(r.key))volatileFiles.get(r.key).record=updated;
  else await diskSave(updated);
  if(!patch.deleted)await refreshLibrary()
 };
 $('createFolder').onclick=()=>{
  open(tr('Yeni klasör','New folder'));
  const f=element('form'),input=field('text',tr('Klasör adı','Folder name'));input.required=true;input.maxLength=60;
  f.append(input,element('button','primary',tr('Oluştur','Create')));panel.append(f);input.focus();
  submit(f,async()=>{if(!input.value.trim())throw Error('Klasör adı gerekli.');const folder=addFolder(input.value);await refreshLibrary();$('filter').value=folder;$('scope').value='all';resetLibrary();modal.close()})
 };
 window.fileTools=(card,r)=>{
  const tools=element('div','manage5');
  const change=patch=>window.modifyFile(r,patch).catch(e=>notify(e.message));
  if(r.deleted)tools.append(btn(tr('Geri yükle','Restore'),'secondary compact',()=>change({deleted:false})));
  else{
   const star=btn(r.favorite?'★':'☆','star5',()=>change({favorite:!r.favorite}));
   star.setAttribute('aria-label',tr('Favori','Favorite'));star.setAttribute('aria-pressed',String(!!r.favorite));
   const edit=btn(tr('Düzenle','Edit'),'quiet',()=>{
    open(tr('Dosyayı düzenle','Edit file'));
    const f=element('form'),input=field('text',tr('Dosya adı','File name')),select=element('select');
    input.required=true;input.maxLength=160;input.value=r.name;
    for(const folder of new Set([r.folder,...folders(),...receivedRecords.map(x=>x.folder)]))select.append(new Option(folder,folder));
    select.setAttribute('aria-label','Klasör');f.append(input,select,element('button','primary',tr('Kaydet','Save')));panel.append(f);
    submit(f,async()=>{if(!input.value.trim())throw Error('Dosya adı gerekli');await window.modifyFile(r,{name:cleanName(input.value),folder:select.value});modal.close()})
   });
   tools.append(star,edit)
  }
  card.append(tools)
 };
 function prepare(file,path){
  const folder=path.split('/').filter(Boolean).slice(0,-1).join(' › ');
  if(folder)file.b90Folder=cleanName(folder,60);
  return file
 }
 $('pickDir').onclick=()=>{if(!busy)$('directory').click()};
 $('directory').onchange=e=>{addFiles([...e.target.files].map(f=>prepare(f,f.webkitRelativePath||f.name)));e.target.value=''};
 async function walk(entry,list){
  if(entry.isFile){const f=await new Promise((ok,fail)=>entry.file(ok,fail));list.push(prepare(f,entry.fullPath));return}
  const reader=entry.createReader();
  while(true){
   const items=await new Promise((ok,fail)=>reader.readEntries(ok,fail));
   if(!items.length)return;
   for(const child of items)await walk(child,list)
  }
 }
 $('drop').ondrop=async e=>{
  e.preventDefault();if(busy)return;
  try{
   const roots=[...e.dataTransfer.items].map(i=>i.webkitGetAsEntry?.()).filter(Boolean);
   if(!roots.some(r=>r.isDirectory))return addFiles(e.dataTransfer.files);
   const list=[];for(const entry of roots)await walk(entry,list);addFiles(list)
  }catch{notify(tr('Klasör okunamadı. Klasör seç düğmesini kullan.','Could not read folder. Use Choose folder.'))}
 };
 const notices=[];
 window.pushNotice=text=>{
  notices.unshift({text,time:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})});notices.length=Math.min(30,notices.length);
  $('bell').classList.add('unread');
  if(/depolama|alan yok|kota/i.test(text))window.countEvent('storage');
  else if(/bağlantı kesildi|bağlantı hatası/i.test(text))window.countEvent('connection');
  else if(/aktarım.*hata|veri parçası|yükleme hatası/i.test(text))window.countEvent('transfer')
 };
 $('bell').onclick=()=>{
  open(tr('Bildirimler','Notifications'));$('bell').classList.remove('unread');
  if(!notices.length)return panel.append(info(tr('Bu oturumda bildirim yok.','No notifications this session.')));
  for(const n of notices){const item=element('div','session5');item.append(element('small','',n.time),element('span','',n.text));panel.append(item)}
  panel.append(btn(tr('Temizle','Clear'),'quiet',()=>{notices.length=0;modal.close()}))
 };
 const progressRing=()=>{$('percent').style.setProperty('--arc',Math.min(100,$('progress').value)*3.6+'deg')};
 new MutationObserver(progressRing).observe($('progress'),{attributes:true,attributeFilter:['value']});progressRing();
 $('metricsOpt').checked=lsget('metricsOpt',false);
 let lastEvent=0;
 window.countEvent=(kind,bytes=0)=>{
  if(!$('metricsOpt').checked)return;
  const day=new Date().toISOString().slice(0,10);
  let state=lsget('metricDay',{});
  if(state.day!==day)state={day,client:random(16)};
  if(kind==='visit'&&state.sent)return;
  if(kind==='visit')state.sent=true;
  lsset('metricDay',state);
  if(!['share','direct'].includes(kind)&&Date.now()-lastEvent<1500)return;
  lastEvent=Date.now();
  accountApi('activity',{kind,bytes,client:state.client}).catch(()=>{})
 };
 $('metricsOpt').onchange=()=>{lsset('metricsOpt',$('metricsOpt').checked);if($('metricsOpt').checked)window.countEvent('visit');else lsset('metricDay',{})};
 window.countEvent('visit');
 const reasons={spam:'Spam',harm:tr('Zararlı dosya','Harmful file'),privacy:tr('Gizlilik ihlali','Privacy violation'),other:tr('Diğer','Other')};
 $('report5').onclick=()=>{
  if(!relayReceive)return;
  const read=relayReceive.read;
  open(tr('Paylaşımı bildir','Report share'));
  const f=element('form'),select=element('select');
  for(const [k,v] of Object.entries(reasons))select.append(new Option(v,k));
  f.append(info(tr('Yalnızca paylaşım kimliği ve neden iletilir.','Only the share ID and reason will be sent.')),select,element('button','primary',tr('Bildir','Report')));panel.append(f);
  submit(f,async()=>{await relayFetch('report',{method:'POST',token:read,body:{reason:select.value}});modal.close();notify(tr('Bildirim alındı.','Report received.'))})
 };
 async function admin(code=''){
  if(!accountUser){openAuth();return}
  open('B90 Admin');const active=accountUser;
  const form=element('form'),key=field('password','Yönetici kodu');
  key.autocomplete='off';form.append(key,element('button','primary','Yetkilendir'));
  try{
   const d=await accountApi('admin',{code});
   if(active!==accountUser||!modal.open||$('deskTitle').textContent!=='B90 Admin')return;
   panel.append(info(d.date+' · UTC · Yalnızca katılmayı seçen cihazların bildirimleri'));
   const statsBox=element('div','metrics5');panel.append(statsBox);
   stats(statsBox,[['Aktif cihazlar',d.users],['Gönderilen',fmt(d.bytes)],['Doğrudan',d.counts.direct],['Bağlantı',d.counts.share],['Depolanan parçalar',fmt(d.used)],['Hata sayısı',Object.values(d.errors).reduce((s,n)=>s+n,0)]]);
   panel.append(info('Depolama '+(d.errors.storage||0)+' · Bağlantı '+(d.errors.connection||0)+' · Aktarım '+(d.errors.transfer||0)));
   if(d.limited)panel.append(info('Kayıt sınırına ulaşıldı. Değerler kısmi.'));
   panel.append(element('h3','','Şüpheli paylaşım bildirimleri'));
   if(!d.flags.length)panel.append(info('Son 7 günde bildirim yok.'));
   for(const flag of d.flags)panel.append(info(new Date(flag.at).toLocaleString()+' · '+reasons[flag.reason]+' · '+flag.id));
   const usage=element('a','usage5','Vercel kullanımı ve maliyetler');usage.href='https://vercel.com/bcraft90/~/usage';usage.target='_blank';usage.rel='noopener noreferrer';
   panel.append(usage,btn('Yenile','secondary',()=>admin()))
  }catch(e){
   if(!modal.open||$('deskTitle').textContent!=='B90 Admin')return;
   panel.append(form);message.textContent=e.message;
   submit(form,()=>admin(key.value.trim()))
  }
 }
 const checkAdmin=()=>{if(location.hash==='#admin')admin()};
 window.addEventListener('hashchange',checkAdmin);
 const previous=window.userChanged;
 window.userChanged=user=>{previous(user);notices.length=0;$('bell').classList.remove('unread');if(user&&location.hash==='#admin')setTimeout(checkAdmin,10)};
 if(location.hash==='#admin'&&!accountUser)accountApi('me').then(v=>{if(!v.user&&!accountUser)openAuth()}).catch(()=>openAuth());
 const privacy=[
 ['Veriler nerede tutulur?','Gelen dosyalar, cihaz tercihleri ve geçmiş bu tarayıcıda tutulur. Çöp kutusu yer kaplar. Paylaşılan cihazlarda oturumu kapatmak yerel arşivi silmez. Geçmişi ve dosyaları ayrıca temizle.'],
 ['Hesap ve bağlantılar','Kullanıcı adı, parola özeti, varsa profil, oturum ve paylaşım kayıtları Vercel altyapısında saklanır. Oturumlar 7 gün geçerlidir. Dosyalar tarayıcıda şifrelenir. Hesaptaki bağlantı anahtarları sunucuda şifreli tutulur. Süre dolunca erişim kesilir. Depolama temizliği daha sonra tamamlanabilir.'],
 ['Bağlantılar ve ölçüm','Eşleştirmede PeerJS, dosya aktarımında WebRTC ve Vercel kullanılır. Ağ adresleri hizmet sağlayıcılarına ve doğrudan bağlantıda karşı cihaza görünebilir. İndirme sayacı tamamlanma bildirimlerini kullanır. İsteğe bağlı ölçüm günlük rastgele kimlik, boyut ve olay türünü iki gün tutar. Şüpheli paylaşım kimliği ve nedeni yedi gün tutulur.'],
 ['Kontrol sende','Ayarlar’dan ölçümü kapatabilirsin. Paylaşımlarım üzerinden bağlantılarını veya hesabını silebilirsin. Alınmış kopyalar geri çağrılamaz.']
 ];
 const terms=[
 ['Paylaşım sorumluluğu','Yalnızca paylaşma yetkin olan dosyaları gönder. Başkalarının gizliliğini ihlal eden, hukuka aykırı, zararlı veya istenmeyen içerik gönderme.'],
 ['Erişim ve süre','Bağlantıyı güvendiğin kişilerle paylaş. Parolayı ayrı kanaldan ilet. Bağlantıların süresi ve depolama kotası sınırlıdır. Dosyalarının yedeğini sakla.'],
 ['Güvenli kullanım','Bilinmeyen dosyaları açma. Paylaşımı bildir düğmesiyle şüpheli bağlantıları iletebilirsin. Otomatik virüs taraması yapılmaz. Kötüye kullanım halinde erişim sınırlandırılabilir.']
 ];
 for(const [button,rows] of [['terms',terms],['privacy',privacy]])$(button).onclick=()=>{
  open($(button).textContent);for(const [title,body] of rows)panel.append(element('h3','',title),info(body))
 };
})();
