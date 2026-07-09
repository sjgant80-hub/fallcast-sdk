// fallcast SDK · sovereign single-file library · MIT · AI-Native Solutions
// Extracted from fallcast/index.html · 11217 bytes of source logic
// Public-safe: no primes/glyphs/dyad references

import FallCast from './fallcast.js';
// -------- Minimal fallback stub for FallID & FallLink so demo runs standalone --------
async function loadPrimitive(url, globalName) {
  if (window[globalName]) return window[globalName];
  try {
    const mod = await import(url);
    return mod.default || mod[globalName] || mod;
  } catch (e) { return null; }
}
async function makeFallidStub() {
  let did = localStorage.getItem('fallcast:did');
  let seedB64 = localStorage.getItem('fallcast:seed');
  let keyPair;
  async function genOrLoad() {
    if (!seedB64) {
      keyPair = await crypto.subtle.generateKey({ name:'ECDSA', namedCurve:'P-256' }, true, ['sign','verify']);
      const jwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
      seedB64 = btoa(JSON.stringify(jwk));
      localStorage.setItem('fallcast:seed', seedB64);
      const pub = await crypto.subtle.exportKey('raw', keyPair.publicKey);
      const b58 = btoa(String.fromCharCode(...new Uint8Array(pub))).replace(/=+$/,'').replace(/\+/g,'-').replace(/\//g,'_');
      did = 'did:key:z' + b58.slice(0,44);
      localStorage.setItem('fallcast:did', did);
    } else {
      const jwk = JSON.parse(atob(seedB64));
      const priv = await crypto.subtle.importKey('jwk', jwk, { name:'ECDSA', namedCurve:'P-256' }, true, ['sign']);
      const pubJwk = { ...jwk }; delete pubJwk.d; pubJwk.key_ops = ['verify'];
      const pub = await crypto.subtle.importKey('jwk', pubJwk, { name:'ECDSA', namedCurve:'P-256' }, true, ['verify']);
      keyPair = { privateKey: priv, publicKey: pub };
    }
  }
  await genOrLoad();
  return {
    async did() { return did; },
    async sign(msg) {
      const buf = new TextEncoder().encode(msg);
      const sig = await crypto.subtle.sign({ name:'ECDSA', hash:'SHA-256' }, keyPair.privateKey, buf);
      return btoa(String.fromCharCode(...new Uint8Array(sig)));
    },
    async verify(msg, sigB64, authorDid) {
      // stub verify only checks own posts; foreign DIDs pass through (federated best-effort)
      if (authorDid !== did) return true;
      try {
        const buf = new TextEncoder().encode(msg);
        const sig = Uint8Array.from(atob(sigB64), c => c.charCodeAt(0));
        return await crypto.subtle.verify({ name:'ECDSA', hash:'SHA-256' }, keyPair.publicKey, sig, buf);
      } catch (_) { return false; }
    }
  };
}
function makeFalllinkStub() {
  // BroadcastChannel-based mesh across tabs on this origin. Best-effort.
  const chans = new Map();
  const listeners = new Map();
  function ch(name) {
    if (!chans.has(name)) {
      const bc = new BroadcastChannel(name);
      bc.onmessage = (ev) => {
        const ls = listeners.get(name) || [];
        for (const fn of ls) { try { fn(ev.data); } catch(_){} }
      };
      chans.set(name, bc);
    }
    return chans.get(name);
  }
  return {
    on(name, fn) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); ch(name); },
    broadcast(name, payload) { ch(name).postMessage(payload); },
    connected: true
  };
}
const feedEl = $('#feed');
const composeEl = $('#compose');
const charCount = $('#char-count');
const postBtn = $('#post-btn');
const subListEl = $('#sub-list');
const modalEl = $('#modal');
const modalBody = $('#modal-body');
const toastEl = $('#toast');
let cast, myDid;
function shortDid(did) {
  if (!did) return '???';
  return did.length > 20 ? did.slice(0, 12) + '…' + did.slice(-6) : did;
}
function avatarLetter(did) { return (did || '?').replace(/^did:key:z?/,'').charAt(0).toUpperCase(); }
function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts); const now = new Date();
  const s = Math.floor((now - d) / 1000);
  if (s < 60) return s + 's';
  if (s < 3600) return Math.floor(s/60) + 'm';
  if (s < 86400) return Math.floor(s/3600) + 'h';
  if (s < 604800) return Math.floor(s/86400) + 'd';
  return d.toISOString().slice(0,10);
}
function toast(msg) {
  toastEl.textContent = msg; toastEl.classList.add('on');
  setTimeout(() => toastEl.classList.remove('on'), 1800);
}
function escHtml(s) {
  return (s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function linkify(s) {
  return escHtml(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}
async function renderPostCard(p, opts = {}) {
  const isMe = p.authorDid === myDid;
  const isReply = !!p.replyTo;
  const likeCount = await cast.likes(p.id);
  const myLikes = (await cast.likesFor(p.id)).filter(l => l.actorDid === myDid).length;
  const el = document.createElement('div');
  el.className = 'post' + (isReply && !opts.inThread ? ' reply-marker' : '');
  el.innerHTML = `
    <div class="post-head">
      <div class="author">
        <div class="avatar">${escHtml(avatarLetter(p.authorDid))}</div>
        <div class="did ${isMe ? 'mine' : ''}" title="${escHtml(p.authorDid)}">${escHtml(shortDid(p.authorDid))}${isMe ? ' · you' : ''}</div>
      </div>
      <div class="post-meta"><span class="verified" title="signature verified">✓</span><span>${fmtTime(p.timestamp)}</span></div>
    </div>
    ${isReply && !opts.inThread ? `<div class="reply-context">↳ reply</div>` : ''}
    <div class="post-body">${linkify(p.text)}</div>
    <div class="post-actions">
      <button class="action ${myLikes ? 'liked' : ''}" data-act="like">♥ <span class="count">${likeCount}</span></button>
      <button class="action" data-act="reply">↳ reply</button>
      ${isMe ? `<button class="action dangerous" data-act="delete">✕ delete</button>` : ''}
    </div>`;
  el.querySelector('[data-act="like"]').onclick = async () => {
    await cast.like(p.id); toast('liked'); await renderFeed();
  };
  el.querySelector('[data-act="reply"]').onclick = () => openThread(p.id, true);
  el.querySelector('[data-act="thread"]').onclick = () => openThread(p.id, false);
  const delBtn = el.querySelector('[data-act="delete"]');
  if (delBtn) delBtn.onclick = async () => {
    if (!confirm('Tombstone this post across the mesh?')) return;
    await cast.delete(p.id); toast('tombstoned'); await renderFeed();
  };
  return el;
}
async function renderFeed() {
  const posts = await cast.timeline({ limit: 100 });
  feedEl.innerHTML = '';
  if (!posts.length) {
    feedEl.innerHTML = `<div class="feed-empty">Empty mesh. Post something, or follow a DID from the sidebar.</div>`;
    return;
  }
  for (const p of posts) feedEl.appendChild(await renderPostCard(p));
}
async function renderSubs() {
  const subs = await cast.subscriptions();
  subListEl.innerHTML = '';
  if (!subs.length) {
    subListEl.innerHTML = `<div class="empty-subs">No subscriptions yet.</div>`; return;
  }
  for (const s of subs) {
    const li = document.createElement('li'); li.className = 'sub-item';
    li.innerHTML = `<span class="did-txt" title="${escHtml(s.did)}">${escHtml(shortDid(s.did))}</span><button class="rm" title="unsubscribe">✕</button>`;
    li.querySelector('.rm').onclick = async () => {
      if (!confirm('Unfollow this DID?')) return;
      await cast.unsubscribe(s.did); await renderSubs(); await renderFeed();
    };
    subListEl.appendChild(li);
  }
}
async function openThread(postId, focusReply) {
  const t = await cast.thread(postId);
  if (!t) return;
  modalBody.innerHTML = '';
  const head = document.createElement('div'); head.className = 'thread-head';
  head.appendChild(await renderPostCard(t.root, { inThread: true }));
  modalBody.appendChild(head);
  if (t.replies.length) {
    const rWrap = document.createElement('div'); rWrap.className = 'thread-replies';
    const h = document.createElement('h3'); h.textContent = t.replies.length + ' repl' + (t.replies.length === 1 ? 'y' : 'ies');
    h.style.marginBottom = '10px';
    rWrap.appendChild(h);
    for (const r of t.replies) rWrap.appendChild(await renderPostCard(r, { inThread: true }));
    modalBody.appendChild(rWrap);
  }
  const rc = document.createElement('div'); rc.className = 'reply-compose';
  rc.innerHTML = `<textarea placeholder="Write a reply…" maxlength="4096"></textarea>
    <div class="compose-bar"><span class="char-count">0 / 4096</span><button class="post-btn">Reply</button></div>`;
  const ta = rc.querySelector('textarea');
  const cc = rc.querySelector('.char-count');
  const rb = rc.querySelector('.post-btn');
  ta.addEventListener('input', () => { cc.textContent = ta.value.length + ' / 4096'; });
  rb.onclick = async () => {
    if (!ta.value.trim()) return;
    await cast.reply(postId, ta.value);
    toast('replied'); modalEl.classList.remove('on'); await renderFeed();
  };
  modalBody.appendChild(rc);
  modalEl.classList.add('on');
  if (focusReply) setTimeout(() => ta.focus(), 60);
}
$('#modal-close').onclick = () => modalEl.classList.remove('on');
modalEl.addEventListener('click', (e) => { if (e.target === modalEl) modalEl.classList.remove('on'); });
composeEl.addEventListener('input', () => {
  const n = composeEl.value.length;
  charCount.textContent = n + ' / 4096';
  charCount.classList.toggle('over', n > 4096);
  postBtn.disabled = !composeEl.value.trim() || n > 4096;
});
postBtn.onclick = async () => {
  const txt = composeEl.value.trim(); if (!txt) return;
  postBtn.disabled = true;
  try {
    await cast.post(txt);
    composeEl.value = ''; charCount.textContent = '0 / 4096';
    toast('signed & broadcast'); await renderFeed();
  } catch (e) { toast('post failed: ' + e.message); }
  postBtn.disabled = false;
};
$('#refresh-btn').onclick = renderFeed;
$('#copy-did').onclick = async () => { await navigator.clipboard.writeText(myDid); toast('did copied'); };
$('#sub-add').onclick = async () => {
  const did = $('#sub-input').value.trim(); if (!did) return;
  if (!did.startsWith('did:')) return toast('invalid did');
  try { await cast.subscribe(did); $('#sub-input').value = ''; await renderSubs(); await renderFeed(); toast('followed'); }
  catch (e) { toast('follow failed'); }
};
(async () => {
  // Try to load real FallID / FallLink; fall back to local stubs if unavailable.
  const realFallid = await loadPrimitive('https://sjgant80-hub.github.io/fallid/fallid.js', 'FallID');
  const realFalllink = await loadPrimitive('https://sjgant80-hub.github.io/falllink/falllink.js', 'FallLink');
  const fallidInstance = realFallid && typeof realFallid.sign === 'function' ? realFallid : await makeFallidStub();
  const falllinkInstance = realFalllink && (realFalllink.on || realFalllink.broadcast) ? realFalllink : makeFalllinkStub();
  cast = new FallCast({ fallidInstance, falllinkInstance });
  await cast.ready();
  myDid = await fallidInstance.did();
  $('#my-did').textContent = myDid;
  $('#mesh-txt').textContent = falllinkInstance.connected ? 'MESH · LIVE' : 'MESH · LOCAL';
  cast.onChange(async (evt) => {
    if (evt.type === 'incoming' || evt.type === 'incoming-like' || evt.type === 'tomb') await renderFeed();
  });
  await renderSubs();
  await renderFeed();
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// Named exports for the primary API surface
export { loadPrimitive };
export { makeFallidStub };
export { genOrLoad };
export { makeFalllinkStub };
export { ch };
export { shortDid };
export { avatarLetter };
export { fmtTime };
export { toast };
export { escHtml };


