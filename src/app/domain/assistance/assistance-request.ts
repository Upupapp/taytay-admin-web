import type { AuditStamp } from '../shared/audit';
import type { PersonName } from '../residents/resident';
import type { AssessmentRecommendation } from '../intake/assessment';
import type { IntakeChannel } from '../intake/intake-draft';
import type { IntakeSignalTone } from '../intake/intake-advisory';
import type { CaseNoteSensitivity } from '../cases/case-note';
import type {
  AssistanceImportId,
  AssistanceRequestId,
  BarangayId,
  RequestNoteId,
  IsoDateTime,
  ProgramId,
  RequirementId,
  ResidentId,
  StaffUserId,
} from '../shared/ids';
import type { Money } from '../shared/money';
import type { RequirementDocument } from '../requirements/requirement-document';
import type { ProgramCategory } from '../programs/program';
import type { UploadPolicy } from '../requirements/upload-policy';
import type {
  ConditionalApplicability,
  RequirementObligation,
} from '../requirements/requirement-obligation';
import { isOutstandingObligation } from '../requirements/requirement-obligation';
import type { StatusCatalog, StatusTransitions } from '../shared/status';

/**
 * The MSWDO assistance lifecycle.
 *
 * draft → submitted → intake-review → assessment → endorsed → approved
 *       → scheduled → released → completed
 *
 * `returned` is the "needs more from the applicant" branch and re-enters at
 * intake-review. `rejected`, `cancelled`, `expired` and `completed` are
 * terminal. This ordering mirrors the standard AICS flow: intake and document
 * validation, social-worker assessment (case study), head endorsement/approval,
 * payout scheduling, then release and post-release closure.
 */
export type AssistanceRequestStatus =
  | 'draft'
  | 'submitted'
  | 'intake-review'
  | 'returned'
  | 'assessment'
  | 'endorsed'
  | 'approved'
  | 'rejected'
  | 'scheduled'
  | 'released'
  | 'completed'
  | 'cancelled'
  | 'expired';

/**
 * Moves a request makes **with its payout**, never as a bare status change: it is scheduled when its
 * release is scheduled into a payout session, and released when the release is recorded as handed
 * over (`DL-180`). The API refuses both on the request's own status route.
 */
export const PAYOUT_RECORDED_STATUSES: readonly AssistanceRequestStatus[] = ['scheduled', 'released'];

export const ASSISTANCE_STATUS_CATALOG: StatusCatalog<AssistanceRequestStatus> = {
  draft: {
    value: 'draft',
    label: 'Draft',
    tone: 'neutral',
    description: 'Started but not yet submitted for review.',
  },
  submitted: {
    value: 'submitted',
    label: 'Submitted',
    tone: 'info',
    description: 'Filed by or for the applicant. Awaiting intake.',
  },
  'intake-review': {
    value: 'intake-review',
    label: 'Intake review',
    tone: 'progress',
    description: 'Frontline staff validating identity and requirements.',
  },
  returned: {
    value: 'returned',
    label: 'Returned',
    tone: 'warning',
    description: 'Sent back to the applicant for missing or invalid requirements.',
  },
  assessment: {
    value: 'assessment',
    label: 'Assessment',
    tone: 'progress',
    description: 'Social worker conducting the case study or home visit.',
  },
  endorsed: {
    value: 'endorsed',
    label: 'Endorsed',
    tone: 'progress',
    description: 'Recommended by the social worker. Awaiting approval.',
  },
  approved: {
    value: 'approved',
    label: 'Approved',
    tone: 'success',
    description: 'Approved by the MSWDO head. Awaiting payout scheduling.',
  },
  rejected: {
    value: 'rejected',
    label: 'Rejected',
    tone: 'danger',
    description: 'Denied. The reason is recorded on the request.',
  },
  scheduled: {
    value: 'scheduled',
    label: 'Scheduled',
    tone: 'info',
    description: 'Payout date and channel set. Awaiting release.',
  },
  released: {
    value: 'released',
    label: 'Released',
    tone: 'success',
    description: 'Assistance handed over to the beneficiary.',
  },
  completed: {
    value: 'completed',
    label: 'Completed',
    tone: 'success',
    description: 'Closed after post-release validation.',
  },
  cancelled: {
    value: 'cancelled',
    label: 'Cancelled',
    tone: 'neutral',
    description: 'Withdrawn by the applicant or voided by staff.',
  },
  expired: {
    value: 'expired',
    label: 'Expired',
    tone: 'danger',
    description: 'Approval lapsed before the grant was claimed.',
  },
};

