/**
 * Distância até a loja, e a faixa de taxa que sai dela.
 *
 * Antes a faixa de cada localidade era ESCRITA À MÃO numa tabela. Funciona,
 * mas é uma opinião: quem escreve decide que o Guará é "até 25 km" e nada no
 * código discorda. Aqui a faixa é CONSEQUÊNCIA — cada localidade tem um
 * ponto no mapa, a distância até a loja é calculada, e a faixa cai da
 * distância. Para mudar uma classificação, corrige-se a coordenada; não há
 * como a tabela e a régua discordarem.
 *
 * ── O que este cálculo NÃO é ────────────────────────────────────────────
 * É distância em LINHA RETA entre dois pontos, multiplicada por um fator de
 * via. Não é rota: não conhece o Eixão, não sabe que o Lago Sul e o Lago
 * Norte são vizinhos de mapa e distantes de carro por causa da ponte.
 *
 * O fator de 1,3 é a razão típica entre percurso de rua e linha reta em
 * malha radial, que é o caso de Brasília. Em 10 km de linha reta dá 13 km de
 * rua — erra para mais, que é o lado certo de errar: cobrar de menos sai do
 * bolso da loja, cobrar de mais a loja desconta na conversa.
 *
 * Nenhuma rede é consultada. Um serviço de geocodificação daria a porta
 * exata, mas traz chave, limite de uso, latência e um site que para de
 * funcionar quando o serviço de terceiro sai do ar — em troca de precisão
 * que faixas de 5, 10 e 25 km não aproveitam.
 */

/**
 * Ponto de retirada: CLN 109 Bloco C, Asa Norte.
 *
 * ┌─ CONFERIR ─────────────────────────────────────────────────────────┐
 * │ Coordenada aproximada. Para acertar: abra o Google Maps no ponto   │
 * │ exato da loja, toque e segure, e copie os dois números que         │
 * │ aparecem. É o único lugar do código que precisa mudar — todas as   │
 * │ distâncias saem daqui.                                             │
 * └────────────────────────────────────────────────────────────────────┘
 */
export const LOJA = { lat: -15.7690, lon: -47.8860 };

/** Razão entre percurso de rua e linha reta. */
export const FATOR_VIA = 1.3;

const RAIO_TERRA_KM = 6371;
const rad = (g) => (g * Math.PI) / 180;

/** Haversine: distância em linha reta sobre a esfera, em quilômetros. */
export function emLinhaReta(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * RAIO_TERRA_KM * Math.asin(Math.sqrt(s));
}

/** Distância estimada de rua até a loja, em quilômetros. */
export function ateALoja(ponto) {
  if (!ponto || typeof ponto.lat !== 'number' || typeof ponto.lon !== 'number') {
    return null;
  }
  return emLinhaReta(LOJA, ponto) * FATOR_VIA;
}

/** Um número legível: 2,4 km abaixo de 10; 14 km acima. */
export function formatarKm(km) {
  if (km === null) return '';
  return km < 10
    ? `${km.toFixed(1).replace('.', ',')} km`
    : `${Math.round(km)} km`;
}

/**
 * A faixa de `ENTREGAS` que cobre esta distância. As faixas chegam de fora
 * para este módulo não conhecer a tabela de preços — ele sabe de geometria,
 * não de quanto a loja cobra.
 */
export function faixaPara(km, faixas) {
  if (km === null) return faixas.find((f) => f.taxa === null) || faixas[faixas.length - 1];
  return faixas.find((f) => typeof f.ate === 'number' && km <= f.ate)
    || faixas.find((f) => f.taxa === null)
    || faixas[faixas.length - 1];
}

/**
 * Posição do aparelho, se a pessoa permitir. Promessa que nunca rejeita:
 * devolve null quando não dá — sem permissão, sem suporte, sem sinal. O
 * chamador trata um caso só, e o formulário nunca trava esperando o GPS.
 */
export function ondeEstou({ tempoLimite = 10000 } = {}) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) { resolve({ erro: 'indisponivel' }); return; }
    let respondeu = false;
    const terminar = (v) => { if (!respondeu) { respondeu = true; resolve(v); } };
    // Rede de segurança própria: `timeout` do navegador não dispara em
    // alguns aparelhos quando a permissão fica pendente na tela.
    setTimeout(() => terminar({ erro: 'tempo' }), tempoLimite + 1000);
    navigator.geolocation.getCurrentPosition(
      (pos) => terminar({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      // O MOTIVO importa, e não só o fracasso: "negado" pede uma frase que
      // diga como liberar; "sem sinal" pede outra, que mande tentar de novo.
      // Uma mensagem só para os dois casos manda a pessoa mexer na
      // permissão que ela já tinha dado.
      (e) => terminar({ erro: e && e.code === 1 ? 'negado' : 'indisponivel' }),
      { enableHighAccuracy: false, timeout: tempoLimite, maximumAge: 300000 }
    );
  });
}
