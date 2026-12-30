/* ─────────────────────────────────────────────────────────────────────────────
   A DEVOLUÇÃO DO PM/PO — "esta demanda voltou, e foi por isto"

   ───────────────────────────────────────────────────────────────────────────
   O TEXTO EXISTIA E NINGUÉM O VIA.

   "Ao devolver uma demanda p/ dev, é preenchido um texto e o mesmo não é
    mostrado."

   O texto nunca se perdeu: `valRejeitar` o exige (não dá para devolver sem
   escrever), `valDecidir` o grava em `validacao_obs`, o normalizador da gravação
   o repassa e o Worker devolve o campo. Ele estava guardado o tempo todo.

   O que faltava era onde ele aparece. Havia exatamente dois lugares, e os dois
   exigem ABRIR o card: a aba Entrega no Admin e o modal de status no painel do
   dev. Nos QUADROS — o Kanban do Admin e a lista do dev — a demanda voltava para
   "Em andamento" idêntica a todas as outras. Quem escreveu o motivo não via
   rastro dele, e o dev só o encontrava se abrisse o card por conta própria.

   E é justamente o dev quem precisa lê-lo: o aviso que ele já tinha no modal
   dizia a razão com todas as letras — "sem mostrar aqui, o dev reentrega a
   mesma coisa".

   ───────────────────────────────────────────────────────────────────────────
   POR QUE ISTO É UM ARQUIVO.

   A mesma faixa aparece em duas telas. Escrita duas vezes, elas divergem no dia
   em que uma ganhar o código da demanda ou mudar o corte do texto — e aí o dev e
   o PM/PO passam a ler coisas diferentes sobre a mesma devolução.

   ───────────────────────────────────────────────────────────────────────────
   QUANDO ELA SOME, e por que isso basta.

   Não há campo "foi devolvida". Não precisa: `validacao_obs` só é LIMPO na
   aprovação (`valDecidir`, ramo do aprovar). Então texto presente significa
   exatamente "a última decisão do PM/PO foi devolver, e desde então ninguém
   aprovou" — que é a pergunta que a faixa responde.

   Ela continua à mostra depois que o dev reentrega, e isso é deliberado: a
   demanda volta para Validação e o PM/PO precisa saber o que ele mesmo pediu da
   vez anterior, para conferir se veio. Some sozinha na aprovação.          */
