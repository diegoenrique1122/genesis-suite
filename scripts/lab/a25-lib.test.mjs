// Autotest de las utilidades del laboratorio A2.5. No necesita Docker en marcha ni toca ningún laboratorio.
// Los "secretos" son valores sintéticos con la forma de los reales.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { redact } from './lib.mjs';
import {
  BASE_OBJECTS, NUTRITION_OBJECTS, classify, detectionSql, labConfig, parseDetection, query, renderConfig,
} from './a25-lib.mjs';

// Valores sintéticos construidos en tiempo de ejecución para que ningún literal parezca una clave real.
const b64 = (s) => Buffer.from(s).toString('base64url');
const FAKE_JWT = [b64('{"alg":"HS256"}'), b64('{"role":"sintetico"}'), b64('firma-sintetica-0123456789')].join('.');
const FAKE_SB = ['sb', 'secret', 'SINTETICO0123456789'].join('_');

describe('redact', () => {
  test('elimina JWT, claves sb_, campos JSON, líneas env y credenciales de URL', () => {
    const input = [
      `{"ANON_KEY":"${FAKE_JWT}","SECRET_KEY":"${FAKE_SB}","JWT_SECRET":"super-secreto-sintetico","API_URL":"http://127.0.0.1:54421"}`,
      `SERVICE_ROLE_KEY="${FAKE_JWT}"`,
      'DB_URL="postgresql://postgres:clave-sintetica@127.0.0.1:54422/postgres"',
      `Authorization: Bearer ${FAKE_JWT}`,
      'postgresql://usuario:otra-clave@host:5432/db',
    ].join('\n');
    const out = redact(input);
    for (const s of [FAKE_JWT, FAKE_SB, 'super-secreto-sintetico', 'clave-sintetica', 'otra-clave']) assert.ok(!out.includes(s), `quedó ${s}`);
    assert.ok(out.includes('http://127.0.0.1:54421'), 'las URLs sin credenciales se conservan');
    assert.ok(out.includes('[REDACTADO]'));
  });
  test('no altera texto sin secretos', () => assert.equal(redact('A25: listo'), 'A25: listo'));
});

describe('labConfig', () => {
  test('valores por defecto', () => {
    const c = labConfig({});
    assert.deepEqual([c.id, c.shadow, c.api, c.db, c.workdir, c.dbContainer], ['genesis-a25', 54420, 54421, 54422, '.lab/a25', 'supabase_db_genesis-a25']);
  });
  test('laboratorio de sondeo con volumen independiente', () => {
    const c = labConfig({ A25_ID: 'genesis-a25-probe', A25_PORT_BASE: '54520' });
    assert.deepEqual([c.api, c.db, c.workdir, c.dbContainer], [54521, 54522, '.lab/genesis-a25-probe', 'supabase_db_genesis-a25-probe']);
  });
  test('rechaza el laboratorio histórico, identificadores libres y puertos solapados', () => {
    assert.throws(() => labConfig({ A25_ID: 'genesis-local-lab' }), /inválido/);
    assert.throws(() => labConfig({ A25_ID: 'otro' }), /inválido/);
    assert.throws(() => labConfig({ A25_PORT_BASE: '54320' }), /solapa/);
    assert.throws(() => labConfig({ A25_PORT_BASE: '54315' }), /solapa/);
    assert.throws(() => labConfig({ A25_PORT_BASE: 'abc' }), /inválido/);
  });
  test('la plantilla se renderiza sin marcadores sin resolver', () => {
    const t = '__ID__ __SHADOW__ __API__ __DB__ __STUDIO__ __INBUCKET__ __ANALYTICS__ __POOLER__';
    assert.equal(renderConfig(t, labConfig({})), 'genesis-a25 54420 54421 54422 54423 54424 54427 54429');
  });
});

describe('detección', () => {
  const objs = [['table', 'public.a'], ['function', 'public.f(uuid)']];
  test('parseDetection acepta solo filas completas con true/false', () => {
    assert.deepEqual(parseDetection([['table', 'public.a', 'true'], ['function', 'public.f(uuid)', 'false']], objs).map((r) => r.present), [true, false]);
  });
  test('una consulta fallida o con forma inesperada nunca cuenta como "presente"', () => {
    assert.throws(() => parseDetection([], objs), /filas/);
    assert.throws(() => parseDetection([['table', 'public.a', 'true']], objs), /filas/);
    assert.throws(() => parseDetection([['table', 'public.a', 'maybe'], ['function', 'public.f(uuid)', 'true']], objs), /inválida/);
    assert.throws(() => parseDetection([['table', 'public.OTRA', 'true'], ['function', 'public.f(uuid)', 'true']], objs), /inválida/);
    assert.throws(() => parseDetection(undefined, objs), /filas/);
  });
  test('classify distingue ausente, completo y parcial', () => {
    const row = (present) => ({ kind: 'table', name: 'x', present });
    assert.equal(classify([row(false), row(false)]).state, 'ABSENT');
    assert.equal(classify([row(true), row(true)]).state, 'COMPLETE');
    const p = classify([row(true), row(false)]);
    assert.equal(p.state, 'PARTIAL');
    assert.equal(p.missing.length, 1);
  });
  test('detectionSql genera una consulta por objeto esperado', () => {
    for (const o of [BASE_OBJECTS, NUTRITION_OBJECTS]) assert.equal(detectionSql(o).split('\n').length, o.length);
  });
  test('query lanza error cuando el contenedor o psql fallan', () => {
    assert.throws(() => query('contenedor_inexistente_a25', 'select 1'), /falló/);
  });
});
