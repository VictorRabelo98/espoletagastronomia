import { municipioDe, regiaoDe } from './ceps-base.js';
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

export function somenteDigitos(valor) {
  return String(valor || '').replace(/\D/g, '').slice(0, 8);
}

/** 00000-000, formatando enquanto se digita. */
export function formatar(valor) {
  const d = somenteDigitos(valor);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

export function completo(valor) {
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
export function localidadeDoCep(dados, localidades) {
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
export function daBase(cep, localidades) {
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
export async function consultar(cep) {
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
