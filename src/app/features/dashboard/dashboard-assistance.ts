import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import {
  PROGRAM_CATEGORY_LABELS,
  type AssistanceRequestStatus,
  type DashboardSummary,
} from '@domain/index';
import { ChartTable, type ChartRow } from '@shared/ui/chart-table/chart-table';
import { FigureTiles, type FigureTile } from '@shared/ui/figure-tiles/figure-tiles';

import { DASHBOARD_ASSISTANCE_COPY } from './dashboard-assistance.copy';
import { categoryDrillDown } from './dashboard-drill-down';

type Stage = keyof typeof DASHBOARD_ASSISTANCE_COPY.stages;

/**
 * Every filed status in exactly one stage, so the stages add up to the requests by status. A draft
 * is somebody's unfinished form and is never counted (the API does not send it).
 */
const STAGE_OF: Readonly<Record<Exclude<AssistanceRequestStatus, 'draft'>, Stage>> = {
  submitted: 'review',
  'intake-review': 'review',
  assessment: 'review',
  endorsed: 'review',
  returned: 'returned',
  approved: 'approved',
  scheduled: 'approved',
  released: 'released',
  completed: 'released',
  rejected: 'closed',
  cancelled: 'closed',
  expired: 'closed',
};

const STAGE_DOTS: Readonly<Record<Stage, FigureTile['dot']>> = {
  review: 'gold',
  returned: 'red',
  approved: 'bar',
  released: 'green',
  closed: 'muted',
};

const count = (n: number): string => n.toLocaleString('en-PH');

/**
 * "Assistance at a glance" (`DL-298`): the applications the office received, the people it served
 * and how old they are, what it handed over by programme, and where every filed request stands.
 *
 * Every figure is one the API counted under the board's filter; nothing here is computed from rows
 * on screen (`DL-161`). The payout figures — people served, releases, ages — are left out for a
 * reader the release list refuses, never shown as zeros (`DL-182`). Counts, never a rate or a score
 * (`DL-107`).
 */
@Component({
  selector: 'app-dashboard-assistance',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChartTable, FigureTiles],
  host: { class: 'assist', role: 'region', 'aria-labelledby': 'assist-heading' },
  template: `
    <div class="assist__head">
      <h2 id="assist-heading" class="assist__title">{{ copy.heading }}</h2>
      <p class="assist__lead">{{ copy.lead(period()) }}</p>
    </div>

    <app-figure-tiles
      class="kpi-strip--pairs kpi-strip--two-line"
      [tiles]="headline()"
      [label]="copy.figuresLabel"
    />

    @if (summary().payouts) {
      <div class="assist__charts">
        <section class="card card--panel card--padded assist__panel">
          <app-chart-table
            class="chart-table--stacked"
            [caption]="copy.byProgrammeCaption"
            [summary]="copy.byProgrammeSummary"
            [labelHeader]="copy.programmeHeader"
            [valueHeader]="copy.releasesHeader"
            [emptyMessage]="copy.byProgrammeEmpty"
            [rows]="programmeRows()"
          />
        </section>
        <section class="card card--panel card--padded assist__panel">
          <app-chart-table
            class="chart-table--stacked"
            [caption]="copy.byAgeCaption"
            [summary]="copy.byAgeSummary"
            [labelHeader]="copy.ageHeader"
            [valueHeader]="copy.peopleHeader"
            [rows]="ageRows()"
          />
        </section>
      </div>
    }

    <div class="assist__stages">
      <div class="assist__head">
        <h3 class="assist__subtitle">{{ copy.stagesHeading }}</h3>
        <p class="assist__lead">{{ copy.stagesLead }}</p>
      </div>
      <app-figure-tiles class="kpi-strip--pairs" [tiles]="stages()" [label]="copy.stagesLabel" />
    </div>
  `,
  styleUrl: './dashboard-assistance.scss',
})
export class DashboardAssistance {
  readonly summary = input.required<DashboardSummary>();

  protected readonly copy = DASHBOARD_ASSISTANCE_COPY;
  protected readonly period = computed(() => this.summary().appliedFilter.period ?? 'all-time');

  protected readonly headline = computed<readonly FigureTile[]>(() => {
    const summary = this.summary();
    const tiles: FigureTile[] = [
      {
        key: 'applications',
        label: this.copy.applications,
        value: count(summary.filedInPeriod),
        hint: this.copy.applicationsHint(this.period()),
        dot: 'bar',
      },
    ];
    const payouts = summary.payouts;
    if (payouts !== null) {
      const money = payouts.disbursedByCategory.reduce((total, row) => total + row.count, 0);
      const goods = payouts.goodsReleasedInPeriod;
      const seniors = payouts.residentsServedByAge.find((row) => row.band === '60+')?.count ?? 0;
      tiles.push(
        {
          key: 'served',
          label: this.copy.peopleServed,
          value: count(payouts.residentsServedInPeriod),
          hint: this.copy.peopleServedHint,
          dot: 'green',
        },
        {
          key: 'handed-over',
          label: this.copy.handedOver,
          value: count(money + goods),
          hint: this.copy.handedOverHint(money, goods),
          dot: 'gold',
        },
        {
          key: 'seniors',
          label: this.copy.seniors,
          value: count(seniors),
          hint: this.copy.seniorsHint(payouts.residentsServedInPeriod),
          dot: 'muted',
        },
      );
    }
    return tiles;
  });

  /** Releases per programme type, money and goods alike; each row opens the releases it counted. */
  protected readonly programmeRows = computed<readonly ChartRow[]>(() => {
    const summary = this.summary();
    return (summary.payouts?.disbursedByCategory ?? [])
      .map((row) => ({ row, total: row.count + row.goodsCount }))
      .filter(({ total }) => total > 0)
      .sort((a, b) => b.total - a.total)
      .map(({ row, total }) => {
        const drill = categoryDrillDown(summary.appliedFilter, row.category);
        return {
          key: row.category,
          label: PROGRAM_CATEGORY_LABELS[row.category],
          value: total,
          routerLink: drill.route,
          queryParams: drill.queryParams,
        };
      });
  });

  /** The three bands always, youngest first: a band nobody fell in is a zero, not a missing row. */
  protected readonly ageRows = computed<readonly ChartRow[]>(() =>
    (this.summary().payouts?.residentsServedByAge ?? []).map((row) => ({
      key: row.band,
      label: this.copy.ageBands[row.band],
      value: row.count,
    })),
  );

  protected readonly stages = computed<readonly FigureTile[]>(() => {
    const totals = new Map<Stage, number>();
    for (const row of this.summary().requestsByStatus) {
      if (row.status === 'draft') continue;
      const stage = STAGE_OF[row.status];
      totals.set(stage, (totals.get(stage) ?? 0) + row.count);
    }
    return (Object.keys(this.copy.stages) as Stage[]).map((stage) => ({
      key: stage,
      label: this.copy.stages[stage].label,
      value: count(totals.get(stage) ?? 0),
      hint: this.copy.stages[stage].hint,
      dot: STAGE_DOTS[stage],
    }));
  });
}
