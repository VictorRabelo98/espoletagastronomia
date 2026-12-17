# Testes

Bateria de auditoria. Todos rodam contra o artefato publicado, servido numa
origem https falsa sem abrir porta — nada sai para a internet, e as
requisições externas são capturadas em vez de cumpridas.

```bash
cd fonte/testes && npm install axe-core playwright
node a1-injecao.cjs        # XSS em 6 superfícies
node a1c-isolar.cjs        # qual campo do catálogo é porta de injeção
node a2-hierarquia.cjs     # títulos, tabulação, foco, empilhamento
node a3-enquadramento.cjs  # iframe, CSP, rel dos links
node a4-storage.cjs        # localStorage envenenado e quota estourada
node d4-frameguard.cjs     # a proteção contra enquadramento
node t3-robustez.cjs       # duplo clique, mínimos, data, catálogo fora do ar
node t4-a11y.cjs           # axe-core, WCAG 2.1 AA
node t6-consentimento.cjs  # a tarja governa mesmo o gtag
node d2-geometria.cjs      # compara layout entre duas versões
```

`harness.cjs` tem o `BASE`, que aponta para a pasta a testar.

## Duas lições que custaram caro

**Teste que passa é suspeito até prova em contrário.** O XSS pelo catálogo
passou despercebido numa primeira rodada porque o teste envenenou um item
que não estava visível naquela linha: o painel abriu no produto errado e o
resultado foi "limpo". Envenenando todos os itens, executou. O mesmo com o
iframe: `contentDocument` devolve `null` em cross-origin mesmo quando o
quadro carregou, e o primeiro teste concluiu "bloqueado" quando o site
carregava normalmente.

**Animação falsifica comparação de layout.** O diff de pixels acusava
mudança onde não havia, porque a fumaça é feita pela Web Animations API e
não para com `animation: none`. O sinal foi a região da diferença mudar de
lugar entre corridas. `d2-geometria.cjs` espera as animações acabarem antes
de medir, e aí o resultado se repete.
