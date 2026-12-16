/**
 * Foto ampliada. Abre ao tocar na imagem do produto, no cartão ou no painel
 * de opções.
 *
 * ── Carrossel aqui dentro ───────────────────────────────────────────────
 * O zoom recebe TODAS as fotos do produto, não só a que foi tocada, e abre
 * no quadro certo. Quem ampliou a peça aberta para ver o recheio quer ver a
 * fechada logo em seguida; sem isto o caminho era fechar o zoom, rolar o
 * carrossel do cartão e ampliar de novo — três gestos para repetir um que a
 * pessoa já tinha feito.
 *
 * A mecânica é a mesma do carrossel do cartão: rolagem nativa com
 * `scroll-snap`, e o JS só acende o ponto, move na seta e acerta o título.
 * Deliberadamente o mesmo comportamento nos dois lugares — o gesto que
 * funciona lá embaixo precisa funcionar aqui.
 *
 * ── Teto de resolução ───────────────────────────────────────────────────
 * A foto NÃO é esticada além da largura do próprio arquivo: `--zoom-larg`
 * sai de `naturalWidth`, lido depois que ele carrega. Esticar um arquivo de
 * 760px para ocupar uma tela de 1280 daria mancha borrada e sensação de
 * defeito — o salto útil já existe sem isso, porque no cartão a foto aparece
 * com 80px e aqui com 760.
 *
 * O teto é POR IMAGEM, e não do painel: num carrossel os quadros podem vir
 * de arquivos de larguras diferentes, e um teto único usaria a medida do
 * primeiro para todos.
 *
 * ── Fechar ──────────────────────────────────────────────────────────────
 * Fecha por Esc, pelo botão, pelo véu e por QUALQUER toque no painel que não
 * seja um controle — inclusive na área vazia ao lado da foto, que é onde a
 * mão cai quando a pessoa quer voltar. Tocar na própria foto também fecha:
 * é o gesto que todo mundo tenta primeiro, e por isso ela tem `zoom-out` no
 * cursor.
 */

let el = null;
let origem = null;   // quem abriu, para devolver o foco ao fechar
let fotos = [];      // [{ imagem, legenda }]
let titulo = '';

export function inicializar(refs) {
  el = refs;

  el.fechar.addEventListener('click', fechar);
  el.fundo.addEventListener('click', fechar);

  /**
   * Clique no painel fecha, menos nos controles.
   *
   * O véu já fechava, mas o PAINEL fica por cima dele e ocupa a tela toda:
   * tudo o que não era exatamente a imagem — a faixa ao lado dela, o espaço
   * acima, a área do título — era clique que não respondia. Quem queria sair
   * tocava ao lado da foto e nada acontecia.
   *
   * A exceção são as setas e o botão de fechar, que têm ação própria. Os
   * pontos não entram na lista: são `pointer-events: none`, então o clique
   * atravessa e fecha, que é o que se espera de um enfeite.
   */
  el.painel.addEventListener('click', (e) => {
    if (e.target.closest('.zoom__seta') || e.target.closest('.botao-fechar')) return;
    fechar();
  });

  if (el.esq) el.esq.addEventListener('click', () => andar(-1));
  if (el.dir) el.dir.addEventListener('click', () => andar(1));

  el.trilho.addEventListener('scroll', () => {
    if (el.trilho.__pendente) return;
    el.trilho.__pendente = true;
    requestAnimationFrame(() => { el.trilho.__pendente = false; sincronizar(); });
  });

  document.addEventListener('keydown', (e) => {
    if (el.painel.hidden) return;
    if (e.key === 'Escape') { fechar(); return; }
    // Setas do teclado percorrem as fotos. A pessoa com teclado não tem o
    // gesto de arrasto, e caçar a seta na tela com Tab é caminho longo.
    if (e.key === 'ArrowLeft') { e.preventDefault(); andar(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); andar(1); }
  });
}

function indiceAtual() {
  const largura = el.trilho.clientWidth || 1;
  return Math.max(0, Math.min(fotos.length - 1,
    Math.round(el.trilho.scrollLeft / largura)));
}

function andar(passo) {
  if (fotos.length < 2) return;
  const destino = Math.max(0, Math.min(fotos.length - 1, indiceAtual() + passo));
  el.trilho.scrollTo({ left: destino * el.trilho.clientWidth, behavior: suave() });
}

