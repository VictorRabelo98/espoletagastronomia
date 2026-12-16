/**
 * BASE DE CEPs — arquivo de dados, não de lógica.
 *
 * Serve para identificar a localidade SEM CONSULTAR NINGUÉM: resposta
 * instantânea enquanto a pessoa digita, e funciona com o serviço de CEP
 * fora do ar ou o aparelho sem rede. A consulta ao ViaCEP continua, mas
 * como confirmação e para trazer o nome da rua — não como única fonte.
 *
 * São DUAS tabelas, e elas têm graus de certeza bem diferentes.
 *
 * ── 1. MUNICÍPIOS: faixa de CEP por cidade ──────────────────────────────
 * É a divisão dos Correios por município, e é o dado mais importante da
 * entrega inteira: tudo que não é Brasília/DF vai para "a consultar", sem
 * exceção. Resolve sozinha a armadilha do entorno — Novo Gama, Valparaíso,
 * Cidade Ocidental e Águas Lindas ficam a 40 km ou mais e têm nomes que
 * casariam com bairros do DF.
 *
 * ── 2. REGIÕES: faixa de CEP por região administrativa ──────────────────
 * **COMEÇA VAZIA, E ISSO É DE PROPÓSITO.**
 *
 * Esta é a tabela que diz "71070 é Guará, logo R$ 35,00". Preenchê-la de
 * memória seria publicar frete errado — o mesmo erro que a tabela de
 * distância foi refeita para não cometer, e que já apareceu neste projeto
 * uma vez. As faixas do DF não são contíguas por região administrativa:
 * o Plano Piloto, o Lago Sul e o Guará se intercalam dentro do 70 e do 71.
 *
 * Para preencher, rode uma vez, numa máquina com internet:
 *
 *     python3 ferramentas-ceps.py
 *
 * Ele consulta um serviço de CEP de verdade, deriva as faixas de cada
 * localidade e reescreve este arquivo. Enquanto estiver vazia, o site
 * funciona igual: cai na consulta ao ViaCEP, como na v46.
 *
 * ── 3. O que o navegador aprende sozinho ────────────────────────────────
 * Toda resposta do ViaCEP vira uma entrada guardada no navegador de quem
 * pediu (ver `cep.js`). Na segunda vez que aquele CEP aparecer, a resposta
 * é imediata e offline. É cache de dado conferido, não palpite: a origem
 * é o serviço oficial.
 */

/** Faixas por município, em prefixo de 5 dígitos, inclusivas nas duas pontas. */
export const MUNICIPIOS = [
  { de: 70000, ate: 72799, cidade: 'Brasília', uf: 'DF' },
  { de: 73000, ate: 73699, cidade: 'Brasília', uf: 'DF' },
  // Entorno de Goiás: Luziânia, Valparaíso, Novo Gama, Cidade Ocidental,
  // Águas Lindas, Santo Antônio do Descoberto.
  { de: 72800, ate: 72999, cidade: 'Entorno', uf: 'GO' },
  // Planaltina de Goiás, Formosa e vizinhança.
  { de: 73700, ate: 73999, cidade: 'Entorno', uf: 'GO' }
];

/**
 * Faixas por região administrativa → id de localidade do `config.js`.
 * Gerado por `ferramentas-ceps.py`. Ver o cabeçalho deste arquivo.
 */
export const REGIOES = [];

/** Data da geração das faixas de região, ou null enquanto não houver. */
export const GERADO_EM = null;

function prefixo(digitos) {
  return Number(String(digitos).slice(0, 5));
}

/** O município de um CEP de 8 dígitos, ou null fora de todas as faixas. */
export function municipioDe(digitos) {
  const p = prefixo(digitos);
  return MUNICIPIOS.find((m) => p >= m.de && p <= m.ate) || null;
}

/** A localidade de um CEP, pela tabela de regiões, ou null se não souber. */
export function regiaoDe(digitos) {
  const p = prefixo(digitos);
  const faixa = REGIOES.find((r) => p >= r.de && p <= r.ate);
  return faixa ? faixa.localidade : null;
}
