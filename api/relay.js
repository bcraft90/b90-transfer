import { put, get, del, list } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { manage, receipt, currentUser, saveShare, listShares } from '../lib/accounts.js';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';

const MiB=1024*1024, LEGACY_MAX=50*MiB, LEGACY_CHUNK=3*MiB, CHUNK=4*MiB, GUEST_MAX=500*MiB, MEMBER_MAX=750*MiB, ACCOUNT_MAX=1024*MiB, TTL=60*60*1000, MAX_MANIFEST=64*1024;
const chunkOf=s=>s.v===4?CHUNK:LEGACY_CHUNK;
const prefix='b90-relay-v1/';
const key=()=>process.env.B90_RELAY_SECRET||process.env.BLOB_READ_WRITE_TOKEN;
const sign=s=>createHmac('sha256',key()).update('b90-relay-token-v1:'+s).digest('base64url');
const issue=obj=>{const p=Buffer.from(JSON.stringify(obj)).toString('base64url');return p+'.'+sign(p)};
function validate(t,mode){
 if(typeof t!=='string'||t.length>500||!key())throw Error('Geçersiz bağlantı');
 const [p,s,...rest]=t.split('.');if(!p||!s||rest.length)throw Error('Geçersiz bağlantı');
 const a=Buffer.from(s),b=Buffer.from(sign(p));if(a.length!==b.length||!timingSafeEqual(a,b))throw Error('Geçersiz bağlantı');
 const o=JSON.parse(Buffer.from(p,'base64url').toString());
 if(o.mode!==mode||!(/^[a-f0-9]{32}$/.test(o.id))||!Number.isSafeInteger(o.size)||o.size<0||o.size>(o.v===4?MEMBER_MAX:LEGACY_MAX)||!Number.isSafeInteger(o.exp)||Date.now()>o.exp)throw Error('Bağlantı geçersiz veya süresi dolmuş');
 return o;
}
const dir=s=>prefix+(s.once?sign('once:'+s.id):s.id)+'/';
const pathname=(session,index)=>dir(session)+index+'.enc';
const getIndex=(url,s)=>{const t=url.searchParams.get('i');if(!/^(0|[1-9][0-9]{0,2})$/.test(t||''))throw Error('Geçersiz parça');const i=Number(t);if(i>Math.ceil(s.size/chunkOf(s)))throw Error('Geçersiz parça');return i};
const expected=(s,i)=>i===0?MAX_MANIFEST+28:Math.min(chunkOf(s),s.size-(i-1)*chunkOf(s))+28;
function fail(res,status,msg){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify({error:msg}))}
function json(res,value){res.statusCode=200;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(value))}
function publicMismatch(e){return /public (?:blob )?store|store.{0,60}public|access.{0,50}public|public.{0,50}access/i.test(e?.message||'')}
async function putEncrypted(path,b,days=1){
 const options={access:'private',addRandomSuffix:false,allowOverwrite:false,contentType:'application/octet-stream',cacheControlMaxAge:60,ttlDays:days};
 try{return await put(path,b,options)}catch(e){if(!publicMismatch(e))throw e;return put(path,b,{...options,access:'public'})}
}
async function getEncrypted(path){try{return await get(path,{access:'private',useCache:false})}catch(e){if(!publicMismatch(e))throw e;return get(path,{access:'public',useCache:false})}}
async function buffer(req,limit){
 if(req.body!==undefined){const b=Buffer.isBuffer(req.body)?req.body:typeof req.body==='string'?Buffer.from(req.body):Buffer.from(JSON.stringify(req.body));if(b.length>limit)throw Error('İstek boyutu fazla');return b}
 const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>limit)throw Error('İstek boyutu fazla');chunks.push(c)}return Buffer.concat(chunks)
}
async function clientTokens(s,indices){
 if(![3,4].includes(s.v)||!process.env.BLOB_READ_WRITE_TOKEN)return null;
 const result=Array(Math.ceil(s.size/chunkOf(s))+1).fill(null),validUntil=Date.now()+15*60*1000;
 try{await Promise.all(indices.map(async i=>{result[i]={path:pathname(s,i),token:await generateClientTokenFromReadWriteToken({pathname:pathname(s,i),maximumSizeInBytes:expected(s,i),allowedContentTypes:['application/octet-stream'],validUntil,addRandomSuffix:false,allowOverwrite:false,ttlDays:s.days||1,cacheControlMaxAge:60})}}));return result}catch(e){console.warn('Direct upload token unavailable',e?.name);return null}
}
const starts=new Map();
export function makeRelay(storage={putEncrypted,getEncrypted,del,list}){
 return async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  const u=new URL(req.url,'http://localhost'),action=u.searchParams.get('action');
  if(action==='health'&&req.method==='GET')return json(res,{available:!!key(),limit:LEGACY_MAX,guestLimit:GUEST_MAX,memberLimit:MEMBER_MAX,accountLimit:ACCOUNT_MAX,expiresMinutes:1440,version:4});
  if(!key())return fail(res,503,'Paylaşım depolaması hazır değil.');
  try{
   if(action==='start'&&req.method==='POST'){
    if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return fail(res,403,'İzin verilmeyen kaynak');
    const ip=String(req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'local').split(',')[0].slice(0,100),now=Date.now();
    if(starts.size>1000)for(const [k,v] of starts)if(now-v.at>60000)starts.delete(k);
    const rate=starts.get(ip);if(rate&&now-rate.at<60000&&rate.count>=6)return fail(res,429,'Çok fazla paylaşım. Bir dakika bekleyin.');
    starts.set(ip,{at:rate&&now-rate.at<60000?rate.at:now,count:rate&&now-rate.at<60000?rate.count+1:1});
    const {size,version,hours,locked,once}=JSON.parse((await buffer(req,1024)).toString());const user=version===3||version===4?await currentUser(req):null;
    const max=version===4?(user?MEMBER_MAX:GUEST_MAX):LEGACY_MAX;if(!Number.isSafeInteger(size)||size<0||size>max)return fail(res,400,'Paylaşım sınırı '+(max/MiB)+' MB.');
    if(user){const shares=await listShares(user);if(shares.length>=30||shares.reduce((s,x)=>s+x.size,0)+size>ACCOUNT_MAX)return fail(res,400,'Hesap kotası 1 GB veya 30 paylaşım. Önce eski dosyaları sil.');}
    const duration=version===4?(hours??(user?168:24)):version===3?(user?168:24):1;
    if(!(user?[1,24,72,168]:[1,24]).includes(duration))return fail(res,400,'Geçersiz süre');
    const days=Math.ceil(duration/24),base={...(version===4?{locked:locked===true,once:once===true,track:!!user}:{}),id:randomBytes(16).toString('hex'),size,exp:Date.now()+duration*TTL,...((version===3||version===4)?{v:version,days}:{})};
    const upload=issue({...base,mode:'w',...(user?{owner:user.uid}:{})}),read=issue({...base,mode:'r'});
    const tokens=await clientTokens(base,Array.from({length:Math.ceil(size/chunkOf(base))+1},(_,i)=>i));
    return json(res,{id:base.id,upload,read,expires:base.exp,chunk:chunkOf(base),days,account:!!user,tokens,tokensExpire:Date.now()+15*60*1000});

   }
   const token=String(req.headers.authorization||'').replace(/^Bearer /i,'');
   if(action==='renew'&&req.method==='POST'){
    const s=validate(token,'w');if(s.v!==4)return fail(res,400,'Eski paylaşım');
    const {indices}=JSON.parse((await buffer(req,4096)).toString());if(!Array.isArray(indices)||indices.length>200||indices.some(i=>!Number.isInteger(i)||i<0||i>Math.ceil(s.size/chunkOf(s))))return fail(res,400,'Geçersiz parça');
    const tokens=await clientTokens(s,[...new Set(indices)]);return json(res,{tokens,tokensExpire:Date.now()+15*60*1000});
   }
   if(action==='claim'&&req.method==='POST'){
    const s=validate(token,'r');
    if(!s.once||s.claimed)return fail(res,400,'Geçersiz oturum');
    const {nonce}=JSON.parse((await buffer(req,256)).toString());
    if(!/^[a-f0-9]{64}$/.test(nonce))return fail(res,400,'Geçersiz oturum');
    const path=dir(s)+'claim',proof=Buffer.from(sign(s.id+nonce));
    try{await storage.putEncrypted(path,proof,s.days||1)}catch(e){
     const previous=await storage.getEncrypted(path);
     if(!previous?.stream)throw e;
     if(!Buffer.from(await new Response(previous.stream).arrayBuffer()).equals(proof))return fail(res,409,'Bu bağlantı daha önce kullanıldı.');
    }
    return json(res,{read:issue({...s,claimed:true,exp:Math.min(s.exp,Date.now()+TTL)})})
   }
   if(action==='report'&&req.method==='POST'){
    const s=validate(token,'r');
    const {reason}=JSON.parse((await buffer(req,512)).toString());
    try{return json(res,await manage(req,res,'verified-report',{id:s.id,reason}))}
    catch(e){if(e.status)return fail(res,e.status,e.message);throw e}
   }
   if(action==='receipt'&&req.method==='POST'){
    const s=validate(token,'r');
    if(!s.track||(s.once&&!s.claimed))return fail(res,403,'Geçersiz oturum');
    await receipt(s.id);return json(res,{ok:true})
   }
   if(action==='links'&&req.method==='GET'){
    const s=validate(token,'r');if(s.once)return json(res,{urls:{}});if(!storage.list)return json(res,{urls:{}});
    const parts=await storage.list({prefix:dir(s),limit:300});const urls={};
    for(const b of parts.blobs){const m=/\/(\d{1,3})\.enc$/.exec(b.pathname);if(!m||b.pathname!==pathname(s,Number(m[1]))||Number(m[1])>Math.ceil(s.size/chunkOf(s)))continue;
     try{const x=new URL(b.url);if(x.protocol==='https:'&&/\.public\.blob\.vercel-storage\.com$/.test(x.hostname))urls[m[1]]=x.href}catch{}
    }
    return json(res,{urls});
   }
   if(action==='part'&&req.method==='POST'){
    const s=validate(token,'w'),i=getIndex(u,s),limit=expected(s,i);
    const b=await buffer(req,limit);
    if(i===0?(b.length<30||b.length>limit):b.length!==limit)return fail(res,400,'Geçersiz parça boyutu');
    const path=pathname(s,i);
    try{await storage.putEncrypted(path,b,s.days||1)}catch(e){if(/already exists|already been uploaded|could not overwrite|overwrite|exist/i.test(e.message||'')){const old=await storage.getEncrypted(path);if(old?.statusCode===200&&old.stream){const content=Buffer.from(await new Response(old.stream).arrayBuffer());if(content.equals(b))return json(res,{ok:true,index:i})}return fail(res,409,'Parça daha önce yüklendi. Yeni bağlantı oluşturun.')}throw e}
    return json(res,{ok:true,index:i});
   }
   if(action==='part'&&req.method==='GET'){
    const s=validate(token,'r'),i=getIndex(u,s);if(s.once&&!s.claimed&&i!==0)return fail(res,403,'İndirme oturumu gerekli');const value=await storage.getEncrypted(pathname(s,i));
    if(!value||value.statusCode!==200||!value.stream)return fail(res,404,'Dosya hazır değil veya silinmiş.');
    res.statusCode=200;res.setHeader('Content-Type','application/octet-stream');Readable.fromWeb(value.stream).pipe(res);return;
   }
   if(action==='finish'&&req.method==='POST'){
    const s=validate(token,'w');if(s.v!==3&&s.v!==4)return fail(res,400,'Eski paylaşım');
    const {secret,title,count}=JSON.parse((await buffer(req,4096)).toString());
    if((s.owner&&!/^[a-f0-9]{64}$/.test(secret||''))||typeof title!=='string'||!Number.isSafeInteger(count)||count<1||count>100)return fail(res,400,'Geçersiz paylaşım bilgisi');
    const paths=Array.from({length:Math.ceil(s.size/chunkOf(s))+1},(_,i)=>pathname(s,i));
    if(storage.list){const result=await storage.list({prefix:dir(s),limit:300});const parts=new Map(result.blobs.map(b=>[b.pathname,b.size]));for(let i=0;i<paths.length;i++){const n=parts.get(paths[i]);if(i===0?!(n>=30&&n<=expected(s,i)):n!==expected(s,i))return fail(res,409,'Yüklenen parçalar eksik. Tekrar dene.');}}
    if(s.owner){const user=await currentUser(req);if(!user||user.uid!==s.owner)return fail(res,401,'Hesabına tekrar giriş yap.');const {owner,mode,...meta}=s,{id,size,exp}=meta;const read=issue({...meta,mode:'r'});await saveShare(user,{id,once:s.once,locked:s.locked,read,secret,size,title:title.slice(0,160),count,expires:exp,created:Date.now(),paths});}
    return json(res,{ok:true});
   }
   if(action==='remove'&&req.method==='POST'){
    const s=validate(token,'w');const paths=Array.from({length:Math.ceil(s.size/chunkOf(s))+1},(_,i)=>pathname(s,i));for(let i=0;i<paths.length;i+=50)await storage.del(paths.slice(i,i+50));return json(res,{ok:true})
   }
   return fail(res,405,'Geçersiz işlem');
  }catch(e){
   if(/geçersiz|süresi dolmuş|İstek boyutu fazla/i.test(e.message||''))return fail(res,400,e.message);
   console.error('Relay operation failed',action,e?.name||'Error');return fail(res,503,'Geçici aktarım hizmeti yanıt vermiyor veya ücretsiz kota dolmuş. Tekrar deneyin.');
  }
 }
}
export default makeRelay();
