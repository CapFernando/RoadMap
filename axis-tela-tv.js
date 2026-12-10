/* ─────────────────────────────────────────────────────────────────────────
   TV DA SPRINT (#tv) — a sprint atual numa tela de apresentacao (10/12/2026).

   "Preciso de uma tela para apresentacao em TV, referente a sprint." O modelo e
   o painel que o time montou no Grafana: os numeros da sprint em quatro
   cartoes, o burndown de tasks, a conclusao dos projetos foco e o placar do
   time. No lugar da tabela "o que falta por projeto", um GANTT DOS PROJETOS, em
   dois formatos para validar o melhor:
     - por projeto: um Gantt para cada um dos (ate) quatro projetos marcados;
     - unico: um Gantt so, com os quatro projetos e as demandas de cada um.
   Time, formato e projetos (ate quatro) de cada TV sao configurados no
   sistema, em Configuracoes › TV da sprint, e chegam a TV sozinhos (ver
   `perfisDaTv`); de la tambem se forca a TV a recarregar.

   A CONTA E PELA FLAG (decisao de 10/12/2026): tasks na sprint = demandas
   marcadas nesta sprint, sem as negadas — o mesmo numero do Kanban e do
   painel do Grafana. Entregue = concluida, em validacao ou pausada (a regra
   do placar). A aba Sprints continua com o placar, que conta cada entrega na
   sprint da primeira ida para validacao. Aqui:
     - Faltam = total - entregues; atrasada e a que esta com o prazo vencido
       (`H.etapaDe` = 'atrasado');
     - Fora da sprint = o que o placar conta como entregue nesta sprint sem
       estar marcado nela (sem sprint, ou de outra sprint);
     - Meta de hoje = total x dias uteis ja corridos / dias uteis da sprint;
       Parcial = entregues / meta de hoje (o "ritmo esperado");
     - Burndown = tasks em aberto no fim de cada dia (total - entregues ate o
       dia), contra a linha ideal do total ate zero.

   TELA CHEIA (`cheia: true`): sem menu e sem barra do topo. Abre tambem pelo
   link de visualizacao sem login (`visao: true`) — a TV nao fica presa a uma
   sessao que vence em 12 horas. A releitura de 30 s do app redesenha sozinha.
   ───────────────────────────────────────────────────────────────────────── */
