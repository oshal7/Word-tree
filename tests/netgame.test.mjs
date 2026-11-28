import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../js/engine.js';
import { snapshot, applySnapshot, trackEffects } from '../js/netgame.js';

// Host: 'you' (gid h) + guest gid p1. Guest's mirror: itself 'you' (gid p1), host 'h'.
function pair() {
  let t = 0;
  const now = () => t;
  const cfg = { root: 'harm', target: 'free', mode: 'race', difficulty: 'medium', timeLimitMs: 60000, now };
  const host = new Game({ ...cfg, players: [{ id: 'you', name: 'Host', powers: { prune: 1, freeze: 1 } }, { id: 'p1', name: 'Guest', powers: { prune: 1, freeze: 1 } }] });
  const guest = new Game({ ...cfg, remote: true, players: [{ id: 'h', name: 'Host' }, { id: 'you', name: 'Guest' }] });
  const gidOf = (id) => (id === 'you' ? 'h' : id);
  const localOf = (gid) => (gid === 'p1' ? 'you' : gid);
  const fx = trackEffects(host, gidOf);
  host.start(); guest.start();
  const sync = () => applySnapshot(guest, snapshot(host, gidOf, fx.take()), localOf);
  return { host, guest, sync, tick: (ms) => { t += ms; host.tick(); } };
}
const shape = (g) => [...g.nodes.values()].map(n => `${n.id}:${n.word}<${n.parentId}@${n.owner}`).sort();

test('mirror follows the host: words, owners, scores, prunes, locks and the win', () => {
  const { host, guest, sync, tick } = pair();
  const events = [];
  for (const k of ['add', 'remove', 'lock', 'unlock', 'score', 'win']) guest.on(k, () => events.push(k));
  host.addWord('you', null, 'hard');
  host.addWord('p1', null, 'farm');
  sync();
  assert.equal(guest.nodeByWord('farm').owner, 'you');   // guest's own word is 'you' on its device
  assert.equal(guest.nodeByWord('hard').owner, 'h');
  assert.equal(guest.player('you').score, host.player('p1').score);
  host.usePrune('you', host.nodeByWord('farm').id);        // host prunes the guest's tip
  assert.ok(host.useFreeze('you', host.nodeByWord('hard').id).ok);
  sync();
  assert.equal(guest.words.has('farm'), false);
  assert.ok(guest.nodeByWord('hard').lockedUntil > guest.now());
  tick(11000); sync();
  assert.ok(!(guest.nodeByWord('hard').lockedUntil > guest.now()));
  for (const w of ['herd', 'heed', 'feed', 'fled', 'flee', 'free']) host.addWord('p1', null, w);
  sync();
  assert.equal(guest.status, 'won');
  assert.equal(guest.winner.id, 'you');
  assert.deepEqual(guest.winPath.map(n => n.word), host.winPath.map(n => n.word));
  assert.deepEqual(shape(guest).map(s => s.split('@')[0]), shape(host).map(s => s.split('@')[0]));
  for (const k of ['add', 'remove', 'lock', 'unlock', 'score', 'win']) assert.ok(events.includes(k), k);
});

test('mirror never times out or decides on its own; host timeout is mirrored', () => {
  const { host, guest, sync, tick } = pair();
  host.addWord('you', null, 'hard');
  sync();
  guest.tick();
  tick(61000);
  assert.equal(host.status, 'timeout');
  assert.equal(guest.status, 'playing');
  sync();
  assert.equal(guest.status, 'timeout');
  assert.equal(guest.winner.id, 'h');
});
