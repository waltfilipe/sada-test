# SADA Scout — notas do projeto

## Cadeia de identidade de atletas (cross-temporada)

`player_id` é posicional por temporada — **nunca** use como join entre anos.
O join canônico é `athlete_id` (`ath-XXXXXX`), emitido uma vez e imutável.

Ordem da cadeia (rode nesta sequência após rebuilds de dados):

0. `python scripts/stamp_sofascore_ids.py` — carimba `sofascore_id`,
   `birth_date` (AAAA-MM-DD) e `full_name` nas linhas (players/family/profiles)
   de toda liga+temporada com CSV defensivo SofaScore: casamento um-para-um por
   clube (time do atleta no CSV) + nome (curto/SofaScore/completo) + minutos +
   ano de nascimento (≥2 anos de diferença veta; margem <3 = sem id). Segundo
   passe para transferidos (clube Wyscout = clube atual, SofaScore = clube da
   competição; ex.: Miraíma, Vitória × São Bernardo): linha e id ainda sem par, mesmo
   ano de nascimento, minutos ≥80% e nome ≥90 de similaridade, único nos dois sentidos. Lê os
   CSVs e perfis do `sofascore-download` (`SOFASCORE_DIR`, padrão
   `../sofascore-download`: `estaduais/<slug>/<ano>/defensive.csv`, pastas
   legado de `competicoes.json`, `perfis/sofascore-players.json`) + os
   `*_defensive.csv` da raiz. O id carimbado vale mais que o do heatmap
   (by_pid por slug de nome ancorava homônimo de outro time). Efeitos na
   cadeia: âncora SS das pessoas do grafo; linha fora do grafo liga ao atleta
   pelo id SS quando a âncora é limpa (um dono, dono com um único id SS,
   nascimento compatível — `ss_link_owner`/`ss_link_ok`); atletas
   só-estaduais agrupam por tm **ou** id SS (chave `ss:{id}` sem tm).
   Audit: `birth-date-conflict`, `ss-id-split` (atleta com 2+ ids SS =
   homônimos fundidos), `ss-anchor-collision` grafo×grafo (mesmo id SS em 2
   pessoas = atleta partido); homônimos com nascimento completo ou id SS
   distintos saem da fila `homonym-collision`.

1. `python scripts/build_cross_season_projection.py` — resolve `person_key`
   (nome+ano±1, cadeia de clubes, tm_id como partição dura) → `persons.json`,
   `models.json`, enriquece `cross_season` nas famílias/perfis.
   **Trava física**: um tm_id reivindicado só vale como âncora se a altura da
   linha for compatível com o perfil TM (cache de elencos; ≥5cm de divergência
   = âncora de homônimo → rebaixada para "não ancorada" no split). Faixas de
   altura disjuntas (>4cm) bloqueiam junção por clube e o merge de temporadas
   disjuntas. `pin_person` continua acima de qualquer trava (verdade humana).
2. `python scripts/build_people.py` — consolida `people.json` (âncoras
   Transfermarkt/SofaScore por pessoa). Pessoa sem tm no grafo cujas linhas
   estaduais (ligadas a ela) trazem um único tm não disputado ganha esse tm
   como âncora (`tm_source: "estadual"`, `engine/est_identity.py`) — bloqueado
   se qualquer linha/foto já aponta outro tm ou o físico da linha diverge do
   perfil TM (≥4cm / ≥3 anos, régua do `anchor-physique`).
3. `python scripts/build_athlete_registry.py` — reanexa/emite `athlete_id`
   (estável por person_key, depois âncoras tm/ss) → `athletes.json`;
   warnings de âncoras conflitantes entram em `_meta.warnings` (fila de revisão).
   Também cria os **atletas só-estaduais**: linhas est-* sem identidade com
   tm verificado (backfill_tm_by_competition / by_club_history), agrupadas
   por tm (nascimento ±1, altura ±4, físico compatível com o perfil TM, sem
   tm repetido na mesma liga+temporada) → pessoas `tm:{id}` em
   `est-people.json` (fora do `people.json`, que segue só o grafo A/B/C).
   Se o atleta depois aparece numa série nacional com o mesmo tm, o
   `athlete_id` é reanexado pela âncora tm (sem duplicar).
3.5 `python scripts/reconcile_tm_anchors.py` — tm_id deve ser único:
   quando 2+ pessoas carregam o mesmo tm_id, o dono é decidido pelo cache
   de elencos (`data/transfermarkt-squads.json`): nascimento + clubes onde
   o tm_id apareceu. Perdedores ganham override `tm_unanchor` (honrado por
   build_people.py) e o bloco transfermarkt errado some das linhas (foto
   errada junto). Homônimos legítimos → `distinct_pairs` (audit ignora).
3.6 `python scripts/reconcile_tm_rows.py` (`--dry-run --show N` para ver) —
   mesma invariante **linha a linha**, em todas as ligas (o 3.5 só vê as
   pessoas do grafo; est-*, serie-d e linhas via `row_athlete` escapavam).
   Para cada tm em linhas de 2+ atletas, o dono é o grupo de id SofaScore
   que mais casa clube×ano/nascimento com o cache de elencos; linha com
   outro id SS, físico divergente do grupo (nasc ≥2 / altura ≥4cm) ou nome
   sem token em comum → `row_unanchor` + `row_tm_foreign` (linha → tm
   alheio; apply_athlete_ids tira o bloco depois do cartão canônico, que
   o repunha em atletas fundidos). Mesmo tm + mesmo id SS em 2 atletas
   (atleta partido) → `row_athlete` no dominante; pessoa do grafo que
   perdeu todas as linhas do tm → `tm_unanchor`. Depois: passos 2–4 e rode
   de novo até o dry-run zerar (converge na 2ª passada). Resíduo esperado
   (~35 tm): atletas partidos sem id SS para provar a fusão.

4. `python scripts/apply_athlete_ids.py` — grava `athlete_id`/`person_key` em
   `players.json`, `family-*.json` e `profiles/` de **todas** as ligas
   (estaduais/D/MLS casam por `tm_id` verificado).
4.5 `python scripts/apply_cross_season_non_graph.py` — propaga o bloco
   `cross_season` (histórico + previsões ridge da projeção de minutos) da
   linha nacional corrente do atleta para suas linhas fora do grafo
   (est-*, serie-d, mls-next-pro) via `athlete_id`. Sem isso, atletas como
   Lucas Mila (Série C 2026 + Goiano 2026) projetam só com o prior do
   pool estadual, ignorando o histórico nacional.
5. `python scripts/audit_identity.py` — fila de revisão de identidade
   (homônimos fundidos, âncoras ss erradas, fusões de trajetória) →
   `data/cross-season/identity-audit.json`. Resolva os achados em
   `identity-overrides.json` e re-rode os passos 2–4.
   Checagens físicas: `height-spread` (±5cm entre linhas do atleta),
   `anchor-physique` (linha vs altura/nascimento do perfil TM da pessoa —
   aponta a linha mal ancorada) e `position-mismatch` (linha cuja família é
   par improvável com a dominante do atleta — localiza a linha errada).

Scripts de reparo (`repair_persons_by_tm.py`, `resolve_tm_disputes.py`,
`fix_heatmap_identity.py`) reescrevem `persons.json` — depois deles, rode de
novo os passos 2–4.

Correções humanas vivem em `data/cross-season/identity-overrides.json`
(versionado): `merge_people` (person_key → canônico), `pin_athlete`
(person_key → athlete_id), `pin_person` (liga/temporada/player_id →
person_key — força de pessoa **no grafo**, contrapartida do `row_athlete`
para splits que a inferência não resolve; linhas pinadas não são absorvidas
pelo merge de temporadas disjuntas), `row_athlete` (liga/temporada/player_id →
athlete_id, splits de linha). O registro sempre respeita overrides.

`athletes.json` nunca reutiliza ids: pessoas desaparecidas ficam `active:false`.

## Projeção de minutos (`lib/minuteProjection.ts`)

