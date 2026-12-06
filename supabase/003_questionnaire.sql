-- Questionnaire de création d'un calendrier (page questionnaire/?q=CODE).
-- Une personne qui commande un calendrier remplit ses réponses et dépose ses photos ;
-- tout reste dans la base, lu ensuite pour générer le calendrier.
-- Même principe que 001 : tables fermées (RLS sans règle), accès par fonctions qui vérifient le code.
-- Rejouable sans perte. Rien d'autre n'est modifié.

create table if not exists public.questionnaire (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  libelle    text,
  modele     text not null default 'amoureux',
  reponses   jsonb not null default '{}'::jsonb,
  statut     text not null default 'brouillon',  -- brouillon, envoye, verrouille
  cree_le    timestamptz not null default now(),
  maj_le     timestamptz not null default now(),
  envoye_le  timestamptz
);

create table if not exists public.questionnaire_photo (
  questionnaire_id uuid not null references public.questionnaire(id) on delete cascade,
  cle              text not null,
  donnees          text not null,
  maj_le           timestamptz not null default now(),
  primary key (questionnaire_id, cle)
);

alter table public.questionnaire       enable row level security;
alter table public.questionnaire_photo enable row level security;

create or replace function public._questionnaire(p_code text, p_ecrire boolean) returns public.questionnaire
language plpgsql stable security definer set search_path = public as $$
declare q public.questionnaire;
begin
  select * into q from public.questionnaire where code = p_code;
  if not found then raise exception 'Ce lien de questionnaire n''existe pas.'; end if;
  if p_ecrire and q.statut = 'verrouille' then
    raise exception 'Le questionnaire est clos : le calendrier est en préparation.';
  end if;
  return q;
end $$;

create or replace function public.q_lire(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q public.questionnaire;
begin
  q := public._questionnaire(p_code, false);
  return jsonb_build_object('libelle', q.libelle, 'modele', q.modele, 'statut', q.statut,
    'reponses', q.reponses, 'envoye_le', q.envoye_le,
    'photos', coalesce((select jsonb_agg(cle order by cle) from public.questionnaire_photo where questionnaire_id = q.id), '[]'::jsonb));
end $$;

create or replace function public.q_enregistrer(p_code text, p_reponses jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q public.questionnaire;
begin
  q := public._questionnaire(p_code, true);
  if jsonb_typeof(p_reponses) <> 'object' or length(p_reponses::text) > 300000 then
    raise exception 'Réponses trop longues.';
  end if;
  update public.questionnaire set reponses = p_reponses, maj_le = now() where id = q.id;
  return jsonb_build_object('ok', true, 'maj_le', now());
end $$;

-- p_donnees : image en data URL (compressée par la page). null = supprimer la photo.
create or replace function public.q_photo(p_code text, p_cle text, p_donnees text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q public.questionnaire;
begin
  q := public._questionnaire(p_code, true);
  if p_cle !~ '^[a-z0-9_-]{1,40}$' then raise exception 'Nom de photo invalide.'; end if;
  if p_donnees is null then
    delete from public.questionnaire_photo where questionnaire_id = q.id and cle = p_cle;
    return jsonb_build_object('ok', true);
  end if;
  if p_donnees !~ '^data:image/(jpeg|png|webp);base64,' or length(p_donnees) > 2000000 then
    raise exception 'Photo refusée (format ou taille).';
  end if;
  if (select count(*) from public.questionnaire_photo where questionnaire_id = q.id and cle <> p_cle) >= 80 then
    raise exception 'Trop de photos.';
  end if;
  insert into public.questionnaire_photo (questionnaire_id, cle, donnees) values (q.id, p_cle, p_donnees)
  on conflict (questionnaire_id, cle) do update set donnees = excluded.donnees, maj_le = now();
  update public.questionnaire set maj_le = now() where id = q.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.q_photo_lire(p_code text, p_cle text) returns text
language plpgsql stable security definer set search_path = public as $$
declare q public.questionnaire;
begin
  q := public._questionnaire(p_code, false);
  return (select donnees from public.questionnaire_photo where questionnaire_id = q.id and cle = p_cle);
end $$;

create or replace function public.q_envoyer(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q public.questionnaire;
begin
  q := public._questionnaire(p_code, true);
  update public.questionnaire set statut = 'envoye', envoye_le = now(), maj_le = now() where id = q.id;
  return jsonb_build_object('ok', true, 'envoye_le', now());
end $$;

revoke all on function public._questionnaire(text, boolean) from public, anon, authenticated;
grant execute on function public.q_lire(text), public.q_enregistrer(text, jsonb), public.q_photo(text, text, text),
  public.q_photo_lire(text, text), public.q_envoyer(text) to anon, authenticated;
