-- ============================================================================
-- KONSINYE: TEDARIKCIYE KENDI AYLIK RAPORU (E-POSTA)     20261203_konsinye_tedarikci_mail
-- ============================================================================
-- Sahip (3.12.2026): "İzipiziye sadece ona ait olan sipariş raporunu her ayın
-- 1inde otomatik olarak gönder adresler ektedir."
--
-- Her ayin 1'inde 09:30 Istanbul'da (kesim 04:15, sahibe giden toplu e-posta
-- 04:45) edge fonksiyonu konsinye-mail "tedarikci" modunda cagrilir. Tabloda
-- aktif her tedarikciye YALNIZ kendi Excel'i ayri bir e-postayla gider; satis
-- yoksa da gider ("Bu dönemde satış olmadı", 0 ₺). Ayni donem bir kez gider.
-- E-posta gidemezse dosya sahibin Telegram'ina belge olarak gider.
--
-- Adresler veritabaninda (repoda degil). Tabloyu yalniz personel okur; yazma
-- service_role (edge fonksiyonu) ve SQL ile. Hicbir nesne kaldirilmaz.
-- ============================================================================

create table if not exists public.konsinye_tedarikci_mail (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id),
  tedarikci  text not null,                          -- konsinye_hesaplar.tedarikci ile ayni yazim
  alicilar   jsonb not null default '[]'::jsonb,     -- ["adres", ...]
  cc         jsonb not null default '[]'::jsonb,     -- kopya alicilar
  yanit      text,                                   -- "Yanitla" adresi (isletme kutusu)
  aktif      boolean not null default true,
  son        jsonb,                                  -- {at, donem, ok, mesaj, dosya, odenecek, kaynak}
  updated_at timestamptz not null default now(),
  unique (store_id, tedarikci)
);
comment on table public.konsinye_tedarikci_mail is
  'Konsinye: tedarikciye her ay yalniz kendi raporu e-postayla. 20261203_konsinye_tedarikci_mail.';

alter table public.konsinye_tedarikci_mail enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'konsinye_tedarikci_mail' and policyname = 'konsinye_tedarikci_mail_personel_okur') then
    create policy konsinye_tedarikci_mail_personel_okur on public.konsinye_tedarikci_mail
      for select to authenticated
      using (public.is_staff() and store_id = any(public.user_store_ids()));
  end if;
end $$;
revoke all on table public.konsinye_tedarikci_mail from anon;
grant select on table public.konsinye_tedarikci_mail to authenticated;

-- ----------------------------------------------------------------------------
-- Edge fonksiyonunu tedarikci modunda cagir (pg_net, asenkron).
-- nip_konsinye_mail_gonder ile ayni kalip: x-nip-cron = bot_config.webhook_secret.
-- p_donem: 'YYYY-MM' ya da null (gecen ay). p_deneme: true ise hicbir sey gitmez.
-- ----------------------------------------------------------------------------
create or replace function public.nip_konsinye_tedarikci_mail_gonder(p_donem text default null, p_deneme boolean default false)
returns bigint
language plpgsql
security definer
set search_path to 'public'
as $$
declare sec text; v_id bigint;
begin
  select value into sec from public.bot_config where key = 'webhook_secret';
  if sec is null then return null; end if;
  select net.http_post(
    url := 'https://gbbxxcduuwdmvfayxzeg.supabase.co/functions/v1/konsinye-mail',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-nip-cron', sec),
    body := jsonb_strip_nulls(jsonb_build_object('mod', 'tedarikci', 'donem', p_donem, 'deneme', case when p_deneme then true end)),
    timeout_milliseconds := 60000) into v_id;
  return v_id;
exception when others then return null;
end $$;
revoke all on function public.nip_konsinye_tedarikci_mail_gonder(text, boolean) from anon, authenticated, public;

-- Her ayin 1'i 06:30 UTC = 09:30 Istanbul.
select cron.unschedule(jobid) from cron.job where jobname = 'nip-konsinye-tedarikci-mail';
select cron.schedule('nip-konsinye-tedarikci-mail', '30 6 1 * *', $$select public.nip_konsinye_tedarikci_mail_gonder()$$);
