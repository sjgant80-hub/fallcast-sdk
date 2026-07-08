# @ai-native-solutions/fallcast-sdk

Federated signed broadcast primitive. Signed posts, timeline, subscriptions, likes, replies, threads, tombstones. Server-optional — bring your own signer and gossip transport.

## Install

```bash
npm install @ai-native-solutions/fallcast-sdk
```

## Quickstart

```js
import FallCast from '@ai-native-solutions/fallcast-sdk';

const cast = new FallCast();
await cast.ready();

const p = await cast.post('hello mesh');
const feed = await cast.timeline();
console.log(feed);
```

## Bring your own signer / gossip

Any object matching the FallID / FallLink shape works:

```js
const cast = new FallCast({
  fallidInstance: {
    async did() { return 'did:key:z...'; },
    async sign(msg) { return '...'; },
    async verify(msg, sig, did) { return true; }
  },
  falllinkInstance: {
    on(name, fn) { /* ... */ },
    broadcast(name, payload) { /* ... */ },
    connected: true
  }
});
```

## API

| Method | Purpose |
|---|---|
| `post(text, { replyTo? })` | Sign and broadcast a post |
| `reply(parentId, text)` | Reply to a post |
| `delete(id)` | Tombstone your own post |
| `timeline({ limit, includeReplies })` | Get the feed |
| `thread(rootId)` | Get a post and its replies |
| `subscribe(did)` / `unsubscribe(did)` / `subscriptions()` | Follow list |
| `like(postId)` / `likes(postId)` / `likesFor(postId)` | Likes |
| `onChange(fn)` | Subscribe to `incoming` / `incoming-like` / `tomb` events |

Max post size: 4096 chars. Every post carries `id`, `authorDid`, `text`, `timestamp`, `replyTo`, `sig`.

## Playground

Open `docs/index.html` locally or visit the Pages deploy for a live playground.

## License

MIT — AI-Native Solutions.
