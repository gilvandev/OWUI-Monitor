"""
title: OWUI Monitor
author: gilvandev (baseado no OpenWebUI Monitor de VariantConst & OVINC CN)
git_url: https://github.com/gilvandev/OWUI-Monitor.git
version: 1.2.0
requirements: httpx
license: MIT
"""

import copy
import hashlib
import logging
import re
import time
from typing import Any, Callable, Optional

from httpx import AsyncClient
from pydantic import BaseModel, Field


logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

# Marcadores que identificam o rodapé de estatísticas dentro da resposta.
# Usados para removê-lo do histórico antes de enviar ao modelo e ao Monitor.
# O bloco <details> aparece como uma linha cinza e é ignorado pelo TTS.
FOOTER_MARKER = "\n\n<details>\n<summary>📊 "
# Formato de versões anteriores, mantido para limpar conversas antigas.
OLD_FOOTER_MARKER = "\n\n---\n📊 "

SEPARATOR = " • "

# Maior que qualquer janela de contexto real; acima disso é dado forjado.
MAX_TOKENS = 10_000_000

# Imagem em markdown: ![alt](url). Só contam imagens hospedadas no próprio
# Open WebUI (/api/v1/files/...) ou embutidas em base64; links externos que o
# modelo apenas cita não são cobrados.
MARKDOWN_IMAGE = re.compile(r"!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\s*\)")
DATA_URI = re.compile(r"data:[a-zA-Z]+/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+")
GENERATED_IMAGE_URL = re.compile(r"^(data:image/|(https?://[^/]+)?/api/v1/files/)", re.I)
FILE_ID = re.compile(r"/api/v1/files/([A-Za-z0-9_-]+)")
BARE_FILE_ID = re.compile(r"^[A-Za-z0-9_-]{8,}$")

TRANSLATIONS = {
    "pt": {
        "request_failed": "Erro na solicitação ao OWUI Monitor: {error_msg}",
        "insufficient_balance": "Saldo insuficiente: saldo atual {balance}",
        "not_configured": "O filtro OWUI Monitor não está configurado: preencha 'api_endpoint' e 'api_key' nas válvulas.",
        "unreachable": "Não foi possível contatar o OWUI Monitor em {url}. Verifique se o endereço é acessível a partir do contêiner do Open WebUI.",
        "cost": "Custo: {cost}",
        "balance": "Saldo: {balance}",
        "tokens": "Tokens: {input}+{output}",
        "images": "Imagens: {count}",
        "time_spent": "Tempo: {time}",
        "tokens_per_sec": "{tokens_per_sec:.2f} T/s",
        "currency": "{symbol} {value:.4f}",
    },
    "en": {
        "request_failed": "OWUI Monitor request failed: {error_msg}",
        "insufficient_balance": "Insufficient balance: current balance {balance}",
        "not_configured": "The OWUI Monitor filter is not configured: fill in 'api_endpoint' and 'api_key' in the valves.",
        "unreachable": "Could not reach OWUI Monitor at {url}. Check that the address is reachable from the Open WebUI container.",
        "cost": "Cost: {cost}",
        "balance": "Balance: {balance}",
        "tokens": "Tokens: {input}+{output}",
        "images": "Images: {count}",
        "time_spent": "Time: {time}",
        "tokens_per_sec": "{tokens_per_sec:.2f} T/s",
        "currency": "{symbol} {value:.4f}",
    },
    "es": {
        "request_failed": "Solicitud a OWUI Monitor fallida: {error_msg}",
        "insufficient_balance": "Saldo insuficiente: saldo actual {balance}",
        "not_configured": "El filtro OWUI Monitor no está configurado: complete 'api_endpoint' y 'api_key' en las válvulas.",
        "unreachable": "No se pudo contactar OWUI Monitor en {url}. Compruebe que la dirección es accesible desde el contenedor de Open WebUI.",
        "cost": "Costo: {cost}",
        "balance": "Saldo: {balance}",
        "tokens": "Tokens: {input}+{output}",
        "images": "Imágenes: {count}",
        "time_spent": "Tiempo: {time}",
        "tokens_per_sec": "{tokens_per_sec:.2f} T/s",
        "currency": "{symbol} {value:.4f}",
    },
    "zh": {
        "request_failed": "OWUI Monitor 请求失败: {error_msg}",
        "insufficient_balance": "余额不足: 当前余额 {balance}",
        "not_configured": "OWUI Monitor 过滤器未配置：请在阀门中填写 'api_endpoint' 和 'api_key'。",
        "unreachable": "无法连接 OWUI Monitor（{url}）。请确认该地址可从 Open WebUI 容器访问。",
        "cost": "费用: {cost}",
        "balance": "余额: {balance}",
        "tokens": "Token: {input}+{output}",
        "images": "图片: {count}",
        "time_spent": "耗时: {time}",
        "tokens_per_sec": "{tokens_per_sec:.2f} T/s",
        "currency": "{symbol}{value:.4f}",
    },
}


