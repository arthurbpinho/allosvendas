import RichText from './RichText';

// Markdown de BLOCO, só o que os materiais do pacote usam: títulos (# a ####),
// listas com "-" ou "1." (com um nível de recuo), tabelas, blocos de código e
// parágrafos. O inline (negrito, itálico) fica com o RichText. Tudo vira
// elemento React, nunca HTML injetado.
const RE_LISTA = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
const RE_TABELA = /^\s*\|/;
const RE_TITULO = /^(#{1,4})\s+(.*)$/;
const RE_SEPARADOR = /^\s*\|[\s:|-]+\|\s*$/;
const RE_NEGRITO_SO = /^\s*\*\*([^*]+?)\*\*\s*$/;

function celulas(linha) {
  return linha.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

function blocosDe(text) {
  const L = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const blocos = [];
  let i = 0;
  while (i < L.length) {
    const l = L[i];
    if (!l.trim()) { i += 1; continue; }
    if (/^\s*```/.test(l)) {
      const cod = [];
      i += 1;
      while (i < L.length && !/^\s*```/.test(L[i])) { cod.push(L[i]); i += 1; }
      i += 1;
      blocos.push({ tipo: 'code', texto: cod.join('\n') });
      continue;
    }
    if (RE_TABELA.test(l)) {
      const linhas = [];
      while (i < L.length && RE_TABELA.test(L[i])) { linhas.push(L[i]); i += 1; }
      blocos.push({ tipo: 'table', cab: celulas(linhas[0]), corpo: linhas.slice(1).filter((r) => !RE_SEPARADOR.test(r)).map(celulas) });
      continue;
    }
    const h = l.match(RE_TITULO);
    if (h) { blocos.push({ tipo: `h${h[1].length}`, texto: h[2] }); i += 1; continue; }
    // Linha inteira em negrito (como os títulos do retorno escrito) vira título.
    const nt = l.match(RE_NEGRITO_SO);
    if (nt) { blocos.push({ tipo: 'h3', texto: nt[1] }); i += 1; continue; }
    if (RE_LISTA.test(l)) {
      const ordenada = /^\s*\d+\./.test(l);
      const itens = [];
      while (i < L.length && RE_LISTA.test(L[i])) {
        const m = L[i].match(RE_LISTA);
        itens.push({ texto: m[3], recuo: m[1].length >= 2 });
        i += 1;
        // Linha de continuação (sem marcador, recuada) junta ao item.
        while (i < L.length && /^\s{2,}\S/.test(L[i]) && !RE_LISTA.test(L[i])) {
          itens[itens.length - 1].texto += ` ${L[i].trim()}`;
          i += 1;
        }
      }
      blocos.push({ tipo: ordenada ? 'ol' : 'ul', itens });
      continue;
    }
    const par = [];
    while (i < L.length && L[i].trim() && !RE_TABELA.test(L[i]) && !RE_TITULO.test(L[i]) && !RE_NEGRITO_SO.test(L[i]) && !RE_LISTA.test(L[i]) && !/^\s*```/.test(L[i])) {
      par.push(L[i].trim());
      i += 1;
    }
    blocos.push({ tipo: 'p', texto: par.join(' ') });
  }
  return blocos;
}

export default function Markdown({ text, semTituloPrincipal = false }) {
  const blocos = blocosDe(text);
  return (
    <div className="md">
      {blocos.map((b, i) => {
        if (b.tipo === 'h1') return semTituloPrincipal ? null : <h3 key={i}><RichText text={b.texto} /></h3>;
        if (b.tipo === 'h2') return <h4 key={i}><RichText text={b.texto} /></h4>;
        if (b.tipo === 'h3') return <h5 key={i}><RichText text={b.texto} /></h5>;
        if (b.tipo === 'h4') return <h6 key={i}><RichText text={b.texto} /></h6>;
        if (b.tipo === 'code') return <pre key={i} className="md-code"><code>{b.texto}</code></pre>;
        if (b.tipo === 'table') {
          return (
            <div key={i} className="md-tabela">
              <table>
                <thead><tr>{b.cab.map((c, j) => <th key={j}><RichText text={c} /></th>)}</tr></thead>
                <tbody>
                  {b.corpo.map((r, j) => (
                    <tr key={j}>{r.map((c, k) => <td key={k}><RichText text={c} /></td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (b.tipo === 'ul' || b.tipo === 'ol') {
          const Lista = b.tipo;
          return (
            <Lista key={i}>
              {b.itens.map((it, j) => (
                <li key={j} className={it.recuo ? 'md-recuo' : ''}><RichText text={it.texto} /></li>
              ))}
            </Lista>
          );
        }
        return <p key={i}><RichText text={b.texto} /></p>;
      })}
    </div>
  );
}
