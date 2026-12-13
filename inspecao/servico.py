"""WSGI privado. Executar em contêiner isolado, sem acesso ao banco ou ao Storage."""
import hashlib
import hmac
import io
import os
import re
import subprocess
import tempfile
import time
import warnings
from pathlib import Path

import pikepdf
from PIL import Image

MAXIMO = 8 * 1024 * 1024
FORMATOS = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}
Image.MAX_IMAGE_PIXELS = 25_000_000
BLOQUEADAS = {"/JS", "/JavaScript", "/OpenAction", "/AA", "/A", "/Launch",
              "/EmbeddedFiles", "/EF", "/XFA", "/AcroForm", "/RichMediaContent",
              "/Annots", "/Collection", "/AF", "/URI", "/SubmitForm"}


def pdf_estatico(dados):
    if not dados.startswith(b"%PDF-") or not dados.rstrip().endswith(b"%%EOF"):
        return False
    with pikepdf.Pdf.open(io.BytesIO(dados), attempt_recovery=False) as pdf:
        if pdf.is_encrypted or not 1 <= len(pdf.pages) <= 6 or len(pdf.objects) > 5000:
            return False
        # Percorrer objetos diretos aninhados. Indiretos já constam em pdf.objects.
        pilha = list(pdf.objects)
        visitados = 0
        while pilha:
            obj = pilha.pop()
            visitados += 1
            if visitados > 50000:
                return False
            if isinstance(obj, (pikepdf.Dictionary, pikepdf.Stream)):
                if BLOQUEADAS.intersection(obj.keys()) or str(obj.get("/Type")) in {"/Filespec", "/EmbeddedFile", "/Action"}:
                    return False
                if str(obj.get("/Subtype")) == "/Image":
                    if not 0 < int(obj.Width) * int(obj.Height) <= Image.MAX_IMAGE_PIXELS:
                        return False
                filhos = (v for _, v in obj.items())
            elif isinstance(obj, pikepdf.Array):
                filhos = iter(obj)
            else:
                continue
            for filho in filhos:
                if not getattr(filho, "is_indirect", False):
                    pilha.append(filho)
                    if len(pilha) > 50000:
                        return False
        return not pdf.check_pdf_syntax() and not pdf.get_warnings()


def estrutura(dados, mime):
    if mime == "application/pdf":
        return pdf_estatico(dados)
    formato = FORMATOS.get(mime)
    if not formato:
        return False
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        with Image.open(io.BytesIO(dados), formats=[formato]) as img:
            if getattr(img, "n_frames", 1) != 1 or img.width * img.height > Image.MAX_IMAGE_PIXELS:
                return False
            img.verify()
        with Image.open(io.BytesIO(dados), formats=[formato]) as img:
            img.load()
    return True


def analisar(dados, mime):
    if not 0 < len(dados) <= MAXIMO or mime not in (*FORMATOS, "application/pdf"):
        return "recusado"
    try:
        with tempfile.TemporaryDirectory(dir="/tmp") as pasta:
            arquivo = Path(pasta) / "entrada"
            arquivo.write_bytes(dados)
            r = subprocess.run(
                ["/usr/bin/clamscan", "--no-summary", "--fail-if-cvd-older-than=2",
                 "--alert-encrypted=yes", "--alert-exceeds-max=yes", "--max-filesize=9M",
                 "--max-scansize=64M", "--tempdir=" + pasta, str(arquivo)],
                capture_output=True, timeout=20, env={"LC_ALL": "C", "PATH": "/usr/bin:/bin"},
            )
            if r.returncode == 1:
                return "recusado"
            if r.returncode != 0 or r.stderr or r.stdout.strip() != (str(arquivo) + ": OK").encode():
                return "indisponivel"
    except (OSError, subprocess.SubprocessError):
        return "indisponivel"
    try:
        return "limpo" if estrutura(dados, mime) else "recusado"
    except (OSError, ValueError, TypeError, AttributeError, RuntimeError, SyntaxError,
            pikepdf.PdfError, pikepdf.PasswordError, Image.DecompressionBombError, Warning):
        return "recusado"


def app(env, responder):
    def resposta(status, corpo=b"", assinatura=""):
        responder(status, [("Cache-Control", "no-store"), ("Content-Type", "text/plain"),
                           ("Content-Length", str(len(corpo))), ("X-Laudo", assinatura)])
        return [corpo]

    try:
        chave = os.environ.get("COMPRA_INSPECAO_SECRET", "").strip().encode()
        if len(chave) < 32:
            return resposta("503 Service Unavailable")
        if env.get("REQUEST_METHOD") != "POST" or env.get("PATH_INFO") != "/v1/inspecao":
            return resposta("404 Not Found")
        n = int(env.get("CONTENT_LENGTH") or 0)
        mime = env.get("CONTENT_TYPE", "")
        hora = env.get("HTTP_X_INSTANTE", "")
        nonce = env.get("HTTP_X_NONCE", "")
        sha = env.get("HTTP_X_RESUMO", "")
        if not 0 < n <= MAXIMO or mime not in (*FORMATOS, "application/pdf"):
            return resposta("400 Bad Request")
        if not (re.fullmatch(r"[0-9]{10}", hora) and abs(time.time()-int(hora)) <= 60
                and re.fullmatch("[a-f0-9]{32}", nonce) and re.fullmatch("[a-f0-9]{64}", sha)):
            return resposta("403 Forbidden")
        base = f"v1|{hora}|{nonce}|{mime}|{n}|{sha}"
        def assinar(mensagem):
            return hmac.new(chave, mensagem.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(assinar(base), env.get("HTTP_X_ASSINATURA", "")):
            return resposta("403 Forbidden")
        dados = env["wsgi.input"].read(n)
        if len(dados) != n or hashlib.sha256(dados).hexdigest() != sha:
            return resposta("400 Bad Request")
        laudo = analisar(dados, mime)
        if laudo not in ("limpo", "recusado"):
            return resposta("503 Service Unavailable")
        return resposta("200 OK", laudo.encode(), assinar(base + "|" + laudo))
    except Exception:
        # Não enviar erros do parser, caminhos ou dados pessoais ao cliente ou aos logs.
        return resposta("503 Service Unavailable")
