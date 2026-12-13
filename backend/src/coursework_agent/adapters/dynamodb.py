from __future__ import annotations

from typing import Any

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from coursework_agent.domain.assignments import Assignment


def _to_assignment(item: dict[str, Any]) -> Assignment:
    return Assignment(
        id=item["id"],
        title=item["title"],
        module=item["module"],
        filename=item["filename"],
        size=int(item["size"]),
        createdAt=item["createdAt"],
        status=item["status"],
        university=item.get("university", ""),
    )


def _conditional_failed(error: ClientError) -> bool:
    return error.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException"


class DynamoAssignmentRepository:
    def __init__(self, table_name: str, region: str | None = None) -> None:
        self._table = boto3.resource("dynamodb", region_name=region).Table(table_name)

    def get(self, owner: str, assignment_id: str) -> Assignment | None:
        item = self._table.get_item(Key={"owner": owner, "id": assignment_id}, ConsistentRead=True).get("Item")
        return _to_assignment(item) if item else None

    def list(self, owner: str) -> list[Assignment]:
        items: list[dict[str, Any]] = []
        kwargs: dict[str, Any] = {"KeyConditionExpression": Key("owner").eq(owner), "ConsistentRead": True}
        while True:
            page = self._table.query(**kwargs)
            items.extend(page.get("Items", []))
            if "LastEvaluatedKey" not in page:
                return [_to_assignment(i) for i in items]
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    def create(self, owner: str, assignment: Assignment) -> bool:
        try:
            self._table.put_item(
                Item={"owner": owner, **{k: v for k, v in assignment.to_dict().items() if k != "university" or v}},
                ConditionExpression="attribute_not_exists(#id)",
                ExpressionAttributeNames={"#id": "id"},
            )
        except ClientError as error:
            if _conditional_failed(error):
                return False
            raise
        return True

    def mark_uploaded(self, owner: str, assignment_id: str) -> bool:
        try:
            self._table.update_item(
                Key={"owner": owner, "id": assignment_id},
                UpdateExpression="SET #s = :uploaded",
                ConditionExpression="#s = :pending",
                ExpressionAttributeNames={"#s": "status"},
                ExpressionAttributeValues={":uploaded": "uploaded", ":pending": "pending"},
            )
        except ClientError as error:
            if _conditional_failed(error):
                return False
            raise
        return True
