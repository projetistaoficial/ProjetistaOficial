// Aviso e preferências de cookies da landing (página inicial e /conta/). Nada opcional é gravado antes da escolha da pessoa.
// Uso: ConsentimentoCookies.aoPermitir('estatisticas', () => { ... }) roda agora, se já aceito, ou quando for aceito.
// Google Analytics e Pixel, se um dia entrarem, devem ser carregados SÓ por aqui ('estatisticas' e 'marketing').
(() => {
    const CHAVE = 'projetista_cookies', VERSAO = 1, VALIDADE = 180 * 24 * 60 * 60 * 1000;   // pergunta de novo após 6 meses
    const POLITICA = new URL('cookies/', document.currentScript.src).href;
    const CATEGORIAS = {
        estatisticas: { nome: 'Estatísticas', texto: 'Contam quantas visitas o site recebe, sem identificar você.', itens: 'ultima_visita_projetista: evita contar a mesma visita duas vezes em 24 horas.', limpar: () => localStorage.removeItem('ultima_visita_projetista') },
        marketing: { nome: 'Marketing', texto: 'Mostram por qual anúncio ou campanha você chegou.', itens: 'projetista_origem: apagado ao fechar a aba. Só vai para o seu cadastro se você criar uma conta.', limpar: () => sessionStorage.removeItem('projetista_origem') }
    };
    const esperando = { estatisticas: [], marketing: [] };

    function ler() {
        try {
            const c = JSON.parse(localStorage.getItem(CHAVE));
            return c && c.versao === VERSAO && Date.now() - c.em < VALIDADE ? c : null;
        } catch (e) { return null; }
    }
    let escolha = ler();
    const permite = (cat) => Boolean(escolha && escolha[cat]);

    function salvar(estatisticas, marketing) {
        escolha = { versao: VERSAO, em: Date.now(), estatisticas, marketing };
        try { localStorage.setItem(CHAVE, JSON.stringify(escolha)); } catch (e) { /* sem armazenamento: vale só nesta página */ }
        for (const cat of Object.keys(CATEGORIAS)) {
            if (permite(cat)) esperando[cat].splice(0).forEach((fn) => fn());
            else try { CATEGORIAS[cat].limpar(); } catch (e) { /* nada gravado */ }
        }
        mostrarAviso(false);
        if (painel.open) painel.close();
    }

    const estilo = document.createElement('style');
    estilo.textContent = `
.ck-aviso, .ck-painel { font:500 15px/1.5 system-ui, sans-serif; color:#f1f3f8; background:#131722; border:1px solid #2b3244; border-radius:16px; box-sizing:border-box; text-align:left; }
.ck-aviso { position:fixed; z-index:150; left:16px; bottom:16px; width:min(440px, calc(100vw - 32px)); padding:20px; box-shadow:0 12px 40px #000a; }
.ck-aviso[hidden] { display:none; }
.ck-aviso h2, .ck-painel h2 { font:800 18px/1.3 system-ui, sans-serif; margin:0 0 8px; color:#fff; }
.ck-aviso p, .ck-painel p { margin:0 0 14px; color:#c3cadb; }
.ck-aviso a, .ck-painel a { color:#5cc4f0; text-decoration:underline; }
.ck-botoes { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.ck-botoes button { font:700 15px/1.2 system-ui, sans-serif; min-height:44px; padding:10px; border-radius:10px; border:1px solid #db0e63; background:#db0e63; color:#fff; cursor:pointer; }
.ck-botoes button:hover { background:#b90b53; }
.ck-botoes .ck-largo { grid-column:1 / -1; background:none; border-color:#56607a; }
.ck-botoes .ck-largo:hover { background:#2b3244; }
.ck-aviso :focus-visible, .ck-painel :focus-visible { outline:3px solid #5cc4f0; outline-offset:2px; }
/* O botão de WhatsApp sobe enquanto o aviso está aberto, para não ficar embaixo dele */
.ck-aberto button.fixed[onclick="toggleZapChat()"] { bottom:calc(var(--ck-altura, 0px) + 24px) !important; }
@media (min-width:900px) {
  .ck-aviso { left:0; right:0; bottom:0; width:100%; border-width:1px 0 0; border-radius:0; display:grid; grid-template-columns:minmax(0, 1fr) auto; align-items:center; gap:16px 40px; padding:20px max(32px, calc((100vw - 1280px) / 2)); box-shadow:0 -12px 40px #0008; }
  .ck-aviso p { margin:0; }
  .ck-aviso .ck-botoes { grid-template-columns:repeat(3, 165px); }
  .ck-aviso .ck-largo { grid-column:auto; order:-1; }
}
.ck-painel { width:min(520px, calc(100vw - 24px)); max-height:calc(100dvh - 24px); overflow:auto; padding:24px; margin:auto; }
.ck-painel::backdrop { background:#000b; }
.ck-item { display:flex; gap:12px; padding:14px 0; border-top:1px solid #2b3244; }
.ck-item input { width:20px; height:20px; flex:none; margin:2px 0 0; accent-color:#db0e63; }
.ck-item strong, .ck-item small { display:block; }
.ck-item small { color:#aab2c5; font-size:13px; margin-top:4px; overflow-wrap:anywhere; }
.ck-painel .ck-botoes { margin-top:12px; }`;
    document.head.append(estilo);

    const aviso = document.createElement('section');
    aviso.className = 'ck-aviso';
    aviso.hidden = true;
    aviso.setAttribute('aria-labelledby', 'ck-titulo');
    aviso.innerHTML = `<div><h2 id="ck-titulo">Sua privacidade</h2>
<p>Usamos cookies e recursos parecidos para o site funcionar. Com sua permissão, também para contar visitas e saber por qual campanha você chegou. <a href="${POLITICA}">Política de Cookies</a></p></div>
<div class="ck-botoes"><button type="button" data-ck="recusar">Recusar opcionais</button><button type="button" data-ck="aceitar">Aceitar todos</button><button type="button" class="ck-largo" data-ck="abrir">Escolher</button></div>`;

    const painel = document.createElement('dialog');
    painel.className = 'ck-painel';
    painel.setAttribute('aria-labelledby', 'ck-painel-titulo');
    painel.innerHTML = `<h2 id="ck-painel-titulo">Preferências de cookies</h2>
<p>Você pode mudar esta escolha quando quiser, no rodapé do site. <a href="${POLITICA}">Política de Cookies</a></p>
<label class="ck-item"><input type="checkbox" checked disabled><span><strong>Necessários (sempre ativos)</strong>Guardam esta escolha e mantêm você conectado à sua conta.<small>projetista_cookies: sua escolha, por 6 meses. Sessão do Firebase: até você sair da conta.</small></span></label>
${Object.entries(CATEGORIAS).map(([id, c]) => `<label class="ck-item"><input type="checkbox" name="${id}"><span><strong>${c.nome}</strong>${c.texto}<small>${c.itens}</small></span></label>`).join('')}
<div class="ck-botoes"><button type="button" data-ck="recusar">Recusar opcionais</button><button type="button" data-ck="aceitar">Aceitar todos</button><button type="button" class="ck-largo" data-ck="salvar">Salvar minhas escolhas</button></div>`;

    const campo = (nome) => painel.querySelector(`[name="${nome}"]`);
    function abrir() {
        for (const cat of Object.keys(CATEGORIAS)) campo(cat).checked = permite(cat);
        painel.showModal();
    }
    document.addEventListener('click', (ev) => {
        const acao = ev.target.closest && ev.target.closest('[data-ck]')?.dataset.ck;
        if (acao === 'aceitar') salvar(true, true);
        else if (acao === 'recusar') salvar(false, false);
        else if (acao === 'salvar') salvar(campo('estatisticas').checked, campo('marketing').checked);
        else if (acao === 'abrir') abrir();
    });

    window.ConsentimentoCookies = {
        permite,
        aoPermitir(cat, fn) { if (permite(cat)) fn(); else esperando[cat].push(fn); }
    };
    function mostrarAviso(sim) {
        aviso.hidden = !sim;
        document.documentElement.classList.toggle('ck-aberto', sim);
    }
    new ResizeObserver(() => document.documentElement.style.setProperty('--ck-altura', `${window.innerHeight - aviso.getBoundingClientRect().top}px`)).observe(aviso);
    const montar = () => { document.body.append(aviso, painel); mostrarAviso(!escolha); };
    if (document.body) montar(); else document.addEventListener('DOMContentLoaded', montar);
})();
