/* ─────────────────────────────────────────────────────────────────────────
   AXIS — as acoes sobre a demanda (axis.html).

   O QUE ANTES ERA LINK PARA O EDITOR ANTIGO: mover de etapa, validar e fechar
   (o selo de quem validou), devolver com motivo, registrar a homologacao da
   area, replanejar o prazo, pausar e retomar (com o pedido do dev e a resposta
   do PM/PO), negar e entregar (dev).

   CADA ACAO E UM PATCH, e o patch e o MESMO que a tela antiga gravaria. As
   funcoes de `REGRAS` nao tocam DOM nem rede: recebem a demanda como esta, o
   que a pessoa escolheu e o contexto (papel, quem, hoje, agora) e devolvem
   `{ ok, patch, msg }` ou `{ ok: false, erro, campo }`. A origem de cada uma:

     mover          kbDrop + marcaConclusao (admin.html); saveStatus +
                    updateStatus (dev.html), com ETAPAS_DO_DEV
     validar        valDecidir(true)  (admin.html)
     devolver       valDecidir(false) + valRejeitar (admin.html)
     homologar      homologRegistra (admin.html) = msHomologRegistra (dev.html)
     replanejar     o campo Entrega do formulario do admin (so o PM/PO: o
                    servidor devolve a data do dev a partir de Planejado)
     pausar         pausaIniciar  -> PAUSA.pausarComoAdm
     pedirPausa     devPausaIniciar -> PAUSA.pedir
     desistirPausa  devPausaDesistir -> PAUSA.desistir
     aprovarPausa   pausaAprovar  -> PAUSA.aprovar
     recusarPausa   pausaRecusar  -> PAUSA.recusar
     retomar        aplicarRetomada (admin.html e dev.html, iguais)
     negar          saveMelhoria com etapa Negada (motivo obrigatorio)
     entregar       saveStatus/updateStatus para a area ou o PM/PO (dev.html)
     casoUso        cuMarcar (admin.html): enviado, aprovado ou ajustes do
                    caso de uso de "Em aprovacao de requisitos"
     mesclar        mescConfirmar (admin.html): a outra entra nesta e sai do
                    fluxo, sem ser apagada; o patch e da absorvida
     separar        mescDesfazer (admin.html)
     excluir        deleteMelhoria + kbExcluir (admin.html): so o PM/PO; a
                    base vai sem a demanda (`semADemanda`, `gravaExclusao`)
     juntar         gJuntarConfirmar (gantt.html): varias demandas que ja
                    existem passam a ser parte desta, em lote — o mesmo elo
                    do `vincular` (`elo`), com o ciclo recusado antes
     soltar         gSoltar (gantt.html): tira do grupo, volta a ser solta
     pegar, subtarefas, salvarEntrega, referencias, grill, vincular, anexar
     e mensagem     os gestos do painel do dev (dev.html) e a escrita da
                    conversa (mensageria.html) — ver "OS GESTOS DO PAINEL DO
                    DEV", logo antes de REGRAS

   As regras de verdade sao dos modulos (`pausa.js`, `homologacao.js`,
   `devolucao.js`, `sprint.js`, `prevoo.js`, `vinculo.js`): aqui so se escolhe
   qual perguntar e em que ordem, como as telas antigas fazem. Quem decide no
   fim continua sendo o servidor — a recusa dele chega como aviso, com a frase
   dele.

   Gravar e `H.gravar` (gravacao.js): base fresca, patch por cima, pre-voo,
   `publish` para o admin e `dev-publish` para o resto.

   Publica `window.AXIS_ACOES` e, no Node, `module.exports` com as REGRAS — a
   suite de invariantes executa cada uma.
   ───────────────────────────────────────────────────────────────────────── */
