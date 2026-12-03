// F2 · Paridad entre el motor JS (src/utils/nutritionProposal.js) y su espejo en servidor
// (private.genesis_nutrition_engine_targets), sobre una rejilla de perfiles. Todo en UNA transacción que se revierte.
//   GENESIS_LAB=genesis-f2 node scripts/lab/f2-engine-parity.mjs
// Criterio: mismo estado en todos los casos y cifras idénticas (el servidor admite ±1 solo como margen de redondeo).
import { estimateNutrition } from '../../src/utils/nutritionProposal.js';
import { parseNutritionRestrictions } from '../../src/utils/nutritionOptimizer.js';
import { F0_LAB, assertLocalTarget, fail, psqlLocal } from './f0-lib.mjs';

if (!['genesis-f2', 'genesis-f3', 'genesis-f4'].includes(F0_LAB.id)) fail('la paridad del motor se ejecuta en el laboratorio genesis-f2.');
assertLocalTarget();

const cases = [];
for (const gender of ['Masculino', 'Femenino']) {
  for (const goal of ['MAINTENANCE', 'MUSCLE_GAIN', 'RECOMPOSITION', 'FAT_LOSS', 'Pérdida de Grasa', 'Recomposición']) {
    for (const activityLevel of ['SEDENTARY', 'LIGHT', 'MODERATE', 'HIGH', 'VERY_HIGH', '']) {
      for (const [age, weight, height] of [[16, 60, 170], [18, 35, 130], [25, 58.5, 162], [33, 72.3, 178.5], [47, 91, 185], [60, 120, 175], [75, 250, 220], [76, 80, 180], [40, 250, 130]]) {
        cases.push({ gender, goal, activityLevel, age, weight, height });
      }
    }
  }
}

const sql = `begin;
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'f2000000-0000-4000-8000-0000000000aa', 'authenticated', 'authenticated', 'f0-parity@example.test', now(),
  '{"provider":"email","providers":["email"]}', '{"genesis_registration_type":"ATHLETE","full_name":"F2 paridad"}', now(), now());
create temp table parity (n integer, result jsonb);
do $$
declare c jsonb; i integer := 0; ath uuid;
begin
  select id into ath from public.athletes_profile where user_id = 'f2000000-0000-4000-8000-0000000000aa';
  for c in select value from jsonb_array_elements('${JSON.stringify(cases).replace(/'/g, "''")}'::jsonb) loop
    update public.athletes_profile set gender = c->>'gender', goal = c->>'goal', age = (c->>'age')::int,
      weight = (c->>'weight')::numeric, height = (c->>'height')::numeric where id = ath;
    delete from private.nutrition_survey_answers where athlete_id = ath;
    insert into private.nutrition_survey_answers (athlete_id, revision, answers)
    values (ath, 1, jsonb_build_object('activityLevel', c->>'activityLevel'));
    insert into parity values (i, private.genesis_nutrition_engine_targets(ath, 1));
    i := i + 1;
  end loop;
end $$;
select json_agg(result order by n) from parity;
rollback;`;

const r = psqlLocal(sql, { single: false, tuples: true });
if (r.status !== 0) fail(`la consulta falló: ${r.stderr.slice(0, 500)}`);
const server = JSON.parse(r.stdout.trim().split('\n').find((line) => line.startsWith('[')));
let same = 0;
let exact = 0;
const diffs = [];
cases.forEach((c, i) => {
  const js = estimateNutrition({ profile: c, answers: { activityLevel: c.activityLevel } });
  const s = server[i];
  if (js.status !== s.status) { diffs.push({ c, js: js.status, server: s.status }); return; }
  same += 1;
  if (js.status !== 'READY') { exact += 1; return; }
  const keys = ['calories', 'protein', 'carbs', 'fat'];
  const delta = Math.max(...keys.map((k) => Math.abs(Number(js.targets[k]) - Number(s[k]))));
  if (delta === 0) exact += 1;
  else if (delta > 1) diffs.push({ c, js: js.targets, server: s });
});
console.log(`F2 · paridad del motor: ${cases.length} perfiles · mismo estado ${same}/${cases.length} · cifras idénticas ${exact}/${cases.length} · fuera de ±1: ${diffs.length}`);
for (const d of diffs.slice(0, 5)) console.log('  ✗', JSON.stringify(d));
// Alergias no reconocidas: mismo criterio en el motor y en el servidor (private.genesis_nutrition_unrecognized_allergies).
const ALLERGY_TEXTS = ['Ninguna', 'ninguna', 'NO', 'N/A', 'nada', 'Sin alergias', '', 'Kiwi', 'Kiwi y lácteos', 'kiwi, KIWI; Kiwi',
  'Maní, fresa / mango', 'Alergia al Níquel\ny a la penicilina', 'mariscos e hinojo', 'Lactosa and strawberries', 'Gluten; ajo',
  'frutos secos, Piña', 'Ñame y açaí', 'Pólen; ácaros', '  apio  ,  ', 'Huevo', 'trigo y soja y sésamo', 'pescado azul, almendras',
  'Intolerancia a la fructosa', 'no tengo', 'ninguna conocida', 'Mostaza/altramuz/sulfitos', 'látex', 'CAMARÓN, langostino y pulpo'];
const allergySql = `select json_agg(private.genesis_nutrition_unrecognized_allergies(t) order by n) from jsonb_array_elements_text('${JSON.stringify(ALLERGY_TEXTS).replace(/'/g, "''")}'::jsonb) with ordinality as x(t, n);`;
const ra = psqlLocal(allergySql, { single: false, tuples: true });
if (ra.status !== 0) fail(`alergias: ${ra.stderr.slice(0, 300)}`);
const serverAllergies = JSON.parse(ra.stdout.trim());
const allergyDiffs = ALLERGY_TEXTS.map((text, i) => ({ text, js: parseNutritionRestrictions({ allergies: text }).unrecognizedAllergies, server: serverAllergies[i] }))
  .filter((d) => JSON.stringify(d.js) !== JSON.stringify(d.server));
console.log(`F2 · paridad de alergias no reconocidas: ${ALLERGY_TEXTS.length - allergyDiffs.length}/${ALLERGY_TEXTS.length} textos con el mismo resultado`);
for (const d of allergyDiffs.slice(0, 5)) console.log('  ✗', JSON.stringify(d));
process.exit(diffs.length === 0 && same === cases.length && allergyDiffs.length === 0 ? 0 : 1);
