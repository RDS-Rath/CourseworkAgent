from __future__ import annotations

import base64
import binascii
import json
import logging
import os
import re
from functools import lru_cache
from typing import Any

from coursework_agent.adapters.cognito import CognitoTokenVerifier
from coursework_agent.adapters.dynamodb import DynamoAssignmentRepository
from coursework_agent.adapters.s3 import S3UploadStorage
from coursework_agent.application.assignments import AssignmentService
from coursework_agent.application.errors import ConflictError, NotFoundError, UnauthorizedError
from coursework_agent.application.ports import TokenVerifier
from coursework_agent.domain.errors import ValidationError

logger = logging.getLogger()
logger.setLevel(logging.INFO)

MAX_BODY_BYTES = 16 * 1024
_ITEM_PATH = re.compile(r"^/v1/assignments/([^/]+)(/brief)?$")


class HttpError(Exception):
    def __init__(self, status: int, message: str) -> None:
        self.status = status
        self.message = message


@lru_cache(maxsize=1)
def _dependencies() -> tuple[TokenVerifier, AssignmentService]:
    region = os.environ["AWS_REGION"]
    verifier = CognitoTokenVerifier(region, os.environ["USER_POOL_ID"], os.environ["CLIENT_ID"])
    service = AssignmentService(
        DynamoAssignmentRepository(os.environ["TABLE_NAME"], region),
        S3UploadStorage(os.environ["BUCKET_NAME"], region),
    )
    return verifier, service


def _response(status: int, body: dict[str, Any]) -> dict[str, Any]:
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json", "cache-control": "no-store"},
        "body": json.dumps(body),
    }


def _bearer(event: dict[str, Any]) -> str:
    header = (event.get("headers") or {}).get("authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise UnauthorizedError("missing bearer token")
    return token.strip()


def _json_body(event: dict[str, Any]) -> Any:
    raw = event.get("body") or ""
    if event.get("isBase64Encoded"):
        try:
            raw = base64.b64decode(raw, validate=True).decode("utf-8")
        except (binascii.Error, UnicodeDecodeError) as error:
            raise ValidationError("body is not valid UTF-8") from error
    if len(raw.encode("utf-8")) > MAX_BODY_BYTES:
        raise HttpError(413, "body too large")
    try:
        return json.loads(raw)
    except json.JSONDecodeError as error:
        raise ValidationError("body must be valid JSON") from error


def _route(event: dict[str, Any]) -> dict[str, Any]:
    http = event.get("requestContext", {}).get("http", {})
    method = http.get("method", "").upper()
    path = (event.get("rawPath") or http.get("path") or "").rstrip("/") or "/"
    item = _ITEM_PATH.match(path)
    if path != "/v1/assignments" and not item:
        raise NotFoundError("not found")
    allowed = ("GET", "POST") if path == "/v1/assignments" else ("GET",)
    if method not in allowed:
        raise HttpError(405, "method not allowed")

    verifier, service = _dependencies()
    owner = verifier.verify(_bearer(event))

    if item:
        if item.group(2):
            return _response(200, service.get_brief(owner, item.group(1)))
        return _response(200, {"assignment": service.get_assignment(owner, item.group(1)).to_dict()})
    if method == "GET":
        return _response(200, {"assignments": [a.to_dict() for a in service.list_assignments(owner)]})
    assignment, upload, created = service.create_assignment(owner, _json_body(event))
    return _response(201 if created else 200, {"assignment": assignment.to_dict(), "upload": upload})


def handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    try:
        return _route(event)
    except HttpError as error:
        return _response(error.status, {"error": error.message})
    except UnauthorizedError as error:
        return _response(401, {"error": str(error)})
    except ValidationError as error:
        return _response(400, {"error": str(error)})
    except NotFoundError as error:
        return _response(404, {"error": str(error)})
    except ConflictError as error:
        return _response(409, {"error": str(error)})
    except Exception as error:
        logger.error("unhandled error: %s", type(error).__name__)
        return _response(500, {"error": "internal server error"})
