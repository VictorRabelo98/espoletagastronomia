import { RISCOS, RISCO_PX, esfumacado } from './marca.js';
/**
 * Confirmação de item adicionado.
 *
 * A pílula atravessa a tela da ESQUERDA para a DIREITA: entra, desacelera até
 * parar no meio, segura o tempo de ser lida e arranca para fora pela direita,
 * deixando fumaça. É o movimento de um carro passando — e é o mesmo
 * vocabulário da logomarca, em que a chef corre com rastros atrás.
 *
 * Fica em PRIMEIRO PLANO, acima de tudo: o z-index é maior que o do painel de
 * foto ampliada (60), que é o elemento mais alto do site. Sem isso a
 * confirmação sumia atrás do painel de opções justamente quando o painel não
 * fecha ao adicionar — que é o caso em que ela mais importa.
 *
 * A pílula NÃO nomeia o que entrou. O nome já está na tela, no painel e no
 * espelho do pedido; repeti-lo dobrava a leitura a cada adição e fazia o
 * aviso mudar de largura toda vez, o que sozinho já atrapalha o movimento.
 *
 * Tudo pela Web Animations API, não por keyframe de CSS: o trajeto depende da
 * largura da janela e da largura da própria pílula, que só se conhece depois
 * de inserida e com a fonte carregada.
 */



const TEXTO = 'Pedido adicionado';

/**
 * Com véu, a animação escurece o catálogo e clareia o painel do produto por
 * baixo dela; sem véu, ela só atravessa. São as duas versões a comparar — o
 * build.py liga o véu com --veu.
 */
const COM_VEU = false;

/** Quanto tempo a pílula fica parada no meio, em fração da duração total. */
const PARADA = [0.34, 0.62];
const DURACAO = 2000;

function reduzido() {
  return window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function voar() {
  const veu = COM_VEU ? abrirVeu() : null;

  const pilula = document.createElement('div');
  pilula.className = COM_VEU ? 'voo voo--veu' : 'voo';
  pilula.setAttribute('role', 'status');
  pilula.textContent = TEXTO;
  document.body.append(pilula);

  // Mede só depois de inserir: a largura depende da fonte já carregada.
  const larg = pilula.getBoundingClientRect().width;
  const tela = window.innerWidth;
  const meio = (tela - larg) / 2;
  const fora = tela + larg * 0.4;
  const antes = -larg - 40;

  pilula.style.left = '0px';
  pilula.style.transform = `translateX(${antes}px)`;

  if (reduzido()) {
    // Sem travessia: aparece no meio, segura e sai. A informação nunca
    // depende do movimento.
    pilula.style.transform = `translateX(${meio}px)`;
    pilula.animate(
      [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }],
      { duration: 1400, easing: 'linear' }
    ).finished.then(() => pilula.remove(), () => pilula.remove());
    pulsar();
    return;
  }

  // A aceleração é POR TRECHO, no keyframe, e a animação inteira é linear.
  // Com uma curva única aplicada ao tempo todo, os offsets são remapeados: a
  // pílula atravessava quase instantaneamente e a parada no meio não
  // acontecia — era o que estava quebrando o movimento de carro.
  const anim = pilula.animate([
    // entra pela esquerda e desacelera até parar no meio
    { transform: `translateX(${antes}px)`, opacity: 1, offset: 0,
      easing: 'cubic-bezier(0.12, 0.62, 0.28, 1)' },
    { transform: `translateX(${meio}px)`, opacity: 1, offset: PARADA[0],
      easing: 'linear' },
    // parada: o tempo de ser lida
    { transform: `translateX(${meio}px)`, opacity: 1, offset: PARADA[1],
      easing: 'cubic-bezier(0.55, 0, 0.85, 0.5)' },
    // arranca e some pela direita
    { transform: `translateX(${fora}px)`, opacity: 1, offset: 0.97 },
    { transform: `translateX(${fora}px)`, opacity: 0, offset: 1 }
  ], { duration: DURACAO, easing: 'linear', fill: 'forwards' });

  fumaca(pilula, antes, meio, fora);
  anim.finished.then(
    () => { pilula.remove(); fecharVeu(veu); },
    () => { pilula.remove(); fecharVeu(veu); }
  );
  // A barra reage quando a pílula já passou do meio: é quando a pessoa
  // entende que o pedido foi para lá.
  setTimeout(pulsar, DURACAO * 0.7);
}

