// Isolated review only. Credentials arrive through environment variables; no production fixtures.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { createNutritionPlanService, emptyDraftForm } from '../../src/services/nutritionPlanService.js';
import { assertServedCandidate, servedApp } from './served-app.mjs';
// F7.4.B · Respuestas válidas para la interfaz base y para el cuestionario de selección (solo cambia cómo se responde).
import { answer, choiceControl, choose, send } from './questionnaire-ui.mjs';
// GENESIS_APP_URL: candidata publicada en Cloudflare (revisión) en lugar de vite local; se verifica antes de crear cuentas QA.
const SERVED = servedApp();
const SERVED_BUNDLE = SERVED ? await assertServedCandidate(SERVED) : null;
if (SERVED) console.log(`paquete servido ${SERVED.host} · commit ${SERVED_BUNDLE.commit} · VAPID pública ${SERVED_BUNDLE.pushPublicKey ? 'sí' : 'no'}`);
// Push del dispositivo: con clave VAPID pública el botón «Activar» queda disponible; sin ella (revisión) debe quedar deshabilitado
// con el aviso de configuración pendiente. Esto NO acepta push: solo comprueba el comportamiento previsto de cada entorno.
const PUSH_CONFIGURED = SERVED ? SERVED_BUNDLE.pushPublicKey : Boolean(process.env.GENESIS_QA_VAPID_PUBLIC);
const api = 'https://tmavvpogmyhecocmhrtz.supabase.co';
const opts = { auth:{persistSession:false,autoRefreshToken:false} };
const admin = createClient(api,process.env.GENESIS_REVIEW_ADMIN_KEY,opts);
const pub = process.env.GENESIS_REVIEW_PUBLIC_KEY;
const password = randomBytes(24).toString('base64url')+'A9!';
const run = randomBytes(4).toString('hex'), users = [];
const checked = r => { if(r.error) throw Error(r.error.code+': '+r.error.message); return r.data; };
const pass = text => console.log('PASS '+text);
let browser, dev;
async function actor(type,label) {
 const email = `qa-notifications-${label}-${run}@example.com`;
 const user = checked(await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{genesis_registration_type:type,full_name:'QA '+label}})).user;
 users.push(user.id);
 checked(await admin.from('users_master').update({account_status:'ACTIVE'}).eq('id',user.id).select('id').single());
 const c=createClient(api,pub,opts); checked(await c.auth.signInWithPassword({email,password}));
 return {id:user.id,email,c};
}
try {
 const coach=await actor('COACH','coach'),athlete=await actor('ATHLETE','athlete'),other=await actor('COACH','other');
 const cp=checked(await admin.from('coaches_profile').update({b2b_plan:'ELITE',subscription_tier:'ELITE',theme_id:'emerald'}).eq('user_id',coach.id).select('id').single());
 const ap=checked(await admin.from('athletes_profile').update({coach_id:cp.id,full_name:'QA Statistics',age:30,weight:80,height:175,gender:'Masculino',goal:'Ganancia Muscular',is_onboarded:true,legal_accepted:true,b2c_plan:'ELITE',food_preferences:{proteins:['chicken'],carbs:['cream_rice'],fats:['peanut_butter']}}).eq('user_id',athlete.id).select('id').single());
 const program=checked(await admin.from('athlete_programs').insert({athlete_id:ap.id,coach_id:cp.id,package_tier:'ELITE',service_focus:'BOTH',status:'ACTIVE',duration_value:4,duration_unit:'WEEK',starts_at:new Date(Date.now()-86400000).toISOString(),ends_at:new Date(Date.now()+27*86400000).toISOString()}).select('id').single());
 const notices=async(who,type)=>checked(await who.c.from('system_notifications').select('*').eq('type',type));
 assert.equal((await notices(athlete,'PROGRAM_ACTIVATED')).length,1);
 checked(await admin.from('athlete_programs').update({status:'ACTIVE'}).eq('id',program.id));
 assert.equal((await notices(athlete,'PROGRAM_ACTIVATED')).length,1);pass('program event generated once; unchanged status does not duplicate');
 const app=SERVED?.origin ?? 'http://127.0.0.1:5196';
 const env={...process.env,VITE_SUPABASE_URL:api,VITE_SUPABASE_ANON_KEY:pub,VITE_GENESIS_VAPID_PUBLIC_KEY:process.env.GENESIS_QA_VAPID_PUBLIC};
 delete env.GENESIS_REVIEW_ADMIN_KEY;
 dev=SERVED ? null : spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5196','--strictPort'],{env,stdio:'ignore'});
 for(let i=0;;i++){try{if((await fetch(app)).ok)break;}catch{}if(i>80)throw Error('Vite unavailable');await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({executablePath:['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)});
 const errors=[];
 async function login(who){
  const context=await browser.newContext({locale:'es-ES',viewport:{width:1280,height:900}}),page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(app);await page.locator('input[type=email]').fill(who.email);await page.locator('input[type=password]').fill(password);await page.locator('button[type=submit]').click();await page.waitForURL(/\/(coach|client)$/);return page;
 }
 const pc=await login(coach),pa=await login(athlete);
 assert.ok((await athlete.c.rpc('genesis_coach_shortcut',{p_save:true,p_label:'Fake',p_destination:'MESSAGES'})).error);
 assert.ok((await coach.c.rpc('genesis_coach_shortcut',{p_save:true,p_label:'Instagram',p_destination:'INSTAGRAM',p_handle:'javascript:bad'})).error);
 checked(await coach.c.rpc('genesis_coach_shortcut',{p_save:true,p_label:'Habla con tu entrenador',p_destination:'MESSAGES'}));
 for(const page of [pc,pa]){await page.reload();await page.getByTestId('platform-signature').filter({hasText:'Habla con tu entrenador'}).waitFor();assert.equal(await page.getByTestId('platform-signature').getAttribute('href'),'/chat');}
 await pc.getByTestId('platform-signature').click();await pc.waitForURL(/\/chat$/);await pc.goto(app+'/coach/settings');await pc.getByRole('tab',{name:/Identidad visual/}).click();
 const shortcutForm=pc.getByRole('form',{name:'Acceso personalizado del coach'});await shortcutForm.getByLabel('Texto del acceso',{exact:true}).fill('Habla con tu entrenador');await shortcutForm.getByRole('button',{name:'Guardar acceso',exact:true}).click();await shortcutForm.getByRole('status').waitFor();
 checked(await coach.c.rpc('genesis_coach_shortcut',{p_save:true,p_label:'Mi Instagram',p_destination:'INSTAGRAM',p_handle:'@qa.coach'}));
 assert.equal(checked(await athlete.c.rpc('genesis_coach_shortcut')).url,'https://www.instagram.com/qa.coach/');
 assert.equal(checked(await other.c.rpc('genesis_coach_shortcut')).destination,'GENESIS');
 pass('Elite shortcut inherited by athlete, safe Instagram URL, owner/foreign isolation');
 await pc.goto(app+'/coach/client/'+ap.id+'?tab=history');const card=pc.getByTestId('athlete-statistics');await card.waitFor();
 assert.equal(await card.evaluate(e=>e.open),false);assert.equal(await pc.getByTestId('training-report').count(),0);
 const box=await card.boundingBox();assert.ok(box.height<120);assert.ok(box.width>750);pass('statistics closed by default, compact height and full profile width, report lazy-loaded');
 await card.locator(':scope > summary').focus();await pc.keyboard.press('Enter');await pc.getByTestId('training-report').waitFor();
 assert.equal(await card.evaluate(e=>e.open),true);
 const rb=await pc.getByTestId('training-report').boundingBox();assert.ok(Math.abs(rb.width-box.width)<4);pass('keyboard expands report inline with matching width');
 await card.locator(':scope > summary').click();assert.equal(await pc.getByTestId('training-report').isVisible(),false);
 await pc.setViewportSize({width:390,height:844});assert.ok((await card.boundingBox()).height<145);assert.ok(await pc.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 mkdirSync('.lab/notifications-shots',{recursive:true});await pc.screenshot({path:'.lab/notifications-shots/statistics-mobile.png',fullPage:true});
 await pc.setViewportSize({width:1280,height:900});await card.locator(':scope > summary').click();await pc.screenshot({path:'.lab/notifications-shots/statistics-expanded.png',fullPage:true});
 await pc.goto(app+'/coach');await pc.getByRole('button',{name:'Abrir notificaciones',exact:true}).click();
 const center=pc.getByRole('dialog',{name:'Centro de notificaciones',exact:true});await center.waitFor();
 assert.equal(await center.evaluate(e=>e.parentElement===document.body),true);
 if(PUSH_CONFIGURED){assert.equal(await center.getByRole('button',{name:'Activar',exact:true}).isEnabled(),true);pass('coach bell opens unclipped portal; public push configuration available');}
 else{assert.equal(await center.getByRole('button',{name:'Activar',exact:true}).isDisabled(),true);await center.getByText('Avisos del dispositivo pendientes de configuración.',{exact:true}).waitFor();pass('coach bell opens unclipped portal; without a public VAPID key push stays disabled with the pending-configuration notice (push NOT accepted here)');}
 await pc.keyboard.press('Escape');assert.equal(await center.count(),0);assert.equal(await pc.getByRole('button',{name:'Abrir notificaciones',exact:true}).evaluate(e=>e===document.activeElement),true);
 checked(await admin.from('athletes_profile').update({routine_status:'PENDING_AUDIT',training_plan:[{day:1,title:'QA Día',exercises:[{name:'Press QA',muscle:'Pecho',sets:1,reps:'8-10',rir:2,restSets:'90s'}]}]}).eq('id',ap.id));
 checked(await admin.from('athletes_profile').update({routine_status:'PENDING_AUDIT'}).eq('id',ap.id));
 assert.equal((await notices(coach,'ROUTINE_REVIEW')).length,1);assert.equal((await notices(other,'ROUTINE_REVIEW')).length,0);
 await pc.getByRole('button',{name:'Abrir notificaciones',exact:true}).click();
 await center.getByRole('button').filter({hasText:'Un atleta envió su rutina.'}).waitFor();
 await center.getByRole('button').filter({hasText:'Un atleta envió su rutina.'}).click();await pc.waitForURL(/tab=training/);
 for(let i=0;i<30 && !(await notices(coach,'ROUTINE_REVIEW'))[0].read;i++)await new Promise(r=>setTimeout(r,100));
 assert.equal((await notices(coach,'ROUTINE_REVIEW'))[0].read,true);pass('routine review reaches assigned coach only, opens Entreno and persists read state');
 checked(await admin.from('athletes_profile').update({routine_status:'APPROVED'}).eq('id',ap.id));
 await pa.getByRole('button',{name:'Abrir notificaciones',exact:true}).click();
 const ac=pa.getByRole('dialog',{name:'Centro de notificaciones',exact:true});await ac.getByRole('button').filter({hasText:'Tu entrenador aprobó la rutina.'}).waitFor();
 await ac.getByRole('button').filter({hasText:'Tu entrenador aprobó la rutina.'}).click();await pa.waitForURL(/client\/entrenamiento/);pass('athlete sees approval and opens training');
 await pa.goto(app+'/client/arquitecto');await pa.getByText('Preferencias de la encuesta anterior',{exact:true}).click();await pa.getByText('Pechuga de Pollo',{exact:true}).waitFor();await pa.getByText('Crema de Arroz',{exact:true}).waitFor();assert.equal(await pa.locator('pre').count(),0);pass('legacy survey renders food names in Spanish, with no raw JSON block');
 // A genuine private message creates a generic alert without copying its contents.
 checked(await coach.c.from('chat_messages').insert({sender_id:coach.id,recipient_id:athlete.id,channel_type:'PRIVATE',message:'QA confidential body '+run}));
 const messages=await notices(athlete,'CHAT_MESSAGE');assert.equal(messages.length,1);assert.ok(!messages[0].message.includes(run));
 assert.equal(checked(await other.c.from('system_notifications').select('id').eq('recipient_id',athlete.id)).length,0);
 assert.equal(checked(await other.c.from('system_notifications').update({read:true}).eq('id',messages[0].id).select('id')).length,0);pass('private chat creates safe alert; foreign coach cannot read or mutate it');
 const service=createNutritionPlanService(coach.c),form=emptyDraftForm();form.title='QA notification meal plan';form.startsOn=new Date().toISOString().slice(0,10);form.calories='2000';form.protein='150';form.carbs='200';form.fat='65';form.timeZone='America/Bogota';form.meals[0].title='Desayuno';form.meals[0].localTime='08:00';form.meals[0].items[0].foodName='Avena';form.meals[0].items[0].quantity='50';
 const saved=await service.saveDraft({programId:program.id,form});assert.equal(saved.ok,true,JSON.stringify(saved));
 const state=await service.loadCoachState(ap.id),version=state.versions[0];
 const submitted=await service.submitDraft({programId:program.id,version});assert.equal(submitted.ok,true,JSON.stringify(submitted));
 // Self-action does not notify the coach about his own submission.
 assert.equal((await notices(coach,'NUTRITION_REVIEW')).length,0);
 const reviewed=await service.reviewVersion({programId:program.id,version:(await service.loadCoachState(ap.id)).versions[0],decision:'APPROVED',note:'QA approved'});assert.equal(reviewed.ok,true,JSON.stringify(reviewed));
 const selection=await service.loadCoachState(ap.id);
 const selected=await service.selectVersion({programId:program.id,plan:selection.plan,version});assert.equal(selected.ok,true,JSON.stringify(selected));
 assert.equal((await notices(athlete,'NUTRITION_UPDATED')).length,1);pass('approved selected nutrition creates athlete alert; self-review alert suppressed');
 const initialPlan=checked(await admin.from('athlete_nutrition_plans').select('active_version_id,selection_revision').eq('program_id',program.id).single());
 await pa.goto(app+'/client');await pa.getByRole('button',{name:'Abrir notificaciones',exact:true}).click();await ac.getByRole('button').filter({hasText:'Se actualizó la selección de tu plan nutricional.'}).click();await pa.waitForURL(/client\/arquitecto/);pass('nutrition notification opens El Arquitecto');
 await pc.goto(app+'/coach');await pc.getByRole('button',{name:'Abrir notificaciones',exact:true}).click();await center.getByRole('button').filter({hasText:'Un atleta envió su rutina.'}).waitFor();
 await pc.route('**/rest/v1/system_notifications*',r=>r.abort());await center.getByRole('button',{name:'Actualizar',exact:true}).click();await center.getByRole('alert').waitFor();
 assert.equal(await center.getByRole('button').filter({hasText:'Un atleta envió su rutina.'}).count(),1);assert.equal(await center.getByText('No tienes avisos en esta bandeja.',{exact:true}).count(),0);
 await pc.unroute('**/rest/v1/system_notifications*');await center.getByRole('button',{name:'Actualizar',exact:true}).click();await center.getByRole('alert').waitFor({state:'hidden'});pass('network failure retains last inbox and retry recovers');
 await pc.setViewportSize({width:390,height:844});await pc.waitForTimeout(200);const cb=await center.boundingBox();assert.ok(cb.x>=0 && cb.x+cb.width<=391);assert.ok(cb.y+cb.height<=845);await pc.screenshot({path:'.lab/notifications-shots/coach-bell-mobile.png',fullPage:true});
 await pc.mouse.click(5,700);assert.equal(await center.count(),0);assert.deepEqual(errors,[]);pass('mobile panel remains inside viewport, outside click closes, no JavaScript exceptions');
 // New objective journey, with real authorization and UI on both sides.
 await pc.setViewportSize({width:1280,height:900});await pc.goto(app+'/coach/client/'+ap.id);
 const gp=pc.getByTestId('goal-change-panel');await gp.waitFor();await gp.locator(':scope > summary').click();
 await gp.getByLabel('Motivo de la nueva evaluación',{exact:true}).fill('Revisar cambio de fase hacia pérdida de grasa.');await gp.getByRole('button',{name:'Solicitar cambio de objetivo',exact:true}).click();
 await gp.getByText('Evaluación solicitada. El atleta recibirá un aviso.',{exact:true}).waitFor();
 let goal=checked(await coach.c.rpc('genesis_goal_change',{p_athlete:ap.id}));
 assert.equal(goal.request.status,'PENDING_ATHLETE');
 assert.ok((await other.c.rpc('genesis_goal_change',{p_athlete:ap.id})).error);
 assert.ok((await athlete.c.rpc('genesis_goal_change',{p_action:'REQUEST',p_note:'Bypass'})).error);
 assert.ok((await athlete.c.from('athletes_profile').update({goal:'Pérdida de Grasa'}).eq('id',ap.id).select('id')).error);
 assert.ok((await coach.c.rpc('genesis_goal_change',{p_athlete:ap.id,p_action:'REQUEST',p_note:'Duplicate'})).error);
 await pa.goto(app+'/client');const ag=pa.getByTestId('goal-change-panel');await ag.waitFor();
 // Contrato F1 (20261201222303): la interfaz solo ofrece los cuatro códigos estables; el servidor sigue aceptando heredados.
 await choose(await choiceControl(ag,'goal','Nuevo objetivo propuesto',{exact:true}),'FAT_LOSS');
 await answer(ag,'weight','Peso actual (kg)','75',{exact:true});
 await answer(ag,'foods','Alimentos que disfrutas y puedes conseguir','Pollo, arroz, aguacate',{exact:true});
 await answer(ag,'allergies','Alergias o intolerancias (o “ninguna”)','Ninguna',{exact:true});
 await answer(ag,'injuries','Lesiones o limitaciones actuales','Ninguna',{exact:true});
 // F7.4.B: las comidas ya no vienen marcadas (antes «4» por defecto); se responde ese mismo valor de forma explícita.
 await answer(ag,'meals','Comidas al día','4',{exact:true});
 await send(ag,{name:'Enviar evaluación al coach'});await ag.getByText('Evaluación enviada. Tu objetivo actual se conserva hasta la aprobación del coach.',{exact:true}).waitFor();
 goal=checked(await coach.c.rpc('genesis_goal_change',{p_athlete:ap.id}));assert.equal(goal.request.status,'PENDING_COACH');assert.equal(goal.profile.goal,'Ganancia Muscular');
 assert.ok((await athlete.c.rpc('genesis_goal_change',{p_action:'APPROVE',p_request:goal.request.id,p_revision:goal.request.revision,p_note:'Bypass'})).error);
 await pc.reload();await gp.getByLabel('Indicaciones de la revisión',{exact:true}).fill('Aprobado; ajustaremos la propuesta nutricional tras revisar el seguimiento.');
 await gp.getByRole('button',{name:'Aprobar objetivo',exact:true}).click();await gp.getByText('Objetivo aprobado. Revisa los ajustes de rutina y nutrición antes de cambiar el plan.',{exact:true}).waitFor();
 const afterGoal=checked(await coach.c.rpc('genesis_goal_change',{p_athlete:ap.id}));assert.equal(afterGoal.profile.goal,'FAT_LOSS');assert.equal(afterGoal.profile.weight,80);assert.equal(afterGoal.request.answers.weight,75);assert.equal(afterGoal.request.before_profile.weight,80);
 assert.ok((await coach.c.rpc('genesis_goal_change',{p_athlete:ap.id,p_action:'APPROVE',p_request:goal.request.id,p_revision:goal.request.revision,p_note:'Duplicate approval'})).error);
 assert.deepEqual(checked(await admin.from('athlete_nutrition_plans').select('active_version_id,selection_revision').eq('program_id',program.id).single()),initialPlan);
 assert.equal(checked(await athlete.c.rpc('genesis_nutrition_survey')).latest.answers.goal,'FAT_LOSS');
 assert.equal((await notices(athlete,'GOAL_CHANGE_APPROVED')).length,1);assert.equal((await notices(coach,'GOAL_CHANGE_REVIEW')).length,1);
 pass('coach requests, athlete reevaluates, coach approves through UI; goal changes only on approval, baseline/selected diet preserved, snapshots and notifications retained');
 let req=checked(await coach.c.rpc('genesis_goal_change',{p_athlete:ap.id,p_action:'REQUEST',p_note:'Second assessment'})).request;
 let resubmitted=checked(await athlete.c.rpc('genesis_goal_change',{p_action:'SUBMIT',p_request:req.id,p_revision:req.revision,p_answers:{...afterGoal.request.answers,goal:'Ganancia Muscular'}})).request;
 let rejected=checked(await coach.c.rpc('genesis_goal_change',{p_athlete:ap.id,p_action:'REJECT',p_request:resubmitted.id,p_revision:resubmitted.revision,p_note:'Continuar el objetivo acordado.'}));assert.equal(rejected.profile.goal,'FAT_LOSS');assert.equal(rejected.request.status,'REJECTED');
 req=checked(await coach.c.rpc('genesis_goal_change',{p_athlete:ap.id,p_action:'REQUEST',p_note:'Cancelled assessment'})).request;
 const cancelled=checked(await coach.c.rpc('genesis_goal_change',{p_athlete:ap.id,p_action:'CANCEL',p_request:req.id,p_revision:req.revision,p_note:'No se necesita reevaluar ahora.'}));assert.equal(cancelled.request.status,'CANCELLED');assert.equal(cancelled.history.length,3);pass('foreign/self-approval/direct-goal/duplicate requests rejected; decline and cancellation preserve goal and history');
 const survey=checked(await coach.c.rpc('genesis_nutrition_survey',{p_athlete:ap.id}));checked(await coach.c.rpc('genesis_nutrition_survey',{p_athlete:ap.id,p_action:'RESET',p_revision:survey.revision}));assert.equal((await notices(athlete,'NUTRITION_SURVEY_REQUEST')).length,1);pass('reopening existing nutrition survey also notifies athlete without replacing selected diet');
 // Explicit contrast regression in light and dark workspace palettes.
 for(const theme of ['light','dark','midnight','crimson','cyberpunk','emerald']){
  checked(await admin.from('coaches_profile').update({theme_id:theme}).eq('id',cp.id));
  await pa.goto(app+'/client/entrenamiento');await pa.locator('.genesis-muscle-label').first().waitFor();
  const color=await pa.locator('.genesis-muscle-label').first().evaluate(e=>({color:getComputedStyle(e).color,bg:getComputedStyle(e).backgroundColor}));assert.notEqual(color.color,color.bg);
  assert.equal(await pa.getByRole('button',{name:'LB',exact:true}).getAttribute('aria-pressed'),'true');
  await pa.getByRole('button',{name:'KG',exact:true}).click();assert.equal(await pa.getByRole('button',{name:'KG',exact:true}).getAttribute('aria-pressed'),'true');
  await pa.waitForTimeout(250);
  const pairs=await pa.locator('.genesis-muscle-label, .genesis-unit-selected, .genesis-brand-button').evaluateAll(es=>es.map(e=>({fg:getComputedStyle(e).color,bg:getComputedStyle(e).backgroundColor})));
  for(const pair of pairs){const lum=v=>{const rgb=v.match(/[0-9.]+/g).slice(0,3).map(x=>{const c=Number(x)/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;});return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};const a=lum(pair.fg),b=lum(pair.bg);assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,theme+' '+JSON.stringify(pair));}
  await pa.screenshot({path:'.lab/notifications-shots/training-'+theme+'.png',fullPage:true});
 }
 pass('all six palettes: muscle label and kg/lb foreground/background, selected unit accessibility');

} catch(error) {
 for(const context of browser?.contexts()||[])for(const page of context.pages()){const gp=page.getByTestId('goal-change-panel');if(await gp.count())console.log('DEBUG '+page.url()+' '+await gp.innerText());}
 throw error;
} finally {
 await browser?.close();dev?.kill();
 // chat_messages no se borra en cascada con las cuentas: se eliminan antes los mensajes de la corrida.
 if(users.length){checked(await admin.from('chat_messages').delete().in('sender_id',users));checked(await admin.from('chat_messages').delete().in('recipient_id',users));}
 for(const id of [...users].reverse())checked(await admin.auth.admin.deleteUser(id));
 const leftChat=users.length?((await admin.from('chat_messages').select('id',{count:'exact',head:true}).or(`sender_id.in.(${users.join(',')}),recipient_id.in.(${users.join(',')})`)).count ?? -1):0;
 const leftAuth=(await Promise.all(users.map(id=>admin.auth.admin.getUserById(id)))).filter(r=>r.data?.user).length;
 if(leftChat!==0||leftAuth!==0){console.log('FAIL cleanup residue: accounts '+leftAuth+', chat '+leftChat);process.exitCode=1;}
 else pass('isolated synthetic accounts and their chat messages removed');
}
