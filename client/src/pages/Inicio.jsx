import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api } from '../api';
import { lerCfg, gravarCfg, ICONE_CANAL } from '../treino';

// Tela inicial: como avaliar, os casos (um por momento do cliente) e o vendedor-IA.
export default function Inicio({ user }) {
  const [compradores, setCompradores] = useState(null);
  const [mat, setMat] = useState(null);
  const [cfg, setCfg] = useState(lerCfg);
  const [emAndamento, setEmAndamento] = useState(null);
  const [assistir, setAssistir] = useState(null); // comprador escolhido para o vendedor-IA
  const [perfil, setPerfil] = useState('intuitivo');
  const [abrindo, setAbrindo] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const isAdmin = user.role === 'admin';

  useEffect(() => {
    Promise.all([api.compradores(), api.materiais()])
      .then(([c, m]) => { setCompradores(c); setMat(m); })
      .catch((e) => setError(e.message));
    api.sessoes()
      .then((l) => setEmAndamento(l.find((s) => s.userId === user.id && s.status === 'em_andamento' && !s.legado) || null))
      .catch(() => {});
  }, [user.id]);

  function mudar(parcial) { setCfg(gravarCfg(parcial)); }

  async function comecarAvatar() {
    setAbrindo(true);
    setError('');
    try {
      const s = await api.iniciarSessao({
        compradorId: assistir.id, modo: 'avatar', perfil, modoAval: cfg.modoAval, rapido: cfg.rapido,
      });
      navigate(`/conversa/${s.id}`);
    } catch (e) {
      setError(e.message);
      setAbrindo(false);
      setAssistir(null);
    }
  }

  const prontos = mat?.prontos || {};
  const playbookPronto = prontos.playbook !== false;

  return (
    <div>
      <section className="page-hero anel-aura">
        <div className="page-hero-texto">
          <div className="eyebrow">Aura Simulações · simulação de vendas</div>
          <h2>Escolha a <span className="accent">conversa</span></h2>
          <p>
            Planos empresariais da Aura Saúde. Três conversas que o time comercial tem de verdade, em
            três momentos da vida de um cliente: a ligação que ninguém pediu, a reunião de decisão e a
            renovação com reajuste. Converse do seu jeito. No fim, você recebe uma avaliação da venda e
            um retorno escrito.
          </p>
          <p className="hero-link">Primeira vez? <Link to="/como-jogar">Veja como jogar</Link>, com uma demonstração feita pela IA.</p>
        </div>
      </section>

      {error && <div className="alert error">{error}</div>}

      {emAndamento && (
        <div className="alert faixa-retomar">
          Você tem uma conversa em andamento com {emAndamento.compradorNome}.{' '}
          <button className="btn btn-link" onClick={() => navigate(`/conversa/${emAndamento.id}`)}>Continuar</button>
        </div>
      )}

      {mat && !prontos.conversa && (
        <div className="alert error">O treino ainda não está configurado: o gestor precisa subir os prompts em Gestão → Prompts.</div>
      )}

      <div className="card inicio-ajustes">
        <fieldset className="modo-aval">
          <legend>Como avaliar</legend>
          <label className={cfg.modoAval === 'geral' ? 'ativo' : ''}>
            <input type="radio" name="modo-aval" value="geral" checked={cfg.modoAval === 'geral'} onChange={() => mudar({ modoAval: 'geral' })} />
            <span><b>Avaliação geral</b><small>Para demonstração. Mede a venda feita do seu jeito. Não é preciso conhecer o playbook.</small></span>
          </label>
          <label className={`${cfg.modoAval === 'playbook' ? 'ativo' : ''}${playbookPronto ? '' : ' desativado'}`}>
            <input type="radio" name="modo-aval" value="playbook" checked={cfg.modoAval === 'playbook'} disabled={!playbookPronto} onChange={() => mudar({ modoAval: 'playbook' })} />
            <span><b>Pelo playbook</b><small>Versão final. A estrutura da conversa também é conferida contra o <Link to="/material/playbook">playbook de exemplo</Link>.</small></span>
          </label>
        </fieldset>
        <div className="ajustes-linha">
          <label className="toggle-estado">
            <input type="checkbox" checked={cfg.rapido} onChange={(e) => mudar({ rapido: e.target.checked })} />
            Respostas rápidas, para testar
          </label>
          {isAdmin && (
            <label className="toggle-estado">
              <input type="checkbox" checked={cfg.bastidores} onChange={(e) => mudar({ bastidores: e.target.checked })} />
              Mostrar bastidores do comprador
            </label>
          )}
        </div>
        <p className="nota-ilustrativa">
          Dados institucionais da apresentação da Aura Saúde (2026). Produtos, preços e regras comerciais
          ilustrativos, para o treino. <Link to="/material/portfolio">Abrir o portfólio</Link>
        </p>
      </div>

      {!compradores && !error ? (
        <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}><span className="spinner" /></div>
      ) : compradores && compradores.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '40px 24px', color: 'var(--ink-soft)' }}>
          Nenhum comprador cadastrado ainda. O gestor sobe os compradores em Gestão → Prompts.
        </div>
      ) : (
        <>
          <div className="secao-titulo">
            <h3>Os compradores</h3>
            <span>um por momento do cliente</span>
          </div>
          <div className="funil">
            {(compradores || []).map((c, i) => (
              <article key={c.id} className="funil-etapa">
                <header className="funil-cabeca">
                  <span className="funil-icone" aria-hidden="true">{ICONE_CANAL[c.canal]}</span>
                  <span className="funil-num">{String(i + 1).padStart(2, '0')}</span>
                </header>
                <div className="funil-corpo">
                  <p className="funil-rotulo"><strong>{c.tipoRotulo}</strong> <span>· {c.situacao}</span></p>
                  <h3 className="funil-nome">{c.nome}</h3>
                  <p className="funil-empresa">{c.empresa}</p>
                  <p className="funil-resumo">{c.resumo}</p>
                  <dl className="funil-meta">
                    <div><dt>Canal</dt><dd>{c.canalNome}, {c.duracao}</dd></div>
                    <div><dt>Dificuldade</dt><dd>{c.dificuldade}</dd></div>
                  </dl>
                  <div className="funil-acoes">
                    <button className="btn btn-primary" disabled={!prontos.conversa} onClick={() => navigate(`/compradores/${c.id}`)}>Conversar</button>
                    <button className="btn btn-outline" disabled={!prontos.avatar} onClick={() => { setAssistir(c); setPerfil('intuitivo'); }}>
                      Assistir vendedor-IA
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {assistir && mat && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !abrindo) setAssistir(null); }}>
          <div className="modal" style={{ maxWidth: 560 }}>
            <h3>Assistir um vendedor-IA com {assistir.nome}</h3>
            <p className="modal-sub">
              Um vendedor simulado conversa no seu lugar, com o perfil que você escolher. Você assiste e,
              no fim, vê a avaliação. O perfil Intuitivo é o mais parecido com quem testa.
            </p>
            <div className="perfis">
              {mat.perfis.map((p) => (
                <label key={p.id} className={perfil === p.id ? 'ativo' : ''}>
                  <input type="radio" name="perfil" value={p.id} checked={perfil === p.id} onChange={() => setPerfil(p.id)} />
                  <span><b>{p.nome}</b><small>{p.resumo}</small></span>
                </label>
              ))}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-outline" onClick={() => setAssistir(null)} disabled={abrindo}>Cancelar</button>
              <button type="button" className="btn btn-primary" onClick={comecarAvatar} disabled={abrindo}>
                {abrindo ? 'Abrindo…' : 'Começar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
