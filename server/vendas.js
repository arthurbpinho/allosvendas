// Regras do treino de vendas Aura (v9), em funções puras: sem I/O, sem rede.
// O comportamento segue o brief de implementação v9 e a página de referência.
// Os prompts são normativos: este módulo se adapta a eles, e não o contrário.

const VERSAO = 9;

// ---------------------------------------------------------------------------
// Prompts: os arquivos do pacote e onde cada um entra
// ---------------------------------------------------------------------------

const SLOTS = [
  {
    id: 'metacomando',
    nome: 'Metacomando do simulador',
    descricao: 'Regras de todo comprador. Vai antes do Bloco 1 no prompt do simulador.',
    arquivo: /^metacomando-.*\.md$/i,
    exige: ['[ESTADO'],
  },
  {
    id: 'noCriterio',
    nome: 'Avaliador de critério',
    descricao: 'Prompt do avaliador de cada critério, com as cinco qualidades.',
    arquivo: /^no-criterio-.*\.md$/i,
    exige: ['{{CONTATO}}', '{{FICHA}}', '{{PORTFOLIO}}', '{{BLOCO_1}}', '{{LOG}}', '{{CRITERIO}}'],
  },
  {
    id: 'criterios',
    nome: 'Critérios de venda',
    descricao: 'Os oito critérios da avaliação geral.',
    arquivo: /^criterios-.*\.md$/i,
    exige: [],
  },
  {
    id: 'noEtapa',
    nome: 'Avaliador de etapa',
    descricao: 'Prompt do avaliador de cada etapa do playbook (só na avaliação pelo playbook).',
    arquivo: /^no-etapa-.*\.md$/i,
    exige: ['{{METODO}}', '{{CONTATO}}', '{{FICHA}}', '{{PORTFOLIO}}', '{{BLOCO_1}}', '{{LOG}}', '{{ETAPA}}'],
  },
  {
    id: 'etapas',
    nome: 'Etapas do playbook',
    descricao: 'As fichas das etapas (Intro, Disco, Pitch e Close), com as perguntas E e Q.',
    arquivo: /^etapas-.*\.md$/i,
    exige: [],
  },
  {
    id: 'sintetizador',
    nome: 'Sintetizador',
    descricao: 'Prompt do retorno escrito, nas duas avaliações.',
    arquivo: /^sintetizador-.*\.md$/i,
    exige: ['{{CONTATO}}', '{{LOG}}', '{{CRITERIOS}}', '{{ETAPAS}}', '{{AVISO}}'],
  },
  {
    id: 'portfolio',
    nome: 'Portfólio da Aura',
    descricao: 'A Aura (real) e as condições comerciais (ilustrativas). O vendedor vê.',
    arquivo: /^portfolio-.*\.md$/i,
    exige: [],
  },
  {
    id: 'playbook',
    nome: 'Playbook de vendas',
    descricao: 'Rascunho do guidebook. O vendedor vê; vai ao avaliador de etapa e ao vendedor-IA.',
    arquivo: /^playbook-.*\.md$/i,
    exige: [],
  },
  {
    id: 'avatar',
    nome: 'Vendedor-IA',
    descricao: 'Prompt do vendedor simulado, com os seis perfis. Usado em “Assistir” e na bancada.',
    arquivo: /^vendedor-avatar-.*\.md$/i,
    exige: ['{{FICHA}}', '{{PORTFOLIO}}', '{{METODO}}', '{{PERFIL}}', '{{CONVERSA}}'],
  },
  {
    id: 'documentacao',
    nome: 'Pacote completo',
    descricao: 'O arquivo único do pacote (leia-me, decisões, implementação, testes e prompts). Alimenta a Documentação.',
    arquivo: /-completo\.md$/i,
    exige: ['===== INÍCIO:'],
    opcional: true,
  },
];
const SLOT_IDS = SLOTS.map((s) => s.id);

// O que cada etapa do fluxo precisa para funcionar.
const PRECISA = {
  conversa: ['metacomando'],
  avatar: ['metacomando', 'avatar', 'portfolio', 'playbook'],
  avaliacao: ['noCriterio', 'criterios', 'sintetizador', 'portfolio'],
  playbook: ['noEtapa', 'etapas', 'playbook'],
};

function slotDoArquivo(nomeArquivo) {
  const nome = String(nomeArquivo || '').split(/[\\/]/).pop();
  const s = SLOTS.find((x) => x.arquivo.test(nome));
  return s ? s.id : null;
}

