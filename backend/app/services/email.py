import smtplib
import ssl
from email.message import EmailMessage
from app.core.config import get_settings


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

    if not settings.smtp_username or not settings.smtp_password:
        if settings.environment == "development":
            print(f"Development password reset code for {to_email}: {code}")
            return
        raise RuntimeError("SMTP is required to send password reset codes.")

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = settings.smtp_from_email or settings.smtp_username
    message["To"] = to_email
    message.set_content(body)

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
        server.starttls(context=ssl.create_default_context())
        server.login(settings.smtp_username, settings.smtp_password)
        server.send_message(message)
