// PC 398 · Cadastro Comercial — app próprio (ArcGIS Maps SDK for JavaScript 5.2, via CDN)
// Login: OAuth do ArcGIS Online (mesmo Client ID registrado para o GitHub Pages).

const VERSION = 7; // manter igual ao ?v= do index.html

const CFG = {
  portal: "https://efficoutilities.maps.arcgis.com",
  appId: "dPaxfS5AapDKM35e",
  webmapId: "d239060c6cd6442fa5f8fe19371e68dc",
  cadastroUrl: "https://services6.arcgis.com/QJAp6nG4ishOkuMg/arcgis/rest/services/service_2e4de85cff0344edb0c7072974c21cec/FeatureServer/0",
  vistoriasUrl: "https://services6.arcgis.com/QJAp6nG4ishOkuMg/arcgis/rest/services/service_2e4de85cff0344edb0c7072974c21cec/FeatureServer/1",
  dashboardUrl: "https://efficoutilities.maps.arcgis.com/apps/dashboards/a3aa92e281354c3484a7d139a3f2ddb5",
};

// Regras de negócio herdadas das "data views" do Experience Builder
const SQL = {
  pendente: "status_inspecao = 'pendente'",
  liberado: "status_inspecao = 'liberado_inspecao'",
  impedimento: "status_inspecao = 'impedimento'",
  validacao: "status_inspecao = 'liberado_analise'",
  aprovado: "status_aprovacao = 'aprovado'",
  finalizados: "((status_inspecao = 'liberado_analise') AND (possibilidade_cadastro IS NOT NULL)) OR ((status_inspecao = 'impedimento') AND (possibilidade_cadastro IS NOT NULL))",
};

const ROUTES = ["home", "programacao", "edicao", "validacao", "indicadores"];
const ROUTE_KEY = "pc398.route";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sqlStr = (v) => "'" + String(v).replace(/'/g, "''") + "'";
const fmt = (n) => (n ?? 0).toLocaleString("pt-BR");

function toast(msg, ms = 3500) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove("show"), ms);
}
const splash = (msg) => { $("#splash-msg").textContent = msg; };

const state = {
  mapEl: null,
  lyr: null,       // camada do cadastro dentro do mapa (recebe os filtros)
  baseDef: "",     // definitionExpression original da camada no web map
  q: null,         // camada só para consultas (não é afetada pelos filtros do mapa)
  vist: null,
  loaded: {},
  activeKpi: null,
};

// ---------- autenticação ----------
async function signIn(OAuthInfo, esriId) {
  const info = new OAuthInfo({ appId: CFG.appId, portalUrl: CFG.portal, popup: false });
  esriId.registerOAuthInfos([info]);
  const sharing = CFG.portal + "/sharing";
  try {
    return await esriId.checkSignInStatus(sharing);
  } catch {
    const h = location.hash.slice(1);
    if (ROUTES.includes(h) || h === EXPORT_ROUTE) sessionStorage.setItem(ROUTE_KEY, h);
    splash("Redirecionando para o login do ArcGIS…");
    return esriId.getCredential(sharing); // redireciona a página
  }
}

// ---------- domínio / rótulos ----------
function labelOf(field, value) {
  const f = state.q?.getField?.(field);
  const cv = f?.domain?.codedValues?.find((c) => c.code === value);
  return cv ? cv.name : value ?? "—";
}

function setMapFilter(where) {
  if (!state.lyr) return;
  const parts = [state.baseDef, where].filter(Boolean).map((p) => `(${p})`);
  state.lyr.definitionExpression = parts.join(" AND ");
}

async function zoomTo(where) {
  try {
    const { extent, count } = await state.q.queryExtent({ where });
    if (count && extent) await state.mapEl.goTo(count === 1 ? { target: extent.center, zoom: 19 } : extent.expand(1.25));
  } catch { /* sem geometria: ignora */ }
}

async function openFeature(oid) {
  const src = state.lyr || state.q;
  const { features } = await src.queryFeatures({ objectIds: [oid], outFields: ["*"], returnGeometry: true });
  const g = features[0];
  if (!g?.geometry) return toast("Feição sem localização.");
  const loc = g.geometry.type === "point" ? g.geometry : g.geometry.extent?.center;
  await state.mapEl.goTo({ target: g.geometry, zoom: Math.max(state.mapEl.zoom || 0, 19) });
  state.mapEl.openPopup({ features: [g], location: loc });
  if (matchMedia("(max-width: 860px)").matches) state.mapEl.scrollIntoView({ behavior: "smooth" });
}

