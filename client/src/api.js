// Cliente HTTP do app. Mesmo esquema do all_OS: token JWT no localStorage,
// 401 derruba a sessão e devolve ao login.
const BASE = '/api';
const TOKEN_KEY = 'aura_vendas_token';
const USER_KEY = 'aura_vendas_user';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function getSavedUser() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
}
function saveAuth(token, user) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {}
}
export function clearAuth() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {}
}

const sessionListeners = new Set();
export function onSessionExpired(fn) {
  sessionListeners.add(fn);
  return () => sessionListeners.delete(fn);
}

async function request(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(BASE + path, { ...options, headers });
  } catch {
    throw new Error('Sem conexão com o servidor. Verifique a internet e tente de novo.');
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && path !== '/login') {
    clearAuth();
    for (const fn of sessionListeners) { try { fn(); } catch {} }
  }
  if (!res.ok) {
    const e = new Error((data && data.error) || `Erro ${res.status}`);
    e.status = res.status;
    e.data = data;
    throw e;
  }
  return data;
}

const post = (path, body) => request(path, { method: 'POST', body: JSON.stringify(body || {}) });
const put = (path, body) => request(path, { method: 'PUT', body: JSON.stringify(body || {}) });
const del = (path) => request(path, { method: 'DELETE' });
const enc = encodeURIComponent;

// Baixa um texto como arquivo (o servidor devolve { nome, texto }).
export function salvarArquivo({ nome, texto }, tipo = 'text/markdown') {
  const blob = new Blob([texto], { type: `${tipo};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const api = {
  async login(username, password) {
    const r = await post('/login', { username, password });
    saveAuth(r.token, r.user);
    return r.user;
  },
  me: () => request('/me'),

  compradores: () => request('/compradores'),
  comprador: (id) => request(`/compradores/${enc(id)}`),
  materiais: () => request('/materiais'),

  iniciarSessao: (dados) => post('/sessoes', dados),
  sessoes: () => request('/sessoes'),
  sessao: (id) => request(`/sessoes/${enc(id)}`),
  enviar: (id, texto) => post(`/sessoes/${enc(id)}/mensagens`, { texto }),
  responder: (id) => post(`/sessoes/${enc(id)}/responder`),
  avatar: (id) => post(`/sessoes/${enc(id)}/avatar`),
  encerrar: (id) => post(`/sessoes/${enc(id)}/encerrar`),
  avaliar: (id, modoAval) => post(`/sessoes/${enc(id)}/avaliar`, { modoAval }),
  avaliarPlaybook: (id) => post(`/sessoes/${enc(id)}/avaliar-playbook`),
  relatorio: (id) => request(`/sessoes/${enc(id)}/relatorio`),
  excluirSessao: (id) => del(`/sessoes/${enc(id)}`),

  usuarios: () => request('/admin/usuarios'),
  criarUsuario: (dados) => post('/admin/usuarios', dados),
  trocarSenha: (id, password) => put(`/admin/usuarios/${enc(id)}/senha`, { password }),
  excluirUsuario: (id) => del(`/admin/usuarios/${enc(id)}`),

  promptsStatus: () => request('/admin/prompts'),
  subirPrompt: (slot, conteudo, nomeArquivo) => put(`/admin/prompts/${enc(slot)}`, { conteudo, nomeArquivo }),
  subirPacote: (conteudo, nomeArquivo) => put('/admin/pacote', { conteudo, nomeArquivo }),
  subirComprador: (conteudo, nomeArquivo) => post('/admin/compradores', { conteudo, nomeArquivo }),
  excluirComprador: (id) => del(`/admin/compradores/${enc(id)}`),

  documentacao: () => request('/admin/documentacao'),
  pacote: () => request('/admin/documentacao/pacote'),

  equipe: (exemplo = false) => request(`/admin/equipe${exemplo ? '?exemplo=1' : ''}`),

  bancada: () => request('/admin/bancada'),
  rodarBancada: (cfg) => post('/admin/bancada', cfg),
  pararBancada: () => post('/admin/bancada/parar'),
  limparBancada: () => del('/admin/bancada'),
  relatorioBancada: (formato) => request(`/admin/bancada/relatorio?formato=${enc(formato)}`),
};
