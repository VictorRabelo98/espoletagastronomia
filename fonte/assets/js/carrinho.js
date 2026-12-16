import { ENTREGAS, TAXA_MINIMA_ENTREGA } from './config.js';

const CHAVE = 'espoleta:carrinho:v2';

/**
 * Revisão da ESTRUTURA das linhas, não do código. Suba este número sempre que
 * mudar os grupos de opção de um produto.
 *
 * Por quê: `linhaId` é montado a partir das escolhas. Quando a empada ganhou o
 * grupo "massa", um carrinho salvo antes disso ficou com linhas de empada sem
 * massa — elas caíam no agrupamento como "Sem escolha", e adicionar a mesma
 * empada criava uma linha paralela em vez de somar. O mesmo produto aparecia
 * duas vezes com contas diferentes. Quem só abria a versão nova em aba limpa
 * nunca via; quem acompanha as versões no mesmo navegador via sempre.
 */
const REVISAO = 3;
const CHAVE_SEQ = 'espoleta:sequencial:v1';

const ouvintes = new Set();

let estado = carregar();

function carregar() {
  const vazio = { linhas: [], entregaId: ENTREGAS[0].id };
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (!bruto) return vazio;
    const dados = JSON.parse(bruto);
    if (!Array.isArray(dados.linhas)) return vazio;
    // Estrutura antiga: descarta em vez de tentar migrar. Um carrinho meio
    // convertido erra silenciosamente; um carrinho vazio a pessoa remonta em
    // segundos e vê que remontou.
    if (dados.revisao !== REVISAO) return vazio;
    return { linhas: dados.linhas, entregaId: dados.entregaId || vazio.entregaId };
  } catch {
    // Storage bloqueado (aba anônima em alguns navegadores) ou JSON corrompido.
    return vazio;
  }
}

function salvar() {
  try {
    localStorage.setItem(CHAVE, JSON.stringify({ ...estado, revisao: REVISAO }));
  } catch {
    /* segue funcionando em memória */
  }
  ouvintes.forEach((fn) => fn(estado));
}

export function aoMudar(fn) {
  ouvintes.add(fn);
  fn(estado);
  return () => ouvintes.delete(fn);
}

export function linhas() {
  return estado.linhas;
}

/**
 * Id da linha = item + combinação de escolhas.
 * "esp-01" sem opções; "esp-01#mal+pimenta" com opções.
 * Duas configurações diferentes do mesmo item viram linhas separadas.
 */
function montarLinhaId(itemId, escolhas) {
  if (!escolhas.length) return itemId;
  const chaves = escolhas.map((e) => e.escolhaId).sort().join('+');
  return `${itemId}#${chaves}`;
}

/** Soma de todas as configurações de um mesmo item — usado no catálogo. */
export function quantidadeDe(itemId) {
  return estado.linhas
    .filter((l) => l.itemId === itemId)
    .reduce((soma, l) => soma + l.qtd, 0);
}

/**
 * escolhas: [{ grupoId, grupoNome, escolhaId, nome, preco }]
 */
export function adicionar(item, escolhas = [], qtd = 1, precoBase = null) {
  const linhaId = montarLinhaId(item.id, escolhas);
  const existente = estado.linhas.find((l) => l.linhaId === linhaId);
  // O preço depende do tipo de cliente, que o carrinho não conhece: quem
  // chama resolve e passa. Sem isso, recai no valor de varejo do item.
  const base = typeof precoBase === 'number' ? precoBase : item.preco;

  if (existente) {
    existente.qtd += qtd;
  } else {
    const adicional = escolhas.reduce((soma, e) => soma + (e.preco || 0), 0);
    estado.linhas.push({
      linhaId,
      itemId: item.id,
      nome: item.nome,
      precoBase: base,
      precoUnit: base + adicional,
      escolhas,
      qtd
    });
  }
  salvar();
}

/**
 * Recalcula o preço de todas as linhas. O carrinho guarda valores e não
 * sabe de onde vêm; quando o tipo de cliente muda (varejo ou atacado), quem
 * sabe o preço novo é o app, que passa a função de cálculo por aqui.
 * `calcular(linha)` devolve o unitário base do item, sem os adicionais.
 */
export function reprecificar(calcular) {
  for (const l of estado.linhas) {
    const base = calcular(l);
    if (typeof base !== 'number') continue;
    const adicional = (l.escolhas || []).reduce((s, e) => s + (e.preco || 0), 0);
    l.precoBase = base;
    l.precoUnit = base + adicional;
  }
  salvar();
}

