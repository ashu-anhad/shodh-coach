from functools import lru_cache
from typing import Any

import boto3
from botocore.config import Config

from app.core.config import settings


@lru_cache
def get_s3_client() -> Any:
    """S3 client: MinIO when `S3_ENDPOINT_URL` is set (path-style), real AWS S3 otherwise.

    Credentials come from the standard AWS chain (`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`
    locally, the instance or task role on AWS).
    """
    if settings.S3_ENDPOINT_URL:
        return boto3.client(
            "s3",
            endpoint_url=settings.S3_ENDPOINT_URL,
            region_name=settings.AWS_REGION,
            config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
        )
    return boto3.client(
        "s3", region_name=settings.AWS_REGION, config=Config(signature_version="s3v4")
    )
