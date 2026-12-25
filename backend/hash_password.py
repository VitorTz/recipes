"""Generate a PBKDF2-SHA256 password hash for ADMIN_PASSWORD_HASH."""

import getpass
from backend.auth import hash_password


def main() -> None:
    password = getpass.getpass("Enter your admin password: ")
    confirm = getpass.getpass("Confirm password: ")
    if not password:
        raise SystemExit("Password cannot be empty.")
    if password != confirm:
        raise SystemExit("Passwords do not match.")
    print("\nAdd this to your .env and Vercel Environment Variables:\n")
    print(f"ADMIN_PASSWORD_HASH={hash_password(password)}")


if __name__ == "__main__":
    main()
