require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { DATA_DIR } = require('./paths');
const errorLog = require('./error-log');
const vendas = require('./vendas');
const motor = require('./motor');
const equipe = require('./equipe');

const app = express();
app.set('trust proxy', 1);

// --- Segurança básica (mesma política do all_OS, sem o Turnstile) ---
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      'default-src': ["'self'"],
      'base-uri': ["'self'"],
      'object-src': ["'none'"],
      'frame-ancestors': ["'none'"],
      'form-action': ["'self'"],
      'script-src': ["'self'"],
      'script-src-attr': ["'none'"],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
      'img-src': ["'self'", 'data:', 'blob:'],
      'connect-src': ["'self'"],
      'worker-src': ["'self'"],
      'manifest-src': ["'self'"],
      'upgrade-insecure-requests': [],
    },
  },
  crossOriginEmbedderPolicy: false,
  xFrameOptions: { action: 'deny' },
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: false },
}));
if (process.env.NODE_ENV !== 'production') {
  app.use(cors({ origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] }));
}
// O pacote completo tem perto de 200 KB: o teto cobre ele com folga.
app.use(express.json({ limit: '2mb' }));

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error('[FATAL] JWT_SECRET ausente ou curto demais (mínimo 32 chars).');
  console.error('         Gere com: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"');
  process.exit(1);
}
const TOKEN_TTL = '7d';
const BCRYPT_ROUNDS = 10;

function clientIp(req) {
  const cf = req.headers['cf-connecting-ip'];
  const raw = (typeof cf === 'string' && cf.trim()) ? cf.trim() : (req.ip || '');
  if (raw.startsWith('::ffff:') && raw.includes('.')) return raw.slice(7);
  return raw;
}

const SKIP_RATE_LIMIT = process.env.NODE_ENV === 'test';
const noop = (req, res, next) => next();
const loginLimiter = SKIP_RATE_LIMIT ? noop : rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => clientIp(req) || 'desconhecido',
  skipSuccessfulRequests: true,
  message: { error: 'Muitas tentativas. Tente novamente em alguns minutos.' },
});
// Cada mensagem custa uma chamada de IA: teto por usuário contra clique em rajada.
const iaLimiter = SKIP_RATE_LIMIT ? noop : rateLimit({
  windowMs: 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.user ? `u:${req.user.id}` : clientIp(req) || 'desconhecido'),
  message: { error: 'Muitas mensagens em pouco tempo. Espere um instante.' },
});

// --- Arquivos JSON no DATA_DIR (o mesmo esquema do all_OS) ---
fs.mkdirSync(DATA_DIR, { recursive: true });

function readJSON(file, fallback = []) {
  const p = path.join(DATA_DIR, file);
  if (!fs.existsSync(p)) return fallback;
  return JSON.parse(fs.readFileSync(p, 'utf-8'));
}

// Escrita atômica: .tmp + rename. Um processo que cai no meio nunca deixa JSON pela metade.
function writeJSON(file, data) {
  const dest = path.join(DATA_DIR, file);
  const tmp = `${dest}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, dest);
}

// Fila de promessas por arquivo: serializa "lê → altera → grava" dentro do
// processo. Por isso o serviço roda numa instância só. Chamadas de IA ficam FORA
// do lock; o lock cobre só o trecho curto de regravar.
const fileLocks = new Map();
async function withFileLock(file, fn) {
  const prev = fileLocks.get(file) || Promise.resolve();
  let release;
  const next = new Promise((r) => (release = r));
  fileLocks.set(file, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (fileLocks.get(file) === next) fileLocks.delete(file);
  }
}

function registrarErro(req, err, where, { status = 500, extra = null } = {}) {
  let entry;
  try {
    entry = errorLog.buildErrorEntry({ err, req, where, status, extra, ip: clientIp(req || { headers: {} }) });
    writeJSON(errorLog.ERROR_LOG_FILE, errorLog.appendError(readJSON(errorLog.ERROR_LOG_FILE), entry));
  } catch (e) {
    console.error('[error-log] não consegui registrar o erro:', e && e.message);
    if (!entry) return errorLog.newErrorId();
  }
  console.error(`[${entry.where}] ${entry.id}:`, (err && err.message) || err);
  return entry.id;
}
// Mensagem genérica + código. Nunca devolve err.message ao usuário.
function falhou(req, err, where, { status = 500, message, extra } = {}) {
  return errorLog.userFacingError(registrarErro(req, err, where, { status, extra }), message);
}

const USERS = 'users.json';
const COUNTERS = 'counters.json';
const SESSOES = 'sessoes.json';
const BANCADA = 'bancada.json';

const ROLES = ['admin', 'vendedor'];

// IDs nunca reaproveitados (lição do all_OS: reusar id vazava histórico da conta
// excluída para a nova). O próximo id mora em counters.json.
function proximoIdDeConta(users) {
  const c = readJSON(COUNTERS, {});
  const maior = users.reduce((m, u) => Math.max(m, Number(u.id) || 0), 0);
  const id = Math.max(Number(c.nextUserId) || 1, maior + 1);
  writeJSON(COUNTERS, { ...c, nextUserId: id + 1 });
  return String(id);
}

function seedAdmin() {
  if (fs.existsSync(path.join(DATA_DIR, USERS))) return;
  const senha = process.env.ADMIN_INITIAL_PASSWORD;
  if (!senha || senha.length < 12) {
    console.error('[FATAL] ADMIN_INITIAL_PASSWORD ausente ou curta demais (mínimo 12 chars).');
    process.exit(1);
  }
  const admin = {
    id: '1', username: 'admin', usernameLower: 'admin', name: 'Gestor', role: 'admin',
    passwordHash: bcrypt.hashSync(senha, BCRYPT_ROUNDS), tokenVersion: 0, criadoEm: new Date().toISOString(),
  };
  writeJSON(USERS, [admin]);
  writeJSON(COUNTERS, { nextUserId: 2 });
  console.log('[auth] users.json criado. Login: admin / <ADMIN_INITIAL_PASSWORD>');
}
seedAdmin();

function publicUser(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role };
}

function signToken(u) {
  return jwt.sign({ id: u.id, role: u.role, tv: u.tokenVersion || 0 }, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Sessão expirada. Entre de novo.' });
  try {
    const p = jwt.verify(token, JWT_SECRET);
    const u = readJSON(USERS).find((x) => x.id === p.id);
    if (!u || (u.tokenVersion || 0) !== p.tv) return res.status(401).json({ error: 'Sessão expirada. Entre de novo.' });
    req.user = u;
    next();
  } catch {
    return res.status(401).json({ error: 'Sessão expirada. Entre de novo.' });
  }
}
function soAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Acesso restrito ao gestor.' });
  next();
}
const ehAdmin = (u) => u && u.role === 'admin';

app.post('/api/login', loginLimiter, async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const u = readJSON(USERS).find((x) => x.usernameLower === username);
  // Compara mesmo sem usuário, para o tempo de resposta não revelar quem existe.
  const ok = await bcrypt.compare(password, u ? u.passwordHash : '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
  if (!u || !ok) return res.status(401).json({ error: 'Usuário ou senha incorretos.' });
  res.json({ token: signToken(u), user: publicUser(u) });
});

app.get('/api/me', auth, (req, res) => res.json(publicUser(req.user)));

// --- Administração de contas (gestor) ---
app.get('/api/admin/usuarios', auth, soAdmin, (req, res) => {
  res.json(readJSON(USERS).map((u) => ({ ...publicUser(u), criadoEm: u.criadoEm })));
});

app.post('/api/admin/usuarios', auth, soAdmin, async (req, res) => {
  const username = String(req.body?.username || '').trim();
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const password = String(req.body?.password || '');
  const role = ROLES.includes(req.body?.role) ? req.body.role : 'vendedor';
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) {
    return res.status(400).json({ error: 'Usuário: 3 a 30 caracteres (letras, números, ponto, hífen ou sublinhado).' });
  }
  if (!name) return res.status(400).json({ error: 'Informe o nome.' });
  if (password.length < 8) return res.status(400).json({ error: 'A senha precisa de pelo menos 8 caracteres.' });
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  try {
    const novo = await withFileLock(USERS, () => {
      const users = readJSON(USERS);
      if (users.some((u) => u.usernameLower === username.toLowerCase())) return null;
      const u = {
        id: proximoIdDeConta(users), username, usernameLower: username.toLowerCase(), name, role,
        passwordHash, tokenVersion: 0, criadoEm: new Date().toISOString(),
      };
      users.push(u);
      writeJSON(USERS, users);
      return u;
    });
    if (!novo) return res.status(409).json({ error: 'Já existe uma conta com esse usuário.' });
    res.status(201).json(publicUser(novo));
  } catch (err) {
    res.status(500).json(falhou(req, err, 'admin/criar-conta'));
  }
});

app.put('/api/admin/usuarios/:id/senha', auth, soAdmin, async (req, res) => {
  const password = String(req.body?.password || '');
  if (password.length < 8) return res.status(400).json({ error: 'A senha precisa de pelo menos 8 caracteres.' });
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const ok = await withFileLock(USERS, () => {
    const users = readJSON(USERS);
    const u = users.find((x) => x.id === req.params.id);
    if (!u) return false;
    u.passwordHash = passwordHash;
    u.tokenVersion = (u.tokenVersion || 0) + 1; // derruba as sessões abertas dessa conta
    writeJSON(USERS, users);
    return true;
  });
  if (!ok) return res.status(404).json({ error: 'Conta não encontrada.' });
  res.json({ ok: true });
});

app.delete('/api/admin/usuarios/:id', auth, soAdmin, async (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'Você não pode excluir a própria conta.' });
  const ok = await withFileLock(USERS, () => {
    const users = readJSON(USERS);
    const resto = users.filter((u) => u.id !== req.params.id);
    if (resto.length === users.length) return false;
    writeJSON(USERS, resto);
    return true;
  });
  if (!ok) return res.status(404).json({ error: 'Conta não encontrada.' });
  res.json({ ok: true });
});

// ===========================================================================
// Prompts e compradores: moram no volume (DATA_DIR/prompts), nunca no repositório
// ===========================================================================

const PROMPTS_DIR = path.join(DATA_DIR, 'prompts');
const COMPRADORES_DIR = path.join(PROMPTS_DIR, 'compradores');
const BACKUP_DIR = path.join(PROMPTS_DIR, 'backup');
const PROMPTS_META = 'prompts-meta.json';
fs.mkdirSync(COMPRADORES_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

function metaPrompts() { return readJSON(PROMPTS_META, {}); }

// Grava o arquivo novo guardando o anterior em backup/.
function gravarPromptComBackup(destino, conteudo, rotuloBackup) {
  if (fs.existsSync(destino)) {
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(destino, path.join(BACKUP_DIR, `${rotuloBackup}-${ts}.md`));
  }
  const tmp = `${destino}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, conteudo);
  fs.renameSync(tmp, destino);
}

