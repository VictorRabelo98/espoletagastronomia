/**
 * Bateria de regressão das prévias de arquivo único.
 *
 * Roda nos QUATRO arquivos gerados (com/sem véu × imagens atuais/encenadas),
 * porque três deles nascem de substituição de texto no build.py e uma troca
 * malfeita não aparece em nenhum outro lugar.
 *
 * O contraste é medido NO NAVEGADOR, sobre a cor computada de cada nó de
 * texto e o primeiro ancestral com fundo opaco — e não amostrando pixels de
 * captura. A versão por captura já deu três falsos negativos (1,00:1) porque
 * `scroll-behavior: smooth` deixava o retângulo defasado e o recorte caía em
 * cima de uma foto.
 *
 * Uso: node regressao.cjs
 */
const { chromium } = require('playwright');
const path = require('path');

const RAIZ = 'file://' + __dirname + '/';
const ARQUIVOS = [
  ['previa-espoleta.html', 'sem véu · imagens atuais'],
  ['previa-espoleta-veu.html', 'com véu · imagens atuais'],
  ['previa-espoleta-cena.html', 'sem véu · imagens encenadas'],
  ['previa-espoleta-veu-cena.html', 'com véu · imagens encenadas'],
  ['previa-espoleta-veu-nova.html', 'com véu · fotos de cena novas']
];

const falhas = [];
function checar(arq, nome, ok, detalhe) {
  if (!ok) falhas.push(`${arq} · ${nome}: ${detalhe}`);
}

/* ---------- contraste ---------- */

const CONTRASTE = () => {
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ler = (s) => {
    const n = (s.match(/[\d.]+/g) || []).map(Number);
    return { rgb: n.slice(0, 3), a: n.length > 3 ? n[3] : 1 };
  };
  const mix = (f, b, a) => f.map((v, i) => v * a + b[i] * (1 - a));

  // fundo efetivo: sobe até achar um fundo opaco, compondo os translúcidos
  const fundoDe = (el) => {
    let pilha = [], n = el;
    while (n && n.nodeType === 1) {
      const { rgb, a } = ler(getComputedStyle(n).backgroundColor);
      if (a > 0) { pilha.push({ rgb, a }); if (a >= 0.999) break; }
      n = n.parentElement;
    }
    if (!pilha.length) return [255, 255, 255];
    let cor = pilha[pilha.length - 1].rgb;
    for (let i = pilha.length - 2; i >= 0; i--) cor = mix(pilha[i].rgb, cor, pilha[i].a);
    return cor;
  };

  const res = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
    // fora da viewport por posicionamento (link de pular, só visível no foco)
    const r = el.getBoundingClientRect();
    if (r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth + 2000) continue;
    const texto = [...el.childNodes]
      .filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(' ');
    if (!texto) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    // 1.4.3 isenta controle desabilitado
    if (el.closest('[disabled]') || el.disabled) continue;
    const { rgb, a } = ler(cs.color);
    const bg = fundoDe(el);
    const fg = mix(rgb, bg, a * +cs.opacity);
    const l = [lum(fg), lum(bg)].sort((x, y) => y - x);
    const razao = (l[0] + 0.05) / (l[1] + 0.05);
    const px = parseFloat(cs.fontSize);
    const grande = px >= 24 || (px >= 18.66 && +cs.fontWeight >= 700);
    res.push({ texto: texto.slice(0, 40), razao: +razao.toFixed(2), minimo: grande ? 3 : 4.5 });
  }
  return res;
};

/* ---------- suíte ---------- */

