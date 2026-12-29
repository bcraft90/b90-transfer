import {manage,publicUser,downloads,configured,currentUser,register,login,logout,listShares,deleteShare,deleteAccount} from '../lib/accounts.js';
const send=(res,status,obj)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(obj))};
async function body(req){if(req.body!==undefined)return typeof req.body==='string'?JSON.parse(req.body):Buffer.isBuffer(req.body)?JSON.parse(req.body.toString()):req.body;let b='';for await(const c of req){b+=c;if(b.length>60000)throw Error('İstek çok büyük')}return JSON.parse(b||'{}')}
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Referrer-Policy','no-referrer');const u=new URL(req.url,'http://localhost'),action=u.searchParams.get('action');
 try{
  if(!configured())return send(res,503,{error:'Hesap servisi yapılandırılmadı'});
  if(req.method==='POST'&&req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return send(res,403,{error:'İzin verilmeyen kaynak'});
  if(action==='me'&&req.method==='GET'){const v=await currentUser(req);return send(res,200,{user:v?publicUser(v):null})}
  if(action==='register'&&req.method==='POST')return send(res,200,{user:await register(req,res,await body(req))});
  if(action==='login'&&req.method==='POST')return send(res,200,{user:await login(req,res,await body(req))});
  if(action==='logout'&&req.method==='POST'){await logout(req,res);return send(res,200,{ok:true})}
  if(req.method==='POST'&&['profile','password','recovery','reset','devices','signout-others','admin','activity'].includes(action)){
   const payload=await body(req);if(JSON.stringify(payload).length>60000)return send(res,413,{error:'İstek çok büyük'});
   return send(res,200,await manage(req,res,action,payload))
  }
  const user=await currentUser(req);if(!user)return send(res,401,{error:'Önce giriş yap'});
  if(action==='shares'&&req.method==='GET'){const shares=await listShares(user);return send(res,200,{shares:await Promise.all(shares.map(async ({id,read,secret,expires,size,title,count,created,once,locked})=>({id,read,secret,expires,size,title,count,created,once,locked,downloads:await downloads(id).catch(()=>null)})))})}
  if(action==='delete-account'&&req.method==='POST'){await deleteAccount(req,res,user,(await body(req)).password);return send(res,200,{ok:true})}
  if(action==='delete'&&req.method==='POST'){await deleteShare(user,(await body(req)).id);return send(res,200,{ok:true})}
  send(res,405,{error:'Geçersiz işlem'})
 }catch(e){console.error('Account operation',action,e?.name||'Error');send(res,e.status||503,{error:e.status?e.message:'Hesap servisi yanıt vermiyor. Tekrar dene.'})}
}
