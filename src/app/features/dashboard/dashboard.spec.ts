import { Component, Injectable, type Provider } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom, map, NEVER, of, Subject, type Observable } from 'rxjs';
import { vi } from 'vitest';

import { SessionState } from '@core/auth/session-state';
import { SessionStore } from '@core/auth/session.store';
import { APP_ENVIRONMENT } from '@core/config/app-environment.token';
import { LiveUpdates } from '@core/live/live-updates';
import { MockDashboardRepository } from '@data/mock/mock-dashboard.repository';
import {
  ACCESS_CONTEXT,
  asId,
  DASHBOARD_REPOSITORY,
  emptyPage,
  GOVERNANCE_REPOSITORY,
  PermissionDeniedError,
  ROLE_DEFINITIONS,
  sortAttention,
  STAFF_REPOSITORY,
  toAuthenticatedUser,
  UNSERVED_PORTS,
  type AttentionSignal,
  type AuthenticatedUser,
  type BarangayId,
  type DashboardFilter,
  type DashboardSummary,
  type Page,
  type StaffRepository,
  type StaffRole,
  type StaffUser,
  type StaffUserId,
  type SignInOutcome,
} from '@domain/index';
import type { AppEnvironment } from '@env/environment.model';

import { DASHBOARD_COPY } from './dashboard.copy';
import {
  attentionDrillDown,
  RECORD_REQUEST,
  SCHEDULE_PAYOUTS,
  statusDrillDown,
} from './dashboard-drill-down';
// The figures and the lists they open are checked against each other: a spec is where the two meet.
import { readRequestQuery } from '@features/requests/request-list-page';
import { readReleaseQuery } from '@features/releases/release-list-page';
import { ACTIVITY_TOPICS } from './dashboard-health';
import { DASHBOARD_TOPICS, DashboardPage, readFilter } from './dashboard-page';

const TEST_ENVIRONMENT: AppEnvironment = {
  name: 'local-mock',
  production: false,
  appName: 'Test',
  apiBaseUrl: '/api',
  dataSource: 'mock',
  firebaseWebApiKey: null,
  mockLatencyMs: 0,
  enableDevTools: false,
};

const SAN_JUAN = asId<BarangayId>('brgy-san-juan');

function staffUser(role: StaffRole, barangayId: BarangayId | null = null): StaffUser {
  return {
    id: asId<StaffUserId>('staff-test'),
    name: { first: 'Test', middle: null, last: 'User', suffix: null },
    email: 'test@example.gov.ph',
    role,
    position: 'Tester',
    barangayId,
    additionalPermissions: [],
    isActive: true,
    lastSignInAt: null,
    audit: {
      createdAt: '2026-01-01T00:00:00.000Z' as StaffUser['audit']['createdAt'],
      createdBy: null,
      updatedAt: '2026-01-01T00:00:00.000Z' as StaffUser['audit']['updatedAt'],
      updatedBy: null,
    },
  };
}

function repository(user: StaffUser | null): StaffRepository {
  const authenticated = user ? toAuthenticatedUser(user) : null;
  return {
    list: (): Observable<Page<StaffUser>> => of(emptyPage<StaffUser>()),
    getById: (): Observable<StaffUser | null> => of(user),
    currentUser: (): Observable<AuthenticatedUser | null> => of(authenticated),
    signIn: (): Observable<SignInOutcome> =>
      of({ kind: 'authenticated', user: authenticated as AuthenticatedUser }),
    completeMfa: (): Observable<AuthenticatedUser> => of(authenticated as AuthenticatedUser),
    signOut: (): Observable<void> => of(undefined),
  };
}

@Component({ template: 'stub' })
class StubPage {}

/**
 * The dry run's payouts (2026-11-09): ₱3,000.50 to one person and a release of goods to another,
 * both under one programme type.
 */
@Injectable()
class CentavoDashboardRepository extends MockDashboardRepository {
  override summary(filter: DashboardFilter): Observable<DashboardSummary> {
    return super.summary(filter).pipe(
      map((summary) => ({
        ...summary,
        payouts:
          summary.payouts === null
            ? null
            : {
                ...summary.payouts,
                residentsServedInPeriod: 2,
                disbursedInPeriod: { centavos: 300_050, currency: 'PHP' as const },
                goodsReleasedInPeriod: 1,
                disbursedByCategory: [
                  {
                    category: 'medical-assistance' as const,
                    amount: { centavos: 300_050, currency: 'PHP' as const },
                    count: 1,
                    goodsCount: 1,
                  },
                ],
              },
      })),
    );
  }
}

