-- IBRA DESIGN – MISE À JOUR 1 (ajouts uniquement, rien n'est supprimé)
-- À coller dans Supabase > SQL Editor, puis « Run ». Peut être relancé sans risque.

-- 1) Promotions
create table if not exists promos(
 code text primary key, percent int not null check (percent between 1 and 90),
 active boolean default true, expires_at timestamptz, max_uses int, used int default 0,
 created_at timestamptz default now());
alter table promos enable row level security;
drop policy if exists pr_adm on promos;
create policy pr_adm on promos for all to authenticated using (is_admin()) with check (is_admin());

alter table orders add column if not exists promo_code text;
alter table orders add column if not exists discount int default 0;

create or replace function set_price() returns trigger language plpgsql security definer set search_path=public as $$
declare p promos; base int; begin
 select price into base from services where name=new.service;
 new.price:=base; new.discount:=0;
 if new.promo_code is not null and trim(new.promo_code)<>'' then
  select * into p from promos where code=upper(trim(new.promo_code)) and active
   and (expires_at is null or expires_at>now()) and (max_uses is null or used<max_uses);
  if found then
   new.discount:=base*p.percent/100; new.price:=base-new.discount; new.promo_code:=p.code;
   update promos set used=used+1 where code=p.code;
  else new.promo_code:=null; end if;
 else new.promo_code:=null; end if;
 return new; end $$;

create or replace function check_promo(p_code text) returns json language sql security definer set search_path=public as $$
 select coalesce((select json_build_object('percent',percent) from promos where code=upper(trim(p_code)) and active
  and (expires_at is null or expires_at>now()) and (max_uses is null or used<max_uses)),'{}'::json) $$;
revoke all on function check_promo(text) from public, anon; grant execute on function check_promo(text) to authenticated;

-- 2) Notifications
create table if not exists notifications(
 id uuid primary key default gen_random_uuid(),
 user_id uuid references auth.users on delete cascade, -- vide = message pour tous
 title text, body text, created_at timestamptz default now());
alter table notifications enable row level security;
drop policy if exists n_sel on notifications; drop policy if exists n_adm on notifications;
create policy n_sel on notifications for select to authenticated using (user_id is null or user_id=auth.uid() or is_admin());
create policy n_adm on notifications for all to authenticated using (is_admin()) with check (is_admin());

create or replace function notify_order() returns trigger language plpgsql security definer set search_path=public as $$
begin if new.status is distinct from old.status and new.user_id is not null then
 insert into notifications(user_id,title,body) values(new.user_id,'Commande '||new.ref,'Nouveau statut : '||new.status); end if; return new; end $$;
drop trigger if exists t_notify_order on orders;
create trigger t_notify_order after update on orders for each row execute function notify_order();

create or replace function notify_ticket() returns trigger language plpgsql security definer set search_path=public as $$
begin if new.status is distinct from old.status and new.user_id is not null then
 insert into notifications(user_id,title,body) values(new.user_id,'Ticket '||new.code,'Statut : '||new.status); end if; return new; end $$;
drop trigger if exists t_notify_ticket on tickets;
create trigger t_notify_ticket after update on tickets for each row execute function notify_ticket();

-- 3) Graphistes et portfolios
create table if not exists designers(
 id uuid primary key default gen_random_uuid(),
 user_id uuid unique default auth.uid() references auth.users on delete cascade,
 name text not null, specialty text, bio text, whatsapp text,
 approved boolean default false, created_at timestamptz default now());
create table if not exists portfolio(
 id uuid primary key default gen_random_uuid(),
 designer_id uuid references designers on delete cascade,
 title text, image_url text not null, created_at timestamptz default now());
alter table designers enable row level security; alter table portfolio enable row level security;

create or replace function lock_approved() returns trigger language plpgsql security definer set search_path=public as $$
begin if not is_admin() then
 if tg_op='INSERT' then new.approved:=false; else new.approved:=old.approved; end if; end if; return new; end $$;
drop trigger if exists t_lock_approved on designers;
create trigger t_lock_approved before insert or update on designers for each row execute function lock_approved();

drop policy if exists d_sel on designers; drop policy if exists d_ins on designers; drop policy if exists d_upd on designers; drop policy if exists d_del on designers;
create policy d_sel on designers for select using (approved or user_id=auth.uid() or is_admin());
create policy d_ins on designers for insert to authenticated with check (user_id=auth.uid());
create policy d_upd on designers for update to authenticated using (user_id=auth.uid() or is_admin()) with check (user_id=auth.uid() or is_admin());
create policy d_del on designers for delete to authenticated using (is_admin());
drop policy if exists p_sel on portfolio; drop policy if exists p_ins on portfolio; drop policy if exists p_del on portfolio;
create policy p_sel on portfolio for select using (exists(select 1 from designers d where d.id=designer_id and (d.approved or d.user_id=auth.uid() or is_admin())));
create policy p_ins on portfolio for insert to authenticated with check (exists(select 1 from designers d where d.id=designer_id and d.user_id=auth.uid()));
create policy p_del on portfolio for delete to authenticated using (is_admin() or exists(select 1 from designers d where d.id=designer_id and d.user_id=auth.uid()));

insert into storage.buckets(id,name,public,file_size_limit) values('portfolio','portfolio',true,5242880) on conflict do nothing;
drop policy if exists pf_rd on storage.objects; drop policy if exists pf_up on storage.objects; drop policy if exists pf_del on storage.objects;
create policy pf_rd on storage.objects for select using (bucket_id='portfolio');
create policy pf_up on storage.objects for insert to authenticated with check (bucket_id='portfolio' and (storage.foldername(name))[1]=auth.uid()::text);
create policy pf_del on storage.objects for delete to authenticated using (bucket_id='portfolio' and ((storage.foldername(name))[1]=auth.uid()::text or is_admin()));
