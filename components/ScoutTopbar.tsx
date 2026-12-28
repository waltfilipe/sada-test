"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { SiteLogo } from "@/components/SiteLogo";
import { useLeagueOptional } from "@/components/LeagueProvider";
import { getLeague, leaguePath, LEAGUES, type LeagueInfo } from "@/lib/leagues";
import { ELENCOS_ORIGIN } from "@/lib/elencosApp";
import { hasSeasonArchive, withSeasonQuery } from "@/lib/seasons";

const NAV_SCOUT = [
  { key: "inicio", path: "/", label: "Início", global: true },
  { key: "posicoes", path: "/posicao/zagueiros", label: "Posições", global: false },
  { key: "filtros", path: "/filtros", label: "Filtros", global: false },
  { key: "comparar", path: "/comparar", label: "Comparar", global: false },
  { key: "scatter", path: "/scatter", label: "Panorama", global: false },
] as const;

// Botão único para o app SADA-Elencos (domínio próprio). O estado do time
// sombra é compartilhado via nuvem — futuros apps (SADA-Sulamérica,
// SADA-Europa) apontam para o mesmo lugar.
const NAV_SQUAD = [
  { key: "elencos", path: "/elenco", label: "Elencos", global: false, anywhere: true },
] as const;

const SQUAD_KEYS = new Set<string>(NAV_SQUAD.map((item) => item.key));

export type ScoutSection =
  | (typeof NAV_SCOUT)[number]["key"]
  | (typeof NAV_SQUAD)[number]["key"];

type Props = {
  active: ScoutSection;
  subnav?: ReactNode;
  /** Hub global (/) — links de scout exigem liga no contexto. */
  hubMode?: boolean;
};

