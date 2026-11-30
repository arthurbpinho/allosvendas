import { useState, useEffect } from 'react';
import { Routes, Route, Navigate, Link, useLocation, useNavigate } from 'react-router-dom';
import Login from './pages/Login';
import Simulacoes from './pages/Simulacoes';
import Inicio from './pages/Inicio';
import ComoJogar from './pages/ComoJogar';
import Equipe from './pages/Equipe';
import Preparacao from './pages/Preparacao';
import Conversa from './pages/Conversa';
import Conversas from './pages/Conversas';
import Resultado from './pages/Resultado';
import Material from './pages/Material';
import Bancada from './pages/Bancada';
import Documentacao from './pages/Documentacao';
import AdminContas from './pages/AdminContas';
import AdminPrompts from './pages/AdminPrompts';
import ThemeToggle from './components/ThemeToggle';
import { api, getToken, getSavedUser, clearAuth, onSessionExpired } from './api';
import { ICONS } from './icons';
import { SIMULACOES, ATENDIMENTO_REAL } from './simulacoes';

// Shell do Aura Simulações: o login cai na lista de simulações.
export default function App() {
  const [user, setUser] = useState(() => (getToken() ? getSavedUser() : null));
  const [checking, setChecking] = useState(!!getToken());
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  // Confirma o token no servidor (conta excluída ou senha trocada derruba a sessão).
  useEffect(() => {
    if (!getToken()) return;
    let vivo = true;
    api.me()
      .then((u) => { if (vivo) setUser(u); })
      .catch(() => { if (vivo) { clearAuth(); setUser(null); } })
      .finally(() => { if (vivo) setChecking(false); });
    return () => { vivo = false; };
  }, []);

  useEffect(() => onSessionExpired(() => setUser(null)), []);
  useEffect(() => { setMobileNavOpen(false); }, [location.pathname]);

  function sair() {
    clearAuth();
    setUser(null);
    navigate('/login');
  }

  if (checking) {
    return <div style={{ padding: 60, textAlign: 'center' }}><span className="spinner" /></div>;
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login onLogin={(u) => { setUser(u); navigate('/'); }} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  const isAdmin = user.role === 'admin';
  const isActive = (p) => location.pathname === p || location.pathname.startsWith(`${p}/`);
  const NavLink = ({ to, ativo, icone, children }) => (
    <Link to={to} className={ativo ? 'active' : ''} title={children}>
      {icone}<span>{children}</span>
    </Link>
  );

  return (
    <div className="app-layout">
      <header className="app-topbar">
        <button
          className="hamburger-btn"
          onClick={() => setMobileNavOpen((v) => !v)}
          aria-label="Abrir menu"
          aria-expanded={mobileNavOpen}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
        <div className="mobile-topbar-logo">
          <img src="/brand/aura-saude-negativo.png" alt="" />
          <span>Aura Simulações</span>
        </div>
      </header>

      <div
        className={`mobile-nav-backdrop ${mobileNavOpen ? 'open' : ''}`}
        onClick={() => setMobileNavOpen(false)}
        aria-hidden="true"
      />

      <aside className={`sidebar ${mobileNavOpen ? 'open' : ''}`}>
        <div className="sidebar-logo">
          <img src="/brand/aura-saude-negativo.png" alt="Aura Saúde" />
          <div className="marca-nome">
            <b>Aura Simulações</b>
            <span>Simulações com IA</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          <NavLink to="/simulacoes" ativo={isActive('/simulacoes')} icone={ICONS.simulacoes}>Todas as simulações</NavLink>
          <div className="nav-section">Simulação de vendas</div>
          <NavLink to="/inicio" ativo={isActive('/inicio') || isActive('/compradores') || isActive('/conversa')} icone={ICONS.characters}>Conversas</NavLink>
          <NavLink to="/como-jogar" ativo={isActive('/como-jogar')} icone={ICONS.comoJogar}>Como jogar</NavLink>
          <NavLink to="/conversas" ativo={isActive('/conversas')} icone={ICONS.log}>{isAdmin ? 'Histórico da equipe' : 'Meu histórico'}</NavLink>
          {isAdmin && <NavLink to="/equipe" ativo={isActive('/equipe')} icone={ICONS.grafico}>Dados da equipe de vendas</NavLink>}
          <span className="nav-em-producao" aria-disabled="true" title="Em produção">
            {ICONS.avaliarReal}<span>{ATENDIMENTO_REAL.nome}</span>
          </span>
          <div className="nav-section">Material</div>
          <NavLink to="/material/playbook" ativo={isActive('/material/playbook')} icone={ICONS.livro}>Playbook</NavLink>
          <NavLink to="/material/portfolio" ativo={isActive('/material/portfolio')} icone={ICONS.pasta}>Portfólio da Aura</NavLink>
          <div className="nav-section">Em produção</div>
          {SIMULACOES.filter((s) => s.status === 'em_producao').map((s) => (
            <span key={s.id} className="nav-em-producao" aria-disabled="true" title="Em produção">
              {ICONS.emProducao}<span>{s.curto}</span>
            </span>
          ))}
          {isAdmin && (
            <>
              <div className="nav-section">Gestão</div>
              <NavLink to="/admin/bancada" ativo={isActive('/admin/bancada')} icone={ICONS.bancada}>Bancada de testes</NavLink>
              <NavLink to="/admin/documentacao" ativo={isActive('/admin/documentacao')} icone={ICONS.docs}>Documentação</NavLink>
              <NavLink to="/admin/prompts" ativo={isActive('/admin/prompts')} icone={ICONS.evaluate}>Prompts</NavLink>
              <NavLink to="/admin/contas" ativo={isActive('/admin/contas')} icone={ICONS.admin}>Contas</NavLink>
            </>
          )}
        </nav>

        <div className="sidebar-user">
          <div className="profile-mini">
            <div className="profile-mini-info">
              <div className="profile-mini-name">{user.name}</div>
              <div className="profile-mini-role">{isAdmin ? 'Gestor' : 'Vendedor'}</div>
            </div>
          </div>
          <ThemeToggle />
          <button className="btn btn-ghost btn-sm" onClick={sair} title="Sair" aria-label="Sair">
            {ICONS.exit}
          </button>
        </div>
        <div className="sidebar-rodape">Aura Saúde · uso interno</div>
      </aside>

      <main className="main-content">
        <Routes>
          <Route path="/" element={<Navigate to="/simulacoes" replace />} />
          <Route path="/login" element={<Navigate to="/simulacoes" replace />} />
          <Route path="/simulacoes" element={<Simulacoes user={user} />} />
          <Route path="/inicio" element={<Inicio user={user} />} />
          <Route path="/como-jogar" element={<ComoJogar />} />
          <Route path="/compradores" element={<Navigate to="/inicio" replace />} />
          <Route path="/compradores/:id" element={<Preparacao user={user} />} />
          <Route path="/conversa/:id" element={<Conversa user={user} />} />
          <Route path="/conversas" element={<Conversas user={user} />} />
          <Route path="/conversas/:id" element={<Resultado user={user} />} />
          <Route path="/material/:qual" element={<Material />} />
          {isAdmin && <Route path="/equipe" element={<Equipe />} />}
          {isAdmin && <Route path="/admin/bancada" element={<Bancada />} />}
          {isAdmin && <Route path="/admin/documentacao" element={<Documentacao />} />}
          {isAdmin && <Route path="/admin/contas" element={<AdminContas user={user} />} />}
          {isAdmin && <Route path="/admin/prompts" element={<AdminPrompts />} />}
          <Route path="*" element={<Navigate to="/simulacoes" replace />} />
        </Routes>
      </main>
    </div>
  );
}
