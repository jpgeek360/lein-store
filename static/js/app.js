const STORAGE_KEYS = {
    BANCO: "lein_store_banco_v2",
    USUARIOS: "lein_store_usuarios_v1",
    SESSAO: "lein_store_sessao_v1"
};

let PRODUTOS_DATA = [];
let PIX_CHAVE = "5551989670061";
let usuarioLogado = null;
let tamanhosSelecionados = {};
let carrinho = [];

let produtoDetalheAtual = null;
let fotoDetalheIndice = 0;

function estaLogado() {
    return Boolean(usuarioLogado);
}

function formatarMoeda(valor) {
    return `R$ ${Number(valor || 0).toFixed(2).replace(".", ",")}`;
}

function obterFotosProduto(produto) {
    if (Array.isArray(produto.fotos) && produto.fotos.length > 0) {
        return produto.fotos.slice(0, 4);
    }
    return produto.imagem ? [produto.imagem] : [];
}

async function hashSenhaSHA256(senha) {
    const encoder = new TextEncoder();
    const data = encoder.encode(senha);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hashBuffer))
        .map(b => b.toString(16).padStart(2, "0"))
        .join("");
}

function carregarUsuariosLocais(seedUsuarios = {}) {
    const raw = localStorage.getItem(STORAGE_KEYS.USUARIOS);
    if (!raw) {
        const inicial = { ...(seedUsuarios || {}) };
        localStorage.setItem(STORAGE_KEYS.USUARIOS, JSON.stringify(inicial));
        return inicial;
    }
    try {
        return JSON.parse(raw) || {};
    } catch {
        return {};
    }
}

function salvarUsuariosLocais(usuarios) {
    localStorage.setItem(STORAGE_KEYS.USUARIOS, JSON.stringify(usuarios));
}

function usuarioPublico(u) {
    return {
        login: u.login,
        nome: u.nome,
        telefone: u.telefone || "",
        endereco: u.endereco,
        cpf: u.cpf
    };
}

async function inicializarDados() {
    let bancoSeed = { pix_chave: "5551989670061", produtos: [] };

    try {
        const respApi = await fetch("/api/estoque", { cache: "no-store" });
        if (respApi.ok) {
            const listaApi = await respApi.json();
            if (Array.isArray(listaApi) && listaApi.length > 0) {
                bancoSeed.produtos = listaApi;
            }
        }
    } catch (_) {}

    if (bancoSeed.produtos.length === 0) {
        try {
            const respBanco = await fetch("/static/data/banco.json", { cache: "no-store" });
            if (respBanco.ok) {
                const jsonBanco = await respBanco.json();
                bancoSeed = {
                    pix_chave: jsonBanco.pix_chave || "5551989670061",
                    produtos: Array.isArray(jsonBanco.produtos) ? jsonBanco.produtos : []
                };
            }
        } catch (_) {}
    }

    let dadosSeed = { usuarios: {} };
    try {
        const respDados = await fetch("/static/data/dados.json", { cache: "no-store" });
        if (respDados.ok) dadosSeed = await respDados.json();
    } catch (_) {}

    PIX_CHAVE = bancoSeed.pix_chave || "5551989670061";
    document.getElementById("chave-pix-valor").innerText = PIX_CHAVE;

    const bancoSalvo = localStorage.getItem(STORAGE_KEYS.BANCO);
    let produtosCache = [];
    if (bancoSalvo) {
        try {
            const parsed = JSON.parse(bancoSalvo);
            produtosCache = Array.isArray(parsed.produtos) ? parsed.produtos : [];
        } catch (_) {}
    }

    // Só usa o cache local se ele realmente tiver produtos; caso contrário, carrega do servidor
    if (produtosCache.length > 0) {
        PRODUTOS_DATA = produtosCache;
    } else {
        PRODUTOS_DATA = bancoSeed.produtos;
        if (PRODUTOS_DATA.length > 0) {
            salvarBancoLocal();
        }
    }

    const usuarios = carregarUsuariosLocais(dadosSeed.usuarios || {});
    const loginSessao = localStorage.getItem(STORAGE_KEYS.SESSAO);
    if (loginSessao && usuarios[loginSessao]) {
        usuarioLogado = usuarioPublico(usuarios[loginSessao]);
    }

    renderizarCatalogo();
    renderizarAreaUsuario();
}
function salvarBancoLocal() {
    localStorage.setItem(STORAGE_KEYS.BANCO, JSON.stringify({
        pix_chave: PIX_CHAVE,
        produtos: PRODUTOS_DATA
    }));
}

