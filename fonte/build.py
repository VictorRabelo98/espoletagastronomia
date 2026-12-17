#!/usr/bin/env python3
"""
Gera previa-espoleta.html: uma versão de arquivo único do site.

Junta os módulos ES em IIFEs nomeadas, embute o catálogo e as imagens como
data URI e troca o localStorage por memória. Serve para abrir por duplo
clique (protocolo file://) sem servidor.

Uso: python3 build.py            -> previa-espoleta.html (teste)
      python3 build.py --veu      -> animação com véu
      python3 build.py --cena     -> imagens de produto encenadas
      python3 build.py --nova     -> fotos de cena novas (linha integral)
      python3 build.py --demo     -> espoleta-demonstracao.html (cliente)
"""
import base64
import json
import pathlib
import re
import sys

RAIZ = pathlib.Path(__file__).parent
ORDEM = ['distancia', 'ceps-base', 'cep', 'config', 'documento', 'pictogramas', 'pecas', 'marca', 'intro', 'tema',
         'cenario', 'interface', 'carrinho', 'cadastro', 'zoom', 'agenda', 'marca-pdf', 'analytics', 'consentimento', 'confirmacao',
         'catalogo', 'opcoes', 'comprovante', 'whatsapp', 'app']
SAIDA = RAIZ / 'previa-espoleta.html'
SAIDA_VEU = RAIZ / 'previa-espoleta-veu.html'
SAIDA_DEMO = RAIZ / 'espoleta-demonstracao.html'