Shrinkage bayesiano (μ = ridge do histórico, senão média da divisão/perfil).
Backtest: `python scripts/backtest_minute_projection.py` (reserva em S que virou
regular em S+1, sem vazamento; réplica Python do TS — mantenha as constantes em
sincronia) → `data/cross-season/projection-backtest.json`. Resultado 2022–26: a
projeção erra o percentil seguinte só ~2,5 pts menos que "todo mundo mediano".
Por isso:
- `MIN_EVIDENCE_WEIGHT` (0,25): sem histórico e peso médio da amostra abaixo
  disso → não projeta (`projectionStatus` = "insufficient", chip "Sem base para
  projetar"; PDF/scatter ficam com o número real).
- Faixa mostrada = central 25–75% (`BAND_Z`) × `BAND_CALIBRATION` (2,3):
  cobre 50% no backtest. A 10–90% calibrada (fator 2,6) era larga demais para
  leitura (p3–p95). Rode o backtest de novo se mudar o modelo.
- Na tela a projeção é faixa de percentil + origem por métrica
  ("58% do atleta · 42% histórico do atleta"); selos nunca vêm do projetado.
- Botão de projeção (`canProject`): só abaixo de 40% dos minutos
  (`PROJECTION_BUTTON_MAX_PCT`); PDF e scatter aplicam sozinhos abaixo de 50%
  (`isProjectionEligible`).

## Heatmap (`PlayerHeatmap.tsx`)

Densidade gaussiana (σ 3,2 m) normalizada pelo P99,8 das células ocupadas,
gama 1,0; rampa transparente até 14% da referência, amarelo a partir de ~30%,
laranja/vermelho nos picos. Meio-termo calibrado no olho: a versão antiga
(máximo + gama 1,45) deixava atletas que circulam com uma mancha só; P99 +
gama 0,75 pintava o campo inteiro. Conferir em meia que circula (Gustavo
Neves, RBB 2026) e em zagueiro (João Victor, Mirassol 2026) ao mexer.

## GPS — velocidade máxima média

`avg_top_speed` em `physical_run` = média da máxima de cada jogo com 45+ min (3+ jogos), ao lado da máxima no popup GPS,
no PDF e no Comparar. Tem percentil e posição (`percentiles/ranks.avg_top_speed`: mesma
posição, 270+ min, só quem tem a média); no popup GPS o cartão alterna Máxima × Média
(barra de percentil de cada uma). Dados antigos: `python scripts/apply_avg_top_speed_pct.py`
(refaz a conta a partir do `physical_run` das linhas). Sai do CSV por partida:
`python scripts/apply_run_to_site.py --league <liga> --run-csv <arquivo>_run.csv`.

## Cartão canônico (nome + foto por atleta)

Identidade resolvida não basta: nome e foto também são propriedades do
atleta, não da linha. `scripts/engine/identity_display.py`
(`sync_row_presentation`) é a camada de apresentação, chamada por
`apply_athlete_ids.py` em **toda** linha com identidade:

- `name_display` — nome de exibição canônico quando difere do nome cru da
  fonte. Fonte: override `display_name` (person_key → nome de guerra, ex.:
  `name:joao vitor|2004|0` → "Dantas") aplicado em `build_people.py` →
  `person.display_name`. `name` nunca é sobrescrito (chave de match/busca);
  no site `data.server.ts#withDisplayName` promove `name_display` a `name`
  na fronteira e preserva o cru em `name_raw` (matchers usam
  `name_raw ?? name`).
- foto **tudo-ou-nada**: a foto canônica da pessoa vai para todas as linhas
  do atleta. Fontes provadas: `person.photo`, override `canonical_photo`
  (person_key → url), `athletes.json` com tm **não disputado**, ou foto de
  linha cuja âncora prova ser dele (tm da linha = tm da pessoa, tm que
  resolveu o atleta, `/photos/{ss_id}` nas âncoras `person.sofascore`).
  Sem canônica: só se remove foto provadamente estranha (CDN TM com outro
  tm_id, /photos/{ss} fora das âncoras) — o resto fica e o audit aponta.

Fotos SofaScore: `python scripts/sync_sofascore_photos.py` baixa a foto de
todo `sofascore_id` carimbado (CDN público, retomável) para `photos/{id}.*`
+ `photos/manifest.json` (404 = sem foto; hash repetido = silhueta). Em
`apply_athlete_ids.py` a foto SS é a reserva do cartão canônico quando o
atleta tem um único id SS (2+ = provável fusão), e linha ainda sem foto
recebe a do próprio id SS. Rode depois do stamp e antes do passo 4.

Audit (etapa 5) cobre a camada: `name-divergence` (nomes divergentes sem
override → fila de sugestão), `photo-coverage` (foto em parte das linhas),
`photo-mismatch` (foto provadamente alheia).

`scripts/disambiguate_names.py` (`--apply`) — desambigua homônimos
confirmados: para cada atleta em `homonym-collision`, grava `display_name`
quando o nome curto do TM difere do cru ("Nathan" → "Nathan Pelae" — nome
real, vai pra tela) senão `identity_label` com qualificador estável
"Nome (posição)" / "Nome (posição, n.AAAA)" / "Nome (clube)" — **backend
only**: fica na linha para auditoria/curadoria/exports e **nunca** é
renderizado (o site só promove `name_display`). Nunca inventa sobrenome e
nunca usa âncora disputada. Depois rode build_people + apply_athlete_ids.

## Ano de nascimento nas temporadas arquivadas

O "Idade" do Wyscout é a idade **na data da exportação**. As planilhas
`wyscout/historical/serie-*` (A/B/C 2022–2025) foram exportadas em 2025, então
`build_historical_seasons.py` usa `HIST_AGE_REFERENCE_YEAR = 2025`
(`age_reference_year` em `load_players_dataframe`/`build_league`; padrão 2026).
Calibrado por idade + nascimento SofaScore do mesmo atleta. Snapshots gerados
antes disso: `python scripts/fix_archived_birth_year.py` (−1 ano, marca
`birth_year_reference` no meta.json, idempotente), depois stamp + cadeia 2–5
(sem o passo 1, para manter os `person_key`). Exportação nova de temporada
arquivada: confira o ano de referência antes de rodar o builder.

## Aspectos em temporadas arquivadas nacionais

`apply_restructured_aspects.py` cobre só a raiz das ligas (temporada corrente)
e os estaduais. As seasons arquivadas de A/B/C (`data/serie-X/seasons/AAAA`)
têm modo próprio: `--hist` (opcional `--hist-filter serie-c`) — espelha os
inputs de `build_historical_seasons.py` (xlsx + csv defensivo por temporada,
pool da própria temporada) e regera só o bloco `aspects` dos family-*.json.
**Rode `--hist` sempre que a estrutura de aspectos mudar**, senão as fichas
arquivadas ficam com o layout antigo dos blocos de stats.

## xProgressão (`xprog`)

`python scripts/apply_xprog.py` — após rebuilds de dados (junto de
`apply_pass_distance.py`). Regressão OLS por liga + temporada + família
(zagueiros/laterais/meio-campistas/extremos): passes progressivos/90 esperados a partir
de passes/90, % passe e passes/90 do time (proxy de posse; média ponderada por
minutos, sem goleiros). Grava `xprog` {actual, expected, delta, delta_pct, …}
em `family-*.json` + `profiles/` (liga corrente, sub-ligas de estaduais e
`seasons/<ano>` de A/B/C). Casamento por (nome, clube **ou** clube do período).
Exibido no popup "Raio-X do passe" (`PassTendencies.tsx`, antes "Tendências e xProg").

## Risco e valor do passe (xPass + xPV)

1. `python scripts/train_xpass_positions.py --engine <clone do xpv-xp_site>/backend`
   — treina **um xPass por posição** (goleiros, zagueiros, laterais,
   meio-campistas, atacantes) nos ~2,8 mi de passes SofaScore de 10 ligas
   europeias 2025/26 + Copa 2026 (CSVs em `backend/*.csv`), sem cruzamentos.
   O SofaScore só marca a linha (G/D/M/F): zagueiro × lateral sai da origem
   dos passes no jogo (mediana |y−40| ≥ 23 m = lateral; distribuição bimodal,
   vale em 22–24 m) — `engine/xpass_positions.py`. Validação em 20% dos jogos
   contra o xPass original (só meio-campistas): calibração real×esperado
   dentro de 0,3 p.p. em toda posição (o original errava −6,6 p.p. em
   atacantes e +4,3 em zagueiros) e AUC igual ou melhor. Modelos em
   `data/pass-value/models/` (+ `xpass-meta.json`).
2. `python scripts/apply_pass_value.py --engine <...>/backend` (sem `--engine`
   só reaplica `data/pass-value/serie-a-2026.json`) — Série A 2026
   (coleta de coordenadas v2 `nacionais/serie-a/2026/acoes.jsonl`, minutos do
   `partidas.jsonl`; até dez/2026 vinha do `PassBR26_updated/season_all.csv`):
   - **Acerto acima do esperado** = real − xPass da posição, **sem
     cruzamentos**; cruzamento vira card à parte (acerto real, faixa de
     Wilson 80% e média da posição — não encolhe, a variação entre atletas é
     quase só ruído).
   - **xPV** (Model 4 do xpv-xp_site): valor do destino de cada passe certo
     (raridade origem→destino na referência global europeia × progresso ×
     acessibilidade).
   - **Passe de perigo** (substituiu os "passes de impacto" em dez/2026):
     passe certo com xKP ≥ corte fixo europeu (P96 ≈ 0,136). xKP = chance de
     o passe virar passe-chave, `python scripts/train_xkp.py --engine …`
     (`engine/xkp.py`, ~2,3 mi de passes certos europeus, AUC 0,96 em 20% dos
     jogos) → `models/xkp.joblib` + `xkp-meta.json` (corte). Estudo (Série A
     235 jogos + Série B 380 jogos 2026): 42–44% viram finalização (impacto:
     5–6%), pega 60–62% dos passes-chave (15–17%) e 83% das assistências
     (20%); prevê os passes-chave da outra metade da temporada com r≈0,69
     (impacto: ≈0). O impacto antigo media progressão no meio-campo e tinha
     corte relativo (~7% em qualquer liga). Também no bloco: tentativas de
     perigo/90 com as erradas (o número mais estável, r≈0,82) e o acerto nelas
     encolhido para a posição (oscila, r≈0,37), soma de xKP/90 e progressão
     difícil/90 (avança 20 m+ com xPass < 0,85; leitura dos zagueiros, mais
     estável que o impacto para eles). Tudo com bola rolando.
   - **Encolhimento** (bayes empírico por família do site): ajustado =
     média + τ²/(τ²+se²)·(bruto − média), faixa 80%. O rótulo
     "acima/abaixo da média da posição" só aparece quando a faixa inteira
     fica de um lado; senão "na média da posição".
   - **Série B 2026** (`--league serie-b`; sem `--league` roda as duas): os
     passes saem da coleta de coordenadas v2 (`nacionais/serie-b/2026/acoes.jsonl`,
     só jogos v2, que separam certo/errado; minutos do `partidas.jsonl`) →
     `data/pass-value/serie-b-2026.json`. A Série A usa a mesma fonte desde a
     recoleta v2 (dez/2026: correlação 0,88–0,99 com o `season_all.csv` antigo
     em todas as métricas, 593 atletas contra 509). Liga nova = uma entrada em
     `LEAGUES` no script.
   Bloco `pass_value` em family-*/profiles da Série A e da Série B, casado por
   `sofascore_id` (50+ passes; `low_sample` abaixo de 100 passes ou 450 min).
   No popup "Raio-X do passe" (`PassTendencies.tsx`): aba "Risco e valor"
   com gráfico em dispersão (leituras Risco × valor, Perigo × precisão,
   Tentativas × acerto; quadrantes pela mediana, extremos rotulados, nome no
   hover) ou enxame na liga (8 métricas, ranking na posição).

## Heatmaps por temporada (SofaScore)

- Temporada corrente: `apply_heatmaps_to_site.py` (CSV defensivo BR26).
  Linha com `sofascore_id` carimbado e sem mapa (atleta transferido: clube Wyscout ≠
  clube SofaScore, o casamento por nome+clube falha) → `python scripts/apply_heatmaps_by_ss.py`
  (Série A/B corrente; só preenche, nunca troca mapa existente). Rode depois do stamp + cadeia.
- Temporadas arquivadas: `apply_heatmaps_season.py --league X --season Y
  --source <dir>` — resolve identidade por `sofascore_player_id` do registro
  (fallback: nome único dentro da temporada; homônimos ambíguos são pulados),
  embute `heatmap` na linha de `players.json` + `family-*.json`, grava storage
  em `data/heatmaps/seasons/{liga}-{temp}/` e estampa a âncora
  `sofascore["{liga}/{temp}"]` em `people.json`/`athletes.json`
  (`build_people.py` relê esse diretório em rebuilds).
- Exibição é gated por `meta.heatmaps_enabled` da temporada.
- Estaduais (est-<slug>, um por campeonato): CSVs defensivos SofaScore em
  `BRE26NV{1,2,3}_defensive.csv` (merge por ex-nível, filtrado por
  `Campeonato` na attach) + `PAUA2{22..25}_defensive.csv` (A2 histórico).
  `BRE26_defensive.csv` é o merge completo usado pelo hub `estaduais`.
- `build_est_championships.py` — estaduais como ligas individuais: cada
  campeonato (est-paulista-a1 ... est-copa-paulista) tem pool multi-ano
  próprio (percentis/notas/perfil comparados entre todas as temporadas
  disponíveis, 22–26). Saída: `data/est-<slug>/` (temporada mais recente) +
  `seasons/{ano}`. A tela inicial agrupa por nível só visualmente
  (`ESTADUAIS_LEVELS` em `lib/estaduaisHub.ts`). Depois do build:
  `link_est_championship_athletes.py` + cadeia de identidade.
  Normalização por temporada: métricas defensivas SofaScore mudaram de
  definição entre gerações de scrape (total_clearance/90 ~+40% em 25–26,
  ball_recovery em queda). Em pools multi-ano, `compute_family_metrics`
  cria `{col}__ys` (z por temporada, amostra qualificada do próprio ano)
  para interception_won/total_clearance/outfielder_block/ball_recovery;
  `numeric_col`/`_num_col`/`_ss_*`/`year_scaled_col` leem a variante, e os
  `_axis_z` das hierarquias usam `zscore_by_season` (pool_reference.py).
  Valores exibidos continuam crus; razões/somas por-90 (m4, ações sem
  bola) usam `_raw_ss_*` e são normalizadas só no percentil.
  Heatmaps de estadual: `apply_heatmaps_to_site.py --league est-nvX --csv
  <csv do campeonato> --source-dir <pasta onlyheatmaps>` — depois conferir
  ss_ids duplicados em `data/heatmaps` (colisões de homônimos) e rodar a
  cadeia 2–4 para estampar as âncoras.
- Heatmaps dos estaduais por campeonato (est-<slug>, raiz + seasons):
  `python scripts/apply_heatmaps_est.py --slug baiano [--slug paulista-a2]
  [--anos 2022-2026]` — lê `sofascore-download/estaduais/<slug>/<ano>/
  heatmaps/{ss_id}.json` e casa **só** pelo `sofascore_id` carimbado
  (rode `stamp_sofascore_ids.py` antes); grava `heatmap` em players/
  family, storage em `data/heatmaps/seasons/{liga}-{ano}/`, liga
  `meta.heatmaps_enabled` e rotula a competição (o coletor grava
  "Brasileirão Série A" no JSON). Ligas com mapa entram em
  `HEATMAP_ESTADUAIS` (`lib/leagues.ts`). Depois: cadeia 2–4.
  Estadual novo: copie `estaduais/<slug>/<ano>/defensive.csv` para
  `sofascore/estaduais/<slug>-<ano>_defensive.csv`, rode stamp →
  `apply_restructured_aspects.py --est <slug>` → `apply_heatmaps_est.py`
  → `sync_sofascore_photos.py` → cadeia. Clube com nome diferente entre
  Wyscout e SofaScore (sigla/nome antigo: AEA, ECUS, ABECAT Ouvidorense =
  Agro EC) zera o carimbo do clube — inclua em `SS_CLUB_ALIASES`
  (`engine/sofascore.py`; USAC = União Suzano AC no A3). Alagoano e
  Potiguar 2026 e Paulista A3 2022–2025: o SofaScore não tem stats de
  jogador (coleta volta vazia).
  Notas/posição por partida de estadual: `python -u allmatch/fetch_match_ratings.py
  --liga paulista-a3 --anos 2026` (chave de `estaduais` em competicoes.json →
  `estaduais/<slug>/<ano>/partidas.jsonl`), depois stamp (lê esses jsonl
  para a nota média) e `apply_match_ratings.py --liga est-paulista-a3`.
- `apply_estadual_competition.py` — carimba `competition` ("Paulista A2",
  "Catarinense"...) em players/family/profiles das ligas est-nv* + hub;
  rode após rebuild dos níveis. O campo rotula a competição real do atleta
  no site e nos reports (percentis seguem contra o pool do nível).
- `apply_discipline_to_site.py` — injeta bloco `discipline` (faltas/90,
  amarelos, vermelhos + médias do pool por família) em family-*/players/
  profiles de todas as ligas e temporadas; alimenta o modal "Disciplina"
  do hero. Match por nome+clube (nunca por nome sozinho). Fontes:
  `wyscout/2026/{liga}-pt*.xlsx`, `wyscout/2026/estaduais/{slug}.xlsx`
  (est-* corrente), `wyscout/historical/{liga}-{ano}.xlsx` e
  `wyscout/historical/estaduais/{slug}-{ano}.xlsx` (est-* arquivado).
  Rode após rebuilds de dados — o bloco não é gerado pelo builder.
- `apply_hist_profile_grades.py` — letras de perfil contra o pool multi-anual
  ponderado da liga (temporada mais antiga = peso 1 … mais recente = N).
  Recupera o z do composto via `z = 2.5·atanh((nota−6.5)/1.85)`, ajusta μ/σ
  ponderados por slug e grava `cluster.hist[slug] = {z, pct, grade}` +
  `hist_pool` (referência) em family-*/players/profiles (root + seasons).
  O site usa `archetypeGrade` (lib/profileShares.ts): hist primeiro,
  fallback = rank na temporada. Caveat: a nota gravada já tem specialty_floor,
  truncando a cauda esquerda do eixo do arquétipo — para referência exata,
  persistir `m8_final_<slug>` no build. Rode após rebuilds de dados.
- `build_estadual_historical_seasons.py` — temporadas arquivadas dos
  estaduais: sincroniza os xlsx por campeonato (Desktop `Estaduais/` →
  `wyscout/historical/estaduais/{comp}-{ano}.xlsx`, já com `Campeonato`
  carimbado) e roda `build_league` por (nível, ano) →
  `data/{est-nv*}/seasons/{ano}` + stamp `competition`. `--only est-nvX/AAAA`
  para um build só. Nv3 histórico tem só Paulista A3; Nv4 histórico tem só
  Copa Paulista (2022-2025, fontes em `Estaduais/Outros/` — ela saiu de
  `EXCLUDED_COMPETITIONS` e virou campeonato Nv4 em `COMPETITION_LEVEL`).
  Atenção: "Paranaense 2022.xlsx" é na verdade a elite do Paranaense 2023
  (o "… CERTO.xlsx" é o 2022 real) — o mapeamento está no SOURCES do script.
  Depois dos builds: `apply_xprog.py` e `apply_pass_distance.py` já cobrem
  os snapshots estaduais; `backfill_tm_by_club_history.py` cobre est-nv* e
  resolve tm_id por elenco/ano (join → `athlete_id` via `apply_athlete_ids`).
- Reports multi-liga: `/api/athlete-rows` devolve linhas por liga+temporada;
  ligas fora do grafo de pessoas (est-nv*, serie-d) entram pelo `athlete_id`
  carimbado via âncora tm/ss verificada (ver `NON_GRAPH_LEAGUES` em
  `lib/athleteRows.server.ts`).

## PDF — páginas do analista

`AnalystSheet` (`components/position/profile/PlayerReport.tsx`) gera **duas** páginas
A4 no fim do relatório (por isso `totalPages = ... + 2`): (1) resumo do analista
(identidade + KPIs, síntese em tom de scout, leitura estatística, números por
temporada) e (2) "Encaixe tático". A síntese vem de `lib/reportInsights.ts`
(`story` = manchete + parágrafos com `**destaque**`; a redação varia de forma
estável por atleta via seed do nome). O encaixe vem de `lib/tacticalFit.ts`,
modelo em duas camadas: **funções** com os nomes das funções **com bola do
Football Manager 27** (PT traduzido + `fm` = nome oficial em inglês, mostrado
ao lado no PDF: "Zagueiro construtor · Ball-Playing Centre-Back", "Volante
entre zagueiros · Half Back", "Ponta invertido · Inside Forward", "Atacante
de corredor · Channel Forward"...; o FM27 não tem Líbero — o central do trio
é o "Advanced Centre-Back") pontuadas por afinidade
de perfil + percentis por bloco + percentis de métricas específicas + GPS; e
**slots por esquema** (4-3-3 / 4-2-3-1 / 4-4-2 / 3-5-2 / 3-4-3 / 4-1-2-1-2 /
3-4-2-1), cada um listando as funções que cabem nele — o card mostra a função
em que o atleta renderia melhor NAQUELE desenho (o nome muda por esquema).
Funções com `gate` são **adaptações de posição** (lateral defensivo → zagueiro
pelo lado na linha de 3; lateral ofensivo driblador → ponta; extremo com volume
defensivo → ala; volante alto e forte no alto → zagueiro; zagueiro construtor →
volante; atacante driblador → atacante pelo lado): só entram se o critério
(percentis/altura) passa e o score ≥ `CROSS_MIN`; aparecem no máximo 1× entre
os esquemas (card âmbar "Adaptação") e 1× entre as funções. `move` = movimento
típico da função (delta no campinho) → seta tracejada no card + legenda.
**Sem bola (FM27)**: cada slot tem um tipo de vaga (`oop`: cb, wcb, fb, wb, dm,
cm, am, w, wm, st) e `OOP_ROLES` lista as funções sem bola do FM27 por vaga
(pressão, cobertura, proteção, recompõe, "saída" para o contra-ataque); o card
e cada função da lista mostram "Sem bola · …" com a de maior leitura. Peso
negativo = leitura inversa (funções de saída pedem pouco volume defensivo);
função sem nenhum dado do atleta não concorre (atacantes não têm bloco
defensivo: decidem finalização, drible, aéreo e GPS). Fonte dos nomes:
listas FM27 (footballgpt.co/fm/fm27/roles, dez/2026) — confira no jogo se
algum nome mudar em patch.
Métricas casam por `aspect` (rótulo PT do aspecto, estável entre idiomas);
`buildInsights` filtra aspectos fora da família avaliada (temporadas curtas em
outra posição não contaminam). A síntese usa `ACTIONS` (aspecto → ação em
campo) e a função do encaixe como sujeito da manchete.
Ajustar função/slot = editar `FAMILIES` nesse arquivo.
Página com `overflow:hidden`: após mexer no layout, conferir que
`.player-report-body` não tem scrollHeight > clientHeight.

## Verificação

- `npx tsc --noEmit` — typecheck
- Dev: `npx next dev -p 3310`
- Metadados de scrape `*_run.done.json` ficam fora do git.

## Bloco Paulista A2 multi-ano (est-paua2) — DESATIVADO

Removido do site (duplicava linhas do Nv2 na ficha/PDF). Scripts mantidos
para reativação: build_paua2_pool.py + link_paua2_athletes.py. Para voltar:
rebuild, recolocar em ESTADUAIS_LEAGUE_IDS/LEAGUES/ARCHIVE_LEAGUES/
NON_GRAPH_LEAGUES e no hub.

`build_paua2_pool.py` — piloto de campeonato-estadual próprio: pool de
percentis/perfis = Paulista A2 2022-2026 inteiro (não por temporada).
Gera `data/est-paua2/` (2026) + `data/est-paua2/seasons/{2022..2025}`,
xProg e distância por ano. Depois: `link_paua2_athletes.py` (propaga
athlete_id das linhas est-nv2 por nome+clube+nasc na mesma temporada →
`row_athlete`), `apply_athlete_ids.py`.
O builder ja replica o bloco `transfermarkt` (foto/valor/url) das linhas
est-nv2 equivalentes — atleta sem enriquecimento TM proprio herda da linha
do nivel. Rótulo do pool: `poolName` em
`lib/leagues.ts` ("Paulista A2 · 2022–26").
Ordenação da aba Posição: ligas `est*` ordenam por minutagem; nacionais
por rating (`PositionScoutPage.tsx`).

## Big Board (colocação na ficha)

**Oculta na ficha desde dez/2026**, enquanto o cálculo é ajustado: `SHOW_BIG_BOARD` em
`lib/bigBoard.server.ts`.

A faixa abaixo do cabeçalho da ficha (`BigBoardStrip.tsx`) mostra o nível na régua da
Série A e a colocação do atleta no Big Board, na liga e na posição. Dados:
`data/big-board/ranks.json` (`lib/bigBoard.server.ts`, só temporada atual), **gerado no
SADA-Elencos** por `python scripts/build_big_board.py` — não editar à mão. Rode lá depois
de mudar nota, minutos ou identidade e publique os três repositórios. Atleta com menos de
600 min em 2026 não tem colocação. Método e ligas de cada Série: README do SADA-Elencos.

## Ideias pendentes

### Ideia 1 — Perfil posicional via heatmap (ofensividade/interioridade)

Agregar por liga+temporada, a partir dos pontos do heatmap SofaScore
(`heatmap.points`, eixos: x = direção de ataque 0→100, y = largura):
`{avancoX, campoAdv%, tercoFinal%, interior%, lado}` por atleta +
percentil dentro da família+liga+temporada (piso ~300 pontos).
Usos: "atuou mais avançado que X% dos zagueiros da liga" (ofensividade),
"recebeu por dentro" para extremos (meia-ponta vs ponta aberto),
detecção de linha de 3 por time (3 zagueiros titulares + dispersão lateral)
para reforçar encaixe "Zagueiro pelo lado". Sempre relativo ao pool da
liga/temporada (heatmap mede jogador+time). Temporadas sem heatmap: omite.
Ref.: análise Castán — Sport B24 x=36.9 (top ~15% zagueiros da liga);
Cruzeiro A23 x=34.7 (mediana); detectou linha de 4 no Cruzeiro 2023.

## Mapa de ações (coordenadas SofaScore)

1. Coleta (no `sofascore-download`, depois do `partidas.jsonl` da liga):
   `python -u allmatch/fetch_action_coords.py --liga serie-a --anos 2026` —
   um `rating-breakdown` por atleta com minutos → `<grupo>/<liga>/<ano>/acoes.jsonl`
   (passes/cruzamentos e conduções com início→fim, ações defensivas e dribles).
   Fila de todas as ligas/anos: `bash allmatch/fila_acoes.sh`. Pausa de 1 s entre
   chamadas: com 0,3 s o SofaScore devolve **403 "challenge"** depois de ~1 h; o
   coletor para e espera 20–60 min a cada bloqueio. Nunca rode duas coletas juntas.
   Coletado: Série A 2026 (380 jogos, v2 — recoleta concluída em 14/12/2026) e
   Série B 2026 (380 de 384, v2), dez/2026. A v1 **não separa certo/errado** — o SofaScore omite `outcome`
   no erro e a v1 lia ausente como certo. Refazer com `--atualizar` (v2 corrige; a
   linha nova é acrescentada e vale mais). Fila lenta A+B (3 s por chamada, só o
   que falta): `bash allmatch/fila_acoes_ab.sh`.
2. `python scripts/build_action_maps.py --engine <xpv-xp_site>/backend` → `data/action-maps/{liga}-{ano}/{ss}.json`
   (jogo a jogo) + `index.json` (`ss` → nº de jogos; `ath` → athlete_id → ss pela
   âncora `sofascore["{liga}/{ano}"]` de athletes.json, para linha sem
   `sofascore_id`). Rode de novo após a cadeia de identidade.
   Leituras (`engine/action_insights.py`, dez/2026): cada passe ganha xPass da
   posição, xPV (só com `--engine` e jogo v2), xKP e o padrão (0–4); cada
   condução, o xT ganho (grade Markov top-5 16×12 interpolada,
   `data/pass-value/models/xt-top5-16x12.json`); cada drible, o xT do local.
   Bloco `ins` por atleta: 5 maiores padrões de passe (k-means em
   origem+destino dos passes tentados de bola rolando, k = n/30 entre 6 e 16)
   e números/90 (valor das conduções, conduções para a área, dribles no terço
   final, ações defensivas, altura média) com percentil na família do xPass
   (450+ min na liga+temporada). Passe errado com menos de 3 m = bloqueado na
   saída (fim gravado onde parou) — fora dos destaques.
2.5 `python scripts/apply_action_aspects.py` — stats da ficha tirados do mapa
   (Série A e B 2026): "Conduções para Área" (/90, fora → dentro da área; só
   meias ofensivos e atacantes — na tela vira linha do cartão "Progressão"),
   "Conduções Progressivas ao Campo Ofensivo" (/90, régua das conduções 15/10/5 m, do próprio
   campo para o adversário; zagueiros, laterais e meio-campistas) e "Conduções
   Progressivas ao Terço Final" (/90, de fora para dentro do terço final; laterais e
   meio-campistas) — as duas no mesmo cartão (a antiga "Distância da Condução
   Progressiva" saiu dos dados em dez/2026), `withProgressionGroup` em `lib/aspectStatSections.ts`, usado na ficha, nas
   comparações e no PDF) e "1v1 Ofensivo no Terço Final" (/90 + % certos como
   eficiência, abaixo de "1v1 - Ofensivo"; sem zagueiros; certos só de jogos v2,
   exige 70%+ dos jogos do atleta em v2 e 8+ dribles). Percentil na família do
   site (450+ min). Rode após rebuilds
   de dados ou do mapa (o builder não gera esses itens).
