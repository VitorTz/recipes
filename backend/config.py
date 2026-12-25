"""Environment configuration for NeonDB, single-user auth, and Cloudflare R2."""

from dataclasses import dataclass
import os
from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class Settings:
    database_url: str
    admin_username: str
    admin_password_hash: str
    session_secret: str
    session_ttl_days: int
    cookie_secure: bool
    r2_account_id: str
    r2_access_key_id: str
    r2_secret_access_key: str
    r2_bucket_name: str

    @property
    def r2_configured(self) -> bool:
        return bool(
            self.r2_account_id
            and self.r2_access_key_id
            and self.r2_secret_access_key
            and self.r2_bucket_name
        )


def get_settings() -> Settings:
    """Load runtime configuration from environment variables."""
    is_vercel = os.getenv("VERCEL") == "1"
    cookie_secure_env = os.getenv("COOKIE_SECURE", "").strip().lower()
    if cookie_secure_env in ("true", "1", "yes"):
        cookie_secure = True
    elif cookie_secure_env in ("false", "0", "no"):
        cookie_secure = False
    else:
        cookie_secure = is_vercel

    return Settings(
        database_url=os.getenv("DATABASE_URL", "").strip(),
        admin_username=os.getenv("ADMIN_USERNAME", "").strip(),
        admin_password_hash=os.getenv("ADMIN_PASSWORD_HASH", "").strip(),
        session_secret=os.getenv("SESSION_SECRET", "").strip(),
        session_ttl_days=int(os.getenv("SESSION_TTL_DAYS", "30")),
        cookie_secure=cookie_secure,
        r2_account_id=os.getenv("R2_ACCOUNT_ID", "").strip(),
        r2_access_key_id=os.getenv("R2_ACCESS_KEY_ID", "").strip(),
        r2_secret_access_key=os.getenv("R2_SECRET_ACCESS_KEY", "").strip(),
        r2_bucket_name=os.getenv("R2_BUCKET_NAME", "").strip(),
    )