function renderizarCatalogo() {
    const grid = document.getElementById("grid-produtos");
    const contadorModelos = document.getElementById("contador-modelos");
    contadorModelos.innerText = `${PRODUTOS_DATA.length} modelos disponíveis`;

    grid.innerHTML = PRODUTOS_DATA.map(produto => {
        const estoqueObj = produto.estoque || {};
        const tamanhosOrdenados = Object.keys(estoqueObj)
            .map(Number)
            .sort((a, b) => a - b);
        const temEstoqueGeral = tamanhosOrdenados.some(tam => Number(estoqueObj[tam] ?? estoqueObj[String(tam)] ?? 0) > 0);
        const parcela = (Number(produto.preco) / 6).toFixed(2).replace(".", ",");
        const nomeEscapado = String(produto.nome).replace(/'/g, "\\'");
        const fotos = obterFotosProduto(produto);
        const capa = fotos[0] || produto.imagem;

        const botoesTamanho = tamanhosOrdenados.map(tam => {
            const qtd = Number(estoqueObj[tam] ?? estoqueObj[String(tam)] ?? 0);
            const selecionado = tamanhosSelecionados[produto.id] === tam;
            if (qtd > 0) {
                return `
                    <button type="button"
                            onclick="selecionarTamanho(${produto.id}, ${tam}, ${qtd}, this)"
                            class="tam-btn-${produto.id} w-9 h-9 text-xs border ${selecionado ? "bg-black text-white border-black" : "border-neutral-300 hover:border-black"} flex items-center justify-center font-medium transition cursor-pointer">
                        ${tam}
                    </button>
                `;
            }
            return `
                <button type="button"
                        disabled
                        title="Sem estoque para o tamanho ${tam}"
                        class="w-9 h-9 text-xs border border-neutral-200 bg-neutral-100 text-neutral-300 line-through flex items-center justify-center font-medium cursor-not-allowed">
                    ${tam}
                </button>
            `;
        }).join("");

        const botaoAcao = temEstoqueGeral
            ? `
                <button id="btn-add-${produto.id}"
                        onclick="adicionarAoCarrinho(${produto.id}, '${nomeEscapado}', ${produto.preco})"
                        class="w-full bg-black text-white py-3.5 text-xs font-bold uppercase tracking-widest hover:bg-neutral-800 transition cursor-pointer">
                    Adicionar à Sacola
                </button>
            `
            : `
                <button type="button"
                        disabled
                        class="w-full bg-neutral-200 text-neutral-500 py-3.5 text-xs font-bold uppercase tracking-widest cursor-not-allowed">
                    Esgotado
                </button>
            `;

        return `
            <div class="group border border-neutral-200 flex flex-col justify-between bg-white hover:border-black transition">
                <div>
                    <div onclick="abrirModalProduto(${produto.id})"
                         role="button"
                         tabindex="0"
                         onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();abrirModalProduto(${produto.id});}"
                         title="Clique para ver detalhes e mais fotos de ${produto.nome}"
                         class="relative aspect-square bg-neutral-100 overflow-hidden cursor-pointer">
                        <span class="absolute top-3 left-3 z-10 bg-black text-white text-[10px] font-bold uppercase tracking-widest px-2.5 py-1">
                            ${produto.tag}
                        </span>
                        <span class="absolute bottom-3 right-3 z-10 bg-white/95 text-black border border-black text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 opacity-90 group-hover:bg-black group-hover:text-white transition">
                            +${Math.max(0, fotos.length - 1)} fotos
                        </span>
                        <img src="${capa}" alt="${produto.nome}"
                             class="w-full h-full object-cover grayscale group-hover:scale-105 transition duration-500">
                    </div>

                    <div class="p-5">
                        <div onclick="abrirModalProduto(${produto.id})" class="cursor-pointer">
                            <p class="text-xs text-neutral-500 uppercase tracking-wider">${produto.categoria}</p>
                            <h3 class="text-lg font-bold uppercase mt-1 group-hover:underline underline-offset-4">${produto.nome}</h3>
                            <p class="text-xl font-semibold mt-2">${formatarMoeda(produto.preco)}</p>
                            <p class="text-xs text-neutral-500 mt-0.5">ou 6x de R$ ${parcela} sem juros</p>
                        </div>

                        <div class="mt-4">
                            <div class="flex items-center justify-between mb-2">
                                <span class="text-[11px] font-bold uppercase tracking-wider">Numeração:</span>
                                <span id="info-estoque-${produto.id}" class="text-[11px] text-neutral-500 font-medium">
                                    ${temEstoqueGeral ? "Selecione um tamanho" : "Esgotado"}
                                </span>
                            </div>

                            <div class="flex flex-wrap gap-1.5" id="tamanhos-${produto.id}">
                                ${botoesTamanho}
                            </div>
                        </div>
                    </div>
                </div>

                <div class="p-5 pt-0">
                    ${botaoAcao}
                </div>
            </div>
        `;
    }).join("");

    for (const p of PRODUTOS_DATA) {
        if (tamanhosSelecionados[p.id]) {
            atualizarInfoEstoqueCard(p.id, tamanhosSelecionados[p.id]);
        }
    }
}

/* --- Modal de Detalhes do Sapato --- */

function abrirModalProduto(produtoId) {
    const produto = PRODUTOS_DATA.find(p => Number(p.id) === Number(produtoId));
    if (!produto) return;

    produtoDetalheAtual = produto;
    fotoDetalheIndice = 0;

    document.getElementById("detalhe-tag").innerText = produto.tag || "LEIN STORE";
    document.getElementById("detalhe-categoria").innerText = produto.categoria || "";
    document.getElementById("detalhe-nome").innerText = produto.nome;
    document.getElementById("detalhe-preco").innerText = formatarMoeda(produto.preco);
    const parcela = (Number(produto.preco) / 6).toFixed(2).replace(".", ",");
    document.getElementById("detalhe-parcela").innerText = `ou 6x de R$ ${parcela} sem juros`;

    renderizarGaleriaDetalhe();
    renderizarTamanhosDetalhe();

    document.getElementById("modal-produto").classList.remove("hidden");
    document.body.classList.add("overflow-hidden");
}

function fecharModalProduto() {
    document.getElementById("modal-produto").classList.add("hidden");
    document.body.classList.remove("overflow-hidden");
    produtoDetalheAtual = null;
}

function renderizarGaleriaDetalhe() {
    if (!produtoDetalheAtual) return;
    const fotos = obterFotosProduto(produtoDetalheAtual);
    if (fotos.length === 0) return;

    if (fotoDetalheIndice < 0) fotoDetalheIndice = fotos.length - 1;
    if (fotoDetalheIndice >= fotos.length) fotoDetalheIndice = 0;

    const imgPrincipal = document.getElementById("detalhe-foto-principal");
    imgPrincipal.src = fotos[fotoDetalheIndice];
    imgPrincipal.alt = `${produtoDetalheAtual.nome} - Foto ${fotoDetalheIndice + 1}`;

    document.getElementById("detalhe-contador-fotos").innerText = `${fotoDetalheIndice + 1} / ${fotos.length}`;

    const miniaturasEl = document.getElementById("detalhe-miniaturas");
    miniaturasEl.innerHTML = fotos.map((url, idx) => {
        const ativa = idx === fotoDetalheIndice;
        return `
            <button type="button"
                    onclick="selecionarFotoDetalhe(${idx})"
                    aria-label="Ver foto ${idx + 1}"
                    class="aspect-square bg-neutral-100 border-2 ${ativa ? "border-black opacity-100" : "border-neutral-200 opacity-60 hover:opacity-100 hover:border-neutral-500"} overflow-hidden transition cursor-pointer">
                <img src="${url}" alt="Miniatura ${idx + 1}" class="w-full h-full object-cover grayscale">
            </button>
        `;
    }).join("");
}

function selecionarFotoDetalhe(indice) {
    fotoDetalheIndice = indice;
    renderizarGaleriaDetalhe();
}

function navegarFotoDetalhe(delta) {
    fotoDetalheIndice += delta;
    renderizarGaleriaDetalhe();
}

function renderizarTamanhosDetalhe() {
    if (!produtoDetalheAtual) return;
    const produto = produtoDetalheAtual;
    const estoqueObj = produto.estoque || {};
    const tamanhosOrdenados = Object.keys(estoqueObj).map(Number).sort((a, b) => a - b);
    const temEstoqueGeral = tamanhosOrdenados.some(tam => Number(estoqueObj[tam] ?? estoqueObj[String(tam)] ?? 0) > 0);
    const tamAtual = tamanhosSelecionados[produto.id];

    const container = document.getElementById("detalhe-tamanhos");
    container.innerHTML = tamanhosOrdenados.map(tam => {
        const qtd = Number(estoqueObj[tam] ?? estoqueObj[String(tam)] ?? 0);
        const selecionado = tamAtual === tam;
        if (qtd > 0) {
            return `
                <button type="button"
                        onclick="selecionarTamanhoDetalhe(${produto.id}, ${tam}, ${qtd})"
                        class="w-11 h-11 text-xs border ${selecionado ? "bg-black text-white border-black" : "border-neutral-300 hover:border-black"} flex items-center justify-center font-bold transition cursor-pointer">
                    ${tam}
                </button>
            `;
        }
        return `
            <button type="button"
                    disabled
                    title="Sem estoque para o tamanho ${tam}"
                    class="w-11 h-11 text-xs border border-neutral-200 bg-neutral-100 text-neutral-300 line-through flex items-center justify-center font-medium cursor-not-allowed">
                ${tam}
            </button>
        `;
    }).join("");

    const infoEl = document.getElementById("detalhe-info-estoque");
    if (!temEstoqueGeral) {
        infoEl.innerText = "Esgotado";
    } else if (tamAtual && getEstoqueDisponivel(produto.id, tamAtual) > 0) {
        const maxEstoque = getEstoqueDisponivel(produto.id, tamAtual);
        const noCarrinho = getQuantidadeNoCarrinho(produto.id, tamAtual);
        const restante = Math.max(0, maxEstoque - noCarrinho);
        infoEl.innerText = `${maxEstoque} em estoque (${restante} disp.)`;
    } else {
        infoEl.innerText = "Selecione um tamanho";
    }

    const btnAdd = document.getElementById("detalhe-btn-adicionar");
    if (!temEstoqueGeral) {
        btnAdd.disabled = true;
        btnAdd.innerText = "Esgotado";
        btnAdd.className = "w-full bg-neutral-200 text-neutral-500 py-4 text-xs font-bold uppercase tracking-widest cursor-not-allowed";
        btnAdd.onclick = null;
    } else {
        btnAdd.disabled = false;
        btnAdd.innerText = "Adicionar à Sacola";
        btnAdd.className = "w-full bg-black text-white py-4 text-xs font-bold uppercase tracking-widest hover:bg-neutral-800 transition cursor-pointer";
        btnAdd.onclick = () => {
            adicionarAoCarrinho(produto.id, produto.nome, produto.preco);
            if (estaLogado() && tamanhosSelecionados[produto.id]) {
                fecharModalProduto();
            }
        };
    }
}

function selecionarTamanhoDetalhe(produtoId, tamanho, qtdEstoque) {
    if (qtdEstoque <= 0) return;
    tamanhosSelecionados[produtoId] = tamanho;

    document.querySelectorAll(`.tam-btn-${produtoId}`).forEach(btn => {
        const valorBtn = Number(btn.innerText.trim());
        if (valorBtn === tamanho) {
            btn.classList.add("bg-black", "text-white", "border-black");
        } else {
            btn.classList.remove("bg-black", "text-white", "border-black");
        }
    });

    atualizarInfoEstoqueCard(produtoId, tamanho);
    renderizarTamanhosDetalhe();
}

document.addEventListener("keydown", (event) => {
    const modalProduto = document.getElementById("modal-produto");
    if (!modalProduto.classList.contains("hidden")) {
        if (event.key === "Escape") fecharModalProduto();
        if (event.key === "ArrowLeft") navegarFotoDetalhe(-1);
        if (event.key === "ArrowRight") navegarFotoDetalhe(1);
    }
});

/* --- Autenticação --- */

function renderizarAreaUsuario() {
    const area = document.getElementById("area-usuario");
    const btnSacola = document.getElementById("btn-sacola-header");

    if (estaLogado()) {
        const primeiroNome = (usuarioLogado.nome || usuarioLogado.login || "Cliente").trim().split(/\s+/)[0];
        area.innerHTML = `
            <span class="text-xs font-semibold uppercase tracking-wider hidden sm:inline">Olá, ${primeiroNome}</span>
            <button onclick="fazerLogout()"
                    class="border border-black px-3 py-2 text-xs font-bold uppercase tracking-wider hover:bg-black hover:text-white transition cursor-pointer">
                Sair
            </button>
        `;
        btnSacola.classList.remove("hidden");
    } else {
        area.innerHTML = `
            <button onclick="abrirModalAuth('login')"
                    class="border border-black px-4 py-2 text-xs font-bold uppercase tracking-wider hover:bg-black hover:text-white transition cursor-pointer">
                Login
            </button>
        `;
        btnSacola.classList.add("hidden");
        document.getElementById("drawer-carrinho").classList.add("hidden");
    }
    atualizarCarrinho();
}

function abrirModalAuth(modo = "login") {
    document.getElementById("modal-auth").classList.remove("hidden");
    alternarModoAuth(modo);
}

function fecharModalAuth() {
    document.getElementById("modal-auth").classList.add("hidden");
    const msg = document.getElementById("msg-auth");
    msg.classList.add("hidden");
    msg.innerText = "";
}

function alternarModoAuth(modo) {
    const formLogin = document.getElementById("form-login");
    const formCad = document.getElementById("form-cadastro");
    const abaLogin = document.getElementById("aba-login");
    const abaCad = document.getElementById("aba-cadastro");
    const msg = document.getElementById("msg-auth");
    msg.classList.add("hidden");

    if (modo === "cadastro") {
        formLogin.classList.add("hidden");
        formCad.classList.remove("hidden");
        abaCad.classList.remove("text-neutral-400");
        abaCad.classList.add("underline", "underline-offset-4", "text-black");
        abaLogin.classList.remove("underline", "underline-offset-4", "text-black");
        abaLogin.classList.add("text-neutral-400");
    } else {
        formCad.classList.add("hidden");
        formLogin.classList.remove("hidden");
        abaLogin.classList.remove("text-neutral-400");
        abaLogin.classList.add("underline", "underline-offset-4", "text-black");
        abaCad.classList.remove("underline", "underline-offset-4", "text-black");
        abaCad.classList.add("text-neutral-400");
    }
}

function mascararLogin(input) {
    input.value = input.value.toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 40);
}

