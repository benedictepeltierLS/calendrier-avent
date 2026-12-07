-- Défis photo en mode test (après 006_depot_photo.sql) : les joueurs d'essai suivent les mêmes rôles
-- que les vrais joueurs. Une photo commune est partagée entre joueurs d'essai (« Tester en Junior » dépose,
-- « Tester en Expert » compare et valide), sans jamais se mêler à celle des vrais joueurs.
-- Rejouable sans perte. Rien d'autre n'est modifié.

create or replace function public._valideurs(c public.case_jour, p_test boolean) returns setof uuid
language sql stable security definer set search_path = public as $$
  select j.id from public.joueur j
   where j.occasion_id = c.occasion_id and j.test = p_test
     and coalesce(((public._variante(c, j.id)).contenu->>'validation_joueur')::boolean, false)
   order by j.ordre
$$;

create or replace function public._deposeurs(c public.case_jour, p_test boolean) returns setof uuid
language sql stable security definer set search_path = public as $$
  select j.id from public.joueur j
   where j.occasion_id = c.occasion_id and j.test = p_test
     and coalesce(((public._variante(c, j.id)).contenu->>'depot_photo')::boolean, true)
   order by j.ordre
$$;

create or replace function public._peut_deposer(c public.case_jour, p_joueur uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(((public._variante(c, p_joueur)).contenu->>'depot_photo')::boolean, true)
$$;

-- La photo que voit ce joueur : la sienne, ou la dernière photo commune déposée dans son groupe (vrais joueurs ou essai).
create or replace function public._photo_vue(c public.case_jour, p_joueur uuid) returns public.photo_defi
language plpgsql stable security definer set search_path = public as $$
declare f public.photo_defi; t boolean := public._est_test(p_joueur);
begin
  if public._photo_commune(c) then
    select f2.* into f from public.photo_defi f2 join public.joueur j on j.id = f2.joueur_id
     where f2.case_id = c.id and j.test = t order by f2.envoyee_at desc limit 1;
  else
    select * into f from public.photo_defi where case_id = c.id and joueur_id = p_joueur;
  end if;
  return f;
end $$;

create or replace function public.cal_photo_defi(p_slug text, p_joueur uuid, p_numero int, p_image text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.occasion; c public.case_jour; qui text; t boolean;
begin
  o := public._occ(p_slug);
  c := public._case_ouverte(o, p_joueur, p_numero);
  t := public._est_test(p_joueur);
  if c.type_score <> 'defi' then raise exception 'Cette case n''attend pas de photo.'; end if;
  if not public._peut_deposer(c, p_joueur) then
    select string_agg(j.prenom, ' ou ' order by j.ordre) into qui from public.joueur j where j.id in (select public._deposeurs(c, t));
    raise exception '%', coalesce('C''est ' || qui || ' qui dépose la photo.', 'La photo est déposée par un autre joueur.');
  end if;
  if exists (select 1 from public.progression where joueur_id = p_joueur and case_id = c.id and resolue_at is not null) then
    raise exception 'Ton défi est déjà validé.';
  end if;
  if p_image is not null and (p_image !~ '^data:image/(jpeg|png|webp);base64,' or length(p_image) > 2500000) then
    raise exception 'Photo refusée (format ou taille).';
  end if;
  if public._photo_commune(c) then
    delete from public.photo_validation pv using public.joueur j
     where pv.case_id = c.id and j.id = pv.joueur_id and j.test = t;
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

create or replace function public.cal_photo_defi_lire(p_slug text, p_joueur uuid, p_numero int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o public.occasion; c public.case_jour; v public.case_variante; f public.photo_defi;
        commune boolean; t boolean; valideurs jsonb := '[]'; deposeurs jsonb := '[]';
begin
  o := public._occ(p_slug);
  c := public._case_ouverte(o, p_joueur, p_numero);
  v := public._variante(c, p_joueur);
  f := public._photo_vue(c, p_joueur);
  t := public._est_test(p_joueur);
  commune := public._photo_commune(c);
  if commune then
    select coalesce(jsonb_agg(jsonb_build_object('prenom', j.prenom,
             'valide', exists (select 1 from public.photo_validation pv where pv.case_id = c.id and pv.joueur_id = j.id))
             order by j.ordre), '[]')
      into valideurs
      from public.joueur j where j.id in (select public._valideurs(c, t));
    select coalesce(jsonb_agg(j.prenom order by j.ordre), '[]') into deposeurs
      from public.joueur j where j.id in (select public._deposeurs(c, t));
  end if;
  return jsonb_build_object(
    'image', f.image,
    'envoyee_at', f.envoyee_at,
    'auteur', (select prenom from public.joueur where id = f.joueur_id),
    'par_moi', f.joueur_id = p_joueur,
    'commune', commune,
    'je_depose', public._peut_deposer(c, p_joueur),
    'deposeurs', deposeurs,
    'je_valide', coalesce((v.contenu->>'validation_joueur')::boolean, false),
    'j_ai_valide', exists (select 1 from public.photo_validation pv where pv.case_id = c.id and pv.joueur_id = p_joueur),
    'valideurs', valideurs);
end $$;

create or replace function public.cal_photo_valider(p_slug text, p_joueur uuid, p_numero int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.occasion; c public.case_jour; v public.case_variante; f public.photo_defi; manquants int; t boolean;
begin
  o := public._occ(p_slug);
  c := public._case_ouverte(o, p_joueur, p_numero);
  v := public._variante(c, p_joueur);
  t := public._est_test(p_joueur);
  if c.type_score <> 'defi' or not coalesce((v.contenu->>'validation_joueur')::boolean, false) then
    raise exception 'Ce défi est validé par l''organisatrice.';
  end if;
  f := public._photo_vue(c, p_joueur);
  if f.image is null then raise exception 'Il faut d''abord déposer la photo.'; end if;
  insert into public.photo_validation (case_id, joueur_id) values (c.id, p_joueur) on conflict do nothing;

  if public._photo_commune(c) then
    select count(*) into manquants from public._valideurs(c, t) x(id)
     where not exists (select 1 from public.photo_validation pv where pv.case_id = c.id and pv.joueur_id = x.id);
    if manquants = 0 then
      insert into public.progression (joueur_id, case_id, ouverte_at, resolue_at, points)
      select j.id, c.id, now(), now(), 100 from public.joueur j where j.occasion_id = o.id and j.test = t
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

-- Rejouer en mode test efface aussi les photos et les validations du joueur d'essai.
create or replace function public.cal_rejouer(p_slug text, p_joueur uuid, p_numero int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.occasion;
begin
  o := public._occ(p_slug);
  if not exists (select 1 from public.joueur j where j.id = p_joueur and j.occasion_id = o.id and j.test) then
    raise exception 'réservé au mode test';
  end if;
  delete from public.progression p using public.case_jour c
   where p.case_id = c.id and c.occasion_id = o.id and p.joueur_id = p_joueur
     and (p_numero is null or c.numero = p_numero);
  delete from public.photo_validation pv using public.case_jour c
   where pv.case_id = c.id and c.occasion_id = o.id and pv.joueur_id = p_joueur
     and (p_numero is null or c.numero = p_numero);
  delete from public.photo_defi f using public.case_jour c
   where f.case_id = c.id and c.occasion_id = o.id and f.joueur_id = p_joueur
     and (p_numero is null or c.numero = p_numero);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public._valideurs(public.case_jour, boolean) from public, anon, authenticated;
revoke all on function public._deposeurs(public.case_jour, boolean) from public, anon, authenticated;
