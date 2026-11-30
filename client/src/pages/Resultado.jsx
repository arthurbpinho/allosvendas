import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { api, salvarArquivo } from '../api';
import Markdown from '../components/Markdown';
import RichText from '../components/RichText';
import ScoreBadge from '../components/ScoreBadge';
import { Turnos, Fala, lerCfg, gravarCfg, MODO_AVAL_ROTULO } from '../treino';
import { STATUS_ROTULO, dataHora } from './Conversas';

function fmt1(x) { return x == null ? '–' : (Math.round(x * 10) / 10).toFixed(1).replace('.', ','); }
const POSICOES = [1, 2, 3, 4, 5];
const NOME_POSICAO = { 1: 'Passivo', 2: 'Contido', 3: 'Assertivo', 4: 'Insistente', 5: 'Agressivo' };
const MARCA = { sim: ['sim', 'sim'], parcial: ['parcial', 'parcial'], 'não': ['nao', 'não'], 'n/a': ['na', 'não se aplica'] };
const ST = { ok: ['pronto', 'ok'], erro: ['erro', 'erro'], rodando: ['avaliando', 'rodando'], aguardando: ['aguardando', ''] };

function Progresso({ itens }) {
  return (
    <ul className="progresso">
      {itens.map((it) => {
        const st = ST[it.status] || ST.aguardando;
        return (
          <li key={`${it.tipo}-${it.id}`}>
            <span className={`st ${st[1]}`}>{st[0]}</span>
            <span>{it.tipo === 'etapa' ? 'Etapa do playbook' : 'Critério'}: {it.nome}{it.msg ? <span className="muted"> · {it.msg}</span> : null}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Criterios({ A }) {
  const ok = A.criterios.filter((c) => c.status === 'ok');
  if (!ok.length) return null;
  return (
    <div className="secao-av">
      <p className="sub">Oito critérios, cada um de 0 a 10, avaliados pelo que funciona numa venda, do jeito de cada vendedor. Agressividade é uma posição: o meio é o ponto bom.</p>
      {ok.map((c) => (
        <div key={c.id} className="linha-av">
          <div className="linha-nome">{c.nome}<small>{c.definicao}</small></div>
          <div className="linha-val">{c.nota}</div>
          <div className="linha-corpo">
            {c.formato === 'B' ? (
              <div className="regua" role="img" aria-label={`Posição ${c.posicao}, ${c.posicaoNome}`}>
                {POSICOES.map((i) => (
                  <div key={i} className={i === c.posicao ? `on${i === 1 || i === 5 ? ' ponta' : ''}` : ''}>{NOME_POSICAO[i]}</div>
                ))}
              </div>
            ) : (
              <div className="qualidades">
                {c.qualidades.map((q) => <span key={q.id} className={`qualidade q-${q.valor}`}>{q.nome}: {q.valor}</span>)}
              </div>
            )}
            <p className="analise"><RichText text={c.analise} /></p>
          </div>
        </div>
      ))}
    </div>
  );
}

function Etapas({ A }) {
  const ok = A.etapas.filter((e) => e.status === 'ok');
  if (!ok.length) return null;
  const barra = (rot, v) => (v == null ? null : (
    <>
      <span>{rot}</span>
      <div className="barra"><i style={{ width: `${Math.round(v * 10)}%` }} /></div>
      <span>{fmt1(v)}</span>
    </>
  ));
  return (
    <div className="secao-av">
      <p className="sub">Cada etapa do playbook vale de 0 a 10: metade pela execução (fez o que o playbook manda?) e metade pela qualidade (fez bem?).</p>
      {ok.map((e) => (
        <div key={e.id} className="linha-av">
          <div className="linha-nome">{e.nome}</div>
          <div className="linha-val">{fmt1(e.nota)}</div>
          <div className="linha-corpo">
            <div className="barras">{barra('Execução', e.execucao)}{barra('Qualidade', e.qualidade)}</div>
            <ul className="itens">
              {e.itens.map((it) => {
                const m = MARCA[it.valor] || MARCA['não'];
                return (
                  <li key={it.id}>
                    <span className={`mk ${m[0]}`} role="img" aria-label={m[1]} title={m[1]} />
                    <span>{it.rotulo}</span>
                  </li>
                );
              })}
            </ul>
            <p className="analise"><RichText text={e.analise} /></p>
          </div>
        </div>
      ))}
    </div>
  );
}

function Legado({ s, isAdmin }) {
  return (
    <div>
      <div className="page-header">
        <div className="eyebrow"><Link to="/conversas">Histórico</Link> · versão anterior</div>
        <h2>{s.comprador.nome}</h2>
        <p style={{ margin: 0 }}>{isAdmin && <>{s.vendedor} · </>}{s.trocas} trocas · {dataHora(s.iniciadaEm)}</p>
        <div className="ornament" />
      </div>
      <div className="alert">Conversa da versão anterior do treino. Ela fica no histórico só para consulta.</div>
      {s.avaliacao && (
        <div className="card">
          <div className="relatorio-nota"><span className="post-stat-label">Nota</span><ScoreBadge score={s.avaliacao.nota} size="xl" /></div>
          <div className="relatorio-texto"><RichText text={s.avaliacao.texto} /></div>
        </div>
      )}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Transcrição</h3>
        <div className="log-detail">
          {s.mensagens.map((m, i) => (
            <div key={i} className={`msg ${m.autor === 'vendedor' ? 'user' : 'assistant'}`}>
              <strong>{m.autor === 'vendedor' ? 'Vendedor' : s.comprador.nome}</strong>
              <div style={{ whiteSpace: 'pre-wrap' }}><RichText text={m.texto} /></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Resultado({ user }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [cfg, setCfg] = useState(lerCfg);
  const [ocupado, setOcupado] = useState(false);
  const isAdmin = user.role === 'admin';

  const carregar = useCallback(() => api.sessao(id).then(setS).catch((e) => setError(e.message)), [id]);
  useEffect(() => { carregar(); }, [carregar]);

  // A avaliação roda em segundo plano no servidor: consulta até terminar.
  const rodando = !!s && !s.legado && (s.status === 'avaliando' || s.avaliacao?.verPlaybook === 'rodando');
  useEffect(() => {
    if (!rodando) return undefined;
    const t = setInterval(carregar, 3000);
    return () => clearInterval(t);
  }, [rodando, carregar]);

  async function acao(fn) {
    setError('');
    setOcupado(true);
    try { setS(await fn()); } catch (e) { setError(e.message); } finally { setOcupado(false); }
  }

  async function baixar() {
    try { salvarArquivo(await api.relatorio(id)); } catch (e) { setError(e.message); }
  }

  async function excluir() {
    if (!window.confirm('Excluir esta conversa? Ela sai do histórico e não volta.')) return;
    try {
      await api.excluirSessao(id);
      navigate('/conversas');
    } catch (e) { setError(e.message); }
  }

  async function novaConversa() {
    try {
      const nova = await api.iniciarSessao({
        compradorId: s.comprador.id, modo: s.modo, perfil: s.perfil?.id, modoAval: s.modoAval, rapido: lerCfg().rapido,
      });
      navigate(`/conversa/${nova.id}`);
    } catch (e) { setError(e.message); }
  }

  if (!s) {
    return error
      ? <div className="alert error">{error}</div>
      : <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}><span className="spinner" /></div>;
  }
  if (s.legado) return <Legado s={s} isAdmin={isAdmin} />;

  const c = s.comprador;
  const A = s.avaliacao;
  const souDono = s.userId === user.id;
  const podeAgir = souDono || isAdmin;
  const modoPb = A?.modo === 'playbook';
  const nota = A ? A.nota : null;
  const pronto = nota != null;
  const itensProgresso = A ? [
    ...A.criterios.map((x) => ({ ...x, tipo: 'criterio' })),
    ...(modoPb ? A.etapas.map((x) => ({ ...x, tipo: 'etapa' })) : []),
  ] : [];
  const bastidores = isAdmin && cfg.bastidores;

  return (
    <div className="resultado">
      <div className="page-header">
        <div className="eyebrow">
          <Link to={s.bancada ? '/admin/bancada' : '/conversas'}>{s.bancada ? 'Bancada de testes' : 'Histórico'}</Link> · {STATUS_ROTULO[s.status] || s.status}
        </div>
        <h2>{c.nome}, {c.tipo}{s.perfil ? <span className="titulo-perfil">, vendedor-IA {s.perfil.nome.toLowerCase()}</span> : null}</h2>
        <p style={{ margin: 0 }}>
          {isAdmin && <>{s.vendedor} · </>}{c.canalNome} · {s.trocas} trocas · {MODO_AVAL_ROTULO[A?.modo || s.modoAval]} · {dataHora(s.iniciadaEm)}
        </p>
        <div className="ornament" />
      </div>

      {error && <div className="alert error">{error}</div>}

      {(s.status === 'em_andamento' || s.status === 'encerrada') && souDono && (
        <div className="card">
          <p style={{ marginTop: 0 }}>{s.status === 'em_andamento' ? 'Esta conversa ainda está aberta.' : 'Esta conversa terminou e ainda não foi avaliada.'}</p>
          <button className="btn btn-primary" onClick={() => navigate(`/conversa/${s.id}`)}>
            {s.status === 'em_andamento' ? 'Continuar a conversa' : 'Ir para a avaliação'}
          </button>
        </div>
      )}

      {A && !pronto && (s.status === 'avaliando' || s.status === 'erro_avaliacao') && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>{s.status === 'avaliando' ? 'Avaliando a conversa' : 'A avaliação não terminou'}</h3>
          <p className="sub">
            {s.status === 'avaliando'
              ? `Cada critério${modoPb ? ' e cada etapa do playbook' : ''} é lido por um avaliador separado. Leva alguns minutos; pode sair desta tela e voltar depois.`
              : `Alguns avaliadores não responderam${isAdmin && s.erroAvaliacao ? ` (código ${s.erroAvaliacao})` : ''}. Avaliar de novo roda só o que falta.`}
          </p>
          <Progresso itens={itensProgresso} />
          {s.status === 'erro_avaliacao' && podeAgir && (
            <button className="btn btn-primary" disabled={ocupado} onClick={() => acao(() => api.avaliar(id))}>Avaliar de novo</button>
          )}
        </div>
      )}

      {pronto && (
        <>
          <div className="placar anel-aura">
            <div className="nota-final">{nota}<small>de 100</small></div>
            <div className="parciais">
              {modoPb ? (
                <>
                  <div className="parcial-bloco"><b>{fmt1(A.metodo)}</b><span>Estrutura pelo playbook, 70%</span><p>Se seguiu cada etapa do playbook, e se fez bem.</p></div>
                  <div className="parcial-bloco"><b>{fmt1(A.venda)}</b><span>Venda, 30%</span><p>Se a venda aconteceu em cada um dos oito critérios.</p></div>
                </>
              ) : (
                <div className="parcial-bloco"><b>{fmt1(A.venda)}</b><span>Média dos oito critérios</span><p>A venda avaliada do jeito de cada vendedor, sem cobrar roteiro.</p></div>
              )}
            </div>
          </div>

          {A.aviso.length > 0 && (
            <div className="aviso-grave" role="note">
              <h3>Aviso: afirmação que o portfólio não sustenta</h3>
              <ul>{A.aviso.map((x, i) => <li key={i}><RichText text={x} /></li>)}</ul>
              <p className="muted">O aviso não muda a nota. Ele existe para o gestor ver.</p>
            </div>
          )}

          {!modoPb && A.playbook != null && (
            <div className="placar-2">
              <div className="n">{A.playbook}</div>
              <p>
                <strong>Com o playbook, a nota seria {A.playbook}.</strong> Na versão final, a estrutura da conversa
                conferida contra o playbook vale 70% (aqui, {fmt1(A.metodo)}) e a venda vale 30% ({fmt1(A.venda)}).
                As etapas estão em “Ver a estrutura, etapa por etapa”.
              </p>
            </div>
          )}
          {!modoPb && A.playbook == null && A.verPlaybook === 'rodando' && (
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Conferindo pelo playbook</h3>
              <Progresso itens={A.etapas.map((x) => ({ ...x, tipo: 'etapa' }))} />
            </div>
          )}
          {!modoPb && A.playbook == null && A.verPlaybook !== 'rodando' && podeAgir && (
            <div className="chamada-playbook">
              <p>
                Na versão final, a empresa entrega o playbook dela e o vendedor estuda antes. Quer ver como esta
                mesma conversa seria avaliada pelo playbook de exemplo?
                {A.verPlaybook === 'erro' && <span className="erro-linha"> A conferência anterior não terminou; tentar de novo roda só o que falta.</span>}
              </p>
              <button className="btn btn-outline btn-sm" disabled={ocupado} onClick={() => acao(() => api.avaliarPlaybook(id))}>
                Ver como fica com o playbook
              </button>
            </div>
          )}
          {modoPb && A.geral != null && (
            <p className="muted" style={{ margin: '-6px 0 20px' }}>Avaliação geral, só com os oito critérios: {A.geral} de 100.</p>
          )}
        </>
      )}

      {pronto && (A.sintese || podeAgir) && (
        <div className="card retorno">
          <h3 style={{ marginTop: 0 }}>O retorno</h3>
          {A.sintese?.status === 'ok' && <div className="sintese"><Markdown text={A.sintese.texto} /></div>}
          {(A.sintese?.status === 'rodando' || (!A.sintese && s.status === 'avaliando')) && <p className="muted">Escrevendo o retorno…</p>}
          {A.sintese?.status === 'erro' && (
            <p className="erro-linha">
              O retorno não foi escrito.{' '}
              {podeAgir && <button className="btn btn-link" disabled={ocupado} onClick={() => acao(() => api.avaliar(id))}>Escrever de novo</button>}
            </p>
          )}
          {!A.sintese && s.status === 'avaliada' && podeAgir && (
            <p>
              Esta conversa foi avaliada sem o retorno escrito.{' '}
              <button className="btn btn-link" disabled={ocupado} onClick={() => acao(() => api.avaliar(id))}>Escrever o retorno</button>
            </p>
          )}
        </div>
      )}

      {A && A.criterios.some((x) => x.status === 'ok') && (
        <details className="det-av" open={!pronto}>
          <summary>Ver a venda, critério por critério</summary>
          <Criterios A={A} />
        </details>
      )}
      {A && (modoPb || A.playbook != null) && A.etapas.some((x) => x.status === 'ok') && (
        <details className="det-av" open={!pronto}>
          <summary>Ver a estrutura, etapa por etapa</summary>
          <Etapas A={A} />
        </details>
      )}

      <details className="det-av">
        <summary>Ver a conversa</summary>
        {isAdmin && (
          <label className="toggle-estado" style={{ margin: '10px 0' }}>
            <input type="checkbox" checked={cfg.bastidores} onChange={(e) => setCfg(gravarCfg({ bastidores: e.target.checked }))} />
            Mostrar bastidores do comprador
          </label>
        )}
        <div className={`palco palco-leitura ${c.canal}`}>
          <div className="palco-msgs">
            {s.turnos.length ? <Turnos sessao={s} bastidores={bastidores} nomeVendedor={souDono ? 'Você' : 'Vendedor'} /> : (
              <p className="palco-vazio">A conversa não teve mensagens.</p>
            )}
          </div>
        </div>
        {c.previa && c.canal !== 'whatsapp' && <p className="muted"><Fala texto={`${c.curto}: [${c.previa.dia}, ${c.previa.hora}] ${c.previa.texto}`} /></p>}
      </details>

      <div className="resultado-acoes">
        <button className="btn btn-outline" onClick={() => navigate(s.bancada ? '/admin/bancada' : '/inicio')}>Voltar</button>
        {pronto && <button className="btn btn-outline" onClick={baixar}>Baixar a conversa e a avaliação (.md)</button>}
        {isAdmin && !s.bancada && !rodando && <button className="btn btn-outline btn-excluir" onClick={excluir}>Excluir conversa</button>}
        {souDono && !s.bancada && s.status !== 'em_andamento' && (
          <button className="btn btn-primary" onClick={novaConversa}>Nova conversa com {c.curto}</button>
        )}
      </div>
    </div>
  );
}
