"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ComparePlayerColumn } from "@/components/compare/ComparePlayerColumn";
import { StatSectionPanel, StatWindow } from "@/components/position/profile/ScoutStatsSections";
import { PositionFamilyTabs } from "@/components/PositionFamilyTabs";
import { useLeague } from "@/components/LeagueProvider";
import { ScoutTopbar } from "@/components/ScoutTopbar";
import { useSeasonRoster } from "@/hooks/useSeasonRoster";
import { CompareScoreboard } from "@/components/compare/CompareScoreboard";
import { CompareMapsModal, compareMapTarget } from "@/components/compare/CompareMapsModal";
import { CURRENT_SEASON } from "@/lib/seasons";
import { familyBySlug } from "@/lib/positions";
import { resolveSeasonPlayerId } from "@/lib/seasonRosterMatch";
import { loadCompareRow, parseExternalId } from "@/lib/compareSources";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

type Metric = { key: string; label: string };

type Props = {
  family: PositionFamily;
  players: PlayerProfile[];
  scatterMetrics: Metric[];
  initialA?: string;
  initialB?: string;
  initialC?: string;
  initialAName?: string;
  initialANasc?: number;
  initialBName?: string;
  initialBNasc?: number;
  initialCName?: string;
  initialCNasc?: number;
  initialTriple?: boolean;
  heatmapsEnabled?: boolean;
};

/** Ids `ext:<liga>|<id>` são atletas de outra liga ou do outro site — vêm de /api/compare-row. */
function isExternalId(id: string | null | undefined): boolean {
  return parseExternalId(id) != null;
}

function pickPlayer(
  requested: string | undefined,
  players: PlayerProfile[],
  exclude: Set<string>,
  fallbackIndex: number,
): string {
  if (
    requested &&
    (isExternalId(requested) || players.some((p) => p.player_id === requested)) &&
    !exclude.has(requested)
  ) {
    return requested;
  }
  const available = players.find((p, index) => index >= fallbackIndex && !exclude.has(p.player_id));
  if (available) return available.player_id;
  return players.find((p) => !exclude.has(p.player_id))?.player_id ?? players[0]?.player_id ?? "";
}

