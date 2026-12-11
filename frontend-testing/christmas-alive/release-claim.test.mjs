/**
 * releaseClaim: the writes behind All families -> "Return to the list".
 *
 * On 2026-12-11 the button silently did nothing (family 240): the lock search
 * omitted `include`, the SDK threw before sending a request, and the throw
 * escaped. These fakes reproduce the SDK's behaviour closely enough to catch
 * that, and record call order so the lock-before-status rule is enforced.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  releaseClaim,
  CA_CLAIMS_FORM,
  CA_STATUS,
} from '../../portal/src/helpers/christmasAlive.js';

const SPONSORSHIP_ID = '35c8fbc1-deef-11f1-bf71-ef02324d34df';
const VALUES = { Status: CA_STATUS.APPROVED, 'Sponsor Username': '' };

const fakeSdk = ({ locks = [{ id: 'lock-1' }], fail = {} } = {}) => {
  const calls = [];
  return {
    calls,
    api: {
      searchSubmissions: async options => {
        // Mirrors @kineticdata/react: this read is unguarded and throws a
        // TypeError when `include` is missing.
        if (options.search.include.length > 0) {
          /* the SDK joins it here */
        }
        calls.push(['search', options]);
        return fail.search ? { error: 'search failed' } : { submissions: locks };
      },
      deleteSubmission: async ({ id }) => {
        calls.push(['delete', id]);
        return fail.delete ? { error: 'delete failed' } : { submission: { id } };
      },
      updateSubmission: async ({ id, values }) => {
        calls.push(['update', id, values]);
        return fail.update ? { error: 'update failed' } : { submission: { id } };
      },
    },
  };
};

const release = api =>
  releaseClaim(api, { kappSlug: 'service-portal', sponsorshipId: SPONSORSHIP_ID, values: VALUES });

test('looks up the lock with an include list, so the SDK does not throw', async () => {
  const { api, calls } = fakeSdk();
  const result = await release(api);
  assert.equal(result.error, undefined);
  const [, options] = calls[0];
  assert.equal(options.kapp, 'service-portal');
  assert.equal(options.form, CA_CLAIMS_FORM);
  assert.ok(Array.isArray(options.search.include));
  assert.equal(options.search.q, `values[Sponsorship ID] = "${SPONSORSHIP_ID}"`);
});

test('deletes every lock before reopening the family', async () => {
  const { api, calls } = fakeSdk({ locks: [{ id: 'lock-1' }, { id: 'lock-2' }] });
  await release(api);
  assert.deepEqual(
    calls.map(c => c.slice(0, 2)),
    [['search', calls[0][1]], ['delete', 'lock-1'], ['delete', 'lock-2'], ['update', SPONSORSHIP_ID]],
  );
  assert.deepEqual(calls.at(-1)[2], VALUES);
});

test('still reopens a family that has no lock', async () => {
  const { api, calls } = fakeSdk({ locks: [] });
  const result = await release(api);
  assert.equal(result.error, undefined);
  assert.deepEqual(calls.map(c => c[0]), ['search', 'update']);
});

test('leaves the family alone if the lock cannot be found or deleted', async () => {
  for (const step of ['search', 'delete']) {
    const { api, calls } = fakeSdk({ fail: { [step]: true } });
    const result = await release(api);
    assert.ok(result.error, `${step} failure is reported`);
    assert.ok(!calls.some(c => c[0] === 'update'), `no status write after ${step} failure`);
  }
});

test('reports a failed status write', async () => {
  const { api } = fakeSdk({ fail: { update: true } });
  assert.ok((await release(api)).error);
});

test('a thrown error comes back as { error } instead of escaping', async () => {
  const { api } = fakeSdk();
  api.deleteSubmission = async () => {
    throw new TypeError('boom');
  };
  const result = await release(api);
  assert.ok(result.error instanceof TypeError);
});
