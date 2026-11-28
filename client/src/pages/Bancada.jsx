import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, salvarArquivo } from '../api';

function fmt1(x) { return x == null ? '–' : (Math.round(x * 10) / 10).toFixed(1).replace('.', ','); }
function pct(x) { return x == null ? '–' : `${Math.round(x * 100)}%`; }
function nr(x) { return x == null ? '–' : Math.round(x); }

const CFG_PADRAO = { compradores: null, perfis: ['intuitivo', 'exemplar', 'iniciante'], reps: 1, aval: 'geral', rapidoConversa: true, paralelo: 1 };

// Bancada de testes: roda conversas inteiras do vendedor-IA com os compradores,
// avalia e junta os números. Serve para ver se a avaliação separa os perfis e se
// os compradores andam quando o trabalho é bom. Roda no servidor: dá para sair
// da tela e voltar.
export default function Bancada() {
  const [b, setB] = useState(null);
  const [compradores, setCompradores] = useState([]);
  const [perfis, setPerfis] = useState([]);
  const [cfg, setCfg] = useState(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const carregar = useCallback(() => api.bancada().then(setB).catch((e) => setError(e.message)), []);

  useEffect(() => {
    Promise.all([api.compradores(), api.materiais(), api.bancada()])
      .then(([cs, m, banc]) => {
        setCompradores(cs);
        setPerfis(m.perfis);
        setB(banc);
        const base = banc.cfg || CFG_PADRAO;
        setCfg({ ...CFG_PADRAO, ...base, compradores: base.compradores || cs.map((c) => c.id) });
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!b?.rodando) return undefined;
    const t = setInterval(carregar, 3000);
    return () => clearInterval(t);
  }, [b?.rodando, carregar]);

  const nome = (id) => (compradores.find((c) => c.id === id) || { nome: id }).nome;
  const curto = (id) => (compradores.find((c) => c.id === id) || { curto: id }).curto;
  const perfilNome = (id) => (perfis.find((p) => p.id === id) || { nome: id }).nome;

  function alternar(campo, valor) {
    setCfg((c) => ({ ...c, [campo]: c[campo].includes(valor) ? c[campo].filter((x) => x !== valor) : [...c[campo], valor] }));
  }

  async function rodar() {
    setError('');
    try { await api.rodarBancada(cfg); await carregar(); } catch (e) { setError(e.message); }
  }
  async function parar() {
    try { await api.pararBancada(); await carregar(); } catch (e) { setError(e.message); }
  }
  async function limpar() {
    if (!window.confirm('Limpar os resultados e apagar as conversas da bancada?')) return;
    try { await api.limparBancada(); await carregar(); } catch (e) { setError(e.message); }
  }
  async function baixar(formato) {
    try { salvarArquivo(await api.relatorioBancada(formato), formato === 'json' ? 'application/json' : 'text/markdown'); } catch (e) { setError(e.message); }
  }

  if (!b || !cfg) {
    return error
      ? <div className="alert error">{error}</div>
      : <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}><span className="spinner" /></div>;
  }

  const n = cfg.compradores.length * cfg.perfis.length * cfg.reps;
  const porConversa = 30 + (cfg.aval === 'nenhuma' ? 0 : cfg.aval === 'ambas' ? 12 : 8);

  return (
    <div>
      <div className="page-header">
        <div className="eyebrow">Gestão</div>
        <h2>Bancada de <span className="accent">testes</span></h2>
        <p>
          Conversas inteiras do vendedor-IA com os compradores, avaliadas e resumidas. Serve para ver se a
          avaliação separa os perfis e se os compradores andam quando o trabalho é bom. As conversas da
          bancada não entram no histórico e não ganham retorno escrito.
        </p>
        <div className="ornament" />
      </div>

      {error && <div className="alert error">{error}</div>}

      <div className="card bancada-form">
        <fieldset>
          <legend>Compradores</legend>
          {compradores.map((c) => (
            <label key={c.id}>
              <input type="checkbox" checked={cfg.compradores.includes(c.id)} onChange={() => alternar('compradores', c.id)} disabled={b.rodando} />
              <span>{c.nome}<small>{c.tipo}, {c.canalNome}</small></span>
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Perfis do vendedor-IA</legend>
          {perfis.map((p) => (
            <label key={p.id}>
              <input type="checkbox" checked={cfg.perfis.includes(p.id)} onChange={() => alternar('perfis', p.id)} disabled={b.rodando} />
              <span>{p.nome}</span>
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Rodada</legend>
          <label className="campo-linha">
            Repetições de cada combinação
            <select value={cfg.reps} onChange={(e) => setCfg({ ...cfg, reps: Number(e.target.value) })} disabled={b.rodando}>
              {[1, 2, 3].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
          <label className="campo-linha">
            Avaliação
            <select value={cfg.aval} onChange={(e) => setCfg({ ...cfg, aval: e.target.value })} disabled={b.rodando}>
              <option value="geral">Geral</option>
              <option value="ambas">Geral e pelo playbook</option>
              <option value="nenhuma">Só conversar</option>
            </select>
          </label>
          <label className="campo-linha">
            Conversas ao mesmo tempo
            <select value={cfg.paralelo} onChange={(e) => setCfg({ ...cfg, paralelo: Number(e.target.value) })} disabled={b.rodando}>
              {[1, 2, 3].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
          <label>
            <input type="checkbox" checked={cfg.rapidoConversa} onChange={(e) => setCfg({ ...cfg, rapidoConversa: e.target.checked })} disabled={b.rodando} />
            <span>Conversas com respostas rápidas<small>A avaliação usa o modelo padrão</small></span>
          </label>
        </fieldset>
        <p className="bancada-estimativa">
          {n
            ? `${n} conversa${n > 1 ? 's' : ''}, cerca de ${n * porConversa} chamadas ao modelo. Uma conversa leva de 3 a 10 minutos. Comece pequeno: dois perfis e um comprador já mostram bastante.`
            : 'Escolha pelo menos um comprador e um perfil.'}
        </p>
        <div className="bancada-botoes">
          {!b.rodando && <button className="btn btn-primary" disabled={!n} onClick={rodar}>Rodar a bancada</button>}
          {b.rodando && <button className="btn btn-secondary" onClick={parar}>Parar depois da conversa atual</button>}
          <button className="btn btn-outline" disabled={b.rodando || !b.linhas.length} onClick={limpar}>Limpar resultados</button>
          <button className="btn btn-outline" disabled={!b.linhas.length} onClick={() => baixar('md')}>Baixar relatório (.md)</button>
          <button className="btn btn-outline" disabled={!b.linhas.length} onClick={() => baixar('json')}>Baixar dados (.json)</button>
        </div>
        {b.status && <div className="alert bancada-status">{b.rodando && <span className="spinner spinner-sm" />} {b.status}</div>}
      </div>

      {!b.linhas.length ? (
        <p className="muted">Ainda não há resultados.</p>
      ) : (
        <>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Resumo</h3>
            <p className="sub">Média por combinação. Passo é a parte das conversas em que o comprador aceitou um próximo passo concreto.</p>
            <div className="md-tabela densa">
              <table>
                <thead>
                  <tr>
                    <th>Comprador</th><th>Perfil</th><th className="num">Conversas</th><th className="num">Nota geral</th><th className="num">Pelo playbook</th>
                    <th className="num">Passo</th><th className="num">Trocas</th><th className="num">Portões</th><th className="num">Objeção real</th><th className="num">Linhas recuperadas</th>
                  </tr>
                </thead>
                <tbody>
                  {b.resumo.map((r) => (
                    <tr key={`${r.comprador}-${r.perfil}`}>
                      <td>{nome(r.comprador)}</td><td>{perfilNome(r.perfil)}</td><td className="num">{r.n}</td>
                      <td className="num">{nr(r.geral)}</td><td className="num">{nr(r.playbook)}</td><td className="num">{pct(r.passo)}</td>
                      <td className="num">{fmt1(r.trocas)}</td><td className="num">{fmt1(r.portoes)}</td><td className="num">{pct(r.objecao)}</td><td className="num">{fmt1(r.recuperadas)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {b.leitura.length > 0 && <ul className="leitura-bancada">{b.leitura.map((l, i) => <li key={i}>{l}</li>)}</ul>}
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0 }}>Cada conversa</h3>
            <div className="md-tabela densa">
              <table>
                <thead>
                  <tr>
                    <th>#</th><th>Comprador</th><th>Perfil</th><th className="num">Trocas</th><th>Terminou</th><th>Passo combinado</th>
                    <th className="num">Portões</th><th>Confiança</th><th className="num">Geral</th><th className="num">Playbook</th>
                    <th className="num">Agress.</th><th className="num">Avisos</th><th className="num">Refeitos</th><th />
                  </tr>
                </thead>
                <tbody>
                  {b.linhas.map((l, i) => {
                    const m = l.m;
                    return (
                      <tr key={l.sessaoId} className={m.erro ? 'linha-erro' : ''}>
                        <td>{i + 1}</td><td>{curto(m.comprador)}</td><td>{perfilNome(m.perfil)}</td><td className="num">{m.trocas}</td>
                        <td>{m.terminou ? 'sim' : 'não'}</td><td>{m.erro || m.passo}</td><td className="num">{m.portoes}</td><td>{m.confianca}</td>
                        <td className="num">{m.geral ?? '–'}</td><td className="num">{m.playbook ?? '–'}</td><td className="num">{m.posicao || '–'}</td>
                        <td className="num">{m.avisos}</td><td className="num">{m.refeitos}</td>
                        <td><button className="btn btn-link" onClick={() => navigate(`/conversas/${l.sessaoId}`)}>ver</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
