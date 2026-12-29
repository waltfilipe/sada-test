"use client";

import { useEffect, useState } from "react";
import { hasRoleFit, ROLE_COLORS, type RoleFit } from "@/lib/roleFit";

function Stars({ n, label }: { n: number | null; label: string }) {
  if (n == null) return <span className="rolefit-stars is-empty">—</span>;
  return (
    <span className="rolefit-stars" aria-label={`${label}: ${n} de 5 estrelas`} title={`${n} de 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <i key={i} className={`fa-solid fa-star${i <= n ? " on" : ""}`} aria-hidden="true" />
      ))}
    </span>
  );
}

function MiniPitch({ pts }: { pts: RoleFit["pts"] }) {
  return (
    <svg className="rolefit-pitch" viewBox="0 0 105 68" role="img" aria-label="Posição média em cada jogo">
      <g className="rolefit-pitch-lines">
        <rect x="1" y="1" width="103" height="66" />
        <line x1="52.5" y1="1" x2="52.5" y2="67" />
        <circle cx="52.5" cy="34" r="9.15" />
        <rect x="1" y="13.85" width="16.5" height="40.3" />
        <rect x="87.5" y="13.85" width="16.5" height="40.3" />
      </g>
      {pts.map(([x, y, role], i) => (
        <circle
          key={i}
          cx={1 + x * 1.03}
          cy={1 + (100 - y) * 0.66}
          r={1.9}
          fill={ROLE_COLORS[role] ?? "#8b9bb0"}
          className="rolefit-dot"
        >
          <title>{role}</title>
        </circle>
      ))}
      <text x="101" y="64.5" className="rolefit-pitch-dir" textAnchor="end">
        ataque →
      </text>
    </svg>
  );
}

export function RoleFitCard({ league, season, playerId }: { league: string; season: string; playerId: string }) {
  const [fit, setFit] = useState<RoleFit | null>(null);
  const enabled = hasRoleFit(league, season);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setFit(null);
    fetch(`/api/role-fit?league=${league}&season=${season}&pid=${encodeURIComponent(playerId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => alive && setFit(data))
      .catch(() => alive && setFit(null));
    return () => {
      alive = false;
    };
  }, [enabled, league, season, playerId]);

  if (!enabled || !fit) return null;
  const total = fit.dist.reduce((sum, d) => sum + d.n, 0) || 1;

  return (
    <div className="player-card rolefit-card">
      <div className="profile-card-head">
        <span className="section-label">Perfil · Função</span>
        <span className="profile-card-head-hint">Protótipo</span>
      </div>

      <div className="rolefit-block">
        {fit.profiles.map((p) => (
          <div key={p.p} className="rolefit-row rolefit-row-profile">
            <span className="rolefit-name">
              <b>{p.p}</b>
              <small>Perfil</small>
            </span>
            <Stars n={p.st} label={p.p} />
          </div>
        ))}
      </div>

      <div className="rolefit-sub">Funções do perfil</div>
      <div className="rolefit-block">
        {fit.roles.map((r) => (
          <div key={r.r} className="rolefit-row">
            <span className="rolefit-name">
              <span>{r.r}</span>
              <small>{r.fm}</small>
            </span>
            <Stars n={r.st} label={r.r} />
          </div>
        ))}
      </div>

      <div className="rolefit-sub">
        Função exercida <span>· {fit.games} jogos na Série A 2026</span>
      </div>
      <div className="rolefit-bar" aria-hidden="true">
        {fit.dist.map((d) => (
          <span key={d.r} style={{ width: `${(100 * d.n) / total}%`, background: ROLE_COLORS[d.r] }} />
        ))}
      </div>
      <ul className="rolefit-dist">
        {fit.dist.map((d) => (
          <li key={d.r}>
            <i style={{ background: ROLE_COLORS[d.r] }} aria-hidden="true" />
            <span className="rolefit-dist-name">{d.r}</span>
            <b className="tabular">{Math.round((100 * d.n) / total)}%</b>
            <Stars n={fit.all[d.r]?.st ?? null} label={d.r} />
          </li>
        ))}
      </ul>
      <MiniPitch pts={fit.pts} />
      <p className="rolefit-foot">
        Cada ponto é a posição média num jogo, colorida pela função detectada. Estrelas = quão bem ele executa a
        função, contra a posição na liga (5★ top 10%).
      </p>
    </div>
  );
}
