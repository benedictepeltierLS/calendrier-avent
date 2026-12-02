-- Les Mystères de l'Avent, version 2 : un jeu par jour, des points, deux niveaux.
-- Principe anti-triche : aucune table n'est lisible directement depuis le navigateur.
-- Tout passe par des fonctions SECURITY DEFINER qui vérifient la date et l'heure du serveur,
-- et les solutions ne quittent jamais la base.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists unaccent with schema extensions;

-- ---------------------------------------------------------------- tables

create table if not exists public.occasion (
  id                 uuid primary key default gen_random_uuid(),
  slug               text unique not null,
  type               text not null default 'avent',       -- avent, voyage, anniversaire, autre
  titre              text not null,
  date_debut         date not null,
  nb_cases           int  not null default 24,
  heure_ouverture    time not null default '07:00',
  fuseau             text not null default 'Europe/Paris',
  theme              text not null default 'nuit-hiver',
  message_final      text,
  paliers            jsonb not null default '[]'::jsonb,  -- [{"points": 1500, "nom": "Cadeau"}, …]
  classement_visible boolean not null default true,
  prix_flocon        int  not null default 50,
  pin_hash           text not null,
  created_at         timestamptz not null default now()
);

create table if not exists public.joueur (
  id          uuid primary key default gen_random_uuid(),
  occasion_id uuid not null references public.occasion on delete cascade,
  prenom      text not null,
  ordre       int  not null default 0,
  niveau      text not null default 'expert'              -- junior ou expert
);
-- Joueuse d'essai de l'organisatrice : toutes les cases ouvertes, invisible des autres, hors classement.
alter table public.joueur add column if not exists test boolean not null default false;
-- Joueur arrivé en cours de route : pas de pénalité de retard pour les cases qu'il rattrape.
alter table public.joueur add column if not exists sans_retard boolean not null default false;

-- Une case = un jour. Son contenu dépend du niveau de la joueuse (table case_variante).
create table if not exists public.case_jour (
  id           uuid primary key default gen_random_uuid(),
  occasion_id  uuid not null references public.occasion on delete cascade,
  numero       int  not null,
  position     int  not null,
  titre        text not null default '',
  famille      text,                                 -- mots, logique, quiz… (affichage)
  type_score   text not null default 'enigme',       -- enigme, liste, essais, score, quiz, defi
  lettre       text,                                 -- le flocon gagné en terminant le jeu
  bonus_equipe int  not null default 0,              -- points en plus si toutes les joueuses terminent
  preparation  text,                                 -- note pour l'organisatrice
  a_completer  boolean not null default false,
  unique (occasion_id, numero)
);

create table if not exists public.case_variante (
  id        uuid primary key default gen_random_uuid(),
  case_id   uuid not null references public.case_jour on delete cascade,
  niveau    text not null,                           -- junior, expert
  mecanique text not null default 'texte',
  contenu   jsonb not null default '{}'::jsonb,      -- ce que voit la joueuse
  reponses  text[] not null default '{}',            -- réponse finale (énigme) ou mot / code (essais)
  items     jsonb not null default '[]'::jsonb,      -- réponses élément par élément : [["renne"], …]
  etapes    jsonb not null default '[]'::jsonb,      -- cadenas intermédiaires : [{"code": "…", "message": "…"}]
  indices   text[] not null default '{}',
  bareme    jsonb not null default '{}'::jsonb,      -- calcul des points des jeux à score
  unique (case_id, niveau)
);

create table if not exists public.progression (
  joueur_id        uuid not null references public.joueur on delete cascade,
  case_id          uuid not null references public.case_jour on delete cascade,
  ouverte_at       timestamptz,
  resolue_at       timestamptz,                      -- jeu terminé : points et flocon acquis
  etape            int  not null default 0,
  items_ok         int[] not null default '{}',
  indices_utilises int  not null default 0,
  erreurs          int  not null default 0,
  derniere_erreur  timestamptz,
  essais           jsonb not null default '[]'::jsonb,
  tentatives       int  not null default 0,
  meilleur         numeric,
  points           int  not null default 0,
  flocon_achete    boolean not null default false,
  primary key (joueur_id, case_id)
);

alter table public.occasion      enable row level security;
alter table public.joueur        enable row level security;
alter table public.case_jour     enable row level security;
alter table public.case_variante enable row level security;
alter table public.progression   enable row level security;
-- Aucune policy : l'accès direct est refusé à anon et authenticated.

-- Image cachée derrière les portes : chaque case terminée en dévoile un morceau.
alter table public.occasion add column if not exists image_fond text;

-- Bon cadeau : le message final peut annoncer un montant en euros calculé sur les points de chaque joueuse.
alter table public.occasion add column if not exists euros_max int;        -- montant maximum du bon (null = pas de bon)
alter table public.occasion add column if not exists points_pour_max int;  -- points qui donnent ce maximum (null = score parfait)