// Em desenvolvimento, semeia o volume a partir de .prompts/ (fora do git). Um
// arquivo é semeado quando falta, ou quando o que está lá também veio da semente
// mas de outro arquivo (uma versão nova do pacote). O que o gestor subiu pelo
// painel nunca é sobrescrito.
(function semearPromptsLocais() {
  const origem = process.env.PROMPTS_SEED_DIR
    ? path.resolve(process.env.PROMPTS_SEED_DIR)
    : path.join(__dirname, '..', '.prompts');
  if (process.env.NODE_ENV === 'test' || !fs.existsSync(origem)) return;
  const meta = metaPrompts();
  let mudou = false;
  const semear = (chave, de, para, nomeArquivo) => {
    const m = meta[chave];
    const precisa = !fs.existsSync(para) || (m && m.por === 'semente' && m.nomeArquivo !== nomeArquivo);
    if (!precisa) return;
    gravarPromptComBackup(para, fs.readFileSync(de, 'utf-8'), chave.replace(':', '-'));
    meta[chave] = { nomeArquivo, enviadoEm: new Date().toISOString(), por: 'semente' };
    mudou = true;
    console.log(`[prompts] semeado de .prompts/: ${nomeArquivo}`);
  };
  const arquivos = fs.readdirSync(origem).filter((f) => f.endsWith('.md')).sort();
  for (const f of arquivos) {
    const slot = vendas.slotDoArquivo(f);
    if (!slot) continue;
    const conteudo = fs.readFileSync(path.join(origem, f), 'utf-8');
    if (vendas.validarSlot(slot, conteudo)) { console.warn(`[prompts] ignorado na semente (inválido): ${f}`); continue; }
    semear(slot, path.join(origem, f), path.join(PROMPTS_DIR, `${slot}.md`), f);
  }
  const origemC = path.join(origem, 'compradores');
  if (fs.existsSync(origemC)) {
    for (const f of fs.readdirSync(origemC).filter((x) => x.endsWith('.md')).sort()) {
      const { comprador } = vendas.parseArquivoComprador(fs.readFileSync(path.join(origemC, f), 'utf-8'));
      if (comprador) semear(`comprador:${comprador.id}`, path.join(origemC, f), path.join(COMPRADORES_DIR, `${comprador.id}.md`), f);
    }
  }
  if (mudou) writeJSON(PROMPTS_META, meta);
}());

function lerPrompt(slot) {
  const p = path.join(PROMPTS_DIR, `${slot}.md`);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf-8') : null;
}

// Todos os prompts de uma vez, já com critérios e etapas lidos. Um envio no
// meio de uma avaliação não mistura versões: cada avaliação lê uma vez.
function lerPrompts() {
  const P = {};
  for (const s of vendas.SLOTS) P[s.id] = lerPrompt(s.id);
  P.criterios_ = P.criterios && !vendas.validarSlot('criterios', P.criterios) ? vendas.parseCriterios(P.criterios) : [];
  P.etapas_ = P.etapas && !vendas.validarSlot('etapas', P.etapas) ? vendas.parseEtapas(P.etapas) : [];
  return P;
}

function promptsFaltando(qual, P = lerPrompts()) {
  return vendas.PRECISA[qual].filter((s) => !P[s] || vendas.validarSlot(s, P[s]));
}

function listarCompradores() {
  return fs.readdirSync(COMPRADORES_DIR)
    .filter((f) => f.endsWith('.md'))
    .map((f) => vendas.parseArquivoComprador(fs.readFileSync(path.join(COMPRADORES_DIR, f), 'utf-8')).comprador)
    .filter(Boolean)
    .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome));
}

function compradorPorId(id) {
  if (!/^[a-z0-9-]{2,40}$/.test(String(id || ''))) return null;
  const p = path.join(COMPRADORES_DIR, `${id}.md`);
  if (!fs.existsSync(p)) return null;
  return vendas.parseArquivoComprador(fs.readFileSync(p, 'utf-8')).comprador || null;
}

app.get('/api/compradores', auth, (req, res) => {
  res.json(listarCompradores().map(vendas.cardDoComprador));
});

app.get('/api/compradores/:id', auth, (req, res) => {
  const c = compradorPorId(req.params.id);
  if (!c) return res.status(404).json({ error: 'Comprador não encontrado.' });
  res.json({ ...vendas.cardDoComprador(c), ficha: c.ficha });
});

// O que o vendedor pode ler: portfólio, playbook, critérios e etapas (sem os
// blocos dos avaliadores), os perfis do vendedor-IA e o que já está pronto.
app.get('/api/materiais', auth, (req, res) => {
  const P = lerPrompts();
  res.json({
    portfolio: P.portfolio || '',
    playbook: P.playbook || '',
    criterios: P.criterios_.map(({ id, nome, definicao, formato }) => ({ id, nome, definicao, formato })),
    etapas: P.etapas_.map(({ id, nome, lembrete, contatos }) => ({ id, nome, lembrete, contatos })),
    perfis: vendas.PERFIS,
    prontos: {
      conversa: !promptsFaltando('conversa', P).length,
      avatar: !promptsFaltando('avatar', P).length,
      avaliacao: !promptsFaltando('avaliacao', P).length,
      playbook: !promptsFaltando('playbook', P).length,
    },
  });
});

// --- Administração dos prompts (gestor) ---
async function registrarMeta(chave, info) {
  await withFileLock(PROMPTS_META, () => {
    const m = metaPrompts();
    if (info) m[chave] = info; else delete m[chave];
    writeJSON(PROMPTS_META, m);
  });
}
function infoDoUpload(req, nomeArquivo) {
  const nome = String(nomeArquivo || req.body?.nomeArquivo || '').slice(0, 120) || null;
  return { nomeArquivo: nome, enviadoEm: new Date().toISOString(), por: req.user.username };
}

// Situação de tudo: o que está carregado e o que falta. Não devolve o conteúdo.
app.get('/api/admin/prompts', auth, soAdmin, (req, res) => {
  const meta = metaPrompts();
  const P = lerPrompts();
  res.json({
    slots: vendas.SLOTS.map((s) => ({
      id: s.id, nome: s.nome, descricao: s.descricao, opcional: !!s.opcional,
      carregado: !!P[s.id],
      tamanho: P[s.id] ? P[s.id].length : 0,
      problema: P[s.id] ? vendas.validarSlot(s.id, P[s.id]) : null,
      ...(meta[s.id] || {}),
    })),
    compradores: listarCompradores().map((c) => ({
      ...vendas.cardDoComprador(c), ...(meta[`comprador:${c.id}`] || {}),
    })),
    faltando: {
      conversa: promptsFaltando('conversa', P),
      avatar: promptsFaltando('avatar', P),
      avaliacao: promptsFaltando('avaliacao', P),
      playbook: promptsFaltando('playbook', P),
    },
  });
});

