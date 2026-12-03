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
const api='https://tmavvpogmyhecocmhrtz.supabase.co';
const options={auth:{persistSession:false,autoRefreshToken:false}};
if (!process.env.GENESIS_REVIEW_ADMIN_KEY || !process.env.GENESIS_REVIEW_PUBLIC_KEY) throw Error('Faltan las claves del proyecto de revisión');
const admin=createClient(api,process.env.GENESIS_REVIEW_ADMIN_KEY,options);
const pub=process.env.GENESIS_REVIEW_PUBLIC_KEY;
const password=randomBytes(24).toString('base64url')+'A9!';
const run=randomBytes(4).toString('hex');
function check(r){if(r.error)throw Error(r.error.code+': '+r.error.message);return r.data;}
async function actor(type,label){
 const email='qa-nutrition-'+label+'-'+run+'@example.com';
 const u=check(await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{genesis_registration_type:type,full_name:'QA '+label}})).user;users.push(u.id);
 check(await admin.from('users_master').update({account_status:'ACTIVE'}).eq('id',u.id).select('id').single());
 const c=createClient(api,pub,options);check(await c.auth.signInWithPassword({email,password}));return {id:u.id,c,email};
}
// Limpieza en `finally` (cuentas, avisos, audit_logs y el logo de prueba) con comprobación de residuos.
const users=[],objects=[];let profileIds=[];
try {
const coach=await actor('COACH','coach'),ath=await actor('ATHLETE','athlete'),other=await actor('COACH','other');
const cp=check(await admin.from('coaches_profile').update({b2b_plan:'ELITE',subscription_tier:'ELITE'}).eq('user_id',coach.id).select('id').single());
const ap=check(await admin.from('athletes_profile').update({coach_id:cp.id,full_name:'QA nutricion',age:30,weight:80,height:175,gender:'Femenino',goal:'Pérdida de Grasa',is_onboarded:true,legal_accepted:true,b2c_plan:'ELITE'}).eq('user_id',ath.id).select('id').single());

const imagePath='coaches/'+cp.id+'/theme-test.png';
profileIds=[cp.id,ap.id];
check(await admin.storage.from('genesis_brand_assets').upload(imagePath,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==','base64'),{contentType:'image/png'}));
objects.push(imagePath);
const image=admin.storage.from('genesis_brand_assets').getPublicUrl(imagePath).data.publicUrl;
check(await admin.from('coaches_profile').update({theme_id:'crimson',brand_logo_url:image,watermark_opacity:35,watermark_size:65}).eq('id',cp.id).select('id').single());
check(await admin.from('athlete_programs').insert({athlete_id:ap.id,coach_id:cp.id,package_tier:'ELITE',service_focus:'BOTH',status:'ACTIVE',duration_value:4,duration_unit:'WEEK',starts_at:new Date(Date.now()-86400000).toISOString(),ends_at:new Date(Date.now()+27*86400000).toISOString()}));
const app=SERVED?.origin ?? 'http://127.0.0.1:5194';
const env={...process.env,VITE_SUPABASE_URL:api,VITE_SUPABASE_ANON_KEY:pub};
delete env.GENESIS_REVIEW_ADMIN_KEY;
const dev=SERVED ? null : spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5194','--strictPort'],{env,stdio:'ignore'});
let browser;
try {
 for(let i=0;;i++){try{if((await fetch(app)).ok)break;}catch{}if(i>60)throw Error('Vite');await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({executablePath:['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)});
 async function login(who){
  const ctx=await browser.newContext({viewport:{width:1280,height:900}});
  await ctx.route('https://*.supabase.co/**',r=>new URL(r.request().url()).origin===api?r.continue():r.abort());
  const page=await ctx.newPage(); await page.goto(app);await page.locator('input[type=email]').fill(who.email);await page.locator('input[type=password]').fill(password);await page.locator('button[type=submit]').click();await page.waitForURL(/\/(coach|client)$/);return page;
 }
 const coachPage=await login(coach),athletePage=await login(ath);
 for(const [theme,bg] of [['crimson','rgb(26, 5, 5)'],['light','rgb(245, 245, 245)']]){
  check(await admin.from('coaches_profile').update({theme_id:theme}).eq('id',cp.id).select('id').single());
  for(const [page,routes] of [[coachPage,['/coach','/coach/settings','/coach/client/'+ap.id]],[athletePage,['/client','/client/entrenamiento','/client/arquitecto','/client/disciplina','/client/womens-performance']]]){
   for(const route of routes){
    await page.goto(app+route);
    await page.locator('.genesis-theme-root[data-theme-id="'+theme+'"]').waitFor();
    const mark=page.getByTestId('brand-watermark');
    await mark.locator('img').waitFor();
    await page.waitForFunction(()=>{const i=document.querySelector('[data-testid="brand-watermark"] img');return i?.complete && i.naturalWidth>0;});
    assert.equal(await page.locator('.genesis-theme-root').evaluate(e=>getComputedStyle(e).backgroundColor),bg);
    assert.equal(await mark.locator('img').getAttribute('src'),image);
    assert.equal(await mark.evaluate(e=>getComputedStyle(e).opacity),'0.35');
    assert.equal(await mark.locator('img').evaluate(e=>e.style.width),'65%');
    const main=page.locator('.genesis-theme-content > .min-h-screen, .genesis-theme-content > .genesis-app-shell').first();
    if(await main.count()) assert.equal(await main.evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');
    if(theme==='light' && route==='/client/womens-performance') assert.equal(await page.getByText('Mi período empezó en esta fecha',{exact:true}).evaluate(e=>getComputedStyle(e).color),'rgb(23, 23, 23)');
    console.log('PASS '+theme+' '+route);
   }
  }
 }
 mkdirSync('.lab/theme-shots',{recursive:true});
 await athletePage.screenshot({path:'.lab/theme-shots/athlete-light.png',fullPage:true});
 await coachPage.screenshot({path:'.lab/theme-shots/coach-light.png',fullPage:true});
 await athletePage.goto(app+'/client');
 check(await admin.from('coaches_profile').update({theme_id:'midnight'}).eq('id',cp.id).select('id').single());
 await athletePage.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await athletePage.locator('.genesis-theme-root[data-theme-id="midnight"]').waitFor();
 console.log('PASS actualización de marca del coach en sesión abierta del atleta');
} finally {await browser?.close();dev?.kill();}
} finally {
 if(objects.length) await admin.storage.from('genesis_brand_assets').remove(objects);
 if(profileIds.length) await admin.from('system_notifications').delete().in('resource_id',profileIds);
 if(users.length){await admin.from('system_notifications').delete().in('recipient_id',users);await admin.from('audit_logs').delete().in('user_id',users);}
 for(const id of [...users].reverse()) await admin.auth.admin.deleteUser(id);
 const count=async(table,column,values)=>values.length?((await admin.from(table).select('*',{count:'exact',head:true}).in(column,values)).count ?? -1):0;
 let leftObjects=0;
 for(const path of objects){const dir=path.split('/').slice(0,-1).join('/');const name=path.split('/').pop();leftObjects+=((await admin.storage.from('genesis_brand_assets').list(dir,{search:name})).data ?? []).filter(o=>o.name===name).length;}
 const left={auth:(await Promise.all(users.map(id=>admin.auth.admin.getUserById(id)))).filter(r=>r.data?.user).length,users_master:await count('users_master','id',users),coaches:await count('coaches_profile','user_id',users),athletes:await count('athletes_profile','user_id',users),avisos:await count('system_notifications','recipient_id',users),objetos:leftObjects};
 const clean=Object.values(left).every(n=>n===0);
 console.log((clean?'PASS':'FAIL')+' limpieza: cuentas, perfiles, avisos y logo de prueba de la corrida '+run+' '+JSON.stringify(left));
 if(!clean) process.exitCode=1;
}
