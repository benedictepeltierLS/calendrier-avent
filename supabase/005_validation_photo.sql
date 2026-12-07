-- Défis photo validés par les joueurs eux-mêmes (après 004_photos_defi.sql).
-- Réglages dans le contenu de chaque variante d'une case « Défi validé à la main » :
--   envoi_photo       : le joueur dépose une photo dans la case (004) ;
--   photo_commune     : une seule photo pour tout le calendrier (photo de groupe), que tout le monde voit ;
--   validation_joueur : ce joueur compare la photo à l'original et la valide lui-même.
-- Photo commune : le défi est validé pour tout le monde (100 points chacun) quand tous les joueurs
-- dont la variante a validation_joueur l'ont validée. Sinon, chacun valide sa propre photo.
-- Un joueur d'essai (mode test) joue toujours seul, avec sa propre photo.
-- Rejouable sans perte. Rien d'autre n'est modifié.

create table if not exists public.photo_validation (
  case_id    uuid not null references public.case_jour(id) on delete cascade,
  joueur_id  uuid not null references public.joueur(id) on delete cascade,
  validee_at timestamptz not null default now(),
  primary key (case_id, joueur_id)
);

alter table public.photo_validation enable row level security;

create or replace function public._photo_commune(c public.case_jour) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.case_variante v where v.case_id = c.id and v.contenu->>'photo_commune' = 'true')
$$;

create or replace function public._est_test(p_joueur uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select j.test from public.joueur j where j.id = p_joueur), false)
$$;

-- Les joueurs (hors test) qui doivent valider la photo commune.
create or replace function public._valideurs(c public.case_jour) returns setof uuid
language sql stable security definer set search_path = public as $$
  select j.id from public.joueur j
   where j.occasion_id = c.occasion_id and not j.test
     and coalesce(((public._variante(c, j.id)).contenu->>'validation_joueur')::boolean, false)
   order by j.ordre
$$;

-- La photo que voit ce joueur : la sienne, ou la dernière photo commune envoyée (hors test).
create or replace function public._photo_vue(c public.case_jour, p_joueur uuid) returns public.photo_defi
language plpgsql stable security definer set search_path = public as $$
declare f public.photo_defi;
begin
  if public._photo_commune(c) and not public._est_test(p_joueur) then
    select f2.* into f from public.photo_defi f2 join public.joueur j on j.id = f2.joueur_id
     where f2.case_id = c.id and not j.test order by f2.envoyee_at desc limit 1;
  else
    select * into f from public.photo_defi where case_id = c.id and joueur_id = p_joueur;
  end if;
  return f;
end $$;

-- Envoi ou remplacement de la photo. Une nouvelle photo efface les validations déjà données.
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
  if p_image is not null and (p_image !~ '^data:image/(jpeg|png|webp);base64,' or length(p_image) > 2500000) then
    raise exception 'Photo refusée (format ou taille).';
  end if;
  if public._photo_commune(c) and not public._est_test(p_joueur) then
    delete from public.photo_validation pv using public.joueur j
     where pv.case_id = c.id and j.id = pv.joueur_id and not j.test;
  else
    delete from public.photo_validation where case_id = c.id and joueur_id = p_joueur;
  end if;
  if p_image is null then
    delete from public.photo_defi where joueur_id = p_joueur and case_id = c.id;
    return jsonb_build_object('ok', true);
  end if;
  insert into public.photo_defi (joueur_id, case_id, image) values (p_joueur, c.id, p_image)
  on conflict (joueur_id, case_id) do update set image = excluded.image, envoyee_at = now();
  return jsonb_build_object('ok', true, 'envoyee_at', now());
end $$;

