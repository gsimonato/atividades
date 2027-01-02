// ════════════════════════════════════════════════════════════════
// GS ATIVIDADES — loja do app (cópia local + fila + sincronização)
// Usa as mesmas regras do servidor (nucleo.js): cada ação é aplicada
// na hora na cópia local e entra numa fila; a fila vai para a API em
// lote (op_id evita aplicar duas vezes) e depois a lista é recarregada.
// Sem DOM aqui: roda no navegador e nos testes do Node.
// ════════════════════════════════════════════════════════════════

(function (raiz) {
  const N = (typeof module !== "undefined" && module.exports) ? require("./nucleo.js") : raiz;

  const CHAVE = "gs_atividades_v1";
  const VERSAO_MINIMA = "0.6.0";   // servidor precisa aceitar excluir (e owner/sub/ordem, painel…)

  function versaoOk(v) {
    if (!v) return false;
    const a = String(v).split(/[.-]/).map(Number), b = VERSAO_MINIMA.split(".").map(Number);
    for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; }
    return true;
  }

  function novoId() {
    if (raiz.crypto && raiz.crypto.randomUUID) return raiz.crypto.randomUUID();
    return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  // armazenamento: { ler(chave) → string|null, gravar(chave, string) }
  // http: async (url, corpoOuNull) → objeto JSON (lança em falha de rede)
  function criarLoja(opts) {
    const arm = opts.armazenamento;
    const http = opts.http;
    const relogio = opts.relogio || (() => new Date());
    const avisar = opts.aoMudar || (() => {});

    const vazio = () => ({ config: { url: "", token: "" }, itens: [], fila: [], ultimaSync: "", erroSync: "",
      versaoServidor: "", owners: [], fechados: [], historicoEm: "", ponte: null });
    let d = vazio();
    try {
      const salvo = arm.ler(CHAVE);
      if (salvo) d = Object.assign(d, JSON.parse(salvo));
    } catch (e) { /* cópia local ilegível: começa vazio, o servidor repõe */ }

    let sincronizando = null;

    function gravar() {
      try { arm.gravar(CHAVE, JSON.stringify(d)); } catch (e) { /* sem armazenamento: segue só em memória */ }
      avisar();
    }

    function ctx() { return { agora: relogio(), gerarId: novoId }; }

    function estadoLocal() { return N.novoEstado(d.itens); }

    // Reabrir um item que só está no histórico: ele volta para a cópia local antes.
    function trazerDoHistorico(est, op) {
      if ((op.acao !== "reabrir" && op.acao !== "excluir") || est.itens.some(i => i.id === op.id)) return;
      const h = (d.fechados || []).find(i => i.id === op.id);
      if (h) est.itens.push(N.normalizarItem(h));
    }

    // Guarda no histórico os fechados da cópia local (a lista do servidor só traz abertos).
    function guardarFechados(itens) {
      const porId = {};
      (d.fechados || []).forEach(i => { porId[i.id] = i; });
      itens.forEach(i => { if (i.estado !== "aberto") porId[i.id] = i; });
      d.fechados = Object.keys(porId).map(k => porId[k]);
    }

    // Aplica uma operação na cópia local; se der certo, põe na fila.
    function executar(op) {
      op = Object.assign({ op_id: novoId() }, op);
      if (op.acao === "criar") op.item = Object.assign({ id: novoId() }, op.item);
      const est = estadoLocal();
      trazerDoHistorico(est, op);
      const r = N.aplicarOp(est, op, ctx());
      if (!r.ok) return r;
      if (op.acao === "reabrir") d.fechados = (d.fechados || []).filter(i => i.id !== op.id);
      d.itens = est.itens;
      d.fila.push(op);
      gravar();
      agendarSync();
      return r;
    }

    let timer = null;
    function agendarSync() {
      if (!opts.autoSync) return;
      clearTimeout(timer);
      timer = setTimeout(() => { sincronizar().catch(() => {}); }, 800);
    }

    async function chamar(corpo) {
      return http(d.config.url, Object.assign({ token: d.config.token }, corpo));
    }

    // Manda a fila e recarrega. Uma de cada vez.
    function sincronizar() {
      if (!d.config.url || !d.config.token) return Promise.resolve({ ok: false, motivo: "sem_config" });
      if (sincronizando) return sincronizando;
      sincronizando = (async () => {
        const rejeitadas = [];
        try {
          let l = null;
          if (!versaoOk(d.versaoServidor)) {            // versão do servidor ainda desconhecida ou antiga
            l = await chamar({ acao: "listar" });
            if (!l.ok) throw Object.assign(new Error(l.erro && l.erro.mensagem), { codigo: l.erro && l.erro.codigo });
            d.versaoServidor = l.versao || "0.1.0";
          }
          if (d.fila.length && versaoOk(d.versaoServidor)) {
            l = null;
            const enviadas = d.fila.slice(0, 200);
            const r = await chamar({ acao: "lote", ops: enviadas });
            if (!r.ok) throw Object.assign(new Error(r.erro && r.erro.mensagem), { codigo: r.erro && r.erro.codigo });
            const porOp = {};
            r.resultados.forEach(x => { if (x.op_id) porOp[x.op_id] = x; });
            enviadas.forEach(op => {
              const x = porOp[op.op_id];
              if (x && !x.ok) rejeitadas.push({ op, erro: x.erro });
            });
            const ids = new Set(enviadas.map(o => o.op_id));
            d.fila = d.fila.filter(o => !ids.has(o.op_id));   // ok ou recusada pelo servidor: sai da fila
          }
          if (!l) {
            l = await chamar({ acao: "listar" });
            if (!l.ok) throw Object.assign(new Error(l.erro && l.erro.mensagem), { codigo: l.erro && l.erro.codigo });
          }
          d.versaoServidor = l.versao || "0.1.0";
          d.owners = l.owners || [];
          if (l.ponte !== undefined) d.ponte = l.ponte;
          if (l.telegram !== undefined) d.telegram = l.telegram;
          // o que entrou na fila durante a chamada é reaplicado por cima da lista nova
          guardarFechados(d.itens);
          const est = N.novoEstado(l.itens);
          d.fila.forEach(op => { trazerDoHistorico(est, op); N.aplicarOp(est, op, ctx()); });
          d.itens = est.itens;
          d.ultimaSync = relogio().toISOString();
          if (!versaoOk(d.versaoServidor)) {
            d.erroSync = "Atualize o Apps Script (servidor " + d.versaoServidor + ", o app precisa da " + VERSAO_MINIMA +
              "). As alterações ficam guardadas.";
            gravar();
            return { ok: false, motivo: "servidor_antigo", mensagem: d.erroSync, rejeitadas };
          }
          d.erroSync = "";
          gravar();
          return { ok: true, rejeitadas };
        } catch (e) {
          d.erroSync = e.codigo === "nao_autorizado" ? "Token recusado pelo servidor." :
                       (e.message || "Sem conexão.");
          gravar();
          return { ok: false, motivo: e.codigo || "rede", mensagem: d.erroSync, rejeitadas };
        } finally {
          sincronizando = null;
        }
      })();
      return sincronizando;
    }

    async function testarConfig(url, token) {
      const ping = await http(url, null);
      if (!ping || ping.app !== "GS_ATIVIDADES") return { ok: false, mensagem: "A URL não é da API GS_ATIVIDADES." };
      const l = await http(url, { token, acao: "listar" });
      if (!l.ok) return { ok: false, mensagem: l.erro ? l.erro.mensagem : "Falhou." };
      return { ok: true, versao: ping.versao, total: l.itens.length };
    }

    function configurar(url, token) {
      d.config = { url: String(url).trim(), token: String(token).trim() };
      gravar();
    }

    function vista() {
      return N.listar(estadoLocal(), ctx());
    }

    // Histórico: concluídas e soltas. Vem do servidor (listar com fechados) e fica guardado no aparelho.
    async function carregarHistorico() {
      if (!d.config.url || !d.config.token) return { ok: false, motivo: "sem_config" };
      try {
        const l = await chamar({ acao: "listar", incluir_fechados: true });
        if (!l.ok) return { ok: false, mensagem: l.erro && l.erro.mensagem };
        const abertosAqui = new Set(d.itens.filter(i => i.estado === "aberto").map(i => i.id));
        d.fechados = l.itens.filter(i => i.estado !== "aberto" && !abertosAqui.has(i.id));
        d.historicoEm = relogio().toISOString();
        gravar();
        return { ok: true };
      } catch (e) {
        return { ok: false, mensagem: e.message || "Sem conexão." };
      }
    }

    // Fechados mais recentes primeiro (os da cópia local por cima dos do histórico).
    function historico() {
      const porId = {};
      (d.fechados || []).forEach(i => { porId[i.id] = i; });
      d.itens.forEach(i => { if (i.estado !== "aberto") porId[i.id] = i; else delete porId[i.id]; });
      const est = N.novoEstado(Object.keys(porId).map(k => porId[k]));
      return N.listar(est, ctx(), { incluir_fechados: true }).itens
        .sort((a, b) => (b.concluido_em || "") < (a.concluido_em || "") ? -1 : (b.concluido_em || "") > (a.concluido_em || "") ? 1 : 0);
    }

    // owners do servidor (inclui os de tarefas fechadas) + os da cópia local
    function owners() {
      const locais = N.listarOwners(d.itens);
      const mapa = {};
      (d.owners || []).forEach(o => { mapa[N.chaveNome(o.owner)] = { owner: o.owner, subs: o.subs.slice(), abertos: 0 }; });
      locais.forEach(o => {
        const k = N.chaveNome(o.owner);
        const m = mapa[k] || (mapa[k] = { owner: o.owner, subs: [], abertos: 0 });
        m.abertos = o.abertos;
        o.subs.forEach(s => { if (!m.subs.some(x => N.chaveNome(x) === N.chaveNome(s))) m.subs.push(s); });
      });
      const cmp = (a, b) => a.localeCompare(b, "pt-BR", { numeric: true });
      return Object.keys(mapa).map(k => mapa[k])
        .map(o => Object.assign(o, { subs: o.subs.sort(cmp) }))
        .sort((a, b) => b.abertos - a.abertos || cmp(a.owner, b.owner));
    }

    return {
      executar, sincronizar, testarConfig, configurar, vista, owners, carregarHistorico, historico,
      get historicoEm() { return d.historicoEm; },
      get ponte() { return d.ponte; },
      get telegram() { return d.telegram || null; },
      get config() { return Object.assign({}, d.config); },
      get pendentes() { return d.fila.length; },
      get ultimaSync() { return d.ultimaSync; },
      get erroSync() { return d.erroSync; },
      get configurado() { return !!(d.config.url && d.config.token); },
      get versaoServidor() { return d.versaoServidor; },
      esquecer() { d = vazio(); gravar(); },
    };
  }

  // http padrão do navegador: POST text/plain (sem preflight de CORS)
  async function httpNavegador(url, corpo) {
    const init = corpo === null
      ? { method: "GET", redirect: "follow" }
      : { method: "POST", redirect: "follow", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(corpo) };
    const resp = await fetch(url, init);
    if (!resp.ok) throw new Error("Servidor respondeu " + resp.status + ".");
    return resp.json();
  }

  const api = { criarLoja, httpNavegador, CHAVE, versaoOk, VERSAO_MINIMA };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.Loja = api;
})(typeof self !== "undefined" ? self : globalThis);
