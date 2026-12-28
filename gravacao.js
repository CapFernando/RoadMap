/* ─────────────────────────────────────────────────────────────────────────
   GRAVACAO — como o app AXIS (axis.html) grava na base.

   O MODELO E O DO PAINEL DO DEV, e nao o do admin. O admin acumula edicoes,
   guarda um retrato da base e, ao publicar, calcula o que cada aba mudou
   (`camposAlterados` + `mesclaMelhorias`). No app novo cada acao e imediata —
   mover, validar, editar um campo — e ja nasce como PATCH: { id: { campo:
   valor } }. Gravar e entao:

     1. ler a base FRESCA do servidor (nunca a da tela, que pode estar velha);
     2. aplicar SO os campos do patch por cima dela (o resto e do servidor);
     3. conferir o pre-voo (PREVOO.primeiro) com o par antes/depois;
     4. enviar com `base` = atualizado_em lido, para o servidor recusar corrida;
     5. numa corrida (409 conflito), refazer UMA vez a partir de nova leitura.

   E exatamente o `saveToGitHub(patch)` do dev.html, com a acao escolhida pelo
   perfil: admin grava por `publish`, dev por `dev-publish`. O servidor continua
   sendo quem decide; a tela so evita descobrir a regra pela mensagem de erro.

   `undefined` no patch APAGA o campo (mesma convencao do `camposAlterados` do
   admin, onde a chave sai do objeto).

   Publica em `window.GRAVACAO` e em `module.exports`: a suite executa `aplicar`.
   ───────────────────────────────────────────────────────────────────────── */
