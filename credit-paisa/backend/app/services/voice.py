"""Optional server-side speech for Indian languages (Sarvam AI).

The app first uses the phone's own speech recognition and text-to-speech. When
SARVAM_API_KEY is set, the app can also send recorded audio here (better for
noisy shops, low-end phones and mixed Hinglish speech) and fetch natural Indian
voices for Saathi's replies. Model names are configurable because they change
often; check https://docs.sarvam.ai before going live.
"""

from __future__ import annotations

import base64
from dataclasses import dataclass

import httpx

from ..config import settings
from ..i18n import LANGUAGES


class VoiceError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.message = message
        self.status = status


@dataclass
class Transcript:
    text: str
    language: str | None


def available() -> dict[str, bool]:
    on = bool(settings.sarvam_api_key)
    return {"server_stt": on, "server_tts": on}


def speech_code(lang: str | None) -> str:
    return LANGUAGES.get(lang or "", {}).get("speech", "unknown")


def lang_from_speech_code(code: str | None) -> str | None:
    for key, meta in LANGUAGES.items():
        if meta["speech"] == code:
            return key
    return None


async def transcribe(audio: bytes, filename: str, content_type: str, language: str | None) -> Transcript:
    if not settings.sarvam_api_key:
        raise VoiceError("Server speech recognition is not configured", 501)
    if len(audio) > 10 * 1024 * 1024:
        raise VoiceError("Audio is too long", 413)
    files = {"file": (filename or "speech.m4a", audio, content_type or "audio/mp4")}
    data = {"model": settings.sarvam_stt_model, "language_code": speech_code(language)}
    try:
        async with httpx.AsyncClient(base_url=settings.sarvam_base_url, timeout=30) as client:
            r = await client.post("/speech-to-text", files=files, data=data,
                                  headers={"api-subscription-key": settings.sarvam_api_key})
    except httpx.HTTPError as e:
        raise VoiceError(f"Speech service unreachable: {type(e).__name__}") from e
    if r.status_code >= 400:
        raise VoiceError(f"Speech service error {r.status_code}")
    body = r.json()
    return Transcript(text=(body.get("transcript") or "").strip(), language=lang_from_speech_code(body.get("language_code")))


async def synthesize(text: str, language: str | None) -> tuple[bytes, str]:
    if not settings.sarvam_api_key:
        raise VoiceError("Server text-to-speech is not configured", 501)
    payload = {
        "text": text[:1500],
        "target_language_code": speech_code(language) if language in LANGUAGES else "hi-IN",
        "speaker": settings.sarvam_tts_speaker,
        "model": settings.sarvam_tts_model,
        "pace": 0.95,
    }
    try:
        async with httpx.AsyncClient(base_url=settings.sarvam_base_url, timeout=30) as client:
            r = await client.post("/text-to-speech", json=payload,
                                  headers={"api-subscription-key": settings.sarvam_api_key})
    except httpx.HTTPError as e:
        raise VoiceError(f"Speech service unreachable: {type(e).__name__}") from e
    if r.status_code >= 400:
        raise VoiceError(f"Speech service error {r.status_code}")
    audios = r.json().get("audios") or []
    if not audios:
        raise VoiceError("Speech service returned no audio")
    return base64.b64decode(audios[0]), "audio/wav"