/**
 * As medidas aqui foram LIDAS DO HERÓI em tela, não deduzidas.
 *
 * A primeira tentativa escalou o filtro pela razão entre os tamanhos do
 * sprite (112px na pílula contra 197 unidades no manual) e saiu errada: o
 * filtro do herói não trabalha em frações do sprite, trabalha em unidades
 * do manual, e o que importa é quantos PIXELS vale uma unidade quando a
 * assinatura está na tela. Medido num aparelho de 390px: a assinatura sai
 * com 257px para um viewBox de 2262, ou seja 0,1138 px por unidade.
 *
 * Com a escala errada o deslocamento do ruído passava de 10px para 54px num
 * sprite de 112 e rasgava o risco em bolas — fumaça de desenho animado, não
 * o rastro fino da logomarca. Era visível na primeira olhada.
 */
const PX_POR_UNIDADE = 0.1138;

/**
 * Largura base da baforada. Medidas no herói em voo: de 18 a 64px, mediana
 * perto de 40. Aqui um pouco acima da mediana, porque a pílula é bem maior
 * que a persona e ao lado dela as menores leem como respingo — foi o que
 * já tinha acontecido na v24.
 *
 * Uma só largura para todas: o filtro é calibrado em pixels absolutos, e
 * mudar o tamanho do elemento mudaria junto a textura de cada baforada. A
 * variação de tamanho vem do `scale`, aplicado DEPOIS do filtro.
 */
const LARG_FUMACA = 56;

/** Deriva do herói: 300 e 130 unidades ao longo da vida da baforada. */
const RECUO = 300 * PX_POR_UNIDADE;
const SOBE = 130 * PX_POR_UNIDADE;

/**
 * Injeta, uma vez, o mesmo filtro de esfumaçado que o herói usa.
 *
 * Fica num SVG próprio e não no da marca porque o SVG da marca é REFEITO a
 * cada troca de versão: uma baforada no ar durante a troca perderia o
 * filtro no meio da animação e apareceria crua por um quadro.
 */
function garantirFiltro() {
  if (document.getElementById('fumo-pedido')) return;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.className.baseVal = 'fumo-defs';
  svg.innerHTML = `<defs>${esfumacado('pedido', PX_POR_UNIDADE)}</defs>`;
  document.body.append(svg);
}

/**
 * Fumaça: baforadas que nascem atrás da pílula e ficam para trás enquanto
 * ela anda.
 *
 * É A MESMA FUMAÇA DO HERÓI, e isso agora é literal — não "parecida".
 * Mesmos sprites (já era), mesmo filtro de esfumaçado (parametrizado em
 * `marca.js`, um só para os dois) e, principalmente, a mesma LEI DE
 * MOVIMENTO, que é o que o olho reconhece:
 *
 *   · estica mais do que engorda — 0,72→1,77 na largura contra 0,86→1,20
 *     na altura. Escala proporcional faria uma cópia inflando, não fumaça;
 *   · deriva para trás E para cima, na proporção 300:130 do herói;
 *   · acende em 14% da vida, segura até 52% e apaga em CURVA CÚBICA. O fim
 *     do rastro é o que o olho acompanha: queda reta deixa a baforada ainda
 *     visível quando o tempo acaba, e o corte lê como traço.
 *
 * O que saiu: a rotação (o herói não gira os riscos) e o desfoque de CSS,
 * que o filtro substitui com vantagem — ele desloca o desenho pelo ruído
 * antes de borrar, que é o que dá a borda rasgada em vez de contorno macio.
 */
