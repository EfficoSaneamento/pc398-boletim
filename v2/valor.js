// Visão executiva "Geração de Valor | Perdas e Receita"
// Lê as tabelas consolidadas do serviço PC_398_INDICADORES_AUX_HOMOLOG (atualizadas 3×/dia pelo Notebook do ArcGIS Online).
// Recursos extras em relação ao Experience Builder: contador animado, simulador "e se" e textos calculados dos dados.

const AUX = "https://services6.arcgis.com/QJAp6nG4ishOkuMg/arcgis/rest/services/PC_398_INDICADORES_AUX_HOMOLOG/FeatureServer";
const T = { kpis: 4, za: 5, quadra: 6, mensal: 7, composicao: 8 };
const WEBMAP_VALIDACAO = "af150e486e12475dbc1b96d53c375fca";

// Premissas do modelo PC398-EXECUTIVA-CONSOLIDADA-2026-12-09 (usadas nos textos e no simulador)
const PREMISSAS = {
  custoM3: 3.0,            // R$/m³ de produção
  vazaoCav: 0.05,          // m³/h por vazamento em cavalete / n.d.
  vazaoRamal: 0.15,        // m³/h por vazamento em ramal
  tarifas: "Residencial Social R$ 23,27 · Comercial Reduzida R$ 57,73 · Órgão Público R$ 135,09",
};

