begin;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists http with schema extensions;
-- Only the database scheduler may obtain the encrypted dispatch credential.
create or replace function private.genesis_dispatch_push_queue()
returns bigint language plpgsql security definer set search_path='' as $$
declare v_url text; v_key text; v_ready boolean; v_status integer;
begin
 if pg_catalog.to_regclass('public.push_delivery_jobs') is null then return null; end if;
 execute $q$select exists(select 1 from public.push_delivery_jobs
  where (status in ('PENDING','RETRY') and available_at<=now())
     or (status='PROCESSING' and claimed_at<now()-interval '5 minutes'))$q$ into v_ready;
 if not v_ready then return null; end if;
 select decrypted_secret into v_url from vault.decrypted_secrets where name='genesis_push_dispatch_url';
 select decrypted_secret into v_key from vault.decrypted_secrets where name='genesis_push_dispatch_key';
 if v_url is null or v_key is null then raise warning 'GENESIS_PUSH_DISPATCH_NOT_CONFIGURED'; return null; end if;
 -- Keep the credential in memory; never enqueue decrypted headers in pg_net tables.
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','45000');
 select status into v_status from extensions.http((
   'POST', v_url||'/functions/v1/genesis-push-delivery',
   array[extensions.http_header('apikey',v_key)], 'application/json', '{}'
 )::extensions.http_request);
 if v_status<>200 then raise warning 'GENESIS_PUSH_DISPATCH_HTTP_%',v_status; end if;
 return v_status;
end; $$;
revoke all on function private.genesis_dispatch_push_queue() from public,anon,authenticated;
select cron.schedule('genesis-push-delivery-every-minute','* * * * *','select private.genesis_dispatch_push_queue();');
commit;