function fumaca(pilula, antes, meio, fora) {
  garantirFiltro();
  const caixa = pilula.getBoundingClientRect();
  const alt = caixa.height;
  const topo = caixa.top;

  // Teto de opacidade POR VERSÃO.
  //
  // O risco é translúcido, e o que se vê através dele muda com a versão. Na
  // verde o que está atrás é um campo escuro e uniforme: a fumaça lê limpa.
  // Na amarela ela atravessa painel branco, faixa amarela e texto preto —
  // fundos de luminâncias muito diferentes — e a variação que aparece
  // ATRAVÉS dela a faz ler como película suja em vez de vapor. Medido: a
  // variação de luminância dentro da fumaça é 2,6x maior na amarela (0,24
  // contra 0,09). A correção é registrar menos.
  const claro = document.documentElement.dataset.tema !== 'dark';
  // Pico medido no herói em voo na versão amarela: 0,65. Na verde o fundo
  // é escuro e uniforme e a fumaça aguenta mais.
  const teto = claro ? 0.65 : 0.82;

  const momentos = [
    { atraso: 130,  x: meio * 0.30, forca: 0.78 },
    { atraso: 230,  x: meio * 0.52, forca: 1 },
    { atraso: 340,  x: meio * 0.74, forca: 0.9 },
    { atraso: 450,  x: meio * 0.92, forca: 1 },
    { atraso: 560,  x: meio,        forca: 0.94 },
    { atraso: 1400, x: meio + 30,   forca: 1 },
    { atraso: 1520, x: meio + 120,  forca: 0.92 },
    { atraso: 1640, x: meio + 230,  forca: 0.8 }
  ];

  for (const [i, m] of momentos.entries()) {
    const k = i % RISCOS.length;
    const prop = RISCO_PX[k][1] / RISCO_PX[k][0];
    const altura = LARG_FUMACA * prop;

    const puff = document.createElement('img');
    puff.className = 'voo__fumaca';
    puff.src = RISCOS[k];
    puff.alt = '';
    puff.setAttribute('aria-hidden', 'true');
    puff.style.left = `${m.x - LARG_FUMACA * 0.4}px`;
    puff.style.top = `${topo + alt / 2 - altura / 2 + (i % 2 ? 15 : -15)}px`;
    puff.style.width = `${LARG_FUMACA}px`;
    puff.style.height = `${altura}px`;
    document.body.append(puff);

    const pico = teto * m.forca;
    puff.animate([
      { offset: 0,    opacity: 0,          transform: 'translate(0px, 0px) scale(0.72, 0.86)' },
      { offset: 0.14, opacity: pico,       transform: `translate(${(-RECUO * 0.14).toFixed(1)}px, ${(-SOBE * 0.14).toFixed(1)}px) scale(0.87, 0.91)` },
      { offset: 0.52, opacity: pico,       transform: `translate(${(-RECUO * 0.52).toFixed(1)}px, ${(-SOBE * 0.52).toFixed(1)}px) scale(1.27, 1.04)` },
      { offset: 0.64, opacity: pico * 0.42, transform: `translate(${(-RECUO * 0.64).toFixed(1)}px, ${(-SOBE * 0.64).toFixed(1)}px) scale(1.39, 1.08)` },
      { offset: 0.76, opacity: pico * 0.125, transform: `translate(${(-RECUO * 0.76).toFixed(1)}px, ${(-SOBE * 0.76).toFixed(1)}px) scale(1.52, 1.12)` },
      { offset: 0.88, opacity: pico * 0.016, transform: `translate(${(-RECUO * 0.88).toFixed(1)}px, ${(-SOBE * 0.88).toFixed(1)}px) scale(1.64, 1.16)` },
      { offset: 1,    opacity: 0,          transform: `translate(${(-RECUO).toFixed(1)}px, ${(-SOBE).toFixed(1)}px) scale(1.77, 1.20)` }
    ], { duration: 980, delay: m.atraso, easing: 'linear', fill: 'forwards' })
      .finished.then(() => puff.remove(), () => puff.remove());
  }
}

/**
 * Véu: escurece o catálogo e deixa o painel do produto num degrau mais claro,
 * para a pílula passar sobre um fundo limpo. Dois elementos, não um filtro no
 * body — filtro em `body` cria contexto de empilhamento e a pílula, que é
 * `fixed`, passaria a ser posicionada em relação a ele.
 */
function abrirVeu() {
  if (reduzido()) return null;

  // DOIS véus, não opacidade no painel. Com `opacity` o painel fica
  // translúcido e o catálogo atravessa ele: dava para ler o nome de outro
  // produto por cima do que estava aberto. Os véus empilham planos sem mexer
  // na opacidade de nada:
  //     véu 1 (z 70) escurece o catálogo
  //     painel (z 75) opaco, intacto
  //     véu 2 (z 80) recua o painel
  //     pílula (z 90) por cima de tudo
  const fundo = document.createElement('div');
  fundo.className = 'voo-veu';
  fundo.setAttribute('aria-hidden', 'true');
  document.body.append(fundo);

  const painel = [...document.querySelectorAll('.painel')].find((p) => !p.hidden);
  let sobre = null;
  if (painel) {
    painel.classList.add('painel--realce');
    sobre = document.createElement('div');
    sobre.className = 'voo-veu voo-veu--painel';
    sobre.setAttribute('aria-hidden', 'true');
    document.body.append(sobre);
  }

  for (const v of [fundo, sobre]) {
    if (v) v.animate([{ opacity: 0 }, { opacity: 1 }],
      { duration: 240, easing: 'ease-out', fill: 'forwards' });
  }
  return { fundo, sobre, painel };
}

function fecharVeu(ctx) {
  if (!ctx) return;
  const { fundo, sobre, painel } = ctx;
  if (painel) painel.classList.remove('painel--realce');
  for (const v of [fundo, sobre]) {
    if (!v) continue;
    v.animate([{ opacity: 1 }, { opacity: 0 }],
      { duration: 260, easing: 'ease-in', fill: 'forwards' })
      .finished.then(() => v.remove(), () => v.remove());
  }
}

/** A barra do pedido reage ao receber: sem isso a pílula passa e nada muda. */
function pulsar() {
  const barra = document.getElementById('barra');
  if (!barra || barra.hidden || reduzido()) return;
  barra.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(1.045)' },
    { transform: 'scale(1)' }
  ], { duration: 380, easing: 'ease-out' });
}
