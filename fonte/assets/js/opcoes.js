import * as interfaceUI from './interface.js';
import { brl } from './config.js';
import { icone } from './pictogramas.js';
import { pictoDaCategoria, precoDe, tipoAtivoId, retrato, fotosDe } from './catalogo.js';
import * as carrinho from './carrinho.js';
import * as zoom from './zoom.js';
import * as confirmacao from './confirmacao.js';
import * as analytics from './analytics.js';







let item = null;
let qtd = 1;

/** Mínimo por linha do item em cartaz — 3 por recheio nas empadas. */
function minimoLinha() {
  return (item && Number(item.minimoLinha)) || 1;
}
let el = null;
let aoFechar = null;

export function inicializar(refs, callbacks = {}) {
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

export function abrir(produto) {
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

export function fechar() {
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
