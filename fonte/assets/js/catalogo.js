import { brl, TEXTOS } from './config.js';
import { icone } from './pictogramas.js';


let dados = { categorias: [], itens: [] };

/**
 * A versão da marca em uso define a linha de produto exibida: a verde é a
 * linha integral, a amarela é a linha fina. Trocar o tema troca o catálogo.
 * O carrinho NÃO é zerado na troca — as duas linhas são da mesma loja e um
 * pedido pode misturar as duas, então `porId` continua varrendo tudo.
 */
let linhaAtiva = 'integral';

/** Tipo de cliente em uso — decide qual preço o catálogo exibe. */
let tipoAtivo = 'cpf';

export function definirTipoCliente(id) {
  tipoAtivo = id === 'cnpj' ? 'cnpj' : 'cpf';
  return tipoAtivo;
}

export function tipoAtivoId() {
  return tipoAtivo;
}

export const LINHA_POR_TEMA = { dark: 'integral', light: 'fina' };

export function definirLinha(linha) {
  linhaAtiva = linha === 'fina' ? 'fina' : 'integral';
  return linhaAtiva;
}

export function linha() {
  return linhaAtiva;
}

/**
 * Preço conforme o tipo de cliente. `precoPJ` ausente significa que a loja
 * não publica o valor de atacado daquele item: o site segue somando pelo
 * varejo e marca o pedido como orçamento — ver `semPrecoPJ`.
 */
export function precoDe(item, tipoId) {
  if (!item) return 0;
  if (tipoId === 'cnpj' && typeof item.precoPJ === 'number') return item.precoPJ;
  return item.preco;
}

/** true quando o atacado daquele item é sob consulta. */
export function semPrecoPJ(item) {
  return !item || typeof item.precoPJ !== 'number';
}

/** Pictograma declarado na categoria; o id dela é prefixado por linha. */
export function pictoDaCategoria(categoriaId) {
  const c = dados.categorias.find((x) => x.id === categoriaId);
  return (c && c.picto) || 'generico';
}

export async function carregar(url = 'dados/catalogo.json?v=e13e32f7') {
  const resposta = await fetch(url, { cache: 'no-cache' });
  if (!resposta.ok) throw new Error(`catálogo indisponível (HTTP ${resposta.status})`);
  dados = await resposta.json();
  return dados;
}

export function porId(id) {
  return dados.itens.find((i) => i.id === id);
}

export function categorias() {
  return dados.categorias.filter((c) => c.linha === linhaAtiva);
}

/** Itens da linha em exibição. O carrinho usa `porId`, que varre tudo. */
export function itensDaLinha() {
  return dados.itens.filter((i) => i.linha === linhaAtiva);
}

export function temOpcoes(item) {
  return Array.isArray(item.opcoes) && item.opcoes.length > 0;
}

