/**
 * Ancora a faixa de cenário do herói na linha dos PÉS DA PERSONA.
 *
 * A fotografia da mesa montada entra atrás do herói como se a persona
 * estivesse chegando ao salão para entregar. Para isso, a faixa precisa
 * terminar embaixo dela — e esse ponto não é uma fração fixa do herói:
 * medido, o pé dela cai entre 55% e 79% da altura conforme a tela, porque a
 * assinatura é centrada verticalmente num flex que também carrega a chamada,
 * o status e o botão de versão. Nenhum valor em CSS acerta os dois extremos.
 *
 * Aqui a posição é LIDA e escrita em `--cena-fim`, que o CSS consome como
 * altura das camadas da faixa.
 *
 * O teto de 2/3 do herói é do pedido, e vale: quando o pé passa dele (telas
 * largas e baixas), a faixa fecha antes e o esmaecimento acontece atrás das
 * pernas dela, o que continua lendo como chão.
 *
 * Não roda quando o cenário não está no arquivo: a regra só existe na
 * variante --nova, e sem ela `--cena-fim` não é consumido por ninguém.
 *
 * ── Histórico ───────────────────────────────────────────────────────────
 * Este módulo foi REMOVIDO na v39, quando a faixa passou a 80% fixos, e
 * restaurado na v43 a pedido: a altura fixa é mais simples, mas não é a
 * mesma coisa — 80% de um herói de 760px no celular termina 185px abaixo do
 * pé da persona, e ali o esmaecimento deixa de ler como chão. A medição
 * custa um `ResizeObserver` e um quadro; o enquadramento que ela compra não
 * sai de nenhuma conta em CSS.
 */
const TETO = 2 / 3;

let alvo = null;
let agendado = false;

function medir() {
  agendado = false;
  if (!alvo) return;
  const svg = alvo.querySelector('#assinatura svg');
  if (!svg) return;
  const topo = alvo.getBoundingClientRect();
  const marca = svg.getBoundingClientRect();
  if (!topo.height) return;
  const pe = (marca.bottom - topo.top) / topo.height;
  const fim = Math.max(0.25, Math.min(TETO, pe));
  alvo.style.setProperty('--cena-fim', `${(fim * 100).toFixed(2)}%`);
}

/** Uma medição por quadro, no máximo: o observer dispara em rajada. */
function agendar() {
  if (agendado) return;
  agendado = true;
  requestAnimationFrame(medir);
}

export function inicializar(topo) {
  alvo = topo;
  if (!alvo) return;
  // A regra do cenário só existe na variante --nova. Sem ela não há o que
  // ancorar, e medir a cada resize seria trabalho para ninguém.
  const temCenario = getComputedStyle(alvo)
    .getPropertyValue('--cena-fim').trim() !== '';
  if (!temCenario) return;

  agendar();
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(agendar).observe(alvo);
  } else {
    window.addEventListener('resize', agendar);
  }
  // A assinatura é remontada a cada troca de versão, e a altura dela muda
  // com a presença dos ramos de trigo.
  document.addEventListener('espoleta:tema', agendar);
  // A fonte do descritivo altera a caixa depois de carregada.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(agendar, () => {});
  }
}

/** Chamado depois de `aplicarMarca()`: o SVG anterior já não existe. */
export function remedir() {
  agendar();
}
