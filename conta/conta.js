// Conta do prospect na Landing Page: criar conta, entrar e "Minha conta".
// Grava em `prospects_landing/{uid}` (quem se cadastrou). Só quando a pessoa pede contratação nasce um documento em `leads`.
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import {
    getAuth, connectAuthEmulator, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword,
    sendEmailVerification, sendPasswordResetEmail, signOut, GoogleAuthProvider, signInWithPopup, linkWithCredential
} from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";
import {
    getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";

// No computador local a página SEMPRE usa os emuladores: testar aqui nunca cria conta nem lead em produção.
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const app = initializeApp(LOCAL ? { apiKey: 'demo', authDomain: 'demo-projetista.firebaseapp.com', projectId: 'demo-projetista' } : {
    apiKey: "AIzaSyD_pZ7lWPQA1OniOJrjTinG2HN5UhjMzbI",
    authDomain: "app.projetistaoficial.com",   // a janela do Google mostra o domínio da Projetista (mesmo ajuste do sistema)
    projectId: "vestemanto-app",
    storageBucket: "vestemanto-app.appspot.com",
    messagingSenderId: "340174016008",
    appId: "1:340174016008:web:301a01750404af8b5a8bbd"
});
const auth = getAuth(app);
const db = getFirestore(app);
auth.languageCode = 'pt-BR';
// Contas da landing ficam em um locatário próprio do Identity Platform: o mesmo e-mail pode ser cliente ou dono de loja sem
// que uma conta mexa na outra (uma senha criada aqui, na conta de cliente, bloquearia o login por código nas lojas).
// O ID é o mesmo em firestore.rules e master/firebase-config.js do sistema.
auth.tenantId = 'prospects-s0una';
if (LOCAL) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9391', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8391);
    // Sem os emuladores, a janela do Google abriria em "conexão recusada". Avisa antes e volta ao normal quando eles ligarem.
    const conferir = async () => {
        const ligado = await fetch('http://127.0.0.1:9391/', { mode: 'no-cors' }).then(() => true, () => false);
        const faixa = document.getElementById('teste-desligado');
        faixa.hidden = ligado;
        faixa.textContent = ligado ? '' : 'Ambiente de teste desligado. Abra o arquivo tools\\emulator\\conta-landing.cmd da pasta VesteManto-V1 e aguarde alguns segundos.';
        document.getElementById('google').disabled = !ligado;
        setTimeout(conferir, ligado ? 15000 : 2000);
    };
    conferir();
}

const PAGINA_ENTRAR = LOCAL ? `${location.origin}/conta/#entrar` : 'https://projetistaoficial.com/conta/#entrar';   // para onde o e-mail de senha volta
const SEM_PLANO = 'Nenhum plano selecionado';
const MODULOS = { ecommerce: 'E-commerce', delivery: 'Delivery', ambos: 'E-commerce e Delivery' };
const LOJAS = [
    ['Veste Manto', 'vestemanto', 'ecommerce'], ['Amanda Modas', 'amandamodas', 'ecommerce'], ['Mundo Phone', 'mundophone', 'ecommerce'],
    ['Ritmo Feminino', 'ritmofeminino', 'ecommerce'], ['Vitto Doces', 'vittodoces', 'delivery']
];
const TITULOS = ['Vamos começar', 'Conte sobre seu negócio', 'Só falta isto'];

const $ = (id) => document.getElementById(id);
const criar = $('form-criar'), entrar = $('form-entrar');
const abertaEm = Date.now();
let passo = 1;
let perfil = null;          // documento prospects_landing da pessoa conectada
let credencialGoogle = null; // conta Google à espera de ser ligada a uma conta que já existe com senha
let retomarNoFim = false;   // cadastro já preenchido, interrompido porque o e-mail tinha conta: volta no passo 3
let ocupado = false;        // evita que onAuthStateChanged troque a tela no meio da criação da conta

