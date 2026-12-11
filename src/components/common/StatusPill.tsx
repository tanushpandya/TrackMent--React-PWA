import React from 'react';

interface StatusPillProps {
  status: string;
  size?: 'sm' | 'md';
}

const CONFIRMED_STATES = new Set([
  'CONFIRMED',
  'ACCEPTED',
  'VERIFIED',
  'COMPLETED',
  'ON TRACK',
  'PRESENT',
  'ACTIVE',
]);
const PENDING_STATES = new Set([
  'PENDING',
  'REQUESTED',
  'REVIEW',
  'IN PROGRESS',
  'UPCOMING',
  'WARNING',
]);
const DANGER_STATES = new Set([
  'REJECTED',
  'CANCELLED',
  'DANGER',
  'NEEDS UPDATES',
  'ABSENT',
  'SUMMONS',
  'RED FLAG',
]);
const LEAD_STATES = new Set(['LEAD', 'TEAM_LEAD', 'TEAM LEAD']);
const MENTOR_STATES = new Set(['MENTOR', 'FACULTY']);
const ADMIN_STATES = new Set(['ADMIN', 'CLUSTER']);
const STUDENT_STATES = new Set(['STUDENT', 'MEMBER']);

export const StatusPill: React.FC<StatusPillProps> = ({ status, size = 'sm' }) => {
  const norm = (status || '').toUpperCase().trim();

  let toneClasses =
    'bg-[#EAF3FA] text-[#0B4D88] border-[#B9D4EA] dark:bg-[#152E47] dark:text-[#72B6F0] dark:border-[#2B4B6E]';

  if (CONFIRMED_STATES.has(norm) || STUDENT_STATES.has(norm)) {
    toneClasses =
      'bg-[#E3F3F0] text-[#226B60] border-[#A9DAD2] dark:bg-[#13312E] dark:text-[#65D0BF] dark:border-[#245A54]';
  } else if (PENDING_STATES.has(norm) || LEAD_STATES.has(norm)) {
    toneClasses =
      'bg-[#F6EFE2] text-[#A67827] border-[#E5CE9F] dark:bg-[#2E2516] dark:text-[#E5B967] dark:border-[#5B4726]';
  } else if (DANGER_STATES.has(norm)) {
    toneClasses =
      'bg-[#FBECEB] text-[#B34F5C] border-[#EABEC3] dark:bg-[#361C22] dark:text-[#F08A95] dark:border-[#632E39]';
  } else if (ADMIN_STATES.has(norm)) {
    toneClasses =
      'bg-[#EFEDF8] text-[#6D65A5] border-[#CFCAE8] dark:bg-[#242042] dark:text-[#B4AEE8] dark:border-[#443C78]';
  } else if (MENTOR_STATES.has(norm)) {
    toneClasses =
      'bg-[#E5EFF8] text-[#0B4D88] border-[#B9D4EA] dark:bg-[#152E47] dark:text-[#72B6F0] dark:border-[#2B4B6E]';
  }

  return (
    <span
      className={`inline-flex items-center font-bold tracking-wide uppercase font-mono rounded-full border ${
        size === 'sm' ? 'px-2.5 py-0.5 text-[10px]' : 'px-3 py-1 text-xs'
      } ${toneClasses}`}
    >
      {norm}
    </span>
  );
};
