"""Local and private S3-compatible storage for files managed by the app."""

import logging
from contextlib import closing
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote

from fastapi import HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from starlette.background import BackgroundTask

from app.core.config import get_settings


logger = logging.getLogger(__name__)
UPLOAD_AREAS = frozenset({"student_documents", "profile_pictures", "message_attachments", "coordinator_files"})


def upload_key(reference: str, area: str) -> str:
    """Map stored Windows, Linux or relative paths to the same bucket key."""
    if area not in UPLOAD_AREAS:
        raise ValueError("Unknown upload area")
    prefix = f"/uploads/{area}/"
    normalized = "/" + reference.replace("\\", "/").lstrip("/")
    _, found, suffix = normalized.partition(prefix)
    if not found or any(part in ("", ".", "..") for part in suffix.split("/")) or "\x00" in suffix:
        raise ValueError("Invalid upload path")
    return f"uploads/{area}/{suffix}"


@lru_cache(maxsize=1)
def bucket_client():
    import boto3
    from botocore.config import Config

    settings = get_settings()
    return boto3.client(
        "s3",
        endpoint_url=settings.upload_bucket_endpoint,
        region_name=settings.upload_bucket_region,
        aws_access_key_id=settings.upload_bucket_access_key_id,
        aws_secret_access_key=settings.upload_bucket_secret_access_key,
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": settings.upload_bucket_addressing_style},
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
            connect_timeout=5,
            read_timeout=20,
            retries={"max_attempts": 2, "mode": "standard"},
        ),
    )


def bucket_call(operation: str, key: str, **options):
    from botocore.exceptions import BotoCoreError, ClientError

    try:
        return getattr(bucket_client(), operation)(Bucket=get_settings().upload_bucket, Key=key, **options)
    except ClientError as exc:
        status = exc.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
        if status == 404 or exc.response.get("Error", {}).get("Code") in {"NoSuchKey", "NotFound", "404"}:
            raise FileNotFoundError("Uploaded file is missing") from exc
        logger.warning("Bucket %s failed with status %s", operation, status)
        raise HTTPException(503, "File storage is temporarily unavailable.") from exc
    except BotoCoreError as exc:
        logger.warning("Bucket %s failed: %s", operation, type(exc).__name__)
        raise HTTPException(503, "File storage is temporarily unavailable.") from exc


def store_upload(path: Path, area: str, data: bytes, *, content_type: str | None = None) -> str:
    if get_settings().upload_bucket:
        key = upload_key(str(path), area)
        bucket_call("put_object", key, Body=data, ContentType=content_type or "application/octet-stream")
        return key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return str(path)


def delete_upload(reference: str, area: str, root: Path) -> None:
    if get_settings().upload_bucket:
        bucket_call("delete_object", upload_key(reference, area))
        return
    path = Path(reference).resolve()
    if not path.is_relative_to(root.resolve()):
        raise ValueError("Upload is outside its storage directory")
    path.unlink(missing_ok=True)


def discard_upload(reference: str | None, area: str, root: Path) -> None:
    """Delete an object after commit or discard a new object after rollback."""
    if not reference:
        return
    try:
        delete_upload(reference, area, root)
    except (OSError, ValueError, HTTPException):
        logger.warning("Could not remove an upload from %s", area)


def read_upload(reference: str, area: str) -> bytes:
    if get_settings().upload_bucket:
        from botocore.exceptions import BotoCoreError

        try:
            with closing(bucket_call("get_object", upload_key(reference, area))["Body"]) as body:
                return body.read()
        except BotoCoreError as exc:
            logger.warning("Bucket download failed: %s", type(exc).__name__)
            raise HTTPException(503, "File storage is temporarily unavailable.") from exc
    return Path(reference).read_bytes()


def upload_response(
    reference: str, area: str, *, media_type: str, filename: str | None = None, disposition: str = "attachment",
    headers: dict[str, str] | None = None, missing_detail: str = "Uploaded file no longer exists on server.",
):
    try:
        if not get_settings().upload_bucket:
            path = Path(reference)
            if not path.is_file():
                raise FileNotFoundError
            return FileResponse(reference, media_type=media_type, filename=filename, content_disposition_type=disposition,
                                headers=headers)
        stored = bucket_call("get_object", upload_key(reference, area))
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(404, missing_detail) from exc

    response_headers = dict(headers or {})
    if filename:
        response_headers["Content-Disposition"] = f"{disposition}; filename*=UTF-8''{quote(filename, safe='')}"
    if "ContentLength" in stored:
        response_headers["Content-Length"] = str(stored["ContentLength"])

    body = stored["Body"]
    return StreamingResponse(
        body.iter_chunks(chunk_size=64 * 1024), media_type=media_type, headers=response_headers,
        background=BackgroundTask(body.close),
    )
