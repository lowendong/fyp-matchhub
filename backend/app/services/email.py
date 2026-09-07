import smtplib
from email.message import EmailMessage
from app.core.config import get_settings

settings = get_settings()


def send_password_reset_code(to_email: str, code: str) -> None:
    subject = "Your FYP Allocation password reset code"

    body = f"""
Hello,

Your password reset verification code is:

{code}

This code will expire in 10 minutes.

If you did not request this, please ignore this email.

FYP Allocation System
"""

    # If SMTP is not configured yet, print the code in terminal for testing.
    if not settings.smtp_username or not settings.smtp_password:
        print("====================================")
        print(f"Password reset code for {to_email}: {code}")
        print("====================================")
        return

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = settings.smtp_from_email or settings.smtp_username
    message["To"] = to_email
    message.set_content(body)

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port) as server:
        server.starttls()
        server.login(settings.smtp_username, settings.smtp_password)
        server.send_message(message)