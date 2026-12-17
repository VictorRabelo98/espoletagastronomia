// Serve o artefato publicado numa origem https falsa, sem abrir porta.
// Tudo que não for do próprio site é capturado e NÃO sai para a rede —
// é assim que dá para ver o que o site tentaria mandar para fora.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

// A pasta que o `build-site.py` gera, ao lado desta. Caminho derivado do
// próprio arquivo: fixo e absoluto, ele apontava para uma árvore antiga
// depois que o fonte passou a morar dentro do repositório.
const BASE = path.join(__dirname, '..', 'site');
const ORIGEM = 'https://espoletagastronomia.com.br/';
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.txt': 'text/plain', '.xml': 'application/xml'
};

async function abrir(opcoes = {}) {
  const { viewport = { width: 390, height: 844 }, respostas = {} } = opcoes;
  const nav = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const ctx = await nav.newContext({ viewport, acceptDownloads: true, locale: 'pt-BR' });
  const pg = await ctx.newPage();

  const diario = { erros: [], console: [], externas: [], dialogos: [] };
  pg.on('pageerror', (e) => diario.erros.push(e.message));
  pg.on('console', (m) => { if (m.type() === 'error') diario.console.push(m.text()); });
  pg.on('dialog', async (d) => { diario.dialogos.push(d.type() + ': ' + d.message()); await d.dismiss(); });

  await pg.route('**/*', (route) => {
    const req = route.request();
    const u = req.url();
    if (u.startsWith('blob:') || u.startsWith('data:')) return route.continue();

    if (!u.startsWith(ORIGEM)) {
      diario.externas.push({ url: u, metodo: req.method(), corpo: req.postData() || null });
      const forjada = Object.entries(respostas).find(([p]) => u.includes(p));
      if (forjada) {
        return route.fulfill({ status: 200, contentType: 'application/json',
                               body: JSON.stringify(forjada[1]) });
      }
      return route.abort();
    }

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
  return { nav, ctx, pg, diario, ORIGEM };
}

/** Monta um pedido completo. Devolve o que conseguiu preencher. */
async function montarPedido(pg, dados = {}) {
  // Responde a tarja antes de tudo: enquanto ela estiver na tela o fluxo de
  // pedido é o de quem nunca visitou, e não é esse o cenário destes testes.
  await pg.locator('[data-resposta="aceito"]').click({ timeout: 2000 }).catch(() => {});
  await pg.waitForTimeout(400);
  const d = {
    nome: 'Cliente Teste', telefone: '61999999999', documento: '111.444.777-35',
    endereco: 'CLN 109 Bloco C', observacoes: '', cep: '', ...dados
  };
  await pg.locator('button.botao--add').first().click();
  await pg.waitForTimeout(1100);
  for (let i = 0; i < 14; i += 1) await pg.locator('#item-mais').click();
  await pg.locator('#item-confirmar').click();
  await pg.waitForTimeout(500);
  await pg.locator('#item-fechar').click().catch(() => {});
  await pg.waitForTimeout(600);
  await pg.locator('.barra, #barra').first().click();
  await pg.waitForTimeout(800);
  for (const [campo, valor] of Object.entries(d)) {
    if (valor !== '') await pg.fill('#' + campo, String(valor)).catch(() => {});
  }
  const min = await pg.getAttribute('#data-entrega', 'min');
  if (min) await pg.fill('#data-entrega', min).catch(() => {});
  await pg.waitForTimeout(500);
}

module.exports = { abrir, montarPedido, ORIGEM, BASE };
