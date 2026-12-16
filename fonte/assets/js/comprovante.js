import { LOJA, PIX, MODO_TESTE, MODO_DEMO, brl, CALENDARIO } from './config.js';
import { descreverEscolhas } from './carrinho.js';
import { LOGOTIPO, LOGOTIPO_PROPORCAO } from './marca-pdf.js';



// Paleta oficial do manual, em RGB para o jsPDF.
// O cupom usa a versão amarela: campo Amarelo Espoleta com lettering
// em preto. O ciano não entra aqui porque o jsPDF não faz o contorno
// preto que o manual exige para o ciano sobre amarelo.
const VERDE = [5, 85, 32];     // Verde Profundo #055520
const PRETO = [11, 11, 11];    // Preto #0B0B0B
// Amarelo e verde do manual ficam fora do cupom: o documento é monocromático
// fora o logotipo, e cor chapada em impressora térmica vira borrão cinza.
const DOURADO = [234, 180, 45];// Dourado #EAB42D

const L = 80; // largura do cupom em mm
const M = 6; // margem lateral

/**
 * Escreve texto, e nunca derruba o comprovante inteiro por causa de um
 * campo vazio.
 *
 * O jsPDF lança `Invalid arguments passed to jsPDF.text` quando recebe
 * `undefined`, e como toda a geração roda dentro de um try/catch só, um
 * único campo ausente apagava o PDF inteiro — foi exatamente o que
 * aconteceu quando a chamada da marca foi dividida em verde e amarela e
 * `LOJA.chamada` deixou de existir sem que nada aqui acusasse.
 * Linha vazia agora simplesmente não é impressa.
 */
function escrever(doc, texto, x, y, opcoes) {
  if (texto === undefined || texto === null) return;
  // Array é a forma do jsPDF para várias linhas; achatar em string juntaria
  // tudo com vírgula numa linha só, que foi o que o rodapé virou.
  if (Array.isArray(texto)) {
    const linhas = texto.filter((t) => t !== undefined && t !== null).map(String);
    if (!linhas.length) return;
    doc.text(linhas, x, y, opcoes);
    return;
  }
  const s = String(texto);
  if (!s.trim()) return;
  doc.text(s, x, y, opcoes);
}

/** (61) 99835-2232 — mesmo formato da mensagem do WhatsApp. */
function telefone(bruto) {
  const d = String(bruto || '').replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(bruto || '').trim();
}

/** A chamada acompanha a versão da marca que o cliente está vendo. */
function chamadaDaVersao() {
  const verde = typeof document !== 'undefined'
    && document.documentElement.dataset.tema === 'dark';
  const par = verde
    ? [LOJA.chamadaVerde, LOJA.chamadaVerde2]
    : [LOJA.chamadaAmarela, LOJA.chamadaAmarela2];
  return par.filter(Boolean).join(' · ');
}

/**
 * Gera o comprovante de pedido.
 * Este PDF é documento COMERCIAL. Não substitui NFC-e nem qualquer
 * documento fiscal eletrônico autorizado pela SEFAZ.
 */
