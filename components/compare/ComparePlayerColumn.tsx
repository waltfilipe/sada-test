"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLeague } from "@/components/LeagueProvider";
import { ClubLogo } from "@/components/ClubLogo";
import { ProfileTag, profileTagProps } from "@/components/position/ProfileTag";
import { PlayerHeatmap } from "@/components/position/profile/PlayerHeatmap";
import { ProfileRadarCard } from "@/components/position/profile/ProfileCard";
import { StatProfileRadarCard } from "@/components/position/profile/PlayerReport";
import { RoleStarsCard } from "@/components/position/profile/RoleStarsCard";
import { ScoutStatsSections } from "@/components/position/profile/ScoutStatsSections";
import { AddToShadowMenu } from "@/components/shadow/AddToShadowMenu";
import { playerInitials } from "@/lib/scoutTheme";
import { marketValueLabel } from "@/lib/valorSada";
import { PlayerPhoto } from "@/components/PlayerPhoto";
import {
  externalId,
  loadCompareList,
  loadCompareRow,
  loadPeerLeagues,
  type CompareOption,
} from "@/lib/compareSources";
import { localLeagueOptions, PEER_PREFIX, type PeerLeague } from "@/lib/peerSite";
import { getLeague } from "@/lib/leagues";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

export type CompareSide = "a" | "b" | "c";

type Props = {
  side: CompareSide;
  label: string;
  player: PlayerProfile;
  players: PlayerProfile[];
  /** Atleta de outra liga/site escolhido na busca (`ext:<liga>|<id>` + linha completa). */
  onPickExternal: (id: string, row: PlayerProfile) => void;
  family: PositionFamily;
  pool: PlayerProfile[];
  excludeIds: Set<string>;
  onChange: (id: string) => void;
  activeSection: string | null;
  onSectionChange: (title: string | null) => void;
  peers: PlayerProfile[];
};

function fold(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function monthsRemaining(iso?: string | null): string {
  if (!iso) return "—";
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month) return "—";
  const end = new Date(year, month - 1, day || 1);
  const now = new Date();
  let months = (end.getFullYear() - now.getFullYear()) * 12 + (end.getMonth() - now.getMonth());
  if (end.getDate() < now.getDate()) months -= 1;
  if (months < 0) return "Expirado";
  return `${months} ${months === 1 ? "mês" : "meses"}`;
}

