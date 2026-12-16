import { RISCOS, RISCO_PX, CHEF_ESCALA, JUNTAS } from './marca.js';
/**
 * Intro do herói: a persona entra andando desde a borda da tela, a fumaça
 * acompanha, ela para exatamente onde mora na assinatura e o resto da marca
 * aparece em sequência — chegando à versão original do herói.
 *
 * Roda na primeira carga E a cada troca de versão: as duas passam por
 * `aplicarMarca()`, que remonta o SVG do herói, e é de lá que a intro sai.
 *
 * ── Por que requestAnimationFrame, e não WAAPI ───────────────────────────
 * A caminhada é uma animação de RECORTE, no estilo antigo do Flash: três
 * poses discretas que TROCAM, sem interpolação entre elas. WAAPI interpola
 * por natureza; `easing: 'steps()'` serviria para a troca, mas a mesma
 * animação precisa, ao mesmo tempo, deslizar suavemente no eixo X. Seriam
 * duas animações sobre a mesma propriedade `transform`, e a segunda
 * substituiria a primeira. Num laço de rAF as duas camadas se somam na mesma
 * matriz, que é como um animador faria.
 *
 * ── Por que escrever no ATRIBUTO transform ───────────────────────────────
 * O atributo vive no espaço de coordenadas do manual, o mesmo em que a
 * geometria da marca está escrita. O pivô de rotação é o pé da persona —
 * 1280, 2540 nas unidades do manual — e com o atributo isso é literal. Pela
 * via do CSS precisaria de `transform-box` e `transform-origin` convertidos,
 * e o pivô passaria a depender do tamanho renderizado do SVG.
 *
 * As constantes de geometria NÃO são redigitadas aqui: vêm de `marca.js`,
 * nos data-* do grupo da persona e nas exportações dos riscos. Duplicá-las
 * seria criar uma segunda fonte da verdade que sai de sincronia em silêncio
 * no dia em que a caixa mudar.
 */


/** Chegada e revelação, 1 s cada. */
const CAMINHADA = 1000;
const REVELACAO = 1000;

/** Duração de cada pose. O ciclo tem 4 tempos, logo ~440 ms por passada. */
const POSE = 110;

/**
 * As três poses do recorte. A central aparece duas vezes por ciclo, entre um
 * passo e outro — é o que dá cadência de caminhada em vez de gingado.
 * `sobe` é negativo porque em SVG o y cresce para baixo.
 */
const POSES = [
  { grau: 0, sobe: 0 },        // central
  { grau: -2.4, sobe: -22 },   // passo esquerdo à frente
  { grau: 0, sobe: 0 },        // central
  { grau: 2.4, sobe: -22 }     // passo direito à frente
];

/**
 * Ciclo de CORRIDA, para a versão com a persona articulada (build --corrida).
 *
 * Quatro quadros, sem passagem neutra: a perna da frente varre quatro
 * posições — longa à frente, meio termo, atrás, mais atrás —, e a de trás faz
 * o mesmo defasada de dois quadros. Assim as duas nunca se juntam, que é o
 * que distingue corrida de caminhada num boneco de recortes.
 *
 * `sobe` alterna em período 2: o corpo sobe entre os apoios. É o que impede a
 * coisa de ler como duas pernas girando num quadril parado.
 *
 * `inclina` gira o TRONCO alguns graus em torno da cintura. Os braços não são
 * peças separadas — cortá-los exigiria recompor o que está por baixo, branco
 * sobre branco, e a emenda apareceria. Girando o tronco, os dois braços e a
 * cúpula acompanham o passo, que é o movimento que o olho procura.
 */
const CORRIDA = [
  { frente:  13, tras:  -6, sobe:  -4, inclina:  0.9 },
  { frente:   4, tras: -14, sobe: -15, inclina: -0.7 },
  { frente:  -6, tras:  13, sobe:  -4, inclina:  0.9 },
  { frente: -14, tras:   4, sobe: -15, inclina: -0.7 }
];

/**
 * Tempo entre duas poses-chave. Não é mais o intervalo de um quadro travado:
 * as poses são INTERPOLADAS, e este é o tempo que a perna leva de uma chave
 * à seguinte.
 *
 * A primeira versão trocava de pose de uma vez, a ~11 fps, imitando animação
 * de recorte antiga. O recorte é um boneco de verdade, com três peças
 * girando em torno de juntas reais — e a troca seca fazia as três saltarem
 * juntas, o que lê como falha de desenho, não como estilo. Entre as chaves a
 * perna agora percorre o caminho inteiro.
 *
 * O intervalo subiu de 90 para 150 ms e a amplitude das chaves caiu ~40%
 * (±24° viraram ±14°) pelo mesmo motivo: com o caminho interpolado, o que o
 * olho mede não é o ângulo, é a VELOCIDADE ANGULAR entre dois quadros. Com
 * as chaves antigas ela chegava a 10°/quadro no meio do trecho — contínuo,
 * mas nervoso. Agora fica abaixo de 4°.
 */
