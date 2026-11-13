-- Fixtures FICTICIOS para A2.5. Se ejecutan solo en genesis-a25, como postgres, con variables
-- psql (-v) que contienen únicamente UUID y correos sintéticos de cuentas Auth creadas por la API admin.
-- El trigger de alta en auth.users NO existe en este esquema (ver prueba T00), así que los
-- perfiles se insertan aquí. Ningún dato real; ninguna contraseña pasa por este archivo.
\set ON_ERROR_STOP on
begin;

insert into public.users_master (id, email, full_name, role, account_status) values
  (:'sa_id',      :'sa_email',      'A25 Super Admin',      'SUPER_ADMIN', 'ACTIVE'),
  (:'coache_id',  :'coache_email',  'A25 Coach Elite',      'COACH',       'ACTIVE'),
  (:'coache2_id', :'coache2_email', 'A25 Coach Elite 2',    'COACH',       'ACTIVE'),
  (:'coachb_id',  :'coachb_email',  'A25 Coach Basico',     'COACH',       'ACTIVE'),
  (:'coachs_id',  :'coachs_email',  'A25 Coach Suspendido', 'COACH',       'SUSPENDED'),
  (:'ath1_id',    :'ath1_email',    'A25 Atleta 1',         'ATHLETE',     'ACTIVE'),
  (:'ath2_id',    :'ath2_email',    'A25 Atleta 2',         'ATHLETE',     'ACTIVE');

insert into public.coaches_profile (user_id, b2b_plan, subscription_tier) values
  (:'coache_id',  'ELITE',    'ELITE'),
  (:'coache2_id', 'ELITE',    'ELITE'),
  (:'coachb_id',  'IGNICION', 'IGNICION'),
  (:'coachs_id',  'ELITE',    'ELITE');

insert into public.athletes_profile (user_id, coach_id) values
  (:'ath1_id', (select id from public.coaches_profile where user_id = :'coache_id')),
  (:'ath2_id', (select id from public.coaches_profile where user_id = :'coachb_id'));

-- P1: ELITE + BOTH (atleta 1, coach Elite). P2: IGNICION + NUTRITION (atleta 2, coach básico).
insert into public.athlete_programs
  (athlete_id, coach_id, package_tier, service_focus, status, duration_value, duration_unit, starts_at, ends_at) values
  ((select id from public.athletes_profile where user_id = :'ath1_id'),
   (select id from public.coaches_profile where user_id = :'coache_id'),
   'ELITE', 'BOTH', 'ACTIVE', 10, 'WEEK', now() - interval '10 days', now() + interval '60 days'),
  ((select id from public.athletes_profile where user_id = :'ath2_id'),
   (select id from public.coaches_profile where user_id = :'coachb_id'),
   'IGNICION', 'NUTRITION', 'ACTIVE', 8, 'WEEK', now() - interval '10 days', now() + interval '46 days');

commit;
