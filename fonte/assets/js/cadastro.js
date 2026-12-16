/**
 * Dados do cliente guardados NO NAVEGADOR DELE, para o formulário já vir
 * preenchido na próxima visita.
 *
 * Quem compra salgado compra de novo. Digitar nome, telefone, CPF e endereço
 * a cada pedido é trabalho que o navegador já sabe evitar em campo comum —
 * mas `documento`, `tipo de cliente` e `localidade` não têm tipo padrão de
 * autocomplete, então o navegador não ajuda e o site precisa ajudar.
 *
 * ── Onde isto NÃO vai ───────────────────────────────────────────────────
 * Não sai do aparelho. Não existe servidor neste projeto — é um site
 * estático — e nada daqui entra no link do WhatsApp sem a pessoa apertar
 * enviar. O que está aqui é o que ELA digitou, para ela mesma.
 *
 * Mesmo assim guarda CPF e telefone, então tem botão de apagar à vista no
 * formulário. Dado que a pessoa não consegue apagar não é conveniência, é
 * depósito.
 *
 * ── O que fica de fora, de propósito ────────────────────────────────────
 * `observacoes` e `troco` são do PEDIDO, não da pessoa: "sem cebola, é para
 * a reunião das 15h" repetido no pedido seguinte seria erro, não memória.
 *
 * ── Por que não guarda junto do carrinho ────────────────────────────────
 * O carrinho se esvazia a cada pedido enviado e tem revisão própria de
 * estrutura, que o descarta quando os grupos de opção mudam. O cadastro
 * sobrevive aos dois: são tempos de vida diferentes, e misturar faria a
 * pessoa perder o endereço porque a empada ganhou um recheio novo.
 */
const CHAVE = 'espoleta:cadastro:v1';

/**
 * Campos guardados. A lista é fechada: um campo novo no formulário não
 * passa a ser guardado sozinho, tem de ser escrito aqui — o que obriga a
 * decidir, campo a campo, se aquilo é da pessoa ou do pedido.
 */
const CAMPOS = ['nome', 'contato', 'tipoCliente', 'documento',
                'modoEntrega', 'cep', 'localidade', 'endereco', 'pagamento'];

function vazio() {
  return Object.fromEntries(CAMPOS.map((c) => [c, '']));
}

export function ler() {
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (!bruto) return vazio();
    const dados = JSON.parse(bruto);
    if (!dados || typeof dados !== 'object') return vazio();
    // Só os campos conhecidos, e só string: o que estiver guardado de uma
    // versão anterior com outro formato é descartado em silêncio, porque
    // repor lixo num formulário é pior que repor nada.
    const limpo = vazio();
    for (const c of CAMPOS) {
      if (typeof dados[c] === 'string') limpo[c] = dados[c];
    }
    return limpo;
  } catch {
    // Storage bloqueado (aba anônima em alguns navegadores) ou JSON torto.
    return vazio();
  }
}

/** true quando há alguma coisa guardada — decide se o botão de apagar some. */
export function temDados() {
  const d = ler();
  return CAMPOS.some((c) => d[c]);
}

/**
 * Grava o que veio, mantendo o resto. Parcial de propósito: cada campo
 * grava sozinho quando perde o foco, e um `change` no telefone não pode
 * apagar o endereço que ainda não foi tocado nesta visita.
 */
export function gravar(parcial) {
  try {
    const atual = ler();
    for (const c of CAMPOS) {
      if (typeof parcial[c] === 'string') atual[c] = parcial[c];
    }
    localStorage.setItem(CHAVE, JSON.stringify(atual));
  } catch {
    /* segue funcionando em memória, só não volta na próxima visita */
  }
}

export function limpar() {
  try {
    localStorage.removeItem(CHAVE);
  } catch {
    /* nada a fazer: se não dá para escrever, também não deu para guardar */
  }
}
