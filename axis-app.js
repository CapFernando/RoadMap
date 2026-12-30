/* ─────────────────────────────────────────────────────────────────────────
   AXIS — nucleo do app novo (axis.html).

   UM APP SO PARA DEV, PO/ADMIN E CONSULTA. O que cada um ve sai do perfil
   (DOC-04 do EP-013): o dev ve tudo de trabalho, o admin ve tudo, a consulta
   ve o gerencial. Antes cada perfil tinha a sua tela (admin.html, dev.html)
   e o dev enxergava tres itens de menu.

   O DADO E O MESMO DAS TELAS ANTIGAS. Le pela rota `dados` do Worker, com o
   mesmo token, e as regras (etapa, prazo, sprint, capacidade, vinculo...) vem
   dos modulos compartilhados — os mesmos que a suite de invariantes executa.
   Nenhuma conta de negocio e reescrita aqui: duas copias divergem.

   GRAVAR E POR PATCH (`gravar`, logo abaixo, sobre gravacao.js): cada acao
   manda so os campos que mudou, sobre a base fresca do servidor. O formulario
   de demanda (nova e editar) e axis-form-demanda.js; mover, validar, devolver,
   homologar, replanejar, pausar, negar e entregar sao axis-acoes.js. O que
   ainda nao foi portado abre o editor de sempre (admin.html, dev.html), com a
   sessao compartilhada: nao pede login.

   As telas se registram com AXIS_APP.tela({...}) em arquivos axis-tela-*.js.

   SESSAO E BASE FRESCA, como nas telas antigas: qualquer 401 de sessao, em
   qualquer chamada, traz a tela de entrar sem perder o que estava aberto, e a
   entrada volta para a mesma rota (`sessaoExpirou`); a base e relida a cada
   30 s e ao voltar para a aba, sem redesenhar por cima de formulario ou
   gaveta aberta — ai aparece a faixa "Ha alteracoes mais novas no servidor"
   (`conferirServidor`). Quem desenvolve e entra sem nome nas demandas escolhe
   o nome antes de abrir o app (`pedirVinculo`, axis-tela-conta.js).

   NO CELULAR (largura do app ate 760 px, a mesma container query `app` do
   axis-app.css) o app e outro desenho, nao o do computador encolhido:
   - MENU: a barra lateral some e entra a BARRA INFERIOR fixa (`.bn`): Inicio,
     Meu trabalho, Quadro (o que o perfil ve, completado ate tres pelo MENU),
     Buscar e Mais. "Mais" abre uma gaveta com o resto do MENU do perfil, a
     conta e o Sair. A regra de quem vai para a barra e `barraInferior(papel)`,
     pura e exportada (a suite cobre por perfil).
   - TOPO compacto: busca e "+ Nova demanda" viram botoes de icone.
   - ALVO DE TOQUE de 44 px e TEXTO de 12 px no minimo nos componentes base
     (.btn, .btns, .btnp, .tab, .in, chip clicavel, itens de menu, linhas).
     Quando o desenho e menor (chip, link de texto), a area de toque cresce
     por borda transparente ou padding com margem negativa: o desenho fica.
   - JANELAS (.ovl/.dlg, o formulario de demanda e as caixas das acoes)
     ocupam a tela inteira, so por CSS.

   O QUE AS TELAS USAM PARA FICAR BOAS NO CELULAR (helpers em H):
   - H.filtros(html, nAtivos, { id, titulo }) — FILTROS RECOLHIDOS. Recebe o
     HTML dos controles de filtro (selects, inputs, Limpar) e devolve um bloco
     que no computador e transparente (display: contents: os controles ficam
     onde estavam, no flex/grid da tela) e no celular vira o botao
     "Filtros (n)", que abre uma gaveta de baixo para cima COM OS MESMOS
     ELEMENTOS dentro. Como os controles nao mudam de lugar no DOM, os
     ouvintes da tela (inclusive os delegados na vista) continuam valendo, e
     a gaveta continua aberta quando a tela se redesenha (o aberto mora aqui,
     por `id`). `nAtivos` e quantos filtros estao fora do padrao; quem so
     repinta parte da tela atualiza o numero com H.filtrosN(id, n). A busca
     de texto, que se quer sempre a mao, fica FORA do helper.
   - H.gaveta({ titulo, html, pe, aoFechar }) — GAVETA (bottom sheet)
     generica, presa ao <body>: fecha no X, no fundo, no Esc e arrastando a
     alca para baixo; prende o foco dentro e devolve o foco a quem abriu.
     Devolve { el, corpo, fechar }. `html` pode ser string ou um Node.
   - TABELA QUE VIRA LISTA DE CARTOES: por CSS, com `data-label`. Ponha a
     classe `tc` na <table class="tbl tc"> (ou num container de linhas em
     grid, com `tc-ln` em cada linha e `tc-cab` no cabecalho) e
     `data-label="Prazo"` em cada celula. No celular cada linha vira um cartao
     de duas colunas, com o rotulo em cima do valor. `data-tc` arruma o
     cartao: "topo" e "topo-fim" (primeira linha, esquerda e direita),
     "titulo" (largura toda, logo abaixo), "largo" (largura toda), "acao"
     (largura toda, no fim) e "fora" (some no celular). H.celula(html,
     rotulo, tc) marca a primeira tag de um pedaco de HTML ja pronto, sem
     embrulhar (o grid do computador nao muda).
   ───────────────────────────────────────────────────────────────────────── */