(function (raiz) {
  'use strict';
  var AX = raiz.AXIS_APP;

  var MAX_PROJETOS = 4;
  var FORMATOS = [{ k: 'por-projeto', rot: 'Gantt por projeto' }, { k: 'unico', rot: 'Gantt único' }];
  var FORMATOS_TV = FORMATOS.map(function (f) { return f.k; });

  function txt(v) { return String(v == null ? '' : v).trim(); }
  function iso(v) { var s = txt(v).slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; }
  function somaDias(d, n) {
    var x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n);
    return x.toISOString().slice(0, 10);
  }
  function difDias(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5); }

  // ═══ AS CONTAS (puras: a suite roda sem tela) ═══════════════════════════
  /* `o` = { SP, CAP, etapa(m), efetiva(m), hoje, trilha }. Devolve tudo o que
     a TV desenha, menos a escolha de projetos (`escolhidos`). */
  function dadosDaTv(D, r, o) {
    var SP = o.SP, CAP = o.CAP, hoje = o.hoje, tr = o.trilha || '';
    var fer = (D && D.feriados) || [];
    var f = SP.faixaDaSprint(r, fer);
    /* PELA FLAG (10/12/2026, decisao do usuario): a TV conta o que esta marcado
       nesta sprint, como o Kanban e o painel do Grafana — sem as negadas. O
       placar do sistema conta a entrega na sprint da PRIMEIRA ida para
       validacao, e com isso tirava da TV 21 tasks com a flag desta sprint (11
       delas em andamento, de volta da validacao). Entregue = concluida, em
       validacao (area ou PM/PO) ou pausada, a mesma regra do placar. */
    var ENTREGUE = ['concluido', 'validacao', 'validacao_area'];
    var ehEntregue = function (m) {
      var e = o.etapa(m);
      return ENTREGUE.indexOf(e) >= 0 || (!!iso(m.pausado_em) && e !== 'negada');
    };
    var naFlag = ((D && D.melhorias) || []).filter(function (m) {
      return m && !m.oculto && !m.mesclado_em && SP.doPO(m) === r && SP.daTrilha(m, tr) && o.etapa(m) !== 'negada' &&
             !(SP.livreDeSprint && SP.livreDeSprint(m));
    });
    var itEnt = naFlag.filter(ehEntregue);
    var itAbe = naFlag.filter(function (m) { return !ehEntregue(m); });
    // Fora da sprint: o que o placar conta como entregue nesta sprint sem estar marcado nela.
    var p = SP.placarDaSprint(D, r, o.etapa, tr);
    var foraLista = [].concat(p.itens.validados || [], p.itens.aguardando || [], p.itens.pausadas || [])
      .filter(function (m) { return SP.doPO(m) !== r; });
    var total = naFlag.length;
    var entregues = itEnt.length;
    var atrasada = function (m) { return o.efetiva(m) === 'atrasado'; };
    var atrasadas = itAbe.filter(atrasada).length;

    // Dias uteis da sprint e quantos ja correram (hoje conta: a meta e do fim do dia).
    var dias = f ? SP.diasUteisDoMes(+r.slice(6, 10), +r.slice(3, 5), fer).filter(function (d) { return d >= f.de && d <= f.ate; }) : [];
    var corridos = dias.filter(function (d) { return d <= hoje; }).length;
    var ritmo = dias.length ? corridos / dias.length : 0;
    var meta = Math.round(total * ritmo);

    // Dia da entrega de cada entregue: pausada pela pausa, o resto pelo dev.
    var diaEnt = function (m) {
      if (iso(m.pausado_em) && ENTREGUE.indexOf(o.etapa(m)) < 0) return iso(m.pausado_em);
      return (CAP && CAP.diaDaEntrega ? CAP.diaDaEntrega(m) : '') || iso(m.primeira_validacao_em) || iso(m.entregue_em) || iso(m.concluido_em);
    };
    var burn = dias.filter(function (d) { return d <= hoje; }).map(function (d) {
      var feitas = itEnt.filter(function (m) { var e = diaEnt(m); return e && e <= d; }).length;
      return { d: d, aberto: total - feitas };
    });
    // O inicio desconta o que ja chegou entregue (foi para validacao antes da sprint).
    var jaEntregues = f ? itEnt.filter(function (m) { var e = diaEnt(m); return e && e < f.de; }).length : 0;

    // Projetos: o que esta na sprint, por projeto; sem projeto numa linha so.
    var projs = {};
    ((D && D.projetos) || []).forEach(function (pj) { if (pj && pj.id) projs[pj.id] = pj; });
    var grupos = {};
    var poe = function (m, ent) {
      var id = txt(m.projeto_id);
      var k = id && projs[id] ? id : '';
      var g = grupos[k] || (grupos[k] = { id: k, codigo: k ? txt(projs[k].codigo) : '', nome: k ? txt(projs[k].nome) : 'Fora dos projetos foco',
                                          entregues: 0, faltam: 0, atrasadas: 0, itens: [] });
      g.itens.push(m);
      if (ent) g.entregues++; else { g.faltam++; if (atrasada(m)) g.atrasadas++; }
    };
    itEnt.forEach(function (m) { poe(m, true); });
    itAbe.forEach(function (m) { poe(m, false); });
    var lista = Object.keys(grupos).map(function (k) {
      var g = grupos[k]; g.total = g.entregues + g.faltam; g.pct = g.total ? Math.round(g.entregues / g.total * 100) : 0; return g;
    });
    var projetos = lista.filter(function (g) { return g.id; })
      .sort(function (a, b) { return b.total - a.total || b.faltam - a.faltam || a.codigo.localeCompare(b.codigo); });
    var semProjeto = lista.filter(function (g) { return !g.id; })[0] || null;

    // Placar do time: em dia (no ritmo ou acima) e quem precisa entregar (maior fila primeiro).
    /* Por pessoa, do que e de dentro, com a regra do `rankingDaSprint`:
       demanda de dupla conta inteira para cada um. */
    var porNome = {};
    var conta = function (m, ent) {
      txt(m.dev).split('/').map(txt).filter(Boolean).forEach(function (n) {
        var a = porNome[n] || (porNome[n] = { nome: n, total: 0, entregues: 0, atrasadas: 0 });
        a.total++;
        if (ent) a.entregues++; else if (atrasada(m)) a.atrasadas++;
      });
    };
    itEnt.forEach(function (m) { conta(m, true); });
    itAbe.forEach(function (m) { conta(m, false); });
    var pessoas = Object.keys(porNome).map(function (n) {
      var a = porNome[n]; a.aberto = a.total - a.entregues; a.pct = a.total ? Math.round(a.entregues / a.total * 100) : 0; return a;
    });
    var corte = Math.round(ritmo * 100);
    var emDia = pessoas.filter(function (x) { return x.pct >= corte; })
      .sort(function (a, b) { return b.pct - a.pct || b.entregues - a.entregues || a.nome.localeCompare(b.nome, 'pt-BR'); });
    var precisam = pessoas.filter(function (x) { return x.pct < corte; })
      .sort(function (a, b) { return b.aberto - a.aberto || a.pct - b.pct || a.nome.localeCompare(b.nome, 'pt-BR'); });

    return {
      rotulo: r, faixa: f, total: total, entregues: entregues, fora: foraLista.length,
      concluidas: itEnt.filter(function (m) { return o.etapa(m) === 'concluido'; }).length,
      emValidacao: itEnt.filter(function (m) { var e = o.etapa(m); return e === 'validacao' || e === 'validacao_area'; }).length,
      valArea: itEnt.filter(function (m) { return o.etapa(m) === 'validacao_area'; }).length,
      // As em aberto por etapa, da mais perto da entrega para a mais longe.
      abertosPorEtapa: (function () {
        var ORDEM = ['em_andamento', 'planejado', 'planning', 'levantar_req', 'backlog'];
        var c = {};
        itAbe.forEach(function (m) { var e = o.etapa(m); c[e] = (c[e] || 0) + 1; });
        return Object.keys(c).sort(function (a, b) {
          var ia = ORDEM.indexOf(a), ib = ORDEM.indexOf(b);
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || c[b] - c[a];
        }).map(function (k) { return { k: k, n: c[k] }; });
      })(),
      valPO: itEnt.filter(function (m) { return o.etapa(m) === 'validacao'; }).length,
      pausadas: itEnt.filter(function (m) { var e = o.etapa(m); return e !== 'concluido' && e !== 'validacao' && e !== 'validacao_area'; }).length,
      diasCorridos: corridos, nPessoas: Object.keys(porNome).length,
      faltam: total - entregues, atrasadas: atrasadas, noPrazo: total - entregues - atrasadas,
      pctTotal: total ? Math.round(entregues / total * 100) : 0,
      meta: meta, ritmo: corte, pctParcial: meta ? Math.min(100, Math.round(entregues / meta * 100)) : (total ? 100 : 0),
      faltamMeta: Math.max(0, meta - entregues),
      dias: dias, burn: burn, inicioAberto: total - jaEntregues, projetos: projetos, semProjeto: semProjeto,
      emDia: emDia, precisam: precisam, itensAbertos: itAbe, itensEntregues: itEnt
    };
  }

  /** Os projetos que a TV mostra: os pedidos (que existem na sprint), ate 4;
   *  sem pedido nenhum, os quatro com mais demandas na sprint. */
  function escolhidos(projetos, pedidos) {
    var porChave = {};
    projetos.forEach(function (g) { porChave[g.id] = g; if (g.codigo) porChave[g.codigo.toUpperCase()] = g; });
    var vistos = {}, out = [];
    (pedidos || []).forEach(function (k) {
      var g = porChave[k] || porChave[String(k).toUpperCase()];
      if (g && !vistos[g.id] && out.length < MAX_PROJETOS) { vistos[g.id] = true; out.push(g); }
    });
    return out.length ? out : projetos.slice(0, MAX_PROJETOS);
  }

  /* A JANELA DO GANTT: das demandas mostradas, sempre com a sprint dentro, e
     com teto (60 dias para tras, 45 para a frente) — uma demanda de seis
     meses achataria todas as outras. */
  function janela(itens, f, hoje) {
    var de = f ? f.de : hoje, ate = f ? f.ate : hoje;
    itens.forEach(function (m) {
      var i = iso(m.inicio), e = iso(m.entrega);
      if (i && i < de) de = i;
      if (e && e > ate) ate = e;
    });
    var min = somaDias(hoje, -60), max = somaDias(hoje, 45);
    if (de < min) de = min;
    if (ate > max) ate = max;
    return { de: somaDias(de, -1), ate: somaDias(ate, 1) };
  }

  /* AS DATAS DA BARRA. Metade das demandas da sprint nao tem inicio ou
     entrega preenchidos; sem substituto, a linha ficava vazia. Sem inicio, a
     barra comeca na entrada na sprint (ou no primeiro dia dela); sem entrega,
     termina no dia em que foi entregue ou, aberta, no fim da sprint. A barra
     estimada sai tracejada, para ninguem ler como prazo combinado. */
  function datasGantt(m, f, diaEnt) {
    var i = iso(m.inicio), e = iso(m.entrega), estimada = !i || !e;
    if (!i) i = iso(m.sprint_po_em) || (f ? f.de : '');
    if (!e) e = (diaEnt && diaEnt(m)) || (f ? f.ate : '');
    if (f && i && i > f.ate && !iso(m.inicio)) i = f.de;
    return { inicio: i, entrega: e, estimada: estimada };
  }

  /** A barra de uma demanda na janela: left/width em %, e se foi cortada. */
  function barra(m, jn) {
    var tot = Math.max(1, difDias(jn.de, jn.ate));
    var e = iso(m.entrega), i = iso(m.inicio) || (e ? somaDias(e, -1) : '');
    if (!i && !e) return null;
    if (!e) e = somaDias(i, 1);
    if (e < i) { var t = i; i = e; e = t; }
    var a = i < jn.de ? jn.de : i, b = e > jn.ate ? jn.ate : e;
    if (b < jn.de || a > jn.ate) return null;
    return { left: difDias(jn.de, a) / tot * 100, width: Math.max(0.8, (difDias(a, b) + 1) / tot * 100),
             cortaIni: i < jn.de, cortaFim: e > jn.ate };
  }

  /** A situacao de cor da demanda no Gantt. */
  function corDe(m, entregue, efetiva, etapa) {
    if (entregue) return etapa(m) === 'concluido' ? 'ok' : 'in';
    return efetiva(m) === 'atrasado' ? 'dg' : 'ac';
  }

  // Ordem das linhas: atrasadas, depois abertas pela entrega, depois as entregues.
  function ordenaItens(g, entregueSet, efetiva) {
    var peso = function (m) { return entregueSet[m.id] ? 2 : efetiva(m) === 'atrasado' ? 0 : 1; };
    return g.itens.slice().sort(function (a, b) {
      return peso(a) - peso(b) || String(iso(a.entrega) || '9999').localeCompare(String(iso(b.entrega) || '9999')) || String(a.codigo).localeCompare(String(b.codigo));
    });
  }

  /* O BURNDOWN CONTRA O IDEAL. `serie` = tasks em aberto no inicio e no fim de
     cada dia; `n` = pontos ate o fim da sprint (inicio + dias uteis). O ideal
     vai do inicio ate zero no ultimo dia. Cada trecho sai VERMELHO quando o
     real esta acima do ideal (mais em aberto que o esperado: atras do ritmo) e
     VERDE no ideal ou abaixo; quando a linha cruza o ideal no meio do dia, o
     trecho e cortado no cruzamento. Devolve os trechos (em indice de ponto,
     com o real e o ideal nas duas pontas) e o estado de cada ponto. */
  function trechosBurn(serie, n) {
    var ini = serie.length ? serie[0] : 0;
    var ideal = function (i) { return n > 1 ? ini * (1 - i / (n - 1)) : 0; };
    var trechos = [], pontos = serie.map(function (v, i) { var d = v - ideal(i); return { v: v, ideal: ideal(i), dif: d, cor: d > 0.0001 ? 'dg' : 'ok' }; });
    for (var i = 0; i + 1 < serie.length; i++) {
      var da = pontos[i].dif, db = pontos[i + 1].dif;
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
        var t = da / (da - db), xm = i + t, vm = serie[i] + (serie[i + 1] - serie[i]) * t;
        trechos.push({ a: i, ra: serie[i], ia: ideal(i), b: xm, rb: vm, ib: vm, cor: da > 0 ? 'dg' : 'ok' });
        trechos.push({ a: xm, ra: vm, ia: vm, b: i + 1, rb: serie[i + 1], ib: ideal(i + 1), cor: db > 0 ? 'dg' : 'ok' });
      } else {
        trechos.push({ a: i, ra: serie[i], ia: ideal(i), b: i + 1, rb: serie[i + 1], ib: ideal(i + 1), cor: (da > 0.0001 || db > 0.0001) ? 'dg' : 'ok' });
      }
    }
    return { trechos: trechos, pontos: pontos };
  }

  /* ═══ AS TVS SAO CONFIGURADAS NO SISTEMA (10/12/2026) ═══════════════════
     "Mudando no sistema deve alterar na TV; forcar a atualizacao no sistema
     deve forcar na TV." Cada TV e um perfil na chave do topo `tvs` da base:
       { id, nome, trilha, formato, projetos: [ids, ate 4], forcar_em, atualizado_em, por }
     O admin edita em Configuracoes › TV da sprint. A TV abre pelo link
     (#tv/<id>; sem id, a "TV principal") e le o perfil da base — que ela ja
     rele a cada 30 s —, entao a mudanca chega sozinha. `forcar_em` novo faz a
     TV recarregar a pagina inteira (e pegar a versao nova do sistema). */
  var TRILHAS_TV = ['', 'tecnologia', 'dados_bi', 'sales_ops'];
  var PADRAO_TV = { id: 'padrao', nome: 'TV principal', trilha: '', formato: 'por-projeto', projetos: [], forcar_em: '' };
  function perfisDaTv(D) {
    var l = Array.isArray(D && D.tvs) ? D.tvs.filter(function (t) { return t && txt(t.id); }) : [];
    if (!l.some(function (t) { return t.id === 'padrao'; })) l = [Object.assign({}, PADRAO_TV)].concat(l);
    return l;
  }
  function perfilDaTv(D, id) {
    var l = perfisDaTv(D);
    var t = l.filter(function (x) { return x.id === txt(id); })[0] || l.filter(function (x) { return x.id === 'padrao'; })[0];
    return Object.assign({}, PADRAO_TV, t, { projetos: Array.isArray(t.projetos) ? t.projetos.slice(0, MAX_PROJETOS) : [] });
  }
  function slugTv(nome) {
    return String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'tv';
  }
  /** Cria ou edita um perfil. `x` = { id? (vazio = nova), nome, trilha, formato, projetos }. */
  function salvarPerfilTv(lista, x, quem, agora) {
    var base = (lista || []).map(function (t) { return Object.assign({}, t); });
    var nome = txt(x.nome).slice(0, 60);
    if (!nome) return { ok: false, erro: 'Dê um nome para a TV (ex.: TV da sala).', campo: 'nome' };
    if (TRILHAS_TV.indexOf(txt(x.trilha)) < 0) return { ok: false, erro: 'Time inválido.', campo: 'trilha' };
    if (!FORMATOS_TV.some(function (f) { return f === txt(x.formato); })) return { ok: false, erro: 'Formato do Gantt inválido.', campo: 'formato' };
    var proj = (Array.isArray(x.projetos) ? x.projetos : []).map(txt).filter(Boolean);
    if (proj.length > MAX_PROJETOS) return { ok: false, erro: 'No máximo ' + MAX_PROJETOS + ' projetos por TV.', campo: 'projetos' };
    var id = txt(x.id);
    if (!id) {
      var raizId = slugTv(nome), n = 1; id = raizId;
      while (base.some(function (t) { return t.id === id; }) || id === 'padrao') { n++; id = raizId + '-' + n; }
    }
    if (base.some(function (t) { return t.id !== id && txt(t.nome).toLowerCase() === nome.toLowerCase(); })) return { ok: false, erro: 'Já existe uma TV com esse nome.', campo: 'nome' };
    var antes = base.filter(function (t) { return t.id === id; })[0] || (id === 'padrao' ? Object.assign({}, PADRAO_TV) : null);
    var novo = Object.assign({}, antes || {}, { id: id, nome: nome, trilha: txt(x.trilha), formato: txt(x.formato), projetos: proj,
                                                 atualizado_em: agora, por: txt(quem) });
    if (!('forcar_em' in novo)) novo.forcar_em = '';
    var achou = false;
    base = base.map(function (t) { if (t.id === id) { achou = true; return novo; } return t; });
    if (!achou) base.push(novo);
    return { ok: true, lista: base, perfil: novo };
  }
  function excluirPerfilTv(lista, id) {
    if (txt(id) === 'padrao') return { ok: false, erro: 'A TV principal não se exclui; mude o nome ou a configuração dela.' };
    var base = (lista || []).filter(function (t) { return t && t.id !== txt(id); });
    return base.length === (lista || []).length ? { ok: false, erro: 'TV não encontrada.' } : { ok: true, lista: base };
  }
  /** Marca `forcar_em` numa TV (`id`) ou em todas (`'*'`): a TV recarrega ao ver a marca nova. */
  function forcarTv(lista, id, agora, quem) {
    var l = (lista || []).slice();
    if (!l.some(function (t) { return t && t.id === 'padrao'; })) l = [Object.assign({}, PADRAO_TV)].concat(l);
    var mexeu = 0;
    l = l.map(function (t) {
      if (id !== '*' && t.id !== id) return t;
      mexeu++;
      return Object.assign({}, t, { forcar_em: agora, forcado_por: txt(quem) });
    });
    return mexeu ? { ok: true, lista: l, n: mexeu } : { ok: false, erro: 'TV não encontrada.' };
  }
  /** A TV deve recarregar? `vista` = a marca que ela viu ao abrir. */
  function deveRecarregar(vista, perfil) { return vista != null && txt(perfil && perfil.forcar_em) !== txt(vista); }

  var api = { dadosDaTv: dadosDaTv, trechosBurn: trechosBurn, perfisDaTv: perfisDaTv, perfilDaTv: perfilDaTv, salvarPerfilTv: salvarPerfilTv,
              excluirPerfilTv: excluirPerfilTv, forcarTv: forcarTv, deveRecarregar: deveRecarregar, slugTv: slugTv, TRILHAS_TV: TRILHAS_TV, escolhidos: escolhidos, janela: janela, barra: barra, corDe: corDe, datasGantt: datasGantt, MAX_PROJETOS: MAX_PROJETOS, FORMATOS: FORMATOS };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  raiz.AXIS_TV = api;
  if (!AX) return;
  var H = AX.H;
  var esc = H.esc;
  function SP() { return raiz.SPRINTPO; }
  /* ATRASADA E A REGRA DE PRAZO DO SISTEMA (`PRAZO.estaAtrasada`, a mesma do
     inicio da sprint e das telas): `H.etapaDe` devolve a etapa gravada e nao
     marca o atraso. */
  function efetiva(m) {
    var e = H.colunaDe(m);
    return raiz.PRAZO && raiz.PRAZO.estaAtrasada && raiz.PRAZO.estaAtrasada(m, e, H.hoje()) ? 'atrasado' : e;
  }

  // ═══ PREFERENCIAS DA TV (no navegador) ═══════════════════════════════════
  /* `corte`: teto de linhas por projeto que o ajuste descobriu medindo a tela
     (ver `cabe`); zera quando a janela muda de tamanho ou o formato troca. */
  var est = { corte: 0, usado: 0, tbLim: 0, menuProj: false };

  /* DOIS MODOS (10/12/2026):
     - TV GERENCIADA: pelo link sem login (#tv ou #tv/<id>) ou por #tv/<id>
       logado. Obedece ao perfil da base (Configuracoes › TV da sprint), que so
       o admin mexe, e recarrega quando o sistema forca.
     - PAINEL PESSOAL: #tv logado, sem id (Sprints › Modo TV). Cada pessoa
       escolhe time, formato e projetos na propria tela, e a escolha fica no
       navegador dela. */
  var CHAVE_PESSOAL = 'axis.tv.pessoal';
  function lerPessoal() { try { var v = JSON.parse(localStorage.getItem(CHAVE_PESSOAL) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } }
  function gravaPessoal(v) { try { localStorage.setItem(CHAVE_PESSOAL, JSON.stringify(v)); } catch (_) {} }
  function idDaRota(ctx) { return txt(String(ctx.param || '').split('/')[0]); }
  function ehPessoal(ctx) { return !!ctx.embutido || (!!AX.APP.token && !AX.APP.visao && !idDaRota(ctx)); }
  /* Onde a tela esta aberta: a TV (#tv) ou a aba Sprint dos Paineis (embutida). */
  function naTela() { var r = AX.APP.rota || {}; return r.tela === 'tv' || (r.tela === 'paineis' && r.aba === 'sprint'); }
  function preferencias(ctx) {
    if (ehPessoal(ctx)) {
      var v = lerPessoal();
      return { pessoal: true, id: '', nome: 'Meu painel',
               formato: FORMATOS_TV.indexOf(v.formato) >= 0 ? v.formato : 'por-projeto',
               projetos: Array.isArray(v.projetos) ? v.projetos.slice(0, MAX_PROJETOS) : [],
               trilha: TRILHAS_TV.indexOf(v.trilha) >= 0 ? v.trilha : '' };
    }
    var pf = perfilDaTv(ctx.D, idDaRota(ctx));
    return { pessoal: false, id: pf.id, nome: pf.nome, formato: pf.formato, projetos: pf.projetos, trilha: pf.trilha, forcar_em: pf.forcar_em };
  }

  // ═══ CSS ═════════════════════════════════════════════════════════════════
  function css() {
    if (document.getElementById('css-tela-tv')) return;
    var s = document.createElement('style');
    s.id = 'css-tela-tv';
    s.textContent = [
      '.axa .app.app-cheia{display:block}',
      '.axa .app-cheia .main{padding:clamp(10px,1.1vw,22px) !important;gap:0 !important;min-height:100vh}',
      // A .view do app e flex em coluna: ali a altura da grade nao conta como definida e as linhas fr ficam com 0.
      '.axa .app-cheia .view{display:block}',
      '.axa .tv{--tvf:clamp(11px,.78vw,17px);font-size:var(--tvf);display:grid;gap:clamp(8px,.7vw,14px);height:calc(100vh - 2*clamp(10px,1.1vw,22px));' +
        'grid-template-columns:minmax(0,1.2fr) minmax(0,1.1fr) minmax(0,.7fr);grid-template-rows:auto auto minmax(0,.9fr) minmax(0,1.25fr);' +
        'grid-template-areas:"hd hd hd" "k k k" "bd pj tm" "gt gt tm"}',
      '.axa .tv-hd{grid-area:hd;display:flex;align-items:center;gap:14px;flex-wrap:wrap;min-height:0;height:auto}',
      '.axa .tv-hd .tt{flex:1;text-align:center;font-family:Montserrat,var(--font-ui);font-weight:800;font-size:2.1em;letter-spacing:-.01em;color:var(--tx)}',
      '.axa .tv-hd .tt small{display:block;font-family:var(--font-ui);font-weight:600;font-size:.42em;color:var(--tx3);letter-spacing:0;margin-top:2px}',
      '.axa .tv-hd .tv-lg{display:flex;align-items:center;gap:10px;min-width:180px}',
      '.axa .tv-hd .tv-lg img{height:2.2em;width:auto}',
      '.axa .tv-hd .ctl{display:flex;align-items:center;gap:8px;min-width:180px;justify-content:flex-end;flex-wrap:wrap;position:relative}',
      '.axa .tv-hd .ctl .note{font-size:.85em}',
      '.axa .tv-hd select,.axa .tv-hd .btns{height:2.4em;font-size:.9em}',
      '.axa .tv-k{grid-area:k;display:grid;grid-template-columns:.7fr 1.35fr 1.2fr 1.15fr;gap:inherit}',
      '.axa .tv-pn{background:rgba(var(--sf-rgb),.72);border:1px solid var(--bd);border-radius:14px;padding:.9em 1.1em;min-width:0;min-height:0;display:flex;flex-direction:column;gap:.6em;overflow:hidden}',
      '.axa .tv-pn>h2{margin:0;font-size:1em;font-weight:700;color:var(--tx2);display:flex;align-items:center;gap:8px;justify-content:space-between}',
      '.axa .tv-pn>h2 .note{font-weight:500;font-size:.85em}',
      '.axa .tv-kpi{gap:.3em;padding:.55em .9em}',
      '.axa .tv-kpi .kt{font-size:.72em;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--tx3)}',
      '.axa .tv-kpi .kv{display:flex;align-items:baseline;gap:.4em}',
      '.axa .tv-kpi .v{font-family:var(--font-mono);font-weight:700;font-size:1.45em;line-height:1;color:var(--tx)}',
      '.axa .tv-kpi .u{font-size:.8em;color:var(--tx3);font-weight:600}',
      '.axa .tv-kpi .kb{position:relative;display:flex;height:.38em;border-radius:99px;background:var(--track);overflow:visible}',
      '.axa .tv-kpi .kb i{display:block;height:100%}.axa .tv-kpi .kb i:first-child{border-radius:99px 0 0 99px}.axa .tv-kpi .kb i:last-of-type{border-radius:0 99px 99px 0}',
      '.axa .tv-kpi .kb .meta{position:absolute;top:-.3em;bottom:-.3em;width:3px;margin-left:-1px;background:var(--tx);border-radius:2px}',
      '.axa .tv-kpi .ks{display:flex;gap:.6em 1.2em;flex-wrap:wrap}',
      '.axa .tv-kpi .m{display:flex;flex-direction:column;gap:.1em;min-width:0}',
      '.axa .tv-kpi .ml{font-size:.7em;color:var(--tx3);white-space:nowrap}',
      '.axa .tv-kpi .mv{font-family:var(--font-mono);font-weight:700;font-size:1em;color:var(--tx2);white-space:nowrap}',
      '.axa .tv-kpi .mv small{font-family:var(--font-ui);font-weight:500;font-size:.6em;color:var(--tx3)}',
      '.axa .tv .tc-tx3{color:var(--tx3)}.axa .tv .tc-pu{color:var(--pu-t)}.axa .tv .tc-tl{color:var(--tl-t)}',
      // Cores com prefixo: `.in` e `.ok` ja sao classes do app (o .in e o campo de formulario).
      '.axa .tv .tc-ok{color:var(--ok-t)}.axa .tv .tc-wn{color:var(--wn-t)}.axa .tv .tc-dg{color:var(--dg-t)}.axa .tv .tc-in{color:var(--in-t)}.axa .tv .tc-ac{color:var(--ac-t)}',
      '.axa .tv-bd{grid-area:bd}.axa .tv-pj{grid-area:pj}.axa .tv-tm{grid-area:tm}.axa .tv-gt{grid-area:gt}',
      '.axa .tv-bd svg{flex:1;min-height:0;width:100%}',
      '.axa .tv-tb{width:100%;border-collapse:collapse;font-size:.95em}',
      '.axa .tv-tb th{font-weight:600;color:var(--tx3);text-align:left;padding:.35em .4em;border-bottom:1px solid var(--bd)}',
      '.axa .tv-tb td{padding:.34em .4em;border-bottom:1px solid var(--bd3);white-space:nowrap}',
      '.axa .tv-tb td.nm{overflow:hidden;text-overflow:ellipsis;max-width:14em}',
      '.axa .tv-tb .num{text-align:right;font-family:var(--font-mono)}',
      '.axa .tv-br{height:.8em;border-radius:3px;background:var(--track);overflow:hidden;min-width:5em}',
      '.axa .tv-br i{display:block;height:100%;border-radius:3px}',
      '.axa .tv-tm .sec{font-weight:700;font-size:.95em;margin-top:.2em}',
      '.axa .tv-tm .cols{display:grid;grid-template-columns:1fr;gap:.2em}',
      '.axa .tv-ps{display:grid;grid-template-columns:minmax(0,1fr) 4em 3.2em 2.7em;align-items:center;gap:.5em;padding:.26em .5em;border-radius:6px;font-size:.92em}',
      '.axa .tv-ps.p-ok{background:rgba(var(--ok-rgb),.1);color:var(--tx)}.axa .tv-ps.p-ru{background:rgba(var(--dg-rgb),.09);color:var(--tx)}',
      '.axa .tv-ps .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}',
      '.axa .tv-ps .num{text-align:right;font-family:var(--font-mono);color:var(--tx3)}',
      '.axa .tv-ps .pc{text-align:right;font-family:var(--font-mono);font-weight:700}',
      '.axa .tv-ps .pod{display:inline-flex;width:1.4em;height:1.4em;border-radius:50%;align-items:center;justify-content:center;font-size:.75em;font-weight:800;margin-right:.35em;background:var(--wn);color:#111}',
      '.axa .tv-ps .atr{color:var(--dg-t);font-size:.8em;margin-left:.3em;font-weight:700}',
      // Gantt
      '.axa .tv-gt .grade{display:grid;gap:1em;flex:1;min-height:0}',
      '.axa .tv-gt .grade.g4{grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr}',
      '.axa .tv-gt .grade.g2{grid-template-columns:1fr 1fr}',
      '.axa .tv-gt .grade.g1{grid-template-columns:1fr}',
      '.axa .gtc{border:1px solid var(--bd3);border-radius:10px;padding:.7em 1em;display:flex;flex-direction:column;gap:.25em;min-height:0;overflow:hidden;background:rgba(var(--sf-rgb),.35)}',
      '.axa .gtc .hd{display:flex;align-items:baseline;gap:.6em;font-size:1em;margin-bottom:.15em;white-space:nowrap;overflow:hidden;flex-shrink:0}',
      '.axa .gtc>.gt-eixo,.axa .gtc>.gt-ln,.axa .gtc>.gt-mais{flex-shrink:0}',
      '.axa .gtc .hd b{color:var(--ok-t);font-family:var(--font-mono)}',
      '.axa .gtc .hd .nm{overflow:hidden;text-overflow:ellipsis;font-weight:700}',
      '.axa .gtc .hd .dir{margin-left:auto;font-size:.85em;color:var(--tx3);display:flex;gap:.6em}',
      '.axa .gt-eixo,.axa .gt-ln{display:grid;grid-template-columns:var(--gt-rot,15em) minmax(0,1fr);align-items:center;gap:.5em}',
      '.axa .gt-eixo .tr{position:relative;height:1.3em;font-size:.75em;color:var(--tx4);font-family:var(--font-mono)}',
      '.axa .gt-eixo .tr span{position:absolute;transform:translateX(-50%);white-space:nowrap}',
      '.axa .gt-ln{font-size:.82em;min-height:1.55em}',
      '.axa .gt-2l{min-height:3.1em;padding:.3em 0;border-bottom:1px solid var(--bd3);gap:1em}',
      '.axa .gt-2l .t2 .sep{margin:0 .45em;color:var(--tx4)}',
      '.axa .gt-2l .rt{display:flex;flex-direction:column;gap:.25em;white-space:normal}',
      '.axa .gt-2l .t1,.axa .gt-2l .t2{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.axa .gt-2l .t1{color:var(--tx);font-weight:600}',
      '.axa .gt-2l .t2{font-size:.88em;color:var(--tx3)}.axa .gt-2l .t2 b{color:var(--tx2);font-weight:600}',
      '.axa .gt-lg{grid-template-columns:minmax(0,19em) 9.5em 15.5em 7.5em minmax(0,1fr) !important;border-bottom:1px solid var(--bd3);min-height:1.55em}',
      '.axa .gt-lg>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.axa .gt-lg .rt{color:var(--tx);font-weight:600}.axa .gt-lg .dv{color:var(--tx2);font-weight:600}.axa .gt-lg .dt{color:var(--tx3);font-family:var(--font-mono);font-size:.92em}',
      '.axa .gt-cab{font-size:.75em;color:var(--tx4);text-transform:uppercase;letter-spacing:.06em;border-bottom:1px solid var(--bd2)}',
      '.axa .gt-cab .tr{position:relative;height:1.3em;background:none;font-family:var(--font-mono);text-transform:none;letter-spacing:0}',
      '.axa .gt-cab .tr span{position:absolute;transform:translateX(-50%);white-space:nowrap}',
      '.axa .gt-ln.pj.gt-lg>.rt{grid-column:1 / 5}',
      '.axa .gt-ln .rt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--tx2)}',
      '.axa .gt-ln .rt code{font-family:var(--font-mono);color:var(--tx3);margin-right:.4em}',
      '.axa .gt-ln.pj .rt{font-weight:800;color:var(--tx);font-size:1.05em}',
      '.axa .gt-ln .tr{position:relative;height:1.05em;background:linear-gradient(90deg,transparent 0,transparent var(--sp-de),rgba(255,255,255,.045) var(--sp-de),rgba(255,255,255,.045) var(--sp-ate),transparent var(--sp-ate))}',
      '.axa .gt-ln .tr .hj{position:absolute;top:-.3em;bottom:-.3em;width:2px;background:var(--wn);opacity:.85}',
      '.axa .gt-ln .tr .b{position:absolute;top:.12em;bottom:.12em;border-radius:4px;min-width:4px}',
      '.axa .gt-ln .tr .b.b-ok{background:var(--ok)}.axa .gt-ln .tr .b.b-in{background:var(--in)}.axa .gt-ln .tr .b.b-ac{background:var(--ac)}.axa .gt-ln .tr .b.b-dg{background:var(--dg)}',
      '.axa .gt-ln .tr .b.b-est{opacity:.38}',
      '.axa .gt-ln .tr .b.b-ci{border-top-left-radius:0;border-bottom-left-radius:0}.axa .gt-ln .tr .b.b-cf{border-top-right-radius:0;border-bottom-right-radius:0}',
      '.axa .gt-ln.pj .tr .b{top:.05em;bottom:.05em;background:rgba(var(--tx-rgb,200,210,230),.18);overflow:hidden}',
      '.axa .gt-ln.pj .tr .b i{display:block;height:100%;background:var(--ok)}',
      '.axa .gt-mais{font-size:.78em;color:var(--tx4);padding-left:.2em}',
      '.axa .gt-leg{display:flex;gap:1em;font-size:.8em;color:var(--tx3);flex-wrap:wrap}',
      '.axa .gt-leg i{display:inline-block;width:.9em;height:.6em;border-radius:2px;margin-right:.35em;vertical-align:.05em}',
      '.axa .tv-mp{position:absolute;right:0;top:calc(100% + 6px);z-index:30;background:var(--sf);border:1px solid var(--bd2);border-radius:12px;padding:10px;width:min(440px,90vw);max-height:60vh;overflow:auto;box-shadow:0 20px 50px rgba(0,0,0,.45);font-size:13px}',
      '.axa .tv-mp label{display:flex;align-items:center;gap:8px;padding:6px 6px;border-radius:8px;cursor:pointer}',
      '.axa .tv-mp label:hover{background:var(--sf2)}.axa .tv-mp label.off{opacity:.45;cursor:not-allowed}',
      '.axa .tv-mp .n{margin-left:auto;font-family:var(--font-mono);color:var(--tx3)}',
      // Embutida nos Paineis: cabe abaixo do topo e das abas do sistema.
      '.axa .tv.tv-emb{height:max(780px,calc(100vh - 176px));font-size:clamp(11px,.7vw,15px)}',
      '.axa .tv.tv-emb .tv-hd .tt{font-size:1.6em;text-align:left}.axa .tv.tv-emb .tv-lg{display:none}',
      // Telas menores que uma TV: rola em vez de espremer.
      '@media (max-width: 1100px){.axa .tv{height:auto;grid-template-columns:minmax(0,1fr);grid-template-rows:none;grid-template-areas:"hd" "k" "bd" "pj" "tm" "gt"}' +
        '.axa .tv-k{grid-template-columns:repeat(2,minmax(0,1fr))}.axa .tv-gt .grade.g4,.axa .tv-gt .grade.g2{grid-template-columns:1fr;grid-template-rows:none}.axa .tv-tm .cols{grid-template-columns:1fr}}'
    ].join('\n');
    document.head.appendChild(s);
  }

  // ═══ PEDACOS ═════════════════════════════════════════════════════════════
  function corPct(p) { return p >= 80 ? 'var(--ok)' : p >= 50 ? 'var(--wn)' : 'var(--dg)'; }
  function corPctT(p) { return p >= 80 ? 'tc-ok' : p >= 50 ? 'tc-wn' : 'tc-dg'; }

  /* OS CARTOES: rotulo em cima, um numero grande, uma barra e os numeros de
     apoio embaixo (rotulo acima do valor) — na TV o olho le o numero grande e
     a barra; o detalhe fica para quem chega perto. */
  function cartao(rot, valor, unid, corV, barraHtml, minis) {
    return '<section class="tv-pn tv-kpi"><div class="kt">' + esc(rot) + '</div>' +
      '<div class="kv"><span class="v ' + (corV || '') + '">' + valor + '</span>' + (unid ? '<span class="u">' + unid + '</span>' : '') + '</div>' +
      (barraHtml || '<div class="kb vazio"></div>') +
      '<div class="ks">' + minis.map(function (m) {
        return '<div class="m"><span class="ml">' + esc(m[0]) + '</span><span class="mv ' + (m[2] || '') + '">' + m[1] + '</span></div>';
      }).join('') + '</div></section>';
  }
  function cartoes(x) {
    var pct = function (n) { return x.total ? Math.min(100, n / x.total * 100) : 0; };
    var bEnt = '<div class="kb"><i style="width:' + pct(x.concluidas) + '%;background:var(--ok)" title="Concluídas"></i>' +
      '<i style="width:' + pct(x.valPO) + '%;background:var(--in)" title="Validação PM/PO"></i>' +
      '<i style="width:' + pct(x.valArea) + '%;background:var(--pu)" title="Validação da área"></i>' +
      '<i style="width:' + pct(x.pausadas) + '%;background:var(--tx4)" title="Pausadas"></i></div>';
    /* Faltam, por etapa (pedido de 10/12): a barra e os numeros dizem onde estao
       as em aberto — em andamento, planejado, backlog... As atrasadas sao um
       recorte delas, em vermelho. */
    var ETP = { em_andamento: ['Em andamento', 'var(--ac)', 'tc-ac'], planejado: ['Planejado', 'var(--in)', 'tc-in'], planning: ['Planning', 'var(--tl)', 'tc-tl'],
                levantar_req: ['Aprov. de requisitos', 'var(--pu)', 'tc-pu'], backlog: ['Backlog', 'var(--tx4)', 'tc-tx3'] };
    var etp = function (k) { return ETP[k] || [((H.ETAPA_POR_ID && H.ETAPA_POR_ID[k]) || {}).rotulo || k, 'var(--tx4)', 'tc-tx3']; };
    var bFal = '<div class="kb">' + (x.abertosPorEtapa || []).map(function (g) {
      return '<i style="width:' + pct(g.n) + '%;background:' + etp(g.k)[1] + '" title="' + esc(etp(g.k)[0]) + ': ' + g.n + '"></i>';
    }).join('') + '</div>';
    var bSp = '<div class="kb"><i style="width:' + x.pctTotal + '%;background:' + corPct(x.pctParcial) + '"></i><b class="meta" style="left:' + x.ritmo + '%" title="Meta de hoje: ' + x.ritmo + '%"></b></div>';
    return '<div class="tv-k">' +
      cartao('Tasks na sprint', x.total, 'tasks', '', '<div class="kb"><i style="width:' + (x.dias.length ? x.diasCorridos / x.dias.length * 100 : 0) + '%;background:var(--tx4)"></i></div>',
        [['Dia da sprint', x.diasCorridos + ' de ' + x.dias.length], ['Pessoas', x.nPessoas]]) +
      cartao('Entregues', x.entregues, 'de ' + x.total, 'tc-ok', bEnt,
        [['Concluídas', x.concluidas, 'tc-ok'], ['Validação PM/PO', x.valPO, 'tc-in'], ['Validação da área', x.valArea, 'tc-pu']]
          .concat(x.pausadas ? [['Pausadas', x.pausadas, 'tc-tx3']] : [], [['Fora da sprint', x.fora, 'tc-tx3']])) +
      cartao('Faltam', x.faltam, 'em aberto', 'tc-wn', bFal,
        (x.abertosPorEtapa || []).map(function (g) { return [etp(g.k)[0], g.n, etp(g.k)[2]]; })
          .concat([['Atrasadas', x.atrasadas, x.atrasadas ? 'tc-dg' : 'tc-tx3']])) +
      cartao('Sprint entregue', x.pctTotal + '%', 'do total', corPctT(x.pctParcial), bSp,
        [['Contra a meta de hoje', x.pctParcial + '%', corPctT(x.pctParcial)], ['Meta hoje', x.meta + ' <small>(' + x.ritmo + '%)</small>'],
         ['Faltam para a meta', x.faltamMeta, x.faltamMeta ? 'tc-dg' : 'tc-ok']]) +
      '</div>';
  }

  function svgBurn(x) {
    var W = 600, Hh = 260, x0 = 40, x1 = 585, y0 = 18, y1 = 215;
    var n = x.dias.length + 1;            // o ponto 0 e o inicio
    var topo = Math.max(1, x.total);
    var passo = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].filter(function (q) { return Math.ceil(topo / q) <= 5; })[0] || 500;
    topo = Math.ceil(topo / passo) * passo;
    var X = function (i) { return n <= 1 ? (x0 + x1) / 2 : x0 + 10 + (x1 - x0 - 20) * i / (n - 1); };
    var Y = function (v) { return y1 - (y1 - y0) * v / topo; };
    var grade = '', rot = '';
    for (var v = 0; v <= topo; v += passo) { grade += 'M' + x0 + ' ' + Y(v) + 'H' + x1; rot += '<text x="' + (x0 - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + v + '</text>'; }
    var dsem = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
    var eixo = '<text x="' + X(0) + '" y="240" text-anchor="middle">início</text>' + x.dias.map(function (d, i) {
      return '<text x="' + X(i + 1) + '" y="240" text-anchor="middle">' + dsem[H.data(d).getDay()] + ' ' + d.slice(8, 10) + '/' + d.slice(5, 7) + '</text>';
    }).join('');
    var serie = [{ v: x.inicioAberto != null ? x.inicioAberto : x.total, rot: 'início' }].concat(x.burn.map(function (b) { return { v: b.aberto, rot: H.dm(b.d) }; }));
    var tb = trechosBurn(serie.map(function (s) { return s.v; }), n);
    var COR = { dg: 'var(--dg)', ok: 'var(--ok)' }, FUNDO = { dg: 'rgba(var(--dg-rgb),.30)', ok: 'rgba(var(--ok-rgb),.26)' };
    // A faixa entre o real e o ideal: o tamanho do atraso (ou da folga), na cor dele.
    var faixas = tb.trechos.map(function (t) {
      return '<path d="M' + X(t.a) + ' ' + Y(t.ra) + ' L' + X(t.b) + ' ' + Y(t.rb) + ' L' + X(t.b) + ' ' + Y(t.ib) + ' L' + X(t.a) + ' ' + Y(t.ia) + ' Z" style="fill:' + FUNDO[t.cor] + ';stroke:none"></path>';
    }).join('');
    var linhas = tb.trechos.map(function (t) {
      return '<path d="M' + X(t.a) + ' ' + Y(t.ra) + ' L' + X(t.b) + ' ' + Y(t.rb) + '" style="stroke:' + COR[t.cor] + ';stroke-width:3;fill:none;stroke-linecap:round"></path>';
    }).join('');
    var pts = tb.pontos.map(function (pt, i) {
      return '<circle cx="' + X(i) + '" cy="' + Y(pt.v) + '" r="4.5" style="fill:' + COR[pt.cor] + '"><title>' + esc(serie[i].rot) + ': ' + pt.v + ' em aberto · ideal ' + Math.round(pt.ideal) + '</title></circle>' +
        '<text x="' + X(i) + '" y="' + (Y(pt.v) - 9) + '" text-anchor="middle" style="fill:var(--tx);font-weight:700">' + pt.v + '</text>';
    }).join('');
    var idealFim = X(n - 1);
    var ult = tb.pontos[tb.pontos.length - 1];
    var dif = ult ? Math.round(ult.dif) : 0;
    // O quanto o ultimo dia esta do ideal, ao lado do ultimo ponto.
    var hojeTxt = ult && tb.pontos.length > 1 ? '<text x="' + (X(tb.pontos.length - 1) + 10) + '" y="' + (Y(ult.v) + 4) + '" style="fill:' + (dif > 0 ? 'var(--dg-t)' : 'var(--ok-t)') + ';font-family:var(--font-mono);font-size:12px;font-weight:700">' +
      (dif > 0 ? '+' + dif : dif < 0 ? '−' + (-dif) : '=') + ' vs. ideal</text>' : '';
    return '<svg viewBox="0 0 ' + W + ' ' + Hh + '" preserveAspectRatio="none" role="img" aria-label="Tasks em aberto por dia: ' +
      esc(serie.map(function (s) { return s.rot + ' ' + s.v; }).join(', ')) + '">' +
      '<path d="' + grade + '" style="stroke:var(--bd);stroke-width:1;fill:none"></path>' +
      '<g style="fill:var(--tx4);font-family:var(--font-mono);font-size:11px">' + rot + '</g>' +
      faixas +
      '<path d="M' + X(0) + ' ' + Y(serie[0].v) + ' L' + idealFim + ' ' + Y(0) + '" style="stroke:var(--tx2);stroke-width:2;stroke-dasharray:7 6;fill:none"></path>' +
      linhas +
      '<g style="font-family:var(--font-mono);font-size:12px">' + pts + '</g>' + hojeTxt +
      '<g style="fill:var(--tx3);font-family:var(--font-ui);font-size:11px">' + eixo + '</g></svg>';
  }

  function blocoBurn(x) {
    return '<section class="tv-pn tv-bd"><h2>Burndown da sprint <span class="note">tasks em aberto · <span style="color:var(--ok-t)">■</span> no ritmo · <span style="color:var(--dg-t)">■</span> atrás do ritmo · ┄ ideal</span></h2>' +
      (x.dias.length ? svgBurn(x) : H.vazio('chart', 'Sem dias úteis nesta sprint', '')) + '</section>';
  }

  function blocoProjetos(x) {
    var linhas = x.projetos.concat(x.semProjeto ? [x.semProjeto] : []);
    return '<section class="tv-pn tv-pj"><h2>Conclusão dos projetos foco na sprint</h2>' +
      (linhas.length ? '<table class="tv-tb"><thead><tr><th>Projeto</th><th class="num">Entregues</th><th class="num">Faltam</th><th>% entregue</th><th class="num"></th></tr></thead><tbody>' +
        linhas.slice(0, est.tbLim || 8).map(function (g) {
          return '<tr><td class="nm" title="' + esc((g.codigo ? g.codigo + ' · ' : '') + g.nome) + '">' + (g.codigo ? '<code style="color:var(--tx3);font-family:var(--font-mono);margin-right:.4em">' + esc(g.codigo) + '</code>' : '') + esc(g.nome) + '</td>' +
            '<td class="num">' + g.entregues + '</td><td class="num' + (g.atrasadas ? ' tc-dg' : '') + '" title="' + g.atrasadas + ' atrasada(s)">' + g.faltam + '</td>' +
            '<td style="width:30%"><div class="tv-br"><i style="width:' + g.pct + '%;background:' + corPct(g.pct) + '"></i></div></td>' +
            '<td class="num ' + corPctT(g.pct) + '">' + g.pct + '%</td></tr>';
        }).join('') + '</tbody></table>' + (linhas.length > (est.tbLim || 8) ? '<span class="gt-mais">+ ' + (linhas.length - (est.tbLim || 8)) + ' projetos</span>' : '')
        : H.vazio('package', 'Nada nesta sprint', '')) + '</section>';
  }

  function linhaPessoa(p, cls, pos) {
    return '<div class="tv-ps ' + cls + '" title="' + esc(p.nome + ': ' + p.entregues + ' de ' + p.total + ' entregues, ' + p.aberto + ' em aberto' + (p.atrasadas ? ', ' + p.atrasadas + ' atrasada(s)' : '')) + '">' +
      '<span class="nm">' + (pos ? '<span class="pod">' + pos + '</span>' : '') + esc(p.nome) + (p.atrasadas ? '<span class="atr">' + p.atrasadas + ' atr.</span>' : '') + '</span>' +
      '<span class="tv-br"><i style="width:' + p.pct + '%;background:' + corPct(p.pct) + '"></i></span>' +
      '<span class="num">' + p.entregues + '/' + p.total + '</span><span class="pc ' + corPctT(p.pct) + '">' + p.pct + '%</span></div>';
  }

  function blocoTime(x) {
    return '<section class="tv-pn tv-tm"><h2>Placar do time <span class="note">ritmo esperado hoje: ' + x.ritmo + '%</span></h2>' +
      '<div class="sec tc-ok">Em dia · no ritmo da sprint ou acima</div>' +
      (x.emDia.length ? '<div class="cols">' + x.emDia.map(function (p, i) { return linhaPessoa(p, 'p-ok', i < 3 ? i + 1 : 0); }).join('') + '</div>'
        : '<span class="note">Ninguém no ritmo ainda.</span>') +
      '<div class="sec tc-dg" style="margin-top:.5em">Precisam entregar · maior fila primeiro</div>' +
      (x.precisam.length ? '<div class="cols">' + x.precisam.map(function (p) { return linhaPessoa(p, 'p-ru', 0); }).join('') + '</div>'
        : '<span class="note">Todo mundo no ritmo.</span>') + '</section>';
  }

  // ── Gantt ─────────────────────────────────────────────────────────────
  function eixoGantt(jn) {
    var tot = Math.max(1, difDias(jn.de, jn.ate));
    var passo = Math.max(1, Math.ceil(tot / 7));
    var marcas = '';
    for (var k = 1; k < tot; k += passo) {
      var d = somaDias(jn.de, k);
      marcas += '<span style="left:' + (k / tot * 100) + '%">' + d.slice(8, 10) + '/' + d.slice(5, 7) + '</span>';
    }
    return '<div class="gt-eixo"><span></span><div class="tr">' + marcas + '</div></div>';
  }
  function estiloTrilho(jn, f, hoje) {
    var tot = Math.max(1, difDias(jn.de, jn.ate));
    var pc = function (d) { return Math.max(0, Math.min(100, difDias(jn.de, d) / tot * 100)); };
    return { estilo: f ? '--sp-de:' + pc(f.de) + '%;--sp-ate:' + pc(somaDias(f.ate, 1)) + '%' : '', hoje: pc(hoje) };
  }
  /* A LINHA DA TASK diz, sem passar o mouse, QUAL e (codigo e titulo), COM
     QUEM esta, as DATAS e a SITUACAO. No painel estreito (por projeto) em duas
     linhas de texto; no Gantt unico, em colunas. Data que falta e dita
     ("sem entrega") e a barra dela sai apagada. Quando o prazo do sistema
     (o da sprint) difere da entrega gravada, os dois aparecem. */
  function situacaoTxt(m, cor) {
    var e = H.colunaDe(m);
    if (cor === 'dg') {
      var d = raiz.PRAZO && raiz.PRAZO.diasDeAtraso ? raiz.PRAZO.diasDeAtraso(m, e, H.hoje()) : 0;
      return '<span class="tc-dg">atrasada' + (d ? ' ' + d + 'd' : '') + '</span>';
    }
    if (cor === 'ok') return '<span class="tc-ok">concluída</span>';
    if (cor === 'in') return '<span class="tc-in">em validação</span>';
    return '';   // em andamento e o normal: a barra ja diz, o texto so pesava
  }
  function datasTxt(m) {
    var i = iso(m.inicio), e = iso(m.entrega);
    if (!i && !e) return 'sem datas';
    var t = !i ? 'até ' + H.dm(e) : !e ? 'desde ' + H.dm(i) : H.dm(i) + ' → ' + H.dm(e);
    // O prazo da sprint so aparece quando a entrega gravada ja passou: e ai que ele explica a cor.
    var pz = e && e < H.hoje() && raiz.PRAZO && raiz.PRAZO.prazoEfetivo ? iso(raiz.PRAZO.prazoEfetivo(m, e)) : '';
    if (pz && pz !== e && H.colunaDe(m) !== 'concluido') t += ' · prazo ' + H.dm(pz);
    return t;
  }
  function trilho(b, tri, cor, dt) {
    return '<div class="tr" style="' + tri.estilo + '"><span class="hj" style="left:' + tri.hoje + '%"></span>' +
      (b ? '<span class="b b-' + cor + (dt && dt.estimada ? ' b-est' : '') + (b.cortaIni ? ' b-ci' : '') + (b.cortaFim ? ' b-cf' : '') + '" style="left:' + b.left + '%;width:' + b.width + '%"></span>' : '') +
      '</div>';
  }
  function linhaDemanda(m, jn, tri, cor, dt, largo) {
    var b = barra(dt || m, jn);
    var dev = txt(m.dev) || 'sem responsável';
    var tit = (m.codigo || '') + ' · ' + (m.titulo || '') + ' · ' + dev + ' · ' + datasTxt(m);
    if (largo) {
      return '<div class="gt-ln gt-lg" title="' + esc(tit) + '"><span class="rt"><code>' + esc(m.codigo || '—') + '</code>' + esc(m.titulo || '') + '</span>' +
        '<span class="dv">' + esc(dev) + '</span><span class="dt">' + datasTxt(m) + '</span><span class="st">' + situacaoTxt(m, cor) + '</span>' + trilho(b, tri, cor, dt) + '</div>';
    }
    return '<div class="gt-ln gt-2l" title="' + esc(tit) + '"><span class="rt"><span class="t1"><code>' + esc(m.codigo || '—') + '</code>' + esc(m.titulo || '') + '</span>' +
      '<span class="t2"><b>' + esc(dev) + '</b><span class="sep">·</span>' + datasTxt(m) + (function (st) { return st ? '<span class="sep">·</span>' + st : ''; })(situacaoTxt(m, cor)) + '</span></span>' + trilho(b, tri, cor, dt) + '</div>';
  }
  function linhaProjeto(g, jn, tri, dtDe) {
    var ini = '', fim = '';
    g.itens.forEach(function (m) {
      var d = dtDe(m), i = d.inicio, e = d.entrega;
      if (i && (!ini || i < ini)) ini = i;
      if (e && (!fim || e > fim)) fim = e;
    });
    var b = ini ? barra({ inicio: ini, entrega: fim }, jn) : null;
    return '<div class="gt-ln pj' + (jn.largo ? ' gt-lg' : '') + '" title="' + esc(g.codigo + ' · ' + g.nome + ': ' + g.entregues + ' de ' + g.total + ' entregues (' + g.pct + '%)') + '">' +
      '<span class="rt">' + esc(g.codigo ? g.codigo + ' · ' : '') + esc(g.nome) + ' <span class="' + corPctT(g.pct) + '" style="font-family:var(--font-mono)">' + g.pct + '%</span></span>' +
      '<div class="tr" style="' + tri.estilo + '"><span class="hj" style="left:' + tri.hoje + '%"></span>' +
      (b ? '<span class="b" style="left:' + b.left + '%;width:' + b.width + '%"><i style="width:' + g.pct + '%"></i></span>' : '') + '</div></div>';
  }

  function blocoGantt(x, sel, fmt, ctxGt) {
    var hoje = ctxGt.hoje, f = x.faixa;
    var entSet = {};
    x.itensEntregues.forEach(function (m) { entSet[m.id] = true; });
    var efetiva = ctxGt.efetiva, etapa = ctxGt.etapa;
    var leg = '<span class="gt-leg"><span><i style="background:var(--ok)"></i>concluída</span><span><i style="background:var(--in)"></i>em validação</span>' +
      '<span><i style="background:var(--ac)"></i>no prazo</span><span><i style="background:var(--dg)"></i>atrasada</span>' +
      '<span><i style="background:var(--ac);opacity:.38"></i>sem data (estimada)</span>' +
      '<span><i style="background:var(--wn);width:2px"></i>hoje</span><span><i style="background:rgba(255,255,255,.15)"></i>semana da sprint</span></span>';
    var titulo = '<h2>Projetos foco · ' + esc(fmt === 'unico' ? 'Gantt único' : 'Gantt por projeto') + leg + '</h2>';
    if (!sel.length) return '<section class="tv-pn tv-gt">' + titulo + H.vazio('package', 'Nenhum projeto com demanda nesta sprint', 'As demandas sem projeto aparecem na tabela ao lado.') + '</section>';
    var corM = function (m) { return corDe(m, !!entSet[m.id], efetiva, etapa); };
    var CAPg = raiz.CAPACIDADE;
    var diaEnt = function (m) { return entSet[m.id] ? ((CAPg && CAPg.diaDaEntrega ? CAPg.diaDaEntrega(m) : '') || iso(m.entregue_em) || iso(m.concluido_em)) : ''; };
    var cacheDt = {};
    var dtDe = function (m) { return cacheDt[m.id] || (cacheDt[m.id] = datasGantt(m, f, diaEnt)); };
    var datasDe = function (lista) { return lista.map(dtDe); };
    var h;
    if (fmt === 'unico') {
      var todos = [];
      sel.forEach(function (g) { todos = todos.concat(g.itens); });
      var jn = janela(datasDe(todos), f, hoje), tri = estiloTrilho(jn, f, hoje);
      // Cada projeto gasta a linha dele e a do "+N"; o resto e das tasks.
      var porProj = Math.max(1, Math.floor((ctxGt.linhas + 1) / sel.length) - 2);
      if (est.corte) porProj = Math.min(porProj, est.corte);
      est.usado = porProj;
      jn.largo = true;
      h = '<div class="gtc gtc-lg" style="flex:1"><div class="gt-ln gt-lg gt-cab"><span>Task</span><span>Responsável</span><span>Início → entrega</span><span>Situação</span>' +
        eixoGantt(jn).replace('<div class="gt-eixo"><span></span>', '').replace(/<\/div>$/, '') + '</div>' + sel.map(function (g) {
        var its = ordenaItens(g, entSet, efetiva);
        return linhaProjeto(g, jn, tri, dtDe) + its.slice(0, porProj).map(function (m) { return linhaDemanda(m, jn, tri, corM(m), dtDe(m), true); }).join('') +
          (its.length > porProj ? '<span class="gt-mais">+ ' + (its.length - porProj) + ' demandas de ' + esc(g.codigo || g.nome) + '</span>' : '');
      }).join('') + '</div>';
    } else {
      var cls = sel.length >= 3 ? 'g4' : sel.length === 2 ? 'g2' : 'g1';
      var maxLin = sel.length >= 3 ? Math.max(2, Math.floor((ctxGt.linhas / 2 - 3) / 1.9)) : Math.max(3, Math.floor((ctxGt.linhas - 3) / 1.6));
      if (est.corte) maxLin = Math.min(maxLin, est.corte);
      est.usado = maxLin;
      h = '<div class="grade ' + cls + '">' + sel.map(function (g) {
        var its = ordenaItens(g, entSet, efetiva);
        var jn2 = janela(datasDe(g.itens), f, hoje), tri2 = estiloTrilho(jn2, f, hoje);
        return '<div class="gtc" style="--gt-rot:' + (sel.length >= 3 ? '52%' : '38%') + '"><div class="hd"><span class="nm">' + esc(g.codigo ? g.codigo + ' · ' : '') + esc(g.nome) + '</span>' +
          '<span class="dir"><span><b>' + g.entregues + '</b> entregues</span><span>' + g.faltam + ' faltam</span>' + (g.atrasadas ? '<span class="tc-dg">' + g.atrasadas + ' atrasadas</span>' : '') +
          '<span class="' + corPctT(g.pct) + '">' + g.pct + '%</span></span></div>' + eixoGantt(jn2) +
          its.slice(0, maxLin).map(function (m) { return linhaDemanda(m, jn2, tri2, corM(m), dtDe(m)); }).join('') +
          (its.length > maxLin ? '<span class="gt-mais">+ ' + (its.length - maxLin) + ' demandas</span>' : '') + '</div>';
      }).join('') + '</div>';
    }
    return '<section class="tv-pn tv-gt">' + titulo + h + '</section>';
  }

  // ── Escolha dos projetos do painel pessoal (ate 4) ──
  function menuProjetos(x, sel) {
    var marc = {};
    sel.forEach(function (g) { marc[g.id] = true; });
    var cheio = sel.length >= MAX_PROJETOS;
    return '<div class="tv-mp" role="dialog" aria-label="Projetos visíveis no Gantt">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><b>Projetos no Gantt (até ' + MAX_PROJETOS + ')</b>' +
      '<button type="button" class="btns" data-tv="mp-fechar">Fechar</button></div>' +
      x.projetos.map(function (g) {
        var on = !!marc[g.id], off = !on && cheio;
        return '<label class="' + (off ? 'off' : '') + '"><input type="checkbox" data-tv-proj="' + esc(g.id) + '"' + (on ? ' checked' : '') + (off ? ' disabled' : '') + '>' +
          '<span>' + esc(g.codigo ? g.codigo + ' · ' : '') + esc(g.nome) + '</span><span class="n">' + g.total + '</span></label>';
      }).join('') +
      '<div style="display:flex;justify-content:space-between;margin-top:6px"><button type="button" class="btns" data-tv="mp-auto">Os 4 com mais demandas</button>' +
      '<span class="note" style="align-self:center">' + sel.length + ' de ' + MAX_PROJETOS + '</span></div></div>';
  }

  // ═══ A TELA ══════════════════════════════════════════════════════════════
  function montar(ctx) {
    css();
    var D = ctx.D, S = SP();
    var r = H.sprintAtual();
    if (!S || !r) return '<div class="tv">' + H.vazio('refresh', 'Sem sprint atual', 'Não há sprint no calendário para hoje.') + '</div>';
    var pref = preferencias(ctx);
    /* O corte de linhas que o ajuste descobriu vale para ESTA tela: trocar de
       modo (TV x aba dos Paineis), de formato ou de tamanho comeca de novo. */
    var chaveCorte = (ctx.embutido ? 'e' : 't') + '|' + pref.formato + '|' + (window.innerHeight || 0) + '|' + (pref.projetos || []).join(',');
    if (chaveCorte !== est.chaveCorte) { est.chaveCorte = chaveCorte; est.corte = 0; est.tbLim = 0; }
    var o = { SP: S, CAP: raiz.CAPACIDADE, etapa: H.colunaDe, efetiva: efetiva, hoje: H.hoje(), trilha: pref.trilha };
    var x = dadosDaTv(D, r, o);
    var sel = escolhidos(x.projetos, pref.projetos);
    var f = x.faixa;
    var nomeTr = !pref.trilha ? 'Tecnologia' : pref.trilha === 'tecnologia' ? 'Desenvolvimento' : ((S.TRILHAS.filter(function (t) { return t.k === pref.trilha; })[0] || {}).nome || pref.trilha);
    var sit = S.situacaoDaSprint(D, r);
    var quando = AX.APP.carregadoEm ? new Date(AX.APP.carregadoEm) : new Date();
    var hhmm = String(quando.getHours()).padStart(2, '0') + ':' + String(quando.getMinutes()).padStart(2, '0');
    var logado = !!AX.APP.token;
    var hd = '<div class="tv-hd"><span class="tv-lg"><img src="axis/marca/axis-logo-branco-crop.png" alt="AXIS"></span>' +
      '<div class="tt">' + esc(nomeTr) + ' · Sprint ' + esc(S.rotuloCurto(r)) +
      '<small>' + esc(pref.nome) + ' · ' + (f ? esc(H.dm(f.de) + ' a ' + H.dm(f.ate)) : '') + ' · ' + esc(sit === 'em_curso' ? 'em curso' : sit === 'fechada' ? 'fechada' : 'montando') +
      ' · dados de ' + hhmm + ' · atualiza sozinho a cada 30 s' + (pref.pessoal ? ' · suas escolhas ficam neste navegador' : '') + '</small></div>' +
      '<div class="ctl">' +
      (pref.pessoal ? '<select data-tv="trilha" aria-label="Time">' + [['', 'Todos'], ['tecnologia', 'Desenvolvimento'], ['dados_bi', 'Dados/BI'], ['sales_ops', 'Sales Ops']].map(function (t) {
          return '<option value="' + t[0] + '"' + (t[0] === pref.trilha ? ' selected' : '') + '>' + t[1] + '</option>';
        }).join('') + '</select>' +
        '<select data-tv="formato" aria-label="Formato do Gantt">' + FORMATOS.map(function (t) {
          return '<option value="' + t.k + '"' + (t.k === pref.formato ? ' selected' : '') + '>' + t.rot + '</option>';
        }).join('') + '</select>' +
        '<button type="button" class="btns" data-tv="mp" aria-expanded="' + !!est.menuProj + '">' + H.ico('layers') + ' Projetos (' + sel.length + '/' + MAX_PROJETOS + ')</button>' : '') +
      '<button type="button" class="btns" data-tv="atualizar" title="Ler os dados de novo agora">' + H.ico('refresh') + ' Atualizar</button>' +
      (ctx.embutido ? '' : '<button type="button" class="btns" data-tv="cheia" title="Tela cheia">' + H.ico('present') + '</button>') +
      (logado && !pref.pessoal && AX.APP.papel === 'admin' ? '<a class="btns" href="#configuracoes/tv" title="Configurar as TVs (time, formato, projetos)">' + H.ico('wrench') + ' Configurar</a>' : '') +
      (ctx.embutido ? '<a class="btns" href="#tv" title="O mesmo painel em tela cheia, para apresentar">' + H.ico('present') + ' Modo TV</a>'
        : logado ? '<a class="btns" href="#sprints/atual" title="Sair da TV">' + H.ico('x') + '</a>' : '') +
      (pref.pessoal && est.menuProj ? menuProjetos(x, sel) : '') + '</div></div>';
    // Linhas de Gantt que cabem: o bloco do Gantt tem ~42% da altura e cada linha ~24 px.
    var linhas = Math.max(8, Math.floor((window.innerHeight || 1080) * 0.46 / 26));
    return '<div class="tv' + (ctx.embutido ? ' tv-emb' : '') + '">' + hd + cartoes(x) + blocoBurn(x) + blocoProjetos(x) + blocoTime(x) +
      blocoGantt(x, sel, pref.formato, { hoje: o.hoje, efetiva: efetiva, etapa: H.colunaDe, linhas: linhas }) + '</div>';
  }

  /* CABE NA TELA? A conta de linhas e uma estimativa; depois de desenhar, a
     tela se mede: se um painel do Gantt transborda, tira uma linha por projeto
     e redesenha, ate caber (no minimo uma). Vale para qualquer TV. */
  function transborda(el) {
    return [].some.call(el.querySelectorAll('.gtc'), function (c) { return c.scrollHeight > c.clientHeight + 2; });
  }
  function tabelaTransborda(el) {
    var t = el.querySelector('.tv-pj');
    return !!t && t.scrollHeight > t.clientHeight + 2;
  }
  function cabe(el, ctx) {
    for (var i = 0; i < 8 && transborda(el) && est.usado > 1; i++) {
      est.corte = est.usado - 1;
      el.innerHTML = montar(ctx);
    }
    for (var k = 0; k < 6 && tabelaTransborda(el) && (est.tbLim || 8) > 3; k++) {
      est.tbLim = (est.tbLim || 8) - 1;
      el.innerHTML = montar(ctx);
    }
  }
  /* A CADA 5 MINUTOS A TV SE REDESENHA, mesmo sem dado novo: a releitura de
     30 s do app so redesenha quando alguem grava, e o que depende do relogio
     (a linha de hoje, a meta e o ritmo do dia, a sprint que vira na segunda)
     ficaria parado numa TV ligada o dia inteiro. */
  var REDESENHO_MS = 5 * 60 * 1000;
  var _relogio = 0;
  function ligaRelogio() {
    clearInterval(_relogio);
    _relogio = setInterval(function () {
      if (!naTela()) { clearInterval(_relogio); _relogio = 0; return; }
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (document.querySelector('.tv-mp')) return;   // menu de projetos aberto: nao fecha na mao de quem escolhe
      AX.desenhar(true);
    }, REDESENHO_MS);
  }
  var _redim = 0, _forcarVisto = {};
  function ligar(el, ctx) {
    if (!_relogio) ligaRelogio();
    var redesenha = function () { el.innerHTML = montar(ctx); cabe(el, ctx); };
    cabe(el, ctx);
    if (!raiz.__tvRedim) {
      raiz.__tvRedim = true;
      raiz.addEventListener('resize', function () {
        clearTimeout(_redim);
        _redim = setTimeout(function () { est.corte = 0; est.tbLim = 0; if (naTela()) AX.desenhar(true); }, 300);
      });
    }
    /* FORCAR ATUALIZACAO (Configuracoes › TV da sprint): a TV guarda a marca
       `forcar_em` que viu ao abrir; marca nova = recarrega a pagina inteira. */
    var pf = preferencias(ctx);
    if (!pf.pessoal) {
      if (!(pf.id in _forcarVisto)) _forcarVisto[pf.id] = txt(pf.forcar_em);
      else if (deveRecarregar(_forcarVisto[pf.id], pf)) { try { location.reload(); } catch (_) {} return; }
    }
    // Painel pessoal: as escolhas da barra vao para o navegador de quem usa.
    var muda = function (k, v) { var p = lerPessoal(); p[k] = v; gravaPessoal(p); est.corte = 0; redesenha(); };
    el.onchange = function (e) {
      var t = e.target;
      if (!preferencias(ctx).pessoal) return;
      if (t.getAttribute('data-tv') === 'trilha') { muda('trilha', t.value); return; }
      if (t.getAttribute('data-tv') === 'formato') { muda('formato', t.value); return; }
      var pid = t.getAttribute('data-tv-proj');
      if (pid != null) {
        var pr = preferencias(ctx);
        var x = dadosDaTv(ctx.D, H.sprintAtual(), { SP: SP(), CAP: raiz.CAPACIDADE, etapa: H.colunaDe, efetiva: efetiva, hoje: H.hoje(), trilha: pr.trilha });
        var atuais = escolhidos(x.projetos, pr.projetos).map(function (g) { return g.id; });
        if (t.checked) { if (atuais.indexOf(pid) < 0 && atuais.length < MAX_PROJETOS) atuais.push(pid); }
        else atuais = atuais.filter(function (k) { return k !== pid; });
        muda('projetos', atuais);
      }
    };
    el.onclick = function (e) {
      var b = e.target.closest('[data-tv]');
      if (!b || b.tagName === 'SELECT') return;
      var a = b.getAttribute('data-tv');
      if (a === 'mp') { est.menuProj = !est.menuProj; redesenha(); }
      else if (a === 'mp-fechar') { est.menuProj = false; redesenha(); }
      else if (a === 'mp-auto') { muda('projetos', []); }
      else if (a === 'atualizar') {
        if (b.disabled) return;
        b.disabled = true; b.innerHTML = H.ico('refresh') + ' Atualizando…';
        Promise.resolve(H.recarregar ? H.recarregar() : null)
          .then(function () { if (H.toast) H.toast('Dados atualizados.'); })
          .catch(function (er) { if (H.toast) H.toast('Não foi possível atualizar: ' + ((er && er.message) || er), 'erro'); })
          .then(function () { if (b.isConnected) { b.disabled = false; b.innerHTML = H.ico('refresh') + ' Atualizar'; } });
      }
      else if (a === 'cheia') {
        var d = document.documentElement;
        if (document.fullscreenElement) document.exitFullscreen && document.exitFullscreen();
        else if (d.requestFullscreen) d.requestFullscreen().catch(function () {});
      }
    };
  }

  /* A ABA SPRINT DOS PAINEIS (Analises › Paineis): o mesmo painel, no modo
     pessoal, dentro do sistema normal (com o menu). */
  raiz.AXIS_TV_PAINEL = {
    render: function (ctx) { return montar(Object.assign({}, ctx, { param: '', embutido: true })); },
    depois: function (el, ctx) { ligar(el, Object.assign({}, ctx, { param: '', embutido: true })); }
  };

  AX.tela({
    id: 'tv',
    rotulo: 'TV da sprint',
    papeis: ['admin', 'analista', 'dev', 'consulta'],
    param: true,
    cheia: true,
    visao: true,
    titulo: function () { return 'TV da sprint'; },
    render: function (el, ctx) { return montar(ctx); },
    depois: function (el, ctx) { ligar(el, ctx); }
  });
})(typeof window !== 'undefined' ? window : globalThis);