function itemHtml(a, subFields) {
  const st = a.status_inspecao;
  const sub = subFields.map((f) => a[f]).filter((v) => v != null && v !== "").map(esc).join(" · ");
  return `<li><button type="button" data-oid="${esc(a[state.q.objectIdField])}">
    <strong>Mat. ${esc(a.matricula ?? "—")}</strong>
    <span class="tag ${esc(st)}">${esc(labelOf("status_inspecao", st))}</span>
    <small>${sub || "&nbsp;"}</small></button></li>`;
}

function bindList(ul) {
  ul.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-oid]");
    if (b) openFeature(Number(b.dataset.oid)).catch((err) => toast("Não foi possível abrir: " + err.message));
  });
}

// ---------- HOME ----------
const KPIS = [
  { key: "vistorias", label: "Total de vistorias", wide: true },
  { key: "pendente", label: "Cadastros pendentes" },
  { key: "liberado", label: "Liberados p/ inspeção" },
  { key: "impedimento", label: "Com impedimento" },
  { key: "validacao", label: "Em validação" },
  { key: "aprovado", label: "Aprovados" },
];

async function loadHome() {
  const box = $("#kpis");
  box.innerHTML = KPIS.map((k) => `<button type="button" class="kpi${k.wide ? " wide" : ""}" data-k="${k.key}"><b><i class="sk"></i></b><span>${esc(k.label)}</span></button>`).join("");
  box.addEventListener("click", (e) => {
    const b = e.target.closest(".kpi");
    if (!b || !SQL[b.dataset.k]) return;
    const k = b.dataset.k === state.activeKpi ? null : b.dataset.k;
    state.activeKpi = k;
    $$(".kpi", box).forEach((x) => x.classList.toggle("on", x.dataset.k === k));
    setMapFilter(k ? SQL[k] : "");
    if (k) zoomTo(SQL[k]);
  });

  const put = (key, n) => { const b = $(`.kpi[data-k="${key}"] b`, box); if (b) b.textContent = fmt(n); };
  const jobs = [
    state.vist.queryFeatureCount({ where: "1=1" }).then((n) => put("vistorias", n)),
    state.q.queryFeatureCount({ where: SQL.aprovado }).then((n) => put("aprovado", n)),
    state.q.queryFeatures({
      where: "1=1",
      groupByFieldsForStatistics: ["status_inspecao"],
      outStatistics: [{ statisticType: "count", onStatisticField: state.q.objectIdField, outStatisticFieldName: "n" }],
    }).then(({ features }) => {
      const rows = features.map((f) => ({ v: f.attributes.status_inspecao ?? f.attributes.STATUS_INSPECAO, n: f.attributes.n ?? f.attributes.N ?? 0 }));
      const by = Object.fromEntries(rows.map((r) => [r.v, r.n]));
      put("pendente", by.pendente); put("liberado", by.liberado_inspecao);
      put("impedimento", by.impedimento); put("validacao", by.liberado_analise);
      const total = rows.reduce((s, r) => s + r.n, 0) || 1;
      rows.sort((a, b) => b.n - a.n);
      $("#bars").innerHTML = rows.map((r) => `<div class="bar"><div><span>${esc(labelOf("status_inspecao", r.v))}</span><b>${fmt(r.n)} · ${Math.round((r.n / total) * 100)}%</b></div><i style="--w:${((r.n / total) * 100).toFixed(1)}%"></i></div>`).join("") || `<p class="empty">Sem registros.</p>`;
    }),
  ];
  const res = await Promise.allSettled(jobs);
  const fail = res.find((r) => r.status === "rejected");
  if (fail) toast("Alguns indicadores não carregaram: " + (fail.reason?.message || fail.reason));
  $("#home-updated").textContent = "Atualizado às " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

// ---------- PROGRAMAÇÃO ----------
async function distinct(field) {
  const { features } = await state.q.queryFeatures({ where: `${field} IS NOT NULL`, outFields: [field], returnDistinctValues: true, returnGeometry: false, orderByFields: [field] });
  return features.map((f) => f.attributes[field]);
}

async function loadProgramacao() {
  const form = $("#f-prog");
  for (const sel of $$("select", form)) {
    const field = sel.name;
    if (!state.q.getField(field)) { sel.closest("label").hidden = true; continue; }
    distinct(field).then((vals) => {
      sel.insertAdjacentHTML("beforeend", vals.map((v) => `<option value="${esc(v)}">${esc(labelOf(field, v))}</option>`).join(""));
    }).catch(() => {});
  }
  const ul = $("#prog-list");
  bindList(ul);

  const run = async (e) => {
    e?.preventDefault();
    const fd = new FormData(form);
    const parts = [];
    for (const [k, v] of fd) {
      const val = String(v).trim();
      if (!val) continue;
      const f = state.q.getField(k);
      if (!f) continue;
      const isText = f.type === "string";
      if (k === "matricula" && isText) parts.push(`UPPER(${k}) LIKE ${sqlStr("%" + val.toUpperCase() + "%")}`);
      else if (isText) parts.push(`${k} = ${sqlStr(val)}`);
      else if (!Number.isNaN(Number(val))) parts.push(`${k} = ${Number(val)}`);
    }
    const where = parts.join(" AND ") || "1=1";
    state.activeKpi = null; $$(".kpi").forEach((x) => x.classList.remove("on"));
    setMapFilter(parts.length ? where : "");
    $("#prog-count").textContent = "Consultando…";
    try {
      const [n, { features }] = await Promise.all([
        state.q.queryFeatureCount({ where }),
        state.q.queryFeatures({ where, outFields: [state.q.objectIdField, "matricula", "quadra", "status_inspecao", "cadastrista"].filter((f) => state.q.getField(f)), returnGeometry: false, orderByFields: ["matricula"], num: 200 }),
      ]);
      $("#prog-count").textContent = `${fmt(n)} imóve${n === 1 ? "l" : "is"}${n > 200 ? " · mostrando 200" : ""}`;
      ul.innerHTML = features.map((f) => itemHtml(f.attributes, ["quadra", "cadastrista"])).join("") || `<li class="empty">Nenhum imóvel com esses filtros.</li>`;
      if (parts.length) zoomTo(where);
    } catch (err) {
      $("#prog-count").textContent = "";
      toast("Erro na consulta: " + err.message);
    }
  };
  form.addEventListener("submit", run);
  $("#btn-limpar").addEventListener("click", () => { form.reset(); run(); });
}

// ---------- EDIÇÃO ----------
const TOOLS = { editor: "arcgis-editor", camadas: "arcgis-layer-list", legenda: "arcgis-legend", basemap: "arcgis-basemap-gallery" };
function showTool(name) {
  const host = $("#ed-host");
  $$("#ed-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tool === name));
  let el = host.querySelector(`[data-tool="${name}"]`);
  if (!el) {
    el = document.createElement(TOOLS[name]);
    el.dataset.tool = name;
    el.referenceElement = state.mapEl;
    host.append(el);
  }
  for (const c of host.children) c.hidden = c !== el;
}
function loadEdicao() {
  $("#ed-tabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-tool]"); if (b) showTool(b.dataset.tool); });
  showTool("editor");
}

