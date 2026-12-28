import { put, get, del, list } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { currentUser, saveShare, listShares } from '../lib/accounts.js';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';

const MAX=50*1024*1024, CHUNK=3*1024*1024, TTL=60*60*1000, MAX_MANIFEST=64*1024;
const prefix='b90-relay-v1/';
const key=()=>process.env.B90_RELAY_SECRET||process.env.BLOB_READ_WRITE_TOKEN;
const sign=s=>createHmac('sha256',key()).update('b90-relay-token-v1:'+s).digest('base64url');
const issue=obj=>{const p=Buffer.from(JSON.stringify(obj)).toString('base64url');return p+'.'+sign(p)};
function validate(t,mode){
 if(typeof t!=='string'||t.length>500||!key())throw Error('Geçersiz bağlantı');
 const [p,s,...rest]=t.split('.');if(!p||!s||rest.length)throw Error('Geçersiz bağlantı');
 const a=Buffer.from(s),b=Buffer.from(sign(p));if(a.length!==b.length||!timingSafeEqual(a,b))throw Error('Geçersiz bağlantı');
 const o=JSON.parse(Buffer.from(p,'base64url').toString());
 if(o.mode!==mode||!(/^[a-f0-9]{32}$/.test(o.id))||!Number.isSafeInteger(o.size)||o.size<0||o.size>MAX||!Number.isSafeInteger(o.exp)||Date.now()>o.exp)throw Error('Bağlantı geçersiz veya süresi dolmuş');
 return o;
}
const pathname=(session,index)=>prefix+session.id+'/'+index+'.enc';
const getIndex=(url,s)=>{const t=url.searchParams.get('i');if(!/^(0|[1-9][0-9]?)$/.test(t||''))throw Error('Geçersiz parça');const i=Number(t);if(i>Math.ceil(s.size/CHUNK))throw Error('Geçersiz parça');return i};
const expected=(s,i)=>i===0?MAX_MANIFEST+28:Math.min(CHUNK,s.size-(i-1)*CHUNK)+28;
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
const starts=new Map();
export function makeRelay(storage={putEncrypted,getEncrypted,del,list}){
 return async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  const u=new URL(req.url,'http://localhost'),action=u.searchParams.get('action');
  if(action==='health'&&req.method==='GET')return json(res,{available:!!key(),limit:MAX,expiresMinutes:1440});
  if(!key())return fail(res,503,'Paylaşım depolaması hazır değil.');
  try{
   if(action==='start'&&req.method==='POST'){
    if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return fail(res,403,'İzin verilmeyen kaynak');
    const ip=String(req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'local').split(',')[0].slice(0,100),now=Date.now();
    if(starts.size>1000)for(const [k,v] of starts)if(now-v.at>60000)starts.delete(k);
    const rate=starts.get(ip);if(rate&&now-rate.at<60000&&rate.count>=6)return fail(res,429,'Çok fazla paylaşım. Bir dakika bekleyin.');
    starts.set(ip,{at:rate&&now-rate.at<60000?rate.at:now,count:rate&&now-rate.at<60000?rate.count+1:1});
    const {size,version}=JSON.parse((await buffer(req,1024)).toString());if(!Number.isSafeInteger(size)||size<0||size>MAX)return fail(res,400,'Paylaşım için toplam 50 MB sınırı.');
    const user=version===3?await currentUser(req):null;
    if(user){const shares=await listShares(user);if(shares.length>=30||shares.reduce((s,x)=>s+x.size,0)+size>100*1024*1024)return fail(res,400,'Hesap kotası 100 MB veya 30 paylaşım. Önce eski dosyaları sil.');}
    const days=user?7:1,base={id:randomBytes(16).toString('hex'),size,exp:Date.now()+(version===3?days*24*TTL:TTL),...(version===3?{v:3,days}:{})};
    const upload=issue({...base,mode:'w',...(user?{owner:user.uid}:{})}),read=issue({...base,mode:'r'});
    let tokens=null;
    if(version===3&&process.env.BLOB_READ_WRITE_TOKEN){try{tokens=await Promise.all(Array.from({length:Math.ceil(size/CHUNK)+1},async(_,i)=>({path:pathname(base,i),token:await generateClientTokenFromReadWriteToken({pathname:pathname(base,i),maximumSizeInBytes:expected(base,i),allowedContentTypes:['application/octet-stream'],validUntil:Date.now()+15*60*1000,addRandomSuffix:false,allowOverwrite:false,ttlDays:days,cacheControlMaxAge:60})})));}catch(e){console.warn('Direct upload token unavailable',e?.name);tokens=null}}
    return json(res,{id:base.id,upload,read,expires:base.exp,chunk:CHUNK,days,account:!!user,tokens});
   }
   const token=String(req.headers.authorization||'').replace(/^Bearer /i,'');
   if(action==='part'&&req.method==='POST'){
    const s=validate(token,'w'),i=getIndex(u,s),limit=expected(s,i);
    const b=await buffer(req,limit);
    if(i===0?(b.length<30||b.length>limit):b.length!==limit)return fail(res,400,'Geçersiz parça boyutu');
    const path=pathname(s,i);
    try{await storage.putEncrypted(path,b,s.days===7?7:1)}catch(e){if(/already exists|already been uploaded|could not overwrite|overwrite|exist/i.test(e.message||'')){const old=await storage.getEncrypted(path);if(old?.statusCode===200&&old.stream){const content=Buffer.from(await new Response(old.stream).arrayBuffer());if(content.equals(b))return json(res,{ok:true,index:i})}return fail(res,409,'Parça daha önce yüklendi. Yeni bağlantı oluşturun.')}throw e}
    return json(res,{ok:true,index:i});
   }
   if(action==='part'&&req.method==='GET'){
    const s=validate(token,'r'),i=getIndex(u,s),value=await storage.getEncrypted(pathname(s,i));
    if(!value||value.statusCode!==200||!value.stream)return fail(res,404,'Dosya hazır değil veya silinmiş.');
    res.statusCode=200;res.setHeader('Content-Type','application/octet-stream');Readable.fromWeb(value.stream).pipe(res);return;
   }
   if(action==='finish'&&req.method==='POST'){
    const s=validate(token,'w');if(s.v!==3)return fail(res,400,'Eski paylaşım');
    const {secret,title,count}=JSON.parse((await buffer(req,4096)).toString());
    if((s.owner&&!/^[a-f0-9]{64}$/.test(secret||''))||typeof title!=='string'||!Number.isSafeInteger(count)||count<1||count>100)return fail(res,400,'Geçersiz paylaşım bilgisi');
    const paths=Array.from({length:Math.ceil(s.size/CHUNK)+1},(_,i)=>pathname(s,i));
    if(storage.list){const result=await storage.list({prefix:prefix+s.id+'/',limit:100});const parts=new Map(result.blobs.map(b=>[b.pathname,b.size]));for(let i=0;i<paths.length;i++){const n=parts.get(paths[i]);if(i===0?!(n>=30&&n<=expected(s,i)):n!==expected(s,i))return fail(res,409,'Yüklenen parçalar eksik. Tekrar dene.');}}
    if(s.owner){const user=await currentUser(req);if(!user||user.uid!==s.owner)return fail(res,401,'Hesabına tekrar giriş yap.');const {id,size,exp,v,days}=s;const read=issue({id,size,exp,v,days,mode:'r'});await saveShare(user,{id,read,secret,size,title:title.slice(0,160),count,expires:exp,created:Date.now(),paths});}
    return json(res,{ok:true});
   }
   if(action==='remove'&&req.method==='POST'){
    const s=validate(token,'w');await storage.del(Array.from({length:Math.ceil(s.size/CHUNK)+1},(_,i)=>pathname(s,i)));return json(res,{ok:true})
   }
   return fail(res,405,'Geçersiz işlem');
  }catch(e){
   if(/geçersiz|süresi dolmuş|İstek boyutu fazla/i.test(e.message||''))return fail(res,400,e.message);
   console.error('Relay operation failed',action,e?.name||'Error');return fail(res,503,'Geçici aktarım hizmeti yanıt vermiyor veya ücretsiz kota dolmuş. Tekrar deneyin.');
  }
 }
}
export default makeRelay();