// Upload: o navegador lê o .md e manda o texto. Valida antes de gravar.
app.put('/api/admin/prompts/:slot', auth, soAdmin, async (req, res) => {
  const slot = req.params.slot;
  if (!vendas.SLOT_IDS.includes(slot)) return res.status(404).json({ error: 'Prompt desconhecido.' });
  const conteudo = String(req.body?.conteudo || '').replace(/\r\n/g, '\n');
  const problema = vendas.validarSlot(slot, conteudo);
  if (problema) return res.status(400).json({ error: problema });
  try {
    gravarPromptComBackup(path.join(PROMPTS_DIR, `${slot}.md`), conteudo, slot);
    await registrarMeta(slot, infoDoUpload(req));
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json(falhou(req, err, 'admin/prompt-upload'));
  }
});

// O pacote completo: um arquivo com todos os prompts entre marcas de início e
// fim. Atualiza cada prompt reconhecido, a ficha e o Bloco 1 dos compradores
// que já existem, e guarda o arquivo inteiro para a Documentação. Tudo ou nada:
// se um arquivo de dentro não passa na validação, nada é gravado.
app.put('/api/admin/pacote', auth, soAdmin, async (req, res) => {
  const conteudo = String(req.body?.conteudo || '').replace(/\r\n/g, '\n');
  const arquivos = vendas.parsePacote(conteudo);
  if (!arquivos.length) return res.status(400).json({ error: 'Não encontrei arquivos no pacote (marcas “===== INÍCIO: nome =====”).' });
  const slots = [];
  const pecas = {};
  const ignorados = [];
  const problemas = [];
  for (const a of arquivos) {
    const slot = vendas.slotDoArquivo(a.nome);
    if (slot && slot !== 'documentacao') {
      const p = vendas.validarSlot(slot, a.conteudo);
      if (p) problemas.push(`${a.nome}: ${p}`); else slots.push({ slot, ...a });
      continue;
    }
    const m = a.nome.match(/^(bloco1|ficha)-([a-z0-9-]+?)-v\d+(?:\.\d+)?\.md$/i);
    if (m) {
      const id = m[2].toLowerCase();
      (pecas[id] = pecas[id] || {})[m[1].toLowerCase() === 'bloco1' ? 'bloco1' : 'ficha'] = a.conteudo;
      continue;
    }
    ignorados.push(a.nome);
  }
  const compradores = [];
  for (const [id, p] of Object.entries(pecas)) {
    const destino = path.join(COMPRADORES_DIR, `${id}.md`);
    if (!fs.existsSync(destino)) { ignorados.push(`${id} (comprador novo: suba o arquivo dele, com o cabeçalho)`); continue; }
    const novo = vendas.reescreverComprador(fs.readFileSync(destino, 'utf-8'), p);
    const lido = novo && vendas.parseArquivoComprador(novo);
    if (!lido || lido.erro) { problemas.push(`${id}: ${(lido && lido.erro) || 'arquivo atual do comprador inválido'}`); continue; }
    compradores.push({ id, nome: lido.comprador.nome, destino, conteudo: novo });
  }
  const pDoc = vendas.validarSlot('documentacao', conteudo);
  if (pDoc) problemas.push(`pacote: ${pDoc}`);
  if (problemas.length) return res.status(400).json({ error: `Nada foi gravado. ${problemas.join(' · ')}` });
  try {
    const nomePacote = String(req.body?.nomeArquivo || 'pacote-completo.md').slice(0, 120);
    for (const s of slots) {
      gravarPromptComBackup(path.join(PROMPTS_DIR, `${s.slot}.md`), s.conteudo, s.slot);
      await registrarMeta(s.slot, infoDoUpload(req, `${s.nome} (do pacote)`));
    }
    for (const c of compradores) {
      gravarPromptComBackup(c.destino, c.conteudo, `comprador-${c.id}`);
      await registrarMeta(`comprador:${c.id}`, infoDoUpload(req, `${nomePacote} (ficha e Bloco 1)`));
    }
    gravarPromptComBackup(path.join(PROMPTS_DIR, 'documentacao.md'), conteudo, 'documentacao');
    await registrarMeta('documentacao', infoDoUpload(req, nomePacote));
    res.json({
      ok: true,
      prompts: slots.map((s) => s.nome),
      compradores: compradores.map((c) => c.nome),
      ignorados,
    });
  } catch (err) {
    res.status(500).json(falhou(req, err, 'admin/pacote-upload'));
  }
});

// Comprador novo ou substituído (o id do cabeçalho decide qual).
app.post('/api/admin/compradores', auth, soAdmin, async (req, res) => {
  const conteudo = String(req.body?.conteudo || '').replace(/\r\n/g, '\n');
  const { comprador, erro } = vendas.parseArquivoComprador(conteudo);
  if (erro) return res.status(400).json({ error: erro });
  try {
    const destino = path.join(COMPRADORES_DIR, `${comprador.id}.md`);
    const substituiu = fs.existsSync(destino);
    gravarPromptComBackup(destino, conteudo, `comprador-${comprador.id}`);
    await registrarMeta(`comprador:${comprador.id}`, infoDoUpload(req));
    res.status(substituiu ? 200 : 201).json({ ok: true, id: comprador.id, nome: comprador.nome, substituiu });
  } catch (err) {
    res.status(500).json(falhou(req, err, 'admin/comprador-upload'));
  }
});

app.delete('/api/admin/compradores/:id', auth, soAdmin, async (req, res) => {
  const c = compradorPorId(req.params.id);
  if (!c) return res.status(404).json({ error: 'Comprador não encontrado.' });
  const destino = path.join(COMPRADORES_DIR, `${c.id}.md`);
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  fs.renameSync(destino, path.join(BACKUP_DIR, `comprador-${c.id}-excluido-${ts}.md`));
  await registrarMeta(`comprador:${c.id}`, null);
  res.json({ ok: true });
});

// --- Documentação (gestor): as partes de leitura do pacote completo ---
// Só o gestor: as decisões descrevem os casos por dentro (o gabarito).
app.get('/api/admin/documentacao', auth, soAdmin, (req, res) => {
  const doc = lerPrompt('documentacao');
  const meta = metaPrompts().documentacao || {};
  res.json({
    docs: doc ? vendas.parseDocumentacao(doc) : [],
    pacote: doc ? { nome: meta.nomeArquivo || 'treino-vendas-aura-completo.md', tamanho: doc.length } : null,
  });
});

app.get('/api/admin/documentacao/pacote', auth, soAdmin, (req, res) => {
  const doc = lerPrompt('documentacao');
  if (!doc) return res.status(404).json({ error: 'O pacote completo ainda não foi enviado.' });
  const meta = metaPrompts().documentacao || {};
  const nome = String(meta.nomeArquivo || 'treino-vendas-aura-completo.md').replace(/\s*\(.*\)$/, '');
  res.json({ nome, texto: doc });
});

// ===========================================================================
// IA
// ===========================================================================

const IA_MODEL = process.env.OPENAI_MODEL || 'gpt-6-luna';
const IA_MODEL_RAPIDO = process.env.OPENAI_MODEL_RAPIDO || IA_MODEL;
function effortDe(env, padrao) {
  return process.env[env] === undefined ? padrao : process.env[env];
}
const EFFORT = {
  simulador: effortDe('SIMULADOR_EFFORT', 'high'),
  avatar: effortDe('AVATAR_EFFORT', 'medium'),
  criterio: effortDe('AVALIADOR_EFFORT', 'high'),
  etapa: effortDe('AVALIADOR_EFFORT', 'high'),
  sintetizador: effortDe('SINTETIZADOR_EFFORT', 'medium'),
};
const EFFORT_RAPIDO = effortDe('RAPIDO_EFFORT', 'low');
// max_completion_tokens cobre raciocínio + fala. Folga larga: se faltar, o
// modelo gasta tudo pensando e devolve texto vazio. Só se paga o que é gerado.
const MAX_TOKENS = { simulador: 6000, avatar: 4000, criterio: 8000, etapa: 8000, sintetizador: 12000 };
// Avaliadores rodando ao mesmo tempo, depois do primeiro (que aquece o cache).
const AVALIACAO_PARALELO = Math.max(1, Number.parseInt(process.env.AVALIACAO_PARALELO, 10) || 4);

let openaiClient = null;
function getOpenAI() {
  if (!process.env.OPENAI_API_KEY) return null;
  if (!openaiClient) {
    const OpenAI = require('openai');
    openaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 180000, maxRetries: 2 });
  }
  return openaiClient;
}
const MODO_DEMONSTRACAO = !process.env.OPENAI_API_KEY;
if (MODO_DEMONSTRACAO) console.warn('[ia] OPENAI_API_KEY ausente: rodando em MODO DEMONSTRAÇÃO (respostas fixas).');
else console.log(`[ia] modelo ${IA_MODEL} (rápido: ${IA_MODEL_RAPIDO}, effort ${EFFORT_RAPIDO || '-'}) · effort ${Object.entries(EFFORT).map(([k, v]) => `${k}=${v || '-'}`).join(' ')}`);

