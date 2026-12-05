# Agent notes

Project-specific context that does not belong in the regenerated `CLAUDE.md`.

## Multiplayer uses an own signaling relay (exception to the stack rule)

The browser-game stack overlay says "no signaling server". **This repo is the
exception**: multiplayer room codes (`RHY-4827`) go through our own small WebSocket
relay on VPS-DE, see [`docs/adr/0001-own-signaling-relay.md`](docs/adr/0001-own-signaling-relay.md)
and the wire contract [`docs/relay-protocol.md`](docs/relay-protocol.md) (#1198).

- Do not remove the relay or `relayclient.js` to "fix" the stack rule.
- Do not replace it with PeerJS, Firebase or any third-party signaling.
- Keep the manual code exchange ("Ohne Server verbinden") visible and working.
- Treat everything the relay delivers as untrusted: it goes through `decodeCode`.
- The relay's code lives in its own repo, not here.

## Game code lives in game.js (#631)

`index.html` is markup, the importmap and one `<script type="module" src="./game.js">`. The game code that used to
be the inline module is in `game.js`, byte for byte (phase 1 of #631). Edit game code there, not in `index.html`.

- An `index.html:N` reference in a comment, spec or plan written before the split, with `N` > K, means
  `game.js:(N - K)`, K = 1102 (index.html as of de447cdd). Old references are not rewritten.
- `git blame -C game.js` follows the lines back into `index.html`.
- Tests that grep the game's text read `tests/source.mjs` (`PAGE_SOURCE`) or both files, never `index.html` alone.
