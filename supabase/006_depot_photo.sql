-- Qui dépose la photo d'un défi (après 005_validation_photo.sql).
-- contenu.depot_photo = false sur une variante : ce joueur ne dépose pas de photo, il compare et valide
-- celle d'un autre (photo commune). Absent : le joueur peut déposer. Un joueur d'essai peut toujours déposer.
-- Rejouable sans perte. Rien d'autre n'est modifié.

create or replace function public._peut_deposer(c public.case_jour, p_joueur uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public._est_test(p_joueur)
      or coalesce(((public._variante(c, p_joueur)).contenu->>'depot_photo')::boolean, true)
$$;

-- Les joueurs (hors test) qui déposent la photo commune.
create or replace function public._deposeurs(c public.case_jour) returns setof uuid
language sql stable security definer set search_path = public as $$
  select j.id from public.joueur j
   where j.occasion_id = c.occasion_id and not j.test
     and coalesce(((public._variante(c, j.id)).contenu->>'depot_photo')::boolean, true)
   order by j.ordre
$$;

-- Envoi ou remplacement de la photo. Une nouvelle photo efface les validations déjà données.
create or replace function public.cal_photo_defi(p_slug text, p_joueur uuid, p_numero int, p_image text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.occasion; c public.case_jour; qui text;
begin
  o := public._occ(p_slug);
  c := public._case_ouverte(o, p_joueur, p_numero);
  if c.type_score <> 'defi' then raise exception 'Cette case n''attend pas de photo.'; end if;
  if not public._peut_deposer(c, p_joueur) then
    select string_agg(j.prenom, ' ou ' order by j.ordre) into qui from public.joueur j where j.id in (select public._deposeurs(c));
    raise exception '%', coalesce('C''est ' || qui || ' qui dépose la photo.', 'La photo est déposée par un autre joueur.');
  end if;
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

-- La photo à regarder dans la case, qui la dépose, et où en sont les validations.
create or replace function public.cal_photo_defi_lire(p_slug text, p_joueur uuid, p_numero int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o public.occasion; c public.case_jour; v public.case_variante; f public.photo_defi;
        commune boolean; test boolean; valideurs jsonb; deposeurs jsonb;
begin
  o := public._occ(p_slug);
  c := public._case_ouverte(o, p_joueur, p_numero);
  v := public._variante(c, p_joueur);
  f := public._photo_vue(c, p_joueur);
  test := public._est_test(p_joueur);
  commune := public._photo_commune(c) and not test;
  valideurs := '[]'; deposeurs := '[]';
  if commune then
    select coalesce(jsonb_agg(jsonb_build_object('prenom', j.prenom,
             'valide', exists (select 1 from public.photo_validation pv where pv.case_id = c.id and pv.joueur_id = j.id))
             order by j.ordre), '[]')
      into valideurs
      from public.joueur j where j.id in (select public._valideurs(c));
    select coalesce(jsonb_agg(j.prenom order by j.ordre), '[]') into deposeurs
      from public.joueur j where j.id in (select public._deposeurs(c));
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

revoke all on function public._peut_deposer(public.case_jour, uuid) from public, anon, authenticated;
revoke all on function public._deposeurs(public.case_jour) from public, anon, authenticated;
