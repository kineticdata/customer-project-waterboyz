/**
 * releaseClaim: the writes behind All families -> "Return to the list".
 *
 * History this guards against:
 * - 2026-12-07..11: the lock search omitted `include`, the SDK threw before
 *   sending anything, and the click silently did nothing.
 * - 2026-12-11..14: the portal deleted the lock itself, and the platform
 *   refused (403 "Only administrators may delete a submitted record") for
 *   every Christmas Alive Admin. The lock is now released by the
 *   christmas-alive-release-claim WebAPI, and only its `ok: true` counts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  releaseClaim,
  CA_RELEASE_CLAIM_WEBAPI,
  CA_STATUS,
} from '../../portal/src/helpers/christmasAlive.js';

const SPONSORSHIP_ID = '35c8fbc1-deef-11f1-bf71-ef02324d34df';
const VALUES = { Status: CA_STATUS.APPROVED, 'Sponsor Username': '' };

const fakes = (options = {}) => {
  // `in`, not a default: a test passes lock: undefined on purpose.
  const lock = 'lock' in options ? options.lock : { ok: true, released: 1 };
  const update = options.update ?? {};
  const calls = [];
  return {
    calls,
    api: {
      releaseLock: async id => {
        calls.push(['releaseLock', id]);
        if (lock instanceof Error) throw lock;
        return lock;
      },
      updateSubmission: async ({ id, values }) => {
        calls.push(['update', id, values]);
        return update.error ? { error: update.error } : { submission: { id } };
      },
    },
  };
};

const release = api => releaseClaim(api, { sponsorshipId: SPONSORSHIP_ID, values: VALUES });

test('the WebAPI slug matches the one on the platform', () => {
  assert.equal(CA_RELEASE_CLAIM_WEBAPI, 'christmas-alive-release-claim');
});

test('releases the lock before reopening the family', async () => {
  const { api, calls } = fakes();
  const result = await release(api);
  assert.equal(result.error, undefined);
  assert.deepEqual(calls, [
    ['releaseLock', SPONSORSHIP_ID],
    ['update', SPONSORSHIP_ID, VALUES],
  ]);
});

test('reopens a family that had no lock', async () => {
  const { api, calls } = fakes({ lock: { ok: true, released: 0 } });
  assert.equal((await release(api)).error, undefined);
  assert.deepEqual(calls.map(c => c[0]), ['releaseLock', 'update']);
});

test('leaves the family alone unless the WebAPI says ok', async () => {
  const refusals = [
    { ok: false, reason: 'DELETE_FAILED' },
    { ok: false, reason: 'LOOKUP_FAILED' },
    // A 403 from the Execution policy comes back as { error } from executeWebApi.
    { error: { statusCode: 403, message: 'Forbidden' } },
    // Without ?timeout the platform answers "Initiated run #N" -- not a result.
    { messageType: 'success', message: 'Initiated run #1', runId: '1' },
    undefined,
  ];
  for (const lock of refusals) {
    const { api, calls } = fakes({ lock });
    const result = await release(api);
    assert.ok(result.error, `refused: ${JSON.stringify(lock)}`);
    assert.ok(!calls.some(c => c[0] === 'update'), `no status write for ${JSON.stringify(lock)}`);
  }
});

test('names the WebAPI reason in the error', async () => {
  const { api } = fakes({ lock: { ok: false, reason: 'DELETE_FAILED' } });
  assert.equal((await release(api)).error.message, 'DELETE_FAILED');
});

test('reports a failed status write', async () => {
  const { api } = fakes({ update: { error: 'update failed' } });
  assert.ok((await release(api)).error);
});

test('a thrown error comes back as { error } instead of escaping', async () => {
  const { api } = fakes({ lock: new TypeError('boom') });
  assert.ok((await release(api)).error instanceof TypeError);
});
