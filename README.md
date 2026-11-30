# Aura Simulações

Simulações com IA para as equipes da Aura Saúde. A **simulação de vendas** é a primeira e a única
aberta; onboarding, credenciamento e gestão de dados e equipe aparecem no início e no menu como
**em produção**, sem link, assim como **Avaliar atendimento real** (a mesma avaliação sobre uma
conversa de verdade). A lista fica em `client/src/simulacoes.js`.

Na simulação de vendas, dos planos empresariais da Aura Saúde, o vendedor
conversa com compradores simulados por IA, por ligação, videochamada ou WhatsApp, e recebe uma
avaliação da venda e um retorno escrito que aponta o momento, o porquê e o como.

Implementa o pacote **treino de vendas v9** (brief de implementação v9). Os prompts são
normativos: o motor se adapta a eles, e não o contrário.

## O que tem

- **Três casos**, um por momento do cliente: Wellington (prospecção, ligação fria), Seu Osvaldo e
  Luciana (proposta, videochamada com duas vozes) e Sandra (renovação com reajuste, WhatsApp, com a
  mensagem da noite anterior no topo).
- **Duas avaliações:** geral (oito critérios, cinco qualidades cada; Agressividade é uma posição de
  1 a 5) e pelo playbook (mais as quatro etapas: Intro, Disco, Pitch e Close; 70% estrutura, 30%
  venda). Na avaliação geral, “Ver como fica com o playbook” confere a mesma conversa contra o
  playbook, sem novo retorno.
- **Aviso de credibilidade:** afirmações que o portfólio não sustenta aparecem no topo do
  resultado, sem mudar a nota.
- **Vendedor-IA** com seis perfis, para assistir uma conversa sem digitar.
- **Como jogar:** os cinco passos, o que conta na nota e uma demonstração: o vendedor-IA
  Exemplar, com o modelo padrão (o mesmo do comprador, nunca as respostas rápidas), conversa no
  lugar do vendedor, com um guia do que reparar em cada fase. A sessão fica marcada `demo`.
- **Dados da equipe de vendas** (gestor): média por vendedor, critérios da equipe, mapa de
  critérios por vendedor e um cartão por pessoa com a evolução, os critérios e um comentário
  (resumo, pontos fortes, a desenvolver e o foco do próximo treino), escrito a partir dos números
  em `server/equipe.js`, sem chamar a IA. Contam só as conversas próprias avaliadas (nem vendedor-IA,
  nem demonstração, nem bancada). Sem dados, “Ver um exemplo” mostra uma equipe fictícia.
- **Bancada de testes** (gestor): conversas inteiras do vendedor-IA, avaliadas e resumidas por
  combinação de comprador e perfil, com relatório em .md e .json.
- **Material:** playbook e portfólio da Aura sempre à mão. **Documentação** (gestor): leia-me,
  decisões, implementação e testes, lidos do pacote completo, e o download dele.
- **Bastidores** (gestor): a linha de estado do comprador, para teste.

## Prompts

Nenhum prompt está neste repositório (ele é público e os prompts têm o gabarito dos casos). Eles
ficam no volume do servidor e chegam por **Gestão → Prompts**:

- **Pacote completo** (`treino-vendas-aura-v9-completo.md`): atualiza de uma vez os nove prompts,
  a ficha e o Bloco 1 dos compradores que já existem, e a Documentação. Tudo ou nada.
- **Compradores:** um .md por comprador, com cabeçalho e as seções `=== FICHA ===` e
  `=== BLOCO 1 ===`. O cabeçalho traz `id`, `ordem`, `nome`, `curto`, `vozes` (nomes separados por
  vírgula, quando há mais de uma pessoa), `empresa`, `tipo` (prospecção, descoberta, proposta ou
  renovação), `situacao`, `dificuldade`, `canal` (whatsapp, telefone ou video), `duracao`,
  `maxTrocas`, `data`, `resumo`, `inicio` e, quando houver, `previaDia`, `previaHora` e
  `previaTexto` (a mensagem que o comprador mandou antes da conversa).
- **Um a um:** cada prompt também pode ser trocado sozinho.

Em desenvolvimento, o servidor semeia o volume a partir de `.prompts/` (fora do git): os arquivos
da raiz (reconhecidos pelo nome, como `no-criterio-v9.md`) e os de `.prompts/compradores/`. Um
arquivo semeado é trocado quando aparece outra versão em `.prompts/`; o que o gestor subiu pelo
painel nunca é sobrescrito.

## Identidade visual