function mascararCPF(input) {
    let v = input.value.replace(/\D/g, "").slice(0, 11);
    v = v.replace(/(\d{3})(\d)/, "$1.$2");
    v = v.replace(/(\d{3})(\d)/, "$1.$2");
    v = v.replace(/(\d{3})(\d{1,2})$/, "$1-$2");
    input.value = v;
}

function mascararCelular(input) {
    let v = input.value.replace(/\D/g, "").slice(0, 11);
    if (v.length > 2) v = v.replace(/^(\d{2})(\d)/, "($1) $2");
    if (v.length > 7) v = v.replace(/(\d{5})(\d{1,4})$/, "$1-$2");
    input.value = v;
}

function mascararCEP(input) {
    let v = input.value.replace(/\D/g, "").slice(0, 8);
    v = v.replace(/(\d{5})(\d{1,3})$/, "$1-$2");
    input.value = v;
}

function mascararNumero(input) {
    input.value = input.value.replace(/[^a-zA-Z0-9\s/-]/g, "").slice(0, 15);
}

async function buscarCEP() {
    const cepInput = document.getElementById("cad-cep");
    const ruaInput = document.getElementById("cad-rua");
    const msgCep = document.getElementById("msg-cep");
    const btnBuscar = document.getElementById("btn-buscar-cep");

    const cepLimpo = (cepInput.value || "").replace(/\D/g, "");
    if (cepLimpo.length !== 8) {
        msgCep.innerText = "Digite um CEP válido com 8 dígitos.";
        msgCep.classList.remove("hidden");
        return;
    }

    btnBuscar.disabled = true;
    btnBuscar.innerText = "...";
    msgCep.classList.add("hidden");

    try {
        const resp = await fetch(`https://viacep.com.br/ws/${cepLimpo}/json/`);
        const data = await resp.json();

        if (!resp.ok || data.erro) {
            msgCep.innerText = "CEP não encontrado. Preencha a rua manualmente.";
            msgCep.classList.remove("hidden");
        } else {
            const logradouro = (data.logradouro || "").trim();
            const bairro = (data.bairro || "").trim();
            const cidade = (data.localidade || "").trim();
            const uf = (data.uf || "").trim();

            if (logradouro) {
                ruaInput.value = logradouro;
                msgCep.innerText = [bairro, cidade && uf ? `${cidade}/${uf}` : cidade].filter(Boolean).join(" • ");
                msgCep.classList.remove("hidden");
            } else {
                msgCep.innerText = "CEP sem logradouro único. Digite a rua/avenida.";
                msgCep.classList.remove("hidden");
            }
        }
    } catch {
        msgCep.innerText = "Erro ao consultar CEP. Tente novamente.";
        msgCep.classList.remove("hidden");
    } finally {
        btnBuscar.disabled = false;
        btnBuscar.innerText = "Buscar";
    }
}