export function ComparePlayerColumn({
  side,
  label,
  player,
  players,
  onPickExternal,
  family,
  pool,
  excludeIds,
  onChange,
  activeSection,
  onSectionChange,
  peers,
  heatmapsEnabled = true,
}: Props & { heatmapsEnabled?: boolean }) {
  const { href, leagueId } = useLeague();
  const tm = player.transfermarkt;
  const age = player.birth_year ? new Date().getFullYear() - player.birth_year : null;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  const isExternal = Boolean(player.ext_league);
  const currentId = isExternal ? externalId(player.ext_league!, player.player_id) : player.player_id;

  // Fonte da busca: "" = liga da página; senão outra liga daqui ou `peer:<id>` (outro site).
  const [source, setSource] = useState("");
  const [peer, setPeer] = useState<{ site: string; leagues: PeerLeague[] }>({ site: "", leagues: [] });
  const [sourceRows, setSourceRows] = useState<CompareOption[] | null>(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    let cancelled = false;
    loadPeerLeagues().then((data) => {
      if (!cancelled) setPeer(data);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (!source) {
      setSourceRows(null);
      return;
    }
    let cancelled = false;
    setSourceRows(null);
    loadCompareList(family, source).then((rows) => {
      if (!cancelled) setSourceRows(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [source, family]);

  const localGroups = useMemo(() => {
    const groups = new Map<string, PeerLeague[]>();
    for (const league of localLeagueOptions()) {
      if (league.id === leagueId) continue;
      const bucket = groups.get(league.group) ?? [];
      bucket.push(league);
      groups.set(league.group, bucket);
    }
    return [...groups.entries()];
  }, [leagueId]);
  const peerGroups = useMemo(() => {
    const groups = new Map<string, PeerLeague[]>();
    for (const league of peer.leagues) {
      const bucket = groups.get(league.group) ?? [];
      bucket.push(league);
      groups.set(league.group, bucket);
    }
    return [...groups.entries()];
  }, [peer.leagues]);

  const matches = useMemo(() => {
    const q = fold(query.trim());
    const list: { id: string; name: string; club: string }[] = source
      ? (sourceRows ?? []).map((row) => ({ id: externalId(source, row.player_id), name: row.name, club: row.club }))
      : players.map((row) => ({ id: row.player_id, name: row.name, club: row.club }));
    return list.filter((option) => {
      if (excludeIds.has(option.id) && option.id !== currentId) return false;
      if (!q) return true;
      return fold(option.name).includes(q) || fold(option.club).includes(q);
    });
  }, [players, source, sourceRows, query, excludeIds, currentId]);

  useEffect(() => {
    if (!open) return;
    function onDoc(event: MouseEvent) {
      if (!searchRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function pick(id: string) {
    setQuery("");
    setOpen(false);
    if (excludeIds.has(id) && id !== currentId) return;
    if (!source) {
      onChange(id);
      return;
    }
    const rawId = id.slice(id.indexOf("|") + 1);
    setPicking(true);
    loadCompareRow(family, source, rawId)
      .then((row) => {
        if (row) onPickExternal(id, row);
      })
      .finally(() => setPicking(false));
  }

  return (
    <article className={`compare-player-column side-${side}`} aria-label={`Coluna ${label}: ${player.name}`}>
      <header className={`compare-identity-card player-card side-${side}`}>
        <div className="compare-col-picker">
          <span>{label}</span>
          <select
            className="compare-col-source"
            value={source}
            aria-label={`Liga da busca da coluna ${label}`}
            onChange={(event) => {
              setSource(event.target.value);
              setQuery("");
              setOpen(true);
            }}
          >
            <option value="">Esta liga</option>
            {localGroups.map(([group, leagues]) => (
              <optgroup key={group} label={group}>
                {leagues.map((league) => (
                  <option key={league.id} value={league.id}>
                    {league.name}
                  </option>
                ))}
              </optgroup>
            ))}
            {peerGroups.map(([group, leagues]) => (
              <optgroup key={`peer-${group}`} label={`${peer.site} · ${group}`}>
                {leagues.map((league) => (
                  <option key={league.id} value={`${PEER_PREFIX}${league.id}`}>
                    {league.name.replace(`${group} · `, "")}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <div className="compare-col-search" ref={searchRef}>
            <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder={picking ? "Carregando atleta…" : "Buscar atleta ou clube"}
              aria-label={`Buscar atleta da coluna ${label}`}
              aria-expanded={open}
              aria-controls={`compare-results-${side}`}
              onChange={(event) => {
                setQuery(event.target.value);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
            />
            {open ? (
              <ul className="compare-col-results" id={`compare-results-${side}`} role="listbox">
                {!source || sourceRows ? (
                  matches.length ? (
                    matches.slice(0, 30).map((option) => (
                      <li key={option.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={option.id === currentId}
                          className={option.id === currentId ? "is-current" : ""}
                          onMouseDown={(event) => {
                            event.preventDefault();
                            pick(option.id);
                          }}
                        >
                          <strong>{option.name}</strong>
                          <em>{option.club}</em>
                        </button>
                      </li>
                    ))
                  ) : (
                    <li className="compare-col-results-empty">Nenhum atleta com esse nome.</li>
                  )
                ) : (
                  <li className="compare-col-results-empty">Carregando atletas…</li>
                )}
              </ul>
            ) : null}
          </div>
        </div>

        <div className="compare-head-top">
          <div className="compare-col-photo">
            <PlayerPhoto
              src={tm?.photo}
              alt={player.name}
              fallback={<span className="compare-col-photo-fallback">{playerInitials(player.name)}</span>}
            />
          </div>

          <div className="compare-col-side">
            <div className="compare-col-identity">
              <h2 className="compare-col-name">{player.name}</h2>
              <p className="compare-col-club">
                <ClubLogo club={player.display_club ?? player.club} size={16} />
                <span>{player.display_club ?? player.club}</span>
                <span aria-hidden="true">·</span>
                <span className="compare-col-position">{player.position}</span>
              </p>
              {isExternal ? (
                <p className="compare-col-league">
                  <i className="fa-solid fa-earth-americas" aria-hidden="true" />
                  {player.ext_league_name ?? player.competition}
                  {player.ext_site ? <em>{player.ext_site}</em> : null}
                </p>
              ) : null}
              <div className="compare-col-tag-row">
                <ProfileTag {...profileTagProps(player)} />
              </div>
            </div>

            <div className="compare-col-actions">
              {isExternal ? (
                <>
                  {player.ext_url ? (
                    player.ext_site ? (
                      <a className="btn btn-ghost btn-sm" href={player.ext_url} target="_blank" rel="noreferrer">
                        <i className="fa-solid fa-user" aria-hidden="true" /> Ver perfil no {player.ext_site}
                      </a>
                    ) : (
                      <Link className="btn btn-ghost btn-sm" href={player.ext_url}>
                        <i className="fa-solid fa-user" aria-hidden="true" /> Ver perfil
                      </Link>
                    )
                  ) : null}
                  {tm?.profile_url ? (
                    <a className="btn btn-ghost btn-sm" href={tm.profile_url} target="_blank" rel="noreferrer">
                      <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" /> Transfermarkt
                    </a>
                  ) : null}
                </>
              ) : (
                <>
                  <Link className="btn btn-ghost btn-sm" href={href(`/posicao/${family}?atleta=${player.player_id}`)}>
                    <i className="fa-solid fa-user" aria-hidden="true" /> Ver perfil
                  </Link>
                  {tm?.profile_url ? (
                    <a className="btn btn-ghost btn-sm" href={tm.profile_url} target="_blank" rel="noreferrer">
                      <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" /> Transfermarkt
                    </a>
                  ) : null}
                  <AddToShadowMenu playerId={player.player_id} family={family} />
                </>
              )}
            </div>
          </div>
        </div>

        <div className={`compare-head-bottom${heatmapsEnabled ? "" : " compare-head-bottom-no-heatmap"}`}>
          {heatmapsEnabled ? (
            <div className="compare-col-pitch">
              <PlayerHeatmap compact heatmap={player.heatmap} playerName={player.name} />
            </div>
          ) : null}
          <dl className="compare-fact-grid">
            <div>
              <dt>Valor</dt>
              <dd>{marketValueLabel(tm?.market_value, player.sada_value)}</dd>
            </div>
            <div>
              <dt>Contrato</dt>
              <dd>{monthsRemaining(tm?.contract_until)}</dd>
            </div>
            <div>
              <dt>Minutos</dt>
              <dd className="tabular">
                {player.minutes.toLocaleString("pt-BR")}
                {player.minutes_pct != null ? <em>{Math.round(player.minutes_pct)}%</em> : null}
              </dd>
            </div>
            <div>
              <dt>Idade</dt>
              <dd>{age ?? "—"}</dd>
            </div>
            <div>
              <dt>Gols</dt>
              <dd className="tabular">{player.goals}</dd>
            </div>
            <div>
              <dt>Assistências</dt>
              <dd className="tabular">{player.assists}</dd>
            </div>
          </dl>
        </div>
      </header>

      <div className="compare-col-stack">
        <div className="compare-col-radars">
          <div className="compare-col-profile">
            <ProfileRadarCard player={player} family={family} players={pool} radarOnly />
          </div>
          <div className="compare-col-roles">
            <RoleStarsCard
              player={player}
              leagueName={isExternal ? player.ext_league_name ?? getLeague(player.ext_league!)?.name : getLeague(leagueId)?.name}
            />
          </div>
        </div>

        <div className="compare-col-attrs">
          <div className="player-card compare-col-radar">
            <div className="profile-card-head">
              <span className="section-label">Atributos</span>
            </div>
            <StatProfileRadarCard player={player} bare />
          </div>
        </div>

        <div className="player-card compare-col-stats">
          <ScoutStatsSections
            player={player}
            family={family}
            active={activeSection}
            onActiveChange={onSectionChange}
            peers={peers}
          />
        </div>
      </div>
    </article>
  );
}
