-- Photos des défis : le joueur dépose la photo de son défi dans la case,
-- l'organisatrice la regarde dans son espace et valide les points.
-- Une case l'active avec contenu.envoi_photo = true (case « Défi validé à la main »).
-- Même principe que 001 : table fermée (RLS sans règle), accès par fonctions qui vérifient le joueur ou le code.
-- Rejouable sans perte. Rien d'autre n'est modifié.

create table if not exists public.photo_defi (
  joueur_id  uuid not null references public.joueur(id) on delete cascade,
  case_id    uuid not null references public.case_jour(id) on delete cascade,
  image      text not null,
  envoyee_at timestamptz not null default now(),
  primary key (joueur_id, case_id)
);

alter table public.photo_defi enable row level security;

-- Le joueur envoie ou remplace sa photo (data URL compressée par la page), tant que le défi n'est pas validé.
-- p_image null : retirer la photo.
create or replace function public.cal_photo_defi(p_slug text, p_joueur uuid, p_numero int, p_image text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.occasion; c public.case_jour;
begin
  o := public._occ(p_slug);
  c := public._case_ouverte(o, p_joueur, p_numero);
  if c.type_score <> 'defi' then raise exception 'Cette case n''attend pas de photo.'; end if;
  if exists (select 1 from public.progression where joueur_id = p_joueur and case_id = c.id and resolue_at is not null) then
    raise exception 'Ton défi est déjà validé.';
  end if;
  if p_image is null then
    delete from public.photo_defi where joueur_id = p_joueur and case_id = c.id;
    return jsonb_build_object('ok', true);
  end if;
  if p_image !~ '^data:image/(jpeg|png|webp);base64,' or length(p_image) > 2500000 then
    raise exception 'Photo refusée (format ou taille).';
  end if;
  insert into public.photo_defi (joueur_id, case_id, image) values (p_joueur, c.id, p_image)
  on conflict (joueur_id, case_id) do update set image = excluded.image, envoyee_at = now();
  return jsonb_build_object('ok', true, 'envoyee_at', now());
end $$;

-- La photo que le joueur a déjà envoyée pour cette case (pour la revoir), ou null.
create or replace function public.cal_photo_defi_lire(p_slug text, p_joueur uuid, p_numero int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o public.occasion; c public.case_jour;
begin
  o := public._occ(p_slug);
  c := public._case_ouverte(o, p_joueur, p_numero);
  return (select jsonb_build_object('image', f.image, 'envoyee_at', f.envoyee_at)
            from public.photo_defi f where f.joueur_id = p_joueur and f.case_id = c.id);
end $$;

-- Organisatrice : les photos reçues, sans les images (pour que l'espace reste léger).
create or replace function public.adm_photos_defi(p_slug text, p_pin text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare o public.occasion;
begin
  o := public._occ_admin(p_slug, p_pin);
  return (select coalesce(jsonb_agg(jsonb_build_object('joueur_id', f.joueur_id, 'numero', c.numero, 'envoyee_at', f.envoyee_at)
                                    order by f.envoyee_at desc), '[]')
            from public.photo_defi f join public.case_jour c on c.id = f.case_id
           where c.occasion_id = o.id);
end $$;

-- Organisatrice : une photo, pour la regarder avant de valider.
create or replace function public.adm_photo_defi(p_slug text, p_pin text, p_joueur uuid, p_numero int) returns text
language plpgsql stable security definer set search_path = public, extensions as $$
declare o public.occasion;
begin
  o := public._occ_admin(p_slug, p_pin);
  return (select f.image from public.photo_defi f join public.case_jour c on c.id = f.case_id
           where c.occasion_id = o.id and c.numero = p_numero and f.joueur_id = p_joueur);
end $$;

revoke all on function public.cal_photo_defi(text, uuid, int, text) from public;
revoke all on function public.cal_photo_defi_lire(text, uuid, int) from public;
revoke all on function public.adm_photos_defi(text, text) from public;
revoke all on function public.adm_photo_defi(text, text, uuid, int) from public;
grant execute on function public.cal_photo_defi(text, uuid, int, text), public.cal_photo_defi_lire(text, uuid, int),
  public.adm_photos_defi(text, text), public.adm_photo_defi(text, text, uuid, int) to anon, authenticated;
