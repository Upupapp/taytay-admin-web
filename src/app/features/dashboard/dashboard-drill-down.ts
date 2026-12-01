import type {
  AccountVerificationStatus,
  AssistanceRequestStatus,
  AssistanceStage,
  AttentionKind,
  BarangayId,
  DashboardFilter,
  ProgramCategory,
} from '@domain/index';

export interface DrillDown {
  readonly route: string;
  readonly queryParams: Readonly<Record<string, string>>;
}

/**
 * Where each figure traces to.
 *
 * Routes live here, in the feature, rather than in the domain — the domain has
 * no business knowing this application's URLs. What it does know is the
 * *situation* (`AttentionKind`, a status, a barangay), and this module turns
 * that into a destination.
 *
 * The dashboard filter is carried into every drill-down, which is what makes
 * the acceptance rule hold: the list a metric opens is constrained exactly as
 * the metric was, so the count and the records cannot disagree.
 */
function base(filter: DashboardFilter): Record<string, string> {
  const params: Record<string, string> = {};
  if (filter.barangayId) {
    params['barangay'] = filter.barangayId;
  }
  if (filter.category) {
    params['category'] = filter.category;
  }
  return params;
}

export function requestsDrillDown(
  filter: DashboardFilter,
  extra: Readonly<Record<string, string>> = {},
): DrillDown {
  return { route: '/assistance-requests', queryParams: { ...base(filter), ...extra } };
}

/** One stage of "Applications by stage": the requests in any of its statuses (DL-299). */
export function stageDrillDown(filter: DashboardFilter, stage: AssistanceStage): DrillDown {
  return requestsDrillDown(filter, { stage });
}

export function statusDrillDown(
  filter: DashboardFilter,
  status: AssistanceRequestStatus,
): DrillDown {
  return requestsDrillDown(filter, { status });
}

export function barangayDrillDown(filter: DashboardFilter, barangayId: BarangayId): DrillDown {
  // The row's own barangay wins over the filter's: clicking "Dolores" means
  // Dolores, even if the filter was set to something else.
  return {
    route: '/assistance-requests',
    queryParams: { ...base(filter), barangay: barangayId },
  };
}

/**
 * The releases behind the period's payout figures — the amount, the goods and the residents served:
 * handed over (released, claimed or completed) within the period, by the date they were handed over
 * (`DL-186`). Until then this opened `status=released` and dropped claimed and completed ones.
 */
function handedOver(filter: DashboardFilter): Record<string, string> {
  const params: Record<string, string> = { ...base(filter), group: 'handed-over' };
  if (filter.period !== undefined && filter.period !== 'all-time') {
    params['period'] = filter.period;
  }
  return params;
}

export function handedOverDrillDown(filter: DashboardFilter): DrillDown {
  return { route: '/releases', queryParams: handedOver(filter) };
}

/** One row of the money-by-programme table: the handed-over releases of that programme type. */
export function categoryDrillDown(filter: DashboardFilter, category: ProgramCategory): DrillDown {
  return {
    route: '/releases',
    queryParams: { ...handedOver(filter), category },
  };
}

/**
 * One row of the accounts-by-verification table: the open residents' accounts with that status,
 * which is exactly what the row counted (`DL-186`). The app's figures are not narrowed by the
 * dashboard filter, so none of it is carried.
 */
export function verificationDrillDown(status: AccountVerificationStatus): DrillDown {
  return { route: '/users', queryParams: { verification: status } };
}

/** Where a payout is planned: releases approved and waiting for a session (`DL-185`). */
export const SCHEDULE_PAYOUTS: DrillDown = {
  route: '/releases',
  queryParams: { status: 'for-release' },
};

/** Recording a request is the intake form itself, not a list with a flag nobody reads. */
export const RECORD_REQUEST: DrillDown = { route: '/assistance-requests/new', queryParams: {} };

export function releasesDrillDown(
  filter: DashboardFilter,
  extra: Readonly<Record<string, string>> = {},
): DrillDown {
  return { route: '/releases', queryParams: { ...base(filter), ...extra } };
}

/** Each attention signal opens exactly the records it counted. */
export function attentionDrillDown(kind: AttentionKind, filter: DashboardFilter): DrillDown {
  switch (kind) {
    case 'awaiting-approval':
      return statusDrillDown(filter, 'endorsed');
    case 'returned-to-applicant':
      return statusDrillDown(filter, 'returned');
    case 'missing-requirements':
      // `open` is the request list's own key for its "open requests only" box (`DL-185`); the list
      // sends `missingRequirements` as `owing_document`, the figure's own rule (`DL-186`).
      return requestsDrillDown(filter, { open: 'true', missingRequirements: 'true' });
    case 'payout-due':
      return releasesDrillDown(filter, { status: 'scheduled' });
    case 'unclaimed-payout':
      return releasesDrillDown(filter, { status: 'unclaimed' });
    case 'referral-unanswered':
      // The referral list reads no barangay or programme type; it says so rather than dropping
      // them (`DL-186`).
      return { route: '/referrals', queryParams: { ...base(filter), status: 'sent' } };
  }
}
