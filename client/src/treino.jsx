// Peças compartilhadas do treino: preferências do usuário, ícones de canal e a
// conversa desenhada conforme o canal (WhatsApp, ligação ou videochamada).
import RichText from './components/RichText';

// ---------------------------------------------------------------------------
// Preferências (só conveniência do navegador; o servidor guarda o que importa)
// ---------------------------------------------------------------------------
const CHAVE_CFG = 'aura_vendas_cfg';
const CFG_PADRAO = { modoAval: 'geral', rapido: false, bastidores: false };

export function lerCfg() {
  try { return { ...CFG_PADRAO, ...(JSON.parse(localStorage.getItem(CHAVE_CFG) || '{}')) }; } catch { return { ...CFG_PADRAO }; }
}
export function gravarCfg(parcial) {
  const novo = { ...lerCfg(), ...parcial };
  try { localStorage.setItem(CHAVE_CFG, JSON.stringify(novo)); } catch {}
  return novo;
}

// ---------------------------------------------------------------------------
// Canais
// ---------------------------------------------------------------------------
export const ICONE_CANAL = {
  whatsapp: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 20l1.4-4.3A8 8 0 1 1 8.4 19z" /></svg>
  ),
  telefone: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M5 3h4l2 5-2.6 1.6a12 12 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A18 18 0 0 1 3 5a2 2 0 0 1 2-2z" /></svg>
  ),
  video: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="2.5" y="6" width="13" height="12" rx="2" /><path d="M15.5 10.5l6-3.5v10l-6-3.5z" /></svg>
  ),
};

export function iniciais(c) {
  if (c.vozes && c.vozes.length) return c.vozes.map((v) => v.split(' ').pop()[0]).join('').toUpperCase();
  return String(c.nome || '').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

export const MODO_AVAL_ROTULO = { geral: 'Avaliação geral', playbook: 'Pelo playbook' };

// ---------------------------------------------------------------------------
// Fala com marcações: texto entre colchetes é contexto (gesto, barulho, áudio
// transcrito) e aparece em itálico, sem cortar.
// ---------------------------------------------------------------------------
export function Fala({ texto }) {
  const partes = String(texto || '').split(/(\[[^\]\n]{1,80}\])/g);
  return (
    <>
      {partes.map((p, i) => (/^\[[^\]\n]{1,80}\]$/.test(p)
        ? <span key={i} className="marca-cena">{p}</span>
        : <RichText key={i} text={p} />))}
    </>
  );
}

function Estado({ t }) {
  if (!t.estado) return null;
  return <div className="estado-linha">{t.estado}{t.semEstado ? ' (linha recuperada)' : ''}</div>;
}

// ---------------------------------------------------------------------------
// A conversa, como o canal mostra
// ---------------------------------------------------------------------------
export function Turnos({ sessao, bastidores = false, nomeVendedor = 'Você' }) {
  const c = sessao.comprador;
  const quemV = sessao.modo === 'avatar' ? 'Vendedor-IA' : nomeVendedor;
  const turnos = sessao.turnos || [];

  if (c.canal === 'whatsapp') {
    return (
      <div className="zap">
        {c.previa && (
          <>
            <span className="zap-dia">{c.previa.dia}</span>
            <div className="bolha c"><Fala texto={c.previa.texto} /><span className="bolha-hora">{c.previa.hora}</span></div>
          </>
        )}
        <span className="zap-dia">hoje</span>
        {turnos.map((t, i) => {
          if (t.quem === 'V') return <div key={i} className="bolha v"><Fala texto={t.texto} /></div>;
          const partes = t.texto.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
          return partes.map((p, j) => {
            const ult = j === partes.length - 1;
            return (
              <div key={`${i}-${j}`} className="bolha c">
                <Fala texto={p} />
                {ult && t.hora && <span className="bolha-hora">{t.hora}</span>}
                {ult && bastidores && <Estado t={t} />}
              </div>
            );
          });
        })}
      </div>
    );
  }

  return (
    <div className="falas">
      {turnos.map((t, i) => {
        if (t.quem === 'V') {
          return (
            <div key={i} className="fala v">
              <div className="fala-quem">{quemV}</div>
              <div className="fala-texto"><Fala texto={t.texto} /></div>
            </div>
          );
        }
        const falas = t.falas && t.falas.length ? t.falas : [{ quem: c.curto, texto: t.texto, voz: null, marca: false }];
        return falas.map((f, j) => (
          <div
            key={`${i}-${j}`}
            className={`fala c${f.marca ? ' marca' : ''}${f.voz != null ? ` voz-${f.voz}` : ''}`}
          >
            <div className="fala-quem">{f.marca ? '' : f.quem}</div>
            <div className="fala-texto">
              <Fala texto={f.texto} />
              {j === falas.length - 1 && bastidores && <Estado t={t} />}
            </div>
          </div>
        ));
      })}
    </div>
  );
}

// Topo do "palco": muda com o canal, como a tela de um telefone ou de uma chamada.
export function PalcoTopo({ sessao, esperando }) {
  const c = sessao.comprador;
  const n = sessao.trocas;
  const contador = `troca ${n} de até ${c.maxTrocas}`;
  const ultimaHora = [...(sessao.turnos || [])].reverse().find((t) => t.hora)?.hora;
  if (c.canal === 'whatsapp') {
    const st = sessao.fim ? 'offline' : esperando === 'comprador' ? 'digitando…' : ultimaHora ? `visto por último às ${ultimaHora}` : 'online';
    return (
      <div className="palco-topo">
        <div className="palco-inicial">{iniciais(c)}</div>
        <div className="palco-t"><strong>{c.nome}</strong><span>{st}</span></div>
        <span className="palco-contador">{contador}</span>
      </div>
    );
  }
  if (c.canal === 'telefone') {
    const st = sessao.fim ? 'ligação encerrada' : n ? 'em andamento' : 'chamando';
    return (
      <div className="palco-topo">
        <div className="palco-inicial">{ICONE_CANAL.telefone}</div>
        <div className="palco-t"><strong>Ligação com {c.nome}</strong><span>{st}</span></div>
        <span className="palco-contador">{contador}</span>
      </div>
    );
  }
  const st = sessao.fim ? 'chamada encerrada' : 'na chamada';
  return (
    <div className="palco-topo">
      <div className="palco-inicial">{iniciais(c)}</div>
      <div className="palco-t">
        <strong>{!sessao.fim && <span className="ao-vivo" aria-hidden="true" />}{c.nome}</strong>
        <span>{st}</span>
      </div>
      <span className="palco-contador">{contador}</span>
    </div>
  );
}
