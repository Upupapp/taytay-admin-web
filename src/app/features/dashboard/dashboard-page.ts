import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';

import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map, switchMap } from 'rxjs';

import { HasPermissionDirective } from '@core/access/has-permission.directive';
import { NotConnected } from '@core/access/not-connected';
import { ServedPorts } from '@core/access/served-ports';
import { PermissionService } from '@core/access/permission.service';
import type { LiveTopic } from '@core/live/change-feed';
import { LiveUpdates } from '@core/live/live-updates';
import {
  ACCOUNT_VERIFICATION_STATUSES,
  ASSISTANCE_STATUS_CATALOG,
  DASHBOARD_PERIODS,
  DASHBOARD_REPOSITORY,
  barangayName,
  isFilterActive,
  PROGRAM_CATEGORY_LABELS,
  TAYTAY_BARANGAYS,
  toDecimal,
  type AttentionSeverity,
  type BarangayId,
  type DashboardFilter,
  type DashboardPeriod,
  type DashboardSummary,
  type ProgramCategory,
} from '@domain/index';
import { DisplayDatePipe } from '@shared/pipes/display-date.pipe';
import { liveViewState } from '@shared/state/live-view-state';
import { LOADING, valueOf, type ViewState } from '@shared/state/view-state';
import { AsyncContent } from '@shared/ui/async-content/async-content';
import { ChartTable, type ChartRow } from '@shared/ui/chart-table/chart-table';
import { Icon } from '@shared/ui/icon/icon';
import { PageHeader } from '@shared/ui/page-header/page-header';
import { PesoPipe } from '@shared/pipes/peso.pipe';

import { DashboardAssistance } from './dashboard-assistance';
import { DashboardAttention, type AttentionCard, type AttentionGroup } from './dashboard-attention';
import { DashboardActivity, DashboardOutcomes, DashboardWaiting } from './dashboard-health';
import { DASHBOARD_HEALTH_COPY } from './dashboard-health.copy';
import { DASHBOARD_COPY } from './dashboard.copy';
import { DashboardHandover, DashboardRequestsTrend } from './dashboard-trends';
import {
  attentionDrillDown,
  barangayDrillDown,
  categoryDrillDown,
  handedOverDrillDown,
  RECORD_REQUEST,
  SCHEDULE_PAYOUTS,
  releasesDrillDown,
  requestsDrillDown,
  statusDrillDown,
  verificationDrillDown,
  type DrillDown,
} from './dashboard-drill-down';

/**
 * A category's amount is said by the one peso formatter (rule 6), centavos and all. This screen had
 * its own, with no centavos, and "Released by programme type" read ₱3,001 for ₱3,000.50 beside a
 * headline of ₱3,000.50 (dry run 2026-11-09, defect 7).
 */
const PESO = new PesoPipe();

const SEVERITIES: readonly AttentionSeverity[] = ['critical', 'warning', 'info'];

/**
 * What the summary counts (`DL-222`): requests by status and barangay and the attention signals
 * built on them, payouts, unanswered referrals, programme categories, and the residents' app —
 * accounts by verification standing, the ID review queue, cards in force. A change to any of them
 * re-reads the summary quietly.
 */
export const DASHBOARD_TOPICS: readonly LiveTopic[] = [
  'assistance-requests',
  'releases',
  'referrals',
  'programs',
  'users',
  'verification',
  'digital-ids',
];

