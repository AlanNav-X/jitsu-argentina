import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {passwordHash} from './worker.mjs';

const name='jitsu-argentina-preview', user='alan.admin';
const {CLOUDFLARE_API_TOKEN:token,CLOUDFLARE_ACCOUNT_ID:account,PREVIEW_ADMIN_PASSWORD:password}=process.env;
if(process.env.GITHUB_REF!=='refs/heads/cloudflare-backend') throw Error('Solo se permite cloudflare-backend.');
if(!token||!account||!password) throw Error('Falta configurar CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID o PREVIEW_ADMIN_PASSWORD en GitHub Actions Secrets.');
if(!/^[a-f0-9]{32}$/i.test(account)) throw Error('CLOUDFLARE_ACCOUNT_ID tiene un formato inválido.');
if(password.length<12||password.length>256) throw Error('PREVIEW_ADMIN_PASSWORD debe tener entre 12 y 256 caracteres.');
const base='https://api.cloudflare.com/client/v4/accounts/'+account;
async function api(path,method='GET',body){
 const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const data=await r.json();
 if(!r.ok||!data.success) throw Error('Cloudflare '+method+' '+path.replace(account,'[account]')+' HTTP '+r.status+' códigos '+(data.errors||[]).map(e=>e.code).join(','));
 return data;
}
function command(cmd,args,extra={}){
 const env={...process.env,...extra}; delete env.PREVIEW_ADMIN_PASSWORD;
 const r=spawnSync(cmd,args,{stdio:'inherit',env});
 if(r.status!==0) throw Error(cmd+' falló: '+(r.status??r.error?.code));
}
function wrangler(...args){command('npx',['--no-install','wrangler',...args]);}
let db;
for(let page=1;;page++){
 const list=await api('/d1/database?per_page=100&page='+page);
 db=list.result.find(x=>x.name===name);
 if(db||list.result.length<100) break;
}
if(!db) {db=(await api('/d1/database','POST',{name})).result; console.log('D1 de prueba creada.');}
else console.log('D1 de prueba existente.');
if(db.name!==name||!db.uuid) throw Error('Base de prueba no identificada.');
command('node',['servidor/configurar-preview.mjs'],{D1_PREVIEW_ID:db.uuid});
const cfg=JSON.parse(fs.readFileSync('wrangler.preview.json','utf8'));
if(cfg.name!==name||cfg.d1_databases.length!==1||cfg.d1_databases[0].database_name!==name||cfg.d1_databases[0].database_id!==db.uuid||cfg.routes) throw Error('Configuración inesperada.');
const config=['--config','wrangler.preview.json'];
wrangler('d1','migrations','apply',name,'--remote',...config);
async function query(sql,params=[]){
 const result=(await api('/d1/database/'+db.uuid+'/query','POST',{sql,params})).result;
 if(!result[0]?.success) throw Error('Consulta D1 falló.');
 return result[0].results;
}
const existing=await query('SELECT role,active FROM staff WHERE username=?',[user]);
if(!existing.length){
 await query('INSERT INTO staff(id,username,password_hash,role) VALUES(?,?,?,?)',[crypto.randomUUID(),user,await passwordHash(password),'admin']);
 console.log('Administrador inicial creado.');
}else if(existing[0].role!=='admin'||!existing[0].active) throw Error('El usuario existente no es administrador activo; se conserva sin cambios.');
else console.log('Administrador existente conservado.');
wrangler('deploy',...config);
const secrets=(await api('/workers/scripts/'+name+'/secrets')).result.map(x=>x.name);
const keys=['VAPID_PRIVATE_JWK','VAPID_PUBLIC_KEY'];
if(keys.every(k=>!secrets.includes(k))){
 try{
  command('node',['servidor/crear-claves.mjs','vapid']);
  wrangler('secret','bulk','.vapid-preview.json',...config);
 }finally{fs.rmSync('.vapid-preview.json',{force:true});}
 console.log('Claves VAPID inicializadas.');
}else if(!keys.every(k=>secrets.includes(k))) throw Error('VAPID incompleto. No se rotan claves automáticamente.');
else console.log('Claves VAPID existentes conservadas.');
const subdomain=(await api('/workers/subdomain')).result.subdomain;
if(!/^[a-z0-9-]+$/.test(subdomain||'')) throw Error('Subdominio workers.dev no disponible.');
const url='https://'+name+'.'+subdomain+'.workers.dev';
async function check(path,options){
 const r=await fetch(url+path,options); return r;
}
let ready=false;
for(let attempt=0;attempt<8;attempt++){
 try{
  const r=await check('/api/clases');const d=await r.json();
  if(r.ok&&d.ok&&d.clases?.length&&d.vapid){ready=true;break;}
 }catch{}
 await new Promise(r=>setTimeout(r,5000));
}
if(!ready) throw Error('API de prueba o claves VAPID no disponibles.');
const homepage=await check('/');
if(!homepage.ok||!(await homepage.text()).includes('<html')) throw Error('Página de prueba no disponible.');
const cal=await check('/calendario/caballito.ics');
if(!cal.ok||!(await cal.text()).includes('BEGIN:VCALENDAR')) throw Error('Calendario no disponible.');
const post=async body=>{const r=await check('/api/clases',{method:'POST',headers:{Origin:url,'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};};
const auth=await post({accion:'ingresar',usuario:user,clave:password});
if(auth.status!==200||auth.data.rol!=='admin'||!auth.data.token) throw Error('Ingreso del administrador falló (HTTP '+auth.status+'). Si ya existía, conservamos su contraseña original.');
try{
 const profile=await post({accion:'sesion',token:auth.data.token});
 if(profile.status!==200||profile.data.rol!=='admin'||profile.data.sedes?.length!==2) throw Error('Permisos del administrador incorrectos.');
}finally{await post({accion:'salir',token:auth.data.token});}
console.log('Verificado: página, API D1, calendario, claves push, inicio de sesión y permisos del administrador.');
if(process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'### Entorno de prueba desplegado\n\n'+url+'\n\nVerificado: página, API D1, calendario, VAPID, inicio de sesión y permisos del administrador.\n');