const QUADRO = 150;

/**
 * Curva entre duas chaves: meio cosseno, que sai e chega com velocidade zero.
 * Linear deixava um canto no instante da troca — a perna parava de acelerar
 * e passava a desacelerar no mesmo quadro, e o olho vê isso como tranco.
 * Uma perna é um pêndulo, e um pêndulo tem exatamente esta curva.
 */
const entreChaves = (f) => (1 - Math.cos(Math.PI * f)) / 2;

/**
 * Fração da caminhada em que o ciclo começa a ser amortecido até a pose de
 * repouso. Antes a animação simplesmente PARAVA aos 88% e as peças voltavam
 * a zero no mesmo quadro: com poses travadas isso se confundia com a troca
 * seguinte, mas com movimento contínuo virava o único salto visível da
 * intro, bem no fim. Agora os ângulos são multiplicados por um fator que
 * desce a zero, e ela assenta em vez de encaixar.
 */
const FREIO = 0.72;

/** Pose interpolada do ciclo, já amortecida pela chegada. */
function passo(t, p) {
  const fase = t / QUADRO;
  const i = Math.floor(fase);
  const f = entreChaves(fase - i);
  const a = CORRIDA[i % CORRIDA.length];
  const b = CORRIDA[(i + 1) % CORRIDA.length];
  // 1 enquanto corre, 0 na chegada — e o caminho entre os dois é suave.
  const freio = p <= FREIO ? 1 : 1 - suave(recorte((p - FREIO) / (1 - FREIO)));
  const mistura = (k) => (a[k] + (b[k] - a[k]) * f) * freio;
  return {
    frente: mistura('frente'), tras: mistura('tras'),
    sobe: mistura('sobe'), inclina: mistura('inclina')
  };
}

/** Fumaça. */
const BAFORADA = 52;    // ms entre riscos — a caminhada agora dura 1 s
const VIDA = 620;       // ms de vida de cada um
const ATE = 0.9;        // fração da caminhada em que param de nascer

/** Sequência da revelação: [grupo, início em ms, duração]. */
const SEQUENCIA = [
  ['.marca__letras', 0, 520],
  ['.marca__descritivo', 140, 520],
  ['.marca__ramos', 280, 520]
];

const SVGNS = 'http://www.w3.org/2000/svg';
let token = 0;

