-- Compact service dashboard. Schedule values are private operational data and are loaded separately.

SET LOCAL lock_timeout = '1800ms';

-- Preserve existing task rows and their store IDs. Administrative access
-- stays within each admin's stores. Non-admins see their outstanding jobs
-- and their own history. The Paris team can also work on Mutfak tasks.
-- No access to sales, orders or other Mutfak data is granted.
REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.tasks FROM anon, authenticated;
drop policy staff_crud_tasks on public.tasks;
create policy staff_crud_tasks on public.tasks
  for all to authenticated using (
    exists (
      select 1 from public.staff s
      where s.auth_id = (select auth.uid()) and s.is_active
        and s.role::text <> 'viewer'
        and (
          tasks.store_id = any(s.store_ids)
          or (
            tasks.store_id = 'c39da530-7f73-4f69-a752-029bf03790b1'::uuid
            and 'c3c6e0c7-1821-4edd-993d-ad960cfbc452'::uuid = any(s.store_ids)
          )
        )
        and (
          (s.role::text = 'admin' and tasks.store_id = any(s.store_ids))
          or (not tasks.done and
              (coalesce(cardinality(tasks.assigned_to),0)=0 or s.id = any(tasks.assigned_to)))
          or (tasks.done and tasks.done_by = s.id)
        )
    )
  );
-- For an ALL policy, an omitted WITH CHECK reuses USING for the new row.
create policy service_tasks_add on public.tasks as restrictive
  for insert to authenticated with check (
    (select public.is_admin()) and store_id = any(public.user_store_ids())
  );
create policy service_tasks_remove on public.tasks as restrictive
  for delete to authenticated using (
    (select public.is_admin()) and store_id = any(public.user_store_ids())
  );

-- Preserve legacy clients that submit done_by/done_at, while ignoring the
-- supplied identities and timestamps. A second "done" must not claim credit.
create function public.nip_service_tasks_guard()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  actor uuid;
  admin_user boolean;
begin
  if current_user not in ('authenticated','anon') or pg_catalog.pg_trigger_depth() > 1 then
    return new;
  end if;
  select s.id, s.role::text = 'admin' into actor, admin_user from public.staff s
    where s.auth_id = auth.uid() and s.is_active and s.role::text <> 'viewer';
  if actor is null then raise exception 'Personel hesabı gerekli' using errcode = '42501'; end if;
  if tg_op = 'INSERT' then
    if not admin_user then raise exception 'Yönetici gerekli' using errcode = '42501'; end if;
    new.created_by := actor;
    new.created_at := now();
    new.done := false;
  else
    if (to_jsonb(new) - array['done','done_at','done_by','updated_at'])
       is distinct from (to_jsonb(old) - array['done','done_at','done_by','updated_at'])
       or new.done is null or new.done is not distinct from old.done then
      raise exception 'Görev değişti. Listeyi yenileyin.' using errcode = '42501';
    end if;
    if old.done and not admin_user and (
      old.done_by is distinct from actor or old.done_at is null
      or ((old.done_at at time zone 'Europe/Istanbul') - interval '3 hours')::date <>
         ((now() at time zone 'Europe/Istanbul') - interval '3 hours')::date
    ) then raise exception 'Bu görev geri alınamaz' using errcode = '42501'; end if;
  end if;
  new.done_by := case when new.done then actor end;
  new.done_at := case when new.done then now() end;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.nip_service_tasks_guard() from public, anon, authenticated;
create trigger nip_service_tasks_write before insert or update on public.tasks
  for each row execute function public.nip_service_tasks_guard();


-- Run together in a transaction. This proposal does not backfill or rewrite any expense.
-- Verify the source used for the surgical cash aggregate change below.
do $guard$
begin
 if (select md5(prosrc) from pg_catalog.pg_proc where oid='public.kasa_gun_ozeti(uuid,date)'::regprocedure) is distinct from '2c4650b7ecd91f415eb16ef67a23cc63'
 then raise exception 'kasa_gun_ozeti changed, review this patch again'; end if;
end;
$guard$;

create schema nip_expense_private;
revoke all on schema nip_expense_private from public, anon, authenticated;
grant usage on schema nip_expense_private to authenticated, service_role;

