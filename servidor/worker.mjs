const json = (data, status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const fail = (error,status=400)=>json({ok:false,error},status);
const enc = new TextEncoder();
const hex = b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const digest = async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const random = ()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const dateOK = s=>typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
async function passwordHash(password,salt){
 const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:100000},key,256));
}
function equal(a,b){if(a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
async function session(db,token){
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return null;
 const u=await db.prepare('SELECT staff.id,username,role FROM sessions JOIN staff ON staff.id=sessions.staff_id WHERE token_hash=? AND expires_at>unixepoch() AND active=1').bind(await digest(token)).first();
 if(!u)return null;
 const {results}=await db.prepare(u.role==='admin'?'SELECT id AS venue_id FROM venues':'SELECT venue_id FROM staff_venues WHERE staff_id=?').bind(...(u.role==='admin'?[]:[u.id])).all();
 return {...u,sedes:results.map(x=>x.venue_id)};
}
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(url.pathname!=='/api/clases')return env.ASSETS.fetch(req);
 const db=env.DB;
 if(!db)return fail('sin-configurar',503);
 try{
 if(req.method==='GET'){
 const cambios=await db.prepare("SELECT date AS fecha,venue_id AS sede,status!='cancelled' AS hay_clase, class_changes.starts AS inicio,class_changes.ends AS fin FROM class_changes JOIN classes ON classes.id=class_changes.class_id WHERE date>=date('now','-7 days')").all();
 const eventos=await db.prepare("SELECT id,venue_id AS sede,title AS titulo,date AS fecha,starts AS inicio,ends AS fin,detail AS detalle FROM events WHERE date>=date('now','-1 day') ORDER BY date,starts").all();
 return json({ok:true,cambios:cambios.results.map(x=>({...x,hay_clase:!!x.hay_clase})),eventos:eventos.results});
 }
 if(req.method!=='POST')return fail('metodo',405);
 if(req.headers.get('Origin')!==url.origin)return fail('origen',403);
 const raw=await req.text();if(raw.length>16000)return fail('tamano',413);
 let d;try{d=JSON.parse(raw)}catch{return fail('formato')}
 if(!d||typeof d!=='object')return fail('formato');
 if(d.accion==='contacto'){
 if(d.sitio)return json({ok:true});
 const nombre=String(d.nombre||'').trim(),email=String(d.email||'').trim(),mensaje=String(d.mensaje||'').trim();
 if(!nombre||nombre.length>100||email.length>150||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!mensaje||mensaje.length>3000)return fail('datos');
 await db.prepare('INSERT INTO contact_messages(id,name,email,message) VALUES(?,?,?,?)').bind(crypto.randomUUID(),nombre,email,mensaje).run();
 return json({ok:true});
 }
 if(d.accion==='ingresar'){
 // Login remains disabled until a production rate limiter is configured.
 if(!env.LOGIN_LIMITER)return fail('sin-configurar',503);
 const limit=await env.LOGIN_LIMITER.limit({key:req.headers.get('CF-Connecting-IP')||'unknown'});
 if(!limit.success)return fail('bloqueado',429);
 const username=String(d.usuario||'').trim(),password=String(d.clave||'');
 if(password.length>256||username.length>30)return fail('credenciales',401);
 const u=await db.prepare('SELECT * FROM staff WHERE username=? AND active=1').bind(username).first();
 const [salt,expected]=(u?.password_hash||'dummy:'+ '0'.repeat(64)).split(':');
 if(!equal(await passwordHash(password,salt),expected)||!u)return fail('credenciales',401);
 const token=random();
 await db.prepare('INSERT INTO sessions VALUES(?,?,unixepoch()+21600)').bind(await digest(token),u.id).run();
 const s=await session(db,token);
 return json({ok:true,token,usuario:s.username,rol:s.role,sedes:s.sedes});
 }
 const s=await session(db,d.token);
 if(!s)return fail('sesion',401);
 if(d.accion==='sesion')return json({ok:true,usuario:s.username,rol:s.role,sedes:s.sedes});
 if(d.accion==='salir'){await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await digest(d.token)).run();return json({ok:true});}
 if(d.accion==='guardar'){
 if(!dateOK(d.fecha)||typeof d.hay_clase!=='boolean')return fail('datos');
 if(!s.sedes.includes(d.sede))return fail('permiso',403);
 const weekday=new Date(d.fecha+'T12:00:00Z').getUTCDay()||7;
 const c=await db.prepare('SELECT id FROM classes WHERE venue_id=? AND weekday=? AND active=1').bind(d.sede,weekday).first();
 if(!c)return fail('datos');
 await db.prepare('INSERT INTO class_changes(class_id,date,status) VALUES(?,?,?) ON CONFLICT(class_id,date) DO UPDATE SET status=excluded.status,starts=NULL,ends=NULL').bind(c.id,d.fecha,d.hay_clase?'scheduled':'cancelled').run();
 return json({ok:true});
 }
 return fail('accion');
 }catch(e){console.error('API failure',e?.name);return fail('servidor',500);}
}};
