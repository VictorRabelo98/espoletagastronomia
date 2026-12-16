#!/usr/bin/env python3
"""
Gera a pasta `site/`: a versão publicável do catálogo, com CSS, JavaScript,
dados e imagens em arquivos separados.

Por que existe, ao lado do build.py
-----------------------------------
O build.py produz um arquivo único com tudo embutido em data URI. Isso serve
para abrir por duplo clique, em `file://`, onde o navegador recusa `fetch` e
`localStorage`. É um formato de PRÉVIA.

Para hospedar, arquivo único é o pior formato possível:

  - 2,9 MB numa requisição só, porque base64 engorda o binário em ~33%;
  - nada é cacheado em separado, então toda visita rebaixa tudo de novo;
  - a primeira pintura espera o download inteiro, inclusive as fotos de
    produto que estão a três telas de distância;
  - e, na prática que motivou este script, 2,9 MB num campo de upload é
    justamente o que falha em celular.

Servido por http(s) nada disso é necessário: o navegador busca cada arquivo
quando precisa, guarda em cache, e as fotos entram sob demanda.

O que muda em relação ao arquivo único
--------------------------------------
  - o CSS vira `assets/css/estilo.css`, com os `url(../img/...)` intactos;
  - o bundle JS vira `assets/js/espoleta.js`, carregado com `defer`;
  - `carregar()` NÃO é substituído: o catálogo volta a ser buscado por fetch,
    que funciona em http(s) e deixa o JSON ser cacheado à parte;
  - `localStorage` NÃO é trocado por memória: em http(s) ele existe, e é dele
    que dependem o carrinho e o cadastro salvos;
  - as fotos são copiadas como arquivos, não como base64.

Uso: python3 build-site.py            -> site/
     python3 build-site.py --saida X  -> X/
"""
import hashlib
import json
from datetime import date
from datetime import date
import pathlib
import re
import shutil
import sys

from build import CSS_CENA, CSS_CENARIO, ORDEM, RAIZ, empacotar

PASTA_FOTOS = 'img/produtos-nova/'

# Endereço público. Entra no sitemap e no canonical; se o domínio próprio
# sair, muda aqui e no <head> do index.html.
SITE = 'https://espoletagastronomia.com.br/'


def caminho_saida():
    if '--saida' in sys.argv:
        return pathlib.Path(sys.argv[sys.argv.index('--saida') + 1])
    return RAIZ / 'site'


def montar_js():
    """O mesmo empacotamento do arquivo único, sem as próteses do file://."""
    bundle = '\n'.join(empacotar(n) for n in ORDEM)
    antes = bundle
    bundle = bundle.replace('const COM_VEU = false;', 'const COM_VEU = true;')
    assert bundle != antes, 'flag COM_VEU não encontrada no bundle'
    # A sonda de armazenamento do build.py não entra aqui de propósito. Ela
    # existe para sobreviver ao `file://`; servido por http(s) o localStorage
    # é real, e qualquer camada no meio só esconderia um defeito verdadeiro.
    assert 'ARMAZEM' not in bundle, 'bundle do site não deve ter a prótese de armazenamento'
    return bundle


def montar_css():
    css = (RAIZ / 'assets/css/estilo.css').read_text(encoding='utf-8')
    # Mesma ordem do build.py: cena primeiro, cenário depois. O cenário
    # acrescenta url() que precisam continuar relativos — e continuam,
    # porque aqui nada vira data URI.
    css += CSS_CENA
    css += CSS_CENARIO
    return css


def montar_catalogo():
    """Troca o jogo de fotos para o encenado, como faz o build --nova."""
    dados = json.loads((RAIZ / 'dados/catalogo.json').read_text(encoding='utf-8'))

    def trocar(cam):
        alt = cam.replace('img/produtos/', PASTA_FOTOS)
        if not (RAIZ / alt).exists():
            raise SystemExit(f'sem versão em {PASTA_FOTOS} de {cam}')
        return alt

    for item in dados['itens']:
        if item.get('imagem'):
            item['imagem'] = trocar(item['imagem'])
        for foto in item.get('galeria') or []:
            if foto.get('imagem'):
                foto['imagem'] = trocar(foto['imagem'])
    return dados