async function setUp(
  role: StaffRole | null = 'mswdo-head',
  barangayId: BarangayId | null = null,
  url = '/dashboard',
  dashboard: typeof MockDashboardRepository = MockDashboardRepository,
  extra: readonly Provider[] = [],
): Promise<ComponentFixture<DashboardPage>> {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'dashboard', component: DashboardPage },
        { path: 'assistance-requests', component: StubPage },
        { path: 'releases', component: StubPage },
        { path: '**', component: StubPage },
      ]),
      { provide: APP_ENVIRONMENT, useValue: TEST_ENVIRONMENT },
      { provide: ACCESS_CONTEXT, useExisting: SessionState },
      {
        provide: STAFF_REPOSITORY,
        useValue: repository(role ? staffUser(role, barangayId) : null),
      },
      { provide: DASHBOARD_REPOSITORY, useClass: dashboard },
      { provide: UNSERVED_PORTS, useValue: [] },
      { provide: GOVERNANCE_REPOSITORY, useValue: { auditRows: () => of(ACTIVITY) } },
      ...extra,
    ],
  });
  await firstValueFrom(TestBed.inject(SessionStore).load());
  await TestBed.inject(Router).navigateByUrl(url);
  const fixture = TestBed.createComponent(DashboardPage);
  await fixture.whenStable();
  return fixture;
}

const html = (fixture: ComponentFixture<DashboardPage>) => fixture.nativeElement as HTMLElement;

/** One row of the office's audit trail, as the recent-activity panel reads it. */
const ACTIVITY = {
  items: [
    {
      id: 'audit-1',
      summary: 'Approved request AR-2026-000014.',
      actorName: 'Ana Cruz',
      occurredAt: '2026-07-31T02:00:00.000Z',
    },
  ],
  hasMore: false,
  nextCursor: null,
};

/* ── "what needs attention now?" ──────────────────────────────────────────── */

describe('the dashboard answers "what needs attention now?" first', () => {
  it('puts the attention list before the analytics', async () => {
    const element = html(await setUp('mswdo-head'));
    const body = element.innerHTML;
    const attentionAt = body.indexOf('attention-heading');
    const panelsAt = body.indexOf('class="panels"');
    expect(attentionAt).toBeGreaterThan(-1);
    expect(panelsAt).toBeGreaterThan(-1);
    expect(attentionAt).toBeLessThan(panelsAt);
  });

  it('names an action rather than a status code', async () => {
    // "3 requests waiting for approval", not "3 endorsed".
    const element = html(await setUp('mswdo-head'));
    expect(element.querySelector('.attention__list')?.textContent).toContain(
      'waiting for approval',
    );
  });

  it('gives the sums once, in tiles under the list as the board draws them (DL-233)', async () => {
    const element = html(await setUp('mswdo-head'));
    const panel = element.querySelector('.attention');
    const totals = panel?.querySelector('.attention__totals');
    const list = panel?.querySelector('.attention__list');

    expect(totals).not.toBeNull();
    expect(list).not.toBeNull();
    // The list comes first in reading order; the tiles sum it at the foot.
    expect(
      totals !== null && totals !== undefined && list !== null && list !== undefined
        ? list.compareDocumentPosition(totals) & Node.DOCUMENT_POSITION_FOLLOWING
        : 0,
    ).toBeTruthy();
    expect(panel?.querySelector('.attention__group-total')).toBeNull();
  });

  it('gives every signal a drill-down into the records it counted', async () => {
    const element = html(await setUp('mswdo-head'));
    const actions = Array.from(element.querySelectorAll<HTMLAnchorElement>('.attention__action'));
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) {
      expect(action.getAttribute('href')).toBeTruthy();
    }
  });

  it('states severity in words, not by colour alone', async () => {
    const element = html(await setUp('mswdo-head'));
    const severities = Array.from(element.querySelectorAll('.attention__severity')).map((n) =>
      n.textContent?.trim(),
    );
    expect(severities.length).toBeGreaterThan(0);
    for (const label of severities) {
      expect(Object.values(DASHBOARD_COPY.severityLabel)).toContain(label);
    }
  });

  it('shows a signal only to someone who can act on it', async () => {
    // An intake officer cannot approve or release, so those signals are not
    // their to-do list.
    const intake = html(await setUp('intake-officer'));
    const text = intake.querySelector('.attention')?.textContent ?? '';
    expect(text).not.toContain('waiting for approval');
    expect(text).not.toContain('not yet released');
  });

  it('explains an empty list caused by role rather than by calm', async () => {
    // The auditor is read-only: nothing is theirs to action, but work exists.
    const element = html(await setUp('auditor'));
    expect(element.querySelector('.attention__clear-body')?.textContent).toContain(
      DASHBOARD_COPY.attentionNothingForRole,
    );
  });
});

describe('sortAttention', () => {
  const signal = (
    kind: AttentionSignal['kind'],
    severity: AttentionSignal['severity'],
    count: number,
  ): AttentionSignal => ({ kind, severity, count, permission: 'request.view', basis: 'A test.' });

  it('puts critical before warning before info', async () => {
    const sorted = sortAttention([
      signal('referral-unanswered', 'info', 99),
      signal('returned-to-applicant', 'warning', 1),
      signal('awaiting-approval', 'critical', 1),
    ]);
    expect(sorted.map((s) => s.severity)).toEqual(['critical', 'warning', 'info']);
  });

  it('breaks ties by size, so the biggest pile is first', async () => {
    const sorted = sortAttention([
      signal('returned-to-applicant', 'warning', 2),
      signal('unclaimed-payout', 'warning', 9),
    ]);
    expect(sorted.map((s) => s.count)).toEqual([9, 2]);
  });
});