function normalizar(texto) {
  return String(texto)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Raiz aproximada da palavra, só para desfazer plural. Não é um stemmer de
 * verdade e nem precisa ser: o catálogo tem 22 itens e o que quebrava a
 * busca era uma coisa só — quem digita "kibes" e recebe "nenhum item",
 * porque o produto se chama "Kibe com Recheio de Carne" enquanto a régua
 * logo acima da busca diz "Kibes".
 *
 * As quatro regras cobrem o plural português que aparece aqui: -s comum
 * (queijos), -es (doces), -ais (integrais) e -ões (limões). A trava de
 * comprimento evita comer palavras curtas inteiras: "mas" não vira "ma".
 *
 * Os DOIS lados passam por aqui, então basta serem consistentes entre si —
 * "doces" e "doce" viram ambos algo que começa por "doc", e casam.
 */
function raiz(p) {
  if (p.length >= 5 && p.endsWith('oes')) return p.slice(0, -3) + 'ao';
  if (p.length >= 5 && p.endsWith('ais')) return p.slice(0, -3) + 'al';
  if (p.length >= 5 && p.endsWith('eis')) return p.slice(0, -3) + 'el';
  if (p.length >= 4 && p.endsWith('es')) return p.slice(0, -2);
  if (p.length >= 4 && p.endsWith('s')) return p.slice(0, -1);
  return p;
}

/**
 * Tudo por que o item responde, em texto normalizado.
 *
 * Entram também o NOME DA CATEGORIA e o nome da LINHA, que não são campos do
 * item: a pessoa vê "Kibes" na régua e "Linha Cafés" na chamada do topo, e
 * procura por essas palavras. Antes nenhuma das duas existia no índice —
 * "esfirras" e "cafés" não achavam nada.
 */
function camposDe(item) {
  const cat = dados.categorias.find((c) => c.id === item.categoria);
  const daLinha = item.linha === 'fina'
    ? 'linha cafes massa podre salgado fino'
    : 'linha integrais massa integral';
  return normalizar([
    item.nome, item.descricao, cat && cat.nome, daLinha,
    ...(item.palavrasChave || [])
  ].filter(Boolean).join(' '));
}

/**
 * Índice de palavras do item, calculado uma vez e guardado no próprio objeto.
 * Não enumerável de propósito: o item inteiro é serializado no comprovante e
 * na mensagem do WhatsApp, e um campo de índice vazando para lá seria lixo
 * em documento do cliente.
 */
function fichas(item) {
  if (!item.__fichas) {
    Object.defineProperty(item, '__fichas', {
      value: camposDe(item).split(/[^a-z0-9]+/).filter(Boolean).map(raiz),
      enumerable: false
    });
  }
  return item.__fichas;
}

/**
 * Casa por PREFIXO DE PALAVRA, não por trecho em qualquer posição.
 *
 * O `includes` anterior tinha os dois defeitos opostos: deixava passar o que
 * não devia — "ana" trazia banana E canela — e barrava o que devia passar,
 * porque exigia o plural exato que a loja tivesse escrito.
 *
 * Prefixo sobre a raiz resolve os dois: "quei" acha "queijo" enquanto a
 * pessoa ainda digita, "kibes" acha "Kibe", e "ana" não acha mais canela.
 */
function casaPalavra(item, palavra) {
  const alvo = raiz(palavra);
  return fichas(item).some((f) => f.startsWith(alvo));
}

function casa(item, palavras) {
  return palavras.every((p) => casaPalavra(item, p));
}

/** Separa o que foi digitado em palavras, ignorando hífen e pontuação. */
function termos(termo) {
  return normalizar(termo).split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * Busca por nome, descrição, categoria, linha e palavras-chave. As chaves
 * cobrem como o cliente procura ("vegetariano", "sem carne", "requeijão") e
 * não só como a loja nomeia o produto. Cada palavra digitada precisa casar
 * em algum campo, então "frango queijo" encontra o item com os dois.
 */
export function filtrar(termo) {
  const palavras = termos(termo);
  if (!palavras.length) return itensDaLinha();
  return itensDaLinha().filter((i) => casa(i, palavras));
}

/**
 * Quantos itens o mesmo termo acharia na OUTRA versão da marca.
 *
 * A busca varre só a linha em exibição, de propósito — a versão escolhe o
 * catálogo. Mas quem procurava "kibe" na versão verde recebia "nenhum item"
 * e não tinha como saber que havia dois na amarela. O número daqui vira a
 * frase do aviso de lista vazia.
 */
export function contarNaOutraLinha(termo) {
  const palavras = termos(termo);
  if (!palavras.length) return 0;
  const outra = linhaAtiva === 'integral' ? 'fina' : 'integral';
  return dados.itens.filter((i) => i.linha === outra && casa(i, palavras)).length;
}

/** Nome da linha que NÃO está em exibição, para o aviso de lista vazia. */
export function nomeDaOutraLinha() {
  return linhaAtiva === 'integral' ? 'Linha Cafés' : 'Linha Integrais';
}

/** Desenha as seções no container. */
export function renderizar(container, itens, quantidadeDe, termo = '') {
  container.innerHTML = '';

  if (!itens.length) {
    const vazio = document.createElement('p');
    vazio.className = 'aviso-vazio';
    // Se o termo acha coisa na outra versão, o aviso diz isso em vez de
    // mandar a pessoa tentar outra palavra: a palavra dela estava certa, só
    // não era esta a versão.
    const na = contarNaOutraLinha(termo);
    vazio.textContent = na
      ? `Nenhum item desta versão com esse nome — mas há ${na === 1 ? '1 na' : `${na} na`} `
        + `${nomeDaOutraLinha()}. Troque a versão da marca no topo para ver.`
      : TEXTOS.vazio;
    container.append(vazio);
    return 0;
  }

  for (const categoria of categorias()) {
    const daCategoria = itens.filter((i) => i.categoria === categoria.id);
    if (!daCategoria.length) continue;

    const secao = document.createElement('section');
    secao.className = 'secao';
    secao.id = `cat-${categoria.id}`;

    const cabecalho = document.createElement('div');
    cabecalho.className = 'secao__cabecalho';
    cabecalho.innerHTML = icone(categoria.picto);

    const titulo = document.createElement('h2');
    titulo.className = 'secao__titulo';
    titulo.textContent = categoria.nome;
    cabecalho.append(titulo);
    secao.append(cabecalho);

    if (categoria.chamada) {
      const chamada = document.createElement('p');
      chamada.className = 'secao__chamada';
      chamada.textContent = categoria.chamada;
      secao.append(chamada);
    }

    const acento = document.createElement('span');
    acento.className = 'secao__acento';
    acento.setAttribute('aria-hidden', 'true');
    cabecalho.append(acento);

    const lista = document.createElement('ul');
    lista.className = 'itens';
    for (const item of daCategoria) {
      lista.append(linhaItem(item, quantidadeDe(item.id)));
    }
    secao.append(lista);
    container.append(secao);
  }
  return itens.length;
}

/**
 * Retrato do item. Com foto cadastrada vira um <button> com a <img> dentro;
 * sem foto, desenha o pictograma da categoria em currentColor, que acompanha
 * o tema — um SVG carregado por <img src> não herdaria a cor.
 *
 * É <button> e não <img> com onclick porque a foto virou um controle: precisa
 * de foco pelo teclado, de nome acessível e de responder ao Enter. A <img>
 * continua com alt vazio, já que quem descreve a ação é o botão — alt e
 * aria-label juntos fariam o leitor de tela anunciar o produto duas vezes.
 *
 * O botão só existe quando há foto. Pictograma não amplia: é um desenho
 * vetorial de categoria, não o retrato do produto.
 */
/**
 * Fotos do item, sempre como lista — uma só, duas, ou nenhuma. Normaliza os
 * dois formatos do catálogo: `imagem` solta (um retrato) e `galeria`, que é
 * a lista com legenda. A legenda não é enfeite: é ela que diz ao leitor de
 * tela, e ao título do zoom, qual das fotos está em cartaz.
 */
export function fotosDe(item) {
  if (Array.isArray(item.galeria) && item.galeria.length) {
    return item.galeria
      .map((g) => (typeof g === 'string' ? { imagem: g, legenda: '' } : g))
      .filter((g) => g && g.imagem);
  }
  return item.imagem ? [{ imagem: item.imagem, legenda: '' }] : [];
}

/**
 * Posição do carrossel por item, guardada FORA do DOM.
 *
 * A lista inteira é redesenhada a cada mexida no carrinho — é o preço de
 * renderizar a partir do estado, e é barato. Só que o carrossel tem estado
 * próprio e visível: quem estava olhando a segunda foto e tocava em
 * "Adicionar" via a foto saltar de volta para a primeira, como se o toque
 * tivesse desfeito alguma coisa. O índice sobrevive aqui e é reposto depois
 * do desenho.
 */
const posicaoGaleria = new Map();

function quadro(item, foto, indice, total) {
  const img = document.createElement('img');
  img.className = 'item__foto';
  img.src = foto.imagem;
  img.alt = '';
  img.loading = 'lazy';
  img.width = 120;
  img.height = 90;

  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'foto-zoom' + (total > 1 ? ' galeria__quadro' : '');
  botao.dataset.acao = 'ampliar';
  botao.dataset.id = item.id;
  if (foto.legenda) botao.dataset.legenda = foto.legenda;
  const qual = total > 1 ? ` (${indice + 1} de ${total}${foto.legenda ? `, ${foto.legenda}` : ''})` : '';
  botao.setAttribute('aria-label', `Ver a foto de ${item.nome}${qual} ampliada`);
  botao.append(img);
  return { botao, img };
}

export function retrato(item) {
  const fotos = fotosDe(item);
  if (!fotos.length) return semFoto(item);

  if (fotos.length === 1) {
    const { botao, img } = quadro(item, fotos[0], 0, 1);
    // Foto quebrada derruba o botão junto: um controle que abre uma imagem
    // que não existe é pior que nenhum controle.
    img.addEventListener('error', () => botao.replaceWith(semFoto(item)), { once: true });
    return botao;
  }
  return carrossel(item, fotos);
}

/**
 * Carrossel de fotos do produto.
 *
 * Rolagem nativa com `scroll-snap`, e não um transform comandado por JS: o
 * arrasto do dedo, o atrito e o encaixe já estão prontos no navegador e saem
 * melhores do que qualquer reimplementação. O JS aqui só faz as duas coisas
 * que o CSS não sabe — acender o ponto certo e mover um quadro quando a seta
 * é usada.
 *
 * As setas existem para quem está no mouse: sem toque, uma faixa que rola
 * horizontalmente é invisível como controle. Em tela de toque elas somem e
 * fica o gesto, que é o que a pessoa tenta primeiro.
 */
function carrossel(item, fotos) {
  const caixa = document.createElement('div');
  caixa.className = 'galeria';

  const trilho = document.createElement('div');
  trilho.className = 'galeria__trilho';
  trilho.setAttribute('role', 'group');
  trilho.setAttribute('aria-label', `Fotos de ${item.nome}`);

  for (const [i, foto] of fotos.entries()) {
    trilho.append(quadro(item, foto, i, fotos.length).botao);
  }

  const pontos = document.createElement('div');
  pontos.className = 'galeria__pontos';
  pontos.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < fotos.length; i++) {
    const p = document.createElement('span');
    p.className = 'galeria__ponto';
    pontos.append(p);
  }

  caixa.append(trilho, seta(trilho, -1, item), seta(trilho, 1, item), pontos);

  const atual = () => {
    const largura = trilho.clientWidth || 1;
    return Math.max(0, Math.min(fotos.length - 1,
      Math.round(trilho.scrollLeft / largura)));
  };

  const acender = () => {
    const i = atual();
    posicaoGaleria.set(item.id, i);
    pontos.querySelectorAll('.galeria__ponto').forEach((p, n) => {
      p.classList.toggle('galeria__ponto--ativo', n === i);
    });
  };

  trilho.addEventListener('scroll', () => {
    // Um quadro por evento de rolagem é mais do que suficiente para dois
    // pontos; sem o freio, o `scroll` dispara dezenas de vezes por gesto.
    if (trilho.__pendente) return;
    trilho.__pendente = true;
    requestAnimationFrame(() => { trilho.__pendente = false; acender(); });
  });

  // Repõe onde a pessoa estava. Depois do quadro, porque `clientWidth` só
  // existe quando o elemento já entrou no documento e foi medido.
  const guardado = posicaoGaleria.get(item.id) || 0;
  requestAnimationFrame(() => {
    if (guardado) trilho.scrollLeft = guardado * (trilho.clientWidth || 0);
    acender();
  });

  return caixa;
}

function seta(trilho, direcao, item) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'galeria__seta galeria__seta--' + (direcao < 0 ? 'esq' : 'dir');
  b.setAttribute('aria-label',
    `${direcao < 0 ? 'Foto anterior' : 'Próxima foto'} de ${item.nome}`);
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" '
    + 'stroke="currentColor" stroke-width="2.4" stroke-linecap="round" '
    + `stroke-linejoin="round"><path d="${direcao < 0 ? 'M15 5 8 12l7 7' : 'M9 5l7 7-7 7'}"/></svg>`;
  b.addEventListener('click', (e) => {
    // A seta vive dentro do cartão, onde #lista escuta cliques por
    // delegação. Sem isto o clique sobe e é lido como toque no produto.
    e.stopPropagation();
    const largura = trilho.clientWidth || 0;
    trilho.scrollBy({ left: direcao * largura, behavior: suave() });
  });
  return b;
}

