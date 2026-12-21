// Painel de monitoramento (página Indicadores) — estilo "TV": escuro, rodízio, relógio.
// Todos os números vêm ao vivo das camadas do ArcGIS.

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
      <section class="ind-screen on" data-s="geral">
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
  const mapEl = document.createElement("arcgis-map");
  mapEl.basemap = "dark-gray-vector";
  mapEl.innerHTML = `<arcgis-zoom slot="top-left"></arcgis-zoom>`;
  $("#ind-map").append(mapEl);
  let mapLyr = null;
  const initMap = async () => {
    const [FeatureLayer] = await $arcgis.import(["@arcgis/core/layers/FeatureLayer.js"]);
    await mapEl.viewOnReady();
    mapLyr = new FeatureLayer({ url: ctx.cadastroUrl, outFields: ["*"] });
    await mapLyr.load();
    const poly = mapLyr.geometryType === "polygon";
    const sym = (c) => poly
      ? { type: "simple-fill", color: c + "cc", outline: { color: c, width: 0.6 } }
      : { type: "simple-marker", color: c, size: 7, outline: { color: [15, 25, 22, 0.8], width: 0.6 } };
    mapLyr.renderer = {
      type: "unique-value",
      field: "status_inspecao",
      defaultSymbol: sym(OTHER),
      defaultLabel: "Outros",
      uniqueValueInfos: STATUS.map((s) => ({ value: s.v, label: nameOf(s.v), symbol: sym(s.color) })),
    };
    mapEl.map.add(mapLyr);
    const { extent } = await q.queryExtent({ where: "1=1" });
    if (extent) await mapEl.goTo(extent.expand(1.1));
  };
  initMap().catch((err) => { $("#ind-map").innerHTML = `<p class="ind-empty">Mapa indisponível: ${esc(err.message)}</p>`; });
  $("#ind-legend").innerHTML = [...STATUS.map((s) => [s.color, nameOf(s.v)]), [OTHER, "Outros"]]
    .map(([c, l]) => `<span><i style="background:${c}"></i>${esc(l)}</span>`).join("");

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
    $("#ind-map-sub").textContent = `${fmt(total)} imóveis · cor = status da inspeção`;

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

    $("#ind-upd").textContent = "atualizado " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    mapLyr?.refresh();
  }

  const safeLoad = () => load().catch((err) => {
    console.error(err);
    $("#ind-upd").textContent = "erro ao atualizar";
    ctx.toast("Indicadores: " + err.message);
  });
  await safeLoad();
  const dataTimer = setInterval(safeLoad, REFRESH_MS);

  return {
    pause() { clearInterval(rotTimer); },
    resume() { arm(); safeLoad(); },
    destroy() { clearInterval(clockTimer); clearInterval(dataTimer); clearInterval(rotTimer); },
  };
}
