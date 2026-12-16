import { CALENDARIO, HORARIOS } from './config.js';
/**
 * Agendamento: para quando o cliente quer o pedido.
 *
 * Três regras se cruzam aqui, e nenhuma delas é opcional:
 *
 *   1. A loja funciona de segunda a sexta (`HORARIOS`).
 *   2. Entregas saem a partir das 14h; retirada acompanha o expediente.
 *   3. A linha Integrais só é entregue quinta e sexta (`CALENDARIO`).
 *
 * A terceira é a que mais gera conversa perdida: sem ela no formulário, o
 * cliente escolhe segunda-feira, a loja precisa responder que não dá, e o
 * pedido fica em negociação de data em vez de confirmado. Barrar aqui custa
 * um aviso; barrar no WhatsApp custa um pedido.
 */


/** Janelas oferecidas. A primeira de cada modo é o padrão. */
export const JANELAS = {
  entrega: [
    'A partir das 14h',
    'Entre 14h e 16h',
    'Entre 16h e 18h',
    'Combinar no WhatsApp'
  ],
  retirada: [
    'Entre 10h e 12h',
    'Entre 12h e 14h',
    'Entre 14h e 16h',
    'Entre 16h e 18h',
    'Combinar no WhatsApp'
  ]
};

const DIA_MS = 86400000;

function abreNoDia(diaSemana) {
  return Array.isArray(HORARIOS[diaSemana]);
}

/** Data local em ISO (yyyy-mm-dd) — `toISOString` daria o dia em UTC. */
export function paraIso(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${dia}`;
}

export function deIso(iso) {
  const [a, m, d] = String(iso).split('-').map(Number);
  // Construtor por partes, e não `new Date(iso)`: a string com hífens é lida
  // como UTC, e no fuso de Brasília isso devolve o dia anterior.
  return new Date(a, m - 1, d);
}

/** Dias da semana aceitos, considerando a linha dos itens no carrinho. */
export function diasAceitos(temIntegral) {
  const base = [0, 1, 2, 3, 4, 5, 6].filter(abreNoDia);
  if (!temIntegral) return base;
  return base.filter((d) => CALENDARIO.integral.diasEntrega.includes(d));
}

/**
 * Primeira data possível.
 *
 * Pedido feito hoje não sai hoje: a produção é do dia seguinte em diante.
 * Começa em amanhã e anda até cair num dia aceito.
 */
export function primeiraData(temIntegral, hoje = new Date()) {
  const aceitos = diasAceitos(temIntegral);
  const d = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + 1);
  for (let i = 0; i < 30; i += 1) {
    if (aceitos.includes(d.getDay())) return paraIso(d);
    d.setTime(d.getTime() + DIA_MS);
  }
  return paraIso(d);
}

/** Até onde a agenda aceita marcar. Dois meses cobrem encomenda de festa. */
export function ultimaData(hoje = new Date()) {
  return paraIso(new Date(hoje.getFullYear(), hoje.getMonth() + 2, hoje.getDate()));
}

/**
 * Valida a data escolhida.
 * @returns {{ok: true} | {ok: false, motivo: string}}
 */
export function validar(iso, temIntegral, hoje = new Date()) {
  if (!iso) return { ok: false, motivo: 'Escolha a data em que quer receber o pedido.' };
  const d = deIso(iso);
  if (Number.isNaN(d.getTime())) return { ok: false, motivo: 'Data inválida.' };

  const amanha = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + 1);
  if (d < amanha) {
    return { ok: false, motivo: 'A data precisa ser a partir de amanhã — a produção é do dia seguinte em diante.' };
  }
  if (!abreNoDia(d.getDay())) {
    return { ok: false, motivo: 'A loja funciona de segunda a sexta. Escolha um dia útil.' };
  }
  if (temIntegral && !CALENDARIO.integral.diasEntrega.includes(d.getDay())) {
    return { ok: false, motivo: `${CALENDARIO.integral.entrega}. Escolha uma quinta ou uma sexta, ou tire os itens integrais do pedido.` };
  }
  return { ok: true };
}

/** "quinta, 18/12" — dia da semana ajuda a conferir sem abrir calendário. */
export function porExtenso(iso) {
  if (!iso) return '';
  const d = deIso(iso);
  if (Number.isNaN(d.getTime())) return '';
  const semana = d.toLocaleDateString('pt-BR', { weekday: 'long' });
  const curta = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  return `${semana}, ${curta}`;
}
