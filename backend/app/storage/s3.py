"""S3-compatible storage (AWS, R2, MinIO). boto3 is blocking, so calls run in a thread."""

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from botocore.exceptions import ClientError

from app.core.config import Settings
from app.storage.base import check_key, content_disposition


class S3Storage:
    kind = "s3"

    def __init__(self, settings: Settings, client: Any = None) -> None:
        self.bucket = settings.s3_bucket
        if client is None:
            import boto3
            from botocore.config import Config

            client = boto3.client(
                "s3",
                endpoint_url=settings.s3_endpoint_url,
                region_name=settings.s3_region,
                # Empty, as Compose passes on what is not set, means the same as unset.
                aws_access_key_id=settings.s3_access_key_id or None,
                aws_secret_access_key=settings.s3_secret_access_key or None,
                config=Config(signature_version="s3v4"),
            )
        self.client = client

    async def put(self, key: str, data: bytes, mime: str) -> None:
        await asyncio.to_thread(
            self.client.put_object,
            Bucket=self.bucket,
            Key=check_key(key),
            Body=data,
            ContentType=mime,
        )

    async def put_file(self, key: str, source: Path, mime: str) -> None:
        await asyncio.to_thread(
            self.client.upload_file,
            str(source),
            self.bucket,
            check_key(key),
            ExtraArgs={"ContentType": mime},
        )

    async def stream(
        self, key: str, start: int = 0, end: int | None = None
    ) -> AsyncIterator[bytes]:
        whole = start == 0 and end is None
        wanted = {} if whole else {"Range": f"bytes={start}-{'' if end is None else end}"}
        try:
            response = await asyncio.to_thread(
                self.client.get_object, Bucket=self.bucket, Key=check_key(key), **wanted
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in ("NoSuchKey", "404"):
                raise FileNotFoundError(key) from exc
            raise
        body = response["Body"]
        while chunk := await asyncio.to_thread(body.read, 256 * 1024):
            yield chunk

    async def get(self, key: str) -> bytes:
        def read() -> bytes:
            return self.client.get_object(Bucket=self.bucket, Key=check_key(key))["Body"].read()

        return await asyncio.to_thread(read)

    async def delete(self, key: str) -> None:
        await asyncio.to_thread(self.client.delete_object, Bucket=self.bucket, Key=check_key(key))

    async def signed_url(
        self, key: str, *, mime: str, filename: str, attachment: bool, ttl: int
    ) -> str:
        return await asyncio.to_thread(
            self.client.generate_presigned_url,
            "get_object",
            Params={
                "Bucket": self.bucket,
                "Key": check_key(key),
                "ResponseContentType": mime,
                "ResponseContentDisposition": content_disposition(filename, attachment),
            },
            ExpiresIn=ttl,
        )
