const { abrir } = require('./harness.cjs');
const P = `<img src=x onerror="window.__X=(window.__X||[]).concat('EXEC')">`;

const venenos = {
  'JSON quebrado':        '{{{ nao e json',
  'array onde espera objeto': '[1,2,3]',
  'null literal':         'null',
  'numero':               '99999999',
  'payload XSS':          JSON.stringify({ nome: P, contato: P, endereco: P, localidade: P }),
  'prototype pollution':  '{"__proto__":{"poluido":"SIM"}}',
  'string gigante':       JSON.stringify({ nome: 'A'.repeat(200000) }),
};
const chaves = ['espoleta:cadastro:v1','espoleta:carrinho:v1','espoleta:ceps:v1',
                'espoleta:consentimento:v1','espoleta:sequencial:v1','espoleta:tema:v1'];

(async () => {
  for (const [nome, valor] of Object.entries(venenos)) {
    const { nav, pg, diario } = await abrir();
    await pg.evaluate(({ ks, v }) => { for (const k of ks) localStorage.setItem(k, v); },
                      { ks: chaves, v: valor });
    await pg.reload({ waitUntil: 'load' });
    await pg.waitForTimeout(2600);
    const r = await pg.evaluate(() => ({
      itens: document.querySelectorAll('.itens > *').length,
      poluido: ({}).poluido ? 'SIM' : 'nao',
      xss: window.__X || null,
      tarja: !!document.querySelector('#tarja-cookies')
    }));
    const vivo = r.itens > 0 ? 'viva' : 'MORTA';
    console.log(`  ${nome.padEnd(26)} página: ${vivo.padEnd(5)} | itens: ${r.itens} | proto: ${r.poluido} | xss: ${r.xss||'nenhum'} | erros: ${diario.erros.length}`);
    if (diario.erros.length) console.log('      ' + diario.erros[0].slice(0, 110));
    await nav.close();
  }

  // storage cheio: escrever falha. A pagina aguenta?
  {
    const { nav, pg, diario } = await abrir();
    const encheu = await pg.evaluate(() => {
      try { const g = 'x'.repeat(1024 * 512);
            for (let i = 0; i < 40; i += 1) localStorage.setItem('lixo' + i, g);
            return 'nao encheu'; } catch (e) { return 'cheio: ' + e.name; }
    });
    await pg.locator('[data-resposta="aceito"]').click().catch(()=>{});
    await pg.locator('button.botao--add').first().click().catch(()=>{});
    await pg.waitForTimeout(1200);
    console.log(`\n  storage cheio (${encheu}) → painel abre: ${!!(await pg.locator('#item-confirmar').count())} | erros: ${diario.erros.length}`);
    await nav.close();
  }
})();