A identidade segue a apresentação institucional da Aura Saúde (2026): verde profundo `#062f2e`,
teal `#0b5f5c`, o ciano do logo `#0abab5` e mentas (`#e6f8f8`, `#d5ecea`), em Nunito Sans. Os
tokens ficam no topo de `client/src/index.css` (claro e escuro); as telas do treino, em
`client/src/vendas.css`, usam só esses tokens. O logo está em `client/public/brand/`
(`aura-saude.png` para fundo claro, `aura-saude-negativo.png` para fundo escuro), e os ícones
do app (`icon-*.png`, `favicon.png`, `apple-touch-icon.png`) saem dele.

## Rodar localmente

```bash
cp .env.example .env   # preencha JWT_SECRET, ADMIN_INITIAL_PASSWORD e OPENAI_API_KEY
npm install
npm run dev            # API na 3001 + Vite na 5173
npm test               # os testes ficam fora do git (tests/), junto com .prompts/
```

Entre com `admin` e a senha de `ADMIN_INITIAL_PASSWORD`. Sem `OPENAI_API_KEY`, o app roda em
**modo demonstração**, com respostas fixas no formato certo, para navegar sem custo.

## Deploy no Railway (instância própria)

1. Crie um projeto novo no Railway a partir deste repositório. O `railway.json` já define o build
   (`npm install && npm run build`) e o start (`npm start`).
2. Em *Settings → Volumes*, monte um volume em `/data`. Sem ele, contas e conversas somem a cada
   deploy.
3. Em *Variables*:

   | Variável | Valor |
   |---|---|
   | `DATA_DIR` | `/data` |
   | `NODE_ENV` | `production` |
   | `JWT_SECRET` | 48 bytes aleatórios em hex (mínimo 32 caracteres) |
   | `ADMIN_INITIAL_PASSWORD` | senha do gestor (mínimo 12 caracteres; vale só no primeiro boot) |
   | `OPENAI_API_KEY` | chave da OpenAI |
   | `OPENAI_MODEL` | `gpt-6-luna` |
   | `OPENAI_MODEL_RAPIDO` | modelo de “Respostas rápidas” (vazio: o mesmo, com esforço baixo) |
   | `SIMULADOR_EFFORT` / `AVATAR_EFFORT` / `AVALIADOR_EFFORT` / `SINTETIZADOR_EFFORT` | `high` / `medium` / `high` / `medium` |
   | `RAPIDO_EFFORT` | `low` |
   | `AVALIACAO_PARALELO` | avaliadores ao mesmo tempo, depois do primeiro (padrão 4) |

4. Entre como `admin` e suba o pacote completo e os compradores em *Gestão → Prompts*.

**Uma instância só.** O controle de concorrência dos arquivos JSON é em memória, como no all_OS.
Não aumente as réplicas. Conversas da versão anterior (v4.2) continuam no histórico, só para
consulta.

## Como o motor segue o brief v9

- **Simulador:** prompt de sistema = metacomando + `---` + Bloco 1; vendedor como `user`,
  comprador como `assistant` com a resposta inteira. A linha de estado é cortada antes de mostrar;
  se faltar, a anterior é reaproveitada e gravada na frente da resposta (turno “recuperado”).
  `fim: sim` encerra; o sistema encerra também em `maxTrocas + 2`.
- **Avaliação:** um avaliador por critério (8) e, pelo playbook, um por etapa (4). Saída fora do
  formato é refeita uma vez; na segunda tentativa de etapa, n/a fora das condicionais vira não. Os
  avaliadores rodam em segundo plano; a tela acompanha o progresso e “avaliar de novo” roda só o
  que falta.
- **Notas:** critério A = soma das qualidades (0 a 10); Agressividade 3 = 10, 2/4 = 6, 1/5 = 2;
  geral = arredondar(10 × média); pelo playbook = arredondar(10 × (0,7 × etapas + 0,3 × critérios));
  0,5 arredonda para cima.
- **Quem vê o quê:** o vendedor vê ficha, portfólio, playbook, as análises e o retorno; a linha de
  estado, a documentação e a bancada são só do gestor.

## Estrutura

```
server/index.js        rotas, auth, prompts no volume, sessões, avaliação, bancada
server/vendas.js       regras do treino (funções puras)
server/motor.js        chamadas à IA de cada papel
server/equipe.js       dados da equipe de vendas (agregação e comentários, funções puras)
client/src/pages/      Login, Simulacoes, Inicio, ComoJogar, Preparacao, Conversa, Resultado,
                       Conversas, Equipe, Material, Bancada, Documentacao, AdminPrompts, AdminContas
client/src/treino.jsx  peças da conversa por canal (WhatsApp, ligação, vídeo, vozes)
tests/                 vitest (fora do git)
```

Dados em `DATA_DIR` (volume persistente): `users.json`, `sessoes.json`, `bancada.json`,
`prompts/`.