async function rodar(b, arq, rotulo) {
  const erros = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.on('pageerror', (e) => erros.push(String(e)));
  // Falha de rede não é erro da página: a prévia é um arquivo local e o
  // ambiente de teste não alcança o CDN das fontes. O que importa aqui é
  // exceção de JS.
  p.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) erros.push(m.text());
  });
  await p.goto(RAIZ + arq);
  await p.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; });
  await p.waitForTimeout(700);

  checar(rotulo, 'sem erro de JS', erros.length === 0, erros.join(' | '));

  /* O jogo de imagens certo entrou no arquivo. Três das quatro saídas nascem
     de substituição de texto; uma troca que falha em silêncio já aconteceu
     neste projeto mais de uma vez. As encenadas são todas 2:1; as originais,
     não. É barato e pega a falha na origem. */
  /* As fotos da linha amarela têm de chegar à moldura com o MESMO
     enquadramento dos recortes da verde: é o que faz as duas versões
     comunicarem igual. Antes eram 1,0:1 contra 1,9:1, e no mesmo cartão o
     produto amarelo saía com metade da largura. */
  const quadros = await p.evaluate(() => {
    const r = {};
    for (const e of document.querySelectorAll('.item__foto')) {
      if (e.tagName !== 'IMG' || !e.naturalWidth) continue;
      const b = e.getBoundingClientRect();
      if (b.width < 1) continue;
      const k = Math.round(b.width) + 'x' + Math.round(b.height);
      r[k] = (r[k] || 0) + 1;
    }
    return r;
  });
  checar(rotulo, 'uma só caixa de foto renderizada', Object.keys(quadros).length === 1,
    JSON.stringify(quadros));

  /* O discriminador é a LINHA VERDE, não a página inteira.
     Até a v40 bastava medir o que estivesse na tela: os quatro produtos da
     linha amarela eram recortes soltos nas saídas originais e 2:1 nas
     encenadas, então a razão denunciava o jogo. Desde que a linha Cafés
     ganhou fotografia própria, ela é 2:1 em TODAS as saídas — e a medição
     da página inteira passou a acusar "jogo errado" em build nenhum.
     Quem ainda varia entre os jogos é a linha integral. */
  const razoesVisiveis = () => p.evaluate(() =>
    [...document.querySelectorAll('.item__foto')]
      .filter((e) => e.tagName === 'IMG' && e.naturalWidth)
      .map((e) => +(e.naturalWidth / e.naturalHeight).toFixed(2)));
  const duasPorUm = (r) => r.length > 0 && r.every((x) => Math.abs(x - 2) < 0.02);

  const razoesAmarela = await razoesVisiveis();
  checar(rotulo, 'linha Cafés em 2:1', duasPorUm(razoesAmarela),
    JSON.stringify(razoesAmarela));

  await p.click('#botao-tema'); await p.waitForTimeout(500);
  const razoesVerde = await razoesVisiveis();
  checar(rotulo, 'jogo de imagens correto',
    duasPorUm(razoesVerde) === /encenadas|novas/.test(rotulo),
    JSON.stringify(razoesVerde));
  await p.click('#botao-tema'); await p.waitForTimeout(500);

  /* O véu certo entrou. Com véu, adicionar cria os dois planos de escurecimento. */
  const temVeu = await p.evaluate(() => /const COM_VEU = true/.test(
    [...document.querySelectorAll('script')].map((s) => s.textContent).join('')));
  checar(rotulo, 'variante de animação correta',
    temVeu === rotulo.includes('com véu'), `COM_VEU=${temVeu}`);

  // marca montada nas duas versões
  for (const v of ['amarela', 'verde']) {
    const n = await p.evaluate(() => document.querySelectorAll('#assinatura svg').length);
    checar(rotulo, `assinatura desenhada (${v})`, n === 1, `${n} svg`);
    const ct = await p.evaluate(CONTRASTE);
    const ruins = ct.filter((c) => c.razao < c.minimo);
    checar(rotulo, `contraste AA (${v})`, ruins.length === 0,
      ruins.map((r) => `"${r.texto}" ${r.razao}:1 < ${r.minimo}`).join(' | '));
    if (v === 'amarela') { await p.click('#botao-tema'); await p.waitForTimeout(500); }
  }
  await p.click('#botao-tema'); await p.waitForTimeout(400); // volta à amarela

  /* mínimo pelo TOTAL, misturando categorias livremente */
  const mix = await p.evaluate(async () => {
    const botoes = [...document.querySelectorAll('.item .botao--add')].filter((b) => !b.disabled);
    const r = { adicionados: 0 };
    for (const b of botoes.slice(0, 3)) {
      b.click(); await new Promise((s) => setTimeout(s, 260));
      const painel = [...document.querySelectorAll('.painel')].find((x) => !x.hidden);
      if (!painel) continue;
      // escolhe a primeira opção de cada grupo obrigatório, em cascata
      for (let i = 0; i < 3; i++) {
        const g = [...painel.querySelectorAll('.grupo')]
          .find((f) => f.dataset.obrigatoria === 'true' && !f.hidden && !f.querySelector('input:checked'));
        if (!g) break;
        g.querySelector('input').click(); await new Promise((s) => setTimeout(s, 160));
      }
      const add = painel.querySelector('#item-confirmar');
      if (add) { add.click(); r.adicionados++; await new Promise((s) => setTimeout(s, 320)); }
      const fechar = painel.querySelector('#item-fechar');
      if (fechar) fechar.click();
      await new Promise((s) => setTimeout(s, 260));
    }
    r.total = document.getElementById('barra-total')?.textContent || '';
    return r;
  });
  checar(rotulo, 'adiciona itens de categorias diferentes', mix.adicionados >= 1,
    JSON.stringify(mix));

  /* Intro do herói: depois de 4 s a marca tem de estar ASSENTADA — sem
     transform residual, sem opacidade parcial, sem baforada viva. É o
     estado em que o site passa 99,9% do tempo, e um laço de animação que
     esquece de limpar o próprio rastro deixa a marca torta para sempre sem
     derrubar nada. */
  await p.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; });
  await p.waitForTimeout(5200);
  const marca = await p.evaluate(() => {
    const s = document.querySelector('#assinatura svg');
    if (!s) return { falta: true };
    const g = (sel) => {
      const e = s.querySelector(sel);
      return e ? { op: e.getAttribute('opacity'), tr: e.getAttribute('transform') } : null;
    };
    return {
      chef: g('.marca__chef'), letras: g('.marca__letras'),
      desc: g('.marca__descritivo'), ramos: g('.marca__ramos'),
      fumaca: s.querySelectorAll('.marca__fumaca > *').length,
      recorta: !s.classList.contains('conjunto--intro'),
      // peças do boneco articulado: qualquer grau residual aqui deixa a
      // marca torta para sempre, e ninguém repara até ver o site parado
      pecasTortas: [...s.querySelectorAll('.corpo')]
        .filter((g) => g.getAttribute('transform')).length,
      // rastros desenhados e sombra voltam ao estado do manual
      rastros: (() => { const g = s.querySelector('.marca__rastros');
        return g ? (g.getAttribute('opacity') === null) : 'ausente'; })(),
      sombraLimpa: (() => { const e = s.querySelector('.corpo--sombra');
        return e ? (!e.getAttribute('transform') && !e.getAttribute('opacity')) : 'ausente'; })()
    };
  });
  const assentado = !marca.falta && marca.fumaca === 0 && marca.recorta
    && marca.pecasTortas === 0 && marca.rastros === true && marca.sombraLimpa === true
    && ['chef', 'letras', 'desc', 'ramos'].every((k) => {
      const v = marca[k];
      return v && v.op === null && v.tr === null;
    });
  checar(rotulo, 'intro assenta a marca em 4 s', assentado, JSON.stringify(marca));

  /* Aviso nativo na empada sem configuração.
     Tem de ser na VERSÃO VERDE: a cascata massa→recheio é da Empada
     Integral. A empada da linha amarela não tem grupos, e adicioná-la
     direto é o comportamento certo — testar ali dava falso negativo. */
  await p.click('#botao-tema'); await p.waitForTimeout(500);
  const nativo = await p.evaluate(async () => {
    const it = [...document.querySelectorAll('.item')].find((i) => /Empada Integral/i.test(i.textContent));
    if (!it) return { pulou: true };
    it.querySelector('.botao--add')?.click();
    await new Promise((s) => setTimeout(s, 300));
    const painel = [...document.querySelectorAll('.painel')].find((x) => !x.hidden);
    if (!painel) return { pulou: true };
    const antes = document.getElementById('barra-itens')?.textContent;
    let msg = '';
    const inputs = [...painel.querySelectorAll('input')];
    const orig = HTMLInputElement.prototype.reportValidity;
    HTMLInputElement.prototype.reportValidity = function () { msg = this.validationMessage; return false; };
    painel.querySelector('#item-confirmar')?.click();
    await new Promise((s) => setTimeout(s, 200));
    HTMLInputElement.prototype.reportValidity = orig;
    const depois = document.getElementById('barra-itens')?.textContent;
    return { msg, mudou: antes !== depois, limpo: inputs.every((i) => i.validationMessage === '') };
  });
  if (!nativo.pulou) {
    checar(rotulo, 'aviso nativo ao adicionar empada sem configurar',
      /Escolha uma opção/.test(nativo.msg || ''), JSON.stringify(nativo));
    checar(rotulo, 'nada entra no pedido sem configuração', nativo.mudou === false, '');
  }

  await p.close();
}

(async () => {
  const b = await chromium.launch();
  for (const [arq, rot] of ARQUIVOS) await rodar(b, arq, rot);
  await b.close();
  if (falhas.length) { console.log('FALHAS:\n' + falhas.map((f) => ' · ' + f).join('\n')); process.exit(1); }
  console.log(`tudo passou — ${ARQUIVOS.length} arquivos`);
})();