// ---------- VALIDAÇÃO ----------
async function loadValidacao() {
  const ul = $("#val-list");
  bindList(ul);
  $("#val-count").textContent = "Carregando…";
  const fields = [state.q.objectIdField, "matricula", "status_inspecao", "cadastrista", "possibilidade_cadastro", "quadra"].filter((f) => state.q.getField(f));
  try {
    const { features } = await state.q.queryFeatures({ where: SQL.finalizados, outFields: fields, returnGeometry: false, orderByFields: ["matricula"], num: 1000 });
    const rows = features.map((f) => f.attributes);
    const render = () => {
      const t = $("#val-busca").value.trim().toLowerCase();
      const list = t ? rows.filter((a) => `${a.matricula} ${a.cadastrista ?? ""}`.toLowerCase().includes(t)) : rows;
      $("#val-count").textContent = `${fmt(list.length)} para validar`;
      ul.innerHTML = list.slice(0, 300).map((a) => itemHtml(a, ["cadastrista", "quadra"])).join("") || `<li class="empty">Nada pendente de validação.</li>`;
    };
    $("#val-busca").addEventListener("input", render);
    render();
  } catch (err) {
    $("#val-count").textContent = "";
    toast("Erro ao carregar validações: " + err.message);
  }
}

// ---------- INDICADORES ----------
async function loadIndicadores() {
  const { mount } = await import(`./indicadores.js?v=${VERSION}`);
  state.ind = await mount($("#dash-host"), {
    q: state.q, vist: state.vist, cadastroUrl: CFG.cadastroUrl, webmapId: CFG.webmapId,
    labelOf, esc, fmt, SQL, toast, version: VERSION,
  });
}

// ---------- roteamento ----------
const LOADERS = { home: loadHome, programacao: loadProgramacao, edicao: loadEdicao, validacao: loadValidacao, indicadores: loadIndicadores };
function route() {
  let r = location.hash.slice(1);
  if (!ROUTES.includes(r)) r = "home";
  $$(".tabs a").forEach((a) => a.classList.toggle("on", a.dataset.route === r));
  $$(".panel section").forEach((s) => s.classList.toggle("on", s.dataset.page === r));
  const dash = r === "indicadores";
  document.body.classList.toggle("tv", dash);
  $(".shell").classList.toggle("wide", dash);
  $("#dash-host").hidden = !dash;
  $("#map-host").hidden = dash;
  if (state.ind) dash ? state.ind.resume() : state.ind.pause();
  if (!state.loaded[r]) {
    state.loaded[r] = true;
    Promise.resolve().then(() => LOADERS[r]()).catch((err) => {
      console.error(err);
      state.loaded[r] = false; // permite tentar de novo ao voltar à página
      toast("Erro ao abrir a página: " + err.message);
    });
  }
}