@Component({
  selector: 'app-dashboard-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DashboardAssistance,
    DashboardHandover,
    DashboardRequestsTrend,
    AsyncContent,
    ChartTable,
    DashboardActivity,
    DashboardAttention,
    DashboardOutcomes,
    DashboardWaiting,
    DisplayDatePipe,
    HasPermissionDirective,
    Icon,
    NotConnected,
    PageHeader,
    PesoPipe,
    RouterLink,
  ],
  templateUrl: './dashboard-page.html',
  styleUrl: './dashboard-page.scss',
})
export class DashboardPage {
  private readonly repository = inject(DASHBOARD_REPOSITORY);
  private readonly permissions = inject(PermissionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly live = inject(LiveUpdates);

  /** The summary report counts the whole office, so a caseload is not offered it (DL-228). */
  protected readonly offersSummaryReport = computed(
    () => this.permissions.has('report.view') && this.permissions.scope() !== 'assigned-cases',
  );

  protected readonly copy = DASHBOARD_COPY;
  protected readonly health = DASHBOARD_HEALTH_COPY;
  /** The recent-activity panel reads the office's audit trail, which only some adapter sets serve. */
  protected readonly servesAudit = inject(ServedPorts).serves('governance');
  protected readonly barangays = TAYTAY_BARANGAYS;
  /**
   * The barangay filter is offered only to a reader who may choose one: an own-barangay reader's
   * figures are already their barangay, and any other is refused (CLAUDE.md §5, data scope; DL-290).
   */
  protected readonly filtersByBarangay = computed(
    () => this.permissions.boundBarangayId() === null,
  );
  protected readonly recordRequest = RECORD_REQUEST;
  protected readonly schedulePayouts = SCHEDULE_PAYOUTS;
  protected readonly periods = DASHBOARD_PERIODS;
  protected readonly categories = Object.keys(PROGRAM_CATEGORY_LABELS) as ProgramCategory[];

  /** Filter state is read from the URL, never held privately. */
  protected readonly filter = toSignal(
    this.route.queryParamMap.pipe(map((params) => readFilter(params))),
    { initialValue: {} as DashboardFilter },
  );

  protected readonly state = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => readFilter(params)),
      // A new filter shows the skeleton; a change on the server swaps the figures in quietly.
      switchMap((filter) =>
        liveViewState(
          () => this.repository.summary(filter),
          this.live.changes(DASHBOARD_TOPICS),
          this.live,
        ),
      ),
    ),
    { initialValue: LOADING as ViewState<DashboardSummary> },
  );

  protected readonly filterActive = computed(() => isFilterActive(this.filter()));

  /**
   * Only signals this user can act on.
   *
   * Showing an intake officer "4 payouts scheduled" is noise: they cannot
   * release one. Filtering by the acting permission is what makes the list a
   * to-do rather than a news feed.
   */
  protected readonly attention = computed<readonly AttentionCard[]>(() => {
    const summary = valueOf(this.state());
    if (!summary) {
      return [];
    }
    return summary.attention
      .filter((signal) => this.permissions.has(signal.permission))
      .map((signal) => ({
        signal,
        message: this.copy.attention[signal.kind](signal.count),
        noun: this.copy.attentionNoun[signal.kind](signal.count),
        severityLabel: this.copy.severityLabel[signal.severity],
        drillDown: attentionDrillDown(signal.kind, summary.appliedFilter),
      }));
  });

  /** True when something needed attention but none of it was this user's. */
  /**
   * The same cards, under one heading per severity in the order `sortAttention` gave them, each
   * heading with the sum of its figures. Presentation only: nothing is dropped or re-ranked.
   */
  protected readonly attentionGroups = computed<readonly AttentionGroup[]>(() =>
    SEVERITIES.map((severity) => {
      const cards = this.attention().filter((card) => card.signal.severity === severity);
      return {
        severity,
        label: this.copy.severityLabel[severity],
        total: cards.reduce((sum, card) => sum + card.signal.count, 0),
        cards,
      };
    }),
  );

  protected readonly attentionHiddenByRole = computed(() => {
    const summary = valueOf(this.state());
    return summary !== null && summary.attention.length > 0 && this.attention().length === 0;
  });

  protected readonly statusRows = computed<readonly ChartRow[]>(() => {
    const summary = valueOf(this.state());
    if (!summary) {
      return [];
    }
    return summary.requestsByStatus.map((row) => {
      const drill = statusDrillDown(summary.appliedFilter, row.status);
      return {
        key: row.status,
        label: ASSISTANCE_STATUS_CATALOG[row.status].label,
        value: row.count,
        routerLink: drill.route,
        queryParams: drill.queryParams,
      };
    });
  });

  protected readonly barangayRows = computed<readonly ChartRow[]>(() => {
    const summary = valueOf(this.state());
    if (!summary) {
      return [];
    }
    return summary.requestsByBarangay.map((row) => {
      const drill = barangayDrillDown(summary.appliedFilter, row.barangayId);
      return {
        key: row.barangayId,
        label: barangayName(row.barangayId),
        value: row.count,
        routerLink: drill.route,
        queryParams: drill.queryParams,
      };
    });
  });

  /**
   * Money per programme type, with goods said beside it as a count. A category that released only
   * goods draws no bar — it has no peso figure — and says so in words, never as "₱0" (`DL-93`).
   */
  protected readonly categoryRows = computed<readonly ChartRow[]>(() => {
    const summary = valueOf(this.state());
    if (!summary?.payouts) {
      return [];
    }
    return summary.payouts.disbursedByCategory.map((row) => {
      const drill = categoryDrillDown(summary.appliedFilter, row.category);
      return {
        key: row.category,
        label: PROGRAM_CATEGORY_LABELS[row.category],
        value: toDecimal(row.amount),
        display: this.copy.categoryDisplay(PESO.transform(row.amount), row.count, row.goodsCount),
        routerLink: drill.route,
        queryParams: drill.queryParams,
      };
    });
  });

  /**
   * The app's accounts by verification standing. Each row opens the accounts list narrowed to its
   * own status — the open residents' accounts with it, exactly what the row counted (`DL-186`).
   * "Waiting for an ID review" counts accounts, not reviews: the review queue is the headline figure
   * beside it, and it keeps its own link.
   */
  protected readonly verificationRows = computed<readonly ChartRow[]>(() => {
    const accounts = valueOf(this.state())?.residentApp?.accounts;
    if (!accounts) {
      return [];
    }
    return ACCOUNT_VERIFICATION_STATUSES.map((status) => {
      const drill = verificationDrillDown(status);
      return {
        key: status,
        label: this.copy.verificationStatus[status],
        value: accounts.byVerification[status],
        routerLink: drill.route,
        queryParams: drill.queryParams,
      };
    });
  });

  /**
   * Each status's share of all the accounts, for the stacked bar drawn above the table (DL-230).
   * Decoration only: the table beneath states every figure.
   */
  protected readonly verificationShares = computed(() => {
    const rows = this.verificationRows();
    const total = rows.reduce((sum, row) => sum + row.value, 0);
    return rows.map((row) => ({ key: row.key, share: total > 0 ? (row.value / total) * 100 : 0 }));
  });

  /* ── drill-down targets for the headline figures ────────────────────────── */

  protected openRequestsLink(summary: DashboardSummary): DrillDown {
    return requestsDrillDown(summary.appliedFilter, { open: 'true' });
  }

  protected awaitingApprovalLink(summary: DashboardSummary): DrillDown {
    return statusDrillDown(summary.appliedFilter, 'endorsed');
  }

  protected scheduledPayoutsLink(summary: DashboardSummary): DrillDown {
    return releasesDrillDown(summary.appliedFilter, { status: 'scheduled' });
  }

  /** Released, claimed or completed within the period: what the amount and its hint counted. */
  protected disbursedLink(summary: DashboardSummary): DrillDown {
    return handedOverDrillDown(summary.appliedFilter);
  }

  /** "12 new in the last 30 days", or nothing when the period is every record. */
  protected accountsNew(summary: DashboardSummary, registeredInPeriod: number): string | null {
    const period = summary.appliedFilter.period ?? 'all-time';
    return period === 'all-time'
      ? null
      : this.copy.accountsNew(registeredInPeriod, this.copy.period[period]);
  }

  protected periodLabel(period: DashboardPeriod): string {
    return this.copy.period[period];
  }

  protected categoryLabel(category: ProgramCategory): string {
    return PROGRAM_CATEGORY_LABELS[category];
  }

  /* ── filter changes rewrite the URL ─────────────────────────────────────── */

  protected onBarangay(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.patch({ barangay: value || null });
  }

  protected onCategory(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.patch({ category: value || null });
  }

  protected onPeriod(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.patch({ period: value === 'all-time' ? null : value });
  }

  protected clearFilter(): void {
    this.patch({ barangay: null, category: null, period: null });
  }

  protected refresh(): void {
    // Re-navigating with the same params re-runs the query without a full
    // reload, and keeps the URL as the single source of filter truth.
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ...this.route.snapshot.queryParams, r: Date.now().toString(36) },
      replaceUrl: true,
    });
  }

  private patch(changes: Readonly<Record<string, string | null>>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: changes,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}

/**
 * Reads the filter from query params.
 *
 * Exported for test: URL parsing is where a dashboard filter usually breaks,
 * and it is worth asserting that junk in the URL degrades to "no filter"
 * rather than to an exception or a silently wrong figure.
 */
export function readFilter(params: { get(name: string): string | null }): DashboardFilter {
  const filter: {
    barangayId?: BarangayId;
    category?: ProgramCategory;
    period?: DashboardPeriod;
  } = {};

  const barangay = params.get('barangay');
  if (barangay && TAYTAY_BARANGAYS.some((b) => b.id === barangay)) {
    filter.barangayId = barangay as BarangayId;
  }

  const category = params.get('category');
  if (category && category in PROGRAM_CATEGORY_LABELS) {
    filter.category = category as ProgramCategory;
  }

  const period = params.get('period');
  if (period && (DASHBOARD_PERIODS as readonly string[]).includes(period)) {
    filter.period = period as DashboardPeriod;
  }

  return filter;
}
