// Arranque común de fixtures para las pruebas del laboratorio A2.5 / F5.3: cuentas Auth ficticias con
// contraseñas efímeras (solo en memoria), perfiles y programas por SQL, y sesiones reales por actor.
// Nada de claves, tokens ni contraseñas se imprime ni se guarda.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { REPO, assertTarget, labEnv, sql } from './harness.mjs';

export const NOAUTH = { auth: { persistSession: false, autoRefreshToken: false } };
export const ACTOR_NAMES = ['sa', 'coachE', 'coachE2', 'coachB', 'coachS', 'ath1', 'ath2'];

// Devuelve { env, anon, A, P1, P2, origP1, credentials }. A[n] = { id, email, client } con sesión iniciada.
// credentials (contraseñas efímeras por actor) existe solo en memoria, para iniciar sesión desde un navegador; no se imprime.
// `probe` crea además un alta con genesis_registration_type para documentar el trigger (T00).
export async function bootstrapLab({ run, probe = true }) {
  assertTarget();
  const env = labEnv();
  const anon = createClient(env.API_URL, env.ANON_KEY, NOAUTH);
  const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, NOAUTH);
  const A = {};
  const pw = {};
  for (const n of ACTOR_NAMES) {
    pw[n] = randomBytes(18).toString('base64url');
    const email = `a25-${run}-${n.toLowerCase()}@a25.test`;
    const { data, error } = await admin.auth.admin.createUser({ email, password: pw[n], email_confirm: true });
    assert.ok(!error, `createUser ${n}: ${error?.message}`);
    A[n] = { id: data.user.id, email };
  }
  if (probe) {
    // Usuario de sondeo para documentar el comportamiento del alta.
    const p = await admin.auth.admin.createUser({
      email: `a25-${run}-probe@a25.test`, password: randomBytes(18).toString('base64url'), email_confirm: true,
      user_metadata: { genesis_registration_type: 'ATHLETE' },
    });
    assert.ok(!p.error, `createUser probe: ${p.error?.message}`);
    A.probe = { id: p.data.user.id };
  }

  sql(readFileSync(resolve(REPO, 'tools/local-lab/a25/fixtures.sql'), 'utf8'), {
    sa_id: A.sa.id, sa_email: A.sa.email, coache_id: A.coachE.id, coache_email: A.coachE.email,
    coache2_id: A.coachE2.id, coache2_email: A.coachE2.email, coachb_id: A.coachB.id, coachb_email: A.coachB.email,
    coachs_id: A.coachS.id, coachs_email: A.coachS.email, ath1_id: A.ath1.id, ath1_email: A.ath1.email,
    ath2_id: A.ath2.id, ath2_email: A.ath2.email,
  });
  for (const n of ACTOR_NAMES) {
    const client = createClient(env.API_URL, env.ANON_KEY, NOAUTH);
    const { error } = await client.auth.signInWithPassword({ email: A[n].email, password: pw[n] });
    assert.ok(!error, `signIn ${n}: ${error?.message}`);
    A[n].client = client;
  }
  const programOf = (userId) => sql(`select p.id from public.athlete_programs p join public.athletes_profile a on a.id=p.athlete_id where a.user_id='${userId}';`)[0][0];
  const P1 = programOf(A.ath1.id);
  const P2 = programOf(A.ath2.id);
  const [starts, ends] = sql(`select starts_at::text, ends_at::text from public.athlete_programs where id='${P1}';`)[0];
  return { env, anon, A, P1, P2, origP1: { starts, ends }, credentials: pw };
}
