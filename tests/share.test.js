import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {makeRelay} from '../api/relay.js';
process.env.B90_RELAY_SECRET=randomBytes(32).toString('hex');
delete process.env.BLOB_READ_WRITE_TOKEN;
const store=new Map();
const relay=makeRelay({
 async putEncrypted(k,v){if(store.has(k))throw Error('exists');store.set(k,v)},
 async getEncrypted(k){return store.has(k)?{statusCode:200,stream:new Blob([store.get(k)]).stream()}:null}
});
async function call(action,body,token=''){
 const res={setHeader(){},end(v){this.json=JSON.parse(v)}};
 await relay({method:body?'POST':'GET',url:'/api/relay?action='+action,body,headers:{authorization:'Bearer '+token}},res);
 return [res.statusCode,res.json]
}
test('guest duration and single recipient session',async()=>{
 const start=hours=>call('start',{version:4,size:100,once:true,hours});
 assert.equal((await start(72))[0],400);
 const before=Date.now(),[status,s]=await start(1);
 assert.equal(status,200);
 assert.ok(s.expires>=before+3600000&&s.expires<=Date.now()+3600000);
 assert.equal((await call('part&i=1',null,s.read))[0],403);
 const claim=nonce=>call('claim',{nonce},s.read);
 const a='a'.repeat(64),b='b'.repeat(64);
 assert.equal((await claim(a))[0],200);
 assert.equal((await claim(a))[0],200);
 assert.equal((await claim(b))[0],409)
});
