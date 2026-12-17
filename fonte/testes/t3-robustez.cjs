const { abrir, montarPedido } = require('./harness.cjs');
const r = [];
const diz = (nome, resultado) => { r.push({ nome, resultado }); console.log(`• ${nome}: ${resultado}`); };

(async () => {
  // --- 1. duplo clique em Enviar gera dois pedidos? ---
  {
    const { nav, ctx, pg } = await abrir();
    await montarPedido(pg);
    await pg.evaluate(() => { window.__us=[]; const o=window.open;
      window.open=(u,...a)=>{window.__us.push(u); return o.call(window,'about:blank',...a);}; });
    await pg.locator('#enviar').click({ clickCount: 3, delay: 40 });
    await pg.waitForTimeout(1200);
    const us = await pg.evaluate(() => window.__us.map(u => (u.match(/PEDIDO%20(\S+?)\*/)||[])[1]));
    diz('triplo clique em Enviar', `${us.length} aberturas, numeros: ${JSON.stringify(us)}`);
    await nav.close();
  }

  // --- 2. mínimo de unidades pode ser burlado pelo DOM? ---
  {
    const { nav, pg } = await abrir();
    await pg.locator('button.botao--add').first().click();
    await pg.waitForTimeout(1000);
    await pg.locator('#item-confirmar').click();   // sem subir a quantidade
    await pg.waitForTimeout(600);
    await pg.locator('#item-fechar').click().catch(()=>{});
    await pg.waitForTimeout(500);
    const temBarra = await pg.locator('.barra, #barra').first().isVisible().catch(()=>false);
    if (temBarra) {
      await pg.locator('.barra, #barra').first().click(); await pg.waitForTimeout(700);
      await pg.fill('#nome','T'); await pg.fill('#telefone','61999999999');
      await pg.fill('#documento','111.444.777-35'); await pg.fill('#endereco','Rua X');
      const min = await pg.getAttribute('#data-entrega','min'); if (min) await pg.fill('#data-entrega', min);
      await pg.evaluate(()=>{window.__u=null;const o=window.open;window.open=(u,...a)=>{window.__u=u;return o.call(window,'about:blank',...a);};});
      await pg.locator('#enviar').click(); await pg.waitForTimeout(800);
      const enviou = await pg.evaluate(()=>!!window.__u);
      const erro = await pg.evaluate(()=>(document.querySelector('#erro')||{}).textContent||'');
      diz('abaixo do minimo (1 unidade)', enviou ? 'ENVIOU — FALHA' : `barrado: "${erro.slice(0,70)}"`);
    } else diz('abaixo do minimo', 'painel nem abriu');
    await nav.close();
  }

  // --- 3. data no passado forçada por fora do seletor ---
  {
    const { nav, pg } = await abrir();
    await montarPedido(pg);
    await pg.evaluate(() => {
      const c = document.querySelector('#data-entrega');
      c.removeAttribute('min'); c.value = '2020-01-01';
      c.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await pg.evaluate(()=>{window.__u=null;const o=window.open;window.open=(u,...a)=>{window.__u=u;return o.call(window,'about:blank',...a);};});
    await pg.locator('#enviar').click(); await pg.waitForTimeout(800);
    const enviou = await pg.evaluate(()=>!!window.__u);
    const erro = await pg.evaluate(()=>(document.querySelector('#erro')||{}).textContent||'');
    diz('data de 2020 forcada', enviou ? 'ENVIOU — FALHA' : `barrado: "${erro.slice(0,80)}"`);
    await nav.close();
  }

  // --- 4. catálogo indisponível ---
  {
    const { chromium } = require('playwright');
    const fs=require('fs'), path=require('path');
    const BASE='/home/claude/fonte/site', O='https://espoletagastronomia.com.br/';
    const T={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg'};
    const nav = await chromium.launch({ executablePath:'/usr/bin/google-chrome' });
    const pg = await (await nav.newContext({viewport:{width:390,height:844}})).newPage();
    const erros=[]; pg.on('pageerror',e=>erros.push(e.message));
    await pg.route('**/*', rt => {
      const u = rt.request().url();
      if (u.includes('catalogo.json')) return rt.fulfill({ status: 500, body: 'erro' });
      if (!u.startsWith(O)) return rt.abort();
      let rel = decodeURIComponent(u.slice(O.length).split('?')[0]) || 'index.html';
      if (rel===''||rel.endsWith('/')) rel+='index.html';
      const f = path.join(BASE, rel);
      if (!fs.existsSync(f)) return rt.fulfill({status:404,body:'x'});
      return rt.fulfill({status:200,contentType:T[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
    });
    await pg.goto(O,{waitUntil:'load'}); await pg.waitForTimeout(3000);
    const aviso = await pg.evaluate(()=>(document.querySelector('.aviso-vazio')||{}).textContent||'(nenhum)');
    diz('catalogo fora do ar (HTTP 500)', `aviso: "${aviso.slice(0,70)}" | pageerrors: ${erros.length}`);
    await nav.close();
  }

  // --- 5. texto gigante nos campos ---
  {
    const { nav, pg } = await abrir();
    const gigante = 'À'.repeat(5000);
    await montarPedido(pg, { nome: gigante, endereco: gigante, observacoes: gigante });
    await pg.evaluate(()=>{window.__u=null;const o=window.open;window.open=(u,...a)=>{window.__u=u;return o.call(window,'about:blank',...a);};});
    const pdf = pg.waitForEvent('download',{timeout:12000}).catch(()=>null);
    await pg.locator('#baixar').click(); const d = await pdf;
    await pg.locator('#enviar').click(); await pg.waitForTimeout(900);
    const u = await pg.evaluate(()=>window.__u);
    diz('5000 caracteres por campo', `PDF: ${d?'gerou':'NAO gerou'} | URL: ${u?u.length+' chars':'nao abriu'}`);
    await nav.close();
  }
  console.log('\n' + JSON.stringify(r.length) + ' testes concluidos');
})();
