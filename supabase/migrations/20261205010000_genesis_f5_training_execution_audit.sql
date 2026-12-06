-- GENESIS OS — F5.1 · Contrato de ejecución auditado de Trainer Pro (lote de diciembre, 5 dic 2026).
-- Requiere D4 (20261125120000) instalada sin cambios y D13 (catálogo de zonas). Contrato: docs/F5_CHECKPOINT.md, sección 1.
--
-- Qué cambia (solo funciones y una tabla de referencia; NINGUNA fila existente cambia):
-- 1. private.training_exercise_catalog: copia fija y versionada (f5-catalog-1) del catálogo del coach
--    (src/data/coachExerciseCatalog.js; generada por scripts/lab/f5-catalog-sql.mjs). Grupo principal (código estable), equipo,
--    patrón y alias históricos exactos del generador. Sin músculos secundarios. Privada: sin permisos para clientes.
-- 2. private.genesis_f5_execution_params(): revisión del contrato (f5-execution-1), versión del catálogo, motivos y longitud
--    máxima de la nota.
-- 3. private.genesis_athlete_complete_training_session_impl (misma firma, mismos permisos, misma RPC pública): se amplía el
--    contrato v2. Con "contract_revision": "f5-execution-1" (solo con schema_version 2):
--    - sustitución: executed_name (como D4) + reason obligatorio + note opcional (≤ 200) + executed_catalog_id opcional
--      (debe existir en el catálogo vigente, su nombre debe coincidir y ser distinto del prescrito). El servidor añade
--      catalog_version, executed_muscle_group, executed_equipment, recorded_by_role = ATHLETE y recorded_at;
--    - omisión: si alguna serie del ejercicio es SKIPPED, "omission": {reason, note?} es obligatorio (y no se admite sin
--      series omitidas). El servidor añade recorded_by_role y recorded_at;
--    - la raíz guardada conserva schema_version 2 y añade contract_revision.
--    Sin contract_revision, v1 y v2 se validan y guardan EXACTAMENTE como en D4. Las sesiones siguen siendo de solo inserción
--    e inmutables; una sustitución solo describe esa ejecución (la rutina aprobada y las sesiones anteriores no cambian).
--    Errores nuevos: GENESIS_TRAINING_SESSION_PERFORMANCE_CONTRACT_UNSUPPORTED y …_OMISSION_INVALID.
--
-- Reversión: supabase/rollbacks/20261205010000_genesis_f5_training_execution_audit.revert.sql (reinstala el texto exacto de
-- D4 y retira el catálogo y los parámetros; las sesiones guardadas, con o sin auditoría F5, se conservan y siguen siendo
-- legibles por los lectores anteriores porque el formato guardado sigue siendo v2).

begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

create temporary table f5_execution_before on commit drop as
select
  (select count(*) from public.athlete_training_sessions) as sessions,
  (select md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text),
    ',' order by s.id), '')) from public.athlete_training_sessions s) as sessions_hash,
  (select p.proacl::text from pg_catalog.pg_proc p where p.oid = to_regprocedure('private.genesis_athlete_complete_training_session_impl(integer, text, jsonb)')) as impl_acl,
  (select p.proacl::text from pg_catalog.pg_proc p
     where p.oid = to_regprocedure('public.genesis_athlete_complete_training_session(integer, text, jsonb)')) as rpc_acl;

do $preflight$
declare
  v_md5 text;
begin
  if to_regclass('private.training_exercise_catalog') is not null
     or to_regprocedure('private.genesis_f5_execution_params()') is not null then
    raise exception 'GENESIS_F5_EXECUTION_ALREADY_APPLIED';
  end if;
  if to_regprocedure('private.genesis_athlete_complete_training_session_impl(integer, text, jsonb)') is null
     or to_regprocedure('public.genesis_athlete_complete_training_session(integer, text, jsonb)') is null
     or to_regclass('public.athlete_training_sessions') is null then
    raise exception 'GENESIS_F5_EXECUTION_REQUIRES_D4';
  end if;
  select md5(replace(pg_catalog.pg_get_functiondef('private.genesis_athlete_complete_training_session_impl(integer, text, jsonb)'::regprocedure), chr(13), '')) into v_md5;
  if v_md5 is distinct from 'b04df4f39e10be39610b2c383c262ecf' then
    raise exception 'GENESIS_F5_EXECUTION_BASELINE_MISMATCH %', v_md5;
  end if;
end
$preflight$;

-- ------------------------------------------------------------------------------------------------ catálogo versionado
create table private.training_exercise_catalog (
  catalog_version text not null check (catalog_version ~ '^f5-catalog-[1-9][0-9]*$'),
  catalog_id text not null check (catalog_id ~ '^exercise-[a-z0-9]+(-[a-z0-9]+)*$' and pg_catalog.char_length(catalog_id) <= 140),
  name_es text not null check (pg_catalog.char_length(name_es) between 1 and 120),
  name_en text not null check (pg_catalog.char_length(name_en) between 1 and 120),
  muscle_group text not null check (muscle_group in ('CHEST', 'BACK', 'SHOULDERS', 'BICEPS', 'TRICEPS', 'FOREARMS', 'QUADRICEPS', 'HAMSTRINGS', 'GLUTES', 'ADDUCTORS', 'ABDUCTORS', 'CALVES', 'CORE')),
  muscle_label_es text not null check (pg_catalog.char_length(muscle_label_es) between 1 and 40),
  region text,
  equipment text not null check (equipment in ('BARBELL', 'DUMBBELL', 'CABLE', 'MACHINE', 'BAND', 'BODYWEIGHT', 'OTHER')),
  movement_pattern text not null,
  aliases text[] not null default '{}',
  primary key (catalog_version, catalog_id)
);
alter table private.training_exercise_catalog enable row level security;
revoke all on table private.training_exercise_catalog from public, anon, authenticated, service_role;
comment on table private.training_exercise_catalog is
  'F5 · Copia fija y versionada del catálogo del coach (grupo principal con código estable, equipo, patrón y alias históricos '
  'exactos). Una versión no se edita: un catálogo nuevo es otra versión, así la clasificación guardada en cada sesión no se '
  'reescribe. Sin músculos secundarios.';

insert into private.training_exercise_catalog
  (catalog_version, catalog_id, name_es, name_en, muscle_group, muscle_label_es, region, equipment, movement_pattern, aliases)
