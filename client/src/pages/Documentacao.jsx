import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, salvarArquivo } from '../api';
import Markdown from '../components/Markdown';

// Documentação do pacote (leia-me, decisões, implementação e testes), lida do
// pacote completo que o gestor subiu. Só o gestor: as decisões contam os casos
// por dentro.
export default function Documentacao() {
  const [d, setD] = useState(null);
  const [aba, setAba] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.documentacao()
      .then((r) => { setD(r); setAba(r.docs[0]?.id || null); })
      .catch((e) => setError(e.message));
  }, []);

  async function baixar() {
    setError('');
    try { salvarArquivo(await api.pacote()); } catch (e) { setError(e.message); }
  }

  const atual = d?.docs.find((x) => x.id === aba);

  return (
    <div>
      <div className="page-header">
        <div className="eyebrow">Gestão</div>
        <h2><span className="accent">Documentação</span></h2>
        <p>
          O leia-me, as decisões e os porquês, o brief de implementação e os testes do pacote. O pacote
          completo traz também todos os prompts, num arquivo só.
        </p>
        <div className="ornament" />
      </div>

      {error && <div className="alert error">{error}</div>}
      {!d && !error && <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}><span className="spinner" /></div>}

      {d && !d.pacote && (
        <div className="card" style={{ color: 'var(--ink-soft)' }}>
          O pacote completo ainda não foi enviado. Suba o arquivo <code>…-completo.md</code> em{' '}
          <Link to="/admin/prompts">Gestão → Prompts</Link>.
        </div>
      )}

      {d && d.pacote && (
        <>
          <div className="docs-topo">
            <div className="prep-abas" role="tablist">
              {d.docs.map((x) => (
                <button key={x.id} type="button" role="tab" aria-selected={aba === x.id} className={`prep-aba ${aba === x.id ? 'ativa' : ''}`} onClick={() => setAba(x.id)}>
                  {x.titulo}
                </button>
              ))}
            </div>
            <button className="btn btn-outline btn-sm" onClick={baixar}>Baixar o pacote completo (.md)</button>
          </div>
          {atual && <div className="card material"><Markdown text={atual.texto} /></div>}
        </>
      )}
    </div>
  );
}