(function (raiz) {
  'use strict';

  /* ═══ PARA ONDE A DEMANDA VOLTA ═══════════════════════════════════════════
   *
   * "Toda task devolvida na etapa de validação deverá voltar para planejado na
   *  visão do dev."
   *
   * Ela voltava para `em_andamento`, e isso dizia uma coisa que não era verdade:
   * que havia trabalho em curso. Não há — o dev entregou, a entrega foi recusada
   * e ela volta para a fila do que está combinado e à espera de ser retomado.
   * Quem decide que algo está planejado com data é o PM/PO, e devolver é
   * justamente um ato dele.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * O DEV NÃO FICA PRESO, e isso foi conferido antes e não suposto:
   *
   *   - `planejado` está em `ETAPAS_QUE_CORREM` (`prazo.js`), então o prazo
   *     segue correndo: devolver não dá sobrevida de graça.
   *   - está em `ETAPAS_COMPROMETIDAS` no painel do dev, então a demanda
   *     continua na carga dele, e não some da visão.
   *   - o Worker reverte etapa que o dev mova para fora de
   *     `['em_andamento','validacao']` — mas quem devolve é o PM/PO, pela rota
   *     de admin, que não passa por essa trava. E `em_andamento` ESTÁ na lista,
   *     então o dev retoma normalmente.
   *   - no modal do dev o seletor é "Mover para", e `msSelectEtapa` já insere
   *     "Manter em Planejado" para etapa que não é dele. Abrir e salvar não
   *     move nada sozinho.
   *
   * É UMA CONSTANTE, e não uma string solta no meio do `valDecidir`: a etapa de
   * volta é a mesma pergunta que a faixa do motivo responde, e as duas moram no
   * mesmo arquivo para não divergirem quando alguém mudar uma delas.         */
  var ETAPA_AO_DEVOLVER = 'planejado';

  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /** O MOTIVO ESCRITO, já aparado. String vazia quando não houve devolução. */
  function motivo(m) {
    return String((m || {}).validacao_obs || '').trim();
  }

  function houve(m) { return motivo(m) !== ''; }

  /** A FAIXA DO CARD.
   *
   *  VISÍVEL, e não em `title`. O motivo de uma devolução é a instrução de
   *  trabalho do dev — escondê-lo atrás do mouse já é o defeito que esta faixa
   *  conserta, e em telefone não existe hover.
   *
   *  O CORTE É POR CSS (`-webkit-line-clamp`), e não por `slice`: cortar a
   *  string no JavaScript decide por conta própria quantos caracteres cabem num
   *  card cuja largura muda com a tela, e ainda arrisca partir uma palavra no
   *  meio. O texto inteiro vai no HTML e o navegador decide onde parar — e o
   *  `title` leva a íntegra para quem quiser passar o mouse, como EXTRA e nunca
   *  como único caminho (o card abre e mostra tudo).                        */
  function faixaPmpo(m, classe) {
    var txt = motivo(m);
    if (!txt) return '';
    return '<div class="' + (classe || 'devolucao-faixa') + '" title="' + esc(txt) + '">' +
           '<strong><span aria-hidden="true">↩</span> Devolvida pelo PM/PO:</strong> ' +
           esc(txt) + '</div>';
  }

  /* ═══ O ALERTA DO QA (30/12/2026) ═════════════════════════════════════════
   *
   * "Toda task que entrar para QA ou retornar para Em andamento do dev deve
   *  levar alertas para facilitar o entendimento."
   *
   * O motivo do QA nao mora em `validacao_obs` (que e do PM/PO): fica na trilha
   * de etapas (`qa_trilha`), que o Worker grava a cada passagem. O quadro nao a
   * lia, e a demanda devolvida pelo QA voltava igual a qualquer outra. Nada
   * novo e gravado: o alerta sai da trilha e some quando a demanda anda. */
  var ABERTAS = ['planejado', 'em_andamento'];
  var ENTREGUES = ['analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release', 'concluido'];
  var NO_QA = { analise_qa: 'Em Análise QA', validacao_area: 'Com o QA na Validação da área', teste_release: 'Com o QA no Teste de Release' };
  var DE_ONDE = { analise_qa: 'Devolvida pelo QA', validacao_area: 'Devolvida na Validação da área',
                  validacao: 'Devolvida pelo PM/PO', teste_release: 'Devolvida no Teste de Release' };

  function etapa(m) { return String((m || {}).status_planejamento || ''); }
  function passagens(m) {
    var t = (m || {}).qa_trilha;
    return (Array.isArray(t) ? t : []).filter(function (p) { return p && p.de && p.para && p.de !== p.para; });
  }
  /** "29/12" no dia de Brasilia: a trilha grava em UTC. */
  function diaMes(em) {
    var d = new Date(em);
    if (!em || isNaN(d.getTime())) return '';
    var x = new Date(d.getTime() - 3 * 3600000).toISOString();
    return x.slice(8, 10) + '/' + x.slice(5, 7);
  }
  function ultimaVolta(m) {
    var ps = passagens(m);
    for (var i = ps.length - 1; i >= 0; i--) {
      if (ENTREGUES.indexOf(ps[i].de) >= 0 && ABERTAS.indexOf(ps[i].para) >= 0) return ps[i];
    }
    return null;
  }

  /** VOLTOU AO DEV e segue com ele: { rotulo, motivo, por, em, de }, ou null.
   *  Uma entrega posterior a volta encerra o alerta. */
  function retorno(m) {
    if (ABERTAS.indexOf(etapa(m)) < 0) return null;
    var ps = passagens(m), p = ps.filter(function (x) {
      return ENTREGUES.indexOf(x.para) >= 0 || ENTREGUES.indexOf(x.de) >= 0;
    }).pop();
    if (!p || ABERTAS.indexOf(p.para) < 0) return null;
    return { rotulo: (p.tipo === 'devolucao' && DE_ONDE[p.de]) || 'Voltou para o dev',
             motivo: String(p.motivo || '').trim(), por: String(p.por || '').trim(), em: String(p.em || ''), de: p.de };
  }

  /** ESTA COM O QA: { rotulo, qa, em, voltas, pedido }, ou null. A Validacao da
   *  area so e do QA no card da esteira (`esteira_qa_em`), como no Worker. */
  function noQa(m) {
    var e = etapa(m);
    if (!NO_QA[e] || (e === 'validacao_area' && !(m || {}).esteira_qa_em)) return null;
    var ent = passagens(m).filter(function (p) { return p.para === e; }).pop();
    var voltas = Number(m.qa_devolucoes) || 0, v = voltas ? ultimaVolta(m) : null;
    return { rotulo: NO_QA[e], qa: String(m.qa || '').trim(), em: ent ? String(ent.em || '') : '',
             voltas: voltas, pedido: v ? String(v.motivo || '').trim() : '' };
  }

  /** A DEVOLUCAO QUE VALE AGORA, do QA ou do PM/PO: { rotulo, motivo }, ou null.
   *  Para a tela da demanda, o Inicio e o sino. */
  function atual(m) {
    var r = retorno(m);
    if (r && !(r.de === 'validacao' && houve(m))) return r;
    return houve(m) ? { rotulo: 'Devolvida pelo PM/PO', motivo: motivo(m), por: '', em: '', de: 'validacao' } : null;
  }

  function tira(classe, icone, forte, texto) {
    var tudo = forte + (texto ? ': ' + texto : '');
    return '<div class="' + classe + '" title="' + esc(tudo) + '">' +
           '<strong><span aria-hidden="true">' + icone + '</span> ' + esc(forte) + (texto ? ':' : '') + '</strong>' +
           (texto ? ' ' + esc(texto) : '') + '</div>';
  }
  function faixaQa(m, classe) {
    var c = classe || 'devolucao-faixa', r = retorno(m), q = r ? null : noQa(m);
    if (r) {
      if (r.de === 'validacao' && houve(m)) return '';   // a faixa do PM/PO ja diz
      var quem = [r.por, diaMes(r.em)].filter(Boolean).join(', ');
      return tira(c, '↩', r.rotulo + (quem ? ' (' + quem + ')' : ''), r.motivo);
    }
    if (!q) return '';
    var d = diaMes(q.em);
    return tira(c + ' ' + c + '-qa', '🔎', q.rotulo + (d ? ' desde ' + d : ''),
      (q.qa ? 'testa ' + q.qa : 'sem QA definido') +
      (q.voltas ? ' · já voltou ao dev ' + q.voltas + 'x' + (q.pedido ? '; conferir: ' + q.pedido : '') : ''));
  }

  /** Os alertas do card: o do QA primeiro (o mais recente), depois o do PM/PO. */
  function faixa(m, classe) { return faixaQa(m, classe) + faixaPmpo(m, classe); }

  var api = { motivo: motivo, houve: houve, faixa: faixa, retorno: retorno, noQa: noQa, atual: atual,
              ETAPA_AO_DEVOLVER: ETAPA_AO_DEVOLVER };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.DEVOLUCAO = api;
}(typeof globalThis !== 'undefined' ? globalThis : this));
