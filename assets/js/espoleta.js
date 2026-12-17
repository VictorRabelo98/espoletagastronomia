const M_distancia = (function () {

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
const LOJA = { lat: -15.7690, lon: -47.8860 };

/** Razão entre percurso de rua e linha reta. */
const FATOR_VIA = 1.3;

const RAIO_TERRA_KM = 6371;
const rad = (g) => (g * Math.PI) / 180;

/** Haversine: distância em linha reta sobre a esfera, em quilômetros. */
function emLinhaReta(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * RAIO_TERRA_KM * Math.asin(Math.sqrt(s));
}

/** Distância estimada de rua até a loja, em quilômetros. */
function ateALoja(ponto) {
  if (!ponto || typeof ponto.lat !== 'number' || typeof ponto.lon !== 'number') {
    return null;
  }
  return emLinhaReta(LOJA, ponto) * FATOR_VIA;
}

/** Um número legível: 2,4 km abaixo de 10; 14 km acima. */
function formatarKm(km) {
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
function faixaPara(km, faixas) {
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
function ondeEstou({ tempoLimite = 10000 } = {}) {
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

return { LOJA, FATOR_VIA, emLinhaReta, ateALoja, formatarKm, faixaPara, ondeEstou };
})();

const M_ceps_base = (function () {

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
const MUNICIPIOS = [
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
const REGIOES = [];

/** Data da geração das faixas de região, ou null enquanto não houver. */
const GERADO_EM = null;

function prefixo(digitos) {
  return Number(String(digitos).slice(0, 5));
}

/** O município de um CEP de 8 dígitos, ou null fora de todas as faixas. */
function municipioDe(digitos) {
  const p = prefixo(digitos);
  return MUNICIPIOS.find((m) => p >= m.de && p <= m.ate) || null;
}

/** A localidade de um CEP, pela tabela de regiões, ou null se não souber. */
function regiaoDe(digitos) {
  const p = prefixo(digitos);
  const faixa = REGIOES.find((r) => p >= r.de && p <= r.ate);
  return faixa ? faixa.localidade : null;
}

return { MUNICIPIOS, REGIOES, GERADO_EM, municipioDe, regiaoDe };
})();

const M_cep = (function () {
const { municipioDe, regiaoDe } = M_ceps_base;

/**
 * CEP: máscara, consulta e tradução para uma das localidades atendidas.
 *
 * O CEP é o jeito mais curto de responder "onde você está" — a pessoa sabe
 * o dela de cor, e ele carrega bairro e logradouro juntos. Escolher na
 * lista continua valendo; o CEP é atalho, nunca obrigação.
 *
 * ── A única chamada de rede do site ─────────────────────────────────────
 * Tudo mais aqui é estático e funciona offline. Esta consulta vai ao
 * ViaCEP, serviço público e gratuito, sem chave e sem cadastro. Vale
 * registrar o que isso custa:
 *
 *   · o CEP digitado sai do aparelho e chega a um terceiro;
 *   · se o ViaCEP estiver fora do ar, o atalho não funciona.
 *
 * Por isso a função NUNCA rejeita e NUNCA trava o formulário: devolve null
 * e a lista de localidades continua ali, do mesmo jeito. Um atalho que
 * falha tem de falhar em silêncio, não derrubar o pedido junto.
 *
 * ── Por que não uma tabela de faixas de CEP ─────────────────────────────
 * Daria para mapear prefixo de CEP em região sem rede nenhuma. Não foi
 * feito porque as faixas do DF não são contíguas por região administrativa
 * e errar uma faixa publica um frete errado — o mesmo erro que a tabela de
 * distância existe para não cometer. O nome do bairro vem do serviço, não
 * de memória de quem escreveu o código.
 */


const ENDERECO = 'https://viacep.com.br/ws';
const TEMPO_LIMITE = 6000;

/**
 * Cache do que o ViaCEP já respondeu, no navegador de quem perguntou.
 *
 * A base embutida cobre os municípios; as faixas de região podem estar
 * vazias. Toda resposta conferida vira uma entrada aqui, por prefixo de 5
 * dígitos — na segunda vez que um CEP daquela quadra aparecer, a resposta
 * é imediata e funciona offline. É cache de dado oficial, não palpite.
 *
 * Guarda prefixo, e não o CEP inteiro, porque é assim que o CEP funciona:
 * os três últimos dígitos distinguem o lado da rua, não o bairro.
 */
const CHAVE_CACHE = 'espoleta:ceps:v1';
const TETO_CACHE = 60;

function lerCache() {
  try {
    const bruto = localStorage.getItem(CHAVE_CACHE);
    const d = bruto ? JSON.parse(bruto) : null;
    return d && typeof d === 'object' ? d : {};
  } catch {
    return {};
  }
}

function gravarCache(digitos, dados) {
  try {
    const c = lerCache();
    const chaves = Object.keys(c);
    // Teto simples: passando do limite, esquece as mais antigas. Sem isso o
    // armazenamento cresce para sempre num aparelho que é da loja e atende
    // pedido de muita gente.
    if (chaves.length >= TETO_CACHE) {
      for (const k of chaves.slice(0, chaves.length - TETO_CACHE + 1)) delete c[k];
    }
    c[String(digitos).slice(0, 5)] = {
      bairro: dados.bairro || '',
      localidade: dados.localidade || '',
      uf: dados.uf || ''
    };
    localStorage.setItem(CHAVE_CACHE, JSON.stringify(c));
  } catch {
    /* storage indisponível: segue consultando a rede toda vez */
  }
}

function doCache(digitos) {
  const d = lerCache()[String(digitos).slice(0, 5)];
  return d ? { ...d, logradouro: '', doCache: true } : null;
}

function somenteDigitos(valor) {
  return String(valor || '').replace(/\D/g, '').slice(0, 8);
}

/** 00000-000, formatando enquanto se digita. */
function formatar(valor) {
  const d = somenteDigitos(valor);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

function completo(valor) {
  return somenteDigitos(valor).length === 8;
}

function normalizar(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Apelidos que o ViaCEP usa e que não casam por substring com o nome da
 * localidade. "Octogonal" não contém "Sudoeste"; "SCIA" não contém "SIA".
 */
const APELIDOS = {
  'octogonal': 'sudoeste',
  'setor sudoeste': 'sudoeste',
  'setor noroeste': 'noroeste',
  'scia': 'sia',
  'estrutural': 'sia',
  'setor de industrias e abastecimento': 'sia',
  'setor militar urbano': 'smu',
  'parkway': 'park-way',
  'setor habitacional jardim botanico': 'jardim-botanico',
  'zona civico administrativa': 'asa-norte',
  'setor de autarquias norte': 'asa-norte',
  'setor comercial sul': 'asa-sul',
  'setor bancario sul': 'asa-sul',
  'setor hoteleiro sul': 'asa-sul',
  'setor hoteleiro norte': 'asa-norte',
  // Os setores de Brasília quase nunca se chamam pelo nome da região
  // administrativa. "Setor de Habitações Individuais Sul" É o Lago Sul, e
  // sem esta linha ele caía em "outra" — o endereço mais caro do DF
  // mandado para a conversa em vez de receber o frete publicado.
  'setor de habitacoes individuais sul': 'lago-sul',
  'setor de habitacoes individuais norte': 'lago-norte',
  'setor de mansoes dom bosco': 'lago-sul',
  'setor de mansoes do lago norte': 'lago-norte',
  'setor de mansoes de sobradinho': 'sobradinho',
  'setor de clubes esportivos sul': 'asa-sul',
  'setor de clubes esportivos norte': 'asa-norte',
  'setor de grandes areas norte': 'asa-norte',
  'setor de grandes areas sul': 'asa-sul',
  'setor comercial norte': 'asa-norte',
  'setor bancario norte': 'asa-norte',
  'setor de oficinas norte': 'asa-norte',
  'setor de armazenagem e abastecimento norte': 'asa-norte',
  'setor de industrias graficas': 'sia',
  'setor habitacional arniqueira': 'aguas-claras'
};

/**
 * Traduz o que o ViaCEP devolveu numa das localidades atendidas.
 *
 * A primeira regra é a cidade, e ela resolve sozinha a armadilha do
 * entorno: "Novo Gama" é de Goiás e contém a palavra "gama", que casaria
 * com a localidade Gama do DF e publicaria um frete de 44 km como se fosse
 * de 44 km — mas a 20 km a mais. Fora de Brasília, cai em "outra" sem nem
 * olhar o bairro.
 */
function localidadeDoCep(dados, localidades) {
  if (!dados) return null;
  if (normalizar(dados.localidade) !== 'brasilia') return 'outra';

  const bairro = normalizar(dados.bairro);
  if (!bairro) return null;

  for (const [apelido, id] of Object.entries(APELIDOS)) {
    if (bairro.includes(apelido)) return id;
  }
  // Casa pelo nome da localidade contido no bairro ("Guará II" → Guará,
  // "Taguatinga Norte" → Taguatinga). Do mais longo para o mais curto, para
  // "Riacho Fundo" não perder para um nome curto que seja prefixo dele.
  const porTamanho = localidades
    .filter((l) => l.coord)
    .map((l) => ({ id: l.id, nome: normalizar(l.nome) }))
    .sort((a, b) => b.nome.length - a.nome.length);
  for (const l of porTamanho) {
    if (bairro.includes(l.nome) || l.nome.includes(bairro)) return l.id;
  }
  return 'outra';
}

/**
 * Resposta IMEDIATA, sem rede: base embutida mais o que o navegador já
 * aprendeu. Devolve `{ localidade }` quando sabe, ou null.
 *
 * Tem três degraus, do mais certo para o menos:
 *   1. fora de Brasília pela faixa de município → "outra", e acabou;
 *   2. o próprio prefixo já consultado antes → o bairro guardado;
 *   3. a faixa de região, quando a tabela tiver sido gerada.
 */
function daBase(cep, localidades) {
  const d = somenteDigitos(cep);
  if (d.length !== 8) return null;

  const m = municipioDe(d);
  if (m && m.uf !== 'DF') return { localidade: 'outra', origem: 'municipio' };
  // CEP que não cai em faixa nenhuma do DF nem do entorno: é outro estado.
  if (!m) return { localidade: 'outra', origem: 'municipio' };

  const guardado = doCache(d);
  if (guardado) {
    const id = localidadeDoCep(guardado, localidades);
    if (id) return { localidade: id, origem: 'cache', dados: guardado };
  }

  const regiao = regiaoDe(d);
  if (regiao) return { localidade: regiao, origem: 'regiao' };
  return null;
}

/**
 * Consulta o CEP. Devolve os dados, ou null em qualquer insucesso — CEP
 * inexistente, rede fora, serviço fora, tempo esgotado. Nunca rejeita.
 */
async function consultar(cep) {
  const d = somenteDigitos(cep);
  if (d.length !== 8) return null;
  const corte = new AbortController();
  const relogio = setTimeout(() => corte.abort(), TEMPO_LIMITE);
  try {
    const r = await fetch(`${ENDERECO}/${d}/json/`, { signal: corte.signal });
    if (!r.ok) return null;
    const dados = await r.json();
    // O ViaCEP responde 200 com `{ erro: true }` para CEP inexistente.
    if (!dados || dados.erro) return null;
    gravarCache(d, dados);
    return dados;
  } catch {
    return null;
  } finally {
    clearTimeout(relogio);
  }
}

return { somenteDigitos, formatar, completo, localidadeDoCep, daBase, consultar };
})();

const M_config = (function () {
const { ateALoja, faixaPara } = M_distancia;

// Único arquivo que o dono da loja precisa editar para operar.
// Nada aqui é documento fiscal — ver README.md, seção "Limites fiscais".

// FASE DE TESTE: deixe true enquanto o site não estiver no ar de verdade.
// Com true: banner de aviso, marca [TESTE] no pedido e no comprovante.
const MODO_TESTE = false;

// MODO DEMONSTRAÇÃO: versão para apresentar ao cliente.
// Troca o banner preto de teste por uma faixa da marca e mostra um
// guia do que dá para experimentar. O build.py liga isto com --demo.
const MODO_DEMO = false;

const LOJA = {
  nome: 'Espoleta',
  descritivo: 'GASTRONOMIA',
  proprietaria: 'Marilze Rabelo',
  instagram: '@espoletagastronomia',
  // A chamada muda com a versão da marca em uso — e a versão escolhe a
  // linha de produto exibida: verde = integral, amarela = fina.
  chamadaVerde: 'Salgados e empadas',
  chamadaVerde2: 'Massa integral',
  // As duas versões têm chamada de duas linhas, a segunda sob a primeira e
  // ambas em caixa alta e negrito — ver `.chamada--duas` no CSS.
  chamadaAmarela: 'Salgados finos',
  // Plural: a linha chama-se "Cafés", não "Café" — é a linha dos cafés
  // atendidos, não um café só.
  chamadaAmarela2: 'Linha Cafés',
  // Formato internacional, só dígitos: 55 + DDD + número.
  whatsapp: '5561998352232',
  // Número usado enquanto MODO_TESTE for true. Coloque o seu.
  whatsappTeste: '5561999260298',
  telefoneExibicao: '61.99835.2232',
  endereco: 'Brasília/DF',
  tempoPreparoMin: 40,
  prefixoPedido: 'ESP'
};

/**
 * Crédito de autoria — quem desenhou e produziu a peça. Fica FORA de `LOJA`
 * de propósito: não é dado da loja, é assinatura do autor, igual à lateral
 * do folder impresso. A Marilze não precisa editar isto.
 *
 * O e-mail está partido em duas metades e só é juntado em tempo de execução,
 * dentro do `montarCreditoRodape()`. Endereço publicado inteiro no HTML é
 * varrido por robô de spam em questão de semanas; partido, não existe como
 * texto contínuo nem no HTML nem no bundle. O mesmo motivo pelo qual o
 * telefone e o Instagram do rodapé também são montados por JavaScript.
 */
const AUTORIA = {
  emailUsuario: 'victor.vrc.pro',
  emailDominio: 'gmail.com'
};

/**
 * Pedido mínimo por tipo de cliente, em UNIDADES — não em reais. Quem compra
 * salgado compra por cento, então a conta que importa é quantas unidades
 * entram na caixa.
 *
 * O mínimo vale para o PEDIDO INTEIRO, não para cada categoria: o cliente
 * mistura o que quiser e o que conta é a soma. Cinco empadas mais cinco kibes
 * fecham as 10 do CPF.
 *
 * Os dois números valem IGUAL nas duas linhas — integrais e Cafés. Não há
 * mínimo próprio de linha: um pedido de 6 integrais e 4 da linha Cafés fecha
 * as 10 do CPF do mesmo jeito.
 */
const TIPOS_CLIENTE = [
  { id: 'cpf',  nome: 'Pessoa física',   documento: 'CPF',  minimo: 10 },
  { id: 'cnpj', nome: 'Pessoa jurídica', documento: 'CNPJ', minimo: 40 }
];

/**
 * O atacado tem preço publicado em alguns itens e sob consulta em outros —
 * é o campo `precoPJ` no catálogo. Quando falta em qualquer linha do pedido,
 * o envio vira ORÇAMENTO: painel, WhatsApp e comprovante dizem isso.
 */
// Varejo não precisa de aviso: o preço na tela já é o preço. A linha só
// aparece no atacado, onde há item sem valor publicado.
const AVISO_PRECO = '';
const AVISO_ATACADO =
  'Pessoa jurídica (CNPJ): a partir de 40 unidades, valores sob consulta no WhatsApp. O pedido segue como orçamento.';

/** Texto do aviso quando a entrega escolhida não tem taxa publicada. */
const AVISO_ENTREGA_CONSULTA =
  'Acima de 25 km a taxa de entrega é combinada na conversa — o total ainda não inclui o frete.';

function tipoCliente(id) {
  return TIPOS_CLIENTE.find((t) => t.id === id) || TIPOS_CLIENTE[0];
}

/**
 * Piso da taxa de entrega: nenhuma entrega sai por menos que isto.
 *
 * É a primeira faixa da tabela abaixo e o chão de todas as outras — uma
 * faixa publicada abaixo do piso é elevada a ele pelo carrinho, de modo que
 * a tabela nunca contradiz o valor anunciado.
 */
const TAXA_MINIMA_ENTREGA = 15.0;

const TEXTOS = {
  bannerTeste:
    'Site em fase de teste. Conteúdo provisório, pedidos não são processados.',
  bannerDemo:
    'Demonstração do catálogo Espoleta — fotos e preços da loja',
  demoTitulo: 'O que dá para experimentar aqui',
  demoItens: [
    'Toque em "Versão verde" no topo: além da marca, troca a linha de produto — a verde é a integral, a amarela é a fina.',
    'Role a página: o botão de lâmpada no canto troca a versão a qualquer momento, e o carrinho sobrevive à troca.',
    'Arraste a régua de categorias: na verde, salgados, doces e empadas; na amarela, empadas, kibes, esfirras e salgados.',
    'Toque em "Escolher" na empada integral: os seis recheios aparecem para seleção.',
    'Busque por "vegetariano", "frango" ou "sem carne": a busca entende palavras-chave.',
    'Escolha pessoa física ou jurídica: o mínimo é 10 ou 40 unidades no pedido todo, misturando o que quiser, e no CNPJ o pedido vai como orçamento.',
    'Monte um pedido e abra a barra do pedido no rodapé.',
    'Baixe o resumo do pedido em PDF ou envie o pedido no WhatsApp.'
  ],
  demoFechar: 'Entendi, fechar',
  vazio: 'Nenhum item desta versão com esse nome. Tente outra palavra — ou troque a versão da marca.',
  falhaCatalogo: 'O catálogo não carregou. Recarregue a página ou chame no WhatsApp.',
  carregando: 'Carregando o catálogo…'
};

/**
 * Zonas de entrega. `taxa` tem três estados, e são três mesmo — não dá para
 * representar isto com um número só:
 *
 *   número > 0  valor publicado, entra na soma
 *   0           sem taxa (retirada no local)
 *   null        a consultar — a loja fecha o valor na conversa
 *
 * `null` NÃO é zero. Uma entrega sob consulta faz o pedido sair como
 * orçamento, pelo mesmo caminho que um item sem preço de atacado: o total
 * vira "total de referência" e o aviso diz o que falta confirmar. Tratar
 * null como 0 anunciaria entrega grátis para além dos 25 km.

 * A tabela é por DISTÂNCIA, e a retirada é uma linha dela: quem busca na
 * loja escolhe no mesmo lugar em que escolheria a faixa de entrega, porque
 * é a mesma pergunta — "como isto chega até você?".
 *
 * Qualquer valor publicado abaixo de TAXA_MINIMA_ENTREGA é elevado ao piso
 * pelo carrinho, então a tabela nunca fica abaixo dele.
 */
const ENTREGAS = [
  // Os nomes NÃO começam com "Entrega": o resumo do pedido já escreve
  // "Entrega — " antes do nome da zona, e "Entrega — Entrega até 10 km" é o
  // que sai quando a tabela deixa de ser de lugares e passa a ser de
  // distâncias.
  // `ate` é o teto em quilômetros, e é o que liga a tabela de preços ao
  // cálculo de distância: a faixa de uma localidade não é mais escrita à
  // mão, é a primeira cujo teto a distância calculada não ultrapassa.
  { id: 'minima', nome: 'Até 5 km', taxa: 15.0, ate: 5, minimo: true },
  { id: 'ate-10', nome: 'Até 10 km', taxa: 22.0, ate: 10 },
  { id: 'ate-25', nome: 'Até 25 km', taxa: 35.0, ate: 25 },
  { id: 'acima-25', nome: 'Acima de 25 km', taxa: null },
  { id: 'retirada', nome: 'Retirar na CLN 109 Bloco C', taxa: 0.0 }
];

/** Endereço da retirada, escrito uma vez e usado em todo lugar. */
const RETIRADA_ENDERECO = 'CLN 109 Bloco C — Asa Norte, Brasília/DF';

/**
 * LOCALIDADES ATENDIDAS, cada uma apontando para uma faixa de `ENTREGAS`.
 *
 * A pessoa não sabe a quantos quilômetros mora da loja — ninguém sabe. Ela
 * sabe o nome do lugar onde mora. Antes o site pedia a faixa de distância e
 * empurrava a conversão para o cliente, que errava para os dois lados: quem
 * mora no Guará escolhia "até 10 km" de boa-fé e a loja recebia um pedido
 * com frete a menos.
 *
 * ┌─ ATENÇÃO, MARILZE ─────────────────────────────────────────────────┐
 * │ A classificação abaixo é ESTIMATIVA e precisa da sua conferência   │
 * │ antes de o site ir ao ar. Cada linha errada é dinheiro a menos no  │
 * │ frete ou cliente perdido por frete caro demais. É só mudar a       │
 * │ palavra depois de `faixa:` — 'minima', 'ate-10' ou 'ate-25'.       │
 * └────────────────────────────────────────────────────────────────────┘
 *
 * A lista é curta de propósito: só entra aqui o que sai por PREÇO
 * PUBLICADO. Tudo o mais cai em "Outra localidade", que vai a consultar —
 * o erro de omitir um bairro custa uma pergunta no WhatsApp, o de publicar
 * uma faixa errada custa o frete.
 */
/**
 * LOCALIDADES ATENDIDAS, cada uma com um ponto no mapa.
 *
 * A pessoa não sabe a quantos quilômetros mora da loja — ninguém sabe. Ela
 * sabe o nome do lugar onde mora. Antes o site pedia a faixa de distância e
 * empurrava a conversão para o cliente, que errava para os dois lados: quem
 * mora no Guará escolhia "até 10 km" de boa-fé e a loja recebia um pedido
 * com frete a menos.
 *
 * A faixa de taxa NÃO está escrita aqui: ela é calculada em `distancia.js`
 * a partir destas coordenadas e da coordenada da loja. Antes era escrita à
 * mão, o que é uma opinião — nada no código discordava de quem digitasse
 * "Ceilândia: até 10 km". Agora, para mudar a classificação de um lugar,
 * corrige-se o ponto dele; tabela e régua não têm como divergir.
 *
 * ┌─ CONFERIR ─────────────────────────────────────────────────────────┐
 * │ São os CENTROS aproximados de cada região, não a casa do cliente.  │
 * │ Numa região grande como Ceilândia ou Lago Sul, a ponta mais longe  │
 * │ pode cair na faixa seguinte. A loja confirma na conversa — e é por │
 * │ isso que a taxa da primeira faixa se anuncia como VALOR MÍNIMO.    │
 * └────────────────────────────────────────────────────────────────────┘
 */
const LOCALIDADES = [
  { id: 'asa-norte', nome: 'Asa Norte', coord: { lat: -15.762, lon: -47.883 } },
  { id: 'noroeste', nome: 'Noroeste', coord: { lat: -15.749, lon: -47.906 } },
  { id: 'lago-norte', nome: 'Lago Norte', coord: { lat: -15.739, lon: -47.833 } },
  { id: 'vila-planalto', nome: 'Vila Planalto', coord: { lat: -15.784, lon: -47.842 } },
  { id: 'varjao', nome: 'Varjão', coord: { lat: -15.713, lon: -47.865 } },
  { id: 'asa-sul', nome: 'Asa Sul', coord: { lat: -15.815, lon: -47.907 } },
  { id: 'sudoeste', nome: 'Sudoeste / Octogonal', coord: { lat: -15.794, lon: -47.925 } },
  { id: 'cruzeiro', nome: 'Cruzeiro', coord: { lat: -15.792, lon: -47.935 } },
  { id: 'smu', nome: 'Setor Militar Urbano', coord: { lat: -15.766, lon: -47.923 } },
  { id: 'lago-sul', nome: 'Lago Sul', coord: { lat: -15.844, lon: -47.864 } },
  { id: 'jardim-botanico', nome: 'Jardim Botânico', coord: { lat: -15.874, lon: -47.806 } },
  { id: 'sia', nome: 'SIA / Estrutural', coord: { lat: -15.801, lon: -47.963 } },
  { id: 'candangolandia', nome: 'Candangolândia', coord: { lat: -15.852, lon: -47.953 } },
  { id: 'nucleo-bandeirante', nome: 'Núcleo Bandeirante', coord: { lat: -15.87, lon: -47.97 } },
  { id: 'guara', nome: 'Guará', coord: { lat: -15.829, lon: -47.98 } },
  { id: 'park-way', nome: 'Park Way', coord: { lat: -15.9, lon: -47.95 } },
  { id: 'aguas-claras', nome: 'Águas Claras', coord: { lat: -15.839, lon: -48.027 } },
  { id: 'vicente-pires', nome: 'Vicente Pires', coord: { lat: -15.802, lon: -48.029 } },
  { id: 'riacho-fundo', nome: 'Riacho Fundo', coord: { lat: -15.883, lon: -48.013 } },
  { id: 'taguatinga', nome: 'Taguatinga', coord: { lat: -15.833, lon: -48.053 } },
  { id: 'sobradinho', nome: 'Sobradinho', coord: { lat: -15.653, lon: -47.786 } },
  { id: 'paranoa', nome: 'Paranoá', coord: { lat: -15.773, lon: -47.779 } },
  { id: 'itapoa', nome: 'Itapoã', coord: { lat: -15.747, lon: -47.77 } },
  { id: 'samambaia', nome: 'Samambaia', coord: { lat: -15.875, lon: -48.089 } },
  { id: 'ceilandia', nome: 'Ceilândia', coord: { lat: -15.82, lon: -48.107 } },
  { id: 'recanto-das-emas', nome: 'Recanto das Emas', coord: { lat: -15.907, lon: -48.06 } },
  { id: 'santa-maria', nome: 'Santa Maria', coord: { lat: -16.01, lon: -48.013 } },
  { id: 'sao-sebastiao', nome: 'São Sebastião', coord: { lat: -15.9, lon: -47.78 } },
  { id: 'gama', nome: 'Gama', coord: { lat: -16.019, lon: -48.062 } },
  { id: 'planaltina', nome: 'Planaltina', coord: { lat: -15.62, lon: -47.652 } },
  { id: 'brazlandia', nome: 'Brazlândia', coord: { lat: -15.676, lon: -48.201 } },
  { id: 'outra', nome: 'Outra localidade', coord: null }
];

/** Distância estimada até a loja, em km, ou null para "Outra localidade". */
function distanciaDaLocalidade(id) {
  const loc = LOCALIDADES.find((l) => l.id === id);
  return loc && loc.coord ? ateALoja(loc.coord) : null;
}

/** A faixa de taxa de uma localidade, CALCULADA a partir da distância. */
function faixaDaLocalidade(id) {
  return faixaPara(distanciaDaLocalidade(id), ENTREGAS).id;
}

function localidade(id) {
  return LOCALIDADES.find((l) => l.id === id) || null;
}

const PAGAMENTOS = ['Pix', 'Dinheiro', 'Cartão na entrega'];

// Chave Pix exibida no comprovante. Deixe string vazia para ocultar.
const PIX = { chave: '61998352232', tipo: 'Telefone' };

/**
 * São DOIS horários diferentes, e misturá-los é o erro fácil aqui:
 *
 *   HORARIOS         janela em que a loja RECEBE pedido — 10h às 18h
 *   ENTREGA_INICIO   hora em que a ENTREGA começa a sair — 14h
 *
 * Quem pede às 10h30 recebe à tarde. Se o site anunciasse só a janela de
 * pedido, essa pergunta cairia no WhatsApp da Marilze o dia inteiro.
 *
 * 0 = domingo ... 6 = sábado. null = fechado.
 */
const HORARIOS = {
  0: null,
  1: ['10:00', '18:00'],
  2: ['10:00', '18:00'],
  3: ['10:00', '18:00'],
  4: ['10:00', '18:00'],
  5: ['10:00', '18:00'],
  6: null
};

/** Hora a partir da qual as entregas saem. */
const ENTREGA_INICIO = '14:00';

/** Resumos legíveis, para o rodapé e o formulário. */
const HORARIO_RESUMO = 'Pedidos de segunda a sexta, 10h às 18h';
const ENTREGA_RESUMO = 'Entregas a partir das 14h';

/**
 * CALENDÁRIO DE PRODUÇÃO — por linha, e é por isso que não cabe em HORARIOS.
 *
 * `HORARIOS` responde "a loja atende agora?". Isto responde outra pergunta:
 * "quando é que ISTO fica pronto?". São eixos diferentes e misturá-los
 * produziria um site que diz estar aberto na segunda e não avisa que a
 * empada integral pedida naquela segunda só sai na quinta.
 *
 * A massa integral leva três dias de produção (segunda a quarta) e tudo o
 * que é integral — empadas E salgados — sai para entrega apenas na quinta e
 * na sexta. A massa podre, da linha Cafés, é de produção corrente: pedido e
 * entrega em qualquer dia comercial.
 *
 * `diasEntrega` são índices de `Date.getDay()` — 4 = quinta, 5 = sexta. Em
 * número, e não em texto, porque o aviso do painel precisa comparar com o
 * dia de hoje, não só imprimir uma frase.
 */
const CALENDARIO = {
  integral: {
    nome: 'Linha Integrais',
    producao: 'Massa integral produzida de segunda a quarta',
    entrega: 'Empadas e salgados integrais entregues às quintas e sextas',
    curto: 'integrais: entrega quinta e sexta',
    diasEntrega: [4, 5]
  },
  fina: {
    nome: 'Linha Cafés',
    producao: 'Massa podre de produção corrente',
    entrega: 'Linha Cafés produzida e entregue de segunda a sexta',
    curto: 'linha Cafés: entrega de segunda a sexta',
    diasEntrega: [1, 2, 3, 4, 5]
  }
};

/** Aviso do painel quando há integral no pedido. */
const AVISO_ENTREGA_INTEGRAL =
  'Há item da linha Integrais no pedido: a massa é produzida de segunda a '
  + 'quarta e a entrega desses itens sai às quintas e sextas. O restante do '
  + 'pedido pode sair antes — a loja confirma na conversa.';

/** Fecho da mensagem de loja fechada. */
const DESPEDIDA = 'Volte sempre!';

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/**
 * Hora no padrão da gramática brasileira para avisos: `10h`, `10h30`.
 * O `h` é minúsculo, sem ponto e colado ao número — `10hs`, `10hrs` e `10H`
 * estão errados. O formato `10:00` é de relógio e tabela, não de frase
 * corrida: "abre às 10h", nunca "abre às 10:00".
 */
function hora(hhmm) {
  const [h, m] = String(hhmm).split(':');
  return m && m !== '00' ? `${Number(h)}h${m}` : `${Number(h)}h`;
}

function paraMinutos(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Estado de funcionamento no momento da chamada. */
function statusLoja(agora = new Date()) {
  // Em teste a loja fica sempre aberta, senão não dá para validar o fluxo de madrugada.
  if (MODO_TESTE) return { aberta: true, texto: 'Aberto (modo de teste)' };

  const faixa = HORARIOS[agora.getDay()];
  const minutosAgora = agora.getHours() * 60 + agora.getMinutes();

  if (faixa) {
    const [abre, fecha] = faixa.map(paraMinutos);
    if (minutosAgora >= abre && minutosAgora < fecha) {
      return { aberta: true, texto: `Aberto agora — fecha às ${hora(faixa[1])}` };
    }
    if (minutosAgora < abre) {
      return { aberta: false, texto: `Fechado — abre hoje às ${hora(faixa[0])}` };
    }
  }

  for (let i = 1; i <= 7; i++) {
    const dia = (agora.getDay() + i) % 7;
    if (HORARIOS[dia]) {
      const quando = i === 1 ? 'amanhã' : DIAS[dia];
      return { aberta: false, texto: `Fechado — abre ${quando} às ${hora(HORARIOS[dia][0])}` };
    }
  }
  return { aberta: false, texto: 'Fechado' };
}

function numeroDestino() {
  return MODO_TESTE ? LOJA.whatsappTeste : LOJA.whatsapp;
}

const brl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL'
});

return { MODO_TESTE, MODO_DEMO, LOJA, AUTORIA, TIPOS_CLIENTE, AVISO_PRECO, AVISO_ATACADO, AVISO_ENTREGA_CONSULTA, tipoCliente, TAXA_MINIMA_ENTREGA, TEXTOS, ENTREGAS, RETIRADA_ENDERECO, LOCALIDADES, distanciaDaLocalidade, faixaDaLocalidade, localidade, PAGAMENTOS, PIX, HORARIOS, ENTREGA_INICIO, HORARIO_RESUMO, ENTREGA_RESUMO, CALENDARIO, AVISO_ENTREGA_INTEGRAL, DESPEDIDA, hora, statusLoja, numeroDestino, brl };
})();

const M_documento = (function () {

/**
 * Validação de CPF e CNPJ pelos dígitos verificadores (módulo 11).
 *
 * Um documento digitado errado só aparece quando o pedido já está na
 * cozinha, então vale conferir aqui. O CNPJ segue o leiaute alfanumérico
 * da Receita: cada caractere vale o código ASCII menos 48, o que mantém
 * o cálculo dos CNPJs numéricos antigos exatamente igual.
 */

const SO_DIGITOS = /\D/g;
const CNPJ_VALIDO = /^[A-Z0-9]{12}\d{2}$/;

function limpar(valor) {
  return String(valor || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/* ---------- CPF ---------- */

function validarCPF(valor) {
  const d = String(valor || '').replace(SO_DIGITOS, '');
  if (d.length !== 11) return false;
  // 00000000000, 11111111111 etc. passam na conta mas não existem.
  if (/^(\d)\1{10}$/.test(d)) return false;

  for (const corte of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < corte; i++) soma += Number(d[i]) * (corte + 1 - i);
    const resto = (soma * 10) % 11 % 10;
    if (resto !== Number(d[corte])) return false;
  }
  return true;
}

function formatarCPF(valor) {
  const d = String(valor || '').replace(SO_DIGITOS, '').slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
}

/* ---------- CNPJ ---------- */

function validarCNPJ(valor) {
  const c = limpar(valor);
  if (!CNPJ_VALIDO.test(c)) return false;
  if (/^(.)\1{13}$/.test(c)) return false;

  const peso = (n) => c.charCodeAt(n) - 48;

  for (const corte of [12, 13]) {
    let soma = 0;
    let fator = corte - 7;
    for (let i = 0; i < corte; i++) {
      soma += peso(i) * fator;
      fator = fator - 1 === 1 ? 9 : fator - 1;
    }
    const resto = soma % 11;
    const dv = resto < 2 ? 0 : 11 - resto;
    if (dv !== Number(c[corte])) return false;
  }
  return true;
}

function formatarCNPJ(valor) {
  const c = limpar(valor).slice(0, 14);
  return c
    .replace(/^([A-Z0-9]{2})([A-Z0-9])/, '$1.$2')
    .replace(/^([A-Z0-9]{2})\.([A-Z0-9]{3})([A-Z0-9])/, '$1.$2.$3')
    .replace(/\.([A-Z0-9]{3})([A-Z0-9])/, '.$1/$2')
    .replace(/(\/[A-Z0-9]{4})([A-Z0-9])/, '$1-$2');
}

/* ---------- fachada ---------- */

function validar(tipo, valor) {
  return tipo === 'cnpj' ? validarCNPJ(valor) : validarCPF(valor);
}

function formatar(tipo, valor) {
  return tipo === 'cnpj' ? formatarCNPJ(valor) : formatarCPF(valor);
}

return { limpar, validarCPF, formatarCPF, validarCNPJ, formatarCNPJ, validar, formatar };
})();

const M_pictogramas = (function () {

// Pictogramas de navegação por categoria.
// Não são elementos da marca: servem para orientar a leitura do catálogo.
// Traço em currentColor para herdar a cor do tema.

const ICONES = {
  // Salgado assado: a meia-lua com a borda crimpada da massa.
  salgados:
    '<path d="M3.2 14.5a8.8 8.8 0 0 1 17.6 0Z"/>' +
    '<path d="M3.2 14.5h17.6" stroke-dasharray="1.6 1.4"/>',
  // Mesma peça com o pingo de recheio doce.
  doces:
    '<path d="M3.2 14.5a8.8 8.8 0 0 1 17.6 0Z"/>' +
    '<path d="M3.2 14.5h17.6" stroke-dasharray="1.6 1.4"/>' +
    '<path d="M12 5.2c1.9 2 2.8 3.2 2.8 4.3a2.8 2.8 0 0 1-5.6 0c0-1.1.9-2.3 2.8-4.3Z"/>',
  // Empada vista de cima: o vinco da forminha em oito pregas e a tampa de
  // massa no centro. As pregas são o que a distingue da esfirra.
  empadas:
    '<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="3.9"/>' +
    '<path d="M12 3.6v2.5M12 17.9v2.5M3.6 12h2.5M17.9 12h2.5' +
    'M6.1 6.1l1.8 1.8M16.1 16.1l1.8 1.8M17.9 6.1l-1.8 1.8M7.9 16.1l-1.8 1.8"/>',
  // Kibe: o torpedo de pontas afiladas, com os riscos da casquinha.
  kibes:
    '<path d="M12 3.4c3.4 2.6 5.1 5.4 5.1 8.6S15.4 18 12 20.6C8.6 18 6.9 15.2 6.9 12S8.6 6 12 3.4Z"/>' +
    '<path d="M9.4 9.6 14.6 14M9.4 14l5.2-4.4"/>',
  // Esfirra aberta: massa redonda com o recheio espalhado no meio. Sem anel
  // concêntrico — isso a deixava igual à empada no tamanho da régua; o que
  // distingue as duas é o recheio exposto, não a forma.
  esfirras:
    '<circle cx="12" cy="12" r="8.4"/>' +
    '<path d="M8.1 13.4c-.5-2.4 1-4.6 3.4-5 2.6-.5 4.3 1 4.6 2.9.3 2.1-1.2 3.9-3.6 4.2-2.3.3-4-.5-4.4-2.1Z"/>' +
    '<path d="M10.3 9.1h.01M14.4 14.8h.01" stroke-width="2.2"/>',
  generico: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v9M7.5 12h9"/>'
};

/** SVG do pictograma da categoria, pronto para innerHTML. */
function icone(categoriaId, classe = 'picto') {
  const traco = ICONES[categoriaId] || ICONES.generico;
  return `<svg class="${classe}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true" focusable="false">${traco}</svg>`;
}

return { icone };
})();

const M_pecas = (function () {

/** GERADO por ferramentas-rig.py — não editar à mão. */
const PECAS = {
  'sombra': { x: 50, y: 705, w: 816, h: 227, img: 'assets/img/marca/corpo/sombra.webp' },
  'quadril': { x: 349, y: 638, w: 225, h: 89, img: 'assets/img/marca/corpo/quadril.webp' },
  'perna-tras': { x: 224, y: 563, w: 335, h: 331, img: 'assets/img/marca/corpo/perna-tras.webp' },
  'perna-frente': { x: 435, y: 553, w: 339, h: 351, img: 'assets/img/marca/corpo/perna-frente.webp' },
  'tronco': { x: 199, y: 27, w: 653, h: 633, img: 'assets/img/marca/corpo/tronco.webp' },
  'corpo': { x: 199, y: 27, w: 653, h: 877, img: 'assets/img/marca/corpo/corpo.webp' },
};
const PECA_FONTE = { w: 900, h: 932 };
const ORDEM_PECAS = ["sombra", "quadril", "perna-tras", "perna-frente", "tronco"];
/** Articulações, em pixels da fonte. */
const JUNTAS_PX = {"perna-tras": [415, 665], "perna-frente": [505, 662], "tronco": [450, 640]};
/** Riscos de fumaça do desenho, nas posições do manual. */
const RISCOS_PECA = [
  { x: 31, y: 183, w: 197, h: 98, img: 'assets/img/marca/fumaca/risco-1.webp' },
  { x: 39, y: 671, w: 210, h: 90, img: 'assets/img/marca/fumaca/risco-2.webp' },
  { x: 28, y: 486, w: 191, h: 77, img: 'assets/img/marca/fumaca/risco-3.webp' },
  { x: 95, y: 531, w: 134, h: 68, img: 'assets/img/marca/fumaca/risco-4.webp' },
];

return { PECAS, PECA_FONTE, ORDEM_PECAS, JUNTAS_PX, RISCOS_PECA };
})();

const M_marca = (function () {
const { PECAS, ORDEM_PECAS, JUNTAS_PX, RISCOS_PECA } = M_pecas;


/**
 * Ativos oficiais da marca Espoleta Gastronomia.
 *
 * Os caminhos saem diretamente das pranchas do Manual de Identidade Visual:
 * pág. 03 (verde) e pág. 12 (amarela). NÃO são re-traçados — a versão
 * anterior deste arquivo usava um traço 11,6% mais gordo que o original, e
 * o GASTRONOMIA era texto Montserrat vivo em vez da curva do manual.
 *
 * ── Por que um SVG só, e não cinco elementos em CSS ──────────────────────
 * O manual compõe a marca num sistema de coordenadas único: trigo, lettering,
 * descritivo e logomarca têm posições fixas entre si. Remontar isso com
 * flex/grid deixa a relação à mercê de fonte carregada, line-height e
 * arredondamento de pixel — foi exatamente o que fez a assinatura amarela
 * sair de registro em relação à verde. Aqui o conjunto inteiro é um SVG com
 * a geometria do manual dentro, então o navegador só pode escalá-lo.
 *
 * ── Geometria (unidades do manual) ───────────────────────────────────────
 *   caixa do conjunto   109, 344 → 2371, 2540   (2262 × 2196)
 *   ramo de trigo esq.  109, 381.89, 395 × 584.11
 *   ramo dir.           espelho em x = 2480  →  1976 … 2371
 *   lettering           372 … 2106   (15,25x da pág. 09)
 *   GASTRONOMIA         611 … 1869, base em y = 968
 *   logomarca (chef)    580, 1090, 1400 × 1450
 *
 * As duas versões usam a MESMA caixa. A amarela apenas não desenha o trigo
 * (pág. 15 do manual amarelo: ramos nesta versão é uso incorreto), o que
 * mantém altura, posição e escala idênticas entre verde e amarela sem
 * depender de medição.
 */

/** Lettering ESPOLETA em curvas — pág. 06: nunca redigitar com outra fonte. */
const LETTERING = 'M 403.25 765.46 C 402.43 765.21 399.5 764.53 396.75 763.95 C 394 763.37 391.19 762.6 390.5 762.23 C 388.37 761.1 385.14 756.81 383.11 752.43 C 382.04 750.13 380.56 747.54 379.83 746.67 C 378.21 744.76 377.2 742.06 376.75 738.39 C 376.44 735.9 376.59 735.21 378.5 730.7 C 379.66 727.98 381.15 724.29 381.83 722.5 C 383.97 716.81 385.56 712.9 388.13 707.01 C 390.43 701.71 393.63 693.97 397.8 683.56 C 398.73 681.26 399.68 679.12 399.93 678.81 C 400.18 678.5 401.06 676.67 401.88 674.75 C 405.23 666.93 410.25 655.88 413.23 649.75 C 414.97 646.17 416.56 642.69 416.76 642 C 417.36 639.99 421.3 632.35 423.46 629.01 C 424.55 627.31 425.71 625.1 426.04 624.09 C 426.37 623.08 428.4 618.62 430.57 614.17 C 432.73 609.73 434.5 605.93 434.5 605.73 C 434.5 605.52 435.26 604.21 436.19 602.8 C 438.73 598.97 444.31 587.56 445.27 584.25 C 446.26 580.84 446.04 576.98 444.7 574.43 C 443.16 571.5 443.51 568.4 446.08 562 C 447.35 558.84 448.54 555.76 448.72 555.16 C 449.38 552.94 458.68 545.22 464 542.47 C 467.65 540.59 470.63 537.7 472.28 534.43 C 473.03 532.97 474.17 530.92 474.82 529.89 C 475.47 528.85 477.6 524.91 479.54 521.13 C 481.49 517.35 484.33 512.11 485.86 509.5 C 487.39 506.89 489.48 503.29 490.5 501.5 C 491.52 499.71 493.6 496.11 495.12 493.5 C 496.64 490.89 498.28 487.96 498.76 487 C 499.24 486.04 501.94 481.43 504.75 476.75 C 507.56 472.07 510.26 467.46 510.75 466.5 C 511.24 465.54 512.19 464.1 512.85 463.3 C 513.52 462.5 514.83 460.32 515.78 458.45 C 516.72 456.58 518.58 453.37 519.92 451.32 C 522.55 447.29 526 439.29 526 437.21 C 526 434.59 523.36 431.34 520.54 430.47 C 516.24 429.16 515.91 428.91 514.44 425.79 C 512.7 422.12 512.7 422.18 514.2 418.61 C 514.85 417.04 515.89 413.68 516.5 411.15 C 517.57 406.71 517.7 406.46 520.46 403.9 C 525.25 399.45 526.95 398.4 532.46 396.49 C 542.98 392.84 544.27 392.34 545.63 391.39 C 546.39 390.86 548.53 390.21 550.38 389.95 C 558.73 388.77 565.93 385.58 574.35 379.35 C 577.3 377.16 582.06 376.24 586.46 377 C 594.1 378.32 600.22 377.92 606.69 375.67 C 607.75 375.3 609.44 375 610.44 374.99 C 611.43 374.99 614.16 374.64 616.5 374.22 C 629.37 371.91 632.04 371.45 635 371.01 C 640.13 370.25 647.18 369 647.98 368.71 C 649.42 368.19 660.8 366.78 669.75 366.01 C 674.93 365.57 678.45 365.13 686.75 363.91 C 692.06 363.13 732.57 362.8 736.23 363.51 C 744.69 365.16 747 366.96 747 371.94 C 747 376.15 747.53 377.7 749.75 380 C 753.12 383.49 753.04 385.51 749.46 387.77 C 748.37 388.47 747.16 389.76 746.78 390.64 C 746.41 391.53 745.72 393.19 745.24 394.33 C 743.15 399.41 738.47 401.81 729.75 402.27 C 726.45 402.44 722.51 402.81 721 403.09 C 719.49 403.36 715.55 403.81 712.25 404.07 C 708.95 404.33 703.77 404.76 700.75 405.02 C 697.73 405.29 692.33 405.71 688.75 405.97 C 672.02 407.16 667.96 407.61 661.25 409 C 658.77 409.51 654.84 410.19 652.5 410.5 C 650.16 410.81 646.34 411.49 644 412.01 C 641.66 412.53 636.83 413.44 633.25 414.03 C 629.67 414.62 624.27 415.63 621.25 416.27 C 618.23 416.92 612.94 417.92 609.5 418.5 C 602.51 419.68 598.07 420.97 594 423.03 C 589.72 425.18 588 427.29 581.68 438.12 C 580.76 439.71 579.24 442.29 578.32 443.88 C 577.4 445.46 575.77 448.11 574.7 449.77 C 571.34 454.98 569.98 457.16 568.3 460 C 567.4 461.51 564.88 465.56 562.69 469 C 558.53 475.54 555.43 480.9 550.98 489.22 C 549.52 491.96 546.54 497.02 544.36 500.47 C 539.16 508.7 538.46 510.14 538.18 513.19 C 537.73 517.97 540.6 521 545.57 521 C 547.68 521 557.09 519.32 557.95 518.78 C 558.14 518.66 561.11 518.09 564.53 517.52 C 567.95 516.95 571.65 516.26 572.75 515.98 C 575.91 515.19 586.12 513.97 597.35 513.05 C 600.43 512.79 603.15 512.47 603.39 512.32 C 603.64 512.17 610.56 512 618.79 511.94 C 631.62 511.85 634.11 511.96 636.27 512.67 C 640.84 514.19 644 517.74 644 521.36 C 644 522.2 645.08 524.41 646.76 526.96 C 648.73 529.98 649.42 531.47 649.2 532.21 C 648.66 534.03 647.46 535.57 645.91 536.42 C 642.49 538.3 640.58 540.03 639.53 542.19 C 637.47 546.44 633.77 548.39 625.75 549.43 C 621.75 549.95 618 550.53 608.5 552.08 C 605.82 552.52 601.7 553.03 593 554.01 C 590.66 554.27 587.06 554.72 585 555.01 C 582.94 555.3 579.56 555.74 577.5 555.99 C 572.43 556.62 564.32 558.26 559.07 559.71 C 556.69 560.37 553.5 561.04 551.98 561.2 C 549.48 561.46 544.18 562.72 527.75 566.98 C 524.73 567.76 520.18 568.76 517.64 569.2 C 512.34 570.11 509.63 571.08 506.62 573.11 C 504.04 574.86 503.43 575.74 501.3 580.87 C 500.39 583.06 498.94 585.89 498.07 587.15 C 497.2 588.42 493.79 594.75 490.5 601.22 C 487.2 607.69 483.71 614.03 482.73 615.32 C 480.7 617.97 479.42 620.36 478.5 623.23 C 478.14 624.31 476.58 627.58 475.02 630.48 C 473.47 633.38 471.8 636.73 471.33 637.92 C 470.86 639.12 465.86 649.23 460.23 660.4 C 454.61 671.56 450 681.02 450 681.43 C 450 681.83 448.76 684.65 447.24 687.7 C 442.69 696.85 441.97 703.25 445.37 704.55 C 447.52 705.37 461.19 702.99 468.25 700.55 C 472.34 699.15 484.86 696.2 489.75 695.5 C 491.95 695.18 495.55 694.51 497.75 694 C 504.39 692.46 510.59 691.11 513.5 690.57 C 515.01 690.29 518.84 689.58 522 689 C 525.16 688.42 528.2 687.83 528.75 687.69 C 529.3 687.55 532 687.23 534.75 686.96 C 537.5 686.7 541.1 686.27 542.75 686 C 544.4 685.74 548 685.29 550.75 685.01 C 553.5 684.72 557.33 684.26 559.25 683.98 C 564.55 683.21 582.88 682.56 586 683.03 C 588.84 683.46 591.37 684.34 597.06 686.91 C 600.6 688.5 601.5 689.78 601.5 693.23 C 601.5 694.12 602.49 696.76 603.77 699.26 C 605.87 703.39 606.03 703.95 605.9 706.98 C 605.75 710.15 605.69 710.28 603.87 711.46 C 602.61 712.28 601.55 713.59 600.66 715.46 C 598.15 720.74 595.95 721.98 586.5 723.47 C 584.44 723.79 581.53 724.27 580.04 724.53 C 578.55 724.79 575.24 725 572.68 725 C 567.62 725 564.46 725.39 553.75 727.34 C 549.9 728.04 545.4 728.8 543.75 729.02 C 539.06 729.65 529.01 731.49 526.25 732.21 C 522.57 733.18 517.92 734 516.08 734 C 515.2 734 513.13 734.55 511.48 735.22 C 509.83 735.89 505.99 736.92 502.95 737.51 C 499.91 738.1 496.16 739.02 494.61 739.55 C 493.07 740.08 490.4 740.74 488.67 741.01 C 486.94 741.29 482.42 742.49 478.64 743.69 C 474.85 744.88 470.66 746.02 469.33 746.22 C 468 746.41 464.79 747.34 462.18 748.29 C 459.58 749.23 456.96 750.01 456.35 750.02 C 455.75 750.03 454.01 750.49 452.5 751.05 C 450.99 751.6 447.5 752.74 444.75 753.57 C 442 754.4 439.22 755.42 438.56 755.84 C 437.91 756.26 435.55 757.25 433.31 758.03 C 431.08 758.81 427.44 760.09 425.23 760.87 C 423.01 761.65 420.5 762.79 419.63 763.4 C 416.23 765.83 407.92 766.87 403.25 765.46 Z M 854.75 761.14 C 854.2 761 852.59 759.8 851.18 758.46 C 849.43 756.82 847.88 755.86 846.36 755.48 C 842.17 754.42 838.1 748.62 837.44 742.75 C 836.98 738.62 842.09 719 846.23 709 C 846.97 707.21 848.22 703.73 849.02 701.25 C 850.87 695.48 852.66 690.55 853.41 689.16 C 854.23 687.63 858.12 676.71 864.58 657.75 C 865.7 654.45 868.19 648.15 870.11 643.75 C 880.75 619.39 881.79 613.95 876.7 609.19 C 875.49 608.06 874.04 606.09 873.48 604.81 C 872.39 602.36 872.48 601.26 874.55 592 C 875.84 586.17 880.39 582.39 889.13 579.87 C 891.9 579.07 894.66 578.09 895.26 577.7 C 896.46 576.91 902.22 566.63 902.79 564.25 C 902.98 563.42 903.87 561.29 904.76 559.5 C 905.64 557.71 906.53 555.69 906.74 555 C 906.94 554.31 907.74 552.74 908.51 551.5 C 909.28 550.26 910.24 548.12 910.65 546.73 C 911.05 545.34 912.31 542.37 913.44 540.11 C 914.57 537.86 915.5 535.72 915.5 535.35 C 915.5 534.99 916.53 532.71 917.79 530.3 C 919.06 527.89 920.62 524.35 921.27 522.43 C 921.92 520.52 923.35 517.11 924.43 514.85 C 926.99 509.54 927.87 507.42 929.02 503.75 C 929.54 502.1 930.84 499.28 931.91 497.5 C 932.98 495.71 934.26 493.03 934.75 491.53 C 935.24 490.03 936.29 487.79 937.07 486.56 C 937.86 485.32 938.5 484.02 938.5 483.68 C 938.5 483.33 939.44 481.29 940.6 479.15 C 942.54 475.55 942.7 474.95 942.72 471.39 C 942.76 466.02 941.98 465.24 936.61 465.27 C 932.54 465.29 932.86 465.18 924.13 469.75 C 919.05 472.41 916.79 472.1 912.13 468.07 C 907.47 464.06 906.45 459.31 909 453.5 C 909.83 451.62 910.5 449.78 910.5 449.42 C 910.5 447.68 914.21 441.52 916.87 438.86 C 922.71 432.99 924.36 431.89 938.25 424.53 C 940.17 423.51 944.79 420.98 948.5 418.92 C 952.21 416.85 956.4 414.78 957.8 414.32 C 959.21 413.85 961.34 412.84 962.55 412.08 C 963.76 411.31 966.1 409.97 967.75 409.09 C 970.72 407.51 974.06 403.79 976.13 399.74 C 977.34 397.38 982.02 393.27 984.62 392.27 C 987.55 391.15 988.39 391.31 996.29 394.49 C 1003.41 397.37 1008.05 397.76 1016.5 396.2 C 1018.84 395.76 1023.11 395.2 1026 394.95 C 1028.89 394.7 1034.17 394.24 1037.75 393.91 C 1045.4 393.22 1061.56 393.09 1067.25 393.68 C 1083.37 395.34 1099.7 401.76 1108.84 410.05 C 1110.63 411.67 1112.35 413 1112.66 413 C 1113.92 413 1120.95 421.22 1125.28 427.75 C 1130.34 435.4 1130.99 437.06 1133 447.56 C 1134.42 454.93 1133.79 469.43 1131.75 476.5 C 1131.32 478.01 1130.55 480.78 1130.05 482.66 C 1129.56 484.53 1128.67 486.67 1128.09 487.41 C 1127.51 488.15 1126.03 490.58 1124.8 492.81 C 1122.65 496.72 1118.48 503.44 1116.64 505.98 C 1116.15 506.65 1114.51 509.04 1112.99 511.3 C 1108.98 517.28 1093.82 533.34 1088.29 537.49 C 1085.79 539.37 1082.85 541.84 1081.75 542.99 C 1080.65 544.14 1078.06 546.38 1076 547.97 C 1073.94 549.56 1071.38 551.69 1070.31 552.71 C 1069.24 553.73 1066.76 555.65 1064.81 556.98 C 1062.85 558.3 1060.58 560.12 1059.75 561 C 1058.28 562.57 1053.32 566.21 1048.45 569.29 C 1047.11 570.14 1045.62 571.16 1045.13 571.57 C 1041.81 574.33 1013.52 589.06 1006.25 591.8 C 1004.33 592.53 1001.72 593.77 1000.46 594.56 C 999.19 595.35 997.99 596 997.77 596 C 997.55 596 995.65 596.78 993.53 597.73 C 991.42 598.69 988.47 599.71 986.97 600.01 C 985.47 600.31 982.56 601.31 980.5 602.24 C 978.44 603.17 974.84 604.3 972.5 604.76 C 970.16 605.22 965.55 606.39 962.25 607.36 C 952.11 610.35 946.15 611.52 938.69 611.98 C 930.3 612.5 929.93 612.81 926.05 622.75 C 924.98 625.5 923.06 630 921.8 632.75 C 920.54 635.5 919.5 638.06 919.5 638.44 C 919.5 638.82 918.95 640.39 918.27 641.94 C 917.6 643.48 916.23 646.87 915.23 649.47 C 914.23 652.07 912.34 656.45 911.01 659.22 C 906.21 669.28 904.74 672.89 901.51 682.5 C 900.17 686.49 897.91 692.34 896.48 695.5 C 895.06 698.66 893.27 703.05 892.51 705.25 C 891.75 707.45 889.06 714.65 886.53 721.25 C 883.99 727.85 881.46 734.71 880.89 736.5 C 876.95 748.86 873.11 754.39 866.82 756.72 C 865.49 757.22 863.69 758.24 862.82 758.99 C 860.02 761.42 858.03 761.95 854.75 761.14 Z M 681.75 749.52 C 680.92 749.3 678.74 749.09 676.91 749.06 C 675.07 749.03 670.8 748.33 667.42 747.5 C 664.04 746.67 660.92 746 660.49 746 C 658.16 746 644.01 739.46 641.5 737.22 C 640.81 736.61 639.35 735.65 638.25 735.09 C 635.95 733.92 629.37 727.31 627.23 724 C 626.42 722.76 625.15 720.96 624.4 720 C 623.65 719.04 621.96 715.89 620.65 713 C 618.26 707.75 618.26 707.75 618.26 697.75 C 618.25 687.75 618.25 687.75 620.13 682.25 C 625.17 667.53 631.05 658.82 641.21 651 C 642.82 649.76 644.95 648.07 645.94 647.23 C 651.95 642.19 666.82 636 672.91 636 C 678.58 636 685.01 637.78 686.26 639.69 C 687.39 641.43 687.35 641.48 676.75 652 C 671.63 657.09 666.51 662.6 665.38 664.25 C 664.25 665.9 662.79 667.9 662.13 668.71 C 660.45 670.74 656.79 678.2 655.82 681.58 C 654.74 685.3 654.73 693.18 655.8 696.85 C 657.12 701.37 662.22 705.86 669.28 708.68 C 677.49 711.97 701.32 711.61 711.91 708.05 C 714.3 707.24 718.29 706.02 720.78 705.33 C 729.38 702.94 740.32 696.69 746.69 690.54 C 751.16 686.23 756.55 678.87 757.22 676.17 C 757.42 675.39 758.22 673.27 759.01 671.47 C 760.85 667.28 762.15 661.01 761.85 657.78 C 760.77 646.22 760.53 644.95 758.7 640.86 C 755.8 634.38 751.5 625.94 750 623.75 C 749.25 622.65 748.21 621.06 747.69 620.21 C 746.15 617.67 735.76 602.02 733.11 598.25 C 731.76 596.33 729.13 592.27 727.26 589.25 C 725.4 586.23 722.69 581.95 721.25 579.75 C 719.81 577.55 718.04 574.62 717.3 573.25 C 716.56 571.88 715.42 570.01 714.76 569.1 C 714.1 568.19 713.18 566.28 712.72 564.85 C 712.26 563.42 711.12 560.85 710.17 559.13 C 708.35 555.82 704.23 544.57 702.25 537.5 C 699.03 526.01 699.1 513.59 702.44 501.98 C 703.93 496.79 706.3 490.39 707.44 488.47 C 708.02 487.49 708.91 485.46 709.43 483.97 C 712.34 475.49 716.22 469.85 728.27 456.58 C 729.93 454.75 731.99 452.24 732.84 451 C 733.7 449.76 736.27 446.99 738.57 444.83 C 740.87 442.68 743.88 439.84 745.25 438.54 C 746.62 437.23 748.76 435.47 750 434.63 C 751.24 433.79 752.92 432.38 753.75 431.49 C 754.58 430.61 757.27 428.37 759.75 426.51 C 762.23 424.65 764.7 422.63 765.25 422.01 C 765.8 421.4 767.05 420.48 768.04 419.98 C 769.02 419.48 771.08 418.05 772.61 416.8 C 774.14 415.55 776.73 413.75 778.37 412.79 C 780 411.83 781.64 410.68 782.02 410.23 C 782.39 409.78 786.84 407.39 791.91 404.92 C 796.98 402.45 801.95 399.89 802.96 399.22 C 804.93 397.91 808.19 396.54 816.75 393.42 C 822.04 391.49 823.71 390.92 832 388.27 C 834.06 387.61 838.67 386.6 842.25 386.03 C 845.83 385.46 849.84 384.77 851.16 384.5 C 855.76 383.55 862.7 384.83 867.28 387.47 C 868.13 387.96 869.93 388.73 871.28 389.18 C 875 390.42 876.31 391.49 880.04 396.33 C 887.44 405.91 887.18 405.42 891.29 417 C 893.5 423.22 893.56 431.26 891.48 445.76 C 889.55 459.17 879.48 484.82 872.9 493.08 C 871.44 494.91 869.24 497.83 868 499.55 C 866.76 501.28 864.66 503.94 863.33 505.47 C 861.99 507 860.5 509.04 860 510 C 858.72 512.48 846.71 523.7 842.34 526.51 C 841.19 527.25 839.41 528.65 838.39 529.63 C 835.45 532.43 832.49 533.17 825.83 532.77 C 822.76 532.58 818.1 532.39 815.46 532.34 C 808.32 532.21 806.57 530.6 805.76 523.43 C 805.19 518.39 807.13 514.93 815.84 505.52 C 817.82 503.38 820.45 500.07 821.68 498.15 C 822.92 496.24 824.32 494.36 824.8 493.96 C 825.28 493.57 826.98 491.23 828.58 488.75 C 830.17 486.27 832.13 483.35 832.94 482.25 C 833.74 481.15 835.4 478.23 836.64 475.75 C 837.88 473.27 839.39 470.8 840 470.25 C 841.51 468.88 843.21 465.79 844.26 462.5 C 844.74 460.99 845.76 458.51 846.51 457 C 851.66 446.65 854.26 434.48 852.3 429.8 C 851.52 427.92 848.95 425.8 846.86 425.3 C 844.82 424.82 834.24 427.32 831.25 428.99 C 829.88 429.75 827.86 430.67 826.76 431.02 C 823.42 432.08 807.44 440.37 805.79 441.88 C 804.04 443.51 801.03 445.78 798.71 447.25 C 797.84 447.8 796.36 448.88 795.44 449.66 C 794.51 450.43 791.88 452.45 789.59 454.16 C 781.21 460.4 780.03 461.31 776.47 464.25 C 772.37 467.63 762.5 477.4 762.5 478.06 C 762.5 478.3 761.62 479.43 760.55 480.57 C 759.48 481.71 757.63 484.35 756.45 486.45 C 755.27 488.54 753.8 490.86 753.19 491.62 C 749.53 496.12 745.64 505.66 743.97 514.25 C 743.06 518.97 743.05 519.51 743.78 523.93 C 744.79 529.96 747.53 538.12 750.35 543.5 C 751.57 545.84 753.11 548.76 753.75 550 C 754.4 551.24 755.87 554.27 757.03 556.75 C 758.19 559.23 760.04 562.71 761.15 564.5 C 768.87 576.98 772.32 582.34 773.85 584.25 C 774.5 585.08 776.54 588 778.37 590.75 C 780.2 593.5 782.39 596.65 783.22 597.75 C 784.06 598.86 785.88 601.74 787.25 604.16 C 788.62 606.59 790.63 609.96 791.7 611.66 C 796.28 618.89 801.49 630.02 803.28 636.37 C 803.73 637.95 804.45 640.38 804.89 641.75 C 805.9 644.88 806.11 668.54 805.17 673.01 C 803.84 679.36 799.3 691.28 795.88 697.42 C 793.2 702.24 785.98 710.04 777.45 717.35 C 775.14 719.33 772.06 721.98 770.61 723.23 C 769.15 724.48 766.64 726.17 765.02 726.99 C 763.4 727.81 761.94 728.69 761.78 728.95 C 761.26 729.79 744.43 737.86 738.75 740 C 735.73 741.13 732.24 742.47 731 742.97 C 725.84 745.06 711.57 748.41 705 749.08 C 698.85 749.71 683.51 750 681.75 749.52 Z M 1116.25 749.02 C 1114.05 748.81 1111.12 748.18 1109.75 747.62 C 1108.38 747.05 1105.22 745.99 1102.75 745.25 C 1096.28 743.34 1095.93 743.18 1092.43 740.45 C 1090.68 739.09 1088.12 737.11 1086.75 736.05 C 1080.31 731.08 1074.58 721.81 1072.24 712.58 C 1069.13 700.33 1068 687.48 1069.46 680.85 C 1069.72 679.69 1070.17 677.06 1070.48 675 C 1071.71 666.71 1072.16 664.31 1074.55 653.5 C 1077.82 638.67 1077.31 640.47 1082.25 626.25 C 1084.64 619.38 1087.15 612.06 1087.84 610 C 1089.26 605.74 1090.37 603.07 1093.93 595.25 C 1096.85 588.83 1098.62 584.55 1099.51 581.75 C 1099.86 580.65 1101.77 576.49 1103.75 572.5 C 1105.74 568.51 1107.53 564.69 1107.74 564 C 1107.94 563.31 1108.76 561.72 1109.55 560.46 C 1110.34 559.21 1111.25 557.41 1111.57 556.46 C 1112.15 554.72 1112.62 553.89 1118.96 543.16 C 1120.95 539.81 1123.02 535.88 1123.57 534.41 C 1124.13 532.95 1124.99 531.3 1125.48 530.75 C 1125.98 530.2 1126.78 528.96 1127.27 528 C 1127.76 527.04 1128.55 525.69 1129.03 525 C 1131.45 521.52 1140.91 506.86 1142.47 504.17 C 1145.03 499.75 1148.17 495.36 1152.22 490.55 C 1154.16 488.25 1156.88 484.83 1158.25 482.96 C 1163.32 476.08 1164.97 474.11 1167.02 472.48 C 1168.18 471.57 1170.14 469.23 1171.38 467.28 C 1172.62 465.34 1175.59 461.72 1177.98 459.23 C 1182.58 454.47 1183 453.6 1183 448.99 C 1183 446.85 1182.81 446.45 1181.23 445.17 C 1175.09 440.23 1174.88 439.96 1175.12 437.46 C 1175.33 435.25 1178.96 429 1180.03 429 C 1180.24 429 1181.09 427.93 1181.91 426.62 C 1184 423.31 1186.49 420.88 1192.53 416.25 C 1195.4 414.05 1199.25 410.84 1201.1 409.12 C 1202.95 407.41 1204.67 406 1204.93 406 C 1205.19 406 1206.76 404.98 1208.42 403.73 C 1210.08 402.49 1213.53 400.27 1216.09 398.81 C 1218.65 397.35 1221.54 395.65 1222.5 395.04 C 1227.64 391.75 1230.48 390.42 1234.3 389.52 C 1236.61 388.97 1239.36 388.08 1240.39 387.55 C 1246.01 384.69 1259.81 382.01 1268.96 382 C 1280.81 382 1284.8 383.08 1295.25 389.15 C 1301.99 393.06 1311.33 403.81 1314.54 411.35 C 1315.1 412.67 1316.44 415.23 1317.53 417.03 C 1319.13 419.69 1319.84 421.77 1321.27 428.03 C 1323.05 435.75 1323.05 435.75 1322.87 451.75 C 1322.73 463.46 1322.46 469.23 1321.84 473.25 C 1321.38 476.27 1320.75 480.55 1320.43 482.75 C 1319.63 488.4 1317.18 499.74 1316.46 501.07 C 1316.13 501.69 1315 505.47 1313.95 509.47 C 1311.72 517.93 1308.97 526.99 1307.86 529.5 C 1307.44 530.46 1306.72 532.71 1306.26 534.5 C 1305.47 537.57 1303.89 541.51 1300.46 549 C 1299.64 550.79 1298.55 553.71 1298.03 555.5 C 1296.79 559.83 1294.91 564.19 1292.78 567.74 C 1291.82 569.33 1290.66 571.9 1290.22 573.43 C 1289.77 574.97 1289 576.8 1288.51 577.49 C 1288.02 578.18 1286.56 580.89 1285.25 583.5 C 1283.04 587.94 1282.22 589.41 1277.79 596.88 C 1276.86 598.46 1275.7 600.77 1275.22 602 C 1274.74 603.24 1273.95 604.7 1273.47 605.25 C 1272.99 605.8 1271.36 608.39 1269.84 611 C 1268.33 613.61 1266.63 616.42 1266.07 617.25 C 1265.51 618.08 1264.23 620.21 1263.24 622 C 1260.26 627.36 1258.81 629.75 1257.59 631.29 C 1256.95 632.09 1255.26 634.49 1253.84 636.63 C 1250.53 641.58 1244.57 649.8 1241.15 654.1 C 1239.69 655.95 1238 658.31 1237.4 659.35 C 1236.79 660.4 1234.94 662.89 1233.28 664.9 C 1231.61 666.91 1229.18 669.83 1227.88 671.4 C 1226.58 672.97 1224.46 675.71 1223.16 677.5 C 1221.87 679.29 1219.56 682.13 1218.03 683.81 C 1216.5 685.49 1213.79 688.59 1212 690.7 C 1204.88 699.11 1188.98 715.3 1184 719.2 C 1180.68 721.8 1175.08 726.07 1172.4 728.03 C 1171.11 728.98 1168.36 731.06 1166.29 732.66 C 1151.09 744.41 1132.39 750.52 1116.25 749.02 Z M 1277.95 747.75 C 1269.81 744.25 1264.63 739.34 1260.05 730.75 C 1256.67 724.44 1257.04 720.36 1261.8 711.63 C 1263.06 709.33 1264.73 705.6 1265.51 703.35 C 1270.26 689.78 1272.82 683.39 1275.04 679.58 C 1275.58 678.66 1277.15 675.06 1278.53 671.58 C 1279.92 668.1 1282.14 662.89 1283.47 660 C 1284.81 657.11 1286.85 652.61 1288.01 650 C 1289.17 647.39 1291.53 642.33 1293.26 638.75 C 1294.98 635.17 1297.45 629.89 1298.74 627 C 1300.03 624.11 1302.62 618.71 1304.49 615 C 1313.16 597.84 1315.13 593.78 1315.98 591.3 C 1316.49 589.84 1317.5 587.69 1318.24 586.51 C 1318.98 585.34 1320.57 582.22 1321.76 579.58 C 1322.96 576.94 1324.66 573.65 1325.53 572.26 C 1327.39 569.3 1338.57 548.46 1340.39 544.53 C 1341.09 543.04 1342.77 540 1344.13 537.78 C 1345.5 535.57 1347.85 531.27 1349.36 528.25 C 1350.88 525.23 1352.85 521.51 1353.74 520 C 1354.63 518.49 1357.22 513.76 1359.49 509.5 C 1361.76 505.24 1364.3 500.76 1365.14 499.54 C 1365.98 498.32 1368.91 493.03 1371.65 487.79 C 1374.38 482.54 1377.02 477.69 1377.5 477 C 1377.98 476.31 1379.49 473.39 1380.85 470.5 C 1382.22 467.61 1384.5 463.48 1385.92 461.31 C 1387.34 459.14 1388.5 457.09 1388.5 456.74 C 1388.5 456.39 1390.92 452.38 1393.88 447.84 C 1396.83 443.29 1400.6 437.27 1402.25 434.46 C 1405.86 428.3 1408.16 424.52 1410.5 420.89 C 1414.52 414.65 1415.2 413.56 1417.48 409.61 C 1418.8 407.33 1420.21 405.08 1420.63 404.61 C 1421.05 404.14 1422.79 401.39 1424.5 398.5 C 1426.21 395.61 1427.99 392.8 1428.46 392.25 C 1428.93 391.7 1430.31 389.56 1431.52 387.5 C 1434.87 381.81 1442.23 374.65 1445.59 373.83 C 1446.33 373.65 1448.11 372.77 1449.53 371.88 C 1453.19 369.61 1454.99 369.73 1458.61 372.46 C 1462.91 375.71 1462.94 376.44 1459.24 385 C 1453.21 398.95 1452.37 402.36 1452.05 414.25 C 1451.78 424.3 1451.66 425.41 1450.68 427.07 C 1450.09 428.07 1447.98 432.34 1445.99 436.57 C 1439.69 449.98 1436.9 455.55 1435.22 458.05 C 1434.31 459.39 1433.1 461.76 1432.52 463.32 C 1431.93 464.88 1431.06 466.74 1430.58 467.45 C 1430.1 468.17 1428.34 471.56 1426.66 475 C 1424.99 478.44 1421.21 486.2 1418.26 492.25 C 1415.31 498.3 1411.97 505.16 1410.84 507.5 C 1409.71 509.84 1407.34 514.11 1405.58 517 C 1403.81 519.89 1402.04 523.04 1401.63 524 C 1401.23 524.96 1399.37 528.34 1397.51 531.5 C 1395.65 534.66 1391.08 543.1 1387.36 550.25 C 1383.64 557.4 1379.64 564.94 1378.48 567 C 1377.31 569.06 1374.8 573.77 1372.9 577.46 C 1371.01 581.14 1369 584.8 1368.44 585.59 C 1367.88 586.38 1366.87 588.41 1366.2 590.12 C 1365.54 591.82 1364.45 594.04 1363.78 595.04 C 1363.12 596.05 1361.09 599.77 1359.27 603.31 C 1357.45 606.85 1354.96 611.55 1353.74 613.75 C 1352.51 615.95 1351.08 618.88 1350.56 620.25 C 1350.03 621.62 1348.38 625.23 1346.88 628.25 C 1342.32 637.45 1332.43 656.72 1332 657.25 C 1331.77 657.52 1330.97 659.33 1330.21 661.25 C 1329.45 663.17 1328.54 665.2 1328.2 665.75 C 1326.89 667.85 1321.56 680.45 1320.31 684.41 C 1318.68 689.58 1318.67 690.72 1320.29 692.33 C 1321.56 693.61 1321.6 693.61 1327.41 693.28 C 1331.33 693.05 1335.09 692.45 1338.85 691.47 C 1341.93 690.66 1345.36 690 1346.47 690 C 1348.54 690 1352.41 689.48 1360.25 688.14 C 1362.72 687.71 1366.49 687.17 1368.62 686.93 C 1370.76 686.69 1374.36 686.27 1376.62 685.99 C 1386.45 684.76 1389.59 684.42 1395.25 683.96 C 1414.33 682.41 1421.26 682.97 1427.85 686.59 C 1431.85 688.78 1432.54 689.58 1432.15 691.59 C 1431.86 693.1 1433.84 694.5 1436.25 694.5 C 1437.57 694.5 1440 692.53 1440 691.46 C 1440 691.14 1440.66 689.5 1441.47 687.81 C 1443.21 684.19 1445.3 678.86 1445.8 676.75 C 1446 675.92 1447.27 672.33 1448.62 668.75 C 1449.98 665.17 1452.07 659.28 1453.27 655.64 C 1454.47 652.01 1455.82 648.48 1456.27 647.79 C 1457.13 646.48 1458.85 642.19 1462.01 633.5 C 1464.41 626.92 1466.24 622.33 1467.5 619.75 C 1468.03 618.65 1469.39 615.39 1470.5 612.5 C 1472.64 606.95 1473.36 605.22 1476.22 598.69 C 1477.2 596.45 1478 594.45 1478 594.25 C 1478 594.04 1478.75 592.38 1479.68 590.56 C 1480.6 588.74 1481.64 586.35 1481.99 585.25 C 1482.34 584.15 1483.4 581.86 1484.34 580.15 C 1487.69 574.11 1488.96 565.5 1487.46 559.02 C 1486.78 556.08 1488.25 545.98 1489.84 542.63 C 1490.99 540.2 1497.34 533.86 1499.96 532.52 C 1507.08 528.89 1508.35 527.56 1511.78 520.18 C 1513.04 517.47 1514.51 514.46 1515.05 513.5 C 1517.16 509.77 1520.57 502.04 1523.55 494.28 C 1524.7 491.27 1526.38 487.85 1527.28 486.67 C 1528.18 485.5 1529.39 483.23 1529.97 481.64 C 1531.12 478.5 1533.1 474.55 1534.62 472.37 C 1535.15 471.6 1536.13 469.59 1536.79 467.89 C 1537.46 466.19 1539.13 463.08 1540.51 460.98 C 1541.89 458.88 1543.78 455.34 1544.7 453.11 C 1545.63 450.89 1546.83 448.43 1547.38 447.66 C 1548.64 445.88 1551.92 439.37 1552.77 436.96 C 1553.12 435.95 1554.19 434.1 1555.15 432.85 C 1559.48 427.17 1559.96 421.86 1556.7 415.64 C 1553.37 409.28 1553.33 407.86 1556.17 398.93 C 1558.63 391.17 1559.13 390.41 1563 388.5 C 1564.24 387.89 1566.38 386.52 1567.77 385.47 C 1569.15 384.41 1571.93 382.88 1573.94 382.06 C 1575.95 381.24 1577.97 380.25 1578.42 379.85 C 1578.88 379.45 1580.64 378.52 1582.34 377.76 C 1585.74 376.26 1586.69 375.38 1588.67 371.91 C 1590.4 368.87 1593.1 366.68 1596.42 365.63 C 1598.99 364.82 1599.22 364.83 1603.42 365.91 C 1608.76 367.29 1613.31 367.32 1618.68 366.01 C 1626.97 363.99 1633.36 362.54 1637.5 361.75 C 1639.84 361.31 1643.21 360.59 1645 360.16 C 1646.79 359.74 1650.84 358.98 1654 358.49 C 1684.62 353.71 1681.94 353.99 1697.19 354 C 1704.86 354 1712.62 354.24 1714.44 354.52 C 1723.49 355.96 1728.7 357.68 1730.66 359.88 C 1731.16 360.45 1731.75 362.25 1732 363.98 C 1732.35 366.48 1732.84 367.6 1734.53 369.79 C 1736.96 372.94 1737.13 374.36 1735.33 376.5 C 1732.71 379.61 1732.21 386.43 1734.43 388.65 C 1736.61 390.83 1746.6 390.25 1754.25 387.51 C 1755.62 387.02 1758.1 386.34 1759.75 386 C 1761.4 385.66 1763.6 384.95 1764.64 384.42 C 1765.68 383.9 1769.06 382.95 1772.14 382.32 C 1775.23 381.69 1778.47 380.79 1779.36 380.33 C 1780.24 379.87 1783.93 378.81 1787.56 377.97 C 1791.18 377.13 1795.07 375.97 1796.2 375.39 C 1797.45 374.74 1799.71 374.2 1802 374 C 1807.1 373.56 1818.55 371.25 1839.5 366.44 C 1841.84 365.9 1845.93 365.03 1848.59 364.49 C 1851.26 363.96 1854.86 363.2 1856.59 362.81 C 1858.33 362.42 1861.33 361.84 1863.25 361.53 C 1865.17 361.22 1868.21 360.63 1870 360.22 C 1871.79 359.81 1875.95 359.26 1879.25 359.01 C 1882.55 358.75 1887.84 358.06 1891 357.48 C 1896.54 356.47 1899.41 356.08 1910.25 354.92 C 1917.48 354.14 1946.81 353.8 1949.06 354.47 C 1952.06 355.35 1955 358.97 1955 361.76 C 1955 364.71 1955.9 366.39 1958.72 368.7 C 1961.53 371 1961.69 372.5 1959.43 375.31 C 1958.56 376.38 1956.86 379.34 1955.64 381.89 C 1954.42 384.44 1952.93 386.85 1952.34 387.24 C 1949.9 388.83 1944.42 389.82 1931.75 390.96 C 1929 391.2 1923.83 391.98 1920.25 392.67 C 1916.67 393.37 1910.71 394.41 1907 395 C 1903.29 395.58 1897.55 396.65 1894.25 397.36 C 1890.95 398.08 1886.67 398.83 1884.75 399.04 C 1882.83 399.25 1879.11 399.91 1876.5 400.51 C 1873.89 401.11 1869.97 401.79 1867.8 402.03 C 1860.52 402.8 1859.13 404.37 1851.53 420.5 C 1850.68 422.29 1849.66 424.37 1849.25 425.12 C 1847.57 428.21 1846.93 429.48 1844.53 434.5 C 1843.15 437.39 1841.46 440.76 1840.78 442 C 1839.15 444.93 1835 454.16 1835 454.84 C 1835 455.13 1834.58 455.9 1834.08 456.56 C 1833.13 457.78 1827.29 469.12 1824.92 474.33 C 1821.24 482.43 1814.16 496.97 1813.12 498.57 C 1812.47 499.57 1811.3 502.05 1810.52 504.07 C 1807.91 510.8 1806.44 514.05 1804.96 516.39 C 1804.16 517.66 1803.5 518.95 1803.5 519.26 C 1803.5 519.57 1802.46 521.94 1801.2 524.54 C 1799.93 527.13 1798.23 531.05 1797.42 533.25 C 1796.61 535.45 1795.43 538.04 1794.79 539.01 C 1792.94 541.84 1791.69 544.57 1791.04 547.25 C 1790.7 548.62 1789.99 550.54 1789.46 551.5 C 1788.93 552.46 1788.06 554.49 1787.53 556 C 1785.27 562.43 1782.98 568.1 1781.84 570.11 C 1781.16 571.28 1780.22 573.49 1779.74 575 C 1779.26 576.51 1778.55 578.12 1778.15 578.58 C 1777.42 579.42 1775.09 585.3 1772.45 592.98 C 1771.65 595.31 1770.47 598.01 1769.83 598.98 C 1769.19 599.95 1768.25 601.88 1767.75 603.25 C 1767.24 604.62 1766.67 605.98 1766.47 606.25 C 1766.27 606.52 1765.29 608.77 1764.29 611.25 C 1763.29 613.73 1762.05 616.54 1761.55 617.5 C 1761.04 618.46 1760.23 620.49 1759.74 622 C 1759.25 623.51 1757.99 626.64 1756.93 628.94 C 1755.87 631.25 1754.76 634.06 1754.46 635.19 C 1754.16 636.32 1753.61 637.92 1753.23 638.75 C 1752.02 641.43 1749.13 649.16 1748.02 652.71 C 1747.42 654.62 1746.46 657.1 1745.89 658.21 C 1745.32 659.33 1744.11 662.39 1743.21 665 C 1742.3 667.61 1740.96 671.33 1740.23 673.25 C 1739.49 675.17 1738.47 678.27 1737.95 680.12 C 1737.43 681.97 1736.23 685.35 1735.29 687.62 C 1734.35 689.9 1733.11 693.54 1732.54 695.72 C 1731.44 699.9 1730.58 702.26 1724.9 716.66 C 1720.39 728.07 1719.53 729.12 1713.5 730.49 C 1711.99 730.84 1709.25 731.77 1707.42 732.56 C 1701.94 734.93 1697.68 734.23 1695.24 730.55 C 1694.53 729.47 1692.78 728.05 1690.9 727 C 1688 725.39 1687.68 725.03 1686.87 722.61 C 1684.99 716.93 1686.05 708.68 1690.58 693.75 C 1691.42 691 1692.63 686.78 1693.28 684.38 C 1693.94 681.98 1694.81 679.35 1695.23 678.53 C 1695.66 677.72 1696 676.54 1696 675.93 C 1696 674.41 1705.93 644.39 1708.46 638.25 C 1711.26 631.46 1713.14 626.5 1713.79 624.15 C 1714.19 622.72 1716.11 617.66 1718.06 612.9 C 1720.01 608.14 1722.36 602.11 1723.3 599.5 C 1724.24 596.89 1725.45 593.74 1725.99 592.5 C 1726.54 591.26 1728.32 586.88 1729.95 582.75 C 1731.58 578.62 1734.19 572.21 1735.75 568.5 C 1737.31 564.79 1739.22 559.84 1739.98 557.5 C 1740.75 555.16 1742.1 551.56 1742.97 549.5 C 1745.82 542.82 1751.54 528.86 1753.22 524.5 C 1754.12 522.16 1756.25 517.48 1757.95 514.1 C 1759.64 510.72 1761.61 506.11 1762.32 503.85 C 1763.04 501.6 1764.04 499.15 1764.56 498.42 C 1765.08 497.69 1765.5 496.91 1765.49 496.67 C 1765.49 496.22 1772.8 480.75 1775.97 474.5 C 1777.02 472.44 1778.16 469.85 1778.51 468.75 C 1778.86 467.65 1781.15 462.73 1783.6 457.82 C 1786.06 452.9 1788.64 447.28 1789.34 445.32 C 1791.09 440.47 1793.65 435.46 1795.02 434.25 C 1797.76 431.81 1799.12 423.83 1797.25 421.15 C 1795.8 419.07 1789.28 418.32 1787.27 419.99 C 1785.9 421.12 1780.18 422.66 1768.5 425.04 C 1761.76 426.41 1755.53 427.85 1754.64 428.25 C 1752.89 429.03 1742.61 431.67 1739.03 432.26 C 1737.81 432.46 1735.56 433.05 1734.03 433.59 C 1720.15 438.4 1710.93 435.75 1707.28 425.89 C 1705.43 420.9 1705.57 419.59 1708.7 413.24 C 1711.41 407.73 1713.18 405.55 1717.65 402.24 C 1720.12 400.42 1721 398.65 1721 395.5 C 1721 389.48 1716.41 388.82 1696.5 391.99 C 1690.67 392.92 1686.33 393.51 1682 393.97 C 1679.66 394.21 1674.94 395.13 1671.5 396 C 1661.73 398.48 1661.58 398.51 1655.47 398.96 C 1652.22 399.2 1647.63 399.94 1644.97 400.65 C 1642.37 401.35 1639.03 402.07 1637.53 402.27 C 1636.03 402.46 1633.56 403.05 1632.03 403.58 C 1628.54 404.78 1624.1 405.79 1620.37 406.23 C 1616.45 406.7 1613.51 408.89 1612.61 412.02 C 1610.65 418.89 1609.39 422.47 1608.75 423 C 1607.81 423.78 1602.81 433.17 1602.03 435.62 C 1601.7 436.64 1600.28 439.23 1598.89 441.37 C 1597.49 443.5 1593.98 449.75 1591.1 455.25 C 1588.22 460.75 1585.12 466.38 1584.22 467.75 C 1583.32 469.12 1582.42 470.81 1582.22 471.5 C 1582.02 472.19 1580.75 474.75 1579.39 477.19 C 1578.04 479.63 1576.4 482.83 1575.75 484.3 C 1575.1 485.77 1573.91 487.93 1573.1 489.11 C 1570.85 492.4 1567 500.63 1567 502.16 C 1567 506.25 1569.97 509 1574.4 509 C 1577.62 509 1583.6 507.7 1586.03 506.48 C 1588.3 505.33 1593.4 504 1595.57 504 C 1596.49 503.99 1599.72 503.4 1602.75 502.69 C 1610.12 500.94 1615.21 500.5 1631.63 500.19 C 1646.47 499.91 1649.32 500.23 1652.57 502.55 C 1654.37 503.83 1656 507.34 1656 509.93 C 1656 512.58 1656.92 514.35 1659.26 516.18 C 1661.35 517.82 1661.34 519.11 1659.22 521.62 C 1658.56 522.42 1657.28 524.55 1656.38 526.36 C 1653.32 532.56 1651.04 533.66 1636.5 536 C 1633.06 536.55 1626.65 537.66 1622.25 538.46 C 1617.85 539.26 1612.49 540.18 1610.34 540.5 C 1608.19 540.82 1603.91 541.73 1600.84 542.52 C 1597.77 543.31 1593.14 544.32 1590.56 544.77 C 1587.97 545.21 1585.3 545.79 1584.61 546.06 C 1583.91 546.32 1579.86 547.44 1575.6 548.54 C 1571.34 549.64 1567.45 550.76 1566.97 551.02 C 1566.48 551.28 1564.1 551.95 1561.67 552.5 C 1559.24 553.06 1556.18 553.97 1554.88 554.52 C 1553.58 555.07 1550.79 555.74 1548.68 556.01 C 1543.44 556.67 1540.88 558.2 1539.7 561.37 C 1539.21 562.68 1538.29 564.44 1537.67 565.28 C 1537.04 566.12 1535.49 569.16 1534.21 572.03 C 1530.08 581.35 1528.41 585.2 1527.41 587.72 C 1526.87 589.08 1526.03 590.77 1525.53 591.47 C 1525.04 592.17 1524.36 593.62 1524.01 594.67 C 1523.67 595.73 1522.55 598.43 1521.51 600.67 C 1520.48 602.92 1519.47 605.31 1519.26 606 C 1518.38 608.9 1515.32 616.47 1513.91 619.22 C 1512.16 622.62 1509.93 627.8 1508.19 632.5 C 1507.53 634.29 1506.32 637.1 1505.49 638.75 C 1503.5 642.73 1500.68 650.26 1500.24 652.75 C 1500.05 653.85 1499.02 656.39 1497.95 658.4 C 1494.25 665.38 1493 669.17 1493.01 673.41 C 1493.01 675.52 1493.18 677.5 1493.38 677.8 C 1494.93 680.12 1500.43 679.86 1508.73 677.05 C 1511.76 676.02 1515.6 674.9 1517.25 674.56 C 1518.9 674.21 1522.95 673.29 1526.25 672.51 C 1529.55 671.72 1533.83 670.81 1535.75 670.49 C 1537.67 670.17 1540.6 669.56 1542.25 669.15 C 1543.9 668.74 1547.61 667.98 1550.5 667.47 C 1553.39 666.96 1559.01 665.84 1563 664.98 C 1579.33 661.45 1603.36 659.86 1612.33 661.72 C 1620.69 663.45 1622.64 665.2 1620.71 669.26 C 1619.45 671.93 1619.91 673.05 1623 674.83 C 1630.83 679.36 1631.62 681.79 1626.6 685.9 C 1625.08 687.15 1623.91 688.72 1623 690.75 C 1620.59 696.11 1619.85 696.39 1599.42 699.51 C 1595.93 700.04 1591.43 700.8 1589.42 701.19 C 1587.4 701.59 1584.17 702.18 1582.25 702.51 C 1574.68 703.79 1563.92 706.02 1557.25 707.69 C 1553.4 708.66 1548.45 709.81 1546.25 710.25 C 1544.05 710.68 1540.11 711.68 1537.5 712.47 C 1534.89 713.25 1530.84 714.34 1528.5 714.89 C 1526.16 715.44 1523.12 716.34 1521.75 716.9 C 1520.38 717.46 1517.79 718.17 1516 718.49 C 1514.21 718.81 1509.38 720.19 1505.25 721.56 C 1501.12 722.93 1495.05 724.71 1491.75 725.52 C 1485.66 727.01 1480.08 729.04 1473.75 732.05 C 1468.19 734.69 1462.86 734.75 1455.52 732.23 C 1447.34 729.43 1445.3 728.04 1441.95 722.98 C 1436.36 714.53 1433.17 713.25 1428.25 717.48 C 1423.98 721.14 1420.22 722.15 1407.5 723.02 C 1403.79 723.28 1399.17 723.72 1397.25 724.01 C 1395.33 724.29 1391.5 724.74 1388.75 725 C 1375.98 726.19 1369.64 727.07 1365.75 728.19 C 1363.16 728.93 1359.61 729.57 1352.8 730.54 C 1350.63 730.84 1347.93 731.42 1346.8 731.82 C 1345.68 732.22 1343.07 732.87 1341 733.27 C 1331.65 735.09 1329.15 735.7 1325.42 737.06 C 1323.23 737.86 1319.82 738.74 1317.84 739.02 C 1312.45 739.78 1305.26 741.71 1300.23 743.75 C 1295.54 745.65 1283.71 749.01 1281.84 748.98 C 1281.24 748.97 1279.49 748.42 1277.95 747.75 Z M 2006.26 732.75 C 2005.08 732.02 2003.08 731.39 2001.35 731.19 C 1998.9 730.92 1997.99 730.51 1995.8 728.72 C 1991.66 725.35 1991.03 723.82 1989.48 713.25 C 1988.79 708.55 1989.12 683.76 1989.94 678.25 C 1990.89 671.96 1991.54 666.83 1992 662 C 1992.73 654.38 1993.43 648.49 1994.02 645 C 1994.32 643.21 1994.77 639.27 1995.02 636.25 C 1996.13 622.84 1997.35 612.92 1999 604 C 1999.28 602.49 1999.73 599.67 2000 597.75 C 2000.28 595.83 2000.98 592.45 2001.56 590.25 C 2002.62 586.24 2003.33 581.63 2003.84 575.41 C 2004.17 571.36 2002.96 568.72 2000 567.06 C 1997.69 565.76 1996.54 565.74 1991.06 566.94 C 1988.69 567.46 1985.3 568.15 1983.52 568.48 C 1981.74 568.81 1978.5 569.65 1976.3 570.34 C 1974.11 571.03 1970.9 571.8 1969.17 572.05 C 1967.43 572.29 1964.04 573.2 1961.63 574.06 C 1959.22 574.92 1955.9 575.82 1954.25 576.06 C 1946.95 577.14 1939.89 578.85 1931.5 581.57 C 1922.49 584.5 1920.92 585.46 1918.97 589.18 C 1918.08 590.87 1916.65 593.26 1915.79 594.5 C 1913.11 598.36 1909.36 604.92 1903.49 616.04 C 1901.38 620.04 1898.74 624.88 1897.63 626.79 C 1896.53 628.69 1894.44 632.5 1893 635.25 C 1891.55 638 1889.97 640.83 1889.47 641.53 C 1888.59 642.78 1884.81 649.9 1879 661.25 C 1876 667.12 1872.68 673.03 1869.89 677.5 C 1868.94 679.01 1867.86 681.04 1867.48 682 C 1867.1 682.96 1865.94 685.08 1864.89 686.71 C 1863.85 688.33 1862.54 691.18 1861.99 693.03 C 1861.44 694.87 1860.69 696.64 1860.31 696.95 C 1859.94 697.26 1859.01 698.92 1858.25 700.63 C 1855.11 707.75 1854.01 709.94 1851.66 713.75 C 1850.29 715.95 1848.86 718.27 1848.47 718.91 C 1847.34 720.72 1842.08 724.07 1838.76 725.08 C 1833.25 726.75 1831.55 726.27 1826.08 721.45 C 1824.74 720.27 1822.84 719.23 1821.09 718.73 C 1811.04 715.8 1811.29 709.15 1822.52 680.75 C 1823.72 677.73 1829.14 666.41 1834.57 655.6 C 1840 644.8 1844.7 635.12 1845.03 634.1 C 1845.36 633.08 1846.74 630.39 1848.1 628.12 C 1849.46 625.84 1851.15 622.58 1851.84 620.87 C 1852.54 619.15 1853.51 617.19 1853.99 616.5 C 1855.85 613.87 1857.89 609.15 1858.22 606.74 C 1858.9 601.75 1856.9 600 1850.49 600 C 1842.48 600 1837.49 597.14 1835.46 591.38 C 1834.83 589.59 1834.89 589.36 1836.9 585.51 C 1838.06 583.31 1839 581 1839.01 580.38 C 1839.03 578.39 1840.8 575.25 1842.93 573.42 C 1845.75 571.01 1857.61 565.14 1863.5 563.25 C 1865.01 562.76 1867.26 561.86 1868.5 561.24 C 1869.74 560.63 1871.54 559.96 1872.5 559.76 C 1873.46 559.56 1875.38 558.76 1876.75 557.98 C 1878.12 557.21 1881.48 555.86 1884.21 554.99 C 1889.82 553.19 1893.84 550.77 1895.21 548.38 C 1896.43 546.24 1899.27 541.75 1900.99 539.25 C 1901.75 538.15 1902.88 536.24 1903.5 535 C 1904.13 533.76 1905.18 532.1 1905.84 531.31 C 1906.51 530.51 1907.82 528.24 1908.76 526.26 C 1910.33 522.95 1918.47 509.98 1921.95 505.25 C 1922.76 504.15 1924.37 501.68 1925.53 499.75 C 1928.92 494.15 1933.18 487.95 1936.39 483.96 C 1938.03 481.92 1940.32 478.68 1941.49 476.75 C 1942.65 474.82 1944.12 472.69 1944.75 472 C 1945.38 471.31 1946.58 469.4 1947.41 467.75 C 1948.25 466.1 1949.96 463.4 1951.21 461.75 C 1952.46 460.1 1953.86 457.96 1954.32 457 C 1954.77 456.04 1955.78 454.52 1956.56 453.62 C 1957.34 452.72 1958.34 451.3 1958.77 450.45 C 1959.91 448.26 1962.88 444.4 1964.22 443.38 C 1964.85 442.9 1966.35 441.22 1967.54 439.63 C 1968.74 438.05 1970.75 435.62 1972.01 434.25 C 1973.27 432.88 1975.28 430.29 1976.47 428.5 C 1977.66 426.71 1978.9 425.02 1979.22 424.75 C 1980.22 423.9 1985 417.47 1985 416.98 C 1985 416.72 1986.11 415.28 1987.48 413.78 C 1988.84 412.27 1990.33 410.3 1990.8 409.4 C 1991.93 407.19 1995.77 402.89 2004.7 393.82 C 2008.8 389.65 2013.02 385.12 2014.07 383.75 C 2015.13 382.38 2016.87 380.12 2017.95 378.75 C 2020.48 375.5 2033.44 362.89 2037.22 360 C 2038.83 358.76 2041.19 356.83 2042.45 355.72 C 2050.29 348.78 2062.23 346.07 2070.82 349.29 C 2074.92 350.82 2076.88 352.59 2079.03 356.69 C 2079.92 358.37 2081.08 360.23 2081.61 360.83 C 2082.26 361.54 2083.01 364.05 2083.86 368.33 C 2085.13 374.75 2085.13 374.75 2084.09 380.75 C 2083.51 384.05 2082.8 388.32 2082.51 390.25 C 2082.22 392.18 2081.55 395.66 2081.02 398 C 2080.49 400.34 2079.57 404.84 2078.98 408 C 2078.38 411.16 2077.33 416 2076.65 418.75 C 2075.96 421.5 2075.22 426.34 2074.99 429.5 C 2074.53 435.84 2073.87 440.09 2073.06 442 C 2072.77 442.69 2072.18 445.39 2071.75 448 C 2071.32 450.61 2070.54 454.66 2070.01 457 C 2069.48 459.34 2068.36 464.96 2067.51 469.5 C 2063.84 489.24 2062.44 495.92 2060.64 502.25 C 2059.25 507.12 2059.23 513 2060.59 514.99 C 2062.48 517.76 2063.36 517.98 2072.5 517.99 C 2088.04 518.01 2098.98 521.2 2099.01 525.72 C 2099.01 526.56 2099.69 528.47 2100.51 529.95 C 2102.44 533.45 2102.39 534.43 2100.19 536.53 C 2098.56 538.08 2095.5 543.46 2095.5 544.77 C 2095.5 545.83 2091.69 548.93 2089.75 549.45 C 2081.2 551.74 2073.12 553.36 2067 554 C 2051.69 555.6 2051.21 555.93 2049.52 566.04 C 2048.96 569.45 2048.16 573.6 2047.76 575.25 C 2047.36 576.9 2047.03 579.35 2047.02 580.7 C 2047.01 582.04 2046.55 584.64 2046.01 586.46 C 2044.36 592.02 2043 599.43 2043 602.9 C 2043 606.33 2042.43 610.18 2041.19 615.2 C 2040.78 616.82 2040.23 619.75 2039.96 621.7 C 2039.69 623.65 2039.24 626.71 2038.97 628.5 C 2038.7 630.29 2038.25 633.89 2037.98 636.5 C 2037.71 639.11 2037.26 642.26 2036.99 643.5 C 2036.44 645.98 2035.7 650.16 2035 654.75 C 2034.75 656.4 2034.3 659.21 2033.99 661 C 2033.69 662.79 2033.24 666.39 2032.99 669 C 2031.91 680.08 2031.5 683.97 2031 687.75 C 2030.71 689.95 2030.26 693.89 2029.98 696.5 C 2029.71 699.11 2029.3 702.38 2029.06 703.75 C 2028.82 705.12 2028.37 707.88 2028.06 709.88 C 2025.71 725.11 2022.53 731 2016.64 731 C 2015.88 731 2013.82 731.68 2012.08 732.5 C 2008.31 734.28 2008.73 734.27 2006.26 732.75 Z M 1131.25 704.77 C 1145.86 697.8 1177.55 667.78 1186.96 652 C 1188.03 650.21 1189.78 647.74 1190.87 646.5 C 1197.8 638.58 1215.48 612.56 1217.44 607.4 C 1217.69 606.74 1218.44 605.53 1219.1 604.72 C 1221.97 601.19 1224.1 597.68 1228.6 589 C 1231.24 583.91 1234.23 578.4 1235.23 576.75 C 1236.97 573.88 1239.84 568.16 1245.52 556.25 C 1251.13 544.48 1253.43 539.51 1253.77 538.4 C 1253.96 537.77 1255.58 533.54 1257.36 529 C 1262.54 515.82 1267.4 500.87 1269.23 492.5 C 1270.16 488.24 1271.16 484.13 1271.45 483.36 C 1273.3 478.56 1274.5 467.13 1274.48 454.43 C 1274.45 433.29 1272.88 428.5 1265.95 428.5 C 1263.1 428.5 1262.94 428.58 1259.64 431.44 C 1257.77 433.05 1254.36 436.37 1252.04 438.81 C 1249.73 441.25 1242.19 448.99 1235.29 456 C 1218.2 473.36 1211.19 481.78 1193.23 506.5 C 1191.13 509.39 1186.62 516.02 1183.22 521.25 C 1176.65 531.32 1175.58 532.89 1171.98 537.71 C 1169.79 540.66 1165.5 547.52 1165.5 548.09 C 1165.5 548.25 1164.22 550.59 1162.66 553.31 C 1159.11 559.47 1153.76 569.61 1150.42 576.5 C 1149.02 579.39 1147.48 582.31 1147.01 583 C 1145.87 584.63 1138.03 601.74 1136.34 606.25 C 1134.97 609.94 1131.92 617.72 1129.4 624 C 1126.93 630.16 1121.64 646.08 1121.26 648.5 C 1121.07 649.74 1120.27 653.23 1119.5 656.25 C 1113.82 678.48 1113.75 678.87 1113.76 690 C 1113.76 703.63 1114.74 706.07 1120.75 707.53 C 1123.21 708.13 1125.46 707.54 1131.25 704.77 Z M 1855.31 698.62 C 1856.37 697.91 1857.59 694.86 1857.86 692.19 C 1858.13 689.55 1858.12 689.5 1856.83 689.5 C 1854.93 689.5 1853.91 691.4 1853.61 695.52 C 1853.36 699.04 1853.71 699.67 1855.31 698.62 Z M 969 562.27 C 978.85 558.71 1007.58 544.11 1013.26 539.78 C 1014.13 539.11 1017.29 537.21 1020.29 535.55 C 1026.89 531.9 1030.45 529.57 1041.37 521.76 C 1053.88 512.8 1072.7 493.88 1080.16 482.75 C 1088.12 470.87 1090.17 465.58 1090.21 456.75 C 1090.24 450.75 1090.24 450.75 1087.88 446.15 C 1085.8 442.1 1085.17 441.31 1082.6 439.57 C 1076.45 435.39 1068.1 433.28 1055.26 432.67 C 1041.85 432.03 1017.7 435.97 1009.88 440.07 C 1008.89 440.59 1007.32 443.5 1006.8 445.75 C 1006.19 448.39 1003.67 454.01 998.83 463.5 C 996.24 468.59 992.72 475.79 991.01 479.5 C 989.3 483.21 987.28 487.6 986.51 489.25 C 985.74 490.9 984.94 492.81 984.73 493.49 C 984.41 494.56 970.88 522.41 966.26 531.5 C 965.36 533.29 964.45 535.31 964.24 536 C 964.04 536.69 962.22 540.88 960.2 545.32 C 956.1 554.34 955.35 556.87 955.98 559.64 C 956.99 564.16 961.34 565.03 969 562.27 Z M 1970.54 527.5 C 1973.68 526.94 1977.54 526.03 1979.12 525.47 C 1982.65 524.21 1998.43 520.83 2003.52 520.24 C 2008.66 519.64 2009.42 518.41 2010.74 508.49 C 2012.55 494.94 2013.07 491.86 2014.75 484.75 C 2015.72 480.62 2017.19 474.1 2018.02 470.25 C 2018.85 466.4 2019.84 462.12 2020.24 460.75 C 2020.63 459.38 2021.42 455.44 2022 452 C 2022.58 448.56 2023.47 444.51 2023.98 443 C 2025.27 439.2 2025.69 436.67 2025.1 436.31 C 2024.24 435.78 2016.08 445.8 2009.25 455.77 C 2007.88 457.78 2005.79 460.73 2004.61 462.34 C 2001.28 466.88 1995.03 476.48 1993.72 479.06 C 1993.07 480.35 1990.67 483.73 1988.39 486.59 C 1986.11 489.44 1983.48 493.01 1982.55 494.51 C 1981.62 496.02 1979.46 499.4 1977.75 502.02 C 1976.03 504.64 1974.25 507.53 1973.78 508.44 C 1973.31 509.35 1971.54 512.01 1969.84 514.35 C 1968.14 516.7 1965.91 519.77 1964.89 521.18 C 1959.45 528.69 1960.04 529.34 1970.54 527.5 Z';

/** GASTRONOMIA em curvas, do próprio manual. */
const DESCRITIVO = 'M670.41 968Q657.6 968 646.76 963.7Q635.92 959.4 627.89 951.59Q619.87 943.78 615.43 933.32Q611 922.86 611 910.43Q611 897.99 615.43 887.53Q619.87 877.07 627.92 869.26Q635.98 861.45 646.82 857.15Q657.65 852.85 670.52 852.85Q682.85 852.85 693.39 856.74Q703.93 860.63 711.45 868.47L706.26 873.88Q698.8 866.64 689.93 863.53Q681.06 860.42 670.79 860.42Q659.76 860.42 650.36 864.2Q640.95 867.99 633.98 874.77Q627 881.56 623.19 890.64Q619.38 899.72 619.38 910.43Q619.38 921.08 623.19 930.16Q627 939.24 633.98 946.05Q640.95 952.86 650.33 956.65Q659.71 960.43 670.74 960.43Q680.79 960.43 689.82 957.35Q698.85 954.27 706.2 947.13L711.01 953.46Q703.28 960.7 692.69 964.35Q682.09 968 670.41 968ZM711.01 953.46 703.01 952.43V910.86H711.01ZM728.31 967.19 780.54 853.66H788.81L841.08 967.19H832.11L782.86 858.8H786.43L737.18 967.19ZM747.45 935.29 750.21 928.27H818.11L820.92 935.29ZM891.47 968Q878.87 968 867.57 963.68Q856.27 959.35 850.17 952.65L853.9 946.38Q859.68 952.43 869.79 956.57Q879.9 960.7 891.36 960.7Q902.71 960.7 909.9 957.73Q917.09 954.76 920.55 949.7Q924.01 944.65 924.01 938.48Q924.01 931.24 920.17 926.83Q916.34 922.43 910.01 919.86Q903.69 917.29 896.17 915.51Q888.66 913.72 881.09 911.7Q873.52 909.67 867.2 906.4Q860.87 903.13 857.03 897.53Q853.19 891.94 853.19 882.96Q853.19 874.96 857.44 868.12Q861.68 861.28 870.55 857.07Q879.41 852.85 893.36 852.85Q902.77 852.85 911.96 855.61Q921.15 858.36 927.69 863.12L924.5 869.77Q917.47 864.85 909.25 862.5Q901.04 860.15 893.41 860.15Q882.49 860.15 875.36 863.23Q868.22 866.31 864.84 871.39Q861.46 876.47 861.46 882.8Q861.46 890.15 865.3 894.56Q869.14 898.96 875.47 901.5Q881.79 904.05 889.36 905.86Q896.93 907.67 904.44 909.72Q911.96 911.78 918.28 915.02Q924.61 918.26 928.45 923.75Q932.28 929.24 932.28 938.05Q932.28 946 927.96 952.84Q923.63 959.67 914.58 963.84Q905.52 968 891.47 968ZM982.13 967.19V861.07H941.26V853.66H1031.32V861.07H990.45V967.19ZM1051.71 967.19V853.66H1092.47Q1113.82 853.66 1125.99 863.74Q1138.15 873.83 1138.15 891.88Q1138.15 903.78 1132.66 912.32Q1127.17 920.86 1116.96 925.43Q1106.74 930 1092.47 930H1056.3L1060.03 926.16V967.19ZM1130.47 967.19 1101.06 925.99H1110.42L1139.88 967.19ZM1060.03 926.59 1056.3 922.7H1092.47Q1110.69 922.7 1120.23 914.59Q1129.77 906.48 1129.77 891.88Q1129.77 877.12 1120.23 869.1Q1110.69 861.07 1092.47 861.07H1056.3L1060.03 857.12ZM1216.66 968Q1203.96 968 1193.17 963.68Q1182.37 959.35 1174.4 951.54Q1166.42 943.73 1161.99 933.28Q1157.56 922.83 1157.56 910.43Q1157.56 898.02 1161.99 887.57Q1166.42 877.12 1174.4 869.3Q1182.38 861.48 1193.16 857.17Q1203.94 852.85 1216.65 852.85Q1229.35 852.85 1240.11 857.16Q1250.88 861.46 1258.84 869.27Q1266.81 877.07 1271.25 887.54Q1275.68 898 1275.68 910.43Q1275.68 922.86 1271.25 933.32Q1266.81 943.78 1258.84 951.58Q1250.88 959.39 1240.11 963.69Q1229.35 968 1216.66 968ZM1216.65 960.43Q1227.46 960.43 1236.71 956.69Q1245.95 952.95 1252.82 946.15Q1259.68 939.35 1263.49 930.28Q1267.3 921.2 1267.3 910.41Q1267.3 899.61 1263.5 890.56Q1259.69 881.51 1252.83 874.71Q1245.96 867.9 1236.71 864.16Q1227.46 860.42 1216.65 860.42Q1205.83 860.42 1196.57 864.16Q1187.3 867.9 1180.43 874.71Q1173.56 881.52 1169.75 890.58Q1165.94 899.63 1165.94 910.41Q1165.94 921.18 1169.74 930.25Q1173.55 939.33 1180.42 946.15Q1187.29 952.97 1196.56 956.7Q1205.83 960.43 1216.65 960.43ZM1304.39 967.19V853.66H1311.31L1392.34 956.92H1388.56V853.66H1396.89V967.19H1389.97L1308.93 863.93H1312.71V967.19ZM1484.58 968Q1471.89 968 1461.09 963.68Q1450.3 959.35 1442.32 951.54Q1434.35 943.73 1429.92 933.28Q1425.48 922.83 1425.48 910.43Q1425.48 898.02 1429.92 887.57Q1434.35 877.12 1442.33 869.3Q1450.31 861.48 1461.09 857.17Q1471.87 852.85 1484.57 852.85Q1497.28 852.85 1508.04 857.16Q1518.8 861.46 1526.77 869.27Q1534.74 877.07 1539.17 887.54Q1543.61 898 1543.61 910.43Q1543.61 922.86 1539.17 933.32Q1534.74 943.78 1526.77 951.58Q1518.8 959.39 1508.04 963.69Q1497.28 968 1484.58 968ZM1484.57 960.43Q1495.38 960.43 1504.63 956.69Q1513.88 952.95 1520.74 946.15Q1527.6 939.35 1531.42 930.28Q1535.23 921.2 1535.23 910.41Q1535.23 899.61 1531.42 890.56Q1527.62 881.51 1520.75 874.71Q1513.89 867.9 1504.64 864.16Q1495.38 860.42 1484.57 860.42Q1473.76 860.42 1464.5 864.16Q1455.23 867.9 1448.36 874.71Q1441.48 881.52 1437.67 890.58Q1433.86 899.63 1433.86 910.41Q1433.86 921.18 1437.67 930.25Q1441.48 939.33 1448.35 946.15Q1455.22 952.97 1464.49 956.7Q1473.76 960.43 1484.57 960.43ZM1572.31 967.19V853.66H1579.23L1632 944.65H1628.32L1680.76 853.66H1687.68L1687.73 967.19H1679.62L1679.57 866.2H1681.79L1632.05 952.05H1627.94L1577.94 866.2H1580.42V967.19ZM1727.36 967.19V853.66H1735.69V967.19ZM1756.23 967.19 1808.45 853.66H1816.72L1869 967.19H1860.03L1810.78 858.8H1814.34L1765.09 967.19ZM1775.37 935.29 1778.12 928.27H1846.02L1848.84 935.29Z';

/** Caixa comum às duas versões. */
const CAIXA = { x: 109, y: 344, w: 2262, h: 2196 };

/** Só o logotipo (lettering + descritivo), para o rodapé — pág. 11. */
const CAIXA_LOGOTIPO = { x: 372, y: 344, w: 1734, h: 624 };

const TRIGO = { x: 109, y: 381.89, w: 395, h: 584.11, espelho: 2480 };
const CHEF = { x: 580, y: 1090, w: 1400, h: 1450 };

/**
 * Riscos de fumaça RECORTADOS DO PRÓPRIO DESENHO da persona, separados por
 * componente conexo do canal alfa. São os quatro rastros que ela já traz
 * atrás de si — não um desenho novo imitando o estilo dela.
 *
 * A intro os reusa em movimento; ao assentar, só restam os que estão pintados
 * no bitmap, e a marca fica exatamente a versão original do herói.
 */
const RISCOS = RISCOS_PECA.map((r) => r.img);

/** Dimensões dos riscos acima, em pixels do bitmap, na ordem. */
const RISCO_PX = RISCOS_PECA.map((r) => [r.w, r.h]);

/**
 * Quantas unidades do manual vale um pixel do bitmap da persona. O arquivo
 * tem 900 px de largura e ocupa 1400 unidades, então os riscos entram na
 * intro no mesmo tamanho em que aparecem desenhados nela.
 */
const CHEF_ESCALA = CHEF.w / 900;
const CHEF_CAIXA = { ...CHEF };

/**
 * Persona articulada: em vez de um bitmap só, as quatro peças de
 * `ferramentas-rig.py`, para a intro poder trocar as pernas de verdade.
 *
 * É o PADRÃO do site desde a v31: a intro com as pernas trocando passou a
 * valer em todos os arquivos, e o flag `--corrida` deixou de existir. A
 * constante continua aqui porque é ela que decide entre uma peça de corpo e
 * as quatro articuladas — e porque voltar atrás é trocar um booleano.
 *
 * O rig é uma troca de representação, não uma mudança na marca: recompondo
 * as peças, 16 pixels opacos diferem do original, em 838.800.
 */
const CORRIDA = true;

/** Articulações, em unidades do manual (pixel da fonte x escala + origem). */
const emX = (px) => CHEF.x + px * CHEF_ESCALA;
const emY = (py) => CHEF.y + py * (CHEF.h / 932);

const JUNTAS = Object.fromEntries(
  Object.entries(JUNTAS_PX).map(([n, [x, y]]) => [n, { x: emX(x), y: emY(y) }]));

/** Posiciona uma peça do bitmap nas coordenadas do manual. */
function colocar(c, classe = '') {
  return `<image ${classe ? `class="${classe}" ` : ''}href="${c.img}"
      x="${emX(c.x)}" y="${emY(c.y)}"
      width="${c.w * CHEF_ESCALA}" height="${c.h * (CHEF.h / 932)}"/>`;
}

/**
 * A persona, sempre em peças.
 *
 * Mesmo fora da variante articulada a sombra e os rastros de velocidade saem
 * separados: a intro precisa mover a sombra com o passo e precisa esconder os
 * rastros enquanto ela corre. Colados no bitmap, eles corriam junto com ela,
 * parados, como adesivos — e a fumaça em movimento competia com uma fumaça
 * que não se movia.
 *
 * Em repouso as peças recompõem o desenho: na resolução da fonte, 16 pixels
 * opacos diferem do original em 838.800.
 */
/**
 * Esfumaçado: uma cópia deslocada por ruído e borrada, a 25% de opacidade,
 * POR CIMA do próprio risco.
 *
 * Os rastros do manual são desenho 3D com contorno e relevo — leem como
 * objeto, não como vapor. Esta camada quebra a silhueta sem apagá-la: o
 * desenho continua sendo o que se vê, e os 25% difusos por cima dão a
 * irregularidade e a maciez que fumaça de verdade tem.
 *
 * As grandezas são em UNIDADES DO MANUAL, e a caixa tem 2262 delas de
 * largura: os primeiros valores (desfoque 10, deslocamento 38) davam menos
 * de 3 px na tela e o efeito simplesmente não aparecia.
 *
 * Vai no GRUPO, não em cada baforada: o filtro passa uma vez por quadro
 * sobre o conjunto, em vez de uma vez por elemento vivo. E `feTurbulence`
 * gera o ruído no espaço do usuário, então ele não nada junto quando a
 * caixa do grupo muda de tamanho a cada quadro.
 */
function esfumacado(id, escala = 1) {
  // `escala` existe para o MESMO filtro servir em dois espaços de
  // coordenadas. No herói ele trabalha nas unidades do manual, onde um
  // risco tem ~197 de largura; na confirmação, em pixels de tela, onde o
  // mesmo risco tem ~110. Deslocamento e desfoque são medidas de
  // comprimento: aplicados crus no espaço menor, desmanchariam o desenho.
  // A frequência do ruído é o inverso — é um comprimento no denominador.
  //
  // Sem isso haveria dois filtros parecidos, e "parecido" é exatamente o
  // que o pedido de fumaça idêntica recusa: um dia um dos dois mudaria.
  const n = (v) => +(v * escala).toFixed(2);
  const f = (v) => +(v / escala).toFixed(5);
  return `<filter id="fumo-${id}" x="-30%" y="-60%" width="160%" height="220%"
      color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency="${f(0.004)} ${f(0.009)}"
      numOctaves="4" seed="11" result="ruido"/>
    <feDisplacementMap in="SourceGraphic" in2="ruido" scale="${n(95)}"
      xChannelSelector="R" yChannelSelector="G" result="desloc"/>
    <feGaussianBlur in="desloc" stdDeviation="${n(26)}" result="difuso"/>
    <feComponentTransfer in="difuso" result="quarto">
      <feFuncA type="linear" slope="0.25"/>
    </feComponentTransfer>
    <feMerge>
      <feMergeNode in="SourceGraphic"/>
      <feMergeNode in="quarto"/>
    </feMerge>
  </filter>`;
}

/**
 * Amaciamento TRANSITÓRIO da sombra, só durante a intro.
 *
 * No desenho ela é uma mancha preta chapada, de aresta dura: atravessando a
 * tela em potência plena, pesa mais que a própria persona. Mas o herói
 * parado tem de mostrar a sombra do manual, e não uma versão retocada —
 * então o amaciamento não pode estar assado no arquivo.
 *
 * `stdDeviation` começa em ~15% da espessura e a intro o leva a ZERO na
 * chegada; depois o filtro é retirado. O que fica é o bitmap da identidade.
 */
function sombraSuave(id) {
  return `<filter id="sombra-${id}" x="-25%" y="-70%" width="150%" height="240%"
      color-interpolation-filters="sRGB">
    <feGaussianBlur stdDeviation="0"/>
  </filter>`;
}

function persona() {
  // A sombra fica FORA dos grupos que giram: ela é o chão. Dentro do balanço
  // subiria junto com a persona e o passo perderia o apoio.
  const partes = CORRIDA ? ORDEM_PECAS : ['sombra', 'corpo'];
  const desenho = partes.map((nome) => {
    const img = colocar(PECAS[nome], nome === 'sombra' ? 'corpo--sombra' : '');
    return nome === 'sombra' ? img : `<g class="corpo corpo--${nome}">${img}</g>`;
  }).join('\n    ');

  // Os rastros vão ATRÁS do corpo. Desenhados por cima, a franja macia que
  // eles recuperaram somava alfa sobre o contorno das pernas e deixava
  // aquelas bordas mais densas que no desenho original. Atrás, o corpo tapa
  // a sobreposição — e é onde a fumaça de alguém que corre fica, de todo
  // jeito.
  const rastros = RISCOS_PECA.map((r) => colocar(r)).join('\n      ');
  return `<g class="marca__rastros">${rastros}</g>
    ${desenho}`;
}

/**
 * Tratamento por versão, como cada manual define.
 * `contorno` é a espessura do stroke preto sob o ciano, em unidades do
 * manual: 9 na prancha verde, 7 na amarela.
 */
const VERSAO = {
  verde:   { trigo: true,  contorno: 9, descritivo: '#EAB42D' },
  amarela: { trigo: false, contorno: 7, descritivo: '#0B0B0B' }
};

/** Degradê do ciano, pág. 06. userSpaceOnUse: vive no espaço do manual. */
function ciano(id) {
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse"
      x1="0" y1="348" x2="0" y2="765">
      <stop offset="0" stop-color="#19F3F1"/>
      <stop offset="0.48" stop-color="#19F3F0"/>
      <stop offset="0.75" stop-color="#15D3D0"/>
      <stop offset="1" stop-color="#12AFAE"/>
    </linearGradient>`;
}

/**
 * O lettering sempre sai em duas demãos: o contorno preto por baixo e o
 * ciano por cima. A pág. 06 chama o contorno de "o que garante a leitura do
 * ciano" — some ele e o ciano se perde tanto no amarelo quanto no verde.
 */
function letras(grad, peso) {
  return `<path d="${LETTERING}" fill="#000" stroke="#000"
      stroke-width="${peso}" stroke-linejoin="round" fill-rule="evenodd"/>
    <path d="${LETTERING}" fill="url(#${grad})" fill-rule="evenodd"/>`;
}

/**
 * Caminhos escritos por extenso, e não montados por concatenação: o
 * build.py troca cada um por um data URI ao gerar o arquivo único, e só
 * consegue fazer isso se a string existir inteira no código.
 */
const IMG = {
  trigo: 'assets/img/marca/trigo.webp'
  // chef-conjunto.webp saiu daqui: a persona é montada por peças (ver
  // persona()). O arquivo continua no projeto como FONTE de
  // ferramentas-rig.py, mas não é mais servido à página.
};

/** Razão largura/altura da caixa, para reservar espaço sem reflow. */
const RAZAO_CONJUNTO = CAIXA.w / CAIXA.h;
const RAZAO_LOGOTIPO = CAIXA_LOGOTIPO.w / CAIXA_LOGOTIPO.h;

/**
 * Conjunto completo: trigo (só na verde), lettering, descritivo e logomarca.
 * `id` prefixa o degradê: herói e rodapé montam SVGs na mesma página e dois
 * ids iguais fariam um sobrescrever o outro.
 */
function conjunto(versao = 'verde', id = 'c1') {
  const v = VERSAO[versao] || VERSAO.verde;
  const g = `ciano-${id}`;
  const ramos = v.trigo
    ? `<image href="${IMG.trigo}" x="${TRIGO.x}" y="${TRIGO.y}"
         width="${TRIGO.w}" height="${TRIGO.h}"/>
       <image href="${IMG.trigo}" x="${TRIGO.x}" y="${TRIGO.y}"
         width="${TRIGO.w}" height="${TRIGO.h}"
         transform="matrix(-1 0 0 1 ${TRIGO.espelho} 0)"/>`
    : '';
  // As partes saem em grupos nomeados para a intro poder revelá-las em
  // sequência e andar com a persona sem tocar na geometria. Os grupos são só
  // invólucros: não têm transform próprio, então a marca parada é byte a byte
  // a mesma de antes.
  //
  // `CHEF_PIVO` acompanha o grupo da persona porque a intro gira em torno dos
  // pés dela, e o pé é dado da geometria do manual — não quero essa constante
  // duplicada num módulo de animação, onde ficaria em silêncio fora de
  // sincronia se a logomarca mudasse de caixa.
  return `<svg class="conjunto" viewBox="${CAIXA.x} ${CAIXA.y} ${CAIXA.w} ${CAIXA.h}"
    role="img" aria-label="Espoleta Gastronomia"
    ><title>Espoleta Gastronomia</title><defs>${ciano(g)}${esfumacado(id)}${sombraSuave(id)}</defs>
    <g class="marca__ramos">${ramos}</g>
    <g class="marca__letras">${letras(g, v.contorno)}</g>
    <g class="marca__descritivo"><path d="${DESCRITIVO}" fill="${v.descritivo}"/></g>
    <g class="marca__fumaca" filter="url(#fumo-${id})"></g>
    <g class="marca__chef" data-pivo-x="${CHEF.x + CHEF.w / 2}"
       data-pivo-y="${CHEF.y + CHEF.h}" data-dir="${CHEF.x + CHEF.w}"
       data-rig="${CORRIDA}">
      ${persona()}
    </g>
  </svg>`;
}

/**
 * Logotipo isolado: lettering + descritivo, sem logomarca e sem ramos.
 * A pág. 05 permite o logotipo sozinho e a pág. 11 prevê essa versão para
 * faixas estreitas — é o que o rodapé usa.
 */
function logotipo(versao = 'verde', id = 'r1') {
  const v = VERSAO[versao] || VERSAO.verde;
  const g = `ciano-${id}`;
  const c = CAIXA_LOGOTIPO;
  return `<svg class="logotipo-svg" viewBox="${c.x} ${c.y} ${c.w} ${c.h}"
    role="img" aria-label="Espoleta Gastronomia"
    ><title>Espoleta Gastronomia</title><defs>${ciano(g)}</defs>
    ${letras(g, v.contorno)}
    <path d="${DESCRITIVO}" fill="${v.descritivo}"/>
  </svg>`;
}

return { RISCOS, RISCO_PX, CHEF_ESCALA, CHEF_CAIXA, JUNTAS, esfumacado, RAZAO_CONJUNTO, RAZAO_LOGOTIPO, conjunto, logotipo };
})();

const M_intro = (function () {
const { RISCOS, RISCO_PX, CHEF_ESCALA, JUNTAS } = M_marca;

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

function rodar(hospede) {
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

return { rodar };
})();

const M_tema = (function () {

const CHAVE = 'espoleta:tema:v1';
const TEMAS = ['light', 'dark'];

function preferido() {
  try {
    const salvo = localStorage.getItem(CHAVE);
    if (TEMAS.includes(salvo)) return salvo;
  } catch {
    /* storage indisponível */
  }
  // Sem preferência salva, segue o sistema: escuro vira o verde da marca.
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function atual() {
  return document.documentElement.dataset.tema || 'light';
}

function aplicar(tema) {
  const alvo = TEMAS.includes(tema) ? tema : 'light';
  document.documentElement.dataset.tema = alvo;

  // Cores de campo dos dois manuais: Verde Profundo e Amarelo Espoleta.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', alvo === 'dark' ? '#055520' : '#EBCC00');

  try {
    localStorage.setItem(CHAVE, alvo);
  } catch {
    /* segue só nesta sessão */
  }

  // Quem desenha estado de tema se repinta daqui — são dois controles
  // (o do cabeçalho e o flutuante) e qualquer um pode disparar a troca.
  document.dispatchEvent(new CustomEvent('espoleta:tema', { detail: alvo }));
}

function inicializar(botao) {
  if (botao) {
    const pintar = () => {
      const escuro = atual() === 'dark';
      const proxima = escuro ? 'amarela' : 'verde';
      botao.setAttribute('aria-label', `Mudar para a versão ${proxima} da marca`);
      botao.setAttribute('aria-pressed', String(escuro));
      botao.textContent = escuro ? 'Versão amarela' : 'Versão verde';
    };
    botao.addEventListener('click', () => aplicar(atual() === 'dark' ? 'light' : 'dark'));
    document.addEventListener('espoleta:tema', pintar);
    aplicar(preferido());
    pintar();
    return;
  }
  aplicar(preferido());
}

return { atual, aplicar, inicializar };
})();

const M_cenario = (function () {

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

function inicializar(topo) {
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
function remedir() {
  agendar();
}

return { inicializar, remedir };
})();

const M_interface = (function () {
const tema = M_tema;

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
function carrossel(trilho, botaoEsq, botaoDir) {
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
function temaFlutuante(botao, gatilho) {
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

function voltarAoTopo(botao, gatilho) {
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
function isolarFundo(painelAtivo) {
  for (const no of document.body.children) {
    if (no === painelAtivo || no.id === 'fundo' || no.classList.contains('tarja')) continue;
    if (no.hasAttribute('inert')) continue;
    no.setAttribute('inert', '');
    no.dataset.inertPorPainel = '1';
  }
}

function liberarFundo() {
  for (const no of document.querySelectorAll('[data-inert-por-painel]')) {
    no.removeAttribute('inert');
    delete no.dataset.inertPorPainel;
  }
}

return { carrossel, temaFlutuante, voltarAoTopo, isolarFundo, liberarFundo };
})();

const M_carrinho = (function () {
const { ENTREGAS, TAXA_MINIMA_ENTREGA } = M_config;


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

function aoMudar(fn) {
  ouvintes.add(fn);
  fn(estado);
  return () => ouvintes.delete(fn);
}

function linhas() {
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
function quantidadeDe(itemId) {
  return estado.linhas
    .filter((l) => l.itemId === itemId)
    .reduce((soma, l) => soma + l.qtd, 0);
}

/**
 * escolhas: [{ grupoId, grupoNome, escolhaId, nome, preco }]
 */
function adicionar(item, escolhas = [], qtd = 1, precoBase = null) {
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
function reprecificar(calcular) {
  for (const l of estado.linhas) {
    const base = calcular(l);
    if (typeof base !== 'number') continue;
    const adicional = (l.escolhas || []).reduce((s, e) => s + (e.preco || 0), 0);
    l.precoBase = base;
    l.precoUnit = base + adicional;
  }
  salvar();
}

function aumentar(linhaId) {
  const linha = estado.linhas.find((l) => l.linhaId === linhaId);
  if (linha) linha.qtd += 1;
  salvar();
}

function diminuir(linhaId) {
  const linha = estado.linhas.find((l) => l.linhaId === linhaId);
  if (!linha) return;
  linha.qtd -= 1;
  if (linha.qtd <= 0) estado.linhas = estado.linhas.filter((l) => l.linhaId !== linhaId);
  salvar();
}

function excluir(linhaId) {
  estado.linhas = estado.linhas.filter((l) => l.linhaId !== linhaId);
  salvar();
}

/** Remove uma unidade do item, começando pela configuração mais recente. */
function removerDoItem(itemId) {
  const doItem = estado.linhas.filter((l) => l.itemId === itemId);
  if (!doItem.length) return;
  diminuir(doItem[doItem.length - 1].linhaId);
}

function limpar() {
  estado.linhas = [];
  salvar();
}

function definirEntrega(id) {
  estado.entregaId = id;
  salvar();
}

function entregaAtual() {
  return ENTREGAS.find((e) => e.id === estado.entregaId) || ENTREGAS[0];
}

function totais() {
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
function agrupadoPor(itemId, grupoId) {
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
function descreverEscolhas(linha) {
  if (!linha.escolhas || !linha.escolhas.length) return '';
  return linha.escolhas.map((e) => e.nome).join(', ');
}

/**
 * Numeração local e sequencial do pedido. Controle interno de atendimento.
 * NÃO é numeração de documento fiscal.
 */
function proximoNumero(prefixo) {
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

return { aoMudar, linhas, quantidadeDe, adicionar, reprecificar, aumentar, diminuir, excluir, removerDoItem, limpar, definirEntrega, entregaAtual, totais, agrupadoPor, descreverEscolhas, proximoNumero };
})();

const M_cadastro = (function () {

/**
 * Dados do cliente guardados NO NAVEGADOR DELE, para o formulário já vir
 * preenchido na próxima visita.
 *
 * Quem compra salgado compra de novo. Digitar nome, telefone, CPF e endereço
 * a cada pedido é trabalho que o navegador já sabe evitar em campo comum —
 * mas `documento`, `tipo de cliente` e `localidade` não têm tipo padrão de
 * autocomplete, então o navegador não ajuda e o site precisa ajudar.
 *
 * ── Onde isto NÃO vai ───────────────────────────────────────────────────
 * Não sai do aparelho. Não existe servidor neste projeto — é um site
 * estático — e nada daqui entra no link do WhatsApp sem a pessoa apertar
 * enviar. O que está aqui é o que ELA digitou, para ela mesma.
 *
 * Mesmo assim guarda CPF e telefone, então tem botão de apagar à vista no
 * formulário. Dado que a pessoa não consegue apagar não é conveniência, é
 * depósito.
 *
 * ── O que fica de fora, de propósito ────────────────────────────────────
 * `observacoes` e `troco` são do PEDIDO, não da pessoa: "sem cebola, é para
 * a reunião das 15h" repetido no pedido seguinte seria erro, não memória.
 *
 * ── Por que não guarda junto do carrinho ────────────────────────────────
 * O carrinho se esvazia a cada pedido enviado e tem revisão própria de
 * estrutura, que o descarta quando os grupos de opção mudam. O cadastro
 * sobrevive aos dois: são tempos de vida diferentes, e misturar faria a
 * pessoa perder o endereço porque a empada ganhou um recheio novo.
 */
const CHAVE = 'espoleta:cadastro:v1';

/**
 * Campos guardados. A lista é fechada: um campo novo no formulário não
 * passa a ser guardado sozinho, tem de ser escrito aqui — o que obriga a
 * decidir, campo a campo, se aquilo é da pessoa ou do pedido.
 */
const CAMPOS = ['nome', 'contato', 'tipoCliente', 'documento',
                'modoEntrega', 'cep', 'localidade', 'endereco', 'pagamento'];

function vazio() {
  return Object.fromEntries(CAMPOS.map((c) => [c, '']));
}

function ler() {
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (!bruto) return vazio();
    const dados = JSON.parse(bruto);
    if (!dados || typeof dados !== 'object') return vazio();
    // Só os campos conhecidos, e só string: o que estiver guardado de uma
    // versão anterior com outro formato é descartado em silêncio, porque
    // repor lixo num formulário é pior que repor nada.
    const limpo = vazio();
    for (const c of CAMPOS) {
      if (typeof dados[c] === 'string') limpo[c] = dados[c];
    }
    return limpo;
  } catch {
    // Storage bloqueado (aba anônima em alguns navegadores) ou JSON torto.
    return vazio();
  }
}

/** true quando há alguma coisa guardada — decide se o botão de apagar some. */
function temDados() {
  const d = ler();
  return CAMPOS.some((c) => d[c]);
}

/**
 * Grava o que veio, mantendo o resto. Parcial de propósito: cada campo
 * grava sozinho quando perde o foco, e um `change` no telefone não pode
 * apagar o endereço que ainda não foi tocado nesta visita.
 */
function gravar(parcial) {
  try {
    const atual = ler();
    for (const c of CAMPOS) {
      if (typeof parcial[c] === 'string') atual[c] = parcial[c];
    }
    localStorage.setItem(CHAVE, JSON.stringify(atual));
  } catch {
    /* segue funcionando em memória, só não volta na próxima visita */
  }
}

function limpar() {
  try {
    localStorage.removeItem(CHAVE);
  } catch {
    /* nada a fazer: se não dá para escrever, também não deu para guardar */
  }
}

return { ler, temDados, gravar, limpar };
})();

const M_zoom = (function () {

/**
 * Foto ampliada. Abre ao tocar na imagem do produto, no cartão ou no painel
 * de opções.
 *
 * ── Carrossel aqui dentro ───────────────────────────────────────────────
 * O zoom recebe TODAS as fotos do produto, não só a que foi tocada, e abre
 * no quadro certo. Quem ampliou a peça aberta para ver o recheio quer ver a
 * fechada logo em seguida; sem isto o caminho era fechar o zoom, rolar o
 * carrossel do cartão e ampliar de novo — três gestos para repetir um que a
 * pessoa já tinha feito.
 *
 * A mecânica é a mesma do carrossel do cartão: rolagem nativa com
 * `scroll-snap`, e o JS só acende o ponto, move na seta e acerta o título.
 * Deliberadamente o mesmo comportamento nos dois lugares — o gesto que
 * funciona lá embaixo precisa funcionar aqui.
 *
 * ── Teto de resolução ───────────────────────────────────────────────────
 * A foto NÃO é esticada além da largura do próprio arquivo: `--zoom-larg`
 * sai de `naturalWidth`, lido depois que ele carrega. Esticar um arquivo de
 * 760px para ocupar uma tela de 1280 daria mancha borrada e sensação de
 * defeito — o salto útil já existe sem isso, porque no cartão a foto aparece
 * com 80px e aqui com 760.
 *
 * O teto é POR IMAGEM, e não do painel: num carrossel os quadros podem vir
 * de arquivos de larguras diferentes, e um teto único usaria a medida do
 * primeiro para todos.
 *
 * ── Fechar ──────────────────────────────────────────────────────────────
 * Fecha por Esc, pelo botão, pelo véu e por QUALQUER toque no painel que não
 * seja um controle — inclusive na área vazia ao lado da foto, que é onde a
 * mão cai quando a pessoa quer voltar. Tocar na própria foto também fecha:
 * é o gesto que todo mundo tenta primeiro, e por isso ela tem `zoom-out` no
 * cursor.
 */

let el = null;
let origem = null;   // quem abriu, para devolver o foco ao fechar
let fotos = [];      // [{ imagem, legenda }]
let titulo = '';

function inicializar(refs) {
  el = refs;

  el.fechar.addEventListener('click', fechar);
  el.fundo.addEventListener('click', fechar);

  /**
   * Clique no painel fecha, menos nos controles.
   *
   * O véu já fechava, mas o PAINEL fica por cima dele e ocupa a tela toda:
   * tudo o que não era exatamente a imagem — a faixa ao lado dela, o espaço
   * acima, a área do título — era clique que não respondia. Quem queria sair
   * tocava ao lado da foto e nada acontecia.
   *
   * A exceção são as setas e o botão de fechar, que têm ação própria. Os
   * pontos não entram na lista: são `pointer-events: none`, então o clique
   * atravessa e fecha, que é o que se espera de um enfeite.
   */
  el.painel.addEventListener('click', (e) => {
    if (e.target.closest('.zoom__seta') || e.target.closest('.botao-fechar')) return;
    fechar();
  });

  if (el.esq) el.esq.addEventListener('click', () => andar(-1));
  if (el.dir) el.dir.addEventListener('click', () => andar(1));

  el.trilho.addEventListener('scroll', () => {
    if (el.trilho.__pendente) return;
    el.trilho.__pendente = true;
    requestAnimationFrame(() => { el.trilho.__pendente = false; sincronizar(); });
  });

  document.addEventListener('keydown', (e) => {
    if (el.painel.hidden) return;
    if (e.key === 'Escape') { fechar(); return; }
    // Setas do teclado percorrem as fotos. A pessoa com teclado não tem o
    // gesto de arrasto, e caçar a seta na tela com Tab é caminho longo.
    if (e.key === 'ArrowLeft') { e.preventDefault(); andar(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); andar(1); }
  });
}

function indiceAtual() {
  const largura = el.trilho.clientWidth || 1;
  return Math.max(0, Math.min(fotos.length - 1,
    Math.round(el.trilho.scrollLeft / largura)));
}

function andar(passo) {
  if (fotos.length < 2) return;
  const destino = Math.max(0, Math.min(fotos.length - 1, indiceAtual() + passo));
  el.trilho.scrollTo({ left: destino * el.trilho.clientWidth, behavior: suave() });
}

function suave() {
  return window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'auto' : 'smooth';
}

/** Acende o ponto, acerta o título e liga/desliga as setas das pontas. */
function sincronizar() {
  const i = indiceAtual();
  const foto = fotos[i];
  el.titulo.textContent = foto && foto.legenda ? `${titulo} — ${foto.legenda}` : titulo;
  el.pontos.querySelectorAll('.zoom__ponto').forEach((p, n) => {
    p.classList.toggle('zoom__ponto--ativo', n === i);
  });
  // Nas pontas a seta é desabilitada, não escondida: sumir desloca a foto
  // de lugar a cada passo.
  if (el.esq) el.esq.disabled = i === 0;
  if (el.dir) el.dir.disabled = i === fotos.length - 1;
}

/** O teto sai do próprio arquivo e é escrito na imagem, não no painel. */
function aplicarTeto(img) {
  const larg = img.naturalWidth;
  img.style.setProperty('--zoom-larg', larg ? `${larg}px` : '400px');
}

function montar() {
  el.trilho.innerHTML = '';
  el.pontos.innerHTML = '';

  for (const [i, foto] of fotos.entries()) {
    const quadro = document.createElement('div');
    quadro.className = 'zoom__quadro';

    const img = document.createElement('img');
    img.className = 'zoom__img';
    img.src = foto.imagem;
    img.alt = foto.legenda ? `${titulo} — ${foto.legenda}` : `Foto de ${titulo}`;
    img.addEventListener('load', () => aplicarTeto(img));
    if (img.complete) aplicarTeto(img);

    quadro.append(img);
    el.trilho.append(quadro);

    if (fotos.length > 1) {
      const p = document.createElement('span');
      p.className = 'zoom__ponto' + (i === 0 ? ' zoom__ponto--ativo' : '');
      el.pontos.append(p);
    }
  }

  const varias = fotos.length > 1;
  el.palco.classList.toggle('zoom__palco--unica', !varias);
  el.pontos.hidden = !varias;
  el.trilho.setAttribute('role', 'group');
  el.trilho.setAttribute('aria-label', `Fotos de ${titulo}`);
}

function aberto() {
  return el ? !el.painel.hidden : false;
}

/**
 * `lista` aceita os dois formatos: a lista de fotos do produto ou um caminho
 * solto, que vira lista de um. O caminho solto existe para quem chamar daqui
 * a dois anos sem ler isto.
 *
 * `gatilho` é o elemento que disparou a abertura. Guardar quem foi é o que
 * permite devolver o foco ao fechar — sem isso o teclado volta para o começo
 * da página e a pessoa perde o lugar na lista.
 */
function abrir(lista, indice = 0, nome = '', gatilho = null) {
  if (!el) return;
  const novas = (Array.isArray(lista) ? lista : [{ imagem: lista, legenda: '' }])
    .filter((f) => f && f.imagem);
  if (!novas.length) return;

  fotos = novas;
  titulo = nome || '';
  origem = gatilho;
  montar();

  el.painel.hidden = false;
  el.fundo.hidden = false;
  document.body.classList.add('travado');

  // A posição só pode ser escrita com o painel já visível: num elemento
  // `hidden` o trilho mede zero e `scrollLeft` vira zero junto, abrindo
  // sempre na primeira foto — exatamente o defeito que este parâmetro
  // existe para evitar.
  const alvo = Math.max(0, Math.min(fotos.length - 1, indice));
  el.trilho.scrollLeft = alvo * (el.trilho.clientWidth || 0);
  sincronizar();

  el.fechar.focus();
}

function fechar() {
  if (!el || el.painel.hidden) return;
  el.painel.hidden = true;
  el.fundo.hidden = true;
  // `travado` só sai se nenhum outro painel estiver aberto: o zoom pode ser
  // aberto de dentro do painel de opções, e destravar aqui soltaria a rolagem
  // da página atrás de um painel ainda aberto.
  const outroAberto = [...document.querySelectorAll('.painel')]
    .some((p) => !p.hidden);
  if (!outroAberto) document.body.classList.remove('travado');

  if (origem && document.contains(origem)) origem.focus();
  origem = null;
}

return { inicializar, aberto, abrir, fechar };
})();

const M_agenda = (function () {
const { CALENDARIO, HORARIOS } = M_config;

/**
 * Agendamento: para quando o cliente quer o pedido.
 *
 * Três regras se cruzam aqui, e nenhuma delas é opcional:
 *
 *   1. A loja funciona de segunda a sexta (`HORARIOS`).
 *   2. Entregas saem a partir das 14h; retirada acompanha o expediente.
 *   3. A linha Integrais só é entregue quinta e sexta (`CALENDARIO`).
 *
 * A terceira é a que mais gera conversa perdida: sem ela no formulário, o
 * cliente escolhe segunda-feira, a loja precisa responder que não dá, e o
 * pedido fica em negociação de data em vez de confirmado. Barrar aqui custa
 * um aviso; barrar no WhatsApp custa um pedido.
 */


/** Janelas oferecidas. A primeira de cada modo é o padrão. */
const JANELAS = {
  entrega: [
    'A partir das 14h',
    'Entre 14h e 16h',
    'Entre 16h e 18h',
    'Combinar no WhatsApp'
  ],
  retirada: [
    'Entre 10h e 12h',
    'Entre 12h e 14h',
    'Entre 14h e 16h',
    'Entre 16h e 18h',
    'Combinar no WhatsApp'
  ]
};

const DIA_MS = 86400000;

function abreNoDia(diaSemana) {
  return Array.isArray(HORARIOS[diaSemana]);
}

/** Data local em ISO (yyyy-mm-dd) — `toISOString` daria o dia em UTC. */
function paraIso(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${dia}`;
}

function deIso(iso) {
  const [a, m, d] = String(iso).split('-').map(Number);
  // Construtor por partes, e não `new Date(iso)`: a string com hífens é lida
  // como UTC, e no fuso de Brasília isso devolve o dia anterior.
  return new Date(a, m - 1, d);
}

/** Dias da semana aceitos, considerando a linha dos itens no carrinho. */
function diasAceitos(temIntegral) {
  const base = [0, 1, 2, 3, 4, 5, 6].filter(abreNoDia);
  if (!temIntegral) return base;
  return base.filter((d) => CALENDARIO.integral.diasEntrega.includes(d));
}

/**
 * Primeira data possível.
 *
 * Pedido feito hoje não sai hoje: a produção é do dia seguinte em diante.
 * Começa em amanhã e anda até cair num dia aceito.
 */
function primeiraData(temIntegral, hoje = new Date()) {
  const aceitos = diasAceitos(temIntegral);
  const d = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + 1);
  for (let i = 0; i < 30; i += 1) {
    if (aceitos.includes(d.getDay())) return paraIso(d);
    d.setTime(d.getTime() + DIA_MS);
  }
  return paraIso(d);
}

/** Até onde a agenda aceita marcar. Dois meses cobrem encomenda de festa. */
function ultimaData(hoje = new Date()) {
  return paraIso(new Date(hoje.getFullYear(), hoje.getMonth() + 2, hoje.getDate()));
}

/**
 * Valida a data escolhida.
 * @returns {{ok: true} | {ok: false, motivo: string}}
 */
function validar(iso, temIntegral, hoje = new Date()) {
  if (!iso) return { ok: false, motivo: 'Escolha a data em que quer receber o pedido.' };
  const d = deIso(iso);
  if (Number.isNaN(d.getTime())) return { ok: false, motivo: 'Data inválida.' };

  const amanha = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + 1);
  if (d < amanha) {
    return { ok: false, motivo: 'A data precisa ser a partir de amanhã — a produção é do dia seguinte em diante.' };
  }
  if (!abreNoDia(d.getDay())) {
    return { ok: false, motivo: 'A loja funciona de segunda a sexta. Escolha um dia útil.' };
  }
  if (temIntegral && !CALENDARIO.integral.diasEntrega.includes(d.getDay())) {
    return { ok: false, motivo: `${CALENDARIO.integral.entrega}. Escolha uma quinta ou uma sexta, ou tire os itens integrais do pedido.` };
  }
  return { ok: true };
}

/** "quinta, 18/12" — dia da semana ajuda a conferir sem abrir calendário. */
function porExtenso(iso) {
  if (!iso) return '';
  const d = deIso(iso);
  if (Number.isNaN(d.getTime())) return '';
  const semana = d.toLocaleDateString('pt-BR', { weekday: 'long' });
  const curta = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  return `${semana}, ${curta}`;
}

return { JANELAS, paraIso, deIso, diasAceitos, primeiraData, ultimaData, validar, porExtenso };
})();

const M_marca_pdf = (function () {

/**
 * Logotipo para o PDF.
 *
 * O cupom usa o logotipo isolado da pág. 11 do manual — lettering e
 * descritivo, sem o chef e sem os ramos de trigo. Descritivo em preto,
 * que é a aplicação que lê sobre papel branco; a de descritivo dourado
 * se apaga no branco.
 *
 * Vem como PNG embutido, e não como SVG, por dois motivos: o jsPDF não
 * rasteriza SVG, e `addImage` precisa do dado pronto na hora — um
 * carregamento assíncrono aqui jogaria o download para fora do clique do
 * usuário, que é onde o navegador bloqueia.
 *
 * Gerado de `logotipo('amarela')` a 700 px e paleta de 64 cores: 20 KB
 * em base64, contra 180 KB em cor plena, sem diferença visível no papel.
 * Para regerar depois de mexer no lettering, renderize o SVG e troque a
 * constante abaixo.
 */
const LOGOTIPO_PROPORCAO = 2.7778;

const LOGOTIPO = 'data:image/png;base64,'
  + 'iVBORw0KGgoAAAANSUhEUgAAArwAAAD8CAMAAACio4c0AAAAwFBMVEUAAAAZ8/EGBwcX6eYUx8UV19QSurkDBAMDBgYDBAQDBAQD'
  + 'BAQW4N0DCAgTwL4CFhYDJiYFNzYHR0YPl5UNh4YMd3YIV1YRqKYKaGcAGBgAFBMAJycA//8AODgAWVkASEgAe3sAaWkAlpYQoJ4A'
  + 'qqoAv78JYF4MgH4GQD8AzMwDIB8AeFcAFBQAaEoAKhwAIyMASTYAGCQAkW0Aqv8AzJkA1KoA1NQA/6oA/8wkJCQAAAAAAAAAAAAA'
  + 'AAAAAAAAAADVJ6opAAAAQHRSTlMA/vr+/v7+z06wj2/+L/7+/v7+/f3+/v3+GCgSAQ0ICgYHBf0EBP7+/gX/CEcJEiQOFQcDBQYG'
  + 'AwUHAAAAAAAApawdcwAAPaJJREFUeNrtfQe7q7iS7TY5GBuwwXmHk/p030kvv/f//9grgQOgKqkk8Onu3Wi++ebOPdsgpKWlyvXy'
  + 'Mo95/NXHOUvjMAzj9DCvxTz+XiMKHSev67pwnPRtXo554Az39pJlURSlaRqJkZ3OEz7998uheXrzfPGC7ML5WRY65cZfiOFv1+FM'
  + 'vvMYoPb9kEVpAgw3GHBVH0c//eMIz45j5OmR/sepU6wW9+Gt43m35nEb305Zi9p1Ue+3u8Bzr8P3vNVmD1d1nFk++ktzIpK4eXi5'
  + 'r7abzS4IAu82gtLRofctdvaAWfeKXXexc6J5z+YBfHu4sm1e//bVcxfo8DeFBV7esyi5Um1e7jfUw0vnpHzMf8TOdviT8PSXELCy'
  + 'RviBsylGfBtJmp1nYD1r0e+EC+gS4CqqTXBHljvEWPv/144JXt6vR2JdwqN91+08ffB8d+E50bviUcdwHUiHaZ38ecv3++uLAO3t'
  + 'XDrrPC+K8jGKnCcLzcN4HGHR4zQCrSkVq190GJFgxvafVk7Gp/JmX+HRgTs8A9iz16lKVXNyb/hbd1E5738KbLMbZtd5UVbVxpMO'
  + 'Y3O2dj+ddIba5CN11vuqWDfrX+x3PsG2iOTA2Y4vrei8LqqvK5f96NKh9cGjU/gI7gMn+7XrdoqusM2FUuD5uq/aO7NFhOSjJE4y'
  + 'K+zWYtndQChlWr4dQEy5Hd9kKneZj/bzkHpq5BQuNsPlL2O288fNBLMuAbZ+9wKgLxMhC80oxbc0dvJ9brF/R6G2dwTQhcHwSQPV'
  + '5XqZ/lFWdypfmD06UWAXHcUThd7vYIo+fpzBJp21AhDcUdvAN1q25TqdlTZkHAC62+ZmMkXvMcwXtsNdbFDqPaZxY02449YQuM0P'
  + '6pjA7k/qYfXTTL1vaXi1bjcK576nzPI/6s9UKf/CGleY79p1rMwEvwvIu94I8G4l8H5kArk/gZVscXv1OuDHMCN5113s4+e5oevt'
  + 'brfd12CTDuwuqdY6c/xMqPt34Rk9XD5GYve2o66Z1nIBQtkvF/ZjORAbDgK463rjj8JtKwOgZtsDid3nMe8xccr+AXdduy9zc6Yt'
  + '+iPLsstfWcRopMKbPzROIns7T3bXYIS9iG16vSSOU/sj8CWI93FULo19uKgCdyxuxdigh/A9Xvv0o58i8x4SZ71pP8g1UDip6yTi'
  + '+IdaWITp6a+J3NNVKqyrDYxtVa9hrhe7Z72G6+V9R/PY4C7ceyMhVt9MAseopVxvMQVyye9InMDWNmwz3hsRaO8vphqaKR5ufs1q'
  + 't9tUpeMk2V8OuW9ZIihq14WOG9QAX0sz7eq+o2wP/ylxCmvo3umnjs//+x1iIIQas19NQrnts7co8aaST9iM1szsYVFj5dtOB92F'
  + 'rzItNnzW82v629wofuR8yp4cGHqOALn5nfOuwS7N4tdOfLQReKsHYsrwg0u7WysbwNDYELbWzu14yu063nZOgmK3Uj1gN6WT4ggH'
  + 'smMtmYZ3c3KGF3Fz3VaxlVEaIWVnED8iopuBqzui8pfXJtb0FmgBERfZ4TxOcb2KhchG79bm5PEW565ORUek5NK3RBYEle0gCOz6'
  + '811VVdudOwXZtg8PNtW+XDuxMXaFuP8xmWUMoFSvphKBHkf9SLmXBOd6kpPDbSwUTEjAVbrZ7P+A+zvKDhC2lySPWFMItRDjGsua'
  + 'fbM7z7FTBqoPLI3Rmzq7jrGI6YCMc4NdufnGlt7ut33rRYbl8BWUbHEofDBElfm6VV7TDDXw7nUC+HkifSS8SgvuYtJRxJR7aV3v'
  + '8FWE/6Zg2dfOSStSubv6ukNOXtTV9mvgLW/GEfi/KxClQb1KolfjVXkoruRW1oboPXa31GWqawf4UNcAWctNVbfAChMRv3M6/dvt'
  + 'Ca612ege+uNt9uUfDSeIhx8+KMdardPxkomMuuvKmxS01zXCDShZDCfFVaDCXYcXDodtbo9wm6vRo1EWVAXw89FUYthzIlKMJLd4'
  + '7XZDUyImW/tsMQEoEc7qFVn38/qfsFbuWCkBVrlqqBweDs9W8qYeu/4koQ1gP9y7U0G2Nz3U+QnQzXeanQichMVhrkogG+ystwfx'
  + '+GDiwBWmbpdhnTeIPYo6IBJSA8/aFhcM4PpAiEUjJ4GUNLCYn4R1bpTBU0gJ61ZGiA7fOEK67pGT6GunWEhh7kSAvfHgthKJJxHK'
  + 'uhuONV1rHQ7X7oIVHnTfYb9y2KcdLqMdTwiEYBe2v+IUFgyhSmIXpcWpuVi2IiP3SrfyPX4IR/iUfSHcXh+evbNdiNp1q5wJ7ETp'
  + '2rODbk/PAqV2tdtWlTj94oSG4lsPiOcu3yx43sYP3ZELLDYCrFscnnxL2Oq9UTZW3Lv/3Tw582wNik9dAnDXrdb0RjztEBb2JqRd'
  + 'IyYA3RpoV4cw1yNqCufwAXjXHSEFgamkbvHqXDErTv8JlYggqmTr8lheLQ6+wpMCq+O2W4dHzmW0MbiMam42VtZXvLhSX7SmsOdW'
  + 'RSsm/LvSKJO71jervw4jY09izOHDCfS1c+q4NnQrLHxCMGjvk0Sk70Nswvv/UpxPkBgqd6ydouFFoUrZcomfa4kSy7hSqx68ffj3'
  + 'vtDAdjFFjkdqi0C4F+3PA3up0CawKuJoh5Poa3FhjFuvMT61t0l2emefkjxg0xkWvHePvAjHeEoXy1KDtQjJuNLt8IlnNAiswEta'
  + 'ylgCy/ewtJYZ4AJMLeKOfnDEkQn0tVPXWam1e4PSWRfrG2zPZmphZaQWEicTBAanDhajxla5I4nIsnENg48SlhZTD3/G3L8YFSHd'
  + 'R5yNjnhHBDoaywwfYcHhkN+c/xpv4nWYJObvqof98P3FPGdwZ7huZUyEGY/3XyvyF06xTrW3TtWLh+Yqdixv5mxw3ztH4dNcre7U'
  + 'xJs4vvX2PkFqcHfgsGkUg+jli1WoWiwg55ry4wWBbrmawiBdU7A5xcaHrFVrUgtJkA1e4uZn/f4trDTA9auy3FDr9GbOhjxv4AQp'
  + 'NudQKzUErSXGgm47EQIbc0uytDXCRBwsphlUiHxsaTcstX76k2y237FTq5Mcf+l3Dni3SkFwA9sLESEbg9QeI9nomfGQOuaFkEYI'
  + 'C3gbJ5msdequH/jI52WDE8A0EY+QUlMLu+GiTSQ4mt6mELUUvtqD11185e1//JNArnu1EIPX/BzuRyiifS8Mb/2+TuFfi5ydJqRx'
  + 'RL7LFRBqe7+7a0xuW/kqjnou7MZEPGG4W4QHQrnPyRfJkNuULfZ9wcQGblRP2tdq3JsvuWgv1Aae31DwWhAvU+AVxqQp4rDjtSr2'
  + 'fHz+ZKq2MvhVc/izRNrcLniz1rDrmgdgkz8qZT1a65CHOhRlXu4sTO5n5IYL2DdnKjOMSyQvYHJDfefaR5RSYzC6PC57zDJbG5sa'
  + 'mAKvcA6H/3eKkDKI463o2zAdXZ9AFZHswb2VRI0jOC4lW1nUKe3KipHpBEn7XiCKcNIRD4gpLl7r4iOCdQjBo765sxOzVxXhF64T'
  + 'FCNedoHbqLMF/q5l3L639xxjPjxz4uUKvBMG8x5TZ0OphPHY+gQqwxPk0TjJ8RacW5Ayb2JgIva/Vh1vdVPiMMA80iKk6zRcep1j'
  + 'aOeAnndBj2OllF8Rbc2AeBMZWnzibc8+JLeDT7RlXDmyOUVlx9q5mGK3HGcItRphTQX+HEfWJ8hXqiCZbgKuxLx3a0PCtbz62/oW'
  + '/tR4q5tsoCbX0OeIqak6bFBoSPEJm2l7Rx2UoqCHyC2vXOLFLEK5we43CZdNQGN6eMeO1iQS74UIxwl2z4tEp71sXJ+9IjBuSXEZ'
  + 'xPr2c8fDoa50MySlTDlqU7aJA6f/3pc2oT5BmxChi55I1yrPmggybrAr3xFac8MRIWs+NpBQdJcI8ydxJQqbp9mHSay7sakhdlAz'
  + 'o+98fVYkOqKPsstda2WtgkQDBNr1yx7ITqSrk+KgS4W6owdsPl/IGirIQ/YD6gPRkoFdWC6MYFTgfcUcpmxtCOVFf8KWDh/TmBoS'
  + '3G4F9ioXCyOdKHP4TERuBONOB1kdsKnQFZ90bup9a4JPcp60q76HEkRhkvAGETm+Ars3v0b6hyF4U+TlfGyg1qcpq2jhwQ+mzJUQ'
  + 'ilOJCsL78PdnTl54ob6NeKrC7uQXiKZf4CL9kZl8pTG0nhHyk39ypIKoG+weVLKxArxHmTrdxQ8uNjCRYyyvMPxUpsQboWqsUJuc'
  + '35ANLCa6OC4o8Rqps6iWQTImxINHDLG7pdKUZ/WGRbqYOmOQWj5EmFJjIzsoY8Np8H7DYsL4Ml+C2e8sgr0Mo34MJd5vRCgZnHlM'
  + 'mnCnKh6aOKvF5NraRVhDXabIgIrdLS+emcGo2tX4jgh2sqSBHxXwTXR73hHgPZj4MPdcbBwwRvs6ZaEkNN7SdPcpEK3jyPGfV+np'
  + 'SChExahOQwkeJOCKMh0JpjOUOBoyZ8P0Nh7NzYFSlULcUClyLLsZwuh2kOB9xeyQBhIvJqPknIgc9v5vrdZT8qzhDtoLGpYxlb4W'
  + 'Y6tD+P4N7BeEeSvAk3AQsbtuNogpNTD8/Bh4YynJ1iewe3zRgJdM/EBNOeUoiXdS4kXFEiMrMoS8okJDCyLEKi6cw9+mOnju1L41'
  + 'SnqHLcZL08k6w1UOYNkaOPL5OfyhA+8JTRB3Rdbb8UUP3hNh6KoxT11qU6PkUfL4ZULixWz8hsRLSp7xyxv6/Gn8aydCvx7VxQev'
  + 'ltJmj52ZJ+h6saSsYhkM4r0gMdkDsSHGExWXA+zCnDDwEipUgv0xO6ohk20tnJoWRsTr28XWa7lqsfgJwhaatj9RZd4EV69HmWIO'
  + 'hJHMI/N2EVNm3dZt6EYSUlW2WIaRDFGb+gpbihvl5DqX6IEiYhuwSEh+VANm4JNK87+MK3yAEWNlFNVwISwNlfjMFJNKptHXiJJJ'
  + 'QA3v9j6P+A8i1ZWqmHCU003v1gOR2tBMUSR0rCvr+CHMx5qnjOpRcsFV1MO2x6Ok4hyNxnwdEWy9n7KsLapTGBJvShFgggeCmPq2'
  + 'TUSqsSbebuHvvvv2RJ1c+ep6fF5bQ6GpQ56izibWdN8Rfa23R5R/Aqlhiubk4Im8Gcbm/GsNcx94zoSdHLBlMeqT0ZB3TTQjeRNh'
  + '9BUSYD2JvkZUhxhl4s1wDRCw+2rgPX3khImCd6LEY0SpSqyUggj10GYaQ4Ow9aQ8jxSughDE+8Hdnq+MSM7JnatmHa3BB7PEtaYj'
  + 'dXon0dcoYWVMQM7/wb0KgN0LeXLl+7onFEGvgSQSdrNvmNGTRbyoF7FjmoVoPh/fgYQZQIqGVhDEG43YHn9Kx/B7iNqxjJT1FA8u'
  + 'uF4vqMvSnSIeMsUtHKPMiNhshVGaxC5qhh/U/jzf7P3lws4mieql+4fOjyYNi2ORMHPJUTERL79Rck0NKCzqKZs5R7gpIJlEa3ol'
  + 'RSx/An2NFFZi+wyN7ygtgZfwm4mhGb+4zngEESMPFfciPs4/mjTcCYIcPGzH1J9R9I0zNXhTEu8rSrxGNt7XENearj6uMwqHKfxr'
  + 'RMrWKG0Nx1dB08U71kqXyODAEz70AUrvqPv+gTeUPQYBDRoFHdsPPOKJLfFmWBB3+XSJ18y5RgTx3sKNLwgzCbnk/WWCaCLMJj8q'
  + '4AdVZvaGsa7ExYVn6TOYDAvm7VTyO+CVkN3cObI/EfMOoyYkNvGiwWje8yVeo7gAyj1x61+GH48JKvMS5UZG+dZQU4NqxRHfPXVx'
  + 'EQXc9ExGrPCNYV5j3NBANPo5oU9DkmFRxzDfxosmRRrnRJqX7DDxPVPuqOq2dCkeOJFMMXV3aqEqxoNPX+kMlJxtqsFP8Uo7XzRU'
  + 'rONkRVuMirstMShTjsguqFGabeN9w2SOSWPQUZnaiHjxjHmhnicqghyvr12IQNk6fJs4ykPliscu9AXRMxO1mernS5SYv9uyUa9w'
  + 'o6wZ+aQSzAKIEe/biOqdRfgxLfG6o9JniOJY/j1h6nc0O268vkb49HYjIyF9I48QEgZKxp3g4W9aT+aJ8D7c0nCIcGaIglT08+NI'
  + 'ssl6zL2G0uJmSscw9iGukZmUigQv71LfCSEGcad9eRlpJts/IW8NY/OSzlhBbXVUFyvcNqKrLNGEOSpQRPlpyDaGryiZyFI67mhk'
  + 'y6xoEP7QDnCGoC0oTiHKU4hCFdFpfCxsYbD/qA2nh39cxBrtXyOUlGrU2cbsFwrt+owGq67xixUHgy4k50KVLL1dwAkutVXkrFEr'
  + 'r+x4eEcJ2huVuda5Fc9vWdppVXsbJi3HEd+QmamBUJq6W5I6yyfEQxIBCCOrjGBSQ00f5QT3IB3JjjbGNukLHqL7EE3QdVD2MEzX'
  + 'LJGXsBFxrbSoSaMMb22bG9hCp9pdEKx8/9qIHkrtGrQcRwvNuAY23hNhaei6AJPctiS2Mtczf0aVEaSUzJI+ZimW90RRHl7UR7PY'
  + 'bzFRbvd2SHGFWwREkbc7UevpOFSH61HEi2qFJcSpfjmIBud5vd35KvuqXqZGFUKTormEpeFr9xvxFKCRxU1RC9/YvDWkYpMqIzzF'
  + 'qhnsKMrDQybUOQWnmOrhVDr/oQoqUVT0OKCZhvUwIRIDn0FAGJq0KdLIBeWKonlUMVdvVLTlndtfeI2fdeljWOrVaBcFzgtCW5OD'
  + 'Gs6vh0zUq7sPUA2+UBu74QvnEXbrQNLTu4lHRRmFAVGOq4WrMvGiWqv6DKOUKEVJHdBoFX5AGFEGZrXfVxtP2QaF2VOzqeUyxsZP'
  + '5Vn3FOh3PH8t+T55+PxAtzqfMlGc7aoU5HlRXkeRO2HENd+TEUoHtBYUKbZkqM1FeVMcRZQjit278Q7vEKUMZ0UP0Wo4DzRfnV8k'
  + '50NdrMJV9sawthSYhAp/IxT+vl30gAfzjtKrDkRu7+YqjJwFbAVo13nxo9p+3Q0aRgREFz4kVJy0NaAfX5NgxGGmIt6IrFDp3pqp'
  + 'EB0NFLY9Qmr4bSBp4laolQHxrrSNcxdUucHE2k5mEIROVXTu96nB6w/tHag+C7L16ct0mfqN8/HykkVNRdtivw18l247hhZfGPKN'
  + 'S5biQIOCaoV9amtIvKmo+OgSWmlGxx5oQtvxO2voG8aP2k9uiabXMS0rK5begkKAH9VCVZHupte9Z1G8JirV3ftUp9Hry+gSKTf0'
  + 'OA1uNx3YupilCRetkCgMKg0VM3zVNDPh1zBNvCdFM4F7A0Hc66FMEcOLTw29fHi4Ht93Napl5YJDn2jOsIGdNEbzI+7lKL4BA8YC'
  + 'SkSvHn8lWi5sfttDV8ownSKMtzGDb3eey+mMiKYbSuB1SfAObShNGaiUDlLZG+lVUUh3Ary3biVs7IVK7kPVnKGv/ozKxXwTKqv9'
  + '6YJuERVZlqvmp11meDHyJoj3PWtEzrz+7QElhfgOibXx+BI57I6edAgEAt6vhNFJMgB6ql7suAxIES90vSp8uoNVompSojG+of44'
  + 'OMmvOuIUrXaP45LCeINV1AHLGTbJ/sHFInF1pqDgQxeQnc9v22Rkn8WDs9iwVYSlIgobZXzpiQ3wHzdr1ScgVEYTb9T0cHEp7MbK'
  + 'hmG+kgfeUBPjYNe/hD8XYzJyI35HHdSUfLCSS0yyf4gshp0QOkHmdE2g5BpF92qaBi7YTfNSliOBmNlg+fZKrzwRNI0S7ylpul6R'
  + 'vBsflP5xtYsRF0YHUgNOvHsmNKDP5xjs8iy1GH+ZiDU4/XmbzdUs5RrNmZ+s/H2MJtvbDdmhgUVC/cALyUCq+VfPbes3uUGhXnL0'
  + 'rsBlOwXt9rD7BZMrtVXAcE9J3QuyxU0FXGUoxVu/6Pfj2tcyj18tNXZ+kO0osWYxpj5P6qymeWUpE5/chJsuxJq1zo91UUJPuzAy'
  + 'v6UKhHizprm8quXKQcmhnlp5OBKBbYk+TprZPQX6vrjmPHLvD8hUftBaayW3qd/RoVqtu64tlJ4vUPXmidpksTgMStb7lt19ztHF'
  + '3CaJeD9AYsh3ijtr+8DuGRf8i/Cg3nRfGySFJ66teEpJQl8batgG26qEDnQ8s9M7FnHgjSq6OmqseMx7Tp1ikjcHa/RbMRP+6OpE'
  + 'ByLh8VW2jyl7DULxm5NKita2TCSctv08JFwPLFiVzFNus8QHcF1vV/0o2saJUXa2TzBiB2tGzAY3/C/JY05uk+g+7U4h73pEvUes'
  + '0sDoZG0UDlKMC0gMit7yYEb+2fnFG2pJ1WU34npj34yA36m83Kojs+Hc7Zu8tnE7dG5Po4NB/kv8cwTxnpxyWt7lqbJn0MMnkLSF'
  + 'YEN5/9H6KPW4xjVvIRagNeDzo1picEWB6Egn+Odqqe+MKdlDC1M8okZ+wr6PXX9XCdwK92r2/jJBuQ52Qn7CbM7EJkJWqJ2m/bqB'
  + 'iOXuSSLB1t8b24ow0BVGAeiqJQbQwrtXBZY6py/Xh+uNfQsTFYPBUuTjmrUB3g232eU8VWQLO1jz35itdPmA4oiVWVvmdjHCDiP+'
  + '03K12Sv8CUS8zWnaRkt9ugPoOns1Hez6dZvQiDZtoSDcrdSXCPByxzzivSj7HrXPXe72eSMnGPOtKsGIfbwg/aKYELfiJJYMiSoj'
  + 'glv5XmK4qepGxArTg1ngyqiinLh+8ICDgG7tKXT0tvHbRRsbrDOVE26lsquK4U9muq4yKu3jSh6uty0FcKPT9CUPipDVfDtU6RWm'
  + 'oHKDbZ1rrKQPsnEtuNZ1/WCz3YsI9KtqoFZp0YiP/YgaRahnGOjuzIOu+Jd64CBAH6n1IuAJoH2ZCDXAcWMGIrxn+pUAttDUwEmi'
  + 'wxPK5Lis+mkRLPXP3WICocH1V7vtvjGRsE7ikS+q3LuWgPFwX+aPwMvo+GH1IneM1HtEuewqJ4GFYV35SuM4vHyYUYs/UifbHPE0'
  + '4159vYigdJ5jOKL4xf9aCcpNo8MkTUiQ9kJ1+C+NrBHFTrH1F2OxCyRRtZgSpr0DP+/H5ePWBREhb94grIeHt/NIEdW+PJzQLhCk'
  + 'wS0nsmjXW1cDXZDmwkxrZHf1RcBERDHyu24YOuZydvkROSjzusIdBAyVTlXYNEWOiKaQwhmQ6xS7xWjoti3tmuvbQNcUJixXO1pK'
  + '/7qpynWzXtnpd8uCEP3HjqDeJmhanij4eZss2ga6yi8Cz8QFE6KHf6hrRN1Gb0vP73cfEAHC0p+w0xMamdeV1g7iDA9fXqYavyNI'
  + 'UKtrpxSCHKvVggEgBsS2zr+ZI2q30CPX9Tf7VrRNo8so64D08B9mDRX7Nwa2BmVZeQvdggrWShEhWv5DrRdBBPK6GDIvvbKOLgLv'
  + 'lG0G2Iz6PdvwKL1DEVsglIpy4xtDd4FvDtEzSatsqF8ExoQGuCAmHN/H1x4cvsG363v3BcPDfcraBYQ+xykq87ky8Z5tboAespoO'
  + 'XvJuse2EOHjL8PQybXE99fUxhO6aQRLY3gSbAPtZkRjbpmNaarj5GccSbk/ywy76yIp4A+vbauFWkrh7E6KNZ0cQb1eWFxE5yPnh'
  + 'Eyd2PY4s2okcwt8WyuujLzDclAozwr25rUtZOrMpUxZW1AwWy2159dd8THYz4QxysSohbI1dCBJOTrjRQBr5BMSL4lsrS/ccADJz'
  + 'Q8bxeUrwImIYKZiIQCffELlXybNxW6fyovF7GvRDFembVdhgvkx6NSHbaNW3UfSfmpR2cYhxiHeJvaSbsXjE8G1EnHAnuFNstvJW'
  + 'rDHiPeEXQcGHbit5XjX9W5SQjDqrAsOE3iMWJ5yyXPGjkzC202Zveo1ip1pYQneTS1YGGmLa1l0ZStdur8gTAr2GeN/5AUgIsMrw'
  + '7eVl4lroqq946eb6LBds4IInq/rZmqjeH0nUMnj3FhcJaW0opl2cTulS7G42EBwySJ/OK0vofi2olDg74oWrBDf7ZJ1T8dtI4kXs'
  + 'AFObGoQliGsnow6sjFwR4dbaqI5nnX3Wpqz0ARNDp7+VHtXIcxfbSbbgIHIiqsC14d2FEHYph/kFU6q0cTMRvo89C0qC4rvgE80r'
  + 'oueOa8z0whP4ia+POCLbNd6iiRT6L+mLkFvOpg1QhGvtYHV7fwZ4m95RmFH0yAW/Y6jldqBbAnTPJlZOXSgkRAO4uMR77PcwHWVi'
  + 'wW50f528TKyuIZSSURFW2sX2BeWGVBbXATkqNjXRUYHMnbYxklQOCCMils3yEK9XVsJuC930YnJt6hES4TJX73eoYGFk3MZu9K2l'
  + 'a4cY/8Kk6hq/HCK9W8vdriVRQc0UVjf9gdB8ivDyJPCKcjSurcVBWHeXNrKuBrrotamNm8Hu8+E9ggqI/JvG8Eaf0rtGFoUptMsN'
  + 'PvqjGc+jbUIZqRv426OXZw3c2LtlvdHKugsWhkINXVww1dIj7ijpH8QEJ97E5G6Ub/SvE+8PTu6ZqVvroYDrgllN/NCqrlXuyFvN'
  + 'xtjr2gkOmBdIC93lNtdBF3xge3OJl3CU9Err4M41k/7jJ+xuzKd1UKDkTjUdF4dpqQmxyTQJ9tIn2XS1Blu//PLlyK5VeuscdnY9'
  + 'RlUMuN1McLt0Rag2+FqiN30OgbmpgVi8XT+qIRjJDcjUpvYMo/cvqfU0aX7t8uJDKwKKrJLBj1fmXySId/mribetnb2UNp0hqqQo'
  + 'Z1PIBdLdQZIBowGZaFKyNJ3PEV88t1uIATPALdkx6LcAJGlqdfg65X6gn0+HDUFx7qDRgYmV196hEgctbfxrqEBmtrhWi4UJDktG'
  + 's6ykWHKBK5Q04UtPMp6+IvOIxgV2jvHF621Dij3YyB0eIQd9ageFsB8sBwuoMjdBwlpe1PUWYxIOCUn62tKgAHBXE17KG/9s4hUv'
  + 'LqU9XTI2NckZwBWUCxssDI1xemBmww2no969a2do5OJc9kRFkIrl7zRLmZZVqeXUDgr0HcoMl3PUtNORP46HHmkbfQDvvywmLb3e'
  + 'f7LEexccfHPGFxThE5Bthr9sfTu1QG70YVBrYzlcBQ3EhNDg63gHIV5xKhIzVcqX4JFMbLysJOJl3A5nLCZp2es9QQaDNRTz+BFg'
  + 'zlQDzZqFWQ6G6znJy9NH3Kisgzcv8/ibRr/P5QnfQNtaxVp3emiUBd7oz4O56BCC/Kb92YB4/eE3ukatROXX+O5mYnIRKuHgHSwC'
  + 'E/eVDXqEscEfvM84jSLGkOBPfilRKutwX2FbdjphTgTjYehtuFekTYs2HBB4Z3SMP0JpLlqEQAyaNH/xs2533YZ4pQcb+S7fsKmV'
  + '4feXaYMhpSPGkRwPyBKIBThxwmmGLyxiC+KVlz/4FcTbKCI2nw6RMC4y6U1d5Pk1N/R3i4b0MkLUgTNQB9VfIvPonb5LiB1Qo+Qd'
  + 'kJMGj/CfoK59ld7BIXdhKbQ6mtnwo3zXN41sEDeSL1+/xbSZUUrBQfp27aUjWtbKgNiIXH/ArW0OvS/tnmYTUglUzeL5vdhOlHh3'
  + 'RtADrWQ5nNrUKol8DsXR5bT9sSNeEZU2BK+p4RpsvK4vv716omNYFhwGiyZef9Rc8XsJEAIzH6OsnOKR/vL+vzAPdY03iM9o5t75'
  + 'jZhGf/Eaiddfdv8EHvzTJEz6KO4Zf/Cx06trw3ewsIRgnikTAVn0fgm/M41saFh/OJaeE7/8opGK23r4fp2wlSE/csdFYjS3mDSN'
  + 'RH1rIGs3vDca4h3+iVnwVLL2lsMnbJ+grg3fUevJoBH6pc9jpXeAtV5+oZGWcmmIz5eX5virwCus/EtpApp4K0gid5Elex8xjyT3'
  + 'keOQGR67Zgu6dP3WEK+8S28mVRv38iMmjicTdiv56KY8+hx+He/2l99oqq9hvGD+lJdx4SDy3iw1Ui9EfyOEl46qUC2fYleZmXtE'
  + 'z/3wzoxkQjc0NWB7NLmdDGKdXAtyR4l3WYTfODWa5G03S6M44MS7+VUS7y2hzVXTF2IhcRGyPozzjbpGGHsPEdJpDn434uA7csx0'
  + 'orR0NSEntZg2ngy7ypYMcodbE7u2Oeh5lXC/NKSfWJammhPwpOQfSnQpDckpwaY9ToPBpAalpz1FKFXeugiT6M38P8hJdafOcDnL'
  + 'wg3n8sdIxGeGFRyk3xoaGyL05cyjw12XLEpTdfFNVKdRSC6YoD5Sg3lDLrFlkZgJOy2skoEyjgnFBzN1bRx1c23c5uoa+nV7bqXs'
  + '4SvNZCFoAOL7KPFOdicdoIKgsxaOgzhSuHsRMCrqkGNypD9OTM9QqYGe8iEs0KXz+/ZxlJrMiBcTxqe2kwm9S55lakW8HnNu8orD'
  + 'll9GE+90Em8GZdhqaDfrQxnqUrFlQL1DMWCpgE4sA8cdGZiNSQ17RbhsLM8Yox2Umn4YEW/j+XqynQyxZ3DegUq8XNUjklbQNSo4'
  + 'EucEeUxDvNDhOa8g/r+dmeqqOzk/DIxBhLp2GSXzYdYo1WnbokLDwHGWYcq4oeMd26Sp7WQYeehRgH3dkv11YFiWBJXY1KnyNOJN'
  + 'nRzilLsy1KuRXEeWjEDuuLEXKSLzwTZkdHUH1ErmD3182EwNJV5kkyY3BoE9A7n4UgthXGCe+XXI2hQm+ajOCifeb9PQbtWBrr+s'
  + 'VSsO4FlydX3MZj/2IoU7TBa6ybR/EdSGjWXZFxqOExBvKm/SspzYTnZE7Bk/tCohRrwG50qW/UwsZSeUPpbTHOvIyXsWhOVeOTNc'
  + '6DpRdxx24EfFByYF8siYTl9CTz3MONVTU2lEvNgmTV4JRr7BOTcZ9nV8geYs6aFLE7UFA0FDvN+nWI6yZ4l195oFR+yMhIsaTJJL'
  + 'f+r9RDR6Wmsm3MKSuIdK8jtT4g1M7DC2Rt6lOYVh14rBBXiRfm4SlgOugeWziDeBhpM+n3fRS4QCLyJhjPWuCefoUkZZRO0atnCN'
  + 'wHvSs0NpZqFFDCvLn/HUqYRbJETm9anEK3wUI4wN4CHCifd9AuxWSzPsIqaqJWGyxpQgb6TdM5LXYvkbYWsHocFDsTsQeEVIzhIh'
  + '3tRMGpVPlbdOJ3YNyx+kX9BssMfXNcsMVGRpAWN+0kvpP4l4h+bjZaXfMXkBCfBesDCe30baPZHtA63ofxAnc4Mqa1IEdISxg2Hx'
  + 'N4S8l9oo9N9PL1kUCb9mKvqZ2UgN+usfI17PIN8cUZH5YTkRvgcTSLzZAF4c7PLBi0JirN0TuZwp7okQxmml7sEcvmM+OENXyjn+'
  + 'aYSQS5YmSRg6vRFHxlKDr02hAO/40vxYKZVEA2NDjFp7JiDeU3/TPH/LUFHOST74Fs/HwSvLF+IN42b9PayXHg9mUGqCcAsPpW6E'
  + 'HbylYaNPwJXvDT6WQMhbFiUCteui3lfbzS4IPBjBTrRxik2NcfozNpZ4EemPf7DlZZlK4oUAx86TPZhTzIpMlnYJBS/Y1CScjQ6C'
  + 'wzFyQAknxwRez5et2JhnLDCUzVFpdLic3w9RmkD7VCcvq00AP3AHMeUbJaVBYwjpjGndlUC8vsQ2Rll1QxISFJTxYyGRLZiAeEGQ'
  + '732Wl3MyOQ+DX5EfI6QGb+pZYw9FHQGHECy82MLJktFR+qIG4kZGkfew1HyskBME3+Z1tfH8Nr7Yu47bfxbCpDKmXqYxrfQpiHc4'
  + 'MzOteXhkvCW71FMmL614/wTEKwjH6+1XxlRMZPCedI+/zfptrLo9gCSxE4DdwMcPfcL5ItNyAkIjHz7jHtXzCnJC3IgJ1dfrvX/H'
  + 'bP8n6vtYmiiDDQ4Y8e7NAhrrwVuX+/B3m7v9+uXTEO9vjwd7HtM0BE0d/P6ye4LNTpjU4A//bjfa4QRXmNc9cB6+4YBdwdDy/0C7'
  + 'r4McyCgm+vib9osyw0BFD7kRGsaNRF/wddnw7YNufVSk2SgrZMbS0vvaZMBkPfZkXgR7er19LJnVct6c+n67PAZQ2Mf4wFCv+2SY'
  + '0StX6BzOpkR6nzUX/ODv9qOTRUGnHz4U8ZC02MVGLv8xNlHPsHLhJayRVQlfs1Qwbl3tvK6UQA9RmziioVANHuGvdDAE1yE2sYOp'
  + 'mjFAX8x3UMjfuBnvM2/uk84jmRrkAPLXrU4JmhhCZ6zD6RJKe+HL6b0kdhFl7eVbKE/UNw0eEvYKTz6qjYi7YQL3upZ0VJT8Ev08'
  + 'G0lD+lFkrGYM9jHhRntgxFtyaxWfPw6tFTwRo9PScDgnn2caiqTT7+HGhkz+wwlkHYT3ZRo4ktjdImcexZ0iQvbLIcuuboVHwR84'
  + '0sjYVtudx8btY28vlI6C/O1Z69+S3rA2zlofPoNZ6gknXn1wy+tJ5KNBSdbGDL7O80IMUdMuI5iRpYBChCHGZ4gMgx35enQ6F3bF'
  + 'D+k8c9YBjl0wBZ5xGV76Q2l9X8EVBgwQx1e/wrqptCbaP5EUY8K4PcJ+I2TP/fBpK33nLulk+qY+znRtDj9yaZvvo4WW10MmQNuu'
  + 'bwlm8E3wWMhN7VylpEOfGXlSQ6vDy0c5QSb+0+f8nXkegfTYwR0mIjxx7AbrkCnDd9S184eggStk14VY0O0uWLV/GGyhCUFKUIzd'
  + '8HfUKtlIDTFyI5jKbtKt4jM7GyGXr1gz4vuE66ZZZgBttdmsrjpijwuC/boR14dSw1fGebzEyBWLy1DY/T6BhSRdB54avJFTrHAg'
  + 'rXJMT8G29yqJnG/L2fjCwBV2W1C/s56r2km+YJezLXad+ECBaGUqNQz0Gs/YTNYaeCw1ggTZLPz94LuJm2X+sW18N+SNdeVY4DCt'
  + '3CrxLsJSjYD4Lw4m+IK6knnV4BXRycQosC88yHdxIxWCQCtcCnlZ/hCCq2JBhdcDO9OWg3QUfZdPiPb6HtwIUMbbM6+HK4O3cv6b'
  + 'tbo2kLi/XH2O63J/XWbd+iQyh/k7LXizcI3tEUqoGCamKCOsAe8pRrFIGRra7UXZoXUp7FQscBs7B1MELImXti/Ll7DeGD3Qa/xi'
  + 'bWGtlMFbh/+Tp66p0XLOGnFsLXzlHlexbS6b4QUMp1h5BX1PCVkSCPWDM/EJjLyNsKMAb4ZfDde3p2ydAlYjWLGX09vsg2mQ63tb'
  + 'Wi1AllRnbh3oNd4KuNDcWpkUptLKbWlxDmltKacmOCkXPkcTg0wro0ocpv4q6IW0x5+GmpzjwhtroWFrz/nNhADHi9KbfCLWs/Ey'
  + 'jkfdBLD1gs22zhWXk2wo40gNA11pZ6F3SOD1WD6KCCcSCGM/td7yvN4Gnrk5Rmz3kHl9RSjvCcTpksJFjpglEanBn6T6BmY9vi5l'
  + 'BnMM6POasBXAXztg94JNBT0OmhYHilJFkquMYWsYwC7Y2biJZCJi+SjiNX7tO61FYb9pgbsyW65V89XytkGdHEzPbTycxYZ4DWTU'
  + 'ZDxxZ5I0/YOsBED8y3+C+AQFf7aKD06IEuuTmQkM9+BGt9s90K0jehyAx+Ns5p7RhaELw/BqPINI4GWZeQ/Sy68aQg0acNDcVquV'
  + 'zdKJ8kyI6lNDt+q+qvulQW6+35GwwEVJRGrYTZMEDjLq8JN30O81dNak4CmwG79TiPBWfwpwPeiDtC8b3CZQ2vDdQlVlNGLaDL/O'
  + 'pkqctJkslwCmWt88N2IRVrbrLo4OpvpsYDGBAtIoaj3KQhcshMpN0O4KZI2YuNxXgw2bqFhikssz2ZV5KQ7zisYu5XBd/1rorlrg'
  + 'BpAz0bjnEshbO9vp/Cu9wXa4xSvPytI+ePPK49A3tA0hMBOAMmy/6oEnbLqCdAKJEq6renWANsYi8Qv8ZYGAxYk4daupY3IeG7KS'
  + 'mYwWnsTXUmZ/OGTeL5N5V+2brsAVuDWyescSGLQrOpQMV55VabsBeAPSfz3QrGFpV5MPb9e4msCSMfyHNpcq2LWjhewqIJ4Cm7HF'
  + 'YQEOJ6//q8CbqmZXc+bkmRCz9FYq7ALxjl7fBpPi/6j+BBZgdfUm50K+TbOLRVHi3ndzVrThkO7u2iUQCvD23syJ5gVZI5geuvDy'
  + '/Oof3sjPD3ok21I88ZgAJAEcFjLAAq8em0LxCJMyWRXygN2Jd+xqAhfsPOURuOZXivTKpmXiq2X7qgF4S20UoNDxHhsYgKUstnUM'
  + '9Q4jw9jQLO0Thn9tnPYaisNh+RCxaXsnuZA+7f6fe8FkJZZ7D18p/1fABoTyD92jhr9UPFQaHiyDU69W9Eo2JqqqFKKCJXDv4O2t'
  + 'KMNfGTcGmNvUQCE/WtrWvf6bOZ2HrKFFY044FW44igRB2g4PAlJS0gk/fK43XQ9IkzMtkJWoSdx6Ja831KZwktSpPQVyt8KoYNYX'
  + 'HAsUGICXFV8DVZf3t7PubSzd84MV5+hrF3pFLCB793pu64fqHUsMycduUJDnL5MPhTddRxxoI+8ZTDLhk5nRUoJmsAHfQu6EUROh'
  + '7+F/u9tfKff9ZXSv7P4reApwFDvrTevsrpzQrkjce//VIAF+NyTrMbiFdd7CADeO8OKknd0rPMun7hSpVuChGFwZ3tcJK31GXMx5'
  + 'm7VSQTED7x2y22pfF41DTOheLZ8mYAORFj6A3uAN5b5NLi6JqyziF1+GK7zKcRcU89XdDWVIgHHhTQBbUBPKu/GrceO893Cw96xo'
  + 'd++EmcHMvXrCSp+vEBDPutdhkkdNSrfHx+2uqssivy8keBai7PR+Lz207qEXVv4m5U514xzC/HGhgWOGXfngDL5HYb/PRkhqpeeZ'
  + 'SICj1LWGbcHxWOadlc4QN05igV64gNZOclKlO0vPnLQjjlhL/Sx3IDK8aRmF8bXAttvqRyFWUpx+WMm3MxYuWgW3HRZi7nq0lIsI'
  + 'sO1miYO0NtEhsgSMyuMuu2LXfB38728MyTlZ2+MW7qvyD+fmeXzVVDj1DFl3CwW1jjpLbP8322kbM6T6IwexhZy+esrnXHWEVkCI'
  + '0+ioWkkIC8p/tAlX4oqGVMGPl5fJ24/WwqJdFaN41Aq9oYgBgy+Du4cha9towqtGQWjEBAHbI8MS/t4siAF0YWM0pQxB5B3+aoIU'
  + 'CqMLwwtqjchwe85Owbibqrm5BNtmDLFVxKdC+pVQLOLo9eU5zXPXYnfj9NdC9xpX6AjkJhwaMr3Pr/LtuhETosN3gwXJuZphyyna'
  + 'ooR58FSp4cZBKk0NtJN3XpVMD1/L1jArKMDg6n/NRLZ28kRoQfGdPwG5VzMP5E4zX20C3lVzvbWEm72aagiQflDuGEIkBLOBIBd9'
  + 'M74zvKn76DX0XlBzhnnqT9hdcBjK514bXdtYCQ4Wytb5/FwIfX/5G4yYKzY0HvMm1CO1Wm1xpKAgkRq+KwjgK0Xt4zOn4YknSQ3n'
  + 'J0hhQkNCoQvJ6Be+KlKvup6XlnHFxfzlZR72Od47FnCvjsdxmu0hcZxyE+DC7+0lYcozd0nMu5u6ndNtzsV+Ewx8phs4YklmRuFf'
  + 'vZvxuirb6IO3GX8jUwZKvTWoqlvH42WSptl/FHVbTmPVs1w0l6gBIoZ2kkmNvAPvUYPf1c1/IGK2wiQzlprg2lndDuhoV9g82pa5'
  + 'ysCYTUMT8WQmmS9NNuda6MvVthnVfl+3MdOpiZMILNSr5xNvM45Nnke534uZtuf4w+Lcgg7fhB9M51H4p49zmNPY3ezbxZ6WJr4d'
  + 'RV2jTo8PYZWPjC/RuC/xFOEzb+FrufEwFjM9W187Qon/PoNuSh8+jtwmojl+Gk18OYmykuCRezm9nu08YPnmMdvSebpp5/V0Ggu8'
  + 'WT2bmnoxnW1XCeRGh7/yzEGMLEDmgdnv9msnm7fyHzgyobOJdJwrbIVKYqD1/6m3BpQoEaFMayeZsftP1dnqFrktgK/RHt/+DlOH'
  + 'omEFWCniGbr/YPSuoVZpg9zGSWCjTP9pcxdK0LyF/2TJ4dpxrol9Tg5/r8nPStA/fryJOpCh8LTPazGPv6Ph4WNeg3nMYx7zmMc8'
  + '5jGPecxjHvOYxzzmMY95zGMe85jHPOYxj3nMYx7zmMc85jGPecxjHvOYxzzmMY95zGMe85jHPOYxj3nMYx7zmMc85jGPecxjHvOY'
  + 'xzzmMY95zGMe85jHPOYxj3nMYx7zmMc85jGPecxjHvOYxzzmMY95dEcWpdCUPknSNGL/IsqYT07QJzcN3zQjI/8YOsUdDD4uYX0c'
  + 'vGXsV3cWMhv5LuXfan8eGTz/7938otP4sumDyviR+Emmb1HZe3Lc7W2VOPoRdt8m/yu0udbOM+p/XKz6Cfxlov3qhP0uZSvkRPuu'
  + 'Tlszxxn+d/BfKTvWJLo/+BwjDTFYZNoWnQIJmkWPkSen04G3mUKkPpZGPxFviazBiy5kpEIXs9dXaAHe5u3/GOiKBr5JEse3/19z'
  + 'bFtcZupeXNeDAHco3KXDJ6fxYLST6I2ks3/9f3t0SabxcT8foo1y99so+Ibab6LB21lIITbc30VNL+mezRftOhqCN+Xs4d9dYIhl'
  + 'QQG6Ubf/Zaa5yRz1xZe0RJv1rlVHQdgq2guxnYjSWDWLKJQFhdvFntDgDW3Am4XyQt7ehTdTbJaCJZY6FuAdXFyfs08hwUMtjURK'
  + '4o0jJU0Rm5PS3GUM3rtcENO0K8s/LabRoxk6OmGImH1KoDRqT1dETo+xSYkFeFPxgdzD8fccCX2FHlIletuFUQmAEcndifMyHXiv'
  + 'nBcTcg0uupNHM9TeJ/gnKxayhW9Kni2WtmYM3maa8Wem3kQpFgFB0YJD0qxLSlPHITRfOTvwtjBNUOxGSok9QvdcrbSh4FUvZIr/'
  + '61Ue1+pssQV42zvxM1NvqpEMskSLM3oFI4uFswUvZrWLNUJ7ggJHvCVTQgoDr24hcfTCDISOGjOsOqkpeK+zZDz+bzoih2+rwUSq'
  + 'BwETfGF8ZVmDN5MEB70qn2J/0Wx6qvotAl79QqJ/Iey8DG68nScT8GbX10X2O/wXH86IS+W+cuQShnwT/HjwNlg1PZgJIiq3s04U'
  + 'ShvyXYyFxM6DYF7F6e/SRGQI3jvj2uzC32HEI8yAj2uMXHybp9uDd8hgIedgIn/0uG6pt8lwYC1kIovlDXg5vobIFLyP1fik1Bs5'
  + 'I+Shxw5S956VrmAP3gGmUrYaH+KPoclUAi9zIWWxvAVvqjaXtX9kCN4Oo3xO6o1HnMnueSZ0gl8N3qQ3DQMDaoRCMyKfIKGBuZCR'
  + 'dJ6uU1bC6yq8moH30Pms9DP6iDNnxJEMO0jJiL37tWJDX3xJuS+XqPeOJFJpG2It495g8RBGV/Aqb/a4fZsZeHtr8Rl9xMmIE9lf'
  + '7hDfvPBXWhse5g+zd6dD4DygGROnewhednhNNoTR7bJQ2LNuoDUDb+9fkk/oqBgj8fZXm2CO5FfaefvXY8ZnmyFCO9AM8aeE8i+Y'
  + 'Czk8UjfwKiSs20cbgbcvKWSfj3rHfNJgsf8fLrRlFlbkiZg35b95aI3ufAvxAYOvNZDth+LnXUwnyfH+UUbgHczw81FvOkJdG64G'
  + 'oRMk5nbkiWReA//IcO7djY9QsXcADYOFHOL8oWNS39azeHHBO/ykz+cjHnEc5cUgpMOYjgZ8iqkstvCPDNXN3k9RX8UIXhvA7QHe'
  + 'iDz+ij+gwIuZQz6Xj3jEB8nbRSl/8TWa9hc5KVILBRtxbiTqgJ8BNkwWUsZ9rHpK52AZgFdWQT6do2KE7RpZNAot12BwddrYJODt'
  + '3t5G9+TgsYN1oX1wNgs5gGgHvBkRJJS8GIM3Rn3e8QxeSsIl787DIzWGkyppD15nYHmOLBcCUccGqHoKeLEVjDr/FR+82Md/Nupl'
  + '3axZlvFgr4JLJ59Wm5RsDd6eXS4z2SsNFlPajcESxVVnvOcUlDck7HwSH7wxQ8n8RzBvjCwPrl2r9fssfSQRK5OSbcGb9jSrCZkX'
  + 'UdpGgDdWgDdF/G/hizF48W//ZD5iFnixjcHlJz1eHgSsyPW1BO+AHieUeRFfxXPEBlRgyczBSwhwzqeiXpaSjOCFEp9YOsE1dZhe'
  + 'RyvwZlLOhIkDxtGBNxuYq0dYG2LS2iCvbP9v2eAlPj35VNTLMk8ieKH2iqsTpMrccgvwtumNYWYp4qlNZS9IgNkIO29I2XnlpR2g'
  + 'lQteCqSfy0fMkoJkvJA38oFtjmnyucKDDXjjdDASPNnXgA0jlZMClUoQD9vLWA+b/M+DpeeCl7zWPpWPOGJmGqRcxYzvJm0y1RMb'
  + '8FL1njJ7/SShYxsIX8W42IaMBm93LulgWkzw0h/+uXzEHBFeAm9z+2T4MNAJQmqNLcCL+T8Mdiqko8oIpW34F/zvjomoMgSOww9g'
  + 'glfcTsT2hJ+JemMGO0ng1VXGM6D91EpsSPpSQ0rHEsd2F5A+Qg6L530ZFc8rQ5T+FyV4I832fBrqjRgivAReXUnH1CITY5TCRvB9'
  + 'yt2pUOOCQALMhn8Rcb9bilqXIHp7doaGJ+jBG2q25/P4iEM9Y4QyVTgxOUIjSXMa8BIwzZgl5mTgUYaKh69C+gvmd6OlJWI0FCeW'
  + 'JsECb4QU2exvz6fxEUcOp45yyhfvDMwxlO5rYSrDxR9mGoeMO9LKdlfa0OzhxCbhFTnCCVGkgQVeTRhz+NmoNzIBr86gwI8BnxC8'
  + 'RD4TSwJP0Js3UZdowX1wkUWlAez+ETMifEM68OrU1PQzUW/GqaOcGphy+Up+PJnYQMmcKUPEwxKEafDelovwwVksNgbeFK+qywGv'
  + 'ljs+lY84YdRRTk2caGxzTGhnbUgNquPH2q1CD6/COXfFOvIXqV7ExrI5Uckfr73KAK9eavtcPmJdIcU+XvQyU9fwlKUWF5hdYE6I'
  + 'euxCDXojFCUqz3KrtIVENdXY2C+Dghevv8MALwOany48R1OKNjXyyXXwnSh2kzwGlsWl0U3J1MYhomauMiyioc+Y8sHRNEC0nkmo'
  + 'ktiZDXgZyPxc1HstHq6gi9RIHXtQaqaIfaTrI40IiYzw+auamXCqMmAlyrG/iBVm7pQ4Rjh4MyxiXw9ejkv8s5VwSPrNpehWDzxt'
  + '7PETss69IrRhVGV0qsVJnFEF9VPzLmt0SGdChSq3cXSJgbX7xQa8DjO7IPx8HVXCQYRAJPVL4H13R3lKHexctGcimToNiJAQEiz8'
  + 'IVK1OtJEU6Z0PDK6kLcWitHLk8HLs4NFn62Ew63PH2RIipao0BT0lrTT5RHujdPZ2s6Dm1w40UI1VHuRrcFL+Whv6cvXj4PGqrHa'
  + 'k60LBVbIWYOFjCIqYvMZ4GV6IMJPVz0Ha1M5vAK5sn7v7yL8wdmTKqNnquz7/kis06NURgz8e8msvQnBy6XU6BN2WOlmSKLNW9kB'
  + 'j8M/HD5Y3WxVtbSOtmKOw+qrrJ5CyLEOJ9xOy+qKFfF04DWxsH/G5lbilhMDOqZGSCu8mLnOaafj6r2fZttqFbqaak499FfNFP8W'
  + 'Ka8Pxb9nkZiC+Dhd9QjNW9qliFgLKcQH3VKxC/tIq/py6E411k7beCPtx/8H3pKYW+34tKQAAAAASUVORK5CYII=';

return { LOGOTIPO_PROPORCAO, LOGOTIPO };
})();

const M_analytics = (function () {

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

function iniciar() {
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
function evento(nome, dados = {}) {
  if (!ligado || typeof window.gtag !== 'function') return;
  try {
    window.gtag('event', nome, dados);
  } catch (erro) {
    console.debug('analytics:', erro);
  }
}

return { iniciar, evento };
})();

const M_consentimento = (function () {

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

function ler() {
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
function perguntar(aoAceitar) {
  aoDecidir = aoAceitar;
  if (ler() !== null) return;
  if (document.getElementById('tarja-cookies')) return;
  montar();
}

/** Reabre a pergunta — usado pelo link do rodapé. */
function reabrir() {
  if (document.getElementById('tarja-cookies')) return;
  try {
    localStorage.removeItem(CHAVE);
  } catch { /* nada a limpar */ }
  montar();
}

return { ler, perguntar, reabrir };
})();

const M_confirmacao = (function () {
const { RISCOS, RISCO_PX, esfumacado } = M_marca;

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
const COM_VEU = true;

/** Quanto tempo a pílula fica parada no meio, em fração da duração total. */
const PARADA = [0.34, 0.62];
const DURACAO = 2000;

function reduzido() {
  return window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function voar() {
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

return { voar };
})();

const M_catalogo = (function () {
const { brl, TEXTOS } = M_config;
const { icone } = M_pictogramas;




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

function definirTipoCliente(id) {
  tipoAtivo = id === 'cnpj' ? 'cnpj' : 'cpf';
  return tipoAtivo;
}

function tipoAtivoId() {
  return tipoAtivo;
}

const LINHA_POR_TEMA = { dark: 'integral', light: 'fina' };

function definirLinha(linha) {
  linhaAtiva = linha === 'fina' ? 'fina' : 'integral';
  return linhaAtiva;
}

function linha() {
  return linhaAtiva;
}

/**
 * Preço conforme o tipo de cliente. `precoPJ` ausente significa que a loja
 * não publica o valor de atacado daquele item: o site segue somando pelo
 * varejo e marca o pedido como orçamento — ver `semPrecoPJ`.
 */
function precoDe(item, tipoId) {
  if (!item) return 0;
  if (tipoId === 'cnpj' && typeof item.precoPJ === 'number') return item.precoPJ;
  return item.preco;
}

/** true quando o atacado daquele item é sob consulta. */
function semPrecoPJ(item) {
  return !item || typeof item.precoPJ !== 'number';
}

/** Pictograma declarado na categoria; o id dela é prefixado por linha. */
function pictoDaCategoria(categoriaId) {
  const c = dados.categorias.find((x) => x.id === categoriaId);
  return (c && c.picto) || 'generico';
}

async function carregar(url = 'dados/catalogo.json?v=e13e32f7') {
  const resposta = await fetch(url, { cache: 'no-cache' });
  if (!resposta.ok) throw new Error(`catálogo indisponível (HTTP ${resposta.status})`);
  dados = await resposta.json();
  return dados;
}

function porId(id) {
  return dados.itens.find((i) => i.id === id);
}

function categorias() {
  return dados.categorias.filter((c) => c.linha === linhaAtiva);
}

/** Itens da linha em exibição. O carrinho usa `porId`, que varre tudo. */
function itensDaLinha() {
  return dados.itens.filter((i) => i.linha === linhaAtiva);
}

function temOpcoes(item) {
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
function filtrar(termo) {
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
function contarNaOutraLinha(termo) {
  const palavras = termos(termo);
  if (!palavras.length) return 0;
  const outra = linhaAtiva === 'integral' ? 'fina' : 'integral';
  return dados.itens.filter((i) => i.linha === outra && casa(i, palavras)).length;
}

/** Nome da linha que NÃO está em exibição, para o aviso de lista vazia. */
function nomeDaOutraLinha() {
  return linhaAtiva === 'integral' ? 'Linha Cafés' : 'Linha Integrais';
}

/** Desenha as seções no container. */
function renderizar(container, itens, quantidadeDe, termo = '') {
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
function fotosDe(item) {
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

function retrato(item) {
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

return { definirTipoCliente, tipoAtivoId, LINHA_POR_TEMA, definirLinha, linha, precoDe, semPrecoPJ, pictoDaCategoria, carregar, porId, categorias, itensDaLinha, temOpcoes, filtrar, contarNaOutraLinha, nomeDaOutraLinha, renderizar, fotosDe, retrato };
})();

const M_opcoes = (function () {
const interfaceUI = M_interface;
const { brl } = M_config;
const { icone } = M_pictogramas;
const { pictoDaCategoria, precoDe, tipoAtivoId, retrato, fotosDe } = M_catalogo;
const carrinho = M_carrinho;
const zoom = M_zoom;
const confirmacao = M_confirmacao;
const analytics = M_analytics;















let item = null;
let qtd = 1;

/** Mínimo por linha do item em cartaz — 3 por recheio nas empadas. */
function minimoLinha() {
  return (item && Number(item.minimoLinha)) || 1;
}
let el = null;
let aoFechar = null;

function inicializar(refs, callbacks = {}) {
  el = refs;
  aoFechar = callbacks.aoFechar;

  el.fechar.addEventListener('click', fechar);
  el.fundo.addEventListener('click', () => { if (!zoom.aberto()) fechar(); });
  el.mais.addEventListener('click', () => { qtd += 1; sincronizar(); });
  // Não desce abaixo do mínimo da linha: a empada sai de 3 em 3 por recheio,
  // e deixar chegar a 1 só para reclamar depois é armadilha.
  el.menos.addEventListener('click', () => { qtd = Math.max(minimoLinha(), qtd - 1); sincronizar(); });
  el.grupos.addEventListener('change', () => {
    aplicarCascata();
    sincronizar();
  });
  el.confirmar.addEventListener('click', confirmar);

  document.addEventListener('keydown', (e) => {
    // Zoom aberto por cima: o Escape fecha só ele. Ver app.js.
    if (e.key === 'Escape' && !el.painel.hidden && !zoom.aberto()) fechar();
  });
}

function abrir(produto) {
  item = produto;
  qtd = minimoLinha();

  // O MESMO retrato do cartão, inclusive o carrossel: dois construtores para
  // a mesma coisa foi o que fez a foto do painel ficar para trás das do
  // catálogo em cada rodada de mudança desde a v18.
  if (fotosDe(produto).length) {
    el.foto.innerHTML = '';
    el.foto.append(retrato(produto));
    el.foto.classList.remove('item__foto--vazia');
  } else {
    el.foto.innerHTML = icone(pictoDaCategoria(produto.categoria), 'item__picto');
    el.foto.classList.add('item__foto--vazia');
  }
  el.titulo.textContent = produto.nome;
  el.desc.textContent = produto.descricao;
  el.grupos.innerHTML = (produto.opcoes || []).map(desenharGrupo).join('');
  el.erro.hidden = true;

  aplicarCascata();
  desenharJaNoPedido();
  explicarMinimo();

  el.painel.hidden = false;
  el.fundo.hidden = false;
  document.body.classList.add('travado');
  interfaceUI.isolarFundo(el.painel);
  sincronizar();
  el.painel.focus();
}

function fechar() {
  el.painel.hidden = true;
  el.fundo.hidden = true;
  document.body.classList.remove('travado');
  interfaceUI.liberarFundo();
  item = null;
  if (aoFechar) aoFechar();
}

function desenharGrupo(grupo) {
  const tipo = grupo.tipo === 'multipla' ? 'checkbox' : 'radio';
  const regra =
    grupo.tipo === 'multipla'
      ? `Escolha até ${grupo.max || grupo.escolhas.length}`
      : grupo.obrigatoria
        ? 'Escolha 1 — obrigatório'
        : 'Escolha 1';

  const escolhas = grupo.escolhas
    .map((escolha, i) => {
      const id = `op-${grupo.id}-${escolha.id}`;
      // Nada vem pré-marcado: numa cascata, deixar a primeira massa marcada
      // faria metade das pessoas pedir Massa Integral sem ter escolhido.
      const marcado = '';
      const extra = escolha.preco ? `<span class="escolha__preco">+ ${brl.format(escolha.preco)}</span>` : '';
      return `
        <li class="escolha">
          <input type="${tipo}" id="${id}" name="grupo-${grupo.id}"
                 data-grupo="${grupo.id}" data-escolha="${escolha.id}"
                 value="${escolha.preco || 0}" ${marcado}>
          <label for="${id}">${escolha.nome}${extra}</label>
        </li>`;
    })
    .join('');

  return `
    <fieldset class="grupo" data-grupo="${grupo.id}" data-tipo="${grupo.tipo}"
      data-max="${grupo.max || 99}" data-obrigatoria="${!!grupo.obrigatoria}"
      ${grupo.depende ? `data-depende="${grupo.depende}" hidden` : ''}>
      <legend class="grupo__titulo">${grupo.nome}</legend>
      <p class="grupo__regra">${regra}</p>
      <ul class="escolhas">${escolhas}</ul>
    </fieldset>`;
}

/**
 * Cascata: um grupo com `data-depende` só aparece depois que o grupo do qual
 * ele depende tem escolha. Na empada é massa → recheio.
 *
 * Mostrar os dois de uma vez parece mais rápido e não é: a pessoa escolhe o
 * recheio primeiro, esquece a massa, e o painel reclama de um campo que ela
 * nem viu. A cascata força a ordem que o produto tem.
 */
function aplicarCascata() {
  for (const fs of el.grupos.querySelectorAll('.grupo[data-depende]')) {
    const pai = el.grupos.querySelector(`.grupo[data-grupo="${fs.dataset.depende}"]`);
    const pronto = pai && pai.querySelector('input:checked');
    fs.hidden = !pronto;
    if (!pronto) fs.querySelectorAll('input:checked').forEach((i) => { i.checked = false; });
  }
  // O botão de confirmar NÃO é desabilitado. Desabilitado ele não responde ao
  // clique, e a pessoa fica sem saber o que falta — só o cursor muda, o que
  // não é aviso nenhum. Clicável, ele dispara a validação nativa do
  // navegador, que aponta o campo e diz o que fazer.
  // Os de quantidade seguem bloqueados: sem configuração não há o que contar.
  const faltando = !!faltandoObrigatorio();
  el.mais.disabled = faltando;
  el.menos.disabled = faltando;
}

/**
 * Diz por que o contador começa em 3 e não desce.
 *
 * Sem a frase, o botão de diminuir que não responde lê como defeito — foi
 * exatamente assim que pareceu a quem conhece o site por dentro. A regra
 * existe, mas estava só na cabeça de quem a escreveu.
 */
function explicarMinimo() {
  if (!el.minimoNota) return;
  const min = minimoLinha();
  if (min <= 1) { el.minimoNota.hidden = true; return; }
  el.minimoNota.textContent = item.agruparPor
    ? `Mínimo de ${min} unidades por configuração — cada combinação de massa e recheio conta separado.`
    : `Mínimo de ${min} unidades deste produto.`;
  el.minimoNota.hidden = false;
}

/** Volta ao começo: massa em branco, recheio escondido, quantidade no mínimo. */
function reiniciarSelecao() {
  el.grupos.querySelectorAll('input:checked').forEach((i) => { i.checked = false; });
  qtd = minimoLinha();
  aplicarCascata();
}

function lerEscolhas() {
  const selecionadas = [];
  for (const fieldset of el.grupos.querySelectorAll('.grupo')) {
    const grupoId = fieldset.dataset.grupo;
    const grupo = item.opcoes.find((g) => g.id === grupoId);
    const marcados = [...fieldset.querySelectorAll('input:checked')];

    if (fieldset.dataset.tipo === 'multipla') {
      const max = Number(fieldset.dataset.max);
      // Trava o excedente em vez de deixar marcar e reclamar depois.
      const cheio = marcados.length >= max;
      fieldset.querySelectorAll('input').forEach((i) => {
        i.disabled = cheio && !i.checked;
      });
    }

    for (const input of marcados) {
      const escolha = grupo.escolhas.find((e) => e.id === input.dataset.escolha);
      selecionadas.push({
        grupoId,
        grupoNome: grupo.nome,
        escolhaId: escolha.id,
        nome: escolha.nome,
        preco: escolha.preco || 0
      });
    }
  }
  return selecionadas;
}

/**
 * Aviso de campo não preenchido, pela validação NATIVA do navegador — a
 * bolha cinza que ele mesmo desenha, ancorada no campo.
 *
 * Por que nativa e não um aviso desenhado no site: a bolha do navegador rola
 * a página até o campo, aponta para ele e usa o vocabulário visual que a
 * pessoa já conhece de qualquer formulário. Um aviso no estilo do site seria
 * mais um elemento colorido numa tela que já tem muitos, e não apontaria para
 * lugar nenhum.
 *
 * `setCustomValidity` troca o texto padrão ("Selecione um destes itens") por
 * um que nomeia o produto. A limpeza é imediata porque uma mensagem
 * customizada pendurada no campo o mantém inválido para sempre.
 */
function avisarNativo(grupoNome) {
  const fs = [...el.grupos.querySelectorAll('.grupo')]
    .find((f) => f.dataset.obrigatoria === 'true' && !f.querySelector('input:checked'));
  const alvo = fs && fs.querySelector('input');
  if (!alvo) return;

  // Sem artigo antes do nome do grupo: "a massa" é feminino e "o recheio" é
  // masculino, e uma frase única com artigo erra metade das vezes.
  alvo.setCustomValidity(`Escolha uma opção em "${grupoNome}" antes de adicionar.`);
  alvo.reportValidity();
  // Solta a mensagem logo em seguida: presa, ela reprovaria o campo mesmo
  // depois de a pessoa escolher.
  setTimeout(() => alvo.setCustomValidity(''), 60);
}

function faltandoObrigatorio() {
  for (const fieldset of el.grupos.querySelectorAll('.grupo')) {
    if (fieldset.dataset.obrigatoria !== 'true') continue;
    if (!fieldset.querySelector('input:checked')) {
      return fieldset.querySelector('.grupo__titulo').textContent;
    }
  }
  return null;
}

function sincronizar() {
  if (!item) return;
  const escolhas = lerEscolhas();
  const unitario = precoDe(item, tipoAtivoId()) + escolhas.reduce((s, e) => s + e.preco, 0);
  el.qtd.textContent = qtd;
  // O valor é PRÉVIA: muda com a quantidade e só entra no pedido quando a
  // pessoa confirma. É o que permite subir para 6, ver o total e desistir
  // sem ter mexido no carrinho.
  const desta = unitario * qtd;
  el.total.textContent = brl.format(desta);

  // A conta do carrinho fica à vista enquanto a pessoa mexe na quantidade:
  // o que já está no pedido e quanto fica SE esta seleção entrar. Sem isso a
  // decisão é cega — o valor do carrinho só aparecia depois de adicionar, e
  // aí desistir já significava remover.
  if (el.conta) {
    const atual = carrinho.totais().subtotal;
    el.conta.innerHTML =
      `<span class="item-conta__parte">No pedido: <b>${brl.format(atual)}</b></span>` +
      `<span class="item-conta__seta" aria-hidden="true">→</span>` +
      `<span class="item-conta__parte item-conta__parte--fica">Fica: <b>${brl.format(atual + desta)}</b></span>`;
    el.conta.hidden = false;
  }
  if (el.config) {
    // Só para item com escolhas: num salgado o rótulo repetiria o título do
    // painel, que está dois dedos acima.
    const nomes = escolhas.map((e) => e.nome).join(' · ');
    el.config.textContent = nomes;
    el.config.hidden = !nomes;
  }
  el.erro.hidden = true;
}

/**
 * Adiciona SEM fechar o painel.
 *
 * Antes cada recheio custava um ciclo inteiro: abrir, escolher, adicionar,
 * o painel fechava, achar a empada na lista de novo, clicar em "Escolher"
 * de novo. Para seis recheios eram seis voltas. Quem monta um pedido de
 * empada quase sempre quer mais de um recheio, então o padrão certo é o
 * contrário: o painel fica, o resumo do que já entrou aparece, e o próximo
 * recheio é um clique.
 *
 * Fechar virou ação explícita — o botão "Concluir".
 */
function confirmar() {
  const pendente = faltandoObrigatorio();
  if (pendente) {
    avisarNativo(pendente);
    return;
  }
  const escolhas = lerEscolhas();
  const preco = precoDe(item, tipoAtivoId());
  carrinho.adicionar(item, escolhas, qtd, preco);

  // Nome padrão do GA4, não um inventado: `add_to_cart` alimenta os
  // relatórios prontos de produto, e aí a loja vê o ranking do cardápio
  // sem ninguém precisar montar relatório nenhum.
  analytics.evento('add_to_cart', {
    currency: 'BRL',
    value: preco * qtd,
    items: [{ item_id: item.id, item_name: item.nome, price: preco, quantity: qtd }]
  });

  // Volta ao PRIMEIRO passo da cascata, não à escolha anterior: a próxima
  // empada pode ser de outra massa, e deixar a massa marcada faria a pessoa
  // repetir sem perceber. Quem quer repetir a mesma combinação só reescolhe.
  // O voo sai do botão que foi tocado: é de lá que a pessoa está olhando.
  confirmacao.voar(el.confirmar);
  reiniciarSelecao();
  el.erro.hidden = true;
  desenharJaNoPedido();
  sincronizar();
  if (aoFechar) aoFechar();   // repinta lista, barra e resumo lá fora
}

/**
 * O que já entrou no pedido deste item, separado por recheio. Sem isso a
 * pessoa perde a conta de quantos de cada já pediu — que é justamente a
 * informação de que ela precisa para decidir o próximo.
 */
function desenharJaNoPedido() {
  if (!el.jaNoPedido || !item) return;
  const linhas = carrinho.linhas().filter((l) => l.itemId === item.id);
  if (!linhas.length) { el.jaNoPedido.hidden = true; el.jaNoPedido.innerHTML = ''; return; }
  const total = linhas.reduce((n, l) => n + l.qtd, 0);
  const min = minimoLinha();

  // Com `agruparPor` o espelho sai por massa — "0% Glúten: 3 frango, 3
  // camarão". Sem ele, lista plana, que é o certo para item sem cascata.
  const corpo = item.agruparPor
    ? carrinho.agrupadoPor(item.id, item.agruparPor).map((g) => `
        <li class="ja__grupo">
          <span class="ja__chave">${g.chave}</span>
          <span class="ja__itens">${g.itens.map((i) =>
            `<span class="${i.qtd < min ? 'ja__curto' : ''}">${i.qtd} ${i.nome.toLowerCase()}</span>`
          ).join(', ')}</span>
        </li>`).join('')
    : linhas.map((l) => {
        const nome = carrinho.descreverEscolhas(l) || l.nome;
        const falta = l.qtd < min;
        return `<li class="ja__item${falta ? ' ja__item--falta' : ''}">
          <span>${nome}</span><span>${l.qtd}${falta ? ` · mínimo ${min}` : ''}</span>
        </li>`;
      }).join('');

  const curtos = linhas.some((l) => l.qtd < min);
  el.jaNoPedido.innerHTML =
    `<p class="ja__titulo">No pedido: ${total} ${total === 1 ? 'unidade' : 'unidades'}</p>` +
    `<ul class="ja__lista">${corpo}</ul>` +
    (curtos ? `<p class="ja__aviso">Mínimo de ${min} por recheio, em cada massa.</p>` : '');
  el.jaNoPedido.hidden = false;
}

return { inicializar, abrir, fechar };
})();

const M_comprovante = (function () {
const { LOJA, PIX, MODO_TESTE, MODO_DEMO, brl, CALENDARIO } = M_config;
const { descreverEscolhas } = M_carrinho;
const { LOGOTIPO, LOGOTIPO_PROPORCAO } = M_marca_pdf;






// Paleta oficial do manual, em RGB para o jsPDF.
// O cupom usa a versão amarela: campo Amarelo Espoleta com lettering
// em preto. O ciano não entra aqui porque o jsPDF não faz o contorno
// preto que o manual exige para o ciano sobre amarelo.
const VERDE = [5, 85, 32];     // Verde Profundo #055520
const PRETO = [11, 11, 11];    // Preto #0B0B0B
// Amarelo e verde do manual ficam fora do cupom: o documento é monocromático
// fora o logotipo, e cor chapada em impressora térmica vira borrão cinza.
const DOURADO = [234, 180, 45];// Dourado #EAB42D

const L = 80; // largura do cupom em mm
const M = 6; // margem lateral

/**
 * Escreve texto, e nunca derruba o comprovante inteiro por causa de um
 * campo vazio.
 *
 * O jsPDF lança `Invalid arguments passed to jsPDF.text` quando recebe
 * `undefined`, e como toda a geração roda dentro de um try/catch só, um
 * único campo ausente apagava o PDF inteiro — foi exatamente o que
 * aconteceu quando a chamada da marca foi dividida em verde e amarela e
 * `LOJA.chamada` deixou de existir sem que nada aqui acusasse.
 * Linha vazia agora simplesmente não é impressa.
 */
function escrever(doc, texto, x, y, opcoes) {
  if (texto === undefined || texto === null) return;
  // Array é a forma do jsPDF para várias linhas; achatar em string juntaria
  // tudo com vírgula numa linha só, que foi o que o rodapé virou.
  if (Array.isArray(texto)) {
    const linhas = texto.filter((t) => t !== undefined && t !== null).map(String);
    if (!linhas.length) return;
    doc.text(linhas, x, y, opcoes);
    return;
  }
  const s = String(texto);
  if (!s.trim()) return;
  doc.text(s, x, y, opcoes);
}

/** (61) 99835-2232 — mesmo formato da mensagem do WhatsApp. */
function telefone(bruto) {
  const d = String(bruto || '').replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(bruto || '').trim();
}

/** A chamada acompanha a versão da marca que o cliente está vendo. */
function chamadaDaVersao() {
  const verde = typeof document !== 'undefined'
    && document.documentElement.dataset.tema === 'dark';
  const par = verde
    ? [LOJA.chamadaVerde, LOJA.chamadaVerde2]
    : [LOJA.chamadaAmarela, LOJA.chamadaAmarela2];
  return par.filter(Boolean).join(' · ');
}

/**
 * Gera o comprovante de pedido.
 * Este PDF é documento COMERCIAL. Não substitui NFC-e nem qualquer
 * documento fiscal eletrônico autorizado pela SEFAZ.
 */
function gerarComprovante(pedido) {
  const { jsPDF } = window.jspdf;
  const altura = estimarAltura(pedido);
  const doc = new jsPDF({ unit: 'mm', format: [L, altura], compress: true });

  let y = 0;

  // Cabeçalho: só o logotipo, sem campo de cor atrás.
  //
  // A faixa amarela saiu porque ela é recurso de embalagem, não de
  // documento: num cupom de 80 mm ela ocupava um quarto da altura útil
  // para repetir uma informação que o próprio lettering já dá. Sem o
  // campo, o logotipo vem em ciano com contorno preto sobre o branco do
  // papel — a mesma construção do manual, que é o contorno quem garante
  // a leitura do ciano em qualquer fundo.
  //
  // O lettering é imagem, e não texto em Helvetica: a marca é desenho,
  // e aproximá-la com uma fonte itálica qualquer era o que o cupom vinha
  // fazendo.
  const logoLarg = 46;
  const logoAlt = logoLarg / LOGOTIPO_PROPORCAO;
  doc.addImage(LOGOTIPO, 'PNG', (L - logoLarg) / 2, 5, logoLarg, logoAlt);

  doc.setTextColor(...PRETO);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  escrever(doc, chamadaDaVersao(), L / 2, 5 + logoAlt + 4, { align: 'center', maxWidth: L - 8 });

  y = 5 + logoAlt + 10;

  if (MODO_TESTE || MODO_DEMO) {
    doc.setFillColor(...PRETO);
    doc.rect(0, y - 4, L, 6, 'F');
    doc.setTextColor(...DOURADO);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    escrever(doc, MODO_DEMO ? 'DEMONSTRACAO — SEM VALOR FISCAL' : 'RESUMO DE TESTE — SEM VALIDADE', L / 2, y, { align: 'center' });
    y += 8;
  }

  doc.setTextColor(...PRETO);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  escrever(doc, `Pedido ${pedido.numero}`, M, y);
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  escrever(doc, pedido.dataHora, M, y);
  y += 5;

  y = bloco(doc, y, [
    ['Cliente', pedido.cliente],
    [pedido.tipoCliente ? pedido.tipoCliente.documento : 'Documento', pedido.documento],
    ['Contato', telefone(pedido.contato) || '—'],
    // Na entrega vale o nome da LOCALIDADE, não o da faixa: "Guará" diz de
    // onde é a entrega, "Até 25 km" só diz quanto custou. Na retirada, o
    // endereço que importa é o da loja.
    [pedido.entrega.taxa === 0 ? 'Retirada' : 'Entrega',
     pedido.entrega.taxa === 0
       ? (pedido.retiradaEndereco || pedido.entrega.nome)
       : (pedido.localidade ? pedido.localidade.nome : pedido.entrega.nome)],
    ...(pedido.endereco ? [['Endereço', pedido.endereco]] : []),
    // A data combinada entra no comprovante, e não só na conversa: é o
    // papel que fica com o cliente, e é nele que ele vai conferir o dia
    // quando a semana virar.
    ...(pedido.dataEntregaTexto
      ? [['Quando', pedido.dataEntregaTexto + (pedido.janela ? ` · ${pedido.janela.toLowerCase()}` : '')]]
      : []),
    ['Pagamento', pedido.pagamento + (pedido.troco ? ` (troco para ${pedido.troco})` : '')]
  ]);

  y += 1;
  linha(doc, y);
  y += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  escrever(doc, 'Item', M, y);
  escrever(doc, 'Valor', L - M, y, { align: 'right' });
  y += 3;
  linha(doc, y);
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  for (const item of pedido.itens) {
    const rotulo = `${item.qtd}x ${item.nome}`;
    const linhas = doc.splitTextToSize(rotulo, L - M * 2 - 18);
    escrever(doc, linhas, M, y);
    escrever(doc, brl.format(item.precoUnit * item.qtd), L - M, y, { align: 'right' });
    y += linhas.length * 3.6;

    const opcoes = descreverEscolhas(item);
    if (opcoes) {
      doc.setFontSize(6.5);
      doc.setTextColor(90, 90, 90);
      const detalhe = doc.splitTextToSize(opcoes, L - M * 2 - 20);
      escrever(doc, detalhe, M + 3, y + 2.6);
      y += detalhe.length * 3 + 2.6;
      doc.setFontSize(7.5);
      doc.setTextColor(...PRETO);
    }
    y += 1.6;
  }

  y += 1;
  linha(doc, y);
  y += 5;

  y = totalLinha(doc, y, 'Unidades', String(pedido.unidades), false);
  y = totalLinha(doc, y, 'Subtotal', brl.format(pedido.subtotal), false);
  if (pedido.taxa === null) {
    y = totalLinha(doc, y, 'Taxa de entrega', 'a combinar', false);
  } else if (pedido.taxa > 0) {
    y = totalLinha(doc, y, 'Taxa de entrega', brl.format(pedido.taxa), false);
  }
  const consulta = pedido.sobConsulta;
  y = totalLinha(doc, y, consulta ? 'Total de referência' : 'Total',
                 brl.format(pedido.total), true);

  // Sem preço de atacado publicado, o papel não pode sair parecendo conta
  // fechada: o aviso fica logo abaixo do total, não no rodapé.
  if (consulta) {
    y += 2.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    const motivos = [];
    if (pedido.consultaAtacado) {
      motivos.push('Valores somados pelo preço de varejo; o de atacado para ' +
                   'pessoa jurídica é sob consulta.');
    }
    if (pedido.consultaEntrega) {
      motivos.push('A taxa de entrega acima de 25 km não está ' +
                   'incluída no total e será combinada com a loja.');
    }
    const aviso = doc.splitTextToSize(
      `ORÇAMENTO. ${motivos.join(' ')} A loja confirma os valores.`, L - M * 2);
    escrever(doc, aviso, M, y);
    y += aviso.length * 3.1;
  }

  // Prazo da linha integral. Entra ANTES das observações do cliente porque é
  // condição da loja, não recado de quem pediu — e quem olhar o comprovante
  // depois precisa achar o prazo sem procurar.
  if (pedido.temIntegral) {
    y += 2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    const prazo = doc.splitTextToSize(
      `${CALENDARIO.integral.entrega}. ${CALENDARIO.integral.producao}.`,
      L - M * 2);
    escrever(doc, prazo, M, y);
    y += prazo.length * 3.1;
  }

  if (pedido.observacoes) {
    y += 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    escrever(doc, 'Observações', M, y);
    y += 3.8;
    doc.setFont('helvetica', 'normal');
    const obs = doc.splitTextToSize(pedido.observacoes, L - M * 2);
    escrever(doc, obs, M, y);
    y += obs.length * 3.6;
  }

  if (PIX.chave) {
    y += 3;
    doc.setFontSize(7);
    doc.setFont('helvetica', 'bold');
    escrever(doc, `Pix (${PIX.tipo}): `, M, y);
    doc.setFont('helvetica', 'normal');
    escrever(doc, PIX.chave, M + 22, y);
    y += 4;
  }

  y += 3;
  linha(doc, y);
  y += 4.5;
  doc.setFontSize(6);
  doc.setTextColor(90, 90, 90);
  const rodape = doc.splitTextToSize(
    'Resumo do pedido. Não comprova pagamento: o recibo do Pix, no app do '
      + 'banco, é que faz isso. Documento de uso comercial, sem valor fiscal, '
      + 'não substitui NFC-e, NF-e ou NFS-e. ' +
      `${LOJA.nome} ${LOJA.descritivo} — ${LOJA.endereco} — Tele-entrega ${LOJA.telefoneExibicao} — ${LOJA.instagram}`,
    L - M * 2
  );
  escrever(doc, rodape, M, y);

  return { doc, nomeArquivo: `pedido-${pedido.numero}.pdf` };
}

function bloco(doc, y, pares) {
  doc.setFontSize(7.5);
  for (const [rotulo, valor] of pares) {
    if (!valor) continue;
    doc.setFont('helvetica', 'bold');
    escrever(doc, `${rotulo}:`, M, y);
    doc.setFont('helvetica', 'normal');
    const texto = doc.splitTextToSize(String(valor), L - M * 2 - 20);
    escrever(doc, texto, M + 20, y);
    y += texto.length * 3.6 + 0.8;
  }
  return y;
}

function totalLinha(doc, y, rotulo, valor, forte) {
  doc.setFont('helvetica', forte ? 'bold' : 'normal');
  doc.setFontSize(forte ? 10 : 8);
  doc.setTextColor(...(forte ? VERDE : PRETO));
  escrever(doc, rotulo, M, y);
  escrever(doc, valor, L - M, y, { align: 'right' });
  doc.setTextColor(...PRETO);
  return y + (forte ? 6 : 4.4);
}

function linha(doc, y) {
  doc.setDrawColor(200, 200, 200);
  doc.setLineWidth(0.2);
  doc.line(M, y, L - M, y);
}

function estimarAltura(pedido) {
  // 132: o cabeçalho com o logotipo é ~4 mm mais alto que a antiga faixa de
  // texto, e a nota de rodapé ganhou a frase sobre o recibo do Pix. Sobra
  // folga de propósito — cupom curto demais corta o rodapé, cupom com 5 mm
  // sobrando não incomoda ninguém.
  const base = 132;
  const porItem = 6;
  const porOpcao = pedido.itens.filter((i) => i.escolhas && i.escolhas.length).length * 5;
  const obs = pedido.observacoes ? Math.ceil(pedido.observacoes.length / 45) * 4 + 10 : 0;
  const endereco = pedido.endereco ? 8 : 0;
  return base + pedido.itens.length * porItem + porOpcao + obs + endereco + (MODO_TESTE || MODO_DEMO ? 8 : 0);
}

return { gerarComprovante };
})();

const M_whatsapp = (function () {
const { LOJA, MODO_TESTE, numeroDestino, brl, CALENDARIO } = M_config;
const { descreverEscolhas } = M_carrinho;




// Alguns clientes truncam deep links muito longos. Mantemos folga.
const LIMITE = 1500;

/**
 * Linha divisória. Curta de propósito: o WhatsApp não quebra linha no meio
 * de uma sequência sem espaço, e uma régua longa estoura a largura em tela
 * pequena e vira duas linhas tortas.
 */
const REGUA = '━━━━━━━━━━━━━━━━';

/** Rótulo em negrito e caixa alta — único recurso de hierarquia que o
 *  WhatsApp oferece, já que não há tamanho nem cor de fonte. */
function secao(titulo) {
  return `*${titulo.toUpperCase()}*`;
}

/** (61) 99835-2232 — a loja lê e disca sem reformatar na cabeça. */
function telefone(bruto) {
  const d = String(bruto || '').replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(bruto || '').trim();
}

function montarTexto(pedido, { compacto = false } = {}) {
  const l = [];

  if (MODO_TESTE) l.push('*[TESTE] Pedido de teste — não processar*', '');

  // O aviso de orçamento vem antes dos números, e não depois: quem lê no
  // celular decide nos primeiros segundos se aquilo é um valor fechado.
  if (pedido.sobConsulta) {
    const faltas = [];
    if (pedido.consultaAtacado) faltas.push('valores de atacado');
    if (pedido.consultaEntrega) faltas.push('taxa de entrega');
    l.push(`*ORÇAMENTO — ${faltas.join(' e ')} a confirmar*`, '');
  }

  // Cabeçalho: número do pedido é o que a loja usa para achar a conversa
  // depois, então é a primeira linha e a única em negrito aqui.
  l.push(`*PEDIDO ${pedido.numero}*`);
  l.push(`_${LOJA.nome} ${LOJA.descritivo.charAt(0) + LOJA.descritivo.slice(1).toLowerCase()} · ${pedido.dataHora}_`);
  l.push('');

  // ITENS primeiro, e não os dados do cliente: a primeira pergunta de quem
  // recebe o pedido é o que precisa produzir. Endereço e contato só
  // importam depois que a produção está decidida.
  l.push(REGUA);
  l.push(secao('itens'));
  for (const li of pedido.itens) {
    const valor = brl.format(li.precoUnit * li.qtd);
    const opcoes = descreverEscolhas(li);
    if (compacto) {
      l.push(`${li.qtd}x ${li.nome}${opcoes ? ` (${opcoes})` : ''} — ${valor}`);
    } else {
      l.push(`• ${li.qtd}x ${li.nome} — ${valor}`);
      if (opcoes) l.push(`   ${opcoes}`);
    }
  }

  // QUANDO logo depois dos itens: é a informação que decide a agenda de
  // produção da semana.
  if (pedido.dataEntregaTexto) {
    l.push('');
    l.push(secao('quando'));
    l.push(`${pedido.dataEntregaTexto}${pedido.janela ? ` · ${pedido.janela.toLowerCase()}` : ''}`);
  }

  l.push('');
  const ehRetirada = pedido.entrega.taxa === 0;
  if (ehRetirada) {
    l.push(secao('retirada'));
    if (pedido.retiradaEndereco) l.push(pedido.retiradaEndereco);
  } else {
    const onde = pedido.localidade ? ` · ${pedido.localidade.nome}` : '';
    l.push(secao('entrega') + onde);
    if (pedido.endereco) l.push(pedido.endereco);
  }

  l.push('');
  l.push(secao('cliente'));
  l.push(pedido.documento
    ? `${pedido.cliente} · ${pedido.tipoCliente.documento} ${pedido.documento}`
    : pedido.cliente);
  if (pedido.contato) l.push(telefone(pedido.contato));

  l.push('');
  l.push(secao('pagamento'));
  l.push(`${pedido.pagamento}${pedido.troco ? ` — troco para ${pedido.troco}` : ''}`);

  if (pedido.observacoes) {
    l.push('');
    l.push(secao('observações'));
    l.push(pedido.observacoes);
  }

  // Fechamento: total por último, isolado pela régua, porque é o número que
  // a loja confere em voz alta com o cliente.
  l.push('');
  l.push(REGUA);
  l.push(`${pedido.unidades} unidades · subtotal ${brl.format(pedido.subtotal)}`);
  if (pedido.taxa === null) l.push('Entrega: a combinar');
  else if (pedido.taxa > 0) l.push(`Entrega: ${brl.format(pedido.taxa)}`);
  if (pedido.sobConsulta) {
    l.push(`*TOTAL DE REFERÊNCIA: ${brl.format(pedido.total)}*`);
    const faltas = [];
    if (pedido.consultaAtacado) faltas.push('valor de atacado');
    if (pedido.consultaEntrega) faltas.push('taxa de entrega');
    l.push(`_falta confirmar: ${faltas.join(' e ')}_`);
  } else {
    l.push(`*TOTAL: ${brl.format(pedido.total)}*`);
  }

  // Prazo da linha integral por escrito na conversa: o que não está na
  // conversa não existe na hora de cobrar o combinado.
  if (pedido.temIntegral) {
    l.push('');
    l.push(`_${CALENDARIO.integral.entrega}._`);
  }

  const texto = l.join('\n');
  if (texto.length > LIMITE && !compacto) return montarTexto(pedido, { compacto: true });
  return texto;
}

/** encodeURIComponent já converte \n em %0A, que é o que o WhatsApp espera. */
function montarLink(pedido) {
  return `https://wa.me/${numeroDestino()}?text=${encodeURIComponent(montarTexto(pedido))}`;
}

/**
 * Abre o link numa aba nova, preservando o catálogo.
 *
 * Ir embora da página, como fazíamos antes, custava caro: quem voltava pelo
 * botão do navegador encontrava o carrinho vazio em qualquer aparelho onde o
 * localStorage estivesse desligado, e quem queria acrescentar um item depois
 * de ver o resumo tinha que montar tudo de novo.
 *
 * `window.open` sem `noopener` na string de opções é proposital: com ela, o
 * Chrome devolve `null` por padrão e não dá para distinguir "abriu" de
 * "bloqueado". Abrimos, e desligamos o `opener` logo em seguida — mesmo
 * efeito de segurança, com retorno utilizável.
 *
 * Se mesmo dentro do clique a aba for bloqueada (iOS antigo, bloqueador
 * agressivo), navega na própria aba: perder o catálogo aberto é ruim, perder
 * o pedido é pior.
 */
function emNovaAba(url) {
  let aba = null;
  try {
    aba = window.open(url, '_blank');
  } catch { /* alguns navegadores lançam em vez de devolver null */ }
  if (aba) {
    try { aba.opener = null; } catch { /* cross-origin, já está isolado */ }
    return;
  }
  window.location.href = url;
}

function abrir(pedido) {
  emNovaAba(montarLink(pedido));
}

/**
 * Pergunta avulsa, fora do fluxo de pedido. Vai com um cabeçalho curto para
 * a loja distinguir dúvida de pedido na mesma caixa de entrada.
 */
function abrirDuvida(texto) {
  const corpo = [
    MODO_TESTE ? '*[TESTE] Dúvida de teste*' : null,
    `*Dúvida pelo site* — ${LOJA.nome}`,
    '',
    String(texto).trim()
  ].filter(Boolean).join('\n');
  emNovaAba(`https://wa.me/${numeroDestino()}?text=${encodeURIComponent(corpo)}`);
}

return { montarTexto, montarLink, abrir, abrirDuvida };
})();

const M_app = (function () {
const { LOJA, AUTORIA, ENTREGAS, PAGAMENTOS, TIPOS_CLIENTE, tipoCliente, AVISO_PRECO, AVISO_ATACADO, AVISO_ENTREGA_CONSULTA, AVISO_ENTREGA_INTEGRAL, CALENDARIO, MODO_TESTE, MODO_DEMO, TEXTOS, statusLoja, brl, HORARIO_RESUMO, ENTREGA_RESUMO, DESPEDIDA, numeroDestino, LOCALIDADES, faixaDaLocalidade, localidade, RETIRADA_ENDERECO, distanciaDaLocalidade } = M_config;
const { ondeEstou, emLinhaReta, ateALoja, formatarKm } = M_distancia;
const cep = M_cep;
const doc = M_documento;
const catalogo = M_catalogo;
const carrinho = M_carrinho;
const opcoes = M_opcoes;
const zoom = M_zoom;
const { gerarComprovante } = M_comprovante;
const whatsapp = M_whatsapp;
const tema = M_tema;
const interfaceUI = M_interface;
const agenda = M_agenda;
const analytics = M_analytics;
const consentimento = M_consentimento;
const { icone } = M_pictogramas;
const { conjunto, logotipo } = M_marca;
const intro = M_intro;
const cenario = M_cenario;
const cadastro = M_cadastro;







































const $ = (sel) => document.querySelector(sel);

const el = {
  banner: $('#banner'),
  guia: $('#guia'),
  botaoTema: $('#botao-tema'),
  assinatura: $('#assinatura'),
  logotipoRodape: $('#logotipo-rodape'),
  topo: $('.topo'),
  chamada: $('#chamada'),
  nome: $('#nome'),
  contato: $('#telefone'),
  endereco: $('#endereco'),
  tipoCliente: $('#tipo-cliente'),
  documento: $('#documento'),
  rotuloDocumento: $('#rotulo-documento'),
  ajudaDocumento: $('#ajuda-documento'),
  chipsEsq: $('#chips-esq'),
  chipsDir: $('#chips-dir'),
  temaFlutuante: $('#tema-flutuante'),
  subir: $('#subir'),
  status: $('#status-loja'),
  busca: $('#busca'),
  notaPreco: $('#nota-preco'),
  minimos: $('#minimos'),
  duvida: $('#duvida'),
  duvidaErro: $('#duvida-erro'),
  duvidaEnviar: $('#duvida-enviar'),
  chips: $('#chips'),
  lista: $('#lista'),
  barra: $('#barra'),
  barraTotal: $('#barra-total'),
  barraItens: $('#barra-itens'),
  painel: $('#painel'),
  fundo: $('#fundo'),
  resumo: $('#resumo'),
  entrega: $('#entrega'),
  localidade: $('#localidade'),
  campoLocalidade: $('#campo-localidade'),
  ajudaLocalidade: $('#ajuda-localidade'),
  usarLocal: $('#usar-local'),
  cep: $('#cep'),
  campoCep: $('#campo-cep'),
  ajudaCep: $('#ajuda-cep'),
  retiradaAviso: $('#retirada-aviso'),
  dataEntrega: $('#data-entrega'),
  janela: $('#janela'),
  ajudaAgenda: $('#ajuda-agenda'),
  cadastroNota: $('#cadastro-nota'),
  cadastroApagar: $('#cadastro-apagar'),
  pagamento: $('#pagamento'),
  campoEndereco: $('#campo-endereco'),
  campoTroco: $('#campo-troco'),
  totais: $('#totais'),
  erro: $('#erro'),
  enviar: $('#enviar'),
  baixar: $('#baixar'),
  ano: $('#ano'),
  cookies: $('#rever-cookies'),
  zapRodape: $('#zap-rodape'),
  instagramRodape: $('#instagram-rodape'),
  creditoEmail: $('#credito-email'),
  rodapeHorario: $('#rodape-horario'),
  rodapeEntrega: $('#rodape-entrega'),
  rodapeIntegral: $('#rodape-integral'),
  rodapeFina: $('#rodape-fina'),
  horarioPedido: $('#horario-pedido'),
  horarioTopo: $('#horario-topo'),
  avisoFechada: $('#aviso-fechada'),
  duvidaFechada: $('#duvida-fechada')
};

const elOpcoes = {
  painel: $('#painel-item'),
  fundo: $('#fundo-item'),
  fechar: $('#item-fechar'),
  foto: $('#item-foto'),
  titulo: $('#item-titulo'),
  desc: $('#item-desc'),
  grupos: $('#item-grupos'),
  menos: $('#item-menos'),
  mais: $('#item-mais'),
  qtd: $('#item-qtd'),
  total: $('#item-total'),
  erro: $('#item-erro'),
  jaNoPedido: $('#item-ja'),
  config: $('#item-config'),
  conta: $('#item-conta'),
  minimoNota: $('#item-minimo'),
  confirmar: $('#item-confirmar')
};

let termoBusca = '';
let sincronizarRegua = null;
let aberta = false;
let avisarBusca = null;

boot();

async function boot() {
  // O Analytics só entra com permissão. Quem já aceitou numa visita
  // anterior não é perguntado de novo; quem ainda não respondeu vê a tarja
  // e o gtag sequer é baixado até ela ser respondida.
  if (consentimento.ler() === 'aceito') analytics.iniciar();
  consentimento.perguntar(() => analytics.iniciar());
  el.ano.textContent = new Date().getFullYear();
  montarZapRodape();
  montarInstagramRodape();
  montarCreditoRodape();
  if (el.cookies) {
    el.cookies.addEventListener('click', (e) => {
      e.preventDefault();
      consentimento.reabrir();
    });
  }
  if (el.rodapeHorario) el.rodapeHorario.textContent = HORARIO_RESUMO;
  if (el.rodapeEntrega) el.rodapeEntrega.textContent = ENTREGA_RESUMO;
  // O rodapé é o mesmo nas duas versões da marca: quem está na amarela
  // também precisa saber do calendário da integral, porque um pedido pode
  // misturar as duas linhas.
  if (el.rodapeIntegral) el.rodapeIntegral.textContent = CALENDARIO.integral.entrega;
  if (el.rodapeFina) el.rodapeFina.textContent = CALENDARIO.fina.entrega;
  tema.inicializar(el.botaoTema);
  cenario.inicializar(document.querySelector('.topo'));
  // O conjunto segue a versão da marca; no boot é preciso desenhar uma vez,
  // porque `tema.inicializar` já disparou o evento antes deste listener.
  aplicarMarca();
  el.banner.hidden = !MODO_TESTE && !MODO_DEMO;
  el.banner.textContent = MODO_DEMO ? TEXTOS.bannerDemo : TEXTOS.bannerTeste;
  el.banner.classList.toggle('banner--demo', MODO_DEMO);
  montarDuvidas();
  montarGuia();
  aplicarStatus();
  aplicarChamada();
  document.addEventListener('espoleta:tema', aplicarVersao);
  document.addEventListener('espoleta:tema', () => {
    analytics.evento('trocar_linha', {
      linha: document.documentElement.dataset.tema === 'dark' ? 'integrais' : 'cafes'
    });
  });
  montarSelects();
  opcoes.inicializar(elOpcoes);
  zoom.inicializar({
    painel: $('#painel-zoom'), fundo: $('#fundo-zoom'),
    fechar: $('#zoom-fechar'), titulo: $('#zoom-titulo'),
    palco: $('#zoom-palco'), trilho: $('#zoom-trilho'), pontos: $('#zoom-pontos'),
    esq: $('#zoom-esq'), dir: $('#zoom-dir')
  });

  // A foto do painel de opções também amplia. Listener próprio porque ela
  // vive fora de #lista, e delegado porque o conteúdo do painel é refeito a
  // cada abertura.
  elOpcoes.foto.addEventListener('click', (e) => {
    const botao = e.target.closest('[data-acao="ampliar"]');
    if (!botao) return;
    const item = catalogo.porId(botao.dataset.id);
    if (item) ampliar(item, botao);
  });

  try {
    await catalogo.carregar();
  } catch (erro) {
    el.lista.innerHTML = `<p class="aviso-vazio">${TEXTOS.falhaCatalogo}</p>`;
    console.error(erro);
    return;
  }

  // O tema já foi aplicado lá em cima; aqui o catálogo se alinha a ele.
  catalogo.definirLinha(
    catalogo.LINHA_POR_TEMA[document.documentElement.dataset.tema === 'dark' ? 'dark' : 'light']
  );

  montarChips();
  // Repassa o tipo de cliente agora que há catálogo: no boot `montarSelects`
  // rodou com o catálogo ainda vazio.
  aplicarTipoCliente();
  sincronizarRegua = interfaceUI.carrossel(el.chips, el.chipsEsq, el.chipsDir);
  interfaceUI.temaFlutuante(el.temaFlutuante, el.topo);
  interfaceUI.voltarAoTopo(el.subir, el.topo);
  carrinho.aoMudar(() => {
    desenharLista();
    desenharBarra();
    desenharResumo();
  });

  el.busca.addEventListener('input', (e) => {
    termoBusca = e.target.value;
    desenharLista();
    // Só depois que a pessoa para de digitar, e nunca por tecla: a busca é
    // instantânea, então um evento por caractere mandaria "e", "em", "emp"
    // e afogaria o relatório. O que interessa é o termo inteiro — sobretudo
    // quando ele não encontra nada, que é a loja descobrindo o que falta
    // no cardápio.
    clearTimeout(avisarBusca);
    avisarBusca = setTimeout(() => {
      const termo = termoBusca.trim();
      if (termo.length < 3) return;
      analytics.evento('search', {
        search_term: termo.toLowerCase(),
        sem_resultado: !!el.lista.querySelector('.aviso-vazio')
      });
    }, 1200);
  });

  el.lista.addEventListener('click', (e) => {
    const botao = e.target.closest('[data-acao]');
    if (!botao) return;
    const item = catalogo.porId(botao.dataset.id);
    if (!item) return;

    // Ampliar vem antes da checagem de disponibilidade: olhar a foto de um
    // item esgotado não tem problema nenhum, e bloquear seria um botão que
    // existe na tela e não responde.
    if (botao.dataset.acao === 'ampliar') { ampliar(item, botao); return; }
    if (!item.disponivel) return;

    if (botao.dataset.acao === 'escolher') opcoes.abrir(item);
  });

  el.barra.addEventListener('click', abrirPainel);
  el.fundo.addEventListener('click', fecharPainel);
  $('#fechar').addEventListener('click', fecharPainel);
  document.addEventListener('keydown', (e) => {
    // Com o zoom por cima, o Escape é dele: fechar os dois de uma vez tiraria
    // a pessoa do pedido inteiro por causa de uma foto.
    if (e.key === 'Escape' && aberta && !zoom.aberto()) fecharPainel();
  });

  el.entrega.addEventListener('change', () => {
    aplicarEntrega();
    guardarCadastro();
    desenharResumo();
  });
  el.localidade.addEventListener('change', () => {
    aplicarEntrega();
    guardarCadastro();
    desenharResumo();
  });
  el.pagamento.addEventListener('change', () => { alternarTroco(); guardarCadastro(); });

  // Cada campo grava quando PERDE O FOCO (`change`), não a cada tecla: o
  // telefone meio digitado não vale a pena guardar, e escrever no storage a
  // cada tecla é trabalho à toa num aparelho lento.
  for (const campo of [el.nome, el.contato, el.documento, el.endereco]) {
    if (campo) campo.addEventListener('change', guardarCadastro);
  }
  if (el.usarLocal) el.usarLocal.addEventListener('click', usarLocalizacao);
  if (el.cep) {
    el.cep.addEventListener('input', () => {
      el.cep.value = cep.formatar(el.cep.value);
      // Dispara sozinho ao completar os oito dígitos: pedir um botão a
      // mais depois de digitar o CEP inteiro é passo que não informa nada.
      if (cep.completo(el.cep.value)) buscarCep();
    });
    el.cep.addEventListener('change', guardarCadastro);
  }

  if (el.cadastroApagar) {
    el.cadastroApagar.addEventListener('click', () => {
      cadastro.limpar();
      for (const c of [el.cep, el.nome, el.contato, el.documento, el.endereco]) {
        if (c) c.value = '';
      }
      mostrarNotaCadastro();
      el.nome.focus();
    });
  }
  el.tipoCliente.addEventListener('change', aplicarTipoCliente);
  el.documento.addEventListener('input', () => {
    const t = tipoCliente(el.tipoCliente.value);
    el.documento.value = doc.formatar(t.id, el.documento.value);
  });

  el.resumo.addEventListener('click', (e) => {
    const botao = e.target.closest('[data-acao]');
    if (!botao) return;
    const id = botao.dataset.linha;
    if (botao.dataset.acao === 'aumentar') carrinho.aumentar(id);
    else if (botao.dataset.acao === 'diminuir') carrinho.diminuir(id);
    else if (botao.dataset.acao === 'excluir') carrinho.excluir(id);
  });

  el.enviar.addEventListener('click', () => finalizar('whatsapp'));
  el.baixar.addEventListener('click', () => finalizar('pdf'));
}

/**
 * Abre a foto ampliada com TODAS as fotos do item, posicionada no quadro
 * tocado.
 *
 * Duas coisas acontecem aqui. A primeira: o zoom recebe a lista inteira, e
 * não um caminho só — é o que permite passar de uma foto para a outra lá
 * dentro, sem fechar e reabrir.
 *
 * A segunda: ele abre NO QUADRO CERTO. Desde que o cartão virou carrossel,
 * `item.imagem` deixou de ser "a foto do produto" — é só a primeira. Quem
 * rolava até a peça fechada e tocava para ampliar recebia a aberta de volta,
 * que lê como defeito. O índice sai da posição do botão entre os irmãos
 * dele, que é a mesma ordem da lista.
 */
function ampliar(item, botao) {
  const fotos = catalogo.fotosDe(item);
  const trilho = botao.parentElement;
  const indice = trilho && trilho.classList.contains('galeria__trilho')
    ? [...trilho.children].indexOf(botao)
    : 0;
  zoom.abrir(fotos.length ? fotos : item.imagem, Math.max(0, indice),
             item.nome, botao);
}

/**
 * O @ do rodapé vira link para o perfil. O arroba é como se escreve e como
 * se lê; a URL é o mesmo texto sem ele — e sai de `LOJA.instagram`, que é
 * onde a loja edita, para não haver duas verdades.
 */
function montarInstagramRodape() {
  const el2 = el.instagramRodape;
  if (!el2 || !LOJA.instagram) return;
  const arroba = LOJA.instagram.replace(/^@/, '');
  el2.textContent = `@${arroba}`;
  el2.href = `https://instagram.com/${arroba}`;
  el2.setAttribute('aria-label', `Instagram da loja: @${arroba}`);
}

/**
 * Crédito de autoria no rodapé — o mesmo da lateral do folder impresso.
 *
 * O endereço não existe escrito por inteiro em lugar nenhum do que vai para
 * o ar: `AUTORIA` guarda usuário e domínio separados e a junção acontece
 * aqui, em tempo de execução. Robô de spam que varre o HTML ou o bundle à
 * procura de `algo@algo` não encontra nada. Mesma razão do telefone e do
 * Instagram serem montados por JavaScript, logo acima.
 *
 * Sem JavaScript o rótulo e o "VRC." continuam escritos, só o endereço fica
 * de fora — e um site cujo catálogo inteiro é montado por JavaScript não
 * teria nada a mostrar nesse cenário de qualquer forma.
 */
function montarCreditoRodape() {
  const alvo = el.creditoEmail;
  if (!alvo || !AUTORIA.emailUsuario || !AUTORIA.emailDominio) return;
  const endereco = `${AUTORIA.emailUsuario}@${AUTORIA.emailDominio}`;
  alvo.textContent = endereco;
  alvo.href = `mailto:${endereco}`;
  alvo.setAttribute('aria-label', `E-mail do autor do site: ${endereco}`);
}

function montarGuia() {
  if (!MODO_DEMO) return;
  el.guia.hidden = false;
  el.guia.innerHTML = `
    <h2 class="guia__titulo">${TEXTOS.demoTitulo}</h2>
    <ol class="guia__lista">${TEXTOS.demoItens.map((t) => `<li>${t}</li>`).join('')}</ol>
    <button type="button" class="guia__fechar" id="guia-fechar">${TEXTOS.demoFechar}</button>`;
  $('#guia-fechar').addEventListener('click', () => { el.guia.hidden = true; });
}

/**
 * Redesenha o conjunto e o logotipo do rodapé na versão em uso. Os dois SVGs
 * têm a mesma caixa nas duas versões, então a troca não mexe em layout —
 * só no que é desenhado dentro dela.
 */
function aplicarMarca() {
  const versao = document.documentElement.dataset.tema === 'dark' ? 'verde' : 'amarela';
  el.assinatura.innerHTML = conjunto(versao, 'topo');
  el.logotipoRodape.innerHTML = logotipo(versao, 'rodape');
  // A intro sai daqui porque é aqui que o SVG do herói nasce — na primeira
  // carga e a cada troca de versão. Só o herói: o logotipo do rodapé não
  // tem a persona e não entra andando.
  intro.rodar(el.assinatura);
  // A faixa de cenário se apoia na caixa da assinatura, que acabou de ser
  // remontada — e a altura dela muda entre as versões, porque a verde
  // desenha os ramos de trigo e a amarela não.
  cenario.remedir();
}

/** Cada versão da marca anuncia a sua linha de produto. */
function aplicarChamada() {
  const verde = document.documentElement.dataset.tema === 'dark';
  // As duas versões usam o mesmo formato: duas linhas centralizadas uma sob
  // a outra, em caixa alta e negrito. A segunda linha é opcional.
  const linhas = verde
    ? [LOJA.chamadaVerde, LOJA.chamadaVerde2]
    : [LOJA.chamadaAmarela, LOJA.chamadaAmarela2];

  el.chamada.innerHTML = '';
  el.chamada.classList.toggle('chamada--duas', !!linhas[1]);

  for (const texto of linhas.filter(Boolean)) {
    const linha = document.createElement('span');
    linha.className = 'chamada__linha';
    linha.textContent = texto;
    el.chamada.append(linha);
  }
}

/**
 * A versão da marca não é só pintura: ela escolhe a linha de produto.
 * Verde = integral, amarela = fina. Trocar o tema troca chamada, régua e
 * catálogo de uma vez. O carrinho sobrevive à troca de propósito: as duas
 * linhas são da mesma loja e nada impede um pedido misto.
 */
function aplicarVersao() {
  aplicarMarca();
  aplicarChamada();
  const tema = document.documentElement.dataset.tema === 'dark' ? 'dark' : 'light';
  catalogo.definirLinha(catalogo.LINHA_POR_TEMA[tema]);
  montarChips();
  atualizarNotaPreco();
  desenharMinimos();
  desenharLista();
  desenharResumo();
}

/**
 * O selo do topo carrega os dois horários: aberta, lembra que a entrega só
 * sai à tarde; fechada, diz quando abre e se despede. Sem a segunda linha a
 * pessoa pede às 10h esperando receber às 10h30.
 */
function aplicarStatus() {
  const s = statusLoja();
  el.status.textContent = s.aberta ? `${s.texto} · ${ENTREGA_RESUMO}`
                                   : `${s.texto} · ${DESPEDIDA}`;
  el.status.classList.toggle('status--fechado', !s.aberta);
  document.body.classList.toggle('loja-fechada', !s.aberta);
  aplicarBloqueioFechada(s);
}

/**
 * Fora do horário o WhatsApp não deve receber nada. Antes a loja fechada só
 * acinzentava os botões — era cor, não bloqueio: quem clicasse mandava a
 * mensagem do mesmo jeito. Agora os dois envios ficam desabilitados de
 * verdade e o aviso ocupa o lugar deles, com o próximo horário e a
 * despedida.
 */
function aplicarBloqueioFechada(s) {
  const fechada = !s.aberta;
  const recado = `${s.texto}. ${DESPEDIDA}`;

  for (const b of [el.enviar, el.duvidaEnviar]) {
    if (!b) continue;
    b.disabled = fechada;
    if (fechada) b.setAttribute('aria-describedby', b === el.enviar ? 'erro' : 'duvida-erro');
    else b.removeAttribute('aria-describedby');
  }

  if (el.avisoFechada) {
    el.avisoFechada.textContent = recado;
    el.avisoFechada.hidden = !fechada;
  }
  if (el.duvidaFechada) {
    el.duvidaFechada.textContent = recado;
    el.duvidaFechada.hidden = !fechada;
  }
}

function montarSelects() {
  // "Como receber" são dois caminhos, não cinco faixas: as faixas são
  // consequência da localidade e não pergunta a fazer ao cliente.
  el.entrega.innerHTML =
    '<option value="entrega">Entrega</option>'
    + `<option value="retirada">Retirar na loja — sem taxa</option>`;

  el.localidade.innerHTML = LOCALIDADES.map((l) => {
    const faixa = ENTREGAS.find((e) => e.id === l.faixa);
    return `<option value="${escaparHtml(l.id)}">`
      + `${escaparHtml(l.nome)}${faixa ? escaparHtml(rotuloTaxa(faixa)) : ''}</option>`;
  }).join('');

  el.pagamento.innerHTML = PAGAMENTOS
    .map((p) => `<option value="${escaparHtml(p)}">${escaparHtml(p)}</option>`).join('');

  // Sem o mínimo no rótulo: ele é por categoria e aparece no bloco abaixo,
  // para os dois tipos. Um número só aqui seria um número errado.
  el.tipoCliente.innerHTML = TIPOS_CLIENTE.map(
    (t) => `<option value="${escaparHtml(t.id)}">${escaparHtml(t.nome)}</option>`
  ).join('');
  // Com um único tipo de cliente o seletor não decide nada: some da tela,
  // mas continua no DOM alimentando a máscara e a validação do documento.
  const campoTipo = el.tipoCliente.closest('.campo');
  if (campoTipo) campoTipo.hidden = TIPOS_CLIENTE.length < 2;

  restaurarCadastro();
  aplicarEntrega();
  alternarTroco();
  aplicarTipoCliente();
  mostrarNotaCadastro();
}

/**
 * Repõe o que a pessoa digitou da última vez. Roda ANTES de
 * `aplicarEntrega()` e de `aplicarTipoCliente()`, que leem estes campos:
 * repor depois deixaria a máscara do documento e a faixa de taxa olhando
 * para o valor antigo.
 */
function restaurarCadastro() {
  const d = cadastro.ler();
  const por = (elemento, valor) => { if (elemento && valor) elemento.value = valor; };
  por(el.cep, d.cep);
  por(el.nome, d.nome);
  por(el.contato, d.contato);
  por(el.documento, d.documento);
  por(el.endereco, d.endereco);
  // Nos seletores só repõe o que ainda existe na lista: uma localidade
  // retirada da tabela, ou um pagamento que a loja deixou de aceitar, não
  // pode voltar por memória do navegador.
  const existe = (sel, valor) => valor
    && [...sel.options].some((o) => o.value === valor);
  if (existe(el.tipoCliente, d.tipoCliente)) el.tipoCliente.value = d.tipoCliente;
  if (existe(el.entrega, d.modoEntrega)) el.entrega.value = d.modoEntrega;
  if (existe(el.localidade, d.localidade)) el.localidade.value = d.localidade;
  if (existe(el.pagamento, d.pagamento)) el.pagamento.value = d.pagamento;
}

/**
 * Resolve o CEP: marca a localidade e, se o endereço estiver vazio,
 * escreve a rua.
 *
 * Não sobrescreve endereço já digitado — quem escreveu "QE 40 casa 12,
 * fundos" sabe mais do endereço dele que o ViaCEP, e apagar o que a pessoa
 * digitou é o tipo de ajuda que vira estorvo.
 */
async function buscarCep() {
  const digitado = el.cep.value;

  // PRIMEIRO a base embutida: ela responde no mesmo quadro, sem rede, e
  // cobre o caso que mais importa — endereço fora de Brasília, que vai
  // para "a consultar" sem depender de serviço nenhum. A consulta externa
  // vem depois, para confirmar e trazer a rua.
  const local = cep.daBase(digitado, LOCALIDADES);
  if (local) {
    marcarLocalidade(local.localidade);
    el.ajudaCep.textContent = local.origem === 'municipio'
      ? 'Fora de Brasília — taxa combinada no WhatsApp.'
      : (local.dados && local.dados.bairro) || 'Localidade identificada.';
  }

  const dados = await cep.consultar(digitado);
  // Resposta velha de um CEP que a pessoa já trocou: descarta. Sem isto,
  // digitar rápido deixava o campo com a localidade do CEP anterior.
  if (el.cep.value !== digitado) return;

  if (!dados) {
    // Sem rede, o que a base já disse continua valendo — só o que ela não
    // sabia é que vira aviso.
    if (!local) {
      // E a localidade volta para "a consultar". Sem isto ela ficava na do
      // CEP ANTERIOR: quem conferia o frete do Guará e depois digitava um
      // CEP do Lago Sul que o serviço não respondeu levava R$ 35 de um
      // endereço que o site não soube identificar. Não saber onde é tem de
      // parecer não saber.
      marcarLocalidade('outra');
      el.ajudaCep.textContent = 'CEP não encontrado. Escolha a localidade na lista.';
    }
    return;
  }
  marcarLocalidade(cep.localidadeDoCep(dados, LOCALIDADES));
  if (el.endereco && !el.endereco.value.trim() && dados.logradouro) {
    el.endereco.value = dados.logradouro;
  }
  const onde = [dados.bairro, dados.localidade].filter(Boolean).join(' — ');
  el.ajudaCep.textContent = onde || 'CEP encontrado.';
  guardarCadastro();
}

/** Marca a localidade no seletor e refaz a conta, se o id existir. */
function marcarLocalidade(id) {
  if (!id || !el.localidade) return;
  if (![...el.localidade.options].some((o) => o.value === id)) return;
  if (el.localidade.value === id) return;
  el.localidade.value = id;
  aplicarEntrega();
  desenharResumo();
}

/**
 * Marca a localidade mais próxima de onde a pessoa está.
 *
 * Mede até o ponto REAL dela e depois escolhe a localidade mais próxima da
 * lista, em vez de usar a distância medida direto na faixa. Assim existe um
 * caminho só — tudo sai da localidade — e o rótulo do seletor nunca diz um
 * preço diferente do que a conta cobra. A distância medida vira a frase que
 * explica a escolha.
 */
async function usarLocalizacao() {
  const btn = el.usarLocal;
  const antes = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Localizando…';
  try {
    const onde = await ondeEstou();
    if (!onde || onde.erro) {
      const motivo = onde && onde.erro;
      el.ajudaLocalidade.textContent = motivo === 'negado'
        ? 'Localização bloqueada para este site. Libere nas permissões do navegador, ou escolha a localidade na lista.'
        : motivo === 'tempo'
          ? 'A localização demorou demais. Tente de novo ou escolha a localidade na lista.'
          : 'Este aparelho não informou a localização. Escolha a localidade na lista.';
      return;
    }
    const comPonto = LOCALIDADES.filter((l) => l.coord);
    let perto = null;
    let menor = Infinity;
    for (const l of comPonto) {
      const d = emLinhaReta(onde, l.coord);
      if (d < menor) { menor = d; perto = l; }
    }
    const km = ateALoja(onde);
    // Longe demais de tudo que a lista conhece: é "Outra localidade", e
    // marcar o bairro "menos distante" de quem está em outro estado seria
    // publicar um frete que a loja não vai honrar.
    const fora = !perto || menor > 15;
    el.localidade.value = fora ? 'outra' : perto.id;
    aplicarEntrega();
    guardarCadastro();
    desenharResumo();
    // Reescreve a frase inteira em vez de emendar na que `aplicarEntrega()`
    // acabou de escrever: emendando, a distância saía duas vezes.
    const faixa = carrinho.entregaAtual();
    el.ajudaLocalidade.textContent = fora
      ? `Você está a ≈ ${formatarKm(km)} da loja, fora das localidades com preço publicado — a taxa é combinada no WhatsApp.`
      : `Você está a ≈ ${formatarKm(km)} da loja · ${perto.nome} · `
        + `taxa de entrega${faixa.minimo ? ' mínima' : ''}: ${brl.format(faixa.taxa)}.`;
  } finally {
    btn.disabled = false;
    btn.textContent = antes;
  }
}

function guardarCadastro() {
  cadastro.gravar({
    cep: el.cep ? el.cep.value.trim() : '',
    nome: el.nome.value.trim(),
    contato: el.contato.value.trim(),
    tipoCliente: el.tipoCliente.value,
    documento: el.documento.value.trim(),
    modoEntrega: el.entrega.value,
    localidade: el.localidade.value,
    endereco: el.endereco ? el.endereco.value.trim() : '',
    pagamento: el.pagamento.value
  });
  mostrarNotaCadastro();
}

/** A nota e o botão de apagar só aparecem quando há o que apagar. */
function mostrarNotaCadastro() {
  if (el.cadastroNota) el.cadastroNota.hidden = !cadastro.temDados();
}

/**
 * Escapa texto que vai para `innerHTML`.
 *
 * O catálogo é um arquivo de dados editável sem tocar em código — essa é
 * justamente a graça dele, e é também o que o torna perigoso. Hoje quem
 * edita é quem escreveu o site; amanhã é a loja mudando um preço, ou um
 * painel gravando o arquivo. Um `<` perdido num nome de categoria deixava
 * de ser texto e virava código rodando no navegador de quem visita.
 *
 * Confirmado em teste: nome de categoria com `<img onerror>` executava.
 * Nome de item, descrição e nome de opção não — esses já iam por
 * `textContent`. A diferença era o template dos chips, o único lugar onde
 * dado do catálogo virava HTML.
 */
function escaparHtml(texto) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function montarChips() {
  el.chips.innerHTML = catalogo
    .categorias()
    .map((c) => `<a class="chip" href="#cat-${encodeURIComponent(c.id)}">`
      + `${icone(c.picto)}${escaparHtml(c.nome)}</a>`)
    .join('');
  // Chips novos, largura nova: a seta precisa ser reavaliada.
  if (sincronizarRegua) sincronizarRegua();
}

function desenharLista() {
  catalogo.renderizar(el.lista, catalogo.filtrar(termoBusca),
                      carrinho.quantidadeDe, termoBusca);
}

function desenharBarra() {
  const { total, itens } = carrinho.totais();
  el.barra.hidden = itens === 0;
  // Os flutuantes do canto inferior precisam subir quando a barra aparece.
  document.body.classList.toggle('com-barra', itens > 0);
  el.barraItens.textContent = itens === 1 ? '1 item' : `${itens} itens`;
  el.barraTotal.textContent = brl.format(total);
}

function desenharResumo() {
  ajustarAgenda();
  const { subtotal, taxa, total, itens, entrega } = carrinho.totais();

  el.resumo.innerHTML = blocosAgrupados() + carrinho
    .linhas()
    .filter((l) => {
      const prod = catalogo.porId(l.itemId);
      return !(prod && prod.agruparPor);   // agrupados saem no bloco acima
    })
    .map((l) => {
      const detalhe = carrinho.descreverEscolhas(l);
      const prod = catalogo.porId(l.itemId);
      // O recheio entra no NOME da linha, não numa legenda abaixo: num pedido
      // com quatro recheios da mesma empada, quatro linhas chamadas "Empada
      // Integral" não dizem qual é qual.
      const titulo = detalhe ? `${l.nome} — ${detalhe}` : l.nome;
      const falta = prod && prod.minimoLinha && l.qtd < prod.minimoLinha
        ? `<p class="resumo__falta">Mínimo ${prod.minimoLinha} por ${porQue(prod)}.</p>` : '';
      return `
      <li class="resumo__linha">
        <div class="resumo__info">
          <p class="resumo__nome">${titulo}</p>
          <p class="resumo__linha-marca">${rotuloLinha(prod)}</p>
          <p class="resumo__preco">${brl.format(l.precoUnit)} cada</p>
          ${falta}
        </div>
        <div class="resumo__controles">
          <button type="button" class="botao-qtd" data-acao="diminuir" data-linha="${l.linhaId}" aria-label="Remover um ${l.nome}">−</button>
          <span class="contador">${l.qtd}</span>
          <button type="button" class="botao-qtd" data-acao="aumentar" data-linha="${l.linhaId}" aria-label="Adicionar mais um ${l.nome}">+</button>
          <button type="button" class="botao-excluir" data-acao="excluir" data-linha="${l.linhaId}" aria-label="Tirar ${l.nome} do pedido">Tirar</button>
        </div>
      </li>`;
    })
    .join('');

  const t = tipoCliente(el.tipoCliente.value);
  const faltam = faltamParaMinimo(t);
  const orcamento = pedidoSobConsulta(t);
  el.totais.innerHTML = `
    <div class="totais__linha"><span>Unidades</span><span>${itens}</span></div>
    <div class="totais__linha"><span>Subtotal</span><span>${brl.format(subtotal)}</span></div>
    ${taxa === null
      ? `<div class="totais__linha"><span>Entrega — ${entrega.nome}</span><span>a consultar</span></div>`
      : taxa > 0
        ? `<div class="totais__linha"><span>Entrega — ${entrega.nome}${entrega.minimo ? ' (valor mínimo)' : ''}</span><span>${brl.format(taxa)}</span></div>`
        : ''}
    <div class="totais__linha totais__linha--forte"><span>${orcamento ? 'Total de referência' : 'Total'}</span><span>${brl.format(total)}</span></div>
    ${entregaSobConsulta()
      ? `<p class="totais__aviso totais__aviso--consulta">${AVISO_ENTREGA_CONSULTA}</p>`
      : ''}
    ${orcamento && t.id === 'cnpj' && carrinho.linhas().some((l) => catalogo.semPrecoPJ(catalogo.porId(l.itemId)))
      ? `<p class="totais__aviso totais__aviso--consulta">Há item sem valor de atacado publicado. A soma usa o valor de varejo — este pedido vai como orçamento e a loja confirma.</p>`
      : ''}
    ${faltam > 0
      ? `<p class="totais__aviso">${faltamTexto(faltam)} para o mínimo de ${t.minimo} no ${t.documento}. Pode misturar os tipos de produto.</p>`
      : ''}
    ${linhasAbaixoDoMinimo().map((c) =>
      `<p class="totais__aviso">${c.nome}: ${c.qtd} de ${c.min}. O mínimo é ${c.min} por ${c.porQue}.</p>`).join('')}
    ${temIntegralNoPedido()
      ? `<p class="totais__aviso totais__aviso--calendario">${AVISO_ENTREGA_INTEGRAL}</p>`
      : ''}
  `;
}

/**
 * O mínimo de 3 é da EMPADA INTEGRAL e conta por combinação de massa e
 * recheio — três de Sem Lactose/Frango, não três empadas quaisquer. Nos
 * itens sem variação a frase correta seria outra, então o texto sai do
 * próprio produto em vez de ser fixo: um item sem `agruparPor` que algum dia
 * ganhe mínimo próprio diria "por produto", que é o que ele é.
 */
function porQue(produto) {
  return produto && produto.agruparPor ? 'massa e recheio' : 'produto';
}

/**
 * true quando alguma linha do pedido é da linha integral. O calendário dela
 * é diferente — massa de segunda a quarta, entrega quinta e sexta —, e quem
 * mistura as duas linhas num pedido só precisa saber disso ANTES de enviar.
 */
function temIntegralNoPedido() {
  return carrinho.linhas().some((l) => {
    const prod = catalogo.porId(l.itemId);
    return prod && prod.linha === 'integral';
  });
}

/**
 * O mínimo é do PEDIDO INTEIRO, não de cada categoria: 20 unidades no CPF,
 * 40 no CNPJ, misturando o que o cliente quiser. Dez empadas mais dez kibes
 * fecham as 20 — antes isto era contado por categoria e um pedido assim era
 * barrado duas vezes, uma por categoria, mesmo somando o total exigido.
 *
 * Soma as linhas, e não os itens distintos: cada linha carrega a própria
 * quantidade, e uma empada de frango e uma de camarão são duas linhas do
 * mesmo item. O que a loja conta é unidade que sai do forno.
 */
function faltamParaMinimo(t) {
  const total = carrinho.linhas().reduce((n, l) => n + l.qtd, 0);
  return Math.max(0, t.minimo - total);
}

/**
 * Sufixo do nome da zona no seletor. Quatro casos: null é "a consultar" (não
 * "sem taxa"); zero é "sem taxa"; uma zona marcada com `minimo` anuncia
 * VALOR MÍNIMO, porque o valor final pode subir conforme o endereço; e uma
 * faixa de distância anuncia o preço seco, que é o que ela é.
 *
 * O `zona.minimo` aqui não existia: enquanto havia uma zona publicada só, e
 * ela era o piso, dizer "valor mínimo" em toda zona com taxa dava o
 * resultado certo por acidente. Com a tabela por distância o acidente
 * apareceu — "Até 10 km — valor mínimo R$ 22,00" promete uma faixa que a
 * loja não vai cobrar a mais.
 */
function rotuloTaxa(zona) {
  if (zona.taxa === null) return ' — taxa a consultar';
  if (!zona.taxa) return ' — sem taxa';
  return zona.minimo
    ? ` — valor mínimo ${brl.format(zona.taxa)}`
    : ` — ${brl.format(zona.taxa)}`;
}

/**
 * true quando o total na tela ainda não é a conta fechada. Duas causas, que
 * podem acontecer juntas: item sem valor de atacado publicado (só no CNPJ) e
 * entrega acima de 25 km, cuja taxa a loja combina na conversa.
 */
function pedidoSobConsulta(t) {
  if (carrinho.entregaAtual().taxa === null) return true;
  if (t.id !== 'cnpj') return false;
  return carrinho.linhas().some((l) => catalogo.semPrecoPJ(catalogo.porId(l.itemId)));
}

/** true só pela entrega — decide qual aviso mostrar. */
function entregaSobConsulta() {
  return carrinho.entregaAtual().taxa === null;
}

/** Bloco de dúvidas: campo livre e botão, nada mais. */
/**
 * O telefone do rodapé vira o link do WhatsApp. O número sai de
 * `numeroDestino()`, o mesmo que o pedido e as dúvidas usam — assim existe
 * um número só na base e o modo de teste continua desviando tudo de uma vez.
 * `wa.me` aceita apenas dígitos: 55 + DDD + número, sem ponto nem traço.
 */
function montarZapRodape() {
  if (!el.zapRodape) return;
  const texto = 'Olá! Vim pelo site e gostaria de mais informações.';
  el.zapRodape.href =
    `https://wa.me/${numeroDestino()}?text=${encodeURIComponent(texto)}`;
  el.zapRodape.target = '_blank';
  el.zapRodape.setAttribute(
    'aria-label', `Falar no WhatsApp: ${LOJA.telefoneExibicao}`
  );
}

function montarDuvidas() {
  el.duvida.addEventListener('input', () => { el.duvidaErro.hidden = true; });

  el.duvidaEnviar.addEventListener('click', () => {
    const texto = el.duvida.value.trim();
    if (texto.length < 5) {
      el.duvidaErro.textContent = 'Escreva sua pergunta para a loja saber do que se trata.';
      el.duvidaErro.hidden = false;
      el.duvida.focus();
      return;
    }
    if (!statusLoja().aberta) {
      el.duvidaErro.textContent = `${statusLoja().texto}. ${DESPEDIDA}`;
      el.duvidaErro.hidden = false;
      return;
    }
    analytics.evento('enviar_duvida');
    whatsapp.abrirDuvida(texto);
  });
}

/** Concorda verbo e substantivo: "Falta 1 unidade" / "Faltam 2 unidades". */
function faltamTexto(n) {
  return n === 1 ? 'Falta 1 unidade' : `Faltam ${n} unidades`;
}

/** Rótulo, máscara e dica do documento conforme o tipo de cliente. */
function aplicarTipoCliente() {
  const t = tipoCliente(el.tipoCliente.value);
  el.rotuloDocumento.textContent = t.documento;
  el.documento.placeholder = t.id === 'cnpj' ? '00.000.000/0000-00' : '000.000.000-00';
  // O CNPJ passou a aceitar letras, então o teclado numérico não serve nele.
  el.documento.inputMode = t.id === 'cnpj' ? 'text' : 'numeric';
  el.documento.maxLength = t.id === 'cnpj' ? 18 : 14;
  // O mínimo saiu daqui: o bloco logo abaixo mostra os dois lados. Sobra
  // para a dica do próprio campo, que no CNPJ não é óbvia.
  el.ajudaDocumento.textContent = t.id === 'cnpj'
    ? 'Aceita o formato alfanumérico novo, com letras.'
    : 'Só números.';
  el.documento.value = doc.formatar(t.id, el.documento.value);

  // Preço, catálogo e carrinho acompanham o tipo escolhido. Sem reprecificar,
  // um item posto no carrinho como varejo seguiria com preço de varejo depois
  // de o cliente se identificar como pessoa jurídica.
  catalogo.definirTipoCliente(t.id);
  carrinho.reprecificar((l) => catalogo.precoDe(catalogo.porId(l.itemId), t.id));

  atualizarNotaPreco();
  desenharMinimos();
  desenharLista();
  desenharBarra();
  desenharResumo();
}

/**
 * Itens com `agruparPor` saem do resumo como um bloco por chave — na empada,
 * um bloco por massa, com os recheios e as quantidades dentro. Uma linha por
 * combinação seria tecnicamente correta e ilegível: três massas × seis
 * recheios são dezoito linhas chamadas quase a mesma coisa.
 */
function blocosAgrupados() {
  const vistos = new Set();
  let html = '';
  for (const l of carrinho.linhas()) {
    const prod = catalogo.porId(l.itemId);
    if (!prod || !prod.agruparPor || vistos.has(prod.id)) continue;
    vistos.add(prod.id);
    const min = Number(prod.minimoLinha) || 1;
    const grupos = carrinho.agrupadoPor(prod.id, prod.agruparPor);
    html += `
      <li class="resumo__linha resumo__linha--bloco">
        <div class="resumo__info">
          <p class="resumo__nome">${prod.nome}</p>
          <p class="resumo__linha-marca">${rotuloLinha(prod)}</p>
          <ul class="grupo-pedido">
            ${grupos.map((g) => `
              <li class="grupo-pedido__massa">
                <p class="grupo-pedido__chave">${g.chave}</p>
                <ul class="grupo-pedido__recheios">
                  ${g.itens.map((i) => `
                    <li class="grupo-pedido__recheio${i.qtd < min ? ' grupo-pedido__recheio--curto' : ''}">
                      <span>${i.qtd} ${i.nome.toLowerCase()}</span>
                      <span class="grupo-pedido__botoes">
                        <button type="button" class="botao-qtd" data-acao="diminuir" data-linha="${i.linhaId}" aria-label="Remover um ${i.nome}">−</button>
                        <button type="button" class="botao-qtd" data-acao="aumentar" data-linha="${i.linhaId}" aria-label="Adicionar mais um ${i.nome}">+</button>
                        <button type="button" class="botao-excluir" data-acao="excluir" data-linha="${i.linhaId}" aria-label="Tirar ${i.nome}">Tirar</button>
                      </span>
                    </li>`).join('')}
                </ul>
              </li>`).join('')}
          </ul>
          <p class="resumo__preco">${brl.format(carrinho.linhas().find((x) => x.itemId === prod.id).precoUnit)} cada</p>
        </div>
      </li>`;
  }
  return html;
}

/**
 * De qual versão da marca veio o item. Num pedido misto — e nada impede um —
 * o resumo não dizia de onde cada coisa tinha vindo, e as duas linhas têm
 * produtos de nome parecido.
 */
function rotuloLinha(produto) {
  if (!produto) return '';
  // "Linha Integral", e não "Massa integral": desde que a empada passou a
  // ter massa à escolha, "Massa Integral" é o nome de UMA das massas. Usar a
  // mesma palavra para a versão da marca fazia o resumo dizer "Massa
  // integral" logo acima de "Massa Integral" querendo dizer coisas
  // diferentes.
  return produto.linha === 'fina' ? 'Linha Cafés' : 'Linha Integrais';
}

/**
 * Linhas abaixo do mínimo do próprio item. Hoje só a EMPADA INTEGRAL tem
 * mínimo próprio, e ele conta por combinação de massa e recheio: três de
 * Integral/Frango e três de Integral/Camarão valem, cinco de frango e uma de
 * camarão não. A empada da linha Cafés não tem mínimo próprio — sai de uma
 * em uma, respeitado o mínimo do pedido inteiro.
 */
function linhasAbaixoDoMinimo() {
  const curtas = [];
  for (const l of carrinho.linhas()) {
    const prod = catalogo.porId(l.itemId);
    const min = prod && Number(prod.minimoLinha);
    if (!min || l.qtd >= min) continue;
    const detalhe = carrinho.descreverEscolhas(l);
    curtas.push({ nome: detalhe ? `${l.nome} — ${detalhe}` : l.nome,
                  min, qtd: l.qtd, porQue: porQue(prod) });
  }
  return curtas;
}

/** Quanto o pedido todo precisa somar, para o tipo de cliente. */
function minimosDaLinha(t) {
  // No CNPJ o mínimo não é só um número maior: é a porta para o preço
  // promocional. Dizer só "40 unidades" esconde o motivo de alguém escolher
  // essa faixa.
  return t.id === 'cnpj'
    ? `${t.minimo}+ unidades · valores sob consulta no WhatsApp`
    : `${t.minimo} unidades`;
}

/**
 * Enquanto o cliente navega, só o tipo de preço. O pedido mínimo não entra
 * aqui: ele muda conforme pessoa física ou jurídica, e quem está olhando o
 * catálogo ainda não se identificou — um número só seria o número errado
 * para metade das pessoas. Vai no formulário, com os dois lados à vista.
 */
function atualizarNotaPreco() {
  const t = tipoCliente(el.tipoCliente.value);
  const texto = t.id === 'cnpj' ? AVISO_ATACADO : AVISO_PRECO;
  el.notaPreco.textContent = texto;
  // Sem texto a linha some de vez: um parágrafo vazio ainda ocupa a faixa
  // do grid e abria um vão entre a busca e a régua.
  el.notaPreco.hidden = !texto;
}

/** Mínimos dos dois tipos, na hora do pedido, com o escolhido em destaque. */
function desenharMinimos() {
  const frase = `${HORARIO_RESUMO}. ${ENTREGA_RESUMO}.`;
  if (el.horarioPedido) el.horarioPedido.textContent = frase;
  if (el.horarioTopo) el.horarioTopo.textContent = frase;
  const escolhido = el.tipoCliente.value;
  el.minimos.innerHTML = `
    <p class="minimos__titulo">Pedido mínimo, somando o pedido todo</p>
    ${TIPOS_CLIENTE.map((t) => `
      <p class="minimos__linha${t.id === escolhido ? ' minimos__linha--ativa' : ''}">
        <span class="minimos__rotulo">${t.documento}</span>
        <span>${minimosDaLinha(t)}</span>
      </p>`).join('')}
  `;
}

/**
 * Aplica o par (como receber, localidade) na faixa de taxa do carrinho e
 * acerta o que aparece no formulário.
 *
 * O carrinho continua guardando uma FAIXA, como sempre guardou — totais,
 * comprovante e mensagem não souberam de nada disto. O que mudou é quem
 * escolhe a faixa: antes o cliente, agora a localidade dele.
 */
function aplicarEntrega() {
  const retira = el.entrega.value === 'retirada';
  // as janelas de horário diferem entre entrega e retirada
  setTimeout(ajustarAgenda, 0);
  carrinho.definirEntrega(retira ? 'retirada' : faixaDaLocalidade(el.localidade.value));

  if (el.campoCep) el.campoCep.hidden = retira;
  el.campoLocalidade.hidden = retira;
  el.campoEndereco.hidden = retira;
  el.endereco.required = !retira;

  // Na retirada o endereço que importa é o DA LOJA, e ele aparece no lugar
  // onde o cliente ia escrever o dele.
  el.retiradaAviso.hidden = !retira;
  el.retiradaAviso.textContent = retira
    ? `Retirada em ${RETIRADA_ENDERECO}. A loja confirma o horário na conversa.`
    : '';

  if (!retira) {
    const faixa = carrinho.entregaAtual();
    const km = distanciaDaLocalidade(el.localidade.value);
    const trecho = km === null ? '' : `≈ ${formatarKm(km)} da loja · `;
    el.ajudaLocalidade.textContent = faixa.taxa === null
      ? `${trecho}fora das localidades com preço publicado — a taxa é combinada no WhatsApp.`
      : `${trecho}taxa de entrega${faixa.minimo ? ' mínima' : ''}: ${brl.format(faixa.taxa)}.`;
  }
}

function alternarTroco() {
  el.campoTroco.hidden = el.pagamento.value !== 'Dinheiro';
}

/**
 * Deixa o resto da página inerte enquanto um painel modal está aberto.
 *
 * `aria-modal` e o véu resolvem para quem enxerga e para quem usa leitor de
 * tela moderno — mas não para o teclado: o conteúdo atrás continua na ordem
 * de tabulação. Medido: com o painel do pedido aberto, 30 de 40 Tabs
 * levavam o foco para o catálogo escondido atrás do véu, onde a pessoa
 * digita sem ver onde está.
 *
 * `inert` resolve os dois de uma vez — tira da ordem de foco e dos cliques.
 * Onde o navegador não tiver suporte, nada piora: o atributo é ignorado e
 * o comportamento volta a ser o de antes.
 *
 * `foraDoPainel` recebe o painel que fica ativo, porque o zoom pode abrir
 * por cima do painel do pedido e nesse caso quem deve seguir alcançável é
 * o zoom, não o que está embaixo.
 */
function abrirPainel() {
  aberta = true;
  el.painel.hidden = false;
  el.fundo.hidden = false;
  document.body.classList.add('travado');
  interfaceUI.isolarFundo(el.painel);
  el.painel.focus();
}

function fecharPainel() {
  aberta = false;
  el.painel.hidden = true;
  el.fundo.hidden = true;
  document.body.classList.remove('travado');
  interfaceUI.liberarFundo();
  el.erro.hidden = true;
}

function mostrarErro(mensagem) {
  el.erro.textContent = mensagem;
  el.erro.hidden = false;
}

/**
 * Mantém a agenda coerente com o carrinho e com o modo de entrega.
 *
 * É chamada sempre que o pedido muda porque as regras dependem dele: tirar
 * o último item integral libera a semana inteira, e acrescentar um volta a
 * fechar em quinta e sexta. Uma data que deixou de valer é apagada em vez
 * de ficar na tela parecendo aceita.
 */
function ajustarAgenda() {
  if (!el.dataEntrega) return;
  const integral = temIntegralNoPedido();
  const retira = el.entrega.value === 'retirada';

  el.dataEntrega.min = agenda.primeiraData(integral);
  el.dataEntrega.max = agenda.ultimaData();

  const janelas = agenda.JANELAS[retira ? 'retirada' : 'entrega'];
  const escolhida = el.janela.value;
  el.janela.innerHTML = janelas
    .map((j) => `<option value="${escaparHtml(j)}">${escaparHtml(j)}</option>`)
    .join('');
  if (janelas.includes(escolhida)) el.janela.value = escolhida;

  if (el.dataEntrega.value) {
    const v = agenda.validar(el.dataEntrega.value, integral);
    if (!v.ok) el.dataEntrega.value = '';
  }

  el.ajudaAgenda.textContent = integral
    ? `${CALENDARIO.integral.entrega}.`
    : (retira ? 'Retirada na loja, de segunda a sexta.' : ENTREGA_RESUMO + ', de segunda a sexta.');
}

function montarPedido() {
  const { subtotal, taxa, total, itens, entrega } = carrinho.totais();
  const nome = el.nome.value.trim();
  const endereco = el.campoEndereco.hidden ? '' : el.endereco.value.trim();
  const tipo = tipoCliente(el.tipoCliente.value);
  const documento = el.documento.value.trim();

  // Guarda de horário antes de qualquer validação de campo: fora do
  // expediente nada é enviado, e não adianta cobrar CPF de quem não vai
  // conseguir mandar o pedido agora.
  const loja = statusLoja();
  if (!loja.aberta) { mostrarErro(`${loja.texto}. ${DESPEDIDA}`); return null; }
  if (!carrinho.linhas().length) { mostrarErro('Seu pedido está vazio.'); return null; }
  if (!nome) { mostrarErro('Escreva seu nome para a loja identificar o pedido.'); return null; }
  if (!documento) { mostrarErro(`Informe o ${tipo.documento} do pedido.`); return null; }
  if (!doc.validar(tipo.id, documento)) {
    mostrarErro(`Esse ${tipo.documento} não confere. Revise os números.`);
    el.documento.focus();
    return null;
  }
  if (!el.campoEndereco.hidden && !endereco) { mostrarErro('Informe o endereço da entrega.'); return null; }
  const quando = agenda.validar(el.dataEntrega.value, temIntegralNoPedido());
  if (!quando.ok) {
    mostrarErro(quando.motivo);
    el.dataEntrega.focus();
    return null;
  }
  const curtas = linhasAbaixoDoMinimo();
  if (curtas.length) {
    mostrarErro(curtas
      .map((c) => `${c.nome}: ${c.qtd} de ${c.min} — o mínimo é ${c.min} por ${c.porQue}.`)
      .join(' '));
    return null;
  }
  const faltam = faltamParaMinimo(tipo);
  if (faltam > 0) {
    mostrarErro(`${faltamTexto(faltam)} para o mínimo de ${tipo.minimo} no ` +
                `${tipo.documento}. O mínimo é do pedido todo — pode misturar ` +
                `os tipos de produto.`);
    return null;
  }

  el.erro.hidden = true;

  return {
    numero: carrinho.proximoNumero(MODO_TESTE ? 'TESTE' : LOJA.prefixoPedido),
    dataHora: new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }),
    cliente: nome,
    contato: el.contato.value.trim(),
    tipoCliente: tipo,
    // Orçamento quando falta valor de atacado em alguma linha OU quando a
    // entrega escolhida não tem taxa publicada. As duas causas viajam
    // separadas porque o comprovante e o WhatsApp precisam dizer qual é.
    sobConsulta: pedidoSobConsulta(tipo),
    // Calendário da linha integral viaja com o pedido: a mensagem e o
    // comprovante precisam dizer que aqueles itens saem na quinta ou na
    // sexta, senão o combinado fica só na tela de quem pediu.
    temIntegral: temIntegralNoPedido(),
    consultaEntrega: entregaSobConsulta(),
    consultaAtacado: tipo.id === 'cnpj' &&
      carrinho.linhas().some((l) => catalogo.semPrecoPJ(catalogo.porId(l.itemId))),
    documento: doc.formatar(tipo.id, documento),
    endereco,
    entrega,
    // A LOCALIDADE no pedido, não só a faixa. "Guará" diz para a loja de
    // onde é a entrega; "Até 25 km" só diz quanto custou — e é o endereço,
    // não a faixa, que o entregador precisa.
    localidade: el.campoLocalidade.hidden ? null : localidade(el.localidade.value),
    retiradaEndereco: el.entrega.value === 'retirada' ? RETIRADA_ENDERECO : '',
    pagamento: el.pagamento.value,
    dataEntrega: el.dataEntrega.value,
    dataEntregaTexto: agenda.porExtenso(el.dataEntrega.value),
    janela: el.janela.value,
    troco: el.campoTroco.hidden ? '' : $('#troco').value.trim(),
    observacoes: $('#observacoes').value.trim(),
    itens: carrinho.linhas(),
    unidades: itens,
    subtotal,
    taxa,
    total
  };
}

/**
 * Trava entre um envio e o seguinte.
 *
 * Toque duplo em celular não é descuido, é o normal — e, sem trava, cada
 * toque montava um pedido NOVO: três toques geravam ESP-0001, ESP-0002 e
 * ESP-0003, três abas e três mensagens para o mesmo pedido. A loja recebia
 * três números sem saber se eram três pedidos, e a numeração ficava com
 * buracos porque o sequencial avança a cada um.
 *
 * Dois segundos e meio cobrem a repetição acidental sem atrapalhar quem
 * precisa reenviar de verdade — se o WhatsApp não abriu, por exemplo.
 */
let envioTravado = false;

function travarEnvio() {
  envioTravado = true;
  for (const b of [el.enviar, el.baixar]) if (b) b.disabled = true;
  setTimeout(() => {
    envioTravado = false;
    for (const b of [el.enviar, el.baixar]) if (b) b.disabled = false;
  }, 2500);
}

function finalizar(destino) {
  if (envioTravado) return;
  const pedido = montarPedido();
  if (!pedido) return;
  travarEnvio();

  // Grava aqui também, e não só no `change` de cada campo: quem preenche e
  // aperta enviar sem tirar o foco do último campo não dispara `change`
  // nenhum, e era justamente o pedido completo que não ficava guardado.
  guardarCadastro();

  const { total, itens } = carrinho.totais();

  if (destino === 'pdf') {
    try {
      const { doc, nomeArquivo } = gerarComprovante(pedido);
      doc.save(nomeArquivo);
      analytics.evento('baixar_resumo', { value: total, currency: 'BRL', quantidade: itens });
    } catch (erro) {
      console.error(erro);
      // Distinguir "a biblioteca não carregou" de "a geração quebrou" poupa
      // meia hora de investigação: a primeira é problema de rede e some ao
      // recarregar, a segunda é defeito nosso e não some nunca.
      mostrarErro(typeof window.jspdf === 'undefined'
        ? 'O gerador de PDF não carregou. Recarregue a página e tente de novo.'
        : 'O resumo não foi gerado. Tente de novo ou envie direto no WhatsApp.');
    }
    return;
  }

  // `generate_lead` em vez de `purchase`: o pedido sai daqui para o
  // WhatsApp, e quem confirma a venda é a loja, na conversa. Marcar como
  // compra encheria o relatório de Monetização com receita que pode não
  // ter acontecido — o número que a Marilze olharia estaria sempre alto.
  analytics.evento('generate_lead', {
    value: total,
    currency: 'BRL',
    quantidade: itens,
    tipo_cliente: el.tipoCliente.value,
    modo_entrega: el.entrega.value,
    localidade: el.localidade ? el.localidade.value : ''
  });

  whatsapp.abrir(pedido);
}

return {  };
})();
