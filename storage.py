import json
import os
import re
from datetime import datetime, timezone
from threading import Lock

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.environ.get("DATA_DIR", os.path.join(BASE_DIR, "static", "data"))
os.makedirs(DATA_DIR, exist_ok=True)

BANCO_PATH = os.path.join(DATA_DIR, "banco.json")
DADOS_PATH = os.path.join(DATA_DIR, "dados.json")
_lock = Lock()


def _ler_json(caminho: str, padrao: dict) -> dict:
    if not os.path.exists(caminho):
        _escrever_json(caminho, padrao)
        return json.loads(json.dumps(padrao))
    with open(caminho, "r", encoding="utf-8") as f:
        return json.load(f)


def _escrever_json(caminho: str, dados: dict) -> None:
    tmp_path = f"{caminho}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(dados, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, caminho)


# --- CRUD: banco.json (Produtos e Pedidos) ---

def listar_produtos() -> list:
    with _lock:
        banco = _ler_json(BANCO_PATH, {"produtos": [], "pedidos": []})
        produtos = banco.get("produtos", [])
        for p in produtos:
            estoque_int = {int(k): int(v) for k, v in (p.get("estoque") or {}).items()}
            p["estoque"] = dict(sorted(estoque_int.items()))
        return produtos


def obter_produto(produto_id: int) -> dict | None:
    for produto in listar_produtos():
        if int(produto["id"]) == int(produto_id):
            return produto
    return None


def atualizar_estoque_produto(produto_id: int, tamanho: int, novo_estoque: int) -> bool:
    with _lock:
        banco = _ler_json(BANCO_PATH, {"produtos": [], "pedidos": []})
        for produto in banco.get("produtos", []):
            if int(produto["id"]) == int(produto_id):
                estoque = produto.setdefault("estoque", {})
                estoque[str(int(tamanho))] = max(0, int(novo_estoque))
                _escrever_json(BANCO_PATH, banco)
                return True
        return False


def criar_pedido(usuario_login: str, itens: list, pix_chave: str) -> tuple[bool, str, dict | None]:
    with _lock:
        banco = _ler_json(BANCO_PATH, {"produtos": [], "pedidos": []})
        produtos = banco.get("produtos", [])
        mapa_produtos = {int(p["id"]): p for p in produtos}

        total = 0.0
        itens_validados = []

        for item in itens:
            prod_id = int(item.get("id", 0))
            tamanho = int(item.get("tamanho", 0))
            qtd = int(item.get("quantidade", 0))

            produto = mapa_produtos.get(prod_id)
            if not produto:
                return False, "Produto inválido.", None

            estoque = produto.setdefault("estoque", {})
            disponivel = int(estoque.get(str(tamanho), estoque.get(tamanho, 0)))

            if qtd <= 0 or qtd > disponivel:
                return False, f"Estoque insuficiente para {produto['nome']} (tam. {tamanho}).", None

            subtotal_item = round(float(produto["preco"]) * qtd, 2)
            total = round(total + subtotal_item, 2)
            itens_validados.append({
                "id": prod_id,
                "nome": produto["nome"],
                "tamanho": tamanho,
                "quantidade": qtd,
                "preco_unitario": float(produto["preco"]),
                "subtotal": subtotal_item
            })

        for v in itens_validados:
            prod = mapa_produtos[v["id"]]
            est = prod["estoque"]
            chave_tam = str(v["tamanho"]) if str(v["tamanho"]) in est else v["tamanho"]
            est[chave_tam] = int(est[chave_tam]) - v["quantidade"]

        pedidos = banco.setdefault("pedidos", [])
        pedido = {
            "id": len(pedidos) + 1,
            "usuario_login": usuario_login,
            "itens": itens_validados,
            "total": total,
            "pagamento": {
                "metodo": "PIX",
                "tipo_chave": "CELULAR",
                "chave": pix_chave
            },
            "criado_em": datetime.now(timezone.utc).isoformat()
        }
        pedidos.append(pedido)
        _escrever_json(BANCO_PATH, banco)
        return True, "Pedido registrado com sucesso.", pedido


# --- CRUD: dados.json (Usuários de Login) ---

def obter_usuario_por_login(login: str) -> dict | None:
    chave = (login or "").strip().lower()
    with _lock:
        dados = _ler_json(DADOS_PATH, {"usuarios": {}})
        return dados.get("usuarios", {}).get(chave)


def cpf_ja_cadastrado(cpf_raw: str) -> bool:
    cpf_digitos = re.sub(r"\D", "", cpf_raw or "")
    with _lock:
        dados = _ler_json(DADOS_PATH, {"usuarios": {}})
        for u in dados.get("usuarios", {}).values():
            if re.sub(r"\D", "", u.get("cpf", "")) == cpf_digitos:
                return True
        return False


def criar_usuario(usuario: dict) -> tuple[bool, str]:
    chave = (usuario.get("login") or "").strip().lower()
    with _lock:
        dados = _ler_json(DADOS_PATH, {"usuarios": {}})
        usuarios = dados.setdefault("usuarios", {})
        if chave in usuarios:
            return False, "Este login já está em uso."
        usuarios[chave] = usuario
        _escrever_json(DADOS_PATH, dados)
        return True, "Usuário criado."