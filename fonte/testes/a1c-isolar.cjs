const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = '/home/claude/fonte/site', O = 'https://espoletagastronomia.com.br/';
const T = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg'};
const P = `<img src=x onerror="window.__X=(window.__X||[]).concat('EXEC')">`;

const campos = {
  'categorias[].nome':   b => b.categorias.forEach(c => { c.nome = `${c.nome} ${P}`; }),
  'itens[].nome':        b => b.itens.forEach(i => { i.nome = `${i.nome} ${P}`; }),
  'itens[].descricao':   b => b.itens.forEach(i => { if (i.descricao) i.descricao = `${i.descricao} ${P}`; }),
  'opcoes[].titulo':     b => b.itens.forEach(i => (i.opcoes||[]).forEach(g => { if (g.titulo) g.titulo = `${g.titulo} ${P}`; })),
  'opcoes[].opcoes[].nome': b => b.itens.forEach(i => (i.opcoes||[]).forEach(g => (g.opcoes||[]).forEach(o => { o.nome = `${o.nome} ${P}`; }))),
};

(async () => {
  for (const [campo, envenenar] of Object.entries(campos)) {
    const base = JSON.parse(fs.readFileSync(BASE + '/dados/catalogo.json', 'utf8'));
    envenenar(base);
    const nav = await chromium.launch({ executablePath:'/usr/bin/google-chrome' });
    const pg = await (await nav.newContext({viewport:{width:390,height:844}})).newPage();
    await pg.route('**/*', rt => {
      const u = rt.request().url();
      if (u.includes('catalogo.json')) return rt.fulfill({status:200, contentType:'application/json', body: JSON.stringify(base)});
      if (!u.startsWith(O)) return rt.abort();
      let rel = decodeURIComponent(u.slice(O.length).split('?')[0]) || 'index.html';
      if (rel===''||rel.endsWith('/')) rel+='index.html';
      const f = path.join(BASE, rel);
      if (!fs.existsSync(f)) return rt.fulfill({status:404,body:'x'});
      return rt.fulfill({status:200,contentType:T[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
    });
    await pg.goto(O,{waitUntil:'load'}); await pg.waitForTimeout(2400);
    const naCarga = await pg.evaluate(() => (window.__X||[]).length);
    await pg.locator('[data-resposta="aceito"]').click().catch(()=>{});
    await pg.evaluate(() => { const b = document.querySelector('button.botao--add'); if (b) b.click(); });
    await pg.waitForTimeout(1300);
    const total = await pg.evaluate(() => (window.__X||[]).length);
    const onde = await pg.evaluate(() => {
      const r = [];
      for (const img of document.querySelectorAll('img[src="x"]')) {
        let p = img.parentElement, cam = [];
        while (p && cam.length < 3) { cam.push(p.id || p.className || p.tagName); p = p.parentElement; }
        r.push(cam.join(' < '));
      }
      return [...new Set(r)];
    });
    console.log(`${campo.padEnd(24)} carga: ${naCarga}  total: ${total}  ${total ? '→ ' + onde.join(' | ') : ''}`);
    await nav.close();
  }
})();
