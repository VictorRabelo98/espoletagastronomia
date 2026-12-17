const { abrir, montarPedido } = require('./harness.cjs');
const fs = require('fs'), path = require('path');

const P = `<img src=x onerror="window.__X=(window.__X||[]).concat('EXEC')">`;
const ATTR = `" onfocus="window.__X=(window.__X||[]).concat('ATTR')" autofocus x="`;
const SVG = `<svg onload="window.__X=(window.__X||[]).concat('SVG')">`;
const r = [];
const diz = (n, v) => { r.push([n, v]); console.log(`  ${n.padEnd(34)} ${v}`); };
const xss = (pg) => pg.evaluate(() => window.__X || null);

(async () => {
  // 1 — campos do formulário
  {
    const { nav, pg, diario } = await abrir();
    await pg.locator('[data-resposta="aceito"]').click().catch(()=>{});
    await montarPedido(pg, { nome: P, endereco: ATTR, observacoes: SVG });
    await pg.waitForTimeout(900);
    diz('campos do formulário', (await xss(pg)) || `limpo (${diario.dialogos.length} diálogos)`);
    await nav.close();
  }
  // 2 — busca
  {
    const { nav, pg } = await abrir();
    await pg.fill('#busca', P); await pg.waitForTimeout(1500);
    diz('busca do catálogo', (await xss(pg)) || 'limpo');
    await nav.close();
  }
  // 3 — ViaCEP envenenado
  {
    const { nav, pg } = await abrir({ respostas: { viacep: {
      cep:'70040-010', logradouro:P, bairro:ATTR, localidade:SVG, uf:'DF' } } });
    await montarPedido(pg);
    await pg.locator('#cep').fill('70040010'); await pg.waitForTimeout(3000);
    diz('ViaCEP envenenado', (await xss(pg)) || 'limpo');
    await nav.close();
  }
  // 4 — CATÁLOGO envenenado (a brecha latente que eu tinha apontado)
  {
    const base = JSON.parse(fs.readFileSync(
      '/home/claude/fonte/site/dados/catalogo.json', 'utf8'));
    base.itens[0].nome = `Empada ${P}`;
    base.itens[0].descricao = `Descrição ${SVG}`;
    if (base.itens[0].opcoes && base.itens[0].opcoes[0])
      base.itens[0].opcoes[0].opcoes[0].nome = `Opção ${P}`;
    base.categorias[0].nome = `Categoria ${P}`;

    const { chromium } = require('playwright');
    const BASE='/home/claude/fonte/site', O='https://espoletagastronomia.com.br/';
    const T={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg'};
    const nav = await chromium.launch({ executablePath:'/usr/bin/google-chrome' });
    const pg = await (await nav.newContext({viewport:{width:390,height:844}})).newPage();
    const erros=[]; pg.on('pageerror',e=>erros.push(e.message));
    await pg.route('**/*', rt => {
      const u = rt.request().url();
      if (u.includes('catalogo.json')) return rt.fulfill({ status:200,
        contentType:'application/json', body: JSON.stringify(base) });
      if (!u.startsWith(O)) return rt.abort();
      let rel = decodeURIComponent(u.slice(O.length).split('?')[0]) || 'index.html';
      if (rel===''||rel.endsWith('/')) rel+='index.html';
      const f = path.join(BASE, rel);
      if (!fs.existsSync(f)) return rt.fulfill({status:404,body:'x'});
      return rt.fulfill({status:200,contentType:T[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
    });
    await pg.goto(O,{waitUntil:'load'}); await pg.waitForTimeout(3000);
    let v = await pg.evaluate(() => window.__X || null);
    // abre o painel de opções, que é onde há innerHTML com dado do catálogo
    await pg.locator('button.botao--add').first().click().catch(()=>{});
    await pg.waitForTimeout(1400);
    v = v || await pg.evaluate(() => window.__X || null);
    const imgs = await pg.evaluate(() => document.querySelectorAll('img[src="x"], svg[onload]').length);
    diz('CATÁLOGO envenenado', (v ? 'EXECUTOU: ' + v : 'limpo') + ` | nós injetados: ${imgs}`);
    await nav.close();
  }
  // 5 — prototype pollution pelo JSON do catálogo
  {
    const base = JSON.parse(fs.readFileSync(
      '/home/claude/fonte/site/dados/catalogo.json', 'utf8'));
    base.itens[0].__proto__ = { poluido: 'SIM' };
    base.__proto__ = { poluido: 'SIM' };
    base.constructor = { prototype: { poluido: 'SIM' } };
    const { chromium } = require('playwright');
    const BASE='/home/claude/fonte/site', O='https://espoletagastronomia.com.br/';
    const T={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg'};
    const nav = await chromium.launch({ executablePath:'/usr/bin/google-chrome' });
    const pg = await (await nav.newContext({viewport:{width:390,height:844}})).newPage();
    await pg.route('**/*', rt => {
      const u = rt.request().url();
      if (u.includes('catalogo.json')) return rt.fulfill({ status:200,
        contentType:'application/json', body: JSON.stringify(base) });
      if (!u.startsWith(O)) return rt.abort();
      let rel = decodeURIComponent(u.slice(O.length).split('?')[0]) || 'index.html';
      if (rel===''||rel.endsWith('/')) rel+='index.html';
      const f = path.join(BASE, rel);
      if (!fs.existsSync(f)) return rt.fulfill({status:404,body:'x'});
      return rt.fulfill({status:200,contentType:T[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
    });
    await pg.goto(O,{waitUntil:'load'}); await pg.waitForTimeout(2500);
    diz('prototype pollution', await pg.evaluate(() =>
      ({}).poluido ? 'POLUIU Object.prototype' : 'limpo'));
    await nav.close();
  }
  // 6 — parâmetros de URL e fragmento
  {
    const { chromium } = require('playwright');
    const BASE='/home/claude/fonte/site', O='https://espoletagastronomia.com.br/';
    const T={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg'};
    const nav = await chromium.launch({ executablePath:'/usr/bin/google-chrome' });
    const pg = await (await nav.newContext({viewport:{width:390,height:844}})).newPage();
    await pg.route('**/*', rt => {
      const u = rt.request().url();
      if (!u.startsWith(O)) return rt.abort();
      let rel = decodeURIComponent(u.slice(O.length).split('?')[0]) || 'index.html';
      if (rel===''||rel.endsWith('/')) rel+='index.html';
      const f = path.join(BASE, rel);
      if (!fs.existsSync(f)) return rt.fulfill({status:404,body:'x'});
      return rt.fulfill({status:200,contentType:T[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
    });
    const alvo = O + '?busca=' + encodeURIComponent(P) + '&nome=' + encodeURIComponent(P)
                 + '#' + encodeURIComponent(P);
    await pg.goto(alvo, { waitUntil:'load' }); await pg.waitForTimeout(2500);
    diz('parâmetros e fragmento na URL', (await pg.evaluate(() => window.__X || null)) || 'limpo (nada é lido da URL)');
    await nav.close();
  }
  console.log('\n' + r.filter(([,v]) => /EXEC|POLUIU/.test(v)).length + ' execuções em ' + r.length + ' cenários');
})();
