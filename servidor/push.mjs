// RFC 8291 (aes128gcm) and RFC 8292 (VAPID). Push endpoints must be known providers.
const enc = new TextEncoder();
export const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
export const un64 = s => Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const concat = (...parts) => {const a=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let i=0;for(const p of parts){a.set(p,i);i+=p.length;}return a;};
export function endpointOK(value){
 try{const u=new URL(value);return value.length<=2048 && u.protocol==='https:' && !u.username&&!u.password&&!u.port&&!u.hash &&
 ['fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com','web.push.apple.com','wns.windows.com'].some(h=>u.hostname===h || (h==='wns.windows.com'&&u.hostname.endsWith('.'+h)));}catch{return false;}
}
async function hkdf(ikm,salt,info,n){
 const k=await crypto.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']);
 return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},k,n*8));
}
export async function encrypt(subscription,payload){
 const ua=un64(subscription.p256dh),auth=un64(subscription.auth);
 const peer=await crypto.subtle.importKey('raw',ua,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const ephemeral=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const server=new Uint8Array(await crypto.subtle.exportKey('raw',ephemeral.publicKey));
 const shared=await crypto.subtle.deriveBits({name:'ECDH',public:peer},ephemeral.privateKey,256);
 const ikm=await hkdf(shared,auth,concat(enc.encode('WebPush: info\0'),ua,server),32);
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const cek=await hkdf(ikm,salt,enc.encode('Content-Encoding: aes128gcm\0'),16);
 const nonce=await hkdf(ikm,salt,enc.encode('Content-Encoding: nonce\0'),12);
 const key=await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']);
 const plaintext=concat(enc.encode(payload),new Uint8Array([2]));
 if(plaintext.length>3993)throw Error('push payload too large');
 const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},key,plaintext));
 return concat(salt,new Uint8Array([0,0,16,0,65]),server,ciphertext);
}
export async function sendPush(s,payload,env){
 if(!endpointOK(s.endpoint))throw Error('Invalid push endpoint');
 const jwk=JSON.parse(env.VAPID_PRIVATE_JWK);
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const token=b64(enc.encode(JSON.stringify({typ:'JWT',alg:'ES256'})))+'.'+b64(enc.encode(JSON.stringify({aud:new URL(s.endpoint).origin,exp:Math.floor(Date.now()/1000)+3600,sub:env.VAPID_SUBJECT})));
 const sig=b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,enc.encode(token)));
 return fetch(s.endpoint,{method:'POST',redirect:'error',headers:{Authorization:'vapid t='+token+'.'+sig+', k='+env.VAPID_PUBLIC_KEY,TTL:'86400','Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream'},body:await encrypt(s,payload)});
}
