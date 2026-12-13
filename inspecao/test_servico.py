import hashlib
import hmac
import io
import os
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image
import pikepdf
import servico


def imagem(formato="PNG"):
    with io.BytesIO() as b:
        Image.new("RGB", (64, 64), "white").save(b, formato)
        return b.getvalue()


def pdf(paginas=1, protegido=False, interativo=False):
    with pikepdf.Pdf.new() as doc, io.BytesIO() as b:
        for _ in range(paginas):
            doc.add_blank_page()
        if interativo:
            doc.Root.OpenAction = pikepdf.Array([doc.pages[0].obj, pikepdf.Name.Fit])
        doc.save(b, encryption=pikepdf.Encryption(user="teste", owner="teste") if protegido else False)
        return b.getvalue()


def scanner_simulado(cmd, **opcoes):
    assert Path(cmd[-1]).is_file()
    return subprocess.CompletedProcess(cmd, 0, (cmd[-1] + ": OK\n").encode(), b"")


class Inspecao(unittest.TestCase):
    @patch("servico.subprocess.run", side_effect=scanner_simulado)
    def test_formatos(self, scan):
        for fmt in ("PNG", "JPEG", "WEBP"):
            self.assertEqual(servico.analisar(imagem(fmt), "image/" + fmt.lower()), "limpo")
        self.assertEqual(servico.analisar(pdf(6), "application/pdf"), "limpo")
        self.assertFalse(Path(scan.call_args.args[0][-1]).exists())

    @patch("servico.subprocess.run", side_effect=scanner_simulado)
    def test_recusa(self, scan):
        for dados in (pdf(7), pdf(protegido=True), pdf(interativo=True), pdf()[:-12]):
            self.assertEqual(servico.analisar(dados, "application/pdf"), "recusado")
        for dados in (imagem("JPEG"), imagem()[:40], b""):
            self.assertEqual(servico.analisar(dados, "image/png"), "recusado")

    def test_antivirus(self):
        for codigo, resultado in [(1, "recusado"), (2, "indisponivel"), (0, "indisponivel")]:
            with patch("servico.subprocess.run", return_value=subprocess.CompletedProcess([], codigo, b"", b"")):
                self.assertEqual(servico.analisar(imagem(), "image/png"), resultado)
        for erro in (FileNotFoundError(), subprocess.TimeoutExpired("scanner", 20)):
            with patch("servico.subprocess.run", side_effect=erro):
                self.assertEqual(servico.analisar(imagem(), "image/png"), "indisponivel")

    @patch.dict(os.environ, COMPRA_INSPECAO_SECRET="x"*40)
    @patch("servico.time.time", return_value=1800000000)
    @patch("servico.subprocess.run", side_effect=scanner_simulado)
    def test_autenticacao(self, scan, hora):
        dados = imagem()
        sha = hashlib.sha256(dados).hexdigest()
        nonce = "a"*32
        base = f"v1|1800000000|{nonce}|image/png|{len(dados)}|{sha}"
        def assinar(txt):
            return hmac.new(b"x"*40, txt.encode(), hashlib.sha256).hexdigest()
        def chamar(**extras):
            env = {"REQUEST_METHOD":"POST", "PATH_INFO":"/v1/inspecao", "CONTENT_LENGTH":str(len(dados)),
                   "CONTENT_TYPE":"image/png", "HTTP_X_INSTANTE":"1800000000", "HTTP_X_NONCE":nonce,
                   "HTTP_X_RESUMO":sha, "HTTP_X_ASSINATURA":assinar(base), "wsgi.input":io.BytesIO(dados)}
            resposta = []
            corpo = servico.app({**env, **extras}, lambda status, h: resposta.extend([status, dict(h)]))
            return resposta[0], resposta[1]["X-Laudo"], corpo[0]
        self.assertEqual(chamar(HTTP_X_ASSINATURA="invalida")[0], "403 Forbidden")
        self.assertEqual(chamar(**{"wsgi.input":io.BytesIO(b"a"*len(dados))})[0], "400 Bad Request")
        self.assertFalse(scan.called)
        self.assertEqual(chamar(), ("200 OK", assinar(base+"|limpo"), b"limpo"))
        hora.return_value += 61
        self.assertEqual(chamar()[0], "403 Forbidden")


if __name__ == "__main__":
    unittest.main()
