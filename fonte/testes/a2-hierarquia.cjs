const { abrir, montarPedido } = require('./harness.cjs');

(async () => {
  const { nav, pg } = await abrir();
  await pg.locator('[data-resposta="aceito"]').click().catch(()=>{});
  await pg.waitForTimeout(500);

  console.log('=== HIERARQUIA DE TÍTULOS ===');
  console.log(JSON.stringify(await pg.evaluate(() => {
    const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')]
      .map(h => ({ n: +h.tagName[1], txt: h.textContent.trim().slice(0,42),
                   oculto: h.classList.contains('sr-only') }));
    const saltos = [];
    let ant = 0;
    for (const h of hs) { if (ant && h.n > ant + 1) saltos.push(`h${ant} → h${h.n} em "${h.txt}"`); ant = h.n; }
    return { total: hs.length, h1: hs.filter(h => h.n === 1).length,
             sequencia: hs.map(h => 'h' + h.n).join(' '), saltos };
  }), null, 1));

  console.log('\n=== ORDEM DE TABULAÇÃO ===');
  const tab = await pg.evaluate(() => {
    const foco = [...document.querySelectorAll(
      'a[href],button,input,select,textarea,[tabindex]')].filter(e => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !e.disabled && e.tabIndex >= 0;
      });
    const positivos = foco.filter(e => e.tabIndex > 0).map(e => `${e.tagName}#${e.id||'-'}=${e.tabIndex}`);
    // a ordem do DOM bate com a ordem visual?
    let fora = 0, ant = -1;
    for (const e of foco) { const y = Math.round(e.getBoundingClientRect().top / 40);
                            if (y < ant - 1) fora += 1; ant = Math.max(ant, y); }
    return { focaveis: foco.length, tabindexPositivo: positivos,
             primeiro: (foco[0]||{}).id || (foco[0]||{}).className,
             saltosVisuais: fora };
  });
  console.log(JSON.stringify(tab, null, 1));

  console.log('\n=== ARMADILHA DE FOCO NO PAINEL ===');
  await montarPedido(pg);
  const armadilha = await pg.evaluate(() => {
    const p = document.querySelector('.painel:not([hidden])');
    return { painelAberto: !!p, bodyTravado: document.body.classList.contains('travado') };
  });
  // tabula 40 vezes e vê se o foco escapa do painel para o fundo
  let escapou = 0;
  for (let i = 0; i < 40; i += 1) {
    await pg.keyboard.press('Tab');
    const fora = await pg.evaluate(() => {
      const a = document.activeElement;
      const p = document.querySelector('.painel:not([hidden])') || document.querySelector('#barra');
      return !!(a && p && !p.contains(a) && a !== document.body);
    });
    if (fora) escapou += 1;
  }
  console.log(JSON.stringify({ ...armadilha, tabsQueEscaparam: escapou + '/40' }, null, 1));

  console.log('\n=== EMPILHAMENTO: algo cobre algo clicável? ===');
  console.log(JSON.stringify(await pg.evaluate(() => {
    const presos = [];
    for (const e of document.querySelectorAll('button,a[href],input,select,textarea')) {
      const r = e.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) continue;
      const no = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2);
      if (no && no !== e && !e.contains(no) && !no.contains(e)) {
        presos.push(`${e.tagName}#${e.id||e.className.slice(0,18)} coberto por ${no.id||no.className||no.tagName}`);
      }
    }
    return presos.length ? presos : 'nenhum controle coberto';
  }), null, 1));
  await nav.close();
})();