export const ASSISTANCE_STATUS_TRANSITIONS: StatusTransitions<AssistanceRequestStatus> = {
  draft: ['submitted', 'cancelled'],
  submitted: ['intake-review', 'cancelled'],
  'intake-review': ['assessment', 'returned', 'rejected', 'cancelled'],
  returned: ['intake-review', 'cancelled', 'expired'],
  assessment: ['endorsed', 'returned', 'rejected', 'cancelled'],
  endorsed: ['approved', 'rejected', 'returned', 'cancelled'],
  approved: ['scheduled', 'cancelled', 'expired'],
  rejected: [],
  scheduled: ['released', 'cancelled', 'expired'],
  released: ['completed'],
  completed: [],
  cancelled: [],
  expired: [],
};

export const TERMINAL_ASSISTANCE_STATUSES: readonly AssistanceRequestStatus[] = [
  'rejected',
  'completed',
  'cancelled',
  'expired',
];

export function isTerminalAssistanceStatus(status: AssistanceRequestStatus): boolean {
  return TERMINAL_ASSISTANCE_STATUSES.includes(status);
}

export type RequirementStatus =
  | 'pending'
  | 'submitted'
  | 'verified'
  | 'rejected'
  | 'waived'
  | 'expired'
  | 'needs-replacement';

/**
 * The verdicts that ask the applicant for something: refused, lapsed, or in need of a new copy. Only
 * these may carry a note for her (`DL-237`, backend ADR 0009), and the server refuses one on any other.
 */
export function asksTheApplicant(status: RequirementStatus): boolean {
  return status === 'rejected' || status === 'expired' || status === 'needs-replacement';
}

/** The refusal of a note for the applicant on a verdict that asks her for nothing. */
export const APPLICANT_NOTE_REFUSED =
  'A note for the applicant goes with a document she is asked to send again. Nothing was sent.';

export const REQUIREMENT_STATUS_CATALOG: StatusCatalog<RequirementStatus> = {
  pending: {
    value: 'pending',
    label: 'Pending',
    tone: 'neutral',
    description: 'Not yet provided by the applicant.',
  },
  submitted: {
    value: 'submitted',
    label: 'Submitted',
    tone: 'info',
    description: 'Provided. Awaiting verification.',
  },
  verified: {
    value: 'verified',
    label: 'Verified',
    tone: 'success',
    description: 'Checked and accepted by staff.',
  },
  rejected: {
    value: 'rejected',
    label: 'Rejected',
    tone: 'danger',
    description: 'Unacceptable. A replacement is required.',
  },
  waived: {
    value: 'waived',
    label: 'Waived',
    tone: 'warning',
    description: 'Excused for a documented reason.',
  },
  // Held apart from `rejected`: the applicant did nothing wrong, and telling
  // somebody their certificate was "rejected" when it simply lapsed is both
  // inaccurate and needlessly bruising at a counter.
  expired: {
    value: 'expired',
    label: 'Expired',
    tone: 'warning',
    description: 'Was valid when presented. Now past its expiry date.',
  },
  'needs-replacement': {
    value: 'needs-replacement',
    label: 'Needs replacement',
    tone: 'warning',
    description: 'A fresh copy is needed — damaged, illegible or superseded.',
  },
};

