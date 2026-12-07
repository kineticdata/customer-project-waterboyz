import { useCallback, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import {
  defineKqlQuery,
  deleteSubmission,
  searchSubmissions,
  updateSubmission,
} from '@kineticdata/react';
import { useData } from '../../../helpers/hooks/useData.js';
import {
  parseRoster,
  householdCounts,
  parseChoices,
  isYes,
} from '../../../helpers/christmasAlive.js';

const CLAIMS_FORM = 'christmas-alive-claims';
const lockQuery = defineKqlQuery()
  .equals('values[Sponsorship ID]', 'sponsorshipId')
  .end();

/**
 * Every Christmas Alive family across every season, joined to the family
 * registry — the leadership view.
 *
 * Deliberately NOT season-filtered at the query level: leadership needs to see
 * history, and the season becomes a filter in the UI instead. Two queries,
 * joined in the browser; never one request per row.
 */
const fetchAll = async ({ kappSlug }) => {
  // Nominations are fetched too so Pending rows -- which have no family
  // record yet -- still show who they are.
  const [sponsorships, families, nominations] = await Promise.all([
    searchSubmissions({
      kapp: kappSlug,
      form: 'christmas-alive-sponsorships',
      search: { include: ['values'], limit: 1000 },
    }),
    searchSubmissions({
      kapp: kappSlug,
      form: 'families',
      search: { include: ['values'], limit: 1000 },
    }),
    searchSubmissions({
      kapp: kappSlug,
      form: 'christmas-alive-family-nomination',
      search: { include: ['values'], limit: 1000 },
    }),
  ]);
  return { sponsorships, families, nominations };
};

const buildRows = response => {
  const familiesById = new Map(
    (response?.families?.submissions ?? []).map(f => [f.id, f]),
  );
  const nominationsById = new Map(
    (response?.nominations?.submissions ?? []).map(n => [n.id, n]),
  );
  return (response?.sponsorships?.submissions ?? []).map(s => {
    const v = s.values ?? {};
    const family = familiesById.get(v['Family ID']);
    const nomination = nominationsById.get(v['Nomination ID']);
    const fv = family?.values ?? nomination?.values ?? {};
    const nominationValues = nomination?.values ?? {};
    const roster = parseRoster(fv['Family Members JSON']);
    // Derive from the roster ONLY when there is one. A family record can exist
    // without a roster (the Family Members JSON field is added in a later
    // step), and deriving from an empty roster would zero out counts the
    // snapshot already has correct.
    // Always derive, never fall back to the stored snapshot. Admin views
    // always have the underlying record in hand, and deriving is both
    // self-consistent with the roster editor and incapable of producing a
    // household of zero people -- there is always a head. Stored snapshots
    // can be stale (rows written before the head was counted read one low).
    const counts = householdCounts(roster);
    return {
      id: s.id,
      familyId: v['Family ID'] || '',
      hasFamilyRecord: !!family,
      season: v['Season'] || '',
      familyNumber: v['Family Number'] || '',
      status: v['Status'] || '',
      rejectionReason: v['Rejection Reason'] || '',
      sponsorUsername: v['Sponsor Username'] || '',
      sponsorEmail: v['Sponsor Email'] || '',
      sponsorName: v['Sponsor Name'] || '',
      sponsorPhone: v['Sponsor Phone'] || '',
      claimedAt: v['Claimed At'] || '',
      pickupReminderSentAt: v['Pickup Reminder Sent At'] || '',
      // Yes/No on the season row, copied from the nomination's 'Family Photo
      // Requested' answer when the row is created. Rows that predate the
      // question fall back to the nomination, which is blank -> No.
      photoRequested: isYes(
        v['Photo Requested'] || nominationValues['Family Photo Requested'],
      ),
      firstName: fv['First Name'] || '',
      lastName: fv['Last Name'] || '',
      email: fv['Email'] || '',
      phone: fv['Phone Number'] || '',
      addressLine1: fv['Address Line 1'] || fv['Address'] || '',
      city: fv['City'] || v['City'] || '',
      state: fv['State'] || '',
      zip: fv['Zip'] || '',
      county: fv['County'] || v['County'] || '',
      nativeLanguage: fv['Native Language'] || v['Native Language'] || '',
      isTestFixture: String(fv['Test Fixture'] ?? '').toLowerCase() === 'true',
      // Everything an approver needs to judge the nomination without
      // leaving the page. Support lives under two different field names
      // depending on whether it has been copied to the season row yet.
      // Nomination-only answers come from the nomination even after
      // approval -- the families record has no field for them, so reading
      // them from `fv` blanked them out the moment a family was approved.
      background:
        nominationValues['Background on the Family'] || fv['Background on the Family'] || '',
      belowAlice: nominationValues['Below ALICE Threshold'] || '',
      supportReceiving: parseChoices(
        v['Support Currently Receiving'] || nominationValues['Support Received'],
      ),
      needsInterpreter: isYes(fv['Needs Interpreter']),
      requestedBy: nominationValues['Requested By'] || fv['Requested By'] || '',
      nominatorName: [
        nominationValues['Nominator First Name'],
        nominationValues['Nominator Last Name'],
      ]
        .filter(Boolean)
        .join(' '),
      nominatorEmail: nominationValues['Nominator Email'] || '',
      nominatorPhone: nominationValues['Nominator Phone Number'] || '',
      nominatingOrganization: nominationValues['Nominating Organization'] || '',
      nominationId: v['Nomination ID'] || '',
      roster,
      ...counts,
    };
  });
};

export const useAllFamilies = () => {
  const kappSlug = useSelector(state => state.app.kappSlug);
  const [saving, setSaving] = useState(false);
  const params = useMemo(() => (kappSlug ? { kappSlug } : null), [kappSlug]);
  const { initialized, loading, response, actions } = useData(fetchAll, params);

  const rows = useMemo(() => buildRows(response), [response]);
  const reload = actions?.reloadData;

  /** Update the family registry record behind a row. */
  const saveFamily = useCallback(
    async (familyId, values) => {
      setSaving(true);
      try {
        const result = await updateSubmission({ id: familyId, values });
        if (!result?.error) reload?.();
        return result;
      } finally {
        setSaving(false);
      }
    },
    [reload],
  );

  /** Update the season record behind a row (status, photo flag, notes). */
  const saveSponsorship = useCallback(
    async (sponsorshipId, values) => {
      setSaving(true);
      try {
        const result = await updateSubmission({ id: sponsorshipId, values });
        if (!result?.error) reload?.();
        return result;
      } finally {
        setSaving(false);
      }
    },
    [reload],
  );

  /**
   * Put a sponsored family back on the list.
   *
   * Two writes: delete the claim lock, then clear the sponsor. The lock is a row
   * in christmas-alive-claims whose unique index is what stops two sponsors
   * claiming one family. If it survives, the family shows as available but
   * every claim on it fails as "just sponsored by someone else", which is what
   * happened to families 17, 157, 202 and 210 before 2026-12-07.
   *
   * The lock goes first. If the second write then fails, the row is still
   * Adopted, and the claim WebAPI refuses anything that is not Approved, so a
   * missing lock cannot let a second sponsor in. The other order could fail
   * with the family on the list and its lock still in place.
   */
  const releaseSponsorship = useCallback(
    async (sponsorshipId, values) => {
      setSaving(true);
      try {
        const locks = await searchSubmissions({
          kapp: kappSlug,
          form: CLAIMS_FORM,
          search: { q: lockQuery({ sponsorshipId }), limit: 25 },
        });
        if (locks?.error) return locks;
        for (const lock of locks?.submissions ?? []) {
          const deleted = await deleteSubmission({ id: lock.id });
          if (deleted?.error) return deleted;
        }
        const result = await updateSubmission({ id: sponsorshipId, values });
        if (!result?.error) reload?.();
        return result;
      } finally {
        setSaving(false);
      }
    },
    [kappSlug, reload],
  );

  const seasons = useMemo(
    () => [...new Set(rows.map(r => r.season).filter(Boolean))].sort().reverse(),
    [rows],
  );

  return {
    rows,
    seasons,
    // Only the FIRST load blocks the page. A reload triggered by a save must
    // not unmount the view: doing so throws away any open detail panel and any
    // just-set confirmation message, and flashes the whole table on every
    // inline edit.
    loading: !initialized,
    refreshing: loading,
    saving,
    reload,
    saveFamily,
    saveSponsorship,
    releaseSponsorship,
  };
};
