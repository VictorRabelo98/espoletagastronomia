import * as tema from './tema.js';
/**
 * Controles de navegação da interface: carrossel de categorias, botão
 * flutuante de tema e botão de voltar ao topo.
 */



/* ---------- ícones ---------- */

const LAMPADA_ACESA =
  '<circle cx="12" cy="12" r="3.6" fill="currentColor"/>' +
  '<path d="M12 2.5v2.4M12 19.1v2.4M4.6 12H2.2M21.8 12h-2.4' +
  'M6.76 6.76 5.07 5.07M18.93 18.93l-1.69-1.69' +
  'M6.76 17.24l-1.69 1.69M18.93 5.07l-1.69 1.69"/>';

const LAMPADA_APAGADA =
  '<path d="M20.5 14.3A8.6 8.6 0 0 1 9.7 3.5a8.6 8.6 0 1 0 10.8 10.8Z" fill="currentColor"/>';

const SETA_ESQ = '<path d="M14.5 5 7.5 12l7 7"/>';
const SETA_DIR = '<path d="M9.5 5l7 7-7 7"/>';
const SETA_TOPO = '<path d="M12 19.5V5M5.5 11.5 12 5l6.5 6.5"/>';

function svg(conteudo, extra = '') {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
    focusable="false"${extra}>${conteudo}</svg>`;
}

/* ---------- carrossel de categorias ---------- */

/**
 * Dá setas à régua de categorias quando ela transborda. Sem isso, as
 * categorias do fim só aparecem para quem descobre que a régua rola.
 */
export function carrossel(trilho, botaoEsq, botaoDir) {
  if (!trilho || !botaoEsq || !botaoDir) return;

  botaoEsq.innerHTML = svg(SETA_ESQ);
  botaoDir.innerHTML = svg(SETA_DIR);

  const passo = () => Math.max(trilho.clientWidth * 0.7, 160);
  const rolar = (sinal) =>
    trilho.scrollBy({ left: sinal * passo(), behavior: 'smooth' });

  botaoEsq.addEventListener('click', () => rolar(-1));
  botaoDir.addEventListener('click', () => rolar(1));

  function sincronizar() {
    // 2px de folga: o scroll fracionário nunca bate exatamente no limite.
    const limite = trilho.scrollWidth - trilho.clientWidth - 2;
    const transborda = limite > 0;
    botaoEsq.hidden = !transborda;
    botaoDir.hidden = !transborda;
    if (!transborda) return;
    botaoEsq.disabled = trilho.scrollLeft <= 2;
    botaoDir.disabled = trilho.scrollLeft >= limite;
  }

  trilho.addEventListener('scroll', sincronizar, { passive: true });
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(sincronizar).observe(trilho);
  } else {
    window.addEventListener('resize', sincronizar);
  }
  sincronizar();

  // Devolvido porque o ResizeObserver não cobre troca de conteúdo: ao mudar
  // de versão os chips são outros e podem transbordar, mas a caixa do trilho
  // não muda de tamanho, então nada dispara e a seta fica desatualizada.
  return sincronizar;
}

/* ---------- tema flutuante ---------- */

/**
 * Botão de tema que acompanha a rolagem. Só aparece depois do herói,
 * porque lá em cima o botão do cabeçalho já resolve.
 * Ícone: lâmpada acesa no tema claro, apagada no escuro.
 */
export function temaFlutuante(botao, gatilho) {
  if (!botao) return;

  function pintar() {
    const escuro = tema.atual() === 'dark';
    botao.innerHTML = svg(escuro ? LAMPADA_APAGADA : LAMPADA_ACESA);
    botao.setAttribute('aria-pressed', String(escuro));
    botao.setAttribute(
      'aria-label',
      escuro ? 'Tema escuro ativo. Mudar para o tema claro'
             : 'Tema claro ativo. Mudar para o tema escuro'
    );
    botao.title = escuro ? 'Mudar para o tema claro' : 'Mudar para o tema escuro';
  }

  botao.addEventListener('click', () => {
    tema.aplicar(tema.atual() === 'dark' ? 'light' : 'dark');
    pintar();
  });

  document.addEventListener('espoleta:tema', pintar);
  pintar();

  if (gatilho && typeof IntersectionObserver === 'function') {
    // Enquanto o herói estiver visível, o botão fica recolhido.
    new IntersectionObserver(
      ([e]) => botao.classList.toggle('flutuante--visivel', !e.isIntersecting),
      { threshold: 0, rootMargin: '-45% 0px 0px 0px' }
    ).observe(gatilho);
  } else {
    botao.classList.add('flutuante--visivel');
  }
}

/* ---------- voltar ao topo ---------- */

export function voltarAoTopo(botao, gatilho) {
  if (!botao) return;

  botao.innerHTML = svg(SETA_TOPO) + '<span class="sr-only">Voltar ao topo</span>';
  botao.setAttribute('aria-label', 'Voltar ao topo da página');
  botao.title = 'Voltar ao topo';

  botao.addEventListener('click', () => {
    const suave = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: suave ? 'smooth' : 'auto' });
    // Devolve o foco ao início para quem navega por teclado.
    const alvo = document.querySelector('.pular');
    if (alvo) alvo.focus({ preventScroll: true });
  });

  if (gatilho && typeof IntersectionObserver === 'function') {
    new IntersectionObserver(
      ([e]) => botao.classList.toggle('subir--visivel', !e.isIntersecting),
      { threshold: 0, rootMargin: '-45% 0px 0px 0px' }
    ).observe(gatilho);
  } else {
    botao.classList.add('subir--visivel');
  }
}


/**
 * Deixa o resto da página inerte enquanto um painel modal está aberto.
 *
 * `aria-modal` e o véu resolvem para quem enxerga e para o leitor de tela,
 * mas não para o teclado: o conteúdo atrás continua na ordem de tabulação.
 * Medido antes da correção: com o painel do pedido aberto, 30 de 40 Tabs
 * levavam o foco para o catálogo escondido atrás do véu, onde a pessoa
 * digita sem ver onde está.
 *
 * `inert` tira da ordem de foco e dos cliques de uma vez. Onde o navegador
 * não suportar, o atributo é ignorado e nada piora.
 *
 * O véu e a tarja de cookies ficam de fora: o véu precisa receber o clique
 * que fecha o painel, e a tarja já se esconde sozinha sob `body.travado`.
 */
export function isolarFundo(painelAtivo) {
  for (const no of document.body.children) {
    if (no === painelAtivo || no.id === 'fundo' || no.classList.contains('tarja')) continue;
    if (no.hasAttribute('inert')) continue;
    no.setAttribute('inert', '');
    no.dataset.inertPorPainel = '1';
  }
}

export function liberarFundo() {
  for (const no of document.querySelectorAll('[data-inert-por-painel]')) {
    no.removeAttribute('inert');
    delete no.dataset.inertPorPainel;
  }
}
