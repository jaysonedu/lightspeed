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

`POST /v1/ide-context` accepts workspace, file, selection, and notes from the IDE. The browser redacts secrets in that context and shows it in the assistant rail. `GET /v1/ide-context` returns the redacted copy.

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
- Ask about IDE context attaches the received context to the next assistant question.
- Disconnect clears the session on both sides.

## IDE context in assistant questions

The assistant receives IDE context only after the user selects **Ask about IDE context**, reviews the preview, and sends a message. The preview can include the current page as well.

- **Redaction.** Quoted and bare assignments to secret-like names, JSON, YAML, XML, and command-line forms, URL credentials, authorization headers, common provider token formats, and private key blocks are replaced with `[redacted]`. Every value is redacted when the file is an env file, and the whole selection is redacted for key files. The hosted API key and bridge tokens are removed too.
- **Limits.** Client 80 characters, workspace 200, file 300, selection 4000, notes 1500, and 6000 for the whole block. The combined prompt context stays within 12000.
- **Untrusted data.** The block is labeled as untrusted and enclosed in markers. Each content line starts with `| `, and control and invisible characters are removed.
- **Review.** The main process keeps the previewed snapshot. If the context changes, the session ends, or a new session starts before sending, the send is refused and the user must refresh or cancel the preview.

Pages never receive Node access. The bridge stays in the main process.