# Símbolos das moedas oferecidas no Monitor; outras aparecem pelo código ISO.
CURRENCY_SYMBOLS = {
    "USD": "US$",
    "BRL": "R$",
    "EUR": "€",
    "GBP": "£",
    "CNY": "¥",
    "JPY": "¥",
    "ARS": "AR$",
    "MXN": "MX$",
    "CLP": "CL$",
    "COP": "CO$",
    "PEN": "S/",
    "UYU": "$U",
    "CAD": "CA$",
    "AUD": "A$",
    "CHF": "CHF",
    "INR": "₹",
}


class MonitorError(Exception):
    pass


class BRNumber:
    """Formata números no padrão brasileiro: 1.234,5678"""

    def __init__(self, value):
        self.value = value

    def __format__(self, spec: str) -> str:
        return format(self.value, "," + spec).translate(str.maketrans(",.", ".,"))


def _to_jsonable(value: Any) -> Any:
    if hasattr(value, "model_dump"):
        return _to_jsonable(value.model_dump())
    if isinstance(value, dict):
        return {str(k): _to_jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_to_jsonable(v) for v in value]
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return str(value)


class Filter:
    class Valves(BaseModel):
        api_endpoint: str = Field(
            default="",
            description="Endereço do OWUI Monitor acessível a partir do Open WebUI, ex.: http://192.168.0.10:7878",
        )
        api_key: str = Field(
            default="", description="Valor da variável API_KEY do OWUI Monitor"
        )
        priority: int = Field(default=5, description="Prioridade do filtro")
        language: str = Field(
            default="pt", description="Idioma das mensagens (pt/en/es/zh)"
        )
        show_time_spent: bool = Field(default=True, description="Mostrar tempo gasto")
        show_tokens_per_sec: bool = Field(
            default=True, description="Mostrar tokens por segundo"
        )
        show_cost: bool = Field(default=True, description="Mostrar custo")
        show_balance: bool = Field(default=True, description="Mostrar saldo")
        show_tokens: bool = Field(default=True, description="Mostrar tokens")
        show_images: bool = Field(
            default=True, description="Mostrar quantidade de imagens cobradas"
        )
        charge_images: bool = Field(
            default=True,
            description=(
                "Detectar imagens geradas na resposta e informá-las ao Monitor, "
                "que soma COST_PER_IMAGE por imagem ao custo dos tokens."
            ),
        )
        display_position: str = Field(
            default="footer",
            description=(
                "'footer' = estatísticas no final da resposta; "
                "'status' = barra de status acima da resposta"
            ),
        )
        allow_on_monitor_error: bool = Field(
            default=False,
            description=(
                "Se ativado, as conversas continuam quando o Monitor estiver fora "
                "do ar (sem cobrança). Se desativado, a conversa é bloqueada."
            ),
        )
        timeout: float = Field(
            default=30.0, description="Tempo limite das requisições ao Monitor (segundos)"
        )

    def __init__(self):
        self.type = "filter"
        self.name = "OWUI Monitor"
        self.valves = self.Valves()

    # ------------------------------------------------------------------ textos
    def _lang(self) -> str:
        lang = (self.valves.language or "").lower().split("-")[0]
        return lang if lang in TRANSLATIONS else "en"

    def get_text(self, key: str, **kwargs) -> str:
        lang = self._lang()
        text = TRANSLATIONS[lang].get(key, TRANSLATIONS["en"][key])
        if lang == "pt":
            kwargs = {
                name: BRNumber(value)
                if isinstance(value, (int, float)) and not isinstance(value, bool)
                else value
                for name, value in kwargs.items()
            }
        return text.format(**kwargs) if kwargs else text

    def money(self, value, currency: Optional[dict] = None) -> str:
        """Converte dólares para a moeda configurada no Monitor e formata."""
        code, rate = self._currency(currency)
        try:
            amount = float(value) * rate
        except (TypeError, ValueError):
            amount = 0.0
        symbol = CURRENCY_SYMBOLS.get(code, code)
        return self.get_text("currency", symbol=symbol, value=amount)

    @staticmethod
    def _currency(currency: Optional[dict]) -> tuple:
        """Moeda e câmbio enviados pelo Monitor; dólar sem conversão se faltar."""
        if not isinstance(currency, dict):
            return "USD", 1.0
        code = currency.get("code")
        if not isinstance(code, str) or not re.fullmatch(r"[A-Z]{3}", code):
            return "USD", 1.0
        try:
            rate = float(currency.get("rate", 1))
        except (TypeError, ValueError):
            return "USD", 1.0
        if not 0 < rate <= 1_000_000:
            return "USD", 1.0
        return code, rate

    def format_duration(self, seconds: float) -> str:
        """12,34s | 2min 05s | 1h 02min 05s"""
        if round(seconds, 2) < 60:
            text = f"{seconds:.2f}s"
            return text.replace(".", ",") if self._lang() == "pt" else text
        minutes, secs = divmod(round(seconds), 60)
        hours, minutes = divmod(minutes, 60)
        if hours:
            return f"{hours}h {minutes:02d}min {secs:02d}s"
        return f"{minutes}min {secs:02d}s"

    # ----------------------------------------------------------------- rodapé
    @staticmethod
    def _cut(text):
        if isinstance(text, str):
            for marker in (FOOTER_MARKER, OLD_FOOTER_MARKER):
                text = text.split(marker)[0]
        return text

    @classmethod
    def strip_footer(cls, body: dict) -> dict:
        """Remove o rodapé de estatísticas das respostas anteriores
        (tanto em `content` quanto em `output`)."""
        for message in body.get("messages") or []:
            if message.get("role") != "assistant":
                continue
            content = message.get("content")
            if isinstance(content, str):
                message["content"] = cls._cut(content)
            elif isinstance(content, list):
                for part in content:
                    if isinstance(part, dict) and "text" in part:
                        part["text"] = cls._cut(part["text"])
            for item in message.get("output") or []:
                if isinstance(item, dict) and item.get("type") == "message":
                    for part in item.get("content") or []:
                        if isinstance(part, dict) and "text" in part:
                            part["text"] = cls._cut(part["text"])
        return body

    @staticmethod
    def build_footer(stats: str) -> str:
        # O "&#32;" (um espaço) é necessário para o Open WebUI reconhecer o
        # <summary> e, ao mesmo tempo, não criar um bloco expansível.
        return f"{FOOTER_MARKER}{stats}</summary>\n&#32;\n</details>"

    @classmethod
    def append_footer(cls, body: dict, footer: str) -> bool:
        """Anexa o rodapé à última resposta do assistente. Retorna True se anexou."""
        # Só alterações em `content` e `output` são salvas pelo Open WebUI, e o
        # chat exibe a resposta a partir de `output`. Por isso o rodapé vai
        # nos dois.
        messages = body.get("messages") or []
        if not messages:
            return False
        last = messages[-1]
        if last.get("role") != "assistant":
            return False

        done = False
        content = last.get("content")
        if isinstance(content, str):
            last["content"] = cls._cut(content) + footer
            done = True
        elif isinstance(content, list):
            for part in reversed(content):
                if isinstance(part, dict) and isinstance(part.get("text"), str):
                    part["text"] = cls._cut(part["text"]) + footer
                    done = True
                    break

        for item in reversed(last.get("output") or []):
            if isinstance(item, dict) and item.get("type") == "message":
                for part in reversed(item.get("content") or []):
                    if (
                        isinstance(part, dict)
                        and part.get("type") == "output_text"
                        and isinstance(part.get("text"), str)
                    ):
                        part["text"] = cls._cut(part["text"]) + footer
                        done = True
                        break
                break
        return done

    # ---------------------------------------------------------------- imagens
    @staticmethod
    def _image_urls_from_files(files) -> list:
        urls = []
        for file in files or []:
            if not isinstance(file, dict):
                continue
            content_type = str(file.get("content_type") or "")
            if file.get("type") == "image" or content_type.startswith("image/"):
                url = file.get("url") or file.get("id")
                if isinstance(url, str) and url:
                    urls.append(url)
        return urls

    @staticmethod
    def _image_urls_from_text(text) -> list:
        if not isinstance(text, str) or "![" not in text:
            return []
        return [
            url
            for url in MARKDOWN_IMAGE.findall(text)
            if GENERATED_IMAGE_URL.match(url)
        ]

    @classmethod
    def _image_urls_from_output(cls, output) -> list:
        urls = []
        for item in output or []:
            if not isinstance(item, dict):
                continue
            # Itens de imagem de APIs estilo Responses (image_generation_call)
            if "image" in str(item.get("type", "")):
                result = item.get("result") or item.get("image_url") or item.get("url")
                if isinstance(result, dict):
                    result = result.get("url")
                if isinstance(result, str) and result:
                    urls.append(result)
            for part in item.get("content") or []:
                if not isinstance(part, dict):
                    continue
                if "image" in str(part.get("type", "")):
                    url = part.get("image_url") or part.get("url")
                    if isinstance(url, dict):
                        url = url.get("url")
                    if isinstance(url, str) and url:
                        urls.append(url)
                urls.extend(cls._image_urls_from_text(part.get("text")))
        return urls

    @staticmethod
    async def _stored_message_files(chat_id, message_id) -> list:
        """Arquivos salvos na mensagem. O Open WebUI não envia `files` ao
        outlet, então eles são lidos direto do banco do Open WebUI."""
        # Chats temporários ("local:...") e canais ("channel:...") não ficam
        # na tabela de chats.
        if not chat_id or not message_id or ":" in str(chat_id):
            return []
        try:
            from open_webui.models.chats import Chats

            message = Chats.get_message_by_id_and_message_id(chat_id, message_id)
            if hasattr(message, "__await__"):
                message = await message
            return (message or {}).get("files") or []
        except Exception as err:
            logger.debug("usage_monitor: não foi possível ler arquivos: %s", err)
            return []

    async def collect_image_keys(self, body: dict, metadata: dict) -> list:
        """Identificadores das imagens geradas na última resposta.

        Cada imagem vira um hash da sua URL. O Monitor guarda esses hashes e
        nunca cobra a mesma imagem duas vezes (ex.: ao clicar em "Continuar").
        """
        messages = body.get("messages") or []
        if not messages or messages[-1].get("role") != "assistant":
            return []
        last = messages[-1]

        urls = []
        urls += self._image_urls_from_files(last.get("files"))
        urls += self._image_urls_from_text(last.get("content"))
        if isinstance(last.get("content"), list):
            for part in last["content"]:
                if isinstance(part, dict):
                    urls += self._image_urls_from_text(part.get("text"))
        urls += self._image_urls_from_output(last.get("output"))

        chat_id = body.get("chat_id") or metadata.get("chat_id")
        message_id = last.get("id") or body.get("id") or metadata.get("message_id")
        urls += self._image_urls_from_files(
            await self._stored_message_files(chat_id, message_id)
        )

        keys = []
        for url in urls:
            key = hashlib.sha256(
                f"{chat_id}:{self._image_identity(url)}".encode("utf-8")
            ).hexdigest()
            if key not in keys:
                keys.append(key)
        return keys

    @staticmethod
    def _image_identity(url: str) -> str:
        """A mesma imagem aparece como id do arquivo, como
        /api/v1/files/<id>/content ou como URL absoluta; todas viram o id."""
        url = url.strip()
        match = FILE_ID.search(url)
        if match:
            return match.group(1)
        if BARE_FILE_ID.match(url):
            return url
        if url.startswith("data:"):
            return hashlib.sha256(url.encode("utf-8")).hexdigest()
        return re.sub(r"^https?://[^/]+", "", url)

    # ------------------------------------------------------------------- HTTP
    def _endpoint(self, path: str) -> str:
        base = (self.valves.api_endpoint or "").strip().rstrip("/")
        if not base or not self.valves.api_key:
            raise MonitorError(self.get_text("not_configured"))
        return f"{base}{path}"

    @staticmethod
    def _user_payload(user: dict) -> dict:
        return {
            key: user.get(key)
            for key in ("id", "email", "name", "role")
            if user.get(key) is not None
        }

    @staticmethod
    def _message_payload(message: dict) -> dict:
        """Só o que o Monitor usa para contar tokens, sem imagens em base64
        (que causavam '413 Request Entity Too Large')."""
        content = message.get("content")
        if isinstance(content, list):
            content = "\n".join(
                part.get("text", "")
                for part in content
                if isinstance(part, dict) and isinstance(part.get("text"), str)
            )
        if not isinstance(content, str):
            content = ""
        payload = {
            "role": message.get("role"),
            "content": DATA_URI.sub("", content),
        }
        usage = message.get("usage") or (message.get("info") or {}).get("usage")
        clean_usage = Filter._clean_usage(usage)
        if clean_usage:
            payload["usage"] = clean_usage
        return payload

    @staticmethod
    def _clean_usage(usage) -> Optional[dict]:
        """Só contagens inteiras e não negativas seguem para o Monitor. O
        corpo do outlet pode vir do navegador, então valores forjados são
        descartados e o Monitor conta os tokens sozinho."""
        if not isinstance(usage, dict):
            return None
        clean = {}
        for key in ("prompt_tokens", "completion_tokens", "input_tokens", "output_tokens"):
            value = usage.get(key)
            if isinstance(value, bool) or not isinstance(value, int):
                continue
            if 0 <= value <= MAX_TOKENS:
                clean[key] = value
        return clean or None

    async def post_monitor(self, path: str, json_data: dict) -> dict:
        url = self._endpoint(path)
        async with AsyncClient(timeout=self.valves.timeout) as client:
            try:
                response = await client.post(
                    url=url,
                    headers={"Authorization": f"Bearer {self.valves.api_key}"},
                    json=_to_jsonable(json_data),
                )
            except Exception as err:
                raise MonitorError(
                    self.get_text("unreachable", url=self.valves.api_endpoint)
                ) from err

        try:
            response_data = response.json()
        except ValueError:
            response_data = {"error": response.text[:300]}

        if response.status_code >= 400 or not response_data.get("success"):
            error = response_data.get("error") or f"HTTP {response.status_code}"
            raise MonitorError(self.get_text("request_failed", error_msg=error))
        return response_data

    # -------------------------------------------------------------------- inlet
    async def inlet(
        self,
        body: dict,
        __metadata__: Optional[dict] = None,
        __user__: Optional[dict] = None,
    ) -> dict:
        __user__ = __user__ or {}
        if __metadata__ is None:
            __metadata__ = {}
        # A instância do Filter é compartilhada entre requisições; o estado
        # de cada requisição fica no __metadata__ (vale para inlet -> outlet).
        __metadata__["_monitor_started_at"] = time.time()
        __metadata__["_monitor_outage"] = False

        # Tira os rodapés do histórico: não vão para o modelo nem para a contagem
        body = self.strip_footer(body)

        try:
            response_data = await self.post_monitor(
                "/api/v1/inlet",
                {
                    "user": self._user_payload(__user__),
                    "body": {"model": body.get("model")},
                },
            )
        except MonitorError as err:
            if self.valves.allow_on_monitor_error:
                logger.warning("usage_monitor: %s", err)
                __metadata__["_monitor_outage"] = True
                return body
            raise

        balance = response_data.get("balance", 0)
        if balance <= 0:
            __metadata__["_monitor_outage"] = True
            raise MonitorError(
                self.get_text("insufficient_balance", balance=self.money(balance, response_data.get("currency")))
            )
        return body

    # ------------------------------------------------------------------- outlet
    async def outlet(
        self,
        body: dict,
        __metadata__: Optional[dict] = None,
        __user__: Optional[dict] = None,
        __event_emitter__: Optional[Callable] = None,
    ) -> dict:
        __user__ = __user__ or {}
        if __metadata__ is None:
            __metadata__ = {}
        user_id = __user__.get("id", "default")

        if __metadata__.get("_monitor_outage", False):
            return body

        try:
            # O Monitor recebe uma cópia sem rodapés, para não inflar a contagem
            # de tokens. O body devolvido ao Open WebUI mantém o histórico intacto.
            clean = self.strip_footer(copy.deepcopy(body))

            image_keys = []
            if self.valves.charge_images:
                image_keys = await self.collect_image_keys(clean, __metadata__)

            response_data = await self.post_monitor(
                "/api/v1/outlet",
                {
                    "user": self._user_payload(__user__),
                    "body": {
                        "model": clean.get("model"),
                        "messages": [
                            self._message_payload(m)
                            for m in clean.get("messages") or []
                            if isinstance(m, dict)
                        ],
                    },
                    "images": {"keys": image_keys},
                },
            )
        except MonitorError as err:
            logger.error("usage_monitor: %s", err)
            if __event_emitter__:
                await __event_emitter__(
                    {"type": "status", "data": {"description": str(err), "done": True}}
                )
            return body

        stats_list = []
        if self.valves.show_tokens:
            stats_list.append(
                self.get_text(
                    "tokens",
                    input=response_data.get("inputTokens", 0),
                    output=response_data.get("outputTokens", 0),
                )
            )
        image_count = response_data.get("imageCount", 0) or 0
        if self.valves.show_images and image_count > 0:
            stats_list.append(self.get_text("images", count=image_count))
        if self.valves.show_cost:
            stats_list.append(
                self.get_text("cost", cost=self.money(
                    response_data.get("totalCost", 0), response_data.get("currency")
                ))
            )
        if self.valves.show_balance:
            stats_list.append(
                self.get_text(
                    "balance", balance=self.money(
                        response_data.get("newBalance", 0),
                        response_data.get("currency"),
                    )
                )
            )
        start_time = __metadata__.get("_monitor_started_at")
        if start_time:
            elapsed = time.time() - start_time
            if self.valves.show_time_spent:
                stats_list.append(
                    self.get_text("time_spent", time=self.format_duration(elapsed))
                )
            if self.valves.show_tokens_per_sec:
                tokens_per_sec = (
                    response_data.get("outputTokens", 0) / elapsed if elapsed > 0 else 0
                )
                stats_list.append(
                    self.get_text("tokens_per_sec", tokens_per_sec=tokens_per_sec)
                )

        stats = SEPARATOR.join(stats_list)

        placed = False
        if self.valves.display_position == "footer" and stats:
            # O outlet edita content + output e devolve o body. (Eventos
            # "message"/"replace" não servem aqui: no modo Native de chamada de
            # funções eles são sobrescritos.)
            placed = self.append_footer(body, self.build_footer(stats))

        # modo "status", ou plano B se não foi possível anexar ao texto
        if not placed and stats and __event_emitter__:
            await __event_emitter__(
                {"type": "status", "data": {"description": stats, "done": True}}
            )

        logger.info("usage_monitor: %s %s", user_id, stats)
        return body
