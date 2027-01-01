// ════════════════════════════════════════════════════════════════
// GS ATIVIDADES — núcleo (regras, sem nada do Google)
// Roda no Apps Script (arquivo "nucleo.gs") e no Node (testes em api/testes).
// Tudo aqui é função pura sobre um "estado" em memória; quem lê e grava
// a planilha é o api.js.
// ════════════════════════════════════════════════════════════════

const ATIV_VERSAO = "0.1.0";

const BALDES  = ["entrada", "agora", "semana", "depois", "algum_dia", "aguardando"];
const AREAS   = ["empresa", "pessoal", "estudos"];
const LOCAIS  = ["qualquer", "casa", "escritorio"];
const ESTADOS = ["aberto", "feito", "solto"];
const ORIGENS = ["app", "telegram", "painel"];
const LIMITE_AGORA = 4;
const DIAS_EM_BREVE = 3;

// Ordem das colunas da aba ITENS (o api.js lê pelo cabeçalho, então a ordem
// na planilha pode mudar; esta é a usada ao criar a aba).
const CAMPOS = [
  "id", "titulo", "area", "balde", "estado", "prazo", "local", "precisa_ok",
  "nota", "origem", "ref", "criado_em", "atualizado_em", "balde_desde",
  "concluido_em", "motivo", "escorregou",
];

// Campos que o app pode mandar em "criar" e "atualizar".
const EDITAVEIS = ["titulo", "area", "balde", "prazo", "local", "precisa_ok", "nota", "ref"];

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

function normalizarItem(bruto) {
  const it = {};
  CAMPOS.forEach(c => { it[c] = textoCelula(bruto[c]); });
  it.precisa_ok = boolCelula(bruto.precisa_ok);
  it.escorregou = Number(it.escorregou) || 0;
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
    if (!t) throw erroAtiv("titulo_vazio", "A tarefa precisa de um título.");
    if (t.length > 500) throw erroAtiv("titulo_longo", "Título com mais de 500 caracteres.");
    out.titulo = t;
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
  };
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
  const desde = ehDataISO(item.balde_desde) ? item.balde_desde : "";
  if (item.balde === "agora" && (!desde || desde < hojeISO)) return "ficou_de_ontem";
  if (item.balde === "semana" && (!desde || segundaDaSemana(desde) < segundaDaSemana(hojeISO))) {
    return "ficou_da_semana";
  }
  return "";
}

// Mesmo cálculo do STATUS PRAZO do RADAR, só para prazo real.
function statusPrazo(item, hojeISO) {
  if (item.estado !== "aberto") return item.estado === "feito" ? "Concluído" : "Solto";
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
  return v;
}

// ── operações ─────────────────────────────────────────────────────
// ctx = { agora: Date, gerarId: () => string }
function idValido(id) { return /^[A-Za-z0-9_-]{8,64}$/.test(id); }

function criar(estado, dados, ctx, opts) {
  opts = opts || {};
  dados = Object.assign({}, dados);
  let id = textoCelula(dados.id);
  delete dados.id;
  let origem = textoCelula(dados.origem) || "app";
  delete dados.origem;
  if (ORIGENS.indexOf(origem) < 0) throw erroAtiv("valor_invalido", "origem inválida: " + origem);

  const campos = validarCampos(dados, false);
  if (id) {
    if (!idValido(id)) throw erroAtiv("id_invalido", "id inválido: " + id);
    if (estado.itens.some(i => i.id === id)) throw erroAtiv("id_repetido", "Já existe item com id " + id);
  } else {
    id = ctx.gerarId();
  }
  if (campos.balde === "agora") checarLimiteAgora(estado, null, opts.forcar);

  const ts = ctx.agora.toISOString();
  const item = normalizarItem(Object.assign({}, campos, {
    id, origem, estado: "aberto",
    criado_em: ts, atualizado_em: ts,
    balde_desde: dataISO(ctx.agora),
    concluido_em: "", motivo: "", escorregou: 0,
  }));
  estado.itens.push(item);
  estado.alterados.add(id);
  return item;
}

function atualizar(estado, id, campos, ctx, opts) {
  opts = opts || {};
  const item = acharItem(estado, id);
  if (opts.versao && opts.versao !== item.atualizado_em) {
    throw erroAtiv("conflito", "O item mudou em outro aparelho. Recarregue.");
  }
  const limpos = validarCampos(campos, true);
  const hoje = dataISO(ctx.agora);

  if ("balde" in limpos) {
    if (item.estado !== "aberto") throw erroAtiv("item_fechado", "Reabra o item antes de mudar o balde.");
    if (limpos.balde === "agora" && item.balde !== "agora") checarLimiteAgora(estado, id, opts.forcar);
    const motivo = motivoTriagem(item, hoje);
    if (motivo === "ficou_de_ontem" || motivo === "ficou_da_semana") item.escorregou += 1;
    item.balde_desde = hoje;   // "continua hoje" também zera o relógio
  }
  Object.assign(item, limpos);
  item.atualizado_em = ctx.agora.toISOString();
  estado.alterados.add(id);
  return item;
}

function fechar(estado, id, novoEstadoItem, texto, ctx) {
  const item = acharItem(estado, id);
  if (item.estado !== "aberto") throw erroAtiv("item_fechado", "Item já está " + item.estado + ".");
  item.estado = novoEstadoItem;
  item.concluido_em = ctx.agora.toISOString();
  item.atualizado_em = item.concluido_em;
  if (novoEstadoItem === "solto") item.motivo = textoCelula(texto);
  else if (textoCelula(texto)) item.nota = item.nota ? item.nota + "\n" + textoCelula(texto) : textoCelula(texto);
  estado.alterados.add(id);
  return item;
}

function concluir(estado, id, nota, ctx) { return fechar(estado, id, "feito", nota, ctx); }
function soltar(estado, id, motivo, ctx) { return fechar(estado, id, "solto", motivo, ctx); }

function reabrir(estado, id, ctx) {
  const item = acharItem(estado, id);
  if (item.estado === "aberto") throw erroAtiv("item_aberto", "Item já está aberto.");
  item.estado = "aberto";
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
    .filter(i => opts.incluir_fechados || i.estado === "aberto")
    .map(i => vista(i, hoje));
  return {
    hoje,
    limite_agora: LIMITE_AGORA,
    itens,
    em_triagem: itens.filter(i => i.triagem).length,
  };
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
  };
}