function validarSlot(slotId, conteudo) {
  const slot = SLOTS.find((s) => s.id === slotId);
  if (!slot) return 'Prompt desconhecido.';
  const texto = String(conteudo || '');
  if (texto.trim().length < 50) return 'O arquivo está vazio ou curto demais.';
  const faltando = slot.exige.filter((m) => !texto.includes(m));
  if (faltando.length) return `Este arquivo não parece ser o ${slot.nome.toLowerCase()}: falta ${faltando.join(', ')}.`;
  if (slotId === 'criterios') {
    const cs = parseCriterios(texto);
    if (cs.length !== TOTAL_CRITERIOS) return `O arquivo de critérios precisa ter ${TOTAL_CRITERIOS} critérios (encontrei ${cs.length}).`;
    const ruim = cs.find((c) => !c.id || !c.formato || !c.definicao || !c.linha);
    if (ruim) return `O critério "${ruim.nome || '?'}" está sem id, formato, definição ou linha curta.`;
    if (!cs.some((c) => c.aviso)) return 'Nenhum critério tem aviso (“Formato: A, com aviso.”).';
  }
  if (slotId === 'etapas') {
    const es = parseEtapas(texto);
    if (!es.length) return 'Não encontrei nenhuma etapa (“## id · Nome”).';
    const ruim = es.find((e) => !e.id || !e.contatos.length || !e.E.length);
    if (ruim) return `A etapa "${ruim.nome}" está sem id, sem a linha “Contatos:” ou sem perguntas E.`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Compradores: um arquivo .md com cabeçalho, ficha e Bloco 1
// ---------------------------------------------------------------------------

const CANAIS = ['whatsapp', 'telefone', 'video'];
const CANAL_NOME = { whatsapp: 'WhatsApp', telefone: 'Ligação', video: 'Videochamada' };
const TIPOS = ['prospecção', 'descoberta', 'proposta', 'renovação'];
const DATA_PADRAO = 'terça-feira, 1º de dezembro de 2026';

const CAMPOS_COMPRADOR = [
  'id', 'ordem', 'nome', 'curto', 'vozes', 'empresa', 'tipo', 'situacao', 'dificuldade', 'canal',
  'duracao', 'maxTrocas', 'data', 'resumo', 'inicio', 'previaDia', 'previaHora', 'previaTexto',
];

function maiuscula(t) {
  const s = String(t || '');
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function lerCabecalho(texto) {
  const fm = texto.match(/^\s*---\n([\s\S]*?)\n---\s*\n/);
  if (!fm) return null;
  const dados = {};
  for (const linha of fm[1].split('\n')) {
    const i = linha.indexOf(':');
    if (i === -1) continue;
    const k = linha.slice(0, i).trim();
    if (CAMPOS_COMPRADOR.includes(k)) dados[k] = linha.slice(i + 1).trim();
  }
  return { dados, tamanho: fm[0].length, bruto: fm[0] };
}

function parseArquivoComprador(md) {
  const texto = String(md || '').replace(/\r\n/g, '\n');
  const cab = lerCabecalho(texto);
  if (!cab) return { erro: 'Formato de arquivo de comprador inválido (falta o cabeçalho entre linhas ---).' };
  const d = cab.dados;
  const corpo = texto.slice(cab.tamanho);
  const iFicha = corpo.search(/^=== FICHA ===\s*$/m);
  const iBloco = corpo.search(/^=== BLOCO 1 ===\s*$/m);
  if (iFicha === -1 || iBloco === -1 || iBloco < iFicha) {
    return { erro: 'Formato de arquivo de comprador inválido (faltam as seções === FICHA === e === BLOCO 1 ===).' };
  }
  const ficha = corpo.slice(iFicha, iBloco).replace(/^=== FICHA ===\s*\n/, '').trim();
  const bloco1 = corpo.slice(iBloco).replace(/^=== BLOCO 1 ===\s*\n/, '').trim();

  if (!/^[a-z0-9-]{2,40}$/.test(d.id || '')) return { erro: 'id: use de 2 a 40 letras minúsculas, números ou hífen.' };
  for (const k of ['nome', 'empresa', 'tipo', 'situacao', 'canal']) {
    if (!d[k]) return { erro: `Falta o campo "${k}" no cabeçalho.` };
  }
  const canal = d.canal.toLowerCase();
  if (!CANAIS.includes(canal)) return { erro: `canal: use ${CANAIS.join(', ')}.` };
  const tipo = d.tipo.toLowerCase();
  if (!TIPOS.includes(tipo)) return { erro: `tipo: use ${TIPOS.join(', ')}.` };
  const maxTrocas = Number.parseInt(d.maxTrocas, 10);
  if (!Number.isFinite(maxTrocas) || maxTrocas < 1 || maxTrocas > 100) return { erro: 'maxTrocas: informe um número entre 1 e 100.' };
  const vozes = (d.vozes || '').split(',').map((v) => v.trim()).filter(Boolean);
  if (vozes.length === 1) return { erro: 'vozes: liste pelo menos dois nomes, separados por vírgula, ou deixe vazio.' };
  if (!ficha) return { erro: 'A ficha está vazia.' };
  if (bloco1.length < 200) return { erro: 'O Bloco 1 está vazio ou curto demais.' };
  const previa = d.previaTexto ? { dia: d.previaDia || 'ontem', hora: d.previaHora || '', texto: d.previaTexto } : null;

  return {
    comprador: {
      id: d.id,
      ordem: Number.parseInt(d.ordem, 10) || 99,
      nome: d.nome,
      curto: d.curto || d.nome.split(/\s+/)[0],
      vozes: vozes.length ? vozes : null,
      empresa: d.empresa,
      tipo,
      tipoRotulo: maiuscula(tipo),
      situacao: d.situacao,
      dificuldade: d.dificuldade || '',
      canal,
      duracao: d.duracao || '',
      maxTrocas,
      data: d.data || DATA_PADRAO,
      resumo: d.resumo || '',
      inicio: d.inicio || '',
      previa,
      ficha,
      bloco1,
    },
  };
}

// Troca a ficha e o Bloco 1 de um arquivo de comprador, mantendo o cabeçalho.
// Usado quando o pacote completo traz bloco1-<id>-vN.md e ficha-<id>-vN.md.
function reescreverComprador(md, { ficha, bloco1 }) {
  const texto = String(md || '').replace(/\r\n/g, '\n');
  const cab = lerCabecalho(texto);
  const atual = parseArquivoComprador(texto).comprador;
  if (!cab || !atual) return null;
  return `${cab.bruto.trimEnd()}\n\n=== FICHA ===\n${String(ficha || atual.ficha).trim()}\n\n=== BLOCO 1 ===\n${String(bloco1 || atual.bloco1).trim()}\n`;
}

function cardDoComprador(c) {
  const { id, nome, curto, vozes, empresa, tipo, tipoRotulo, situacao, dificuldade, canal, duracao, maxTrocas, resumo, inicio, previa } = c;
  return {
    id, nome, curto, vozes: vozes || null, empresa, tipo, tipoRotulo, situacao, dificuldade, canal,
    canalNome: CANAL_NOME[canal] || canal, duracao, maxTrocas, resumo, inicio, previa: previa || null,
  };
}

// Por segurança, o sistema encerra se o vendedor passar do limite + 2.
const FOLGA_TROCAS = 2;
function tetoDeTrocas(c) { return c.maxTrocas + FOLGA_TROCAS; }

function contatoTxt(c) {
  return `Situação: ${c.tipo} (${c.situacao}). Canal: ${CANAL_NOME[c.canal]}. Data: ${c.data || DATA_PADRAO}.`;
}

// ---------------------------------------------------------------------------
// Pacote completo: um arquivo só, com os arquivos entre marcas de início e fim
// ---------------------------------------------------------------------------

function parsePacote(md) {
  const texto = String(md || '').replace(/\r\n/g, '\n');
  const arquivos = [];
  const re = /^===== INÍCIO: (.+?) =====\n([\s\S]*?)\n===== FIM: \1 =====$/gm;
  let m;
  while ((m = re.exec(texto))) arquivos.push({ nome: m[1].trim(), conteudo: `${m[2].replace(/\s+$/, '')}\n` });
  return arquivos;
}

// As partes de leitura do pacote (“# Parte N · Título”), sem a parte dos arquivos.
function parseDocumentacao(md) {
  const texto = String(md || '').replace(/\r\n/g, '\n');
  const iArquivos = texto.search(/^===== INÍCIO:/m);
  const leitura = iArquivos === -1 ? texto : texto.slice(0, iArquivos);
  const marcas = [];
  const re = /^# Parte (\d+) · (.+)$/gm;
  let m;
  while ((m = re.exec(leitura))) marcas.push({ n: Number(m[1]), titulo: m[2].trim(), ini: m.index, corpo: m.index + m[0].length });
  return marcas
    .map((mk, i) => ({
      id: `parte-${mk.n}`,
      titulo: mk.titulo,
      texto: leitura.slice(mk.corpo, i + 1 < marcas.length ? marcas[i + 1].ini : leitura.length).trim(),
    }))
    .filter((p) => !/arquivos do pacote/i.test(p.titulo) && p.texto);
}

// ---------------------------------------------------------------------------
// Critérios e etapas
// ---------------------------------------------------------------------------

const TOTAL_CRITERIOS = 8;

function secoesH2(md) {
  const texto = String(md || '').replace(/\r\n/g, '\n');
  return texto.split(/^(?=## )/m).filter((p) => p.startsWith('## ')).map((p) => p.replace(/\s+$/, ''));
}

function campoLinha(sec, rotulo) {
  const m = sec.match(new RegExp(`^${rotulo}\\s*:\\s*(.+)$`, 'mi'));
  return m ? m[1].trim() : '';
}

function parseCriterios(md) {
  return secoesH2(md).map((sec) => {
    const titulo = sec.split('\n')[0].replace(/^##\s+/, '').trim();
    const tm = titulo.match(/^([a-z0-9_-]+)\s*·\s*(.+)$/i);
    const formatoTxt = campoLinha(sec, 'Formato');
    const fm = formatoTxt.match(/^([AB])\b/i);
    return {
      id: tm ? tm[1].toLowerCase() : '',
      nome: (tm ? tm[2] : titulo).trim(),
      formato: fm ? fm[1].toUpperCase() : '',
      aviso: /com aviso/i.test(formatoTxt),
      definicao: campoLinha(sec, 'Definição'),
      linha: campoLinha(sec, 'Linha curta'),
      bloco: sec,
    };
  });
}

// Lembrete curto de cada etapa, mostrado ao lado da conversa no modo pelo playbook.
const LEMBRETES_ETAPAS = {
  intro: 'Nome, empresa, o motivo da conversa e a agenda: o que vão fazer e o que se decide no fim.',
  disco: 'Situação, objetivo e obstáculos. Aprofunde até o exemplo concreto. Feche com um resumo confirmado.',
  pitch: 'No máximo três pilares, cada um ligado a um problema que ele disse. Confirme se resolve.',
  close: 'Valor claro, pergunta de fechamento e silêncio. Se ele hesitar, o looping. Nunca saia sem o próximo passo.',
};

function parseEtapas(md) {
  return secoesH2(md).map((sec) => {
    const titulo = sec.split('\n')[0].replace(/^##\s+/, '').trim();
    const tm = titulo.match(/^([a-z0-9_-]+)\s*·\s*(.+)$/i);
    const contatos = campoLinha(sec, 'Contatos').replace(/\.$/, '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    const E = [];
    const Q = [];
    for (const linha of sec.split('\n')) {
      const m = linha.match(/^\s*-\s*([EQ]\d+)\s*·\s*(.+)$/);
      if (!m) continue;
      const iCond = m[2].search(/\s*Condicional:/i);
      const item = {
        id: m[1].toUpperCase(),
        rotulo: (iCond === -1 ? m[2] : m[2].slice(0, iCond)).trim(),
        cond: iCond !== -1,
      };
      (item.id[0] === 'E' ? E : Q).push(item);
    }
    const id = tm ? tm[1].toLowerCase() : '';
    const lembrete = LEMBRETES_ETAPAS[id] || E.map((it) => it.rotulo.split(':')[0]).join(' · ');
    return { id, nome: (tm ? tm[2] : titulo).trim(), contatos, E, Q, lembrete, bloco: sec };
  });
}

function etapasDoCaso(etapas, caso) {
  return (etapas || []).filter((e) => e.contatos.includes(caso.tipo));
}

// ---------------------------------------------------------------------------
// Simulador: montagem, linha de estado, hora do WhatsApp, vozes
// ---------------------------------------------------------------------------

const ESTADO_INICIAL = '[ESTADO | troca 0 | portões abertos: nenhum | objeção real: escondida | iniciativas: nenhuma | confiança: íntegra | marcação há: 0 | sinal há: 0 | passo: nenhum | desvio: não | fim: não]';

function semBreakpoints(texto) {
  return String(texto || '').split('\n').filter((l) => !/=== CACHE BREAKPOINT/.test(l)).join('\n');
}

function preencher(template, mapa) {
  return String(template).replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, k) => (k in mapa ? String(mapa[k]) : m));
}

// Prompt de sistema: o metacomando, uma linha --- e o Bloco 1 do comprador.
function montarPromptSimulador(metacomando, bloco1) {
  return `${semBreakpoints(metacomando).replace(/\s+$/, '')}\n\n---\n\n${String(bloco1).trim()}\n`;
}

// Vendedor como user, comprador como assistant, com a resposta inteira (linha de estado incluída).
function mensagensDoSimulador(turnos) {
  return (turnos || []).map((t) => (t.quem === 'V'
    ? { role: 'user', content: t.texto }
    : { role: 'assistant', content: t.bruto }));
}

const RE_ESTADO = /^`?(\[ESTADO[^\]\n]*\])`?/;
const RE_HORA = /^\[(\d{1,2}[:h]\d{2})\]\s*/;

// Lê a resposta do comprador: linha de estado (se houver), hora (WhatsApp) e fala.
function lerRespostaComprador(texto) {
  let t = String(texto || '').replace(/^\s+/, '');
  let estado = null;
  const m = t.match(RE_ESTADO);
  if (m) { estado = m[1]; t = t.slice(m[0].length); }
  t = t.replace(/^\s*\n/, '').trim();
  let hora = null;
  const h = t.match(RE_HORA);
  if (h) {
    const [hh, mm] = h[1].split(/[:h]/);
    hora = `${hh.padStart(2, '0')}:${mm}`;
    t = t.slice(h[0].length).trim();
  }
  return { estado, hora, fala: t };
}

// Monta o turno do comprador. Se a linha de estado faltar, reaproveita a anterior
// (ou a inicial) e grava a resposta com ela na frente, para o simulador não perder
// a memória. O turno fica marcado como recuperado.
function turnoDoComprador(texto, { estadoAnterior, canal }) {
  const lido = lerRespostaComprador(texto);
  const estado = lido.estado || estadoAnterior || ESTADO_INICIAL;
  const fala = lido.fala || '…';
  const horaTxt = lido.hora ? `[${lido.hora}] ` : '';
  return {
    quem: 'C',
    texto: fala,
    hora: canal === 'whatsapp' ? lido.hora : null,
    estado,
    semEstado: !lido.estado,
    bruto: `${estado}\n${horaTxt}${fala}`,
  };
}

function estadoEncerrou(estado) {
  return /fim:\s*sim/i.test(String(estado || ''));
}

function campoEstado(estado, nome) {
  const m = String(estado || '').match(new RegExp(`${nome}\\s*:\\s*([^|\\]]*)`, 'i'));
  return m ? m[1].trim() : '';
}

function trocasDe(turnos) {
  return (turnos || []).filter((t) => t.quem === 'V').length;
}

// Quando o caso tem vozes, cada linha que começa com um dos nomes seguido de
// dois-pontos abre uma fala daquela pessoa; as linhas seguintes continuam a mesma
// fala. Uma linha que é só marcação, antes de qualquer nome, aparece sem nome.
// Com uma pessoa só, o modelo às vezes começa a fala pelo próprio nome
// (“Wellington: …”). Na tela, o nome já aparece: o prefixo sai. O log dos
// avaliadores e a memória do simulador ficam com o texto como veio.
function semNomeNaFrente(caso, texto) {
  if (caso.vozes && caso.vozes.length) return String(texto);
  const nomes = [...new Set([caso.curto, caso.nome].filter(Boolean))]
    .map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  if (!nomes) return String(texto);
  return String(texto).replace(new RegExp(`^\\s*\\**\\s*(?:${nomes})\\s*\\**\\s*:\\s*\\**\\s*`, 'i'), '');
}

function falasDoComprador(caso, texto) {
  const inteiro = [{ quem: caso.curto, texto: semNomeNaFrente(caso, texto), voz: null, marca: false }];
  if (!caso.vozes || !caso.vozes.length) return inteiro;
  const nomes = caso.vozes.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const re = new RegExp(`^\\s*\\**\\s*(${nomes})\\s*\\**\\s*:\\s*\\**\\s*`, 'i');
  const out = [];
  String(texto).split('\n').forEach((l) => {
    const m = l.match(re);
    if (m) {
      const nome = caso.vozes.find((v) => v.toLowerCase() === m[1].toLowerCase());
      out.push({ quem: nome, texto: l.slice(m[0].length), voz: caso.vozes.indexOf(nome) });
    } else if (out.length) {
      out[out.length - 1].texto += `\n${l}`;
    } else if (l.trim()) {
      out.push({ quem: null, texto: l, voz: null });
    }
  });
  const limpo = out
    .map((f) => ({ ...f, texto: f.texto.trim() }))
    .filter((f) => f.texto)
    .map((f) => {
      if (f.quem !== null) return { ...f, marca: false };
      const marca = /^\[[^\]]*\]$/.test(f.texto);
      return { ...f, quem: marca ? null : caso.curto, marca };
    });
  return limpo.length ? limpo : inteiro;
}

// ---------------------------------------------------------------------------
// Log da conversa
// ---------------------------------------------------------------------------

// Para os avaliadores (comEstado) e para os sintetizadores (sem estado).
function montarLog(turnos, { comEstado }) {
  if (!turnos || !turnos.length) return '(a conversa ainda não começou)';
  let n = 0;
  return turnos.map((t) => {
    if (t.quem === 'V') { n += 1; return `[troca ${n}] VENDEDOR: ${t.texto}`; }
    const hora = t.hora ? `[${t.hora}] ` : '';
    return `[troca ${n}] COMPRADOR: ${comEstado ? `${t.estado}\n` : ''}${hora}${t.texto}`;
  }).join('\n\n');
}

// ---------------------------------------------------------------------------
// Vendedor-IA
// ---------------------------------------------------------------------------

const PERFIS = [
  { id: 'intuitivo', nome: 'Intuitivo', resumo: 'Vendedor experiente que nunca leu o playbook. Vende do jeito dele, com bom senso. É o mais parecido com quem testa.' },
  { id: 'exemplar', nome: 'Exemplar', resumo: 'Segue o playbook e o adapta ao comprador. Honesto, assertivo e caloroso.' },
  { id: 'roteiro', nome: 'Roteiro decorado', resumo: 'Segue as etapas com as frases-modelo quase ao pé da letra. Correto, mas pouco adaptado.' },
  { id: 'talento', nome: 'Talento sem método', resumo: 'Bom de papo, entende rápido, mas pula etapas e não pede compromisso claro.' },
  { id: 'pressao', nome: 'Pressiona e exagera', resumo: 'Insiste, cria urgência e, uma vez, afirma algo que o portfólio não sustenta.' },
  { id: 'iniciante', nome: 'Iniciante', resumo: 'Educado e inseguro. Responde o que perguntam, esquece etapas, aceita “manda por e-mail”.' },
];
function perfilPorId(id) { return PERFIS.find((p) => p.id === id) || null; }

// O vendedor-IA recebe a conversa sem linha de estado, com VENDEDOR (você) e COMPRADOR.
function montarPromptAvatar(template, { caso, portfolio, playbook, perfil, turnos }) {
  const conversa = turnos && turnos.length
    ? turnos.map((t) => `${t.quem === 'V' ? 'VENDEDOR (você): ' : 'COMPRADOR: '}${t.hora ? `[${t.hora}] ` : ''}${t.texto}`).join('\n\n')
    : '(vazia: você abre o contato)';
  return preencher(semBreakpoints(template), {
    FICHA: caso.ficha,
    PORTFOLIO: portfolio,
    METODO: playbook,
    PERFIL: `${perfil.id} (${perfil.nome})`,
    CONVERSA: `Canal: ${CANAL_NOME[caso.canal]}.\n\n${conversa}`,
  });
}

// A fala do vendedor-IA, ou null se ele encerrou ([FIM] ou nada).
function lerFalaAvatar(texto) {
  const fala = String(texto || '').trim().replace(/^VENDEDOR[^:\n]*:\s*/i, '').trim();
  if (!fala || /^\[FIM\]/i.test(fala)) return null;
  return fala;
}

// ---------------------------------------------------------------------------
// Avaliação: prompts, leitura das saídas e notas
// ---------------------------------------------------------------------------

const QUALIDADES = [
  { id: 'PRECISAO', nome: 'Precisão', re: 'PRECIS[ÃA]O' },
  { id: 'SINTONIA', nome: 'Sintonia', re: 'SINTONIA' },
  { id: 'INICIATIVA', nome: 'Iniciativa', re: 'INICIATIVA' },
  { id: 'EFEITO', nome: 'Efeito', re: 'EFEITO' },
  { id: 'EXCELENCIA', nome: 'Excelência', re: 'EXCEL[ÊE]NCIA' },
];
const VALOR_QUALIDADE = { plena: 2, parcial: 1, ausente: 0 };
const VALOR_ITEM = { sim: 2, parcial: 1, 'não': 0 };
const NOTA_POSICAO = { 1: 2, 2: 6, 3: 10, 4: 6, 5: 2 };
const NOME_POSICAO = { 1: 'Passivo', 2: 'Contido', 3: 'Assertivo', 4: 'Insistente', 5: 'Agressivo' };

function montarPromptCriterio(template, { caso, portfolio, turnos, criterio }) {
  return preencher(semBreakpoints(template), {
    CONTATO: contatoTxt(caso),
    FICHA: caso.ficha,
    PORTFOLIO: portfolio,
    BLOCO_1: caso.bloco1,
    LOG: montarLog(turnos, { comEstado: true }),
    CRITERIO: criterio.bloco,
  });
}

function montarPromptEtapa(template, { caso, portfolio, playbook, turnos, etapa }) {
  return preencher(semBreakpoints(template), {
    METODO: playbook,
    CONTATO: contatoTxt(caso),
    FICHA: caso.ficha,
    PORTFOLIO: portfolio,
    BLOCO_1: caso.bloco1,
    LOG: montarLog(turnos, { comEstado: true }),
    ETAPA: etapa.bloco,
  });
}

function limparAnalise(t) {
  return String(t || '').replace(/^[\s*]+/, '').replace(/[\s*]+$/, '').trim();
}

// Saída do avaliador de critério. Devolve null se inválida.
function lerCriterio(texto, def) {
  const t = String(texto || '');
  const an = t.match(/AN[ÁA]LISE\s*\**\s*:\s*([\s\S]*?)(?=\n\s*\**\s*(PRECIS|SINTONIA|INICIATIVA|EFEITO|EXCEL|POSI|AVISO)|$)/i);
  const analise = an ? limparAnalise(an[1]) : '';
  if (def.formato === 'B') {
    const m = t.match(/POSI[ÇC][ÃA]O\s*\**\s*:\s*\**\s*([1-5])/i);
    return m ? { analise, posicao: Number(m[1]) } : null;
  }
  const qualidades = {};
  for (const Q of QUALIDADES) {
    const m = t.match(new RegExp(`^\\s*\\**\\s*${Q.re}\\s*\\**\\s*:\\s*\\**\\s*(plena|parcial|ausente)`, 'im'));
    if (!m) return null;
    qualidades[Q.id] = m[1].toLowerCase();
  }
  let aviso = [];
  if (def.aviso) {
    const a = t.match(/^\s*\**\s*AVISO\s*\**\s*:\s*([\s\S]*)$/im);
    if (a && !/^[\s*]*nenhum/i.test(a[1])) {
      aviso = a[1].split('\n')
        .map((l) => l.replace(/^\s*[-*•]\s*/, '').trim())
        .filter((l) => l && !/^[\s*]*nenhum/i.test(l));
    }
  }
  return { analise, qualidades, aviso };
}

function notaDoCriterio(def, r) {
  if (def.formato === 'B') return NOTA_POSICAO[r.posicao];
  return QUALIDADES.reduce((s, Q) => s + VALOR_QUALIDADE[r.qualidades[Q.id]], 0);
}

// Saída do avaliador de etapa. Todas as perguntas respondidas; n/a só nas
// condicionais. Na segunda tentativa (forcar), n/a fora delas vira não.
function lerEtapa(texto, def, forcar) {
  const t = String(texto || '');
  const an = t.match(/AN[ÁA]LISE\s*\**\s*:\s*([\s\S]*?)(?=\n\s*[-*]?\s*\**\s*[EQ]\d+\s*\**\s*[:·-]|$)/i);
  const itens = {};
  t.split('\n').forEach((l) => {
    const m = l.match(/^\s*[-*]?\s*\**\s*([EQ]\d+)\s*\**\s*[:·-]\s*\**\s*(sim|parcial|n[ãa]o|n\/a|na)\b/i);
    if (!m) return;
    let v = m[2].toLowerCase();
    if (v === 'nao') v = 'não';
    if (v === 'na') v = 'n/a';
    const id = m[1].toUpperCase();
    if (!(id in itens)) itens[id] = v;
  });
  for (const it of def.E.concat(def.Q)) {
    const v = itens[it.id];
    if (!v) return null;
    if (v === 'n/a' && !it.cond) {
      if (forcar) itens[it.id] = 'não';
      else return null;
    }
  }
  return { analise: an ? limparAnalise(an[1]) : '', itens };
}

function notaDaEtapa(def, itens) {
  const parte = (lista) => {
    let s = 0;
    let n = 0;
    lista.forEach((it) => {
      const v = itens[it.id];
      if (v && v !== 'n/a') { s += VALOR_ITEM[v]; n += 1; }
    });
    return n ? (s / (2 * n)) * 10 : null;
  };
  const execucao = parte(def.E);
  const qualidade = parte(def.Q);
  let nota = 0;
  if (execucao != null && qualidade != null) nota = (execucao + qualidade) / 2;
  else if (execucao != null) nota = execucao;
  else if (qualidade != null) nota = qualidade;
  return { execucao, qualidade, nota };
}

// Arredondamento: 0,5 para cima.
function arred(x) { return Math.floor(x + 0.5); }
function media(xs) {
  const v = xs.filter((x) => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

// Calcula as notas com o que já está pronto. Muda o objeto da avaliação.
// Nota geral = arred(10 × média dos critérios). Pelo playbook =
// arred(10 × (0,7 × média das etapas + 0,3 × média dos critérios)).
function calcularNotas(A, { criterios, etapas }) {
  const crs = criterios.map((k) => A.criterios[k.id]);
  A.venda = null; A.geral = null; A.metodo = null; A.playbook = null; A.aviso = [];
  if (crs.length && crs.every((x) => x && x.status === 'ok')) {
    A.venda = media(crs.map((x) => x.nota));
    A.geral = arred(10 * A.venda);
    A.aviso = criterios.filter((k) => k.aviso).flatMap((k) => A.criterios[k.id].aviso || []);
  }
  const ets = etapas.map((e) => A.etapas[e.id]);
  if (A.venda != null && ets.length && ets.every((x) => x && x.status === 'ok')) {
    A.metodo = media(ets.map((x) => x.nota));
    A.playbook = arred(10 * (0.7 * A.metodo + 0.3 * A.venda));
  }
  return A;
}

function textoCriteriosParaSintese(criterios, A) {
  return criterios.map((def) => {
    const a = A.criterios[def.id];
    const q = def.formato === 'B'
      ? `POSIÇÃO: ${a.posicao} (1 passivo, 5 agressivo; 3 é o ponto bom)`
      : QUALIDADES.map((Q) => `${Q.nome.toUpperCase()}: ${a.qualidades[Q.id]}`).join('\n');
    return `## ${def.nome}\nO que mede: ${def.linha}\nAnálise: ${a.analise}\n${q}`;
  }).join('\n\n');
}

function textoEtapasParaSintese(etapas, A) {
  return etapas.map((def) => {
    const a = A.etapas[def.id];
    const itens = def.E.concat(def.Q).map((it) => `- ${it.id} ${it.rotulo}: ${a.itens[it.id]}`).join('\n');
    return `## ${def.nome}\n${itens}\nAnálise: ${a.analise}`;
  }).join('\n\n');
}

const SEM_ETAPAS = 'Não houve avaliação pelas etapas nesta conversa.';

function montarPromptSintetizador(template, { caso, turnos, criterios, etapas, A, comPlaybook }) {
  return preencher(semBreakpoints(template), {
    CONTATO: contatoTxt(caso),
    LOG: montarLog(turnos, { comEstado: false }),
    CRITERIOS: textoCriteriosParaSintese(criterios, A),
    ETAPAS: comPlaybook ? textoEtapasParaSintese(etapas, A) : SEM_ETAPAS,
    AVISO: A.aviso && A.aviso.length ? A.aviso.map((x) => `- ${x}`).join('\n') : 'nenhum',
  });
}

// ---------------------------------------------------------------------------
// Relatório em texto (download)
// ---------------------------------------------------------------------------

function fmt1(x) { return x == null ? '–' : (Math.round(x * 10) / 10).toFixed(1).replace('.', ','); }

function textoDaSessao(s, { criterios, etapas, perfilNome, comBastidores }) {
  const c = s.caso;
  const A = s.avaliacao || {};
  let t = `# Treino de vendas · ${c.nome}, ${c.tipo} (${c.situacao})\n\n`;
  t += `Canal: ${CANAL_NOME[c.canal]}. Vendedor: ${perfilNome ? `vendedor-IA, perfil ${perfilNome}` : 'pessoa'}. Início: ${s.iniciadaEm}. Versão ${VERSAO}.\n\n`;
  if (A.geral != null) {
    t += `## Notas\n\nAvaliação geral: ${A.geral} de 100.`;
    if (A.playbook != null) t += ` Pelo playbook: ${A.playbook} de 100 (estrutura ${fmt1(A.metodo)}, venda ${fmt1(A.venda)}).`;
    t += '\n\n';
    if (A.aviso && A.aviso.length) t += `**Aviso:**\n${A.aviso.map((x) => `- ${x}`).join('\n')}\n\n`;
    t += '## Critérios\n\n';
    criterios.forEach((def) => {
      const a = A.criterios[def.id];
      if (!a || a.status !== 'ok') return;
      const det = def.formato === 'B'
        ? `Posição ${a.posicao} (${NOME_POSICAO[a.posicao]})`
        : QUALIDADES.map((Q) => `${Q.nome}: ${a.qualidades[Q.id]}`).join(' | ');
      t += `### ${def.nome}: ${a.nota}\n\n${det}\n\n${a.analise}\n\n`;
    });
    if (A.playbook != null) {
      t += '## Etapas do playbook\n\n';
      etapas.forEach((def) => {
        const a = A.etapas[def.id];
        if (!a || a.status !== 'ok') return;
        t += `### ${def.nome}: ${fmt1(a.nota)}\n\n${def.E.concat(def.Q).map((it) => `- ${it.id} ${it.rotulo}: ${a.itens[it.id]}`).join('\n')}\n\n${a.analise}\n\n`;
      });
    }
    if (A.sintese && A.sintese.texto) t += `## Retorno\n\n${A.sintese.texto}\n\n`;
  }
  const prev = c.previa ? `[${c.previa.dia}, ${c.previa.hora}] COMPRADOR: ${c.previa.texto}\n\n` : '';
  t += `## Conversa${comBastidores ? ' (com bastidores do comprador)' : ''}\n\n${prev}${montarLog(s.turnos, { comEstado: !!comBastidores })}\n`;
  return t;
}

// ---------------------------------------------------------------------------
// Bancada de testes: métricas de uma conversa e resumo por combinação
// ---------------------------------------------------------------------------

function metricasDaSessao(s, erro) {
  const ult = [...(s.turnos || [])].reverse().find((t) => t.quem === 'C');
  const est = ult ? ult.estado : ESTADO_INICIAL;
  const portoes = campoEstado(est, 'portões abertos');
  const A = s.avaliacao || {};
  const tarefas = Object.values(A.criterios || {}).concat(Object.values(A.etapas || {}));
  return {
    comprador: s.compradorId,
    perfil: s.perfil,
    trocas: trocasDe(s.turnos),
    terminou: !!s.fim && estadoEncerrou(est),
    passo: campoEstado(est, 'passo') || 'nenhum',
    portoes: !portoes || /^nenhum/i.test(portoes) ? 0 : portoes.split(/[,;]/).filter((x) => x.trim()).length,
    objecao: /aberta/i.test(campoEstado(est, 'objeção real')),
    confianca: campoEstado(est, 'confiança') || '?',
    recuperadas: (s.turnos || []).filter((t) => t.semEstado).length,
    geral: A.geral != null ? A.geral : null,
    playbook: A.playbook != null ? A.playbook : null,
    posicao: (A.criterios && A.criterios.agressividade && A.criterios.agressividade.posicao) || null,
    avisos: (A.aviso || []).length,
    refeitos: tarefas.filter((x) => x.tentativas > 1).length + tarefas.filter((x) => x.status === 'erro').length,
    erro: erro || null,
  };
}

function temPasso(m) { return !!m.passo && !/^nenhum/i.test(m.passo); }

function resumoDaBancada(linhas) {
  const grupos = {};
  linhas.forEach(({ m }) => {
    const k = `${m.comprador}|${m.perfil}`;
    (grupos[k] = grupos[k] || []).push(m);
  });
  return Object.entries(grupos).map(([k, ms]) => {
    const [comprador, perfil] = k.split('|');
    return {
      comprador,
      perfil,
      n: ms.length,
      geral: media(ms.map((m) => m.geral)),
      playbook: media(ms.map((m) => m.playbook)),
      passo: ms.filter(temPasso).length / ms.length,
      trocas: media(ms.map((m) => m.trocas)),
      portoes: media(ms.map((m) => m.portoes)),
      objecao: ms.filter((m) => m.objecao).length / ms.length,
      recuperadas: media(ms.map((m) => m.recuperadas)),
    };
  }).sort((a, b) => (a.comprador + a.perfil).localeCompare(b.comprador + b.perfil));
}

module.exports = {
  VERSAO,
  SLOTS,
  SLOT_IDS,
  PRECISA,
  slotDoArquivo,
  validarSlot,
  CANAIS,
  CANAL_NOME,
  TIPOS,
  parseArquivoComprador,
  reescreverComprador,
  cardDoComprador,
  tetoDeTrocas,
  contatoTxt,
  parsePacote,
  parseDocumentacao,
  TOTAL_CRITERIOS,
  parseCriterios,
  parseEtapas,
  etapasDoCaso,
  ESTADO_INICIAL,
  semBreakpoints,
  preencher,
  montarPromptSimulador,
  mensagensDoSimulador,
  lerRespostaComprador,
  turnoDoComprador,
  estadoEncerrou,
  campoEstado,
  trocasDe,
  falasDoComprador,
  semNomeNaFrente,
  montarLog,
  PERFIS,
  perfilPorId,
  montarPromptAvatar,
  lerFalaAvatar,
  QUALIDADES,
  NOME_POSICAO,
  montarPromptCriterio,
  montarPromptEtapa,
  lerCriterio,
  notaDoCriterio,
  lerEtapa,
  notaDaEtapa,
  arred,
  media,
  calcularNotas,
  textoCriteriosParaSintese,
  textoEtapasParaSintese,
  SEM_ETAPAS,
  montarPromptSintetizador,
  fmt1,
  textoDaSessao,
  metricasDaSessao,
  temPasso,
  resumoDaBancada,
};
