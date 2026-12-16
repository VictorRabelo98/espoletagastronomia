#!/usr/bin/env python3
"""
Reconstrói os módulos de origem a partir do bundle publicado.

Desfaz exatamente o que `empacotar()` do build.py faz:
  import {a,b} from './x.js'  ->  const { a, b } = M_x;   (prefixo)
  export function f           ->  function f              (+ nome no return)
  tudo                        ->  dentro de uma IIFE nomeada

A inversão só vale se o resultado reconstruir o bundle byte a byte. É o que
o build-site.py roda no fim; sem essa igualdade, a reconstrução não presta.
"""
import pathlib
import re
import sys

BUNDLE = pathlib.Path('/home/claude/espoleta.grastronomia.site/assets/js/espoleta.js')
SAIDA = pathlib.Path('/home/claude/fonte/assets/js')

# identificador() do build.py: 'ceps-base' -> 'M_ceps_base'
def para_arquivo(ident):
    return ident[2:].replace('_', '-') if ident.startswith('M_') else ident

# Alguns nomes têm hífen no arquivo e sublinhado no identificador; os que não
# têm hífen ficam iguais. A lista de arquivos reais resolve a ambiguidade.
NOMES = ['distancia', 'ceps-base', 'cep', 'config', 'documento', 'pictogramas',
         'pecas', 'marca', 'intro', 'tema', 'cenario', 'interface', 'carrinho',
         'cadastro', 'zoom', 'agenda', 'marca-pdf', 'analytics', 'confirmacao',
         'catalogo', 'opcoes', 'comprovante', 'whatsapp', 'app']
POR_IDENT = {'M_' + re.sub(r'\W', '_', n): n for n in NOMES}

def reempacotar(ident, importes, src_sem_imports, exportados):
    """Replica empacotar() do build.py a partir das partes separadas."""
    fonte = '\n'.join(importes) + ('\n' if importes else '') + src_sem_imports
    prefixo = []

    def trocar(m):
        corpo_i, alvo = m.group(1), m.group(2)
        mod = 'M_' + re.sub(r'\W', '_', pathlib.Path(alvo).stem)
        if corpo_i.strip().startswith('*'):
            prefixo.append(f"const {corpo_i.split(' as ')[1].strip()} = {mod};")
        else:
            prefixo.append(f"const {{ {corpo_i.strip().strip('{}').strip()} }} = {mod};")
        return ''

    f = re.sub(r"import\s+(.+?)\s+from\s+'(\./[^']+)';", trocar, fonte, flags=re.S)
    f = re.sub(r'^export\s+', '', f, flags=re.M)
    corpo_f = '\n'.join(prefixo) + '\n' + f
    return (f"const {ident} = (function () {{\n{corpo_f}\n"
            f"return {{ {', '.join(exportados)} }};\n}})();\n")


texto = BUNDLE.read_text(encoding='utf-8')
limites = [(m.start(), m.group(1)) for m in
           re.finditer(r'^const (M_\w+) = \(function \(\) \{$', texto, re.M)]
limites.append((len(texto), None))

SAIDA.mkdir(parents=True, exist_ok=True)
feitos = []
for i, (ini, ident) in enumerate(limites[:-1]):
    bloco = texto[ini:limites[i + 1][0]]
    linhas = bloco.split('\n')
    assert linhas[0].startswith('const ' + ident), linhas[0]
    corpo = linhas[1:]

    # rodapé: "return { a, b };" seguido de "})();"
    while corpo and not corpo[-1].strip():
        corpo.pop()
    assert corpo[-1].strip() == '})();', corpo[-1]
    corpo.pop()
    m_ret = re.match(r'^return \{ ?(.*?) ?\};$', corpo[-1].strip())
    assert m_ret is not None, corpo[-1]
    exportados = [x.strip() for x in m_ret.group(1).split(',') if x.strip()]
    corpo.pop()

    # Cabeçalho: os const vindos dos imports. Podem ocupar VÁRIAS linhas —
    # uma lista longa de nomes quebra em linha no fonte e o empacotador
    # preserva a quebra. Por isso o casamento é feito no texto corrido, e
    # não linha a linha, que foi o erro da primeira tentativa.
    resto = '\n'.join(corpo)
    importes = []
    while True:
        m1 = re.match(r'^const \{(.+?)\} = (M_\w+);\n', resto, re.S)
        m2 = re.match(r'^const (\w+) = (M_\w+);\n', resto)
        if m1:
            nomes = ' '.join(m1.group(1).split())
            importes.append(f"import {{ {nomes} }} from './{POR_IDENT[m1.group(2)]}.js';")
            resto = resto[m1.end():]
        elif m2:
            importes.append(f"import * as {m2.group(1)} from './{POR_IDENT[m2.group(2)]}.js';")
            resto = resto[m2.end():]
        else:
            break
    # Tira a quebra que o empacotador acrescenta. Cada import apagado deixa
    # a sua para trás, então alguns módulos ficam com uma linha em branco a
    # mais que o original — diferença cosmética, dentro da IIFE, sem efeito.
    if resto.startswith('\n'):
        resto = resto[1:]
    corpo = resto.split('\n')

    src = '\n'.join(corpo)
    # devolve o `export` a quem está na lista do return
    for nome in exportados:
        src = re.sub(rf'^(\s*)((?:async )?(?:function|const|let) {re.escape(nome)}\b)',
                     r'\1export \2', src, count=1, flags=re.M)
    final = ('\n'.join(importes) + '\n' + src) if importes else src
    arq = SAIDA / f'{POR_IDENT[ident]}.js'
    arq.write_text(final, encoding='utf-8')
    feitos.append((POR_IDENT[ident], len(exportados), len(importes)))

for n, e, i in feitos:
    print(f'  {n:14} {e:2} exports, {i} imports')
print(f'{len(feitos)} módulos reconstruídos')