(function (raiz) {
  'use strict';

  /* DUAS PESSOAS NA MESMA LISTA DO TOPO (27/12/2026): ausencias, feriados, sprints,
     projetos... vao inteiras, e a segunda gravacao apagava o que a primeira tinha
     incluido. Com `raizAntes` (a lista de que a tela partiu), entra so o que ESTA
     pessoa mudou por cima da lista de agora. No mesmo campo do mesmo item, a ultima
     vale; sem `raizAntes`, a lista substitui. O Worker tem a copia desta funcao. */
  function mesclaTopo(antes, nosso, agora) {
    var t = function (x) { return JSON.stringify(x === undefined ? null : x); };
    var objeto = function (x) { return !!x && typeof x === 'object' && !Array.isArray(x); };
    if (antes === undefined || agora === undefined || t(antes) === t(agora) || t(antes) === t(nosso)) return nosso;
    var campos = function (a, n, g) {
      var s = Object.assign({}, g);
      Object.keys(n).forEach(function (k) { if (t(n[k]) !== t(a[k])) s[k] = n[k]; });
      Object.keys(a).forEach(function (k) { if (!(k in n)) delete s[k]; });
      return s;
    };
    if (objeto(antes) && objeto(nosso) && objeto(agora)) return campos(antes, nosso, agora);
    if (!Array.isArray(antes) || !Array.isArray(nosso) || !Array.isArray(agora)) return nosso;
    var chave = function (x) { return objeto(x) ? String(x.id || x.rotulo || x.data || t(x)) : String(x); };
    var mapa = function (l) { var m = new Map(); l.forEach(function (x) { m.set(chave(x), x); }); return m.size === l.length ? m : null; };
    var A = mapa(antes), N = mapa(nosso), G = mapa(agora);
    if (!A || !N || !G) return nosso;
    var saida = [];
    G.forEach(function (g, k) {
      if (!N.has(k)) { if (!A.has(k)) saida.push(g); return; }   // incluido por outro fica; tirado por esta pessoa sai
      var n = N.get(k), a = A.get(k);
      if (a !== undefined && t(a) === t(n)) saida.push(g);
      else saida.push(objeto(a) && objeto(n) && objeto(g) ? campos(a, n, g) : n);
    });
    N.forEach(function (n, k) { if (!G.has(k) && (!A.has(k) || t(A.get(k)) !== t(n))) saida.push(n); });
    return saida;
  }
  /** Os cards do lote que foram NEGADOS enquanto a tela mostrava outra etapa
   *  (`visto`: { id: etapa que a pessoa via }). A negativa do PM/PO fica. */
  function negadas(base, it) {
    var visto = (it || {}).visto || {}, patch = (it || {}).patch || {};
    return ((base || {}).melhorias || []).filter(function (m) {
      var p = m && patch[m.id], v = m && String(visto[m.id] || '');
      return !!p && !!v && v !== 'negada' && m.status_planejamento === 'negada' && !!p.status_planejamento && p.status_planejamento !== 'negada';
    }).map(function (m) { return m.codigo || m.id; });
  }

  /** Base + patch -> base nova. Puro: nao toca o objeto recebido.
   *  `raizPatch` troca chaves do topo (temas, projetos, ausencias...). */
  function aplicar(base, patch, raizPatch, raizAntes) {
    var out = Object.assign({}, base || {});
    var p = patch || {};
    var vistos = {};
    out.melhorias = ((base || {}).melhorias || []).map(function (m) {
      if (!m || !p[m.id]) return m;
      vistos[m.id] = true;
      var novo = Object.assign({}, m);
      Object.keys(p[m.id]).forEach(function (k) {
        if (p[m.id][k] === undefined) delete novo[k]; else novo[k] = p[m.id][k];
      });
      return novo;
    });
    // Demanda nova: so entra se vier completa o bastante para existir (id e
    // titulo) — a mesma guarda do dev.html, que impede um patch de campo solto
    // de virar demanda fantasma quando a original foi apagada por outra pessoa.
    Object.keys(p).forEach(function (id) {
      if (vistos[id]) return;
      var n = p[id];
      if (n && n.id === id && typeof n.titulo === 'string' && n.titulo.trim()) out.melhorias.push(Object.assign({}, n));
    });
    Object.keys(raizPatch || {}).forEach(function (k) { out[k] = mesclaTopo((raizAntes || {})[k], raizPatch[k], out[k]); });
    return out;
  }

  /** Os ids do patch que nao existem na base e nao sao demanda nova valida —
   *  a demanda foi apagada ou mesclada por outra pessoa enquanto a tela estava
   *  aberta. Quem grava avisa, em vez de "salvar" algo que nao entrou. */
  function orfaos(base, patch) {
    var ids = {};
    ((base || {}).melhorias || []).forEach(function (m) { if (m) ids[m.id] = true; });
    return Object.keys(patch || {}).filter(function (id) {
      var n = patch[id];
      return !ids[id] && !(n && n.id === id && typeof n.titulo === 'string' && n.titulo.trim());
    });
  }

  /* O LOTE (27/12/2026, onda 2 do estudo de desempenho do AXIS): a fila do app
     mandava uma alteracao por vez, e cada uma lia a base inteira (9,4 MB) e
     enviava a base inteira. Tres cliques eram tres leituras e tres envios. Com
     `o.lote` = [{ patch, raiz }], todas entram por cima da MESMA leitura, na
     ordem, e vao num envio so: o resultado e o mesmo de grava-las uma a uma
     sem ninguem no meio. O orfao e conferido contra a base JA com os itens
     anteriores, porque a demanda criada no item 1 existe para o item 2. */
  /** Base + lote -> { base, orfaos }. Puro. */
  function aplicarLote(base, lote) {
    var atual = base, perdidos = [], neg = [];
    (lote || []).forEach(function (it) {
      orfaos(atual, it.patch).forEach(function (id) { if (perdidos.indexOf(id) < 0) perdidos.push(id); });
      neg = neg.concat(negadas(atual, it));
      atual = aplicar(atual, it.patch, it.raiz, it.raizAntes);
    });
    return { base: atual, orfaos: perdidos, negadas: neg };
  }

  /* ═══ SO A ALTERACAO NO FIO (27/12/2026) ═══════════════════════════════════
     Ler a base e manda-la de volta eram 10 MB em cada sentido (15 s ou mais numa
     conexao comum). Com `o.tela()` — a base do servidor que a tela ja tem, SEM
     as alteracoes pendentes —, vai so o lote, e o servidor faz a mesma soma
     sobre a base fresca DELE (acoes `publish-lote`/`dev-publish-lote`).

     O CAMINHO DE SEMPRE E A RESERVA. `null` aqui = "grave como antes":
       - a tela nao tem a base, ou o lote nao cabe nela (a leitura fresca decide);
       - o pre-voo acusou algo na base da tela, que pode estar velha: quem
         confirma e o pre-voo sobre a base fresca;
       - o Worker ainda nao conhece a acao (`acao_invalida`).
     Falha do servidor (5xx) volta como hoje, para a fila repetir, e as proximas
     tentativas usam o caminho de sempre por um tempo. */
  var LOTE_PAUSA_MS = 5 * 60 * 1000;
  var _semLoteAte = 0;
  function agoraMs() { return Date.now(); }
  /** Lote da tela -> lote do fio: o `undefined`, que apaga o campo, vira `apaga`. */
  function loteNoFio(lote) {
    return (lote || []).map(function (it) {
      var patch = {}, apaga = {};
      Object.keys(it.patch || {}).forEach(function (id) {
        var p = it.patch[id], fora = [];
        patch[id] = p;
        Object.keys(p || {}).forEach(function (k) { if (p[k] === undefined) fora.push(k); });
        if (fora.length) apaga[id] = fora;
      });
      var saida = { patch: patch };
      if (Object.keys(apaga).length) saida.apaga = apaga;
      if (it.raiz) saida.raiz = it.raiz;
      if (it.raiz && it.raizAntes) saida.raizAntes = it.raizAntes;
      if (it.visto && Object.keys(it.visto).length) saida.visto = it.visto;
      return saida;
    });
  }
  function semTrilhaNaTela(base) {
    return Object.assign({}, base, { melhorias: base.melhorias.map(function (m) {
      if (!m || !('historico' in m)) return m;
      var n = Object.assign({}, m); delete n.historico; return n;
    }) });
  }
  function resultado(resp, depois) {
    // Codigo AX- que o servidor deu a demanda nova volta para a base local.
    Object.keys(resp.codigos || {}).forEach(function (id) {
      var m = depois.melhorias.find(function (x) { return x.id === id; });
      if (m && !m.codigo) m.codigo = resp.codigos[id];
    });
    Object.keys(resp.codigos_projeto || {}).forEach(function (id) {
      var p = (depois.projetos || []).find(function (x) { return x.id === id; });
      if (p && !p.codigo) p.codigo = resp.codigos_projeto[id];
    });
    return { ok: true, resp: resp, base: depois };
  }
  function recusado(r) {
    var c = r.corpo || {};
    return { ok: false, status: r.status, erro: c.detail || c.error || ('HTTP ' + r.status),
             codigo: c.error || '', itens: Array.isArray(c.itens) ? c.itens : [] };
  }
  async function gravarLote(o, lote) {
    if (typeof o.tela !== 'function' || agoraMs() < _semLoteAte) return null;
    var base = o.tela();
    if (!base || !Array.isArray(base.melhorias) || !base.melhorias.length) return null;
    if (lote.some(function (it) { return it.raiz && 'melhorias' in it.raiz; })) return null;
    var feito = aplicarLote(semTrilhaNaTela(base), lote);
    if (feito.orfaos.length) return null;
    var PV = raiz.PREVOO;
    if (PV && PV.primeiro && !o.semPrevoo && PV.primeiro(feito.base, { melhorias: base.melhorias }, {})) return null;
    var corpo = Object.assign({ action: o.papel === 'admin' ? 'publish-lote' : 'dev-publish-lote',
                                lote: loteNoFio(lote), sem_trilha: true }, o.credenciais || {});
    var replacer = raiz.PUBLICACAO ? raiz.PUBLICACAO.semTrilha : undefined;
    var r;
    for (var vez = 1; vez <= 2; vez++) {
      r = await o.enviar(corpo, replacer);
      if (!(r.status === 409 && r.corpo && r.corpo.error === 'conflito')) break;
    }
    var cod = (r.corpo || {}).error || '';
    if (r.status === 400 && cod === 'acao_invalida') { _semLoteAte = agoraMs() + LOTE_PAUSA_MS; return null; }
    if (r.status === 409 && cod === 'demanda_sumiu') return { ok: false, erro: r.corpo.detail, ids: r.corpo.ids || [] };
    if (r.status < 200 || r.status >= 300) {
      if (r.status >= 500) _semLoteAte = agoraMs() + LOTE_PAUSA_MS;
      return recusado(r);
    }
    return resultado(r.corpo || {}, feito.base);
  }

  /** Grava. `o`: { ler(): Promise<base>, enviar(corpo, replacer): Promise<{status, corpo}>,
   *  papel, patch, raiz, lote, credenciais, tela()? }. Devolve { ok, resp, base, falta, erro, status, itens }. */
  async function gravar(o, _tentativa) {
    var tentativa = _tentativa || 1;
    var lote = Array.isArray(o.lote) && o.lote.length ? o.lote : [{ patch: o.patch, raiz: o.raiz, raizAntes: o.raizAntes, visto: o.visto }];
    if (tentativa === 1) {
      var direto = await gravarLote(o, lote);
      if (direto) return direto;
    }
    var base = await o.ler();
    if (!base || !Array.isArray(base.melhorias) || !base.melhorias.length) {
      return { ok: false, erro: 'Gravação abortada por segurança: a leitura do servidor veio vazia.' };
    }
    var feito = aplicarLote(base, lote);
    var perdidos = feito.orfaos;
    if (perdidos.length) {
      return { ok: false, erro: 'A demanda foi apagada ou mesclada por outra pessoa enquanto a tela estava aberta.', ids: perdidos };
    }
    if (feito.negadas.length) {
      return { ok: false, status: 409, codigo: 'negada', itens: [],
               erro: feito.negadas.join(', ') + ' foi negada pelo PM/PO enquanto a tela estava aberta. A negativa foi mantida; recarregue a tela.' };
    }
    var antes = { melhorias: base.melhorias.slice() };
    var depois = feito.base;
    var PV = raiz.PREVOO;
    if (PV && PV.primeiro && !o.semPrevoo) {
      var falta = PV.primeiro(depois, antes, {});
      if (falta) return { ok: false, falta: falta, erro: falta.motivo };
    }
    var corpo = Object.assign({
      action: o.papel === 'admin' ? 'publish' : 'dev-publish',
      data: depois, base: base.atualizado_em || null, sem_trilha: true
    }, o.credenciais || {});
    var replacer = raiz.PUBLICACAO ? raiz.PUBLICACAO.semTrilha : undefined;
    var r = await o.enviar(corpo, replacer);
    if (r.status === 409 && r.corpo && r.corpo.error === 'conflito' && tentativa === 1) {
      return gravar(o, 2);
    }
    if (r.status < 200 || r.status >= 300) {
      return recusado(r);
    }
    return resultado(r.corpo || {}, depois);
  }

  var api = { mesclaTopo: mesclaTopo, aplicar: aplicar, aplicarLote: aplicarLote, orfaos: orfaos, loteNoFio: loteNoFio, gravar: gravar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.GRAVACAO = api;
}(typeof window !== 'undefined' ? window : this));
