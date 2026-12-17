const { abrir } = require('./harness.cjs');
const GA = 'googletagmanager.com';

(async () => {
  // 1. Primeira visita: tarja aparece e o gtag NAO carrega
  {
    const { nav, pg, diario } = await abrir();
    const t = await pg.evaluate(() => {
      const e = document.querySelector('#tarja-cookies');
      return e ? { texto: e.textContent.replace(/\s+/g,' ').trim().slice(0,90),
                   botoes: [...e.querySelectorAll('button')].map(b => b.textContent.trim()) } : null;
    });
    console.log('1) primeira visita');
    console.log('   tarja:', t ? 'aparece' : 'NAO APARECE');
    console.log('   botoes:', t && t.botoes.join(' / '));
    console.log('   gtag carregado:', await pg.evaluate(() => typeof window.gtag));
    console.log('   pediu googletagmanager:', diario.externas.some(e => e.url.includes(GA)));

    // mede o alvo dos dois botoes: recusar nao pode ser menor que aceitar
    const caixas = await pg.evaluate(() => [...document.querySelectorAll('.tarja__botao')]
      .map(b => { const r = b.getBoundingClientRect();
                  return { t: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height) }; }));
    console.log('   alvos:', JSON.stringify(caixas));
    await nav.close();
  }

  // 2. Recusar: nada carrega, nem agora nem no reload
  {
    const { nav, pg, diario } = await abrir();
    await pg.locator('[data-resposta="recusado"]').click();
    await pg.waitForTimeout(1200);
    console.log('2) apos RECUSAR');
    console.log('   tarja sumiu:', !(await pg.locator('#tarja-cookies').count()));
    console.log('   gtag:', await pg.evaluate(() => typeof window.gtag));
    await pg.reload({ waitUntil: 'load' }); await pg.waitForTimeout(2500);
    console.log('   apos recarregar — tarja volta:', !!(await pg.locator('#tarja-cookies').count()));
    console.log('   apos recarregar — gtag:', await pg.evaluate(() => typeof window.gtag));
    console.log('   pediu googletagmanager:', diario.externas.some(e => e.url.includes(GA)));
    await nav.close();
  }

  // 3. Aceitar: gtag carrega com o ID certo e persiste
  {
    const { nav, pg, diario } = await abrir();
    await pg.locator('[data-resposta="aceito"]').click();
    await pg.waitForTimeout(1500);
    console.log('3) apos ACEITAR');
    console.log('   gtag:', await pg.evaluate(() => typeof window.gtag));
    const ped = diario.externas.filter(e => e.url.includes(GA)).map(e => e.url.slice(0,78));
    console.log('   requisicao:', ped[0] || 'nenhuma');
    console.log('   dataLayer:', await pg.evaluate(() =>
      (window.dataLayer||[]).map(a => [...a].slice(0,2).join(':')).join(' | ')));
    await pg.reload({ waitUntil: 'load' }); await pg.waitForTimeout(2200);
    console.log('   apos recarregar — tarja volta:', !!(await pg.locator('#tarja-cookies').count()));
    console.log('   apos recarregar — gtag:', await pg.evaluate(() => typeof window.gtag));
    await nav.close();
  }

  // 4. Link do rodape reabre a pergunta
  {
    const { nav, pg } = await abrir();
    await pg.locator('[data-resposta="aceito"]').click();
    await pg.waitForTimeout(900);
    await pg.locator('#rever-cookies').scrollIntoViewIfNeeded();
    await pg.locator('#rever-cookies').click();
    await pg.waitForTimeout(700);
    console.log('4) link Cookies no rodape reabre:', !!(await pg.locator('#tarja-cookies').count()));
    await nav.close();
  }
})();