// ---------- Mensagens ----------
const ERROS = {
    'auth/email-already-in-use': 'Este e-mail já tem conta. Use a aba Entrar ou recupere a senha.',
    'auth/invalid-email': 'Confira o e-mail digitado.',
    'auth/weak-password': 'Escolha uma senha com pelo menos 8 caracteres.',
    'auth/password-does-not-meet-requirements': 'Escolha uma senha mais forte, com letras maiúsculas, minúsculas e números.',
    'auth/popup-blocked': 'O navegador bloqueou a janela do Google. Libere a janela ou use e-mail e senha.',
    'auth/operation-not-supported-in-this-environment': 'Este navegador não abre o login do Google. Abra a página no Chrome ou no Safari.',
    'auth/user-disabled': 'Esta conta está bloqueada. Fale com a Projetista.',
    'auth/too-many-requests': 'Muitas tentativas seguidas. Aguarde alguns minutos.',
    'auth/network-request-failed': 'Sem conexão. Confira sua internet e tente de novo.', unavailable: 'Sem conexão. Confira sua internet e tente de novo.'
};
// A mesma resposta para e-mail inexistente e senha errada: a tela não revela quem tem conta. O painel da loja tem login próprio.
const SENHA_ERRADA = 'E-mail ou senha incorretos. Se você entrou antes com o Google, use o botão do Google. A senha usada em uma loja ou no painel não vale aqui.';
for (const c of ['user-not-found', 'wrong-password', 'invalid-login-credentials', 'invalid-credential']) ERROS['auth/' + c] = SENHA_ERRADA;
const mensagem = (e) => { console.error('[conta]', e?.code || e); return ERROS[e?.code] || 'Não foi possível concluir agora. Tente de novo em instantes.'; };
const erroEm = (form, texto) => { form.querySelector('[data-erro]').textContent = texto || ''; };
function avisoConta(texto, falhou = false) {
    $('erro-conta').textContent = falhou ? texto : '';
    $('aviso-conta').textContent = falhou ? '' : texto;
}
async function comBotao(botao, texto, acao) {
    const original = botao.textContent;
    botao.disabled = true;
    botao.textContent = texto;
    try { return await acao(); } finally { botao.disabled = false; botao.textContent = original; }
}