/* ── metrics trace to records ─────────────────────────────────────────────── */

describe('every metric traces back to filtered records', () => {
  it('makes each headline figure a link', async () => {
    const element = html(await setUp('mswdo-head'));
    const metrics = Array.from(element.querySelectorAll<HTMLAnchorElement>('a.metric'));
    expect(metrics).toHaveLength(4);
    for (const metric of metrics) {
      expect(metric.getAttribute('href')).toBeTruthy();
    }
  });

  it('carries the dashboard filter into the drill-down', async () => {
    // This is the property that stops a number and its records disagreeing.
    const element = html(await setUp('mswdo-head', null, '/dashboard?barangay=brgy-dolores'));
    const metric = element.querySelector<HTMLAnchorElement>('a.metric');
    expect(metric?.getAttribute('href')).toContain('barangay=brgy-dolores');
  });

  it('sends the awaiting-approval figure to exactly the endorsed requests', async () => {
    const drill = statusDrillDown({ barangayId: SAN_JUAN }, 'endorsed');
    expect(drill.route).toBe('/assistance-requests');
    expect(drill.queryParams).toEqual({ barangay: SAN_JUAN, status: 'endorsed' });
  });

  it('routes each attention kind to the records it counted', async () => {
    expect(attentionDrillDown('awaiting-approval', {}).queryParams).toEqual({ status: 'endorsed' });
    expect(attentionDrillDown('returned-to-applicant', {}).queryParams).toEqual({
      status: 'returned',
    });
    expect(attentionDrillDown('payout-due', {}).route).toBe('/releases');
    expect(attentionDrillDown('unclaimed-payout', {}).queryParams).toEqual({
      status: 'unclaimed',
    });
    expect(attentionDrillDown('referral-unanswered', {}).route).toBe('/referrals');
  });

  it('opens each figure with the keys its list reads (DL-185)', async () => {
    const reader = (params: Readonly<Record<string, string>>) => ({
      get: (name: string) => params[name] ?? null,
    });
    const element = html(await setUp('mswdo-head', null, '/dashboard?barangay=brgy-dolores'));
    const open = element.querySelector<HTMLAnchorElement>('a.metric[href^="/assistance-requests"]');
    const href = new URL(open?.getAttribute('href') ?? '', 'http://console.test');
    const query = readRequestQuery({ get: (name) => href.searchParams.get(name) });
    // `open`, the list's own key — the figure used to send `openOnly`, which nothing read.
    expect(query.filter).toEqual({ openOnly: true, barangayId: 'brgy-dolores' });

    // Applied now, not merely named: the API reads both (`DL-186`).
    const missing = attentionDrillDown('missing-requirements', {});
    expect(readRequestQuery(reader(missing.queryParams)).filter).toEqual({
      openOnly: true,
      owingDocument: true,
    });

    const due = attentionDrillDown('payout-due', { barangayId: SAN_JUAN });
    expect(readReleaseQuery(reader(due.queryParams)).filter).toEqual({
      status: 'scheduled',
      barangayId: SAN_JUAN,
    });
  });

  it('opens the released figure as everything handed over in the period, not only "released" (DL-186)', async () => {
    const element = html(
      await setUp('mswdo-head', null, '/dashboard?period=last-90-days&category=medical-assistance'),
    );
    const disbursed = Array.from(
      element.querySelectorAll<HTMLAnchorElement>('a.metric[href^="/releases"]'),
    ).find((link) => link.textContent?.includes(DASHBOARD_COPY.disbursed));
    const href = new URL(disbursed?.getAttribute('href') ?? '', 'http://console.test');
    expect(readReleaseQuery({ get: (name) => href.searchParams.get(name) }).filter).toEqual({
      statusGroup: 'handed-over',
      period: 'last-90-days',
      category: 'medical-assistance',
    });
  });

  it('states the rule each signal counted by, as the counter gave it (DL-98)', async () => {
    const fixture = await setUp('mswdo-head');
    const element = html(fixture);
    // Folded behind its button (DL-233): it is there, and the button unfolds it.
    const how = element.querySelector<HTMLButtonElement>('.attention__how');
    expect(how?.getAttribute('aria-expanded')).toBe('false');
    expect(element.querySelector('.attention__basis')?.hasAttribute('hidden')).toBe(true);
    how?.click();
    await fixture.whenStable();
    expect(how?.getAttribute('aria-expanded')).toBe('true');
    expect(element.querySelector('.attention__basis')?.hasAttribute('hidden')).toBe(false);
    const bases = Array.from(element.querySelectorAll('.attention__basis')).map(
      (node) => node.textContent?.trim() ?? '',
    );
    expect(bases.length).toBeGreaterThan(0);
    for (const basis of bases) {
      expect(basis.startsWith(DASHBOARD_COPY.attentionBasis)).toBe(true);
      expect(basis.length).toBeGreaterThan(DASHBOARD_COPY.attentionBasis.length + 10);
    }
  });

  it('makes every breakdown row a drill-down too', async () => {
    const element = html(await setUp('mswdo-head'));
    const rows = element.querySelectorAll('.chart__link');
    expect(rows.length).toBeGreaterThan(0);
  });
});