(function (raiz) {
  'use strict';

  // ══ REGRAS (puras) ════════════════════════════════════════════════════
  /* `c` = { papel, quem, hoje, agora, lista, aprovadores, R }. `R` traz os
     modulos (no Node, os `require`); sem ele, vale o global da pagina. */
  function mod(c, nome) { return (c && c.R && c.R[nome]) || raiz[nome] || null; }
  function txt(v) { return String(v == null ? '' : v).trim(); }
  function ehData(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')); }
  function copia(m) { return JSON.parse(JSON.stringify(m || {})); }
  function falha(erro, campo) { return { ok: false, erro: erro, campo: campo || '' }; }

  /* O `status` legado que acompanha a etapa. DOIS MAPAS, como nas telas: o do
     admin (`SP_TO_STATUS`) nao tem as validacoes — ali o arraste mantem o que
     estava —, e o do painel do dev (`STATUS_POR_ETAPA`) tem. */
  var STATUS_ADMIN = { backlog: 'recebida', levantar_req: 'recebida', planning: 'estimada', planejado: 'estimada',
                       em_andamento: 'iniciada', release: 'iniciada', concluido: 'iniciada', atrasado: 'iniciada', negada: 'negada' };
  var STATUS_DEV = { backlog: 'recebida', levantar_req: 'recebida', planning: 'estimada', planejado: 'estimada',
                     em_andamento: 'iniciada', analise_qa: 'iniciada', validacao_area: 'iniciada', validacao: 'iniciada',
                     release: 'iniciada', teste_release: 'iniciada', concluido: 'iniciada', atrasado: 'iniciada' };
  /* O que o painel do dev move (`ETAPAS_DO_DEV`, dev.html). O servidor devolve
     qualquer outra (`ETAPAS_QUE_O_DEV_MOVE`, worker.js). */
  var ETAPAS_DO_DEV = ['em_andamento', 'validacao_area', 'validacao'];
  var ETAPAS_COM_DEV = ['planejado', 'em_andamento', 'validacao_area', 'validacao'];
  // `analise_qa` e `teste_release` (EP-035): so aparecem com a esteira de QA ligada.
  var ETAPAS_VALIDAS = ['backlog', 'levantar_req', 'planning', 'planejado', 'em_andamento', 'analise_qa',
                        'validacao_area', 'validacao', 'release', 'teste_release', 'concluido', 'negada'];
  var ETAPAS_SO_COM_QA = ['analise_qa', 'teste_release'];

  /* A ESTEIRA DE QA (EP-035, AX-2651): a MESMA matriz do Worker (`QA_MATRIZ`
     e `QA_QUEM_DEVOLVE`), conferida lado a lado pela invariante. O servidor
     decide; a tela so oferece o que ele vai aceitar. */
  var QA_MATRIZ = {
    evolucao: { em_andamento: { analise_qa: 'dev' }, analise_qa: { validacao_area: 'qa' },
                validacao_area: { validacao: 'qa' }, validacao: { release: 'pmpo' },
                release: { teste_release: 'dev' }, teste_release: { concluido: 'qa' } },
    fix:      { em_andamento: { validacao_area: 'dev' }, validacao_area: { validacao: 'qa' },
                validacao: { release: 'pmpo' }, release: { teste_release: 'dev' }, teste_release: { concluido: 'qa' } },
    spike:    { em_andamento: { analise_qa: 'dev' }, analise_qa: { validacao: 'qa' }, validacao: { concluido: 'pmpo' } }
  };
  var QA_QUEM_DEVOLVE = { analise_qa: 'qa', validacao_area: 'qa', validacao: 'pmpo', release: 'pmpo', teste_release: 'qa' };
  function caminhoQa(m) {
    if (m && m.spike === true) return 'spike';
    return txt((m || {}).tipo).toLowerCase() === 'sustentacao' ? 'fix' : 'evolucao';
  }
  function qaLigada(c) { return !!(c && c.eu && c.eu.esteira_qa); }
  /* A ESTEIRA VALE PARA ESTE CARD? Espelho do `esteiraQaVale` do Worker: chave
     ligada, a partir de ESTEIRA_QA_DESDE, e o card ja carimbado ou que ainda
     nao passou de Em andamento. */
  var ESTEIRA_QA_DESDE = '2026-12-21';
  var QA_ETAPAS_DA_ESTEIRA = ['analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release'];
  function esteiraVale(m, c) {
    if (!qaLigada(c) || !m || ehEpico(m)) return false;
    if (ESTEIRA_QA_DESDE && txt((c || {}).hoje) && txt(c.hoje) < ESTEIRA_QA_DESDE) return false;
    if (m.esteira_qa_em) return true;
    var e = etapa(m);
    return QA_ETAPAS_DA_ESTEIRA.indexOf(e) < 0 && e !== 'concluido' && e !== 'negada';
  }
  /* MOVER FORA DO CAMINHO DA ESTEIRA PEDE O MOTIVO (23/12/2026): espelho do
     `movimentoQa` do Worker para o admin/analista — passo da matriz feito por
     dev/PM-PO passa sem texto; o resto (devolucao, pulo, volta ao backlog) so
     com o motivo em `qa_motivo`, que a tela nao mandava e o servidor recusava. */
  function moverPedeMotivo(m, destino, c) {
    if (!esteiraVale(m, c)) return false;
    var de = etapa(m);
    if (!de || de === destino) return false;
    var naEsteira = de === 'em_andamento' || de === 'concluido' ||
                    QA_ETAPAS_DA_ESTEIRA.indexOf(de) >= 0 || QA_ETAPAS_DA_ESTEIRA.indexOf(destino) >= 0;
    if (!naEsteira) return false;
    var passo = ((QA_MATRIZ[caminhoQa(m)] || {})[de] || {})[destino];
    if (passo === 'dev' || passo === 'pmpo') return false;
    if (passo === 'qa' && papeisQaTela(m, c).indexOf('qa') >= 0) return false;
    return true;
  }
  /* O CAMINHO DO CARD, ETAPA A ETAPA — o que a barra do Item mostra e de onde
     sai a "proxima etapa". Com a esteira de QA valendo para o card (ou ele ja
     numa etapa so dela), segue a QA_MATRIZ do tipo: a evolucao passa pela
     Analise QA antes da area; sem a esteira, o fluxo de sempre. */
  var FLUXO_INICIO = ['backlog', 'levantar_req', 'planning', 'planejado', 'em_andamento'];
  var FLUXO_ANTIGO = FLUXO_INICIO.concat(['validacao_area', 'validacao', 'release', 'concluido']);
  function fluxoDe(m, c) {
    if (!qaLigada(c) || !m || ehEpico(m)) return FLUXO_ANTIGO.slice();
    if (!esteiraVale(m, c) && ETAPAS_SO_COM_QA.indexOf(etapa(m)) < 0) return FLUXO_ANTIGO.slice();
    var mat = QA_MATRIZ[caminhoQa(m)] || {}, out = FLUXO_INICIO.slice(), e = 'em_andamento';
    for (var n = 0; n < 10 && mat[e]; n++) {
      var nx = e === 'em_andamento' ? destinoEntregaQa(m, c) : Object.keys(mat[e])[0];
      if (!nx || out.indexOf(nx) >= 0) break;
      out.push(nx); e = nx;
    }
    if (out[out.length - 1] !== 'concluido') out.push('concluido');
    return out;
  }
  /** O card ainda nao tem o codigo na homolog nem a justificativa aprovada ou pendente? */
  function semCodigoNoGit(m, c) {
    if (!m || m.dados_bi === true || ehEpico(m) || !esteiraVale(m, c)) return false;
    var pr = m.git_prova || {}, j = m.git_justificativa;
    if (pr.homolog_em || pr.main_em || m.em_producao) return false;
    return !(j && (j.status === 'aprovada' || j.status === 'pendente'));
  }
  /** Para onde o dev entrega na esteira — `destinoDaEntregaQa` do Worker:
   *  evolucao vai a Analise QA; fix a Validacao da area (ou ao PM/PO ja
   *  homologado); spike ao PM/PO. */
  function destinoEntregaQa(m, c) {
    var cam = caminhoQa(m);
    if (cam === 'spike') return 'analise_qa';   // pela Analise QA (22/12/2026): o QA decide a justificativa
    if (cam === 'fix') {
      var HO = mod(c, 'HOMOLOGACAO');
      return HO && HO.homologada && HO.homologada(m) ? 'validacao' : 'validacao_area';
    }
    return 'analise_qa';
  }
  /* OS TEMPOS DO QA (AX-2653), em horas corridas, de `qa_testes`:
     na fila = entrada ate o inicio; testando = inicio ate o fim (ou agora);
     total = entrada ate o fim (ou agora). */
  function passagemAbertaQa(m) {
    var l = Array.isArray(m && m.qa_testes) ? m.qa_testes : [];
    var u = l[l.length - 1];
    return u && !u.fim_em ? u : null;
  }
  function horasEntre(a, b) {
    var x = Date.parse(a), y = Date.parse(b);
    return isFinite(x) && isFinite(y) && y >= x ? (y - x) / 3600000 : 0;
  }
  /* O PAINEL DE QA (AX-2653): das passagens de todos os cards. Tempo medio por
     etapa (fila, testando, total), taxa de devolucao, throughput por QA e por
     sprint, fixes reprovados no Teste de Release e a lista dos cards na esteira. */
  /* AS RELEASES DOCUMENTADAS (AX-2655): o registro mora nos cards
     (`release_qa`, gravado pelo servidor). Agrupa e filtra por versao,
     repositorio, card e periodo. */
  function releasesDe(lista, filtro) {
    var f = filtro || {}, por = {};
    var tem = function (a, b) { return !b || txt(a).toLowerCase().indexOf(txt(b).toLowerCase()) >= 0; };
    (lista || []).forEach(function (m) {
      var r = m && m.release_qa;
      if (!r || !r.id || m.mesclado_em) return;
      var x = por[r.id] || (por[r.id] = { id: r.id, repo: r.repo || '', numero: r.numero || '', versao: '', pr_url: '', tag_url: '', relatorio: r.relatorio || '', em: '', cards: [], reprovados: 0 });
      if (r.versao) x.versao = r.versao;
      if (r.pr_url) x.pr_url = r.pr_url;
      if (r.tag_url) x.tag_url = r.tag_url;
      if (txt(r.em) > x.em) x.em = txt(r.em);
      var res = m.release_resultado && m.release_resultado.resultado ? m.release_resultado.resultado : 'aprovado';
      if (/reprov/.test(res)) x.reprovados++;
      x.cards.push({ codigo: m.codigo || m.id, titulo: txt(m.titulo), resultado: res, qa: txt(m.qa) });
    });
    return Object.keys(por).map(function (k) { return por[k]; }).filter(function (x) {
      return tem(x.versao, f.versao) && tem(x.repo, f.repo) && (!f.de || x.em >= f.de) && (!f.ate || x.em <= f.ate) &&
        (!txt(f.card) || x.cards.some(function (c) { return tem(c.codigo, f.card) || tem(c.titulo, f.card); }));
    }).sort(function (a, b) { return a.em < b.em ? 1 : a.em > b.em ? -1 : 0; });
  }

  function painelQa(lista, agora) {
    var ag = agora || new Date().toISOString();
    var porEtapa = {}, porQa = {}, porSprint = {}, cards = [], fechadas = 0, devolvidas = 0, fixReprovados = [];
    (lista || []).forEach(function (m) {
      if (!m || m.oculto || m.mesclado_em || !Array.isArray(m.qa_testes) || !m.qa_testes.length) return;
      var t = temposQa(m, ag);
      var ab = passagemAbertaQa(m);
      cards.push({ id: m.id, codigo: m.codigo || '', titulo: m.titulo || '', qa: m.qa || '', etapa: txt(m.status_planejamento),
                   aberta: !!ab, iniciado: !!(ab && ab.inicio_em), fila: t.fila, testando: t.testando, total: t.total, voltas: t.voltas });
      m.qa_testes.forEach(function (p) {
        if (!p || !p.fila_em || !p.fim_em) return;
        fechadas++;
        var dev = p.resultado === 'devolvido' || p.resultado === 'reprovado';
        if (dev) devolvidas++;
        var e = porEtapa[p.etapa] = porEtapa[p.etapa] || { n: 0, fila: 0, testando: 0, total: 0 };
        e.n++; e.fila += horasEntre(p.fila_em, p.inicio_em || p.fim_em); e.testando += p.inicio_em ? horasEntre(p.inicio_em, p.fim_em) : 0;
        e.total += horasEntre(p.fila_em, p.fim_em);
        var q = porQa[p.qa || '—'] = porQa[p.qa || '—'] || { n: 0, aprovados: 0, devolvidos: 0 };
        q.n++; if (dev) q.devolvidos++; else q.aprovados++;
        var sp = txt(m.sprint_po) || 'sem sprint';
        var s = porSprint[sp] = porSprint[sp] || { n: 0, devolvidos: 0 };
        s.n++; if (dev) s.devolvidos++;
        if (p.etapa === 'teste_release' && dev && caminhoQa(m) === 'fix') fixReprovados.push(m.codigo || m.id);
      });
    });
    Object.keys(porEtapa).forEach(function (k) { var e = porEtapa[k]; e.mFila = e.fila / e.n; e.mTestando = e.testando / e.n; e.mTotal = e.total / e.n; });
    return { fechadas: fechadas, devolvidas: devolvidas, taxaDevolucao: fechadas ? devolvidas / fechadas : 0,
             porEtapa: porEtapa, porQa: porQa, porSprint: porSprint, fixReprovados: fixReprovados,
             cards: cards.sort(function (a, b) { return (b.aberta - a.aberta) || (b.total - a.total); }) };
  }
  function temposQa(m, agora) {
    var ag = agora || new Date().toISOString();
    var t = { fila: 0, testando: 0, total: 0, passagens: 0, devolvidas: 0, voltas: Number((m || {}).qa_devolucoes) || 0 };
    (Array.isArray(m && m.qa_testes) ? m.qa_testes : []).forEach(function (p) {
      if (!p || !p.fila_em) return;
      var fim = p.fim_em || ag;
      t.passagens++;
      if (p.resultado === 'devolvido') t.devolvidas++;
      t.fila += horasEntre(p.fila_em, p.inicio_em || fim);
      if (p.inicio_em) t.testando += horasEntre(p.inicio_em, fim);
      t.total += horasEntre(p.fila_em, fim);
    });
    return t;
  }
  /** Os papeis da pessoa NESTE card. O dev do card nao age como QA dele. */
  function papeisQaTela(m, c) {
    var p = [];
    if (txt((c || {}).papel) === 'admin') p.push('admin', 'pmpo');
    var dele = (c && c.nomes || []).some(function (n) { return raiz.DEVNOME ? raiz.DEVNOME.eDe(m, n) : txt(m.dev) === n; });
    // Segregacao desligada por ora (`HOMOLOGACAO.SEGREGACAO_QA`): a unica QA testa as tasks dela.
    var HOs = raiz.HOMOLOGACAO;
    if (dele && HOs && HOs.SEGREGACAO_QA === false) dele = false;
    if (c && c.eu && c.eu.qa && !dele) p.push('qa');
    return p;
  }
  /** O QA decide a justificativa sem codigo no git (EP-035), menos no card em que e o dev. */
  function qaDecideJustificativa(m, c) {
    c = c || contexto();
    return qaLigada(c) && !!(c.eu && c.eu.qa) && papeisQaTela(m, c).indexOf('qa') >= 0;
  }
  /** Para onde a pessoa leva o card pela esteira (passo de QA/PM-PO ou devolucao). */
  function destinosQa(m, c) {
    if (!qaLigada(c) || !m || ehEpico(m)) return [];
    var de = etapa(m), papeis = papeisQaTela(m, c), out = [];
    var passos = (QA_MATRIZ[caminhoQa(m)] || {})[de] || {};
    Object.keys(passos).forEach(function (para) {
      var quemMove = passos[para];
      // Da area ao PM/PO e o botao Validado (22/12/2026), nao a esteira.
      if (de === 'validacao_area' && para === 'validacao') return;
      if (quemMove !== 'dev' && (papeis.indexOf(quemMove) >= 0 || (quemMove === 'pmpo' && papeis.indexOf('admin') >= 0))) {
        out.push({ v: para, r: rotulo(para), devolve: false, doQa: quemMove === 'qa' });
      }
    });
    // Ja em producao conclui direto do PM/PO, sem Release (22/12/2026; `naoEsperaRelease` do Worker).
    if (de === 'validacao' && caminhoQa(m) !== 'spike' && vaiDiretoAoConcluido(m) && (papeis.indexOf('pmpo') >= 0 || papeis.indexOf('admin') >= 0)) {
      out.push({ v: 'concluido', r: 'Concluído (já em produção)', devolve: false, doQa: false });
    }
    var dv = QA_QUEM_DEVOLVE[de];
    // O fix no Teste de Release nao volta ao dev: reprova no release (AX-2654).
    if (caminhoQa(m) === 'fix' && de === 'teste_release') dv = '';
    if (dv && (papeis.indexOf(dv) >= 0 || papeis.indexOf('admin') >= 0)) out.push({ v: 'em_andamento', r: 'Devolver ao dev (Em andamento)', devolve: true });
    return out;
  }

  /* O ESPACO DO QA (22/12/2026): "um quadro dividido contendo todas as acoes
     necessarias do QA" — Analise QA (Aprovado avanca, Negado volta ao dev),
     Validacao da area (Validado, com texto e anexo) e Validacao da release
     (obs opcional). Diz o que ESTA pessoa faz AGORA neste card; a area segue
     a regra do Validado (`HOMOLOGACAO.podeValidarArea`). Fora da esteira, null. */
  function qaProximo(m) {
    var p = (QA_MATRIZ[caminhoQa(m)] || {})[etapa(m)] || {};
    return Object.keys(p).filter(function (k) { return p[k] === 'qa'; })[0] || '';
  }
  function espacoQa(m, c) {
    c = c || {};
    if (!qaLigada(c) || !m || ehEpico(m)) return null;
    var e = etapa(m);
    if (!esteiraVale(m, c) && ETAPAS_SO_COM_QA.indexOf(e) < 0) return null;
    var qa = papeisQaTela(m, c).indexOf('qa') >= 0;
    var cam = caminhoQa(m);
    return { etapa: e, caminho: cam, proximo: qaProximo(m),
             analise: qa && e === 'analise_qa', release: qa && e === 'teste_release',
             // O fix no Teste de Release nao volta ao dev: reprova (AX-2654).
             reprova: qa && e === 'teste_release' && cam === 'fix',
             devolve: qa && e === 'teste_release' && cam !== 'fix' };
  }

  function etapa(m) { return txt((m || {}).status_planejamento); }
  /** admin e analista tem a caneta do PM/PO para etapa; o dev, so a dele. */
  function ehDev(c) { return txt((c || {}).papel) === 'dev'; }
  /* PO/PMO (08/12/2026): "Liberar a função de criação de subtarefas" e "Liberar a
     criação de tarefas atreladas" no perfil de PO/PMO — o PM/PO (`admin`) e o
     analista de requisitos, que tem a caneta do PM/PO. O servidor ja aceitava as
     duas gravacoes dos dois papeis; a trava era so desta tela. */
  function ehPO(c) { var p = txt((c || {}).papel); return p === 'admin' || p === 'analista'; }

  /* SALES OPS SEM TRAVAS, POR ENQUANTO (10/11/2026) — espelho do `salesOpsLivre`
     do dev.html e do `salesOpsForaDasTravas` do Worker: "Rikelme deveria
     conseguir" movimentar o Kanban na interface nova. Josias e Rikelme, nas
     demandas deles (ou sem dono e marcadas Sales Ops). DESLIGADO em
     30/12/2026, aqui, no dev.html e no Worker: "volte o perfil do time de sales
     no padrao dos demais; eles passam a ser devs". */
  var SALES_OPS_SEM_TRAVA = false;
  /** A CONTA tem a marca `kanban_livre` (PRD RF-22, 16/11/2026)? Era a lista
   *  de primeiros nomes (Josias, Rikelme); agora vem da sessao, em `c.eu`. */
  function contaLivre(c) { return SALES_OPS_SEM_TRAVA && ehDev(c) && !!((c || {}).eu && c.eu.kanban_livre); }
  /* 10/11/2026: "movimentarem todo o kanban sem bloqueios (dev/sales)" — qualquer
     demanda de Desenvolvimento ou Sales Ops; so a de Dados/BI fica de fora. */
  function salesOpsLivre(m, c) {
    return !!m && contaLivre(c) && m.dados_bi !== true;
  }

  /* COPIA DE `gestoSemDev` (admin.html): planejado, em andamento e validacoes
     por ESTADO; concluido por TRANSICAO, como o servidor. Planejado com sprint
     marcada fica sem dono de proposito (`SPRINTPO.dispensaDev`). */
  function gestoSemDev(velha, destino, dev, sprint, c) {
    if (txt(dev)) return false;
    var SP = mod(c, 'SPRINTPO');
    if (SP && SP.dispensaDev(destino, sprint)) return false;
    if (ETAPAS_COM_DEV.indexOf(destino) >= 0) return true;
    if (destino !== 'concluido') return false;
    return etapa(velha) !== 'concluido';
  }

  /* COPIA DE `marcaConclusao` (admin.html), devolvendo os campos em vez de
     mutar: chegar a Concluido estampa a data (e a entrega do dev, se faltar);
     sair dela limpa, e a marca de retroativo sai junto (`undefined` apaga). */
  /* CONCLUIDA FORA DE SPRINT (24/11/2026): so o time de produto chega a
     Concluido sem sprint; a marca fica como sinal no card. Sair de Concluido
     apaga. Separada da `marcaConclusao`, que espelha a do admin.html. */
  /* AudaxAuto (04/12/2026) nao leva a marca: fora da sprint e a regra dela, e
     nao um sinal de desorganizacao (`SPRINTPO.livreDeSprint`). */
  function marcaSemSprint(m, destino, c) {
    var SP = mod(c, 'SPRINTPO');
    if (destino === 'concluido') return { concluido_sem_sprint: !txt(m.sprint_po) && !(SP && SP.livreDeSprint && SP.livreDeSprint(m)) };
    return m.concluido_sem_sprint ? { concluido_sem_sprint: undefined } : {};
  }
  function marcaConclusao(m, destino, hoje) {
    var p = {};
    if (destino === 'concluido') {
      var ce = txt(m.concluido_em) || hoje;
      if (!txt(m.concluido_em)) p.concluido_em = ce;
      if (!txt(m.entregue_em)) p.entregue_em = ce;
    } else if (txt(m.concluido_em)) {
      p.concluido_em = '';
      p.concluido_retroativo = undefined;
    }
    return p;
  }

  /** Concluir sem hora registrada (`faltaHorasPara`, admin.html). */
  function faltaHoras(m, destino) {
    if (destino !== 'concluido' || etapa(m) === 'concluido') return false;
    var h = Number((m || {}).horas_realizadas);
    return !isFinite(h) || h <= 0;
  }

  /* SPIKE SEM AS TRES ASSINATURAS. So barra quando se SABE quem assina — a
     mesma prudencia de `spikeQuemAssina` no admin: sem a lista, deixa ir e o
     servidor recusa se precisar. */
  function faltaAssinatura(m, c) {
    var PV = mod(c, 'PREVOO');
    if (!m || !m.spike || !PV || !c || !Array.isArray(c.aprovadores)) return '';
    var valem = PV.assinaturasValidas(m, c.aprovadores);
    if (valem.length >= PV.ASSINATURAS_SPIKE) return '';
    return 'Este spike tem ' + valem.length + ' de ' + PV.ASSINATURAS_SPIKE + ' aprovações — ' +
           'quem aprova spike assina na seção Entrega do Item.';
  }

  /** As travas de qualquer movimento, na ordem do `kbDrop`. */
  function travaDoMovimento(m, destino, c) {
    if (gestoSemDev(m, destino, m.dev, m.sprint_po, c)) {
      return falha('"' + (m.codigo || m.titulo) + '" precisa de desenvolvedor para ir a ' + rotulo(destino) + '.', 'dev');
    }
    var SP = mod(c, 'SPRINTPO');
    if (SP) {
      var ta = SP.travaDeAlocacao(m, etapa(m), destino, c.hoje, { produto: !!c.dono });
      if (ta && ta.trava) return falha(ta.motivo, 'sprint');
    }
    if (destino === 'concluido') {
      var sp = faltaAssinatura(m, c);
      if (sp) return falha(sp, '');
    }
    var HO = mod(c, 'HOMOLOGACAO');
    if (HO) {
      var hb = HO.barra(m, destino, c.hoje);
      if (hb) return falha(hb.motivo, hb.campo === 'etapa' ? '' : hb.campo);
    }
    if (faltaHoras(m, destino)) {
      return falha('"' + (m.codigo || m.titulo) + '" precisa das horas de desenvolvimento para concluir — é a única medida de custo da base.', 'horas');
    }
    return null;
  }

  var ROTULOS = { backlog: 'Backlog', levantar_req: 'Em aprovação de requisitos', planning: 'Planning', planejado: 'Planejado',
                  em_andamento: 'Em Andamento', analise_qa: 'Análise QA', validacao_area: 'Validação da área', validacao: 'Validação PM/PO',
                  release: 'Release', teste_release: 'Teste de Release', concluido: 'Concluído', negada: 'Negada' };
  function rotulo(e) { return ROTULOS[e] || e; }

  /* A DATA DA ENTREGA DO DEV (`updateStatus`, dev.html): ir para a area
     carimba; ir ao PM/PO carimba, salvo vindo da area (e a mesma entrega
     seguindo); concluir direto carimba se faltar. */
  function carimboDeEntrega(m, destino, agora) {
    var vindoDaArea = etapa(m) === 'validacao_area';
    if (destino === 'validacao_area' || destino === 'analise_qa') return agora;
    if (destino === 'validacao' && (!vindoDaArea || !m.entregue_em)) return agora;
    if (destino === 'concluido' && !m.entregue_em) return agora;
    return m.entregue_em || '';
  }

  /* VOLTOU AO BACKLOG, SAI SEM DATA DE INICIO — `tiraInicioDoBacklog` do
     Worker, que o admin repete na publicacao: Backlog com inicio no passado e
     lido como Em andamento (`ETAPA.gravada`), e o card nao mudaria de coluna. */
  function tiraInicioDoBacklog(m) {
    return m && m.status_planejamento === 'backlog' && String(m.inicio || '').trim() ? { inicio: '' } : {};
  }

  /* AS PORTAS DO `dev-publish` QUE O PAINEL DO PM/PO NAO TEM. Quem nao e admin
     (analista e dev) grava por ali, e o servidor recusa: tirar de Em andamento
     sem horas (`saindoDeAndamentoSemHoras`, 04/11/2026) e entrar numa validacao
     sem as horas e o texto do que foi feito (`entrandoEmValidacaoSemEntrega`,
     o texto tambem na area desde 02/11/2026). O publish do admin nao muda. */
  function travaDoDevPublish(m, destino, c) {
    if (txt((c || {}).papel) === 'admin') return null;
    var h = Number((m || {}).horas_realizadas);
    var semHoras = !isFinite(h) || h <= 0;
    if (etapa(m) === 'em_andamento' && destino !== 'em_andamento' && semHoras) {
      return falha('"' + (m.codigo || m.titulo) + '" não sai de Em andamento sem as horas trabalhadas. Use "Registrar entrega" no card e informe as horas e o que foi implementado.', 'horas');
    }
    if ((destino === 'validacao' || destino === 'validacao_area') && etapa(m) !== destino) {
      if (semHoras) return falha('Informe as horas trabalhadas para mandar a ' + rotulo(destino) + '.', 'horas');
      if (!txt(m.implementacao)) return falha('Para ir a ' + rotulo(destino) + ' falta o texto do que foi implementado — a área e o PM/PO validam por ele, e quem o escreve é o dev ao entregar.');
    }
    return null;
  }

  /* SEM OS DOIS TEXTOS, NAO ENTRA NA ANALISE QA (29/12/2026) — a mesma regra do
     Worker (`faltaTextoParaQa`), para todo papel. Aqui so poupa a ida ao servidor. */
  function faltaTextoParaQa(m, destino) {
    if (destino !== 'analise_qa' || etapa(m) === 'analise_qa' || ehEpico(m)) return null;
    var falta = [];
    if (!txt((m || {}).resumo_entrega)) falta.push('o resumo da entrega');
    if (!txt((m || {}).implementacao)) falta.push('o que foi implementado');
    return falta.length ? falha('Para ir à Análise QA, preencha ' + falta.join(' e ') + ' no card: é por esses textos que o QA testa.',
                                falta[0] === 'o resumo da entrega' ? 'resumo' : 'implementacao') : null;
  }

  /** MOVER DE ETAPA. `a` = { destino }. */
  function mover(m, a, c) {
    var destino = txt((a || {}).destino);
    if (ETAPAS_VALIDAS.indexOf(destino) < 0) return falha('Etapa desconhecida: ' + destino + '.');
    if (destino === etapa(m)) return falha('A demanda já está em ' + rotulo(destino) + '.');
    if (destino === 'negada') return falha('Negar pede o motivo: use "Negar".');
    if (ehEpico(m)) return moverEpico(m, destino, c);
    var semTexto = faltaTextoParaQa(m, destino);
    if (semTexto && (!ehDev(c) || salesOpsLivre(m, c))) return semTexto;
    if (salesOpsLivre(m, c)) {
      var pl = { status_planejamento: destino, status: STATUS_DEV[destino] || m.status };
      Object.assign(pl, marcaConclusao(m, destino, c.hoje), marcaSemSprint(m, destino, c));
      Object.assign(pl, tiraInicioDoBacklog(Object.assign({}, m, pl)));
      var assumiuL = assumeAoComecar(m, destino, c);
      if (assumiuL) pl.dev = assumiuL;
      if (ETAPAS_DO_DEV.indexOf(destino) >= 0 || destino === 'concluido') {
        var entL = carimboDeEntrega(m, destino, c.agora);
        if (entL) pl.entregue_em = entL;
      }
      return { ok: true, patch: pl, msg: 'Movida para ' + rotulo(destino) + '.' };
    }
    if (ehDev(c)) {
      // As barreiras do `saveStatus`, na ordem de la.
      if (['validacao', 'release', 'concluido'].indexOf(etapa(m)) >= 0) return falha('Esta demanda está com o PM/PO e não pode ser alterada aqui.');
      if (ETAPAS_DO_DEV.indexOf(destino) < 0) return falha('Esta etapa não é movida pelo seu painel: quem move é o PM/PO.');
      var vd = voltaDoDev(m, destino, c);
      if (vd) return falha(vd, '');
      if (destino !== 'em_andamento') return falha('Entregar pede as horas e o que foi implementado: use "Registrar entrega".');
      var HOd = mod(c, 'HOMOLOGACAO');
      var hbd = HOd ? HOd.barra(m, destino, c.hoje) : null;
      if (hbd) return falha(hbd.motivo, hbd.campo === 'etapa' ? '' : hbd.campo);
      var SPd = mod(c, 'SPRINTPO');
      var tad = SPd ? SPd.travaDeAlocacao(m, etapa(m), destino, c.hoje, { produto: !!c.dono }) : null;
      if (tad && tad.trava) return falha(tad.motivo, '');
      var pd = { status_planejamento: destino, status: STATUS_DEV[destino], horas_realizadas: m.horas_realizadas || 0 };
      /* QUEM TIRA DA FILA VIRA O DONO (`updateStatus`, dev.html, 03/11/2026):
         em andamento sem responsavel nao esta na fila nem no nome de ninguem,
         e o `dev-publish` recusa (`comecar_sem_dono`). */
      var assumiu = assumeAoComecar(m, destino, c);
      if (assumiu) pd.dev = assumiu;
      var ent = carimboDeEntrega(m, destino, c.agora);
      if (ent) pd.entregue_em = ent;
      return { ok: true, patch: pd, msg: assumiu ? (m.codigo || 'Demanda') + ' agora está no seu nome.' : 'Movida para ' + rotulo(destino) + '.' };
    }
    var t = travaDoMovimento(m, destino, c) || travaDoDevPublish(m, destino, c);
    if (t) return t;
    var motivoQa = txt((a || {}).motivo);
    if (moverPedeMotivo(m, destino, c) && motivoQa.length < 10) {
      return falha('Movimento fora do caminho da esteira de QA: diga o motivo (pelo menos 10 caracteres).', 'motivo');
    }
    var p = { status_planejamento: destino, status: STATUS_ADMIN[destino] || m.status };
    if (motivoQa) p.qa_motivo = motivoQa;
    Object.assign(p, marcaConclusao(m, destino, c.hoje), marcaSemSprint(m, destino, c));
    Object.assign(p, tiraInicioDoBacklog(Object.assign({}, m, p)));
    return { ok: true, patch: p, msg: 'Movida para ' + rotulo(destino) + '.' };
  }

  /** O nome que entra como dono ao comecar sem responsavel (`assumiu`, dev.html). */
  function assumeAoComecar(m, destino, c) {
    return ETAPAS_DO_DEV.indexOf(destino) >= 0 && !txt((m || {}).dev) && txt((c || {}).quem) ? txt(c.quem) : '';
  }

  /** VALIDAR E FECHAR — o selo de quem validou (`valDecidir(true)`). */
  function validar(m, a, c) {
    if (etapa(m) !== 'validacao') return falha('Só se valida o que está em Validação PM/PO.');
    if (ehEpico(m)) return moverEpico(m, 'concluido', c);
    if (!(Number(m.horas_realizadas) > 0)) {
      return falha('Esta entrega está sem horas de desenvolvimento. Preencha as horas antes de aprovar.', 'horas');
    }
    var sp = faltaAssinatura(m, c);
    if (sp) return falha(sp, '');
    /* APROVAR E CONCLUIR, e concluir exige sprint (`valDecidir`, 02/11/2026) —
       a mesma `SPRINTPO.travaDeAlocacao` do arraste; o servidor recusa igual. */
    var SP = mod(c, 'SPRINTPO');
    var semSprint = !(SP && SP.doPO(m)) && !txt(m.sprint_po) && !(SP && SP.livreDeSprint && SP.livreDeSprint(m));
    var ta = SP ? SP.travaDeAlocacao(m, etapa(m), 'concluido', c.hoje, { produto: !!c.dono }) : null;
    if (ta && ta.trava) return falha('Concluir sem sprint é do time de produto. Peça à área de produto para concluir, ou para incluir a demanda numa sprint.', 'sprint');
    if (gestoSemDev(m, 'concluido', m.dev, m.sprint_po, c)) {
      return falha('Esta entrega está sem responsável. Escolha o desenvolvedor antes de aprovar — sem ele a entrega não entra em nenhum relatório por pessoa.', 'dev');
    }
    var selo = { validado_em: c.agora, validado_por: txt(c.quem) || 'admin', validacao_obs: '', concluido_sem_sprint: semSprint };
    /* SEM VALIDACAO DA AREA (22/12/2026): so homologacao — conclui sem producao,
       sem Release. O servidor recusa a Release para este card. */
    var HOv = mod(c, 'HOMOLOGACAO');
    if (HOv && HOv.semValidacaoDaArea && HOv.semValidacaoDaArea(m)) {
      return { ok: true, msg: 'Concluída sem produção: subiu sem a validação da área.', patch: Object.assign({
        status_planejamento: 'concluido', status: 'concluida', concluido_em: String(c.agora).slice(0, 10) }, selo) };
    }
    if (vaiDiretoAoConcluido(m)) {
      return { ok: true, msg: 'Entrega aprovada — demanda concluída.', patch: Object.assign({
        status_planejamento: 'concluido', status: 'concluida', concluido_em: String(c.agora).slice(0, 10) }, selo) };
    }
    return { ok: true, msg: 'Entrega aprovada — foi para o Release. Conclui sozinha quando o código chegar à main.', patch: Object.assign({
      status_planejamento: 'release', status: 'iniciada' }, selo) };
  }

  /* APROVAR LEVA AO RELEASE (11/12/2026), e o Release conclui sozinho quando o
     codigo chega a main (`conferirReleases` no Worker). Vai direto ao Concluido
     o que nao espera a main: Dados/BI (sem git), a justificativa aprovada (sem
     codigo) e o que ja tem a main comprovada (ou a marca de producao). */
  /* POR ENQUANTO (11/12/2026): "aprovar PMPO manda pra concluido, ainda nao
     manda pra release". A etapa fica no quadro, mas o Aprovar conclui; para
     voltar a mandar ao Release, ligue aqui e no Worker (`TRAVA_RELEASE_LIGADA`)
     e no admin.html.
     LIGADO EM 22/12/2026: "apos validacao PM/PO precisa ir para Release apenas o
     que nao estiver em producao" (e `TRAVA_RELEASE_LIGADA` no Worker). */
  var RELEASE_NO_APROVAR = true;
  function vaiDiretoAoConcluido(m) {
    if (!RELEASE_NO_APROVAR) return true;
    var pr = (m && m.git_prova) || {};
    return !!(m && (m.dados_bi === true || m.epico === true || m.em_producao || pr.main_em ||
                    (m.git_justificativa && m.git_justificativa.status === 'aprovada')));
  }

  /** DEVOLVER COM MOTIVO (`valDecidir(false)`): volta para Planejado. */
  function devolver(m, a, c) {
    if (etapa(m) !== 'validacao') return falha('Só se devolve o que está em Validação PM/PO.');
    var obs = txt((a || {}).obs);
    if (!obs) return falha('Explique o motivo da devolução.', 'obs');
    // Na esteira de QA o servidor pede o motivo em `qa_motivo`, com pelo menos 10 caracteres.
    var esteira = esteiraVale(m, c);
    if (esteira && obs.length < 10) return falha('Diga o motivo da devolução (pelo menos 10 caracteres): é o que o dev lê.', 'obs');
    var DV = mod(c, 'DEVOLUCAO');
    var volta = (DV && DV.ETAPA_AO_DEVOLVER) || 'planejado';
    var pv = {
      status_planejamento: volta, status: STATUS_ADMIN[volta] || 'estimada', concluido_em: '',
      validacao_obs: obs, validado_em: '', validado_por: '' };
    if (esteira) pv.qa_motivo = obs;
    return { ok: true, msg: 'Devolvida ao dev — voltou para ' + rotulo(volta) + '.', patch: pv };
  }

  /** REGISTRAR A HOMOLOGACAO — grava o registro, SEM mover a demanda. */
  /* O ACEITE DO SOLICITANTE (11/12/2026): o registro e o mesmo `homologacao`
     de sempre, agora com QUEM REGISTROU (`por`, da sessao) e a evidencia
     (`obs`). O PM/PO e o Release pedem o aceite — tambem no servidor. */
  function homologar(m, a, c) {
    if (etapa(m) !== 'validacao_area') return falha('O aceite do solicitante se registra na Validação da área.');
    var HO = mod(c, 'HOMOLOGACAO');
    if (HO && HO.registro(m)) return falha('O aceite desta demanda já foi registrado.');
    var quem = txt((a || {}).quem);
    if (!quem) return falha('Informe quem aceitou a entrega (o solicitante).', 'quem');
    return { ok: true, msg: 'Aceite registrado — já pode seguir para o PM/PO.', patch: {
      homologacao: { quem: quem.slice(0, 120), em: c.agora, ok: true, obs: txt((a || {}).obs).slice(0, 300),
                     por: txt(c.quem).slice(0, 120) } } };
  }

  /** REPLANEJAR O PRAZO — a entrega nova. So o PM/PO (ver o cabecalho). */
  function replanejar(m, a, c) {
    if (ehDev(c) || txt((c || {}).papel) !== 'admin') return falha('Replanejar o prazo é do PM/PO.');
    if (['concluido', 'negada'].indexOf(etapa(m)) >= 0) return falha('Demanda encerrada não tem prazo a replanejar.');
    var nova = txt((a || {}).entrega);
    if (!ehData(nova)) return falha('Informe a nova data de entrega.', 'entrega');
    if (nova === txt(m.entrega)) return falha('A entrega já é ' + nova.split('-').reverse().join('/') + '.', 'entrega');
    if (ehData(m.inicio) && nova < m.inicio) return falha('A entrega não pode ser antes do início (' + String(m.inicio).split('-').reverse().join('/') + ').', 'entrega');
    return { ok: true, patch: { entrega: nova }, msg: 'Prazo replanejado para ' + nova.split('-').reverse().join('/') + '.' };
  }

  var CAMPOS_PAUSA = ['pausado_em', 'pausa_motivo', 'pausa_por', 'pausa_aprovada_por', 'pausa_aprovada_em', 'pausa_pedido', 'pausa_terceiro'];
  function camposDe(obj, lista) {
    var p = {};
    lista.forEach(function (k) { p[k] = obj[k] === undefined ? null : obj[k]; });
    return p;
  }
  function viaPausa(m, fn, campos, msg) {
    var x = copia(m);
    var r = fn(x);
    if (!r.ok) return falha(r.erro, 'motivo');
    return { ok: true, patch: camposDe(x, campos), msg: typeof msg === 'function' ? msg(r) : msg };
  }
  function semPausa() { return falha('pausa.js não carregado'); }
  function encerrada(m) { return ['concluido', 'negada'].indexOf(etapa(m)) >= 0; }

  /** O TERCEIRO QUE VEIO DA CAIXA (`terceiro`, `contato`, `retorno`), com a
   *  grafia que a base ja usa para aquele nome (pausa.js, `grafiaDe`): "banco x"
   *  digitado vira o "Banco X" de sempre, e o relatorio nao o parte em dois. */
  function terceiroDoForm(a, c) {
    var P = mod(c, 'PAUSA');
    var nomeT = txt((a || {}).terceiro);
    if (!nomeT) return null;
    return { nome: P && P.grafiaDe ? P.grafiaDe(nomeT, ((c && c.D) || {}).melhorias) : nomeT,
             contato: txt((a || {}).contato), retorno: txt((a || {}).retorno) };
  }

  /** O PM/PO PAUSA DIRETO (`pausaIniciar`). */
  function pausar(m, a, c) {
    var P = mod(c, 'PAUSA');
    if (!P) return semPausa();
    if (!P.podeAprovar(c.papel)) return falha('Pausar depende de um PM/PO: use "Pedir pausa".');
    if (encerrada(m)) return falha('Concluída ou negada não se pausa: não há prazo correndo.');
    return viaPausa(m, function (x) { return P.pausarComoAdm(x, (a || {}).motivo, c.quem, c.hoje, terceiroDoForm(a, c)); }, CAMPOS_PAUSA,
      function () { var t = terceiroDoForm(a, c); return t && t.nome ? 'Demanda pausada, aguardando ' + t.nome + '.' : 'Demanda pausada.'; });
  }
  /** O DEV PEDE (`devPausaIniciar`). */
  function pedirPausa(m, a, c) {
    var P = mod(c, 'PAUSA');
    if (!P) return semPausa();
    if (encerrada(m)) return falha('Concluída ou negada não se pausa: não há prazo correndo.');
    return viaPausa(m, function (x) { return P.pedir(x, (a || {}).motivo, c.quem, c.hoje, terceiroDoForm(a, c)); }, ['pausa_pedido'], 'Pedido enviado ao PM/PO.');
  }
  /** O DEV DESISTE do proprio pedido (`devPausaDesistir`). */
  function desistirPausa(m, a, c) {
    var P = mod(c, 'PAUSA');
    if (!P) return semPausa();
    return viaPausa(m, function (x) { return P.desistir(x); }, ['pausa_pedido'], 'Pedido cancelado.');
  }
  /** O PM/PO APROVA, valendo desde a data DO PEDIDO (`pausaAprovar`). */
  function aprovarPausa(m, a, c) {
    var P = mod(c, 'PAUSA');
    if (!P) return semPausa();
    if (!P.podeAprovar(c.papel)) return falha('Só o PM/PO aprova a pausa.');
    return viaPausa(m, function (x) { return P.aprovar(x, c.quem, c.hoje); }, CAMPOS_PAUSA, function (r) {
      return 'Pausa aprovada, desde ' + String(r.desde).split('-').reverse().join('/') + '.';
    });
  }
  /** O PM/PO RECUSA, com motivo (`pausaRecusar`). */
  function recusarPausa(m, a, c) {
    var P = mod(c, 'PAUSA');
    if (!P) return semPausa();
    if (!P.podeAprovar(c.papel)) return falha('Só o PM/PO responde o pedido de pausa.');
    return viaPausa(m, function (x) { return P.recusar(x, c.quem, (a || {}).motivo, c.hoje); }, ['pausa_recusas', 'pausa_pedido'], 'Pedido de pausa recusado.');
  }

  /* RETOMAR — COPIA DE `aplicarRetomada` (admin.html, igual no dev.html): os
     dias parados empurram a entrega e vao para o historico da pausa. */
  function retomar(m, a, c) {
    var P = mod(c, 'PAUSA');
    if (!P) return semPausa();
    if (!P.estaPausada(m)) return falha('A demanda não está pausada.');
    var dias = P.diasEntre(m.pausado_em, c.hoje);
    var entrega = m.entrega || '';
    if (ehData(entrega) && dias > 0) {
      var q = entrega.split('-');
      var d = new Date(Date.UTC(+q[0], +q[1] - 1, +q[2] + dias));
      entrega = d.toISOString().slice(0, 10);
    }
    var terc = P.terceiroDe(m.pausa_terceiro);
    var hist = (Array.isArray(m.pausa_historico) ? m.pausa_historico : []).concat([Object.assign({
      de: m.pausado_em, ate: c.hoje, dias: dias, motivo: m.pausa_motivo || '' }, terc ? { terceiro: terc } : {})]);
    return { ok: true, dias: dias, msg: 'Retomada. Entrega empurrada em ' + dias + (dias === 1 ? ' dia' : ' dias') + '.', patch: {
      pausado_em: '', pausa_motivo: '', pausa_por: '', pausa_terceiro: null, entrega: entrega,
      pausa_dias: (Number(m.pausa_dias) || 0) + dias, pausa_historico: hist } };
  }

  /** NEGAR, com o motivo (o campo `motivo_negacao` do formulario do admin). */
  /* NEGAR E DO TIME DE PRODUTO (22/12/2026): "ajuste o botao Negar acima do
     card - para uso apenas para o time de Produto". A marca Area de produto da
     conta; sem conta na tela (`c.eu` vazio, as telas antigas) vale o papel. */
  function podeNegar(c) { return !(c && c.eu) || !!c.eu.area_produto; }
  function negar(m, a, c) {
    if (ehDev(c)) return falha('Negar é do PM/PO ou do analista de requisitos.');
    if (!podeNegar(c)) return falha('Negar é do time de produto (marca Área de produto na conta).');
    if (etapa(m) === 'negada') return falha('A demanda já está negada.');
    var motivo = txt((a || {}).motivo);
    if (!motivo) return falha('Informe o motivo da negativa.', 'motivo');
    var p = { status_planejamento: 'negada', status: 'negada', motivo_negacao: motivo };
    Object.assign(p, marcaConclusao(m, 'negada', c.hoje));
    return { ok: true, patch: p, msg: 'Demanda negada.' };
  }

  /** Para onde o dev pode entregar daqui, pela regra da homologacao. */
  function destinosDeEntrega(m, c) {
    var HO = mod(c, 'HOMOLOGACAO');
    var col = etapa(m);
    /* NA ESTEIRA DE QA (EP-035) o dev entrega so pelo caminho do tipo, e so de
       Em andamento: dali em diante quem move e o QA ou o PM/PO. Oferecer a area
       a uma evolucao fazia o servidor devolver a etapa (AX-1000, 22/12/2026). */
    if (esteiraVale(m, c)) {
      if (col !== 'em_andamento') return [];
      var dq = destinoEntregaQa(m, c);
      var xq = Object.assign({}, m, { solicitante: m.solicitante || 'x' });
      // O spike vai ao PM/PO sem validacao (`entrandoSemHomologacao` do Worker, EP-035).
      return dq === 'analise_qa' || caminhoQa(m) === 'spike' || !(HO && HO.barra(xq, dq, c.hoje)) ? [dq] : [];
    }
    var opcoes = col === 'em_andamento' ? ['validacao_area', 'validacao'] : col === 'validacao_area' ? ['validacao'] : [];
    return opcoes.filter(function (d) {
      var x = Object.assign({}, m, { solicitante: m.solicitante || 'x' });
      return !(HO && HO.barra(x, d, c.hoje));
    });
  }

  /** ENTREGAR (dev): `a` = { destino, horas, implementacao, resumo }.
   *  As exigencias do `saveStatus`: horas sempre; o texto do que foi
   *  implementado na ida ao PM/PO. */
  function entregar(m, a, c) {
    a = a || {};
    if (ehEpico(m)) return falha('O épico não é entregue: quem entrega são as subtasks.');
    var col = etapa(m);
    var destino = txt(a.destino);
    var naEsteira = esteiraVale(m, c);
    if (naEsteira) {
      if (col !== 'em_andamento') return falha('Na esteira de QA o dev entrega de Em andamento; daqui em diante quem move é o QA ou o PM/PO.');
      if (destino !== destinoEntregaQa(m, c)) return falha('Na esteira de QA esta demanda segue para ' + rotulo(destinoEntregaQa(m, c)) + '.', 'destino');
    } else {
      if (['em_andamento', 'validacao_area'].indexOf(col) < 0) return falha('Só se entrega o que está Em Andamento ou na Validação da área.');
      if (['validacao_area', 'validacao'].indexOf(destino) < 0 || destino === col) return falha('Escolha para onde entregar.', 'destino');
    }
    var horas = parseFloat(a.horas);
    if (!horas || horas <= 0) {
      return falha(destino === 'validacao_area' ? 'Informe as horas trabalhadas para mandar à Validação da área.' :
                   destino === 'analise_qa' ? 'Informe as horas trabalhadas para mandar à Análise QA.' : 'Informe as horas de desenvolvimento.', 'horas');
    }
    var impl = txt(a.implementacao);
    if (destino === 'validacao' && !impl) return falha('Descreva o que foi implementado — o PM/PO valida por este texto.', 'implementacao');
    /* E O TEXTO TAMBEM NA AREA (`saveStatus`, 02/11/2026): vencidos os 5 dias
       uteis, a demanda vai sozinha para o PM/PO — o que ele le entra aqui. */
    if (destino === 'validacao_area' && !impl) return falha('Descreva o que foi implementado — a área e o PM/PO validam por este texto.', 'implementacao');
    // Na Analise QA tambem (`entrandoEmValidacaoSemEntrega` do Worker): o QA testa por este texto.
    if (destino === 'analise_qa' && !impl) return falha('Descreva o que foi implementado — o QA testa por este texto.', 'implementacao');
    // E o resumo (29/12/2026, `faltaTextoParaQa` do Worker).
    if (destino === 'analise_qa' && !txt(a.resumo)) return falha('Escreva o resumo da entrega — sem ele a demanda não vai à Análise QA.', 'resumo');
    var VI = mod(c, 'VINCULO');
    /* A DEPENDENCIA BARRA O PM/PO, E NAO A AREA (10/12/2026, `checkDepBlock`). */
    if (destino === 'validacao' && VI && VI.abertos(c.lista || [], m.id).length) {
      return falha('Conclua a dependência antes de avançar: "' + (VI.abertos(c.lista || [], m.id)[0].titulo || '') + '".');
    }
    var HO = mod(c, 'HOMOLOGACAO');
    var semHomolog = naEsteira && caminhoQa(m) === 'spike';
    var hb = HO && !semHomolog ? HO.barra(m, destino, c.hoje) : null;
    if (hb) return falha(hb.motivo, hb.campo === 'etapa' ? 'destino' : hb.campo);
    var SP = mod(c, 'SPRINTPO');
    var ta = SP ? SP.travaDeAlocacao(m, col, destino, c.hoje, { produto: !!c.dono }) : null;
    if (ta && ta.trava) return falha(ta.motivo, '');
    var st = ehDev(c) ? STATUS_DEV[destino] : (STATUS_ADMIN[destino] || m.status);
    var p = { status_planejamento: destino, status: st, horas_realizadas: horas };
    var ent = carimboDeEntrega(m, destino, c.agora);
    if (ent) p.entregue_em = ent;
    if (impl) p.implementacao = impl;
    if (txt(a.resumo)) p.resumo_entrega = txt(a.resumo);
    return { ok: true, patch: p, msg: destino === 'validacao' ? 'Entregue para validação do PM/PO.' :
             destino === 'analise_qa' ? 'Entregue para a Análise QA.' : 'Entregue para a Validação da área.' };
  }

  /* O CASO DE USO DE "EM APROVACAO DE REQUISITOS" — COPIA DE `cuMarcar`
     (admin.html), devolvendo o `caso_uso` em vez de guardar no card. `a` =
     { status: enviado|aprovado|ajustes, texto, resposta }. Ao marcar ENVIADO,
     o texto que foi para o usuario fica guardado: o que se aprova e o que se
     enviou. O caso de uso e do PM/PO — o `dev-publish` devolve o do servidor. */
  function casoUso(m, a, c) {
    a = a || {};
    if (txt((c || {}).papel) !== 'admin') return falha('O caso de uso é do PM/PO: é ele quem envia ao usuário e registra a resposta.');
    var st = txt(a.status);
    if (['enviado', 'aprovado', 'ajustes'].indexOf(st) < 0) return falha('Situação do caso de uso desconhecida: ' + st + '.');
    var base = Object.assign({ status: 'a_enviar', gerado_em: '' }, copia(m.caso_uso && typeof m.caso_uso === 'object' ? m.caso_uso : {}));
    var quem = txt(c.quem) || 'PM/PO';
    if (st === 'enviado') {
      if (!txt(a.texto)) return falha('O texto do caso de uso está vazio: gere de novo antes de enviar.', 'texto');
      Object.assign(base, { status: 'enviado', texto: String(a.texto), enviado_em: c.agora, enviado_por: quem });
    } else {
      var resp = txt(a.resposta);
      if (!resp) return falha(st === 'ajustes' ? 'Diga o que o usuário pediu para ajustar.' : 'Diga quem aprovou (o nome do usuário).', 'resposta');
      if (!base.texto) base.texto = String(a.texto || '');
      Object.assign(base, { status: st, respondido_em: c.agora,
                            respondido_por: st === 'aprovado' ? resp : (m.solicitante || ''),
                            resposta: st === 'ajustes' ? resp : '' });
    }
    var MSG = { enviado: 'Caso de uso marcado como enviado.', aprovado: 'Requisitos aprovados pelo usuário.', ajustes: 'Pedido de ajustes registrado.' };
    return { ok: true, patch: { caso_uso: base }, msg: MSG[st] };
  }

  /* MESCLAR — COPIA DE `mescConfirmar`/`mescDesfazer` (admin.html). Duas
     pessoas pediram a mesma coisa: a outra demanda entra nesta e sai do fluxo,
     SEM ser apagada (quem pediu, quando e os anexos seguem dentro da
     principal). O patch e da ABSORVIDA, e nao desta: `{ id, patch }`. As
     mesmas exclusoes da busca do admin (`mescBuscar`): nem a propria, nem a ja
     mesclada, nem a que ja absorveu outras. */
  function mescladasDe(lista, id) {
    return (lista || []).filter(function (x) { return x && txt(x.mesclado_em) === txt(id) && txt(id); });
  }
  function podeAbsorver(principal, x, lista) {
    return !!x && x.id !== principal.id && !txt(x.mesclado_em) && !mescladasDe(lista, x.id).length;
  }
  /** As candidatas a entrar nesta, pelo termo (`mescBuscar`: codigo ou titulo, sem acento e sem caixa). */
  function candidatasMescla(principal, termo, lista) {
    var n = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); };
    var t = n(txt(termo));
    if (t.length < 2) return [];
    return (lista || []).filter(function (x) { return podeAbsorver(principal, x, lista); })
      .filter(function (x) { return n(x.codigo).indexOf(t) >= 0 || n(x.titulo).indexOf(t) >= 0; });
  }
  function mesclar(m, a, c) {
    if (ehDev(c)) return falha('Mesclar é do PM/PO ou do analista de requisitos.');
    if (!m || !m.id) return falha('Salve a demanda antes de mesclar.');
    if (txt(m.mesclado_em)) return falha('Esta demanda já foi mesclada em outra: abra a principal.');
    var lista = (c && c.lista) || [];
    var f = (a || {}).filha;
    if (!f) return falha('Escolha a demanda que será absorvida.', 'filha');
    if (!podeAbsorver(m, f, lista)) {
      return falha(f.id === m.id ? 'Uma demanda não se mescla nela mesma.'
        : txt(f.mesclado_em) ? '"' + (f.codigo || f.titulo) + '" já está mesclada em outra.'
        : '"' + (f.codigo || f.titulo) + '" já absorveu outras demandas: mescle as dela antes.', 'filha');
    }
    return { ok: true, id: f.id, msg: (f.codigo || '') + ' mesclada em ' + (m.codigo || '') + '.', patch: {
      mesclado_em: m.id, mesclado_data: c.agora, mesclado_por: txt(c.quem) || 'admin', oculto: true } };
  }
  function separar(m, a, c) {
    if (ehDev(c)) return falha('Separar é do PM/PO ou do analista de requisitos.');
    if (!m || !txt(m.mesclado_em)) return falha('Esta demanda não está mesclada.');
    return { ok: true, id: m.id, msg: 'Demanda separada e de volta ao fluxo.', patch: {
      mesclado_em: '', mesclado_data: '', mesclado_por: '', oculto: false } };
  }

  /* EXCLUIR (`deleteMelhoria` + `kbExcluir`, admin.html). So o PM/PO: o
     admin.html e a rota `publish` sao do papel admin. Excluir nao e um campo:
     o admin publica a base SEM a demanda (`_deletedIds`). Aqui a regra
     devolve `excluir` (o id que sai), e `semADemanda` tira ela da base fresca
     na hora de gravar. */
  function excluir(m, a, c) {
    if (txt((c || {}).papel) !== 'admin') return falha('Só o PM/PO exclui demandas.');
    if (!m || !m.id) return falha('Demanda não encontrada.');
    return { ok: true, excluir: m.id, patch: {}, msg: 'Demanda removida.' };
  }
  /** A base sem a demanda `id` (puro). `achou` diz se ela ainda estava la. */
  function semADemanda(base, id) {
    var lista = ((base || {}).melhorias || []);
    var fica = lista.filter(function (m) { return !m || m.id !== id; });
    return { base: Object.assign({}, base, { melhorias: fica }), achou: fica.length !== lista.length };
  }

  /* O SELETOR "MOVER PARA" — as etapas que as telas antigas oferecem a cada
     perfil, num lugar so: o `m-status` do editor do admin (todas, Negada
     inclusive) e o `ms-status` do painel do dev (`ETAPAS_DO_DEV`; nada quando
     a demanda esta com o PM/PO, a barreira do `saveStatus`). `via` diz que
     gesto grava: `mover`; `entregar`, que pede as horas e o texto, como o
     select do dev pede ao escolher uma validacao; ou `negar`, com o motivo
     (o `field-negada` do admin). A entrega so sai de Em andamento ou da area,
     que e o que a regra `entregar` aceita. */
  var ROTULO_DO_DEV = { em_andamento: 'Em Andamento', analise_qa: 'Entregar para o QA', validacao_area: 'Mandar para a área conferir', validacao: 'Entregar para validação' };
  function etapasDoSeletor(m, c) {
    var papel = txt((c || {}).papel);
    var atual = etapa(m);
    if (papel === 'admin' || papel === 'analista') {
      // A Analise QA so e destino com a esteira de QA ligada no servidor (EP-035).
      var qaLigada = !!((c || {}).eu && c.eu.esteira_qa);
      return ETAPAS_VALIDAS.filter(function (e) { return e !== atual && (ETAPAS_SO_COM_QA.indexOf(e) < 0 || qaLigada) && (e !== 'negada' || podeNegar(c)); })
        .map(function (e) { return { v: e, r: rotulo(e), via: e === 'negada' ? 'negar' : 'mover' }; });
    }
    if (!ehDev(c) || !m || ehEpico(m)) return [];
    if (['validacao', 'release', 'concluido', 'negada'].indexOf(atual) >= 0 || soLeitura(m, c)) return [];
    var entrega = destinosDeEntrega(m, c);
    return ['em_andamento', 'analise_qa', 'validacao_area', 'validacao'].filter(function (e) {
      return e !== atual && (e === 'em_andamento' ? !voltaDoDev(m, e, c) : entrega.indexOf(e) >= 0);
    }).map(function (e) { return { v: e, r: ROTULO_DO_DEV[e], via: e === 'em_andamento' ? 'mover' : 'entregar' }; });
  }

  /* AS HORAS QUE A ENTREGA PROPOE (`msSubAplicaTotal`, dev.html): com hora
     lancada em algum passo, a soma das subtarefas; sem nenhuma, o campo de
     sempre. `n` e quantos passos tem hora (a nota "Somado de N passos"). */
  function horasDaEntrega(m, c) {
    var S = mod(c, 'SUBTAREFA');
    var l = S ? S.lista(m) : [];
    var tot = S ? S.horasTotal(l) : null;
    if (tot === null || tot === undefined) return { horas: (m && m.horas_realizadas) || '', somado: false, n: 0 };
    return { horas: tot, somado: true, n: l.filter(function (x) { return String((x || {}).horas || '').trim() !== ''; }).length };
  }

  /* ═══ EPICO (08/12/2026) ═══════════════════════════════════════════════
     "Implementar a possibilidade de converter uma task principal em Epico,
     mantendo o vinculo com suas respectivas subtasks." As regras do tamanho e
     do encerramento sao do `vinculo.js` (`somaEpico`, `encerraEpico`); aqui se
     decide quem converte e como o epico anda no quadro.

     CONVERTER E DO PO/PMO (`ehPO`): so a task principal (com subtask
     vinculada), fora de Concluido e Negada. O epico nao tem pontos nem horas
     proprios ("prevalecendo exclusivamente os valores das subtasks"): o patch
     os apaga, e o servidor repete a limpeza. Sai da sprint, se estiver numa:
     "o Epico nao devera ser contabilizado diretamente em nenhuma Sprint". Sprint
     fechada nao perde demanda (`SPRINTPO.retirar` recusa), e a conversao
     tambem nao passa.

     DESFAZER devolve uma task comum, sem pontos: quem pontua de novo e o Poker. */
  function ehEpico(m) { return !!m && m.epico === true; }
  function epico(m, a, c) {
    if (!ehPO(c)) return falha('Converter em épico é do PM/PO.');
    if (!m) return falha('Demanda não encontrada.');
    var VI = mod(c, 'VINCULO');
    if (ehEpico(m)) {
      if (etapa(m) === 'concluido') return falha('Épico encerrado continua épico: reabra antes de desfazer.');
      return { ok: true, patch: { epico: undefined }, msg: (m.codigo || 'A demanda') + ' voltou a ser uma task comum. A pontuação dela sai do Poker.' };
    }
    if (['concluido', 'negada'].indexOf(etapa(m)) >= 0) return falha('Só se converte em épico uma task em aberto.');
    if (txt(m.parent_id) && VI) {
      var pai = VI.paiDe(c.lista || [], m);
      if (pai && !ehEpico(pai)) return falha('Esta task está dentro de ' + (pai.codigo || 'outra') + '. Só a task principal vira épico.');
    }
    var filhas = VI ? VI.filhosDe(c.lista || [], m.id) : [];
    if (!filhas.length) return falha('Só vira épico a task principal: vincule ao menos uma subtask antes de converter.');
    var patch = { epico: true, poker_pontos: null, pontos_planejados: null, horas_realizadas: null };
    var SP = mod(c, 'SPRINTPO');
    if (SP && SP.doPO(m) && c.dono) {
      var x = copia(m);
      var r = SP.retirar(x, c.quem, c.hoje, { dados: c.D || { melhorias: c.lista || [] } });
      if (!r.ok) return falha('Não dá para converter: ' + r.erro, 'sprint');
      CAMPOS_SPRINT.forEach(function (k) { if (JSON.stringify(x[k]) !== JSON.stringify(m[k])) patch[k] = x[k] === undefined ? null : x[k]; });
    }
    return { ok: true, patch: patch,
             msg: (m.codigo || 'A demanda') + ' agora é épico: pontos e horas vêm das ' + filhas.length + (filhas.length === 1 ? ' subtask' : ' subtasks') + ', e ele não conta em sprint.' };
  }
  /* O EPICO NO QUADRO: quem move e o PM/PO, para qualquer etapa, sem sprint,
     sem dev, sem horas e sem homologacao proprios — tudo isso e das subtasks.
     Encerrar pede `VINCULO.encerraEpico`: subtask, e toda subtask numa sprint. */
  function moverEpico(m, destino, c) {
    if (!ehPO(c)) return falha('O épico é movido pelo PM/PO: o trabalho anda nas subtasks.');
    if (destino === 'concluido') {
      var VI = mod(c, 'VINCULO');
      var en = VI ? VI.encerraEpico(c.lista || [], m, mod(c, 'SPRINTPO')) : { ok: true };
      if (!en.ok) return falha(en.motivo, 'sprint');
    }
    var p = { status_planejamento: destino, status: STATUS_ADMIN[destino] || m.status };
    if (destino === 'concluido') { if (!txt(m.concluido_em)) p.concluido_em = c.hoje; }
    else if (txt(m.concluido_em)) p.concluido_em = '';
    if (m.concluido_sem_sprint) p.concluido_sem_sprint = undefined;
    Object.assign(p, tiraInicioDoBacklog(Object.assign({}, m, p)));
    return { ok: true, patch: p, msg: destino === 'concluido' ? 'Épico encerrado.' : 'Movido para ' + rotulo(destino) + '.' };
  }

  /* O DESTAQUE DA APRESENTACAO (`destaqueAlterna`, admin.html): a estrela
     liga e desliga em um clique, em qualquer etapa. E do PM/PO, como o
     admin.html. */
  function destaque(m, a, c) {
    if (txt((c || {}).papel) !== 'admin') return falha('O destaque da apresentação é do PM/PO.');
    var liga = !(m && m.destaque);
    return { ok: true, patch: { destaque: liga }, msg: liga ? 'Marcada como destaque da apresentação.' : 'Destaque removido.' };
  }

  // ══ OS GESTOS DO PAINEL DO DEV E A CONVERSA (puras) ════════════════════
  /* O QUE SO EXISTIA NO dev.html E NA mensageria.html. Cada regra e copia da
     funcao de la, devolvendo o patch em vez de mexer no `state`:

       pegar          o arraste do card da fila para Em andamento: o
                      `updateStatus` com `assumiu` (e5cace1). A marca do card e
                      o filtro "Mostrar" sao `donoDoCard` e `mostraNoPainel`,
                      copias do `renderCard` e do `getFiltered` (82bff39)
       subtarefas     `msSubParaGravar` e os editores `msSub*` do modal
       salvarEntrega  `salvarEntrega`: horas, o que foi implementado e o resumo
                      corrigidos com a demanda na Validacao do PM/PO
       referencias    `ghLinkColeta` (links-github.js) no modal do dev
       grill          `msGrillResponde`: entendi -> Planning, duvida -> Em
                      aprovacao de requisitos, com os pontos escritos
       vincular       `saveNewDep`: a quebra (vinculada, nao trava) ou a
                      dependencia (trava), nascendo no Backlog fora da sprint
       anexar         `msAddFiles` + o `anexos` do patch do modal
       mensagem       o envio da mensageria.html (`mensagem-nova` do Worker)

     `c` ganha `D` (a base), `nomes` (os nomes do dev logado) e os modulos
     PIPELINES, ETAPA, DEVNOME, GRILL, COLABORADORES e GHLINK ({ erro,
     normaliza } de links-github.js) — no Node, por `c.R`. */

  function etapaGravada(m, c) { var E = mod(c, 'ETAPA'); return E ? E.gravada(m) : etapa(m); }
  function ehMeu(m, c) {
    var DN = mod(c, 'DEVNOME');
    var nomes = (c && Array.isArray(c.nomes) && c.nomes.length) ? c.nomes : [txt((c || {}).quem)];
    return nomes.some(function (n) { return txt(n) && (DN ? DN.eDe(m, n) : txt((m || {}).dev) === txt(n)); });
  }

  /* COPIA DE `doMeuTime` (dev.html, 30/10/2026): a fila e a vitrine sao da
     mesma frente de quem olha — Dados/BI de um lado, o resto do outro.
     O FILTRO OPCIONAL "TIMES" (dev.html, 5c849fb): "criar filtro para eu
     poder visualizar demandas de outros times (BI/DADOS). Manter a
     regra padrao e filtro opcional quando necessario." `extra` (ou `c.times`)
     SOMA o time escolhido ao seu: 'dados', 'todos'; vazio e o
     padrao, so o seu time. */
  function doMeuTime(m, c, extra) {
    var PI = mod(c, 'PIPELINES');
    var eu = txt((c || {}).quem);
    if (!PI || !eu) return true;
    var perfis = ((c || {}).D || {}).devs_perfil;
    var DADOS = PI.FRENTE_DADOS;
    var souDados = PI.doDev(eu, perfis) === DADOS;
    var demDados = !!(m && m.dados_bi) || PI.daDemanda(m, perfis) === DADOS;
    if (souDados ? demDados : !demDados) return true;
    var x = extra != null ? txt(extra) : txt((c || {}).times);
    if (x === 'todos') return true;
    if (x === 'dados') return demDados;
    return false;
  }

  /* O CARD DE OUTRO TIME (`renderCard`, dev.html, 5c849fb): com o filtro Times
     ligado, o card que nao e seu nem do seu time diz de qual time e, para nao
     parecer da sua fila. '' quando o filtro esta desligado ou o card e do seu
     time; senao 'dados' ou 'dev'. */
  function timeDeOutro(m, c) {
    if (!m || !txt((c || {}).times) || ehMeu(m, c) || doMeuTime(m, c, '')) return '';
    return m.dados_bi ? 'dados' : 'dev';
  }

  /** O `doTime` do `getFiltered`: na sprint em curso sem dono, ou na vitrine. */
  function daFilaDoTime(m, c) {
    var SP = mod(c, 'SPRINTPO');
    var D = (c || {}).D || {};
    return !!(SP && (SP.naPoolDoTime(D, m) || SP.naVitrine(m, etapaGravada(m, c)))) && doMeuTime(m, c);
  }

  /* DE QUEM E O CARD, para o dev (`renderCard`, dev.html): 'meu' ("No seu
     nome"), 'outro' ("Do time · com Fulano"), 'fila' ("Fila do time · sem
     dono") ou '' — o card que o painel do dev nao mostra. */
  function donoDoCard(m, c) {
    if (!m) return '';
    if (ehMeu(m, c)) return 'meu';
    if (!daFilaDoTime(m, c)) return '';
    return txt(m.dev) ? 'outro' : 'fila';
  }

  /* O RECORTE DO PAINEL DO DEV E O FILTRO "MOSTRAR" (`getFiltered`): a
     montagem que o PO nao iniciou fica escondida; aparece o que esta no nome
     dele e a fila do time. `filtro`: '' (no meu nome + fila), 'meu', 'fila'. */
  function mostraNoPainel(m, c, filtro) {
    if (!m || txt(m.mesclado_em)) return false;
    var SP = mod(c, 'SPRINTPO');
    if (SP && SP.escondidaDoTime((c || {}).D || {}, m) && !salesOpsLivre(m, c)) return false;
    if (etapaGravada(m, c) === 'negada') return false;
    var d = donoDoCard(m, c);
    if (!d) return false;
    if (filtro === 'meu') return d === 'meu';
    if (filtro === 'fila') return d !== 'meu';
    return true;
  }

  /* O FILTRO DE SPRINT DO PAINEL DO DEV (`buildSprintSelect` e `getFiltered`,
     dev.html, 368342d): "painel dev, acessa ja olhando para sprint atual, caso
     ele queira filtrar itens de outra sprint ele usa o filtro". As opcoes sao
     as sprints das demandas no nome dele, a atual mesmo vazia (e o padrao) e
     "Fora da sprint" quando ha; `n` conta as dele. A tela escolhe a atual so
     na PRIMEIRA montagem, e o Limpar volta para ela.
     `casaSprintDoPainel`: '' e todas, '__fora__' o que o PM/PO nao repassou,
     um rotulo e a sprint do PO. */
  function sprintsDoPainel(lista, c, agora) {
    var SP = mod(c, 'SPRINTPO');
    if (!SP) return [];
    var doDev = (lista || []).filter(function (m) { return m && !m.mesclado_em && !m.oculto && ehMeu(m, c); });
    var conta = {}, fora = 0;
    doDev.forEach(function (m) {
      var s = SP.doPO(m);
      if (!s) { fora++; return; }
      conta[s] = (conta[s] || 0) + 1;
    });
    if (agora && !conta[agora]) conta[agora] = 0;
    var jan = janelaDoPainel(c);
    var naJanela = doDev.filter(function (m) { return jan.some(function (r) { return SP.naSprint(m, r); }); }).length;
    return (jan.length ? [{ v: JANELA, n: naJanela, janela: jan }] : []).concat([{ v: '', n: doDev.length }])
      .concat(Object.keys(conta).sort().map(function (s) { return { v: s, n: conta[s], agora: s === agora }; }))
      .concat(fora ? [{ v: '__fora__', n: fora }] : []);
  }
  function casaSprintDoPainel(m, c, f) {
    var SP = mod(c, 'SPRINTPO');
    if (!f || !SP) return true;
    if (f === JANELA) { var j = janelaDoPainel(c); return !j.length || j.some(function (r) { return SP.naSprint(m, r); }); }
    return f === '__fora__' ? SP.foraDaSprint(m) : SP.naSprint(m, f);
  }
  /* A JANELA DO DEV (03/12/2026): anterior (enquanto aberta), atual e proxima
     (`SPRINTPO.janelaDoDev`) — o padrao do Meu trabalho, como no painel. */
  var JANELA = '__janela__';
  function janelaDoPainel(c) {
    var SP = mod(c, 'SPRINTPO'), D = (c || {}).D || {};
    return SP && SP.janelaDoDev ? SP.janelaDoDev(D, (c || {}).hoje, D.feriados || []) : [];
  }

  /* "POR QUE NAO ESTOU VENDO?" (PRD RF-01 a RF-03, 16/11/2026). As tarefas no
     nome do dev que o Meu trabalho NAO esta mostrando, agrupadas pelo motivo.
     Nasceu de "as tarefas da S3-11 nao aparecem": o filtro escondia, e a tela
     nao dizia nada — para quem olha, filtrado e sumido eram a mesma coisa.

     `f` = os filtros DA TELA, como funcoes, para esta regra nao ter a sua copia
     deles: { sprint, mostrar, casaFiltro(m) (tipo, tema e periodo),
     noMes(m) (a concluida que entra no "Concluido no mes"), colunaDe(m) }.

     Devolve [{ motivo, rotulo, ids }], na ordem em que a tela lista:
       sprint_futura   aberta numa sprint que ainda nao comecou (rotulo = ela)
       outra_sprint    aberta numa sprint que ja comecou, nao a escolhida
       fora_da_sprint  aberta sem sprint, com uma sprint escolhida no filtro
       filtro          escondida pelo Tipo, Tema ou Periodo
       mostrar         escondida pelo "Mostrar: so a fila do time"
       concluida_fora_do_mes  concluida que passaria nos filtros, mas fora do mes
     A CONCLUIDA SO CONTA NO ULTIMO: centenas de concluidas de sprints passadas
     estao fora de qualquer sprint escolhida, e lista-las seria ruido — o
     que importa e a que o dev procura na sprint certa e nao acha. Negada,
     mesclada e oculta nao contam: nao sao trabalho. */
  var ORDEM_MOTIVOS = ['sprint_futura', 'outra_sprint', 'fora_da_sprint', 'filtro', 'mostrar', 'concluida_fora_do_mes'];
  function motivosFora(lista, c, f, hoje) {
    var SP = mod(c, 'SPRINTPO');
    var o = f || {};
    var col = typeof o.colunaDe === 'function' ? o.colunaDe : function (m) { return etapaGravada(m, c); };
    var casaFiltro = typeof o.casaFiltro === 'function' ? o.casaFiltro : function () { return true; };
    var noMes = typeof o.noMes === 'function' ? o.noMes : function () { return true; };
    var feriados = (((c || {}).D || {}).feriados) || [];
    var futura = function (s) {
      var fx = SP && SP.faixaDaSprint ? SP.faixaDaSprint(s, feriados) : null;
      return !!(fx && txt(hoje) && fx.de > txt(hoje));
    };
    var grupos = {};
    var poe = function (motivo, rotulo, m) {
      var k = motivo + '|' + rotulo;
      (grupos[k] = grupos[k] || { motivo: motivo, rotulo: rotulo, ids: [] }).ids.push(m.id);
    };
    (lista || []).forEach(function (m) {
      if (!m || !m.id || txt(m.mesclado_em) || m.oculto || !ehMeu(m, c)) return;
      if (etapaGravada(m, c) === 'negada') return;
      var mostra = o.mostrar !== 'fila';
      var naSprint = casaSprintDoPainel(m, c, o.sprint);
      var noFiltro = casaFiltro(m);
      if (col(m) === 'concluido') {
        if (mostra && naSprint && noFiltro && !noMes(m)) poe('concluida_fora_do_mes', '', m);
        return;
      }
      if (!mostra) { poe('mostrar', '', m); return; }
      if (!naSprint) {
        var s = SP ? SP.doPO(m) : '';
        if (!s) poe('fora_da_sprint', '', m);
        else poe(futura(s) ? 'sprint_futura' : 'outra_sprint', s, m);
        return;
      }
      if (!noFiltro) poe('filtro', '', m);
    });
    return Object.keys(grupos).map(function (k) { return grupos[k]; }).sort(function (a, b) {
      return ORDEM_MOTIVOS.indexOf(a.motivo) - ORDEM_MOTIVOS.indexOf(b.motivo) || (a.rotulo < b.rotulo ? -1 : a.rotulo > b.rotulo ? 1 : 0);
    });
  }

  /* ═══ OS AVISOS DO DEV (PRD RF-05 a RF-08, 16/11/2026) ════════════════════
   *
   * O que mudou no trabalho de quem olha e pede uma acao dele. DERIVADOS DA
   * BASE, e nao de uma fila de eventos: cada aviso sai de um campo que a
   * demanda ja tem, e a CHAVE e estavel (`tipo:id:carimbo`) — a mesma em
   * qualquer aparelho, que e o que deixa o "lido" valer em todos (`aviso_lido`
   * no Worker). Um aviso existe enquanto o estado que o gera existir.
   *
   *   nova            o historico registra o dev da demanda passando a ser voce,
   *                   por outra pessoa (carimbo: a data da troca)
   *   devolvida       o PM/PO devolveu com motivo e a demanda esta com voce
   *                   (carimbo: o proprio motivo, resumido — muda se ele mudar)
   *   devolvida_qa    o QA devolveu e a demanda esta com voce (carimbo: a hora da
   *                   volta, pela `qa_trilha`)
   *   pausa_aprovada  a pausa que voce pediu foi aprovada (carimbo: o dia do sim)
   *   pausa_recusada  a ultima recusa de um pedido seu (carimbo: o dia do nao)
   *   grill           o PM/PO pediu o seu parecer (carimbo: quando marcou)
   *   terceiro        o retorno prometido pelo terceiro venceu (carimbo: a data)
   *
   * So os ultimos 30 dias entram (o que tem data): sem o corte, a primeira
   * abertura despejaria meses de historico no sino. Mais novo primeiro. */
  var AVISO_DIAS = 30;
  function resumoTexto(t) {
    var s = txt(t), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 2147483647;
    return s.length + '-' + h.toString(36);
  }
  function avisosDoDev(lista, c, hoje) {
    var DN = mod(c, 'DEVNOME'), P = mod(c, 'PAUSA'), G = mod(c, 'GRILL'), DV = mod(c, 'DEVOLUCAO');
    var nomes = (c && Array.isArray(c.nomes) && c.nomes.length) ? c.nomes : [txt((c || {}).quem)];
    var meu = function (nome) { return nomes.some(function (n) { return txt(n) && (DN ? DN.eDe({ dev: nome }, n) : txt(nome) === txt(n)); }); };
    var dia = txt(hoje).slice(0, 10);
    var corte = '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(dia)) {
      var q = dia.split('-');
      corte = new Date(Date.UTC(+q[0], +q[1] - 1, +q[2] - AVISO_DIAS)).toISOString().slice(0, 10);
    }
    var recente = function (d) { var x = txt(d).slice(0, 10); return !!x && (!corte || x >= corte); };
    var out = [];
    var poe = function (tipo, m, carimbo, em) {
      out.push({ chave: tipo + ':' + m.id + ':' + carimbo, tipo: tipo, id: m.id, codigo: m.codigo || '', titulo: txt(m.titulo), em: txt(em).slice(0, 10) });
    };
    (lista || []).forEach(function (m) {
      if (!m || !m.id || txt(m.mesclado_em) || m.oculto) return;
      var minha = ehMeu(m, c);
      var e = etapaGravada(m, c);
      if (minha) {
        // A troca de dono mais recente que te pos na demanda, feita por outra pessoa.
        var hs = Array.isArray(m.historico) ? m.historico : [];
        for (var i = hs.length - 1; i >= 0; i--) {
          var h = hs[i] || {};
          var mu = (h.mudancas || []).filter(function (x) { return x && x.campo === 'dev'; })[0];
          if (!mu) continue;
          if (meu(mu.para) && !meu(mu.de) && !meu(h.quem) && recente(h.em)) poe('nova', m, txt(h.em), h.em);
          break;
        }
        if (DV && DV.houve(m) && ['planejado', 'em_andamento'].indexOf(e) >= 0) poe('devolvida', m, resumoTexto(m.validacao_obs), '');
        // Devolvida pelo QA: o motivo esta na trilha, e cada volta e um aviso novo.
        var rq = DV && DV.retorno ? DV.retorno(m) : null;
        if (rq && !(rq.de === 'validacao' && DV.houve(m)) && !meu(rq.por) && recente(rq.em)) poe('devolvida_qa', m, rq.em, rq.em);
        if (G && G.pendente(m)) { var gd = G.dados(m); poe('grill', m, gd.marcado_em || 'sim', gd.marcado_em); }
        if (P && P.retornoVencido && P.retornoVencido(m, dia)) { var t = P.terceiro(m); poe('terceiro', m, t.retorno, t.retorno); }
      }
      // A pausa e de quem PEDIU (pausa_por / pedido_por), mesmo que a demanda tenha mudado de dono.
      if (txt(m.pausado_em) && txt(m.pausa_aprovada_em) && meu(m.pausa_por) && !meu(m.pausa_aprovada_por) && recente(m.pausa_aprovada_em)) {
        poe('pausa_aprovada', m, txt(m.pausa_aprovada_em), m.pausa_aprovada_em);
      }
      var rs = Array.isArray(m.pausa_recusas) ? m.pausa_recusas.filter(Boolean) : [];
      var ur = rs[rs.length - 1];
      if (ur && meu(ur.pedido_por) && !txt(m.pausado_em) && recente(ur.em)) poe('pausa_recusada', m, txt(ur.em), ur.em);
    });
    return out.sort(function (a, b) { return b.em < a.em ? -1 : b.em > a.em ? 1 : 0; });
  }

  /* ═══ OS AVISOS DO QA (30/12/2026) ═════════════════════════════════════
   * A demanda chegou para esta conta testar (`m.qa`), nas etapas do QA
   * (`DEVOLUCAO.noQa`). SO A ENTRADA NA ANALISE QA avisa (30/12/2026):
   * "apenas para novos entrantes para Analise de QA, demais passos de QA nao
   * mandar a mensagem". Carimbo: a hora da entrada, entao voltar ao QA depois
   * de uma devolucao e outro aviso. So 7 dias: a fila antiga esta no quadro. */
  var AVISO_QA_DIAS = 7;
  function avisosDoQa(lista, c, hoje) {
    var DV = mod(c, 'DEVOLUCAO'), DN = mod(c, 'DEVNOME');
    if (!DV || !DV.noQa || !(c && c.eu && c.eu.qa)) return [];
    var nomes = (Array.isArray(c.nomes) && c.nomes.length) ? c.nomes : [txt(c.quem)];
    var q = txt(hoje).slice(0, 10).split('-');
    var corte = q.length === 3 ? new Date(Date.UTC(+q[0], +q[1] - 1, +q[2] - AVISO_QA_DIAS)).toISOString().slice(0, 10) : '';
    var out = [];
    (lista || []).forEach(function (m) {
      if (!m || !m.id || txt(m.mesclado_em) || m.oculto) return;
      if (etapaGravada(m, c) !== 'analise_qa') return;
      var a = DV.noQa(m);
      if (!a || !a.qa || !a.em || a.em.slice(0, 10) < corte) return;
      if (!nomes.some(function (n) { return txt(n) && (DN ? DN.eDe({ dev: a.qa }, n) : a.qa === txt(n)); })) return;
      out.push({ chave: 'qa_entrou:' + m.id + ':' + a.em, tipo: 'qa_entrou', id: m.id, codigo: m.codigo || '', titulo: txt(m.titulo), em: a.em.slice(0, 10) });
    });
    return out.sort(function (a, b) { return b.em < a.em ? -1 : b.em > a.em ? 1 : 0; });
  }

  /* ═══ OS AVISOS DO PRODUTO NO SINO (10/12/2026) ════════════════════════
   *
   * O canal dos avisos ao time de produto e o SINO do Axis (decisao do PO em
   * 10/12/2026; a mensageria da v2 fica desligada ate o cadastro do cliente).
   * Mesmo desenho de `avisosDoDev`: derivado da base, chave estavel, lido no
   * D1 (`aviso_lido`). So para quem decide (`c.dono`, o PM/PO), e o aviso
   * some sozinho quando o pedido e decidido.
   *
   *   pausa_pedida       pedido de pausa esperando aprovacao (carimbo: dia e
   *                      quem pediu — um pedido novo e outro aviso)
   *   justificativa_git  entrega sem codigo no git esperando o produto
   *                      (carimbo: dia e tamanho do texto)
   *
   * A Validacao PM/PO ja e um aviso agregado no sino ("N entregas aguardando
   * sua validacao") e nao se repete card a card. O que a propria pessoa pediu
   * nao vira aviso para ela. */
  function avisosDoProduto(lista, c) {
    if (!c || !c.dono) return [];
    var P = mod(c, 'PAUSA'), DN = mod(c, 'DEVNOME');
    var nomes = (Array.isArray(c.nomes) && c.nomes.length) ? c.nomes : [txt(c.quem)];
    var meu = function (nome) { return !!txt(nome) && nomes.some(function (n) { return txt(n) && (DN ? DN.eDe({ dev: nome }, n) : txt(nome) === txt(n)); }); };
    var out = [];
    var poe = function (tipo, m, carimbo, em, quem) {
      out.push({ chave: tipo + ':' + m.id + ':' + carimbo, tipo: tipo, id: m.id, codigo: m.codigo || '', titulo: txt(m.titulo), em: txt(em).slice(0, 10), quem: txt(quem) });
    };
    (lista || []).forEach(function (m) {
      if (!m || !m.id || txt(m.mesclado_em) || m.oculto) return;
      var p = P && P.pedido ? P.pedido(m) : null;
      if (p && !meu(p.por)) poe('pausa_pedida', m, p.em + '-' + resumoTexto(p.por), p.em, p.por);
      var j = m.git_justificativa;
      if (j && typeof j === 'object' && j.status === 'pendente' && !meu(j.por)) poe('justificativa_git', m, txt(j.em) + '-' + txt(j.texto).length, j.em, j.por);
    });
    return out.sort(function (a, b) { return b.em < a.em ? -1 : b.em > a.em ? 1 : 0; });
  }

  /* O ARRASTE DO CARD ENTRE COLUNAS — `kbDrop` (admin.html) e `onDragOver`
     + `onDrop` (dev.html), por perfil. `soltarEm` devolve o que o gesto faz,
     sem gravar:
       { via: 'nada' }                         a mesma coluna
       { via: 'recusa', erro, campo }          o card nao sai do lugar
       { via: 'mover' | 'entregar' | 'negar', destino }
     PM/PO (admin e analista): toda coluna recebe, e as travas sao as do
     `mover` (`travaDoMovimento`, na ordem do kbDrop), conferidas quando o
     gesto grava. Soltar em Negada pede o motivo: o app nao nega sem ele.
     Dev: so as `ETAPAS_DO_DEV`, com a frase de `COLUNAS_BLOQUEADAS_MSG` nas
     outras; a trava de sprint (que no dev.html apaga a coluna ja no
     `onDragOver`), a homologacao, a dependencia aberta (`checkDepBlock`) e,
     nas validacoes, a entrega com as horas e o texto (`openStatusModal`).
     `junto`: as etapas da coluna de destino (no painel do dev, Planejado
     reune Em aprovacao de requisitos); soltar onde o card ja esta e nada. */
  var COLUNAS_BLOQUEADAS_MSG = {
    backlog: 'O Backlog recebe o que você abre. Tirar uma demanda de andamento e devolvê-la para lá é repriorizar — fale com o PM/PO.',
    planning: 'Quem leva uma demanda para o Planning é o PM/PO — é ele que monta a pauta da reunião.',
    planejado: 'Planejar (definir data e sprint) é do PM/PO. Se a demanda não é sua para agora, fale com ele.',
    concluido: 'Quem conclui é o PM/PO, ao validar. Entregue para validação e ele fecha.'
  };
  // A dependencia aberta so barra Validacao PM/PO e Concluido (`checkDepBlock`, 10/12/2026).
  var DEP_TRAVA = ['validacao', 'release', 'concluido'];
  function travaSprintDoDev(m, destino, c) {
    var SP = mod(c, 'SPRINTPO');
    var r = SP ? SP.travaDeAlocacao(m, etapaGravada(m, c), destino, c && c.hoje) : null;
    return r && r.trava ? r.motivo : '';
  }
  /** A coluna acende para receber? (`onDragOver` do dev.html; no admin, sempre.) */
  function podeSoltar(m, destino, c) {
    if (!ehDev(c)) return true;
    if (salesOpsLivre(m, c)) return destino !== 'negada';
    var qaEntrega = destino === 'analise_qa' && destinosDeEntrega(m, c).indexOf(destino) >= 0;
    return (ETAPAS_DO_DEV.indexOf(destino) >= 0 || qaEntrega) && !voltaDoDev(m, destino, c) && !travaSprintDoDev(m, destino, c);
  }
  /** O card arrasta? O admin arrasta todos; o dev, os do painel dele. */
  function arrastavel(m, c) {
    var papel = txt((c || {}).papel);
    if (papel === 'admin' || papel === 'analista') return !!m;
    if (ehEpico(m)) return false;   // o epico e do PM/PO (`moverEpico`)
    if (salesOpsLivre(m, c)) return true;
    return ehDev(c) && mostraNoPainel(m, c, '');
  }
  function soltarEm(m, destino, c, junto) {
    destino = txt(destino);
    var ja = Array.isArray(junto) && junto.length ? junto : [destino];
    if (!m || ja.indexOf(etapaGravada(m, c)) >= 0) return { via: 'nada' };
    if (!ehDev(c)) return { via: destino === 'negada' ? 'negar' : 'mover', destino: destino };
    /* Sales Ops livre: move para qualquer coluna; nas validacoes continua
       pedindo as horas e o que foi feito, porque e a entrega que as registra. */
    if (salesOpsLivre(m, c)) {
      if (destino === 'negada') return falhaVia('Negar é do PM/PO.', '');
      var entregaL = destino === 'validacao' || destino === 'validacao_area' ||
                     (destino === 'analise_qa' && destinosDeEntrega(m, c).indexOf(destino) >= 0);
      return { via: entregaL ? 'entregar' : 'mover', destino: destino };
    }
    // A Analise QA recebe a entrega do dev na esteira de QA (EP-035).
    var qaEntregaD = destino === 'analise_qa' && destinosDeEntrega(m, c).indexOf(destino) >= 0;
    if (ETAPAS_DO_DEV.indexOf(destino) < 0 && !qaEntregaD) {
      return falhaVia(COLUNAS_BLOQUEADAS_MSG[destino] || 'Esta coluna não é movida pelo Painel Dev.', '');
    }
    var vd = voltaDoDev(m, destino, c);
    if (vd) return falhaVia(vd, '');
    var ts = travaSprintDoDev(m, destino, c);
    if (ts) return falhaVia(ts, '');
    var HO = mod(c, 'HOMOLOGACAO');
    var hb = HO ? HO.barra(m, destino, c.hoje) : null;
    if (hb) return falhaVia(hb.motivo, hb.campo === 'etapa' ? '' : hb.campo);
    var VI = mod(c, 'VINCULO');
    if (DEP_TRAVA.indexOf(destino) >= 0 && VI) {
      var abertas = VI.abertos(c.lista || [], m.id);
      if (abertas.length) return falhaVia('Conclua a dependência antes de avançar: "' + (abertas[0].titulo || '') + '"', '');
    }
    return { via: destino === 'em_andamento' ? 'mover' : 'entregar', destino: destino };
  }
  /* ENTREGUE NAO VOLTA PELA MAO DO DEV (27/12/2026): na esteira de QA, tirar da
     Analise QA ou da area e devolver, de quem cuida da etapa (`QA_QUEM_DEVOLVE`).
     A tela dizia "Movida", o servidor desfazia e o aviso mandava entregar de novo. */
  function voltaDoDev(m, destino, c) {
    if (!ehDev(c) || destino !== 'em_andamento' || salesOpsLivre(m, c) || !esteiraVale(m, c)) return '';
    var e = etapa(m);
    if (QA_ETAPAS_DA_ESTEIRA.indexOf(e) < 0) return '';
    var quem = QA_QUEM_DEVOLVE[e] === 'qa' ? 'QA' : 'PM/PO';
    return 'Esta demanda já foi entregue e está em ' + rotulo(e) + '. Para voltar a mexer nela, peça ao ' + quem + ' que devolva com o motivo.';
  }
  function falhaVia(erro, campo) { var f = falha(erro, campo); f.via = 'recusa'; return f; }

  /* A DEMANDA DE OUTRA PESSOA ABRE EM LEITURA (`msModoLeitura`, dev.html): o
     dev mexe no que esta no nome dele ou no que ainda nao tem dono. */
  function soLeitura(m, c) {
    if (!ehDev(c) || !txt((m || {}).dev) || ehMeu(m, c) || salesOpsLivre(m, c)) return null;
    return falha('Demanda de ' + txt(m.dev) + ' — aberta para leitura.');
  }

  /** PEGAR DA FILA: comecar a demanda sem dono, com o nome de quem pegou. */
  function pegar(m, a, c) {
    if (!ehDev(c)) return falha('Pegar da fila é do dev; o PM/PO escolhe o responsável no formulário.');
    if (txt(m.dev)) return falha('"' + (m.codigo || m.titulo) + '" já está com ' + txt(m.dev) + '.');
    if (ETAPAS_DO_DEV.concat(['concluido', 'negada']).indexOf(etapa(m)) >= 0) {
      return falha('Só se pega da fila o que ainda não começou.');
    }
    return mover(m, { destino: 'em_andamento' }, c);
  }

  /* AS SUBTAREFAS EM EDICAO — COPIA DOS `msSub*` (dev.html), devolvendo a lista
     nova em vez de mexer em `_msSubs`. `hoje` e o `hojeISOdev` (dia local). */
  var MAX_SUB = 140;
  var SUB = {
    adiciona: function (l) { return copia(l || []).concat([{ titulo: '', data: '', feita: false }]); },
    marca: function (l, i, valor, hoje) {
      var x = copia(l || []);
      if (!x[i]) return x;
      x[i].feita = !!valor;
      if (valor && !x[i].data) x[i].data = hoje;
      return x;
    },
    texto: function (l, i, valor) {
      var x = copia(l || []);
      if (x[i]) x[i].titulo = String(valor || '').slice(0, MAX_SUB);
      return x;
    },
    data: function (l, i, valor, qual) {
      var x = copia(l || []);
      if (!x[i]) return x;
      var d = String(valor || '').slice(0, 10);
      if (qual === 'inicio') x[i].inicio = d;
      else { x[i].fim = d; x[i].data = d; }
      return x;
    },
    horas: function (l, i, v) {
      var x = copia(l || []);
      if (x[i]) x[i].horas = String(v);
      return x;
    },
    remove: function (l, i) { var x = copia(l || []); x.splice(i, 1); return x; },
    /** `msSubParaGravar`: sem as vazias, no maximo 30, horas so com numero. */
    paraGravar: function (l) {
      return (l || [])
        .filter(function (x) { return String((x || {}).titulo || '').trim(); })
        .slice(0, 30)
        .map(function (x) {
          var o = { titulo: x.titulo.trim(), data: x.data || '', feita: !!x.feita };
          var h = Number(x.horas);
          if (String(x.horas || '').trim() !== '' && isFinite(h) && h >= 0) o.horas = h;
          return o;
        });
    }
  };

  /** SALVAR AS SUBTAREFAS. `a` = { lista } (a lista em edicao). */
  function subtarefas(m, a, c) {
    if (!ehDev(c) && !ehPO(c)) return falha('As subtarefas são do dev e do PM/PO.');
    var l = soLeitura(m, c);
    if (l) return l;
    if (['validacao', 'release', 'concluido', 'negada'].indexOf(etapa(m)) >= 0) return falha('Esta demanda está com o PM/PO e não pode ser alterada aqui.');
    return { ok: true, patch: { subtarefas: SUB.paraGravar((a || {}).lista || []) }, msg: 'Subtarefas salvas.' };
  }

  /** CORRIGIR A ENTREGA (`salvarEntrega`): sem mexer na etapa. */
  function salvarEntrega(m, a, c) {
    a = a || {};
    if (etapa(m) === 'concluido') return falha('Demanda concluída e validada: não há mais o que alterar.');
    var l = soLeitura(m, c);
    if (l) return l;
    var horas = parseFloat(a.horas);
    if (!horas || horas <= 0) return falha('Informe as horas de desenvolvimento.', 'horas');
    var impl = txt(a.implementacao);
    if (!impl) return falha('Descreva o que foi implementado — o PM/PO valida por este texto.', 'implementacao');
    var resumo = txt(a.resumo);
    if (!resumo) return falha('Escreva o resumo da entrega — é ele que vai para o relatório e a apresentação.', 'resumo');
    return { ok: true, msg: 'Texto da entrega salvo. A demanda segue com o PM/PO.',
             patch: { horas_realizadas: horas, implementacao: impl, resumo_entrega: resumo } };
  }

  /* AS REFERENCIAS NO GITHUB (`ghLinkColeta`): o numero com o repositorio
     vira a URL; a recusa e a frase do `ghLinkErro`. Os tres campos vao sempre,
     como no modal do dev. `a` = { repo, issue, pr, milestone }. */
  function referencias(m, a, c) {
    a = a || {};
    var GH = mod(c, 'GHLINK') || (raiz.ghLinkErro ? { erro: raiz.ghLinkErro, normaliza: raiz.ghLinkNormaliza } : null);
    if (!GH) return falha('links-github.js não carregado');
    if (txt(c.papel) === 'consulta') return falha('Seu perfil é só de leitura.');
    if (etapa(m) === 'concluido' && ehDev(c)) return falha('Concluída e validada: não há mais o que alterar por aqui.');
    var l = soLeitura(m, c);
    if (l) return l;
    var repo = txt(a.repo);
    var p = {};
    var tipos = ['issue', 'pr', 'milestone'];
    for (var i = 0; i < tipos.length; i++) {
      var t = tipos[i];
      var msg = GH.erro(t, a[t], repo);
      if (msg) return falha(msg, /Escolha o repositório/.test(msg) ? 'repo' : t);
      p['link_' + t] = GH.normaliza(t, a[t], repo);
    }
    return { ok: true, patch: p, msg: 'Referências do GitHub salvas.' };
  }

  /** O PARECER DO GRILL (`msGrillResponde`). `a` = { veredito: ok|duvida, pontos (texto, uma por linha) }. */
  function grill(m, a, c) {
    a = a || {};
    var G = mod(c, 'GRILL');
    if (!G) return falha('grill.js não carregado');
    if (!ehDev(c)) return falha('O parecer do Grill é do dev: o PM/PO pede, o time responde.');
    var l = soLeitura(m, c);
    if (l) return l;
    if (G.estado(m) !== 'pendente') return falha('Esta demanda não espera parecer do Grill.');
    /* MAIS ESTRITO QUE O dev.html, de proposito: la o modal aceita responder o
       Grill de uma demanda concluida (ha marcas antigas pendentes na base), e o
       veredito a levaria de volta ao Planning. */
    if (encerrada(m)) return falha('Concluída ou negada não volta ao planejamento pelo Grill.');
    var veredito = txt(a.veredito);
    var pontos = String(a.pontos || '').split('\n').map(function (t) { return t.trim(); }).filter(Boolean);
    if (veredito === 'duvida' && !pontos.length) return falha('Escreva pelo menos uma dúvida — é ela que vai com a demanda.', 'pontos');
    var alvo = { grill: copia(m.grill || {}) };
    var destino = G.responde(alvo, veredito, pontos, txt(c.quem));
    if (!destino) return falha('Não foi possível registrar o parecer.');
    return { ok: true, patch: { grill: alvo.grill, status_planejamento: destino, status: STATUS_DEV[destino] || 'recebida' },
             msg: veredito === 'ok' ? 'Parecer registrado — a demanda seguiu para o Planning.'
                : pontos.length + (pontos.length === 1 ? ' dúvida enviada' : ' dúvidas enviadas') + ' — a demanda voltou para Em aprovação de requisitos.' };
  }

  /** Os nomes do seletor de responsavel (`getDevList`, dev.html). */
  function devsParaVincular(D) {
    var corta = function (s) { return s ? String(s).split(/[\/,]/).map(function (x) { return x.trim(); }).filter(Boolean) : []; };
    var de = [];
    ((D || {}).desenvolvedores || []).forEach(function (d) { de = de.concat(corta(d)); });
    ((D || {}).melhorias || []).forEach(function (m) { de = de.concat(corta((m || {}).dev)); });
    return de.filter(function (x, i) { return de.indexOf(x) === i; }).sort();
  }

  /** O ELO DE VINCULO (vinculo.js): `parent_id` aponta a principal e
   *  `is_dependency` diz se trava (dependencia) ou nao (parte). Os dois campos
   *  andam juntos; gravar so um deixaria o elo sem tipo. */
  function elo(principal, tipo) { return { parent_id: principal.id, is_dependency: tipo === 'dependencia' }; }

  /* VINCULAR (`saveNewDep`): a demanda nova pendurada nesta. Devolve `novo`
     (a demanda inteira, como o painel grava) e `id`. `a` = { tipo: parte|
     dependencia, titulo, dev, entrega, descricao, id }. */
  function vincular(m, a, c) {
    a = a || {};
    if (!ehDev(c) && !ehPO(c)) return falha('Vincular é do dev e do PM/PO.');
    if (etapa(m) === 'concluido') return falha('Concluída não recebe vínculo novo: o total dela já entrou no relatório.');
    var titulo = txt(a.titulo);
    if (!titulo) return falha('Informe o que está aguardando.', 'titulo');
    // O que o dev abre e dele (30/12/2026): outro responsavel, so o produto escolhe.
    var resp = ehDev(c) ? txt(c.quem) : a.dev;
    if (!resp) return falha('Selecione o responsável.', 'dev');
    var sol = txt(c.quem) || txt(m.solicitante);
    var CO = mod(c, 'COLABORADORES');
    var novo = {
      id: a.id || c.id, titulo: titulo, descricao: txt(a.descricao), dev: resp,
      tema_id: m.tema_id, tipo: m.tipo || '', impacto: m.impacto || '', urgencia: m.urgencia || '',
      entrega: a.entrega || '',
      horas_realizadas: 0, criado_em: c.agora, solicitante: sol, solicitante_email: CO ? CO.emailPara(sol, null) : ''
    };
    Object.assign(novo, elo(m, a.tipo));
    var SP = mod(c, 'SPRINTPO');
    if (SP) SP.nasceForaDaSprint(novo);
    return { ok: true, id: novo.id, novo: novo, patch: novo,
             msg: (a.tipo === 'dependencia' ? 'Dependência aberta' : 'Demanda vinculada') + ' a ' + (m.codigo || 'esta') + ' — nasce no Backlog, fora da sprint.' };
  }

  /* JUNTAR (`gJuntarConfirmar`, gantt.html): "juntar varias demandas em uma
     unica. Ao juntar, essa se transforma na principal e as demais ficam
     visiveis dentro." O elo e `parte`, e NAO `dependencia`: juntar para
     organizar nao pode travar o avanco da principal. O CICLO E RECUSADO
     ANTES (`VINCULO.criaCiclo`, a regra que a API usa): marcar a principal e
     um ancestral dela fecharia um laco. `m` e a principal; `a` = { filhas }.
     Devolve `patches` ({ id: patch }), um por filha. O gantt so gravava pelo
     `publish` (admin); aqui e do PM/PO e do analista, como o resto do
     Planejamento. */
  function juntar(m, a, c) {
    var filhas = ((a || {}).filhas || []).filter(Boolean);
    if (!m || !filhas.length) return falha('Marque a principal e ao menos uma demanda para ficar dentro dela.');
    if (ehDev(c) || txt(c.papel) === 'consulta') return falha('Juntar demandas é do PM/PO e do analista.');
    var VI = mod(c, 'VINCULO');
    var lista = c.lista || [];
    var ciclo = VI ? filhas.filter(function (f) { return VI.criaCiclo(lista, f.id, m.id); }) : [];
    if (ciclo.length) {
      return falha('Não dá: ' + ciclo.map(function (f) { return f.codigo || f.titulo; }).join(', ') + ' já está acima da principal na árvore.');
    }
    var patches = {};
    filhas.forEach(function (f) { patches[f.id] = elo(m, 'parte'); });
    return { ok: true, patches: patches, n: filhas.length,
             msg: filhas.length + (filhas.length === 1 ? ' demanda juntada' : ' demandas juntadas') + ' em ' + (m.codigo || m.titulo) + '.' };
  }

  /** SOLTAR (`gSoltar`, gantt.html): a demanda sai do grupo e volta a ser
   *  solta; os pontos dela saem da soma da principal. */
  function soltar(m, a, c) {
    if (!m || !txt(m.parent_id)) return falha('Esta demanda não está dentro de outra.');
    if (ehDev(c) || txt(c.papel) === 'consulta') return falha('Tirar do grupo é do PM/PO e do analista.');
    return { ok: true, patch: { parent_id: '', is_dependency: false }, msg: 'Tirada do grupo.' };
  }

  /** ANEXAR: os enviados pelo `anexo-subir` entram depois dos que ja estao. `a` = { novos }. */
  function anexar(m, a, c) {
    var novos = ((a || {}).novos || []).filter(Boolean);
    if (!novos.length) return falha('Escolha o arquivo.');
    if (txt(c.papel) === 'consulta') return falha('Seu perfil é só de leitura.');
    if (ehDev(c) && etapa(m) === 'concluido') return falha('Concluída e validada: não há mais o que alterar por aqui.');
    var l = soLeitura(m, c);
    if (l) return l;
    var antes = Array.isArray(m.anexos) ? copia(m.anexos) : [];
    return { ok: true, msg: novos.length === 1 ? 'Anexo incluído.' : novos.length + ' anexos incluídos.', patch: {
      anexos: antes.concat(novos.map(function (x) { return { nome: x.nome, tipo: x.tipo, tamanho: x.tamanho, chave: x.chave }; })) } };
  }

  /* TIRAR UM ANEXO (`msRemoveAnexo` do dev.html; o ✕ de `mRenderAnexosEdit`
     no admin): a lista sem ele. Quem pode e quem pode anexar. `a` = { i,
     nome }: o nome confere que o indice ainda aponta para o mesmo arquivo. */
  function tirarAnexo(m, a, c) {
    a = a || {};
    var l = Array.isArray((m || {}).anexos) ? copia(m.anexos) : [];
    var i = Number(a.i);
    if (!(i >= 0 && i < l.length) || (a.nome != null && txt((l[i] || {}).nome) !== txt(a.nome))) {
      return falha('Este anexo não está mais na demanda: recarregue a tela.');
    }
    var pode = anexar(m, { novos: [{ nome: '-' }] }, c);
    if (!pode.ok) return pode;
    l.splice(i, 1);
    return { ok: true, patch: { anexos: l }, msg: 'Anexo retirado.' };
  }

  /* A MENSAGEM DA CONVERSA (mensageria.html). Quem e quando vem do servidor; o
     corpo e o do envio de la. Com anexo, o nome dele fecha o texto: o arquivo
     vai para os anexos da demanda e a conversa diz o que foi mandado. */
  function mensagem(m, a, c) {
    a = a || {};
    if (!m || !m.id) return falha('Demanda sem id: recarregue a tela.');
    var nomes = (a.anexos || []).map(function (x) { return txt((x || {}).nome); }).filter(Boolean);
    var texto = txt(a.texto);
    if (!texto && !nomes.length) return falha('Escreva a mensagem antes de enviar.', 'texto');
    if (nomes.length) texto = (texto ? texto + '\n\n' : '') + (nomes.length === 1 ? 'Anexo: ' : 'Anexos: ') + nomes.join(', ');
    return { ok: true, corpo: { melhoria_id: m.id, texto: texto } };
  }

  /* AS PESSOAS DO `@` (`carrega`, mensageria.html): os devs cadastrados mais os
     que aparecem nas demandas. */
  function pessoasDaConversa(D) {
    var nomes = {};
    ((D || {}).desenvolvedores || []).forEach(function (x) { nomes[String(x || '').trim()] = 1; });
    ((D || {}).melhorias || []).forEach(function (m) {
      String((m || {}).dev || '').split(/[,;\/]/).forEach(function (x) { var t = x.trim(); if (t) nomes[t] = 1; });
    });
    return Object.keys(nomes).filter(Boolean).sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
  }

  /* A CAIXA DE SUGESTOES DO `@` (`abreSugestoes` e `escolhe`, mensageria.html):
     o `@` no comeco ou depois de espaco; ate 8 nomes que contem o que se digitou. */
  function sugestoesArroba(texto, pos, pessoas) {
    var antes = String(texto || '').slice(0, pos);
    var mm = antes.match(/(^|\s)@([\p{L}.'-]*)$/u);
    if (!mm) return { inicio: -1, nomes: [] };
    var q = mm[2].toLowerCase();
    var nomes = (pessoas || []).filter(function (p) { return !q || p.toLowerCase().includes(q); }).slice(0, 8);
    return nomes.length ? { inicio: pos - mm[2].length - 1, nomes: nomes } : { inicio: -1, nomes: [] };
  }
  function escolheArroba(texto, inicio, fimCursor, nome) {
    var t = String(texto || '');
    var depois = t.slice(fimCursor);
    return { texto: t.slice(0, inicio) + '@' + nome + ' ' + depois, cursor: inicio + nome.length + 2 };
  }

  /* AS SPRINTS OFERECIDAS NO CHIP DO CARD — COPIA de `sprintOpcoes` (admin.html):
     a atual e as cinco seguintes (`proximasSprints`), sem as fechadas, e
     "Tirar da sprint" so para quem esta numa. Devolve [{ valor, rotulo, nota,
     perigo }]; o `valor` e o rotulo inteiro, que e o que se grava. */
  function sprintOpcoes(m, c) {
    var SP = mod(c, 'SPRINTPO');
    if (!SP) return [];
    var D = c.D || {};
    var dm = function (iso) { return iso.slice(8, 10) + '/' + iso.slice(5, 7); };
    var itens = SP.proximasSprints(c.hoje, 5, D.feriados || [], SP.rotulosFechados(D)).map(function (s) {
      return { valor: s.rotulo, rotulo: SP.rotuloCurto(s.rotulo), nota: dm(s.de) + '–' + dm(s.ate) + (s.agora ? ' · agora' : '') };
    });
    /* SPRINT PASSADA, SO PARA A AREA DE PRODUTO (23/11/2026): as quatro ultimas
       que ainda nao foram fechadas, depois das futuras. `c.dono` e a mesma
       trava do repasse (area de produto); fechada continua fora (`repassar`). */
    if (c.dono && SP.sprintsAnteriores) {
      SP.sprintsAnteriores(c.hoje, 4, D.feriados || [], SP.rotulosFechados(D)).forEach(function (s) {
        itens.push({ valor: s.rotulo, rotulo: SP.rotuloCurto(s.rotulo), nota: dm(s.de) + '–' + dm(s.ate) + ' · já passou' });
      });
    }
    if (SP.doPO(m)) itens.push({ valor: '', rotulo: 'Tirar da sprint', nota: 'volta para o backlog', perigo: true });
    return itens;
  }

  /* REPASSAR OU TIRAR DA SPRINT PELO CHIP (`sprintEscolher`, admin.html). So
     o dono da sprint (`c.dono`, o `ehDonoDaSprint` por conta). A regra e a do
     sprint.js (`repassar`/`retirar`, com as fechadas), rodada numa COPIA: a
     demanda da tela so muda quando o servidor aceita. E esse o desfazer do
     admin — la ele muta o `state`, publica e, se a gravacao nao passa, devolve
     o retrato `antes`; aqui nao ha o que devolver. `a` = { sprint: rotulo, ou
     '' para tirar }. O patch leva so os cinco campos que o repasse mexe e que
     mudaram. */
  var CAMPOS_SPRINT = ['sprint_po', 'sprint_po_em', 'sprint_po_por', 'sprint_po_historico', 'entrega_usuario', 'fechado_fora_do_prazo'];
  function sprint(m, a, c) {
    var SP = mod(c, 'SPRINTPO');
    if (!SP) return falha('sprint.js não carregado');
    if (!c.dono) return falha('Só a área de produto repassa demandas para a sprint.');
    var alvo = txt((a || {}).sprint);
    if (alvo && ehEpico(m)) return falha('O épico não entra em sprint: a sprint é de cada subtask.', 'sprint');
    var x = copia(m);
    var opts = { dados: c.D || { melhorias: c.lista || [] } };
    var r = alvo ? SP.repassar(x, alvo, c.quem, c.hoje, opts) : SP.retirar(x, c.quem, c.hoje, opts);
    if (!r.ok) return falha(r.erro, 'sprint');
    var patch = {};
    CAMPOS_SPRINT.forEach(function (k) { if (JSON.stringify(x[k]) !== JSON.stringify(m[k])) patch[k] = x[k] === undefined ? null : x[k]; });
    var msg = !alvo ? 'Voltou para o backlog, fora da sprint.'
      : r.ancorada ? 'Esta demanda já foi para validação: ficou na ' + x.sprint_po + ', a sprint da entrega' +
          (x.fechado_fora_do_prazo ? ' (fechada — entra fora do prazo, sem mexer no fechamento).' : '.')
      : r.entrouAtrasada ? 'Repassada para ' + alvo + ' — entrou ATRASADA (' + r.pulos + (r.pulos === 1 ? ' pulo' : ' pulos') + ').'
      : 'Repassada para ' + alvo + '.';
    return { ok: true, patch: patch, msg: msg, entrouAtrasada: !!r.entrouAtrasada, pulos: r.pulos || 0 };
  }

  /* A FAIXA DO CARD NA SPRINT (30/12/2026): Planejado (pesa no %) ou Sustentacao
     e por fora. So o produto troca; o Worker devolve a troca de quem nao e. */
  function faixa(m, a, c) {
    var SP = mod(c, 'SPRINTPO');
    if (!SP) return falha('sprint.js não carregado');
    if (!c.dono) return falha('Só a área de produto troca a faixa do card na sprint.');
    var x = copia(m), r = SP.mudarFaixa(c.D || {}, x, (a || {}).faixa);
    if (!r.ok) return falha(r.erro, 'faixa');
    return { ok: true, patch: { sprint_faixa: x.sprint_faixa }, msg: 'Faixa na sprint: ' + SP.nomeDaFaixa(r.faixa) + '.' };
  }

  /* QUEM PEDIU, EDITADO NO ITEM (o campo `m-solicitante` do modal do admin,
     gravado pelo `saveMelhoria`): o nome digitado e o e-mail do colaborador
     (`COLABORADORES.emailPara`, que guarda o de antes quando o nome e o
     mesmo). Edita quem edita a demanda: PM/PO e analista, e o dev na dele. Em
     branco, so o PM/PO apaga (o dev.html mantem o que estava, como o
     formulario do app). */
  function solicitante(m, a, c) {
    if (txt(c.papel) === 'consulta') return falha('Seu perfil é só de leitura.');
    if (ehDev(c)) {
      var l = soLeitura(m, c);
      if (l) return l;
    }
    var quemPediu = txt((a || {}).solicitante);
    if (!quemPediu && txt(c.papel) !== 'admin') return falha('Escreva o nome de quem pediu: é quem homologa a entrega.', 'solicitante');
    if (quemPediu === txt(m.solicitante)) return falha('É o mesmo solicitante de antes.', 'solicitante');
    // O nome sai do cadastro (Configuracoes › Solicitantes): pessoa ativa, gravada pelo nome oficial.
    var SO = mod(c, 'SOLICITANTES');
    if (SO && quemPediu) {
      var vs = SO.valida(quemPediu, null, ((c && c.D) || {}).solicitantes);
      if (!vs.ok) return falha(vs.erro, 'solicitante');
      quemPediu = vs.nome;
      if (quemPediu === txt(m.solicitante)) return falha('É o mesmo solicitante de antes.', 'solicitante');
    }
    var CO = mod(c, 'COLABORADORES');
    return { ok: true, patch: { solicitante: quemPediu, solicitante_email: CO ? CO.emailPara(quemPediu, m) : txt(m.solicitante_email) },
             msg: quemPediu ? 'Solicitante: ' + quemPediu + '.' : 'Solicitante apagado.' };
  }

  var REGRAS_DO_DEV = { pegar: pegar, subtarefas: subtarefas, salvarEntrega: salvarEntrega, referencias: referencias,
                        grill: grill, vincular: vincular, anexar: anexar, tirarAnexo: tirarAnexo, mensagem: mensagem };

  var REGRAS = {
    mesclar: mesclar, separar: separar, juntar: juntar, soltar: soltar, excluir: excluir,
    casoUso: casoUso, destaque: destaque,
    mover: mover, validar: validar, devolver: devolver, homologar: homologar, replanejar: replanejar,
    pausar: pausar, pedirPausa: pedirPausa, desistirPausa: desistirPausa, aprovarPausa: aprovarPausa,
    recusarPausa: recusarPausa, retomar: retomar, negar: negar, entregar: entregar,
    sprint: sprint, faixa: faixa, solicitante: solicitante, epico: epico
  };
  var api = {
    REGRAS: REGRAS, fluxoDe: fluxoDe, esteiraVale: esteiraVale, gestoSemDev: gestoSemDev, marcaConclusao: marcaConclusao, destinosDeEntrega: destinosDeEntrega,
    tiraInicioDoBacklog: tiraInicioDoBacklog, assumeAoComecar: assumeAoComecar,
    candidatasMescla: candidatasMescla, mescladasDe: mescladasDe, semADemanda: semADemanda,
    STATUS_ADMIN: STATUS_ADMIN, STATUS_DEV: STATUS_DEV, ETAPAS_DO_DEV: ETAPAS_DO_DEV, rotulo: rotulo,
    etapasDoSeletor: etapasDoSeletor, horasDaEntrega: horasDaEntrega, sprintOpcoes: sprintOpcoes,
    // Esteira de QA (EP-035): os tempos de cada card, para o item e o painel de QA.
    semCodigoNoGit: semCodigoNoGit,
    temposQa: temposQa, passagemAbertaQa: passagemAbertaQa, espacoQa: espacoQa, podeNegar: podeNegar, caminhoQa: caminhoQa, painelQa: painelQa, releasesDe: releasesDe, qaDecideJustificativa: qaDecideJustificativa
  };
  Object.assign(REGRAS, REGRAS_DO_DEV);
  Object.assign(api, { SUB: SUB, donoDoCard: donoDoCard, mostraNoPainel: mostraNoPainel, doMeuTime: doMeuTime, timeDeOutro: timeDeOutro,
                       sprintsDoPainel: sprintsDoPainel, casaSprintDoPainel: casaSprintDoPainel, janelaDoPainel: janelaDoPainel, motivosFora: motivosFora,
                       devsParaVincular: devsParaVincular, pessoasDaConversa: pessoasDaConversa,
                       sugestoesArroba: sugestoesArroba, escolheArroba: escolheArroba });
  Object.assign(api, { soltarEm: soltarEm, podeSoltar: podeSoltar, arrastavel: arrastavel, COLUNAS_BLOQUEADAS_MSG: COLUNAS_BLOQUEADAS_MSG,
                       salesOpsLivre: salesOpsLivre, contaLivre: contaLivre, avisosDoDev: avisosDoDev, avisosDoQa: avisosDoQa, avisosDoProduto: avisosDoProduto, horasPlanejadas: horasPlanejadas });
  Object.assign(api, { soLeitura: soLeitura });
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ══ INTERFACE ═════════════════════════════════════════════════════════
  var AX = raiz.AXIS_APP;
  if (!AX || typeof document === 'undefined') { raiz.AXIS_ACOES = api; return; }
  var H = AX.H;

  function css() {
    if (document.getElementById('css-axis-acoes')) return;
    var s = document.createElement('style');
    s.id = 'css-axis-acoes';
    s.textContent = [
      '.axa .axc{max-width:540px}',
      '.axa .axc-t{margin:0;font-family:var(--font-title);font-size:19px;font-weight:800;padding-right:36px;line-height:25px}',
      '.axa .axc-sub{font-size:13px;line-height:20px;color:var(--tx2);white-space:pre-wrap}',
      '.axa .axc-f{display:flex;flex-direction:column;gap:6px;min-width:0}',
      '.axa .axc-f > label{font-size:12.5px;font-weight:700;color:var(--tx2)}',
      '.axa .axc-f .in{width:100%}',
      '.axa textarea.in{height:auto;min-height:92px;padding:10px 14px;line-height:20px;resize:vertical;display:block}',
      '.axa .axc-erro{font-size:12.5px;line-height:18px;color:var(--dg-t);min-height:0}',
      '.axa .axc-erro:empty{display:none}',
      '.axa .axc-pe{display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;padding-top:4px}',
      '.axa .btnp.perigo{background:var(--dg);box-shadow:0 8px 22px rgba(var(--dg-rgb),.25);color:#fff}',
      '.axa .btnp.ok{background:linear-gradient(180deg,var(--ok-t),var(--ok));box-shadow:0 8px 22px rgba(var(--ok-rgb),.25)}',
      '.axa .btn.perigo{color:var(--dg-t);border-color:rgba(var(--dg-rgb),.4)}',
      '.axa .axc-op{display:flex;gap:10px;align-items:flex-start;padding:11px 13px;border-radius:12px;border:1px solid var(--bd2);background:var(--sf2);cursor:pointer;font-size:13px;line-height:19px}',
      '.axa .axc-op input{accent-color:var(--ac);margin-top:3px}',
      '.axa .axc-op:has(input:checked){border-color:rgba(var(--ac-rgb),.55);background:rgba(var(--ac-rgb),.08)}',
      '.axa .axc-op .d{display:block;font-size:12px;color:var(--tx3)}',
      /* A CAIXA SEGURA (onda 3, 27/12/2026): o asterisco do obrigatorio, o erro
         do campo ao sair dele e a pergunta antes de descartar o que foi escrito. */
      '.axa .axc-ast{color:var(--dg-t);margin-left:3px}',
      '.axa .axc-ferr{font-size:12.5px;line-height:18px;color:var(--dg-t)}',
      '.axa .axc-ferr:empty{display:none}',
      '.axa .axc-f .in[aria-invalid="true"]{border-color:var(--dg)}',
      '.axa .axc-desc{display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:12px;border:1px solid rgba(var(--wn-rgb),.4);background:rgba(var(--wn-rgb),.08)}',
      '.axa .axc-desc[hidden],.axa .axc-pe[hidden],.axa .axc-f[hidden]{display:none}',
      '.axa .axc-desc b{color:var(--wn-t)}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* A CAIXA DE PERGUNTA, no desenho do app (`.ovl` + `.dlg`). `o` = { titulo,
     texto, campos: [{ nome, rotulo, tipo: texto|area|data|numero|opcoes,
     valor, dica, opcoes: [{ v, r, d }] }], ok, perigo, valida(v) -> frase }.
     Devolve Promise<valores|null>. A recusa da regra aparece DENTRO da caixa,
     ao lado do que a pessoa escreveu, e nao num aviso depois que ela fechou. */
  /** OS CAMPOS DO TERCEIRO nas caixas de pausar e pedir pausa (pausa.js,
   *  "AGUARDANDO TERCEIRO"). Vazio no nome = pausa interna, como sempre foi. */
  function camposTerceiro() {
    var P = raiz.PAUSA;
    var conhecidos = P && P.terceirosConhecidos ? P.terceirosConhecidos(((AX.APP.D || {}).melhorias) || []).map(function (t) { return t.nome; }) : [];
    return [
      { nome: 'terceiro', rotulo: 'Aguardando terceiro? (opcional)', dica: 'Fornecedor ou parceiro de fora — deixe vazio se a pausa é interna', sugestoes: conhecidos, max: 80,
        nota: 'Com um terceiro, o card mostra "Aguardando…" e o retorno prometido; o prazo do dev fica parado do mesmo jeito.' },
      { nome: 'contato', rotulo: 'Contato ou protocolo (opcional)', dica: 'Ex.: chamado 48213, ana@fornecedor.com', max: 120 },
      { nome: 'retorno', rotulo: 'Retorno prometido (opcional)', tipo: 'data' }
    ];
  }

  function caixa(o) {
    css();
    return new Promise(function (resolve) {
      var ov = document.createElement('div');
      ov.className = 'ovl';
      var campos = (o.campos || []).map(function (f, i) {
        var id = 'axc-' + f.nome;
        var v = f.valor == null ? '' : String(f.valor);
        var ctl;
        var max = f.max ? ' maxlength="' + f.max + '"' : '';
        if (f.tipo === 'area') ctl = '<textarea class="in" id="' + id + '" rows="' + (f.linhas || 4) + '"' + max + ' placeholder="' + H.esc(f.dica || '') + '">' + H.esc(v) + '</textarea>';
        // ARQUIVOS (evidencia de teste, AX-2653): devolve a lista escolhida.
        else if (f.tipo === 'arquivos') ctl = '<input class="in" id="' + id + '" type="file" multiple' + (f.aceita ? ' accept="' + H.esc(f.aceita) + '"' : '') + '>';
        else if (f.tipo === 'lista') {
          ctl = '<select class="in" id="' + id + '">' + (f.opcoes || []).map(function (op) {
            return '<option value="' + H.esc(op.v) + '"' + (v === op.v ? ' selected' : '') + '>' + H.esc(op.r) + '</option>';
          }).join('') + '</select>';
        }
        else if (f.tipo === 'opcoes') {
          ctl = '<div style="display:flex;flex-direction:column;gap:8px" role="radiogroup">' + (f.opcoes || []).map(function (op, j) {
            return '<label class="axc-op"><input type="radio" name="' + id + '" value="' + H.esc(op.v) + '"' + ((v ? v === op.v : j === 0) ? ' checked' : '') + '>' +
              '<span><b>' + H.esc(op.r) + '</b>' + (op.d ? '<span class="d">' + H.esc(op.d) + '</span>' : '') + '</span></label>';
          }).join('') + '</div>';
        } else {
          var tp = f.tipo === 'data' ? 'date' : f.tipo === 'numero' ? 'number' : 'text';
          // `sugestoes`: o campo continua livre ("+ novo" e so digitar) e oferece os ja usados.
          var dl = Array.isArray(f.sugestoes) && f.sugestoes.length ? id + '-sug' : '';
          ctl = '<input class="in" id="' + id + '" type="' + tp + '"' + max + (tp === 'number' ? ' min="0" step="' + (f.passo || '0.5') + '" inputmode="decimal"' : '') +
            (dl ? ' list="' + dl + '"' : '') + ' value="' + H.esc(v) + '" placeholder="' + H.esc(f.dica || '') + '" autocomplete="off">' +
            (dl ? '<datalist id="' + dl + '">' + f.sugestoes.map(function (x) { return '<option value="' + H.esc(x) + '">'; }).join('') + '</datalist>' : '');
        }
        var ast = f.obrig ? '<span class="axc-ast" aria-hidden="true">*</span>' : '';
        if (f.obrig && f.tipo !== 'opcoes' && f.tipo !== 'arquivos') ctl = ctl.replace(/^<(textarea|input|select) /, '<$1 required aria-describedby="axc-e-' + H.esc(f.nome) + '" ');
        // `quando` ({ campo, v }): o campo so aparece (e so obriga) com aquela opcao marcada.
        var cond = f.quando ? ' data-axc-quando="' + H.esc(f.quando.campo) + '" data-axc-v="' + H.esc(f.quando.v) + '"' : '';
        return '<div class="axc-f"' + cond + '>' + (f.rotulo ? (f.tipo === 'opcoes' ? '<span style="font-size:12.5px;font-weight:700;color:var(--tx2)">' + H.esc(f.rotulo) + ast + '</span>' : '<label for="' + id + '">' + H.esc(f.rotulo) + ast + '</label>') : '') +
          ctl + (f.nota ? '<span class="note">' + H.esc(f.nota) + '</span>' : '') +
          (f.obrig ? '<span class="axc-ferr" id="axc-e-' + H.esc(f.nome) + '"></span>' : '') + '</div>';
      }).join('');
      ov.innerHTML = '<div class="dlg axc" role="dialog" aria-modal="true" aria-labelledby="axc-t">' +
        '<button type="button" class="dlg-x" data-axc="nao" aria-label="Fechar">' + H.ico('x') + '</button>' +
        '<h2 class="axc-t" id="axc-t">' + H.esc(o.titulo || '') + '</h2>' +
        (o.texto ? '<div class="axc-sub">' + H.esc(o.texto) + '</div>' : '') + campos +
        '<div class="axc-erro" id="axc-erro" role="alert"></div>' +
        '<div class="axc-desc" id="axc-desc" role="alert" hidden><b>Descartar o que você escreveu?</b>' +
        '<div class="axc-pe" style="padding:0"><button type="button" class="btn" data-axc="continua">Continuar escrevendo</button>' +
        '<button type="button" class="btn perigo" data-axc="descarta">Descartar</button></div></div>' +
        '<div class="axc-pe" id="axc-pe"><button type="button" class="btn" data-axc="nao">Cancelar</button>' +
        '<button type="button" class="btnp' + (o.perigo ? ' perigo' : o.verde ? ' ok' : '') + '" data-axc="sim">' + H.esc(o.ok || 'Confirmar') + '</button></div></div>';
      document.body.appendChild(ov);
      var erro = ov.querySelector('#axc-erro');
      var antes = document.activeElement;
      /* EVIDENCIA COLADA (23/12/2026): o campo de arquivos vira a zona de colar,
         e Ctrl+V com arquivo em qualquer lugar da caixa vai para o primeiro deles. */
      var arqs = (o.campos || []).filter(function (f) { return f.tipo === 'arquivos'; })
        .map(function (f) { return ov.querySelector('#axc-' + f.nome); }).filter(Boolean);
      arqs.forEach(ligaArquivos);
      if (arqs.length) colarNoBloco(ov.querySelector('.dlg') || ov, arqs[0]);
      function visivel(f) {
        if (!f.quando) return true;
        var r = ov.querySelector('input[name="axc-' + f.quando.campo + '"]:checked');
        return !!r && r.value === String(f.quando.v);
      }
      function mostraCondicionais() {
        (o.campos || []).forEach(function (f) {
          if (!f.quando) return;
          var el = ov.querySelector('#axc-' + f.nome);
          var caixaF = el && el.closest('.axc-f');
          if (caixaF) caixaF.hidden = !visivel(f);
        });
      }
      function marca(f, msg) {
        var el = ov.querySelector('#axc-' + f.nome), fe = ov.querySelector('#axc-e-' + f.nome);
        if (el && f.tipo !== 'opcoes') el.setAttribute('aria-invalid', msg ? 'true' : 'false');
        if (fe) fe.textContent = msg || '';
      }
      function faltaDe(f, v) { return f.obrig && visivel(f) && !v[f.nome] ? 'Preencha: ' + (f.rotulo || f.nome) + '.' : ''; }
      // O QUE FOI ESCRITO: so texto que a pessoa digitou conta (nao a opcao marcada nem o valor que ja veio).
      var iniciais = {};
      (o.campos || []).forEach(function (f) { if (f.tipo !== 'opcoes' && f.tipo !== 'arquivos' && f.tipo !== 'lista') iniciais[f.nome] = f.valor == null ? '' : String(f.valor).trim(); });
      function escreveu() {
        var v = ler();
        return Object.keys(iniciais).some(function (k) { return String(v[k] || '') !== iniciais[k]; });
      }
      var desc = ov.querySelector('#axc-desc'), pe = ov.querySelector('#axc-pe');
      function tentaFechar() {
        if (desc.hidden && escreveu()) {
          desc.hidden = false; pe.hidden = true;
          setTimeout(function () { var b = desc.querySelector('[data-axc="continua"]'); if (b) b.focus(); }, 0);
          return;
        }
        fecha(null);
      }
      function continua() {
        desc.hidden = true; pe.hidden = false;
        var el = ov.querySelector('.axc-f:not([hidden]) .in');
        if (el) el.focus();
      }
      function ler() {
        var v = {};
        (o.campos || []).forEach(function (f) {
          if (f.tipo === 'opcoes') { var r = ov.querySelector('input[name="axc-' + f.nome + '"]:checked'); v[f.nome] = r ? r.value : ''; }
          else if (f.tipo === 'arquivos') v[f.nome] = arquivosDe(ov.querySelector('#axc-' + f.nome));
          else v[f.nome] = String((ov.querySelector('#axc-' + f.nome) || {}).value || '').trim();
        });
        return v;
      }
      function fecha(r) { ov.remove(); try { if (antes && antes.focus) antes.focus(); } catch (_) {} resolve(r); }
      function confirma() {
        var v = ler();
        (o.campos || []).forEach(function (f) { if (!visivel(f)) delete v[f.nome]; });
        var faltas = (o.campos || []).filter(function (f) { var m = faltaDe(f, v); marca(f, m); return !!m; });
        var falta = faltas[0];
        if (falta) { erro.textContent = 'Preencha: ' + faltas.map(function (f) { return f.rotulo || f.nome; }).join(', ') + '.'; var el = ov.querySelector('#axc-' + falta.nome); if (el) el.focus(); return; }
        var msg = typeof o.valida === 'function' ? o.valida(v) : '';
        if (msg) {
          erro.textContent = msg.erro || msg;
          var alvo = msg.campo && ov.querySelector('#axc-' + msg.campo);
          if (alvo) alvo.focus();
          return;
        }
        fecha(v);
      }
      ov.addEventListener('click', function (e) {
        if (e.target === ov) { tentaFechar(); return; }
        var b = e.target.closest('[data-axc]');
        if (!b) return;
        var q = b.getAttribute('data-axc');
        if (q === 'sim') confirma();
        else if (q === 'continua') continua();
        else if (q === 'descarta') fecha(null);
        else tentaFechar();
      });
      ov.addEventListener('change', function (e) { if (e.target.type === 'radio') mostraCondicionais(); });
      // O ERRO DO CAMPO AO SAIR DELE (e some quando a pessoa preenche).
      ov.addEventListener('focusout', function (e) {
        var f = (o.campos || []).find(function (x) { return e.target.id === 'axc-' + x.nome; });
        if (f && f.obrig) marca(f, faltaDe(f, ler()));
      });
      ov.addEventListener('input', function (e) {
        var f = (o.campos || []).find(function (x) { return e.target.id === 'axc-' + x.nome; });
        if (f && f.obrig && e.target.getAttribute('aria-invalid') === 'true' && String(e.target.value || '').trim()) marca(f, '');
      });
      ov.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { e.preventDefault(); if (!desc.hidden) continua(); else tentaFechar(); }
        else if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'radio' && e.target.type !== 'file') { e.preventDefault(); confirma(); }
        else if (e.key === 'Tab') {
          // O FOCO FICA NA CAIXA: do ultimo volta ao primeiro, e ao contrario.
          var fs = Array.prototype.filter.call(ov.querySelectorAll('button, input, textarea, select, a[href]'), function (x) {
            return !x.disabled && x.offsetParent !== null && !(x.type === 'radio' && !x.checked);
          });
          if (!fs.length) return;
          var pri = fs[0], ult = fs[fs.length - 1];
          if (e.shiftKey && document.activeElement === pri) { e.preventDefault(); ult.focus(); }
          else if (!e.shiftKey && document.activeElement === ult) { e.preventDefault(); pri.focus(); }
        }
      });
      mostraCondicionais();
      var prim = ov.querySelector('.axc-f:not([hidden]) .in, .axc-f:not([hidden]) input[type="radio"]:checked') || ov.querySelector('[data-axc="sim"]');
      setTimeout(function () { if (prim) prim.focus(); }, 0);
    });
  }

  // ── Contexto e gravacao ──────────────────────────────────────────────
  function quem() {
    var e = AX.APP.eu || {};
    if (AX.APP.papel === 'dev') return H.meusNomes()[0] || e.nome || e.login || 'dev';
    return e.nome || e.login || 'admin';
  }
  /* O FILTRO "TIMES" DO DEV (5c849fb) vale para o Quadro e o Meu trabalho, como
     o `f-times` do painel: nao fica gravado — recarregar volta ao padrao. */
  var _times = '';
  function times(v) {
    if (arguments.length) _times = ['dados', 'todos'].indexOf(v) >= 0 ? v : '';
    return _times;
  }
  function contexto() {
    var D = AX.APP.D || {};
    return { papel: AX.APP.papel, quem: quem(), hoje: H.hoje(), agora: new Date().toISOString(), dono: H.donoDaSprint(),
             lista: D.melhorias || [], aprovadores: Array.isArray(D.spike_aprovadores) ? D.spike_aprovadores : null,
             D: D, nomes: H.meusNomes(), times: _times, eu: AX.APP.eu || null };
  }
  function porId(id) { return ((AX.APP.D || {}).melhorias || []).find(function (x) { return x && x.id === id; }) || null; }

  /* O QUE O SERVIDOR DEVOLVEU DIFERENTE do que a tela mandou. O `dev-publish`
     reverte campo em vez de recusar (etapa, datas, sprint, tipo) e diz qual na
     resposta; calar isso faria a pessoa achar que gravou. */
  function avisaRevertidos(r) {
    var rs = (r && r.resp) || {};
    var partes = [];
    /* A etapa que volta quase sempre e tela desatualizada (aba aberta antes da
       ultima publicacao, AX-2682): o aviso diz como sair dela. */
    if ((rs.etapas_revertidas || []).length) partes.push('a etapa voltou (' + rs.etapas_revertidas.join(', ') + ') — recarregue a tela (Ctrl+F5) e entregue de novo');
    if ((rs.datas_revertidas || []).length) partes.push('a data voltou ao valor do PM/PO (' + rs.datas_revertidas.join(', ') + ')');
    if ((rs.sprints_revertidas || []).length) partes.push('a sprint é do PM/PO (' + rs.sprints_revertidas.join(', ') + ')');
    if ((rs.responsaveis_revertidos || []).length) partes.push('a demanda ficou no seu nome — só o PM/PO passa para outro dev (' + rs.responsaveis_revertidos.join(', ') + ')');
    if ((rs.tipos_revertidos || []).length) partes.push('a classificação ficou a de antes (' + rs.tipos_revertidos.join(', ') + ')');
    if ((rs.solicitantes_revertidos || []).length) partes.push('o solicitante ficou o de antes (' + rs.solicitantes_revertidos.join(', ') + ')');
    // Quem nao e dono da sprint so abre no Backlog (`nascendoForaDoBacklog`).
    if ((rs.nascidas_no_backlog || []).length) partes.push('abriu no Backlog — só o PM/PO coloca em outra etapa e na sprint (' + rs.nascidas_no_backlog.join(', ') + ')');
    if (partes.length) H.toast('O servidor gravou com ajustes: ' + partes.join('; ') + '.', 'erro');
    // ENTREGUE SEM CODIGO NO GIT (22/12/2026): andou, e o QA decide pela justificativa.
    else if ((rs.git_sem_codigo || []).length) H.toast('Entregue sem código no git (' + rs.git_sem_codigo.join(', ') + '): o QA só avança com o código na homolog ou com a sua justificativa aprovada.', 'erro');
  }

  /** Recusa da regra: aviso, e — quando o que falta e um campo do formulario
   *  — a demanda aberta no formulario com o campo em foco (a jornada do
   *  `levaAoCampo` do admin). */
  function recusa(m, r) {
    H.toast(r.erro || 'Não foi possível.', 'erro');
    if (NO_FORM[r.campo] && raiz.AXIS_FORM && podeEditar(m) && !(AX.APP.papel === 'dev' && r.campo !== 'solicitante')) raiz.AXIS_FORM.abrir(m, { foco: r.campo });
  }

  async function grava(m, r) {
    var out = await H.gravar((function () { var p = {}; p[m.id] = r.patch; return p; })(), { ok: r.msg });
    if (out && out.ok) avisaRevertidos(out);
    return out;
  }

  /* A EXCLUSAO GRAVA SEM O PATCH: e a base fresca SEM a demanda, pelo mesmo
     `GRAVACAO.gravar` (pre-voo, `base` contra corrida, uma nova tentativa no
     409). O `ler` tira a demanda a cada leitura, entao a nova tentativa
     tambem sai sem ela. Se outra pessoa ja a excluiu, nao ha o que gravar. */
  async function gravaExclusao(r) {
    var G = raiz.GRAVACAO;
    if (!G) { H.toast('gravacao.js não carregado.', 'erro'); return { ok: false }; }
    var sumiu = false, out;
    try {
      out = await G.gravar({
        papel: AX.APP.papel, patch: {}, credenciais: AX.APP.token ? { token: AX.APP.token } : {},
        ler: function () {
          return H.api('dados').then(function (b) { var s = semADemanda(b, r.excluir); sumiu = !s.achou; return s.base; });
        },
        enviar: async function (corpo, replacer) {
          if (sumiu) return { status: 200, corpo: { ja_excluida: true } };
          var res = await H.postar(corpo, replacer);
          return { status: res.status, corpo: await res.json().catch(function () { return {}; }) };
        }
      });
    } catch (e) {
      out = { ok: false, status: e.status, erro: 'Sem conexão com o servidor: ' + (e.message || e) };
    }
    if (!out.ok) {
      H.toast(out.status === 401 ? 'Sessão expirada — saia e entre de novo.' : (out.erro || 'Não foi possível excluir.'), 'erro');
      return out;
    }
    H.ir('quadro');
    H.toast(sumiu ? 'A demanda já tinha sido excluída por outra pessoa.' : r.msg);
    try { await H.recarregar(); } catch (_) { AX.desenhar(true); }
    return out;
  }

  /** Roda a regra e grava. `a` ja traz o que a pessoa escolheu. */
  async function aplicar(acao, m, a) {
    var regra = REGRAS[acao];
    if (!regra || !m) return { ok: false };
    var r = regra(m, a || {}, contexto());
    if (!r.ok) { recusa(m, r); return r; }
    return grava(m, r);
  }

  // ── Permissoes por demanda ───────────────────────────────────────────
  function minha(m) { return H.minha(m); }
  function podeEditar(m) { return H.pode('editar') || (AX.APP.papel === 'dev' && minha(m)); }

  /* O QUE CADA PERFIL VE PARA ESTA DEMANDA, na ordem dos botoes. A lista e a
     das telas antigas: o que o editor do admin e o card do painel do dev
     oferecem para a etapa e a situacao da pausa. */
  function disponiveis(m) {
    var papel = AX.APP.papel;
    var col = H.colunaDe(m);
    var P = raiz.PAUSA, HO = raiz.HOMOLOGACAO;
    var sit = P ? P.situacao(m) : 'correndo';
    var out = [];
    var poe = function (acao, rotulo, ico, cls, titulo) { out.push({ acao: acao, rotulo: rotulo, ico: ico, cls: cls || 'btn', titulo: titulo || '' }); };
    var aberta = ['concluido', 'negada'].indexOf(col) < 0;
    if (papel === 'admin') {
      poe('editar', 'Editar', 'edit');
      if (sit === 'aguardando') { poe('aprovarPausa', 'Aprovar pausa', 'check'); poe('recusarPausa', 'Recusar pausa', 'x'); }
      else if (sit === 'pausada') poe('retomar', 'Retomar', 'refresh');
      else if (aberta) poe('pausar', 'Pausar', 'pause');
      if (aberta && col !== 'validacao' && col !== 'validacao_area') poe('replanejar', 'Replanejar prazo', 'calendar');
      poe('moverPara', 'Mover para…', 'board');
      if (col !== 'negada' && podeNegar(contexto())) poe('negar', 'Negar', 'ban', 'btn perigo');
    } else if (papel === 'analista') {
      poe('editar', 'Editar', 'edit');
      poe('moverPara', 'Mover para…', 'board');
      if (col !== 'negada' && podeNegar(contexto())) poe('negar', 'Negar', 'ban', 'btn perigo');
    } else if (papel === 'dev' && minha(m)) {
      if (col !== 'concluido') poe('editar', 'Editar', 'edit');
      // Com o PM/PO, o dev ainda corrige o proprio texto (`btn-save-entrega`, dev.html).
      if (col === 'validacao') poe('salvarEntrega', 'Corrigir entrega', 'edit', 'btn', 'Horas, o que foi implementado e o resumo — sem mexer na etapa');
      if (sit === 'aguardando') { var ped = P.pedido(m); if (ped && H.meusNomes().concat([quem()]).indexOf(ped.por) >= 0) poe('desistirPausa', 'Cancelar pedido de pausa', 'x'); }
      else if (sit === 'pausada') poe('retomar', 'Retomar', 'refresh');
      // Pedir pausa em qualquer etapa aberta (`devPausaRender`, dev.html).
      else if (aberta) poe('pedirPausa', 'Pedir pausa', 'pause');
      // O select "Mover para" do card (`ms-status`), com as etapas do dev.
      if (etapasDoSeletor(m, contexto()).length) poe('moverPara', 'Mover para…', 'board');
    }
    /* O QA PAUSA E RETOMA DIRETO (23/12/2026), sem pedir ao PM/PO: pausou,
       para na hora. Rota `qa-pausa`. No proprio card o dev continua pedindo. */
    if (P && H.souQa && H.souQa() && papel !== 'admin' && !(papel === 'dev' && minha(m))) {
      if (sit === 'pausada') poe('qaRetomar', 'Retomar', 'refresh', 'btn', 'Retoma na hora; os dias parados somam à entrega');
      else if (aberta) poe('qaPausar', 'Pausar', 'pause', 'btn', 'Como QA, a pausa vale na hora, sem aprovação');
    }
    /* A ESTEIRA DE QA (EP-035): o QA (inclusive o isolado, sem papel de
       trabalho) e o PM/PO andam o card por aqui, pela rota `qa-mover`. */
    /* VALIDADO NA VALIDACAO DA AREA (22/12/2026): so o QA ou o produto, e nunca o
       dev do card. No lugar do "Registrar aceite do solicitante". */
    if (col === 'validacao_area' && HO && HO.podeValidarArea && !HO.areaValidada(m) && HO.podeValidarArea(AX.APP.eu, minha(m))) {
      poe('validarArea', 'Validado', 'check', 'btnp', 'Marca a entrega como validada (texto e evidências opcionais) e já envia ao PM/PO');
    }
    if (destinosQa(m, contexto()).length) poe('andarQa', 'Esteira de QA…', 'check', 'btn', 'Passo do QA ou do PM/PO, ou devolver ao dev com o motivo');
    var abQa = passagemAbertaQa(m);
    if (abQa && !abQa.inicio_em && destinosQa(m, contexto()).some(function (o) { return o.doQa; })) poe('iniciarTeste', 'Iniciar teste', 'clock', 'btnp', 'Marca o início do teste: conta o tempo na fila e o tempo testando');
    return out;
  }

  /** O botao de uma acao. `extra` vira data-axa-<chave>. */
  function botao(acao, m, rotulo, cls, o) {
    o = o || {};
    var ex = '';
    Object.keys(o.dados || {}).forEach(function (k) { ex += ' data-axa-' + k + '="' + H.esc(o.dados[k]) + '"'; });
    return '<button type="button" class="' + (cls || 'btn') + '" data-axa-acao="' + H.esc(acao) + '" data-axa-id="' + H.esc(m.id) + '"' + ex +
      (o.titulo ? ' title="' + H.esc(o.titulo) + '"' : '') + (o.desligado ? ' disabled' : '') + (o.descrito ? ' aria-describedby="' + H.esc(o.descrito) + '"' : '') + '>' +
      (o.ico ? H.ico(o.ico) + ' ' : '') + H.esc(rotulo) + '</button>';
  }

  // ── Os gestos: cada um pergunta o que falta e grava ──────────────────
  /** O texto do caso de uso, com os dados de agora (`cuTextoNovo`, admin.html). */
  function textoCasoUso(m) {
    var R = raiz.REQUISITOS;
    return R ? R.casoDeUso(m, { tema: H.tema(m.tema_id), hoje: H.hoje() }) : '';
  }
  function rotEtapa(k) { return (H.ETAPA_POR_ID[k] || {}).rotulo || rotulo(k); }
  function cod(m) { return m.codigo || m.titulo || ''; }
  /** Valida a regra DENTRO da caixa: a recusa aparece ao lado do campo. */
  /* O que falta num campo do FORMULARIO (responsavel, sprint, horas...) nao
     se resolve na caixa: ela deixa passar, e a recusa abre o formulario la. */
  var NO_FORM = { dev: 1, sprint: 1, solicitante: 1, horas: 1, tema: 1 };
  function validaCom(acao, m, fixo) {
    return function (v) {
      var r = REGRAS[acao](m, Object.assign({}, fixo || {}, v), contexto());
      if (r.ok || (NO_FORM[r.campo] && !(fixo && fixo.naCaixa && fixo.naCaixa[r.campo]))) return '';
      return { erro: r.erro, campo: r.campo };
    };
  }

  /* A APROVACAO PARCIAL (22/12/2026): o QA aprova o que passou e abre as
     tasks do que ficou de fora; elas caem no Backlog (30/12/2026: so o produto
     aloca sprint), com o mesmo dev e a mencao a este card. Ate 3 por vez nesta caixa. */
  var PARCIAL_SLOTS = 3;
  function tasksDaCaixaParcial(v) {
    var l = [];
    for (var i = 1; i <= PARCIAL_SLOTS; i++) {
      var t = txt(v && v['titulo' + i]), f = txt(v && v['falta' + i]);
      if (t || f) l.push({ titulo: t, falta: f });
    }
    return l;
  }
  function validaTasksParcial(v) {
    var l = tasksDaCaixaParcial(v);
    if (!l.length) return 'Abra ao menos uma task com o que ficou de fora.';
    if (l.some(function (t) { return t.titulo.length < 5 || t.falta.length < 10; })) return 'Cada task precisa de título (pelo menos 5 caracteres) e do que falta fazer (pelo menos 10).';
    return '';
  }

  /** O passo do espaco do QA: `aprovar` (Aprovado / Validado), `parcial`
   *  (aprovado parcialmente, com tasks novas), `negar` (volta ao dev, com o
   *  motivo) ou `reprovar` (fix no Teste de Release). */
  async function passoDoEspacoQa(m, el, tipo) {
    var e = espacoQa(m, contexto());
    if (!e || !(e.analise || e.release)) { H.toast('Pela esteira de QA, este card não anda por você agora.', 'erro'); return; }
    var bloco = el && el.closest ? el.closest('[data-qa-bloco]') : null;
    var ta = bloco && bloco.querySelector('[data-qa-texto]'), fi = bloco && bloco.querySelector('[data-qa-arq]');
    var texto = txt(ta && ta.value);
    var arquivos = arquivosDe(fi);
    var foco = function (msg) { H.toast(msg, 'erro'); if (ta && ta.focus) ta.focus(); };
    if (tipo === 'aprovar' && e.analise && texto.length < 10) return foco('Para aprovar, escreva a análise do QA: o que foi testado (pelo menos 10 caracteres). O anexo é opcional.');
    if (tipo === 'parcial' && !e.analise) { H.toast('A aprovação parcial é da Análise QA.', 'erro'); return; }
    if (tipo === 'parcial' && texto.length < 10) return foco('Para aprovar parcialmente, escreva a análise do QA: o que passou e o que ficou de fora (pelo menos 10 caracteres).');
    if (tipo === 'negar' && texto.length < 10) return foco('Para negar, escreva o motivo (pelo menos 10 caracteres): é o que o dev lê.');
    if (tipo === 'reprovar' && (texto.length < 10 || !arquivos.length)) return foco('Para reprovar no release, escreva o motivo (pelo menos 10 caracteres) e anexe ao menos uma evidência.');
    if ((tipo === 'aprovar' || tipo === 'parcial') && !e.proximo) { H.toast('Não há passo do QA a partir desta etapa.', 'erro'); return; }
    var tasks = null;
    if (tipo === 'parcial') {
      var campos = [];
      for (var k = 1; k <= PARCIAL_SLOTS; k++) {
        campos.push({ nome: 'titulo' + k, rotulo: 'Task ' + k + ' · título' + (k === 1 ? '' : ' (opcional)'), tipo: 'texto', max: 200, obrig: k === 1 });
        campos.push({ nome: 'falta' + k, rotulo: 'Task ' + k + ' · o que falta fazer', tipo: 'area', linhas: 2, max: 3000, obrig: k === 1 });
      }
      var vp = await caixa({ titulo: 'Aprovado parcial · ' + cod(m),
        texto: cod(m) + ' segue para ' + rotEtapa(e.proximo) + ' com a tag "Aprovado parcial". As tasks abaixo nascem no Backlog, com o mesmo dev e a menção a ' + cod(m) + '.',
        campos: campos, ok: 'Aprovar parcialmente', valida: validaTasksParcial });
      if (!vp) return;
      tasks = tasksDaCaixaParcial(vp);
    }
    if (tipo === 'negar' && !(e.analise || e.devolve)) { H.toast('Daqui o card não volta ao dev.', 'erro'); return; }
    if (tipo === 'reprovar' && !e.reprova) { H.toast('Reprovar no release é do fix (Sustentação).', 'erro'); return; }
    var corpo = { id: m.id, codigo: m.codigo || '' };
    if (tipo === 'aprovar') { corpo.etapa = e.proximo; corpo.roteiro = texto; corpo.motivo = ''; }
    else if (tipo === 'parcial') { corpo.etapa = e.proximo; corpo.roteiro = texto; corpo.motivo = ''; corpo.parcial = true; corpo.tasks = tasks; }
    else if (tipo === 'negar') { corpo.etapa = 'em_andamento'; corpo.motivo = texto; corpo.roteiro = ''; }
    else { corpo.etapa = ''; corpo.reprovar = true; corpo.motivo = texto; corpo.roteiro = ''; }
    if (arquivos.length) {
      corpo.evidencias = [];
      for (var i = 0; i < arquivos.length; i++) {
        try { corpo.evidencias.push(await subirComSelo(arquivos[i], i, arquivos.length)); }
        catch (exA) { H.toast((exA && exA.message) || 'Não foi possível enviar o anexo.', 'erro'); return; }
      }
    }
    try {
      var rq = await comSelo('Gravando ' + cod(m) + '…', function () { return H.api('qa-mover', corpo); });
      if (rq && rq.release) H.toast('Release ' + (rq.release.versao || rq.release.id) + ': relatório com ' + rq.release.cards + ' card(s); GitHub ' + rq.release.git + '.',
                                    /^publicado/.test(rq.release.git) ? '' : 'erro');
      var pz = rq && rq.parcial;
      if (tipo === 'parcial') H.toast(cod(m) + ': aprovado parcialmente — agora em ' + rotEtapa(e.proximo) + '. ' +
        (pz ? 'Aberta(s) no Backlog: ' + pz.tasks.map(function (t) { return t.codigo || t.titulo; }).join(', ') + '.' : ''));
      else H.toast(cod(m) + ': ' + (tipo === 'reprovar' ? 'reprovado no release; aberta a Sustentação ' + ((rq && rq.sustentacao && rq.sustentacao.codigo) || '') + '.'
        : tipo === 'negar' ? 'negado — voltou ao dev (Em andamento).' : 'aprovado — agora em ' + rotEtapa(e.proximo) + '.'));
      await recarregarComSelo();
    } catch (ex) { H.toast(ex.message || 'Não foi possível gravar.', 'erro'); }
  }

  var GESTOS = {
    editar: function (m) { if (raiz.AXIS_FORM) raiz.AXIS_FORM.abrir(m); },

    mover: function (m, el) {
      var destino = el && el.getAttribute('data-axa-destino');
      return aplicar('mover', m, { destino: destino });
    },

    /* O SELETOR UNICO (`etapasDoSeletor`): um select, como o do card antigo.
       Mover grava aqui; Negada pede o motivo e a entrega pede as horas e o
       texto, cada uma na caixa do proprio gesto. */
    moverPara: async function (m) {
      var ops = etapasDoSeletor(m, contexto());
      if (!ops.length) { H.toast('Pelo seu perfil, esta demanda não muda de etapa daqui.', 'erro'); return; }
      var achar = function (v) { return ops.find(function (o) { return o.v === v; }) || null; };
      var v = await caixa({ titulo: 'Mover ' + cod(m), texto: 'Hoje em ' + rotEtapa(etapa(m) || H.colunaDe(m)) + '. A regra de cada etapa é conferida antes de gravar.',
        campos: [{ nome: 'destino', rotulo: 'Mover para', tipo: 'lista', valor: '', obrig: true,
                   opcoes: [{ v: '', r: '— escolha a etapa —' }].concat(ops.map(function (o) { return { v: o.v, r: o.r }; })),
                   nota: ops.some(function (o) { return o.via === 'entregar'; }) ? 'Mandar para a área ou entregar pede as horas e o que foi implementado.' : '' }]
          .concat(esteiraVale(m, contexto()) && !ehDev(contexto()) ? [{ nome: 'motivo', rotulo: 'Motivo', tipo: 'area', valor: '',
                   nota: 'Obrigatório quando o movimento sai do caminho da esteira de QA (pelo menos 10 caracteres).' }] : []),
        ok: 'Mover', valida: function (x) { var o = achar(x.destino); return o && o.via === 'mover' ? validaCom('mover', m)(x) : ''; } });
      var op = v && achar(v.destino);
      if (!op) return;
      if (op.via === 'negar') return GESTOS.negar(m);
      if (op.via === 'entregar') return GESTOS.entregar(m, { getAttribute: function () { return op.v; } });
      return aplicar('mover', m, { destino: op.v, motivo: v.motivo || '' });
    },

    /* A ESTEIRA DE QA (EP-035, AX-2651): o passo pela rota `qa-mover`, que
       confere tudo no servidor. Devolver pede o motivo; sair da Validacao da
       area registra o aceite do solicitante quando ainda falta. */
    andarQa: async function (m) {
      var ops = destinosQa(m, contexto());
      if (!ops.length) { H.toast('Pela esteira de QA, este card não anda por você.', 'erro'); return; }
      /* O TESTE DE RELEASE (AX-2654): concluir pede o checklist; o fix reprovado
         nao volta, conclui e abre um card de Sustentacao ligado. */
      var noRelease = etapa(m) === 'teste_release' && ops.some(function (o) { return o.doQa; });
      var podeReprovar = noRelease && caminhoQa(m) === 'fix';
      var opsLista = ops.map(function (o) { return { v: o.v, r: o.r }; });
      if (podeReprovar) opsLista.push({ v: '__reprovar', r: 'Reprovar no release (conclui e abre Sustentação ligada)' });
      var campos = [{ nome: 'destino', rotulo: 'Levar para', tipo: 'lista', valor: '',
                      opcoes: [{ v: '', r: '— fica nesta etapa —' }].concat(opsLista) },
                    { nome: 'motivo', rotulo: 'Motivo (obrigatório para devolver ao dev)', tipo: 'area', valor: '' },
                    // QUEM TESTA (AX-2652): o PM/PO ou o QA passa o teste a outro QA ativo.
                    { nome: 'qa', rotulo: 'QA que testa (nome nas demandas)', valor: txt(m.qa) },
                    // O PASSO DO QA LEVA ROTEIRO E EVIDENCIA (AX-2653); o servidor recusa sem eles.
                    { nome: 'roteiro', rotulo: noRelease ? 'Observação (opcional)' : 'Análise do QA: o que foi testado (obrigatória para seguir)', tipo: 'area', valor: '' },
                    { nome: 'evidencias', rotulo: 'Evidências (opcional): print, vídeo ou log', tipo: 'arquivos',
                      aceita: '.png,.jpg,.jpeg,.gif,.webp,.pdf,.mp4,.webm,.log,.txt' }];
      var v = await caixa({ titulo: 'Esteira de QA · ' + cod(m), texto: 'Hoje em ' + rotEtapa(etapa(m)) + '. O servidor confere o caminho do tipo do card antes de gravar.',
        campos: campos, ok: 'Gravar',
        valida: function (x) {
          var o = ops.find(function (p) { return p.v === x.destino; });
          /* SEM DESTINO A ANALISE NAO GRAVA (22/12/2026, "ao salvar analise de QA
             nao esta salvando"): a caixa fechava calada com o texto escrito. */
          if (!x.destino && txt(x.qa) === txt(m.qa) && (txt(x.roteiro) || txt(x.motivo) || (x.evidencias || []).length)) {
            return { erro: 'Escolha para onde levar o card: a análise só grava junto com o passo (Aprovado ou devolver ao dev).', campo: 'destino' };
          }
          if (x.destino === '__reprovar' && (txt(x.motivo).length < 10 || !(x.evidencias || []).length)) {
            return { erro: 'Para reprovar, diga o motivo (pelo menos 10 caracteres) e anexe ao menos uma evidência.', campo: txt(x.motivo).length < 10 ? 'motivo' : 'evidencias' };
          }
          if (o && o.devolve && txt(x.motivo).length < 10) return { erro: 'Diga o motivo da devolução (pelo menos 10 caracteres): é o que o dev lê.', campo: 'motivo' };
          if (o && o.doQa && !noRelease && txt(x.roteiro).length < 10) {
            return { erro: 'Para seguir, escreva a análise do QA: o que foi testado (pelo menos 10 caracteres).', campo: 'roteiro' };
          }
          return '';
        } });
      if (!v) return;
      var trocaQa = txt(v.qa) !== txt(m.qa);
      if (!v.destino && !trocaQa) return;
      var reprova = v.destino === '__reprovar';
      var corpo = { id: m.id, codigo: m.codigo || '', etapa: reprova ? '' : (v.destino || ''), motivo: txt(v.motivo), roteiro: txt(v.roteiro) };
      if (reprova) corpo.reprovar = true;
      if (trocaQa) corpo.qa = txt(v.qa);
      if ((v.evidencias || []).length) {
        corpo.evidencias = [];
        for (var iE = 0; iE < v.evidencias.length; iE++) {
          try { corpo.evidencias.push(await subirComSelo(v.evidencias[iE], iE, v.evidencias.length)); }
          catch (exE) { H.toast((exE && exE.message) || 'Não foi possível enviar a evidência.', 'erro'); return; }
        }
      }
      try {
        var rq = await comSelo('Gravando ' + cod(m) + '…', function () { return H.api('qa-mover', corpo); });
        // A RELEASE DOCUMENTADA (AX-2655): o relatorio e o GitHub, refeitos a cada card.
        if (rq && rq.release) H.toast('Release ' + (rq.release.versao || rq.release.id) + ': relatório com ' + rq.release.cards + ' card(s); GitHub ' + rq.release.git + '.',
                                      /^publicado/.test(rq.release.git) ? '' : 'erro');
        if (reprova) H.toast(cod(m) + ': reprovado no release; aberta a Sustentação ' + ((rq && rq.sustentacao && rq.sustentacao.codigo) || '') + '.');
        else H.toast(cod(m) + ': ' + (!v.destino ? 'o teste agora é de ' + (txt(v.qa) || 'ninguém') + '.'
          : v.destino === 'em_andamento' ? 'devolvida ao dev.' : 'agora em ' + rotEtapa(v.destino) + '.'));
        await recarregarComSelo();
      } catch (e) {
        H.toast(e.message || 'Não foi possível.', 'erro');
      }
    },

    /* O ESPACO DO QA (22/12/2026): os botoes do quadro do QA no card leem o
       texto e os anexos do proprio bloco e gravam pela rota `qa-mover`. */
    qaAprovar: function (m, el) { return passoDoEspacoQa(m, el, 'aprovar'); },
    qaParcial: function (m, el) { return passoDoEspacoQa(m, el, 'parcial'); },
    qaNegar: function (m, el) { return passoDoEspacoQa(m, el, 'negar'); },
    qaReprovar: function (m, el) { return passoDoEspacoQa(m, el, 'reprovar'); },

    /* INICIAR TESTE (AX-2653): marca o inicio da passagem aberta. */
    iniciarTeste: async function (m) {
      try {
        await comSelo('Gravando ' + cod(m) + '…', function () { return H.api('qa-mover', { id: m.id, codigo: m.codigo || '', iniciar: true }); });
        H.toast(cod(m) + ': teste iniciado.');
        await recarregarComSelo();
      } catch (e) { H.toast(e.message || 'Não foi possível.', 'erro'); }
    },

    /* A ESTRELA (`destaqueAlterna`): um clique grava, sem caixa. */
    destaque: function (m) { return aplicar('destaque', m, {}); },

    /* EPICO (08/12/2026): converter (ou desfazer) pede confirmacao, porque
       apaga os pontos e as horas proprios da task e a tira da sprint. */
    epico: async function (m) {
      var vira = !(m && m.epico === true);
      var v = await caixa({ titulo: (vira ? 'Converter ' : 'Desfazer o épico ') + cod(m),
        texto: vira
          ? 'A task vira épico: o vínculo com as subtasks continua, pontos e horas passam a ser a soma das subtasks e o épico não conta em sprint nenhuma. Os pontos e horas próprios dela são apagados e, se estiver numa sprint, ela sai da sprint. Para encerrar, toda subtask precisa estar numa sprint.'
          : 'Volta a ser uma task comum, sem pontos: a pontuação dela sai do Poker.',
        campos: [], ok: vira ? 'Converter em épico' : 'Desfazer épico' });
      if (!v) return;
      return aplicar('epico', m, {});
    },

    /* AS ASSINATURAS DO SPIKE (`spikeAssinar`, admin.html): rota propria, e
       quem assina vem da SESSAO no Worker — a tela nao manda nome. Depois,
       le a base de novo: quantas valem depende de quem aprova agora. */
    spikeAssinar: function (m) { return assinaSpike(m, true); },
    spikeRetirar: function (m) { return assinaSpike(m, false); },

    /* O CODIGO NO GIT (07/12/2026): a entrega sem codigo anda com a justificativa
       do dev aprovada pela area de produto. Rotas proprias; quem escreve e quem
       decide vem da SESSAO no Worker. */
    gitJustificar: async function (m) {
      var v = await caixa({ titulo: 'Justificar ' + cod(m) + ' sem código no git',
        texto: 'O QA (ou a área de produto) aprova ou recusa. Aprovada, a entrega anda sem branch e sem main; recusada na etapa do QA, o card volta para você.',
        campos: [{ nome: 'texto', rotulo: 'Por que esta entrega não tem código no git', tipo: 'area',
                   dica: 'Ex.: configuração feita direto no painel do Bitrix, sem código', obrig: true }],
        ok: 'Enviar para o produto' });
      if (!v) return;
      return chamaGit('git-justificar', m, { texto: v.texto }, 'Justificativa enviada. O QA (ou a área de produto) decide.');
    },
    /* A TRILHA DO GIT A PEDIDO (11/12/2026): atualiza DEV / HML / PROD do card
       e conclui o Release que ja chegou a main. */
    gitConferir: function (m) {
      return chamaGit('git-conferir', m, {}, 'Trilha do git conferida no GitHub.');
    },
    gitAprovar: function (m) {
      return chamaGit('git-justificativa-decidir', m, { decisao: 'aprovar' }, 'Justificativa aprovada: a entrega pode seguir sem código no git.');
    },
    gitRecusar: async function (m) {
      var v = await caixa({ titulo: 'Recusar a justificativa de ' + cod(m),
        texto: ['analise_qa', 'validacao_area'].indexOf(etapa(m)) >= 0 && esteiraVale(m, contexto())
          ? 'O card volta ao dev (Em andamento) com este motivo, contado como devolução. Ele sobe o código ou justifica de novo.'
          : 'O dev lê o motivo e pode justificar de novo ou levar o código para o git.',
        campos: [{ nome: 'motivo', rotulo: 'Motivo da recusa', tipo: 'area', obrig: true }], ok: 'Recusar' });
      if (!v) return;
      return chamaGit('git-justificativa-decidir', m, { decisao: 'recusar', motivo: v.motivo }, 'Justificativa recusada.' +
        (['analise_qa', 'validacao_area'].indexOf(etapa(m)) >= 0 && esteiraVale(m, contexto()) ? ' O card voltou ao dev.' : ''));
    },

    validar: async function (m) {
      var aviso = String(m.implementacao || '').trim() ? '' : '\n\nO dev não descreveu o que foi implementado: sem esse texto o relatório do comitê fica vazio para esta demanda.';
      /* SEM SPRINT (24/11/2026): o time de produto conclui sem bloqueio; a
         caixa so avisa que a demanda fica marcada. Os demais recebem a recusa
         da regra (`validar`). */
      var SP = raiz.SPRINTPO;
      if (SP && !SP.doPO(m)) aviso += '\n\nSem sprint: a demanda fica marcada como concluída fora do planejamento.';
      var direto = vaiDiretoAoConcluido(m);
      var HOg = raiz.HOMOLOGACAO, semVal = !!(HOg && HOg.semValidacaoDaArea && HOg.semValidacaoDaArea(m));
      var v = await caixa({ titulo: (semVal ? 'Concluir sem produção ' : 'Aprovar ') + cod(m), texto: semVal
        ? '"' + (m.titulo || '') + '" subiu ao PM/PO sem a validação da área (QA ou produto): fica só em homologação e não vai para produção. Passa para Concluído, marcada como sem produção, com o seu nome.' + aviso
        : '"' + (m.titulo || '') + '" passa para ' +
        (direto ? 'Concluído' : 'Release (conclui sozinha quando o código chegar à main)') + ', com o seu nome como quem validou.' + aviso,
        ok: semVal ? 'Concluir sem produção' : 'Aprovar', verde: !semVal, valida: validaCom('validar', m) });
      if (v) return aplicar('validar', m, {});
    },

    devolver: async function (m) {
      var v = await caixa({ titulo: 'Devolver ' + cod(m) + ' ao dev',
        texto: 'A demanda volta para ' + rotEtapa((raiz.DEVOLUCAO && raiz.DEVOLUCAO.ETAPA_AO_DEVOLVER) || 'planejado') + ', na fila do dev. Este texto é o que ele vai ler — sem ele, a próxima entrega vem igual.',
        campos: [{ nome: 'obs', rotulo: 'Motivo da devolução', tipo: 'area', dica: 'Ex.: o cálculo do saldo não considera estorno; refazer com o caso do print', obrig: true }],
        ok: 'Devolver', perigo: true, valida: validaCom('devolver', m) });
      if (v) return aplicar('devolver', m, v);
    },

    /* VALIDADO (22/12/2026): no card (`entregaSec`) o texto e os arquivos vem do
       proprio bloco; de outro lugar, uma caixa. A rota `validar-area` confere
       quem valida (QA ou produto), grava e envia ao PM/PO. */
    validarArea: async function (m, el) {
      var bloco = el && el.closest ? el.closest('[data-va-bloco]') : null;
      var texto = '', arquivos = [];
      if (bloco) {
        var ta = bloco.querySelector('[data-va-texto]'), fi = bloco.querySelector('[data-va-arq]');
        texto = txt(ta && ta.value);
        arquivos = arquivosDe(fi);
      } else {
        var v = await caixa({ titulo: 'Validar ' + cod(m) + ' na área',
          texto: 'Marca a entrega como validada, com o seu nome, e já envia ao PM/PO. Com a validação, pode subir para produção.',
          campos: [{ nome: 'texto', rotulo: 'Observação (opcional)', tipo: 'area', valor: '' },
                   { nome: 'evidencias', rotulo: 'Evidências (opcional): print, vídeo, PDF ou log', tipo: 'arquivos',
                     aceita: '.png,.jpg,.jpeg,.gif,.webp,.pdf,.mp4,.webm,.log,.txt' }],
          ok: 'Validado', verde: true });
        if (!v) return;
        texto = txt(v.texto); arquivos = v.evidencias || [];
      }
      var corpo = { id: m.id, codigo: m.codigo || '', texto: texto, evidencias: [] };
      for (var i = 0; i < arquivos.length; i++) {
        try { corpo.evidencias.push(await subirComSelo(arquivos[i], i, arquivos.length)); }
        catch (exA) { H.toast((exA && exA.message) || 'Não foi possível enviar a evidência.', 'erro'); return; }
      }
      try {
        await comSelo('Gravando ' + cod(m) + '…', function () { return H.api('validar-area', corpo); });
        H.toast(cod(m) + ': validado — agora em ' + rotEtapa('validacao') + '.');
        await recarregarComSelo();
      } catch (e) { H.toast(e.message || 'Não foi possível validar.', 'erro'); }
    },

    homologar: async function (m) {
      var HO = raiz.HOMOLOGACAO;
      var sol = HO ? HO.solicitante(m) : (m.solicitante || '');
      var v = await caixa({ titulo: 'Aceite do solicitante · ' + cod(m),
        texto: (sol ? 'Solicitante: ' + sol + ' — é quem aceita a entrega, conferida em homologação.' : 'Esta demanda está sem solicitante: é ele quem aceita a entrega.') +
          ' Registrar não move a demanda: enviar ao PM/PO é o passo seguinte.',
        campos: [{ nome: 'quem', rotulo: 'Quem aceitou', valor: sol, dica: 'Nome do solicitante (ou de quem respondeu por ele)', obrig: true },
                 { nome: 'obs', rotulo: 'Evidência (opcional)', dica: 'Ex.: aceite por e-mail em 10/12; conferido em hml com a área' }],
        ok: 'Registrar aceite', valida: validaCom('homologar', m) });
      if (v) return aplicar('homologar', m, v);
    },

    replanejar: async function (m) {
      var pz = H.prazoDe(m);
      var v = await caixa({ titulo: 'Replanejar o prazo de ' + cod(m),
        texto: (m.entrega ? 'Entrega combinada: ' + H.dma(m.entrega) + (pz && pz !== m.entrega ? ' (hoje vale ' + H.dma(pz) + ', com a pausa).' : '.') : 'Sem entrega combinada.') +
          ' A remarcação fica no histórico da demanda. Para parar o relógio por algo de fora do time, use Pausar.',
        campos: [{ nome: 'entrega', rotulo: 'Nova entrega', tipo: 'data', valor: m.entrega || '', obrig: true }],
        ok: 'Replanejar', valida: validaCom('replanejar', m) });
      if (v) return aplicar('replanejar', m, v);
    },

    pausar: async function (m) {
      var v = await caixa({ titulo: 'Pausar ' + cod(m),
        texto: 'O prazo para de correr enquanto ela estiver pausada, e os dias parados são somados à entrega ao retomar. O motivo justifica isso depois.',
        campos: [{ nome: 'motivo', rotulo: 'Motivo', tipo: 'area', dica: 'Ex.: aguardando retorno do banco sobre o layout do arquivo', obrig: true }].concat(camposTerceiro()),
        ok: 'Pausar', valida: validaCom('pausar', m) });
      if (v) return aplicar('pausar', m, v);
    },

    /* O QA PAUSA DIRETO (rota `qa-pausa`): vale na hora, sem aprovacao. */
    qaPausar: async function (m) {
      var v = await caixa({ titulo: 'Pausar ' + cod(m),
        texto: 'Como QA, a pausa vale na hora, sem aprovação. O prazo para de correr e os dias parados somam à entrega ao retomar.' +
          (raiz.PAUSA && raiz.PAUSA.pedido(m) ? ' Havia um pedido de pausa do dev: ela vale desde o pedido.' : ''),
        campos: [{ nome: 'motivo', rotulo: 'Motivo', tipo: 'area', dica: 'Ex.: ambiente de homologação fora do ar', obrig: true }].concat(camposTerceiro()),
        ok: 'Pausar' });
      if (!v) return;
      try {
        await comSelo('Gravando ' + cod(m) + '…', function () {
          return H.api('qa-pausa', { id: m.id, codigo: m.codigo || '', op: 'pausar', motivo: txt(v.motivo),
                                     terceiro: txt(v.terceiro), contato: txt(v.contato), retorno: txt(v.retorno) });
        });
        H.toast(cod(m) + ': pausada.');
        await recarregarComSelo();
      } catch (e) { H.toast(e.message || 'Não foi possível pausar.', 'erro'); }
    },
    qaRetomar: async function (m) {
      var v = await caixa({ titulo: 'Retomar ' + cod(m), texto: 'A demanda volta a correr agora; os dias parados somam à entrega.', ok: 'Retomar' });
      if (!v) return;
      try {
        await comSelo('Gravando ' + cod(m) + '…', function () { return H.api('qa-pausa', { id: m.id, codigo: m.codigo || '', op: 'retomar' }); });
        H.toast(cod(m) + ': retomada.');
        await recarregarComSelo();
      } catch (e) { H.toast(e.message || 'Não foi possível retomar.', 'erro'); }
    },

    pedirPausa: async function (m) {
      var v = await caixa({ titulo: 'Pedir pausa de ' + cod(m),
        texto: 'O pedido vai para o PM/PO. Enquanto ele não responde o prazo segue correndo, mas, aprovado, a pausa vale DESDE HOJE — a espera pela resposta não é cobrada de você.',
        campos: [{ nome: 'motivo', rotulo: 'Justificativa', tipo: 'area', dica: 'Ex.: aguardando retorno do banco sobre o layout do arquivo', obrig: true }].concat(camposTerceiro()),
        ok: 'Pedir pausa', valida: validaCom('pedirPausa', m) });
      if (v) return aplicar('pedirPausa', m, v);
    },

    desistirPausa: async function (m) {
      var v = await caixa({ titulo: 'Cancelar o pedido de pausa', texto: 'O pedido some e a demanda segue como estava. Você pode pedir de novo depois.', ok: 'Cancelar o pedido' });
      if (v) return aplicar('desistirPausa', m, {});
    },

    aprovarPausa: async function (m) {
      var ped = raiz.PAUSA ? raiz.PAUSA.pedido(m) : null;
      if (!ped) { H.toast('Não há pedido de pausa nesta demanda.', 'erro'); return; }
      var dias = raiz.PAUSA.diasEntre(ped.em, H.hoje());
      var v = await caixa({ titulo: 'Aprovar a pausa de ' + cod(m),
        texto: (ped.por || 'O dev') + ' pediu em ' + H.dma(ped.em) + '. A pausa passa a valer desde ' + H.dma(ped.em) + '.' +
          (ped.terceiro ? '\nAguardando o terceiro: ' + ped.terceiro.nome + (ped.terceiro.retorno ? ' (retorno prometido ' + H.dma(ped.terceiro.retorno) + ')' : '') + '.' : '') +
          (dias ? '\nOs ' + H.plural(dias, 'dia', 'dias') + ' de espera pela sua resposta entram na pausa, e não como atraso do dev.' : '') + '\nMotivo: ' + ped.motivo,
        ok: 'Aprovar', verde: true });
      if (v) return aplicar('aprovarPausa', m, {});
    },

    recusarPausa: async function (m) {
      var ped = raiz.PAUSA ? raiz.PAUSA.pedido(m) : null;
      if (!ped) { H.toast('Não há pedido de pausa nesta demanda.', 'erro'); return; }
      var v = await caixa({ titulo: 'Recusar a pausa de ' + cod(m),
        texto: 'O dev pediu: "' + ped.motivo + '". Diga por que a demanda deve seguir correndo — é isso que ele vai ler no card.',
        campos: [{ nome: 'motivo', rotulo: 'Motivo da recusa', tipo: 'area', dica: 'Ex.: o fornecedor respondeu ontem, dá para seguir pelo caminho B', obrig: true }],
        ok: 'Recusar', perigo: true, valida: validaCom('recusarPausa', m) });
      if (v) return aplicar('recusarPausa', m, v);
    },

    retomar: async function (m) {
      var r = REGRAS.retomar(m, {}, contexto());
      if (!r.ok) { recusa(m, r); return; }
      var v = await caixa({ titulo: 'Retomar ' + cod(m),
        texto: 'Ficou ' + H.plural(r.dias, 'dia', 'dias') + ' pausada.' + (m.entrega && r.patch.entrega !== m.entrega ? '\nA entrega passa de ' + H.dma(m.entrega) + ' para ' + H.dma(r.patch.entrega) + '.' : ''),
        ok: 'Retomar' });
      if (v) return grava(m, r);
    },

    negar: async function (m) {
      var v = await caixa({ titulo: 'Negar ' + cod(m), texto: 'A demanda sai do fluxo. O motivo fica registrado e é o que o solicitante vai ler.',
        campos: [{ nome: 'motivo', rotulo: 'Motivo da negativa', tipo: 'area', valor: m.motivo_negacao || '', obrig: true }],
        ok: 'Negar', perigo: true, valida: validaCom('negar', m) });
      if (v) return aplicar('negar', m, v);
    },

    /* EXCLUIR (`kbExcluir`): a pergunta traz o NOME da demanda — "nao ha como
       desfazer" sem dizer qual ensina a clicar sem ler. "Removida" so depois
       de o servidor confirmar (`mPersistir` do admin). */
    excluir: async function (m) {
      var r = REGRAS.excluir(m, {}, contexto());
      if (!r.ok) { recusa(m, r); return; }
      var nome = (m.codigo ? m.codigo + ' · ' : '') + (m.titulo || '(sem título)');
      var v = await caixa({ titulo: 'Excluir ' + (m.codigo || 'demanda'),
        texto: '"' + nome + '" sai do quadro e de todos os relatórios. Não há como desfazer.', ok: 'Excluir', perigo: true });
      if (v) return gravaExclusao(r);
    },

    /* O CASO DE USO (o painel `m-caso-uso` do editor do admin): o texto e
       montado da demanda (`REQUISITOS.casoDeUso`), ajustado na caixa do Item
       (#it-cu-texto) e, marcado como enviado, guardado no card. */
    casoUsoGerar: function (m) {
      var t = document.getElementById('it-cu-texto');
      if (t) { t.value = textoCasoUso(m); H.toast('Caso de uso montado de novo a partir da demanda.'); }
    },
    casoUsoCopiar: async function (m) {
      var t = document.getElementById('it-cu-texto');
      var v = t ? t.value : textoCasoUso(m);
      try { await navigator.clipboard.writeText(v); H.toast('Caso de uso copiado.'); }
      catch (_) { if (t) t.select(); H.toast('Selecionei o texto: copie com Ctrl+C.'); }
    },
    casoUsoImprimir: function (m) {
      var R = raiz.REQUISITOS;
      if (!R) return;
      var t = document.getElementById('it-cu-texto');
      var w = window.open('', '_blank');
      if (!w) { H.toast('O navegador bloqueou a janela: libere pop-ups para imprimir.', 'erro'); return; }
      w.document.write(R.paginaImpressao(t ? t.value : textoCasoUso(m), 'Caso de uso ' + (m.codigo || '')));
      w.document.close(); w.focus(); setTimeout(function () { w.print(); }, 300);
    },
    casoUsoEnviado: async function (m) {
      var t = document.getElementById('it-cu-texto');
      var texto = t ? t.value : textoCasoUso(m);
      var v = await caixa({ titulo: 'Marcar o caso de uso de ' + cod(m) + ' como enviado',
        texto: 'O texto como está agora fica guardado no card: é ele que o usuário aprova, e não o que a demanda virar depois.',
        ok: 'Marquei como enviado', valida: validaCom('casoUso', m, { status: 'enviado', texto: texto }) });
      if (v) return aplicar('casoUso', m, { status: 'enviado', texto: texto });
    },
    casoUsoAprovado: async function (m) {
      var t = document.getElementById('it-cu-texto');
      var fixo = { status: 'aprovado', texto: t ? t.value : '' };
      var v = await caixa({ titulo: 'Usuário aprovou os requisitos de ' + cod(m),
        campos: [{ nome: 'resposta', rotulo: 'Quem aprovou (nome do usuário)', valor: m.solicitante || '', obrig: true }],
        ok: 'Registrar', verde: true, valida: validaCom('casoUso', m, fixo) });
      if (v) return aplicar('casoUso', m, Object.assign({}, fixo, v));
    },
    casoUsoAjustes: async function (m) {
      var t = document.getElementById('it-cu-texto');
      var fixo = { status: 'ajustes', texto: t ? t.value : '' };
      var v = await caixa({ titulo: 'Usuário pediu ajustes em ' + cod(m),
        campos: [{ nome: 'resposta', rotulo: 'O que o usuário pediu para ajustar?', tipo: 'area', obrig: true }],
        ok: 'Registrar', valida: validaCom('casoUso', m, fixo) });
      if (v) return aplicar('casoUso', m, Object.assign({}, fixo, v));
    },

    /* MESCLAR (o "Mesclar outra demanda nesta" do editor do admin). A busca e a
       do `mescBuscar`; com mais de uma candidata a caixa lista as primeiras e
       pede o codigo, em vez de escolher por conta propria. */
    mesclar: async function (m) {
      var c = contexto();
      var escolhida = null;
      var acha = function (termo) {
        var cs = candidatasMescla(m, termo, c.lista);
        var cod = String(termo || '').trim().toUpperCase().replace(/-/g, '');
        var exata = cs.filter(function (x) { return String(x.codigo || '').toUpperCase().replace(/-/g, '') === cod; });
        return exata.length === 1 ? exata : cs;
      };
      var v = await caixa({ titulo: 'Mesclar outra demanda em ' + cod(m),
        texto: 'A demanda escolhida será absorvida por "' + (m.titulo || '') + '". Ela sai do Quadro, do Planejamento e do painel do dev — mas não é apagada: os dados continuam acessíveis por dentro desta, e dá para separar depois.',
        campos: [{ nome: 'busca', rotulo: 'Código ou título da demanda a absorver', dica: 'Ex.: AX-042 ou cobrança', obrig: true,
                   nota: 'Demandas já mescladas, ou que já absorveram outras, não aparecem.' }],
        ok: 'Continuar', valida: function (x) {
          var cs = acha(x.busca);
          if (cs.length === 1) { escolhida = cs[0]; return ''; }
          if (!cs.length) return { erro: 'Nada encontrado com "' + x.busca + '".', campo: 'busca' };
          return { erro: 'Achei ' + cs.length + ': ' + cs.slice(0, 5).map(function (y) { return (y.codigo || '—') + ' ' + y.titulo; }).join(' · ') +
            (cs.length > 5 ? ' …' : '') + '. Digite o código da que quer absorver.', campo: 'busca' };
        } });
      if (!v || !escolhida) return;
      var r = REGRAS.mesclar(m, { filha: escolhida }, contexto());
      if (!r.ok) { recusa(m, r); return; }
      var ok = await caixa({ titulo: 'Mesclar demandas',
        texto: '"' + escolhida.titulo + '" entra em "' + m.titulo + '" e sai do Quadro, do Planejamento e do painel do dev. Ela NÃO é apagada: os dados seguem acessíveis por dentro da principal, e dá para separar depois.',
        ok: 'Mesclar' });
      if (ok) return grava(escolhida, r);
    },

    separar: async function (m) {
      var r = REGRAS.separar(m, {}, contexto());
      if (!r.ok) { recusa(m, r); return; }
      var ok = await caixa({ titulo: 'Separar demanda', texto: '"' + (m.titulo || '') + '" volta para o fluxo no estágio em que estava.', ok: 'Separar' });
      if (ok) return grava(m, r);
    },

    entregar: async function (m, el) {
      var c = contexto();
      var pedido = el && el.getAttribute('data-axa-destino');
      var ds = destinosDeEntrega(m, c);
      if (pedido && ds.indexOf(pedido) >= 0) ds = [pedido].concat(ds.filter(function (d) { return d !== pedido; }));
      if (!ds.length) {
        var hb = raiz.HOMOLOGACAO ? raiz.HOMOLOGACAO.barra(m, H.colunaDe(m) === 'validacao_area' ? 'validacao' : 'validacao_area', c.hoje) : null;
        recusa(m, { erro: hb ? hb.motivo : 'Daqui não há para onde entregar.', campo: hb && hb.campo });
        return;
      }
      var NOTA = { analise_qa: 'O QA testa primeiro. Pede as horas, o que foi implementado e o resumo da entrega.',
                   validacao_area: 'A área (quem pediu) confere primeiro. Pede as horas e o que foi implementado.',
                   validacao: 'Vai direto ao PM/PO. Pede as horas e o que foi implementado.' };
      var campos = [];
      if (ds.length > 1 || H.colunaDe(m) === 'em_andamento') {
        campos.push({ nome: 'destino', rotulo: 'Entregar para', tipo: 'opcoes', valor: ds[0],
          opcoes: ds.map(function (d) { return { v: d, r: rotEtapa(d), d: NOTA[d] }; }) });
      }
      var hz = horasDaEntrega(m, c);
      /* O RASCUNHO DA ENTREGA (PRD RF-09): o que o dev foi escrevendo no Item
         preenche a caixa. Sem rede, segue sem ele — nunca trava a entrega. */
      var rasc = await rascunhoSemEspera(m);
      var hp = horasPlanejadas(m.inicio, m.entrega, (c.D || {}).feriados);
      campos.push({ nome: 'horas', rotulo: 'Horas de desenvolvimento', tipo: 'numero', passo: '0.25', valor: hz.horas, obrig: true,
        nota: [hz.somado ? 'Somado de ' + hz.n + (hz.n === 1 ? ' passo' : ' passos') + ' das subtarefas.' : '',
               hp ? 'Planejado: ' + hp.horas + ' h (' + hp.dias + (hp.dias === 1 ? ' dia útil' : ' dias úteis') + ' × 8 h).' : ''].filter(Boolean).join(' ') });
      campos.push({ nome: 'implementacao', rotulo: 'O que foi implementado', tipo: 'area', valor: m.implementacao || (rasc && rasc.texto) || '', dica: 'É o texto que a área e o PM/PO leem para validar.', obrig: true,
        nota: !m.implementacao && rasc && rasc.texto ? 'Veio do seu rascunho da entrega.' : '' });
      campos.push({ nome: 'resumo', rotulo: 'Resumo da entrega', tipo: 'area', linhas: 2, max: 300, valor: m.resumo_entrega || '', dica: 'Vai para o relatório e a apresentação.',
        obrig: ds.length === 1 && ds[0] === 'analise_qa' });
      var fixo = campos[0].nome === 'destino' ? {} : { destino: ds[0] };
      fixo.naCaixa = { horas: 1 };
      /* SEM CODIGO NO GIT, SO O ALERTA (22/12/2026): o dev entrega; quem decide
         e o QA, que so avanca com o codigo na homolog ou com a justificativa
         aprovada. O campo da justificativa ja vai junto, se ele quiser. */
      /* SEM PR, A JUSTIFICATIVA (onda 3, 27/12/2026). Sem codigo na homolog, a
         caixa pergunta: o PR existe (o QA confere no git) ou nao ha PR — e ai a
         justificativa e obrigatoria ali mesmo, com os 20 caracteres que o Worker
         pede, para nao descobrir depois da entrega que ela nao foi. */
      var semGit = semCodigoNoGit(m, c) && ds.some(function (d) { return d === 'analise_qa' || d === 'validacao_area'; });
      if (semGit) {
        campos.push({ nome: 'git', rotulo: 'Código no git', tipo: 'opcoes', valor: 'tem_pr', obrig: true,
          opcoes: [{ v: 'tem_pr', r: 'Tem PR', d: 'O código ainda não apareceu na homolog; o QA confere no git antes de avançar.' },
                   { v: 'sem_pr', r: 'Não tem PR: vou justificar', d: 'Ex.: estudo sem código, configuração feita direto no painel. O QA (ou a área de produto) aprova a justificativa.' }] });
        campos.push({ nome: 'justificativa', rotulo: 'Justificativa sem PR', tipo: 'area', linhas: 3, obrig: true, quando: { campo: 'git', v: 'sem_pr' },
          dica: 'Por que esta entrega não tem código no git (pelo menos 20 caracteres)',
          nota: 'Se o QA recusar, o card volta para você.' });
      }
      var validaEntrega = validaCom('entregar', m, fixo);
      var v = await caixa({ titulo: 'Registrar entrega de ' + cod(m), campos: campos, ok: 'Registrar entrega',
                            valida: function (x) {
                              if (semGit && x.git === 'sem_pr' && txt(x.justificativa).length < 20) return { erro: 'A justificativa precisa de pelo menos 20 caracteres.', campo: 'justificativa' };
                              var y = Object.assign({}, x); delete y.git; delete y.justificativa;
                              return validaEntrega(y);
                            },
                            texto: semGit ? 'Não encontramos o código de ' + cod(m) + ' na homolog. Diga se tem PR ou justifique.' : '' });
      if (!v) return;
      var justGit = v.git === 'sem_pr' ? txt(v.justificativa) : ''; delete v.justificativa; delete v.git;
      var out = await aplicar('entregar', m, Object.assign({ destino: fixo.destino }, v));
      /* SEM ESPERA: a entrega ja voltou; a justificativa e o rascunho seguem
         por tras, e a tela fica livre. So o resultado da justificativa avisa. */
      if (out && out.ok !== false && justGit.length >= 20) {
        H.api('git-justificar', { id: m.id, texto: justGit }).then(function () { H.toast('Justificativa enviada: o QA decide.'); },
          function (e) { H.toast('A entrega foi registrada, mas a justificativa não: ' + (e.message || 'tente pelo card.'), 'erro'); });
      }
      // Entregue, o rascunho cumpriu o papel: sai do servidor.
      if (out && out.ok !== false && rasc && rasc.texto) { esqueceRascunho(m.id); H.api('rascunho-gravar', { id: m.id, texto: '' }).catch(function () {}); }
      return out;
    }
  };

  /* O RASCUNHO SEM ESPERA (onda 3, 27/12/2026): a caixa de entregar abria so
     depois de `rascunho-ler` voltar do servidor. Agora vem do campo do Item
     (o texto mais novo, ja na tela), da memoria do que o Item leu ou salvou,
     ou do servidor com no maximo 1,2 s de espera — sem ele, a caixa abre vazia. */
  var RASCUNHOS = {};
  function lembraRascunho(id, texto) { if (id) RASCUNHOS[id] = { texto: String(texto || '') }; }
  function esqueceRascunho(id) { delete RASCUNHOS[id]; }
  function rascunhoSemEspera(m) {
    var ta = typeof document !== 'undefined' && document.getElementById('it-rasc');
    if (ta && ta.getAttribute('data-id') === m.id) return Promise.resolve({ texto: ta.value || '' });
    if (RASCUNHOS[m.id]) return Promise.resolve(RASCUNHOS[m.id]);
    var lendo = H.api('rascunho-ler', { id: m.id }).then(function (j) { lembraRascunho(m.id, j && j.texto); return j; }, function () { return null; });
    return Promise.race([lendo, new Promise(function (ok) { setTimeout(function () { ok(null); }, 1200); })]);
  }

  /* AS HORAS PLANEJADAS (PRD RF-11) — a mesma conta do `calcHorasPlanejadas`
     do admin.html: dias uteis (sem fim de semana e sem feriado) de `inicio` a
     `entrega`, inclusive, x 8 h. So uma SUGESTAO na caixa de entregar: as
     horas reais continuam sendo do dev. `null` sem as duas datas. */
  function horasPlanejadas(inicio, entrega, feriados) {
    var a = txt(inicio).slice(0, 10), b = txt(entrega).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b) || b < a) return null;
    var fer = {};
    (feriados || []).forEach(function (f) { var d = f && typeof f === 'object' ? f.data : f; if (d) fer[String(d).slice(0, 10)] = 1; });
    var q = a.split('-'), d = new Date(Date.UTC(+q[0], +q[1] - 1, +q[2])), dias = 0;
    while (d.toISOString().slice(0, 10) <= b) {
      var dw = d.getUTCDay(), iso = d.toISOString().slice(0, 10);
      if (dw !== 0 && dw !== 6 && !fer[iso]) dias++;
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return { dias: dias, horas: dias * 8 };
  }

  // ── Os gestos do painel do dev e a conversa ──────────────────────────
  /** O id de demanda nova (`uid`, dev.html). */
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }
  function patchDe(id, p) { var o = {}; o[id] = p; return o; }

  /* O ENVIO DO ANEXO (`subirAnexo` + `msAddFiles`, dev.html): o binario vai ao
     R2 pelo Worker e a demanda guarda a referencia. Os formatos sao os do
     ANEXOTIPO e o teto e 1,5 MB (`MS_MAX`), conferidos ANTES de subir. */
  var ANEXO_MAX = 1.5 * 1024 * 1024;
  /* O ENVIO E LEMBRADO POR ARQUIVO (23/12/2026): o anexo colado no espaco do QA
     sobe na hora (`ligaArquivos`), e quem grava o passo depois chama
     `subirAnexo` com o MESMO File — recebe a promessa que ja esta em curso (ou
     resolvida), sem subir duas vezes. Falhou: esquece, para a proxima tentar. */
  var _subidos = typeof WeakMap === 'function' ? new WeakMap() : null;
  function subirAnexo(f) {
    if (_subidos && f && typeof f === 'object' && _subidos.has(f)) return _subidos.get(f);
    var p = subirAnexoAgora(f);
    if (_subidos && f && typeof f === 'object') {
      _subidos.set(f, p);
      p.catch(function () { _subidos.delete(f); });
    }
    return p;
  }
  function subirAnexoAgora(f) {
    var T = raiz.ANEXOTIPO;
    var nome = (f && f.name) || '';
    if (!(T && T.permitido(nome))) return Promise.reject(new Error(T ? T.recusa(nome) : '"' + nome + '" não foi anexado.'));
    if (f.size > ANEXO_MAX) return Promise.reject(new Error('"' + nome + '" excede 1,5 MB e não foi anexado.'));
    return new Promise(function (ok, nao) {
      var rd = new FileReader();
      rd.onload = function () {
        H.api('anexo-subir', { nome: nome, dados: rd.result })
          .then(function (j) { ok({ nome: j.nome, tipo: j.tipo, tamanho: j.tamanho, chave: j.chave }); }, nao);
      };
      rd.onerror = function () { nao(new Error('Não consegui ler "' + nome + '" do disco.')); };
      rd.readAsDataURL(f);
    });
  }

  /* COLAR O ANEXO NO ESPACO DO QA (23/12/2026): "conseguir colocar anexo com
     Ctrl+V e ja ir o anexo". O <input type="file"> das evidencias (caixa de
     validar, espaco do QA no card) vira a zona de colar/arrastar do
     anexo-cola.js, com a lista do que foi colado logo abaixo. Cada arquivo SOBE
     NA HORA (`subirAnexo`), e a lista mostra enviando / anexado / falhou. Quem
     le o campo usa `arquivosDe(input)`: os arquivos da lista, na ordem. */
  function arquivosDe(inp) {
    if (!inp) return [];
    if (Array.isArray(inp._axArqs)) return inp._axArqs.slice();
    return inp.files ? [].slice.call(inp.files) : [];
  }
  function ligaArquivos(inp) {
    if (!inp || inp._axArqs) return;
    inp._axArqs = [];
    if (!inp.id) inp.id = 'axarq-' + uid();
    var lista = document.createElement('div');
    lista.className = 'axarq-lista';
    lista.style.cssText = 'display:flex;flex-direction:column;gap:4px;font-size:12.5px';
    function desenha() {
      lista.innerHTML = inp._axArqs.map(function (f, i) {
        var st = f._axSt || 'enviando';
        var rot = st === 'ok' ? '<span style="color:var(--ok-t,#16a34a)">anexado ✓</span>'
          : st === 'erro' ? '<span style="color:var(--er-t,#dc2626)">' + H.esc(f._axErro || 'não subiu') + '</span>'
          : '<span class="dim">enviando…</span>';
        return '<div style="display:flex;gap:8px;align-items:center"><span>' + H.esc(f.name) + '</span> · ' + rot +
          ' <button type="button" class="btns" data-axarq-tira="' + i + '" aria-label="Tirar ' + H.esc(f.name) + '">✕</button></div>';
      }).join('');
    }
    function poe(fs) {
      [].slice.call(fs || []).forEach(function (f) {
        if (!f || inp._axArqs.indexOf(f) >= 0) return;
        f._axSt = 'enviando';
        inp._axArqs.push(f);
        subirAnexo(f).then(function () { f._axSt = 'ok'; desenha(); }, function (e) {
          f._axSt = 'erro'; f._axErro = (e && e.message) || 'não subiu';
          inp._axArqs = inp._axArqs.filter(function (x) { return x !== f; });
          H.toast(f._axErro, 'erro');
          desenha();
        });
      });
      desenha();
    }
    inp._axPoe = poe;
    lista.addEventListener('click', function (e) {
      var b = e.target.closest('[data-axarq-tira]');
      if (!b) return;
      inp._axArqs.splice(+b.getAttribute('data-axarq-tira'), 1);
      desenha();
    });
    inp.addEventListener('change', function () { poe(inp.files); try { inp.value = ''; } catch (_) {} });
    if (raiz.ligaZonaAnexo) raiz.ligaZonaAnexo(inp.id, poe);
    inp.parentNode.insertBefore(lista, inp.nextSibling);
  }
  /* COLAR EM QUALQUER LUGAR DO BLOCO: o QA escreve o roteiro e da Ctrl+V do
     print ali mesmo. Colagem com arquivo vai para o campo de anexo do bloco;
     colagem so de texto segue normal no campo de texto. */
  function arquivosColados(ev) {
    var dt = ev.clipboardData;
    if (!dt) return [];
    var fs = dt.files && dt.files.length ? [].slice.call(dt.files) : [];
    if (!fs.length && dt.items) {
      [].slice.call(dt.items).forEach(function (it, i) {
        if (it.kind !== 'file') return;
        var f = it.getAsFile();
        if (!f) return;
        if (!f.name || f.name === 'image.png') {
          var ext = String(f.type || '').split('/')[1] || 'png';
          f = new File([f], 'colado-' + new Date().toISOString().replace(/\D/g, '').slice(0, 14) + (i ? '-' + (i + 1) : '') + '.' + ext, { type: f.type });
        }
        fs.push(f);
      });
    }
    return fs;
  }
  function colarNoBloco(bloco, inp) {
    if (!bloco || !inp || bloco._axCola) return;
    bloco._axCola = true;
    bloco.addEventListener('paste', function (ev) {
      if (ev.defaultPrevented) return;              // a zona ja tratou
      var fs = arquivosColados(ev);
      if (!fs.length || !inp._axPoe) return;
      ev.preventDefault();
      inp._axPoe(fs);
    });
  }
  /** Liga todos os campos de evidencia do espaco do QA dentro de `el`. */
  function ligaEvidencias(el) {
    if (!el || !el.querySelectorAll) return;
    [].slice.call(el.querySelectorAll('[data-qa-arq], [data-va-arq]')).forEach(function (inp) {
      ligaArquivos(inp);
      colarNoBloco(inp.closest('[data-qa-bloco], [data-va-bloco]'), inp);
    });
  }

  /** Sobe os arquivos e grava a lista nova de anexos da demanda. */
  async function anexarArquivos(m, arquivos) {
    var l = [].slice.call(arquivos || []);
    if (!l.length) return null;
    var pre = REGRAS.anexar(m, { novos: [{ nome: '-' }] }, contexto());
    if (!pre.ok) { recusa(m, pre); return pre; }
    var novos = [];
    for (var i = 0; i < l.length; i++) {
      try { novos.push(await subirComSelo(l[i], i, l.length)); }
      catch (e) { H.toast('Anexo "' + l[i].name + '" não subiu: ' + (e.message || e), 'erro'); }
    }
    return novos.length ? aplicar('anexar', m, { novos: novos }) : null;
  }

  /* A MENSAGEM DA CONVERSA: o anexo entra primeiro na demanda (o patch do
     `anexar`), e so entao a mensagem vai pela rota `mensagem-nova`. A tela le
     de novo do servidor em vez de acrescentar o que se digitou — a mesma razao
     da mensageria.html: o registro mostrado e o gravado. */
  async function enviarMensagem(m, texto, anexos) {
    var r = REGRAS.mensagem(m, { texto: texto, anexos: anexos }, contexto());
    if (!r.ok) return r;
    if ((anexos || []).length) {
      var ra = REGRAS.anexar(m, { novos: anexos }, contexto());
      if (!ra.ok) return ra;
      var g = await H.gravar(patchDe(m.id, ra.patch), { ok: false });
      if (!g || !g.ok) return { ok: false, erro: 'O anexo não entrou na demanda, e a mensagem não foi enviada.' };
    }
    try { await H.api('mensagem-nova', r.corpo); }
    catch (e) { return { ok: false, erro: e.status === 401 ? 'Sessão expirada — saia e entre de novo.' : (e.message || String(e)) }; }
    try {
      // Com `comFila`: o que ainda esta na fila nao some da tela ate a proxima releitura (AX-2748 T-04).
      var lida = await H.hidrata(await H.api('dados'));
      AX.APP.D = H.fila && H.fila.comFila ? H.fila.comFila(lida) : lida;
      AX.APP.carregadoEm = Date.now();
    } catch (_) { /* a mensagem foi; a releitura volta no proximo foco */ }
    AX.desenhar(true);
    return { ok: true };
  }

  function curtoGh(m, t) {
    var b = String(m['link_' + t] || '').trim();
    if (!raiz.ghLinkCurto) return b;
    return t === 'pr' ? b.split(/\s+/).filter(Boolean).map(function (u) { return raiz.ghLinkCurto('pr', u); }).join(', ') : raiz.ghLinkCurto(t, b);
  }

  var GESTOS_DO_DEV = {
    pegar: async function (m) {
      var r = REGRAS.pegar(m, {}, contexto());
      if (!r.ok) { recusa(m, r); return; }
      var v = await caixa({ titulo: 'Pegar ' + cod(m) + ' da fila',
        texto: '"' + (m.titulo || '') + '" vai para Em andamento no seu nome. Ela está na fila do time, sem dono: combine com o time antes de começar, para duas pessoas não pegarem a mesma.',
        ok: 'Pegar e começar' });
      if (v) return grava(m, r);
    },

    salvarEntrega: async function (m) {
      var fixo = { naCaixa: { horas: 1 } };
      var v = await caixa({ titulo: 'Corrigir a entrega de ' + cod(m),
        texto: 'A demanda segue com o PM/PO: a etapa não muda. Muda o que ele lê para validar.',
        campos: [{ nome: 'horas', rotulo: 'Horas de desenvolvimento', tipo: 'numero', passo: '0.25', valor: horasDaEntrega(m, contexto()).horas, obrig: true },
                 { nome: 'resumo', rotulo: 'Resumo da entrega', tipo: 'area', linhas: 3, max: 300, valor: m.resumo_entrega || '',
                   dica: 'Uma frase do que mudou: vai para o relatório e a apresentação.', obrig: true },
                 { nome: 'implementacao', rotulo: 'O que foi implementado', tipo: 'area', valor: m.implementacao || '',
                   dica: 'Escreva para quem não acompanhou o desenvolvimento.', obrig: true }],
        ok: 'Salvar texto da entrega', valida: validaCom('salvarEntrega', m, fixo) });
      if (v) return aplicar('salvarEntrega', m, v);
    },

    referencias: async function (m) {
      var refs = raiz.ghLinkRefs ? raiz.ghLinkRefs(m) : [];
      var repo = (refs.find(function (x) { return x.repo; }) || {}).repo || '';
      var repos = raiz.ghLinkRepos ? raiz.ghLinkRepos((AX.APP.D || {}).melhorias || []) : [];
      if (repo && repos.indexOf(repo) < 0) repos.push(repo);
      var v = await caixa({ titulo: 'Referências no GitHub de ' + cod(m),
        texto: 'Escolha o repositório e use só o número, ou cole o link completo. Mais de um PR: 712, 715.',
        campos: [{ nome: 'repo', rotulo: 'Repositório', tipo: 'lista', valor: repo,
                   opcoes: [{ v: '', r: '— escolha o repositório —' }].concat(repos.map(function (r) { return { v: r, r: r }; })) },
                 { nome: 'issue', rotulo: 'Issue', valor: curtoGh(m, 'issue'), dica: 'Ex.: 683' },
                 { nome: 'pr', rotulo: 'Pull request', valor: curtoGh(m, 'pr'), dica: 'Ex.: 712, 715' },
                 { nome: 'milestone', rotulo: 'Milestone', valor: curtoGh(m, 'milestone'), dica: 'Ex.: 4' }],
        ok: 'Salvar referências', valida: validaCom('referencias', m) });
      if (v) return aplicar('referencias', m, v);
    },

    /* O GRILL: as duas saidas sao o destino (`msGrillResponde`). O texto vem
       da caixa do Item (#it-grill-pontos), uma duvida por linha. */
    grillOk: async function (m) {
      var t = document.getElementById('it-grill-pontos');
      var pontos = t ? t.value : '';
      var n = pontos.split('\n').filter(function (x) { return x.trim(); }).length;
      if (n) {
        var segue = await caixa({ titulo: 'Seguir para o Planning?',
          texto: 'Você escreveu ' + n + (n === 1 ? ' ponto' : ' pontos') + ', mas "Entendi" manda a demanda para o Planning sem eles. Para enviar suas dúvidas, use "Tenho dúvidas".',
          ok: 'Seguir assim' });
        if (!segue) return;
      }
      return aplicar('grill', m, { veredito: 'ok', pontos: pontos });
    },
    grillDuvida: function (m) {
      var t = document.getElementById('it-grill-pontos');
      var r = REGRAS.grill(m, { veredito: 'duvida', pontos: t ? t.value : '' }, contexto());
      if (!r.ok) { H.toast(r.erro, 'erro'); if (t && r.campo === 'pontos') t.focus(); return; }
      return grava(m, r);
    },

    vincular: async function (m) {
      var soMeu = AX.APP.papel === 'dev', devs = devsParaVincular(AX.APP.D || {});
      var fixo = { id: uid(), naCaixa: { dev: 1 } };
      var v = await caixa({ titulo: 'Vincular demanda a ' + cod(m),
        texto: 'Principal: "' + (m.titulo || '') + '"' + (m.tema_id ? ' · ' + H.caminho(m.tema_id) : '') +
          '. A nova nasce no Backlog, fora da sprint' + (soMeu ? ' e no seu nome' : '') + ' — quem a coloca na sprint' + (soMeu ? ' ou a passa para outro dev' : '') + ' é o PM/PO.',
        campos: [{ nome: 'tipo', rotulo: 'Que tipo de vínculo?', tipo: 'opcoes', valor: 'parte', opcoes: [
                    { v: 'parte', r: 'Vinculada', d: 'Faz parte deste card e soma pontos nele. Não trava o avanço.' },
                    { v: 'dependencia', r: 'Dependência', d: 'Este card não avança enquanto ela estiver aberta.' }] },
                 { nome: 'titulo', rotulo: 'O que faz parte deste card, ou o que está aguardando?', dica: 'Ex.: Tela de conferência do cadastro', obrig: true },
                 soMeu ? null : { nome: 'dev', rotulo: 'Responsável', tipo: 'lista', valor: '', obrig: true,
                   opcoes: [{ v: '', r: '— Selecione o responsável —' }].concat(devs.map(function (d) { return { v: d, r: d }; })) },
                 { nome: 'entrega', rotulo: 'Data prevista de retorno', tipo: 'data' },
                 { nome: 'descricao', rotulo: 'Descrição / contexto', tipo: 'area', linhas: 3, dica: 'O que precisa da outra parte' }].filter(Boolean),
        ok: 'Vincular', valida: validaCom('vincular', m, fixo) });
      if (!v) return;
      var r = REGRAS.vincular(m, Object.assign({}, v, { id: fixo.id }), contexto());
      if (!r.ok) { recusa(m, r); return; }
      return grava({ id: r.id }, r);
    }
  };
  /* TIRAR UM ANEXO (o ✕ da secao ANEXOS do Item): pergunta qual, e grava a
     lista sem ele. */
  GESTOS_DO_DEV.tirarAnexo = async function (m, el) {
    var i = el ? +el.getAttribute('data-axa-i') : -1;
    var a = (m.anexos || [])[i];
    var r = REGRAS.tirarAnexo(m, { i: i, nome: a ? a.nome : null }, contexto());
    if (!r.ok) { recusa(m, r); return; }
    var v = await caixa({ titulo: 'Tirar o anexo', texto: '"' + (a.nome || 'anexo') + '" sai da lista de anexos de ' + cod(m) + '.', ok: 'Tirar', perigo: true });
    if (v) return grava(m, r);
  };
  Object.assign(GESTOS, GESTOS_DO_DEV);

  /* TIRAR O VINCULO (o ✕ da secao VINCULOS do Item, 28/12/2026): antes so o
     Planejamento soltava. `m` e a demanda de baixo (a que tem `parent_id`), e a
     caixa diz o que muda na principal: a dependencia deixa de travar. */
  GESTOS.soltar = async function (m) {
    var r = REGRAS.soltar(m, {}, contexto());
    if (!r.ok) { recusa(m, r); return; }
    var VI = raiz.VINCULO;
    var pai = VI ? VI.paiDe((AX.APP.D || {}).melhorias || [], m) : null;
    var dep = !!(VI && VI.bloqueia(m)), nomePai = pai ? cod(pai) : 'a principal';
    var v = await caixa({ titulo: 'Tirar o vínculo',
      texto: cod(m) + (dep ? ' deixa de ser dependência de ' : ' deixa de fazer parte de ') + nomePai +
        (dep ? ' e não trava mais o avanço dela.' : '.') + ' Os pontos saem da soma da principal. As duas demandas continuam no quadro.',
      ok: 'Tirar', perigo: true });
    if (v) return grava(m, Object.assign({}, r, { msg: 'Vínculo de ' + cod(m) + ' com ' + nomePai + ' retirado.' }));
  };

  /* A SPRINT PELO CHIP (`sprintEscolher`, admin.html): a lista de
     `sprintOpcoes` numa caixa, a recusa do sprint.js dentro dela (sprint
     fechada, a mesma sprint) e o aviso do pulo ("entrou ATRASADA") no fim. */
  GESTOS.sprint = async function (m) {
    var c = contexto();
    if (!c.dono) { H.toast('Só a área de produto repassa demandas para a sprint.', 'erro'); return; }
    var ops = sprintOpcoes(m, c);
    var atual = raiz.SPRINTPO ? raiz.SPRINTPO.doPO(m) : '';
    var marcada = ops.some(function (o) { return o.valor === atual; }) ? atual : (ops[0] || {}).valor;
    var v = await caixa({ titulo: atual ? 'Mover para outra sprint' : 'Repassar para a sprint', texto: (m.codigo ? m.codigo + ' — ' : '') + (m.titulo || ''),
      campos: [{ nome: 'sprint', rotulo: 'Sprint', tipo: 'opcoes', valor: marcada, opcoes: ops.map(function (o) {
        return { v: o.valor, r: o.rotulo + (o.valor && o.valor === atual ? ' (atual)' : ''), d: o.nota };
      }) }],
      ok: atual ? 'Mover' : 'Repassar', valida: validaCom('sprint', m, { naCaixa: { sprint: 1 } }) });
    if (v) return aplicar('sprint', m, { sprint: v.sprint });
  };

  GESTOS.faixa = async function (m) {
    var c = contexto(), SP = raiz.SPRINTPO;
    if (!c.dono) { H.toast('Só a área de produto troca a faixa do card na sprint.', 'erro'); return; }
    var v = await caixa({ titulo: 'Faixa de ' + cod(m) + ' na ' + SP.rotuloCurto(SP.doPO(m)), texto: m.titulo || '',
      campos: [{ nome: 'faixa', rotulo: 'Faixa', tipo: 'opcoes', valor: SP.faixaEscolhida(m, SP.doPO(m)), opcoes: [
        { v: '', r: 'Automática', d: 'Planejado se já estava na sprint ao iniciar; sustentação sem projeto e o que entrou depois ficam por fora.' },
        { v: 'planejado', r: 'Planejado', d: 'Pesa no percentual da sprint.' },
        { v: 'sustentacao', r: 'Sustentação e por fora', d: 'Usa a reserva e não pesa no percentual.' }] }],
      ok: 'Salvar', valida: validaCom('faixa', m, { naCaixa: { faixa: 1 } }) });
    if (v) return aplicar('faixa', m, { faixa: v.faixa });
  };

  /* QUEM PEDIU (`m-solicitante` do modal do admin), com a sugestao dos
     colaboradores (`COLABORADORES.ligar`, a mesma do formulario). */
  GESTOS.solicitante = async function (m) {
    var p = caixa({ titulo: 'Quem pediu ' + cod(m), texto: 'É o solicitante quem homologa a entrega na Validação da área.',
      campos: [{ nome: 'solicitante', rotulo: 'Solicitante', valor: m.solicitante || '', dica: 'Nome de quem pediu', max: 120 }],
      ok: 'Salvar', valida: validaCom('solicitante', m, { naCaixa: { solicitante: 1 } }) });
    var inp = document.getElementById('axc-solicitante');
    if (inp && raiz.COLABORADORES) raiz.COLABORADORES.ligar(inp, AX.WORKER, function () { return { token: AX.APP.token }; });
    var v = await p;
    if (v) return aplicar('solicitante', m, v);
  };

  /* O RETORNO SAI QUANDO O SERVIDOR GRAVA (24/12/2026, AX-2740): antes o aviso
     esperava tambem a releitura da base inteira, e a caixa fechava sem nada na
     tela por segundos. Agora o selo "Gravando…" fica no ar durante o pedido, o
     aviso sai assim que o servidor confirma e a releitura vem depois, com o
     selo "Atualizando a tela…". A ordem das etapas nao mudou: a funcao so
     devolve depois da releitura, como antes. */
  /* O SELO EM TODA ESPERA PELO SERVIDOR (27/12/2026, AX-2748 T-01): o passo do
     QA, a validacao na area, a pausa do QA, o spike e a leitura do rascunho da
     entrega esperavam calados — a caixa fechava e nada mudava por segundos.
     `comSelo` mostra o selo "Gravando…" do AX-2740 enquanto a promessa corre;
     `recarregarComSelo` faz a releitura com "Atualizando a tela…"; `subirComSelo`
     sobe um anexo dizendo qual e quantos faltam (o aviso de 3,6 s sumia com o
     envio ainda em curso). So aviso: nenhuma regra muda. */
  async function comSelo(msg, f) {
    var solta = H.ocupado ? H.ocupado(msg) : function () {};
    try { return await f(); } finally { solta(); }
  }
  function recarregarComSelo() {
    return comSelo('Atualizando a tela…', async function () {
      try { await H.recarregar(); } catch (_) { AX.desenhar(true); }
    });
  }
  function subirComSelo(arquivo, i, n) {
    return comSelo('Enviando ' + (n > 1 ? (i + 1) + ' de ' + n + ': ' : '') + '"' + arquivo.name + '"…', function () { return subirAnexo(arquivo); });
  }

  async function chamaGit(acao, m, extra, ok) {
    var solta = H.ocupado ? H.ocupado('Gravando ' + cod(m) + '…') : function () {};
    try { await H.api(acao, Object.assign({ id: m.id }, extra || {})); }
    catch (e) { solta(); H.toast(e.message || 'Não foi possível registrar.', 'erro'); return { ok: false }; }
    solta();
    H.toast(ok);
    solta = H.ocupado ? H.ocupado('Atualizando a tela…') : function () {};
    try { await H.recarregar(); } catch (_) { AX.desenhar(true); }
    solta();
    return { ok: true };
  }

  async function assinaSpike(m, assinar) {
    var corpo;
    try { corpo = await comSelo('Gravando ' + cod(m) + '…', function () { return H.api('spike-assinar', { id: m.id, retirar: !assinar }); }); }
    catch (e) { H.toast(e.message || 'Não foi possível registrar a aprovação.', 'erro'); return { ok: false }; }
    await recarregarComSelo();
    var faltam = (corpo && corpo.faltam) || 0;
    H.toast(assinar ? (faltam ? 'Aprovado. Ainda faltam ' + faltam + '.' : 'Aprovado — o spike já pode concluir.') : 'Sua aprovação foi retirada.');
    return { ok: true };
  }

  /* A MARCA DE QUEM E O CARD, para o dev (a faixa `kcard-dono` do dev.html):
     no nome dele, do time com outra pessoa, ou na fila sem dono. */
  function marcaDono(m) {
    if (AX.APP.papel !== 'dev' || !m) return '';
    var d = donoDoCard(m, contexto());
    if (d === 'meu') return H.chip(H.ico('user') + ' No seu nome', 'ok', 'Esta demanda está no seu nome: você é o responsável.');
    if (d === 'outro') return H.chip(H.ico('users') + ' Do time · com ' + H.esc(m.dev), 'bk',
      'Não está no seu nome — aparece para o time porque está na sprint. Quem responde é ' + m.dev + '.');
    var outro = d && d !== 'meu' ? timeDeOutro(m, contexto()) : '';
    var deOutro = !outro ? '' : H.chip(H.ico(outro === 'dados' ? 'chart' : 'laptop') + ' Time ' +
      (outro === 'dados' ? 'Dados/BI' : 'Desenvolvimento'), 'pu',
      'Demanda de outro time — aparece porque o filtro Times está ligado. Combine com o time antes de pegar.');
    if (d === 'fila') return H.chip(H.ico('inbox') + ' Fila do time · sem dono', 'in',
      'Fila do time: está na sprint e ainda não tem dono. Qualquer um pode pegar — combine antes de começar.') + deOutro;
    return d === 'outro' ? deOutro : '';
  }

  /** O botao "Pegar" do card da fila: desligado, com o motivo, quando a regra recusa. */
  function botaoPegar(m, cls, rotulo) {
    if (AX.APP.papel !== 'dev' || !m || donoDoCard(m, contexto()) !== 'fila') return '';
    if (ETAPAS_DO_DEV.concat(['concluido', 'negada']).indexOf(etapa(m)) >= 0) return '';
    var r = REGRAS.pegar(m, {}, contexto());
    return botao('pegar', m, rotulo || 'Pegar da fila', cls || 'btnp',
      { ico: 'user', titulo: r.ok ? 'Vai para Em andamento no seu nome' : r.erro, desligado: !r.ok });
  }

  /** A regra deixa este perfil fazer o gesto nesta demanda? Recusa de CAMPO conta como sim. */
  function permite(acao, m, a) {
    var r = REGRAS[acao] ? REGRAS[acao](m, a || {}, contexto()) : { ok: false };
    return !!(r.ok || r.campo);
  }

  /* O ANEXO SOBE PELO <input type="file" data-axa-anexar="id">, dentro de um
     <label>: o clique abre o seletor do navegador, e o `change` grava. */
  document.addEventListener('change', function (e) {
    var inp = e.target && e.target.closest ? e.target.closest('input[data-axa-anexar]') : null;
    if (!inp) return;
    var m = porId(inp.getAttribute('data-axa-anexar'));
    var arqs = [].slice.call(inp.files || []);
    inp.value = '';
    if (!m) { H.toast('Demanda não encontrada na base carregada. Recarregue a tela.', 'erro'); return; }
    anexarArquivos(m, arqs).catch(function (ex) { console.error(ex); H.toast('Não foi possível anexar: ' + (ex.message || ex), 'erro'); });
  });

  /* O ANEXO ABRE DAQUI (`abrirAnexo`, dev.html e admin.html): baixa pelo
     Worker com a sessao e entrega pelo `ANEXOTIPO`, que decide entre abrir e
     baixar pelo tipo gravado. */
  async function abrirAnexo(m, i) {
    var a = (m.anexos || [])[i];
    if (!a) return;
    var T = raiz.ANEXOTIPO;
    try {
      if (a.chave) {
        var res = await H.postar({ action: 'anexo-baixar', chave: a.chave, token: AX.APP.token });
        if (!res.ok) { H.toast('Não foi possível abrir o anexo: o servidor respondeu HTTP ' + res.status + '.', 'erro'); return; }
        var blob = await res.blob();
        if (T) T.entrega(blob, a.nome, a.tipo || blob.type, window);
      } else if (a.dados) {
        var partes = String(a.dados).split(',');
        var mime = (/:(.*?);/.exec(partes[0]) || [])[1] || 'application/octet-stream';
        var bin = atob(partes[1] || ''), arr = new Uint8Array(bin.length);
        for (var k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
        if (T) T.entrega(new Blob([arr], { type: mime }), a.nome, mime, window);
      }
    } catch (e) { H.toast('Não foi possível abrir o anexo: ' + (e.message || e), 'erro'); }
  }

  var _ocupado = false;
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-axa-acao], [data-axa-form], [data-axa-anexo]');
    if (!b) return;
    // Dentro de um card que e link, o botao age e o card nao navega.
    e.preventDefault();
    e.stopPropagation();
    if (b.hasAttribute('data-axa-form')) {
      if (!raiz.AXIS_FORM) return;
      var alvo = b.getAttribute('data-axa-form') === 'novo' ? null : porId(b.getAttribute('data-axa-id'));
      raiz.AXIS_FORM.abrir(alvo);
      return;
    }
    var m = porId(b.getAttribute('data-axa-id'));
    if (!m) { H.toast('Demanda não encontrada na base carregada. Recarregue a tela.', 'erro'); return; }
    if (b.hasAttribute('data-axa-anexo')) { abrirAnexo(m, +b.getAttribute('data-axa-anexo')); return; }
    var g = GESTOS[b.getAttribute('data-axa-acao')];
    if (!g) return;
    /* O CLIQUE NA TRAVA AVISA (27/12/2026, AX-2748 T-02): era ignorado calado, e
       a pessoa clicava de novo achando que o botao nao pegou. */
    if (_ocupado) { H.toast('Aguarde: a ação anterior ainda está gravando.'); return; }
    _ocupado = true;
    b.disabled = true;
    Promise.resolve().then(function () { return g(m, b); })
      .catch(function (ex) { console.error(ex); H.toast('Não foi possível: ' + (ex.message || ex), 'erro'); })
      .then(function () { _ocupado = false; if (b.isConnected) b.disabled = false; });
  }, true);

  raiz.AXIS_ACOES = Object.assign(api, {
    caixa: caixa, aplicar: aplicar, disponiveis: disponiveis, botao: botao, podeEditar: podeEditar,
    contexto: contexto, avisaRevertidos: avisaRevertidos, abrirAnexo: abrirAnexo, GESTOS: GESTOS, textoCasoUso: textoCasoUso,
    subirAnexo: subirAnexo, anexarArquivos: anexarArquivos, ligaEvidencias: ligaEvidencias, arquivosDe: arquivosDe, enviarMensagem: enviarMensagem,
    marcaDono: marcaDono, botaoPegar: botaoPegar, permite: permite, times: times,
    lembraRascunho: lembraRascunho, esqueceRascunho: esqueceRascunho
  });
}(typeof window !== 'undefined' ? window : globalThis));