export interface SubmittedRequirement {
  readonly id: RequirementId;
  readonly code: string;
  readonly label: string;
  readonly status: RequirementStatus;
  /**
   * Replaced the `isMandatory` boolean in TAB 14 (`DL-76`). A boolean cannot
   * express "only if you are claiming for a child", so a conditional document
   * had to be recorded as required — making every applicant who did not need it
   * look incomplete.
   */
  readonly obligation: RequirementObligation;
  /** Whether a conditional document applies here. A person decides (`DL-76`). */
  readonly applicability: ConditionalApplicability;
  /** The circumstances a conditional document is needed in, in words. */
  readonly appliesWhen: string | null;
  /** Who ruled on applicability, when, and why. All `null` while undecided. */
  readonly applicabilityDecidedBy: StaffUserId | null;
  readonly applicabilityDecidedAt: IsoDateTime | null;
  /** `null` too when withheld from this reader — read `requirementRemarks` in `withheld` first. */
  readonly applicabilityReason: string | null;
  readonly submittedAt: IsoDateTime | null;
  readonly reviewedBy: StaffUserId | null;
  readonly reviewedAt: IsoDateTime | null;
  readonly remarks: string | null;
  /**
   * What the office wrote for the applicant about this document on its latest review, which she
   * reads in the app (`DL-237`, backend ADR 0009). Never the remarks, which stay in the office.
   * `null` when nothing was written, after a new copy, and when withheld with the remarks.
   */
  readonly applicantNote: string | null;
  /**
   * What the office accepts as this document's file, as the server publishes it on every
   * requirement (`accepts`). A screen refuses a file by this before anything is sent; the server
   * refuses again by the bytes, which is where the guarantee lives.
   */
  readonly accepts: UploadPolicy;
  /** What was presented against it, with every version ever presented (`DL-77`). */
  readonly document: RequirementDocument | null;
}

/**
 * A note on an assistance request, as a particular viewer is allowed to see it.
 *
 * ## Why this is not `CaseNoteView`
 *
 * The two are the same shape and deliberately not the same type. `DL-52` is explicit that **a case
 * is not an assistance request** — a case is the office's continuing involvement with a household
 * and a request is one intervention inside it — so a note keyed on `AssistanceRequestId` cannot be
 * typed as one keyed on `CaseId` without asserting the thing that entry exists to deny.
 *
 * What they *do* share is the disclosure rule, and that is shared properly: the `sensitivity` union
 * and its permission map come from `domain/cases/case-note.ts` rather than being restated here. A
 * second vocabulary for the same tier is what `DL-122` refuses for permissions, for the same
 * reason — the checker that generates the office reference would not see it.
 *
 * ## `body` is nullable, and the entry is still listed
 *
 * `DL-58`. A withheld note is **removed by the data layer, not hidden by a template** (`DL-38`), so
 * a screen cannot leak a paragraph it never received. Its existence, its author and its time are
 * still disclosed: a caseworker who cannot see that three restricted entries exist will read the
 * file as complete and act as though nothing happened. Knowing a record is there, and that it is
 * not yours to read, is what makes it possible to ask the right person.
 *
 * ## `visibility` is gone
 *
 * It was `internal | shared-with-applicant`, and **nothing could produce the second value**: the
 * office record holds one axis, how closely a note is held, and no notion of a note shown to the
 * applicant. A field a screen could set and no system of record carries is the defect `DL-151`
 * found on a document request's `withdrawn` state. The capability is recorded as a gap rather than
 * modelled here (`DL-158`).
 */
export interface RequestNote {
  readonly id: RequestNoteId;
  readonly requestId: AssistanceRequestId;
  readonly authorId: StaffUserId | null;
  readonly authorName: string;
  /** `null` when this viewer may not read it. The row is still here. */
  readonly body: string | null;
  readonly isWithheld: boolean;
  readonly sensitivity: CaseNoteSensitivity;
  readonly createdAt: IsoDateTime;
}

/** Derived, never read from the wire — the same rule as every other count (`DL-83`). */
export function withheldRequestNoteCount(notes: readonly RequestNote[]): number {
  return notes.filter((note) => note.isWithheld).length;
}

/** One recorded move through the lifecycle. Append-only. */
export interface StatusChange {
  readonly from: AssistanceRequestStatus | null;
  readonly to: AssistanceRequestStatus;
  readonly reason: string | null;
  readonly actorId: StaffUserId | null;
  readonly actorName: string;
  readonly occurredAt: IsoDateTime;
  /**
   * On a move to `approved`: the approver made the request's latest endorsement too (`DL-226`).
   * Set by the system of record from the history, never from a role; `false` on every other move.
   * Warned before, recorded, never refused — the rule a self-release follows (`DL-91`).
   */
  readonly selfApproved: boolean;
}

/**
 * Who made the request's latest move to `endorsed`, read from its history — never inferred from a
 * role (`DL-226`): the head holds `request.endorse` as well as `request.approve`, and an
 * administrator holds every key, so a role says nothing about who recommended this request.
 */
export function latestEndorser(
  history: readonly Pick<StatusChange, 'to' | 'actorId'>[],
): StaffUserId | null {
  return [...history].reverse().find((change) => change.to === 'endorsed')?.actorId ?? null;
}