/* ── filter state ─────────────────────────────────────────────────────────── */

describe('drill-down filter state lives in the URL', () => {
  it('reads a valid filter from query params', () => {
    const params = new Map([
      ['barangay', 'brgy-san-juan'],
      ['category', 'medical-assistance'],
      ['period', 'last-30-days'],
    ]);
    expect(readFilter({ get: (n) => params.get(n) ?? null })).toEqual({
      barangayId: 'brgy-san-juan',
      category: 'medical-assistance',
      period: 'last-30-days',
    });
  });

  it('degrades junk to no filter rather than throwing or guessing', async () => {
    const params = new Map([
      ['barangay', 'brgy-nowhere'],
      ['category', 'not-a-category'],
      ['period', 'yesterday'],
    ]);
    expect(readFilter({ get: (n) => params.get(n) ?? null })).toEqual({});
  });

  it('treats absent params as no filter', () => {
    expect(readFilter({ get: () => null })).toEqual({});
  });

  it('offers a clear control only when something is filtered', async () => {
    const plain = html(await setUp('mswdo-head'));
    expect(plain.textContent).not.toContain(DASHBOARD_COPY.clearFilter);

    const filtered = html(await setUp('mswdo-head', null, '/dashboard?barangay=brgy-dolores'));
    expect(filtered.textContent).toContain(DASHBOARD_COPY.clearFilter);
    expect(filtered.textContent).toContain(DASHBOARD_COPY.filterAppliedNotice);
  });

  it('recomputes the figures when the filter changes', async () => {
    const all = html(await setUp('mswdo-head'));
    const allOpen = all.querySelector('.metric__value')?.textContent?.trim();

    const dolores = html(await setUp('mswdo-head', null, '/dashboard?barangay=brgy-dolores'));
    const doloresOpen = dolores.querySelector('.metric__value')?.textContent?.trim();

    expect(allOpen).not.toEqual(doloresOpen);
  });
});

/* ── quick actions and access ─────────────────────────────────────────────── */

describe('quick actions respect permission', () => {
  it('offers recording a request to an intake officer', async () => {
    const element = html(await setUp('intake-officer'));
    expect(element.querySelector('.quick__actions')?.textContent).toContain(
      DASHBOARD_COPY.recordRequest,
    );
  });

  it('does not offer payout scheduling to someone who cannot schedule', async () => {
    const element = html(await setUp('intake-officer'));
    expect(element.querySelector('.quick__actions')?.textContent).not.toContain(
      DASHBOARD_COPY.schedulePayouts,
    );
  });

  it('sends "Record a request" to the intake form and "Schedule payouts" to what awaits a session (DL-185)', () => {
    expect(RECORD_REQUEST).toEqual({ route: '/assistance-requests/new', queryParams: {} });
    // `pending` was renamed `for-release` in TAB 17; the old word filtered nothing.
    expect(SCHEDULE_PAYOUTS.route).toBe('/releases');
    expect(
      readReleaseQuery({ get: (name) => SCHEDULE_PAYOUTS.queryParams[name] ?? null }).filter,
    ).toEqual({
      status: 'for-release',
    });
  });

  it('offers payout scheduling to the disbursing officer', async () => {
    const element = html(await setUp('release-officer'));
    expect(element.querySelector('.quick__actions')?.textContent).toContain(
      DASHBOARD_COPY.schedulePayouts,
    );
  });
});

