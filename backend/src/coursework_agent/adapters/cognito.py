from __future__ import annotations

import jwt
from jwt import PyJWKClient

from coursework_agent.application.errors import UnauthorizedError


class CognitoTokenVerifier:
    def __init__(self, region: str, user_pool_id: str, client_id: str) -> None:
        self._issuer = f"https://cognito-idp.{region}.amazonaws.com/{user_pool_id}"
        self._client_id = client_id
        self._jwks = PyJWKClient(f"{self._issuer}/.well-known/jwks.json", cache_keys=True, lifespan=3600)

    def verify(self, token: str) -> str:
        try:
            key = self._jwks.get_signing_key_from_jwt(token)
            claims = jwt.decode(
                token,
                key.key,
                algorithms=["RS256"],
                issuer=self._issuer,
                options={"require": ["exp", "iss", "sub", "token_use", "client_id"], "verify_aud": False},
                leeway=5,
            )
        except jwt.PyJWTError as error:
            raise UnauthorizedError("invalid token") from error
        if claims.get("token_use") != "access" or claims.get("client_id") != self._client_id:
            raise UnauthorizedError("invalid token")
        subject = claims.get("sub")
        if not isinstance(subject, str) or not subject:
            raise UnauthorizedError("invalid token")
        return subject
