// ─────────────────────────────────────────────────────────────────────────
// Cloudflare Worker — RoadMap · Audax
//
// Guarda como SECRETS (nunca chegam ao navegador):
//   • GH_TOKEN     → token do GitHub (grava no repositório)
//   • ADMIN_SENHA  → senha do Admin (valida login e publicação)
//   • VIEW_SENHA   → (opcional) senha de leitura; criar ATIVA a trava
//   • VIEW_CHAVE   → (opcional) chave do Link de Visualização
//   • WORKOS_EMAIL, WORKOS_SENHA → (opcional) conta de serviço do WorkOS que
//                    lê a lista de colaboradores (campo Solicitante). Junto da
//                    variável WORKOS_URL; sem os três, o campo segue texto livre.
//
// Variável opcional:
//   • DATA_REPO    → repositório do JSON; ausente = 'RoadMap' (o atual)
//
// Ações (POST JSON):
//   • { action:'dados' }                  → le o JSON fresco (sem cache de CDN)
//   • { action:'auth', senha }            → valida a senha (login do Admin)
//   • { action:'publish', senha, data }   → grava o estado completo (Admin)
//   • { action:'dev-publish', senha, data } → grava o estado completo (Painel Dev)
//   • { action:'publish-lote' | 'dev-publish-lote', token, lote } → as MESMAS duas rotas,
//     recebendo so as alteracoes: o servidor monta o estado completo (ver `loteParaCorpo`)
//   • { action:'poker-*', ... }           → planning poker (D1: binding POKER_DB)
//        poker-estado leva `participante` como sinal de vida; poker-sair remove
//   • { melhoria, novosTemas }            → sugestão pública (dash) — só adiciona no Backlog
// ─────────────────────────────────────────────────────────────────────────

const REPO_OWNER = 'CapFernando';
// Repositorio DO DADO. Fica separado do repositorio do site de proposito: o
// GitHub Pages publica tudo que esta no repositorio do site, entao enquanto o
// JSON morar la ele fica acessivel como arquivo estatico, mesmo com o
// repositorio privado. Mover o dado para um repositorio privado proprio fecha
// essa porta sem migrar hospedagem.
//
// Enquanto env.DATA_REPO nao existir, continua no repositorio atual — a virada
// e configuracao, nao deploy.
const REPO_NAME_PADRAO = 'RoadMap';
const FILE_PATH  = 'data/melhorias.json';
/* OS ACOMPANHAMENTOS MORAM EM OUTRO ARQUIVO, e isso nao e organizacao — e a
   unica forma de eles sobreviverem.

   `melhorias.json` e publicado INTEIRO por tres telas, e cada uma monta o
   documento a partir de uma lista FECHADA de chaves. O proprio `admin.html`
   registra o que acontece com o que nao esta na lista: "o que a tela nao
   carrega, ela apaga" — foi assim que `devs_removidos` sumiu uma vez.

   Uma colecao nova ali dentro dependeria de eu lembrar de acrescenta-la em
   admin, gantt e dev, e de quem mexer depois lembrar tambem. Aqui ela esta fora
   do alcance das tres: nenhuma delas le nem grava este arquivo, entao nenhuma
   delas pode apaga-lo. Em troca, o backup continua o mesmo — e o repositorio
   inteiro que e copiado, e nao um arquivo escolhido a dedo. */
const FOLLOW_PATH = 'data/follow.json';

/* ─── O FECHAMENTO CONGELADO DE UM MES ────────────────────────────────────
 *
 * O relato foi um print de dois decks do MESMO agosto, gerados com dez dias de
 * diferenca, com numeros diferentes: 170 entregas viraram 175, 2174 pontos
 * viraram 2243, e uma frente inteira mudou de nome. "Como ja fechou o mes nao
 * deveria ter diferenca."
 *
 * Ele tem razao, e a causa nao era defeito de conta: o deck e RECALCULADO da
 * base viva a cada clique. Agosto continua se mexendo enquanto alguem validar
 * uma entrega com data de agosto, editar uma hora, pontuar depois, ou trocar a
 * frente de uma pessoa (a frente e da PESSOA, e o deck le o cadastro de hoje).
 *
 * ENTAO O QUE SE CONGELA E A APURACAO, e nao a base. Guardar as demandas de
 * agosto exigiria congelar a base inteira e ainda assim mudaria se a REGRA
 * mudasse; guardar os numeros apurados garante o que a sala precisa — o slide
 * apresentado em setembro continua dizendo o que disse. Se uma conta for
 * corrigida depois, o mes congelado mantem o numero apresentado, que e o
 * comportamento certo para um deck que ja foi para a diretoria.
 *
 * NAO GUARDA IMAGEM. Os graficos sao redesenhados na hora a partir dos numeros;
 * carregar PNG em base64 aqui multiplicaria o arquivo por dez sem congelar nada
 * que ja nao esteja congelado.
 */
const FECHA_PATH = 'data/fechamentos.json';
// Teto por mes. A apuracao de um mes real fica na casa das dezenas de KB; 1 MB e
// fundo de poco contra um payload que venha inchado por engano (uma imagem
// colada dentro, por exemplo), e nao regra de negocio.
const FECHA_MAX = 1024 * 1024;
const ALLOWED_ORIGIN = 'https://capfernando.github.io';

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}
// Guardrail de gravacao: recusa payload vazio ou drasticamente menor que o
// arquivo atual. Protege contra abuso e contra bug — nenhuma operacao normal
// remove metade da base de uma vez. Usa file.size, que ja vem da metadata.
/* `tamanhoNovo` VEM DE FORA quando quem chama ja serializou. As duas rotas de
   gravacao medem o tamanho do corpo logo antes de chamar esta funcao, e
   serializar 1,7 MB de novo aqui era o segundo `JSON.stringify` da mesma
   gravacao — parte do que estourava o limite de CPU do Worker. Sem o parametro
   a funcao continua se virando sozinha. */
/* A GUARDA DE ENCOLHIMENTO.
 *
 * `quantasAntes` E O CAMINHO PREFERIDO, e o de bytes so existe para quem nao
 * tem a base lida na mao.
 *
 * Por que: a tela parou de mandar a trilha no corpo (ver `sem_trilha` na rota
 * de publish), entao o corpo e legitimamente MENOR que o arquivo gravado — hoje
 * 62% dele. A comparacao de bytes continuaria passando por pouco, e iria
 * encolhendo junto com o crescimento da trilha ate cruzar os 50% e passar a
 * RECUSAR publicacao legitima, com uma mensagem falando de seguranca. Um
 * alarme que vira ruido e pior que alarme nenhum.
 *
 * E a contagem de demandas e uma medida MELHOR do perigo real. O que esta
 * guarda existe para pegar e payload truncado — perder registros. Byte e um
 * proxy disso; a contagem e a coisa em si, custa O(1) e nao se deixa enganar
 * por um campo grande que entrou ou saiu. */
function gravacaoSuspeita(data, tamanhoAtual, tamanhoNovo, quantasAntes) {
  if (!Array.isArray(data.melhorias) || data.melhorias.length === 0) {
    return 'Gravacao recusada: nenhuma melhoria no payload.';
  }
  if (quantasAntes != null) {
    if (quantasAntes > 20 && data.melhorias.length < quantasAntes * 0.5) {
      return 'Gravacao recusada por seguranca: o envio tem ' + data.melhorias.length +
             ' demandas e a base tem ' + quantasAntes + '. Recarregue a pagina antes de publicar.';
    }
    return null;
  }
  const novo = tamanhoNovo != null ? tamanhoNovo : JSON.stringify(data).length;
  if (tamanhoAtual > 100000 && novo < tamanhoAtual * 0.5) {
    return 'Gravacao recusada por seguranca: o conteudo enviado tem menos da metade do tamanho atual.';
  }
  return null;
}

// Controle de concorrencia. O cliente informa em `base` o `atualizado_em` que ele
// leu antes de editar. Se o arquivo no servidor ja avancou, a gravacao e recusada
// com 409 e o cliente refaz o merge sobre a versao nova. Sem isto o ultimo a
// gravar vencia em silencio, e era assim que movimentacoes desapareciam: uma aba
// aberta minutos antes publicava seu estado antigo por cima do de todo mundo.
//
// `base` ausente tambem e recusado: pagina antiga em cache e justamente o caso
// perigoso. O erro pede recarregar, em vez de deixar sobrescrever.
/* `jaLido` E A BASE QUE QUEM CHAMA JA TEM NA MAO.
 *
 * MEDIDO EM PRODUCAO: "Worker exceeded CPU time limit" no publish. Esta funcao
 * lia o arquivo inteiro (1,7 MB) e fazia um `JSON.parse` COMPLETO dele para
 * olhar UM campo — e logo depois a rota lia e parseava o MESMO arquivo outra
 * vez. Duas viagens ao GitHub e dois parses de 1,7 MB por gravacao, metade
 * deles para nada.
 *
 * E NAO ERA SO LENTIDAO: as duas leituras podiam ver versoes DIFERENTES. O
 * conflito era conferido contra a versao A e a gravacao montada sobre a B, que
 * nunca passou pela checagem. Recebendo a base ja lida, a versao conferida e a
 * mesma sobre a qual se grava — a corrida some junto com o custo.
 */
async function conflito(gh, body, headers, jaLido) {
  let atual = null;
  if (jaLido != null) {
    atual = (jaLido && jaLido.atualizado_em) || null;
  } else {
    const rawRes = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
                            { headers: { Accept: 'application/vnd.github.raw' } });
    if (!rawRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
    try { atual = JSON.parse(await rawRes.text()).atualizado_em || null; } catch (_) {}
  }
  if (!body.base) {
    return json({ error: 'recarregue', detail: 'Esta aba esta desatualizada. Recarregue a pagina (F5) e refaca a acao.', atual }, 409, headers);
  }
  if (atual && body.base !== atual) {
    return json({ error: 'conflito', detail: 'Outra tela publicou depois que esta carregou.', atual }, 409, headers);
  }
  return null;
}

// Texto vindo de fora nao pode carregar marcacao. O formulario publico do dash
// nao exige senha: qualquer pessoa na internet consegue gravar uma demanda, e o
// titulo dela e renderizado nas telas internas. Com "<img src=x onerror=...>" no
// titulo, o script rodava no navegador do Admin — onde a senha fica na
// sessionStorage. Testado e confirmado antes desta correcao.
//
// A limpeza acontece AQUI, na entrada, alem do escape nas telas: assim uma tela
// nova (ou uma que eu tenha deixado passar) nao reabre o buraco.
function limpaTexto(v, max) {
  if (v == null) return '';
  // Remove so o que e tag de verdade (`<` seguido de letra, `/` ou `!`). Um `<`
  // solto e conteudo legitimo — "custo < 100 e prazo > 30" nao pode perder texto.
  // O escape nas telas cuida do caractere solto; aqui o alvo e a marcacao.
  return String(v)
    .replace(/<\/?[a-zA-Z!?][^>]*>?/g, '')
    .trim()
    .slice(0, max || 500);
}
// Aplica em profundidade: o discovery e um objeto com listas de textos livres.
// Anexo do publico: nome limpo, tipo restrito e `dados` apenas como data: URL.
// Sem isto o campo aceitava qualquer string — inclusive "javascript:..." que o
// painel abriria em window.open ao clicar no anexo.
function sanitizaAnexos(lista) {
  if (!Array.isArray(lista)) return [];
  return lista.slice(0, 10).map(a => {
    if (!a) return null;
    const base = {
      nome: limpaTexto(a.nome, 160) || 'anexo',
      tipo: limpaTexto(a.tipo, 100),
      tamanho: Number(a.tamanho) || 0,
    };
    // Formato NOVO: referencia ao objeto no R2. So aceita chave no formato que a
    // rota de upload gera — nada de caminho arbitrario vindo do cliente.
    if (typeof a.chave === 'string' && /^a\/[a-z0-9-]+$/.test(a.chave)) {
      return { ...base, chave: a.chave };
    }
    // Formato ANTIGO: base64 embutido. Continua aceito para nao quebrar anexo que
    // ja existe, mas novo upload nao passa mais por aqui.
    if (typeof a.dados === 'string'
        && /^data:[a-zA-Z0-9.+/-]+;base64,[A-Za-z0-9+/=\s]*$/.test(a.dados)
        && a.dados.length <= 3 * 1024 * 1024) {
      return { ...base, dados: a.dados };
    }
    return null;
  }).filter(Boolean);
}

function limpaProfundo(v, prof) {
  if (prof > 6) return null;
  if (typeof v === 'string') return limpaTexto(v, 4000);
  if (Array.isArray(v)) return v.slice(0, 200).map(x => limpaProfundo(x, (prof || 0) + 1));
  if (v && typeof v === 'object') {
    const o = {};
    Object.keys(v).slice(0, 60).forEach(k => { o[limpaTexto(k, 60)] = limpaProfundo(v[k], (prof || 0) + 1); });
    return o;
  }
  if (typeof v === 'number' || typeof v === 'boolean' || v === null) return v;
  return null;
}

// Limite de requisicoes por IP e por acao, em janela de 1 minuto (D1).
// Alvo principal: forca bruta na senha do Admin. O login nao tinha nenhum freio —
// era possivel testar senha sem limite, e a senha da acesso de gravacao a base
// inteira. Tambem contem abuso do formulario publico, que grava sem autenticacao.
//
// Falha ABERTA de proposito: se o D1 estiver indisponivel, a requisicao passa. Um
// banco fora do ar nao pode derrubar o sistema todo; o freio e defesa contra
// abuso, nao o controle de acesso (esse e a senha).
const LIMITES = {
  'auth':           { max: 10,  janela: 60 },   // login: cobre erro de digitacao, mata brute force
  'publish':        { max: 40,  janela: 60 },
  'dev-publish':    { max: 40,  janela: 60 },
  'git-justificar': { max: 10,  janela: 60 },
  'erro-registrar': { max: 20,  janela: 60 },   // registro de erros da tela (AX-2751)
  'qa-mover':       { max: 30,  janela: 60 },   // esteira de QA (EP-035)
  'qa-pausa':       { max: 20,  janela: 60 },   // QA pausa e retoma direto (23/12/2026)
  'git-justificativa-decidir': { max: 30, janela: 60 },
  'git-conferir':   { max: 20,  janela: 60 },
  'git-sincronizar': { max: 4,  janela: 60 },
  'poker-abrir':    { max: 10,  janela: 60 },
  'poker-entrar':   { max: 20,  janela: 60 },
  'poker-votar':    { max: 60,  janela: 60 },
  'poker-gravar':   { max: 30,  janela: 60 },
  // Sai no `pagehide`: uma por recarga de pagina. Folgado porque quem esta
  // ajustando a tela recarrega varias vezes seguidas, e ser recusado aqui
  // deixaria o fantasma na mesa.
  'poker-ausente':  { max: 30,  janela: 60 },
  'poker-fila':     { max: 30,  janela: 60 },
  'temas-publicos': { max: 20,  janela: 60 },
  'anexo-subir':    { max: 20,  janela: 60 },
  'anexo-baixar':   { max: 60,  janela: 60 },
  'login':          { max: 10,  janela: 60 },   // mesmo freio da senha compartilhada
  'cadastro':       { max: 5,   janela: 60 },   // criar conta e raro; 5/min corta script
  'recuperar':      { max: 5,   janela: 60 },
  'usuarios':       { max: 40,  janela: 60 },
  'quem-sou':       { max: 60,  janela: 60 },
  // Uma por aba e por pagina antiga aberta com ?antiga=1 (a tela deduplica).
  'uso-antiga':     { max: 30,  janela: 60 },
  'uso-antiga-relatorio': { max: 20, janela: 60 },
  // Avisos lidos: uma leitura ao abrir e uma marcacao por clique no sino.
  'avisos-lidos':   { max: 60,  janela: 60 },
  // Rascunho da entrega: salvo ao parar de digitar, lido ao abrir a demanda.
  'rascunho-ler':   { max: 60,  janela: 60 },
  'rascunho-gravar': { max: 60, janela: 60 },
  'espelho-d1':     { max: 30,  janela: 60 },   // admin: status, comparar e a carga em fatias
  'chave-visualizacao': { max: 20, janela: 60 }, // admin: a chave que vai no link sem login
  // Uma por pagina aberta: a tela pede a lista ao carregar e guarda.
  'colaboradores':  { max: 20,  janela: 60 },
  'demanda-nova':   { max: 20,  janela: 60 },   // abertura por HTTP: 20/min por IP
  'projeto-novo':   { max: 10,  janela: 60 },
  'poker-editar':      { max: 30, janela: 60 },
  'poker-negar':       { max: 20, janela: 60 },
  'demandas-minhas':   { max: 60, janela: 60 },
  'demanda-consultar': { max: 60, janela: 60 },
  // Lista de conferencia: quem confere relê varias vezes na mesma sessao.
  'validacao-pendentes': { max: 60, janela: 60 },
  'demanda-atualizar': { max: 30, janela: 60 },
  'demanda-entregar':  { max: 20, janela: 60 },
  'demanda-homologar': { max: 30, janela: 60 },
  // O teste manda uma mensagem de verdade: freio para um clique repetido nao virar rajada.
  'avisos-teste':   { max: 5, janela: 60 },
  // Trocar senha exige a senha atual: sem limite, o campo viraria oraculo para
  // adivinhar a senha de quem deixou a sessao aberta.
  'senha-alterar':     { max: 10, janela: 300 },
  // Recuperacao e liberada automaticamente pelo e-mail: sem limite, da para varrer
  // a lista de enderecos da empresa e redefinir senha de quem estiver na lista.
  'senha-recuperar':   { max: 5,  janela: 900 },
  'sugestao':       { max: 6,   janela: 60 },   // formulario publico do dash
  // Leitura da base. Os paineis fazem polling folgado (index 60s, admin/gantt
  // 30s), entao ~4/min por pessoa cobre uso normal com sobra. O limite existe
  // porque `dados` devolve a base INTEIRA (1,7 MB): sem freio, um script coleta
  // tudo em loop. Nao substitui a trava de leitura (VIEW_SENHA) — apenas encarece
  // a coleta em massa enquanto ela nao estiver ligada.
  'dados':          { max: 40,  janela: 60 },
  'historico':      { max: 40,  janela: 60 },
  'historico-importar': { max: 30, janela: 60 },
  // O n8n do BI consulta de 10 em 10 minutos; 10 por minuto sobra para testes.
  'dash-movimento': { max: 10, janela: 60 },
  // poker-estado fica de fora: o painel faz polling a cada 1,5s (~40/min por pessoa)
};

/* QUANTAS VEZES O TETO DA REDE E MAIOR QUE O DA PESSOA.
   Oito porque o time cabe bem dentro disso e uma coleta em massa nao: o limite
   existe para encarecer quem baixa a base inteira em laco, e nao para brigar
   com uma duzia de abas abertas no escritorio. */
const LIMITE_IP_FATOR = 8;

let _criouRateLimit = false;

async function limiteExcedido(env, ip, acao, fator) {
  const cfg = LIMITES[acao];
  if (!cfg || !env.POKER_DB) return false;
  const teto = cfg.max * (fator || 1);
  try {
    const db = env.POKER_DB;
    /* O CREATE TABLE SAIU DO CAMINHO QUENTE. Ele roda em toda requisicao, e sao
       DUAS chamadas por requisicao desde que o freio passou a ter teto de rede.
       "IF NOT EXISTS" nao e de graca: e uma ida ao banco para descobrir que nao
       ha nada a fazer. Uma vez por isolate basta — a tabela nao some sozinha. */
    if (!_criouRateLimit) {
      _criouRateLimit = true;
      await db.prepare('CREATE TABLE IF NOT EXISTS rate_limit (chave TEXT PRIMARY KEY, expira INTEGER NOT NULL, n INTEGER NOT NULL)').run();
    }
    const agora = Math.floor(Date.now() / 1000);
    const bucket = Math.floor(agora / cfg.janela);
    const chave = acao + '|' + ip + '|' + bucket;
    /* DUAS IDAS, E NAO UMA COM `RETURNING`.
       Tentei juntar as duas num `INSERT ... RETURNING n`. Duas coisas me fizeram
       voltar atras: a medicao nao mostrou ganho nenhum de CPU, e o `catch` que
       envolve isto devolve `false` quando algo estoura — ou seja, se o
       `RETURNING` nao fosse suportado, o freio PARARIA DE BARRAR em silencio.
       Economia nao medida nao paga um controle que falha calado. */
    await db.prepare('INSERT INTO rate_limit (chave, expira, n) VALUES (?,?,1) ON CONFLICT(chave) DO UPDATE SET n = n + 1')
      .bind(chave, agora + cfg.janela * 2).run();
    const row = await db.prepare('SELECT n FROM rate_limit WHERE chave = ?').bind(chave).first();
    // faxina barata: 1 em ~50 requisicoes limpa o que expirou
    if (Math.random() < 0.02) await db.prepare('DELETE FROM rate_limit WHERE expira < ?').bind(agora).run();
    return !!row && row.n > teto;
  } catch (_) {
    return false;
  }
}

// A mensagem de deboche ("parabens pela tentativa de hackear") foi REMOVIDA.
// A ideia era dissuadir quem sondasse o Worker de fora, mas quem mais viu foi
// gente do time: uma falha de credencial ao anexar imagem cai na mesma resposta,
// e a pessoa levou uma acusacao de invasao tentando fazer o trabalho dela.
// Provocar quem esta de fora nao vale ofender quem esta de dentro — a seguranca
// real sempre esteve na senha, na trava de leitura e nos limites por IP, nao no
// texto. As tentativas continuam sendo contadas em `tentativas` para
// acompanhamento; o que saiu foi so o texto devolvido ao cliente.

// Contador simples de tentativas por IP, para a mensagem citar o numero.
async function contaTentativa(env, ip, acao) {
  if (!env.POKER_DB) return 0;
  try {
    const db = env.POKER_DB;
    await db.prepare('CREATE TABLE IF NOT EXISTS tentativas (chave TEXT PRIMARY KEY, n INTEGER NOT NULL, visto TEXT NOT NULL)').run();
    const chave = ip + '|' + acao;
    await db.prepare('INSERT INTO tentativas (chave, n, visto) VALUES (?,1,?) ON CONFLICT(chave) DO UPDATE SET n = n + 1, visto = ?')
      .bind(chave, new Date().toISOString(), new Date().toISOString()).run();
    const r = await db.prepare('SELECT n FROM tentativas WHERE chave = ?').bind(chave).first();
    return (r && r.n) || 0;
  } catch (_) { return 0; }
}

// Verifica o token do Turnstile contra a Cloudflare. Ativacao gradual, como a
// trava de leitura: enquanto TURNSTILE_SECRET nao existir (ou estiver em branco),
// o envio continua funcionando como hoje. Criar o secret liga a exigencia na hora.
//
// O `trim` nao e decorativo: um secret gravado em branco no prompt do wrangler
// chega como string vazia e desligaria a protecao em silencio.
async function turnstileOk(env, token, ip) {
  const secret = String(env.TURNSTILE_SECRET || '').trim();
  if (!secret) return { ok: true, motivo: 'inativo' };
  if (!token) return { ok: false, motivo: 'sem_token' };
  try {
    const fd = new FormData();
    fd.append('secret', secret);
    fd.append('response', token);
    if (ip) fd.append('remoteip', ip);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: fd });
    const j = await r.json();
    return { ok: !!j.success, motivo: (j['error-codes'] || []).join(',') || 'recusado' };
  } catch (e) {
    // Falha de rede na verificacao: NAO libera. Este e o unico caminho de
    // gravacao sem autenticacao — em caso de duvida, recusa.
    return { ok: false, motivo: 'falha_verificacao' };
  }
}


// ═══════════════════════════════════════════════════════════════════════
// CONTAS POR PESSOA (D1)
//
// Hoje o acesso e por senha compartilhada — admin, dev e leitura. Isso significa
// que ninguem sabe QUEM fez o que, e que a senha vai embora junto com quem sai da
// empresa. Aqui cada pessoa tem conta, senha propria e papel.
//
// Senha nunca em texto puro: PBKDF2-SHA256 com salt por usuario. Nao ha bcrypt ou
// argon2 nativos no runtime dos Workers; PBKDF2 com 150k iteracoes e o que da para
// fazer bem com a Web Crypto disponivel.
// ═══════════════════════════════════════════════════════════════════════
// O runtime dos Workers recusa PBKDF2 acima de 100k iteracoes (a chamada joga
// excecao, o que derrubava o login com 1101). 100k e o teto da plataforma.
const PBKDF2_ITER = 100000;
const SESSAO_H = 12;              // sessao vale 12h
// analista = Analista de Requisitos. Conduz o Planning Poker, edita e nega
// demandas. Fica ACIMA de dev na hierarquia (herda o que o dev faz) e ABAIXO de
// admin: publicar o estado inteiro, gerir contas e fechar projeto seguem
// exclusivos do PM/PO, e todo `temNivel(x, 'admin')` continua recusando analista.
const PAPEIS = ['consulta', 'dev', 'analista', 'admin'];
// So e-mail corporativo se cadastra. Qualquer endereco de fora e recusado.
const EMAIL_DOMINIO = '@audaxcapitalsa.com.br';
// Janela para redefinir depois de pedir. Curta de proposito: e o unico limite de
// tempo entre o pedido e a senha nova. Cinco minutos dao folga para escolher uma
// senha decente sem deixar a porta aberta.
const RESET_MIN = 5;
const NIVEL = { consulta: 1, dev: 2, analista: 3, admin: 4 };

// ALTER TABLE tolerante: a tabela usuario ja existe em producao, e CREATE TABLE
// IF NOT EXISTS nao acrescenta coluna. Se a coluna ja esta la, o erro e ignorado.
async function colunaSeFaltar(db, tabela, coluna, tipo) {
  try { await db.prepare('ALTER TABLE ' + tabela + ' ADD COLUMN ' + coluna + ' ' + tipo).run(); }
  catch (_) { /* ja existe */ }
}

// O login deixou de ser digitado por quem se cadastra: pedir "usuario" travava
// gente de verdade — "Joao.Lucas.A.C" tem maiuscula e ponto final e era recusado,
// com uma mensagem que so repetia a regra. Agora ele sai do e-mail e existe so
// por dentro; as pessoas entram com o e-mail, que elas ja sabem de cor.
// O NOME DAS DEMANDAS, derivado do e-mail corporativo.
//
// `joao.lucas@audaxcapitalsa.com.br` vira "Joao Lucas". O e-mail e a fonte certa
// porque e a unica coisa do cadastro que a empresa padroniza: o nome digitado
// vem como a pessoa quis escrever naquele dia, com ou sem sobrenome, com ou sem
// acento.
//
// So as DUAS primeiras partes. `maria.silva.santos` vira "Maria Silva": nome e
// sobrenome e o formato que o campo `dev` das demandas usa, e o terceiro pedaco
// so alonga o rotulo em toda tela onde ele aparece.
//
// A capitalizacao respeita o acento do que a pessoa digitou quando da: se o nome
// do cadastro contem a mesma palavra, vale a versao dele — assim "joao" vira
// "João" em vez de "Joao".
function nomeDemandasDoEmail(email, nomeDigitado) {
  const partes = String(email || '').split('@')[0]
    .split(/[._-]+/).filter(Boolean).slice(0, 2);
  if (!partes.length) return '';
  const semAcento = t => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const doNome = String(nomeDigitado || '').split(/\s+/).filter(Boolean);
  return partes.map(p => {
    const igual = doNome.find(x => semAcento(x) === semAcento(p));
    if (igual) return igual.charAt(0).toUpperCase() + igual.slice(1);
    return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
  }).join(' ');
}

function loginDoEmail(email) {
  const base = String(email).split('@')[0]
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9._-]/g, '.')
    .replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '')
    .slice(0, 20);
  return base || 'usuario';
}

async function loginLivre(db, base) {
  for (let i = 0; i < 50; i++) {
    const tent = i === 0 ? base : base + (i + 1);
    const j = await db.prepare('SELECT 1 FROM usuario WHERE login = ?').bind(tent).first();
    if (!j) return tent;
  }
  return base + '-' + crypto.randomUUID().slice(0, 6);
}

// Codigo AX-### por demanda. Atribuido AQUI e nao no navegador de proposito: o
// Worker e o unico ponto que serializa as gravacoes (controle de concorrencia por
// `base`), entao dois cards criados ao mesmo tempo nao podem receber o mesmo
// numero. No cliente, duas abas gerariam max+1 identico.
// Projetos seguem a mesma regra dos cards: EP-### atribuido pelo Worker, pelo
// mesmo motivo — so ele serializa gravacoes.

// ─── HISTORICO DE ALTERACOES ──────────────────────────────────────────
// Registrado AQUI, no Worker, e nao nas telas: e o unico ponto por onde toda
// gravacao passa. Nas telas seria opcional — bastaria uma rota nova, ou uma tela
// esquecida, para o registro ter buraco justamente onde alguem quisesse esconder
// algo.
//
// Existe por uma consequencia concreta: o dev passou a poder corrigir o texto da
// entrega enquanto o PM/PO analisa. Isso e necessario (o PM/PO pede detalhe), mas
// abre a porta para o texto mudar depois de lido. O historico nao impede — ele
// deixa rastro, que e o que resolve na pratica.
/* ── MES DE COMPROMISSO ────────────────────────────────────────────────────
   Ver o comentario grande no topo do bloco de datas: o mes e periodo, nao etapa.
   Aqui vive a trilha, e ela e a UNICA verdade sobre em que mes a demanda esta.  */

// Etapas a partir das quais a demanda esta comprometida com um mes. Antes de
// `planejado` ela ainda esta sendo entendida, e carimbar mes ali encheria o
// fechamento de trabalho que ninguem prometeu.
// Concluida e negada NAO entram no carimbo automatico. Elas ja terminaram: dar
// mes a elas agora encheria julho e junho de "compromisso" que ninguem assumiu —
// 84 demandas, na conta que fiz antes de decidir isso — e o fechamento desses
// meses viraria ficcao retroativa. Quem quiser alocar uma concluida faz no card,
// a mao, e ai e decisao de alguem.
//
// Consequencia assumida: o cumprimento so passa a valer de agora em diante. O mes
// corrente comeca sem "comprometido no inicio", porque de fato nao houve.
const MES_ETAPAS = ['planejado', 'em_andamento', 'analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release'];

function mesValido(v) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ''));
}

// Le a trilha do jeito que ela estiver: registro antigo nao tem nenhuma, e
// registro vindo de tela desatualizada pode trazer lixo.
function mesTrilha(m) {
  const t = (m && Array.isArray(m.meses)) ? m.meses : [];
  return t.filter(x => x && mesValido(x.mes))
    .map(x => ({ mes: String(x.mes), em: /^\d{4}-\d{2}-\d{2}$/.test(String(x.em || ''))
                                        ? String(x.em) : String(x.mes) + '-01' }));
}

function mesAtual(m) {
  const t = mesTrilha(m);
  return t.length ? t[t.length - 1].mes : '';
}

// Soma meses sem objeto Date: mesma razao de todas as contas de data aqui — o
// fuso muda o dia e ja custou off-by-one nesta base.
function mesSoma(iso, n) {
  const a = parseInt(String(iso).slice(0, 4), 10);
  const b = parseInt(String(iso).slice(5, 7), 10);
  const t = (a * 12 + (b - 1)) + n;
  return String(Math.floor(t / 12)) + '-' + String((t % 12) + 1).padStart(2, '0');
}

// Carimba e mantem a trilha. Roda em TODA gravacao, e o servidor e o unico lugar
// onde ela e escrita: a tela manda a intencao (`mes_alvo`), aqui virou historia.
//
// Nunca reescreve o passado — so acrescenta. Uma demanda que rolou de julho para
// agosto guarda os dois, e e isso que permite responder "o que julho prometeu e
// nao entregou" depois de julho ter acabado.
// `aceitaPedido` diz se o `mes_alvo` que veio no corpo vale. Do painel dev NAO
// vale: aquela tela nao tem campo de mes, entao o que ela manda e eco do que ela
// carregou — possivelmente antes de alguem trocar o mes aqui. Um eco desses
// reescreveria a decisao de quem coordena, e ainda por cima acrescentaria uma
// rolagem falsa na trilha. O carimbo AUTOMATICO continua valendo dos dois lados:
// dev que move o card para Planejado deve mesmo carimbar o mes.
function carimbaMeses(recebido, servidor, aceitaPedido) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map((((servidor || {}).melhorias) || []).map(m => [m.id, m]));
  const hoje = hojeBR();
  const mudou = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const guardada = mesTrilha(antes.get(m.id) || {});
    const atualGuardado = guardada.length ? guardada[guardada.length - 1].mes : '';

    // A tela pede um mes por `mes_alvo`. Vazio = nao pediu nada (nao e "apague").
    // Apagar exige `mes_alvo === null`, explicito, para um clique perdido em 200
    // demandas nao limpar a trilha de todas.
    let pedido = (aceitaPedido !== false && mesValido(m.mes_alvo)) ? String(m.mes_alvo) : '';
    if (aceitaPedido !== false && m.mes_alvo === null) {
      m.meses = [];
      m.mes_alvo = '';
      if (atualGuardado) mudou.push({ id: m.id, codigo: m.codigo || '', de: atualGuardado, para: '' });
      continue;
    }

    // Carimbo automatico: entrou em Planejado ou adiante e nao tem mes nenhum.
    // O mes vem da data de entrega quando ela existe — e a promessa que ja foi
    // feita — e do mes corrente quando nao existe.
    if (!pedido && !guardada.length && MES_ETAPAS.includes(String(m.status_planejamento || ''))) {
      const pelaEntrega = String(m.entrega || '').slice(0, 7);
      pedido = mesValido(pelaEntrega) ? pelaEntrega : hoje.slice(0, 7);
    }

    if (!pedido) {
      m.meses = guardada;
      m.mes_alvo = atualGuardado;
      continue;
    }
    if (pedido === atualGuardado) {
      m.meses = guardada;
      m.mes_alvo = atualGuardado;
      continue;
    }

    // `em` = quando o compromisso foi assumido. Para mes FUTURO vale o dia 1
    // dele: alocar em 20/08 uma demanda para setembro e compromisso do mes
    // inteiro de setembro, e nao "entrou no meio de setembro".
    const em = pedido > hoje.slice(0, 7) ? pedido + '-01' : hoje;
    m.meses = guardada.concat([{ mes: pedido, em }]);
    m.mes_alvo = pedido;
    mudou.push({ id: m.id, codigo: m.codigo || '', de: atualGuardado, para: pedido });
  }
  return mudou;
}

const HIST_CAMPOS = {
  status_planejamento: 'etapa',
  resumo_entrega:      'resumo da entrega',
  implementacao:       'o que foi implementado',
  horas_realizadas:    'horas',
  entrega:             'entrega',
  inicio:              'inicio',
  dev:                 'responsavel',
  poker_pontos:        'pontos',
  // O mes entra no historico porque rolar demanda de mes e a decisao que o
  // fechamento cobra depois. Sem registro, "essa ja rolou tres vezes" nao tem
  // como ser dito.
  mes_alvo:            'mes',
  projeto_id:          'projeto',
  titulo:              'titulo',
  pausado_em:          'pausa',
  concluido_em:        'data de conclusao',
  // Referencia ao codigo entra no historico: "quando esta demanda passou a
  // apontar para o PR 712" e pergunta de auditoria, e trocar o link de uma
  // entrega ja validada e exatamente o que ninguem deveria fazer em silencio.
  link_issue:          'issue',
  link_pr:             'PR',
  link_milestone:      'milestone',
  // A VERSAO E A PRODUCAO ENTRAM NO HISTORICO, e nao entraram depois: o comentario
  // acima registra que campo novo fora desta lista muda em silencio, e este e o
  // campo em que isso doeria mais. "Quando a AX-338 subiu para producao, e quem
  // marcou" e a pergunta que o monitoramento de subida existe para responder — e
  // ela vem do lote, sem ninguem digitando, o que torna o rastro a UNICA forma de
  // reconstituir o que aconteceu.
  versao:              'versao',
  em_producao:         'producao',
  // A DEPENDENCIA ENTRA NO HISTORICO, e faltava. Ha seis demandas com
  // `parent_id` na base e NENHUM registro de quando cada vinculo foi criado —
  // "esta demanda ficou travada esperando qual outra, e desde quando" nao tinha
  // resposta. E justamente a pergunta que se faz ao auditar um atraso: o vinculo
  // aparecia no card e o dia dele, em nenhum lugar.
  parent_id:           'dependencia',
  is_dependency:       'e dependencia de outra',
  epico:               'epico',
  /* ═══ A PRIORIDADE E A SPRINT ENTRAM, e faltavam as duas ═══════════════════
   *
   * "O sistema deverá manter o histórico de alterações de sprint, prazo,
   *  responsável e prioridade."
   *
   * Prazo (`entrega`) e responsavel (`dev`) ja estavam acima desde sempre. As
   * outras duas nao, e e justamente nelas que a regra de novembro apoia as
   * decisoes do PO: a sprint passa a ser ESCOLHIDA por ele, e a prioridade passa
   * a mandar na ordem do quadro.
   *
   * SEM ISTO, "quem tirou esta demanda da sprint?" nao tem resposta. A base tem
   * 132 demandas com prioridade preenchida e nenhum registro de quando qualquer
   * uma delas mudou — e o fechamento de sprint vai precisar dizer "esta ja rolou
   * duas vezes", que e uma frase que so se diz com rastro.
   *
   * `entrega_usuario` ENTRA TAMBEM, pelo mesmo motivo e com urgencia maior: a
   * partir de novembro e ela que define atraso (ver `prazo.js`). Mudar em
   * silencio a data que decide se alguem esta atrasado e exatamente o que o
   * historico existe para impedir.                                            */
  prioridade:          'prioridade',
  impacto:             'impacto',
  urgencia:            'urgencia',
  sprint:              'sprint',
  /* A SPRINT QUE O PO ESCOLHEU, ao lado da derivada e nao no lugar dela. Sao
   * duas perguntas diferentes (ver `sprint.js`): `sprint` e "em que semana cai a
   * data", `sprint_po` e "para que sprint o PO repassou". O fechamento vai
   * precisar dizer "esta ja rolou duas vezes", e e esta a linha que responde.
   *
   * O SOLICITANTE ENTRA JUNTO porque ele passou a ter trava: o dev preenche
   * quando esta vazio e nao troca o que ja existe. Trava sem rastro e trava que
   * ninguem consegue auditar — e e o solicitante quem homologa a entrega. */
  sprint_po:           'sprint do PM/PO',
  sprint_faixa:        'faixa da sprint',   // Planejado ou Sustentacao e por fora; so o produto troca
  solicitante:         'solicitante',
  /* A CLASSIFICACAO ENTRA NO HISTORICO porque ela virou CHAVE: Sustentacao
   * comeca sem passar pela sprint (ver `alocacaoSemSprint`). Campo que decide
   * quem driba uma trava nao pode mudar sem rastro — e sao 117 demandas sem
   * classificacao nenhuma esperando ser preenchidas, o que significa muita
   * mudanca legitima acontecendo neste campo a partir de agora. */
  tipo:                'classificacao',
  entrega_usuario:     'entrega ao usuario',
  /* A PAUSA DEIXOU DE SER UM BOTAO E VIROU UMA DECISAO, e decisao precisa de
   * rastro. `pausado_em` ja estava acima como 'pausa'; faltavam o pedido, o
   * motivo e quem aprovou — e sao eles que respondem "quem autorizou empurrar
   * este prazo, e quando". Sem isso, o comite ve a data andar e nao tem a quem
   * perguntar. */
  pausa_pedido:        'pedido de pausa',
  pausa_motivo:        'motivo da pausa',
  pausa_aprovada_por:  'pausa aprovada por',
  pausa_terceiro:      'terceiro da pausa',
};
// Guarda por demanda. Sem teto, um card antigo acumularia centenas de entradas e
// o arquivo (164 KB hoje) cresceria sem controle — ele e lido inteiro em toda
// abertura de tela.
const HIST_MAX = 25;
/* ═══ O HISTORICO SAI DA BASE E VAI PARA O D1 (03/11/2026) ════════════════════
 *
 * "Worker exceeded CPU time limit" em toda publicacao: a base chegou a 4,3 MB e
 * cada gravacao le, compara e regrava o arquivo inteiro. O historico e 1,6 MB
 * disso — e, por ser milhares de objetos pequenos, e a parte mais cara de ler:
 * sem ele, o `JSON.parse` da base cai de 17,5 ms para 6,9 ms (medido).
 *
 * Ele passa a morar na tabela `historico_demanda` do D1, uma linha por demanda.
 * Gravar vira acrescentar as entradas novas das poucas demandas que mudaram, e
 * as telas buscam a trilha em `historico` e a recolocam em `m.historico` — as
 * contas que leem dali (funil, rolagens, selo da planning, origem) nao mudam.
 *
 * A VIRADA E EM DUAS ETAPAS, e esta chave e a fronteira entre elas:
 *   true  → grava nos DOIS lugares (base e D1). Enquanto isso, a trilha antiga
 *           e copiada para o D1 pela rota `historico-importar`.
 *   false → a base deixa de levar historico: a primeira gravacao o retira.
 * Desligar antes de a copia estar conferida apagaria a trilha. */
const HIST_NA_BASE = false;

// ─── VINCULO: A TAREFA PRINCIPAL E O QUE PENDURA NELA ────────────────────
//
// A MESMA REGRA DE `vinculo.js`, e ela mora em dois lugares porque o Worker nao
// importa arquivo nenhum — a mesma situacao de `limpaDevs` contra `dev-nome.js`.
// Divergir aqui e o risco conhecido: a tela mostraria uma arvore e a API
// responderia outra. A invariante "o Worker e o vinculo.js concordam" existe
// exatamente para cobrar isso, caso por caso.
//
// POR QUE A SOMA DE PONTOS NAO E GRAVADA: `poker_pontos` e somado demanda a
// demanda no ranking por dev, na capacidade e no deck. Gravar o total no pai
// contaria os pontos do filho duas vezes em todos eles. O total e LEITURA.
const VIN_MAX_NIVEIS = 24;

/* DOIS ELOS DIFERENTES, e essa e a distincao que faltava. O pedido foi: "quero
   poder usar uma issue como base para incluir outras vinculadas SEM ter
   dependencias delas".

     dependencia  trava a principal enquanto estiver aberta. E o elo antigo, e e
                  o que as demandas ja gravadas usam.
     parte        so pertence: soma ponto, aparece na arvore, e NAO trava nada.
                  E a "issue base" com outras penduradas nela.

   O CAMPO CONTINUA SENDO `is_dependency`, e nao um terceiro. Ele ja existe, ja
   esta no historico, e as demandas da base tem `true` — ou seja, elas SAO
   dependencias e continuam travando. Um campo novo deixaria as antigas sem tipo
   e obrigaria a adivinhar qual delas trava. */
const VIN_DEPENDENCIA = 'dependencia';
const VIN_PARTE = 'parte';
const vinTipo = (m) => (m && String(m.parent_id || '')) ? (m.is_dependency ? VIN_DEPENDENCIA : VIN_PARTE) : '';
const vinBloqueia = (m) => vinTipo(m) === VIN_DEPENDENCIA;

const vinVivo = (m) => !!m && !m.oculto && !m.mesclado_em;

/* EPICO (08/12/2026) — copia de `VINCULO.ehEpico` / `encerraEpico` (vinculo.js).
   O epico nao tem pontos nem horas proprios (`normalizaEstados` os apaga), nao
   conta em sprint, e encerra sem sprint propria desde que tenha subtask e toda
   subtask (fora as negadas e os epicos aninhados) esteja numa sprint. */
const vinEhEpico = (m) => !!m && m.epico === true;
const vinNegada = (m) => {
  const e = String((m || {}).status_planejamento || '');
  return e === 'negada' || e === 'negado' || String((m || {}).status || '') === 'negada';
};
const vinEncerraEpico = (lista, m) => {
  const subs = vinArvore(lista, String((m || {}).id || '')).filter(f => !vinNegada(f) && !vinEhEpico(f));
  if (!subs.length) return { ok: false, motivo: 'O epico nao tem subtasks: vincule ao menos uma antes de encerrar.' };
  const semSprint = subs.filter(f => !String(f.sprint_po || '').trim() &&
    !TEMAS_SEM_SPRINT.includes(String(f.tema_id || '').trim()) &&
    !PROJETOS_SEM_SPRINT.includes(String(f.projeto_id || '').trim()));
  if (semSprint.length) {
    const cods = semSprint.map(f => f.codigo || f.titulo || f.id);
    return { ok: false, sem_sprint: cods,
             motivo: 'Para encerrar o epico, toda subtask precisa estar numa sprint. Sem sprint: ' + cods.slice(0, 8).join(', ') + '.' };
  }
  return { ok: true, motivo: '' };
};

/* ENCERRANDO UM EPICO SEM AS SUBTASKS NAS SPRINTS — a guarda do `publish` e do
   `dev-publish`. Le a arvore pelo que chegou (as subtasks podem ter sido
   repassadas na mesma gravacao). */
function epicoEncerrandoSemSprint(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const presos = [];
  for (const m of recebido.melhorias) {
    if (!vinEhEpico(m) || !vinVivo(m) || String(m.status_planejamento || '') !== 'concluido') continue;
    const velha = antes.get(m.id);
    if (velha && String(velha.status_planejamento || '') === 'concluido') continue;
    const r = vinEncerraEpico(recebido.melhorias, m);
    if (!r.ok) presos.push({ id: m.id, codigo: m.codigo || m.id, motivo: r.motivo, sem_sprint: r.sem_sprint || [] });
  }
  return presos;
}

/* QUEM CONVERTE EM EPICO E O PM/PO (admin) OU O ANALISTA. No `dev-publish`, a
   marca de quem nao pode volta ao valor do servidor — o mesmo desenho do caso
   de uso. */
function travaEpico(recebido, servidor, papel) {
  if (papel === 'admin' || papel === 'analista') return [];
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const revertidos = [];
  for (const m of recebido.melhorias) {
    if (!m) continue;
    const velha = antes.get(m.id);
    const era = vinEhEpico(velha), quer = vinEhEpico(m);
    if (era === quer) continue;
    if (era) m.epico = true; else delete m.epico;
    revertidos.push(m.codigo || m.id);
  }
  return revertidos;
}

// `null` e nao `0`: "nao pontuei" e "pontuei zero" sao respostas diferentes, e e
// a mesma distincao que `semPontuacao` guarda nas telas.
const vinPonto = (m) => {
  if (!vinVivo(m) || m.epico === true) return null;
  const v = (m || {}).poker_pontos;
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(v);
  return (Number.isFinite(n) && n >= 0) ? n : null;
};

const vinFilhos = (lista, id) => {
  const alvo = String(id || '');
  if (!alvo) return [];
  return (lista || []).filter(m => vinVivo(m) && String((m || {}).parent_id || '') === alvo);
};

// As dependencias que ainda seguram a principal — copia de `VINCULO.abertos` (vinculo.js).
const vinAbertos = (lista, id) => vinFilhos(lista, id)
  .filter(f => vinBloqueia(f) && String(f.status_planejamento || '') !== 'concluido' && !vinNegada(f));

const vinPai = (lista, m) => {
  const pid = String((m || {}).parent_id || '');
  if (!pid) return null;
  return (lista || []).find(x => String((x || {}).id || '') === pid) || null;
};

// A arvore inteira abaixo, netos inclusive. `visto` nao e zelo: com ciclo na
// base esta funcao e a que rodaria para sempre dentro de uma resposta HTTP.
const vinArvore = (lista, id) => {
  const fora = [], visto = new Set([String(id || '')]), fila = [String(id || '')];
  let n = 0;
  while (fila.length && n < 5000) {
    const atual = fila.shift();
    for (const f of vinFilhos(lista, atual)) {
      const fid = String(f.id || '');
      if (visto.has(fid)) continue;
      visto.add(fid); fora.push(f); fila.push(fid);
    }
    n += 1;
  }
  return fora;
};

const vinPontos = (lista, m) => {
  const meus = vinPonto(m);
  const filhos = vinArvore(lista, String((m || {}).id || ''));
  const comPonto = filhos.map(vinPonto).filter(p => p !== null);
  const soma = comPonto.length ? comPonto.reduce((t, p) => t + p, 0) : null;
  return {
    proprios: meus,
    vinculos: soma,
    total: (meus === null && soma === null) ? null : (meus || 0) + (soma || 0),
    n: filhos.length,
    sem_pontuacao: filhos.length - comPonto.length,
  };
};

/* PENDURAR `id` EM `novoPai` FECHARIA UM CICLO?
 *
 * E a guarda que a tela nunca precisou e a API precisa. A tela cria o filho do
 * zero, e o que acabou de nascer nao pode ser ancestral de ninguem. Pela API o
 * vinculo tambem MUDA numa demanda que ja existe — "A depende de B, B depende
 * de A" e uma chamada de distancia, e o par sumiria das duas pontas: nao e raiz
 * (as duas tem pai) e nao esta na arvore de mais ninguem. */
const vinCriaCiclo = (lista, id, novoPai) => {
  const alvo = String(id || ''), pai = String(novoPai || '');
  if (!alvo || !pai) return false;
  if (alvo === pai) return true;
  let p = (lista || []).find(x => String((x || {}).id || '') === pai);
  const visto = new Set();
  let n = 0;
  while (p && n < VIN_MAX_NIVEIS) {
    const pid = String(p.id || '');
    if (pid === alvo) return true;
    if (visto.has(pid)) return false;   // ciclo que ja estava la, e nao este
    visto.add(pid);
    p = vinPai(lista, p);
    n += 1;
  }
  return false;
};

/* ACHA A TAREFA PRINCIPAL PELO QUE QUEM CHAMA TEM NA MAO.
 *
 * Aceita o `id` interno E o codigo (AX-042, #042). Quem automatiza NAO tem o id
 * interno: ele nao aparece no card, nao aparece no commit e nao aparece na
 * conversa — o que circula e o AX. Exigir o id seria abrir o vinculo pela API e
 * deixa-lo inalcancavel na pratica. */
const vinAchaPai = (lista, cru) => {
  const txt = String(cru || '').trim();
  if (!txt) return null;
  const porId = (lista || []).find(x => String((x || {}).id || '') === txt);
  if (porId) return vinVivo(porId) ? porId : null;
  /* O CODIGO COMPARADO COMO NUMERO, e nao como texto — a mesma conta do
     `achaPorCodigo` da rota de consulta. Os codigos tem zero a esquerda
     ("AX-042") e quem digita escreve "42"; comparar texto (ou remontar
     "AX-" + padStart) esconderia a demanda da forma mais natural de pedi-la e
     quebraria no dia em que houver AX-1000. Duas buscas por codigo com regras
     diferentes e o defeito que esta base ja pagou quatro vezes. */
  const cod = txt.toUpperCase();
  const num = cod.replace(/\D+/g, '');
  if (!num) return null;
  const letras = cod.replace(/[^A-Z]/g, '');
  const porCod = (lista || []).find(x => {
    const c = String((x || {}).codigo || '').toUpperCase();
    const cn = c.replace(/\D+/g, '');
    if (!cn || Number(cn) !== Number(num)) return false;
    if (letras && c.replace(/[^A-Z]/g, '') !== letras) return false;
    return true;
  });
  return (porCod && vinVivo(porCod)) ? porCod : null;
};

// ─── MENSAGERIA ──────────────────────────────────────────────────────────
// As mensagens escritas a mao sobre a demanda. Ficam AO LADO do historico, e nao
// dentro dele: o historico e o que o sistema observou (campo tal mudou de X para
// Y), e a mensagem e o que uma pessoa quis dizer. Misturar os dois faria a
// auditoria nao distinguir fato registrado de comentario.
//
// Teto maior que o do historico porque aqui as entradas SAO o recurso — cortar em
// 25 apagaria a conversa que a tela existe para guardar. O arquivo e lido inteiro
// em toda abertura de tela (164 KB hoje), entao o teto existe: sem ele, uma
// demanda antiga com discussao longa passa a pesar em TODAS as telas.
const MSG_MAX = 200;
const MSG_TAM = 4000;
const HIST_TEXTO = 180;   // texto longo entra cortado; o tamanho fica registrado

function histValor(v) {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.length + ' item(ns)';
  const t = String(v);
  return t.length > HIST_TEXTO ? t.slice(0, HIST_TEXTO) + '…' : t;
}

// Compara o que chegou com o que esta gravado e anexa as diferencas. `quem` sai
// da conta autenticada; sem conta, fica o papel, que ja diz de onde veio.
// Nomes que aparecem no campo `dev` das demandas, com e sem filtro de etapa.
function devsDasDemandas(data, soAbertas) {
  const fora = new Set();
  for (const m of (data.melhorias || [])) {
    if (!m || m.oculto || m.mesclado_em) continue;
    if (soAbertas && ['concluido', 'negada'].includes(String(m.status_planejamento || ''))) continue;
    String(m.dev || '').split(/[\/,]/).forEach(n => {
      const t = n.trim();
      if (t) fora.add(t);
    });
  }
  return fora;
}

// Chave que existe no arquivo e NAO veio no envio nao e apagada.
//
// Cada tela monta o que envia a partir de uma lista fixa de campos. Quem nao esta
// nessa lista chega ausente aqui — e o arquivo e gravado com o objeto recebido,
// entao "ausente" virava "apagado". Nao foi hipotese: `devs_removidos` tinha seis
// nomes e virou lista vazia na primeira publicacao de uma tela que nao carregava
// essa chave.
//
// A regra e ausencia, e nao lista de nomes: valor vazio ENVIADO continua valendo
// (esvaziar de proposito tem de funcionar), e chave criada amanha por outra tela
// fica protegida sem ninguem precisar voltar aqui.
function preservaChaves(data, antes) {
  if (!data || typeof data !== 'object' || !antes || typeof antes !== 'object') return [];
  const voltaram = [];
  for (const k of Object.keys(antes)) {
    if (k.charAt(0) === '_') continue;          // espelho: limpaEspelhos cuida
    if (data[k] === undefined) { data[k] = antes[k]; voltaram.push(k); }
  }
  return voltaram;
}


// Limpa a lista de devs e os vinculos obsoletos. Roda em TODA gravacao, porque o
// problema aparece justamente quando uma aba antiga publica: a mesclagem de devs
// e uniao, entao a lista velha volta inteira e passa a conviver com a nova.
//
// Corrigir a mao nao resolveria — a proxima aba antiga traz tudo de novo — e pedir
// para todos recarregarem a tela e uma explicacao que ninguem deveria dar.
async function limpaDevs(env, data) {
  if (!data || !Array.isArray(data.desenvolvedores)) return [];
  if (!Array.isArray(data.devs_removidos)) data.devs_removidos = [];
  const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();

  const emDemanda = devsDasDemandas(data, false);
  const emAberto = devsDasDemandas(data, true);
  const temDemanda = n => [...emDemanda].some(x => norm(x) === norm(n));
  const temAberta = n => [...emAberto].some(x => norm(x) === norm(n));

  // As contas dizem quem EXISTE; as demandas dizem quem esta trabalhando.
  const canonicos = new Set();
  const declaradosVivos = new Set();
  if (env.POKER_DB) {
    try {
      await contasMigrar(env.POKER_DB);
      const r = await env.POKER_DB.prepare(
        'SELECT id, nome, email, nome_demandas FROM usuario WHERE ativo = 1 AND pendente = 0').all();
      for (const u of (r.results || [])) {
        const can = nomeDemandasDoEmail(u.email, u.nome);
        if (can) canonicos.add(norm(can));
        // Declarado so continua valendo enquanto casar com alguma demanda. E o
        // caso do "Leite". Quando para de casar, o campo e obsoleto: apaga, e a
        // conta volta a valer pelo e-mail sem ninguem precisar mexer.
        //
        // MAS: declarado IGUAL ao derivado do e-mail nao e obsoleto — e a mesma
        // coisa dita duas vezes. Apagar ali seria desfazer uma escolha deliberada
        // e fazer a tela mostrar "— pelo nome da conta —" logo depois de a pessoa
        // ter digitado o nome, parecendo que nao salvou. E o caso de quem
        // coordena: "Fernando Nascimento" nao casa com demanda nenhuma porque ele
        // nao desenvolve, e nem por isso a escolha dele esta errada.
        const decl = String(u.nome_demandas || '').split(/[\/,;]/).map(x => x.trim()).filter(Boolean);
        const uteis = decl.filter(temDemanda);
        uteis.forEach(x => declaradosVivos.add(norm(x)));
        const igualAoDerivado = can && decl.length === 1 && norm(decl[0]) === norm(can);
        // O NOME DA CONTA TAMBEM E ESCOLHA DELIBERADA (08/12/2026). Conta com
        // e-mail de uma palavra so ("guilherme@") deriva "Guilherme", que nao
        // distingue ninguem; o dev novo escolhe o proprio nome completo
        // ("Guilherme Alves Barra") e ainda nao tem demanda. Sem isto o campo era
        // apagado e o nome saia da lista de devs na gravacao seguinte.
        const igualAoDaConta = decl.length === 1 && norm(decl[0]) === norm(u.nome);
        if (igualAoDaConta) declaradosVivos.add(norm(decl[0]));
        if (decl.length && !uteis.length && !igualAoDerivado && !igualAoDaConta) {
          try {
            await env.POKER_DB.prepare('UPDATE usuario SET nome_demandas = NULL WHERE id = ?')
              .bind(u.id).run();
          } catch (_) {}
        }
      }
    } catch (_) { /* sem banco, so a regra das demandas vale */ }
  }

  // QUEM SAIU DO TIME e uma DECISAO, e nao um estado dedutivel dos dados. Cairo e
  // Marina tambem so tem trabalho concluido, e continuam no time; Joao Carvalho
  // saiu. Nada no arquivo distingue os dois casos — so a decisao de quem coordena.
  //
  // Por isso ela fica gravada em `devs_removidos`, e nao inferida. Um nome
  // removido volta sozinho se receber demanda ABERTA: a decisao vale enquanto
  // ninguem contrariar na pratica.
  const removidos = new Set((data.devs_removidos || []).map(norm));
  /* QUEM ENTROU POR DECISAO TAMBEM FICA (08/12/2026). "Houve erro na inclusao
     de um novo dev. Guilherme Alves Barra": sem conta e sem demanda, o nome
     incluido pelo "Incluir dev" saia na propria gravacao. Incluir e decisao do
     PM/PO como remover, e fica gravada do mesmo jeito, em `devs_incluidos`. */
  const incluidos = new Set((Array.isArray(data.devs_incluidos) ? data.devs_incluidos : []).map(norm));
  const fica = n => (temDemanda(n) || canonicos.has(norm(n)) || declaradosVivos.has(norm(n)) || incluidos.has(norm(n))) &&
                    (!removidos.has(norm(n)) || temAberta(n));
  const antes = data.desenvolvedores.slice();
  data.desenvolvedores = antes.filter(fica);
  return antes.filter(n => !fica(n));
}


// Chaves de espelho: dados que uma tela guardou em memoria e mandou de volta sem
// querer. Nenhuma pertence ao arquivo de demandas.
//
// A guarda e no servidor de proposito. Corrigir so a tela nao resolve: aba aberta
// desde ontem continua mandando o espelho antigo, e uma unica publicacao dessas
// devolve a tabela de contas para dentro do arquivo. Aqui e o unico ponto por onde
// toda gravacao passa.
//
// A regra e o prefixo `_`, e nao uma lista de nomes: o proximo espelho vai ter
// outro nome, e ninguem vai lembrar de vir ate aqui.
function limpaEspelhos(data) {
  if (!data || typeof data !== 'object') return [];
  const fora = Object.keys(data).filter(k => k.charAt(0) === '_');
  fora.forEach(k => { delete data[k]; });
  return fora;
}

function registraHistorico(recebido, servidor, quem, origem) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return 0;
  const antigas = new Map((((servidor || {}).melhorias) || []).map(m => [m.id, m]));
  const agora = new Date().toISOString();
  /* A LISTA E OS COMPARADORES NASCEM UMA VEZ POR PUBLICACAO, e nao uma vez por
   * campo de cada demanda. Estavam dentro dos dois lacos: 1.047 arrays de 22
   * strings e 23 mil closures criadas para serem jogadas fora em seguida.
   *
   * Ficam AQUI DENTRO, e nao no escopo do modulo, de proposito: `teste-invariantes`
   * extrai esta funcao e a executa isolada, com `new Function`. Constante de
   * modulo some nessa travessia — foi exatamente o que aconteceu na primeira
   * tentativa, e a invariante acusou `HIST_LISTA is not defined`. Uma vez por
   * publicacao ja e todo o ganho; o escopo de modulo nao acrescentaria nada e
   * custaria a funcao deixar de se bastar. */
  const lista = Object.keys(HIST_CAMPOS);
  // vazio -> vazio nao e mudanca; zero E valor.
  const vazio = v => v === undefined || v === null || v === '' ||
                     (Array.isArray(v) && v.length === 0);
  /* MESMO VALOR? — sem passar pelo JSON quando nao precisa.
   *
   * A comparacao rodava `JSON.stringify` nos dois lados, 22 campos por demanda:
   * 23 mil chamadas por publicacao, 15ms dos 74ms medidos na base de producao.
   * Quase todos os 22 campos sao escalares — texto, numero, data —, e ali o JSON
   * so embrulha o valor para desembrulhar na linha seguinte.
   *
   * O ATALHO TEM UMA EXCECAO, E ELA IMPORTA. `JSON.stringify` transforma `NaN` e
   * `Infinity` em `null`, entao PELO JSON um `NaN` e igual a `null` e igual a
   * outro `NaN` — enquanto `===` diz que `NaN` nao e igual nem a si mesmo.
   * `horas_realizadas` e `poker_pontos` sao numericos e vem de campo digitado:
   * um `NaN` na base faria o atalho acusar mudanca a CADA publicacao e encher o
   * historico de linha fantasma. Numero nao finito volta para o caminho lento, e
   * assim o rapido e o lento nunca discordam. */
  const igual = (a, b) => {
    const ta = typeof a, tb = typeof b;
    if (ta === 'object' || tb === 'object' || ta === 'function' || tb === 'function') {
      return JSON.stringify(a) === JSON.stringify(b);
    }
    if ((ta === 'number' && !isFinite(a)) || (tb === 'number' && !isFinite(b))) {
      return JSON.stringify(a) === JSON.stringify(b);
    }
    return a === b;
  };
  let n = 0;
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antigas.get(m.id);
    /* O DIA EM QUE ENTROU NA ETAPA (23/12/2026): a ordem do quadro e "do maior
       dia na etapa para o menor" (ordem-kanban.js). Carimba na troca de etapa;
       sem troca, o carimbo do servidor vale (a tela que nao o mandou nao o apaga). */
    if (!velha) { if (!m.etapa_desde) m.etapa_desde = agora; }
    else if (String(velha.status_planejamento || '') !== String(m.status_planejamento || '')) m.etapa_desde = agora;
    else if (velha.etapa_desde) m.etapa_desde = velha.etapa_desde;
    if (!velha) continue;                 // demanda nova nao tem o que comparar
    const mudancas = [];
    for (const campo of lista) {
      const de = velha[campo], para = m[campo];
      if (vazio(de) && vazio(para)) continue;
      if (igual(de, para)) continue;
      mudancas.push({ campo, rotulo: HIST_CAMPOS[campo],
                      de: histValor(de), para: histValor(para),
                      // O tamanho denuncia texto cortado, para ninguem achar que
                      // a descricao inteira era aquilo.
                      de_tam: typeof de === 'string' ? de.length : undefined,
                      para_tam: typeof para === 'string' ? para.length : undefined });
    }
    // A base e SEMPRE o historico gravado no servidor, nunca o que veio no corpo.
    // Duas razoes:
    // 1) As telas montam a demanda por lista fechada de campos. `historico` nao
    //    estava nessas listas, entao salvar pela aba Dados chegava aqui sem ele e
    //    apagaria tudo — a mesma armadilha que ja aconteceu com pausa e grill.
    // 2) Se a base fosse o corpo, bastaria enviar `historico: []` para limpar o
    //    proprio rastro. Um registro que o auditado pode apagar nao serve.
    const anterior = Array.isArray(velha.historico) ? velha.historico : [];
    if (!mudancas.length) {
      // Nada mudou nesta demanda, mas devolve o historico ao objeto para o caso
      // de o cliente nao te-lo enviado.
      if (anterior.length) m.historico = anterior;
      continue;
    }
    const anexosAntes = ((velha.anexos || []).length), anexosDepois = ((m.anexos || []).length);
    const entrada = { em: agora, quem: quem || '(sem conta)', origem: origem || '',
                      mudancas };
    if (anexosAntes !== anexosDepois) entrada.anexos = anexosAntes + ' -> ' + anexosDepois;
    m.historico = anterior.concat([entrada]).slice(-HIST_MAX);
    /* A ENTRADA NOVA VAI TAMBEM PARA O D1 — so ela, e nao a trilha inteira.
       Fica numa propriedade NAO enumeravel: nao entra no `JSON.stringify` da
       base, e `limpaEspelhos` (que tira as chaves com `_`) nao a ve. Quem a
       recolhe e `textoDaBase`, no momento de gravar. */
    if (!Array.isArray(recebido.__histNovos)) {
      Object.defineProperty(recebido, '__histNovos', { value: [], enumerable: false, writable: true });
    }
    // `resumo` serve ao aviso do dash (dashEventos); o D1 do historico so le id e entrada.
    recebido.__histNovos.push({ id: m.id, entrada,
      resumo: { codigo: m.codigo || '', titulo: m.titulo || '', sprint: m.sprint_po || m.sprint || '',
                dev: m.dev || '', projeto_id: m.projeto_id || '', tema_id: m.tema_id || '' } });
    n += mudancas.length;
  }
  return n;
}



/* O TEXTO QUE VAI PARA O ARQUIVO. Toda gravacao da base passa por aqui, e e
   aqui que (1) as entradas novas do historico sao recolhidas para a fila do D1
   e (2), depois da virada, o historico sai do objeto antes de virar texto.
   Ver HIST_NA_BASE. */
function textoDaBaseFila(data, fila) {
  if (data && Array.isArray(data.__histNovos) && fila) {
    data.__histNovos.forEach(x => fila.push(x));
    data.__histNovos = [];
  }
  if (!HIST_NA_BASE && data && Array.isArray(data.melhorias)) {
    for (const m of data.melhorias) { if (m && 'historico' in m) delete m.historico; }
  }
  /* O ESPELHO NO D1 (PRD RF-35/36, passo 1) pede o texto de cada demanda.
     Montado aqui, ele sai DO MESMO stringify do arquivo — nenhuma demanda e
     serializada duas vezes — e o arquivo fica identico ao de sempre (a
     invariante compara). Desligado, o caminho e o de antes. */
  if (fila && fila.espelhoLigado && data && Array.isArray(data.melhorias)) {
    const r = textoComEspelho(data);
    fila.espelho = r.espelho;
    return r.texto;
  }
  return JSON.stringify(data);
}

/* ═══ O ESPELHO DA BASE NO D1 (PRD RF-35 e RF-36, passo 1) ═══════════════════
 *
 * GRAVACAO DUPLA: o `melhorias.json` segue sendo a fonte; depois de cada
 * gravacao bem-sucedida, as demandas que mudaram sao copiadas para a tabela
 * `demanda` (uma linha por demanda, o JSON inteiro em `corpo`) e as chaves de
 * topo para `base_meta`. Uma comparacao diaria (cron) confere os dois.
 *
 * LIGADO POR `ESPELHO_D1=1`. Sem a variavel, nada disto roda: nenhum custo e
 * nenhuma consulta a mais em gravacao alguma.
 *
 * O PLANO E O FREE (10 ms de CPU por requisicao; 50 consultas ao D1 por
 * requisicao; 100 parametros por consulta). Por isso:
 *   • o texto de cada demanda sai do stringify que o arquivo ja faz;
 *   • "mudou?" e o SHA-1 do texto (nativo, `crypto.subtle`) contra o guardado,
 *     lido numa consulta so (`id, hash`);
 *   • so o que mudou e gravado, 20 linhas por INSERT (5 parametros cada) e no
 *     maximo ESPELHO_MAX_LINHAS por requisicao — o resto fica para a proxima
 *     gravacao, a sincronizacao manual ou o cron, e a comparacao acusa;
 *   • roda no `waitUntil`, depois da resposta: a tela nao espera o espelho.
 * Falha no D1 so vai para o log: a gravacao no GitHub ja aconteceu e vale. */
const ESPELHO_MAX_LINHAS = 200;
const ESPELHO_LINHAS_POR_INSERT = 20;
const ESPELHO_MARCA = '__espelho_d1_melhorias__';
const ESPELHO_META_FORA = ['melhorias'];

function espelhoLigado(env) { return String((env && env.ESPELHO_D1) || '').trim() === '1'; }

/** O texto do arquivo e, de brinde, o de cada demanda e de cada chave de topo.
 *  A saida e a MESMA de `JSON.stringify(data)`: `melhorias` vira uma marca, o
 *  resto e serializado normalmente e a marca e trocada pelo array montado a mao
 *  (troca por funcao, para um `$` no texto nao ser lido como padrao). */
function textoComEspelho(data) {
  const ms = data.melhorias;
  const partes = ms.map(m => { const t = JSON.stringify(m); return t === undefined ? 'null' : t; });
  data.melhorias = ESPELHO_MARCA;
  let texto;
  try { texto = JSON.stringify(data); } finally { data.melhorias = ms; }
  const arr = '[' + partes.join(',') + ']';
  const marca = JSON.stringify(ESPELHO_MARCA);
  const i = texto.indexOf(marca);
  texto = texto.slice(0, i) + arr + texto.slice(i + marca.length);
  const demandas = [];
  ms.forEach((m, k) => { if (m && m.id) demandas.push({ id: String(m.id), codigo: m.codigo == null ? '' : String(m.codigo), corpo: partes[k] }); });
  const meta = {};
  Object.keys(data).forEach(k => {
    if (ESPELHO_META_FORA.indexOf(k) >= 0) return;
    const t = JSON.stringify(data[k]);
    if (t !== undefined) meta[k] = t;
  });
  return { texto, espelho: { demandas, meta } };
}

async function espelhoHash(texto) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(String(texto)));
  return [...new Uint8Array(buf)].map(b => (b < 16 ? '0' : '') + b.toString(16)).join('');
}

let _criouEspelho = false;
async function espelhoTabelas(db) {
  if (_criouEspelho) return;
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS demanda (id TEXT PRIMARY KEY, codigo TEXT, corpo TEXT NOT NULL, ' +
      'hash TEXT NOT NULL, versao INTEGER NOT NULL DEFAULT 1, atualizado_em TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS base_meta (chave TEXT PRIMARY KEY, corpo TEXT NOT NULL, ' +
      'hash TEXT NOT NULL, atualizado_em TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS espelho_execucao (em TEXT NOT NULL, origem TEXT NOT NULL, ' +
      'diferencas INTEGER NOT NULL, detalhe TEXT NOT NULL)'),
  ]);
  _criouEspelho = true;
}

/** O QUE FALTA NO D1 para ele bater com a base — puro (a suite o executa).
 *  `base` = { demandas: [{id, hash}], meta: {chave: hash} }; `d1` = as mesmas
 *  formas lidas do banco. `atualizado_em` muda a cada gravacao e nao conta. */
function espelhoDiferencas(base, d1) {
  const naBase = new Map((base.demandas || []).map(x => [x.id, x.hash]));
  const noD1 = new Map((d1.demandas || []).map(x => [x.id, x.hash]));
  const faltando = [], diferentes = [], sobrando = [];
  naBase.forEach((h, id) => { if (!noD1.has(id)) faltando.push(id); else if (noD1.get(id) !== h) diferentes.push(id); });
  noD1.forEach((_h, id) => { if (!naBase.has(id)) sobrando.push(id); });
  const meta = [];
  const bm = base.meta || {}, dm = d1.meta || {};
  Object.keys(bm).forEach(k => { if (k !== 'atualizado_em' && bm[k] !== dm[k]) meta.push(k); });
  Object.keys(dm).forEach(k => { if (k !== 'atualizado_em' && !(k in bm)) meta.push(k); });
  return { faltando, diferentes, sobrando, meta,
           total: faltando.length + diferentes.length + sobrando.length + meta.length };
}

async function espelhoLerD1(db) {
  const r = await db.batch([
    db.prepare('SELECT id, hash FROM demanda'),
    db.prepare('SELECT chave, hash FROM base_meta'),
  ]);
  const meta = {};
  ((r[1] && r[1].results) || []).forEach(x => { meta[x.chave] = x.hash; });
  return { demandas: ((r[0] && r[0].results) || []).map(x => ({ id: x.id, hash: x.hash })), meta };
}

/** Hash de tudo o que a gravacao (ou a leitura do arquivo) produziu. */
async function espelhoComHash(espelho) {
  const demandas = await Promise.all((espelho.demandas || []).map(async d => Object.assign({ hash: await espelhoHash(d.corpo) }, d)));
  const meta = {}, metaTxt = espelho.meta || {};
  await Promise.all(Object.keys(metaTxt).map(async k => { meta[k] = await espelhoHash(metaTxt[k]); }));
  return { demandas, meta, metaTxt };
}

/* O QUE O D1 TEM, GUARDADO NO ISOLATE (19/11/2026). Cada gravacao lia os
   hashes das ~1.500 demandas do D1 para achar o que mudou — umas 800 gravacoes
   por dia, 1,2 milhao de linhas: foi o que dobrou o consumo diario a partir de
   16/11. Agora a primeira gravacao do isolate le, e as seguintes usam o que ele
   mesmo gravou, por ate ESPELHO_CACHE_MS. Outro isolate gravando no meio pode
   deixar uma linha para tras: a comparacao diaria (cron) e o "Sincronizar"
   leem o D1 de verdade e acertam. O espelho e copia de conferencia; a fonte
   continua sendo o arquivo. */
const ESPELHO_CACHE_MS = 10 * 60 * 1000;
let _espelhoD1 = null; // { em, demandas: Map(id -> hash), meta: { chave: hash } }
async function espelhoEstadoD1(db, fresco) {
  if (!fresco && _espelhoD1 && Date.now() - _espelhoD1.em < ESPELHO_CACHE_MS) {
    return { demandas: [..._espelhoD1.demandas].map(([id, hash]) => ({ id, hash })), meta: Object.assign({}, _espelhoD1.meta) };
  }
  const d1 = await espelhoLerD1(db);
  _espelhoD1 = { em: Date.now(), demandas: new Map(d1.demandas.map(x => [x.id, x.hash])), meta: Object.assign({}, d1.meta) };
  return d1;
}

/** Leva ao D1 o que difere, ate o teto. Devolve o que ficou por fazer.
 *  Com `max` (o "Sincronizar" do admin), le o D1 de verdade, sem o cache. */
async function espelhoSincroniza(db, espelho, max) {
  await espelhoTabelas(db);
  const base = await espelhoComHash(espelho);
  const dif = espelhoDiferencas(base, await espelhoEstadoD1(db, max != null));
  const porId = new Map(base.demandas.map(d => [d.id, d]));
  const teto = max == null ? ESPELHO_MAX_LINHAS : max;
  const gravar = dif.faltando.concat(dif.diferentes).slice(0, teto).map(id => porId.get(id));
  const agora = new Date().toISOString();
  const stmts = [];
  for (let i = 0; i < gravar.length; i += ESPELHO_LINHAS_POR_INSERT) {
    const lote = gravar.slice(i, i + ESPELHO_LINHAS_POR_INSERT);
    stmts.push(db.prepare('INSERT INTO demanda (id, codigo, corpo, hash, atualizado_em) VALUES ' +
      lote.map(() => '(?, ?, ?, ?, ?)').join(', ') +
      ' ON CONFLICT(id) DO UPDATE SET codigo = excluded.codigo, corpo = excluded.corpo, hash = excluded.hash, ' +
      'versao = demanda.versao + 1, atualizado_em = excluded.atualizado_em')
      .bind(...lote.flatMap(d => [d.id, d.codigo, d.corpo, d.hash, agora])));
  }
  const apagar = dif.sobrando.slice(0, 90);
  if (apagar.length) stmts.push(db.prepare('DELETE FROM demanda WHERE id IN (' + apagar.map(() => '?').join(',') + ')').bind(...apagar));
  dif.meta.forEach(k => {
    if (k in base.metaTxt) {
      stmts.push(db.prepare('INSERT INTO base_meta (chave, corpo, hash, atualizado_em) VALUES (?, ?, ?, ?) ' +
        'ON CONFLICT(chave) DO UPDATE SET corpo = excluded.corpo, hash = excluded.hash, atualizado_em = excluded.atualizado_em')
        .bind(k, base.metaTxt[k], base.meta[k], agora));
    } else stmts.push(db.prepare('DELETE FROM base_meta WHERE chave = ?').bind(k));
  });
  if (stmts.length) {
    try { await db.batch(stmts); }
    catch (e) { _espelhoD1 = null; throw e; }
  }
  // O cache passa a refletir o que acabou de ser gravado.
  if (_espelhoD1) {
    gravar.forEach(d => _espelhoD1.demandas.set(d.id, d.hash));
    apagar.forEach(id => _espelhoD1.demandas.delete(id));
    dif.meta.forEach(k => { if (k in base.metaTxt) _espelhoD1.meta[k] = base.meta[k]; else delete _espelhoD1.meta[k]; });
  }
  const restam = (dif.faltando.length + dif.diferentes.length - gravar.length) + (dif.sobrando.length - apagar.length);
  return { gravadas: gravar.length, apagadas: apagar.length, meta: dif.meta.length, restam, total: base.demandas.length };
}

/** Le a base do arquivo e devolve o mesmo formato que a gravacao produz. */
async function espelhoDaBaseNoArquivo(gh) {
  const r = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(), { headers: { Accept: 'application/vnd.github.raw' } });
  if (!r.ok) throw new Error('arquivo: HTTP ' + r.status);
  const data = JSON.parse(await r.text());
  if (!data || !Array.isArray(data.melhorias)) throw new Error('arquivo sem melhorias');
  return textoComEspelho(data).espelho;
}

/** A COMPARACAO (cron diario e o botao de Configuracoes): grava uma linha em
 *  `espelho_execucao` com o numero de diferencas e as primeiras de cada tipo. */
async function espelhoCompara(env, gh, origem) {
  const db = env.POKER_DB;
  await espelhoTabelas(db);
  const base = await espelhoComHash(await espelhoDaBaseNoArquivo(gh));
  const dif = espelhoDiferencas(base, await espelhoLerD1(db));
  const detalhe = { demandas: base.demandas.length, faltando: dif.faltando.slice(0, 20), diferentes: dif.diferentes.slice(0, 20),
                    sobrando: dif.sobrando.slice(0, 20), meta: dif.meta.slice(0, 20),
                    n: { faltando: dif.faltando.length, diferentes: dif.diferentes.length, sobrando: dif.sobrando.length, meta: dif.meta.length } };
  const em = new Date().toISOString();
  await db.batch([
    db.prepare('INSERT INTO espelho_execucao (em, origem, diferencas, detalhe) VALUES (?, ?, ?, ?)').bind(em, origem, dif.total, JSON.stringify(detalhe)),
    db.prepare('DELETE FROM espelho_execucao WHERE rowid NOT IN (SELECT rowid FROM espelho_execucao ORDER BY em DESC LIMIT 60)'),
  ]);
  console.log(JSON.stringify({ acao: 'espelho-comparar', ok: true, origem, diferencas: dif.total, demandas: base.demandas.length }));
  return { em, origem, diferencas: dif.total, detalhe };
}

async function espelhoUltima(db) {
  try {
    await espelhoTabelas(db);
    const r = await db.prepare('SELECT em, origem, diferencas, detalhe FROM espelho_execucao ORDER BY em DESC LIMIT 1').first();
    if (!r) return null;
    let detalhe = {}; try { detalhe = JSON.parse(r.detalhe); } catch (_) {}
    return { em: r.em, origem: r.origem, diferencas: r.diferencas, detalhe };
  } catch (_) { return null; }
}

/* ═══ A BASE LIDA E A BASE GRAVADA SAO A MESMA (10/12/2026) ═══════════════
 *
 * O DEFEITO: as rotas liam o CONTEUDO (`contents/<arquivo>?raw=`) e o `sha`
 * (`contents/<arquivo>`, ou o commit da ponta em `gravaTexto`) em pedidos
 * separados. O GitHub serve leituras de replicas, e a do conteudo podia vir
 * segundos atrasada: a conferencia de `conflito` passava (a base velha batia
 * com a da tela) e a gravacao, sobre o `sha` novo, apagava o que tinha
 * entrado no meio. Em 10/12/2026 um "dev atualiza" apagou uma demanda criada 5
 * segundos antes (AX-2341).
 *
 * A CORRECAO, num lugar so: dentro de uma requisicao, o primeiro pedido a um
 * arquivo le o `sha` dele, e todo conteudo sai do BLOB desse `sha` — que nao
 * muda, entao nao tem como vir atrasado. O `PUT` vai com esse `sha` e o
 * GitHub recusa se o arquivo andou; o `gravaTexto` confere o arquivo no commit
 * da ponta (`baseMudou`) e devolve conflito. Gravou: o `sha` novo passa a
 * valer; recusou: a proxima leitura busca o atual (as rotas que releem e
 * reaplicam continuam funcionando). Leitura com `ref=` e pasta passam direto. */
function ghFixo(cru) {
  let umaVez = null;   // { sha, buf }: o blob lido com `guarda: true`, entregue de novo UMA vez nesta requisicao
  const base = new Map();   // caminho -> metadados do arquivo (com o sha) lidos nesta requisicao
  const caminhoDe = (path) => {
    const m = /^contents\/([^?]+)(?:\?(.*))?$/.exec(String(path || ''));
    if (!m || /(^|&)ref=/.test(m[2] || '')) return '';
    return m[1];
  };
  const metaResp = (meta) => new Response(JSON.stringify(meta), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const gh = async (path, opts = {}) => {
    const cam = caminhoDe(path);
    const metodo = String(opts.method || 'GET').toUpperCase();
    if (!cam) return cru(path, opts);
    if (metodo === 'PUT' || metodo === 'DELETE') {
      const r = await cru(path, opts);
      if (!r.ok) { base.delete(cam); return r; }
      try {
        const j = await r.clone().json();
        if (j && j.content && j.content.sha) base.set(cam, Object.assign({}, base.get(cam) || {}, j.content, { content: '' }));
        else base.delete(cam);
      } catch (_) { base.delete(cam); }
      return r;
    }
    if (metodo !== 'GET') return cru(path, opts);
    let meta = base.get(cam);
    if (!meta) {
      const r = await cru('contents/' + cam);
      if (!r.ok) return r;
      const j = await r.json();
      if (!j || j.type !== 'file' || !j.sha) return metaResp(j);   // pasta: devolve como veio
      meta = j;
      base.set(cam, meta);
    }
    const accept = String(((opts.headers || {}).Accept) || '');
    if (/vnd\.github\.raw/.test(accept)) {
      /* O BLOB GUARDADO (`BLOB_MEMO`, AX-2740): so quem pede `memo: true` — a
         rota `dados` — le e guarda. O `typeof` deixa esta funcao rodar sozinha
         nas invariantes, onde a memoria nao existe. */
      /* `guarda: true` (gravacao em lote): a rota monta o corpo com esta leitura e
         logo em seguida le a base de novo para conferir. O sha e o mesmo, entao o
         conteudo tambem: a segunda leitura sai daqui, sem outra ida ao GitHub. */
      if (umaVez && umaVez.sha === meta.sha) {
        const b = umaVez.buf;
        umaVez = null;
        return new Response(b, { status: 200, headers: { 'Content-Type': 'application/vnd.github.raw; charset=utf-8' } });
      }
      if (opts.guarda === true) {
        const rg = await cru('git/blobs/' + meta.sha, { headers: { Accept: 'application/vnd.github.raw' } });
        if (!rg.ok) return rg;
        const bg = await rg.arrayBuffer();
        umaVez = { sha: meta.sha, buf: bg };
        return new Response(bg, { status: 200, headers: { 'Content-Type': 'application/vnd.github.raw; charset=utf-8' } });
      }
      const memo = opts.memo === true && typeof BLOB_MEMO !== 'undefined' ? BLOB_MEMO : null;
      if (memo && memo.has(meta.sha)) return blobResp(memo.get(meta.sha));
      const optsCru = Object.assign({}, opts, { headers: Object.assign({}, opts.headers || {}, { Accept: 'application/vnd.github.raw' }) });
      delete optsCru.memo;
      const r = await cru('git/blobs/' + meta.sha, optsCru);
      if (!memo || !r.ok) return r;
      const buf = await r.arrayBuffer();
      memo.clear();                // um blob so: o da versao atual
      memo.set(meta.sha, buf);
      return blobResp(buf);
    }
    return metaResp(meta);
  };
  gh.base = base;
  return gh;
}

/* ═══ O BLOB DA BASE FICA NA MEMORIA DO ISOLATE (24/12/2026, AX-2740) ═════
 *
 * Toda abertura de tela e toda releitura baixavam a base inteira do GitHub
 * (9,6 MB em 24/12/2026) — mesmo quando ela nao tinha mudado desde a leitura
 * anterior, no mesmo isolate, segundos antes.
 *
 * POR QUE E SEGURO: a chave e o `sha` do blob, que e o hash do proprio
 * conteudo. O mesmo `sha` nunca aponta para outro conteudo, entao nao existe
 * "cache velho": o `ghFixo` continua lendo o `sha` atual a cada requisicao, e
 * so o download do conteudo e poupado quando esse `sha` ja esta guardado.
 *
 * POR QUE NAO A CACHE API: `caches.default` nao guarda nada em `*.workers.dev`,
 * que e onde este Worker responde. KV tem teto de 1.000 gravacoes por dia no
 * plano Free. A memoria do isolate e gratuita e nao precisa de configuracao.
 *
 * A MEMORIA DO ISOLATE E DE 128 MB, e as rotas de gravacao ja usam boa parte
 * dela (corpo do publish + a base lida, as duas parseadas). Por isso:
 *   - um blob so (o da versao atual);
 *   - so a rota `dados` guarda e usa (`memo: true` no pedido);
 *   - qualquer outra rota, pedido grande ou cron SOLTA a memoria antes de
 *     trabalhar (`blobMemoSolta`), e a gravacao nunca divide o isolate com ele. */
const BLOB_MEMO = new Map();      // sha -> ArrayBuffer
function blobMemoSolta() { BLOB_MEMO.clear(); }
/* Copia a cada resposta: o mesmo ArrayBuffer nao e entregue a dois corpos. */
function blobResp(buf) {
  return new Response(buf.slice(0), { status: 200, headers: { 'Content-Type': 'application/vnd.github.raw; charset=utf-8' } });
}

/* ═══ A VERSAO DA BASE, SEM A BASE (24/12/2026, AX-2740) ══════════════════
 *
 * A releitura de 30 s de cada aba (`conferirServidor` no app, `adminCheckUpdates`
 * no admin) baixava a base inteira so para comparar `atualizado_em`. Agora ela
 * pergunta antes a rota `versao`, que devolve so o `sha` do arquivo, e so baixa
 * a base quando ele mudou.
 *
 * O `sha` fica guardado VERSAO_MEMO_MS no isolate: com o time inteiro com abas
 * abertas, a pergunta vira uma chamada ao GitHub a cada 10 s, e nao uma por aba
 * (a cota de 5.000/h e dividida com o `gh` da conta CapFernando). O atraso maximo
 * para uma aba ver a alteracao de outra pessoa sobe 10 s; a gravacao de quem
 * esta na tela nao passa por aqui (ela rele pela rota `dados`). */
const VERSAO_MEMO = { sha: '', em: 0 };
const VERSAO_MEMO_MS = 10000;

function ghCliente(env) {
  const nome = env.DATA_REPO || REPO_NAME_PADRAO;
  return ghFixo((path, opts = {}) => fetch('https://api.github.com/repos/' + REPO_OWNER + '/' + nome + (path ? '/' + path : ''), {
    ...opts,
    headers: { Authorization: 'token ' + env.GH_TOKEN, Accept: 'application/vnd.github.v3+json', 'User-Agent': 'audax-roadmap-worker', ...(opts.headers || {}) },
  }));
}

/* Junta duas trilhas sem repetir evento: a mesma entrada pode chegar pela copia
   e pela gravacao dupla. A chave e quando, quem e de onde. */
function mesclaHist(a, b) {
  const vistos = new Set(), fora = [];
  (Array.isArray(a) ? a : []).concat(Array.isArray(b) ? b : []).forEach(e => {
    if (!e || typeof e !== 'object') return;
    const k = String(e.em || '') + '|' + String(e.quem || '') + '|' + String(e.origem || '');
    if (vistos.has(k)) return;
    vistos.add(k); fora.push(e);
  });
  fora.sort((x, y) => String(x.em || '').localeCompare(String(y.em || '')));
  return fora.slice(-HIST_MAX);
}

let _criouHistorico = false;
async function historicoTabela(db) {
  if (_criouHistorico) return;
  /* O INDICE EM `atualizado_em` (19/11/2026) e o que faz a leitura incremental
     (`historico` com `desde`) ler so as linhas que mudaram, e nao a tabela. */
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS historico_demanda ' +
      '(id TEXT PRIMARY KEY, hist TEXT NOT NULL, atualizado_em TEXT)'),
    db.prepare('CREATE INDEX IF NOT EXISTS historico_demanda_atualizado ON historico_demanda (atualizado_em)'),
  ]);
  _criouHistorico = true;
}

/** Acrescenta entradas (`[{id, entrada}]` ou `{id: [entradas]}`) a trilha de
 *  cada demanda no D1. Le so as linhas das demandas tocadas. */
async function guardaHistorico(env, novos) {
  const db = env && env.POKER_DB;
  if (!db) return 0;
  const porId = new Map();
  if (Array.isArray(novos)) {
    novos.forEach(x => {
      if (!x || !x.id || !x.entrada) return;
      if (!porId.has(x.id)) porId.set(x.id, []);
      porId.get(x.id).push(x.entrada);
    });
  } else if (novos && typeof novos === 'object') {
    Object.keys(novos).forEach(id => { if (id && Array.isArray(novos[id])) porId.set(id, novos[id]); });
  }
  if (!porId.size) return 0;
  await historicoTabela(db);
  const ids = [...porId.keys()];
  const atuais = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const lote = ids.slice(i, i + 50);
    const r = await db.prepare('SELECT id, hist FROM historico_demanda WHERE id IN (' +
      lote.map(() => '?').join(',') + ')').bind(...lote).all();
    ((r && r.results) || []).forEach(x => atuais.set(x.id, x.hist));
  }
  const agora = new Date().toISOString();
  const stmts = ids.map(id => {
    let ant = [];
    try { ant = JSON.parse(atuais.get(id) || '[]'); } catch (_) { ant = []; }
    return db.prepare('INSERT INTO historico_demanda (id, hist, atualizado_em) VALUES (?, ?, ?) ' +
      'ON CONFLICT(id) DO UPDATE SET hist = excluded.hist, atualizado_em = excluded.atualizado_em')
      .bind(id, JSON.stringify(mesclaHist(ant, porId.get(id))), agora);
  });
  for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100));
  return ids.length;
}

// ─── EXIGENCIA DE PAPEL ───────────────────────────────────────────────
// Quatro rotas repetiam este trecho: chamar identifica, conferir o papel na mao e
// montar a resposta 403. E exatamente a regra que quebrou tres vezes nesta sessao
// — anexo, planejamento e planning poker —, sempre porque uma copia foi corrigida
// e as outras nao.
//
// Devolve { ident } quando passa, ou { recusa } com a resposta pronta. Quem chama
// nao decide mais o texto nem o status: um lugar erra ou acerta para todos.
async function exigePapel(env, body, papeis, headers) {
  const ident = await identifica(env, body);
  /* SESSAO VENCIDA E 401, NAO 403 (AX-2751, 27/12/2026). Com o token vencido
     estas 25 rotas respondiam 403 "sem_permissao", e a tela nao levava ao
     login: a pessoa seguia clicando e nada gravava. 401 `sessao` e o que o
     `vigiaSessao` do app reconhece. So quando o BANCO CONFIRMA que o token
     nao vale mais: uma falha do D1 continua no caminho de antes, para um
     soluco do banco nao derrubar a sessao de todo mundo. Papel errado com
     sessao valida segue 403. */
  if (!ident && await sessaoVencida(env, body)) {
    return { recusa: json({ error: 'sessao',
      detail: 'Sua sessão expirou. Entre de novo; o que você fez na tela fica guardado.' }, 401, headers) };
  }
  if (!ident || !papeis.includes(ident.papel)) {
    return { recusa: json({ error: 'sem_permissao',
      detail: 'Informe token de sessao ou a senha de ' +
              (papeis.includes('dev') ? 'dev' : 'admin') + '.' }, 403, headers) };
  }
  return { ident };
}


// ─── UMA FONTE DE VERDADE PARA A ETAPA ────────────────────────────────
// A base tinha DUAS maquinas de estado: `status_planejamento` (backlog, planning,
// planejado, em_andamento, validacao, concluido, negada) e o legado `status`
// (recebida, estimada, iniciada, concluida, negada). Elas divergiam em 91 dos 201
// registros — na maioria concluida ainda marcada como "iniciada", campo abandonado.
//
// Havia um caso pior, e esse corrompia decisao: AX-021 e AX-023 estavam negadas
// APENAS no campo legado, com status_planejamento vazio. A API derivava backlog
// para elas, ou seja, demanda recusada contada como fila de entrada.
//
// Agora `status_planejamento` e a fonte e `status` e SEMPRE derivado dela, em todas
// as portas de gravacao. O campo continua existindo porque 5 telas o leem; remover
// exigiria varrer todas, e nao se troca um problema de dado por um de tela no mesmo
// passo. Mas ele nao pode mais contradizer a etapa: quem grava nao escolhe o valor.
/* VALIDACAO DA AREA NO MAPA (22/12/2026): faltava, e a rota `qa-mover` recusava
   o Aprovado da Analise QA para a area com "Informe a etapa de destino" — a
   etapa existia em toda tela (`STATUS_DEV`, dev.html), menos aqui. */
const SP_PARA_STATUS = {
  backlog: 'recebida', levantar_req: 'recebida', planning: 'estimada',
  planejado: 'estimada', em_andamento: 'iniciada', analise_qa: 'iniciada', validacao_area: 'iniciada', validacao: 'iniciada',
  release: 'iniciada', teste_release: 'iniciada', concluido: 'concluida', negada: 'negada',
};

// Volta do `status` para a etapa, escolhendo sempre a MENOS AVANCADA quando duas
// etapas compartilham o mesmo status. Sentido unico: assim o preenchimento nunca
// inventa progresso — no maximo subestima, e quem olha o quadro corrige.
//
// Foi o cuidado que faltou na vez em que adivinhar deixou duas negadas
// invisiveis: ali o chute promovia a demanda para um estado que ela nao tinha.
// `negada` e `concluida` sao mao unica de verdade (uma etapa cada), entao nao ha
// o que escolher.
const STATUS_PARA_SP = {
  recebida: 'backlog',       // ou levantar_req — backlog e o menos avancado
  estimada: 'planning',      // ou planejado
  iniciada: 'em_andamento',  // ou validacao
  concluida: 'concluido',
  negada: 'negada',
};

// Alinha `status` a etapa em todas as demandas do payload. Devolve quantas ajustou.
//
// E preenche a ETAPA VAZIA. Duas demandas na base estavam com
// `status_planejamento` em branco (AX-127 e AX-211): elas nao entram em coluna
// nenhuma do Kanban, escapam de toda regra ancorada na etapa — inclusive a que
// exige responsavel e a que carimba o mes — e nao aparecem em relatorio por
// etapa. Ficar invisivel e pior que ficar na coluna errada: na coluna errada
// alguem ve e move.
/* Etapas em que a demanda JA FOI ALOCADA a alguem — e daqui em diante que o ponto
   conta como planejado. Backlog e Planning nao: ali ainda se discute se a demanda
   entra, e contar como plano infla o compromisso com o que pode nem ser feito.
   A mesma lista vive em capacidade.js, para as telas; aqui ela e repetida porque o
   Worker nao carrega os scripts do site, e nao por escolha. */
/* O PISO DE PONTUACAO. Demanda alocada sem tamanho nao entra em nenhuma conta de
   planejado x entregue, e era assim que 904 pontos ficaram invisiveis. Tres e a
   carta que o time usa para o que sai em ate duas horas. */
const PONTOS_PADRAO = 3;

const ETAPAS_ALOCADA = ['planejado', 'em_andamento', 'analise_qa', 'validacao_area',
                        'validacao', 'release', 'teste_release', 'concluido'];

function normalizaEstados(data) {
  if (!data || !Array.isArray(data.melhorias)) return 0;
  let n = 0;
  for (const m of data.melhorias) {
    if (!m) continue;
    /* EPICO SEM PONTOS NEM HORAS PROPRIOS (08/12/2026): o tamanho dele e a soma
       das subtasks, lida na hora (`VINCULO.somaEpico`). Gravado aqui, contaria
       duas vezes no ranking, na capacidade e no deck. */
    if (m.epico === true) {
      for (const k of ['poker_pontos', 'pontos_planejados', 'horas_realizadas']) {
        if (m[k] !== null && m[k] !== undefined) { m[k] = null; n += 1; }
      }
    }
    let sp = String(m.status_planejamento || '').trim();
    if (!sp) {
      const deduzida = STATUS_PARA_SP[String(m.status || '').trim()];
      if (deduzida) { m.status_planejamento = deduzida; sp = deduzida; n += 1; }
    }
    /* TODA CONCLUSAO TEM DATA DE ENTREGA DO DEV.

       O prazo do dev termina quando ele entrega. Quem passa pela validacao ganha
       `entregue_em` no caminho; quem e concluido DIRETO de "em andamento" nao
       ganhava nada, e a conta caia em `concluido_em` por deducao.

       O numero era o mesmo — o furo era outro: essa demanda, se fosse reaberta e
       mandada para validacao depois, receberia `entregue_em` com a data DAQUELE
       dia, e o atraso do dev pioraria retroativamente por causa de um passo do
       PM/PO. Gravando aqui, no servidor, a primeira entrega fica registrada
       qualquer que seja a tela ou a rota que concluiu.

       `concluido_em` e a melhor informacao que existe nesse caso: a conclusao E o
       fim do trabalho de quem fez. */
    if (sp === 'concluido' && !String(m.entregue_em || '').trim()) {
      const ce = String(m.concluido_em || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(ce)) { m.entregue_em = ce; n += 1; }
    }

    /* OS PONTOS PROMETIDOS FICAM CONGELADOS NA ALOCACAO.

       A REPONTUACAO ACONTECE: na base, AX-088 foi de 34 para 55, AX-180 de 55
       para 34 e AX-200 de 2 para 8, todas pelo painel. Ler `poker_pontos` no
       fechamento do mes faria a repontuacao REESCREVER O PASSADO — voce prometeu
       34 ao dev, corrigiu para 55 depois de ver o tamanho real, e o relatorio
       passaria a dizer que voce havia prometido 55 desde o inicio. O cruzamento
       planejado x entregue deixaria de medir compromisso e passaria a medir a
       ultima edicao.

       CARIMBADO AQUI, NO SERVIDOR, e nao na tela: a demanda entra em Planejado
       pelo Gantt, pelo admin e pela API, e a terceira tela e sempre a que
       esquece. Mesmo motivo do `entregue_em` acima.

       PONTUACAO RETROATIVA NAO ENTRA. As 77 demandas pontuadas depois de
       concluidas (`poker_retroativo`) nunca tiveram plano: carimba-las faria o
       planejado do mes passado aparecer perfeito por construcao — o mesmo
       defeito que a conclusao retroativa causava no prazo.

       E O CAMPO SO NASCE UMA VEZ. `!m.pontos_planejados` e a trava: sem ela, cada
       gravacao reescreveria o carimbo com o tamanho corrente, e o congelamento
       nao existiria. */
    /* DEMANDA QUE CHEGA A PLANEJADO SEM PONTO RECEBE 3.

       Decisao do PM/PO, depois de uma varredura que pontuou 52 demandas alocadas
       sem pontuacao — 904 pontos que estavam invisiveis no cruzamento planejado x
       entregue. O buraco nao era de calculo: era de cadastro, e se repetia toda
       semana. O padrao fecha o buraco na hora em que ele se abre.

       TRES, PORQUE E O PISO DO BARALHO PARA TRABALHO REAL. E a carta que o time
       usa para o que sai em ate duas horas — a mediana das 29 demandas nessa faixa.

       SO A PARTIR DE PLANEJADO. Backlog, levantar_req e planning ficam de fora de
       proposito: e na reuniao de Planning que o tamanho e decidido, e carimbar 3
       antes dela tiraria da mesa justamente o que ela existe para fazer. Ideia que
       nao foi planejada nao precisa de tamanho.

       O VALOR NAO SE FIXA. `poker_pontos` continua editavel: a reuniao pode dizer
       13, e o carimbo de `pontos_planejados` logo abaixo congela o que estiver
       valendo quando a demanda for alocada. O padrao preenche um vazio, nao decide
       nada.

       O QUE ISSO CUSTA, dito por escrito porque nao esta em lugar nenhum na base:
       gravado sem marca, um 3 do padrao fica indistinguivel de um 3 que o time
       votou. A varredura acima usou a distincao entre "o time disse" e "ninguem
       disse" para calibrar as escadas; a proxima nao vai ter como. Foi decisao
       consciente do PM/PO (opcao "3 fixo", contra a alternativa de marcar e pedir
       confirmacao no Planning), e a alternativa segue barata de fazer: um campo
       `poker_padrao` aqui e um sinal na tela. */
    /* DEMANDA APOSENTADA NAO RECEBE NADA. `oculto` e `mesclado_em` sao as duas
       formas de retirar uma demanda de circulacao, e todo o resto da ferramenta
       (`prazo.js`, `capacidade.js`, cada tela) as ignora pelo mesmo par. A AX-270,
       criada por engano num teste de API e ocultada, ganharia 3 pontos aqui — sem
       efeito em relatorio nenhum, porque ela ja esta fora de todos, mas carimbar o
       que foi aposentado e como a base junta lixo que ninguem sabe explicar depois. */
    if (ETAPAS_ALOCADA.includes(sp) && !(Number(m.poker_pontos) > 0) &&
        !m.oculto && !m.mesclado_em && m.epico !== true) {
      m.poker_pontos = PONTOS_PADRAO;
      n += 1;
    }
    if (ETAPAS_ALOCADA.includes(sp) && !m.poker_retroativo && m.epico !== true &&
        !(Number(m.pontos_planejados) > 0)) {
      const pt = Number(m.poker_pontos);
      if (Number.isFinite(pt) && pt > 0) { m.pontos_planejados = pt; n += 1; }
    }
    const esperado = SP_PARA_STATUS[sp];
    if (!esperado) continue;
    if (m.status !== esperado) { m.status = esperado; n += 1; }
  }
  return n;
}


// ─── ATRASO, DERIVADO NO SERVIDOR ─────────────────────────────────────
// A API entregava `aguardando_validacao` e `concluida` como derivados, mas nada
// sobre prazo — e prazo vencido invisivel e o que faz a demanda morrer sem
// ninguem cobrar. Hoje sao 15 ativas vencidas na base.
//
// Regra: tem data de entrega, a data ja passou, a etapa nao e concluido nem
// negada, e a demanda NAO esta pausada. Pausada nao atrasa: o prazo esta suspenso
// por dependencia externa, e contar como atraso faria o vermelho perder o sentido
// para as que dependem do time — e a mesma regra que as telas ja aplicam.
//
// O FUSO importa aqui, e e o tipo de detalhe que passa despercebido: o Worker roda
// em UTC e o Brasil e UTC-3. Usando a data do servidor, das 21h a meia-noite
// "hoje" ja seria amanha, e uma demanda que vence HOJE apareceria vencida tres
// horas antes de o dia acabar para quem esta olhando a tela.
function hojeBR() {
  try {
    // en-CA da o formato AAAA-MM-DD, que compara como string sem converter nada.
    return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  } catch (_) {
    // Runtime sem base de fusos: aproxima subtraindo 3h do UTC. Pior que o Intl,
    // melhor que errar o dia inteiro.
    return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  }
}

/* ═══ OS BIs IMPACTADOS, HIGIENIZADOS NA ENTRADA ═══════════════════════════
 *
 * O WORKER NAO IMPORTA O `bis.js` — ele nao importa modulo nenhum, por decisao
 * de arquitetura (ver o cabecalho deste arquivo). A regra e DUPLICADA aqui e
 * conferida por invariante que roda as duas lado a lado.
 *
 * A LIMPEZA ACONTECE NA ENTRADA, como a de titulo: o nome do BI vai para a tela
 * do Admin, para a sala do Planning e para relatorio. Texto vindo de fora nao
 * entra cru em lugar nenhum desta base desde o "<img src=x onerror=...>" no
 * titulo, e um campo novo nao abre a porta de novo.
 */
const BI_MAX_NOME = 80;
const BI_MAX_POR_DEMANDA = 20;
function bisDaDemanda(m) {
  let bruto = (m || {}).bis_impactados;
  if (typeof bruto === 'string') bruto = bruto.split(/[;,]/);
  if (!Array.isArray(bruto)) return [];
  const vistos = new Set();
  const fora = [];
  for (const x of bruto) {
    const nome = limpaTexto(String(x == null ? '' : x).replace(/\s+/g, ' ').trim(),
                            BI_MAX_NOME);
    if (!nome) continue;
    const k = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (vistos.has(k)) continue;
    vistos.add(k);
    fora.push(nome);
    if (fora.length >= BI_MAX_POR_DEMANDA) break;
  }
  return fora;
}

/* ═══ LINKS DE REFERENCIA ══════════════════════════════════════════════════
 *
 * Copia de `referencia.js` — o Worker nao importa modulo nenhum, e ha
 * invariante rodando as duas lado a lado, como em `bisDaDemanda`.
 *
 * SO `http` E `https`. O link vira `<a href>` em tres telas, e
 * `javascript:...` num href e execucao de script na origem de quem abriu.
 * Esta base ja teve XSS por texto vindo de fora — o `<img src=x onerror=...>`
 * no titulo, que rodava no navegador do Admin, onde a credencial vive. Um
 * campo que e href por natureza nao pode nascer sem essa regra, e a regra tem
 * de valer NA ENTRADA: limpar so na tela deixaria o dado sujo gravado,
 * esperando a primeira tela que esquecesse de limpar.
 */
const REF_MAX = 20, REF_DESC = 120, REF_URL = 500;
function refUrl(v) {
  let s = String(v == null ? '' : v).trim().slice(0, REF_URL);
  if (!s) return '';
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) s = 'https://' + s;
  const esquema = (/^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(s) || [, ''])[1].toLowerCase();
  if (esquema !== 'http' && esquema !== 'https') return '';
  try {
    const u = new URL(s);
    if (!u.hostname || u.hostname.indexOf('.') < 0) return '';
    return u.href.slice(0, REF_URL);
  } catch (_) { return ''; }
}
function linksDaDemanda(m) {
  const bruto = (m || {}).links;
  if (!Array.isArray(bruto)) return [];
  const vistos = new Set();
  const fora = [];
  for (const x of bruto) {
    if (!x || typeof x !== 'object') continue;
    const url = refUrl(x.url || x.link);
    if (!url || vistos.has(url)) continue;
    vistos.add(url);
    let desc = limpaTexto(String(x.descricao || x.titulo || '').replace(/\s+/g, ' '), REF_DESC);
    if (!desc) { try { desc = new URL(url).hostname.replace(/^www\./, ''); } catch (_) { desc = ''; } }
    fora.push({ descricao: desc, url });
    if (fora.length >= REF_MAX) break;
  }
  return fora;
}

/* ═══ ANEXOS PENDURADOS PELA API ═══════════════════════════════════════════
 *
 * "Permitir a insercao de arquivos pdf e imagens nos anexos via api."
 *
 * O FORMATO JA ERA ACEITO — `anexo-subir` recebe pdf, jpg, png, gif, webp e
 * mais uma duzia. O que faltava era o ELO: aquela rota joga o arquivo no R2 e
 * devolve `{ chave, nome, tipo, tamanho }`, e nenhuma rota de escrita aceitava
 * essa referencia. Subia o arquivo e nao dava para liga-lo a demanda.
 *
 * SO A REFERENCIA ENTRA, nunca o conteudo. Anexo inline em base64 dentro do
 * JSON foi o que fez a base chegar a 1,53 MB de 1,64 MB — 93% do peso, baixado
 * inteiro em toda leitura. A chave aponta para o R2 e fica.
 *
 * A CHAVE TEM DE TER A FORMA QUE O `anexo-subir` GERA. Caminho livre aqui
 * deixaria o chamador apontar para qualquer objeto do bucket.
 */
function anexosDoPedido(bruto) {
  if (!Array.isArray(bruto)) return [];
  const vistos = new Set();
  const fora = [];
  for (const x of bruto) {
    if (!x || typeof x !== 'object') continue;
    const chave = String(x.chave || '').trim();
    if (!/^a\/[a-z0-9-]+$/.test(chave) || vistos.has(chave)) continue;
    vistos.add(chave);
    fora.push({
      chave,
      nome: limpaTexto(x.nome, 160) || 'anexo',
      tipo: limpaTexto(x.tipo, 120),
      tamanho: Number(x.tamanho) > 0 ? Math.round(Number(x.tamanho)) : 0,
    });
    if (fora.length >= 20) break;
  }
  return fora;
}

/* ═══ SUBTAREFAS COM INICIO E FIM ══════════════════════════════════════════
 *
 * "Permitir criar subtarefas com data de inicio e data fim."
 *
 * O passo nasceu com UMA data (`data`, "prevista ou de conclusao") e a base
 * esta cheia dela. `data` NAO foi renomeada: a leitura compartilhada
 * (`subtarefa.js`) continua aceitando-a e a trata como FIM quando o fim nao
 * veio. Trocar o nome do campo apagaria a data de toda subtarefa ja gravada,
 * em silencio.
 *
 * O WORKER NAO IMPORTA MODULO — a regra e duplicada aqui e conferida por
 * invariante que roda as duas lado a lado, como em `bisDaDemanda`.
 *
 * DATA INVALIDA VIRA VAZIO, e nao data pela metade: "15/09" gravado num campo
 * de data quebra toda comparacao depois, e e mais facil de achar quando some
 * do que quando fica.
 */
const SUB_MAX = 50;
const SUB_TITULO = 140;
function subtarefasDoPedido(bruto) {
  if (!Array.isArray(bruto)) return [];
  const dia = (v) => {
    const s = String(v == null ? '' : v).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
  };
  const fora = [];
  for (const x of bruto) {
    if (!x || typeof x !== 'object') continue;
    const titulo = limpaTexto(x.titulo, SUB_TITULO);
    if (!titulo) continue;
    const inicio = dia(x.inicio);
    const fim = dia(x.fim) || dia(x.data);
    fora.push({
      titulo,
      inicio,
      fim,
      // `data` continua sendo gravada para a base seguir uniforme: o que ja
      // existe tem o campo, e o que nasce agora tambem.
      data: fim,
      feita: x.feita === true,
      // `''` e nao `0`: a diferenca entre "nao lancei" e "lancei zero" e a
      // mesma que `semPontuacao` guarda — ver `subtarefa.js`.
      horas: (x.horas === 0 || x.horas) && Number.isFinite(Number(x.horas))
        ? String(Number(x.horas)) : '',
    });
    if (fora.length >= SUB_MAX) break;
  }
  return fora;
}

/* Aplica a limpeza em TODA demanda do payload, nas duas rotas de gravacao.
   Sem isto, a higiene existiria so na leitura — e o dado sujo ja estaria
   gravado, esperando a primeira tela que o lesse por outro caminho. */
function limpaBis(data) {
  if (!data || !Array.isArray(data.melhorias)) return 0;
  let n = 0;
  for (const m of data.melhorias) {
    if (!m) continue;
    if (m.bis_impactados === undefined) continue;
    const antes = JSON.stringify(m.bis_impactados);
    m.bis_impactados = bisDaDemanda(m);
    if (JSON.stringify(m.bis_impactados) !== antes) n += 1;
  }
  return n;
}

/* ═══ O CARIMBO DA VALIDACAO DA AREA ═══════════════════════════════════════
 *
 * "Preciso de um contador de tempo (dias) que a demanda esta nessa etapa."
 *
 * O CARIMBO E DO SERVIDOR, e nao do formulario, pela mesma razao de
 * `entregue_em`, `validado_em` e `producao_em`: data que a tela manda e data
 * que uma aba desatualizada pode reescrever. Aqui ela nasce da TRANSICAO, que
 * so o servidor ve — ele tem o antes e o depois na mesma funcao.
 *
 * SAIR DA ETAPA LIMPA O CARIMBO. Sem isso, uma demanda que foi para a area em
 * marco, voltou e foi de novo em outubro mostraria "220 dias na area" — e o
 * numero existe justamente para ser cobrado de alguem.
 *
 * REENTRAR RECARIMBA. E a mesma regra do `entregue_em` ("se a validacao
 * reprovou e o dev entregou de novo, e a ENTREGA QUE PASSOU que encerra o
 * prazo"): o que se mede e a espera ATUAL, e nao a soma das esperas.
 *
 * QUEM JA ESTAVA LA NAO E RECARIMBADO — senao toda gravacao de qualquer outro
 * campo zeraria o contador, e ele nunca passaria de zero.
 */
function carimbaAreaValidacao(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return 0;
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const hoje = hojeBR();
  let n = 0;
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antes.get(m.id);
    /* A PRIMEIRA IDA PARA VALIDACAO (05/11/2026). "So conta entregue apos
       aprovacao PM/PO; para sprint deve considerar a partir do momento que o
       dev coloca em validacao da area ou validacao PM/PO." E reentrega conta
       uma unica entrega, na primeira ida. Por isso um carimbo proprio, gravado
       UMA VEZ e nunca mais trocado: o `entregue_em` recarimba a cada reentrega
       (ele encerra o prazo) e o `validacao_area_em` some ao sair da area.
       Vale o do servidor; sem ele, aceita a data valida que veio (a carga
       retroativa pelo historico); sem nenhuma, nasce hoje ao entrar. */
    const naValidacao = ['analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release'].includes(String(m.status_planejamento || ''));
    const pvServ = velha && /^\d{4}-\d{2}-\d{2}/.test(String(velha.primeira_validacao_em || ''))
      ? String(velha.primeira_validacao_em).slice(0, 10) : '';
    const pvVeio = /^\d{4}-\d{2}-\d{2}/.test(String(m.primeira_validacao_em || ''))
      ? String(m.primeira_validacao_em).slice(0, 10) : '';
    if (pvServ) m.primeira_validacao_em = pvServ;
    else if (pvVeio) m.primeira_validacao_em = pvVeio;
    else if (naValidacao) { m.primeira_validacao_em = hoje; n += 1; }
    else if ('primeira_validacao_em' in m) delete m.primeira_validacao_em;
    const agoraNaArea = String(m.status_planejamento || '') === 'validacao_area';
    const estavaNaArea = !!velha && String(velha.status_planejamento || '') === 'validacao_area';
    if (agoraNaArea && estavaNaArea) {
      /* Continua la: vale o carimbo DO SERVIDOR, e nao o que veio no corpo. As
         telas remontam a demanda por lista fechada de campos — sem esta linha,
         salvar um texto pela aba Dados apagaria o contador. */
      m.validacao_area_em = (velha && velha.validacao_area_em) || hoje;
      continue;
    }
    if (agoraNaArea) { m.validacao_area_em = hoje; n += 1; continue; }
    if (m.validacao_area_em) { m.validacao_area_em = ''; n += 1; }
  }
  return n;
}

/* ═══ DEVOLVIDA PELA AREA DEPOIS DA SPRINT: ENTRA NA ATUAL, COMO ATRASO ════
 *
 * "A partir do momento que a task entrar em validacao da area nao devera ser
 *  mais contabilizada no fechamento da sprint (caso ela volte para o dev — Em
 *  andamento devera voltar a fazer parte da sprint e caso volte ja na proxima
 *  sprint, entra como atraso)." (05/11/2026)
 *
 * O placar ja tira da conta quem esta na area (`SPRINTPO.naArea`). Aqui fica a
 * outra metade, que so o servidor ve — a TRANSICAO area -> Em andamento:
 * - a sprint da demanda ainda corre (ou e futura): nada, ela volta a contar
 *   sozinha porque a etapa voltou;
 * - a sprint ja acabou: vai para a sprint CORRENTE, e o passo entra no
 *   historico com `devolvida_area` — conta como pulo (o atraso) e mantem a
 *   demanda fora do placar da sprint de onde saiu (`SPRINTPO.saiuPelaArea`).
 *
 * POR QUE NO SERVIDOR: quem devolve e a area pelo Admin, o PM/PO ou o proprio
 * dev, por tres portas (publish, dev-publish e a API). E o repasse de sprint e
 * do PM/PO — o painel do dev nem pode mexer nela (`travaSprintDoPO`). Esta
 * regra e do sistema, e roda DEPOIS dessas travas.
 *
 * O CALENDARIO E O DE `sprint.js` (semana util do mes, feriado pulado),
 * repetido porque o Worker nao importa o modulo. Ha invariante comparando os
 * dois dia a dia. */
function feriadosSetW(data) {
  const fer = {};
  for (const f of (data && data.feriados) || []) {
    const d = String(f && typeof f === 'object' ? f.data : f || '').slice(0, 10);
    if (d) fer[d] = true;
  }
  return fer;
}
function sprintsDoMesW(ano, mes, fer) {
  if (!isFinite(ano) || !isFinite(mes) || mes < 1 || mes > 12) return [];
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const grupos = []; let chave = '';
  for (let d = 1; d <= ultimo; d++) {
    const dt = new Date(Date.UTC(ano, mes - 1, d));
    const dow = dt.getUTCDay();
    const iso = dt.toISOString().slice(0, 10);
    if (dow === 0 || dow === 6 || fer[iso]) continue;
    const k = segundaDaSemana(iso);
    if (k !== chave) { grupos.push([]); chave = k; }
    grupos[grupos.length - 1].push(iso);
  }
  return grupos.map((g, i) => ({ rotulo: 'S' + (i + 1) + '-' + String(mes).padStart(2, '0') + '-' + ano,
                                 de: g[0], ate: g[g.length - 1] }));
}
function sprintDaDataW(dia, fer) {
  const sp = sprintsDoMesW(+dia.slice(0, 4), +dia.slice(5, 7), fer);
  if (!sp.length) return '';
  for (const x of sp) if (dia >= x.de && dia <= x.ate) return x.rotulo;
  for (const x of sp) if (x.de > dia) return x.rotulo;
  return sp[sp.length - 1].rotulo;
}
function fimDaSprintW(rotulo, fer) {
  const r = String(rotulo || '');
  if (!/^S[1-5]-(0[1-9]|1[0-2])-\d{4}$/.test(r)) return '';
  const x = sprintsDoMesW(+r.slice(6, 10), +r.slice(3, 5), fer).find(y => y.rotulo === r);
  return x ? x.ate : '';
}
/* ═══ REABERTA DEPOIS DO FECHAMENTO: "S2-12 FORA DO PRAZO" (14/12/2026) ═════
 *
 * "Caso alguma demanda volte e precise ser encerrada novamente ja com sprint
 *  fechada, crie a mesma sprint de forma flutuante, S2-12 fora do prazo."
 *
 * A demanda que estava ENTREGUE (validada ou em validacao) na foto de uma sprint
 * fechada e volta para uma etapa aberta — devolvida pela area, pelo PM/PO ou
 * reaberta pelo dev, por qualquer das tres portas — ganha o registro
 * `reaberta_fora_do_prazo: { sprint, em, por, de, vezes }`:
 *   - a sprint fechada nao muda (a foto segura o numero);
 *   - ela vai para o QUADRO da sprint corrente, para o dev a ver e trabalhar,
 *     mas NAO entra na conta de sprint nenhuma (sprint.js, `contaNaSprint` e
 *     `situacaoNaSprint`) — antes ela entrava na seguinte "como atraso" e
 *     derrubava a semana de quem nao a tinha;
 *   - a conta dela e a da sprint flutuante "<sprint> fora do prazo"
 *     (sprint.js, `placarForaDoPrazo`): reabertas x reentregues.
 * Reaberta de novo, so soma `vezes`. O registro e do servidor: o envio que o
 * omite (tela que remonta a demanda por lista de campos) recebe de volta.
 * Roda ANTES de `rolaDevolvidaDaArea`, que entao ja a encontra na corrente. */
const ETAPAS_ENTREGUES_FP = ['analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release', 'concluido'];
function sprintEntregueNaFotoW(servidor, id) {
  let achou = '';
  for (const s of (servidor && servidor.sprints) || []) {
    if (!s || !String(s.em || '').trim() || !s.foto || !s.foto.itens) continue;
    const k = s.foto.itens[id];
    if ((k === 'v' || k === 'a') && (!achou || chaveSprintW(s.rotulo) > chaveSprintW(achou))) achou = String(s.rotulo);
  }
  return achou;
}
function marcaReabertaForaDoPrazo(recebido, servidor, hoje, quem) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const dia = String(hoje || hojeBR()).slice(0, 10);
  const fer = feriadosSetW(servidor && servidor.feriados ? servidor : recebido);
  const corrente = sprintDaDataW(dia, fer);
  const fechadas = fechadasNoServidor(servidor);
  const marcadas = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antes.get(m.id);
    const en = String(m.status_planejamento || '');
    const aberta = !!en && !ETAPAS_ENTREGUES_FP.includes(en) && en !== 'negada';
    const veio = m.reaberta_fora_do_prazo;
    // O registro e do servidor: nao se apaga nem se troca por envio.
    if (velha && velha.reaberta_fora_do_prazo && typeof velha.reaberta_fora_do_prazo === 'object') m.reaberta_fora_do_prazo = velha.reaberta_fora_do_prazo;
    else if (veio !== undefined) delete m.reaberta_fora_do_prazo;
    if (!velha) continue;
    const ea = String(velha.status_planejamento || '');
    /* MARCADA A MAO: o PM/PO pode marcar quem ja tinha voltado antes desta
       regra — so se ela vale (entregue na foto daquela sprint e aberta hoje). */
    const manual = !m.reaberta_fora_do_prazo && veio && typeof veio === 'object' && aberta &&
                   sprintEntregueNaFotoW(servidor, m.id) === String(veio.sprint || '');
    if (!manual && (!ETAPAS_ENTREGUES_FP.includes(ea) || !aberta)) continue;
    const sp = sprintEntregueNaFotoW(servidor, m.id);
    if (!sp) continue;
    const prev = m.reaberta_fora_do_prazo && m.reaberta_fora_do_prazo.sprint === sp ? m.reaberta_fora_do_prazo : null;
    if (manual) m.reaberta_fora_do_prazo = { sprint: sp, em: dia, por: quem || '', de: 'marcada', vezes: 1, ultima_em: dia };
    else m.reaberta_fora_do_prazo = { sprint: sp, em: prev ? prev.em : dia, por: prev ? prev.por : (quem || ''), de: prev ? prev.de : ea,
                                      vezes: (prev && Number(prev.vezes) || 0) + 1, ultima_em: dia };
    const de = String(m.sprint_po || '').trim();
    if (corrente && !fechadas.has(corrente) && de !== corrente && (!de || fechadas.has(de))) {
      const h = Array.isArray(m.sprint_po_historico) ? m.sprint_po_historico.slice() : [];
      h.push({ sprint: corrente, de: de, em: dia, por: quem || 'Reaberta', reaberta_fora_do_prazo: sp,
               motivo: 'Reaberta depois do fechamento da ' + sp + (chaveSprintW(corrente) >= chaveSprintW('S5-12-2026') ? ': conta nesta sprint, em aberto ate ser entregue de novo.' : ': conta em ' + sp + ' fora do prazo, nao nesta sprint.') });
      m.sprint_po = corrente; m.sprint_po_em = dia; m.sprint_po_por = quem || 'Reaberta'; m.sprint_po_historico = h;
    }
    marcadas.push((m.codigo || m.id) + ': ' + sp + ' fora do prazo');
  }
  return marcadas;
}

/* FECHAR SEM FOTO E RECUSADO (14/12/2026). A tela em cache de antes da foto
 * fecharia a sprint sem ela, e o numero voltaria a andar. */
function fechouSemFoto(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.sprints)) return [];
  const antes = fechadasNoServidor(servidor);
  return recebido.sprints.filter(s => s && s.rotulo && String(s.em || '').trim() && !antes.has(String(s.rotulo)) &&
    !(s.foto && typeof s.foto === 'object' && s.foto.itens && typeof s.foto.itens === 'object')).map(s => String(s.rotulo));
}

function rolaDevolvidaDaArea(recebido, servidor, hoje) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const dia = String(hoje || hojeBR()).slice(0, 10);
  const fer = feriadosSetW(recebido.feriados ? recebido : servidor);
  const atual = sprintDaDataW(dia, fer);
  const fechadas = new Set(((recebido.sprints || (servidor && servidor.sprints)) || [])
    .filter(x => x && String(x.em || '').trim()).map(x => String(x.rotulo || '')));
  const rolou = [];
  if (!atual || fechadas.has(atual)) return rolou;
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antes.get(m.id);
    if (!velha || String(velha.status_planejamento || '') !== 'validacao_area') continue;
    if (String(m.status_planejamento || '') !== 'em_andamento') continue;
    const de = String(m.sprint_po || '').trim();
    if (!de || de === atual) continue;
    const fim = fimDaSprintW(de, fer);
    if (!fim || fim >= dia) continue;          // a sprint dela ainda corre (ou e futura)
    const h = Array.isArray(m.sprint_po_historico) ? m.sprint_po_historico.slice() : [];
    h.push({ sprint: atual, de: de, em: dia, por: 'Devolvida pela area', devolvida_area: true,
             motivo: 'Voltou da Validacao da area depois do fim da ' + de + ' — entra como atraso.' });
    m.sprint_po = atual;
    m.sprint_po_em = dia;
    m.sprint_po_por = 'Devolvida pela area';
    m.sprint_po_historico = h;
    rolou.push((m.codigo || m.id) + ': ' + de + ' -> ' + atual);
  }
  return rolou;
}

/* ═══ A AREA TEM CINCO DIAS UTEIS, E DEPOIS DISSO A DEMANDA SEGUE ══════════
 *
 * "Quando estiver em validacao da area, apos 5 dias uteis a demanda devera ir
 *  para validacao PM/PO."
 *
 * O contador ja existia e so olhava — `carimbaAreaValidacao`, logo acima, poe
 * `validacao_area_em` para a tela dizer "ha N dias na area". Um contador sem
 * consequencia e o mesmo que nao ter contador: o card fica la ate alguem
 * lembrar dele, e ninguem lembra.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * POR QUE O SERVIDOR, E POR QUE AQUI.
 *
 * NAO HA CRON NESTE WORKER. A promocao acontece na proxima gravacao que passar
 * por aqui — e passa muitas por dia —, o que significa que uma demanda pode
 * ficar algumas horas alem dos cinco dias. E o preco de nao ter agendador, e e
 * barato: o que a regra impede e o card esquecido por SEMANAS.
 *
 * E NAO PODE SER A TELA. `prazo.js` tem a mesma conta (`areaVenceu`) para
 * MOSTRAR o vencimento, e o comentario dela registra o motivo da separacao: as
 * telas nao carregam a lista de feriados, entao elas erram por um dia quando ha
 * feriado na janela. Tela que erra por um dia e um rotulo impreciso; tela que
 * MOVE o card errando por um dia sao duas telas discordando sobre onde a demanda
 * esta — que e o defeito que o `etapa-demanda.js` inteiro existe para nao deixar
 * acontecer de novo.
 *
 * RODA ANTES DE `carimbaAreaValidacao`, de proposito: a demanda sai da etapa
 * aqui, e e aquele passo que limpa o carimbo de quem saiu. Invertido, a demanda
 * promovida ficaria com `validacao_area_em` de uma etapa em que nao esta mais, e
 * a tela diria "ha 6 dias na area" para um card que esta no PM/PO.
 *
 * NAO MEXE EM `entregue_em`. A entrega ja aconteceu quando o dev mandou o card
 * para a area; esta funcao so avanca a fila. Carimbar aqui jogaria o ponto para
 * a sprint em que a area deixou o prazo estourar, que e o contrario do que a
 * regra retroativa de novembro decidiu (ver `capacidade.js`).
 *
 * `status` NAO E TOCADO porque o Worker nao mexe nesse campo em lugar nenhum —
 * `etapa-demanda.js` le `status_planejamento` primeiro e so cai no legado quando
 * o campo novo falta. Mexer num campo que nenhuma outra rota daqui escreve seria
 * a unica excecao, e excecao e o que diverge depois.
 */
/* ═══ EM APROVACAO DE REQUISITOS: O CASO DE USO NASCE NA ENTRADA ═══════════
 *
 * "Toda demanda que cair nessa etapa, o sistema devera gerar um fluxo de caso
 *  de uso para o usuario aprovar (por hora eu enviarei manual)."  (03/11/2026)
 *
 * A etapa e `levantar_req` (so o NOME mudou — ver `requisitos.js`). Aqui, e
 * nao na tela, porque a demanda chega nela por varias portas: Admin, Gantt,
 * o "tenho duvidas" do grill no painel dev, a API. O Worker e o unico ponto por
 * onde todas passam.
 *
 * SEM ESTADO ANTERIOR: a entrada se reconhece pelo proprio campo. Na etapa sem
 * `caso_uso` aberto -> abre um (a_enviar). Fora dela com um aberto -> fecha
 * (`saiu_em`). Voltar para a etapa depois abre um ciclo novo, guardando o
 * anterior em `ciclos_anteriores` — o que foi aprovado antes nao some.
 *
 * O TEXTO NAO E ESCRITO AQUI: a tela monta com os dados de agora e grava o que
 * foi ENVIADO. Impacto e urgencia sao normalizados aqui tambem — o que vier
 * fora das tres opcoes vira vazio, nao um quarto valor. */
const CASO_USO_ESTADOS = ['a_enviar', 'enviado', 'aprovado', 'ajustes'];
function normNivel(v, lista) {
  const s = String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return lista.find(x => x === s || x.slice(0, 3) === s.slice(0, 3)) || '';
}
function normImpacto(v)  { return normNivel(v, ['baixo', 'medio', 'alto']); }
function normUrgencia(v) { return normNivel(v, ['baixa', 'media', 'alta']); }

/* ═══ QUEM VOLTA PARA O BACKLOG PERDE A DATA DE INICIO (03/11/2026) ════════
 *
 * "Nao consigo voltar demanda p/ backlog, aparece que deu certo, porem a
 *  demanda nao retorna" — AX-878 e AX-879, de Planejado para Backlog.
 *
 * A gravacao entrou; quem desfazia era a LEITURA. Em `etapa-demanda.js`, Backlog
 * com `inicio` no passado e trabalho comecado (`gravada` devolve em_andamento —
 * regra de proposito, fixada nas invariantes). As duas guardavam o inicio de
 * quando estavam planejadas e continuavam desenhadas em Em andamento.
 *
 * Quem NASCE no Backlog ja perdia a data (`nascendoForaDoBacklog`); faltava quem
 * VOLTA. Fica aqui, ao lado do caso de uso, porque roda nas mesmas portas de
 * gravacao. Sem olhar a base: Backlog com inicio nunca e mostrado como Backlog,
 * entao tirar a data so faz a demanda aparecer onde foi posta. */
function tiraInicioDoBacklog(data) {
  if (!data || !Array.isArray(data.melhorias)) return 0;
  let n = 0;
  for (const m of data.melhorias) {
    if (m && m.status_planejamento === 'backlog' && String(m.inicio || '').trim()) {
      m.inicio = '';
      n += 1;
    }
  }
  return n;
}

/* ═══ TEMA DE DADOS LEVA A FLAG DADOS/BI (04/11/2026) ══════════════════════
 *
 * "Me garanta que tudo que for BI, a flag de BI esteja marcada." Havia 106
 * demandas nos temas de dados sem a flag — o filtro Dados/BI e o selo do card
 * deixavam de fora o trabalho da Marina, do Dan, do Jhonatan e do Jose.
 *
 * A regra e pelo TEMA, e nao pelo dev: quem e de dados tambem faz demanda de
 * outros temas (Encargos, Negativacao), e essas nao sao BI. O nome do tema
 * decide, e nao uma lista de ids, para um tema de dados novo ("BI - ...")
 * entrar sozinho. Dados/BI e Sales Ops sao exclusivos (`demanda-nova`), entao
 * marcar um desliga o outro. So LIGA, e demanda de outro tema com a flag
 * marcada a mao fica como esta.
 *
 * DESMARCAR A MAO VALE (09/12/2026): "nao esta sendo possivel editar uma task
 * desmarcando a flag Dados/BI". A regra religava a flag a cada gravacao. Quem
 * desmarca numa demanda marcada grava `dados_bi_desligado: true` (admin e
 * Axis), e a regra pula essa demanda; marcar de novo limpa o campo. */
/* O GITHUB RECUSOU A GRAVACAO PORQUE A BASE MUDOU DEPOIS DA LEITURA (`sha`
 * desatualizado): 409 com "does not match" ou "is at X but expected Y". E o
 * unico caso em que reler e gravar de novo resolve; qualquer outra falha sobe. */
const GRAVA_TENTATIVAS = 3;
/* A Conversa e escrita por varias pessoas ao mesmo tempo que a esteira grava: uma tentativa a mais. */
const GRAVA_TENTATIVAS_MSG = 4;
function conflitoDeSha(status, texto) {
  return status === 409 || /does not match|but expected/i.test(String(texto || ''));
}

const TEMA_DADOS_RE = /^\s*(BI\b|Data\s?bricks|Extra[cç][aã]o de dados|Banco de dados)/i;
function marcaDadosBiPorTema(data) {
  if (!data || !Array.isArray(data.melhorias) || !Array.isArray(data.temas)) return 0;
  const dados = new Set(data.temas.filter(t => t && TEMA_DADOS_RE.test(String(t.nome || ''))).map(t => t.id));
  let n = 0;
  for (const m of data.melhorias) {
    if (m && dados.has(m.tema_id) && m.dados_bi !== true && m.dados_bi_desligado !== true) {
      m.dados_bi = true;
      m.sales_ops = false;
      n += 1;
    }
  }
  return n;
}

function carimbaCasoDeUso(data, agora) {
  if (!data || !Array.isArray(data.melhorias)) return [];
  const quando = agora || new Date().toISOString();
  const abertos = [];
  for (const m of data.melhorias) {
    if (!m) continue;
    if (m.impacto !== undefined)  m.impacto  = normImpacto(m.impacto);
    if (m.urgencia !== undefined) m.urgencia = normUrgencia(m.urgencia);
    if (m.oculto || m.mesclado_em) continue;
    const c = (m.caso_uso && typeof m.caso_uso === 'object') ? m.caso_uso : null;
    if (c && !CASO_USO_ESTADOS.includes(c.status)) c.status = 'a_enviar';
    const naEtapa = String(m.status_planejamento || '') === 'levantar_req';
    if (naEtapa && (!c || c.saiu_em)) {
      const ant = c ? (Array.isArray(c.ciclos_anteriores) ? c.ciclos_anteriores : [])
        .concat([Object.assign({}, c, { ciclos_anteriores: undefined })]).slice(-10) : [];
      m.caso_uso = { status: 'a_enviar', gerado_em: quando, texto: '',
                     enviado_em: '', enviado_por: '', respondido_em: '', respondido_por: '',
                     resposta: '', saiu_em: '', ciclos_anteriores: ant };
      abertos.push(m.codigo || m.id);
    } else if (!naEtapa && c && !c.saiu_em) {
      c.saiu_em = quando;
    }
  }
  return abertos;
}

const DIAS_UTEIS_NA_AREA = 5;

function promoveAreaVencida(data, hoje) {
  if (!data || !Array.isArray(data.melhorias)) return [];
  const feriados = new Set(feriadosISO(data));
  const ref = hoje || hojeBR();
  const movidas = [];
  for (const m of data.melhorias) {
    if (!m || m.oculto || m.mesclado_em) continue;
    if (String(m.status_planejamento || '') !== 'validacao_area') continue;
    const de = String(m.validacao_area_em || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(de)) continue;
    /* A CONTAGEM COMECA NO DIA SEGUINTE. O dia em que o card chega na area ja
       esta correndo quando ele chega; cobrar dela um dia que recebeu pela metade
       encurtaria o prazo escrito em um dia inteiro.

       REUSA `diasUteis`, que conta as DUAS pontas — por isso o inicio e o dia
       seguinte, e nao o carimbo. Uma segunda implementacao de "quantos dias
       uteis cabem aqui" e exatamente como o rotulo do card e a regua de pontos
       passaram quatro dias discordando sobre a semana de setembro. */
    const seguinte = new Date(Date.parse(de + 'T00:00:00Z') + 86400000)
      .toISOString().slice(0, 10);
    if (seguinte > ref) continue;
    const n = diasUteis(seguinte, ref, feriados);
    if (n === null || n < DIAS_UTEIS_NA_AREA) continue;
    /* SEM HORAS NAO SOBE PARA O PM/PO (09/11/2026): "esta chegando demanda para
       validacao sem lancamento de horas". A AX-610 e a AX-1148 entraram na area
       antes da trava e subiram sozinhas, sem horas. Fica na area ate o dev
       lancar — e ai segue pela porta de sempre, que confere. */
    if (faltaHoras(m)) continue;
    /* DEPENDENCIA ABERTA NAO SOBE PARA O PM/PO (10/12/2026): a area recebe o card
       com dependencia, mas "so nao posso avancar caso nao seja tratado tudo".
       A mesma regra do `checkDepBlock` (dev.html) e do `VINCULO.abertos`. */
    if (vinAbertos(data.melhorias, m.id).length) continue;
    // O GitHub nao respondeu para esta (ver `conferirGitDasVencidas`): fica na area.
    if (m.__gitSegura) continue;
    m.status_planejamento = 'validacao';
    /* O ACEITE TACITO (11/12/2026): o PM/PO pede o aceite do solicitante, e a
       area que nao respondeu em cinco dias uteis aceitou calada. Fica escrito
       assim — quem le o card sabe que ninguem assinou. */
    if (!m.homologacao || !String(m.homologacao.quem || '').trim()) {
      m.homologacao = { quem: String(m.solicitante || '').trim() || 'Área solicitante', em: ref, ok: true, tacito: true,
                        por: 'Roadmap (automático)', obs: regraValidacaoArea(m)
                          ? 'Sem validação da área (QA ou produto) em ' + DIAS_UTEIS_NA_AREA + ' dias úteis: só homologação, não vai para produção.'
                          : 'Aceite tácito: ' + DIAS_UTEIS_NA_AREA + ' dias úteis na Validação da área sem resposta.' };
    }
    movidas.push({ id: m.id, codigo: m.codigo || m.id, dias_uteis: n, desde: de });
  }
  return movidas;
}

/* ═══ QUEM PEDIU: PREENCHER PODE, TROCAR NAO ═══════════════════════════════
 *
 * "O campo solicitante, caso esteja vazio, podera ser preenchido pelo dev."
 *
 * E A MESMA LINHA QUE AS DATAS JA SEGUEM na rota de API — "INCLUIR NAO E EDITAR
 * (...) campo VAZIO nao e compromisso nenhum: nao ha o que desfazer, e preencher
 * e completar o registro". Aqui ela faltava inteira: o `dev-publish` recebe o
 * estado montado no navegador e gravava o `solicitante` que viesse, qualquer que
 * fosse o anterior.
 *
 * E ISSO IMPORTA PORQUE O SOLICITANTE HOMOLOGA. A Validacao da area exige o
 * nome, e e a esse nome que a demanda volta. Trocar quem pediu depois da
 * abertura troca quem responde pela entrega — e sao 119 demandas antigas com o
 * campo vazio justamente esperando que alguem o preencha, que e o caso que a
 * regra libera.
 *
 * REVERTE, NAO RECUSA, pelo mesmo desenho de `travaDatasComprometidas`: o dev
 * costuma estar salvando outra coisa (horas, anexo, texto da entrega), e
 * derrubar a gravacao inteira por um campo que ele talvez nem tenha tocado
 * perderia o trabalho dele por um erro que nao e dele.
 *
 * VALE SO PARA O PAPEL `dev`. O PM/PO corrige o nome pelo Admin, e e dele a
 * decisao de quem homologa.
 */
function travaSolicitantePreenchido(recebido, servidor, papel) {
  if (String(papel || '') !== 'dev') return [];
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const revertidas = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antes.get(m.id);
    if (!velha) continue;
    const orig = String(velha.solicitante || '').trim();
    if (!orig) continue;                       // vazio: o dev pode preencher
    if (String(m.solicitante || '').trim() === orig) continue;
    m.solicitante = velha.solicitante;
    // O e-mail volta junto: e o endereco DESTE nome, e o aviso pelo AXCred
    // chegaria a quem o dev escreveu, e nao a quem pediu.
    m.solicitante_email = velha.solicitante_email || '';
    revertidas.push((m.codigo || m.id) + '.solicitante');
  }
  return revertidas;
}

/* ═══ OS COLABORADORES, LIDOS DO WORKOS ═══════════════════════════════════
 *
 * "Trazer como selecao na parte Solicitante da task (...) por tras deixar o
 *  nome gravado com seu e-mail. Esses dados serao utilizados posteriormente
 *  para o push de mensagem no AXCred."
 *
 * A FONTE E O WORKOS, que ja tem o cadastro de todo colaborador ativo. A lista
 * sai de `/api/accounts/users/for_select/` com o JWT de uma conta do WorkOS
 * (WORKOS_EMAIL/WORKOS_SENHA, secrets) — a tela nunca ve essa credencial. A
 * conta precisa da permissao `user_management_users.view` (ou
 * `devices_main.view`) no WorkOS: sem ela o
 * endpoint nao da erro, devolve LISTA VAZIA, e e por isso que vazio aqui vira
 * aviso, e nao "a Audax nao tem ninguem".
 *
 * SO NOME E E-MAIL SAEM DAQUI. O WorkOS manda CPF, papeis e empresa junto; nada
 * disso serve ao campo, e o que nao sai nao vaza.
 *
 * "NAO CONSEGUI OLHAR" NAO E LISTA VAZIA, a mesma regra do `procuraNoGit`:
 * `consultado: false` com o motivo. A tela cai no texto livre de sempre.
 *
 * CACHE POR ISOLATE, 30 minutos. Colaborador novo leva no maximo isso para
 * aparecer, e cada pagina aberta nao vira um login no WorkOS. Falha nao e
 * guardada: a proxima chamada tenta de novo.
 */
const COLAB_TTL_MS = 30 * 60 * 1000;
let _colabCache = null;

async function colaboradoresWorkos(env) {
  // Aceita o endereco com ou sem o `/api` do fim — as rotas abaixo ja o trazem.
  const base = String(env.WORKOS_URL || '').trim().replace(/\/+$/, '').replace(/\/api$/i, '');
  const usuario = String(env.WORKOS_EMAIL || '').trim();
  const senha = String(env.WORKOS_SENHA || '');
  if (!base || !usuario || !senha) {
    return { colaboradores: [], consultado: false,
             motivo: 'WORKOS_URL, WORKOS_EMAIL ou WORKOS_SENHA nao configurados no Worker' };
  }
  if (_colabCache && Date.now() - _colabCache.em < COLAB_TTL_MS) {
    return { colaboradores: _colabCache.lista, consultado: true };
  }
  try {
    const tok = await fetch(base + '/api/token/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: usuario, password: senha }),
    });
    if (!tok.ok) return { colaboradores: [], consultado: false, motivo: 'login no WorkOS: HTTP ' + tok.status };
    const access = (await tok.json()).access;
    const r = await fetch(base + '/api/accounts/users/for_select/', {
      headers: { Authorization: 'Bearer ' + access, Accept: 'application/json' },
    });
    if (!r.ok) return { colaboradores: [], consultado: false, motivo: 'lista do WorkOS: HTTP ' + r.status };
    const bruto = await r.json();
    const vistos = new Set();
    const lista = [];
    for (const u of (Array.isArray(bruto) ? bruto : [])) {
      const email = String((u && u.email) || '').trim().toLowerCase();
      // O dono da credencial FICA na lista: a conta e de uma pessoa, e ela
      // tambem pede demanda.
      if (!email || u.is_active === false || vistos.has(email)) continue;
      const nome = String(u.get_full_name || [u.first_name, u.last_name].filter(Boolean).join(' ')).trim();
      if (!nome) continue;
      vistos.add(email);
      lista.push({ nome, email });
    }
    if (!lista.length) {
      return { colaboradores: [], consultado: false,
               motivo: 'o WorkOS devolveu lista vazia — confira se a conta de WORKOS_EMAIL tem ' +
                       'a permissao user_management_users.view' };
    }
    lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    _colabCache = { em: Date.now(), lista };
    return { colaboradores: lista, consultado: true };
  } catch (e) {
    return { colaboradores: [], consultado: false, motivo: 'WorkOS inacessivel: ' + String(e && e.message || e) };
  }
}

/* ═══ A SPRINT E DO PM/PO ══════════════════════════════════════════════════
 *
 * "Dentro da sprint apenas demandas que o PM/PO repassar."
 *
 * `sprint_po` e o campo CARIMBADO que diz em que sprint o PO pos a demanda (ver
 * `sprint.js`). Vazio e backlog, e e assim que toda demanda da base esta hoje.
 *
 * REVERTE PELO MESMO DESENHO das duas travas acima — e a trava precisa existir
 * AQUI e nao so na tela porque o `dev-publish` grava o estado inteiro montado no
 * navegador: foi um caminho de tela (o arraste no Kanban) que deixou a AX-179
 * chegar em Validacao sem horas.
 *
 * TASK NOVA DO DEV TAMBEM CAI AQUI. Demanda que o servidor nunca viu nao tem
 * `velha` para comparar — e nesse caso qualquer `sprint_po` preenchido e uma
 * task nascendo dentro da sprint, que e o que a regra proibe. Zerar e o certo:
 * ela nasce no backlog e o PO a repassa quando decidir.
 */
/* ═══ O DONO DA SPRINT (02/11/2026) ════════════════════════════════════════
 *
 * "A partir de agora, qualquer dev so consegue abrir demanda para cair no
 *  backlog. Fica bloqueado lancar via painel ou via API o lancamento direto.
 *  Somente eu consigo marcar a sprint que a demanda fara parte, assim passo a
 *  ter controle do que entra e sai da sprint."
 *
 * POR CONTA, E NAO POR PAPEL. O papel `admin` hoje e de oito pessoas — varios
 * sao devs. "Somente eu" nao cabe nele. O dono e quem tem a marca AREA DE
 * PRODUTO na conta (`usuario.area_produto`, ligada em Usuarios) e a senha
 * administrativa compartilhada, que nao tem pessoa por tras e e o caminho das
 * automacoes do PM/PO.
 *
 * 11/11/2026: era uma lista fixa de logins (Fernando e Mateus Viana). "Nao
 * deixamos amarrado a so o Fernando fazer": quem entra e sai da area de produto
 * se resolve na tela, como o aprovador de spike, sem mexer no codigo.
 *
 * Quem NAO e dono: cria demanda sempre no backlog e fora de sprint; nao repassa,
 * nao tira, nao marca prioritaria e nao inicia/fecha sprint. As tentativas sao
 * REVERTIDAS (o resto da gravacao segue) e a resposta diz o que voltou. */
/** O INICIO OU O FECHAMENTO que quem nao e dono tentou gravar: o registro que o
 *  corpo traz iniciado (ou fechado) e o servidor nao. A aba antiga que so OMITE
 *  um registro do servidor nao tentou nada, e nao entra. */
function cicloDeSprintTentado(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.sprints)) return [];
  const antes = new Map();
  for (const s of (servidor && servidor.sprints) || []) if (s && s.rotulo) antes.set(String(s.rotulo), s);
  const out = [];
  for (const s of recebido.sprints) {
    if (!s || !s.rotulo) continue;
    const v = antes.get(String(s.rotulo)) || {};
    if (String(s.em || '').trim() && !String(v.em || '').trim()) out.push(String(s.rotulo) + ' (fechamento)');
    else if (String(s.iniciada_em || '').trim() && !String(v.iniciada_em || '').trim()) out.push(String(s.rotulo) + ' (início)');
  }
  return out;
}
function ehDonoDaSprint(ident) {
  if (!ident || String(ident.papel || '') !== 'admin') return false;
  if (!ident.usuario) return true;                 // senha administrativa
  return !!ident.usuario.area_produto;
}

/* QUEM NAO E DONO SO ABRE NO BACKLOG. Demanda que o servidor nunca viu, vinda
 * de quem nao e dono, nasce em `backlog`, sem `inicio` (backlog com inicio no
 * passado vira "em andamento" por `etapa-demanda.js`) e fora de sprint — a
 * sprint ja e zerada por `travaSprintDoPO`. */
/* ═══ NO MAXIMO 10 NA FILA DO DEV (10/12/2026) ═════════════════════════════
 *
 * "Suba um bloqueante para permitir no maximo 10 tasks do dev em backlog,
 *  aprovacao de requisitos, planning, planejado ou em andamento. Dev nao
 *  conseguira abrir mais que 10 enquanto nao avancar para validacao da area
 *  em diante."
 *
 * A FILA e o que ainda nao foi entregue: as cinco etapas antes da Validacao da
 * area, com o dev como responsavel. Epico nao conta (nao tem trabalho proprio,
 * quem conta sao as subtasks), nem oculta, mesclada ou negada.
 *
 * SO PARA QUEM E DEV, e so ao ABRIR: o PM/PO e o analista seguem abrindo e
 * distribuindo; mover, editar e entregar o que ja existe nunca e barrado, ou o
 * dev ficaria sem como esvaziar a propria fila. A 11a e recusada; a 10a passa.
 * Vale nas duas portas de abertura: `dev-publish` (Painel Dev e Axis) e a API
 * `demanda-nova`.
 *
 * PEGAR E ASSUMIR TAMBEM (10/12/2026): por o proprio nome (ou o de outro dev)
 * numa demanda que ja existe e entrar na fila dele, igual a abrir. So o
 * `dev-publish` troca o responsavel — a API de atualizacao nao abre `dev`.
 *
 * SO A SPRINT ATUAL (10/12/2026): "a nao ser que faca parte de outras sprints".
 * Contam as demandas sem sprint ou na sprint corrente; a que ja esta alocada
 * em outra sprint fica fora da conta — e abrir ou assumir uma assim passa.
 *
 * DESLIGADO (21/12/2026): "retirada de limitacao de task por dev". A regra
 * fica aqui, inteira e testada, atras de `LIMITE_FILA_DEV_LIGADO`: religar e
 * trocar para true. Desligada, ninguem e barrado ao abrir, pegar ou assumir. */
const LIMITE_FILA_DEV_LIGADO = false;
const LIMITE_FILA_DEV = 10;
const ETAPAS_FILA_DEV = ['backlog', 'levantar_req', 'planning', 'planejado', 'em_andamento'];
const nomeFilaDev = (s) => String(s || '').trim().toLowerCase();
/** Conta na fila? Etapa antes da area, viva, nao epico, e sem sprint ou na
 *  sprint atual (`sprintAtual` = rotulo, ex. "S2-12-2026"; vazio = nenhuma). */
function contaNaFilaDev(m, sprintAtual) {
  if (!m || m.oculto || m.mesclado_em || m.epico === true) return false;
  if (!ETAPAS_FILA_DEV.includes(String(m.status_planejamento || ''))) return false;
  const sp = String(m.sprint_po || '').trim();
  return !sp || sp === String(sprintAtual || '').trim();
}
function filaDoDev(lista, nome, sprintAtual) {
  const alvo = nomeFilaDev(nome);
  if (!alvo) return 0;
  return (lista || []).filter(m => nomeFilaDev(m && m.dev) === alvo && contaNaFilaDev(m, sprintAtual)).length;
}
/** As demandas que ENTRAM na fila de um dev neste corpo — abertas agora, ou
 *  existentes cujo responsavel mudou (pegar/assumir) — e que a levam alem do
 *  limite. */
function abrindoAlemDaFila(recebido, servidor, papel, sprintAtual) {
  if (!LIMITE_FILA_DEV_LIGADO) return [];
  if (String(papel || '') !== 'dev') return [];
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const porDev = new Map();
  for (const m of recebido.melhorias) {
    if (!m || !m.id || !contaNaFilaDev(m, sprintAtual)) continue;
    const k = nomeFilaDev(m.dev);
    if (!k) continue;
    const velha = antes.get(m.id);
    if (velha && nomeFilaDev(velha.dev) === k) continue;   // ja era dele: nao entra agora
    if (!porDev.has(k)) porDev.set(k, { dev: String(m.dev).trim(), novas: [] });
    porDev.get(k).novas.push(m.codigo || m.titulo || m.id);
  }
  const presos = [];
  for (const [k, x] of porDev) {
    const total = filaDoDev(recebido.melhorias, k, sprintAtual);
    if (total > LIMITE_FILA_DEV) presos.push({ dev: x.dev, total: total - x.novas.length, novas: x.novas });
  }
  return presos;
}
function detalheFilaDev(dev, naFila) {
  return dev + ' já tem ' + naFila + ' demandas entre Backlog e Em andamento, sem sprint ou na sprint atual (o limite é ' + LIMITE_FILA_DEV +
         '). Leve alguma para a Validação da área antes de abrir ou assumir outra — ou peça ao PM/PO para abrir ou redistribuir.';
}

function nascendoForaDoBacklog(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Set();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.add(m.id);
  const ajustadas = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id || antes.has(m.id)) continue;
    if (String(m.status_planejamento || '') === 'backlog' && !String(m.inicio || '').trim()) continue;
    m.status_planejamento = 'backlog';
    m.status = 'recebida';
    m.inicio = '';
    ajustadas.push(m.codigo || m.titulo || m.id);
  }
  return ajustadas;
}

/* ═══ O RESPONSAVEL E DO PRODUTO (30/12/2026) ══════════════════════════════
 *
 * "Os devs conseguem abrir task e cai em backlog para eles mesmos; para alterar
 *  para outro dev e sprint dependem do produto. Garanta via interface e api."
 *
 * Trocar o responsavel de demanda que ja existe e so de quem e dono da sprint.
 * Passa sem ele um caso: a demanda SEM dono que a pessoa pega para si (a fila do
 * time). RECUSA, e nao reverte: quem trocou precisa saber que nao trocou.
 * Copia de `SPRINTPO.trocaDeResponsavel`, com invariante rodando as duas. */
const SO_PRODUTO_TROCA_DEV = 'Só o time de produto troca o responsável de uma demanda. Peça ao PM/PO.';
function nomesDaConta(ident) {
  const u = (ident && ident.usuario) || null;
  if (!u) return null;   // senha compartilhada: nao ha nome para conferir
  return [...String(u.nome_demandas || '').split(/[\/,;]/), nomeDemandasDoEmail(u.email || '', String(u.nome || '')), String(u.nome || '')]
    .map(x => String(x || '').trim()).filter(Boolean);
}
function chaveDoResponsavel(dev) {
  return String(dev || '').split(/[\/,;]/).map(normaNomeQa).filter(Boolean).sort().join('|');
}
function trocaDeResponsavel(antes, depois, produto, meus) {
  const de = chaveDoResponsavel(antes), para = chaveDoResponsavel(depois);
  if (produto || de === para) return false;
  if (de) return true;
  return !!meus && !meus.map(chaveDoResponsavel).includes(para);
}
function trocandoResponsavel(recebido, servidor, ident) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const produto = ehDonoDaSprint(ident), meus = nomesDaConta(ident);
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  return recebido.melhorias.filter(m => m && antes.has(m.id) && trocaDeResponsavel(antes.get(m.id).dev, m.dev, produto, meus))
    .map(m => ({ id: m.id, codigo: m.codigo || m.id, dev: antes.get(m.id).dev || '' }));
}
function recusaTrocaDeResponsavel(presos, headers) {
  if (!presos.length) return null;
  return json({ error: 'responsavel_do_produto', codigos: presos.map(p => p.codigo), demandas: presos,
                detail: SO_PRODUTO_TROCA_DEV + ' (' + presos.map(p => p.codigo).join(', ') + ')' }, 403, headers);
}
/** O que o dev abre nasce no nome dele, tambem o vinculo aberto para outra pessoa. */
function nascendoParaOutroDev(recebido, servidor, ident) {
  const meus = nomesDaConta(ident);
  if (!meus || !recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Set(((servidor && servidor.melhorias) || []).filter(m => m && m.id).map(m => m.id));
  const proprios = meus.map(chaveDoResponsavel), ajustadas = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id || antes.has(m.id) || proprios.includes(chaveDoResponsavel(m.dev))) continue;
    m.dev = nomeNaDemanda(ident);
    ajustadas.push(m.codigo || m.titulo || m.id);
  }
  return ajustadas;
}

function travaSprintDoPO(recebido, servidor, papel) {
  // `true` = dono da sprint (ver `ehDonoDaSprint`); a string 'admin' segue
  // valendo para quem chama pelo papel.
  if (papel === true || String(papel || '') === 'admin') return [];
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const revertidas = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antes.get(m.id);
    /* A MARCA DE PRIORITARIA e do PM/PO pelo mesmo motivo da sprint: ela nasce
       no inicio da sprint (`SPRINTPO.iniciar`). Quem nao e admin nao a muda. */
    const prioOrig = velha ? (velha.sprint_prioritaria || null) : null;
    if (JSON.stringify(m.sprint_prioritaria || null) !== JSON.stringify(prioOrig)) {
      m.sprint_prioritaria = prioOrig;
      revertidas.push((m.codigo || m.id) + '.sprint_prioritaria');
    }
    /* A FAIXA DA SPRINT (30/12/2026) decide se o card pesa no % da sprint: so o
       produto troca (`SPRINTPO.mudarFaixa`). */
    const faixaOrig = velha ? String(velha.sprint_faixa || '') : '';
    if (String(m.sprint_faixa || '') !== faixaOrig) {
      if (faixaOrig) m.sprint_faixa = faixaOrig; else delete m.sprint_faixa;
      revertidas.push((m.codigo || m.id) + '.sprint_faixa');
    }
    const orig = velha ? String(velha.sprint_po || '') : '';
    if (String(m.sprint_po || '') === orig) continue;
    m.sprint_po = orig;
    if (velha) {
      m.sprint_po_em = velha.sprint_po_em || '';
      m.sprint_po_por = velha.sprint_po_por || '';
      m.sprint_po_historico = velha.sprint_po_historico || [];
    } else {
      m.sprint_po_em = ''; m.sprint_po_por = ''; m.sprint_po_historico = [];
    }
    revertidas.push((m.codigo || m.id) + '.sprint_po');
  }
  return revertidas;
}

/* ═══ SPRINT FECHADA NAO ENTRA NEM SAI ═════════════════════════════════════
 *
 * Decisao do Fernando: "fechada e fechada". O numero apresentado na sexta
 * continua o mesmo na segunda — e e isso que faz o fechamento valer alguma
 * coisa. Nao ha reabertura: o botao foi oferecido e recusado.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * A LISTA DE FECHADAS VEM DO SERVIDOR, E NAO DO CORPO. Esta e a linha que faz
 * o fechamento funcionar.
 *
 * Fechar a S2-11 e UM SO envio: ele move as nao entregues para a S3-11 E
 * acrescenta a S2-11 a lista de fechadas. Se a conferencia lesse a lista que
 * CHEGOU, a S2-11 ja estaria fechada nela, e os carry-overs do proprio
 * fechamento seriam recusados — o fechamento recusaria a si mesmo. Lendo a
 * lista do servidor, a pergunta fica certa: "esta sprint ja estava fechada
 * ANTES deste pedido?".
 *
 * VALE PARA O ADMIN TAMBEM, e e a unica trava destas que vale. As outras
 * protegem o planejamento de quem executa; esta protege o numero ja
 * apresentado de quem planeja — inclusive dele mesmo, numa sexta as 18h.
 *
 * RECUSA, nao reverte: mexer numa sprint fechada e deliberado, e devolver o
 * valor em silencio faria a pessoa achar que conseguiu.
 */
/* O REGISTRO DA SPRINT GANHOU DOIS CARIMBOS, e esta funcao precisou saber a
 * diferenca. `dados.sprints` guardava so fechamentos, e "existe entrada" era o
 * mesmo que "esta fechada". Agora o INICIO tambem escreve ali — e sem este
 * filtro toda sprint iniciada seria lida como fechada, travando a semana no dia
 * em que ela comecasse. Fechada e quem tem o carimbo `em`. */
function fechadasNoServidor(servidor) {
  return new Set(((servidor && servidor.sprints) || [])
    .filter(s => s && String(s.em || '').trim())
    .map(s => String(s.rotulo || '')).filter(Boolean));
}

/* ═══ A SPRINT DE QUEM JA ENTREGOU E A DA ENTREGA (10/12/2026) ═════════════
 *
 * "Existe uma discrepancia entre os dados da Sprint com o filtro do quadro pela
 * sprint e pessoas." A sprint conta cada entrega uma vez, na sprint da PRIMEIRA
 * ida para validacao (sprint.js, situacaoNaSprint). O filtro do Kanban le a
 * sprint do PO. Os dois divergiam quando alguem punha a sprint ATUAL numa
 * demanda que ja tinha ido para validacao na anterior — 18 casos na S2-12,
 * quase todos carimbados ao concluir.
 *
 * A REGRA: demanda em validacao (area ou PM/PO) ou concluida que recebe uma
 * sprint POSTERIOR a da sua entrega fica na sprint da entrega. O numero nao
 * muda (a sprint ja contava por ali); o que muda e que o quadro passa a mostrar
 * a demanda onde ela conta. A mesma regra roda no sprint.js (repassar), para a
 * tela mostrar o certo antes de gravar.
 *
 * SPRINT FECHADA: a entrada na sprint da entrega e liberada mesmo fechada,
 * porque o numero apresentado nao muda — a demanda ja contava la. Ela entra
 * com o registro `fechado_fora_do_prazo` ("item da sprint X, fechado fora do
 * prazo, fica fora da contagem do fechamento"): a conclusao depois do
 * fechamento nao soma fechada nem pontos na sprint fechada (sprint.js,
 * situacaoNaSprint). Sair de fechada continua proibido. */
const ETAPAS_JA_ENTREGUES = ['analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release', 'concluido'];
function chaveSprintW(r) { r = String(r || ''); return r.slice(6, 10) + r.slice(3, 5) + r.slice(1, 2); }
function diaUtilAteW(d, fer) {
  const dt = new Date(d + 'T12:00:00Z');
  for (let i = 0; i < 10; i++) {
    const s = dt.toISOString().slice(0, 10), dow = dt.getUTCDay();
    if (dow !== 0 && dow !== 6 && !(fer && fer[s])) return s;
    dt.setUTCDate(dt.getUTCDate() - 1);
  }
  return d;
}
/* ENTREGUE COM A SPRINT JA FECHADA (28/12/2026): conta na seguinte, a que estava
 * aberta. Espelho de `sprintAbertaNaEntrega` (sprint.js): a foto do fechamento
 * diz se a entrega e de antes ('v', 'a', 'p') ou de depois. */
function sprintAbertaNaEntregaW(m, rotulo, d, fer, servidor) {
  const regs = (servidor && Array.isArray(servidor.sprints)) ? servidor.sprints : [];
  let r = rotulo;
  for (let i = 0; r && i < 6; i++) {
    const s = regs.find(x => x && String(x.rotulo || '') === r && String(x.em || '').trim());
    const itens = s && s.foto && typeof s.foto === 'object' ? s.foto.itens : null;
    if (!itens || typeof itens !== 'object' || d < String(s.em).slice(0, 10)) return r;
    const ff = m.fechado_fora_do_prazo;
    if ((ff && typeof ff === 'object' && String(ff.sprint || '') === r) || (d === String(s.em).slice(0, 10) && ['v', 'a', 'p'].includes(itens[m.id]))) return r;
    const prox = sprintSeguinteW(fimDaSprintW(r, fer), fer);
    if (!prox) return r;
    r = prox;
  }
  return r;
}
/* A ULTIMA IDA PARA VALIDACAO (28/12/2026) — espelho de `idaQueConta` (sprint.js):
 * da trilha de etapas, ou do `entregue_em` com hora; so a ida a partir de 28/12. */
const REGRA_ULTIMA_IDA_DESDE_W = '2026-12-28';
function diaBRW(v) {
  const s = String(v == null ? '' : v);
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return '';
  const t = s.length > 10 ? Date.parse(s) : NaN;
  return isNaN(t) ? s.slice(0, 10) : new Date(t - 3 * 36e5).toISOString().slice(0, 10);
}
function idaQueContaW(m, primeira) {
  let ult = '';
  for (const t of (Array.isArray(m.qa_trilha) ? m.qa_trilha : [])) {
    if (!t || !t.de || !ETAPAS_JA_ENTREGUES.includes(t.para) || ETAPAS_JA_ENTREGUES.includes(t.de)) continue;
    const d = diaBRW(t.em);
    if (d > ult) ult = d;
  }
  const e = String(m.entregue_em || '');
  if (e.length > 10 && diaBRW(e) > ult) ult = diaBRW(e);
  return ult >= REGRA_ULTIMA_IDA_DESDE_W && ult > primeira ? ult : primeira;
}
/** A sprint em que a entrega conta, se a demanda ja saiu da mao do dev. "" se nao. */
function sprintDaEntregaW(m, fer, servidor) {
  if (!m || !ETAPAS_JA_ENTREGUES.includes(String(m.status_planejamento || ''))) return '';
  const lf = m.lancado_fora_do_prazo;
  if (lf && typeof lf === 'object' && String(lf.sprint || '').trim()) return '';   // registro explicito vale
  let d = String(m.primeira_validacao_em || '').slice(0, 10);
  if (!d) {
    const a = String(m.validacao_area_em || '').slice(0, 10), e = String(m.entregue_em || '').slice(0, 10);
    d = a && e ? (a < e ? a : e) : (a || e);
  }
  if (d) d = idaQueContaW(m, d);
  if (!d || d < '2026-11-01') return '';   // antes da regra de entrega (REGRA_ENTREGA_DESDE)
  return sprintAbertaNaEntregaW(m, sprintDaDataW(diaUtilAteW(d, fer), fer), d, fer, servidor);
}
/** Prende na sprint da entrega a demanda ja entregue que recebeu sprint posterior.
 *  Devolve [{ codigo, pedida, sprint }] para a tela dizer o que fez. */
function ancoraSprintNaEntrega(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const fer = feriadosSetW(servidor || recebido);
  const fechadas = fechadasNoServidor(servidor);
  const antes = new Map();
  for (const v of (servidor && servidor.melhorias) || []) if (v && v.id) antes.set(v.id, v);
  const fora = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antes.get(m.id);
    const orig = velha ? String(velha.sprint_po || '') : '', nova = String(m.sprint_po || '');
    if (!nova || nova === orig) continue;
    const ent = sprintDaEntregaW(m, fer, servidor);
    if (!ent || chaveSprintW(nova) <= chaveSprintW(ent)) continue;
    if (ent === orig) {
      // Ja estava na sprint da entrega: o pedido vira nada.
      m.sprint_po = orig; m.sprint_po_em = velha.sprint_po_em || ''; m.sprint_po_por = velha.sprint_po_por || '';
      m.sprint_po_historico = velha.sprint_po_historico || [];
    } else {
      const h = Array.isArray(m.sprint_po_historico) ? m.sprint_po_historico.slice() : [];
      const ult = h.length ? h[h.length - 1] : null;
      const nota = { sprint: ent, pedida: nova, motivo: fechadas.has(ent) ? 'Já entregue: fechada fora do prazo da ' + ent : 'Já entregue: fica na sprint da ida para validação' };
      if (ult && String(ult.sprint || '') === nova) h[h.length - 1] = Object.assign({}, ult, nota);
      else h.push(Object.assign({ em: hojeBR(), por: m.sprint_po_por || '' }, nota));
      m.sprint_po = ent; m.sprint_po_historico = h;
      if (fechadas.has(ent)) {
        m.fechado_fora_do_prazo = { sprint: ent, em: hojeBR(), por: m.sprint_po_por || '', pedida: nova };
      }
    }
    if (velha && velha.entrega_usuario) m.entrega_usuario = velha.entrega_usuario;   // a data ao usuario nao anda por isso
    fora.push({ codigo: m.codigo || m.id, pedida: nova, sprint: ent, fora_do_prazo: fechadas.has(ent) });
  }
  // O REGISTRO NAO SE APAGA: quem o grava e o servidor, ao ancorar; um envio que o omita (tela antiga) recebe de volta.
  for (const m of recebido.melhorias) {
    const velha = m && m.id ? antes.get(m.id) : null;
    if (velha && velha.fechado_fora_do_prazo && typeof velha.fechado_fora_do_prazo === 'object') m.fechado_fora_do_prazo = velha.fechado_fora_do_prazo;
  }
  return fora;
}

/* SAIR DE SPRINT FECHADA, SO QUEM ESTA FORA DA FOTO (14/12/2026). Com a foto do
 * fechamento o numero nao depende de quem esta marcado na sprint: a demanda
 * fora dela (a AX-895, negada no fechamento e reativada depois ainda marcada na
 * S2-12) sai sem mexer em nada. Na foto, ou sprint fechada sem foto: presa.
 * Espelho de `presaNaFechada` (sprint.js). */
function foraDaFotoW(servidor, rotulo, id) {
  const reg = ((servidor && servidor.sprints) || []).find(s => s && String(s.rotulo || '') === String(rotulo || '') && String(s.em || '').trim());
  const itens = reg && reg.foto && typeof reg.foto === 'object' ? reg.foto.itens : null;
  return !!(itens && typeof itens === 'object' && id && !itens[id]);
}

function mexeuEmSprintFechada(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const fechadas = fechadasNoServidor(servidor);
  if (!fechadas.size) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const presos = [];
  const ferF = feriadosSetW(servidor);
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antes.get(m.id);
    const orig = velha ? String(velha.sprint_po || '') : '';
    const nova = String(m.sprint_po || '');
    if (orig === nova) continue;
    // A SPRINT DA ENTREGA entra mesmo fechada: a demanda ja contava la (ancoraSprintNaEntrega).
    if (fechadas.has(nova) && !fechadas.has(orig) && sprintDaEntregaW(m, ferF, servidor) === nova) continue;
    // OS DOIS LADOS: entrar numa fechada, e sair de uma fechada. Conferir so o
    // destino deixaria a demanda ESCAPAR, e o numero mudaria por subtracao.
    if (fechadas.has(nova)) {
      /* LANCADO FORA DO PRAZO (06/11/2026) — decisao do Fernando: "S5-10; se
         nao der, registre 'lancado fora do prazo'". A UNICA entrada aceita
         numa sprint fechada: demanda CONCLUIDA, vinda de fora de qualquer
         sprint fechada, com o registro explicito para AQUELA sprint. O
         registro fica gravado na demanda (quem e quando, carimbados pelo
         servidor), entao o numero que mudou depois do fechamento se explica.
         Sair continua proibido, sem excecao. */
      const lf = m.lancado_fora_do_prazo;
      const liberado = !!lf && typeof lf === 'object' && String(lf.sprint || '') === nova &&
                       !fechadas.has(orig) && String(m.status_planejamento || '') === 'concluido';
      if (!liberado) presos.push({ codigo: m.codigo || m.id, sprint: nova, mov: 'entrar' });
    } else if (fechadas.has(orig) && !foraDaFotoW(servidor, orig, m.id) &&
               !(m.reaberta_fora_do_prazo && String(m.reaberta_fora_do_prazo.sprint || '') === orig && sprintEntregueNaFotoW(servidor, m.id) === orig)) {
      // (a reaberta da propria sprint sai para o quadro da corrente: marcaReabertaForaDoPrazo)
      presos.push({ codigo: m.codigo || m.id, sprint: orig, mov: 'sair' });
    }
  }
  return presos;
}

/** A FOTO DO FECHAMENTO NAO MUDA (14/12/2026). "Fechei a sprint final de
 *  semana, estava 95% e agora esta 92% — isso nao pode acontecer." Ao fechar, a
 *  tela grava em `sprints[].foto` a situacao de cada demanda da conta, e a
 *  sprint fechada passa a mostrar o placar por ela (sprint.js, `fotoDe`). Uma
 *  vez gravada no servidor, a foto e a do servidor: o envio que a troca ou a
 *  omite (tela antiga, aba aberta desde antes) recebe a gravada de volta. A
 *  primeira gravacao vale — e o proprio fechamento, ou o preenchimento de uma
 *  sprint fechada antes desta regra. Conserta em silencio, como
 *  `fechado_fora_do_prazo`: quem mandou nao tentou mexer no numero. */
function preservaFotoDoFechamento(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.sprints)) return 0;
  const gravadas = new Map();
  for (const s of (servidor && servidor.sprints) || []) {
    if (s && s.rotulo && String(s.em || '').trim() && s.foto && typeof s.foto === 'object') gravadas.set(String(s.rotulo), s.foto);
  }
  let n = 0;
  for (const s of recebido.sprints) {
    if (!s || !s.rotulo) continue;
    const g = gravadas.get(String(s.rotulo));
    /* O gravado vence chave a chave; chave NOVA entra (o `det` — pontos, dev e
       trilha de cada demanda — chegou depois das primeiras fotos). */
    if (g) {
      const novo = Object.assign({}, (s.foto && typeof s.foto === 'object') ? s.foto : {}, g);
      if (JSON.stringify(novo) !== JSON.stringify(s.foto)) n += 1;
      s.foto = novo; continue;
    }
    if (s.foto !== undefined && (!s.foto || typeof s.foto !== 'object' || !s.foto.itens || typeof s.foto.itens !== 'object' || !String(s.em || '').trim())) {
      delete s.foto;   // foto so existe em sprint fechada, e com a lista de itens
    }
  }
  return n;
}

/** A LISTA DE ABERTURA NAO MUDA (28/12/2026): e ela que diz o que era previsto na
 *  sprint, e o percentual sai dela. Gravada ao iniciar; o envio que a troca ou a
 *  omite (tela antiga) recebe a gravada de volta, como a foto do fechamento. */
function preservaAbertura(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.sprints)) return 0;
  const boa = a => !!a && typeof a === 'object' && !!a.itens && typeof a.itens === 'object' && !Array.isArray(a.itens);
  const gravadas = new Map();
  for (const s of (servidor && servidor.sprints) || []) if (s && s.rotulo && boa(s.abertura)) gravadas.set(String(s.rotulo), s.abertura);
  let n = 0;
  for (const s of recebido.sprints) {
    if (!s || !s.rotulo) continue;
    const g = gravadas.get(String(s.rotulo));
    if (g) { if (JSON.stringify(g) !== JSON.stringify(s.abertura)) n += 1; s.abertura = g; continue; }
    if (s.abertura !== undefined && (!boa(s.abertura) || !String(s.iniciada_em || '').trim())) delete s.abertura;
  }
  return n;
}

/** O FECHAMENTO NAO SE DESFAZ. Sumir com o registro seria reabrir a sprint por
 *  outra porta — e reabrir foi justamente o que ficou de fora. */
function fechamentoApagado(recebido, servidor) {
  const antes = fechadasNoServidor(servidor);
  if (!antes.size) return [];
  /* NAO MANDAR NAO E APAGAR. `preservaChaves` devolve toda chave de topo que
     o corpo omite — e e assim que uma tela que nunca ouviu falar de `sprints`
     grava sem destruir a lista. Tratar `undefined` como lista vazia recusaria
     TODA gravacao do Gantt e do painel do dev a partir do primeiro fechamento,
     que e o oposto do que esta trava existe para fazer. O que se recusa aqui e
     mandar a lista COM o fechamento removido dela. */
  if (!recebido || recebido.sprints === undefined) return [];
  if (!Array.isArray(recebido.sprints)) {
    return [...antes];       // trocar a lista por outra coisa apaga tudo
  }
  /* AQUI TAMBEM SO O QUE TEM CARIMBO DE FECHAMENTO: um registro que perdeu o
     `em` e voltou a ser so "iniciada" e uma sprint REABERTA por outra porta —
     e reabrir foi justamente o que ficou de fora. */
  const agora = new Set(recebido.sprints
    .filter(s => s && String(s.em || '').trim())
    .map(s => String(s.rotulo || '')).filter(Boolean));
  return [...antes].filter(r => !agora.has(r));
}

/* ═══ A CLASSIFICACAO VIROU CHAVE, ENTAO ELA GANHOU TRAVA ══════════════════
 *
 * A trava de alocacao logo abaixo deixa Sustentacao comecar sem sprint. Isso
 * faz do `tipo` uma CHAVE — e chave sem tranca e decoracao: bastaria trocar
 * `evolucao` por `sustentacao` no estado que o navegador monta para a trava
 * abrir de dentro. E o mesmo buraco que as datas tinham antes de
 * `travaDatasComprometidas`, e o comentario daquela registra a razao com todas
 * as letras: "o `dev-publish` recebe o estado inteiro montado no navegador e
 * grava o que recebe".
 *
 * CRIAR ESCOLHENDO, PODE. O formulario do painel do dev pergunta o tipo na
 * abertura, e e assim que um incidente nasce as 2h da manha — escolhendo
 * Sustentacao. O que nao pode e RECLASSIFICAR o que ja existe: "incluir nao e
 * editar", a mesma linha do solicitante e das datas.
 *
 * VALE SO PARA O PAPEL `dev`. Quem classifica demanda e o PM/PO, pelo Admin.
 */
/* 14/12/2026: "ajustar a permissao para os dev, colocar na sprint atual quando
 * marcado sustentacao". O dev passa a TROCAR entre Sustentacao e Evolucao. A
 * entrada sozinha na sprint atual saiu em 30/12/2026 ("toda demanda que e aberta
 * deve cair em backlog e apenas o produto alocar sprint"): Sustentacao espera
 * no Backlog como as outras. O que segue travado e o valor fora da lista e o APAGAR uma classificacao que
 * existia: vazio de novo seria sair da regra sem passar por ela. */
function travaTipoDemandaExistente(recebido, servidor, papel) {
  if (String(papel || '') !== 'dev') return [];
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const revertidas = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antes.get(m.id);
    if (!velha) continue;                       // demanda nova: o dev escolhe
    const orig = String(velha.tipo || '');
    if (String(m.tipo || '') === orig) continue;
    /* VAZIO PODE SER PREENCHIDO. Sao 117 das 158 vivas sem classificacao
       nenhuma, e deixar o dev completar o registro e o caso que a regra do
       solicitante ja resolveu do mesmo jeito. */
    if (!orig) continue;
    if (['sustentacao', 'evolucao'].includes(String(m.tipo || ''))) continue;
    m.tipo = velha.tipo;
    revertidas.push((m.codigo || m.id) + '.tipo');
  }
  return revertidas;
}

/* ═══ A TRAVA DE ALOCACAO — comecar exige estar na sprint ══════════════════
 *
 * A regra inteira, com o porque de cada ramo, mora em `sprint.js`. Aqui ela e
 * repetida porque o Worker nao importa arquivo nenhum, e ha invariante rodando
 * as duas copias lado a lado, caso a caso.
 *
 * RECUSA, E NAO REVERTE — e esta e a diferenca em relacao as travas acima.
 * Nelas ha um valor anterior que faz sentido restaurar (a data combinada, o
 * nome de quem pediu, a sprint). Aqui nao ha: o dev esta PEDINDO para comecar,
 * e devolver o card para Planejado em silencio o faria tentar de novo sem
 * nunca descobrir por que o card volta sozinho. E o desenho de
 * `entrandoEmValidacaoSemEntrega`, pelo mesmo motivo que aquele registra: "a
 * demanda estaria entrando num estado que nao se sustenta".
 *
 * A TELA JA BARRA ANTES, com a mesma mensagem — isto aqui e a rede de baixo.
 */
/* REVISTO EM 29/10 — "sprint deve ser obrigatoria sempre apos a Planning".
 * Tres mudancas, todas decisao do Fernando (o porque esta em `sprint.js`):
 *   - a trava guarda TODA etapa depois da Planning, e nao so `em_andamento`;
 *   - Sustentacao deixa de passar (a lista abaixo fica vazia, e nao some,
 *     porque ha invariante conferindo esta copia contra a das telas);
 *   - vale para TODO papel, e nao so para o dev: e o PM/PO quem escolhe a
 *     sprint, e a regra e justamente que ele a escolha antes de mover. */
const TRAVA_ALOCACAO_DESDE = '2026-11-01';
const TIPOS_LIVRES_DA_SPRINT = [];
/* AUDAXAUTO FORA DA SPRINT (04/12/2026): "quando marcado AudaxAuto, dar
   liberdade de finalizar ou movimentar sem a marcacao da sprint". A marca e o
   tema ou o projeto. Copia de `SPRINTPO.TEMAS_SEM_SPRINT` / `PROJETOS_SEM_SPRINT`
   (sprint.js); a invariante confere as duas copias. */
const TEMAS_SEM_SPRINT = ['mvvalh3cantyz'];          // tema "Auto"
const PROJETOS_SEM_SPRINT = ['prj-mumpeiq0-bkq6r'];  // projeto "AudaxAuto" (EP-011)
const ETAPAS_POS_PLANNING = ['planejado', 'em_andamento', 'analise_qa', 'validacao_area',
                             'validacao', 'release', 'teste_release', 'concluido', 'atrasado'];
/* SO O PRODUTO LEVA A PLANEJADO EM DIANTE (30/12/2026): "toda demanda que e
   aberta deve cair em backlog e apenas o produto alocar sprint e levar para
   visao deles (planejado em diante). essa regra e para todos". Atravessar a
   Planning e do dono da sprint, com ou sem sprint na demanda, em qualquer papel,
   tema ou projeto. O epico fica de fora: a etapa dele e a das subtasks. */
const SO_PRODUTO_PLANEJA = 'Só o time de produto tira a demanda do Backlog e leva para Planejado em diante, com a sprint definida.';
/** O texto da recusa de `alocacaoSemSprint`, pelo motivo de cada demanda. */
function detalheDaAlocacao(presos) {
  const cods = (l) => l.map(p => p.codigo).join(', ');
  const prod = presos.filter(p => p.motivo === 'produto'), spr = presos.filter(p => p.motivo !== 'produto');
  return [prod.length ? SO_PRODUTO_PLANEJA + ' Peça ao PM/PO (' + cods(prod) + ').' : '',
          spr.length ? 'Depois da Planning a demanda precisa estar numa sprint (' + cods(spr) + '). Quem escolhe a sprint é o PM/PO.' : '']
    .filter(Boolean).join(' ');
}

function alocacaoSemSprint(recebido, servidor, papel, hoje, produto) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const dia = String(hoje || hojeBR()).slice(0, 10);
  if (dia < TRAVA_ALOCACAO_DESDE) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const presos = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id || m.oculto || m.mesclado_em) continue;
    const depois = String(m.status_planejamento || '');
    if (!ETAPAS_POS_PLANNING.includes(depois)) continue;
    const velha = antes.get(m.id);
    /* Demanda que o servidor nao conhece passa — o dev abre a propria task, e
       ela nasce em backlog (ver `nasceForaDaSprint`). */
    if (!velha) continue;
    /* SO MOVIMENTO, nunca estado: atravessar a Planning, ou comecar. Quem ja
       estava do lado de ca segue andando — reexaminar o ESTADO congelaria quem
       esta no meio do trabalho desde antes da regra. */
    const antesEt = String(velha.status_planejamento || '');
    const cruza = !ETAPAS_POS_PLANNING.includes(antesEt);
    const comeca = depois === 'em_andamento' && antesEt !== 'em_andamento';
    /* CONCLUIR TAMBEM EXIGE SPRINT (02/11/2026) — bloqueante, em toda porta.
       Concluida sem sprint fica fora de toda conta de sprint. */
    /* ...mas so para o que o dev ENTREGOU a partir do inicio da S1-11 (03/11/2026):
       o que chegou a validacao antes tem a sprint ja fechada, que nao aceita
       entrada, e por na S1-11 so para concluir contaria na semana errada. Mesma
       regra de `SPRINTPO.entregueNoRegime`. */
    const entregaEm = String(m.entregue_em || m.validacao_area_em || '').slice(0, 10);
    const conclui = depois === 'concluido' && antesEt !== 'concluido' &&
                    /^\d{4}-\d{2}-\d{2}$/.test(entregaEm) && entregaEm >= '2026-11-02' &&
                    !produto;
    /* CONCLUIR SEM SPRINT E DO TIME DE PRODUTO (24/11/2026): para o dono da
       sprint (`ehDonoDaSprint`) passa; para os demais a trava continua. Mesma
       regra de `SPRINTPO.travaDeAlocacao` com `opts.produto`. */
    if (!cruza && !comeca && !conclui) continue;
    if (cruza && !produto && m.epico !== true) {
      presos.push({ id: m.id, codigo: m.codigo || m.id, tipo: String(m.tipo || '') || '(sem classificacao)', motivo: 'produto' });
      continue;
    }
    /* TIME DE PRODUTO SEM SPRINT EM PLANEJADO, NA VALIDACAO E NO FECHAMENTO
       (24/11/2026): mesma regra de `SPRINTPO.travaDeAlocacao` com `opts.produto`. */
    if (produto && ['planejado', 'analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release', 'concluido'].includes(depois)) continue;
    if (TIPOS_LIVRES_DA_SPRINT.includes(String(m.tipo || '').toLowerCase())) continue;
    if (TEMAS_SEM_SPRINT.includes(String(m.tema_id || '').trim()) ||
        PROJETOS_SEM_SPRINT.includes(String(m.projeto_id || '').trim())) continue;
    if (m.epico === true) continue;   // epico: a sprint e das subtasks (`SPRINTPO.livreDeSprint`)
    if (String(m.sprint_po || '').trim()) continue;
    presos.push({ id: m.id, codigo: m.codigo || m.id,
                  tipo: String(m.tipo || '') || '(sem classificacao)' });
  }
  return presos;
}

// Comparacao por STRING ISO, nunca por objeto Date: `new Date('2026-08-06')` e
// meia-noite UTC, e converter para local muda o dia. Ja custou off-by-one aqui.
//
// O ATRASO E DO DEV, E PARA QUANDO ELE ENTREGA. Em validacao a demanda esta na mao
// do PM/PO, e o tempo que ela passa ali nao e atraso de desenvolvimento — a API
// contava contra HOJE e o numero crescia todo dia para quem ja tinha entregado.
// A mesma regra que as telas aplicam (ver prazo.js); aqui ela e repetida porque o
// Worker nao carrega os scripts do site, e nao por escolha.
const dia = t => {
  const [a, b, c] = String(t).split('-').map(Number);
  return Date.UTC(a, b - 1, c);
};

/* O PRAZO QUE VALE — o combinado, esticado pelos dias em que a demanda esteve
   parada por algo fora do alcance de quem faz.

   ISTO EXISTE PORQUE A EXTENSAO DEPENDIA DE UM CLIQUE. As telas empurram a
   `entrega` quando alguem clica "Retomar", e so ali: uma demanda pausada e
   concluida SEM esse clique nunca tinha a data empurrada, e os dias parados eram
   cobrados como atraso. Medido na base, nas seis pausadas com prazo: AX-199
   apareceria com 9 dias de atraso, sendo os 9 de pausa; AX-163 com 10, sendo 9.

   `pausa_dias` NAO entra: os dias ja retomados JA ESTAO dentro da `entrega`
   (quem retoma empurra a data e acumula os dias na mesma acao), e somar de novo
   daria o dobro de folga. O que falta e a pausa que ainda esta correndo.

   A mesma regra que as telas aplicam (ver prazo.js); aqui ela e repetida porque o
   Worker nao carrega os scripts do site, e nao por escolha. */
function prazoEfetivo(m, ref) {
  const pz = String((m && m.entrega) || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pz)) return '';
  const p = String((m && m.pausado_em) || '').slice(0, 10);
  const r = String(ref || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p) || !/^\d{4}-\d{2}-\d{2}$/.test(r) || r <= p) return pz;
  const extra = Math.round((dia(r) - dia(p)) / 86400000);
  const d = new Date(dia(pz));
  d.setUTCDate(d.getUTCDate() + extra);
  return d.toISOString().slice(0, 10);
}

// Comparacao por STRING ISO, nunca por objeto Date: `new Date('2026-08-06')` e
// meia-noite UTC, e converter para local muda o dia. Ja custou off-by-one aqui.
//
// O ATRASO E DO DEV, E PARA QUANDO ELE ENTREGA. Em validacao a demanda esta na mao
// do PM/PO, e o tempo que ela passa ali nao e atraso de desenvolvimento — a API
// contava contra HOJE e o numero crescia todo dia para quem ja tinha entregado.
function diasDeAtraso(m, hoje) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String((m && m.entrega) || '').slice(0, 10))) return 0;
  const etapa = String((m && m.status_planejamento) || '');
  if (etapa === 'concluido' || etapa === 'negada') return 0;
  if (String((m && m.pausado_em) || '').trim()) return 0;
  // Depois de entregue, a referencia e a data da ENTREGA, e nao o dia de hoje:
  // e o que faz o atraso de quem entregou tarde congelar em vez de crescer.
  const entregue = String((m && m.entregue_em) || '').slice(0, 10);
  // A esteira de QA (22/12/2026): a Analise QA e o Teste de Release tambem sao depois da entrega.
  const ref = (['analise_qa', 'validacao', 'release', 'teste_release'].includes(etapa) && /^\d{4}-\d{2}-\d{2}$/.test(entregue))
    ? entregue : hoje;
  // O prazo EFETIVO: o combinado mais os dias parados ate `ref`.
  const entrega = prazoEfetivo(m, ref);
  if (!entrega || entrega >= ref) return 0;
  return Math.round((dia(ref) - dia(entrega)) / 86400000);
}


// ─── CUSTO OBRIGATORIO PARA CONCLUIR ──────────────────────────────────
// A hora realizada e a UNICA medida de custo que a base tem: nao ha apontamento,
// nao ha planilha ao lado. Sem ela o relatorio do comite mostra entrega sem preco,
// e a conta de quanto custou o trimestre nao fecha.
//
// A entrega do dev (`demanda-entregar` e o painel) ja exigia horas. O furo estava
// do outro lado: quem CONCLUI e o PM/PO, e nenhum caminho dele cobrava nada.
//
// Trava na TRANSICAO, nao no estado: quem ja esta concluido com zero hora segue
// gravavel. Travar por estado engessaria a base historica e faria qualquer save do
// admin falhar por causa de um registro de junho.
// ─── DATA COMPROMETIDA E DO PM/PO ─────────────────────────────────────
// A partir de Planejado a data virou compromisso: ela esta no gantt, na contagem
// de atrasadas e na conversa com a area. Deixar o dev mover isso pelo painel
// desfaz o planejamento sem ninguem ver.
//
// A API ja recusava prazo (a lista de campos aceitos em `demanda-atualizar` e
// fechada). O furo era o `dev-publish`, que recebe o estado inteiro montado no
// navegador e grava o que recebe. Mesmo desenho ja usado para projeto: a versao do
// SERVIDOR sempre vence.
//
// Demanda que ainda nao existe no servidor, ou que esta em backlog / levantar_req
// / planning, segue editavel: ali nada foi prometido, e e onde o dev de fato
// precisa registrar uma previsao.
const ETAPAS_DATA_TRAVADA = ['planejado', 'em_andamento', 'analise_qa', 'validacao_area',
                             'validacao', 'release', 'teste_release', 'concluido'];

function travaDatasComprometidas(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const revertidas = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antes.get(m.id);
    if (!velha) continue;
    if (!ETAPAS_DATA_TRAVADA.includes(String(velha.status_planejamento || ''))) continue;
    for (const campo of ['entrega', 'inicio']) {
      const nova = String(m[campo] || '');
      const orig = String(velha[campo] || '');
      if (nova !== orig) {
        m[campo] = velha[campo];
        revertidas.push((m.codigo || m.id) + '.' + campo);
      }
    }
  }
  return revertidas;
}

// ─── A ETAPA QUE O DEV PODE MOVER ─────────────────────────────────────
// O painel do dev tem tres acoes de fluxo: comecar (Em Andamento), entregar para
// validacao do PM/PO, e pausar. Pausar nao e etapa — sao campos (`pausado_em`,
// `pausa_dias`) —, entao sobram DOIS destinos de etapa para o dev.
//
// O que existia era uma lista de opcoes na tela e nada aqui. Murillo levou a
// AX-150 de `levantar_req` para `planning`, de `planning` para `planejado` e de
// `planejado` de volta para `planning` — tres movimentos que sao do planejamento,
// nao do desenvolvimento. Quem decide se uma demanda vai para a mesa de Planning
// e quem conduz a reuniao; um card que reaparece na fila do Planning sozinho muda
// a pauta de terca sem ninguem ter decidido isso.
//
// A TELA NAO PODE SER A UNICA TRAVA — foi um caminho de tela (o arraste no Kanban)
// que deixou a AX-179 chegar em Validacao sem horas. Aqui a regra vale para
// qualquer corpo que chegue nesta rota.
//
// REVERTE, NAO RECUSA — mesmo desenho da trava de datas. O `dev-publish` recebe o
// estado inteiro montado no navegador, e o dev costuma estar salvando OUTRA coisa
// (horas, texto da entrega, anexo). Derrubar a gravacao toda por causa de um campo
// que ele talvez nem tenha tocado perderia o trabalho dele por um erro que nao e
// dele. A etapa volta ao valor do servidor e o resto segue.
//
// VALE SO PARA O PAPEL `dev`. `analista` e `admin` tambem entram por esta rota
// (`ehDev` aceita os tres) e para eles mover para Planning e trabalho legitimo —
// o analista faz descoberta, e o admin e a autoridade que decide.
// `validacao_area` entra: a area avisa o dev que aprovou e ele leva o card
// adiante. Fora daqui o Worker REVERTERIA a movimentacao dele, e o dev ficaria
// sem caminho para a propria entrega.
const ETAPAS_QUE_O_DEV_MOVE = ['em_andamento', 'validacao_area', 'validacao'];

/* ═══ ESTEIRA DE QA (EP-035, 21/12/2026) ═══════════════════════════════════
 *
 * "Toda entrega (menos fix) cai na esteira de teste; fix entra na esteira de
 *  teste da Release." A etapa `analise_qa` (Analise QA) fica entre Em andamento
 *  e Validacao da area, e a marca `qa` da conta diz quem testa.
 *
 * TUDO ATRAS DESTA CHAVE. Desligada, nada muda para o time: a coluna nao
 * aparece, nenhum card entra em `analise_qa` e as regras de hoje valem. As
 * listas de etapa ja conhecem `analise_qa` (sem card nela, nao mudam nada) para
 * que ligar seja trocar so isto. A chave vai no quem-sou e no login
 * (`esteira_qa`), e e por ela que as telas mostram a coluna. */
const ESTEIRA_QA_LIGADA = true;
const ETAPA_QA = 'analise_qa';

/* ═══ QUEM MOVE CADA ETAPA (EP-035, AX-2651) ═══════════════════════════════
 *
 * "O dev ao concluir so podera movimentar para Analise QA; o QA movimenta para
 *  Validacao da area — essa etapa tambem fica sob sua responsabilidade — e por
 *  ultimo Validacao PM/PO (essa mantem com o time de produto)." E depois
 *  (21/12/2026): "primeiro e release (dev), depois o teste da release (QA)".
 *
 * O CAMINHO DEPENDE DO TIPO DO CARD:
 *   evolucao  Em andamento -dev-> Analise QA -qa-> Validacao da area -qa->
 *             Validacao PM/PO -pmpo-> Release -dev-> Teste de Release -qa-> Concluido
 *   fix       (sustentacao) igual, sem Analise QA: Em andamento -dev-> Validacao
 *             da area (ou direto ao PM/PO com a homologacao ja registrada)
 *   spike     (spike/estudo, `spike: true`) Em andamento -dev-> Analise QA -qa->
 *             Validacao PM/PO -pmpo-> Concluido, sem validacao da area (22/12/2026:
 *             o QA aprova ou recusa a justificativa de entrega sem codigo no git)
 * A Release -> Teste de Release tambem anda SOZINHA quando a main e comprovada
 * (`conferirGitDasVencidas`): a mesma regra que hoje conclui o card.
 *
 * DEVOLVER AO DEV (Em andamento) de qualquer etapa de QA ou do PM/PO, por quem
 * cuida dela, com motivo obrigatorio; a volta e contada (`qa_devolucoes`).
 * O ADMIN move qualquer card, mas fora do caminho so com motivo, e tudo fica
 * na trilha (`qa_trilha`). SEGREGACAO: o dev do card nao age como QA dele.
 *
 * VALE PARA QUEM SAI DE EM ANDAMENTO COM A CHAVE LIGADA (a partir de
 * ESTEIRA_QA_DESDE): o card que ja tinha passado dessa etapa segue as regras de
 * antes ate concluir. O carimbo `esteira_qa_em` e o que separa os dois. */
const ESTEIRA_QA_DESDE = '2026-12-21';   // AAAA-MM-DD da virada; vazio = vale desde que a chave ligar
/* A SEGREGACAO DO QA (o dev do card nao age como QA dele) ESTA DESLIGADA POR
   ORA (23/12/2026): "Por hora preciso que a QA consiga validar as tasks dela
   tambem, muito em virtude dela ter demandas de BI que precisam ser testadas e
   e a unica QA". Desligada, quem tem a marca QA testa, valida, decide a
   justificativa, pausa e move tambem os cards em que e o dev; o automatico
   continua preferindo outro QA quando houver. A tela le a mesma chave
   (`HOMOLOGACAO.SEGREGACAO_QA`) e a invariante confere que as duas batem. */
const SEGREGACAO_QA = false;
const ETAPA_TESTE_RELEASE = 'teste_release';
const QA_ETAPAS_DA_ESTEIRA = ['analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release'];
const QA_MATRIZ = {
  evolucao: { em_andamento: { analise_qa: 'dev' }, analise_qa: { validacao_area: 'qa' },
              validacao_area: { validacao: 'qa' }, validacao: { release: 'pmpo' },
              release: { teste_release: 'dev' }, teste_release: { concluido: 'qa' } },
  fix:      { em_andamento: { validacao_area: 'dev' }, validacao_area: { validacao: 'qa' },
              validacao: { release: 'pmpo' }, release: { teste_release: 'dev' }, teste_release: { concluido: 'qa' } },
  spike:    { em_andamento: { analise_qa: 'dev' }, analise_qa: { validacao: 'qa' }, validacao: { concluido: 'pmpo' } },
};
// Quem devolve ao dev, por etapa de onde o card sai.
const QA_QUEM_DEVOLVE = { analise_qa: 'qa', validacao_area: 'qa', validacao: 'pmpo', release: 'pmpo', teste_release: 'qa' };

function caminhoQa(m) {
  if (m && m.spike === true) return 'spike';
  return String((m && m.tipo) || '').trim().toLowerCase() === 'sustentacao' ? 'fix' : 'evolucao';
}
/** A regra nova vale para este card? So com a chave ligada, e para o card que
 *  ja entrou na esteira (carimbo) ou que ainda nao passou de Em andamento. */
function esteiraQaVale(velha, hoje) {
  if (!ESTEIRA_QA_LIGADA) return false;
  if (ESTEIRA_QA_DESDE && String(hoje || hojeBR()) < ESTEIRA_QA_DESDE) return false;
  if (!velha) return false;
  if (velha.esteira_qa_em) return true;
  const e = String(velha.status_planejamento || '');
  return !QA_ETAPAS_DA_ESTEIRA.includes(e) && e !== 'concluido' && e !== 'negada';
}
/** O destino de quem entrega (dev), pelo tipo do card. */
function destinoDaEntregaQa(m) {
  const c = caminhoQa(m);
  if (c === 'spike') return ETAPA_QA;
  if (c === 'fix') return homologada(m) ? 'validacao' : 'validacao_area';
  return ETAPA_QA;
}
/** O movimento `de` -> `para` por quem tem os `papeis` ('dev', 'qa', 'pmpo',
 *  'admin'). Devolve { ok, tipo: 'passo'|'devolucao'|'fora', motivo? }.
 *  `motivo` e o texto que a pessoa escreveu (obrigatorio na devolucao e no
 *  movimento fora do caminho). Movimento antes de Em andamento nao e da esteira. */
function movimentoQa(m, de, para, papeis, motivo) {
  de = String(de || ''); para = String(para || '');
  if (de === para) return { ok: true, tipo: 'nada' };
  const naEsteira = de === 'em_andamento' || QA_ETAPAS_DA_ESTEIRA.includes(de) || de === 'concluido' ||
                    QA_ETAPAS_DA_ESTEIRA.includes(para);
  if (!naEsteira) return { ok: true, tipo: 'antes' };
  const tem = (p) => papeis.includes(p);
  const txt = String(motivo || '').trim();
  let passo = ((QA_MATRIZ[caminhoQa(m)] || {})[de] || {})[para];
  // O fix vai ao PM/PO direto so com a homologacao ja registrada (regra de antes da esteira).
  if (!passo && caminhoQa(m) === 'fix' && de === 'em_andamento' && para === 'validacao' && homologada(m)) passo = 'dev';
  /* JA EM PRODUCAO NAO PASSA PELA RELEASE (22/12/2026): "apos validacao PM/PO
     precisa ir para Release apenas o que nao estiver em producao". O card com a
     main comprovada (ou marca de producao), Dados/BI, epico ou justificativa
     aprovada conclui direto do PM/PO — o mesmo `vaiDiretoAoConcluido` da tela. */
  if (!passo && de === 'validacao' && para === 'concluido' && naoEsperaRelease(m)) passo = 'pmpo';
  // Sem validacao da area: o PM/PO conclui sem producao (22/12/2026).
  if (!passo && de === 'validacao' && para === 'concluido' && semValidacaoDaArea(m)) passo = 'pmpo';
  if (passo && (tem(passo) || (passo === 'pmpo' && tem('admin')))) {
    return { ok: true, tipo: 'passo', quem: passo };
  }
  // O FIX JA ESTA EM PRODUCAO (AX-2654): do Teste de Release nao volta ao dev;
  // reprovado, conclui e abre a Sustentacao ligada (`reprovar` da qa-mover).
  const fixNoRelease = caminhoQa(m) === 'fix' && de === 'teste_release' && para === 'em_andamento';
  if (fixNoRelease && !tem('admin')) {
    return { ok: false, campo: 'reprovar', motivo: 'O fix já está em produção e não volta ao dev: use "Reprovar no release", que conclui e abre um card de Sustentação ligado.' };
  }
  if (para === 'em_andamento' && QA_QUEM_DEVOLVE[de] && !fixNoRelease) {
    const quem = QA_QUEM_DEVOLVE[de];
    if (!(tem(quem) || tem('admin') || (quem === 'pmpo' && tem('pmpo')))) {
      return { ok: false, motivo: 'Devolver ao dev a partir de ' + (TRAVA_GIT_NOME[de] || de) + ' é de quem cuida da etapa (' + (quem === 'qa' ? 'QA' : 'PM/PO') + ').' };
    }
    if (txt.length < 10) return { ok: false, campo: 'motivo', motivo: 'Diga o motivo da devolução (pelo menos 10 caracteres): é o que o dev lê.' };
    return { ok: true, tipo: 'devolucao' };
  }
  /* O DEVOLVER DO PM/PO (27/12/2026): as telas devolvem da Validacao PM/PO para
     Planejado (`DEVOLUCAO.ETAPA_AO_DEVOLVER`). E devolucao como as outras: pede o
     motivo, conta em `qa_devolucoes` e fecha a passagem. */
  if (de === 'validacao' && para === 'planejado' && (tem('pmpo') || tem('admin'))) {
    if (txt.length < 10) return { ok: false, campo: 'motivo', motivo: 'Diga o motivo da devolução (pelo menos 10 caracteres): é o que o dev lê.' };
    return { ok: true, tipo: 'devolucao' };
  }
  /* NEGAR NA ESTEIRA (23/12/2026, AX-2467): o Negar das telas grava o motivo em
     `motivo_negacao` (obrigatorio la), nao em `qa_motivo`; sem isto o admin nao
     negava card nenhum da esteira e a tela so via o erro. */
  if (tem('admin') && para === 'negada' && txt) return { ok: true, tipo: 'fora' };
  if (tem('admin')) {
    if (txt.length < 10) {
      return { ok: false, campo: 'motivo', motivo: 'Movimento fora do caminho da esteira de QA (' + (TRAVA_GIT_NOME[de] || de) + ' → ' +
               (TRAVA_GIT_NOME[para] || para) + '): diga o motivo (pelo menos 10 caracteres).' };
    }
    return { ok: true, tipo: 'fora' };
  }
  const esperado = Object.keys((QA_MATRIZ[caminhoQa(m)] || {})[de] || {});
  return { ok: false, motivo: 'Na esteira de QA, ' + (TRAVA_GIT_NOME[de] || de) + ' segue para ' +
           (esperado.map(e => TRAVA_GIT_NOME[e] || e).join(' ou ') || 'nenhuma etapa por aqui') +
           (passo ? ', e esse passo é do ' + ({ dev: 'dev', qa: 'QA', pmpo: 'PM/PO' })[passo] + '.' : '.') };
}
/** Os papeis de quem grava, sobre UM card. A segregacao mora aqui: quem e o dev
 *  do card nao age como QA dele, ainda que tenha a marca. */
function papeisQa(ident, papelConta, m) {
  const u = (ident && ident.usuario) || {};
  const papeis = [];
  if (papelConta === 'admin') papeis.push('admin', 'pmpo');
  if (papelConta === 'dev' || papelConta === 'analista' || papelConta === 'admin') papeis.push('dev');
  if (u.qa && !ehDevDoCard(ident, m)) papeis.push('qa');
  return papeis;
}
const normaNomeQa = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
/** A pessoa da sessao e o QA deste card? (nome da conta ou nomes declarados) */
function ehQaDoCard(ident, m) {
  const u = (ident && ident.usuario) || {};
  const meus = [...String(u.nome_demandas || '').split(/[\/,;]/), String(u.nome || '')]
    .map(x => x.trim()).filter(Boolean).map(normaNomeQa);
  return !!(m && m.qa) && meus.includes(normaNomeQa(m.qa));
}
function ehDevDoCard(ident, m) {
  if (!SEGREGACAO_QA) return false;
  const u = (ident && ident.usuario) || {};
  const meus = [...String(u.nome_demandas || '').split(/[\/,;]/), String(u.nome || '')]
    .map(x => x.trim()).filter(Boolean).map(normaNomeQa);
  if (!meus.length) return false;
  return String((m && m.dev) || '').split(/[\/,;]/).map(x => x.trim()).filter(Boolean)
    .some(n => meus.includes(normaNomeQa(n)));
}
/* SEM OS DOIS TEXTOS, NAO ENTRA NA ANALISE QA (29/12/2026): "preciso de uma trava
   pro pessoal nao passar a task pra Analise de QA se o resumo da entrega ou o que
   foi implementado estiver vazia. Via interface ou API". Vale para toda porta e
   todo papel, inclusive o admin: por isso mora em `travaMovimentosQa`, por onde
   passam o publish, o dev-publish e a API. So na ENTRADA: o card que ja esta na
   Analise QA segue. O fix nao passa por aqui (vai direto a area). */
function faltaTextoParaQa(m) {
  const falta = [];
  if (!String((m && m.resumo_entrega) || '').trim()) falta.push({ campo: 'resumo_entrega', rotulo: 'o resumo da entrega' });
  if (!String((m && m.implementacao) || '').trim()) falta.push({ campo: 'implementacao', rotulo: 'o que foi implementado' });
  if (!falta.length) return null;
  return { campo: falta[0].campo, campos: falta.map(f => f.campo),
           motivo: 'Para ir à Análise QA, preencha ' + falta.map(f => f.rotulo).join(' e ') +
                   ' (' + falta.map(f => f.campo).join(', ') + '): é por esses textos que o QA testa.' };
}
/** Confere os movimentos de uma gravacao inteira (publish, dev-publish, API).
 *  Devolve as recusas; nos aceitos carimba a esteira, conta a devolucao e
 *  escreve a trilha. O motivo vem no proprio card (`qa_motivo`), que a tela
 *  manda junto, e nao fica gravado solto: vai para a trilha. */
function travaMovimentosQa(recebido, servidor, ident, papelConta, quem, opcoes) {
  const recusas = [];
  if (!ESTEIRA_QA_LIGADA || !recebido || !Array.isArray(recebido.melhorias)) return recusas;
  const antes = new Map();
  for (const v of (servidor && servidor.melhorias) || []) if (v && v.id) antes.set(v.id, v);
  const hoje = hojeBR();
  for (const m of recebido.melhorias) {
    const velha = m && antes.get(m.id);
    const para = String((m && m.status_planejamento) || '');
    const faltaQa = m && para === ETAPA_QA && m.epico !== true &&
                    String((velha && velha.status_planejamento) || '') !== ETAPA_QA ? faltaTextoParaQa(m) : null;
    if (faltaQa) {
      recusas.push({ id: m.id, codigo: m.codigo || m.id || m.titulo, de: String((velha && velha.status_planejamento) || ''), para,
                     campo: faltaQa.campo, motivo: faltaQa.motivo });
      continue;
    }
    if (!velha) { if (m) delete m.qa_motivo; continue; }
    const de = String(velha.status_planejamento || '');
    // O Negar traz o motivo no campo da negativa (AX-2467).
    // O Devolver do PM/PO escreve o motivo em `validacao_obs`; vale o texto NOVO, nao o da devolucao anterior.
    const obsNova = de === 'validacao' && para === 'planejado' && String(m.validacao_obs || '') !== String(velha.validacao_obs || '');
    const motivo = m.qa_motivo || (para === 'negada' ? m.motivo_negacao : obsNova ? m.validacao_obs : '');
    const roteiro = String(m.qa_roteiro || '').trim().slice(0, 4000);
    const evidencias = evidenciasValidas(m.qa_evidencias);
    const checklist = m.qa_checklist ? checklistRelease(m.qa_checklist) : null;
    delete m.qa_motivo; delete m.qa_roteiro; delete m.qa_evidencias; delete m.qa_checklist;
    // Os campos da esteira sao do servidor: o corpo nao os reescreve.
    for (const k of ['esteira_qa_em', 'qa_devolucoes', 'qa_trilha', 'qa_testes', 'release_resultado', 'release_qa', 'aprovacao_parcial']) {
      if (velha[k] === undefined) delete m[k]; else m[k] = JSON.parse(JSON.stringify(velha[k]));
    }
    // A reprovacao do fix no release ja foi conferida pela rota qa-mover (AX-2654).
    if (opcoes && opcoes.reprovado && opcoes.reprovado === m.id) continue;
    /* VOLTOU PARA A AREA, VALIDA DE NOVO (27/12/2026): o card devolvido guardava a
       validacao da entrega anterior, e a area nao conseguia validar a nova ("Já validado"). */
    if (para === 'validacao_area' && de !== para) delete m.area_validada;
    if (de === para || !esteiraQaVale(velha, hoje) || m.epico === true) continue;
    /* A VALIDACAO DA AREA (22/12/2026) ja foi conferida pela rota `validar-area`
       (QA ou produto, nunca o dev do card): passo do QA, texto e evidencia opcionais. */
    const validouArea = !!(opcoes && opcoes.validadoArea === m.id && de === 'validacao_area' && para === 'validacao');
    const r = validouArea ? { ok: true, tipo: 'passo', quem: 'qa' } : movimentoQa(m, de, para, papeisQa(ident, papelConta, m), motivo);
    if (!r.ok) { recusas.push({ id: m.id, codigo: m.codigo || m.id, de, para, motivo: r.motivo, campo: r.campo || '' }); continue; }
    if (r.tipo === 'antes') continue;
    /* O PASSO DO QA LEVA A ANALISE ESCRITA (AX-2653; espaco do QA, 22/12/2026:
       "texto obrigatorio, anexo opcional"). A validacao da release so tem a obs,
       opcional, e nao pede mais o checklist (22/12/2026). */
    if (r.tipo === 'passo' && r.quem === 'qa' && !validouArea && de !== 'teste_release' && roteiro.length < 10) {
      recusas.push({ id: m.id, codigo: m.codigo || m.id, de, para, campo: 'roteiro',
                     motivo: 'Para aprovar, escreva a análise do QA: o que foi testado (pelo menos 10 caracteres). O anexo é opcional.' });
      continue;
    }
    // O que fecha a passagem aberta: resultado, motivo, roteiro e evidencias.
    const aberta = passagemAberta(m);
    if (aberta && aberta.etapa === de) {
      aberta.resultado = r.tipo === 'devolucao' ? 'devolvido' : r.tipo === 'fora' ? 'movido' : 'aprovado';
      if (motivo) aberta.motivo = String(motivo).trim().slice(0, 1000);
      if (roteiro) aberta.roteiro = roteiro;
      if (evidencias.length) aberta.evidencias = evidencias;
      if (checklist) aberta.checklist = checklist;
    }
    // A evidencia tambem entra nos anexos do card, onde as telas ja a mostram e baixam.
    if (evidencias.length) {
      const ja = new Set((Array.isArray(m.anexos) ? m.anexos : []).map(x => x && x.chave));
      m.anexos = (Array.isArray(m.anexos) ? m.anexos : []).concat(evidencias.filter(e => !ja.has(e.chave))
        .map(e => ({ nome: 'Evidência QA · ' + e.nome, tipo: e.tipo, chave: e.chave })));
    }
    if (de === 'em_andamento' && !m.esteira_qa_em) m.esteira_qa_em = hoje;
    if (r.tipo === 'devolucao') m.qa_devolucoes = (Number(velha.qa_devolucoes) || 0) + 1;
    m.qa_trilha = (Array.isArray(velha.qa_trilha) ? velha.qa_trilha : []).concat([{
      de, para, tipo: r.tipo, por: String(quem || '').slice(0, 120), em: new Date().toISOString(),
      motivo: String(motivo || '').trim().slice(0, 1000),
    }]).slice(-60);
  }
  return recusas;
}
/* ═══ QUEM TESTA O CARD (EP-035, AX-2652) ═════════════════════════════════
 *
 * "Todo card que chega ao QA ja chega com a pessoa que vai testar." O campo
 * `qa` do card e como o `dev`: o nome da pessoa nas demandas.
 *
 * AUTOMATICO NA ENTRADA DAS ETAPAS DO QA (Analise QA, Validacao da area de card
 * da esteira e Teste de Release): com um QA ativo, ele; com mais de um, o de
 * menor fila; nunca o dev do card. Roda em toda gravacao, junto da promocao da
 * area (`esteiraQaAtribui`), entao pega tambem o que o sistema moveu sozinho
 * (a main comprovada que leva a Release ao Teste de Release).
 *
 * TROCA A MAO so pelo PM/PO (admin) ou por um QA, para outro QA ativo que nao
 * seja o dev do card; o resto volta ao valor do servidor. Toda troca vai para a
 * trilha. O QA recebe aviso pela mensageria da V2 (`qa_atribuido`). */
const QA_ETAPAS_DO_QA = ['analise_qa', 'validacao_area', 'teste_release'];
// Onde o QA decide a justificativa sem codigo no git e a recusa devolve ao dev (22/12/2026).
const QA_ETAPAS_DEVOLVE_JUSTIFICATIVA = ['analise_qa', 'validacao_area'];

async function contasQaAtivas(env) {
  if (!ESTEIRA_QA_LIGADA || !env || !env.POKER_DB) return [];
  try {
    const r = await env.POKER_DB.prepare(
      `SELECT login, nome, nome_demandas, v2_id FROM usuario
        WHERE qa = 1 AND ativo = 1 AND COALESCE(pendente, 0) = 0 ORDER BY nome`).all();
    return r.results || [];
  } catch (_) { return []; }
}
/** O nome com que o QA aparece no card: o primeiro declarado, ou o da conta. */
function nomeQaDaConta(c) {
  const d = String((c && c.nome_demandas) || '').split(/[\/,;]/).map(x => x.trim()).filter(Boolean)[0];
  return d || String((c && c.nome) || '').trim();
}
function ehDevPeloNome(m, nome) {
  const n = normaNomeQa(nome);
  return !!n && String((m && m.dev) || '').split(/[\/,;]/).map(x => normaNomeQa(x)).filter(Boolean).includes(n);
}
function qaNaEtapaDoQa(m) {
  const e = String((m && m.status_planejamento) || '');
  return QA_ETAPAS_DO_QA.includes(e) && (e !== 'validacao_area' || !!m.esteira_qa_em);
}
/** A fila de cada QA: cards dele nas etapas do QA. */
function filaDoQa(data, nome) {
  const n = normaNomeQa(nome);
  return ((data && data.melhorias) || []).filter(m => m && !m.oculto && !m.mesclado_em && qaNaEtapaDoQa(m) &&
    normaNomeQa(m.qa) === n).length;
}
/** Quem testa: o QA ativo de menor fila que nao e o dev do card (empate: nome). */
function escolheQa(data, m, contas) {
  const todos = (contas || []).map(nomeQaDaConta).filter(Boolean);
  let nomes = todos.filter(n => !ehDevPeloNome(m, n));
  // Sem segregacao, o unico QA (o dev do card) tambem testa: prefere outro, se houver.
  if (!nomes.length && !SEGREGACAO_QA) nomes = todos;
  if (!nomes.length) return '';
  return nomes.map(n => ({ n, f: filaDoQa(data, n) }))
    .sort((a, b) => a.f - b.f || a.n.localeCompare(b.n))[0].n;
}
function trilhaQa(m, item) {
  m.qa_trilha = (Array.isArray(m.qa_trilha) ? m.qa_trilha : []).concat([item]).slice(-60);
}
/* SO A ENTRADA NA ANALISE QA AVISA (30/12/2026): "a mensagem deve acontecer
   apenas para novos entrantes para Analise de QA, demais passos de QA nao mandar".
   Validacao da area e Teste de Release seguem atribuindo o QA, sem mensagem. */
function avisaQa(fila, m, nome) {
  if (String((m && m.status_planejamento) || '') !== 'analise_qa') return;
  if (fila && nome) (fila.avisos = fila.avisos || []).push({ tipo: 'qa_atribuido', id: m.id, codigo: m.codigo || '', quem: nome });
}
/** A TROCA A MAO, numa gravacao inteira. Devolve os codigos revertidos. */
function travaQaManual(recebido, servidor, ident, papelConta, quem, contas, fila) {
  const revertidos = [];
  if (!ESTEIRA_QA_LIGADA || !recebido || !Array.isArray(recebido.melhorias)) return revertidos;
  const antes = new Map();
  for (const v of (servidor && servidor.melhorias) || []) if (v && v.id) antes.set(v.id, v);
  const podeTrocar = papelConta === 'admin' || !!(ident && ident.usuario && ident.usuario.qa);
  const validos = new Set((contas || []).map(c => normaNomeQa(nomeQaDaConta(c))));
  for (const m of recebido.melhorias) {
    const velha = m && antes.get(m.id);
    if (!velha) { if (m) delete m.qa; continue; }   // cadastro novo nasce sem QA
    const era = String(velha.qa || '');
    const vem = m.qa === undefined ? era : String(m.qa || '').trim();
    if (vem === era) { if (era) m.qa = era; else delete m.qa; continue; }
    const ok = podeTrocar && (!vem || (validos.has(normaNomeQa(vem)) && (!SEGREGACAO_QA || !ehDevPeloNome(m, vem))));
    if (!ok) { if (era) m.qa = era; else delete m.qa; revertidos.push(m.codigo || m.id); continue; }
    if (vem) m.qa = vem; else delete m.qa;
    trilhaQa(m, { tipo: 'qa', de: era, para: vem, por: String(quem || '').slice(0, 120), em: new Date().toISOString(), motivo: '' });
    if (vem && qaNaEtapaDoQa(m)) avisaQa(fila, m, vem);
  }
  return revertidos;
}
/** O AUTOMATICO: card nas etapas do QA sem QA (ou com o proprio dev) ganha um. */
function atribuiQaAuto(data, contas, fila) {
  const feitos = [];
  if (!ESTEIRA_QA_LIGADA || !data || !Array.isArray(data.melhorias) || !(contas || []).length) return feitos;
  for (const m of data.melhorias) {
    if (!m || m.oculto || m.mesclado_em || m.epico === true || !qaNaEtapaDoQa(m)) continue;
    if (m.qa && !ehDevPeloNome(m, m.qa)) continue;
    const nome = escolheQa(data, m, contas);
    if (!nome || nome === m.qa) continue;
    trilhaQa(m, { tipo: 'qa_auto', de: String(m.qa || ''), para: nome, por: 'AXIS', em: new Date().toISOString(),
                  motivo: 'menor fila entre os QAs ativos' });
    m.qa = nome;
    avisaQa(fila, m, nome);
    feitos.push({ codigo: m.codigo || m.id, qa: nome });
  }
  return feitos;
}
/* ═══ AS PASSAGENS PELO QA (EP-035, AX-2653) ══════════════════════════════
 *
 * "Acompanhar o tempo de cada teste e guardar as evidencias, para medir o
 *  trabalho de QA." Cada entrada numa etapa do QA abre um registro em
 * `qa_testes`: { etapa, qa, fila_em, inicio_em, fim_em, resultado, motivo,
 * roteiro, evidencias }. O "Iniciar teste" marca o `inicio_em`; a saida fecha.
 *
 * QUEM ABRE E FECHA E A ETAPA DO CARD, conferida em toda gravacao: assim o que
 * o sistema move sozinho (a main que leva ao Teste de Release, a area vencida
 * que segue ao PM/PO) tambem fica registrado. O movimento do QA, antes, deixa
 * na passagem aberta o resultado, o motivo, o roteiro e as evidencias. */
/* ═══ O TESTE DE RELEASE (EP-035, AX-2654) ════════════════════════════════
 *
 * "Validar os pacotes das versoes e cruzar homolog x producao." O QA conclui
 * o card com o CHECKLIST preenchido (guardado na passagem do Teste de Release):
 * versao ou tag e repositorios; PR de release e o commit em homolog x o commit
 * em main; data e hora do deploy em producao; migrations; variaveis de ambiente
 * e chaves iguais entre homolog e producao; smoke test em producao (com a
 * evidencia, que o passo do QA ja exige).
 *
 * FIX REPROVADO NAO VOLTA (ja esta em producao): o QA reprova com motivo e
 * evidencia, o original conclui com o resultado "reprovado no release" e um
 * card de Sustentacao novo nasce ligado a ele. Evolucao reprovada volta ao dev
 * pela devolucao de sempre. */
const QA_CHECKLIST_RELEASE = {
  versao: 'versão ou tag do pacote', repositorios: 'repositórios', pr_release: 'PR de release',
  commit_homolog: 'commit em homolog', commit_main: 'commit em main', deploy_em: 'data e hora do deploy em produção',
  migrations: 'migrations', variaveis: 'variáveis de ambiente e chaves', smoke: 'smoke test em produção',
};
function checklistRelease(v) {
  const x = v && typeof v === 'object' ? v : {};
  const ck = {};
  for (const k of Object.keys(QA_CHECKLIST_RELEASE)) ck[k] = String(x[k] == null ? '' : x[k]).trim().slice(0, k === 'smoke' ? 2000 : 300);
  return ck;
}
/** O que falta para APROVAR o release. Variaveis diferentes nao aprovam. */
function checklistReleaseFalta(ck) {
  const falta = Object.keys(QA_CHECKLIST_RELEASE).filter(k => !ck[k]).map(k => QA_CHECKLIST_RELEASE[k]);
  if (ck.migrations && !['aplicadas', 'nao_ha'].includes(ck.migrations)) falta.push('migrations (aplicadas ou não há)');
  if (ck.variaveis && ck.variaveis !== 'iguais') falta.push('variáveis iguais entre homolog e produção');
  if (ck.smoke && ck.smoke.length < 10) falta.push('smoke test (descreva o que foi conferido)');
  return falta;
}
/** O card de Sustentacao que nasce do fix reprovado no release. */
function cardDoFixReprovado(orig, motivo, quem, hoje) {
  return {
    id: uid(),
    titulo: ('Correção: ' + String(orig.titulo || '')).slice(0, 200),
    descricao: 'OBJETIVO\nCorrigir o que foi reprovado no Teste de Release de ' + (orig.codigo || orig.id) + '.\n\n' +
               'MOTIVO DA REPROVAÇÃO\n' + String(motivo || '').slice(0, 1500) + '\n\nORIGEM\n' + (orig.codigo || orig.id) + ' (' +
               String(orig.titulo || '').slice(0, 200) + '), reprovado no release por ' + quem + ' em ' + hoje + '.',
    tipo: 'sustentacao', tema_id: orig.tema_id || '', dev: orig.dev || '', solicitante: orig.solicitante || '',
    origem: 'reprovado no release', status_planejamento: 'backlog', status: 'recebida',
    data_solicitacao: hoje, criado_em: new Date().toISOString(), projeto_id: orig.projeto_id || '',
    reprovado_de: orig.id, links: [], anexos: [],
  };
}
/* A APROVACAO PARCIAL (22/12/2026): "o QA devera abrir novas tasks e ja cair
   para a proxima sprint e ter mencao da task que foi aprovada parcialmente".
   Desde 30/12/2026 cada task nasce no BACKLOG, sem sprint ("toda demanda que e
   aberta deve cair em backlog e apenas o produto alocar sprint"), com o mesmo dev,
   tema, tipo, projeto e solicitante, sem pontos (saem do poker), e leva na
   descricao e em `aprovacao_parcial_de` o card de origem. */
const PARCIAL_MAX_TASKS = 10;
function sprintSeguinteW(dia, fer) {
  const atual = sprintDaDataW(dia, fer), fim = fimDaSprintW(atual, fer);
  if (!fim) return '';
  // Dia a dia, como `SPRINTPO.sprintSeguinte`: o sabado depois da ultima do mes
  // ainda cai no mes velho (sprintDaDataW devolve a ultima dele).
  const d = new Date(fim + 'T12:00:00Z');
  for (let i = 0; i < 10; i++) {
    d.setUTCDate(d.getUTCDate() + 1);
    const s = sprintDaDataW(d.toISOString().slice(0, 10), fer);
    if (s && s !== atual) return s;
  }
  return '';
}
function tasksDaAprovacaoParcial(lista) {
  const l = (Array.isArray(lista) ? lista : []).map(t => ({ titulo: limpaTexto(t && t.titulo, 200) || '', falta: limpaTexto(t && t.falta, 3000) || '' }))
    .filter(t => t.titulo || t.falta);
  if (!l.length) return { erro: 'Para aprovar parcialmente, abra ao menos uma task com o que ficou de fora.' };
  if (l.length > PARCIAL_MAX_TASKS) return { erro: 'No máximo ' + PARCIAL_MAX_TASKS + ' tasks por aprovação parcial.' };
  const ruim = l.find(t => t.titulo.length < 5 || t.falta.length < 10);
  if (ruim) return { erro: 'Cada task nova precisa de título (pelo menos 5 caracteres) e do que falta fazer (pelo menos 10).' };
  return { tasks: l };
}
function cardDaAprovacaoParcial(orig, t, quem, hoje) {
  return {
    id: uid(),
    titulo: t.titulo,
    descricao: 'OBJETIVO\n' + t.falta + '\n\nORIGEM\nAprovação parcial de ' + (orig.codigo || orig.id) + ' (' +
               String(orig.titulo || '').slice(0, 200) + '), pelo QA ' + quem + ' em ' + hoje + '.',
    tipo: orig.tipo || 'evolucao', tema_id: orig.tema_id || '', dev: orig.dev || '', solicitante: orig.solicitante || '',
    origem: 'aprovação parcial', status_planejamento: 'backlog', status: 'recebida',
    data_solicitacao: hoje, criado_em: new Date().toISOString(), projeto_id: orig.projeto_id || '',
    aprovacao_parcial_de: orig.id, links: [], anexos: [],
    /* VINCULADA AO CARD DO QA (23/12/2026): "abrir task vinculada a demanda do
       QA (deixar referenciado)". Elo PARTE (vinculo.js): a task aparece
       pendurada no card de origem e o card lista a task, sem travar o avanco
       dele (`is_dependency: false`) — o card aprovado segue na esteira. */
    parent_id: orig.id, is_dependency: false,
  };
}
function passagemAberta(m) {
  const l = Array.isArray(m && m.qa_testes) ? m.qa_testes : [];
  const u = l[l.length - 1];
  return u && !u.fim_em ? u : null;
}
function evidenciasValidas(lista) {
  return (Array.isArray(lista) ? lista : []).filter(e => e && /^a\/[a-z0-9-]+$/.test(String(e.chave || '')))
    .slice(0, 10).map(e => ({ chave: String(e.chave), nome: limpaTexto(e.nome, 160) || 'evidencia', tipo: String(e.tipo || '').slice(0, 80) }));
}
function passagensQa(data, agora) {
  if (!ESTEIRA_QA_LIGADA || !data || !Array.isArray(data.melhorias)) return;
  const quando = agora || new Date().toISOString();
  for (const m of data.melhorias) {
    if (!m || m.oculto || m.mesclado_em || m.epico === true) continue;
    const aberta = passagemAberta(m);
    const etapa = String(m.status_planejamento || '');
    const noQa = qaNaEtapaDoQa(m);
    if (!noQa && !aberta) continue;
    if (aberta && (!noQa || aberta.etapa !== etapa)) {
      aberta.fim_em = quando;
      if (!aberta.resultado) aberta.resultado = etapa === 'em_andamento' ? 'devolvido' : 'aprovado';
    }
    if (noQa && (!aberta || aberta.etapa !== etapa)) {
      m.qa_testes = (Array.isArray(m.qa_testes) ? m.qa_testes : []).concat([{ etapa, qa: String(m.qa || ''), fila_em: quando,
        inicio_em: '', fim_em: '', resultado: '', motivo: '', roteiro: '', evidencias: [] }]).slice(-40);
    } else if (noQa && aberta && m.qa && aberta.qa !== m.qa) {
      aberta.qa = String(m.qa);
    }
  }
}
async function esteiraQaAtribui(env, data, fila) {
  if (!ESTEIRA_QA_LIGADA) return [];
  const feitos = atribuiQaAuto(data, await contasQaAtivas(env), fila);
  passagensQa(data);
  return feitos;
}

/* ═══ A RELEASE DOCUMENTADA E LIGADA AO GIT (EP-035, AX-2655) ═══════════════
 *
 * "Cada release testada vira documentacao para uso futuro, ligada ao git."
 *
 * O REGISTRO MORA NOS CARDS: cada card que sai do Teste de Release (aprovado ou
 * fix reprovado) leva `release_qa` com a chave da release (repositorio + PR de
 * release, ou a versao), a tag, os commits, o link do PR, o link da Release no
 * GitHub e a chave do relatorio. A release e o conjunto dos cards com a mesma
 * chave: a busca (versao, repositorio, card, periodo) roda sobre eles.
 *
 * O RELATORIO EM PDF (gerado aqui, sem dependencia) e refeito a cada card que
 * conclui, na MESMA chave do armazenamento: o anexo de todos os cards da
 * release aponta sempre para a versao mais nova.
 *
 * O GIT LEVA SO NOTAS E LINKS: a Release (tag da versao) com cards e resultado
 * e o comentario no PR de release com o checklist. Evidencias, motivos e o
 * texto do smoke test ficam no AXIS (podem ter dado pessoal, LGPD). A
 * publicacao no GitHub nao trava o QA: falhou, o card grava e a resposta diz.
 */
const RELEASE_RE_PR = /github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/i;
function chaveRelease(ck, m) {
  const pr = String((ck && ck.pr_release) || '').trim();
  let repo = '', numero = '';
  let x = pr.match(RELEASE_RE_PR);
  if (x && x[1].toLowerCase() === TRAVA_GIT_ORG) { repo = x[2]; numero = x[3]; }
  if (!repo) {
    const n = pr.match(/^#?\s*(\d{1,7})$/) || pr.match(/#(\d{1,7})/);
    const r = String((ck && ck.repositorios) || '').split(/[,;\s]+/).filter(Boolean)[0] || '';
    if (n && r) { repo = r.replace(/^.*\//, '').replace(/[^\w.-]/g, ''); numero = n[1]; }
  }
  if (!repo) {
    x = String((m && m.git_prova && m.git_prova.main_pr) || '').match(RELEASE_RE_PR);
    if (x && x[1].toLowerCase() === TRAVA_GIT_ORG) { repo = x[2]; numero = x[3]; }
  }
  const versao = String((ck && ck.versao) || '').trim().slice(0, 60);
  if (!repo && !versao) return null;
  const id = ('rel-' + (repo || 'sem-repo') + '-' + (numero || versao)).toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/-$/, '').slice(0, 80);
  const base = 'https://github.com/' + TRAVA_GIT_ORG + '/' + repo;
  return {
    id, repo, numero, versao,
    pr_url: repo && numero ? base + '/pull/' + numero : (/^https:\/\/github\.com\//.test(pr) ? pr : ''),
    tag_url: repo && versao ? base + '/releases/tag/' + encodeURIComponent(versao) : '',
    relatorio: 'a/' + id,
  };
}
/** A ultima passagem do Teste de Release do card (com resultado e checklist). */
function passagemDoRelease(m) {
  const ps = (Array.isArray(m && m.qa_testes) ? m.qa_testes : []).filter(p => p && p.etapa === 'teste_release' && p.fim_em);
  return ps[ps.length - 1] || null;
}
/** Os cards da release, cada um com o que o relatorio e as notas mostram. */
function membrosRelease(data, id) {
  const porId = new Map(((data && data.melhorias) || []).map(x => [x && x.id, x]));
  return ((data && data.melhorias) || []).filter(m => m && !m.mesclado_em && m.release_qa && m.release_qa.id === id).map(m => {
    const p = passagemDoRelease(m) || {};
    const sus = m.release_resultado && m.release_resultado.sustentacao_id && porId.get(m.release_resultado.sustentacao_id);
    return {
      id: m.id, codigo: m.codigo || m.id, titulo: String(m.titulo || ''), tipo: caminhoQa(m) === 'fix' ? 'Fix (Sustentação)' : 'Evolução',
      resultado: m.release_resultado && m.release_resultado.resultado ? m.release_resultado.resultado : (p.resultado || 'aprovado'),
      qa: p.qa || m.qa || '', em: String(p.fim_em || '').slice(0, 16).replace('T', ' '), motivo: m.release_resultado ? m.release_resultado.motivo || '' : '',
      sustentacao: sus ? (sus.codigo || sus.id) : '', checklist: p.checklist || null,
      evidencias: (p.evidencias || []).map(e => e.nome || e.chave),
    };
  });
}
const CK_NOME_CURTO = { versao: 'Versão ou tag', repositorios: 'Repositórios', pr_release: 'PR de release', commit_homolog: 'Commit em homolog',
                        commit_main: 'Commit em main', deploy_em: 'Deploy em produção', migrations: 'Migrations', variaveis: 'Variáveis e chaves', smoke: 'Smoke test' };
function ckValor(k, v) {
  if (k === 'migrations') return v === 'nao_ha' ? 'não há' : v === 'aplicadas' ? 'aplicadas em produção' : v;
  if (k === 'variaveis') return v === 'iguais' ? 'iguais entre homolog e produção' : v;
  return v;
}
/** Notas da Release no GitHub: so cards, resultado e o checklist resumido. */
function notasRelease(rel, ck, membros) {
  const l = ['Teste de Release registrado no AXIS.', ''];
  if (rel.pr_url) l.push('PR de release: ' + rel.pr_url);
  if (ck) {
    l.push('Commit em homolog: `' + (ck.commit_homolog || '-') + '` · commit em main: `' + (ck.commit_main || '-') + '`' +
           (ck.commit_homolog && ck.commit_main ? (ck.commit_homolog.slice(0, 7) === ck.commit_main.slice(0, 7) ? ' (iguais)' : ' (diferentes)') : ''));
    l.push('Deploy em produção: ' + (ck.deploy_em || '-') + ' · migrations: ' + ckValor('migrations', ck.migrations || '-') +
           ' · variáveis: ' + ckValor('variaveis', ck.variaveis || '-') + ' · smoke test: ' + (ck.smoke ? 'feito' : '-'));
  }
  l.push('', '| Card | Tipo | Resultado |', '|---|---|---|');
  for (const c of membros) {
    l.push('| [' + c.codigo + '](' + AXIS_URL + '#item/' + encodeURIComponent(c.codigo) + ') ' + c.titulo.replace(/\|/g, '/').slice(0, 90) + ' | ' +
           c.tipo + ' | ' + c.resultado + (c.sustentacao ? ' (correção em ' + c.sustentacao + ')' : '') + ' |');
  }
  l.push('', 'Relatório completo e evidências no AXIS (acesso com login): ' + AXIS_URL + '#paineis/releases');
  return l.join('\n').slice(0, 60000);
}
/** Comentario no PR de release: o resultado do checklist. */
function comentarioRelease(rel, ck, membros) {
  const reprov = membros.filter(c => /reprov/.test(c.resultado)).length;
  const l = ['**Teste de Release (AXIS)** · ' + (rel.versao || 'sem versão') + ' · ' + membros.length + ' card(s), ' +
             (membros.length - reprov) + ' aprovado(s)' + (reprov ? ', ' + reprov + ' reprovado(s)' : ''), ''];
  for (const k of Object.keys(CK_NOME_CURTO)) {
    if (k === 'smoke') { l.push('- [' + (ck && ck.smoke ? 'x' : ' ') + '] Smoke test em produção'); continue; }
    const v = ck && ck[k];
    const ok = k === 'variaveis' ? v === 'iguais' : !!v;
    l.push('- [' + (ok ? 'x' : ' ') + '] ' + CK_NOME_CURTO[k] + (v ? ': ' + ckValor(k, v) : ''));
  }
  if (rel.tag_url) l.push('', 'Release: ' + rel.tag_url);
  l.push('Relatório e evidências no AXIS: ' + AXIS_URL + '#paineis/releases');
  return l.join('\n');
}

/* ─── PDF minimo (texto, A4, Helvetica WinAnsi) ─────────────────────────── */
const PDF_W = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
  1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
  333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const PDF_ESPECIAL = { '\u2014': 0x97, '\u2013': 0x96, '\u201c': 0x93, '\u201d': 0x94, '\u2018': 0x91, '\u2019': 0x92, '\u2026': 0x85, '\u2022': 0x95 };
function pdfChar(ch) {
  if (PDF_ESPECIAL[ch]) return String.fromCharCode(PDF_ESPECIAL[ch]);
  const c = ch.charCodeAt(0);
  if (c === 9) return ' ';
  return (c >= 32 && c < 127) || (c >= 160 && c < 256) ? ch : '?';
}
function pdfLargura(txt, tam, negrito) {
  let w = 0;
  for (const ch of String(txt)) { const c = ch.charCodeAt(0); w += c >= 32 && c <= 126 ? PDF_W[c - 32] : 556; }
  return w * tam / 1000 * (negrito ? 1.07 : 1);
}
function pdfQuebra(txt, tam, negrito, max) {
  const out = [];
  for (const par of String(txt || '').split('\n')) {
    let lin = '';
    for (let pal of par.split(' ')) {
      while (pdfLargura(pal, tam, negrito) > max) {   // palavra maior que a linha (URL, hash)
        let i = 1; while (i < pal.length && pdfLargura(pal.slice(0, i + 1), tam, negrito) <= max) i++;
        if (lin) { out.push(lin); lin = ''; }
        out.push(pal.slice(0, i)); pal = pal.slice(i);
      }
      const t = lin ? lin + ' ' + pal : pal;
      if (pdfLargura(t, tam, negrito) <= max) lin = t; else { out.push(lin); lin = pal; }
    }
    out.push(lin);
  }
  return out;
}
/** blocos: [{ t: 'titulo'|'sub'|'secao'|'texto'|'rot', v, r }] -> bytes do PDF. */
function pdfRelatorio(blocos, rodape) {
  const L = 595, A = 842, M = 50, larg = L - 2 * M;
  const paginas = [];
  let ops = [], y = A - M;
  const novaPagina = () => { if (ops.length) paginas.push(ops); ops = []; y = A - M; };
  const esc = s => Array.from(String(s)).map(pdfChar).join('').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const escreve = (txt, x, tam, negrito, cor) => {
    ops.push((cor || '0.12 0.15 0.2') + ' rg BT /' + (negrito ? 'F2' : 'F1') + ' ' + tam + ' Tf ' + x.toFixed(1) + ' ' + y.toFixed(1) + ' Td (' + esc(txt) + ') Tj ET');
  };
  const cabe = (h) => { if (y - h < M + 20) novaPagina(); };
  for (const b of blocos) {
    if (b.t === 'titulo') { cabe(30); escreve(b.v, M, 18, true, '0.05 0.2 0.4'); y -= 24; continue; }
    if (b.t === 'sub') { for (const l of pdfQuebra(b.v, 10, false, larg)) { cabe(14); escreve(l, M, 10, false, '0.35 0.4 0.45'); y -= 14; } y -= 6;
                         ops.push('0.8 0.83 0.87 RG 0.8 w ' + M + ' ' + y.toFixed(1) + ' m ' + (L - M) + ' ' + y.toFixed(1) + ' l S'); y -= 14; continue; }
    if (b.t === 'secao') { y -= 6; cabe(40); escreve(String(b.v).toUpperCase(), M, 10.5, true, '0.05 0.2 0.4'); y -= 16; continue; }
    if (b.t === 'rot') {
      const lr = 150, ls = pdfQuebra(b.r, 9.5, false, larg - lr);
      cabe(13 * ls.length); escreve(b.v, M, 9.5, true, '0.35 0.4 0.45');
      ls.forEach((l, i) => { escreve(l, M + lr, 9.5, false); y -= 13; if (i < ls.length - 1) cabe(13); });
      continue;
    }
    const tam = b.tam || 9.5, neg = !!b.negrito;
    for (const l of pdfQuebra(b.v, tam, neg, larg - (b.recuo || 0))) { cabe(13); escreve(l, M + (b.recuo || 0), tam, neg); y -= 13; }
    y -= b.depois || 2;
  }
  novaPagina();
  const objs = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  const kids = [];
  paginas.forEach((p, i) => {
    const pe = '0.45 0.5 0.55 rg BT /F1 8 Tf ' + M + ' 30 Td (' + esc((rodape || '') + ' · Página ' + (i + 1) + ' de ' + paginas.length) + ') Tj ET';
    const conteudo = p.concat([pe]).join('\n');
    const np = 5 + i * 2, nc = np + 1;
    objs[np] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + L + ' ' + A + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + nc + ' 0 R >>';
    objs[nc] = '<< /Length ' + conteudo.length + ' >>\nstream\n' + conteudo + '\nendstream';
    kids.push(np + ' 0 R');
  });
  objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + kids.length + ' >>';
  let s = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offs = [];
  for (let i = 1; i < objs.length; i++) { offs[i] = s.length; s += i + ' 0 obj\n' + objs[i] + '\nendobj\n'; }
  const xref = s.length;
  s += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n' + offs.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  s += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i) & 255;
  return bytes;
}
/** O conteudo do Relatorio de Teste de Release. */
function blocosRelatorioRelease(rel, ck, membros, agora) {
  const b = [{ t: 'titulo', v: 'Relatório de Teste de Release' },
             { t: 'sub', v: [rel.repo || 'repositório não informado', rel.versao || 'sem versão', rel.numero ? 'PR #' + rel.numero : ''].filter(Boolean).join(' · ') +
               ' · gerado em ' + String(agora || '').slice(0, 16).replace('T', ' ') + ' (UTC)' }];
  const reprov = membros.filter(c => /reprov/.test(c.resultado)).length;
  const qas = Array.from(new Set(membros.map(c => c.qa).filter(Boolean))).join(', ');
  b.push({ t: 'secao', v: 'Resumo' },
         { t: 'rot', v: 'Cards', r: membros.length + ' (' + (membros.length - reprov) + ' aprovado(s)' + (reprov ? ', ' + reprov + ' reprovado(s) no release' : '') + ')' },
         { t: 'rot', v: 'QA', r: qas || '-' },
         { t: 'rot', v: 'PR de release', r: rel.pr_url || (ck && ck.pr_release) || '-' },
         { t: 'rot', v: 'Release no GitHub', r: rel.tag_url || '-' });
  b.push({ t: 'secao', v: 'Checklist homolog x produção' });
  for (const k of Object.keys(CK_NOME_CURTO)) b.push({ t: 'rot', v: CK_NOME_CURTO[k], r: ck && ck[k] ? ckValor(k, ck[k]) : '-' });
  if (ck && ck.commit_homolog && ck.commit_main) {
    b.push({ t: 'rot', v: 'Homolog x main', r: ck.commit_homolog.slice(0, 7) === ck.commit_main.slice(0, 7) ? 'mesmo commit' : 'commits diferentes: conferir o pacote' });
  }
  b.push({ t: 'secao', v: 'Cards da release' });
  for (const c of membros) {
    b.push({ t: 'texto', v: c.codigo + ' · ' + c.titulo, negrito: true, depois: 0 },
           { t: 'texto', v: c.tipo + ' · resultado: ' + c.resultado + (c.qa ? ' · QA: ' + c.qa : '') + (c.em ? ' · ' + c.em : ''), recuo: 10, depois: 0 });
    if (c.motivo) b.push({ t: 'texto', v: 'Motivo: ' + c.motivo, recuo: 10, depois: 0 });
    if (c.sustentacao) b.push({ t: 'texto', v: 'Correção aberta em ' + c.sustentacao, recuo: 10, depois: 0 });
    b.push({ t: 'texto', v: 'Evidências (' + c.evidencias.length + '): ' + (c.evidencias.join(', ') || 'nenhuma') + ' · nos anexos de ' + AXIS_URL + '#item/' + encodeURIComponent(c.codigo), recuo: 10, depois: 8 });
  }
  b.push({ t: 'secao', v: 'Onde estão as evidências' },
         { t: 'texto', v: 'Prints, vídeos e logs ficam nos anexos de cada card no AXIS, com acesso por login. O GitHub recebe só as notas da release e os links (podem conter dados pessoais: LGPD).' });
  return b;
}
/** Registra a release do card que saiu do Teste de Release: liga os cards,
 *  refaz o PDF e anexa. Devolve { rel, ck, membros } para publicar no git. */
async function registraReleaseQa(env, data, alvo, ck) {
  if (!ESTEIRA_QA_LIGADA || !alvo) return null;
  const rel = chaveRelease(ck, alvo);
  if (!rel) return null;
  const agora = new Date().toISOString();
  alvo.release_qa = Object.assign({}, alvo.release_qa || {}, rel, { em: agora.slice(0, 10) });
  const membros = membrosRelease(data, rel.id);
  const nomeRel = 'Relatório Teste de Release · ' + (rel.versao || rel.repo + ' #' + rel.numero) + '.pdf';
  for (const m of data.melhorias) {
    if (!m || !m.release_qa || m.release_qa.id !== rel.id) continue;
    Object.assign(m.release_qa, { tag_url: rel.tag_url || m.release_qa.tag_url || '', pr_url: rel.pr_url || m.release_qa.pr_url || '', versao: rel.versao || m.release_qa.versao || '' });
    m.anexos = (Array.isArray(m.anexos) ? m.anexos : []).filter(a => !(a && a.chave === rel.relatorio))
      .concat([{ nome: nomeRel, tipo: 'application/pdf', chave: rel.relatorio }]);
  }
  if (env && env.ANEXOS) {
    const pdf = pdfRelatorio(blocosRelatorioRelease(rel, ck, membros, agora), 'AXIS · Teste de Release ' + (rel.versao || rel.id));
    await env.ANEXOS.put(rel.relatorio, pdf, { httpMetadata: { contentType: 'application/pdf' }, customMetadata: { nome: nomeRel.slice(0, 120) } });
  }
  return { rel, ck, membros };
}
/** A Release (tag) com as notas e o comentario no PR, refeitos a cada card. */
async function publicaReleaseGit(env, reg, buscar) {
  if (!reg || !reg.rel || !reg.rel.repo) return { ok: false, erro: 'sem repositório' };
  if (!travaGitLigada(env)) return { ok: false, erro: 'sem token do GitHub da organização' };
  const f = buscar || fetch, rel = reg.rel, ck = reg.ck || {};
  const base = 'https://api.github.com/repos/' + TRAVA_GIT_ORG + '/' + encodeURIComponent(rel.repo);
  const h = { Authorization: 'bearer ' + env.GH_ORG_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'audax-roadmap-worker', 'Content-Type': 'application/json' };
  const out = { ok: true, erros: [] };
  try {
    if (rel.versao) {
      const notas = notasRelease(rel, ck, reg.membros);
      const g = await f(base + '/releases/tags/' + encodeURIComponent(rel.versao), { method: 'GET', headers: h });
      let p;
      if (g.ok) { const j = await g.json(); p = await f(base + '/releases/' + j.id, { method: 'PATCH', headers: h, body: JSON.stringify({ body: notas }) }); }
      else if (g.status === 404) {
        const alvoC = /^[0-9a-f]{40}$/i.test(String(ck.commit_main || '')) ? ck.commit_main : 'main';
        p = await f(base + '/releases', { method: 'POST', headers: h, body: JSON.stringify({ tag_name: rel.versao, target_commitish: alvoC, name: 'Release ' + rel.versao, body: notas }) });
      }
      if (!p || !p.ok) out.erros.push('release ' + (p ? p.status : g.status));
      else { const j = await p.json().catch(() => ({})); if (j && j.html_url) out.release_url = j.html_url; }
    }
    if (rel.numero) {
      const marca = '<!-- axis-release:' + rel.id + ' -->';
      const corpo = marca + '\n' + comentarioRelease(rel, ck, reg.membros);
      const l = await f(base + '/issues/' + rel.numero + '/comments?per_page=100', { method: 'GET', headers: h });
      if (!l.ok) out.erros.push('comentário ' + l.status);
      else {
        const ja = ((await l.json()) || []).find(c => String((c && c.body) || '').includes(marca));
        const p = ja ? await f(base + '/issues/comments/' + ja.id, { method: 'PATCH', headers: h, body: JSON.stringify({ body: corpo }) })
                     : await f(base + '/issues/' + rel.numero + '/comments', { method: 'POST', headers: h, body: JSON.stringify({ body: corpo }) });
        if (!p.ok) out.erros.push('comentário ' + p.status);
      }
    }
  } catch (e) { out.erros.push(String((e && e.message) || e).slice(0, 120)); }
  out.ok = !out.erros.length;
  if (!out.ok) console.log(JSON.stringify({ acao: 'release-git', id: rel.id, erros: out.erros }));
  return out;
}

function recusaMovimentosQa(recusas, headers) {
  if (!recusas.length) return null;
  return json({ error: 'movimento_qa', codigos: recusas.map(r => r.codigo), demandas: recusas,
                detail: recusas.map(r => r.codigo + ': ' + r.motivo).join(' | ') }, 400, headers);
}

/* ═══ A DATA COM QUE UMA DEMANDA PODE NASCER ════════════════════════════════
 *
 * "Bloquear abertura de issues com datas retroativas, tanto admin, gantt, dev
 *  ou api. Se abrir permitir apenas para data atual."
 *
 * Demanda que nasce com data no passado se perde: foi a AX-288, programada para
 * agosto em setembro, que nunca apareceu no gantt. E suja o passado — ela entra
 * num fechamento ja apresentado.
 *
 * DUAS REGRAS:
 *   TODOS      nao se abre com data no passado (medido: 79 na base nasceram assim)
 *   DEV E API  so o dia de hoje; planejar adiante e do PM/PO
 *
 * A REGRA MORA EM `abertura.js` E ESTA COPIA E DELIBERADA. Este arquivo nao
 * importa nada — e um Worker, sem bundler — e a duplicacao e cobrada por
 * invariante, que executa as duas e compara resposta por resposta. E como as
 * outras regras compartilhadas deste repositorio ja vivem.
 *
 * E ELA E DO SERVIDOR PORQUE AS TELAS NAO BASTAM: admin e gantt publicam o
 * estado inteiro montado no navegador. Uma aba antiga, um script, ou o proprio
 * console abrem uma demanda com a data que quiserem — a tela recusa, o servidor
 * e quem impede. */
const ABERT_SEM_PLANEJAMENTO = ['dev', 'endpoint'];
const abertEhData = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const abertPlaneja = (o) => !ABERT_SEM_PLANEJAMENTO.includes(String(o || '').toLowerCase());

function abertChecaCampo(valor, rot, origem, hoje) {
  const v = String(valor || '').trim();
  if (!v) return '';
  if (!abertEhData(v)) return 'A data de ' + rot + ' precisa estar em AAAA-MM-DD.';
  if (!abertEhData(hoje)) return '';
  if (v < hoje) {
    return 'Nao da para abrir uma demanda com ' + rot + ' em ' + v + ', que ja passou. ' +
           'Demanda com data para tras nao aparece no planejamento e entra num mes que ' +
           'ja foi apresentado. Use ' + hoje + ' ou uma data a frente.';
  }
  if (v > hoje && !abertPlaneja(origem)) {
    return 'Pelo ' + (String(origem).toLowerCase() === 'endpoint' ? 'endpoint' : 'painel') +
           ', a demanda nasce com a data de hoje (' + hoje + '). Combinar prazo para ' +
           v + ' e do planejamento.';
  }
  return '';
}

function abertCheca(dados, origem, hoje) {
  for (const [chave, rot] of [['inicio', 'inicio'], ['entrega', 'entrega']]) {
    const erro = abertChecaCampo((dados || {})[chave], rot, origem, hoje);
    if (erro) return { ok: false, erro, campo: chave };
  }
  return { ok: true, erro: '', campo: '' };
}

/* AS DEMANDAS QUE ESTAO NASCENDO NESTA GRAVACAO, e so elas. Editar uma demanda
   velha continua livre: a data dela ja e passado por construcao, e recusar a
   edicao prenderia o historico inteiro.
 *
 * NOVA E A QUE O SERVIDOR NAO CONHECE — o mesmo criterio de `travaEtapaDoDev`.
 * Olhar `criado_em` nao serviria: ele vem do cliente. */
/* A VINCULADA HERDA A ABERTURA DA PRINCIPAL (30/10/2026).
 *
 * "O vinculo nao deve ter essas exigencias uma vez que a principal ja tem."
 * Demanda NOVA com `parent_id` apontando para uma demanda que o servidor ja
 * conhece e uma parte de algo que ja foi aberto — com solicitante e com a regra
 * de data cumpridas na principal. Cobrar de novo travava o "Vincular demanda"
 * do painel do dev: a Emilly nao conseguia pendurar a dependencia na AX-1059
 * (primeiro pelo solicitante, depois pela entrega em 03/11).
 * So vale com a principal CONHECIDA: `parent_id` inventado nao abre a porta. */
function ehVinculadaAConhecida(m, conhecidas) {
  const pai = String((m && (m.parent_id || m.depende_de)) || '').trim();
  return !!pai && conhecidas.has(pai);
}

function aberturasRetroativas(recebido, servidor, origem, hoje) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const conhecidas = new Set();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) conhecidas.add(m.id);
  const presas = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id || conhecidas.has(m.id)) continue;
    if (ehVinculadaAConhecida(m, conhecidas)) continue;   // a principal ja cumpriu
    const r = abertCheca(m, origem, hoje);
    if (!r.ok) presas.push({ codigo: m.codigo || m.titulo || m.id, campo: r.campo, erro: r.erro });
  }
  return presas;
}

/* ═══ A EXCECAO DO GRILL ════════════════════════════════════════════════════
 *
 * O Grill e o unico caso em que o dev move a demanda para PLANNING ou para
 * LEVANTAR REQUISITOS — e ele so move porque foi o PM/PO quem pediu o parecer.
 * "Entendi" leva para Planning; "tenho duvidas" leva para Levantar Req. com as
 * perguntas escritas.
 *
 * A MARCA QUE VALE E A DO SERVIDOR, e nao a que veio no corpo. O `dev-publish`
 * recebe o estado inteiro montado no navegador: se a liberacao olhasse o
 * `grill` recebido, qualquer cliente se autorizaria a mover uma demanda para o
 * Planning mandando `grill: { marcado: true }` junto. Por isso a checagem e em
 * `velha`, a copia que o servidor ja tinha.
 *
 * E EXIGE O VEREDITO, e nao so a marca: a transicao so vale acompanhada da
 * resposta do dev, e o destino tem de ser o que aquele veredito manda. Mover
 * para Planning "por causa do Grill" sem ter respondido nada e exatamente o
 * atalho que a marca existe para impedir. */
const GRILL_DESTINO = { ok: 'planning', duvida: 'levantar_req' };

function grillLiberaEtapa(recebida, velha, nova) {
  const antes = (velha && velha.grill) || {};
  if (!antes.marcado) return false;
  const agora = (recebida && recebida.grill) || {};
  const v = String(agora.veredito || '');
  if (!GRILL_DESTINO[v]) return false;
  return GRILL_DESTINO[v] === nova;
}

function travaEtapaDoDev(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const revertidas = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antes.get(m.id);
    // Demanda que o servidor nao conhece e cadastro novo — nao ha transicao para
    // policiar, e o dev abre demanda pelo painel.
    if (!velha) continue;
    const nova = String(m.status_planejamento || '');
    const orig = String(velha.status_planejamento || '');
    if (nova === orig) continue;
    /* A NEGATIVA E DO PM/PO (27/12/2026): o dev que iniciava o card enquanto ele
       era negado desfazia a negativa sem ninguem ver. */
    if (orig === 'negada') {
      m.status_planejamento = velha.status_planejamento;
      if (velha.status !== undefined) m.status = velha.status;
      revertidas.push((m.codigo || m.id) + ': negada -> ' + (nova || '(vazio)'));
      continue;
    }
    /* NA ESTEIRA DE QA (EP-035) o dev comeca (Em andamento), entrega pelo
       caminho do tipo e leva a Release ao Teste de Release; o resto volta. */
    if (typeof esteiraQaVale === 'function' && esteiraQaVale(velha)) {
      const comeca = nova === 'em_andamento' && !QA_ETAPAS_DA_ESTEIRA.includes(orig) && orig !== 'concluido';
      const r = comeca ? null : movimentoQa(m, orig, nova, ['dev'], '');
      if (comeca || (r && r.ok && r.tipo !== 'fora')) continue;
      /* A ENTREGA PELA TELA ANTIGA (23/12/2026): o painel do dev (dev.html) nao
         conhece a esteira e entrega a evolucao na Validacao da area ou do PM/PO.
         Devolver a etapa em silencio deixava o dev entregando de novo sem sair do
         lugar (AX-2528, tres vezes). Entrega de Em andamento vai para o destino
         do tipo (`destinoDaEntregaQa`), como na rota `demanda-entregar`; as travas
         seguintes (git, homologacao, QA) valem igual. */
      if (orig === 'em_andamento' && (nova === 'validacao_area' || nova === 'validacao') &&
          typeof destinoDaEntregaQa === 'function') {
        const dq = destinoDaEntregaQa(m);
        const r2 = dq && dq !== nova ? movimentoQa(m, orig, dq, ['dev'], '') : null;
        if (r2 && r2.ok && r2.tipo !== 'fora') {
          m.status_planejamento = dq;
          if (typeof SP_PARA_STATUS !== 'undefined' && SP_PARA_STATUS[dq]) m.status = SP_PARA_STATUS[dq];
          continue;
        }
      }
    } else {
      if (ETAPAS_QUE_O_DEV_MOVE.includes(nova)) continue;
    }
    if (grillLiberaEtapa(m, velha, nova)) continue;
    m.status_planejamento = velha.status_planejamento;
    // O `status` acompanha a etapa: deixar um sem o outro cria demanda "concluida"
    // em Planejado, e todo relatorio que cruza os dois passa a discordar de si.
    if (velha.status !== undefined) m.status = velha.status;
    revertidas.push((m.codigo || m.id) + ': ' + (orig || '(vazio)') + ' -> ' + (nova || '(vazio)'));
  }
  return revertidas;
}

// ─── ENTREGAR EXIGE HORAS E TEXTO ─────────────────────────────────────
// Colocar em Validacao e dizer "acabei, valide". Sem horas e sem o texto do que
// foi feito, o PM/PO nao tem o que validar e o relatorio do comite sai vazio.
//
// A tela ja pede as duas coisas, mas a tela nao pode ser a unica trava: foi
// exatamente um caminho de tela — o arraste no Kanban, que testava 'concluido' e
// esqueceu 'validacao' — que deixou a AX-179 chegar em Validacao com zero hora e
// sem texto. Qualquer outro caminho futuro repetiria o furo em silencio.
//
// Vale so para o `dev-publish`. O PM/PO mover um card para Validacao pelo Admin
// e decisao dele, e ele e quem cobra o resto.
function entrandoEmValidacaoSemEntrega(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const presos = [];
  for (const m of recebido.melhorias) {
    const etapa = String((m && m.status_planejamento) || '');
    /* A VALIDACAO DA AREA TAMBEM (30/10/2026): "quando o dev marcar validacao da
       area ou pm/po exigir o lancamento das horas". Na area so as horas; o
       texto continua cobrado na entrega ao PM/PO. */
    if (!m || (etapa !== 'validacao' && etapa !== 'validacao_area' && etapa !== 'analise_qa') || m.epico === true) continue;
    const velha = antes.get(m.id);
    if (!velha) continue;                                        // demanda nova
    if (String(velha.status_planejamento || '') === etapa) continue;  // ja estava
    const h = Number(m.horas_realizadas);
    const t = String(m.implementacao || '').trim();
    /* O TEXTO TAMBEM NA AREA (02/11/2026): "o que e obrigatorio devera ser
       preenchido na validacao da area". A area tem 5 dias uteis e, vencidos, a
       demanda segue sozinha para o PM/PO (`promoveAreaVencida`) — sem passar de
       novo por esta porta. Entao o que o PM/PO precisa ler entra aqui. */
    if (!Number.isFinite(h) || h <= 0 || !t) presos.push(m.codigo || m.id);
  }
  return presos;
}

/* ═══ SAIR DE EM ANDAMENTO EXIGE AS HORAS (04/11/2026) ══════════════════
 *
 * "Coloque como obrigatorio o lancamento das horas para o dev movimentar da
 *  etapa Em andamento. Atualmente eu que estou tendo que lancar para validar na
 *  etapa Validacao PM/PO. O campo ja deve vir preenchido independente por onde
 *  foi movimentado (painel ou api)."
 *
 * As validacoes ja exigiam horas na ENTRADA (`entrandoEmValidacaoSemEntrega`,
 * desde 30/10). Faltava a SAIDA para qualquer outro lado: pela API o dev tirava
 * a demanda de Em andamento (de volta a Planejado, por exemplo) sem lancar nada,
 * e o trabalho feito ficava sem custo. A regra e pela etapa de ORIGEM, entao
 * vale para todo destino, inclusive os que ainda nao existem.
 *
 * So nas portas do dev (dev-publish e API). O publish do Admin e do PM/PO, que
 * e justamente quem nao deve precisar lancar por ninguem. */
function saindoDeAndamentoSemHoras(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const presos = [];
  for (const m of recebido.melhorias) {
    const velha = m && antes.get(m.id);
    if (!velha || String(velha.status_planejamento || '') !== 'em_andamento') continue;
    if (String(m.status_planejamento || '') === 'em_andamento') continue;   // ficou
    if (faltaHoras(m)) presos.push(m.codigo || m.id);
  }
  return presos;
}

/* ENTRAR NA VALIDACAO SEM HORAS, PELA ROTA DO ADMIN (09/11/2026). O painel do
   dev ja recusava (`entrandoEmValidacaoSemEntrega`); o Admin nao — a AX-1141 foi
   de Planejado para a Validacao da area por la, sem horas. Aqui so as horas: o
   texto do que foi implementado continua cobrado de quem entrega. */
function entrandoEmValidacaoSemHoras(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const presos = [];
  for (const m of recebido.melhorias) {
    const etapa = String((m && m.status_planejamento) || '');
    if (!m || (etapa !== 'validacao' && etapa !== 'validacao_area' && etapa !== 'analise_qa') || m.epico === true) continue;
    const velha = antes.get(m.id);
    if (!velha || String(velha.status_planejamento || '') === etapa) continue;
    if (faltaHoras(m)) presos.push(m.codigo || m.id);
  }
  return presos;
}

/* ═══ A ENTREGA SO COM O CODIGO NO GIT (07/12/2026) ═══════════════════════
 *
 * "Preciso ajustar o roadmap, onde na esteira preciso travar o desenvolvimento.
 *  So permitir entregar quando a demanda tiver sido levada para MAIN."
 * "Quero que trave tudo. Aceitar justificativa do dev, mas o fluxo de aprovacao
 *  seguira do produto. Validar PR entao e branchs."
 *
 * O FLUXO ALINHADO AO GIT (11/12/2026): "hoje possui uma trava no kanban para
 * mover para PM/PO apenas se tiver codigo na main, e nao temos uma etapa de
 * release, nao temos flag de homolog, de develop, de aceite do solicitante".
 * Nos repositorios o caminho e branch -> develop -> homolog -> main (a main
 * recebe pelo PR de release/). O Kanban passou a seguir o mesmo caminho:
 *
 *   Validacao da area   o merge na HOMOLOG (o solicitante confere em hml)
 *   Validacao PM/PO     o merge na homolog + o ACEITE DO SOLICITANTE
 *   Release             o mesmo do PM/PO (o PM/PO aprovou; espera subir)
 *   Concluido           o codigo na MAIN (ou a marca `em_producao` do deploy)
 *
 * A etapa Release sai SOZINHA para Concluido quando a main chega
 * (`conferirReleases`, em toda gravacao, e o `deploy-versao`).
 *
 * TODA DEMANDA, de toda frente, Spike inclusive, e por toda porta: painel do
 * dev, API e o publish do Admin (PM/PO). EXCETO Dados/BI (08/12/2026): a demanda
 * com `dados_bi` anda sem git (o aceite continua). A saida para entrega sem
 * codigo e a JUSTIFICATIVA: o dev escreve (`git-justificar`) e a area de
 * produto aprova (`git-justificativa-decidir`). Aprovada, anda sem git.
 *
 * COMO SE PROVA, no GitHub da organizacao (TRAVA_GIT_ORG), por PRs com o codigo
 * AX-NNN no titulo ou na branch (o corpo NAO conta: ali o codigo aparece como
 * referencia, "depende da AX-...", e um PR alheio liberaria a demanda):
 *   develop  PR mergeado na develop (so referencia: nao trava nada)
 *   homolog  PR mergeado na homolog; no repositorio SEM homolog, o merge na
 *            branch de integracao dele (qualquer base que nao seja a main)
 *   main     PR mergeado na main (ou master) com o codigo; ou, como o PR de
 *            release (homolog -> main) nao leva o codigo, o commit da branch
 *            ja contido na main (compare do GitHub); ou a marca `em_producao`.
 * Main comprovada vale por homolog (o codigo passou por ela).
 * O que foi comprovado fica em `git_prova` (data e PR de cada nivel) — o card
 * mostra a trilha DEV / HML / PROD.
 *
 * A TRANSICAO: demanda que entrou no PM/PO antes da etapa Release existir
 * (`TRAVA_RELEASE_DESDE`) conclui como antes, sem a main.
 *
 * OS CINCO DIAS DA AREA: vencidos, a demanda so sobe para o PM/PO com a
 * homolog comprovada. Sem ela, VOLTA para Em andamento, na sprint corrente, com
 * o que falta em `git_pendencia` (`conferirGitDasVencidas`, antes de toda
 * `promoveAreaVencida`). Se o GitHub nao responder, fica na area.
 *
 * O SECRET `GH_ORG_TOKEN` (so-leitura de PRs e conteudo da organizacao) LIGA A
 * TRAVA DO GIT. Sem ele, o git nao trava ninguem (o aceite trava). Com ele, se o
 * GitHub nao responder, a movimentacao e recusada (503): na duvida, nao entrega.
 *
 *     npx wrangler secret put GH_ORG_TOKEN
 */
const TRAVA_GIT_ORG = 'audaxcapitalsa';
const TRAVA_GIT_MAIN = ['main', 'master'];
const TRAVA_GIT_HOMOLOG = ['homolog'];
const TRAVA_GIT_DEVELOP = ['develop'];
// O dia em que a etapa Release passou a existir (ver A TRANSICAO).
const TRAVA_RELEASE_DESDE = '2026-12-11';
/* "aprovar PMPO manda pra concluido, ainda nao manda pra release" (11/12/2026):
 * desligada, sair do PM/PO para o Concluido nao pede a main. O Release que
 * existir continua concluindo sozinho quando o codigo chega a main.
 * LIGADA EM 22/12/2026: "apos validacao PM/PO precisa ir para Release apenas o
 * que nao estiver em producao". Concluir direto do PM/PO pede a main comprovada
 * (ou Dados/BI, epico, justificativa aprovada); o resto vai para a Release. */
const TRAVA_RELEASE_LIGADA = true;
const TRAVA_GIT_NOME = { analise_qa: 'Análise QA', validacao_area: 'Validação da área', validacao: 'Validação PM/PO', release: 'Release', teste_release: 'Teste de Release', concluido: 'Concluído' };
// So o servidor escreve estes campos: as telas mandam o que leram, e o publish devolve o do servidor.
const TRAVA_GIT_CAMPOS = ['git_prova', 'git_pendencia', 'git_justificativa'];
// Consultas ao GitHub que a promocao da area (e a conferencia do Release) faz por gravacao.
const TRAVA_GIT_POR_GRAVACAO = 5;
const TRAVA_GIT_QUEM = 'Roadmap (automático)';

function travaGitLigada(env) { return !!String((env && env.GH_ORG_TOKEN) || '').trim(); }
function hojeGit() { return typeof hojeBR === 'function' ? hojeBR() : new Date().toISOString().slice(0, 10); }

/** O codigo aparece no texto como AX-NNN (ou AXNNN), sem pegar AX-NNN0. */
function codigoNoTexto(codigo, texto) {
  const n = String(codigo || '').match(/^AX-?0*(\d+)$/i);
  if (!n) return false;
  return new RegExp('(^|[^A-Za-z0-9])AX-?0*' + n[1] + '(?!\\d)', 'i').test(String(texto || ''));
}

function justificativaAprovada(m) {
  return !!(m && m.git_justificativa && m.git_justificativa.status === 'aprovada');
}
/** Dados/BI nao passa pela trava (entrega de dados nao vive no git). */
/** Ja em producao (ou sem o que esperar da main): conclui sem passar pela Release. */
function naoEsperaRelease(m) {
  return mainComprovada(m) || isentaTravaGit(m) || justificativaAprovada(m);
}
function isentaTravaGit(m) {
  // O epico nao tem codigo proprio: o codigo e das subtasks (08/12/2026).
  return !!(m && (m.dados_bi === true || m.epico === true));
}
function mainComprovada(m) {
  return !!(m && (m.em_producao || (m.git_prova && m.git_prova.main_em)));
}
function homologComprovada(m) {
  return !!(m && (mainComprovada(m) || (m.git_prova && m.git_prova.homolog_em)));
}
/** O ACEITE DO SOLICITANTE: o registro `homologacao` (quem aceitou), o mesmo
 *  que a Validacao da area ja pedia na tela (homologacao.js). */
function aceiteRegistrado(m) {
  const h = m && m.homologacao;
  return !!(h && typeof h === 'object' && String(h.quem || '').trim() && h.ok !== false);
}

/** O publish e o painel do dev devolvem os campos do git ao valor do servidor. */
function preservaCamposGit(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return;
  const antes = new Map();
  for (const v of (servidor && servidor.melhorias) || []) if (v && v.id) antes.set(v.id, v);
  for (const m of recebido.melhorias) {
    if (!m) continue;
    const v = antes.get(m.id);
    for (const c of TRAVA_GIT_CAMPOS) {
      if (v && v[c] !== undefined) m[c] = JSON.parse(JSON.stringify(v[c]));
      else delete m[c];
    }
    // Dados/BI nao deve nada ao git: pendencia antiga nao fica pendurada no card.
    if (isentaTravaGit(m)) delete m.git_pendencia;
  }
}

/** O que cada demanda que esta MUDANDO de etapa precisa provar: o nivel do git
 *  (`precisa`: homolog | main) e, para o PM/PO e o Release, o aceite. */
function travaGitExigencias(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const v of (servidor && servidor.melhorias) || []) if (v && v.id) antes.set(v.id, v);
  const fora = [];
  for (const m of recebido.melhorias) {
    const velha = m && antes.get(m.id);
    if (!velha) continue;                       // demanda nova: ainda nao ha codigo no git
    const nova = String(m.status_planejamento || '');
    const orig = String(velha.status_planejamento || '');
    if (nova === orig) continue;
    let precisa = '';
    if (nova === 'analise_qa' || nova === 'validacao_area' || nova === 'validacao' || nova === 'release') precisa = 'homolog';
    // TESTE DE RELEASE (EP-035): o QA testa o que ja esta na main.
    else if (nova === 'teste_release') precisa = 'main';
    else if (nova === 'concluido') {
      // A TRANSICAO: quem ja estava no PM/PO antes do Release conclui como antes.
      const entrouNoPO = String(velha.primeira_validacao_em || velha.entregue_em || '').slice(0, 10);
      // Por enquanto (TRAVA_RELEASE_LIGADA desligada) o Aprovar do PM/PO conclui sem esperar a main.
      precisa = (orig === 'validacao' && (!TRAVA_RELEASE_LIGADA || (entrouNoPO && entrouNoPO < TRAVA_RELEASE_DESDE))) ? '' : 'main';
    }
    if (isentaTravaGit(m) || isentaTravaGit(velha)) precisa = '';   // Dados/BI: sem git
    // Concluir sem producao (sem validacao da area, 22/12/2026) nao espera a main.
    if (nova === 'concluido' && orig === 'validacao' && semValidacaoDaArea(velha)) precisa = '';
    /* A TRAVA DO GIT E DO QA, NAO DO DEV (22/12/2026): "a trava deve ser no QA
       para ele aprovar a justificativa e nao no dev, so um alerta devera aparecer
       quando for movimentar sem subir nada no git". Na esteira, a entrega do dev
       na primeira etapa do QA (Analise QA; a area no fix) confere o git so para
       avisar. Quem sai dali (o QA) continua pedindo a homolog ou a justificativa
       aprovada — a regra de baixo, sem mudanca. */
    const naEsteiraGit = typeof esteiraQaVale === 'function' && esteiraQaVale(velha);
    const caminhoGit = typeof caminhoQa === 'function' ? caminhoQa(m) : '';
    const soAviso = !!precisa && naEsteiraGit && orig === 'em_andamento' &&
                    (nova === 'analise_qa' || (nova === 'validacao_area' && caminhoGit === 'fix'));
    // O spike nao passa pela area: na esteira, vai ao PM/PO sem o aceite do solicitante.
    const spikeSemAceite = naEsteiraGit && m.spike === true;
    const aceite = (nova === 'validacao' || nova === 'release') && m.epico !== true && velha.epico !== true && !spikeSemAceite;
    if (!precisa && !aceite) continue;
    const codigo = String(m.codigo || velha.codigo || '').trim().toUpperCase();
    fora.push({ m, codigo, etapa: nova, precisa, aceite, soAviso });
  }
  return fora;
}

async function gqlGit(env, query, variables, buscar) {
  const r = await (buscar || fetch)('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: 'bearer ' + env.GH_ORG_TOKEN, 'Content-Type': 'application/json',
               'User-Agent': 'audax-roadmap-worker' },
    body: JSON.stringify({ query, variables }),
  });
  if (!r.ok) throw new Error('github ' + r.status);
  const j = await r.json();
  if (!j || j.errors || !j.data) throw new Error('github sem resposta');
  return j.data;
}

/** Os PRs da organizacao com o codigo no titulo ou na branch. Cada um diz se o
 *  repositorio tem a branch homolog (sem ela, a integracao dele faz as vezes). */
async function prsDoCodigo(env, codigo, buscar) {
  const q = 'query($q:String!){search(query:$q,type:ISSUE,first:50){nodes{... on PullRequest{' +
            'title headRefName headRefOid baseRefName merged mergedAt state url ' +
            'repository{name homolog:ref(qualifiedName:"refs/heads/homolog"){name}}}}}}';
  const d = await gqlGit(env, q, { q: 'org:' + TRAVA_GIT_ORG + ' is:pr "' + codigo + '"' }, buscar);
  if (!d.search) throw new Error('github sem busca');
  return (d.search.nodes || []).filter(pr => pr && (codigoNoTexto(codigo, pr.title) ||
                                                    codigoNoTexto(codigo, pr.headRefName)));
}

/** O commit da branch ja esta na main? (o PR de release nao leva o codigo no
 *  titulo, mas leva os commits). `compare/main...sha`: "behind" ou "identical"
 *  quer dizer que a main contem o commit. Devolve o PR que chegou, ou null. */
async function mainPorCommit(env, prs, buscar) {
  const vistos = new Set();
  for (const pr of prs) {
    const repo = pr && pr.repository && pr.repository.name, sha = pr && pr.headRefOid;
    if (!repo || !sha || vistos.has(repo + sha) || vistos.size >= 3) continue;
    vistos.add(repo + sha);
    for (const alvo of TRAVA_GIT_MAIN) {
      const r = await (buscar || fetch)('https://api.github.com/repos/' + TRAVA_GIT_ORG + '/' + encodeURIComponent(repo) +
                                        '/compare/' + alvo + '...' + encodeURIComponent(sha), {
        method: 'GET',
        headers: { Authorization: 'bearer ' + env.GH_ORG_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'audax-roadmap-worker' },
      });
      if (r.status === 404) continue;          // o repositorio nao tem esta (main ou master)
      if (!r.ok) throw new Error('github ' + r.status);
      const j = await r.json();
      if (j && (j.status === 'behind' || j.status === 'identical')) return Object.assign({}, pr, { viaCommit: true, viaCompare: true });
      break;
    }
  }
  return null;
}

/** Os tres niveis do codigo no git: { develop, homolog, main, branch }. */
async function niveisDoCodigo(env, codigo, buscar, querMain) {
  const prs = await prsDoCodigo(env, codigo, buscar);
  const r = niveisDosPrs(prs);
  const merged = prs.filter(pr => pr.merged);
  if (!r.main && querMain && merged.length) r.main = await mainPorCommit(env, merged, buscar);
  return r;
}
/** Os niveis a partir de uma lista de PRs da demanda (sem ir ao GitHub). Um PR
 *  marcado `viaCommit` chegou por dentro de outro (o release): nao da branch. */
function niveisDosPrs(prs) {
  const base = pr => String(pr.baseRefName || '');
  const merged = prs.filter(pr => pr.merged);
  const semHomolog = pr => !(pr.repository && pr.repository.homolog);
  const main = merged.find(pr => TRAVA_GIT_MAIN.includes(base(pr))) || null;
  const homolog = merged.find(pr => TRAVA_GIT_HOMOLOG.includes(base(pr))) ||
                  merged.find(pr => semHomolog(pr) && !TRAVA_GIT_MAIN.includes(base(pr))) || null;
  const develop = merged.find(pr => TRAVA_GIT_DEVELOP.includes(base(pr))) || null;
  const doPr = prs.find(pr => !pr.viaCommit && (pr.merged || String(pr.state || '').toUpperCase() === 'OPEN'));
  return { develop, homolog, main, branch: doPr ? doPr.repository.name + ':' + doPr.headRefName : '' };
}

/** Grava em `git_prova` o que os niveis comprovaram (a data e a do merge). */
function registraProvaGit(m, r, hoje) {
  const prova = Object.assign({}, m.git_prova || {});
  const dia = pr => String((pr && pr.mergedAt) || '').slice(0, 10) || hoje;
  if (r.branch && !prova.branch_em) { prova.branch_em = hoje; prova.branch = r.branch; }
  if (r.develop && !prova.develop_em) { prova.develop_em = dia(r.develop); prova.develop_pr = r.develop.url || ''; }
  if (r.homolog && !prova.homolog_em) { prova.homolog_em = dia(r.homolog); prova.homolog_pr = r.homolog.url || ''; }
  if (r.main && !prova.main_em) { prova.main_em = r.main.viaCompare ? hoje : dia(r.main); prova.main_pr = r.main.url || ''; }
  if (r.main && !r.main.viaCommit && !prova.branch_em) { prova.branch_em = hoje; prova.branch = r.main.repository.name + ':' + r.main.headRefName; }
  m.git_prova = prova;
}

/** Confere cada demanda que esta entrando em validacao, release ou concluido: o
 *  aceite (sempre) e o git (com o secret), gravando em `git_prova` o comprovado.
 *  Devolve { desligada } | { erro } | { presos: [{codigo, etapa, falta}] }. */
async function travaGit(env, recebido, servidor, buscar) {
  const exig = travaGitExigencias(recebido, servidor);
  if (!exig.length) return { presos: [] };
  const presos = [];
  for (const x of exig) {
    if (x.aceite && !aceiteRegistrado(x.m)) presos.push({ codigo: x.codigo || '(sem código)', etapa: x.etapa, falta: 'aceite' });
  }
  const doGit = exig.filter(x => x.precisa);
  // `avisos`: a entrega do dev na etapa do QA sem codigo no git — anda, e a resposta avisa.
  const avisos = [];
  if (!travaGitLigada(env)) {
    if (doGit.length) console.log(JSON.stringify({ acao: 'trava-git-desligada', codigos: doGit.map(x => x.codigo) }));
    return presos.length ? { presos, avisos } : { desligada: true, presos: [], avisos };
  }
  const hoje = hojeGit();
  for (const x of doGit) {
    if (justificativaAprovada(x.m)) continue;    // o produto liberou sem codigo
    if (x.precisa === 'homolog' ? homologComprovada(x.m) : mainComprovada(x.m)) { delete x.m.git_pendencia; continue; }
    if (!x.codigo) {
      if (x.soAviso) avisos.push({ codigo: '(sem código)', etapa: x.etapa });
      else presos.push({ codigo: '(sem código)', etapa: x.etapa, falta: x.precisa });
      continue;
    }
    let r;
    try { r = await niveisDoCodigo(env, x.codigo, buscar, x.precisa === 'main'); }
    catch (e) {
      // So aviso: o GitHub fora do ar nao segura a entrega do dev.
      if (x.soAviso) { avisos.push({ codigo: x.codigo, etapa: x.etapa }); continue; }
      return { erro: String((e && e.message) || e) };
    }
    registraProvaGit(x.m, r, hoje);
    const ok = x.precisa === 'homolog' ? !!(r.homolog || r.main) : !!r.main;
    if (!ok) {
      if (x.soAviso) avisos.push({ codigo: x.codigo, etapa: x.etapa });
      else presos.push({ codigo: x.codigo, etapa: x.etapa, falta: x.precisa });
      continue;
    }
    delete x.m.git_pendencia;
  }
  return { presos, avisos };
}

/** A resposta da trava: null se pode gravar. */
/* O QA NAO E BARRADO PELO GIT (23/12/2026): "Nao podemos barrar QA - ajuste
   esse problema para nao acontecer" (AX-1234: a Marina deu Validado e a trava
   pediu a homolog, com a justificativa do dev esperando por ela). Quem decide a
   justificativa e o QA: no passo dele, a justificativa pendente fica APROVADA em
   nome dele; sem justificativa, o card anda e leva a pendencia (`git_pendencia`,
   origem `qa`) para o PM/PO ver no card. So o git vira aviso: o aceite do
   solicitante continua pedido. Devolve o `res` sem esses presos e o que liberou. */
function liberaGitDoQa(res, atual, quem, hoje) {
  const liberadas = [];
  if (!res || res.desligada || res.erro || !Array.isArray(res.presos) || !res.presos.length) return { res, liberadas };
  const porCodigo = new Map();
  for (const m of (atual && atual.melhorias) || []) if (m && m.codigo) porCodigo.set(String(m.codigo).toUpperCase(), m);
  const presos = res.presos.filter(p => {
    if (p.falta !== 'homolog' && p.falta !== 'main') return true;
    const m = porCodigo.get(String(p.codigo || '').toUpperCase());
    if (!m) return true;
    const j = m.git_justificativa && typeof m.git_justificativa === 'object' ? m.git_justificativa : null;
    if (j && j.status === 'pendente') {
      j.status = 'aprovada'; j.decidido_por = String(quem || 'QA').slice(0, 120) + ' (QA)'; j.decidido_em = hoje;
      j.motivo = j.motivo || 'Aprovada pelo QA ao seguir com o card.';
      delete m.git_pendencia;
      liberadas.push({ codigo: p.codigo, como: 'justificativa' });
    } else {
      m.git_pendencia = { em: hoje, origem: 'qa', falta: p.falta, por: String(quem || 'QA').slice(0, 120),
        detalhe: 'O QA seguiu para ' + (TRAVA_GIT_NOME[p.etapa] || p.etapa) + ' sem o código na ' + p.falta +
                 '. Leve o PR para a ' + p.falta + ' ou registre a justificativa no card.' };
      liberadas.push({ codigo: p.codigo, como: 'pendencia' });
    }
    return false;
  });
  return { res: Object.assign({}, res, { presos }), liberadas };
}

/* A PUBLICACAO QUE PERDE A CORRIDA E REMESCLADA (23/12/2026, AX-2467): a
   publicacao inteira leva ~28 s e, nesse tempo, entra quase sempre outra
   gravacao (entrega de dev, mensageria, sincronizacao do git) — o GitHub recusa
   e a tela desfazia o Negar. A publicacao muda so o que a pessoa mexeu (medido:
   1 demanda de 2.652), entao da para reaplicar sobre a base nova: o que ESTA
   publicacao mudou (diferente da base lida) entra por cima da base fresca, desde
   que ninguem tenha mexido na MESMA demanda (ou chave de topo) no meio. Se
   mexeu, `null`: segue o conflito de sempre, sem apagar a mudanca de ninguem. */
function remesclaPublicacao(nosso, antes, fresca) {
  if (!nosso || !antes || !fresca || !Array.isArray(nosso.melhorias) || !Array.isArray(fresca.melhorias)) return null;
  const txt = (x) => JSON.stringify(x === undefined ? null : x);
  const antesM = new Map(), frescaM = new Map(), nossoM = new Map();
  for (const m of antes.melhorias || []) if (m && m.id) antesM.set(m.id, txt(m));
  for (const m of fresca.melhorias) if (m && m.id) frescaM.set(m.id, m);
  for (const m of nosso.melhorias) if (m && m.id) nossoM.set(m.id, m);
  const out = Object.assign({}, fresca);
  for (const k of Object.keys(nosso)) {
    if (k === 'melhorias' || k === 'atualizado_em') continue;
    if (txt(nosso[k]) === txt(antes[k])) continue;          // nao mudamos
    if (txt(fresca[k]) !== txt(antes[k])) return null;      // os dois mudaram
    out[k] = nosso[k];
  }
  const lista = fresca.melhorias.slice();
  /* A DEMANDA NOVA NA CORRIDA (27/12/2026): o numero AX foi dado contando a base
     lida; se outra criada no meio pegou o mesmo, esta ganha o seguinte. E o titulo
     que a outra acabou de usar volta como conflito: o reenvio cai na trava de sempre. */
  const usados = new Set(fresca.melhorias.map(m => m && m.codigo).filter(Boolean));
  let semNumero = false;
  if (typeof criandoTituloRepetido === 'function' &&
      criandoTituloRepetido({ melhorias: nosso.melhorias.filter(m => m && m.id && !antesM.has(m.id)) }, fresca).length) return null;
  const idx = new Map(); lista.forEach((m, i) => { if (m && m.id) idx.set(m.id, i); });
  for (const [id, m] of nossoM) {
    const a = antesM.get(id);
    if (a !== undefined && a === txt(m)) continue;          // nao mudamos
    const f = frescaM.get(id);
    if (a === undefined) {                                  // nova nesta publicacao
      if (f) return null;
      if (m.codigo && usados.has(m.codigo)) { lista.push(Object.assign({}, m, { codigo: '' })); semNumero = true; }
      else lista.push(m);
      continue;
    }
    if (!f || txt(f) !== a) return null;                    // outra gravacao mexeu nela (ou apagou)
    lista[idx.get(id)] = m;
  }
  const removidas = new Set();
  for (const id of antesM.keys()) {
    if (nossoM.has(id)) continue;                           // apagada nesta publicacao
    const f = frescaM.get(id);
    if (f && txt(f) !== antesM.get(id)) return null;
    removidas.add(id);
  }
  out.melhorias = removidas.size ? lista.filter(m => !(m && removidas.has(m.id))) : lista;
  if (semNumero && typeof atribuiCodigos === 'function') atribuiCodigos(out);
  return out;
}
const PUBLISH_REMESCLA_MAX = 3;
/** A base de agora, para a remesclagem (o `gh` ja esqueceu o sha da corrida perdida). */
async function leBaseFresca(gh) {
  const r = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(), { headers: { Accept: 'application/vnd.github.raw' } });
  if (!r.ok) return null;
  try { return JSON.parse(await r.text()); } catch (_) { return null; }
}

/* AS ROTAS DO QA NA CORRIDA (27/12/2026): gravam pelo PUT com o `sha` lido, e entre
   a leitura e o PUT passam ~20 s de conferencias. Perdida a corrida, refaziam TUDO;
   com o time gravando a cada ~30 s, perdiam as tres vezes e o QA via "Falha ao
   salvar". Agora a corrida perdida e remesclada como no `publish`: a mudanca entra
   sobre a base nova se ninguem mexeu na mesma demanda. Se mexeu (ou se `remescla` e
   false), `conflito`: quem chama rele e reconfere as regras, como antes.
   Devolve { ok } | { conflito, detalhe } | { detalhe }. */
async function gravaComRemescla(gh, atual, base, sha, mensagem, emTexto, remescla) {
  let vai = atual, shaVai = sha;
  for (let t = 0; ; t++) {
    const put = await gh('contents/' + FILE_PATH, {
      method: 'PUT',
      body: JSON.stringify({ message: mensagem, content: toB64(emTexto(vai)), sha: shaVai }),
    });
    if (put.ok) return { ok: true };
    const txt = await put.text();
    if (!conflitoDeSha(put.status, txt)) return { detalhe: txt.slice(0, 200) };
    const perdeu = { conflito: true, detalhe: 'Outras gravações entraram ao mesmo tempo e esta não foi salva. Nada mudou no card: tente de novo.' };
    if (remescla === false || t >= PUBLISH_REMESCLA_MAX) return perdeu;
    const meta = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
    if (!meta.ok) return perdeu;
    shaVai = (await meta.json()).sha;
    const fresca = await leBaseFresca(gh);
    const nova = fresca && remesclaPublicacao(atual, base, fresca);
    if (!nova) return perdeu;
    nova.atualizado_em = new Date().toISOString();
    vai = nova;
  }
}
/** O GitHub consultado uma vez so por requisicao: a rota que refaz as conferencias
 *  depois de uma corrida perdida usa as respostas que ja tem. Falha nao e guardada. */
function buscaUmaVez() {
  const feitas = new Map();
  return async (url, o) => {
    const k = String(url) + '|' + String((o && o.body) || '');
    // Guarda a promessa: duas consultas iguais ao mesmo tempo gastam uma ida so.
    if (!feitas.has(k)) {
      feitas.set(k, (async () => {
        const r = await fetch(url, o);
        return { ok: r.ok, status: r.status, texto: await r.text() };
      })());
    }
    let f;
    try { f = await feitas.get(k); } catch (e) { feitas.delete(k); throw e; }
    if (!f.ok) feitas.delete(k);             // a falha nao fica guardada: a proxima tenta de novo
    return new Response(f.texto, { status: f.status, headers: { 'Content-Type': 'application/json' } });
  };
}
/** Refazer a gravacao recomeca as filas: sem isto o historico e o aviso saiam em dobro. */
function esvaziaFila(fila) { if (fila) { fila.length = 0; delete fila.avisos; } }

function recusaTravaGit(res, headers) {
  if (!res || res.desligada) return null;
  if (res.erro) {
    return json({ error: 'git_indisponivel',
                  detail: 'Não foi possível conferir o GitHub agora para liberar a entrega. Nada foi gravado: tente de novo em instantes.' },
                503, headers);
  }
  if (!res.presos || !res.presos.length) return null;
  const FALTA = {
    homolog: 'o código ainda não foi mergeado na homolog',
    main: 'o código ainda não chegou à main',
    aceite: 'falta registrar o aceite do solicitante',
  };
  const soAceite = res.presos.every(p => p.falta === 'aceite');
  return json({ error: soAceite ? 'sem_aceite' : 'sem_codigo_no_git',
                codigos: res.presos.map(p => p.codigo),
                demandas: res.presos,
                detail: (soAceite ? 'A entrega só segue com o aceite do solicitante: ' : 'A entrega só anda com o código no git (repositórios da ' + TRAVA_GIT_ORG + '): ') +
                        res.presos.map(p => p.codigo + ' para ' + (TRAVA_GIT_NOME[p.etapa] || p.etapa) + ', ' + FALTA[p.falta]).join('; ') +
                        '. A Validação da área pede o merge na homolog; a Validação PM/PO e o Release pedem também o aceite do solicitante (registrado na Validação da área); ' +
                        'o Concluído pede o código na main. ' +
                        (soAceite ? '' : 'Sem código no git, o dev registra a justificativa no card e o QA (ou a área de produto) aprova.') },
              409, headers);
}

/** Os cinco dias uteis da area venceram? A MESMA conta de `promoveAreaVencida`. */
function areaVencidaGit(m, feriados, ref) {
  const de = String(m.validacao_area_em || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(de)) return false;
  const seguinte = new Date(Date.parse(de + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  if (seguinte > ref) return false;
  const n = diasUteis(seguinte, ref, feriados);
  return n !== null && n >= DIAS_UTEIS_NA_AREA;
}

/** Volta para Em andamento, na sprint corrente, com o que falta para o dev. */
function voltaDaAreaSemHomolog(m, ref, data) {
  m.status_planejamento = 'em_andamento';
  m.status = 'iniciada';
  m.validacao_area_em = '';
  const cur = sprintDaDataW(ref, feriadosSetW(data));
  const fechadas = new Set(((data && data.sprints) || []).filter(s => s && s.em && s.rotulo).map(s => String(s.rotulo)));
  const doPO = String(m.sprint_po || '');
  if (cur && doPO !== cur && !fechadas.has(cur) && !fechadas.has(doPO)) {
    if (!Array.isArray(m.sprint_po_historico)) m.sprint_po_historico = [];
    m.sprint_po_historico.push({ sprint: cur, em: ref, por: TRAVA_GIT_QUEM, motivo: 'Voltou da Validação da área sem merge na homolog' });
    m.sprint_po = cur; m.sprint_po_em = ref; m.sprint_po_por = TRAVA_GIT_QUEM;
  }
  m.git_pendencia = {
    em: ref, origem: 'area_vencida', falta: 'homolog',
    detalhe: 'Venceram os ' + DIAS_UTEIS_NA_AREA + ' dias úteis na Validação da área e o código não chegou à homolog. ' +
             'Leve o PR para a homolog e entregue de novo, ou registre a justificativa para a área de produto aprovar.',
  };
}

/** Antes de toda `promoveAreaVencida`: a vencida sem homolog volta, a com homolog
 *  sobe (pela promocao), e a que nao deu para conferir fica marcada para nao subir.
 *  E, no mesmo passo, o RELEASE que ja chegou a main vai para Concluido. */
async function conferirGitDasVencidas(env, data, buscar) {
  if (!data || !Array.isArray(data.melhorias)) return null;
  const ref = hojeGit();
  const concluidas = conferirReleasesSemGit(data, ref);
  if (!travaGitLigada(env)) return null;
  const feriados = new Set(feriadosISO(data));
  const segura = (m) => Object.defineProperty(m, '__gitSegura', { value: true, enumerable: false, configurable: true });
  const voltaram = [];
  let consultas = 0;
  for (const m of data.melhorias) {
    if (!m || m.oculto || m.mesclado_em) continue;
    if (String(m.status_planejamento || '') !== 'validacao_area') continue;
    if (!areaVencidaGit(m, feriados, ref)) continue;
    if (isentaTravaGit(m)) continue;                                   // Dados/BI: sobe pela promocao
    if (justificativaAprovada(m) || homologComprovada(m)) continue;    // sobe pela promocao
    if (!m.codigo) { voltaDaAreaSemHomolog(m, ref, data); voltaram.push(m.id); continue; }
    if (consultas >= TRAVA_GIT_POR_GRAVACAO) { segura(m); continue; }
    consultas++;
    let r;
    try { r = await niveisDoCodigo(env, m.codigo, buscar, false); }
    catch (e) { segura(m); continue; }
    registraProvaGit(m, r, ref);
    if (r.homolog || r.main) continue;
    voltaDaAreaSemHomolog(m, ref, data);
    voltaram.push(m.codigo);
  }
  if (voltaram.length) console.log(JSON.stringify({ acao: 'area-vencida-sem-homolog', voltaram }));
  /* O RELEASE: o que ainda nao tem a main comprovada, conferido no GitHub (com teto).
     AS CONSULTAS SAEM JUNTAS (28/12/2026): em fila elas eram quase todo o tempo de
     uma gravacao. Os cards, o teto e a ordem em que o resultado entra sao os mesmos. */
  const noRelease = [];
  for (const m of data.melhorias) {
    if (consultas >= TRAVA_GIT_POR_GRAVACAO) break;
    if (!m || m.oculto || m.mesclado_em || String(m.status_planejamento || '') !== 'release') continue;
    if (!m.codigo || isentaTravaGit(m)) continue;
    consultas++;
    noRelease.push(m);
  }
  const niveis = await Promise.all(noRelease.map(m => niveisDoCodigo(env, m.codigo, buscar, true).catch(() => null)));
  for (let i = 0; i < noRelease.length; i++) {
    const m = noRelease[i], r = niveis[i];
    if (!r) continue;                        // fica no Release ate a proxima gravacao
    registraProvaGit(m, r, ref);
    if (r.main) { concluiRelease(m, ref); concluidas.push(m.codigo); }   // na esteira de QA: vai ao Teste de Release
  }
  if (concluidas.length) console.log(JSON.stringify({ acao: 'release-concluido', concluidas }));
  return voltaram;
}

/** Release com a main ja comprovada (ou Dados/BI, ou justificativa): conclui. */
function conferirReleasesSemGit(data, ref) {
  const feitas = [];
  for (const m of data.melhorias) {
    if (!m || m.oculto || m.mesclado_em || String(m.status_planejamento || '') !== 'release') continue;
    if (mainComprovada(m) || isentaTravaGit(m) || justificativaAprovada(m)) { concluiRelease(m, ref); feitas.push(m.codigo || m.id); }
  }
  return feitas;
}
function concluiRelease(m, ref) {
  /* NA ESTEIRA DE QA (EP-035) a main comprovada nao conclui: leva o card ao
     Teste de Release, e quem conclui e o QA. */
  if (m.esteira_qa_em && typeof esteiraQaVale === 'function' && esteiraQaVale(m)) {
    m.status_planejamento = 'teste_release';
    m.status = 'iniciada';
    m.release_main = { em: ref, por: TRAVA_GIT_QUEM, motivo: mainComprovada(m) ? 'código na main'
                       : justificativaAprovada(m) ? 'justificativa aprovada' : 'sem código no git (Dados/BI)' };
    m.qa_trilha = (Array.isArray(m.qa_trilha) ? m.qa_trilha : []).concat([{ de: 'release', para: ETAPA_TESTE_RELEASE,
      tipo: 'passo', por: TRAVA_GIT_QUEM, em: new Date().toISOString(), motivo: m.release_main.motivo }]).slice(-60);
    delete m.git_pendencia;
    return;
  }
  m.status_planejamento = 'concluido';
  m.status = 'concluida';
  if (!m.concluido_em) m.concluido_em = ref;
  const motivo = mainComprovada(m) ? (m.em_producao ? 'subiu para produção' : 'código na main')
               : justificativaAprovada(m) ? 'justificativa aprovada' : isentaTravaGit(m) ? 'sem código no git (Dados/BI)' : 'código na main';
  m.release_concluido = { em: ref, por: TRAVA_GIT_QUEM, motivo };
  delete m.git_pendencia;
}

/* ═══ A TRILHA DO GIT SOZINHA (11/12/2026) ══════════════════════════════════
 *
 * "esse conferir no git, terei que rodar um por um toda vez? nao conseguimos
 *  fazer o sync nao?"
 *
 * O cron da esteira (15 em 15 minutos, horario comercial) le os PRs MERGEADOS
 * da organizacao nos ultimos dias — UMA busca, e nao uma por demanda — e
 * atualiza a trilha (`git_prova`) de toda demanda aberta que aparece neles (e
 * da concluida que ainda nao tem a PR de homolog). O
 * Release que chegou a main conclui ali mesmo. Uma vez por dia (a primeira
 * rodada) a janela e de 14 dias; nas outras, ontem e hoje.
 *
 * QUAIS CODIGOS UM PR CARREGA: o do titulo e o da branch (como na trava) e, dos
 * commits que entraram com ele, o da branch de cada "Merge pull request #N from
 * dono/<branch>" e o do titulo de cada squash "... (#N)". E por ai que o PR de
 * release (release/... -> main), sem codigo no titulo, leva cada demanda dele
 * para a main. Texto livre de commit nao conta (referencia nao e entrega). */
/* A organizacao mergeia ~65 PRs por dia (develop e homolog de todo repo), e a
 * busca do GitHub devolve no maximo 1000 por consulta: a janela vai em fatias
 * de 7 dias, os PRs para a main (os releases, que levam os commits) numa
 * consulta propria, e tudo sob um teto de chamadas (o plano Free do Worker da
 * 50 subrequisicoes por execucao). A rodada de 15 minutos olha ontem e hoje;
 * a primeira do dia, 14 dias. */
const SINC_GIT_DIAS = 2;
const SINC_GIT_DIAS_FUNDO = 14;
const SINC_GIT_FATIA_DIAS = 7;
const SINC_GIT_CHAMADAS = 30;

/** Os codigos AX-NNN (normalizados, sem zero a esquerda) de um texto. */
function codigosNoTexto(texto) {
  const out = new Set();
  const re = /(^|[^A-Za-z0-9])AX-?0*(\d+)(?!\d)/gi;
  let m;
  while ((m = re.exec(String(texto || '')))) out.add('AX-' + m[2]);
  return [...out];
}
/** O que o PR leva: { diretos: [codigos do titulo/branch], porCommit: [dos commits] }. */
function codigosDoPr(pr) {
  const diretos = new Set(codigosNoTexto(pr && pr.title).concat(codigosNoTexto(pr && pr.headRefName)));
  const porCommit = new Set();
  for (const n of ((pr && pr.commits && pr.commits.nodes) || [])) {
    const h = String((n && n.commit && n.commit.messageHeadline) || '');
    const mg = h.match(/^Merge pull request #\d+ from [^/\s]+\/(\S+)/);
    const alvo = mg ? mg[1] : (/\(#\d+\)\s*$/.test(h) ? h : '');
    for (const c of codigosNoTexto(alvo)) if (!diretos.has(c)) porCommit.add(c);
  }
  return { diretos: [...diretos], porCommit: [...porCommit] };
}
const chaveCodigo = (c) => { const n = String(c || '').match(/^AX-?0*(\d+)$/i); return n ? 'AX-' + n[1] : ''; };

/** Os PRs mergeados da organizacao desde `dias` atras. Os que foram para a
 *  main/master vem com os commits (todos: um release passa de 100). Devolve a
 *  lista; `.incompleto` quando o teto de chamadas cortou a busca. */
async function prsRecentes(env, dias, buscar) {
  const dia = (ms) => new Date(ms).toISOString().slice(0, 10);
  const agora = Date.now();
  const desde = dia(agora - dias * 86400000);
  const org = 'org:' + TRAVA_GIT_ORG + ' is:pr is:merged ';
  const campos = 'id title headRefName headRefOid baseRefName merged mergedAt state url ' +
                 'repository{name homolog:ref(qualifiedName:"refs/heads/homolog"){name}}';
  const comCommits = ' commits(first:100){pageInfo{hasNextPage endCursor} nodes{commit{messageHeadline}}}';
  let chamadas = 0, incompleto = false;
  const todos = [];
  const busca = async (filtro, porPagina, extra) => {
    const q = 'query($q:String!,$depois:String){search(query:$q,type:ISSUE,first:' + porPagina +
              ',after:$depois){pageInfo{hasNextPage endCursor} nodes{... on PullRequest{' + campos + extra + '}}}}';
    let depois = null;
    for (;;) {
      if (chamadas >= SINC_GIT_CHAMADAS) { incompleto = true; return; }
      chamadas++;
      const d = await gqlGit(env, q, { q: org + filtro, depois }, buscar);
      if (!d.search) throw new Error('github sem busca');
      for (const pr of d.search.nodes || []) if (pr && pr.merged) todos.push(pr);
      if (!d.search.pageInfo || !d.search.pageInfo.hasNextPage) return;
      depois = d.search.pageInfo.endCursor;
    }
  };
  // 1. Os releases (para a main/master), com os commits: e o que conclui.
  const releasesDe = todos.length;
  await busca('merged:>=' + desde + ' base:main', 50, comCommits);
  await busca('merged:>=' + desde + ' base:master', 50, comCommits);
  for (const pr of todos.slice(releasesDe)) {
    let pi = pr.commits && pr.commits.pageInfo;
    while (pi && pi.hasNextPage && pr.id) {
      if (chamadas >= SINC_GIT_CHAMADAS) { incompleto = true; break; }
      chamadas++;
      const d = await gqlGit(env, 'query($id:ID!,$depois:String){node(id:$id){... on PullRequest{' +
                                  'commits(first:100,after:$depois){pageInfo{hasNextPage endCursor} nodes{commit{messageHeadline}}}}}}',
                             { id: pr.id, depois: pi.endCursor }, buscar);
      const mais = d.node && d.node.commits;
      if (!mais) break;
      pr.commits.nodes = (pr.commits.nodes || []).concat(mais.nodes || []);
      pi = mais.pageInfo;
    }
  }
  // 2. O resto (develop, homolog, ...), sem commits, em fatias do mais novo para o mais antigo.
  for (let fim = agora; dia(fim) >= desde; fim -= SINC_GIT_FATIA_DIAS * 86400000) {
    const ini = Math.max(fim - (SINC_GIT_FATIA_DIAS - 1) * 86400000, Date.parse(desde + 'T00:00:00Z'));
    await busca('merged:' + dia(ini) + '..' + dia(fim) + ' -base:main -base:master', 100, '');
    if (incompleto) break;
  }
  if (incompleto) todos.incompleto = true;
  return todos;
}

/** Aplica os PRs na base: a trilha de cada demanda aberta citada, e o Release
 *  que chegou a main conclui. Puro (testavel). Devolve { atualizadas, concluidas }. */
function aplicaSincGit(data, prs, ref) {
  const porCod = new Map();
  for (const pr of prs || []) {
    const c = codigosDoPr(pr);
    for (const k of c.diretos) { if (!porCod.has(k)) porCod.set(k, []); porCod.get(k).push(pr); }
    for (const k of c.porCommit) { if (!porCod.has(k)) porCod.set(k, []); porCod.get(k).push(Object.assign({}, pr, { viaCommit: true })); }
  }
  const atualizadas = [], concluidas = [];
  for (const m of (data && data.melhorias) || []) {
    if (!m || m.oculto || m.mesclado_em || isentaTravaGit(m)) continue;
    const e = String(m.status_planejamento || '');
    if (e === 'negada') continue;
    /* A CONCLUIDA SEM A PR DE HOMOLOG AINDA E ACOMPANHADA (16/12/2026): quem
       concluiu por justificativa ("sobe no proximo pacote") ganha a PR no card
       quando ela for mergeada. So a trilha muda; a etapa nao. */
    if (e === 'concluido' && m.git_prova && m.git_prova.homolog_em) continue;
    const lista = porCod.get(chaveCodigo(m.codigo));
    if (!lista) continue;
    const antes = JSON.stringify(m.git_prova || null);
    const r = niveisDosPrs(lista);
    registraProvaGit(m, r, ref);
    if (e === 'release' && mainComprovada(m)) { concluiRelease(m, ref); concluidas.push(m.codigo); }
    if (e === 'release' && String(m.status_planejamento) === 'concluido') atualizadas.push(m.codigo);
    else if (JSON.stringify(m.git_prova || null) !== antes) atualizadas.push(m.codigo);
  }
  return { atualizadas, concluidas };
}

/** A rodada: le a base, aplica os PRs recentes (e confere ate 5 Releases que
 *  nao apareceram neles), e grava UMA vez se algo mudou. `fila` e a do historico. */
async function sincronizaGit(env, gh, fila, dias, buscar) {
  if (!travaGitLigada(env)) return { desligada: true };
  const textoDaBase = (d) => textoDaBaseFila(d, fila);
  const prs = await prsRecentes(env, dias || SINC_GIT_DIAS, buscar);
  for (let tent = 0; ; tent++) {
    const meta = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
    if (!meta.ok) throw new Error('ler base ' + meta.status);
    const file = await meta.json();
    const raw = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(), { headers: { Accept: 'application/vnd.github.raw' } });
    if (!raw.ok) throw new Error('ler base ' + raw.status);
    const atual = JSON.parse(await raw.text());
    const base = JSON.parse(JSON.stringify(atual));
    const ref = hojeGit();
    const r = aplicaSincGit(atual, prs, ref);
    // Os Releases que os PRs recentes nao citaram: o compare, com teto.
    let consultas = 0;
    for (const m of atual.melhorias || []) {
      if (consultas >= TRAVA_GIT_POR_GRAVACAO) break;
      if (!m || m.oculto || m.mesclado_em || String(m.status_planejamento || '') !== 'release' || !m.codigo || isentaTravaGit(m)) continue;
      if (r.atualizadas.includes(m.codigo)) continue;
      consultas++;
      let n;
      try { n = await niveisDoCodigo(env, m.codigo, buscar, true); } catch (e) { continue; }
      const antes = JSON.stringify(m.git_prova || null);
      registraProvaGit(m, n, ref);
      if (n.main || mainComprovada(m)) { concluiRelease(m, ref); r.concluidas.push(m.codigo); r.atualizadas.push(m.codigo); }
      else if (JSON.stringify(m.git_prova || null) !== antes) r.atualizadas.push(m.codigo);
    }
    const parcial = prs.incompleto ? { incompleto: true } : {};
    if (!r.atualizadas.length) return Object.assign({ prs: prs.length, atualizadas: [], concluidas: [], gravou: false }, parcial);
    registraHistorico(atual, base, TRAVA_GIT_QUEM, 'git');
    atual.atualizado_em = new Date().toISOString();
    const put = await gh('contents/' + FILE_PATH, {
      method: 'PUT',
      body: JSON.stringify({ message: 'chore: trilha do git sincronizada (' + r.atualizadas.length + ' demandas' +
                                      (r.concluidas.length ? ', ' + r.concluidas.length + ' concluídas pelo Release' : '') + ')',
                             content: toB64(textoDaBase(atual)), sha: file.sha }),
    });
    if (!put.ok) {
      const t = await put.text();
      if (conflitoDeSha(put.status, t) && tent < GRAVA_TENTATIVAS - 1) { if (fila) fila.length = 0; continue; }
      throw new Error('gravar ' + put.status + ' ' + t.slice(0, 120));
    }
    return Object.assign({ prs: prs.length, atualizadas: r.atualizadas, concluidas: r.concluidas, gravou: true }, parcial);
  }
}

/* ═══ SALES OPS SEM TRAVAS, POR ENQUANTO (09/11/2026) ════════════════════
 * Josias Bueno e Rikelme Santos (Sales Ops) ficam fora das travas do painel do
 * dev nas demandas deles: abrir task, definir sprint e mover no Kanban. Vale para
 * a demanda cujo responsavel e um deles, ou sem responsavel e marcada Sales Ops.
 * A espelho mora no `dev.html` (`salesOpsLivre`). Desligar: false aqui e la. */
/* DESLIGADO (30/12/2026): "volte o perfil do time de sales no padrao dos demais;
   retire a exclusividade sales, eles passam a ser devs". A marca da conta
   continua no cadastro, sem efeito nenhum. */
const SALES_OPS_SEM_TRAVA = false;
/* 16/11/2026 (PRD RF-22): QUEM tem essa liberacao deixou de ser uma lista de
   primeiros nomes no codigo e virou a marca `kanban_livre` da conta, ligada em
   Usuarios (admin) e em Configuracoes > Pessoas (app). A primeira carga marca
   as contas que a lista marcava (Josias e Rikelme), entao no deploy ninguem
   ganha nem perde. Senha compartilhada nao tem conta, logo nao tem a marca. */
function contaKanbanLivre(ident) {
  return !!(ident && ident.usuario && ident.usuario.kanban_livre);
}
/* 10/11/2026: "reveja os acessos do Rikelme e Josias para movimentarem todo o
   kanban sem bloqueios (dev/sales)". Vale para QUALQUER demanda das frentes
   Desenvolvimento e Sales Ops; so a de Dados/BI fica de fora. */
function demandaSalesOpsLivre(m) {
  return !!m && m.dados_bi !== true;
}
/* A MESMA LIBERACAO NA API (17/11/2026): "Mesma possibilidade de movimentacao
 * do Kanban em tela deve ser permitido movimentar via endpoint" — o Rikelme nao
 * conseguia pela API. A conta liberada (papel dev) mexe em qualquer demanda que
 * nao seja Dados/BI, como no Kanban (axis-acoes.js, `salesOpsLivre`). */
function contaSalesOpsLivre(ident) {
  // A marca da conta (`kanban_livre`, 16/11/2026), a mesma do painel do dev.
  return SALES_OPS_SEM_TRAVA && contaKanbanLivre(ident);
}
const ETAPAS_SALES_OPS_API = ['backlog', 'levantar_req', 'planning', 'planejado', 'em_andamento',
                              'analise_qa', 'validacao_area', 'validacao', 'concluido'];

function salesOpsForaDasTravas(data, servidor, ident) {
  if (!SALES_OPS_SEM_TRAVA || !contaKanbanLivre(ident) || !data || !Array.isArray(data.melhorias)) return data;
  const antes = new Map(((servidor && servidor.melhorias) || []).map(v => [v && v.id, v]));
  return Object.assign({}, data, { melhorias: data.melhorias.filter(m => {
    const v = antes.get(m && m.id);
    // A demanda tem de ser do Sales Ops antes E depois: nao vale "pegar" a de outro time.
    return !(demandaSalesOpsLivre(m) && (!v || demandaSalesOpsLivre(v)));
  }) });
}

function faltaHoras(m) {
  const h = Number(m && m.horas_realizadas);
  return !Number.isFinite(h) || h <= 0;
}

// Devolve os codigos que estao ENTRANDO em concluido sem hora nenhuma.
function entrandoEmConcluidoSemHoras(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const presos = [];
  for (const m of recebido.melhorias) {
    if (!m || String(m.status_planejamento || '') !== 'concluido' || m.epico === true) continue;
    const velha = antes.get(m.id);
    // Demanda que o servidor nao conhece e import de historico ou cadastro do
    // proprio PM/PO — a autoridade que decide. Nao e o furo do fluxo.
    if (!velha) continue;
    if (String(velha.status_planejamento || '') === 'concluido') continue;  // ja estava
    if (faltaHoras(m)) presos.push(m.codigo || m.id);
  }
  return presos;
}


/* ═══ QUEM PODE MARCAR O COMITE ════════════════════════════════════════════
 *
 * "Marcacao do validado pelo comite: so PM/PO ou Lideranca (Paullymax ou
 *  Guilherme Augusto)."
 *
 * Copia de `selo-validacao.js` — o Worker nao importa modulo nenhum, e ha
 * invariante rodando as duas lado a lado.
 *
 * POR LOGIN, E NUNCA POR NOME: ha DOIS Guilhermes devs na base,
 * `guilherme.augusto` e `guilherme.oliveira` (Guilherme Eloi). Casar por
 * primeiro nome autorizaria o Eloi, e ninguem notaria — a marca sairia igual.
 *
 * Paullymax nao precisa da marca porque a conta dele JA E admin: ele entra
 * pela primeira porta. A marca e para a lideranca que nao e PM/PO.
 *
 * 16/11/2026 (PRD RF-23): a segunda porta deixou de ser a lista de logins
 * (`guilherme.augusto`) e virou a marca `marca_comite` da conta — continua por
 * CONTA, e nao por nome, entao o outro Guilherme segue de fora. A primeira
 * carga marca a conta que a lista marcava.
 */
function podeMarcarComite(ident) {
  if (!ident) return false;
  if (String(ident.papel || '').toLowerCase() === 'admin') return true;
  return !!(ident.usuario && ident.usuario.marca_comite);
}

/** A MARCA DO COMITE VOLTA AO QUE ESTAVA quando quem gravou nao pode muda-la.
 *
 *  REVERTE, E NAO RECUSA A PUBLICACAO INTEIRA. Uma aba aberta desde ontem
 *  remonta a demanda por lista fechada de campos e reenvia o que leu — recusar
 *  travaria a publicacao de quem nao tentou marcar nada. Revertendo, o resto
 *  grava e a resposta DIZ o que foi desfeito: silencio aqui faria a pessoa
 *  acreditar que marcou.
 *
 *  Compara pelo conteudo, e nao por presenca: quem nao mexeu reenvia igual, e
 *  igual nao e tentativa. */
/* ═══ A PAUSA POR TERCEIRO ABRE E FECHA O ACOMPANHAMENTO (PRD RF-18 e RF-19) ═
 *
 * "Cobrar o fornecedor no dia certo": aprovada uma pausa por terceiro, nasce
 * um acompanhamento (data/follow.json) com o fornecedor e o retorno prometido;
 * retomada a demanda, ele e encerrado. Feito AQUI, depois de a base gravar, e
 * nao na tela: vale igual para quem aprova pelo app ou pelo admin antigo.
 *
 * IDEMPOTENTE pela chave `pausa:<id>:<pausado_em>` em `origem.chave`: rodar de
 * novo nao duplica, e uma pausa nova da mesma demanda (outro `pausado_em`) e
 * outro acompanhamento. So mexe nos acompanhamentos que ELE criou
 * (`origem.tipo === 'pausa_terceiro'`) — os escritos a mao nao se tocam.
 *
 * Sem data prometida, o retorno fica para daqui a 7 dias, com a observacao
 * dizendo isso: o follow exige data, e "nunca cobrar" seria pior.
 *
 * `pausasParaAcompanhar(melhorias, hoje)` e a regra pura (testada lado a lado);
 * `sincronizaAcompanhamentosDaPausa` le e grava o arquivo. Falha aqui NUNCA
 * desfaz nem atrasa a gravacao da base: so registra no log. */
function chavePausaTerceiro(m) { return 'pausa:' + m.id + ':' + String(m.pausado_em || '').slice(0, 10); }
function pausasParaAcompanhar(melhorias, itens, hoje) {
  const dia = String(hoje || '').slice(0, 10);
  const mais7 = (() => { const q = dia.split('-').map(Number); return new Date(Date.UTC(q[0], q[1] - 1, q[2] + 7)).toISOString().slice(0, 10); })();
  const desejadas = new Map();
  for (const m of melhorias || []) {
    if (!m || !m.id || m.oculto || m.mesclado_em) continue;
    const t = m.pausa_terceiro;
    if (!String(m.pausado_em || '').trim() || !t || typeof t !== 'object' || !String(t.nome || '').trim()) continue;
    desejadas.set(chavePausaTerceiro(m), { m, t });
  }
  const daPausa = (itens || []).filter(it => it && it.origem && it.origem.tipo === 'pausa_terceiro');
  /* So o ABERTO conta como "ja existe". A chave e pelo DIA da pausa: pausar,
     retomar e pausar de novo no mesmo dia repete a chave, e o acompanhamento
     encerrado da primeira nao pode impedir o da segunda — o fornecedor ficaria
     sem cobranca. A nova linha ganha um id proprio (`-2`, `-3`...). */
  const abertas = new Set(daPausa.filter(it => !it.concluido).map(it => it.origem.chave));
  const ids = new Set((itens || []).map(it => it && it.id));
  const criar = [];
  for (const [chave, { m, t }] of desejadas) {
    if (abertas.has(chave)) continue;
    const idBase = 'fw-pausa-' + String(m.id).slice(-12) + '-' + String(m.pausado_em).slice(0, 10).replace(/-/g, '');
    let id = idBase;
    for (let n = 2; ids.has(id); n++) id = idBase + '-' + n;
    const prometido = /^\d{4}-\d{2}-\d{2}$/.test(String(t.retorno || '')) ? String(t.retorno) : '';
    criar.push({
      id,
      atividade: limpaTexto('Retorno de ' + t.nome + ' sobre ' + (m.codigo ? m.codigo + ' ' : '') + (m.titulo || ''), 200),
      pessoa: limpaTexto(t.nome, 80),
      retorno: prometido || mais7,
      observacao: limpaTexto([m.pausa_motivo ? 'O que se espera: ' + m.pausa_motivo : '',
                              t.contato ? 'Contato: ' + t.contato : '',
                              prometido ? '' : 'Sem data prometida: cobrar em uma semana.'].filter(Boolean).join('\n'), 2000),
      concluido: false, concluido_em: '', criado_em: new Date().toISOString(),
      origem: { tipo: 'pausa_terceiro', melhoria_id: m.id, chave },
    });
  }
  const encerrar = daPausa.filter(it => !it.concluido && !desejadas.has(it.origem.chave)).map(it => it.id);
  return { criar, encerrar };
}
async function sincronizaAcompanhamentosDaPausa(gh, melhorias, hoje) {
  try {
    const temTerceiro = (melhorias || []).some(m => m && m.pausa_terceiro);
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const meta = await gh('contents/' + FOLLOW_PATH + '?t=' + Date.now());
      if (!meta.ok && meta.status !== 404) return;
      const sha = meta.ok ? (await meta.json()).sha : null;
      let doc = { itens: [] };
      if (sha) {
        const raw = await gh('contents/' + FOLLOW_PATH + '?raw=' + Date.now(), { headers: { Accept: 'application/vnd.github.raw' } });
        if (!raw.ok) return;
        try { doc = JSON.parse(await raw.text()) || { itens: [] }; } catch (_) { return; }
      }
      const itens = Array.isArray(doc.itens) ? doc.itens : [];
      if (!temTerceiro && !itens.some(it => it && it.origem && it.origem.tipo === 'pausa_terceiro' && !it.concluido)) return;
      const { criar, encerrar } = pausasParaAcompanhar(melhorias, itens, hoje);
      if (!criar.length && !encerrar.length) return;
      const agora = new Date().toISOString();
      const fecha = new Set(encerrar);
      const novos = itens.map(it => (it && fecha.has(it.id) ? Object.assign({}, it, { concluido: true, concluido_em: agora }) : it)).concat(criar);
      const novoDoc = { itens: novos, atualizado_em: agora };
      const corpo = { message: 'chore: acompanhamentos da pausa por terceiro ' + agora, content: toB64(JSON.stringify(novoDoc, null, 2)) };
      if (sha) corpo.sha = sha;
      const put = await gh('contents/' + FOLLOW_PATH, { method: 'PUT', body: JSON.stringify(corpo) });
      if (put.ok) return;
      if (put.status !== 409 && put.status !== 422) { console.log('[acompanhamento da pausa] falha ' + put.status); return; }
    }
  } catch (e) { console.log('[acompanhamento da pausa] ' + (e && e.message || e)); }
}

/* A DEMANDA E DESTA CONTA? O criterio da API (`meuDono`): o nome da conta, os
 * nomes declarados (`nome_demandas`) e o derivado do e-mail, todos por
 * igualdade sem acento e sem caixa, contra cada nome do campo `dev`. */
function demandaDaConta(m, ident) {
  const u = (ident && ident.usuario) || null;
  if (!u || !m) return false;
  const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const eu = nomeNaDemanda(ident);
  const declarados = String(u.nome_demandas || '').split(/[\/,;]/).map(x => x.trim()).filter(Boolean);
  const aceitos = [...declarados, nomeDemandasDoEmail(u.email || '', eu), eu].filter(Boolean).map(norm);
  return String(m.dev || '').split('/').map(x => norm(x)).filter(Boolean).some(n => aceitos.includes(n));
}

/* QUEM TENTA TOMAR A DEMANDA DE OUTRO (PRD RF-14): no servidor ela ja tem
 * dono, esse dono nao e quem grava, e o envio poe a demanda no nome de quem
 * grava. Devolve [{ codigo, dono }]. Tirar o proprio nome (devolver a fila) e
 * mexer em demanda sem dono nao entram. */
function tomandoDemandaDeOutro(recebido, servidor, ident) {
  if (!recebido || !Array.isArray(recebido.melhorias) || !ident || !ident.usuario) return [];
  const antes = new Map(((servidor && servidor.melhorias) || []).map(v => [v && v.id, v]));
  const fora = [];
  for (const m of recebido.melhorias) {
    const v = m && antes.get(m.id);
    if (!v || !String(v.dev || '').trim()) continue;                 // sem dono no servidor: livre
    if (String(m.dev || '') === String(v.dev || '')) continue;       // dono nao mudou
    if (demandaDaConta(v, ident)) continue;                          // o dono era quem grava
    if (!demandaDaConta(m, ident)) continue;                         // nao esta se pondo no nome
    fora.push({ codigo: v.codigo || v.titulo || v.id, dono: String(v.dev).trim() });
  }
  return fora;
}

function preservaComite(recebido, servidor, autorizado) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const revertidas = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antes.get(m.id);
    if (!velha) continue;                 // demanda nova: nada a preservar
    const iguais = JSON.stringify(velha.comite || null) === JSON.stringify(m.comite || null);
    if (iguais) continue;
    if (autorizado) continue;
    if (velha.comite === undefined) delete m.comite;
    else m.comite = velha.comite;
    revertidas.push(m.codigo || m.id);
  }
  return revertidas;
}

/* ═══ A HOMOLOGACAO DA AREA ════════════════════════════════════════════════
 *
 * Copia de `homologacao.js` — o Worker nao importa modulo nenhum, e ha
 * invariante rodando as duas lado a lado, como em `bisDaDemanda`.
 *
 *   evolucao     em andamento -> VALIDACAO DA AREA -> PM/PO. Sem atalho.
 *   sustentacao  pode cortar direto para o PM/PO, COM registro de quem validou.
 *
 * E a TELA NAO PODE SER A UNICA TRAVA: o arraste no Kanban ja foi a porta dos
 * fundos tres vezes (AX-096, AX-127, AX-211), e a API aceita pedido de script.
 *
 * SEM TIPO CONTA COMO EVOLUCAO. Deixar a classificacao vazia nao pode virar o
 * caminho mais curto para pular a homologacao.
 */
const HOMOLOG_AREA = 'validacao_area';
const HOMOLOG_PMPO = 'validacao';

function homologRegistro(m) {
  const h = (m || {}).homologacao;
  if (!h || typeof h !== 'object') return null;
  const quem = String(h.quem == null ? '' : h.quem).trim();
  if (!quem) return null;
  return { quem: quem.slice(0, 120), em: String(h.em || '').slice(0, 30),
           ok: h.ok !== false, obs: String(h.obs || '').slice(0, 300) };
}
function homologada(m) {
  const r = homologRegistro(m);
  return !!(r && r.ok);
}
function homologEhEvolucao(m) {
  return String((m || {}).tipo || '').trim().toLowerCase() !== 'sustentacao';
}

/* ═══ A VALIDACAO DA AREA PELO QA OU PELO PRODUTO (22/12/2026) ══════════════
 *
 * "Novo espaco no card com botao de validado, espaco para texto caso necessario
 *  e campo para anexo das evidencias. Uma vez validado, recebe a TAG validado
 *  pelo usuario: podera subir para producao; sem a tag, fica so em homologacao.
 *  Caso passe os 5 dias, a task movimenta para PM/PO; essas, sem validacao, nao
 *  irao para producao. A partir de agora validacao da area so marca como
 *  validado o QA, ou produto."
 *
 * `area_validada` = { por, login, papel ('qa' | 'produto'), em, texto,
 * evidencias } e gravado SO pela rota `validar-area` (marca QA ou area de
 * produto na conta, nunca o dev do card) e pela `demanda-homologar` da conta do
 * product-gate. As publicacoes devolvem o valor do servidor
 * (`preservaValidacaoArea`). Validar ja envia ao PM/PO.
 *
 * SEM VALIDACAO NAO VAI PARA PRODUCAO: o card que subiu ao PM/PO pelos 5 dias
 * uteis nao vai a Release; o PM/PO o conclui "sem producao" (nao se valida
 * depois). DAQUI PARA FRENTE: so para quem ENTROU na area a partir de
 * VALIDACAO_AREA_DESDE (`validacao_area_em`). Sair da area para o PM/PO a mao
 * pede a validacao, ou o aceite registrado antes da virada (regra de antes). */
const VALIDACAO_AREA_DESDE = '2026-12-22';
function areaValidada(m) {
  const v = m && m.area_validada;
  return !!(v && typeof v === 'object' && String(v.por || '').trim());
}
function regraValidacaoArea(m) {
  const d = String((m && m.validacao_area_em) || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= VALIDACAO_AREA_DESDE;
}
/** Passou pela area na regra nova e NAO foi validado: so homologacao, sem producao. */
function semValidacaoDaArea(m) {
  return !!m && m.epico !== true && regraValidacaoArea(m) && !areaValidada(m);
}
/** Pode sair da area para o PM/PO: validado, ou aceite registrado antes da virada. */
function saiDaAreaValidada(m) {
  if (areaValidada(m)) return true;
  const h = homologRegistro(m);
  return !!(h && h.ok && String(h.em || '').slice(0, 10) < VALIDACAO_AREA_DESDE);
}
/** As telas nao escrevem `area_validada`: o corpo recebe o valor do servidor. */
function preservaValidacaoArea(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return;
  const antes = new Map();
  for (const v of (servidor && servidor.melhorias) || []) if (v && v.id) antes.set(v.id, v);
  for (const m of recebido.melhorias) {
    if (!m) continue;
    const v = antes.get(m.id);
    if (v && v.area_validada !== undefined) m.area_validada = JSON.parse(JSON.stringify(v.area_validada));
    else delete m.area_validada;
  }
}

/** Quem esta ENTRANDO numa etapa sem cumprir a regra da homologacao.
 *  Devolve `[{ id, codigo, motivo, campo }]` — o `id` e o que leva a tela ate
 *  a demanda, como nas outras guardas desta rota. */
function entrandoSemHomologacao(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const presos = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id || m.epico === true) continue;
    const velha = antes.get(m.id);
    // Demanda que o servidor nao conhece e cadastro novo — nao ha transicao
    // para policiar, e a mesma excecao das outras guardas desta rota.
    if (!velha) continue;
    const de = String(velha.status_planejamento || '');
    const para = String(m.status_planejamento || '');
    if (de === para) continue;

    if (para === HOMOLOG_AREA && !String(m.solicitante || '').trim()) {
      presos.push({ id: m.id, codigo: m.codigo || m.id, campo: 'solicitante',
                    motivo: 'Informe o solicitante: e ele quem homologa nesta etapa.' });
      continue;
    }
    if (para === HOMOLOG_PMPO) {
      if (de === HOMOLOG_AREA) {
        /* 22/12/2026: so o QA ou o produto valida (`area_validada`); o aceite
           registrado antes da virada ainda vale (`saiDaAreaValidada`). */
        if (!saiDaAreaValidada(m)) {
          presos.push({ id: m.id, codigo: m.codigo || m.id, campo: 'homologacao',
                        motivo: 'Falta a validacao da area: o QA ou o produto marca Validado no card.' });
        }
        continue;
      }
      // SPIKE OU ESTUDO NA ESTEIRA DE QA (EP-035): sem validacao, direto ao PM/PO.
      if (m.spike === true && typeof esteiraQaVale === 'function' && esteiraQaVale(velha)) continue;
      if (homologEhEvolucao(m)) {
        presos.push({ id: m.id, codigo: m.codigo || m.id, campo: 'etapa',
                      motivo: 'Evolucao passa pela Validacao da area antes do PM/PO.' });
      } else if (!homologada(m)) {
        presos.push({ id: m.id, codigo: m.codigo || m.id, campo: 'homologacao',
                      motivo: 'Sustentacao pode ir direto ao PM/PO, mas registre quem validou a entrega.' });
      }
      continue;
    }
    /* SEM VALIDACAO DA AREA NAO VAI PARA PRODUCAO (22/12/2026): nada de Release;
       o PM/PO conclui sem producao. */
    if (para === 'release' && semValidacaoDaArea(m)) {
      presos.push({ id: m.id, codigo: m.codigo || m.id, campo: 'validacao_area',
                    motivo: 'Sem validacao da area (QA ou produto): fica so em homologacao e nao vai para producao. Conclua sem producao.' });
      continue;
    }
    /* SAIR DA AREA so para Em andamento ou PM/PO. Qualquer outro destino sai
       do fluxo — inclusive Concluido, que pularia a validacao inteira. */
    if (de === HOMOLOG_AREA && para !== 'em_andamento') {
      presos.push({ id: m.id, codigo: m.codigo || m.id, campo: 'etapa',
                    motivo: 'Da Validacao da area so se vai para Em andamento ou para a Validacao PM/PO.' });
    }
  }
  return presos;
}

/* SISTEMA E OBRIGATORIO A PARTIR DE PLANEJADO.
 *
 * A AX-290 ficou viva sem tema e aparecia como "Sem sistema" no grafico do painel —
 * uma fatia que nao responde a pergunta que o grafico faz. E o efeito nao para na
 * tela: demanda sem sistema cai fora do filtro por sistema, do corte por assunto do
 * deck, do agrupamento dos Relatorios e da conta de "para onde a capacidade foi".
 * Ela existe em todo lugar como uma sobra sem nome.
 *
 * SO A PARTIR DE PLANEJADO, como o piso de pontuacao: em backlog e levantar_req a
 * ideia ainda esta sendo entendida, e exigir o sistema ali barraria o registro de
 * uma demanda que acabou de chegar. Do compromisso em diante, ela precisa dizer de
 * que sistema e.
 *
 * RECUSA, e nao carimba um padrao. Nao ha sistema padrao defensavel: escolher um
 * colocaria informacao errada onde nao havia nenhuma, e informacao errada e pior
 * que ausente porque ninguem a procura depois. Mesmo desenho de
 * `entrandoEmConcluidoSemDev`.
 */
function entrandoAlocadaSemSistema(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const temas = new Set(((recebido.temas) || []).map(t => t && t.id).filter(Boolean));
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const presos = [];
  for (const m of recebido.melhorias) {
    if (!m || m.oculto || m.mesclado_em) continue;
    if (!ETAPAS_ALOCADA.includes(String(m.status_planejamento || ''))) continue;
    if (m.tema_id && temas.has(m.tema_id)) continue;
    const velha = antes.get(m.id);
    /* JA ESTAVA ASSIM: nao barra. Travar por ESTADO faria toda gravacao falhar por
       causa de um registro antigo, e a pessoa que so queria salvar um texto ficaria
       presa a um problema que nao criou. A trava e na TRANSICAO — mesmo criterio das
       horas e do responsavel. */
    if (velha && ETAPAS_ALOCADA.includes(String(velha.status_planejamento || '')) &&
        !(velha.tema_id && temas.has(velha.tema_id))) continue;
    /* ═══ O QUE VOLTA E O NOME DA DEMANDA, E NAO O ID INTERNO ═══════════════
     *
     * Aqui estava `m.codigo || m.id`, e o `||` e o defeito: demanda NOVA nao tem
     * codigo — ele nasce na gravacao, no servidor —, entao sobrava o id.
     *
     * Aconteceu em 24/09: a recusa chegou a tela como "Escolha o sistema antes
     * de planejar: mufxdq9ocnh7k27dbb". Quem estava na tela nao tinha como saber
     * de que demanda se tratava; pior, a demanda que ela acabara de escrever
     * estava correta — quem bloqueou foi OUTRA, criada na mesma aba, porque o
     * `publish` manda o estado inteiro e uma recusa barra tudo.
     *
     * Volta objeto, e nao texto: o `id` deixa a tela ABRIR a demanda culpada, que
     * e a unica coisa que resolve de verdade. O `rotulo` e o que se le. */
    const titulo = String(m.titulo || '').trim();
    presos.push({
      id: m.id || '',
      codigo: m.codigo || '',
      titulo: titulo,
      rotulo: m.codigo
        ? m.codigo + (titulo ? ' · ' + titulo.slice(0, 60) : '')
        : (titulo ? '"' + titulo.slice(0, 60) + '"' : '(demanda sem título)'),
    });
  }
  return presos;
}

/** DEMANDA NOVA SEM SOLICITANTE — recusa.
 *
 *  "Deixe o campo solicitante obrigatorio para abertura da task."
 *
 *  POR QUE NA ABERTURA, E NAO EM TODA GRAVACAO. O solicitante e quem HOMOLOGA
 *  na Validacao da area; sem nome, a etapa nao tem dono e o contador de cinco
 *  dias corre para ninguem. A regra ja existia na entrada daquela etapa
 *  (`entrandoSemHomologacao`) — e ela chegava tarde: a demanda nascia anonima,
 *  andava pelo quadro, e so quando alguem a mandava para a area e que o nome
 *  fazia falta. Sao 119 abertas hoje sem solicitante, e o comentario da regra
 *  da etapa ja dizia, antes disto existir, que "quem cria uma demanda nova
 *  informa sempre — essa exigencia vive na abertura". Vive agora.
 *
 *  TRAVA NA CRIACAO, E NAO NO ESTADO — mesmo criterio das outras seis guardas.
 *  So olha melhoria que o servidor ainda nao conhece. Travar por estado faria
 *  toda gravacao falhar por causa das 119 antigas, e quem so queria corrigir um
 *  texto ficaria preso a um problema que nao criou.
 *
 *  `oculto` e `mesclado_em` ficam de fora: demanda escondida ou fundida em
 *  outra nao tem homologacao pela frente.
 *
 *  O ROTULO SEGUE A LICAO DA IRMA ACIMA: demanda nova NAO TEM CODIGO — ele
 *  nasce nesta gravacao —, entao `m.codigo || m.id` entregaria o id interno a
 *  tela, como ja aconteceu em 24/09 ("Escolha o sistema antes de planejar:
 *  mufxdq9ocnh7k27dbb"). Aqui o nome legivel e o titulo.
 */
/* ═══ PAUSAR E PEDIDO, E A TRAVA E AQUI ═══════════════════════════════════
 *
 * "Toda demanda pausada deverá exigir justificativa e só pausa após aprovação
 *  de um dos ADM."
 *
 * A justificativa JA era obrigatoria nas tres telas. O servidor, porem, nunca
 * checou nada sobre pausa — uma aba antiga, um script, ou um ajuste futuro numa
 * das telas pausava sem motivo e ninguem notava. E a regra de SEMPRE nesta
 * base: regra que mora so na tela e regra que ainda vai falhar.
 *
 * MESMA REGRA DE `pausa.js`, duplicada aqui de proposito — o Worker nao importa
 * arquivo nenhum, como ja acontece com `limpaDevs` contra `dev-nome.js` e com o
 * vinculo contra `vinculo.js`. A invariante "o Worker e o pausa.js concordam"
 * roda as duas lado a lado, caso por caso, e e ela que impede a divergencia.
 *
 * SAO TRES PERGUNTAS DIFERENTES, e por isso tres funcoes:
 *   QUEM pausou   — `dev-publish` nao pode criar pausa; o painel do dev PEDE.
 *   COM QUE MOTIVO — vale para todos, ADM incluido.
 *   DESDE QUANDO  — aprovar um pedido grava a data DO PEDIDO, nao a de hoje.  */
const PAUSA_MIN_MOTIVO = 10;

function pausaIso(v) {
  const d = String(v == null ? '' : v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}

function pausaMotivoRuim(motivo) {
  const m = String(motivo == null ? '' : motivo).trim();
  if (!m) return 'Escreva por que a demanda precisa parar.';
  if (m.length < PAUSA_MIN_MOTIVO) {
    return 'A justificativa esta curta demais (' + m.length + ' de ' +
           PAUSA_MIN_MOTIVO + ' caracteres). Diga o que trava a demanda.';
  }
  return '';
}

function pausaPedidoDe(m) {
  const p = m && m.pausa_pedido;
  if (!p || typeof p !== 'object') return null;
  const em = pausaIso(p.em);
  if (!em) return null;
  return { em, por: String(p.por || '').trim(), motivo: String(p.motivo || '').trim() };
}

/** Indice por id, para as tres travas lerem o servidor do mesmo jeito. */
function pausaAntes(servidor) {
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  return antes;
}

/** AS DEMANDAS QUE ESTE ENVIO ESTA PAUSANDO — criando ou mudando o dia.
 *
 *  RETOMAR NAO ENTRA: limpar `pausado_em` nao e pausar, e travar a retomada
 *  deixaria a demanda presa esperando um ADM para voltar a andar, que e o
 *  contrario do que a regra quer. */
function pausasDesteEnvio(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = pausaAntes(servidor);
  const novas = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const agora = pausaIso(m.pausado_em);
    if (!agora) continue;
    const velho = pausaIso((antes.get(m.id) || {}).pausado_em);
    if (agora === velho) continue;
    novas.push({ m, velho, agora, antes: antes.get(m.id) || null });
  }
  return novas;
}

/** O PAINEL DO DEV NAO PAUSA — ele pede. */
function pausandoSemSerAdm(recebido, servidor) {
  return pausasDesteEnvio(recebido, servidor).map(({ m, velho, agora }) => ({
    id: m.id, codigo: m.codigo || '', titulo: String(m.titulo || '').trim(),
    campo: 'pausa', de: velho, para: agora,
    rotulo: m.codigo || String(m.titulo || '').trim() || m.id,
  }));
}

/** PAUSA SEM JUSTIFICATIVA, venha de onde vier — o ADM tambem escreve o porque. */
function pausandoSemMotivo(recebido, servidor) {
  const presos = [];
  for (const { m } of pausasDesteEnvio(recebido, servidor)) {
    const ruim = pausaMotivoRuim(m.pausa_motivo);
    if (!ruim) continue;
    presos.push({
      id: m.id, codigo: m.codigo || '', titulo: String(m.titulo || '').trim(),
      campo: 'pausa_motivo', motivo: ruim,
      rotulo: m.codigo || String(m.titulo || '').trim() || m.id,
    });
  }
  return presos;
}

/** A APROVACAO NAO PODE PERDER A RETROATIVIDADE NO CAMINHO.
 *
 *  O dev pede na segunda, o ADM aprova na quarta: a pausa vale DESDE A SEGUNDA.
 *  Uma tela que gravasse `hoje` ali devolveria ao dev os dias de espera —
 *  calada, e sem ninguem conseguir apontar quando a conta mudou. */
function pausaAprovadaComDataErrada(recebido, servidor) {
  const presos = [];
  for (const { m, agora, antes } of pausasDesteEnvio(recebido, servidor)) {
    const ped = pausaPedidoDe(antes);
    if (!ped || agora === ped.em) continue;
    presos.push({
      id: m.id, codigo: m.codigo || '', campo: 'pausado_em',
      pedido_em: ped.em, gravado: agora,
      rotulo: m.codigo || String(m.titulo || '').trim() || m.id,
    });
  }
  return presos;
}

function nascendoSemSolicitante(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Set();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.add(m.id);
  const presos = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id || m.oculto || m.mesclado_em) continue;
    if (antes.has(m.id)) continue;                       // ja existia: nao e abertura
    if (ehVinculadaAConhecida(m, antes)) continue;       // herda o da principal
    if (String(m.solicitante || '').trim()) continue;
    const titulo = String(m.titulo || '').trim();
    presos.push({
      id: m.id,
      codigo: m.codigo || '',
      titulo: titulo,
      campo: 'solicitante',
      rotulo: m.codigo
        ? m.codigo + (titulo ? ' · ' + titulo.slice(0, 60) : '')
        : (titulo ? '"' + titulo.slice(0, 60) + '"' : '(demanda sem título)'),
      motivo: 'Informe quem pediu esta demanda: e o solicitante quem homologa ' +
              'a entrega na Validacao da area.',
    });
  }
  return presos;
}

/** A ASSINATURA DE UM TITULO — como duas demandas se reconhecem iguais.
 *
 *  Existe porque nada, em camada nenhuma, impedia criar duas demandas identicas.
 *  Em 25/08 a AX-324 e a AX-325 nasceram com 91 segundos de diferenca, mesmo
 *  titulo, mesma dev e a MESMA descricao de 848 caracteres byte a byte. As duas
 *  gravaram, as duas deram "Salvo!", e a primeira ficou orfa ate ser apagada a
 *  mao — e apagar nao deixa rastro, entao o caso so foi reconstituivel pelos
 *  commits do repositorio de dados.
 *
 *  So o TITULO entra. Medido nas 324 demandas da base: comparar por titulo,
 *  ignorando dev e descricao, colide exatamente UMA vez — no par que se quer
 *  barrar. Zero falso positivo em toda a historia. Uma regra que exigisse
 *  tambem a descricao deixaria passar a duplicata que ninguem descreveu.
 *
 *  ESTE CORPO E COPIADO NO WORKER, e uma invariante exige que os dois sejam
 *  identicos. A tela avisa antes; o Worker recusa. Se as duas normalizacoes
 *  divergirem, a tela liberaria o que o servidor barra — e a pessoa levaria um
 *  erro que a tela dizia nao existir. */
function tituloAssinatura(t) {
  return String(t == null ? '' : t)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** DUAS DEMANDAS VIVAS COM O MESMO TITULO — recusa.
 *
 *  Trava na CRIACAO, e nao no estado: so olha melhoria que o servidor ainda nao
 *  conhece. Mesmo criterio das outras cinco guardas — travar por estado faria
 *  toda gravacao falhar por causa de um registro antigo, e quem so queria salvar
 *  um texto ficaria preso a um problema que nao criou.
 *
 *  Compara contra as VIVAS: negada, oculta e mesclada nao contam. Reaproveitar o
 *  titulo de uma demanda negada e legitimo — a ideia voltou.
 *
 *  Confere tambem as novas ENTRE SI, no mesmo envio: duas iguais que nunca
 *  chegaram ao servidor nao teriam com que colidir sem isso.
 */
/* PROCURA A MESMA COISA NO REPOSITORIO DE CODIGO.
 *
 * A busca da plataforma cobria o Roadmap e mais nada, e o vinculo entre os dois
 * mundos quase nao e feito: das 98 issues abertas no AXCRED-DJANGO, 97 nao tem
 * demanda correspondente — oito delas de seguranca. Um dev consulta, recebe
 * "pode criar", e cria uma demanda sobre algo que ja esta descrito numa issue.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * "NAO ACHEI" E "NAO CONSEGUI OLHAR" SAO RESPOSTAS DIFERENTES.
 *
 * Esta e a regra que da o formato a funcao. O repositorio de codigo tem OUTRO
 * dono (`audaxcapitalsa`) que o dos dados (`CapFernando`), e nao ha garantia de
 * que o token do Worker alcance os dois. Devolver `[]` quando a chamada falha
 * faria o dev criar a duplicata acreditando que a busca foi completa — pior do
 * que nao ter busca nenhuma, porque da confianca falsa.
 *
 * Entao: ou `consultado: true` com a lista, ou `consultado: false` com o motivo.
 * Nunca uma lista vazia significando as duas coisas.
 * ───────────────────────────────────────────────────────────────────────────
 *
 * Busca no TITULO (`in:title`), aberta E fechada: issue fechada e trabalho que
 * ja foi feito, e saber disso vale tanto quanto saber do que esta em aberto — e
 * a mesma pergunta que `validada` responde do lado do Roadmap.
 */
async function procuraNoGit(env, palavras) {
  const repo = String((env && env.CODE_REPO) || '').trim();
  if (!repo) {
    return { consultado: false, motivo: 'repositorio_nao_configurado',
             detalhe: 'Defina CODE_REPO (ex.: "dono/repo") para a busca alcancar o codigo.' };
  }
  if (!palavras || !palavras.length) {
    return { consultado: false, motivo: 'termo_sem_palavras',
             detalhe: 'O termo nao tem palavra especifica o bastante para procurar no codigo.' };
  }
  /* DUAS PALAVRAS, E NAO SEIS. O GitHub trata os termos como E: exigir seis
     palavras no titulo casou 1 de 7 nos testes contra o repositorio real; duas
     casaram 6 de 7.

     E sao DUAS TENTATIVAS porque as duas escolhas erram em casos diferentes. As
     duas PRIMEIRAS palavras perdem a #1087 — o titulo do dev comeca em "expansao
     societaria" e a issue fala "rastreamento" e "autenticacao". As duas MAIORES
     acham essa e perdem as que dependem de palavra curta e especifica, como
     "serasa" ou "grupo". A segunda so roda quando a primeira volta vazia, entao
     na pratica a maioria das buscas custa uma chamada. */
  const maiores = palavras.slice()
    .sort((a, b) => b.length - a.length || palavras.indexOf(a) - palavras.indexOf(b));
  const tentativas = [
    { nome: 'primeiras', termos: palavras.slice(0, 2) },
    { nome: 'mais-longas', termos: maiores.slice(0, 2) },
  ].filter((t, i, todas) => t.termos.length &&
    // A segunda so vale a pena se for diferente da primeira.
    (i === 0 || t.termos.join(' ') !== todas[0].termos.join(' ')));

  try {
    let j = null, usada = '';
    for (const t of tentativas) {
      const q = t.termos.join(' ') + ' in:title repo:' + repo + ' is:issue';
      const r = await fetch('https://api.github.com/search/issues?per_page=8&q=' +
                            encodeURIComponent(q), {
        headers: { Authorization: 'token ' + env.GH_TOKEN,
                   Accept: 'application/vnd.github.v3+json',
                   'User-Agent': 'audax-roadmap-worker' },
      });
      if (!r.ok) {
        // 403 aqui e quase sempre teto de busca do GitHub (30/min) ou token sem
        // alcance no repositorio — os dois merecem aparecer, e nao virar lista vazia.
        return { consultado: false, motivo: 'http_' + r.status, repositorio: repo,
                 detalhe: r.status === 403
                   ? 'Sem permissao no repositorio, ou limite de busca do GitHub atingido.'
                   : 'O GitHub respondeu ' + r.status + ' para a busca.' };
      }
      j = await r.json();
      usada = t.termos.join(' ');
      if ((j.items || []).length) break;
    }
    return {
      consultado: true,
      repositorio: repo,
      // Por quais palavras a busca foi feita. Sem isso, "total: 0" nao distingue
      // "nao existe" de "procurei pelas palavras erradas" — e o dev nao tem como
      // decidir se refina o termo ou se pode criar.
      procurado_por: usada,
      total: (j && j.total_count) || 0,
      issues: ((j && j.items) || []).map(i => ({
        numero: i.number,
        titulo: i.title || '',
        estado: i.state || '',
        resolvida: i.state === 'closed',
        url: i.html_url || '',
        rotulos: (i.labels || []).map(l => (typeof l === 'string' ? l : l.name)).filter(Boolean),
      })),
    };
  } catch (e) {
    return { consultado: false, motivo: 'falha_rede', repositorio: repo,
             detalhe: String((e && e.message) || e).slice(0, 160) };
  }
}

function criandoTituloRepetido(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const viva = m => m && !m.oculto && !m.mesclado_em &&
                    String(m.status_planejamento || '') !== 'negada';
  const conhecidos = new Set();
  const porTitulo = new Map();
  for (const m of (servidor && servidor.melhorias) || []) {
    if (!m || !m.id) continue;
    conhecidos.add(m.id);
    if (!viva(m)) continue;
    const k = tituloAssinatura(m.titulo);
    if (k && !porTitulo.has(k)) porTitulo.set(k, m.codigo || m.id);
  }
  const presos = [];
  for (const m of recebido.melhorias) {
    if (!m || !m.id || conhecidos.has(m.id)) continue;   // so o que e NOVO
    if (!viva(m)) continue;
    const k = tituloAssinatura(m.titulo);
    if (!k) continue;
    const dono = porTitulo.get(k);
    if (dono) presos.push({ titulo: String(m.titulo || '').slice(0, 70), existente: dono });
    else porTitulo.set(k, m.codigo || '(a mesma gravacao)');
  }
  return presos;
}

// Entrar em CONCLUIDO sem responsavel. `corrigeSemDev` cobre planejado,
// em_andamento e validacao rebaixando para backlog — mas concluido nao pode ser
// rebaixado: a demanda foi entregue, e devolver ela para o backlog seria apagar
// a entrega para consertar um campo. Entao aqui a saida e a mesma das horas:
// recusar a transicao, e deixar quem esta na tela preencher.
//
// Sem esta guarda sobra o que sobrou na base: AX-079, concluida sem dev desde a
// carga inicial, invisivel em todo relatorio por pessoa.
/* COMECAR SEM DONO, PELO PAINEL DO DEV (03/11/2026). A Marina puxou a AX-1144
   da fila do time para Em andamento e ela sumiu: a etapa mudou, o responsavel
   ficou vazio, e demanda em andamento sem dono nao esta na fila (que e de quem
   ainda nao comecou) nem no nome de ninguem. A tela agora grava o nome de quem
   moveu; esta guarda pega o que escapar (tela em cache, corpo montado a mao).
   So a TRANSICAO: o que ja estava assim no servidor nao trava a gravacao de
   outra coisa. */
function entrandoNoTrabalhoSemDev(recebido, servidor) {
  const ETAPAS = ['em_andamento', 'analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release'];
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const presos = [];
  for (const m of recebido.melhorias) {
    if (!m || !ETAPAS.includes(String(m.status_planejamento || '')) || m.epico === true) continue;
    if (String(m.dev || '').trim()) continue;
    const velha = antes.get(m.id);
    if (velha && String(velha.status_planejamento || '') === String(m.status_planejamento || '')) continue;
    const titulo = String(m.titulo || '').trim();
    presos.push({ id: m.id || '', codigo: m.codigo || '', titulo: titulo,
                  rotulo: (m.codigo || '') + (titulo ? ' · ' + titulo.slice(0, 60) : '') });
  }
  return presos;
}

function entrandoEmConcluidoSemDev(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const presos = [];
  for (const m of recebido.melhorias) {
    if (!m || String(m.status_planejamento || '') !== 'concluido' || m.epico === true) continue;
    const velha = antes.get(m.id);
    // Igual a guarda das horas: registro que o servidor nao conhece e import ou
    // cadastro do proprio PM/PO, e nao o furo do fluxo.
    if (!velha) continue;
    if (String(velha.status_planejamento || '') === 'concluido') continue;
    /* VOLTA OBJETO, E NAO TEXTO — mesma razao de `entrandoAlocadaSemSistema`.
       `m.codigo || m.id` sobra o id quando a demanda e nova, e id interno nao
       resolve nada para quem esta na tela. O `id` deixa a tela ABRIR a demanda
       culpada, que e a unica coisa que resolve; o `rotulo` e o que se le. */
    if (!String(m.dev || '').trim()) {
      const titulo = String(m.titulo || '').trim();
      presos.push({
        id: m.id || '',
        codigo: m.codigo || '',
        titulo: titulo,
        rotulo: m.codigo
          ? m.codigo + (titulo ? ' · ' + titulo.slice(0, 60) : '')
          : (titulo ? '"' + titulo.slice(0, 60) + '"' : '(demanda sem título)'),
      });
    }
  }
  return presos;
}


/* ═══ SPIKE SO CONCLUI COM TRES ASSINATURAS ════════════════════════════════
 *
 * "As tasks devem me permitir abrir spike, ao usar essa categoria, na validacao
 *  devera exigir 3 aprovacoes (Fernando, Paullymax e Guilherme Augusto) sem
 *  essas aprovacoes, nao conseguimos finalizar e abrir tasks para
 *  desenvolvimento."
 *
 * O spike e trabalho de investigacao: o que sai dele nao e codigo, e uma
 * DECISAO — e por isso ela e assinada por mais de uma pessoa antes de virar
 * backlog de desenvolvimento.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * AS ASSINATURAS SAO DO SERVIDOR, E NUNCA DO CORPO.
 *
 * Esta e a parte que nao pode ser negociada. `spike_aprovacoes` e gravado pela
 * rota `spike-aprovar`, que le QUEM esta assinando da sessao — nao do que a tela
 * mandou. Se a base viesse do corpo, bastaria publicar tres aprovacoes
 * inventadas para passar, e o controle inteiro seria teatro.
 *
 * E a mesma razao ja escrita em `registraHistorico`: "um registro que o auditado
 * pode apagar nao serve". Aqui vale em dobro, porque o registro E a autorizacao.
 */
const SPIKE_ASSINATURAS = 3;

/* As aprovacoes que VALEM: uma por pessoa, e so de quem carrega a marca hoje.
 * Quem perdeu a marca deixa de contar — a assinatura dela nao autoriza mais
 * nada, e manter o numero de pe com uma assinatura que nao vale seria pior que
 * pedir de novo. */
function spikeAprovacoesValidas(m, aprovadores) {
  const podem = new Set((aprovadores || [])
    .map(a => String((a && a.login) || a || '').toLowerCase()).filter(Boolean));
  const vistos = new Set();
  return (((m || {}).spike_aprovacoes) || []).filter(a => {
    const login = String((a && a.login) || '').toLowerCase();
    if (!login || !podem.has(login) || vistos.has(login)) return false;
    vistos.add(login);
    return true;
  });
}

/* QUEM PODE ASSINAR, lido da base de contas. Devolve `[]` quando nao ha D1 —
 * e ai a guarda barra qualquer spike, porque nenhuma assinatura vale. Recusar e
 * o lado seguro: liberar por falta de lista transformaria uma indisponibilidade
 * em porta aberta, que e como controles de aprovacao costumam morrer. */
async function spikeAprovadores(env) {
  if (!env || !env.POKER_DB) return [];
  try {
    /* SEM `contasMigrar` AQUI. Ela estava nesta funcao e esta funcao estava na
       rota `dados` — dezenas de statements no D1 em toda leitura, e a tela
       inteira ficou em branco. A coluna e criada pelas rotas que gerenciam
       conta (`usuarios`, `identifica`), que ja chamam a migracao; enquanto ela
       nao existir, a consulta abaixo falha e devolve lista vazia, que e o lado
       seguro: sem aprovadores, nenhum spike fecha. */
    const r = await env.POKER_DB.prepare(
      'SELECT login, nome FROM usuario WHERE aprova_spike = 1 AND ativo = 1 ORDER BY nome').all();
    return r.results || [];
  } catch (_) { return []; }
}

/* AS ASSINATURAS GRAVADAS VOLTAM AO OBJETO QUE VAI SER ESCRITO.
 * O corpo NUNCA e a base. Sem isto, qualquer tela que monte a demanda por lista
 * fechada de campos apagaria as assinaturas ao salvar — e foi exatamente o que
 * ja aconteceu nesta base com `historico`, com a pausa e com o grill. */
function preservaAssinaturasSpike(recebido, servidor) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return;
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  for (const m of recebido.melhorias) {
    if (!m || !m.id) continue;
    const velha = antes.get(m.id);
    const gravadas = (velha && Array.isArray(velha.spike_aprovacoes)) ? velha.spike_aprovacoes : [];
    /* DEVOLVIDA AO DEV ZERA AS ASSINATURAS. O que foi assinado era a entrega que
       voltou; deixar as assinaturas de pe faria a proxima versao ser concluida
       com o aval de uma anterior, que ninguem leu. */
    const voltou = velha && String(velha.status_planejamento || '') === 'validacao' &&
                   String(m.status_planejamento || '') === 'em_andamento';
    m.spike_aprovacoes = voltou ? [] : gravadas;
  }
}

/* Quem esta entrando em Concluido sendo spike e sem as assinaturas.
 * TRANSICAO, e nao estado — mesmo criterio das horas, do responsavel e do
 * sistema: spike ja concluido antes desta regra existir nao prende ninguem. */
function entrandoEmConcluidoSpikeSemAssinatura(recebido, servidor, aprovadores) {
  if (!recebido || !Array.isArray(recebido.melhorias)) return [];
  const antes = new Map();
  for (const m of (servidor && servidor.melhorias) || []) if (m && m.id) antes.set(m.id, m);
  const presos = [];
  for (const m of recebido.melhorias) {
    if (!m || m.oculto || m.mesclado_em) continue;
    if (!m.spike) continue;
    if (String(m.status_planejamento || '') !== 'concluido') continue;
    const velha = antes.get(m.id);
    if (velha && String(velha.status_planejamento || '') === 'concluido') continue;
    /* A CONTA E SOBRE O QUE ESTA GRAVADO, e nao sobre o que veio no corpo. */
    const gravadas = spikeAprovacoesValidas(velha || m, aprovadores);
    if (gravadas.length >= SPIKE_ASSINATURAS) continue;
    const titulo = String(m.titulo || '').trim();
    presos.push({
      id: m.id || '',
      codigo: m.codigo || '',
      titulo: titulo,
      faltam: SPIKE_ASSINATURAS - gravadas.length,
      assinaram: gravadas.map(a => a.nome || a.login),
      rotulo: m.codigo
        ? m.codigo + (titulo ? ' · ' + titulo.slice(0, 60) : '')
        : (titulo ? '"' + titulo.slice(0, 60) + '"' : '(demanda sem título)'),
    });
  }
  return presos;
}

// ─── REFERENCIA AO GITHUB ──────────────────────────────────────────────
// Antes havia UM campo `link_externo` para "o link da demanda", e ele estava
// preenchido em ZERO das 201 demandas. Duas razoes: um slot para tres coisas
// diferentes nao serve para nenhuma, e — a parte que faltava notar — ele nunca
// existiu em tela alguma; so a API o aceitava.
//
// Agora sao tres, e cada um sabe o que e. E o que permite ir do card para o
// codigo e voltar. `link_externo` continua aceito e devolvido, para nao quebrar
// automacao que ja o use.
const LINKS_GH = ['link_issue', 'link_pr', 'link_milestone'];

// Aceita o NUMERO SOLO, mas SO com o repositorio informado em `link_repo`. Quem
// automatiza tem o numero vindo do proprio GitHub, e exigir a URL montada seria
// trabalho de string do lado errado — mas expandir com um repositorio padrao era
// pior: existem axcaixa, PDF_CADASTRO, Workos_ia e outros, e um "683" de axcaixa
// virava link de axcred, gravado e clicavel apontando para o lugar errado.
// Reportado no mesmo dia em que subiu. Erro silencioso e o pior tipo.
//
// `link_pr` aceita varios separados por espaco: demanda quebrada em dois PRs e
// rotina, e sem isso o segundo iria para a observacao.
const GH_CAMINHO = { link_issue: 'issues', link_pr: 'pull', link_milestone: 'milestone' };
// owner/repo, ou vazio. Recusa qualquer coisa que nao tenha essa forma: aceitar
// texto livre aqui montaria URL invalida com cara de valida.
function ghRepoValido(t) {
  const s = String(t || '').trim().replace(/^\/+|\/+$/g, '');
  return /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(s) ? s : '';
}

function linkGhNormaliza(campo, valor, repo) {
  const r = ghRepoValido(repo);
  const um = (v) => {
    const t = String(v || '').trim();
    if (!t) return '';
    if (/^https?:\/\//i.test(t)) return t;
    const n = t.replace(/^#/, '').trim();
    // Sem repositorio o numero fica como esta e a validacao recusa. Expandir com
    // um padrao e exatamente o defeito que isto corrige.
    if (/^\d+$/.test(n) && r) {
      return 'https://github.com/' + r + '/' + GH_CAMINHO[campo] + '/' + n;
    }
    return t;
  };
  const bruto = String(valor || '').trim();
  if (!bruto) return '';
  if (campo !== 'link_pr') return um(bruto);
  return bruto.split(/[\s,;]+/).filter(Boolean).map(um).join(' ');
}

// Devolve o texto do erro, ou '' se esta valido.
function linkGhErro(campo, valor, repo) {
  const v = linkGhNormaliza(campo, valor, repo);
  if (!v) return '';
  const partes = campo === 'link_pr' ? v.split(/\s+/).filter(Boolean) : [v];
  for (const u of partes) {
    if (!/^https?:\/\//i.test(u)) {
      if (/^#?\d+$/.test(u)) {
        return 'Para usar so o numero em ' + campo + ', informe tambem "link_repo" ' +
               '(ex.: "audaxcapitalsa/axcaixa"). Ou mande o endereco completo.';
      }
      return 'Em ' + campo + ', use o numero (com "link_repo") ou o endereco completo ' +
             'comecando com http.';
    }
  }
  return '';
}

// Aplica os tres sobre a demanda. Devolve o texto do erro (e nao aplica nada) ou
// null. Uma funcao para as duas rotas: a validacao de `link_externo` estava
// escrita duas vezes e ja divergia — uma checava vazio antes, a outra nao.
function aplicaLinksGh(m, body, mudou) {
  // Valida TODOS antes de aplicar QUALQUER um. Numa passada so, um corpo com
  // issue valida e PR invalido deixava a issue gravada no objeto e devolvia erro:
  // hoje a rota descarta o objeto e nao ha dano, mas e armadilha pronta para
  // quem reusar esta funcao antes de um save.
  // `link_repo` NAO e gravado na demanda: o repositorio ja esta dentro da URL, e
  // guardar de novo criaria duas fontes que podem discordar.
  const repo = body.link_repo;
  if (typeof body.link_repo === 'string' && body.link_repo.trim() && !ghRepoValido(repo)) {
    return { campo: 'link_repo',
             detail: 'Use a forma "organizacao/repositorio", ex.: "audaxcapitalsa/axcaixa".' };
  }
  for (const campo of LINKS_GH) {
    if (typeof body[campo] !== 'string') continue;
    const err = linkGhErro(campo, body[campo], repo);
    if (err) return { campo, detail: err };
  }
  for (const campo of LINKS_GH) {
    if (typeof body[campo] !== 'string') continue;
    m[campo] = limpaTexto(linkGhNormaliza(campo, body[campo], repo), 600);
    if (mudou) mudou.push(campo);
  }
  return null;
}

function atribuiCodigosProjeto(data) {
  if (!data || !Array.isArray(data.projetos)) return 0;
  let maior = 0;
  for (const p of data.projetos) {
    const n = /^EP-(\d+)$/.exec(String(p && p.codigo || ''));
    if (n) maior = Math.max(maior, parseInt(n[1], 10));
  }
  let novos = 0;
  // Vazio E repetido. Dois projetos chegaram a nascer com EP-001 porque a lista
  // foi zerada entre as duas criacoes: sem olhar repetido, o Worker preservava a
  // duplicata para sempre, e dois projetos com o mesmo codigo nao se distinguem
  // em nenhum relatorio.
  const usados = new Set();
  for (const p of data.projetos) {
    if (!p) continue;
    const cod = String(p.codigo || '');
    // Proposta pendente nao queima numero: se for recusada, o EP ficaria com um
    // buraco que ninguem sabe explicar depois. O codigo nasce na aprovacao.
    if (!projetoAprovado(p)) { p.codigo = ''; continue; }
    if (cod && !usados.has(cod)) { usados.add(cod); continue; }
    maior += 1;
    p.codigo = 'EP-' + String(maior).padStart(3, '0');
    usados.add(p.codigo);
    novos += 1;
  }
  return novos;
}

// Projeto sem o campo conta como aprovado: os que existem hoje foram criados
// pelo proprio PM/PO no Admin, e criar ali JA e a aprovacao. Sem esta regra,
// todos eles virariam pendentes na primeira leitura.
function projetoAprovado(p) {
  return String((p && p.aprovacao) || 'aprovado') === 'aprovado';
}

// Demanda nao pode pertencer a projeto que nao existe ou que ainda nao foi
// aprovado. Vale no Worker porque o vinculo se faz em duas telas por caminhos
// diferentes, e uma proposta recusada nao pode deixar demanda pendurada nela.
// Nao rejeita a gravacao: solta o vinculo e informa, como corrigeSemDev.
function corrigeProjetoInvalido(data) {
  if (!data || !Array.isArray(data.melhorias)) return [];
  const validos = new Set((data.projetos || []).filter(projetoAprovado).map(p => p.id));
  const soltas = [];
  for (const m of data.melhorias) {
    if (!m || !m.projeto_id) continue;
    if (!validos.has(m.projeto_id)) {
      soltas.push({ id: m.id, codigo: m.codigo || '', titulo: m.titulo || '' });
      m.projeto_id = '';
    }
  }
  return soltas;
}

// Etapa com trabalho comprometido exige responsavel. Validado tambem AQUI porque
// as telas podem mudar e o arrastar de card tem varios caminhos; o Worker e o
// unico ponto por onde toda gravacao passa.
// Nao rejeita a gravacao inteira por causa disso: seria travar o trabalho de todo
// mundo por um card. Devolve a etapa para 'backlog' e informa quais mexeu, para a
// tela avisar.
/* ═══ ROBO NAO TEM TASK (23/12/2026) ═══════════════════════════════════
 *
 * Regra do PM/PO: "abriu task para o Robo, automaticamente cai" para o
 * dev configurado em `DEV_DO_ROBO`". A conta ROBO abre demandas pela API (origem
 * `endpoint`) e o nome dela ia parar no dono e no solicitante, deixando a
 * demanda sem uma pessoa que responda por ela, nem para entregar nem para
 * homologar na Validacao da area.
 *
 * Corre na base INTEIRA a cada gravacao (publish, dev-publish e a abertura
 * pela API), entao as que ja existem com ROBO tambem passam para esse
 * dev na primeira gravacao depois do deploy. Devolve os
 * codigos que mexeu. */
/* O NOME VEM DA CONFIGURACAO (`DEV_DO_ROBO` em wrangler.toml), e nao do
 * codigo: nome escrito aqui falha calado no dia em que a pessoa sai. Vazio,
 * a regra fica desligada e nada muda. Lido a cada requisicao em `fetch`. */
let DEV_DO_ROBO = '';
function leDevDoRobo(env) {
  DEV_DO_ROBO = String((env && env.DEV_DO_ROBO) || '').trim();
}
function ehRobo(nome) {
  return String(nome || '').trim().toUpperCase() === 'ROBO';
}
function corrigeDevRobo(data) {
  const ajustados = [];
  if (!DEV_DO_ROBO) return ajustados;
  for (const m of (data && data.melhorias) || []) {
    if (!m) continue;
    let mexeu = false;
    if (ehRobo(m.dev)) { m.dev = DEV_DO_ROBO; mexeu = true; }
    if (ehRobo(m.solicitante)) { m.solicitante = DEV_DO_ROBO; mexeu = true; }
    if (mexeu) ajustados.push(m.codigo || m.id);
  }
  return ajustados;
}

function corrigeSemDev(data) {
  corrigeDevRobo(data);   // dono ROBO vira o DEV_DO_ROBO antes de olhar o dono
  const ETAPAS = ['planejado', 'em_andamento', 'analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release'];
  const ajustados = [];
  for (const m of (data.melhorias || [])) {
    if (!m || m.mesclado_em) continue;
    /* PLANEJADO NA SPRINT FICA SEM DONO DE PROPOSITO: e o backlog da sprint, que
       o time pega quando ela comecar (`SPRINTPO.dispensaDev` / `naPoolDoTime`).
       Rebaixar para backlog tiraria a demanda da sprint que o PO montou. */
    if (m.status_planejamento === 'planejado' &&
        /^S[1-5]-(0[1-9]|1[0-2])-\d{4}$/.test(String(m.sprint_po || ''))) continue;
    if (ETAPAS.includes(m.status_planejamento) && !String(m.dev || '').trim()) {
      m.status_planejamento = 'backlog';
      m.status = 'recebida';
      ajustados.push(m.codigo || m.id);
    }
  }
  return ajustados;
}

function atribuiCodigos(data) {
  if (!data || !Array.isArray(data.melhorias)) return 0;
  let maior = 0;
  for (const m of data.melhorias) {
    const n = /^AX-(\d+)$/.exec(String(m && m.codigo || ''));
    if (n) maior = Math.max(maior, parseInt(n[1], 10));
  }
  let novos = 0;
  const vistos = new Set(data.melhorias.map(m => m && m.codigo).filter(Boolean));
  /* QUANTOS USAM CADA CODIGO, E QUEM CHEGOU PRIMEIRO — contado UMA vez.
   *
   * Aqui havia um `filter` e um `find` sobre as melhorias inteiras DENTRO do laco
   * das melhorias: 1.047 x 1.047, mais de um milhao de comparacoes para responder
   * "este codigo se repete?". Medido na base de producao, era o trecho mais caro
   * do publish inteiro — 21ms dos 74ms, mais do que os tres JSON somados.
   *
   * A troca nao muda decisao nenhuma. O `filter` original enxergava o array
   * sendo mutado, entao valia perguntar se precontar mudaria o resultado: nao
   * muda. Quem e renumerado recebe codigo ACIMA de `maior`, que ja e o maior
   * existente, entao a renumeracao nunca cria nem desfaz uma duplicata entre os
   * codigos originais — as duas contagens so podem divergir no numero, nunca no
   * `> 1`, e o desempate continua sendo o primeiro da ordem original.
   *
   * As chaves sao so os codigos que sao STRING, de proposito: a comparacao
   * original era `x.codigo === atual` com `atual` ja convertido por `String()`,
   * entao um codigo numerico nunca casava. Guardar o valor cru preserva isso. */
  const quantos = new Map();
  const primeiro = new Map();
  for (const x of data.melhorias) {
    const c = x && x.codigo;
    if (typeof c !== 'string' || !c) continue;
    quantos.set(c, (quantos.get(c) || 0) + 1);
    if (!primeiro.has(c)) primeiro.set(c, x);
  }
  for (const m of data.melhorias) {
    if (!m) continue;
    const atual = String(m.codigo || '');
    // Sem codigo, ou com um codigo que outra demanda ja usa (importacao, copia)
    const duplicado = atual && (quantos.get(atual) || 0) > 1;
    if (!atual || (duplicado && vistos.has(atual) && m !== primeiro.get(atual))) {
      maior += 1;
      m.codigo = 'AX-' + String(maior).padStart(3, '0');
      vistos.add(m.codigo);
      novos += 1;
    }
  }
  return novos;
}


/* ═══ A MIGRACAO RODA UMA VEZ POR ISOLATE, E NAO POR REQUISICAO ════════════
 *
 * "esta dando muitos erros" — e o log do Worker mostrou o que era:
 * `exceededCpu`. Uma leitura de 102 bytes queimava 20 a 29ms de CPU e as vezes
 * estourava o teto, morrendo ANTES de responder. Nao e rede e nao e limite de
 * requisicoes: o Worker era morto no meio.
 *
 * Esta funcao e cinco `prepare` mais cinco ALTER TABLE que ESTOURAM e sao
 * capturados — exceção custa CPU —, e ela roda dentro de `identifica`, que roda
 * em toda requisicao autenticada. Dez idas ao banco e cinco excecoes para
 * devolver um arquivo que ja estava pronto.
 *
 * O isolate e reaproveitado entre requisicoes, entao uma flag de modulo reduz
 * isso a uma vez por partida fria. O esquema nao muda sozinho no meio do
 * caminho: quem muda e um deploy, e deploy troca o isolate.
 *
 * NAO E CACHE DE DADO, e de TRABALHO JA FEITO. Se o isolate reiniciar, ela roda
 * de novo — que e exatamente o que se quer. */
let _migrouContas = false;

let _migrouErros = false;
async function errosMigrar(db) {
  if (_migrouErros) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS erro_tela (
      id INTEGER PRIMARY KEY AUTOINCREMENT, codigo TEXT NOT NULL, em TEXT NOT NULL,
      login TEXT, tela TEXT, tipo TEXT, status INTEGER, mensagem TEXT, detalhe TEXT, navegador TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS erro_tela_codigo ON erro_tela (codigo)'),
    db.prepare('CREATE INDEX IF NOT EXISTS erro_tela_em ON erro_tela (em)'),
  ]);
  _migrouErros = true;
}

async function contasMigrar(db) {
  if (_migrouContas) return;
  _migrouContas = true;
  return contasMigrarAgora(db);
}

async function contasMigrarAgora(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS usuario (
      id TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE, nome TEXT NOT NULL,
      senha_hash TEXT NOT NULL, salt TEXT NOT NULL, papel TEXT NOT NULL,
      ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT NOT NULL,
      ultimo_acesso TEXT, email TEXT, pendente INTEGER NOT NULL DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS sessao (
      token TEXT PRIMARY KEY, usuario_id TEXT NOT NULL, expira_em TEXT NOT NULL,
      criado_em TEXT NOT NULL)`),
    // Pedidos de nova senha. Sem servico de e-mail no Worker, o admin resolve
    // pela tela — a fila e o que faz o pedido nao se perder.
    db.prepare(`CREATE TABLE IF NOT EXISTS senha_pedido (
      id TEXT PRIMARY KEY, usuario_id TEXT NOT NULL, criado_em TEXT NOT NULL,
      atendido INTEGER NOT NULL DEFAULT 0)`),
  ]);
  // A tabela usuario nasceu sem estas duas colunas e ja existe em producao.
  await colunaSeFaltar(db, 'usuario', 'email', 'TEXT');
  await colunaSeFaltar(db, 'usuario', 'pendente', 'INTEGER NOT NULL DEFAULT 0');
  // Nome que a pessoa usa NAS DEMANDAS. O campo `dev` da demanda e texto livre
  // ("Gabriel"), o nome da conta e completo ("Gabriel Rodrigues"), e casar por
  // heuristica deixava 7 das 9 contas sem reconhecer nenhuma demanda. Aceita mais
  // de um nome separado por `/` ou `,`: a mesma pessoa aparece grafada de formas
  // diferentes em bases que ninguem padronizou.
  await colunaSeFaltar(db, 'usuario', 'nome_demandas', 'TEXT');
  // Redefinicoes de senha feitas pela propria pessoa. A linha NAO e apagada
  // depois de usada: ela e a trilha que torna o abuso visivel, e sem trilha a
  // liberacao automatica seria invisivel por definicao.
  await db.prepare(`CREATE TABLE IF NOT EXISTS senha_reset (
    token TEXT PRIMARY KEY, usuario_id TEXT NOT NULL, expira_em TEXT NOT NULL,
    criado_em TEXT NOT NULL, ip TEXT, usado_em TEXT)`).run();
  // Data da ultima redefinicao propria, para o proximo login avisar a pessoa.
  await colunaSeFaltar(db, 'usuario', 'reset_em', 'TEXT');
  /* QUEM ASSINA A CONCLUSAO DE UM SPIKE.
     "ao usar essa categoria, na validacao devera exigir 3 aprovacoes (Fernando,
      Paullymax e Guilherme Augusto)."
     Fica na CONTA, e nao numa lista fixa no codigo: quem entra e sai do grupo
     se resolve na tela, e uma pessoa que deixa a empresa nao trava a regra nem a
     faz falhar calada. */
  await colunaSeFaltar(db, 'usuario', 'aprova_spike', 'INTEGER NOT NULL DEFAULT 0');
  /* INTERFACE NOVA (app AXIS) LIGADA POR CONTA. O admin decide quem passa a
     usar o axis.html; quem nao tem a marca segue nas telas de sempre. Vem no
     login e no quem-sou, e e por ela que as telas mandam cada pessoa para a
     interface certa. Padrao 0: no dia do deploy ninguem muda de tela. */
  await colunaSeFaltar(db, 'usuario', 'interface_nova', 'INTEGER NOT NULL DEFAULT 0');
  /* AREA DE PRODUTO. Quem tem a marca faz o que antes era so do Fernando: a
     sprint da demanda, prioritaria, iniciar e fechar a sprint, abrir demanda
     fora do backlog e o selo da planning (`ehDonoDaSprint`).
     A PRIMEIRA CARGA reproduz a lista fixa que existia (Fernando e Mateus
     Viana), e so enquanto ninguem tem a marca: no dia do deploy ninguem perde
     nem ganha poder, e depois disso quem decide e a tela. */
  await colunaSeFaltar(db, 'usuario', 'area_produto', 'INTEGER NOT NULL DEFAULT 0');
  /* USO DA SAIDA DE EMERGENCIA `?antiga=1` (PRD RF-33). E o dado que decide
     quando as telas antigas podem sair: cada linha = uma aba que abriu uma
     pagina antiga pedindo a interface de antes. `usuario_id` vazio = sessao
     pela senha compartilhada, sem pessoa por tras. */
  await db.prepare(`CREATE TABLE IF NOT EXISTS uso_antiga (
    usuario_id TEXT, pagina TEXT NOT NULL, em TEXT NOT NULL)`).run();
  /* AVISOS LIDOS (PRD RF-07). Os avisos do sino sao derivados da base, com uma
     chave estavel (`tipo:id:carimbo`, `avisosDoDev` em axis-acoes.js); aqui fica
     so QUAIS chaves cada conta ja leu — e e isso que faz o lido valer em
     qualquer aparelho. */
  await db.prepare(`CREATE TABLE IF NOT EXISTS aviso_lido (
    usuario_id TEXT NOT NULL, chave TEXT NOT NULL, lido_em TEXT NOT NULL,
    PRIMARY KEY (usuario_id, chave))`).run();
  /* RASCUNHO DA ENTREGA (PRD RF-09 e RF-10). O texto do que foi implementado,
     escrito aos poucos pelo dev, fica AQUI e nao na base de demandas: a base e
     lida inteira por todas as telas e pelo painel publico, e o rascunho e so
     do dono ate ele entregar. Uma linha por conta e demanda. */
  await db.prepare(`CREATE TABLE IF NOT EXISTS entrega_rascunho (
    usuario_id TEXT NOT NULL, melhoria_id TEXT NOT NULL,
    texto TEXT NOT NULL, horas REAL, atualizado_em TEXT NOT NULL,
    PRIMARY KEY (usuario_id, melhoria_id))`).run();
  try {
    await db.prepare(`UPDATE usuario SET area_produto = 1
                       WHERE login IN ('fernando', 'mateus.viana')
                         AND NOT EXISTS (SELECT 1 FROM usuario WHERE area_produto = 1)`).run();
  } catch (_) {}
  /* KANBAN SEM TRAVAS E MARCA DO COMITE (PRD RF-22 e RF-23, 16/11/2026): as
     duas listas fixas do codigo viram marcas da conta. A PRIMEIRA CARGA
     reproduz exatamente as listas de antes, e so enquanto ninguem tem a marca:
       kanban_livre  quem a lista SALES_OPS_LIVRES liberava — o PRIMEIRO NOME
                     (do nome, ou do login) sem acento: josias, rikelme;
       marca_comite  o login da lista COMITE_LOGINS: guilherme.augusto.
     Depois disso, quem decide e a tela (Usuarios / Configuracoes > Pessoas). */
  await colunaSeFaltar(db, 'usuario', 'kanban_livre', 'INTEGER NOT NULL DEFAULT 0');
  await colunaSeFaltar(db, 'usuario', 'marca_comite', 'INTEGER NOT NULL DEFAULT 0');
  /* MARCA QA (EP-035): quem testa. Cumulativa com qualquer papel (dev + QA,
     Dados/BI + QA) ou isolada (conta de consulta com a marca). Padrao 0. */
  await colunaSeFaltar(db, 'usuario', 'qa', 'INTEGER NOT NULL DEFAULT 0');
  // O id da pessoa no cadastro da V2: o aviso de teste vai direto a ela (AX-2652).
  await colunaSeFaltar(db, 'usuario', 'v2_id', 'TEXT');
  try {
    const jaK = await db.prepare('SELECT 1 AS x FROM usuario WHERE kanban_livre = 1 LIMIT 1').first();
    if (!jaK) {
      const todos = (await db.prepare('SELECT id, nome, login FROM usuario').all()).results || [];
      const primeiro = v => String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().trim().split(/[\s.]+/)[0] || '';
      for (const u of todos) {
        if (['josias', 'rikelme'].includes(primeiro(u.nome || u.login))) {
          await db.prepare('UPDATE usuario SET kanban_livre = 1 WHERE id = ?').bind(u.id).run();
        }
      }
    }
    await db.prepare(`UPDATE usuario SET marca_comite = 1 WHERE login = 'guilherme.augusto'
                       AND NOT EXISTS (SELECT 1 FROM usuario WHERE marca_comite = 1)`).run();
  } catch (_) {}
  // E-mail unico, mas so entre quem tem e-mail (contas antigas ficam com NULL).
  try { await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS ix_usuario_email ON usuario(email) WHERE email IS NOT NULL').run(); } catch (_) {}
}

function hexDe(buf) {
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function derivaSenha(senha, saltHex) {
  const enc = new TextEncoder();
  const salt = Uint8Array.from(saltHex.match(/.{2}/g).map(h => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', enc.encode(senha), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITER, hash: 'SHA-256' }, key, 256);
  return hexDe(bits);
}
// Comparacao em tempo constante: comparar hash com === vaza informacao pelo tempo
// de retorno. O custo e irrelevante e remove a duvida.
function igualSeguro(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}

// Resolve quem esta chamando. Devolve { papel, usuario } ou null.
//
// Aceita DOIS caminhos de proposito, durante a transicao:
//   1. token de sessao (contas novas)
//   2. senha compartilhada (admin/dev/leitura) — para nao trancar ninguem fora
//      enquanto as contas nao existem. Sai depois que todos entrarem uma vez.
/** O token veio e o banco confirma que ele nao vale mais (sumiu, venceu ou a
 *  conta foi desativada). Qualquer falha de leitura responde `false`. */
async function sessaoVencida(env, body) {
  const db = env && env.POKER_DB;
  if (!db || !body || !body.token) return false;
  try {
    const r = await db.prepare(
      `SELECT s.expira_em, u.ativo FROM sessao s LEFT JOIN usuario u ON u.id = s.usuario_id WHERE s.token = ?`)
      .bind(String(body.token)).first();
    if (!r) return true;
    return !r.ativo || !(new Date(r.expira_em) > new Date());
  } catch (_) { return false; }
}

async function identifica(env, body) {
  const db = env.POKER_DB;
  if (db && body.token) {
    try {
      await contasMigrar(db);
      const r = await db.prepare(
        // `u.*`, e nao a lista de colunas: uma coluna nova (interface_nova) que a
        // migracao ainda nao criou viraria erro de SQL e derrubaria TODA sessao
        // no primeiro acesso depois do deploy.
        `SELECT s.expira_em, u.*
           FROM sessao s JOIN usuario u ON u.id = s.usuario_id
          WHERE s.token = ?`).bind(String(body.token)).first();
      if (r && r.ativo && new Date(r.expira_em) > new Date()) {
        // "Ultimo acesso" era gravado SO no login. A sessao vale 12h e a aba fica
        // aberta o dia inteiro: quem entrou de manha e trabalhou ate a noite
        // aparecia com o horario da manha, e quem deixou a aba aberta de ontem
        // aparecia como se nao tivesse voltado. A coluna media login, e nao uso.
        //
        // Agora qualquer chamada autenticada atualiza — no maximo uma vez a cada
        // 10 minutos, senao seria uma gravacao no banco por requisicao, incluindo
        // o polling de cada tela aberta.
        const agoraMs = Date.now();
        const antesMs = r.ultimo_acesso ? Date.parse(r.ultimo_acesso) : 0;
        if (!antesMs || agoraMs - antesMs > 10 * 60 * 1000) {
          try {
            await db.prepare('UPDATE usuario SET ultimo_acesso = ? WHERE id = ?')
              .bind(new Date(agoraMs).toISOString(), r.id).run();
          } catch (_) {}
        }
        return { papel: r.papel, usuario: { id: r.id, login: r.login, nome: r.nome,
                                           email: r.email || '',
                                           nome_demandas: r.nome_demandas || '',
                                           interface_nova: !!r.interface_nova,
                                           area_produto: !!r.area_produto,
                                           kanban_livre: !!r.kanban_livre,
                                           marca_comite: !!r.marca_comite,
                                           qa: !!r.qa } };
      }
    } catch (_) {}
  }
  // legado: senha compartilhada
  const s = body.senha;
  if (s && env.ADMIN_SENHA && s === env.ADMIN_SENHA) return { papel: 'admin', usuario: null };
  if (s && env.DEV_SENHA && s === env.DEV_SENHA) return { papel: 'dev', usuario: null };
  const vS = String(env.VIEW_SENHA || '').trim();
  if (vS && String(s || '').trim() === vS) return { papel: 'consulta', usuario: null };
  const vC = String(env.VIEW_CHAVE || '').trim();
  if (vC && String(body.chave || '').trim() === vC) return { papel: 'consulta', usuario: null };
  return null;
}
function temNivel(ident, minimo) {
  return !!ident && (NIVEL[ident.papel] || 0) >= (NIVEL[minimo] || 99);
}

function toB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = ''; const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}
/* ═══ GRAVAR SEM BASE64 ════════════════════════════════════════════════════
 *
 * MEDIDO NO LOG: "Exceeded CPU Limit" em toda publicacao. A conta esta no
 * plano FREE do Workers — 10 ms de CPU por requisicao, e NAO configuravel (a
 * API recusa `[limits] cpu_ms` com o codigo 100328).
 *
 * A API DE CONTEUDO DO GITHUB EXIGE BASE64, e converter 1,8 MB e CPU pura:
 * `TextEncoder`, 55 blocos de `String.fromCharCode`, a string binaria inteira
 * montada por concatenacao e o `btoa` por cima. Nada disso e I/O — conta tudo
 * contra os 10 ms.
 *
 * A GIT DATA API ACEITA `encoding: "utf-8"`. O texto vai como esta. Sao cinco
 * chamadas em vez de uma, mas chamada e ESPERA DE REDE, que nao conta no teto
 * de CPU. Troca-se trabalho do processador por tempo de rede, e e exatamente
 * essa a moeda que falta aqui.
 *
 * A TRAVA DE CONCORRENCIA CONTINUA. Antes vinha do `sha` do arquivo no PUT;
 * agora vem do commit-pai somado ao `PATCH` da ref SEM `force`: se alguem
 * gravou no meio do caminho, a ref deixou de ser avanco direto e o GitHub
 * recusa. Perder isso faria duas gravacoes simultaneas se sobrescreverem em
 * silencio, que e o defeito que o `conflito` existe para impedir.
 */
/** O arquivo no commit da ponta nao e o que foi lido. */
function baseMudou(shaLido, shaAgora) {
  return !!shaLido && !!shaAgora && String(shaLido) !== String(shaAgora);
}

/* ═══ A GRAVACAO QUE RECEBE SO A ALTERACAO (27/12/2026) ════════════════════
 *
 * MEDIDO em 27/12/2026: a tela levava 2 a 3 s para baixar a base e 12 a 14 s
 * para manda-la de volta (10 MB) a cada campo alterado. O envio era a maior
 * parte do "Salvando…".
 *
 * NENHUMA REGRA MORA AQUI. A tela fazia base fresca + alteracoes = `data`, e
 * mandava `data` para `publish`/`dev-publish`. Agora quem faz essa soma e o
 * servidor, e o corpo resultante entra NA MESMA ROTA, com as mesmas travas, a
 * mesma resposta e a mesma mensagem de commit. `publish` e `dev-publish`
 * seguem aceitando o estado completo, como sempre.
 *
 * `lote` = [{ patch: { id: { campo: valor } }, apaga: { id: [campo] }, raiz: { chave: valor } }].
 * `apaga` existe porque o JSON perde o `undefined`, que no patch da tela apaga
 * o campo. A soma e a do `aplicarLote` do gravacao.js (o Worker nao importa
 * nada); a suite executa as duas lado a lado. */
const ACOES_LOTE = { 'publish-lote': 'publish', 'dev-publish-lote': 'dev-publish' };
const LOTE_MAX = 200;
function loteValido(lote) {
  const obj = x => x == null || (typeof x === 'object' && !Array.isArray(x));
  return Array.isArray(lote) && lote.length > 0 && lote.length <= LOTE_MAX &&
    lote.every(it => it && typeof it === 'object' && obj(it.patch) && obj(it.apaga) && obj(it.raiz) &&
                      obj(it.raizAntes) && obj(it.visto));
}
/* DUAS PESSOAS NA MESMA LISTA DO TOPO (27/12/2026): ausencias, feriados, sprints,
   projetos... vao inteiras, e a segunda gravacao apagava o que a primeira tinha
   incluido. Com `raizAntes` (a lista de que a tela partiu), entra so o que ESTA
   pessoa mudou por cima da lista de agora. No mesmo campo do mesmo item, a ultima
   vale, como sempre. Sem `raizAntes`, a lista substitui, como sempre. Copia de
   `mesclaTopo` do gravacao.js (a suite executa as duas lado a lado). */
function mesclaTopo(antes, nosso, agora) {
  const t = x => JSON.stringify(x === undefined ? null : x);
  const objeto = x => !!x && typeof x === 'object' && !Array.isArray(x);
  if (antes === undefined || agora === undefined || t(antes) === t(agora) || t(antes) === t(nosso)) return nosso;
  const campos = (a, n, g) => {
    const s = Object.assign({}, g);
    Object.keys(n).forEach(k => { if (t(n[k]) !== t(a[k])) s[k] = n[k]; });
    Object.keys(a).forEach(k => { if (!(k in n)) delete s[k]; });
    return s;
  };
  if (objeto(antes) && objeto(nosso) && objeto(agora)) return campos(antes, nosso, agora);
  if (!Array.isArray(antes) || !Array.isArray(nosso) || !Array.isArray(agora)) return nosso;
  const chave = x => (objeto(x) ? String(x.id || x.rotulo || x.data || t(x)) : String(x));
  const mapa = l => { const m = new Map(); l.forEach(x => m.set(chave(x), x)); return m.size === l.length ? m : null; };
  const A = mapa(antes), N = mapa(nosso), G = mapa(agora);
  if (!A || !N || !G) return nosso;
  const saida = [];
  G.forEach((g, k) => {
    if (!N.has(k)) { if (!A.has(k)) saida.push(g); return; }   // incluido por outro fica; tirado por esta pessoa sai
    const n = N.get(k), a = A.get(k);
    if (a !== undefined && t(a) === t(n)) saida.push(g);
    else saida.push(objeto(a) && objeto(n) && objeto(g) ? campos(a, n, g) : n);
  });
  N.forEach((n, k) => { if (!G.has(k) && (!A.has(k) || t(A.get(k)) !== t(n))) saida.push(n); });
  return saida;
}
/** Base + lote -> { data, orfaos }. Troca a lista de demandas da `base` recebida. */
function aplicaLoteNaBase(base, lote) {
  const onde = new Map();
  const lista = (base.melhorias || []).slice();
  lista.forEach((m, i) => { if (m && m.id != null) { const k = String(m.id); if (!onde.has(k)) onde.set(k, []); onde.get(k).push(i); } });
  const orfaos = [], negadas = [];
  let data = Object.assign({}, base, { melhorias: lista });
  for (const it of lote) {
    const patch = it.patch || {}, apaga = it.apaga || {};
    const ids = [...new Set(Object.keys(patch).concat(Object.keys(apaga)))];
    for (const id of ids) {
      const p = patch[id], fora = Array.isArray(apaga[id]) ? apaga[id] : [];
      if (onde.has(id)) {
        /* NEGADA ENQUANTO A TELA MOSTRAVA OUTRA ETAPA (`visto`): a negativa fica. */
        const cur = data.melhorias[onde.get(id)[0]] || {}, viu = String((it.visto || {})[id] || '');
        if (viu && viu !== 'negada' && String(cur.status_planejamento || '') === 'negada' &&
            p && p.status_planejamento && p.status_planejamento !== 'negada') negadas.push(cur.codigo || id);
        for (const i of onde.get(id)) {
          const novo = Object.assign({}, data.melhorias[i], p);
          fora.forEach(k => { delete novo[k]; });
          data.melhorias[i] = novo;
        }
      } else if (p && p.id === id && typeof p.titulo === 'string' && p.titulo.trim()) {
        onde.set(id, [data.melhorias.length]);
        data.melhorias.push(Object.assign({}, p));
      } else if (!orfaos.includes(id)) orfaos.push(id);
    }
    if (it.raiz) {
      const lst = data.melhorias, topo = {};
      Object.keys(it.raiz).forEach(k => { topo[k] = k === 'melhorias' ? it.raiz[k] : mesclaTopo((it.raizAntes || {})[k], it.raiz[k], data[k]); });
      data = Object.assign({}, data, topo);
      if (data.melhorias !== lst) return { data, orfaos, invalido: true };   // a lista de demandas nao se troca por aqui
    }
  }
  return { data, orfaos, negadas };
}
/** Le a base e transforma o corpo do lote no corpo da rota de sempre.
 *  Devolve a recusa pronta, ou null quando `body` ja pode seguir. */
async function loteParaCorpo(gh, body, headers) {
  if (!loteValido(body.lote)) return json({ error: 'dados invalidos' }, 400, headers);
  const res = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(), { headers: { Accept: 'application/vnd.github.raw' }, guarda: true });
  if (!res.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
  const base = JSON.parse(await res.text());
  if (!base || !Array.isArray(base.melhorias) || !base.melhorias.length) return json({ error: 'Falha ao ler dados' }, 502, headers);
  const feito = aplicaLoteNaBase(base, body.lote);
  if (feito.invalido) return json({ error: 'dados invalidos' }, 400, headers);
  if (feito.orfaos.length) {
    return json({ error: 'demanda_sumiu', ids: feito.orfaos,
                  detail: 'A demanda foi apagada ou mesclada por outra pessoa enquanto a tela estava aberta.' }, 409, headers);
  }
  if (feito.negadas.length) {
    return json({ error: 'negada', codigos: feito.negadas,
                  detail: feito.negadas.join(', ') + ' foi negada pelo PM/PO enquanto a tela estava aberta. A negativa foi mantida; recarregue a tela.' }, 409, headers);
  }
  body.data = feito.data;
  body.base = base.atualizado_em || null;
  body.action = ACOES_LOTE[body.action];
  delete body.lote;
  return null;
}

async function gravaTexto(gh, caminho, texto, mensagem) {
  const erro = (etapa, r, corpo) => ({
    ok: false, etapa,
    detalhe: etapa + ': HTTP ' + (r && r.status) + ' ' + String(corpo || '').slice(0, 200),
  });

  // O ramo padrao do repositorio, e nao 'main' chutado: repo de dados criado
  // antes de 2020 ainda se chama 'master', e o chute falharia so em producao.
  /* O ramo e o blob nao dependem um do outro: vao juntos. A ponta do ramo segue
     lida DEPOIS do envio do blob, que e o demorado — le-la antes alargaria a
     janela em que outra gravacao entra e vira conflito. */
  const [infoRes, blobRes] = await Promise.all([
    gh(''),
    gh('git/blobs', {
      method: 'POST',
      body: JSON.stringify({ content: texto, encoding: 'utf-8' }),
    }),
  ]);
  if (!infoRes.ok) return erro('repo', infoRes, await infoRes.text());
  const ramo = (await infoRes.json()).default_branch || 'main';
  if (!blobRes.ok) return erro('blob', blobRes, await blobRes.text());
  const blobSha = (await blobRes.json()).sha;

  const refRes = await gh('git/ref/heads/' + ramo);
  if (!refRes.ok) return erro('ref', refRes, await refRes.text());
  const commitAtual = (await refRes.json()).object.sha;

  // O commit da ponta e o arquivo nele: duas leituras do mesmo commit, juntas.
  const lido = gh.base && gh.base.get(caminho);
  const [commitRes, agoraRes] = await Promise.all([
    gh('git/commits/' + commitAtual),
    lido && lido.sha ? gh('contents/' + caminho + '?ref=' + commitAtual) : null,
  ]);
  if (!commitRes.ok) return erro('commit-atual', commitRes, await commitRes.text());
  const treeAtual = (await commitRes.json()).tree.sha;

  /* O ARQUIVO ANDOU DESDE A LEITURA? (ver `ghFixo`) O conteudo que a rota
     conferiu e mesclou e o do `sha` lido; se no commit da ponta o arquivo e
     outro, gravar por cima apagaria o que entrou no meio. Vira conflito, o
     mesmo desfecho do "not a fast forward" abaixo. */
  if (agoraRes) {
    if (!agoraRes.ok) return erro('base', agoraRes, await agoraRes.text());
    const agora = await agoraRes.json();
    if (baseMudou(lido.sha, agora && agora.sha)) {
      gh.base.delete(caminho);
      return { ok: false, etapa: 'base', conflito: true,
               detalhe: 'base: o arquivo mudou depois da leitura (' + String(lido.sha).slice(0, 7) + ' -> ' + String(agora && agora.sha).slice(0, 7) + ')' };
    }
  }

  const treeRes = await gh('git/trees', {
    method: 'POST',
    body: JSON.stringify({ base_tree: treeAtual,
                           tree: [{ path: caminho, mode: '100644', type: 'blob', sha: blobSha }] }),
  });
  if (!treeRes.ok) return erro('tree', treeRes, await treeRes.text());
  const treeNova = (await treeRes.json()).sha;

  const novoRes = await gh('git/commits', {
    method: 'POST',
    body: JSON.stringify({ message: mensagem, tree: treeNova, parents: [commitAtual] }),
  });
  if (!novoRes.ok) return erro('commit-novo', novoRes, await novoRes.text());
  const novoSha = (await novoRes.json()).sha;

  // SEM `force`: e esta ausencia que mantem a trava de concorrencia.
  const patchRes = await gh('git/refs/heads/' + ramo, {
    method: 'PATCH',
    body: JSON.stringify({ sha: novoSha }),
  });
  if (!patchRes.ok) {
    const corpoPatch = await patchRes.text();
    /* ═══ "Update is not a fast forward" E CORRIDA, E NAO FALHA ═══════════════
     *
     * O ramo andou ENTRE a leitura do commit atual e este PATCH. Nao e erro do
     * GitHub nem do payload: e outra gravacao que entrou na janela — e a janela
     * ficou grande porque uma gravacao leva 5 a 7 segundos nesta base.
     *
     * A trava funcionou: o `conflito` por `atualizado_em` roda ANTES, e aqui o
     * GitHub recusou sem sobrescrever ninguem. O defeito era o que a pessoa
     * via: `ref-patch: HTTP 422 {"message":"Update is not a fast forward"...}`
     * na faixa vermelha, um texto que nao diz o que fazer e que a tela nao sabe
     * tratar.
     *
     * Marcado como conflito, ele cai no caminho que as telas JA TEM: o Admin
     * refaz a mesclagem sobre a versao nova e tenta de novo, uma vez, sozinho.
     * O mesmo desfecho que uma publicacao simultanea detectada mais cedo. */
    const corrida = patchRes.status === 422 && /not a fast forward/i.test(corpoPatch);
    const e = erro('ref-patch', patchRes, corpoPatch);
    if (gh.base) gh.base.delete(caminho);   // recusou: a proxima leitura busca o atual
    return corrida ? { ...e, conflito: true } : e;
  }
  if (gh.base) gh.base.set(caminho, { type: 'file', path: caminho, sha: blobSha });   // gravou: o sha novo passa a valer
  return { ok: true };
}

function uid() { return 'm-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
// charset=utf-8 NAO e decorativo: sem ele o cliente escolhe como decodificar, e
// quem assume latin-1 le "JoÃ£o Vitor" e "AxCred - OperaÃ§Ãµes". O JSON.stringify
// aqui produz UTF-8 correto; o problema estava so na declaracao. Reportado por
// quem consumia a API por script.
function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

// ═══════════════════════════════════════════════════════════════════════
// PLANNING POKER (D1: binding POKER_DB)
//
// O voto fica OCULTO no servidor: antes de revelar, o estado devolve apenas
// quem já votou, nunca o valor. Esconder no navegador não seria sigilo.
// ═══════════════════════════════════════════════════════════════════════
const POKER_TTL_H = 2;    // sessão expira em 2h — duração máxima de um planning
// Janela de presenca: sem sinal de vida por este tempo, sai da mesa. O painel
// faz polling a cada 1,5s, entao a margem cobre requisicao perdida ou tela
// bloqueando por instantes, sem deixar fantasma na sala.
const PRESENCA_S  = 30;

/* UMA VEZ POR ISOLATE (19/11/2026). Rodava em TODA requisicao do Poker — e o
   `poker-estado` e o polling de 1,5 s de cada pessoa na mesa: tres CREATE TABLE
   por batida. O indice em `poker_participante (codigo)` tira a varredura da
   tabela inteira (que so cresce) das consultas da mesa. */
let _migrouPoker = false;
async function pokerMigrar(db) {
  if (_migrouPoker) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS poker_sessao (
      codigo TEXT PRIMARY KEY, melhoria_id TEXT, revelado INTEGER NOT NULL DEFAULT 0,
      criado_em TEXT NOT NULL, expira_em TEXT NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS poker_participante (
      id TEXT PRIMARY KEY, codigo TEXT NOT NULL, nome TEXT NOT NULL, visto_em TEXT NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS poker_voto (
      codigo TEXT NOT NULL, melhoria_id TEXT NOT NULL, participante TEXT NOT NULL,
      valor TEXT NOT NULL, votado_em TEXT NOT NULL,
      PRIMARY KEY (codigo, melhoria_id, participante))`),
    db.prepare('CREATE INDEX IF NOT EXISTS poker_participante_codigo ON poker_participante (codigo)'),
  ]);
  _migrouPoker = true;
}

/* A FAXINA DA MESA, UMA VEZ EM CADA ~20 BATIDAS (19/11/2026). Rodava em toda
   batida do polling: dois DELETE, um deles com subconsulta, para cada pessoa a
   cada 1,5 s — foi o que mais leu do D1 no dia em que o limite estourou. O que
   ela apaga e participante parado ha 2 horas (e o voto dele): a mesa ja nao
   mostra quem esta fora da janela de presenca, entao fazer isso a cada ~1 min
   em vez de a cada 1,5 s nao muda nada na tela. */
const POKER_FAXINA_CHANCE = 0.05;

function pokerCodigo() {
  // sem 0/O/1/I para ninguém errar ao digitar
  const alf = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = ''; for (let i = 0; i < 6; i++) c += alf[Math.floor(Math.random() * alf.length)];
  return c;
}

/* ═══ O BARALHO DA MESA ════════════════════════════════════════════════════
 *
 * Oito cartas: 1, 2, 3, 5, 8, 12, 22 e o `?`. O topo saiu (34, 55, 89, 100) —
 * demanda desse tamanho nao se estima, se fatia — e os dois degraus de cima
 * foram renomeados: o 13 virou 12 e o 21 virou 22.
 *
 * O `?` NAO E NUMERO E NAO ENTRA NA MEDIA: `parseFloat` devolve NaN e o filtro
 * de `pokerEstado` o descarta. Ele e a unica carta que diz "nao sei estimar", e
 * e isso que ele tem de continuar dizendo.
 *
 * ESTA LISTA E A UNICA PORTEIRA DO VOTO (`poker-votar` recusa o que nao esta
 * aqui) e e ela que a tela recebe para desenhar o baralho. Uma segunda copia na
 * tela voltaria a divergir: o `cartas` que vai no estado e esta constante.      */
const POKER_CARTAS = ['1','2','3','5','8','12','22','?'];

/* O QUE O BARALHO ANTIGO VIROU, so para LER o passado.
 *
 * A referencia ("costuma levar N dias") e construida das demandas ja concluidas,
 * e elas foram pontuadas com o baralho velho. Sem esta traducao, as duas cartas
 * de cima abririam a reuniao sem referencia nenhuma — nao porque falta historico,
 * mas porque o historico esta guardado com o nome antigo do mesmo degrau.
 *
 * NAO SE REESCREVE NADA NA BASE: a demanda continua valendo os 13 pontos que o
 * time votou na epoca, e o que muda e so a gaveta em que ela e lida. 34 e acima
 * nao tem para onde ir — a carta deixou de existir — e ficam de fora.           */
const POKER_CARTA_ANTIGA = { '13': '12', '21': '22' };

// Quantos dias UTEIS existem entre duas datas, contando as duas pontas. Feriado
// cadastrado nao conta. Datas em texto ISO e aritmetica em UTC: `new Date(iso)` no
// fuso local puxa o dia para tras em -03 e uma entrega no mesmo dia viraria zero.
/** AS DATAS DOS FERIADOS, venha a colecao como for.
 *
 *  A colecao tem duas formas vivas: o Gantt gravava string crua e o Admin
 *  normaliza para `{ data }` e republica assim. `new Set(data.feriados)` so casa
 *  com a primeira — entao no dia em que um feriado fosse cadastrado, o Worker
 *  pararia de enxerga-lo sem erro nenhum, e `diasUteis` contaria Natal como dia
 *  util. Aceitar as duas custa uma linha e fecha a divergencia. */
function feriadosISO(data) {
  return ((data && data.feriados) || [])
    .map(f => (f && typeof f === 'object' ? f.data : f))
    .filter(Boolean);
}

function diasUteis(de, ate, feriados) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(de || '')) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(String(ate || ''))) return null;
  if (ate < de) return null;
  let n = 0;
  let t = Date.parse(de + 'T00:00:00Z');
  const fim = Date.parse(ate + 'T00:00:00Z');
  // Trava de sanidade: data digitada errada (2206 no lugar de 2026) nao pode
  // virar um laco de 60 mil voltas a cada leitura da fila.
  if (!isFinite(t) || !isFinite(fim) || fim - t > 400 * 86400000) return null;
  while (t <= fim) {
    const dia = new Date(t);
    const iso = dia.toISOString().slice(0, 10);
    const s = dia.getUTCDay();
    if (s !== 0 && s !== 6 && !feriados.has(iso)) n++;
    t += 86400000;
  }
  return n;
}

// REFERENCIA DA CARTA: quanto cada carta custou de PRAZO no historico.
//
// Prazo, e nao horas, porque foi o que os dados sustentaram: pontos x dias uteis
// deu correlacao 0,89 em 109 entregas, contra 0,48 de pontos x horas — e metade
// das horas registradas e "1" ou "2", numero redondo digitado no fim. A escada dos
// dias ainda se repete entre devs diferentes, o que a torna referencia e nao media
// curiosa.
//
// Roda na mesma leitura que ja monta a fila: nenhuma chamada nova, e o numero se
// refaz sozinho a cada rodada. Nao existe tabela para alguem manter.
/* ─── RANKING DE ENTREGAS DA SEMANA ──────────────────────────────────────

   Serve a uma conversa de Planning: quem entregou o que na semana que passou e
   na que esta correndo. Aparece na sala porque e la que o time inteiro esta
   junto — num relatorio enviado depois, ninguem pergunta nada a ninguem.

   A DATA DA ENTREGA E A DO DEV, e nao a da conclusao da esteira: `entregue_em`
   primeiro, `concluido_em` como reserva. E a mesma regra do atraso (ver
   prazo.js) — o momento em que o dev tirou a demanda da mao dele. Contar pela
   conclusao jogaria para a semana seguinte tudo que ficou parado em validacao,
   e o dev responderia por uma espera que nao e dele.

   FUSO DE SAO PAULO, EXPLICITO. `entregue_em` e gravado com `toISOString()`, que
   e UTC: uma entrega numa sexta as 21h vira sabado em UTC e cairia na semana
   seguinte. Numa tela de cobranca isso e um erro que a pessoa nao tem como
   contestar — ela entregou na sexta. O Brasil nao tem mais horario de verao
   desde 2019, entao -3h fixo esta certo.

   PONTOS JUNTO DA CONTAGEM. Contar demandas sozinho pune quem pegou a grande:
   tres ajustes de meia hora viram "3" e uma entrega de 13 pontos vira "1". Os
   dois numeros saem lado a lado para a conversa comecar inteira.               */
const FUSO_BR_MS = 3 * 3600 * 1000;

// A data local (Sao Paulo) de um carimbo qualquer: aceita "2026-08-19" e
// "2026-08-19T02:00:00Z", e devolve sempre "AAAA-MM-DD".
function diaLocalBR(carimbo) {
  const t = String(carimbo || '').trim();
  if (!t) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;    // data pura ja e local
  const d = new Date(t);
  if (isNaN(d.getTime())) return '';
  return new Date(d.getTime() - FUSO_BR_MS).toISOString().slice(0, 10);
}

// A segunda-feira da semana de uma data. Segunda a domingo, que e como o time
// fala de semana — "o que voce entregou nesta semana" comeca na segunda.
function segundaDaSemana(diaISO) {
  const [a, b, c] = String(diaISO).split('-').map(Number);
  const d = new Date(Date.UTC(a, b - 1, c));
  const dow = d.getUTCDay();                       // 0 = domingo
  d.setUTCDate(d.getUTCDate() - (dow === 0 ? 6 : dow - 1));
  return d.toISOString().slice(0, 10);
}

function somaDias(diaISO, n) {
  const [a, b, c] = String(diaISO).split('-').map(Number);
  const d = new Date(Date.UTC(a, b - 1, c));
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* O NOME QUE VAI NA DEMANDA.

   A conta tem o nome civil ("Joao Vitor Batista de Siqueira") e a base tem o
   nome pelo qual o time chama a pessoa ("Joao Siqueira"). A leitura ja
   conciliava os dois — `nome_demandas` existe para isso e `meuDono` aceita
   varios —, mas a ESCRITA carimbava o nome da conta: toda demanda aberta pelo
   painel nascia com um nome que nenhuma outra tela usava, e a pessoa aparecia
   duas vezes em relatorio, em grafico e no ranking do Planning.

   O primeiro nome declarado e o canonico: `nome_demandas` aceita varios porque a
   base tem grafias antigas para conciliar na leitura, mas escrever exige
   escolher um. Sem declaracao nenhuma, o nome da conta segue valendo — que e o
   que sempre valeu.                                                            */
function nomeNaDemanda(ident) {
  const u = (ident && ident.usuario) || {};
  const declarado = String(u.nome_demandas || '').split(/[\/,;]/)
    .map(x => x.trim()).filter(Boolean)[0];
  return declarado || String(u.nome || '').trim();
}

/* O NOME E O CONTRATO: AX-218.PNG e o requisito da AX-218.
 *
 * MESMA REGRA DO `ehRequisito` em `poker.html`, duplicada aqui de proposito — o
 * worker nao importa nada da tela — e conferida pelas invariantes, que rodam as
 * duas lado a lado contra os mesmos casos. Ela e o que decide quem pode ver a
 * imagem sem credencial, entao divergir aqui seria abrir ou fechar a porta sem
 * ninguem perceber.
 *
 * Aceita AX-### solto porque o anexo pode ter sido subido antes de a demanda
 * receber o codigo; e recusa anexo sem chave, que e o antigo guardado em base64
 * dentro do proprio JSON e nao tem o que buscar no R2.                        */
/* A COPIA DA REGRA DO REQUISITO. A tela tem a outra (`ehRequisito`, em
 * poker.html) e ha invariante rodando as duas lado a lado, caso a caso.
 *
 * O PDF ENTROU com as imagens: a lista e a mesma do `INLINE` do
 * `anexo-tipos.js` — "formatos que o navegador desenha sem executar script".
 * SVG continua fora la, e por isso fica fora aqui. */
function pokerEhRequisito(a, m) {
  if (!a || !a.chave) return false;
  const nome = String(a.nome || '');
  if (!/\.(png|jpe?g|webp|gif|pdf)$/i.test(nome)) return false;
  const cod = String((m || {}).codigo || '').trim().toUpperCase();
  const doNome = (nome.match(/^\s*(AX-\d+)/i) || [])[1];
  if (!doNome) return false;
  return !cod || doNome.toUpperCase() === cod;
}

function pokerRanking(data, agora) {
  const hoje = diaLocalBR(agora.toISOString());
  const iniAtual = segundaDaSemana(hoje);
  const fimAtual = somaDias(iniAtual, 6);
  const iniAnterior = somaDias(iniAtual, -7);
  const fimAnterior = somaDias(iniAtual, -1);
  // O corte do elenco: oito semanas. Quem nao entregou nada nesse periodo e nao
  // tem demanda na mao nao e ausencia da semana — e conta parada, e uma fila de
  // zeros permanentes so faz a lista deixar de ser lida.
  const corteElenco = somaDias(iniAtual, -56);

  const dev = new Map();
  const pega = (nome) => {
    if (!dev.has(nome)) dev.set(nome, {
      nome,
      atual: { entregas: 0, pontos: 0 },
      anterior: { entregas: 0, pontos: 0 },
      emMaos: 0,
    });
    return dev.get(nome);
  };

  for (const m of (data.melhorias || [])) {
    if (!m || m.oculto || m.mesclado_em) continue;
    // O campo aceita "Fulano / Beltrano" desde sempre, e as duas pessoas contam.
    const nomes = String(m.dev || '').split('/').map(x => x.trim()).filter(Boolean);
    if (!nomes.length) continue;

    const etapa = String(m.status_planejamento || '');
    const emMaos = etapa === 'planejado' || etapa === 'em_andamento';
    const dia = diaLocalBR(m.entregue_em || m.concluido_em || '');
    const contaEntrega = !!dia && (etapa === 'validacao' || etapa === 'release' || etapa === 'concluido');
    const pts = Number(m.poker_pontos);
    const pontos = Number.isFinite(pts) ? pts : 0;

    if (!emMaos && !(contaEntrega && dia >= corteElenco)) continue;

    for (const nome of nomes) {
      const d = pega(nome);
      if (emMaos) d.emMaos += 1;
      if (!contaEntrega) continue;
      if (dia >= iniAtual && dia <= fimAtual) {
        d.atual.entregas += 1; d.atual.pontos += pontos;
      } else if (dia >= iniAnterior && dia <= fimAnterior) {
        d.anterior.entregas += 1; d.anterior.pontos += pontos;
      }
    }
  }

  /* A ORDEM E DECRESCENTE, e o desempate e por pontos. Quem esta no fim da lista
     e o assunto da conversa — e por isso a lista vai INTEIRA, com os zeros. Uma
     lista cortada no top 5 esconde exatamente quem se quer perguntar. */
  const devs = [...dev.values()].sort((x, y) =>
    y.atual.entregas - x.atual.entregas ||
    y.atual.pontos - x.atual.pontos ||
    y.anterior.entregas - x.anterior.entregas ||
    x.nome.localeCompare(y.nome));

  /* A SEMANA CORRENTE ESTA PELA METADE, E A TELA TEM DE DIZER ISSO.
     Numa quarta-feira a semana atual teve 3 dias e a anterior teve 5. Sem o
     aviso, todo mundo aparece "caindo" toda segunda e terca, e a pergunta que
     nasce disso ("por que voce entregou menos?") tem resposta obvia e culpa
     ninguem — o que gasta a reuniao e a confianca na propria tela. */
  const fer = new Set(feriadosISO(data));
  const uteis = (de, ate) => {
    let n = 0, d = de;
    for (let g = 0; g < 15 && d <= ate; g++) {
      const [a, b, c] = d.split('-').map(Number);
      const dow = new Date(Date.UTC(a, b - 1, c)).getUTCDay();
      if (dow !== 0 && dow !== 6 && !fer.has(d)) n++;
      d = somaDias(d, 1);
    }
    return n;
  };

  return {
    semanas: {
      atual: { de: iniAtual, ate: fimAtual,
               uteisCorridos: uteis(iniAtual, hoje < fimAtual ? hoje : fimAtual),
               uteisTotal: uteis(iniAtual, fimAtual) },
      anterior: { de: iniAnterior, ate: fimAnterior,
                  uteisCorridos: uteis(iniAnterior, fimAnterior),
                  uteisTotal: uteis(iniAnterior, fimAnterior) },
    },
    devs,
  };
}

function pokerReferencia(data) {
  const feriados = new Set(feriadosISO(data));
  const porCarta = new Map();
  for (const m of (data.melhorias || [])) {
    if (!m || m.oculto || m.mesclado_em) continue;
    if (String(m.status_planejamento || '') !== 'concluido') continue;
    const pts = m.poker_pontos;
    if (pts === null || pts === undefined || pts === '') continue;
    // O valor gravado e o que o time votou; a gaveta em que ele e lido e a carta
    // de hoje. Ver `POKER_CARTA_ANTIGA`.
    const carta = POKER_CARTA_ANTIGA[String(pts)] || String(pts);
    if (!POKER_CARTAS.includes(carta)) continue;
    const dias = diasUteis(m.inicio, m.entrega || m.concluido_em, feriados);
    if (dias === null) continue;
    if (!porCarta.has(carta)) porCarta.set(carta, { dias: [], horas: [] });
    const alvo = porCarta.get(carta);
    alvo.dias.push(dias);
    const h = Number(m.horas_realizadas);
    if (isFinite(h) && h > 0) alvo.horas.push(h);
  }
  // MEDIANA, e nao media: uma demanda parada duas semanas por dependencia externa
  // nao pode arrastar a referencia da carta inteira.
  const mediana = v => {
    if (!v.length) return null;
    const o = v.slice().sort((a, b) => a - b);
    const i = Math.floor(o.length / 2);
    return o.length % 2 ? o[i] : Math.round(((o[i - 1] + o[i]) / 2) * 10) / 10;
  };
  // `n` e `nHoras` sao contagens DIFERENTES de proposito: toda concluida com data
  // entra na de dias, e so as que tiveram hora preenchida entram na de horas. Uma
  // contagem so faria a carta parecer mais firme do que e no numero que a tela
  // esta mostrando.
  const linhas = [];
  for (const [carta, v] of porCarta) {
    linhas.push({ carta, n: v.dias.length, dias: mediana(v.dias),
                  nHoras: v.horas.length, horas: mediana(v.horas) });
  }
  linhas.sort((a, b) => Number(a.carta) - Number(b.carta));
  return { linhas, total: linhas.reduce((s, l) => s + l.n, 0) };
}

async function pokerEstado(db, codigo) {
  const ses = await db.prepare('SELECT * FROM poker_sessao WHERE codigo = ?').bind(codigo).first();
  if (!ses) return null;
  if (new Date(ses.expira_em) < new Date()) return { expirada: true };

  const corte = new Date(Date.now() - PRESENCA_S * 1000).toISOString();
  const parts = (await db.prepare(
    // ORDEM POR NOME, nao por `visto_em`. `visto_em` e a hora do ultimo sinal de
    // vida e muda a cada batida do polling de cada pessoa — a mesa embaralhava
    // sozinha a cada segundo e meio, sem nada ter acontecido, e a carta que voce
    // estava olhando pulava de lugar. Nome e estavel e ainda ajuda a achar alguem.
    'SELECT id, nome, visto_em FROM poker_participante WHERE codigo = ? ' +
    'ORDER BY nome COLLATE NOCASE, id').bind(codigo).all()).results || [];
  const votos = (await db.prepare(
    'SELECT participante, valor FROM poker_voto WHERE codigo = ? AND melhoria_id = ?')
    .bind(codigo, ses.melhoria_id || '').all()).results || [];

  const porPart = {};
  votos.forEach(v => { porPart[v.participante] = v.valor; });
  const revelado = !!ses.revelado;

  // numéricos entram na média; '?' conta como abstenção
  const nums = votos.map(v => parseFloat(v.valor)).filter(n => isFinite(n));
  const media = revelado && nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null;

  return {
    codigo, melhoria_id: ses.melhoria_id || '', revelado, cartas: POKER_CARTAS,
    // Mesa dinamica: mostra quem deu sinal de vida na janela de presenca OU quem
    // ja votou nesta rodada. Manter o voto na mesa evita a media contar alguem
    // que a tela nao mostra (celular que travou por alguns segundos, por ex.).
    participantes: parts
      .filter(p => p.visto_em > corte || porPart[p.id] !== undefined)
      .map(p => ({
        id: p.id, nome: p.nome,
        votou: porPart[p.id] !== undefined,
        online: p.visto_em > corte,
        // valor só sai depois de revelar
        valor: revelado ? (porPart[p.id] ?? null) : null,
      })),
    media,
    total_votos: votos.length,
  };
}

/* ═══ AVISO AO DASH DA SPRINT (fila no D1; o n8n consulta) ══════════════════
 *
 * Cada gravacao que poe demanda em PLANEJADO, VALIDACAO DA AREA ou VALIDACAO
 * PM/PO grava os eventos na tabela `dash_saida` do D1, no `waitUntil`, depois
 * da resposta.
 *
 * QUEM BUSCA E O N8N do time de BI. Ele roda dentro da rede da Audax e alcanca
 * este Worker; o contrario nao (o webhook `axis-atualizar` vive em 172.16.30.10,
 * e o navegador bloqueia chamar http interno de uma pagina https). De 10 em 10
 * minutos o n8n chama a acao `dash-movimento` com o cabecalho `X-Roadmap-Token`.
 * A resposta diz se houve movimento desde a ultima consulta, com os eventos, e
 * os marca como lidos (saem da fila). Houve: o n8n roda a atualizacao do dash.
 * Nao houve: nada roda — a atualizacao inteira (login, busca de todas as
 * demandas, foto) so acontece quando tem motivo.
 *
 * LIGADO POR `DASH_FILA=1`, com DASH_TOKEN (secret). Faltando um, a gravacao nao
 * enfileira nada (nenhuma consulta a mais) e `dash-movimento` responde 503.
 * Desligar e apagar DASH_FILA: volta na hora.
 *
 * CUSTO NO PLANO: uma consulta leve a cada 10 minutos (~4.500 requisicoes por
 * mes, leitura pelo indice) e ~1.300 eventos gravados por mes.
 *
 * FILA SEM LEITOR: se o n8n parar de consultar, o que tiver mais de
 * DASH_GUARDA_DIAS dias e apagado na gravacao seguinte. O admin ve a situacao
 * (pendentes, o mais antigo e a ultima consulta) pela acao `dash-saida`.
 *
 * O QUE VAI: codigo, titulo, etapa de/para, sprint, responsavel, projeto, tema,
 * quando e quem. Nada de descricao, anexo ou solicitante. */
const DASH_ETAPAS = ['planejado', 'validacao_area', 'validacao'];
const DASH_LOTE = 500;
const DASH_GUARDA_DIAS = 30;

function dashLigado(env) {
  return !!env && String(env.DASH_FILA || '').trim() === '1' &&
    !!String(env.DASH_TOKEN || '').trim() && !!env.POKER_DB;
}

/** Da fila do historico desta gravacao, so as ENTRADAS nas etapas do dash. */
function dashEventos(fila) {
  const fora = [];
  (fila || []).forEach(x => {
    const e = x && x.entrada;
    if (!x || !x.id || !e || !Array.isArray(e.mudancas)) return;
    const m = e.mudancas.find(c => c && c.campo === 'status_planejamento' && DASH_ETAPAS.indexOf(String(c.para)) >= 0);
    if (!m) return;
    const r = x.resumo || {};
    fora.push({
      evento_id: x.id + '|' + e.em + '|' + m.para,
      demanda_id: x.id,
      codigo: String(r.codigo || ''),
      titulo: String(r.titulo || ''),
      etapa_de: m.de == null ? '' : String(m.de),
      etapa_para: String(m.para),
      sprint: String(r.sprint || ''),
      dev: String(r.dev || ''),
      projeto_id: String(r.projeto_id || ''),
      tema_id: String(r.tema_id || ''),
      em: String(e.em || ''),
      por: String(e.quem || ''),
    });
  });
  return fora;
}

/** O token do n8n confere? Compara os hashes, em tempo que nao depende de onde difere. */
async function dashTokenConfere(env, recebido) {
  const esperado = String((env && env.DASH_TOKEN) || '').trim();
  const veio = String(recebido || '').trim();
  if (!esperado || !veio) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(esperado)),
                                    crypto.subtle.digest('SHA-256', enc.encode(veio))]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let dif = 0;
  for (let i = 0; i < x.length; i++) dif |= x[i] ^ y[i];
  return dif === 0;
}

let _criouDashSaida = false;
async function dashTabela(db) {
  if (_criouDashSaida) return;
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS dash_saida (evento_id TEXT PRIMARY KEY, corpo TEXT NOT NULL, criado_em TEXT NOT NULL)'),
    db.prepare('CREATE INDEX IF NOT EXISTS dash_saida_criado ON dash_saida (criado_em)'),
    db.prepare('CREATE TABLE IF NOT EXISTS dash_meta (chave TEXT PRIMARY KEY, valor TEXT)'),
  ]);
  _criouDashSaida = true;
}

/** Na gravacao: guarda os eventos na fila (o mesmo evento nao duplica) e apaga o vencido. */
async function dashEnfileira(env, eventos) {
  if (!eventos.length) return { enfileirados: 0 };
  const db = env.POKER_DB;
  await dashTabela(db);
  const agora = new Date().toISOString();
  for (let i = 0; i < eventos.length; i += 30) {
    const lote = eventos.slice(i, i + 30);
    await db.prepare('INSERT OR IGNORE INTO dash_saida (evento_id, corpo, criado_em) VALUES ' +
      lote.map(() => '(?, ?, ?)').join(', '))
      .bind(...lote.flatMap(e => [e.evento_id, JSON.stringify(e), agora])).run();
  }
  const limite = new Date(Date.now() - DASH_GUARDA_DIAS * 864e5).toISOString();
  await db.prepare('DELETE FROM dash_saida WHERE criado_em < ?').bind(limite).run();
  return { enfileirados: eventos.length };
}

/** A consulta do n8n: o que esta na fila (ate DASH_LOTE), e marca como lido. */
async function dashConsulta(db) {
  await dashTabela(db);
  const r = await db.prepare('SELECT evento_id, corpo FROM dash_saida ORDER BY criado_em LIMIT ?').bind(DASH_LOTE).all();
  const linhas = (r && r.results) || [];
  const eventos = [];
  linhas.forEach(l => { try { eventos.push(JSON.parse(l.corpo)); } catch (_) { /* ilegivel: sai junto */ } });
  // Apaga SO o que foi lido: o que entrou entre o SELECT e aqui fica para a proxima.
  const ids = linhas.map(l => l.evento_id);
  for (let i = 0; i < ids.length; i += 50) {
    const lote = ids.slice(i, i + 50);
    await db.prepare('DELETE FROM dash_saida WHERE evento_id IN (' + lote.map(() => '?').join(',') + ')').bind(...lote).run();
  }
  const resto = await db.prepare('SELECT COUNT(*) AS n FROM dash_saida').first();
  await db.prepare('INSERT INTO dash_meta (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor')
    .bind('ultima_consulta', JSON.stringify({ em: new Date().toISOString(), lidos: eventos.length })).run();
  return { houve: eventos.length > 0, eventos, restam: Number((resto && resto.n) || 0) };
}

async function dashSituacao(db) {
  await dashTabela(db);
  const r = await db.prepare('SELECT COUNT(*) AS pendentes, MIN(criado_em) AS mais_antigo FROM dash_saida').first();
  const u = await db.prepare('SELECT valor FROM dash_meta WHERE chave = ?').bind('ultima_consulta').first();
  let ultima = null;
  try { ultima = u && u.valor ? JSON.parse(u.valor) : null; } catch (_) { ultima = null; }
  return { pendentes: Number((r && r.pendentes) || 0), mais_antigo: (r && r.mais_antigo) || '', ultima_consulta: ultima };
}

/* ═══ A ESTEIRA DO PRODUCT-GATE, DISPARADA PELO KANBAN (08/12/2026) ═══════
 *
 * "Deveria ter sido automatico ao cair na esteira (product-gate)." A esteira
 * (repositorio product-gate, ADR 0005) so rodava pelo agendamento do GitHub
 * Actions, de 15 em 15 minutos — e o GitHub nao cumpre esse agendamento: de
 * 04/12 a 08/12 foram tres rodadas, nenhuma no dia 08. AX-1772 e AX-1773
 * entraram em Em aprovacao de requisitos e ficaram sem documento.
 *
 * AGORA QUEM AVISA E O KANBAN. A gravacao que poe demanda em Em aprovacao de
 * requisitos, Validacao da area ou Validacao PM/PO manda um
 * `repository_dispatch` do tipo `product-gate` (o workflow ja o aceita), depois
 * da resposta e so se a rota terminou bem — como o aviso ao dash. O agendamento
 * do GitHub continua como reserva.
 *
 * VAI SEMPRE A RODADA INTEIRA (`acao: esteira`), e nao o codigo. O workflow tem
 * `concurrency` sem cancelar a que roda: com varios disparos seguidos, o GitHub
 * guarda so o ultimo pendente. Disparo por codigo perderia os do meio; a rodada
 * inteira pega todos, e cada card e analisado uma vez por entrada na etapa.
 *
 * LIGADO POR `ESTEIRA_DISPARO=1` ([vars]). O token e `ESTEIRA_TOKEN` (secret,
 * com permissao de Contents: write no product-gate) e, sem ele, o `GH_TOKEN`.
 * Falha no disparo nao volta para a tela: a base ja foi gravada, e o
 * agendamento cobre. O repositorio vem de `ESTEIRA_REPO`.
 *
 * E O AGENDAMENTO PASSOU PARA CA (09/12/2026). "Mais uma vez nao gerou para as
 * demandas alocadas la": AX-1788 a AX-1798, AX-2306 e AX-2307 entraram em
 * requisitos as 13h40 UTC e nenhuma rodada veio. De 04/12 a 09/12 o GitHub
 * disparou 6 das ~240 rodadas do cron dele, quase todas de madrugada. A reserva
 * nao reservava. Agora o cron do Worker (`ESTEIRA_CRON`, no wrangler.toml) manda
 * a rodada de 15 em 15 minutos em horario comercial, pelo mesmo dispatch. Nao le
 * a base (o teto de CPU do plano Free): so dispara, e o product-gate decide o que
 * ha para fazer. Com uma rodada rodando, o GitHub guarda uma so pendente.
 * O cron do GitHub continua no workflow, sem atrapalhar. */
// Esteira de QA (EP-035, AX-2656): a Analise QA e o Teste de Release tambem
// avisam; o product-gate da o parecer na Analise QA e, so para fix, no Teste de Release.
const ESTEIRA_ETAPAS = ['levantar_req', 'analise_qa', 'validacao_area', 'validacao', 'teste_release'];
/** O cron do wrangler.toml que dispara a esteira (UTC: 08h as 19h45 de Brasilia). */
const ESTEIRA_CRON = '*/15 11-22 * * MON-FRI';
const ESTEIRA_REPO_PADRAO = 'CapFernando/product-gate';

function esteiraToken(env) {
  return String((env && (env.ESTEIRA_TOKEN || env.GH_TOKEN)) || '').trim();
}

function esteiraLigada(env) {
  return !!env && String(env.ESTEIRA_DISPARO || '').trim() === '1' && !!esteiraToken(env);
}

/** Da fila do historico desta gravacao, os codigos que ENTRARAM nas etapas da esteira. */
function esteiraCodigos(fila) {
  const out = [];
  (fila || []).forEach(x => {
    const e = x && x.entrada;
    if (!x || !e || !Array.isArray(e.mudancas)) return;
    const m = e.mudancas.find(c => c && c.campo === 'status_planejamento' && ESTEIRA_ETAPAS.indexOf(String(c.para)) >= 0);
    if (!m) return;
    const cod = String((x.resumo && x.resumo.codigo) || x.id || '');
    if (cod && out.indexOf(cod) < 0) out.push(cod);
  });
  return out;
}

/** Manda a rodada da esteira. Devolve o status HTTP (204 e o certo). */
async function esteiraDispara(env, codigos, fetchFn) {
  const repo = String((env && env.ESTEIRA_REPO) || ESTEIRA_REPO_PADRAO).trim();
  const r = await (fetchFn || fetch)('https://api.github.com/repos/' + repo + '/dispatches', {
    method: 'POST',
    headers: { Authorization: 'token ' + esteiraToken(env), Accept: 'application/vnd.github+json',
               'Content-Type': 'application/json', 'User-Agent': 'audax-roadmap-worker' },
    body: JSON.stringify({ event_type: 'product-gate',
                           client_payload: { acao: 'esteira', origem: 'kanban', codigos: codigos.slice(0, 50) } }),
  });
  if (r.status !== 204) throw new Error('GitHub respondeu ' + r.status);
  return r.status;
}

/* ═══ AVISOS AO TIME DE PRODUTO PELA MENSAGERIA DA V2 (10/12/2026) ═════════
 *
 * "Toda solicitacao de pausa, toda justificativa poderia chegar mensagem para
 * o time de produto." Quem entrega e o modulo `notification` do com.audax (a
 * mensageria do Augusto): WhatsApp, Teams, e-mail e notificacao interna, todos
 * pelo mesmo `POST /message`. Quem escolhe o canal e a CONTA de envio (`sender`
 * ou `channel_account_id`), e o destino e o publico (`audience`); aqui nada
 * sabe de WhatsApp ou Teams.
 *
 * COMO O WORKER PROVA QUEM E (ADR-042 do com.audax): client `svc-roadmap` no
 * Keycloak, com service account, papel `axcred/message-sender` e um par de
 * chaves EC P-256. O token sai por `client_credentials` com JWT assinado e preso
 * a chave (DPoP), e cada pedido leva uma prova assinada que cobre metodo,
 * caminho, token, query e corpo. Nenhuma senha: a chave privada fica no secret
 * MENSAGERIA_CHAVE e o com.audax so conhece a publica. Sem os secrets, nada sai
 * e a tela de Configuracoes diz o que falta.
 *
 * O QUE VIRA AVISO sai da mesma fila do historico que alimenta o dash e a
 * esteira: so gravacao que terminou bem gera aviso. A justificativa do git nao
 * passa pelo historico, e a rota dela poe o aviso na fila direto.
 *
 * A CONFIGURACAO MORA NO D1, e nao na base: a base e gravada inteira pelo
 * Painel Dev, e quem recebe o aviso nao pode ser trocado por um dev. So admin
 * le e grava (`avisos-config`). Cada tentativa vai para `aviso_envio`, que e o
 * que a tela mostra como "ultimos avisos". */
const AVISO_EVENTOS = {
  pausa_pedida:      'Pedido de pausa',
  justificativa_git: 'Justificativa de entrega sem código no git',
  validacao_pmpo:    'Demanda chegou na Validação PM/PO',
  qa_atribuido:      'Card novo em Análise QA',
};
const AVISO_TIPOS_DESTINO = ['GROUP', 'DIRECT', 'DEPARTMENT', 'PHONE'];
const MENSAGERIA_URL_PADRAO = 'https://axcredv2-api.audaxcapitalsa.com.br/message';
const MENSAGERIA_TOKEN_URL_PADRAO = 'https://accounts.audaxcapitalsa.com.br/realms/audax/protocol/openid-connect/token';
const AXIS_URL = 'https://capfernando.github.io/RoadMap/axis.html';

function avisoConfigPadrao() {
  return { ligado: false, sender: '', channel_account_id: '',
           destino: { type: 'GROUP', group_id: '', ids: [], department: '', phone: '' },
           eventos: { pausa_pedida: true, justificativa_git: true, validacao_pmpo: false, qa_atribuido: true },
           atualizado_em: '', por: '' };
}

/** O que veio da tela, limpo e conferido. Devolve { cfg } ou { erro }. */
function avisoConfigNormaliza(v) {
  const p = avisoConfigPadrao();
  const x = v && typeof v === 'object' ? v : {};
  const d = x.destino && typeof x.destino === 'object' ? x.destino : {};
  const cfg = {
    ligado: x.ligado === true,
    sender: String(x.sender || '').trim().slice(0, 60),
    channel_account_id: String(x.channel_account_id || '').trim().slice(0, 40),
    destino: {
      type: AVISO_TIPOS_DESTINO.includes(String(d.type)) ? String(d.type) : p.destino.type,
      group_id: String(d.group_id || '').trim().slice(0, 255),
      ids: (Array.isArray(d.ids) ? d.ids : String(d.ids || '').split(/[\s,;]+/))
        .map(s => String(s || '').trim()).filter(Boolean).slice(0, 50),
      department: String(d.department || '').trim().slice(0, 255),
      phone: String(d.phone || '').replace(/[^\d+]/g, '').slice(0, 32),
    },
    eventos: {},
  };
  for (const k of Object.keys(AVISO_EVENTOS)) {
    cfg.eventos[k] = x.eventos && typeof x.eventos === 'object' ? x.eventos[k] === true : p.eventos[k];
  }
  if (cfg.channel_account_id && !/^[0-9a-f-]{36}$/i.test(cfg.channel_account_id)) {
    return { erro: 'A conta de envio (channel_account_id) é um UUID, como 0198f0c0-2222-7000-8000-bbbbbbbbbbbb.' };
  }
  if (cfg.ligado) {
    if (!!cfg.sender === !!cfg.channel_account_id) {
      return { erro: 'Informe só um: o apelido do número de WhatsApp (sender) ou a conta de envio (channel_account_id).' };
    }
    const t = cfg.destino.type;
    if (t === 'GROUP' && !cfg.destino.group_id) return { erro: 'Informe o id do grupo que recebe os avisos.' };
    if (t === 'DIRECT' && !cfg.destino.ids.length) return { erro: 'Informe os ids das pessoas (cadastro da v2) que recebem os avisos.' };
    if (t === 'DEPARTMENT' && !cfg.destino.department) return { erro: 'Informe o departamento que recebe os avisos.' };
    if (t === 'PHONE' && cfg.destino.phone.replace(/\D/g, '').length < 10) return { erro: 'Informe o telefone com DDD.' };
  }
  return { cfg };
}

/** O `audience` do POST /message, so com os campos do tipo escolhido. */
function avisoAudiencia(destino) {
  const t = destino.type;
  if (t === 'GROUP') return { type: t, group_id: destino.group_id };
  if (t === 'DIRECT') return { type: t, ids: destino.ids };
  if (t === 'DEPARTMENT') return { type: t, department: destino.department };
  return { type: 'PHONE', phone: destino.phone };
}

/** Os eventos desta requisicao: da fila do historico e do que a rota pos direto. */
function avisosDaFila(fila) {
  const fora = [];
  const visto = new Set();
  const poe = (tipo, id, codigo, quem) => {
    const k = tipo + ':' + id;
    if (!id || visto.has(k)) return;
    visto.add(k);
    fora.push({ tipo, id, codigo: String(codigo || ''), quem: String(quem || '') });
  };
  (fila || []).forEach(x => {
    const e = x && x.entrada;
    if (!x || !x.id || !e || !Array.isArray(e.mudancas)) return;
    const cod = (x.resumo && x.resumo.codigo) || '';
    for (const c of e.mudancas) {
      if (!c) continue;
      if (c.campo === 'pausa_pedido' && String(c.para || '') !== '') poe('pausa_pedida', x.id, cod, e.quem);
      if (c.campo === 'status_planejamento' && String(c.para) === 'validacao') poe('validacao_pmpo', x.id, cod, e.quem);
    }
  });
  ((fila && fila.avisos) || []).forEach(a => a && poe(a.tipo, a.id, a.codigo, a.quem));
  return fora;
}

/** O texto do aviso, montado do card como ficou gravado. */
function avisoTexto(ev, m) {
  const cod = (m && m.codigo) || ev.codigo || '';
  const cab = AVISO_EVENTOS[ev.tipo] + (cod ? ' · ' + cod : '');
  const lin = [cab, String((m && m.titulo) || '').slice(0, 200)];
  if (m && m.dev) lin.push('Dev: ' + m.dev);
  if (ev.tipo === 'pausa_pedida') {
    const p = (m && m.pausa_pedido) || {};
    lin.push('Pedido por: ' + (p.por || ev.quem || '—'));
    lin.push('Motivo: ' + String(p.motivo || (m && m.pausa_motivo) || '—').slice(0, 600));
    lin.push('A pausa só vale depois da aprovação do produto.');
  } else if (ev.tipo === 'justificativa_git') {
    const j = (m && m.git_justificativa) || {};
    lin.push('Por: ' + (j.por || ev.quem || '—'));
    lin.push('Justificativa: ' + String(j.texto || '—').slice(0, 600));
    lin.push('Aprove ou recuse no card.');
  } else if (ev.tipo === 'validacao_pmpo') {
    lin.push('Movida por: ' + (ev.quem || '—'));
  } else if (ev.tipo === 'qa_atribuido') {
    lin.push('Teste com: ' + ((m && m.qa) || ev.quem || '—'));
    lin.push('Etapa: ' + (TRAVA_GIT_NOME[String((m && m.status_planejamento) || '')] || String((m && m.status_planejamento) || '—')));
  } else if (ev.tipo === 'teste') {
    lin.length = 0;
    lin.push('Teste dos avisos do RoadMap/Axis', 'Se esta mensagem chegou, os avisos ao time de produto estão funcionando.', 'Enviado por: ' + (ev.quem || 'admin'));
  }
  if (cod) lin.push(AXIS_URL + '#item/' + encodeURIComponent(cod));
  return lin.filter(Boolean).join('\n');
}

/** Falta algum secret? Devolve os nomes, para a tela dizer o que pedir. */
function mensageriaFaltando(env) {
  const f = [];
  if (!String((env && env.MENSAGERIA_CLIENT_ID) || '').trim()) f.push('MENSAGERIA_CLIENT_ID');
  if (!String((env && env.MENSAGERIA_CHAVE) || '').trim()) f.push('MENSAGERIA_CHAVE');
  return f;
}

// ─── Assinatura (WebCrypto, sem biblioteca) ──────────────────────────────
function b64urlBytes(bytes) {
  let s = '';
  const b = new Uint8Array(bytes);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlTexto(t) { return b64urlBytes(new TextEncoder().encode(t)); }
async function sha256B64url(t) {
  return b64urlBytes(await crypto.subtle.digest('SHA-256', typeof t === 'string' ? new TextEncoder().encode(t) : t));
}

let _mensageriaChave = null;   // { pem, privada, jwk, kid } — por isolate
let _mensageriaToken = null;   // { token, expira (ms) }

async function mensageriaChave(env) {
  const pem = String(env.MENSAGERIA_CHAVE || '').trim();
  if (_mensageriaChave && _mensageriaChave.pem === pem) return _mensageriaChave;
  const corpo = pem.replace(/-----[^-]+-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(corpo), c => c.charCodeAt(0));
  const privada = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const j = await crypto.subtle.exportKey('jwk', privada);
  const jwk = { kty: 'EC', crv: 'P-256', x: j.x, y: j.y };
  // RFC 7638: membros obrigatorios em ordem alfabetica, sem espaco.
  const kid = await sha256B64url('{"crv":"P-256","kty":"EC","x":"' + j.x + '","y":"' + j.y + '"}');
  _mensageriaChave = { pem, privada, jwk, kid };
  return _mensageriaChave;
}

async function jwtEs256(chave, header, claims) {
  const ent = b64urlTexto(JSON.stringify(header)) + '.' + b64urlTexto(JSON.stringify(claims));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, chave.privada, new TextEncoder().encode(ent));
  return ent + '.' + b64urlBytes(sig);   // WebCrypto ja devolve r||s, o formato do JWS
}

/** Prova DPoP de um pedido (RFC 9449 + os hashes de query e corpo da v2). */
async function provaDpop(chave, metodo, url, token, corpo, nonce) {
  const at = url.indexOf('?');
  const claims = { jti: crypto.randomUUID(), htm: metodo, htu: at < 0 ? url : url.slice(0, at),
                   iat: Math.floor(Date.now() / 1000) };
  if (token) {
    claims.ath = await sha256B64url(token);
    claims.query_sha256 = await sha256B64url(at < 0 ? '' : url.slice(at + 1));
    claims.body_sha256 = await sha256B64url(corpo || '');
  }
  if (nonce) claims.nonce = nonce;
  return jwtEs256(chave, { typ: 'dpop+jwt', alg: 'ES256', jwk: chave.jwk }, claims);
}

async function mensageriaToken(env, fetchFn) {
  if (_mensageriaToken && _mensageriaToken.expira - Date.now() > 30000) return _mensageriaToken.token;
  const chave = await mensageriaChave(env);
  const tokenUrl = String(env.MENSAGERIA_TOKEN_URL || MENSAGERIA_TOKEN_URL_PADRAO).trim();
  const cliente = String(env.MENSAGERIA_CLIENT_ID).trim();
  const agora = Math.floor(Date.now() / 1000);
  let nonce = '';
  for (let tent = 0; tent < 2; tent++) {
    const assertion = await jwtEs256(chave, { alg: 'ES256', typ: 'JWT', kid: chave.kid },
      { iss: cliente, sub: cliente, aud: tokenUrl.replace(/\/protocol\/openid-connect\/token$/, ''),
        jti: crypto.randomUUID(), iat: agora, exp: agora + 60 });
    const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: cliente,
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: assertion });
    const r = await (fetchFn || fetch)(tokenUrl, { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', DPoP: await provaDpop(chave, 'POST', tokenUrl, '', '', nonce) },
      body: form.toString() });
    const t = await r.text();
    let j = {}; try { j = JSON.parse(t); } catch (_) {}
    // Keycloak pode pedir um nonce na prova: repete uma vez com ele.
    if (r.status === 400 && j.error === 'use_dpop_nonce' && r.headers.get('DPoP-Nonce') && !nonce) { nonce = r.headers.get('DPoP-Nonce'); continue; }
    if (!r.ok || !j.access_token) throw new Error('token: HTTP ' + r.status + ' ' + String(j.error_description || j.error || t).slice(0, 160));
    _mensageriaToken = { token: j.access_token, expira: Date.now() + (Number(j.expires_in) || 300) * 1000 };
    return j.access_token;
  }
  throw new Error('token: o Keycloak pediu nonce duas vezes');
}

/** Um POST /message. Devolve { ok, status, id, detalhe }. */
async function mensageriaEnvia(env, cfg, texto, chaveIdem, fetchFn) {
  const url = String(env.MENSAGERIA_URL || MENSAGERIA_URL_PADRAO).trim();
  const corpo = JSON.stringify(Object.assign(
    cfg.sender ? { sender: cfg.sender } : { channel_account_id: cfg.channel_account_id },
    { body: texto, audience: avisoAudiencia(cfg.destino) }));
  const chave = await mensageriaChave(env);
  for (let tent = 0; tent < 2; tent++) {
    const token = await mensageriaToken(env, fetchFn);
    const r = await (fetchFn || fetch)(url, { method: 'POST', body: corpo,
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': chaveIdem,
                 Authorization: 'DPoP ' + token, DPoP: await provaDpop(chave, 'POST', url, token, corpo, '') } });
    const t = await r.text();
    if (r.status === 401 && tent === 0) { _mensageriaToken = null; continue; }   // token recusado: pede outro uma vez
    let j = {}; try { j = JSON.parse(t); } catch (_) {}
    const dado = j.data || j;
    return { ok: r.status === 202 || r.status === 200, status: r.status, id: String((dado && dado.id) || ''),
             detalhe: r.ok ? '' : String((j.errors && JSON.stringify(j.errors)) || j.message || t).slice(0, 300) };
  }
  return { ok: false, status: 401, id: '', detalhe: 'token recusado duas vezes' };
}

async function avisoTabelas(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS aviso_config (chave TEXT PRIMARY KEY, corpo TEXT NOT NULL)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS aviso_envio (em TEXT NOT NULL, evento TEXT NOT NULL, codigo TEXT,
      situacao TEXT NOT NULL, status INTEGER, mensagem_id TEXT, detalhe TEXT)`),
  ]);
}
async function avisoConfigLer(db) {
  await avisoTabelas(db);
  const r = await db.prepare("SELECT corpo FROM aviso_config WHERE chave = 'produto'").first();
  if (!r) return avisoConfigPadrao();
  try { return Object.assign(avisoConfigPadrao(), JSON.parse(r.corpo)); } catch (_) { return avisoConfigPadrao(); }
}
async function avisoRegistra(db, ev, codigo, res) {
  try {
    await db.prepare('INSERT INTO aviso_envio (em, evento, codigo, situacao, status, mensagem_id, detalhe) VALUES (?,?,?,?,?,?,?)')
      .bind(new Date().toISOString(), ev, codigo || '', res.situacao, res.status || null, res.id || '', res.detalhe || '').run();
    // So os 500 mais novos: e um quadro de conferencia, nao um arquivo.
    await db.prepare('DELETE FROM aviso_envio WHERE rowid NOT IN (SELECT rowid FROM aviso_envio ORDER BY em DESC LIMIT 500)').run();
  } catch (e) { console.log('aviso-registro: ' + ((e && e.message) || e)); }
}

/** Manda os avisos desta requisicao. Roda depois da resposta (waitUntil). */
async function avisosDispara(env, eventos, fetchFn) {
  const db = env.POKER_DB;
  const cfg = await avisoConfigLer(db);
  const valem = eventos.filter(ev => cfg.ligado && cfg.eventos[ev.tipo]);
  if (!valem.length) return { enviados: 0 };
  const falta = mensageriaFaltando(env);
  if (falta.length) {
    for (const ev of valem) await avisoRegistra(db, ev.tipo, ev.codigo, { situacao: 'nao_enviado', detalhe: 'Falta configurar no Worker: ' + falta.join(', ') });
    return { enviados: 0 };
  }
  // O card como ficou gravado: o texto do aviso sai dele (motivo, quem pediu).
  let base = { melhorias: [] };
  try {
    const r = await ghCliente(env)('contents/' + FILE_PATH + '?raw=' + Date.now(), { headers: { Accept: 'application/vnd.github.raw' } });
    if (r.ok) base = JSON.parse(await r.text());
  } catch (_) {}
  const porId = new Map((base.melhorias || []).map(m => [m && m.id, m]));
  let enviados = 0;
  for (const ev of valem) {
    const m = porId.get(ev.id) || null;
    const marca = ev.tipo === 'pausa_pedida' ? String((m && m.pausa_pedido && m.pausa_pedido.em) || '')
      : ev.tipo === 'justificativa_git' ? String((m && m.git_justificativa && (m.git_justificativa.em + (m.git_justificativa.texto || '').length)) || '')
      : ev.tipo === 'qa_atribuido' ? String((m && m.qa) || ev.quem || '') + ':' + String((m && m.status_planejamento) || '') + ':' + hojeBR()
      : String((m && m.validacao_area_em) || '') + hojeBR();
    /* O AVISO DE TESTE VAI DIRETO AO QA quando a conta dele tem o id da V2;
       sem o id, segue para o destino configurado (o grupo do produto). */
    let cfgEv = cfg;
    if (ev.tipo === 'qa_atribuido') {
      const conta = (await contasQaAtivas(env)).find(c => normaNomeQa(nomeQaDaConta(c)) === normaNomeQa((m && m.qa) || ev.quem));
      if (conta && conta.v2_id) cfgEv = Object.assign({}, cfg, { destino: { type: 'DIRECT', ids: [String(conta.v2_id)], group_id: '', department: '', phone: '' } });
    }
    try {
      const r = await mensageriaEnvia(env, cfgEv, avisoTexto(ev, m), 'roadmap:' + ev.tipo + ':' + ev.id + ':' + marca, fetchFn);
      if (r.ok) enviados++;
      await avisoRegistra(db, ev.tipo, (m && m.codigo) || ev.codigo, { situacao: r.ok ? 'enviado' : 'falhou', status: r.status, id: r.id, detalhe: r.detalhe });
    } catch (e) {
      await avisoRegistra(db, ev.tipo, (m && m.codigo) || ev.codigo, { situacao: 'falhou', detalhe: String((e && e.message) || e).slice(0, 300) });
    }
  }
  return { enviados };
}

export default {
  /* A FILA DO HISTORICO E POR REQUISICAO. As rotas recolhem as entradas novas
     ao gravar (`textoDaBase`); elas so vao para o D1 se a rota terminou bem —
     gravacao recusada ou com conflito nao deixa evento que nao aconteceu. */
  async fetch(request, env, ctx) {
    /* Pedido grande e gravacao (o publish manda a base inteira): a memoria do
       blob guardado sai ANTES de o corpo ser lido — ver `BLOB_MEMO`. */
    if (typeof blobMemoSolta === 'function' && Number(request.headers.get('content-length') || 0) > 65536) blobMemoSolta();
    leDevDoRobo(env);
    const _histFila = [];
    _histFila.espelhoLigado = espelhoLigado(env) && !!(env && env.POKER_DB);
    const resp = await rotear(request, env, _histFila);
    if (_histFila.length && resp && resp.status >= 200 && resp.status < 300) {
      try { await guardaHistorico(env, _histFila); }
      catch (e) { console.log('historico: ' + ((e && e.message) || e)); }
    }
    /* O AVISO AO DASH: so se a rota terminou bem, e depois da resposta. Aqui so
       entra na fila do D1; o n8n do BI consulta pela acao `dash-movimento`. */
    if (_histFila.length && dashLigado(env) && resp && resp.status >= 200 && resp.status < 300) {
      const eventos = dashEventos(_histFila);
      if (eventos.length) {
        const t0 = Date.now();
        const tarefa = dashEnfileira(env, eventos)
          .then(r => console.log(JSON.stringify({ acao: 'dash-fila', ok: true, ms: Date.now() - t0, enfileirados: r.enfileirados })))
          .catch(e => console.log(JSON.stringify({ acao: 'dash-fila', ok: false, ms: Date.now() - t0, eventos: eventos.length, motivo: String((e && e.message) || e) })));
        if (ctx && ctx.waitUntil) ctx.waitUntil(tarefa); else await tarefa;
      }
    }
    /* A ESTEIRA DO PRODUCT-GATE: mesma condicao do aviso ao dash. */
    if (_histFila.length && esteiraLigada(env) && resp && resp.status >= 200 && resp.status < 300) {
      const codigos = esteiraCodigos(_histFila);
      if (codigos.length) {
        const t0 = Date.now();
        const tarefa = esteiraDispara(env, codigos)
          .then(st => console.log(JSON.stringify({ acao: 'esteira-disparo', ok: true, ms: Date.now() - t0, status: st, codigos })))
          .catch(e => console.log(JSON.stringify({ acao: 'esteira-disparo', ok: false, ms: Date.now() - t0, codigos, motivo: String((e && e.message) || e) })));
        if (ctx && ctx.waitUntil) ctx.waitUntil(tarefa); else await tarefa;
      }
    }
    /* OS AVISOS AO TIME DE PRODUTO (mensageria da v2): mesma condicao do
       dash. Pedido de pausa, justificativa do git e chegada na Validacao PM/PO. */
    if ((_histFila.length || (_histFila.avisos && _histFila.avisos.length)) && env.POKER_DB && resp && resp.status >= 200 && resp.status < 300) {
      const evAv = avisosDaFila(_histFila);
      if (evAv.length) {
        const t0 = Date.now();
        const tarefa = avisosDispara(env, evAv)
          .then(r => console.log(JSON.stringify({ acao: 'avisos-produto', ok: true, ms: Date.now() - t0, eventos: evAv.length, enviados: r.enviados })))
          .catch(e => console.log(JSON.stringify({ acao: 'avisos-produto', ok: false, ms: Date.now() - t0, motivo: String((e && e.message) || e) })));
        if (ctx && ctx.waitUntil) ctx.waitUntil(tarefa); else await tarefa;
      }
    }
    /* A GRAVACAO DUPLA: so se a rota terminou bem (como o historico) e depois
       da resposta. Erro aqui nao volta para a tela: a base ja foi gravada. */
    if (_histFila.espelho && resp && resp.status >= 200 && resp.status < 300) {
      const t0 = Date.now();
      const tarefa = espelhoSincroniza(env.POKER_DB, _histFila.espelho)
        .then(r => console.log(JSON.stringify({ acao: 'espelho-gravar', ok: true, ms: Date.now() - t0, gravadas: r.gravadas, apagadas: r.apagadas, meta: r.meta, restam: r.restam })))
        .catch(e => console.log(JSON.stringify({ acao: 'espelho-gravar', ok: false, ms: Date.now() - t0, motivo: String((e && e.message) || e) })));
      if (ctx && ctx.waitUntil) ctx.waitUntil(tarefa); else await tarefa;
    }
    return resp;
  },

  /* DOIS CRONS (wrangler.toml, [triggers] crons), separados por `event.cron`:
     - o da esteira (`ESTEIRA_CRON`) manda a rodada do product-gate;
     - o diario faz a comparacao do espelho, desligada junto com ele: sem
       ESPELHO_D1=1 acorda e volta. */
  async scheduled(event, env, ctx) {
    if (typeof blobMemoSolta === 'function') blobMemoSolta();   // o cron le e grava a base: sem o blob guardado junto (ver `BLOB_MEMO`)
    if (event && event.cron === ESTEIRA_CRON) {
      /* A TRILHA DO GIT (`sincronizaGit`), no mesmo cron: a primeira rodada do
         dia olha 14 dias para tras; as outras, ontem e hoje. */
      if (travaGitLigada(env)) {
        const t1 = Date.now();
        const agoraH = new Date(event.scheduledTime || Date.now());
        const fundo = agoraH.getUTCHours() === 11 && agoraH.getUTCMinutes() < 15;
        const filaG = [];
        filaG.espelhoLigado = espelhoLigado(env) && !!env.POKER_DB;
        const tarefaG = sincronizaGit(env, ghCliente(env), filaG, fundo ? SINC_GIT_DIAS_FUNDO : SINC_GIT_DIAS)
          .then(async (r) => {
            if (r && r.gravou) {
              if (filaG.length) { try { await guardaHistorico(env, filaG); } catch (e) { console.log('historico: ' + ((e && e.message) || e)); } }
              if (filaG.espelho) { try { await espelhoSincroniza(env.POKER_DB, filaG.espelho); } catch (e) { console.log('espelho: ' + ((e && e.message) || e)); } }
            }
            console.log(JSON.stringify({ acao: 'git-sincronizar', ok: true, origem: 'cron', ms: Date.now() - t1, prs: r && r.prs,
                                         incompleto: !!(r && r.incompleto), atualizadas: r && r.atualizadas, concluidas: r && r.concluidas }));
          })
          .catch(e => console.log(JSON.stringify({ acao: 'git-sincronizar', ok: false, origem: 'cron', ms: Date.now() - t1, motivo: String((e && e.message) || e) })));
        if (ctx && ctx.waitUntil) ctx.waitUntil(tarefaG); else await tarefaG;
      }
      if (!esteiraLigada(env)) return;
      const t0 = Date.now();
      const tarefa = esteiraDispara(env, [])
        .then(st => console.log(JSON.stringify({ acao: 'esteira-disparo', ok: true, origem: 'cron', ms: Date.now() - t0, status: st })))
        .catch(e => console.log(JSON.stringify({ acao: 'esteira-disparo', ok: false, origem: 'cron', ms: Date.now() - t0, motivo: String((e && e.message) || e) })));
      if (ctx && ctx.waitUntil) ctx.waitUntil(tarefa); else await tarefa;
      return;
    }
    if (!espelhoLigado(env) || !env.POKER_DB) return;
    const tarefa = espelhoCompara(env, ghCliente(env), 'cron')
      .catch(e => console.log(JSON.stringify({ acao: 'espelho-comparar', ok: false, origem: 'cron', motivo: String((e && e.message) || e) })));
    if (ctx && ctx.waitUntil) ctx.waitUntil(tarefa); else await tarefa;
  },
};

async function rotear(request, env, _histFila) {
    const textoDaBase = (d) => textoDaBaseFila(d, _histFila);
    const headers = corsHeaders();
    /* ═══ NADA SAI DAQUI SEM CABECALHO CORS ════════════════════════════════
     *
     * "Falha ao anexar AX-728.png: Failed to fetch."
     *
     * Nao havia try de ultima instancia em volta deste roteador. Excecao nao
     * tratada vira a pagina de erro da Cloudflare — que NAO tem os cabecalhos
     * CORS. O navegador entao recusa a resposta antes de ler, e o que chega a
     * tela e "Failed to fetch": sem status, sem corpo, sem motivo.
     *
     * Era o teto de tudo o que vinha sendo investigado. Por mais que a tela
     * carregue o motivo adiante, ela nao pode mostrar o que nunca recebeu — e
     * um erro de servidor chegava como se fosse queda de rede.
     *
     * O CORPO NAO FOI REINDENTADO de proposito: sao 3.500 linhas, e um diff
     * inteiro so de espaco esconderia a mudanca que importa, que sao estas
     * duas bordas. */
    try {
    if (request.method === 'OPTIONS') return new Response(null, { headers });
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers });

    let body;
    try { body = await request.json(); } catch (e) { return json({ error: 'JSON invalido' }, 400, headers); }

    /* O TAMANHO DO PEDIDO SAI DO CABECALHO, de graca.
       As rotas de gravacao mediam o corpo com `JSON.stringify(data).length` —
       um `stringify` de 1,7 MB antes de a gravacao comecar, so para saber o
       tamanho de algo que o navegador ja declarou. Com 10 ms de CPU no plano
       Free, esse desperdicio e a diferenca entre publicar e nao publicar.
       `0` quando o cabecalho nao vem (corpo em chunks): quem usa cai no
       calculo antigo em vez de decidir com numero errado. */
    const tamCorpo = Number(request.headers.get('content-length')) || 0;

    /* ═══ O FREIO E POR PESSOA QUANDO HA CONTA, E POR IP QUANDO NAO HA ══════
     *
     * Ele era so por IP, e a empresa inteira sai por um IP so. `dados` permite
     * 40 por minuto e cada tela aberta faz polling a cada 30s: com uma duzia de
     * abas espalhadas pelo time, o teto chega perto sem ninguem fazer nada de
     * errado — e a conta estourada nao e de quem estourou, e de quem salvou
     * naquele minuto. O comentario do limite dizia "~4/min por pessoa cobre uso
     * normal com sobra", e essa conta vale por PESSOA, nao por escritorio.
     *
     * O token de sessao identifica a pessoa sem ida ao banco, e e por isso que
     * ele serve de chave aqui, antes de qualquer autenticacao.
     *
     * E O IP CONTINUA, COM TETO MAIOR. Sem ele, bastaria inventar tokens
     * diferentes a cada requisicao para ter cota nova sempre — token falso nao
     * autentica, mas o freio roda ANTES de autenticar, entao ele daria um balde
     * novo de graca. Os dois juntos: cada pessoa com o seu, e o conjunto com um
     * teto que so uma coleta em massa alcanca. */
    const ip = request.headers.get('CF-Connecting-IP') || 'sem-ip';
    const acaoLim = ACOES_LOTE[body.action] || body.action || 'sugestao';   // o lote divide o freio com a rota dele
    const tk = String(body.token || '');
    const chaveLim = tk ? 'u:' + tk.slice(0, 32) : 'ip:' + ip;
    if (await limiteExcedido(env, chaveLim, acaoLim)) {
      await contaTentativa(env, chaveLim, acaoLim);
      return json({ error: 'muitas_tentativas',
                    detail: 'Muitas requisicoes suas em pouco tempo. Aguarde um minuto.' }, 429, headers);
    }
    // O teto do conjunto. So entra quando a chave fina ja e a da pessoa: sem
    // conta, a chave acima JA e o IP e contar duas vezes cobraria em dobro.
    if (tk && await limiteExcedido(env, 'ip:' + ip, acaoLim, LIMITE_IP_FATOR)) {
      await contaTentativa(env, 'ip:' + ip, acaoLim);
      return json({ error: 'muitas_tentativas',
                    detail: 'Muitas requisicoes vindas desta rede. Aguarde um minuto.' }, 429, headers);
    }

    const REPO_NAME = env.DATA_REPO || REPO_NAME_PADRAO;
    /* CAMINHO VAZIO E O PROPRIO REPOSITORIO, e ele NAO leva barra no fim.
       `gh('')` montava `/repos/dono/repo/` e o GitHub responde 404 a isso —
       foi o que quebrou a gravacao assim que ela passou a perguntar o ramo
       padrao. Todo chamador com caminho continua igual. */
    // Base lida = base gravada: ver `ghFixo`.
    const gh = ghFixo((path, opts = {}) => fetch('https://api.github.com/repos/' + REPO_OWNER + '/' + REPO_NAME + (path ? '/' + path : ''), {
      ...opts,
      headers: { Authorization: 'token ' + env.GH_TOKEN, Accept: 'application/vnd.github.v3+json', 'User-Agent': 'audax-roadmap-worker', ...(opts.headers || {}) },
    }));
    // So as leituras convivem com o blob guardado; o resto o solta antes de trabalhar (ver `BLOB_MEMO`).
    if (body.action !== 'dados' && body.action !== 'versao') blobMemoSolta();
    // Papel de quem chama, resolvido UMA vez por requisicao. Vem do token de
    // sessao (conta por pessoa) ou, durante a transicao, da senha compartilhada.
    let _ident = null, _identFeita = false;
    const papelAtual = async () => {
      if (!_identFeita) { _identFeita = true; _ident = await identifica(env, body); }
      return _ident ? _ident.papel : null;
    };
    // Mantem a assinatura antiga (sincrona) para nao reescrever cada rota: a versao
    // sincrona cobre a senha compartilhada; a assincrona cobre token tambem.
    const senhaOk = (s) => s && env.ADMIN_SENHA && s === env.ADMIN_SENHA;
    const ehAdmin = async () => (await papelAtual()) === 'admin';
    // analista entra aqui porque anexa arquivo e edita demanda: sao acoes de dev e
    // ele esta acima de dev. Sem isto, complementar uma demanda na reuniao com um
    // print seria recusado.
    const ehDev   = async () => ['dev', 'analista', 'admin'].includes(await papelAtual());
    // Definido AQUI, junto de senhaOk, e nao mais adiante: `const` nao existe antes
    // da declaracao, e a rota de anexo (que usa devOk) roda antes do ponto onde
    // isto estava. Chamar dali lancaria ReferenceError em tempo de execucao — o
    // mesmo tipo de erro que fez o painel publico cair no fallback silencioso.
    const devOk = (s) => senhaOk(s) || !!(s && env.DEV_SENHA && s === env.DEV_SENHA);

    // Leitura protegida por senha, com ativacao gradual: enquanto nem VIEW_SENHA
    // nem VIEW_CHAVE existirem, a leitura segue aberta e nada muda para quem usa
    // hoje. Criar um desses secrets liga a trava na hora, sem novo deploy.
    //   • VIEW_SENHA  → senha de leitura (painel publico)
    //   • VIEW_CHAVE  → chave usada no Link de Visualizacao (sem digitar senha)
    // A senha do admin tambem serve, para quem edita nao precisar de duas.
    // Secret criado em branco (Enter sem digitar) chegava como string vazia e
    // desligava a trava silenciosamente — o painel seguia aberto e nada avisava.
    // Aqui o valor e normalizado: espaco em branco conta como ausente.
    const vSenha = String(env.VIEW_SENHA || '').trim();
    const vChave = String(env.VIEW_CHAVE || '').trim();
    const travaAtiva = () => !!(vSenha || vChave);
    // Aceita token de sessao (qualquer papel le) alem da senha compartilhada.
    // A versao async e usada onde da; a sincrona segue para nao reescrever tudo.
    const leituraLiberadaAsync = async (body) => {
      if (!travaAtiva()) return true;
      if (await papelAtual()) return true;
      return leituraLiberada(body);
    };
    const leituraLiberada = (body) => {
      if (!travaAtiva()) return true;
      if (senhaOk(body.senha)) return true;
      if (vSenha && String(body.senha || '').trim() === vSenha) return true;
      if (vChave && String(body.chave || '').trim() === vChave) return true;
      return false;
    };

    // ── PLANNING POKER ──────────────────────────────────────────────
    if (typeof body.action === 'string' && body.action.startsWith('poker-')) {
      const db = env.POKER_DB;
      if (!db) return json({ error: 'Banco POKER_DB nao configurado no Worker' }, 503, headers);
      await pokerMigrar(db);
      const agora = new Date();
      const iso = agora.toISOString();

      // Acao de facilitador: quem conduz a votacao. Aceita conta propria (token)
      // OU a senha compartilhada, exatamente como o Admin e o Gantt. Antes olhava
      // so `senhaOk`, isto e, so a senha compartilhada: quem entrou pela propria
      // conta nao conseguia abrir a sala nem revelar votos. Mesma lacuna que o
      // Gantt e o anexo tiveram, pelo mesmo motivo — a regra estava escrita em
      // cada rota em vez de vir de um lugar so.
      // Conduzir a votacao (abrir sala, revelar, gravar pontos, complementar, negar)
      // e do PM/PO E do Analista de Requisitos. Dev e consulta seguem so votando.
      const facilitadorOk = async () =>
        ['admin', 'analista'].includes(await papelAtual()) || senhaOk(body.senha);
      const recusaFacilitador = () => json({ error: 'senha',
        detail: 'Ação do facilitador: entre com a sua conta de PM/PO ou informe a senha de acesso.' },
        401, headers);

      // Abre (ou reaproveita) a sessao — so o facilitador, com senha
      if (body.action === 'poker-abrir') {
        if (!(await facilitadorOk())) return recusaFacilitador();
        const viva = await db.prepare(
          'SELECT codigo FROM poker_sessao WHERE expira_em > ? ORDER BY criado_em DESC LIMIT 1').bind(iso).first();
        if (viva && !body.nova) {
          /* Reaproveita a sala. ZERAR A RODADA SO QUANDO NAO HA VOTO NA MESA.
           *
           * Zerar aqui existe por um motivo pequeno: abrir a sala e o inicio de
           * uma reuniao, e a media/pontos da reuniao anterior apareciam
           * preenchidos. O preco, porem, era enorme — e foi cobrado.
           *
           * O comentario antigo dizia que "um refresh de pagina nao passa por
           * aqui". Isso valia para quem vota, cujo codigo fica guardado; nao
           * valia para QUEM CONDUZ: o codigo do facilitador nao era guardado em
           * lugar nenhum, entao o F5 dele caia na tela de senha, e entrar de novo
           * apagava a votacao em andamento da sala inteira — pauta fora e todos os
           * votos deletados, com a reuniao acontecendo.
           *
           * A tela agora retoma a sala sem passar por aqui (ver `pk_codigo` em
           * poker.html), e esta trava e a segunda linha: enquanto existir voto na
           * mesa, abrir a sala nao apaga nada. Para comecar do zero de proposito
           * existe o botao "Zerar a sala", que pergunta antes.                  */
          const emVoto = await db.prepare(
            'SELECT COUNT(*) AS n FROM poker_voto WHERE codigo = ?').bind(viva.codigo).first();
          if (!emVoto || !Number(emVoto.n)) {
            await db.prepare("UPDATE poker_sessao SET melhoria_id = '', revelado = 0 WHERE codigo = ?").bind(viva.codigo).run();
          }
          return json({ ok: true, codigo: viva.codigo }, 200, headers);
        }
        const codigo = pokerCodigo();
        const expira = new Date(agora.getTime() + POKER_TTL_H * 3600 * 1000).toISOString();
        await db.prepare('INSERT INTO poker_sessao (codigo, melhoria_id, revelado, criado_em, expira_em) VALUES (?,?,0,?,?)')
          .bind(codigo, body.melhoria_id || '', iso, expira).run();
        return json({ ok: true, codigo }, 200, headers);
      }

      const codigo = String(body.codigo || '').toUpperCase().trim();
      if (!codigo) return json({ error: 'Informe o codigo da sessao' }, 400, headers);

      // Entrar: so o nome. E voto de estimativa, nao dado sensivel.
      if (body.action === 'poker-entrar') {
        const nome = String(body.nome || '').trim().slice(0, 40);
        if (!nome) return json({ error: 'Informe seu nome' }, 400, headers);
        const ses = await db.prepare('SELECT codigo, expira_em FROM poker_sessao WHERE codigo = ?').bind(codigo).first();
        if (!ses) return json({ error: 'Sessao nao encontrada' }, 404, headers);
        if (new Date(ses.expira_em) < agora) return json({ error: 'Sessao expirada' }, 410, headers);
        const existente = await db.prepare('SELECT id FROM poker_participante WHERE codigo = ? AND nome = ?')
          .bind(codigo, nome).first();
        const id = existente ? existente.id : 'p-' + Math.random().toString(36).slice(2, 10);
        if (existente) await db.prepare('UPDATE poker_participante SET visto_em = ? WHERE id = ?').bind(iso, id).run();
        else await db.prepare('INSERT INTO poker_participante (id, codigo, nome, visto_em) VALUES (?,?,?,?)')
          .bind(id, codigo, nome, iso).run();
        return json({ ok: true, participante: id, nome }, 200, headers);
      }

      // Saida explicita (botao Sair ou aba fechando). Remove o participante e o
      // voto dele na rodada: se saiu de proposito, nao deve entrar na media.
      if (body.action === 'poker-sair') {
        const pid = String(body.participante || '');
        if (!pid) return json({ error: 'participante obrigatorio' }, 400, headers);
        const ses = await db.prepare('SELECT melhoria_id FROM poker_sessao WHERE codigo = ?').bind(codigo).first();
        await db.prepare('DELETE FROM poker_voto WHERE codigo = ? AND melhoria_id = ? AND participante = ?')
          .bind(codigo, (ses && ses.melhoria_id) || '', pid).run();
        await db.prepare('DELETE FROM poker_participante WHERE id = ? AND codigo = ?').bind(pid, codigo).run();
        return json({ ok: true }, 200, headers);
      }

      /* ═══ SUMIR DA MESA SEM PERDER O VOTO ═══════════════════════════════════
       *
       * A aba fechando e o F5 disparam o MESMO evento no navegador (`pagehide`),
       * e nao ha como distinguir um do outro. Enquanto a tela mandava `poker-sair`
       * ali, recarregar a pagina no meio da votacao apagava o voto de quem
       * recarregou: a tela voltava, o id guardado nao existia mais na sala, a
       * carta aparecia desmarcada e o voto tinha ido embora do servidor junto.
       * Perda silenciosa — a media da rodada seguia, com um voto a menos.
       *
       * Aqui o participante so e empurrado para FORA DA JANELA DE PRESENCA: ele
       * aparece esmaecido na mesa na mesma batida do polling, como quem caiu, e o
       * voto fica. Se era um F5, a proxima batida devolve o sinal de vida e ele
       * volta a aparecer online — sem nunca ter deixado de contar.
       *
       * Sair de proposito continua sendo `poker-sair`, que apaga o voto: quem
       * clica em Sair esta dizendo que nao quer entrar na media.
       *
       * O aviso pode chegar DEPOIS do primeiro sinal da pagina nova — ele sai com
       * `keepalive`, na corrida de uma aba fechando. Nesse caso a pessoa pisca
       * esmaecida por uma batida do polling (1,5s) e volta online sozinha. Pisca,
       * e so: o voto nao e tocado em nenhuma das duas ordens.                   */
      if (body.action === 'poker-ausente') {
        const pid = String(body.participante || '');
        if (!pid) return json({ error: 'participante obrigatorio' }, 400, headers);
        const fora = new Date(agora.getTime() - (PRESENCA_S + 5) * 1000).toISOString();
        await db.prepare('UPDATE poker_participante SET visto_em = ? WHERE id = ? AND codigo = ?')
          .bind(fora, pid, codigo).run();
        return json({ ok: true }, 200, headers);
      }

      // Fila do planning para quem entra pelo QR, SEM senha de leitura.
      //
      // A alternativa seria embutir a senha de leitura no QR — mas o QR circula em
      // print, mensagem e tela compartilhada, e a senha da acesso a base INTEIRA,
      // para sempre. Aqui quem autoriza e o proprio codigo da sala: escopo minimo
      // (so o que a tela do poker mostra) e prazo curto (a sessao morre em 2h).
      //
      // Devolve apenas id, titulo, dev, tipo, tema e pontuacao. Descricao,
      // discovery, anexos e solicitante NAO saem por aqui.
      if (body.action === 'poker-fila') {
        const ses = await db.prepare('SELECT codigo, expira_em, melhoria_id FROM poker_sessao WHERE codigo = ?')
          .bind(codigo).first();
        if (!ses) return json({ error: 'Sessao nao encontrada' }, 404, headers);
        if (new Date(ses.expira_em) < agora) return json({ error: 'Sessao expirada' }, 410, headers);

        const rawRes = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
                                { headers: { Accept: 'application/vnd.github.raw' } });
        if (!rawRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        let data;
        try { data = JSON.parse(await rawRes.text()); } catch (_) { return json({ error: 'Falha ao ler dados' }, 502, headers); }

        // Leva o que se discute numa planning, nao so o titulo: sem descricao,
        // solicitante e anexos, o facilitador precisava do Admin aberto ao lado — e
        // votar olhando outra tela e como o time perde o contexto.
        //
        // `anexos` vai SEM o base64 (campo `dados`): um anexo inline de 1,5 MB por
        // demanda multiplicaria o tamanho desta resposta, que e pedida a cada
        // atualizacao da fila. Vai a referencia; o conteudo sai pelo anexo-baixar.
        const enxuta = (m) => ({
          id: m.id, titulo: m.titulo || '', dev: m.dev || '', tipo: m.tipo || '',
          tema_id: m.tema_id || '', poker_pontos: m.poker_pontos ?? null,
          poker_media: m.poker_media ?? null, status_planejamento: m.status_planejamento || '',
          // Quando foi votada: a mesa so mostra o que ainda nao foi, ou foi hoje.
          poker_votado_em: m.poker_votado_em || '',
          codigo: m.codigo || '', descricao: m.descricao || '',
          solicitante: m.solicitante || '', entrega: m.entrega || '',
          criado_em: m.criado_em || '', debito_tecnico: !!m.debito_tecnico,
          /* DADOS/BI VIAJA PARA A MESA. Esta projecao e lista FECHADA: marcar a
             demanda no Admin e nao por o campo aqui faria a sala do Planning
             nunca ver a marca — e a sala e metade do motivo pelo qual ela
             existe, porque e la que o time de Dados e acompanhado. */
          dados_bi: !!m.dados_bi,
          // impacto e urgencia seguem a demanda pela esteira, a mesa inclusive
          impacto: m.impacto || '', urgencia: m.urgencia || '',
          /* OS BIs IMPACTADOS NA MESA. Quem estima uma demanda de Dados precisa
             saber quantos paineis ela encosta — e a diferenca entre 3 e 13
             pontos, e e justamente o que a sala discute. */
          bis_impactados: bisDaDemanda(m),
          /* A ESTRELA VEM, e e ela que ordena a fila da Planning.
             Sem este campo a marca do card nao chegava a mesa: a estrela existia
             no Admin, no Gantt e no deck, e a fila do poker a ignorava — quem
             marcava as prioridades da reuniao nao via diferenca nenhuma nela. */
          destaque: !!m.destaque,
          anexos: (m.anexos || []).map(a => ({
            nome: a.nome || 'arquivo', chave: a.chave || '',
            tipo: a.tipo || '', tamanho: a.tamanho || 0,
            // Anexo antigo guardado como base64 dentro do JSON nao tem chave: nao da
            // para baixar por referencia, e dizer isso e melhor que um link morto.
            inline: !a.chave && !!a.dados,
          })),
          // O discovery vai INTEIRO. A primeira versao recortava tres campos que eu
          // supus (objetivo/impacto/beneficiados) e dois nem existem: o formulario
          // do dash grava `beneficiarios`, e `contexto`, `escopo`, `regras_negocio`,
          // `requisitos_funcionais` e `criterios_aceite` sao objetos e listas, nao
          // texto. Recortar de novo repetiria o erro de supor a forma do dado.
          //
          // O teto e no JSON inteiro: um discovery bem preenchido tem ~1,5 KB, e o
          // limite existe para um caso extremo nao inflar uma resposta que e pedida
          // a cada atualizacao da fila.
          discovery: (m.discovery && typeof m.discovery === 'object' &&
                      JSON.stringify(m.discovery).length < 8000) ? m.discovery : null,
        });
        const todas = data.melhorias || [];
        const fila = todas.filter(m => (m.status_planejamento || '') === 'planning' && m.epico !== true).map(enxuta);
        // a demanda em pauta pode ter saido de Planning no meio da reuniao; sem ela
        // o titulo do card em votacao apareceria vazio
        if (ses.melhoria_id && !fila.some(m => m.id === ses.melhoria_id)) {
          const emPauta = todas.find(m => m.id === ses.melhoria_id);
          if (emPauta) fila.push(enxuta(emPauta));
        }
        return json({ ok: true,
                      melhorias: fila,
                      // Vai junto porque este e o unico ponto que ja le o arquivo
                      // inteiro nesta tela: calcular aqui nao custa chamada nenhuma.
                      referencia: pokerReferencia(data),
                      /* OS FERIADOS, e eles NAO SAO detalhe: `sprint.js` precisa
                         deles para calcular quais sprints existem, e sem a lista
                         o rotulo sai errado. MEDIDO em dois anos de calendario:
                         63 dias recebem rotulo diferente sem os feriados. O pior
                         caso e maio de 2026 — o dia 1o e sexta E feriado; sem ele
                         aquela sexta forma uma semana sozinha e desloca a S1
                         inteira, errando o mes todo.
                         Vai o CADASTRO e nao a conta pronta, pelo mesmo motivo do
                         `pipelines` logo abaixo: a regra mora no modulo que a
                         tela carrega, e o Worker nao importa nada. */
                      feriados: feriadosISO(data),
                      /* E as sprints ja fechadas, para a tela nao oferecer uma
                         que o Worker vai recusar com 409. */
                      sprints_fechadas: ((data.sprints) || [])
                        .filter(s => s && String(s.em || '').trim())
                        .map(s => String(s.rotulo || '')).filter(Boolean),
                      // Mesmo motivo da referencia: o arquivo ja esta lido aqui.
                      ranking: pokerRanking(data, agora),
                      /* A FRENTE DE CADA PESSOA, para a sala saber de qual time e
                         a demanda em pauta.
                         VAI O CADASTRO, e nao a frente ja calculada: a regra mora
                         em `pipelines.js`, que a tela carrega, e o Worker nao
                         importa modulo nenhum. Duplicar a regra aqui criaria a
                         segunda copia que esta base passa a vida consertando —
                         mandando o dado cru, a conta continua num lugar so.
                         So o campo `pipeline` de cada perfil: o resto do cadastro
                         nao e da conta de quem esta votando. */
                      devs_perfil: Object.fromEntries(
                        Object.entries(data.devs_perfil || {})
                          .filter(([, p]) => p && typeof p === 'object' && p.pipeline)
                          .map(([nome, p]) => [nome, { pipeline: p.pipeline }])),
                      temas: (data.temas || []).map(t => ({ id: t.id, nome: t.nome })) }, 200, headers);
      }

      if (body.action === 'poker-estado') {
        // O proprio polling serve de sinal de vida: quem para de chamar sai da
        // mesa sozinho. Antes o participante era gravado na entrada e nunca mais
        // saia, entao quem fechava a aba ficava na sala para sempre.
        if (body.participante) {
          await db.prepare('UPDATE poker_participante SET visto_em = ? WHERE id = ? AND codigo = ?')
            .bind(iso, String(body.participante), codigo).run();
        }
        // faxina: registro sem sinal de vida ha muito tempo nao volta mais (de vez em quando: POKER_FAXINA_CHANCE)
        if (Math.random() < POKER_FAXINA_CHANCE) {
          const velho = new Date(agora.getTime() - 2 * 3600 * 1000).toISOString();
          // O voto do participante removido ficava na base e seguia contando: a mesa
          // aparecia vazia e o placar mostrava "5 votos" com media de gente que nao
          // esta mais na sala. Voto sem participante e apagado junto.
          await db.batch([
            db.prepare('DELETE FROM poker_participante WHERE codigo = ? AND visto_em < ?').bind(codigo, velho),
            db.prepare('DELETE FROM poker_voto WHERE codigo = ? AND participante NOT IN (SELECT id FROM poker_participante WHERE codigo = ?)').bind(codigo, codigo),
          ]);
        }

        const est = await pokerEstado(db, codigo);
        if (!est) return json({ error: 'Sessao nao encontrada' }, 404, headers);
        if (est.expirada) return json({ error: 'Sessao expirada' }, 410, headers);
        return json({ ok: true, estado: est }, 200, headers);
      }

      if (body.action === 'poker-votar') {
        const ses = await db.prepare('SELECT melhoria_id, revelado, expira_em FROM poker_sessao WHERE codigo = ?').bind(codigo).first();
        if (!ses) return json({ error: 'Sessao nao encontrada' }, 404, headers);
        if (new Date(ses.expira_em) < agora) return json({ error: 'Sessao expirada' }, 410, headers);
        if (ses.revelado) return json({ error: 'Votacao encerrada nesta rodada' }, 409, headers);
        if (!ses.melhoria_id) return json({ error: 'Nenhuma demanda em votacao' }, 409, headers);
        if (!POKER_CARTAS.includes(String(body.valor))) return json({ error: 'Carta invalida' }, 400, headers);
        // participante precisa existir NESTA sala: sem isto era possivel votar em
        // nome de outra pessoa mandando o id dela.
        const pOk = await db.prepare('SELECT id FROM poker_participante WHERE id = ? AND codigo = ?')
          .bind(String(body.participante || ''), codigo).first();
        if (!pOk) return json({ error: 'Participante nao esta na sala' }, 403, headers);
        const p = await db.prepare('SELECT id FROM poker_participante WHERE id = ? AND codigo = ?')
          .bind(String(body.participante || ''), codigo).first();
        if (!p) return json({ error: 'Participante nao reconhecido' }, 403, headers);
        await db.prepare('INSERT INTO poker_voto (codigo, melhoria_id, participante, valor, votado_em) VALUES (?,?,?,?,?) ON CONFLICT(codigo, melhoria_id, participante) DO UPDATE SET valor = ?, votado_em = ?')
          .bind(codigo, ses.melhoria_id, p.id, String(body.valor), iso, String(body.valor), iso).run();
        return json({ ok: true }, 200, headers);
      }

      /* O REQUISITO PARA QUEM ESTA NA SALA, E SO ELE.
       *
       * O PNG do requisito abria pela rota `anexo-baixar`, que exige credencial de
       * leitura. Quem entra pelo QR da so o nome — e e justamente essa pessoa, a do
       * telefone, que precisa ler o requisito para escolher a carta. O time no
       * desktop via, porque estava logado; o celular votava no escuro.
       *
       * Nao se afrouxou o `anexo-baixar`. Esta rota e estreita de proposito:
       *   - a sala tem de estar viva e o participante tem de estar NELA;
       *   - o anexo tem de ser da demanda QUE ESTA EM PAUTA agora — nao de uma
       *     demanda qualquer que o cliente nomeie;
       *   - e tem de passar na mesma regra de requisito da tela (AX-###.PNG), que
       *     esta duplicada aqui de proposito e conferida pelas invariantes;
       *   - e so sai imagem.
       * Fora disso, quem esta na sala continua sem poder ler anexo nenhum.
       *
       * Nada aqui e novidade para o convidado: `poker-fila` ja lhe entrega titulo,
       * descricao, solicitante, discovery e a CHAVE deste anexo, sem credencial. O
       * que faltava eram os bytes da imagem que ele ja sabia existir.
       *
       * Fica ANTES da porteira do facilitador porque quem vota nao conduz.       */
      if (body.action === 'poker-requisito') {
        if (!env.ANEXOS) return json({ error: 'armazenamento indisponivel' }, 503, headers);
        const ses = await db.prepare('SELECT melhoria_id, expira_em FROM poker_sessao WHERE codigo = ?')
          .bind(codigo).first();
        if (!ses) return json({ error: 'Sessao nao encontrada' }, 404, headers);
        if (new Date(ses.expira_em) < agora) return json({ error: 'Sessao expirada' }, 410, headers);
        if (!ses.melhoria_id) return json({ error: 'Nenhuma demanda em votacao' }, 409, headers);
        const pReq = await db.prepare('SELECT id FROM poker_participante WHERE id = ? AND codigo = ?')
          .bind(String(body.participante || ''), codigo).first();
        if (!pReq) return json({ error: 'Participante nao esta na sala' }, 403, headers);
        const chaveR = String(body.chave || '');
        if (!/^a\/[a-z0-9-]+$/.test(chaveR)) return json({ error: 'chave invalida' }, 400, headers);

        const reqRes = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
                                { headers: { Accept: 'application/vnd.github.raw' } });
        if (!reqRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        let dadosR;
        try { dadosR = JSON.parse(await reqRes.text()); }
        catch (_) { return json({ error: 'Falha ao ler dados' }, 502, headers); }
        const emPautaR = (dadosR.melhorias || []).find(x => x.id === ses.melhoria_id);
        const anexoR = ((emPautaR && emPautaR.anexos) || []).find(x => x && x.chave === chaveR);
        if (!anexoR || !pokerEhRequisito(anexoR, emPautaR)) {
          return json({ error: 'Este anexo nao e o requisito da demanda em pauta' }, 403, headers);
        }

        const objR = await env.ANEXOS.get(chaveR);
        if (!objR) return json({ error: 'anexo nao encontrado' }, 404, headers);
        /* SO O QUE O NAVEGADOR DESENHA SAI POR AQUI, e a lista e EXPLICITA. O
           nome ja foi conferido, mas o tipo gravado e que manda no navegador:
           um `.png` com SVG dentro renderizaria script na origem do Worker, e
           esta rota alcanca gente sem credencial.

           O PDF ENTROU NA LISTA a pedido ("ler tambem o documento em PDF
           quando segue a mesma regra AX-XXX.PDF"), e NAO e afrouxamento: e
           exatamente o `INLINE` do `anexo-tipos.js`, a politica que esta base
           ja aplica — o Admin abre PDF anexado por ela desde sempre, e o
           comentario de la o classifica como formato que "o navegador desenha
           sem executar script". SVG continua fora, pelo mesmo motivo de la.

           LISTA, E NUNCA UM `startsWith('image/')` OU CURINGA: e a largura
           desta porta que decide o que gente sem credencial recebe inline. */
        const tipoR = String((objR.httpMetadata && objR.httpMetadata.contentType) || '').toLowerCase();
        const NA_PAUTA = ['image/png', 'image/jpeg', 'image/gif', 'image/webp',
                          'application/pdf'];
        if (!NA_PAUTA.includes(tipoR)) {
          return json({ error: 'requisito nao e imagem nem PDF' }, 415, headers);
        }
        return new Response(objR.body, {
          status: 200,
          headers: {
            'Content-Type': tipoR,
            'Content-Disposition': 'inline',
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'private, no-store',
            ...headers,
          },
        });
      }

      // Daqui pra baixo e o facilitador. Esta porteira roda ANTES da conferencia de
      // cada rota, entao ela e que decide de verdade: enquanto olhava so
      // `senhaOk`, quem entrou pela propria conta abria a sala (rota anterior a
      // esta linha) e era recusado em TUDO depois — por em pauta, revelar, gravar.
      // Ficava impossivel conduzir a votacao.
      if (!(await facilitadorOk())) return recusaFacilitador();

      if (body.action === 'poker-revelar') {
        // Acao de facilitador: o painel sempre manda a senha, mas o servidor nao
        // conferia. Sem isto, quem tivesse o codigo da sala revelava votos, trocava
        // a pauta ou gravava pontuacao em qualquer demanda do arquivo.
        if (!(await facilitadorOk())) return recusaFacilitador();
        await db.prepare('UPDATE poker_sessao SET revelado = 1 WHERE codigo = ?').bind(codigo).run();
        return json({ ok: true, estado: await pokerEstado(db, codigo) }, 200, headers);
      }

      // Troca a demanda em votacao e zera a rodada
      if (body.action === 'poker-demanda') {
        // Acao de facilitador: o painel sempre manda a senha, mas o servidor nao
        // conferia. Sem isto, quem tivesse o codigo da sala revelava votos, trocava
        // a pauta ou gravava pontuacao em qualquer demanda do arquivo.
        if (!(await facilitadorOk())) return recusaFacilitador();
        const mid = String(body.melhoria_id || '');
        await db.prepare('UPDATE poker_sessao SET melhoria_id = ?, revelado = 0 WHERE codigo = ?').bind(mid, codigo).run();
        await db.prepare('DELETE FROM poker_voto WHERE codigo = ? AND melhoria_id = ?').bind(codigo, mid).run();
        return json({ ok: true, estado: await pokerEstado(db, codigo) }, 200, headers);
      }

      // Zera tudo: sai da pauta, esconde resultado e apaga os votos da sessao.
      if (body.action === 'poker-zerar') {
        if (!(await facilitadorOk())) return recusaFacilitador();
        await db.prepare("UPDATE poker_sessao SET melhoria_id = '', revelado = 0 WHERE codigo = ?").bind(codigo).run();
        await db.prepare('DELETE FROM poker_voto WHERE codigo = ?').bind(codigo).run();
        return json({ ok: true, estado: await pokerEstado(db, codigo) }, 200, headers);
      }

      if (body.action === 'poker-revotar') {
        // Acao de facilitador: o painel sempre manda a senha, mas o servidor nao
        // conferia. Sem isto, quem tivesse o codigo da sala revelava votos, trocava
        // a pauta ou gravava pontuacao em qualquer demanda do arquivo.
        if (!(await facilitadorOk())) return recusaFacilitador();
        const ses = await db.prepare('SELECT melhoria_id FROM poker_sessao WHERE codigo = ?').bind(codigo).first();
        await db.prepare('UPDATE poker_sessao SET revelado = 0 WHERE codigo = ?').bind(codigo).run();
        await db.prepare('DELETE FROM poker_voto WHERE codigo = ? AND melhoria_id = ?')
          .bind(codigo, (ses && ses.melhoria_id) || '').run();
        return json({ ok: true, estado: await pokerEstado(db, codigo) }, 200, headers);
      }

      // Grava so os dois campos na demanda — nao recebe o estado inteiro, entao
      // uma tela desatualizada nao pode sobrescrever o resto da base.
      if (body.action === 'poker-gravar') {
        // Acao de facilitador: o painel sempre manda a senha, mas o servidor nao
        // conferia. Sem isto, quem tivesse o codigo da sala revelava votos, trocava
        // a pauta ou gravava pontuacao em qualquer demanda do arquivo.
        if (!(await facilitadorOk())) return recusaFacilitador();
        const mid = String(body.melhoria_id || '');
        if (!mid) return json({ error: 'melhoria_id obrigatorio' }, 400, headers);
        const getRes = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
        if (!getRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const file = await getRes.json();
        const rawRes = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(), { headers: { Accept: 'application/vnd.github.raw' } });
        if (!rawRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const data = JSON.parse(await rawRes.text());
        const alvo = (data.melhorias || []).find(x => x.id === mid);
        if (!alvo) return json({ error: 'Demanda nao encontrada' }, 404, headers);
        if (alvo.epico === true) return json({ error: 'epico_sem_pontos', detail: 'Epico nao e pontuado: os pontos dele sao a soma das subtasks.' }, 400, headers);
        const media  = body.poker_media  === null || body.poker_media  === '' ? null : Number(body.poker_media);
        const pontos = body.poker_pontos === null || body.poker_pontos === '' ? null : parseInt(body.poker_pontos);
        if (media !== null && !isFinite(media)) return json({ error: 'media invalida' }, 400, headers);
        if (pontos !== null && !isFinite(pontos)) return json({ error: 'pontos invalidos' }, 400, headers);
        // Retrato antes de mexer: a pontuacao alimenta o ranking do dev e o
        // relatorio do comitê, entao trocar um valor gravado nao pode ser invisivel.
        // Era a unica porta de gravacao que ficava fora do historico.
        const antesPoker = JSON.parse(JSON.stringify(alvo));
        alvo.poker_media = media;
        alvo.poker_pontos = pontos;
        /* ═══ A SPRINT, LOGO DEPOIS DA PONTUACAO ═══════════════════════════
         *
         * "Apos a planning, como selecionar qual sprint?" — aqui, no mesmo
         * gesto que fecha os pontos. Pontuar e alocar sao a mesma conversa da
         * reuniao, e obrigar a trocar de tela entre as duas e como a segunda
         * nao acontece.
         *
         * SO PARA O PAPEL `admin`, E ISTO NAO E OPCIONAL. `facilitadorOk`
         * aceita `admin`, `analista` OU A SENHA COMPARTILHADA DA SALA — quem
         * conduz a planning nao e necessariamente quem decide a sprint. Aceitar
         * `sprint_po` de qualquer facilitador entregaria a alocacao a quem tem
         * a senha da sala, desfazendo `travaSprintDoPO` por uma porta lateral.
         *
         * SILENCIO EM VEZ DE RECUSA quando nao e admin: a tela nem mostra o
         * campo para quem nao pode, entao um `sprint_po` chegando aqui de um
         * analista e pedido forjado — e derrubar a gravacao dos PONTOS por
         * causa dele perderia a votacao inteira da sala. Os pontos entram, a
         * sprint nao, e a resposta diz qual foi o caso.
         *
         * A REGRA DO REPASSE e repetida aqui porque o Worker nao importa
         * `sprint.js`. Ha invariante rodando as duas lado a lado.           */
        let sprintAplicada = '';
        let sprintRecusa = '';
        const sprintPedida = String(body.sprint_po || '').trim();
        if (sprintPedida) {
          await papelAtual();
          const ehAdmPoker = ehDonoDaSprint(_ident);   // o dono da sprint, e nao o papel
          const fechadasP = new Set(((data.sprints) || [])
            .filter(s => s && String(s.em || '').trim())
            .map(s => String(s.rotulo || '')).filter(Boolean));
          if (!ehAdmPoker) {
            sprintRecusa = 'Repassar para a sprint e do PM/PO. Os pontos foram gravados.';
          /* O MESMO REGUA DO `sprint.js`, e ele CONFERE o mes e o indice.
             Era `\d{2}` para o mes, que aceita `S9-99-9999` — e esse rotulo
             passava por aqui, entrava na base e derrubava toda tela que monta
             a lista de sprints (`Date.UTC(ano, 98, 0)` e data impossivel, e
             `toISOString` lanca). Achado sabotando o modulo. */
          } else if (!/^S[1-5]-(0[1-9]|1[0-2])-\d{4}$/.test(sprintPedida)) {
            sprintRecusa = 'Sprint invalida. Os pontos foram gravados.';
          } else if (fechadasP.has(sprintPedida)) {
            sprintRecusa = 'A sprint ' + sprintPedida + ' esta fechada. Os pontos foram gravados.';
          } else if (fechadasP.has(String(alvo.sprint_po || ''))) {
            sprintRecusa = 'Esta demanda esta numa sprint fechada e nao sai mais dela. ' +
                           'Os pontos foram gravados.';
          } else if (String(alvo.sprint_po || '') === sprintPedida) {
            sprintRecusa = 'Ja estava nesta sprint. Os pontos foram gravados.';
          } else {
            const hP = Array.isArray(alvo.sprint_po_historico) ? alvo.sprint_po_historico : [];
            const quemP = (_ident && _ident.usuario &&
                           (_ident.usuario.nome_demandas || _ident.usuario.nome ||
                            _ident.usuario.login)) || 'PM/PO';
            alvo.sprint_po = sprintPedida;
            alvo.sprint_po_em = hojeBR();
            alvo.sprint_po_por = String(quemP);
            alvo.sprint_po_historico = hP.concat(
              [{ sprint: sprintPedida, em: hojeBR(), por: String(quemP) }]);
            sprintAplicada = sprintPedida;
          }
        }
        /* ── O SELO DE VALIDACAO ────────────────────────────────────────────
           QUEM FECHOU A PONTUACAO, e quando. E o que permite o card dizer, no
           Kanban e no Gantt, que aquela demanda passou pela planning — e por
           quem.

           POR QUE ISTO NAO SE DEDUZ do que ja existia: `poker_pontos` sozinho
           nao distingue a pontuacao FECHADA numa reuniao da estimada por alguem
           no formulario. As duas gravam o mesmo campo, e a segunda e comum —
           por isso o proprio card ja tinha o aviso "sem pontos do Planning
           Poker". O selo e a outra ponta dessa mesma distincao.

           GRAVA O NOME E O LOGIN. O nome vai no selo, que e nominal; o login e
           o que sobrevive a alguem trocar o nome de exibicao, e e por ele que
           a tela decide de quem e o selo. O `nome_demandas` tem preferencia
           porque e o nome com que a pessoa aparece nas demandas — o selo tem de
           dizer o mesmo nome que o card ja diz.

           APAGA QUANDO A PONTUACAO E APAGADA: gravar `null` nos pontos e
           desfazer a pontuacao, e um selo de "validado" sobre demanda sem
           pontos afirmaria algo que deixou de ser verdade. */
        const _uP = (_ident && _ident.usuario) || null;
        if (pontos === null && media === null) {
          alvo.poker_validado_por = null;
          alvo.poker_validado_login = null;
          alvo.poker_validado_em = null;
          alvo.poker_validado_produto = null;
        } else if (_uP) {
          alvo.poker_validado_por = String(_uP.nome_demandas || _uP.nome || '').trim() || null;
          alvo.poker_validado_login = String(_uP.login || '').trim() || null;
          alvo.poker_validado_em = iso;
          // Se quem fechou era da area de produto NAQUELE DIA: e isso que da o
          // selo (`selo-validacao.js`), e nao uma lista de nomes no codigo.
          alvo.poker_validado_produto = !!_uP.area_produto;
        }
        // QUEM VOTOU O QUE. Antes so a media sobrevivia a reuniao, e a media
        // esconde justamente o que interessa: um 3 e um 34 na mesma demanda dizem
        // que as duas pessoas entenderam coisas diferentes — e quem votou baixo
        // costuma ser quem ja fez algo parecido. Isso decide para quem vai a
        // demanda, e evaporava junto com a sessao.
        //
        // Guarda o NOME (nao o id do participante): o id so existe enquanto a
        // sala existe, e o card e lido meses depois.
        if (env.POKER_DB && body.codigo) {
          try {
            const vs = (await env.POKER_DB.prepare(
              `SELECT p.nome AS nome, v.valor AS valor
                 FROM poker_voto v JOIN poker_participante p ON p.id = v.participante
                WHERE v.codigo = ? AND v.melhoria_id = ?
                ORDER BY p.nome COLLATE NOCASE`)
              .bind(String(body.codigo), mid).all()).results || [];
            if (vs.length) {
              alvo.poker_votos = vs.map(v => ({ nome: v.nome, voto: String(v.valor) }));
              alvo.poker_votado_em = iso;
            }
          } catch (_) { /* votacao sem sala: grava so media e pontos */ }
        }
        registraHistorico(data, { melhorias: [antesPoker] },
                          (_ident && _ident.usuario && _ident.usuario.nome) || 'facilitador',
                          'planning poker');
        await conferirGitDasVencidas(env, data);   // a vencida sem main volta ao dev
        promoveAreaVencida(data);   // 5 dias uteis na area: segue para o PM/PO (toda gravacao)
        await esteiraQaAtribui(env, data, _histFila);   // esteira de QA: quem testa (EP-035)
        carimbaCasoDeUso(data);   // entrou em Em aprovacao de requisitos: abre o caso de uso
        tiraInicioDoBacklog(data);   // voltou ao Backlog: sem data de inicio
        marcaDadosBiPorTema(data);   // tema de dados: flag Dados/BI
        data.atualizado_em = iso;
        const risco = gravacaoSuspeita(data, file.size || 0);
        if (risco) return json({ error: risco }, 409, headers);
        const putRes = await gh('contents/' + FILE_PATH, {
          method: 'PUT',
          body: JSON.stringify({ message: 'chore: planning poker - ' + String(alvo.titulo || mid).slice(0, 60),
                                 content: toB64(textoDaBase(data)), sha: file.sha }),
        });
        if (!putRes.ok) { const e = await putRes.text(); return json({ error: 'Falha ao salvar', detail: e }, 502, headers); }
        return json({ ok: true, poker_media: media, poker_pontos: pontos,
                      votos: (alvo.poker_votos || []).length,
                      /* A SPRINT DIZ O QUE ACONTECEU COM ELA, separada dos
                         pontos: a gravacao pode ter dado certo pela metade, e
                         "gravei os pontos mas nao a sprint" so e dizivel se a
                         resposta separar as duas coisas. */
                      sprint_po: sprintAplicada || null,
                      sprint_recusa: sprintRecusa || null,
                      validado_por: alvo.poker_validado_por || null }, 200, headers);
      }

      // ── Complementar a demanda durante a reuniao ──────────────────────
      // O que aparece na planning e o que falta na demanda: "onde exatamente",
      // "qual tela", um print do erro. Sem isto o facilitador anotava fora e
      // transcrevia depois — quando transcrevia.
      //
      // ACRESCENTA, nao substitui: a descricao original e do solicitante, e
      // sobrescrever o pedido de alguem numa reuniao onde ele pode nem estar seria
      // apagar contexto. O texto novo entra datado no fim.
      if (body.action === 'poker-editar') {
        if (!(await facilitadorOk())) return recusaFacilitador();
        const mid = String(body.melhoria_id || '');
        if (!mid) return json({ error: 'melhoria_id obrigatorio' }, 400, headers);
        const add = limpaTexto(body.complemento, 4000);
        const novosAnexos = sanitizaAnexos(body.anexos_add || []);
        if (!add && !novosAnexos.length) {
          return json({ error: 'nada_a_mudar',
                        detail: 'Escreva o complemento ou anexe um arquivo.' }, 400, headers);
        }
        const metaE = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
        if (!metaE.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const fileE = await metaE.json();
        const rawE = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
          { headers: { Accept: 'application/vnd.github.raw' } });
        if (!rawE.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const dataE = JSON.parse(await rawE.text());
        const alvoE = (dataE.melhorias || []).find(x => x.id === mid);
        if (!alvoE) return json({ error: 'Demanda nao encontrada' }, 404, headers);
        const antesE = JSON.parse(JSON.stringify(alvoE));
        const quemE = (_ident && _ident.usuario && _ident.usuario.nome) || 'facilitador';
        if (add) {
          const dia = new Date().toISOString().slice(0, 10).split('-').reverse().join('/');
          const cabeca = '--- Planning ' + dia + ' (' + quemE + ') ---';
          alvoE.descricao = [String(alvoE.descricao || '').trim(), cabeca, add]
            .filter(Boolean).join('\n\n');
        }
        if (novosAnexos.length) {
          alvoE.anexos = (alvoE.anexos || []).concat(novosAnexos);
        }
        registraHistorico(dataE, { melhorias: [antesE] }, quemE, 'planning poker');
        await conferirGitDasVencidas(env, dataE);   // a vencida sem main volta ao dev
        promoveAreaVencida(dataE);   // 5 dias uteis na area: segue para o PM/PO (toda gravacao)
        await esteiraQaAtribui(env, dataE, _histFila);   // esteira de QA: quem testa (EP-035)
        carimbaCasoDeUso(dataE);   // entrou em Em aprovacao de requisitos: abre o caso de uso
        tiraInicioDoBacklog(dataE);   // voltou ao Backlog: sem data de inicio
        marcaDadosBiPorTema(dataE);   // tema de dados: flag Dados/BI
        dataE.atualizado_em = iso;
        const riscoE = gravacaoSuspeita(dataE, fileE.size || 0);
        if (riscoE) return json({ error: riscoE }, 409, headers);
        const putE = await gh('contents/' + FILE_PATH, {
          method: 'PUT',
          body: JSON.stringify({ message: 'chore: planning complementa ' + (alvoE.codigo || mid),
                                 content: toB64(textoDaBase(dataE)), sha: fileE.sha }),
        });
        if (!putE.ok) { const e = await putE.text(); return json({ error: 'Falha ao salvar', detail: e.slice(0, 200) }, 502, headers); }
        return json({ ok: true, descricao: alvoE.descricao,
                      anexos: (alvoE.anexos || []).length }, 200, headers);
      }

      // ── Negar a demanda na propria reuniao ────────────────────────────
      // A planning e onde se descobre que a demanda nao se sustenta. Obrigar a sair
      // daqui, abrir o Admin e negar la e o passo em que a decisao se perde: a
      // demanda volta para a fila e o time reestima na semana seguinte.
      //
      // Motivo obrigatorio: sem ele, quem pediu nao sabe o que aconteceu, e a mesma
      // ideia volta igual em um mes.
      if (body.action === 'poker-negar') {
        if (!(await facilitadorOk())) return recusaFacilitador();
        const mid = String(body.melhoria_id || '');
        if (!mid) return json({ error: 'melhoria_id obrigatorio' }, 400, headers);
        const motivo = limpaTexto(body.motivo, 2000);
        if (!motivo) {
          return json({ error: 'motivo',
                        detail: 'Explique por que a demanda foi negada: quem pediu vai ler.' }, 400, headers);
        }
        const metaN = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
        if (!metaN.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const fileN = await metaN.json();
        const rawN = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
          { headers: { Accept: 'application/vnd.github.raw' } });
        if (!rawN.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const dataN = JSON.parse(await rawN.text());
        const alvoN = (dataN.melhorias || []).find(x => x.id === mid);
        if (!alvoN) return json({ error: 'Demanda nao encontrada' }, 404, headers);
        if ((alvoN.status_planejamento || '') === 'concluido') {
          return json({ error: 'concluida',
                        detail: 'Demanda concluida nao se nega.' }, 409, headers);
        }
        const antesN = JSON.parse(JSON.stringify(alvoN));
        const quemN = (_ident && _ident.usuario && _ident.usuario.nome) || 'facilitador';
        alvoN.status_planejamento = 'negada';
        // Pelo mapa, nao a mao: assim uma mudanca no mapa alcanca esta rota tambem.
        alvoN.status = SP_PARA_STATUS.negada;
        alvoN.motivo_negacao = motivo;
        alvoN.negada_em = iso;
        alvoN.negada_por = quemN;
        // Sai da pauta: manter negada em votacao deixaria a sala num estado sem
        // sentido, e o proximo revelar gravaria pontos numa demanda recusada.
        await db.prepare("UPDATE poker_sessao SET melhoria_id = '', revelado = 0 WHERE codigo = ?")
          .bind(codigo).run();
        await db.prepare('DELETE FROM poker_voto WHERE codigo = ? AND melhoria_id = ?')
          .bind(codigo, mid).run();
        registraHistorico(dataN, { melhorias: [antesN] }, quemN, 'planning poker');
        await conferirGitDasVencidas(env, dataN);   // a vencida sem main volta ao dev
        promoveAreaVencida(dataN);   // 5 dias uteis na area: segue para o PM/PO (toda gravacao)
        await esteiraQaAtribui(env, dataN, _histFila);   // esteira de QA: quem testa (EP-035)
        carimbaCasoDeUso(dataN);   // entrou em Em aprovacao de requisitos: abre o caso de uso
        tiraInicioDoBacklog(dataN);   // voltou ao Backlog: sem data de inicio
        marcaDadosBiPorTema(dataN);   // tema de dados: flag Dados/BI
        dataN.atualizado_em = iso;
        const riscoN = gravacaoSuspeita(dataN, fileN.size || 0);
        if (riscoN) return json({ error: riscoN }, 409, headers);
        const putN = await gh('contents/' + FILE_PATH, {
          method: 'PUT',
          body: JSON.stringify({ message: 'chore: planning nega ' + (alvoN.codigo || mid),
                                 content: toB64(textoDaBase(dataN)), sha: fileN.sha }),
        });
        if (!putN.ok) { const e = await putN.text(); return json({ error: 'Falha ao salvar', detail: e.slice(0, 200) }, 502, headers); }
        return json({ ok: true, codigo: alvoN.codigo || '',
                      estado: await pokerEstado(db, codigo) }, 200, headers);
      }

      return json({ error: 'Acao de poker desconhecida' }, 400, headers);
    }

    // ── Leitura fresca dos dados ────────────────────────────────────
    // raw.githubusercontent.com serve com Cache-Control max-age=300 e IGNORA
    // cache-buster na query (comprovado: X-Cache HIT com ?t= aleatorio). Isso
    // fazia os paineis lerem estado de ate 5 min atras — o card "voltava" de
    // coluna depois de publicado, e pior: a leitura feita ANTES de publicar
    // podia perder alteracao recente de outra pessoa. Aqui a leitura vai pela
    // API autenticada, que nao passa por esse cache.
    // ── ANEXOS (R2) ──────────────────────────────────────────────────────
    // Antes o arquivo ia como base64 dentro do proprio JSON: 1,53 MB de um total
    // de 1,64 MB, baixados a cada leitura da base por qualquer tela. Agora o
    // binario vive no R2 e o JSON guarda so { nome, tipo, tamanho, chave }.
    //
    // Subir exige credencial de ESCRITA (admin ou dev) OU, no formulario publico,
    // o captcha — mesmo criterio de quem pode criar demanda.
    // ── MENSAGERIA: uma mensagem nova na demanda ──────────────────────────
    //
    // O SERVIDOR E A AUTORIDADE, pela mesma razao do historico: a lista chega
    // aqui pelo que ESTA GRAVADO, e nunca pelo que veio no corpo. Se a base fosse
    // o corpo, bastaria enviar `mensagens: []` para apagar a propria conversa — e
    // um registro que o auditado pode apagar nao serve para auditar.
    //
    // Cada mensagem carrega QUEM e QUANDO vindos do servidor, e nao do cliente.
    // Aceitar o nome do corpo deixaria qualquer um escrever no lugar de qualquer
    // outro, o que e o oposto do que uma trilha de auditoria precisa ser.
    if (body.action === 'mensagem-nova') {
      if (!(await ehDev())) return json({ error: 'credencial',
        detail: 'Entre com a sua conta para escrever na mensageria.' }, 401, headers);

      const mid = String(body.melhoria_id || '');
      if (!mid) return json({ error: 'melhoria_id obrigatorio' }, 400, headers);
      const texto = limpaTexto(body.texto, MSG_TAM);
      if (!texto) return json({ error: 'texto_vazio',
        detail: 'Escreva a mensagem antes de enviar.' }, 400, headers);

      /* RELE E GRAVA DE NOVO NO CONFLITO (23/12/2026). "Nem eu nem o Maury
         estamos conseguindo adicionar mensagem na Conversa": a rota gravava uma
         vez so e devolvia o 409 "does not match" do GitHub sempre que outra
         gravacao (esteira, Kanban, outra tela) entrava entre a leitura e o PUT.
         Agora rele a base e reaplica a mensagem, como `git-conferir` e
         `qa-mover`, com uma pausa curta para a outra gravacao assentar. */
      for (let tentM = 0; ; tentM++) {
      if (tentM > 0) await new Promise(r => setTimeout(r, 300 * tentM + Math.floor(Math.random() * 300)));
      const metaM = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
      if (!metaM.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const fileM = await metaM.json();
      const rawM = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } });
      if (!rawM.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const dataM = JSON.parse(await rawM.text());
      const alvoM = (dataM.melhorias || []).find(x => x.id === mid);
      if (!alvoM) return json({ error: 'Demanda nao encontrada' }, 404, headers);

      /* O CARIMBO NASCE AQUI. Havia um `iso` pronto no arquivo e eu o usei — mas
         ele mora DENTRO do bloco do Planning Poker (linhas 2059–2477), e esta
         rota fica fora dele. `node --check` valida sintaxe e não escopo: passaria
         limpo e estouraria `ReferenceError` na primeira mensagem enviada, com a
         demanda já lida do GitHub e nada gravado. */
      const agoraM = new Date().toISOString();
      const quemM = nomeNaDemanda(_ident) || (_ident && _ident.login) || '(sem conta)';

      /* AS MENCOES SAO CONFERIDAS CONTRA A LISTA DE PESSOAS, e nao aceitas como
         vieram. Duas razoes: `@` seguido de qualquer coisa viraria mencao a
         alguem que nao existe, e o nome so serve para notificar se casar com
         alguem de verdade. O texto NAO e reescrito — quem escreveu "@Joao" ve
         "@Joao"; o que se guarda separado e a lista de quem foi de fato
         mencionado. */
      const pessoas = devsDasDemandas(dataM, false) || [];
      const mencoes = [];
      const rx = /@([\p{L}][\p{L}\s.'-]{1,39})/gu;
      let mm;
      while ((mm = rx.exec(texto)) !== null) {
        const escrito = mm[1].trim().toLowerCase();
        for (const p of pessoas) {
          const nome = String(p || '').trim();
          if (!nome) continue;
          // Casa pelo comeco: quem digita "@Emilly" alcanca "Emilly Souza" sem
          // ter de escrever o nome inteiro.
          if (escrito.startsWith(nome.toLowerCase()) || nome.toLowerCase().startsWith(escrito)) {
            if (!mencoes.includes(nome)) mencoes.push(nome);
          }
        }
      }

      const anteriorM = Array.isArray(alvoM.mensagens) ? alvoM.mensagens : [];
      const entradaM = { em: agoraM, quem: quemM, texto };
      if (mencoes.length) entradaM.mencoes = mencoes;
      alvoM.mensagens = anteriorM.concat([entradaM]).slice(-MSG_MAX);
      await conferirGitDasVencidas(env, dataM);   // a vencida sem main volta ao dev
      promoveAreaVencida(dataM);   // 5 dias uteis na area: segue para o PM/PO (toda gravacao)
      await esteiraQaAtribui(env, dataM, _histFila);   // esteira de QA: quem testa (EP-035)
      carimbaCasoDeUso(dataM);   // entrou em Em aprovacao de requisitos: abre o caso de uso
      tiraInicioDoBacklog(dataM);   // voltou ao Backlog: sem data de inicio
      marcaDadosBiPorTema(dataM);   // tema de dados: flag Dados/BI
      dataM.atualizado_em = agoraM;

      const riscoM = gravacaoSuspeita(dataM, fileM.size || 0);
      if (riscoM) return json({ error: riscoM }, 409, headers);
      const putM = await gh('contents/' + FILE_PATH, {
        method: 'PUT',
        body: JSON.stringify({
          message: 'chore: mensageria ' + (alvoM.codigo || mid),
          content: toB64(textoDaBase(dataM)), sha: fileM.sha }),
      });
      if (!putM.ok) {
        const e = await putM.text();
        if (conflitoDeSha(putM.status, e) && tentM < GRAVA_TENTATIVAS_MSG - 1) continue;   // outra tela gravou: rele e reaplica
        return json({ error: 'Falha ao salvar', detail: e.slice(0, 200) }, 502, headers);
      }
      return json({ ok: true, mensagem: entradaM,
                    total: alvoM.mensagens.length }, 200, headers);
      }
    }

    if (body.action === 'anexo-subir') {
      if (!env.ANEXOS) return json({ error: 'armazenamento indisponivel' }, 503, headers);
      // ehDev() cobre conta por pessoa (token) E as senhas compartilhadas. Antes
      // olhava so a senha crua: quem entrou pela propria conta nao tinha senha no
      // corpo, caia no captcha e nao conseguia anexar.
      // O QA isolado (consulta + marca QA) anexa a evidencia do teste (AX-2653).
      const autorizado = (await ehDev()) || senhaOk(body.senha) || devOk(body.senha) ||
        (ESTEIRA_QA_LIGADA && !!(_ident && _ident.usuario && _ident.usuario.qa));
      if (!autorizado) {
        const ts = await turnstileOk(env, body.turnstile, ip);
        if (!ts.ok) {
          const n = await contaTentativa(env, ip, 'anexo-subir');
          return json({ error: 'captcha', detail: 'Verificacao necessaria para anexar arquivo.' }, 403, headers);
        }
      }
      const dados = String(body.dados || '');
      /* O TIPO NO `data:` PASSOU A SER OPCIONAL, e e por isso que `.excalidraw`
         nao subia. Ele nao tem tipo registrado: o navegador manda `type` vazio,
         o `readAsDataURL` produz `data:;base64,...`, e esta expressao exigia um
         tipo — a recusa vinha antes de qualquer lista. */
      const mt = dados.match(/^data:([a-zA-Z0-9.+\/-]*);base64,([A-Za-z0-9+\/=\s]*)$/);
      if (!mt) return json({ error: 'formato invalido', detail: 'Envie o arquivo como data: URL base64.' }, 400, headers);
      const nomeAnexo = limpaTexto(body.nome, 160) || 'anexo';
      /* A EXTENSAO DECIDE, E O TIPO SAI DE UM MAPA FIXO.
         O tipo declarado vem do cliente: guarda-lo seria deixa-lo escolher como
         o arquivo volta — e como ele volta e o que decide se o navegador RENDERIZA
         ou baixa. Copia do `anexo-tipos.js`; o isolate nao importa nada, e a
         invariante executa as duas listas lado a lado. */
      const ANEXO_INLINE = {
        pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg',
        png: 'image/png', gif: 'image/gif', webp: 'image/webp',
      };
      const ANEXO_BAIXA = {
        excalidraw: 'application/json', drawio: 'application/xml',
        svg: 'image/svg+xml',
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        csv: 'text/csv', txt: 'text/plain', md: 'text/markdown',
        json: 'application/json', zip: 'application/zip',
        // Evidencia de teste (esteira de QA, AX-2653): video e log, so para baixar.
        mp4: 'video/mp4', webm: 'video/webm', log: 'text/plain',
        /* HTML para estudo e spike do dev. Entra como o `svg`: o perigo nunca
           foi o formato, foi o modo de abrir. Esta rota marca
           `Content-Disposition: attachment` para tudo que nao esta em
           `NA_TELA`, mais `nosniff` — entao ele baixa, e arquivo baixado nao
           roda na origem de ninguem. NUNCA ACRESCENTAR 'text/html' A `NA_TELA`.
           Duplicado de `anexo-tipos.js` de proposito: o Worker nao importa
           nada, e a invariante roda as duas listas lado a lado. */
        html: 'text/html', htm: 'text/html',
      };
      const extA = (/\.([A-Za-z0-9]+)$/.exec(nomeAnexo) || [, ''])[1].toLowerCase();
      const tipo = ANEXO_INLINE[extA] || ANEXO_BAIXA[extA] || '';
      if (!tipo) {
        const aceitas = Object.keys(ANEXO_INLINE).concat(Object.keys(ANEXO_BAIXA))
          .filter(x => x !== 'jpeg').sort();
        return json({ error: 'tipo_nao_permitido',
                      detail: 'Formato não aceito. Aceitamos: ' + aceitas.join(', ') + '.' },
                    415, headers);
      }
      let bin;
      try { bin = Uint8Array.from(atob(mt[2].replace(/\s/g, '')), c => c.charCodeAt(0)); }
      catch (_) { return json({ error: 'base64 invalido' }, 400, headers); }
      if (bin.length > 2 * 1024 * 1024) return json({ error: 'arquivo grande', detail: 'Limite de 2 MB por arquivo.' }, 413, headers);

      // chave opaca: o nome original nao entra no caminho (evita colisao e
      // evita expor nome de arquivo em log de acesso)
      const chave = 'a/' + Date.now().toString(36) + '-' + crypto.randomUUID();
      /* O NOME VAI JUNTO, em metadado. O caminho continua opaco — o nome nao
         entra nele —, mas quem BAIXA precisa receber o arquivo com o nome que a
         pessoa reconhece, e a rota de download so tem a chave. */
      await env.ANEXOS.put(chave, bin, {
        httpMetadata: { contentType: tipo },
        customMetadata: { nome: nomeAnexo.slice(0, 120) },
      });
      return json({ ok: true, chave, nome: nomeAnexo,
                    tipo, tamanho: bin.length }, 200, headers);
    }

    // Baixar exige a MESMA autorizacao da leitura da base: quem nao pode ver o
    // roadmap nao pode abrir anexo dele.
    if (body.action === 'anexo-baixar') {
      if (!env.ANEXOS) return json({ error: 'armazenamento indisponivel' }, 503, headers);
      if (!(await leituraLiberadaAsync(body))) return json({ error: 'credencial' }, 401, headers);
      const chave = String(body.chave || '');
      if (!/^a\/[a-z0-9-]+$/.test(chave)) return json({ error: 'chave invalida' }, 400, headers);
      const obj = await env.ANEXOS.get(chave);
      if (!obj) return json({ error: 'anexo nao encontrado' }, 404, headers);
      /* O QUE NAO E IMAGEM NEM PDF VOLTA COMO DOWNLOAD.
         A defesa de verdade esta na tela, que monta o blob — mas quem chega
         direto neste endereco tambem nao pode receber um `.svg` para renderizar
         na origem do Worker. Defesa dos dois lados, porque so um lado e
         suposicao sobre quem chama. */
      const tipoA = (obj.httpMetadata && obj.httpMetadata.contentType) || 'application/octet-stream';
      const NA_TELA = ['application/pdf', 'image/jpeg', 'image/png', 'image/gif', 'image/webp'];
      const inline = NA_TELA.includes(String(tipoA).toLowerCase());
      const nomeA = String((obj.customMetadata && obj.customMetadata.nome) || 'anexo')
        .replace(/[^\w.\- ]+/g, '_').slice(0, 120);
      return new Response(obj.body, {
        status: 200,
        headers: {
          'Content-Type': tipoA,
          'Content-Disposition': (inline ? 'inline' : 'attachment') +
                                 '; filename="' + nomeA + '"',
          // Nem o navegador deve adivinhar o tipo por conta propria: adivinhar
          // e como um .txt com HTML dentro vira pagina.
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
          ...headers,
        },
      });
    }

    // Lista de temas para o formulario publico, SEM senha de leitura.
    //
    // Sugerir uma melhoria nao pode exigir senha: quem tem uma ideia desiste antes
    // de procurar credencial. Mas o formulario precisa da lista de sistemas para
    // preencher o dropdown, e ela vinha de `dados`, que agora e travado.
    //
    // Aqui sai SO id e nome do tema. Nenhuma demanda, nenhuma descricao, nenhum
    // nome de dev. O envio em si continua protegido pelo Turnstile e pelo limite
    // por IP; consultar o painel continua exigindo a senha.
    if (body.action === 'temas-publicos') {
      const rawRes = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
                              { headers: { Accept: 'application/vnd.github.raw' } });
      if (!rawRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      let data;
      try { data = JSON.parse(await rawRes.text()); } catch (_) { return json({ error: 'Falha ao ler dados' }, 502, headers); }
      return json({ ok: true, temas: (data.temas || []).map(t => ({ id: t.id, nome: t.nome })) }, 200, headers);
    }

    // -- CONTAS: login, sessao e gestao ---------------------------------
    // Autocadastro do time. Nao libera acesso sozinho: a conta nasce PENDENTE e
    // um admin aprova. Sem isso, qualquer pessoa que abrisse a URL criaria conta
    // e leria a base inteira.
    if (body.action === 'cadastro') {
      if (!env.POKER_DB) return json({ error: 'indisponivel' }, 503, headers);
      await contasMigrar(env.POKER_DB);
      const nome = limpaTexto(body.nome, 80);
      const email = String(body.email || '').trim().toLowerCase();
      const senhaU = String(body.senhaUsuario || '');
      if (nome.length < 3) return json({ error: 'nome', detail: 'Informe seu nome completo.' }, 400, headers);
      if (!email.endsWith(EMAIL_DOMINIO) || email.length <= EMAIL_DOMINIO.length ||
          !/^[a-z0-9._%+-]+@/.test(email)) {
        return json({ error: 'email', detail: 'Use seu e-mail corporativo, terminando em ' + EMAIL_DOMINIO + '.' }, 400, headers);
      }
      if (senhaU.length < 8) return json({ error: 'senha_curta', detail: 'A senha precisa de ao menos 8 caracteres.' }, 400, headers);

      // Se o e-mail ja tem conta, para aqui: senao geraria outro login e a pessoa
      // acabaria com duas contas.
      const jaTem = await env.POKER_DB.prepare('SELECT 1 FROM usuario WHERE email = ?').bind(email).first();
      if (jaTem) {
        return json({ error: 'existe', detail: 'Ja existe um cadastro com esse e-mail. Fale com o administrador.' }, 409, headers);
      }
      const login = await loginLivre(env.POKER_DB, loginDoEmail(email));
      const salt = hexDe(crypto.getRandomValues(new Uint8Array(16)));
      const hash = await derivaSenha(senhaU, salt);
      try {
        // `nome_demandas` ja sai preenchido do cadastro. Sem isso a conta nova
        // chegava no painel sem vinculo, e o resolvedor tentava adivinhar por
        // semelhanca — foi assim que um dev novo abriu a fila do Joao Lucas.
        await env.POKER_DB.prepare(
          `INSERT INTO usuario (id, login, nome, email, senha_hash, salt, papel, ativo, pendente,
                                criado_em, nome_demandas)
           VALUES (?,?,?,?,?,?,?,0,1,?,?)`)
          .bind('u-' + crypto.randomUUID().slice(0, 8), login, nome, email, hash, salt, 'dev',
                new Date().toISOString(), nomeDemandasDoEmail(email, nome) || null).run();
      } catch (e) {
        // Nao revela se colidiu no login ou no e-mail: seria uma forma de
        // descobrir quem ja tem conta.
        return json({ error: 'existe', detail: 'Ja existe um cadastro com esse usuario ou e-mail. Fale com o administrador.' }, 409, headers);
      }
      return json({ ok: true, pendente: true,
                    detail: 'Cadastro enviado. Um administrador precisa liberar seu acesso.' }, 200, headers);
    }

    // Pedido de recuperacao de senha. Nao ha envio de e-mail no Worker, entao o
    // pedido entra numa fila que o admin ve no painel e resolve gerando nova senha.
    if (body.action === 'recuperar') {
      if (!env.POKER_DB) return json({ error: 'indisponivel' }, 503, headers);
      await contasMigrar(env.POKER_DB);
      const quem = String(body.login || body.email || '').trim().toLowerCase();
      if (!quem) return json({ error: 'dados', detail: 'Informe seu usuario ou e-mail.' }, 400, headers);
      const u = await env.POKER_DB.prepare(
        'SELECT id FROM usuario WHERE login = ? OR email = ?').bind(quem, quem).first();
      if (u) {
        await env.POKER_DB.prepare(
          `INSERT INTO senha_pedido (id, usuario_id, criado_em, atendido) VALUES (?,?,?,0)`)
          .bind('p-' + crypto.randomUUID().slice(0, 8), u.id, new Date().toISOString()).run();
      }
      // Resposta identica exista ou nao a conta: senao isto viraria um verificador
      // de quem tem acesso ao sistema.
      return json({ ok: true, detail: 'Pedido registrado. O administrador vai gerar uma nova senha e entregar a voce.' }, 200, headers);
    }

    // Abertura de demanda pelo proprio dev, por HTTP. Serve para o bug que chega
    // direto para ele e para automacao — alerta de monitoramento, script, o que for.
    // Exige credencial de dev: nao e rota publica.
    //
    // O `dev` NAO vem do corpo: sai de quem esta autenticado. Se viesse do corpo,
    // qualquer dev poderia lancar demanda no nome de outro.
    // Proposta de projeto pelo dev. Nasce PENDENTE: quem valida e o PM/PO, e ate
    // a aprovacao nao se pode pendurar demanda nela (corrigeProjetoInvalido).
    // Admin tambem pode usar, e nesse caso ja nasce aprovado — criar no Admin e
    // a aprovacao, nao faria sentido o PM/PO aprovar a si mesmo.

    // ═══════════════════════════════════════════════════════════════════
    // API DO DEV
    // Serve automacao: a skill do dev cria a milestone, marca as tarefas no git,
    // pega o codigo AX da demanda e amarra tudo na issue principal.
    //
    // REGRA QUE NAO SE NEGOCIA: nada aqui conclui demanda. O maximo que um dev
    // faz e entregar para validacao; quem fecha e o PM/PO, na tela dele. Por isso
    // `status_planejamento` NAO esta na lista de campos aceitos por
    // demanda-atualizar — se estivesse, bastaria mandar "concluido" e a etapa de
    // validacao deixaria de existir para quem usa a API.
    // ═══════════════════════════════════════════════════════════════════

    // Subconjunto util de uma demanda. Nao devolve o objeto cru: campos internos
    // mudam de forma sem aviso, e quem automatiza acabaria dependendo deles.
    /* `lista` E O TERCEIRO ARGUMENTO, e nao um detalhe: sem ela nao ha como
       responder "o que pendura nesta demanda" — a pergunta mora na BASE, e nao
       no objeto. Os quatro chamadores passam; um que esquecesse devolveria
       "nenhum vinculo" para uma demanda que tem quatro, que e pior do que nao
       responder. A invariante cobra os quatro. */
    const devVisao = (m, temas, lista) => ({
      id: m.id,
      codigo: m.codigo || '',
      titulo: m.titulo || '',
      descricao: m.descricao || '',
      etapa: m.status_planejamento || 'backlog',
      tipo: m.tipo || '',
      tema_id: m.tema_id || '',
      tema: ((temas || []).find(t => String(t.id) === String(m.tema_id)) || {}).nome || '',
      dev: m.dev || '',
      solicitante: m.solicitante || '',
      inicio: m.inicio || '',
      entrega: m.entrega || '',
      pontos: m.poker_pontos == null ? null : m.poker_pontos,
      horas_realizadas: m.horas_realizadas || 0,
      // Os DOIS textos, e nao so um: quem le pela API precisa saber se ja existe
      // resumo antes de mandar um. Sem isto, uma integracao sobrescreveria o que
      // o dev escreveu na tela sem nunca ter visto.
      resumo_entrega: m.resumo_entrega || '',
      implementacao: m.implementacao || '',
      // `link_externo` fica por compatibilidade: nenhuma demanda o usa, mas
      // automacao antiga pode ler o campo.
      link_externo: m.link_externo || '',
      link_issue: m.link_issue || '',
      link_pr: m.link_pr || '',
      link_milestone: m.link_milestone || '',
      projeto_id: m.projeto_id || '',
      pausado: !!String(m.pausado_em || '').trim(),
      pausa_motivo: m.pausa_motivo || '',
      entregue_em: m.entregue_em || '',
      concluido_em: m.concluido_em || '',
      criado_em: m.criado_em || '',
      // Estado derivado, para a automacao nao ter de reimplementar a regra:
      aguardando_validacao: (m.status_planejamento || '') === 'validacao',
      concluida: (m.status_planejamento || '') === 'concluido',
      // Prazo: `atrasada` e `dias_atraso` saem daqui prontos. Sem isto quem
      // automatiza teria de reimplementar a regra — inclusive a parte de pausada
      // nao atrasar, que ninguem adivinha de fora.
      atrasada: diasDeAtraso(m, hojeBR()) > 0,
      dias_atraso: diasDeAtraso(m, hojeBR()),
      /* O VINCULO, NOS DOIS SENTIDOS. Quem chama precisa dos dois para saber o
         que fazer: "de quem eu dependo" diz se posso comecar, "quem depende de
         mim" diz o que eu travo ao atrasar. So o primeiro (que e o que o campo
         `parent_id` guarda) deixaria a tarefa principal sem saber que e uma. */
      parent_id: m.parent_id || '',
      /* O TIPO DO ELO, e nao so a existencia dele. "dependencia" trava a
         principal; "parte" so pertence a ela. Sem este campo, quem le pela API
         nao distingue a issue guarda-chuva da pre-condicao — e a diferenca e
         justamente "posso fechar a principal?". */
      vinculo: vinTipo(m),
      e_dependencia: vinBloqueia(m),
      depende_de: (() => {
        const p = vinPai(lista, m);
        return p ? { id: p.id, codigo: p.codigo || '', titulo: p.titulo || '',
                     etapa: p.status_planejamento || 'backlog',
                     vinculo: vinTipo(m) } : null;
      })(),
      vinculadas: vinFilhos(lista, m.id).map(f => ({
        id: f.id, codigo: f.codigo || '', titulo: f.titulo || '',
        etapa: f.status_planejamento || 'backlog', dev: f.dev || '',
        pontos: vinPonto(f),
        vinculo: vinTipo(f),
        trava: vinBloqueia(f) && (f.status_planejamento || '') !== 'concluido',
        concluida: (f.status_planejamento || '') === 'concluido',
      })),
      /* TRAVADA — a resposta pronta de "posso avancar esta?". A tela ja recusa o
         avanco com dependencia aberta ("🔒 Avanco bloqueado"); sem este campo
         quem automatiza descobriria a mesma regra na recusa, depois de tentar.
         So dependencia trava: item pendurado numa issue base nunca segura nada. */
      travada: vinFilhos(lista, m.id)
        .some(f => vinBloqueia(f) && (f.status_planejamento || '') !== 'concluido'),
      /* A SOMA DOS PONTOS DA ARVORE — derivada aqui, nunca gravada. `total` e
         `null` enquanto ninguem pontuou: "0 pontos" se le como "nao custa
         nada", e o certo e dizer que nao se sabe. `sem_pontuacao` explica um
         total menor do que a conversa da sala espera. */
      pontos_arvore: vinPontos(lista, m),
      /* ═══ JA SUBIU? ════════════════════════════════════════════════════════
       *
       * "A consulta servira para repassar a task e eu validar se o que foi
       *  implementado subiu para producao."
       *
       * E a pergunta que a resposta tem de responder, e ela nao estava aqui —
       * quem lia pela API via o que foi implementado e nao via se aquilo estava
       * no ar. Sao os mesmos campos que a aba Entrega mostra ao PM/PO; sem eles
       * a resposta diz metade do que a decisao exige.
       *
       * `em_producao` ausente conta como FORA DO AR, e nao como desconhecido: o
       * campo nasceu em 10/09 e demanda anterior nao o tem. Tratar como "nao
       * sei" esconderia justamente o que se esta procurando. */
      em_producao: !!m.em_producao,
      versao: m.versao || '',
      // O codigo no git (07/12/2026): o que foi comprovado, o que falta e a justificativa.
      git_prova: m.git_prova || null,
      git_pendencia: m.git_pendencia || null,
      git_justificativa: m.git_justificativa || null,
      producao_em: m.producao_em || '',
      producao_por: m.producao_por || '',
      validado_em: m.validado_em || '',
      validado_por: m.validado_por || '',
      /* O NOME DOS ANEXOS, e nao o conteudo. Quem confere uma entrega costuma
         ter um print junto; saber que existe muda o caminho da conferencia. O
         arquivo em si sai por `anexo-baixar`, que tem a sua propria permissao. */
      anexos: (m.anexos || []).map(a => ({ nome: (a && a.nome) || 'anexo',
                                           tipo: (a && a.tipo) || '',
                                           chave: (a && a.chave) || '' })),
      /* SPIKE: um spike em validacao nao fecha sem as tres assinaturas, e quem
         repassa a task precisa saber disso antes de cobrar a conclusao. */
      spike: !!m.spike,
      spike_aprovacoes: (m.spike_aprovacoes || []).map(a => ({
        nome: (a && (a.nome || a.login)) || '', em: (a && a.em) || '' })),
      // Mesma razao do `enxuta` do poker: lista fechada, e o painel do dev
      // tambem mostra de qual time a demanda e.
      // Quem testa (esteira de QA, AX-2652) e quantas vezes voltou ao dev.
      qa: m.qa || '',
      qa_devolucoes: Number(m.qa_devolucoes) || 0,
      dados_bi: !!m.dados_bi,
      sprint_prioritaria: m.sprint_prioritaria || null,
      sprint_faixa: m.sprint_faixa || '',
      impacto: m.impacto || '', urgencia: m.urgencia || '',
      caso_uso_status: (m.caso_uso && m.caso_uso.status) || '',
      bis_impactados: bisDaDemanda(m),
    });

    const ETAPAS_DEV = ['backlog', 'levantar_req', 'planning', 'planejado', 'em_andamento'];

    /* A LISTA BRANCA DE QUEM ENTRA AQUI.
     *
     * Esquecer um nome nela nao da erro: a acao cai no `acao_invalida` la
     * embaixo, como se nunca tivesse sido escrita. Aconteceu com
     * `demanda-procurar` — o endpoint inteiro subiu para producao como codigo
     * morto, e a prova local nao pegou porque extraia o BLOCO e o executava
     * direto, passando por cima do roteamento.
     *
     * Ha invariante conferindo que todo `body.action` tratado dentro deste bloco
     * esta nesta lista. */
    if (['demandas-minhas', 'demanda-consultar', 'demanda-procurar',
         'demanda-atualizar', 'demanda-entregar', 'demanda-homologar', 'validacao-pendentes']
        .includes(body.action)) {
      const perm = await exigePapel(env, body, ['dev', 'admin'], headers);
      if (perm.recusa) return perm.recusa;
      const ident = perm.ident;
      const ehAdm = ident.papel === 'admin';
      const eu = nomeNaDemanda(ident) || limpaTexto(body.dev, 80);

      const rawRes = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } });
      if (!rawRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const base = JSON.parse(await rawRes.text());
      const temas = base.temas || [];
      const todas = (base.melhorias || []).filter(m => m && !m.mesclado_em && !m.oculto);
      // Um campo com "Ana / Bruno" e uma demanda de dois: comparar a string inteira
      // deixaria os dois de fora da propria lista.
      // Posse da demanda. O campo `dev` e texto livre digitado no planejamento, e o
      // nome da CONTA e o nome completo: "Joao Vitor Batista de Siqueira" na conta
      // contra "Joao Vitor" na demanda. Comparar texto exato reprovava o dono da
      // propria demanda — reportado por quem tentou usar a API e recebeu
      // "nao_sua" em todas as suas.
      //
      // A comparacao normaliza (acento, caixa, espaco repetido) e aceita que um
      // nome seja o COMECO do outro, desde que com dois nomes ou mais. Dois nomes
      // e o limite deliberado: "Joao" sozinho casaria com qualquer Joao da equipe,
      // e isto decide quem pode gravar.
      //
      // Ainda ha um risco residual: duas contas que comecem com os mesmos dois
      // nomes se reconheceriam na mesma demanda. Resolver de vez pede um campo
      // explicito na conta ("nome usado nas demandas"); enquanto isso, isto
      // desbloqueia sem afrouxar para nome unico.
      const normNome = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().replace(/\s+/g, ' ').trim();
      // A heuristica de prefixo que morava aqui foi removida. Ela comparava o nome
      // da conta com o nome na demanda e aceitava um ser prefixo do outro — um
      // caminho por onde a fila de uma pessoa chega na mao de outra. Hoje o nome
      // usado nas demandas sai do e-mail no cadastro, entao ha sempre algo EXATO
      // para comparar, e nao ha mais o que inferir.
      // Nomes que ESTA conta reconhece como seus. Quando a conta declara o nome
      // usado nas demandas, a comparacao passa a ser EXATA (normalizada por acento e
      // caixa): declarado e declarado, nao ha o que inferir. Sem o campo, cai na
      // heuristica de prefixo — que resolveu o caso do nome completo mas nao alcanca
      // apelido de um nome so, e por isso o campo existe.
      // O NOME PADRAO E O DO E-MAIL: `nome.sobrenome` vira "Nome Sobrenome", e e
      // ele que passa a valer em toda a base. O campo "nome nas demandas" deixa de
      // ser necessario — vira EXCECAO, para o caso em que a pessoa e conhecida por
      // outro nome (o "Leite" e o unico hoje).
      //
      // Os tres convivem, todos por IGUALDADE: derivado do e-mail, declarado, e o
      // nome da conta. Somar em vez de escolher elimina a janela da virada — entre
      // trocar o nome nas demandas e trocar o cadastro, ninguem fica sem ver a
      // propria fila. E nenhum deles infere nada: ou o nome bate, ou nao bate.
      const declarados = String((ident.usuario && ident.usuario.nome_demandas) || '')
        .split(/[\/,;]/).map(x => x.trim()).filter(Boolean);
      const doEmail = nomeDemandasDoEmail((ident.usuario && ident.usuario.email) || '', eu);
      const aceitos = [...declarados, doEmail, eu].filter(Boolean);
      const meuDono = m => {
        const naDemanda = String(m.dev || '').split('/').map(x => x.trim()).filter(Boolean);
        return naDemanda.some(n => aceitos.some(a => normNome(n) === normNome(a)));
      };

      if (body.action === 'demandas-minhas') {
        if (!eu) {
          return json({ error: 'dev',
                        detail: 'Sem conta identificada, informe "dev" com o seu nome.' }, 400, headers);
        }
        let lista = todas.filter(meuDono);
        const etapa = String(body.etapa || '').trim();
        if (etapa) {
          const pedidas = etapa.split(',').map(x => x.trim()).filter(Boolean);
          lista = lista.filter(m => pedidas.includes(m.status_planejamento || 'backlog'));
        }
        if (body.pausadas === false) lista = lista.filter(m => !String(m.pausado_em || '').trim());
        // Filtro de atraso: e a pergunta mais comum de quem automatiza ("o que eu
        // preciso resolver hoje"), e sem ele a resposta exigiria puxar tudo e
        // recalcular fora.
        if (body.atrasadas === true) {
          const hj = hojeBR();
          lista = lista.filter(m => diasDeAtraso(m, hj) > 0);
        }
        lista.sort((a, b) => String(a.entrega || '9999').localeCompare(String(b.entrega || '9999')));
        return json({ ok: true, dev: eu, total: lista.length,
                      // Por qual nome a busca foi feita. Sem isto "total: 0" nao
                      // distingue "nao tenho demanda" de "meu nome nao casou" — foi
                      // essa duvida que gerou o chamado do dev.
                      nomes_procurados: declarados.length ? declarados : [eu],
                      criterio: declarados.length ? 'nome declarado na conta' : 'nome da conta',
                      demandas: lista.map(m => devVisao(m, temas, todas)) }, 200, headers);
      }

      /* ACHAR A DEMANDA PELO QUE A PESSOA TEM NA MAO.
       *
       * Ela chega de tres jeitos, e nenhum deles e escolha de quem procura:
       *   AX-042   o codigo, que vem do card e do commit
       *   #042     o mesmo codigo escrito como o time fala, com cerquilha
       *   #1087    o numero da ISSUE no GitHub, que e o que aparece no PR
       *
       * O `#` NAO DIZ QUAL DOS DOIS E. "#157" pode ser a AX-157 e pode ser a issue
       * 157 — as duas numeracoes existem e se cruzam. Entao tenta-se o codigo
       * primeiro (e o que a plataforma usa) e a issue depois, e a RESPOSTA DIZ
       * QUAL CASOU: sem isso, quem procurou a issue 157 e recebeu a AX-157 nao tem
       * como perceber que veio outra coisa.
       *
       * Na base de producao, 25 das 357 demandas tem `link_issue` — procurar so
       * por issue acharia quase nada, e procurar so por codigo deixaria de fora
       * justamente o numero que o dev tem no navegador aberto. */
      const soDigitos = t => String(t || '').replace(/\D+/g, '');

      const achaPorCodigo = (cru) => {
        // Sem limpeza previa: o que se usa sao os DIGITOS e as LETRAS, e o resto
        // ja fica de fora. Ver o comentario equivalente em `busca-demanda.js`.
        const cod = String(cru || '').trim().toUpperCase();
        const num = cod.replace(/\D+/g, '');
        if (!num) return null;
        const letras = cod.replace(/[^A-Z]/g, '');
        return todas.find(m => {
          const c = String(m.codigo || '').toUpperCase();
          const cn = c.replace(/\D+/g, '');
          if (!cn) return false;
          // O NUMERO COMO NUMERO: os codigos tem zero a esquerda ("AX-042") e quem
          // digita escreve "42". Comparar texto escondia a demanda da forma mais
          // natural de pedi-la.
          if (Number(cn) !== Number(num)) return false;
          if (letras && c.replace(/[^A-Z]/g, '') !== letras) return false;
          return true;
        }) || null;
      };

      /* A ISSUE E PROCURADA NO NUMERO, e nao no texto do link. `link_issue` guarda
       * a URL inteira; comparar a string faria "1087" casar com a issue 10871 e
       * com qualquer PR que tivesse 1087 no meio do caminho. O numero e o ultimo
       * trecho da URL, e e ele que se compara. */
      const numeroDaIssue = (url) => {
        const m = String(url || '').trim().match(/(\d+)\s*$/);
        return m ? m[1] : '';
      };

      const achaPorIssue = (cru) => {
        const num = soDigitos(cru);
        if (!num) return null;
        return todas.find(m => numeroDaIssue(m.link_issue) === num) || null;
      };

      // Devolve a demanda E por qual caminho ela foi encontrada.
      const achaComoAchou = () => {
        const id = String(body.id || '').trim();
        if (id) {
          const m = todas.find(x => x.id === id);
          return m ? { m, por: 'id' } : null;
        }
        const cru = String(body.codigo || body.issue || '').trim();
        if (!cru) return null;
        // O codigo primeiro: e a identificacao da propria plataforma.
        const porCod = body.issue && !body.codigo ? null : achaPorCodigo(cru);
        if (porCod) return { m: porCod, por: 'codigo' };
        const porIssue = achaPorIssue(cru);
        if (porIssue) return { m: porIssue, por: 'issue' };
        return null;
      };

      const acha = () => {
        const r = achaComoAchou();
        return r ? r.m : null;
      };

      /* ═══ A COLUNA VALIDACAO PM/PO, PARA CONFERIR NO AR ══════════════════
       *
       * "Em admin tenho o Kanban - Validacao PM/PO. Gere uma api para consulta
       *  dessa etapa. A consulta servira para repassar a task e eu validar se o
       *  que foi implementado subiu para producao."
       *
       * A ETAPA GRAVADA, e nao a efetiva. `statusEfetivo` derivaria `atrasado` e
       * tiraria da lista justamente as que esperam ha mais tempo — que sao as
       * primeiras a conferir. A coluna do quadro usa a gravada pelo mesmo
       * motivo, e duas respostas para "o que esta em validacao" seria o comeco
       * da proxima divergencia.
       *
       * A ORDEM E A DA ESPERA: quem entregou primeiro aparece primeiro. Lista de
       * conferencia ordenada por outra coisa faz a fila ser trabalhada fora de
       * ordem sem ninguem decidir isso.
       *
       * O FILTRO QUE IMPORTA E `em_producao`. Com `false`, a resposta e
       * exatamente a pergunta do pedido: o que foi entregue, esta esperando
       * validacao e AINDA NAO subiu. */
      if (body.action === 'validacao-pendentes') {
        const naEtapa = todas.filter(m =>
          String(m.status_planejamento || '') === 'validacao');

        const soProd = body.em_producao;
        const porProd = (typeof soProd === 'boolean')
          ? naEtapa.filter(m => !!m.em_producao === soProd) : naEtapa;

        const filtroDev = limpaTexto(body.dev, 80);
        const porDev = filtroDev
          ? porProd.filter(m => normNome(m.dev).indexOf(normNome(filtroDev)) >= 0)
          : porProd;

        const filtroTema = limpaTexto(body.tema, 120);
        const porTema = filtroTema
          ? porDev.filter(m => {
              const t = (temas.find(x => String(x.id) === String(m.tema_id)) || {}).nome || '';
              return normNome(t).indexOf(normNome(filtroTema)) >= 0;
            })
          : porDev;

        // Quem entregou primeiro, primeiro. Sem data vai para o fim: ela nao
        // compete com as que tem, e some no meio da lista se for ordenada como
        // vazia-primeiro.
        const quando = m => String(m.entregue_em || m.concluido_em || '') || '9999';
        const ordenadas = porTema.slice().sort((a, b) => quando(a).localeCompare(quando(b)));

        const teto = Math.min(Math.max(parseInt(body.limite, 10) || 200, 1), 500);
        const pagina = ordenadas.slice(0, teto);

        return json({ ok: true,
                      etapa: 'validacao',
                      total: ordenadas.length,
                      // Diz que cortou, e quanto: uma lista truncada em silencio
                      // faz quem confere achar que acabou.
                      truncado: ordenadas.length > pagina.length,
                      limite: teto,
                      /* A CONTA QUE O PEDIDO PEDE, pronta. Quem chama nao devia
                         ter de somar para saber quantas faltam subir. */
                      no_ar: naEtapa.filter(m => m.em_producao).length,
                      fora_do_ar: naEtapa.filter(m => !m.em_producao).length,
                      demandas: pagina.map(m => devVisao(m, temas, todas)) }, 200, headers);
      }

      if (body.action === 'demanda-consultar') {
        const r = achaComoAchou();
        if (!r) {
          return json({ error: 'nao_encontrada',
                        detail: 'Informe "codigo" (ex.: AX-042, #042 ou #1087 para a issue) ' +
                                'ou "id" de uma demanda existente.' }, 404, headers);
        }
        /* CONSULTAR NAO EXIGE POSSE, e e deliberado: o dev precisa ver a demanda
           que o colega esta tocando para nao duplicar trabalho, e a que o PM cita
           na reuniao. GRAVAR continua exigindo — `demanda-atualizar` e
           `demanda-entregar` respondem 403 `nao_sua`.
           `sua` viaja na resposta para a tela saber se oferece as acoes ou se
           mostra em modo leitura: oferecer um botao que o servidor vai recusar e
           fazer a pessoa levar erro no clique de algo que a tela dizia poder. */
        return json({ ok: true,
                      achada_por: r.por,
                      sua: meuDono(r.m),
                      demanda: devVisao(r.m, temas, todas) }, 200, headers);
      }

      /* PROCURAR ANTES DE CRIAR.
       *
       * `demanda-consultar` responde "como esta a AX-042" — exige o codigo que se
       * procura. Nao respondia "ja existe alguma sobre isto?", e era essa a
       * pergunta que faltava: sem ela, o script cria e descobre a duplicata
       * depois, no 409.
       *
       * NAO E "VALIDAR". O nome foi evitado de proposito: nesta base validacao e a
       * ETAPA em que o PM/PO aprova a entrega, e um `demanda-validar` seria lido
       * como "aprovar a demanda" por quem chegasse depois.
       *
       * DUAS RESPOSTAS DIFERENTES, e a distincao e o que torna o endpoint util:
       *   `identica`   mesma assinatura de titulo. E o que `demanda-nova` VAI
       *                recusar — quem chama sabe disso antes de tentar.
       *   `parecidas`  compartilham palavras. Nao barram nada; sao para os olhos
       *                de quem decide.
       *
       * A ASSINATURA E A MESMA DA TRAVA (`tituloAssinatura`). Se fosse outra, o
       * endpoint diria "pode criar" e a gravacao recusaria — e quem automatiza
       * ficaria sem entender qual das duas acreditar. */
      if (body.action === 'demanda-procurar') {
        /* O TETO DA BUSCA E MAIOR QUE O DA CRIACAO, e nao por descuido.
         *
         * `demanda-nova` corta o titulo em 200 porque e o maximo que ele grava.
         * Cortar a BUSCA no mesmo numero criou uma divergencia silenciosa: a
         * AX-257 tem 233 caracteres (nasceu pela tela, que nao corta), entao
         * procurar por ela comparava os primeiros 200 contra os 233 gravados,
         * nao achava, e o endpoint respondia "pode criar" para um titulo que a
         * trava recusa. Pego rodando os 304 titulos vivos contra as duas regras.
         *
         * 500 cobre qualquer titulo que a base tenha (o maior tem 233) e continua
         * sendo um limite — corpo sem teto e porta de abuso. Ha invariante
         * conferindo que nenhum titulo vivo passa disso. */
        const termo = limpaTexto(body.titulo || body.termo, 500);
        if (termo.length < 3) {
          return json({ error: 'termo',
                        detail: 'Informe "titulo" (ou "termo") com ao menos 3 caracteres.' }, 400, headers);
        }
        const viva = m => m && !m.oculto && !m.mesclado_em &&
                          String(m.status_planejamento || '') !== 'negada';
        const alvoTema = String(body.tema_id || '').trim();
        const candidatas = todas.filter(m => viva(m) && (!alvoTema || String(m.tema_id) === alvoTema));

        const chave = tituloAssinatura(termo);
        const identica = candidatas.find(m => tituloAssinatura(m.titulo) === chave) || null;

        /* PALAVRAS DE 4 LETRAS OU MAIS, e sem as vazias. "de", "no", "da" estao em
         * metade dos titulos da base e casariam tudo com tudo; "ajuste", "erro" e
         * "tela" tambem, e por isso entram na lista de ruido. O que sobra e o
         * assunto. */
        const RUIDO = new Set(['para', 'pelo', 'pela', 'como', 'ajuste', 'ajustes', 'erro',
                               'bug', 'tela', 'campo', 'novo', 'nova', 'quando', 'sobre',
                               'esta', 'estao', 'mais', 'menos', 'todos', 'todas']);
        const palavras = t => [...new Set(tituloAssinatura(t).split(' ')
          .filter(p => p.length >= 4 && !RUIDO.has(p)))];
        const doTermo = palavras(termo);
        const parecidas = doTermo.length
          ? candidatas
              .filter(m => !identica || m.id !== identica.id)
              .map(m => {
                const dela = palavras(m.titulo);
                const comuns = doTermo.filter(p => dela.includes(p));
                // Jaccard: proporcao do que as duas compartilham sobre o que as
                // duas tem juntas. Contar so os comuns faria um titulo enorme
                // casar com qualquer coisa, por conter muitas palavras.
                const uniao = new Set([...doTermo, ...dela]).size || 1;
                return { m, comuns, forca: comuns.length / uniao };
              })
              .filter(x => x.comuns.length >= 2 || x.forca >= 0.34)
              .sort((a, b) => b.forca - a.forca)
              .slice(0, 8)
          : [];

        /* A SITUACAO NA VALIDACAO, DITA COM TODAS AS LETRAS.
         *
         * `etapa` ja vinha, mas obrigava quem chama a saber que 'concluido'
         * significa "o PM/PO aprovou" e 'validacao' significa "entregue,
         * esperando aprovacao". Sao tres respostas diferentes para "isso ja passou
         * pela validacao?", e derivar isso de um texto de etapa e exatamente o
         * tipo de regra que cada script escreve de um jeito.
         *
         *   validada              o PM/PO aprovou: acabou
         *   aguardando_validacao  o dev entregou, esta com o PM/PO
         *   em_esteira            ainda esta sendo feita
         */
        const situacao = (m) => {
          const e = String(m.status_planejamento || '');
          // Release (11/12/2026): o PM/PO aprovou, falta subir para a main.
          return { validada: e === 'concluido' || e === 'release',
                   aguardando_validacao: e === 'validacao',
                   em_release: e === 'release',
                   em_esteira: !['concluido', 'validacao', 'release'].includes(e) };
        };
        /* E O QUE LEVA AO GIT VAI JUNTO. `devVisao` ja carregava os tres campos de
           link; o que faltava era dizer que ELES EXISTEM, sem quem chama ter de
           testar tres campos vazios para descobrir. */
        const doGit = (m) => [m.link_issue, m.link_pr, m.link_milestone]
          .filter(x => String(x || '').trim());
        const comSituacao = (m) => Object.assign(devVisao(m, temas, todas), situacao(m),
                                                 { links_git: doGit(m) });

        return json({ ok: true,
                      termo: termo,
                      // O que a trava vai fazer se este titulo for gravado. E a
                      // informacao acionavel: `false` aqui significa que
                      // `demanda-nova` aceita.
                      bloqueia_criacao: !!identica,
                      identica: identica ? comSituacao(identica) : null,
                      parecidas: parecidas.map(x => Object.assign(
                        comSituacao(x.m), { palavras_em_comum: x.comuns })),
                      total_parecidas: parecidas.length,
                      // O repositorio de codigo. NUNCA devolve lista vazia para
                      // dizer "nao consegui olhar" — ver `procuraNoGit`.
                      git: await procuraNoGit(env, doTermo) }, 200, headers);
      }

      // ── daqui para baixo, escreve ──────────────────────────────────────
      const alvo = acha();
      if (!alvo) {
        return json({ error: 'nao_encontrada',
                      detail: 'Informe "codigo" (ex.: AX-042) ou "id" de uma demanda existente.' }, 404, headers);
      }
      const soLivre = contaSalesOpsLivre(ident) && alvo.dados_bi !== true;
      if (!ehAdm && !meuDono(alvo) && !soLivre) {
        return json({ error: 'nao_sua',
                      detail: 'Esta demanda esta com ' + (alvo.dev || 'outra pessoa') +
                              '. Pela API voce altera apenas as suas.' }, 403, headers);
      }
      // Mesma regra da tela do dev, que e mais estreita do que "congelada":
      // em validacao ele NAO move a demanda nem troca o projeto, mas corrigir a
      // propria descricao e as horas segue liberado — pedir mais detalhe no texto
      // e justamente o caso mais comum enquanto o PM/PO analisa. Se a API
      // recusasse, ela contradiria a tela, e quem automatiza receberia erro no que
      // a interface aceita.
      const etapaAtual = alvo.status_planejamento || 'backlog';
      /* ═══ A CONCLUIDA: PREENCHER O QUE FALTA, SIM; MUDAR O QUE HA, NAO ═══
       *
       * Aqui havia uma recusa seca — "Demanda concluida e validada: nao pode ser
       * alterada pela API", 409 em qualquer campo, independente do que viesse no
       * corpo. Ela custou um relato de producao: um dev foi lancar as DATAS de
       * demandas ja concluidas que tinham ficado SEM data nenhuma, e levou 409
       * nas dezoito.
       *
       * O ERRO DE DESENHO ERA CONFUNDIR DUAS COISAS. Uma demanda concluida nao
       * pode ter os fatos dela REESCRITOS — e para isso que ela fecha. Mas campo
       * VAZIO nao e fato nenhum: nao ha o que reescrever, e completar o registro
       * e justamente o que faz a demanda voltar a aparecer nos filtros e nos
       * relatorios. Decisao do Fernando: "estando sem lancamento e para permitir,
       * para facilitar a filtragem e relatorios (...) vale a regra geral, campo
       * vazio pode preencher".
       *
       * A GUARDA E UMA POS-CONDICAO, E NAO UMA LISTA DE CAMPOS LIBERADOS. Os
       * setters rodam todos, e ANTES DE GRAVAR se confere o retrato tirado na
       * entrada: se algum campo que JA TINHA VALOR mudou, a chamada inteira e
       * recusada e nada vai para o commit. Uma lista de campos liberados
       * apodreceria no primeiro campo novo — quem o escrevesse teria de lembrar
       * de vir ate aqui, e ninguem lembra. Assim o campo que nascer amanha ja
       * nasce coberto.
       *
       * ENTREGAR CONTINUA FORA. Nao ha o que entregar numa demanda que o PM/PO
       * ja validou, e aquela rota mexe em `status_planejamento`, `entregue_em` e
       * horas de uma vez — a pos-condicao recusaria de qualquer forma, so que
       * com uma mensagem que nao explicaria o motivo real. */
      const eraConcluida = etapaAtual === 'concluido';
      if (eraConcluida && body.action === 'demanda-entregar') {
        return json({ error: 'concluida',
                      detail: 'Demanda ja concluida e validada pelo PM/PO: nao ha o que entregar. ' +
                              'Para completar um campo que ficou vazio, use demanda-atualizar.' },
                    409, headers);
      }
      const emValidacao = etapaAtual === 'validacao';
      if (emValidacao && body.action === 'demanda-entregar') {
        return json({ error: 'em_validacao',
                      detail: 'Demanda ja esta aguardando validacao do PM/PO.' }, 409, headers);
      }
      if (emValidacao && !soLivre && (typeof body.etapa === 'string' && body.etapa.trim())) {
        return json({ error: 'em_validacao',
                      detail: 'Demanda com o PM/PO: a etapa nao muda por aqui. Corrija o texto e as ' +
                              'horas se precisar; para mudar de etapa, peca ao PM/PO para devolver.' }, 409, headers);
      }
      if (emValidacao && typeof body.projeto_id === 'string') {
        return json({ error: 'em_validacao',
                      detail: 'Demanda com o PM/PO: o vinculo de projeto nao muda por aqui.' }, 409, headers);
      }

      // Releitura para pegar o sha e gravar sobre a versao corrente.
      const metaRes = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
      if (!metaRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const file = await metaRes.json();
      const raw2 = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } });
      if (!raw2.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const atual = JSON.parse(await raw2.text());
      const m = (atual.melhorias || []).find(x => x.id === alvo.id);
      if (!m) return json({ error: 'nao_encontrada' }, 404, headers);
      /* EPICO (08/12/2026): nao e entregue, nao tem horas e nao entra em sprint —
         tudo isso e das subtasks. */
      if (m.epico === true && (body.action === 'demanda-entregar' || body.horas_realizadas !== undefined ||
                            (typeof body.sprint_po === 'string' && body.sprint_po.trim()))) {
        return json({ error: 'epico', detail: 'Epico nao e entregue, nao tem horas e nao entra em sprint: isso e das subtasks.' }, 400, headers);
      }

      /* O RETRATO DA CONCLUIDA, tirado antes de qualquer setter rodar. Copia
         FUNDA de proposito: os setters mexem neste mesmo objeto, e uma copia
         rasa entregaria o estado de depois como se fosse o de antes — a guarda
         nunca acusaria nada. */
      const retratoConcluida = eraConcluida ? JSON.parse(JSON.stringify(m)) : null;

      const mudou = [];
      let msg = '';
      let homologResp = null;   // `demanda-homologar`: se seguiu para o PM/PO e, se nao, por que

      if (body.action === 'demanda-atualizar') {
        /* A ETAPA COMO ELA CHEGOU, guardada antes de qualquer campo ser
           aplicado. A trava das datas se pergunta sobre o estado ANTERIOR: uma
           chamada que move para `em_andamento` e registra o inicio no mesmo
           corpo tem de passar, e olhando o estado final ela travaria. */
        const etapaAntes = String(m.status_planejamento || '');
        /* RESPONSAVEL E SPRINT SAO DO PRODUTO (30/12/2026): eram ignorados em
           silencio quando vinha outro campo junto. `dev` igual ao da demanda ou
           ao de quem chama e identificacao, e nao troca. */
        const pedeDev = body.dev !== undefined && chaveDoResponsavel(body.dev) !== chaveDoResponsavel(m.dev) &&
                        !(nomesDaConta(ident) || [eu]).map(chaveDoResponsavel).includes(chaveDoResponsavel(body.dev));
        const pedeSprint = body.sprint_po !== undefined && !soLivre &&
                           String(body.sprint_po || '').trim() !== String(m.sprint_po || '').trim();
        if (pedeDev || pedeSprint) {
          return json({ error: pedeDev ? 'responsavel_do_produto' : 'sprint_do_produto', codigos: [m.codigo || m.id],
                        detail: (pedeDev ? SO_PRODUTO_TROCA_DEV : 'Só o time de produto define a sprint de uma demanda. Peça ao PM/PO.') +
                                ' Por esta rota esses campos não mudam: o PM/PO altera pela tela. Nada foi gravado.' }, 403, headers);
        }
        /* Lista fechada, de proposito. DEV e PONTOS ficam FORA: sao decisao de
           planejamento, e abrir isso pela API tiraria do PM/PO o controle do
           funil sem ninguem perceber. A ETAPA entra so ate `em_andamento`.

           O INICIO E A ENTREGA PASSARAM A ENTRAR, por pedido do Fernando
           ("abra a api para lancamento de data de entrada e fim da task"). O
           motivo de estarem fora era o mesmo do dev e dos pontos, e ele vale
           menos para estas duas: a data de inicio e de quem COMECOU, e a de
           entrega e o combinado que quem executa e o primeiro a saber que
           mudou. O que o motivo antigo protegia continua protegido — as duas
           entram no historico (`HIST_CAMPOS`), entao "quem mexeu no prazo, e
           quando" tem resposta.

           E AS DUAS MEXEM NO DECK. O planejado em horas sai do rateio de
           `inicio` -> `entrega`, entao editar estas datas muda o slide de
           frentes de um mes ja fechado. E por isso que o congelamento existe:
           mes congelado nao se mexe mais. */
        /* O RESUMO tem teto de 300, e o texto completo tem 4000. Nao e capricho:
           300 e o que cabe em cinco linhas do campo (medido), e e este texto que
           vai para o slide. Quem manda mais que isso perde o excedente aqui em
           vez de descobrir no comite que o slide cortou. */
        if (typeof body.resumo_entrega === 'string') {
          m.resumo_entrega = limpaTexto(body.resumo_entrega, 300); mudou.push('resumo_entrega');
        }
        if (typeof body.implementacao === 'string') {
          m.implementacao = limpaTexto(body.implementacao, 4000); mudou.push('implementacao');
        }
        if (typeof body.descricao === 'string') {
          m.descricao = limpaTexto(body.descricao, 4000); mudou.push('descricao');
        }
        if (typeof body.observacao === 'string') {
          m.observacao = limpaTexto(body.observacao, 2000); mudou.push('observacao');
        }
        if (typeof body.link_externo === 'string') {
          const u = limpaTexto(body.link_externo, 500);
          if (u && !/^https?:\/\//i.test(u)) {
            return json({ error: 'link_externo',
                          detail: 'O link deve comecar com http:// ou https://.' }, 400, headers);
          }
          m.link_externo = u; mudou.push('link_externo');
        }
        const errLink = aplicaLinksGh(m, body, mudou);
        if (errLink) return json({ error: errLink.campo, detail: errLink.detail }, 400, headers);
        /* ── LINKS E ANEXOS, TAMBEM NA ATUALIZACAO ──────────────────────
           SUBSTITUEM a lista, e nao acrescentam. Acrescentar faria um script
           que roda duas vezes duplicar tudo, e nao haveria jeito de REMOVER um
           link pela API — mandar a lista inteira e o unico gesto que exprime
           as duas coisas. Para tirar um, mande a lista sem ele; para limpar,
           mande `[]`. Omitir o campo nao mexe em nada. */
        if (body.links !== undefined) {
          m.links = linksDaDemanda(body); mudou.push('links');
        }
        if (body.anexos !== undefined) {
          m.anexos = anexosDoPedido(body.anexos); mudou.push('anexos');
        }
        // Impacto e urgencia: so os tres valores de cada; outro valor e recusado.
        for (const [campo, norm] of [['impacto', normImpacto], ['urgencia', normUrgencia]]) {
          if (body[campo] === undefined) continue;
          const v = norm(body[campo]);
          if (!v && String(body[campo] || '').trim()) {
            return json({ error: campo, detail: campo === 'impacto'
              ? 'Impacto: baixo, medio ou alto.' : 'Urgencia: baixa, media ou alta.' }, 400, headers);
          }
          m[campo] = v; mudou.push(campo);
        }
        if (body.horas_realizadas !== undefined) {
          const h = Number(body.horas_realizadas);
          if (!Number.isFinite(h) || h < 0) {
            return json({ error: 'horas_realizadas',
                          detail: 'Informe um numero de horas maior ou igual a zero.' }, 400, headers);
          }
          m.horas_realizadas = h; mudou.push('horas_realizadas');
        }
        /* A SPRINT PELA API, so para a conta liberada (17/11/2026): no Kanban e no
           formulario ela ja escolhe a sprint. "" tira da sprint. Sprint fechada
           nao recebe nem perde demanda. */
        if (soLivre && typeof body.sprint_po === 'string') {
          const nova = body.sprint_po.trim();
          const fechadas = new Set(((atual.sprints) || []).filter(x => x && x.em && x.rotulo).map(x => String(x.rotulo)));
          if (nova && !/^S[1-5]-(0[1-9]|1[0-2])-\d{4}$/.test(nova)) {
            return json({ error: 'sprint_po', detail: 'Sprint invalida. O formato e S1-11-2026.' }, 400, headers);
          }
          if ((nova && fechadas.has(nova)) || (m.sprint_po && fechadas.has(String(m.sprint_po)) && nova !== m.sprint_po &&
                                               !foraDaFotoW(atual, m.sprint_po, m.id))) {
            return json({ error: 'sprint_fechada', detail: 'Sprint fechada nao recebe nem perde demanda.' }, 409, headers);
          }
          if (nova !== String(m.sprint_po || '')) {
            const quemSp = (ident.usuario && (ident.usuario.nome_demandas || ident.usuario.nome)) || eu || 'API';
            m.sprint_po = nova; m.sprint_po_em = hojeBR(); m.sprint_po_por = quemSp;
            if (!Array.isArray(m.sprint_po_historico)) m.sprint_po_historico = [];
            m.sprint_po_historico.push(nova ? { sprint: nova, em: hojeBR(), por: quemSp } : { sprint: '', em: hojeBR(), por: quemSp, motivo: 'retirada pela API' });
            mudou.push('sprint_po');
          }
        }
        if (typeof body.etapa === 'string' && body.etapa.trim()) {
          const e = body.etapa.trim();
          if (soLivre && ETAPAS_SALES_OPS_API.includes(e)) {
            if (['validacao_area', 'validacao', 'concluido'].includes(e) && faltaHoras(m)) {
              return json({ error: 'horas_realizadas',
                            detail: 'Para ir a ' + e + ' informe as horas trabalhadas (horas_realizadas maior que zero) nesta mesma chamada.' }, 400, headers);
            }
            if (['validacao_area', 'validacao'].includes(e) && !m.entregue_em) m.entregue_em = new Date().toISOString();
            if (e === 'concluido' && !m.concluido_em) { m.concluido_em = hojeBR(); m.status = 'concluida'; }
            m.status_planejamento = e; mudou.push('etapa');
          } else if (soLivre) {
            return json({ error: 'etapa', detail: 'Etapa invalida. Negar e do PM/PO.', aceitas: ETAPAS_SALES_OPS_API }, 400, headers);
          }
        }
        if (!soLivre && typeof body.etapa === 'string' && body.etapa.trim()) {
          const e = body.etapa.trim();
          if (!ETAPAS_DEV.includes(e)) {
            return json({ error: 'etapa',
                          detail: 'Pela API a etapa vai ate "em_andamento". Para entregar use ' +
                                  'demanda-entregar; concluir e do PM/PO.',
                          aceitas: ETAPAS_DEV }, 400, headers);
          }
          /* A MESMA TRAVA DAS TELAS: atravessar a Planning ou comecar exige
             sprint. Pela API ela faltava — o dev movia para em_andamento sem
             sprint por aqui, e a regra so existia nas portas com tela. */
          const semSprintApi = alocacaoSemSprint(
            { melhorias: [Object.assign({}, m, { status_planejamento: e })] },
            { melhorias: [m] }, 'dev', undefined, ehDonoDaSprint(ident));
          if (semSprintApi.length) {
            return json({ error: 'fora_da_sprint', codigos: [m.codigo || m.id],
                          detail: detalheDaAlocacao(semSprintApi) }, 403, headers);
          }
          /* SAIR DE EM ANDAMENTO EXIGE AS HORAS — ver `saindoDeAndamentoSemHoras`.
             As horas do proprio corpo ja foram aplicadas acima, entao mandar
             `horas_realizadas` junto com a etapa resolve na mesma chamada. */
          if (String(m.status_planejamento || '') === 'em_andamento' && e !== 'em_andamento' &&
              faltaHoras(m)) {
            return json({ error: 'horas_realizadas',
                          detail: 'Para tirar a demanda de Em andamento, informe as horas trabalhadas ' +
                                  '(horas_realizadas maior que zero) nesta mesma chamada.' }, 400, headers);
          }
          const antesDaEtapa = Object.assign({}, m, { status_planejamento: etapaAntes });
          m.status_planejamento = e; mudou.push('etapa');
          // Voltou da area depois do fim da sprint: entra na atual, como atraso.
          if (rolaDevolvidaDaArea({ melhorias: [m], feriados: atual.feriados, sprints: atual.sprints },
                                  { melhorias: [{ id: m.id, status_planejamento: etapaAntes }] }).length) {
            mudou.push('sprint_po');
          }
          // Entregue numa sprint fechada e reaberta: "<sprint> fora do prazo" (marcaReabertaForaDoPrazo).
          const spAntesFp = m.sprint_po;
          if (marcaReabertaForaDoPrazo({ melhorias: [m] }, { melhorias: [antesDaEtapa], feriados: atual.feriados, sprints: atual.sprints },
                                       null, eu || '').length && m.sprint_po !== spAntesFp && !mudou.includes('sprint_po')) {
            mudou.push('sprint_po');
          }
        }
        /* ═══ AS DATAS DA TASK ══════════════════════════════════════════
         *
         * `inicio`  o dia em que o trabalho comecou
         * `entrega` o prazo combinado
         *
         * Formato `AAAA-MM-DD`, e string vazia LIMPA o campo. Sem o caminho de
         * limpar, uma data posta por engano so sairia pela tela — e quem
         * automatiza nao tem tela. E o mesmo raciocinio do `parent_id`.
         *
         * NAO E `concluido_em`. Concluir e do PM/PO, e a regra de "entrega do
         * mes" se ancora justamente nessa data: deixar a API escreve-la seria
         * deixar um script mover uma entrega de mes — inclusive de um mes ja
         * apresentado. Quem entrega usa `demanda-entregar`. */
        const eDataOuVazio = (v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(String(v));
        for (const campo of ['inicio', 'entrega']) {
          if (typeof body[campo] !== 'string') continue;
          const v = String(body[campo]).trim();
          if (!eDataOuVazio(v)) {
            return json({ error: campo,
                          detail: 'Data invalida em "' + campo + '". Use AAAA-MM-DD, ' +
                                  'ou "" para limpar.' }, 400, headers);
          }
          const antes = String(m[campo] || '');
          if (antes === v) continue;
          /* ═══ A MESMA TRAVA QUE AS TELAS OBEDECEM ══════════════════════
           *
           * A partir de `planejado` a data virou COMPROMISSO: esta no gantt, na
           * contagem de atrasadas e na conversa com a area. O `dev-publish` ja
           * reverte silenciosamente quem tenta move-la (`travaDatasComprometidas`),
           * e o comentario daquela regra registra que "a API ja recusava prazo".
           *
           * Abrir o campo sem a trava reabriria exatamente o furo que ela fechou,
           * so que por outra porta. Entao a API aceita o campo e aplica a MESMA
           * regra — e RECUSA em vez de reverter em silencio, porque quem chama
           * por API precisa saber que nao pegou.
           *
           * ETAPA DE ANTES, e nao a de agora: `etapa` e aplicada algumas linhas
           * acima, entao uma chamada que mande `etapa: "em_andamento"` junto com
           * a data ja chegaria aqui travada — e o caso de registrar "comecei
           * hoje" ao sair do planning e justamente o mais comum. */
          /* INCLUIR NAO E EDITAR, e e essa a linha que separa as duas.
           *
           * Decisao do Fernando: "caso a demanda nao tenha data, devera permitir
           * inclusao. Apenas edicao que nao podera."
           *
           * Ele esta certo sobre o que a trava protege. Ela existe para ninguem
           * MOVER um compromisso que ja esta no gantt, na contagem de atrasadas
           * e na conversa com a area. Campo VAZIO nao e compromisso nenhum: nao
           * ha o que desfazer, e preencher e completar o registro — que e
           * exatamente o que quem automatiza precisa fazer.
           *
           * LIMPAR CONTA COMO EDICAO. `entrega: ""` numa demanda que tem prazo
           * apaga o compromisso, e apagar e a forma mais completa de move-lo. */
          if (antes && ETAPAS_DATA_TRAVADA.includes(etapaAntes)) {
            return json({ error: 'data_comprometida',
                          detail: 'A partir de "planejado" a data ja combinada nao MUDA pela API: ' +
                                  'ela esta no gantt, na contagem de atrasadas e na conversa com a ' +
                                  'area. Esta demanda esta em "' + etapaAntes + '" e o campo "' +
                                  campo + '" ja vale ' + antes + '. Quem move e o PM/PO, na tela ' +
                                  'do Planejamento. (Campo VAZIO pode ser preenchido por aqui em ' +
                                  'qualquer etapa — o que nao pode e trocar o que ja foi combinado.)',
                          campo: campo, etapa: etapaAntes, valor_atual: antes,
                          editavel_em: ETAPAS_DEV.filter(e => !ETAPAS_DATA_TRAVADA.includes(e)) },
                        409, headers);
          }
          m[campo] = v; mudou.push(campo);
        }
        /* A ENTREGA NAO PODE SER ANTES DO INICIO, e a conferencia e sobre o
           estado FINAL — nao sobre o que veio no corpo. Mandar so `entrega`
           numa demanda que ja tem `inicio` e o caso comum, e checar so os
           campos enviados deixaria passar exatamente ele. Prazo anterior ao
           inicio faz o rateio de horas do deck devolver zero para a demanda
           inteira, sem erro nenhum aparecer. */
        if (m.inicio && m.entrega && String(m.entrega) < String(m.inicio)) {
          return json({ error: 'entrega',
                        detail: 'A entrega (' + m.entrega + ') ficaria antes do inicio (' +
                                m.inicio + ').' }, 400, headers);
        }

        if (typeof body.projeto_id === 'string') {
          const pid = body.projeto_id.trim();
          if (pid) {
            const p = (atual.projetos || []).find(x => x.id === pid);
            if (!p) return json({ error: 'projeto_id', detail: 'Projeto nao encontrado.' }, 400, headers);
            if (!projetoAprovado(p)) {
              return json({ error: 'projeto_nao_aprovado',
                            detail: 'O projeto "' + (p.nome || '') + '" ainda nao foi aprovado pelo PM/PO.' }, 409, headers);
            }
          }
          m.projeto_id = pid; mudou.push('projeto_id');
        }
        /* ═══ PENDURAR (OU SOLTAR) ESTA DEMANDA EM OUTRA ════════════════════
         *
         * String vazia SOLTA o vinculo, e e por isso que o teste e `typeof
         * string` e nao truthy: sem o caminho de soltar, um vinculo criado por
         * engano pela API so sairia pela tela — e quem automatiza nao tem tela.
         *
         * A ETAPA CONTINUA FORA desta lista e o vinculo entra: sao coisas
         * diferentes. Mudar etapa move a demanda no funil do PM/PO; dizer de
         * quem ela depende e descrever a realidade do trabalho, que e
         * exatamente o que o dev sabe e o PM/PO nao. */
        /* O TIPO DO ELO, que se troca SEM mexer no pai. "Isto na verdade trava"
           (ou o contrario) e a correcao mais provavel depois de pendurar em
           lote, e sem este caminho ela exigiria soltar e pendurar de novo — o
           que apaga e recria o rastro do vinculo no historico. */
        const vincPedido = String(body.vinculo || '').trim().toLowerCase();
        if (vincPedido && ![VIN_PARTE, VIN_DEPENDENCIA].includes(vincPedido)) {
          return json({ error: 'vinculo',
                        detail: 'vinculo aceita "parte" (pendura na principal, nao trava) ' +
                                'ou "dependencia" (trava a principal ate ser concluida).',
                        aceitas: [VIN_PARTE, VIN_DEPENDENCIA] }, 400, headers);
        }
        if (typeof body.parent_id === 'string' || typeof body.depende_de === 'string') {
          const cru = String(body.parent_id !== undefined ? body.parent_id : body.depende_de).trim();
          if (!cru) {
            if (m.parent_id) { m.parent_id = ''; m.is_dependency = false; mudou.push('parent_id'); }
          } else {
            const novoPai = vinAchaPai(atual.melhorias || [], cru);
            if (!novoPai) {
              return json({ error: 'parent_id',
                            detail: 'Nao encontrei a demanda principal "' + cru.slice(0, 40) +
                                    '". Informe o codigo (AX-042) ou o id de uma demanda viva.' }, 400, headers);
            }
            /* O CICLO E RECUSADO, E A TELA NUNCA PRECISOU DESTA GUARDA. Ela cria
               o filho do zero, e o que acabou de nascer nao pode ser ancestral de
               ninguem. Aqui o vinculo muda numa demanda que ja existe: "A depende
               de B, B depende de A" e uma chamada de distancia, e o par sumiria
               das duas pontas — nenhuma das duas e raiz, e nenhuma esta na arvore
               de mais ninguem. */
            if (vinCriaCiclo(atual.melhorias || [], m.id, novoPai.id)) {
              return json({ error: 'ciclo',
                            detail: novoPai.id === m.id
                              ? 'Uma demanda nao pode depender de si mesma.'
                              : 'Isso fecharia um ciclo: ' + (novoPai.codigo || novoPai.id) +
                                ' ja depende (direta ou indiretamente) de ' + (m.codigo || m.id) + '.' },
                          409, headers);
            }
            /* O TIPO ANTIGO E LIDO ANTES DE MEXER NO PAI. `vinTipo` depende de
               `parent_id`, e lido depois ele ja seria o tipo do elo novo — a
               demanda que nao tinha pai nenhum "manteria" um tipo que nunca
               teve. */
            const tipoAntes = vinTipo(m);
            if (String(m.parent_id || '') !== String(novoPai.id)) {
              m.parent_id = novoPai.id; mudou.push('parent_id');
            }
            /* O TIPO SE MANTEM quando nao for dito e ja houver elo; quando o elo
               nasce aqui, o padrao e o mesmo de `demanda-nova`: "parte". Ninguem
               ganha uma trava que nao pediu. */
            const querDep = (vincPedido || tipoAntes || VIN_PARTE) === VIN_DEPENDENCIA;
            if (!!m.is_dependency !== querDep) {
              m.is_dependency = querDep; mudou.push('is_dependency');
            }
          }
        } else if (vincPedido) {
          /* TROCAR SO O TIPO, com o pai onde esta. */
          if (!String(m.parent_id || '')) {
            return json({ error: 'vinculo',
                          detail: 'Esta demanda nao esta vinculada a nenhuma outra. ' +
                                  'Informe "parent_id" junto para criar o vinculo.' }, 400, headers);
          }
          const querDep = (vincPedido === VIN_DEPENDENCIA);
          if (!!m.is_dependency !== querDep) {
            m.is_dependency = querDep; mudou.push('is_dependency');
          }
        }
        if (!mudou.length) {
          return json({ error: 'nada_a_mudar',
                        detail: 'Informe ao menos um campo: resumo_entrega, implementacao, descricao, observacao, ' +
                                'link_issue, link_pr, link_milestone, links, anexos, horas_realizadas, ' +
                                'inicio, entrega, etapa, projeto_id ou parent_id.' }, 400, headers);
        }
        msg = 'chore: ' + (m.codigo || m.id) + ' atualizada por ' + (eu || 'api') +
              ' (' + mudou.join(', ') + ')';
      }

      if (body.action === 'demanda-entregar') {
        /* ENTREGAR DO BACKLOG TAMBEM PULA A PLANNING (30/12/2026): sem isto a
           entrega pela API seria a volta por fora da trava. */
        const antesDaHora = alocacaoSemSprint(
          { melhorias: [Object.assign({}, m, { status_planejamento: HOMOLOG_AREA })] },
          { melhorias: [m] }, 'dev', undefined, ehDonoDaSprint(ident)).filter(p => p.motivo === 'produto');
        if (antesDaHora.length) {
          return json({ error: 'fora_da_sprint', codigos: [m.codigo || m.id], detail: detalheDaAlocacao(antesDaHora) }, 403, headers);
        }
        // Mesmas exigencias da tela, e nao por simetria: sem o texto o PM/PO nao
        // tem o que validar, e sem horas o relatorio do comitê sai furado.
        const impl = limpaTexto(body.implementacao, 4000) || String(m.implementacao || '').trim();
        if (!impl) {
          return json({ error: 'implementacao',
                        detail: 'Descreva o que foi implementado: e o texto que o PM/PO le para validar.' }, 400, headers);
        }
        const h = body.horas_realizadas !== undefined
          ? Number(body.horas_realizadas) : Number(m.horas_realizadas);
        if (!Number.isFinite(h) || h <= 0) {
          return json({ error: 'horas_realizadas',
                        detail: 'Informe as horas de desenvolvimento (maior que zero).' }, 400, headers);
        }
        if (typeof body.link_externo === 'string' && body.link_externo.trim()) {
          const u = limpaTexto(body.link_externo, 500);
          if (!/^https?:\/\//i.test(u)) {
            return json({ error: 'link_externo',
                          detail: 'O link deve comecar com http:// ou https://.' }, 400, headers);
          }
          m.link_externo = u;
        }
        const errLinkE = aplicaLinksGh(m, body, null);
        if (errLinkE) return json({ error: errLinkE.campo, detail: errLinkE.detail }, 400, headers);
        /* O RESUMO E EXIGIDO QUANDO A ENTREGA VAI A ANALISE QA (29/12/2026, pedido
           do Fernando: "via interface ou API") — ver `faltaTextoParaQa`, conferido
           logo abaixo, com o destino ja decidido. Vale o que ja esta gravado no
           card. Na entrega que vai a area ou ao PM/PO (fix) ele segue opcional. */
        if (typeof body.resumo_entrega === 'string') {
          m.resumo_entrega = limpaTexto(body.resumo_entrega, 300);
        }
        m.implementacao = impl;
        m.horas_realizadas = h;
        /* ═══ ENTREGAR AGORA CAI NA VALIDACAO DA AREA ═══════════════════════
         *
         * Esta rota punha a demanda em `validacao` direto, e era a porta dos
         * fundos do fluxo novo: a automacao que entrega por script pularia a
         * homologacao inteira, que e justamente o que ela passou a existir
         * para garantir.
         *
         * O DESTINO MUDA, A CHAMADA NAO. Exigir um campo novo aqui
         * transformaria toda chamada existente em 400 no minuto do deploy —
         * a integracao vive fora deste repositorio, e o primeiro aviso seria
         * uma entrega que nao entrou. Entao ela continua entregando: o que
         * muda e ONDE a demanda para.
         *
         *   evolucao                      -> Validacao da area (a area homologa)
         *   sustentacao sem registro      -> Validacao da area (pode homologar)
         *   sustentacao COM `homologacao` -> PM/PO direto, como ela permite
         *
         * SEM SOLICITANTE NAO DA PARA ENTRAR NA AREA: e ele quem homologa, e o
         * contador de cinco dias correria para ninguem. Aqui a recusa e
         * legitima e diz o campo que falta. */
        const regEntrega = homologRegistro(body.homologacao) ||
                           homologRegistro(m);
        if (regEntrega && regEntrega.ok) m.homologacao = regEntrega;
        const vaiDireto = !homologEhEvolucao(m) && !!(regEntrega && regEntrega.ok);
        // NA ESTEIRA DE QA (EP-035) o destino e o do tipo: Analise QA, area ou PM/PO.
        const destinoQa = esteiraQaVale(m) ? destinoDaEntregaQa(m) : '';
        const faltaTx = destinoQa === ETAPA_QA ? faltaTextoParaQa(m) : null;
        if (faltaTx) return json({ error: faltaTx.campo, detail: faltaTx.motivo }, 400, headers);
        if ((destinoQa ? destinoQa === HOMOLOG_AREA : !vaiDireto) && !String(m.solicitante || '').trim()) {
          return json({ error: 'solicitante',
                        detail: 'Informe o solicitante antes de entregar: e ele quem ' +
                                'homologa na Validacao da area. Use `demanda-atualizar` ' +
                                'com `solicitante`, ou mande `homologacao` se a entrega ' +
                                'ja foi validada.' }, 400, headers);
        }
        m.status_planejamento = destinoQa || (vaiDireto ? 'validacao' : HOMOLOG_AREA);
        m.status = 'iniciada';
        // SEMPRE atualiza, e nao so na primeira vez: se a validacao reprovou e o
        // dev entregou de novo, e a ENTREGA QUE PASSOU que encerra o prazo. Manter
        // a data da primeira ida faria uma demanda reprovada aparecer no prazo.
        m.entregue_em = new Date().toISOString();
        /* O CARIMBO DA AREA NASCE AQUI, e nao no `carimbaAreaValidacao` — ele
           so roda nas rotas de publicacao, e esta nao passa por la. Sem o
           carimbo, o contador de cinco dias nunca comecaria para o que foi
           entregue por script, e a cobranca de homologacao jamais apareceria.
           SO QUANDO ENTRA DE FATO: entrega de sustentacao ja validada vai
           direto ao PM/PO e nao tem dia na area para contar. */
        if (m.status_planejamento === HOMOLOG_AREA && !m.validacao_area_em) {
          m.validacao_area_em = hojeBR();
        }
        // A primeira ida para validacao, uma vez so — ver `carimbaAreaValidacao`.
        if (!/^\d{4}-\d{2}-\d{2}/.test(String(m.primeira_validacao_em || ''))) {
          m.primeira_validacao_em = hojeBR();
        }
        // NAO grava concluido_em: quem entrega nao conclui. A data nasce na
        // aprovacao do PM/PO.
        mudou.push(vaiDireto ? 'entregue para validacao' : 'entregue para a homologacao da area');
        msg = 'chore: ' + (m.codigo || m.id) +
              (vaiDireto ? ' entregue para validacao por ' : ' entregue para a area por ') +
              (eu || 'api');
      }

      /* ═══ HOMOLOGACAO PELA EVIDENCIA DO USUARIO (10/12/2026) ═══════════════
       *
       * "Implemente no product-gate aprovacao automatica caso tenha anexado
       *  evidencias da aprovacao do usuario (email validado, conversa de whats)."
       *
       * O product-gate le o anexo e decide (ADR 0006 de la); aqui so se grava,
       * com as travas de sempre. SO O PM/PO (a conta do product-gate e admin):
       * homologar em nome do usuario nao e gesto de dev.
       *
       * A homologacao guarda o anexo usado como prova (`evidencia`). Com
       * `avancar`, a demanda sai da Validacao da area para a Validacao PM/PO —
       * mas so se as travas deixarem: dependencia aberta e codigo fora da main
       * seguram, e ai a homologacao fica gravada e o motivo volta na resposta,
       * para o product-gate dizer ao dev o que falta. Concluir continua fora. */
      if (body.action === 'demanda-homologar') {
        if (!ehAdm) {
          return json({ error: 'papel', detail: 'Registrar homologacao pela API e do PM/PO (a conta do product-gate).' }, 403, headers);
        }
        if (![HOMOLOG_AREA, 'validacao'].includes(etapaAtual)) {
          return json({ error: 'etapa', detail: 'So se homologa na Validacao da area ou na Validacao PM/PO.' }, 409, headers);
        }
        const hb = (body.homologacao && typeof body.homologacao === 'object') ? body.homologacao : {};
        const quemH = limpaTexto(hb.quem, 120);
        if (!quemH) {
          return json({ error: 'homologacao', detail: 'Informe "homologacao.quem": quem aprovou a entrega.' }, 400, headers);
        }
        const evH = (hb.evidencia && typeof hb.evidencia === 'object')
          ? { anexo: limpaTexto(hb.evidencia.anexo, 200), canal: limpaTexto(hb.evidencia.canal, 30) } : null;
        if (!evH || !evH.anexo) {
          return json({ error: 'evidencia', detail: 'Informe "homologacao.evidencia.anexo": o anexo do card que prova o aceite.' }, 400, headers);
        }
        if (!(m.anexos || []).some(a => a && String(a.nome || '') === evH.anexo)) {
          return json({ error: 'evidencia', detail: 'O anexo "' + evH.anexo + '" nao esta no card.' }, 400, headers);
        }
        m.homologacao = { quem: quemH, em: new Date().toISOString(), ok: true,
                          obs: limpaTexto(hb.obs, 300), evidencia: evH, por: eu || 'product-gate' };
        mudou.push('homologacao');
        /* A conta do product-gate e a automacao do PRODUTO: na area, o registro
           dela e a validacao (22/12/2026). No PM/PO nao — la ja nao se valida. */
        if (etapaAtual === HOMOLOG_AREA && !areaValidada(m)) {
          m.area_validada = { por: eu || 'Product Gate', login: '', papel: 'produto', em: new Date().toISOString(),
                              texto: limpaTexto(hb.obs, 1000) || '', evidencias: [], anexo: evH.anexo };
          mudou.push('area_validada');
        }
        let avancou = false, motivoAv = '';
        if (body.avancar === true && etapaAtual === HOMOLOG_AREA) {
          const abertasH = vinAbertos(atual.melhorias, m.id);
          if (abertasH.length) {
            motivoAv = 'a dependência ' + (abertasH[0].codigo || abertasH[0].titulo || '') + ' ainda está aberta';
          } else {
            m.status_planejamento = 'validacao';
            m.status = 'iniciada';
            const tg = await travaGit(env, atual, base);
            if (tg.erro) motivoAv = 'não foi possível conferir o GitHub agora; a próxima rodada tenta de novo';
            else if (tg.presos && tg.presos.length) {
              motivoAv = tg.presos[0].falta === 'main'
                ? 'o código ainda não foi mergeado na main (a Validação PM/PO pede o merge)'
                : 'não achei branch nem PR com o código da demanda';
            }
            if (motivoAv) m.status_planejamento = HOMOLOG_AREA;
            else { avancou = true; mudou.push('enviada para validacao'); }
          }
        }
        homologResp = { avancou, motivo: motivoAv };
        msg = 'chore: ' + (m.codigo || m.id) + ' homologada pela evidencia' +
              (avancou ? ' e enviada ao PM/PO' : '') + ' por ' + (eu || 'api');
      }

      /* ═══ A POS-CONDICAO DA CONCLUIDA ═══════════════════════════════════
       *
       * Vale para TODO campo do objeto — inclusive os que ainda nao existem no
       * dia em que isto foi escrito. E a razao de a guarda estar aqui embaixo, e
       * nao espalhada em cada setter.
       *
       * VAZIO E: ausente, null, "", lista sem itens — e ZERO. O zero entra
       * porque neste sistema `horas_realizadas: 0` significa "nao lancado", e
       * nao "levou zero hora": o proprio `demanda-entregar`, algumas linhas
       * acima, recusa `h <= 0` como se o campo nao tivesse vindo. Deixar o zero
       * de fora recriaria, num campo vizinho, exatamente o problema que este
       * conserto veio resolver.
       *
       * `false` NAO E VAZIO. `is_dependency: false` e um fato gravado — "este
       * vinculo e parte, nao trava" —, e nao a ausencia de um.
       *
       * E A RECUSA E TOTAL: ou a chamada inteira passa, ou nada e gravado. Meia
       * atualizacao numa demanda fechada e pior que erro nenhum. */
      if (retratoConcluida) {
        const vazioApi = (v) => v === undefined || v === null || v === '' || v === 0 ||
                                (Array.isArray(v) && v.length === 0);
        const alterados = [];
        for (const campo of Object.keys(retratoConcluida)) {
          const valorAntes = retratoConcluida[campo];
          if (vazioApi(valorAntes)) continue;
          if (JSON.stringify(valorAntes) === JSON.stringify(m[campo])) continue;
          alterados.push({ campo: campo, valor_atual: valorAntes,
                           valor_enviado: m[campo] === undefined ? null : m[campo] });
        }
        if (alterados.length) {
          return json({ error: 'concluida_alterada',
                        detail: 'Esta demanda ja foi concluida e validada pelo PM/PO. Campo que ja ' +
                                'tem valor nao muda mais por aqui: quem corrige e o PM/PO, na tela. ' +
                                'Campo VAZIO pode ser preenchido normalmente — e para isso que a ' +
                                'chamada existe. Nada foi gravado.',
                        campos: alterados.map(x => x.campo),
                        alteracoes: alterados }, 409, headers);
        }
      }

      normalizaEstados(atual);
      // A ESTEIRA DE QA (EP-035): a API segue o mesmo caminho das telas.
      const qaApi = recusaMovimentosQa(travaMovimentosQa(atual, base, ident, ident.papel, eu || ident.papel), headers);
      if (qaApi) return qaApi;
      travaQaManual(atual, base, ident, ident.papel, eu || ident.papel, await contasQaAtivas(env), _histFila);
      // A ENTREGA SO COM O CODIGO NO GIT (ver TRAVA_GIT_ORG). Antes da promocao
      // automatica da area, para nao cobrar de quem chamou o que ele nao moveu.
      // (Os campos do git nao estao na lista de setters da API: so o servidor os escreve.)
      const gitApi = recusaTravaGit(await travaGit(env, atual, base), headers);
      if (gitApi) return gitApi;
      registraHistorico(atual, base, eu || ident.papel, 'api');
      atribuiCodigos(atual);
      corrigeProjetoInvalido(atual);
      await conferirGitDasVencidas(env, atual);   // a vencida sem main volta ao dev
      promoveAreaVencida(atual);   // 5 dias uteis na area: segue para o PM/PO (toda gravacao)
      await esteiraQaAtribui(env, atual, _histFila);   // esteira de QA: quem testa (EP-035)
      carimbaCasoDeUso(atual);   // entrou em Em aprovacao de requisitos: abre o caso de uso
      tiraInicioDoBacklog(atual);   // voltou ao Backlog: sem data de inicio
      marcaDadosBiPorTema(atual);   // tema de dados: flag Dados/BI
      atual.atualizado_em = new Date().toISOString();
      const put = await gh('contents/' + FILE_PATH, {
        method: 'PUT',
        body: JSON.stringify({ message: msg, content: toB64(textoDaBase(atual)), sha: file.sha }),
      });
      if (!put.ok) {
        const t = await put.text();
        return json({ error: 'Falha ao salvar', detail: t.slice(0, 200) }, 502, headers);
      }
      return json({ ok: true, alterado: mudou, ...(homologResp || {}),
                    demanda: devVisao((atual.melhorias || []).find(x => x.id === alvo.id) || m,
                                      atual.temas || [], atual.melhorias || []) }, 200, headers);
    }

    /* ─── A JUSTIFICATIVA DA ENTREGA SEM CODIGO NO GIT (07/12/2026) ──────────
       "Aceitar justificativa do dev, mas o fluxo de aprovacao seguira do
       produto." O dev (ou quem entrega) escreve por que nao ha codigo no git;
       a area de produto (`ehDonoDaSprint`) aprova ou recusa. Aprovada, a
       `travaGit` deixa a demanda andar sem branch e sem main. Recusada, o dev
       le o motivo e pode justificar de novo — a anterior vai para o historico.
       Quem escreve vem da SESSAO, nunca do corpo. */
    if (body.action === 'git-justificar' || body.action === 'git-justificativa-decidir') {
      const decidirJ = body.action === 'git-justificativa-decidir';
      /* O QA TAMBEM DECIDE (EP-035): com a esteira de QA ligada, a conta com a
         marca de QA aprova ou recusa a justificativa, como a area de produto —
         menos no card em que ela e o dev (segregacao, conferida no card). */
      const permJ = await exigePapel(env, body, decidirJ ? (ESTEIRA_QA_LIGADA ? ['consulta', 'dev', 'analista', 'admin'] : ['admin'])
                                                         : ['dev', 'admin', 'analista'], headers);
      if (permJ.recusa) return permJ.recusa;
      const identJ = permJ.ident;
      const qaDecideJ = decidirJ && !ehDonoDaSprint(identJ) && ESTEIRA_QA_LIGADA && !!(identJ.usuario && identJ.usuario.qa);
      if (decidirJ && !ehDonoDaSprint(identJ) && !qaDecideJ) {
        return json({ error: 'sem_permissao', detail: 'Quem aprova ou recusa a justificativa é a área de produto ou o QA.' }, 403, headers);
      }
      const quemJ = (identJ.usuario && (identJ.usuario.nome_demandas || identJ.usuario.nome)) || (decidirJ ? 'PM/PO' : 'dev');
      const textoJ = limpaTexto(decidirJ ? body.motivo : body.texto, 1000) || '';
      const decisaoJ = String(body.decisao || '');
      if (!decidirJ && textoJ.length < 20) {
        return json({ error: 'texto', detail: 'Escreva a justificativa (pelo menos 20 caracteres): por que esta entrega não tem código no git.' }, 400, headers);
      }
      if (decidirJ && !['aprovar', 'recusar'].includes(decisaoJ)) {
        return json({ error: 'decisao', detail: 'Use "decisao": "aprovar" ou "recusar".' }, 400, headers);
      }
      if (decidirJ && decisaoJ === 'recusar' && !textoJ) {
        return json({ error: 'motivo', detail: 'Diga o motivo da recusa: é o que o dev lê.' }, 400, headers);
      }
      /* RELE E REAPLICA QUANDO OUTRA TELA GRAVOU NO MEIO (09/12/2026).
         A base inteira e um arquivo so, e o PUT leva o `sha` lido no comeco.
         Se outra gravacao entrou entre a leitura e o PUT, o GitHub recusa
         ("is at X but expected Y") e a tela mostrava esse texto cru — aprovar
         ou justificar so passava no segundo clique. Agora a rota rele a base,
         confere tudo de novo (a justificativa pode ter sido decidida por outra
         pessoa nesse meio-tempo) e grava. */
      const buscaJ = buscaUmaVez();
      for (let tentJ = 0; ; tentJ++) {
        const metaJ = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
        if (!metaJ.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const fileJ = await metaJ.json();
        const rawJ = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
          { headers: { Accept: 'application/vnd.github.raw' } });
        if (!rawJ.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const atualJ = JSON.parse(await rawJ.text());
        const baseJ = JSON.parse(JSON.stringify(atualJ));
        const codJ = String(body.codigo || '').trim().toUpperCase();
        const alvoJ = (atualJ.melhorias || []).find(x => x && ((body.id && x.id === body.id) ||
                                                               (codJ && String(x.codigo || '').toUpperCase() === codJ)));
        if (!alvoJ) return json({ error: 'nao_encontrada' }, 404, headers);
        if (qaDecideJ && ehDevDoCard(identJ, alvoJ)) {
          return json({ error: 'segregacao', detail: 'Você é o dev deste card: a justificativa é decidida por outro QA ou pela área de produto.' }, 403, headers);
        }
        const jAtual = alvoJ.git_justificativa && typeof alvoJ.git_justificativa === 'object' ? alvoJ.git_justificativa : null;
        const hojeJ = hojeBR();
        let devolvidoJ = false;
        if (!decidirJ) {
          if (jAtual && jAtual.status === 'aprovada') {
            return json({ error: 'ja_aprovada', detail: 'A justificativa desta demanda já foi aprovada pela área de produto.' }, 409, headers);
          }
          const histJ = (jAtual && Array.isArray(jAtual.anteriores) ? jAtual.anteriores : [])
            .concat(jAtual && jAtual.texto ? [{ texto: jAtual.texto, por: jAtual.por, em: jAtual.em, status: jAtual.status,
                                                 decidido_por: jAtual.decidido_por || '', motivo: jAtual.motivo || '' }] : [])
            .slice(-10);
          alvoJ.git_justificativa = { status: 'pendente', texto: textoJ, por: quemJ, em: hojeJ,
                                      decidido_por: '', decidido_em: '', motivo: '', anteriores: histJ };
        } else {
          if (!jAtual || jAtual.status !== 'pendente') {
            return json({ error: 'sem_justificativa_pendente', detail: 'Não há justificativa esperando decisão nesta demanda.' }, 409, headers);
          }
          jAtual.status = decisaoJ === 'aprovar' ? 'aprovada' : 'recusada';
          jAtual.decidido_por = quemJ + (qaDecideJ ? ' (QA)' : ''); jAtual.decidido_em = hojeJ; jAtual.motivo = textoJ;
          if (jAtual.status === 'aprovada') delete alvoJ.git_pendencia;
          /* RECUSADA NA ETAPA DO QA, VOLTA AO DEV (22/12/2026): Em andamento, com o
             motivo, contada como devolucao — pela mesma conferencia da esteira
             (`travaMovimentosQa`), que fecha a passagem e escreve a trilha. */
          if (jAtual.status === 'recusada' && esteiraQaVale(alvoJ) && QA_ETAPAS_DEVOLVE_JUSTIFICATIVA.includes(String(alvoJ.status_planejamento || ''))) {
            const etapaJ = alvoJ.status_planejamento, statusJ = alvoJ.status;
            alvoJ.status_planejamento = 'em_andamento'; alvoJ.status = 'iniciada';
            alvoJ.qa_motivo = 'Justificativa sem código no git recusada: ' + textoJ;
            const recJ = travaMovimentosQa({ melhorias: [alvoJ] }, baseJ, identJ, identJ.papel, quemJ);
            if (recJ.length) { alvoJ.status_planejamento = etapaJ; alvoJ.status = statusJ; }
            else devolvidoJ = true;
          }
        }
        normalizaEstados(atualJ);
        registraHistorico(atualJ, baseJ, quemJ, 'api');
        atribuiCodigos(atualJ);
        corrigeProjetoInvalido(atualJ);
        await conferirGitDasVencidas(env, atualJ, buscaJ);
        promoveAreaVencida(atualJ);   // 5 dias uteis na area: segue para o PM/PO (toda gravacao)
        await esteiraQaAtribui(env, atualJ, _histFila);   // esteira de QA: quem testa (EP-035)
        carimbaCasoDeUso(atualJ);   // entrou em Em aprovacao de requisitos: abre o caso de uso
        tiraInicioDoBacklog(atualJ);   // voltou ao Backlog: sem data de inicio
        marcaDadosBiPorTema(atualJ);   // tema de dados: flag Dados/BI
        atualJ.atualizado_em = new Date().toISOString();
        const msgJ = 'chore: ' + (alvoJ.codigo || alvoJ.id) + (decidirJ
          ? ' justificativa sem codigo no git ' + (decisaoJ === 'aprovar' ? 'aprovada' : 'recusada') + ' por ' + quemJ
          : ' justificativa sem codigo no git registrada por ' + quemJ);
        const putJ = await gravaComRemescla(gh, atualJ, baseJ, fileJ.sha, msgJ, textoDaBase, true);
        if (!putJ.ok) {
          if (putJ.conflito && tentJ < GRAVA_TENTATIVAS - 1) { esvaziaFila(_histFila); continue; }   // a mesma demanda mudou: rele e reaplica
          return json({ error: 'Falha ao salvar', detail: putJ.detalhe }, 502, headers);
        }
        // Justificativa nova espera o produto: vira aviso (a decisao nao).
        if (!decidirJ) (_histFila.avisos = _histFila.avisos || []).push({ tipo: 'justificativa_git', id: alvoJ.id, codigo: alvoJ.codigo || '', quem: quemJ });
        return json({ ok: true, codigo: alvoJ.codigo || '', git_justificativa: alvoJ.git_justificativa, devolvido: devolvidoJ }, 200, headers);
      }
    }

    /* ─── O MOVIMENTO DO QA (EP-035, AX-2651) ──────────────────────────────
       O QA isolado nao tem papel de trabalho (consulta) e nao grava pela tela do
       dev: os passos dele vem por aqui, um card por vez, com as mesmas travas
       das outras portas (caminho do tipo, segregacao, homologacao, git, horas,
       assinaturas do spike). Tambem e por aqui que ele registra o aceite do
       solicitante na Validacao da area (`homologacao`). Quem move vem da SESSAO. */
    /* ─── VALIDAR NA VALIDACAO DA AREA (22/12/2026) ─────────────────────────
       "A partir de agora validacao da area so marca como validado o QA, ou
       produto." Um clique: grava `area_validada` (quem clicou, texto e
       evidencias, os dois opcionais), o aceite (`homologacao`, que as travas de
       sempre leem) e envia ao PM/PO. Quem valida vem da SESSAO; o dev do card
       nao valida a propria entrega. Validado, o card pode ir para producao. */
    if (body.action === 'validar-area') {
      const permV = await exigePapel(env, body, ['consulta', 'dev', 'analista', 'admin'], headers);
      if (permV.recusa) return permV.recusa;
      const identV = permV.ident;
      const uV = identV.usuario || {};
      if (!uV.qa && !uV.area_produto) {
        return json({ error: 'sem_permissao', detail: 'Validar na Validação da área é do QA ou do time de produto (marca na conta).' }, 403, headers);
      }
      const quemV = nomeNaDemanda(identV) || String(uV.nome || uV.login || '').trim();
      if (!quemV) return json({ error: 'sem_permissao', detail: 'Sua conta precisa de nome para assinar a validação.' }, 403, headers);
      const textoV = limpaTexto(body.texto, 1000) || '';
      const evidV = evidenciasValidas(body.evidencias);
      const buscaV = buscaUmaVez();
      for (let tentV = 0; ; tentV++) {
        const metaV = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
        if (!metaV.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const fileV = await metaV.json();
        const rawV = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
          { headers: { Accept: 'application/vnd.github.raw' } });
        if (!rawV.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const atualV = JSON.parse(await rawV.text());
        const baseV = JSON.parse(JSON.stringify(atualV));
        const codV = String(body.codigo || '').trim().toUpperCase();
        const alvoV = (atualV.melhorias || []).find(x => x && !x.mesclado_em && ((body.id && x.id === body.id) ||
                                                               (codV && String(x.codigo || '').toUpperCase() === codV)));
        if (!alvoV) return json({ error: 'nao_encontrada' }, 404, headers);
        if (String(alvoV.status_planejamento || '') !== HOMOLOG_AREA) {
          return json({ error: 'etapa', detail: 'Só se valida o card que está na Validação da área.' }, 409, headers);
        }
        if (areaValidada(alvoV)) {
          return json({ error: 'ja_validado', detail: 'Já validado por ' + alvoV.area_validada.por + '.' }, 409, headers);
        }
        if (ehDevDoCard(identV, alvoV)) {
          return json({ error: 'segregacao', detail: 'Você é o dev deste card: a validação dele é de outra pessoa (QA ou produto).' }, 403, headers);
        }
        const agoraV = new Date().toISOString();
        alvoV.area_validada = { por: quemV.slice(0, 120), login: String(uV.login || '').slice(0, 60),
                                papel: uV.qa ? 'qa' : 'produto', em: agoraV, texto: textoV, evidencias: evidV };
        alvoV.homologacao = { quem: quemV.slice(0, 120), em: agoraV, ok: true, obs: textoV.slice(0, 300), por: quemV.slice(0, 120) };
        alvoV.status_planejamento = 'validacao';
        alvoV.status = SP_PARA_STATUS.validacao;
        // A esteira registra o passo (trilha e passagem) com o texto e as evidencias.
        alvoV.qa_motivo = ''; alvoV.qa_roteiro = textoV; alvoV.qa_evidencias = evidV;
        const recV = recusaMovimentosQa(travaMovimentosQa(atualV, baseV, identV, identV.papel, quemV, { validadoArea: alvoV.id }), headers);
        if (recV) return recV;
        // Fora da esteira (card de antes dela) a evidencia tambem vai para os anexos.
        if (evidV.length && !esteiraQaVale(baseV.melhorias.find(x => x && x.id === alvoV.id))) {
          const jaV = new Set((alvoV.anexos || []).map(x => x && x.chave));
          alvoV.anexos = (alvoV.anexos || []).concat(evidV.filter(e => !jaV.has(e.chave)).map(e => ({ nome: 'Evidência validação · ' + e.nome, tipo: e.tipo, chave: e.chave })));
        }
        delete alvoV.qa_motivo; delete alvoV.qa_roteiro; delete alvoV.qa_evidencias;
        const homV = entrandoSemHomologacao(atualV, baseV);
        if (homV.length) {
          return json({ error: 'homologacao', campo: homV[0].campo, detail: homV.map(x => x.codigo + ': ' + x.motivo).join(' | ') }, 400, headers);
        }
        // O QA (ou o produto) nao e barrado pelo git: aprova a justificativa pendente ou leva a pendencia.
        const libV = liberaGitDoQa(await travaGit(env, atualV, baseV, buscaV), atualV, quemV, hojeBR());
        const gitV = recusaTravaGit(libV.res, headers);
        if (gitV) return gitV;
        normalizaEstados(atualV);
        registraHistorico(atualV, baseV, quemV, 'api');
        atribuiCodigos(atualV);
        corrigeProjetoInvalido(atualV);
        await conferirGitDasVencidas(env, atualV, buscaV);
        promoveAreaVencida(atualV);
        await esteiraQaAtribui(env, atualV, _histFila);
        carimbaCasoDeUso(atualV);
        tiraInicioDoBacklog(atualV);
        marcaDadosBiPorTema(atualV);
        atualV.atualizado_em = new Date().toISOString();
        const putV = await gravaComRemescla(gh, atualV, baseV, fileV.sha, 'chore: ' + (alvoV.codigo || alvoV.id) + ' validado na area por ' + quemV, textoDaBase, true);
        if (!putV.ok) {
          if (putV.conflito && tentV < GRAVA_TENTATIVAS - 1) { esvaziaFila(_histFila); continue; }   // a mesma demanda mudou: rele e reaplica
          return json({ error: 'Falha ao salvar', detail: putV.detalhe }, 502, headers);
        }
        return json({ ok: true, codigo: alvoV.codigo || '', etapa: alvoV.status_planejamento, area_validada: alvoV.area_validada,
                     git_liberado: libV.liberadas }, 200, headers);
      }
    }

    /* O QA PAUSA E RETOMA DIRETO (23/12/2026): "Permita QA pausar e despausar
       sem precisar de alcada de aprovacao. Pausou, para na hora." A conta com a
       marca QA pausa como o PM/PO (`pausarComoAdm`, pausa.js): nasce aprovada,
       em nome dela, com a justificativa obrigatoria de sempre. Se havia um
       pedido do dev esperando, a pausa vale desde o pedido (a mesma regra da
       aprovacao). Retomar empurra a entrega pelos dias parados, como na tela.
       O dev do card nao usa este atalho no proprio card: ele pede, como sempre. */
    if (body.action === 'qa-pausa') {
      const permP = await exigePapel(env, body, ['consulta', 'dev', 'analista', 'admin'], headers);
      if (permP.recusa) return permP.recusa;
      const identP = permP.ident;
      const uP = identP.usuario || {};
      if (!uP.qa && identP.papel !== 'admin') {
        return json({ error: 'sem_permissao', detail: 'Pausar direto por aqui é do QA (marca QA na conta) ou do PM/PO.' }, 403, headers);
      }
      const quemP = nomeNaDemanda(identP) || String(uP.nome || uP.login || '').trim();
      if (!quemP) return json({ error: 'sem_permissao', detail: 'Sua conta precisa de nome para assinar a pausa.' }, 403, headers);
      const opP = String(body.op || '').trim();
      if (opP !== 'pausar' && opP !== 'retomar') return json({ error: 'op', detail: 'Informe pausar ou retomar.' }, 400, headers);
      const motivoP = limpaTexto(body.motivo, 1000) || '';
      if (opP === 'pausar') {
        const ruimP = pausaMotivoRuim(motivoP);
        if (ruimP) return json({ error: 'motivo', campo: 'motivo', detail: ruimP }, 400, headers);
      }
      const tercNomeP = limpaTexto(body.terceiro, 80) || '';
      const tercP = tercNomeP ? { nome: tercNomeP, contato: limpaTexto(body.contato, 120) || '',
                                  retorno: pausaIso(body.retorno) } : null;
      for (let tentP = 0; ; tentP++) {
        const metaP = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
        if (!metaP.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const fileP = await metaP.json();
        const rawP = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
          { headers: { Accept: 'application/vnd.github.raw' } });
        if (!rawP.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const atualP = JSON.parse(await rawP.text());
        const baseP = JSON.parse(JSON.stringify(atualP));
        const codP = String(body.codigo || '').trim().toUpperCase();
        const alvoP = (atualP.melhorias || []).find(x => x && !x.mesclado_em && ((body.id && x.id === body.id) ||
                                                               (codP && String(x.codigo || '').toUpperCase() === codP)));
        if (!alvoP) return json({ error: 'nao_encontrada' }, 404, headers);
        if (identP.papel !== 'admin' && ehDevDoCard(identP, alvoP)) {
          return json({ error: 'segregacao', detail: 'Você é o dev deste card: no seu próprio card a pausa é pedida ao PM/PO.' }, 403, headers);
        }
        const etP = String(alvoP.status_planejamento || '');
        const hojeP = hojeBR();
        const pausadaP = !!pausaIso(alvoP.pausado_em);
        let msgP = '';
        if (opP === 'pausar') {
          if (etP === 'concluido' || etP === 'negada') {
            return json({ error: 'etapa', detail: 'Concluída ou negada não se pausa: não há prazo correndo.' }, 409, headers);
          }
          if (pausadaP) return json({ error: 'ja_pausada', detail: 'Esta demanda já está pausada.' }, 409, headers);
          const pedP = pausaPedidoDe(alvoP);
          const desdeP = pedP ? pedP.em : hojeP;
          alvoP.pausado_em = desdeP;
          alvoP.pausa_motivo = motivoP;
          alvoP.pausa_por = pedP ? pedP.por : quemP.slice(0, 120);
          alvoP.pausa_aprovada_por = quemP.slice(0, 120);
          alvoP.pausa_aprovada_em = hojeP;
          alvoP.pausa_terceiro = tercP;
          alvoP.pausa_pedido = null;
          msgP = 'pausada por ' + quemP + ' (QA)';
        } else {
          if (!pausadaP) return json({ error: 'nao_pausada', detail: 'A demanda não está pausada.' }, 409, headers);
          const deP = pausaIso(alvoP.pausado_em);
          const nDia = t => { const q = t.split('-'); return Date.UTC(+q[0], +q[1] - 1, +q[2]); };
          const diasP = hojeP >= deP ? Math.round((nDia(hojeP) - nDia(deP)) / 86400000) : 0;
          let entregaP = String(alvoP.entrega || '');
          if (/^\d{4}-\d{2}-\d{2}$/.test(entregaP) && diasP > 0) {
            entregaP = new Date(nDia(entregaP) + diasP * 86400000).toISOString().slice(0, 10);
          }
          const tP = alvoP.pausa_terceiro && typeof alvoP.pausa_terceiro === 'object' && alvoP.pausa_terceiro.nome ? alvoP.pausa_terceiro : null;
          alvoP.pausa_historico = (Array.isArray(alvoP.pausa_historico) ? alvoP.pausa_historico : []).concat([Object.assign(
            { de: deP, ate: hojeP, dias: diasP, motivo: alvoP.pausa_motivo || '', retomada_por: quemP.slice(0, 120) }, tP ? { terceiro: tP } : {})]);
          alvoP.pausa_dias = (Number(alvoP.pausa_dias) || 0) + diasP;
          alvoP.pausado_em = ''; alvoP.pausa_motivo = ''; alvoP.pausa_por = ''; alvoP.pausa_terceiro = null;
          alvoP.entrega = entregaP;
          msgP = 'retomada por ' + quemP + ' (QA), ' + diasP + ' dia(s) parada';
        }
        normalizaEstados(atualP);
        registraHistorico(atualP, baseP, quemP, 'api');
        atribuiCodigos(atualP);
        atualP.atualizado_em = new Date().toISOString();
        const putP = await gravaComRemescla(gh, atualP, baseP, fileP.sha, 'chore: ' + (alvoP.codigo || alvoP.id) + ' ' + msgP, textoDaBase, true);
        if (!putP.ok) {
          if (putP.conflito && tentP < GRAVA_TENTATIVAS - 1) { esvaziaFila(_histFila); continue; }   // a mesma demanda mudou: rele e reaplica
          return json({ error: 'Falha ao salvar', detail: putP.detalhe }, 502, headers);
        }
        try { await sincronizaAcompanhamentosDaPausa(gh, atualP.melhorias, hojeP); } catch (_) {}
        return json({ ok: true, codigo: alvoP.codigo || '', pausado_em: alvoP.pausado_em || '', entrega: alvoP.entrega || '' }, 200, headers);
      }
    }

    if (body.action === 'qa-mover') {
      const permQ = await exigePapel(env, body, ['consulta', 'dev', 'analista', 'admin'], headers);
      if (permQ.recusa) return permQ.recusa;
      const identQ = permQ.ident;
      if (!ESTEIRA_QA_LIGADA) {
        return json({ error: 'esteira_qa_desligada', detail: 'A esteira de QA ainda não está ligada.' }, 409, headers);
      }
      const uQ = identQ.usuario || {};
      if (!uQ.qa && identQ.papel !== 'admin') {
        return json({ error: 'sem_permissao', detail: 'Mover pela esteira de QA é do QA (marca QA na conta) ou do PM/PO.' }, 403, headers);
      }
      const quemQ = nomeNaDemanda(identQ) || 'QA';
      const paraQ = String(body.etapa || '').trim();
      const motivoQ = limpaTexto(body.motivo, 1000) || '';
      // `qa` troca quem testa (AX-2652); sem `etapa`, o card fica onde esta.
      const trocaQ = typeof body.qa === 'string';
      // `iniciar` marca o inicio do teste (AX-2653).
      const iniciaQ = body.iniciar === true;
      // `reprovar` (AX-2654): fix reprovado no Teste de Release.
      const reprovaQ = body.reprovar === true;
      // `parcial` (22/12/2026): aprovado parcialmente na Analise QA, com as tasks novas.
      const parcialQ = body.parcial === true;
      if (paraQ ? !SP_PARA_STATUS[paraQ] : !(trocaQ || iniciaQ || reprovaQ)) {
        return json({ error: 'etapa', detail: 'Informe a etapa de destino.' }, 400, headers);
      }
      const buscaQ = buscaUmaVez();
      for (let tentQ = 0; ; tentQ++) {
        const metaQ = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
        if (!metaQ.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const fileQ = await metaQ.json();
        const rawQ = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
          { headers: { Accept: 'application/vnd.github.raw' } });
        if (!rawQ.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const atualQ = JSON.parse(await rawQ.text());
        const baseQ = JSON.parse(JSON.stringify(atualQ));
        const codQ = String(body.codigo || '').trim().toUpperCase();
        const alvoQ = (atualQ.melhorias || []).find(x => x && !x.mesclado_em && ((body.id && x.id === body.id) ||
                                                               (codQ && String(x.codigo || '').toUpperCase() === codQ)));
        if (!alvoQ) return json({ error: 'nao_encontrada' }, 404, headers);
        const deQ = String(alvoQ.status_planejamento || '');
        let parcialTasksQ = null;
        if (parcialQ) {
          if (deQ !== 'analise_qa' || paraQ !== Object.keys((QA_MATRIZ[caminhoQa(alvoQ)] || {}).analise_qa || {})[0]) {
            return json({ error: 'parcial', detail: 'A aprovação parcial é da Análise QA, e o card segue para a etapa seguinte da esteira.' }, 409, headers);
          }
          if (!ehQaDoCard(identQ, alvoQ) && identQ.papel !== 'admin') {
            return json({ error: 'nao_seu_teste', detail: 'Este teste está com ' + (alvoQ.qa || 'outro QA') + '.' }, 403, headers);
          }
          const tkQ = tasksDaAprovacaoParcial(body.tasks);
          if (tkQ.erro) return json({ error: 'parcial', campo: 'tasks', detail: tkQ.erro }, 400, headers);
          parcialTasksQ = tkQ.tasks;
        }
        if (!esteiraQaVale(alvoQ)) {
          return json({ error: 'fora_da_esteira', detail: 'Este card passou de Em andamento antes da esteira de QA e segue as regras de antes.' }, 409, headers);
        }
        if (identQ.papel !== 'admin' && ehDevDoCard(identQ, alvoQ)) {
          return json({ error: 'segregacao', detail: 'Você é o dev deste card: o teste dele é de outro QA.' }, 403, headers);
        }
        const hQ = body.homologacao && typeof body.homologacao === 'object' ? homologRegistro(body.homologacao) : null;
        if (hQ && hQ.ok) alvoQ.homologacao = Object.assign({}, hQ, { registrado_por: quemQ });
        if (paraQ) {
          alvoQ.status_planejamento = paraQ;
          alvoQ.status = SP_PARA_STATUS[paraQ];
          if (paraQ === 'concluido' && !alvoQ.concluido_em) alvoQ.concluido_em = hojeBR();
        }
        alvoQ.qa_motivo = motivoQ;
        alvoQ.qa_roteiro = limpaTexto(body.roteiro, 4000) || '';
        alvoQ.qa_evidencias = Array.isArray(body.evidencias) ? body.evidencias : [];
        if (body.checklist && typeof body.checklist === 'object') alvoQ.qa_checklist = body.checklist;
        /* O FIX REPROVADO NO RELEASE (AX-2654): conclui com o resultado e abre a
           Sustentacao ligada. So o QA do card (ou o PM/PO), com motivo e evidencia. */
        let novoQ = null;
        if (reprovaQ) {
          if (String(alvoQ.status_planejamento || '') !== 'teste_release' || caminhoQa(alvoQ) !== 'fix') {
            return json({ error: 'reprovar', detail: 'Reprovar no release é do fix (Sustentação) em Teste de Release. Evolução reprovada volta ao dev pela devolução.' }, 409, headers);
          }
          if (!ehQaDoCard(identQ, alvoQ) && identQ.papel !== 'admin') {
            return json({ error: 'nao_seu_teste', detail: 'Este teste está com ' + (alvoQ.qa || 'outro QA') + '.' }, 403, headers);
          }
          const evQ = evidenciasValidas(alvoQ.qa_evidencias);
          if (motivoQ.length < 10 || !evQ.length) {
            return json({ error: 'reprovar', campo: motivoQ.length < 10 ? 'motivo' : 'evidencia',
                          detail: 'Para reprovar, diga o motivo (pelo menos 10 caracteres) e anexe ao menos uma evidência.' }, 400, headers);
          }
          passagensQa(atualQ);
          const abR = passagemAberta(alvoQ);
          novoQ = cardDoFixReprovado(alvoQ, motivoQ, quemQ, hojeBR());
          atualQ.melhorias.push(novoQ);
          if (abR) {
            abR.resultado = 'reprovado'; abR.motivo = motivoQ; abR.evidencias = evQ;
            if (alvoQ.qa_roteiro) abR.roteiro = alvoQ.qa_roteiro;
            abR.fim_em = new Date().toISOString();
          }
          const jaQ = new Set((alvoQ.anexos || []).map(x => x && x.chave));
          alvoQ.anexos = (alvoQ.anexos || []).concat(evQ.filter(e => !jaQ.has(e.chave)).map(e => ({ nome: 'Evidência QA · ' + e.nome, tipo: e.tipo, chave: e.chave })));
          alvoQ.release_resultado = { resultado: 'reprovado no release', motivo: motivoQ, por: quemQ, em: hojeBR(), sustentacao_id: novoQ.id };
          trilhaQa(alvoQ, { tipo: 'reprovado', de: 'teste_release', para: 'concluido', por: quemQ, em: new Date().toISOString(), motivo: motivoQ });
          // Conclui direto: a matriz e a evidencia de "seguir" nao se aplicam a reprovacao.
          baseQ.melhorias.forEach(x => { if (x && x.id === alvoQ.id) { x.qa_testes = alvoQ.qa_testes; x.anexos = alvoQ.anexos; x.qa_trilha = alvoQ.qa_trilha; x.release_resultado = alvoQ.release_resultado; } });
          alvoQ.status_planejamento = 'concluido'; alvoQ.status = 'concluida';
          if (!alvoQ.concluido_em) alvoQ.concluido_em = hojeBR();
          alvoQ.qa_motivo = ''; alvoQ.qa_evidencias = [];
        }
        if (trocaQ) alvoQ.qa = limpaTexto(body.qa, 120) || '';
        const recQ = recusaMovimentosQa(travaMovimentosQa(atualQ, baseQ, identQ, identQ.papel, quemQ, { reprovado: reprovaQ ? alvoQ.id : '' }), headers);
        if (recQ) return recQ;
        const contasQ = await contasQaAtivas(env);
        if (travaQaManual(atualQ, baseQ, identQ, identQ.papel, quemQ, contasQ, _histFila).length) {
          return json({ error: 'qa', detail: 'O QA escolhido precisa ser um QA ativo e não pode ser o dev do card.' }, 400, headers);
        }
        /* A APROVACAO PARCIAL: depois das travas do passo (o card ja vale como
           Aprovado), abre as tasks no Backlog e marca a origem. */
        let parciaisQ = [];
        if (parcialTasksQ) {
          const hojeP = hojeBR();
          parciaisQ = parcialTasksQ.map(t => cardDaAprovacaoParcial(alvoQ, t, quemQ, hojeP));
          parciaisQ.forEach(n => atualQ.melhorias.push(n));
          alvoQ.aprovacao_parcial = { por: quemQ, em: hojeP, analise: alvoQ.qa_roteiro,
                                      tasks: parciaisQ.map(n => ({ id: n.id, titulo: n.titulo })) };
          passagensQa(atualQ);
          const psP = (alvoQ.qa_testes || []).filter(x => x && x.etapa === 'analise_qa').pop();
          if (psP && psP.fim_em) psP.resultado = 'aprovado parcial';
          trilhaQa(alvoQ, { tipo: 'aprovado_parcial', de: 'analise_qa', para: paraQ, por: quemQ, em: new Date().toISOString(),
                            motivo: parciaisQ.length + ' task(s) no Backlog' });
        }
        if (iniciaQ) {
          passagensQa(atualQ);   // a passagem da etapa atual existe antes de marcar o inicio
          const abQ = passagemAberta(alvoQ);
          if (!abQ) return json({ error: 'fora_do_qa', detail: 'O card não está numa etapa do QA.' }, 409, headers);
          if (!ehQaDoCard(identQ, alvoQ) && identQ.papel !== 'admin') {
            return json({ error: 'nao_seu_teste', detail: 'Este teste está com ' + (alvoQ.qa || 'outro QA') + '. Peça a troca antes de iniciar.' }, 403, headers);
          }
          if (abQ.inicio_em) return json({ error: 'ja_iniciado', detail: 'O teste já foi iniciado em ' + abQ.inicio_em.slice(0, 16).replace('T', ' ') + '.' }, 409, headers);
          abQ.inicio_em = new Date().toISOString();
          if (!abQ.qa) abQ.qa = String(alvoQ.qa || quemQ);
        }
        const homQ = entrandoSemHomologacao(atualQ, baseQ);
        if (homQ.length) {
          return json({ error: 'homologacao', campo: homQ[0].campo, detail: homQ.map(x => x.codigo + ': ' + x.motivo).join(' | ') }, 400, headers);
        }
        if (paraQ === 'concluido' && !isentaTravaGit(alvoQ) && !mainComprovada(alvoQ) && !justificativaAprovada(alvoQ)) {
          return json({ error: 'sem_main', detail: 'Concluir depois do Teste de Release exige o código comprovado na main.' }, 409, headers);
        }
        const horasQ = entrandoEmConcluidoSemHoras(atualQ, baseQ);
        if (horasQ.length) {
          return json({ error: 'horas_realizadas', detail: 'Falta o custo registrado (horas) para concluir: ' + horasQ.map(x => x.codigo || x).join(', ') }, 400, headers);
        }
        const spikeQ = entrandoEmConcluidoSpikeSemAssinatura(atualQ, baseQ, await spikeAprovadores(env));
        if (spikeQ.length) {
          return json({ error: 'spike_sem_assinatura', detail: 'Spike só conclui com as aprovações: ' + spikeQ.map(x => x.rotulo).join(', ') }, 409, headers);
        }
        // O QA nao e barrado pelo git (`liberaGitDoQa`).
        const libQ = liberaGitDoQa(await travaGit(env, atualQ, baseQ, buscaQ), atualQ, quemQ, hojeBR());
        const gitQ = recusaTravaGit(libQ.res, headers);
        if (gitQ) return gitQ;
        normalizaEstados(atualQ);
        registraHistorico(atualQ, baseQ, quemQ, 'api');
        atribuiCodigos(atualQ);
        corrigeProjetoInvalido(atualQ);
        await conferirGitDasVencidas(env, atualQ, buscaQ);
        promoveAreaVencida(atualQ);   // 5 dias uteis na area: segue para o PM/PO (toda gravacao)
        await esteiraQaAtribui(env, atualQ, _histFila);   // esteira de QA: quem testa (EP-035)
        // A RELEASE DOCUMENTADA (AX-2655): o card que saiu do Teste de Release entra nela.
        let regRelQ = null;
        const saiuDoReleaseQ = reprovaQ || (paraQ === 'concluido' && baseQ.melhorias.some(x => x && x.id === alvoQ.id && x.status_planejamento === 'teste_release'));
        if (saiuDoReleaseQ) {
          const ckRelQ = (passagemDoRelease(alvoQ) || {}).checklist || (body.checklist ? checklistRelease(body.checklist) : null);
          try { regRelQ = await registraReleaseQa(env, atualQ, alvoQ, ckRelQ); }
          catch (e) { console.log(JSON.stringify({ acao: 'release-registro', erro: String((e && e.message) || e).slice(0, 160) })); }
        }
        carimbaCasoDeUso(atualQ);
        tiraInicioDoBacklog(atualQ);
        marcaDadosBiPorTema(atualQ);
        atualQ.atualizado_em = new Date().toISOString();
        if (parciaisQ.length && alvoQ.aprovacao_parcial) {
          alvoQ.aprovacao_parcial.tasks = parciaisQ.map(n => ({ id: n.id, codigo: n.codigo || '', titulo: n.titulo }));
        }
        const msgQ = 'chore: ' + (alvoQ.codigo || alvoQ.id) + ' ' + (parcialQ ? 'aprovado parcialmente (' + parciaisQ.map(n => n.codigo || n.id).join(', ') + ') e ' : '') + (paraQ ? (TRAVA_GIT_NOME[paraQ] || paraQ) : reprovaQ ? 'reprovado no release' : iniciaQ ? 'teste iniciado' : 'QA ' + (alvoQ.qa || '-')) + ' por ' + quemQ + ' (QA)';
        // Com card novo ou release no meio, a corrida refaz tudo: o numero AX e a release saem da base relida.
        const putQ = await gravaComRemescla(gh, atualQ, baseQ, fileQ.sha, msgQ, textoDaBase, !parciaisQ.length && !novoQ && !regRelQ);
        if (!putQ.ok) {
          if (putQ.conflito && tentQ < GRAVA_TENTATIVAS - 1) { esvaziaFila(_histFila); continue; }   // a mesma demanda mudou: rele e reaplica
          return json({ error: 'Falha ao salvar', detail: putQ.detalhe }, 502, headers);
        }
        const gitRelQ = regRelQ ? await publicaReleaseGit(env, regRelQ) : null;
        return json({ ok: true, codigo: alvoQ.codigo || '', etapa: alvoQ.status_planejamento, qa: alvoQ.qa || '',
                      release: regRelQ ? { id: regRelQ.rel.id, versao: regRelQ.rel.versao, tag_url: regRelQ.rel.tag_url, cards: regRelQ.membros.length,
                                           git: gitRelQ && gitRelQ.ok ? 'publicado' : 'não publicado: ' + ((gitRelQ && (gitRelQ.erros || []).join(', ')) || (gitRelQ && gitRelQ.erro) || '') } : null,
                      qa_testes: alvoQ.qa_testes || [],
                      qa_devolucoes: alvoQ.qa_devolucoes || 0,
                      sustentacao: novoQ ? { id: novoQ.id, codigo: novoQ.codigo || '' } : null,
                      parcial: parciaisQ.length ? { tasks: parciaisQ.map(n => ({ id: n.id, codigo: n.codigo || '', titulo: n.titulo })) } : null }, 200, headers);
      }
    }

    /* ─── SINCRONIZAR A TRILHA DO GIT AGORA (admin) ──────────────────────────
       A mesma rodada do cron (`sincronizaGit`), a pedido e com a janela que
       se quiser (padrao 14 dias, ate 30): serve para a primeira carga. */
    if (body.action === 'git-sincronizar') {
      const permS = await exigePapel(env, body, ['admin'], headers);
      if (permS.recusa) return permS.recusa;
      if (!travaGitLigada(env)) return json({ error: 'git_desligado', detail: 'A conferência do GitHub não está ligada neste ambiente.' }, 409, headers);
      const diasS = Math.min(30, Math.max(1, Number(body.dias) || SINC_GIT_DIAS_FUNDO));
      try {
        const rS = await sincronizaGit(env, gh, _histFila, diasS);
        return json(Object.assign({ ok: true, dias: diasS }, rS), 200, headers);
      } catch (e) {
        return json({ error: 'git_indisponivel', detail: 'Não foi possível sincronizar agora: ' + String((e && e.message) || e).slice(0, 160) }, 503, headers);
      }
    }

    /* ─── CONFERIR NO GITHUB AGORA (11/12/2026) ─────────────────────────────
       A trilha DEV / HML / PROD do card (`git_prova`) e preenchida quando a
       demanda anda; este botao a atualiza a pedido, sem mover nada — exceto o
       Release que ja chegou a main, que conclui (a mesma regra de toda
       gravacao). So grava se algo mudou. */
    if (body.action === 'git-conferir') {
      const permC = await exigePapel(env, body, ['dev', 'admin', 'analista'], headers);
      if (permC.recusa) return permC.recusa;
      if (!travaGitLigada(env)) return json({ error: 'git_desligado', detail: 'A conferência do GitHub não está ligada neste ambiente.' }, 409, headers);
      for (let tentC = 0; ; tentC++) {
        const metaC = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
        if (!metaC.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const fileC = await metaC.json();
        const rawC = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
          { headers: { Accept: 'application/vnd.github.raw' } });
        if (!rawC.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
        const atualC = JSON.parse(await rawC.text());
        const codC = String(body.codigo || '').trim().toUpperCase();
        const alvoC = (atualC.melhorias || []).find(x => x && ((body.id && x.id === body.id) ||
                                                               (codC && String(x.codigo || '').toUpperCase() === codC)));
        if (!alvoC) return json({ error: 'nao_encontrada' }, 404, headers);
        if (!alvoC.codigo) return json({ error: 'sem_codigo', detail: 'A demanda ainda não tem código AX-NNN.' }, 409, headers);
        const antesC = JSON.stringify([alvoC.git_prova || null, alvoC.status_planejamento]);
        let rC;
        try { rC = await niveisDoCodigo(env, String(alvoC.codigo).toUpperCase(), null, true); }
        catch (e) { return json({ error: 'git_indisponivel', detail: 'O GitHub não respondeu agora. Tente de novo em instantes.' }, 503, headers); }
        const hojeC = hojeBR();
        registraProvaGit(alvoC, rC, hojeC);
        if (String(alvoC.status_planejamento || '') === 'release' && (rC.main || mainComprovada(alvoC))) concluiRelease(alvoC, hojeC);
        if (JSON.stringify([alvoC.git_prova || null, alvoC.status_planejamento]) === antesC) {
          return json({ ok: true, alterado: false, codigo: alvoC.codigo, git_prova: alvoC.git_prova || null, etapa: alvoC.status_planejamento }, 200, headers);
        }
        atualC.atualizado_em = new Date().toISOString();
        const putC = await gh('contents/' + FILE_PATH, {
          method: 'PUT',
          body: JSON.stringify({ message: 'chore: ' + alvoC.codigo + ' trilha do git conferida', content: toB64(textoDaBase(atualC)), sha: fileC.sha }),
        });
        if (!putC.ok) {
          const t = await putC.text();
          if (conflitoDeSha(putC.status, t) && tentC < GRAVA_TENTATIVAS - 1) continue;
          return json({ error: 'Falha ao salvar', detail: t.slice(0, 200) }, 502, headers);
        }
        return json({ ok: true, alterado: true, codigo: alvoC.codigo, git_prova: alvoC.git_prova || null, etapa: alvoC.status_planejamento }, 200, headers);
      }
    }

    /* ─── A SUBIDA PARA PRODUCAO, EM LOTE ────────────────────────────────────
       Marca `versao` e `em_producao` em uma ou muitas demandas, pelo CODIGO.

       ═══════════════════════════════════════════════════════════════════════
       POR QUE EM LOTE, E POR QUE ISSO MUDA O DESENHO.

       Uma subida leva DEZENAS de demandas de uma vez — a versao 1.4.2 sobe com
       tudo o que entrou nela. Chamar `demanda-atualizar` numa laco pelo lado do
       cliente daria um COMMIT POR DEMANDA no repositorio de dados, e cada um
       relendo o arquivo: trinta demandas seriam trinta commits e trinta janelas
       de corrida em que outra tela publica no meio e o `sha` muda.

       Entao este endpoint LE UMA VEZ, aplica o lote inteiro em memoria, e GRAVA
       UMA VEZ. Um commit por subida, que e a unidade real da operacao.

       ═══════════════════════════════════════════════════════════════════════
       SUCESSO PARCIAL E O MODELO CERTO AQUI, e nao tudo-ou-nada.

       Um codigo errado na lista do pipeline nao pode reprovar uma subida que
       aconteceu de verdade: a versao ESTA em producao, e recusar o lote inteiro
       deixaria as vinte e nove corretas sem marca nenhuma. Cada item volta com o
       seu proprio resultado, e o chamador sabe exatamente quais nao casaram.

       O que NAO acontece parcialmente e a GRAVACAO: ou o commit vai, ou nada vai.

       ═══════════════════════════════════════════════════════════════════════
       QUEM PODE CHAMAR.

       Tres portas, e a terceira existe por causa do pipeline:

         - token de sessao de admin ou dev (a pessoa, pela tela)
         - a senha compartilhada de admin ou dev (legado)
         - `chave` igual ao secret DEPLOY_CHAVE

       A CHAVE DEDICADA e o ponto. Um pipeline nao pode usar token de sessao, que
       vale 12 horas e morre; e por a senha de admin num runner de CI daria ao
       pipeline poder de apagar demanda, fechar mes e mexer em conta. Esta chave
       abre SO esta rota. Se o secret nao existir, a porta nao existe — nada a
       desativar depois.

           npx wrangler secret put DEPLOY_CHAVE

       ═══════════════════════════════════════════════════════════════════════
       O QUE ELE NAO FAZ.

       Nao move etapa. Subir para producao e um FATO sobre o codigo, e concluir a
       demanda e uma DECISAO do PM/PO — a mesma separacao que `demanda-atualizar`
       ja mantem ("etapa, prazo, dev e pontos ficam FORA: sao decisao de
       planejamento"). Uma demanda pode estar em producao e ainda em validacao,
       e e justamente esse estado que se quer poder ver. */
    if (body.action === 'deploy-versao') {
      const chaveDeploy = String(env.DEPLOY_CHAVE || '').trim();
      const chaveDada = String(body.chave || '').trim();
      const porChave = !!chaveDeploy && chaveDada === chaveDeploy;
      let ident = null;
      if (!porChave) {
        const perm = await exigePapel(env, body, ['dev', 'admin'], headers);
        if (perm.recusa) return perm.recusa;
        ident = perm.ident;
      }

      /* UM ITEM OU MUITOS, na mesma rota. O pipeline manda `itens`; a tela manda
         um. Duas rotas para a mesma escrita seriam duas validacoes divergindo. */
      const brutos = Array.isArray(body.itens) ? body.itens
        : (body.codigo ? [{ codigo: body.codigo, versao: body.versao,
                            producao: body.producao }] : []);
      if (!brutos.length) {
        return json({ error: 'itens',
                      detail: 'Mande "itens": [{codigo, versao, producao}] ou um "codigo" so.' },
                    400, headers);
      }
      const TETO = 500;
      if (brutos.length > TETO) {
        return json({ error: 'itens',
                      detail: 'Maximo de ' + TETO + ' itens por chamada. Quebre o lote.' },
                    400, headers);
      }

      const normCod = (c) => String(c || '').trim().toUpperCase();
      const resultados = [];
      const pedidos = [];
      for (const it of brutos) {
        const cod = normCod(it && it.codigo);
        if (!cod) { resultados.push({ codigo: '', ok: false, erro: 'codigo_vazio' }); continue; }
        /* `versao` E TEXTO, e nao numero com formato imposto. O DevOps escreve
           o que a esteira dele gera — "1.4.2", "2026.09.10-rc1", um sha curto.
           Impor semver aqui recusaria a subida de verdade por causa de um
           palpite nosso sobre como eles versionam. */
        const ver = it && it.versao !== undefined ? limpaTexto(it.versao, 40) : undefined;
        /* `producao` SO ACEITA BOOLEANO DE VERDADE. Um `"false"` em texto vindo
           de shell mal montado viraria `true` no teste de verdade, e a tela
           passaria a dizer que subiu o que nao subiu. Recusar e mais seguro do
           que adivinhar. */
        let prod;
        if (it && it.producao !== undefined) {
          if (typeof it.producao !== 'boolean') {
            resultados.push({ codigo: cod, ok: false, erro: 'producao_nao_booleana',
                              detail: 'Use true ou false, sem aspas.' });
            continue;
          }
          prod = it.producao;
        }
        if (ver === undefined && prod === undefined) {
          resultados.push({ codigo: cod, ok: false, erro: 'nada_a_mudar',
                            detail: 'Informe "versao", "producao", ou os dois.' });
          continue;
        }
        pedidos.push({ cod, ver, prod });
      }

      if (!pedidos.length) {
        return json({ ok: false, gravado: false, resultados }, 400, headers);
      }

      // Le UMA vez, com o sha, para gravar sobre a versao corrente.
      const metaRes = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
      if (!metaRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const file = await metaRes.json();
      const rawRes = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } });
      if (!rawRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const atual = JSON.parse(await rawRes.text());
      /* O RETRATO INTOCADO, para o historico. `registraHistorico(novo, antigo,
         ...)` compara os dois objetos campo por campo — sem a copia feita ANTES
         de mexer, ele compararia o objeto consigo mesmo e a subida entraria sem
         rastro. O caminho do `demanda-atualizar` resolve isso relendo o arquivo
         duas vezes; a copia local e a mesma coisa sem a segunda ida a rede. */
      const base = JSON.parse(JSON.stringify(atual));
      const lista = atual.melhorias || [];

      const quem = porChave ? 'deploy'
        : ((ident && ident.usuario &&
            (ident.usuario.nome_demandas || ident.usuario.nome)) || 'admin');
      const agora = new Date().toISOString();

      let mexidas = 0;

      for (const p of pedidos) {
        const m = lista.find(x => normCod(x.codigo) === p.cod);
        if (!m) {
          resultados.push({ codigo: p.cod, ok: false, erro: 'nao_encontrada' });
          continue;
        }
        if (p.ver !== undefined) m.versao = p.ver;
        if (p.prod !== undefined) {
          const eraProd = !!m.em_producao;
          m.em_producao = p.prod;
          /* A DATA E O AUTOR SO SE MEXEM NA TRANSICAO. Reenviar o mesmo lote —
             coisa que pipeline faz ao repetir um job — nao pode reescrever
             "subiu agora" numa demanda que subiu ontem. */
          if (p.prod && !eraProd) { m.producao_em = agora; m.producao_por = quem; }
          if (!p.prod && eraProd) { m.producao_em = ''; m.producao_por = ''; }
        }
        mexidas++;
        resultados.push({ codigo: p.cod, ok: true, id: m.id,
                          versao: m.versao || '', em_producao: !!m.em_producao });
      }

      if (!mexidas) {
        // Nenhum codigo casou: nada a gravar, e o chamador ve por item o motivo.
        return json({ ok: false, gravado: false, resultados }, 404, headers);
      }

      registraHistorico(atual, base, quem, 'deploy');
      await conferirGitDasVencidas(env, atual);   // a vencida sem main volta ao dev
      promoveAreaVencida(atual);   // 5 dias uteis na area: segue para o PM/PO (toda gravacao)
      await esteiraQaAtribui(env, atual, _histFila);   // esteira de QA: quem testa (EP-035)
      carimbaCasoDeUso(atual);   // entrou em Em aprovacao de requisitos: abre o caso de uso
      tiraInicioDoBacklog(atual);   // voltou ao Backlog: sem data de inicio
      marcaDadosBiPorTema(atual);   // tema de dados: flag Dados/BI
      atual.atualizado_em = agora;
      const versoes = [...new Set(pedidos.map(p => p.ver).filter(Boolean))];
      const msg = 'deploy: ' + mexidas + ' demanda(s)' +
                  (versoes.length === 1 ? ' na versao ' + versoes[0] : '') +
                  ' por ' + quem;
      const put = await gh('contents/' + FILE_PATH, {
        method: 'PUT',
        body: JSON.stringify({ message: msg, content: toB64(textoDaBase(atual)),
                               sha: file.sha }),
      });
      if (!put.ok) {
        const t = await put.text();
        return json({ error: 'Falha ao salvar', detail: t.slice(0, 200),
                      gravado: false, resultados }, 502, headers);
      }
      return json({ ok: true, gravado: true, alteradas: mexidas, resultados }, 200, headers);
    }

    /* ─── ACOMPANHAMENTOS ────────────────────────────────────────────────
       Registro de cobranca: uma atividade, a pessoa envolvida e a data em que
       ela deve voltar. Nao e demanda — nao tem etapa, nao tem dev, nao entra em
       relatorio nenhum. E a agenda de quem coordena.

       SO ADMIN, nas duas pontas. O pedido foi "eu registrar": quem le e quem
       escreve e a mesma pessoa, e a lista tem nome de gente de fora do time
       junto de cobranca em aberto. Abrir a leitura para `dev` seria decidir por
       conta propria que isso e do time, e nao foi o que se pediu. */
    /* ═══ O MES CONGELADO ══════════════════════════════════════════════════
     *
     * `fechamento-ler`     devolve o indice (que meses estao congelados) e, com
     *                      `mes`, a apuracao daquele mes.
     * `fechamento-gravar`  congela um mes. So admin.
     * `fechamento-apagar`  descongela. So admin, e com o aviso de que o proximo
     *                      deck vai sair diferente do que foi apresentado.
     *
     * LER NAO EXIGE ADMIN, e e deliberado: quem abre o painel precisa VER que
     * agosto esta congelado, senao a marca so aparece para quem congelou e a
     * proxima pessoa gera o deck sem saber que existe uma versao oficial. */
    if (body.action === 'fechamento-ler') {
      const r = await gh('contents/' + FECHA_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } });
      // Arquivo que ainda nao existe nao e erro — nenhum mes foi congelado ainda.
      if (r.status === 404) return json({ ok: true, meses: [], base: null }, 200, headers);
      if (!r.ok) return json({ error: 'Falha ao ler fechamentos' }, 502, headers);
      let doc = {};
      try { doc = JSON.parse(await r.text()) || {}; } catch (_) { doc = {}; }
      const porMes = doc.meses || {};
      /* O INDICE VEM SEM A APURACAO. Sao dezenas de KB por mes, e a tela so
         precisa saber QUAIS estao congelados para desenhar o cadeado. A
         apuracao vai quando alguem pedir um mes — que e quando o deck e gerado. */
      const indice = Object.keys(porMes).sort().map(k => ({
        mes: k,
        congelado_em: porMes[k].congelado_em || '',
        por: porMes[k].por || '',
        nota: porMes[k].nota || '',
      }));
      const pedido = String(body.mes || '').trim();
      if (pedido) {
        const um = porMes[pedido];
        if (!um) return json({ ok: true, meses: indice, mes: pedido, apuracao: null }, 200, headers);
        return json({ ok: true, meses: indice, mes: pedido,
                      congelado_em: um.congelado_em || '', por: um.por || '',
                      nota: um.nota || '',
                      apuracao: um.apuracao || null,
                      base: doc.atualizado_em || null }, 200, headers);
      }
      return json({ ok: true, meses: indice, base: doc.atualizado_em || null }, 200, headers);
    }

    if (body.action === 'fechamento-gravar') {
      const permC = await exigePapel(env, body, 'admin', headers);
      if (permC.recusa) return permC.recusa;
      const mes = String(body.mes || '').trim();
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
        return json({ error: 'mes', detail: 'Informe o mes como AAAA-MM.' }, 400, headers);
      }
      /* MES EM CURSO NAO CONGELA. Congelar agosto no dia 12 grava meio mes como
         se fosse o fechamento — e o numero congelado seria MENOR que o real,
         para sempre, sem nada na tela dizendo por que. E o oposto do que esta
         funcao existe para resolver. */
      const hojeMes = hojeBR().slice(0, 7);
      if (mes >= hojeMes) {
        return json({ error: 'mes_em_curso',
                      detail: 'So da para congelar um mes que ja terminou. ' +
                              mes + ' ainda esta em curso (hoje e ' + hojeBR() + ').' }, 409, headers);
      }
      if (!body.apuracao || typeof body.apuracao !== 'object') {
        return json({ error: 'apuracao', detail: 'Envie a apuracao do mes.' }, 400, headers);
      }
      const bruto = JSON.stringify(body.apuracao);
      if (bruto.length > FECHA_MAX) {
        return json({ error: 'grande',
                      detail: 'A apuracao veio com ' + Math.round(bruto.length / 1024) +
                              ' KB, acima do teto de ' + Math.round(FECHA_MAX / 1024) + ' KB.' },
                    413, headers);
      }

      const metaRes = await gh('contents/' + FECHA_PATH + '?t=' + Date.now());
      const existe = metaRes.ok;
      let sha = null, doc = { meses: {} };
      if (existe) {
        sha = (await metaRes.json()).sha;
        const rawC = await gh('contents/' + FECHA_PATH + '?raw=' + Date.now(),
          { headers: { Accept: 'application/vnd.github.raw' } });
        if (!rawC.ok) return json({ error: 'Falha ao ler fechamentos' }, 502, headers);
        try { doc = JSON.parse(await rawC.text()) || { meses: {} }; } catch (_) { doc = { meses: {} }; }
      } else if (metaRes.status !== 404) {
        return json({ error: 'Falha ao ler fechamentos' }, 502, headers);
      }
      doc.meses = doc.meses || {};

      /* RECONGELAR EXIGE DIZER QUE E RECONGELAMENTO. Sem isto, um clique a mais
         sobrescreve em silencio a apuracao que foi apresentada — e o mes volta
         a se mexer, que e exatamente o que o congelamento impede. */
      if (doc.meses[mes] && !body.refazer) {
        return json({ error: 'ja_congelado',
                      detail: mes + ' ja foi congelado em ' +
                              (doc.meses[mes].congelado_em || '?') +
                              '. Para regravar, mande "refazer": true.',
                      congelado_em: doc.meses[mes].congelado_em || '' }, 409, headers);
      }

      const quem = nomeNaDemanda(permC.ident) ||
                   ((permC.ident.usuario && permC.ident.usuario.nome) || 'admin');
      doc.meses[mes] = {
        mes,
        congelado_em: new Date().toISOString(),
        por: quem,
        nota: limpaTexto(body.nota, 300),
        /* O RASTRO DE RECONGELAMENTO FICA. "Este numero mudou depois de
           apresentado" e a pergunta que originou tudo isto; se regravar
           apagasse o registro anterior, ela voltaria a nao ter resposta. */
        refeito_de: doc.meses[mes] ? {
          congelado_em: doc.meses[mes].congelado_em || '',
          por: doc.meses[mes].por || '',
          anterior: doc.meses[mes].refeito_de || null,
        } : null,
        apuracao: body.apuracao,
      };
      doc.atualizado_em = new Date().toISOString();

      const putC = await gh('contents/' + FECHA_PATH, {
        method: 'PUT',
        body: JSON.stringify(Object.assign({
          message: 'chore: fechamento de ' + mes + ' congelado por ' + quem,
          content: toB64(JSON.stringify(doc)),
        }, sha ? { sha } : {})),
      });
      if (!putC.ok) {
        const t = await putC.text();
        return json({ error: 'Falha ao salvar', detail: t.slice(0, 200) }, 502, headers);
      }
      return json({ ok: true, mes, congelado_em: doc.meses[mes].congelado_em,
                    por: quem, tamanho_kb: Math.round(bruto.length / 1024) }, 200, headers);
    }

    if (body.action === 'fechamento-apagar') {
      const permD = await exigePapel(env, body, 'admin', headers);
      if (permD.recusa) return permD.recusa;
      const mes = String(body.mes || '').trim();
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
        return json({ error: 'mes', detail: 'Informe o mes como AAAA-MM.' }, 400, headers);
      }
      const metaRes = await gh('contents/' + FECHA_PATH + '?t=' + Date.now());
      if (metaRes.status === 404) {
        return json({ error: 'nao_congelado', detail: 'Nenhum mes esta congelado.' }, 404, headers);
      }
      if (!metaRes.ok) return json({ error: 'Falha ao ler fechamentos' }, 502, headers);
      const sha = (await metaRes.json()).sha;
      const rawD = await gh('contents/' + FECHA_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } });
      if (!rawD.ok) return json({ error: 'Falha ao ler fechamentos' }, 502, headers);
      let doc = { meses: {} };
      try { doc = JSON.parse(await rawD.text()) || { meses: {} }; } catch (_) { doc = { meses: {} }; }
      if (!doc.meses || !doc.meses[mes]) {
        return json({ error: 'nao_congelado', detail: mes + ' nao esta congelado.' }, 404, headers);
      }
      delete doc.meses[mes];
      doc.atualizado_em = new Date().toISOString();
      const quemD = nomeNaDemanda(permD.ident) ||
                    ((permD.ident.usuario && permD.ident.usuario.nome) || 'admin');
      const putD = await gh('contents/' + FECHA_PATH, {
        method: 'PUT',
        body: JSON.stringify({
          message: 'chore: fechamento de ' + mes + ' descongelado por ' + quemD,
          content: toB64(JSON.stringify(doc)), sha,
        }),
      });
      if (!putD.ok) {
        const t = await putD.text();
        return json({ error: 'Falha ao salvar', detail: t.slice(0, 200) }, 502, headers);
      }
      return json({ ok: true, mes, descongelado_por: quemD }, 200, headers);
    }

    if (body.action === 'follow-ler') {
      const permF = await exigePapel(env, body, 'admin', headers);
      if (permF.recusa) return permF.recusa;
      const r = await gh('contents/' + FOLLOW_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } });
      /* ARQUIVO QUE AINDA NAO EXISTE NAO E ERRO. Na primeira vez que a pagina
         abrir, nao ha nada gravado — devolver 502 faria a tela dizer "falha ao
         ler" para uma base que so esta vazia, e a pessoa concluiria que perdeu
         dado que nunca existiu. `base: null` diz a ela que a primeira gravacao
         cria o arquivo. */
      if (r.status === 404) return json({ ok: true, itens: [], base: null }, 200, headers);
      if (!r.ok) return json({ error: 'Falha ao ler acompanhamentos' }, 502, headers);
      let doc = {};
      try { doc = JSON.parse(await r.text()) || {}; } catch (_) { doc = {}; }
      return json({ ok: true, itens: Array.isArray(doc.itens) ? doc.itens : [],
                    base: doc.atualizado_em || null }, 200, headers);
    }

    if (body.action === 'follow-gravar') {
      const permG = await exigePapel(env, body, 'admin', headers);
      if (permG.recusa) return permG.recusa;
      if (!Array.isArray(body.itens)) {
        return json({ error: 'itens', detail: 'Envie a lista de acompanhamentos.' }, 400, headers);
      }
      if (body.itens.length > 2000) {
        return json({ error: 'muitos', detail: 'Limite de 2000 acompanhamentos.' }, 400, headers);
      }

      /* A VALIDACAO E AQUI, e nao so na tela. A tela nunca e a ultima palavra
         nesta base — o `projeto-novo` e o `demanda-nova` ja registram isso. Uma
         data invalida gravada aqui nao quebra nada hoje: ela simplesmente some
         do calendario, que e o mesmo tipo de desaparecimento silencioso que a
         demanda do dev acabou de ter. */
      const eData = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
      const limpos = [];
      for (let i = 0; i < body.itens.length; i++) {
        const it = body.itens[i] || {};
        const atividade = limpaTexto(it.atividade, 200);
        const pessoa = limpaTexto(it.pessoa, 80);
        const retorno = String(it.retorno || '').slice(0, 10);
        const onde = 'item ' + (i + 1) + (atividade ? ' ("' + atividade.slice(0, 40) + '")' : '');
        if (!atividade) {
          return json({ error: 'atividade', detail: 'Sem atividade no ' + onde + '.' }, 400, headers);
        }
        if (!pessoa) {
          return json({ error: 'pessoa',
                        detail: 'Sem pessoa envolvida no ' + onde + '. Acompanhamento sem ' +
                                'alguem para cobrar nao e acompanhamento.' }, 400, headers);
        }
        if (!eData(retorno)) {
          return json({ error: 'retorno',
                        detail: 'Data de retorno invalida no ' + onde + '. Use AAAA-MM-DD.' }, 400, headers);
        }
        limpos.push({
          id: limpaTexto(it.id, 40) || ('fw-' + Date.now().toString(36) + '-' + crypto.randomUUID().slice(0, 6)),
          atividade, pessoa, retorno,
          observacao: limpaTexto(it.observacao, 2000),
          concluido: !!it.concluido,
          concluido_em: it.concluido ? (String(it.concluido_em || '') || new Date().toISOString()) : '',
          criado_em: String(it.criado_em || '') || new Date().toISOString(),
          /* A MARCA DE QUEM CRIOU (PRD RF-18): o acompanhamento nascido de uma
             pausa por terceiro carrega `origem`. Editado na tela, ele volta
             com ela — sem isto a marca sumia e a sincronizacao o recriava. */
          ...(it.origem && it.origem.tipo === 'pausa_terceiro'
            ? { origem: { tipo: 'pausa_terceiro', melhoria_id: limpaTexto(it.origem.melhoria_id, 60),
                          chave: limpaTexto(it.origem.chave, 120) } } : {}),
        });
      }

      /* ID REPETIDO NAO ENTRA. Duas linhas com o mesmo id fazem a edicao de uma
         alterar a outra, e a exclusao levar as duas — e o defeito so aparece
         depois, quando alguem mexer. */
      const vistos = new Set();
      for (const it of limpos) {
        if (vistos.has(it.id)) {
          return json({ error: 'id_repetido',
                        detail: 'Dois acompanhamentos com o mesmo id (' + it.id + ').' }, 409, headers);
        }
        vistos.add(it.id);
      }

      const metaRes = await gh('contents/' + FOLLOW_PATH + '?t=' + Date.now());
      const existe = metaRes.ok;
      let sha = null, baseAtual = null;
      if (existe) {
        sha = (await metaRes.json()).sha;
        const rawF = await gh('contents/' + FOLLOW_PATH + '?raw=' + Date.now(),
          { headers: { Accept: 'application/vnd.github.raw' } });
        if (!rawF.ok) return json({ error: 'Falha ao ler acompanhamentos' }, 502, headers);
        try { baseAtual = (JSON.parse(await rawF.text()) || {}).atualizado_em || null; } catch (_) {}
      } else if (metaRes.status !== 404) {
        return json({ error: 'Falha ao ler acompanhamentos' }, 502, headers);
      }

      /* MESMA TRAVA DE CONCORRENCIA DO RESTO, e pelo mesmo motivo: duas abas
         abertas, a segunda a gravar publica seu estado antigo por cima. Aqui a
         checagem e propria porque o `conflito()` compartilhado le o
         `melhorias.json` — chama-lo aqui compararia a versao do arquivo errado
         e deixaria passar exatamente o que ele existe para barrar. */
      if (existe && baseAtual && String(body.base || '') !== baseAtual) {
        return json({ error: 'conflito',
                      detail: 'Outra aba gravou depois que esta carregou. Recarregue (F5) e refaca.',
                      atual: baseAtual }, 409, headers);
      }

      const doc = { itens: limpos, atualizado_em: new Date().toISOString() };
      const corpoPut = { message: 'chore: acompanhamentos ' + doc.atualizado_em,
                         content: toB64(JSON.stringify(doc, null, 2)) };
      if (sha) corpoPut.sha = sha;
      const put = await gh('contents/' + FOLLOW_PATH, { method: 'PUT', body: JSON.stringify(corpoPut) });
      if (!put.ok) {
        const e = await put.text();
        return json({ error: 'Falha ao salvar', detail: e }, 502, headers);
      }
      return json({ ok: true, itens: limpos, base: doc.atualizado_em }, 200, headers);
    }

    if (body.action === 'projeto-novo') {
      const perm = await exigePapel(env, body, ['dev', 'admin'], headers);
      if (perm.recusa) return perm.recusa;
      const ident = perm.ident;
      const nome = limpaTexto(body.nome, 160);
      if (nome.length < 3) {
        return json({ error: 'nome', detail: 'Informe o nome do projeto.' }, 400, headers);
      }
      const getRes = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
      if (!getRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const file = await getRes.json();
      const rawRes = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } });
      if (!rawRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const atual = JSON.parse(await rawRes.text());
      atual.projetos = atual.projetos || [];

      // Nome repetido cria dois projetos que ninguem distingue no relatorio.
      const norm = t => String(t || '').trim().toLowerCase();
      const igual = atual.projetos.find(p => norm(p.nome) === norm(nome));
      if (igual) {
        return json({ error: 'duplicado',
                      detail: 'Ja existe um projeto chamado "' + (igual.nome || '') + '"' +
                              (igual.codigo ? ' (' + igual.codigo + ')' : '') + '.' }, 409, headers);
      }
      const quem = (ident.usuario && ident.usuario.nome) || limpaTexto(body.dev, 80);
      if (!quem) {
        return json({ error: 'dev',
                      detail: 'Sem conta identificada, informe "dev" com o seu nome.' }, 400, headers);
      }
      const ehAdm = ident.papel === 'admin';
      const agora = new Date().toISOString();
      const novo = {
        id: 'prj-' + Date.now().toString(36) + '-' + crypto.randomUUID().slice(0, 6),
        codigo: '',
        nome,
        descricao: limpaTexto(body.descricao, 4000),
        justificativa: limpaTexto(body.justificativa, 2000),
        status: 'planejado',
        responsavel: limpaTexto(body.responsavel, 80) || quem,
        inicio: '', fim: '', anexos: [],
        origem: ehAdm ? 'admin' : 'dev',
        solicitado_por: quem,
        aprovacao: ehAdm ? 'aprovado' : 'pendente',
        aprovado_em: ehAdm ? agora : '',
        aprovado_por: ehAdm ? quem : '',
        recusa_motivo: '',
        criado_em: agora,
        atualizado_em: agora,
      };
      atual.projetos.push(novo);
      atribuiCodigosProjeto(atual);
      await conferirGitDasVencidas(env, atual);   // a vencida sem main volta ao dev
      promoveAreaVencida(atual);   // 5 dias uteis na area: segue para o PM/PO (toda gravacao)
      await esteiraQaAtribui(env, atual, _histFila);   // esteira de QA: quem testa (EP-035)
      carimbaCasoDeUso(atual);   // entrou em Em aprovacao de requisitos: abre o caso de uso
      tiraInicioDoBacklog(atual);   // voltou ao Backlog: sem data de inicio
      marcaDadosBiPorTema(atual);   // tema de dados: flag Dados/BI
      atual.atualizado_em = agora;
      const put = await gh('contents/' + FILE_PATH, {
        method: 'PUT',
        body: JSON.stringify({ message: 'chore: projeto proposto por ' + quem,
                               content: toB64(textoDaBase(atual)), sha: file.sha }),
      });
      if (!put.ok) {
        const t = await put.text();
        return json({ error: 'Falha ao salvar', detail: t.slice(0, 200) }, 502, headers);
      }
      const salvo = atual.projetos.find(p => p.id === novo.id);
      return json({ ok: true, id: salvo.id, codigo: salvo.codigo || '',
                    aprovacao: salvo.aprovacao, nome: salvo.nome }, 200, headers);
    }

    if (body.action === 'demanda-nova') {
      const perm = await exigePapel(env, body, ['dev', 'admin'], headers);
      if (perm.recusa) return perm.recusa;
      const ident = perm.ident;
      const titulo = limpaTexto(body.titulo, 200);
      if (titulo.length < 3) {
        return json({ error: 'titulo', detail: 'Informe o titulo da demanda.' }, 400, headers);
      }

      /* ═══ OS TRES CAMPOS QUE A API NAO ABRE ════════════════════════════
       *
       * "Liberar todos os campos de criacao EXCETO pontos, entrega ao usuario
       *  e mes de compromisso."
       *
       * Os tres tem dono fora daqui, e e por isso que ficam de fora:
       *
       *   poker_pontos      nasce da votacao do time na sala do Planning. Um
       *                     numero mandado por script entraria com o mesmo
       *                     peso de um fechado em reuniao, e a lamina de
       *                     sprint nao saberia distinguir os dois.
       *   entrega_usuario   e a data em que a area RECEBE, pos-PR. Quem a
       *                     declara e quem entrega, no fim do caminho.
       *   mes_alvo          e compromisso de planejamento. Carimbar o mes na
       *                     criacao e decidir a capacidade do mes por fora da
       *                     reuniao que a decide.
       *
       * RECUSA, E NAO IGNORA EM SILENCIO. Ignorar faria um script mandar
       * pontos todo dia e jurar que eles estao gravados — o pior tipo de
       * defeito, o que nao da sinal nenhum. */
      const BLOQUEADOS = {
        poker_pontos: 'Pontos saem da votacao na sala do Planning Poker.',
        pontos: 'Pontos saem da votacao na sala do Planning Poker.',
        entrega_usuario: 'A entrega ao usuario e declarada por quem entrega, depois do PR.',
        mes_alvo: 'O mes de compromisso e decidido no planejamento.',
      };
      const mandouBloqueado = Object.keys(BLOQUEADOS).filter(k => body[k] !== undefined);
      if (mandouBloqueado.length) {
        return json({ error: 'campo_bloqueado',
                      campos: mandouBloqueado,
                      detail: mandouBloqueado.map(k => k + ': ' + BLOQUEADOS[k]).join(' ') +
                              ' Nada foi gravado.' }, 400, headers);
      }
      // Duas chamadas de proposito, como nas outras rotas de escrita: a primeira
      // traz o `sha` que o PUT exige, a segunda traz o conteudo em UTF-8.
      // NAO usar atob(file.content): atob devolve os bytes como Latin-1, entao
      // cada caractere acentuado vira dois na memoria e a gravacao assa isso no
      // arquivo. Custou 1864 acentos corrompidos em 04/08/2026.
      const getRes = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
      if (!getRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const file = await getRes.json();
      const rawRes = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } });
      if (!rawRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const atual = JSON.parse(await rawRes.text());

      /* ═══ O VINCULO, QUANDO HOUVER ══════════════════════════════════════
       *
       * Era ISTO que faltava: `parent_id` esta em `HIST_CAMPOS` desde sempre —
       * o historico sabia registrar a mudanca do vinculo — e nenhuma rota de
       * escrita aceitava o campo. O vinculo so nascia pelo botao do `dev.html`,
       * entao quem abria a principal e as ligadas pela API recebia quatro
       * demandas soltas, sem nada dizendo que tinham errado.
       *
       * ACEITA CODIGO OU ID. Quem automatiza tem o AX na mao — do card, do
       * commit, da conversa. O id interno nao aparece em lugar nenhum, e exigi-lo
       * seria abrir o vinculo pela API e deixa-lo inalcancavel na pratica.
       *
       * A PRINCIPAL PODE SER OUTRA DEPENDENCIA. Arvore de tres niveis e legitima
       * ("o modulo depende do endpoint, que depende da migracao"), e recusar
       * obrigaria a achatar a arvore ate ela mentir sobre o que trava o que.  */
      let pai = null;
      const paiCru = String(body.parent_id || body.depende_de || '').trim();
      if (paiCru) {
        pai = vinAchaPai(atual.melhorias || [], paiCru);
        if (!pai) {
          return json({ error: 'parent_id',
                        detail: 'Nao encontrei a demanda principal "' + paiCru.slice(0, 40) +
                                '". Informe o codigo (AX-042) ou o id de uma demanda viva — ' +
                                'use "demanda-procurar" para achar.' }, 400, headers);
        }
      }
      /* QUE TIPO DE ELO, e o PADRAO E "parte". Foi pedido assim: "quero poder
         usar uma issue como base para incluir outras vinculadas SEM ter
         dependencias delas". Quem pendura item numa tarefa guarda-chuva e o
         caso comum da API; travar a principal por isso seria o contrario do que
         a tarefa base existe para fazer, e quem nao leu a doc levaria a trava
         sem ter pedido. Dependencia de verdade continua existindo e passa a ser
         DITA — `vinculo: "dependencia"` —, que e como ela deve ser: uma decisao,
         e nao o que acontece por omissao. */
      const vincCru = String(body.vinculo || '').trim().toLowerCase();
      if (vincCru && ![VIN_PARTE, VIN_DEPENDENCIA].includes(vincCru)) {
        return json({ error: 'vinculo',
                      detail: 'vinculo aceita "parte" (pendura na principal, nao trava) ' +
                              'ou "dependencia" (trava a principal ate ser concluida).',
                      aceitas: [VIN_PARTE, VIN_DEPENDENCIA] }, 400, headers);
      }
      const vincTipo = vincCru || VIN_PARTE;

      /* O TEMA E O TIPO HERDAM DA PRINCIPAL quando nao vierem — e o mesmo que o
         botao do `dev.html` faz ha tempo. Uma dependencia classificada em outro
         tema que a tarefa principal aparece em outra fatia de todo relatorio, e
         quem cria pela API nao tem como adivinhar essa regra. Mandar o campo
         continua vencendo a heranca. */
      // O tema tem de existir: aceitar texto livre criaria tema duplicado a cada
      // chamada e sujaria a classificacao para todo mundo.
      const temaId = String(body.tema_id || '').trim() || (pai ? pai.tema_id : '');
      const tema = (atual.temas || []).find(t => String(t.id) === String(temaId));
      if (!tema) {
        return json({ error: 'tema',
                      detail: pai
                        ? 'tema_id invalido, e a demanda principal tambem nao tem tema para herdar. ' +
                          'Consulte a lista em temas-publicos.'
                        : 'tema_id invalido. Consulte a lista em temas-publicos.' }, 400, headers);
      }
      const tipo = ['sustentacao', 'evolucao'].includes(body.tipo)
        ? body.tipo
        : (pai && ['sustentacao', 'evolucao'].includes(pai.tipo) ? pai.tipo : '');
      if (!tipo) {
        return json({ error: 'tipo',
                      detail: 'Informe tipo: "sustentacao" (Erro/Bug) ou "evolucao" (Melhoria).' }, 400, headers);
      }
      /* Quem abre e o dono. Conta legada (senha compartilhada) precisa dizer quem e.

         O nome vem de `nomeNaDemanda`, e nao direto da conta: a conta guarda o
         nome civil e a base guarda o nome do time. Carimbar o civil fazia a
         mesma pessoa aparecer duas vezes em todo relatorio. */
      /* ═══ DEMANDA PODE NASCER SEM DONO ═════════════════════════════════
       *
       * Pedido: "possibilidade de criar task sem dono". Antes o dono era
       * obrigatorio e, com conta identificada, era carimbado sozinho — nao
       * havia como abrir uma demanda que ainda nao e de ninguem, que e
       * justamente o caso de quem cadastra em lote ou registra um pedido que
       * ainda vai ser distribuido.
       *
       * O JEITO DE DIZER "SEM DONO" E EXPLICITO: `dev: null` ou
       * `sem_dono: true`. Omitir o campo continua herdando a conta de quem
       * chama, que e o comportamento de sempre — quem automatiza hoje nao
       * muda de resultado.
       *
       * SEM DONO, NASCE EM BACKLOG. Nao e invencao desta rota: `corrigeSemDev`
       * ja devolve para backlog toda demanda de Planejado em diante sem
       * responsavel, nas duas telas e aqui. Forcar na entrada e dizer na
       * resposta e melhor do que aceitar `em_andamento` e mover em silencio —
       * quem automatiza veria a etapa mudar sozinha e nao saberia por que. */
      /* O QUE O DEV ABRE E DELE (30/12/2026): sem dono, ou no nome de outro, so o
         produto. A conta sem nome (senha compartilhada) segue como estava. */
      const devIdentificado = String(ident.papel || '') === 'dev' && !!ident.usuario;
      const pediuSemDono = body.dev === null || body.sem_dono === true;
      const semDono = pediuSemDono && !devIdentificado;
      const pediuOutroDev = devIdentificado && (pediuSemDono ||
        (!!String(body.dev || '').trim() && !nomesDaConta(ident).map(chaveDoResponsavel).includes(chaveDoResponsavel(body.dev))));
      const devNomeCru = semDono ? '' : (nomeNaDemanda(ident) || limpaTexto(body.dev, 80));
      // A conta ROBO nao tem task: o dono e o `DEV_DO_ROBO` (ver `corrigeDevRobo`).
      const devNome = (DEV_DO_ROBO && ehRobo(devNomeCru)) ? DEV_DO_ROBO : devNomeCru;
      if (!devNome && !semDono) {
        return json({ error: 'dev',
                      detail: 'Sem conta identificada, informe "dev" com o seu nome — ' +
                              'ou mande "dev": null (ou "sem_dono": true) para abrir sem dono.' },
                    400, headers);
      }
      /* E QUEM PEDIU — ver `nascendoSemSolicitante`.
       *
       * Por aqui ja havia resposta na maioria dos casos: `solicitante` cai no
       * nome da conta que chamou, e abrir uma demanda para si mesmo e o caso
       * comum de quem automatiza. Quem NAO cai e a abertura `sem_dono`, onde
       * `devNome` e vazio de proposito — ali a demanda nascia sem nome nenhum.
       *
       * A recusa e so nesse canto, entao nada do que ja funciona muda: quem
       * abre com a propria conta segue sem informar campo nenhum. */
      if (semDono && !String(body.solicitante || '').trim()) {
        return json({ error: 'sem_solicitante',
                      detail: 'Abrindo sem dono, informe "solicitante": e ele quem homologa ' +
                              'a entrega na Validacao da area, e sem conta de dev nao ha de ' +
                              'onde tirar o nome.' },
                    400, headers);
      }
      const spPedido = ['backlog', 'planejado', 'em_andamento'].includes(body.status_planejamento)
        ? body.status_planejamento : 'backlog';   // 30/12/2026: toda demanda nasce no Backlog
      /* QUEM NAO E DONO DA SPRINT ABRE NO BACKLOG (02/11/2026), mesmo pedindo
         outra etapa — e sem `inicio`, que no backlog viraria "em andamento". */
      const donoNova = ehDonoDaSprint(perm.ident);
      const sp = (semDono || !donoNova) ? 'backlog' : spPedido;
      const agora = new Date().toISOString();
      const nova = {
        id: 'ep-' + Date.now().toString(36) + '-' + crypto.randomUUID().slice(0, 6),
        codigo: '',                       // atribuido abaixo, como em qualquer gravacao
        titulo,
        descricao: limpaTexto(body.descricao, 4000),
        tema_id: tema.id,
        tipo,
        dev: devNome,
        solicitante: limpaTexto(body.solicitante, 80) || devNome,
        origem: 'endpoint',
        status_planejamento: sp,
        status: sp === 'backlog' ? 'recebida' : (sp === 'planejado' ? 'estimada' : 'iniciada'),
        inicio: (sp !== 'backlog' && /^\d{4}-\d{2}-\d{2}$/.test(String(body.inicio || ''))) ? body.inicio : '',
        entrega: /^\d{4}-\d{2}-\d{2}$/.test(String(body.entrega || '')) ? body.entrega : '',
        /* ═══ OS CAMPOS LIBERADOS NA CRIACAO ═════════════════════════════
         * Todos passam pela MESMA limpeza das telas: `limpaTexto` no que e
         * texto, lista fechada no que e enumeracao, `bisDaDemanda` nos BIs.
         * Abrir campo pela API sem a higiene da tela seria abrir a porta que
         * o titulo ja abriu uma vez — "<img src=x onerror=...>" renderizado
         * dentro do Admin. */
        prioridade: ['alta', 'media', 'baixa'].includes(String(body.prioridade || ''))
          ? body.prioridade : '',
        // Impacto e urgencia da abertura (03/11/2026) — ver `carimbaCasoDeUso`.
        impacto: normImpacto(body.impacto),
        urgencia: normUrgencia(body.urgencia),
        estimativa: '',
        estimativa_horas: Number(body.estimativa_horas) > 0 ? Number(body.estimativa_horas) : 0,
        horas_realizadas: Number(body.horas_realizadas) > 0 ? Number(body.horas_realizadas) : 0,
        observacao: limpaTexto(body.observacao, 2000),
        data_solicitacao: /^\d{4}-\d{2}-\d{2}$/.test(String(body.data_solicitacao || ''))
          ? body.data_solicitacao : '',
        debito_tecnico: body.debito_tecnico === true,
        spike: body.spike === true,
        dados_bi: body.dados_bi === true,
        bis_impactados: bisDaDemanda(body),
        subtarefas: subtarefasDoPedido(body.subtarefas),
        links: linksDaDemanda(body),
        /* AS REFERENCIAS DO `anexo-subir`, e nao o conteudo. Suba o arquivo
           primeiro, mande a `chave` que ele devolveu aqui. */
        anexos: anexosDoPedido(body.anexos),
        oculto: false,
        criado_em: agora,
      };
      /* O PROJETO TEM DE EXISTIR, como o tema. Id solto criaria vinculo para
         um projeto fantasma, e `corrigeProjetoInvalido` o soltaria de volta na
         gravacao seguinte — o chamador veria o campo sumir sem explicacao. */
      const prjCru = String(body.projeto_id || '').trim();
      if (prjCru) {
        const prj = (atual.projetos || []).find(p => String(p.id) === prjCru);
        if (!prj) {
          return json({ error: 'projeto_id',
                        detail: 'projeto_id nao encontrado. Crie a demanda sem ele ou ' +
                                'consulte os projetos existentes.' }, 400, headers);
        }
        nova.projeto_id = prj.id;
      }
      /* OS DOIS CAMPOS ANDAM JUNTOS. `parent_id` e a ligacao — ela existe nos
         dois tipos de elo, e e ela que a soma de pontos e a arvore leem.
         `is_dependency` e o TIPO: `true` trava a principal, `false` so pendura.
         Gravar so `parent_id` deixaria o elo sem tipo, e a leitura teria de
         adivinhar se aquele filho segura o pai ou nao. */
      if (pai) {
        nova.parent_id = pai.id;
        nova.is_dependency = (vincTipo === VIN_DEPENDENCIA);
      }
      atual.melhorias = atual.melhorias || [];

      /* A API PASSA PELA MESMA TRAVA DAS TELAS.
       *
       * `criandoTituloRepetido` foi ligada em `publish` e `dev-publish` no dia em
       * que a AX-324 e a AX-325 nasceram identicas com 91 segundos de diferenca —
       * e ESTE caminho ficou de fora. As duas telas protegidas e a API aberta e
       * pior do que nenhuma protecao: da a impressao de que o problema foi
       * resolvido, e um script que rode duas vezes cria as duas mesmo assim.
       *
       * Reusa a funcao, e nao uma comparacao escrita aqui: uma segunda regra
       * divergiria da das telas, e ai a API recusaria o que a tela aceita (ou o
       * contrario), que e o pior dos dois mundos para quem automatiza.
       *
       * `nova.id` acabou de ser gerado e o servidor nao o conhece — entao ela e
       * vista como criacao, que e exatamente o caso que a trava cobre. */
      /* E A API PELA MESMA REGRA. Aqui a recusa vem ANTES da trava de titulo
         repetido de proposito: data invalida e erro do proprio pedido, e dizer
         "ja existe demanda com este titulo" para quem mandou a data errada
         manda corrigir a coisa errada. */
      const retroApi = abertCheca(nova, 'endpoint', hojeBR());
      if (!retroApi.ok) {
        return json({ error: 'abertura_retroativa', campo: retroApi.campo,
                      detail: retroApi.erro,
                      hoje: hojeBR() }, 400, headers);
      }
      const repetida = criandoTituloRepetido({ melhorias: [nova] }, atual);
      if (repetida.length) {
        return json({ error: 'titulo_repetido',
                      itens: repetida,
                      detail: 'Ja existe demanda viva com este titulo: ' +
                              repetida.map(r => r.existente + ' — "' + r.titulo + '"').join('; ') +
                              '. Consulte antes com "demanda-procurar": se for a mesma coisa, ' +
                              'atualize a que existe; se for outra, diferencie o titulo.' },
                    409, headers);
      }

      // NO MAXIMO 10 NA FILA DO DEV (10/12/2026) — a mesma regra do `dev-publish`.
      if (LIMITE_FILA_DEV_LIGADO && String((ident && ident.papel) || '') === 'dev' && devNome) {
        const spAtual = sprintDaDataW(hojeBR(), feriadosSetW(atual));
        const naFila = filaDoDev(atual.melhorias, devNome, spAtual);
        if (contaNaFilaDev(nova, spAtual) && naFila + 1 > LIMITE_FILA_DEV) {
          return json({ error: 'limite_fila_dev', limite: LIMITE_FILA_DEV, na_fila: naFila,
                        detail: detalheFilaDev(devNome, naFila) }, 409, headers);
        }
      }
      atual.melhorias.push(nova);
      atribuiCodigos(atual);
      corrigeSemDev(atual);
      await conferirGitDasVencidas(env, atual);   // a vencida sem main volta ao dev
      promoveAreaVencida(atual);   // 5 dias uteis na area: segue para o PM/PO (toda gravacao)
      await esteiraQaAtribui(env, atual, _histFila);   // esteira de QA: quem testa (EP-035)
      carimbaCasoDeUso(atual);   // entrou em Em aprovacao de requisitos: abre o caso de uso
      tiraInicioDoBacklog(atual);   // voltou ao Backlog: sem data de inicio
      marcaDadosBiPorTema(atual);   // tema de dados: flag Dados/BI
      atual.atualizado_em = agora;
      const put = await gh('contents/' + FILE_PATH, {
        method: 'PUT',
        body: JSON.stringify({ message: 'chore: demanda aberta por ' + devNome + ' (endpoint)',
                               content: toB64(textoDaBase(atual)), sha: file.sha }),
      });
      if (!put.ok) {
        const t = await put.text();
        return json({ error: 'Falha ao salvar', detail: t.slice(0, 200) }, 502, headers);
      }
      const salva = atual.melhorias.find(m => m.id === nova.id);
      return json({ ok: true, codigo: salva.codigo, id: salva.id,
                    status_planejamento: salva.status_planejamento, dev: salva.dev,
                    // Diz quando a etapa pedida foi trocada pelo backlog (quem nao e
                    // dono da sprint so abre no backlog — ver `ehDonoDaSprint`).
                    ...((!donoNova && !semDono && spPedido !== 'backlog')
                      ? { aviso: 'Demanda aberta no backlog: so o PM/PO coloca demanda em ' +
                                 'outra etapa e na sprint.' } : {}),
                    ...(pediuOutroDev ? { aviso_responsavel: 'A demanda ficou no seu nome: ' + SO_PRODUTO_TROCA_DEV } : {}),
                    ...(String(body.sprint_po || '').trim()
                      ? { aviso_sprint: 'A demanda nasce fora da sprint: quem define a sprint é o PM/PO.' } : {}),
                    impacto: salva.impacto || '', urgencia: salva.urgencia || '',
                    ...((!salva.impacto || !salva.urgencia)
                      ? { aviso_classificacao: 'Informe impacto (baixo|medio|alto) e urgencia ' +
                          '(baixa|media|alta) na abertura: eles seguem a demanda pela esteira.' } : {}),
                    /* O VINCULO VOLTA NA RESPOSTA, com o CODIGO da principal. Sem
                       isto quem chama grava `parent_id` e nao tem como saber se
                       pegou a demanda certa — mandou "42", e "42" casa com AX-042
                       de um jeito que so o servidor conhece. Devolver o codigo faz
                       o script conferir sem uma segunda chamada. */
                    parent_id: salva.parent_id || '',
                    vinculo: vinTipo(salva),
                    depende_de: pai ? { id: pai.id, codigo: pai.codigo || '',
                                        titulo: pai.titulo || '' } : null,
                    pontos_arvore: pai ? vinPontos(atual.melhorias, pai) : null },
                  200, headers);
    }

    if (body.action === 'login') {
      if (!env.POKER_DB) return json({ error: 'indisponivel' }, 503, headers);
      await contasMigrar(env.POKER_DB);
      const login = String(body.login || '').trim().toLowerCase();
      const senhaU = String(body.senhaUsuario || '');
      if (!login || !senhaU) return json({ error: 'dados', detail: 'Informe seu usuário (ou e-mail) e a senha.' }, 400, headers);
      // Entra pelo e-mail (o que a pessoa sabe) ou pelo login interno, que segue
      // valendo para as contas criadas antes desta mudanca.
      const u = await env.POKER_DB.prepare(
        'SELECT * FROM usuario WHERE login = ? OR email = ?').bind(login, login).first();
      // Mesma resposta para usuario inexistente e senha errada: dizer qual dos
      // dois falhou permitiria descobrir quem tem conta.
      const generico = async () => {
        const n = await contaTentativa(env, ip, 'login');
        return json({ error: 'credencial', detail: 'Usuário ou senha inválidos.' }, 401, headers);
      };
      if (!u) return generico();
      // Conta recem-cadastrada esperando liberacao: dizer isso evita chamado de
      // suporte e a pessoa acabou de se cadastrar, ja sabe que a conta existe.
      if (u.pendente) {
        return json({ error: 'pendente',
                      detail: 'Seu cadastro ainda não foi liberado por um administrador.' }, 403, headers);
      }
      if (!u.ativo) return generico();
      const hash = await derivaSenha(senhaU, u.salt);
      if (!igualSeguro(hash, u.senha_hash)) return generico();

      const token = crypto.randomUUID() + '-' + crypto.randomUUID();
      // Marcacao de tempo local: `agora`/`iso` pertencem ao bloco do poker.
      const nowIso = new Date().toISOString();
      const expira = new Date(Date.now() + SESSAO_H * 3600 * 1000).toISOString();
      await env.POKER_DB.prepare('INSERT INTO sessao (token, usuario_id, expira_em, criado_em) VALUES (?,?,?,?)')
        .bind(token, u.id, expira, nowIso).run();
      await env.POKER_DB.prepare('UPDATE usuario SET ultimo_acesso = ? WHERE id = ?').bind(nowIso, u.id).run();
      if (Math.random() < 0.1) await env.POKER_DB.prepare('DELETE FROM sessao WHERE expira_em < ?').bind(nowIso).run();
      // Avisa se a senha foi redefinida pelo fluxo automatico. Se nao foi a
      // propria pessoa, e aqui que ela descobre — no mesmo dia, e nao nunca.
      const avisoReset = u.reset_em && (Date.now() - new Date(u.reset_em).getTime()) < 30 * 86400 * 1000
        ? u.reset_em : '';
      // `nome_demandas` vai no retorno porque e ele que liga a conta ao nome
      // grafado nas demandas. Sem ele aqui, o painel nao consegue se vincular
      // sozinho e precisa pedir para a pessoa se procurar numa lista de vinte
      // botoes — que e exatamente o que este campo existe para evitar.
      return json({ ok: true, token, expira_em: expira, senha_redefinida_em: avisoReset,
                    usuario: { login: u.login, nome: u.nome, papel: u.papel,
                               nome_demandas: u.nome_demandas || '',
                               interface_nova: !!u.interface_nova,
                               area_produto: !!u.area_produto,
                               kanban_livre: !!u.kanban_livre,
                               marca_comite: !!u.marca_comite,
                               qa: !!u.qa }, esteira_qa: ESTEIRA_QA_LIGADA }, 200, headers);
    }

    // ── Meu vinculo: o nome que EU uso nas demandas ─────────────────
    // Existe a versao de admin (`usuarios` / op `nome-demandas`). Esta e a da
    // propria pessoa, e e o que torna a jornada automatica: quando o painel nao
    // acha as demandas dela, ela aponta o nome uma vez e nunca mais e perguntada.
    //
    // So escreve na PROPRIA conta — o id vem da sessao, nunca do corpo do pedido.
    // Com login no corpo, qualquer dev renomearia o vinculo de qualquer outro e
    // passaria a enxergar as demandas dele.
    if (body.action === 'meu-nome-demandas') {
      if (!env.POKER_DB) return json({ error: 'indisponivel' }, 503, headers);
      const ident = await identifica(env, body);
      if (!ident || !ident.usuario || !ident.usuario.id) {
        return json({ error: 'sem_conta',
                      detail: 'Este ajuste é da conta. Entre com usuário e senha.' }, 401, headers);
      }
      const nomes = String(body.nome_demandas || '').split(/[\/,;]/)
        .map(x => limpaTexto(x, 80).trim()).filter(Boolean);
      if (nomes.length > 5) {
        return json({ error: 'muitos_nomes',
                      detail: 'No maximo 5 nomes.' }, 400, headers);
      }
      await env.POKER_DB.prepare('UPDATE usuario SET nome_demandas = ? WHERE id = ?')
        .bind(nomes.join(' / ') || null, ident.usuario.id).run();
      return json({ ok: true, nome_demandas: nomes.join(' / ') }, 200, headers);
    }

// ── Fechar o mes: rola para o mes seguinte o que ficou em aberto ──
    //
    // Uma acao propria, e nao um publish comum, por tres razoes:
    //
    //   1. Ela mexe em dezenas de demandas de uma vez. Pela tela, seriam dezenas
    //      de edicoes e um publish gigante, com todo o risco de concorrencia que
    //      isso traz.
    //   2. O `em` das roladas e o DIA 1 do mes destino, e nao a data em que o
    //      botao foi clicado. Fechar agosto no dia 3 de setembro nao transforma
    //      as roladas em "entrou no meio de setembro" — elas sao compromisso de
    //      setembro inteiro. E um caso que a gravacao normal nao sabe distinguir.
    //   3. Rolar e decisao de quem coordena. Exige admin.
    //
    // O que NAO rola: concluida e negada. Elas ficaram no mes em que estavam, e e
    // isso que permite ao fechamento de agosto continuar dizendo, em dezembro, o
    // que agosto prometeu e o que agosto entregou.
    if (body.action === 'mes-fechar') {
      const negaMes = await exigePapel(env, body, 'admin', headers);
      // exigePapel devolve { ident } ou { recusa }: o objeto e sempre verdadeiro.
      // Testar ele inteiro devolvia `{ident}` como resposta e a rota dava 500.
      if (negaMes.recusa) return negaMes.recusa;
      const mesDe = String(body.mes || '');
      if (!mesValido(mesDe)) return json({ error: 'mes_invalido' }, 400, headers);
      const mesPara = mesValido(body.para) ? String(body.para) : mesSoma(mesDe, 1);
      if (mesPara <= mesDe) {
        return json({ error: 'mes_destino',
                      detail: 'O mes destino tem de ser depois do que esta sendo fechado.' },
                    400, headers);
      }

      // Leitura RAW, e nao base64 decodificado aqui: `atob` quebra acento, e isso
      // ja corrompeu titulo de demanda nesta base uma vez. O sha vem da chamada
      // normal, que e o que o PUT exige.
      const getM = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
      if (!getM.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const fileM = await getM.json();
      const rawM = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
                            { headers: { Accept: 'application/vnd.github.raw' } });
      if (!rawM.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const textoM = await rawM.text();
      const dataM = JSON.parse(textoM);
      // A base ja esta lida e parseada aqui — ver a nota em `conflito`.
      const confM = await conflito(gh, body, headers, dataM);
      if (confM) return confM;

      const ABERTAS = m => !['concluido', 'negada'].includes(String(m.status_planejamento || ''));
      const roladas = [];
      for (const m of (dataM.melhorias || [])) {
        if (!m || m.mesclado_em || m.oculto) continue;
        if (mesAtual(m) !== mesDe) continue;
        if (!ABERTAS(m)) continue;
        m.meses = mesTrilha(m).concat([{ mes: mesPara, em: mesPara + '-01' }]);
        m.mes_alvo = mesPara;
        roladas.push({ id: m.id, codigo: m.codigo || '', titulo: m.titulo || '',
                       dev: m.dev || '', rolos: m.meses.length - 1 });
      }

      // Nada a rolar tambem e resposta: o mes fechou limpo, e dizer isso e melhor
      // do que gravar por gravar.
      if (!roladas.length) {
        return json({ ok: true, roladas: [], mes: mesDe, para: mesPara }, 200, headers);
      }

      const quemM = (await papelAtual()) || 'admin';
      registraHistorico(dataM, JSON.parse(textoM), quemM, 'fechamento do mes');
      await conferirGitDasVencidas(env, dataM);   // a vencida sem main volta ao dev
      promoveAreaVencida(dataM);   // 5 dias uteis na area: segue para o PM/PO (toda gravacao)
      await esteiraQaAtribui(env, dataM, _histFila);   // esteira de QA: quem testa (EP-035)
      carimbaCasoDeUso(dataM);   // entrou em Em aprovacao de requisitos: abre o caso de uso
      tiraInicioDoBacklog(dataM);   // voltou ao Backlog: sem data de inicio
      marcaDadosBiPorTema(dataM);   // tema de dados: flag Dados/BI
      dataM.atualizado_em = new Date().toISOString();
      const putM = await gh('contents/' + FILE_PATH, {
        method: 'PUT',
        body: JSON.stringify({ message: 'chore: fecha ' + mesDe + ' e rola ' + roladas.length +
                                        ' para ' + mesPara,
                               content: toB64(textoDaBase(dataM)), sha: fileM.sha }),
      });
      if (!putM.ok) { const e = await putM.text(); return json({ error: 'Falha ao salvar', detail: e }, 502, headers); }
      return json({ ok: true, roladas, mes: mesDe, para: mesPara,
                    atualizado_em: dataM.atualizado_em }, 200, headers);
    }

    // ── Recuperar senha: pedir ──────────────────────────────────────
    // Liberacao AUTOMATICA pelo e-mail, como pedido. O e-mail e obrigatorio e e a
    // unica prova; ver o comentario da tabela senha_reset para o risco disso e
    // para o porque das tres guardas.
    if (body.action === 'senha-recuperar') {
      if (!env.POKER_DB) return json({ error: 'indisponivel' }, 503, headers);
      await contasMigrar(env.POKER_DB);
      const email = String(body.email || '').trim().toLowerCase();
      if (!email.endsWith(EMAIL_DOMINIO) || !/^[a-z0-9._%+-]+@/.test(email)) {
        return json({ error: 'email',
                      detail: 'Informe seu e-mail corporativo, terminando em ' + EMAIL_DOMINIO + '.' },
                    400, headers);
      }
      await contaTentativa(env, ip, 'senha-recuperar');
      const u = await env.POKER_DB.prepare(
        'SELECT id, nome, login, papel, ativo, pendente FROM usuario WHERE email = ?')
        .bind(email).first();
      // Dizer que o e-mail nao existe e deliberado: foi pedido que o retorno
      // VALIDE o e-mail, e num time de 10 pessoas com enderecos publicos esconder
      // isso nao protegeria nada e só geraria chamado de "nao acontece nada".
      if (!u) {
        return json({ error: 'nao_encontrado',
                      detail: 'Nao ha conta com esse e-mail. Confira o endereco ou fale com o administrador.' },
                    404, headers);
      }
      if (u.pendente) {
        return json({ error: 'pendente',
                      detail: 'Seu cadastro ainda nao foi liberado por um administrador.' }, 403, headers);
      }
      if (!u.ativo) {
        return json({ error: 'inativa',
                      detail: 'Esta conta esta desativada. Fale com o administrador.' }, 403, headers);
      }
      // ADMIN NAO. Redefinir a senha de um admin com apenas o e-mail seria
      // entregar a ferramenta inteira — contas, papeis e base — a quem souber um
      // endereco. Sao tres admins; um recupera pelo outro.
      if (u.papel === 'admin') {
        return json({ error: 'admin',
                      detail: 'Contas de administrador nao se redefinem por aqui, por seguranca. ' +
                              'Peca a outro administrador para gerar sua nova senha.' }, 403, headers);
      }
      // Limite POR CONTA, alem do limite por IP: trocar de rede nao pode virar
      // caminho para insistir na mesma pessoa.
      const desde = new Date(Date.now() - 3600 * 1000).toISOString();
      const recentes = await env.POKER_DB.prepare(
        'SELECT COUNT(*) AS n FROM senha_reset WHERE usuario_id = ? AND criado_em > ?')
        .bind(u.id, desde).first();
      if (((recentes && recentes.n) || 0) >= 3) {
        return json({ error: 'limite',
                      detail: 'Muitos pedidos para esta conta na ultima hora. Espere ou fale com o administrador.' },
                    429, headers);
      }
      const tk = crypto.randomUUID() + '-' + crypto.randomUUID();
      const agoraIso = new Date().toISOString();
      const exp = new Date(Date.now() + RESET_MIN * 60 * 1000).toISOString();
      await env.POKER_DB.prepare(
        'INSERT INTO senha_reset (token, usuario_id, expira_em, criado_em, ip) VALUES (?,?,?,?,?)')
        .bind(tk, u.id, exp, agoraIso, String(ip || '')).run();
      // Faxina barata das janelas vencidas, para a tabela nao crescer sem limite.
      await env.POKER_DB.prepare('DELETE FROM senha_reset WHERE expira_em < ? AND usado_em IS NULL')
        .bind(new Date(Date.now() - 7 * 86400 * 1000).toISOString()).run();
      return json({ ok: true, token: tk, expira_em: exp, minutos: RESET_MIN,
                    nome: u.nome }, 200, headers);
    }

    // ── Recuperar senha: definir a nova ─────────────────────────────────
    if (body.action === 'senha-redefinir') {
      if (!env.POKER_DB) return json({ error: 'indisponivel' }, 503, headers);
      await contasMigrar(env.POKER_DB);
      const tk = String(body.token || '');
      const nova = String(body.senhaNova || '');
      if (nova.length < 8) {
        return json({ error: 'senha_curta',
                      detail: 'A nova senha precisa de ao menos 8 caracteres.' }, 400, headers);
      }
      const r = await env.POKER_DB.prepare(
        'SELECT token, usuario_id, expira_em, usado_em FROM senha_reset WHERE token = ?')
        .bind(tk).first();
      if (!r) return json({ error: 'invalido', detail: 'Pedido nao encontrado. Comece de novo.' }, 404, headers);
      // Uso unico: sem isso a janela viraria uma chave permanente para a conta.
      if (r.usado_em) {
        return json({ error: 'usado', detail: 'Este pedido ja foi usado. Comece de novo.' }, 409, headers);
      }
      if (new Date(r.expira_em) <= new Date()) {
        return json({ error: 'expirado',
                      detail: 'O tempo para redefinir terminou. Peca de novo.' }, 410, headers);
      }
      const agoraIso = new Date().toISOString();
      const salt = hexDe(crypto.getRandomValues(new Uint8Array(16)));
      const hash = await derivaSenha(nova, salt);
      await env.POKER_DB.prepare(
        'UPDATE usuario SET senha_hash = ?, salt = ?, reset_em = ? WHERE id = ?')
        .bind(hash, salt, agoraIso, r.usuario_id).run();
      await env.POKER_DB.prepare('UPDATE senha_reset SET usado_em = ? WHERE token = ?')
        .bind(agoraIso, tk).run();
      // Encerra tudo que estava aberto: se a redefinicao nao foi a dona da conta,
      // quem estava dentro sai; se foi ela, ela entra de novo com a senha nova.
      await env.POKER_DB.prepare('DELETE FROM sessao WHERE usuario_id = ?').bind(r.usuario_id).run();
      await env.POKER_DB.prepare('UPDATE senha_pedido SET atendido = 1 WHERE usuario_id = ?')
        .bind(r.usuario_id).run();
      // NAO devolve sessao: entrar com a senha nova prova que ela ficou como a
      // pessoa quis, e um erro de digitacao aparece agora e nao amanha.
      return json({ ok: true }, 200, headers);
    }

    // ── Trocar a PROPRIA senha ──────────────────────────────────────
    // Antes so o admin trocava senha, pela aba Usuarios. Isso obrigava a senha
    // nova a trafegar por Teams ate chegar em quem ia usar, e senha definida por
    // terceiro tende a nunca ser trocada — fica a padrao que todo mundo conhece.
    //
    // EXIGE CONTA (token de sessao). Quem entrou pela senha compartilhada nao tem
    // senha individual: aceitar aqui trocaria a senha de qual pessoa?
    if (body.action === 'senha-alterar') {
      if (!env.POKER_DB) return json({ error: 'indisponivel' }, 503, headers);
      await contasMigrar(env.POKER_DB);
      const ident = await identifica(env, body);
      if (!ident || !ident.usuario) {
        return json({ error: 'sem_conta',
                      detail: 'Entre com sua conta para trocar a senha. A senha compartilhada ' +
                              'do time nao e individual e nao pode ser alterada aqui.' }, 403, headers);
      }
      const atual = String(body.senhaAtual || '');
      const nova = String(body.senhaNova || '');
      if (nova.length < 8) {
        return json({ error: 'senha_curta',
                      detail: 'A nova senha precisa de ao menos 8 caracteres.' }, 400, headers);
      }
      if (nova === atual) {
        return json({ error: 'igual',
                      detail: 'A nova senha e igual a atual.' }, 400, headers);
      }
      const u = await env.POKER_DB.prepare(
        'SELECT id, senha_hash, salt FROM usuario WHERE id = ?').bind(ident.usuario.id).first();
      if (!u) return json({ error: 'nao_encontrado' }, 404, headers);
      // Confere a senha ATUAL. Sem isso, um token vazado trocaria a senha e
      // trancaria a pessoa fora da propria conta.
      const hAtual = await derivaSenha(atual, u.salt);
      if (!igualSeguro(hAtual, u.senha_hash)) {
        // Conta a tentativa: sem limite, o campo "senha atual" seria um oraculo
        // para adivinhar a senha de quem deixou a sessao aberta.
        await contaTentativa(env, ip, 'senha-alterar');
        return json({ error: 'credencial',
                      detail: 'Senha atual incorreta.' }, 401, headers);
      }
      const saltN = hexDe(crypto.getRandomValues(new Uint8Array(16)));
      const hashN = await derivaSenha(nova, saltN);
      await env.POKER_DB.prepare('UPDATE usuario SET senha_hash = ?, salt = ? WHERE id = ?')
        .bind(hashN, saltN, u.id).run();
      // Encerra TODAS as sessoes da pessoa e devolve uma nova: trocar senha e o
      // gesto de quem suspeita de acesso indevido, e manter as outras sessoes de
      // pe esvaziaria o sentido. Devolver token novo evita expulsar quem trocou.
      await env.POKER_DB.prepare('DELETE FROM sessao WHERE usuario_id = ?').bind(u.id).run();
      const tk = crypto.randomUUID() + '-' + crypto.randomUUID();
      const agoraIso = new Date().toISOString();
      const exp = new Date(Date.now() + SESSAO_H * 3600 * 1000).toISOString();
      await env.POKER_DB.prepare(
        'INSERT INTO sessao (token, usuario_id, expira_em, criado_em) VALUES (?,?,?,?)')
        .bind(tk, u.id, exp, agoraIso).run();
      // Resolve pedido de recuperacao em aberto: a pessoa se resolveu sozinha, e
      // deixar na fila faria o admin trocar a senha que ela acabou de definir.
      await env.POKER_DB.prepare('UPDATE senha_pedido SET atendido = 1 WHERE usuario_id = ?')
        .bind(u.id).run();
      return json({ ok: true, token: tk, expira_em: exp }, 200, headers);
    }

    if (body.action === 'logout') {
      if (env.POKER_DB && body.token) {
        await contasMigrar(env.POKER_DB);
        await env.POKER_DB.prepare('DELETE FROM sessao WHERE token = ?').bind(String(body.token)).run();
      }
      return json({ ok: true }, 200, headers);
    }

    // Quem sou eu — o painel usa para saber o papel e mostrar so o que cabe.
    /* ═══ ?antiga=1: REGISTRO E RELATORIO (PRD RF-33) ══════════════════════
     * `uso-antiga`: qualquer sessao valida registra que abriu uma pagina antiga
     * com a saida de emergencia. A pagina vem de uma lista fechada — o campo
     * nao vira deposito de texto livre. `uso-antiga-relatorio`: so admin. */
    if (body.action === 'uso-antiga') {
      // Qualquer papel registra: a pergunta e so "ha sessao", e exigePapel ja responde.
      const permUso = await exigePapel(env, body, ['admin', 'analista', 'dev', 'consulta'], headers);
      if (permUso.recusa) return permUso.recusa;
      const identUA = permUso.ident;
      const PAGINAS_ANTIGAS = ['admin.html', 'dev.html', 'gantt.html', 'poker.html', 'follow.html',
                               'importar.html', 'mensageria.html', 'projetos.html'];
      const pg = String(body.pagina || '').trim().toLowerCase();
      if (!PAGINAS_ANTIGAS.includes(pg)) return json({ error: 'pagina' }, 400, headers);
      if (!env.POKER_DB) return json({ ok: true, registrado: false }, 200, headers);
      await contasMigrar(env.POKER_DB);
      await env.POKER_DB.prepare('INSERT INTO uso_antiga (usuario_id, pagina, em) VALUES (?, ?, ?)')
        .bind(identUA.usuario ? identUA.usuario.id : null, pg, new Date().toISOString()).run();
      return json({ ok: true, registrado: true }, 200, headers);
    }
    if (body.action === 'uso-antiga-relatorio') {
      if (!env.POKER_DB) return json({ error: 'indisponivel' }, 503, headers);
      const permUA = await exigePapel(env, body, ['admin'], headers);
      if (permUA.recusa) return permUA.recusa;
      await contasMigrar(env.POKER_DB);
      const dias = Math.min(180, Math.max(1, parseInt(body.dias, 10) || 30));
      const desde = new Date(Date.now() - dias * 86400 * 1000).toISOString();
      const r = await env.POKER_DB.prepare(
        `SELECT u.login AS login, u.nome AS nome, x.pagina AS pagina, COUNT(*) AS vezes, MAX(x.em) AS ultima
           FROM uso_antiga x LEFT JOIN usuario u ON u.id = x.usuario_id
          WHERE x.em >= ? GROUP BY x.usuario_id, x.pagina ORDER BY ultima DESC LIMIT 500`).bind(desde).all();
      return json({ ok: true, dias, linhas: r.results || [] }, 200, headers);
    }

    /* ═══ AVISOS AO TIME DE PRODUTO: CONFIGURACAO, TESTE E REGISTRO ═══════
     * So admin. `avisos-config` com op ler/gravar; `avisos-teste` manda uma
     * mensagem agora (mesmo desligado, para conferir antes de ligar);
     * `avisos-log` devolve as ultimas tentativas. Ver AVISO_EVENTOS. */
    if (body.action === 'avisos-config' || body.action === 'avisos-teste' || body.action === 'avisos-log') {
      if (!env.POKER_DB) return json({ error: 'indisponivel', detail: 'O banco (D1) do Worker nao esta ligado.' }, 503, headers);
      const permAvP = await exigePapel(env, body, ['admin'], headers);
      if (permAvP.recusa) return permAvP.recusa;
      const quemAvP = (permAvP.ident.usuario && (permAvP.ident.usuario.nome || permAvP.ident.usuario.login)) || 'admin';
      const dbAv = env.POKER_DB;
      const estado = async () => ({
        config: await avisoConfigLer(dbAv),
        eventos: AVISO_EVENTOS,
        faltando: mensageriaFaltando(env),
        url: String(env.MENSAGERIA_URL || MENSAGERIA_URL_PADRAO),
        token_url: String(env.MENSAGERIA_TOKEN_URL || MENSAGERIA_TOKEN_URL_PADRAO),
        cliente: String(env.MENSAGERIA_CLIENT_ID || ''),
      });
      if (body.action === 'avisos-log') {
        await avisoTabelas(dbAv);
        const r = await dbAv.prepare('SELECT em, evento, codigo, situacao, status, mensagem_id, detalhe FROM aviso_envio ORDER BY em DESC LIMIT 50').all();
        return json({ ok: true, linhas: r.results || [] }, 200, headers);
      }
      if (body.action === 'avisos-teste') {
        const n = avisoConfigNormaliza(Object.assign({}, body.config || await avisoConfigLer(dbAv), { ligado: true }));
        if (n.erro) return json({ error: 'config', detail: n.erro }, 400, headers);
        const falta = mensageriaFaltando(env);
        if (falta.length) return json({ error: 'credencial', detail: 'Falta configurar no Worker: ' + falta.join(', ') + '.' }, 409, headers);
        let r;
        try { r = await mensageriaEnvia(env, n.cfg, avisoTexto({ tipo: 'teste', quem: quemAvP }, null), 'roadmap:teste:' + crypto.randomUUID()); }
        catch (e) { r = { ok: false, status: 0, id: '', detalhe: String((e && e.message) || e).slice(0, 300) }; }
        await avisoRegistra(dbAv, 'teste', '', { situacao: r.ok ? 'enviado' : 'falhou', status: r.status, id: r.id, detalhe: r.detalhe });
        if (!r.ok) return json({ error: 'envio', status: r.status, detail: r.detalhe || ('A mensageria respondeu ' + r.status) }, 502, headers);
        return json({ ok: true, mensagem_id: r.id }, 200, headers);
      }
      if (String(body.op || 'ler') === 'gravar') {
        const n = avisoConfigNormaliza(body.config);
        if (n.erro) return json({ error: 'config', detail: n.erro }, 400, headers);
        n.cfg.atualizado_em = new Date().toISOString();
        n.cfg.por = quemAvP;
        await avisoTabelas(dbAv);
        await dbAv.prepare("INSERT INTO aviso_config (chave, corpo) VALUES ('produto', ?) ON CONFLICT(chave) DO UPDATE SET corpo = excluded.corpo")
          .bind(JSON.stringify(n.cfg)).run();
      }
      return json(Object.assign({ ok: true }, await estado()), 200, headers);
    }

    /* ═══ AVISOS LIDOS (PRD RF-07) ════════════════════════════════════════
     * `op: 'listar'` devolve as chaves lidas pela conta (as 1000 mais novas);
     * `op: 'marcar'` grava ate 200 chaves. So conta propria: a senha
     * compartilhada nao tem pessoa, e um lido sem dono nao serve a ninguem. */
    if (body.action === 'avisos-lidos') {
      if (!env.POKER_DB) return json({ error: 'indisponivel' }, 503, headers);
      const permAv = await exigePapel(env, body, ['admin', 'analista', 'dev', 'consulta'], headers);
      if (permAv.recusa) return permAv.recusa;
      const uAv = permAv.ident.usuario;
      if (!uAv) return json({ error: 'sem_conta', detail: 'Avisos lidos exigem login com conta propria.' }, 400, headers);
      await contasMigrar(env.POKER_DB);
      if (String(body.op || 'listar') === 'marcar') {
        const chaves = (Array.isArray(body.chaves) ? body.chaves : []).map(c => String(c || '').slice(0, 160)).filter(Boolean).slice(0, 200);
        const agoraAv = new Date().toISOString();
        for (const ch of chaves) {
          await env.POKER_DB.prepare('INSERT OR IGNORE INTO aviso_lido (usuario_id, chave, lido_em) VALUES (?, ?, ?)')
            .bind(uAv.id, ch, agoraAv).run();
        }
        return json({ ok: true, marcadas: chaves.length }, 200, headers);
      }
      const rAv = await env.POKER_DB.prepare(
        'SELECT chave FROM aviso_lido WHERE usuario_id = ? ORDER BY lido_em DESC LIMIT 1000').bind(uAv.id).all();
      return json({ ok: true, chaves: (rAv.results || []).map(x => x.chave) }, 200, headers);
    }

    /* ═══ RASCUNHO DA ENTREGA (PRD RF-09 e RF-10) ══════════════════════════
     * `rascunho-ler { id }` e `rascunho-gravar { id, texto, horas }`. So o DONO
     * da demanda (o mesmo criterio de nomes da API, `demandaDaConta`) le e grava
     * o proprio rascunho; texto vazio apaga. Fica no D1, por conta: segue o dev
     * em outro aparelho e nunca entra na base publica. */
    if (body.action === 'rascunho-ler' || body.action === 'rascunho-gravar') {
      if (!env.POKER_DB) return json({ error: 'indisponivel' }, 503, headers);
      const permR = await exigePapel(env, body, ['admin', 'analista', 'dev'], headers);
      if (permR.recusa) return permR.recusa;
      const uR = permR.ident.usuario;
      if (!uR) return json({ error: 'sem_conta', detail: 'O rascunho exige login com conta propria.' }, 400, headers);
      const idR = limpaTexto(body.id, 60);
      if (!idR) return json({ error: 'id', detail: 'Informe o id da demanda.' }, 400, headers);
      const baseR = JSON.parse(await (await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } })).text());
      const mR = ((baseR && baseR.melhorias) || []).find(x => x && x.id === idR);
      if (!mR) return json({ error: 'nao_encontrada' }, 404, headers);
      if (!demandaDaConta(mR, permR.ident)) {
        return json({ error: 'nao_sua', detail: 'O rascunho da entrega e de quem esta com a demanda (' + (mR.dev || 'sem responsavel') + ').' }, 403, headers);
      }
      await contasMigrar(env.POKER_DB);
      if (body.action === 'rascunho-ler') {
        const rr = await env.POKER_DB.prepare('SELECT texto, horas, atualizado_em FROM entrega_rascunho WHERE usuario_id = ? AND melhoria_id = ?')
          .bind(uR.id, idR).first();
        return json(Object.assign({ ok: true }, rr || {}), 200, headers);
      }
      const textoR = String(body.texto == null ? '' : body.texto).slice(0, 8000);
      if (!textoR.trim()) {
        await env.POKER_DB.prepare('DELETE FROM entrega_rascunho WHERE usuario_id = ? AND melhoria_id = ?').bind(uR.id, idR).run();
        return json({ ok: true, apagado: true }, 200, headers);
      }
      const horasR = Number(body.horas);
      const agoraR = new Date().toISOString();
      await env.POKER_DB.prepare(`INSERT INTO entrega_rascunho (usuario_id, melhoria_id, texto, horas, atualizado_em) VALUES (?, ?, ?, ?, ?)
                                   ON CONFLICT(usuario_id, melhoria_id) DO UPDATE SET texto = excluded.texto, horas = excluded.horas, atualizado_em = excluded.atualizado_em`)
        .bind(uR.id, idR, textoR, Number.isFinite(horasR) && horasR >= 0 ? horasR : null, agoraR).run();
      return json({ ok: true, atualizado_em: agoraR }, 200, headers);
    }

    if (body.action === 'quem-sou') {
      const ident = await identifica(env, body);
      if (!ident) return json({ error: 'credencial' }, 401, headers);
      /* DIFERENCA NO ESPELHO VIRA AVISO NO SINO DA AREA DE PRODUTO (PRD, Fase 4):
         a ultima comparacao vai junto so para quem e da area, e so com o
         espelho ligado — uma consulta curta, sem custo para os demais. */
      let espelho_dif = 0;
      if (espelhoLigado(env) && env.POKER_DB && ident.usuario && ident.usuario.area_produto) {
        const u = await espelhoUltima(env.POKER_DB);
        espelho_dif = u ? Number(u.diferencas) || 0 : 0;
      }
      return json({ ok: true, papel: ident.papel, usuario: ident.usuario,
                    legado: !ident.usuario, espelho_dif, esteira_qa: ESTEIRA_QA_LIGADA }, 200, headers);
    }

    /* ═══ O ESPELHO DA BASE NO D1 (PRD RF-35/36, passo 1) — so admin ═══════
     *   op `status`      → a ultima comparacao e se o espelho esta ligado;
     *   op `comparar`    → compara agora (o mesmo do cron) e grava o resultado;
     *   op `sincronizar` → leva ao D1 o que difere, ate o teto por chamada; a
     *                      tela repete enquanto `restam` > 0 (a carga inicial
     *                      e esta mesma operacao com o D1 vazio). */
    /* ═══ A CHAVE DO LINK DE VISUALIZACAO, SO PARA O ADMIN ══════════════════
     * O link sem login (Planejamento no app, Gantt antigo) leva `&k=` com a
     * VIEW_CHAVE, que o Worker confere na leitura. A chave NAO vai no codigo do
     * site (o repositorio e publico): quem copia o link pede a chave aqui, com
     * a sessao de admin, e so quem recebe o link consegue ler. Trocar a chave
     * (`wrangler secret put VIEW_CHAVE`) invalida os links antigos. */
    if (body.action === 'chave-visualizacao') {
      const permV = await exigePapel(env, body, ['admin'], headers);
      if (permV.recusa) return permV.recusa;
      return json({ ok: true, chave: String(env.VIEW_CHAVE || '').trim() }, 200, headers);
    }

    /* A FILA DO AVISO AO DASH (admin): quantos esperam, o mais antigo e a
       ultima consulta do n8n — "o dash parou de atualizar" comeca por aqui. */
    if (body.action === 'dash-saida') {
      const permD = await exigePapel(env, body, ['admin'], headers);
      if (permD.recusa) return permD.recusa;
      const db = env.POKER_DB;
      if (!db) return json({ error: 'indisponivel', detail: 'O banco D1 não está disponível neste ambiente.' }, 503, headers);
      try {
        return json(Object.assign({ ok: true, ligado: dashLigado(env) }, await dashSituacao(db)), 200, headers);
      } catch (e) {
        return json({ error: 'dash', detail: 'A fila do dash falhou: ' + String((e && e.message) || e).slice(0, 200) }, 502, headers);
      }
    }

    if (body.action === 'espelho-d1') {
      const permE = await exigePapel(env, body, ['admin'], headers);
      if (permE.recusa) return permE.recusa;
      const db = env.POKER_DB;
      if (!db) return json({ error: 'indisponivel', detail: 'O banco D1 não está disponível neste ambiente.' }, 503, headers);
      const ligado = espelhoLigado(env);
      const op = String(body.op || 'status');
      try {
        if (op === 'status') return json({ ok: true, ligado, ultima: await espelhoUltima(db) }, 200, headers);
        if (!ligado) return json({ error: 'desligado', detail: 'O espelho no D1 está desligado (variável ESPELHO_D1 do Worker).' }, 409, headers);
        if (op === 'comparar') return json({ ok: true, ligado, ultima: await espelhoCompara(env, gh, 'manual') }, 200, headers);
        if (op === 'sincronizar') {
          const r = await espelhoSincroniza(db, await espelhoDaBaseNoArquivo(gh), ESPELHO_MAX_LINHAS); // com teto explicito: le o D1 de verdade
          console.log(JSON.stringify({ acao: 'espelho-sincronizar', ok: true, gravadas: r.gravadas, apagadas: r.apagadas, restam: r.restam }));
          return json(Object.assign({ ok: true }, r), 200, headers);
        }
        return json({ error: 'op', detail: 'Operação desconhecida.' }, 400, headers);
      } catch (e) {
        console.log(JSON.stringify({ acao: 'espelho-d1', ok: false, op, motivo: String((e && e.message) || e) }));
        return json({ error: 'espelho', detail: 'O espelho no D1 falhou: ' + String((e && e.message) || e).slice(0, 200) }, 502, headers);
      }
    }

    // Gestao de usuarios — so admin.
    /* ═══ ASSINAR (OU RETIRAR) A APROVACAO DE UM SPIKE ══════════════════════
     *
     * ROTA PROPRIA, e nao um campo do `publish`. A assinatura e a autorizacao:
     * ela precisa dizer QUEM assinou, e isso so tem valor se vier da sessao. Se
     * fosse um campo publicado pela tela, bastaria mandar tres nomes.
     *
     * Por isso aqui nao se le nada do corpo sobre a identidade — nem `login`,
     * nem `nome`. So o `id` da demanda e se e assinatura ou retirada. */
    /* ═══ QUEM TEM CONTA DESATIVADA ═══════════════════════════════════════
     *
     * "Tenho dev que nao esta ativo e nao tem demanda e esta aparecendo no
     *  filtro. Trazer apenas o que estao ativos."
     *
     * Sao NOMES, e nao contas: o filtro do Admin trabalha com o nome que aparece
     * na demanda, e e por ele que a comparacao tem de ser feita. Vai o
     * `nome_demandas` e o `nome` da conta, porque os dois aparecem na base —
     * "Crisley Almeida" na demanda e "Crisley Matheus" na conta.
     *
     * ROTA PROPRIA, pelo mesmo motivo do `spike-aprovadores`: consulta ao banco
     * de contas nao entra no caminho de leitura. Ja derrubei a tela inteira uma
     * vez fazendo isso. */
    if (body.action === 'devs-inativos') {
      if (!(await leituraLiberadaAsync(body))) return json({ error: 'credencial' }, 401, headers);
      let nomes = [];
      if (env.POKER_DB) {
        try {
          const r = await env.POKER_DB.prepare(
            'SELECT nome, nome_demandas FROM usuario WHERE ativo = 0').all();
          const fora = new Set();
          for (const u of (r.results || [])) {
            String(u.nome_demandas || '').split(/[\/,;]/).forEach(x => {
              const t = x.trim(); if (t) fora.add(t);
            });
            const n = String(u.nome || '').trim();
            if (n) fora.add(n);
          }
          nomes = [...fora];
        } catch (_) { nomes = []; }
      }
      return json({ ok: true, nomes }, 200, headers);
    }

    /* OS COLABORADORES DA AUDAX, para o campo Solicitante sugerir enquanto se
       digita e gravar o e-mail junto do nome. So quem edita demanda pede: a
       lista tem o e-mail de todo mundo, e o link de consulta nao precisa dela.
       Rota propria pelo mesmo motivo do `devs-inativos`: falha aqui nao pode
       derrubar a leitura da base. */
    if (body.action === 'colaboradores') {
      if (!(await ehDev())) return json({ error: 'credencial' }, 401, headers);
      const c = await colaboradoresWorkos(env);
      return json(Object.assign({ ok: true }, c), 200, headers);
    }

    /* QUEM PODE ASSINAR SPIKE. Rota propria, e nao um extra do `dados`: a tela
       pede UMA vez ao carregar, e uma falha aqui nao pode derrubar a leitura da
       base. Nao roda migracao — ver a nota em `spikeAprovadores`. */
    /* ═══ O REGISTRO DE ERROS DA TELA (AX-2751, 27/12/2026) ═════════════════
     * Ninguem ficava sabendo do erro que aconteceu na tela de alguem: so quem
     * viu o aviso. A tela manda o erro por tras (sendBeacon, sem esperar) com
     * um codigo curto que ela mesma gerou e ja mostrou na mensagem ("E-7F3A"),
     * e o suporte acha o registro por ele. Sem autenticacao (o erro pode ser a
     * propria sessao), com o freio por IP do LIMITES e tudo cortado no tamanho;
     * com sessao, o login vai junto. Quem le e so o admin (`erro-listar`). */
    if (body.action === 'erro-registrar' || body.action === 'erro-listar') {
      const dbE = env.POKER_DB;
      if (!dbE) return json({ error: 'sem_banco' }, 503, headers);
      await errosMigrar(dbE);
      if (body.action === 'erro-listar') {
        const permE = await exigePapel(env, body, ['admin'], headers);
        if (permE.recusa) return permE.recusa;
        const limE = Math.min(Math.max(parseInt(body.limite, 10) || 100, 1), 500);
        const codE = String(body.codigo || '').trim().toUpperCase().slice(0, 12);
        const rsE = codE
          ? await dbE.prepare('SELECT * FROM erro_tela WHERE codigo = ? ORDER BY em DESC LIMIT ?').bind(codE, limE).all()
          : await dbE.prepare('SELECT * FROM erro_tela ORDER BY em DESC LIMIT ?').bind(limE).all();
        return json({ ok: true, erros: rsE.results || [] }, 200, headers);
      }
      const corta = (v, n) => String(v == null ? '' : v).slice(0, n);
      const codigoE = /^E-[0-9A-F]{4,8}$/.test(String(body.codigo || '')) ? String(body.codigo) : 'E-' + Math.random().toString(16).slice(2, 6).toUpperCase();
      const identE = body.token ? await identifica(env, body).catch(() => null) : null;
      const loginE = (identE && identE.usuario && identE.usuario.login) || (identE ? identE.papel : '');
      try {
        await dbE.prepare('INSERT INTO erro_tela (codigo, em, login, tela, tipo, status, mensagem, detalhe, navegador) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(codigoE, new Date().toISOString(), corta(loginE, 80), corta(body.tela, 200), corta(body.tipo, 40),
                parseInt(body.status, 10) || null, corta(body.mensagem, 500), corta(body.detalhe, 2000),
                corta(request.headers.get('User-Agent'), 300)).run();
        // Arrumacao de vez em quando: o registro guarda 30 dias.
        if (Math.random() < 0.02) await dbE.prepare('DELETE FROM erro_tela WHERE em < ?').bind(new Date(Date.now() - 30 * 864e5).toISOString()).run();
      } catch (e) { return json({ error: 'falha_registro' }, 500, headers); }
      return json({ ok: true, codigo: codigoE }, 200, headers);
    }

    if (body.action === 'spike-aprovadores') {
      if (!(await leituraLiberadaAsync(body))) return json({ error: 'credencial' }, 401, headers);
      return json({ ok: true, aprovadores: await spikeAprovadores(env),
                    assinaturas: SPIKE_ASSINATURAS }, 200, headers);
    }

    if (body.action === 'spike-assinar') {
      const identS = await identifica(env, body);
      const uS = identS && identS.usuario;
      if (!uS) {
        return json({ error: 'sessao',
                      detail: 'Entre com a sua conta para assinar — a assinatura ' +
                              'registra quem aprovou, e senha compartilhada não diz quem é.' },
                    401, headers);
      }
      const podem = await spikeAprovadores(env);
      if (!podem.some(a => String(a.login).toLowerCase() === String(uS.login).toLowerCase())) {
        return json({ error: 'nao_aprovador',
                      detail: 'Sua conta não está marcada como aprovadora de spike. ' +
                              'Um admin habilita isso na aba Usuários.' }, 403, headers);
      }
      const idS = String(body.id || '').trim();
      if (!idS) return json({ error: 'id_obrigatorio' }, 400, headers);
      const retirar = body.retirar === true;

      const metaS = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
      if (!metaS.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const fileS = await metaS.json();
      const rawS = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } });
      if (!rawS.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      const atualS = JSON.parse(await rawS.text());
      const mS = (atualS.melhorias || []).find(x => x && x.id === idS);
      if (!mS) return json({ error: 'nao_encontrada' }, 404, headers);
      if (!mS.spike) {
        return json({ error: 'nao_e_spike',
                      detail: 'Esta demanda não está marcada como spike.' }, 400, headers);
      }
      const antesS = Array.isArray(mS.spike_aprovacoes) ? mS.spike_aprovacoes : [];
      const meu = String(uS.login).toLowerCase();
      if (retirar) {
        mS.spike_aprovacoes = antesS.filter(a =>
          String((a && a.login) || '').toLowerCase() !== meu);
      } else {
        // Uma por pessoa: reassinar nao vira duas.
        if (antesS.some(a => String((a && a.login) || '').toLowerCase() === meu)) {
          return json({ ok: true, ja: true,
                        aprovacoes: spikeAprovacoesValidas(mS, podem),
                        faltam: Math.max(0, SPIKE_ASSINATURAS -
                          spikeAprovacoesValidas(mS, podem).length) }, 200, headers);
        }
        mS.spike_aprovacoes = antesS.concat([{
          login: uS.login,
          nome: uS.nome_demandas || uS.nome || uS.login,
          em: new Date().toISOString(),
        }]);
      }
      await conferirGitDasVencidas(env, atualS);   // a vencida sem main volta ao dev
      promoveAreaVencida(atualS);   // 5 dias uteis na area: segue para o PM/PO (toda gravacao)
      await esteiraQaAtribui(env, atualS, _histFila);   // esteira de QA: quem testa (EP-035)
      carimbaCasoDeUso(atualS);   // entrou em Em aprovacao de requisitos: abre o caso de uso
      tiraInicioDoBacklog(atualS);   // voltou ao Backlog: sem data de inicio
      marcaDadosBiPorTema(atualS);   // tema de dados: flag Dados/BI
      atualS.atualizado_em = new Date().toISOString();
      const putS = await gh('contents/' + FILE_PATH, {
        method: 'PUT',
        body: JSON.stringify({
          message: 'chore: spike ' + (retirar ? 'assinatura retirada' : 'assinada') +
                   ' por ' + uS.login,
          content: toB64(textoDaBase(atualS)), sha: fileS.sha }),
      });
      if (!putS.ok) {
        return json({ error: 'Falha ao salvar', detail: await putS.text() }, 502, headers);
      }
      const valem = spikeAprovacoesValidas(mS, podem);
      return json({ ok: true, aprovacoes: valem,
                    faltam: Math.max(0, SPIKE_ASSINATURAS - valem.length),
                    atualizado_em: atualS.atualizado_em }, 200, headers);
    }

    if (body.action === 'usuarios') {
      if (!env.POKER_DB) return json({ error: 'indisponivel' }, 503, headers);
      // Mesmo ponto das outras rotas. temNivel compara por hierarquia (NIVEL) e
      // aqui o minimo era admin, que e o topo — o efeito e identico, e passar pelo
      // exigePapel faz a recusa trazer a instrucao em vez de sair seca.
      const permU = await exigePapel(env, body, ['admin'], headers);
      if (permU.recusa) return permU.recusa;
      const identU = permU.ident;
      await contasMigrar(env.POKER_DB);
      const op = String(body.op || 'listar');

      if (op === 'listar') {
        // `email` ja vem na consulta: e dele que sai a sugestao de nome para as
        // demandas, montada abaixo. O seletor do Admin so conhece nomes que ja
        // aparecem em alguma demanda — para um dev novo, que por definicao nao tem
        // nenhuma, nao havia nada certo para escolher.
        const r = await env.POKER_DB.prepare(
          `SELECT id, login, nome, email, papel, ativo, pendente, criado_em, ultimo_acesso,
                  nome_demandas, reset_em, aprova_spike, interface_nova, area_produto,
                  kanban_livre, marca_comite, qa, v2_id
             FROM usuario ORDER BY pendente DESC, nome`).all();
        // Pedidos de senha em aberto, para o admin resolver na mesma tela.
        const p = await env.POKER_DB.prepare(
          `SELECT p.id, p.criado_em, u.login, u.nome
             FROM senha_pedido p JOIN usuario u ON u.id = p.usuario_id
            WHERE p.atendido = 0 ORDER BY p.criado_em`).all();
        // Redefinicoes proprias dos ultimos 30 dias. A liberacao e automatica, entao
        // esta lista e o unico lugar onde um abuso apareceria.
        const resets = await env.POKER_DB.prepare(
          `SELECT s.criado_em, s.usado_em, s.ip, u.login, u.nome
             FROM senha_reset s JOIN usuario u ON u.id = s.usuario_id
            WHERE s.criado_em > ? ORDER BY s.criado_em DESC LIMIT 40`)
          .bind(new Date(Date.now() - 30 * 86400 * 1000).toISOString()).all();
        // `nome_sugerido` vai junto de cada conta: e o nome derivado do e-mail, e
        // e o que o Admin oferece quando a pessoa ainda nao tem demanda nenhuma.
        // Derivar aqui, e nao na tela, mantem UMA implementacao da regra — a
        // mesma que o cadastro usa.
        const comSugestao = (r.results || []).map(u => Object.assign({}, u, {
          nome_sugerido: nomeDemandasDoEmail(u.email, u.nome),
        }));
        return json({ ok: true, usuarios: comSugestao, pedidos: p.results || [],
                      resets: resets.results || [] }, 200, headers);
      }

      // Libera um cadastro pendente, ja definindo a permissao.
      if (op === 'aprovar') {
        const login = String(body.login || '').trim().toLowerCase();
        // Papel EXPLICITO, sem padrao. Antes caia em 'dev' quando o corpo nao
        // mandava o campo — e 'dev' GRAVA. A mesma rota de criar conta usava
        // 'consulta' como padrao: dois padroes para a mesma decisao, e o inseguro
        // ficou no caminho mais usado, que e liberar um cadastro pendente.
        //
        // Padrao seguro seria 'consulta', mas exigir e melhor que adivinhar: liberar
        // alguem como somente-leitura sem querer gera um "nao consigo salvar" no dia
        // seguinte. Quem aprova diz o papel.
        if (!PAPEIS.includes(body.papel)) {
          return json({ error: 'papel_obrigatorio',
                        detail: 'Escolha o papel ao liberar o cadastro: ' + PAPEIS.join(', ') + '.' },
                      400, headers);
        }
        const papel = body.papel;
        const uu = await env.POKER_DB.prepare(
          'SELECT id, nome, email, nome_demandas FROM usuario WHERE login = ?').bind(login).first();
        if (!uu) return json({ error: 'nao_encontrado' }, 404, headers);
        // Conta cadastrada ANTES da derivacao automatica nao tem o campo. Aqui e o
        // ultimo momento em que da para preencher sem incomodar ninguem: a pessoa
        // ainda nao entrou.
        let nomeDem = String(uu.nome_demandas || '').trim();
        if (!nomeDem) {
          nomeDem = nomeDemandasDoEmail(uu.email, uu.nome);
          if (nomeDem) {
            await env.POKER_DB.prepare('UPDATE usuario SET nome_demandas = ? WHERE id = ?')
              .bind(nomeDem, uu.id).run();
          }
        }
        await env.POKER_DB.prepare('UPDATE usuario SET pendente = 0, ativo = 1, papel = ? WHERE id = ?')
          .bind(papel, uu.id).run();
        // O nome volta para a tela: e com ele que o Admin acrescenta a pessoa na
        // lista de devs. Sem estar na lista, ninguem consegue atribuir demanda a
        // ela — e o vinculo automatico ficaria apontando para um nome que nao
        // existe em demanda nenhuma.
        return json({ ok: true, nome_demandas: nomeDem, papel }, 200, headers);
      }

      // Recusa um cadastro pendente: apaga, para nao deixar login ocupado.
      if (op === 'recusar') {
        const login = String(body.login || '').trim().toLowerCase();
        const uu = await env.POKER_DB.prepare(
          'SELECT id, pendente FROM usuario WHERE login = ?').bind(login).first();
        if (!uu) return json({ error: 'nao_encontrado' }, 404, headers);
        // Trava de seguranca: recusar so vale para cadastro que nunca foi liberado.
        // Em conta ativa, o caminho e desativar — que preserva o historico.
        if (!uu.pendente) return json({ error: 'nao_pendente', detail: 'Esta conta ja esta em uso. Use Desativar.' }, 409, headers);
        await env.POKER_DB.prepare('DELETE FROM senha_pedido WHERE usuario_id = ?').bind(uu.id).run();
        await env.POKER_DB.prepare('DELETE FROM usuario WHERE id = ?').bind(uu.id).run();
        return json({ ok: true }, 200, headers);
      }

      if (op === 'criar' || op === 'senha') {
        let login = String(body.login || '').trim().toLowerCase();
        const emailC = String(body.email || '').trim().toLowerCase();
        const nova = String(body.senhaNova || '');
        // Na criacao o login e opcional: sem ele, sai do e-mail. Em `senha` ele e
        // a chave de quem vai trocar, entao continua vindo preenchido.
        if (op === 'criar' && !login && emailC) login = await loginLivre(env.POKER_DB, loginDoEmail(emailC));
        if (!/^[a-z0-9._-]{3,24}$/.test(login)) {
          return json({ error: 'login', detail: 'Informe o e-mail da pessoa.' }, 400, headers);
        }
        if (nova.length < 8) return json({ error: 'senha_curta', detail: 'A senha precisa de ao menos 8 caracteres.' }, 400, headers);
        const salt = hexDe(crypto.getRandomValues(new Uint8Array(16)));
        const hash = await derivaSenha(nova, salt);

        if (op === 'criar') {
          const papel = PAPEIS.includes(body.papel) ? body.papel : 'consulta';
          const nome = limpaTexto(body.nome, 80) || login;
          try {
            await env.POKER_DB.prepare(
              `INSERT INTO usuario (id, login, nome, email, senha_hash, salt, papel, ativo, criado_em)
               VALUES (?,?,?,?,?,?,?,1,?)`)
              .bind('u-' + crypto.randomUUID().slice(0, 8), login, nome, emailC || null, hash, salt, papel,
                    new Date().toISOString()).run();
          } catch (e) {
            return json({ error: 'existe', detail: 'Ja existe usuario com esse login.' }, 409, headers);
          }
          return json({ ok: true, login }, 200, headers);
        }
        const uu = await env.POKER_DB.prepare(
          'SELECT id FROM usuario WHERE login = ? OR email = ?').bind(login, login).first();
        if (!uu) return json({ error: 'nao_encontrado' }, 404, headers);
        await env.POKER_DB.prepare('UPDATE usuario SET senha_hash = ?, salt = ? WHERE id = ?')
          .bind(hash, salt, uu.id).run();
        // trocar senha encerra as sessoes abertas daquela pessoa
        await env.POKER_DB.prepare('DELETE FROM sessao WHERE usuario_id = ?').bind(uu.id).run();
        // Resolve o pedido de recuperacao, se havia um em aberto.
        await env.POKER_DB.prepare('UPDATE senha_pedido SET atendido = 1 WHERE usuario_id = ?')
          .bind(uu.id).run();
        return json({ ok: true }, 200, headers);
      }

      // Contas criadas antes da coluna `email` existir ficaram sem e-mail e so
      // entram pelo login. Isto permite completar o cadastro delas.
      if (op === 'email') {
        const login = String(body.login || '').trim().toLowerCase();
        const novo = String(body.email || '').trim().toLowerCase();
        if (novo && (!novo.endsWith(EMAIL_DOMINIO) || !/^[a-z0-9._%+-]+@/.test(novo))) {
          return json({ error: 'email', detail: 'O e-mail precisa terminar em ' + EMAIL_DOMINIO + '.' }, 400, headers);
        }
        const uu = await env.POKER_DB.prepare('SELECT id FROM usuario WHERE login = ?').bind(login).first();
        if (!uu) return json({ error: 'nao_encontrado' }, 404, headers);
        try {
          await env.POKER_DB.prepare('UPDATE usuario SET email = ? WHERE id = ?')
            .bind(novo || null, uu.id).run();
        } catch (e) {
          return json({ error: 'existe', detail: 'Outra conta já usa esse e-mail.' }, 409, headers);
        }
        return json({ ok: true }, 200, headers);
      }

      // Corrige o nome da pessoa. Nao havia caminho para isto, e o nome nao e
      // cosmetico: aparece no historico do card, na mensagem de commit e na
      // heuristica de posse de quem nao declarou nome nas demandas.
      if (op === 'nome') {
        const login = String(body.login || '').trim().toLowerCase();
        const novo = limpaTexto(body.nome, 80).trim();
        if (novo.length < 3) {
          return json({ error: 'nome', detail: 'Informe o nome completo da pessoa.' }, 400, headers);
        }
        const uu = await env.POKER_DB.prepare('SELECT id FROM usuario WHERE login = ?').bind(login).first();
        if (!uu) return json({ error: 'nao_encontrado' }, 404, headers);
        await env.POKER_DB.prepare('UPDATE usuario SET nome = ? WHERE id = ?').bind(novo, uu.id).run();
        return json({ ok: true, nome: novo }, 200, headers);
      }

      // Define o nome que a conta usa nas demandas. Vazio limpa e volta a heuristica.
      /* O ID NA V2 (AX-2652): o aviso de card na fila de teste vai direto ao QA. */
      if (op === 'v2-id') {
        const login = String(body.login || '').trim().toLowerCase();
        const v2 = String(body.v2_id || '').trim();
        if (v2 && !/^[0-9A-Za-z-]{6,64}$/.test(v2)) {
          return json({ error: 'v2_id', detail: 'O id da V2 tem só letras, números e hífen (como o UUID do cadastro).' }, 400, headers);
        }
        const uu = await env.POKER_DB.prepare('SELECT id FROM usuario WHERE login = ?').bind(login).first();
        if (!uu) return json({ error: 'nao_encontrado' }, 404, headers);
        await env.POKER_DB.prepare('UPDATE usuario SET v2_id = ? WHERE id = ?').bind(v2 || null, uu.id).run();
        return json({ ok: true, v2_id: v2 }, 200, headers);
      }

      if (op === 'nome-demandas') {
        const login = String(body.login || '').trim().toLowerCase();
        const uu = await env.POKER_DB.prepare('SELECT id FROM usuario WHERE login = ?').bind(login).first();
        if (!uu) return json({ error: 'nao_encontrado' }, 404, headers);
        // Guarda normalizado no separador, nao no texto: o acento e a caixa
        // pertencem ao nome como ele esta na demanda, e a comparacao ja normaliza.
        const nomes = String(body.nome_demandas || '').split(/[\/,;]/)
          .map(x => limpaTexto(x, 80).trim()).filter(Boolean);
        if (nomes.length > 5) {
          return json({ error: 'muitos_nomes',
                        detail: 'No maximo 5 nomes. Se precisa de mais, o campo `dev` das ' +
                                'demandas esta grafado de formas demais e vale padronizar.' }, 400, headers);
        }
        await env.POKER_DB.prepare('UPDATE usuario SET nome_demandas = ? WHERE id = ?')
          .bind(nomes.join(' / ') || null, uu.id).run();
        return json({ ok: true, nome_demandas: nomes.join(' / ') }, 200, headers);
      }

      /* A MARCA DE APROVADOR DE SPIKE. Fica junto de `papel` e `ativo` porque e
         a mesma natureza — permissao de conta, e so admin mexe. */
      // Liga ou desliga a interface nova (app AXIS) de uma conta. `login` vazio
      // com `todos_admins` liga para todos os admins ativos de uma vez.
      if (op === 'interface') {
        const liga = body.nova ? 1 : 0;
        if (body.todos_admins) {
          await env.POKER_DB.prepare("UPDATE usuario SET interface_nova = ? WHERE papel = 'admin' AND ativo = 1")
            .bind(liga).run();
          return json({ ok: true, todos_admins: true, nova: !!liga }, 200, headers);
        }
        const loginI = String(body.login || '').trim().toLowerCase();
        const uI = await env.POKER_DB.prepare('SELECT id FROM usuario WHERE login = ?').bind(loginI).first();
        if (!uI) return json({ error: 'nao_encontrado' }, 404, headers);
        await env.POKER_DB.prepare('UPDATE usuario SET interface_nova = ? WHERE id = ?').bind(liga, uI.id).run();
        return json({ ok: true, login: loginI, nova: !!liga }, 200, headers);
      }

      /* A MARCA DE AREA DE PRODUTO. Qualquer admin liga ou desliga (11/11/2026:
         "o admin pode alterar isso, nao so o Fernando"), como as outras marcas
         da conta. Liga so em conta admin ativa, porque e o papel que a regra
         exige (`ehDonoDaSprint`) — marcar um dev nao daria poder nenhum e
         pareceria que deu. E nunca desliga a ultima: sem ninguem na area,
         nenhuma sprint inicia nem fecha. */
      if (op === 'area-produto') {
        const loginP = String(body.login || '').trim().toLowerCase();
        const uP = await env.POKER_DB.prepare(
          'SELECT id, papel, ativo, area_produto FROM usuario WHERE login = ?').bind(loginP).first();
        if (!uP) return json({ error: 'nao_encontrado' }, 404, headers);
        const ligaP = body.produto ? 1 : 0;
        if (ligaP && (uP.papel !== 'admin' || !uP.ativo)) {
          return json({ error: 'so_admin',
                        detail: 'A área de produto vale só para conta admin ativa. Mude o papel da conta para admin antes.' }, 400, headers);
        }
        if (!ligaP && uP.area_produto) {
          const restam = await env.POKER_DB.prepare(
            'SELECT COUNT(*) AS n FROM usuario WHERE area_produto = 1 AND ativo = 1 AND id <> ?').bind(uP.id).first();
          if (!restam || !restam.n) {
            return json({ error: 'ultima_area_produto',
                          detail: 'É a última pessoa da área de produto: sem ninguém, nenhuma sprint inicia nem fecha. Marque outra pessoa antes.' }, 409, headers);
          }
        }
        await env.POKER_DB.prepare('UPDATE usuario SET area_produto = ? WHERE id = ?').bind(ligaP, uP.id).run();
        const qP = await env.POKER_DB.prepare(
          'SELECT COUNT(*) AS n FROM usuario WHERE area_produto = 1 AND ativo = 1').first();
        return json({ ok: true, login: loginP, produto: !!ligaP, area_produto: (qP && qP.n) || 0 }, 200, headers);
      }

      /* KANBAN SEM TRAVAS E MARCA DO COMITE (PRD RF-24): qualquer admin liga ou
         desliga, em qualquer conta, como as outras marcas. A do comite so faz
         diferenca em conta que nao e admin (admin ja marca). */
      /* MARCA QA (EP-035): a mesma regra das outras marcas — qualquer admin liga
         ou desliga, em qualquer conta. */
      if (op === 'kanban-livre' || op === 'marca-comite' || op === 'qa') {
        const col = op === 'kanban-livre' ? 'kanban_livre' : op === 'qa' ? 'qa' : 'marca_comite';
        const loginK = String(body.login || '').trim().toLowerCase();
        const uK = await env.POKER_DB.prepare('SELECT id FROM usuario WHERE login = ?').bind(loginK).first();
        if (!uK) return json({ error: 'nao_encontrado' }, 404, headers);
        const ligaK = body.liga ? 1 : 0;
        await env.POKER_DB.prepare('UPDATE usuario SET ' + col + ' = ? WHERE id = ?').bind(ligaK, uK.id).run();
        return json({ ok: true, login: loginK, [col]: !!ligaK }, 200, headers);
      }

      if (op === 'aprova-spike') {
        const loginA = String(body.login || '').trim().toLowerCase();
        const uA = await env.POKER_DB.prepare(
          'SELECT id FROM usuario WHERE login = ?').bind(loginA).first();
        if (!uA) return json({ error: 'nao_encontrado' }, 404, headers);
        await env.POKER_DB.prepare('UPDATE usuario SET aprova_spike = ? WHERE id = ?')
          .bind(body.aprova ? 1 : 0, uA.id).run();
        const quantos = await env.POKER_DB.prepare(
          'SELECT COUNT(*) AS n FROM usuario WHERE aprova_spike = 1 AND ativo = 1').first();
        /* DEVOLVE QUANTOS SOBRARAM. Com menos de tres aprovadores ativos, nenhum
           spike consegue fechar — e isso tem de aparecer na hora de desmarcar,
           nao no dia em que alguem tentar concluir. */
        return json({ ok: true, aprovadores: (quantos && quantos.n) || 0,
                      minimo: SPIKE_ASSINATURAS }, 200, headers);
      }

      if (op === 'papel' || op === 'ativo') {
        const login = String(body.login || '').trim().toLowerCase();
        const uu = await env.POKER_DB.prepare('SELECT id, papel FROM usuario WHERE login = ?').bind(login).first();
        if (!uu) return json({ error: 'nao_encontrado' }, 404, headers);
        const contaAdmins = async () => {
          const c = await env.POKER_DB.prepare(
            'SELECT COUNT(*) AS n FROM usuario WHERE papel = ? AND ativo = 1').bind('admin').first();
          return (c && c.n) || 0;
        };
        if (op === 'papel') {
          if (!PAPEIS.includes(body.papel)) return json({ error: 'papel_invalido' }, 400, headers);
          // Nao deixa remover o ultimo admin: sem admin ninguem gerencia contas.
          if (uu.papel === 'admin' && body.papel !== 'admin' && (await contaAdmins()) <= 1) {
            return json({ error: 'ultimo_admin', detail: 'Este e o unico admin ativo. Promova outra pessoa antes.' }, 409, headers);
          }
          await env.POKER_DB.prepare('UPDATE usuario SET papel = ? WHERE id = ?').bind(body.papel, uu.id).run();
        } else {
          const ativo = body.ativo ? 1 : 0;
          if (!ativo && uu.papel === 'admin' && (await contaAdmins()) <= 1) {
            return json({ error: 'ultimo_admin', detail: 'Este e o unico admin ativo.' }, 409, headers);
          }
          await env.POKER_DB.prepare('UPDATE usuario SET ativo = ? WHERE id = ?').bind(ativo, uu.id).run();
          if (!ativo) await env.POKER_DB.prepare('DELETE FROM sessao WHERE usuario_id = ?').bind(uu.id).run();
        }
        return json({ ok: true }, 200, headers);
      }
      return json({ error: 'op_invalida' }, 400, headers);
    }

    if (body.action === 'dados') {
      // 401 sinaliza ao painel que ele deve pedir a credencial. O cliente reage
      // ao status, entao nao precisa saber se a trava esta ligada ou nao.
      if (!(await leituraLiberadaAsync(body))) return json({ error: 'credencial' }, 401, headers);
      /* ═══ ESTE CAMINHO NAO TOCA EM NADA ALEM DO ARQUIVO ═══════════════════
       *
       * Aqui eu tinha posto a lista de aprovadores de spike: `JSON.parse` da
       * base inteira, uma consulta ao D1 — com `contasMigrar` junto, que sao
       * dezenas de statements — e `JSON.stringify` de volta. Em TODA leitura.
       *
       * `dados` e a rota mais quente que existe: toda abertura de tela e o
       * polling de 30 segundos de cada aba aberta passam por aqui. O resultado
       * foi a tela inteira em branco, com "Os dados nao foram lidos".
       *
       * Migracao em caminho de leitura e erro de desenho, e nao de ajuste: ela
       * nao pertence a uma rota que so le. Quem precisa da lista pede em
       * `spike-aprovadores`, que e barata e nao bloqueia o carregamento. */
      // `memo: true`: o blob da versao atual pode vir da memoria do isolate (ver `BLOB_MEMO`).
      const rawRes = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(), { headers: { Accept: 'application/vnd.github.raw' }, memo: true });
      if (!rawRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
      /* ═══ O CORPO PASSA DIRETO, SEM VIRAR STRING ═══════════════════════════
       *
       * Era `new Response(await rawRes.text(), ...)`: os 3,24 MB do arquivo
       * eram BAIXADOS INTEIROS, decodificados de UTF-8 para uma string JS e
       * recodificados para sair — tudo para entregar byte por byte o mesmo
       * conteudo que havia chegado.
       *
       * Isso aparecia na tela como "Nao foi possivel ler os dados atualizados
       * (Failed to fetch)". O Cloudflare corta o Worker por recursos e devolve
       * a propria pagina de erro, SEM cabecalho CORS — e o navegador so
       * consegue chamar isso de falha de rede. A mesma confusao da gravacao,
       * agora na LEITURA, que e a rota mais quente que existe: toda abertura de
       * tela e o polling de 30 segundos de cada aba passam por aqui.
       *
       * `rawRes.body` e um ReadableStream. Repassa-lo nao le, nao decodifica e
       * nao aloca o arquivo: o Worker vira um cano. O custo deixa de crescer
       * junto com a base — e a base cresceu 1,7 -> 2,9 -> 3,24 MB enquanto
       * cortavamos custo em volta dela. */
      return new Response(rawRes.body, {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
      });
    }

    /* ═══ A VERSAO DA BASE (24/12/2026, AX-2740) ═════════════════════════════
     * Mesma credencial de `dados`, sem o conteudo: so o `sha` do arquivo, para a
     * releitura de 30 s nao baixar a base que nao mudou. Ver `VERSAO_MEMO`. Fora
     * de LIMITES de proposito: nao devolve a base, e o freio grava no D1 a cada
     * chamada — a releitura de cada aba passaria a custar duas idas ao banco. */
    if (body.action === 'versao') {
      if (!(await leituraLiberadaAsync(body))) return json({ error: 'credencial' }, 401, headers);
      const agoraV = Date.now();
      if (!VERSAO_MEMO.sha || agoraV - VERSAO_MEMO.em >= VERSAO_MEMO_MS) {
        const rV = await gh('contents/' + FILE_PATH);
        const metaV = rV.ok ? await rV.json().catch(() => null) : null;
        if (!metaV || !metaV.sha) return json({ error: 'Falha ao ler a versao' }, 502, headers);
        VERSAO_MEMO.sha = String(metaV.sha);
        VERSAO_MEMO.em = agoraV;
      }
      return json({ ok: true, sha: VERSAO_MEMO.sha }, 200, { 'Cache-Control': 'no-store', ...headers });
    }

    /* ═══ A TRILHA DAS DEMANDAS, DO D1 ═══════════════════════════════════════
     * Mesma credencial de `dados`. A resposta e montada colando os textos das
     * linhas — nada e parseado aqui: `{ "itens": { "<id>": [entradas] } }`. */
    if (body.action === 'historico') {
      if (!(await leituraLiberadaAsync(body))) return json({ error: 'credencial' }, 401, headers);
      if (!env.POKER_DB) return json({ itens: {} }, 200, headers);
      await historicoTabela(env.POKER_DB);
      /* LEITURA INCREMENTAL (19/11/2026). Cada gravacao muda a versao da base, e
         CADA ABA ABERTA buscava a trilha inteira de novo (~1.500 linhas): gravacoes
         x abas x 1.500 foi o grosso do consumo diario do D1 — e no dia 19/11 o
         limite de 5 milhoes de linhas lidas do plano Free estourou e derrubou o
         login. Com `desde` (o `ate` da resposta anterior), vem so o que mudou,
         pelo indice. A resposta traz `ate` para a proxima vez; `>=` repete a
         linha da borda, e quem le substitui por id, sem duplicar. */
      const desde = typeof body.desde === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(body.desde) ? body.desde : '';
      const rh = desde
        ? await env.POKER_DB.prepare('SELECT id, hist, atualizado_em FROM historico_demanda WHERE atualizado_em >= ?').bind(desde).all()
        : await env.POKER_DB.prepare('SELECT id, hist, atualizado_em FROM historico_demanda').all();
      const linhas = (rh && rh.results) || [];
      let ate = desde;
      linhas.forEach(x => { if (x.atualizado_em && x.atualizado_em > ate) ate = x.atualizado_em; });
      const partes = linhas.map(x => JSON.stringify(x.id) + ':' + (x.hist || '[]'));
      return new Response('{"itens":{' + partes.join(',') + '},"ate":' + JSON.stringify(ate) + ',"parcial":' + (desde ? 'true' : 'false') + '}', {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
      });
    }

    /* A CONSULTA DO N8N (aviso ao dash da sprint). Sem conta: quem autentica e o
       token no cabecalho `X-Roadmap-Token`, o mesmo do secret DASH_TOKEN. Responde
       se houve entrada em planejado ou validacao desde a ultima consulta, com os
       eventos, e os tira da fila. */
    if (body.action === 'dash-movimento') {
      if (!dashLigado(env)) return json({ error: 'desligado', detail: 'A fila do dash está desligada.' }, 503, headers);
      if (!(await dashTokenConfere(env, request.headers.get('X-Roadmap-Token')))) return json({ error: 'token' }, 401, headers);
      try {
        const r = await dashConsulta(env.POKER_DB);
        return json(Object.assign({ ok: true, em: new Date().toISOString() }, r), 200, headers);
      } catch (e) {
        console.log(JSON.stringify({ acao: 'dash-movimento', ok: false, motivo: String((e && e.message) || e) }));
        return json({ error: 'dash', detail: 'A fila do dash falhou.' }, 502, headers);
      }
    }

    /* A COPIA DA TRILHA ANTIGA PARA O D1, em lotes, pelo admin. Junta com o que
       ja estiver la (a gravacao dupla pode ter chegado antes), sem repetir. */
    if (body.action === 'historico-importar') {
      if (!(await ehAdmin())) return json({ error: 'senha' }, 401, headers);
      const itens = body.itens && typeof body.itens === 'object' ? body.itens : null;
      if (!itens || Array.isArray(itens)) return json({ error: 'itens invalidos' }, 400, headers);
      if (Object.keys(itens).length > 300) return json({ error: 'lote grande', detail: 'Ate 300 demandas por lote.' }, 413, headers);
      const n = await guardaHistorico(env, itens);
      return json({ ok: true, demandas: n }, 200, headers);
    }

    // ── Login do Admin ──
    if (body.action === 'auth') {
      if (senhaOk(body.senha)) return json({ ok: true }, 200, headers);
      // Senha errada: conta e provoca. O painel reage ao status 401, nao ao corpo,
      // entao a mensagem extra nao muda o comportamento das telas.
      const nAuth = await contaTentativa(env, ip, 'auth');
      return json({ error: 'senha' }, 401, headers);
    }

    // ── Publicação do Admin (estado completo) ──
    /* SO A ALTERACAO NO CORPO: monta o estado completo e segue na rota de sempre,
       logo abaixo. A credencial vem antes de ler a base. */
    if (Object.prototype.hasOwnProperty.call(ACOES_LOTE, body.action)) {
      if (!(await (body.action === 'publish-lote' ? ehAdmin() : ehDev()))) return json({ error: 'senha' }, 401, headers);
      const recusaLote = await loteParaCorpo(gh, body, headers);
      if (recusaLote) return recusaLote;
    }

    if (body.action === 'publish') {
      // admin por conta (token) ou pela senha compartilhada, durante a transicao
      if (!(await ehAdmin())) return json({ error: 'senha' }, 401, headers);
      const data = body.data;
      if (!data || !Array.isArray(data.melhorias)) return json({ error: 'dados invalidos' }, 400, headers);
      /* O TETO DE TAMANHO USA O CABECALHO, e nao um `stringify`. Era um
         `JSON.stringify` de 1,7 MB antes de a gravacao comecar, so para medir. */
      if (tamCorpo > 25 * 1024 * 1024) return json({ error: 'Conteudo muito grande' }, 413, headers);
      /* A BASE E LIDA UMA VEZ SO, e a mesma leitura serve ao conflito, a
         comparacao e a guarda de encolhimento. Eram duas viagens ao GitHub e
         dois parses de 1,7 MB, e e por isso que o publish estourava o limite de
         CPU do Worker.
         A TERCEIRA VIAGEM TAMBEM SUMIU: havia um `contents/` so para ler
         `file.size` e alimentar a guarda de bytes. Com a guarda medindo
         DEMANDAS, o numero sai de `antesPub`, que ja esta na mao — uma ida ao
         GitHub a menos por publicacao, sem perder a protecao. */
      const antesPub = JSON.parse(await (await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } })).text());
      const risco = gravacaoSuspeita(data, 0, null,
                                     (antesPub.melhorias || []).length);
      if (risco) return json({ error: risco }, 409, headers);
      const conf = await conflito(gh, body, headers, antesPub);
      if (conf) return conf;
      // Nada entra em Concluido sem custo registrado. A recusa vem ANTES de
      // registraHistorico: gravar historico de uma publicacao que sera recusada
      // sujaria a trilha com um evento que nao aconteceu.
      /* AS ASSINATURAS DO SPIKE VOLTAM AO OBJETO ANTES DE QUALQUER GUARDA.
         Mesma armadilha ja documentada em `registraHistorico`: as telas montam a
         demanda por lista fechada de campos, e `spike_aprovacoes` nao esta nelas
         — salvar pela aba Dados chegaria aqui sem ele e apagaria as assinaturas.
         E, se a base fosse o corpo, bastaria mandar tres inventadas. */
      preservaAssinaturasSpike(data, antesPub);
      const semHorasPub = entrandoEmConcluidoSemHoras(data, antesPub);
      const semHorasValPub = entrandoEmValidacaoSemHoras(data, antesPub);
      preservaValidacaoArea(data, antesPub);   // so o servidor escreve `area_validada`
      const semHomologPub = entrandoSemHomologacao(data, antesPub);
      /* A MARCA DO COMITE e de PM/PO ou da lideranca. Reverte o que quem nao
         pode tentou mudar, e DIZ na resposta — silencio aqui faria a pessoa
         acreditar que marcou. Ver `preservaComite`. */
      const comiteRevPub = preservaComite(data, antesPub, podeMarcarComite(_ident));
      const semSistemaPub = entrandoAlocadaSemSistema(data, antesPub);
      /* DEPOIS DA PLANNING, SO COM SPRINT — tambem para o PM/PO. E ele quem
         escolhe, e a regra e que escolha ANTES de mover: a tela ja abre o
         seletor; isto e a rede de baixo. */
      /* O PUBLISH TAMBEM PASSA PELO DONO. Ele e do papel admin, que hoje e de
         oito pessoas: sem isto, qualquer uma delas repassava, iniciava e
         fechava sprint pelo Admin ou pelo Gantt. */
      const _donoPub = ehDonoDaSprint(_ident);
      const trocaPub = recusaTrocaDeResponsavel(trocandoResponsavel(data, antesPub, _ident), headers);
      if (trocaPub) return trocaPub;
      const sprintsRevPub = travaSprintDoPO(data, antesPub, _donoPub);
      const nascidasNoBacklogPub = _donoPub ? [] : nascendoForaDoBacklog(data, antesPub);
      // O que volta e DITO (22/12/2026): a tela dizia "em curso" e a sprint nao iniciava.
      const cicloRevPub = _donoPub ? [] : cicloDeSprintTentado(data, antesPub);
      if (!_donoPub) data.sprints = (antesPub && antesPub.sprints) || [];
      const semSprintPub = alocacaoSemSprint(data, antesPub, 'admin', undefined, _donoPub);
      if (semSprintPub.length) {
        return json({ error: 'fora_da_sprint',
                      codigos: semSprintPub.map(p => p.codigo),
                      demandas: semSprintPub,
                      detail: detalheDaAlocacao(semSprintPub) }, 403, headers);
      }
      const epicoPub = epicoEncerrandoSemSprint(data, antesPub);
      if (epicoPub.length) {
        return json({ error: 'epico_sem_sprint', codigos: epicoPub.map(p => p.codigo), demandas: epicoPub,
                      detail: epicoPub.map(p => p.codigo + ': ' + p.motivo).join(' | ') }, 400, headers);
      }
      // A ESTEIRA DE QA (EP-035): o admin move qualquer card, fora do caminho so com motivo.
      const qaPub = recusaMovimentosQa(travaMovimentosQa(data, antesPub, _ident, 'admin',
                                                         nomeNaDemanda(_ident) || 'PM/PO'), headers);
      if (qaPub) return qaPub;
      travaQaManual(data, antesPub, _ident, 'admin', nomeNaDemanda(_ident) || 'PM/PO', await contasQaAtivas(env), _histFila);
      // A ENTREGA SO COM O CODIGO NO GIT — tambem para o PM/PO (ver TRAVA_GIT_ORG).
      preservaCamposGit(data, antesPub);
      const tgPub = await travaGit(env, data, antesPub);
      const gitPub = recusaTravaGit(tgPub, headers);
      if (gitPub) return gitPub;
      const aprovadoresPub = await spikeAprovadores(env);
      const spikeSemAssPub = entrandoEmConcluidoSpikeSemAssinatura(data, antesPub, aprovadoresPub);
      if (spikeSemAssPub.length) {
        const p = spikeSemAssPub[0];
        return json({ error: 'spike_sem_assinatura',
                      itens: spikeSemAssPub,
                      codigos: spikeSemAssPub.map(x => x.codigo || x.titulo),
                      detail: 'Spike só conclui com ' + SPIKE_ASSINATURAS +
                              ' aprovações: ' + spikeSemAssPub.map(x => x.rotulo).join(', ') +
                              '. Faltam ' + p.faltam +
                              (p.assinaram.length ? ' (já assinaram: ' + p.assinaram.join(', ') + ')' : '') +
                              '. A decisão do spike vira backlog de desenvolvimento — ' +
                              'por isso ela é assinada antes de fechar.' }, 400, headers);
      }
      if (semSistemaPub.length) {
        return json({ error: 'sem_sistema',
                      itens: semSistemaPub,
                      codigos: semSistemaPub.map(x => x.codigo || x.titulo),
                      detail: 'Escolha o sistema antes de planejar: ' +
                              semSistemaPub.map(x => x.rotulo).join(', ') +
                              '. Sem ele a demanda fica de fora do filtro, do grafico e de ' +
                              'todo relatorio por sistema.' }, 400, headers);
      }
      // Demanda nova sem quem pediu — ver `nascendoSemSolicitante`.
      /* ═══ A PAUSA PELO ADMIN E LEGITIMA, O MOTIVO E COBRADO ═══════════════
       * `publish` ja e restrito a ADM (ver a guarda de `ehAdmin` no topo desta
       * rota), entao QUEM pausa aqui esta resolvido por construcao. O que falta
       * cobrar e COM QUE MOTIVO — e DESDE QUANDO, quando a pausa vem de um
       * pedido do dev: ali a data tem de ser a do pedido, e nao a de hoje. */
      const pausaMotivoPub = pausandoSemMotivo(data, antesPub);
      if (pausaMotivoPub.length) {
        return json({ error: 'pausa_sem_motivo',
                      itens: pausaMotivoPub,
                      codigos: pausaMotivoPub.map(x => x.codigo || x.titulo),
                      detail: 'Toda pausa precisa de justificativa: ' +
                              pausaMotivoPub.map(x => x.rotulo + ' — ' + x.motivo).join(' | ') +
                              ' Ela e o que explica, semanas depois, por que o prazo foi empurrado.' },
                    400, headers);
      }
      const pausaDataPub = pausaAprovadaComDataErrada(data, antesPub);
      if (pausaDataPub.length) {
        const p = pausaDataPub[0];
        return json({ error: 'pausa_data_errada',
                      itens: pausaDataPub,
                      codigos: pausaDataPub.map(x => x.codigo),
                      detail: 'A pausa aprovada vale desde o PEDIDO (' + p.pedido_em +
                              '), e chegou com ' + p.gravado + ' em ' + p.rotulo +
                              '. Recarregue a pagina e aprove de novo — os dias de ' +
                              'espera pela aprovacao sao da pausa, e nao atraso do dev.' },
                    409, headers);
      }

      const semSolPub = nascendoSemSolicitante(data, antesPub);
      if (semSolPub.length) {
        return json({ error: 'sem_solicitante',
                      itens: semSolPub,
                      codigos: semSolPub.map(x => x.codigo || x.titulo),
                      detail: 'Informe quem pediu: ' +
                              semSolPub.map(x => x.rotulo).join(', ') +
                              '. E o solicitante quem homologa a entrega na Validacao da ' +
                              'area — sem o nome, a etapa nasce sem dono.' }, 400, headers);
      }
      /* DUAS VIVAS COM O MESMO TITULO NAO ENTRAM. Vem junto das outras guardas,
         antes de `registraHistorico`, para a trilha nao guardar evento de uma
         gravacao que sera recusada. */
      const repetidoPub = criandoTituloRepetido(data, antesPub);
      if (repetidoPub.length) {
        return json({ error: 'titulo_repetido',
                      itens: repetidoPub,
                      detail: 'Já existe demanda viva com este título: ' +
                              repetidoPub.map(r => r.existente + ' — "' + r.titulo + '"').join('; ') +
                              '. Se for a mesma coisa, edite a que existe; se for outra, ' +
                              'diferencie o título.' }, 400, headers);
      }
      /* NENHUMA DEMANDA NASCE COM DATA NO PASSADO. Vale para o admin e para o
         gantt, que publicam por aqui. Planejar ADIANTE segue liberado: medido na
         base, 216 demandas nasceram com inicio no futuro e 302 com entrega —
         proibir isso trocaria um defeito por uma tela que nao planeja. */
      const retroPub = aberturasRetroativas(data, antesPub, 'admin', hojeBR());
      if (retroPub.length) {
        return json({ error: 'abertura_retroativa',
                      itens: retroPub,
                      detail: retroPub.map(r => r.codigo + ': ' + r.erro).join(' | ') },
                    400, headers);
      }
      const semDevPub = entrandoEmConcluidoSemDev(data, antesPub);
      if (semDevPub.length) {
        return json({ error: 'sem_responsavel',
                      itens: semDevPub,
                      codigos: semDevPub.map(x => x.codigo || x.titulo),
                      detail: 'Sem responsável para concluir: ' +
                              semDevPub.map(x => x.rotulo).join(', ') +
                              '. De Planejado em diante toda demanda tem dono — sem ele a '  +
                              'entrega não entra em nenhum relatório por pessoa.' },
                    400, headers);
      }
      /* A HOMOLOGACAO DA AREA. Recusa ANTES de registrar historico, como as
         outras: gravar a trilha de uma publicacao que sera recusada sujaria o
         rastro com um evento que nao aconteceu.
         `itens[].id` leva a tela ate a demanda, e `campo` diz onde esta o que
         falta — e o que transforma "nao pode" em "nao pode, e e aqui". */
      if (semHomologPub.length) {
        return json({ error: 'homologacao',
                      itens: semHomologPub,
                      codigos: semHomologPub.map(x => x.codigo),
                      detail: semHomologPub.map(x => x.codigo + ': ' + x.motivo).join(' | ') },
                    400, headers);
      }
      if (semHorasValPub.length) {
        return json({ error: 'horas_obrigatorias',
                      codigos: semHorasValPub,
                      detail: semHorasValPub.join(', ') + ' não foi para a validação: faltam as horas trabalhadas. ' +
                              'No card, use "Registrar entrega" e informe as horas e o que foi implementado.' }, 400, headers);
      }
      if (semHorasPub.length) {
        return json({ error: 'horas_obrigatorias',
                      codigos: semHorasPub,
                      detail: semHorasPub.join(', ') + ' não foi concluída: faltam as horas trabalhadas. ' +
                              'Lance as horas no card (Editar → Horas realizadas) e conclua de novo — a hora é a ' +
                              'única medida de custo da entrega.' },
                    400, headers);
      }
      // ANTES do historico, de proposito: assim o carimbo automatico do mes
      // tambem vira linha no card. Depois dele, so a marcacao manual apareceria,
      // e a automatica seria um dado que muda sozinho sem deixar rastro.
      // ANTES de limpaDevs, que LE `devs_removidos`: se a chave nao voltou
      // primeiro, a limpeza decide sem saber quem ja tinha saido do time.
      /* SPRINT FECHADA NAO ENTRA NEM SAI — e esta e a unica trava que vale
         PARA O PM/PO. As outras protegem o planejamento de quem executa; esta
         protege o numero ja apresentado de quem planeja, inclusive dele mesmo.
         Antes de qualquer normalizacao, porque e uma recusa e nao um conserto. */
      // A demanda ja entregue fica na sprint da entrega (ancoraSprintNaEntrega); so depois a trava da fechada confere.
      const sprintsAncoradas = ancoraSprintNaEntrega(data, antesPub);
      const emFechada = mexeuEmSprintFechada(data, antesPub);
      if (emFechada.length) {
        return json({ error: 'sprint_fechada',
                      demandas: emFechada,
                      detail: emFechada.map(p => p.codigo + ' nao pode ' + p.mov +
                        ' de ' + p.sprint + ': a sprint esta fechada').join('; ') +
                        '. Sprint fechada nao aceita entrada nem saida.' }, 409, headers);
      }
      /* O REGISTRO "LANCADO FORA DO PRAZO" E CARIMBADO AQUI e nao se apaga:
         quem e quando vem do servidor, nunca do corpo; e um envio que o omita
         (tela antiga) recebe de volta o que ja estava gravado. */
      {
        const velhas = new Map(((antesPub && antesPub.melhorias) || []).map(v => [v && v.id, v]));
        for (const m of (data && data.melhorias) || []) {
          if (!m || !m.id) continue;
          const v = velhas.get(m.id), antigo = v && v.lancado_fora_do_prazo;
          if (antigo && typeof antigo === 'object') { m.lancado_fora_do_prazo = antigo; continue; }
          const lf = m.lancado_fora_do_prazo;
          if (!lf || typeof lf !== 'object' || String(lf.sprint || '') !== String(m.sprint_po || '')) {
            delete m.lancado_fora_do_prazo; continue;
          }
          m.lancado_fora_do_prazo = { sprint: String(lf.sprint || ''), em: hojeBR(),
            por: (_ident && (_ident.nome || _ident.login)) || 'admin' };
        }
      }
      const desfeitos = fechamentoApagado(data, antesPub);
      if (desfeitos.length) {
        return json({ error: 'fechamento_apagado',
                      sprints: desfeitos,
                      detail: 'O fechamento de ' + desfeitos.join(', ') +
                              ' nao pode ser desfeito.' }, 409, headers);
      }
      const semFoto = fechouSemFoto(data, antesPub);
      if (semFoto.length) {
        return json({ error: 'fechamento_sem_foto', sprints: semFoto,
                      detail: 'A tela esta desatualizada e fecharia ' + semFoto.join(', ') + ' sem a foto do fechamento. ' +
                              'Recarregue a pagina (Ctrl+F5) e feche de novo.' }, 409, headers);
      }
      preservaFotoDoFechamento(data, antesPub);
      preservaAbertura(data, antesPub);
      const voltaramPub = preservaChaves(data, antesPub);
      const devsForaPub = await limpaDevs(env, data);
      carimbaMeses(data, antesPub, true);
      /* A AREA ESTOUROU OS CINCO DIAS UTEIS: a demanda segue para o PM/PO.
         ANTES de `carimbaAreaValidacao`, que e quem limpa o carimbo de quem saiu
         da etapa — invertido, o card promovido ficaria mostrando "ha 6 dias na
         area" ja estando no PM/PO. E antes do historico, pelo mesmo motivo do
         carimbo do mes: a promocao vira linha no card em vez de uma etapa que
         muda sozinha sem rastro. */
      await conferirGitDasVencidas(env, data);   // a vencida sem main volta ao dev
      promoveAreaVencida(data);
      await esteiraQaAtribui(env, data, _histFila);   // esteira de QA: quem testa (EP-035)
      carimbaCasoDeUso(data);   // entrou em Em aprovacao de requisitos: abre o caso de uso
      tiraInicioDoBacklog(data);   // voltou ao Backlog: sem data de inicio
      marcaDadosBiPorTema(data);   // tema de dados: flag Dados/BI
      // ANTES do historico, como o carimbo do mes: assim a entrada na area
      // tambem vira linha no card, e nao um campo que muda sozinho sem rastro.
      carimbaAreaValidacao(data, antesPub);
      marcaReabertaForaDoPrazo(data, antesPub, null, (_ident && _ident.usuario && _ident.usuario.nome) || '');   // entregue em sprint fechada e reaberta: "<sprint> fora do prazo"
      rolaDevolvidaDaArea(data, antesPub);   // voltou da area depois da sprint: atual, como atraso
      limpaBis(data);
      registraHistorico(data, antesPub, (_ident && _ident.usuario && _ident.usuario.nome) ||
                        (await papelAtual()) || '', 'painel');
      const espelhos = limpaEspelhos(data);
      normalizaEstados(data);
      atribuiCodigos(data);
      atribuiCodigosProjeto(data);
      const semDev = corrigeSemDev(data);
      const soltas = corrigeProjetoInvalido(data);
      data.atualizado_em = new Date().toISOString();
      /* SEM BASE64 — ver `gravaTexto`. Converter 1,8 MB era CPU pura, e e a
         CPU que falta nesta conta. O tempo gasto aqui vai para o log: com o
         numero na mao da para saber se ainda falta cortar, e onde. */
      const t0 = Date.now();
      let corpoFinal = textoDaBase(data);
      let gravou = await gravaTexto(gh, FILE_PATH, corpoFinal,
        'chore: admin publica ' + new Date().toISOString());
      // Perdeu a corrida: reaplica o que esta publicacao mudou sobre a base nova (`remesclaPublicacao`).
      for (let tR = 0; !gravou.ok && gravou.conflito && tR < PUBLISH_REMESCLA_MAX; tR++) {
        const frescaR = await leBaseFresca(gh);
        if (!frescaR) break;
        const novaR = remesclaPublicacao(data, antesPub, frescaR);
        if (!novaR) { console.log(JSON.stringify({ acao: 'publish-remescla', ok: false, motivo: 'mesma demanda mudou' })); break; }
        novaR.atualizado_em = new Date().toISOString();
        corpoFinal = textoDaBase(novaR);
        gravou = await gravaTexto(gh, FILE_PATH, corpoFinal, 'chore: admin publica ' + novaR.atualizado_em + ' (remesclada)');
        console.log(JSON.stringify({ acao: 'publish-remescla', ok: !!gravou.ok, tentativa: tR + 1 }));
        if (gravou.ok) { for (const k of Object.keys(data)) delete data[k]; Object.assign(data, novaR); }
      }
      console.log('publish: ' + (corpoFinal.length / 1048576).toFixed(2) + ' MB, ' +
                  (data.melhorias || []).length + ' demandas, gravacao em ' +
                  (Date.now() - t0) + 'ms');
      /* CORRIDA NO RAMO vira CONFLITO, e nao 502. `gravaTexto` marca quando o
         GitHub recusou por "not a fast forward": outra gravacao entrou na
         janela de 5 a 7 segundos que uma gravacao desta base leva. A tela ja
         sabe refazer a mesclagem sobre a versao nova quando ve 409 `conflito`;
         com 502 ela so mostrava o texto cru do GitHub. */
      if (!gravou.ok && gravou.conflito) {
        return json({ error: 'conflito',
                      detail: 'Outra gravacao entrou enquanto esta era salva. Tentando de novo.' },
                    409, headers);
      }
      if (!gravou.ok) return json({ error: 'Falha ao salvar', detail: gravou.detalhe }, 502, headers);
      // O codigo nasce aqui, entao o cliente nao tem como saber qual foi. Devolver
      // o mapa evita uma releitura inteira da base so para descobrir o numero.
      // DEPOIS de gravar: a remesclagem pode ter trocado o numero da demanda nova.
      const codigosMel = {};
      (data.melhorias || []).forEach(m => { if (m && m.id && m.codigo) codigosMel[m.id] = m.codigo; });
      const codigosPrj = {};
      (data.projetos || []).forEach(p => { if (p && p.id && p.codigo) codigosPrj[p.id] = p.codigo; });
      // A pausa por terceiro abre e fecha o acompanhamento (PRD RF-18/19); falha aqui nao desfaz nada.
      await sincronizaAcompanhamentosDaPausa(gh, data.melhorias, hojeBR());
      // `espelhos_descartados` vai na resposta para o descarte nao ser silencioso:
      // se uma tela voltar a mandar espelho, aparece aqui em vez de virar um dado
      // que ninguem sabe explicar de onde veio.
      return json({ ok: true, codigos: codigosMel, codigos_projeto: codigosPrj, sprints_ancoradas: sprintsAncoradas,
                    sem_dev: semDev, sem_projeto: soltas,
                    comite_revertidas: comiteRevPub,
                    // so o dono da sprint repassa e cria fora do backlog (`ehDonoDaSprint`)
                    sprints_revertidas: sprintsRevPub, ciclo_revertido: cicloRevPub,
                    git_sem_codigo: ((tgPub && tgPub.avisos) || []).map(a => a.codigo),
                    nascidas_no_backlog: nascidasNoBacklogPub,
                    espelhos_descartados: espelhos,
                    // Diz o que saiu: limpeza silenciosa vira "sumiu um dev da
                    // lista e ninguem sabe por que".
                    devs_removidos: devsForaPub,
                    // Diz quais chaves a tela nao mandou e o servidor segurou.
                    // Silencio aqui seria uma tela publicando incompleta todo dia
                    // sem ninguem ficar sabendo.
                    chaves_preservadas: voltaramPub,
                    atualizado_em: data.atualizado_em }, 200, headers);
    }

    // Aceita a senha do time (DEV_SENHA) ou a do admin (ADMIN_SENHA). Enquanto
    // DEV_SENHA nao existir, a do admin resolve — assim exigir senha aqui nao
    // derruba o painel no momento do redeploy.

    // ── Login do Dev (painel dev) ──
    if (body.action === 'dev-auth') {
      return devOk(body.senha) ? json({ ok: true }, 200, headers) : json({ error: 'senha' }, 401, headers);
    }

    // ── Gravação do Dev (estado completo montado no navegador) ──
    // ANTES esta rota nao pedia senha: qualquer um com a URL do Worker (que esta
    // no HTML publico) podia sobrescrever toda a base com um curl. CORS nao
    // protege, porque so vale para navegador.
    if (body.action === 'dev-publish') {
      if (!(await ehDev())) return json({ error: 'senha' }, 401, headers);
      const data = body.data;
      if (!data || !Array.isArray(data.melhorias)) return json({ error: 'dados invalidos' }, 400, headers);
      // Mesmas economias do `publish`: uma leitura da base serve ao conflito, a
      // comparacao e a guarda de encolhimento — que mede DEMANDAS, porque o
      // corpo ja nao traz a trilha e os bytes deixaram de ser comparaveis.
      if (tamCorpo > 25 * 1024 * 1024) return json({ error: 'Conteudo muito grande' }, 413, headers);
      const antesDev = JSON.parse(await (await gh('contents/' + FILE_PATH + '?raw=' + Date.now(),
        { headers: { Accept: 'application/vnd.github.raw' } })).text());
      const risco = gravacaoSuspeita(data, 0, null,
                                     (antesDev.melhorias || []).length);
      if (risco) return json({ error: risco }, 409, headers);
      const confDev = await conflito(gh, body, headers, antesDev);
      if (confDev) return confDev;
      // PROJETO NAO E EDITAVEL PELO DEV. Fechar, renomear ou reabrir projeto e do
      // PM/PO — e o painel do dev nem tem tela para isso. Mas esta rota recebe o
      // estado inteiro e grava o que recebe: sem esta linha, bastaria um corpo
      // montado a mao para mudar o status de um projeto. A lista do servidor
      // sempre vence.
      data.projetos = antesDev.projetos || [];
      // Datas de demanda ja comprometida voltam ao valor do servidor. Nao recusa a
      // gravacao inteira: o dev costuma estar salvando OUTRA coisa (horas, texto,
      // anexo) e derrubar tudo por causa de um campo que ele talvez nem tenha
      // tocado seria perder o trabalho dele por um erro que nao e dele.
      // Sales Ops sem travas por enquanto (09/11/2026) — ver `salesOpsForaDasTravas`.
      const _todasDev = data.melhorias;
      preservaValidacaoArea({ melhorias: _todasDev }, antesDev);   // so o servidor escreve `area_validada`
      data.melhorias = salesOpsForaDasTravas(data, antesDev, _ident).melhorias;
      const datasRevertidas = travaDatasComprometidas(data, antesDev);
      /* A etapa tambem volta, e pelo mesmo motivo. So para o papel `dev`: analista
         e admin entram por esta rota e para eles mover para Planning e trabalho. */
      const etapasRevertidas = (await papelAtual()) === 'dev'
        ? travaEtapaDoDev(data, antesDev) : [];
      /* QUEM PEDIU e A SPRINT DO PO, pelo mesmo desenho: o valor do servidor
         vence e o resto da gravacao segue. O papel e lido uma vez e passado para
         as duas — `papelAtual()` e `await`, e chama-lo dentro de um laco por
         demanda seria uma ida de rede por card. */
      const _papelDev = await papelAtual();
      const solicitantesRevertidos = travaSolicitantePreenchido(data, antesDev, _papelDev);
      const _donoDev = ehDonoDaSprint(_ident);
      const sprintsRevertidas = travaSprintDoPO(data, antesDev, _donoDev);
      travaEpico(data, antesDev, _papelDev);
      const epicoDev = epicoEncerrandoSemSprint(data, antesDev);
      if (epicoDev.length) {
        return json({ error: 'epico_sem_sprint', codigos: epicoDev.map(p => p.codigo), demandas: epicoDev,
                      detail: epicoDev.map(p => p.codigo + ': ' + p.motivo).join(' | ') }, 400, headers);
      }
      /* O CASO DE USO E DO PM/PO: quem envia ao usuario e registra a aprovacao.
         O painel dev nao tem tela para ele; o valor do servidor vence, para
         "aprovado" nao poder nascer de um corpo montado a mao. */
      const _casoAntes = new Map((antesDev.melhorias || []).filter(x => x && x.id).map(x => [x.id, x.caso_uso]));
      for (const m of data.melhorias) {
        if (!m || !_casoAntes.has(m.id)) continue;
        const c = _casoAntes.get(m.id);
        if (c === undefined) delete m.caso_uso; else m.caso_uso = c;
      }
      const trocaDev = recusaTrocaDeResponsavel(trocandoResponsavel({ melhorias: _todasDev }, antesDev, _ident), headers);
      if (trocaDev) return trocaDev;
      const responsaveisRevertidos = _papelDev === 'dev' ? nascendoParaOutroDev(data, antesDev, _ident) : [];
      const nascidasNoBacklogDev = _donoDev ? [] : nascendoForaDoBacklog(data, antesDev);
      // NO MAXIMO 10 NA FILA DO DEV (10/12/2026): abrir a 11a e recusado.
      const alemDaFila = abrindoAlemDaFila(data, antesDev, _papelDev, sprintDaDataW(hojeBR(), feriadosSetW(antesDev)));
      if (alemDaFila.length) {
        return json({ error: 'limite_fila_dev', limite: LIMITE_FILA_DEV, demandas: alemDaFila,
                      detail: alemDaFila.map(p => detalheFilaDev(p.dev, p.total)).join(' ') }, 409, headers);
      }
      /* A CLASSIFICACAO ANTES DA TRAVA DE ALOCACAO, e a ordem e obrigatoria:
         a trava le `m.tipo` para decidir se Sustentacao passa. Invertido, um
         `evolucao` reclassificado no caminho seria lido como Sustentacao e a
         porta abriria de dentro, antes de a reversao desfazer a troca. */
      const tiposRevertidos = travaTipoDemandaExistente(data, antesDev, _papelDev);
      /* COMECAR EXIGE ESTAR NA SPRINT. Aqui a gravacao PARA, ao contrario das
         travas acima: nao ha valor anterior que faca sentido restaurar — o dev
         esta pedindo para comecar, e devolver o card em silencio o faria
         tentar de novo sem descobrir por que ele volta sozinho. */
      const semSprint = alocacaoSemSprint(data, antesDev, _papelDev, undefined, _donoDev);
      if (semSprint.length) {
        return json({ error: 'fora_da_sprint',
                      codigos: semSprint.map(p => p.codigo),
                      demandas: semSprint,
                      detail: detalheDaAlocacao(semSprint) }, 403, headers);
      }
      // Entregar sem horas e sem texto e recusado. Aqui a gravacao PARA, ao
      // contrario da trava de datas: la o campo volta ao valor do servidor e o
      // resto segue; aqui nao ha valor anterior para restaurar — a demanda estaria
      // entrando num estado que nao se sustenta, e deixar passar e o que produziu
      // a AX-179.
      const semHorasSaida = saindoDeAndamentoSemHoras(data, antesDev);
      if (semHorasSaida.length) {
        return json({ error: 'horas_obrigatorias',
                      codigos: semHorasSaida,
                      detail: semHorasSaida.join(', ') + ' não saiu de Em andamento: faltam as horas trabalhadas. ' +
                              'No card, use "Registrar entrega" e informe as horas e o que foi implementado.' }, 400, headers);
      }
      const semEntrega = entrandoEmValidacaoSemEntrega(data, antesDev);
      if (semEntrega.length) {
        return json({ error: 'entrega_incompleta',
                      codigos: semEntrega,
                      detail: semEntrega.join(', ') + ' não foi entregue: faltam as horas trabalhadas ou o texto do ' +
                              'que foi implementado. No card, use "Registrar entrega" e preencha os dois — é o que a ' +
                              'área e o PM/PO leem para validar.' }, 400, headers);
      }
      /* A ENTREGA SO COM O CODIGO NO GIT (ver TRAVA_GIT_ORG), na lista INTEIRA
         (16/12/2026): o Kanban livre solta o card das travas de sprint e etapa,
         mas nao da PR. Conferir `data` aqui deixava passar sem PR o que essas
         contas moviam (a AX-2302 foi assim), e a API ja cobrava delas. */
      const todasGit = { melhorias: _todasDev };
      // A ESTEIRA DE QA (EP-035): o que sobrou fora do caminho e recusado; o resto ganha trilha.
      const qaDev = recusaMovimentosQa(travaMovimentosQa(todasGit, antesDev, _ident, _papelDev,
                                                         nomeNaDemanda(_ident) || _papelDev), headers);
      if (qaDev) return qaDev;
      const qaTrocasDev = travaQaManual(todasGit, antesDev, _ident, _papelDev, nomeNaDemanda(_ident) || _papelDev,
                                        await contasQaAtivas(env), _histFila);
      preservaCamposGit(todasGit, antesDev);
      const tgDev = await travaGit(env, todasGit, antesDev);
      const gitDev = recusaTravaGit(tgDev, headers);
      if (gitDev) return gitDev;
      // Nada entra em Concluido sem custo registrado. A recusa vem ANTES de
      // registraHistorico: gravar historico de uma publicacao que sera recusada
      // sujaria a trilha com um evento que nao aconteceu.
      const semHorasDev = entrandoEmConcluidoSemHoras(data, antesDev);
      const semHomologDev = entrandoSemHomologacao(data, antesDev);
      /* A MARCA DO COMITE e de PM/PO ou da lideranca. Reverte o que quem nao
         pode tentou mudar, e DIZ na resposta — silencio aqui faria a pessoa
         acreditar que marcou. Ver `preservaComite`. */
      const comiteRevDev = preservaComite(data, antesDev, podeMarcarComite(_ident));
      const semSistema = entrandoAlocadaSemSistema(data, antesDev);
      /* A HOMOLOGACAO DA AREA. Recusa ANTES de registrar historico, como as
         outras: gravar a trilha de uma publicacao que sera recusada sujaria o
         rastro com um evento que nao aconteceu.
         `itens[].id` leva a tela ate a demanda, e `campo` diz onde esta o que
         falta — e o que transforma "nao pode" em "nao pode, e e aqui". */
      if (semHomologDev.length) {
        return json({ error: 'homologacao',
                      itens: semHomologDev,
                      codigos: semHomologDev.map(x => x.codigo),
                      detail: semHomologDev.map(x => x.codigo + ': ' + x.motivo).join(' | ') },
                    400, headers);
      }
      if (semSistema.length) {
        return json({ error: 'sem_sistema',
                      itens: semSistema,
                      codigos: semSistema.map(x => x.codigo || x.titulo),
                      detail: 'Escolha o sistema antes de planejar: ' +
                              semSistema.map(x => x.rotulo).join(', ') +
                              '. Sem ele a demanda fica de fora do filtro, do grafico e de ' +
                              'todo relatorio por sistema.' }, 400, headers);
      }
      // Demanda nova sem quem pediu — ver `nascendoSemSolicitante`.
      /* ═══ O PAINEL DO DEV PEDE PAUSA, NAO PAUSA ═══════════════════════════
       * Ele pode mandar `pausa_pedido`; quem grava `pausado_em` e o ADM, pela
       * tela dele. A recusa NOMEIA a demanda — "algo deu errado" obrigaria a
       * pessoa a descobrir sozinha qual das dez abertas foi recusada. */
      const pausaDev = pausandoSemSerAdm(data, antesDev);
      if (pausaDev.length) {
        return json({ error: 'pausa_sem_aprovacao',
                      itens: pausaDev,
                      codigos: pausaDev.map(x => x.codigo || x.titulo),
                      detail: 'Pausar agora depende de um PM/PO: ' +
                              pausaDev.map(x => x.rotulo).join(', ') +
                              '. Use "Pedir pausa" — o pedido vai com a sua ' +
                              'justificativa e, se aprovado, a pausa vale desde hoje.' },
                    403, headers);
      }
      /* O TERCEIRO DA PAUSA E DO PM/PO, como a propria pausa: ele chega pela
         APROVACAO do pedido. O painel do dev so pode limpa-lo (retomar); trocar
         ou inventar um volta ao que estava, calado — nao ha caminho legitimo na
         tela que o faca. */
      if (Array.isArray(data.melhorias)) {
        const antesT = pausaAntes(antesDev);
        for (const m of data.melhorias) {
          if (!m || !m.id || m.pausa_terceiro == null) continue;
          const v = antesT.get(m.id);
          const velho = v ? v.pausa_terceiro || null : null;
          if (JSON.stringify(m.pausa_terceiro) !== JSON.stringify(velho)) m.pausa_terceiro = velho;
        }
      }
      const pausaMotivoDev = pausandoSemMotivo(data, antesDev);
      if (pausaMotivoDev.length) {
        return json({ error: 'pausa_sem_motivo',
                      itens: pausaMotivoDev,
                      codigos: pausaMotivoDev.map(x => x.codigo || x.titulo),
                      detail: pausaMotivoDev.map(x => x.rotulo + ': ' + x.motivo).join(' | ') },
                    400, headers);
      }

      const semSolDev = nascendoSemSolicitante(data, antesDev);
      if (semSolDev.length) {
        return json({ error: 'sem_solicitante',
                      itens: semSolDev,
                      codigos: semSolDev.map(x => x.codigo || x.titulo),
                      detail: 'Informe quem pediu: ' +
                              semSolDev.map(x => x.rotulo).join(', ') +
                              '. E o solicitante quem homologa a entrega na Validacao da ' +
                              'area — sem o nome, a etapa nasce sem dono.' }, 400, headers);
      }
      /* DUAS VIVAS COM O MESMO TITULO NAO ENTRAM. Vem junto das outras guardas,
         antes de `registraHistorico`, para a trilha nao guardar evento de uma
         gravacao que sera recusada. */
      const repetidoDev = criandoTituloRepetido(data, antesDev);
      if (repetidoDev.length) {
        return json({ error: 'titulo_repetido',
                      itens: repetidoDev,
                      detail: 'Já existe demanda viva com este título: ' +
                              repetidoDev.map(r => r.existente + ' — "' + r.titulo + '"').join('; ') +
                              '. Se for a mesma coisa, edite a que existe; se for outra, ' +
                              'diferencie o título.' }, 400, headers);
      }
      /* PELO PAINEL DO DEV, A DEMANDA NASCE COM A DATA DE HOJE. Nem para tras
         (que a faria sumir do quadro) nem para frente — combinar prazo e do
         planejamento, a mesma separacao que `ETAPAS_QUE_O_DEV_MOVE` mantem na
         etapa. */
      const retroDev = aberturasRetroativas(data, antesDev, 'dev', hojeBR());
      if (retroDev.length) {
        return json({ error: 'abertura_retroativa',
                      itens: retroDev,
                      detail: retroDev.map(r => r.codigo + ': ' + r.erro).join(' | ') },
                    400, headers);
      }
      const semDevDev = entrandoEmConcluidoSemDev(data, antesDev);
      if (semDevDev.length) {
        return json({ error: 'sem_responsavel',
                      itens: semDevDev,
                      codigos: semDevDev.map(x => x.codigo || x.titulo),
                      detail: 'Sem responsável para concluir: ' +
                              semDevDev.map(x => x.rotulo).join(', ') +
                              '. De Planejado em diante toda demanda tem dono — sem ele a '  +
                              'entrega não entra em nenhum relatório por pessoa.' },
                    400, headers);
      }
      /* QUEM PEGOU PRIMEIRO FICA (PRD RF-13 e RF-14). O "Pegar da fila" grava
         pela base mais nova: dois devs que viram a demanda sem dono ao mesmo
         tempo gravariam os dois, e o segundo tiraria a demanda do primeiro em
         silencio. Recusa quem tenta pôr no proprio nome uma demanda que, no
         servidor, ja tem outro dono — e diz quem. */
      const jaTemDono = tomandoDemandaDeOutro(data, antesDev, _ident);
      if (jaTemDono.length) {
        return json({ error: 'ja_tem_dono',
                      itens: jaTemDono,
                      codigos: jaTemDono.map(x => x.codigo),
                      detail: jaTemDono.map(x => x.codigo + ' já está com ' + x.dono).join(' | ') +
                              '. Outra pessoa pegou antes — a tela vai mostrar a fila atualizada' },
                    409, headers);
      }
      const comecaSemDev = entrandoNoTrabalhoSemDev(data, antesDev);
      if (comecaSemDev.length) {
        return json({ error: 'comecar_sem_dono',
                      itens: comecaSemDev,
                      codigos: comecaSemDev.map(x => x.codigo || x.titulo),
                      detail: 'Sem responsável: ' + comecaSemDev.map(x => x.rotulo).join(', ') +
                              '. Quem tira a demanda da fila passa a ser o dono — recarregue o ' +
                              'painel (Ctrl+F5) e mova de novo, que o seu nome entra junto.' },
                    400, headers);
      }
      if (semHorasDev.length) {
        return json({ error: 'horas_obrigatorias',
                      codigos: semHorasDev,
                      detail: semHorasDev.join(', ') + ' não foi concluída: faltam as horas trabalhadas. ' +
                              'Lance as horas no card (Editar → Horas realizadas) e conclua de novo — a hora é a ' +
                              'única medida de custo da entrega.' },
                    400, headers);
      }
      // ANTES do historico, de proposito: assim o carimbo automatico do mes
      // tambem vira linha no card. Depois dele, so a marcacao manual apareceria,
      // e a automatica seria um dado que muda sozinho sem deixar rastro.
      // ANTES de limpaDevs, que LE `devs_removidos`: se a chave nao voltou
      // primeiro, a limpeza decide sem saber quem ja tinha saido do time.
      data.melhorias = _todasDev;   // volta a lista inteira — as do Sales Ops so pularam as travas
      const voltaramDev = preservaChaves(data, antesDev);
      const devsForaDev = await limpaDevs(env, data);
      carimbaMeses(data, antesDev, false);
      // Os cinco dias uteis da area valem nas DUAS rotas. O painel do dev e o
      // que mais grava no dia a dia — deixar a promocao so no Admin faria o
      // prazo da area depender de o PM/PO publicar alguma coisa.
      await conferirGitDasVencidas(env, data);   // a vencida sem main volta ao dev
      promoveAreaVencida(data);
      await esteiraQaAtribui(env, data, _histFila);   // esteira de QA: quem testa (EP-035)
      carimbaCasoDeUso(data);   // entrou em Em aprovacao de requisitos: abre o caso de uso
      tiraInicioDoBacklog(data);   // voltou ao Backlog: sem data de inicio
      marcaDadosBiPorTema(data);   // tema de dados: flag Dados/BI
      // O dev e quem mais vai mover o card para a area — sem esta linha o
      // carimbo so nasceria quando o PM/PO publicasse pelo Admin.
      carimbaAreaValidacao(data, antesDev);
      marcaReabertaForaDoPrazo(data, antesDev, null, (_ident && _ident.usuario && _ident.usuario.nome) || '');   // entregue em sprint fechada e reaberta: "<sprint> fora do prazo"
      rolaDevolvidaDaArea(data, antesDev);   // voltou da area depois da sprint: atual, como atraso
      limpaBis(data);
      registraHistorico(data, antesDev, (_ident && _ident.usuario && _ident.usuario.nome) ||
                        (await papelAtual()) || '', 'painel dev');
      const espelhos = limpaEspelhos(data);
      corrigeDevRobo(data);   // ROBO nao tem task: vai para o DEV_DO_ROBO
      normalizaEstados(data);
      atribuiCodigos(data);
      corrigeProjetoInvalido(data);
      data.atualizado_em = new Date().toISOString();
      // Mesma gravacao sem base64 do `publish` — ver `gravaTexto`.
      let gravouDev = await gravaTexto(gh, FILE_PATH, textoDaBase(data),
        'chore: dev atualiza ' + new Date().toISOString());
      /* PERDEU A CORRIDA: reaplica sobre a base nova, como o `publish`
         (23/12/2026, "movimenta na esteira e volta" — Murillo, Paullymax,
         Maury). Com a base regravada a cada ~30 s, o dev perdia a corrida duas
         vezes e a tela desfazia o card. Mesma regra: so entra se ninguem mexeu
         na MESMA demanda (ou chave de topo) no meio; se mexeu, segue o 409. */
      for (let tR = 0; !gravouDev.ok && gravouDev.conflito && tR < PUBLISH_REMESCLA_MAX; tR++) {
        const frescaR = await leBaseFresca(gh);
        if (!frescaR) break;
        const novaR = remesclaPublicacao(data, antesDev, frescaR);
        if (!novaR) { console.log(JSON.stringify({ acao: 'dev-publish-remescla', ok: false, motivo: 'mesma demanda mudou' })); break; }
        novaR.atualizado_em = new Date().toISOString();
        gravouDev = await gravaTexto(gh, FILE_PATH, textoDaBase(novaR), 'chore: dev atualiza ' + novaR.atualizado_em + ' (remesclada)');
        console.log(JSON.stringify({ acao: 'dev-publish-remescla', ok: !!gravouDev.ok, tentativa: tR + 1 }));
        if (gravouDev.ok) { for (const k of Object.keys(data)) delete data[k]; Object.assign(data, novaR); }
      }
      /* CORRIDA NO RAMO vira CONFLITO, e nao 502. `gravaTexto` marca quando o
         GitHub recusou por "not a fast forward": outra gravacao entrou na
         janela de 5 a 7 segundos que uma gravacao desta base leva. A tela ja
         sabe refazer a mesclagem sobre a versao nova quando ve 409 `conflito`;
         com 502 ela so mostrava o texto cru do GitHub. */
      if (!gravouDev.ok && gravouDev.conflito) {
        return json({ error: 'conflito',
                      detail: 'Outra gravacao entrou enquanto esta era salva. Tentando de novo.' },
                    409, headers);
      }
      if (!gravouDev.ok) return json({ error: 'Falha ao salvar', detail: gravouDev.detalhe }, 502, headers);
      await sincronizaAcompanhamentosDaPausa(gh, data.melhorias, hojeBR());
      // Diz o que foi revertido: gravar diferente do que a tela mandou e recusar em
      // silencio, e a pessoa so descobriria no proximo F5.
      return json({ ok: true, datas_revertidas: datasRevertidas,
                    etapas_revertidas: etapasRevertidas,
                    git_sem_codigo: ((tgDev && tgDev.avisos) || []).map(a => a.codigo),
                    solicitantes_revertidos: solicitantesRevertidos,
                    sprints_revertidas: sprintsRevertidas,
                    responsaveis_revertidos: responsaveisRevertidos,
                    nascidas_no_backlog: nascidasNoBacklogDev,
                    tipos_revertidos: tiposRevertidos,
                    comite_revertidas: comiteRevDev,
                    espelhos_descartados: espelhos,
                    devs_removidos: devsForaDev,
                    chaves_preservadas: voltaramDev,
                    qa_revertidos: qaTrocasDev }, 200, headers);
    }

    // Acao presente mas desconhecida = sondagem. Antes caia no fluxo de sugestao
    // publica e respondia "Titulo obrigatorio", o que ja era uma pista. Agora e
    // recusada de forma explicita, e a superficie da API fica fechada ao que existe.
    if (typeof body.action === 'string' && body.action.length) {
      const nAcao = await contaTentativa(env, ip, 'acao-invalida');
      return json({ error: 'acao_invalida' }, 400, headers);
    }

    // ── Sugestão pública (dash) — só adiciona no Backlog ──
    // Captcha antes de tudo: barra automacao sem gastar chamada ao GitHub.
    const ts = await turnstileOk(env, body.turnstile, ip);
    if (!ts.ok) {
      const nTs = await contaTentativa(env, ip, 'captcha');
      return json({ error: 'captcha',
                    detail: ts.motivo === 'sem_token'
                      ? 'Confirme que voce nao e um robo antes de enviar.'
                      : 'Verificacao de seguranca nao passou. Recarregue a pagina e tente de novo.' }, 403, headers);
    }

    const m = body.melhoria || {};
    if (!m.titulo || !String(m.titulo).trim()) return json({ error: 'Titulo obrigatorio' }, 400, headers);
    /* QUEM PEDIU — e aqui a exigencia pesa mais que nas outras portas.
     *
     * Este formulario e ANONIMO: nao ha login, nao ha sessao, nao ha nada no
     * pedido que diga quem o enviou. O campo era "opcional" com a ajuda "quem
     * pediu, se nao foi voce" — mas nao existe "voce" para o servidor cair
     * dentro. Uma demanda que chegasse por aqui sem o campo nascia sem NENHUMA
     * forma de descobrir quem a pediu, e e dai que vem a maior parte das 119
     * sem solicitante na base.
     *
     * Nas outras rotas ha sempre um nome por tras da credencial; aqui, nenhum.
     * Por isso esta e a unica onde a recusa e seca, sem fallback. */
    if (!String(m.solicitante || '').trim()) {
      return json({ error: 'sem_solicitante',
                    campo: 'nm-solicitante',
                    detail: 'Informe quem pediu esta demanda. E o solicitante quem homologa ' +
                            'a entrega depois — sem o nome, ninguem sabe a quem voltar.' },
                  400, headers);
    }
    if (JSON.stringify(body).length > 5 * 1024 * 1024) return json({ error: 'Conteudo muito grande' }, 413, headers);

    // sha via metadata (content vem vazio se >1MB); conteúdo via media type "raw".
    // Ler o base64 da Contents API quebrava aqui (JSON.parse de string vazia) e
    // era a causa do erro 1101 — o arquivo já passou de 1MB.
    const getRes = await gh('contents/' + FILE_PATH + '?t=' + Date.now());
    if (!getRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
    const file = await getRes.json();
    const rawRes = await gh('contents/' + FILE_PATH + '?raw=' + Date.now(), { headers: { Accept: 'application/vnd.github.raw' } });
    if (!rawRes.ok) return json({ error: 'Falha ao ler dados' }, 502, headers);
    const data = JSON.parse(await rawRes.text());
    data.melhorias = data.melhorias || [];
    data.temas = data.temas || [];

    let temaId = m.tema_id || '';
    (body.novosTemas || []).forEach(t => {
      if (!t || !t.nome) return;
      const existing = data.temas.find(x => (x.nome || '').toLowerCase() === t.nome.toLowerCase());
      if (existing) { if (temaId === t.id) temaId = existing.id; }
      else { const nome = limpaTexto(t.nome, 120); if (!nome) return;
             const novo = { id: uid(), nome }; data.temas.push(novo); if (temaId === t.id) temaId = novo.id; }
    });

    // tipo: aceita apenas os dois valores conhecidos; qualquer outra coisa entra
    // vazia e o Admin classifica ao planejar (nao confiamos no cliente).
    const TIPOS_VALIDOS = ['sustentacao', 'evolucao'];
    const tipo = TIPOS_VALIDOS.includes(m.tipo) ? m.tipo : '';

    // Todo texto que vem de fora passa pela limpeza. Sem isto, titulo com
    // "<img src=x onerror=...>" executava script no navegador do Admin.
    const nova = {
      titulo: limpaTexto(m.titulo, 300),
      descricao: limpaTexto(m.descricao, 4000),
      tema_id: temaId,
      tipo: tipo,
      solicitante: limpaTexto(m.solicitante, 120),
      impacto: normImpacto(m.impacto),
      urgencia: normUrgencia(m.urgencia),
      discovery: m.discovery ? limpaProfundo(m.discovery, 0) : undefined,
      anexos: sanitizaAnexos(m.anexos),
      id: uid(),
      status: 'recebida',
      status_planejamento: 'backlog',
      dev: '', prioridade: '', inicio: '', entrega: '', estimativa: '',
      criado_em: new Date().toISOString(),
    };
    if (!nova.titulo) return json({ error: 'Titulo invalido' }, 400, headers);
    data.melhorias.push(nova);
    // O CODIGO NASCE AQUI TAMBEM. Esta era a unica rota de escrita que nao chamava
    // `atribuiCodigos`, e por isso a demanda aberta pelo formulario publico ficava
    // sem numero — apareceu no Kanban como card anonimo, e so ganhava codigo se
    // alguem publicasse pelo Admin depois. Sem codigo ela nao tem como ser citada
    // no Teams, no PR, nem na reuniao.
    atribuiCodigos(data);
    data.atualizado_em = new Date().toISOString();

    const putRes = await gh('contents/' + FILE_PATH, {
      method: 'PUT',
      body: JSON.stringify({ message: 'feat: nova sugestao (publico) - ' + nova.titulo, content: toB64(textoDaBase(data)), sha: file.sha }),
    });
    if (!putRes.ok) { const e = await putRes.text(); return json({ error: 'Falha ao salvar', detail: e }, 502, headers); }
    // Devolve o codigo: quem abriu precisa saber o numero para acompanhar.
    return json({ ok: true, id: nova.id, codigo: nova.codigo }, 200, headers);
    } catch (e) {
      /* 500 COM CORS E COM O MOTIVO. A alternativa e o que havia: a tela
         recebendo "Failed to fetch" e quem investiga procurando rede quando o
         problema era o servidor. */
      return json({ error: 'erro_interno',
                    detail: String((e && e.message) || e) }, 500, headers);
    }
}
