/**
 * Validação de CPF e CNPJ pelos dígitos verificadores (módulo 11).
 *
 * Um documento digitado errado só aparece quando o pedido já está na
 * cozinha, então vale conferir aqui. O CNPJ segue o leiaute alfanumérico
 * da Receita: cada caractere vale o código ASCII menos 48, o que mantém
 * o cálculo dos CNPJs numéricos antigos exatamente igual.
 */

const SO_DIGITOS = /\D/g;
const CNPJ_VALIDO = /^[A-Z0-9]{12}\d{2}$/;

export function limpar(valor) {
  return String(valor || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/* ---------- CPF ---------- */

export function validarCPF(valor) {
  const d = String(valor || '').replace(SO_DIGITOS, '');
  if (d.length !== 11) return false;
  // 00000000000, 11111111111 etc. passam na conta mas não existem.
  if (/^(\d)\1{10}$/.test(d)) return false;

  for (const corte of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < corte; i++) soma += Number(d[i]) * (corte + 1 - i);
    const resto = (soma * 10) % 11 % 10;
    if (resto !== Number(d[corte])) return false;
  }
  return true;
}

export function formatarCPF(valor) {
  const d = String(valor || '').replace(SO_DIGITOS, '').slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
}

/* ---------- CNPJ ---------- */

export function validarCNPJ(valor) {
  const c = limpar(valor);
  if (!CNPJ_VALIDO.test(c)) return false;
  if (/^(.)\1{13}$/.test(c)) return false;

  const peso = (n) => c.charCodeAt(n) - 48;

  for (const corte of [12, 13]) {
    let soma = 0;
    let fator = corte - 7;
    for (let i = 0; i < corte; i++) {
      soma += peso(i) * fator;
      fator = fator - 1 === 1 ? 9 : fator - 1;
    }
    const resto = soma % 11;
    const dv = resto < 2 ? 0 : 11 - resto;
    if (dv !== Number(c[corte])) return false;
  }
  return true;
}

export function formatarCNPJ(valor) {
  const c = limpar(valor).slice(0, 14);
  return c
    .replace(/^([A-Z0-9]{2})([A-Z0-9])/, '$1.$2')
    .replace(/^([A-Z0-9]{2})\.([A-Z0-9]{3})([A-Z0-9])/, '$1.$2.$3')
    .replace(/\.([A-Z0-9]{3})([A-Z0-9])/, '.$1/$2')
    .replace(/(\/[A-Z0-9]{4})([A-Z0-9])/, '$1-$2');
}

/* ---------- fachada ---------- */

export function validar(tipo, valor) {
  return tipo === 'cnpj' ? validarCNPJ(valor) : validarCPF(valor);
}

export function formatar(tipo, valor) {
  return tipo === 'cnpj' ? formatarCNPJ(valor) : formatarCPF(valor);
}
