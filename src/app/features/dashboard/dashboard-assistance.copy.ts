import type { AgeBand, DashboardPeriod } from '@domain/index';

const IN_PERIOD: Readonly<Record<DashboardPeriod, string>> = {
  'all-time': 'since the first record',
  'last-30-days': 'in the last 30 days',
  'last-90-days': 'in the last 90 days',
};

const plural = (n: number, one: string, many: string): string =>
  `${n.toLocaleString('en-PH')} ${n === 1 ? one : many}`;

/**
 * The words of the dashboard's "Assistance at a glance" band (`DL-298`). The API sends counts; the
 * sentences are here (`DL-23`).
 */
export const DASHBOARD_ASSISTANCE_COPY = {
  heading: 'Assistance at a glance',
  lead: (period: DashboardPeriod) =>
    `Applications received and assistance handed over ${IN_PERIOD[period]}, under the filter above.`,

  figuresLabel: 'Assistance figures',
  applications: 'Applications received',
  applicationsHint: (period: DashboardPeriod) =>
    `Requests filed ${IN_PERIOD[period]}, whatever their status now.`,
  peopleServed: 'People served',
  peopleServedHint: 'Handed money or goods. A person served twice is counted once.',
  handedOver: 'Releases handed over',
  handedOverHint: (money: number, goods: number) =>
    `${plural(money, 'money release', 'money releases')} and ${plural(goods, 'release', 'releases')} of goods.`,
  seniors: 'Senior citizens served',
  seniorsHint: (served: number) =>
    served === 0
      ? 'Nobody was served in this period.'
      : `Of the ${served.toLocaleString('en-PH')} people served: 60 and over.`,

  byProgrammeCaption: 'Assistance by programme',
  byProgrammeSummary: 'Releases handed over, money and goods alike.',
  programmeHeader: 'Programme type',
  releasesHeader: 'Releases',
  byProgrammeEmpty: 'Nothing was handed over under this filter.',

  byAgeCaption: 'People served by age',
  byAgeSummary: 'Each person once, by age at their latest handover.',
  ageHeader: 'Age',
  peopleHeader: 'People',
  ageBands: {
    '0-17': 'Children, 0–17',
    '18-59': 'Adults, 18–59',
    '60+': 'Senior citizens, 60 and over',
  } satisfies Record<AgeBand, string>,

  stagesHeading: 'Applications by stage',
  stagesLead:
    'Where every filed request stands now, whatever the period. Requests by status, below, opens each list.',
  stagesLabel: 'Applications by stage',
  // One word or two, so every stage's name fits one line and the figures under them line up.
  stages: {
    review: {
      label: 'Under review',
      hint: 'Submitted, in intake review, in assessment or endorsed.',
    },
    returned: { label: 'Returned', hint: 'Sent back to the applicant for more.' },
    approved: { label: 'Approved', hint: 'Approved, or scheduled for a payout.' },
    released: { label: 'Released', hint: 'Handed over or completed.' },
    closed: { label: 'Closed', hint: 'Rejected, cancelled or expired: nothing released.' },
  },
} as const;
