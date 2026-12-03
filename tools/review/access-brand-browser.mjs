import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const page=await browser.newPage({viewport:{width:1440,height:1000}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
// No account data or auth writes are needed for visual and form-contract checks.
let authCalls=0,recoveryCalls=0;
await page.route('https://*.supabase.co/**',async route=>{
 const u=route.request().url();
 if(u.includes('/auth/v1/token')){authCalls++;return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'invalid_grant',error_description:'Test credentials'})});}
 if(u.includes('/auth/v1/recover')){recoveryCalls++;return route.fulfill({status:200,contentType:'application/json',body:'{}'});}
 return route.fulfill({status:200,contentType:'application/json',body:'[]'});
});
page.on('dialog',d=>d.accept());
await page.goto(process.env.GENESIS_ACCESS_URL || 'http://127.0.0.1:5196');
// Espera el titular del acceso, no la pantalla de carga inicial (también un h1), que dura más sobre la red real.
await page.locator('#access-headline').waitFor();
assert.match(await page.locator('#access-headline').innerText(),/El cambio/i);
await page.locator('input[type=email]').fill('test@example.com');
await page.locator('input[type=password]').fill('invalid-password');
await page.getByRole('button',{name:/iniciar sesi/i}).click();
await page.waitForTimeout(300);assert.equal(authCalls,1);
await page.getByRole('button',{name:/olvidaste/i}).click();
await page.getByRole('button',{name:/enviar enlace/i}).click();
await page.waitForTimeout(300);assert.equal(recoveryCalls,1);
assert.equal(await page.locator('a[href="/register/athlete"]').count(),1);
assert.equal(await page.locator('a[href="/register/coach"]').count(),1);
mkdirSync('.lab/access-shots',{recursive:true});
await page.screenshot({path:'.lab/access-shots/desktop.png',fullPage:true});
await page.getByRole('button',{name:'Idioma: EN',exact:true}).click();
assert.match(await page.locator('#access-headline').innerText(),/Change/i);
await page.getByRole('button',{name:'Language: ES',exact:true}).click();
await page.setViewportSize({width:390,height:844});
await page.screenshot({path:'.lab/access-shots/mobile.png',fullPage:true});
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
assert.equal(await page.locator('label[for="login-email"]').count(),1);
assert.equal(errors.length,0,errors.join('\n'));
console.log('Access checks OK: desktop/mobile, ES/EN, login error, recovery, signup links, labels, no overflow or JS errors. Auth requests simulated; no real accounts used.');
await browser.close();

