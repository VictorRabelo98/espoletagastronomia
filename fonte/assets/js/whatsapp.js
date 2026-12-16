import { LOJA, MODO_TESTE, numeroDestino, brl, CALENDARIO } from './config.js';
import { descreverEscolhas } from './carrinho.js';


// Alguns clientes truncam deep links muito longos. Mantemos folga.
const LIMITE = 1500;

/**
 * Linha divisória. Curta de propósito: o WhatsApp não quebra linha no meio
 * de uma sequência sem espaço, e uma régua longa estoura a largura em tela
 * pequena e vira duas linhas tortas.
 */
const REGUA = '━━━━━━━━━━━━━━━━';

/** Rótulo em negrito e caixa alta — único recurso de hierarquia que o
 *  WhatsApp oferece, já que não há tamanho nem cor de fonte. */
function secao(titulo) {
  return `*${titulo.toUpperCase()}*`;
}

/** (61) 99835-2232 — a loja lê e disca sem reformatar na cabeça. */
function telefone(bruto) {
  const d = String(bruto || '').replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(bruto || '').trim();
}

export function montarTexto(pedido, { compacto = false } = {}) {
  const l = [];

  if (MODO_TESTE) l.push('*[TESTE] Pedido de teste — não processar*', '');

  // O aviso de orçamento vem antes dos números, e não depois: quem lê no
  // celular decide nos primeiros segundos se aquilo é um valor fechado.
  if (pedido.sobConsulta) {
    const faltas = [];
    if (pedido.consultaAtacado) faltas.push('valores de atacado');
    if (pedido.consultaEntrega) faltas.push('taxa de entrega');
    l.push(`*ORÇAMENTO — ${faltas.join(' e ')} a confirmar*`, '');
  }

  // Cabeçalho: número do pedido é o que a loja usa para achar a conversa
  // depois, então é a primeira linha e a única em negrito aqui.
  l.push(`*PEDIDO ${pedido.numero}*`);
  l.push(`_${LOJA.nome} ${LOJA.descritivo.charAt(0) + LOJA.descritivo.slice(1).toLowerCase()} · ${pedido.dataHora}_`);
  l.push('');

  // ITENS primeiro, e não os dados do cliente: a primeira pergunta de quem
  // recebe o pedido é o que precisa produzir. Endereço e contato só
  // importam depois que a produção está decidida.
  l.push(REGUA);
  l.push(secao('itens'));
  for (const li of pedido.itens) {
    const valor = brl.format(li.precoUnit * li.qtd);
    const opcoes = descreverEscolhas(li);
    if (compacto) {
      l.push(`${li.qtd}x ${li.nome}${opcoes ? ` (${opcoes})` : ''} — ${valor}`);
    } else {
      l.push(`• ${li.qtd}x ${li.nome} — ${valor}`);
      if (opcoes) l.push(`   ${opcoes}`);
    }
  }

  // QUANDO logo depois dos itens: é a informação que decide a agenda de
  // produção da semana.
  if (pedido.dataEntregaTexto) {
    l.push('');
    l.push(secao('quando'));
    l.push(`${pedido.dataEntregaTexto}${pedido.janela ? ` · ${pedido.janela.toLowerCase()}` : ''}`);
  }

  l.push('');
  const ehRetirada = pedido.entrega.taxa === 0;
  if (ehRetirada) {
    l.push(secao('retirada'));
    if (pedido.retiradaEndereco) l.push(pedido.retiradaEndereco);
  } else {
    const onde = pedido.localidade ? ` · ${pedido.localidade.nome}` : '';
    l.push(secao('entrega') + onde);
    if (pedido.endereco) l.push(pedido.endereco);
  }

  l.push('');
  l.push(secao('cliente'));
  l.push(pedido.documento
    ? `${pedido.cliente} · ${pedido.tipoCliente.documento} ${pedido.documento}`
    : pedido.cliente);
  if (pedido.contato) l.push(telefone(pedido.contato));

  l.push('');
  l.push(secao('pagamento'));
  l.push(`${pedido.pagamento}${pedido.troco ? ` — troco para ${pedido.troco}` : ''}`);

  if (pedido.observacoes) {
    l.push('');
    l.push(secao('observações'));
    l.push(pedido.observacoes);
  }

  // Fechamento: total por último, isolado pela régua, porque é o número que
  // a loja confere em voz alta com o cliente.
  l.push('');
  l.push(REGUA);
  l.push(`${pedido.unidades} unidades · subtotal ${brl.format(pedido.subtotal)}`);
  if (pedido.taxa === null) l.push('Entrega: a combinar');
  else if (pedido.taxa > 0) l.push(`Entrega: ${brl.format(pedido.taxa)}`);
  if (pedido.sobConsulta) {
    l.push(`*TOTAL DE REFERÊNCIA: ${brl.format(pedido.total)}*`);
    const faltas = [];
    if (pedido.consultaAtacado) faltas.push('valor de atacado');
    if (pedido.consultaEntrega) faltas.push('taxa de entrega');
    l.push(`_falta confirmar: ${faltas.join(' e ')}_`);
  } else {
    l.push(`*TOTAL: ${brl.format(pedido.total)}*`);
  }

  // Prazo da linha integral por escrito na conversa: o que não está na
  // conversa não existe na hora de cobrar o combinado.
  if (pedido.temIntegral) {
    l.push('');
    l.push(`_${CALENDARIO.integral.entrega}._`);
  }

  const texto = l.join('\n');
  if (texto.length > LIMITE && !compacto) return montarTexto(pedido, { compacto: true });
  return texto;
}

