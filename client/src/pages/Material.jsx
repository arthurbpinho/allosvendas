import { useEffect, useState } from 'react';
import { useParams, Navigate } from 'react-router-dom';
import { api } from '../api';
import Markdown from '../components/Markdown';

const TEXTO = {
  playbook: {
    eyebrow: 'Material · rascunho do guidebook',
    titulo: <>Playbook de <span className="accent">vendas</span></>,
    sub: 'O jeito de vender que a avaliação pelo playbook confere. Na avaliação geral, ninguém espera que você o conheça.',
  },
  portfolio: {
    eyebrow: 'Material · referência da oferta',
    titulo: <>Portfólio da <span className="accent">Aura</span></>,
    sub: 'A parte 1 traz dados institucionais da apresentação da Aura Saúde. A parte 2, produtos, preços e regras comerciais ilustrativos, para o treino.',
  },
};

export default function Material() {
  const { qual } = useParams();
  const [mat, setMat] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => { api.materiais().then(setMat).catch((e) => setError(e.message)); }, []);

  if (!TEXTO[qual]) return <Navigate to="/inicio" replace />;
  const t = TEXTO[qual];
  const texto = mat ? mat[qual] : '';

  return (
    <div>
      <div className="page-header">
        <div className="eyebrow">{t.eyebrow}</div>
        <h2>{t.titulo}</h2>
        <p>{t.sub}</p>
        <div className="ornament" />
      </div>
      {error && <div className="alert error">{error}</div>}
      {!mat && !error && <div className="card" style={{ textAlign: 'center', padding: '40px 24px' }}><span className="spinner" /></div>}
      {mat && !texto && <div className="card" style={{ color: 'var(--ink-soft)' }}>Este material ainda não foi enviado pelo gestor.</div>}
      {mat && texto && <div className="card material"><Markdown text={texto} semTituloPrincipal /></div>}
    </div>
  );
}
