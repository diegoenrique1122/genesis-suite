// Levanta el laboratorio aislado de A2.5 (por defecto genesis-a25). Nunca toca genesis-local-lab
// (salvo leer su esquema con pg_dump) ni el remoto. No usa db reset ni borra volúmenes.
// Orden: Docker -> config generada -> start -> identidad -> esquema base -> A2.1-A2.3 -> validación final.
// Cada consulta de detección se comprueba (código de salida y forma de la salida). Ante un estado
// ambiguo o parcial se detiene con un mensaje explícito, sin reparar y sin anunciar "listo".
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { dockerOrExit, redact, supabase } from './lib.mjs';
import {
  BASE_OBJECTS, HISTORIC_CONTAINER, NUTRITION_OBJECTS, containerProject, containerRunning, detect, dockerOut, labConfig, query, renderConfig, runScript,
} from './a25-lib.mjs';

const REPO = resolve(import.meta.dirname, '..', '..');
const MIGRATIONS = [
  '20261024234025_genesis_nutrition_domain_a21.sql',
  '20261030211351_genesis_nutrition_authoring_a22.sql',
  '20261031000001_genesis_nutrition_selection_a23.sql',
];

const fail = (msg) => { console.error(`A25: ${redact(msg)}`); process.exit(1); };
const partial = (what, d) => fail(`estado PARCIAL de ${what}: faltan ${d.missing.length} de ${d.present.length + d.missing.length} objetos.\n`
  + `  presentes: ${d.present.join(', ') || '(ninguno)'}\n  faltantes: ${d.missing.join(', ')}\n`
  + '  No se intenta reparar un estado ambiguo. Revisa el laboratorio o crea otro con A25_ID distinto.');

