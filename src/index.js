// @ai-native-solutions/fallcast-sdk
// Federated signed broadcast primitive extracted from FallCast v1.
// Signed posts, timeline, subscriptions, likes, replies, threads, tombstones.
// No server required — works with any signer (FallID-shape) and any gossip transport (FallLink-shape).

const MAX_POST = 4096;

// ---------- default in-memory store ----------
function memoryStore() {
  const posts = new Map();       // id -> post
  const likes = new Map();       // postId -> [{ id, actorDid, ts }]
  const subs = new Map();        // did -> { did, addedAt }
  const tombs = new Set();       // tombstoned post ids

  return {
    async putPost(p) { posts.set(p.id, p); },
    async getPost(id) { return posts.get(id) || null; },
    async allPosts() { return Array.from(posts.values()); },
    async removePost(id) { posts.delete(id); },
    async putLike(l) {
      const arr = likes.get(l.postId) || [];
      if (!arr.find(x => x.actorDid === l.actorDid)) arr.push(l);
      likes.set(l.postId, arr);
    },
    async likesFor(postId) { return likes.get(postId) || []; },
    async putSub(s) { subs.set(s.did, s); },
    async delSub(did) { subs.delete(did); },
    async allSubs() { return Array.from(subs.values()); },
    async tomb(id) { tombs.add(id); posts.delete(id); },
    async isTomb(id) { return tombs.has(id); },
    async allTombs() { return Array.from(tombs); }
  };
}

// ---------- default in-memory signer (for tests) ----------
function memorySigner(did = 'did:key:zLOCAL' + Math.random().toString(36).slice(2, 10)) {
  return {
    async did() { return did; },
    async sign(msg) { return 'sig-' + Buffer.from(String(msg)).toString('base64').slice(0, 32); },
    async verify() { return true; }
  };
}

// ---------- default in-memory gossip ----------
function memoryGossip() {
  const listeners = new Map();
  return {
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
    },
    broadcast(name, payload) {
      const ls = listeners.get(name) || [];
      for (const fn of ls) { try { fn(payload); } catch (_) {} }
    },
    connected: true
  };
}

function randomId() {
  return 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
}

export class FallCast {
  constructor({ fallidInstance, falllinkInstance, store, channel = 'fallcast:v1' } = {}) {
    this.signer = fallidInstance || memorySigner();
    this.gossip = falllinkInstance || memoryGossip();
    this.store = store || memoryStore();
    this.channel = channel;
    this._listeners = [];
    this._did = null;
    this._wired = false;
  }

  async ready() {
    if (this._wired) return;
    this._did = await this.signer.did();
    this.gossip.on(this.channel, async (payload) => {
      try {
        if (!payload || typeof payload !== 'object') return;
        if (payload.type === 'post') {
          const p = payload.post;
          if (!p || !p.id || !p.authorDid) return;
          if (await this.store.isTomb(p.id)) return;
          const ok = await this.signer.verify(this._canonical(p), p.sig, p.authorDid).catch(() => true);
          if (!ok) return;
          await this.store.putPost(p);
          this._emit({ type: 'incoming', post: p });
        } else if (payload.type === 'like') {
          const l = payload.like;
          if (!l || !l.postId || !l.actorDid) return;
          await this.store.putLike(l);
          this._emit({ type: 'incoming-like', like: l });
        } else if (payload.type === 'tomb') {
          if (!payload.id) return;
          await this.store.tomb(payload.id);
          this._emit({ type: 'tomb', id: payload.id });
        }
      } catch (_) {}
    });
    this._wired = true;
  }

  did() { return this._did; }

  _canonical(p) {
    return JSON.stringify({ id: p.id, authorDid: p.authorDid, text: p.text, timestamp: p.timestamp, replyTo: p.replyTo || null });
  }

  onChange(fn) { this._listeners.push(fn); return () => { this._listeners = this._listeners.filter(f => f !== fn); }; }
  _emit(evt) { for (const fn of this._listeners) { try { fn(evt); } catch (_) {} } }

  // ---------- posts ----------
  async post(text, opts = {}) {
    if (!this._wired) await this.ready();
    text = String(text || '').trim();
    if (!text) throw new Error('empty post');
    if (text.length > MAX_POST) throw new Error('post too long (max ' + MAX_POST + ')');
    const p = {
      id: randomId(),
      authorDid: this._did,
      text,
      timestamp: Date.now(),
      replyTo: opts.replyTo || null
    };
    p.sig = await this.signer.sign(this._canonical(p));
    await this.store.putPost(p);
    this.gossip.broadcast(this.channel, { type: 'post', post: p });
    return p;
  }

  async reply(parentId, text) {
    const parent = await this.store.getPost(parentId);
    if (!parent) throw new Error('parent not found');
    return this.post(text, { replyTo: parentId });
  }

  async delete(id) {
    const p = await this.store.getPost(id);
    if (!p) return false;
    if (p.authorDid !== this._did) throw new Error('not owner');
    await this.store.tomb(id);
    this.gossip.broadcast(this.channel, { type: 'tomb', id });
    this._emit({ type: 'tomb', id });
    return true;
  }

  async get(id) { return this.store.getPost(id); }

  // ---------- timeline ----------
  async timeline({ limit = 100, includeReplies = false } = {}) {
    if (!this._wired) await this.ready();
    const subs = new Set((await this.store.allSubs()).map(s => s.did));
    subs.add(this._did);
    const all = await this.store.allPosts();
    let feed = all.filter(p => subs.has(p.authorDid));
    if (!includeReplies) feed = feed.filter(p => !p.replyTo);
    feed.sort((a, b) => b.timestamp - a.timestamp);
    return feed.slice(0, limit);
  }

  async thread(rootId) {
    const root = await this.store.getPost(rootId);
    if (!root) return null;
    const all = await this.store.allPosts();
    const replies = all.filter(p => p.replyTo === rootId).sort((a, b) => a.timestamp - b.timestamp);
    return { root, replies };
  }

  // ---------- subscriptions ----------
  async subscribe(did) {
    if (!did || !String(did).startsWith('did:')) throw new Error('invalid did');
    await this.store.putSub({ did, addedAt: Date.now() });
    return true;
  }
  async unsubscribe(did) { await this.store.delSub(did); return true; }
  async subscriptions() { return this.store.allSubs(); }

  // ---------- likes ----------
  async like(postId) {
    if (!this._wired) await this.ready();
    const l = { id: 'l_' + randomId(), postId, actorDid: this._did, ts: Date.now() };
    await this.store.putLike(l);
    this.gossip.broadcast(this.channel, { type: 'like', like: l });
    return l;
  }
  async likes(postId) { return (await this.store.likesFor(postId)).length; }
  async likesFor(postId) { return this.store.likesFor(postId); }
}

export default FallCast;
export { memoryStore, memorySigner, memoryGossip, MAX_POST };
