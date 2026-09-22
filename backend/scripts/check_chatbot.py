"""Read-only provider diagnostics; run from backend with a configured .env.

Lists models, without generating content. Error output redacts API keys.
"""
import json
from pathlib import Path
import re
import sys
from fastapi import HTTPException
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.core.config import get_settings
from app.services.chatbot import configuration_status
from app.services import chatbot


def main():
    settings = get_settings()
    state = configuration_status(settings)
    print(state["message"])
    if not state["ready"]:
        return 1
    key = (settings.chatbot_gemini_api_key or settings.gemini_api_key).strip()

    def provider_error(error):
        data = json.loads(error.read()).get("error", {})
        message = str(data.get("message", "Request rejected")).replace(key, "[REDACTED]")
        message = re.sub(r"AIza[0-9A-Za-z_-]+", "[REDACTED]", message)
        print("Provider error:", error.code, data.get("status", ""), message)

    if "--smoke" in sys.argv:
        # Explicit opt-in to one generation request, using only synthetic context.
        def diagnostic_transport(*args, **kwargs):
            try:
                return urlopen(*args, **kwargs)
            except HTTPError as error:
                provider_error(error)
                raise
        chatbot.urlopen = diagnostic_transport
        try:
            print(chatbot.generate_answer(settings, "How many approved FYP titles must I rank? Answer in one sentence.", {"saved_rankings": [], "confirmed_allocation": None}, []))
            return 0
        except HTTPException as error:
            print(error.detail)
            return 1
    request = Request("https://generativelanguage.googleapis.com/v1beta/models", headers={"x-goog-api-key": key})
    try:
        with urlopen(request, timeout=20) as response:
            result = json.load(response)
        names = [model["name"] for model in result.get("models", []) if "generateContent" in model.get("supportedGenerationMethods", [])]
        print("Available text models:", ", ".join(names))
        print("Configured model available:", "models/" + settings.chatbot_model in names)
        return 0
    except HTTPError as error:
        provider_error(error)
        return 1
    except (URLError, TimeoutError, OSError, ValueError):
        print("Could not reach Gemini or read its response.")
        return 1


if __name__ == "__main__":
    sys.exit(main())
