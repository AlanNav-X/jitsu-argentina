// Ejecutar en un entorno privado. No enviar estos archivos a GitHub.
import fs from 'node:fs';
import {b64} from './push.mjs';
import {passwordHash} from './worker.mjs';
const action=process.argv[2];
if(action==='vapid'){
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const jwk=await crypto.subtle.exportKey('jwk',pair.privateKey);
 const pub=b64(await crypto.subtle.exportKey('raw',pair.publicKey));
 fs.writeFileSync('.vapid-preview.json',JSON.stringify({VAPID_PRIVATE_JWK:JSON.stringify(jwk),VAPID_PUBLIC_KEY:pub}),{mode:0o600,flag:'wx'});
 console.log('Claves guardadas en .vapid-preview.json');
}else if(action==='admin'){
 const name=process.env.ADMIN_USUARIO;
 if(!/^[A-Za-z0-9._-]{3,30}$/.test(name||''))throw Error('Definí ADMIN_USUARIO.');
 const pw=process.env.ADMIN_CLAVE;
 if(!pw||pw.length<12||pw.length>256)throw Error('Definí ADMIN_CLAVE (mínimo 12 caracteres).');
 const hash=await passwordHash(pw);
 fs.writeFileSync('.admin-preview.sql',`INSERT INTO staff(id,username,password_hash,role) VALUES('${crypto.randomUUID()}','${name}','${hash}','admin');\n`,{mode:0o600,flag:'wx'});
 console.log('Alta guardada en .admin-preview.sql. La contraseña no está incluida.');
}else throw Error('Usá vapid o admin.');
