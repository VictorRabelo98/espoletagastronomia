const { abrir, montarPedido } = require('./harness.cjs');
const fs = require('fs');
const axe = fs.readFileSync(require.resolve('axe-core'), 'utf8');

(async () => {
  for (const cenario of ['inicial', 'com-pedido']) {
    const { nav, pg } = await abrir({ viewport: { width: 390, height: 844 } });
    if (cenario === 'com-pedido') await montarPedido(pg);
    await pg.evaluate(axe);
    const res = await pg.evaluate(async () => {
      const r = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }
      });
      return r.violations.map(v => ({
        id: v.id, impacto: v.impact, n: v.nodes.length, desc: v.help,
        exemplo: (v.nodes[0] && v.nodes[0].html || '').slice(0, 90)
      }));
    });
    console.log(`\n=== ${cenario} — ${res.length} violações ===`);
    for (const v of res) console.log(`  [${v.impacto}] ${v.id} (${v.n}x) — ${v.desc}\n      ${v.exemplo}`);
    await nav.close();
  }
})();
