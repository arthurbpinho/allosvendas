import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import ScoreBadge from '../components/ScoreBadge';

const NOME_POSICAO = { 1: 'passivo', 2: 'contido', 3: 'assertivo', 4: 'insistente', 5: 'agressivo' };

const num = (x) => (x == null ? '—' : String(x).replace('.', ','));
const dataCurta = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const ancora = (id) => `vendedor-${String(id).replace(/[^a-z0-9-]/gi, '')}`;

// Cor sequencial de uma nota de 0 a 10: o teal da marca misturado à superfície.
function corDaNota(n) {
  const p = Math.round(12 + (Math.max(0, Math.min(10, n)) / 10) * 78);
  return { background: `color-mix(in srgb, var(--brand) ${p}%, var(--surface))`, color: p > 52 ? 'var(--on-brand)' : 'var(--ink)' };
}

// Dados da equipe de vendas (gestor): ranking, mapa de critérios e um cartão
// por vendedor, com a evolução, os critérios e o comentário.
export default function Equipe() {
  const [dados, setDados] = useState(null);
  const [exemplo, setExemplo] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setDados(null);
    setError('');
    api.equipe(exemplo).then(setDados).catch((e) => setError(e.message));
  }, [exemplo]);

  const semDados = dados && !dados.exemplo && dados.equipe.avaliadas === 0;

  return (
    <div>
      <div className="page-header">
        <div className="eyebrow">Simulação de vendas · gestão</div>
        <h2>Dados da equipe de <span className="accent">vendas</span></h2>
        <p>
          Notas das conversas avaliadas de cada vendedor, os critérios em que cada um vai bem ou mal e um
          comentário sobre o próximo treino. Contam só as conversas próprias: as do vendedor-IA, as
          demonstrações e a bancada ficam de fora.
        </p>
        <div className="ornament" />
      </div>

      {error && <div className="alert error">{error}</div>}

      {exemplo && (
        <div className="alert eq-faixa-exemplo">
          <span>Você está vendo <b>dados fictícios</b>, só para mostrar como o painel fica com uma equipe treinando.</span>
          <button className="btn btn-outline btn-sm" onClick={() => setExemplo(false)}>Voltar aos dados reais</button>
        </div>
      )}

      {!dados && !error && <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}><span className="spinner" /></div>}

      {semDados && (
        <div className="card eq-vazio">
          <h3>Ainda não há conversas avaliadas</h3>
          <p>
            O painel se monta sozinho conforme a equipe conversa e pede a avaliação. Até lá, dá para ver como
            ele fica com uma equipe fictícia.
          </p>
          <button className="btn btn-primary" onClick={() => setExemplo(true)}>Ver um exemplo</button>
        </div>
      )}
      {semDados && dados.vendedores.length > 0 && <Cartoes dados={dados} />}

      {dados && !semDados && <Painel dados={dados} />}
    </div>
  );
}

function Painel({ dados }) {
  const { equipe, vendedores } = dados;
  const comNota = vendedores.filter((v) => v.media != null);
  return (
    <>
      <div className="eq-kpis">
        <div className="eq-kpi">
          <span>Vendedores treinando</span>
          <b>{equipe.ativos}<small> de {equipe.pessoas}</small></b>
        </div>
        <div className="eq-kpi">
          <span>Conversas avaliadas</span>
          <b>{equipe.avaliadas}<small> de {equipe.conversas}</small></b>
        </div>
        <div className="eq-kpi">
          <span>Média da equipe</span>
          <b>{equipe.media ?? '—'}<small> / 100</small></b>
        </div>
        <div className="eq-kpi">
          <span>Avisos de credibilidade</span>
          <b className={equipe.avisos ? 'eq-kpi-alerta' : ''}>{equipe.avisos}</b>
        </div>
      </div>

      <div className="eq-duas">
        <section className="card eq-grafico">
          <h3>Média por vendedor</h3>
          <p className="eq-legenda">Nota geral de 0 a 100. A linha tracejada é a média da equipe.</p>
          <Ranking vendedores={comNota} mediaEquipe={equipe.media} />
        </section>
        <section className="card eq-grafico">
          <h3>Critérios da equipe</h3>
          <p className="eq-legenda">Média de cada critério, de 0 a 10, em todas as conversas avaliadas.</p>
          <BarrasCriterios criterios={equipe.criterios} />
        </section>
      </div>

      <section className="card eq-grafico">
        <h3>Mapa de critérios por vendedor</h3>
        <p className="eq-legenda">Quanto mais intensa a cor, melhor. Agressividade vale 10 no ponto assertivo e cai para os dois lados.</p>
        <MapaCriterios vendedores={comNota} criterios={equipe.criterios} />
      </section>

      <div className="secao-titulo">
        <h3>Cada vendedor</h3>
        <span>evolução, critérios e comentário</span>
      </div>
      <Cartoes dados={dados} />
    </>
  );
}

