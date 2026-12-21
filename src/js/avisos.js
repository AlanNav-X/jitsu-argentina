(function(){
 'use strict';
 const dialog=document.getElementById('avisos');if(!dialog)return;
 const form=document.getElementById('form-avisos'), state=document.getElementById('avisos-estado'), box=document.getElementById('avisos-clases');
 const key='jja-avisos-v1';
 const status=(s)=>{state.textContent=s;};
 const supported=()=> 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
 const post=async d=>{const r=await fetch('/api/clases',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});const o=await r.json();if(!o.ok)throw Error(o.error);return o;};
 const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt(0));
 const read=()=>{try{return JSON.parse(localStorage.getItem(key))||{};}catch{return {};}};
 const save=o=>localStorage.setItem(key,JSON.stringify(o));
 const days=['','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
 let config=null;
 async function load(){
  const data=await (await fetch('/api/clases')).json();
  if(!data.ok)throw Error('servidor');
  config=data;box.textContent='';const prefs=read();
  for(const c of data.clases){
   const label=document.createElement('label'), input=document.createElement('input');
   input.type='checkbox';input.name='clase';input.value=c.id;input.dataset.sede=c.venue_id;
   input.checked=(prefs.clases||[]).includes(c.id);label.append(input, ' '+(c.venue_id==='caballito'?'Caballito':'Ramos Mejía')+' · '+days[c.weekday]+' '+c.starts+'–'+c.ends);
   box.append(label);
  }
  if(prefs.temas)form.querySelectorAll('[name=tema]').forEach(x=>x.checked=prefs.temas.includes(x.value));
  if(!data.vapid)status('Los avisos todavía no están habilitados.');
  else if(!supported())status('Este navegador no admite avisos web. En iOS, usá la web desde la pantalla de inicio.');
  else status(prefs.gestion?'Podés actualizar tus preferencias o desactivar los avisos.':'Elegí al menos una clase y un tipo de aviso.');
 }
 document.querySelectorAll('[data-avisos]').forEach(b=>b.addEventListener('click',()=>{dialog.showModal();status('Cargando…');load().catch(()=>status('No se pudo cargar la configuración.'));}));
 dialog.querySelector('[data-cerrar-avisos]').addEventListener('click',()=>dialog.close());
 form.addEventListener('submit',async e=>{
  e.preventDefault(); const submit=form.querySelector('[type=submit]');submit.disabled=true;
  try{
   if(!supported()||!config?.vapid)throw Error('no-disponible');
   const selected=[...form.querySelectorAll('[name=clase]:checked')],clases=selected.map(x=>x.value),sedes=[...new Set(selected.map(x=>x.dataset.sede))],temas=[...form.querySelectorAll('[name=tema]:checked')].map(x=>x.value);
   if(!clases.length||!temas.length){status('Elegí una clase y al menos un tipo de aviso.');return;}
   if(await Notification.requestPermission()!=='granted'){status('El navegador no autorizó las notificaciones.');return;}
   const reg=await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;
   let push=await reg.pushManager.getSubscription();
   let gestion=read().gestion;
   if(!gestion){gestion=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');save({gestion});}
   if(!push)push=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(config.vapid+'='.repeat((4-config.vapid.length%4)%4))});
   await post({accion:'suscribir',gestion,push:push.toJSON(),clases,sedes,temas});
   save({gestion,clases,temas});status('Avisos activados en este dispositivo.');
  }catch{status('No se pudieron guardar los avisos. Revisá los permisos o probá más tarde.');}
  finally{submit.disabled=false;}
 });
 document.getElementById('avisos-baja').addEventListener('click',async e=>{
  e.target.disabled=true;
  try{const p=read();if(p.gestion)await post({accion:'desuscribir',gestion:p.gestion});
   if(supported()){const reg=await navigator.serviceWorker.getRegistration('/');const sub=await reg?.pushManager.getSubscription();if(sub)await sub.unsubscribe();}
   localStorage.removeItem(key);status('Avisos desactivados.');
  }catch{status('No se pudo confirmar la baja. Volvé a intentar.');}finally{e.target.disabled=false;}
 });
})();
