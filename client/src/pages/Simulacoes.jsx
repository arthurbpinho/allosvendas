import { Link } from 'react-router-dom';
import { SIMULACOES, ATENDIMENTO_REAL } from '../simulacoes';
import { ICONS } from '../icons';

// Início do Aura Simulações: as simulações disponíveis e as que estão em produção.
export default function Simulacoes({ user }) {
  const isAdmin = user.role === 'admin';
  const [vendas, ...proximas] = SIMULACOES;

  return (
    <div>
      <section className="page-hero anel-aura">
        <div className="page-hero-texto">
          <div className="eyebrow">Aura Saúde · simulações com IA</div>
          <h2>Aura <span className="accent">Simulações</span></h2>
          <p>
            Situações reais do dia a dia da Aura, vividas com pessoas simuladas por IA antes de acontecerem
            de verdade. Cada simulação termina com uma avaliação e um retorno escrito. Vendas é o primeiro
            passo; as próximas já estão em produção.
          </p>
        </div>
      </section>

      <article className="sim-destaque">
        <div className="sim-destaque-texto">
          <div className="sim-status disponivel">Disponível</div>
          <h3>{vendas.nome}</h3>
          <p>{vendas.resumo}</p>
        </div>
        <div className="sim-destaque-acoes">
          <Link to={vendas.para} className="btn btn-primary">Começar</Link>
          <Link to="/como-jogar" className="btn btn-outline">{ICONS.comoJogar} Como jogar</Link>
          {isAdmin && (
            <Link to="/equipe" className="btn btn-outline">{ICONS.grafico} Dados da equipe de vendas</Link>
          )}
        </div>
      </article>

      <article className="sim-real" aria-disabled="true">
        <div className="sim-real-icone" aria-hidden="true">{ICONS.avaliarReal}</div>
        <div>
          <div className="sim-status em-producao">{ICONS.emProducao} Em produção</div>
          <h3>{ATENDIMENTO_REAL.nome}</h3>
          <p>{ATENDIMENTO_REAL.resumo}</p>
        </div>
        <span className="btn btn-outline sim-real-botao" aria-hidden="true">Enviar atendimento</span>
      </article>

      <div className="secao-titulo">
        <h3>Próximas simulações</h3>
        <span>em produção</span>
      </div>
      <div className="sim-grade">
        {proximas.map((s) => (
          <article key={s.id} className="sim-card em-producao" aria-disabled="true">
            <div className="sim-status em-producao">{ICONS.emProducao} Em produção</div>
            <h4>{s.nome}</h4>
            <p>{s.resumo}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
