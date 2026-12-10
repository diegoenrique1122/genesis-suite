import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { createNutritionPlanService, emptyDraftForm, emptyMeal, emptyItem } from '../../src/services/nutritionPlanService.js';
import { assertServedCandidate, servedApp } from './served-app.mjs';
// F7.4.B · Respuestas válidas para la interfaz base y para el cuestionario de selección (solo cambia cómo se responde).
import { answer, send } from './questionnaire-ui.mjs';
// GENESIS_APP_URL: candidata publicada en Cloudflare (revisión) en lugar de vite local; se verifica antes de crear cuentas QA.
const SERVED = servedApp();
if (SERVED) console.log(`paquete servido ${SERVED.host} · commit ${(await assertServedCandidate(SERVED)).commit}`);
const api='https://tmavvpogmyhecocmhrtz.supabase.co';
const options={auth:{persistSession:false,autoRefreshToken:false}};
if (!process.env.GENESIS_REVIEW_ADMIN_KEY || !process.env.GENESIS_REVIEW_PUBLIC_KEY) throw Error('Faltan claves del proyecto aislado de revisión');
const admin=createClient(api,process.env.GENESIS_REVIEW_ADMIN_KEY,options);
const pub=process.env.GENESIS_REVIEW_PUBLIC_KEY;
const password=randomBytes(24).toString('base64url')+'A9!';
const run=randomBytes(4).toString('hex');
function check(r){if(r.error)throw Error(r.error.code+': '+r.error.message);return r.data;}
async function actor(type,label){
 const email='qa-nutrition-'+label+'-'+run+'@example.com';
 const u=check(await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{genesis_registration_type:type,full_name:'QA '+label}})).user;
 check(await admin.from('users_master').update({account_status:'ACTIVE'}).eq('id',u.id).select('id').single());
 const c=createClient(api,pub,options);check(await c.auth.signInWithPassword({email,password}));return {id:u.id,c,email};
}
const coach=await actor('COACH','coach'),ath=await actor('ATHLETE','athlete'),other=await actor('COACH','other');
const cp=check(await admin.from('coaches_profile').update({b2b_plan:'ELITE',subscription_tier:'ELITE'}).eq('user_id',coach.id).select('id').single());
const ap=check(await admin.from('athletes_profile').update({coach_id:cp.id,full_name:'QA nutricion',age:30,weight:80,height:175,gender:'Masculino',goal:'Pérdida de Grasa',is_onboarded:true,legal_accepted:true,b2c_plan:'ELITE'}).eq('user_id',ath.id).select('id').single());
const survey=(who,args={})=>who.c.rpc('genesis_nutrition_survey',{p_athlete:ap.id,...args});
let initial=check(await survey(ath));
assert.equal(initial.pending,true);
const answers={goal:'Objetivo revisado',foods:'Pollo, arroz, avena, lentejas',allergies:'Ninguna',avoid:'Marisco',schedule:'08:00 y 14:00',meals:'2',activityLevel:'MODERATE',trainingSessions:'4'};
const answered=check(await survey(ath,{p_action:'SAVE',p_revision:initial.revision,p_answers:answers}));
assert.equal(answered.pending,false);
assert.equal(check(await survey(coach)).latest.answers.goal,'Objetivo revisado');
assert.equal((await survey(other)).error.code,'42501');
assert.ok((await survey(coach,{p_action:'SAVE',p_revision:1,p_answers:answers})).error);
const program=check(await admin.from('athlete_programs').insert({athlete_id:ap.id,coach_id:cp.id,package_tier:'ELITE',service_focus:'BOTH',status:'ACTIVE',duration_value:4,duration_unit:'WEEK',starts_at:new Date(Date.now()-86400000).toISOString(),ends_at:new Date(Date.now()+27*86400000).toISOString()}).select('id').single());
const service=createNutritionPlanService(coach.c);
const form={...emptyDraftForm(),title:'Plan nutricional QA '+run,timeZone:'UTC',startsOn:new Date().toISOString().slice(0,10),calories:'2000',protein:'120',carbs:'250',fat:'60',note:'QA revisión de encuesta',meals:[{...emptyMeal(),title:'Comida QA',localTime:'08:00',items:[{...emptyItem(),foodName:'Arroz QA',quantity:'100'}]}]};
let saved=await service.saveDraft({programId:program.id,form});
assert.equal(saved.ok,true,JSON.stringify(saved));
let state=await service.loadCoachState(ap.id), version=state.versions[0];
assert.equal((await service.submitDraft({programId:program.id,version})).ok,true);
state=await service.loadCoachState(ap.id); version=state.versions[0];
assert.equal((await service.reviewVersion({programId:program.id,version,decision:'APPROVED',note:'Revisado en QA'})).ok,true);
state=await service.loadCoachState(ap.id);version=state.versions[0];
assert.equal((await service.selectVersion({programId:program.id,plan:state.plan,version})).ok,true);
const effective=check(await ath.c.rpc('genesis_get_effective_nutrition_plan',{p_program_id:program.id,p_day_type:'EVERY_DAY'}));
assert.equal(effective.state,'EFFECTIVE');
assert.ok(JSON.stringify(effective).includes('Arroz QA'));
const reset=check(await survey(coach,{p_action:'RESET',p_revision:answered.revision}));
assert.equal(reset.pending,true);assert.equal(reset.revision,2);assert.equal(reset.latest.answers.foods,answers.foods);
assert.ok((await survey(ath,{p_action:'SAVE',p_revision:1,p_answers:answers})).error);
assert.equal(check(await ath.c.rpc('genesis_get_effective_nutrition_plan',{p_program_id:program.id,p_day_type:'EVERY_DAY'})).state,'EFFECTIVE');
console.log('PASS encuesta, acceso cruzado, borrador, revisión, aprobación, selección, plan efectivo y reinicio conservando el plan');