export function aumentar(linhaId) {
  const linha = estado.linhas.find((l) => l.linhaId === linhaId);
  if (linha) linha.qtd += 1;
  salvar();
}

export function diminuir(linhaId) {
  const linha = estado.linhas.find((l) => l.linhaId === linhaId);
  if (!linha) return;
  linha.qtd -= 1;
  if (linha.qtd <= 0) estado.linhas = estado.linhas.filter((l) => l.linhaId !== linhaId);
  salvar();
}

export function excluir(linhaId) {
  estado.linhas = estado.linhas.filter((l) => l.linhaId !== linhaId);
  salvar();
}

/** Remove uma unidade do item, começando pela configuração mais recente. */
export function removerDoItem(itemId) {
  const doItem = estado.linhas.filter((l) => l.itemId === itemId);
  if (!doItem.length) return;
  diminuir(doItem[doItem.length - 1].linhaId);
}

export function limpar() {
  estado.linhas = [];
  salvar();
}

export function definirEntrega(id) {
  estado.entregaId = id;
  salvar();
}

export function entregaAtual() {
  return ENTREGAS.find((e) => e.id === estado.entregaId) || ENTREGAS[0];
}

export function totais() {
  const subtotal = estado.linhas.reduce((soma, l) => soma + l.precoUnit * l.qtd, 0);
  const entrega = entregaAtual();
  const itens = estado.linhas.reduce((soma, l) => soma + l.qtd, 0);

  // Taxa a consultar: devolve null e some da soma. Não vira 0, senão o total
  // sairia como se o frete estivesse incluso — e ele não está.
  if (entrega.taxa === null) {
    return { subtotal, taxa: null, total: subtotal, itens, entrega };
  }

  // Retirada no local segue sem taxa; qualquer entrega respeita o piso.
  const bruta = entrega.taxa > 0 ? Math.max(entrega.taxa, TAXA_MINIMA_ENTREGA) : 0;
  const taxa = estado.linhas.length ? bruta : 0;
  return { subtotal, taxa, total: subtotal + taxa, itens, entrega };
}

/**
 * Agrupa as linhas de um item pelo grupo de opção indicado — na empada, pela
 * massa. Devolve [{ chave, itens: [{nome, qtd}], total }].
 *
 * É o formato que o cliente pediu e que a cozinha precisa: "0% Glúten: 3
 * frango, 3 camarão" é uma instrução de produção; seis linhas soltas de
 * "Empada Integral" não são.
 */
export function agrupadoPor(itemId, grupoId) {
  const mapa = new Map();
  for (const l of estado.linhas) {
    if (l.itemId !== itemId) continue;
    const chaveEscolha = (l.escolhas || []).find((e) => e.grupoId === grupoId);
    const chave = chaveEscolha ? chaveEscolha.nome : 'Sem escolha';
    const resto = (l.escolhas || [])
      .filter((e) => e.grupoId !== grupoId)
      .map((e) => e.nome).join(', ') || l.nome;
    if (!mapa.has(chave)) mapa.set(chave, { chave, itens: [], total: 0 });
    const g = mapa.get(chave);
    g.itens.push({ nome: resto, qtd: l.qtd, linhaId: l.linhaId });
    g.total += l.qtd;
  }
  return [...mapa.values()];
}

/** Resumo das escolhas em uma linha de texto. */
export function descreverEscolhas(linha) {
  if (!linha.escolhas || !linha.escolhas.length) return '';
  return linha.escolhas.map((e) => e.nome).join(', ');
}

/**
 * Numeração local e sequencial do pedido. Controle interno de atendimento.
 * NÃO é numeração de documento fiscal.
 */
export function proximoNumero(prefixo) {
  const hoje = new Date();
  const data = [
    hoje.getFullYear(),
    String(hoje.getMonth() + 1).padStart(2, '0'),
    String(hoje.getDate()).padStart(2, '0')
  ].join('');

  let seq = 1;
  try {
    const bruto = JSON.parse(localStorage.getItem(CHAVE_SEQ) || '{}');
    seq = bruto.data === data ? Number(bruto.seq) + 1 : 1;
    localStorage.setItem(CHAVE_SEQ, JSON.stringify({ data, seq }));
  } catch {
    seq = Math.floor(Math.random() * 900) + 100;
  }
  return `${prefixo}-${data}-${String(seq).padStart(4, '0')}`;
}