/**
 * Whether an approval by `approver` would be its endorser's own (`DL-226`). A warning rather than a
 * refusal, on the doctrine of `isSelfRelease` (`DL-91`): a small office on a bad day may have one
 * person available, and refusing the approval punishes the family for the office's staffing.
 */
export function isSelfApproval(endorsedBy: StaffUserId | null, approver: StaffUserId | null): boolean {
  return endorsedBy !== null && approver !== null && endorsedBy === approver;
}

/**
 * A case study as it was completed: the form it was opened from, pinned at its version, and what
 * the assessor wrote and advised.
 *
 * `findings` and `recommendationReason` are the casework record of a family, so the server
 * withholds them from a reader without `case.view` — the barangay link, the release officer — and
 * on a protected request from one without `request.view-sensitive`; `withheld` then lists
 * `assessment` (`DL-178`). `null` there is "withheld", never "the assessor found nothing".
 */
export interface SocialWorkerAssessment {
  readonly templateCode: string;
  readonly templateVersion: string;
  readonly assessedBy: StaffUserId;
  readonly assessedByName: string;
  readonly assessedAt: IsoDateTime;
  /** `null` only when withheld from this reader — see `withheld`. */
  readonly findings: string | null;
  readonly recommendedAmount: Money | null;
  readonly homeVisitConducted: boolean;
  /**
   * What the assessor advised. Nullable because assessments recorded before the console asked for
   * one carry none — and an absent recommendation is not the same claim as "insufficient
   * information", which somebody chose.
   */
  readonly recommendation: AssessmentRecommendation | null;
  /** Why, when the recommendation was refusal. The server requires it for that one value. */
  readonly recommendationReason: string | null;
}

/**
 * One assignment of a request to a social worker for assessment. Appended, never edited: the
 * request's `assignedTo` follows the latest, and the history says who handed it over, when and why
 * (`DL-178`).
 */
export interface RequestAssignment {
  readonly assigneeId: StaffUserId;
  readonly assigneeName: string;
  /** `null` when withheld from this reader (`assignmentReasons` in `withheld`). */
  readonly reason: string | null;
  readonly actorId: StaffUserId | null;
  readonly actorName: string;
  readonly occurredAt: IsoDateTime;
}

/** An open social-worker account a request can be assigned to — a name and nothing more. */
export interface SocialWorker {
  readonly id: StaffUserId;
  readonly name: string;
}

/**
 * Why an assignment was refused before anything was sent. The history keeps every hand-over with
 * its words, and the API refuses one without them: a caseload whose owner cannot say why a family
 * was put on it is one nobody can rebalance.
 */
export const ASSIGNMENT_NEEDS_REASON =
  'Say why this request is being assigned. Every assignment is kept with its reason, and nothing ' +
  'was sent.';

/** What a note says and how closely it is held (`DL-58`). Who wrote it and when are the server's. */
export interface RequestNoteDraft {
  readonly sensitivity: CaseNoteSensitivity;
  readonly body: string;
}

/** The API's limit on a note's length, in characters. */
export const REQUEST_NOTE_MAX_LENGTH = 2000;

/**
 * What a request may withhold from the person reading it (`DL-38`, `DL-177`).
 *
 * A request is protected when its person is under `vawc-survivor` or `cicl` today, and it is the
 * request's **words** that say what happened to them — why they came, who sent them, why it was
 * returned, why a document was excused, what the notes say. So those are what is held back from a
 * reader without `request.view-sensitive`, by the data layer: the reason reads `''`, the referrer
 * `null`, the history's reasons and the requirements' remarks `null`, and every note's body
 * `null`. Listed, so a screen says "withheld" where the words would be and never shows a blank
 * that reads as "none was given".
 */
export type RequestWithheldField =
  | 'reasonForRequest'
  | 'referredBy'
  | 'statusReasons'
  | 'requirementRemarks'
  | 'notes'
  | 'assignmentReasons'
  | 'assessment';

/**
 * Everything a protected request withholds from a reader without `request.view-sensitive`.
 * `requirementRemarks` covers every word on a document: review remarks, a ruling's reason and a
 * replacement's reason. `assessment` is also withheld **alone** from any reader without
 * `case.view`, protected request or not (`DL-178`).
 */