3. Site: botão "Mapa de ações" no cartão do mapa de calor
   (`ActionMapModal.tsx`, `/api/action-map`), só para ligas+temporadas em
   `ACTION_MAP_SEASONS` (`lib/actionMap.ts`) — acrescente lá cada coleta nova.
   Layout (dez/2026): coluna à esquerda com o jogo, os tipos (com os recortes
   aninhados no tipo ativo) e os números (linha + barra de percentil); campo à
   direita; setas finas (haste + ponta pequena, sem brilho).
   Abas: Padrões de passe (5 caminhos mais repetidos), Passes em destaque
   (mais difíceis acertados/tentados, maior valor, mais perigosos — top 10),
   Conduções e dribles (progressivas — com /90, distância média e metros rumo ao
   gol/90 no `ins` —, mais valiosas, para a área, dribles em zona de valor;
   dribles e conduções progressivas **por 100 passes recebidos** — o que o
   atleta faz quando a bola chega, sem o efeito do volume —, com os passes
   recebidos/90 do Wyscout da temporada corrente casados por nome+clube →
   `sofascore_id` em `build_action_maps.py#receptions_by_ss`; temporada sem
   planilha fica sem a leitura),
   Defesa (desarme, interceptação, rebatida, bloqueio, recuperação com
   marcador próprio + altura média) e Todas as ações (camadas).
   Jogo com `no_outcome` esconde acerto e filtros certo/errado. Passe progressivo =
   régua Wyscout (30/15/10 m); **condução progressiva = 15/10/5 m** (próprio campo /
   cruzando o meio / ataque; dez/2026 — `is_progressive_carry`/`isProgressiveCarry`, mais
   perto do volume que o Wyscout conta, r≈0,91). Mudou a régua? `python scripts/apply_carry_rule.py`
   refaz `carry_prog_*` nos mapas gravados sem o motor do xPV, depois
   `apply_action_aspects.py` + `build_action_links.py`. Escanteios ficam fora de
   progressivo/terço final.