function suave() {
  return window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'auto' : 'smooth';
}

function semFoto(item) {
  const caixa = document.createElement('div');
  caixa.className = 'item__foto item__foto--vazia';
  caixa.innerHTML = icone(pictoDaCategoria(item.categoria), 'item__picto');
  return caixa;
}

function linhaItem(item, qtd) {
  const li = document.createElement('li');
  li.className = 'item' + (item.disponivel ? '' : ' item--esgotado');

  const foto = retrato(item);

  const corpo = document.createElement('div');
  corpo.className = 'item__corpo';

  const nome = document.createElement('h3');
  nome.className = 'item__nome';
  nome.textContent = item.nome;

  const desc = document.createElement('p');
  desc.className = 'item__desc';
  desc.textContent = item.disponivel ? item.descricao : 'Sem produção hoje.';

  const preco = document.createElement('p');
  preco.className = 'item__preco';
  if (tipoAtivo === 'cnpj' && semPrecoPJ(item)) {
    // Mostrar o valor de varejo para quem compra no atacado seria anunciar
    // um preço que não é o dele.
    preco.textContent = 'Atacado sob consulta';
    preco.classList.add('item__preco--consulta');
  } else {
    const v = brl.format(precoDe(item, tipoAtivo));
    preco.textContent = temOpcoes(item) ? `a partir de ${v}` : v;
  }

  corpo.append(nome);

  // O selo vai numa linha própria sob o nome, não ao lado: colado no fim do
  // título ele migrava de posição conforme o nome quebrava em uma ou duas
  // linhas, e na grade os cartões nunca alinhavam entre si.
  if (item.destaque && item.disponivel) {
    const selo = document.createElement('p');
    selo.className = 'selo selo--linha';
    selo.textContent = 'mais pedido';
    corpo.append(selo);
  }

  corpo.append(desc);

  // Atributos do produto (integral, sem lactose, pode congelar). São
  // declarações da loja sobre a mercadoria, não elementos da marca.
  if (Array.isArray(item.atributos) && item.atributos.length && item.disponivel) {
    const faixa = document.createElement('ul');
    faixa.className = 'atributos';
    for (const texto of item.atributos) {
      const li = document.createElement('li');
      li.className = 'atributo';
      li.textContent = texto;
      faixa.append(li);
    }
    corpo.append(faixa);
  }

  corpo.append(preco);

  const acao = document.createElement('div');
  acao.className = 'item__acao';

  if (!item.disponivel) {
    const off = document.createElement('span');
    off.className = 'esgotado';
    off.textContent = 'Esgotado';
    acao.append(off);
  } else {
    // TODOS os produtos passam pelo painel agora, não só os que têm opções.
    // Antes o salgado entrava no carrinho com um toque, sem a pessoa ver a
    // conta: ela escolhia a quantidade depois, no cartão, com o item já
    // dentro do pedido. Agora é o contrário — escolhe quanto, vê o valor
    // daquela quantidade, e só então adiciona. Pode desistir sem ter mexido
    // no pedido.
    const rotulo = temOpcoes(item) ? 'Escolher' : 'Adicionar';
    const b = botao(rotulo, 'escolher', item.id,
      temOpcoes(item) ? `Escolher opções de ${item.nome}` : `Adicionar ${item.nome} ao pedido`);
    b.classList.add('botao--add');
    acao.append(b);
    // O contador só informa o que já está no pedido; ajuste fino continua
    // no resumo, que é onde a conta inteira está à vista.
    if (qtd > 0) acao.append(contador(qtd, item.nome));
  }

  li.append(foto, corpo, acao);
  return li;
}

function botao(rotulo, acao, id, aria) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'botao-qtd';
  b.textContent = rotulo;
  b.dataset.acao = acao;
  b.dataset.id = id;
  b.setAttribute('aria-label', aria);
  return b;
}

function contador(qtd, nome) {
  const span = document.createElement('span');
  span.className = 'contador';
  span.textContent = qtd;
  span.setAttribute('aria-label', `${qtd} no pedido: ${nome}`);
  return span;
}