export const REQUEST_WITHHELD_FIELDS: readonly RequestWithheldField[] = [
  'reasonForRequest',
  'referredBy',
  'statusReasons',
  'requirementRemarks',
  'notes',
  'assignmentReasons',
  'assessment',
];

/**
 * Why a move was refused before anything was sent. The office record keeps every move with its
 * words, and the API refuses one without them: a history that says a request was returned and
 * not why is one the next worker cannot act on (`DL-177`).
 */
export const STATUS_MOVE_NEEDS_REASON =
  'Say why the request is moving. Every move is kept with its reason, and nothing was sent.';

/**
 * What an approval says was approved (`DL-183`): an amount in integer centavos, or — for goods,
 * which nobody at the office prices (`DL-93`) — what the goods are. One, never both. A money
 * release is then prepared against it and never above it.
 */
export type RequestApproval =
  | { readonly kind: 'money'; readonly amount: Money }
  | { readonly kind: 'in-kind'; readonly description: string };

/** The API's own ceiling on a centavo figure. */
export const APPROVED_AMOUNT_MAX_CENTAVOS = 2_000_000_000;
export const APPROVED_GOODS_MAX_LENGTH = 300;

export type ApprovalProblem = 'amount-not-positive' | 'amount-too-large' | 'goods-missing' | 'goods-too-long';

/** Why an approval cannot be recorded as it stands, or `null`. Refused in words, never rounded. */
export function approvalProblem(approval: RequestApproval): ApprovalProblem | null {
  if (approval.kind === 'money') {
    if (!Number.isSafeInteger(approval.amount.centavos) || approval.amount.centavos < 1) {
      return 'amount-not-positive';
    }
    return approval.amount.centavos > APPROVED_AMOUNT_MAX_CENTAVOS ? 'amount-too-large' : null;
  }
  const words = approval.description.trim();
  if (words === '') {
    return 'goods-missing';
  }
  return words.length > APPROVED_GOODS_MAX_LENGTH ? 'goods-too-long' : null;
}

/** The refusal of a move to `approved` that does not say what was approved, in the API's sense. */
export const APPROVAL_NEEDS_WHAT =
  'An approval says what was approved: the amount, or for goods a description of them. Nothing was sent.';

/** `approved` is its own act, carrying what was approved; it is never a bare status move. */
export const APPROVAL_IS_ITS_OWN_ACT =
  'Approving says what was approved. Use the approval form, which records the amount or the goods.';

/**
 * The refusal of a cancel or an expiry while a payout is still open, in the API's words
 * (`DL-183`): a payout the office has prepared is ended by its own act, so the release is voided
 * first and the record says who stopped it and why.
 */
export function openReleaseRefusal(releaseReference: string, to: 'cancelled' | 'expired'): string {
  return (
    `This request has release ${releaseReference}, which is still open. Void the release first, ` +
    `then ${to === 'cancelled' ? 'cancel' : 'expire'} the request: a payout the office has prepared is ended by its own act.`
  );
}

/**
 * The API's refusal of a save over a draft whose words are withheld from the writer, in its words
 * (`DL-177`): a draft saved from a redacted copy would erase the reason that was withheld.
 */
export const WITHHELD_DRAFT_REFUSAL =
  'Part of this request is withheld from your account, so it cannot be saved over. A colleague ' +
  'cleared for protected records can.';

/**
 * The API's refusal of any addition to a protected request by a reader from whom its words are
 * withheld, in its words (`DL-178`): nobody adds to what they may not read. A screen says this in
 * place of the acts rather than offering one the server answers with a 403.
 */
export const PROTECTED_WRITE_REFUSAL =
  'Part of this request is withheld from your account, so it cannot add to it. A colleague ' +
  'cleared for protected records can.';

/** The API's refusal to open a protected request's file without `request.view-sensitive`. */
export const PROTECTED_FILE_REFUSAL =
  'This request is under a protected sector, and its files are opened only by a colleague cleared ' +
  'for protected records.';

export function isWithheldFromReader(
  request: Pick<AssistanceRequest, 'withheld'>,
  field: RequestWithheldField,
): boolean {
  return request.withheld.includes(field);
}

