const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const O = 'https://espoletagastronomia.com.br/';
const T = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg'};

async function medir(base, tela, cenario) {
  const nav = await chromium.launch({ executablePath:'/usr/bin/google-chrome' });
  const pg = await (await nav.newContext({ viewport: tela })).newPage();
  await pg.route('**/*', rt => {
    const u = rt.request().url();
    if (!u.startsWith(O)) return rt.abort();
    let rel = decodeURIComponent(u.slice(O.length).split('?')[0]) || 'index.html';
    if (rel===''||rel.endsWith('/')) rel+='index.html';
    const f = path.join(base, rel);
    if (!fs.existsSync(f)) return rt.fulfill({status:404,body:'x'});
    return rt.fulfill({status:200,contentType:T[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
  });
  await pg.goto(O,{waitUntil:'load'}); await pg.waitForTimeout(2600);
  if (cenario !== 'tarja') { await pg.locator('[data-resposta="aceito"]').click().catch(()=>{}); await pg.waitForTimeout(600); }
  if (cenario === 'com-item') {
    await pg.locator('button.botao--add').first().click(); await pg.waitForTimeout(1100);
    for (let i=0;i<12;i++) await pg.locator('#item-mais').click();
    await pg.locator('#item-confirmar').click(); await pg.waitForTimeout(500);
    await pg.locator('#item-fechar').click().catch(()=>{}); await pg.waitForTimeout(1000);
  }
  // Espera as animações acabarem. Sem isto a medição pega a pílula de
  // confirmação no ar e a barra no meio da transição, e o número de
  // diferenças oscila de corrida para corrida — ruído, não layout.
  await pg.evaluate(async () => {
    for (let i = 0; i < 40; i += 1) {
      const vivas = document.getAnimations().filter(a => a.playState === 'running');
      if (!vivas.length) return;
      await new Promise(r => setTimeout(r, 150));
    }
  });
  await pg.waitForTimeout(600);
  const g = await pg.evaluate(() => {
    const out = [];
    const anda = (no, caminho) => {
      for (const f of no.children) {
        if (f.tagName === 'SVG' || f.closest('svg')) continue;
        const r = f.getBoundingClientRect();
        const e = getComputedStyle(f);
        out.push([`${caminho}>${f.tagName}${f.id?'#'+f.id:''}`,
                  Math.round(r.x), Math.round(r.y + scrollY), Math.round(r.width), Math.round(r.height),
                  e.fontSize, e.color, e.backgroundColor]);
        if (out.length < 1400) anda(f, caminho + '>' + f.tagName);
      }
    };
    anda(document.body, '');
    return out;
  });
  await nav.close();
  return g;
}

(async () => {
  for (const [nome, tela] of Object.entries({ celular:{width:390,height:844}, notebook:{width:1440,height:900} })) {
    for (const cenario of ['respondida','com-item','tarja']) {
      const a = await medir('/home/claude/antes', tela, cenario);
      const b = await medir('/home/claude/fonte/site', tela, cenario);
      const dif = [];
      const n = Math.max(a.length, b.length);
      for (let i = 0; i < n; i++) {
        const x = JSON.stringify(a[i]), y = JSON.stringify(b[i]);
        if (x !== y) dif.push(`    antes:  ${x}\n    depois: ${y}`);
      }
      console.log(`${nome} / ${cenario}: ${a.length} elementos medidos, ${dif.length} diferenças`);
      dif.slice(0, 4).forEach(d => console.log(d));
    }
  }
})();
