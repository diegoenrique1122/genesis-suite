import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { assertServedCandidate, servedApp } from './served-app.mjs';
// GENESIS_APP_URL: candidata publicada en Cloudflare (revisión) en lugar de vite local; se verifica antes de crear cuentas QA.
const SERVED = servedApp();
if (SERVED) console.log(`paquete servido ${SERVED.host} · commit ${(await assertServedCandidate(SERVED)).commit}`);
const api='https://tmavvpogmyhecocmhrtz.supabase.co',app=SERVED?.origin ?? 'http://127.0.0.1:5198';
const opts={auth:{persistSession:false,autoRefreshToken:false}},pub=process.env.GENESIS_REVIEW_PUBLIC_KEY;
const admin=createClient(api,process.env.GENESIS_REVIEW_ADMIN_KEY,opts),password=randomBytes(24).toString('base64url')+'A9!',run=randomBytes(4).toString('hex'),users=[];
const check=r=>{if(r.error)throw Error(r.error.code+': '+r.error.message);return r.data;};
const pass=s=>console.log('PASS '+s);
let browser,dev;
async function actor(type,label){const email=`qa-exercise-${label}-${run}@example.com`,user=check(await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{genesis_registration_type:type,full_name:'QA '+label}})).user;users.push(user.id);check(await admin.from('users_master').update({account_status:'ACTIVE'}).eq('id',user.id));check(await admin.from('user_preferences').upsert({user_id:user.id,preferred_locale:'es'},{onConflict:'user_id'}));const c=createClient(api,pub,opts);check(await c.auth.signInWithPassword({email,password}));return {id:user.id,email,c};}
try{
 const coach=await actor('COACH','coach'),athlete=await actor('ATHLETE','athlete'),blank=await actor('ATHLETE','blank'),other=await actor('COACH','other');
 const cp=check(await admin.from('coaches_profile').update({b2b_plan:'ELITE',subscription_tier:'ELITE',theme_id:'light'}).eq('user_id',coach.id).select('id').single());
 const original={day:1,title:'Rutina original',exercises:[{name:'Press de Banca',muscle:'Pecho',sets:5,reps:'6-8',rir:3,restSets:'180s',execution:'Nota previa del coach'}]};
 async function profile(who,plan){return check(await admin.from('athletes_profile').update({coach_id:cp.id,full_name:'QA biblioteca '+who.email,age:30,weight:80,height:175,gender:'Masculino',goal:'Ganancia Muscular',is_onboarded:true,legal_accepted:true,b2c_plan:'ELITE',routine_status:'APPROVED',training_plan:plan}).eq('user_id',who.id).select('id').single());}
 const ap=await profile(athlete,[original]),bp=await profile(blank,null);
 for(const p of [ap,bp])check(await admin.from('athlete_programs').insert({athlete_id:p.id,coach_id:cp.id,package_tier:'ELITE',service_focus:'BOTH',status:'ACTIVE',duration_value:4,duration_unit:'WEEK',starts_at:new Date(Date.now()-86400000).toISOString(),ends_at:new Date(Date.now()+27*86400000).toISOString()}));
 check(await athlete.c.rpc('genesis_athlete_complete_training_session',{p_routine_day:1,p_time_zone:'America/Bogota',p_performance_data:{}}));
 const history=check(await athlete.c.from('athlete_training_sessions').select('*').eq('athlete_id',ap.id));assert.equal(history.length,1);
 const env={...process.env,VITE_SUPABASE_URL:api,VITE_SUPABASE_ANON_KEY:pub};delete env.GENESIS_REVIEW_ADMIN_KEY;
 dev=SERVED ? null : spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5198','--strictPort'],{env,stdio:'ignore'});
 for(let i=0;;i++){try{if((await fetch(app)).ok)break;}catch{}if(i>80)throw Error('Vite unavailable');await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({executablePath:['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)});
 const errors=[];
 async function login(who){const ctx=await browser.newContext({locale:'es-ES',viewport:{width:1280,height:900}});await ctx.route('https://*.supabase.co/**',r=>new URL(r.request().url()).origin===api?r.continue():r.abort());const page=await ctx.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.goto(app);await page.locator('input[type=email]').fill(who.email);await page.locator('input[type=password]').fill(password);await page.locator('button[type=submit]').click();await page.waitForURL(/\/(coach|client)$/);return page;}
 const pc=await login(coach),pa=await login(athlete);
 await pc.goto(app+'/coach/client/'+ap.id+'?tab=training');await pc.getByRole('button',{name:'Biblioteca de ejercicios',exact:true}).click();
 const library=pc.getByTestId('coach-exercise-library'),search=library.getByRole('searchbox');await search.fill('pecho');
 const results=library.getByTestId('catalog-exercise');assert.ok(await results.count()>10);assert.ok((await results.evaluateAll(es=>es.map(e=>e.dataset.muscle))).every(x=>x==='Pecho'));
 assert.equal(await library.getByRole('combobox',{name:'Grupo muscular',exact:true}).inputValue(),'Pecho');
 await library.getByRole('combobox',{name:'Zona o énfasis',exact:true}).selectOption('upper');assert.ok((await results.evaluateAll(es=>es.map(e=>e.dataset.region))).every(x=>x==='upper'));
 await library.getByRole('combobox',{name:'Equipo',exact:true}).selectOption('DUMBBELL');await library.getByRole('button',{name:'Añadir Press inclinado con mancuernas',exact:true}).click();
 let rows=pc.getByTestId('coach-exercise-row');assert.equal(await rows.count(),2);assert.equal(await library.getByRole('button',{name:'Añadir Press inclinado con mancuernas',exact:true}).isEnabled(),false);
 assert.deepEqual(check(await coach.c.from('athletes_profile').select('training_plan').eq('id',ap.id).single()).training_plan,[original]);pass('muscle inference, chest subdivisions/equipment, editable prefill and duplicate prevention; no write before save');
 await library.getByRole('button',{name:'Cerrar biblioteca',exact:true}).click();
 await rows.first().getByRole('button',{name:'Sustituir desde biblioteca',exact:true}).click();await search.fill('pecho inferior');
 await library.getByRole('button',{name:'Sustituir Press declinado con mancuernas',exact:true}).click();
 const row=rows.first();assert.equal(await row.locator('input').nth(1).inputValue(),'5');assert.equal(await row.locator('input').nth(2).inputValue(),'6-8');assert.equal(await row.locator('input').nth(3).inputValue(),'3');assert.equal(await row.locator('input').nth(4).inputValue(),'180s');
 await row.getByLabel('Indicaciones del ejercicio',{exact:true}).fill('Pausa controlada indicada por el coach.');
 await pc.getByRole('button',{name:'Guardar Override y Aprobar Protocolo General',exact:true}).click();
 let saved;for(let i=0;i<40;i++){saved=check(await coach.c.from('athletes_profile').select('training_plan').eq('id',ap.id).single()).training_plan;if(saved[0].exercises.length===2)break;await pc.waitForTimeout(100);}
 assert.equal(saved[0].exercises[0].name,'Press declinado con mancuernas');assert.equal(saved[0].exercises[0].muscle_region,'lower');assert.equal(saved[0].exercises[0].equipment,'Mancuernas');assert.ok(saved[0].exercises[0].catalog_id);assert.equal(saved[0].exercises[0].sets,5);
 assert.deepEqual(check(await athlete.c.from('athlete_training_sessions').select('*').eq('athlete_id',ap.id)),history);pass('replacement preserves coach dosing, approved routine persists full metadata and prior session snapshot is unchanged');
 await pc.reload();rows=pc.getByTestId('coach-exercise-row');await rows.first().waitFor();assert.equal(await rows.count(),2);
 await pa.goto(app+'/client/entrenamiento');await pa.getByRole('heading',{name:'Press declinado con mancuernas',exact:true}).waitFor();await pa.getByText('Pausa controlada indicada por el coach.',{exact:true}).waitFor();pass('coach reload and athlete view show saved exercise and instructions');
 // Manual name edits invalidate library identity instead of silently retaining a false classification.
 await rows.nth(1).getByRole('textbox',{name:'Nombre del ejercicio 2',exact:true}).fill('Variante personal QA');assert.equal(await rows.nth(1).getByRole('combobox',{name:'Grupo muscular del ejercicio 2',exact:true}).inputValue(),'Personalizado');
 await pc.reload();await rows.first().waitFor();assert.equal(await rows.nth(1).getByRole('textbox',{name:'Nombre del ejercicio 2',exact:true}).inputValue(),'Press inclinado con mancuernas');pass('custom edit clears catalog identity; unsaved edits do not overwrite approved routine');
 await pc.getByRole('button',{name:'Biblioteca de ejercicios',exact:true}).click();await search.fill('variante-que-no-existe');await library.getByText('No hay coincidencias. Cambia los filtros o crea un ejercicio personalizado.',{exact:true}).waitFor();await library.getByRole('button',{name:'Crear ejercicio personalizado',exact:true}).click();assert.equal(await rows.count(),3);
 await rows.nth(2).getByRole('button',{name:'Quitar ejercicio 3',exact:true}).click();assert.equal(await rows.count(),2);
 await pc.getByRole('button',{name:'Biblioteca de ejercicios',exact:true}).click();await search.fill('pecho');await pc.setViewportSize({width:390,height:844});assert.ok(await pc.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 mkdirSync('.lab/exercise-library-shots',{recursive:true});await pc.screenshot({path:'.lab/exercise-library-shots/mobile.png',fullPage:true});await search.focus();await pc.keyboard.press('Escape');assert.equal(await library.count(),0);pass('empty results, custom exercise, removal, mobile width and Escape closure');
 // The coach can build a routine before the athlete generates one; no blank day may be approved.
 await pc.setViewportSize({width:1280,height:900});await pc.goto(app+'/coach/client/'+bp.id+'?tab=training');await pc.getByRole('button',{name:'Preparar rutina desde biblioteca',exact:true}).click();await library.waitFor();
 await pc.getByRole('button',{name:'Guardar Override y Aprobar Protocolo General',exact:true}).click();assert.equal(check(await coach.c.from('athletes_profile').select('training_plan').eq('id',bp.id).single()).training_plan,null);
 await search.fill('triceps');await library.getByRole('button',{name:'Añadir Jalón de tríceps en polea',exact:true}).click();await library.getByRole('button',{name:'Cerrar biblioteca',exact:true}).click();await pc.getByRole('button',{name:'Guardar Override y Aprobar Protocolo General',exact:true}).click();
 for(let i=0;i<40;i++){const plan=check(await coach.c.from('athletes_profile').select('training_plan').eq('id',bp.id).single()).training_plan;if(plan?.[0]?.exercises?.length)break;await pc.waitForTimeout(100);}
 assert.equal(check(await coach.c.from('athletes_profile').select('training_plan').eq('id',bp.id).single()).training_plan[0].exercises[0].muscle,'Tríceps');pass('coach-first routine creation works and empty-day approval is blocked');
 // Language is presentation only; saved names and catalog identifiers remain canonical.
 check(await admin.from('user_preferences').update({preferred_locale:'en'}).in('user_id',[coach.id,athlete.id]));await pc.reload();await pc.getByRole('button',{name:'Exercise library',exact:true}).click();await search.fill('chest');await library.getByRole('button',{name:'Add Incline dumbbell bench press',exact:true}).waitFor();await pc.screenshot({path:'.lab/exercise-library-shots/english.png',fullPage:true});
 await pa.reload();await pa.getByRole('heading',{name:'Decline dumbbell bench press',exact:true}).waitFor();pass('ES/EN catalog and athlete names localize without changing stored exercise names');
 // Desde F0 (c2c659d) Evolución y Élite editan rutinas; solo Ignición queda bloqueado (planDefinitions.trainingOverride).
 check(await admin.from('coaches_profile').update({b2b_plan:'IGNICION',subscription_tier:'IGNICION'}).eq('id',cp.id));await pc.reload();await pc.getByText('Override locked',{exact:true}).waitFor();assert.equal(await pc.getByRole('button',{name:'Exercise library',exact:true}).isEnabled(),false);
 assert.equal(check(await other.c.from('athletes_profile').select('id').eq('id',ap.id)).length,0);assert.deepEqual(errors,[]);pass('plan editing gate (Ignición locked, F0 rule), foreign coach isolation and no JavaScript errors');
}catch(error){for(const ctx of browser?.contexts()||[])for(const page of ctx.pages())console.log('DEBUG '+page.url()+' '+(await page.locator('body').innerText()).slice(0,650));throw error;}
finally{await browser?.close();dev?.kill();for(const id of users.reverse())check(await admin.auth.admin.deleteUser(id));pass('isolated test accounts removed');}