function validarCPFJS(cpf) {
    const d = (cpf || "").replace(/\D/g, "");
    if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;

    let soma1 = 0;
    for (let i = 0; i < 9; i++) soma1 += parseInt(d[i], 10) * (10 - i);
    let r1 = (soma1 * 10) % 11;
    const d1 = r1 === 10 ? 0 : r1;

    let soma2 = 0;
    for (let i = 0; i < 10; i++) soma2 += parseInt(d[i], 10) * (11 - i);
    let r2 = (soma2 * 10) % 11;
    const d2 = r2 === 10 ? 0 : r2;

    return parseInt(d[9], 10) === d1 && parseInt(d[10], 10) === d2;
}

function exibirMsgAuth(texto, erro = true) {
    const msg = document.getElementById("msg-auth");
    msg.innerText = texto;
    msg.className = `text-xs font-semibold mb-4 p-2.5 border ${erro ? "border-black bg-neutral-100 text-black" : "border-black bg-black text-white"}`;
    msg.classList.remove("hidden");
}

async function enviarLogin(event) {
    event.preventDefault();
    const login = document.getElementById("login-usuario").value.trim().toLowerCase();
    const senha = document.getElementById("login-senha").value;

    if (!login || !senha) {
        exibirMsgAuth("Informe login e senha.", true);
        return;
    }

    const usuarios = carregarUsuariosLocais();
    const usuario = usuarios[login];
    const hashDigitado = await hashSenhaSHA256(senha);

    if (!usuario || usuario.senha_hash !== hashDigitado) {
        exibirMsgAuth("Login ou senha inválidos.", true);
        return;
    }

    usuarioLogado = usuarioPublico(usuario);
    localStorage.setItem(STORAGE_KEYS.SESSAO, login);
    document.getElementById("form-login").reset();
    renderizarAreaUsuario();
    fecharModalAuth();
}

