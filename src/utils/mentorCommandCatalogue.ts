export interface MentorCommandExample {
  command: string;
  description: string;
}

export interface MentorCommandCategory {
  id: string;
  title: string;
  icon: string;
  examples: MentorCommandExample[];
}

export class MentorCommandCatalogue {
  static readonly initialSuggestions: string[] = [
    'Show pending deliverables for my active team.',
    'Which students have attendance concerns?',
    'Summarize readiness for my active team.',
    'Compare all assigned teams.',
    'Show student marks for my active team.',
    'Export marks to Excel (.xlsx).',
  ];

  static readonly categories: MentorCommandCategory[] = [
    {
      id: 'team_overview',
      title: 'Team Overview & Readiness',
      icon: 'bar-chart',
      examples: [
        {
          command: 'Summarize readiness for my active team.',
          description: 'View progress, deliverables, attendance, and red flags',
        },
        {
          command: 'Compare all assigned teams.',
          description: 'Ranked comparison across all your assigned teams',
        },
        {
          command: 'Analyze team risks across my teams.',
          description: 'Identify teams requiring mentor intervention',
        },
      ],
    },
    {
      id: 'contributions',
      title: 'Deliverables & Pending Reviews',
      icon: 'file-text',
      examples: [
        {
          command: 'Show all deliverables for my active team.',
          description: 'View submitted deliverables and review statuses',
        },
        {
          command: 'Show pending deliverables for my active team.',
          description: 'List deliverables awaiting your confirmation',
        },
      ],
    },
    {
      id: 'attendance',
      title: 'Attendance & Ledger History',
      icon: 'calendar',
      examples: [
        {
          command: 'Which students have attendance concerns?',
          description: 'Flag members below the 75% attendance threshold or with 2+ absences',
        },
        {
          command: 'Show recent meeting history for my active team.',
          description: 'Review recorded consultations and attendance',
        },
      ],
    },
    {
      id: 'marks_and_exports',
      title: 'Marks, Charts & Exports',
      icon: 'trending-up',
      examples: [
        {
          command: 'Show student marks for my active team.',
          description: 'View phase evaluation marks across configured rubrics',
        },
        {
          command: 'Generate a pie chart of contributions for my active team.',
          description: 'Visualize deliverable distribution per member',
        },
        {
          command: 'Export marks to Excel (.xlsx).',
          description: 'Download formatted, formula-safe academic records',
        },
      ],
    },
    {
      id: 'actions',
      title: 'Meetings & Guidance (Approval-Gated)',
      icon: 'check-circle',
      examples: [
        {
          command: 'Schedule a consultation for tomorrow at 3:00 PM in Cabin 304.',
          description: 'Draft a conflict-checked appointment plan for your approval',
        },
        {
          command: 'Send guidance reminding the team to submit Phase 2 deliverables.',
          description: 'Draft mentor feedback & email notification for your approval',
        },
      ],
    },
  ];

  static getAllCommands(): MentorCommandExample[] {
    return this.categories.flatMap((c) => c.examples);
  }

  static searchCommands(query: string): MentorCommandExample[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return this.getAllCommands().filter(
      (ex) =>
        ex.command.toLowerCase().includes(q) ||
        ex.description.toLowerCase().includes(q)
    );
  }
}