-- Cadeaux surprise : l'organisatrice les déclenche quand elle veut, pour une personne ou pour tout le monde.
create table if not exists public.surprise (
  id          uuid primary key default gen_random_uuid(),
  occasion_id uuid not null references public.occasion on delete cascade,
  joueur_id   uuid references public.joueur on delete cascade,   -- null : pour tout le monde
  message     text not null,
  image       text,
  a_partir_de timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create table if not exists public.surprise_vue (
  surprise_id uuid not null references public.surprise on delete cascade,
  joueur_id   uuid not null references public.joueur on delete cascade,
  vue_at      timestamptz not null default now(),
  primary key (surprise_id, joueur_id)
);
alter table public.surprise     enable row level security;
alter table public.surprise_vue enable row level security;

-- ---------------------------------------------------------------- utilitaires

create or replace function public._norm(t text) returns text
language sql stable set search_path = public, extensions as $$
  select upper(regexp_replace(extensions.unaccent(coalesce(t, '')), '[^A-Za-z0-9]', '', 'g'))
$$;

create or replace function public._ouverture(o public.occasion, numero int) returns timestamptz
language sql stable as $$
  select (((o.date_debut + (numero - 1)) + o.heure_ouverture)::timestamp) at time zone o.fuseau
$$;

-- Vrai si le jeu est terminé un autre jour que le sien (rattrapage).
create or replace function public._retard(o public.occasion, numero int, t timestamptz) returns boolean
language sql stable as $$
  select (t at time zone o.fuseau)::date > o.date_debut + (numero - 1)
$$;

create or replace function public._retard(o public.occasion, numero int, t timestamptz, p_joueur uuid) returns boolean
language sql stable as $$
  select public._retard(o, numero, t)
     and not coalesce((select j.sans_retard from public.joueur j where j.id = p_joueur), false)
$$;

-- Comparaison façon « mot gelé » : 2 = bien placée, 1 = présente ailleurs, 0 = absente.
create or replace function public._retour(s text, e text) returns int[]
language plpgsql immutable as $$
declare n int := length(s); r int[] := array_fill(0, array[length(s)]); reste text[] := '{}'; i int; k int;
begin
  for i in 1..n loop
    if substr(e, i, 1) = substr(s, i, 1) then r[i] := 2; else reste := reste || substr(s, i, 1); end if;
  end loop;
  for i in 1..n loop
    if r[i] = 0 then
      k := array_position(reste, substr(e, i, 1));
      if k is not null then r[i] := 1; reste := reste[1:k-1] || reste[k+1:]; end if;
    end if;
  end loop;
  return r;
end $$;

create or replace function public._occ(p_slug text) returns public.occasion
language plpgsql stable security definer set search_path = public as $$
declare o public.occasion;
begin
  select * into o from public.occasion where slug = p_slug;
  if not found then raise exception 'calendrier introuvable'; end if;
  return o;
end $$;

create or replace function public._occ_admin(p_slug text, p_pin text) returns public.occasion
language plpgsql stable security definer set search_path = public, extensions as $$
declare o public.occasion;
begin
  o := public._occ(p_slug);
  if o.pin_hash <> extensions.crypt(coalesce(p_pin, ''), o.pin_hash) then
    raise exception 'code PIN incorrect';
  end if;
  return o;
end $$;

-- La joueuse doit appartenir à l'occasion, et la date d'ouverture doit être passée.
create or replace function public._case_ouverte(o public.occasion, p_joueur uuid, p_numero int)
returns public.case_jour
language plpgsql stable security definer set search_path = public as $$
declare c public.case_jour;
begin
  if not exists (select 1 from public.joueur j where j.id = p_joueur and j.occasion_id = o.id) then
    raise exception 'joueur inconnu';
  end if;
  select * into c from public.case_jour where occasion_id = o.id and numero = p_numero;
  if not found then raise exception 'case inconnue'; end if;
  if now() < public._ouverture(o, p_numero)
     and not coalesce((select j.test from public.joueur j where j.id = p_joueur), false) then
    raise exception 'pas encore';
  end if;
  return c;
end $$;

-- La version du jeu qui correspond au niveau de la joueuse (sinon Expert, sinon la première).
create or replace function public._variante(c public.case_jour, p_joueur uuid) returns public.case_variante
language plpgsql stable security definer set search_path = public as $$
declare v public.case_variante; niv text;
begin
  select niveau into niv from public.joueur where id = p_joueur;
  select * into v from public.case_variante
   where case_id = c.id
   order by (niveau = niv) desc, (niveau = 'expert') desc, niveau
   limit 1;
  if not found then raise exception 'ce jeu n''est pas encore prêt'; end if;
  return v;
end $$;

-- Points d'une énigme ou d'une liste au moment où elle est terminée.
create or replace function public._points_reflexion(o public.occasion, c public.case_jour, v public.case_variante,
                                                    p public.progression, t timestamptz) returns int
language sql stable as $$
  select greatest(
    case when c.type_score = 'liste' then 20 else 40 end,
    (case when c.type_score = 'liste'
          then round(100.0 * coalesce(array_length(p.items_ok, 1), 0) / greatest(jsonb_array_length(v.items), 1))
          else 100 end)::int
    - 15 * p.indices_utilises
    - case when public._retard(o, c.numero, t, p.joueur_id) then 20 else 0 end)
$$;

create or replace function public._total(o public.occasion, p_joueur uuid) returns int
language sql stable security definer set search_path = public as $$
  select (coalesce(sum(p.points), 0)
          - o.prix_flocon * count(*) filter (where p.flocon_achete)
          + coalesce(sum(c.bonus_equipe) filter (
              where c.bonus_equipe > 0 and p.resolue_at is not null
                and (select count(*) from public.progression p2 join public.joueur j2 on j2.id = p2.joueur_id
                      where p2.case_id = c.id and p2.resolue_at is not null and not j2.test)
                    >= (select count(*) from public.joueur j where j.occasion_id = o.id and not j.test)), 0))::int
  from public.progression p
  join public.case_jour c on c.id = p.case_id
  where p.joueur_id = p_joueur and c.occasion_id = o.id
$$;

-- Message final de la joueuse : {prenom}, {points} et {euros} sont remplacés.
-- Euros = montant maximum × points ÷ points pour le maximum, arrondi à l'euro, sans dépasser le maximum.
create or replace function public._message_final(o public.occasion, p_joueur uuid) returns text
language sql stable security definer set search_path = public as $$
  with t as (
    select greatest(public._total(o, p_joueur), 0) as total,
           coalesce(o.points_pour_max,
                    100 * o.nb_cases + (select coalesce(sum(cb.bonus_equipe), 0) from public.case_jour cb where cb.occasion_id = o.id)) as pmax)
  select replace(replace(replace(o.message_final,
           '{prenom}', coalesce((select j.prenom from public.joueur j where j.id = p_joueur), '')),
           '{points}', regexp_replace(t.total::text, '(\d)(?=(\d{3})+$)', '\1 ', 'g')),
           '{euros}', coalesce(least(o.euros_max, round(o.euros_max * t.total::numeric / nullif(t.pmax, 0)))::int::text || ' €', '{euros}'))
  from t
$$;

create or replace function public._etat_case(o public.occasion, c public.case_jour, v public.case_variante,
                                             p public.progression, p_joueur uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cont jsonb := v.contenu; n int; ordre int; fini boolean := p.resolue_at is not null;
begin
  -- Jeu d'équipe : chacune ne reçoit que sa part de l'énigme.
  if cont ? 'parties' and jsonb_typeof(cont->'parties') = 'array' and jsonb_array_length(cont->'parties') > 0 then
    select j.ordre into ordre from public.joueur j where j.id = p_joueur;
    n := jsonb_array_length(cont->'parties');
    cont := (cont - 'parties') || jsonb_build_object('partie', cont->'parties'->(coalesce(ordre, 0) % n));
  end if;
  -- Une récompense cachée (texte ou photo) n'est envoyée qu'une fois le jeu terminé.
  if not fini then
    cont := cont - 'recompense' - 'recompense_images';
  end if;
  return jsonb_build_object(
    'numero', c.numero,
    'titre', c.titre,
    'famille', c.famille,
    'type_score', c.type_score,
    'niveau', v.niveau,
    'mecanique', v.mecanique,
    'contenu', cont,
    'nb_indices', coalesce(array_length(v.indices, 1), 0),
    'indices', to_jsonb(v.indices[1:coalesce(p.indices_utilises, 0)]),
    'nb_etapes', jsonb_array_length(v.etapes),
    'etape', coalesce(p.etape, 0),
    'messages_etapes', (select coalesce(jsonb_agg(e->'message' order by k), '[]'::jsonb)
                          from jsonb_array_elements(v.etapes) with ordinality as x(e, k)
                         where k <= coalesce(p.etape, 0)),
    'nb_items', jsonb_array_length(v.items),
    'items_ok', to_jsonb(coalesce(p.items_ok, '{}')),
    'essais', coalesce(p.essais, '[]'::jsonb),
    'tentatives', coalesce(p.tentatives, 0),
    'tentatives_max', coalesce((v.bareme->>'tentatives')::int, case when c.type_score = 'quiz' then 1 else 3 end),
    'meilleur', p.meilleur,
    'resolue', fini,
    'points', coalesce(p.points, 0),
    'lettre', case when fini or p.flocon_achete then c.lettre end,
    -- Mots croisés (et listes) : les réponses déjà trouvées, pour les réafficher sur n'importe quel téléphone.
    'trouves', case when c.type_score = 'liste' and coalesce(array_length(p.items_ok, 1), 0) > 0 then
                 (select jsonb_object_agg(k::text, v.items->k->>0) from unnest(p.items_ok) k) end,
    -- Grande finale : les flocons de la joueuse (lettre, ou null s'il manque).
    'flocons', case when v.mecanique = 'finale' then
                 (select coalesce(jsonb_agg(jsonb_build_object('numero', c2.numero,
                          'lettre', case when p2.resolue_at is not null or p2.flocon_achete then c2.lettre end) order by c2.numero), '[]'::jsonb)
                    from public.case_jour c2
                    left join public.progression p2 on p2.case_id = c2.id and p2.joueur_id = p_joueur
                   where c2.occasion_id = o.id and c2.lettre is not null and c2.numero <> c.numero) end,
    'prix_flocon', o.prix_flocon,
    'solution', case when fini and c.type_score in ('essais', 'liste') then
                  case when c.type_score = 'essais' then to_jsonb(v.reponses[1])
                       else (select jsonb_agg(x->0) from jsonb_array_elements(v.items) x) end end,
    'derniere', c.numero = o.nb_cases,
    'message_final', case when fini and c.numero = o.nb_cases then public._message_final(o, p_joueur) end
  );
end $$;

-- Ouvre la case si besoin et renvoie (case, variante, progression) verrouillée pour mise à jour.
create or replace function public._prendre(p_slug text, p_joueur uuid, p_numero int,
  out o public.occasion, out c public.case_jour, out v public.case_variante, out p public.progression)
language plpgsql security definer set search_path = public as $$
begin
  o := public._occ(p_slug);
  c := public._case_ouverte(o, p_joueur, p_numero);
  v := public._variante(c, p_joueur);
  insert into public.progression (joueur_id, case_id, ouverte_at) values (p_joueur, c.id, now())
  on conflict (joueur_id, case_id) do nothing;
  select * into p from public.progression where joueur_id = p_joueur and case_id = c.id for update;
end $$;

-- ---------------------------------------------------------------- côté joueuse

create or replace function public.cal_etat(p_slug text, p_joueur uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o public.occasion; moi public.joueur;
begin
  o := public._occ(p_slug);
  select * into moi from public.joueur where id = p_joueur and occasion_id = o.id;
  return jsonb_build_object(
    'titre', o.titre,
    'type', o.type,
    'theme', o.theme,
    'nb_cases', o.nb_cases,
    'flocons', exists (select 1 from public.case_jour cf where cf.occasion_id = o.id and cf.lettre is not null),
    'maintenant', now(),
    'paliers', o.paliers,
    'prix_flocon', o.prix_flocon,
    'fond', case when o.image_fond is null then null else md5(o.image_fond) end,
    'surprise', (select jsonb_build_object('id', s.id, 'message', s.message, 'image', s.image)
                   from public.surprise s
                  where s.occasion_id = o.id and moi.id is not null
                    and (s.joueur_id = moi.id or (s.joueur_id is null and not moi.test))
                    and s.a_partir_de <= now()
                    and not exists (select 1 from public.surprise_vue sv where sv.surprise_id = s.id and sv.joueur_id = moi.id)
                  order by s.a_partir_de limit 1),
    'joueurs', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'prenom', j.prenom) order by j.ordre), '[]')
                from public.joueur j where j.occasion_id = o.id and not j.test),
    'moi', case when moi.id is null then null
                else jsonb_build_object('id', moi.id, 'prenom', moi.prenom, 'niveau', moi.niveau, 'test', moi.test,
                                        'total', public._total(o, moi.id)) end,
    'classement', case when o.classement_visible then
                    (select coalesce(jsonb_agg(jsonb_build_object('prenom', j.prenom, 'total', public._total(o, j.id))
                                               order by public._total(o, j.id) desc, j.ordre), '[]')
                       from public.joueur j where j.occasion_id = o.id and not j.test) end,
    'cases', (select coalesce(jsonb_agg(jsonb_build_object(
                  'numero', c.numero,
                  'position', c.position,
                  'ouverture', public._ouverture(o, c.numero),
                  'disponible', now() >= public._ouverture(o, c.numero) or coalesce(moi.test, false),
                  'ouverte', p.ouverte_at is not null,
                  'resolue', p.resolue_at is not null,
                  'points', coalesce(p.points, 0),
                  'lettre', case when p.resolue_at is not null or p.flocon_achete then c.lettre end
                ) order by c.position), '[]')
              from public.case_jour c
              left join public.progression p on p.case_id = c.id and p.joueur_id = moi.id
              where c.occasion_id = o.id)
  );
