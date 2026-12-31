"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ACTION_MAP_DATA_VERSION, hasActionMap, type ActionMapFile } from "@/lib/actionMap";
import { zonesFromGames } from "@/lib/passZones";
import { getLeague } from "@/lib/leagues";
import { isPeerToken } from "@/lib/peerSite";
import type { PlayerProfile } from "@/lib/types";
import { StatWindow } from "@/components/position/profile/ScoutStatsSections";
import {
  COMPASS_FILTERS,
  CompassLegend,
  CompassModeToggle,
  CompassPitch,
  ZoneStatsTable,
  type CompassFilter,
  type CompassMode,
} from "@/components/position/profile/PassCompass";

export type CompareMapTarget = { player: PlayerProfile; league: string; season: string };

const FAM_LABEL: Record<string, string> = {
  gk: "goleiros",
  cb: "zagueiros",
  fb: "laterais",
  mf: "meio-campistas",
  fw: "atacantes",
};

/**
 * Liga+temporada do atleta no Comparar (externo = ext_league na temporada corrente). Atleta do
 * outro site (`peer:<liga>`) busca o mapa lá, por `/api/peer-action-map` — quem diz se há mapa é o outro site.
 */
export function compareMapTarget(player: PlayerProfile, league: string, season: string, currentSeason: string): CompareMapTarget | null {
  if (player.ext_site) {
    if (!player.ext_league || !player.sofascore_id) return null;
    return { player, league: player.ext_league, season: currentSeason };
  }
  const lg = player.ext_league ?? league;
  const yr = player.ext_league ? currentSeason : season;
  if (!hasActionMap(lg, yr) || !(player.sofascore_id || player.athlete_id)) return null;
  return { player, league: lg, season: yr };
}

type Loaded = { status: "loading" | "ok" | "empty"; data: ActionMapFile | null };

export function CompareMapsModal({ targets, onClose }: { targets: (CompareMapTarget | { player: PlayerProfile; league: null; season: null })[]; onClose: () => void }) {
  const [maps, setMaps] = useState<Record<string, Loaded>>({});
  const [zone, setZone] = useState<number | null>(null);
  const [filter, setFilter] = useState<CompassFilter>("all");
  const [mode, setMode] = useState<CompassMode>("all");
  const keyOf = (t: { player: PlayerProfile; league: string | null; season: string | null }) => `${t.league}|${t.season}|${t.player.player_id}`;

  const alive = useRef(true);
  const requested = useRef(new Set<string>());
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const targetKey = targets.map(keyOf).join(",");

  useEffect(() => {
    for (const t of targets) {
      if (!t.league || !t.season) continue;
      const key = keyOf(t);
      if (requested.current.has(key)) continue;
      requested.current.add(key);
      setMaps((m) => ({ ...m, [key]: { status: "loading", data: null } }));
      const qs = new URLSearchParams({ league: t.league, season: t.season });
      if (t.player.sofascore_id) qs.set("ss", String(t.player.sofascore_id));
      const peer = isPeerToken(t.league);
      if (t.player.athlete_id && !peer) qs.set("athlete_id", t.player.athlete_id);
      fetch(`/api/${peer ? "peer-action-map" : "action-map"}?${qs}&v=${ACTION_MAP_DATA_VERSION}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: ActionMapFile | null) => {
          if (alive.current) setMaps((m) => ({ ...m, [key]: { status: data?.games?.length ? "ok" : "empty", data } }));
        })
        .catch(() => {
          if (alive.current) setMaps((m) => ({ ...m, [key]: { status: "empty", data: null } }));
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey]);

  useEffect(() => setFilter(mode === "prog" ? "prog" : "all"), [zone, mode]);

  const cols = useMemo(
    () =>
      targets.map((t) => {
        const loaded = t.league ? maps[keyOf(t)] : undefined;
        const data = loaded?.status === "ok" ? loaded.data : null;
        return {
          t,
          loaded,
          data,
          zones: data ? zonesFromGames(data.games) : null,
          actions: data ? data.games.flatMap((g) => (g.no_outcome ? [] : g.a)) : [],
          known: data ? data.games.every((g) => !g.no_outcome) : true,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [targetKey, maps],
  );
  const ready = cols.filter((c) => c.zones);
  const fams = new Set(ready.map((c) => c.data?.ins?.fam ?? ""));
  const famLabel = fams.size === 1 ? FAM_LABEL[[...fams][0]] ?? "a posição" : "a posição de cada um";
  const known = ready.every((c) => c.known);

  return (
    <StatWindow title="Comparar mapas · bússola de passes" onClose={onClose}>
      <div className="pc-compare">
        <div className="pc-compare-bar">
          <span className="pc-note">
            {zone == null
              ? "Clique numa zona de qualquer campo para abrir a mesma zona nos atletas e comparar os passes dali."
              : "Mesma zona aberta em todos os campos. Clique de novo para voltar."}
          </span>
          <CompassModeToggle mode={mode} onChange={setMode} />
          {zone != null ? (
            <div className="action-map-chips">
              {COMPASS_FILTERS.filter((f) => known || !f.needsOutcome).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`action-map-filter${filter === f.id ? " is-on" : ""}`}
                  aria-pressed={filter === f.id}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="pc-compare-grid" style={{ "--cols": targets.length } as React.CSSProperties}>
          {cols.map(({ t, loaded, data, zones, actions }) => {
            const league = t.league ? getLeague(t.league)?.name ?? t.player.ext_league_name ?? t.league : null;
            return (
              <div key={t.player.player_id} className="pc-compare-col">
                <div className="pc-compare-head">
                  <b>{t.player.name}</b>
                  <span>
                    {t.player.club}
                    {league ? ` · ${league} ${t.season}` : ""}
                  </span>
                </div>
                {zones ? (
                  <CompassPitch
                    zones={zones}
                    refZones={data?.zref ?? null}
                    actions={actions}
                    selected={zone}
                    onSelect={setZone}
                    filter={filter}
                    mode={mode}
                    label={`Bússola de passes de ${t.player.name}`}
                  />
                ) : (
                  <div className="pc-compare-empty">
                    {!t.league
                      ? "Sem mapa de ações para esta liga/temporada (só Série A e Série B 2026)."
                      : loaded?.status === "loading" || !loaded
                        ? "Carregando…"
                        : "Sem coordenadas de passes para este atleta."}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <CompassLegend />
        {ready.length ? (
          <ZoneStatsTable
            columns={ready.map((c) => ({ name: c.t.player.name, zones: c.zones!, refZones: c.data?.zref ?? null }))}
            zone={zone}
            famLabel={famLabel}
          />
        ) : null}
      </div>
    </StatWindow>
  );
}
