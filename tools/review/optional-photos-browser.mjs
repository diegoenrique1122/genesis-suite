import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdirSync} from 'node:fs';
const app=process.env.GENESIS_OPTIONAL_APP||'http://127.0.0.1:5198';
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const errors=[];mkdirSync('.lab/optional-shots',{recursive:true});
async function login(label){const context=await browser.newContext({locale:'es-ES',viewport:{width:1280,height:900}});await context.route('https://*.supabase.co/**',r=>new URL(r.request().url()).origin==='https://tmavvpogmyhecocmhrtz.supabase.co'?r.continue():r.abort());const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>{console.log('DIALOG '+d.message());d.accept();});await p.goto(app);await p.locator('input[type=email]').fill(process.env['GENESIS_OPTIONAL_'+label.toUpperCase()+'_EMAIL']);await p.locator('input[type=password]').fill(process.env.GENESIS_QA_PASSWORD);await p.getByRole('button',{name:'Iniciar sesión',exact:true}).click();return p;}
try{
 const athlete=await login('athlete');await athlete.waitForURL(/client\/onboarding/);
 await athlete.getByPlaceholder('Ej: PRO-123456').fill(process.env.GENESIS_OPTIONAL_INVITE);
 await athlete.getByPlaceholder('Nombre y Apellido').fill('QA Optional browser');await athlete.getByPlaceholder('25',{exact:true}).fill('30');
 await athlete.getByRole('button',{name:'Siguiente',exact:true}).click();
 await athlete.getByPlaceholder('70.5',{exact:true}).fill('80');await athlete.getByPlaceholder('175',{exact:true}).fill('175');await athlete.getByRole('button',{name:'Siguiente',exact:true}).click();
 await athlete.getByTestId('defer-onboarding-photos').click();await athlete.getByRole('dialog').waitFor();await athlete.getByRole('button',{name:'Volver a las fotos',exact:true}).click();assert.equal(await athlete.getByRole('dialog').isVisible(),false);
 await athlete.getByTestId('defer-onboarding-photos').click();await athlete.keyboard.press('Escape');assert.equal(await athlete.getByRole('dialog').isVisible(),false);
 await athlete.setViewportSize({width:390,height:844});await athlete.getByTestId('defer-onboarding-photos').click();await athlete.screenshot({path:'.lab/optional-shots/skip-confirmation-mobile.png',fullPage:true});assert.equal(await athlete.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 const saved=athlete.waitForResponse(r=>r.url().includes('/functions/v1/genesis-athlete-boundary')&&r.request().postDataJSON()?.action==='SAVE_ONBOARDING_DRAFT'&&r.request().postDataJSON()?.draft?.step===4);
 await athlete.getByRole('button',{name:'Continuar sin fotos',exact:true}).click();await saved;
 await athlete.reload();await athlete.getByText(/Fotos iniciales: 0\/3/).waitFor();assert.equal(await athlete.getByRole('button',{name:'Firmar y Acceder',exact:true}).isDisabled(),true);
 await athlete.locator('label:has(input[type=checkbox])').click();await athlete.getByRole('button',{name:'Firmar y Acceder',exact:true}).click();await athlete.waitForURL(/\/client$/);
 console.log('PASS UI defer/cancel/Escape/mobile, draft resume and real onboarding without photos; terms still required');
 const coach=await login('coach');await coach.waitForURL(/\/coach$/);await coach.getByRole('button',{name:'Seguimiento',exact:true}).click();await coach.getByRole('button',{name:/QA Optional browser Ver estadísticas e historial/}).click();await coach.waitForURL(/tab=overview/);await coach.getByTestId('athlete-statistics').locator(':scope > summary').click();await coach.getByTestId('training-report').waitFor();assert.equal(await coach.getByTestId('training-report').count(),1);await coach.getByTestId('initial-photo-count').waitFor();assert.match(await coach.getByTestId('initial-photo-count').innerText(),/0\/3/);
 await coach.getByRole('button',{name:'Entreno',exact:true}).click();assert.equal(await coach.getByTestId('training-report').count(),0);
 await coach.getByRole('button',{name:'General',exact:true}).click();await coach.getByTestId('athlete-statistics').locator(':scope > summary').click();await coach.getByTestId('training-report').waitFor();
 await coach.getByRole('button',{name:'Galería',exact:true}).click();await coach.getByText('Sin foto de frente',{exact:true}).waitFor();await coach.getByText('Sin foto de perfil',{exact:true}).waitFor();await coach.getByText('Sin foto de espalda',{exact:true}).waitFor();await coach.screenshot({path:'.lab/optional-shots/gallery-without-photos.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('PASS stats/history in General only, Seguimiento targets General, optional baseline count and gallery placeholders, no JS exceptions');
}finally{await browser.close();}