// ---------- Telas ----------
function mostrarAcesso(tela) {
    $('carregando').hidden = true;
    $('tela-conta').hidden = true;
    $('tela-acesso').hidden = false;
    criar.hidden = tela === 'entrar';
    entrar.hidden = tela !== 'entrar';
    $('abas').hidden = $('ja-tenho-loja').hidden = Boolean(auth.currentUser);
    $('erro-google').textContent = '';
    atualizarBlocoGoogle();
    for (const aba of ['criar', 'entrar']) $('aba-' + aba).setAttribute('aria-pressed', String(aba === tela));
}
function atualizarBlocoGoogle() {   // some quando a pessoa já entrou ou já passou do primeiro passo do cadastro
    $('bloco-google').hidden = Boolean(auth.currentUser) || (!criar.hidden && passo > 1);
}
/** E-mail que já tem conta: leva para o login, com o e-mail preenchido, sem perder o que foi digitado no cadastro. */
function levarParaLogin(email, aviso) {
    history.replaceState(null, '', '#entrar');
    mostrarAcesso('entrar');
    entrar.email.value = email || '';
    erroEm(entrar);
    entrar.querySelector('[data-aviso]').textContent = aviso;
    entrar.senha.focus();
}
function mostrarPasso(n, focar = true) {
    passo = n;
    atualizarBlocoGoogle();
    for (const f of criar.querySelectorAll('fieldset')) f.hidden = Number(f.dataset.passo) !== n;
    const completando = Boolean(auth.currentUser);
    $('campos-credencial').hidden = completando;   // conta já existe: só falta o cadastro
    $('sair-incompleto').hidden = !completando;
    $('dica-completar').hidden = !completando;
    if (completando) $('dica-completar').textContent = `Você entrou com ${auth.currentUser.email}. Confirme seu nome e informe seu WhatsApp para continuar.`;
    $('progresso').textContent = `Passo ${n} de 3`;
    $('titulo-criar').textContent = completando && n === 1 ? 'Complete seu cadastro' : TITULOS[n - 1];
    $('voltar').hidden = n === 1;
    $('avancar').textContent = n < 3 ? 'Continuar' : completando ? 'Concluir cadastro' : 'Criar conta';
    erroEm(criar);
    if (focar) $('titulo-criar').focus();
}
function preencherOpcoes(select, valores, primeira) {
    select.replaceChildren(new Option(primeira[1], primeira[0]), ...valores.map((v) => new Option(v, v)));
}
function mostrarConta() {
    $('carregando').hidden = true;
    $('tela-acesso').hidden = true;
    $('tela-conta').hidden = false;
    $('ola').textContent = `Olá, ${perfil.nome.split(' ')[0]}`;
    $('faixa-email').hidden = auth.currentUser.emailVerified;
    $('email-conta').textContent = auth.currentUser.email;
    $('marketing').checked = perfil.aceiteMarketing;
    for (const c of $('form-espera').espera) c.checked = (perfil.listaEspera || []).includes(c.value);
    const seletor = $('form-contratar').plano;
    if ([...seletor.options].some((o) => o.value === perfil.planoInteresse)) seletor.value = perfil.planoInteresse;
    $('demos').replaceChildren(...LOJAS.filter((l) => perfil.modulo === 'ambos' || l[2] === perfil.modulo).map(([nome, slug]) => {
        const li = document.createElement('li'), a = document.createElement('a');
        a.href = `https://app.projetistaoficial.com/${slug}`; a.target = '_blank'; a.rel = 'noopener'; a.textContent = nome;
        li.append(a);
        return li;
    }));
    const pedido = perfil.ultimoLeadEm?.toDate?.();
    $('situacao-pedido').textContent = pedido
        ? `Recebemos seu pedido em ${pedido.toLocaleDateString('pt-BR')} (${perfil.ultimoLeadPlano === SEM_PLANO ? 'plano a definir' : `plano ${perfil.ultimoLeadPlano}`}). Nossa equipe vai falar com você pelo WhatsApp.`
        : 'Escolha um plano e peça a ativação. Nossa equipe fala com você pelo WhatsApp antes de qualquer cobrança.';
    $('form-contratar').hidden = Boolean(pedido);
    $('ola').focus();
}

// ---------- Dados ----------
const refPerfil = () => doc(db, 'prospects_landing', auth.currentUser.uid);
async function carregarPerfil() {
    const snap = await getDoc(refPerfil());
    perfil = snap.exists() ? snap.data() : null;
    if (perfil && perfil.emailVerificado !== auth.currentUser.emailVerified) await salvarPerfil({}).catch((e) => console.warn('[conta]', e.code));
    return perfil;
}
async function camposDaConta() {
    const { claims } = await auth.currentUser.getIdTokenResult(auth.currentUser.emailVerified);   // as Rules comparam com o token
    return { emailVerificado: claims.email_verified === true, email: claims.email, atualizadoEm: serverTimestamp() };
}
async function salvarPerfil(mudancas) {
    await updateDoc(refPerfil(), { ...mudancas, ...await camposDaConta() });
    perfil = (await getDoc(refPerfil())).data();
}
function lerOrigem() {
    try {
        const o = JSON.parse(sessionStorage.getItem('projetista_origem') || '{}');
        return Object.fromEntries(['fonte', 'midia', 'campanha', 'pagina'].filter((k) => typeof o[k] === 'string' && o[k]).map((k) => [k, o[k].slice(0, 100)]));
    } catch { return {}; }
}
async function carregarPlanos() {
    try {
        const snap = await getDocs(collection(db, 'plans'));
        const planos = snap.docs.filter((d) => !['TOPICS_LIST', 'LIMITS_LIST'].includes(d.id)).map((d) => d.data()).filter((p) => p.nome)
            .sort((a, b) => (parseInt(a.ordem) || 0) - (parseInt(b.ordem) || 0)).map((p) => String(p.nome).slice(0, 80));
        for (const s of [criar.planoInteresse, $('form-contratar').plano]) preencherOpcoes(s, planos, [SEM_PLANO, 'Ainda não sei']);
    } catch (e) {
        console.warn('[conta] planos indisponíveis', e.code);
        preencherOpcoes($('form-contratar').plano, [], [SEM_PLANO, 'Quero ajuda para escolher']);
    }
}

