// ════════════════════════════════════════════════════════════════
// GS ATIVIDADES — tela (PWA). Regras: nucleo.js. Dados: loja.js.
// Tarefa = Owner › Sub › Descrição (a descrição fica na coluna "titulo").
// ════════════════════════════════════════════════════════════════
(function () {
  "use strict";

  const $ = s => document.querySelector(s);
  const NOMES = {
    entrada: "Entrada", agora: "Agora", semana: "Esta semana", depois: "Depois",
    algum_dia: "Algum dia", aguardando: "Aguardando",
    empresa: "Empresa", pessoal: "Pessoal", estudos: "Estudos",
    casa: "Casa", escritorio: "Escritório", qualquer: "",
  };
  const MOTIVOS = { nova: "Nova", sem_owner: "Sem owner", ficou_de_ontem: "Ficou de ontem", ficou_da_semana: "Ficou da semana passada" };
  const DESTINOS = ["agora", "semana", "depois", "algum_dia", "aguardando"];
  const COLUNAS = ["entrada", "agora", "semana", "depois", "aguardando", "algum_dia"];
  const SEM_OWNER = "__sem__";

  // ── preferências do aparelho ──────────────────────────────────────
  const PREF = "gs_atividades_pref";
  let pref = { aba: "", area: "", local: "", owner: "", faixas: false, recolhidas: {}, abaAntes: "" };
  try { pref = Object.assign(pref, JSON.parse(localStorage.getItem(PREF) || "{}")); } catch (e) {}
  if (!pref.aba) pref.aba = window.innerWidth >= 900 ? "quadro" : "agora";
  const gravarPref = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch (e) {} };

  const armazenamento = {
    ler: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    gravar: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
  };

  let girando = false;
  const selecionados = new Set();   // ids marcados no círculo, esperando "Concluir selecionados"
  let arrastando = null;            // não redesenhar no meio de um arraste
  const loja = Loja.criarLoja({
    armazenamento, http: Loja.httpNavegador, autoSync: true,
    aoMudar: () => { if (!arrastando) desenhar(); },
  });

  // ── utilidades ─────────────────────────────────────────────────────
  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function dataCurta(iso) { const [, m, d] = iso.split("-"); return d + "/" + m; }
  function horaCurta(isoTs) {
    if (!isoTs) return "";
    const d = new Date(isoTs);
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  const porOrdem = (a, b) => a.ordem_efetiva - b.ordem_efetiva;
  const porPrazo = (a, b) => (a.prazo || "9999") < (b.prazo || "9999") ? -1 : (a.prazo || "9999") > (b.prazo || "9999") ? 1 : 0;

  let avisoTimer = null;
  function avisar(texto, botao, acao, ms) {
    const el = $("#aviso");
    $("#avisoTxt").textContent = texto;
    const bt = $("#avisoBt");
    bt.hidden = !botao;
    bt.textContent = botao || "";
    bt.onclick = () => { el.hidden = true; if (acao) acao(); };
    el.hidden = false;
    clearTimeout(avisoTimer);
    avisoTimer = setTimeout(() => { el.hidden = true; }, ms || 5000);
  }

  // Executa e trata a resposta (limite de Agora pede confirmação).
  function fazer(op, textoOk, desfazer) {
    const r = loja.executar(op);
    if (!r.ok) {
      if (r.erro.codigo === "limite_agora") {
        avisar(r.erro.mensagem, "Pôr mesmo assim", () => fazer(Object.assign({}, op, { forcar: true }), textoOk, desfazer), 8000);
      } else {
        avisar(r.erro.mensagem);
      }
      return r;
    }
    if (textoOk) avisar(textoOk, desfazer ? "Desfazer" : "", desfazer);
    return r;
  }

  function filtrar(itens) {
    const ko = pref.owner && pref.owner !== SEM_OWNER ? chaveNome(pref.owner) : "";
    return itens.filter(i =>
      (!pref.area || i.area === pref.area) &&
      (!pref.local || i.local === pref.local || i.local === "qualquer") &&
      (!pref.owner || (pref.owner === SEM_OWNER ? !i.owner : chaveNome(i.owner) === ko)));
  }

  function rotulo(i) {
    if (i.owner) return `<strong>${esc(i.owner)}</strong>${i.sub ? ` <span class="sep">›</span> ${esc(i.sub)}` : ""}`;
    return `<span class="sem">sem owner</span>`;
  }

  // ── desenho ────────────────────────────────────────────────────────
  function chipsDe(i, o) {
    o = o || {};
    const c = [];
    if (i.status_prazo === "Atrasado") c.push(`<span class="chip atraso">Prazo ${dataCurta(i.prazo)} · atrasado</span>`);
    else if (i.status_prazo === "Hoje") c.push(`<span class="chip hoje">Prazo hoje</span>`);
    else if (i.status_prazo === "Em breve") c.push(`<span class="chip breve">Prazo ${dataCurta(i.prazo)}</span>`);
    else if (i.prazo) c.push(`<span class="chip">Prazo ${dataCurta(i.prazo)}</span>`);
    if (i.origem === "painel") c.push(`<span class="chip painel" title="Vem do painel do gerente">painel</span>`);
    if (i.central && i.estado === "aberto") c.push(`<span class="chip central" title="Enviado ao gerente; some quando ele mexer no painel">${esc(i.central.slice(0, 40))} · com o gerente</span>`);
    if (i.precisa_ok) c.push(`<span class="chip ok">meu ok</span>`);
    if (i.local !== "qualquer") c.push(`<span class="chip">${esc(NOMES[i.local])}</span>`);
    if (o.compacto) return c.join("");
    if (o.comBalde) c.push(`<span class="chip">${esc(NOMES[i.balde])}</span>`);
    if (!pref.area) c.push(`<span class="chip">${esc(NOMES[i.area])}</span>`);
    if (!o.naTriagem && (i.triagem === "ficou_de_ontem" || i.triagem === "ficou_da_semana")) {
      c.push(`<span class="chip breve">${esc(MOTIVOS[i.triagem].toLowerCase())}</span>`);
    }
    if (i.escorregou > 1) c.push(`<span class="chip" title="Vezes que voltou para a triagem">escorregou ${i.escorregou}×</span>`);
    return c.join("");
  }

  function cartao(i, o) {
    o = o || {};
    const desc = (i.titulo || "") + (i.nota ? (i.titulo ? "\n" : "") + i.nota : "");
    return `
      <li class="item${o.compacto ? " compacto" : ""}${selecionados.has(i.id) ? " sel" : ""}" data-id="${esc(i.id)}">
        ${o.arrastavel ? `<span class="puxador" data-arrastar aria-label="Arrastar para reordenar" title="Arrastar">⋮⋮</span>` : ""}
        <button type="button" class="feito" data-acao="selecionar" aria-label="Selecionar para concluir" aria-pressed="${selecionados.has(i.id)}"></button>
        <button type="button" class="corpo" data-acao="abrir">
          <div class="cab">${rotulo(i)}</div>
          ${desc ? `<div class="desc">${esc(desc)}</div>` : ""}
          <div class="meta">${chipsDe(i, o)}</div>
        </button>
      </li>`;
  }

  function lista(itens, o) {
    o = o || {};
    const attrs = o.balde ? ` data-soltar data-balde="${o.balde}"` : "";
    return `<ul class="lista"${attrs}>${itens.map(i => cartao(i, o)).join("")}</ul>`;
  }

  function secao(titulo, itens, o) {
    o = o || {};
    if (!itens.length && !o.sempre) return "";
    return `<h2 class="secao">${esc(titulo)} <span class="n">${o.extra || itens.length}</span></h2>${lista(itens, o)}`;
  }

  function desenhar() {
    const v = loja.vista();
    const todos = v.itens;
    const itens = filtrar(todos);
    const em = b => itens.filter(i => i.balde === b).sort(porOrdem);
    const triagem = itens.filter(i => i.triagem).sort(porOrdem);
    const agoraTodos = todos.filter(i => i.balde === "agora").length;

    $("#cTriagem").textContent = triagem.length || "";
    const comFiltro = itens.length !== todos.length;
    $("#cAgora").textContent = comFiltro ? (em("agora").length || "") : agoraTodos + "/" + v.limite_agora;
    $("#cAgora").title = comFiltro ? "Com o filtro; no total: " + agoraTodos + " de " + v.limite_agora : "";
    $("#cSemana").textContent = em("semana").length || "";
    const mais = em("depois").length + em("algum_dia").length + em("aguardando").length;
    $("#cMais").textContent = mais || "";
    $("#cQuadro").textContent = itens.length || "";

    const abaNav = pref.aba === "feitas" ? pref.abaAntes : pref.aba;
    document.querySelectorAll(".abas button").forEach(b => b.classList.toggle("on", b.dataset.aba === abaNav));
    document.querySelectorAll(".grupo").forEach(g => {
      g.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === pref[g.dataset.filtro]));
    });
    document.body.classList.toggle("largo", pref.aba === "quadro");
    desenharFiltroOwner();
    desenharDatalists();
    desenharSync();
    desenharSelecao();

    const main = $("#vista");
    if (!loja.configurado) {
      main.innerHTML = `<div class="vazio"><strong>Ligue o app à planilha</strong>Toque em ⚙ e cole a URL e o token.</div>`;
      return;
    }

    let html = "";
    if (pref.aba === "triagem") {
      html = desenharTriagem(triagem);
    } else if (pref.aba === "agora") {
      const prazos = itens.filter(i => ["Atrasado", "Hoje", "Em breve"].includes(i.status_prazo) && i.balde !== "agora").sort(porPrazo);
      html += secao("Prazos chegando", prazos, { comBalde: true });
      html += secao("Agora", em("agora"), { balde: "agora", arrastavel: true, sempre: true,
        extra: (comFiltro ? em("agora").length + " aqui · " : "") + agoraTodos + " de " + v.limite_agora + (comFiltro ? " no total" : "") });
      if (!em("agora").length) {
        html += `<div class="vazio"><strong>Nada em Agora</strong>${triagem.length ? "Passe pela triagem para escolher até " + v.limite_agora + "." : "Escolha até " + v.limite_agora + " em Semana ou Mais."}</div>`;
      }
    } else if (pref.aba === "semana") {
      html = secao("Esta semana", em("semana"), { balde: "semana", arrastavel: true, sempre: true });
      if (!em("semana").length) html += `<div class="vazio"><strong>Semana livre</strong>Nada marcado para esta semana.</div>`;
    } else if (pref.aba === "mais") {
      html += secao("Aguardando alguém", em("aguardando"), { balde: "aguardando", arrastavel: true, sempre: true });
      html += secao("Depois", em("depois"), { balde: "depois", arrastavel: true, sempre: true });
      html += secao("Algum dia", em("algum_dia"), { balde: "algum_dia", arrastavel: true, sempre: true });
    } else if (pref.aba === "feitas") {
      html = desenharFeitas();
    } else {
      html = desenharQuadro(itens, v);
    }
    // owner escolhido sem nada aberto (ex.: só existe no histórico)
    if (pref.owner && !itens.length && pref.aba !== "quadro" && pref.aba !== "feitas") {
      const nomeF = pref.owner === SEM_OWNER ? "Sem owner" : pref.owner;
      const nHist = filtrar(loja.historico()).length;
      html = `<div class="vazio"><strong>${esc(nomeF)}: nada aberto</strong>` +
        (nHist ? `${nHist} no histórico.<br><button type="button" class="bt-contorno" data-acao="ver-feitas">Ver o histórico</button>`
               : "Nenhuma tarefa com este filtro.") +
        `<br><button type="button" class="bt-contorno" data-acao="limpar-owner">Ver todos os owners</button></div>`;
    } else if (comFiltro && pref.aba !== "triagem" && pref.aba !== "feitas") {
      html += `<p class="fraco filtro-aviso">Filtro ligado: ${todos.length - itens.length} tarefa(s) escondida(s).</p>`;
    }
    if (pref.owner && chaveNome(pref.owner) === chaveNome(OWNER_PAINEL)) html = `<p class="fraco ponte-info">${esc(textoPonte())}</p>` + html;
    const pend = respostasPendentes(novoEstado(todos));
    if (pend.length && ["agora", "triagem"].includes(pref.aba) || pend.length && pref.owner && chaveNome(pref.owner) === chaveNome(OWNER_PAINEL)) {
      html = `<div class="lembrete"><strong>Falta o "respondi"</strong> · ${pend.map(i => "Nº " + esc(i.ref)).join(", ")}: ` +
        `você respondeu ao gerente e vale quando disser "respondi" na conversa dele.</div>` + html;
    }
    main.innerHTML = html;
  }

  function textoPonte() {
    const p = loja.ponte;
    if (!p || !p.quando) return "Painel do gerente: ainda não sincronizado pela ponte.";
    const d = new Date(p.quando);
    const q = dataCurta(dataISO(d)) + " " + horaCurta(p.quando);
    return "Painel do gerente · última sincronização: " + q + (p.maquina ? " (" + p.maquina + ")" : "");
  }

  // ── histórico: feitas e soltas, por semana ─────────────────────────
  let limiteFeitas = 100;
  let buscandoHistorico = false;
  // concluido_em: data pura (importação) ou carimbo UTC do app → dia no fuso do aparelho
  function diaLocal(s) {
    s = String(s || "");
    if (s.length > 10) { const d = new Date(s); return isNaN(d) ? s.slice(0, 10) : dataISO(d); }
    return s;
  }
  function dataLonga(iso) { const [a, m, d] = iso.split("-"); return d + "/" + m + "/" + a; }

  function nomeSemana(seg, segHoje) {
    const dias = diasEntre(seg, segHoje);
    if (dias === 0) return "Esta semana";
    if (dias === 7) return "Semana passada";
    return "Semana de " + (dias < 180 ? dataCurta(seg) : dataLonga(seg));
  }

  function cartaoFeito(i, o) {
    o = o || {};
    const quando = diaLocal(i.concluido_em);
    const q = ehDataISO(quando) ? dataCurta(quando) : "";
    const chip = i.estado === "feito"
      ? `<span class="chip ok">feita ${q}</span>`
      : `<span class="chip">solta ${q}${i.motivo ? " · " + esc(i.motivo) : ""}</span>`;
    const espera = i.central ? `<span class="chip central">com o gerente</span>` : "";
    const desc = (i.titulo || "") + (i.nota ? (i.titulo ? "\n" : "") + i.nota : "");
    return `
      <li class="item feita${i.estado === "solto" ? " solta" : ""}${o.compacto ? " compacto" : ""}" data-id="${esc(i.id)}">
        <button type="button" class="corpo" data-acao="expandir">
          <div class="cab">${rotulo(i)}</div>
          ${desc ? `<div class="desc">${esc(desc)}</div>` : ""}
          <div class="meta">${chip}${espera}${!pref.area ? `<span class="chip">${esc(NOMES[i.area])}</span>` : ""}</div>
        </button>
        ${i.origem !== "painel" ? `<button type="button" class="bt-contorno bt-reabrir bt-excluir" data-acao="excluir" title="Anotada por engano: some de tudo">Excluir</button>` : ""}
        <button type="button" class="bt-contorno bt-reabrir" data-acao="reabrir">Reabrir</button>
      </li>`;
  }

  function desenharFeitas() {
    const todas = filtrar(loja.historico());
    const segHoje = segundaDaSemana(dataISO(new Date()));
    let html = `<div class="feitas-topo">
        <button type="button" class="bt-contorno" data-acao="voltar-mais">← Voltar</button>
        <span class="fraco">${buscandoHistorico ? "buscando na planilha…" : loja.historicoEm ? "planilha lida às " + horaCurta(loja.historicoEm) : ""}</span>
      </div>`;
    if (!todas.length) {
      return html + `<div class="vazio"><strong>Nada no histórico${pref.owner || pref.area ? " com este filtro" : ""}</strong>` +
        `O que você concluir ou soltar aparece aqui.</div>`;
    }
    const grupos = [];
    todas.slice(0, limiteFeitas).forEach(i => {
      const d = diaLocal(i.concluido_em);
      const seg = ehDataISO(d) ? segundaDaSemana(d) : "";
      let g = grupos[grupos.length - 1];
      if (!g || g.seg !== seg) grupos.push(g = { seg, itens: [] });
      g.itens.push(i);
    });
    grupos.forEach(g => {
      const feitas = g.itens.filter(i => i.estado === "feito").length;
      html += `<h2 class="secao">${esc(g.seg ? nomeSemana(g.seg, segHoje) : "Sem data")} <span class="n">${feitas} feita(s)` +
        `${g.itens.length > feitas ? " · " + (g.itens.length - feitas) + " solta(s)" : ""}</span></h2>` +
        `<ul class="lista">${g.itens.map(cartaoFeito).join("")}</ul>`;
    });
    if (todas.length > limiteFeitas) {
      html += `<button type="button" class="bt-contorno bt-historico" data-acao="mais-feitas">Mostrar mais (${todas.length - limiteFeitas})</button>`;
    }
    return html;
  }

  async function abrirFeitas() {
    if (pref.aba !== "feitas") pref.abaAntes = pref.aba;
    pref.aba = "feitas"; gravarPref(); limiteFeitas = 100;
    if ($("#dlgConfig").open) $("#dlgConfig").close();
    buscandoHistorico = true; desenhar(); window.scrollTo(0, 0);
    const r = await loja.carregarHistorico();
    buscandoHistorico = false;
    if (!r.ok && r.motivo !== "sem_config") avisar("Não consegui ler o histórico da planilha: " + (r.mensagem || "sem conexão") + ". Mostrando o guardado no aparelho.");
    if (pref.aba === "feitas" && !arrastando) desenhar();
  }

  // histórico em segundo plano (coluna Feitas do quadro, estados vazios): no máximo a cada 10 min
  let ultimaBuscaHist = 0;
  function historicoEmDia() {
    if (buscandoHistorico || Date.now() - ultimaBuscaHist < 10 * 60 * 1000) return;
    ultimaBuscaHist = Date.now();
    buscandoHistorico = true;
    loja.carregarHistorico().then(() => { buscandoHistorico = false; if (!arrastando) desenhar(); });
  }

  // ── filtro por owner e listas de sugestão ─────────────────────────
  function desenharFiltroOwner() {
    const sel = $("#selOwner");
    const owners = loja.owners();
    const semOwner = loja.vista().itens.filter(i => !i.owner).length;
    const op = o => `<option value="${esc(o.owner)}">${esc(o.owner)}${o.abertos ? " (" + o.abertos + ")" : ""}</option>`;
    const comAbertos = owners.filter(o => o.abertos), soHist = owners.filter(o => !o.abertos);
    const opcoes = [`<option value="">Todos os owners</option>`]
      .concat(comAbertos.map(op))
      .concat(semOwner ? [`<option value="${SEM_OWNER}">Sem owner (${semOwner})</option>`] : [])
      .concat(soHist.length ? [`<optgroup label="Só no histórico">${soHist.map(op).join("")}</optgroup>`] : []);
    const html = opcoes.join("");
    if (sel.dataset.html !== html) { sel.innerHTML = html; sel.dataset.html = html; }
    if (pref.owner && pref.owner !== SEM_OWNER && !owners.some(o => o.owner === pref.owner)) pref.owner = "";
    sel.value = pref.owner;
    sel.classList.toggle("on", !!pref.owner);
  }

  function desenharDatalists() {
    const owners = loja.owners();
    const h = owners.map(o => `<option value="${esc(o.owner)}">`).join("");
    const dl = $("#dlOwners");
    if (dl.dataset.html !== h) { dl.innerHTML = h; dl.dataset.html = h; }
  }

  function preencherSubs(datalist, owner) {
    const o = loja.owners().find(x => chaveNome(x.owner) === chaveNome(owner));
    datalist.innerHTML = o ? o.subs.map(s => `<option value="${esc(s)}">`).join("") : "";
  }

  // ── triagem ───────────────────────────────────────────────────────
  let triagemPular = new Set();
  function desenharTriagem(triagem) {
    const fila = triagem.filter(i => !triagemPular.has(i.id));
    if (!triagem.length) return `<div class="vazio"><strong>Triagem em dia</strong>O que ficar para trás volta para cá, sem cor de atraso.</div>`;
    if (!fila.length) {
      return `<div class="vazio"><strong>Você pulou ${triagem.length}</strong><button type="button" class="bt-contorno" data-acao="recomecar-triagem">Ver de novo</button></div>`;
    }
    const i = fila[0];
    const v = loja.vista();
    const agoraCheio = v.itens.filter(x => x.balde === "agora").length >= v.limite_agora;
    const recentes = loja.owners().slice(0, 6);
    const ownerBts = recentes.map(o =>
      `<button type="button" data-acao="owner" data-v="${esc(o.owner)}" class="${chaveNome(i.owner) === chaveNome(o.owner) ? "on" : ""}">${esc(o.owner)}</button>`).join("");
    const semOwner = !i.owner;
    const destinos = DESTINOS.map(b => {
      const r = b === "agora" ? (i.balde === "agora" ? "Continua hoje" : "Agora") : NOMES[b];
      const dica = semOwner ? ' title="Escolha o owner antes"' : (b === "agora" && agoraCheio && i.balde !== "agora" ? ' title="Agora está cheio"' : "");
      return `<button type="button" data-acao="mover" data-v="${b}"${semOwner ? " disabled" : ""}${dica}>${r}</button>`;
    }).join("");
    const desc = (i.titulo || "") + (i.nota ? (i.titulo ? "\n" : "") + i.nota : "");
    return `
      <div class="triagem-cartao" data-id="${esc(i.id)}">
        <div class="motivo"><span>${esc(MOTIVOS[i.triagem] || "")}${i.escorregou ? " · escorregou " + i.escorregou + "×" : ""}</span><span>${triagem.length - fila.length + 1} de ${triagem.length}</span></div>
        <div class="cab grande">${rotulo(i)}</div>
        ${desc ? `<div class="desc-cheia">${esc(desc)}</div>` : ""}
        <div class="meta">${chipsDe(i, { naTriagem: true, comBalde: i.balde !== "entrada" })}</div>
        <p class="rotulo">Owner${semOwner ? " <em>(obrigatório)</em>" : ""}</p>
        <div class="areas">${ownerBts}</div>
        <div class="linha triagem-campos">
          <input id="triOwner" list="dlOwners" maxlength="80" placeholder="outro owner…" value="${esc(i.owner)}" aria-label="Owner">
          <input id="triSub" list="dlTriSubs" maxlength="80" placeholder="sub (pavimento, grupo…)" value="${esc(i.sub)}" aria-label="Sub">
          <datalist id="dlTriSubs"></datalist>
        </div>
        <p class="rotulo">Quando</p>
        <div class="baldes">${destinos}</div>
        <div class="triagem-secundario">
          <button type="button" data-acao="concluir">Já fiz</button>
          <button type="button" data-acao="soltar">Soltar</button>
          <button type="button" data-acao="abrir">Editar</button>
          <button type="button" data-acao="pular">Pular</button>
        </div>
      </div>`;
  }

  // triagem: owner e sub digitados gravam ao sair do campo
  document.addEventListener("change", ev => {
    const alvo = ev.target.closest(".triagem-cartao");
    if (!alvo) return;
    const id = alvo.dataset.id;
    if (ev.target.id === "triOwner") {
      const v = ev.target.value.trim();
      if (v) fazer({ acao: "atualizar", id, campos: { owner: v } }, "Owner: " + v);
    } else if (ev.target.id === "triSub") {
      fazer({ acao: "atualizar", id, campos: { sub: ev.target.value } });
    }
  });
  document.addEventListener("focusin", ev => {
    if (ev.target.id === "triSub") preencherSubs($("#dlTriSubs"), $("#triOwner").value);
  });

  // ── quadro (kanban) ───────────────────────────────────────────────
  function desenharQuadro(itens, v) {
    const vazia = b => !itens.some(i => i.balde === b);
    const saltos = COLUNAS.map(b => `<button type="button" data-saltar="${b}"${vazia(b) ? ' class="vazio"' : ""}>${NOMES[b]}</button>`).join("");
    const cols = COLUNAS.map(b => {
      const doBalde = itens.filter(i => i.balde === b).sort(porOrdem);
      const totalAgora = v.itens.filter(i => i.balde === "agora").length + "/" + v.limite_agora;
      const n = b !== "agora" ? doBalde.length : itens.length !== v.itens.length ? doBalde.length + " · " + totalAgora : totalAgora;
      let corpo;
      if (pref.faixas) {
        const grupos = [];
        const idx = {};
        doBalde.forEach(i => {
          const k = i.owner ? chaveNome(i.owner) : SEM_OWNER;
          if (!(k in idx)) { idx[k] = grupos.length; grupos.push({ nome: i.owner, itens: [] }); }
          grupos[idx[k]].itens.push(i);
        });
        corpo = grupos.map(g => {
          const chave = b + "|" + (g.nome ? chaveNome(g.nome) : SEM_OWNER);
          const rec = !!(pref.recolhidas || {})[chave];
          return `<li class="faixa"><button type="button" data-faixa="${esc(chave)}" aria-expanded="${!rec}">` +
            `<span class="seta">${rec ? "▸" : "▾"}</span><span class="nome">${g.nome ? esc(g.nome) : "sem owner"}</span>` +
            `${rec ? `<span class="pill">${g.itens.length}</span>` : ""}</button></li>` +
            (rec ? "" : g.itens.map(i => cartao(i, { compacto: true, arrastavel: true })).join(""));
        }).join("");
      } else {
        corpo = doBalde.map(i => cartao(i, { compacto: true, arrastavel: true })).join("");
      }
      return `<section class="coluna${doBalde.length ? "" : " vazia"}" data-col="${b}" title="${doBalde.length ? "" : NOMES[b] + ": vazio"}">
          <header><span>${NOMES[b]}</span><span class="n">${n}</span></header>
          <ul class="lista" data-soltar data-balde="${b}">${corpo}</ul>
        </section>`;
    }).join("");
    let colHist = "", saltoHist = "";
    if (pref.owner && pref.owner !== SEM_OWNER) {
      historicoEmDia();
      const hist = filtrar(loja.historico());
      const MAX = 30;
      colHist = `<section class="coluna coluna-hist${hist.length ? "" : " vazia"}" data-col="feitas">
          <header><span>Feitas</span><span class="n">${hist.length}</span></header>
          <ul class="lista">${hist.slice(0, MAX).map(i => cartaoFeito(i, { compacto: true })).join("") ||
            `<li class="fraco" style="list-style:none;padding:6px">${buscandoHistorico ? "buscando…" : "nada ainda"}</li>`}</ul>
          ${hist.length > MAX ? `<button type="button" class="bt-contorno mais-hist" data-acao="ver-feitas">Ver todas (${hist.length})</button>` : ""}
        </section>`;
      saltoHist = `<button type="button" data-saltar="feitas">Feitas</button>`;
    }
    return `
      <div class="quadro-topo">
        <div class="saltos">${saltos}${saltoHist}</div>
        <button type="button" id="btFaixas" class="bt-contorno${pref.faixas ? " on" : ""}">Faixas por owner</button>
      </div>
      <div class="quadro" id="quadro">${cols}${colHist}</div>`;
  }

  document.addEventListener("click", ev => {
    const s = ev.target.closest("[data-saltar]");
    if (s) {
      const col = document.querySelector(`.coluna[data-col="${s.dataset.saltar}"]`);
      if (col) col.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
      return;
    }
    if (ev.target.closest("#btFaixas")) { pref.faixas = !pref.faixas; gravarPref(); desenhar(); return; }
    const fx = ev.target.closest("[data-faixa]");
    if (fx) {
      pref.recolhidas = pref.recolhidas || {};
      if (pref.recolhidas[fx.dataset.faixa]) delete pref.recolhidas[fx.dataset.faixa];
      else pref.recolhidas[fx.dataset.faixa] = true;
      gravarPref(); desenhar();
    }
  });

  // ── arrastar (ponteiro: toque e mouse) ────────────────────────────
  // Começa pelo puxador ⋮⋮. Solta numa lista [data-soltar]; a ordem nova é
  // a média entre os vizinhos que estão à vista (uma operação só).
  function alvoSob(x, y) {
    const el = document.elementFromPoint(x, y);
    return el && el.closest("[data-soltar]");
  }

  function iniciarArraste(ev, puxador) {
    const li = puxador.closest(".item");
    if (!li) return;
    ev.preventDefault();
    const r = li.getBoundingClientRect();
    const fantasma = li.cloneNode(true);
    fantasma.classList.add("fantasma");
    fantasma.style.width = r.width + "px";
    fantasma.style.left = r.left + "px";
    fantasma.style.top = r.top + "px";
    document.body.appendChild(fantasma);
    const marca = document.createElement("li");
    marca.className = "marca";
    marca.style.height = r.height + "px";
    li.after(marca);
    li.classList.add("erguido");
    arrastando = {
      li, id: li.dataset.id, fantasma, marca, dx: ev.clientX - r.left, dy: ev.clientY - r.top,
      x: ev.clientX, y: ev.clientY, pointerId: ev.pointerId, origem: li.parentElement,
      antId: vizinhoOriginal(li, -1), proxId: vizinhoOriginal(li, 1),
    };
    document.body.classList.add("arrastando");     // tira o encaixe do quadro para a rolagem pela borda funcionar
    try { puxador.setPointerCapture(ev.pointerId); } catch (e) {}
    requestAnimationFrame(rolarNaBorda);
  }

  function moverArraste(ev) {
    const a = arrastando;
    if (!a || ev.pointerId !== a.pointerId) return;
    a.x = ev.clientX; a.y = ev.clientY;
    a.fantasma.style.left = (a.x - a.dx) + "px";
    a.fantasma.style.top = (a.y - a.dy) + "px";
    const alvo = alvoSob(a.x, a.y);
    if (!alvo) return;
    const filhos = [...alvo.querySelectorAll(":scope > li.item:not(.erguido)")];
    let antesDe = null;
    for (const f of filhos) {
      const fr = f.getBoundingClientRect();
      if (a.y < fr.top + fr.height / 2) { antesDe = f; break; }
    }
    if (antesDe) { if (a.marca.nextSibling !== antesDe) alvo.insertBefore(a.marca, antesDe); }
    else if (alvo.lastElementChild !== a.marca) alvo.appendChild(a.marca);
  }

  // rola a página (vertical) e o quadro (horizontal) quando o dedo encosta na borda
  function rolarNaBorda() {
    const a = arrastando;
    if (!a) return;
    const m = 48, vel = 14;
    if (a.y < m) window.scrollBy(0, -vel);
    else if (a.y > window.innerHeight - m - 70) window.scrollBy(0, vel);
    const q = $("#quadro");
    if (q) {
      if (a.x < m) q.scrollLeft -= 8;
      else if (a.x > window.innerWidth - m) q.scrollLeft += 8;
    }
    requestAnimationFrame(rolarNaBorda);
  }

  function terminarArraste(ev, cancelar) {
    const a = arrastando;
    if (!a || (ev && ev.pointerId !== a.pointerId)) return;
    arrastando = null;
    document.body.classList.remove("arrastando");
    a.fantasma.remove();
    a.li.classList.remove("erguido");
    const destino = a.marca.parentElement;
    if (cancelar || !destino || !destino.matches("[data-soltar]")) { a.marca.remove(); desenhar(); return; }
    const vizinho = (el, dir) => {
      let n = dir < 0 ? el.previousElementSibling : el.nextElementSibling;
      while (n && (!n.classList.contains("item") || n === a.li)) n = dir < 0 ? n.previousElementSibling : n.nextElementSibling;
      return n;
    };
    const ant = vizinho(a.marca, -1), prox = vizinho(a.marca, 1);
    a.marca.remove();
    const balde = destino.dataset.balde;
    const it = loja.vista().itens.find(i => i.id === a.id);
    if (!it) { desenhar(); return; }
    const ordemDe = el => { const x = el && loja.vista().itens.find(i => i.id === el.dataset.id); return x ? x.ordem_efetiva : null; };
    const p = ordemDe(ant), n = ordemDe(prox);
    if (destino === a.origem && (ant ? ant.dataset.id : null) === a.antId && (prox ? prox.dataset.id : null) === a.proxId) {
      desenhar(); return;                           // soltou no mesmo lugar
    }
    let ordem;
    if (p !== null && n !== null) ordem = (p + n) / 2;
    else if (p !== null) ordem = p + 1;
    else if (n !== null) ordem = n - 1;
    else ordem = 1;
    if (p !== null && n !== null && Math.abs(n - p) < 1e-6) {
      renumerar(balde, destino, a.id);
      return;
    }
    const campos = { ordem };
    if (balde !== it.balde) campos.balde = balde;
    fazer({ acao: "atualizar", id: a.id, campos }, balde !== it.balde ? NOMES[balde] + ": " + (it.owner || it.titulo) : "");
    desenhar();
  }

  function vizinhoOriginal(li, dir) {
    let n = dir < 0 ? li.previousElementSibling : li.nextElementSibling;
    while (n && !n.classList.contains("item")) n = dir < 0 ? n.previousElementSibling : n.nextElementSibling;
    return n ? n.dataset.id : null;
  }

  // números colados demais: renumera o grupo inteiro na ordem que está na tela
  function renumerar(balde, ul, idMovido) {
    const visiveis = [...ul.querySelectorAll(":scope > li.item")].map(li => li.dataset.id);
    const todos = loja.vista().itens.filter(i => i.balde === balde || i.id === idMovido).sort(porOrdem).map(i => i.id);
    const resto = todos.filter(id => visiveis.indexOf(id) < 0);
    const ordemFinal = visiveis.concat(resto);
    ordemFinal.forEach((id, k) => {
      const campos = { ordem: k + 1 };
      if (id === idMovido) campos.balde = balde;
      loja.executar({ acao: "atualizar", id, campos, forcar: true });
    });
    desenhar();
  }

  document.addEventListener("pointerdown", ev => {
    const p = ev.target.closest("[data-arrastar]");
    if (p && ev.button === 0) iniciarArraste(ev, p);
  });
  document.addEventListener("pointermove", moverArraste);
  document.addEventListener("pointerup", ev => terminarArraste(ev, false));
  document.addEventListener("pointercancel", ev => terminarArraste(ev, true));
  document.addEventListener("keydown", ev => { if (ev.key === "Escape" && arrastando) terminarArraste(null, true); });

  // ── sincronização ─────────────────────────────────────────────────
  function desenharSync() {
    const bt = $("#btSync");
    let estado = "ok", txt = "";
    if (!loja.configurado) { estado = ""; txt = "sem ligação"; }
    else if (girando) { estado = "girando"; txt = "sincronizando…"; }
    else if (loja.erroSync) { estado = "erro"; txt = loja.pendentes ? loja.pendentes + " a enviar" : "sem conexão"; }
    else if (loja.pendentes) { estado = "pendente"; txt = loja.pendentes + " a enviar"; }
    else { txt = loja.ultimaSync ? "em dia " + horaCurta(loja.ultimaSync) : "—"; }
    bt.dataset.estado = estado;
    $("#txtSync").textContent = txt;
    bt.title = loja.erroSync ? "Último erro: " + loja.erroSync + " — toque para tentar de novo" : "Sincronizar agora";
  }

  async function sincronizar(manual) {
    if (!loja.configurado || arrastando) return;
    girando = true; desenharSync();
    const r = await loja.sincronizar();
    girando = false;
    if (!arrastando) desenhar();
    if (r.rejeitadas && r.rejeitadas.length) {
      avisar("O servidor recusou " + r.rejeitadas.length + " alteração(ões): " + r.rejeitadas[0].erro.mensagem, "", null, 9000);
    } else if (r.motivo === "servidor_antigo") {
      avisar(r.mensagem, "", null, 10000);
    } else if (manual && !r.ok) {
      avisar(r.mensagem || "Sem conexão. As alterações ficam guardadas.");
    }
  }

  // ── ações na lista, no quadro e na triagem ────────────────────────
  function itemDe(id) { return loja.vista().itens.find(i => i.id === id); }
  function nomeCurto(it) {
    const t = (it.titulo || "").split("\n")[0];
    return it.owner ? it.owner + (it.sub ? " › " + it.sub : (t ? ": " + t.slice(0, 40) : "")) : t;
  }

  document.addEventListener("click", ev => {
    const bt = ev.target.closest("[data-acao]");
    if (!bt || bt.disabled) return;
    const alvo = bt.closest("[data-id]");
    const id = alvo && alvo.dataset.id;
    const a = bt.dataset.acao;
    if (a === "recomecar-triagem") { triagemPular = new Set(); desenhar(); return; }
    if (a === "ver-feitas") { abrirFeitas(); return; }
    if (a === "limpar-owner") { pref.owner = ""; gravarPref(); desenhar(); return; }
    if (a === "voltar-mais") { pref.aba = pref.abaAntes || "mais"; gravarPref(); desenhar(); window.scrollTo(0, 0); return; }
    if (a === "mais-feitas") { limiteFeitas += 100; desenhar(); return; }
    if (!id) return;
    if (a === "expandir") { alvo.classList.toggle("expandida"); return; }
    if (a === "excluir") {
      const h = loja.historico().find(i => i.id === id);
      if (h) excluirItem(h);
      return;
    }
    if (a === "reabrir") {
      const h = loja.historico().find(i => i.id === id);
      fazer({ acao: "reabrir", id }, "Reaberta: " + (h ? nomeCurto(h) : "tarefa") + ". Está na triagem.");
      return;
    }
    const it = itemDe(id);
    if (!it) return;
    if (a === "selecionar") {
      if (selecionados.has(id)) selecionados.delete(id); else selecionados.add(id);
      alvo.classList.toggle("sel", selecionados.has(id));
      bt.setAttribute("aria-pressed", selecionados.has(id));
      desenharSelecao();
    } else if (a === "concluir") {
      selecionados.delete(id);
      fazer({ acao: "concluir", id }, "Concluída: " + nomeCurto(it), () => desfazerFechamento(it));
    } else if (a === "abrir") {
      abrirItem(it);
    } else if (a === "mover") {
      fazer({ acao: "atualizar", id, campos: { balde: bt.dataset.v } }, NOMES[bt.dataset.v] + ": " + nomeCurto(it));
    } else if (a === "owner") {
      fazer({ acao: "atualizar", id, campos: { owner: bt.dataset.v } }, "Owner: " + bt.dataset.v);
    } else if (a === "soltar") {
      pedirSoltar(it);
    } else if (a === "pular") {
      triagemPular.add(id); desenhar();
    }
  });

  // ── seleção para concluir (o círculo marca; o botão do topo conclui) ──
  function desenharSelecao() {
    const abertos = new Set(loja.vista().itens.map(i => i.id));
    [...selecionados].forEach(id => { if (!abertos.has(id)) selecionados.delete(id); });
    const n = selecionados.size;
    $("#btConcluirSel").hidden = !n;
    $("#btLimparSel").hidden = !n;
    $("#btMoverSel").hidden = !n;
    $("#nSel").textContent = n;
    document.body.classList.toggle("selecionando", n > 0);
  }

  $("#btConcluirSel").addEventListener("click", () => {
    const itens = [...selecionados].map(itemDe).filter(Boolean);
    selecionados.clear();
    const aDecidir = itens.filter(it => it.origem === "painel" && it.situacao === "a decidir");
    const feitos = itens.filter(it => aDecidir.indexOf(it) < 0 && loja.executar({ acao: "concluir", id: it.id }).ok);
    const doPainel = aDecidir;
    desenhar();
    const resto = doPainel.length ? " · " + doPainel.length + " \"a decidir\" ficaram (use Responder)" : "";
    if (feitos.length) {
      avisar((feitos.length === 1 ? "Concluída: " + nomeCurto(feitos[0]) : feitos.length + " tarefas concluídas") + resto,
        "Desfazer", () => feitos.forEach(desfazerFechamento), 8000);
    } else if (doPainel.length) {
      avisar("Itens \"a decidir\" se decidem com o gerente: abra e use Responder.");
    }
  });

  // mover selecionados: um grupo para todos, no fim dele, mantendo a ordem em que estavam
  $("#btMoverSel").addEventListener("click", () => {
    const n = selecionados.size;
    $("#dlgMoverTit").textContent = "Mover " + (n === 1 ? "1 tarefa" : n + " tarefas") + " para";
    $("#dlgMoverBaldes").innerHTML = ["entrada"].concat(DESTINOS).map(b =>
      `<button type="button" data-balde="${b}">${b === "entrada" ? "Triagem" : NOMES[b]}</button>`).join("");
    $("#dlgMover").showModal();
  });
  $("#dlgMoverBaldes").addEventListener("click", ev => {
    const b = ev.target.closest("[data-balde]");
    if (!b) return;
    $("#dlgMover").close();
    moverSelecionados(b.dataset.balde, false);
  });

  function moverSelecionados(balde, forcar) {
    const itens = [...selecionados].map(itemDe).filter(Boolean)
      .sort((x, y) => COLUNAS.indexOf(x.balde) - COLUNAS.indexOf(y.balde) || x.ordem_efetiva - y.ordem_efetiva);
    const mover = itens.filter(i => i.balde !== balde);
    if (!mover.length) { avisar("Já estão em " + (balde === "entrada" ? "Triagem" : NOMES[balde]) + "."); return; }
    if (balde === "agora" && !forcar) {
      const v = loja.vista();
      const total = v.itens.filter(i => i.balde === "agora").length + mover.length;
      if (total > v.limite_agora) {
        avisar("Agora ficaria com " + total + " (limite " + v.limite_agora + ").", "Pôr mesmo assim", () => moverSelecionados(balde, true), 8000);
        return;
      }
    }
    const antes = mover.map(i => ({ id: i.id, balde: i.balde, ordem: i.ordem_efetiva }));
    const ok = mover.filter(i => loja.executar({ acao: "atualizar", id: i.id, campos: { balde }, forcar: true }).ok).length;
    selecionados.clear();
    desenhar();
    avisar((ok === 1 ? "1 tarefa" : ok + " tarefas") + " → " + (balde === "entrada" ? "Triagem" : NOMES[balde]), "Desfazer", () => {
      antes.forEach(a => loja.executar({ acao: "atualizar", id: a.id, campos: { balde: a.balde, ordem: a.ordem }, forcar: true }));
    }, 8000);
  }
  $("#btLimparSel").addEventListener("click", () => { selecionados.clear(); desenhar(); });

  // desfazer um pedido: exclui (vira "desfez" para a central, ou some antes de a ponte levar)
  function desfazerPedido(id) {
    fazer({ acao: "excluir", id }, "Pedido cancelado.");
  }

  // excluir = anotada por engano: some das listas e do histórico. Desfazer traz de volta (sem o pedido, se era um).
  function excluirItem(it) {
    selecionados.delete(it.id);
    const eraPedido = !!it.central;
    fazer({ acao: "excluir", id: it.id }, "Excluída: " + nomeCurto(it) + (eraPedido ? " (pedido cancelado)" : ""), () => {
      const r = fazer({ acao: "reabrir", id: it.id });
      if (!r.ok) return;
      if (it.estado === "feito") loja.executar({ acao: "concluir", id: it.id });           // volta ao histórico
      else if (it.estado === "solto") loja.executar({ acao: "soltar", id: it.id, motivo: it.motivo });
      else if (it.balde && it.balde !== "entrada") {
        loja.executar({ acao: "atualizar", id: it.id, campos: { balde: it.balde, ordem: it.ordem_efetiva }, forcar: true });
      }
      desenhar();
    });
  }

  // reabrir manda para a entrada; o "desfazer" devolve ao grupo e à posição de antes
  function desfazerFechamento(it) {
    const r = fazer({ acao: "reabrir", id: it.id });
    if (r.ok && it.balde && it.balde !== "entrada") {
      loja.executar({ acao: "atualizar", id: it.id, campos: { balde: it.balde, ordem: it.ordem_efetiva }, forcar: true });
    }
  }

  // ── diálogo da tarefa ─────────────────────────────────────────────
  let editando = null;
  function abrirItem(it) {
    editando = it;
    const f = $("#fItem");
    f.owner.value = it.owner || "";
    f.sub.value = it.sub || "";
    const ehPainel = it.origem === "painel";
    // painel: a descrição vem de lá (travada) e as notas do GS ficam num campo só dele
    f.titulo.value = ehPainel ? (it.titulo || "") : (it.titulo || "") + (it.nota ? (it.titulo ? "\n\n" : "") + it.nota : "");
    f.nota.value = ehPainel ? (it.nota || "") : "";
    $("#lblNota").hidden = !ehPainel;
    f.area.value = it.area;
    f.local.value = it.local;
    f.prazo.value = it.prazo || "";
    f.precisa_ok.checked = !!it.precisa_ok;
    const doPainel = it.origem === "painel";
    ["owner", "sub", "titulo", "prazo"].forEach(n => { f[n].readOnly = doPainel; });
    f.precisa_ok.disabled = doPainel;
    $("#dlgPainel").hidden = !doPainel;
    $("#dlgConcluir").hidden = doPainel && it.situacao === "a decidir";
    $("#dlgSoltar").hidden = false;
    $("#dlgExcluir").hidden = doPainel;
    $("#dlgResponder").hidden = !(doPainel && (it.situacao === "a decidir" || /Pergunta do gerente:/.test(it.titulo || "")));
    preencherSubs($("#dlSubs"), it.owner);
    $("#dlgBaldes").innerHTML = DESTINOS.map(b =>
      `<button type="button" data-balde="${b}" class="${it.balde === b ? "atual" : ""}">${NOMES[b]}</button>`).join("");
    $("#dlgItem").showModal();
  }

  $("#fItem").owner.addEventListener("input", ev => preencherSubs($("#dlSubs"), ev.target.value));

  $("#dlgBaldes").addEventListener("click", ev => {
    const b = ev.target.closest("[data-balde]");
    if (!b || !editando) return;
    if (!$("#fItem").owner.reportValidity()) return;
    if (salvarEdicao({ balde: b.dataset.balde })) $("#dlgItem").close("movido");
  });

  function posicaoExtrema(topo) {
    const it = editando;
    const irmaos = loja.vista().itens.filter(i => i.balde === it.balde && i.id !== it.id).map(i => i.ordem_efetiva);
    if (!irmaos.length) return it.ordem_efetiva;
    return topo ? Math.min.apply(null, irmaos) - 1 : Math.max.apply(null, irmaos) + 1;
  }
  $("#dlgTopo").addEventListener("click", () => {
    if (!editando || !$("#fItem").owner.reportValidity()) return;
    if (salvarEdicao({ ordem: posicaoExtrema(true) }, "Para o topo.")) $("#dlgItem").close("movido");
  });
  $("#dlgFim").addEventListener("click", () => {
    if (!editando || !$("#fItem").owner.reportValidity()) return;
    if (salvarEdicao({ ordem: posicaoExtrema(false) }, "Para o fim.")) $("#dlgItem").close("movido");
  });

  function camposDoForm() {
    const f = $("#fItem");
    return {
      owner: f.owner.value, sub: f.sub.value, titulo: f.titulo.value,
      area: f.area.value, local: f.local.value, prazo: f.prazo.value, precisa_ok: f.precisa_ok.checked,
      ...(editando && editando.origem === "painel" ? { nota: f.nota.value } : {}),
    };
  }

  // grava só o que mudou (mais o extra); devolve true se deu certo
  function salvarEdicao(extra, textoOk) {
    const novos = Object.assign(camposDoForm(), extra || {});
    const campos = {};
    Object.keys(novos).forEach(k => {
      const antes = editando[k] === undefined || editando[k] === null ? "" : editando[k];
      if (String(novos[k]).trim() !== String(antes).trim() || (extra && k in extra)) campos[k] = novos[k];
    });
    if (editando.nota && editando.origem !== "painel") { campos.titulo = novos.titulo; campos.nota = ""; }   // a nota da 0.1 entra na descrição
    if (!Object.keys(campos).length) return true;
    const r = fazer({ acao: "atualizar", id: editando.id, campos },
      textoOk || (extra && extra.balde ? NOMES[extra.balde] + ": " + nomeCurto(Object.assign({}, editando, novos)) : "Salvo."));
    return r.ok || (r.erro && r.erro.codigo === "limite_agora");
  }

  $("#dlgItem").addEventListener("close", () => {
    if ($("#dlgItem").returnValue === "salvar" && editando) salvarEdicao();
    $("#dlgItem").returnValue = "";
    if (!$("#dlgItem").open) editando = null;   // o evento chega depois; não apagar se já reabriu
  });
  $("#dlgConcluir").addEventListener("click", () => {
    if (!editando) return;
    const it = editando;
    if ($("#fItem").owner.value.trim()) salvarEdicao();
    $("#dlgItem").close("concluido");
    if (it.origem === "painel") { pedirCentral(it, "nota"); return; }
    fazer({ acao: "concluir", id: it.id }, "Concluída: " + nomeCurto(it), () => desfazerFechamento(it));
  });
  $("#dlgExcluir").addEventListener("click", () => {
    if (!editando) return;
    const it = editando;
    $("#dlgItem").close("excluido");
    excluirItem(it);
  });
  $("#dlgResponder").addEventListener("click", () => {
    if (!editando) return;
    const it = editando;
    salvarEdicao();
    $("#dlgItem").close("responder");
    pedirCentral(it, "resposta");
  });

  // itens do painel: nota do "feito" ou resposta, que viram recado para o gerente
  let central = null;
  function pedirCentral(it, modo) {
    central = { it, modo };
    const f = $("#fCentral");
    f.texto.value = "";
    const pergunta = ((it.titulo || "").match(/Pergunta do gerente: (.*)/) || [])[1] || "";
    const sugestao = ((it.titulo || "").match(/Sugestão: (.*)/) || [])[1] || "";
    $("#centralTit").textContent = modo === "nota" ? "Concluir " + nomeCurto(it) : "Responder ao gerente · " + it.sub;
    $("#centralSub").textContent = modo === "nota" ? "Vira um recado \"feito\" para o gerente conferir e fechar no painel."
      : (pergunta || "Decisão do item") + (sugestao ? " — sugestão: " + sugestao : "");
    $("#centralRotulo").textContent = modo === "nota" ? "Nota (opcional)" : "Resposta";
    f.texto.required = modo !== "nota";
    $("#centralRapidas").innerHTML = modo === "nota" ? "" :
      ["ok", "não", "depois"].concat(sugestao ? ["como sugerido"] : [])
        .map(r => `<button type="button" data-rapida="${esc(r === "como sugerido" ? "ok, como sugerido: " + sugestao : r)}">${esc(r)}</button>`).join("");
    $("#centralEnviar").textContent = modo === "nota" ? "Concluir e avisar" : "Enviar ao gerente";
    $("#dlgCentral").showModal();
  }
  $("#centralRapidas").addEventListener("click", ev => {
    const b = ev.target.closest("[data-rapida]");
    if (b) { $("#fCentral").texto.value = b.dataset.rapida; $("#fCentral").texto.focus(); }
  });
  $("#dlgCentral").addEventListener("close", () => {
    const d = $("#dlgCentral");
    if (d.returnValue !== "enviar" || !central) { central = null; return; }
    const { it, modo } = central;
    central = null;
    const texto = $("#fCentral").texto.value;
    if (modo === "nota") {
      fazer({ acao: "concluir", id: it.id, nota: texto }, "Concluída e avisada ao gerente: " + nomeCurto(it), () => desfazerFechamento(it));
    } else {
      fazer({ acao: "responder", id: it.id, texto }, "Resposta enviada ao gerente: " + it.sub);
    }
  });
  $("#dlgSoltar").addEventListener("click", () => {
    if (!editando) return;
    const it = editando;
    $("#dlgItem").close("soltar");
    pedirSoltar(it);
  });

  let soltando = null;
  function pedirSoltar(it) {
    soltando = it;
    const d = $("#dlgSoltar2");
    d.querySelector("[name=motivo]").value = "";
    d.showModal();
  }
  $("#dlgSoltar2").addEventListener("close", () => {
    const d = $("#dlgSoltar2");
    if (d.returnValue === "soltar" && soltando) {
      const it = soltando;
      fazer({ acao: "soltar", id: it.id, motivo: d.querySelector("[name=motivo]").value }, "Solta: " + nomeCurto(it),
        () => desfazerFechamento(it));
    }
    soltando = null;
  });

  // ── captura ("Owner / Sub: descrição") ────────────────────────────
  let capturaLiteral = false;
  function lerEntrada() {
    const t = $("#inCaptura").value.trim();
    return capturaLiteral ? { owner: "", sub: "", descricao: t } : lerCaptura(t);
  }
  function desenharPrevia() {
    const p = $("#prevCaptura");
    const t = $("#inCaptura").value.trim();
    const r = lerCaptura(t);
    if (!t || !r.owner) { p.hidden = true; return; }
    p.hidden = false;
    p.classList.toggle("off", capturaLiteral);
    p.innerHTML = capturaLiteral
      ? `Texto inteiro como descrição <u>ler owner</u>`
      : (chaveNome(r.owner) === chaveNome(OWNER_PAINEL)
        ? `Vira <strong>pedido ao gerente</strong> (fica em Aguardando até ele trazer de volta) <u>não ler</u>`
        : `Owner: <strong>${esc(r.owner)}</strong>${r.sub ? ` · Sub: <strong>${esc(r.sub)}</strong>` : ""} <u>não ler</u>`);
  }
  $("#inCaptura").addEventListener("input", desenharPrevia);
  $("#prevCaptura").addEventListener("click", () => { capturaLiteral = !capturaLiteral; desenharPrevia(); $("#inCaptura").focus(); });

  $("#captura").addEventListener("submit", ev => {
    ev.preventDefault();
    const inp = $("#inCaptura");
    if (!inp.value.trim()) return;
    if (!loja.configurado) { abrirConfig(); return; }
    const r = lerEntrada();
    const item = { titulo: r.descricao };
    if (r.owner) { item.owner = r.owner; item.sub = r.sub; }
    else if (pref.owner && pref.owner !== SEM_OWNER) item.owner = pref.owner;
    if (pref.area) item.area = pref.area;
    if (pref.local) item.local = pref.local;
    const pedido = item.owner && chaveNome(item.owner) === chaveNome(OWNER_PAINEL);
    const res = pedido
      ? fazer({ acao: "criar", item }, "Pedido ao gerente: está em Aguardando.", () => desfazerPedido(res.item.id))
      : fazer({ acao: "criar", item }, "Anotada" + (item.owner ? " em " + item.owner : "") + ". Classifique na triagem.");
    if (res.ok) { inp.value = ""; capturaLiteral = false; desenharPrevia(); }
  });

  // ── abas e filtros ────────────────────────────────────────────────
  document.querySelector(".abas").addEventListener("click", ev => {
    const b = ev.target.closest("[data-aba]");
    if (!b) return;
    pref.aba = b.dataset.aba; gravarPref();
    if (pref.aba === "triagem") triagemPular = new Set();
    desenhar();
    window.scrollTo(0, 0);
  });
  document.querySelectorAll(".grupo").forEach(g => g.addEventListener("click", ev => {
    const b = ev.target.closest("button");
    if (!b) return;
    pref[g.dataset.filtro] = b.dataset.v; gravarPref(); desenhar();
  }));
  $("#selOwner").addEventListener("change", ev => { pref.owner = ev.target.value; gravarPref(); desenhar(); });

  // ── configuração ──────────────────────────────────────────────────
  function abaConfig(nome) {
    document.querySelectorAll(".cfg-abas [data-cfg]").forEach(b => {
      b.classList.toggle("on", b.dataset.cfg === nome); b.setAttribute("aria-selected", b.dataset.cfg === nome);
    });
    document.querySelectorAll(".cfg-painel").forEach(p => { p.hidden = p.dataset.painel !== nome; });
  }
  document.querySelector(".cfg-abas").addEventListener("click", ev => {
    const b = ev.target.closest("[data-cfg]");
    if (b) abaConfig(b.dataset.cfg);
  });
  $("#cfgHistorico").addEventListener("click", () => abrirFeitas());

  function abrirConfig() {
    abaConfig(loja.configurado && !loja.erroSync ? "historico" : "ligacao");
    const f = $("#fConfig");
    const c = loja.config;
    f.url.value = c.url; f.token.value = c.token;
    $("#cfgMsg").textContent = loja.erroSync ? "Último erro: " + loja.erroSync : "";
    $("#cfgPonte").textContent = loja.ponte ? textoPonte() : "";
    const tg = loja.telegram;
    $("#cfgTelegram").textContent = !tg ? "" : tg.ligado
      ? "Telegram: ligado. Mensagem ao bot vira tarefa na triagem; resumo todo dia às " + tg.hora + "h."
      : "Telegram: desligado (na planilha: 🗂️ Atividades → Configurar Telegram).";
    esquecerArmado = false;
    $("#dlgConfig").showModal();
  }
  $("#btConfig").addEventListener("click", abrirConfig);
  $("#btSync").addEventListener("click", () => loja.configurado ? sincronizar(true) : abrirConfig());

  $("#cfgTestar").addEventListener("click", async () => {
    const f = $("#fConfig");
    const url = f.url.value.trim(), token = f.token.value.trim();
    const msg = $("#cfgMsg");
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) {
      msg.textContent = "A URL deve ser a do App da Web: https://script.google.com/macros/s/…/exec";
      return;
    }
    msg.textContent = "Testando…";
    try {
      const r = await loja.testarConfig(url, token);
      if (!r.ok) { msg.textContent = r.mensagem; return; }
      loja.configurar(url, token);
      msg.textContent = "Ligado. API " + r.versao + ", " + r.total + " tarefa(s) aberta(s).";
      await sincronizar();
      setTimeout(() => $("#dlgConfig").close(), 900);
    } catch (e) {
      msg.textContent = "Não consegui falar com a URL (" + e.message + ").";
    }
  });

  let esquecerArmado = false;
  $("#cfgEsquecer").addEventListener("click", () => {
    if (!esquecerArmado) {
      esquecerArmado = true;
      $("#cfgMsg").textContent = (loja.pendentes ? "Há " + loja.pendentes + " alteração(ões) ainda não enviadas, que seriam perdidas. " : "") +
        "Toque de novo para apagar a URL, o token e a cópia local deste aparelho. A planilha não muda.";
      return;
    }
    loja.esquecer();
    $("#fConfig").reset();
    $("#cfgMsg").textContent = "Apagado deste aparelho.";
    esquecerArmado = false;
  });

  // ── quando sincronizar ────────────────────────────────────────────
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sincronizar(); });
  window.addEventListener("online", () => sincronizar());
  setInterval(() => { if (document.visibilityState === "visible") sincronizar(); }, 5 * 60 * 1000);

  // ── service worker (funciona sem internet; avisa versão nova) ─────
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").then(reg => {
      reg.addEventListener("updatefound", () => {
        const novo = reg.installing;
        if (!novo) return;
        novo.addEventListener("statechange", () => {
          if (novo.state === "installed" && navigator.serviceWorker.controller) {
            avisar("Versão nova do app.", "Atualizar", () => { novo.postMessage("ativar"); }, 15000);
          }
        });
      });
    }).catch(() => {});
    let recarregou = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (recarregou) return;
      recarregou = true;
      location.reload();
    });
  }

  desenhar();
  if (!loja.configurado) abrirConfig();
  else { sincronizar(); if (pref.aba === "feitas") abrirFeitas(); }
})();