/**
 * How a filed request reached the office: the counter's channels (`DL-61`), and `imported` — an old
 * Tulong report brought in as a closed request (`DL-228`, the API's ADR 0005 s.3). `imported` is
 * never a draft's: nobody files one at the counter.
 */
export type RequestChannel = IntakeChannel | 'imported';
export const REQUEST_CHANNELS: readonly RequestChannel[] = [
  'walk-in',
  'barangay-referral',
  'encoded',
  'online',
  'imported',
];

/**
 * What the duplicate and previous-assistance check found when the resident applied from the app
 * (`DL-228`): codes and tones only, kept once by the server, for intake to read. Advice, never a
 * decision (`DL-60`) — nobody was there to answer a caution, so it waits for intake.
 */
export interface FilingAdvisory {
  readonly signals: readonly FilingSignal[];
  readonly computedAt: IsoDateTime;
  readonly recordsRead: number;
}

export interface FilingSignal {
  /** The check's code, as the server gives it; a code this console has no words for is kept. */
  readonly code: string;
  readonly tone: IntakeSignalTone;
}

/**
 * Where an imported request came from (`DL-228`): its import, the source's own control or voucher
 * number, the day it was decided, and when its import was withdrawn — kept, flagged, and no longer
 * counted (`DL-225`). Historical: nothing in this system moved it, and nothing here moves it now.
 */
export interface ImportedOrigin {
  readonly importId: AssistanceImportId;
  readonly sourceReference: string | null;
  readonly decidedAt: IsoDateTime;
  readonly withdrawnAt: IsoDateTime | null;
}

/** An imported request is a record of what was given before this system; it is not worked. */
export function isHistorical(request: Pick<AssistanceRequest, 'channel'>): boolean {
  return request.channel === 'imported';
}

export interface AssistanceRequest {
  readonly id: AssistanceRequestId;
  /** Human-facing control number printed on the applicant's copy. `''` while a draft. */
  readonly referenceNumber: string;
  readonly residentId: ResidentId;
  /** `''` only on a draft that has not chosen a programme yet, as `referenceNumber` is. */
  readonly programId: ProgramId;
  readonly barangayId: BarangayId;
  readonly status: AssistanceRequestStatus;
  /**
   * How the request reached the office (`DL-61`). Kept on the record: a resumed draft that forgot
   * it would be re-saved as a walk-in, and the server keeps what it is sent.
   */
  readonly channel: RequestChannel;
  /** For a request applied for in the app: what the check found then. `null` otherwise. */
  readonly filingAdvisory: FilingAdvisory | null;
  /** For a request imported from an old Tulong report: where it came from. `null` otherwise. */
  readonly imported: ImportedOrigin | null;
  /** Who sent the applicant, when somebody did. `null` too when withheld — see `withheld`. */
  readonly referredBy: string | null;
  readonly requestedAmount: Money | null;
  /**
   * What the latest approval recorded (`DL-183`): the most a money release may be prepared for.
   * `null` before approval, for goods, and on an approval recorded before the amount was kept.
   */
  readonly approvedAmount: Money | null;
  /** The goods the latest approval described, when it approved goods rather than an amount. */
  readonly approvedInKindDescription: string | null;
  /** Who made the latest move to `endorsed`, from the history; `null` if it was never endorsed. */
  readonly endorsedBy: StaffUserId | null;
  /**
   * The request stands at `endorsed` and **the reader** made that endorsement, so approving it now
   * would be a self-approval (`DL-226`). Said by the system of record for whoever reads, so the
   * screen warns before the button; it never refuses.
   */
  readonly wouldSelfApprove: boolean;
  /** The latest approval was made by its endorser; its history entry says so too. */
  readonly selfApproved: boolean;
  /** `''` when withheld from this reader — read `withheld` before reading it as "none given". */
  readonly reasonForRequest: string;
  /** The social worker it is assigned to for assessment: the latest of `assignments`. */
  readonly assignedTo: StaffUserId | null;
  /** Every assignment, oldest first. Appended, never edited (`DL-178`). */
  readonly assignments: readonly RequestAssignment[];
  readonly requirements: readonly SubmittedRequirement[];
  readonly assessment: SocialWorkerAssessment | null;
  readonly statusHistory: readonly StatusChange[];
  readonly decisionRemarks: string | null;
  readonly submittedAt: IsoDateTime | null;
  /** The person is under a protected sector today, so the request's words are protected. */
  readonly isProtected: boolean;
  /** What the data layer held back from this reader. Empty when nothing was. */
  readonly withheld: readonly RequestWithheldField[];
  /**
   * The applicant as the server names them on one request (`DL-265`), or absent where the answer
   * carries none (a list row, an older server). A request stays with the barangay it was filed in;
   * the person is read where they live now.
   */
  readonly applicant?: RequestApplicant | null;
  readonly audit: AuditStamp;
}