def montar_html():
    html = (RAIZ / 'index.html').read_text(encoding='utf-8')
    # O módulo ES vira script clássico: o bundle já resolveu os imports em
    # IIFEs nomeadas, então `type="module"` só acrescentaria regras de CORS
    # sem nenhum ganho. `defer` mantém a ordem com o jsPDF do <head> e deixa
    # o parser terminar o documento antes de executar.
    alvo = '<script type="module" src="assets/js/app.js"></script>'
    assert alvo in html, 'âncora do script não encontrada no index.html'
    html = html.replace(alvo, '<script src="assets/js/espoleta.js" defer></script>')
    return html


def imagens_citadas(html, css, js, catalogo):
    """Só o que é realmente pedido. Copiar a árvore inteira levaria junto
    `produtos-cena`, `produtos-fonte` e `produtos-reserva` — 900 KB que
    nenhuma linha deste site referencia."""
    # Tudo normalizado para a forma `img/...`, relativa a `assets/`. O HTML e
    # o JS escrevem o caminho com o prefixo `assets/`, o CSS escreve `../`, e
    # o catálogo escreve com `assets/` — três grafias do mesmo arquivo.
    def crua(cam):
        return cam[len('assets/'):] if cam.startswith('assets/') else cam

    alvos = set()
    for texto in (html, js):
        alvos.update(re.findall(r'assets/(img/[A-Za-z0-9/_.-]+\.(?:webp|png|svg|jpg))', texto))
    alvos.update(re.findall(r'url\(\.\./(img/[^)]+)\)', css))
    for item in catalogo['itens']:
        if item.get('imagem'):
            alvos.add(crua(item['imagem']))
        for foto in item.get('galeria') or []:
            if foto.get('imagem'):
                alvos.add(crua(foto['imagem']))
    return sorted(alvos)


