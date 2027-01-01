// ════════════════════════════════════════════════════════════════
// GS ATIVIDADES — tela (PWA). Regras: nucleo.js. Dados: loja.js.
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
  const MOTIVOS = { nova: "Nova", ficou_de_ontem: "Ficou de ontem", ficou_da_semana: "Ficou da semana passada" };
  const DESTINOS = ["agora", "semana", "depois", "algum_dia", "aguardando"];

  // ── preferências do aparelho (aba e filtros) ──────────────────────
  const PREF = "gs_atividades_pref";
  let pref = { aba: "agora", area: "", local: "" };
  try { pref = Object.assign(pref, JSON.parse(localStorage.getItem(PREF) || "{}")); } catch (e) {}
  const gravarPref = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch (e) {} };

  const armazenamento = {
    ler: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    gravar: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
  };

  let girando = false;
  const loja = Loja.criarLoja({
    armazenamento, http: Loja.httpNavegador, autoSync: true,
    aoMudar: () => desenhar(),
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
    return itens.filter(i =>
      (!pref.area || i.area === pref.area) &&
      (!pref.local || i.local === pref.local || i.local === "qualquer"));
  }

  // ── desenho ────────────────────────────────────────────────────────
  function chipsDe(i, semBalde, naTriagem) {
    const c = [];
    if (i.status_prazo === "Atrasado") c.push(`<span class="chip atraso">Prazo ${dataCurta(i.prazo)} · atrasado</span>`);
    else if (i.status_prazo === "Hoje") c.push(`<span class="chip hoje">Prazo hoje</span>`);
    else if (i.status_prazo === "Em breve") c.push(`<span class="chip breve">Prazo ${dataCurta(i.prazo)}</span>`);
    else if (i.prazo) c.push(`<span class="chip">Prazo ${dataCurta(i.prazo)}</span>`);
    if (!semBalde) c.push(`<span class="chip">${esc(NOMES[i.balde])}</span>`);
    if (!pref.area) c.push(`<span class="chip">${esc(NOMES[i.area])}</span>`);
    if (i.local !== "qualquer") c.push(`<span class="chip">${esc(NOMES[i.local])}</span>`);
    if (i.precisa_ok) c.push(`<span class="chip ok">precisa do meu ok</span>`);
    if (!naTriagem && (i.triagem === "ficou_de_ontem" || i.triagem === "ficou_da_semana")) c.push(`<span class="chip breve">${esc(MOTIVOS[i.triagem].toLowerCase())}</span>`);
    if (i.escorregou > 1) c.push(`<span class="chip" title="Vezes que voltou para a triagem">escorregou ${i.escorregou}×</span>`);
    if (i.nota) c.push(`<span class="chip" title="${esc(i.nota)}">nota</span>`);
    return c.join("");
  }

  function lista(itens, semBalde) {
    return `<ul class="lista">${itens.map(i => `
      <li class="item" data-id="${esc(i.id)}">
        <button type="button" class="feito" data-acao="concluir" aria-label="Concluir"></button>
        <button type="button" class="corpo" data-acao="abrir">
          <div class="titulo">${esc(i.titulo)}</div>
          <div class="meta">${chipsDe(i, semBalde)}</div>
        </button>
      </li>`).join("")}</ul>`;
  }

  function secao(titulo, itens, semBalde, extra) {
    if (!itens.length) return "";
    return `<h2 class="secao">${esc(titulo)} <span class="n">${extra || itens.length}</span></h2>${lista(itens, semBalde)}`;
  }

  const porPrazo = (a, b) => (a.prazo || "9999") < (b.prazo || "9999") ? -1 : (a.prazo || "9999") > (b.prazo || "9999") ? 1 : 0;

  function desenhar() {
    const v = loja.vista();
    const todos = v.itens;
    const itens = filtrar(todos);
    const em = b => itens.filter(i => i.balde === b);
    const triagem = itens.filter(i => i.triagem);
    const agoraTodos = todos.filter(i => i.balde === "agora").length;

    $("#cTriagem").textContent = triagem.length || "";
    $("#cAgora").textContent = agoraTodos + "/" + v.limite_agora;
    $("#cSemana").textContent = em("semana").length || "";
    const mais = em("depois").length + em("algum_dia").length + em("aguardando").length;
    $("#cMais").textContent = mais || "";

    document.querySelectorAll(".abas button").forEach(b => b.classList.toggle("on", b.dataset.aba === pref.aba));
    document.querySelectorAll(".grupo").forEach(g => {
      g.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === pref[g.dataset.filtro]));
    });

    desenharSync();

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
      html += secao("Prazos chegando", prazos);
      html += secao("Agora", em("agora").sort(porPrazo), true, agoraTodos + " de " + v.limite_agora);
      if (!em("agora").length) {
        html += `<div class="vazio"><strong>Nada em Agora</strong>${triagem.length ? "Passe pela triagem para escolher até " + v.limite_agora + "." : "Escolha até " + v.limite_agora + " em Semana ou Mais."}</div>`;
      }
    } else if (pref.aba === "semana") {
      html = secao("Esta semana", em("semana").sort(porPrazo), true) ||
        `<div class="vazio"><strong>Semana livre</strong>Nada marcado para esta semana.</div>`;
    } else {
      html += secao("Aguardando alguém", em("aguardando").sort(porPrazo), true);
      html += secao("Depois", em("depois").sort(porPrazo), true);
      html += secao("Algum dia", em("algum_dia").sort(porPrazo), true);
      if (!html) html = `<div class="vazio"><strong>Vazio</strong>Aqui ficam Depois, Algum dia e Aguardando.</div>`;
    }
    if (itens.length !== todos.length && pref.aba !== "triagem") {
      html += `<p class="fraco" style="text-align:center;margin-top:18px">Filtro ligado: ${todos.length - itens.length} tarefa(s) escondida(s).</p>`;
    }
    main.innerHTML = html;
  }

  let triagemPular = new Set();
  function desenharTriagem(triagem) {
    const fila = triagem.filter(i => !triagemPular.has(i.id));
    if (!triagem.length) return `<div class="vazio"><strong>Triagem em dia</strong>O que ficar para trás volta para cá, sem cor de atraso.</div>`;
    if (!fila.length) {
      return `<div class="vazio"><strong>Você pulou ${triagem.length}</strong><button type="button" class="bt-leve" data-acao="recomecar-triagem" style="margin-top:10px;border:1px solid var(--linha);border-radius:10px;padding:8px 14px;background:transparent">Ver de novo</button></div>`;
    }
    const i = fila[0];
    const agoraCheio = loja.vista().itens.filter(x => x.balde === "agora").length >= loja.vista().limite_agora;
    const areaBts = ["empresa", "pessoal", "estudos"].map(a =>
      `<button type="button" data-acao="area" data-v="${a}" class="${i.area === a ? "on" : ""}">${NOMES[a]}</button>`).join("");
    const destinos = DESTINOS.map(b => {
      const rotulo = b === "agora" ? (i.balde === "agora" ? "Continua hoje" : "Agora") : NOMES[b];
      return `<button type="button" data-acao="mover" data-v="${b}" ${b === "agora" && agoraCheio && i.balde !== "agora" ? 'title="Agora está cheio"' : ""}>${rotulo}</button>`;
    }).join("");
    return `
      <div class="triagem-cartao" data-id="${esc(i.id)}">
        <div class="motivo"><span>${esc(MOTIVOS[i.triagem] || "")}${i.escorregou ? " · escorregou " + i.escorregou + "×" : ""}</span><span>${triagem.length - fila.length + 1} de ${triagem.length}</span></div>
        <div class="titulo">${esc(i.titulo)}</div>
        ${i.nota ? `<div class="nota">${esc(i.nota)}</div>` : ""}
        <div class="meta">${chipsDe(i, true, true)}</div>
        <p class="rotulo">Área</p>
        <div class="areas">${areaBts}</div>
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

  // ── sincronização ─────────────────────────────────────────────────
  async function sincronizar(manual) {
    if (!loja.configurado) return;
    girando = true; desenharSync();
    const r = await loja.sincronizar();
    girando = false;
    desenhar();
    if (r.rejeitadas && r.rejeitadas.length) {
      avisar("O servidor recusou " + r.rejeitadas.length + " alteração(ões): " + r.rejeitadas[0].erro.mensagem, "", null, 9000);
    } else if (manual && !r.ok) {
      avisar(r.mensagem || "Sem conexão. As alterações ficam guardadas.");
    }
  }

  // ── ações na lista e na triagem ───────────────────────────────────
  function itemDe(id) { return loja.vista().itens.find(i => i.id === id); }

  document.addEventListener("click", ev => {
    const bt = ev.target.closest("[data-acao]");
    if (!bt) return;
    const alvo = bt.closest("[data-id]");
    const id = alvo && alvo.dataset.id;
    const a = bt.dataset.acao;
    if (a === "recomecar-triagem") { triagemPular = new Set(); desenhar(); return; }
    if (!id) return;
    const it = itemDe(id);
    if (!it) return;
    if (a === "concluir") {
      fazer({ acao: "concluir", id }, "Concluída: " + it.titulo, () => desfazerFechamento(it));
    } else if (a === "abrir") {
      abrirItem(it);
    } else if (a === "mover") {
      fazer({ acao: "atualizar", id, campos: { balde: bt.dataset.v } }, NOMES[bt.dataset.v] + ": " + it.titulo);
    } else if (a === "area") {
      fazer({ acao: "atualizar", id, campos: { area: bt.dataset.v } });
    } else if (a === "soltar") {
      pedirSoltar(it);
    } else if (a === "pular") {
      triagemPular.add(id); desenhar();
    }
  });

  // reabrir manda para a entrada; o "desfazer" devolve ao balde de antes
  function desfazerFechamento(it) {
    const r = fazer({ acao: "reabrir", id: it.id });
    if (r.ok && it.balde && it.balde !== "entrada") {
      loja.executar({ acao: "atualizar", id: it.id, campos: { balde: it.balde }, forcar: true });
    }
  }

  // ── diálogo do item ───────────────────────────────────────────────
  let editando = null;
  function abrirItem(it) {
    editando = it;
    const f = $("#fItem");
    f.titulo.value = it.titulo;
    f.area.value = it.area;
    f.local.value = it.local;
    f.prazo.value = it.prazo || "";
    f.precisa_ok.checked = !!it.precisa_ok;
    f.nota.value = it.nota || "";
    $("#dlgBaldes").innerHTML = DESTINOS.map(b =>
      `<button type="button" data-balde="${b}" class="${it.balde === b ? "atual" : ""}">${NOMES[b]}</button>`).join("");
    $("#dlgItem").showModal();
  }

  $("#dlgBaldes").addEventListener("click", ev => {
    const b = ev.target.closest("[data-balde]");
    if (!b || !editando) return;
    if (salvarEdicao({ balde: b.dataset.balde })) $("#dlgItem").close("movido");
  });

  function camposDoForm() {
    const f = $("#fItem");
    return {
      titulo: f.titulo.value, area: f.area.value, local: f.local.value,
      prazo: f.prazo.value, precisa_ok: f.precisa_ok.checked, nota: f.nota.value,
    };
  }

  // grava só o que mudou (mais o extra); devolve true se deu certo
  function salvarEdicao(extra) {
    const novos = Object.assign(camposDoForm(), extra || {});
    const campos = {};
    Object.keys(novos).forEach(k => {
      const antes = editando[k] === undefined ? "" : editando[k];
      if (String(novos[k]) !== String(antes) || (extra && k in extra)) campos[k] = novos[k];
    });
    if (!Object.keys(campos).length) return true;
    const r = fazer({ acao: "atualizar", id: editando.id, campos }, extra && extra.balde ? NOMES[extra.balde] + ": " + novos.titulo : "Salvo.");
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
    salvarEdicao();
    $("#dlgItem").close("concluido");
    fazer({ acao: "concluir", id: it.id }, "Concluída: " + it.titulo, () => desfazerFechamento(it));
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
      fazer({ acao: "soltar", id: it.id, motivo: d.querySelector("[name=motivo]").value }, "Solta: " + it.titulo,
        () => desfazerFechamento(it));
    }
    soltando = null;
  });

  // ── captura ───────────────────────────────────────────────────────
  $("#captura").addEventListener("submit", ev => {
    ev.preventDefault();
    const inp = $("#inCaptura");
    const titulo = inp.value.trim();
    if (!titulo) return;
    if (!loja.configurado) { abrirConfig(); return; }
    const item = { titulo };
    if (pref.area) item.area = pref.area;
    if (pref.local) item.local = pref.local;
    const r = fazer({ acao: "criar", item }, "Anotada. Classifique na triagem.");
    if (r.ok) inp.value = "";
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

  // ── configuração ──────────────────────────────────────────────────
  function abrirConfig() {
    const f = $("#fConfig");
    const c = loja.config;
    f.url.value = c.url; f.token.value = c.token;
    $("#cfgMsg").textContent = loja.erroSync ? "Último erro: " + loja.erroSync : "";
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
  else sincronizar();
})();
