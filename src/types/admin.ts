export interface AdminMemberInfo {
  id: string;
  fullName: string;
  usn: string;
  email: string;
}

export interface AdminSummaryStats {
  totalMentors: number;
  totalTeams: number;
  totalMatchingTeams: number;
  missingPhase1: number;
  missingPhase2: number;
  missingPhase3: number;
}

export interface AdminTeamRow {
  teamId: number;
  teamName: string;
  teamCode?: string;
  branch: string | null;
  batch: number | null;
  semester: number | null;
  theme: string;
  projectCategory: string | null;
  customGroupIds: string[];
  mentorId: string | null;
  mentorName: string | null;
  mentorEmail: string | null;
  mentorDepartment: string | null;
  members: AdminMemberInfo[];
  abstractText: string;
  objectives: string;
  phase1Marks: number | null;
  phase2Marks: number | null;
  phase3Marks: number | null;
  phaseMarks: Record<string, number>;
  rubricScoresByPhase?: Record<string, Record<string, number>>;
  totalMarks: number;
}

export interface AdminOverviewData {
  summary: AdminSummaryStats;
  rows: AdminTeamRow[];
}

export interface AdminMentorOption {
  id: string;
  fullName: string;
  email: string;
  department: string;
  teamCount: number;
}

export type AdminStatusFilter = 'all' | 'missingMarks' | 'fullyGraded' | 'unassignedMentor';
export type AdminSortField = 'teamName' | 'mentorName' | 'totalMarks';

export type AdminGroupBy =
  | 'branch'
  | 'batch'
  | 'semester'
  | 'theme'
  | 'projectCategory'
  | 'customGroup'
  | 'mentor'
  | 'branchAndBatch'
  | 'semesterAndBranch';

export interface AdminFilterState {
  branch: string | null;
  mentorBranch: string | null;
  mentorId: string | null;
  batch: number | null;
  semester: number | null;
  statusFilter: AdminStatusFilter;
  sortField: AdminSortField;
  sortAscending: boolean;
}

export interface AdminAuditLogEntry {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  diffJson: Record<string, unknown>;
  createdAt: string;
}

export interface ReminderDispatchResult {
  campaignId: string;
  recipientCount: number;
  succeededCount: number;
  failedCount: number;
  skippedCooldownCount: number;
  errors: string[];
}

export interface CohortPolicyModel {
  id?: string;
  semester: number;
  branch: string;
  minTeamSize: number;
  maxTeamSize: number;
  minDistinctBranches: number;
  maxDistinctBranches: number | null;
  maxMembersPerBranch: number | null;
  allowCrossDeptMentorIfAllocated: boolean;
  maxTeamsPerMentor: number | null;
  teamLockDate: string | null;
  updatedAt?: string;
}

export interface AdminProjectGroupModel {
  id: string;
  name: string;
  description: string;
  semester: number | null;
  createdAt?: string;
}

export interface IdeaClusterMemberModel {
  teamId: number;
  teamName: string;
  branch: string;
}

export interface IdeaClusterModel {
  clusterTitle: string;
  sharedTheme: string;
  similarityNotes: string;
  members: IdeaClusterMemberModel[];
}

export interface IdeaClusterRunModel {
  runId?: string;
  semester?: number | null;
  branch?: string | null;
  batch?: number | null;
  createdAt?: string;
  clusters: IdeaClusterModel[];
}

export type AdminBulkImportType = 'students' | 'faculty' | 'teams';

export interface AdminBulkImportResult {
  dryRun: boolean;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  errors: Array<{ row: number; message: string }>;
  summary?: string;
}
