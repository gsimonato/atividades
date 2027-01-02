// ════════════════════════════════════════════════════════════════
// GS ATIVIDADES — núcleo (regras, sem nada do Google)
// Roda no Apps Script (arquivo "nucleo.gs") e no Node (testes em api/testes).
// Tudo aqui é função pura sobre um "estado" em memória; quem lê e grava
// a planilha é o api.js.
// ════════════════════════════════════════════════════════════════

const ATIV_VERSAO = "0.7.0";

const BALDES  = ["entrada", "agora", "semana", "depois", "algum_dia", "aguardando"];
const AREAS   = ["empresa", "pessoal", "estudos"];
const LOCAIS  = ["qualquer", "casa", "escritorio"];
const ESTADOS = ["aberto", "feito", "solto", "excluido"];   // 0.6.0: excluido = anotado por engano (some de tudo; a linha fica)
const ORIGENS = ["app", "telegram", "painel", "importacao"];
const LIMITE_AGORA = 4;
const OWNER_PAINEL = "GERENTE";       // 0.3.0: pendências do painel da central (ponte_central.py)
const TRAVADOS_PAINEL = ["owner", "sub", "titulo", "prazo", "precisa_ok"];
const DIAS_EM_BREVE = 3;

// Ordem das colunas da aba ITENS (o api.js lê pelo cabeçalho, então a ordem
// na planilha pode mudar; esta é a usada ao criar a aba).
const CAMPOS = [
  "id", "titulo", "area", "balde", "estado", "prazo", "local", "precisa_ok",
  "nota", "origem", "ref", "criado_em", "atualizado_em", "balde_desde",
  "concluido_em", "motivo", "escorregou",
  "owner", "sub", "ordem",                       // 0.2.0
  "situacao", "central",                         // 0.4.0: painel do gerente (situação; ação do GS esperando o gerente)
];

// Campos que o app pode mandar em "criar" e "atualizar".
// "titulo" guarda a DESCRIÇÃO da tarefa (o nome da coluna ficou da 0.1).
const EDITAVEIS = ["titulo", "area", "balde", "prazo", "local", "precisa_ok", "nota", "ref", "owner", "sub", "ordem"];
const MAX_OWNER = 80;

// ── erros com código (o app decide o que mostrar por ele) ─────────
function erroAtiv(codigo, mensagem) {
  const e = new Error(mensagem);
  e.codigo = codigo;
  return e;
}

// ── datas ─────────────────────────────────────────────────────────
// Data "local" (fuso do script no Apps Script; fuso do PC no Node).
function dataISO(d) {
  const p = n => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}