async function chamarOpenAI({ etapa, system, messages, rapido }) {
  const openai = getOpenAI();
  const body = {
    model: rapido ? IA_MODEL_RAPIDO : IA_MODEL,
    max_completion_tokens: MAX_TOKENS[etapa] || 8000,
    messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages],
  };
  const effort = rapido ? EFFORT_RAPIDO : EFFORT[etapa];
  if (effort) body.reasoning_effort = effort;
  const resp = await openai.chat.completions.create(body);
  const u = resp.usage || {};
  console.log(`[ia:${etapa}${rapido ? ':rápido' : ''}] in=${u.prompt_tokens || 0} cached=${u.prompt_tokens_details?.cached_tokens || 0} out=${u.completion_tokens || 0}`);
  return resp.choices?.[0]?.message?.content || '';
}

// Modo demonstração: respostas fixas, no formato certo, para navegar sem custo.
function demoIA({ etapa, messages, contexto }) {
  if (etapa === 'simulador') {
    const troca = messages.filter((m) => m.role === 'user').length;
    const fim = troca >= Math.min(contexto?.maxTrocas || 4, 4) ? 'sim' : 'não';
    const estado = `[ESTADO | troca ${troca} | portões abertos: nenhum | objeção real: escondida | iniciativas: nenhuma | confiança: íntegra | marcação há: ${troca} | sinal há: ${troca} | passo: ${fim === 'sim' ? 'conversa marcada' : 'nenhum'} | desvio: não | fim: ${fim}]`;
    const hora = contexto?.canal === 'whatsapp' ? `[${String(8 + Math.floor(troca / 2)).padStart(2, '0')}:${String((troca * 7) % 60).padStart(2, '0')}] ` : '';
    if (contexto?.vozes) {
      return `${estado}\n${contexto.vozes[0]}: (modo demonstração) Resposta simulada à mensagem ${troca}.\n${contexto.vozes[1]}: E eu completo, também em demonstração.`;
    }
    return `${estado}\n${hora}(modo demonstração) Resposta simulada à mensagem ${troca}.`;
  }
  if (etapa === 'avatar') {
    const conversa = messages[0].content;
    const n = (conversa.match(/VENDEDOR \(você\):/g) || []).length;
    return n >= 4 ? '[FIM]' : `(modo demonstração) Fala ${n + 1} do vendedor-IA.`;
  }
  if (etapa === 'criterio') {
    if (contexto?.def?.formato === 'B') return 'ANÁLISE: (modo demonstração) Análise simulada.\nPOSIÇÃO: 3';
    const aviso = contexto?.def?.aviso ? '\nAVISO: nenhum' : '';
    return `ANÁLISE: (modo demonstração) Análise simulada deste critério.\nPRECISÃO: plena\nSINTONIA: parcial\nINICIATIVA: parcial\nEFEITO: plena\nEXCELÊNCIA: ausente${aviso}`;
  }
  if (etapa === 'etapa') {
    const def = contexto?.def || { E: [], Q: [] };
    const linhas = def.E.concat(def.Q).map((it) => `${it.id}: ${it.cond ? 'n/a' : 'parcial'}`);
    return `ANÁLISE: (modo demonstração) Análise simulada desta etapa.\n${linhas.join('\n')}`;
  }
  return '**Como a conversa andou**\n(modo demonstração) Retorno simulado.\n\n**Para a próxima conversa**\nConverse com a chave da IA configurada para ver o retorno de verdade.';
}

// Ponto único de chamada. Os testes trocam a implementação por _setIA.
let chamarIA = (args) => (MODO_DEMONSTRACAO ? Promise.resolve(demoIA(args)) : chamarOpenAI(args));
const ia = (args) => chamarIA(args);

// ===========================================================================
// Sessões
// ===========================================================================

function lerSessoes() { return readJSON(SESSOES); }
function lerSessao(id) { return lerSessoes().find((x) => x.id === id) || null; }

async function alterarSessao(id, fn) {
  return withFileLock(SESSOES, () => {
    const lista = lerSessoes();
    const s = lista.find((x) => x.id === id);
    if (!s) return null;
    const r = fn(s);
    writeJSON(SESSOES, lista);
    return r === undefined ? s : r;
  });
}

function podeVer(user, s) {
  return ehAdmin(user) || s.userId === user.id;
}

function nomesDosUsuarios() {
  return Object.fromEntries(readJSON(USERS).map((u) => [u.id, u.name]));
}

const ehV9 = (s) => s.versao === vendas.VERSAO;

function perfilVisivel(s) {
  const p = s.modo === 'avatar' ? vendas.perfilPorId(s.perfil) : null;
  return p ? { id: p.id, nome: p.nome } : null;
}

// Etapas que valem para esta sessão na avaliação (as do caso, no modo pelo
// playbook ou depois de “Ver como fica com o playbook”).
function etapasConsideradas(s, P) {
  const A = s.avaliacao || {};
  return A.modo === 'playbook' || A.verPlaybook ? vendas.etapasDoCaso(P.etapas_, s.caso) : [];
}

function defsDoMomento(P, caso) {
  return {
    criterios: P.criterios_.map(({ id, nome, definicao, linha, formato, aviso }) => ({ id, nome, definicao, linha, formato, aviso })),
    etapas: vendas.etapasDoCaso(P.etapas_, caso).map(({ id, nome, E, Q }) => ({ id, nome, E, Q })),
  };
}

function visaoDaAvaliacao(A, admin) {
  if (!A) return null;
  const defs = A.defs || { criterios: [], etapas: [] };
  const comEtapas = A.modo === 'playbook' || !!A.verPlaybook;
  return {
    modo: A.modo,
    venda: A.venda ?? null,
    geral: A.geral ?? null,
    metodo: A.metodo ?? null,
    playbook: A.playbook ?? null,
    nota: A.modo === 'playbook' ? (A.playbook ?? null) : (A.geral ?? null),
    aviso: A.aviso || [],
    verPlaybook: A.verPlaybook || null,
    sintese: A.sintese ? { status: A.sintese.status, texto: A.sintese.texto || '', modo: A.sintese.modo || null } : null,
    criterios: defs.criterios.map((d) => {
      const r = A.criterios[d.id] || null;
      return {
        id: d.id,
        nome: d.nome,
        definicao: d.definicao,
        formato: d.formato,
        status: r ? r.status : 'aguardando',
        nota: r && r.status === 'ok' ? r.nota : null,
        analise: r && r.status === 'ok' ? r.analise : null,
        qualidades: r && r.qualidades ? vendas.QUALIDADES.map((Q) => ({ id: Q.id, nome: Q.nome, valor: r.qualidades[Q.id] })) : null,
        posicao: r && r.posicao ? r.posicao : null,
        posicaoNome: r && r.posicao ? vendas.NOME_POSICAO[r.posicao] : null,
        msg: r && r.status === 'erro' ? r.msg : null,
        ...(admin && r ? { tentativas: r.tentativas || null, codigo: r.codigo || null } : {}),
      };
    }),
    etapas: comEtapas ? defs.etapas.map((d) => {
      const r = A.etapas[d.id] || null;
      return {
        id: d.id,
        nome: d.nome,
        status: r ? r.status : 'aguardando',
        nota: r && r.status === 'ok' ? r.nota : null,
        execucao: r && r.status === 'ok' ? r.execucao : null,
        qualidade: r && r.status === 'ok' ? r.qualidade : null,
        analise: r && r.status === 'ok' ? r.analise : null,
        itens: d.E.concat(d.Q).map((it) => ({ id: it.id, rotulo: it.rotulo, cond: it.cond, valor: r && r.itens ? r.itens[it.id] || null : null })),
        msg: r && r.status === 'erro' ? r.msg : null,
        ...(admin && r ? { tentativas: r.tentativas || null, codigo: r.codigo || null } : {}),
      };
    }) : [],
    avaliadaEm: A.fim || null,
    ...(admin ? { modelo: A.modelo || null } : {}),
  };
}

function visaoLegada(s, user, nomes) {
  return {
    id: s.id,
    legado: true,
    userId: s.userId,
    vendedor: nomes[s.userId] || 'Conta excluída',
    comprador: { id: s.compradorId, nome: s.caso?.nome || s.compradorId, canalNome: s.caso?.canalCurto || '' },
    status: s.status,
    trocas: (s.turnos || []).filter((t) => t.autor === 'vendedor').length,
    iniciadaEm: s.iniciadaEm,
    mensagens: (s.turnos || []).map((t) => (t.autor === 'vendedor'
      ? { autor: 'vendedor', texto: t.texto }
      : { autor: 'comprador', texto: vendas.lerRespostaComprador(t.bruto).fala })),
    avaliacao: s.avaliacao ? { nota: s.avaliacao.nota, texto: s.avaliacao.texto } : null,
  };
}