async function enviarCadastro(event) {
    event.preventDefault();
    const login = document.getElementById("cad-login").value.trim().toLowerCase();
    const senha = document.getElementById("cad-senha").value;
    const nome = document.getElementById("cad-nome").value.trim();
    const cpf = document.getElementById("cad-cpf").value.trim();
    const telefone = document.getElementById("cad-telefone").value.trim();
    const cep = document.getElementById("cad-cep").value.trim();
    const numero = document.getElementById("cad-numero").value.trim();
    const complemento = document.getElementById("cad-complemento").value.trim();
    const rua = document.getElementById("cad-rua").value.trim();

    if (!login || !/^[a-z0-9._-]{3,40}$/.test(login)) {
        exibirMsgAuth("Login obrigatório (3 a 40 caracteres: letras, números, ponto, _ ou -).", true);
        return;
    }
    if (!senha || senha.length < 6) {
        exibirMsgAuth("Senha obrigatória (mínimo de 6 caracteres).", true);
        return;
    }
    if (!nome || nome.length > 80) {
        exibirMsgAuth("Nome é obrigatório e deve ter no máximo 80 caracteres.", true);
        return;
    }
    if (!validarCPFJS(cpf)) {
        exibirMsgAuth("CPF inválido. Verifique os dígitos.", true);
        return;
    }
    if (!cep || !numero || !rua) {
        exibirMsgAuth("CEP, Número e Rua/Avenida são obrigatórios.", true);
        return;
    }

    const usuarios = carregarUsuariosLocais();
    if (usuarios[login]) {
        exibirMsgAuth("Este login já está em uso. Escolha outro.", true);
        return;
    }

    const cpfLimpo = cpf.replace(/\D/g, "");
    const cpfExiste = Object.values(usuarios).some(u => (u.cpf || "").replace(/\D/g, "") === cpfLimpo);
    if (cpfExiste) {
        exibirMsgAuth("Este CPF já está cadastrado. Faça login.", true);
        return;
    }

    const novoUsuario = {
        login,
        senha_hash: await hashSenhaSHA256(senha),
        nome,
        telefone,
        endereco: { rua, cep, numero, complemento },
        cpf
    };

    usuarios[login] = novoUsuario;
    salvarUsuariosLocais(usuarios);
    localStorage.setItem(STORAGE_KEYS.SESSAO, login);
    usuarioLogado = usuarioPublico(novoUsuario);

    document.getElementById("form-cadastro").reset();
    document.getElementById("msg-cep").classList.add("hidden");
    renderizarAreaUsuario();
    fecharModalAuth();
}