describe('dashboard data is access-controlled like every other repository', () => {
  function repo(user: AuthenticatedUser | null): MockDashboardRepository {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: APP_ENVIRONMENT, useValue: TEST_ENVIRONMENT },
        { provide: ACCESS_CONTEXT, useValue: { currentUser: () => user } },
        MockDashboardRepository,
      ],
    });
    return TestBed.inject(MockDashboardRepository);
  }

  function authenticated(role: StaffRole, barangayId: BarangayId | null = null): AuthenticatedUser {
    const definition = ROLE_DEFINITIONS[role];
    return {
      id: asId<StaffUserId>('staff-x'),
      displayName: 'Test',
      email: 'test@example.gov.ph',
      role,
      roleLabel: definition.label,
      position: 'Tester',
      barangayId,
      scope: definition.scope,
      permissions: new Set(definition.permissions),
    };
  }

  it('refuses an anonymous caller', async () => {
    // Aggregate counts are still information about residents. Before TAB 06
    // this repository had no check at all.
    await expect(firstValueFrom(repo(null).summary({}))).rejects.toThrow(PermissionDeniedError);
  });

  it('confines a barangay link to their own barangay figures', async () => {
    const scoped = await firstValueFrom(repo(authenticated('barangay-link', SAN_JUAN)).summary({}));
    const wide = await firstValueFrom(repo(authenticated('mswdo-head')).summary({}));

    expect(scoped.requestsByBarangay.every((row) => row.barangayId === SAN_JUAN)).toBe(true);
    expect(wide.requestsByBarangay.length).toBeGreaterThan(scoped.requestsByBarangay.length);
  });

  it('echoes the applied filter so the view can prove what produced the numbers', async () => {
    const summary = await firstValueFrom(
      repo(authenticated('mswdo-head')).summary({ barangayId: SAN_JUAN }),
    );
    expect(summary.appliedFilter).toEqual({ barangayId: SAN_JUAN });
    expect(summary.requestsByBarangay.every((row) => row.barangayId === SAN_JUAN)).toBe(true);
  });

  it('keeps the headline count and the status breakdown in agreement', async () => {
    // If these ever diverge, the dashboard is lying about its own data.
    const summary = await firstValueFrom(repo(authenticated('mswdo-head')).summary({}));
    const endorsed = summary.requestsByStatus.find((row) => row.status === 'endorsed')?.count ?? 0;
    expect(summary.awaitingApproval).toBe(endorsed);
  });

  it('omits zero-count signals instead of showing a wall of noughts', async () => {
    const summary = await firstValueFrom(repo(authenticated('mswdo-head')).summary({}));
    for (const signal of summary.attention) {
      expect(signal.count).toBeGreaterThan(0);
    }
  });
});

/* ── what a reader's lists would refuse is absent, not zero (DL-182) ─────── */

describe('payouts and the residents’ app are absent for a reader who cannot open them', () => {
  function repo(role: StaffRole, barangayId: BarangayId | null = null): MockDashboardRepository {
    const definition = ROLE_DEFINITIONS[role];
    const user: AuthenticatedUser = {
      id: asId<StaffUserId>('staff-x'),
      displayName: 'Test',
      email: 'test@example.gov.ph',
      role,
      roleLabel: definition.label,
      position: 'Tester',
      barangayId,
      scope: definition.scope,
      permissions: new Set(definition.permissions),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: APP_ENVIRONMENT, useValue: TEST_ENVIRONMENT },
        { provide: ACCESS_CONTEXT, useValue: { currentUser: () => user } },
        MockDashboardRepository,
      ],
    });
    return TestBed.inject(MockDashboardRepository);
  }

  it('gives payout figures only to a reader of the release list', async () => {
    for (const role of ['intake-officer', 'social-worker', 'barangay-link'] as const) {
      const summary = await firstValueFrom(repo(role, SAN_JUAN).summary({}));
      expect(summary.payouts, role).toBeNull();
      expect(
        summary.attention.some((s) => s.kind === 'payout-due'),
        role,
      ).toBe(false);
    }
    for (const role of ['mswdo-head', 'release-officer', 'auditor'] as const) {
      expect((await firstValueFrom(repo(role).summary({}))).payouts, role).not.toBeNull();
    }
  });

  it('sums money only, and counts goods beside it (DL-93)', async () => {
    const payouts = (await firstValueFrom(repo('mswdo-head').summary({}))).payouts;
    expect(payouts?.goodsReleasedInPeriod).toBeGreaterThan(0);
    expect(Number.isInteger(payouts?.disbursedInPeriod.centavos)).toBe(true);
    const goodsRows = payouts?.disbursedByCategory.filter((row) => row.goodsCount > 0) ?? [];
    expect(goodsRows.length).toBeGreaterThan(0);
  });

  it('counts a caseload’s own requests and nothing else', async () => {
    const caseload = await firstValueFrom(repo('social-worker').summary({}));
    const office = await firstValueFrom(repo('mswdo-head').summary({}));
    expect(caseload.openRequests).toBeLessThan(office.openRequests);
  });

  it('gives the residents’ app only to whoever holds its keys', async () => {
    expect((await firstValueFrom(repo('mswdo-head').summary({}))).residentApp).toBeNull();
    const app = (await firstValueFrom(repo('system-administrator').summary({}))).residentApp;
    expect(app?.accounts?.registered).toBeGreaterThan(0);
    expect(app?.verificationsWaiting).toBeGreaterThan(0);
    expect(app?.digitalIdsActive).not.toBeNull();
    const accounts = app?.accounts;
    if (accounts) {
      const { unverified, pending, verified, rejected } = accounts.byVerification;
      expect(unverified + pending + verified + rejected).toBe(accounts.registered);
    }
  });

  it('says payout figures are not shown, rather than showing zeroes or a link that bounces', async () => {
    const element = html(await setUp('intake-officer'));
    expect(element.querySelector('.metrics')?.textContent).toContain(
      DASHBOARD_COPY.payoutsNotShown,
    );
    expect(element.textContent).not.toContain(DASHBOARD_COPY.scheduledPayouts);
    expect(element.querySelector('a.metric[href^="/releases"]')).toBeNull();
    expect(element.querySelector('.app-figures')).toBeNull();
  });

  it('shows the administrator the app, each figure a link to the list it counts', async () => {
    const element = html(await setUp('system-administrator'));
    const section = element.querySelector('.app-figures');
    expect(section?.textContent).toContain(DASHBOARD_COPY.residentAppNotice);
    const links = Array.from(section?.querySelectorAll<HTMLAnchorElement>('a.metric') ?? []).map(
      (link) => link.getAttribute('href'),
    );
    expect(links).toEqual(['/users', '/verification', '/digital-ids']);
    expect(section?.querySelector('table')).not.toBeNull();
  });

  it('opens each verification row as the accounts with that status, which it counted (DL-186)', async () => {
    const element = html(await setUp('system-administrator'));
    const rows = Array.from(element.querySelectorAll<HTMLAnchorElement>('.app-figures table a'));
    for (const status of ['unverified', 'pending', 'verified', 'rejected'] as const) {
      const row = rows.find((link) =>
        link.textContent?.includes(DASHBOARD_COPY.verificationStatus[status]),
      );
      expect(row?.getAttribute('href'), status).toBe(`/users?verification=${status}`);
    }
    // The review queue keeps its own figure, which counts reviews rather than accounts.
    expect(
      element.querySelector<HTMLAnchorElement>('.app-figures a.metric[href="/verification"]'),
    ).not.toBeNull();
  });
});

