// D5 — crédito de autoria.
// Confere: posição na calha lateral em tela larga, volta ao fluxo do rodapé
// no celular, e o mailto montado em tempo de execução (o endereço não pode
// existir escrito nem no HTML nem no bundle).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = path.join(__dirname, '..', 'site');
const ORIGEM = 'https://espoletagastronomia.com.br/';
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.txt': 'text/plain', '.xml': 'application/xml'
};

async function pagina(nav, viewport) {
  const ctx = await nav.newContext({ viewport, locale: 'pt-BR' });
  const pg = await ctx.newPage();
  const erros = [];
  pg.on('pageerror', (e) => erros.push(e.message));
  await pg.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith('blob:') || u.startsWith('data:')) return route.continue();
    if (!u.startsWith(ORIGEM)) return route.abort();
    let rel = decodeURIComponent(u.slice(ORIGEM.length).split('?')[0]) || 'index.html';
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const f = path.join(BASE, rel);
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nao encontrado' });
    return route.fulfill({ status: 200,
      contentType: TIPOS[path.extname(f)] || 'application/octet-stream',
      body: fs.readFileSync(f) });
  });
  await pg.goto(ORIGEM, { waitUntil: 'load' });
  await pg.waitForTimeout(2600);
  await pg.locator('[data-resposta="aceito"]').click({ timeout: 2000 }).catch(() => {});
  await pg.waitForTimeout(700);
  return { pg, ctx, erros };
}

const medir = () => {
  const c = document.querySelector('.credito');
  const a = document.querySelector('#credito-email');
  if (!c) return { achou: false };
  const r = c.getBoundingClientRect();
  const cs = getComputedStyle(c);
  const lista = document.querySelector('.lista');
  return {
    achou: true,
    posicao: cs.position,
    escrita: cs.writingMode,
    caixa: { left: Math.round(r.left), right: Math.round(r.right),
             top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    conteudoComecaEm: lista ? Math.round(lista.getBoundingClientRect().left) : null,
    texto: a ? a.textContent : null,
    href: a ? a.getAttribute('href') : null,
    rotulo: document.querySelector('.credito__rotulo')?.textContent,
    marca: document.querySelector('.credito__marca')?.textContent
  };
};

(async () => {
  const nav = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });

  // --- tela larga, versão amarela (padrão) ---
  let { pg, ctx, erros } = await pagina(nav, { width: 1440, height: 900 });
  await pg.evaluate(() => window.scrollTo(0, window.innerHeight * 1.6));
  await pg.waitForTimeout(800);
  console.log('LARGA/AMARELA', JSON.stringify(await pg.evaluate(medir), null, 1));
  await pg.screenshot({ path: '/home/claude/cred-larga-amarela.jpg', type: 'jpeg', quality: 76 });
  // recorte da calha esquerda, ampliado
  await pg.screenshot({ path: '/home/claude/cred-calha-amarela.jpg', type: 'jpeg', quality: 92,
                        clip: { x: 0, y: 180, width: 230, height: 560 } });
  // topo, sobre a foto do herói
  await pg.evaluate(() => window.scrollTo(0, 0));
  await pg.waitForTimeout(700);
  await pg.screenshot({ path: '/home/claude/cred-heroi.jpg', type: 'jpeg', quality: 86,
                        clip: { x: 0, y: 180, width: 230, height: 560 } });
  // rodapé, sobre a textura
  await pg.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await pg.waitForTimeout(1000);
  await pg.screenshot({ path: '/home/claude/cred-rodape-foto.jpg', type: 'jpeg', quality: 86,
                        clip: { x: 0, y: 180, width: 230, height: 560 } });

  // --- tela larga, versão verde ---
  await pg.evaluate(() => window.scrollTo(0, 0));
  await pg.locator('#tema-flutuante').click().catch(() => {});
  await pg.waitForTimeout(2200);
  await pg.evaluate(() => window.scrollTo(0, window.innerHeight * 1.6));
  await pg.waitForTimeout(900);
  console.log('LARGA/VERDE ', JSON.stringify(await pg.evaluate(medir), null, 1));
  await pg.screenshot({ path: '/home/claude/cred-larga-verde.jpg', type: 'jpeg', quality: 76 });
  await pg.screenshot({ path: '/home/claude/cred-calha-verde.jpg', type: 'jpeg', quality: 92,
                        clip: { x: 0, y: 180, width: 230, height: 560 } });
  console.log('erros larga:', erros.length ? erros : 'nenhum');
  await ctx.close();

  // --- celular: deve voltar para o fluxo do rodapé ---
  ({ pg, ctx, erros } = await pagina(nav, { width: 390, height: 844 }));
  await pg.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await pg.waitForTimeout(1200);
  console.log('CELULAR    ', JSON.stringify(await pg.evaluate(medir), null, 1));
  await pg.screenshot({ path: '/home/claude/cred-celular.jpg', type: 'jpeg', quality: 80 });
  console.log('erros celular:', erros.length ? erros : 'nenhum');
  await ctx.close();

  await nav.close();
})();