4. Bússola de passes (aba do mapa de ações e "Comparar mapas" no Comparar):
   `python scripts/build_pass_zones.py` (depois do `build_action_maps.py`) →
   `data/action-maps/{liga}-{ano}/zones.json` = média por família do xPass (450+ min)
   nas 12 zonas (4 faixas × 3 corredores) × 8 direções + 4 quadrantes (`q`; `qp` só
   progressivos) + números da zona; a API
   anexa como `zref`. `lib/passZones.ts` refaz a conta do atleta no cliente com as
   mesmas regras (sem escanteios/saída do meio; acerto só jogos v2; xPass e "acima do
   esperado" sem cruzamentos) — mude os dois juntos. Desenho em `PassCompass.tsx`:
   campo verde listrado, um polar por zona com 4 setores (frente, direita, trás, esquerda
   do time; tamanho = parcela, cor = atleta ÷ média <0,8 · 1,25 · 1,6 → verde-claro,
   creme, amarelo, laranja), arco tracejado = média; alternância "Passes | Progressivos"
   (o polar conta só os progressivos e o filtro das setas acompanha); clique na zona →
   passes dela + tabela.
   No Comparar (`CompareMapsModal.tsx`) a zona clicada abre em todos os campos; cada
   atleta contra a média da própria liga (externo = `ext_league`, temporada corrente).
5. Finalizações (aba do mapa de ações): coleta no `sofascore-download` —
   `python -u allmatch/fetch_shotmap.py --liga serie-a --anos 2026` (`event/{id}/shotmap`, 1 chamada
   por jogo, lê o `partidas.jsonl`) → `finalizacoes.jsonl/.csv`; depois
   `python -u allmatch/build_shot_context.py --liga serie-a --anos 2026` (placar refeito chute a chute →
   `contexto_atletas.csv`/`contexto_times.csv`). No site: `python scripts/build_shot_maps.py` →
   `data/action-maps/{liga}-{ano}/shots.json` (a API anexa como `shots`; desenho em `ShotMap.tsx`).
   O shotmap vem espelhado nos dois eixos em relação ao mapa (x/y = 100 − valor; conferido contra o fim
   das assistências). Leituras: finalizações/90, xG/90, xG por chute, gols − xG sem pênaltis, xG com o
   jogo 0 a 0 (por 90 min em campo no 0 a 0), gols decisivos (empatou ou pôs à frente) e gols que
   valeram pontos (gol da vitória +2, gol que fixou o empate +1); percentil na família do xPass (450+ min).
   Coletado: A e B 2022–2026 (Série B 2022–2024 sem xG no SofaScore); o site só mostra as temporadas
   de `ACTION_MAP_SEASONS`.
   Ficha (meias ofensivos e atacantes): `python scripts/apply_shot_aspects.py` (depois do
   `build_shot_maps.py`) grava no card "Finalizações" quatro linhas em `extra_metrics` — Gols − xG sem
   pênaltis, xG/90 com o jogo 0 a 0, gols decisivos e gols que valeram pontos (valor + percentil na
   família do site, 450+ min, + linha de apoio `note`). `extra_metrics` fica fora de `sub_metrics` de
   propósito: não entra na nota da seção nem no selo do card. Rode de novo após rebuilds de dados.

5. Ligações entre ações (dez/2026): `python scripts/build_action_links.py` → `data/action-maps/{liga}-{ano}/links.json`
   e duas linhas na ficha (`extra_metrics`). A coleta não traz ordem nem minuto, mas as coordenadas encaixam no mesmo
   jogo: fim da condução = ponto do chute (1,5 m), ponto da bola ganha = início da condução ou do passe seguinte.
   Precisão contra o acaso (jogo seguinte do atleta): conduções → finalização 96–98%, recuperações → progressão 97–98%,
   dribles → finalização 81–93% (só na linha da condução que virou chute; raro, vira contagem, sem percentil).
   Índices apontam para `games[].a` e `shots.s`: rode depois dos passos 2 e 4 e após rebuilds de dados. No mapa:
   "Conduções e dribles › Viraram finalização" e "Defesa › Viraram progressão".

## Match logs por partida (Transfermarkt performance-game)

`python scripts/build_match_logs.py` — baixa o histórico de partidas de cada
tm_id presente nas linhas do site (`GET tmapi-alpha.../player/{id}/performance-game`)
e grava `data/match-logs/{tm_id}.json` compacto (só 2022+, sem "not in squad",
chaves falsy omitidas — ~15KB/atleta). Servido por `/api/match-log?tm=` e
exibido no popup "Histórico da Temporada" do hero (gráfico de barras min/jogo
com titular/sub/banco, gols, assistências e cartões, filtro por competição).
O modal exclui Copa do Brasil (BRC) e Copa Sul-Sudeste (CSUS) — filtro no
front (EXCLUDED_COMPS em MatchLogModal.tsx), os dados seguem nos arquivos.
Lesões: `GET /player/{id}/injury` do tmapi (mesma rodada do build; cache raw
`{tid}.injuries.json`) vira `inj` no match-log — s/e (datas), n (nome EN),
mg (jogos perdidos), d (dias). Tradução EN→PT-BR e filtro de não-lesões
(Rest/Fitness) em MatchLogModal.tsx. Cobertura TM é comunitária: ligas
menores podem ter histórico incompleto.
Cache cru em `data/match-logs/raw/` (gitignored — 2,5GB); re-rodar com cache
fresco (<5 dias) só recompacta. Nomes de competições/clubes ficam em
`competitions.json`/`clubs.json` no mesmo diretório.
Campos por jogo: d, cid/comp, rd, min, xi, in/out, g/a, yc, rc, yrc, opp, sc, v, st.

### Notas e posição por partida (SofaScore)

1. Coleta (no `sofascore-download`): `python -u allmatch/fetch_match_ratings.py
   --liga serie-a --anos 2022-2026` — 2 chamadas por jogo (`event/{id}/lineups`
   → nota, minutos, formação, ordem no XI, reserva; `event/{id}/average-positions`
   → x/y médio no jogo + substituições). Saída retomável
   `nacionais/<liga>/<ano>/partidas.jsonl`.
2. `python scripts/stamp_sofascore_ids.py` — lê também os `partidas.jsonl`
   (temporada completa, com nota) para carimbar `sofascore_id` e
   `sofascore_rating` (média) nas linhas.
3. `python scripts/apply_match_ratings.py --liga serie-a` — função por jogo
   (`engine/match_roles.py`: formação + ordem no XI; reserva herda a função de
   quem saiu; x: 0 próprio gol→100, y: 0 direita→100 esquerda) →
   `data/match-ratings/{ss_id}.json` (jogo a jogo) + `by-tm.json` e bloco
   `match_positions` nas linhas (players/family/profiles).
   - Ligas cobertas: Série A/B/C 2022–2026 (`--liga serie-a --liga serie-b
     --liga serie-c`). Série C 2022: o SofaScore só tem escalação (sem minutos,
     nota ou posição) — fica sem dado.
   - `by-tm.json` liga cada tm só aos ids SofaScore do atleta dono dele (mais
     linhas); tm com 2+ atletas = âncora a revisar (o script conta).
   - `/api/match-log` junta a nota/função a cada jogo do TM pela data (±1 dia)
     **e** pela competição (serie-a→BRA1, serie-b→BRA2/BR2P, serie-c→BRA3):
     fileira de letras por jogo (sem nota numérica nem linha) e tooltip no
     "Histórico da Temporada".
   - Exibição sem nota numérica: `lib/matchGrades.ts` converte a nota em letra
     F…A+ (régua única — A/B/C têm a mesma distribuição; A+ ≥8,3 · A ≥7,8 ·
     B+ ≥7,4 · B ≥7,1 · C+ ≥6,85 · C ≥6,6 · D ≥6,3) e calcula a consistência
     (jogos de 45+ min, ≥6): piso P10 / típico mediana / teto P90 em letras,
     perfil Constante · Regular com picos · Variação normal · Oscila para
     baixo · Imprevisível (pico = teto−típico e queda = típico−piso contra
     P35/P75 da posição) e índice 0–100 (desvio com as pontas presas ao
     piso/teto, contra os decis da posição — um jogo isolado não infla).
     Pico/queda só viram perfil quando superam o outro lado em ≥0,15 e os
     jogos confirmam: "picos" pede 1+ jogo A; "oscila" pede mais jogos D/F
     (<6,6) que jogos A (≥7,8). Cortes: ~98 mil atuações (temporadas com 6+
     jogos de 45+ min, A/B/C 2022–26); parcelas ≈ constante 28% · picos 13% ·
     normal 38% · oscila 10% · imprevisível 10%. Recalibrar se a coleta mudar.
   - Histórico pelo SofaScore: nas competições sem Transfermarkt
     (`LEAGUE_TM_COMPS` vazio — Paulista A2/A3/A4, Copa Paulista) ou atleta sem
     tm, o popup chama `/api/match-log?ss={id}&lg={liga}`
     (`getSofascoreMatchLog`, data/match-ratings/{ss}.json): minutos, nota,
     função, gols, assistências, cartões, entrada/saída e banco. Requer a coleta
     v2 (`fetch_match_ratings.py`, 3 chamadas/jogo: lineups + average-positions +
     incidents; `--atualizar` refaz jogos do formato antigo; temporada sem stats
     é pulada após 5 jogos vazios). Estaduais com TM também ganham a letra por
     jogo (junção TM×SofaScore por data + `LEAGUE_TM_COMPS`).
   - Totais do "Histórico da Temporada" (minutos, gols, assistências) vêm da
     ficha (Wyscout, prop `seasonStats`) quando não há filtro de competição;
     jogos, titular e cartões seguem do TM.
   - "Histórico da Temporada" mostra só a competição da ficha aberta
     (liga lida da URL `/[liga]/posicao/[família]` → `LEAGUE_TM_COMPS`);
     Paulista A2/A3/A4 e Copa Paulista não existem no TM (histórico vazio).
   - PDF (página "Encaixe tático"): com ≥3 jogos, "Onde jogou" (até 3 funções
     por minutos, nota média, formação mais comum, campinho com a posição média
     de cada jogo) substitui "Esquemas indicados" (projeção, que vira fallback).
     Vaga no esquema: `apply_match_ratings.py` grava `match_positions.shapes`
     (até 3 por linha) = formação + vaga no XI do SofaScore (reserva herda a vaga
     de quem saiu) com rótulo de lado quando a função se repete
     (`engine/match_roles.py#slot_info`: "Volante pela direita" no 4-2-3-1,
     "Meio-campista pela esquerda" no 4-3-3, "Atacante pela direita" no 4-4-2)
     + `pts` (posição média de cada vaga do time nesses jogos). O PDF desenha o
     esquema limpo da formação (`formationLayout`) com a vaga do atleta em
     destaque; sem `shapes` cai nos cards por função.

## Funções por posição (estrelas, dez/2026)

`python scripts/build_role_fit.py` (`--league X`, `--dry-run`) grava `role_fit = {fam, roles:[{r, st, pct}], best}`
em family-*.json (raiz + seasons) e profiles/ de toda liga. Rode após rebuilds de dados (lê `aspects`,
`xprog.team_p90` e `match_positions`). Cada família tem 5–6 funções com métricas essenciais e complementares
(percentis da ficha; `("inv", k)` = pouco de k): encaixe = 0,45·média(essenciais) + 0,25·média(complementares)
+ 0,30·min(essenciais). Volume defensivo/de passe ajustado à posse (zagueiros, laterais, meio-campistas;
meias ofensivos e atacantes sem ajuste); abertura/altura pela posição média por jogo. Estrelas = percentil
do encaixe contra a posição na liga em **todas as temporadas** (900+ min; estaduais 450+; linhas com
menos de 450/270 min ficam sem bloco): ≥90 → 5, ≥70 → 4, ≥40 → 3, ≥15 → 2. Sem GPS.
Funções: zagueiros (de saída, Stopper, posicional, posicional de saída, aberto), laterais (base, de
corredor, por dentro, Ala, apoiador), meio-campistas (Half-back, destruidor, protetor, armador recuado,
Box-to-box, médio ofensivo), meias ofensivos (extremo aberto, central de habilidade, central
de finalização, Camisa 10, Meia-atacante), atacantes (Falso 9, segundo atacante, sustentação, ruptura,
Camisa 9). Descrição/tradução de cada uma em `lib/roles.ts` — mude junto com o script.
Tela: ficha = mapa de calor → Perfil → Funções (`RoleStarsCard.tsx`) → estatísticas (`.profile-middle-pair`
em `zag-v2.css`). PDF: célula "Funções" (2 melhores) no perfil da 1ª página e, na página "Encaixe
tático", manchete com a melhor função, selo no campinho "Onde jogou" e a lista com estrelas no lugar das
funções FM27 (que seguem como reserva quando a linha não tem `role_fit`).

## Rating e perfis (dez/2026)

- **Perfis dos atacantes** (`engine/at_hierarchy.py`), no desenho por eixos das
  outras famílias: Finalizador (toques na área, xG/90, finalizações/90), Alvo
  (duelos aéreos **ganhos**/90) e Móvel (acelerações, corridas progressivas,
  dribles, recepções em profundidade); z de cada eixo re-padronizado; 2 eixos
  com z ≥ 0,75 = Híbrido com selo do par ("Finalizador Móvel", "Finalizador de
  Área", "Referência Móvel"); parcelas = softmax(z × 1,6). Eficiência de gol e
  criação ficam fora dos eixos (qualidade, não estilo). O modelo antigo
  (índice + 2 normalizado, rótulo por 3 pontos) deixava parcelas ~42/35/23 e
  30% dos atacantes com margem < 5 pontos.
- **Perfis dos extremos/meias ofensivos** (`engine/ex_hierarchy.py`, dez/2026): rótulo =
  eixo de maior z (Driblador, Meia Ponta, Ruptura); 2 eixos ≥ 0,30 = Híbrido. Se o maior
  eixo fica abaixo de 0,25, o rótulo ganha o qualificador "Equilibrado"
  (`cluster.archetype_label` = "Meia Ponta | Equilibrado"; `profile` segue "Meia Ponta")
  e as parcelas não recebem o bônus do perfil principal. Antes Meia Ponta exigia o mínimo
  e caía para o "menos pior" entre Ruptura e Driblador (Alan Patrick, Inter 2026: Ruptura
  com eixo −0,54). Tela: `profileDisplayName` (`lib/profileShares.ts`).
  Mesma regra em zagueiros, laterais e meio-campistas (`zag/lat/mc_hierarchy.py`): o
  Construtor deixou de exigir 0,25 com queda para o "menos pior", e zagueiro com todos os
  eixos negativos deixou de virar "Defensor de Área" por padrão — agora é o maior eixo +
  "Equilibrado" ("Construtor | Equilibrado", "Combativo | Equilibrado"). Atacantes têm
  regra própria (acima).
- **Rating** (`engine/profile_z_rating.py`): média dos z de cada perfil
  **ponderada pelas parcelas** (antes: só o perfil do rótulo — trocar de
  rótulo por 1 ponto mudava a nota em até 2) e ações certas no lugar de volume
  (duelos defensivos/aéreos ganhos, dribles certos, cruzamentos certos,
  finalizações no gol, passes certos; "A*B" em `METRIC_TO_COLUMNS`).
- **Rating v3** (dez/2026): (a) métricas redundantes dividem o peso dentro do
  perfil (`engine/metric_weights.py`: 1 / soma das correlações positivas na
  amostra com 15%+ dos minutos), na nota geral e nas notas de perfil; (b) duelos
  defensivos, aéreos e dribles somam a taxa de acerto encolhida pelo volume
  (`_rate_*`, prior de 25–40 ações na média da liga) e desarmes/interceptações/
  duelos defensivos são ajustados pela posse do time (`_padj` = "Interceções
  ajust. à posse" ÷ "Interseções/90" do Wyscout, mediana por equipe, 0,7–1,4);
  (c) o perfil construtor dos laterais conta criação (`criacao`: passes-chave +
  xA). O encolhimento por minutos já existia (`%Minutos` é fração: peso
  `%Minutos^0,4`). Na tela, a nota principal (lista, Comparar, ficha) é a
  **geral** (`positionRating` em `lib/scoutUi.ts`); antes era a do perfil
  classificado — para Híbrido, a maior das três, em escala mais aberta.
- **Régua única** (dez/2026): as notas de perfil também saem do
  `profile_z_rating.py` (sobrescreve `nota_*`/`rating_*`/`rank_*`/`rating_perfil`
  do tri-composto): `nota_k = 6,5 + 1,15·tanh(w·z_k/1,5)` e
  `geral = 6,5 + 1,15·tanh(w·Σ parcela_k·z_k/1,5)`, w = `%Minutos^0,4`. A geral
  fica sempre entre a menor e a maior nota de perfil. `apply_hist_profile_grades.py`
  recupera o z com as mesmas constantes (1,15 / 1,5). Zagueiros: `ratings.construcao`/
  `defesa` seguem do cálculo legado (só `perfil` e `cluster.ratings` mudaram).
- `python scripts/apply_rating_profiles.py` regrava perfil + rating em todas
  as ligas/temporadas/estaduais sem rebuild (casando por `player_id` + nome +
  clube; o resto da linha fica). `--compare x.csv` = antigo × novo sem gravar.
  Depois: `apply_hist_profile_grades.py`.

## Similaridade (`lib/crossLeagueSimilarity.ts`)

Percentis por liga+temporada → distância de Mahalanobis (covariância do pool) com
encolhimento por minutos. Pesos por métrica = peso do perfil (grupo do mesmo
arquétipo) × **assinatura do atleta de referência** (1 no P50, 2 no P30/P70, 3 no
P10/P90; `signatureWeights`), renormalizados para média w² = 1. Feature com o
mesmo valor de outra em 95%+ das linhas sai do modelo (`dropDuplicateFeatures` —
ex.: "Gols · volume/90" = "Gols e xG · Gols"). Testado (dez/2026) e descartado:
z-score no lugar do percentil (amplia gols/xG e puxa centroavantes de área para
atacantes móveis). A assinatura é assimétrica: pondera o que marca a referência.
Extras opcionais no seletor de stats: "Distância de passe", "Posicionamento (heatmap)" e
"Físico (GPS)" (`GPS_LABEL`: distância, corrida e alta intensidade em km/90, sprints/90,
velocidade máxima e máxima média; `physical_run` com 270+ min, só atletas com GPS). O pool
exportado ao outro site leva o resumo pronto em `gps_features`.

## Similares entre os sites SADA (Brasil ↔ Latam)

O modal de Similares busca também nas ligas do outro site (sada-test ↔
sada-latinoamerica). Cada site exporta o pool de uma posição + liga + temporada em
`/api/similar-pool?family=&league=&season=` (linha sem heatmap/cross_season/
match_positions e outros campos pesados; posicionamento do heatmap pré-calculado em
`position_features`, foto e ficha com URL absoluta) e a lista de ligas em
`/api/similar-pool?list=1`. No `/api/similar`, ligas `peer:<id>` no `to` buscam esse
pool (`lib/peerPool.server.ts`, cache de 6 h, 1 nova tentativa) e entram no ranking com
as ligas daqui — percentis na própria liga+temporada, mesma régua. `athlete_id`/
`person_key` remotos ganham prefixo `peer:` (registros independentes) e o próprio
atleta sai pelo id Transfermarkt. Hit remoto traz `site` + `external_url` (o modal
abre a ficha no outro site). Temporada que o outro site não tem = pool vazio.
Config (`lib/peerSite.ts`): `NEXT_PUBLIC_SADA_PEER_ORIGIN` = origem do outro site
(inlined no build — redeploy ao mudar); opcional `SADA_PEER_TOKEN` igual nos dois
(header `x-sada-peer`). Ligas exportadas: `exportLeagues()` em `peerPool.server.ts`.
Teste local: dois `next dev` (3311/3312) com a env apontando um para o outro.

## Comparar entre ligas e sites

Ficha → topo: Comparar e Panorama levam o atleta aberto (`?a=`; Panorama com
`eixos=aleatorio` sorteia X e Y). "Atributos (percentil)" tem as mesmas linhas de
"Todos os stats", em percentil na posição (`FamilyStat.percentile`); com atleta de outra
liga (`ext:`) o Comparar abre nesse modo, porque valor real não compara ligas.

Na busca de cada coluna do Comparar há um seletor de liga: "Esta liga", as outras
ligas deste site (`localLeagueOptions()` em `lib/peerSite.ts`) e as do outro site
(`peer:<id>`). Atleta de fora tem id `ext:<liga>|<player_id>` (vai na URL `a=/b=/c=`,
`lib/compareSources.ts`) e chega por `/api/compare-row` (linha completa, heatmap
compacto, ranks de perfil recalculados contra o pool da liga dele + `pool_size`;
`lib/compareExternal.server.ts`). Lista leve: `/api/compare-pool`. Do outro site, o
servidor lê `/api/compare-export` (mesmo token opcional `x-sada-peer`). Percentis
continuam os da liga de cada atleta (mesma régua dos similares). O jogador médio
(`media-*`) saiu do Comparar (`/api/avg-player` segue no ar, sem uso na tela).
GPS: bloco "Físico (GPS)" no fim da "Comparação completa" quando 2+ atletas têm
`physical_run` (valor real ou percentil na posição da própria liga).

## PDF — posição analisada (fichas adaptadas)

`python scripts/build_alt_positions.py` (`--league X`; padrão A, B e C) — atleta da temporada
corrente com 300+ min e 20%+ dos minutos numa segunda família (posição por jogo do SofaScore,
`match_positions.roles`) ganha `data/{liga}/alt-positions/{player_id}--{família}.json`: a linha
entra no pool da outra família (mesmas fontes do build) com percentis, aspectos, perfil e nota
contra os jogadores daquela posição, fora da amostra de referência (`exclude_reference` em
`compute_family_metrics`). Blocos de pós-build (mapa de ações, xProg, funções, risco do passe)
não existem na ficha adaptada. `getPlayerProfile` aceita o id `{player_id}--{família}`
(`/api/similar` e `/api/alt-position`). No menu do PDF, "Posição analisada" troca a ficha
principal, o pool e a família de todas as páginas (selo "Adaptado" no perfil). Rode após
rebuilds de dados.

Similares do outro site no PDF: só o mesmo nível (`peerLevelLeagues` em `lib/peerSite.ts`):
Série A ↔ primeiras de Argentina, Uruguai, Colômbia e Equador; B e C ↔ segundas desses países.

Níveis de adversário no Histórico ("Contra melhores, medianos e piores"):
`python scripts/build_opponent_tiers.py` → `data/match-ratings/standings.json` (pontos por jogo
de cada time na liga+temporada, dos jogos do SofaScore; terços = níveis). Rode após coletas.
