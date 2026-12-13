"""Exercise the Lambda contract with signed tokens and emulated AWS resources."""
import base64
import json
import os
import time
import unittest
import uuid
from unittest.mock import patch

import boto3
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from moto import mock_aws

from coursework_agent.entrypoints.http import _dependencies, handler


class UploadFlow(unittest.TestCase):
    def setUp(self):
        self.enterContext(mock_aws())
        self.enterContext(patch.dict(os.environ, AWS_REGION="eu-west-2", USER_POOL_ID="eu-west-2_demo",
                                     CLIENT_ID="web", TABLE_NAME="assignments", BUCKET_NAME="test-briefs"))
        self.addCleanup(_dependencies.cache_clear)
        self.s3 = boto3.client("s3", region_name="eu-west-2")
        self.s3.create_bucket(Bucket="test-briefs", CreateBucketConfiguration={"LocationConstraint": "eu-west-2"})
        boto3.client("dynamodb", region_name="eu-west-2").create_table(
            TableName="assignments",
            KeySchema=[{"AttributeName": "owner", "KeyType": "HASH"}, {"AttributeName": "id", "KeyType": "RANGE"}],
            AttributeDefinitions=[{"AttributeName": name, "AttributeType": "S"} for name in ("owner", "id")],
            BillingMode="PAY_PER_REQUEST",
        )
        self.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public = jwt.algorithms.RSAAlgorithm.to_jwk(self.key.public_key(), as_dict=True)
        self.enterContext(patch.object(jwt.PyJWKClient, "fetch_data",
                                       return_value={"keys": [dict(public, kid="demo", use="sig")]}))
        self.draft = dict(id=str(uuid.uuid4()), title="Algorithms", module="CS", filename="brief.pdf", size=3)
        self.path = "/" + self.draft["id"]

    def call(self, status, path="", data=None, owner="alice", client="web"):
        claims = dict(iss="https://cognito-idp.eu-west-2.amazonaws.com/eu-west-2_demo",
                      exp=int(time.time()) + 60, sub=owner, client_id=client, token_use="access")
        token = jwt.encode(claims, self.key, algorithm="RS256", headers={"kid": "demo"})
        result = handler({
            "headers": {"authorization": "Bearer " + token},
            "requestContext": {"http": {"method": "POST" if data else "GET"}},
            "rawPath": "/v1/assignments" + path,
            "body": json.dumps(data),
        })
        self.assertEqual(result["statusCode"], status, result["body"])
        return json.loads(result["body"])

    def test_resume_and_isolation(self):
        post = self.call(201, data=self.draft)["upload"]
        fields = post["fields"]
        conditions = json.loads(base64.b64decode(fields["policy"]))["conditions"]
        self.assertIn(["content-length-range", 3, 3], conditions)
        self.assertIn({"key": "uploads/alice" + self.path}, conditions)
        self.call(200, data=self.draft)
        self.call(409, data=dict(self.draft, title="Changed"))
        self.assertEqual(self.call(200, self.path)["assignment"]["status"], "pending")
        self.s3.put_object(Bucket="test-briefs", Key=fields["key"], Body=b"abc")
        self.call(404, self.path, owner="bob")
        self.assertEqual(self.call(200, owner="bob")["assignments"], [])
        self.assertEqual(self.call(200, self.path)["assignment"]["status"], "uploaded")
        self.assertEqual(self.call(200)["assignments"][0]["status"], "uploaded")
        self.call(409, data=self.draft)

    def test_brief_access_requires_ownership_and_upload(self):
        content = b"Scope\r\n\r\nSubmit a report by Friday."
        draft = dict(self.draft, filename="brief.md", size=len(content))
        key = self.call(201, data=draft)["upload"]["fields"]["key"]
        path = self.path + "/brief"
        self.call(409, path)
        self.s3.put_object(Bucket="test-briefs", Key=key, Body=content)
        self.call(404, path, owner="bob")
        result = self.call(200, path)
        self.assertEqual(result["lineCount"], 3)
        self.assertEqual(result["findings"][0], {
            "kind": "deadline", "line": 3, "text": "Submit a report by Friday."
        })
        review = result["review"]
        self.assertEqual(review["mode"], "rule-based")
        self.assertEqual(review["context"]["title"], "Algorithms")
        self.assertEqual([r["role"] for r in review["roles"]], ["requirements", "assessment"])
        self.assertIn('"Algorithms" · CS', review["roles"][0]["summary"])
        self.assertIn("No rubric weights or marks found.", review["roles"][1]["missing"])
        self.assertEqual(review["grader"]["grade"], {"status": "ungraded", "reason": "No submission provided", "score": None})
        self.s3.delete_object(Bucket="test-briefs", Key=key)
        self.call(409, path)

    def test_html_brief_upload_and_review(self):
        content = b"<html><body>\n<p>Submit a <b>report</b> by Friday.</p></body></html>"
        for name in ("brief.html", "brief.HTM"):
            draft = dict(self.draft, id=str(uuid.uuid4()), filename=name, size=len(content))
            key = self.call(201, data=draft)["upload"]["fields"]["key"]
            self.s3.put_object(Bucket="test-briefs", Key=key, Body=content)
            result = self.call(200, "/" + draft["id"] + "/brief")
            self.assertEqual(result["lineCount"], 2)
            self.assertEqual(result["findings"][0], {
                "kind": "deadline", "line": 2, "text": "Submit a report by Friday."
            })

    def test_university_is_optional_persisted_and_tenant_scoped(self):
        draft = dict(self.draft, filename="brief.md", size=5, university="  Example University  ")
        created = self.call(201, data=draft)
        self.assertEqual(created["assignment"]["university"], "Example University")
        self.call(200, data=draft)
        self.call(409, data=dict(draft, university="Other University"))
        self.call(409, data={k: v for k, v in draft.items() if k != "university"})
        self.assertEqual(self.call(200, self.path)["assignment"]["university"], "Example University")
        self.assertEqual(self.call(200)["assignments"][0]["university"], "Example University")
        self.assertEqual(self.call(200, owner="bob")["assignments"], [])
        self.call(404, self.path, owner="bob")
        self.s3.put_object(Bucket="test-briefs", Key=created["upload"]["fields"]["key"], Body=b"Hello")
        brief = self.call(200, self.path + "/brief")
        self.assertEqual(brief["context"], {"title": "Algorithms", "module": "CS", "university": "Example University"})
        self.call(404, self.path + "/brief", owner="bob")

    def test_university_absent_or_blank_is_empty(self):
        for value in (None, "", "   "):
            draft = dict(self.draft, id=str(uuid.uuid4()), university=value)
            self.assertEqual(self.call(201, data=draft)["assignment"]["university"], "")
        self.assertEqual(self.call(201, data=dict(self.draft))["assignment"]["university"], "")

    def test_legacy_record_without_university(self):
        legacy = dict(owner="alice", id=self.draft["id"], title="Old", module="CS", filename="old.md",
                      size=5, createdAt="2026-01-01T00:00:00.000Z", status="pending")
        boto3.resource("dynamodb", region_name="eu-west-2").Table("assignments").put_item(Item=legacy)
        self.assertEqual(self.call(200, self.path)["assignment"]["university"], "")
        self.assertEqual(self.call(200)["assignments"][0]["university"], "")
        self.call(200, data=dict(self.draft, title="Old", filename="old.md", size=5))
        self.s3.put_object(Bucket="test-briefs", Key="uploads/alice" + self.path, Body=b"Hello")
        brief = self.call(200, self.path + "/brief")
        self.assertEqual(brief["context"], {"title": "Old", "module": "CS", "university": ""})

    def test_invalid_university(self):
        for invalid in (5, ["x"], "x" * 201, "Bad\x00name"):
            self.call(400, data=dict(self.draft, university=invalid))
        self.assertEqual(self.call(200)["assignments"], [])

    def test_invalid_requests(self):
        self.call(401, client="other")
        for invalid in ({"size": 0}, {"size": 10485761}, {"filename": "file.exe"}, {"filename": "../file.txt"}):
            self.call(400, data=dict(self.draft, **invalid))
        self.assertEqual(self.call(200)["assignments"], [])
