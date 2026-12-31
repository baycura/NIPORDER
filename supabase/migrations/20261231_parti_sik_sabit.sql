-- ============================================================================
-- PARTI MENUSU: "SIK" EKRANINDA SABIT URUNLER          20261231_parti_sik_sabit
-- ============================================================================
-- Sahip (31.12.2026): "Tablette parti menüsünde kahveler ve soğuk içecekler
-- daha geride, alkoller önde olsun. Sık ekranında fıçı biralar, cin, Pornstar
-- Martini, Green Jersey, shot, Heineken şişe sabit olsun; geri kalan içecekler
-- ardından sıklığa göre değişsin."
--
-- products.parti_sabit_sira: parti acikken kasadaki Sik ekraninin basinda
-- urunun kacinci sirada duracagi. NULL = sabit degil. Siralama kurali kodda:
-- src/lib/partiSik.js. Liste Parti Menusu ekranindan yonetilir.
--
-- Tekrar calistirilabilir: sabit liste yalniz kolon ILK KEZ eklenirken
-- tohumlanir. Dosya sonradan yeniden calissa (sahip listeyi degistirmis ya
-- da tamamen bosaltmis olsa bile) secimine dokunmaz.
--
-- KILIT: kolon eklemek products tablosunu bir an tamamen kilitler. Baska bir
-- islem tabloyu tutuyorsa bu dosya siraya girer ve arkasindaki BUTUN okumalar
-- (musteri menusu, kasa) onunla birlikte bekler. 3 saniyede kilidi alamazsa
-- vazgecer: dosya geri alinir, Göçüş kirmizi yanar, yeniden calistirilir.
-- Yeni arayuz kolon yokken de calisir (sabit urun yokmus gibi).
-- ============================================================================

set local lock_timeout = '3s';

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'products' and column_name = 'parti_sabit_sira'
  ) then
    alter table public.products add column parti_sabit_sira integer;

    update public.products p
       set parti_sabit_sira = t.sira
      from (values
        ('443da5cb-2f77-4293-ad1c-e19f79735f4b'::uuid, 1),  -- Bud Fıçı · 33 cl
        ('f6f5d135-3701-4b8b-9386-7a86277156e1'::uuid, 2),  -- Bud Fıçı · 50 cl
        ('225006c2-2b41-4a7c-b423-c6c1942ec627'::uuid, 3),  -- Beefeater (cin)
        ('9bc508e7-129d-499d-ae09-00967063b03c'::uuid, 4),  -- Malfy (cin)
        ('b442281d-db9a-4957-8caa-13a8e01a62c8'::uuid, 5),  -- Pornstar Martini
        ('00d10e17-e775-4440-addd-c7e3b2c7f3ed'::uuid, 6),  -- Green Jersey
        ('024d0937-fc84-41e4-bafa-89db4523678a'::uuid, 7),  -- House Shot
        ('bc37432e-cd2d-411a-8c6a-ccbbcb460115'::uuid, 8)   -- Heineken (şişe)
      ) as t(id, sira)
     where p.id = t.id;

    -- Green Jersey parti menusunde degildi; sabit olabilmesi icin menuye girer.
    update public.products
       set show_in_party_menu = true
     where id = '00d10e17-e775-4440-addd-c7e3b2c7f3ed' and show_in_party_menu is not true;
  end if;
end $$;

comment on column public.products.parti_sabit_sira is
  'Parti menusunde Sik ekraninin basinda sabit sira (1 = en basta). NULL = sabit degil. Kural: src/lib/partiSik.js';