end $$;

create or replace function public.cal_ouvrir(p_slug text, p_joueur uuid, p_numero int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  r := public._prendre(p_slug, p_joueur, p_numero);
  return public._etat_case(r.o, r.c, r.v, r.p, p_joueur);
end $$;

-- Énigme (avec cadenas intermédiaires éventuels) ou un élément d'une liste (p_item, à partir de 0).
create or replace function public.cal_repondre(p_slug text, p_joueur uuid, p_numero int, p_reponse text, p_item int default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr record; o public.occasion; c public.case_jour; v public.case_variante; p public.progression;
        r text; attente int; bon boolean := false;
begin
  pr := public._prendre(p_slug, p_joueur, p_numero); o := pr.o; c := pr.c; v := pr.v; p := pr.p;
  if p.resolue_at is not null then return public._etat_case(o, c, v, p, p_joueur) || '{"ok": true}'; end if;
  if c.type_score not in ('enigme', 'liste') then raise exception 'ce jeu ne se joue pas comme ça'; end if;

  -- Après 5 erreurs d'affilée, une pause d'une minute (contre les réponses au hasard).
  if p.erreurs >= 5 and p.derniere_erreur > now() - interval '1 minute' then
    attente := ceil(extract(epoch from (p.derniere_erreur + interval '1 minute' - now())));
    return jsonb_build_object('ok', false, 'attente', attente);
  end if;

  r := public._norm(p_reponse);
  if r = '' then return jsonb_build_object('ok', false); end if;

  if c.type_score = 'enigme' and p.etape < jsonb_array_length(v.etapes) then
    if r = public._norm(v.etapes->p.etape->>'code')
       or exists (select 1 from jsonb_array_elements_text(coalesce(v.etapes->p.etape->'codes', '[]'::jsonb)) a where public._norm(a) = r) then
      update public.progression set etape = etape + 1, erreurs = 0
       where joueur_id = p_joueur and case_id = c.id returning * into p;
      return public._etat_case(o, c, v, p, p_joueur) || '{"ok": true, "etape_ok": true}';
    end if;
  elsif c.type_score = 'enigme' then
    if exists (select 1 from unnest(v.reponses) a where public._norm(a) = r) then
      update public.progression set resolue_at = now(), erreurs = 0
       where joueur_id = p_joueur and case_id = c.id returning * into p;
      update public.progression set points = public._points_reflexion(o, c, v, p, now())
       where joueur_id = p_joueur and case_id = c.id returning * into p;
      return public._etat_case(o, c, v, p, p_joueur) || '{"ok": true}';
    end if;
  else
    if p_item is null or p_item < 0 or p_item >= jsonb_array_length(v.items) then raise exception 'élément inconnu'; end if;
    if p_item = any (p.items_ok) then return public._etat_case(o, c, v, p, p_joueur) || '{"ok": true}'; end if;
    select exists (select 1 from jsonb_array_elements_text(v.items->p_item) a where public._norm(a) = r) into bon;
    if bon then
      update public.progression set items_ok = items_ok || p_item, erreurs = 0
       where joueur_id = p_joueur and case_id = c.id returning * into p;
      if array_length(p.items_ok, 1) >= jsonb_array_length(v.items) then
        update public.progression set resolue_at = now() where joueur_id = p_joueur and case_id = c.id returning * into p;
        update public.progression set points = public._points_reflexion(o, c, v, p, now())
         where joueur_id = p_joueur and case_id = c.id returning * into p;
      end if;
      return public._etat_case(o, c, v, p, p_joueur) || '{"ok": true}';
    end if;
  end if;

  update public.progression set erreurs = erreurs + 1, derniere_erreur = now()
   where joueur_id = p_joueur and case_id = c.id;
  return jsonb_build_object('ok', false);
end $$;

-- Arrêter une liste en gardant les points des éléments trouvés.
create or replace function public.cal_terminer(p_slug text, p_joueur uuid, p_numero int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr record; o public.occasion; c public.case_jour; v public.case_variante; p public.progression;
begin
  pr := public._prendre(p_slug, p_joueur, p_numero); o := pr.o; c := pr.c; v := pr.v; p := pr.p;
  if c.type_score <> 'liste' then raise exception 'ce jeu ne se termine pas comme ça'; end if;
  if p.resolue_at is null then
    update public.progression set resolue_at = now() where joueur_id = p_joueur and case_id = c.id returning * into p;
    update public.progression set points = public._points_reflexion(o, c, v, p, now())
     where joueur_id = p_joueur and case_id = c.id returning * into p;
  end if;
  return public._etat_case(o, c, v, p, p_joueur) || '{"ok": true}';
end $$;

create or replace function public.cal_indice(p_slug text, p_joueur uuid, p_numero int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr record; o public.occasion; c public.case_jour; v public.case_variante; p public.progression;
begin
  pr := public._prendre(p_slug, p_joueur, p_numero); o := pr.o; c := pr.c; v := pr.v; p := pr.p;
  if p.resolue_at is null then
    update public.progression
       set indices_utilises = least(indices_utilises + 1, coalesce(array_length(v.indices, 1), 0))
     where joueur_id = p_joueur and case_id = c.id
    returning * into p;
  end if;
  return public._etat_case(o, c, v, p, p_joueur);
end $$;

-- Un essai au mot gelé (mecanique « mot ») ou au coffre (mecanique « mastermind »).
create or replace function public.cal_essai(p_slug text, p_joueur uuid, p_numero int, p_essai text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr record; o public.occasion; c public.case_jour; v public.case_variante; p public.progression;
        secret text; e text; fb int[]; nb int; maxi int; trace jsonb; pts int;
begin
  pr := public._prendre(p_slug, p_joueur, p_numero); o := pr.o; c := pr.c; v := pr.v; p := pr.p;
  if c.type_score <> 'essais' then raise exception 'ce jeu ne se joue pas comme ça'; end if;
  if p.resolue_at is not null then return public._etat_case(o, c, v, p, p_joueur) || '{"ok": true}'; end if;

  secret := public._norm(v.reponses[1]);
  e := public._norm(p_essai);
  if length(e) <> length(secret) then
    raise exception 'Il faut exactement % %', length(secret), case when v.mecanique = 'mastermind' then 'couleurs' else 'lettres' end;
  end if;
  maxi := coalesce((v.contenu->>'essais_max')::int, 6);
  fb := public._retour(secret, e);
  if v.mecanique = 'mastermind' then
    trace := jsonb_build_object('essai', e,
      'bien', (select count(*) from unnest(fb) x where x = 2),
      'mal',  (select count(*) from unnest(fb) x where x = 1));
  else
    trace := jsonb_build_object('essai', e, 'retour', to_jsonb(fb));
  end if;
  update public.progression set essais = essais || jsonb_build_array(trace)
   where joueur_id = p_joueur and case_id = c.id returning * into p;
  nb := jsonb_array_length(p.essais);

  if e = secret then
    pts := greatest(40, 100 - 15 * greatest(nb - coalesce((v.bareme->>'essais_parfaits')::int, 3), 0))
           - case when public._retard(o, c.numero, now(), p_joueur) then 20 else 0 end;
    update public.progression set resolue_at = now(), points = pts
     where joueur_id = p_joueur and case_id = c.id returning * into p;
  elsif nb >= maxi then
    update public.progression set resolue_at = now(), points = coalesce((v.bareme->>'echec')::int, 20)
     where joueur_id = p_joueur and case_id = c.id returning * into p;
  end if;
  return public._etat_case(o, c, v, p, p_joueur) || jsonb_build_object('ok', true, 'gagne', e = secret);
end $$;

-- Résultat d'un jeu à score (mini-jeu, chrono) ou d'un quiz.
--   score : {"valeur": 42}       → points selon bareme {pire, meilleur, plancher}, meilleure tentative gardée
--   quiz  : {"reponses": […], "temps": […]} → la base corrige et renvoie la correction
create or replace function public.cal_score(p_slug text, p_joueur uuid, p_numero int, p_resultat jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr record; o public.occasion; c public.case_jour; v public.case_variante; p public.progression;
        maxi int; pts numeric := 0; val numeric; v_pire numeric; v_meilleur numeric; plancher int; f numeric;
        nq int; duree numeric; i int; rep text; t numeric; ok boolean; corr jsonb := '[]'::jsonb; retard int;
begin
  pr := public._prendre(p_slug, p_joueur, p_numero); o := pr.o; c := pr.c; v := pr.v; p := pr.p;
  if c.type_score not in ('score', 'quiz') then raise exception 'ce jeu ne se joue pas comme ça'; end if;
  maxi := coalesce((v.bareme->>'tentatives')::int, case when c.type_score = 'quiz' then 1 else 3 end);
  if p.tentatives >= maxi then
    return public._etat_case(o, c, v, p, p_joueur) || '{"ok": false, "raison": "tentatives"}';
  end if;
  retard := case when public._retard(o, c.numero, now(), p_joueur) then 20 else 0 end;
  plancher := coalesce((v.bareme->>'plancher')::int, 20);

  if c.type_score = 'score' then
    val := (p_resultat->>'valeur')::numeric;
    if val is null then raise exception 'résultat manquant'; end if;
    v_pire := coalesce((v.bareme->>'pire')::numeric, 0);
    v_meilleur := coalesce((v.bareme->>'meilleur')::numeric, 100);
    f := case when v_meilleur = v_pire then 1 else greatest(0, least(1, (val - v_pire) / (v_meilleur - v_pire))) end;
    pts := round(plancher + (100 - plancher) * f) - retard;
  else
    nq := jsonb_array_length(v.items);
    duree := coalesce((v.contenu->>'duree')::numeric, 15);
    for i in 0 .. nq - 1 loop
      rep := p_resultat->'reponses'->>i;
      t := least(duree, greatest(0, coalesce((p_resultat->'temps'->>i)::numeric, duree)));
      select exists (select 1 from jsonb_array_elements_text(v.items->i) a
                      where public._norm(a) = public._norm(rep) and public._norm(rep) <> '') into ok;
      if ok then pts := pts + (100.0 / nq) * (0.6 + 0.4 * (duree - t) / duree); end if;
      corr := corr || jsonb_build_array(jsonb_build_object('ok', ok, 'bonne', v.items->i->>0));
    end loop;
    pts := greatest(plancher, round(pts)) - retard;
  end if;
  pts := greatest(pts, 10);

  update public.progression set
    tentatives = tentatives + 1,
    resolue_at = coalesce(resolue_at, now()),
    meilleur   = case when pts > progression.points then coalesce(val, progression.meilleur) else progression.meilleur end,
    points     = greatest(progression.points, pts::int),
    essais     = case when c.type_score = 'quiz' then corr else progression.essais end
   where joueur_id = p_joueur and case_id = c.id returning * into p;
  return public._etat_case(o, c, v, p, p_joueur) || jsonb_build_object('ok', true, 'points_obtenus', pts::int);
end $$;

-- Acheter le flocon d'une case non terminée (utile pour la finale).
create or replace function public.cal_flocon(p_slug text, p_joueur uuid, p_numero int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pr record; o public.occasion; c public.case_jour; v public.case_variante; p public.progression;
begin
  pr := public._prendre(p_slug, p_joueur, p_numero); o := pr.o; c := pr.c; v := pr.v; p := pr.p;
  if p.resolue_at is null and not p.flocon_achete then
    update public.progression set flocon_achete = true where joueur_id = p_joueur and case_id = c.id;
  end if;
  return jsonb_build_object('ok', true, 'lettre', c.lettre);
end $$;

-- ---------------------------------------------------------------- côté organisatrice

create or replace function public.adm_tout(p_slug text, p_pin text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare o public.occasion;
begin
  o := public._occ_admin(p_slug, p_pin);
  return jsonb_build_object(
    'occasion', to_jsonb(o) - 'pin_hash',
    'maintenant', now(),
    'joueurs', (select coalesce(jsonb_agg(to_jsonb(j) || jsonb_build_object('total', public._total(o, j.id)) order by j.ordre), '[]')
                from public.joueur j where j.occasion_id = o.id),
    'cases', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
                  'ouverture', public._ouverture(o, c.numero),
                  'variantes', (select coalesce(jsonb_agg(to_jsonb(v) order by v.niveau desc), '[]')
                                  from public.case_variante v where v.case_id = c.id))
                order by c.numero), '[]')
              from public.case_jour c where c.occasion_id = o.id),
    'progression', (select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object('numero', c.numero)), '[]')
                    from public.progression p
                    join public.case_jour c on c.id = p.case_id
                    where c.occasion_id = o.id),
    'surprises', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', s.id, 'joueur_id', s.joueur_id, 'message', s.message, 'image', s.image is not null,
                    'a_partir_de', s.a_partir_de,
                    'vues', (select coalesce(jsonb_agg(jsonb_build_object('joueur_id', sv.joueur_id, 'vue_at', sv.vue_at)), '[]')
                               from public.surprise_vue sv where sv.surprise_id = s.id))
                  order by s.a_partir_de desc), '[]')
                  from public.surprise s where s.occasion_id = o.id)
  );
