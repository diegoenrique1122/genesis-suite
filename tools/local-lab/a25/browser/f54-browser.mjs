// F5.3/F5.4 - Validación en NAVEGADOR real (Chrome o Edge) del panel y el editor de nutrición, en escritorio y en
// móvil, contra genesis-a25 con cuentas ficticias. La aplicación se sirve con Vite apuntando solo al stack local; cada
// petición fuera de 127.0.0.1 se bloquea y se registra. Sin credenciales ni tokens en la salida ni en la evidencia.
//   Requisito: npm i --no-save playwright-core   |   Uso: node tools/local-lab/a25/browser/f54-browser.mjs
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from '../../../../scripts/lab/lib.mjs';
import { CFG, assertTarget, labEnv, record, results, sql } from '../harness.mjs';
import { addAthleteWithoutProgram, bootstrapLab } from '../bootstrap.mjs';
import { installLegacyGuard } from '../legacy-guard.mjs';
import { createNutritionPlanService } from '../../../../src/services/nutritionPlanService.js';
import { APP_URL, evidenceDir, launch, login, newGuardedContext, startApp, watch } from './browser-harness.mjs';

const RUN = `b${randomBytes(3).toString('hex')}`;
const DEVICE_TZ = 'America/Bogota'; // zona del "dispositivo" del coach en la prueba (distinta de la elegida para el atleta)
const PLAN_TZ = 'America/New_York';
const VIEWPORTS = [
  ['D', { viewport: { width: 1280, height: 900 }, timezoneId: DEVICE_TZ }],
  ['M', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, timezoneId: DEVICE_TZ }],
];
const nyDate = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: PLAN_TZ }).format(new Date(Date.now() + n * 864e5));

let tag = '';
const step = async (id, desc, fn) => {
  const full = `${tag}-${id}`;
  try {
    const [expected, observed, ok = String(expected) === String(observed)] = await fn();
    record(full, desc, String(expected), String(observed), ok);
    return ok;
  } catch (error) {
    record(full, desc, 'sin error', `ERROR ${redact(error.message).split('\n')[0].slice(0, 220)}`, false);
    return false;
  }
};

const openNutritionTab = async (page, athleteProfileId) => {
  await page.goto(`${APP_URL}/coach/client/${athleteProfileId}`);
  await page.getByRole('button', { name: /Nutrición y UI/ }).click();
  await page.locator('h3', { hasText: 'Versiones del plan nutricional' }).waitFor();
};
const panelRows = (page) => page.locator('h3', { hasText: 'Versiones del plan nutricional' }).locator('xpath=ancestor::section[1]').locator('ul > li');
// textContent y no innerText: innerText aplica text-transform (uppercase) y falsea las comparaciones de texto.
const clean = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
const bodyText = async (page) => clean(await page.locator('body').textContent());

// Rellena el editor. Las comidas e ítems adicionales se agregan con los botones de la propia interfaz.
async function fillDraft(page, spec) {
  await page.getByLabel(/^Título del plan/).fill(spec.title);
  if (spec.tz) await page.getByLabel(/^Zona horaria del plan/).selectOption(spec.tz);
  await page.getByLabel(/^Inicio de vigencia/).fill(spec.startsOn);
  if (spec.endsOn) await page.getByLabel(/^Fin de vigencia/).fill(spec.endsOn);
  await page.getByLabel(/^Calorías objetivo/).fill(spec.calories);
  await page.getByLabel(/^Proteína objetivo/).fill(spec.protein);
  await page.getByLabel(/^Carbohidratos objetivo/).fill(spec.carbs);
  await page.getByLabel(/^Grasas objetivo/).fill(spec.fat);
  for (let mi = 0; mi < spec.meals.length; mi++) {
    if (mi > 0) await page.getByRole('button', { name: 'Agregar comida' }).click();
    const meal = spec.meals[mi];
    const fs = page.locator('form fieldset').nth(mi);
    await fs.getByLabel(/^Tipo de día/).selectOption(meal.dayType);
    await fs.getByLabel(/^Nombre/).fill(meal.title);
    if (meal.time) await fs.getByLabel(/^Hora/).fill(meal.time);
    for (let ii = 0; ii < meal.items.length; ii++) {
      if (ii > 0) await fs.getByRole('button', { name: 'Agregar alimento' }).click();
      const it = meal.items[ii];
      await fs.getByLabel(/^Alimento/).nth(ii).fill(it.food);
      await fs.getByLabel(/^Cantidad/).nth(ii).fill(it.qty);
      if (it.unit) await fs.getByLabel(/^Unidad/).nth(ii).selectOption(it.unit);
      if (it.portion) await fs.getByLabel(/^Descripción de la porción/).nth(ii).fill(it.portion);
      for (const [key, label] of [['cal', /^Calorías \(kcal\)/], ['prot', /^Proteína \(g\)/], ['carb', /^Carbohidratos \(g\)/], ['fat', /^Grasas \(g\)/]]) {
        if (it[key] !== undefined) await fs.getByLabel(label).nth(ii).fill(it[key]);
      }
    }
  }
}

const FULL_DRAFT = {
  title: 'Plan navegador', tz: PLAN_TZ, startsOn: nyDate(-1), endsOn: nyDate(40), calories: '2000', protein: '150', carbs: '200', fat: '60',
  meals: [
    { dayType: 'EVERY_DAY', title: 'Desayuno', time: '07:30', items: [
      { food: 'Avena', qty: '80', unit: 'G', cal: '300', prot: '10,5', fat: '0' }, // carbohidratos vacíos = desconocido; grasas 0 = cero explícito
      { food: 'Leche', qty: '1', unit: 'SERVING', portion: '1 taza' },
    ] },
    { dayType: 'TRAINING_DAY', title: 'Pre-entreno', items: [{ food: 'Banano', qty: '1', unit: 'UNIT', portion: 'mediano' }] },
  ],
};
const MIN_DRAFT = (title) => ({
  title, tz: PLAN_TZ, startsOn: nyDate(-1), endsOn: nyDate(40), calories: '1800', protein: '120', carbs: '180', fat: '50',
  meals: [{ dayType: 'EVERY_DAY', title: 'Comida única', items: [{ food: 'Arroz', qty: '150', unit: 'G', carb: '45' }] }],
});

