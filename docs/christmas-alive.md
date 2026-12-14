# Christmas Alive — Runbook

Christmas Alive is the Waterboyz holiday program: partner churches and
organizations **nominate** families, Christmas Alive admins **approve** them,
community **sponsors** claim a family and provide its Christmas, and everyone
meets at **curb-side pickup**.

This document is the operating manual: how the pieces fit, what lives where,
and **what to change each year** (see [Yearly season checklist](#yearly-season-checklist)).
Field-level detail for each form lives in [platform-config.md](platform-config.md).

---

## Yearly season checklist

Do this each fall before sponsorship opens. Nothing here needs a code change
**except step 2**, which does.

### 1. Open the new season (no code — Settings → Datastore → `programs`)

Edit the **Christmas Alive** record:

| Field | Set to | What it drives |
|---|---|---|
| **Current Season** | the new year, e.g. `2027` | The year shown in the band, landing page and printed packet; which season new nominations go into (the *Create Sponsorship Row* workflow reads it); family numbering, which restarts at 1 per season; the season filter and exports in All families |
| **Active From** / **Active To** | when sponsorship opens and closes, e.g. `2027-09-01` / `2027-12-31` | Whether "Sponsor a family" is open. An empty window reads as **closed**, never always-open |

Families from earlier seasons stay in the system under their old season and
remain visible to admins through the season filter.

### 2. Update the event details (code + workflows)

The photo date, pickup date, venue and related details are **hard-coded** in
the places below. Update them together:

| Where | What to change |
|---|---|
| `portal/src/pages/christmas-alive/packet/Responsibilities.jsx` — the `SEASON` object | `portraitDate`, `portraitPhone` (portraits are booked by **text** — texting is preferred over calling; keep that wording), `pickupDate`, `venue`, `contactEmail`, `giftValue`. This feeds the "What sponsors do" page, the guide printed at the end of every family packet **and** the packet's "Family portrait — Requested" line |
| `portal/src/helpers/christmasAlive.js` — `CA_WISH_LIST_URL` | The Amazon Wish List (food & hygiene for the families' boxes). Shown in the band on every Christmas Alive page, on the landing page, in the empty "Sponsor a family" list and beside the home-page Christmas Alive button. Check it still matches the season's flyer |
| `email-templates/build.js` | The packet email (photo + pickup), the nudge email (pickup), and the pickup reminder (pickup heading). Search for the old dates |

Then reinstall the three affected emails on the platform:

1. `cd email-templates && node build.js christmas-alive-sponsor-packet christmas-alive-nudge christmas-alive-pickup-reminder`
   (or run `node build.js` for all templates).
2. Copy each `dist/*.html` into the **HTML Body** of the email step of its
   workflow on the `christmas-alive-sponsorships` form, and update the dates in
   the **Alternate (text) Body** too:
   - `Christmas Alive - Send Sponsor Packet` ← `christmas-alive-sponsor-packet.html`
   - `Christmas Alive - Sponsor Nudge` ← `christmas-alive-nudge.html`
   - `Christmas Alive - Pickup Reminder` ← `christmas-alive-pickup-reminder.html`
3. Deploy the portal.

> **Possible improvement:** move these details onto the `programs` record
> (Photo Date, Pickup Date, Pickup Location, Photo Booking Phone…) so step 2
> becomes a datastore edit like step 1. Not done yet — decided 2026-10-05 to
> keep it as a yearly code change.

### 3. People

- **Christmas Alive Admins** team — leadership who approve nominations and manage sponsors. Managed in the platform console (space admins).
- **Christmas Alive Nominators** — CA Admins manage this themselves in the portal: **Menu → Christmas Alive → Nominator Management** (`/christmas-alive/nominators`). Admins can always nominate and don't need to be on it.
- Remembered nominator phone/organization (the `CA Nominator …` user attributes) carry over between years; nothing to reset.

### 4. Before going live

Run through: nominate a test family → approve it → claim it as a sponsor (check the packet email and packet page) → reassign it → press the pickup reminder → export. Test data is easiest to clean up when it's on a test account.

---

## Who does what

| Role | How someone gets it | Can |
|---|---|---|
| Sponsor | Any signed-in user, while the season is open | Browse anonymized families, claim one (giving name + phone), see their packet |
| Nominator | **Christmas Alive Nominators** team | Submit nominations |
| CA Admin | **Christmas Alive Admins** team (space admins count too) | Approve/reject, see all families, reassign/return sponsors, send pickup reminders, export, manage nominators |

## Portal pages (`/christmas-alive`)

| Route | Who | Purpose |
|---|---|---|
| `/` | everyone | Landing |
| `/families` | sponsors | Anonymized browse list; the claim modal collects sponsor name + phone |
| `/my-sponsorships` | sponsors | Families I've claimed and still hold (Adopted only) |
| `/packet/:id` | the sponsor or CA Admins | Live family details + the sponsor guide; prints as a complete packet. CA Admins reach it from **View / print packet** in All families (opens a new tab), e.g. to save a PDF for an interpreter |
| `/responsibilities` | everyone | "What sponsors do" |
| `/nominate` | nominators | The nomination form (also reachable at `/forms/christmas-alive-family-nomination`; both pre-fill the nominator) |
| `/approvals` | CA Admins | Review queue, export |
| `/all-families` | CA Admins | Every family, inline edits, sponsor controls, pickup reminder button, export |
| `/nominators` | CA Admins | Nominator Management |

All of these share `ChristmasAliveLayout` and the brand theme
(`assets/styles/christmas-alive.css`, scoped to `.ca-theme` — it never affects
SWAT or the global Waterboyz header/footer). Brand reference: the *Christmas
Alive Brand Guidelines 2026* PDF (fonts Great Vibes / Poppins / Tinos, palette
Homecoming Red, Evergreen, Hearth Gold, Frost Cream).

## Data

- `christmas-alive-family-nomination` — what the nominator submitted (nominator section, head of household, roster JSON, interpreter/photo/ALICE/support answers, background).
- `christmas-alive-sponsorships` — **one row per family per season**: status (Pending → Approved/Rejected → Adopted), family number, sponsor username/email/name/phone, timestamps, photo flag, and a snapshot (city, county, language, counts) for the browse list.
- `christmas-alive-claims` — one row per claim; its **unique index** is what makes two simultaneous claims impossible.
- `families` — the shared family registry, created at approval.
- `programs` — the season settings (see checklist).

## Platform pieces

**WebAPIs** (kapp `service-portal`)

| Slug | Policy | Does |
|---|---|---|
| `christmas-alive-approve` | Christmas Alive Admins | Approve (creates the family, allocates the family number) or reject. **The only way a row gets a number** — never set Status to Approved by hand. Guards: a row that already has a number is never given another; an Approved/Adopted row with no number is repaired by calling approve again (Adopted is kept); returns `APPROVE_FAILED` and leaves the row alone if the family record or number didn't come back |
| `christmas-alive-claim` | Authenticated Users | Claim a family; requires sponsor name + 10-digit phone (`CONTACT_REQUIRED` otherwise); `ALREADY_CLAIMED` if someone beat them to it; `NOT_AVAILABLE` unless the row is Approved **and has a family number** |
| `christmas-alive-packet` | Authenticated Users | Packet data — only for the sponsor of record, and only while the row is **Adopted** (the tree refuses before it loads the family) |
| `christmas-alive-admin-packet` | Christmas Alive Admins | The same packet for any family with a family record, sponsored or not; `NOT_FOUND` otherwise. The packet page uses it when the viewer is a CA Admin |
| `christmas-alive-release-claim` | Christmas Alive Admins | Deletes a family's claim lock (All families → Return to the list); the portal then clears the sponsor and sets Approved itself. Takes only `sponsorshipId` (must be a UUID, else `BAD_REQUEST`); the lock id comes from `CA - Find Claim By Sponsorship`, then `CA - Delete Claim` deletes it as the integration user. Returns `{ok:true, released:0|1}`, or `{ok:false, reason: LOOKUP_FAILED / DELETE_FAILED}`. Exists because **only space admins may delete a submitted record** — no form policy grants it. Tree: `platform-backups/webapi-christmas-alive-release-claim.xml` |

**Workflows**

| Form | Workflow | Trigger | Does |
|---|---|---|---|
| nomination | Create Sponsorship Row | Submitted | Creates the Pending season row (city, photo flag, counts) |
| nomination | Remember Nominator Details | Submitted | Fills blank `CA Nominator Phone Number` / `CA Nominator Organization` user attributes (whole-map write, never drops other attributes) |
| nomination | Nomination Process / On Update | Submitted / Updated | Writes the nomination's Total Adults / Total Children via the `WB_SetAdultChildCount` routine (counts by the member type the nominator picked — see the counting rule in `platform-config.md`) |
| sponsorships | Send Sponsor Packet | Updated → Adopted, no packet yet | Emails the packet, stamps Packet Sent At |
| sponsorships | Sponsor Nudge | Same | Waits 7 days, re-checks, emails "have you reached your family?" |
| sponsorships | Notify Reassigned Sponsor | Sponsor changed | Emails the outgoing sponsor |
| sponsorships | Pickup Reminder | Pickup Reminder Sent At = `REQUESTED` | Emails the pickup reminder, stamps the time |
| families | Sync Family To Sponsorship | Family edited | Keeps the sponsorship snapshot current |

> Workflow node ids must be `{definitionId}_{N}` (e.g. `system_integration_v1_3`)
> or the workflow builder cannot draw the tree. Renamed throughout on
> 2026-10-05 — see `platform-backups/workflow-2026-10-05-node-id-renames.md`.

**Kapp integrations** (all `CA - …`; see platform-config.md for the full table)
— `CA - Available Families`, `CA - My Sponsorships`, and the four Nominator
Management integrations (`CA - List Users`, `CA - List Nominators`,
`CA - Add Nominator`, `CA - Remove Nominator`, Execution: Christmas Alive
Admins, team fixed inside each operation).

**User attributes** — `CA Nominator Phone Number`, `CA Nominator Organization`.

## Known limits / follow-ups

- **2026-11-08 incident — rows approved by hand.** On 2026-11-06, 125 families were set to Approved from the All families status dropdown. That skipped the approve WebAPI, so no family record or number was created; 5 were claimed and those sponsors got packets with no number or details. Repaired 2026-11-08 by calling the approve WebAPI for each row (families #25–#154, the 5 sponsored ones #26–#30, their packets re-sent). Since then: the dropdown no longer offers Approved for a row without a number (`manualStatusOptions`), approve and claim are guarded as above, and the Approvals page shows a failed approval instead of closing. Backup of every season row taken before the repair: `platform-backups/christmas-alive-2026-11-08-sponsorships-pre-number-repair.json`.
- **2026-12-07 incident — families nobody could claim.** Returning a family to the list (All families → Return to list) cleared the sponsor but left its row in `christmas-alive-claims`. That row's unique index is the race guard, so every later claim failed as "just sponsored by someone else" while the family still showed as available. A sponsor tried families 17 and 154 seven times and gave up. The status dropdown could also move an Adopted row back to Approved, which kept both the sponsor and the lock (families 153 and 154, set 2026-11-10). Fixed: Return to list now releases the lock first (see the 2026-12-14 entry: it goes through the `christmas-alive-release-claim` WebAPI), and an Adopted row's dropdown offers only Adopted. The stale locks for 17, 157, 202 and 210 were deleted (backup: `docs/platform-backups/christmas-alive-2026-12-07-stale-claim-locks.json`). **To check for stale locks:** any Approved sponsorship whose id appears as `Sponsorship ID` in `christmas-alive-claims`.
- **2026-12-11 → 12-14 — Return to list never worked for CA Admins.** Two bugs in turn. (1) The lock lookup added on 2026-12-07 called `searchSubmissions` without `search.include`; the SDK reads `include.length` unguarded and threw before sending anything, so the click silently did nothing (family 240). (2) With that fixed, the portal's own lock DELETE got `403 Only administrators may delete a submitted record` for every CA Admin (families 17 and 240; found in LogHub) — a platform rule, whatever the form's Submission Modification policy says. Space admins were never affected, which is why testing as one missed it. Fixed 2026-12-14: the lock is released by the `christmas-alive-release-claim` WebAPI, and `releaseClaim` (`helpers/christmasAlive.js`) only writes the status once it answers `ok: true`. Tests: `frontend-testing/christmas-alive/release-claim.test.mjs`, plus `frontend-testing/unit/sdk-search-include.test.mjs`, which fails any portal `searchSubmissions` call without `include`. Run `yarn test:unit` in `frontend-testing/`. **Rule: the portal must never delete a submission as a non-admin — go through a WebAPI.**
- **2026-12-09 incident — rejected families still on sponsors' lists.** Between 2026-11-18 and 2026-12-06 nine sponsored families were moved out of Adopted from the All families status dropdown (before the 2026-12-07 lock): 128, 136, 160, 165, 168, 192, 218, 237 to Rejected and 255 to Pending (the "adults-only back to Pending" pass). Each kept its sponsor, and `CA - My Sponsorships` and the packet WebAPI checked only Sponsor Username, so those sponsors still saw the family and its address. 255 was then set back to Approved with sponsor and claim lock intact — a family nobody could claim. Fixed: `CA - My Sponsorships` filters its `Items` to Status = Adopted (in the output expression; there is no Season+Sponsor+Status index); `christmas-alive-packet` also requires Adopted (pre-change tree: `docs/platform-backups/webapi-2026-12-09-christmas-alive-packet-pre-status-guard.xml`); the dropdown is now locked for **any** row that names a sponsor, not just Adopted ones (`manualStatusOptions`). 255 was put back to Adopted for its sponsor by PATCH (no emails). The eight Rejected rows keep their sponsor fields on purpose, as the record of who had them. **Process:** to reject or pull back a sponsored family, Return to list first, then change the status, and tell the sponsor. **To check:** any sponsorship with a Sponsor Username whose Status is not Adopted.
- **Re-sending a packet** re-arms the 7-day nudge too, so the sponsor gets a second check-in. Clear `Packet Sent At` with a **PUT** (the portal's `updateSubmission`) — a PATCH clears the field but does not fire the Submission Updated workflows.

- **Event details are hard-coded** — see checklist step 2.
- **`Affiliates Retrieve`** (Nominating Organization dropdown) sets no limit, so the platform default of **25** applies. Fine at 8 affiliates; add a limit before the list grows past 25. The operation is shared with the volunteers form.
- **`CA - Remove Nominator`** puts the username straight into the request path. CA Admins are trusted; validating the username first would be a cheap hardening.
- **SWAT Captain Management** adds/removes members through the Core API, which needs space-level *Team Membership Modification* (space admins only). A SWAT leader who is not a space admin may get an error adding a captain — untested. Nominator Management's integration pattern would fix it.
- **Pickup Reminder** is button-triggered (no scheduler in this space); pressing it twice only emails sponsors not yet reached.
- **Sponsor Nudge** uses a 7-day deferral. Whether a waiting run survives edits to the tree is unconfirmed (its node ids were renamed on 2026-10-05 while test runs were waiting — check whether those nudges sent on Oct 8 / Oct 12). Until that's known, avoid editing it while real nudges are pending mid-season.
