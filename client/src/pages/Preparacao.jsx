import { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { api } from '../api';
import Markdown from '../components/Markdown';
import { lerCfg, gravarCfg, ICONE_CANAL, iniciais } from '../treino';

// Antes da conversa: a ficha do caso (o que o vendedor sabe), o portfólio, o
// playbook e como a conversa vai ser avaliada.
export default function Preparacao() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [comprador, setComprador] = useState(null);
  const [mat, setMat] = useState(null);
  const [cfg, setCfg] = useState(lerCfg);
  const [aba, setAba] = useState('ficha');
  const [error, setError] = useState('');
  const [iniciando, setIniciando] = useState(false);

  useEffect(() => {
    Promise.all([api.comprador(id), api.materiais()])
      .then(([c, m]) => { setComprador(c); setMat(m); })
      .catch((e) => setError(e.message));
  }, [id]);

  async function iniciar() {
    setIniciando(true);
    setError('');
    try {
      const s = await api.iniciarSessao({ compradorId: id, modo: 'manual', modoAval: cfg.modoAval, rapido: cfg.rapido });
      navigate(`/conversa/${s.id}`);
    } catch (e) {
      setError(e.message);
      setIniciando(false);
    }
  }

  if (error && !comprador) return <div className="alert error">{error}</div>;
  if (!comprador || !mat) {
    return <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}><span className="spinner" /></div>;
  }

  const pb = cfg.modoAval === 'playbook';
  const etapas = mat.etapas.filter((e) => e.contatos.includes(comprador.tipo));
  const abas = [
    ['ficha', 'Ficha do caso'],
    ['portfolio', 'Portfólio da Aura'],
    ['playbook', pb ? 'Playbook' : 'Playbook (opcional)'],
    ['avaliacao', 'Como é avaliado'],
  ];

  return (
    <div>
      <div className="page-header">
        <div className="eyebrow"><Link to="/inicio">Conversas de treino</Link> · Preparação</div>
        <div className="prep-titulo">
          <span className="comprador-avatar grande" aria-hidden="true">{iniciais(comprador)}</span>
          <div>
            <p className="funil-rotulo" style={{ margin: 0 }}><strong>{comprador.tipoRotulo}</strong>, {comprador.situacao}</p>
            <h2>{comprador.nome}</h2>
            <p style={{ margin: 0 }}>{comprador.empresa}</p>
            <div className="comprador-tags">
              <span className="tag-pill tag-canal">{ICONE_CANAL[comprador.canal]} {comprador.canalNome}, {comprador.duracao}</span>
              <span className="tag-pill">Dificuldade: {comprador.dificuldade}</span>
            </div>
          </div>
        </div>
        <div className="ornament" />
      </div>

      <div className="prep-abas" role="tablist">
        {abas.map(([k, rotulo]) => (
          <button key={k} type="button" role="tab" aria-selected={aba === k} className={`prep-aba ${aba === k ? 'ativa' : ''}`} onClick={() => setAba(k)}>
            {rotulo}
          </button>
        ))}
      </div>

      <div className="card prep-conteudo">
        {aba === 'ficha' && <Markdown text={comprador.ficha} />}
        {aba === 'portfolio' && <Markdown text={mat.portfolio} />}
        {aba === 'playbook' && (
          <>
            {!pb && <p className="dica-geral">Na avaliação geral ninguém espera que você conheça o playbook. Ele está aqui para consulta.</p>}
            <Markdown text={mat.playbook} />
          </>
        )}
        {aba === 'avaliacao' && (
          <div className="md">
            <p>
              {pb
                ? 'Pelo playbook: oito critérios de venda (30% da nota) e as quatro etapas do playbook (70%).'
                : 'Avaliação geral: oito critérios de venda, cada um de 0 a 10, avaliados pelo que funciona numa venda, do seu jeito. A nota é a média, de 0 a 100.'}
            </p>
            <h5>Os critérios</h5>
            <ol className="criterios-lista">
              {mat.criterios.map((c) => (
                <li key={c.id}><strong className="criterio-nome">{c.nome}:</strong> {c.definicao}</li>
              ))}
            </ol>
            {pb && (
              <>
                <h5>As etapas do playbook nesta conversa</h5>
                <ul className="etapas-lembrete">
                  {etapas.map((e) => <li key={e.id}><b>{e.nome}</b> {e.lembrete}</li>)}
                </ul>
              </>
            )}
          </div>
        )}
      </div>

      {error && <div className="alert error">{error}</div>}

      <div className="prep-acoes">
        <div className="prep-modo">
          <span>Avaliação:</span>
          <div className="seg" role="radiogroup" aria-label="Como avaliar">
            <button type="button" role="radio" aria-checked={!pb} className={!pb ? 'on' : ''} onClick={() => setCfg(gravarCfg({ modoAval: 'geral' }))}>Geral</button>
            <button
              type="button"
              role="radio"
              aria-checked={pb}
              className={pb ? 'on' : ''}
              disabled={!mat.prontos.playbook}
              onClick={() => setCfg(gravarCfg({ modoAval: 'playbook' }))}
            >
              Pelo playbook
            </button>
          </div>
          <p>{comprador.inicio || 'Quem começa é você.'} A conversa termina quando o comprador encerra ou quando você clica em encerrar.</p>
        </div>
        <button className="btn btn-primary btn-lg" onClick={iniciar} disabled={iniciando || !mat.prontos.conversa}>
          {iniciando ? 'Abrindo…' : 'Começar a conversa'}
        </button>
      </div>
    </div>
  );
}
