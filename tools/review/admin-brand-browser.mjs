import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const app=process.env.GENESIS_BRAND_APP || 'http://127.0.0.1:5198';
const api='https://tmavvpogmyhecocmhrtz.supabase.co';
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const errors=[];
mkdirSync('.lab/admin-brand-shots',{recursive:true});
async function login(label){
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 await context.route('https://*.supabase.co/**',r=>new URL(r.request().url()).origin===api?r.continue():r.abort());
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{console.log('DIALOG '+d.message());d.dismiss();});
 await page.goto(app);
 await page.getByLabel('Correo electrónico',{exact:true}).fill(process.env['GENESIS_BRAND_'+label.toUpperCase()+'_EMAIL']);
 await page.getByLabel('Contraseña',{exact:true}).fill(process.env.GENESIS_QA_PASSWORD);
 await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(/\/(client|coach|super-admin)$/);
 await page.getByTestId('platform-signature').waitFor();
 console.log('PASS login '+label);
 return page;
}
try {
 const coach=await login('coach');
 const athlete=await login('athlete');
 const other=await login('other');
 const admin=await login('admin');
 for(const [page,routes] of [[coach,['/coach','/coach/settings']],[athlete,['/client','/client/entrenamiento','/client/arquitecto','/client/disciplina','/client/womens-performance']]]){
  for(const path of routes){await page.goto(app+path);await page.getByTestId('platform-signature').waitFor();assert.match(await page.getByTestId('brand-watermark').locator('img').getAttribute('src'),/COACH/);console.log('PASS signature and coach image '+path);}
 }
 await coach.goto(app+'/coach/settings');
 await coach.getByRole('tab',{name:/Identidad visual/i}).click();
 const checkbox=coach.getByRole('checkbox',{name:/Mostrar.*Genesis OS/i});
 await checkbox.uncheck();
 await coach.getByText('Firma de Genesis actualizada para ti y tus atletas.',{exact:true}).waitFor();
 assert.equal(await coach.getByTestId('platform-signature').count(),0);
 await athlete.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await athlete.waitForFunction(()=>!document.querySelector('[data-testid="platform-signature"]'));
 assert.match(await athlete.getByTestId('brand-watermark').locator('img').getAttribute('src'),/COACH/);
 assert.equal(await other.getByTestId('platform-signature').count(),1);
 await coach.reload();await coach.getByRole('tab',{name:/Identidad visual/i}).click();
 await coach.getByRole('checkbox',{name:/Mostrar.*Genesis OS/i}).waitFor();
 assert.equal(await coach.getByRole('checkbox',{name:/Mostrar.*Genesis OS/i}).isChecked(),false);
 await coach.getByRole('checkbox',{name:/Mostrar.*Genesis OS/i}).check();
 await coach.getByTestId('platform-signature').waitFor();
 console.log('PASS hidden, inherited on focus, isolated, persisted, restored');
 await admin.getByTestId('admin-analytics').waitFor();
 assert.equal(await admin.getByRole('button',{name:/Mi Roster VIP|Red Global/}).count(),0);
 await admin.screenshot({path:'.lab/admin-brand-shots/admin-desktop.png',fullPage:true});
 await admin.getByTestId('admin-analytics').locator('button[aria-label]').first().click();
 await admin.getByRole('heading',{name:'Directorio de atletas',exact:true}).waitFor();
 assert.notEqual(await admin.getByLabel('Filtrar por entrenador',{exact:true}).inputValue(),'ALL');
 assert.ok(await admin.locator('tbody tr').count()>0);
 await admin.getByLabel('Buscar atleta',{exact:true}).fill('NO EXISTE');
 await admin.getByText('No hay atletas que coincidan con este filtro.',{exact:true}).waitFor();
 console.log('PASS analytics drilldown, directory filter and empty');
 await admin.getByRole('button',{name:'Mensajes',exact:true}).click();
 await admin.getByRole('region',{name:'Conversaciones',exact:true}).waitFor();
 await admin.getByText('Muro global',{exact:true}).waitFor();
 await admin.getByRole('button',{name:'Minimizar chat',exact:true}).click();
 assert.equal(await admin.getByRole('region',{name:'Conversaciones',exact:true}).isVisible(),false);
 await admin.getByRole('button',{name:'Mensajes',exact:true}).click();
 await admin.getByRole('region',{name:'Conversaciones',exact:true}).waitFor();
 await admin.screenshot({path:'.lab/admin-brand-shots/admin-chat.png',fullPage:true});
 await admin.setViewportSize({width:390,height:844});
 await admin.screenshot({path:'.lab/admin-brand-shots/admin-mobile-chat.png',fullPage:true});
 assert.equal(await admin.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await admin.getByRole('button',{name:'Cerrar chat',exact:true}).click();
 assert.equal(await admin.getByRole('region',{name:'Conversaciones',exact:true}).count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS chat open/minimize/reopen/close and mobile; no JS exceptions');
} finally {await browser.close();}

