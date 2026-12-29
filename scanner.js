'use strict';
(()=>{
 const dialog=$('scanDialog'),video=$('scanVideo'),message=$('scanMessage'),file=$('scanImage');
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 let epoch=0,timer,stream,loading;
 function stop(){
  epoch++;clearTimeout(timer);stream?.getTracks().forEach(track=>track.stop());stream=null;
  video.srcObject=null;canvas.width=canvas.height=1;file.value='';
 }
 function close(){stop();if(dialog.open)dialog.close()}
 function decoder(){
  if(window.jsQR)return Promise.resolve();
  if(!loading)loading=new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src='./jsqr-1.4.0.js';
   script.onload=()=>window.jsQR?resolve():reject();script.onerror=reject;document.head.append(script)
  }).catch(()=>{loading=null;throw Error('QR okuyucu yüklenemedi.')});
  return loading
 }
 function accept(raw){
  const value=raw.trim();
  if(value.length>4096||busy||relayBusy)throw Error();
  if(/^https?:/i.test(value)&&new URL(value).origin!==location.origin)throw Error();
  if(isShareInput(value)){toShare(value);close();openShare(value);return}
  const target=parsePair(value);
  if(target.rid===id){message.textContent='Diğer cihazın QR kodunu okut.';return false}
  if(!peer?.open||approved||pairing){message.textContent='Bağlantı hazır değil. Mevcut bağlantıyı kontrol et.';return false}
  close();chooseMode('direct');connectTo(target.rid,target.secret);return true
 }
 function decode(source,w,h,limit){
  const ratio=Math.min(1,limit/Math.max(w,h));
  canvas.width=Math.max(1,Math.floor(w*ratio));canvas.height=Math.max(1,Math.floor(h*ratio));
  ctx.drawImage(source,0,0,canvas.width,canvas.height);
  const data=ctx.getImageData(0,0,canvas.width,canvas.height);
  return window.jsQR(data.data,data.width,data.height,{inversionAttempts:'dontInvert'})?.data
 }
 async function start(){
  stop();const token=epoch;if(!dialog.open)dialog.showModal();
  message.textContent='Kamera açılıyor…';
  try{
   if(!navigator.mediaDevices?.getUserMedia)throw Error();
   const camera=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false});
   if(token!==epoch||!dialog.open){camera.getTracks().forEach(t=>t.stop());return}
   stream=camera;video.srcObject=stream;await Promise.all([video.play(),decoder()]);
   if(token!==epoch)return;
   message.textContent='QR kodun tamamını kameraya göster.';
   function scan(){
    if(token!==epoch||!dialog.open)return;
    try{
     if(video.readyState>=2&&video.videoWidth){
      const code=decode(video,video.videoWidth,video.videoHeight,900);
      if(code)accept(code)
     }
    }catch{message.textContent='Geçerli bir B90 kodu okut.'}
    if(token===epoch)timer=setTimeout(scan,180)
   }
   scan()
  }catch{
   if(token!==epoch)return;
   stop();message.textContent='Kamera açılamadı. Kamera iznini kontrol et veya galeriden bir QR görseli seç.'
  }
 }
 file.onchange=async()=>{
  const image=file.files[0];if(!image)return;stop();const token=epoch;
  const url=URL.createObjectURL(image),img=new Image();
  try{
   img.src=url;await Promise.all([img.decode(),decoder()]);if(token!==epoch)return;
   const code=decode(img,img.naturalWidth,img.naturalHeight,1920);
   if(!code)throw Error();accept(code)
  }catch{if(token===epoch)message.textContent='Bu görselde geçerli bir B90 kodu bulunamadı.'}
  finally{URL.revokeObjectURL(url)}
 };
 $('scanQR').onclick=()=>{if(busy||relayBusy)return notify('Önce mevcut aktarımın bitmesini bekle.');start()};
 $('scanClose').onclick=close;$('scanRetry').onclick=start;$('scanPick').onclick=()=>file.click();
 dialog.onclose=()=>{if(!dialog.open)stop()};
 window.addEventListener('pagehide',close);
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&dialog.open){stop();message.textContent='Kamera durdu. Yeniden açabilirsin.'}})
})();
