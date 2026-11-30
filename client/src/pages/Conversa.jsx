import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import Markdown from '../components/Markdown';
import { Turnos, PalcoTopo, lerCfg, gravarCfg, MODO_AVAL_ROTULO } from '../treino';

// Como jogar: o que reparar em cada fase da demonstração. A fase é estimada
// pelo andamento da conversa (trocas feitas sobre o máximo do caso).
const FASES_DEMO = [
  { id: 'abertura', nome: 'Abertura', texto: 'Repare como o vendedor se apresenta e diz, em poucas linhas, por que está falando com essa pessoa agora.' },
  { id: 'descoberta', nome: 'Descoberta', texto: 'Antes de oferecer, ele pergunta: a situação, o que motiva a compra, os prazos e quem decide.' },
  { id: 'recomendacao', nome: 'Recomendação', texto: 'A oferta vem amarrada ao que o comprador contou, com os planos e preços do portfólio.' },
  { id: 'objecoes', nome: 'Objeções', texto: 'Quando o comprador resiste, ele nomeia a dúvida e propõe um caminho, sem empurrar nem prometer o que não pode.' },
  { id: 'fechamento', nome: 'Fechamento', texto: 'A conversa termina num compromisso concreto: o quê, quem e quando.' },
  { id: 'avaliacao', nome: 'Avaliação', texto: 'Com a conversa encerrada, clique em “Avaliar a conversa”: é a mesma avaliação que você recebe quando joga.' },
];

function faseDaDemo(sessao) {
  if (sessao.fim) return 'avaliacao';
  const r = sessao.trocas / Math.max(1, sessao.comprador.maxTrocas || 10);
  if (sessao.trocas <= 1 || r < 0.15) return 'abertura';
  if (r < 0.4) return 'descoberta';
  if (r < 0.6) return 'recomendacao';
  if (r < 0.8) return 'objecoes';
  return 'fechamento';
}

function GuiaDaDemo({ sessao }) {
  const atual = faseDaDemo(sessao);
  const iAtual = FASES_DEMO.findIndex((f) => f.id === atual);
  return (
    <details className="lado-bloco guia-demo" open>
      <summary>Como jogar: o que reparar</summary>
      <ol className="guia-fases">
        {FASES_DEMO.map((f, i) => (
          <li key={f.id} className={i === iAtual ? 'atual' : i < iAtual ? 'feita' : ''} aria-current={i === iAtual ? 'step' : undefined}>
            <b>{f.nome}</b>
            {i === iAtual && <p>{f.texto}</p>}
          </li>
        ))}
      </ol>
      <p className="lado-info">As fases são uma referência: uma boa conversa não segue o relógio.</p>
    </details>
  );
}

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const toque = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

