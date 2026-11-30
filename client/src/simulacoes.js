// Avaliar um atendimento real: a mesma avaliação das simulações, sobre uma
// conversa de verdade. Em produção: aparece no início e no menu, sem link.
export const ATENDIMENTO_REAL = {
  nome: 'Avaliar atendimento real',
  resumo:
    'Suba a transcrição de uma ligação ou a conversa de WhatsApp de um atendimento de verdade e receba a mesma avaliação e o mesmo retorno escrito das simulações: o momento, o porquê e o como.',
};

// As simulações do Aura Simulações. Vendas é a primeira e a única aberta; as
// outras aparecem como "em produção", sem link, no início e no menu.
export const SIMULACOES = [
  {
    id: 'vendas',
    nome: 'Simulação de vendas',
    curto: 'Vendas',
    status: 'disponivel',
    para: '/inicio',
    resumo:
      'Conversas com compradores de planos empresariais em três momentos do cliente: a ligação que ninguém pediu, a reunião de decisão e a renovação com reajuste. Por ligação, videochamada ou WhatsApp.',
  },
  {
    id: 'onboarding',
    nome: 'Simulação de onboarding',
    curto: 'Onboarding',
    status: 'em_producao',
    resumo:
      'Os primeiros dias de uma empresa cliente: implantação, carteirinhas, rede credenciada e as dúvidas da primeira semana do RH.',
  },
  {
    id: 'credenciamento',
    nome: 'Simulação de credenciamento',
    curto: 'Credenciamento',
    status: 'em_producao',
    resumo:
      'A negociação com clínicas, laboratórios e hospitais para entrar na rede: documentos, tabela, prazos e contrapartidas.',
  },
  {
    id: 'gestao',
    nome: 'Simulação de gestão de dados e equipe',
    curto: 'Gestão de dados e equipe',
    status: 'em_producao',
    resumo:
      'A liderança no dia a dia: ler os números do time, dar um retorno que mude o comportamento e conduzir a conversa difícil.',
  },
];
