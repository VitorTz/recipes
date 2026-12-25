"""CLI script to apply backend/schema.sql to the configured NeonDB database."""

from pathlib import Path
from backend.db import get_connection


def main() -> None:
    schema_path = Path(__file__).with_name("schema.sql")
    sql = schema_path.read_text(encoding="utf-8")
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql)
    print("Database schema applied successfully.")


if __name__ == "__main__":
    main()