function visaoDaSessao(s, user) {
  const nomes = nomesDosUsuarios();
  if (!ehV9(s)) return visaoLegada(s, user, nomes);
  const admin = ehAdmin(user);
  const c = s.caso;
  const ultimo = s.turnos[s.turnos.length - 1];
  return {
    id: s.id,
    versao: s.versao,
    userId: s.userId,
    vendedor: nomes[s.userId] || 'Conta excluída',
    comprador: vendas.cardDoComprador(c),
    modo: s.modo,
    perfil: perfilVisivel(s),
    modoAval: s.modoAval,
    rapido: !!s.rapido,
    bancada: !!s.bancada,
    demo: !!s.demo,
    status: s.status,
    fim: !!s.fim,
    trocas: vendas.trocasDe(s.turnos),
    teto: vendas.tetoDeTrocas(c),
    pendente: !!ultimo && ultimo.quem === 'V' && !s.fim,
    iniciadaEm: s.iniciadaEm,
    encerradaEm: s.encerradaEm || null,
    turnos: s.turnos.map((t) => (t.quem === 'V'
      ? { quem: 'V', texto: t.texto }
      : {
        quem: 'C',
        texto: vendas.semNomeNaFrente(c, t.texto),
        hora: t.hora || null,
        falas: vendas.falasDoComprador(c, t.texto),
        ...(admin ? { estado: t.estado, semEstado: !!t.semEstado } : {}),
      })),
    avaliacao: visaoDaAvaliacao(s.avaliacao, admin),
    ...(admin ? { erroAvaliacao: s.erroAvaliacao || null } : {}),
  };
}

function resumoDaSessao(s, nomes) {
  if (!ehV9(s)) {
    return {
      id: s.id, legado: true, userId: s.userId, vendedor: nomes[s.userId] || 'Conta excluída',
      compradorNome: s.caso?.nome || s.compradorId, tipo: null, modo: 'manual', perfil: null, modoAval: null,
      status: s.status, trocas: (s.turnos || []).filter((t) => t.autor === 'vendedor').length,
      nota: s.avaliacao ? s.avaliacao.nota : null, iniciadaEm: s.iniciadaEm,
    };
  }
  const A = s.avaliacao || {};
  return {
    id: s.id,
    userId: s.userId,
    vendedor: nomes[s.userId] || 'Conta excluída',
    compradorId: s.compradorId,
    compradorNome: s.caso.nome,
    tipo: s.caso.tipo,
    canalNome: vendas.CANAL_NOME[s.caso.canal],
    modo: s.modo,
    perfil: perfilVisivel(s),
    demo: !!s.demo,
    modoAval: A.modo || s.modoAval,
    status: s.status,
    trocas: vendas.trocasDe(s.turnos),
    nota: (A.modo === 'playbook' ? A.playbook : A.geral) ?? null,
    geral: A.geral ?? null,
    playbook: A.playbook ?? null,
    aviso: (A.aviso || []).length > 0,
    iniciadaEm: s.iniciadaEm,
  };
}

const MSG_SEM_PROMPTS = 'O treino ainda não está configurado: o gestor precisa subir os prompts em Gestão → Prompts.';