-- Preserve the original 03:00 cutoff on old rows. New rows use the actual
-- drawer day, including a late closing from 03:00 to 07:00.
alter table public.expenses add column drawer_day date;
revoke truncate, trigger, references on public.expenses from anon, authenticated;
create table public.expense_reimbursements (
  expense_id uuid primary key references public.expenses(id) on delete restrict,
  payment_method text not null check (payment_method in ('kasa', 'kart')),
  paid_by uuid not null references public.staff(id),
  paid_at timestamptz not null,
  drawer_day date not null
);
alter table public.expense_reimbursements enable row level security;
revoke all on public.expense_reimbursements from public, anon, authenticated;
grant select, insert on public.expense_reimbursements to authenticated;

-- Intersect existing permissions with staff/store boundaries.
create policy expenses_scoped_read on public.expenses as restrictive
for select to authenticated using (exists (
 select 1 from public.staff s where s.auth_id=(select auth.uid()) and s.is_active
 and expenses.store_id=any(s.store_ids) and (s.role::text='admin' or s.id=expenses.staff_id)
));
create policy expenses_own_entry on public.expenses as restrictive
for insert to authenticated with check (exists (
 select 1 from public.staff s where s.auth_id=(select auth.uid()) and s.is_active
 and s.role::text <> 'viewer' and expenses.store_id=any(s.store_ids) and s.id=expenses.staff_id
));
create policy reimbursements_read on public.expense_reimbursements
for select to authenticated using (exists (
 select 1 from public.expenses e where e.id=expense_reimbursements.expense_id
));
create policy reimbursements_add on public.expense_reimbursements
for insert to authenticated with check ((select public.is_admin()) and exists (
 select 1 from public.expenses e where e.id=expense_reimbursements.expense_id and e.payment_method='cepten'
));
create policy expenses_admin_delete on public.expenses as restrictive
for delete to authenticated using ((select public.is_admin()));
create policy expenses_admin_adjust on public.expenses as restrictive
for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Do not inspect reimbursements from the expenses policy. The reimbursement
-- SELECT policy itself checks the expense, which would make UPDATE recursive.
create function nip_expense_private.protect_settled_entry()
returns trigger language plpgsql security invoker set search_path=''
as $fn$
begin
  if exists (select 1 from public.expense_reimbursements r where r.expense_id=old.id)
  then raise exception 'Ödemesi yapılmış gider değiştirilemez.'; end if;
  return new;
end;
$fn$;
revoke all on function nip_expense_private.protect_settled_entry() from public, anon, authenticated;
create trigger expense_protect_settled before update on public.expenses
for each row execute function nip_expense_private.protect_settled_entry();

-- Serialize the drawer snapshot with cash outflows for this store.
-- Trigger order matters: take the lock before trg_kasa_sayimi_doldur.
create function nip_expense_private.lock_drawer()
returns trigger language plpgsql security invoker set search_path=''
as $fn$
begin
  perform pg_advisory_xact_lock(hashtextextended('nip-drawer:' || new.store_id::text,0));
  return new;
end;
$fn$;
revoke all on function nip_expense_private.lock_drawer() from public, anon, authenticated;
create trigger before_cash_snapshot before insert on public.cash_counts
for each row execute function nip_expense_private.lock_drawer();

-- Capture the authenticated employee and server time. A reimbursement moves
-- money on the payment day and never erases or duplicates the original cost.
create function nip_expense_private.stamp_entry()
returns trigger language plpgsql security invoker set search_path=''
as $fn$
declare
  v_store uuid;
  v_staff uuid;
  v_day date;
