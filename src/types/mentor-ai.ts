export type MentorAiRole = 'user' | 'assistant';

export type AiTaskStatus =
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'EXECUTING'
  | 'COMPLETED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'FAILED';

export interface MentorAiOutboundMessage {
  role: MentorAiRole;
  content: string;
}

export interface MentorAiStructuredTable {
  title?: string;
  fileName?: string;
  columns: string[];
  rows: Array<Record<string, unknown> | Array<string | number | boolean | null>>;
}

export interface MentorAiActionCard {
  taskId: string;
  payloadHash: string;
  capabilityId: string;
  title: string;
  subtitle?: string;
  teamId: number;
  teamName?: string;
  teamCode?: string;
  parameters: Record<string, unknown>;
  status: AiTaskStatus;
  expiresAt: string;
  riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  errorMessage?: string;
}

export interface MentorAiChatMessage {
  id: string;
  role: MentorAiRole;
  content: string;
  timestamp: string;
  toolName?: string;
  structuredData?: Record<string, unknown> | null;
  tableReport?: MentorAiStructuredTable | null;
  actionCard?: MentorAiActionCard | null;
  groqPowered?: boolean;
  error?: string;
}

export interface MentorAiSendResult {
  message: MentorAiChatMessage;
}

export interface MentorAiExecuteResult {
  success: boolean;
  status: AiTaskStatus;
  taskId: string;
  capabilityId?: string;
  teamId?: number;
  executedAt?: string;
  result?: Record<string, unknown>;
  error?: string;
}