# As imagens encenadas vivem num diretório paralelo, não substituem as
# originais: as duas versões precisam coexistir para a comparação.
#
# Elas também pedem um ajuste de CSS. As originais são peças soltas sobre
# nada, então a moldura usa `contain` com respiro — a peça inteira aparece e
# o fundo do retrato acompanha o tema. As encenadas JÁ SÃO a cena: com
# `contain` sobrariam tarjas do tema em volta e voltaria a ler como retrato
# colado no cartão, que é o defeito que a encenação existe para resolver.
# Então elas preenchem, e o canvas 2:1 foi construído com caixa de segurança
# para suportar o corte das duas molduras do site (1,39:1 e 2,36:1).
# Fotografias de ambiente, só no jogo --nova: a mesa montada atrás do herói e
# as bandejas atrás do rodapé. As duas vivem SOB o campo da marca, não sobre
# ele — por isso cada uma leva um véu da própria cor do campo. Sem o véu, a
# fotografia passa a mandar na página e a identidade vira moldura dela.
CSS_CENARIO = """
/* --- cenário fotográfico (build --nova) --- */
:root, [data-tema='light'] { --campo-rgb: 235 204 0; }
[data-tema='dark'] { --campo-rgb: 5 85 32; }

/* Cada `url()` vira um data URI inteiro no arquivo único, então a foto do
   herói é declarada UMA vez e consumida por quem precisar dela. */
:root { --cena-foto: url(../img/cenario/mesa-hero.webp); }

/* HERÓI: a configuração do arquivo de referência, restaurada na v43.
 *
 * Entre a v39 e a v42 esta faixa foi para 80% fixos, véu de 20% (foto a 80%),
 * rampa 26/64, com dither e dois anteparos — um atrás da chamada, outro
 * atrás da assinatura. Era outro herói: a fotografia mandava na página e a
 * identidade virava moldura dela, e os anteparos existiam porque sem eles o
 * texto não passava no contraste sobre a foto forte.
 *
 * Aqui a foto volta a ser FUNDO: véu de 72%, foto a 28%. Nessa força ela não
 * disputa com a marca, o texto passa sem anteparo nenhum e a rampa atravessa
 * uma faixa de tom curta demais para o banding aparecer — por isso o dither
 * também sai. As três coisas andam juntas; mexer em uma sozinha traz o
 * defeito que as outras duas resolviam.
 *
 * A altura é MEDIDA, não fixa: `--cena-fim` sai do cenario.js, que lê onde o
 * pé da persona cai dentro do herói. Dá 55,5% no celular e 66,7% no desktop
 * da mesma página — nenhum valor em CSS acerta os dois. O 60% aqui é só o
 * recuo até a primeira medição, e é também o sinal de que a variante --nova
 * está no arquivo: sem ele o cenario.js não liga. */
.topo { --cena-fim: 60%; }

/* Duas fotografias: a mesa montada atrás do herói e as bandejas atrás do
   rodapé, bem veladas.

   Rampa de duas paradas, 30% e 67%: o campo da marca cobre o primeiro terço
   da faixa, a foto aparece no miolo e o campo volta no fim. Com a foto a 28%
   não há degrau de tom grande o bastante para o olho pegar o canto da rampa,
   que é o problema que a curva smoothstep e o dither resolviam quando a foto
   estava a 80%.

   A altura vem de `--cena-fim`, medido no pé da persona (ver cenario.js). O
   esmaecimento do último terço cai então EM CIMA da linha dos pés, qualquer
   que seja a tela, e é isso que faz a faixa ler como chão em vez de como
   fotografia recortada.

   É ELEMENTO, não camada de background no herói: `background-size: cover`
   responde pela caixa inteira do elemento, então uma foto em cover não se
   deixa limitar a uma faixa — ela vazava abaixo do véu e aparecia crua. */
.topo__cena {
  display: block;
  position: absolute;
  inset: 0 0 auto 0;
  height: var(--cena-fim, 60%);
  z-index: 0;
  pointer-events: none;
  background-image:
    linear-gradient(180deg,
      rgb(var(--campo-rgb)) 0%,
      rgb(var(--campo-rgb) / 0) 30%,
      rgb(var(--campo-rgb) / 0) 67%,
      rgb(var(--campo-rgb)) 100%),
    linear-gradient(rgb(var(--campo-rgb) / 0.72), rgb(var(--campo-rgb) / 0.72)),
    var(--cena-foto);
  background-repeat: no-repeat;
  background-position: 50% 50%;
  background-size: 100% 100%, 100% 100%, cover;
}

/* Sem anteparo atrás da chamada nem halo atrás da assinatura.
   Os dois existiam para segurar o contraste contra a fotografia a 80%: a
   chamada caía em 2,18:1 e o lettering ciano encostava na folhagem no
   celular. Com a foto a 28% o fundo sob o texto é quase o campo da marca, a
   bateria de pixel passa limpa e um anteparo ali seria mancha sem causa. */

/* VÉU DO RODAPÉ: 85%, e não os 74% de antes.
 *
 * Os 74% vinham de uma medição que mentia. Enquanto o herói tinha os dois
 * anteparos de z-index negativo, a página inteira era rasterizada por outro
 * caminho e a fotografia do rodapé saía MAIS CLARA — a bateria de contraste
 * media esse rodapé claro e dava passe livre. Sem os anteparos (ver o herói
 * acima), a foto aparece como de fato é e os rótulos caem para 4,0–4,4:1,
 * abaixo dos 4,5 do AA.
 *
 * Não foi o herói que quebrou o rodapé: ele só parou de esconder que o
 * rodapé já estava fora da norma. 82% devolve 4,8:1 na clara e 4,6:1 na
 * 82% ainda deixava "CONTATOS" em 4,49:1 na versão verde do celular — um
 * centésimo abaixo da régua, que é reprovado igual. 85% fecha em 4,6:1 nos
 * quatro casos medidos, com a foto ainda legível atrás. */
.rodape {
  --rodape-foto: url(../img/cenario/bandejas-rodape.webp);
  background-image:
    url(../img/cenario/dither.png),
    linear-gradient(rgb(var(--campo-rgb) / 0.85), rgb(var(--campo-rgb) / 0.85)),
    var(--rodape-foto);
  background-repeat: repeat, no-repeat, no-repeat;
  background-position: 0 0, 50% 50%, 50% 50%;
  background-size: auto, cover, cover;
  background-blend-mode: overlay, normal, normal;
  background-color: var(--campo);
}

/* Corte de RETRATO em tela estreita.
   No celular o rodapé mede 390x490 e a foto é 1,79:1: com `cover` o
   navegador escala pela altura e amplia 2,2 vezes — aparece um pedaço de
   prato sem contexto, mole de tanto esticar. Não é problema de CSS e nenhum
   `background-position` conserta: a composição horizontal não cabe num
   quadro vertical. O corte é feito na imagem, em pé. */
@media (max-width: 37.5rem) {
  .rodape { --rodape-foto: url(../img/cenario/bandejas-rodape-retrato.webp); }
}
"""

