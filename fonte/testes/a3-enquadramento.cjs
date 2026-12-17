const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = '/home/claude/fonte/site', O = 'https://espoletagastronomia.com.br/';
const T = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg'};
const ATACANTE = 'https://site-malicioso.example/';

(async () => {
  const nav = await chromium.launch({ executablePath:'/usr/bin/google-chrome' });
  const pg = await (await nav.newContext({viewport:{width:900,height:800}})).newPage();
  await pg.route('**/*', rt => {
    const u = rt.request().url();
    if (u === ATACANTE) return rt.fulfill({ status:200, contentType:'text/html',
      body: `<!DOCTYPE html><title>pagina de outro dominio</title>
             <h1>Conteudo do atacante</h1>
             <iframe src="${O}" width="390" height="700" id="quadro"></iframe>` });
    if (!u.startsWith(O)) return rt.abort();
    let rel = decodeURIComponent(u.slice(O.length).split('?')[0]) || 'index.html';
    if (rel===''||rel.endsWith('/')) rel+='index.html';
    const f = path.join(BASE, rel);
    if (!fs.existsSync(f)) return rt.fulfill({status:404,body:'x'});
    return rt.fulfill({status:200,contentType:T[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
  });
  await pg.goto(ATACANTE, { waitUntil:'load' });
  await pg.waitForTimeout(3000);
  // contentDocument devolve null em cross-origin mesmo quando o iframe
  // carregou, então a prova tem que ser outra: o quadro tem conteúdo
  // pintado? Comparo o pedaço da tela dentro do iframe com a mesma região
  // de uma página sem iframe nenhum.
  const quadros = pg.frames().filter(f => f.url().startsWith(O));
  let dentro = 'nao carregou';
  if (quadros.length) {
    dentro = await quadros[0].evaluate(() => ({
      titulo: document.title.slice(0, 40),
      cartoes: document.querySelectorAll('.itens > *').length,
      topo: !!document.querySelector('#assinatura svg')
    })).then(v => JSON.stringify(v)).catch(e => 'erro: ' + e.message);
  }
  console.log('site dentro de iframe de outro domínio:', quadros.length ? 'CARREGOU' : 'bloqueado');
  console.log('  conteúdo renderizado no quadro:', dentro);
  await pg.screenshot({ path: '/tmp/iframe.png' });

  // CSP em <meta> no proprio HTML?
  const html = fs.readFileSync(BASE + '/index.html', 'utf8');
  console.log('meta Content-Security-Policy:', /http-equiv=["']Content-Security-Policy/i.test(html) ? 'presente' : 'ausente');
  console.log('meta referrer:', /name=["']referrer/i.test(html) ? 'presente' : 'ausente');

  // links externos: target=_blank sem rel seguro vaza window.opener
  const links = await pg.evaluate(async () => []);
  const pg2 = await (await nav.newContext()).newPage();
  await pg2.route('**/*', rt => {
    const u = rt.request().url();
    if (!u.startsWith(O)) return rt.abort();
    let rel = decodeURIComponent(u.slice(O.length).split('?')[0]) || 'index.html';
    if (rel===''||rel.endsWith('/')) rel+='index.html';
    const f = path.join(BASE, rel);
    if (!fs.existsSync(f)) return rt.fulfill({status:404,body:'x'});
    return rt.fulfill({status:200,contentType:T[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
  });
  await pg2.goto(O,{waitUntil:'load'}); await pg2.waitForTimeout(2500);
  console.log('\nlinks externos:');
  console.log(JSON.stringify(await pg2.evaluate(() => [...document.querySelectorAll('a[href^="http"]')]
    .map(a => ({ host: new URL(a.href).host, target: a.target || '(mesmo)', rel: a.rel || '(vazio)' }))), null, 1));
  await nav.close();
})();