function fazerLogout() {
    localStorage.removeItem(STORAGE_KEYS.SESSAO);
    usuarioLogado = null;
    carrinho = [];
    renderizarAreaUsuario();
}

/* --- Estoque e Sacola --- */

function getEstoqueDisponivel(produtoId, tamanho) {
    const produto = PRODUTOS_DATA.find(p => Number(p.id) === Number(produtoId));
    if (!produto || !produto.estoque) return 0;
    return Number(produto.estoque[tamanho] ?? produto.estoque[String(tamanho)] ?? 0);
}

function getQuantidadeNoCarrinho(produtoId, tamanho) {
    const item = carrinho.find(i => i.id === produtoId && i.tamanho === tamanho);
    return item ? item.quantidade : 0;
}

function selecionarTamanho(produtoId, tamanho, qtdEstoque, botao) {
    if (qtdEstoque <= 0) return;

    tamanhosSelecionados[produtoId] = tamanho;

    document.querySelectorAll(`.tam-btn-${produtoId}`).forEach(btn => {
        btn.classList.remove("bg-black", "text-white", "border-black");
    });
    botao.classList.add("bg-black", "text-white", "border-black");

    const infoEl = document.getElementById(`info-estoque-${produtoId}`);
    const noCarrinho = getQuantidadeNoCarrinho(produtoId, tamanho);
    const restante = Math.max(0, qtdEstoque - noCarrinho);

    if (infoEl) {
        infoEl.innerText = `${qtdEstoque} em estoque (${restante} disp.)`;
    }
}