export function gerarComprovante(pedido) {
  const { jsPDF } = window.jspdf;
  const altura = estimarAltura(pedido);
  const doc = new jsPDF({ unit: 'mm', format: [L, altura], compress: true });

  let y = 0;

  // Cabeçalho: só o logotipo, sem campo de cor atrás.
  //
  // A faixa amarela saiu porque ela é recurso de embalagem, não de
  // documento: num cupom de 80 mm ela ocupava um quarto da altura útil
  // para repetir uma informação que o próprio lettering já dá. Sem o
  // campo, o logotipo vem em ciano com contorno preto sobre o branco do
  // papel — a mesma construção do manual, que é o contorno quem garante
  // a leitura do ciano em qualquer fundo.
  //
  // O lettering é imagem, e não texto em Helvetica: a marca é desenho,
  // e aproximá-la com uma fonte itálica qualquer era o que o cupom vinha
  // fazendo.
  const logoLarg = 46;
  const logoAlt = logoLarg / LOGOTIPO_PROPORCAO;
  doc.addImage(LOGOTIPO, 'PNG', (L - logoLarg) / 2, 5, logoLarg, logoAlt);

  doc.setTextColor(...PRETO);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  escrever(doc, chamadaDaVersao(), L / 2, 5 + logoAlt + 4, { align: 'center', maxWidth: L - 8 });

  y = 5 + logoAlt + 10;

  if (MODO_TESTE || MODO_DEMO) {
    doc.setFillColor(...PRETO);
    doc.rect(0, y - 4, L, 6, 'F');
    doc.setTextColor(...DOURADO);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    escrever(doc, MODO_DEMO ? 'DEMONSTRACAO — SEM VALOR FISCAL' : 'RESUMO DE TESTE — SEM VALIDADE', L / 2, y, { align: 'center' });
    y += 8;
  }

  doc.setTextColor(...PRETO);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  escrever(doc, `Pedido ${pedido.numero}`, M, y);
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  escrever(doc, pedido.dataHora, M, y);
  y += 5;

  y = bloco(doc, y, [
    ['Cliente', pedido.cliente],
    [pedido.tipoCliente ? pedido.tipoCliente.documento : 'Documento', pedido.documento],
    ['Contato', telefone(pedido.contato) || '—'],
    // Na entrega vale o nome da LOCALIDADE, não o da faixa: "Guará" diz de
    // onde é a entrega, "Até 25 km" só diz quanto custou. Na retirada, o
    // endereço que importa é o da loja.
    [pedido.entrega.taxa === 0 ? 'Retirada' : 'Entrega',
     pedido.entrega.taxa === 0
       ? (pedido.retiradaEndereco || pedido.entrega.nome)
       : (pedido.localidade ? pedido.localidade.nome : pedido.entrega.nome)],
    ...(pedido.endereco ? [['Endereço', pedido.endereco]] : []),
    // A data combinada entra no comprovante, e não só na conversa: é o
    // papel que fica com o cliente, e é nele que ele vai conferir o dia
    // quando a semana virar.
    ...(pedido.dataEntregaTexto
      ? [['Quando', pedido.dataEntregaTexto + (pedido.janela ? ` · ${pedido.janela.toLowerCase()}` : '')]]
      : []),
    ['Pagamento', pedido.pagamento + (pedido.troco ? ` (troco para ${pedido.troco})` : '')]
  ]);

  y += 1;
  linha(doc, y);
  y += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  escrever(doc, 'Item', M, y);
  escrever(doc, 'Valor', L - M, y, { align: 'right' });
  y += 3;
  linha(doc, y);
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  for (const item of pedido.itens) {
    const rotulo = `${item.qtd}x ${item.nome}`;
    const linhas = doc.splitTextToSize(rotulo, L - M * 2 - 18);
    escrever(doc, linhas, M, y);
    escrever(doc, brl.format(item.precoUnit * item.qtd), L - M, y, { align: 'right' });
    y += linhas.length * 3.6;

    const opcoes = descreverEscolhas(item);
    if (opcoes) {
      doc.setFontSize(6.5);
      doc.setTextColor(90, 90, 90);
      const detalhe = doc.splitTextToSize(opcoes, L - M * 2 - 20);
      escrever(doc, detalhe, M + 3, y + 2.6);
      y += detalhe.length * 3 + 2.6;
      doc.setFontSize(7.5);
      doc.setTextColor(...PRETO);
    }
    y += 1.6;
  }

  y += 1;
  linha(doc, y);
  y += 5;

  y = totalLinha(doc, y, 'Unidades', String(pedido.unidades), false);
  y = totalLinha(doc, y, 'Subtotal', brl.format(pedido.subtotal), false);
  if (pedido.taxa === null) {
    y = totalLinha(doc, y, 'Taxa de entrega', 'a combinar', false);
  } else if (pedido.taxa > 0) {
    y = totalLinha(doc, y, 'Taxa de entrega', brl.format(pedido.taxa), false);
  }
  const consulta = pedido.sobConsulta;
  y = totalLinha(doc, y, consulta ? 'Total de referência' : 'Total',
                 brl.format(pedido.total), true);

  // Sem preço de atacado publicado, o papel não pode sair parecendo conta
  // fechada: o aviso fica logo abaixo do total, não no rodapé.
  if (consulta) {
    y += 2.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    const motivos = [];
    if (pedido.consultaAtacado) {
      motivos.push('Valores somados pelo preço de varejo; o de atacado para ' +
                   'pessoa jurídica é sob consulta.');
    }
    if (pedido.consultaEntrega) {
      motivos.push('A taxa de entrega acima de 25 km não está ' +
                   'incluída no total e será combinada com a loja.');
    }
    const aviso = doc.splitTextToSize(
      `ORÇAMENTO. ${motivos.join(' ')} A loja confirma os valores.`, L - M * 2);
    escrever(doc, aviso, M, y);
    y += aviso.length * 3.1;
  }

  // Prazo da linha integral. Entra ANTES das observações do cliente porque é
  // condição da loja, não recado de quem pediu — e quem olhar o comprovante
  // depois precisa achar o prazo sem procurar.
  if (pedido.temIntegral) {
    y += 2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    const prazo = doc.splitTextToSize(
      `${CALENDARIO.integral.entrega}. ${CALENDARIO.integral.producao}.`,
      L - M * 2);
    escrever(doc, prazo, M, y);
    y += prazo.length * 3.1;
  }

  if (pedido.observacoes) {
    y += 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    escrever(doc, 'Observações', M, y);
    y += 3.8;
    doc.setFont('helvetica', 'normal');
    const obs = doc.splitTextToSize(pedido.observacoes, L - M * 2);
    escrever(doc, obs, M, y);
    y += obs.length * 3.6;
  }

  if (PIX.chave) {
    y += 3;
    doc.setFontSize(7);
    doc.setFont('helvetica', 'bold');
    escrever(doc, `Pix (${PIX.tipo}): `, M, y);
    doc.setFont('helvetica', 'normal');
    escrever(doc, PIX.chave, M + 22, y);
    y += 4;
  }

  y += 3;
  linha(doc, y);
  y += 4.5;
  doc.setFontSize(6);
  doc.setTextColor(90, 90, 90);
  const rodape = doc.splitTextToSize(
    'Resumo do pedido. Não comprova pagamento: o recibo do Pix, no app do '
      + 'banco, é que faz isso. Documento de uso comercial, sem valor fiscal, '
      + 'não substitui NFC-e, NF-e ou NFS-e. ' +
      `${LOJA.nome} ${LOJA.descritivo} — ${LOJA.endereco} — Tele-entrega ${LOJA.telefoneExibicao} — ${LOJA.instagram}`,
    L - M * 2
  );
  escrever(doc, rodape, M, y);

  return { doc, nomeArquivo: `pedido-${pedido.numero}.pdf` };
}