const brl = (n, d = 2) => (n ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: d, maximumFractionDigits: d });
const num = (n, d = 0) => (n ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
const compact = (n) => (Math.abs(n) >= 1e6 ? `${num(n / 1e6, 2)} mi` : Math.abs(n) >= 1e3 ? `${num(n / 1e3, 0)} mil` : num(n));

export async function mountValor(root, ctx) {
  const { esc, toast } = ctx;
  const [FeatureLayer] = await $arcgis.import(["@arcgis/core/layers/FeatureLayer.js"]);
  const lyr = Object.fromEntries(Object.entries(T).map(([k, id]) => [k, new FeatureLayer({ url: `${AUX}/${id}` })]));

  root.innerHTML = `
    <div class="vl-head">
      <h2 class="vl-title">Geração de valor <span>· perdas e receita</span></h2>
      <p class="vl-sub" id="vl-sub">PC 398 — EMBASA · custo de produção ${brl(PREMISSAS.custoM3)}/m³</p>
    </div>
    <div class="vl-k1" id="vl-k1"></div>
    <div class="vl-k2" id="vl-k2"></div>
    <div class="vl-grid">
      <div class="ind-card vl-map"><h2>Mapa operacional</h2><div class="vl-map-box" id="vl-map"></div></div>
      <div class="ind-card"><h2>Prioridade territorial <small>potencial econômico por ZA · R$/mês</small></h2><div class="vl-bars" id="vl-za-econ"></div></div>
      <div class="ind-card"><h2>Vazamentos por ZA</h2><div class="vl-bars" id="vl-za-vaz"></div></div>
      <div class="ind-card vl-span2"><h2>Performance por ZA</h2><div class="vl-tbl" id="vl-tbl-za"></div></div>
      <div class="ind-card"><h2>Evolução mensal <small>vazamentos identificados</small></h2><div class="vl-cols" id="vl-mensal"></div></div>
      <div class="ind-card"><h2>Composição comercial <small>potencial mensal por categoria</small></h2><div class="vl-bars" id="vl-comp"></div></div>
      <div class="ind-card vl-sim">
        <h2>Simulador "e se" <small>projeção, não altera os dados</small></h2>
        <label>Custo de produção <output id="o-custo"></output><input type="range" id="s-custo" min="1" max="8" step="0.1"></label>
        <label>Vazamentos reparados <output id="o-rep"></output><input type="range" id="s-rep" min="0" max="100" step="5"></label>
        <label>Clientes potenciais convertidos <output id="o-conv"></output><input type="range" id="s-conv" min="0" max="100" step="5"></label>
        <div class="vl-sim-out" id="vl-sim-out"></div>
        <button type="button" id="s-reset">Voltar ao cenário base</button>
      </div>
      <div class="ind-card vl-span3"><h2>Performance por quadra <small>20 maiores potenciais</small></h2><div class="vl-tbl" id="vl-tbl-qd"></div></div>
    </div>
    <p class="vl-note">Critérios: ${esc(`custo de produção ${brl(PREMISSAS.custoM3)}/m³ · vazão de referência ${num(PREMISSAS.vazaoCav, 2)} m³/h (cavalete / n.d.) e ${num(PREMISSAS.vazaoRamal, 2)} m³/h (ramal) · tarifa mínima conservadora de água (${PREMISSAS.tarifas}), sem presumir esgoto. Aprovação EMBASA não confirma reparo. Valores são projeção operacional, não faturamento histórico nem receita recuperada.`)}</p>`;

  const $ = (s) => root.querySelector(s);

  // mapa do app de validação (ZAs e vazamentos com a simbologia original)
  const mapEl = document.createElement("arcgis-map");
  mapEl.itemId = WEBMAP_VALIDACAO;
  mapEl.innerHTML = `<arcgis-zoom slot="top-left"></arcgis-zoom><arcgis-home slot="top-left"></arcgis-home><arcgis-search slot="top-right"></arcgis-search>`;
  $("#vl-map").append(mapEl);
  mapEl.viewOnReady().catch((e) => { $("#vl-map").innerHTML = `<p class="ind-empty">Mapa indisponível: ${esc(e.message)}</p>`; });

  // ---------- utilidades ----------
  const all = (l, order) => l.queryFeatures({ where: "1=1", outFields: ["*"], returnGeometry: false, orderByFields: order ? [order] : undefined, num: 2000 }).then((r) => r.features.map((f) => f.attributes));
  const pick = (row, re) => { const k = Object.keys(row).find((n) => re.test(n)); return k != null ? row[k] : undefined; };
  const sumRows = (rows) => {
    const out = {};
    for (const r of rows) for (const [k, v] of Object.entries(r)) if (typeof v === "number") out[k] = (out[k] ?? 0) + v; else if (out[k] === undefined) out[k] = v;
    return out;
  };
  const bars = (el, rows, label, value, fmt, color) => {
    const max = Math.max(1, ...rows.map((r) => r[value] || 0));
    el.innerHTML = rows.map((r) => `<div class="vl-bar"><span>${esc(r[label] ?? "—")}</span><i><b style="width:${((r[value] || 0) / max) * 100}%;background:${color}"></b></i><em>${fmt(r[value])}</em></div>`).join("") || `<p class="ind-empty">Sem dados.</p>`;
  };
  const table = (el, rows, cols) => {
    el.innerHTML = `<table><thead><tr>${cols.map((c) => `<th class="${c.n ? "n" : ""}">${esc(c.t)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td class="${c.n ? "n" : ""}">${c.f ? c.f(r[c.k]) : esc(r[c.k] ?? "—")}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  };

  // ---------- contador animado ----------
  let base = null, tRef = Date.now(), raf = 0, last = 0;
  const tick = (t) => {
    raf = requestAnimationFrame(tick);
    if (!base || t - last < 1000) return; // 1×/segundo, em reais inteiros (sem centavos girando)
    last = t;
    const s = (Date.now() - tRef) / 1000;
    const put = (sel, v) => { const el = $(sel); const txt = brl(Math.floor(v), 0); if (el && el.textContent !== txt) el.textContent = txt; };
    put("#vl-live", base.impacto + base.seg * s);
    put("#vl-live-cust", base.custoAcum + base.segCusto * s);
    put("#vl-live-com", base.comAcum + base.segCom * s);
  };
  raf = requestAnimationFrame(tick);

  // ---------- simulador ----------
  const sim = { custo: PREMISSAS.custoM3, rep: 100, conv: 100 };
  let simBase = null;
  const renderSim = () => {
    $("#o-custo").textContent = `${brl(sim.custo)}/m³`;
    $("#o-rep").textContent = `${sim.rep}%`;
    $("#o-conv").textContent = `${sim.conv}%`;
    if (!simBase) return;
    const rep = simBase.m3Mes * sim.custo * (sim.rep / 100);
    const com = simBase.com * (sim.conv / 100);
    const tot = rep + com;
    const dif = tot - simBase.total;
    $("#vl-sim-out").innerHTML = `
      <div><span>Economia com reparos</span><b>${brl(rep)}/mês</b></div>
      <div><span>Potencial comercial</span><b>${brl(com)}/mês</b></div>
      <div class="tot"><span>Potencial total</span><b>${brl(tot)}/mês</b><small>${brl(tot * 12)}/ano · ${dif >= 0 ? "+" : ""}${brl(dif)}/mês vs. base</small></div>`;
  };
  const sCusto = $("#s-custo"), sRep = $("#s-rep"), sConv = $("#s-conv");
  const syncInputs = () => { sCusto.value = sim.custo; sRep.value = sim.rep; sConv.value = sim.conv; renderSim(); };
  sCusto.addEventListener("input", () => { sim.custo = +sCusto.value; renderSim(); });
  sRep.addEventListener("input", () => { sim.rep = +sRep.value; renderSim(); });
  sConv.addEventListener("input", () => { sim.conv = +sConv.value; renderSim(); });
  $("#s-reset").addEventListener("click", () => { Object.assign(sim, { custo: PREMISSAS.custoM3, rep: 100, conv: 100 }); syncInputs(); });
  syncInputs();

  // ---------- carga ----------
  async function load() {
    await Promise.all(Object.values(lyr).map((l) => l.load()));
    const [kRows, za, quadra, mensal, comp] = await Promise.all([
      all(lyr.kpis), all(lyr.za, "pot_econ_mensal DESC"), all(lyr.quadra, "pot_econ_mensal DESC"), all(lyr.mensal, "mes_chave ASC"), all(lyr.composicao, "pot_mensal DESC"),
    ]);
    if (!kRows.length) throw new Error("tabela de KPIs vazia");
    const k = sumRows(kRows);
    console.info("[Geração de Valor] campos da tabela de KPIs:", Object.keys(kRows[0]).join(", "));

    // derivados (conferem com os números do painel original)
    const custoM3 = pick(k, /^custo_m3$|tarifa_prod|custo_prod/i) ?? PREMISSAS.custoM3;
    const m3Mes = pick(k, /m3_mes|perdas_mes_m3|vol_mes/i) ?? (k.custo_vaz_mes || 0) / custoM3;
    const m3Dia = m3Mes / 30;
    const ls = (m3Dia * 1000) / 86400;
    const vaz7 = pick(k, /7d|7_d|semana|ult_?7/i);
    const cav = pick(k, /cav/i), nd = pick(k, /(^|_)n_?d($|_)|nao_det|indet/i), ramal = pick(k, /ramal/i);
    const novas = pick(k, /^(clientes_)?novas?$|cli_novas|n_novas/i), normz = pick(k, /^(clientes_)?normaliz|cli_norm|n_norm/i);
    const cobert = pick(k, /cobert/i);
    const novasR = comp.find((r) => /nova/i.test(r.categoria))?.pot_mensal;
    const normR = comp.filter((r) => /norm/i.test(r.categoria)).reduce((s, r) => s + (r.pot_mensal || 0), 0);
    const dataRef = pick(k, /atualiz|data_ref|dt_ref|calculado|gerado/i);
    tRef = typeof dataRef === "number" ? dataRef : lyr.kpis.editingInfo?.lastEditDate?.getTime?.() || Date.now();

    const card = (o) => `<article class="vl-kpi" style="--c:${o.c}"><h3>${esc(o.t)}</h3><b>${o.v}</b>${o.s.filter(Boolean).map((s) => `<p>${s}</p>`).join("")}</article>`;
    $("#vl-k1").innerHTML = [
      { t: "Vazamentos identificados", c: "#ff5c5c", v: num(k.vazamentos),
        s: [[vaz7 != null ? `${num(vaz7)} nos últimos 7 dias` : "", cav != null || nd != null ? `${num(cav)} cav. / ${num(nd)} n.d.${ramal ? ` / ${num(ramal)} ramal` : ""}` : ""].filter(Boolean).join(" · "), `${num(ls, 4)} L/s · ${num(m3Dia, 1)} m³/dia`] },
      { t: "Perdas acumuladas", c: "#ff5c5c", v: `${num(k.perdas_acum_m3, 2)} m³`,
        s: [`${brl((k.perdas_acum_m3 || 0) * custoM3)} custo estimado`, `Referência: ${num(PREMISSAS.vazaoCav, 2)} m³/h cav. / ${num(PREMISSAS.vazaoRamal, 2)} m³/h ramal`] },
      { t: "Potencial com reparos / mês", c: "#3ecf8e", v: brl(k.custo_vaz_mes, 0),
        s: [`${brl((k.custo_vaz_mes || 0) * 12)} / ano`, `${num(m3Mes)} m³/mês · ${brl(custoM3)}/m³`] },
      { t: "Clientes potenciais", c: "#3ecf8e", v: num(k.clientes_potenciais),
        s: [novas != null || normz != null ? `${num(novas)} novas · ${num(normz)} normaliz.` : "", cobert != null ? `Cobertura tarifária: ${num(cobert > 1 ? cobert : cobert * 100, 1)}%` : ""].filter(Boolean) },
      { t: "Potencial comercial / mês", c: "#3ecf8e", v: brl(k.pot_com_mensal),
        s: [novasR != null ? `Novas: ${brl(novasR)}` : "", normR ? `Normaliz.: ${brl(normR)}` : ""].filter(Boolean) },
      { t: "Pot. econômico total / mês", c: "#f5c542", v: brl(k.pot_econ_mensal),
        s: [`${brl((k.pot_econ_mensal || 0) * 12)} / ano`, "Economia produção + potencial comercial"] },
    ].map(card).join("");

    // segunda linha com contador animado
    const seg = k.cresc_seg || (k.pot_econ_mensal || 0) / (30 * 86400);
    const segCusto = (k.custo_vaz_mes || 0) / (30 * 86400);
    base = { impacto: k.impacto_parcial || 0, seg, custoAcum: k.custo_acumulado || 0, comAcum: k.pot_com_acum || 0, segCusto, segCom: Math.max(0, seg - segCusto) };
    $("#vl-k2").innerHTML = `
      <article class="vl-sec" style="--c:#ff5c5c"><h3>Custo acumulado vazamentos</h3><b id="vl-live-cust">${brl(Math.floor(base.custoAcum), 0)}</b><p>Projeção desde a data de cadastro</p></article>
      <article class="vl-sec" style="--c:#3ecf8e"><h3>Potencial comercial acumulado</h3><b id="vl-live-com">${brl(Math.floor(base.comAcum), 0)}</b><p>Estimativa proporcional aos dias</p></article>
      <article class="vl-sec vl-live" style="--c:#f5c542"><h3>Impacto acumulado estimado <i class="vl-dot"></i> ao vivo</h3><b id="vl-live">${brl(Math.floor(base.impacto), 0)}</b><p>Custo dos vazamentos + comercial, subindo em tempo real</p></article>
      <article class="vl-sec" style="--c:#cfd8d3"><h3>Taxa estimada / segundo</h3><b>${brl(seg, 3)}</b><p>${brl(seg * 3600)} por hora</p></article>
      <article class="vl-sec" style="--c:#cfd8d3"><h3>Crescimento estimado / dia</h3><b>${brl(k.cresc_dia || (k.pot_econ_mensal || 0) / 30)}</b><p>Potencial mensal ÷ 30 dias</p></article>`;

    // ZA
    bars($("#vl-za-econ"), za, "za_label", "pot_econ_mensal", (v) => brl(v, 0), "#3ecf8e");
    bars($("#vl-za-vaz"), [...za].sort((a, b) => (b.vazamentos || 0) - (a.vazamentos || 0)), "za_label", "vazamentos", (v) => num(v), "#ff5c5c");
    table($("#vl-tbl-za"), za, [
      { k: "za_label", t: "ZA" }, { k: "vazamentos", t: "Vaz.", n: 1, f: num }, { k: "oportunidades", t: "Oport.", n: 1, f: num },
      { k: "estimaveis", t: "Estimáveis", n: 1, f: num }, { k: "perdas_m3", t: "Perdas m³", n: 1, f: (v) => num(v, 1) },
      { k: "custo_vaz_mes", t: "Reparos/mês", n: 1, f: (v) => brl(v, 0) }, { k: "pot_com_mensal", t: "Comercial/mês", n: 1, f: (v) => brl(v, 0) },
      { k: "pot_econ_mensal", t: "Total/mês", n: 1, f: (v) => `<b>${brl(v, 0)}</b>` },
    ]);

    // mensal (colunas)
    const mmax = Math.max(1, ...mensal.map((r) => r.vazamentos || 0));
    $("#vl-mensal").innerHTML = mensal.map((r) => `<div class="vl-col"><em>${num(r.vazamentos)}</em><i style="height:${((r.vazamentos || 0) / mmax) * 100}%"></i><span>${esc(String(r.mes_chave ?? "").replace(/^(\d{4})-(\d{2})$/, "$2/$1"))}</span></div>`).join("") || `<p class="ind-empty">Sem dados.</p>`;

    // composição
    bars($("#vl-comp"), comp, "categoria", "pot_mensal", (v) => brl(v, 0), "#5aa9f5");

    // quadra
    table($("#vl-tbl-qd"), quadra.slice(0, 20), [
      { k: "ordem", t: "#", n: 1, f: num }, { k: "chave", t: "Quadra" }, { k: "vazamentos", t: "Vaz.", n: 1, f: num },
      { k: "oportunidades", t: "Oport.", n: 1, f: num }, { k: "perdas_m3", t: "Perdas m³", n: 1, f: (v) => num(v, 1) },
      { k: "pot_com_mensal", t: "Comercial/mês", n: 1, f: (v) => brl(v, 0) }, { k: "pot_econ_mensal", t: "Total/mês", n: 1, f: (v) => `<b>${brl(v, 0)}</b>` },
    ]);

    // simulador
    simBase = { m3Mes, com: k.pot_com_mensal || 0, total: m3Mes * PREMISSAS.custoM3 + (k.pot_com_mensal || 0) };
    renderSim();

    const d = new Date(tRef);
    $("#vl-sub").textContent = `PC 398 — EMBASA · custo de produção ${brl(custoM3)}/m³ · dados consolidados em ${d.toLocaleDateString("pt-BR")} ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} · R$ ${compact((k.pot_econ_mensal || 0) * 12)} de potencial por ano`;
  }

  const safe = () => load().catch((e) => { console.error(e); toast("Geração de valor: " + e.message); });
  await safe();
  return { refresh: safe, destroy() { cancelAnimationFrame(raf); } };
}