// ---------- ferramenta escondida: baixar configuração de um Experience (#exportar-config) ----------
const EXPORT_ROUTE = "exportar-config";
const EXPORT_ITEM = "d132173546ed457589f7c23117b71777"; // Geração de Valor | PC 398

async function exportConfig() {
  const [esriRequest] = await $arcgis.import(["@arcgis/core/request.js"]);
  const base = `${CFG.portal}/sharing/rest/content/items/${EXPORT_ITEM}`;
  const box = $("#splash");
  splash("Lendo a configuração do app Geração de Valor com o seu login…");
  const tries = [
    ["rascunho", `${base}/resources/config/config.json`],
    ["publicado", `${base}/data`],
  ];
  let info = null, cfg = null, origem = "", erros = [];
  try { info = (await esriRequest(base, { query: { f: "json" } })).data; } catch (e) { erros.push("item: " + e.message); }
  for (const [nome, url] of tries) {
    try {
      const { data } = await esriRequest(url, { query: { f: "json" }, responseType: "json" });
      if (data && !data.error && (data.pages || data.dataSources)) { cfg = data; origem = nome; break; }
      erros.push(`${nome}: ${data?.error?.message || "resposta sem configuração"}`);
    } catch (e) { erros.push(`${nome}: ${e.message}`); }
  }
  if (!cfg) {
    splash(`Sem acesso à configuração (${erros.join(" · ")}). ${info?.owner ? "Dono do app: " + info.owner + "." : ""}`);
    return;
  }
  const blob = new Blob([JSON.stringify({ _item: info, _origem: origem, config: cfg }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "geracao-valor-config.json";
  a.textContent = "Baixar configuração";
  a.className = "export-btn";
  splash(`Configuração encontrada (versão ${origem}${info?.owner ? ", dono: " + info.owner : ""}). Clique para baixar:`);
  box.append(a);
}

// ---------- início ----------
async function main() {
  const [OAuthInfo, esriId, esriConfig, Portal, FeatureLayer] = await $arcgis.import([
    "@arcgis/core/identity/OAuthInfo.js",
    "@arcgis/core/identity/IdentityManager.js",
    "@arcgis/core/config.js",
    "@arcgis/core/portal/Portal.js",
    "@arcgis/core/layers/FeatureLayer.js",
  ]);
  esriConfig.portalUrl = CFG.portal;

  await signIn(OAuthInfo, esriId);

  const saved = sessionStorage.getItem(ROUTE_KEY);
  if (saved) { sessionStorage.removeItem(ROUTE_KEY); history.replaceState(null, "", location.pathname + "#" + saved); }
  if (location.hash === "#" + EXPORT_ROUTE) return exportConfig();

  $("#btn-sair").addEventListener("click", () => { esriId.destroyCredentials(); location.replace(location.pathname); });
  const portal = new Portal({ url: CFG.portal, authMode: "immediate" });
  portal.load().then(() => { $("#user-name").textContent = portal.user?.fullName || portal.user?.username || ""; }).catch(() => {});

  splash("Carregando mapa e dados…");
  state.q = new FeatureLayer({ url: CFG.cadastroUrl });
  state.vist = new FeatureLayer({ url: CFG.vistoriasUrl });

  const mapEl = document.createElement("arcgis-map");
  mapEl.id = "map";
  mapEl.itemId = CFG.webmapId;
  mapEl.innerHTML = `
    <arcgis-zoom slot="top-left"></arcgis-zoom>
    <arcgis-home slot="top-left"></arcgis-home>
    <arcgis-locate slot="top-left"></arcgis-locate>
    <arcgis-search slot="top-right"></arcgis-search>
    <arcgis-scale-bar slot="bottom-left"></arcgis-scale-bar>`;
  $("#map-host").append(mapEl);
  state.mapEl = mapEl;

  await Promise.all([state.q.load(), state.vist.load(), mapEl.viewOnReady()]);
  await mapEl.map.loadAll().catch(() => {});
  state.lyr = mapEl.map.allLayers.find((l) => l.type === "feature" && l.url && l.url.includes("service_2e4de85cff0344edb0c7072974c21cec") && Number(l.layerId) === 0) || null;
  state.baseDef = state.lyr?.definitionExpression || "";
  if (!state.lyr) toast("Camada CADASTRO COMERCIAL não encontrada no mapa; filtros do mapa desativados.");

  window.addEventListener("hashchange", route);
  route();
  $("#splash").classList.add("done");
}

main().catch((err) => {
  console.error(err);
  splash("Não foi possível abrir o sistema: " + (err?.message || err));
});
