from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from app.core.config import get_settings

settings = get_settings()

database_url = settings.database_url
if database_url.startswith("mysql://"):
    database_url = database_url.replace("mysql://", "mysql+pymysql://", 1)
connect_args = {"check_same_thread": False} if database_url.startswith("sqlite") else {}
engine_options = {"isolation_level": "READ COMMITTED"} if database_url.startswith("mysql") else {}
if settings.small_host_mode and engine_options:
    # A secure connection is slow to open on a small server, so reuse open ones.
    # The hosted database may close idle connections: check each one before use
    # and replace it after five minutes.
    engine_options.update(pool_pre_ping=True, pool_recycle=300)
if settings.database_ssl_ca and engine_options:
    connect_args.update(ssl_ca=settings.database_ssl_ca, ssl_verify_cert=True, ssl_verify_identity=True)
# The shared topic guard serialises approvals; fresh reads after obtaining that
# lock must see the preceding transaction's allocation on MySQL as well.
engine = create_engine(database_url, connect_args=connect_args, **engine_options)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
