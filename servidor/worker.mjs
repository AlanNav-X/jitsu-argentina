import {endpointOK,un64,sendPush} from './push.mjs';
import holidays from '../src/content/feriados.json' with {type:'json'};
const j=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const bad=(error,status=400)=>j({ok:false,error},status);
const ok=(extra={})=>j({ok:true,...extra});
const enc=new TextEncoder(), hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const clean=(s,n)=>typeof s==='string'?s.trim().slice(0,n):'';
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const timeOK=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const localDate=(days=0)=>new Date(Date.now()-3*3600000+days*86400000).toISOString().slice(0,10);
const dow=s=>new Date(s+'T12:00:00Z').getUTCDay()||7;
const za=['caballito','ramos-mejia'], topics=['cancellation','schedule','holiday','event','reminder'];
const stmt=(db,q,...a)=>db.prepare(q).bind(...a), first=(db,q,...a)=>stmt(db,q,...a).first(), all=async(db,q,...a)=>(await stmt(db,q,...a).all()).results, run=(db,q,...a)=>stmt(db,q,...a).run();
const arr=(v,allowed)=>Array.isArray(v)?[...new Set(v.filter(x=>allowed.includes(x)))]:[];
export async function passwordHash(password,salt=random()){
 const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
 return salt+':'+hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:100000},key,256));
}
async function verify(p,hash){const h=await passwordHash(p,hash.split(':')[0]);let diff=h.length^hash.length;for(let i=0;i<h.length;i++)diff|=h.charCodeAt(i)^hash.charCodeAt(i);return diff===0;}
const goodPassword=p=>typeof p==='string'&&p.length>=12&&p.length<=256;
async function limited(db,key,max,seconds=60){
 const bucket=Math.floor(Date.now()/1000/seconds);
 const r=await first(db,'INSERT INTO request_limits VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN bucket=excluded.bucket THEN count+1 ELSE 1 END,bucket=excluded.bucket RETURNING count',key,bucket);
 return r.count>max;
}
async function account(db,u){return {usuario:u.username,rol:u.role,sedes:u.role==='admin'?za:(await all(db,'SELECT venue_id FROM staff_venues WHERE staff_id=?',u.id)).map(x=>x.venue_id),principal:false};}
async function session(db,token){
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return null;
 const row=await first(db,'SELECT staff.* FROM sessions JOIN staff ON staff.id=staff_id WHERE token_hash=? AND expires_at>unixepoch() AND active=1',await digest(token));
 return row?{...await account(db,row),id:row.id,hash:row.password_hash}:null;
}
// D1 jobs are inserted in the same transaction as the class/event change.
function queue(db,{topic,venue,classId=null,key,title,body,due=Math.floor(Date.now()/1000)}){
 return stmt(db,`INSERT OR IGNORE INTO notification_jobs(id,subscription_id,dedupe_key,payload,due_at)
 SELECT lower(hex(randomblob(16))),s.id,?,?,? FROM subscriptions s
 JOIN subscription_topics t ON t.subscription_id=s.id AND t.topic=?
 WHERE (? IS NULL OR EXISTS(SELECT 1 FROM subscription_venues v WHERE v.subscription_id=s.id AND v.venue_id=?))
 AND (? IS NULL OR EXISTS(SELECT 1 FROM subscription_classes c WHERE c.subscription_id=s.id AND c.class_id=?))`,
 key,JSON.stringify({title,body,url:'/'}),due,topic,venue,venue,classId,classId);
}
async function messages(db,env){
 if(!env.EMAIL||!env.CONTACTO_EMAIL||!env.REMITENTE)return;
 const rows=await all(db,"SELECT * FROM contact_messages WHERE notification_status='pending' ORDER BY created_at LIMIT 3");
 for(const m of rows){try{
 await env.EMAIL.send({from:env.REMITENTE,to:env.CONTACTO_EMAIL,subject:'Consulta Jitsu Argentina',text:[m.name,m.email,m.venue,m.message].join('\n')});
 await run(db,"UPDATE contact_messages SET notification_status='sent' WHERE id=?",m.id);
 }catch{console.warn('Aviso de consulta pendiente');break;}}
}
async function scheduled(env){
 const db=env.DB;if(!db)return;
 const today=localDate(),tomorrow=localDate(1);
 await run(db,'DELETE FROM sessions WHERE expires_at<=unixepoch()');
 // Rate-limit buckets have different durations; only remove old keys by their own bucket scale.
 await run(db,"DELETE FROM request_limits WHERE (key LIKE 'login:%' AND bucket<?) OR (key LIKE 'public:%' AND bucket<?)",Math.floor(Date.now()/900000)-2,Math.floor(Date.now()/60000)-2);
 for(const date of [today,tomorrow]){
 const classes=await all(db,'SELECT c.*,cc.status,cc.starts AS changed_start FROM classes c LEFT JOIN class_changes cc ON cc.class_id=c.id AND cc.date=? WHERE weekday=? AND active=1',date,dow(date));
 for(const c of classes){
 const holiday=holidays.dias.find(x=>x.fecha===date&&x.sedes.includes(c.venue_id));
 const starts=c.changed_start||c.starts, begin=Date.parse(date+'T'+starts+':00-03:00')/1000;
 if(begin<=Date.now()/1000)continue;
 if(holiday&&(!c.status||c.status==='cancelled')){
 if(begin-Date.now()/1000<=86400)await queue(db,{topic:'holiday',venue:c.venue_id,classId:c.id,key:'holiday:'+c.id+':'+date,title:'Feriado · '+date,body:holiday.nombre+' — sin clase',due:Math.floor(Date.now()/1000)}).run();
 }else if(c.status!=='cancelled'&&begin-Date.now()/1000<=3600){
 await queue(db,{topic:'reminder',venue:c.venue_id,classId:c.id,key:'reminder:'+c.id+':'+date,title:'Recordatorio de clase',body:date+' · '+starts+' · '+c.venue_id}).run();
 }
 }}
 if(env.VAPID_PRIVATE_JWK&&env.VAPID_PUBLIC_KEY&&env.VAPID_SUBJECT){
 const jobs=await all(db,`SELECT j.*,s.endpoint,s.p256dh,s.auth FROM notification_jobs j JOIN subscriptions s ON s.id=j.subscription_id WHERE j.status='pending' AND j.due_at<=unixepoch() ORDER BY j.due_at LIMIT 8`);
 for(const job of jobs){
 const claimed=await first(db,"UPDATE notification_jobs SET due_at=unixepoch()+120 WHERE id=? AND status='pending' AND due_at<=unixepoch() RETURNING id",job.id);if(!claimed)continue;
 try{const response=await sendPush(job,job.payload,env);
 if(response.status===404||response.status===410){await run(db,'DELETE FROM subscriptions WHERE id=?',job.subscription_id);continue;}
 if(!response.ok)throw Error('push failed');
 await run(db,"UPDATE notification_jobs SET status='sent' WHERE id=?",job.id);
 }catch{await run(db,"UPDATE notification_jobs SET attempts=attempts+1,status=CASE WHEN attempts>=4 THEN 'failed' ELSE 'pending' END,due_at=unixepoch()+300*(attempts+1) WHERE id=?",job.id);}
 }}
 await messages(db,env);
 await run(db,"DELETE FROM notification_jobs WHERE status!='pending' AND due_at<unixepoch()-2592000");
}
// Downloadable calendar reflects the next 12 weeks, including exceptions.
const dateStamp=(d,h)=>new Date(d+'T'+h+':00-03:00').toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
const icsText=s=>String(s).replaceAll('\\','\\\\').replace(/\r?\n/g,'\\n').replaceAll(',','\\,').replaceAll(';','\\;');
async function calendar(db,venue){
 const since=localDate(), until=localDate(84);
 const classes=await all(db,'SELECT * FROM classes WHERE venue_id=? AND active=1',venue);
 const changes=await all(db,'SELECT cc.* FROM class_changes cc JOIN classes c ON c.id=cc.class_id WHERE venue_id=? AND date BETWEEN ? AND ?',venue,since,until);
 const events=await all(db,'SELECT * FROM events WHERE (venue_id=? OR venue_id IS NULL) AND date BETWEEN ? AND ?',venue,since,until);
 const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
 const out=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Jitsu Argentina//Clases//ES','CALSCALE:GREGORIAN'];
 function append(id,date,starts,ends,title){
 out.push('BEGIN:VEVENT','UID:'+id+'@jitsuargentina.com.ar','DTSTAMP:'+stamp,'DTSTART:'+dateStamp(date,starts),'DTEND:'+dateStamp(date,ends),'SUMMARY:'+icsText(title),'END:VEVENT');}
 for(let day=0;day<84;day++){
 const date=localDate(day);
 for(const c of classes.filter(c=>c.weekday===dow(date))){
 const change=changes.find(x=>x.class_id===c.id&&x.date===date);
 const holiday=holidays.dias.some(x=>x.fecha===date&&x.sedes.includes(venue));
 if(change?.status==='cancelled'||holiday&&!change)continue;
 append(c.id+'-'+date,date,change?.starts||c.starts,change?.ends||c.ends,'Jiu Jitsu · '+venue);}
 }
 for(const e of events)append(e.id,e.date,e.starts,e.ends,e.title);
 out.push('END:VCALENDAR','');
 return new Response(out.join('\r\n'),{headers:{'Content-Type':'text/calendar; charset=utf-8','Cache-Control':'no-store','Content-Disposition':'attachment; filename="'+venue+'.ics"'}});
}
export default {scheduled(_event,env,ctx){ctx.waitUntil(scheduled(env));},async fetch(req,env,ctx){
 const url=new URL(req.url),db=env.DB;
 const cal=url.pathname.match(/^\/calendario\/(caballito|ramos-mejia)\.ics$/);
 if(cal&&db&&req.method==='GET'){try{return await calendar(db,cal[1]);}catch{return bad('servidor',500);}}
 if(url.pathname!=='/api/clases')return env.ASSETS.fetch(req);
 if(!db)return bad('sin-configurar',503);
 try {
 if(req.method==='GET'){
 const cambios=await all(db,"SELECT date AS fecha,venue_id AS sede,status!='cancelled' AS hay_clase,class_changes.starts AS inicio,class_changes.ends AS fin FROM class_changes JOIN classes ON classes.id=class_changes.class_id WHERE date>=?",localDate(-7));
 const eventos=await all(db,"SELECT id,coalesce(venue_id,'otro') AS sede,title AS titulo,date AS fecha,starts AS inicio,ends AS fin,detail AS detalle,location AS lugar,owner AS por FROM events WHERE date>=? ORDER BY date,starts",localDate(-1));
 return ok({cambios:cambios.map(x=>({...x,hay_clase:!!x.hay_clase})),eventos,clases:await all(db,'SELECT * FROM classes WHERE active=1 ORDER BY weekday,starts'),vapid:env.VAPID_PUBLIC_KEY||''});
 }
 if(req.method!=='POST')return bad('metodo',405);
 if(req.headers.get('Origin')!==url.origin)return bad('origen',403);
 if(Number(req.headers.get('Content-Length'))>16000)return bad('tamano',413);
 const reader=req.body?.getReader(); if(!reader)return bad('formato');
 const decoder=new TextDecoder();let raw='',size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16000){await reader.cancel();return bad('tamano',413);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();
 let d;try{d=JSON.parse(raw)}catch{return bad('formato')}
 if(!d||typeof d!=='object'||Array.isArray(d))return bad('formato');
 const ip=await digest(req.headers.get('CF-Connecting-IP')||'local');
 if(d.accion==='contacto'){
 if(d.sitio)return ok();
 if(await limited(db,'public:'+ip,8))return bad('limite',429);
 const nombre=clean(d.nombre,100),email=clean(d.email,150),mensaje=clean(d.mensaje,3000),sede=clean(d.sede,40);
 if(!nombre||!mensaje||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))return bad('datos');
 const r=await first(db,"INSERT INTO contact_messages(id,name,email,message,venue) SELECT ?,?,?,?,? WHERE (SELECT count(*) FROM contact_messages WHERE created_at>unixepoch()-3600)<30 RETURNING id",crypto.randomUUID(),nombre,email,mensaje,sede);
 if(!r)return bad('limite',429);return ok();
 }
 if(d.accion==='suscribir'||d.accion==='desuscribir'){
 if(await limited(db,'public:'+ip,15))return bad('limite',429);
 if(typeof d.gestion!=='string'||!/^[a-f0-9]{64}$/.test(d.gestion))return bad('datos');
 const hash=await digest(d.gestion);
 const old=await first(db,'SELECT id FROM subscriptions WHERE management_token_hash=?',hash);
 if(d.accion==='desuscribir'){if(old)await run(db,'DELETE FROM subscriptions WHERE id=?',old.id);return ok();}
 if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_JWK)return bad('sin-configurar',503);
 const p=d.push||{},keys=p.keys||{};
 if(!endpointOK(p.endpoint)||typeof keys.p256dh!=='string'||typeof keys.auth!=='string')return bad('datos');
 try{if(un64(keys.p256dh).length!==65||un64(keys.auth).length!==16)return bad('datos');await crypto.subtle.importKey('raw',un64(keys.p256dh),{name:'ECDH',namedCurve:'P-256'},false,[]);}catch{return bad('datos');}
 const classes=await all(db,'SELECT id,venue_id FROM classes WHERE active=1');
 const ids=arr(d.clases,classes.map(c=>c.id)), venues=arr(d.sedes,za), types=arr(d.temas,topics);
 if(!venues.length||!types.length)return bad('datos');
 if(ids.some(id=>!venues.includes(classes.find(c=>c.id===id).venue_id)))return bad('datos');
 const id=old?.id||crypto.randomUUID();
 const conflict=await first(db,'SELECT id FROM subscriptions WHERE endpoint=?',p.endpoint);
 if(conflict&&conflict.id!==id)return bad('suscripcion-ocupada',409);
 await db.batch([stmt(db,'INSERT INTO subscriptions(id,management_token_hash,endpoint,p256dh,auth) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET endpoint=excluded.endpoint,p256dh=excluded.p256dh,auth=excluded.auth',id,hash,p.endpoint,keys.p256dh,keys.auth),
 ...['subscription_classes','subscription_venues','subscription_topics'].map(table=>stmt(db,'DELETE FROM '+table+' WHERE subscription_id=?',id)),
 stmt(db,"DELETE FROM notification_jobs WHERE subscription_id=? AND status='pending'",id),
 ...ids.map(x=>stmt(db,'INSERT INTO subscription_classes VALUES(?,?)',id,x)),
 ...venues.map(x=>stmt(db,'INSERT INTO subscription_venues VALUES(?,?)',id,x)),
 ...types.map(x=>stmt(db,'INSERT INTO subscription_topics VALUES(?,?)',id,x))]);return ok();
 }
 if(d.accion==='ingresar'){
 const usuario=clean(d.usuario,30),password=d.clave;
 if(!usuario||typeof password!=='string'||password.length>256)return bad('credenciales',401);
 if(await limited(db,'login:'+ip,12,900)||await limited(db,'login:user:'+await digest(usuario.toLowerCase()),10,900))return bad('bloqueado',429);
 const u=await first(db,'SELECT * FROM staff WHERE username=? AND active=1',usuario);
 if(!await verify(password,u?.password_hash||'dummy:'+ '0'.repeat(64))||!u)return bad('credenciales',401);
 const token=random();await run(db,'INSERT INTO sessions VALUES(?,?,unixepoch()+21600)',await digest(token),u.id);return ok({token,...await account(db,u)});
 }
 const s=await session(db,d.token);if(!s)return bad('sesion',401);
 const admin=s.rol==='admin';
 if(d.accion==='sesion')return ok({usuario:s.usuario,rol:s.rol,sedes:s.sedes,principal:false});
 if(d.accion==='salir'){await run(db,'DELETE FROM sessions WHERE token_hash=?',await digest(d.token));return ok();}
 if(d.accion==='guardar'){
 if(!dateOK(d.fecha)||d.fecha<localDate()||typeof d.hay_clase!=='boolean')return bad('datos');
 if(!s.sedes.includes(d.sede))return bad('permiso',403);
 const c=await first(db,'SELECT * FROM classes WHERE venue_id=? AND weekday=? AND active=1',d.sede,dow(d.fecha));if(!c)return bad('datos');
 const rescheduled=d.hay_clase&&(d.inicio!=null||d.fin!=null);
 if(rescheduled&&(!timeOK(d.inicio)||!timeOK(d.fin)||d.inicio>=d.fin))return bad('datos');
 const status=d.hay_clase?(rescheduled?'rescheduled':'scheduled'):'cancelled', start=rescheduled?d.inicio:null,end=rescheduled?d.fin:null;
 const prev=await first(db,'SELECT * FROM class_changes WHERE class_id=? AND date=?',c.id,d.fecha);
 if(prev?.status===status&&prev.starts===start&&prev.ends===end)return ok();
 const key=crypto.randomUUID();
 await db.batch([stmt(db,"DELETE FROM notification_jobs WHERE status='pending' AND dedupe_key=?",'reminder:'+c.id+':'+d.fecha),stmt(db,'INSERT INTO class_changes(class_id,date,status,starts,ends) VALUES(?,?,?,?,?) ON CONFLICT(class_id,date) DO UPDATE SET status=excluded.status,starts=excluded.starts,ends=excluded.ends',c.id,d.fecha,status,start,end),
 queue(db,{topic:d.hay_clase?'schedule':'cancellation',venue:c.venue_id,classId:c.id,key,title:d.hay_clase?'Clase actualizada':'Clase cancelada',body:d.fecha+' · '+c.venue_id+(d.hay_clase?' · '+(start||c.starts)+' a '+(end||c.ends):'')})]);return ok();
 }
 if(d.accion==='horario_semanal'){
 const c=await first(db,'SELECT * FROM classes WHERE id=? AND active=1',clean(d.id,60));
 if(!c)return bad('datos');if(!s.sedes.includes(c.venue_id))return bad('permiso',403);
 if(!timeOK(d.inicio)||!timeOK(d.fin)||d.inicio>=d.fin)return bad('datos');
 if(c.starts===d.inicio&&c.ends===d.fin)return ok();
 await db.batch([stmt(db,'UPDATE classes SET starts=?,ends=? WHERE id=?',d.inicio,d.fin,c.id),queue(db,{topic:'schedule',venue:c.venue_id,classId:c.id,key:crypto.randomUUID(),title:'Nuevo horario semanal',body:c.venue_id+' · día '+c.weekday+' · '+d.inicio+' a '+d.fin})]);return ok();
 }
 if(d.accion==='evento_guardar'||d.accion==='evento_borrar'){
 const e=d.evento||{},id=d.accion==='evento_borrar'?d.id:e.id, old=id?await first(db,'SELECT * FROM events WHERE id=?',id):null;
 if(id&&!old)return bad('no-existe');
 if(old&&!admin&&(old.owner!==s.usuario||old.venue_id&&!s.sedes.includes(old.venue_id)))return bad('permiso',403);
 if(d.accion==='evento_borrar'){
 if(!old)return bad('datos');await db.batch([stmt(db,'DELETE FROM events WHERE id=?',id),...(old.venue_id===null&&!admin?s.sedes:[old.venue_id]).map(v=>queue(db,{topic:'event',venue:v,key:crypto.randomUUID(),title:'Evento cancelado',body:old.title+' · '+old.date}))]);return ok();
 }
 const venue=e.sede==='otro'?null:e.sede, title=clean(e.titulo,80),location=clean(e.lugar,120);
 if(venue!==null&&!s.sedes.includes(venue))return bad('permiso',403);
 if(!title||!dateOK(e.fecha)||e.fecha<localDate()||!timeOK(e.inicio)||!timeOK(e.fin)||e.inicio>=e.fin||(!venue&&!location))return bad('datos');
 const newId=id||crypto.randomUUID();
 await db.batch([stmt(db,'INSERT INTO events(id,venue_id,title,date,starts,ends,detail,owner,location) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET venue_id=excluded.venue_id,title=excluded.title,date=excluded.date,starts=excluded.starts,ends=excluded.ends,detail=excluded.detail,location=excluded.location',newId,venue,title,e.fecha,e.inicio,e.fin,clean(e.detalle,400),old?.owner||s.usuario,location),
 ...(venue===null&&!admin?s.sedes:[venue]).map(v=>queue(db,{topic:'event',venue:v,key:crypto.randomUUID(),title:old?'Evento actualizado':'Nuevo evento',body:title+' · '+e.fecha+' '+e.inicio})),...(old&&old.venue_id&&old.venue_id!==venue&&venue!==null?[queue(db,{topic:'event',venue:old.venue_id,key:crypto.randomUUID(),title:'Evento trasladado',body:title+' · '+e.fecha+' '+e.inicio})]:[])]);return ok({id:newId});
 }
 if(d.accion==='clave_cambiar'){
 if(!goodPassword(d.nueva)||typeof d.actual!=='string'||d.actual.length>256)return bad('clave-corta');
 if(!await verify(d.actual,s.hash))return bad('credenciales',401);
 await db.batch([stmt(db,'UPDATE staff SET password_hash=? WHERE id=?',await passwordHash(d.nueva),s.id),stmt(db,'DELETE FROM sessions WHERE staff_id=? AND token_hash!=?',s.id,await digest(d.token))]);return ok();
 }
 if(!admin)return bad('permiso',403);
 if(d.accion==='usuarios_listar'){
 const users=await all(db,'SELECT id,username,role FROM staff WHERE active=1 ORDER BY username');return ok({usuarios:await Promise.all(users.map(u=>account(db,u)))});
 }
 if(d.accion==='usuario_guardar'||d.accion==='usuario_borrar'){
 const name=clean(d.usuario,30);if(!/^[A-Za-z0-9._-]{3,30}$/.test(name))return bad('usuario-invalido');
 const u=await first(db,'SELECT * FROM staff WHERE username=?',name);
 if(d.accion==='usuario_borrar'){
 if(!u)return bad('no-existe');if(u.id===s.id)return bad('propio');
 await db.batch([stmt(db,'DELETE FROM sessions WHERE staff_id=?',u.id),stmt(db,'UPDATE staff SET active=0 WHERE id=?',u.id)]);return ok();
 }
 if(!['admin','sensei'].includes(d.rol)||u?.id===s.id&&d.rol!=='admin')return bad('permiso',403);
 const venues=d.rol==='admin'?za:arr(d.sedes,za);if(!venues.length)return bad('sin-sedes');
 if((!u||!u.active||d.clave)&&!goodPassword(d.clave))return bad('clave-corta');
 const id=u?.id||crypto.randomUUID(),hash=d.clave?await passwordHash(d.clave):u.password_hash;
 await db.batch([stmt(db,'INSERT INTO staff(id,username,password_hash,role,active) VALUES(?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET password_hash=excluded.password_hash,role=excluded.role,active=1',id,name,hash,d.rol),stmt(db,'DELETE FROM staff_venues WHERE staff_id=?',id),...venues.map(v=>stmt(db,'INSERT INTO staff_venues VALUES(?,?)',id,v)),stmt(db,'DELETE FROM sessions WHERE staff_id=? AND token_hash!=?',id,await digest(d.token))]);return ok();
 }
 if(d.accion==='mensajes_listar')return ok({mensajes:await all(db,'SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 100')});
 return bad('accion');
 }catch(e){console.error('API error',e?.name);return bad('servidor',500);}
}};