export function CompararClient({
  family,
  players: initialPlayers,
  initialA,
  initialB,
  initialC,
  initialAName,
  initialANasc,
  initialBName,
  initialBNasc,
  initialCName,
  initialCNasc,
  initialTriple,
  heatmapsEnabled = true,
}: Props) {
  const { href, leagueId } = useLeague();
  // Static props always carry the current season; in ?temporada=YYYY the family
  // roster is fetched client-side and the a=/b=/c= ids are re-resolved against it.
  const { players, season, isCurrentSeason, seasonLoading, archiveFailed, retry } =
    useSeasonRoster<PlayerProfile>({
      initial: initialPlayers,
      scope: family,
      resource: `families/${family}`,
    });
  const familyMeta = familyBySlug(family);

  // Atletas de outra liga/site escolhidos nas colunas (ou vindos da URL), por id `ext:`.
  const [externals, setExternals] = useState<Record<string, PlayerProfile>>({});
  const addExternal = (id: string, row: PlayerProfile) =>
    setExternals((current) => (current[id] ? current : { ...current, [id]: row }));
  useEffect(() => {
    let cancelled = false;
    for (const requested of [initialA, initialB, initialC]) {
      const ref = parseExternalId(requested);
      if (!ref || !requested) continue;
      loadCompareRow(family, ref.league, ref.id).then((row) => {
        if (row && !cancelled) addExternal(requested, row);
      });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [family]);

  const [triple, setTriple] = useState(() => Boolean(initialTriple || initialC));
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [mapsOpen, setMapsOpen] = useState(false);
  const [idA, setIdA] = useState("");
  const [idB, setIdB] = useState("");
  const [idC, setIdC] = useState("");

  useEffect(() => {
    if (!players.length) return;
    const reference = initialPlayers;
    // Ids ext: (outra liga/site) passam direto pela resolução de elenco.
    const resolve = (
      requested: string | undefined,
      name: string | undefined,
      birthYear: number | undefined,
    ) =>
      isExternalId(requested)
        ? requested
        : resolveSeasonPlayerId(players, requested, { name, birthYear, reference });
    const first = pickPlayer(
      resolve(initialA, initialAName, initialANasc),
      players,
      new Set(),
      0,
    );
    const second = pickPlayer(
      resolve(initialB, initialBName, initialBNasc),
      players,
      new Set([first]),
      1,
    );
    const third = pickPlayer(
      resolve(initialC, initialCName, initialCNasc),
      players,
      new Set([first, second]),
      2,
    );
    setIdA(first);
    setIdB(second);
    setIdC(third);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players]);

  const playerA = externals[idA] ?? players.find((p) => p.player_id === idA) ?? players[0];
  const playerB = externals[idB] ?? players.find((p) => p.player_id === idB) ?? players[1] ?? players[0];
  const playerC = externals[idC] ?? players.find((p) => p.player_id === idC) ?? players[2] ?? players[0];

  useEffect(() => {
    const params = new URLSearchParams();
    if (idA) params.set("a", idA);
    if (idB) params.set("b", idB);
    if (triple && idC) {
      params.set("c", idC);
      params.set("triple", "1");
    }
    const next = href(`/comparar/${family}?${params.toString()}`);
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== next) window.history.replaceState(window.history.state, "", next);
  }, [family, idA, idB, idC, triple, href]);

  const excludeForA = useMemo(() => new Set(triple ? [idB, idC] : [idB]), [idB, idC, triple]);
  const excludeForB = useMemo(() => new Set(triple ? [idA, idC] : [idA]), [idA, idC, triple]);
  const excludeForC = useMemo(() => new Set([idA, idB]), [idA, idB]);

  const positionTabs = (
    <PositionFamilyTabs active={family} hrefFor={(slug) => href(`/comparar/${slug}`)} />
  );

  if (seasonLoading) {
    return (
      <div className="scout-root compare-root">
        <ScoutTopbar active="comparar" subnav={positionTabs} />
        <div className="scout-empty">
          Carregando atletas{!isCurrentSeason ? ` da temporada ${season}` : ""}…
        </div>
      </div>
    );
  }

  if (archiveFailed) {
    return (
      <div className="scout-root compare-root">
        <ScoutTopbar active="comparar" subnav={positionTabs} />
        <div className="scout-empty">
          Não foi possível carregar os atletas de {season}.{" "}
          <button type="button" className="zag-v2-retry" onClick={retry}>
            Tentar de novo
          </button>
        </div>
      </div>
    );
  }

  if (!playerA || !playerB || players.length < 2) {
    return (
      <div className="scout-root compare-root">
        <ScoutTopbar active="comparar" subnav={positionTabs} />
        <div className="scout-empty">Nenhum atleta disponível para {familyMeta.label.toLowerCase()}.</div>
      </div>
    );
  }

  const shownPlayers = triple && playerC ? [playerA, playerB, playerC] : [playerA, playerB];
  const mapTargets = shownPlayers.map(
    (p) => compareMapTarget(p, leagueId, String(season), CURRENT_SEASON) ?? { player: p, league: null, season: null },
  );
  const anyMap = mapTargets.some((t) => t.league);

  const toggleTriple = () => {
    if (triple) {
      setTriple(false);
      return;
    }
    if (players.length < 3) return;
    setIdC((current) => pickPlayer(current, players, new Set([idA, idB]), 2));
    setTriple(true);
  };

  return (
    <div className="scout-root compare-root">
        <ScoutTopbar active="comparar" subnav={positionTabs} />

      <main className="compare-canvas">
        <div className="compare-toolbar">
          <div className="compare-toolbar-copy">
            <h1 className="compare-toolbar-title">Comparar atletas</h1>
            <p className="compare-toolbar-sub">
              {familyMeta.label} · lado a lado · atletas de outras ligas e do outro site pela busca de cada coluna
            </p>
          </div>

          <div className="compare-toolbar-actions">
            {players.length >= 3 ? (
              <button
                type="button"
                className={`btn btn-ghost btn-sm compare-triple-toggle${triple ? " is-active" : ""}`}
                onClick={toggleTriple}
                aria-pressed={triple}
              >
                <i className={`fa-solid ${triple ? "fa-user-minus" : "fa-user-plus"}`} aria-hidden="true" />
                {triple ? "Voltar a 2 jogadores" : "Comparar 3 jogadores"}
              </button>
            ) : null}

            {anyMap ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMapsOpen(true)}>
                <i className="fa-solid fa-compass" aria-hidden="true" /> Comparar mapas
              </button>
            ) : null}

            {isExternalId(idA) || isExternalId(idB) ? null : (
              <Link className="btn btn-ghost btn-sm" href={href(`/scatter/${family}?a=${idA}&b=${idB}`)}>
                <i className="fa-solid fa-chart-scatter" aria-hidden="true" /> Panorama
              </Link>
            )}
          </div>
        </div>

        <div className={`compare-player-columns${triple ? " is-triple" : ""}`}>
          <ComparePlayerColumn
            side="a"
            label="Atleta 1"
            player={playerA}
            players={players}
            onPickExternal={(id, row) => {
              addExternal(id, row);
              setIdA(id);
            }}
            family={family}
            pool={players}
            excludeIds={excludeForA}
            onChange={setIdA}
            activeSection={openSection}
            onSectionChange={setOpenSection}
            peers={triple && playerC ? [playerB, playerC] : [playerB]}
            heatmapsEnabled={heatmapsEnabled}
          />

          <ComparePlayerColumn
            side="b"
            label="Atleta 2"
            player={playerB}
            players={players}
            onPickExternal={(id, row) => {
              addExternal(id, row);
              setIdB(id);
            }}
            family={family}
            pool={players}
            excludeIds={excludeForB}
            onChange={setIdB}
            activeSection={openSection}
            onSectionChange={setOpenSection}
            peers={triple && playerC ? [playerA, playerC] : [playerA]}
            heatmapsEnabled={heatmapsEnabled}
          />

          {triple && playerC ? (
            <ComparePlayerColumn
              side="c"
              label="Atleta 3"
              player={playerC}
              players={players}
              onPickExternal={(id, row) => {
              addExternal(id, row);
              setIdC(id);
            }}
              family={family}
              pool={players}
              excludeIds={excludeForC}
              onChange={setIdC}
              activeSection={openSection}
              onSectionChange={setOpenSection}
              peers={[playerA, playerB]}
              heatmapsEnabled={heatmapsEnabled}
            />
          ) : null}
        </div>

        <CompareScoreboard
          players={triple && playerC ? [playerA, playerB, playerC] : [playerA, playerB]}
          family={family}
          preferPercentile={isExternalId(idA) || isExternalId(idB) || Boolean(triple && isExternalId(idC))}
        />

        {mapsOpen ? <CompareMapsModal targets={mapTargets} onClose={() => setMapsOpen(false)} /> : null}

        {openSection ? (
          <StatWindow title={openSection} onClose={() => setOpenSection(null)}>
            <div className={`stat-window-grid${triple ? " is-triple" : ""}`}>
              <StatSectionPanel
                player={playerA}
                family={family}
                title={openSection}
                heading={playerA.name}
                pool={playerA.ext_league ? undefined : players}
                peers={triple && playerC ? [playerB, playerC] : [playerB]}
              />
              <StatSectionPanel
                player={playerB}
                family={family}
                title={openSection}
                heading={playerB.name}
                pool={playerB.ext_league ? undefined : players}
                peers={triple && playerC ? [playerA, playerC] : [playerA]}
              />
              {triple && playerC ? (
                <StatSectionPanel
                  player={playerC}
                  family={family}
                  title={openSection}
                  heading={playerC.name}
                  pool={playerC.ext_league ? undefined : players}
                  peers={[playerA, playerB]}
                />
              ) : null}
            </div>
          </StatWindow>
        ) : null}
      </main>
    </div>
  );
}

export function CompararWithQuery(
  props: Omit<
    Props,
    | "initialA"
    | "initialB"
    | "initialC"
    | "initialAName"
    | "initialANasc"
    | "initialBName"
    | "initialBNasc"
    | "initialCName"
    | "initialCNasc"
    | "initialTriple"
  >,
) {
  const search = useSearchParams();
  const c = search.get("c") ?? undefined;
  const nasc = (key: string) => {
    const value = Number(search.get(`${key}_nasc`));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  };
  return (
    <CompararClient
      {...props}
      initialA={search.get("a") ?? undefined}
      initialB={search.get("b") ?? undefined}
      initialC={c}
      initialAName={search.get("a_nome") ?? undefined}
      initialANasc={nasc("a")}
      initialBName={search.get("b_nome") ?? undefined}
      initialBNasc={nasc("b")}
      initialCName={search.get("c_nome") ?? undefined}
      initialCNasc={nasc("c")}
      initialTriple={search.get("triple") === "1" || Boolean(c)}
    />
  );
}
