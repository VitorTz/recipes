"""PostgreSQL (NeonDB) connection and query helpers using psycopg2.

Every returned row is explicitly cast from RealDictRow to a standard Python dict.
"""

from contextlib import contextmanager
from typing import Any, Iterator, Optional, Sequence
import psycopg2
from psycopg2.extras import RealDictCursor
from backend.config import get_settings


@contextmanager
def get_connection() -> Iterator[Any]:
    """Open a short-lived NeonDB connection suitable for serverless execution."""
    settings = get_settings()
    if not settings.database_url:
        raise RuntimeError("DATABASE_URL environment variable is not configured.")

    conn = psycopg2.connect(settings.database_url, cursor_factory=RealDictCursor)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def execute_query(
    sql: str,
    params: Optional[Sequence[Any]] = None,
    *,
    conn: Any = None,
) -> list[dict[str, Any]]:
    """Execute a query returning all rows cast to standard Python dicts."""
    if conn is not None:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall() if cur.description else []
            return [dict(row) for row in rows]

    with get_connection() as managed_conn:
        with managed_conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall() if cur.description else []
            return [dict(row) for row in rows]


def fetch_one(
    sql: str,
    params: Optional[Sequence[Any]] = None,
    *,
    conn: Any = None,
) -> Optional[dict[str, Any]]:
    """Execute a query returning a single row cast to a standard Python dict."""
    if conn is not None:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            row = cur.fetchone() if cur.description else None
            return dict(row) if row is not None else None

    with get_connection() as managed_conn:
        with managed_conn.cursor() as cur:
            cur.execute(sql, params)
            row = cur.fetchone() if cur.description else None
            return dict(row) if row is not None else None


def execute_non_query(
    sql: str,
    params: Optional[Sequence[Any]] = None,
    *,
    conn: Any = None,
) -> int:
    """Execute an INSERT, UPDATE, or DELETE statement and return affected row count."""
    if conn is not None:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.rowcount

    with get_connection() as managed_conn:
        with managed_conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.rowcount