end $$;

create or replace function public.adm_maj_case(p_slug text, p_pin text, p_numero int, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare o public.occasion;
begin
  o := public._occ_admin(p_slug, p_pin);
  update public.case_jour set
    titre        = coalesce(p_data->>'titre', titre),
    famille      = coalesce(p_data->>'famille', famille),
    type_score   = coalesce(p_data->>'type_score', type_score),
    lettre       = coalesce(p_data->>'lettre', lettre),
    bonus_equipe = coalesce((p_data->>'bonus_equipe')::int, bonus_equipe),
    preparation  = case when p_data ? 'preparation' then nullif(p_data->>'preparation', '') else preparation end,
    a_completer  = coalesce((p_data->>'a_completer')::boolean, a_completer)
  where occasion_id = o.id and numero = p_numero;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.adm_maj_variante(p_slug text, p_pin text, p_numero int, p_niveau text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare o public.occasion; cid uuid;
begin
  o := public._occ_admin(p_slug, p_pin);
  select id into cid from public.case_jour where occasion_id = o.id and numero = p_numero;
  if cid is null then raise exception 'case inconnue'; end if;
  insert into public.case_variante (case_id, niveau) values (cid, p_niveau) on conflict (case_id, niveau) do nothing;
  update public.case_variante set
    mecanique = coalesce(p_data->>'mecanique', mecanique),
    contenu   = coalesce(p_data->'contenu', contenu),
    reponses  = case when p_data ? 'reponses' then coalesce((select array_agg(x) from jsonb_array_elements_text(p_data->'reponses') x), '{}') else reponses end,
    items     = coalesce(p_data->'items', items),
    etapes    = coalesce(p_data->'etapes', etapes),
    indices   = case when p_data ? 'indices' then coalesce((select array_agg(x) from jsonb_array_elements_text(p_data->'indices') x where x <> ''), '{}') else indices end,
    bareme    = coalesce(p_data->'bareme', bareme)
  where case_id = cid and niveau = p_niveau;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.adm_maj_occasion(p_slug text, p_pin text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare o public.occasion;
begin
  o := public._occ_admin(p_slug, p_pin);
  update public.occasion set
    titre              = coalesce(p_data->>'titre', titre),
    theme              = coalesce(nullif(p_data->>'theme', ''), theme),
    date_debut         = coalesce((p_data->>'date_debut')::date, date_debut),
    heure_ouverture    = coalesce((p_data->>'heure_ouverture')::time, heure_ouverture),
    message_final      = case when p_data ? 'message_final' then p_data->>'message_final' else message_final end,
    euros_max          = case when p_data ? 'euros_max' then nullif(p_data->>'euros_max', '')::int else euros_max end,
    points_pour_max    = case when p_data ? 'points_pour_max' then nullif(p_data->>'points_pour_max', '')::int else points_pour_max end,
    paliers            = coalesce(p_data->'paliers', paliers),
    classement_visible = coalesce((p_data->>'classement_visible')::boolean, classement_visible),
    image_fond         = case when p_data ? 'image_fond' then nullif(p_data->>'image_fond', '') else image_fond end
  where id = o.id;
  return jsonb_build_object('ok', true);
end $$;

-- Valider une case (défi en vrai, ou joueuse bloquée) avec un nombre de points, ou tout effacer.
create or replace function public.adm_progression(p_slug text, p_pin text, p_joueur uuid, p_numero int, p_action text, p_points int default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare o public.occasion; c public.case_jour;
begin
  o := public._occ_admin(p_slug, p_pin);
  select * into c from public.case_jour where occasion_id = o.id and numero = p_numero;
  if not exists (select 1 from public.joueur where id = p_joueur and occasion_id = o.id) then raise exception 'joueur inconnu'; end if;
  if p_action = 'valider' then
    insert into public.progression (joueur_id, case_id, ouverte_at, resolue_at, points)
    values (p_joueur, c.id, now(), now(), coalesce(p_points, 100))
    on conflict (joueur_id, case_id) do update
      set resolue_at = coalesce(progression.resolue_at, now()),
          points = coalesce(p_points, 100);
  elsif p_action = 'effacer' then
    delete from public.progression where joueur_id = p_joueur and case_id = c.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Renommer une joueuse ou changer son niveau, ou en ajouter une (p_joueur null).
create or replace function public.adm_maj_joueur(p_slug text, p_pin text, p_joueur uuid, p_prenom text, p_niveau text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare o public.occasion;
begin
  o := public._occ_admin(p_slug, p_pin);
  if p_joueur is null then
    insert into public.joueur (occasion_id, prenom, ordre, niveau)
    values (o.id, p_prenom, (select coalesce(max(ordre), -1) + 1 from public.joueur where occasion_id = o.id), coalesce(p_niveau, 'expert'));
  else
    update public.joueur set prenom = coalesce(nullif(p_prenom, ''), prenom), niveau = coalesce(p_niveau, niveau)
     where id = p_joueur and occasion_id = o.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Mode test : rejouer une case (ou tout le calendrier) depuis le début. Réservé aux joueuses d'essai.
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
  return jsonb_build_object('ok', true);
end $$;

-- Les deux joueuses d'essai (Junior et Expert) de l'organisatrice, créées au besoin.
create or replace function public.adm_test(p_slug text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare o public.occasion; niv text;
begin
  o := public._occ_admin(p_slug, p_pin);
  foreach niv in array array['junior', 'expert'] loop
    if not exists (select 1 from public.joueur where occasion_id = o.id and test and niveau = niv) then
      insert into public.joueur (occasion_id, prenom, ordre, niveau, test)
      values (o.id, case niv when 'junior' then 'Test Junior' else 'Test Expert' end,
              case niv when 'junior' then 100 else 101 end, niv, true);
    end if;
  end loop;
  return (select jsonb_object_agg(niveau, id) from public.joueur where occasion_id = o.id and test);
end $$;

-- ---------------------------------------------------------------- droits

-- ---------------------------------------------------------------- image derrière les portes et cadeaux surprise

-- L'image (souvent une photo) n'est envoyée qu'une fois : cal_etat ne donne que son empreinte.
create or replace function public.cal_fond(p_slug text) returns text
language sql stable security definer set search_path = public as $$
  select image_fond from public.occasion where slug = p_slug
$$;

create or replace function public.cal_surprise_vue(p_slug text, p_joueur uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.occasion;
begin
  o := public._occ(p_slug);
  if not exists (select 1 from public.joueur where id = p_joueur and occasion_id = o.id) then raise exception 'joueur inconnu'; end if;
  if not exists (select 1 from public.surprise where id = p_id and occasion_id = o.id) then raise exception 'surprise inconnue'; end if;
  insert into public.surprise_vue (surprise_id, joueur_id) values (p_id, p_joueur) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.adm_surprise(p_slug text, p_pin text, p_joueur uuid, p_message text, p_image text default null, p_quand timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare o public.occasion; nouvel uuid;
begin
  o := public._occ_admin(p_slug, p_pin);
  if coalesce(trim(p_message), '') = '' then raise exception 'Écris un message pour la surprise.'; end if;
  if p_joueur is not null and not exists (select 1 from public.joueur where id = p_joueur and occasion_id = o.id) then raise exception 'joueur inconnu'; end if;
  insert into public.surprise (occasion_id, joueur_id, message, image, a_partir_de)
  values (o.id, p_joueur, trim(p_message), nullif(p_image, ''), coalesce(p_quand, now()))
  returning id into nouvel;
  return jsonb_build_object('ok', true, 'id', nouvel);
end $$;

create or replace function public.adm_surprise_suppr(p_slug text, p_pin text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare o public.occasion;
begin
  o := public._occ_admin(p_slug, p_pin);
  delete from public.surprise where id = p_id and occasion_id = o.id;
  return jsonb_build_object('ok', true);
end $$;

-- On ne touche qu'aux fonctions du calendrier (le projet peut contenir d'autres choses).
revoke all on function public._norm(text) from public, anon, authenticated;
revoke all on function public._ouverture(public.occasion, int) from public, anon, authenticated;
revoke all on function public._retard(public.occasion, int, timestamptz) from public, anon, authenticated;
revoke all on function public._retard(public.occasion, int, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public._retour(text, text) from public, anon, authenticated;
revoke all on function public._occ(text) from public, anon, authenticated;
revoke all on function public._occ_admin(text, text) from public, anon, authenticated;
revoke all on function public._case_ouverte(public.occasion, uuid, int) from public, anon, authenticated;
revoke all on function public._variante(public.case_jour, uuid) from public, anon, authenticated;
revoke all on function public._points_reflexion(public.occasion, public.case_jour, public.case_variante, public.progression, timestamptz) from public, anon, authenticated;
revoke all on function public._total(public.occasion, uuid) from public, anon, authenticated;
revoke all on function public._message_final(public.occasion, uuid) from public, anon, authenticated;
revoke all on function public._etat_case(public.occasion, public.case_jour, public.case_variante, public.progression, uuid) from public, anon, authenticated;
revoke all on function public._prendre(text, uuid, int) from public, anon, authenticated;
revoke all on function public.cal_etat(text, uuid) from public;
revoke all on function public.cal_ouvrir(text, uuid, int) from public;
revoke all on function public.cal_repondre(text, uuid, int, text, int) from public;
revoke all on function public.cal_terminer(text, uuid, int) from public;
revoke all on function public.cal_indice(text, uuid, int) from public;
revoke all on function public.cal_essai(text, uuid, int, text) from public;
revoke all on function public.cal_score(text, uuid, int, jsonb) from public;
revoke all on function public.cal_flocon(text, uuid, int) from public;
revoke all on function public.adm_tout(text, text) from public;
revoke all on function public.adm_maj_case(text, text, int, jsonb) from public;
revoke all on function public.adm_maj_variante(text, text, int, text, jsonb) from public;
revoke all on function public.adm_maj_occasion(text, text, jsonb) from public;
revoke all on function public.adm_progression(text, text, uuid, int, text, int) from public;
revoke all on function public.adm_maj_joueur(text, text, uuid, text, text) from public;
revoke all on function public.cal_rejouer(text, uuid, int) from public;
revoke all on function public.adm_test(text, text) from public;
revoke all on function public.cal_fond(text) from public;
revoke all on function public.cal_surprise_vue(text, uuid, uuid) from public;
revoke all on function public.adm_surprise(text, text, uuid, text, text, timestamptz) from public;
revoke all on function public.adm_surprise_suppr(text, text, uuid) from public;
grant execute on function public.cal_etat(text, uuid)                           to anon, authenticated;
grant execute on function public.cal_ouvrir(text, uuid, int)                    to anon, authenticated;
grant execute on function public.cal_repondre(text, uuid, int, text, int)       to anon, authenticated;
grant execute on function public.cal_terminer(text, uuid, int)                  to anon, authenticated;
grant execute on function public.cal_indice(text, uuid, int)                    to anon, authenticated;
grant execute on function public.cal_essai(text, uuid, int, text)               to anon, authenticated;
grant execute on function public.cal_score(text, uuid, int, jsonb)              to anon, authenticated;
grant execute on function public.cal_flocon(text, uuid, int)                    to anon, authenticated;
grant execute on function public.adm_tout(text, text)                           to anon, authenticated;
grant execute on function public.adm_maj_case(text, text, int, jsonb)           to anon, authenticated;
grant execute on function public.adm_maj_variante(text, text, int, text, jsonb) to anon, authenticated;
grant execute on function public.adm_maj_occasion(text, text, jsonb)            to anon, authenticated;
grant execute on function public.adm_progression(text, text, uuid, int, text, int) to anon, authenticated;
grant execute on function public.adm_maj_joueur(text, text, uuid, text, text)   to anon, authenticated;
grant execute on function public.cal_rejouer(text, uuid, int)                   to anon, authenticated;
grant execute on function public.adm_test(text, text)                           to anon, authenticated;
grant execute on function public.cal_fond(text)                                 to anon, authenticated;
grant execute on function public.cal_surprise_vue(text, uuid, uuid)             to anon, authenticated;
grant execute on function public.adm_surprise(text, text, uuid, text, text, timestamptz) to anon, authenticated;
grant execute on function public.adm_surprise_suppr(text, text, uuid)           to anon, authenticated;
