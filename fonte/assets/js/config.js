import { ateALoja, faixaPara } from './distancia.js';
// Único arquivo que o dono da loja precisa editar para operar.
// Nada aqui é documento fiscal — ver README.md, seção "Limites fiscais".

// FASE DE TESTE: deixe true enquanto o site não estiver no ar de verdade.
// Com true: banner de aviso, marca [TESTE] no pedido e no comprovante.
export const MODO_TESTE = false;

// MODO DEMONSTRAÇÃO: versão para apresentar ao cliente.
// Troca o banner preto de teste por uma faixa da marca e mostra um
// guia do que dá para experimentar. O build.py liga isto com --demo.
export const MODO_DEMO = false;

export const LOJA = {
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
export const AUTORIA = {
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
export const TIPOS_CLIENTE = [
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
export const AVISO_PRECO = '';
export const AVISO_ATACADO =
  'Pessoa jurídica (CNPJ): a partir de 40 unidades, valores sob consulta no WhatsApp. O pedido segue como orçamento.';

/** Texto do aviso quando a entrega escolhida não tem taxa publicada. */
export const AVISO_ENTREGA_CONSULTA =
  'Acima de 25 km a taxa de entrega é combinada na conversa — o total ainda não inclui o frete.';

export function tipoCliente(id) {
  return TIPOS_CLIENTE.find((t) => t.id === id) || TIPOS_CLIENTE[0];
}

/**
 * Piso da taxa de entrega: nenhuma entrega sai por menos que isto.
 *
 * É a primeira faixa da tabela abaixo e o chão de todas as outras — uma
 * faixa publicada abaixo do piso é elevada a ele pelo carrinho, de modo que
 * a tabela nunca contradiz o valor anunciado.
 */
export const TAXA_MINIMA_ENTREGA = 15.0;

export const TEXTOS = {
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
export const ENTREGAS = [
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
export const RETIRADA_ENDERECO = 'CLN 109 Bloco C — Asa Norte, Brasília/DF';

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
export const LOCALIDADES = [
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
export function distanciaDaLocalidade(id) {
  const loc = LOCALIDADES.find((l) => l.id === id);
  return loc && loc.coord ? ateALoja(loc.coord) : null;
}

/** A faixa de taxa de uma localidade, CALCULADA a partir da distância. */
export function faixaDaLocalidade(id) {
  return faixaPara(distanciaDaLocalidade(id), ENTREGAS).id;
}

export function localidade(id) {
  return LOCALIDADES.find((l) => l.id === id) || null;
}

export const PAGAMENTOS = ['Pix', 'Dinheiro', 'Cartão na entrega'];

// Chave Pix exibida no comprovante. Deixe string vazia para ocultar.
export const PIX = { chave: '61998352232', tipo: 'Telefone' };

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
export const HORARIOS = {
  0: null,
  1: ['10:00', '18:00'],
  2: ['10:00', '18:00'],
  3: ['10:00', '18:00'],
  4: ['10:00', '18:00'],
  5: ['10:00', '18:00'],
  6: null
};

/** Hora a partir da qual as entregas saem. */
export const ENTREGA_INICIO = '14:00';

/** Resumos legíveis, para o rodapé e o formulário. */
export const HORARIO_RESUMO = 'Pedidos de segunda a sexta, 10h às 18h';
export const ENTREGA_RESUMO = 'Entregas a partir das 14h';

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
export const CALENDARIO = {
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
export const AVISO_ENTREGA_INTEGRAL =
  'Há item da linha Integrais no pedido: a massa é produzida de segunda a '
  + 'quarta e a entrega desses itens sai às quintas e sextas. O restante do '
  + 'pedido pode sair antes — a loja confirma na conversa.';

/** Fecho da mensagem de loja fechada. */
export const DESPEDIDA = 'Volte sempre!';

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/**
 * Hora no padrão da gramática brasileira para avisos: `10h`, `10h30`.
 * O `h` é minúsculo, sem ponto e colado ao número — `10hs`, `10hrs` e `10H`
 * estão errados. O formato `10:00` é de relógio e tabela, não de frase
 * corrida: "abre às 10h", nunca "abre às 10:00".
 */
export function hora(hhmm) {
  const [h, m] = String(hhmm).split(':');
  return m && m !== '00' ? `${Number(h)}h${m}` : `${Number(h)}h`;
}

function paraMinutos(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Estado de funcionamento no momento da chamada. */
export function statusLoja(agora = new Date()) {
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

export function numeroDestino() {
  return MODO_TESTE ? LOJA.whatsappTeste : LOJA.whatsapp;
}

export const brl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL'
});