values
  ('f5-catalog-1', 'exercise-abduccion-banda', 'Abducción Banda', 'Band hip abduction', 'GLUTES', 'Glúteos', 'lateral', 'BAND', 'Abducción de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-abduccion-de-cadera-en-polea', 'Abducción de cadera en polea', 'Cable hip abduction', 'ABDUCTORS', 'Abductores', 'abduction', 'CABLE', 'Abducción de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-abduccion-maquina', 'Abducción Máquina', 'Hip abduction machine', 'GLUTES', 'Glúteos', 'lateral', 'MACHINE', 'Abducción de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-aduccion-de-cadera-en-maquina', 'Aducción de cadera en máquina', 'Hip adduction machine', 'ADDUCTORS', 'Aductores', 'adduction', 'MACHINE', 'Aducción de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-aduccion-de-cadera-en-polea', 'Aducción de cadera en polea', 'Cable hip adduction', 'ADDUCTORS', 'Aductores', 'adduction', 'CABLE', 'Aducción de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-aduccion-de-cadera-tumbado-de-lado', 'Aducción de cadera tumbado de lado', 'Side-lying hip adduction', 'ADDUCTORS', 'Aductores', 'adduction', 'BODYWEIGHT', 'Aducción de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-aperturas', 'Aperturas', 'Chest fly', 'CHEST', 'Pecho', 'middle', 'OTHER', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-aperturas-bandas', 'Aperturas Bandas', 'Band chest fly', 'CHEST', 'Pecho', 'middle', 'BAND', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-aperturas-en-maquina', 'Aperturas en máquina', 'Pec-deck fly', 'CHEST', 'Pecho', 'middle', 'MACHINE', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-aperturas-inclinadas-con-mancuernas', 'Aperturas inclinadas con mancuernas', 'Incline dumbbell fly', 'CHEST', 'Pecho', 'upper', 'DUMBBELL', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-aperturas-inversas-en-maquina', 'Aperturas inversas en máquina', 'Reverse pec-deck fly', 'SHOULDERS', 'Hombros', 'rear', 'MACHINE', 'Tracción horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-band-pull-aparts', 'Band Pull-aparts', 'Band pull-aparts', 'SHOULDERS', 'Hombros', 'rear', 'BAND', 'Tracción horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-bird-dog', 'Bird dog', 'Bird dog', 'CORE', 'Core', 'stability', 'BODYWEIGHT', 'Estabilidad y movimiento del tronco', '{}'::text[]),
  ('f5-catalog-1', 'exercise-buenos-dias', 'Buenos Días', 'Good morning', 'HAMSTRINGS', 'Isquiosurales', 'hinge', 'BARBELL', 'Bisagra de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-caminata-lateral-con-banda', 'Caminata lateral con banda', 'Lateral band walk', 'ABDUCTORS', 'Abductores', 'abduction', 'BAND', 'Abducción de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-crossover', 'Crossover', 'Cable crossover', 'CHEST', 'Pecho', 'middle', 'CABLE', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-cruce-de-poleas-de-abajo-hacia-arriba', 'Cruce de poleas de abajo hacia arriba', 'Low-to-high cable fly', 'CHEST', 'Pecho', 'upper', 'CABLE', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-cruce-de-poleas-de-arriba-hacia-abajo', 'Cruce de poleas de arriba hacia abajo', 'High-to-low cable fly', 'CHEST', 'Pecho', 'lower', 'CABLE', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-crunch-abdominal', 'Crunch abdominal', 'Abdominal crunch', 'CORE', 'Core', 'flexion', 'BODYWEIGHT', 'Estabilidad y movimiento del tronco', '{}'::text[]),
  ('f5-catalog-1', 'exercise-crunch-en-polea', 'Crunch en polea', 'Cable crunch', 'CORE', 'Core', 'flexion', 'CABLE', 'Estabilidad y movimiento del tronco', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-acostado', 'Curl Acostado', 'Lying leg curl', 'HAMSTRINGS', 'Isquiosurales', 'curl', 'MACHINE', 'Flexión de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-alternado-peso', 'Curl Alternado Peso', 'Alternating weighted curl', 'BICEPS', 'Bíceps', 'biceps', 'OTHER', 'Flexión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-banda', 'Curl Banda', 'Band curl', 'BICEPS', 'Bíceps', 'biceps', 'BAND', 'Flexión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-c-barra-z', 'Curl c/ Barra Z', 'EZ-bar curl', 'BICEPS', 'Bíceps', 'biceps', 'BARBELL', 'Flexión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-de-muneca', 'Curl de muñeca', 'Wrist curl', 'FOREARMS', 'Antebrazos', 'flexors', 'DUMBBELL', 'Trabajo de muñeca y agarre', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-deslizante', 'Curl Deslizante', 'Sliding leg curl', 'HAMSTRINGS', 'Isquiosurales', 'curl', 'BODYWEIGHT', 'Flexión de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-en-polea-baja', 'Curl en polea baja', 'Low cable curl', 'BICEPS', 'Bíceps', 'biceps', 'CABLE', 'Flexión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-femoral-de-pie-en-maquina', 'Curl femoral de pie en máquina', 'Standing leg curl', 'HAMSTRINGS', 'Isquiosurales', 'curl', 'MACHINE', 'Flexión de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-inclinado-con-mancuernas', 'Curl inclinado con mancuernas', 'Incline dumbbell curl', 'BICEPS', 'Bíceps', 'biceps', 'DUMBBELL', 'Flexión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-inverso-con-barra', 'Curl inverso con barra', 'Reverse barbell curl', 'FOREARMS', 'Antebrazos', 'grip', 'BARBELL', 'Flexión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-isometrico-toalla', 'Curl Isométrico Toalla', 'Isometric towel curl', 'BICEPS', 'Bíceps', 'biceps', 'OTHER', 'Flexión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-martillo', 'Curl Martillo', 'Hammer curl', 'BICEPS', 'Bíceps', 'neutral', 'DUMBBELL', 'Flexión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-scott', 'Curl Scott', 'Preacher curl', 'BICEPS', 'Bíceps', 'biceps', 'OTHER', 'Flexión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-curl-sentado', 'Curl Sentado', 'Seated leg curl', 'HAMSTRINGS', 'Isquiosurales', 'curl', 'MACHINE', 'Flexión de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-dead-bug', 'Dead bug', 'Dead bug', 'CORE', 'Core', 'stability', 'BODYWEIGHT', 'Estabilidad y movimiento del tronco', '{}'::text[]),
  ('f5-catalog-1', 'exercise-dominadas', 'Dominadas', 'Pull-ups', 'BACK', 'Espalda', 'lats', 'BODYWEIGHT', 'Tracción vertical', array['Dominadas (Pull-ups)']::text[]),
  ('f5-catalog-1', 'exercise-elevacion-de-talones-sentado-en-maquina', 'Elevación de talones sentado en máquina', 'Machine seated calf raise', 'CALVES', 'Pantorrillas', 'bent', 'MACHINE', 'Flexión plantar', '{}'::text[]),
  ('f5-catalog-1', 'exercise-elevacion-escalon', 'Elevación Escalón', 'Step calf raise', 'CALVES', 'Pantorrillas', 'straight', 'BODYWEIGHT', 'Flexión plantar', '{}'::text[]),
  ('f5-catalog-1', 'exercise-elevacion-frontal-con-mancuernas', 'Elevación frontal con mancuernas', 'Dumbbell front raise', 'SHOULDERS', 'Hombros', 'front', 'DUMBBELL', 'Empuje vertical', '{}'::text[]),
  ('f5-catalog-1', 'exercise-elevacion-isometrica', 'Elevación Isométrica', 'Isometric calf raise', 'CALVES', 'Pantorrillas', 'straight', 'BODYWEIGHT', 'Flexión plantar', '{}'::text[]),
  ('f5-catalog-1', 'exercise-elevacion-pie', 'Elevación Pie', 'Standing calf raise', 'CALVES', 'Pantorrillas', 'straight', 'OTHER', 'Flexión plantar', '{}'::text[]),
  ('f5-catalog-1', 'exercise-elevacion-sentado', 'Elevación Sentado', 'Seated calf raise', 'CALVES', 'Pantorrillas', 'bent', 'OTHER', 'Flexión plantar', '{}'::text[]),
  ('f5-catalog-1', 'exercise-elevacion-unilateral', 'Elevación Unilateral', 'Single-leg calf raise', 'CALVES', 'Pantorrillas', 'straight', 'OTHER', 'Flexión plantar', '{}'::text[]),
  ('f5-catalog-1', 'exercise-elevaciones-laterales', 'Elevaciones Laterales', 'Lateral raise', 'SHOULDERS', 'Hombros', 'side', 'OTHER', 'Abducción de hombro', '{}'::text[]),
  ('f5-catalog-1', 'exercise-elevaciones-laterales-con-mancuernas', 'Elevaciones laterales con mancuernas', 'Dumbbell lateral raise', 'SHOULDERS', 'Hombros', 'side', 'DUMBBELL', 'Abducción de hombro', '{}'::text[]),
  ('f5-catalog-1', 'exercise-elevaciones-laterales-en-polea', 'Elevaciones laterales en polea', 'Cable lateral raise', 'SHOULDERS', 'Hombros', 'side', 'CABLE', 'Abducción de hombro', '{}'::text[]),
  ('f5-catalog-1', 'exercise-encogimientos-con-mancuernas', 'Encogimientos con mancuernas', 'Dumbbell shrug', 'BACK', 'Espalda', 'traps', 'DUMBBELL', 'Tracción horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-extension-de-muneca', 'Extensión de muñeca', 'Wrist extension', 'FOREARMS', 'Antebrazos', 'extensors', 'DUMBBELL', 'Trabajo de muñeca y agarre', '{}'::text[]),
  ('f5-catalog-1', 'exercise-extension-de-triceps-sobre-la-cabeza-con-mancuerna', 'Extensión de tríceps sobre la cabeza con mancuerna', 'Overhead dumbbell triceps extension', 'TRICEPS', 'Tríceps', 'overhead', 'DUMBBELL', 'Extensión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-extension-de-triceps-sobre-la-cabeza-en-polea', 'Extensión de tríceps sobre la cabeza en polea', 'Overhead cable triceps extension', 'TRICEPS', 'Tríceps', 'overhead', 'CABLE', 'Extensión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-extensiones', 'Extensiones', 'Leg extension', 'QUADRICEPS', 'Cuádriceps', 'knee', 'MACHINE', 'Dominante de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-extensiones-de-espalda-en-banco', 'Extensiones de espalda en banco', 'Back extension', 'BACK', 'Espalda', 'erectors', 'BODYWEIGHT', 'Bisagra de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-face-pull', 'Face Pull', 'Face pull', 'SHOULDERS', 'Hombros', 'rear', 'CABLE', 'Tracción horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-flexiones-con-agarre-cerrado', 'Flexiones con agarre cerrado', 'Close-grip push-ups', 'TRICEPS', 'Tríceps', 'extension', 'BODYWEIGHT', 'Extensión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-fondos-con-enfasis-pectoral', 'Fondos con énfasis pectoral', 'Chest-focused dips', 'CHEST', 'Pecho', 'lower', 'BODYWEIGHT', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-frog-pumps', 'Frog Pumps', 'Frog pumps', 'GLUTES', 'Glúteos', 'max', 'BODYWEIGHT', 'Extensión de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-hip-thrust-a-1-pierna', 'Hip Thrust a 1 Pierna', 'Single-leg hip thrust', 'GLUTES', 'Glúteos', 'max', 'BODYWEIGHT', 'Extensión de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-hip-thrust-en-maquina', 'Hip thrust en máquina', 'Machine hip thrust', 'GLUTES', 'Glúteos', 'max', 'MACHINE', 'Extensión de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-hip-thrust-pesado', 'Hip Thrust Pesado', 'Weighted hip thrust', 'GLUTES', 'Glúteos', 'max', 'BARBELL', 'Extensión de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-jalon-al-pecho', 'Jalón al Pecho', 'Lat pulldown', 'BACK', 'Espalda', 'lats', 'CABLE', 'Tracción vertical', '{}'::text[]),
  ('f5-catalog-1', 'exercise-jalon-de-triceps-en-polea', 'Jalón de tríceps en polea', 'Cable triceps pushdown', 'TRICEPS', 'Tríceps', 'extension', 'CABLE', 'Extensión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-nordic-curl', 'Nordic Curl', 'Nordic curl', 'HAMSTRINGS', 'Isquiosurales', 'curl', 'BODYWEIGHT', 'Flexión de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-pajaros-con-mancuernas', 'Pájaros con mancuernas', 'Dumbbell reverse fly', 'SHOULDERS', 'Hombros', 'rear', 'DUMBBELL', 'Tracción horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-patada-polea', 'Patada Polea', 'Cable kickback', 'GLUTES', 'Glúteos', 'max', 'CABLE', 'Extensión de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-peso-muerto-a-1-pierna', 'Peso Muerto a 1 Pierna', 'Single-leg deadlift', 'HAMSTRINGS', 'Isquiosurales', 'hinge', 'OTHER', 'Bisagra de cadera', array['Peso Muerto a 1 Pierna c/ Mochila']::text[]),
  ('f5-catalog-1', 'exercise-peso-muerto-rumano', 'Peso Muerto Rumano', 'Romanian deadlift', 'HAMSTRINGS', 'Isquiosurales', 'hinge', 'OTHER', 'Bisagra de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-peso-muerto-rumano-con-mancuernas', 'Peso muerto rumano con mancuernas', 'Dumbbell Romanian deadlift', 'HAMSTRINGS', 'Isquiosurales', 'hinge', 'DUMBBELL', 'Bisagra de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-pike-push-ups', 'Pike Push-ups', 'Pike push-ups', 'SHOULDERS', 'Hombros', 'front', 'BODYWEIGHT', 'Empuje vertical', '{}'::text[]),
  ('f5-catalog-1', 'exercise-pistol-squats', 'Pistol Squats', 'Pistol squat', 'QUADRICEPS', 'Cuádriceps', 'squat', 'BODYWEIGHT', 'Dominante de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-prensa', 'Prensa', 'Leg press', 'QUADRICEPS', 'Cuádriceps', 'squat', 'MACHINE', 'Dominante de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-press-de-banca', 'Press de Banca', 'Bench press', 'CHEST', 'Pecho', 'middle', 'OTHER', 'Empuje horizontal', array['Press de Banca Plano']::text[]),
  ('f5-catalog-1', 'exercise-press-de-pecho-en-maquina', 'Press de pecho en máquina', 'Machine chest press', 'CHEST', 'Pecho', 'middle', 'MACHINE', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-press-declinado-con-barra', 'Press declinado con barra', 'Decline barbell bench press', 'CHEST', 'Pecho', 'lower', 'BARBELL', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-press-declinado-con-mancuernas', 'Press declinado con mancuernas', 'Decline dumbbell bench press', 'CHEST', 'Pecho', 'lower', 'DUMBBELL', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-press-frances-con-barra-z', 'Press francés con barra Z', 'EZ-bar lying triceps extension', 'TRICEPS', 'Tríceps', 'extension', 'BARBELL', 'Extensión de codo', '{}'::text[]),
  ('f5-catalog-1', 'exercise-press-inclinado', 'Press Inclinado', 'Incline press', 'CHEST', 'Pecho', 'upper', 'OTHER', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-press-inclinado-con-barra', 'Press inclinado con barra', 'Incline barbell bench press', 'CHEST', 'Pecho', 'upper', 'BARBELL', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-press-inclinado-con-mancuernas', 'Press inclinado con mancuernas', 'Incline dumbbell bench press', 'CHEST', 'Pecho', 'upper', 'DUMBBELL', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-press-militar', 'Press Militar', 'Overhead press', 'SHOULDERS', 'Hombros', 'front', 'OTHER', 'Empuje vertical', array['Press Militar Sentado']::text[]),
  ('f5-catalog-1', 'exercise-press-pallof', 'Press Pallof', 'Pallof press', 'CORE', 'Core', 'rotation', 'CABLE', 'Estabilidad y movimiento del tronco', '{}'::text[]),
  ('f5-catalog-1', 'exercise-press-plano-con-mancuernas', 'Press plano con mancuernas', 'Flat dumbbell bench press', 'CHEST', 'Pecho', 'middle', 'DUMBBELL', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-puente-de-gluteo', 'Puente de Glúteo', 'Glute bridge', 'HAMSTRINGS', 'Isquiosurales', 'hinge', 'BODYWEIGHT', 'Extensión de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-pullover', 'Pullover', 'Pullover', 'BACK', 'Espalda', 'lats', 'OTHER', 'Tracción vertical', '{}'::text[]),
  ('f5-catalog-1', 'exercise-push-ups-clasicas', 'Push-ups Clásicas', 'Push-ups', 'CHEST', 'Pecho', 'middle', 'BODYWEIGHT', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-push-ups-declinadas', 'Push-ups Declinadas', 'Feet-elevated push-ups', 'CHEST', 'Pecho', 'upper', 'BODYWEIGHT', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-push-ups-diamante', 'Push-ups Diamante', 'Diamond push-ups', 'CHEST', 'Pecho', 'middle', 'BODYWEIGHT', 'Empuje horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-remo-banda', 'Remo Banda', 'Band row', 'BACK', 'Espalda', 'scapular', 'BAND', 'Tracción horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-remo-c-barra', 'Remo c/ Barra', 'Barbell row', 'BACK', 'Espalda', 'scapular', 'BARBELL', 'Tracción horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-remo-con-apoyo-de-pecho', 'Remo con apoyo de pecho', 'Chest-supported row', 'BACK', 'Espalda', 'scapular', 'DUMBBELL', 'Tracción horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-remo-mancuerna', 'Remo Mancuerna', 'Dumbbell row', 'BACK', 'Espalda', 'scapular', 'DUMBBELL', 'Tracción horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-remo-mochila', 'Remo Mochila', 'Backpack row', 'BACK', 'Espalda', 'scapular', 'OTHER', 'Tracción horizontal', '{}'::text[]),
  ('f5-catalog-1', 'exercise-rotacion-de-tronco-en-polea', 'Rotación de tronco en polea', 'Cable trunk rotation', 'CORE', 'Core', 'rotation', 'CABLE', 'Estabilidad y movimiento del tronco', '{}'::text[]),
  ('f5-catalog-1', 'exercise-saltos', 'Saltos', 'Jumps', 'CALVES', 'Pantorrillas', 'straight', 'BODYWEIGHT', 'Flexión plantar', '{}'::text[]),
  ('f5-catalog-1', 'exercise-sentadilla-bulgara', 'Sentadilla Búlgara', 'Bulgarian split squat', 'QUADRICEPS', 'Cuádriceps', 'squat', 'OTHER', 'Dominante de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-sentadilla-frontal', 'Sentadilla frontal', 'Front squat', 'QUADRICEPS', 'Cuádriceps', 'squat', 'BARBELL', 'Dominante de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-sentadilla-goblet', 'Sentadilla Goblet', 'Goblet squat', 'QUADRICEPS', 'Cuádriceps', 'squat', 'DUMBBELL', 'Dominante de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-sentadilla-hack', 'Sentadilla Hack', 'Hack squat', 'QUADRICEPS', 'Cuádriceps', 'squat', 'MACHINE', 'Dominante de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-sentadilla-libre', 'Sentadilla Libre', 'Back squat', 'QUADRICEPS', 'Cuádriceps', 'squat', 'BARBELL', 'Dominante de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-sissy-squat', 'Sissy Squat', 'Sissy squat', 'QUADRICEPS', 'Cuádriceps', 'knee', 'BODYWEIGHT', 'Dominante de rodilla', '{}'::text[]),
  ('f5-catalog-1', 'exercise-superman', 'Superman', 'Superman', 'BACK', 'Espalda', 'erectors', 'BODYWEIGHT', 'Bisagra de cadera', '{}'::text[]),
  ('f5-catalog-1', 'exercise-zancada-hacia-atras', 'Zancada hacia atrás', 'Reverse lunge', 'QUADRICEPS', 'Cuádriceps', 'squat', 'DUMBBELL', 'Dominante de rodilla', '{}'::text[]);

-- ------------------------------------------------------------------------------------------------ parámetros
create function private.genesis_f5_execution_params()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'contract_revision', 'f5-execution-1',
    'catalog_version', 'f5-catalog-1',
    'reasons', pg_catalog.jsonb_build_array('EQUIPMENT_UNAVAILABLE', 'PAIN_OR_DISCOMFORT', 'FATIGUE', 'TIME',
      'COACH_INSTRUCTION', 'OTHER'),
    'note_max_chars', 200);
$$;
revoke all on function private.genesis_f5_execution_params() from public, anon, authenticated;
comment on function private.genesis_f5_execution_params() is
  'F5 · Revisión del contrato de ejecución auditado, versión del catálogo, motivos de sustitución u omisión y nota máxima.';

-- ------------------------------------------------------------------------------------------------ implementación
create or replace function
  private.genesis_athlete_complete_training_session_impl(
    p_routine_day integer,
    p_time_zone text,
    p_performance_data jsonb default '{}'::jsonb
  )
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_user_id uuid :=
    (select auth.uid());

  v_now timestamptz :=
    pg_catalog.now();

  v_time_zone text :=
    pg_catalog.btrim(
      coalesce(
        p_time_zone,
        ''
      )
    );

  v_local_date date;

  v_athlete_id uuid;
  v_coach_id uuid;

  v_routine_status text;
  v_training_plan jsonb;

  v_program_id uuid;

  v_workout_snapshot jsonb;

  v_session_id uuid;
  v_completed_at timestamptz;

  v_already_completed boolean := false;

  v_performance_input jsonb :=
    coalesce(
      p_performance_data,
      '{}'::jsonb
    );

  v_performance_normalized jsonb :=
    '{}'::jsonb;

  v_weight_unit text;
  v_schema_version integer;
  v_set_status text;
  v_executed_name text;

  -- F5 (contract_revision f5-execution-1): auditoría de sustituciones y omisiones.
  v_f5 boolean := false;
  v_f5_params jsonb := private.genesis_f5_execution_params();
  v_reason text;
  v_note text;
  v_executed_catalog_id text;
  v_catalog private.training_exercise_catalog%rowtype;
  v_substitution_out jsonb;
  v_has_skipped boolean;
  v_omission_out jsonb;

  v_exercise jsonb;
  v_exercise_index integer;
  v_snapshot_exercise jsonb;
  v_prescribed_sets integer;

  v_set jsonb;
  v_set_number integer;
  v_weight numeric;
  v_reps integer;
  v_rir numeric;

  v_seen_exercise_indexes integer[] :=
    array[]::integer[];

  v_seen_set_numbers integer[];

  v_normalized_exercises jsonb :=
    '[]'::jsonb;

  v_normalized_sets jsonb;

  v_stored_performance_data jsonb :=
    '{}'::jsonb;
begin

  if v_actor_user_id is null then
    raise exception
      'GENESIS_TRAINING_SESSION_AUTH_REQUIRED';
  end if;

  if p_routine_day is null
     or p_routine_day not between 1 and 366 then
    raise exception
      'GENESIS_TRAINING_SESSION_INVALID_ROUTINE_DAY';
  end if;

  if v_time_zone = '' then
    raise exception
      'GENESIS_TRAINING_SESSION_TIME_ZONE_REQUIRED';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_timezone_names tz
    where tz.name = v_time_zone
  ) then
    raise exception
      'GENESIS_TRAINING_SESSION_INVALID_TIME_ZONE';
  end if;

  v_local_date :=
    pg_catalog.timezone(
      v_time_zone,
      v_now
    )::date;

  select
    ap.id,
    ap.coach_id,
    ap.routine_status,
    ap.training_plan
  into
    v_athlete_id,
    v_coach_id,
    v_routine_status,
    v_training_plan
  from public.athletes_profile ap
  join public.users_master um
    on um.id = ap.user_id
  where ap.user_id = v_actor_user_id
    and um.account_status::text = 'ACTIVE'
  limit 1;

  if v_athlete_id is null then
    raise exception
      'GENESIS_TRAINING_SESSION_ATHLETE_NOT_FOUND';
  end if;

  if v_coach_id is null then
    raise exception
      'GENESIS_TRAINING_SESSION_COACH_REQUIRED';
  end if;

  if v_routine_status is distinct from 'APPROVED' then
    raise exception
      'GENESIS_TRAINING_SESSION_ROUTINE_NOT_APPROVED';
  end if;

  if v_training_plan is null
     or pg_catalog.jsonb_typeof(
          v_training_plan
        ) <> 'array' then
    raise exception
      'GENESIS_TRAINING_SESSION_PLAN_INVALID';
  end if;

  select apg.id
  into v_program_id
  from public.athlete_programs apg
  where apg.athlete_id = v_athlete_id
    and apg.coach_id = v_coach_id
    and apg.status in (
      'ACTIVE',
      'SCHEDULED'
    )
    and apg.service_focus in (
      'TRAINING',
      'BOTH'
    )
    and apg.starts_at is not null
    and apg.ends_at is not null
    and apg.starts_at <= v_now
    and apg.ends_at > v_now
  order by apg.starts_at desc
  limit 1;

  if v_program_id is null then
    raise exception
      'GENESIS_TRAINING_SESSION_ACTIVE_PROGRAM_REQUIRED';
  end if;

  select workout.value
  into v_workout_snapshot
  from pg_catalog.jsonb_array_elements(
    v_training_plan
  ) as workout(value)
  where
    workout.value ? 'day'
    and (
      workout.value ->> 'day'
    ) ~ '^[0-9]+$'
    and (
      workout.value ->> 'day'
    )::integer = p_routine_day
  limit 1;

  if v_workout_snapshot is null then
    raise exception
      'GENESIS_TRAINING_SESSION_DAY_NOT_FOUND';
  end if;


  -- ==========================================================
  -- PERFORMANCE CONTRACT
  -- ==========================================================

  if pg_catalog.jsonb_typeof(
       v_performance_input
     ) <> 'object' then
    raise exception
      'GENESIS_TRAINING_SESSION_PERFORMANCE_INVALID';
  end if;

  -- Empty object is the backward-compatible legacy payload.
  if v_performance_input <> '{}'::jsonb then

    if exists (
      select 1
      from pg_catalog.jsonb_object_keys(
        v_performance_input
      ) as root_key(key_name)
      where root_key.key_name not in (
        'schema_version',
        'weight_unit',
        'exercises',
        'contract_revision'
      )
    ) then
      raise exception
        'GENESIS_TRAINING_SESSION_PERFORMANCE_INVALID';
    end if;

    if pg_catalog.jsonb_typeof(
         v_performance_input -> 'schema_version'
       ) is distinct from 'number'
       or (
         v_performance_input ->> 'schema_version'
       )::numeric not in (1, 2) then
      raise exception
        'GENESIS_TRAINING_SESSION_PERFORMANCE_SCHEMA_UNSUPPORTED';
    end if;

    v_schema_version :=
      (
        v_performance_input ->> 'schema_version'
      )::numeric::integer;

    -- F5: revisión explícita del contrato. Sin ella, v1 y v2 se validan exactamente como en D4.
    if v_performance_input ? 'contract_revision' then
      if pg_catalog.jsonb_typeof(
           v_performance_input -> 'contract_revision'
         ) is distinct from 'string'
         or (v_performance_input ->> 'contract_revision')
              is distinct from (v_f5_params ->> 'contract_revision')
         or v_schema_version <> 2 then
        raise exception
          'GENESIS_TRAINING_SESSION_PERFORMANCE_CONTRACT_UNSUPPORTED';
      end if;

      v_f5 := true;
    end if;

    v_weight_unit :=
      pg_catalog.upper(
        pg_catalog.btrim(
          coalesce(
            v_performance_input ->> 'weight_unit',
            ''
          )
        )
      );

    if v_weight_unit not in (
      'KG',
      'LB'
    ) then
      raise exception
        'GENESIS_TRAINING_SESSION_PERFORMANCE_WEIGHT_UNIT_INVALID';
    end if;

    if pg_catalog.jsonb_typeof(
         v_performance_input -> 'exercises'
       ) is distinct from 'array' then
      raise exception
        'GENESIS_TRAINING_SESSION_PERFORMANCE_INVALID';
    end if;

    if pg_catalog.jsonb_array_length(
         v_performance_input -> 'exercises'
       ) > 50 then
      raise exception
        'GENESIS_TRAINING_SESSION_PERFORMANCE_INVALID';
    end if;

    if pg_catalog.jsonb_typeof(
         v_workout_snapshot -> 'exercises'
       ) <> 'array' then
      raise exception
        'GENESIS_TRAINING_SESSION_PLAN_INVALID';
    end if;

    for v_exercise in
      select value
      from pg_catalog.jsonb_array_elements(
        v_performance_input -> 'exercises'
      )
    loop

      if pg_catalog.jsonb_typeof(
           v_exercise
         ) <> 'object' then
        raise exception
          'GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_INVALID';
      end if;

      if exists (
        select 1
        from pg_catalog.jsonb_object_keys(
          v_exercise
        ) as exercise_key(key_name)
        where exercise_key.key_name not in (
          'exercise_index',
          'sets'
        )
        and (
          v_schema_version <> 2
          or exercise_key.key_name <> 'substitution'
        )
        and (
          not v_f5
          or exercise_key.key_name <> 'omission'
        )
      ) then
        raise exception
          'GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_INVALID';
      end if;

      if pg_catalog.jsonb_typeof(
           v_exercise -> 'exercise_index'
         ) is distinct from 'number'
         or coalesce(
           v_exercise ->> 'exercise_index',
           ''
         ) !~ '^[0-9]+$' then
        raise exception
          'GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_INVALID';
      end if;

      v_exercise_index :=
        (
          v_exercise ->> 'exercise_index'
        )::integer;

      if v_exercise_index = any(
           v_seen_exercise_indexes
         ) then
        raise exception
          'GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_DUPLICATE';
      end if;

      v_seen_exercise_indexes :=
        pg_catalog.array_append(
          v_seen_exercise_indexes,
          v_exercise_index
        );

      v_snapshot_exercise :=
        (
          v_workout_snapshot -> 'exercises'
        ) -> v_exercise_index;

      if v_snapshot_exercise is null
         or pg_catalog.jsonb_typeof(
              v_snapshot_exercise
            ) <> 'object'
         or pg_catalog.btrim(
              coalesce(
                v_snapshot_exercise ->> 'name',
                ''
              )
            ) = '' then
        raise exception
          'GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_INVALID';
      end if;

      if (
        v_snapshot_exercise ->> 'sets'
      ) !~ '^[0-9]+$' then
        raise exception
          'GENESIS_TRAINING_SESSION_PLAN_INVALID';
      end if;

      v_prescribed_sets :=
        (
          v_snapshot_exercise ->> 'sets'
        )::integer;

      if v_prescribed_sets not between 1 and 50 then
        raise exception
          'GENESIS_TRAINING_SESSION_PLAN_INVALID';
      end if;

      if (
           v_schema_version = 2
           and pg_catalog.jsonb_typeof(
             v_exercise -> 'sets'
           ) is distinct from 'array'
         )
         or pg_catalog.jsonb_typeof(
           v_exercise -> 'sets'
         ) <> 'array' then
        raise exception
          'GENESIS_TRAINING_SESSION_PERFORMANCE_EXERCISE_INVALID';
      end if;

      if pg_catalog.jsonb_array_length(
           v_exercise -> 'sets'
         ) > v_prescribed_sets then
        raise exception
          'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
      end if;

      -- schema_version 2 substitution: the entry keeps the PRESCRIBED
      -- exercise (exercise_index / exercise_name from the saved snapshot)
      -- and records the executed exercise separately. The sets of the
      -- entry belong to the executed exercise.
      v_executed_name := null;
      v_executed_catalog_id := null;
      v_substitution_out := null;
      v_omission_out := null;
      v_has_skipped := false;

      if v_schema_version = 2
         and v_exercise ? 'substitution'
         and v_exercise -> 'substitution' <> 'null'::jsonb then

        if pg_catalog.jsonb_typeof(
             v_exercise -> 'substitution'
           ) <> 'object' then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
        end if;

        if exists (
          select 1
          from pg_catalog.jsonb_object_keys(
            v_exercise -> 'substitution'
          ) as substitution_key(key_name)
          where substitution_key.key_name <> 'executed_name'
            and (
              not v_f5
              or substitution_key.key_name not in (
                'executed_catalog_id',
                'reason',
                'note'
              )
            )
        ) then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
        end if;

        if pg_catalog.jsonb_typeof(
             v_exercise -> 'substitution' -> 'executed_name'
           ) is distinct from 'string' then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
        end if;

        -- Canonical text: trimmed, internal whitespace collapsed.
        v_executed_name :=
          pg_catalog.btrim(
            pg_catalog.regexp_replace(
              v_exercise -> 'substitution' ->> 'executed_name',
              '\s+',
              ' ',
              'g'
            )
          );

        if pg_catalog.char_length(v_executed_name) not between 1 and 120
           or v_executed_name ~ '[[:cntrl:]]' then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
        end if;

        -- It must differ from the prescribed exercise (case and spacing
        -- insensitive); otherwise it is not a substitution.
        if pg_catalog.lower(v_executed_name) =
           pg_catalog.lower(
             pg_catalog.btrim(
               pg_catalog.regexp_replace(
                 coalesce(
                   v_snapshot_exercise ->> 'name',
                   ''
                 ),
                 '\s+',
                 ' ',
                 'g'
               )
             )
           ) then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
        end if;

        v_substitution_out :=
          pg_catalog.jsonb_build_object(
            'executed_name',
            v_executed_name
          );

        -- F5: motivo obligatorio, nota opcional, ejercicio del catálogo opcional (validado en el servidor) y autor y hora
        -- que fija el servidor. La sustitución solo describe ESTA ejecución: la rutina aprobada no cambia.
        if v_f5 then
          v_reason := v_exercise -> 'substitution' ->> 'reason';

          if pg_catalog.jsonb_typeof(
               v_exercise -> 'substitution' -> 'reason'
             ) is distinct from 'string'
             or not (v_f5_params -> 'reasons') ? v_reason then
            raise exception
              'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
          end if;

          v_note := null;

          if v_exercise -> 'substitution' ? 'note'
             and v_exercise -> 'substitution' -> 'note' <> 'null'::jsonb then
            if pg_catalog.jsonb_typeof(
                 v_exercise -> 'substitution' -> 'note'
               ) <> 'string' then
              raise exception
                'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
            end if;

            v_note :=
              pg_catalog.btrim(
                pg_catalog.regexp_replace(
                  v_exercise -> 'substitution' ->> 'note',
                  '\s+',
                  ' ',
                  'g'
                )
              );

            if pg_catalog.char_length(v_note) not between 1 and (v_f5_params ->> 'note_max_chars')::integer
               or v_note ~ '[[:cntrl:]]' then
              raise exception
                'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
            end if;
          end if;

          if v_exercise -> 'substitution' ? 'executed_catalog_id'
             and v_exercise -> 'substitution' -> 'executed_catalog_id' <> 'null'::jsonb then
            if pg_catalog.jsonb_typeof(
                 v_exercise -> 'substitution' -> 'executed_catalog_id'
               ) <> 'string' then
              raise exception
                'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
            end if;

            v_executed_catalog_id :=
              v_exercise -> 'substitution' ->> 'executed_catalog_id';

            select c.*
            into v_catalog
            from private.training_exercise_catalog c
            where c.catalog_version = v_f5_params ->> 'catalog_version'
              and c.catalog_id = v_executed_catalog_id;

            -- El nombre ejecutado debe ser el de esa entrada (en español o en inglés) y distinta del ejercicio prescrito.
            if v_catalog.catalog_id is null
               or pg_catalog.lower(v_executed_name) not in (
                 pg_catalog.lower(v_catalog.name_es),
                 pg_catalog.lower(v_catalog.name_en)
               )
               or v_executed_catalog_id is not distinct from (v_snapshot_exercise ->> 'catalog_id') then
              raise exception
                'GENESIS_TRAINING_SESSION_PERFORMANCE_SUBSTITUTION_INVALID';
            end if;

            v_substitution_out :=
              v_substitution_out ||
              pg_catalog.jsonb_build_object(
                'executed_catalog_id',
                v_catalog.catalog_id,
                'catalog_version',
                v_catalog.catalog_version,
                'executed_muscle_group',
                v_catalog.muscle_group,
                'executed_equipment',
                v_catalog.equipment
              );
          end if;

          v_substitution_out :=
            v_substitution_out ||
            pg_catalog.jsonb_strip_nulls(
              pg_catalog.jsonb_build_object(
                'reason',
                v_reason,
                'note',
                v_note
              )
            ) ||
            pg_catalog.jsonb_build_object(
              'recorded_by_role',
              'ATHLETE',
              'recorded_at',
              v_now
            );
        end if;

      end if;

      v_seen_set_numbers :=
        array[]::integer[];

      v_normalized_sets :=
        '[]'::jsonb;

      for v_set in
        select value
        from pg_catalog.jsonb_array_elements(
          v_exercise -> 'sets'
        )
      loop

        if pg_catalog.jsonb_typeof(
             v_set
           ) <> 'object' then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
        end if;

        if exists (
          select 1
          from pg_catalog.jsonb_object_keys(
            v_set
          ) as set_key(key_name)
          where set_key.key_name not in (
            'set_number',
            'weight',
            'reps',
            'rir'
          )
          and (
            v_schema_version <> 2
            or set_key.key_name <> 'status'
          )
        ) then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
        end if;

        if pg_catalog.jsonb_typeof(
             v_set -> 'set_number'
           ) is distinct from 'number'
           or coalesce(
             v_set ->> 'set_number',
             ''
           ) !~ '^[0-9]+$' then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
        end if;

        v_set_number :=
          (
            v_set ->> 'set_number'
          )::integer;

        if v_set_number not between 1 and v_prescribed_sets then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
        end if;

        if v_set_number = any(
             v_seen_set_numbers
           ) then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_DUPLICATE';
        end if;

        v_seen_set_numbers :=
          pg_catalog.array_append(
            v_seen_set_numbers,
            v_set_number
          );

        -- schema_version 2: explicit per-set status. A set that is
        -- absent from the payload is "no record" (never inferred).
        v_set_status := 'COMPLETED';

        if v_schema_version = 2 then

          if pg_catalog.jsonb_typeof(
               v_set -> 'status'
             ) is distinct from 'string'
             or (
               v_set ->> 'status'
             ) not in (
               'COMPLETED',
               'SKIPPED'
             ) then
            raise exception
              'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
          end if;

          v_set_status :=
            v_set ->> 'status';

        end if;

        if v_set_status = 'SKIPPED' then

          v_has_skipped := true;

          if (
               v_set ? 'reps'
               and v_set -> 'reps' <> 'null'::jsonb
             )
             or (
               v_set ? 'weight'
               and v_set -> 'weight' <> 'null'::jsonb
             )
             or (
               v_set ? 'rir'
               and v_set -> 'rir' <> 'null'::jsonb
             ) then
            raise exception
              'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
          end if;

          v_normalized_sets :=
            v_normalized_sets ||
            pg_catalog.jsonb_build_array(
              pg_catalog.jsonb_build_object(
                'set_number',
                v_set_number,
                'status',
                'SKIPPED'
              )
            );

          continue;

        end if;

        if pg_catalog.jsonb_typeof(
             v_set -> 'reps'
           ) is distinct from 'number'
           or coalesce(
             v_set ->> 'reps',
             ''
           ) !~ '^[0-9]+$' then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
        end if;

        v_reps :=
          (
            v_set ->> 'reps'
          )::integer;

        if v_reps not between 0 and 1000 then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
        end if;

        v_weight := null;

        if v_set ? 'weight'
           and v_set -> 'weight' <> 'null'::jsonb then

          if pg_catalog.jsonb_typeof(
               v_set -> 'weight'
             ) <> 'number' then
            raise exception
              'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
          end if;

          v_weight :=
            (
              v_set ->> 'weight'
            )::numeric;

          if v_weight < 0
             or v_weight > 5000 then
            raise exception
              'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
          end if;

        end if;

        v_rir := null;

        if v_set ? 'rir'
           and v_set -> 'rir' <> 'null'::jsonb then

          if pg_catalog.jsonb_typeof(
               v_set -> 'rir'
             ) <> 'number' then
            raise exception
              'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
          end if;

          v_rir :=
            (
              v_set ->> 'rir'
            )::numeric;

          if v_rir < 0
             or v_rir > 10 then
            raise exception
              'GENESIS_TRAINING_SESSION_PERFORMANCE_SET_INVALID';
          end if;

        end if;

        v_normalized_sets :=
          v_normalized_sets ||
          pg_catalog.jsonb_build_array(
            pg_catalog.jsonb_strip_nulls(
              pg_catalog.jsonb_build_object(
                'set_number',
                v_set_number,
                'weight',
                v_weight,
                'reps',
                v_reps,
                'rir',
                v_rir,
                'status',
                case
                  when v_schema_version = 2
                    then 'COMPLETED'
                  else null
                end
              )
            )
          );

      end loop;

      -- F5: si alguna serie del ejercicio se omitió, el motivo es obligatorio; sin series omitidas no se admite omisión.
      if v_f5 then
        if v_exercise ? 'omission'
           and v_exercise -> 'omission' <> 'null'::jsonb then
          if not v_has_skipped
             or pg_catalog.jsonb_typeof(
                  v_exercise -> 'omission'
                ) <> 'object'
             or exists (
               select 1
               from pg_catalog.jsonb_object_keys(
                 v_exercise -> 'omission'
               ) as omission_key(key_name)
               where omission_key.key_name not in (
                 'reason',
                 'note'
               )
             )
             or pg_catalog.jsonb_typeof(
                  v_exercise -> 'omission' -> 'reason'
                ) is distinct from 'string'
             or not (v_f5_params -> 'reasons') ? (v_exercise -> 'omission' ->> 'reason') then
            raise exception
              'GENESIS_TRAINING_SESSION_PERFORMANCE_OMISSION_INVALID';
          end if;

          v_note := null;

          if v_exercise -> 'omission' ? 'note'
             and v_exercise -> 'omission' -> 'note' <> 'null'::jsonb then
            if pg_catalog.jsonb_typeof(
                 v_exercise -> 'omission' -> 'note'
               ) <> 'string' then
              raise exception
                'GENESIS_TRAINING_SESSION_PERFORMANCE_OMISSION_INVALID';
            end if;

            v_note :=
              pg_catalog.btrim(
                pg_catalog.regexp_replace(
                  v_exercise -> 'omission' ->> 'note',
                  '\s+',
                  ' ',
                  'g'
                )
              );

            if pg_catalog.char_length(v_note) not between 1 and (v_f5_params ->> 'note_max_chars')::integer
               or v_note ~ '[[:cntrl:]]' then
              raise exception
                'GENESIS_TRAINING_SESSION_PERFORMANCE_OMISSION_INVALID';
            end if;
          end if;

          v_omission_out :=
            pg_catalog.jsonb_strip_nulls(
              pg_catalog.jsonb_build_object(
                'reason',
                v_exercise -> 'omission' ->> 'reason',
                'note',
                v_note
              )
            ) ||
            pg_catalog.jsonb_build_object(
              'recorded_by_role',
              'ATHLETE',
              'recorded_at',
              v_now
            );
        elsif v_has_skipped then
          raise exception
            'GENESIS_TRAINING_SESSION_PERFORMANCE_OMISSION_INVALID';
        end if;
      end if;

      v_normalized_exercises :=
        v_normalized_exercises ||
        pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object(
            'exercise_index',
            v_exercise_index,

            'exercise_name',
            v_snapshot_exercise ->> 'name',

            'sets',
            v_normalized_sets
          )
          || case
               when v_executed_name is null
                 then '{}'::jsonb
               else pg_catalog.jsonb_build_object(
                 'substitution',
                 v_substitution_out
               )
             end
          || case
               when v_omission_out is null
                 then '{}'::jsonb
               else pg_catalog.jsonb_build_object(
                 'omission',
                 v_omission_out
               )
             end
        );

    end loop;

    v_performance_normalized :=
      pg_catalog.jsonb_build_object(
        'schema_version',
        v_schema_version,

        'weight_unit',
        v_weight_unit,

        'exercises',
        v_normalized_exercises
      )
      || case
           when v_f5
             then pg_catalog.jsonb_build_object(
               'contract_revision',
               v_f5_params ->> 'contract_revision'
             )
           else '{}'::jsonb
         end;

  end if;


  -- ==========================================================
  -- APPEND-ONLY SESSION PERSISTENCE
  -- ==========================================================

  insert into public.athlete_training_sessions (
    program_id,
    athlete_id,
    coach_id,
    routine_day,
    local_date,
    time_zone,
    workout_snapshot,
    performance_data,
    completed_at
  )
  values (
    v_program_id,
    v_athlete_id,
    v_coach_id,
    p_routine_day,
    v_local_date,
    v_time_zone,
    v_workout_snapshot,
    v_performance_normalized,
    v_now
  )
  on conflict (
    athlete_id,
    program_id,
    local_date,
    routine_day
  )
  do nothing
  returning
    id,
    completed_at,
    performance_data
  into
    v_session_id,
    v_completed_at,
    v_stored_performance_data;

  if v_session_id is null then

    v_already_completed := true;

    select
      ats.id,
      ats.completed_at,
      ats.performance_data
    into
      v_session_id,
      v_completed_at,
      v_stored_performance_data
    from public.athlete_training_sessions ats
    where ats.athlete_id = v_athlete_id
      and ats.program_id = v_program_id
      and ats.local_date = v_local_date
      and ats.routine_day = p_routine_day
    limit 1;

  end if;

  if v_session_id is null then
    raise exception
      'GENESIS_TRAINING_SESSION_PERSISTENCE_FAILED';
  end if;

  return pg_catalog.jsonb_build_object(
    'ok',
    true,

    'session_id',
    v_session_id,

    'program_id',
    v_program_id,

    'athlete_id',
    v_athlete_id,

    'coach_id',
    v_coach_id,

    'routine_day',
    p_routine_day,

    'local_date',
    v_local_date,

    'time_zone',
    v_time_zone,

    'completed_at',
    v_completed_at,

    'already_completed',
    v_already_completed,

    'performance_data',
    v_stored_performance_data
  );

end;
$$;

-- ------------------------------------------------------------------------------------------------ comprobaciones
do $assert$
begin
  if (select count(*) from private.training_exercise_catalog where catalog_version = 'f5-catalog-1') <> 101 then
    raise exception 'GENESIS_F5_EXECUTION_CATALOG_INCOMPLETE';
  end if;
  if (select (count(*), md5(coalesce(string_agg(s.id::text || ':' || md5(s.performance_data::text) || ':' || md5(s.workout_snapshot::text),
        ',' order by s.id), ''))) from public.athlete_training_sessions s)
     is distinct from (select (b.sessions, b.sessions_hash) from f5_execution_before b) then
    raise exception 'GENESIS_F5_EXECUTION_DATA_CHANGED';
  end if;
  -- Mismos permisos que antes en la RPC y la implementación; el catálogo no es legible por ningún cliente.
  if (select (b.impl_acl, b.rpc_acl) from f5_execution_before b) is distinct from (
       (select p.proacl::text from pg_catalog.pg_proc p where p.oid = to_regprocedure('private.genesis_athlete_complete_training_session_impl(integer, text, jsonb)')),
       (select p.proacl::text from pg_catalog.pg_proc p
          where p.oid = to_regprocedure('public.genesis_athlete_complete_training_session(integer, text, jsonb)')))
     or pg_catalog.has_function_privilege('anon', 'public.genesis_athlete_complete_training_session(integer, text, jsonb)', 'execute')
     or pg_catalog.has_table_privilege('authenticated', 'private.training_exercise_catalog', 'select')
     or pg_catalog.has_table_privilege('anon', 'private.training_exercise_catalog', 'select')
     or pg_catalog.has_function_privilege('authenticated', 'private.genesis_f5_execution_params()', 'execute') then
    raise exception 'GENESIS_F5_EXECUTION_GRANTS_INVALID';
  end if;
end
$assert$;

commit;