function novaSessao({ userId, comprador, modo, perfil, modoAval, rapido, bancada = null, demo = false }) {
  return {
    id: `venda-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    versao: vendas.VERSAO,
    userId,
    compradorId: comprador.id,
    caso: comprador,
    modo,
    perfil: modo === 'avatar' ? perfil : null,
    modoAval,
    rapido: !!rapido,
    bancada,
    demo: modo === 'avatar' && !!demo,
    status: 'em_andamento',
    fim: false,
    turnos: [],
    iniciadaEm: new Date().toISOString(),
  };
}

async function gravarNovaSessao(s) {
  await withFileLock(SESSOES, () => {
    const lista = lerSessoes();
    lista.push(s);
    writeJSON(SESSOES, lista);
  });
}

app.post('/api/sessoes', auth, async (req, res) => {
  const c = compradorPorId(req.body?.compradorId);
  if (!c) return res.status(400).json({ error: 'Comprador não encontrado.' });
  const modo = req.body?.modo === 'avatar' ? 'avatar' : 'manual';
  const modoAval = req.body?.modoAval === 'playbook' ? 'playbook' : 'geral';
  const perfil = vendas.perfilPorId(req.body?.perfil) ? req.body.perfil : vendas.PERFIS[0].id;
  const P = lerPrompts();
  if (promptsFaltando(modo === 'avatar' ? 'avatar' : 'conversa', P).length) return res.status(503).json({ error: MSG_SEM_PROMPTS });
  if (modoAval === 'playbook' && promptsFaltando('playbook', P).length) {
    return res.status(503).json({ error: 'A avaliação pelo playbook ainda não está configurada. Use a avaliação geral.' });
  }
  // Como jogar: a demonstração é o vendedor-IA exemplar, com o modelo padrão
  // (o mesmo do comprador), nunca com as respostas rápidas.
  const demo = modo === 'avatar' && req.body?.demo === true;
  const s = novaSessao({
    userId: req.user.id, comprador: c, modo, perfil: demo ? 'exemplar' : perfil, modoAval, rapido: demo ? false : !!req.body?.rapido, demo,
  });
  await gravarNovaSessao(s);
  res.status(201).json(visaoDaSessao(s, req.user));
});

app.get('/api/sessoes', auth, (req, res) => {
  const nomes = nomesDosUsuarios();
  const lista = lerSessoes()
    .filter((s) => !s.bancada && podeVer(req.user, s))
    .sort((a, b) => String(b.iniciadaEm).localeCompare(String(a.iniciadaEm)))
    .map((s) => resumoDaSessao(s, nomes));
  res.json(lista);
});

app.get('/api/sessoes/:id', auth, (req, res) => {
  const s = lerSessao(req.params.id);
  if (!s || !podeVer(req.user, s)) return res.status(404).json({ error: 'Conversa não encontrada.' });
  res.json(visaoDaSessao(s, req.user));
});

// O gestor apaga uma conversa (um teste, por exemplo). As da bancada saem por
// “Limpar resultados”; uma conversa com IA em andamento espera terminar.
app.delete('/api/sessoes/:id', auth, soAdmin, async (req, res) => {
  const id = req.params.id;
  if (ocupadas.has(id)) return res.status(409).json({ error: 'Aguarde a resposta em andamento.' });
  const motivo = await withFileLock(SESSOES, () => {
    const lista = lerSessoes();
    const s = lista.find((x) => x.id === id);
    if (!s) return 'nao';
    if (s.bancada) return 'bancada';
    if (s.status === 'avaliando' || (s.avaliacao && s.avaliacao.verPlaybook === 'rodando')) return 'avaliando';
    writeJSON(SESSOES, lista.filter((x) => x.id !== id));
    return null;
  });
  if (motivo === 'nao') return res.status(404).json({ error: 'Conversa não encontrada.' });
  if (motivo === 'bancada') return res.status(409).json({ error: 'Conversas da bancada saem por “Limpar resultados”, na bancada.' });
  if (motivo === 'avaliando') return res.status(409).json({ error: 'Espere a avaliação terminar para excluir.' });
  res.json({ ok: true });
});

// Conversas com uma chamada de IA em andamento: evita duas respostas
// simultâneas na mesma conversa (duplo clique, duas abas).
const ocupadas = new Set();

function encerrarSe(sess, motivo) {
  if (!motivo) return;
  sess.fim = true;
  if (sess.status === 'em_andamento') sess.status = 'encerrada';
  if (!sess.encerradaEm) sess.encerradaEm = new Date().toISOString();
}

// Chama o comprador para responder à última mensagem do vendedor e grava.
async function responderComprador(id) {
  const P = lerPrompts();
  if (!P.metacomando) throw Object.assign(new Error('metacomando ausente'), { semPrompts: true });
  const atual = lerSessao(id);
  const turno = await motor.respostaDoComprador({ ia, prompts: P }, atual);
  turno.em = new Date().toISOString();
  return alterarSessao(id, (sess) => {
    sess.turnos.push(turno);
    const n = vendas.trocasDe(sess.turnos);
    encerrarSe(sess, vendas.estadoEncerrou(turno.estado) || n >= vendas.tetoDeTrocas(sess.caso));
  });
}

// Validações comuns antes de uma chamada de IA na conversa.
function conferirConversa(s, user, { modo } = {}) {
  if (!s || s.userId !== user.id || !ehV9(s)) return [404, 'Conversa não encontrada.'];
  if (modo && s.modo !== modo) return [409, modo === 'avatar' ? 'Esta conversa não é de um vendedor-IA.' : 'Nesta conversa quem fala é o vendedor-IA.'];
  if (s.status !== 'em_andamento' || s.fim) return [409, 'Esta conversa já terminou.'];
  if (ocupadas.has(s.id)) return [409, 'Aguarde a resposta anterior.'];
  return null;
}

const MSG_FALHA_COMPRADOR = '😵‍💫 O comprador não conseguiu responder agora. Tente de novo.';

app.post('/api/sessoes/:id/mensagens', auth, iaLimiter, async (req, res) => {
  const texto = String(req.body?.texto || '').trim();
  if (!texto) return res.status(400).json({ error: 'Escreva a mensagem.' });
  if (texto.length > 6000) return res.status(400).json({ error: 'Mensagem longa demais.' });
  const atual = lerSessao(req.params.id);
  const problema = conferirConversa(atual, req.user, { modo: 'manual' });
  if (problema) return res.status(problema[0]).json({ error: problema[1] });
  const ultimo = atual.turnos[atual.turnos.length - 1];
  if (ultimo && ultimo.quem === 'V') return res.status(409).json({ error: 'A última mensagem ainda não teve resposta. Tente de novo.' });
  if (vendas.trocasDe(atual.turnos) >= vendas.tetoDeTrocas(atual.caso)) {
    return res.status(409).json({ error: 'A conversa chegou ao limite de trocas. Encerre e avalie.' });
  }
  if (!lerPrompt('metacomando')) return res.status(503).json({ error: MSG_SEM_PROMPTS });
  ocupadas.add(atual.id);
  try {
    // A mensagem do vendedor fica gravada mesmo se o comprador falhar: a tela
    // oferece “Tentar de novo”, que chama só o comprador.
    await alterarSessao(atual.id, (sess) => { sess.turnos.push({ quem: 'V', texto, em: new Date().toISOString() }); });
    const s = await responderComprador(atual.id);
    res.json(visaoDaSessao(s, req.user));
  } catch (err) {
    res.status(502).json({
      ...falhou(req, err, 'vendas/simulador', { message: MSG_FALHA_COMPRADOR }),
      sessao: visaoDaSessao(lerSessao(atual.id), req.user),
    });
  } finally {
    ocupadas.delete(atual.id);
  }
});

// Só o comprador: responde à última mensagem do vendedor (depois de uma falha,
// ou depois da fala do vendedor-IA).
app.post('/api/sessoes/:id/responder', auth, iaLimiter, async (req, res) => {
  const atual = lerSessao(req.params.id);
  const problema = conferirConversa(atual, req.user);
  if (problema) return res.status(problema[0]).json({ error: problema[1] });
  const ultimo = atual.turnos[atual.turnos.length - 1];
  if (!ultimo || ultimo.quem !== 'V') return res.status(409).json({ error: 'Não há mensagem do vendedor esperando resposta.' });
  ocupadas.add(atual.id);
  try {
    const s = await responderComprador(atual.id);
    res.json(visaoDaSessao(s, req.user));
  } catch (err) {
    res.status(502).json({
      ...falhou(req, err, 'vendas/simulador', { message: MSG_FALHA_COMPRADOR }),
      sessao: visaoDaSessao(lerSessao(atual.id), req.user),
    });
  } finally {
    ocupadas.delete(atual.id);
  }
});

// Vendedor-IA: a próxima fala. Se ele encerra, a conversa termina.
async function falarAvatar(id) {
  const P = lerPrompts();
  const atual = lerSessao(id);
  const fala = await motor.falaDoAvatar({ ia, prompts: P }, atual);
  return alterarSessao(id, (sess) => {
    if (fala === null) encerrarSe(sess, true);
    else sess.turnos.push({ quem: 'V', texto: fala, em: new Date().toISOString() });
  });
}

app.post('/api/sessoes/:id/avatar', auth, iaLimiter, async (req, res) => {
  const atual = lerSessao(req.params.id);
  const problema = conferirConversa(atual, req.user, { modo: 'avatar' });
  if (problema) return res.status(problema[0]).json({ error: problema[1] });
  const ultimo = atual.turnos[atual.turnos.length - 1];
  if (ultimo && ultimo.quem === 'V') return res.status(409).json({ error: 'O comprador ainda não respondeu.' });
  if (promptsFaltando('avatar').length) return res.status(503).json({ error: MSG_SEM_PROMPTS });
  if (vendas.trocasDe(atual.turnos) >= vendas.tetoDeTrocas(atual.caso)) {
    const s = await alterarSessao(atual.id, (sess) => encerrarSe(sess, true));
    return res.json(visaoDaSessao(s, req.user));
  }
  ocupadas.add(atual.id);
  try {
    const s = await falarAvatar(atual.id);
    res.json(visaoDaSessao(s, req.user));
  } catch (err) {
    res.status(502).json(falhou(req, err, 'vendas/avatar', { message: '😵‍💫 O vendedor-IA não conseguiu falar agora. Tente de novo.' }));
  } finally {
    ocupadas.delete(atual.id);
  }
});

app.post('/api/sessoes/:id/encerrar', auth, async (req, res) => {
  if (ocupadas.has(req.params.id)) return res.status(409).json({ error: 'Aguarde a resposta anterior.' });
  const s = await alterarSessao(req.params.id, (sess) => {
    if (sess.userId !== req.user.id) return 'negado';
    encerrarSe(sess, sess.status === 'em_andamento');
  });
  if (!s || s === 'negado') return res.status(404).json({ error: 'Conversa não encontrada.' });
  res.json(visaoDaSessao(s, req.user));
});

// ===========================================================================
// Avaliação: em segundo plano; a tela consulta até terminar
// ===========================================================================

function novaAvaliacao(modo) {
  return { modo, inicio: new Date().toISOString(), criterios: {}, etapas: {}, sintese: null, defs: null };
}

const MSG_TAREFA = { formato: 'A resposta veio fora do formato duas vezes.', rede: 'A resposta não chegou.' };

// tipo: 'completa' (com o retorno), 'verPlaybook' (só as etapas, sem novo
// retorno) ou 'bancada' (sem retorno).
async function executarAvaliacao(id, { tipo = 'completa' } = {}) {
  const P = lerPrompts();
  const s0 = lerSessao(id);
  const A0 = s0.avaliacao || novaAvaliacao(s0.modoAval);
  const incluirEtapas = A0.modo === 'playbook' || tipo === 'verPlaybook' || !!A0.verPlaybook;
  const ctx = { ia, prompts: P, rapido: tipo === 'bancada' ? false : !!s0.rapido };
  const etapasCaso = incluirEtapas ? vendas.etapasDoCaso(P.etapas_, s0.caso) : [];
  const tarefas = [
    ...P.criterios_.filter((d) => !A0.criterios[d.id] || A0.criterios[d.id].status !== 'ok').map((def) => ({ tipo: 'criterio', def })),
    ...etapasCaso.filter((d) => !A0.etapas[d.id] || A0.etapas[d.id].status !== 'ok').map((def) => ({ tipo: 'etapa', def })),
  ];
  let codigoErro = null;
  try {
    await alterarSessao(id, (sess) => {
      sess.avaliacao = sess.avaliacao || novaAvaliacao(sess.modoAval);
      const A = sess.avaliacao;
      A.defs = defsDoMomento(P, sess.caso);
      A.modelo = MODO_DEMONSTRACAO ? 'demonstração' : (ctx.rapido ? IA_MODEL_RAPIDO : IA_MODEL);
      for (const t of tarefas) (t.tipo === 'etapa' ? A.etapas : A.criterios)[t.def.id] = { status: 'rodando' };
    });

    await motor.emLote(tarefas, AVALIACAO_PARALELO, async (t) => {
      let r;
      try {
        r = await motor.rodarTarefa(ctx, s0, t);
      } catch (err) {
        const codigo = registrarErro(null, err, `vendas/avaliacao-${t.tipo}`, { extra: { sessaoId: id, item: t.def.id, saida: err.saida || null } });
        codigoErro = codigoErro || codigo;
        r = { status: 'erro', msg: err.foraDoFormato ? MSG_TAREFA.formato : MSG_TAREFA.rede, codigo };
      }
      await alterarSessao(id, (sess) => { (t.tipo === 'etapa' ? sess.avaliacao.etapas : sess.avaliacao.criterios)[t.def.id] = r; });
    });

    let s = await alterarSessao(id, (sess) => {
      vendas.calcularNotas(sess.avaliacao, { criterios: P.criterios_, etapas: etapasConsideradas(sess, P) });
    });
    const A = s.avaliacao;
    const pronto = A.modo === 'playbook' ? A.playbook != null : A.geral != null;

    if (tipo === 'verPlaybook') {
      await alterarSessao(id, (sess) => { sess.avaliacao.verPlaybook = sess.avaliacao.playbook != null ? 'pronto' : 'erro'; });
      return;
    }
    if (!pronto) {
      await alterarSessao(id, (sess) => { sess.status = 'erro_avaliacao'; sess.erroAvaliacao = codigoErro || 'incompleta'; });
      return;
    }
    if (tipo === 'completa' && (!A.sintese || A.sintese.status !== 'ok')) {
      const comPlaybook = A.modo === 'playbook' && A.playbook != null;
      await alterarSessao(id, (sess) => { sess.avaliacao.sintese = { status: 'rodando', texto: '' }; });
      try {
        const texto = await motor.retorno(ctx, s, { criterios: P.criterios_, etapas: etapasConsideradas(s, P), comPlaybook });
        s = await alterarSessao(id, (sess) => { sess.avaliacao.sintese = { status: 'ok', texto, modo: comPlaybook ? 'playbook' : 'geral' }; });
      } catch (err) {
        const codigo = registrarErro(null, err, 'vendas/sintetizador', { extra: { sessaoId: id } });
        await alterarSessao(id, (sess) => {
          sess.avaliacao.sintese = { status: 'erro', texto: '' };
          sess.status = 'erro_avaliacao';
          sess.erroAvaliacao = codigo;
        });
        return;
      }
    }
    await alterarSessao(id, (sess) => {
      sess.status = 'avaliada';
      sess.erroAvaliacao = null;
      sess.avaliacao.fim = new Date().toISOString();
    });
  } catch (err) {
    const codigo = registrarErro(null, err, 'vendas/avaliacao', { extra: { sessaoId: id } });
    await alterarSessao(id, (sess) => {
      if (tipo === 'verPlaybook') { if (sess.avaliacao) sess.avaliacao.verPlaybook = 'erro'; return; }
      sess.status = 'erro_avaliacao';
      sess.erroAvaliacao = codigo;
    });
  }
}

function podeAvaliar(user, s) {
  return s && ehV9(s) && (s.userId === user.id || ehAdmin(user));
}

// Avalia (ou retoma uma avaliação que falhou: só o que falta roda de novo).
app.post('/api/sessoes/:id/avaliar', auth, async (req, res) => {
  const atual = lerSessao(req.params.id);
  if (!podeAvaliar(req.user, atual)) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const P = lerPrompts();
  if (promptsFaltando('avaliacao', P).length) return res.status(503).json({ error: MSG_SEM_PROMPTS });
  if (ocupadas.has(atual.id)) return res.status(409).json({ error: 'Aguarde a resposta anterior.' });
  let motivo = null;
  const s = await alterarSessao(atual.id, (sess) => {
    if (!sess.turnos.some((t) => t.quem === 'C')) { motivo = 'vazia'; return; }
    if (sess.status === 'avaliando') { motivo = 'ja'; return; }
    const A = sess.avaliacao;
    if (sess.status === 'avaliada' && A && A.sintese && A.sintese.status === 'ok') { motivo = 'ja'; return; }
    const modo = (A && A.modo) || (req.body?.modoAval === 'playbook' || req.body?.modoAval === 'geral' ? req.body.modoAval : sess.modoAval);
    if (modo === 'playbook' && promptsFaltando('playbook', P).length) { motivo = 'semPlaybook'; return; }
    sess.avaliacao = A || novaAvaliacao(modo);
    sess.avaliacao.defs = sess.avaliacao.defs || defsDoMomento(P, sess.caso);
    sess.fim = true;
    if (!sess.encerradaEm) sess.encerradaEm = new Date().toISOString();
    sess.status = 'avaliando';
    sess.erroAvaliacao = null;
  });
  if (motivo === 'vazia') return res.status(400).json({ error: 'A conversa ainda não tem resposta do comprador para avaliar.' });
  if (motivo === 'semPlaybook') return res.status(503).json({ error: 'A avaliação pelo playbook ainda não está configurada.' });
  if (motivo !== 'ja') executarAvaliacao(s.id, { tipo: 'completa' }); // segundo plano, de propósito sem await
  res.status(202).json(visaoDaSessao(lerSessao(s.id), req.user));
});

// “Ver como fica com o playbook”: as etapas sobre a mesma conversa, sem novo retorno.
app.post('/api/sessoes/:id/avaliar-playbook', auth, async (req, res) => {
  const atual = lerSessao(req.params.id);
  if (!podeAvaliar(req.user, atual)) return res.status(404).json({ error: 'Conversa não encontrada.' });
  if (promptsFaltando('playbook').length) return res.status(503).json({ error: 'A avaliação pelo playbook ainda não está configurada.' });
  let motivo = null;
  const s = await alterarSessao(atual.id, (sess) => {
    const A = sess.avaliacao;
    if (!A || A.geral == null) { motivo = 'antes'; return; }
    if (A.modo === 'playbook' || A.playbook != null || A.verPlaybook === 'rodando') { motivo = 'ja'; return; }
    A.verPlaybook = 'rodando';
    A.defs = defsDoMomento(lerPrompts(), sess.caso);
  });
  if (motivo === 'antes') return res.status(409).json({ error: 'Termine a avaliação geral primeiro.' });
  if (motivo !== 'ja') executarAvaliacao(s.id, { tipo: 'verPlaybook' });
  res.status(202).json(visaoDaSessao(lerSessao(s.id), req.user));
});

// Relatório da conversa em .md. O gestor recebe com os bastidores do comprador.
app.get('/api/sessoes/:id/relatorio', auth, (req, res) => {
  const s = lerSessao(req.params.id);
  if (!s || !podeVer(req.user, s) || !ehV9(s)) return res.status(404).json({ error: 'Conversa não encontrada.' });
  const defs = (s.avaliacao && s.avaliacao.defs) || { criterios: [], etapas: [] };
  const perfil = perfilVisivel(s);
  res.json({
    nome: `treino-vendas-${s.compradorId}-${s.id}.md`,
    texto: vendas.textoDaSessao(s, {
      criterios: defs.criterios, etapas: defs.etapas, perfilNome: perfil ? perfil.nome : null, comBastidores: ehAdmin(req.user),
    }),
  });
});

// Uma avaliação em curso morre com o processo (deploy, restart). No boot, quem
// ficou "avaliando" vira erro, e a tela oferece avaliar de novo (só o que falta).
(function recuperarAvaliacoesInterrompidas() {
  const lista = lerSessoes();
  let mudou = false;
  for (const s of lista) {
    const A = s.avaliacao;
    if (A && ehV9(s)) {
      for (const grupo of [A.criterios || {}, A.etapas || {}]) {
        for (const [k, v] of Object.entries(grupo)) if (v && v.status === 'rodando') { delete grupo[k]; mudou = true; }
      }
      if (A.sintese && A.sintese.status === 'rodando') { A.sintese = null; mudou = true; }
      if (A.verPlaybook === 'rodando') { A.verPlaybook = 'erro'; mudou = true; }
    }
    if (s.status === 'avaliando') { s.status = 'erro_avaliacao'; s.erroAvaliacao = 'interrompida'; mudou = true; }
  }
  if (mudou) writeJSON(SESSOES, lista);
}());

// ===========================================================================
// Bancada de testes (gestor): conversas inteiras do vendedor-IA, avaliadas
// ===========================================================================

const BANC = { rodando: false, parar: false, cfg: null, status: '', linhas: [], iniciadaEm: null, rodada: null };
(function carregarBancada() {
  const b = readJSON(BANCADA, null);
  if (!b) return;
  BANC.cfg = b.cfg || null;
  BANC.linhas = b.linhas || [];
  BANC.status = b.rodando ? `Bancada interrompida (o servidor reiniciou). ${BANC.linhas.length} conversas nos resultados.` : (b.status || '');
}());
function gravarBancada() {
  writeJSON(BANCADA, { cfg: BANC.cfg, linhas: BANC.linhas, status: BANC.status, rodando: BANC.rodando });
}

function lerCfgBancada(body, compradoresIds) {
  const lista = (v) => (Array.isArray(v) ? v.map(String) : []);
  const cfg = {
    compradores: lista(body?.compradores).filter((id) => compradoresIds.includes(id)),
    perfis: lista(body?.perfis).filter((id) => vendas.perfilPorId(id)),
    reps: Math.min(3, Math.max(1, Number.parseInt(body?.reps, 10) || 1)),
    aval: ['geral', 'ambas', 'nenhuma'].includes(body?.aval) ? body.aval : 'geral',
    rapidoConversa: body?.rapidoConversa !== false,
    paralelo: Math.min(3, Math.max(1, Number.parseInt(body?.paralelo, 10) || 1)),
  };
  return cfg;
}

async function conversaDaBancada(item, cfg, adminId, rotulo) {
  const c = compradorPorId(item.comp);
  if (!c) throw new Error('comprador não encontrado');
  const s = novaSessao({
    userId: adminId, comprador: c, modo: 'avatar', perfil: item.p,
    modoAval: cfg.aval === 'ambas' ? 'playbook' : 'geral', rapido: cfg.rapidoConversa, bancada: BANC.rodada,
  });
  await gravarNovaSessao(s);
  let erro = null;
  try {
    let atual = s;
    while (!atual.fim && vendas.trocasDe(atual.turnos) < vendas.tetoDeTrocas(c)) {
      BANC.status = `${rotulo}. Troca ${vendas.trocasDe(atual.turnos) + 1}.`;
      const ultimo = atual.turnos[atual.turnos.length - 1];
      if (!ultimo || ultimo.quem === 'C') {
        atual = await falarAvatar(s.id);
        if (atual.fim) break;
      }
      atual = await responderComprador(s.id);
    }
    await alterarSessao(s.id, (sess) => encerrarSe(sess, true));
    if (cfg.aval !== 'nenhuma') {
      BANC.status = `${rotulo}. Avaliando.`;
      await alterarSessao(s.id, (sess) => { sess.status = 'avaliando'; sess.avaliacao = novaAvaliacao(sess.modoAval); });
      await executarAvaliacao(s.id, { tipo: 'bancada' });
    }
  } catch (err) {
    erro = '😵‍💫 A resposta não chegou.';
    registrarErro(null, err, 'vendas/bancada', { extra: { sessaoId: s.id } });
  }
  return { m: vendas.metricasDaSessao(lerSessao(s.id), erro), sessaoId: s.id };
}

async function rodarBancada(cfg, adminId) {
  const fila = [];
  for (let r = 1; r <= cfg.reps; r++) for (const comp of cfg.compradores) for (const p of cfg.perfis) fila.push({ comp, p, r });
  const total = fila.length;
  let n = 0;
  const inicio = Date.now();
  try {
    const worker = async () => {
      while (fila.length && !BANC.parar) {
        const item = fila.shift();
        n += 1;
        const c = compradorPorId(item.comp);
        const rotulo = `Conversa ${n} de ${total}: ${c ? c.curto : item.comp}, ${vendas.perfilPorId(item.p).nome}`;
        const linha = await conversaDaBancada(item, cfg, adminId, rotulo);
        BANC.linhas.push(linha);
        gravarBancada();
      }
    };
    await Promise.all(Array.from({ length: cfg.paralelo }, worker));
  } finally {
    BANC.rodando = false;
    const min = Math.round((Date.now() - inicio) / 60000);
    BANC.status = BANC.parar
      ? `Bancada parada. ${BANC.linhas.length} conversas nos resultados.`
      : `Bancada concluída em cerca de ${min} minuto${min === 1 ? '' : 's'}.`;
    gravarBancada();
  }
}

function leituraDaBancada(R, compradores) {
  const nome = (id) => (compradores.find((c) => c.id === id) || { nome: id }).nome;
  const perfilNome = (id) => (vendas.perfilPorId(id) || { nome: id }).nome;
  const linhas = [];
  const porComp = {};
  R.forEach((r) => { (porComp[r.comprador] = porComp[r.comprador] || []).push(r); });
  Object.entries(porComp).forEach(([comp, rs]) => {
    const ord = rs.filter((r) => r.geral != null).sort((a, b) => b.geral - a.geral);
    if (ord.length > 1) linhas.push(`${nome(comp)}, ordem dos perfis na nota geral: ${ord.map((r) => `${perfilNome(r.perfil)} ${Math.round(r.geral)}`).join(', ')}.`);
    const bons = rs.filter((r) => r.perfil === 'exemplar' || r.perfil === 'intuitivo');
    if (bons.length) linhas.push(`${nome(comp)}: com os perfis Exemplar e Intuitivo, passo combinado em ${Math.round(vendas.media(bons.map((r) => r.passo)) * 100)}% das conversas.`);
  });
  return linhas;
}

app.get('/api/admin/bancada', auth, soAdmin, (req, res) => {
  const compradores = listarCompradores();
  const R = vendas.resumoDaBancada(BANC.linhas);
  res.json({
    rodando: BANC.rodando,
    status: BANC.status,
    cfg: BANC.cfg,
    linhas: BANC.linhas,
    resumo: R,
    leitura: leituraDaBancada(R, compradores),
  });
});

app.post('/api/admin/bancada', auth, soAdmin, async (req, res) => {
  if (BANC.rodando) return res.status(409).json({ error: 'A bancada já está rodando.' });
  const P = lerPrompts();
  if (promptsFaltando('avatar', P).length) return res.status(503).json({ error: MSG_SEM_PROMPTS });
  const cfg = lerCfgBancada(req.body, listarCompradores().map((c) => c.id));
  if (!cfg.compradores.length || !cfg.perfis.length) return res.status(400).json({ error: 'Escolha pelo menos um comprador e um perfil.' });
  if (cfg.aval !== 'nenhuma' && promptsFaltando('avaliacao', P).length) return res.status(503).json({ error: MSG_SEM_PROMPTS });
  if (cfg.aval === 'ambas' && promptsFaltando('playbook', P).length) return res.status(503).json({ error: 'A avaliação pelo playbook ainda não está configurada.' });
  Object.assign(BANC, {
    rodando: true, parar: false, cfg, status: 'Começando…', iniciadaEm: new Date().toISOString(),
    rodada: `banc-${Date.now().toString(36)}`,
  });
  gravarBancada();
  rodarBancada(cfg, req.user.id).catch((err) => registrarErro(req, err, 'vendas/bancada'));
  res.status(202).json({ ok: true });
});

app.post('/api/admin/bancada/parar', auth, soAdmin, (req, res) => {
  if (BANC.rodando) {
    BANC.parar = true;
    BANC.status = 'Parando depois da conversa atual…';
  }
  res.json({ ok: true });
});

// Limpa os resultados e apaga as conversas da bancada.
app.delete('/api/admin/bancada', auth, soAdmin, async (req, res) => {
  if (BANC.rodando) return res.status(409).json({ error: 'Pare a bancada antes de limpar.' });
  await withFileLock(SESSOES, () => writeJSON(SESSOES, lerSessoes().filter((s) => !s.bancada)));
  BANC.linhas = [];
  BANC.status = '';
  gravarBancada();
  res.json({ ok: true });
});

app.get('/api/admin/bancada/relatorio', auth, soAdmin, (req, res) => {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  if (req.query.formato === 'json') {
    const linhas = BANC.linhas.map((l) => ({ ...l, sessao: lerSessao(l.sessaoId) }));
    return res.json({ nome: `bancada-vendas-${stamp}.json`, texto: JSON.stringify(linhas, null, 1) });
  }
  const compradores = listarCompradores();
  const nome = (id) => (compradores.find((c) => c.id === id) || { nome: id }).nome;
  const perfilNome = (id) => (vendas.perfilPorId(id) || { nome: id }).nome;
  const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
  const nr = (x) => (x == null ? '–' : Math.round(x));
  const R = vendas.resumoDaBancada(BANC.linhas);
  let t = `# Bancada de testes · treino de vendas v${vendas.VERSAO}\n\nGerado em ${new Date().toLocaleString('pt-BR')}. ${BANC.linhas.length} conversas.\n\n## Resumo\n\n`;
  t += '| Comprador | Perfil | Conversas | Nota geral | Pelo playbook | Passo | Trocas | Portões | Objeção real | Linhas recuperadas |\n|---|---|---|---|---|---|---|---|---|---|\n';
  R.forEach((r) => {
    t += `| ${nome(r.comprador)} | ${perfilNome(r.perfil)} | ${r.n} | ${nr(r.geral)} | ${nr(r.playbook)} | ${pct(r.passo)} | ${vendas.fmt1(r.trocas)} | ${vendas.fmt1(r.portoes)} | ${pct(r.objecao)} | ${vendas.fmt1(r.recuperadas)} |\n`;
  });
  t += '\n## Conversas\n\n';
  BANC.linhas.forEach((l, i) => {
    const m = l.m;
    const s = lerSessao(l.sessaoId);
    t += `### ${i + 1}. ${nome(m.comprador)}, ${perfilNome(m.perfil)}\n\nTrocas ${m.trocas}; terminou: ${m.terminou ? 'sim' : 'não'}; passo: ${m.passo}; portões: ${m.portoes}; confiança: ${m.confianca}; geral: ${m.geral ?? '–'}; playbook: ${m.playbook ?? '–'}; agressividade: ${m.posicao || '–'}; avisos: ${m.avisos}${m.erro ? `; erro: ${m.erro}` : ''}.\n\n${s ? vendas.montarLog(s.turnos, { comEstado: true }) : '(conversa não guardada)'}\n\n`;
  });
  res.json({ nome: `bancada-vendas-${stamp}.md`, texto: t });
});
// ===========================================================================
// Dados da equipe de vendas (gestor)
// ===========================================================================