// ---------- Criar conta ----------
function validarPasso() {
    const campos = [...criar.querySelectorAll(`fieldset[data-passo="${passo}"] :is(input, select)`)].filter((c) => !c.closest('[hidden]') && c.name !== 'site');
    campos.forEach((c) => c.removeAttribute('aria-invalid'));
    if (passo === 1) {
        const digitos = criar.whatsapp.value.replace(/\D/g, '').length;
        criar.whatsapp.setCustomValidity(digitos === 10 || digitos === 11 ? '' : 'invalido');
        criar.senha.setCustomValidity(criar.senha.value.length >= 8 ? '' : 'invalido');   // minlength não vale para preenchimento automático
        criar.nome.setCustomValidity(criar.nome.value.trim().length >= 2 ? '' : 'invalido');
    }
    const ruim = campos.find((c) => !c.checkValidity());
    if (!ruim) return true;
    ruim.setAttribute('aria-invalid', 'true');
    ruim.focus();
    erroEm(criar, {
        nome: 'Digite seu nome.', whatsapp: 'Digite o WhatsApp com DDD, por exemplo (11) 90000-0000.', email: 'Confira o e-mail digitado.',
        senha: 'A senha precisa ter pelo menos 8 caracteres.', modulo: 'Escolha E-commerce, Delivery ou os dois.',
        aceitePrivacidade: 'Para criar a conta, é preciso aceitar a Política de Privacidade e os Termos de Uso.'
    }[ruim.name] || 'Confira este campo.');
    return false;
}
async function concluirCadastro() {
    if (criar.site.value || Date.now() - abertaEm < 4000) throw { code: 'robo' };   // campo invisível preenchido ou rápido demais
    ocupado = true;
    try {
        let nova = false;
        if (!auth.currentUser) {
            await createUserWithEmailAndPassword(auth, criar.email.value.trim(), criar.senha.value);
            nova = true;
        }
        criar.senha.value = '';
        const agora = serverTimestamp();
        await setDoc(refPerfil(), {
            nome: criar.nome.value.trim(), whatsapp: criar.whatsapp.value.trim(), modulo: criar.modulo.value,
            nomeLoja: criar.nomeLoja.value.trim(), segmento: criar.segmento.value, faturamento: criar.faturamento.value,
            planoInteresse: criar.planoInteresse.value, listaEspera: [], aceitePrivacidade: true, aceitePrivacidadeEm: agora,
            aceiteMarketing: criar.aceiteMarketing.checked, aceiteMarketingEm: agora, origem: lerOrigem(), criadoEm: agora,
            ...await camposDaConta()
        });
        if (nova) sendEmailVerification(auth.currentUser).catch((e) => console.warn('[conta] confirmação de e-mail', e.code));
        await carregarPerfil();
        mostrarConta();
    } finally { ocupado = false; }
}
criar.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if ($('avancar').disabled || !validarPasso()) return;
    if (passo < 3) return mostrarPasso(passo + 1);
    let falha = '', codigo = '';
    await comBotao($('avancar'), 'Salvando…', concluirCadastro).catch((e) => { falha = mensagem(e); codigo = e?.code; });
    if (!falha) return;
    if (codigo === 'auth/email-already-in-use') {
        retomarNoFim = true;
        return levarParaLogin(criar.email.value.trim(), 'Este e-mail já tem conta. Entre para concluir o cadastro. Se não lembra a senha, crie outra em "Esqueci minha senha".');
    }
    if (auth.currentUser) mostrarAcesso('criar');   // a conta foi criada, mas o cadastro não: dá para tentar de novo
    erroEm(criar, falha);
});
$('voltar').addEventListener('click', () => mostrarPasso(passo - 1));
$('abas').addEventListener('click', (ev) => {
    const tela = ev.target.dataset.tela;
    if (!tela) return;
    history.replaceState(null, '', tela === 'entrar' ? '#entrar' : '#criar');
    mostrarAcesso(tela);
});

