# IDE bridge protocol

Lightspeed opens a local website that a coding IDE, or the IDE web UI, can use to connect to the browser. The bridge listens only on `127.0.0.1`. Pairing tokens and session tokens are created at runtime and are never stored in the repository.

## Companion page

After Connect, Lightspeed serves:

- `GET /ide` — companion page
- `GET /ide.js` — companion page script
- `GET /v1/status` — public connection status, without tokens

The browser opens the companion URL in a tab. An IDE can open the same URL or call the JSON routes directly.

## Handshake

1. The browser starts pairing and shows a short-lived pairing token.
2. The IDE or companion page sends:

```http
POST /v1/handshake
Content-Type: application/json

{
  "protocol": "lightspeed-ide/1",
  "token": "<pairing token>",
  "client": "companion"
}
```

3. A successful handshake returns a session id and session token:

```json
{
  "protocol": "lightspeed-ide/1",
  "sessionId": "<id>",
  "sessionToken": "<token>",
  "expiresAt": 0
}
```

Later requests send `Authorization: Bearer <session token>`.

| Result | Status |
| --- | --- |
| Bad or missing pairing token | 401 |
| Pairing window expired | 408 |
| Handshake requested while not waiting | 409 |
| Unsupported protocol | 400 |

The pairing token is single-use. The default pairing window is 120 seconds.

## Session traffic

`GET /v1/browser` returns the last page context and assistant reply the browser sent.

`POST /v1/ide-context` accepts workspace, file, selection, and notes from the IDE. The browser shows that context in the assistant rail.

`POST /v1/disconnect` ends the session.

| Result | Status |
| --- | --- |
| Bad or missing session token | 401 |
| Session idle timeout | 408 |
| Request while disconnected | 409 |
| Request body timeout | 408 |

The default idle session timeout is 30 minutes. Request bodies must arrive within 8 seconds.

## Browser actions

- Connect starts the local bridge, opens the companion page, and begins pairing.
- Send page and reply publishes the current redacted page context and the last assistant reply.
- Disconnect clears the session on both sides.

Pages never receive Node access. The bridge stays in the main process.
