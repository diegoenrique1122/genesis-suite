begin;
-- Preserve athlete assessments when a former coach is removed after reassignment.
alter table private.athlete_goal_changes drop constraint athlete_goal_changes_coach_id_fkey;
alter table private.athlete_goal_changes alter column coach_id drop not null;
alter table private.athlete_goal_changes add constraint athlete_goal_changes_coach_id_fkey foreign key(coach_id) references public.coaches_profile(id) on delete set null;
create function private.genesis_notify_nutrition_survey_reset()
returns trigger language plpgsql security definer set search_path='' as $$
declare athlete_user uuid;
begin
 if new.pending and new.revision is distinct from old.revision then
  select user_id into athlete_user from public.athletes_profile where id=new.athlete_id;
  perform private.genesis_profile_notification(athlete_user,'NUTRITION_SURVEY_REQUEST','ATHLETE',new.athlete_id,
   'Encuesta nutricional solicitada','Tu entrenador solicitó una nueva encuesta nutricional. Abre El Arquitecto para responder.');
 end if;
 return new;
end; $$;
revoke all on function private.genesis_notify_nutrition_survey_reset() from public,anon,authenticated;
create trigger trg_genesis_notify_nutrition_survey_reset after update on private.nutrition_survey_requests for each row execute function private.genesis_notify_nutrition_survey_reset();
commit;
