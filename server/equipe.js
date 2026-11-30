// Dados da equipe de vendas: agrega as conversas avaliadas de cada vendedor e
// escreve um comentário curto sobre cada um, a partir dos próprios números.
// Funções puras: quem chama lê os arquivos e passa as listas.
//
// Entram só as conversas próprias (modo manual), da versão atual, fora da
// bancada: as do vendedor-IA e as demonstrações não dizem nada sobre o vendedor.
// A nota usada para comparar é a geral (os critérios de venda), que toda
// conversa avaliada tem; a nota pelo playbook aparece à parte, quando houver.

const NOTA_POSICAO = { 1: 2, 2: 6, 3: 10, 4: 6, 5: 2 };

// O que treinar quando um critério é o ponto mais fraco.
const SUGESTAO = {
  conducao: 'dar direção à conversa desde a abertura: dizer por que está falando e para onde quer chegar, sem atropelar',
  descoberta: 'perguntar antes de oferecer: situação, o que motiva a compra, prazos e quem decide',
  recomendacao: 'amarrar a oferta ao que o comprador contou e dizer por que aquele plano serve a ele',
  objecoes: 'nomear a resistência do comprador e propor um caminho, em vez de contornar ou repetir o argumento',
  avanco: 'fechar cada conversa com um compromisso concreto: o quê, quem e quando',
  credibilidade: 'afirmar só o que o portfólio sustenta, dizer os limites da oferta e cumprir o que combina',
  agressividade: 'calibrar a pressão: firmeza para pedir o compromisso, sem empurrar',
  clareza: 'mensagens no tamanho do canal, números organizados e sem jargão',
};

const arred1 = (x) => Math.round(x * 10) / 10;
const virgula = (x) => String(x).replace('.', ',');
const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function conversaConta(s, versao) {
  return s && s.versao === versao && !s.bancada && s.modo === 'manual';
}

function notaDe(s) {
  const A = s.avaliacao;
  return s.status === 'avaliada' && A && typeof A.geral === 'number' ? A.geral : null;
}

// Uma conversa avaliada, reduzida ao que o painel usa.
function pontoDaConversa(s) {
  const A = s.avaliacao;
  const defs = (A.defs && A.defs.criterios) || [];
  const criterios = {};
  for (const d of defs) {
    const r = A.criterios && A.criterios[d.id];
    if (!r || r.status !== 'ok') continue;
    criterios[d.id] = { nome: d.nome, formato: d.formato, nota: r.nota, posicao: r.posicao || null };
  }
  return {
    id: s.id,
    data: s.iniciadaEm,
    nota: A.geral,
    playbook: typeof A.playbook === 'number' ? A.playbook : null,
    comprador: (s.caso && s.caso.nome) || s.compradorId,
    tipo: (s.caso && s.caso.tipo) || null,
    avisos: (A.aviso || []).length,
    criterios,
  };
}

// Médias por critério de uma lista de pontos, na ordem em que aparecem.
function mediasPorCriterio(pontos) {
  const acc = new Map();
  for (const p of pontos) {
    for (const [id, c] of Object.entries(p.criterios)) {
      if (!acc.has(id)) acc.set(id, { id, nome: c.nome, formato: c.formato, notas: [], posicoes: [] });
      const a = acc.get(id);
      a.notas.push(c.nota);
      if (c.posicao) a.posicoes.push(c.posicao);
    }
  }
  return [...acc.values()].map((a) => ({
    id: a.id,
    nome: a.nome,
    formato: a.formato,
    media: arred1(media(a.notas)),
    posicao: a.posicoes.length ? arred1(media(a.posicoes)) : null,
    n: a.notas.length,
  }));
}

// Diferença entre o fim e o começo da série: a média das últimas três contra a
// das três primeiras (ou a última contra a primeira, com menos de seis).
function tendenciaDe(notas) {
  if (notas.length < 2) return null;
  const k = notas.length >= 6 ? 3 : 1;
  return Math.round(media(notas.slice(-k)) - media(notas.slice(0, k)));
}