function reduzido() {
  return window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const suave = (t) => 1 - (1 - t) ** 2.6;

/**
 * Curva do TRAJETO, mais branda que a da revelação. Com a de cima, a persona
 * vencia quase toda a distância nos primeiros 300 ms do segundo e passava o
 * resto parada: virava um pulo, e o ciclo de passos não dava tempo de ser
 * lido. Esta distribui a travessia pelo segundo inteiro e ainda desacelera
 * na chegada.
 */
const trajeto = (t) => 1 - (1 - t) ** 1.8;
const recorte = (t) => Math.min(1, Math.max(0, t));

/**
 * Fração em que os rastros DESENHADOS começam a aparecer, dentro da
 * caminhada. Eles entram antes de a fumaça em movimento parar de nascer: a
 * sobreposição é o que faz a fumaça que anda PARECER assentar nos riscos do
 * manual, em vez de um apagar e o outro acender.
 */
const RASTRO_ENTRA = 0.72;

/** Opacidade da sombra no começo da travessia; 1 é a força do manual. */
const SOMBRA_FRACA = 0.42;

/** Desfoque inicial da borda da sombra, em fração da altura da peça. */
const SOMBRA_PENA = 0.15;

/** Estado final: tudo no lugar, opacidade cheia, sem transform nem sobra. */
function assentar(svg) {
  svg.classList.remove('conjunto--intro');
  const chef = svg.querySelector('.marca__chef');
  if (chef) chef.removeAttribute('transform');
  const rastros = svg.querySelector('.marca__rastros');
  if (rastros) rastros.removeAttribute('opacity');
  const sombra = svg.querySelector('.corpo--sombra');
  if (sombra) {
    sombra.removeAttribute('transform');
    sombra.removeAttribute('opacity');
    sombra.removeAttribute('filter');
  }
  // As peças do rig voltam ao ângulo zero, que é exatamente a pose do
  // desenho original. Qualquer grau residual aqui deixa a marca torta para
  // sempre, e ninguém repara até ver o site parado ao lado do manual.
  for (const g of svg.querySelectorAll('.corpo')) g.removeAttribute('transform');
  for (const [sel] of SEQUENCIA) {
    const g = svg.querySelector(sel);
    if (g) { g.removeAttribute('opacity'); g.removeAttribute('transform'); }
  }
  const fumaca = svg.querySelector('.marca__fumaca');
  if (fumaca) fumaca.textContent = '';
}

/**
 * Distância, em unidades do manual, entre a posição final da persona e o
 * ponto em que a BORDA DIREITA dela encosta na borda esquerda da TELA.
 *
 * Tem de ser medido, não constante: a assinatura é centralizada e a sua
 * largura depende da janela, então o quanto falta até a borda da tela muda a
 * cada viewport. Com um valor fixo ela entrava pela borda da assinatura —
 * um salto visível no meio do herói em telas largas.
 */
function entradaAteATela(svg, chef) {
  const r = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal;
  if (!r.width || !vb.width) return -2000;
  const porUnidade = r.width / vb.width;            // px por unidade
  const direita = +chef.dataset.dir;                // borda direita, em unidades
  return -(r.left / porUnidade + (direita - vb.x));
}

export function rodar(hospede) {
  const svg = hospede && hospede.querySelector('svg.conjunto');
  if (!svg) return;

  // Invalida uma intro anterior: trocar de versão no meio de uma deixaria
  // dois laços escrevendo no mesmo SVG, um deles em nós já descartados.
  const meu = ++token;

  if (reduzido()) { assentar(svg); return; }

  const chef = svg.querySelector('.marca__chef');
  const fumaca = svg.querySelector('.marca__fumaca');
  if (!chef) { assentar(svg); return; }

  const px = +chef.dataset.pivoX;
  const py = +chef.dataset.pivoY;
  const entrada = entradaAteATela(svg, chef);

  // Rastros DESENHADOS: ficam fora enquanto ela corre. Colados no bitmap
  // eles viajavam com ela, parados, e a fumaça em movimento competia com uma
  // fumaça que não se movia.
  const rastros = svg.querySelector('.marca__rastros');
  if (rastros) rastros.setAttribute('opacity', '0');

  // Sombra: acompanha o passo. Encolhe e clareia quando o corpo sobe.
  const sombra = svg.querySelector('.corpo--sombra');
  // O desfoque que amacia a sombra durante a travessia. Vive no filtro, não
  // no arquivo: o herói parado tem de mostrar a sombra do manual.
  const filtroSombra = svg.querySelector('filter[id^="sombra-"]');
  const desfoque = filtroSombra && filtroSombra.querySelector('feGaussianBlur');
  const penaMax = sombra ? +sombra.getAttribute('height') * SOMBRA_PENA : 0;
  if (sombra && desfoque) sombra.setAttribute('filter', `url(#${filtroSombra.id})`);
  const sCentro = sombra ? {
    x: +sombra.getAttribute('x') + +sombra.getAttribute('width') / 2,
    y: +sombra.getAttribute('y') + +sombra.getAttribute('height') / 2
  } : null;

  // Persona articulada? Então a caminhada vira ciclo de corrida de verdade.
  const rig = chef.dataset.rig === 'true' ? {
    tras: svg.querySelector('.corpo--perna-tras'),
    frente: svg.querySelector('.corpo--perna-frente'),
    tronco: svg.querySelector('.corpo--tronco')
  } : null;

  // A persona precisa ser desenhada FORA da caixa da assinatura durante o
  // trajeto. Só enquanto a intro roda: em repouso o SVG volta a recortar, e
  // nada da marca pode vazar do próprio quadro.
  svg.classList.add('conjunto--intro');

  chef.setAttribute('transform', `translate(${entrada.toFixed(1)} 0)`);
  for (const [sel] of SEQUENCIA) {
    const g = svg.querySelector(sel);
    if (g) g.setAttribute('opacity', '0');
  }
  if (fumaca) fumaca.textContent = '';

  const riscos = [];
  let proxima = 0;
  const inicio = performance.now();

  function quadro(agora) {
    if (meu !== token || !svg.isConnected) return;
    // Piso em zero. O carimbo que o rAF entrega é o do INÍCIO DO QUADRO, e
    // esse instante pode ser anterior ao `performance.now()` lido em
    // `rodar()` — compartilham origem, não momento. Com alguns
    // milissegundos negativos, `Math.floor(t / POSE) % 4` dava −1 e a pose
    // vinha indefinida logo no primeiro quadro.
    const t = Math.max(0, agora - inicio);

    /* ---- caminhada ---- */
    if (t < CAMINHADA) {
      const p = recorte(t / CAMINHADA);
      const x = entrada * (1 - trajeto(p));

      let alto = 0;
      if (rig) {
        // Com o boneco articulado o balanço do conjunto sai de cena: quem
        // anda são as pernas. O grupo inteiro só translada.
        const q = passo(t, p);
        chef.setAttribute('transform', `translate(${x.toFixed(1)} 0)`);
        girar(rig.tras, 'perna-tras', q.tras, q.sobe);
        girar(rig.frente, 'perna-frente', q.frente, q.sobe);
        girar(rig.tronco, 'tronco', q.inclina, q.sobe);
        alto = Math.min(1, Math.abs(q.sobe) / 24);
      } else {
        const pose = p < 0.88 ? POSES[Math.floor(t / POSE) % POSES.length] : POSES[0];
        chef.setAttribute('transform',
          `translate(${x.toFixed(1)} ${pose.sobe}) rotate(${pose.grau} ${px} ${py})`);
        alto = Math.min(1, Math.abs(pose.sobe) / 24);
      }

      if (sombra && sCentro) {
        // Encolhe mais na altura que na largura: é a sombra de quem sai do
        // chão, não um carimbo diminuindo.
        const sx = 1 - 0.10 * alto;
        const sy = 1 - 0.20 * alto;
        sombra.setAttribute('transform',
          `translate(${sCentro.x.toFixed(1)} ${sCentro.y.toFixed(1)}) `
          + `scale(${sx.toFixed(3)} ${sy.toFixed(3)}) `
          + `translate(${(-sCentro.x).toFixed(1)} ${(-sCentro.y).toFixed(1)})`);
        // Discreta na travessia e cheia só na chegada. A sombra do desenho é
        // forte — é uma mancha preta larga — e a plena potência desde o
        // primeiro quadro ela pesava mais que a própria persona enquanto as
        // duas atravessavam a tela. Aqui ela entra apagada, acompanha o
        // passo e sobe até o valor do manual junto com a parada, terminando
        // exatamente na posição e na força da imagem estática.
        const cheia = SOMBRA_FRACA + (1 - SOMBRA_FRACA) * suave(p);
        sombra.setAttribute('opacity', (cheia * (1 - 0.26 * alto)).toFixed(3));
        // A borda dissolvida fecha junto com a opacidade: as duas chegam ao
        // valor do manual no mesmo instante, e a sombra final é a original.
        if (desfoque) desfoque.setAttribute('stdDeviation',
          (penaMax * (1 - suave(p))).toFixed(2));
      }

      if (rastros) {
        const r = recorte((p - RASTRO_ENTRA) / (1 - RASTRO_ENTRA));
        rastros.setAttribute('opacity', suave(r).toFixed(3));
      }

      if (fumaca && p < ATE && t >= proxima) {
        proxima = t + BAFORADA;
        riscos.push(nascer(fumaca, px + x, py, t));
      }
    } else if (t - CAMINHADA < 80) {
      chef.removeAttribute('transform');
      if (rastros) rastros.removeAttribute('opacity');
      if (sombra) {
        sombra.removeAttribute('transform');
        sombra.removeAttribute('opacity');
        sombra.removeAttribute('filter');
      }
      if (rig) for (const g of [rig.tras, rig.frente, rig.tronco]) {
        if (g) g.removeAttribute('transform');
      }
    }

    // O recorte do SVG volta só quando a ÚLTIMA baforada morre, não quando a
    // persona chega.
    //
    // Era aqui que nascia o risco reto no fim da intro, à esquerda: as
    // baforadas vivem 620 ms e nascem até os 900 ms, ou seja, meio segundo
    // depois de ela parar. Devolvendo o recorte na chegada, todas as que
    // ainda estavam no ar eram cortadas de uma vez, na vertical, exatamente
    // na borda da caixa da assinatura. Não era a borda do sprite: era a
    // moldura da animação aparecendo.
    if (t >= CAMINHADA && riscos.length === 0) svg.classList.remove('conjunto--intro');

    /* ---- fumaça: anda, estica e some ---- */
    for (let i = riscos.length - 1; i >= 0; i--) {
      const q = riscos[i];
      const v = (t - q.nasceu) / VIDA;
      if (v >= 1) { q.el.remove(); riscos.splice(i, 1); continue; }
      // Variação de estrutura e dimensão: o risco se ALONGA mais do que
      // engorda enquanto fica para trás, que é como um rastro se desfaz.
      // Crescer proporcional faria uma cópia inflando, não fumaça.
      const larg = q.larg * (0.72 + 1.05 * v);
      const alt = q.alt * (0.86 + 0.34 * v);
      q.el.setAttribute('width', larg.toFixed(1));
      q.el.setAttribute('height', alt.toFixed(1));
      q.el.setAttribute('x', (q.x - 300 * v - larg / 2).toFixed(1));
      q.el.setAttribute('y', (q.y - 130 * v - alt / 2).toFixed(1));
      // Acende, segura e apaga — e o apagar agora é CÚBICO, não linear. O
      // fim do rastro é o que o olho acompanha: uma queda reta deixava a
      // baforada ainda visível quando desaparecia, e o corte lia como traço.
      // Elevada ao cubo, ela some muito antes de acabar.
      const a = v < 0.14 ? v / 0.14
        : v < 0.52 ? 1
        : (1 - (v - 0.52) / 0.48) ** 3;
      q.el.setAttribute('opacity', (a * q.forca).toFixed(3));
    }

    /* ---- revelação do resto da marca ---- */
    const r = t - CAMINHADA;
    if (r >= 0) {
      for (const [sel, atraso, dur] of SEQUENCIA) {
        const g = svg.querySelector(sel);
        if (!g) continue;
        const p = recorte((r - atraso) / dur);
        g.setAttribute('opacity', suave(p).toFixed(3));
        // Sobe um pouco ao aparecer: sem isso é um fade chapado e a marca
        // não chega, só acende.
        if (p >= 1) g.removeAttribute('transform');
        else g.setAttribute('transform', `translate(0 ${((1 - suave(p)) * 46).toFixed(1)})`);
      }
    }

    if (t < CAMINHADA + REVELACAO) requestAnimationFrame(quadro);
    else assentar(svg);
  }

  requestAnimationFrame(quadro);

  // Rede de segurança: com a aba em segundo plano o rAF não corre, e a marca
  // ficaria invisível até a pessoa voltar. O relógio continua, então o estado
  // final é garantido por tempo, não por quadro.
  setTimeout(() => { if (meu === token && svg.isConnected) assentar(svg); },
    CAMINHADA + REVELACAO + 150);
}

/** Gira uma peça em torno da sua junta e aplica o balanço do corpo. */
function girar(g, nome, grau, sobe) {
  if (!g) return;
  if (grau == null) { g.removeAttribute('transform'); return; }
  const j = JUNTAS[nome];
  g.setAttribute('transform',
    `translate(0 ${sobe}) rotate(${grau} ${j.x.toFixed(1)} ${j.y.toFixed(1)})`);
}

/**
 * Um risco atrás da persona.
 *
 * É O PRÓPRIO DESENHO DELA: um dos quatro rastros recortados do bitmap da
 * logomarca, reusado em movimento. A primeira versão desenhava lentilhas
 * brancas com contorno preto tentando imitar o estilo — e não imitava: os
 * rastros dela são longos, macios, com um lobo grosso que afina até a ponta,
 * e não têm contorno nenhum.
 */
function nascer(grupo, pe, chao, t) {
  const k = Math.floor(Math.random() * RISCOS.length);
  const el = document.createElementNS(SVGNS, 'image');
  el.setAttributeNS(null, 'href', RISCOS[k]);
  el.setAttribute('preserveAspectRatio', 'none');
  el.setAttribute('opacity', '0');
  grupo.append(el);

  // Nasce em qualquer altura entre o calcanhar e o peito, nunca sempre na
  // mesma: uma fileira de riscos à mesma altura lê como pauta de caderno.
  // Metade são espelhados, para os quatro recortes não ficarem reconhecíveis.
  // Cada recorte tem o seu próprio tamanho no desenho; a escala só varia em
  // torno dele. Usar uma largura única para os quatro inflava o menor.
  const escala = (0.78 + Math.random() * 0.6) * CHEF_ESCALA;
  return {
    el,
    x: pe - 150 - Math.random() * 220,
    y: chao - 150 - Math.random() * 1000,
    larg: RISCO_PX[k][0] * escala,
    alt: RISCO_PX[k][1] * escala,
    // Teto de 0,75, não de 1: a baforada é vapor, e opaca ela competia com o
    // desenho da persona em vez de acompanhá-lo.
    forca: 0.56 + Math.random() * 0.19,
    nasceu: t
  };
}