/**
 * Whether this reader may open the applicant's record (`DL-265`): `outside-your-barangay` when a
 * barangay link's applicant has moved away since the request was filed with it.
 */
export type ApplicantRecordAccess = 'readable' | 'outside-your-barangay';

/**
 * The applicant's name as the registry discloses it to this reader — a protected person's given
 * name an initial without the protected tier (`DL-38`) — and whether their record opens.
 */
export interface RequestApplicant {
  readonly name: PersonName;
  readonly givenNameMasked: boolean;
  readonly record: ApplicantRecordAccess;
}

/**
 * What the request list can be narrowed by. `search` is **part of a control number** and nothing
 * else: the reason is a sentence somebody wrote about a family, and a match on it says what is in
 * their file (`DL-109`).
 *
 * `status: 'draft'` lists unfinished intakes and only those; any other filter lists filed
 * requests only. A draft is not a request, and is never counted among them (`DL-63`, `DL-177`).
 */
/**
 * Where a filed request stands, in five words the dashboard counts by and the request list filters
 * by (DL-298, DL-299). Every filed status is in exactly one stage, so the stages add up to the
 * requests by status. A draft is in none: it is not filed.
 */
export type AssistanceStage = 'review' | 'returned' | 'approved' | 'released' | 'closed';

export const ASSISTANCE_STAGES: Readonly<
  Record<AssistanceStage, readonly AssistanceRequestStatus[]>
> = {
  review: ['submitted', 'intake-review', 'assessment', 'endorsed'],
  returned: ['returned'],
  approved: ['approved', 'scheduled'],
  released: ['released', 'completed'],
  closed: ['rejected', 'cancelled', 'expired'],
};

export const ASSISTANCE_STAGE_ORDER: readonly AssistanceStage[] = [
  'review',
  'returned',
  'approved',
  'released',
  'closed',
];

export const ASSISTANCE_STAGE_LABELS: Readonly<Record<AssistanceStage, string>> = {
  review: 'Under review',
  returned: 'Returned',
  approved: 'Approved',
  released: 'Released',
  closed: 'Closed',
};

/** The stage a filed status is in; `null` for a draft. */
export function stageOf(status: AssistanceRequestStatus): AssistanceStage | null {
  return ASSISTANCE_STAGE_ORDER.find((stage) => ASSISTANCE_STAGES[stage].includes(status)) ?? null;
}

export interface AssistanceRequestFilter {
  readonly search?: string;
  readonly status?: AssistanceRequestStatus;
  /** Any status of one stage (DL-299); not with `status`. */
  readonly stage?: AssistanceStage;
  readonly programId?: ProgramId;
  readonly barangayId?: BarangayId;
  readonly assignedTo?: StaffUserId;
  /** The requests about one person — how a case names the requests it covers (`DL-179`). */
  readonly residentId?: ResidentId;
  readonly openOnly?: boolean;
  /** The programme type of the request's programme, as the dashboard counts it (`DL-186`). */
  readonly category?: ProgramCategory;
  /**
   * Open and still owed a document — one required, or conditional and ruled to apply, neither
   * verified nor waived (`outstandingRequirements`): the dashboard's "missing requirements" figure,
   * counted by the server with the same rule (`DL-186`). An undecided conditional is not owed.
   */
  readonly owingDocument?: boolean;
}

/**
 * Documents this applicant still owes.
 *
 * Reads `isOutstandingObligation` rather than a boolean, so a conditional
 * document nobody has ruled on is not counted against the applicant, and one
 * ruled applicable is counted exactly like a required one (`DL-76`).
 */
export function outstandingRequirements(
  request: AssistanceRequest,
): readonly SubmittedRequirement[] {
  return request.requirements.filter(
    (requirement) =>
      isOutstandingObligation(requirement.obligation, requirement.applicability) &&
      requirement.status !== 'verified' &&
      requirement.status !== 'waived',
  );
}
