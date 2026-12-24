-- IBRA DESIGN : à coller en entier dans Supabase > SQL Editor, puis « Run ».
create extension if not exists pgcrypto;

create table admins(user_id uuid primary key references auth.users on delete cascade);
create function is_admin() returns boolean language sql security definer stable set search_path=public
as $$ select exists(select 1 from admins where user_id=auth.uid()) $$;

create table services(name text primary key, price int not null, sort int default 0);
insert into services values('Affiche musicale',2000,1),('Affiche musicale avec son',2000,2),('Affiche publicitaire',1500,3),('Affiche mariage',1500,4),('Logo',1000,5);

create table events(id uuid primary key default gen_random_uuid(), title text not null, price int not null, active boolean default true);
create table gallery(id uuid primary key default gen_random_uuid(), title text, image_url text not null, created_at timestamptz default now());

create table orders(
 id uuid primary key default gen_random_uuid(),
 ref text unique default 'CMD-'||upper(substr(encode(gen_random_bytes(4),'hex'),1,6)),
 user_id uuid default auth.uid() references auth.users,
 service text references services(name), price int,
 name text, phone text, texts text, idea text, files text[] default '{}',
 status text default 'En attente de paiement',
 pay_method text, pay_name text, pay_phone text, proof_path text,
 created_at timestamptz default now());

create table tickets(
 id uuid primary key default gen_random_uuid(),
 code text unique default 'IBRA-'||upper(encode(gen_random_bytes(5),'hex')),
 event_id uuid references events, event_title text, price int,
 buyer_name text, phone text, user_id uuid default auth.uid() references auth.users,
 status text default 'pending', created_at timestamptz default now(), used_at timestamptz);

-- le prix est toujours fixé par le serveur
create function set_price() returns trigger language plpgsql security definer set search_path=public as $$
begin select price into new.price from services where name=new.service; return new; end $$;
create trigger t_price before insert on orders for each row execute function set_price();

alter table admins enable row level security; alter table services enable row level security;
alter table events enable row level security; alter table gallery enable row level security;
alter table orders enable row level security; alter table tickets enable row level security;

create policy a_self on admins for select to authenticated using (user_id=auth.uid());
create policy s_read on services for select using (true);
create policy s_adm on services for all to authenticated using (is_admin()) with check (is_admin());
create policy e_read on events for select using (active or is_admin());
create policy e_adm on events for all to authenticated using (is_admin()) with check (is_admin());
create policy g_read on gallery for select using (true);
create policy g_adm on gallery for all to authenticated using (is_admin()) with check (is_admin());
create policy o_ins on orders for insert to authenticated with check (user_id=auth.uid() and status='En attente de paiement');
create policy o_sel on orders for select to authenticated using (user_id=auth.uid() or is_admin());
create policy o_upd on orders for update to authenticated using (is_admin()) with check (is_admin());
create policy t_sel on tickets for select to authenticated using (user_id=auth.uid() or is_admin());
create policy t_upd on tickets for update to authenticated using (is_admin()) with check (is_admin());

-- actions sécurisées
create function submit_payment(p_ref text,p_method text,p_name text,p_phone text,p_proof text) returns void
language sql security definer set search_path=public as $$
 update orders set pay_method=p_method,pay_name=p_name,pay_phone=p_phone,proof_path=p_proof,status='Paiement en cours de vérification'
 where ref=p_ref and user_id=auth.uid() and status in ('En attente de paiement','Paiement refusé') $$;

create function buy_ticket(p_event uuid,p_name text,p_phone text) returns text
language plpgsql security definer set search_path=public as $$
declare e events; c text; begin
 if auth.uid() is null then raise exception 'connexion requise'; end if;
 select * into e from events where id=p_event and active; if not found then raise exception 'événement introuvable'; end if;
 insert into tickets(event_id,event_title,price,buyer_name,phone,user_id) values(e.id,e.title,e.price,p_name,p_phone,auth.uid()) returning code into c;
 return c; end $$;

create function verify_ticket(p_code text) returns json language sql security definer set search_path=public as $$
 select coalesce((select json_build_object('status',status,'event',event_title,'name',buyer_name) from tickets where code=upper(trim(p_code))),'{"status":"unknown"}'::json) $$;

create function use_ticket(p_code text) returns json language plpgsql security definer set search_path=public as $$
declare t tickets; begin
 if not is_admin() then raise exception 'accès refusé'; end if;
 select * into t from tickets where code=upper(trim(p_code)); if not found then return '{"status":"unknown"}'::json; end if;
 if t.status='valid' then update tickets set status='used',used_at=now() where id=t.id; return json_build_object('status','ok','event',t.event_title,'name',t.buyer_name); end if;
 return json_build_object('status',t.status,'event',t.event_title,'name',t.buyer_name); end $$;

revoke all on function use_ticket(text) from public, anon; grant execute on function use_ticket(text) to authenticated;
revoke all on function buy_ticket(uuid,text,text) from public, anon; grant execute on function buy_ticket(uuid,text,text) to authenticated;
revoke all on function submit_payment(text,text,text,text,text) from public, anon; grant execute on function submit_payment(text,text,text,text,text) to authenticated;
grant execute on function verify_ticket(text) to anon, authenticated;

-- stockage des fichiers
insert into storage.buckets(id,name,public,file_size_limit) values
 ('orders','orders',false,20971520),('proofs','proofs',false,5242880),('gallery','gallery',true,5242880) on conflict do nothing;
create policy st_up on storage.objects for insert to authenticated with check (bucket_id in ('orders','proofs') and (storage.foldername(name))[1]=auth.uid()::text);
create policy st_rd on storage.objects for select to authenticated using (bucket_id in ('orders','proofs') and ((storage.foldername(name))[1]=auth.uid()::text or is_admin()));
create policy st_gal on storage.objects for select using (bucket_id='gallery');
create policy st_gadm on storage.objects for all to authenticated using (bucket_id='gallery' and is_admin()) with check (bucket_id='gallery' and is_admin());

-- exemples d'événements (modifiez ou supprimez)
insert into events(title,price) values('Soirée Gala',5000),('Concert Live',3000);
