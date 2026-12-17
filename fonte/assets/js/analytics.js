/**
 * Google Analytics 4.
 *
 * Carrega o gtag.js sob demanda e expõe `evento()`. Tudo aqui é inerte
 * enquanto `MEDICAO` estiver vazio, então o site funciona igual sem conta
 * de Analytics nenhuma.
 *
 * Por que o script é injetado por JS, e não escrito no <head>
 * -----------------------------------------------------------
 * O mesmo código vira três coisas: a prévia de arquivo único que vai por
 * WhatsApp, o teste local, e o site publicado. Só o último deve mandar
 * dados. Com a tag fixa no HTML, as visitas de quem está revisando o
 * material entrariam no relatório da loja como se fossem clientes — e,
 * pior, cada prévia aberta por terceiros também. `permitido()` resolve
 * isso olhando de onde a página está sendo servida.
 */

// Measurement ID do GA4, no formato G-XXXXXXXXXX. Vazio = desligado.
// Sai do Analytics em: Admin > Streams de dados > (o stream do site).
const MEDICAO = 'G-HB132FVJDX';

// Domínios onde a medição vale. Qualquer outro lugar — file://, localhost,
// uma prévia aberta na máquina de alguém — fica de fora.
const DOMINIOS = [
  'espoletagastronomia.com.br',
  'victorrabelo98.github.io'
];

let ligado = false;

function permitido() {
  if (!MEDICAO) return false;
  if (!/^https?:$/.test(location.protocol)) return false;
  const h = location.hostname;
  return DOMINIOS.some((d) => h === d || h.endsWith('.' + d));
}

export function iniciar() {
  if (ligado || !permitido()) return;
  ligado = true;

  window.dataLayer = window.dataLayer || [];
  // Precisa ser `function` com `arguments`: o gtag repassa a lista crua, e
  // uma arrow function com rest quebra a serialização que o script espera.
  window.gtag = function gtag() { window.dataLayer.push(arguments); };

  const tag = document.createElement('script');
  tag.async = true;
  tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + MEDICAO;
  document.head.appendChild(tag);

  window.gtag('js', new Date());
  window.gtag('config', MEDICAO);
}

/**
 * Manda um evento. Nunca lança: bloqueador de anúncio, rede caída ou conta
 * não configurada não podem derrubar o fluxo do pedido.
 */
export function evento(nome, dados = {}) {
  if (!ligado || typeof window.gtag !== 'function') return;
  try {
    window.gtag('event', nome, dados);
  } catch (erro) {
    console.debug('analytics:', erro);
  }
}
