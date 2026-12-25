"""Cloudflare R2 private object storage helpers using S3-compatible presigned URLs."""

import uuid
import boto3
from botocore.config import Config
from backend.config import get_settings

ALLOWED_CONTENT_TYPES = {
    "image/webp": "webp",
    "image/jpeg": "jpg",
    "image/png": "png",
}


def _get_r2_client():
    settings = get_settings()
    if not settings.r2_configured:
        raise RuntimeError("Cloudflare R2 environment variables are not configured.")

    endpoint_url = f"https://{settings.r2_account_id}.r2.cloudflarestorage.com"
    return boto3.client(
        "s3",
        endpoint_url=endpoint_url,
        aws_access_key_id=settings.r2_access_key_id,
        aws_secret_access_key=settings.r2_secret_access_key,
        region_name="auto",
        config=Config(signature_version="s3v4"),
    )


def generate_presigned_put(recipe_id: int, content_type: str, expires_in: int = 300) -> dict[str, str]:
    """Generate a short-lived presigned PUT URL for direct browser-to-R2 photo uploads."""
    ext = ALLOWED_CONTENT_TYPES.get(content_type)
    if not ext:
        raise ValueError(f"Unsupported image content type: {content_type}")

    settings = get_settings()
    r2_key = f"recipes/{recipe_id}/{uuid.uuid4().hex}.{ext}"
    client = _get_r2_client()
    upload_url = client.generate_presigned_url(
        ClientMethod="put_object",
        Params={
            "Bucket": settings.r2_bucket_name,
            "Key": r2_key,
            "ContentType": content_type,
        },
        ExpiresIn=expires_in,
    )
    return {
        "r2_key": r2_key,
        "upload_url": upload_url,
        "content_type": content_type,
    }


def generate_presigned_get(r2_key: str, expires_in: int = 3600) -> str:
    """Generate a private presigned GET URL so photos are only viewable by the authenticated user."""
    settings = get_settings()
    if not settings.r2_configured:
        return ""
    client = _get_r2_client()
    return client.generate_presigned_url(
        ClientMethod="get_object",
        Params={
            "Bucket": settings.r2_bucket_name,
            "Key": r2_key,
        },
        ExpiresIn=expires_in,
    )


def delete_object(r2_key: str) -> None:
    """Delete an object from Cloudflare R2."""
    settings = get_settings()
    if not settings.r2_configured:
        return
    client = _get_r2_client()
    client.delete_object(Bucket=settings.r2_bucket_name, Key=r2_key)