/* ── Money said as money, goods as a count (dry run 2026-11-09, defects 7 and 8) ── */

describe('the released figures', () => {
  it('says a programme type’s amount to the centavo, as the one peso formatter does', async () => {
    const element = html(await setUp('mswdo-head', null, '/dashboard', CentavoDashboardRepository));
    const text = element.textContent ?? '';

    // It used to read ₱3,001, from a formatter of its own that dropped the centavos (rule 6).
    expect(text).toContain('₱3,000.50 and 1 release of goods');
    expect(text).not.toContain('₱3,001');
  });

  it('does not count a goods recipient among the people the money went to (DL-93)', async () => {
    const element = html(await setUp('mswdo-head', null, '/dashboard', CentavoDashboardRepository));
    const released = [...element.querySelectorAll('a.metric')].find((link) =>
      link.textContent?.includes(DASHBOARD_COPY.disbursed),
    );

    expect(released?.textContent).toContain('₱3,000.50');
    expect(released?.textContent).toContain('Money or goods to 2 beneficiaries.');
    expect(released?.textContent).toContain(
      'The amount is money only; 1 release of goods is counted, not valued.',
    );
    expect(released?.textContent).not.toContain('Across 2 beneficiaries');
  });

  it('keeps the plain sentence when every release was money', () => {
    expect(DASHBOARD_COPY.disbursedHint(1, 0)).toBe('Across 1 beneficiary.');
    expect(DASHBOARD_COPY.disbursedHint(3, 0)).toBe('Across 3 beneficiaries.');
  });
});

/* ── live updates (DL-222) ────────────────────────────────────────────────── */

let summaryReads = 0;

@Injectable()
class CountingDashboardRepository extends MockDashboardRepository {
  override summary(filter: DashboardFilter): Observable<DashboardSummary> {
    summaryReads += 1;
    return super.summary(filter);
  }
}

describe('the dashboard keeps itself current (DL-222)', () => {
  it('re-reads the summary quietly when a topic it counts changes', async () => {
    summaryReads = 0;
    const changes = new Subject<void>();
    const asked: (readonly string[])[] = [];
    const live = {
      changes: (topics: readonly string[]) => {
        asked.push(topics);
        // The recent-activity panel listens on the trail's topic; only the summary's fire here.
        return topics === DASHBOARD_TOPICS ? changes.asObservable() : NEVER;
      },
      noteRefreshed: vi.fn(),
      noteRefreshFailed: vi.fn(),
    };

    const fixture = await setUp('mswdo-head', null, '/dashboard', CountingDashboardRepository, [
      { provide: LiveUpdates, useValue: live },
    ]);
    expect(summaryReads).toBe(1);
    expect(asked).toContainEqual(DASHBOARD_TOPICS);
    expect(asked).toContainEqual(ACTIVITY_TOPICS);
    const refreshed = live.noteRefreshed.mock.calls.length;

    changes.next();
    // The figures stay on screen while the new ones are read: no skeleton.
    fixture.detectChanges();
    expect(html(fixture).querySelector('app-skeleton')).toBeNull();
    expect(html(fixture).querySelector('.attention__list')).not.toBeNull();

    await fixture.whenStable();
    expect(summaryReads).toBe(2);
    expect(live.noteRefreshed).toHaveBeenCalledTimes(refreshed + 1);
  });

  it('counts what its figures count: requests, payouts, referrals, the app', () => {
    expect([...DASHBOARD_TOPICS].sort()).toEqual([
      'assistance-requests',
      'digital-ids',
      'programs',
      'referrals',
      'releases',
      'users',
      'verification',
    ]);
  });
});