(function () {
  var raiz = typeof window !== 'undefined' ? window : globalThis;
  var WORKER = 'https://roadmap-nova-melhoria.morais-tecnologico.workers.dev';

  // ── Utilidades puras (testaveis sem DOM) ──────────────────────────────
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function hojeISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var MESES_C = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  var DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  function ehISO(s) { return /^\d{4}-\d{2}-\d{2}/.test(String(s || '')); }
  function data(iso) { if (!ehISO(iso)) return null; var p = String(iso).slice(0, 10).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  /** 31/10 — o formato curto das listas do prototipo. */
  function dm(iso) { var d = data(iso); return d ? String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') : ''; }
  /** 31/10/2026 */
  function dma(iso) { var d = data(iso); return d ? dm(iso) + '/' + d.getFullYear() : ''; }
  /** Sabado, 31 de outubro */
  function dataLonga(iso) { var d = data(iso); return d ? DIAS[d.getDay()] + ', ' + d.getDate() + ' de ' + MESES[d.getMonth()] : ''; }
  function mesAno(iso) { var d = data(iso); return d ? MESES[d.getMonth()] + ' de ' + d.getFullYear() : ''; }
  /** Dias corridos de a ate b (b - a). */
  function dias(a, b) { var x = data(a), y = data(b); return x && y ? Math.round((y - x) / 864e5) : null; }
  function iniciais(nome) {
    var p = String(nome || '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return '';
    return ((p[0][0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  function saudacao(h) { return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; }
  function plural(n, um, varios) { return n + ' ' + (n === 1 ? um : varios); }
  function num(n) { return Number(n || 0).toLocaleString('pt-BR'); }

  // ── Etapas: rotulo e cor do chip ──────────────────────────────────────
  // Rotulos IGUAIS aos das telas antigas (STATUS_LABELS do admin): a mesma
  // etapa com dois nomes conforme a tela seria pior que qualquer nome.
  var ETAPAS = [
    { id: 'backlog',        rotulo: 'Backlog',             cor: 'bk', dot: 'var(--tx4)' },
    { id: 'levantar_req',   rotulo: 'Em aprovação de requisitos', cor: 'pu', dot: 'var(--pu)' },
    { id: 'planning',       rotulo: 'Planning',            cor: 'tl', dot: 'var(--tl)' },
    { id: 'planejado',      rotulo: 'Planejado',           cor: 'in', dot: 'var(--in)' },
    { id: 'em_andamento',   rotulo: 'Em Andamento',        cor: 'ac', dot: 'var(--ac)' },
    { id: 'validacao_area', rotulo: 'Validação da área',   cor: 'wn', dot: 'var(--wn)' },
    { id: 'validacao',      rotulo: 'Validação PM/PO',     cor: 'wn', dot: 'var(--wn)' },
    // RELEASE (11/12/2026): o PM/PO aprovou; espera o codigo chegar a main.
    { id: 'release',        rotulo: 'Release',             cor: 'tl', dot: 'var(--tl)' },
    { id: 'concluido',      rotulo: 'Concluído',           cor: 'ok', dot: 'var(--ok)' },
    { id: 'negada',         rotulo: 'Negada',              cor: 'dg', dot: 'var(--dg)' }
  ];
  var ETAPA_POR_ID = {};
  ETAPAS.forEach(function (e) { ETAPA_POR_ID[e.id] = e; });
  ETAPA_POR_ID.atrasado = { id: 'atrasado', rotulo: 'Atrasado', cor: 'dg', dot: 'var(--dg)' };
  /* ANALISE QA (EP-035, 21/12/2026): a etapa da esteira de QA, entre Em
     andamento e Validacao da area. O rotulo existe sempre (uma demanda que la
     estiver tem nome em qualquer tela), mas ela so entra na lista de etapas
     (seletores, importacao, paineis) quando o servidor diz que a esteira esta
     ligada (`esteira_qa`, chave ESTEIRA_QA_LIGADA do Worker). */
  var ETAPA_QA = { id: 'analise_qa', rotulo: 'Análise QA', cor: 'pu', dot: 'var(--pu)' };
  ETAPA_POR_ID.analise_qa = ETAPA_QA;
  // TESTE DE RELEASE (21/12/2026): "primeiro e release (dev), depois o teste da release (QA)".
  var ETAPA_TR = { id: 'teste_release', rotulo: 'Teste de Release', cor: 'pu', dot: 'var(--pu)' };
  ETAPA_POR_ID.teste_release = ETAPA_TR;
  function sincronizaEtapaQa() {
    [[ETAPA_QA, 'em_andamento'], [ETAPA_TR, 'release']].forEach(function (par) {
      var i = ETAPAS.indexOf(par[0]);
      if (esteiraQa()) { if (i < 0) ETAPAS.splice(ETAPAS.indexOf(ETAPA_POR_ID[par[1]]) + 1, 0, par[0]); }
      else if (i >= 0) ETAPAS.splice(i, 1);
    });
  }
  /** A esteira de QA esta ligada no servidor (vem no login e no quem-sou). */
  function esteiraQa() { return !!(APP && APP.eu && APP.eu.esteira_qa); }
  /** A conta tem a marca QA (cumulativa com dev, Dados/BI ou admin). */
  function souQa() { return esteiraQa() && !!APP.eu.qa; }
  /** QA ISOLADO: a marca QA numa conta sem papel de trabalho (consulta). Ve so
      a esteira de QA: Analise QA, Validacao da area e Teste de Release. */
  function soQa() { return souQa() && ['admin', 'analista', 'dev'].indexOf(APP.papel) < 0; }
  var TIPOS = { sustentacao: { rotulo: 'Sustentação', ico: 'wrench' }, evolucao: { rotulo: 'Evolução', ico: 'rocket' } };

  // ── Estado do app ─────────────────────────────────────────────────────
  var APP = {
    D: null,            // a base, como veio da rota `dados`
    eu: null,           // usuario do login (rm_eu)
    papel: '',
    token: '',
    carregadoEm: 0,
    telas: {},
    ordem: [],
    rota: { tela: '', aba: '', param: '' },
    sessaoCaiu: false   // a sessao venceu com a tela aberta (ver `sessaoExpirou`)
  };
  // "Ainda nao tenho demandas — entrar assim mesmo": nao pergunta de novo nesta entrada.
  var VINCULO_DEPOIS = 'rm_vinculo_depois';

  function lerSessao() {
    try { APP.eu = JSON.parse(sessionStorage.getItem('rm_eu') || 'null'); } catch (_) { APP.eu = null; }
    APP.token = sessionStorage.getItem('rm_admin_token') || sessionStorage.getItem('rm_dev_token') || '';
    APP.papel = (APP.eu && APP.eu.papel) || (sessionStorage.getItem('rm_admin_token') ? 'admin' : sessionStorage.getItem('rm_dev_token') ? 'dev' : '');
    // Link de visualizacao sem login (PRD RF-32): so quando ninguem entrou.
    APP.visao = !APP.token && modoVisao();
    if (APP.visao) { APP.eu = null; APP.papel = 'consulta'; }
    if (typeof sincronizaEtapaQa === 'function') sincronizaEtapaQa();
  }

  /* O LINK DE VISUALIZACAO SEM LOGIN (PRD RF-32), o mesmo do gantt.html:
     `?view=vz-audax-26` liga o modo so leitura e `&k=` leva a chave que o
     Worker confere na leitura (secret VIEW_CHAVE), guardada na aba como no
     Gantt (`rm_view_key`). No modo, o app abre so o Planejamento, como
     Consulta, sem menu e sem nenhum gesto de gravar. */
  var VIEW_KEY = 'vz-audax-26';
  function modoVisao() {
    try {
      var q = new URLSearchParams(location.search || '');
      if (q.get('view') !== VIEW_KEY) return false;
      var k = q.get('k');
      if (k) sessionStorage.setItem('rm_view_key', k);
      return true;
    } catch (_) { return false; }
  }
  function chaveVisao() {
    try { return new URLSearchParams(location.search || '').get('k') || sessionStorage.getItem('rm_view_key') || ''; } catch (_) { return ''; }
  }

  /* A SESSAO E A MESMA DAS TELAS ANTIGAS: as chaves sao as que admin.html e
     dev.html ja leem. Quem entra aqui e clica em "Editar" cai no editor de
     sempre ja logado — e vice-versa. */
  function gravarSessao(token, usuario) {
    try {
      // Cada entrada pergunta o vinculo de novo, como a do dev.html.
      sessionStorage.removeItem(VINCULO_DEPOIS);
      sessionStorage.setItem('rm_eu', JSON.stringify(usuario || {}));
      if ((usuario || {}).papel !== 'admin') {
        sessionStorage.setItem('rm_dev_token', token);
        sessionStorage.setItem('rm_dev_authed', '1');
      } else {
        sessionStorage.setItem('rm_admin_token', token);
      }
    } catch (_) {}
    lerSessao();
  }

  function limparSessao() {
    ['rm_eu', 'rm_admin_token', 'rm_admin_pw', 'rm_dev_token', 'rm_dev_pw', 'rm_dev_authed', VINCULO_DEPOIS].forEach(function (k) {
      try { sessionStorage.removeItem(k); } catch (_) {}
    });
    lerSessao();
  }

  /* ── A SESSAO CAI SOZINHA, E O APP TEM DE PERCEBER ─────────────────────
     A regra do `sessaoExpirou` do admin.html e do dev.html. A sessao vale 12 h
     e, vencida com a aba aberta, o app seguia mostrando a base velha sem dizer
     nada — so a primeira gravacao avisava "Sessao expirada", e o que a pessoa
     mexeu entre o vencimento e a gravacao parecia valer.

     Qualquer 401 de sessao, em QUALQUER chamada (a releitura de 30 s, a volta
     do foco, uma acao), derruba a sessao na hora e traz a tela de entrar.

     A INTERCEPTACAO E NO `fetch`, como nas telas antigas, e nao chamada a
     chamada: axis-acoes.js, o Poker, a hidratacao do historico e a escolha da
     interface tem fetch proprio, e o proximo a ser escrito esqueceria.

     O QUE ESTAVA NA TELA NAO SE PERDE (o "o que está na tela não se perdeu"
     das antigas): o formulario, as gavetas e as caixas abertas ficam no DOM,
     so escondidos, e voltam depois da entrada; a rota tambem, porque o hash
     nao muda. O formulario de demanda guarda ainda o rascunho no navegador
     (axis-form-demanda.js), para o caso de a aba fechar antes de entrar de
     novo. Se quem entra e OUTRA conta, o que era da anterior sai da tela.

     UMA DIFERENCA DE PROPOSITO: `senha-alterar` responde 401 `credencial`
     quando a SENHA ATUAL digitada na troca esta errada. Nas telas antigas isso
     derrubava a sessao de quem so errou a senha; aqui fica de fora, com o
     login. A sessao vencida, nessa rota, volta 403 `sem_conta`. */
  var ACOES_SEM_SESSAO = ['login', 'auth', 'cadastrar', 'esqueci', 'redefinir', 'reset', 'senha-alterar'];
  var ERROS_DE_SESSAO = ['senha', 'credencial', 'token', 'sessao'];
  function caiuASessao(status, acao, erro) {
    return status === 401 && ACOES_SEM_SESSAO.indexOf(acao) < 0 && ERROS_DE_SESSAO.indexOf(erro) >= 0;
  }
  /** Embrulha o fetch: a resposta 401 do Worker com erro de sessao chama
      `aoCair`. Quem chamou recebe a resposta igual (o corpo so pode ser lido
      uma vez, entao volta uma copia). */
  function vigiaSessao(nativo, url, aoCair) {
    return async function (recurso, opcoes) {
      var res = await nativo.apply(raiz, arguments);
      try {
        if (res.status !== 401) return res;
        var u = typeof recurso === 'string' ? recurso : (recurso && recurso.url) || '';
        if (u.indexOf(url) !== 0) return res;
        var acao = '';
        try { acao = (JSON.parse((opcoes && opcoes.body) || '{}') || {}).action || ''; } catch (_) {}
        var texto = await res.text();
        var erro = '';
        try { erro = (JSON.parse(texto) || {}).error || ''; } catch (_) {}
        if (caiuASessao(res.status, acao, erro)) aoCair();
        return new Response(texto, { status: res.status, statusText: res.statusText, headers: res.headers });
      } catch (_) { return res; }
    };
  }

  var _sessaoCaiu = false;   // venceu, e a tela espera a entrada de novo
  var _caiuDe = '';          // o login de quem estava na tela
  var _escondidos = [];      // o que estava aberto por cima, so escondido
  var _travas = [];
  // Derruba a sessao e pede a entrada. NAO avisa o servidor: o token ja nao
  // vale, e o logout voltaria 401 — reentrando aqui.
  function sessaoExpirou() {
    if (_sessaoCaiu || !APP.token) return;   // varias chamadas em paralelo, um aviso so
    _sessaoCaiu = true;
    APP.sessaoCaiu = true;
    _caiuDe = (APP.eu || {}).login || '';
    var comTela = !!APP.D;
    if (raiz.AXIS_FORM && raiz.AXIS_FORM.guardaRascunho) raiz.AXIS_FORM.guardaRascunho();
    _escondidos = [];
    if (comTela) {
      document.querySelectorAll('body > .ovl, body > .gv-fundo, body > .modal-overlay').forEach(function (o) {
        _escondidos.push({ el: o, display: o.style.display });
        o.style.display = 'none';
      });
    }
    var raizHtml = document.documentElement;
    _travas = ['gv-trava', 'fl-trava'].filter(function (c) { return raizHtml.classList.contains(c); });
    _travas.forEach(function (c) { raizHtml.classList.remove(c); });
    limparSessao();
    _novoNoServidor = false;
    _noVinculo = false;
    desenharLogin(comTela ? 'Sua sessão expirou (ela vale 12 horas). Entre de novo — o que está na tela não se perdeu.'
                          : 'Sua sessão expirou. Entre de novo.', { usuario: _caiuDe });
  }

  /** Depois da entrada: devolve o que estava aberto, ou tira da tela o que
      era de outra conta. Devolve quantos itens voltaram. */
  function voltaDaSessao() {
    if (!_sessaoCaiu) return 0;
    var mesma = !_caiuDe || ((APP.eu || {}).login || '') === _caiuDe;
    var voltaram = 0;
    _escondidos.forEach(function (x) {
      if (!x.el.isConnected) return;
      if (mesma) { x.el.style.display = x.display; voltaram++; }
    });
    if (mesma) _travas.forEach(function (c) { document.documentElement.classList.add(c); });
    else {
      // O rascunho fica guardado para a conta dona dele; so a tela e limpa.
      if (raiz.AXIS_FORM && raiz.AXIS_FORM.soltar) raiz.AXIS_FORM.soltar();
      fecharGavetas();
      _escondidos.forEach(function (x) { if (x.el.isConnected) x.el.remove(); });
    }
    _escondidos = []; _travas = [];
    _sessaoCaiu = false;
    APP.sessaoCaiu = false;
    if (mesma && voltaram) toast('Bem-vindo de volta. O que estava na tela continua aqui — salve de novo o que ficou pela metade.');
    else if (mesma) toast('Bem-vindo de volta.');
    return voltaram;
  }

  /* VERSAO NOVA PUBLICADA COM A TELA ABERTA (22/12/2026). A aba aberta antes de
     um deploy segue com o codigo antigo ate recarregar: foi assim que o dev da
     AX-2682 entregou na Validacao da area horas depois de a esteira de QA mandar
     a evolucao para a Analise QA, e o servidor devolveu a etapa. Todo script do
     axis.html leva o selo `?v=` do proprio conteudo: relido sem cache a cada 5
     minutos e ao voltar para a aba, um script com selo que a tela aberta nao
     carregou quer dizer versao nova, e aparece a faixa para recarregar. Nao
     recarrega sozinho, para nao perder formulario pela metade. */
  var VERSAO_A_CADA_MS = 5 * 60 * 1000;
  var _versaoAvisada = false, _versaoUltima = 0;
  function nomeComSelo(src) {
    var r = /([^\/?#]+\.js)\?v=([0-9a-z]+)/i.exec(String(src || ''));
    return r ? r[1] + '?v=' + r[2] : '';
  }
  function selosDaTela() {
    var out = {};
    Array.prototype.forEach.call(document.querySelectorAll('script[src]'), function (s) {
      var k = nomeComSelo(s.getAttribute('src')); if (k) out[k] = 1;
    });
    return out;
  }
  function selosNoHtml(html) {
    var out = [], re = /<script[^>]*\ssrc="([^"]+)"/gi, r;
    html = String(html || '').replace(/<!--[\s\S]*?-->/g, '');
    while ((r = re.exec(html))) { var k = nomeComSelo(r[1]); if (k) out.push(k); }
    return out;
  }
  /** Ha script com selo novo no axis.html publicado? (lista vazia = nao sabe). */
  function versaoMudou(html, tela) {
    var pub = selosNoHtml(html);
    if (!pub.length || !Object.keys(tela).length) return false;
    return pub.some(function (k) { return !tela[k]; });
  }
  function conferirVersao() {
    var agora = Date.now();
    if (_versaoAvisada || typeof fetch !== 'function' || agora - _versaoUltima < 60000) return;
    _versaoUltima = agora;
    fetch('axis.html?b=' + agora, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (html) { if (versaoMudou(html, selosDaTela())) avisarVersaoNova(); })
      .catch(function () {});
  }
  function avisarVersaoNova() {
    if (_versaoAvisada || document.getElementById('axa-versao-nova')) return;
    _versaoAvisada = true;
    var d = document.createElement('div');
    d.id = 'axa-versao-nova';
    d.setAttribute('role', 'alert');
    d.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:99999;display:flex;align-items:center;gap:12px;' +
      'max-width:calc(100% - 24px);padding:10px 14px;border-radius:10px;background:#111;color:#fff;border:1px solid #00FD54;' +
      'box-shadow:0 6px 24px rgba(0,0,0,.35);font:600 14px/1.35 Inter,Segoe UI,Arial,sans-serif';
    d.innerHTML = '<span>Saiu uma versão nova do AXIS. Recarregue para usar as regras atuais — salve antes o que estiver pela metade.</span>' +
      '<button type="button" data-versao-recarregar="1" style="flex:none;background:#00FD54;color:#000;border:0;border-radius:8px;padding:6px 12px;font:700 13px Inter,Segoe UI,Arial,sans-serif;cursor:pointer">Recarregar</button>';
    d.querySelector('[data-versao-recarregar]').addEventListener('click', function () { location.reload(); });
    document.body.appendChild(d);
  }
  var _vigiandoVersao = false;
  function vigiarVersao() {
    if (_vigiandoVersao) return;
    _vigiandoVersao = true;
    setInterval(conferirVersao, VERSAO_A_CADA_MS);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') conferirVersao(); });
  }

  /* A QUEDA DE REDE SE REPETE AQUI TAMBEM (09/11/2026): "nao esta tendo mais
     redundancias para forcar a solucao desse erro". As telas antigas insistem
     (`rede-repete.js`: 2s, 6s e 15s, com "tentando de novo (1 de 3)"); o app
     mostrava "Failed to fetch" na primeira perda de pacote. Toda chamada ao
     Worker passa por aqui. So a queda de rede se repete — erro HTTP (401, 409,
     500) volta na hora, porque repetir nao o resolve. */
  /* `lim` (opcional): { max, calado }. A gravacao passa `max` curto e, se a
     rede/servidor nao responder, a alteracao vai para a FILA (abaixo) em vez de
     prender a pessoa esperando. `calado`: sem aviso nenhum (reenvio da fila). */
  async function postar(corpo, replacer, extraFetch, lim) {
    var R = raiz.REDEREPETE, quedas = 0;
    var max = lim && lim.max != null ? lim.max : null;
    for (;;) {
      try {
        return await fetch(WORKER, Object.assign({ method: 'POST', headers: { 'Content-Type': 'application/json' },
                                                   body: JSON.stringify(corpo, replacer) }, extraFetch || {}));
      } catch (e) {
        if (!R || !R.ehQueda(e) || !R.deveRepetir(quedas) || (max != null && quedas >= max)) throw e;
        if (!(lim && lim.calado)) { try { toast(R.aviso(quedas)); } catch (_) {} }
        await new Promise(function (ok) { setTimeout(ok, R.espera(quedas)); });
        quedas += 1;
      }
    }
  }

  /* ═══ A FILA DE GRAVACOES PENDENTES (10/11/2026) ══════════════════════════
     "trate de forma preventiva para evitar que o usuario perceba o erro e
     force a gravacao". O Worker esta no plano Free (10 ms de CPU) e a base tem
     3,4 MB: em 10/11 a maioria das gravacoes voltava "Error 1102 — Worker
     exceeded resource limits", sem CORS, que a tela le como queda de rede.
     Cada tentativa e independente (umas passam, outras nao), entao insistir
     resolve — mas nao com a pessoa olhando.

     Quando a gravacao nao entra nas tentativas rapidas, a ALTERACAO (o patch,
     nunca a base inteira) vai para uma fila no navegador, por conta. A tela ja
     mostra a mudanca (aplicada por cima da base lida), um selo discreto diz
     "Salvando…", e a fila reenvia sozinha a cada 20 s e ao reabrir o app.
     Reenviar e seguro: cada envio rele a base do servidor e reaplica so o
     patch (`GRAVACAO.gravar`); se a anterior tinha entrado, vira no-op.
     Recusa de REGRA (409, 400) nao e repetida: sai da fila e e avisada. */
  var FILA_PREF = 'axis_fila_v1:';
  var APAGA = '__axis_apaga__';
  var FILA_INTERVALO = 20000;
  var FILA_CONFLITO_MAX = 6;
  /* NADA SAI DA FILA SEM O SERVIDOR ACEITAR OU A PESSOA DESCARTAR (24/12/2026,
     AX-2744). A fila so insistia na queda de rede, no 401 e no conflito: um
     429, um 500, um 403 ou a leitura da base que falhava ("Falha ao ler dados",
     que `ehQueda` nao reconhece) tiravam a alteracao da fila para sempre — e a
     pessoa ja tinha visto "Salvo.". Agora:
       - limite e servidor fora (408, 425, 429, 5xx) e leitura vazia = queda:
         fica e reenvia com espera crescente;
       - recusa de regra (400, 403, pre-voo, card apagado, conflito esgotado)
         vai para "Alteracoes nao salvas", com o patch guardado, e a pessoa
         escolhe reenviar ou descartar;
       - item com mais de 24 h na fila nao e mais enviado sozinho (gravaria por
         cima de dados novos): vai para a mesma lista e pede confirmacao. */
  var FILA_VALIDADE_MS = 24 * 3600 * 1000;
  var NAOSALVAS_PREF = 'axis_naosalvas_v1:';
  function filaPassageira(status) {
    var s = Number(status) || 0;
    return s === 408 || s === 425 || s === 429 || s >= 500;
  }
  /** Para onde vai o item depois de um envio: 'ok' | 'sessao' | 'repete' | 'conflito' | 'nao_salva'. */
  function filaDestino(r, it) {
    if (r && r.ok) return 'ok';
    if (r && r.status === 401) return 'sessao';
    if (!r || r.queda || filaPassageira(r.status)) return 'repete';
    if (r.status === 409 && r.codigo === 'conflito' && ((it && it.tent) || 0) < FILA_CONFLITO_MAX) return 'conflito';
    return 'nao_salva';
  }
  function filaVencido(it, agora) {
    var t = Date.parse((it || {}).em || '');
    return !isNaN(t) && agora - t > FILA_VALIDADE_MS;
  }
  function naoSalvasChave() { return NAOSALVAS_PREF + (((APP.eu || {}).login) || '_'); }
  function naoSalvasLer() {
    try { var v = JSON.parse(localStorage.getItem(naoSalvasChave()) || '[]'); return Array.isArray(v) ? v : []; }
    catch (_) { return []; }
  }
  function naoSalvasSalvar(l) {
    try { if (l.length) localStorage.setItem(naoSalvasChave(), JSON.stringify(l)); else localStorage.removeItem(naoSalvasChave()); }
    catch (_) {}
  }
  /** Guarda a alteracao recusada ANTES de ela sair da fila: nao ha instante em que ela nao esteja em lugar nenhum. */
  function naoSalvasEntra(it, r) {
    var l = naoSalvasLer();
    if (l.some(function (x) { return x.uid === it.uid; })) return;
    l.push({ uid: it.uid, patch: it.patch, raiz: it.raiz || null, raizAntes: it.raizAntes || null, ok: it.ok || '', em: it.em || '',
             recusadaEm: new Date().toISOString(), erro: (r && r.erro) || 'Recusada pelo servidor.',
             codigo: (r && r.codigo) || '', status: (r && r.status) || 0 });
    naoSalvasSalvar(l);
  }
  /** Tira da fila o item `uid` (relendo a fila: outra aba pode ter mexido). Devolve a fila que ficou. */
  function filaTira(uid) {
    var l = filaLer();
    var i = l.findIndex(function (x) { return x.uid === uid; });
    if (i >= 0) { l.splice(i, 1); filaSalvar(l); }
    return l;
  }
  var _filaRodando = false;
  function filaChave() { return FILA_PREF + (((APP.eu || {}).login) || '_'); }
  function filaLer() {
    try { var v = JSON.parse(localStorage.getItem(filaChave()) || '[]'); return Array.isArray(v) ? v : []; }
    catch (_) { return []; }
  }
  function filaSalvar(l) {
    try { if (l.length) localStorage.setItem(filaChave(), JSON.stringify(l)); else localStorage.removeItem(filaChave()); }
    catch (_) {}
  }
  // `undefined` no patch APAGA o campo; o JSON o perderia, entao vira marcador.
  function filaCodifica(patch) {
    return JSON.parse(JSON.stringify(patch || {}, function (k, v) { return v === undefined ? APAGA : v; }));
  }
  function filaDecodifica(patch) {
    var p = {};
    Object.keys(patch || {}).forEach(function (id) {
      var n = patch[id];
      if (n && typeof n === 'object' && !Array.isArray(n)) {
        var o = {};
        Object.keys(n).forEach(function (k) { o[k] = n[k] === APAGA ? undefined : n[k]; });
        p[id] = o;
      } else p[id] = n;
    });
    return p;
  }
  /** A base com as alteracoes ainda na fila por cima: a tela nao "desfaz". */
  function comFila(D) {
    APP.servidor = D;   // a base do servidor SEM a fila por cima: o "antes" da gravacao que manda so a alteracao
    var l = filaLer();
    if (!l.length || !D || !raiz.GRAVACAO || !raiz.GRAVACAO.aplicar) return D;
    l.forEach(function (it) {
      try { D = raiz.GRAVACAO.aplicar(D, filaDecodifica(it.patch), it.raiz, it.raizAntes); } catch (_) {}
    });
    return marcaSalvando(D);
  }
  /* O NUMERO AX NASCE NO SERVIDOR (16/11/2026: "a task foi criada porem sem
     numero"). Enquanto a demanda nova esta na fila, o card diz "salvando…" em
     vez de "—". O campo comeca com "_": o servidor o descarta (limpaEspelhos). */
  function marcaSalvando(D) {
    ((D || {}).melhorias || []).forEach(function (m) { if (m && !m.codigo) m._salvando = true; });
    return D;
  }
  function temNovaSemCodigo() {
    return ((APP.D || {}).melhorias || []).some(function (m) { return m && m._salvando; });
  }
  function filaEntra(patch, raizTopo, okMsg, calado, de) {
    var l = filaLer();
    l.push({ uid: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), patch: filaCodifica(patch),
             raiz: raizTopo || null, raizAntes: (de || {}).raizAntes || null, visto: (de || {}).visto || null, ok: okMsg || '', em: new Date().toISOString(), tent: 0, aviso: !calado });
    filaSalvar(l);
    filaPinta();
    setTimeout(filaProcessa, 0);
  }
  /* "SALVANDO…" ATE O SERVIDOR CONFIRMAR (27/12/2026, AX-2748 T-04): o "Salvo."
     saia no clique, antes de o servidor aceitar; se ele recusasse depois, o
     card "voltava". Agora o clique diz "Salvando…" (ou a frase da propria
     acao) e o "Salvo." sai aqui, quando a fila esvazia com o servidor tendo
     aceitado. Acao gravada calada (`ok: false`) continua calada. */
  function filaConfirmou(lote) {
    var l = lote || [];
    if (!l.some(function (x) { return x && x.aviso !== false; })) return;
    toast(l.some(function (x) { return x && x.tent; }) ? 'Alterações salvas no servidor.' : 'Salvo.');
  }
  /* ═══ "GRAVANDO…" ENQUANTO O SERVIDOR RESPONDE (24/12/2026, AX-2740) ═══════
     As acoes que o servidor valida antes de aceitar (justificativa do git, a
     decisao sobre ela) nao entram na fila: a tela espera a resposta. Essa
     espera era muda — a caixa fechava e nada acontecia por segundos. `ocupado`
     poe um selo com giro no canto e devolve a funcao que o tira; varias ao
     mesmo tempo mostram a mais recente. So aviso: nao trava a tela. */
  var _ocupados = [];
  function ocupado(msg) {
    var it = { msg: String(msg || 'Gravando…') };
    _ocupados.push(it);
    ocupadoPinta();
    var feito = false;
    return function () {
      if (feito) return;
      feito = true;
      var i = _ocupados.indexOf(it);
      if (i >= 0) _ocupados.splice(i, 1);
      ocupadoPinta();
    };
  }
  function ocupadoPinta() {
    if (typeof document === 'undefined') return;
    var el = document.getElementById('axocupado');
    if (!_ocupados.length) { if (el) el.remove(); return; }
    if (!document.getElementById('css-axocupado')) {
      var st = document.createElement('style');
      st.id = 'css-axocupado';
      st.textContent = '@keyframes axgira{to{transform:rotate(360deg)}}' +
        '#axocupado .gira{display:inline-block;width:12px;height:12px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:axgira .8s linear infinite;flex-shrink:0}' +
        '@media (prefers-reduced-motion: reduce){#axocupado .gira{animation:none;border-right-color:currentColor;opacity:.6}}';
      document.head.appendChild(st);
    }
    if (!el) {
      el = document.createElement('div');
      el.id = 'axocupado';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:61;display:flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;' +
        'font-size:12.5px;background:var(--sf2,#1e2633);color:var(--tx2,#c9d1dc);border:1px solid var(--bd,rgba(255,255,255,.12));' +
        'box-shadow:0 2px 8px rgba(0,0,0,.2)';
      document.body.appendChild(el);
    }
    el.innerHTML = '<span class="gira" aria-hidden="true"></span><span>' + esc(_ocupados[_ocupados.length - 1].msg) + '</span>';
  }
  function filaPinta() {
    if (typeof document === 'undefined') return;
    filaPintaSelo();
    naoSalvasPinta();
  }
  /* "NAO SALVAS" (AX-2744): o que o servidor recusou fica guardado aqui, com o
     motivo, ate a pessoa reenviar ou descartar. O selo mora acima do "Salvando…". */
  function naoSalvasPinta() {
    var n = APP.token ? naoSalvasLer().length : 0;
    var el = document.getElementById('axnaosalvas');
    if (!n) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('button');
      el.type = 'button';
      el.id = 'axnaosalvas';
      el.addEventListener('click', abrirNaoSalvas);
      document.body.appendChild(el);
    }
    el.style.cssText = 'position:fixed;left:16px;bottom:' + (document.getElementById('axfila') ? 56 : 16) + 'px;z-index:60;padding:6px 12px;border-radius:999px;' +
      'font:600 12.5px Inter,Segoe UI,Arial,sans-serif;cursor:pointer;background:var(--sf2,#1e2633);color:var(--dg-t,#ff8a8a);' +
      'border:1px solid rgba(var(--dg-rgb,255,90,90),.5);box-shadow:0 2px 8px rgba(0,0,0,.2)';
    el.textContent = '⚠ ' + n + (n === 1 ? ' alteração não salva' : ' alterações não salvas');
    el.setAttribute('aria-label', el.textContent + '. Abrir para reenviar ou descartar');
  }
  function naoSalvasResumo(x) {
    var p = filaDecodifica(x.patch || {});
    var ms = ((APP.D || {}).melhorias || []);
    var linhas = Object.keys(p).map(function (id) {
      var m = ms.find(function (y) { return y && y.id === id; });
      var nome = m ? ((m.codigo ? m.codigo + ' · ' : '') + (m.titulo || id)) : (p[id] && p[id].titulo) || id;
      var campos = p[id] && typeof p[id] === 'object' ? Object.keys(p[id]).filter(function (k) { return k.charAt(0) !== '_'; }) : [];
      return '<b>' + esc(nome) + '</b>' + (campos.length ? '<span style="color:var(--tx3)"> — ' + esc(campos.slice(0, 6).join(', ')) + (campos.length > 6 ? '…' : '') + '</span>' : '');
    });
    if (x.raiz) linhas.push('<b>Configuração geral</b><span style="color:var(--tx3)"> — ' + esc(Object.keys(x.raiz).join(', ')) + '</span>');
    return linhas.join('<br>') || '<b>Alteração</b>';
  }
  function abrirNaoSalvas() {
    var l = naoSalvasLer();
    if (!l.length) { naoSalvasPinta(); return; }
    var quando = function (iso) { var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
    var html = '<p style="margin:0 0 12px;color:var(--tx2)">O servidor não aceitou estas alterações. Elas estão guardadas neste navegador: envie de novo depois de conferir o card, ou descarte.</p>' +
      l.map(function (x) {
        return '<div style="border:1px solid var(--bd);border-radius:10px;padding:10px 12px;margin-bottom:10px">' +
          '<div style="font-size:13.5px;line-height:1.5">' + naoSalvasResumo(x) + '</div>' +
          '<div style="font-size:12.5px;color:var(--dg-t,#ff8a8a);margin-top:6px">' + esc(x.erro || '') + '</div>' +
          '<div style="font-size:12px;color:var(--tx3);margin-top:2px">Feita em ' + esc(quando(x.em)) + ' · recusada em ' + esc(quando(x.recusadaEm)) + '</div>' +
          '<div style="display:flex;gap:8px;margin-top:8px">' +
          '<button type="button" class="btnp" data-ns-reenviar="' + esc(x.uid) + '">Enviar de novo</button>' +
          '<button type="button" class="btn" data-ns-descartar="' + esc(x.uid) + '">Descartar</button></div></div>';
      }).join('');
    var g = gaveta({ titulo: 'Alterações não salvas (' + l.length + ')', html: html });
    g.corpo.addEventListener('click', function (e) {
      var re = e.target.closest('[data-ns-reenviar]'), de = e.target.closest('[data-ns-descartar]');
      var uid = re ? re.getAttribute('data-ns-reenviar') : de ? de.getAttribute('data-ns-descartar') : '';
      if (!uid) return;
      var lista = naoSalvasLer();
      var x = lista.find(function (y) { return y.uid === uid; });
      if (!x) { g.fechar(); abrirNaoSalvas(); return; }
      if (de && !confirm('Descartar esta alteração? Ela não será salva.')) return;
      // Reenviar: entra na fila de novo ANTES de sair desta lista (validade e tentativas zeradas).
      if (re) enfileira(filaDecodifica(x.patch), { raiz: x.raiz || undefined, raizAntes: x.raizAntes || undefined, ok: false });
      naoSalvasSalvar(lista.filter(function (y) { return y.uid !== uid; }));
      g.fechar();
      naoSalvasPinta();
      toast(re ? 'Enviando a alteração de novo…' : 'Alteração descartada.');
      if (naoSalvasLer().length) abrirNaoSalvas();
    });
  }
  function filaPintaSelo() {
    var n = APP.token ? filaLer().length : 0;
    var el = document.getElementById('axfila');
    if (!n) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'axfila';
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:60;padding:6px 12px;border-radius:999px;' +
        'font-size:12.5px;background:var(--sf2,#1e2633);color:var(--tx2,#c9d1dc);border:1px solid var(--bd,rgba(255,255,255,.12));' +
        'box-shadow:0 2px 8px rgba(0,0,0,.2)';
      document.body.appendChild(el);
    }
    el.textContent = '⟳ Salvando ' + n + (n === 1 ? ' alteração…' : ' alterações…');
  }
  /* A FILA VAI EM LOTE (27/12/2026, AX-2747 T-01): as alteracoes pendentes, na
     ordem, entram por cima de UMA leitura da base e vao num envio so
     (`GRAVACAO.gravar` com `lote`). O lote para antes de um item vencido (ele
     tem caminho proprio) e tem teto, para um envio nao crescer sem fim. Queda,
     sessao e conflito valem para o lote inteiro (contados no primeiro item).
     Recusa de REGRA no lote nao diz qual item foi: a rodada volta a mandar um
     por vez (`umPorVez`), e so o culpado vai para "Nao salvas". */
  var FILA_LOTE_MAX = 25;
  function filaLote(l, agora) {
    var lote = [];
    for (var k = 0; k < l.length && lote.length < FILA_LOTE_MAX; k++) {
      if (filaVencido(l[k], agora)) break;
      lote.push(l[k]);
    }
    return lote;
  }
  async function filaProcessa() {
    if (_filaRodando || !APP.token || _sessaoCaiu) return;
    var l = filaLer();
    if (!l.length) { filaPinta(); return; }
    _filaRodando = true;
    var umPorVez = false;
    try {
      while (l.length) {
        var it = l[0];
        if (filaVencido(it, Date.now())) {
          naoSalvasEntra(it, { erro: 'Ficou mais de 24 h sem conseguir salvar. Confira o card antes de enviar de novo.', codigo: 'vencida' });
          l = filaTira(it.uid);
          toast('Uma alteração antiga não foi enviada sozinha: confira em “Não salvas”.', 'erro');
          try { await carregar(); desenhar(true); } catch (_) {}
          continue;
        }
        var lote = umPorVez ? [it] : filaLote(l, Date.now());
        var r = lote.length > 1
          ? await gravar(null, { lote: lote.map(function (x) { return { patch: filaDecodifica(x.patch), raiz: x.raiz || undefined, raizAntes: x.raizAntes || undefined, visto: x.visto || undefined }; }), daFila: true })
          : await gravar(filaDecodifica(it.patch), { raiz: it.raiz || undefined, raizAntes: it.raizAntes || undefined, visto: it.visto || undefined, daFila: true });
        l = filaLer();
        var i = l.findIndex(function (x) { return x.uid === it.uid; });
        var destino = filaDestino(r, i >= 0 ? l[i] : it);
        if (destino === 'ok') {
          var foram = lote.map(function (x) { return x.uid; });
          l = l.filter(function (x) { return foram.indexOf(x.uid) < 0; });
          filaSalvar(l);
          try { if (raiz.AXIS_ACOES && raiz.AXIS_ACOES.avisaRevertidos) raiz.AXIS_ACOES.avisaRevertidos(r); } catch (_) {}
          // Demanda nova ganhou o numero AX: a tela o mostra ja, sem baixar a base (AX-2747 T-02).
          if (l.length && temNovaSemCodigo()) { try { await adotarBase(r); desenhar(true); } catch (_) {} }
          if (!l.length) {
            try { await adotarBase(r); desenhar(true); } catch (_) {}
            filaConfirmou(lote);
          }
          continue;
        }
        // Outra aba ja tirou este item da fila (enviou ou descartou): nada a decidir aqui.
        if (i < 0) continue;
        if (lote.length > 1 && destino === 'nao_salva') { umPorVez = true; continue; }
        if (destino === 'sessao' || destino === 'repete') {
          var tent = l[i].tent = (l[i].tent || 0) + 1;
          filaSalvar(l);
          // Reenvio rapido e crescente (2 s, 4 s ... ate 15 s); o intervalo de 20 s fica de reserva.
          // A sessao vencida espera a pessoa entrar de novo (`voltaDaSessao` chama a fila).
          if (destino === 'repete') setTimeout(filaProcessa, Math.min(2000 * tent, 15000));
          break;
        }
        /* CONFLITO NAO E RECUSA DE REGRA (23/12/2026, "movimenta na esteira e
           volta"): com a base regravada a cada ~30 s, perder a corrida duas
           vezes seguidas e comum. Descartar aqui desfazia o card do dev. Fica
           na fila e reenvia com espera crescente e um pouco de sorteio (para
           duas telas nao baterem juntas de novo); so depois de FILA_CONFLITO_MAX
           tentativas desiste e avisa. */
        if (destino === 'conflito') {
          var tc = l[i].tent = (l[i].tent || 0) + 1; filaSalvar(l);
          setTimeout(filaProcessa, Math.min(3000 * tc, 20000) + Math.floor(Math.random() * 2000));
          break;
        }
        /* Recusa de regra: repetir nao resolve. Vai para "Nao salvas" ANTES de sair
           da fila, a tela volta ao servidor e a pessoa e avisada de onde ela ficou. */
        naoSalvasEntra(l[i], r);
        l = filaTira(it.uid);
        /* As recusas de horas e de entrega ja dizem o que fazer e onde: vao inteiras. */
        var HORAS = { horas_obrigatorias: 1, horas_realizadas: 1, entrega_incompleta: 1 };
        toast((r && HORAS[r.codigo] && r.erro ? r.erro : 'Uma alteração não pôde ser salva: ' + ((r && r.erro) || 'recusada pelo servidor') + '.') +
              ' Ela ficou guardada em “Não salvas”.', 'erro');
        try { await carregar(); desenhar(true); } catch (_) {}
      }
    } finally {
      _filaRodando = false;
      filaPinta();
    }
  }

  async function api(action, extra) {
    var corpo = Object.assign({ action: action }, APP.token ? { token: APP.token } : APP.visao && chaveVisao() ? { chave: chaveVisao() } : {}, extra || {});
    return lerResposta(await postar(corpo));
  }
  /** O corpo JSON da resposta, ou o erro com status e codigo (o mesmo de `api`). */
  async function lerResposta(r) {
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) {
      var e = new Error(fraseDoErro(r.status, j));
      e.status = r.status;
      // O codigo do erro (`conflito`, `titulo_repetido`...) e o corpo inteiro:
      // dois 409 com motivos diferentes pedem respostas diferentes da tela.
      e.codigo = j.error || '';
      e.corpo = j;
      throw e;
    }
    return j;
  }

  /* ═══ ERROS QUE SE EXPLICAM (AX-2751, 27/12/2026) ══════════════════════════
   * A tela mostrava `detail || error || 'HTTP ' + status`: "HTTP 502", "Falha ao
   * salvar" e o JSON do GitHub chegavam crus. Agora: o `detail` que o Worker
   * escreveu para gente continua (ja e frase em portugues); codigo tecnico e
   * status viram a frase do dicionario, que diz o que aconteceu e o que fazer;
   * e o que nao tem explicacao (5xx, codigo desconhecido) vai para o registro,
   * com o codigo curto na mensagem para o suporte achar. */
  var FRASE_DO_CODIGO = {
    'Falha ao ler dados': 'O servidor não conseguiu ler a base agora. Tente de novo em instantes.',
    'Falha ao salvar': 'O servidor não conseguiu gravar agora. O que você fez fica guardado; tente de novo em instantes.',
    'JSON invalido': 'O pedido chegou incompleto ao servidor. Recarregue a página e tente de novo.',
    muitas_tentativas: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.',
    sessao: 'Sua sessão expirou. Entre de novo.',
    token: 'Sua sessão expirou. Entre de novo.',
    credencial: 'Sua sessão expirou ou a senha não confere. Entre de novo.',
    sem_permissao: 'Seu perfil não pode fazer isso. Se precisar, fale com o PM/PO.',
    nao_encontrada: 'Não encontrei esta demanda: ela pode ter sido excluída ou mesclada. Recarregue a tela.',
    conflito: 'Outra pessoa gravou ao mesmo tempo. Tente de novo.',
    sem_banco: 'O banco do servidor está fora do ar agora. Tente de novo em instantes.'
  };
  var FRASE_DO_STATUS = {
    400: 'O servidor recusou o pedido. Confira os campos e tente de novo.',
    401: 'Sua sessão expirou. Entre de novo.',
    403: 'Seu perfil não pode fazer isso. Se precisar, fale com o PM/PO.',
    404: 'Não encontrei o que foi pedido. Recarregue a tela.',
    409: 'Outra pessoa mudou isto ao mesmo tempo. Recarregue e tente de novo.',
    413: 'O arquivo ou o pedido é grande demais para o servidor.',
    429: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.'
  };
  // Codigos que sao do servidor, nao para gente: a frase do dicionario manda, nunca o `detail`.
  var CODIGOS_TECNICOS = ['Falha ao ler dados', 'Falha ao salvar', 'JSON invalido', 'sem_banco'];
  function pareceTecnico(t) {
    return /^\s*[{\[]|HTTP \d{3}|is at [0-9a-f]{6,}|sha|github|stack|undefined|TypeError|SyntaxError/i.test(String(t || ''));
  }
  function fraseDoErro(status, j) {
    j = j || {};
    var cod = String(j.error || ''), det = String(j.detail || '').trim();
    var tecnico = CODIGOS_TECNICOS.indexOf(cod) >= 0;
    if (det && !tecnico && !pareceTecnico(det)) return det;
    var frase = FRASE_DO_CODIGO[cod] || FRASE_DO_STATUS[status] ||
      (status >= 500 ? 'O servidor falhou ao responder. Tente de novo em instantes.' : 'O servidor recusou o pedido.');
    // Sem explicacao para a pessoa: vai para o registro, com o codigo na mensagem.
    if (status >= 500 || tecnico || (!FRASE_DO_CODIGO[cod] && !FRASE_DO_STATUS[status])) {
      frase += ' (código ' + registraErro({ tipo: 'servidor', status: status, mensagem: cod || ('HTTP ' + status), detalhe: det }) + ')';
    }
    return frase;
  }

  /* ═══ O REGISTRO DE ERROS (AX-2751) ════════════════════════════════════════
   * O codigo curto nasce AQUI, para a mensagem ja sair com ele sem esperar o
   * servidor; o envio vai por tras (sendBeacon). O mesmo erro na mesma pagina
   * vai uma vez so, e no maximo 20 por carga da pagina. */
  var _errosEnviados = 0, _errosVistos = {};
  function codigoDeErro() { return 'E-' + (Math.random().toString(16).slice(2) + '0000').slice(0, 4).toUpperCase(); }
  function registraErro(o) {
    o = o || {};
    var chave = (o.tipo || '') + '|' + (o.status || '') + '|' + String(o.mensagem || '').slice(0, 200);
    if (_errosVistos[chave]) return _errosVistos[chave];
    var codigo = codigoDeErro();
    _errosVistos[chave] = codigo;
    if (_errosEnviados >= 20) return codigo;
    _errosEnviados++;
    try {
      var corpo = JSON.stringify(Object.assign({ action: 'erro-registrar', codigo: codigo,
        tela: typeof location !== 'undefined' ? String(location.pathname + location.hash).slice(0, 200) : '',
        tipo: o.tipo || '', status: o.status || 0, mensagem: String(o.mensagem || '').slice(0, 500), detalhe: String(o.detalhe || '').slice(0, 2000) },
        APP.token ? { token: APP.token } : {}));
      var nav = raiz.navigator;
      if (nav && nav.sendBeacon && nav.sendBeacon(WORKER, corpo)) return codigo;
      if (raiz.fetch) raiz.fetch(WORKER, { method: 'POST', body: corpo, keepalive: true }).catch(function () {});
    } catch (_) {}
    return codigo;
  }
  /* Erro de tela e promessa sem tratamento: so o registro, sem aviso na tela
     (quem quebrou nao precisa de mais um alerta; o suporte ve). */
  function vigiaErros() {
    if (raiz.__axVigiaErros || !raiz.addEventListener) return;
    raiz.__axVigiaErros = true;
    var ignora = /ResizeObserver loop|^Script error\.?$/;
    raiz.addEventListener('error', function (e) {
      var msg = (e && e.message) || '';
      if (!msg || ignora.test(msg)) return;
      registraErro({ tipo: 'tela', mensagem: msg, detalhe: ((e.filename || '') + ':' + (e.lineno || '') + ':' + (e.colno || '') + '\n' + ((e.error && e.error.stack) || '')).slice(0, 2000) });
    });
    raiz.addEventListener('unhandledrejection', function (e) {
      var r = e && e.reason;
      var msg = (r && r.message) || String(r || '');
      if (!msg || ignora.test(msg)) return;
      registraErro({ tipo: 'promessa', status: (r && r.status) || 0, mensagem: msg, detalhe: ((r && r.stack) || '').slice(0, 2000) });
    });
  }

  async function entrar(login, senha) {
    var j = await api('login', { login: login, senhaUsuario: senha });
    if (!j.token) throw new Error('O servidor nao devolveu sessao.');
    gravarSessao(j.token, Object.assign({}, j.usuario || {}, { esteira_qa: !!j.esteira_qa }));
    return j.usuario;
  }

  function sair() {
    if (APP.token) api('logout').catch(function () {});
    limparSessao();
    APP.D = null;
    location.hash = '';
    desenhar();
  }

  /* A TRILHA DAS DEMANDAS VEM DO D1 quando a base nao a traz (historico-cliente.js):
     Item > Historico, a Validacao do PO, o funil dos Paineis e o Inicio leem
     `m.historico`, e a base deixou de leva-lo. O mesmo `lerDados` do admin. */
  function hidrata(j) {
    // No link sem login a trilha vai com a chave do link, como a leitura da base (a TV e o Planejamento).
    return raiz.HISTCLIENTE ? raiz.HISTCLIENTE.hidrata(j, WORKER, APP.token ? { token: APP.token } : APP.visao && chaveVisao() ? { chave: chaveVisao() } : {}) : Promise.resolve(j);
  }

  /* A ABERTURA DIZ O QUE ESTA FAZENDO (27/12/2026, AX-2748 T-03): a primeira
     leitura (9,4 MB) deixava a tela no esqueleto mudo, sem texto nem
     progresso. Agora ela le a resposta aos pedacos e escreve no esqueleto
     "Carregando a base de demandas… 3,2 de ~9,4 MB" (o total e o tamanho da
     ultima abertura, guardado no navegador; na primeira vez, so o que chegou).
     O historico e pedido junto, em paralelo (`HISTCLIENTE.adianta`). Sem
     leitura aos pedacos no navegador, cai no `api('dados')` de sempre. */
  var TAM_BASE_CHAVE = 'axis_base_bytes';
  function credLeitura() {
    return APP.token ? { token: APP.token } : APP.visao && chaveVisao() ? { chave: chaveVisao() } : {};
  }
  function cargaTexto(n, estimado) {
    var mb = function (b) { return (b / 1048576).toFixed(1).replace('.', ','); };
    if (!n) return 'Carregando a base de demandas…';
    return 'Carregando a base de demandas… ' + mb(n) + (estimado && n <= estimado * 1.1 ? ' de ~' + mb(estimado) : '') + ' MB';
  }
  async function dadosComProgresso() {
    var r = await postar(Object.assign({ action: 'dados' }, credLeitura()));
    if (!r.ok || !r.body || typeof r.body.getReader !== 'function' || typeof TextDecoder === 'undefined') return lerResposta(r);
    var estimado = 0;
    try { estimado = Number(localStorage.getItem(TAM_BASE_CHAVE)) || 0; } catch (_) {}
    var leitor = r.body.getReader(), partes = [], n = 0, ultimo = 0;
    for (;;) {
      var p = await leitor.read();
      if (p.done) break;
      partes.push(p.value);
      n += p.value.length;
      var agora = Date.now();
      if (agora - ultimo > 250) {
        ultimo = agora;
        var el = typeof document !== 'undefined' && document.getElementById('axcarga');
        if (el) el.textContent = cargaTexto(n, estimado);
      }
    }
    var tudo = new Uint8Array(n), pos = 0;
    partes.forEach(function (x) { tudo.set(x, pos); pos += x.length; });
    try { localStorage.setItem(TAM_BASE_CHAVE, String(n)); } catch (_) {}
    return JSON.parse(new TextDecoder('utf-8').decode(tudo));
  }
  async function carregar() {
    var primeira = !APP.D;
    if (primeira && raiz.HISTCLIENTE && raiz.HISTCLIENTE.adianta) raiz.HISTCLIENTE.adianta(WORKER, credLeitura());
    var j = await hidrata(primeira ? await dadosComProgresso() : await api('dados'));
    APP.D = comFila(j);
    APP.carregadoEm = Date.now();
    tiraFaixaRele();
    if (primeira) setTimeout(outrasSessoes, 0);
    return APP.D;
  }

  /* ═══ A RELEITURA QUE FALHA AVISA (AX-2752, 27/12/2026) ════════════════════
   * Depois de uma acao a tela rele a base (`recarregar`); se a leitura falhava,
   * varias acoes engoliam o erro e a tela seguia com dado velho sem dizer nada.
   * Agora fica uma faixa fixa, "Não consegui atualizar a tela", com "Tentar de
   * novo"; ela sai sozinha na proxima leitura que der certo. */
  function faixaRele(e) {
    if (typeof document === 'undefined' || !document.body) return;
    var f = document.getElementById('axrele');
    if (!f) {
      f = document.createElement('div');
      f.id = 'axrele';
      f.className = 'toast';
      f.setAttribute('role', 'alert');
      f.style.cssText = 'top:16px;bottom:auto;border-color:rgba(var(--wn-rgb),.55)';
      f.innerHTML = ico('alert') + '<span style="flex:1" data-rele-txt></span>' +
        '<button type="button" class="btn" data-rele-tenta style="flex:none;min-height:32px;padding:4px 10px">Tentar de novo</button>';
      f.querySelector('[data-rele-tenta]').addEventListener('click', function () {
        var b = this; b.disabled = true; b.textContent = 'Atualizando…';
        recarregarTela().catch(function () {}).then(function () { if (b.isConnected) { b.disabled = false; b.textContent = 'Tentar de novo'; } });
      });
      document.body.appendChild(f);
    }
    f.querySelector('[data-rele-txt]').textContent = 'Não consegui atualizar a tela: ela pode estar mostrando dados antigos.' +
      (e && e.message ? ' ' + e.message : '');
  }
  function tiraFaixaRele() {
    var f = typeof document !== 'undefined' && document.getElementById && document.getElementById('axrele');
    if (f) f.remove();
  }
  function recarregarTela() {
    return carregar().then(function () { desenhar(true); }, function (e) {
      if (!(e && e.status === 401)) faixaRele(e);
      throw e;
    });
  }

  /* ═══ ALTERACOES DE OUTRA SESSAO (AX-2752) ═════════════════════════════════
   * A fila e as "nao salvas" ficam no navegador por login (`axis_fila_v1:<login>`).
   * Quem entrava com outra conta deixava as da anterior esquecidas ali. Ao
   * entrar, a tela conta o que ha de OUTRAS contas e oferece reenviar com a
   * conta atual (o servidor confere a permissao de novo) ou descartar. Item com
   * mais de 24 h segue a regra da fila: vai para "Alterações não salvas". */
  function chavesDeOutraSessao() {
    var minhas = [filaChave(), naoSalvasChave()], out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || minhas.indexOf(k) >= 0 || (k.indexOf(FILA_PREF) !== 0 && k.indexOf(NAOSALVAS_PREF) !== 0)) continue;
        var l = []; try { l = JSON.parse(localStorage.getItem(k) || '[]'); } catch (_) {}
        if (Array.isArray(l) && l.length) out.push({ chave: k, itens: l, login: k.slice(k.indexOf(':') + 1) });
      }
    } catch (_) {}
    return out;
  }
  function outrasSessoes() {
    if (!APP.eu || APP.visao || typeof document === 'undefined' || document.getElementById('axoutra')) return;
    var cs = chavesDeOutraSessao();
    var n = cs.reduce(function (a, c) { return a + c.itens.length; }, 0);
    if (!n) return;
    var quem = cs.map(function (c) { return c.login === '_' ? 'sem conta' : c.login; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(', ');
    var f = document.createElement('div');
    f.id = 'axoutra';
    f.className = 'toast';
    f.setAttribute('role', 'alert');
    f.style.cssText = 'top:16px;bottom:auto;flex-wrap:wrap;border-color:rgba(var(--wn-rgb),.55)';
    f.innerHTML = ico('alert') + '<span style="flex:1;min-width:220px">' + esc((n === 1 ? 'Há 1 alteração guardada' : 'Há ' + n + ' alterações guardadas') +
      ' de outra sessão (' + quem + ') que não chegaram ao servidor.') + '</span>' +
      '<button type="button" class="btn" data-outra="reenvia" style="flex:none;min-height:32px;padding:4px 10px">Reenviar com a minha conta</button>' +
      '<button type="button" class="btn perigo" data-outra="descarta" style="flex:none;min-height:32px;padding:4px 10px">Descartar</button>';
    f.addEventListener('click', function (e) {
      var b = e.target.closest('[data-outra]');
      if (!b) return;
      var q = b.getAttribute('data-outra');
      if (q === 'descarta' && b.getAttribute('data-confirma') !== '1') {
        b.setAttribute('data-confirma', '1'); b.textContent = 'Confirmar descarte (não há como desfazer)'; return;
      }
      var atuais = chavesDeOutraSessao();
      if (q === 'reenvia') {
        var fila = filaLer();
        atuais.forEach(function (c) {
          c.itens.forEach(function (it) {
            if (it && it.patch && !fila.some(function (x) { return x.uid === it.uid; })) {
              fila.push({ uid: it.uid || (Date.now().toString(36) + Math.random().toString(36).slice(2, 7)), patch: it.patch, raiz: it.raiz || null, raizAntes: it.raizAntes || null, visto: it.visto || null,
                          ok: it.ok || '', em: it.em || new Date().toISOString(), tent: 0, aviso: true });
            }
          });
        });
        filaSalvar(fila);
      }
      atuais.forEach(function (c) { try { localStorage.removeItem(c.chave); } catch (_) {} });
      f.remove();
      if (q === 'reenvia') { filaPinta(); setTimeout(filaProcessa, 0); toast('Reenviando as alterações com a sua conta…'); }
      else toast('Alterações da outra sessão descartadas.');
    });
    document.body.appendChild(f);
  }

  /* SEM BAIXAR A BASE DE NOVO DEPOIS DE GRAVAR (27/12/2026, AX-2747 T-02): a
     gravacao ja leu a base fresca, aplicou a alteracao e recebeu do servidor os
     codigos AX novos (`GRAVACAO.gravar` devolve isso em `r.base`). Reler ali
     eram mais 9,4 MB, e a releitura de 30 s ainda baixava a mesma versao outra
     vez. Agora a tela fica com `r.base` e:
       - se o servidor CORRIGIU algo (revertidas, sem dev, sem projeto, sprint
         ancorada...), a tela mostraria o que nao foi gravado: rele na hora;
       - senao, a base guarda o `atualizado_em` da LEITURA, e a releitura de
         30 s ve a versao gravada como nova e a baixa uma vez, em segundo plano,
         sem o aviso de "mais novo no servidor" (`APP.salvoPorMim`). E ela que
         traz o que o servidor normaliza e a trilha nova do historico.
     Devolve true quando releu. */
  var CORRECAO_DO_SERVIDOR = /_revertid[oa]s?$|^sem_dev$|^sem_projeto$|^devs_removidos$|^nascidas_no_backlog$|^sprints_ancoradas$/;
  function servidorCorrigiu(resp) {
    return Object.keys(resp || {}).some(function (k) {
      if (!CORRECAO_DO_SERVIDOR.test(k)) return false;
      var v = resp[k];
      return Array.isArray(v) ? v.length > 0 : v && typeof v === 'object' ? Object.keys(v).length > 0 : !!v;
    });
  }
  async function adotarBase(r) {
    var resp = (r && r.resp) || {};
    if (!r || !r.base || !Array.isArray(r.base.melhorias) || servidorCorrigiu(resp)) { await carregar(); return true; }
    APP.D = comFila(await hidrata(r.base));
    APP.carregadoEm = Date.now();
    if (resp.atualizado_em) APP.salvoPorMim = resp.atualizado_em;
    return false;
  }

  // ── Gravar (gravacao.js) ──────────────────────────────────────────────
  /* `gravar(patch, opts)`: patch = { id: { campo: valor } } (undefined apaga o
     campo); opts.raiz troca chaves do topo (temas, projetos, ausencias...);
     opts.ok = frase do aviso de sucesso. Le a base fresca, aplica, confere o
     pre-voo, envia por publish (admin) ou dev-publish (dev) e, gravando, rele
     a base e redesenha. Devolve o resultado do GRAVACAO.gravar. */
  var _gravando = Promise.resolve();
  var _naFila = 0;   // gravacoes em curso: a releitura de 30 s espera por elas
  /** De onde a pessoa partiu: a etapa que ela via em cada card que move, e as listas
   *  do topo (`o.base`) sobre as quais montou as novas. Com isso duas pessoas ao mesmo
   *  tempo nao se desfazem (`negadas` e `mesclaTopo`, gravacao.js). */
  function dePartida(patch, o) {
    var visto = {}, antes = null, ids = Object.keys(patch || {}).filter(function (id) { return patch[id] && patch[id].status_planejamento; });
    if (ids.length) ((APP.D || {}).melhorias || []).forEach(function (m) {
      if (m && ids.indexOf(m.id) >= 0) visto[m.id] = String(m.status_planejamento || '');
    });
    if (o.raiz && o.base) { antes = {}; Object.keys(o.raiz).forEach(function (k) { if (o.base[k] !== undefined) antes[k] = o.base[k]; }); }
    return { visto: visto, raizAntes: o.raizAntes || antes || undefined };
  }
  /** Trocar o responsavel e do produto: a regra e do servidor (`trocandoResponsavel`); aqui ela
   *  poupa a ida, em qualquer tela que grave o campo. */
  function trocaRecusada(patch) {
    var SP = raiz.SPRINTPO;
    if (!SP || !SP.trocaDeResponsavel) return false;
    var produto = donoDaSprint(), meus = meusNomes();
    return ((APP.D || {}).melhorias || []).some(function (m) {
      var p = m && patch && patch[m.id];
      return !!p && 'dev' in p && SP.trocaDeResponsavel(m.dev, p.dev, produto, meus.length ? meus : null);
    });
  }
  function gravar(patch, opts) {
    var o = opts || {};
    if (!o.daFila && trocaRecusada(patch)) {
      toast(raiz.SPRINTPO.SO_PRODUTO_TROCA_DEV, 'erro');
      desenhar(true);
      return Promise.resolve({ ok: false, status: 403, codigo: 'responsavel_do_produto', erro: raiz.SPRINTPO.SO_PRODUTO_TROCA_DEV });
    }
    if (!o.daFila) o = Object.assign({}, o, dePartida(patch, o));
    /* A ALTERACAO DE DEMANDA NAO ESPERA A GRAVACAO EM CURSO (24/12/2026, AX-2740:
       "gravar justificativas, alterar sprints, alterar dev ... esta demorado").
       Ela ja ia para a fila (`gravarAgora` -> `enfileira`), mas so DEPOIS da vez
       dela na corrente abaixo — e a corrente inclui o envio da propria fila, que
       baixa e manda a base inteira. Um clique durante um envio ficava parado
       segundos sem nada mudar na tela. Agora entra na fila na hora: a fila
       guarda a ordem (envia uma por vez, na ordem de entrada, e o envio passa
       pela corrente), entao o servidor recebe tudo na mesma sequencia de antes.
       Troca do topo (`o.raiz`) e o reenvio da fila (`daFila`) seguem a corrente. */
    if (!o.raiz && !o.daFila && ['admin', 'analista', 'dev'].indexOf(APP.papel) >= 0 && raiz.GRAVACAO) {
      return Promise.resolve(enfileira(patch, o));
    }
    // Uma gravacao por vez: duas acoes rapidas leriam a mesma base e a segunda
    // desfaria a primeira no servidor. A fila e a mesma ideia do saveViaProxy.
    _naFila++;
    var vez = _gravando.then(function () { return gravarAgora(patch, o); });
    var fim = function () { _naFila = Math.max(0, _naFila - 1); };
    vez.then(fim, fim);
    _gravando = vez.catch(function () {});
    return vez;
  }
  var MSG_SESSAO = 'Sua sessão expirou. Entre de novo e salve outra vez — o que estava na tela não se perdeu.';
  async function gravarAgora(patch, o) {
    if (!raiz.GRAVACAO) throw new Error('gravacao.js nao carregado');
    if (['admin', 'analista', 'dev'].indexOf(APP.papel) < 0) { toast('Seu perfil é só de leitura.', 'erro'); return { ok: false }; }
    var calado = !!o.daFila;
    /* JA HA ALTERACAO NA FILA: a nova entra atras dela. Gravar a nova direto e
       a antiga depois deixaria a antiga por cima da nova no mesmo campo. */
    /* RESPOSTA NA HORA (10/11/2026, "as movimentacoes front p back estao com muito
       delay"): a alteracao de demanda aparece na tela no clique e grava em
       segundo plano pela fila. Gravar direto levava ler 3,4 MB + enviar 3,4 MB
       (5 a 8 s) e, com o servidor no limite, ate 4 tentativas antes de mostrar.
       Troca de chave do topo (`o.raiz`: temas, projetos, ausencias) segue
       direta, salvo se ja houver fila — ai entra atras, para manter a ordem. */
    if (!calado && (filaLer().length || !o.raiz)) return enfileira(patch, o);
    var R = raiz.REDEREPETE;
    var r;
    try {
      r = await raiz.GRAVACAO.gravar({
        papel: APP.papel, patch: patch, raiz: o.raiz, raizAntes: o.raizAntes, visto: o.visto, lote: o.lote, semPrevoo: !!o.semPrevoo,
        credenciais: APP.token ? { token: APP.token } : {},
        ler: function () { return api('dados'); },
        tela: function () { return APP.D ? APP.servidor : null; },   // vai so a alteracao; `ler` fica de reserva (gravacao.js)
        enviar: async function (corpo, replacer) {
          // Tentativas rapidas e caladas; o que nao entrar vai para a fila.
          var res = await postar(corpo, replacer, null, { max: calado ? 2 : 4, calado: true });
          var j = await res.json().catch(function () { return {}; });
          return { status: res.status, corpo: j };
        }
      });
      /* Servidor fora ou no limite (502, 503, 504 e tambem 429, 500...) e a
         leitura que veio vazia (unica falha sem status, sem pre-voo e sem card
         perdido) passam: viram queda, e a alteracao fica na fila (AX-2744). */
      if (r && !r.ok && (filaPassageira(r.status) || (!r.status && !r.falta && !r.ids))) r.queda = true;
    } catch (e) {
      /* A leitura da base (`api('dados')`) estoura com o status HTTP: 429, 500,
         502 "Falha ao ler dados". Isso NAO e falta de conexao — e servidor
         ocupado — mas tambem passa, entao conta como queda. */
      r = e.status === 401 ? { ok: false, status: 401, erro: MSG_SESSAO }
        : { ok: false, status: e.status || 0, codigo: e.codigo || '',
            queda: !R || R.ehQueda(e) || filaPassageira(e.status),
            erro: e.status === 403 ? 'O servidor recusou a leitura da base (403): entre de novo; se continuar, fale com quem administra o AXIS.'
              : e.status ? 'O servidor não conseguiu ler a base agora (' + e.status + ').' : 'Sem conexão com o servidor: ' + (e.message || e) };
    }
    if (!r.ok && r.queda && !calado) return enfileira(patch, o);
    if (calado) return r;
    if (r.ok) {
      try { await adotarBase(r); } catch (_) { APP.D = r.base; }
      desenhar(true);
      if (o.ok !== false) toast(o.ok || 'Salvo.');
      var rs = r.resp || {};
      if ((rs.sem_dev || []).length) toast('Sem desenvolvedor, voltou para Backlog: ' + rs.sem_dev.join(', '), 'erro');
      if ((rs.comite_revertidas || []).length) toast('Validado em Comitê é de PM/PO ou liderança — revertido em: ' + rs.comite_revertidas.join(', '), 'erro');
    } else {
      if (r.status === 401) r.erro = MSG_SESSAO;
      var msg = r.erro || 'Não foi possível salvar.';
      if (r.itens && r.itens.length > 1 && r.codigo !== 'ja_tem_dono') msg += ' (e mais ' + (r.itens.length - 1) + ': ' + r.itens.slice(1).map(function (x) { return x.codigo; }).join(', ') + ')';
      toast(msg, 'erro');
      // Outra pessoa pegou antes (PRD RF-14): a tela rele, para a fila mostrar o dono certo.
      if (r.codigo === 'ja_tem_dono') carregar().then(function () { desenhar(true); }).catch(function () {});
    }
    return r;
  }

  /** Guarda a alteracao na fila e ja a mostra na tela, como se tivesse gravado. */
  function enfileira(patch, o) {
    filaEntra(patch, o.raiz, typeof o.ok === 'string' ? o.ok : '', o.ok === false, o);
    try {
      if (APP.D && raiz.GRAVACAO && raiz.GRAVACAO.aplicar) APP.D = marcaSalvando(raiz.GRAVACAO.aplicar(APP.D, patch, o.raiz, o.raizAntes));
    } catch (_) {}
    desenhar(true);
    // O "Salvo." sai quando o servidor aceita (`filaConfirmou`, AX-2748 T-04).
    if (o.ok !== false) toast(o.ok || 'Salvando…');
    return { ok: true, enfileirado: true, base: APP.D, resp: {} };
  }

  // ── Leituras sobre a base (todas pelos modulos de regra) ──────────────
  function hoje() { return hojeISO(); }
  function visiveis() {
    return ((APP.D || {}).melhorias || []).filter(function (m) { return m && !m.oculto && !m.mesclado_em; });
  }
  /* A ETAPA FICA NA MEMORIA POR DEMANDA E POR DIA (27/12/2026, AX-2748 T-04):
     cada desenho perguntava a etapa das ~2.700 demandas varias vezes (o sino,
     os filtros, as colunas), e a efetiva passa pelas contas de prazo. A
     resposta so depende dos campos da demanda e do dia — e toda alteracao
     (patch, fila, releitura) troca o OBJETO da demanda, nunca o edita no
     lugar. Entao a memoria e por objeto (WeakMap: some junto com ele) e cai na
     virada do dia. Sem ETAPA carregado, nada e guardado. */
  var _etapaMemo = typeof WeakMap === 'function' ? new WeakMap() : null;
  function memoEtapa(m, chave, f) {
    if (!_etapaMemo || !m || typeof m !== 'object') return f();
    var dia = hoje();
    var e = _etapaMemo.get(m);
    if (!e || e.dia !== dia) { e = { dia: dia }; _etapaMemo.set(m, e); }
    if (!(chave in e)) e[chave] = f();
    return e[chave];
  }
  function etapaDe(m) {
    if (!raiz.ETAPA) return String(m.status_planejamento || 'backlog');
    return memoEtapa(m, 'efetiva', function () { return raiz.ETAPA.efetiva(m, hoje()); });
  }
  /** A etapa sem a leitura de atraso: em que coluna o card mora. */
  function colunaDe(m) {
    if (!raiz.ETAPA) return String(m.status_planejamento || 'backlog');
    return memoEtapa(m, 'gravada', function () { return raiz.ETAPA.gravada(m, hoje()); });
  }
  function pausada(m) { return raiz.ETAPA ? raiz.ETAPA.pausada(m) : !!m.pausado_em; }
  function prazoDe(m) { return raiz.PRAZO ? raiz.PRAZO.prazoEfetivo(m, hoje()) : (m.entrega || ''); }
  function atrasoDe(m) { return raiz.PRAZO ? raiz.PRAZO.diasDeAtraso(m, colunaDe(m), hoje()) : null; }
  function pontosDe(m) { return raiz.SPRINTPO ? raiz.SPRINTPO.pontosDe(m) : (Number(m.poker_pontos) || 0); }
  function devsDe(m) {
    if (raiz.DEVNOME) return raiz.DEVNOME.daDemanda(m);
    return String(m.dev || '').split(/[\/,;]/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function tema(id) {
    var t = ((APP.D || {}).temas || []).find(function (x) { return x.id === id; });
    return t ? t.nome : '';
  }
  /** "AXCred - Operações" vira "AXCred › Operações", como no prototipo. */
  function caminho(id) { return tema(id).split(/\s+-\s+/).join(' › '); }
  function projeto(id) {
    return ((APP.D || {}).projetos || []).find(function (p) { return p.id === id; }) || null;
  }
  function sprintAtual() {
    return raiz.SPRINTPO ? raiz.SPRINTPO.sprintCorrente(hoje(), (APP.D || {}).feriados || []) : '';
  }
  function porCodigo(cod) {
    var n = String(cod || '').toUpperCase().replace(/-/g, '');
    return visiveis().find(function (m) { return String(m.codigo || '').toUpperCase().replace(/-/g, '') === n; }) || null;
  }
  /** Os nomes pelos quais o dev logado aparece nas demandas. */
  function meusNomes() {
    var e = APP.eu || {};
    var dec = String(e.nome_demandas || '').split(/[\/,;]/).map(function (x) { return x.trim(); }).filter(Boolean);
    return dec.length ? dec : (e.nome ? [e.nome] : []);
  }
  function minha(m) {
    var nomes = meusNomes();
    if (!nomes.length) return false;
    return nomes.some(function (n) { return raiz.DEVNOME ? raiz.DEVNOME.eDe(m, n) : devsDe(m).indexOf(n) >= 0; });
  }
  /* O DONO DA SPRINT (`SPRINTPO.ehDonoDaSprint`): por CONTA, e nao pelo papel
     admin, que e de varias pessoas. So ele marca a sprint, inicia e fecha; quem
     nao e abre demanda nova no Backlog. Sem `eu` com login e a senha
     administrativa, que o Worker trata como dono. */
  function donoDaSprint() {
    if (APP.papel !== 'admin') return false;
    var e = APP.eu && APP.eu.login ? APP.eu : null;
    return raiz.SPRINTPO && raiz.SPRINTPO.ehDonoDaSprint ? raiz.SPRINTPO.ehDonoDaSprint(e) : true;
  }
  function pode(acao) {
    var p = APP.papel;
    var M = {
      editar: ['admin', 'analista'], validar: ['admin'], configurar: ['admin'], gerencial: ['admin', 'consulta'],
      fechar: ['admin'], trabalho: ['admin', 'analista', 'dev'], acompanhar: ['admin'],
      // Analista de requisitos (worker: NIVEL 3): conduz o Poker, edita, nega e anexa.
      facilitar: ['admin', 'analista'], negar: ['admin', 'analista'], gravar: ['admin', 'analista', 'dev']
    };
    return (M[acao] || []).indexOf(p) >= 0;
  }

  // ── Pedacos de interface reaproveitados pelas telas ───────────────────
  function ico(nome, extra) { return '<i class="axi axi-' + nome + '"' + (extra ? ' ' + extra : '') + '></i>'; }
  function chip(txt, cor, titulo) {
    return '<span class="chip c-' + (cor || 'bk') + '"' + (titulo ? ' title="' + esc(titulo) + '"' : '') + '>' + txt + '</span>';
  }
  /** O CHIP DA PAUSA, um so para as telas. Com terceiro (pausa.js), diz quem
   *  segura — "Aguardando Fornecedor X" — e fica VERMELHO quando o retorno
   *  prometido passou: e a hora de cobrar o fornecedor, nao atraso do dev.
   *  `rot` troca o "Pausada" da pausa interna (o Quadro escreve em minusculo,
   *  com os dias); vazio quando a demanda nao esta pausada. */
  function chipPausa(m, rot) {
    if (!pausada(m)) return '';
    var P = raiz.PAUSA, t = P && P.terceiro ? P.terceiro(m) : null;
    var motivo = m.pausa_motivo || '';
    if (!t) return chip(ico('pause') + ' ' + (rot || 'Pausada'), 'mg', motivo);
    var venceu = P.retornoVencido(m, hoje());
    return chip(ico('pause') + ' Aguardando ' + esc(t.nome) + (venceu ? ' · retorno venceu' : ''), venceu ? 'dg' : 'mg',
      P.rotuloTerceiro(m, hoje()) + (t.contato ? ' · contato: ' + t.contato : '') + (motivo ? '\n' + motivo : ''));
  }
  function chipEtapa(m) {
    var e = ETAPA_POR_ID[etapaDe(m)] || ETAPA_POR_ID[colunaDe(m)] || { rotulo: m.status_planejamento || '—', cor: 'bk' };
    var h = chip(esc(e.rotulo), e.cor);
    if (pausada(m)) h += ' ' + chipPausa(m);
    return h;
  }
  function chipTipo(m) {
    var t = TIPOS[m.tipo];
    return t ? chip(ico(t.ico) + ' ' + t.rotulo, 'bk') : '';
  }
  /* IMPACTO E URGENCIA seguem a demanda pela esteira (`REQUISITOS.chips` no
     card do admin e do gantt), aqui no desenho dos chips do app: baixo verde,
     medio amarelo, alto vermelho. Vazio quando a demanda nao tem nenhum. */
  var COR_REQ = ['ok', 'wn', 'dg'];
  function chipsReq(m) {
    var R = raiz.REQUISITOS;
    if (!R || !m) return '';
    var out = '';
    [['Impacto', R.IMPACTOS, R.impacto(m.impacto)], ['Urgência', R.URGENCIAS, R.urgencia(m.urgencia)]].forEach(function (c) {
      for (var i = 0; i < c[1].length; i++) {
        if (c[1][i].v === c[2]) { out += chip(c[0] + ' ' + esc(c[1][i].r), COR_REQ[i], c[0] + ': ' + c[1][i].r); return; }
      }
    });
    return out;
  }
  /* O CASO DE USO de "Em aprovacao de requisitos", no card da etapa (o selo
     do Kanban do admin). Na etapa e ainda sem o carimbo do Worker: a enviar. */
  var CASO_USO_CURTO = { a_enviar: 'Caso de uso a enviar', enviado: 'Aguardando aprovação',
                         aprovado: 'Requisitos aprovados', ajustes: 'Usuário pediu ajustes' };
  var CASO_USO_COR = { a_enviar: 'wn', enviado: 'in', aprovado: 'ok', ajustes: 'dg' };
  function chipCasoUso(m) {
    var R = raiz.REQUISITOS;
    if (!R || !m || String(m.status_planejamento || '') !== R.ETAPA) return '';
    var st = R.estado(m) || 'a_enviar';
    return chip(ico('file') + ' ' + esc(CASO_USO_CURTO[st]), CASO_USO_COR[st], 'Caso de uso: ' + R.ESTADOS[st]);
  }
  /** Avatar com cor estavel por nome (a do acento para quem esta logado). */
  function av(nome, tam) {
    if (!nome) return '<span class="av" style="background:var(--sf4);color:var(--tx3)' + (tam ? ';width:' + tam + 'px;height:' + tam + 'px;border-radius:' + (tam / 2) + 'px' : '') + '">—</span>';
    var CORES = ['#8CB4FF', '#C4B5FD', '#4ADE80', '#F5D58A', '#99F6E4', '#FFB891', '#FF9A9A', '#C7D8FF'];
    var h = 0; for (var i = 0; i < nome.length; i++) h = (h * 31 + nome.charCodeAt(i)) >>> 0;
    var eu = meusNomes().indexOf(nome) >= 0;
    var bg = eu ? 'var(--ac)' : CORES[h % CORES.length];
    return '<span class="av" title="' + esc(nome) + '" style="background:' + bg + (eu ? ';color:var(--on-ac)' : '') +
      (tam ? ';width:' + tam + 'px;height:' + tam + 'px;border-radius:' + (tam / 2) + 'px' : '') + '">' + esc(iniciais(nome)) + '</span>';
  }
  function cod(m) { return '<span class="code">' + esc(m.codigo || (m._salvando ? 'salvando…' : '—')) + '</span>'; }
  function hrefItem(m) { return '#item/' + encodeURIComponent(m.codigo || m.id); }
  /** Prazo em texto curto, com a cor que o prototipo usa (vermelho = atrasado ou hoje). */
  function prazoTxt(m) {
    if (pausada(m)) return { txt: 'prazo suspenso', cor: 'var(--tx3)' };
    var col = colunaDe(m);
    // Ja entregue pelo dev: o que importa e QUANDO entregou, e nao um atraso
    // congelado. "Atrasada" so vale quando a etapa efetiva diz atrasado — a
    // mesma leitura do banner do admin e do chip de etapa.
    if (col === 'validacao_area' || col === 'validacao' || col === 'release' || col === 'concluido') {
      var fim = raiz.PRAZO && raiz.PRAZO.fimDoDev ? raiz.PRAZO.fimDoDev(m) : '';
      return fim ? { txt: (col === 'concluido' ? 'concluído ' : 'entregue ') + dm(fim), cor: 'var(--tx2)' } : { txt: '—', cor: 'var(--tx4)' };
    }
    var pz = prazoDe(m);
    if (!pz) return { txt: '—', cor: 'var(--tx4)' };
    var a = atrasoDe(m);
    if (etapaDe(m) === 'atrasado') return { txt: a > 0 ? 'atrasada ' + a + 'd' : 'atrasada', cor: 'var(--dg-t)' };
    var d = dias(hoje(), pz);
    if (d === 0) return { txt: 'vence hoje', cor: 'var(--dg-t)' };
    if (d === 1) return { txt: 'amanhã', cor: 'var(--wn-t)' };
    return { txt: dm(pz), cor: 'var(--tx2)' };
  }
  /** Link para uma aba do admin (mes, gerencial, relatorios), com o icone de
      "sai do app". So o que ainda nao foi portado (Fechamento, Paineis e
      Relatorios) o usa. */
  function linkAdmin(aba, rotulo, cls) {
    return '<a class="' + (cls || 'btn') + '" href="admin.html" data-admin-aba="' + esc(aba) + '" title="Abre no editor (admin)">' +
      esc(rotulo) + ' ' + ico('external', 'style="font-size:12px;opacity:.7"') + '</a>';
  }
  function vazio(icone, titulo, texto, acao) {
    return '<div class="est">' + ico(icone || 'info') + '<b>' + esc(titulo) + '</b>' + (texto ? '<span>' + esc(texto) + '</span>' : '') + (acao || '') + '</div>';
  }
  function kpi(rot, valor, nota, cls, href) {
    // Estados com prefixo k-: `.in` sozinho e a classe do campo de formulario.
    var est = String(cls || '').split(/\s+/).filter(Boolean).map(function (c) { return 'k-' + c.replace(/^k-/, ''); }).join(' ');
    return '<' + (href ? 'a href="' + href + '"' : 'div') + ' class="k' + (est ? ' ' + est : '') + (href ? ' click' : '') + '" style="text-decoration:none;color:inherit">' +
      '<span class="kl">' + rot + '</span><span class="kv">' + valor + '</span>' +
      (nota ? '<span style="font-size:12.5px;color:var(--tx3)">' + nota + '</span>' : '') + '</' + (href ? 'a' : 'div') + '>';
  }
  /* O ERRO NAO SOME SOZINHO (24/12/2026, AX-2744): o aviso de 3,6 s servia
     igual para "Salvo." e para "nao foi salvo" — o erro sumia antes de ser
     lido e o leitor de tela nao o anunciava. Agora o sucesso continua
     passageiro (role=status), e o erro fica no topo, com role=alert, ate a
     pessoa fechar; um erro novo toma o lugar do anterior (um so na tela). */
  function toast(msg, tipo) {
    if (tipo === 'erro') { toastErro(msg); return; }
    var t = document.createElement('div');
    t.className = 'toast';
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    t.innerHTML = ico('check') + '<span>' + esc(msg) + '</span>';
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3600);
  }
  function toastErro(msg) {
    var velho = document.getElementById('axerro');
    if (velho) velho.remove();
    var t = document.createElement('div');
    t.className = 'toast';
    t.id = 'axerro';
    t.setAttribute('role', 'alert');
    t.style.cssText = 'top:16px;bottom:auto;border-color:rgba(var(--dg-rgb),.5)';
    t.innerHTML = ico('alert') + '<span style="flex:1">' + esc(msg) + '</span>' +
      '<button type="button" class="btn" data-erro-fechar style="flex:none;min-height:32px;padding:4px 10px">Fechar</button>';
    t.querySelector('[data-erro-fechar]').addEventListener('click', function () { t.remove(); });
    document.body.appendChild(t);
  }

  // ── Gaveta (bottom sheet) e filtros recolhidos ────────────────────────
  /* As duas usam o mesmo desenho (.gv-cab com a alca, .gv-pe) e o mesmo
     teclado e gesto, ligados uma vez so em `ligar` por delegacao: a gaveta
     dos filtros mora DENTRO da vista e e redesenhada com ela. */
  var FOCAVEIS = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  var _gavetas = [];
  function gaveta(o) {
    o = o || {};
    var anterior = document.activeElement;
    var fundo = document.createElement('div');
    fundo.className = 'gv-fundo';
    fundo.innerHTML = '<div class="gv" role="dialog" aria-modal="true" aria-label="' + esc(o.titulo || 'Gaveta') + '" tabindex="-1">' +
      '<div class="gv-cab" data-gv-alca><span class="gv-alca" aria-hidden="true"></span><b class="gv-t">' + esc(o.titulo || '') + '</b>' +
      '<button type="button" class="gv-x" data-gv-fechar aria-label="Fechar">' + ico('x') + '</button></div>' +
      '<div class="gv-corpo"></div>' + (o.pe ? '<div class="gv-pe">' + o.pe + '</div>' : '') + '</div>';
    var painel = fundo.firstChild;
    var corpo = painel.querySelector('.gv-corpo');
    if (typeof o.html === 'string') corpo.innerHTML = o.html; else if (o.html) corpo.appendChild(o.html);
    var g = {
      el: painel, corpo: corpo,
      fechar: function () {
        var i = _gavetas.indexOf(g);
        if (i < 0) return;
        _gavetas.splice(i, 1);
        fundo.remove();
        if (!_gavetas.length) document.documentElement.classList.remove('gv-trava');
        if (anterior && anterior.isConnected && anterior.focus) anterior.focus();
        if (o.aoFechar) o.aoFechar();
      }
    };
    fundo.addEventListener('click', function (e) {
      if (e.target === fundo || e.target.closest('[data-gv-fechar]')) g.fechar();
    });
    painel.__fechar = g.fechar;
    _gavetas.push(g);
    document.body.appendChild(fundo);
    document.documentElement.classList.add('gv-trava');
    var prim = corpo.querySelector(FOCAVEIS);
    (prim || painel).focus();
    return g;
  }
  function fecharGavetas() { _gavetas.slice().forEach(function (g) { g.fechar(); }); }

  /* FILTROS RECOLHIDOS. O aberto mora aqui, pelo id, porque as telas
     redesenham a vista inteira a cada escolha: o HTML novo ja nasce aberto. */
  var _flAberto = '';
  var _flRota = '';
  var ICO_FILTRO = '<svg class="fl-ico" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 5h16l-6 8v5l-4 2v-7z"/></svg>';
  function filtros(html, nAtivos, o) {
    o = o || {};
    var id = String(o.id || (APP.rota.tela + (APP.rota.aba ? '-' + APP.rota.aba : '')) || 'filtros').replace(/[^\w-]/g, '');
    var ab = _flAberto === id;
    var n = Number(nAtivos) || 0;
    var tit = o.titulo || 'Filtros';
    return '<div class="fl' + (ab ? ' aberto' : '') + '" data-fl="' + id + '">' +
      '<button type="button" class="btn fl-btn' + (n ? ' on' : '') + '" data-fl-abrir aria-expanded="' + ab + '" aria-controls="fl-gv-' + id + '">' +
      ICO_FILTRO + '<span>' + esc(tit) + '</span><span class="fl-n"' + (n ? '' : ' hidden') + '>' + n + '</span></button>' +
      '<div class="fl-fundo" data-fl-fechar></div>' +
      '<div class="fl-gv" id="fl-gv-' + id + '" aria-label="' + esc(tit) + '"' + (ab ? ' role="dialog" aria-modal="true"' : '') + '>' +
      '<div class="gv-cab" data-gv-alca><span class="gv-alca" aria-hidden="true"></span><b class="gv-t">' + esc(tit) + '</b>' +
      '<button type="button" class="gv-x" data-fl-fechar aria-label="Fechar">' + ico('x') + '</button></div>' +
      '<div class="fl-corpo">' + html + '</div>' +
      '<div class="gv-pe"><button type="button" class="btnp" data-fl-fechar>Ver resultado</button></div></div></div>';
  }
  /** Atualiza o "(n)" do botao, para a tela que so repinta parte da vista. */
  function filtrosN(id, n) {
    var b = document.querySelector('.fl[data-fl="' + id + '"] .fl-btn');
    if (!b) return;
    n = Number(n) || 0;
    var s = b.querySelector('.fl-n');
    s.textContent = n; s.hidden = !n;
    b.classList.toggle('on', !!n);
  }
  function abrirFiltros(fl) {
    _flAberto = fl.getAttribute('data-fl');
    fl.classList.add('aberto');
    var gv = fl.querySelector('.fl-gv');
    gv.setAttribute('role', 'dialog'); gv.setAttribute('aria-modal', 'true');
    fl.querySelector('.fl-btn').setAttribute('aria-expanded', 'true');
    document.documentElement.classList.add('fl-trava');
    var prim = fl.querySelector('.fl-corpo').querySelector(FOCAVEIS);
    if (prim) prim.focus();
  }
  function fecharFiltros() {
    var fl = _flAberto && document.querySelector('.fl[data-fl="' + _flAberto + '"]');
    _flAberto = '';
    document.documentElement.classList.remove('fl-trava');
    if (!fl) return;
    fl.classList.remove('aberto');
    var gv = fl.querySelector('.fl-gv');
    gv.removeAttribute('role'); gv.removeAttribute('aria-modal');
    var b = fl.querySelector('.fl-btn');
    b.setAttribute('aria-expanded', 'false');
    b.focus();
  }
  /** A gaveta de cima: a generica mais recente, ou a dos filtros aberta. */
  function gavetaDoTopo() {
    if (_gavetas.length) { var g = _gavetas[_gavetas.length - 1]; return { painel: g.el, fechar: g.fechar }; }
    var fl = _flAberto && document.querySelector('.fl.aberto[data-fl="' + _flAberto + '"]');
    if (fl && getComputedStyle(fl.querySelector('.fl-gv')).position === 'fixed') return { painel: fl.querySelector('.fl-gv'), fechar: fecharFiltros };
    return null;
  }
  /* Arrastar a alca para baixo fecha; pouco arraste volta ao lugar. */
  function ligarGestoGaveta() {
    var arr = null;
    document.addEventListener('pointerdown', function (e) {
      var cab = e.target.closest && e.target.closest('[data-gv-alca]');
      if (!cab || e.target.closest('button')) return;
      var painel = cab.closest('.gv, .fl-gv');
      var topo = gavetaDoTopo();
      if (!painel || !topo || topo.painel !== painel) return;
      arr = { painel: painel, y0: e.clientY, dy: 0, t0: Date.now(), fechar: topo.fechar };
      painel.style.transition = 'none';
      try { cab.setPointerCapture(e.pointerId); } catch (_) {}
    });
    document.addEventListener('pointermove', function (e) {
      if (!arr) return;
      arr.dy = Math.max(0, e.clientY - arr.y0);
      arr.painel.style.transform = 'translateY(' + arr.dy + 'px)';
    });
    var solta = function () {
      if (!arr) return;
      var a = arr; arr = null;
      a.painel.style.transition = '';
      var rapido = a.dy > 30 && a.dy / Math.max(1, Date.now() - a.t0) > 0.6;
      if (a.dy > Math.min(120, a.painel.offsetHeight / 3) || rapido) { a.painel.style.transform = ''; a.fechar(); }
      else a.painel.style.transform = '';
    };
    document.addEventListener('pointerup', solta);
    document.addEventListener('pointercancel', solta);
  }
  /* Esc fecha e Tab nao sai da gaveta. Em captura, antes dos ouvintes das
     telas: a lista de sprints (`.fsp`) aberta dentro da gaveta fecha primeiro. */
  function tecladoGaveta(e) {
    if (_sessaoCaiu) return;   // a gaveta esta escondida atras da tela de entrar
    var topo = gavetaDoTopo();
    if (!topo) return;
    if (e.key === 'Escape') {
      if (topo.painel.querySelector('.fsp.aberto')) return;
      e.preventDefault(); e.stopPropagation();
      topo.fechar();
      return;
    }
    if (e.key !== 'Tab') return;
    var fs = Array.prototype.filter.call(topo.painel.querySelectorAll(FOCAVEIS), function (x) { return x.offsetParent !== null || x === document.activeElement; });
    if (!fs.length) { e.preventDefault(); return; }
    var prim = fs[0], ult = fs[fs.length - 1], at = document.activeElement;
    if (!topo.painel.contains(at)) { e.preventDefault(); prim.focus(); }
    else if (e.shiftKey && at === prim) { e.preventDefault(); ult.focus(); }
    else if (!e.shiftKey && at === ult) { e.preventDefault(); prim.focus(); }
  }

  /** Marca a primeira tag de um pedaco de HTML como celula da tabela-cartao
      (`data-label` e `data-tc`), sem embrulhar. */
  function celula(html, rotulo, tc) {
    return String(html).replace(/^(\s*<[a-zA-Z][\w-]*)/, '$1 data-label="' + esc(rotulo || '') + '"' + (tc ? ' data-tc="' + esc(tc) + '"' : ''));
  }

  // ── Registro de telas e rotas ─────────────────────────────────────────
  /* tela({ id, rotulo, ico, grupo, papeis, abas: [{id, rotulo}], menu: false,
            render(el, ctx) })  — `render` recebe o <div> da vista e um contexto
     com a aba e o parametro da rota (#item/AX-123 -> param 'AX-123'). */
  function tela(def) {
    APP.telas[def.id] = def;
    if (APP.ordem.indexOf(def.id) < 0) APP.ordem.push(def.id);
    if (APP.D && APP.rota.tela === def.id) desenhar();
  }

  function lerRota() {
    var h = decodeURIComponent(String(location.hash || '').replace(/^#\/?/, ''));
    var p = h.split('/');
    return { tela: p[0] || 'inicio', aba: '', param: p.slice(1).join('/') };
  }

  function ir(rota) { location.hash = rota; }

  // ── O menu (DOC-17 §17.1), filtrado pelo perfil (DOC-04) ──────────────
  var A = ['admin'], AD = ['admin', 'analista', 'dev'], ADC = ['admin', 'analista', 'dev', 'consulta'], AC = ['admin', 'consulta'];
  var MENU = [
    { grupo: 'Trabalho', itens: [
      { id: 'inicio',   rotulo: 'Início',         ico: 'home',     papeis: ADC },
      // O painel do dev (dev.html) virou esta aba do Inicio; o item no menu e a porta dela.
      // `curto`: o rotulo na barra inferior do celular, onde "Meu trabalho" nao cabe.
      { id: 'meu',      rotulo: 'Meu trabalho',   ico: 'user',     papeis: AD, rota: 'inicio/meu', curto: 'Minhas' },
      // `qa`: o QA isolado (Consulta + marca QA) ve o Quadro, que para ele e so a esteira de QA.
      { id: 'quadro',   rotulo: 'Quadro',         ico: 'board',    papeis: AD, qa: true },
      { id: 'backlog',  rotulo: 'Backlog',        ico: 'menu',     papeis: AD, badge: 'backlog' },
      { id: 'sprints',  rotulo: 'Sprints',        ico: 'refresh',  papeis: AD },
      { id: 'projetos', rotulo: 'Projetos',       ico: 'package',  papeis: ADC },
      { id: 'poker',    rotulo: 'Planning Poker', ico: 'cards',    papeis: AD }
    ] },
    { grupo: 'Acompanhamento', itens: [
      { id: 'acompanhamentos', rotulo: 'Acompanhamentos', ico: 'flag', papeis: A },
      { id: 'publico',  rotulo: 'Painel público',  ico: 'globe',   papeis: ADC, href: 'index.html' }
    ] },
    { grupo: 'Análises', itens: [
      { id: 'paineis',    rotulo: 'Painéis',           ico: 'chart',   papeis: AC },
      { id: 'relatorios', rotulo: 'Relatórios',        ico: 'receipt', papeis: AC },
      { id: 'fechamento', rotulo: 'Fechamento do mês', ico: 'clock',   papeis: A }
    ] }
  ];
  var RODAPE = [{ id: 'configuracoes', rotulo: 'Configurações', ico: 'key', papeis: A }];
  // Telas que existem mas nao estao no menu: chega-se a elas por link.
  var FORA_DO_MENU = { item: 'quadro', projeto: 'projetos', conta: '', planejamento: 'sprints', importar: 'backlog', api: '' };

  function itemVisivel(it) { return it.papeis.indexOf(APP.papel) >= 0 || (!!it.qa && souQa()); }

  /* A BARRA INFERIOR DO CELULAR, por perfil. Fixos: Inicio, Meu trabalho e
     Quadro, os que o perfil ve; quem ve menos de tres (a consulta) completa
     com os proximos do MENU, sem link que sai do app. Buscar e Mais sao da
     propria barra. O que nao foi para a barra vai para a gaveta do "Mais",
     nos grupos do MENU, e o RODAPE (Configuracoes) no fim. */
  var BARRA_FIXOS = ['inicio', 'meu', 'quadro'];
  var BARRA_MAX = 3;
  function barraInferior(papel) {
    var ve = function (it) { return it.papeis.indexOf(papel) >= 0 || (!!it.qa && papel === APP.papel && souQa()); };
    var todos = [];
    MENU.forEach(function (g) { g.itens.forEach(function (it) { todos.push(it); }); });
    var barra = [];
    BARRA_FIXOS.forEach(function (id) {
      var it = todos.filter(function (x) { return x.id === id; })[0];
      if (it && ve(it)) barra.push(it);
    });
    todos.forEach(function (it) {
      if (barra.length < BARRA_MAX && ve(it) && !it.href && barra.indexOf(it) < 0) barra.push(it);
    });
    var mais = MENU.map(function (g) {
      return { grupo: g.grupo, itens: g.itens.filter(function (it) { return ve(it) && barra.indexOf(it) < 0; }) };
    }).filter(function (g) { return g.itens.length; });
    return { barra: barra, mais: mais, rodape: RODAPE.filter(ve) };
  }

  function contagemBadge(qual) {
    if (qual === 'backlog' && APP.papel === 'admin') {
      return visiveis().filter(function (m) { return colunaDe(m) === 'validacao'; }).length;
    }
    return 0;
  }

  function htmlMenu(ativo) {
    var e = APP.eu || {};
    var nome = e.nome || e.login || 'Minha conta';
    var rotPapel = { admin: 'PM/PO · Admin', analista: 'Analista de requisitos', dev: 'Dev', consulta: 'Consulta' }[APP.papel] || '';
    var item = function (it) {
      var href = it.href || ('#' + (it.rota || it.id));
      var b = it.badge ? contagemBadge(it.badge) : 0;
      return '<a href="' + href + '" class="sb-it' + (it.id === ativo ? ' on' : '') + '"' + (it.id === ativo ? ' aria-current="page"' : '') + '>' +
        ico(it.ico) + '<span class="sb-t">' + esc(it.rotulo) + '</span>' +
        (b ? '<span class="sb-badge" title="aguardando validação">' + b + '</span>' : '') +
        (it.href ? ico('external', 'style="font-size:12px;color:var(--tx4)"') : '') + '</a>';
    };
    var h = '<a href="#inicio" class="sb-logo"><span class="sb-mark"><img src="axis/marca/axis-leao-branco.png" alt="" style="width:25px;height:auto;display:block"></span>' +
      '<span class="sb-word">AX<i>IS</i></span></a>';
    MENU.forEach(function (g) {
      var its = g.itens.filter(itemVisivel);
      if (!its.length) return;
      h += '<div class="sb-grp"><span class="sb-lab">' + esc(g.grupo.toUpperCase()) + '</span>' + its.map(item).join('') + '</div>';
    });
    var rod = RODAPE.filter(itemVisivel);
    h += '<div class="sb-grp" style="margin-top:auto">' + rod.map(item).join('') + '</div>';
    h += '<a href="#conta" class="sb-user">' + av(nome, 34) +
      '<span style="display:flex;flex-direction:column;min-width:0"><span style="font-size:13px;font-weight:700" class="ell">' + esc(nome) + '</span>' +
      '<span style="font-size:11.5px;color:var(--tx3)">' + esc(rotPapel) + '</span></span>' +
      '<button type="button" class="sb-sair" data-acao="sair" title="Sair" aria-label="Sair">' + ico('logout') + '</button></a>';
    return h;
  }

  /* A barra inferior do celular (`.bn`): so aparece pela container query do
     axis-app.css; no computador fica escondida e a lateral segue igual. */
  function htmlBarra(ativo) {
    var B = barraInferior(APP.papel);
    var noMais = B.mais.some(function (g) { return g.itens.some(function (it) { return it.id === ativo; }); }) ||
      B.rodape.some(function (it) { return it.id === ativo; });
    var badge = B.mais.reduce(function (t, g) { return t + g.itens.reduce(function (s, it) { return s + (it.badge ? contagemBadge(it.badge) : 0); }, 0); }, 0);
    var h = '<nav class="bn" aria-label="Navegação">' + B.barra.map(function (it) {
      var on = it.id === ativo;
      return '<a href="#' + (it.rota || it.id) + '" class="bn-it' + (on ? ' on' : '') + '"' + (on ? ' aria-current="page"' : '') +
        (it.curto ? ' aria-label="' + esc(it.rotulo) + '" title="' + esc(it.rotulo) + '"' : '') + '>' +
        ico(it.ico) + '<span class="bn-t">' + esc(it.curto || it.rotulo) + '</span></a>';
    }).join('');
    h += '<button type="button" class="bn-it" data-acao="busca">' + ico('search') + '<span class="bn-t">Buscar</span></button>';
    h += '<button type="button" class="bn-it' + (noMais ? ' on' : '') + '" data-acao="mais" aria-haspopup="dialog">' + ico('menu') +
      '<span class="bn-t">Mais</span>' + (badge ? '<span class="bn-badge" title="aguardando validação">' + badge + '</span>' : '') + '</button>';
    return h + '</nav>';
  }

  /** A gaveta do "Mais": o resto do MENU do perfil, a conta e o Sair. */
  function abrirMais() {
    var B = barraInferior(APP.papel);
    var e = APP.eu || {};
    var nome = e.nome || e.login || 'Minha conta';
    var rotPapel = { admin: 'PM/PO · Admin', analista: 'Analista de requisitos', dev: 'Dev', consulta: 'Consulta' }[APP.papel] || '';
    var r = lerRota();
    var ativo = FORA_DO_MENU[r.tela] != null ? FORA_DO_MENU[r.tela] : r.tela;
    var item = function (it) {
      var b = it.badge ? contagemBadge(it.badge) : 0;
      return '<a href="' + (it.href || ('#' + (it.rota || it.id))) + '" class="gv-it' + (it.id === ativo ? ' on' : '') + '"' + (it.id === ativo ? ' aria-current="page"' : '') + '>' +
        ico(it.ico) + '<span class="sb-t">' + esc(it.rotulo) + '</span>' +
        (b ? '<span class="sb-badge" title="aguardando validação">' + b + '</span>' : '') +
        (it.href ? ico('external', 'style="color:var(--tx4)"') : '') + '</a>';
    };
    var h = '<a href="#conta" class="gv-eu">' + av(nome, 40) + '<span style="display:flex;flex-direction:column;min-width:0">' +
      '<b class="ell" style="font-size:14px">' + esc(nome) + '</b><span style="font-size:12.5px;color:var(--tx3)">' + esc(rotPapel) + '</span></span></a>';
    B.mais.forEach(function (g) {
      h += '<div class="gv-grp"><span class="sb-lab">' + esc(g.grupo.toUpperCase()) + '</span>' + g.itens.map(item).join('') + '</div>';
    });
    h += '<div class="gv-grp"><span class="sb-lab">CONTA</span>' + B.rodape.map(item).join('') +
      item({ id: 'conta', rotulo: 'Minha conta', ico: 'user' }) +
      '<button type="button" class="gv-it" data-acao="sair">' + ico('logout') + '<span class="sb-t">Sair</span></button></div>';
    var g = gaveta({ titulo: 'Menu', html: h });
    // Fecha depois do clique: tirar o link do DOM no meio do clique poderia
    // cancelar a navegacao.
    g.corpo.addEventListener('click', function (ev) { if (ev.target.closest('a[href]')) setTimeout(g.fechar, 0); });
    return g;
  }

  // ── Notificacoes: o que pede acao, derivado da base ───────────────────
  /* Nao ha servico de notificacao (e item novo do de-para). O sino mostra o
     que a propria base ja diz que espera alguem — a mesma leitura que as
     faixas do admin e do painel do dev fazem hoje. */
  /* ═══ AVISOS POR EVENTO (PRD RF-05 a RF-08) ═══════════════════════════════
     `AXIS_ACOES.avisosDoDev` deriva os avisos da base; `APP.lidos` sao as
     chaves que esta conta ja leu (rota `avisos-lidos`), em qualquer aparelho.
     Lidos saem do sino; a releitura de 30 s traz os novos sem recarregar. */
  var AVISO_TXT = {
    nova: ['user', 'var(--in-t)', function (c) { return '<b>' + c + '</b> passou para o seu nome'; }],
    devolvida: ['undo', 'var(--wn-t)', function (c) { return '<b>' + c + '</b> devolvida pelo PM/PO: leia o motivo'; }],
    devolvida_qa: ['undo', 'var(--wn-t)', function (c) { return '<b>' + c + '</b> voltou para você: leia o motivo'; }],
    qa_entrou: ['check', 'var(--in-t)', function (c) { return '<b>' + c + '</b> chegou para você testar'; }],
    pausa_aprovada: ['pause', 'var(--ok-t)', function (c) { return 'Pausa aprovada em <b>' + c + '</b>'; }],
    pausa_recusada: ['ban', 'var(--dg-t)', function (c) { return 'Pausa recusada em <b>' + c + '</b>: leia o motivo'; }],
    grill: ['flame', 'var(--wn-t)', function (c) { return '<b>' + c + '</b> pede o seu parecer (Grill)'; }],
    terceiro: ['alert', 'var(--dg-t)', function (c) { return 'O retorno do terceiro venceu em <b>' + c + '</b>: hora de cobrar'; }],
    // Do time de produto (`avisosDoProduto`): o PM/PO decide no card.
    pausa_pedida: ['pause', 'var(--wn-t)', function (c, q) { return (q ? esc(q) + ' pediu' : 'Pedido de') + ' pausa em <b>' + c + '</b>: aprove ou recuse'; }],
    justificativa_git: ['info', 'var(--wn-t)', function (c, q) { return '<b>' + c + '</b>: entrega sem código no git' + (q ? ', justificada por ' + esc(q) : '') + ' — aprove ou recuse'; }]
  };
  function avisosAbertos() { return avisosNaoLidos().slice(0, 12); }
  function avisosNaoLidos() {
    var AC = raiz.AXIS_ACOES;
    // A consulta so tem avisos quando e QA: os da fila de teste dela.
    var consulta = APP.papel === 'consulta';
    if (!AC || !AC.avisosDoDev || (consulta && !souQa()) || !APP.token) return [];
    var lidos = APP.lidos || {};
    var ctx = AC.contexto();
    var produto = !consulta && AC.avisosDoProduto ? AC.avisosDoProduto(visiveis(), ctx) : [];
    var dev = consulta ? [] : AC.avisosDoDev(visiveis(), ctx, hoje());
    var qa = souQa() && AC.avisosDoQa ? AC.avisosDoQa(visiveis(), ctx, hoje()) : [];
    // Os do produto primeiro: esperam uma decisao, e o corte de 12 nao os esconde.
    return produto.concat(dev).concat(qa).filter(function (a) { return !lidos[a.chave]; });
  }

  /* ═══ OS AVISOS DE TELA (30/12/2026) ══════════════════════════════════════
   *
   * "Nao apenas no card, avisos de tela tambem." A demanda que volta para o dev
   * e a que chega ao QA abrem um aviso no canto da tela, em qualquer tela do
   * AXIS, na entrada e a cada releitura (30 s). Sao os mesmos avisos do sino:
   *   - abrir a demanda conta como lido, em qualquer aparelho;
   *   - fechar tira so daqui, neste navegador: segue no sino ate ser aberta.
   * Nao some sozinho e nao toma o foco. So aparece depois de saber o que a
   * conta ja leu (`APP.lidos`), para nao repetir aviso antigo ao entrar. */
  var TELA_VISTOS = 'axis_avisos_tela', TELA_MAX = 2;
  function telaVistos() {
    try { var l = JSON.parse(localStorage.getItem(TELA_VISTOS) || '[]'); return Array.isArray(l) ? l : []; } catch (_) { return []; }
  }
  function fecharAvisoDeTela(chaves) {
    try { localStorage.setItem(TELA_VISTOS, JSON.stringify(telaVistos().concat(chaves).slice(-500))); } catch (_) {}
    APP.telaFechados = (APP.telaFechados || []).concat(chaves);
    avisosDeTela();
  }
  function tiraAvisosDeTela() {
    var v = document.getElementById('axa-avisos-tela');
    if (v) v.remove();
  }
  /** O que vai para a tela: ate 2 devolucoes, uma a uma, e a fila do QA num aviso so. */
  function cartoesDeTela(avisos, fechados) {
    var fora = {}; (fechados || []).forEach(function (k) { fora[k] = true; });
    var l = (avisos || []).filter(function (a) { return !fora[a.chave]; });
    var volta = l.filter(function (a) { return a.tipo === 'devolvida' || a.tipo === 'devolvida_qa'; });
    var qa = l.filter(function (a) { return a.tipo === 'qa_entrou'; });
    var out = volta.slice(0, TELA_MAX).map(function (a) { return { tipo: 'volta', itens: [a] }; });
    if (volta.length > TELA_MAX) out.push({ tipo: 'mais', itens: volta.slice(TELA_MAX) });
    if (qa.length) out.push({ tipo: 'qa', itens: qa });
    return out;
  }
  function htmlCartaoDeTela(c, i) {
    var a = c.itens[0], n = c.itens.length, um = n === 1;
    var cod = esc(a.codigo || 'Demanda'), tit, corpo = '', href = '#item/' + encodeURIComponent(a.codigo || a.id), rot = 'Ver demanda';
    if (c.tipo === 'volta') {
      var m = visiveis().filter(function (x) { return x.id === a.id; })[0];
      var DV = raiz.DEVOLUCAO, d = DV && DV.atual ? DV.atual(m) : null;
      tit = cod + ' voltou para você';
      corpo = '<span class="avt-tit">' + esc(a.titulo) + '</span>' +
        (d ? '<span class="avt-mot"><b>' + esc(d.rotulo + (d.por ? ' (' + d.por + ')' : '')) + (d.motivo ? ':' : '') + '</b> ' + esc(d.motivo) + '</span>' : '');
    } else if (c.tipo === 'mais') {
      tit = 'Mais ' + plural(n, 'demanda voltou', 'demandas voltaram') + ' para você'; href = '#inicio/meu'; rot = 'Ver meu trabalho';
    } else if (um) {
      tit = cod + ' chegou para você testar';
      corpo = '<span class="avt-tit">' + esc(a.titulo) + '</span>';
    } else {
      tit = plural(n, 'demanda chegou', 'demandas chegaram') + ' para você testar'; href = '#quadro'; rot = 'Ver no quadro';
    }
    if (!um) corpo = '<span class="avt-tit">' + c.itens.slice(0, 6).map(function (x) { return esc(x.codigo || x.titulo); }).join(', ') + (n > 6 ? ' e mais ' + (n - 6) : '') + '</span>';
    return '<div class="avt-c avt-' + (c.tipo === 'qa' ? 'qa' : 'volta') + '">' +
      '<b class="avt-cab">' + ico(c.tipo === 'qa' ? 'check' : 'undo') + '<span>' + tit + '</span></b>' + corpo +
      '<span class="avt-pe"><a class="btnp" href="' + href + '" data-avt-ver="' + i + '">' + rot + '</a>' +
      '<button type="button" class="btn" data-avt-fechar="' + i + '">Fechar</button></span></div>';
  }
  function avisosDeTela() {
    if (!APP.token || APP.visao || !APP.lidos || !APP.D || document.querySelector('.app-cheia')) { tiraAvisosDeTela(); return; }
    var cs = cartoesDeTela(avisosNaoLidos(), telaVistos().concat(APP.telaFechados || []));
    if (!cs.length) { tiraAvisosDeTela(); return; }
    // Igual ao que ja esta na tela: nao redesenha (o leitor de tela anunciaria de novo).
    var marca = cs.map(function (c) { return c.itens.map(function (a) { return a.chave; }).join(); }).join('|');
    var v = document.getElementById('axa-avisos-tela');
    if (v && v.getAttribute('data-marca') === marca) return;
    if (!v) {
      v = document.createElement('div');
      v.id = 'axa-avisos-tela'; v.className = 'avt';
      v.setAttribute('role', 'region'); v.setAttribute('aria-label', 'Avisos'); v.setAttribute('aria-live', 'polite');
      document.body.appendChild(v);
    }
    v.setAttribute('data-marca', marca);
    v.innerHTML = cs.map(htmlCartaoDeTela).join('');
    v.onclick = function (e) {
      var b = e.target.closest('[data-avt-fechar],[data-avt-ver]');
      if (!b) return;
      var ver = b.hasAttribute('data-avt-ver');
      var c = cs[Number(b.getAttribute(ver ? 'data-avt-ver' : 'data-avt-fechar'))];
      if (!c) return;
      var ks = c.itens.map(function (a) { return a.chave; });
      // Abrir UMA demanda e ler; a lista de varias so sai da tela e segue no sino.
      if (ver && ks.length === 1) marcarLidos(ks); else fecharAvisoDeTela(ks);
    };
  }
  function carregarLidos() {
    return api('avisos-lidos', { op: 'listar' }).then(function (j) {
      var l = {}; (j.chaves || []).forEach(function (k) { l[k] = true; });
      APP.lidos = l;
      atualizaSino();
    }).catch(function () {});
  }
  function marcarLidos(chaves) {
    var ks = (chaves || []).filter(Boolean);
    if (!ks.length) return;
    APP.lidos = APP.lidos || {};
    ks.forEach(function (k) { APP.lidos[k] = true; });
    atualizaSino();
    api('avisos-lidos', { op: 'marcar', chaves: ks }).catch(function () {});
  }
  /* O numero do sino sem redesenhar a tela inteira (o clique num aviso ja
     navega; marcar todos nao). */
  function atualizaSino() {
    avisosDeTela();
    var b = document.querySelector('[data-acao="ntf"]');
    if (!b) return;
    var n = notificacoes().length, d = b.querySelector('.dot');
    if (n && !d) { d = document.createElement('span'); d.className = 'dot'; b.appendChild(d); }
    if (d) { if (n) d.textContent = n; else d.remove(); }
  }

  function notificacoes() {
    var lista = avisosAbertos().map(function (a) {
      var t = AVISO_TXT[a.tipo] || ['bell', 'var(--tx2)', function (c) { return c; }];
      return { ico: t[0], cor: t[1], txt: t[2](esc(a.codigo || a.titulo || 'Demanda'), a.quem || ''), href: '#item/' + encodeURIComponent(a.codigo || a.id), aviso: a.chave };
    });
    var vs = visiveis();
    if (APP.papel === 'admin') {
      var val = vs.filter(function (m) { return colunaDe(m) === 'validacao'; });
      if (val.length) lista.push({ ico: 'check', cor: 'var(--wn-t)', txt: '<b>' + plural(val.length, 'entrega', 'entregas') + '</b> aguardando sua validação', href: '#backlog/validacao' });
      // Mesma leitura do banner do admin: etapa efetiva 'atrasado'. `diasDeAtraso`
      // segue positivo (congelado) para o que ja foi entregue, e contaria a mais.
      var atr = vs.filter(function (m) { return etapaDe(m) === 'atrasado'; });
      if (atr.length) lista.push({ ico: 'alert', cor: 'var(--dg-t)', txt: '<b>' + plural(atr.length, 'demanda', 'demandas') + '</b> com prazo vencido', href: '#backlog/vencido' });
      var pend = raiz.SPRINTPO && raiz.SPRINTPO.pendentesDeFechamento ? (raiz.SPRINTPO.pendentesDeFechamento(APP.D, hoje(), (APP.D || {}).feriados || [], colunaDe) || []) : [];
      if (pend.length) lista.push({ ico: 'refresh', cor: 'var(--wn-t)', txt: '<b>' + plural(pend.length, 'sprint terminou', 'sprints terminaram') + '</b> e não ' + (pend.length === 1 ? 'foi fechada' : 'foram fechadas'), href: '#sprints/encerrar' });
    }
    /* O espelho da base no D1 nao bate com o arquivo (ultima comparacao): o
       Worker so manda o numero para a area de produto, com o espelho ligado. */
    var espDif = Number((APP.eu || {}).espelho_dif) || 0;
    if (espDif > 0) lista.push({ ico: 'alert', cor: 'var(--wn-t)', txt: '<b>' + plural(espDif, 'diferença', 'diferenças') + '</b> entre o arquivo de demandas e o banco (D1)', href: APP.papel === 'admin' ? '#configuracoes/espelho' : '#inicio' });
    // O pessoal vale para quem tem demanda no nome, o PM/PO que tambem
    // desenvolve inclusive — e nao so para o perfil dev.
    var minhas = vs.filter(minha);
    if (APP.papel === 'dev' || (APP.papel !== 'consulta' && minhas.length)) {
      var meuAtr = minhas.filter(function (m) { return etapaDe(m) === 'atrasado'; });
      if (meuAtr.length) lista.push({ ico: 'alert', cor: 'var(--dg-t)', txt: '<b>' + plural(meuAtr.length, 'demanda sua', 'demandas suas') + '</b> com prazo vencido', href: '#inicio/meu' });
      // Mesma regra do Inicio: relogio parado (validacao, concluida) nao vence.
      var hojeV = minhas.filter(function (m) {
        return prazoDe(m) === hoje() && !pausada(m) && !(raiz.PRAZO && raiz.PRAZO.relogioParou && raiz.PRAZO.relogioParou(colunaDe(m)));
      });
      if (hojeV.length) lista.push({ ico: 'clock', cor: 'var(--wn-t)', txt: '<b>' + plural(hojeV.length, 'demanda vence', 'demandas vencem') + '</b> hoje', href: '#inicio/meu' });
      // As devolvidas viraram aviso por evento (`avisosDoDev`, tipo `devolvida`), com o lido guardado.
    }
    var poker = vs.filter(function (m) { return colunaDe(m) === 'planning' && !pontosDe(m); });
    if (poker.length && APP.papel !== 'consulta') lista.push({ ico: 'cards', cor: 'var(--in-t)', txt: '<b>' + plural(poker.length, 'item', 'itens') + '</b> para estimar no Poker', href: '#poker' });
    return lista;
  }

  // ── Busca (Ctrl K) ────────────────────────────────────────────────────
  function abrirBusca() {
    if (document.querySelector('.ovl.busca')) return;
    var ov = document.createElement('div');
    ov.className = 'ovl busca';
    ov.innerHTML = '<div class="dlg pal" role="dialog" aria-label="Buscar"><div class="pal-in">' + ico('search') +
      '<input id="pal-q" placeholder="Buscar AX-, título, dev, solicitante ou sistema" autocomplete="off">' +
      '<span class="kbd">Esc</span><button type="button" class="pal-x" aria-label="Fechar a busca">' + ico('x') + '</button></div><div class="pal-res" id="pal-res"></div></div>';
    document.body.appendChild(ov);
    var q = ov.querySelector('#pal-q'), res = ov.querySelector('#pal-res'), sel = 0, achados = [];
    var fecha = function () { ov.remove(); };
    var pinta = function () {
      var t = q.value.trim().toLowerCase();
      var vs = visiveis();
      if (!t) {
        achados = vs.filter(function (m) { return APP.papel === 'dev' ? minha(m) : colunaDe(m) === 'em_andamento'; }).slice(0, 8);
      } else {
        var porCod = raiz.BUSCA_DEMANDA ? raiz.BUSCA_DEMANDA.acha(vs, q.value.trim()) : null;
        achados = vs.filter(function (m) {
          return [m.codigo, m.titulo, m.dev, m.solicitante, tema(m.tema_id)].join(' ').toLowerCase().indexOf(t) >= 0;
        });
        if (porCod && achados.indexOf(porCod) < 0) achados.unshift(porCod);
        achados = achados.slice(0, 30);
      }
      sel = Math.min(sel, Math.max(0, achados.length - 1));
      res.innerHTML = achados.length ? achados.map(function (m, i) {
        return '<a class="pal-it' + (i === sel ? ' on' : '') + '" href="' + hrefItem(m) + '">' + cod(m) +
          '<span style="min-width:0"><span class="ell" style="display:block;font-weight:700;font-size:13.5px">' + esc(m.titulo) + '</span>' +
          '<span class="ell" style="display:block;font-size:12px;color:var(--tx3)">' + esc(caminho(m.tema_id)) + (m.dev ? ' · ' + esc(m.dev) : '') + '</span></span>' +
          chipEtapa(m) + '</a>';
      }).join('') : '<div class="pal-vazio">Nada encontrado para "' + esc(q.value) + '".</div>';
    };
    q.addEventListener('input', function () { sel = 0; pinta(); });
    q.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') fecha();
      else if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, achados.length - 1); pinta(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); pinta(); e.preventDefault(); }
      else if (e.key === 'Enter' && achados[sel]) { location.hash = hrefItem(achados[sel]); fecha(); }
    });
    // No celular a busca ocupa a tela: sem fundo para tocar, o X fecha.
    ov.addEventListener('click', function (e) { if (e.target === ov || e.target.closest('.pal-it, .pal-x')) fecha(); });
    pinta();
    q.focus();
  }

  // ── Desenho ───────────────────────────────────────────────────────────
  var raizEl = null;

  function curvaLogin() {
    return '<svg class="lg-curva" viewBox="0 0 600 140" preserveAspectRatio="none" aria-hidden="true">' +
      '<polyline fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" points="0,130 70,118 120,124 190,104 240,110 310,84 360,92 430,62 480,70 560,30"/>' +
      '<circle cx="560" cy="30" r="6" fill="var(--tx-hi)"/></svg>';
  }

  /* `o.ok`: a frase e de sucesso (senha redefinida), e nao erro; `o.usuario`
     ja vem no campo. Recuperar a senha e criar a conta sao passos desta mesma
     caixa (AXIS_CONTA.passo, axis-tela-conta.js). */
  /** A moldura da tela de entrar (marca a esquerda); `dir` e a caixa da direita. */
  function moldura(dir) {
    return '<div class="lg"><div class="lg-esq"><span class="axis-logo" role="img" aria-label="AXIS"></span>' +
      '<h1 class="lg-tit">Todas as demandas da tecnologia em um só eixo.</h1>' +
      '<p class="lg-sub">Backlog, sprints e projetos do time em um só lugar.</p>' + curvaLogin() + '</div>' +
      '<div class="lg-dir">' + dir + '</div></div>';
  }

  function desenharLogin(msg, o) {
    o = o || {};
    raizEl.innerHTML = moldura(
      '<form class="lg-box" id="lg-form" autocomplete="on">' +
      '<span class="sb-mark" style="width:56px;height:56px;border-radius:16px"><img src="axis/marca/axis-leao-branco.png" alt="" style="width:36px"></span>' +
      '<h2 style="margin:6px 0 0;font-family:var(--font-title);font-size:26px;font-weight:800">Bem-vindo de volta</h2>' +
      '<span class="sub" style="margin-bottom:8px">Entre com a sua conta da Tecnologia.</span>' +
      '<label for="lg-usuario">Usuário ou e-mail</label><input class="in" id="lg-usuario" autocomplete="username" required value="' + esc(o.usuario || '') + '">' +
      '<span style="display:flex;justify-content:space-between;align-items:baseline;gap:12px"><label for="lg-senha">Senha</label>' +
      '<button type="button" class="link" data-lg="recuperar" style="font-size:12.5px;font-weight:700;min-height:44px;margin:-13px 0">Esqueci a senha</button></span>' +
      '<input class="in" id="lg-senha" type="password" autocomplete="current-password" required>' +
      '<div class="lg-err" id="lg-err" role="alert"' + (o.ok ? ' style="color:var(--ok-t)"' : '') + '>' + esc(msg || '') + '</div>' +
      '<button class="btnp" id="lg-btn" type="submit">Entrar</button>' +
      '<span class="note" style="text-align:center">Primeiro acesso? <button type="button" class="link" data-lg="cadastro" style="min-height:44px;margin:-12px 0">Criar minha conta</button></span>' +
      '</form>');
    raizEl.querySelectorAll('[data-lg]').forEach(function (b) {
      b.addEventListener('click', function () {
        var modo = b.getAttribute('data-lg');
        if (raiz.AXIS_CONTA && raiz.AXIS_CONTA.passo) raiz.AXIS_CONTA.passo(raizEl.querySelector('.lg-dir'), modo, desenharLogin);
        else if (modo === 'recuperar' && raiz.abrirRecuperarSenha) raiz.abrirRecuperarSenha();
      });
    });
    var f = raizEl.querySelector('#lg-form');
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      var b = f.querySelector('#lg-btn'), err = f.querySelector('#lg-err');
      b.disabled = true; b.textContent = 'Entrando…'; err.textContent = '';
      try {
        await entrar(f.querySelector('#lg-usuario').value.trim(), f.querySelector('#lg-senha').value);
        await iniciarApp();
      } catch (ex) {
        err.textContent = ex.status === 401 ? 'Usuário ou senha inválidos.' : (ex.message || 'Não foi possível entrar.');
        b.disabled = false; b.textContent = 'Entrar';
      }
    });
    setTimeout(function () { var u = raizEl.querySelector(o.usuario ? '#lg-senha' : '#lg-usuario'); if (u) u.focus(); }, 0);
  }

  /* A VISTA SEM LOGIN: so o Planejamento, com uma barra minima (marca, aviso
     de somente leitura, tema e "Entrar"). Qualquer outra rota volta a ele. */
  var _visaoDesenhada = false;
  /* Pelo link sem login abrem o Planejamento e as telas que declaram
     `visao: true` (a TV da sprint, 10/12/2026: a TV nao fica presa a uma
     sessao que vence em 12 horas). */
  function abreNaVisao(id) { return id === 'planejamento' || !!(APP.telas[id] && APP.telas[id].visao); }
  function desenharVisao(manterRolagem) {
    var r = lerRota();
    if (!abreNaVisao(r.tela)) {
      // Clique numa barra (abre o Item) ou link para outra tela: diz por que nao abriu.
      if (APP.D && _visaoDesenhada) toast('Pelo link de visualização só o Planejamento abre. Entre com a sua conta para ver a demanda.');
      try { history.replaceState(null, '', location.pathname + location.search + '#planejamento'); } catch (_) {}
      r = { tela: 'planejamento', aba: '', param: '' };
      if (_visaoDesenhada && raizEl.querySelector('.app-visao #vista')) return;
    }
    if (APP.D) _visaoDesenhada = true;
    var t = APP.telas[r.tela] || APP.telas.planejamento;
    if (t.cheia) {
      // Tela cheia (a TV): sem a barra minima, so a vista.
      raizEl.innerHTML = '<div class="app bare app-cheia app-visao"><main class="main"><div class="view" id="vista"></div></main></div>';
    } else raizEl.innerHTML = '<div class="app app-visao"><main class="main"><div class="topbar">' +
      '<span class="tb-logo" style="display:inline-flex"><span class="sb-mark"><img src="axis/marca/axis-leao-branco.png" alt="AXIS" style="width:22px;height:auto;display:block"></span></span>' +
      '<span class="chip in" title="Link de visualização: ninguém grava por aqui">' + ico('eye') + ' Somente leitura</span>' +
      '<span style="flex:1"></span>' +
      '<button type="button" class="tb-ico" data-acao="tema" aria-label="Alternar tema claro ou escuro" title="Tema claro ou escuro">' + ico(raiz.temaAtual && raiz.temaAtual() === 'claro' ? 'sun' : 'moon') + '</button>' +
      '<a class="btn" href="' + esc(location.pathname) + '">Entrar</a>' +
      '</div><div class="view" id="vista"></div></main></div>';
    var vista = raizEl.querySelector('#vista');
    if (APP.erroVisao) { vista.innerHTML = vazio('lock', 'Este link de visualização não abre os dados', APP.erroVisao, '<a class="btnp" href="' + esc(location.pathname) + '">Entrar com a minha conta</a>'); return; }
    if (!APP.D || !t) { vista.innerHTML = '<div class="sk" style="height:40px;width:320px;max-width:100%"></div><div class="sk" style="height:420px"></div>'; return; }
    APP.rota = r;
    document.title = (t.cheia && t.titulo ? t.titulo(r) : 'Planejamento') + ' (somente leitura) — AXIS';
    try {
      var out = t.render(vista, ctx(r));
      if (typeof out === 'string') vista.innerHTML = out;
      if (t.depois) t.depois(vista, ctx(r));
    } catch (e) {
      console.error(e);
      vista.innerHTML = vazio('alert', 'Esta tela não conseguiu ser desenhada', String(e && e.message || e));
    }
    if (manterRolagem !== true) window.scrollTo(0, 0);
  }

  function telaPermitida(id) {
    var t = APP.telas[id];
    if (!t) return false;
    return !t.papeis || t.papeis.indexOf(APP.papel) >= 0 || (!!t.qa && souQa());
  }

  /* `manterRolagem`: redesenho pedido por filtro da propria tela nao volta a
     pagina para o topo; so a troca de rota volta. */
  function chaveRolagem(e) {
    return e.id ? '#' + e.id : e.getAttribute('data-col') ? '[data-col="' + e.getAttribute('data-col') + '"]' : '';
  }
  function rolagensDaVista() {
    var v = raizEl && raizEl.querySelector('#vista'), r = [];
    if (!v) return r;
    v.querySelectorAll('[id], [data-col]').forEach(function (e) {
      var k = chaveRolagem(e);
      if (k && (e.scrollTop || e.scrollLeft)) r.push({ k: k, t: e.scrollTop, l: e.scrollLeft });
    });
    return r;
  }
  function devolveRolagens(r) {
    var v = raizEl && raizEl.querySelector('#vista');
    if (!v) return;
    r.forEach(function (x) {
      var e;
      try { e = v.querySelector(x.k); } catch (_) { e = null; }
      if (e) { e.scrollTop = x.t; e.scrollLeft = x.l; }
    });
  }
  function desenhar(manterRolagem) {
    if (!raizEl) return;
    lerSessao();
    if (APP.visao) { desenharVisao(manterRolagem); return; }
    /* A ROLAGEM DE DENTRO DA TELA (19/11/2026): marcar a estrela no card 10 de uma
       coluna redesenhava o app inteiro e a coluna voltava ao card 1. Guardando a
       rolagem so da pagina, a de cada coluna do Quadro (`data-col`) e a do rolo
       horizontal (`#qd-rolo`) se perdiam. Ao manter a rolagem, guarda a de todo
       bloco rolado da vista que tenha id ou `data-col` e devolve depois. */
    var rolagens = manterRolagem === true ? rolagensDaVista() : null;
    if (!APP.token) { _noVinculo = false; tiraAvisosDeTela(); desenharLogin(); return; }
    // O passo do vinculo esta na tela: a releitura e a troca de rota nao passam por cima dele.
    if (_noVinculo) return;
    if (!APP.D) {
      raizEl.innerHTML = '<div class="app"><nav class="sb" aria-label="Menu principal">' + htmlMenu('') + '</nav><main class="main">' +
        '<p id="axcarga" class="note" role="status" style="margin:0 0 4px">' + cargaTexto(0) + '</p>' +
        '<div class="sk" style="height:40px;width:420px;max-width:100%"></div><div class="sk" style="height:34px;width:260px"></div>' +
        '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">' + '<div class="sk" style="height:96px"></div>'.repeat(4) + '</div>' +
        '<div class="sk" style="height:320px"></div></main>' + htmlBarra('') + '</div>';
      return;
    }
    var r = lerRota();
    if (!APP.telas[r.tela] || !telaPermitida(r.tela)) {
      // Rota de tela que este perfil nao ve: cai no Inicio em vez de mostrar porta fechada.
      if (r.tela !== 'inicio' && APP.telas.inicio) { location.replace('#inicio'); return; }
    }
    var t = APP.telas[r.tela];
    var abas = t && t.abas ? t.abas.filter(function (a) { return !a.papeis || a.papeis.indexOf(APP.papel) >= 0; }) : [];
    // Com abas, o 1o segmento depois da tela e a aba (#backlog/validacao);
    // telas com parametro (#item/AX-1) declaram `param: true`.
    if (t && t.param) { r.param = r.param; r.aba = ''; }
    else if (abas.length) { var s = r.param.split('/'); r.aba = s[0] || abas[0].id; r.param = s.slice(1).join('/'); if (!abas.some(function (a) { return a.id === r.aba; })) r.aba = abas[0].id; }
    APP.rota = r;
    // Filtros abertos so sobrevivem ao redesenho da MESMA rota.
    var rotaTxt = r.tela + '/' + r.aba + '/' + r.param;
    if (rotaTxt !== _flRota) { _flRota = rotaTxt; _flAberto = ''; document.documentElement.classList.remove('fl-trava'); }
    var ativoMenu = FORA_DO_MENU[r.tela] != null ? FORA_DO_MENU[r.tela] : r.tela;
    if (r.tela === 'inicio' && r.aba === 'meu') ativoMenu = 'meu';
    var nN = notificacoes();
    var abasHtml = '';
    if (t && t.abasDe) abas = (t.abasDe(r) || abas).filter(function (a) { return !a.papeis || a.papeis.indexOf(APP.papel) >= 0; });
    if (abas.length) {
      abasHtml = '<nav class="tabs" aria-label="Seções">' + abas.map(function (a) {
        var on = a.id === r.aba;
        var href = a.href || ('#' + r.tela + '/' + a.id + (t.param && r.param ? '' : ''));
        return '<a href="' + href + '" class="tab' + (on ? ' on' : '') + '" style="display:inline-flex;align-items:center;text-decoration:none"' + (on ? ' aria-current="page"' : '') + '>' +
          esc(a.rotulo) + (a.n != null ? '<span class="n">' + a.n + '</span>' : '') + '</a>';
      }).join('') + '</nav>';
    }
    /* TELA CHEIA (`cheia: true`, a TV da sprint): sem menu, sem barra do topo
       e sem abas — a vista ocupa a tela inteira. */
    if (t && t.cheia) {
      tiraAvisosDeTela();
      raizEl.innerHTML = '<div class="app bare app-cheia"><main class="main"><div class="view" id="vista"></div></main></div>';
      var vistaC = raizEl.querySelector('#vista');
      document.title = (t.titulo ? t.titulo(r) : t.rotulo) + ' — AXIS';
      try {
        var outC = t.render(vistaC, ctx(r));
        if (typeof outC === 'string') vistaC.innerHTML = outC;
        if (t.depois) t.depois(vistaC, ctx(r));
      } catch (e) {
        console.error(e);
        vistaC.innerHTML = vazio('alert', 'Esta tela não conseguiu ser desenhada', String(e && e.message || e));
      }
      return;
    }
    // No celular o rotulo some e fica o "+" (botao de icone, 44 px).
    var novo = pode('gravar') ? '<button type="button" class="btnp tb-novo" data-acao="novo" title="Nova demanda" aria-label="Nova demanda"><span>+ <span class="lbl">Nova demanda</span></span></button>' : '';
    raizEl.innerHTML =
      '<div class="app"><nav class="sb" aria-label="Menu principal">' + htmlMenu(ativoMenu) + '</nav>' +
      '<main class="main"><div class="topbar">' +
      '<a href="#inicio" class="tb-logo" aria-label="AXIS, início"><span class="sb-mark"><img src="axis/marca/axis-leao-branco.png" alt="" style="width:22px;height:auto;display:block"></span></a>' +
      '<button type="button" class="tb-search" data-acao="busca" aria-label="Buscar">' + ico('search') + '<span class="lbl">Buscar AX-, título, dev ou sistema</span><span class="kbd">Ctrl K</span></button>' +
      '<span style="flex:1"></span>' + novo +
      '<button type="button" class="tb-ico" data-acao="tema" aria-label="Alternar tema claro ou escuro" title="Tema claro ou escuro">' + ico(raiz.temaAtual && raiz.temaAtual() === 'claro' ? 'sun' : 'moon') + '</button>' +
      '<span style="position:relative"><button type="button" class="tb-ico" data-acao="ntf" aria-label="Notificações" aria-expanded="false">' + ico('bell') +
      (nN.length ? '<span class="dot">' + nN.length + '</span>' : '') + '</button></span>' +
      '<a href="#conta" class="tb-av" aria-label="Minha conta" style="background:var(--ac);color:var(--on-ac)">' + esc(iniciais((APP.eu || {}).nome || (APP.eu || {}).login || '')) + '</a>' +
      '</div><div id="axa-faixas"></div>' + abasHtml + '<div class="view" id="vista"></div></main>' + htmlBarra(ativoMenu) + '</div>';
    pintaFaixas();
    avisosDeTela();
    var vista = raizEl.querySelector('#vista');
    if (!t) {
      vista.innerHTML = vazio('package', 'Esta tela ainda está sendo montada', 'Use o menu para ir a outra tela.');
      return;
    }
    document.title = (t.titulo ? t.titulo(r) : t.rotulo) + ' — AXIS';
    try {
      var out = t.render(vista, ctx(r));
      if (typeof out === 'string') vista.innerHTML = out;
      if (t.depois) t.depois(vista, ctx(r));
    } catch (e) {
      console.error(e);
      vista.innerHTML = vazio('alert', 'Esta tela não conseguiu ser desenhada', String(e && e.message || e),
        '<button class="btn" type="button" onclick="location.reload()">Recarregar</button>');
    }
    if (manterRolagem !== true) window.scrollTo(0, 0);
    if (rolagens) devolveRolagens(rolagens);
    // A tela pode ter deixado de desenhar o bloco de filtros que estava aberto.
    if (_flAberto && !document.querySelector('.fl.aberto[data-fl="' + _flAberto + '"]')) { _flAberto = ''; document.documentElement.classList.remove('fl-trava'); }
  }

  function ctx(r) {
    return { D: APP.D, eu: APP.eu || {}, papel: APP.papel, aba: r.aba, param: r.param, rota: r, H: H };
  }

  function abrirNotificacoes(btn) {
    var aberto = document.querySelector('.ntf');
    if (aberto) { aberto.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
    var lista = notificacoes();
    var d = document.createElement('div');
    d.className = 'ntf';
    var comAviso = lista.filter(function (n) { return n.aviso; });
    d.innerHTML = '<span class="lab" style="padding:6px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px">O QUE PEDE AÇÃO' +
      (comAviso.length ? '<button type="button" class="ntf-lidos" data-ntf-lidos="1">Marcar avisos como lidos</button>' : '') + '</span>' +
      (lista.length ? lista.map(function (n) {
        return '<a class="ntf-it" href="' + n.href + '"' + (n.aviso ? ' data-aviso="' + esc(n.aviso) + '"' : '') + '><span style="color:' + n.cor + '">' + ico(n.ico) + '</span><span>' + n.txt + '</span></a>';
      }).join('') : '<div class="pal-vazio">Nada pendente com você agora.</div>');
    var bt = d.querySelector('[data-ntf-lidos]');
    if (bt) bt.onclick = function (e) {
      e.preventDefault(); e.stopPropagation();
      marcarLidos(comAviso.map(function (n) { return n.aviso; }));
      d.remove(); btn.setAttribute('aria-expanded', 'false');
    };
    btn.parentNode.appendChild(d);
    btn.setAttribute('aria-expanded', 'true');
  }

  // ── Releitura a cada 30 s e as faixas do topo ─────────────────────────
  /* O `adminCheckUpdates` do admin.html: a cada 30 s (e ao voltar para a aba)
     le a base e compara o `atualizado_em` com o da tela. Mudou e nada esta
     aberto: rele e redesenha, mantendo a rolagem. Mudou com um formulario,
     gaveta, caixa ou campo de texto em uso: NAO redesenha por cima — mostra a
     faixa "Ha alteracoes mais novas no servidor" e a decisao fica com quem
     esta na tela. Nao mudou: a faixa sai.

     Antes o app so relia ao voltar o foco depois de um minuto: quem ficava na
     tela via a base de quando abriu, e a mudanca de outra pessoa so aparecia
     depois de gravar por cima dela.

     ABA ESCONDIDA NAO LE: a releitura acontece quando ela volta a ficar
     visivel. E nao le no meio de uma gravacao — o `atualizado_em` novo seria o
     da propria gravacao, e o aviso diria "outra pessoa" sobre o que voce fez. */
  var RELEITURA_MS = 30000;
  function decisaoDaReleitura(tsTela, tsServidor, bloqueado) {
    var novo = tsTela !== undefined && tsServidor !== tsTela;
    return novo && bloqueado ? 'aviso' : novo ? 'rele' : 'nada';
  }
  /** Algo aberto que um redesenho apagaria ou tiraria do lugar. */
  function telaOcupada() {
    if (_arrastando) return true;   // um card no meio do arraste (Quadro, Planejamento)
    if (document.querySelector('.ovl, .gv-fundo, .fl.aberto, .ntf')) return true;
    var a = document.activeElement;
    if (!a || !raizEl || !raizEl.contains(a)) return false;
    if (a.isContentEditable || a.tagName === 'TEXTAREA') return true;
    return a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range|color|file)$/i.test(a.type || '');
  }
  var _relendo = false;
  var _novoNoServidor = false;
  var _arrastando = false;
  /* A VERSAO DA BASE SEM A BASE (24/12/2026, AX-2740): a rota `versao` devolve
     so o `sha` do arquivo. Calada e sem repeticao: qualquer falha (rede, Worker
     antigo sem a rota, 401) devolve '' e a releitura segue o caminho de sempre,
     baixando a base. Nunca deixa de ver uma alteracao — no pior caso, baixa. */
  async function versaoDaBase() {
    try {
      var corpo = Object.assign({ action: 'versao' }, APP.token ? { token: APP.token } : APP.visao && chaveVisao() ? { chave: chaveVisao() } : {});
      var r = await postar(corpo, null, null, { max: 0, calado: true });
      if (!r.ok) return '';
      var j = await r.json().catch(function () { return {}; });
      return j && typeof j.sha === 'string' ? j.sha : '';
    } catch (_) { return ''; }
  }
  async function conferirServidor() {
    if (_relendo || _naFila || !(APP.token || APP.visao) || !APP.D || _sessaoCaiu || _noVinculo) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    _relendo = true;
    try {
      /* MESMA VERSAO JA CONFERIDA: nada a baixar. `APP.shaVisto` so recebe o
         `sha` perguntado ANTES da leitura e so quando a tela ficou com essa
         leitura (igual ou relida) — a leitura e no minimo tao nova quanto ele.
         Com a faixa de "mais novo no servidor" no ar, ele nao e gravado: a
         proxima volta baixa de novo e rele assim que a tela liberar. */
      var sha = typeof versaoDaBase === 'function' ? await versaoDaBase() : '';
      if (!sha || sha !== APP.shaVisto) {
        var j = await api('dados');
        var d = decisaoDaReleitura((APP.D || {}).atualizado_em, j.atualizado_em, telaOcupada());
        /* A VERSAO NOVA E A GRAVACAO DESTA TELA (AX-2747 T-02): a tela ja mostra o
           que gravou (`adotarBase`); com algo aberto, espera a proxima volta em
           vez de anunciar "mais novo no servidor" — sem gravar o sha, ela rele
           assim que a tela liberar. */
        if (d === 'aviso' && APP.salvoPorMim && j.atualizado_em === APP.salvoPorMim) d = 'espera';
        if (d === 'rele' && !_naFila && (APP.token || APP.visao)) {
          APP.D = comFila(await hidrata(j));
          APP.carregadoEm = Date.now();
          _novoNoServidor = false;
          APP.salvoPorMim = '';
          if (sha) APP.shaVisto = sha;
          desenhar(true);
        } else if (d === 'espera') {
          /* nada: a proxima volta rele */
        } else {
          avisaNovo(d === 'aviso');
          if (sha && d === 'nada') APP.shaVisto = sha;
        }
      }
    } catch (_) { /* rede: tenta de novo na proxima volta; 401 ja derrubou a sessao */ }
    _relendo = false;
  }
  function avisaNovo(sim) {
    if (_novoNoServidor === !!sim) return;
    _novoNoServidor = !!sim;
    pintaFaixas();
  }
  function atualizarAgora() {
    _novoNoServidor = false;
    pintaFaixas();
    return carregar().then(function () { desenhar(true); toast('Atualizado com a versão do servidor.'); })
      .catch(function (e) { if (e.status !== 401) toast('Não foi possível ler os dados: ' + (e.message || e), 'erro'); });
  }

  /* AS FAIXAS DO TOPO, que duram enquanto o motivo dura (um toast some em
     segundos): a de "mais novo no servidor" e a das demandas NAO gravadas que
     ficaram guardadas neste navegador (a `pend-banner` do admin.html; o
     rascunho e do axis-form-demanda.js). */
  function poeCssFaixas() {
    if (document.getElementById('css-axa-faixas')) return;
    var st = document.createElement('style');
    st.id = 'css-axa-faixas';
    st.textContent = [
      '.axa #axa-faixas{display:flex;flex-direction:column;gap:8px}',
      '.axa #axa-faixas:empty{display:none}',
      '.axa .fx-aviso{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;padding:10px 14px;border-radius:12px;font-size:13px;line-height:20px}',
      '.axa .fx-aviso>.axi{flex-shrink:0}',
      '.axa .fx-wn{background:rgba(var(--wn-rgb),.1);border:1px solid rgba(var(--wn-rgb),.4);color:var(--wn-t)}',
      '.axa .fx-dg{background:rgba(var(--dg-rgb),.1);border:1px solid rgba(var(--dg-rgb),.35);color:var(--dg-t)}',
      '.axa .fx-t{flex:1 1 240px;min-width:0}',
      '.axa .fx-b{display:flex;gap:8px;flex-wrap:wrap}'
    ].join('\n');
    document.head.appendChild(st);
  }
  function pintaFaixas() {
    var z = raizEl && raizEl.querySelector('#axa-faixas');
    if (!z) return;
    poeCssFaixas();
    var h = '';
    if (_novoNoServidor) {
      h += '<div class="fx-aviso fx-wn" role="status">' + ico('refresh') +
        '<span class="fx-t">Há alterações mais novas no servidor (feitas no Planejamento, no Painel Dev ou por outra pessoa). Esta tela está mostrando uma versão anterior.</span>' +
        '<span class="fx-b"><button type="button" class="btns" data-acao="atualizar">Atualizar agora</button>' +
        '<button type="button" class="btns" data-acao="depois">Depois</button></span></div>';
    }
    var rs = raiz.AXIS_FORM && raiz.AXIS_FORM.rascunhos ? raiz.AXIS_FORM.rascunhos() : [];
    if (rs.length) {
      h += '<div class="fx-aviso fx-dg" role="status">' + ico('alert') +
        '<span class="fx-t"><b>' + plural(rs.length, 'demanda', 'demandas') + ' ainda NÃO ' + (rs.length === 1 ? 'gravada' : 'gravadas') + ' no servidor</b> (' +
        rs.map(function (r) { return esc(r.codigo || r.titulo || 'demanda nova'); }).join(', ') + '). ' +
        (rs.length === 1 ? 'Está guardada' : 'Estão guardadas') + ' neste navegador — abra, confira e salve.</span>' +
        '<span class="fx-b">' + rs.slice(0, 3).map(function (r) {
          return '<button type="button" class="btns" data-acao="rascunho" data-alvo="' + esc(r.alvo) + '">Abrir ' + esc(r.codigo || (r.alvo === 'nova' ? 'a demanda nova' : 'a demanda')) + '</button>';
        }).join('') + '</span></div>';
    }
    z.innerHTML = h;
  }

  // ── O vinculo do nome no 1o acesso (dev.html: `pedirVinculo`) ─────────
  /* Quem desenvolve e entra sem que a conta case com um nome das demandas
     responde UMA vez "como o seu nome aparece nas demandas?" — no lugar da
     tela de entrar, como o passo do dev.html. A regra (quem precisa, a lista,
     o palpite) e a gravacao sao as da Minha conta (axis-tela-conta.js). */
  function precisaVinculo() {
    var C = raiz.AXIS_CONTA;
    if (!C || !C.precisaVinculo || !APP.D || APP.visao) return false;
    try { if (sessionStorage.getItem(VINCULO_DEPOIS) === '1') return false; } catch (_) {}
    return C.precisaVinculo(APP.eu, APP.papel, APP.D);
  }
  var _noVinculo = false;
  function pedirVinculo() {
    var C = raiz.AXIS_CONTA;
    if (!C || !C.vinculo || !raizEl || !APP.D) { ir('#conta'); return; }
    fecharGavetas();
    _noVinculo = true;
    raizEl.innerHTML = moldura('');
    C.vinculo(raizEl.querySelector('.lg-dir'), {
      eu: APP.eu, D: APP.D,
      pronto: function () { _noVinculo = false; lerSessao(); desenhar(); },
      depois: function () { _noVinculo = false; try { sessionStorage.setItem(VINCULO_DEPOIS, '1'); } catch (_) {} desenhar(); },
      sair: function () { _noVinculo = false; sair(); }
    });
  }

  /* QUEM NAO TEM A INTERFACE NOVA LIGADA VOLTA PARA A TELA DE SEMPRE
     (axis-interface.js). Decide primeiro pelo `rm_eu` da sessao, para nem
     desenhar o app, e depois confirma com o servidor: o admin pode ter ligado
     ou desligado a marca desde o login. */
  function interfaceCerta() {
    lerSessao();
    var I = raiz.AXIS_INTERFACE;
    if (!I || !APP.token || I.nova(APP.eu)) return true;
    location.replace(I.destinoAntigo(APP.papel));
    return false;
  }

  async function iniciarApp() {
    if (!interfaceCerta()) return;
    // Voltando de sessao vencida com OUTRA conta: a base da anterior nao e desenhada.
    if (_sessaoCaiu && _caiuDe && ((APP.eu || {}).login || '') !== _caiuDe) APP.D = null;
    if (raiz.AXIS_INTERFACE) {
      var produtoAntes = !!(APP.eu && APP.eu.area_produto);
      raiz.AXIS_INTERFACE.atualizar().then(function (e) {
        if (!e || !interfaceCerta()) return;
        // A area de produto mudou desde o login: os gestos de sprint aparecem
        // (ou somem) sem pedir novo login.
        if (!!(APP.eu && APP.eu.area_produto) !== produtoAntes) desenhar();
      });
    }
    desenhar();
    try {
      await carregar();
      _novoNoServidor = false;
      if (!_sessaoCaiu && precisaVinculo()) { pedirVinculo(); return; }
      desenhar();
    } catch (e) {
      if (APP.visao) {
        APP.erroVisao = e.status === 401 || e.status === 403 ? 'A chave do link não confere (ou foi trocada). Peça o link de novo a quem administra o AXIS.' : 'Não foi possível ler os dados: ' + (e.message || e);
        desenhar(); return;
      }
      if (e.status === 401) { limparSessao(); desenharLogin('Sua sessão expirou. Entre de novo.'); return; }
      raizEl.querySelector('#vista, .main') && (raizEl.querySelector('.main').innerHTML =
        vazio('alert', 'Não foi possível ler os dados', String(e.message || e), '<button class="btnp" type="button" onclick="location.reload()">Tentar de novo</button>'));
    }
    if (APP.token) voltaDaSessao();
    if (APP.token) carregarLidos();   // os avisos ja lidos por esta conta (RF-07)
    filaPinta();
    if (APP.token) setTimeout(filaProcessa, 3000);
    vigiarVersao();
  }

  function ligar() {
    vigiaErros();
    if (raiz.fetch && !raiz.fetch.__vigiaSessao) {
      raiz.fetch = vigiaSessao(raiz.fetch, WORKER, sessaoExpirou);
      raiz.fetch.__vigiaSessao = true;
    }
    raizEl = document.getElementById('axa');
    document.addEventListener('click', function (e) {
      // Um aviso clicado (no sino ou na aba Notificacoes) conta como lido (RF-07).
      var av = e.target.closest('[data-aviso]');
      if (av) marcarLidos([av.getAttribute('data-aviso')]);
      var a = e.target.closest('[data-acao]');
      if (a) {
        var acao = a.getAttribute('data-acao');
        if (acao === 'sair') { e.preventDefault(); fecharGavetas(); sair(); return; }
        if (acao === 'busca') { abrirBusca(); return; }
        if (acao === 'mais') { abrirMais(); return; }
        if (acao === 'tema') { if (raiz.temaAlternar) raiz.temaAlternar(); desenhar(); return; }
        if (acao === 'ntf') { abrirNotificacoes(a); return; }
        if (acao === 'atualizar') { atualizarAgora(); return; }
        if (acao === 'depois') { avisaNovo(false); return; }
        if (acao === 'rascunho') {
          if (raiz.AXIS_FORM && raiz.AXIS_FORM.abrirRascunho) raiz.AXIS_FORM.abrirRascunho(a.getAttribute('data-alvo'));
          return;
        }
        // "+ Nova demanda": o formulario do app (axis-form-demanda.js).
        if (acao === 'novo') {
          if (raiz.AXIS_FORM && raiz.AXIS_FORM.abrir) raiz.AXIS_FORM.abrir(null);
          else toast('O formulário de demanda não carregou. Recarregue a página.', 'erro');
          return;
        }
      }
      if (!e.target.closest('.ntf, [data-acao="ntf"]')) { var n = document.querySelector('.ntf'); if (n) n.remove(); }
      var fa = e.target.closest('[data-fl-abrir]');
      if (fa) { var fl = fa.closest('.fl'); if (fl.classList.contains('aberto')) fecharFiltros(); else abrirFiltros(fl); return; }
      if (e.target.closest('[data-fl-fechar]')) { fecharFiltros(); return; }
      // <a href="admin.html" data-admin-aba="mes">: o admin abre na aba pedida.
      // Usa a mesma chave que o admin ja le ao carregar (`restoreLastTab`).
      var aa = e.target.closest('[data-admin-aba]');
      if (aa) { try { localStorage.setItem('rm_admin_tab', aa.getAttribute('data-admin-aba')); } catch (_) {} }
    });
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K') && APP.D) { e.preventDefault(); abrirBusca(); }
    });
    document.addEventListener('keydown', tecladoGaveta, true);
    ligarGestoGaveta();
    window.addEventListener('hashchange', function () { fecharGavetas(); desenhar(); });
    // A releitura de 30 s e a da volta para a aba (`adminCheckUpdates`).
    setInterval(conferirServidor, RELEITURA_MS);
    setInterval(filaProcessa, FILA_INTERVALO);
    window.addEventListener('online', function () { filaProcessa(); });
    /* FECHAR A ABA COM ALTERACAO AINDA NA FILA (AX-2744): o navegador pergunta
       antes. A fila sobrevive no localStorage, mas so volta a ser enviada quando
       a pessoa reabrir o AXIS — e ate la ninguem ve a alteracao. */
    window.addEventListener('beforeunload', function (e) {
      if (!APP.token || !filaLer().length) return;
      e.preventDefault();
      e.returnValue = '';
    });
    document.addEventListener('pointerdown', function () { _arrastando = true; }, true);
    ['pointerup', 'pointercancel'].forEach(function (t) { document.addEventListener(t, function () { _arrastando = false; }, true); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') conferirServidor(); });
    window.addEventListener('focus', conferirServidor);
    lerSessao();
    if (APP.token || APP.visao) iniciarApp(); else desenhar();
  }

  var H = {
    esc: esc, hoje: hoje, dm: dm, dma: dma, dataLonga: dataLonga, mesAno: mesAno, dias: dias, data: data, ehISO: ehISO,
    iniciais: iniciais, saudacao: saudacao, plural: plural, num: num, MESES: MESES, MESES_C: MESES_C,
    ETAPAS: ETAPAS, ETAPA_POR_ID: ETAPA_POR_ID, TIPOS: TIPOS, esteiraQa: esteiraQa, souQa: souQa, soQa: soQa,
    visiveis: visiveis, etapaDe: etapaDe, colunaDe: colunaDe, pausada: pausada, prazoDe: prazoDe, atrasoDe: atrasoDe,
    pontosDe: pontosDe, devsDe: devsDe, tema: tema, caminho: caminho, projeto: projeto, sprintAtual: sprintAtual,
    porCodigo: porCodigo, meusNomes: meusNomes, minha: minha, pode: pode, donoDaSprint: donoDaSprint, hidrata: hidrata,
    ico: ico, chip: chip, chipPausa: chipPausa, chipEtapa: chipEtapa, chipTipo: chipTipo, chipsReq: chipsReq, chipCasoUso: chipCasoUso, CASO_USO_COR: CASO_USO_COR, av: av, cod: cod, hrefItem: hrefItem,
    prazoTxt: prazoTxt, vazio: vazio, linkAdmin: linkAdmin, gravar: gravar, ocupado: ocupado, kpi: kpi, toast: toast, ir: ir, api: api, postar: postar, fila: { ler: filaLer, codifica: filaCodifica, decodifica: filaDecodifica, comFila: comFila, processa: filaProcessa, destino: filaDestino, naoSalvas: naoSalvasLer, abrirNaoSalvas: abrirNaoSalvas },
    /* `desenhar` so mantem a rolagem com `true` exato; `.then(desenhar)` passava
       a base e a tela voltava ao topo depois de cada acao (AX-2744). */
    recarregar: recarregarTela,
    filtros: filtros, filtrosN: filtrosN, gaveta: gaveta, celula: celula, pintaFaixas: pintaFaixas, vincular: pedirVinculo
  };

  var AXIS_APP = { tela: tela, H: H, APP: APP, desenhar: desenhar, notificacoes: notificacoes, MENU: MENU, RODAPE: RODAPE, barraInferior: barraInferior, abrirBusca: abrirBusca, WORKER: WORKER,
                   pintaFaixas: pintaFaixas, vincular: pedirVinculo, sessaoExpirou: sessaoExpirou,
                   caiuASessao: caiuASessao, vigiaSessao: vigiaSessao, decisaoDaReleitura: decisaoDaReleitura, RELEITURA_MS: RELEITURA_MS };
  raiz.AXIS_APP = AXIS_APP;
  if (typeof document !== 'undefined' && document.getElementById) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ligar); else ligar();
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = AXIS_APP;
})();