CSS_CENA = """
/* --- imagens encenadas (build --cena) --- */
.item__foto { object-fit: cover; padding: 0; background: transparent; }
/* O retrato do painel passa de 4:3 para 2:1 — a razão do canvas da cena.
   Mantido em 4:3 com `cover`, cortaria 33% da largura e comeria a peça;
   com `contain`, sobrariam tarjas do tema. Na razão certa, preenche. */
.item__foto--grande {
  aspect-ratio: 2 / 1;
  padding: 0;
  background: transparent;
  border-color: transparent;
}
"""


def identificador(nome):
    """Nome de módulo virando nome de variável JS.

    `ceps-base.js` gerava `const M_ceps-base`, que não é identificador
    válido: o bundle inteiro deixava de ser analisado e a página abria em
    branco, sem nenhum erro apontando para o hífen. Trocar o que não é
    letra, número ou sublinhado custa duas linhas e fecha a armadilha para
    todo nome de arquivo daqui em diante.
    """
    return 'M_' + re.sub(r'\W', '_', nome)


def empacotar(nome):
    src = (RAIZ / 'assets/js' / f'{nome}.js').read_text(encoding='utf-8')
    prefixo = []

    def trocar_import(m):
        corpo, alvo = m.group(1), m.group(2)
        mod = identificador(pathlib.Path(alvo).stem)
        if corpo.strip().startswith('*'):
            prefixo.append(f"const {corpo.split(' as ')[1].strip()} = {mod};")
        else:
            prefixo.append(f"const {{ {corpo.strip().strip('{}').strip()} }} = {mod};")
        return ''

    src = re.sub(r"import\s+(.+?)\s+from\s+'(\./[^']+)';", trocar_import, src, flags=re.S)
    exportados = re.findall(r'export\s+(?:async\s+)?(?:function|const|let)\s+(\w+)', src)
    src = re.sub(r'^export\s+', '', src, flags=re.M)
    corpo = '\n'.join(prefixo) + '\n' + src
    return (f"const {identificador(nome)} = (function () {{\n{corpo}\n"
            f"return {{ {', '.join(exportados)} }};\n}})();\n")


TIPOS = {'.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp'}


def data_uri(caminho):
    p = RAIZ / caminho
    return (f'data:{TIPOS[p.suffix]};base64,'
            + base64.b64encode(p.read_bytes()).decode())