def main():
    saida = caminho_saida()
    if saida.exists():
        shutil.rmtree(saida)
    (saida / 'assets/css').mkdir(parents=True)
    (saida / 'assets/js').mkdir(parents=True)
    (saida / 'dados').mkdir(parents=True)

    html, css, js = montar_html(), montar_css(), montar_js()
    catalogo = montar_catalogo()

    # Impressão digital no endereço de cada arquivo.
    #
    # Sem isto, uma correção publicada hoje só chega a quem já visitou o
    # site quando o cache do navegador expirar — e, pior, a pessoa não tem
    # como saber que está vendo a versão velha. Foi exatamente assim que uma
    # troca de logotipo "não funcionou": tinha funcionado, o navegador é que
    # servia o bundle anterior.
    def digital(dado):
        if isinstance(dado, str):
            dado = dado.encode('utf-8')
        return hashlib.sha1(dado).hexdigest()[:8]

    catalogo_txt = json.dumps(catalogo, ensure_ascii=False, indent=2)
    v_json = digital(catalogo_txt)
    # A URL do catálogo vive dentro do bundle, então é carimbada antes de o
    # bundle ser medido — caso contrário o hash do JS mudaria depois.
    js = js.replace("'dados/catalogo.json'", f"'dados/catalogo.json?v={v_json}'")

    v_css, v_js = digital(css), digital(js)
    jspdf_bytes = (RAIZ / 'assets/js/jspdf.umd.min.js').read_bytes()
    v_pdf = digital(jspdf_bytes)

    html = html.replace('href="assets/css/estilo.css"',
                        f'href="assets/css/estilo.css?v={v_css}"')
    html = html.replace('src="assets/js/espoleta.js"',
                        f'src="assets/js/espoleta.js?v={v_js}"')
    html = html.replace('src="assets/js/jspdf.umd.min.js"',
                        f'src="assets/js/jspdf.umd.min.js?v={v_pdf}"')

    (saida / 'index.html').write_text(html, encoding='utf-8')
    (saida / 'assets/css/estilo.css').write_text(css, encoding='utf-8')
    (saida / 'assets/js/espoleta.js').write_text(js, encoding='utf-8')
    (saida / 'assets/js/jspdf.umd.min.js').write_bytes(jspdf_bytes)
    (saida / 'dados/catalogo.json').write_text(catalogo_txt, encoding='utf-8')
    # Sem isto o GitHub Pages passa a pasta pelo Jekyll, que ignora arquivos
    # e diretórios começados por `_`. Hoje não há nenhum; o arquivo é seguro
    # contra o dia em que houver.
    (saida / '.nojekyll').write_text('', encoding='utf-8')

    # CNAME: é por este arquivo que o GitHub Pages sabe atender pelo domínio
    # próprio. Ele é gerado aqui porque, se um deploy publicar a pasta sem
    # ele, o Pages volta para o endereço github.io e o domínio cai — falha
    # silenciosa, sem erro em lugar nenhum.
    (saida / 'CNAME').write_text(
        SITE.replace('https://', '').rstrip('/') + '\n', encoding='utf-8')

    # CNAME: é por este arquivo que o GitHub Pages sabe atender pelo domínio
    # próprio. Gerado aqui porque, se um deploy publicar a pasta sem ele, o
    # Pages volta para o endereço github.io e o domínio cai sem erro nenhum.
    (saida / 'CNAME').write_text(
        SITE.replace('https://', '').rstrip('/') + '\n', encoding='utf-8')

    # robots.txt e sitemap.xml. Uma página só não precisa de sitemap para ser
    # encontrada, mas ele é o que permite pedir a indexação no Search Console
    # e ver a data da última visita do robô.
    (saida / 'robots.txt').write_text(
        'User-agent: *\n'
        'Allow: /\n'
        # A pasta fonte/ vive no repositório para o projeto não se perder de
        # novo, e o Pages serve tudo que está lá. Sem este bloqueio o Google
        # indexaria /fonte/ como uma segunda cópia do site — conteúdo
        # duplicado competindo com a página de verdade.
        'Disallow: /fonte/\n\n'
        f'Sitemap: {SITE}sitemap.xml\n', encoding='utf-8')
    (saida / 'sitemap.xml').write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        '  <url>\n'
        f'    <loc>{SITE}</loc>\n'
        f'    <lastmod>{date.today().isoformat()}</lastmod>\n'
        '    <changefreq>weekly</changefreq>\n'
        '  </url>\n'
        '</urlset>\n', encoding='utf-8')

    faltando = []
    for rel in imagens_citadas(html, css, js, catalogo):
        origem = RAIZ / 'assets' / rel
        if not origem.exists():
            faltando.append(rel)
            continue
        destino = saida / 'assets' / rel
        destino.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(origem, destino)

    arquivos = [p for p in saida.rglob('*') if p.is_file()]
    total = sum(p.stat().st_size for p in arquivos)
    print(f'gerado {saida}/ — {len(arquivos)} arquivos, {total / 1024 / 1024:.2f} MB')
    print(f'  index.html      {(saida / "index.html").stat().st_size / 1024:6.1f} KB')
    print(f'  estilo.css      {(saida / "assets/css/estilo.css").stat().st_size / 1024:6.1f} KB')
    print(f'  espoleta.js     {(saida / "assets/js/espoleta.js").stat().st_size / 1024:6.1f} KB')
    print(f'  catalogo.json   {(saida / "dados/catalogo.json").stat().st_size / 1024:6.1f} KB')
    if faltando:
        print('AUSENTES:', *faltando, sep='\n  ')
        raise SystemExit(1)


if __name__ == '__main__':
    main()