export default function Conversa({ user }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [sessao, setSessaoState] = useState(null);
  const [ficha, setFicha] = useState('');
  const [mat, setMat] = useState(null);
  const [input, setInput] = useState('');
  const [esperando, setEsperando] = useState(null); // 'comprador' | 'avatar' | null
  const [auto, setAuto] = useState(false);
  const [falha, setFalha] = useState('');
  const [error, setError] = useState('');
  const [cfg, setCfg] = useState(lerCfg);
  const [doc, setDoc] = useState(null); // 'portfolio' | 'playbook'
  const [confirmar, setConfirmar] = useState(false);
  const [avaliando, setAvaliando] = useState(false);
  const sessaoRef = useRef(null);
  const rodandoRef = useRef(false);
  const fimRef = useRef(null);
  const textareaRef = useRef(null);
  const isAdmin = user.role === 'admin';
  const bastidores = isAdmin && cfg.bastidores;

  const setSessao = useCallback((s) => { sessaoRef.current = s; setSessaoState(s); }, []);

  // Vendedor-IA: fala, o comprador responde, e assim até alguém encerrar ou pausar.
  const rodarAvatar = useCallback(async () => {
    if (rodandoRef.current) return;
    rodandoRef.current = true;
    setAuto(true);
    setFalha('');
    try {
      let s = sessaoRef.current;
      while (rodandoRef.current && s && !s.fim) {
        const ultimo = s.turnos[s.turnos.length - 1];
        if (!ultimo || ultimo.quem === 'C') {
          setEsperando('avatar');
          s = await api.avatar(id);
          setSessao(s);
          setEsperando(null);
          if (s.fim || !rodandoRef.current) break;
        }
        setEsperando('comprador');
        s = await api.responder(id);
        setSessao(s);
        setEsperando(null);
        await pausa(300);
      }
    } catch (e) {
      if (e.data?.sessao) setSessao(e.data.sessao);
      setFalha(e.message);
    } finally {
      rodandoRef.current = false;
      setAuto(false);
      setEsperando(null);
    }
  }, [id, setSessao]);

  useEffect(() => {
    let vivo = true;
    api.sessao(id)
      .then(async (s) => {
        if (!vivo) return;
        if (s.legado || (s.status !== 'em_andamento' && s.status !== 'encerrada')) {
          navigate(`/conversas/${s.id}`, { replace: true });
          return;
        }
        setSessao(s);
        if (s.pendente && s.modo === 'manual') setFalha('A última mensagem ainda não teve resposta.');
        const [c, m] = await Promise.all([api.comprador(s.comprador.id).catch(() => null), api.materiais().catch(() => null)]);
        if (!vivo) return;
        setFicha(c ? c.ficha : '');
        setMat(m);
        if (s.modo === 'avatar' && !s.fim && s.turnos.length === 0) rodarAvatar();
      })
      .catch((e) => setError(e.message));
    return () => { vivo = false; rodandoRef.current = false; };
  }, [id, navigate, setSessao, rodarAvatar]);

  useEffect(() => {
    fimRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [sessao, esperando, falha]);

  // Textarea cresce com o texto, até um teto.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  async function enviar(e) {
    e?.preventDefault();
    const texto = input.trim();
    const s0 = sessaoRef.current;
    if (!texto || esperando || !s0 || s0.fim || falha) return;
    setError('');
    setInput('');
    setSessao({ ...s0, turnos: [...s0.turnos, { quem: 'V', texto }] });
    setEsperando('comprador');
    try {
      setSessao(await api.enviar(id, texto));
    } catch (err) {
      if (err.data?.sessao) {
        setSessao(err.data.sessao);
        setFalha(err.message);
      } else {
        // A mensagem não foi registrada: volta para o campo, para reenviar.
        setSessao(s0);
        setInput(texto);
        setError(err.message);
      }
    } finally {
      setEsperando(null);
    }
  }

  async function tentarDeNovo() {
    setFalha('');
    if (sessaoRef.current?.modo === 'avatar') { rodarAvatar(); return; }
    setEsperando('comprador');
    try {
      setSessao(await api.responder(id));
    } catch (err) {
      if (err.data?.sessao) setSessao(err.data.sessao);
      setFalha(err.message);
    } finally {
      setEsperando(null);
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey && !toque) {
      e.preventDefault();
      enviar();
    }
  }

  async function avaliar() {
    setConfirmar(false);
    rodandoRef.current = false;
    setAvaliando(true);
    setError('');
    try {
      await api.avaliar(id, sessaoRef.current.modoAval);
      navigate(`/conversas/${id}`);
    } catch (e) {
      setError(e.message);
      setAvaliando(false);
    }
  }

  async function recomecar() {
    const s = sessaoRef.current;
    rodandoRef.current = false;
    try {
      const nova = await api.iniciarSessao({
        compradorId: s.comprador.id, modo: s.modo, perfil: s.perfil?.id, modoAval: s.modoAval, rapido: cfg.rapido, demo: !!s.demo,
      });
      navigate(`/conversa/${nova.id}`);
    } catch (e) {
      setError(e.message);
    }
  }

  if (!sessao) {
    return error
      ? <div className="alert error">{error}</div>
      : <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}><span className="spinner" /></div>;
  }

  const c = sessao.comprador;
  const pb = sessao.modoAval === 'playbook';
  const etapas = mat ? mat.etapas.filter((e) => e.contatos.includes(c.tipo)) : [];
  const vazio = sessao.turnos.length === 0 && !esperando;
  const podeAvaliar = sessao.trocas >= 2 && !esperando && !auto && !avaliando;
  const quemEspera = esperando === 'avatar' ? 'O vendedor-IA' : c.curto;
  const verbo = c.canal === 'whatsapp'
    ? (esperando === 'avatar' ? 'está escrevendo' : 'está digitando')
    : (esperando !== 'avatar' && c.vozes ? 'na chamada' : 'está falando');
  const perfilNome = sessao.perfil?.nome;

  return (
    <div className="conversa-pagina">
      <div className="conversa-cabeca">
        <button onClick={() => { rodandoRef.current = false; navigate(sessao.demo ? '/como-jogar' : '/inicio'); }} className="btn btn-outline btn-sm">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
          {sessao.demo ? 'Como jogar' : 'Início'}
        </button>
        <div className="conversa-titulo">
          <h3>{c.nome}</h3>
          <div className="conversa-sub">{c.empresa} · {c.tipoRotulo}, {c.situacao}</div>
        </div>
        {sessao.demo && <span className="chip chip-demo">Demonstração</span>}
        <span className="chip">{MODO_AVAL_ROTULO[sessao.modoAval]}</span>
        <button className="btn btn-primary btn-sm" disabled={!podeAvaliar} onClick={() => (sessao.fim ? avaliar() : setConfirmar(true))}>
          {avaliando ? 'Abrindo…' : 'Encerrar e avaliar'}
        </button>
      </div>

      {error && (
        <div className="alert error">
          {error}
          <button onClick={() => setError('')} className="close">×</button>
        </div>
      )}

      <div className="conversa-grade">
        <section className={`palco ${c.canal}`}>
          <PalcoTopo sessao={sessao} esperando={esperando} />
          <div className="palco-msgs">
            {vazio ? (
              <>
                {c.previa && <Turnos sessao={sessao} />}
                <p className="palco-vazio">
                  {sessao.modo === 'avatar'
                    ? 'O vendedor-IA está pronto para abrir o contato.'
                    : (c.inicio || (c.canal === 'whatsapp' ? 'Você manda a primeira mensagem.' : 'A conversa começa quando você falar.'))}
                </p>
              </>
            ) : (
              <Turnos sessao={sessao} bastidores={bastidores} nomeVendedor="Você" />
            )}
            {esperando && <div className="digitando">{quemEspera} {verbo}…</div>}
            {falha && (
              <div className="falha">
                <span>{falha}</span>
                <button className="btn btn-outline btn-sm" type="button" onClick={tentarDeNovo}>Tentar de novo</button>
              </div>
            )}
            <div ref={fimRef} />
          </div>

          {sessao.modo === 'avatar' && (
            <div className="avatar-box">
              <span>
                {sessao.demo
                  ? <>Demonstração: o vendedor-IA <strong>{perfilNome}</strong> joga no seu lugar.{' '}</>
                  : <>Vendedor-IA com o perfil <strong>{perfilNome}</strong>.{' '}</>}
                {auto ? 'Conversando.' : sessao.fim ? 'A conversa terminou.' : 'Pausado.'}
              </span>
              {auto && <button className="btn btn-outline btn-sm" onClick={() => { rodandoRef.current = false; }}>Pausar</button>}
              {!auto && !sessao.fim && !falha && <button className="btn btn-primary btn-sm" onClick={rodarAvatar}>Continuar</button>}
            </div>
          )}

          {sessao.fim && !auto ? (
            <div className="conversa-fim-painel">
              <span>A conversa terminou.</span>
              <button className="btn btn-primary" onClick={avaliar} disabled={avaliando}>
                {avaliando ? 'Abrindo…' : 'Avaliar a conversa'}
              </button>
            </div>
          ) : sessao.modo === 'manual' && (
            <form className="compositor" onSubmit={enviar}>
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={c.canal === 'whatsapp' ? 'Escreva sua mensagem' : 'Escreva o que você diria'}
                rows={1}
                disabled={!!esperando || !!falha}
                aria-label="Sua mensagem"
              />
              <button type="submit" className="icon-btn primary" disabled={!input.trim() || !!esperando || !!falha} title="Enviar">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </button>
            </form>
          )}
        </section>

        <aside className="conversa-lado">
          {sessao.demo && <GuiaDaDemo sessao={sessao} />}
          {pb || sessao.demo ? null : (
            <p className="dica-geral">
              Converse do seu jeito. Ninguém espera que você conheça o playbook.
            </p>
          )}
          <p className="nota-ilustrativa">
            Os preços e as regras desta simulação são ilustrativos: use os do portfólio.{' '}
            <button type="button" className="btn btn-link" onClick={() => setDoc('portfolio')}>Abrir o portfólio</button>
          </p>
          <details className="lado-bloco" open>
            <summary>Ficha do caso</summary>
            {ficha ? <Markdown text={ficha} semTituloPrincipal /> : <span className="spinner" />}
          </details>
          {pb && (
            <details className="lado-bloco" open>
              <summary>Etapas do playbook nesta conversa</summary>
              <ul className="etapas-lembrete">
                {etapas.map((e) => <li key={e.id}><b>{e.nome}</b> {e.lembrete}</li>)}
              </ul>
              <button type="button" className="btn btn-link" onClick={() => setDoc('playbook')}>Abrir o playbook</button>
            </details>
          )}
          <details className="lado-bloco">
            <summary>Ajustes</summary>
            {!pb && <p><button type="button" className="btn btn-link" onClick={() => setDoc('playbook')}>Abrir o playbook</button></p>}
            {isAdmin && (
              <label className="toggle-estado">
                <input type="checkbox" checked={cfg.bastidores} onChange={(e) => setCfg(gravarCfg({ bastidores: e.target.checked }))} />
                Mostrar bastidores do comprador
              </label>
            )}
            <p className="lado-info">
              {sessao.rapido ? 'Respostas rápidas ligadas nesta conversa.' : 'Modelo padrão nesta conversa.'}
            </p>
            <button type="button" className="btn btn-outline btn-sm" onClick={recomecar}>Recomeçar esta conversa</button>
          </details>
        </aside>
      </div>

      {confirmar && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setConfirmar(false); }}>
          <div className="modal" style={{ maxWidth: 460 }}>
            <h3>Encerrar e avaliar</h3>
            <p className="modal-sub">
              Depois de encerrar, ninguém manda mais mensagens. A avaliação lê a conversa como ela está
              e leva alguns minutos.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn btn-outline" onClick={() => setConfirmar(false)}>Continuar conversando</button>
              <button type="button" className="btn btn-primary" onClick={avaliar}>Encerrar e avaliar</button>
            </div>
          </div>
        </div>
      )}

      {doc && mat && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setDoc(null); }}>
          <div className="modal materiais-modal">
            <h3 style={{ marginTop: 0 }}>{doc === 'playbook' ? 'Playbook de vendas (rascunho)' : 'Portfólio Aura Saúde'}</h3>
            <div className="materiais-corpo">
              <Markdown text={doc === 'playbook' ? mat.playbook : mat.portfolio} semTituloPrincipal />
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-primary" onClick={() => setDoc(null)}>Voltar à conversa</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
