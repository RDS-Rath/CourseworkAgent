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
        self.s3.delete_object(Bucket="test-briefs", Key=key)
        self.call(409, path)

    def test_invalid_requests(self):
        self.call(401, client="other")
        for invalid in ({"size": 0}, {"size": 10485761}, {"filename": "file.exe"}, {"filename": "../file.txt"}):
            self.call(400, data=dict(self.draft, **invalid))
        self.assertEqual(self.call(200)["assignments"], [])
