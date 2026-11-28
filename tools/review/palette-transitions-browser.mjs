import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdirSync} from 'node:fs';
const app=process.env.GENESIS_PALETTE_APP || 'http://127.0.0.1:5199';
const api='https://tmavvpogmyhecocmhrtz.supabase.co';
const password=process.env.GENESIS_QA_PASSWORD;
if(!password)throw Error('Falta la contraseña de los fixtures de revisión');
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const errors=[];
let checks=0;
const palettes=[['dark','rgb(223, 255, 0)','Dark Genesis'],['midnight','rgb(96, 165, 250)','Midnight Blue'],['crimson','rgb(239, 68, 68)','Crimson Force'],['cyberpunk','rgb(34, 211, 238)','Cyberpunk Neon'],['emerald','rgb(52, 211, 153)','Emerald Eco'],['light','rgb(37, 99, 235)','Clean Light']];
async function pageFor(label){
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 await context.route('https://*.supabase.co/**',r=>new URL(r.request().url()).origin===api?r.continue():r.abort());
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.dismiss());
 if(label){await page.goto(app);await page.locator('input[type=email]').fill(process.env['GENESIS_PALETTE_'+label.toUpperCase()+'_EMAIL']);await page.locator('input[type=password]').fill(password);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(/\/(coach|client|super-admin)$/);await page.getByTestId('platform-signature').waitFor();}
 return page;
}
async function color(page,theme,expected){
 await page.locator('.genesis-theme-root[data-theme-id="'+theme+'"]').waitFor();
 await page.locator('.genesis-theme-content').locator('nav,h1,h2').first().waitFor();
 await page.locator('.genesis-loading__ring').waitFor({state:'hidden'});
 const swatch=await page.evaluate(()=>{const el=document.createElement('div');el.style.background='var(--genesis-accent)';document.querySelector('.genesis-theme-content').append(el);const c=getComputedStyle(el).backgroundColor;el.remove();return c;});
 assert.equal(swatch,expected,page.url());
 const toggle=page.locator('.genesis-locale-toggle__selected').first();
 if(await toggle.count()){await page.waitForFunction(expected=>{const element=document.querySelector('.genesis-locale-toggle__selected');return element && getComputedStyle(element).backgroundColor===expected;},expected);assert.equal(await toggle.evaluate(e=>getComputedStyle(e).backgroundColor),expected,'Locale toggle at '+page.url());}
 checks++;
}
mkdirSync('.lab/palette-shots',{recursive:true});
try {
 const pub=await pageFor();
 for(const path of ['/','/register/athlete','/register/coach']){
  await pub.goto(app+path);await pub.locator('h1').waitFor();await color(pub,'dark',palettes[0][1]);
  assert.equal(await pub.locator('button[type=submit]').evaluate(e=>getComputedStyle(e).backgroundColor),palettes[0][1]);
  await pub.screenshot({path:'.lab/palette-shots/public-'+(path.split('/').pop()||'login')+'.png',fullPage:true});
 }
 await pub.goto(app);await pub.getByRole('button',{name:'¿Olvidaste tu clave?',exact:true}).click();await color(pub,'dark',palettes[0][1]);
 assert.equal(await pub.getByRole('button',{name:'Enviar enlace',exact:true}).evaluate(e=>getComputedStyle(e).backgroundColor),palettes[0][1]);
 console.log('PASS public login, both registration pages, recovery: fixed electric green');
 const coach=await pageFor('coach'),athlete=await pageFor('athlete'),admin=await pageFor('admin'),standard=await pageFor('standard');
 await standard.goto(app+'/coach/settings');await standard.getByRole('tab',{name:/Identidad visual/i}).click();await standard.getByRole('heading',{name:'Identidad visual Élite',exact:true}).waitFor();assert.equal(await standard.getByLabel('Tema de marca',{exact:true}).count(),0);await color(standard,'dark',palettes[0][1]);
 console.log('PASS non-Elite coach: standard palette, no theme editor');
 for(const [id,rgb,name] of palettes){
  await coach.goto(app+'/coach/settings');await coach.getByRole('tab',{name:/Identidad visual/i}).click();await coach.getByLabel('Tema de marca',{exact:true}).selectOption(id);await coach.getByRole('button',{name:'Guardar identidad visual',exact:true}).click();await coach.getByText('Identidad visual guardada.',{exact:true}).waitFor();
  for(const path of ['/coach','/coach/settings','/coach/client/'+process.env.GENESIS_PALETTE_ATHLETE_ID,'/chat']){await coach.goto(app+path);await color(coach,id,rgb);}
  for(const path of ['/client','/client/entrenamiento','/client/arquitecto','/client/disciplina','/client/womens-performance','/chat']){await athlete.goto(app+path);await color(athlete,id,rgb);assert.match(await athlete.getByTestId('brand-watermark').locator('img').getAttribute('src'),/COACH/);}
  await admin.goto(app+'/super-admin');await admin.getByRole('button',{name:'Ajustes',exact:true}).click();await admin.getByRole('button',{name,exact:true}).click();await color(admin,id,rgb);
  await admin.getByRole('button',{name:'Mensajes',exact:true}).click();assert.equal(await admin.getByRole('button',{name:'Mensajes',exact:true}).evaluate(e=>getComputedStyle(e).backgroundColor),rgb);
  await admin.getByRole('button',{name:'Cerrar chat',exact:true}).click();
  await admin.goto(app+'/chat');await color(admin,id,rgb);
  await admin.goto(app+'/register/athlete');await color(admin,'dark',palettes[0][1]);
  assert.equal(await admin.getByTestId('brand-watermark').count(),0);
  await admin.goto(app+'/super-admin');await color(admin,id,rgb);
  console.log('PASS '+id+': coach 4 routes, athlete 6 routes, admin settings/chat/public round-trip');
  if(id==='light'||id==='crimson')await admin.screenshot({path:'.lab/palette-shots/admin-'+id+'.png',fullPage:true});
 }
 await pub.setViewportSize({width:390,height:844});await pub.goto(app+'/register/athlete');await pub.screenshot({path:'.lab/palette-shots/register-mobile.png',fullPage:true});assert.equal(await pub.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);
 console.log('PASS '+checks+' palette/transition checks, no JS exceptions, mobile without overflow');
} finally {await browser.close();}