export function ScoutTopbar({ active, subnav, hubMode = false }: Props) {
  const league = useLeagueOptional();
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const [leagueMenuOpen, setLeagueMenuOpen] = useState(false);
  const contextRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!leagueMenuOpen) return;
    function onDocClick(event: MouseEvent) {
      if (!contextRef.current?.contains(event.target as Node)) setLeagueMenuOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setLeagueMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [leagueMenuOpen]);

  function switchHref(target: LeagueInfo) {
    const rest = pathname.replace(/^\/[^/]+/, "") || "/";
    const base = leaguePath(target.id, rest);
    return hasSeasonArchive(target.id) ? withSeasonQuery(base, league?.season ?? "2026") : base;
  }

  function navHref(item: { key: string; path: string; global: boolean; anywhere?: boolean }) {
    if (item.global) return item.path;
    // Elencos: sempre a mesma URL de entrada — o app dedicado decide a liga.
    if (SQUAD_KEYS.has(item.key)) return ELENCOS_ORIGIN;
    if (hubMode || !league) return item.anywhere ? item.path : "/";
    return league.href(item.path);
  }

  /**
   * Na ficha (/{liga}/posicao/{família}?atleta=…), Comparar e Panorama abrem já com o
   * atleta selecionado (Panorama sorteia os eixos). A URL da ficha muda a cada clique na
   * lista, então o destino é montado no clique, não no render.
   */
  function athleteJump(item: { key: string; path: string }, event: ReactMouseEvent<HTMLAnchorElement>) {
    if (item.key !== "comparar" && item.key !== "scatter") return;
    if (!league || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    const match = pathname.match(/^\/[^/]+\/posicao\/([^/?#]+)/);
    if (!match) return;
    const params = new URLSearchParams(window.location.search);
    const athlete = params.get("atleta");
    if (!athlete) return;
    const next = new URLSearchParams();
    next.set("a", athlete);
    const season = params.get("temporada");
    if (season) next.set("temporada", season);
    if (item.key === "scatter") next.set("eixos", "aleatorio");
    event.preventDefault();
    router.push(`${league.href(`${item.path}/${match[1]}`)}?${next.toString()}`);
  }

  function renderLinks(
    items: readonly { key: string; path: string; label: string; global: boolean; anywhere?: boolean }[],
  ) {
    return items.map((item) => {
      const disabled = !item.global && !item.anywhere && (hubMode || !league);
      const isActive = item.key === active;
      const external = SQUAD_KEYS.has(item.key);
      return (
        <Link
          key={item.key}
          href={disabled ? "#" : navHref(item)}
          target={external ? "_blank" : undefined}
          rel={external ? "noopener noreferrer" : undefined}
          onClick={disabled ? (event) => event.preventDefault() : (event) => athleteJump(item, event)}
          className={[
            isActive ? "active" : "",
            disabled ? "topbar-link-muted" : "",
            external ? "topbar-elencos-btn" : "",
          ].filter(Boolean).join(" ")}
          aria-current={isActive ? "page" : undefined}
          aria-disabled={disabled ? true : undefined}
          title={disabled ? "Escolha uma competição no início" : external ? "Abrir o app SADA-Elencos" : undefined}
        >
          {item.label}
          {external ? <i className="fa-solid fa-arrow-right topbar-elencos-icon" aria-hidden="true" /> : null}
        </Link>
      );
    });
  }

  const leagueInfo = league ? getLeague(league.leagueId) : undefined;
  const showContext = !hubMode && league != null;
  // Logo da competição (Brasileirão e estaduais); sem arquivo, cai na sigla.
  const contextLogo = league != null ? leagueInfo?.logo : undefined;
  // Outras séries da mesma temporada: arquivo existe nas ligas com snapshots
  // publicados (Brasileirão A/B/C + estaduais Nv1–Nv3); na atual valem todas.
  const switchOptions = league
    ? LEAGUES.filter(
        (item) =>
          item.id !== league.leagueId &&
          (league.isCurrentSeason || hasSeasonArchive(item.id)),
      )
    : [];

  return (
    <div className="scout-topbar-wrap">
      <header className="scout-topbar scout-topbar-compact">
        <Link href="/?intro=1" className="scout-brand" aria-label="SADA | Scout — abertura">
          <SiteLogo variant="stacked" className="scout-header-logo scout-header-logo-stacked" height={40} />
        </Link>

        <nav className="topbar-links topbar-links-primary" aria-label="Seções de scout">
          {renderLinks(NAV_SCOUT)}
        </nav>

        <nav className="topbar-links topbar-links-squad" aria-label="Elencos e times sombra">
          {renderLinks(NAV_SQUAD)}
        </nav>

        {showContext ? (
          <div
            ref={contextRef}
            className={["topbar-context", league!.isCurrentSeason ? "" : "topbar-context-archive"].filter(Boolean).join(" ")}
            title={
              league!.isCurrentSeason
                ? `${league!.name} — temporada ${league!.season}`
                : `Arquivo ${league!.season}`
            }
          >
            {contextLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={contextLogo} alt="" className="topbar-context-logo" />
            ) : (
              <span className="topbar-context-brand" aria-hidden="true">
                {league!.brand}
              </span>
            )}
            <span className="topbar-context-text">
              <span className="topbar-context-name">{league!.name}</span>
              <span className="topbar-context-season">
                {league!.isCurrentSeason ? `Temporada ${league!.season}` : `Arquivo ${league!.season}`}
              </span>
            </span>
            {switchOptions.length ? (
              <button
                type="button"
                className="topbar-context-arrow"
                aria-label="Trocar de série mantendo a temporada"
                aria-expanded={leagueMenuOpen}
                onClick={() => setLeagueMenuOpen((open) => !open)}
              >
                <i className={`fa-solid fa-chevron-${leagueMenuOpen ? "up" : "down"}`} aria-hidden="true" />
              </button>
            ) : null}
            {leagueMenuOpen ? (
              <div className="topbar-context-menu" role="menu" aria-label="Outras séries">
                {switchOptions.map((item) => (
                  <Link
                    key={item.id}
                    href={switchHref(item)}
                    className="topbar-context-menu-item"
                    role="menuitem"
                    onClick={() => setLeagueMenuOpen(false)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={item.logo} alt="" className="topbar-context-logo" />
                    <span className="topbar-context-menu-name">{item.name}</span>
                    <span className="topbar-context-menu-season">
                      {league!.isCurrentSeason ? league!.season : `Arquivo ${league!.season}`}
                    </span>
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </header>

      {subnav ? <div className="scout-subnav">{subnav}</div> : null}
    </div>
  );
}
