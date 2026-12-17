/**
 * Tarja de consentimento de cookies.
 *
 * O que a tarja governa é uma coisa só: se o Google Analytics carrega. Nada
 * mais no site depende dela — carrinho, cadastro e cache de CEP usam
 * `localStorage` para a página funcionar, não para medir ninguém, e por isso
 * continuam valendo sem pergunta.
 *
 * A postura escolhida é a estrita: enquanto não houver aceite, o gtag não é
 * nem baixado. Existe o Consent Mode, que carrega a tag e manda sinais sem
 * cookie, mas ele serve para quem quer dado modelado mesmo sem permissão —
 * complexidade que um catálogo de salgados não paga.
 *
 * Duas regras da ANPD moldaram o desenho e não são negociáveis:
 *
 *   1. Recusar tem que ser tão fácil quanto aceitar. Os dois botões têm o
 *      mesmo peso visual e o mesmo tamanho de alvo. Tarja com "Aceitar"
 *      berrante e "recusar" em link cinza é justamente o padrão escuro que
 *      a autoridade cita como irregular.
 *   2. A escolha tem que ser reversível. Daí o link no rodapé, que reabre
 *      a tarja a qualquer momento.
 *
 * A decisão vive só no aparelho de quem respondeu. Não há servidor para
 * guardar registro de consentimento — o que também significa que, se a
 * pessoa limpar o navegador, a pergunta volta. É o comportamento correto:
 * sem prova do aceite, não se presume aceite.
 */
const CHAVE = 'espoleta:consentimento:v1';

let aoDecidir = null;

export function ler() {
  try {
    const v = localStorage.getItem(CHAVE);
    return v === 'aceito' || v === 'recusado' ? v : null;
  } catch {
    // Aba anônima com storage bloqueado: sem como guardar a resposta,
    // perguntar de novo a cada visita seria incômodo e inútil. Trata como
    // recusa — é o lado seguro.
    return 'recusado';
  }
}

function gravar(valor) {
  try {
    localStorage.setItem(CHAVE, valor);
  } catch { /* sem storage, a decisão vale só para esta visita */ }
}

/**
 * Publica a altura da tarja numa variável CSS.
 *
 * A barra do pedido e o botão flutuante são `fixed` no pé da tela, na mesma
 * faixa que a tarja ocupa. Sem esta medida a tarja cobria os dois, e quem
 * acabara de pôr o primeiro item no carrinho não conseguia abrir o pedido
 * sem responder antes — com o agravante de que o toque mirado na barra
 * acertava um dos botões de resposta.
 *
 * É medido em tempo real porque a altura muda: o texto quebra em telas
 * estreitas e os botões passam a ocupar uma linha própria.
 */
function medir(tarja) {
  const aplicar = () => document.documentElement.style.setProperty(
    '--tarja-altura', Math.ceil(tarja.getBoundingClientRect().height) + 'px');
  aplicar();
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(aplicar);
    ro.observe(tarja);
    return () => { ro.disconnect(); };
  }
  window.addEventListener('resize', aplicar);
  return () => window.removeEventListener('resize', aplicar);
}

function fechar(tarja) {
  if (tarja.__parar) tarja.__parar();
  document.documentElement.style.setProperty('--tarja-altura', '0px');
  tarja.classList.remove('tarja--visivel');
  // Espera a transição antes de tirar do DOM, senão a tarja some com um
  // corte seco no meio da animação.
  setTimeout(() => tarja.remove(), 260);
}

function montar() {
  const tarja = document.createElement('aside');
  tarja.className = 'tarja';
  tarja.id = 'tarja-cookies';
  // `role=dialog` seria errado: não é modal, não prende o foco e a pessoa
  // pode navegar o site inteiro sem responder.
  tarja.setAttribute('role', 'region');
  tarja.setAttribute('aria-label', 'Aviso de cookies');
  tarja.innerHTML = `
    <p class="tarja__texto">
      Usamos cookies do Google Analytics para saber quantas pessoas visitam
      o site e o que elas procuram. Sem anúncios e sem venda de dados.
    </p>
    <div class="tarja__acoes">
      <button type="button" class="tarja__botao" data-resposta="recusado">Recusar</button>
      <button type="button" class="tarja__botao" data-resposta="aceito">Aceitar</button>
    </div>`;

  tarja.addEventListener('click', (e) => {
    const botao = e.target.closest('[data-resposta]');
    if (!botao) return;
    const resposta = botao.dataset.resposta;
    gravar(resposta);
    fechar(tarja);
    if (resposta === 'aceito' && typeof aoDecidir === 'function') aoDecidir();
  });

  document.body.appendChild(tarja);
  // Dois quadros antes de animar: no mesmo quadro em que o elemento entra
  // no DOM o navegador não tem estado anterior para interpolar, e a
  // transição simplesmente não acontece.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    tarja.classList.add('tarja--visivel');
    tarja.__parar = medir(tarja);
  }));
  return tarja;
}

/** Mostra a tarja se ainda não houver resposta. */
export function perguntar(aoAceitar) {
  aoDecidir = aoAceitar;
  if (ler() !== null) return;
  if (document.getElementById('tarja-cookies')) return;
  montar();
}

/** Reabre a pergunta — usado pelo link do rodapé. */
export function reabrir() {
  if (document.getElementById('tarja-cookies')) return;
  try {
    localStorage.removeItem(CHAVE);
  } catch { /* nada a limpar */ }
  montar();
}
