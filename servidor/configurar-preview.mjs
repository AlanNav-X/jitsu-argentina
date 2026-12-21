// Generate a Wrangler config for an isolated test Worker. No production name or database is used.
import fs from 'node:fs';
const id=process.env.D1_PREVIEW_ID;
if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id||'')) throw Error('Definí D1_PREVIEW_ID con el ID de la base de prueba.');
const cfg={name:'jitsu-argentina-preview',main:'servidor/worker.mjs',compatibility_date:'2026-12-21',
 assets:{directory:'dist',binding:'ASSETS',run_worker_first:['/api/*','/calendario/*'],not_found_handling:'404-page',html_handling:'auto-trailing-slash'},
 d1_databases:[{binding:'DB',database_name:'jitsu-argentina-preview',database_id:id,migrations_dir:'migrations'}],
 triggers:{crons:['*/5 * * * *']},vars:{VAPID_SUBJECT:'https://jitsuargentina.com.ar'}};
if(process.env.CONTACTO_EMAIL&&process.env.REMITENTE){
 cfg.send_email=[{name:'EMAIL',destination_address:process.env.CONTACTO_EMAIL}];
 cfg.vars.CONTACTO_EMAIL=process.env.CONTACTO_EMAIL;cfg.vars.REMITENTE=process.env.REMITENTE;
}
fs.writeFileSync('wrangler.preview.json',JSON.stringify(cfg,null,2)+'\n',{mode:0o600});