function bloco(doc, y, pares) {
  doc.setFontSize(7.5);
  for (const [rotulo, valor] of pares) {
    if (!valor) continue;
    doc.setFont('helvetica', 'bold');
    escrever(doc, `${rotulo}:`, M, y);
    doc.setFont('helvetica', 'normal');
    const texto = doc.splitTextToSize(String(valor), L - M * 2 - 20);
    escrever(doc, texto, M + 20, y);
    y += texto.length * 3.6 + 0.8;
  }
  return y;
}

function totalLinha(doc, y, rotulo, valor, forte) {
  doc.setFont('helvetica', forte ? 'bold' : 'normal');
  doc.setFontSize(forte ? 10 : 8);
  doc.setTextColor(...(forte ? VERDE : PRETO));
  escrever(doc, rotulo, M, y);
  escrever(doc, valor, L - M, y, { align: 'right' });
  doc.setTextColor(...PRETO);
  return y + (forte ? 6 : 4.4);
}

function linha(doc, y) {
  doc.setDrawColor(200, 200, 200);
  doc.setLineWidth(0.2);
  doc.line(M, y, L - M, y);
}

function estimarAltura(pedido) {
  // 132: o cabeçalho com o logotipo é ~4 mm mais alto que a antiga faixa de
  // texto, e a nota de rodapé ganhou a frase sobre o recibo do Pix. Sobra
  // folga de propósito — cupom curto demais corta o rodapé, cupom com 5 mm
  // sobrando não incomoda ninguém.
  const base = 132;
  const porItem = 6;
  const porOpcao = pedido.itens.filter((i) => i.escolhas && i.escolhas.length).length * 5;
  const obs = pedido.observacoes ? Math.ceil(pedido.observacoes.length / 45) * 4 + 10 : 0;
  const endereco = pedido.endereco ? 8 : 0;
  return base + pedido.itens.length * porItem + porOpcao + obs + endereco + (MODO_TESTE || MODO_DEMO ? 8 : 0);
}
