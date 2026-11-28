begin;
-- Reuse the existing inbox and push ledger. No backfill or client INSERT grant.
create function private.genesis_profile_notification(p_user uuid,p_type text,p_resource text,p_id uuid,p_title text,p_message text)
returns void language plpgsql security definer set search_path='' as $$
declare v_role text;
begin
 if p_user is null or p_user=auth.uid() then return; end if;
 select role::text into v_role from public.users_master where id=p_user and account_status::text='ACTIVE';
 if v_role is null then return; end if;
 insert into public.system_notifications(recipient_role,recipient_id,title,message,type,resource_type,resource_id,read)
 values(v_role,p_user,p_title,p_message,p_type,p_resource,p_id,false);
end;
$$;
revoke all on function private.genesis_profile_notification(uuid,text,text,uuid,text,text) from public,anon,authenticated;

create function private.genesis_notify_routine_transition()
returns trigger language plpgsql security definer set search_path='' as $$
declare coach_user uuid;
begin
 if old.routine_status is not distinct from new.routine_status then return new; end if;
 if new.routine_status='PENDING_AUDIT' then
  select user_id into coach_user from public.coaches_profile where id=new.coach_id;
  perform private.genesis_profile_notification(coach_user,'ROUTINE_REVIEW','ROUTINE',new.id,
   'Rutina pendiente de revisión','Un atleta envió su rutina. Abre su ficha para revisarla.');
 elsif new.routine_status='APPROVED' then
  perform private.genesis_profile_notification(new.user_id,'ROUTINE_APPROVED','ROUTINE',new.id,
   'Rutina aprobada','Tu entrenador aprobó la rutina. Abre Entrenamiento para consultar los detalles.');
 end if;
 return new;
end;
$$;
revoke all on function private.genesis_notify_routine_transition() from public,anon,authenticated;
create trigger trg_genesis_notify_routine_transition after update of routine_status on public.athletes_profile
 for each row execute function private.genesis_notify_routine_transition();

create function private.genesis_notify_program_transition()
returns trigger language plpgsql security definer set search_path='' as $$
declare athlete_user uuid; event_type text;
begin
 if tg_op='UPDATE' then
  if old.status is not distinct from new.status and old.starts_at is not distinct from new.starts_at and old.ends_at is not distinct from new.ends_at then return new; end if;
 end if;
 if new.status::text not in('ACTIVE','SCHEDULED','PAUSED','EXPIRED','CANCELLED') then return new; end if;
 select user_id into athlete_user from public.athletes_profile where id=new.athlete_id;
 event_type:=case when new.status::text='ACTIVE' then 'PROGRAM_ACTIVATED' else 'PROGRAM_UPDATED' end;
 perform private.genesis_profile_notification(athlete_user,event_type,'ATHLETE_PROGRAM',new.id,
  'Programa actualizado','Tu entrenador actualizó tu programa. Consulta su estado y fechas en tu panel.');
 return new;
end;
$$;
revoke all on function private.genesis_notify_program_transition() from public,anon,authenticated;
create trigger trg_genesis_notify_program_transition after insert or update of status,starts_at,ends_at on public.athlete_programs
 for each row execute function private.genesis_notify_program_transition();

create function private.genesis_notify_private_chat()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.channel_type::text='PRIVATE' and new.recipient_id is not null and new.recipient_id<>new.sender_id then
  perform private.genesis_profile_notification(new.recipient_id,'CHAT_MESSAGE','CHAT_MESSAGE',new.id,
   'Nuevo mensaje','Recibiste un mensaje privado. Abre Mensajes para leerlo.');
 end if;
 return new;
end;
$$;
revoke all on function private.genesis_notify_private_chat() from public,anon,authenticated;
create trigger trg_genesis_notify_private_chat after insert on public.chat_messages
 for each row execute function private.genesis_notify_private_chat();

create function private.genesis_notify_nutrition_review()
returns trigger language plpgsql security definer set search_path='' as $$
declare athlete uuid; coach_user uuid;
begin
 if new.status<>'PENDING_REVIEW' then return new; end if;
 if tg_op='UPDATE' then if old.status is not distinct from new.status then return new; end if; end if;
 select a.id,c.user_id into athlete,coach_user from public.athlete_nutrition_plans n
 join public.athletes_profile a on a.id=n.athlete_id join public.coaches_profile c on c.id=a.coach_id where n.id=new.plan_id;
 perform private.genesis_profile_notification(coach_user,'NUTRITION_REVIEW','ATHLETE',athlete,
  'Revisión nutricional pendiente','Hay una propuesta nutricional lista para revisar en la ficha del atleta.');
 return new;
end;
$$;
revoke all on function private.genesis_notify_nutrition_review() from public,anon,authenticated;
create trigger trg_genesis_notify_nutrition_review after insert or update of status on public.athlete_nutrition_plan_versions
 for each row execute function private.genesis_notify_nutrition_review();

create function private.genesis_notify_nutrition_selection()
returns trigger language plpgsql security definer set search_path='' as $$
declare athlete_user uuid;
begin
 if new.active_version_id is null or old.active_version_id is not distinct from new.active_version_id then return new; end if;
 select user_id into athlete_user from public.athletes_profile where id=new.athlete_id;
 perform private.genesis_profile_notification(athlete_user,'NUTRITION_UPDATED','ATHLETE',new.athlete_id,
  'Plan nutricional actualizado','Se actualizó la selección de tu plan nutricional. Revisa los detalles y su vigencia en El Arquitecto.');
 return new;
end;
$$;
revoke all on function private.genesis_notify_nutrition_selection() from public,anon,authenticated;
create trigger trg_genesis_notify_nutrition_selection after update of active_version_id on public.athlete_nutrition_plans
 for each row execute function private.genesis_notify_nutrition_selection();
commit;