try {
  const cfg = labConfig();
  dockerOrExit();
  console.log(`A25: laboratorio ${cfg.id} (puertos ${cfg.base}-${cfg.base + 9}).`);

  const dir = resolve(REPO, cfg.workdir);
  mkdirSync(resolve(dir, 'supabase', 'migrations'), { recursive: true });
  const rendered = renderConfig(readFileSync(resolve(REPO, 'tools/local-lab/a25/config.toml'), 'utf8'), cfg);
  if (!rendered.includes(`project_id = "${cfg.id}"`) || /__[A-Z]+__/.test(rendered)) fail('la configuración generada no es válida.');
  writeFileSync(resolve(dir, 'supabase/config.toml'), rendered);

  if (containerRunning(cfg.dbContainer)) console.log('A25: el stack ya está en marcha; se reutiliza.');
  else supabase(['start'], { workdir: cfg.workdir });

  // Identidad inequívoca del destino antes de cargar SQL.
  if (!containerRunning(cfg.dbContainer)) fail(`${cfg.dbContainer} no está en marcha tras el arranque.`);
  if (containerProject(cfg.dbContainer) !== cfg.id) fail(`${cfg.dbContainer} no pertenece al proyecto ${cfg.id}.`);
  if (!dockerOut(['port', cfg.dbContainer, '5432/tcp']).includes(`:${cfg.db}`)) fail(`el puerto de la base de destino no es ${cfg.db}.`);
  console.log(`A25: destino verificado (proyecto ${cfg.id}, puerto ${cfg.db}).`);

  // Esquema base: ausente -> cargar; completo -> reutilizar; parcial -> detenerse.
  let base = detect(cfg.dbContainer, BASE_OBJECTS);
  if (base.state === 'PARTIAL') partial('esquema base', base);
  if (base.state === 'ABSENT') {
    const tables = Number(query(cfg.dbContainer, "select count(*) from pg_tables where schemaname in ('public','private');")[0]?.[0]);
    if (!Number.isInteger(tables) || tables !== 0) fail(`el esquema base está ausente pero hay ${tables} tablas en public/private: estado ambiguo.`);
    if (!containerRunning(HISTORIC_CONTAINER)) fail('el laboratorio histórico no está en marcha: no hay origen para el esquema.');
    if (containerProject(HISTORIC_CONTAINER) !== 'genesis-local-lab') fail('el contenedor histórico no es genesis-local-lab.');
    const raw = dockerOut(['exec', HISTORIC_CONTAINER, 'pg_dump', '-U', 'postgres', '-d', 'postgres', '--schema-only', '--no-owner', '--schema=public', '--schema=private']);
    if (!raw.includes('CREATE TABLE public.users_master')) fail('el volcado no contiene el esquema base esperado.');
    writeFileSync(resolve(dir, 'schema.raw.sql'), raw);
    // El stack nuevo ya trae el esquema public y los privilegios por defecto de Supabase.
    const filtered = raw.split('\n')
      .filter((l) => l !== 'CREATE SCHEMA public;' && !l.startsWith('COMMENT ON SCHEMA public') && !l.startsWith('ALTER DEFAULT PRIVILEGES'))
      .join('\n');
    writeFileSync(resolve(dir, 'schema.filtered.sql'), filtered);
    runScript(cfg.dbContainer, filtered);
    base = detect(cfg.dbContainer, BASE_OBJECTS);
    if (base.state !== 'COMPLETE') partial('esquema base tras la carga', base);
    console.log('A25: esquema base cargado (solo estructura, 0 filas).');
  } else console.log('A25: esquema base ya presente y completo; no se recarga.');

  // A2.1-A2.3: ausente -> instalar; completo -> reutilizar; parcial -> detenerse.
  let nut = detect(cfg.dbContainer, NUTRITION_OBJECTS);
  if (nut.state === 'PARTIAL') partial('A2.1-A2.3', nut);
  if (nut.state === 'ABSENT') {
    for (const f of MIGRATIONS) {
      const sqlText = readFileSync(resolve(REPO, 'supabase/migrations', f), 'utf8');
      runScript(cfg.dbContainer, sqlText);
      console.log(`A25: instalada ${f} (sha256 ${createHash('sha256').update(sqlText).digest('hex').slice(0, 16)}…)`);
    }
    nut = detect(cfg.dbContainer, NUTRITION_OBJECTS);
    if (nut.state !== 'COMPLETE') partial('A2.1-A2.3 tras la instalación', nut);
  } else console.log('A25: A2.1-A2.3 ya instaladas y completas; no se reinstalan.');

  // Privilegios alineados con los confirmados en el remoto (solo lectura, docs/GENESIS_F5_ALIGNMENT.md). Idempotente.
  // El destino ya se verificó arriba (proyecto genesis-a25, puerto de DB); nunca se ejecuta contra otro contenedor.
  runScript(cfg.dbContainer, readFileSync(resolve(REPO, 'tools/local-lab/a25/align-remote-privileges.sql'), 'utf8'));
  const align = query(cfg.dbContainer, "select has_table_privilege('authenticated','public.athlete_programs','INSERT'), has_table_privilege('authenticated','public.athlete_programs','UPDATE'), has_table_privilege('anon','public.athlete_programs','SELECT'), has_table_privilege('authenticated','public.athlete_programs','SELECT');")[0];
  if (!align || align.join(',') !== 'f,f,f,t') fail(`los privilegios de athlete_programs no quedaron alineados con el remoto (${align?.join(',')}).`);
  console.log('A25: privilegios de athlete_programs, athletes_profile y EXECUTE de funciones públicas alineados con el remoto (solo genesis-a25).');

  console.log(`A25: validado: ${BASE_OBJECTS.length} objetos base y ${NUTRITION_OBJECTS.length} de A2.1-A2.3 (tablas, columnas, RLS, políticas, triggers, RPC y permisos).`);
  console.log(`A25: listo (${cfg.id}). Ejecuta: npm run lab:a25:test`);
} catch (e) {
  fail(e.message);
}
