import hashlib
import hmac
import secrets
import smtplib
import ssl
from datetime import datetime, timedelta
from email.message import EmailMessage
from fastapi import HTTPException
from sqlalchemy import func
from app.core.config import get_settings
from app.models.collaborator_request import CollaboratorEmailVerification
from app.models.user import User
from app.services.collaborator_tracking import approved_requests


def digest_code(email, code):
    return hmac.new(get_settings().secret_key.encode(), f'{email}:{code}'.encode(), hashlib.sha256).hexdigest()


def send_registration_code(email, code):
    settings = get_settings()
    if not settings.smtp_username or not settings.smtp_password:
        raise RuntimeError('Email delivery is not configured.')
    message = EmailMessage()
    message['Subject'] = 'FYP MatchHub collaborator registration code'
    message['From'] = settings.smtp_from_email or settings.smtp_username
    message['To'] = email
    message.set_content(f'Your collaborator registration code is {code}. It expires in 10 minutes. Use it to register with this email and choose your own password. If you did not request this code, ignore this email.')
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
        server.starttls(context=ssl.create_default_context())
        server.login(settings.smtp_username, settings.smtp_password)
        server.send_message(message)


def issue_code(db, email):
    email = str(email).strip().lower()
    if not approved_requests(db, email).first():
        raise HTTPException(403, 'This email has not been approved as a collaborator.')
    if db.query(User).filter(func.lower(User.email) == email).first():
        raise HTTPException(409, 'This email already has an account. Sign in with your existing role and password.')
    row = db.query(CollaboratorEmailVerification).filter_by(email=email).with_for_update().first()
    now = datetime.utcnow()
    if row and row.sent_at > now - timedelta(seconds=60):
        raise HTTPException(429, 'Please wait one minute before requesting another code.')
    code = f'{secrets.randbelow(1000000):06d}'
    if not row:
        row = CollaboratorEmailVerification(email=email)
        db.add(row)
    row.code_hash = digest_code(email, code)
    row.expires_at = now + timedelta(minutes=10)
    row.sent_at = now
    row.attempts = 0
    try:
        db.flush()
        send_registration_code(email, code)
        db.commit()
    except Exception as exc:
        db.rollback()
        raise HTTPException(503, 'Unable to send the verification email. Please try again later.') from exc
    return {'message': 'Verification code sent. Check your inbox and spam folder.'}


def verify_registration(db, email, code):
    email = str(email).lower()
    if not approved_requests(db, email).with_for_update().first():
        raise HTTPException(403, 'This email has not been approved as a collaborator.')
    row = db.query(CollaboratorEmailVerification).filter_by(email=email).with_for_update().first()
    if not row or row.expires_at <= datetime.utcnow() or row.attempts >= 5:
        raise HTTPException(400, 'Request a new email verification code.')
    if not code or not hmac.compare_digest(row.code_hash, digest_code(email, code)):
        row.attempts += 1
        db.commit()
        raise HTTPException(400, 'Incorrect email verification code.')
    db.delete(row)

