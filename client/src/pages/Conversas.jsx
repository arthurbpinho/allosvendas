import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import ScoreBadge from '../components/ScoreBadge';
import { MODO_AVAL_ROTULO } from '../treino';

export const STATUS_ROTULO = {
  em_andamento: 'Em andamento',
  encerrada: 'Aguardando avaliação',
  avaliando: 'Avaliando…',
  avaliada: 'Avaliada',
  erro_avaliacao: 'Falha na avaliação',
};

export function dataHora(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// Histórico. O vendedor vê as próprias conversas; o gestor, as de toda a equipe.
// As conversas da bancada de testes ficam na bancada.
export default function Conversas({ user }) {
  const [lista, setLista] = useState(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const isAdmin = user.role === 'admin';

  useEffect(() => {
    api.sessoes().then(setLista).catch((e) => setError(e.message));
  }, []);

  function abrir(s) {
    const aberta = !s.legado && (s.status === 'em_andamento' || s.status === 'encerrada') && s.userId === user.id;
    navigate(aberta ? `/conversa/${s.id}` : `/conversas/${s.id}`);
  }

  return (
    <div>
      <div className="page-header">
        <div className="eyebrow">Histórico</div>
        <h2>{isAdmin ? <>Conversas da <span className="accent">equipe</span></> : <>Minhas <span className="accent">conversas</span></>}</h2>
        <p>Cada conversa guarda a transcrição, a avaliação e o retorno escrito.</p>
        <div className="ornament" />
      </div>

      {error && <div className="alert error">{error}</div>}

      {!lista && !error && <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}><span className="spinner" /></div>}

      {lista && lista.length === 0 && (
        <div className="card" style={{ textAlign: 'center', padding: '40px 24px', color: 'var(--ink-soft)' }}>
          Nenhuma conversa ainda. Escolha uma conversa de treino para começar.
        </div>
      )}

      {lista && lista.length > 0 && (
        <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>Data</th>
                {isAdmin && <th>Vendedor</th>}
                <th>Comprador</th>
                <th>Quem conversou</th>
                <th>Avaliação</th>
                <th>Trocas</th>
                <th>Situação</th>
                <th>Nota</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((s) => (
                <tr key={s.id} onClick={() => abrir(s)} style={{ cursor: 'pointer' }}>
                  <td>{dataHora(s.iniciadaEm)}</td>
                  {isAdmin && <td>{s.vendedor}</td>}
                  <td>{s.compradorNome}{s.tipo ? <div className="prompt-enviado">{s.tipo}{s.canalNome ? `, ${s.canalNome}` : ''}</div> : null}</td>
                  <td>{s.legado ? 'versão anterior' : s.demo ? 'demonstração (como jogar)' : s.perfil ? `vendedor-IA ${s.perfil.nome.toLowerCase()}` : 'conversa própria'}</td>
                  <td>{s.modoAval ? MODO_AVAL_ROTULO[s.modoAval] : '—'}</td>
                  <td>{s.trocas}</td>
                  <td>{STATUS_ROTULO[s.status] || s.status}{s.aviso ? <span className="chip chip-aviso" title="A avaliação registrou um aviso de credibilidade">aviso</span> : null}</td>
                  <td>{s.nota !== null && s.nota !== undefined ? <ScoreBadge score={s.nota} /> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