def main():
    demo = '--demo' in sys.argv
    # Variante da animação de confirmação: com véu, ela escurece o catálogo e
    # passa em primeiro plano; sem véu, só atravessa a tela. São as duas
    # versões a comparar, e o flag é o que evita manter dois códigos.
    veu = '--veu' in sys.argv
    # Jogo de imagens: as originais (peças soltas) ou as encenadas (a mesma
    # peça, sobre uma superfície construída, com sombra de contato).
    cena = '--cena' in sys.argv
    # Fotos de cena novas. Usam o MESMO tratamento de moldura do --cena (2:1,
    # preenchendo), então os dois flags são mutuamente exclusivos.
    nova = '--nova' in sys.argv
    if cena and nova:
        raise SystemExit('--cena e --nova são jogos de imagem diferentes')
    bundle = '\n'.join(empacotar(n) for n in ORDEM)

    if demo:
        bundle = bundle.replace('const MODO_DEMO = false;', 'const MODO_DEMO = true;')
    if veu:
        antes = bundle
        bundle = bundle.replace('const COM_VEU = false;', 'const COM_VEU = true;')
        assert bundle != antes, 'flag COM_VEU não encontrada no bundle'

    # ARMAZÉM: o armazenamento real quando ele existe, memória quando não.
    #
    # O preview de arquivo único nasceu para ser aberto por duplo clique, e
    # em `file://` o navegador trata cada arquivo como origem opaca e recusa
    # o localStorage — daí a memória, para o site não quebrar ali.
    #
    # Só que a troca era INCONDICIONAL, e isso custava caro: servido por
    # http(s), que é como o site roda de verdade, o preview continuava sem
    # guardar nada. Nem o carrinho sobrevivia a um F5, nem o formulário
    # voltava preenchido — exatamente as duas coisas que o preview existe
    # para demonstrar, e que pareciam defeito do site quando eram defeito do
    # preview. O teste de escrita decide em tempo de execução.
    bundle = bundle.replace('localStorage.', 'ARMAZEM.')
    bundle = ("const ARMAZEM = (function () {\n"
              "  try {\n"
              "    const k = '__espoleta_sonda__';\n"
              "    localStorage.setItem(k, '1');\n"
              "    localStorage.removeItem(k);\n"
              "    return localStorage;\n"
              "  } catch { /* file://, aba anônima, storage desligado */ }\n"
              "  const m = new Map();\n"
              "  return {\n"
              "    getItem: (k) => (m.has(k) ? m.get(k) : null),\n"
              "    setItem: (k, v) => m.set(k, String(v)),\n"
              "    removeItem: (k) => m.delete(k)\n"
              "  };\n"
              "})();\n\n") + bundle

    catalogo = json.loads((RAIZ / 'dados/catalogo.json').read_text(encoding='utf-8'))
    # Itens sem foto usam o pictograma da categoria, desenhado pelo JS;
    # só precisam virar data URI os que tiverem foto cadastrada.
    pasta = 'img/produtos-cena/' if cena else ('img/produtos-nova/' if nova else None)

    # TABELA DE FOTOS, e não o data URI escrito em cada campo.
    #
    # A primeira foto da galeria é, por construção, a mesma de `imagem`, e
    # mais de um item pode dividir o mesmo arquivo. Escrito direto no campo,
    # cada repetição vira outro bloco de base64: só a duplicação da capa
    # engordava o arquivo único em ~280 KB.
    #
    # Então o campo guarda um ÍNDICE e a tabela guarda a string uma vez. A
    # troca de volta acontece no cabeçalho do bundle, antes de qualquer
    # código do site rodar — nenhum módulo precisa saber que isto existe.
    fotos = []
    indice = {}

    def embutir(cam):
        if pasta:
            alt = cam.replace('img/produtos/', pasta)
            if not (RAIZ / alt).exists():
                raise SystemExit(f'sem versão em {pasta} de {cam}')
            cam = alt
        if cam not in indice:
            indice[cam] = len(fotos)
            fotos.append(data_uri(cam))
        return indice[cam]

    for item in catalogo['itens']:
        if item.get('imagem'):
            item['imagem'] = embutir(item['imagem'])
        # A galeria é o carrossel do cartão: mesma troca de jogo e mesma
        # conversão. Sem este laço, a primeira foto vinha embutida e as
        # outras apontavam para o disco — num arquivo único, quadro em
        # branco a partir da segunda.
        for foto in item.get('galeria') or []:
            if foto.get('imagem'):
                foto['imagem'] = embutir(foto['imagem'])

    bundle = re.sub(
        r"async function carregar\(url = 'dados/catalogo\.json'\) \{.*?\n\}",
        "async function carregar() {\n  dados = CATALOGO_EMBUTIDO;\n  return dados;\n}",
        bundle, flags=re.S)
    cabecalho = (
        f"const FOTOS_EMBUTIDAS = {json.dumps(fotos)};\n"
        f"const CATALOGO_EMBUTIDO = {json.dumps(catalogo, ensure_ascii=False)};\n"
        "for (const it of CATALOGO_EMBUTIDO.itens) {\n"
        "  if (typeof it.imagem === 'number') it.imagem = FOTOS_EMBUTIDAS[it.imagem];\n"
        "  for (const g of it.galeria || []) {\n"
        "    if (typeof g.imagem === 'number') g.imagem = FOTOS_EMBUTIDAS[g.imagem];\n"
        "  }\n"
        "}\n\n")

    css = (RAIZ / 'assets/css/estilo.css').read_text(encoding='utf-8')
    if cena or nova:
        css += CSS_CENA
    if nova:
        css += CSS_CENARIO
    # url(../img/...) do CSS também vira data URI, senão a versão de arquivo
    # único perde a trama de produtos. Depois dos blocos acrescentados, não
    # antes: o cenário entra por aqui e os url() dele precisam da mesma
    # conversão — anexado depois, ia para o arquivo apontando para o disco.
    css = re.sub(r'url\(\.\./(img/[^)]+)\)',
                 lambda m: f'url({data_uri("assets/" + m.group(1))})', css)
    html = (RAIZ / 'index.html').read_text(encoding='utf-8')
    html = re.sub(r'<link rel="stylesheet" href="assets/css/estilo\.css">',
                  f'<style>\n{css}\n</style>', html)
    # jsPDF embutido: na prévia de arquivo único não há de onde buscar um
    # arquivo irmão, então ou ele entra aqui ou o comprovante não existe.
    jspdf = (RAIZ / 'assets/js/jspdf.umd.min.js').read_text(encoding='utf-8')
    html = html.replace('<script src="assets/js/jspdf.umd.min.js" defer></script>',
                        f'<script>\n{jspdf}\n</script>')
    html = html.replace('<script type="module" src="assets/js/app.js"></script>',
                        f'<script>\n{cabecalho}{bundle}\n</script>')
    # Ativos da marca e ícones. Sem aspas na busca de propósito: desde que o
    # conjunto virou um SVG montado em marca.js, os caminhos do trigo e da
    # logomarca aparecem dentro do bundle JS, em aspas simples — e não só no
    # HTML, em aspas duplas.
    for rel in ('assets/img/favicon-32.png', 'assets/img/favicon-180.png',
                'assets/img/favicon-512.png',
                'assets/img/marca/trigo.webp',
                # a persona é montada por peças; o bitmap inteiro só serve
                # de fonte para ferramentas-rig.py e não vai para a página
                'assets/img/marca/corpo/sombra.webp',
                # riscos de fumaça da intro, recortados do desenho da persona
                'assets/img/marca/fumaca/risco-1.webp',
                'assets/img/marca/fumaca/risco-2.webp',
                'assets/img/marca/fumaca/risco-3.webp',
                'assets/img/marca/fumaca/risco-4.webp'):
        html = html.replace(rel, data_uri(rel))
    # As peças da persona articulada só entram na variante que as usa: fora
    # dela são ~380 KB de base64 que ninguém desenha. Os caminhos continuam
    # no bundle (a tabela gerada é a mesma), mas apontam para arquivos que a
    # página nunca pede.
    # A persona é sempre articulada desde a v31, então são as QUATRO peças
    # que entram — e `corpo.webp`, a peça única da variante antiga, fica de
    # fora: embuti-la seriam 60 KB de base64 que ninguém desenha. Ela
    # continua no projeto porque voltar atrás é trocar um booleano.
    for nome in ('quadril', 'perna-tras', 'perna-frente', 'tronco'):
        rel = f'assets/img/marca/corpo/{nome}.webp'
        html = html.replace(rel, data_uri(rel))
    # o srcset referencia os mesmos caminhos com descritor de largura
    html = re.sub(r'srcset="[^"]*"', '', html)
    html = html.replace(
        '<title>Espoleta Gastronomia — salgados e tortas</title>',
        '<title>Espoleta Gastronomia — demonstração</title>' if demo
        else '<title>Espoleta Gastronomia — prévia de teste</title>')

    saida = SAIDA_DEMO if demo else (SAIDA_VEU if veu else SAIDA)
    if cena and not demo:
        saida = saida.with_name(saida.stem + '-cena.html')
    if nova and not demo:
        saida = saida.with_name(saida.stem + '-nova.html')
    saida.write_text(html, encoding='utf-8')
    sobrou = re.search(r'(src|href)="assets/', html) or re.search(r'url\(\.\./', html)
    rot = ' [modo demonstração]' if demo else (' [animação com véu]' if veu else '')
    if cena:
        rot += ' [imagens encenadas]'
    if nova:
        rot += ' [fotos de cena novas]'
    print(f'gerado {saida.name} — {len(html) // 1024} KB' + rot)
    print('referência externa local restante:', bool(sobrou))


if __name__ == '__main__':
    main()