function ehDataISO(txt) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(txt)) return false;
  const [y, m, d] = txt.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function diaUTC(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

// Dias de isoA até isoB (positivo se B é depois).
function diasEntre(isoA, isoB) {
  return Math.round((diaUTC(isoB) - diaUTC(isoA)) / 86400000);
}

// Segunda-feira da semana de iso (semana começa na segunda).
function segundaDaSemana(iso) {
  const t = diaUTC(iso);
  const dow = new Date(t).getUTCDay();          // 0 = domingo
  const volta = (dow + 6) % 7;                  // dias desde a segunda
  const s = new Date(t - volta * 86400000);
  const p = n => String(n).padStart(2, "0");
  return s.getUTCFullYear() + "-" + p(s.getUTCMonth() + 1) + "-" + p(s.getUTCDate());
}

// ── normalização (planilha → objeto) e validação (app → campos) ───
function textoCelula(v) {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return dataISO(v);
  return String(v).trim();
}

function boolCelula(v) {
  if (v === true) return true;
  const t = textoCelula(v).toUpperCase();
  return t === "TRUE" || t === "S" || t === "SIM" || t === "1";
}

function limparNome(v) { return textoCelula(v).replace(/\s+/g, " "); }
function chaveNome(v) { return limparNome(v).toLowerCase(); }
function numeroOuNulo(v) {
  if (v === null || v === undefined || textoCelula(v) === "") return null;
  const n = typeof v === "number" ? v : Number(textoCelula(v).replace(",", "."));
  return isFinite(n) ? n : null;
}

// Posição na hierarquia do grupo. Sem ordem (itens da 0.1): pela criação.
function ordemEfetiva(item) {
  if (item.ordem !== null && item.ordem !== undefined && item.ordem !== "") return Number(item.ordem);
  const t = Date.parse(item.criado_em);
  return isFinite(t) ? t / 1000 : 0;
}

function normalizarItem(bruto) {
  const it = {};
  CAMPOS.forEach(c => { it[c] = textoCelula(bruto[c]); });
  it.precisa_ok = boolCelula(bruto.precisa_ok);
  it.escorregou = Number(it.escorregou) || 0;
  it.owner = limparNome(it.owner);
  it.sub = limparNome(it.sub);
  it.ordem = numeroOuNulo(bruto.ordem);
  if (!it.estado) it.estado = "aberto";
  if (!it.balde) it.balde = "entrada";
  if (!it.local) it.local = "qualquer";
  return it;
}

// Valida os campos editáveis. parcial=true (atualizar): só o que veio.
function validarCampos(campos, parcial) {
  if (!campos || typeof campos !== "object") throw erroAtiv("dados_invalidos", "Campos ausentes.");
  const out = {};
  Object.keys(campos).forEach(k => {
    if (EDITAVEIS.indexOf(k) < 0) throw erroAtiv("campo_desconhecido", "Campo não editável: " + k);
  });

  if (!parcial || "titulo" in campos) {
    const t = textoCelula(campos.titulo);
    if (t.length > 5000) throw erroAtiv("descricao_longa", "Descrição com mais de 5000 caracteres.");
    out.titulo = t;
  }
  ["owner", "sub"].forEach(c => {
    if (!parcial || c in campos) {
      const v = limparNome(campos[c]);
      if (v.length > MAX_OWNER) throw erroAtiv("nome_longo", c + " com mais de " + MAX_OWNER + " caracteres.");
      out[c] = v;
    }
  });
  if ("ordem" in campos) {
    const o = numeroOuNulo(campos.ordem);
    if (o === null && textoCelula(campos.ordem) !== "") throw erroAtiv("valor_invalido", "ordem inválida.");
    out.ordem = o;
  }
  const escolha = (campo, lista, padrao) => {
    if (!(campo in campos)) { if (!parcial) out[campo] = padrao; return; }
    const v = textoCelula(campos[campo]) || padrao;
    if (lista.indexOf(v) < 0) throw erroAtiv("valor_invalido", campo + " inválido: " + v);
    out[campo] = v;
  };
  escolha("area", AREAS, "pessoal");
  escolha("balde", BALDES, "entrada");
  escolha("local", LOCAIS, "qualquer");

  if (!parcial || "prazo" in campos) {
    const p = textoCelula(campos.prazo);
    if (p && !ehDataISO(p)) throw erroAtiv("prazo_invalido", "Prazo deve ser AAAA-MM-DD: " + p);
    out.prazo = p;
  }
  if (!parcial || "precisa_ok" in campos) out.precisa_ok = boolCelula(campos.precisa_ok);
  if (!parcial || "nota" in campos) {
    const n = textoCelula(campos.nota);
    if (n.length > 5000) throw erroAtiv("nota_longa", "Nota com mais de 5000 caracteres.");
    out.nota = n;
  }
  if (!parcial || "ref" in campos) out.ref = textoCelula(campos.ref);
  return out;
}

// ── estado em memória ─────────────────────────────────────────────
// itens: lista de itens; opsFeitas: ids de operações já aplicadas (para o
// lote offline não aplicar duas vezes); alterados: ids a gravar.
function novoEstado(itens, opsFeitas) {
  return {
    itens: (itens || []).map(normalizarItem),
    opsFeitas: new Set(opsFeitas || []),
    alterados: new Set(),
    novasOps: [],
    acoes: [],          // 0.4.0: ações do GS em itens do painel, para a ponte virar recado
  };
}

// Registra uma ação para a central (feito, soltou, resposta, desfez) e marca o item como "esperando o gerente".
function registrarAcao(estado, item, tipo, texto, ctx) {
  const id = String(ctx.gerarId()).replace(/[^A-Za-z0-9]/g, "").slice(0, 12).toLowerCase();
  estado.acoes.push({ id, criado_em: ctx.agora.toISOString(), tipo, ref: item.ref, item_id: item.id,
    texto: textoCelula(texto).slice(0, 2000), linha: item.titulo });
  item.central = tipo === "desfez" ? "" : tipo + (textoCelula(texto) ? ": " + textoCelula(texto).slice(0, 200) : "");
}

function acharItem(estado, id) {
  const it = estado.itens.find(i => i.id === id);
  if (!it) throw erroAtiv("nao_encontrado", "Item não encontrado: " + id);
  return it;
}

function contarAgora(estado, idIgnorar) {
  return estado.itens.filter(i =>
    i.estado === "aberto" && i.balde === "agora" && i.id !== idIgnorar).length;
}

function checarLimiteAgora(estado, idIgnorar, forcar) {
  if (forcar) return;
  if (contarAgora(estado, idIgnorar) >= LIMITE_AGORA) {
    throw erroAtiv("limite_agora",
      "Já há " + LIMITE_AGORA + " tarefas em Agora. Conclua ou mova uma antes.");
  }
}

// ── regras de vista ───────────────────────────────────────────────
// Por que o item está na triagem ("" = não está).
//   entrada            → ainda não classificado
//   agora de ontem      → escorregou um dia
//   semana passada     → escorregou uma semana
function motivoTriagem(item, hojeISO) {
  if (item.estado !== "aberto") return "";
  if (item.balde === "entrada") return "nova";
  if (!item.owner) return "sem_owner";
  const desde = ehDataISO(item.balde_desde) ? item.balde_desde : "";
  if (item.balde === "agora" && (!desde || desde < hojeISO)) return "ficou_de_ontem";
  if (item.balde === "semana" && (!desde || segundaDaSemana(desde) < segundaDaSemana(hojeISO))) {
    return "ficou_da_semana";
  }
  return "";
}

// Mesmo cálculo do STATUS PRAZO do RADAR, só para prazo real.
function statusPrazo(item, hojeISO) {
  if (item.estado !== "aberto") return item.estado === "feito" ? "Concluído" : item.estado === "solto" ? "Solto" : "Excluído";
  if (!ehDataISO(item.prazo)) return "Sem prazo";
  const diff = diasEntre(hojeISO, item.prazo);
  if (diff < 0) return "Atrasado";
  if (diff === 0) return "Hoje";
  if (diff <= DIAS_EM_BREVE) return "Em breve";
  return "No prazo";
}

function vista(item, hojeISO) {
  const v = Object.assign({}, item);
  delete v._linha;
  v.triagem = motivoTriagem(item, hojeISO);
  v.status_prazo = statusPrazo(item, hojeISO);
  v.ordem_efetiva = ordemEfetiva(item);
  return v;
}

// ── operações ─────────────────────────────────────────────────────
// ctx = { agora: Date, gerarId: () => string }
// Mesma grafia para o mesmo owner (e a mesma sub dentro dele).
function canonizar(estado, campos, idIgnorar, ownerAtual) {
  if (campos.owner) {
    const k = chaveNome(campos.owner);
    const ja = estado.itens.find(i => i.id !== idIgnorar && i.owner && chaveNome(i.owner) === k);
    if (ja) campos.owner = ja.owner;
  }
  const owner = "owner" in campos ? campos.owner : ownerAtual;
  if (campos.sub && owner) {
    const k = chaveNome(campos.sub), ko = chaveNome(owner);
    const ja = estado.itens.find(i => i.id !== idIgnorar && i.sub && chaveNome(i.owner) === ko && chaveNome(i.sub) === k);
    if (ja) campos.sub = ja.sub;
  }
}

function checarVazio(item) {
  if (!item.owner && !textoCelula(item.titulo)) {
    throw erroAtiv("vazio", "A tarefa precisa de um owner ou de uma descrição.");
  }
}

function fimDoBalde(estado, balde, idIgnorar) {
  let max = 0;
  estado.itens.forEach(i => {
    if (i.id !== idIgnorar && i.estado === "aberto" && i.balde === balde) max = Math.max(max, ordemEfetiva(i));
  });
  return Math.floor(max) + 1;
}

function idValido(id) { return /^[A-Za-z0-9_-]{8,64}$/.test(id); }

function criar(estado, dados, ctx, opts) {
  opts = opts || {};
  dados = Object.assign({}, dados);
  let id = textoCelula(dados.id);
  delete dados.id;
  let origem = textoCelula(dados.origem) || "app";
  delete dados.origem;
  if (ORIGENS.indexOf(origem) < 0) throw erroAtiv("valor_invalido", "origem inválida: " + origem);
  // 0.2.1: importar o histórico já fechado (estado feito/solto com a data em que fechou)
  const fechadoComo = textoCelula(dados.estado) || "aberto";
  const fechadoEm = textoCelula(dados.concluido_em);
  const motivoFechado = textoCelula(dados.motivo);
  delete dados.estado; delete dados.concluido_em; delete dados.motivo;
  if (["aberto", "feito", "solto"].indexOf(fechadoComo) < 0) throw erroAtiv("valor_invalido", "estado inválido: " + fechadoComo);
  if (fechadoComo !== "aberto" && !ehDataISO(fechadoEm.slice(0, 10))) {
    throw erroAtiv("valor_invalido", "Item fechado precisa de concluido_em (AAAA-MM-DD).");
  }

  const campos = validarCampos(dados, false);
  if (id) {
    if (!idValido(id)) throw erroAtiv("id_invalido", "id inválido: " + id);
    if (estado.itens.some(i => i.id === id)) throw erroAtiv("id_repetido", "Já existe item com id " + id);
  } else {
    id = ctx.gerarId();
  }
  if (campos.balde === "agora" && fechadoComo === "aberto") checarLimiteAgora(estado, null, opts.forcar);
  canonizar(estado, campos, null, "");
  if (campos.ordem === undefined || campos.ordem === null) campos.ordem = fimDoBalde(estado, campos.balde, null);
  checarVazio(campos);

  const ts = ctx.agora.toISOString();
  const item = normalizarItem(Object.assign({}, campos, {
    id, origem, estado: "aberto",
    criado_em: ts, atualizado_em: ts,
    balde_desde: dataISO(ctx.agora),
    concluido_em: "", motivo: "", escorregou: 0,
  }));
  if (fechadoComo !== "aberto") {
    item.estado = fechadoComo;
    item.concluido_em = fechadoEm;
    if (fechadoComo === "solto") item.motivo = motivoFechado;
  } else if (ehPedido(item)) {
    // 0.5.0: "GERENTE: …" é um pedido do GS ao gerente (lembrete a confirmar). Vira recado.
    // 0.6.0: fica aberto em Aguardando ("com o gerente") até o GS concluir; soltar ou excluir cancela.
    if (item.balde === "entrada") {
      item.balde = "aguardando";
      item.ordem = fimDoBalde(estado, "aguardando", null);
    }
    registrarAcao(estado, item, "pedido", (item.sub ? item.sub + ": " : "") + item.titulo, ctx);
  }
  estado.itens.push(item);
  estado.alterados.add(id);
  return item;
}

function ehPedido(item) {
  return item.origem !== "painel" && !!item.owner && chaveNome(item.owner) === chaveNome(OWNER_PAINEL);
}

function atualizar(estado, id, campos, ctx, opts) {
  opts = opts || {};
  const item = acharItem(estado, id);
  if (opts.versao && opts.versao !== item.atualizado_em) {
    throw erroAtiv("conflito", "O item mudou em outro aparelho. Recarregue.");
  }
  const limpos = validarCampos(campos, true);
  const hoje = dataISO(ctx.agora);
  if (ehDoPainel(item)) {
    TRAVADOS_PAINEL.forEach(c => {
      if (c in limpos && limpos[c] !== item[c]) {
        throw erroAtiv("do_painel", "Este item vem do painel do gerente: texto, prazo e \"meu ok\" mudam lá.");
      }
      delete limpos[c];
    });
  }
  canonizar(estado, limpos, id, item.owner);

  if ("balde" in limpos) {
    if (item.estado !== "aberto") throw erroAtiv("item_fechado", "Reabra o item antes de mudar o balde.");
    if (limpos.balde === "agora" && item.balde !== "agora") checarLimiteAgora(estado, id, opts.forcar);
    const motivo = motivoTriagem(item, hoje);
    if (motivo === "ficou_de_ontem" || motivo === "ficou_da_semana") item.escorregou += 1;
    item.balde_desde = hoje;   // "continua hoje" também zera o relógio
    if (limpos.balde !== item.balde && !("ordem" in limpos)) limpos.ordem = fimDoBalde(estado, limpos.balde, id);
  }
  checarVazio(Object.assign({}, item, limpos));
  Object.assign(item, limpos);
  item.atualizado_em = ctx.agora.toISOString();
  estado.alterados.add(id);
  return item;
}

function fechar(estado, id, novoEstadoItem, texto, ctx) {
  const item = acharItem(estado, id);
  if (item.estado !== "aberto") throw erroAtiv("item_fechado", "Item já está " + item.estado + ".");
  if (ehDoPainel(item) && novoEstadoItem === "feito" && item.situacao === "a decidir") {
    throw erroAtiv("a_decidir", "Isto se decide com o gerente: use Responder.");
  }
  item.estado = novoEstadoItem;
  item.concluido_em = ctx.agora.toISOString();
  item.atualizado_em = item.concluido_em;
  if (novoEstadoItem === "solto") item.motivo = textoCelula(texto);
  else if (textoCelula(texto)) item.nota = item.nota ? item.nota + "\n" + textoCelula(texto) : textoCelula(texto);
  if (ehDoPainel(item)) registrarAcao(estado, item, novoEstadoItem === "feito" ? "feito" : "soltou", texto, ctx);
  else if (item.central && novoEstadoItem === "solto") registrarAcao(estado, item, "desfez", item.central, ctx); // pedido cancelado
  else if (item.central) item.central = "";       // pedido resolvido: o gerente trouxe e o GS concluiu
  estado.alterados.add(id);
  return item;
}

// Resposta do GS a um item do painel (pergunta do RESPOSTAS.md ou "a decidir"). O item continua aberto.
function responder(estado, id, texto, ctx) {
  const item = acharItem(estado, id);
  if (!ehDoPainel(item)) throw erroAtiv("nao_e_do_painel", "Responder é só para itens do painel do gerente.");
  if (item.estado !== "aberto") throw erroAtiv("item_fechado", "Item já está " + item.estado + ".");
  if (!textoCelula(texto)) throw erroAtiv("vazio", "Escreva a resposta.");
  registrarAcao(estado, item, "resposta", texto, ctx);
  item.atualizado_em = ctx.agora.toISOString();
  estado.alterados.add(id);
  return item;
}

function concluir(estado, id, nota, ctx) { return fechar(estado, id, "feito", nota, ctx); }
function soltar(estado, id, motivo, ctx) { return fechar(estado, id, "solto", motivo, ctx); }

// 0.6.0: anotado por engano. Some das listas e do histórico (a linha fica na planilha com estado "excluido").
// Pedido ainda com o gerente vira "desfez". Item do painel não se exclui: use Soltar.
function excluir(estado, id, ctx) {
  const item = acharItem(estado, id);
  if (ehDoPainel(item)) throw erroAtiv("do_painel", "Este item vem do painel do gerente: use Soltar.");
  if (item.estado === "excluido") throw erroAtiv("item_fechado", "Item já está excluído.");
  if (item.central) registrarAcao(estado, item, "desfez", item.central, ctx);
  item.estado = "excluido";
  item.concluido_em = ctx.agora.toISOString();
  item.atualizado_em = item.concluido_em;
  estado.alterados.add(id);
  return item;
}

function reabrir(estado, id, ctx) {
  const item = acharItem(estado, id);
  if (item.estado === "aberto") throw erroAtiv("item_aberto", "Item já está aberto.");
  if (ehDoPainel(item)) {
    if (!item.central) throw erroAtiv("do_painel", "Fechado pelo gerente no painel: ele reabre sozinho se voltar para lá.");
    registrarAcao(estado, item, "desfez", item.central, ctx);
    item.motivo = "";
  } else if (item.central) {
    registrarAcao(estado, item, "desfez", item.central, ctx);      // pedido cancelado: fica como anotação do GS
  }
  item.estado = "aberto";
  item.ordem = fimDoBalde(estado, "entrada", id);
  item.balde = "entrada";
  item.balde_desde = dataISO(ctx.agora);
  item.concluido_em = "";
  item.atualizado_em = ctx.agora.toISOString();
  estado.alterados.add(id);
  return item;
}

function listar(estado, ctx, opts) {
  opts = opts || {};
  const hoje = dataISO(ctx.agora);
  const itens = estado.itens
    .filter(i => i.estado !== "excluido" && (opts.incluir_fechados || i.estado === "aberto"))
    .map(i => vista(i, hoje));
  return {
    versao: ATIV_VERSAO,
    hoje,
    limite_agora: LIMITE_AGORA,
    itens,
    em_triagem: itens.filter(i => i.triagem).length,
    owners: listarOwners(estado.itens),
  };
}

// Owners já usados (inclusive em tarefas fechadas), com as subs e quantas abertas.
function listarOwners(itens) {
  const mapa = {};
  itens.forEach(i => {
    if (!i.owner || i.estado === "excluido") return;
    const k = chaveNome(i.owner);
    const o = mapa[k] || (mapa[k] = { owner: i.owner, subs: {}, abertos: 0 });
    if (i.estado === "aberto") o.abertos += 1;
    if (i.sub) o.subs[chaveNome(i.sub)] = i.sub;
  });
  const cmp = (a, b) => a.localeCompare(b, "pt-BR", { numeric: true });
  return Object.keys(mapa).map(k => ({
    owner: mapa[k].owner,
    abertos: mapa[k].abertos,
    subs: Object.keys(mapa[k].subs).map(s => mapa[k].subs[s]).sort(cmp),
  })).sort((a, b) => b.abertos - a.abertos || cmp(a.owner, b.owner));
}

// ── painel do gerente (0.3.0) ─────────────────────────────────────
// A ponte_central.py lê o PAINEL.md e manda:
//   abertos: [{n, texto, prazo, precisa_ok, balde, local}]  (pendências do GS; balde/local só valem ao criar)
//   fechados: [{n, data, descartada}]                       (tabela "Fechadas")
//   outros: ["96", ...]                                     (abertas de outro responsável)
// O texto, o prazo e o "meu ok" são da central; grupo, ordem, local e área são do GS.
function ehDoPainel(item) { return item.origem === "painel"; }

function sincronizarPainel(estado, dados, ctx) {
  if (!dados || !Array.isArray(dados.abertos)) throw erroAtiv("dados_invalidos", "abertos deve ser uma lista.");
  const hoje = dataISO(ctx.agora), ts = ctx.agora.toISOString();
  const r = { novos: 0, atualizados: 0, fechados: 0, reabertos: 0 };
  const porRef = {};
  estado.itens.forEach(i => { if (ehDoPainel(i)) porRef[i.ref] = i; });
  const refDe = x => {
    const ref = textoCelula(x);
    if (!/^\d{1,6}$/.test(ref)) throw erroAtiv("valor_invalido", "Nº do painel inválido: " + ref);
    return ref;
  };
  const vistos = new Set();
  dados.abertos.forEach(p => {
    const ref = refDe(p.n);
    if (vistos.has(ref)) return;
    vistos.add(ref);
    const prazo = ehDataISO(textoCelula(p.prazo)) ? textoCelula(p.prazo) : "";
    const campos = { titulo: textoCelula(p.texto).slice(0, 5000), prazo, precisa_ok: !!p.precisa_ok,
      situacao: textoCelula(p.situacao) };
    let it = porRef[ref];
    if (!it) {
      if (estado.itens.some(i => i.id === "painel-" + ref)) throw erroAtiv("id_repetido", "Já existe item painel-" + ref);
      const balde = BALDES.indexOf(p.balde) >= 0 ? p.balde : "entrada";
      const novo = { owner: OWNER_PAINEL, sub: "Nº " + ref };
      canonizar(estado, novo, null, "");
      it = normalizarItem(Object.assign({}, campos, novo, {
        id: "painel-" + ref, area: "empresa", balde, local: LOCAIS.indexOf(p.local) >= 0 ? p.local : "qualquer",
        origem: "painel", ref, estado: "aberto", criado_em: ts, atualizado_em: ts, balde_desde: hoje,
        ordem: fimDoBalde(estado, balde, null),
      }));
      estado.itens.push(it);
      porRef[ref] = it;
      estado.alterados.add(it.id);
      r.novos++;
      return;
    }
    let mudou = false;
    if (it.central && it.titulo !== campos.titulo) { it.central = ""; mudou = true; }   // o gerente mexeu na linha
    if (it.estado !== "aberto" && it.central) return;   // fechado pelo GS no app: espera o gerente fechar no painel
    if (it.estado !== "aberto") {                 // voltou para "Abertas" no painel
      it.estado = "aberto"; it.concluido_em = ""; it.motivo = "";
      it.balde = "entrada"; it.balde_desde = hoje; it.ordem = fimDoBalde(estado, "entrada", it.id);
      r.reabertos++; mudou = true;
    }
    Object.keys(campos).forEach(c => { if (it[c] !== campos[c]) { it[c] = campos[c]; mudou = true; } });
    if (mudou) { it.atualizado_em = ts; estado.alterados.add(it.id); r.atualizados++; }
  });
  const fechar = (it, comoSolto, data, motivo) => {
    it.estado = comoSolto ? "solto" : "feito";
    it.concluido_em = ehDataISO(textoCelula(data)) ? textoCelula(data) : ts;
    it.motivo = comoSolto ? motivo : "";
    it.central = "";
    it.atualizado_em = ts;
    estado.alterados.add(it.id);
    r.fechados++;
  };
  (dados.fechados || []).forEach(f => {
    const ref = refDe(f.n), it = porRef[ref];
    if (!it || vistos.has(ref)) return;
    if (it.estado === "aberto") fechar(it, !!f.descartada, f.data, "descartada no painel");
    else if (it.central) { it.central = ""; it.atualizado_em = ts; estado.alterados.add(it.id); }   // o gerente fechou
  });
  (dados.outros || []).forEach(n => {
    const ref = refDe(n), it = porRef[ref];
    if (it && it.estado === "aberto" && !vistos.has(ref)) fechar(it, true, "", "passou para outro responsável no painel");
  });
  return r;
}

// Respostas do GS ainda sem o "respondi" na conversa do gerente (pela app ou escritas no RESPOSTAS.md).
function respostasPendentes(estado) {
  return estado.itens.filter(i => ehDoPainel(i) && i.estado === "aberto" &&
    (/^resposta/.test(i.central || "") || /falta dizer "respondi"/.test(i.titulo || "")));
}

// 0.5.0: "como estamos?" toda semana, na triagem. Nasce de segunda a quarta, uma vez por semana (id fixo).
function garantirRevisaoSemanal(estado, ctx) {
  const hoje = dataISO(ctx.agora);
  const seg = segundaDaSemana(hoje);
  if (diasEntre(seg, hoje) > 2) return null;
  const id = "semana-" + seg;
  if (estado.itens.some(i => i.id === id)) return null;
  const pend = respostasPendentes(estado).map(i => "Nº " + i.ref);
  const ts = ctx.agora.toISOString();
  const campos = { owner: OWNER_PAINEL, sub: "como estamos?" };
  canonizar(estado, campos, null, "");
  const item = normalizarItem(Object.assign(campos, {
    id, area: "empresa", balde: "entrada", origem: "app", estado: "aberto",
    titulo: "Perguntar ao gerente \"como estamos?\" e revisar a semana: Triagem, Agora e Esta semana." +
      (pend.length ? "\nRespostas suas esperando o \"respondi\": " + pend.join(", ") + "." : ""),
    criado_em: ts, atualizado_em: ts, balde_desde: hoje, ordem: fimDoBalde(estado, "entrada", null),
  }));
  estado.itens.push(item);
  estado.alterados.add(id);
  return item;
}

// Texto rápido → {owner, sub, descricao}.  "1480 / 4º pav: conferir furos"
// Só lê o prefixo se tiver até 40 caracteres, sem quebra de linha, e não for hora ("14:30") nem URL.
function lerCaptura(texto) {
  const t = textoCelula(texto);
  const nada = { owner: "", sub: "", descricao: t };
  const i = t.indexOf(":");
  if (i <= 0 || i > 40) return nada;
  const pre = t.slice(0, i), pos = t.slice(i + 1);
  if (/\n/.test(pre)) return nada;
  if (pos.charAt(0) === "/") return nada;                       // http://
  if (/\d$/.test(pre) && /^\d/.test(pos)) return nada;          // 14:30
  const j = pre.indexOf("/");
  const owner = limparNome(j >= 0 ? pre.slice(0, j) : pre);
  const sub = j >= 0 ? limparNome(pre.slice(j + 1)) : "";
  if (!owner) return nada;
  return { owner, sub, descricao: pos.trim() };
}

// ── Telegram (0.7.0): resumo da manhã e captura por mensagem ──────
const DIAS_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function ddmm(iso) { return iso.slice(8, 10) + "/" + iso.slice(5, 7); }

function nomeItem(i) {
  const t = textoCelula(i.titulo).split("\n")[0];
  const cab = i.owner ? i.owner + (i.sub ? " › " + i.sub : "") : "";
  const desc = t.length > 60 ? t.slice(0, 59) + "…" : t;
  return cab ? cab + (desc ? ": " + desc : "") : desc;
}

// Texto do resumo (Telegram, sem formatação): prazos reais até 7 dias, Agora, triagem, o que espera o gerente.
function resumoManha(estado, ctx) {
  const hoje = dataISO(ctx.agora);
  const abertos = estado.itens.filter(i => i.estado === "aberto");
  const dow = new Date(diaUTC(hoje)).getUTCDay();
  const linhas = ["Bom dia! " + DIAS_SEMANA[dow] + " " + ddmm(hoje)];

  const comPrazo = abertos.filter(i => ehDataISO(i.prazo) && diasEntre(hoje, i.prazo) <= 7)
    .sort((a, b) => (a.prazo < b.prazo ? -1 : a.prazo > b.prazo ? 1 : 0));
  if (comPrazo.length) {
    linhas.push("", "PRAZOS");
    comPrazo.forEach(i => {
      const d = diasEntre(hoje, i.prazo);
      const marca = d < 0 ? "🔴 atrasado (" + ddmm(i.prazo) + ")" : d === 0 ? "🟠 hoje" :
        d <= DIAS_EM_BREVE ? "🟡 " + DIAS_SEMANA[new Date(diaUTC(i.prazo)).getUTCDay()] + " " + ddmm(i.prazo) :
        "⚪ " + ddmm(i.prazo);
      linhas.push(marca + " · " + nomeItem(i));
    });
  }

  const agora = abertos.filter(i => i.balde === "agora").sort((a, b) => ordemEfetiva(a) - ordemEfetiva(b));
  linhas.push("", "AGORA (" + agora.length + "/" + LIMITE_AGORA + ")");
  if (agora.length) agora.forEach(i => linhas.push("• " + nomeItem(i)));
  else linhas.push("(vazio: escolha até " + LIMITE_AGORA + " na Esta semana)");

  const triagem = abertos.filter(i => motivoTriagem(i, hoje)).length;
  const semana = abertos.filter(i => i.balde === "semana").length;
  linhas.push("", "Triagem: " + (triagem ? triagem + " esperando" : "em dia") + " · Esta semana: " + semana);

  const pend = respostasPendentes(estado).map(i => "Nº " + i.ref);
  if (pend.length) linhas.push("Falta o \"respondi\" ao gerente: " + pend.join(", "));
  if (abertos.some(i => i.id === "semana-" + segundaDaSemana(hoje))) linhas.push("Hoje tem o \"como estamos?\" com o gerente.");

  const txt = linhas.join("\n");
  return txt.length > 3900 ? txt.slice(0, 3899) + "…" : txt;
}

const AJUDA_TELEGRAM = "Mande o texto e ele vira tarefa na triagem.\n" +
  "• \"1480 / 4º pav: conferir furos\" → owner 1480, sub 4º pav\n" +
  "• \"GERENTE: ver a licença\" → pedido ao gerente\n" +
  "• /hoje → o resumo agora";

// Uma mensagem do GS ao bot → {op} (anotação) ou {resposta} (comando). Pura: quem envia é o api.js.
function mensagemTelegram(estado, texto, updateId, ctx) {
  const t = textoCelula(texto);
  if (!t) return { resposta: "Só texto, por enquanto.\n\n" + AJUDA_TELEGRAM };
  const cmd = /^\/(\w+)/.exec(t);
  if (cmd) {
    const c = cmd[1].toLowerCase();
    if (c === "hoje" || c === "resumo") return { resposta: resumoManha(estado, ctx) };
    return { resposta: AJUDA_TELEGRAM };
  }
  const r = lerCaptura(t);
  const item = { titulo: r.descricao || t, origem: "telegram" };
  if (r.owner) { item.owner = r.owner; item.sub = r.sub; }
  const op = { op_id: "tg-" + updateId, acao: "criar", item };
  const res = aplicarOp(estado, op, ctx);
  if (!res.ok) return { op, resultado: res, resposta: "Não anotei: " + res.erro.mensagem };
  if (res.repetida) return { op, resultado: res, resposta: "" };   // o Telegram mandou de novo: já estava anotada
  const it = res.item;
  const nome = it.owner ? it.owner + (it.sub ? " › " + it.sub : "") : "sem owner";
  return { op, resultado: res, resposta: ehPedido(it)
    ? "✓ Pedido ao gerente: " + it.titulo.split("\n")[0] + ". Está em Aguardando."
    : "✓ Anotada (" + nome + "). Está na triagem." };
}

// Uma operação vinda do app. Nunca lança: devolve {ok, ...}.
function aplicarOp(estado, op, ctx) {
  const opId = op && textoCelula(op.op_id);
  if (opId && estado.opsFeitas.has(opId)) return { ok: true, op_id: opId, repetida: true };
  try {
    const hoje = dataISO(ctx.agora);
    const o = { forcar: !!op.forcar, versao: textoCelula(op.versao) };
    let item;
    switch (op && op.acao) {
      case "criar":     item = criar(estado, op.item, ctx, o); break;
      case "atualizar": item = atualizar(estado, textoCelula(op.id), op.campos, ctx, o); break;
      case "concluir":  item = concluir(estado, textoCelula(op.id), op.nota, ctx); break;
      case "soltar":    item = soltar(estado, textoCelula(op.id), op.motivo, ctx); break;
      case "reabrir":   item = reabrir(estado, textoCelula(op.id), ctx); break;
      case "excluir":   item = excluir(estado, textoCelula(op.id), ctx); break;
      case "responder": item = responder(estado, textoCelula(op.id), op.texto, ctx); break;
      default: throw erroAtiv("acao_desconhecida", "Ação desconhecida: " + (op && op.acao));
    }
    if (opId) { estado.opsFeitas.add(opId); estado.novasOps.push({ op_id: opId, acao: op.acao }); }
    return { ok: true, op_id: opId || undefined, item: vista(item, hoje) };
  } catch (e) {
    return { ok: false, op_id: opId || undefined, erro: { codigo: e.codigo || "erro_interno", mensagem: e.message } };
  }
}

// Fila do app (offline): aplica em ordem; uma falha não para as outras.
function processarLote(estado, ops, ctx) {
  if (!Array.isArray(ops)) throw erroAtiv("dados_invalidos", "ops deve ser uma lista.");
  if (ops.length > 200) throw erroAtiv("lote_grande", "No máximo 200 operações por lote.");
  return ops.map(op => aplicarOp(estado, op, ctx));
}

if (typeof module !== "undefined") {
  module.exports = {
    ATIV_VERSAO, BALDES, AREAS, LOCAIS, ESTADOS, CAMPOS, LIMITE_AGORA,
    dataISO, ehDataISO, diasEntre, segundaDaSemana,
    normalizarItem, validarCampos, novoEstado,
    motivoTriagem, statusPrazo, listar, aplicarOp, processarLote,
    ordemEfetiva, lerCaptura, listarOwners, chaveNome,
    sincronizarPainel, ehDoPainel, OWNER_PAINEL, responder,
    ehPedido, respostasPendentes, garantirRevisaoSemanal,
    resumoManha, mensagemTelegram,
  };
}