// ---------- Google ----------
$('google').addEventListener('click', async (ev) => {
    $('erro-google').textContent = '';
    const google = new GoogleAuthProvider();
    google.setCustomParameters({ prompt: 'select_account' });   // sempre mostra qual conta será usada
    const botao = ev.currentTarget;
    botao.disabled = true;
    try {
        await signInWithPopup(auth, google);   // a tela seguinte é decidida em onAuthStateChanged
    } catch (e) {
        if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) return;
        if (e.code === 'auth/account-exists-with-different-credential') {
            credencialGoogle = GoogleAuthProvider.credentialFromError(e);
            return levarParaLogin(e.customData?.email, 'Este e-mail já tem conta com senha. Entre uma vez com a senha e o Google ficará ligado à mesma conta.');
        }
        $('erro-google').textContent = mensagem(e);
    } finally { botao.disabled = false; }
});
async function ligarGooglePendente(usuario, email) {
    const credencial = credencialGoogle;
    credencialGoogle = null;
    if (!credencial || usuario.email?.toLowerCase() !== email.toLowerCase()) return;
    await linkWithCredential(usuario, credencial).catch((e) => console.warn('[conta] ligar Google', e.code));
}

// ---------- Entrar ----------
entrar.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    erroEm(entrar);
    if (!entrar.checkValidity()) return erroEm(entrar, 'Preencha o e-mail e a senha.');
    await comBotao(entrar.querySelector('.principal'), 'Entrando…', async () => {
        const email = entrar.email.value.trim();
        const { user } = await signInWithEmailAndPassword(auth, email, entrar.senha.value);
        await ligarGooglePendente(user, email);
    }).then(() => { entrar.senha.value = ''; }).catch((e) => erroEm(entrar, mensagem(e)));
});
$('esqueci').addEventListener('click', async (ev) => {
    erroEm(entrar);
    if (!entrar.email.value.trim() || !entrar.email.checkValidity()) { entrar.email.focus(); return erroEm(entrar, 'Digite seu e-mail para receber o link.'); }
    await comBotao(ev.target, 'Enviando…', () => sendPasswordResetEmail(auth, entrar.email.value.trim(), { url: PAGINA_ENTRAR })).catch((e) => {
        if (e.code !== 'auth/user-not-found') { erroEm(entrar, mensagem(e)); throw e; }   // não revela se o e-mail existe
    }).then(() => { entrar.querySelector('[data-aviso]').textContent = 'Se houver uma conta com esse e-mail, você receberá um link para criar outra senha.'; }, () => {});
});
$('form-loja').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const loja = ev.target.loja.value.trim().toLowerCase().replace(/^(https?:\/\/)?app\.projetistaoficial\.com\//, '').replace(/\/.*$/, '');
    if (!/^[a-z0-9_-]{1,64}$/.test(loja)) return erroEm(ev.target, 'Digite só o endereço da loja, por exemplo: minhaloja');
    location.assign(`https://app.projetistaoficial.com/${loja}/painel`);
});