-- La photo à regarder dans la case, et où en sont les validations.
create or replace function public.cal_photo_defi_lire(p_slug text, p_joueur uuid, p_numero int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o public.occasion; c public.case_jour; v public.case_variante; f public.photo_defi;
        commune boolean; test boolean; valideurs jsonb;
begin
  o := public._occ(p_slug);
  c := public._case_ouverte(o, p_joueur, p_numero);
  v := public._variante(c, p_joueur);
  f := public._photo_vue(c, p_joueur);
  test := public._est_test(p_joueur);
  commune := public._photo_commune(c) and not test;
  if commune then
    select coalesce(jsonb_agg(jsonb_build_object('prenom', j.prenom,
             'valide', exists (select 1 from public.photo_validation pv where pv.case_id = c.id and pv.joueur_id = j.id))
             order by j.ordre), '[]')
      into valideurs
      from public.joueur j where j.id in (select public._valideurs(c));
  else
    valideurs := '[]';
  end if;
  return jsonb_build_object(
    'image', f.image,
    'envoyee_at', f.envoyee_at,
    'auteur', (select prenom from public.joueur where id = f.joueur_id),
    'par_moi', f.joueur_id = p_joueur,
    'commune', commune,
    'je_valide', coalesce((v.contenu->>'validation_joueur')::boolean, false),
    'j_ai_valide', exists (select 1 from public.photo_validation pv where pv.case_id = c.id and pv.joueur_id = p_joueur),
    'valideurs', valideurs);
end $$;

-- Le joueur valide la photo après l'avoir comparée. Renvoie l'état de la case, comme cal_ouvrir.
create or replace function public.cal_photo_valider(p_slug text, p_joueur uuid, p_numero int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.occasion; c public.case_jour; v public.case_variante; f public.photo_defi; manquants int;
begin
  o := public._occ(p_slug);
  c := public._case_ouverte(o, p_joueur, p_numero);
  v := public._variante(c, p_joueur);
  if c.type_score <> 'defi' or not coalesce((v.contenu->>'validation_joueur')::boolean, false) then
    raise exception 'Ce défi est validé par l''organisatrice.';
  end if;
  f := public._photo_vue(c, p_joueur);
  if f.image is null then raise exception 'Il faut d''abord déposer la photo.'; end if;
  insert into public.photo_validation (case_id, joueur_id) values (c.id, p_joueur) on conflict do nothing;

  if public._photo_commune(c) and not public._est_test(p_joueur) then
    select count(*) into manquants from public._valideurs(c) x(id)
     where not exists (select 1 from public.photo_validation pv where pv.case_id = c.id and pv.joueur_id = x.id);
    if manquants = 0 then
      insert into public.progression (joueur_id, case_id, ouverte_at, resolue_at, points)
      select j.id, c.id, now(), now(), 100 from public.joueur j where j.occasion_id = o.id and not j.test
      on conflict (joueur_id, case_id) do update
        set points = case when progression.resolue_at is null then 100 else progression.points end,
            resolue_at = coalesce(progression.resolue_at, now());
    end if;
  else
    insert into public.progression (joueur_id, case_id, ouverte_at, resolue_at, points)
    values (p_joueur, c.id, now(), now(), 100)
    on conflict (joueur_id, case_id) do update
      set points = case when progression.resolue_at is null then 100 else progression.points end,
          resolue_at = coalesce(progression.resolue_at, now());
  end if;
  return public.cal_ouvrir(p_slug, p_joueur, p_numero);
end $$;

-- Organisatrice : les photos reçues (sans les images), avec les joueurs qui ont validé la photo de la case.
create or replace function public.adm_photos_defi(p_slug text, p_pin text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare o public.occasion;
begin
  o := public._occ_admin(p_slug, p_pin);
  return (select coalesce(jsonb_agg(jsonb_build_object('joueur_id', f.joueur_id, 'numero', c.numero, 'envoyee_at', f.envoyee_at,
                                    'validations', (select coalesce(jsonb_agg(pv.joueur_id), '[]') from public.photo_validation pv where pv.case_id = c.id))
                                    order by f.envoyee_at desc), '[]')
            from public.photo_defi f join public.case_jour c on c.id = f.case_id
           where c.occasion_id = o.id);
end $$;

revoke all on function public._photo_commune(public.case_jour) from public, anon, authenticated;
revoke all on function public._est_test(uuid) from public, anon, authenticated;
revoke all on function public._valideurs(public.case_jour) from public, anon, authenticated;
revoke all on function public._photo_vue(public.case_jour, uuid) from public, anon, authenticated;
revoke all on function public.cal_photo_valider(text, uuid, int) from public;
grant execute on function public.cal_photo_valider(text, uuid, int) to anon, authenticated;