function porTipo(pontos) {
  const acc = new Map();
  for (const p of pontos) {
    if (!p.tipo) continue;
    if (!acc.has(p.tipo)) acc.set(p.tipo, []);
    acc.get(p.tipo).push(p.nota);
  }
  return [...acc.entries()].map(([tipo, notas]) => ({
    tipo, rotulo: tipo, media: Math.round(media(notas)), n: notas.length,
  }));
}

function lista(itens) {
  if (itens.length <= 1) return itens.join('');
  return `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;
}

function nivelDe(m) {
  if (m >= 80) return 'Desempenho alto';
  if (m >= 65) return 'Bom desempenho';
  if (m >= 50) return 'Desempenho em construção';
  return 'Precisa de acompanhamento próximo';
}

// O comentário sobre um vendedor: resumo, pontos fortes, o que desenvolver e
// o próximo treino sugerido. Só diz o que os números sustentam.
function comentarioDe(v, equipe) {
  if (!v.avaliadas) {
    return {
      resumo: v.conversas
        ? `Começou ${v.conversas} ${v.conversas === 1 ? 'conversa' : 'conversas'}, nenhuma avaliada ainda.`
        : 'Ainda não fez nenhuma conversa de treino.',
      fortes: [],
      desenvolver: [],
      proximo: 'Fazer a primeira conversa completa e pedir a avaliação.',
    };
  }

  const frases = [`${nivelDe(v.media)}: média ${v.media} em ${v.avaliadas} ${v.avaliadas === 1 ? 'conversa avaliada' : 'conversas avaliadas'}.`];
  if (equipe.comparaveis >= 2 && equipe.media != null) {
    const d = v.media - equipe.media;
    if (Math.abs(d) >= 3) frases.push(`${Math.abs(d)} pontos ${d > 0 ? 'acima' : 'abaixo'} da média da equipe.`);
    else frases.push('Na média da equipe.');
  }
  if (v.tendencia != null && v.avaliadas >= 3) {
    if (v.tendencia >= 5) frases.push(`Em evolução: ${v.tendencia} pontos a mais do começo para cá.`);
    else if (v.tendencia <= -5) frases.push(`Caiu ${-v.tendencia} pontos do começo para cá.`);
    else frases.push('Estável ao longo das conversas.');
  }

  const qualit = v.criterios.filter((c) => c.formato !== 'B').slice().sort((a, b) => b.media - a.media);
  const fortes = qualit.filter((c) => c.media >= 6).slice(0, 2);
  const fracos = qualit.slice().reverse().filter((c) => c.media < 7 && !fortes.includes(c)).slice(0, 2);

  const desenvolver = fracos.map((c) => `${c.nome} (${virgula(c.media)})`);
  const agr = v.criterios.find((c) => c.formato === 'B' && c.posicao != null);
  if (agr && agr.posicao < 2.5) desenvolver.push(`${agr.nome}: tende a ser contido, pede pouco compromisso`);
  if (agr && agr.posicao > 3.5) desenvolver.push(`${agr.nome}: tende a insistir além do ponto`);
  if (v.avisos > 0) {
    desenvolver.push(`${v.avisos} ${v.avisos === 1 ? 'aviso' : 'avisos'} de credibilidade: rever o que afirma sobre o portfólio`);
  }

  if (v.porTipo.length >= 2) {
    const ord = v.porTipo.slice().sort((a, b) => b.media - a.media);
    const melhor = ord[0];
    const pior = ord[ord.length - 1];
    if (melhor.media - pior.media >= 8) frases.push(`Vai melhor em ${melhor.rotulo} (${melhor.media}) do que em ${pior.rotulo} (${pior.media}).`);
  }

  let proximo;
  const alvo = fracos[0] || (agr && (agr.posicao < 2.5 || agr.posicao > 3.5) ? agr : null);
  if (v.avisos > 0) proximo = `Foco: ${SUGESTAO.credibilidade}.`;
  else if (alvo && SUGESTAO[alvo.id]) proximo = `Foco: ${SUGESTAO[alvo.id]}.`;
  else if (alvo) proximo = `Rever ${alvo.nome} nas últimas avaliações.`;
  else proximo = 'Manter o ritmo e testar o comprador mais difícil, com a avaliação pelo playbook.';
  const pior = v.porTipo.length >= 2 ? v.porTipo.slice().sort((a, b) => a.media - b.media)[0] : null;
  if (pior) proximo += ` Uma boa conversa para isso: a de ${pior.rotulo}.`;
  if (v.avaliadas < 3) frases.push('Poucas conversas ainda: a leitura ganha força com mais treinos.');

  return {
    resumo: frases.join(' '),
    fortes: fortes.map((c) => `${c.nome} (${virgula(c.media)})`),
    desenvolver,
    proximo,
  };
}

// O painel inteiro. `usuarios`: [{ id, name, role }]; `versao`: a versão das
// sessões que contam (vendas.VERSAO).
function painelDaEquipe({ sessoes, usuarios, versao }) {
  const contam = sessoes.filter((s) => conversaConta(s, versao));
  const porUsuario = new Map();
  for (const s of contam) {
    if (!porUsuario.has(s.userId)) porUsuario.set(s.userId, []);
    porUsuario.get(s.userId).push(s);
  }

  // Vendedores entram sempre (mesmo sem conversa); o gestor, só se treinou.
  const pessoas = usuarios.filter((u) => u.role === 'vendedor' || porUsuario.has(u.id));

  const vendedores = pessoas.map((u) => {
    const minhas = (porUsuario.get(u.id) || []).slice().sort((a, b) => String(a.iniciadaEm).localeCompare(String(b.iniciadaEm)));
    const pontos = minhas.filter((s) => notaDe(s) != null).map(pontoDaConversa);
    const notas = pontos.map((p) => p.nota);
    const pbs = pontos.map((p) => p.playbook).filter((x) => x != null);
    return {
      id: u.id,
      nome: u.name,
      papel: u.role,
      conversas: minhas.length,
      avaliadas: pontos.length,
      media: notas.length ? Math.round(media(notas)) : null,
      melhor: notas.length ? Math.max(...notas) : null,
      ultima: notas.length ? notas[notas.length - 1] : null,
      mediaPlaybook: pbs.length ? Math.round(media(pbs)) : null,
      tendencia: tendenciaDe(notas),
      avisos: pontos.reduce((a, p) => a + p.avisos, 0),
      ultimaEm: minhas.length ? minhas[minhas.length - 1].iniciadaEm : null,
      serie: pontos.map(({ id, data, nota, playbook, comprador, tipo }) => ({ id, data, nota, playbook, comprador, tipo })),
      criterios: mediasPorCriterio(pontos),
      porTipo: porTipo(pontos),
    };
  });

  const todosPontos = vendedores.flatMap((v) => v.serie.map((p) => p.nota));
  const comNota = vendedores.filter((v) => v.media != null);
  const equipe = {
    pessoas: vendedores.length,
    ativos: vendedores.filter((v) => v.conversas > 0).length,
    comparaveis: comNota.length,
    conversas: vendedores.reduce((a, v) => a + v.conversas, 0),
    avaliadas: todosPontos.length,
    media: comNota.length ? Math.round(media(comNota.map((v) => v.media))) : null,
    avisos: vendedores.reduce((a, v) => a + v.avisos, 0),
    criterios: mediasPorCriterio(contam.filter((s) => notaDe(s) != null).map(pontoDaConversa)),
  };

  for (const v of vendedores) v.comentario = comentarioDe(v, equipe);
  vendedores.sort((a, b) => (b.media ?? -1) - (a.media ?? -1) || a.nome.localeCompare(b.nome));
  return { equipe, vendedores };
}

// ---------------------------------------------------------------------------
// Exemplo: uma equipe fictícia, para ver o painel antes de haver conversas.
// ---------------------------------------------------------------------------

const CRITERIOS_PADRAO = [
  { id: 'conducao', nome: 'Condução', formato: 'A' },
  { id: 'descoberta', nome: 'Descoberta', formato: 'A' },
  { id: 'recomendacao', nome: 'Recomendação', formato: 'A' },
  { id: 'objecoes', nome: 'Objeções', formato: 'A' },
  { id: 'avanco', nome: 'Avanço', formato: 'A' },
  { id: 'credibilidade', nome: 'Credibilidade', formato: 'A' },
  { id: 'agressividade', nome: 'Agressividade', formato: 'B' },
  { id: 'clareza', nome: 'Clareza', formato: 'A' },
];

const COMPRADORES_PADRAO = [
  { id: 'wellington', nome: 'Wellington', tipo: 'prospecção' },
  { id: 'osvaldo-luciana', nome: 'Seu Osvaldo e Luciana', tipo: 'proposta' },
  { id: 'sandra', nome: 'Sandra', tipo: 'renovação' },
];

// Cada pessoa fictícia tem um nível, um ritmo de evolução, forças e fraquezas.
const PERFIS_EXEMPLO = [
  { id: 'ex-1', name: 'Ana Ribeiro', base: 7.4, passo: 0.25, n: 7, forte: ['descoberta', 'clareza'], fraco: ['avanco'], posicao: 3 },
  { id: 'ex-2', name: 'Bruno Tavares', base: 6.6, passo: -0.1, n: 6, forte: ['conducao'], fraco: ['credibilidade', 'objecoes'], posicao: 4, avisos: 2 },
  { id: 'ex-3', name: 'Carla Mendes', base: 4.6, passo: 0.45, n: 5, forte: ['clareza'], fraco: ['descoberta', 'recomendacao'], posicao: 2 },
  { id: 'ex-4', name: 'Diego Araújo', base: 8.1, passo: 0.05, n: 4, forte: ['recomendacao', 'avanco'], fraco: ['clareza'], posicao: 3 },
  { id: 'ex-5', name: 'Elisa Prado', base: 5.4, passo: 0.2, n: 2, forte: ['credibilidade'], fraco: ['avanco', 'conducao'], posicao: 2 },
  { id: 'ex-6', name: 'Fábio Costa', base: 0, passo: 0, n: 0, forte: [], fraco: [] },
];

// Gerador determinístico, para o exemplo não mudar a cada visita.
function sorteador(semente) {
  let x = semente;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}

function exemploDaEquipe({ versao, criterios, compradores, agora = Date.now() }) {
  const crs = (criterios && criterios.length ? criterios : CRITERIOS_PADRAO).map(({ id, nome, formato }) => ({ id, nome, formato }));
  const cps = compradores && compradores.length ? compradores : COMPRADORES_PADRAO;
  const r = sorteador(7);
  const usuarios = PERFIS_EXEMPLO.map(({ id, name }) => ({ id, name, role: 'vendedor' }));
  const sessoes = [];
  const dia = 24 * 3600 * 1000;

  for (const p of PERFIS_EXEMPLO) {
    for (let i = 0; i < p.n; i++) {
      const c = cps[(i + p.id.length + Number(p.id.slice(-1))) % cps.length];
      const nivel = p.base + p.passo * i;
      const A = { modo: 'geral', defs: { criterios: crs }, criterios: {}, aviso: [] };
      const notas = [];
      for (const d of crs) {
        if (d.formato === 'B') {
          const pos = Math.min(5, Math.max(1, Math.round((p.posicao || 3) + (r() - 0.5) * 1.4)));
          A.criterios[d.id] = { status: 'ok', posicao: pos, nota: NOTA_POSICAO[pos] };
          notas.push(NOTA_POSICAO[pos]);
          continue;
        }
        let n = nivel + (r() - 0.5) * 2.2;
        if (p.forte.includes(d.id)) n += 1.6;
        if (p.fraco.includes(d.id)) n -= 2.2;
        n = Math.max(0, Math.min(10, Math.round(n)));
        A.criterios[d.id] = { status: 'ok', nota: n };
        notas.push(n);
      }
      A.geral = Math.round(10 * media(notas));
      if (p.avisos && i % 3 === 1) A.aviso = ['(exemplo) afirmação que o portfólio não sustenta'];
      sessoes.push({
        id: `exemplo-${p.id}-${i}`,
        versao,
        userId: p.id,
        compradorId: c.id,
        caso: { nome: c.nome, tipo: c.tipo },
        modo: 'manual',
        status: 'avaliada',
        iniciadaEm: new Date(agora - (p.n - i) * 3.5 * dia - Math.floor(r() * dia)).toISOString(),
        avaliacao: A,
      });
    }
  }
  return painelDaEquipe({ sessoes, usuarios, versao });
}

module.exports = { painelDaEquipe, exemploDaEquipe, comentarioDe, tendenciaDe };