// ---------- Minha conta ----------
$('form-contratar').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if ($('contratar').disabled) return;
    const plano = ev.target.plano.value;
    await comBotao($('contratar'), 'Enviando…', async () => {
        // Lead e marca no cadastro vão juntos. Mesmos campos do formulário da página inicial, mais `origem` e `prospectId`.
        const lote = writeBatch(db), lead = doc(collection(db, 'leads'));
        lote.set(lead, {
            nome: perfil.nome, nomeLoja: perfil.nomeLoja || 'Não informado', email: auth.currentUser.email, whatsapp: perfil.whatsapp,
            faturamento: perfil.faturamento || 'Não sei', segmento: [MODULOS[perfil.modulo], perfil.segmento].filter(Boolean).join(' - '),
            planoInteresse: plano, dataCadastro: new Date().toISOString(), status: 'Novo', origem: 'Minha Conta', prospectId: auth.currentUser.uid
        });
        lote.update(refPerfil(), { planoInteresse: plano, ultimoLeadId: lead.id, ultimoLeadEm: serverTimestamp(), ultimoLeadPlano: plano, ...await camposDaConta() });
        await lote.commit();
        await carregarPerfil();
    }).then(() => { mostrarConta(); avisoConta('Pedido enviado.'); }, (e) => avisoConta(mensagem(e), true));
});
$('form-espera').addEventListener('change', () => {
    const lista = [...$('form-espera').espera].filter((c) => c.checked).map((c) => c.value);
    salvarPerfil({ listaEspera: lista }).then(() => avisoConta('Lista de espera atualizada.'), (e) => { avisoConta(mensagem(e), true); mostrarConta(); });
});
$('marketing').addEventListener('change', (ev) => {
    salvarPerfil({ aceiteMarketing: ev.target.checked, aceiteMarketingEm: serverTimestamp() })
        .then(() => avisoConta('Preferência salva.'), (e) => { avisoConta(mensagem(e), true); mostrarConta(); });
});
$('reenviar').addEventListener('click', (ev) => comBotao(ev.target, 'Enviando…', () => sendEmailVerification(auth.currentUser))
    .then(() => avisoConta('E-mail enviado. Confira também a caixa de spam.'), (e) => avisoConta(mensagem(e), true)));
for (const id of ['sair', 'sair-incompleto']) $(id).addEventListener('click', () => signOut(auth));

// ---------- Início ----------
const planosProntos = carregarPlanos();
const telaPedida = () => (location.hash === '#entrar' ? 'entrar' : 'criar');
window.addEventListener('hashchange', () => { if (!auth.currentUser) mostrarAcesso(telaPedida()); });
onAuthStateChanged(auth, async (usuario) => {
    // Só troca o menu da página inicial ("Entrar" por "Minha conta"). Não dá acesso a nada: a sessão é a do Firebase.
    try {
        if (usuario) localStorage.setItem('projetista_conectado', '1'); else localStorage.removeItem('projetista_conectado');
    } catch (e) { /* sem armazenamento: o menu continua com "Entrar" */ }
    if (ocupado) return;
    avisoConta('');
    if (!usuario) {
        perfil = null;
        credencialGoogle = null;
        retomarNoFim = false;
        entrar.reset();
        entrar.querySelector('[data-aviso]').textContent = '';
        criar.reset();
        mostrarPasso(1, false);
        return mostrarAcesso(telaPedida());
    }
    try {
        await planosProntos;
        if (await carregarPerfil()) return mostrarConta();
        // Conta sem cadastro: entrou pelo Google pela primeira vez ou não terminou o cadastro.
        if (!criar.nome.value) criar.nome.value = (usuario.displayName || '').slice(0, 120);
        if (!criar.whatsapp.value) criar.whatsapp.value = (usuario.phoneNumber || '').replace(/^\+55/, '');   // o Google não costuma informar
        mostrarPasso(retomarNoFim ? 3 : 1, false);
        retomarNoFim = false;
        mostrarAcesso('criar');
    } catch (e) {
        $('carregando').textContent = mensagem(e) + ' Atualize a página.';
        $('carregando').hidden = false;
    }
});