const app=SERVED?.origin ?? 'http://127.0.0.1:5195';
const environment={...process.env};
delete environment.GENESIS_REVIEW_ADMIN_KEY;
delete environment.GENESIS_REVIEW_PUBLIC_KEY;
const dev=SERVED ? null : spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5195','--strictPort'],{env:{...environment,VITE_SUPABASE_URL:api,VITE_SUPABASE_ANON_KEY:pub},stdio:'ignore'});
let browser;
try{
 for(let i=0;;i++){try{if((await fetch(app)).ok)break;}catch{} if(i>60)throw Error('Vite');await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({executablePath:['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)});
 async function pageFor(user){
  const ctx=await browser.newContext();
  await ctx.route('https://*.supabase.co/**',r=>new URL(r.request().url()).origin===api?r.continue():r.abort());
  const page=await ctx.newPage();await page.goto(app);
  await page.locator('input[type=email]').fill(user.email);await page.locator('input[type=password]').fill(password);await page.locator('button[type=submit]').click();
  await page.waitForURL(/\/(coach|client)$/);return page;
 }
 const athletePage=await pageFor(ath);
 await athletePage.goto(app+'/client/arquitecto');
 await athletePage.getByRole('heading',{name:'Encuesta nutricional',exact:true}).waitFor();
 await answer(athletePage,'goal','¿Qué objetivo quieres acordar con tu entrenador?','Objetivo corregido QA');
 await send(athletePage,{name:'Enviar respuestas al entrenador'});
 await athletePage.getByText('Respuestas enviadas al entrenador.',{exact:true}).waitFor();
 await athletePage.getByText('Arroz QA',{exact:true}).first().waitFor();
 const coachPage=await pageFor(coach);
 await coachPage.goto(app+'/coach/client/'+ap.id);
 await coachPage.getByRole('button',{name:'Nutrición y UI',exact:true}).click();
 await coachPage.getByText('Objetivo corregido QA',{exact:true}).waitFor();
 // EVAL: «Preparar propuesta semanal» se aclaró como «Crear borrador manual desde la encuesta» (misma precarga, no aprueba nada).
 assert.equal(await coachPage.getByRole('button',{name:'Preparar propuesta semanal'}).count(),0);
 await coachPage.getByRole('button',{name:'Crear borrador manual desde la encuesta',exact:true}).click();
 assert.ok(await coachPage.locator('input').evaluateAll(items=>items.some(input=>/pollo/i.test(input.value))));
 await coachPage.getByRole('button',{name:'Cancelar',exact:true}).click();
 // EVAL: «Solicitar actualización nutricional» (reabría la encuesta con RESET) se consolidó en «Actualizar evaluación» de General:
 // confirmación previa, una sola solicitud abierta, la encuesta no se reinicia y el plan vigente se conserva.
 assert.equal(await coachPage.getByRole('button',{name:'Solicitar actualización nutricional'}).count(),0);
 const surveyBefore=check(await survey(coach));
 await coachPage.getByTestId('survey-request-evaluation').click();
 await coachPage.getByTestId('reevaluation-compose').waitFor();
 await coachPage.getByTestId('reevaluation-review-request').click();
 await coachPage.getByTestId('reevaluation-confirm').waitFor();
 assert.equal(check(await coach.c.rpc('genesis_protocol_reevaluation',{p_athlete:ap.id})).request?.status??null,null,'no se envía antes de confirmar');
 await coachPage.getByTestId('reevaluation-send').click();
 await coachPage.getByText('Solicitud enviada.',{exact:false}).waitFor();
 const evaluation=check(await coach.c.rpc('genesis_protocol_reevaluation',{p_athlete:ap.id}));
 assert.equal(evaluation.request.status,'PENDING_ATHLETE');
 assert.deepEqual(evaluation.request.scopes,['NUTRITION']);
 const surveyAfter=check(await survey(coach));
 assert.equal(surveyAfter.revision,surveyBefore.revision);assert.equal(surveyAfter.pending,false);
 assert.equal(surveyAfter.latest.answers.goal,'Objetivo corregido QA');
 assert.equal(check(await ath.c.rpc('genesis_get_effective_nutrition_plan',{p_program_id:program.id,p_day_type:'EVERY_DAY'})).state,'EFFECTIVE');
 console.log('PASS interfaz del atleta, plan efectivo, prellenado y «Actualizar evaluación» sin reiniciar la encuesta ni el plan');
}finally{
 await browser?.close();dev?.kill();
 for(const user of [other,ath,coach]) check(await admin.auth.admin.deleteUser(user.id));
 console.log('PASS cuentas sintéticas eliminadas');
}
