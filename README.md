# Espoleta Gastronomia — catálogo

Site estático do catálogo da Espoleta Gastronomia. Pedido montado no
navegador e enviado por WhatsApp; não há servidor, banco nem build.

## Estrutura

```
index.html                 página (marcação estática + âncoras do JS)
assets/css/estilo.css      folha de estilo única
assets/js/espoleta.js      bundle da aplicação
assets/img/                marca, cenário e fotos de produto
dados/catalogo.json        itens, preços, categorias e galerias
.nojekyll                  desliga o Jekyll no GitHub Pages
```

## Como publicar

Qualquer hospedagem de arquivos estáticos serve. O conteúdo desta pasta vai
na **raiz** do que for servido — `index.html` no topo, não dentro de
subpasta.

- **GitHub Pages**: commit na branch `main`, Settings → Pages → Source
  "Deploy from a branch", branch `main`, pasta `/ (root)`.
- **Cloudflare Pages / Netlify**: arrastar a pasta na tela de upload.

## Dependências externas

Duas, ambas por CDN e ambas opcionais no sentido de que a página carrega sem
elas:

- **Google Fonts** (Montserrat) — sem acesso, cai na fonte do sistema.
- **jsPDF** — usado só para gerar o comprovante em PDF. Sem acesso, o resto
  do site funciona e só o botão de comprovante falha.

## Requisitos de execução

Precisa ser servido por **http(s)**. Aberto por duplo clique (`file://`) o
navegador recusa o `fetch` do catálogo e bloqueia o `localStorage`, então a
página sobe vazia e sem carrinho. Para abrir localmente:

```bash
python3 -m http.server 8000
# depois: http://localhost:8000
```

## Dados do negócio

Preços, itens, categorias e mínimos ficam em `dados/catalogo.json` — dá para
editar esse arquivo sozinho, sem mexer no código. Telefone, endereço de
retirada, faixas de entrega e horários estão no bundle, gerados a partir de
`assets/js/config.js` do projeto de origem.
