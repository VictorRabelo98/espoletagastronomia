// Pictogramas de navegação por categoria.
// Não são elementos da marca: servem para orientar a leitura do catálogo.
// Traço em currentColor para herdar a cor do tema.

const ICONES = {
  // Salgado assado: a meia-lua com a borda crimpada da massa.
  salgados:
    '<path d="M3.2 14.5a8.8 8.8 0 0 1 17.6 0Z"/>' +
    '<path d="M3.2 14.5h17.6" stroke-dasharray="1.6 1.4"/>',
  // Mesma peça com o pingo de recheio doce.
  doces:
    '<path d="M3.2 14.5a8.8 8.8 0 0 1 17.6 0Z"/>' +
    '<path d="M3.2 14.5h17.6" stroke-dasharray="1.6 1.4"/>' +
    '<path d="M12 5.2c1.9 2 2.8 3.2 2.8 4.3a2.8 2.8 0 0 1-5.6 0c0-1.1.9-2.3 2.8-4.3Z"/>',
  // Empada vista de cima: o vinco da forminha em oito pregas e a tampa de
  // massa no centro. As pregas são o que a distingue da esfirra.
  empadas:
    '<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="3.9"/>' +
    '<path d="M12 3.6v2.5M12 17.9v2.5M3.6 12h2.5M17.9 12h2.5' +
    'M6.1 6.1l1.8 1.8M16.1 16.1l1.8 1.8M17.9 6.1l-1.8 1.8M7.9 16.1l-1.8 1.8"/>',
  // Kibe: o torpedo de pontas afiladas, com os riscos da casquinha.
  kibes:
    '<path d="M12 3.4c3.4 2.6 5.1 5.4 5.1 8.6S15.4 18 12 20.6C8.6 18 6.9 15.2 6.9 12S8.6 6 12 3.4Z"/>' +
    '<path d="M9.4 9.6 14.6 14M9.4 14l5.2-4.4"/>',
  // Esfirra aberta: massa redonda com o recheio espalhado no meio. Sem anel
  // concêntrico — isso a deixava igual à empada no tamanho da régua; o que
  // distingue as duas é o recheio exposto, não a forma.
  esfirras:
    '<circle cx="12" cy="12" r="8.4"/>' +
    '<path d="M8.1 13.4c-.5-2.4 1-4.6 3.4-5 2.6-.5 4.3 1 4.6 2.9.3 2.1-1.2 3.9-3.6 4.2-2.3.3-4-.5-4.4-2.1Z"/>' +
    '<path d="M10.3 9.1h.01M14.4 14.8h.01" stroke-width="2.2"/>',
  generico: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v9M7.5 12h9"/>'
};

/** SVG do pictograma da categoria, pronto para innerHTML. */
export function icone(categoriaId, classe = 'picto') {
  const traco = ICONES[categoriaId] || ICONES.generico;
  return `<svg class="${classe}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true" focusable="false">${traco}</svg>`;
}