/* ── the two series by Manila week and day (DL-232) ───────────────────────── */

describe('the requests trend and the handover days', () => {
  it('draws eight weeks of requests with a table a screen reader can read', async () => {
    const element = html(await setUp('mswdo-head'));
    const trend = element.querySelector('app-dashboard-requests-trend');

    // With the payout figures, the releases handed over are the second line (DL-248).
    expect(trend?.querySelector('h2')?.textContent?.trim()).toBe('Received and handed over');
    expect(trend?.querySelectorAll('table tbody tr')).toHaveLength(8);
  });

  it('shows the handover days only where the payout figures are (DL-182)', async () => {
    const head = html(await setUp('mswdo-head'));
    expect(head.querySelectorAll('app-dashboard-handover tbody td')).toHaveLength(7);

    const intake = html(await setUp('intake-officer'));
    const hasPayouts = intake.querySelector('.metrics__note') === null;
    expect(intake.querySelector('app-dashboard-handover') !== null).toBe(hasPayouts);
    expect(intake.querySelector('app-dashboard-requests-trend')).not.toBeNull();
  });
});

/* ── what waits, what was decided, what happened (DL-248) ─────────────────── */

describe('the dashboard says what waits, on whom, and what was decided (DL-248)', () => {
  it('lists what waits longest in two tabs by whose move it is, in days and words', async () => {
    const fixture = await setUp();
    const page = html(fixture);
    const region = page.querySelector('app-dashboard-waiting');
    const tabs = [...(region?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])];

    expect(tabs).toHaveLength(2);
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    expect(region?.querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe(
      'waiting-tab-office',
    );
    // Each row says its wait in days and why, and opens the request it names.
    const rows = [...(region?.querySelectorAll('.waiting__row') ?? [])];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(5);
    for (const row of rows) {
      expect(row.textContent).toMatch(/Waiting \d+ days?|Since today/);
      expect(row.querySelector('a')?.getAttribute('href')).toMatch(/^\/assistance-requests\/.+/);
    }
    // No service standard has been set, so nothing anywhere is called overdue (DL-101).
    expect(page.textContent?.toLowerCase()).not.toContain('overdue');

    tabs[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await fixture.whenStable();
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'true']);
  });

  it('says outcomes as counts, never a rate or a score (DL-107)', async () => {
    const page = html(await setUp());
    const outcomes = page.querySelector('app-dashboard-outcomes')?.textContent ?? '';

    expect(outcomes).toContain('Approvals');
    expect(outcomes).toMatch(/\d+ of \d+|None decided/);
    expect(outcomes).not.toContain('%');
    expect(outcomes).toContain('Filing to hand-over');
  });

  it('leaves the hand-over time out for a reader the releases refuse, rather than a zero', async () => {
    const outcomes = html(await setUp('intake-officer')).querySelector('app-dashboard-outcomes');

    expect(outcomes?.textContent).not.toContain('Filing to hand-over');
  });

  it('draws received and handed over as two lines, each week in a table', async () => {
    const trend = html(await setUp()).querySelector('app-dashboard-requests-trend');
    const headers = [...(trend?.querySelectorAll('thead th') ?? [])].map((th) =>
      th.textContent?.trim(),
    );

    expect(headers).toEqual(['Week', 'Requests filed', 'Releases handed over']);
    expect(trend?.querySelectorAll('tbody tr')).toHaveLength(8);
    expect(trend?.querySelector('.line-chart__line--compare')).not.toBeNull();
  });

  it('shows recent activity to a reader of the audit trail, linking to it, and to nobody else', async () => {
    const head = html(await setUp('mswdo-head'));
    const activity = head.querySelector('app-dashboard-activity');

    expect(activity?.textContent).toContain('Ana Cruz');
    expect(activity?.querySelector('a')?.getAttribute('href')).toBe('/administration/audit');
    expect(html(await setUp('intake-officer')).querySelector('app-dashboard-activity')).toBeNull();
  });

  it('names how every figure is counted', async () => {
    const definitions = html(await setUp()).querySelector('details.definitions');

    expect(definitions?.querySelectorAll('dt').length).toBeGreaterThanOrEqual(6);
    expect(definitions?.textContent).toContain('Waiting longest');
  });
});

