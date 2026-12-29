import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {setAccountStoreForTest,register,login,currentUser,manage} from '../lib/accounts.js';

test('profile, other sessions, recovery replay and admin denial',async()=>{
 process.env.B90_ACCOUNT_SECRET=randomBytes(32).toString('hex');
 const blobs=new Map();
 setAccountStoreForTest({
  async get(path){
   const b=blobs.get(path);
   return b?{statusCode:200,stream:new Blob([b]).stream(),blob:{etag:'test'}}:null
  },
  async put(path,data,opts){
   if(blobs.has(path)&&!opts.allowOverwrite)throw Error('exists');
   if(opts.allowOverwrite)assert.equal(opts.ifMatch,'test');
   blobs.set(path,data)
  },
  async list({prefix}){return {blobs:[...blobs.keys()].filter(k=>k.startsWith(prefix)).map(pathname=>({pathname}))}}
 });
 function client(){
  const req={headers:{}},res={setHeader(k,v){if(k==='Set-Cookie')req.headers.cookie=v.split(';')[0]}};
  return {req,res,call:(action,data={})=>manage(req,res,action,data)}
 }
 const a=client(),b=client(),creds={username:'example',password:randomBytes(20).toString('hex')};
 await register(a.req,a.res,creds);await login(b.req,b.res,creds);
 assert.equal((await a.call('devices')).sessions.length,2);
 await a.call('profile',{name:'Example',photo:''});
 assert.equal((await currentUser(b.req)).name,'Example');
 await a.call('signout-others',creds);assert.equal(await currentUser(b.req),null);
 const {code}=await a.call('recovery',creds);
 const reset={username:creds.username,code,next:randomBytes(20).toString('hex')};
 await b.call('reset',reset);assert.equal(await currentUser(a.req),null);
 await assert.rejects(a.call('reset',reset),{status:401});
 await assert.rejects(b.call('admin',{code:'invalid'}),{status:403})
});