function suave() {
  return window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'auto' : 'smooth';
}

/** Acende o ponto, acerta o título e liga/desliga as setas das pontas. */
function sincronizar() {
  const i = indiceAtual();
  const foto = fotos[i];
  el.titulo.textContent = foto && foto.legenda ? `${titulo} — ${foto.legenda}` : titulo;
  el.pontos.querySelectorAll('.zoom__ponto').forEach((p, n) => {
    p.classList.toggle('zoom__ponto--ativo', n === i);
  });
  // Nas pontas a seta é desabilitada, não escondida: sumir desloca a foto
  // de lugar a cada passo.
  if (el.esq) el.esq.disabled = i === 0;
  if (el.dir) el.dir.disabled = i === fotos.length - 1;
}

/** O teto sai do próprio arquivo e é escrito na imagem, não no painel. */
function aplicarTeto(img) {
  const larg = img.naturalWidth;
  img.style.setProperty('--zoom-larg', larg ? `${larg}px` : '400px');
}

function montar() {
  el.trilho.innerHTML = '';
  el.pontos.innerHTML = '';

  for (const [i, foto] of fotos.entries()) {
    const quadro = document.createElement('div');
    quadro.className = 'zoom__quadro';

    const img = document.createElement('img');
    img.className = 'zoom__img';
    img.src = foto.imagem;
    img.alt = foto.legenda ? `${titulo} — ${foto.legenda}` : `Foto de ${titulo}`;
    img.addEventListener('load', () => aplicarTeto(img));
    if (img.complete) aplicarTeto(img);

    quadro.append(img);
    el.trilho.append(quadro);

    if (fotos.length > 1) {
      const p = document.createElement('span');
      p.className = 'zoom__ponto' + (i === 0 ? ' zoom__ponto--ativo' : '');
      el.pontos.append(p);
    }
  }

  const varias = fotos.length > 1;
  el.palco.classList.toggle('zoom__palco--unica', !varias);
  el.pontos.hidden = !varias;
  el.trilho.setAttribute('role', 'group');
  el.trilho.setAttribute('aria-label', `Fotos de ${titulo}`);
}

export function aberto() {
  return el ? !el.painel.hidden : false;
}

/**
 * `lista` aceita os dois formatos: a lista de fotos do produto ou um caminho
 * solto, que vira lista de um. O caminho solto existe para quem chamar daqui
 * a dois anos sem ler isto.
 *
 * `gatilho` é o elemento que disparou a abertura. Guardar quem foi é o que
 * permite devolver o foco ao fechar — sem isso o teclado volta para o começo
 * da página e a pessoa perde o lugar na lista.
 */
export function abrir(lista, indice = 0, nome = '', gatilho = null) {
  if (!el) return;
  const novas = (Array.isArray(lista) ? lista : [{ imagem: lista, legenda: '' }])
    .filter((f) => f && f.imagem);
  if (!novas.length) return;

  fotos = novas;
  titulo = nome || '';
  origem = gatilho;
  montar();

  el.painel.hidden = false;
  el.fundo.hidden = false;
  document.body.classList.add('travado');

  // A posição só pode ser escrita com o painel já visível: num elemento
  // `hidden` o trilho mede zero e `scrollLeft` vira zero junto, abrindo
  // sempre na primeira foto — exatamente o defeito que este parâmetro
  // existe para evitar.
  const alvo = Math.max(0, Math.min(fotos.length - 1, indice));
  el.trilho.scrollLeft = alvo * (el.trilho.clientWidth || 0);
  sincronizar();

  el.fechar.focus();
}

export function fechar() {
  if (!el || el.painel.hidden) return;
  el.painel.hidden = true;
  el.fundo.hidden = true;
  // `travado` só sai se nenhum outro painel estiver aberto: o zoom pode ser
  // aberto de dentro do painel de opções, e destravar aqui soltaria a rolagem
  // da página atrás de um painel ainda aberto.
  const outroAberto = [...document.querySelectorAll('.painel')]
    .some((p) => !p.hidden);
  if (!outroAberto) document.body.classList.remove('travado');

  if (origem && document.contains(origem)) origem.focus();
  origem = null;
}