/** encodeURIComponent já converte \n em %0A, que é o que o WhatsApp espera. */
export function montarLink(pedido) {
  return `https://wa.me/${numeroDestino()}?text=${encodeURIComponent(montarTexto(pedido))}`;
}

/**
 * Abre o link numa aba nova, preservando o catálogo.
 *
 * Ir embora da página, como fazíamos antes, custava caro: quem voltava pelo
 * botão do navegador encontrava o carrinho vazio em qualquer aparelho onde o
 * localStorage estivesse desligado, e quem queria acrescentar um item depois
 * de ver o resumo tinha que montar tudo de novo.
 *
 * `window.open` sem `noopener` na string de opções é proposital: com ela, o
 * Chrome devolve `null` por padrão e não dá para distinguir "abriu" de
 * "bloqueado". Abrimos, e desligamos o `opener` logo em seguida — mesmo
 * efeito de segurança, com retorno utilizável.
 *
 * Se mesmo dentro do clique a aba for bloqueada (iOS antigo, bloqueador
 * agressivo), navega na própria aba: perder o catálogo aberto é ruim, perder
 * o pedido é pior.
 */
function emNovaAba(url) {
  let aba = null;
  try {
    aba = window.open(url, '_blank');
  } catch { /* alguns navegadores lançam em vez de devolver null */ }
  if (aba) {
    try { aba.opener = null; } catch { /* cross-origin, já está isolado */ }
    return;
  }
  window.location.href = url;
}

export function abrir(pedido) {
  emNovaAba(montarLink(pedido));
}

/**
 * Pergunta avulsa, fora do fluxo de pedido. Vai com um cabeçalho curto para
 * a loja distinguir dúvida de pedido na mesma caixa de entrada.
 */
export function abrirDuvida(texto) {
  const corpo = [
    MODO_TESTE ? '*[TESTE] Dúvida de teste*' : null,
    `*Dúvida pelo site* — ${LOJA.nome}`,
    '',
    String(texto).trim()
  ].filter(Boolean).join('\n');
  emNovaAba(`https://wa.me/${numeroDestino()}?text=${encodeURIComponent(corpo)}`);
}
