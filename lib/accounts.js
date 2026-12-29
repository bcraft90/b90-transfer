import { put, get, del, list } from '@vercel/blob';
import { createHmac, createHash, randomBytes, createCipheriv, createDecipheriv, timingSafeEqual, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
const derive=promisify(scrypt);
const root='b90-accounts-v1/';
const secret=()=>process.env.B90_ACCOUNT_SECRET;
const encKey=()=>createHash('sha256').update('b90-account-storage:'+secret()).digest();
export const configured=()=>!!secret();
const hash=(scope,v)=>createHmac('sha256',secret()).update(scope+':'+v).digest('hex');
const safe=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)};
const publicMismatch=e=>/public (?:blob )?store|store.{0,60}public|access.{0,50}public|public.{0,50}access/i.test(e?.message||'');
export async function putBlob(path,data,options={}){
 const opts={access:'private',addRandomSuffix:false,allowOverwrite:false,contentType:'application/octet-stream',cacheControlMaxAge:60,...options};
 try{return await put(path,data,opts)}catch(e){if(!publicMismatch(e))throw e;return put(path,data,{...opts,access:'public'})}
}
export async function getBlob(path){try{return await get(path,{access:'private',useCache:false})}catch(e){if(!publicMismatch(e))throw e;return get(path,{access:'public',useCache:false})}}
export const blobStore={put:putBlob,get:getBlob,del,list};
let store=blobStore;
export function setAccountStoreForTest(s){if(process.env.NODE_ENV==='production')throw Error('Test only');store=s}
function encrypt(path,value){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',encKey(),iv);c.setAAD(Buffer.from(path));return Buffer.concat([iv,c.update(JSON.stringify(value),'utf8'),c.final(),c.getAuthTag()])}
function decrypt(path,buf){const c=createDecipheriv('aes-256-gcm',encKey(),buf.subarray(0,12));c.setAAD(Buffer.from(path));c.setAuthTag(buf.subarray(-16));return JSON.parse(Buffer.concat([c.update(buf.subarray(12,-16)),c.final()]).toString())}
async function getRecord(path){const v=await store.get(path);if(!v||v.statusCode!==200||!v.stream)return null;return decrypt(path,Buffer.from(await new Response(v.stream).arrayBuffer()))}
async function write(path,value,opts={}){return store.put(path,encrypt(path,value),opts)}
const accountPath=id=>root+'users/'+id+'.enc';
const sessionPath=token=>root+'sessions/'+hash('session',token)+'.enc';
const sharePath=(uid,id)=>root+'shares/'+uid+'/'+id+'.enc';
const cleanUsername=v=>String(v||'').trim().toLowerCase();
function isName(s){return /^[a-z0-9][a-z0-9_.-]{2,29}$/.test(s)}
async function passwordHash(password,salt){return (await derive(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024})).toString('hex')}
const SESSION_SECONDS=7*24*60*60;
function cookie(res,token,age){res.setHeader('Set-Cookie','b90sid='+token+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age='+age)}
function sessionToken(req){return /(?:^|;\s*)b90sid=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1]}
export async function currentUser(req){if(!configured())return null;const t=sessionToken(req);if(!t)return null;const v=await getRecord(sessionPath(t));if(!v||v.exp<=Date.now()||!/^[a-f0-9]{64}$/.test(v.uid))return null;const a=await getRecord(accountPath(v.uid));return a&&a.version===v.version?v:null}
async function newSession(res,record){const t=randomBytes(32).toString('hex'),value={uid:record.uid,username:record.username,version:record.version,exp:Date.now()+SESSION_SECONDS*1000};await write(sessionPath(t),value,{ttlDays:7});cookie(res,t,SESSION_SECONDS);return {username:record.username}}
export const error=(status,msg)=>Object.assign(Error(msg),{status});
const rates=new Map();
function rate(req,kind,username){
 const ip=String(req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'local').split(',')[0].slice(0,100),now=Date.now();
 for(const k of [kind+':ip:'+ip,kind+':user:'+username]){const prev=rates.get(k);const fresh=!prev||now-prev.at>10*60*1000;const v=fresh?{at:now,n:0}:prev;v.n++;rates.set(k,v);if(v.n>(kind==='register'?5:10))throw error(429,'Çok fazla deneme. 10 dakika sonra tekrar dene.')}
 if(rates.size>3000)for(const [k,v] of rates)if(now-v.at>600000)rates.delete(k);
}
// Each login attempt is limited across warm server instances via an immutable short-lived slot.
async function durableLoginLimit(uid){const slot=Math.floor(Date.now()/600000),prefix=root+'attempt/'+uid+'/'+slot+'/';const result=await store.list({prefix,limit:11});if(result.blobs.length>=10)throw error(429,'Çok fazla giriş denemesi. 10 dakika sonra tekrar dene.');await write(prefix+randomBytes(8).toString('hex')+'.enc',{at:Date.now()},{ttlDays:1})}
export async function register(req,res,{username,password}){
 username=cleanUsername(username);if(!isName(username))throw error(400,'Kullanıcı adı 3–30 karakter olmalı: a-z, 0-9, nokta, tire veya alt çizgi.');
 if(typeof password!=='string'||password.length<12||password.length>128)throw error(400,'Şifre en az 12, en fazla 128 karakter olmalı.');
 rate(req,'register',username);const uid=hash('user',username),path=accountPath(uid);
 const salt=randomBytes(16).toString('hex'),record={uid,username,version:randomBytes(16).toString('hex'),salt,hash:await passwordHash(password,salt),created:Date.now()};
 try{await write(path,record)}catch(e){if(/already|exist|overwrite/i.test(e.message||''))throw error(409,'Bu kullanıcı adı kullanılıyor.');throw e}
 return newSession(res,record)
}
export async function login(req,res,{username,password}){
 username=cleanUsername(username);if(!isName(username)||typeof password!=='string'||password.length>128)throw error(401,'Kullanıcı adı veya şifre hatalı.');
 rate(req,'login',username);const uid=hash('user',username);await durableLoginLimit(uid);
 const record=await getRecord(accountPath(uid));const calculated=await passwordHash(password,record?.salt||'b90-dummy-salt');
 if(!record||!safe(calculated,record.hash))throw error(401,'Kullanıcı adı veya şifre hatalı.');
 return newSession(res,record)
}
export async function logout(req,res){const t=sessionToken(req);if(t)await store.del(sessionPath(t));cookie(res,'',0)}
export async function listShares(user){
 const v=await store.list({prefix:root+'shares/'+user.uid+'/',limit:100});
 const records=await Promise.all(v.blobs.map(b=>getRecord(b.pathname).catch(()=>null)));
 return records.filter(r=>r&&r.expires>Date.now()).sort((a,b)=>b.created-a.created)
}
export async function saveShare(user,record){
 const path=sharePath(user.uid,record.id);
 try{await write(path,record,{ttlDays:7})}catch(e){if(!/already|exist|overwrite/i.test(e.message||''))throw e;const old=await getRecord(path);if(!old||old.id!==record.id)throw e}
}
export async function deleteShare(user,id){if(!/^[a-f0-9]{32}$/.test(id))throw error(400,'Geçersiz paylaşım');const path=sharePath(user.uid,id),v=await getRecord(path);if(!v)throw error(404,'Paylaşım bulunamadı');for(let i=0;i<v.paths.length;i+=50)await store.del(v.paths.slice(i,i+50));await store.del(path)}

export async function deleteAccount(req,res,user,password){if(typeof password!=='string'||password.length>128)throw error(400,'Geçersiz şifre');rate(req,'login',user.username);await durableLoginLimit(user.uid);const account=await getRecord(accountPath(user.uid));if(!account||!safe(await passwordHash(password,account.salt),account.hash))throw error(401,'Şifre hatalı');const {blobs}=await store.list({prefix:root+'shares/'+user.uid+'/',limit:100});for(const b of blobs){const record=await getRecord(b.pathname);if(record)for(let i=0;i<record.paths.length;i+=50)await store.del(record.paths.slice(i,i+50));await store.del(b.pathname)}await store.del(accountPath(user.uid));await logout(req,res)}

// Anonymous completion receipts. No file names, IPs or device identifiers.
const receiptPrefix=id=>root+'receipts/'+id+'/';
export async function downloads(id){
 return (await store.list({prefix:receiptPrefix(id),limit:100})).blobs.length
}
export async function receipt(id){
 const n=await downloads(id);
 if(n<100)await write(receiptPrefix(id)+randomBytes(16).toString('hex'),{at:Date.now()},{ttlDays:7})
}