begin
  if tg_table_name='expenses' then
    if current_user not in ('authenticated','anon') then return new; end if;
    if new.amount is null or new.amount <= 0 or new.amount::text in ('NaN','Infinity')
       or new.payment_method is null or new.payment_method not in ('kasa','kart','cepten')
    then raise exception 'Geçerli bir gider tutarı ve ödeme kaynağı seç.'; end if;
    v_store := new.store_id;
  else
    if not public.is_admin() then raise exception 'Bu işlem için yetkin yok.'; end if;
    select e.store_id into v_store from public.expenses e where e.id=new.expense_id
     and e.payment_method='cepten' and e.amount > 0 for update;
    if not found then raise exception 'Gider bulunamadı veya daha önce ödendi.'; end if;
  end if;
  select s.id into v_staff from public.staff s
   where s.auth_id=(select auth.uid()) and s.is_active and s.role::text <> 'viewer' and v_store=any(s.store_ids);
  if not found then raise exception 'Bu mağazaya gider giremezsin.'; end if;
  if new.payment_method='kasa' then
    perform pg_advisory_xact_lock(hashtextextended('nip-drawer:' || v_store::text,0));
  end if;
  v_day := public.nip_kasa_gunu(v_store);
  if new.payment_method='kasa' and exists (
    select 1 from public.cash_counts_gecerli c where c.store_id=v_store and c.business_day=v_day and c.tur='kapanis'
  ) then raise exception 'Kasa kapandı. Kapalı kasadan ödeme kaydedilemez.'; end if;
  new.drawer_day := v_day;
  if tg_table_name='expenses' then
    if new.staff_id is distinct from v_staff then raise exception 'Kendi hesabından gider gir.'; end if;
    new.expense_date := v_day;
    new.created_at := now();
  else
    new.paid_by := v_staff;
    new.paid_at := now();
  end if;
  return new;
end;
$fn$;
revoke all on function nip_expense_private.stamp_entry() from public, anon, authenticated;
create trigger expense_stamp_before_insert before insert on public.expenses
for each row execute function nip_expense_private.stamp_entry();
create trigger repayment_stamp_before_insert before insert on public.expense_reimbursements
for each row execute function nip_expense_private.stamp_entry();

-- Required because individual expenses are private but a shift needs the
-- ENTIRE drawer's aggregate for the count. Never expose individual entries.
create function nip_expense_private.cash_totals(p_store uuid, p_day date)
returns table(total numeric, entries integer)
language plpgsql stable security definer set search_path=''
as $fn$
begin
 if (select auth.uid()) is not null or current_setting('role',true) in ('anon','authenticated') then
   if not exists (
     select 1 from public.staff s where s.auth_id=(select auth.uid()) and s.is_active
      and p_store=any(s.store_ids) and (s.role::text='admin' or p_day=public.nip_kasa_gunu(p_store))
   ) then raise exception 'Bu kasa gününe erişim yok.'; end if;
 elsif current_setting('role',true) is distinct from 'service_role' and session_user not in ('postgres','supabase_admin') then
   raise exception 'Kasa erişimi yok.';
 end if;
 return query
 select coalesce(sum(c.amount),0)::numeric, count(*)::integer
 from (
   select e.amount from public.expenses e where e.store_id=p_store
    and lower(coalesce(e.payment_method,''))='kasa'
    and coalesce(e.drawer_day,public.nip_business_day(e.created_at))=p_day
   union all
   select e.amount from public.expense_reimbursements r join public.expenses e on e.id=r.expense_id
    where e.store_id=p_store and r.payment_method='kasa' and r.drawer_day=p_day
 ) c;
end;
$fn$;
revoke all on function nip_expense_private.cash_totals(uuid,date) from public, anon, authenticated;
grant execute on function nip_expense_private.cash_totals(uuid,date) to authenticated, service_role;