async function scenario(browser, app, viewportOptions, dir) {
  const sink = { blocked: new Set(), errors: [], apiRequests: 0, bad: [], tolerate: false };
  const dialogs = [];
  const boot = await bootstrapLab({ run: `${RUN}${tag.toLowerCase()}`, probe: false });
  const { A, credentials: pw, P1, P2 } = boot;
  const profileOf = (userId) => sql(`select id from public.athletes_profile where user_id='${userId}';`)[0][0];
  const ATH1 = profileOf(A.ath1.id);
  const ATH2 = profileOf(A.ath2.id);
  // Fixture: el efecto de la activación canónica del programa sobre el plan del atleta (la RPC exige onboarding completo).
  sql(`update public.athletes_profile set b2c_plan='ELITE' where id='${ATH1}';`);
  // Atleta sin ningún programa (camino heredado). Se deja aprobado y con plan ELITE para que El Arquitecto lo admita.
  // Atleta que conserva una pantalla antigua (sin programa, a la espera de recalibrar) mientras se le activa un programa.
  const AS = await addAthleteWithoutProgram({ env: boot.env, run: `${RUN}${tag.toLowerCase()}`, label: 'pantallaantigua', coachUserId: A.coachE.id });
  // Tiene un plan heredado guardado: la recalibración lo reinicia (macros y preferencias a null), que es contenido heredado.
  sql(`update public.athletes_profile set b2c_plan='ELITE', routine_status='NEW', custom_macros='{"totals":{"calories":1800,"protein":120,"carbs":180,"fats":50},"meals":[]}'::jsonb, food_preferences='{"proteins":["pollo"]}'::jsonb where id='${AS.profileId}';`);
  // Segundo atleta con pantalla antigua: laboratorio de alimentos (sin preferencias, en auditoría).
  const AF = await addAthleteWithoutProgram({ env: boot.env, run: `${RUN}${tag.toLowerCase()}`, label: 'laboratorioantiguo', coachUserId: A.coachE.id });
  sql(`update public.athletes_profile set b2c_plan='ELITE', routine_status='PENDING_AUDIT', weight=80, goal='Ganancia Muscular' where id='${AF.profileId}';`);
  // Fixtures de las correcciones de revisión: sin personalizaciones, 0 filas y guardado correcto. Datos ficticios.
  const extraContexts = [];
  const RUNT = `${RUN}${tag.toLowerCase()}`;
  const mkAthlete = async (label, set) => {
    const R = await addAthleteWithoutProgram({ env: boot.env, run: RUNT, label, coachUserId: A.coachE.id });
    sql(`update public.athletes_profile set ${set} where id='${R.profileId}';`);
    return R;
  };
  const ANP = await mkAthlete('conprogramasinpers', "b2c_plan='ELITE', routine_status='APPROVED'");
  sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
       values ('${ANP.profileId}', (select id from public.coaches_profile where user_id='${A.coachE.id}'), 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`);
  const AN0 = await mkAthlete('sinprogramasinpers', "b2c_plan='ELITE', routine_status='APPROVED'");
  const AZ = await mkAthlete('cerofilascoach', "b2c_plan='ELITE', routine_status='NEW'");
  const AR1 = await mkAthlete('cerofilasestado', "b2c_plan='EVOLUCION', routine_status='NEW'");
  const AR2 = await mkAthlete('cerofilasbiometria', "b2c_plan='EVOLUCION', routine_status='NEW'");
  const AR3 = await mkAthlete('guardadook', "b2c_plan='EVOLUCION', routine_status='NEW'");
  // Pantalla antigua del COACH al activarse un programa con nutrición. Datos ficticios; perfil canónico mínimo (002b6b) porque la RPC real exige is_onboarded.
  const ACS = await mkAthlete('coachpantallaantigua', "b2c_plan='ELITE', routine_status='NEW'");
  const ACB = await mkAthlete('coachbotonnutricion', "b2c_plan='ELITE', routine_status='NEW', full_name='A25 Activacion Ficticia', age=30, weight=80, height=175, gender='Masculino', goal='Pérdida de Grasa', legal_accepted=true, is_onboarded=true");
  const ACT = await mkAthlete('coachbotonentrenamiento', "b2c_plan='IGNICION', routine_status='NEW', full_name='A25 Activacion Ficticia', age=30, weight=80, height=175, gender='Masculino', goal='Pérdida de Grasa', legal_accepted=true, is_onboarded=true");
  // Sincronización del plan efectivo con el atleta (F5.3): uno con programa y dos versiones publicadas por el servidor, y otro sin programa (vista heredada).
  const ASY = await mkAthlete('sincronizacion', "b2c_plan='ELITE', routine_status='APPROVED'");
  sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
       values ('${ASY.profileId}', (select id from public.coaches_profile where user_id='${A.coachE.id}'), 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`);
  const PSY = sql(`select id from public.athlete_programs where athlete_id='${ASY.profileId}';`)[0][0];
  const AGF = await mkAthlete('puertaenvivo', "b2c_plan='ELITE', routine_status='APPROVED'");
  // Cambios heredados sin guardar cuando otra sesión activa un programa con nutrición: uno en la recalibración y otro en el laboratorio de alimentos.
  const ACH1 = await mkAthlete('cambiosheredados1', "b2c_plan='EVOLUCION', routine_status='NEW'");
  const ACH2 = await mkAthlete('cambiosheredados2', "b2c_plan='ELITE', routine_status='PENDING_AUDIT', weight=80, goal='Ganancia Muscular'");
  const A3 = await addAthleteWithoutProgram({ env: boot.env, run: `${RUN}${tag.toLowerCase()}`, label: 'sinprograma', coachUserId: A.coachE.id });
  sql(`update public.athletes_profile set b2c_plan='ELITE', routine_status='APPROVED' where id='${A3.profileId}';`);
  // Para el coach IGNICION: una versión aprobada y un borrador que no debe ver, sembrados con las RPC reales.
  const svcAdmin = createNutritionPlanService(A.sa.client);
  const seed = async (title, approve) => {
    const base = { ...{ title, timeZone: PLAN_TZ, startsOn: nyDate(-1), endsOn: nyDate(40), calories: '1900', protein: '110', carbs: '190', fat: '55', note: '' },
      meals: [{ dayType: 'EVERY_DAY', title: 'Comida', localTime: '', instructions: '', items: [{ foodName: 'Pollo', quantity: '120', unit: 'G', portion: '', preparation: '', calories: '', protein: '', carbs: '', fat: '' }] }] };
    const saved = await svcAdmin.saveDraft({ programId: P2, form: base });
    if (!saved.ok) throw new Error(`seed ${title}: ${saved.message}`);
    if (approve) {
      const v = { id: saved.data.version_id, draft_revision: 1 };
      await svcAdmin.submitDraft({ programId: P2, version: v });
      await svcAdmin.reviewVersion({ programId: P2, version: v, decision: 'APPROVED', note: 'aprobada para la prueba' });
    }
  };
  await seed('P2 aprobada visible', true);
  const publishVersion = async (programId, athleteProfileId, title) => {
    const form = { title, timeZone: PLAN_TZ, startsOn: nyDate(-1), endsOn: nyDate(40), calories: '2100', protein: '130', carbs: '210', fat: '60', note: '',
      meals: [{ dayType: 'EVERY_DAY', title: 'Comida', localTime: '', instructions: '', items: [{ foodName: 'Pollo', quantity: '120', unit: 'G', portion: '', preparation: '', calories: '', protein: '', carbs: '', fat: '' }] }] };
    const saved = await svcAdmin.saveDraft({ programId, form });
    if (!saved.ok) throw new Error(`publicar ${title}: ${saved.message}`);
    const v = { id: saved.data.version_id, draft_revision: 1 };
    const sub = await svcAdmin.submitDraft({ programId, version: v });
    const rev = await svcAdmin.reviewVersion({ programId, version: v, decision: 'APPROVED', note: 'aprobada para la prueba de sincronización' });
    const st = await svcAdmin.loadCoachState(athleteProfileId);
    const sel = await svcAdmin.selectVersion({ programId, plan: st.plan, version: { id: v.id } });
    if (!sub.ok || !rev.ok || !sel.ok) throw new Error(`publicar ${title}: ${sub.message ?? ''} ${rev.message ?? ''} ${sel.message ?? ''}`);
  };
  await publishVersion(PSY, ASY.profileId, 'Plan sync A');
  await seed('P2 borrador oculto', false);

  const mk = async (name) => {
    const context = await newGuardedContext(browser, viewportOptions, sink);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('dialog', (d) => { dialogs.push(`${name}: ${d.message()}`); void d.accept(); });
    watch(page, sink, `${tag}/${name}`);
    return { context, page };
  };
  // Captura legible: se recorta la zona del panel (o el inicio de la página) a 1400 px de alto como máximo.
  const shot = async (page, name) => {
    try {
      const panel = page.locator('h3', { hasText: 'Versiones del plan nutricional' }).locator('xpath=ancestor::section[1]');
      const box = (await panel.count()) ? await panel.boundingBox() : null;
      const width = page.viewportSize().width;
      const clip = box ? { x: 0, y: Math.max(0, box.y - 10), width, height: Math.min(box.height + 20, 1400) } : { x: 0, y: 0, width, height: 1400 };
      await page.screenshot({ path: resolve(dir, `${tag}-${name}.png`), fullPage: true, clip });
    } catch (error) {
      // La captura es evidencia, no una comprobación, pero un fallo no debe pasar inadvertido.
      console.log(`AVISO captura ${tag}-${name}: ${redact(error.message).split('\n')[0].slice(0, 120)}`);
    }
  };

  // ---------------- 1. ClientProfile y panel como coach autorizado ----------------
  const c1 = await mk('coach');
  const page = c1.page;
  await login(page, A.coachE.email, pw.coachE);
  await step('01a', 'ClientProfile abre con el panel de nutrición, «Nuevo borrador» y el aviso de fuente (coach Elite asignado)', async () => {
    await openNutritionTab(page, ATH1);
    const txt = await bodyText(page);
    const found = [
      txt.includes('Versiones del plan nutricional') ? 'panel' : null,
      (await page.getByRole('button', { name: 'Nuevo borrador' }).count()) === 1 ? 'botón' : null,
      txt.includes('no se le muestran') ? 'aviso de fuente' : null,
    ].filter(Boolean).join('+');
    await shot(page, 'panel-vacio');
    return ['panel+botón+aviso de fuente', found];
  });
  await step('01b', 'estado vacío: se invita a crear el primer borrador', async () => [true, (await bodyText(page)).includes('Aún no hay versiones del plan. Crea el primer borrador')]);
  await step('01c', 'ClientProfile tras el lint: las seis pestañas abren sin errores de página', async () => {
    const before = sink.errors.length;
    const opened = [];
    for (const name of ['General', 'Entreno', 'Nutrición y UI', 'Auditoría', 'Galería', 'IA']) {
      const b = page.getByRole('button', { name, exact: true });
      if ((await b.count()) === 0) { opened.push(`${name}:ausente`); continue; }
      await b.first().click();
      await page.waitForTimeout(400);
      opened.push(name);
    }
    await page.getByRole('button', { name: /Nutrición y UI/ }).click();
    await page.locator('h3', { hasText: 'Versiones del plan nutricional' }).waitFor();
    const pageErrors = sink.errors.slice(before).filter((e) => /pageerror/.test(e));
    return ['General,Entreno,Nutrición y UI,Auditoría,Galería,IA sin pageerror', `${opened.join(',')} ${pageErrors.length === 0 ? 'sin pageerror' : `pageerror: ${pageErrors[0]}`}`];
  });
  await step('01d', 'ClientProfile tras el lint: las calorías heredadas se derivan en vivo de los macros (atleta sin programa, constructor heredado activo)', async () => {
    await page.goto(`${APP_URL}/coach/client/${A3.profileId}`);
    await page.getByRole('button', { name: /Nutrición y UI/ }).click();
    await page.getByText('Este atleta no tiene un programa con nutrición.').waitFor();
    const prot = page.locator('div:has(> label:text-is("Proteína (g)")) > input').first();
    const carb = page.locator('div:has(> label:text-is("Carbohidratos (g)")) > input').first();
    const fat = page.locator('div:has(> label:text-is("Grasas (g)")) > input').first();
    await prot.fill('100'); await carb.fill('100'); await fat.fill('50');
    const kcal = (await page.locator('div:has(> label:text-is("Calorías Totales")) > span').first().innerText()).replace(/\s+/g, ' ');
    await openNutritionTab(page, ATH1); // vuelve al atleta con programa para el resto del recorrido
    return ['1250 kcal', kcal.trim()];
  });

  // ---------------- 2. Validación, zona horaria, foco y escritura ----------------
  await step('02a', 'sin zona horaria no se guarda: error visible y ninguna zona preseleccionada', async () => {
    await page.getByRole('button', { name: 'Nuevo borrador' }).click();
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    const txt = await bodyText(page);
    const zone = await page.getByLabel(/^Zona horaria del plan/).inputValue();
    return ['zona vacía + mensaje de zona + aviso general', `${zone === '' ? 'zona vacía' : `zona=${zone}`} + ${txt.includes('Elige la zona horaria del plan (obligatoria).') ? 'mensaje de zona' : 'sin mensaje'} + ${txt.includes('Revisa los campos marcados antes de guardar.') ? 'aviso general' : 'sin aviso'}`];
  });
  await step('02b', 'la zona del dispositivo se sugiere con aclaración, sin aplicarse sola', async () => {
    const txt = await bodyText(page);
    const hint = txt.includes(`La zona de este dispositivo es ${DEVICE_TZ}`) && txt.includes('no la del atleta') && txt.includes('confírmala para el atleta');
    const zone = await page.getByLabel(/^Zona horaria del plan/).inputValue();
    return ['sugerencia con aclaración, zona sin elegir', `${hint ? 'sugerencia con aclaración' : 'sin aclaración'}, ${zone === '' ? 'zona sin elegir' : 'zona elegida'}`];
  });
  await step('02c', 'el botón «Usar» aplica la sugerencia solo cuando el coach lo pulsa', async () => {
    await page.getByRole('button', { name: `Usar ${DEVICE_TZ}` }).click();
    return [DEVICE_TZ, await page.getByLabel(/^Zona horaria del plan/).inputValue()];
  });
  await step('02d', 'escribir no pierde el foco (el campo no se remonta en cada tecla)', async () => {
    const title = page.getByLabel(/^Título del plan/);
    await title.click();
    await page.keyboard.type('abcdef', { delay: 30 });
    const focused = await page.evaluate(() => ({ tag: document.activeElement?.tagName, value: document.activeElement?.value }));
    await title.fill('');
    return ['INPUT/abcdef', `${focused.tag}/${focused.value}`];
  });
  await step('02e', 'teclado: Tab avanza del título a la zona horaria y el foco es visible', async () => {
    await page.getByLabel(/^Título del plan/).focus();
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement; const cs = getComputedStyle(el);
      return { tag: el.tagName, label: el.closest('label')?.innerText.split('\n')[0] || '', outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0, shadow: cs.boxShadow !== 'none' };
    });
    return ['SELECT/Zona horaria del plan (obligatoria)/foco visible', `${info.tag}/${info.label}/${info.outline || info.shadow ? 'foco visible' : 'sin foco visible'}`];
  });

  // ---------------- 3. Crear el primer borrador, guardar, salir y volver ----------------
  await step('03a', 'crear el primer borrador completo con zona confirmada', async () => {
    await fillDraft(page, FULL_DRAFT);
    await shot(page, 'editor-lleno');
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await page.getByText('Borrador creado (versión 1).').waitFor();
    const row = await panelRows(page).first().textContent();
    return ['Borrador creado (versión 1) + fila Versión 1 / Borrador', `Borrador creado (versión 1) + ${/Versión 1 · Plan navegador/.test(row) && /Borrador/i.test(row) ? 'fila Versión 1 / Borrador' : 'fila distinta'}`];
  });
  let V1;
  await step('03b', 'persistido en la base: zona, 2 comidas, 3 alimentos; nutriente vacío = NULL y cero explícito = 0', async () => {
    V1 = sql(`select v.id from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plans p on p.id=v.plan_id where p.program_id='${P1}' and v.version_number=1;`)[0][0];
    const head = sql(`select time_zone, status from public.athlete_nutrition_plan_versions where id='${V1}';`)[0].join('/');
    const counts = sql(`select (select count(*) from public.athlete_nutrition_meals where version_id='${V1}'), (select count(*) from public.athlete_nutrition_meal_items i join public.athlete_nutrition_meals m on m.id=i.meal_id where m.version_id='${V1}');`)[0].join('/');
    const avena = sql(`select i.carbs_g is null, i.fat_g, i.protein_g from public.athlete_nutrition_meal_items i join public.athlete_nutrition_meals m on m.id=i.meal_id where m.version_id='${V1}' and i.food_name='Avena';`)[0].join('/');
    return [`${PLAN_TZ}/DRAFT 2/3 t/0.000/10.500`, `${head} ${counts} ${avena}`];
  });
  await step('03c', 'salir y volver: el borrador sigue en la lista y se abre con los mismos datos', async () => {
    await page.goto(`${APP_URL}/coach`);
    await openNutritionTab(page, ATH1);
    await page.getByRole('button', { name: 'Editar borrador' }).click();
    await page.getByLabel(/^Título del plan/).waitFor();
    const get = async (loc) => loc.inputValue();
    const fs0 = page.locator('form fieldset').nth(0);
    const obs = [
      await get(page.getByLabel(/^Título del plan/)), await get(page.getByLabel(/^Zona horaria del plan/)), await get(page.getByLabel(/^Calorías objetivo/)),
      await get(fs0.getByLabel(/^Nombre/)), await get(fs0.getByLabel(/^Hora/)),
    ].join('|');
    await shot(page, 'editor-reabierto');
    return [`Plan navegador|${PLAN_TZ}|2000|Desayuno|07:30`, obs];
  });
  await step('03d', 'al reabrir, un nutriente vacío sigue vacío y un cero explícito sigue siendo 0', async () => {
    const fs0 = page.locator('form fieldset').nth(0);
    const v = async (label, i) => fs0.getByLabel(label).nth(i).inputValue();
    const avena = `cal=${await v(/^Calorías \(kcal\)/, 0)} prot=${await v(/^Proteína \(g\)/, 0)} carb=[${await v(/^Carbohidratos \(g\)/, 0)}] grasa=${await v(/^Grasas \(g\)/, 0)}`;
    const leche = `cal=[${await v(/^Calorías \(kcal\)/, 1)}] prot=[${await v(/^Proteína \(g\)/, 1)}] carb=[${await v(/^Carbohidratos \(g\)/, 1)}] grasa=[${await v(/^Grasas \(g\)/, 1)}]`;
    return ['cal=300 prot=10.5 carb=[] grasa=0 | cal=[] prot=[] carb=[] grasa=[]', `${avena} | ${leche}`];
  });

  // ---------------- 4. Revisión obsoleta con dos sesiones ----------------
  const c2 = await mk('coach-2');
  await login(c2.page, A.coachE.email, pw.coachE);
  await step('04a', 'la segunda sesión edita y guarda primero (revisión 2)', async () => {
    await openNutritionTab(c2.page, ATH1);
    await c2.page.getByRole('button', { name: 'Editar borrador' }).click();
    await c2.page.getByLabel(/^Título del plan/).fill('Cambio desde sesión 2');
    await c2.page.getByRole('button', { name: 'Guardar borrador' }).click();
    await c2.page.getByText('Borrador actualizado (versión 1, revisión 2).').waitFor();
    return ['2', sql(`select draft_revision from public.athlete_nutrition_plan_versions where id='${V1}';`)[0][0]];
  });
  await step('04b', 'la primera sesión guarda con revisión vieja: aviso, lo escrito se conserva y se ofrece recargar', async () => {
    await page.getByLabel(/^Título del plan/).fill('Edición sesión 1');
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await page.getByText('Otra sesión modificó este borrador. Tus cambios siguen en pantalla').waitFor();
    const kept = await page.getByLabel(/^Título del plan/).inputValue();
    const reload = await page.getByRole('button', { name: 'Cargar la versión del servidor' }).count();
    const server = sql(`select title from public.athlete_nutrition_plan_versions where id='${V1}';`)[0][0];
    await shot(page, 'revision-obsoleta');
    const contradictory = (await bodyText(page)).includes('Recargamos el estado');
    return ['conserva "Edición sesión 1" + botón de recarga + servidor intacto + un solo aviso', `conserva "${kept}" + ${reload === 1 ? 'botón de recarga' : 'sin botón'} + ${server === 'Cambio desde sesión 2' ? 'servidor intacto' : `servidor="${server}"`} + ${contradictory ? 'aviso contradictorio (dice que recargó)' : 'un solo aviso'}`];
  });
  await step('04c', 'recargar descarta lo local, previa confirmación, y muestra la versión del servidor', async () => {
    const before = dialogs.length;
    await page.getByRole('button', { name: 'Cargar la versión del servidor' }).click();
    await page.waitForFunction(() => document.querySelector('form input')?.value === 'Cambio desde sesión 2');
    const title = await page.getByLabel(/^Título del plan/).inputValue();
    const asked = dialogs.slice(before).some((d) => d.includes('Se perderán tus cambios sin guardar'));
    return ['confirmó + "Cambio desde sesión 2"', `${asked ? 'confirmó' : 'sin confirmación'} + "${title}"`];
  });
  await step('04d', 'tras recargar se puede guardar de nuevo (revisión 3)', async () => {
    await page.getByLabel(/^Título del plan/).fill('Plan navegador final');
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await page.getByText('Borrador actualizado (versión 1, revisión 3).').waitFor();
    return ['3', sql(`select draft_revision from public.athlete_nutrition_plan_versions where id='${V1}';`)[0][0]];
  });
  await c2.context.close();

  // ---------------- 5. Enviar, rechazar; segundo borrador, aprobar y seleccionar ----------------
  const confirmAction = async (action) => {
    await panelRows(page).first().getByRole('button', { name: action }).click();
    return page.getByRole('button', { name: 'Confirmar' });
  };
  await step('05a', 'enviar a revisión con confirmación y resultado visible', async () => {
    await page.getByRole('button', { name: 'Enviar a revisión' }).click();
    const prompt = await bodyText(page);
    await page.getByRole('button', { name: 'Confirmar' }).click();
    await page.getByText('Versión 1 enviada a revisión.').waitFor();
    const chip = clean(await panelRows(page).first().textContent());
    return ['pregunta + enviada + Pendiente de revisión', `${prompt.includes('¿Enviar la versión 1 a revisión? Ya no podrá editarse.') ? 'pregunta' : 'sin pregunta'} + enviada + ${/Pendiente de revisión/.test(chip) ? 'Pendiente de revisión' : 'otro estado'}`];
  });
  await step('05b', 'rechazar exige nota: «Confirmar» está deshabilitado hasta escribirla', async () => {
    await page.getByRole('button', { name: 'Rechazar' }).click();
    const disabled = await page.getByRole('button', { name: 'Confirmar' }).isDisabled();
    await page.getByLabel(/^Nota de revisión/).fill('Faltan ajustes de proteína');
    const enabled = await page.getByRole('button', { name: 'Confirmar' }).isEnabled();
    await page.getByRole('button', { name: 'Confirmar' }).click();
    await page.getByText('Versión 1 rechazada.').waitFor();
    const row = clean(await panelRows(page).first().textContent());
    return ['deshabilitado → habilitado, rechazada con nota y sin acciones', `${disabled ? 'deshabilitado' : 'habilitado'} → ${enabled ? 'habilitado' : 'deshabilitado'}, ${/Rechazada/.test(row) && row.includes('Faltan ajustes de proteína') ? 'rechazada con nota' : 'estado distinto'} y ${(await panelRows(page).first().getByRole('button').count()) === 0 ? 'sin acciones' : 'con acciones'}`];
  });
  await step('05c', 'segundo borrador desde el editor, enviado y aprobado con nota', async () => {
    await page.getByRole('button', { name: 'Nuevo borrador' }).click();
    await fillDraft(page, MIN_DRAFT('Plan aprobado'));
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await page.getByText('Borrador creado (versión 2).').waitFor();
    await panelRows(page).first().getByRole('button', { name: 'Enviar a revisión' }).click();
    await page.getByRole('button', { name: 'Confirmar' }).click();
    await page.getByText('Versión 2 enviada a revisión.').waitFor();
    await panelRows(page).first().getByRole('button', { name: 'Aprobar' }).click();
    await page.getByLabel(/^Nota de revisión/).fill('Aprobado en la prueba de navegador');
    await page.getByRole('button', { name: 'Confirmar' }).click();
    await page.getByText('Versión 2 aprobada.').waitFor();
    return ['Aprobada', sql(`select status from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plans p on p.id=v.plan_id where p.program_id='${P1}' and v.version_number=2;`)[0][0] === 'APPROVED' ? 'Aprobada' : 'otro'];
  });
  await step('05d', 'seleccionar la versión aprobada: queda seleccionada y, según el servidor, vigente (no se afirma solo por la selección)', async () => {
    await panelRows(page).first().getByRole('button', { name: 'Seleccionar', exact: true }).click();
    await page.getByRole('button', { name: 'Confirmar' }).click();
    await page.getByText(/Versión 2 seleccionada \(revisión de selección/).waitFor();
    const txt = await bodyText(page);
    await shot(page, 'version-vigente');
    const line = txt.includes('Versión seleccionada: 2 · Plan aprobado — vigente ahora según el servidor') ? 'seleccionada 2 + vigente según el servidor' : 'sin la línea esperada';
    const badge = clean(await panelRows(page).first().textContent()).includes('Vigente') ? 'badge Vigente' : 'sin badge';
    return ['seleccionada 2 + vigente según el servidor + badge Vigente', `${line} + ${badge}`];
  });

  // ---------------- 6. Lectura posterior como atleta ----------------
  const ca = await mk('atleta');
  await login(ca.page, A.ath1.email, pw.ath1);
  await step('06a', 'el atleta ve en El Arquitecto el plan que seleccionó el coach', async () => {
    await ca.page.goto(`${APP_URL}/client/arquitecto`);
    await ca.page.getByText('Plan nutricional aprobado').waitFor();
    await ca.page.getByText('Plan aprobado', { exact: false }).first().waitFor();
    const txt = await bodyText(ca.page);
    await shot(ca.page, 'atleta-plan');
    const ok = txt.includes('Plan vigente') && txt.includes('Plan aprobado') && txt.includes('Comida única') && txt.includes('Arroz');
    return ['Plan vigente + título + comida + alimento', ok ? 'Plan vigente + título + comida + alimento' : `incompleto: ${txt.slice(0, 120)}`];
  });
  await step('06b', 'la lectura del atleta cambia con el tipo de día (selector)', async () => {
    await ca.page.getByLabel(/Tipo de día/).selectOption('REST_DAY');
    await ca.page.waitForTimeout(800);
    const txt = await bodyText(ca.page);
    return ['sigue vigente (Diario)', txt.includes('Plan vigente') && txt.includes('Comida única') ? 'sigue vigente (Diario)' : 'cambió'];
  });

  // ---------------- 7. Coach IGNICION ----------------
  const ci = await mk('ignicion');
  await login(ci.page, A.coachB.email, pw.coachB);
  await step('07a', 'el coach IGNICION solo lee: sin crear, editar, enviar, revisar ni seleccionar', async () => {
    await openNutritionTab(ci.page, ATH2);
    const txt = await bodyText(ci.page);
    const buttons = await Promise.all(['Nuevo borrador', 'Editar borrador', 'Enviar a revisión', 'Aprobar', 'Rechazar', 'Seleccionar'].map((n) => ci.page.getByRole('button', { name: n, exact: true }).count()));
    await shot(ci.page, 'ignicion');
    return ['solo lectura + 0 acciones', `${txt.includes('Solo lectura: tu plan de coach no permite gestionar la nutrición.') ? 'solo lectura' : 'sin aviso'} + ${buttons.reduce((a, b) => a + b, 0)} acciones`];
  });
  await step('07b', 've únicamente la versión aprobada, no el borrador', async () => {
    const rows = (await panelRows(ci.page).allTextContents()).map(clean);
    const txt = rows.join(' | ');
    return ['1 fila(s): aprobada visible, borrador oculto', `${rows.length} fila(s): ${txt.includes('P2 aprobada visible') ? 'aprobada visible' : 'sin aprobada'}, ${txt.includes('P2 borrador oculto') ? 'borrador VISIBLE' : 'borrador oculto'}`];
  });

  // ---------------- 8. Coexistencia: plan versionado frente a constructor heredado ----------------
  const legacyControls = async (p) => ({
    macros: await p.getByText(/Override Metab/i).count(),
    saveLegacy: await p.getByRole('button', { name: /Guardar Macros, UI y Calendario Nutricional/ }).count(),
    saveTools: await p.getByRole('button', { name: 'Guardar alertas, herramientas y gráfica' }).count(),
    alerts: await p.getByText(/Banners de Alerta del Coach/i).count(),
    history: await p.getByTestId('legacy-history').count(),
    tools: await p.getByText(/Caja de herramientas/i).count(),
    panel: await p.locator('h3', { hasText: 'Versiones del plan nutricional' }).count(),
  });
  const customMacros = (id) => sql(`select coalesce(custom_macros::text,'<null>') from public.athletes_profile where id='${id}';`)[0][0];

  await step('08a', 'atleta CON programa: el coach ve la explicación, ya no tiene los controles heredados de macros y calendario, y conserva alertas, herramientas y gráfica', async () => {
    await openNutritionTab(page, ATH1);
    const c = await legacyControls(page);
    const txt = await bodyText(page);
    await shot(page, 'coach-con-programa');
    await page.locator('[role="note"]').first().screenshot({ path: resolve(dir, `${tag}-aviso-con-programa.png`) }).catch(() => {});
    const notice = txt.includes('Este atleta usa el plan versionado.') && txt.includes('crea o edita un borrador, envíalo a revisión, apruébalo y selecciónalo');
    const observed = `${notice ? 'explicación' : 'sin explicación'} + macros=${c.macros} + guardar heredado=${c.saveLegacy} + guardar alertas/herramientas=${c.saveTools} + alertas=${c.alerts > 0 ? 'visibles' : 'ausentes'} + herramientas=${c.tools > 0 ? 'visibles' : 'ausentes'} + histórico=${c.history} + panel=${c.panel}`;
    return ['explicación + macros=0 + guardar heredado=0 + guardar alertas/herramientas=1 + alertas=visibles + herramientas=visibles + histórico=0 + panel=1', observed];
  });
  await step('08b', 'atleta CON programa: el coach guarda alertas y herramientas, el servidor lo acepta y los macros heredados no se tocan', async () => {
    const before = customMacros(ATH1);
    // Sin personalizaciones previas no hay herramientas sembradas: el coach agrega una de verdad.
    await page.getByRole('button', { name: /Agregar Botón/ }).click();
    await page.locator('label', { hasText: /nombre corto/i }).first().locator('xpath=../input').fill('Mi herramienta F5');
    const n = dialogs.length;
    await page.getByRole('button', { name: 'Añadir', exact: true }).click();
    await page.getByPlaceholder('Título del Banner...').last().fill('Alerta F5 general');
    await page.getByRole('button', { name: 'Guardar alertas, herramientas y gráfica' }).click();
    await page.waitForTimeout(1500);
    const msg = dialogs.slice(n).join(' / ');
    const stored = sql(`select coalesce(coach_customizations->'tools'->0->>'shortTitle','<null>') from public.athletes_profile where id='${ATH1}';`)[0][0];
    const alertSaved = sql(`select (coach_customizations::text like '%Alerta F5 general%')::text from public.athletes_profile where id='${ATH1}';`)[0][0] === 'true';
    return ['aviso + herramienta=Mi herramienta F5 + alerta guardada + macros intactos', `${msg.includes('Alertas, herramientas y gráfica guardadas') ? 'aviso' : `aviso="${msg.slice(0, 60)}"`} + herramienta=${stored} + ${alertSaved ? 'alerta guardada' : 'alerta NO guardada'} + macros ${before === customMacros(ATH1) ? 'intactos' : 'CAMBIARON'}`];
  });
  await step('08c', 'sincronización: el atleta ve el plan versionado, la herramienta y la alerta guardadas, y nada heredado de macros ni histórico (aún no hay calendario heredado)', async () => {
    await ca.page.goto(`${APP_URL}/client/arquitecto`);
    await ca.page.getByText('Plan nutricional aprobado').waitFor();
    await ca.page.waitForTimeout(800);
    const txt = await bodyText(ca.page);
    const ok = txt.includes('Plan vigente') && txt.includes('Plan aprobado') && txt.includes('Mi herramienta F5') && /Alerta F5 general/i.test(txt) && !/Auditando Algoritmo/i.test(txt) && (await ca.page.getByTestId('legacy-history').count()) === 0;
    return ['plan versionado + herramienta + alerta, sin bloque heredado ni histórico', ok ? 'plan versionado + herramienta + alerta, sin bloque heredado ni histórico' : `incompleto: ${txt.slice(0, 100)}`];
  });
  await step('08d', 'atleta SIN programa: el coach conserva los controles heredados y la explicación correspondiente', async () => {
    await page.goto(`${APP_URL}/coach/client/${A3.profileId}`);
    await page.getByRole('button', { name: /Nutrición y UI/ }).click();
    await page.getByText('Este atleta no tiene un programa con nutrición.').waitFor();
    const c = await legacyControls(page);
    await shot(page, 'coach-sin-programa');
    await page.locator('[role="note"]').first().screenshot({ path: resolve(dir, `${tag}-aviso-sin-programa.png`) }).catch(() => {});
    return ['macros=>=1 + guardar heredado=1 + guardar herramientas=0 + panel=0', `macros=${c.macros >= 1 ? '>=1' : c.macros} + guardar heredado=${c.saveLegacy} + guardar herramientas=${c.saveTools} + panel=${c.panel}`];
  });
  await step('08e', 'atleta SIN programa: el coach guarda macros heredados y se persisten', async () => {
    await page.locator('div:has(> label:text-is("Proteína (g)")) > input').first().fill('777');
    const n = dialogs.length;
    await page.getByRole('button', { name: /Guardar Macros, UI y Calendario Nutricional/ }).click();
    await page.waitForTimeout(1500);
    const msg = dialogs.slice(n).join(' / ');
    const stored = sql(`select coalesce(custom_macros->'totals'->>'protein','<null>') from public.athletes_profile where id='${A3.profileId}';`)[0][0];
    return ['aviso de guardado + protein=777', `${msg.includes('Módulo Nutricional Guardado') ? 'aviso de guardado' : `aviso="${msg.slice(0, 60)}"`} + protein=${stored}`];
  });
  const ca3 = await mk('atleta-sin-programa');
  await login(ca3.page, A3.email, A3.password);
  await step('08f', 'sincronización heredada: el atleta SIN programa ve los macros que guardó el coach y no el plan versionado', async () => {
    await ca3.page.goto(`${APP_URL}/client/arquitecto`);
    await ca3.page.waitForTimeout(2500);
    const txt = await bodyText(ca3.page);
    await shot(ca3.page, 'atleta-sin-programa');
    return ['macros heredados (777) y sin plan versionado', `${txt.includes('777') ? 'macros heredados (777)' : 'sin 777'} y ${txt.includes('Plan nutricional aprobado') ? 'CON plan versionado' : 'sin plan versionado'}`];
  });

  // ---------------- 8g. Histórico heredado y exportables ----------------
  const LEGACY_CAL = [{ day: 'Lunes', meal: 'Comida 1', food: 'Pollo y arroz', scale: '150 g', macros: 'P30 C40 G10', reason: 'base' }, { day: 'Martes', meal: 'Comida 1', food: 'Avena', scale: '80 g', macros: 'P10 C50 G6', reason: 'base' }];
  sql(`update public.athletes_profile set routine_status='APPROVED', custom_macros='${JSON.stringify({ totals: { calories: 2000, protein: 150, carbs: 200, fats: 60 }, meals: [], weekly_calendar: LEGACY_CAL })}'::jsonb where id='${ATH1}';`);
  const downloadOf = async (p, name) => {
    const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name }).click()]);
    const path = await dl.path();
    const buf = path ? readFileSync(path) : Buffer.alloc(0);
    return { file: dl.suggestedFilename(), size: buf.length, head: buf.subarray(0, 4).toString('latin1'), text: buf.toString('latin1') };
  };
  await step('08g', 'atleta CON programa y calendario heredado: el coach ve el histórico (solo lectura, no es el plan vigente) y exporta PDF y Excel', async () => {
    await openNutritionTab(page, ATH1);
    const box = page.getByTestId('legacy-history');
    await box.waitFor();
    await box.locator('summary').click();
    const note = (await box.innerText()).replace(/\s+/g, ' ');
    const c = await legacyControls(page);
    const pdf = await downloadOf(page, 'Exportar histórico (PDF)');
    const xlsx = await downloadOf(page, 'Exportar histórico (Excel)');
    const editable = await box.locator('input, textarea, select').count();
    await box.screenshot({ path: resolve(dir, `${tag}-historico-coach.png`) }).catch(() => {});
    const ok = /No es su plan vigente/.test(note) && /Histórico heredado/i.test(note) && editable === 0 && c.macros === 0 && c.saveLegacy === 0
      && /^Historico_calendario_heredado_.*\.pdf$/.test(pdf.file) && pdf.head === '%PDF' && pdf.text.includes('CALENDARIO NUTRICIONAL HEREDADO') && pdf.text.includes('No es el plan vigente')
      && /^Historico_calendario_heredado_.*\.xlsx$/.test(xlsx.file) && xlsx.head.startsWith('PK') && xlsx.size > 1000;
    return ['histórico solo lectura, identificado, PDF y Excel con nombre y marca de histórico', ok ? 'histórico solo lectura, identificado, PDF y Excel con nombre y marca de histórico' : `nota="${note.slice(0, 80)}" editables=${editable} macros=${c.macros} pdf=${pdf.file}/${pdf.head} xlsx=${xlsx.file}/${xlsx.head}/${xlsx.size}`];
  });
  await step('08h', 'el atleta CON programa ve el histórico separado del plan vigente y puede exportarlo', async () => {
    await ca.page.goto(`${APP_URL}/client/arquitecto`);
    await ca.page.getByText('Plan nutricional aprobado').waitFor();
    const box = ca.page.getByTestId('legacy-history');
    await box.waitFor();
    await box.locator('summary').click();
    const note = (await box.innerText()).replace(/\s+/g, ' ');
    const txt = await bodyText(ca.page);
    const pdf = await downloadOf(ca.page, 'Exportar histórico (PDF)');
    await box.screenshot({ path: resolve(dir, `${tag}-historico-atleta.png`) }).catch(() => {});
    const planFirst = txt.indexOf('Plan vigente') >= 0 && txt.toLowerCase().indexOf('plan vigente') < txt.toLowerCase().indexOf('histórico heredado');
    const ok = /No es tu plan vigente/.test(note) && planFirst && /^Historico_calendario_heredado_.*\.pdf$/.test(pdf.file) && pdf.head === '%PDF';
    return ['histórico después del plan vigente, identificado y exportable', ok ? 'histórico después del plan vigente, identificado y exportable' : `nota="${note.slice(0, 80)}" planFirst=${planFirst} pdf=${pdf.file}/${pdf.head}`];
  });

  // ---------------- 8i. Pantalla antigua del atleta mientras se activa el programa ----------------
  const cf = await mk('atleta-laboratorio-antiguo');
  const cs = await mk('atleta-pantalla-antigua');
  await login(cs.page, AS.email, AS.password);
  await step('08i', 'pantalla antigua: el servidor rechaza la escritura heredada y la interfaz lo explica sin afirmar que se guardó', async () => {
    await cs.page.goto(`${APP_URL}/client/arquitecto`);
    await cs.page.getByRole('heading', { name: /Recalibración Biométrica/i }).waitFor();
    // Con la pantalla ya cargada (sin programa), el coach activa un programa con nutrición.
    sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
         values ('${AS.profileId}', (select id from public.coaches_profile where user_id='${A.coachE.id}'), 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`);
    const legacyBefore = sql(`select coalesce(weight::text,'<null>')||' # '||coalesce(custom_macros::text,'<null>')||' # '||coalesce(food_preferences::text,'<null>') from public.athletes_profile where id='${AS.profileId}';`)[0][0];
    await cs.page.locator('input[type="number"]').first().fill('82');
    const n = dialogs.length;
    await cs.page.getByRole('button', { name: /Iniciar Recalibración/i }).click();
    await cs.page.getByRole('heading', { name: /Recalibración Biométrica/i }).waitFor({ state: 'detached' });
    await cs.page.waitForTimeout(1500);
    const afterText = await bodyText(cs.page);
    const msg = dialogs.slice(n).filter((d) => d.startsWith('atleta-pantalla-antigua')).join(' / ');
    const stored = sql(`select coalesce(weight::text,'<null>')||' # '||coalesce(custom_macros::text,'<null>')||' # '||coalesce(food_preferences::text,'<null>') from public.athletes_profile where id='${AS.profileId}';`)[0][0];
    const overlay = await cs.page.getByRole('heading', { name: /Recalibración Biométrica/i }).count();
    await shot(cs.page, 'atleta-pantalla-antigua');
    const ok = /No se guardó nada/.test(msg) && !/Biometría actualizada|Recalibrados|Guardado/i.test(msg) && stored === legacyBefore && overlay === 0 && /plan nutricional/i.test(afterText);
    return ['aviso "No se guardó nada", sin afirmar guardado, datos intactos, pantalla recargada con el plan versionado', ok ? 'aviso "No se guardó nada", sin afirmar guardado, datos intactos, pantalla recargada con el plan versionado' : `aviso="${msg.slice(0, 120)}" datos=${stored} (antes ${legacyBefore}) overlay=${overlay} pantalla="${afterText.slice(0, 160)}"`];
  });

  // 8j. Laboratorio de alimentos abierto antes de activarse el programa: la escritura de preferencias y macros se rechaza.
  await login(cf.page, AF.email, AF.password);
  await step('08j', 'laboratorio de alimentos antiguo: el servidor rechaza food_preferences/custom_macros, se explica sin afirmar que se guardó y se recarga', async () => {
    await cf.page.goto(`${APP_URL}/client/arquitecto`);
    await cf.page.getByRole('heading', { name: /Laboratorio Biológico/i }).waitFor();
    sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
         values ('${AF.profileId}', (select id from public.coaches_profile where user_id='${A.coachE.id}'), 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`);
    for (const cat of ['Proteínas', 'Carbohidratos', 'Grasas']) {
      const col = cf.page.locator('h2').filter({ hasText: cat }).locator('xpath=..');
      await col.locator('label').nth(0).click();
      await col.locator('label').nth(1).click();
    }
    const n = dialogs.length;
    await cf.page.getByRole('button', { name: /Generar Mi Dieta y Enviar a Coach/i }).click();
    await cf.page.getByRole('heading', { name: /Laboratorio Biológico/i }).waitFor({ state: 'detached' });
    await cf.page.waitForTimeout(1500);
    const afterText = await bodyText(cf.page);
    const msg = dialogs.slice(n).filter((d) => d.startsWith('atleta-laboratorio-antiguo')).join(' / ');
    const stored = sql(`select coalesce(custom_macros::text,'<null>')||' # '||coalesce(food_preferences::text,'<null>') from public.athletes_profile where id='${AF.profileId}';`)[0][0];
    await shot(cf.page, 'atleta-laboratorio-antiguo');
    const ok = /No se guardó nada/.test(msg) && !/Recalibrados|enviada al Coach/i.test(msg) && stored === '<null> # <null>' && /plan nutricional/i.test(afterText);
    return ['aviso "No se guardó nada", datos heredados intactos, pantalla recargada con el plan versionado', ok ? 'aviso "No se guardó nada", datos heredados intactos, pantalla recargada con el plan versionado' : `aviso="${msg.slice(0, 120)}" datos=${stored} pantalla="${afterText.slice(0, 120)}"`];
  });

  // ---------------- 8k. Alerta y herramientas predeterminadas: no se presentan como instrucciones del coach ----------------
  const mkx = async (name) => { const c = await mk(name); extraContexts.push(c.context); return c; };
  const EXAMPLE = /Regla Innegociable|70\s?%|Estudio Clínico Deportivo|Aquí va la teoría|Reglas de Pesaje|Las carnes crudas/i;
  const banners = (p) => p.getByText('Toca para leer el mensaje...').count();
  const cnp = await mkx('atleta-programa-sin-personalizacion');
  await login(cnp.page, ANP.email, ANP.password);
  await step('08k', 'atleta CON programa y SIN personalizaciones guardadas: no ve la regla del 70 % ni herramientas de ejemplo como si fueran de su coach', async () => {
    await cnp.page.goto(`${APP_URL}/client/arquitecto`);
    await cnp.page.getByText('Plan nutricional aprobado').waitFor();
    await cnp.page.waitForTimeout(800);
    const txt = await bodyText(cnp.page);
    const n = await banners(cnp.page);
    await shot(cnp.page, 'atleta-programa-sin-personalizacion');
    const ok = n === 0 && !EXAMPLE.test(txt) && txt.includes('El coach aún no ha añadido herramientas.');
    return ['0 alertas, sin ejemplos, aviso de «aún no ha añadido herramientas»', ok ? '0 alertas, sin ejemplos, aviso de «aún no ha añadido herramientas»' : `alertas=${n} ejemplo=${EXAMPLE.test(txt)}`];
  });
  await step('08l', 'el coach de ese atleta CON programa y SIN personalizaciones: el editor no siembra alertas ni herramientas de ejemplo', async () => {
    await openNutritionTab(page, ANP.profileId);
    const txt = await bodyText(page);
    const toolInputs = await page.locator('label', { hasText: /nombre corto/i }).count();
    const ok = txt.includes('No hay banners activos.') && toolInputs === 0 && !EXAMPLE.test(txt);
    return ['sin banners ni herramientas sembradas', ok ? 'sin banners ni herramientas sembradas' : `banners vacíos=${txt.includes('No hay banners activos.')} herramientas=${toolInputs} ejemplo=${EXAMPLE.test(txt)}`];
  });
  const cn0 = await mkx('atleta-sin-programa-sin-personalizacion');
  await login(cn0.page, AN0.email, AN0.password);
  await step('08m', 'atleta SIN programa y SIN personalizaciones: tampoco ve la alerta predeterminada; la que el coach guarda de verdad sí se muestra', async () => {
    await cn0.page.goto(`${APP_URL}/client/arquitecto`);
    await cn0.page.getByText('Caja de Herramientas Clínicas').waitFor();
    await cn0.page.waitForTimeout(800);
    const before = await bodyText(cn0.page);
    const nBefore = await banners(cn0.page);
    await openNutritionTab(page, AN0.profileId).catch(async () => { await page.goto(`${APP_URL}/coach/client/${AN0.profileId}`); await page.getByRole('button', { name: /Nutrición y UI/ }).click(); });
    const coachEmpty = (await bodyText(page)).includes('No hay banners activos.');
    await page.getByRole('button', { name: 'Añadir', exact: true }).click();
    await page.getByPlaceholder('Título del Banner...').last().fill('Alerta guardada sin programa');
    const n = dialogs.length;
    await page.getByRole('button', { name: /Guardar Macros, UI y Calendario Nutricional/ }).click();
    await page.waitForTimeout(1500);
    const msg = dialogs.slice(n).join(' / ');
    await cn0.page.reload();
    await cn0.page.getByText('Caja de Herramientas Clínicas').waitFor();
    await cn0.page.waitForTimeout(800);
    const after = await bodyText(cn0.page);
    const nAfter = await banners(cn0.page);
    const ok = nBefore === 0 && !EXAMPLE.test(before) && coachEmpty && msg.includes('Módulo Nutricional Guardado') && nAfter === 1 && after.includes('Alerta guardada sin programa');
    return ['antes 0 alertas y sin ejemplos; tras guardar, 1 alerta real', ok ? 'antes 0 alertas y sin ejemplos; tras guardar, 1 alerta real' : `antes=${nBefore} ejemplo=${EXAMPLE.test(before)} editorVacío=${coachEmpty} aviso="${msg.slice(0, 50)}" después=${nAfter}`];
  });

  // ---------------- 8n. Guardados sin filas: no se muestra éxito ni se actualiza el estado local ----------------
  await step('08n', 'coach con pantalla abierta cuando el atleta se reasigna a otro coach (RLS: 0 filas sin error): ni guardado de macros ni cambio de estado se presentan como hechos', async () => {
    await page.goto(`${APP_URL}/coach/client/${AZ.profileId}`);
    await page.getByRole('button', { name: /Nutrición y UI/ }).click();
    await page.getByText('Este atleta no tiene un programa con nutrición.').waitFor();
    sql(`update public.athletes_profile set coach_id=(select id from public.coaches_profile where user_id='${A.coachE2.id}') where id='${AZ.profileId}';`);
    await page.locator('div:has(> label:text-is("Proteína (g)")) > input').first().fill('321');
    let n = dialogs.length;
    await page.getByRole('button', { name: /Guardar Macros, UI y Calendario Nutricional/ }).click();
    await page.waitForTimeout(1500);
    const saveMsg = dialogs.slice(n).join(' / ');
    const macrosNow = sql(`select coalesce(custom_macros::text,'<null>') from public.athletes_profile where id='${AZ.profileId}';`)[0][0];
    n = dialogs.length;
    const select = page.locator('select', { has: page.locator('option[value="APPROVED"]') }).first();
    await select.selectOption('PENDING_AUDIT');
    await page.waitForTimeout(1500);
    const statusMsg = dialogs.slice(n).join(' / ');
    const statusNow = sql(`select coalesce(routine_status,'<null>') from public.athletes_profile where id='${AZ.profileId}';`)[0][0];
    const shown = await select.inputValue();
    const ok = /No se guardó nada/.test(saveMsg) && !/✅/.test(saveMsg) && macrosNow === '<null>'
      && /No se guardó nada/.test(statusMsg) && !/Bloqueado|✅|🔒/.test(statusMsg) && statusNow === 'NEW' && shown === 'NEW';
    return ['avisos «No se guardó nada», datos y estado intactos, selector sin cambiar', ok ? 'avisos «No se guardó nada», datos y estado intactos, selector sin cambiar' : `guardar="${saveMsg.slice(0, 60)}" macros=${macrosNow.slice(0, 20)} estado="${statusMsg.slice(0, 60)}" bd=${statusNow} selector=${shown}`];
  });

  // Respuestas SIMULADAS de 0 filas (200 y cuerpo vacío) para la escritura del atleta: no hay forma real de provocarlas
  // con su propia sesión sin romper el inicio de sesión. Se dejan constancia de que son simuladas.
  const emptyOk = (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  const patchOnly = (handler) => async (route) => (route.request().method() === 'PATCH' ? handler(route) : route.fallback());
  const clickRecal = async (p, weight) => {
    await p.getByRole('heading', { name: /Recalibración Biométrica/i }).waitFor();
    await p.locator('input[type="number"]').first().fill(weight);
    await p.getByRole('button', { name: /Iniciar Recalibración/i }).click();
  };
  const dbRow = (id) => sql(`select coalesce(weight::text,'<null>')||' # '||coalesce(routine_status,'<null>') from public.athletes_profile where id='${id}';`)[0][0];

  const car1 = await mkx('atleta-cero-filas-estado');
  await login(car1.page, AR1.email, AR1.password);
  await step('08o', '[0 filas SIMULADAS] atleta: la biometría se guarda pero el envío a auditoría devuelve 0 filas: se avisa del guardado parcial, sin «Biometría actualizada» ni estado local nuevo', async () => {
    let patches = 0;
    await car1.page.route('**/rest/v1/athletes_profile*', patchOnly((route) => { patches += 1; return patches === 1 ? route.fallback() : emptyOk(route); }));
    await car1.page.goto(`${APP_URL}/client/arquitecto`);
    const n = dialogs.length;
    await clickRecal(car1.page, '77');
    await car1.page.waitForTimeout(2500);
    const msg = dialogs.slice(n).filter((d) => d.startsWith('atleta-cero-filas-estado')).join(' / ');
    const row = dbRow(AR1.profileId);
    const ok = patches >= 2 && /se guardaron, pero no se pudo enviar a auditoría/.test(msg) && !/Biometría actualizada/.test(msg) && row === '77 # NEW';
    return ['aviso de guardado parcial, sin éxito, BD 77 # NEW', ok ? 'aviso de guardado parcial, sin éxito, BD 77 # NEW' : `PATCH=${patches} aviso="${msg.slice(0, 90)}" bd=${row}`];
  });
  const car2 = await mkx('atleta-cero-filas-biometria');
  await login(car2.page, AR2.email, AR2.password);
  await step('08p', '[0 filas SIMULADAS] atleta: la escritura de biometría devuelve 0 filas: no se avanza ni se muestra éxito', async () => {
    await car2.page.route('**/rest/v1/athletes_profile*', patchOnly(emptyOk));
    await car2.page.goto(`${APP_URL}/client/arquitecto`);
    const n = dialogs.length;
    await clickRecal(car2.page, '78');
    await car2.page.waitForTimeout(2000);
    const msg = dialogs.slice(n).filter((d) => d.startsWith('atleta-cero-filas-biometria')).join(' / ');
    const stillThere = await car2.page.getByRole('heading', { name: /Recalibración Biométrica/i }).count();
    const row = dbRow(AR2.profileId);
    const ok = /No se guardó nada: el servidor no aplicó el cambio/.test(msg) && !/✅|actualizada/.test(msg) && stillThere === 1 && row === '<null> # NEW';
    return ['aviso «No se guardó nada», sigue en la recalibración, BD sin cambios', ok ? 'aviso «No se guardó nada», sigue en la recalibración, BD sin cambios' : `aviso="${msg.slice(0, 90)}" recalibración=${stillThere} bd=${row}`];
  });
  const car3 = await mkx('atleta-guardado-correcto');
  await login(car3.page, AR3.email, AR3.password);
  await step('08q', 'atleta: guardado correcto de biometría y envío a auditoría (1 fila cada uno): aviso de éxito y estado PENDING_AUDIT en BD', async () => {
    await car3.page.goto(`${APP_URL}/client/arquitecto`);
    const n = dialogs.length;
    await clickRecal(car3.page, '79');
    await car3.page.waitForTimeout(2500);
    const msg = dialogs.slice(n).filter((d) => d.startsWith('atleta-guardado-correcto')).join(' / ');
    const row = dbRow(AR3.profileId);
    const ok = /Biometría actualizada/.test(msg) && row === '79 # PENDING_AUDIT';
    return ['aviso de éxito y BD 79 # PENDING_AUDIT', ok ? 'aviso de éxito y BD 79 # PENDING_AUDIT' : `aviso="${msg.slice(0, 90)}" bd=${row}`];
  });

  // ---------------- 8r. Pantalla antigua del coach cuando se activa un programa con nutrición ----------------
  const GUARDAR_HEREDADO = /Guardar Macros, UI y Calendario Nutricional/;
  const GUARDAR_VERSIONADO = /Guardar alertas, herramientas y gráfica/;
  const PANEL = (p) => p.locator('h3', { hasText: 'Versiones del plan nutricional' });
  const SIN_PROGRAMA = (p) => p.getByText('Este atleta no tiene un programa con nutrición.');
  const customRow = (id) => sql(`select coalesce(custom_macros::text,'<null>')||' # '||coalesce(coach_customizations::text,'<null>') from public.athletes_profile where id='${id}';`)[0][0];
  const programRow = (id) => sql(`select coalesce(string_agg(service_focus||'/'||status, ','), '<ninguno>') from public.athlete_programs where athlete_id='${id}';`)[0][0];
  const EDITED = 'Alerta editada con pantalla antigua';
  let frozenBefore;
  await step('08r', 'coach con pantalla antigua: otra sesión activa un programa con nutrición y el servidor rechaza la escritura heredada; se explica qué no se guardó, se conservan las ediciones y aparece el panel', async () => {
    await page.goto(`${APP_URL}/coach/client/${ACS.profileId}`);
    await page.getByRole('button', { name: /Nutrición y UI/ }).click();
    await SIN_PROGRAMA(page).waitFor();
    const panelBefore = await PANEL(page).count();
    await page.getByRole('button', { name: 'Añadir', exact: true }).click();
    await page.getByPlaceholder('Título del Banner...').last().fill(EDITED);
    frozenBefore = customRow(ACS.profileId);
    sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
         values ('${ACS.profileId}', (select id from public.coaches_profile where user_id='${A.coachE.id}'), 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`);
    const n = dialogs.length;
    await page.getByRole('button', { name: GUARDAR_HEREDADO }).click();
    await PANEL(page).waitFor();
    await page.waitForTimeout(600);
    const msg = dialogs.slice(n).join(' / ');
    const kept = await page.getByPlaceholder('Título del Banner...').last().inputValue();
    const nowButton = await page.getByRole('button', { name: GUARDAR_VERSIONADO }).count();
    const legacyGone = (await SIN_PROGRAMA(page).count()) === 0;
    await shot(page, 'coach-pantalla-antigua-rechazo');
    const after = customRow(ACS.profileId);
    const checks = {
      panelAntes: panelBefore === 0, noGuardoHeredado: /macros y calendario heredados NO se guardaron/.test(msg), edicionesPendientes: /alertas, herramientas y gráfica siguen en pantalla y TODAVÍA NO se han guardado/.test(msg),
      indicaBoton: /«Guardar alertas, herramientas y gráfica»/.test(msg), panelRecargaAhora: /se vuelve a cargar ahora/.test(msg), edicionConservada: kept === EDITED, botonVersionado: nowButton === 1,
      formularioHeredadoFuera: legacyGone, nadaGuardadoEnBD: after === frozenBefore, unSoloAviso: dialogs.slice(n).length === 1,
    };
    const bad = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
    return ['aviso claro, edición conservada, panel visible, botón de alertas/herramientas/gráfica y nada guardado en BD', bad.length === 0 ? 'aviso claro, edición conservada, panel visible, botón de alertas/herramientas/gráfica y nada guardado en BD' : `fallan: ${bad.join(', ')}; aviso="${msg.slice(0, 160)}" kept="${kept}"`];
  });
  await step('08s', 'tras el rechazo, el reintento MANUAL guarda solo alertas, herramientas y gráfica con las ediciones conservadas; no se guardan macros ni calendario heredados', async () => {
    const n = dialogs.length;
    await page.getByRole('button', { name: GUARDAR_VERSIONADO }).click();
    await page.waitForTimeout(1500);
    const msg = dialogs.slice(n).join(' / ');
    const stored = sql(`select coalesce(coach_customizations->'alerts'->0->>'title','<null>')||' # '||coalesce(custom_macros::text,'<null>') from public.athletes_profile where id='${ACS.profileId}';`)[0][0];
    const macrosBefore = frozenBefore.split(' # ')[0];
    const ok = /Alertas, herramientas y gráfica guardadas/.test(msg) && stored === `${EDITED} # ${macrosBefore}` && dialogs.slice(n).length === 1;
    return ['aviso de guardado y BD con la alerta editada, macros heredados sin cambios', ok ? 'aviso de guardado y BD con la alerta editada, macros heredados sin cambios' : `aviso="${msg.slice(0, 120)}" bd="${stored.slice(0, 120)}"`];
  });
  await step('08t', 'coach activa con el botón real un programa con nutrición: sin recargar, el panel de versiones aparece y el formulario heredado desaparece', async () => {
    await page.goto(`${APP_URL}/coach/client/${ACB.profileId}`);
    await page.getByRole('button', { name: 'Activar programa contratado' }).waitFor();
    const n = dialogs.length;
    await page.getByRole('button', { name: 'Activar programa contratado' }).click();
    await page.getByText('Configurar programa').waitFor({ state: 'detached' });
    await page.waitForTimeout(800);
    const msg = dialogs.slice(n).join(' / ');
    await page.getByRole('button', { name: /Nutrición y UI/ }).click();
    await PANEL(page).waitFor();
    await shot(page, 'coach-activacion-nutricion');
    const legacyGone = (await SIN_PROGRAMA(page).count()) === 0;
    const hasNewDraft = await page.getByRole('button', { name: 'Nuevo borrador' }).count();
    const programs = programRow(ACB.profileId);
    const ok = /Programa activado correctamente/.test(msg) && /ya está disponible/.test(msg) && legacyGone && hasNewDraft === 1 && /^BOTH\/(ACTIVE|SCHEDULED)$/.test(programs);
    return ['activación confirmada, panel visible sin recargar, formulario heredado fuera y programa BOTH creado por la RPC', ok ? 'activación confirmada, panel visible sin recargar, formulario heredado fuera y programa BOTH creado por la RPC' : `aviso="${msg.slice(0, 160)}" heredadoFuera=${legacyGone} nuevoBorrador=${hasNewDraft} programa=${programs}`];
  });
  await step('08u', 'coach activa un programa SOLO de entrenamiento: no se marca nutrición versionada (sigue el formulario heredado, sin panel ni aviso de plan versionado)', async () => {
    await page.goto(`${APP_URL}/coach/client/${ACT.profileId}`);
    await page.getByRole('button', { name: 'Activar programa contratado' }).waitFor();
    const n = dialogs.length;
    await page.getByRole('button', { name: 'Activar programa contratado' }).click();
    await page.getByText('Configurar programa').waitFor({ state: 'detached' });
    await page.waitForTimeout(800);
    const msg = dialogs.slice(n).join(' / ');
    await page.getByRole('button', { name: /Nutrición y UI/ }).click();
    await SIN_PROGRAMA(page).waitFor();
    const panels = await PANEL(page).count();
    const programs = programRow(ACT.profileId);
    const ok = /Programa activado correctamente/.test(msg) && !/versionado/.test(msg) && panels === 0 && /^TRAINING\/(ACTIVE|SCHEDULED)$/.test(programs);
    return ['programa TRAINING creado, sin mención del plan versionado, sin panel y con el formulario heredado', ok ? 'programa TRAINING creado, sin mención del plan versionado, sin panel y con el formulario heredado' : `aviso="${msg.slice(0, 160)}" paneles=${panels} programa=${programs}`];
  });

  // ---------------- 8v. Sincronización del plan efectivo con el atleta que tiene la pantalla abierta (F5.3) ----------------
  // Mecanismo: consulta al servidor al volver a la pestaña (visibilitychange/focus), al recuperar la red (online), cada 5 min con la pestaña visible
  // y a demanda. No hay suscripción en vivo. Los eventos se disparan a mano para no depender de esperas largas.
  const csy = await mkx('atleta-sincronizacion');
  await login(csy.page, ASY.email, ASY.password);
  const fire = (p, what) => p.evaluate((w) => {
    if (w === 'online') window.dispatchEvent(new Event('online'));
    else if (w === 'hidden' || w === 'visible') {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => w });
      document.dispatchEvent(new Event('visibilitychange'));
    }
  }, what);
  const planTitle = (p) => p.locator('section', { hasText: 'Plan nutricional aprobado' }).locator('h3');
  const syncReq = { plan: 0, gate: 0 };
  csy.page.on('request', (r) => {
    if (r.url().includes('/rest/v1/rpc/genesis_get_effective_nutrition_plan')) syncReq.plan += 1;
    else if (r.method() === 'GET' && r.url().includes('/rest/v1/athlete_programs')) syncReq.gate += 1;
  });
  let lastForced = 0;
  await step('08v', 'atleta con la pantalla abierta: el coach publica otra versión y el atleta la ve al revalidar (sin recargar la página); muestra cuándo se actualizó', async () => {
    await csy.page.goto(`${APP_URL}/client/arquitecto`);
    await planTitle(csy.page).filter({ hasText: 'Plan sync A' }).waitFor();
    await csy.page.evaluate(() => { window.__sinRecarga = 'marca'; });
    await publishVersion(PSY, ASY.profileId, 'Plan sync B');
    const stillA = await planTitle(csy.page).filter({ hasText: 'Plan sync A' }).count();
    await fire(csy.page, 'online'); lastForced = Date.now();
    await planTitle(csy.page).filter({ hasText: 'Plan sync B' }).waitFor();
    const marker = await csy.page.evaluate(() => window.__sinRecarga);
    const stamp = await csy.page.getByTestId('nutrition-updated').textContent();
    await shot(csy.page, 'atleta-sincronizacion');
    const ok = stillA === 1 && marker === 'marca' && /Actualizado a las \d/.test(stamp ?? '') && (await planTitle(csy.page).filter({ hasText: 'Plan sync A' }).count()) === 0;
    return ['antes de revalidar sigue A; tras revalidar muestra B, misma página (sin recarga) y la hora de actualización', ok ? 'antes de revalidar sigue A; tras revalidar muestra B, misma página (sin recarga) y la hora de actualización' : `A antes=${stillA} marca=${marker} hora="${stamp}"`];
  });
  await step('08w', 'si la actualización falla por red se conserva lo último recibido y se avisa; si el servidor deja de autorizar la lectura se retira el plan; "Actualizar" lo recupera', async () => {
    sink.tolerate = true;
    try {
      await csy.page.route('**/rest/v1/rpc/genesis_get_effective_nutrition_plan', (route) => route.abort());
      await fire(csy.page, 'online'); lastForced = Date.now();
      await csy.page.getByTestId('nutrition-stale').waitFor();
      const keepsB = await planTitle(csy.page).filter({ hasText: 'Plan sync B' }).count();
      const staleText = clean(await csy.page.getByTestId('nutrition-stale').textContent());
      await csy.page.unroute('**/rest/v1/rpc/genesis_get_effective_nutrition_plan');
      await fire(csy.page, 'online'); lastForced = Date.now();
      await csy.page.getByTestId('nutrition-stale').waitFor({ state: 'detached' });
      // El servidor deja de autorizar la lectura (error explícito): el plan anterior NO se conserva en pantalla.
      await csy.page.route('**/rest/v1/rpc/genesis_get_effective_nutrition_plan', (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'GENESIS_NUTRITION_PROGRAM_FORBIDDEN', details: null, hint: null }) }));
      await fire(csy.page, 'online'); lastForced = Date.now();
      await csy.page.getByTestId('nutrition-error-DENIED').waitFor();
      const deniedText = clean(await csy.page.getByTestId('nutrition-error-DENIED').textContent());
      const planGone = await planTitle(csy.page).count();
      await csy.page.unroute('**/rest/v1/rpc/genesis_get_effective_nutrition_plan');
      // Sesión expirada (respuesta real de PostgREST para un JWT vencido: 401 PGRST303): mensaje propio, no se presenta como denegación de permisos.
      await csy.page.getByRole('button', { name: 'Reintentar' }).click().catch(() => {});
      await planTitle(csy.page).filter({ hasText: 'Plan sync B' }).waitFor();
      await csy.page.route('**/rest/v1/rpc/genesis_get_effective_nutrition_plan', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST303', details: null, hint: null, message: 'JWT expired' }) }));
      await fire(csy.page, 'online'); lastForced = Date.now();
      await csy.page.getByTestId('nutrition-error-SESSION').waitFor();
      const sessionText = clean(await csy.page.getByTestId('nutrition-error-SESSION').textContent());
      const sessionPlanGone = await planTitle(csy.page).count();
      const deniedShownForSession = await csy.page.getByTestId('nutrition-error-DENIED').count();
      await csy.page.unroute('**/rest/v1/rpc/genesis_get_effective_nutrition_plan');
      // Recuperación a demanda: el botón "Reintentar" del estado de error (la actualización manual solo existe con un plan mostrado).
      await csy.page.getByRole('button', { name: 'Reintentar' }).click();
      await planTitle(csy.page).filter({ hasText: 'Plan sync B' }).waitFor();
      const ok = keepsB === 1 && /No pudimos actualizar/.test(staleText) && /lo último recibido/.test(staleText) && planGone === 0 && /no autoriza ahora esta lectura/.test(deniedText)
        && /sesión expiró/.test(sessionText) && sessionPlanGone === 0 && deniedShownForSession === 0;
      return ['red: conserva B y avisa; denegación comprobada: retira el plan con su mensaje; sesión expirada: retira el plan con otro mensaje; reintento: vuelve B', ok ? 'red: conserva B y avisa; denegación comprobada: retira el plan con su mensaje; sesión expirada: retira el plan con otro mensaje; reintento: vuelve B' : `conserva=${keepsB} aviso="${staleText.slice(0, 60)}" denegación="${deniedText.slice(0, 60)}" sesión="${sessionText.slice(0, 60)}" planRetirado=${planGone === 0}/${sessionPlanGone === 0} denegaciónParaSesión=${deniedShownForSession}`];
    } finally { sink.tolerate = false; }
  });
  await step('08x', 'pestaña oculta: no se consulta; al volver a verla con el programa pausado por el servidor el plan deja de mostrarse como vigente', async () => {
    sql(`update public.athlete_programs set status='PAUSED' where id='${PSY}';`);
    try {
      const before = syncReq.plan;
      await fire(csy.page, 'hidden');
      await csy.page.waitForTimeout(1500);
      const hiddenCalls = syncReq.plan - before;
      const stillB = await planTitle(csy.page).filter({ hasText: 'Plan sync B' }).count();
      await csy.page.waitForTimeout(Math.max(0, 21000 - (Date.now() - lastForced)));
      await fire(csy.page, 'visible');
      await csy.page.getByText('Tu programa está pausado. Consulta con tu coach.').waitFor();
      const planNow = await planTitle(csy.page).count();
      const ok = hiddenCalls === 0 && stillB === 1 && planNow === 0;
      return ['oculta: 0 consultas y sigue B; visible tras el intervalo: aviso de programa pausado y ningún plan como vigente', ok ? 'oculta: 0 consultas y sigue B; visible tras el intervalo: aviso de programa pausado y ningún plan como vigente' : `consultasOculta=${hiddenCalls} sigueB=${stillB} planTrasPausa=${planNow}`];
    } finally { sql(`update public.athlete_programs set status='ACTIVE' where id='${PSY}';`); await fire(csy.page, 'visible'); }
  });
  await step('08xa', 'un evento de visibilidad DENTRO del intervalo mínimo no se pierde: el cambio del servidor se ve después con un único intento posterior, sin consultas solapadas', async () => {
    await fire(csy.page, 'online'); lastForced = Date.now();
    await planTitle(csy.page).filter({ hasText: 'Plan sync B' }).waitFor();
    sql(`update public.athlete_programs set status='PAUSED' where id='${PSY}';`);
    try {
      const before = syncReq.plan;
      await fire(csy.page, 'visible');
      await csy.page.waitForTimeout(2000);
      const immediate = syncReq.plan - before;
      const stillB = await planTitle(csy.page).filter({ hasText: 'Plan sync B' }).count();
      await csy.page.getByText('Tu programa está pausado. Consulta con tu coach.').waitFor({ timeout: 30000 });
      await csy.page.waitForTimeout(1500);
      const total = syncReq.plan - before;
      const ok = immediate === 0 && stillB === 1 && total === 1;
      return ['dentro del intervalo: 0 consultas inmediatas y sigue B; después una sola consulta y aparece el aviso de pausa', ok ? 'dentro del intervalo: 0 consultas inmediatas y sigue B; después una sola consulta y aparece el aviso de pausa' : `inmediatas=${immediate} sigueB=${stillB} consultasTotales=${total}`];
    } finally { sql(`update public.athlete_programs set status='ACTIVE' where id='${PSY}';`); await csy.page.getByTestId('nutrition-refresh').click().catch(() => {}); }
  });
  await step('08y', 'el programa con nutrición se activa mientras el atleta tiene abierta la vista heredada: al revalidar pasa al plan versionado sin recargar; si la puerta no cambia no se recarga', async () => {
    const cgf = await mkx('atleta-puerta-en-vivo');
    await login(cgf.page, AGF.email, AGF.password);
    await cgf.page.goto(`${APP_URL}/client/arquitecto`);
    await cgf.page.getByText('Caja de Herramientas Clínicas').waitFor();
    await cgf.page.evaluate(() => { window.__sinRecarga = 'marca'; });
    let profileFetches = 0;
    cgf.page.on('request', (r) => { if (r.method() === 'GET' && r.url().includes('/rest/v1/athletes_profile')) profileFetches += 1; });
    const planBefore = await cgf.page.getByText('Plan nutricional aprobado').count();
    await fire(cgf.page, 'online');
    await cgf.page.waitForTimeout(1500);
    const reloadedWithoutChange = profileFetches;
    sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
         values ('${AGF.profileId}', (select id from public.coaches_profile where user_id='${A.coachE.id}'), 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`);
    await fire(cgf.page, 'online');
    await cgf.page.getByText('Plan nutricional aprobado').waitFor();
    const marker = await cgf.page.evaluate(() => window.__sinRecarga);
    await shot(cgf.page, 'atleta-puerta-en-vivo');
    const ok = planBefore === 0 && reloadedWithoutChange === 0 && marker === 'marca';
    return ['sin cambio de puerta no recarga el perfil; tras activarse aparece el plan versionado en la misma página', ok ? 'sin cambio de puerta no recarga el perfil; tras activarse aparece el plan versionado en la misma página' : `planAntes=${planBefore} recargasSinCambio=${reloadedWithoutChange} marca=${marker}`];
  });
  const patchesOf = (p) => { const c = { n: 0 }; p.on('request', (r) => { if (r.method() === 'PATCH' && r.url().includes('/rest/v1/athletes_profile')) c.n += 1; }); return c; };
  await step('08ya', 'recalibración con peso escrito sin guardar: otro actor activa un programa con nutrición; al revalidar se avisa qué NO se guardó (con lo escrito), no se envía ninguna escritura y se pasa al plan versionado', async () => {
    const c = await mkx('atleta-cambios-recalibracion');
    await login(c.page, ACH1.email, ACH1.password);
    await c.page.goto(`${APP_URL}/client/arquitecto`);
    await c.page.getByRole('heading', { name: /Recalibración Biométrica/i }).waitFor();
    await c.page.locator('input[type="number"]').first().fill('83');
    const patches = patchesOf(c.page);
    const before = sql(`select coalesce(weight::text,'<null>')||' # '||coalesce(custom_macros::text,'<null>')||' # '||coalesce(food_preferences::text,'<null>') from public.athletes_profile where id='${ACH1.profileId}';`)[0][0];
    sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
         values ('${ACH1.profileId}', (select id from public.coaches_profile where user_id='${A.coachE.id}'), 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`);
    await fire(c.page, 'online');
    await c.page.getByTestId('legacy-edits-notice').waitFor();
    const notice = clean(await c.page.getByTestId('legacy-edits-notice').textContent());
    const formGone = (await c.page.getByRole('heading', { name: /Recalibración Biométrica/i }).count()) === 0;
    const planShown = await c.page.getByText('Plan nutricional aprobado').count();
    await c.page.waitForTimeout(800);
    const after = sql(`select coalesce(weight::text,'<null>')||' # '||coalesce(custom_macros::text,'<null>')||' # '||coalesce(food_preferences::text,'<null>') from public.athletes_profile where id='${ACH1.profileId}';`)[0][0];
    await shot(c.page, 'atleta-cambios-heredados-recalibracion');
    await c.page.getByTestId('legacy-edits-dismiss').click();
    const dismissed = (await c.page.getByTestId('legacy-edits-notice').count()) === 0;
    const ok = /NO se guardó/.test(notice) && /Peso escrito: 83/.test(notice) && /díselo a tu coach/.test(notice) && formGone && planShown >= 1 && patches.n === 0 && after === before && dismissed;
    return ['aviso con lo escrito (peso 83), formulario fuera, plan versionado visible, 0 escrituras y BD intacta', ok ? 'aviso con lo escrito (peso 83), formulario fuera, plan versionado visible, 0 escrituras y BD intacta' : `aviso="${notice.slice(0, 120)}" formularioFuera=${formGone} plan=${planShown} PATCH=${patches.n} bdIgual=${after === before} cerrado=${dismissed}`];
  });
  await step('08yb', 'laboratorio de alimentos con selección sin guardar: al activarse un programa con nutrición se avisa cuántos alimentos NO se guardaron, sin escrituras automáticas', async () => {
    const c = await mkx('atleta-cambios-laboratorio');
    await login(c.page, ACH2.email, ACH2.password);
    await c.page.goto(`${APP_URL}/client/arquitecto`);
    await c.page.getByRole('heading', { name: /Laboratorio Biológico/i }).waitFor();
    for (const cat of ['Proteínas', 'Carbohidratos', 'Grasas']) {
      const col = c.page.locator('h2').filter({ hasText: cat }).locator('xpath=..');
      await col.locator('label').nth(0).click();
      await col.locator('label').nth(1).click();
    }
    const patches = patchesOf(c.page);
    const before = sql(`select coalesce(custom_macros::text,'<null>')||' # '||coalesce(food_preferences::text,'<null>') from public.athletes_profile where id='${ACH2.profileId}';`)[0][0];
    sql(`insert into public.athlete_programs (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at)
         values ('${ACH2.profileId}', (select id from public.coaches_profile where user_id='${A.coachE.id}'), 'ELITE', 'BOTH', 'ACTIVE', 8, 'WEEK', now() - interval '1 day', now() + interval '55 days');`);
    await fire(c.page, 'online');
    await c.page.getByTestId('legacy-edits-notice').waitFor();
    const notice = clean(await c.page.getByTestId('legacy-edits-notice').textContent());
    await c.page.waitForTimeout(800);
    const after = sql(`select coalesce(custom_macros::text,'<null>')||' # '||coalesce(food_preferences::text,'<null>') from public.athletes_profile where id='${ACH2.profileId}';`)[0][0];
    const labGone = (await c.page.getByRole('heading', { name: /Laboratorio Biológico/i }).count()) === 0;
    const ok = /Alimentos elegidos: 6/.test(notice) && /NO se guardó/.test(notice) && labGone && patches.n === 0 && after === before;
    return ['aviso con 6 alimentos sin guardar, laboratorio fuera, 0 escrituras y BD intacta', ok ? 'aviso con 6 alimentos sin guardar, laboratorio fuera, 0 escrituras y BD intacta' : `aviso="${notice.slice(0, 120)}" laboratorioFuera=${labGone} PATCH=${patches.n} bdIgual=${after === before}`];
  });
  await step('08z', 'al salir de la pantalla (cambio de ruta dentro de la aplicación) se detiene la revalidación: ya no hay consultas por volver a la pestaña ni por recuperar la red', async () => {
    await csy.page.evaluate(() => { window.history.pushState({}, '', '/client/disciplina'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await csy.page.waitForTimeout(1500);
    const url = new URL(csy.page.url()).pathname;
    const before = { ...syncReq };
    await fire(csy.page, 'online'); await fire(csy.page, 'visible');
    await csy.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await csy.page.waitForTimeout(2000);
    const ok = url === '/client/disciplina' && syncReq.plan === before.plan && syncReq.gate === before.gate;
    return ['ruta /client/disciplina y 0 consultas nuevas del plan efectivo ni de la puerta', ok ? 'ruta /client/disciplina y 0 consultas nuevas del plan efectivo ni de la puerta' : `ruta=${url} plan+${syncReq.plan - before.plan} puerta+${syncReq.gate - before.gate}`];
  });

  // ---------------- 8bis. Carga y errores de red ----------------
  await step('10a', 'error de carga del panel: mensaje claro, sin datos falsos, y «Reintentar» lo recupera', async () => {
    sink.tolerate = true;
    await page.route('**/rest/v1/athlete_nutrition_plans*', (route) => route.abort());
    try {
      await page.goto(`${APP_URL}/coach/client/${ATH1}`);
      await page.getByRole('button', { name: /Nutrición y UI/ }).click();
      await page.getByText('No pudimos cargar las versiones del plan nutricional. Intenta nuevamente.').waitFor();
      const retry = await page.getByRole('button', { name: 'Reintentar' }).count();
      const fakeRows = await panelRows(page).count();
      await shot(page, 'error-de-carga');
      await page.unroute('**/rest/v1/athlete_nutrition_plans*');
      await page.getByRole('button', { name: 'Reintentar' }).click();
      await page.locator('h3', { hasText: 'Versiones del plan nutricional' }).waitFor();
      const recovered = await panelRows(page).count();
      return ['mensaje + Reintentar + 0 filas, luego recupera filas', `mensaje + ${retry === 1 ? 'Reintentar' : 'sin reintento'} + ${fakeRows} filas, luego ${recovered > 0 ? 'recupera filas' : 'sigue vacío'}`];
    } finally {
      await page.unroute('**/rest/v1/athlete_nutrition_plans*').catch(() => {});
      sink.tolerate = false;
    }
  });
  await step('10b', 'un fallo de red al guardar no pierde lo escrito, avisa y permite reintentar con éxito', async () => {
    await page.getByRole('button', { name: 'Nuevo borrador' }).click();
    await fillDraft(page, MIN_DRAFT('Plan tras fallo de red'));
    sink.tolerate = true;
    await page.route('**/rest/v1/rpc/genesis_save_nutrition_draft', (route) => route.abort());
    let failed;
    try {
      await page.getByRole('button', { name: 'Guardar borrador' }).click();
      await page.getByText('No pudimos completar la acción. Intenta nuevamente.').waitFor();
      failed = { kept: await page.getByLabel(/^Título del plan/).inputValue(), enabled: await page.getByRole('button', { name: 'Guardar borrador' }).isEnabled(), rows: sql(`select count(*) from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plans p on p.id=v.plan_id where p.program_id='${P1}' and v.title='Plan tras fallo de red';`)[0][0] };
    } finally {
      await page.unroute('**/rest/v1/rpc/genesis_save_nutrition_draft').catch(() => {});
      sink.tolerate = false;
    }
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await page.getByText('Borrador creado (versión 3).').waitFor();
    const saved = sql(`select count(*) from public.athlete_nutrition_plan_versions v join public.athlete_nutrition_plans p on p.id=v.plan_id where p.program_id='${P1}' and v.title='Plan tras fallo de red';`)[0][0];
    return ['conserva el título + botón habilitado + 0 filas; luego 1 fila', `conserva "${failed.kept}" + ${failed.enabled ? 'botón habilitado' : 'botón bloqueado'} + ${failed.rows} filas; luego ${saved} fila`, failed.kept === 'Plan tras fallo de red' && failed.enabled && failed.rows === '0' && saved === '1'];
  });

  // ---------------- 9. Maquetación, foco y legibilidad ----------------
  await step('09a', 'sin desbordamiento horizontal en ClientProfile con el editor abierto', async () => {
    await openNutritionTab(page, ATH1);
    await page.getByRole('button', { name: 'Nuevo borrador' }).click();
    await page.getByLabel(/^Título del plan/).waitFor();
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    await shot(page, 'editor-maquetacion');
    return [`scrollWidth <= ${m.iw}`, `scrollWidth=${m.sw}`, m.sw <= m.iw + 1];
  });
  await step('09b', 'legibilidad: tamaño de letra mínimo en el editor y de los campos', async () => {
    const m = await page.evaluate(() => {
      const form = document.querySelector('form');
      const sizes = [...form.querySelectorAll('label, p, button, legend, h4, h5, span')].filter((e) => e.offsetParent && e.innerText?.trim()).map((e) => parseFloat(getComputedStyle(e).fontSize));
      const inputs = [...form.querySelectorAll('input, select, textarea')].filter((e) => e.offsetParent).map((e) => parseFloat(getComputedStyle(e).fontSize));
      return { minText: Math.min(...sizes), minInput: Math.min(...inputs) };
    });
    return ['texto >= 11 px', `texto mínimo ${m.minText}px; campos ${m.minInput}px`, m.minText >= 11];
  });
  await step('09c', 'tamaño táctil: botones del editor con altura mínima razonable', async () => {
    const h = await page.evaluate(() => {
      const heights = [...document.querySelectorAll('form button')].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().height));
      return { min: Math.min(...heights), n: heights.length };
    });
    return ['altura mínima >= 32 px', `mínima ${h.min}px en ${h.n} botones`, h.min >= 32];
  });
  await page.getByRole('button', { name: 'Cancelar' }).click();

  const apiOnly = sink.apiRequests > 0;
  record(`${tag}-NET`, 'todas las peticiones fueron a la aplicación local o al stack local (lo demás se bloquea)', 'API local usada, 0 hosts remotos de Supabase', `${apiOnly ? 'API local usada' : 'sin API local'}, bloqueados: ${[...sink.blocked].join(', ') || 'ninguno'}`, apiOnly && ![...sink.blocked].some((h) => /supabase\.(co|in)/i.test(h)));
  const realtime = sink.errors.filter((e) => /realtime\/v1\/websocket/.test(e));
  const staleBad = sink.bad.filter((b) => / 400 POST \/rest\/v1\/rpc\/genesis_save_nutrition_draft$/.test(b));
  // Rechazos provocados a propósito en 08i, 08j y 08r (pantalla antigua del coach): el servidor rechaza la escritura heredada de una pantalla antigua (400 PATCH).
  const frozenBad = sink.bad.filter((b) => /^[DM]\/(atleta-(pantalla-antigua|laboratorio-antiguo)|coach) 400 PATCH \/rest\/v1\/athletes_profile$/.test(b));
  // 08w simula una lectura no autorizada del plan efectivo (400 provocado a propósito en el contexto del atleta de sincronización).
  const simulatedBad = sink.bad.filter((b) => /^[DM]\/atleta-sincronizacion (400|401) POST \/rest\/v1\/rpc\/genesis_get_effective_nutrition_plan$/.test(b));
  const unexpectedBad = sink.bad.filter((b) => !staleBad.includes(b) && !frozenBad.includes(b) && !simulatedBad.includes(b));
  let staleConsole = staleBad.length + frozenBad.length + simulatedBad.length; // un «Failed to load resource ... 400» por cada rechazo provocado a propósito
  const unexpected = sink.errors.filter((e) => {
    if (/realtime\/v1\/websocket/.test(e)) return false;
    if (staleConsole > 0 && /Failed to load resource.*400/.test(e)) { staleConsole -= 1; return false; }
    return true;
  });
  record(`${tag}-ERR`, 'errores de página y de consola durante todo el recorrido (sin contar Realtime)', '0', `${unexpected.length}${unexpected.length ? `: ${unexpected.slice(0, 3).join(' || ')}` : ''}`, unexpected.length === 0);
  record(`${tag}-RT`, 'límite del entorno: genesis-a25 tiene Realtime desactivado y el cliente intenta conectarse por WebSocket', 'informativo', `${realtime.length} avisos de WebSocket 503`, true);
  record(`${tag}-HTTP`, 'respuestas HTTP >= 400 de la API local: solo el rechazo de revisión obsoleta (04b) y los tres rechazos de escritura heredada (08i, 08j y 08r)', '1 revisión obsoleta + 3 rechazos heredados y 0 más', `${staleBad.length} revisión obsoleta + ${frozenBad.length} rechazos heredados y ${unexpectedBad.length} más${unexpectedBad.length ? `: ${[...new Set(unexpectedBad)].slice(0, 6).join(' || ')}` : ''}`, staleBad.length === 1 && frozenBad.length === 3 && unexpectedBad.length === 0);
  record(`${tag}-DLG`, 'diálogos del navegador (confirmaciones y avisos)', 'registrados', `${dialogs.length}: ${dialogs.map((d) => d.slice(0, 60)).join(' || ')}`, true);
  await Promise.all([c1.context, ca.context, ci.context, ca3.context, cs.context, cf.context, ...extraContexts].map((c) => c.close()));
}

assertTarget();
console.log(`CONTROL DE SERVIDOR (propuesta, solo laboratorio): ${installLegacyGuard()}`);
const app = await startApp(labEnv());
const browser = await launch();
const dir = evidenceDir(RUN);
try {
  for (const [t, options] of VIEWPORTS) {
    tag = t;
    try { await scenario(browser, app, options, dir); } catch (error) { record(`${t}-FATAL`, 'el escenario termina', 'completo', `ERROR ${redact(error.message).split('\n')[0].slice(0, 220)}`, false); }
  }
} finally {
  await browser.close();
  app.stop();
  const fails = results.filter((r) => !r.ok).length;
  writeFileSync(resolve(dir, 'resultados.json'), JSON.stringify({ run: RUN, lab: CFG.id, generated_at: new Date().toISOString(), results }, null, 2));
  console.log(`RESUMEN NAVEGADOR RUN ${RUN}: ${results.length - fails} PASS, ${fails} FAIL. Evidencia: ${dir}`);
  process.exit(fails === 0 ? 0 : 1);
}
