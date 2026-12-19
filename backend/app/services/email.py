import smtplib
import ssl
from email.message import EmailMessage
from html import escape

import httpx

from app.core.config import Settings, get_settings


def email_delivery_configured(settings: Settings) -> bool:
    return bool(
        (settings.brevo_api_key and settings.brevo_from_email)
        or (settings.smtp_username and settings.smtp_password)
    )


def send_account_email(settings: Settings, to_email: str, subject: str, body: str) -> None:
    if settings.brevo_api_key and settings.brevo_from_email:
        response = httpx.post(
            "https://api.brevo.com/v3/smtp/email",
            headers={"api-key": settings.brevo_api_key},
            json={
                "sender": {"email": settings.brevo_from_email, "name": "FYP MatchHub"},
                "to": [{"email": to_email}],
                "subject": subject,
                "textContent": body,
                "htmlContent": "<p>" + escape(body).replace("\n", "<br>") + "</p>",
            },
            timeout=15,
        )
        response.raise_for_status()
        return

    if not settings.smtp_username or not settings.smtp_password:
        raise RuntimeError("Email delivery is not configured.")

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = settings.smtp_from_email or settings.smtp_username
    message["To"] = to_email
    message.set_content(body)

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
        server.starttls(context=ssl.create_default_context())
        server.login(settings.smtp_username, settings.smtp_password)
        server.send_message(message)


def send_password_reset_code(to_email: str, code: str) -> None:
    settings = get_settings()
    subject = "Your FYP Allocation password reset code"

    body = f"""
Hello,

Your password reset verification code is:

{code}

This code will expire in 10 minutes.

If you did not request this, please ignore this email.

FYP Allocation System
"""

    if settings.environment == "development" and not email_delivery_configured(settings):
        print(f"Development password reset code for {to_email}: {code}")
        return
    send_account_email(settings, to_email, subject, body)
