import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { ICONE_CANAL } from '../treino';

const PASSOS = [
  {
    titulo: 'Escolha o comprador',
    texto: 'São três compradores, um por momento do cliente: prospecção, proposta e renovação. Cada um chega por um canal: ligação, videochamada ou WhatsApp.',
  },
  {
    titulo: 'Leia a ficha',
    texto: 'A ficha diz o que você sabe antes de falar: a empresa, a situação e o histórico. O portfólio, com planos e preços, fica sempre à mão durante a conversa.',
  },
  {
    titulo: 'Converse do seu jeito',
    texto: 'Escreva o que você diria. O comprador reage ao que você faz: pergunta, desconfia, cede, adia ou encerra. Não existe roteiro certo para decorar.',
  },
  {
    titulo: 'Encerre e avalie',
    texto: 'Depois de duas trocas, “Encerrar e avaliar” fica livre. A conversa também acaba sozinha quando o comprador decide, ou no limite de trocas.',
  },
  {
    titulo: 'Leia o retorno',
    texto: 'Você recebe uma nota de 0 a 100, a análise de cada critério e um retorno escrito que aponta o momento da conversa, o porquê e o como fazer diferente.',
  },
];

// Como jogar: os passos, o que conta na nota e uma demonstração em que o
// vendedor-IA (o mesmo modelo que faz o comprador) joga no lugar do vendedor.
export default function ComoJogar() {
  const [compradores, setCompradores] = useState(null);
  const [mat, setMat] = useState(null);
  const [escolhido, setEscolhido] = useState(null);
  const [abrindo, setAbrindo] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    Promise.all([api.compradores(), api.materiais()])
      .then(([c, m]) => { setCompradores(c); setMat(m); setEscolhido(c[0]?.id || null); })
      .catch((e) => setError(e.message));
  }, []);

  async function assistir() {
    setAbrindo(true);
    setError('');
    try {
      const s = await api.iniciarSessao({ compradorId: escolhido, modo: 'avatar', perfil: 'exemplar', modoAval: 'geral', demo: true });
      navigate(`/conversa/${s.id}`);
    } catch (e) {
      setError(e.message);
      setAbrindo(false);
    }
  }

  const pronto = mat?.prontos?.avatar;

  return (
    <div>
      <div className="page-header">
        <div className="eyebrow">Simulação de vendas</div>
        <h2>Como <span className="accent">jogar</span></h2>
        <p>Cinco passos, do comprador ao retorno. Se preferir ver antes de fazer, assista à demonstração logo abaixo.</p>
        <div className="ornament" />
      </div>

      {error && <div className="alert error">{error}</div>}

      <ol className="cj-passos">
        {PASSOS.map((p, i) => (
          <li key={p.titulo}>
            <span className="cj-num">{String(i + 1).padStart(2, '0')}</span>
            <h4>{p.titulo}</h4>
            <p>{p.texto}</p>
          </li>
        ))}
      </ol>

      <section className="cj-demo anel-aura">
        <div className="cj-demo-texto">
          <div className="eyebrow">Modo demonstração</div>
          <h3>Veja uma conversa inteira jogada pela IA</h3>
          <p>
            Um vendedor-IA conversa no seu lugar, movido pela mesma IA (Luna) que dá vida ao comprador. Ele
            segue o playbook e se adapta ao comprador (perfil Exemplar). Você assiste ao vivo, com notas sobre
            o que reparar em cada fase, e no fim vê a avaliação, como numa conversa sua.
          </p>
        </div>

        {!compradores && !error ? (
          <span className="spinner" />
        ) : compradores && compradores.length > 0 ? (
          <>
            <div className="cj-escolha" role="radiogroup" aria-label="Comprador da demonstração">
              {compradores.map((c) => (
                <label key={c.id} className={escolhido === c.id ? 'ativo' : ''}>
                  <input type="radio" name="comprador-demo" value={c.id} checked={escolhido === c.id} onChange={() => setEscolhido(c.id)} />
                  <span className="cj-escolha-icone" aria-hidden="true">{ICONE_CANAL[c.canal]}</span>
                  <span><b>{c.nome}</b><small>{c.tipoRotulo}, {c.canalNome}</small></span>
                </label>
              ))}
            </div>
            <div className="cj-demo-acoes">
              <button className="btn btn-primary" onClick={assistir} disabled={!pronto || !escolhido || abrindo}>
                {abrindo ? 'Abrindo…' : 'Assistir à demonstração'}
              </button>
              {mat && !pronto && <span className="cj-aviso">O vendedor-IA ainda não está configurado: o gestor sobe os prompts em Gestão → Prompts.</span>}
            </div>
          </>
        ) : (
          <p className="cj-aviso">Nenhum comprador cadastrado ainda.</p>
        )}
      </section>

      {mat && mat.criterios.length > 0 && (
        <>
          <div className="secao-titulo">
            <h3>O que conta na nota</h3>
            <span>{mat.criterios.length} critérios</span>
          </div>
          <div className="cj-criterios">
            {mat.criterios.map((c) => (
              <div key={c.id} className="cj-criterio">
                <b>{c.nome}</b>
                <p>{c.definicao}</p>
              </div>
            ))}
          </div>
          <p className="nota-ilustrativa">
            Na avaliação pelo playbook, a estrutura da conversa também conta (Intro, Disco, Pitch e Close).{' '}
            <Link to="/material/playbook">Abrir o playbook</Link>
          </p>
        </>
      )}

      <div className="cj-fim">
        <Link to="/inicio" className="btn btn-primary">Ir para as conversas</Link>
      </div>
    </div>
  );
}
