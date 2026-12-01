import type { AgeBand, AssistanceStage, DashboardPeriod } from '@domain/index';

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
    'Where every filed request stands now, whatever the period. Select a stage to open its requests.',
  stageLink: (stage: string) => `Open the requests ${stage.toLowerCase()}`,
  stagesLabel: 'Applications by stage',
  // The stages' names are the domain's (ASSISTANCE_STAGE_LABELS); what each holds is said here.
  stageHints: {
    review: 'Submitted, in intake review, in assessment or endorsed.',
    returned: 'Sent back to the applicant for more.',
    approved: 'Approved, or scheduled for a payout.',
    released: 'Handed over or completed.',
    closed: 'Rejected, cancelled or expired: nothing released.',
  } satisfies Record<AssistanceStage, string>,
} as const;