function Cartoes({ dados }) {
  return (
    <div className="eq-cartoes">
      {dados.vendedores.map((v) => <CartaoVendedor key={v.id} v={v} mediaEquipe={dados.equipe.media} exemplo={dados.exemplo} />)}
    </div>
  );
}

// Barras horizontais, uma por vendedor, com a média da equipe como referência.
function Ranking({ vendedores, mediaEquipe }) {
  if (!vendedores.length) return <p className="eq-legenda">Sem notas ainda.</p>;
  return (
    <div className="eq-ranking">
      {mediaEquipe != null && <div className="eq-ranking-ref" style={{ left: `calc(var(--rotulo-w) + (100% - var(--rotulo-w) - var(--valor-w)) * ${mediaEquipe / 100})` }} aria-hidden="true" />}
      {vendedores.map((v) => (
        <a key={v.id} href={`#${ancora(v.id)}`} className="eq-ranking-linha" title={`${v.nome}: média ${v.media} em ${v.avaliadas} conversas`}>
          <span className="eq-ranking-nome">{v.nome}</span>
          <span className="eq-ranking-trilho"><span className="eq-ranking-barra" style={{ width: `${v.media}%` }} /></span>
          <span className="eq-ranking-valor">{v.media}</span>
        </a>
      ))}
    </div>
  );
}

