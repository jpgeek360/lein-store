import re
from flask import Flask, render_template, jsonify, request, session
from werkzeug.security import generate_password_hash, check_password_hash
from storage import (
    listar_produtos,
    criar_pedido,
    obter_usuario_por_login,
    cpf_ja_cadastrado,
    criar_usuario,
)

app = Flask(__name__)
app.secret_key = "lein-store-secret-key-change-in-production"

PIX_CHAVE = "5551989670061"


def validar_cpf(cpf_mascarado: str) -> bool:
    digitos = re.sub(r"\D", "", cpf_mascarado or "")
    if len(digitos) != 11 or digitos == digitos[0] * 11:
        return False

    soma1 = sum(int(digitos[i]) * (10 - i) for i in range(9))
    resto1 = (soma1 * 10) % 11
    d1 = 0 if resto1 == 10 else resto1

    soma2 = sum(int(digitos[i]) * (11 - i) for i in range(10))
    resto2 = (soma2 * 10) % 11
    d2 = 0 if resto2 == 10 else resto2

    return int(digitos[9]) == d1 and int(digitos[10]) == d2


def usuario_publico(usuario: dict) -> dict:
    return {
        "login": usuario["login"],
        "nome": usuario["nome"],
        "telefone": usuario.get("telefone", ""),
        "endereco": usuario["endereco"],
        "cpf": usuario["cpf"],
    }


@app.route("/")
def home():
    usuario_logado = None
    login_sessao = session.get("usuario_login")
    if login_sessao:
        usuario_db = obter_usuario_por_login(login_sessao)
        if usuario_db:
            usuario_logado = usuario_publico(usuario_db)

    return render_template(
        "index.html",
        produtos=listar_produtos(),
        usuario_logado=usuario_logado,
        pix_chave=PIX_CHAVE,
    )


@app.route("/api/estoque")
def api_estoque():
    return jsonify(listar_produtos())


@app.route("/api/cadastrar", methods=["POST"])
def api_cadastrar():
    dados = request.get_json(silent=True) or {}

    login = (dados.get("login") or "").strip().lower()
    senha = dados.get("senha") or ""
    nome = (dados.get("nome") or "").strip()
    telefone = (dados.get("telefone") or "").strip()
    rua = (dados.get("rua") or "").strip()
    cep = (dados.get("cep") or "").strip()
    numero = (dados.get("numero") or "").strip()
    complemento = (dados.get("complemento") or "").strip()
    cpf_raw = dados.get("cpf") or ""

    if not login or len(login) < 3 or len(login) > 40 or not re.match(r"^[a-z0-9._-]+$", login):
        return jsonify({
            "status": "erro",
            "mensagem": "Login obrigatório (3 a 40 caracteres: letras, números, ponto, _ ou -)."
        }), 400

    if len(senha) < 6:
        return jsonify({
            "status": "erro",
            "mensagem": "Senha obrigatória (mínimo de 6 caracteres)."
        }), 400

    if not nome or len(nome) > 80:
        return jsonify({
            "status": "erro",
            "mensagem": "Nome é obrigatório e deve ter no máximo 80 caracteres."
        }), 400

    if not rua or not cep or not numero:
        return jsonify({
            "status": "erro",
            "mensagem": "Rua/Avenida, CEP e Número são obrigatórios."
        }), 400

    if not validar_cpf(cpf_raw):
        return jsonify({
            "status": "erro",
            "mensagem": "CPF inválido. Verifique os dígitos informados."
        }), 400

    if obter_usuario_por_login(login):
        return jsonify({
            "status": "erro",
            "mensagem": "Este login já está em uso. Escolha outro."
        }), 409

    if cpf_ja_cadastrado(cpf_raw):
        return jsonify({
            "status": "erro",
            "mensagem": "Este CPF já está cadastrado. Faça login."
        }), 409

    usuario = {
        "login": login,
        "senha_hash": generate_password_hash(senha),
        "nome": nome,
        "telefone": telefone,
        "endereco": {
            "rua": rua,
            "cep": cep,
            "numero": numero,
            "complemento": complemento,
        },
        "cpf": cpf_raw,
    }

    ok, msg = criar_usuario(usuario)
    if not ok:
        return jsonify({"status": "erro", "mensagem": msg}), 409

    session["usuario_login"] = login
    return jsonify({
        "status": "sucesso",
        "mensagem": "Cadastro concluído com sucesso!",
        "usuario": usuario_publico(usuario),
    }), 201


@app.route("/api/login", methods=["POST"])
def api_login():
    dados = request.get_json(silent=True) or {}
    login = (dados.get("login") or "").strip().lower()
    senha = dados.get("senha") or ""

    if not login or not senha:
        return jsonify({
            "status": "erro",
            "mensagem": "Informe login e senha."
        }), 400

    usuario = obter_usuario_por_login(login)
    if not usuario or not check_password_hash(usuario.get("senha_hash", ""), senha):
        return jsonify({
            "status": "erro",
            "mensagem": "Login ou senha inválidos."
        }), 401

    session["usuario_login"] = login
    return jsonify({
        "status": "sucesso",
        "mensagem": f"Bem-vindo de volta, {usuario['nome']}!",
        "usuario": usuario_publico(usuario),
    }), 200


@app.route("/api/logout", methods=["POST"])
def api_logout():
    session.pop("usuario_login", None)
    return jsonify({"status": "sucesso"}), 200


@app.route("/api/finalizar-pedido", methods=["POST"])
def api_finalizar_pedido():
    login_sessao = session.get("usuario_login")
    if not login_sessao or not obter_usuario_por_login(login_sessao):
        return jsonify({
            "status": "erro",
            "mensagem": "Você precisa estar logado para finalizar a compra."
        }), 401

    dados = request.get_json(silent=True) or {}
    itens = dados.get("itens") or []
    if not itens:
        return jsonify({
            "status": "erro",
            "mensagem": "Sua sacola está vazia."
        }), 400

    ok, mensagem, pedido = criar_pedido(login_sessao, itens, PIX_CHAVE)
    if not ok:
        return jsonify({"status": "erro", "mensagem": mensagem}), 400

    return jsonify({
        "status": "sucesso",
        "pix_chave": PIX_CHAVE,
        "total": pedido["total"],
        "pedido_id": pedido["id"],
        "produtos": listar_produtos(),
        "mensagem": f"Pedido #{pedido['id']} gerado! Pague via PIX celular {PIX_CHAVE}.",
    }), 200


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5005, debug=False)