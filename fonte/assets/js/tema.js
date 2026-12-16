const CHAVE = 'espoleta:tema:v1';
const TEMAS = ['light', 'dark'];

function preferido() {
  try {
    const salvo = localStorage.getItem(CHAVE);
    if (TEMAS.includes(salvo)) return salvo;
  } catch {
    /* storage indisponível */
  }
  // Sem preferência salva, segue o sistema: escuro vira o verde da marca.
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function atual() {
  return document.documentElement.dataset.tema || 'light';
}

export function aplicar(tema) {
  const alvo = TEMAS.includes(tema) ? tema : 'light';
  document.documentElement.dataset.tema = alvo;

  // Cores de campo dos dois manuais: Verde Profundo e Amarelo Espoleta.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', alvo === 'dark' ? '#055520' : '#EBCC00');

  try {
    localStorage.setItem(CHAVE, alvo);
  } catch {
    /* segue só nesta sessão */
  }

  // Quem desenha estado de tema se repinta daqui — são dois controles
  // (o do cabeçalho e o flutuante) e qualquer um pode disparar a troca.
  document.dispatchEvent(new CustomEvent('espoleta:tema', { detail: alvo }));
}

export function inicializar(botao) {
  if (botao) {
    const pintar = () => {
      const escuro = atual() === 'dark';
      const proxima = escuro ? 'amarela' : 'verde';
      botao.setAttribute('aria-label', `Mudar para a versão ${proxima} da marca`);
      botao.setAttribute('aria-pressed', String(escuro));
      botao.textContent = escuro ? 'Versão amarela' : 'Versão verde';
    };
    botao.addEventListener('click', () => aplicar(atual() === 'dark' ? 'light' : 'dark'));
    document.addEventListener('espoleta:tema', pintar);
    aplicar(preferido());
    pintar();
    return;
  }
  aplicar(preferido());
}