function BarrasCriterios({ criterios, compacto = false }) {
  if (!criterios.length) return <p className="eq-legenda">Sem critérios avaliados ainda.</p>;
  return (
    <div className={`eq-barras${compacto ? ' compacto' : ''}`}>
      {criterios.map((c) => {
        const titulo = c.formato === 'B' && c.posicao != null
          ? `${c.nome}: posição média ${num(c.posicao)} (${NOME_POSICAO[Math.round(c.posicao)]}), nota ${num(c.media)}`
          : `${c.nome}: ${num(c.media)} de 10`;
        return (
          <div key={c.id} className="eq-barra-linha" title={titulo}>
            <span className="eq-barra-nome">{c.nome}</span>
            <span className="eq-barra-trilho"><span className="eq-barra" style={{ width: `${c.media * 10}%` }} /></span>
            <span className="eq-barra-valor">
              {num(c.media)}
              {c.formato === 'B' && c.posicao != null && <small> {NOME_POSICAO[Math.round(c.posicao)]}</small>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function MapaCriterios({ vendedores, criterios }) {
  if (!vendedores.length) return <p className="eq-legenda">Sem notas ainda.</p>;
  return (
    <div className="eq-mapa-rolagem">
      <table className="eq-mapa">
        <thead>
          <tr>
            <th scope="col">Vendedor</th>
            {criterios.map((c) => <th key={c.id} scope="col">{c.nome}</th>)}
            <th scope="col">Geral</th>
          </tr>
        </thead>
        <tbody>
          {vendedores.map((v) => {
            const meus = Object.fromEntries(v.criterios.map((c) => [c.id, c]));
            return (
              <tr key={v.id}>
                <th scope="row"><a href={`#${ancora(v.id)}`}>{v.nome}</a></th>
                {criterios.map((c) => {
                  const m = meus[c.id];
                  if (!m) return <td key={c.id} className="eq-mapa-vazio">—</td>;
                  const titulo = c.formato === 'B' && m.posicao != null
                    ? `${v.nome}, ${c.nome}: posição ${num(m.posicao)} (${NOME_POSICAO[Math.round(m.posicao)]})`
                    : `${v.nome}, ${c.nome}: ${num(m.media)} de 10`;
                  return <td key={c.id} style={corDaNota(m.media)} title={titulo}>{num(m.media)}</td>;
                })}
                <td className="eq-mapa-geral"><ScoreBadge score={v.media} size="sm" /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Evolução das notas de um vendedor, conversa a conversa, com a média da equipe.
function Evolucao({ serie, mediaEquipe }) {
  const [foco, setFoco] = useState(null);
  const W = 320; const H = 132; const pe = 28; const pd = 10; const pt = 10; const pb = 22;
  if (serie.length === 0) return null;
  const x = (i) => (serie.length === 1 ? (pe + W - pd) / 2 : pe + (i * (W - pe - pd)) / (serie.length - 1));
  const y = (n) => pt + ((100 - n) * (H - pt - pb)) / 100;
  const caminho = serie.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.nota).toFixed(1)}`).join(' ');
  const p = foco != null ? serie[foco] : null;
  return (
    <div className="eq-evolucao" onMouseLeave={() => setFoco(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Notas: ${serie.map((s) => s.nota).join(', ')}`}>
        {[0, 50, 100].map((g) => (
          <g key={g}>
            <line x1={pe} x2={W - pd} y1={y(g)} y2={y(g)} className="eq-grade" />
            <text x={pe - 6} y={y(g) + 3.5} className="eq-eixo" textAnchor="end">{g}</text>
          </g>
        ))}
        {mediaEquipe != null && <line x1={pe} x2={W - pd} y1={y(mediaEquipe)} y2={y(mediaEquipe)} className="eq-ref" />}
        {serie.length > 1 && <path d={caminho} className="eq-linha" />}
        {serie.map((s, i) => (
          <g key={s.id} onMouseEnter={() => setFoco(i)} onFocus={() => setFoco(i)} onBlur={() => setFoco(null)} tabIndex={0}>
            <circle cx={x(i)} cy={y(s.nota)} r={12} className="eq-alvo" />
            <circle cx={x(i)} cy={y(s.nota)} r={foco === i ? 5.5 : 4} className="eq-ponto" />
          </g>
        ))}
        <text x={pe} y={H - 5} className="eq-eixo">{dataCurta(serie[0].data)}</text>
        {serie.length > 1 && <text x={W - pd} y={H - 5} className="eq-eixo" textAnchor="end">{dataCurta(serie[serie.length - 1].data)}</text>}
      </svg>
      {p && (
        <div className="eq-dica" style={{ left: `${(x(foco) / W) * 100}%`, top: `${(y(p.nota) / H) * 100}%` }}>
          <b>{p.nota}</b> · {p.comprador}
          <small>{dataCurta(p.data)}{p.tipo ? `, ${p.tipo}` : ''}{p.playbook != null ? ` · playbook ${p.playbook}` : ''}</small>
        </div>
      )}
    </div>
  );
}

function CartaoVendedor({ v, mediaEquipe, exemplo }) {
  const c = v.comentario;
  const seta = v.tendencia == null || v.avaliadas < 3 ? null : v.tendencia >= 5 ? 'sobe' : v.tendencia <= -5 ? 'cai' : 'estavel';
  return (
    <article className="card eq-cartao" id={ancora(v.id)}>
      <header className="eq-cartao-cabeca">
        <div>
          <h4>{v.nome}</h4>
          <span className="eq-cartao-sub">
            {v.conversas} {v.conversas === 1 ? 'conversa' : 'conversas'}, {v.avaliadas} {v.avaliadas === 1 ? 'avaliada' : 'avaliadas'}
            {v.papel === 'admin' ? ' · gestor' : ''}
          </span>
        </div>
        {v.media != null && <ScoreBadge score={v.media} size="lg" />}
      </header>

      {v.media != null && (
        <dl className="eq-cartao-numeros">
          <div><dt>Melhor</dt><dd>{v.melhor}</dd></div>
          <div><dt>Última</dt><dd>{v.ultima}</dd></div>
          <div>
            <dt>Tendência</dt>
            <dd className={seta ? `eq-tend ${seta}` : ''}>
              {seta === 'sobe' ? `↑ ${v.tendencia}` : seta === 'cai' ? `↓ ${-v.tendencia}` : seta === 'estavel' ? '→ estável' : '—'}
            </dd>
          </div>
          <div><dt>Playbook</dt><dd>{v.mediaPlaybook ?? '—'}</dd></div>
        </dl>
      )}

      {v.serie.length > 0 && (
        <div className="eq-cartao-graficos">
          <div>
            <h5>Evolução</h5>
            <Evolucao serie={v.serie} mediaEquipe={mediaEquipe} />
          </div>
          <div>
            <h5>Critérios</h5>
            <BarrasCriterios criterios={v.criterios} compacto />
          </div>
        </div>
      )}

      <div className="eq-comentario">
        <h5>Comentário</h5>
        <p>{c.resumo}</p>
        {c.fortes.length > 0 && (
          <p><span className="eq-rotulo forte">Pontos fortes</span> {c.fortes.join(', ')}.</p>
        )}
        {c.desenvolver.length > 0 && (
          <p><span className="eq-rotulo desenvolver">A desenvolver</span> {c.desenvolver.join('; ')}.</p>
        )}
        <p><span className="eq-rotulo proximo">Próximo treino</span> {c.proximo}</p>
      </div>

      {!exemplo && v.serie.length > 0 && (
        <div className="eq-ultimas">
          <h5>Últimas conversas</h5>
          <ul>
            {v.serie.slice(-3).reverse().map((s) => (
              <li key={s.id}>
                <Link to={`/conversas/${s.id}`}>{s.comprador}</Link>
                <span>{dataCurta(s.data)}</span>
                <ScoreBadge score={s.nota} size="sm" />
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}