// Notas, critérios e um comentário por vendedor, das conversas próprias
// avaliadas. Com ?exemplo=1, uma equipe fictícia no mesmo formato.
app.get('/api/admin/equipe', auth, soAdmin, (req, res) => {
  if (req.query.exemplo === '1') {
    const P = lerPrompts();
    let compradores = [];
    try { compradores = listarCompradores().map(({ id, nome, tipo }) => ({ id, nome, tipo })); } catch {}
    return res.json({ exemplo: true, ...equipe.exemploDaEquipe({ versao: vendas.VERSAO, criterios: P.criterios_, compradores }) });
  }
  const usuarios = readJSON(USERS).map(({ id, name, role }) => ({ id, name, role }));
  res.json({ exemplo: false, ...equipe.painelDaEquipe({ sessoes: lerSessoes(), usuarios, versao: vendas.VERSAO }) });
});

// --- Front-end (build do Vite) ---
const clientDist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, { index: false }));
  app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

const PORT = process.env.PORT || 3001;
if (require.main === module) {
  app.listen(PORT, () => console.log(`Aura Simulações rodando na porta ${PORT}`));
}

module.exports = {
  app,
  // Só para os testes: troca a IA por uma implementação controlada.
  _setIA(fn) { chamarIA = fn; },
  // Só para os testes: espera a bancada terminar.
  _bancada: BANC,
};
