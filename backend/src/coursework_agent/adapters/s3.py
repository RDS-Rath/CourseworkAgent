from __future__ import annotations

from typing import Any

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from coursework_agent.domain.assignments import Assignment

UPLOAD_EXPIRES_SECONDS = 300


def object_key(owner: str, assignment_id: str) -> str:
    return f"uploads/{owner}/{assignment_id}"


class S3UploadStorage:
    def __init__(self, bucket: str, region: str | None = None) -> None:
        self._bucket = bucket
        self._client = boto3.client(
            "s3", region_name=region, config=Config(signature_version="s3v4"),
            endpoint_url=f"https://s3.{region}.amazonaws.com" if region else None,
        )

    def create_upload(self, owner: str, assignment: Assignment) -> dict[str, Any]:
        key = object_key(owner, assignment.id)
        post = self._client.generate_presigned_post(
            Bucket=self._bucket,
            Key=key,
            Conditions=[
                ["content-length-range", assignment.size, assignment.size],
            ],
            ExpiresIn=UPLOAD_EXPIRES_SECONDS,
        )
        return {"url": post["url"], "fields": post["fields"]}

    def object_size(self, owner: str, assignment_id: str) -> int | None:
        try:
            head = self._client.head_object(Bucket=self._bucket, Key=object_key(owner, assignment_id))
        except ClientError as error:
            if error.response.get("Error", {}).get("Code") in {"404", "NoSuchKey", "NotFound"}:
                return None
            raise
        return int(head["ContentLength"])
