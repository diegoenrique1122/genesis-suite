// Real Auth/PostgREST in the isolated review project. No production test accounts.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { assertServedCandidate, servedApp } from './served-app.mjs';
// F7.4.B · Respuestas válidas para la interfaz base y para el cuestionario de selección (solo cambia cómo se responde).
import { choiceControl, choiceValue, choose, chosenLabel } from './questionnaire-ui.mjs';
// GENESIS_APP_URL: candidata publicada en Cloudflare (revisión) en lugar de vite local; se verifica antes de crear cuentas QA.
const SERVED = servedApp();
if (SERVED) console.log(`paquete servido ${SERVED.host} · commit ${(await assertServedCandidate(SERVED)).commit}`);
const api='https://tmavvpogmyhecocmhrtz.supabase.co',app=SERVED?.origin ?? 'http://127.0.0.1:5197';
const options={auth:{persistSession:false,autoRefreshToken:false}},pub=process.env.GENESIS_REVIEW_PUBLIC_KEY;
const admin=createClient(api,process.env.GENESIS_REVIEW_ADMIN_KEY,options);
const password=randomBytes(24).toString('base64url')+'A9!',run=randomBytes(4).toString('hex'),users=[];
const checked=r=>{if(r.error)throw Error(r.error.code+': '+r.error.message);return r.data;};
const pass=text=>console.log('PASS '+text);
let browser,dev;
async function actor(type,label){
 const email=`qa-locale-${label}-${run}@example.com`;
 const user=checked(await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{genesis_registration_type:type,full_name:'QA '+label}})).user;users.push(user.id);
 checked(await admin.from('users_master').update({account_status:'ACTIVE'}).eq('id',user.id));
 checked(await admin.from('user_preferences').upsert({user_id:user.id,preferred_locale:'es'},{onConflict:'user_id'}));
 const c=createClient(api,pub,options);checked(await c.auth.signInWithPassword({email,password}));return {id:user.id,email,c};
}
async function contains(page,text){await page.waitForFunction(text=>document.body.innerText.toLowerCase().includes(text.toLowerCase()),text);}
try{
 const coach=await actor('COACH','coach'),athlete=await actor('ATHLETE','athlete'),onboarding=await actor('ATHLETE','onboarding'),superadmin=await actor('COACH','admin'),legacy=await actor('ATHLETE','legacy');
 checked(await admin.from('users_master').update({role:'SUPER_ADMIN'}).eq('id',superadmin.id));
 const cp=checked(await admin.from('coaches_profile').update({b2b_plan:'ELITE',subscription_tier:'ELITE',theme_id:'light'}).eq('user_id',coach.id).select('id').single());
 const ap=checked(await admin.from('athletes_profile').update({coach_id:cp.id,full_name:'Atleta sin traducir',age:30,weight:80,height:175,gender:'Femenino',goal:'Ganancia Muscular',is_onboarded:true,legal_accepted:true,b2c_plan:'ELITE',routine_status:'APPROVED',coach_note:'Nota personal del coach: conservar',training_plan:[{day:1,title:'Rutina personal sin traducir',exercises:[{name:'Press personalizado',muscle:'Pecho',sets:1,reps:'8-10',rir:2,restSets:'90s'}]}],food_preferences:{proteins:['chicken'],carbs:['cream_rice'],fats:['avocado']}}).eq('user_id',athlete.id).select('id').single());
 const lp=checked(await admin.from('athletes_profile').update({coach_id:cp.id,full_name:'QA legacy',age:30,weight:80,height:175,gender:'Masculino',goal:'Ganancia Muscular',is_onboarded:true,legal_accepted:true,b2c_plan:'ELITE',custom_macros:{totals:{protein:150,carbs:200,fats:60},weekly_calendar:[{day:'Lunes',meal:'Comida personal',food:'Monday meal stays original',scale:'100 g',macros:'10 P',reason:'Razón del coach'}]}}).eq('user_id',legacy.id).select('id').single());
 checked(await admin.from('athlete_programs').insert({athlete_id:ap.id,coach_id:cp.id,package_tier:'ELITE',service_focus:'BOTH',status:'ACTIVE',duration_value:4,duration_unit:'WEEK',starts_at:new Date(Date.now()-86400000).toISOString(),ends_at:new Date(Date.now()+27*86400000).toISOString()}));
 const env={...process.env,VITE_SUPABASE_URL:api,VITE_SUPABASE_ANON_KEY:pub};delete env.GENESIS_REVIEW_ADMIN_KEY;
 dev=SERVED ? null : spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5197','--strictPort'],{env,stdio:'ignore'});
 for(let i=0;;i++){try{if((await fetch(app)).ok)break;}catch{}if(i>80)throw Error('Vite unavailable');await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({executablePath:['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)});
 const errors=[];
 async function login(who){const ctx=await browser.newContext({viewport:{width:1280,height:900},locale:'es-ES'});await ctx.route('https://*.supabase.co/**',r=>new URL(r.request().url()).origin===api?r.continue():r.abort());const page=await ctx.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.goto(app);await page.locator('input[type=email]').fill(who.email);await page.locator('input[type=password]').fill(password);await page.locator('button[type=submit]').click();await page.waitForURL(/\/(coach|client|super-admin)(\/onboarding)?$/);await page.waitForFunction(()=>document.documentElement.lang==='es');return page;}
 const pc=await login(coach),pa=await login(athlete),po=await login(onboarding),ps=await login(superadmin);
 // Use the actual settings screens to persist English, rather than overriding React state.
 await pc.goto(app+'/coach/settings');await pc.locator('select[aria-label="Idioma preferido"]').selectOption('en');await pc.getByRole('button',{name:'Save preferences',exact:true}).click();await pc.waitForFunction(()=>document.documentElement.lang==='en');
 assert.equal(checked(await coach.c.from('user_preferences').select('preferred_locale').eq('user_id',coach.id).single()).preferred_locale,'en');
 await pa.getByRole('button',{name:'Preferencias',exact:true}).click();let pref=pa.getByRole('dialog');await pref.getByRole('button',{name:'English',exact:true}).click();await pref.getByRole('button',{name:'Save preferences',exact:true}).click();await pa.waitForFunction(()=>document.documentElement.lang==='en');await pref.getByRole('button',{name:'Close',exact:true}).click();
 assert.equal(checked(await athlete.c.from('user_preferences').select('preferred_locale').eq('user_id',athlete.id).single()).preferred_locale,'en');pass('coach and athlete settings save English to the real account; document language updates');
 const route=async(page,path,text)=>{await page.goto(app+path);await page.waitForFunction(()=>document.documentElement.lang==='en');await contains(page,text);pass('English '+path);};
 await route(pc,'/coach','Global Athlete Radar');
 await route(pc,'/coach/client/'+ap.id,'Global protocol status');await contains(pc,'Female');await contains(pc,'Muscle gain');
 assert.equal(await pc.getByRole('combobox',{name:'Global protocol status',exact:true}).inputValue(),'APPROVED');
 const help=pc.getByTestId('protocol-status-help');await help.locator('summary').click();await contains(pc,'Versioned nutrition requires its own');
 await pc.goto(app+'/coach/client/'+ap.id+'?tab=history');await pc.waitForFunction(()=>document.documentElement.lang==='en');await contains(pc,'Statistics and history');await pc.getByTestId('athlete-statistics').locator(':scope > summary').click();await contains(pc,'Athlete statistics and history');/* F5.3 (0cd4a21) retiró «Distribución del estímulo» del historial: la atleta sin sesiones ve el aviso, en inglés */await contains(pc,'No sessions saved with this coach.');
 assert.ok(!(await pc.locator('body').innerText()).includes('Estado Global del Protocolo'));
 await pc.getByRole('button',{name:'Nutrition and display',exact:true}).click();await contains(pc,'Nutrition plan versions');await contains(pc,'Nutrition survey');
 await pc.getByRole('button',{name:'New draft',exact:true}).click();await contains(pc,'Plan title');await pc.getByRole('button',{name:'Save draft',exact:true}).click();await contains(pc,'Title is required');
 const types=pc.locator('select').filter({has:pc.locator('option[value="TRAINING_DAY"]')}).last();await types.selectOption('TRAINING_DAY');assert.equal(await types.inputValue(),'TRAINING_DAY');await contains(pc,'Training day');pass('nutrition editor labels/validation translate while canonical day types remain unchanged');
 await pc.goto(app+'/coach/client/'+lp.id+'?tab=nutrition');await contains(pc,'Weekly calendar editor');await pc.getByRole('button',{name:'Monday',exact:true}).click();assert.equal(await pc.locator('input[value="Monday meal stays original"]').count(),1);pass('English weekday labels preserve canonical Monday calendar filtering and coach-written food text');
 await route(pa,'/client/entrenamiento','Biomechanical matrix');await contains(pa,'Your coach’s note');await contains(pa,'Nota personal del coach: conservar');await contains(pa,'Rutina personal sin traducir');await contains(pa,'Press personalizado');
 await route(pa,'/client/arquitecto','Approved nutrition plan');await contains(pa,'Nutrition survey');await contains(pa,'Which goal would you like to agree on with your coach?');await pa.getByText('Previous survey preferences',{exact:true}).click();await contains(pa,'Chicken breast');
 // Desde F3 (Disciplina · Hoy) el formulario antiguo de hábitos ya no existe: se comprueba la pantalla nueva en inglés.
 await route(pa,'/client/disciplina','Discipline · Today');await contains(pa,'What is planned');await contains(pa,'Habits (optional)');
 await route(pa,'/client/womens-performance','Personal check-in');await contains(pa,'Perceived energy');await contains(pa,'Cramps');/* F6.2–F6.4 (2a5c54b) retiró «Consultar a mi entrenador»; «Historial privado» sigue en la página */await contains(pa,'Private history');
 await route(pa,'/chat','Global wall');
 // Verify the status values through the assigned coach's real control. Desde EVAL.2 (e2c0029) «Nuevo» ya no se ofrece cuando el protocolo avanzó (V9.1 de la continuidad): solo En auditoría y Aprobado.
 await pc.goto(app+'/coach/client/'+ap.id);const status=pc.getByRole('combobox',{name:'Global protocol status',exact:true});await status.waitFor();assert.equal(await status.locator('option[value="NEW"]').count(),0);
 for(const value of ['PENDING_AUDIT','APPROVED']){
  await status.selectOption(value);for(let i=0;i<40;i++){const current=checked(await coach.c.from('athletes_profile').select('routine_status').eq('id',ap.id).single());if(current.routine_status===value)break;await pc.waitForTimeout(100);}
  await pa.goto(app+'/client/entrenamiento');
  // «Send to coach for review» solo se ve con «Nuevo», que el coach ya no puede volver a elegir.
  if(value==='PENDING_AUDIT')await contains(pa,'Review pending');
  const complete=pa.getByRole('button',{name:value==='APPROVED'?/Complete day/:/Locked: awaiting coach review/});await complete.waitFor();assert.equal(await complete.isEnabled(),value==='APPROVED');
 }
 const requested=checked(await coach.c.rpc('genesis_goal_change',{p_athlete:ap.id,p_action:'REQUEST',p_note:'QA English assessment'}));await pa.goto(app+'/client');await contains(pa,'Proposed new goal');await contains(pa,'Awaiting athlete response');await contains(pa,'Muscle gain');const goals=await choiceControl(pa,'goal','Proposed new goal',{exact:true});await choose(goals,'FAT_LOSS');assert.equal(await choiceValue(goals),'FAT_LOSS');assert.equal(await chosenLabel(goals),'Fat loss while preserving muscle');checked(await coach.c.rpc('genesis_goal_change',{p_athlete:ap.id,p_action:'CANCEL',p_request:requested.request.id,p_revision:requested.request.revision,p_note:'QA complete'}));
 assert.equal(checked(await coach.c.from('athletes_profile').select('goal').eq('id',ap.id).single()).goal,'Ganancia Muscular');pass('PENDING_AUDIT/APPROVED preserve canonical values and control recording correctly (NEW no longer offered); goal unaffected');
 await pc.reload();await contains(pc,'Global protocol status');assert.equal(await pc.locator('html').getAttribute('lang'),'en');
 // Onboarding language selector now drives the whole questionnaire immediately.
 await po.waitForURL(/client\/onboarding/);await po.locator('select:has(option[value="en"])').selectOption('en');await contains(po,'Initial setup');await contains(po,'Coach invitation code');
 const gender=po.locator('select:has(option[value="Masculino"])');assert.equal(await gender.inputValue(),'Masculino');await contains(po,'Male');pass('onboarding translates in place, preserving stored sex values');
 checked(await admin.from('user_preferences').update({preferred_locale:'en'}).eq('user_id',superadmin.id));await ps.reload();await ps.waitForFunction(()=>document.documentElement.lang==='en');await contains(ps,'Athletes');await ps.getByRole('button',{name:/Settings/}).first().click();await contains(ps,'Global Authority and Branding');pass('Super Admin language restored from account preference');
 mkdirSync('.lab/localization-shots',{recursive:true});await pa.screenshot({path:'.lab/localization-shots/trainer-english.png',fullPage:true});await pc.screenshot({path:'.lab/localization-shots/coach-english.png',fullPage:true});await po.screenshot({path:'.lab/localization-shots/onboarding-english.png',fullPage:true});
 // Persist Spanish again and prove it is restored, without changing another account's preference.
 await pc.goto(app+'/coach/settings');await pc.locator('select[aria-label="Preferred language"]').selectOption('es');await pc.getByRole('button',{name:'Guardar preferencias',exact:true}).click();await pc.waitForFunction(()=>document.documentElement.lang==='es');await pc.goto(app+'/coach/client/'+ap.id);await contains(pc,'Estado Global del Protocolo');
 assert.equal(checked(await athlete.c.from('user_preferences').select('preferred_locale').eq('user_id',athlete.id).single()).preferred_locale,'en');assert.deepEqual(errors,[]);pass('Spanish restored, language isolated between accounts, no JavaScript exceptions');
}catch(error){for(const ctx of browser?.contexts()||[])for(const page of ctx.pages())console.log('DEBUG route '+page.url()+' '+(await page.locator('body').innerText()).slice(0,700));throw error;}
finally{await browser?.close();dev?.kill();for(const id of users.reverse())checked(await admin.auth.admin.deleteUser(id));pass('isolated fixtures removed');}
