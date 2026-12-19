"""Create a managed staff account from the backend environment."""

import argparse
from getpass import getpass

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.config import get_settings
from app.db import SessionLocal
from app.models.user import User, UserRole
from app.schemas.auth import UserCreate
from app.seed import DEMO_PASSWORDS
from app.services.security import hash_password


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("email")
    parser.add_argument("--role", required=True, choices=["lecturer", "coordinator", "admin"])
    parser.add_argument("--first-name", required=True)
    parser.add_argument("--last-name", required=True)
    args = parser.parse_args()
    settings = get_settings()
    settings.validate_deployment()
    if args.email.strip().lower() in DEMO_PASSWORDS:
        parser.error("Choose a staff email other than one of the built-in demo emails.")

    password = getpass("Password: ")
    if password != getpass("Confirm password: "):
        parser.error("The passwords do not match.")
    try:
        account = UserCreate(
            email=args.email.strip(),
            first_name=args.first_name.strip(),
            last_name=args.last_name.strip(),
            role=UserRole(args.role),
            password=password,
        )
    except ValidationError as error:
        field = error.errors(include_input=False)[0]
        parser.error(f"{field['loc'][0]}: {field['msg']}")

    email = account.email.lower()
    with SessionLocal() as db:
        if db.scalar(select(User.id).where(User.email == email)) is not None:
            parser.error("An account already uses that email. The existing account was not changed.")
        db.add(User(
            first_name=account.first_name,
            last_name=account.last_name,
            email=email,
            role=account.role,
            password_hash=hash_password(account.password),
        ))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            if db.scalar(select(User.id).where(User.email == email)) is not None:
                parser.error("An account already uses that email. The existing account was not changed.")
            raise
    print(f"Created {args.role} account for {email}.")


if __name__ == "__main__":
    main()
