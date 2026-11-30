import { useState } from 'react';
import { api } from '../api';

// Login direto: sem cadastro, sem visitante. As contas são criadas pelo gestor.
export default function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const user = await api.login(username, password);
      onLogin(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-container">
      <section className="login-marca">
        <img src="/brand/aura-saude-negativo.png" alt="Aura Saúde" />
        <div className="login-marca-texto">
          <div className="login-eyebrow">Simulações com IA · Aura Saúde</div>
          <h1>Aura Simulações</h1>
          <p className="login-slogan">Saúde de qualidade, pertinho de você.</p>
          <p className="login-desc">
            Viva situações reais do dia a dia da Aura com pessoas simuladas por IA e receba uma avaliação
            e um retorno escrito. A primeira simulação é a de vendas; as próximas estão em produção.
          </p>
        </div>
        <div className="login-rodape">Aura Saúde · uso interno</div>
      </section>

      <div className="login-form-lado">
        <div className="login-card">
          <h2>Entrar</h2>
          <p className="subtitle">Use o acesso que o seu gestor criou.</p>

          <form onSubmit={handleSubmit}>
            <div>
              <label htmlFor="username">Usuário</label>
              <input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                required
              />
            </div>
            <div>
              <label htmlFor="password">Senha</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>

            {error && <div className="alert error">{error}</div>}

            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Entrando…' : 'Entrar'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