describe('Dashboard — every figure opens what it counts (DL-273)', () => {
  it('links each sum with items to its heading above, and moves focus there', async () => {
    const fixture = await setUp('mswdo-head');
    const element = html(fixture);
    const sums = [...element.querySelectorAll<HTMLAnchorElement>('.attention__totals a.tally')];
    expect(sums.length).toBeGreaterThan(0);
    for (const sum of sums) {
      const target = sum.getAttribute('href')?.split('#')[1] ?? '';
      expect(target).toMatch(/^attention-group-/);
      expect(element.querySelector(`#${target}`)?.tagName).toBe('H3');
    }
    sums[0]?.click();
    expect(document.activeElement?.id).toMatch(/^attention-group-/);
    // A sum with nothing under it has no heading to go to, and stays text.
    for (const plain of element.querySelectorAll('.attention__totals div.tally')) {
      expect(plain.querySelector('.tally__value')?.textContent?.trim()).toBe('0');
    }
  });

  it('opens the releases handed over in the period from the hand-over time', async () => {
    const element = html(await setUp('mswdo-head', null, '/dashboard?period=last-30-days'));
    const link = element.querySelector<HTMLAnchorElement>('app-dashboard-outcomes a');
    expect(link?.textContent).toContain('Filing to hand-over');
    const href = link?.getAttribute('href') ?? '';
    expect(href.startsWith('/releases?')).toBe(true);
    expect(href).toContain('group=handed-over');
    expect(href).toContain('period=last-30-days');
    // Approvals and returns are decisions in the period, which no list reads: text.
    expect(element.querySelectorAll('app-dashboard-outcomes a')).toHaveLength(1);
  });
});

/* ── Assistance at a glance (DL-298) ──────────────────────────────────────── */

describe('Dashboard — assistance at a glance (DL-298)', () => {
  const band = (fixture: ComponentFixture<DashboardPage>) =>
    html(fixture).querySelector('app-dashboard-assistance');

  it('shows applications, people served, releases and seniors, then by programme and by age', async () => {
    const element = band(await setUp('mswdo-head'));
    const names = [...(element?.querySelectorAll('.kpi-strip__name') ?? [])].map((node) =>
      (node.textContent ?? '').trim(),
    );
    expect(names.slice(0, 4)).toEqual([
      'Applications received',
      'People served',
      'Releases handed over',
      'Senior citizens served',
    ]);
    const captions = [...(element?.querySelectorAll('.chart__caption-title') ?? [])].map((node) =>
      (node.textContent ?? '').trim(),
    );
    expect(captions).toEqual(['Assistance by programme', 'People served by age']);
    // Three age bands always, youngest first: a band nobody fell in is a zero, not a gap.
    const ages = [...(element?.querySelectorAll('.chart__label') ?? [])]
      .map((node) => (node.textContent ?? '').trim())
      .filter((label) => label.includes('–') || label.includes('60 and over'));
    expect(ages).toEqual(['Children, 0–17', 'Adults, 18–59', 'Senior citizens, 60 and over']);
  });

  it('puts every filed request in exactly one stage', async () => {
    const fixture = await setUp('mswdo-head');
    const element = band(fixture);
    const stageStrip = element?.querySelectorAll('app-figure-tiles')[1];
    const values = [...(stageStrip?.querySelectorAll('.kpi-strip__value') ?? [])].map((node) =>
      Number((node.textContent ?? '').replace(/,/g, '')),
    );
    expect(values).toHaveLength(5);
    // The stages are the requests by status, regrouped: the two always add up to the same.
    const byStatus = [
      ...html(fixture).querySelectorAll('.panels > .panel:first-child td.chart__value'),
    ].map((node) => Number((node.textContent ?? '').replace(/,/g, '')));
    const sum = (list: readonly number[]) => list.reduce((total, n) => total + n, 0);
    expect(sum(values)).toBe(sum(byStatus));
    // Each stage opens the requests it counted (DL-299).
    const links = [...(stageStrip?.querySelectorAll<HTMLAnchorElement>('a.kpi-strip__cell') ?? [])];
    expect(links.map((link) => new URL(link.href).searchParams.get('stage'))).toEqual([
      'review',
      'returned',
      'approved',
      'released',
      'closed',
    ]);
    expect(values.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  it('leaves the payout figures out for a reader the release list refuses, never zero', async () => {
    const element = band(await setUp('intake-officer'));
    const names = [...(element?.querySelectorAll('.kpi-strip__name') ?? [])].map((node) =>
      (node.textContent ?? '').trim(),
    );
    expect(names).toContain('Applications received');
    expect(names).not.toContain('People served');
    expect(element?.querySelector('.assist__charts')).toBeNull();
  });

  it('opens the releases a programme row counted', async () => {
    const element = band(await setUp('mswdo-head'));
    const link = element?.querySelector<HTMLAnchorElement>('.assist__charts a.chart__link');
    expect(link?.getAttribute('href')).toMatch(/^\/releases\?.*group=handed-over.*category=/);
  });
});