function adicionarAoCarrinho(id, nome, preco) {
    if (!estaLogado()) {
        fecharModalProduto();
        abrirModalAuth("login");
        exibirMsgAuth("Faça login ou cadastre-se para acessar a sacola e comprar.", true);
        return;
    }

    const tamanho = tamanhosSelecionados[id];
    if (!tamanho) {
        alert("Selecione uma numeração disponível antes de adicionar à sacola.");
        return;
    }

    const maxEstoque = getEstoqueDisponivel(id, tamanho);
    if (maxEstoque <= 0) {
        alert("Esta numeração está sem estoque.");
        return;
    }

    const existente = carrinho.find(item => item.id === id && item.tamanho === tamanho);
    const qtdAtual = existente ? existente.quantidade : 0;

    if (qtdAtual + 1 > maxEstoque) {
        alert(`Limite atingido: só há ${maxEstoque} unidade(s) em estoque para o tamanho ${tamanho}.`);
        return;
    }

    if (existente) {
        existente.quantidade += 1;
    } else {
        carrinho.push({ id, nome, preco, tamanho, quantidade: 1 });
    }

    atualizarInfoEstoqueCard(id, tamanho);
    if (produtoDetalheAtual && Number(produtoDetalheAtual.id) === Number(id)) {
        renderizarTamanhosDetalhe();
    }
    atualizarCarrinho();
    toggleCarrinho(true);
}

function alterarQuantidadeCarrinho(index, delta) {
    if (!estaLogado()) return;
    const item = carrinho[index];
    if (!item) return;

    const maxEstoque = getEstoqueDisponivel(item.id, item.tamanho);
    const novaQtd = item.quantidade + delta;

    if (novaQtd <= 0) {
        const { id, tamanho } = item;
        carrinho.splice(index, 1);
        atualizarInfoEstoqueCard(id, tamanho);
        if (produtoDetalheAtual && Number(produtoDetalheAtual.id) === Number(id)) {
            renderizarTamanhosDetalhe();
        }
        atualizarCarrinho();
        return;
    }

    if (novaQtd > maxEstoque) {
        alert(`Estoque máximo para o tamanho ${item.tamanho} é de ${maxEstoque} unidade(s).`);
        return;
    }

    item.quantidade = novaQtd;
    atualizarInfoEstoqueCard(item.id, item.tamanho);
    if (produtoDetalheAtual && Number(produtoDetalheAtual.id) === Number(item.id)) {
        renderizarTamanhosDetalhe();
    }
    atualizarCarrinho();
}

function removerItem(index) {
    if (!estaLogado()) return;
    const item = carrinho[index];
    carrinho.splice(index, 1);
    if (item) {
        atualizarInfoEstoqueCard(item.id, item.tamanho);
        if (produtoDetalheAtual && Number(produtoDetalheAtual.id) === Number(item.id)) {
            renderizarTamanhosDetalhe();
        }
    }
    atualizarCarrinho();
}

function atualizarInfoEstoqueCard(produtoId, tamanho) {
    if (tamanhosSelecionados[produtoId] !== tamanho) return;
    const infoEl = document.getElementById(`info-estoque-${produtoId}`);
    if (!infoEl) return;

    const maxEstoque = getEstoqueDisponivel(produtoId, tamanho);
    const noCarrinho = getQuantidadeNoCarrinho(produtoId, tamanho);
    const restante = Math.max(0, maxEstoque - noCarrinho);
    infoEl.innerText = `${maxEstoque} em estoque (${restante} disp.)`;
}

