// Painel de monitoramento (página Indicadores) — estilo "TV": escuro, rodízio, relógio.
// Todos os números vêm ao vivo das camadas do ArcGIS.

// ===== CONTRATO: preencha quando tiver os dados =====
// fim:  data de término do contrato, "AAAA-MM-DD" (ex.: "2027-06-30"); null = prazo não informado
// meta: imóveis a aprovar no contrato; null = usa o total de imóveis da camada de cadastro
const CONTRATO = { fim: null, meta: null };
const RISCO_DIAS = 30; // previsão até 30 dias após o prazo = "em risco"; além disso = "atrasado"

const ROTATE_MS = 30000;
const REFRESH_MS = 5 * 60000;

const STATUS = [
  { v: "pendente", label: "Pendente", color: "#f26d6d" },
  { v: "impedimento", label: "Impedimento", color: "#f59e4b" },
  { v: "liberado_inspecao", label: "Liberado p/ inspeção", color: "#5aa9f5" },
  { v: "liberado_analise", label: "Em validação", color: "#f2c94c" },
];
const OTHER = "#7b8a85";
const APROV = "#4fd18b";

export async function mount(host, ctx) {
  const { q, vist, labelOf, esc, fmt, SQL } = ctx;
  const colorOf = (v) => STATUS.find((s) => s.v === v)?.color || OTHER;
  const nameOf = (v) => (labelOf("status_inspecao", v) !== v ? labelOf("status_inspecao", v) : STATUS.find((s) => s.v === v)?.label || v || "Sem status");

  host.innerHTML = `
  <div class="ind">
    <header class="ind-top">
      <img src="logo.png" alt="Effico Saneamento" class="ind-logo">
      <div class="ind-title">
        <h1>Monitoramento <em>PC 398</em></h1>
        <p>Cadastro comercial EMBASA · dados ao vivo do ArcGIS</p>
      </div>
      <div class="ind-dots" id="ind-dots"></div>
      <button type="button" class="ind-btn on" id="ind-rot">⟳ Rodízio ligado</button>
      <button type="button" class="ind-btn" id="ind-full" aria-label="Tela cheia">⛶</button>
      <a class="ind-btn" href="#home">↩ Voltar</a>
      <span class="ind-upd"><i></i><span id="ind-upd">carregando…</span></span>
      <div class="ind-clock"><b id="ind-hora"></b><span id="ind-data"></span></div>
    </header>

    <section class="ind-kpis" id="ind-kpis"></section>

    <div class="ind-screens">
      <section class="ind-screen ind-valor on" data-s="valor"><div id="valor-root" class="vl"></div></section>

      <section class="ind-screen ind-exec" data-s="exec">
        <div class="ex-top">
          <article class="ind-card ex-big" id="ex-and"></article>
          <article class="ind-card ex-big" id="ex-prev"></article>
          <article class="ind-card ex-big" id="ex-ritmo"></article>
        </div>
        <div class="ind-card ex-chart">
          <h2>Ritmo semanal <small>últimas 12 semanas</small></h2>
          <div class="ex-fig" id="ex-fig"></div>
          <div class="ind-legend"><span><i style="background:#4fd18b"></i>Aprovações</span><span><i style="background:#56d4c4"></i>Vistorias</span></div>
        </div>
        <div class="ex-side">
          <div class="ind-card" id="ex-gargalo"></div>
          <div class="ind-card" id="ex-risco"></div>
        </div>
      </section>

      <section class="ind-screen" data-s="geral">
        <div class="ind-card ind-map">
          <h2>Mapa dos imóveis <small id="ind-map-sub"></small></h2>
          <div class="ind-map-box" id="ind-map"></div>
          <div class="ind-legend" id="ind-legend"></div>
        </div>
        <div class="ind-card ind-att">
          <h2>Pede atenção
            <span class="ind-seg" id="ind-ord">
              <button type="button" class="on" data-o="tipo">Por tipo</button>
              <button type="button" data-o="antigos">Mais antigos</button>
            </span>
          </h2>
          <ul class="ind-list" id="ind-att"></ul>
        </div>
      </section>

      <section class="ind-screen" data-s="equipe">
        <div class="ind-card">
          <h2>Produção por cadastrista <small>imóveis por status da inspeção</small></h2>
          <div class="ind-team" id="ind-team"></div>
        </div>
        <div class="ind-card">
          <h2>Quadras com mais pendências <small>pendente + impedimento</small></h2>
          <div class="ind-quad" id="ind-quad"></div>
        </div>
      </section>
    </div>

    <footer class="ind-foot"><b>Resumo</b><div class="ind-tick"><span id="ind-tick"></span></div></footer>
  </div>`;

  const $ = (s) => host.querySelector(s);
  const screens = [...host.querySelectorAll(".ind-screen")];

  // ---------- relógio ----------
  const tickClock = () => {
    const d = new Date();
    $("#ind-hora").textContent = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const s = d.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
    $("#ind-data").textContent = s.charAt(0).toUpperCase() + s.slice(1);
  };
  tickClock();
  const clockTimer = setInterval(tickClock, 15000);

  // ---------- rodízio ----------
  let cur = 0, rotating = true, rotTimer;
  $("#ind-dots").innerHTML = screens.map((s, i) => `<button type="button" aria-label="Tela ${i + 1}" data-i="${i}"></button>`).join("");
  const show = (i) => {
    cur = (i + screens.length) % screens.length;
    screens.forEach((s, k) => s.classList.toggle("on", k === cur));
    host.querySelector(".ind").classList.toggle("exec", ["exec", "valor"].includes(screens[cur].dataset.s));
    host.querySelectorAll("#ind-dots button").forEach((b, k) => b.classList.toggle("on", k === cur));
  };
  const arm = () => { clearInterval(rotTimer); if (rotating) rotTimer = setInterval(() => show(cur + 1), ROTATE_MS); };
  $("#ind-dots").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { show(+b.dataset.i); arm(); } });
  $("#ind-rot").addEventListener("click", (e) => {
    rotating = !rotating;
    e.currentTarget.classList.toggle("on", rotating);
    e.currentTarget.textContent = rotating ? "⟳ Rodízio ligado" : "⟳ Rodízio desligado";
    arm();
  });
  $("#ind-full").addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });
  show(0); arm();

  // ---------- campos de data (controle de edição do serviço) ----------
  const dateField = (lyr, prefer) => {
    const ef = lyr.editFieldsInfo || {};
    const f = prefer === "create" ? ef.creationDateField || ef.editDateField : ef.editDateField || ef.creationDateField;
    return f || lyr.fields.find((x) => x.type === "date")?.name || null;
  };
  const qEdit = dateField(q, "edit");
  const vCreate = dateField(vist, "create");
  const days = (ms) => (ms ? Math.max(0, Math.floor((Date.now() - ms) / 86400000)) : null);
  const ts = (d) => { const p = (n) => String(n).padStart(2, "0"); return `TIMESTAMP '${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:00'`; };

  const statCount = (where, groupBy) => q.queryFeatures({
    where,
    groupByFieldsForStatistics: groupBy,
    outStatistics: [{ statisticType: "count", onStatisticField: q.objectIdField, outStatisticFieldName: "n" }],
  }).then(({ features }) => features.map((f) => ({ ...f.attributes, n: f.attributes.n ?? f.attributes.N ?? 0 })));

  // ---------- mapa ----------
  // Mesmo web map de cadastro do sistema (simbologia e extensão salvas nele)
  const mapEl = document.createElement("arcgis-map");
  mapEl.itemId = ctx.webmapId;
  mapEl.innerHTML = `
    <arcgis-zoom slot="top-left"></arcgis-zoom>
    <arcgis-home slot="top-left"></arcgis-home>
    <arcgis-expand slot="top-right" expanded expand-tooltip="Legenda">
      <arcgis-legend></arcgis-legend>
    </arcgis-expand>`;
  $("#ind-map").append(mapEl);
  mapEl.viewOnReady().catch((err) => { $("#ind-map").innerHTML = `<p class="ind-empty">Mapa indisponível: ${esc(err.message)}</p>`; });
  $("#ind-legend").hidden = true;

  // ---------- pede atenção ----------
  let attRows = [], attOrder = "tipo";
  const PRIO = { impedimento: 0, pendente: 1, liberado_analise: 2 };
  const TAG = { impedimento: ["IMPEDIDO", "#f59e4b"], pendente: ["PENDENTE", "#f26d6d"], liberado_analise: ["VALIDAR", "#f2c94c"] };
  const renderAtt = () => {
    const rows = [...attRows].sort((a, b) =>
      attOrder === "tipo" ? (PRIO[a.st] - PRIO[b.st]) || ((b.d ?? -1) - (a.d ?? -1)) : (b.d ?? -1) - (a.d ?? -1));
    $("#ind-att").innerHTML = rows.map((r) => {
      const [tag, c] = TAG[r.st] || ["—", OTHER];
      const why = r.st === "impedimento" ? "impedimento registrado" : r.st === "pendente" ? "aguardando inspeção" : "aguardando validação no escritório";
      return `<li style="--c:${c}">
        <span class="ind-tag">${tag}</span>
        <div><b>Mat. ${esc(r.mat ?? "—")}${r.quadra != null ? ` · Quadra ${esc(r.quadra)}` : ""}</b>
        <small>${esc(why)}${r.cad ? ` · ${esc(r.cad)}` : ""}${r.d != null ? ` · parado há ${r.d} dia${r.d === 1 ? "" : "s"}` : ""}</small></div>
        <span class="ind-age">${r.d != null ? `${r.d} d` : ""}</span></li>`;
    }).join("") || `<li class="ind-empty">Nada pede atenção agora.</li>`;
  };
  $("#ind-ord").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    attOrder = b.dataset.o;
    host.querySelectorAll("#ind-ord button").forEach((x) => x.classList.toggle("on", x === b));
    renderAtt();
  });

  // ---------- carga dos dados ----------
  const card = (k) => `<article class="ind-kpi" style="--c:${k.c}"><h3>${esc(k.t)}</h3><b>${k.big}</b>${k.bar != null ? `<i class="ind-bar"><i style="width:${k.bar}%"></i></i>` : ""}<p>${k.sub}</p></article>`;

  async function load() {
    const fields = [q.objectIdField, "matricula", "quadra", "cadastrista", "status_inspecao", qEdit].filter((f) => f && q.getField(f));
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const week = new Date(midnight.getTime() - 6 * 86400000);

    const [byStatus, total, aprov, vTot, vHoje, vSemana, att, team, teamAprov, quad] = await Promise.all([
      statCount("1=1", ["status_inspecao"]),
      q.queryFeatureCount({ where: "1=1" }),
      q.queryFeatureCount({ where: SQL.aprovado }),
      vist.queryFeatureCount({ where: "1=1" }),
      vCreate ? vist.queryFeatureCount({ where: `${vCreate} >= ${ts(midnight)}` }).catch(() => null) : null,
      vCreate ? vist.queryFeatureCount({ where: `${vCreate} >= ${ts(week)}` }).catch(() => null) : null,
      q.queryFeatures({ where: "status_inspecao IN ('pendente','impedimento','liberado_analise')", outFields: fields, returnGeometry: false, orderByFields: qEdit ? [`${qEdit} ASC`] : undefined, num: 80 }),
      q.getField("cadastrista") ? statCount("cadastrista IS NOT NULL", ["cadastrista", "status_inspecao"]) : [],
      q.getField("cadastrista") ? statCount(`cadastrista IS NOT NULL AND ${SQL.aprovado}`, ["cadastrista"]) : [],
      q.getField("quadra") ? statCount("status_inspecao IN ('pendente','impedimento')", ["quadra"]) : [],
    ]);

    const by = Object.fromEntries(byStatus.map((r) => [r.status_inspecao, r.n]));
    const pct = total ? Math.round((aprov / total) * 100) : 0;
    const oldest = att.features.reduce((m, f) => Math.max(m, days(f.attributes[qEdit]) ?? 0), 0);

    $("#ind-kpis").innerHTML = [
      { t: "Cadastros aprovados", c: APROV, big: `${fmt(aprov)}<small> de ${fmt(total)}</small>`, bar: pct, sub: `<em>${pct}%</em> dos imóveis do contrato` },
      { t: "Pendentes", c: "#f26d6d", big: `<span class="red">${fmt(by.pendente)}</span>`, sub: "aguardando inspeção em campo" },
      { t: "Liberados p/ inspeção", c: "#5aa9f5", big: fmt(by.liberado_inspecao), sub: "prontos para a equipe de campo" },
      { t: "Em validação", c: "#f2c94c", big: fmt(by.liberado_analise), sub: "aguardando conferência no escritório" },
      { t: "Com impedimento", c: "#f59e4b", big: fmt(by.impedimento), sub: oldest ? `o mais antigo parado há ${oldest} dias` : "imóveis sem acesso ou com problema" },
      { t: "Vistorias", c: "#56d4c4", big: fmt(vTot), sub: vHoje != null ? `${fmt(vHoje)} hoje · ${fmt(vSemana)} nos últimos 7 dias` : "vistorias prévias registradas" },
    ].map(card).join("");

    attRows = att.features.map((f) => {
      const a = f.attributes;
      return { st: a.status_inspecao, mat: a.matricula, quadra: a.quadra, cad: a.cadastrista, d: qEdit ? days(a[qEdit]) : null };
    });
    renderAtt();
    $("#ind-map-sub").textContent = `${fmt(total)} imóveis no cadastro`;

    // equipe
    const people = {};
    for (const r of team) {
      const p = (people[r.cadastrista] ??= { total: 0, s: {} });
      p.s[r.status_inspecao] = r.n;
      p.total += r.n;
    }
    for (const r of teamAprov) if (people[r.cadastrista]) people[r.cadastrista].aprov = r.n;
    const list = Object.entries(people).sort((a, b) => b[1].total - a[1].total);
    const max = Math.max(1, ...list.map(([, p]) => p.total));
    $("#ind-team").innerHTML = list.map(([name, p]) => `
      <div class="ind-row">
        <span class="ind-name">${esc(labelOf("cadastrista", name))}</span>
        <span class="ind-stack" style="width:${(p.total / max) * 100}%">${Object.entries(p.s).map(([st, n]) => `<i title="${esc(nameOf(st))}: ${fmt(n)}" style="flex:${n};background:${colorOf(st)}"></i>`).join("")}</span>
        <span class="ind-num">${fmt(p.total)}<small>${p.aprov ? ` · ${fmt(p.aprov)} aprov.` : ""}</small></span>
      </div>`).join("") || `<p class="ind-empty">Sem cadastrista informado.</p>`;

    const qs = quad.sort((a, b) => b.n - a.n).slice(0, 14);
    const qmax = Math.max(1, ...qs.map((r) => r.n));
    $("#ind-quad").innerHTML = qs.map((r) => `
      <div class="ind-row"><span class="ind-name">Quadra ${esc(r.quadra ?? "—")}</span>
      <span class="ind-stack" style="width:${(r.n / qmax) * 100}%"><i style="flex:1;background:#f26d6d"></i></span>
      <span class="ind-num">${fmt(r.n)}</span></div>`).join("") || `<p class="ind-empty">Nenhuma quadra com pendência.</p>`;

    // resumo rolando
    const top = list[0];
    const items = [
      `Aprovados: ${fmt(aprov)} de ${fmt(total)} (${pct}%)`,
      `Pendentes: ${fmt(by.pendente)}`,
      `Liberados p/ inspeção: ${fmt(by.liberado_inspecao)}`,
      `Em validação: ${fmt(by.liberado_analise)}`,
      `Impedimentos: ${fmt(by.impedimento)}`,
      `Vistorias: ${fmt(vTot)}${vHoje != null ? ` (${fmt(vHoje)} hoje)` : ""}`,
      top ? `Maior produção: ${labelOf("cadastrista", top[0])} com ${fmt(top[1].total)} imóveis` : "",
      qs[0] ? `Quadra com mais pendências: ${qs[0].quadra} (${fmt(qs[0].n)})` : "",
    ].filter(Boolean).map(esc).join("   •   ");
    $("#ind-tick").innerHTML = `${items}   •   ${items}`;

    await loadExec({ by, total, aprov }).catch((err) => { console.error(err); ctx.toast("Visão executiva: " + err.message); });

    $("#ind-upd").textContent = "atualizado " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    mapEl.map?.allLayers?.forEach((l) => l.refresh?.());
  }

  // ================= VISÃO EXECUTIVA =================
  const DAY = 86400000;
  const fmtDate = (d) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  const count = (lyr, where) => lyr.queryFeatureCount({ where }).catch(() => null);
  const between = (f, a, b) => `${f} >= ${ts(a)} AND ${f} < ${ts(b)}`;
  let weeks = [], chartObs = null;

  function drawChart() {
    const box = $("#ex-fig");
    if (!box || !weeks.length) return;
    const W = box.clientWidth, H = box.clientHeight;
    if (W < 50 || H < 50) return;
    const pad = { l: 44, r: 14, t: 14, b: 26 };
    const vals = weeks.flatMap((w) => [w.a ?? 0, w.v ?? 0]);
    const max = Math.max(4, ...vals);
    const x = (i) => pad.l + (i * (W - pad.l - pad.r)) / (weeks.length - 1);
    const y = (v) => H - pad.b - (v / max) * (H - pad.t - pad.b);
    const line = (k, c) => {
      const pts = weeks.map((w, i) => (w[k] == null ? null : [x(i), y(w[k])])).filter(Boolean);
      if (!pts.length) return "";
      const last = pts[pts.length - 1];
      return `<polyline fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round" points="${pts.map((p) => p.join(",")).join(" ")}"/>
        ${pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="${c}"/>`).join("")}
        <text x="${last[0] - 6}" y="${last[1] - 10}" fill="${c}" font-size="14" font-weight="700" text-anchor="end">${fmt(weeks[weeks.length - 1][k])}</text>`;
    };
    const ticks = [0, 0.5, 1].map((t) => Math.round(max * t));
    const step = W < 520 ? 3 : 2;
    box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Aprovações e vistorias por semana">
      ${ticks.map((t) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(t)}" y2="${y(t)}" stroke="#24352f"/><text x="${pad.l - 8}" y="${y(t) + 4}" fill="#9fb0a9" font-size="12" text-anchor="end">${fmt(t)}</text>`).join("")}
      ${weeks.map((w, i) => (i % step === (weeks.length - 1) % step ? `<text x="${x(i)}" y="${H - 6}" fill="#9fb0a9" font-size="12" text-anchor="middle">${w.label}</text>` : "")).join("")}
      ${line("v", "#56d4c4")}${line("a", "#4fd18b")}
    </svg>`;
  }

  async function loadExec({ by, total, aprov }) {
    const meta = CONTRATO.meta || total;
    const fim = CONTRATO.fim ? new Date(CONTRATO.fim + "T23:59:59") : null;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrow = new Date(today.getTime() + DAY);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const d14 = new Date(today.getTime() - 13 * DAY);

    // semanas: 12 janelas de 7 dias terminando hoje
    weeks = Array.from({ length: 12 }, (_, i) => {
      const end = new Date(tomorrow.getTime() - (11 - i) * 7 * DAY);
      const start = new Date(end.getTime() - 7 * DAY);
      return { start, end, label: start.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) };
    });

    const aguardVal = `status_inspecao = 'liberado_analise' AND (status_aprovacao IS NULL OR status_aprovacao <> 'aprovado')`;
    const [aprov14, aprovAntesMes, weekA, weekV, aguard, oldest, semPossib, zeroXY, dupl] = await Promise.all([
      qEdit ? count(q, `${SQL.aprovado} AND ${qEdit} >= ${ts(d14)}`) : null,
      qEdit ? count(q, `${SQL.aprovado} AND ${qEdit} < ${ts(monthStart)}`) : null,
      qEdit ? Promise.all(weeks.map((w) => count(q, `${SQL.aprovado} AND ${between(qEdit, w.start, w.end)}`))) : weeks.map(() => null),
      vCreate ? Promise.all(weeks.map((w) => count(vist, between(vCreate, w.start, w.end)))) : weeks.map(() => null),
      count(q, aguardVal),
      qEdit ? q.queryFeatures({
        where: "status_inspecao IN ('pendente','liberado_inspecao','impedimento','liberado_analise')",
        groupByFieldsForStatistics: ["status_inspecao"],
        outStatistics: [{ statisticType: "min", onStatisticField: qEdit, outStatisticFieldName: "mais_antigo" }],
      }).then(({ features }) => Object.fromEntries(features.map((f) => [f.attributes.status_inspecao, f.attributes.mais_antigo]))).catch(() => ({})) : {},
      q.getField("possibilidade_cadastro") ? count(q, `${SQL.aprovado} AND possibilidade_cadastro IS NULL`) : null,
      q.queryFeatureCount({ geometry: { type: "extent", xmin: -1, ymin: -1, xmax: 1, ymax: 1, spatialReference: { wkid: 4326 } }, spatialRelationship: "intersects" }).catch(() => null),
      q.getField("matricula") ? q.queryFeatures({
        where: "matricula IS NOT NULL",
        groupByFieldsForStatistics: ["matricula"],
        having: `COUNT(${q.objectIdField}) > 1`,
        outStatistics: [{ statisticType: "count", onStatisticField: q.objectIdField, outStatisticFieldName: "n" }],
      }).then(({ features }) => features.length).catch(() => null) : null,
    ]);
    weeks.forEach((w, i) => { w.a = weekA[i]; w.v = weekV[i]; });

    // 1. andamento
    const pct = meta ? (aprov / meta) * 100 : 0;
    const pctPrev = aprovAntesMes != null && meta ? (aprovAntesMes / meta) * 100 : null;
    const delta = pctPrev != null ? pct - pctPrev : null;
    $("#ex-and").innerHTML = `
      <h3>Andamento do contrato</h3>
      <b class="ex-num">${pct.toFixed(1).replace(".", ",")}<small>%</small></b>
      <i class="ind-bar ex-bar"><i style="width:${Math.min(100, pct)}%"></i></i>
      <p>${fmt(aprov)} de ${fmt(meta)} imóveis aprovados${CONTRATO.meta ? "" : " <span class='ex-note'>(meta = total do cadastro)</span>"}</p>
      ${delta != null ? `<p class="ex-delta ${delta > 0 ? "up" : ""}">${delta >= 0 ? "▲ +" : "▼ "}${delta.toFixed(1).replace(".", ",")} pontos neste mês</p>` : ""}`;

    // 2. previsão
    const restante = Math.max(0, meta - aprov);
    const ritmo = aprov14 != null ? aprov14 / 14 : null;
    let prevHtml;
    if (restante === 0) {
      prevHtml = `<b class="ex-date">Concluído</b><span class="ex-badge ok">Meta atingida</span>`;
    } else if (!ritmo) {
      prevHtml = `<b class="ex-date">—</b><span class="ex-badge bad">${ritmo === 0 ? "Sem aprovações em 14 dias" : "Sem data de edição na camada"}</span>`;
    } else {
      const prevista = new Date(today.getTime() + Math.ceil(restante / ritmo) * DAY);
      let badge = `<span class="ex-badge">Prazo do contrato não informado</span>`;
      if (fim) {
        const atraso = Math.round((prevista - fim) / DAY);
        badge = atraso <= 0 ? `<span class="ex-badge ok">No prazo · ${-atraso} dias de folga</span>`
          : atraso <= RISCO_DIAS ? `<span class="ex-badge warn">Em risco · ${atraso} dias após o prazo</span>`
          : `<span class="ex-badge bad">Atrasado · ${atraso} dias após o prazo</span>`;
      }
      prevHtml = `<b class="ex-date">${fmtDate(prevista)}</b>${badge}`;
    }
    $("#ex-prev").innerHTML = `<h3>Previsão de término</h3>${prevHtml}
      <p>${fim ? `Prazo: ${fmtDate(fim)} · ` : ""}faltam ${fmt(restante)} imóveis</p>`;

    // ritmo necessário x atual
    const diasAteFim = fim ? Math.max(1, Math.ceil((fim - today) / DAY)) : null;
    const necessario = diasAteFim ? restante / diasAteFim : null;
    const okRitmo = necessario != null && ritmo != null ? ritmo >= necessario : null;
    $("#ex-ritmo").innerHTML = `
      <h3>Ritmo de aprovação</h3>
      <b class="ex-num">${ritmo != null ? fmt(Math.round(ritmo)) : "—"}<small> /dia</small></b>
      <p>média dos últimos 14 dias</p>
      ${necessario != null ? `<p class="ex-delta ${okRitmo ? "up" : "down"}">Necessário: ${fmt(Math.ceil(necessario))}/dia para cumprir o prazo</p>` : `<p class="ex-note">Informe o prazo para ver o ritmo necessário</p>`}`;

    // 3. gráfico
    drawChart();
    if (!chartObs) { chartObs = new ResizeObserver(drawChart); chartObs.observe($("#ex-fig")); }

    // 4. gargalo
    const etapas = [
      { k: "pendente", t: "Pendente", n: by.pendente ?? 0, c: "#f26d6d" },
      { k: "liberado_inspecao", t: "Em campo", n: by.liberado_inspecao ?? 0, c: "#5aa9f5" },
      { k: "impedimento", t: "Impedimento", n: by.impedimento ?? 0, c: "#f59e4b" },
      { k: "liberado_analise", t: "Aguardando validação", n: aguard ?? by.liberado_analise ?? 0, c: "#f2c94c" },
    ];
    const soma = etapas.reduce((s, e) => s + e.n, 0) + aprov || 1;
    const g = [...etapas].sort((a, b) => b.n - a.n)[0];
    const gDias = days(oldest[g.k]);
    const onde = { pendente: "na liberação para campo", liberado_inspecao: "na execução em campo", impedimento: "na resolução de impedimentos", liberado_analise: "na validação do escritório" }[g.k];
    $("#ex-gargalo").innerHTML = `
      <h2>Onde está o gargalo</h2>
      <p class="ex-sentence">O maior acúmulo está <b style="color:${g.c}">${onde}</b>: ${fmt(g.n)} imóveis${gDias ? `, o mais antigo parado há ${gDias} dias` : ""}.</p>
      <div class="ex-funnel">${[...etapas, { t: "Aprovado", n: aprov, c: "#4fd18b" }].map((e) => `<i title="${esc(e.t)}: ${fmt(e.n)}" style="flex:${Math.max(e.n, soma * 0.01)};background:${e.c}"></i>`).join("")}</div>
      <ul class="ex-steps">${[...etapas, { t: "Aprovado", n: aprov, c: "#4fd18b" }].map((e) => `<li><i style="background:${e.c}"></i>${esc(e.t)}<b>${fmt(e.n)}</b></li>`).join("")}</ul>`;

    // 5. risco na medição
    const riscos = [
      ["Aprovados sem possibilidade de cadastro", semPossib],
      ["Localização inválida (0,0)", zeroXY],
      ["Matrículas duplicadas", dupl],
    ].filter(([, n]) => n != null);
    const totRisco = riscos.reduce((s, [, n]) => s + n, 0);
    $("#ex-risco").innerHTML = `
      <h2>Risco na medição</h2>
      <b class="ex-num ${totRisco ? "red" : "green"}">${fmt(totRisco)}</b>
      <p>${totRisco ? "registros com dados a corrigir antes da medição" : "nenhuma inconsistência encontrada"}</p>
      <ul class="ex-steps">${riscos.map(([t, n]) => `<li>${esc(t)}<b class="${n ? "red" : ""}">${fmt(n)}</b></li>`).join("")}</ul>`;
  }

  const safeLoad = () => load().catch((err) => {
    console.error(err);
    $("#ind-upd").textContent = "erro ao atualizar";
    ctx.toast("Indicadores: " + err.message);
  });
  // tela "Geração de Valor" (tabelas consolidadas do serviço auxiliar)
  let valor = null;
  const valorReady = import(`./valor.js?v=${ctx.version}`)
    .then(({ mountValor }) => mountValor($("#valor-root"), ctx))
    .then((v) => { valor = v; })
    .catch((err) => { console.error(err); $("#valor-root").innerHTML = `<p class="ind-empty">Geração de valor indisponível: ${esc(err.message)}</p>`; });

  await Promise.all([safeLoad(), valorReady]);
  const dataTimer = setInterval(() => { safeLoad(); valor?.refresh(); }, REFRESH_MS);

  return {
    pause() { clearInterval(rotTimer); },
    resume() { arm(); safeLoad(); valor?.refresh(); },
    destroy() { clearInterval(clockTimer); clearInterval(dataTimer); clearInterval(rotTimer); valor?.destroy(); },
  };
}