-- Existing invoker and output contract retained. Only the gid aggregate changes.
CREATE OR REPLACE FUNCTION public.kasa_gun_ozeti(p_store_id uuid, p_gun date DEFAULT NULL::date)
 RETURNS TABLE(isletme_gunu date, acilis numeric, nakit numeric, kart numeric, online numeric, havale numeric, borc numeric, puan numeric, nakit_gider numeric, gider_adet integer, beklenen numeric, acik_bugun_adet integer, acik_bugun_tutar numeric, acik_eski_adet integer, acik_eski_tutar numeric, eksik_adet integer, eksik_tutar numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare v_gun date; v_bas timestamptz; v_bit timestamptz; v_acilis numeric;
begin
  if current_user in ('authenticated', 'anon') then
    if not public.is_staff() then
      raise exception 'kasa ozeti: yetkisiz';
    end if;
    if not exists (select 1 from public.staff s
                    where s.auth_id = (select auth.uid()) and s.is_active
                      and p_store_id = any(s.store_ids)) then
      raise exception 'kasa ozeti: bu magaza icin yetkin yok';
    end if;
  end if;

  v_gun := coalesce(p_gun, public.nip_kasa_gunu(p_store_id));
  v_bas := (v_gun     + time '03:00') at time zone 'Europe/Istanbul';
  v_bit := (v_gun + 1 + time '03:00') at time zone 'Europe/Istanbul';

  select coalesce(cc.counted_total - cc.withdrawn, 0) into v_acilis
    from public.cash_counts_gecerli cc
   where cc.store_id = p_store_id and cc.business_day < v_gun
     and cc.tur = 'kapanis'
   order by cc.business_day desc limit 1;
  v_acilis := coalesce(v_acilis, 0);

  return query
  with od as (
    select p.method::text as method, p.amount from public.payments p
     where p.store_id = p_store_id and p.created_at >= v_bas and p.created_at < v_bit
  ),
  gid as (
    select * from nip_expense_private.cash_totals(p_store_id, v_gun)
  ),
  sip as (
    select o.id, coalesce(o.total,0) total, coalesce(o.points_used,0) pts,
           coalesce((select sum(p.amount) from public.payments p where p.order_id = o.id), 0) odenen
      from public.orders o
     where o.origin_store_id = p_store_id and o.status = 'paid'
       and coalesce(o.paid_at, o.updated_at) >= v_bas
       and coalesce(o.paid_at, o.updated_at) <  v_bit
  ),
  acik as (
    select o.total, (public.nip_business_day(o.created_at) = v_gun) as bugun
      from public.orders o
     where o.origin_store_id = p_store_id
       and o.status in ('open','sent','preparing','ready','debt')
       and coalesce(o.total, 0) > 0
  )
  select
    v_gun,
    v_acilis,
    coalesce((select sum(amount) from od where method = 'cash'), 0)::numeric,
    coalesce((select sum(amount) from od where method = 'card'), 0)::numeric,
    coalesce((select sum(amount) from od where method = 'online'), 0)::numeric,
    coalesce((select sum(amount) from od where method = 'transfer'), 0)::numeric,
    coalesce((select sum(amount) from od where method = 'debt'), 0)::numeric,
    coalesce((select sum(pts) from sip), 0)::numeric,
    coalesce((select total from gid), 0)::numeric,
    (select entries from gid)::integer,
    (v_acilis
      + coalesce((select sum(amount) from od where method = 'cash'), 0)
      - coalesce((select total from gid), 0))::numeric,
    (select count(*)            from acik where bugun)::integer,
    coalesce((select sum(total) from acik where bugun), 0)::numeric,
    (select count(*)            from acik where not bugun)::integer,
    coalesce((select sum(total) from acik where not bugun), 0)::numeric,
    (select count(*)                       from sip where odenen + pts < total)::integer,
    coalesce((select sum(total-odenen-pts) from sip where odenen + pts < total), 0)::numeric;
end $function$;



create table public.nip_service_week (
  store_id uuid references public.stores(id) not null,
  weekday smallint not null check(weekday between 1 and 7),
  am text not null, pm text not null, extra text,
  days_off text[] not null default '{}',
  primary key(store_id,weekday)
);
alter table public.nip_service_week enable row level security;
revoke all on public.nip_service_week from public, anon, authenticated;
grant select on public.nip_service_week to authenticated;
create policy service_week_read on public.nip_service_week for select to authenticated using (
 exists (select 1 from public.staff s where s.auth_id=(select auth.uid()) and s.is_active and s.role::text <> 'viewer' and nip_service_week.store_id=any(s.store_ids))
);

-- Report sales by the kitchen destination saved on the original line.
-- An order can span both sections. Fis detail still shows the full original receipt.
create function public.nip_service_unit(p_item uuid,p_dest uuid,p_origin uuid) returns uuid
language sql immutable security invoker set search_path='' as $$
 select case when 'c39da530-7f73-4f69-a752-029bf03790b1'::uuid in (p_item,p_dest)
   then 'c39da530-7f73-4f69-a752-029bf03790b1'::uuid else coalesce(p_item,p_origin) end
$$;
revoke all on function public.nip_service_unit(uuid,uuid,uuid) from public,anon;
grant execute on function public.nip_service_unit(uuid,uuid,uuid) to authenticated,service_role;
CREATE OR REPLACE FUNCTION public.nip_aliskanlik_ozet(p_hafta integer DEFAULT 6)
 RETURNS TABLE(hafta_bas date, hesap integer, qr_hesap integer, uye_hesap integer, yeni_uye integer, geri_gelen integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_staff record;
  v_bas   date;
begin
  -- SECURITY DEFINER icinde current_user sahibin rolu olur; kontrol auth.uid()
  -- uzerinden yapilir. Oturumsuz cagri (sunucu, cron) tum magazalari gorur.
  select s.id, s.role::text as role, s.store_ids into v_staff
    from public.staff s where s.auth_id = (select auth.uid()) and s.is_active;
  if (select auth.uid()) is not null
     and (v_staff.id is null or v_staff.role <> 'admin') then
    raise exception 'aliskanlik: yalniz yonetici';
  end if;

  v_bas := date_trunc('week', public.nip_business_day(now()))::date
           - 7 * (greatest(1, least(coalesce(p_hafta, 6), 26)) - 1);

  return query
  with personel_uye as (
    select c.id from public.customers c
     where exists (select 1 from public.staff s
                    where (c.auth_user_id is not null and s.auth_id = c.auth_user_id)
                       or (c.email is not null and s.email is not null
                           and lower(btrim(c.email)) = lower(btrim(s.email))))
  ),
  hesaplar as (
    select o.id, o.customer_id,
           date_trunc('week', public.nip_business_day(coalesce(o.paid_at, o.created_at)))::date as hafta,
           exists (select 1 from public.order_items oi
                    where oi.order_id = o.id and oi.added_by is null) as qr,
           (o.customer_id is not null
            and o.customer_id not in (select id from personel_uye)) as uye
      from public.orders o
     where o.status::text = 'paid'
       and coalesce(o.paid_at, o.created_at) >= (v_bas + time '03:00') at time zone 'Europe/Istanbul'
       and (v_staff.id is null or o.origin_store_id = any(v_staff.store_ids))
  ),
  haftalar as (
    select generate_series(v_bas, date_trunc('week', public.nip_business_day(now()))::date,
                           interval '7 days')::date as hafta
  )
  select h.hafta,
         (select count(*) from hesaplar x where x.hafta = h.hafta)::integer,
         (select count(*) from hesaplar x where x.hafta = h.hafta and x.qr)::integer,
         (select count(*) from hesaplar x where x.hafta = h.hafta and x.uye)::integer,
         (select count(*) from public.customers c
           where date_trunc('week', public.nip_business_day(c.created_at))::date = h.hafta
             and c.id not in (select id from personel_uye))::integer,
         (select count(distinct x.customer_id) from hesaplar x
           where x.hafta = h.hafta and x.uye
             and exists (select 1 from public.orders o2
                          where o2.customer_id = x.customer_id and o2.status::text = 'paid'
                            and public.nip_business_day(coalesce(o2.paid_at, o2.created_at)) < h.hafta))::integer
    from haftalar h
   order by h.hafta;
end $function$;

CREATE OR REPLACE FUNCTION public.nip_fis_listesi(p_store_id uuid, p_bas date DEFAULT NULL::date, p_bit date DEFAULT NULL::date)
 RETURNS TABLE(id uuid, zaman timestamp with time zone, acilis timestamp with time zone, ad text, masa text, personel text, kasiyer text, uye text, toplam numeric, puan numeric, odeme text, kalem_adedi integer, qr boolean, kalemler jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare v_bas date; v_bit date;
begin
  if current_user in ('authenticated', 'anon') then
    if not public.is_admin() then raise exception 'fis listesi: yetkisiz'; end if;
    if not exists (select 1 from public.staff s
                    where s.auth_id = (select auth.uid()) and s.is_active
                      and p_store_id = any(s.store_ids)) then
      raise exception 'fis listesi: bu magaza icin yetkin yok';
    end if;
  end if;
  v_bit := coalesce(p_bit, public.nip_business_day(now()));
  v_bas := coalesce(p_bas, v_bit);
  if v_bit < v_bas then raise exception 'fis listesi: bitis baslangictan once olamaz'; end if;
  if v_bit - v_bas > 31 then raise exception 'fis listesi: en fazla 31 gunluk aralik'; end if;

  return query
  select o.id,
         coalesce(o.paid_at, o.updated_at, o.created_at) as zaman,
         o.created_at as acilis,
         coalesce(t.name, o.customer_name, 'Misafir')::text as ad,
         t.name::text as masa,
         sf.name::text as personel,
         (select sf2.name from public.payments p2 join public.staff sf2 on sf2.id = p2.staff_id
           where p2.order_id = o.id order by p2.created_at desc limit 1)::text as kasiyer,
         c.name::text as uye,
         coalesce(o.total, 0)::numeric as toplam,
         coalesce(o.points_used, 0)::numeric as puan,
         -- "kart ₺640" ya da "nakit ₺300 + kart ₺340"; geri alinan odeme eksi satirla netlenir.
         (select string_agg(x.yontem || ' ₺' || x.tutar, ' + ' order by x.yontem)
            from (select case p3.method::text when 'cash' then 'nakit' when 'card' then 'kart'
                              when 'transfer' then 'havale' when 'debt' then 'borç' else p3.method::text end as yontem,
                         round(sum(p3.amount))::text as tutar
                    from public.payments p3 where p3.order_id = o.id
                   group by p3.method having sum(p3.amount) <> 0) x)::text as odeme,
         (select coalesce(sum(oi.quantity), 0) from public.order_items oi where oi.order_id = o.id)::integer as kalem_adedi,
         exists (select 1 from public.order_items oi where oi.order_id = o.id and oi.added_by is null) as qr,
         (select coalesce(jsonb_agg(jsonb_build_object(
             'ad', coalesce(p.name, oi.product_name) || coalesce(' · ' || nullif(oi.variant_name, ''), ''),
             'adet', oi.quantity,
             'fiyat', oi.final_price,
             'liste', oi.product_price,
             'ikram', coalesce(oi.is_treat, false),
             'indirim', coalesce(oi.manual_discount, 0),
             'not', coalesce(nullif(oi.notes, ''), nullif(oi.note, '')),
             'secenek', oi.selected_options,
             'paket', coalesce(oi.is_takeaway, false),
             'qr', oi.added_by is null) order by oi.created_at), '[]'::jsonb)
            from public.order_items oi
            left join public.products p on p.id = oi.product_id
           where oi.order_id = o.id) as kalemler
    from public.orders o
    left join public.cafe_tables t on t.id = o.table_id
    left join public.staff sf on sf.id = o.staff_id
    left join public.customers c on c.id = o.customer_id
   where exists(select from public.order_items oi where oi.order_id=o.id and public.nip_service_unit(oi.store_id, oi.kitchen_destination_store_id, o.origin_store_id) = p_store_id)
     and (current_user not in ('authenticated','anon') or o.origin_store_id=any(public.user_store_ids()))
     and o.status = 'paid'
     and public.nip_business_day(coalesce(o.paid_at, o.updated_at, o.created_at)) between v_bas and v_bit
   order by 2 desc;
end $function$;

CREATE OR REPLACE FUNCTION public.nip_gunluk_satis(p_store_id uuid, p_bas date DEFAULT NULL::date, p_bit date DEFAULT NULL::date)
 RETURNS TABLE(gun date, adet numeric, ciro numeric, siparis bigint)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare v_bas date; v_bit date;
begin
  if current_user in ('authenticated', 'anon') then
    if not public.is_admin() then raise exception 'satis raporu: yetkisiz'; end if;
    if not exists (select 1 from public.staff s
                    where s.auth_id = (select auth.uid()) and s.is_active
                      and p_store_id = any(s.store_ids)) then
      raise exception 'satis raporu: bu magaza icin yetkin yok';
    end if;
  end if;
  v_bit := coalesce(p_bit, public.nip_business_day(now()));
  v_bas := coalesce(p_bas, v_bit);
  if v_bit < v_bas then raise exception 'satis raporu: bitis baslangictan once olamaz'; end if;
  if v_bit - v_bas > 400 then raise exception 'satis raporu: en fazla 400 gunluk aralik'; end if;

  return query
  select public.nip_business_day(coalesce(o.paid_at, o.updated_at, o.created_at)) as gun,
         sum(coalesce(oi.quantity, 1))::numeric as adet,
         round(sum(coalesce(oi.final_price, 0) * coalesce(oi.quantity, 1))::numeric, 2) as ciro,
         count(distinct o.id) as siparis
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
   where public.nip_service_unit(oi.store_id, oi.kitchen_destination_store_id, o.origin_store_id) = p_store_id
     and (current_user not in ('authenticated','anon') or o.origin_store_id=any(public.user_store_ids()))
     and o.status = 'paid'
     and public.nip_business_day(coalesce(o.paid_at, o.updated_at, o.created_at)) between v_bas and v_bit
   group by 1
   order by 1;
end $function$;

CREATE OR REPLACE FUNCTION public.nip_urun_satis(p_store_id uuid, p_bas date DEFAULT NULL::date, p_bit date DEFAULT NULL::date)
 RETURNS TABLE(product_id uuid, urun text, kategori text, adet numeric, ikram_adet numeric, siparis bigint, ciro numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare v_bas date; v_bit date;
begin
  if current_user in ('authenticated', 'anon') then
    if not public.is_admin() then raise exception 'satis raporu: yetkisiz'; end if;
    if not exists (select 1 from public.staff s
                    where s.auth_id = (select auth.uid()) and s.is_active
                      and p_store_id = any(s.store_ids)) then
      raise exception 'satis raporu: bu magaza icin yetkin yok';
    end if;
  end if;
  v_bit := coalesce(p_bit, public.nip_business_day(now()));
  v_bas := coalesce(p_bas, v_bit);
  if v_bit < v_bas then raise exception 'satis raporu: bitis baslangictan once olamaz'; end if;
  if v_bit - v_bas > 400 then raise exception 'satis raporu: en fazla 400 gunluk aralik'; end if;

  return query
  select oi.product_id,
         (coalesce(p.name, oi.product_name) || coalesce(' · ' || nullif(oi.variant_name, ''), ''))::text as urun,
         coalesce(c.name, '—')::text as kategori,
         sum(coalesce(oi.quantity, 1))::numeric as adet,
         sum(case when coalesce(oi.is_treat, false) then coalesce(oi.quantity, 1) else 0 end)::numeric as ikram_adet,
         count(distinct o.id) as siparis,
         round(sum(coalesce(oi.final_price, 0) * coalesce(oi.quantity, 1))::numeric, 2) as ciro
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    left join public.products p on p.id = oi.product_id
    left join public.categories c on c.id = p.category_id
   where public.nip_service_unit(oi.store_id, oi.kitchen_destination_store_id, o.origin_store_id) = p_store_id
     and (current_user not in ('authenticated','anon') or o.origin_store_id=any(public.user_store_ids()))
     and o.status = 'paid'
     and public.nip_business_day(coalesce(o.paid_at, o.updated_at, o.created_at)) between v_bas and v_bit
   group by oi.product_id, coalesce(p.name, oi.product_name), nullif(oi.variant_name, ''), coalesce(c.name, '—')
   order by 4 desc, 7 desc, 2;
end $function$;

CREATE OR REPLACE FUNCTION public.nip_personel_satis(p_store_id uuid, p_donem text DEFAULT 'hafta'::text, p_ofset integer DEFAULT 0)
 RETURNS TABLE(personel_id uuid, personel text, siparis bigint, adet numeric, ciro numeric, baslangic date, bitis date)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_basi date;
  v_sonu date;
  v_from timestamptz;
  v_to   timestamptz;
begin
  if not public.is_admin() then
    raise exception 'personel satis: yetkisiz';
  end if;
  if p_donem = 'ay' then
    v_basi := (date_trunc('month', (now() at time zone 'Europe/Istanbul'))
               + make_interval(months => coalesce(p_ofset, 0)))::date;
    v_sonu := (v_basi + interval '1 month')::date;
  else
    v_basi := (date_trunc('week', (now() at time zone 'Europe/Istanbul'))
               + make_interval(weeks => coalesce(p_ofset, 0)))::date;
    v_sonu := v_basi + 7;
  end if;
  v_from := (v_basi::timestamp) at time zone 'Europe/Istanbul';
  v_to   := (v_sonu::timestamp) at time zone 'Europe/Istanbul';

  return query
  select s.id, s.name, count(distinct o.id),
         coalesce(sum(oi.quantity), 0)::numeric,
         coalesce(sum(oi.final_price * oi.quantity), 0)::numeric,
         v_basi, (v_sonu - 1)
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.staff  s on s.id = coalesce(oi.added_by, o.staff_id)
   where o.status::text = 'paid'
     and o.paid_at >= v_from and o.paid_at < v_to
     and o.origin_store_id = p_store_id
     and coalesce(oi.is_treat, false) = false
   group by s.id, s.name
   order by 5 desc, 4 desc, 2;
end $function$;
revoke execute on function public.nip_aliskanlik_ozet(integer) from public,anon;
grant execute on function public.nip_aliskanlik_ozet(integer) to authenticated,service_role;

notify pgrst, 'reload schema';
