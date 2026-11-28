// Motor do treino: as chamadas à IA de cada papel (comprador, vendedor-IA,
// avaliadores e sintetizador). Não grava nada: devolve o resultado para quem
// chamou persistir. `ia` é a função única de chamada ao modelo, trocável nos testes.
const vendas = require('./vendas');

// Comprador: prompt de sistema (metacomando + Bloco 1) e a conversa alternada.
async function respostaDoComprador({ ia, prompts }, sess) {
  const c = sess.caso;
  const bruto = await ia({
    etapa: 'simulador',
    rapido: !!sess.rapido,
    system: vendas.montarPromptSimulador(prompts.metacomando, c.bloco1),
    messages: vendas.mensagensDoSimulador(sess.turnos),
    contexto: { maxTrocas: c.maxTrocas, canal: c.canal, vozes: c.vozes },
  });
  if (!String(bruto || '').trim()) throw new Error('resposta vazia do simulador');
  const ultimoC = [...sess.turnos].reverse().find((t) => t.quem === 'C');
  return vendas.turnoDoComprador(bruto, {
    estadoAnterior: ultimoC ? ultimoC.estado : vendas.ESTADO_INICIAL,
    canal: c.canal,
  });
}

// Vendedor-IA: a próxima fala, ou null se ele encerrou.
async function falaDoAvatar({ ia, prompts }, sess) {
  const perfil = vendas.perfilPorId(sess.perfil) || vendas.PERFIS[0];
  const prompt = vendas.montarPromptAvatar(prompts.avatar, {
    caso: sess.caso,
    portfolio: prompts.portfolio,
    playbook: prompts.playbook,
    perfil,
    turnos: sess.turnos,
  });
  const texto = await ia({ etapa: 'avatar', rapido: !!sess.rapido, messages: [{ role: 'user', content: prompt }] });
  return vendas.lerFalaAvatar(texto);
}

// Uma tarefa de avaliação: um critério ou uma etapa. Saída inválida: refaz uma
// vez; na segunda tentativa de etapa, n/a fora das condicionais vira não.
const TENTATIVAS = 2;

async function rodarTarefa({ ia, prompts, rapido }, sess, tarefa) {
  const { tipo, def } = tarefa;
  const prompt = tipo === 'etapa'
    ? vendas.montarPromptEtapa(prompts.noEtapa, {
      caso: sess.caso, portfolio: prompts.portfolio, playbook: prompts.playbook, turnos: sess.turnos, etapa: def,
    })
    : vendas.montarPromptCriterio(prompts.noCriterio, {
      caso: sess.caso, portfolio: prompts.portfolio, turnos: sess.turnos, criterio: def,
    });
  let ultimo = '';
  for (let tentativa = 0; tentativa < TENTATIVAS; tentativa++) {
    ultimo = await ia({ etapa: tipo, rapido: !!rapido, messages: [{ role: 'user', content: prompt }], contexto: { def } });
    const lido = tipo === 'etapa'
      ? vendas.lerEtapa(ultimo, def, tentativa === TENTATIVAS - 1)
      : vendas.lerCriterio(ultimo, def);
    if (lido) {
      const notas = tipo === 'etapa' ? vendas.notaDaEtapa(def, lido.itens) : { nota: vendas.notaDoCriterio(def, lido) };
      return { status: 'ok', tentativas: tentativa + 1, ...lido, ...notas };
    }
  }
  const e = new Error(`${tipo} "${def.nome}" fora do formato depois de ${TENTATIVAS} tentativas`);
  e.saida = String(ultimo).slice(0, 1500);
  e.foraDoFormato = true;
  throw e;
}

async function retorno({ ia, prompts, rapido }, sess, { criterios, etapas, comPlaybook }) {
  const prompt = vendas.montarPromptSintetizador(prompts.sintetizador, {
    caso: sess.caso,
    turnos: sess.turnos,
    criterios,
    etapas,
    A: sess.avaliacao,
    comPlaybook,
  });
  const texto = await ia({ etapa: 'sintetizador', rapido: !!rapido, messages: [{ role: 'user', content: prompt }] });
  if (!String(texto || '').trim()) throw new Error('resposta vazia do sintetizador');
  return String(texto).trim();
}

// Roda uma lista de funções assíncronas com no máximo `n` ao mesmo tempo.
// A primeira roda sozinha: as seguintes aproveitam o cache do prefixo comum.
async function emLote(itens, n, fn) {
  if (!itens.length) return;
  const fila = itens.slice();
  await fn(fila.shift());
  const workers = Array.from({ length: Math.max(1, n) }, async () => {
    while (fila.length) await fn(fila.shift());
  });
  await Promise.all(workers);
}

module.exports = { respostaDoComprador, falaDoAvatar, rodarTarefa, retorno, emLote, TENTATIVAS };
