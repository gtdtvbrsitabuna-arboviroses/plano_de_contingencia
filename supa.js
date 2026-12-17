/* =====================================================================
   Camada Supabase do Plano Municipal de Contingência das Arboviroses.
   Carregada só na versão real (index.html do GitHub Pages), depois do app.
   Substitui o armazenamento no navegador por tabelas no Supabase, com
   login por e-mail e senha e regras de acesso por município.
   ===================================================================== */
(function () {
  const C = window.SUPA;
  const sb = window.supabase.createClient(C.url, C.chave, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  window.sb = sb;

  // Retrato do que está no banco, para enviar só o que mudou
  const SNAP = { p: {}, t: {}, c: {}, d: {} };
  let PERFIL = null, timer = null, salvando = false, pendente = false, RECUPERANDO = false;

  // ---------- indicador de gravação ----------
  function marca(txt, erro) {
    let el = document.getElementById("marca_sync");
    if (!el) {
      el = document.createElement("div"); el.id = "marca_sync";
      el.style.cssText = "position:fixed;right:14px;bottom:12px;font-size:12px;padding:4px 10px;border-radius:12px;z-index:50;box-shadow:0 1px 4px rgba(0,0,0,.15)";
      document.body.appendChild(el);
    }
    el.textContent = txt;
    el.style.background = erro ? "#fde2e1" : "#eef3f8";
    el.style.color = erro ? "#8a1c1c" : "#1e3a5f";
  }

  // ---------- conversões entre o app e as tabelas ----------
  const semComent = p => { const o = Object.assign({}, p); delete o.coment; return o; };
  const fmt = iso => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const ajusteParaApp = r => ({ id: r.id, s: r.secao, k: r.ponto_chave, pl: r.ponto_nome, txt: r.texto, t: fmt(r.criado_em), ok: r.resolvido, feito: r.feito, resp: r.resposta });
  const ajusteChave = c => JSON.stringify([c.s, c.k || "", c.pl || "", c.txt, !!c.ok, !!c.feito, c.resp || ""]);

  function montarPlano(row, ajustes) {
    const p = Object.assign(novoPlano(row.municipio), row.dados || {});
    p.mun = row.municipio; p.status = row.status; p.versao = row.versao;
    p.coment = ajustes.filter(a => a.municipio === row.municipio).map(ajusteParaApp);
    return p;
  }
  function guardarRetrato(p, t) {
    SNAP.p[p.mun] = JSON.stringify(semComent(p));
    SNAP.t[p.mun] = t;
    SNAP.c[p.mun] = {}; p.coment.forEach(c => { SNAP.c[p.mun][c.id] = ajusteChave(c); });
  }

  // ---------- carga ----------
  async function carregarTudo() {
    marca("Carregando…");
    const [pl, aj, dc] = await Promise.all([
      sb.from("planos").select("*"),
      sb.from("ajustes").select("*").order("criado_em"),
      sb.from("documentos").select("*").order("ordem")
    ]);
    const erro = pl.error || aj.error || dc.error;
    if (erro) throw erro;
    DB = { planos: {}, senhas: {}, docs: [], docsSemente: [] };
    pl.data.forEach(r => { const p = montarPlano(r, aj.data); DB.planos[r.municipio] = p; guardarRetrato(p, r.atualizado_em); });
    if (PERFIL.papel === "admin") MUNS.forEach(m => { if (!DB.planos[m]) DB.planos[m] = novoPlano(m); });
    DB.docs = dc.data.map(r => r.dados);
    if (!DB.docs.length && PERFIL.papel === "admin") {
      // primeira entrada da administradora: carrega a biblioteca inicial
      DB.docs = JSON.parse(JSON.stringify(DOCS_INICIAIS));
      const r = await sb.from("documentos").insert(DB.docs.map((d, i) => ({ id: d.id, ordem: i, dados: d })));
      if (r.error) throw r.error;
    }
    SNAP.d = {}; DB.docs.forEach((d, i) => { SNAP.d[d.id] = JSON.stringify([i, d]); });
    await carregarPublicos();
    marca("Dados atualizados");
  }


  // ---------- dados públicos pré-preenchidos (IBGE, InfoDengue) ----------
  async function carregarPublicos() {
    window.PUB = {};
    const r = await sb.from("dados_publicos").select("*");
    if (r.error) { console.warn("dados_publicos:", r.error.message); return; }
    r.data.forEach(x => {
      const m = (window.PUB[x.municipio] = window.PUB[x.municipio] || {});
      if (x.chave.startsWith("epi_")) {
        (m.epiAnos = m.epiAnos || {})[x.chave.slice(4)] = x.valor;
        m.epi = { f: x.fonte, r: x.referencia, em: x.extraido_em };
      } else m[x.chave] = { v: x.valor.v, f: x.fonte, r: x.referencia };
    });
    let mudou = false;
    Object.keys(DB.planos).forEach(mn => { if (aplicarPublicos(DB.planos[mn])) mudou = true; });
    if (mudou) window.salvar();
  }
  // preenche só campos vazios, uma única vez por campo, e só quando o próprio município pode editar o plano
  function aplicarPublicos(p) {
    const pub = window.PUB && window.PUB[p.mun];
    if (!pub || PERFIL.papel === "admin" || !["elaboracao", "devolvido"].includes(p.status)) return false;
    const ap = (p.pubAplic = p.pubAplic || {}); let mudou = false;
    Object.keys(pub).forEach(k => {
      if (k === "epi" || k === "epiAnos") return;
      if (!ap[k] && vazio(p.d[k])) { p.d[k] = String(pub[k].v); mudou = true; }
      if (!ap[k]) { ap[k] = 1; mudou = true; }
    });
    if (pub.epiAnos) {
      Object.keys(pub.epiAnos).forEach(a => {
        ["den", "chi"].forEach(c => {
          const val = pub.epiAnos[a][c], ch = "epi_" + a + "." + c;
          if (val === undefined || val === null || ap[ch]) return;
          p.epi[a] = p.epi[a] || {};
          if (vazio(p.epi[a][c])) p.epi[a][c] = String(val);
          ap[ch] = 1; mudou = true;
        });
      });
      if (vazio(p.d.data_ref) && pub.epi && pub.epi.em) { p.d.data_ref = String(pub.epi.em).slice(0, 10); mudou = true; }
    }
    return mudou;
  }

  async function recarregarPlano(m) {
    const [pl, aj] = await Promise.all([
      sb.from("planos").select("*").eq("municipio", m),
      sb.from("ajustes").select("*").eq("municipio", m).order("criado_em")
    ]);
    if (pl.error || aj.error) throw (pl.error || aj.error);
    if (!pl.data.length) return;
    const p = montarPlano(pl.data[0], aj.data);
    DB.planos[m] = p; guardarRetrato(p, pl.data[0].atualizado_em);
    if (aplicarPublicos(p)) window.salvar();
  }

  // ---------- gravação ----------
  async function sincronizar() {
    if (salvando) { pendente = true; return; }
    salvando = true; marca("Salvando…");
    try {
      for (const m of Object.keys(DB.planos)) {
        const p = DB.planos[m]; if (!SNAP.c[m]) continue;
        // 1) ajustes novos ou alterados (antes do plano, para a devolução já levar os ajustes)
        for (const c of p.coment) {
          const k = ajusteChave(c);
          if (!(c.id in SNAP.c[m])) {
            const r = await sb.from("ajustes").insert({ id: c.id, municipio: m, secao: c.s, ponto_chave: c.k || "", ponto_nome: c.pl || "", texto: c.txt, resolvido: !!c.ok, feito: !!c.feito, resposta: c.resp || "" });
            if (r.error) throw r.error;
          } else if (SNAP.c[m][c.id] !== k) {
            const campos = PERFIL.papel === "admin"
              ? { secao: c.s, ponto_chave: c.k || "", ponto_nome: c.pl || "", texto: c.txt, resolvido: !!c.ok, feito: !!c.feito, resposta: c.resp || "" }
              : { feito: !!c.feito, resposta: c.resp || "" };
            const r = await sb.from("ajustes").update(campos).eq("id", c.id);
            if (r.error) throw r.error;
          }
          SNAP.c[m][c.id] = k;
        }
        // 2) o plano, com proteção contra gravar por cima de alteração feita em outro acesso
        const j = JSON.stringify(semComent(p));
        if (j !== SNAP.p[m]) {
          const r = await sb.from("planos").update({ dados: JSON.parse(j), status: p.status, versao: p.versao })
            .eq("municipio", m).eq("atualizado_em", SNAP.t[m]).select("atualizado_em");
          if (r.error) throw r.error;
          if (!r.data.length) {
            await recarregarPlano(m);
            render();
            aviso("Este plano foi alterado em outro acesso enquanto você trabalhava. A versão mais recente foi carregada; refaça a última alteração, se necessário.");
            continue;
          }
          SNAP.p[m] = j; SNAP.t[m] = r.data[0].atualizado_em;
        }
      }
      // 3) biblioteca de documentos (só a administradora altera)
      if (PERFIL.papel === "admin") {
        const ids = new Set();
        for (const [i, d] of DB.docs.entries()) {
          ids.add(d.id); const k = JSON.stringify([i, d]);
          if (SNAP.d[d.id] !== k) {
            const r = await sb.from("documentos").upsert({ id: d.id, ordem: i, dados: d, atualizado_em: new Date().toISOString() });
            if (r.error) throw r.error; SNAP.d[d.id] = k;
          }
        }
        for (const id of Object.keys(SNAP.d)) if (!ids.has(id)) {
          const r = await sb.from("documentos").delete().eq("id", id);
          if (r.error) throw r.error; delete SNAP.d[id];
        }
      }
      marca("Salvo às " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
    } catch (e) {
      marca("Erro ao salvar", true);
      aviso("Não foi possível salvar: " + (e.message || e) + ". Os dados foram recarregados do servidor.");
      try { await carregarTudo(); render(); } catch (e2) { }
    } finally {
      salvando = false;
      if (pendente) { pendente = false; sincronizar(); }
    }
  }

  // ---------- substituições das funções do app ----------
  window.salvar = function () { marca("Alterações a salvar…"); clearTimeout(timer); timer = setTimeout(sincronizar, 700); };
  window.carregar = function () { };

  window.telaLogin = function () {
    app.innerHTML = `<div class="login"><h2>Entrar</h2><p class="lead" style="text-align:center">Plano Municipal de Contingência das Arboviroses<br>NRS Sul · Região de Saúde de Itabuna</p>
    <div class="campo"><label>E-mail</label><input type="email" id="lg_e_mail" autocomplete="username"></div>
    <div class="campo"><label>Senha</label><input type="password" id="lg_s" autocomplete="current-password" onkeydown="if(event.key==='Enter')entrar()"></div>
    <button class="btn" style="width:100%" onclick="entrar()">Entrar</button><p id="lg_e" style="color:var(--erro);font-size:14px"></p>
    <p style="text-align:center;font-size:14px"><a href="#" onclick="esqueci();return false">Esqueci minha senha</a></p>
    <div class="demo">O acesso de cada município é criado pelo NRS Sul. Em caso de dúvida, procure a equipe de arboviroses do NRS Sul.</div></div>`;
  };

  window.entrar = async function () {
    const email = document.getElementById("lg_e_mail").value.trim(), senha = document.getElementById("lg_s").value;
    const er = document.getElementById("lg_e");
    if (!email || !senha) { er.textContent = "Informe o e-mail e a senha."; return; }
    er.textContent = "Entrando…";
    const r = await sb.auth.signInWithPassword({ email, password: senha });
    if (r.error) { er.textContent = r.error.message === "Invalid login credentials" ? "E-mail ou senha incorretos." : r.error.message; return; }
    await abrirSessao();
  };

  window.esqueci = async function () {
    const email = (document.getElementById("lg_e_mail").value || "").trim()
      || await pergunta("Informe o e-mail do seu acesso para receber o link de redefinição da senha.", true);
    if (!email) return;
    const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    aviso(r.error ? "Não foi possível enviar: " + r.error.message : "Se esse e-mail tiver acesso, chegará uma mensagem com o link para criar nova senha. Confira também a caixa de spam.");
  };

  window.trocarSenha = async function (msg) {
    const s1 = await pergunta(msg || "Digite a nova senha (mínimo de 8 caracteres).", true);
    if (s1 === null) return;
    if (s1.length < 8) { aviso("A senha precisa ter pelo menos 8 caracteres."); return; }
    const r = await sb.auth.updateUser({ password: s1 });
    aviso(r.error ? "Não foi possível trocar a senha: " + r.error.message : "Senha alterada.");
  };

  window.sair = async function () {
    clearTimeout(timer); if (salvando || pendente) await sincronizar();
    await sb.auth.signOut(); PERFIL = null; DB = null; S = { user: null, mun: null, sec: "inicio" }; render();
  };

  window.abrirMun = async function (m) {
    try { await recarregarPlano(m); } catch (e) { aviso("Não foi possível atualizar o plano: " + e.message); }
    S.mun = m; S.sec = "inicio"; render();
  };

  window.telaAcessos = function () {
    const pf = window.__perfis || [];
    return `<h2>Gestão de acessos</h2><p class="lead">Os acessos são criados no painel do Supabase e ligados ao município por um comando no SQL Editor.</p>
    <div class="cartao"><h3>Acessos cadastrados</h3>${pf.length ? `<table><tr><th>E-mail</th><th>Perfil</th><th>Município</th></tr>${pf.map(x => `<tr><td>${esc(x.email)}</td><td>${x.papel === "admin" ? "Administradora" : "Município"}</td><td>${esc(x.municipio || "")}</td></tr>`).join("")}</table>` : "<p>Carregando…</p>"}</div>
    <div class="cartao"><h3>Novo acesso</h3><ol><li>No Supabase, abra Authentication › Users › Add user › Create new user, informe o e-mail e uma senha provisória e marque "Auto Confirm User".</li><li>Preencha abaixo e copie o comando para o SQL Editor do Supabase.</li><li>Envie ao município o endereço do sistema, o e-mail e a senha provisória, e oriente a troca da senha no primeiro acesso (botão "Trocar senha", no topo).</li></ol>
    <div class="filtros"><div class="campo"><label>E-mail</label><input type="email" id="na_email"></div><div class="campo"><label>Município</label><select id="na_mun">${MUNS.map(m => `<option>${esc(m)}</option>`).join("")}</select></div></div>
    <div class="barra-acoes"><button class="btn" onclick="gerarComando()">Gerar comando</button></div><pre id="na_cmd" style="white-space:pre-wrap;background:#f4f6f8;padding:8px;border-radius:6px;font-size:13px"></pre></div>`;
  };
  window.gerarComando = function () {
    const e = document.getElementById("na_email").value.trim().replace(/'/g, ""), m = document.getElementById("na_mun").value.replace(/'/g, "''");
    document.getElementById("na_cmd").textContent = e ? `select public.vincular_acesso('${e}', 'municipio', '${m}');` : "Informe o e-mail.";
  };

  const renderOriginal = window.render;
  window.render = function () {
    renderOriginal();
    if (S.sec === "acessos" && !window.__perfis) {
      sb.from("perfis").select("email,papel,municipio").order("papel").then(r => { window.__perfis = r.data || []; if (S.sec === "acessos") renderOriginal(); });
    }
  };

  // ---------- sessão ----------
  async function abrirSessao() {
    const { data } = await sb.auth.getSession();
    if (!data.session) { render(); return; }
    const r = await sb.from("perfis").select("*").eq("user_id", data.session.user.id);
    if (r.error || !r.data.length) {
      await sb.auth.signOut();
      render();
      const er = document.getElementById("lg_e");
      if (er) er.textContent = r.error
        ? "Não foi possível ler o perfil de acesso (" + r.error.message + "). Avise o NRS Sul."
        : "Este e-mail ainda não está ligado a um município. Procure o NRS Sul.";
      return;
    }
    PERFIL = r.data[0]; window.__perfis = null;
    try { await carregarTudo(); } catch (e) { render(); aviso("Não foi possível carregar os dados: " + e.message); return; }
    S = PERFIL.papel === "admin" ? { user: "admin", mun: null, sec: "painel" } : { user: "mun", mun: PERFIL.municipio, sec: "inicio" };
    render();
    if (RECUPERANDO) { RECUPERANDO = false; trocarSenha("Crie a sua nova senha (mínimo de 8 caracteres)."); }
  }

  sb.auth.onAuthStateChange(ev => { if (ev === "PASSWORD_RECOVERY") RECUPERANDO = true; });
  window.addEventListener("beforeunload", e => { if (salvando || pendente || timer && document.getElementById("marca_sync")?.textContent === "Alterações a salvar…") { e.preventDefault(); e.returnValue = ""; } });

  const fx = document.getElementById("faixa");
  if (fx) fx.textContent = "Região de Saúde de Itabuna · NRS Sul · não registre dados de pacientes no plano";
  S = { user: null, mun: null, sec: "inicio" };
  abrirSessao();
})();
