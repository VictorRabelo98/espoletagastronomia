const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = '/home/claude/fonte/site', O = 'https://espoletagastronomia.com.br/';
const ATAC = 'https://site-malicioso.example/';
const T = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg'};

function rota(pg, extra) {
  return pg.route('**/*', rt => {
    const u = rt.request().url();
    if (extra && extra[u]) return rt.fulfill({ status:200, contentType:'text/html', body: extra[u] });
    if (!u.startsWith(O)) return rt.abort();
    let rel = decodeURIComponent(u.slice(O.length).split('?')[0]) || 'index.html';
    if (rel===''||rel.endsWith('/')) rel+='index.html';
    const f = path.join(BASE, rel);
    if (!fs.existsSync(f)) return rt.fulfill({status:404,body:'x'});
    return rt.fulfill({status:200,contentType:T[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
  });
}

(async () => {
  // A — iframe comum: o site deve escapar levando o topo consigo
  {
    const nav = await chromium.launch({ executablePath:'/usr/bin/google-chrome' });
    const pg = await (await nav.newContext({viewport:{width:900,height:800}})).newPage();
    await rota(pg, { [ATAC]: `<!DOCTYPE html><title>atacante</title><h1>Pagina do atacante</h1><iframe src="${O}" width="390" height="700"></iframe>` });
    await pg.goto(ATAC, { waitUntil:'load' }); await pg.waitForTimeout(3500);
    console.log('A) iframe comum');
    console.log('   URL do topo agora:', pg.url());
    console.log('   escapou do quadro:', pg.url().startsWith(O) ? 'SIM' : 'NAO');
    const q = pg.frames().filter(f => f.url().startsWith(O));
    if (q.length) {
      console.log('   conteúdo servido no quadro:', JSON.stringify(await q[0].evaluate(() => ({
        cartoes: document.querySelectorAll('.itens > *').length,
        texto: (document.body.innerText||'').replace(/\s+/g,' ').trim().slice(0,70),
        visivel: getComputedStyle(document.documentElement).visibility
      })).catch(() => 'erro')));
    } else console.log('   quadro não carregou');
    await nav.close();
  }
  // B — iframe com sandbox: navegação do topo bloqueada, tem que recusar servir
  {
    const nav = await chromium.launch({ executablePath:'/usr/bin/google-chrome' });
    const pg = await (await nav.newContext({viewport:{width:900,height:800}})).newPage();
    await rota(pg, { [ATAC]: `<!DOCTYPE html><title>atacante</title><h1>Pagina do atacante</h1><iframe sandbox="allow-scripts allow-same-origin" src="${O}" width="390" height="700"></iframe>` });
    await pg.goto(ATAC, { waitUntil:'load' }); await pg.waitForTimeout(3500);
    const q = pg.frames().filter(f => f.url().startsWith(O));
    console.log('\nB) iframe com sandbox (fuga bloqueada)');
    console.log('   topo continua no atacante:', !pg.url().startsWith(O));
    if (q.length) {
      const d = await q[0].evaluate(() => ({
        cartoes: document.querySelectorAll('.itens > *').length,
        texto: (document.body.innerText||'').replace(/\s+/g,' ').trim().slice(0,70),
        visivel: getComputedStyle(document.documentElement).visibility
      })).catch(e => 'erro');
      console.log('   conteúdo servido no quadro:', JSON.stringify(d));
    } else console.log('   quadro não carregou');
    await pg.screenshot({ path: '/tmp/vis/sandbox.png' });
    await nav.close();
  }
  // C — acesso normal: nada pode mudar
  {
    const nav = await chromium.launch({ executablePath:'/usr/bin/google-chrome' });
    const pg = await (await nav.newContext({viewport:{width:390,height:844}})).newPage();
    await rota(pg);
    await pg.goto(O, { waitUntil:'load' }); await pg.waitForTimeout(2800);
    console.log('\nC) acesso direto (sem iframe)');
    console.log('   ' + JSON.stringify(await pg.evaluate(() => ({
      visibilidade: getComputedStyle(document.documentElement).visibility,
      cartoes: document.querySelectorAll('.itens > *').length,
      tarja: !!document.querySelector('#tarja-cookies')
    }))));
    await nav.close();
  }
})();