function atualizarCarrinho() {
    if (!estaLogado()) {
        document.getElementById("contador-carrinho").innerText = "0";
        return;
    }

    const container = document.getElementById("itens-carrinho");
    const contador = document.getElementById("contador-carrinho");
    const subtotalEl = document.getElementById("subtotal-carrinho");
    const textoFrete = document.getElementById("texto-frete");
    const barraFrete = document.getElementById("barra-frete");

    const totalPecas = carrinho.reduce((acc, item) => acc + item.quantidade, 0);
    contador.innerText = totalPecas;

    if (carrinho.length === 0) {
        container.innerHTML = '<p class="text-sm text-neutral-500">Sua sacola está vazia.</p>';
        subtotalEl.innerText = "R$ 0,00";
        textoFrete.innerText = "Faltam R$ 700,00 para Frete Grátis";
        barraFrete.style.width = "0%";
        return;
    }

    let subtotal = 0;
    container.innerHTML = carrinho.map((item, idx) => {
        const maxEstoque = getEstoqueDisponivel(item.id, item.tamanho);
        const totalItem = item.preco * item.quantidade;
        subtotal += totalItem;
        const bloqueadoMais = item.quantidade >= maxEstoque;

        return `
            <div class="flex justify-between items-center border-b border-neutral-200 pb-3 gap-2">
                <div>
                    <p class="font-bold text-sm uppercase">${item.nome}</p>
                    <p class="text-xs text-neutral-500">Tamanho: ${item.tamanho} • Estoque máx: ${maxEstoque}</p>
                    <p class="text-sm font-semibold mt-1">${formatarMoeda(totalItem)}</p>
                </div>

                <div class="flex items-center gap-2">
                    <button onclick="alterarQuantidadeCarrinho(${idx}, -1)"
                            class="w-7 h-7 border border-black text-xs font-bold hover:bg-black hover:text-white transition cursor-pointer">
                        -
                    </button>
                    <span class="text-xs font-bold w-4 text-center">${item.quantidade}</span>
                    <button onclick="alterarQuantidadeCarrinho(${idx}, 1)"
                            ${bloqueadoMais ? 'disabled title="Limite de estoque atingido"' : ""}
                            class="w-7 h-7 border border-black text-xs font-bold transition ${bloqueadoMais ? "opacity-30 cursor-not-allowed" : "hover:bg-black hover:text-white cursor-pointer"}">
                        +
                    </button>
                    <button onclick="removerItem(${idx})" class="text-xs underline text-neutral-500 hover:text-black ml-1 cursor-pointer">
                        Remover
                    </button>
                </div>
            </div>
        `;
    }).join("");

    subtotalEl.innerText = formatarMoeda(subtotal);

    const metaFrete = 700;
    if (subtotal >= metaFrete) {
        textoFrete.innerText = "Parabéns! Você ganhou Frete Grátis na Lein Store!";
        barraFrete.style.width = "100%";
    } else {
        const falta = (metaFrete - subtotal).toFixed(2).replace(".", ",");
        const porcentagem = (subtotal / metaFrete) * 100;
        textoFrete.innerText = `Faltam R$ ${falta} para Frete Grátis`;
        barraFrete.style.width = `${porcentagem}%`;
    }
}

function toggleCarrinho(forcarAbrir = false) {
    if (!estaLogado()) {
        abrirModalAuth("login");
        return;
    }
    const drawer = document.getElementById("drawer-carrinho");
    atualizarCarrinho();
    if (forcarAbrir) {
        drawer.classList.remove("hidden");
    } else {
        drawer.classList.toggle("hidden");
    }
}

function copiarPix() {
    navigator.clipboard?.writeText(PIX_CHAVE);
    const fb = document.getElementById("feedback-pix");
    fb.innerText = `Chave PIX celular ${PIX_CHAVE} copiada.`;
    fb.classList.remove("hidden");
}

function finalizarCompra() {
    if (!estaLogado()) {
        abrirModalAuth("login");
        return;
    }
    if (carrinho.length === 0) return;

    let total = 0;
    for (const item of carrinho) {
        const produto = PRODUTOS_DATA.find(p => Number(p.id) === Number(item.id));
        if (!produto) continue;
        const tamKey = String(item.tamanho) in produto.estoque ? String(item.tamanho) : item.tamanho;
        const disponivel = Number(produto.estoque[tamKey] || 0);
        if (item.quantidade > disponivel) {
            alert(`Estoque insuficiente para ${produto.nome} (tam. ${item.tamanho}).`);
            return;
        }
        produto.estoque[tamKey] = disponivel - item.quantidade;
        total += Number(produto.preco) * item.quantidade;
    }

    salvarBancoLocal();
    carrinho = [];
    tamanhosSelecionados = {};
    renderizarCatalogo();
    atualizarCarrinho();
    document.getElementById("drawer-carrinho").classList.add("hidden");
    alert(`Pedido gerado! Pague via PIX celular ${PIX_CHAVE}.\nTotal: ${formatarMoeda(total)}`);
}

inicializarDados();