import { LOJA, AUTORIA, ENTREGAS, PAGAMENTOS, TIPOS_CLIENTE, tipoCliente, AVISO_PRECO, AVISO_ATACADO, AVISO_ENTREGA_CONSULTA, AVISO_ENTREGA_INTEGRAL, CALENDARIO, MODO_TESTE, MODO_DEMO, TEXTOS, statusLoja, brl, HORARIO_RESUMO, ENTREGA_RESUMO, DESPEDIDA, numeroDestino, LOCALIDADES, faixaDaLocalidade, localidade, RETIRADA_ENDERECO, distanciaDaLocalidade } from './config.js';
import { ondeEstou, emLinhaReta, ateALoja, formatarKm } from './distancia.js';
import * as cep from './cep.js';
import * as doc from './documento.js';
import * as catalogo from './catalogo.js';
import * as carrinho from './carrinho.js';
import * as opcoes from './opcoes.js';
import * as zoom from './zoom.js';
import { gerarComprovante } from './comprovante.js';
import * as whatsapp from './whatsapp.js';
import * as tema from './tema.js';
import * as interfaceUI from './interface.js';
import * as agenda from './agenda.js';
import * as analytics from './analytics.js';
import * as consentimento from './consentimento.js';
import { icone } from './pictogramas.js';
import { conjunto, logotipo } from './marca.js';
import * as intro from './intro.js';
import * as cenario from './cenario.js';
import * as cadastro from './cadastro.js';



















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
