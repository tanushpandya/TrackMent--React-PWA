import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Search,
  Check,
  X,
  Loader2,
  Users,
  ArrowUpDown,
} from 'lucide-react';
import { useTeam } from '../../context/TeamContext';
import { useToast } from '../../context/ToastContext';
import { TeamService } from '../../services/team.service';
import { ProfileModel, TeamInvitationModel } from '../../types';
import { ProfileViewSheet } from '../../components/common/ProfileViewSheet';
import { formatUserError } from '../../utils/errorSanitizer';

const BRANCH_OPTIONS = [
  'All Branches',
  'CSE',
  'ISE',
  'ECE',
  'EEE',
  'ME',
  'CV',
  'AIML',
  'BT',
  'CHEM',
  'IEM',
  'ETE',
  'CD',
  'CY',
];
const SEMESTER_OPTIONS = ['All', '1', '2', '3', '4', '5', '6', '7', '8'];
const PAGE_SIZE = 18;

export const BrowseStudentsScreen: React.FC = () => {
  const [searchParams] = useSearchParams();
  const isRecruitingMode = searchParams.get('isRecruitingMode') === 'true';

  const { team } = useTeam();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [students, setStudents] = useState<ProfileModel[]>([]);
  const [sentInvites, setSentInvites] = useState<TeamInvitationModel[]>([]);
  const [loading, setLoading] = useState(true);

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('All Branches');
  const [selectedSemester, setSelectedSemester] = useState('All');
  const [onlyLookingForTeam, setOnlyLookingForTeam] = useState(true);
  const [sortBy, setSortBy] = useState<'name' | 'usn'>('name');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  // Debounce search query
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQuery(query);
      setVisibleLimit(PAGE_SIZE);
    }, 250);
    return () => clearTimeout(handler);
  }, [query]);

  // Selected students in creation mode
  const [selectedInCreation, setSelectedInCreation] = useState<ProfileModel[]>([]);
  const [previewStudent, setPreviewStudent] = useState<ProfileModel | null>(null);
  const [actingStudentId, setActingStudentId] = useState<string | null>(null);

  useEffect(() => {
    if (!isRecruitingMode) {
      try {
        const stored = sessionStorage.getItem('trackment_selected_invitees');
        if (stored) {
          setSelectedInCreation(JSON.parse(stored));
        }
      } catch (_) {}
    }
  }, [isRecruitingMode]);

  const loadStudents = useCallback(async () => {
    try {
      setLoading(true);
      const branchParam = selectedBranch === 'All Branches' ? '' : selectedBranch;
      const semNum = selectedSemester === 'All' ? undefined : Number(selectedSemester);
      const [list, invites] = await Promise.all([
        TeamService.searchAvailableStudents(debouncedQuery, branchParam, '', semNum),
        isRecruitingMode && team
          ? TeamService.fetchTeamSentInvitations(team.id)
          : Promise.resolve([]),
      ]);

      setStudents(list as ProfileModel[]);
      setSentInvites(invites.filter((i) => i.status === 'PENDING'));
    } catch (e) {
      console.error('Failed to load students:', e);
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, selectedBranch, selectedSemester, isRecruitingMode, team]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  const handleToggleCreationSelect = (student: ProfileModel) => {
    const isSelected = selectedInCreation.some((s) => s.id === student.id);
    let next: ProfileModel[];
    if (isSelected) {
      next = selectedInCreation.filter((s) => s.id !== student.id);
    } else {
      if (selectedInCreation.length >= 3) {
        showToast('Maximum 3 team members can be invited in team creation.', 'error');
        return;
      }
      next = [...selectedInCreation, student];
    }
    setSelectedInCreation(next);
    try {
      sessionStorage.setItem('trackment_selected_invitees', JSON.stringify(next));
    } catch (_) {}
  };

  const handleSendInvite = async (studentId: string) => {
    if (!team) return;
    setActingStudentId(studentId);
    try {
      await TeamService.sendTeamInvitation(team.id, studentId);
      showToast('Invitation dispatched to candidate.', 'success');
      await loadStudents();
    } catch (e: any) {
      showToast(formatUserError(e, 'Failed to send invitation.'), 'error');
    } finally {
      setActingStudentId(null);
    }
  };

  const handleCancelInvite = async (invitationId: number) => {
    try {
      await TeamService.cancelTeamInvitation(invitationId);
      showToast('Invitation cancelled.', 'info');
      await loadStudents();
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not cancel invite.'), 'error');
    } finally {
      setActingStudentId(null);
    }
  };

  const handleDoneSelection = () => {
    try {
      sessionStorage.setItem('trackment_selected_invitees', JSON.stringify(selectedInCreation));
    } catch (_) {}
    navigate('/team-formation/create-team');
  };

  const filteredAndSortedStudents = useMemo(() => {
    const filtered = students.filter((s) => {
      if (selectedSemester !== 'All' && s.semester?.toString() !== selectedSemester) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'usn') {
        return (a.usn || '').localeCompare(b.usn || '');
      }
      return (a.fullName || '').localeCompare(b.fullName || '');
    });
  }, [students, selectedSemester, sortBy]);

  const visibleStudents = filteredAndSortedStudents.slice(0, visibleLimit);
  const hasMore = visibleLimit < filteredAndSortedStudents.length;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Top Header Card */}
      <div className="surface-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#1D63ED] text-[10px] font-bold font-mono">
              DIRECTORY
            </span>
            <h1 className="text-xl font-bold text-[#0A2540] tracking-tight">
              {isRecruitingMode ? 'Invite Engineering Candidates' : 'Candidate Directory'}
            </h1>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Search peer candidates and send invitations to join{' '}
            <strong>{team?.teamName || 'your team'}</strong>.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {!isRecruitingMode ? (
            <button
              type="button"
              onClick={handleDoneSelection}
              className="h-9 px-4 rounded-lg bg-[#1D63ED] hover:bg-[#1752C9] text-white text-xs font-semibold shadow-xs transition-colors inline-flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Done ({selectedInCreation.length} Selected)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/lead/join-requests')}
              className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
            >
              ← Join Requests Queue
            </button>
          )}
        </div>
      </div>

      {/* Search & Filter Header Card */}
      <div className="surface-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search candidate by name, USN, or technical skills..."
              className="w-full h-9 pl-9 pr-8 rounded-lg border border-[#D6E4EE] bg-slate-50/60 focus:bg-white focus:border-[#1D63ED] text-xs text-[#0A2540] outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Looking for Team Toggle */}
            <button
              type="button"
              onClick={() => {
                setOnlyLookingForTeam((v) => !v);
                setVisibleLimit(PAGE_SIZE);
              }}
              className={`h-9 px-3 rounded-lg border text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center gap-1 ${
                onlyLookingForTeam
                  ? 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0]'
                  : 'bg-white text-slate-600 border-[#D6E4EE]'
              }`}
            >
              {onlyLookingForTeam ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Looking for Team</span>
                </>
              ) : (
                'All Students'
              )}
            </button>

            {/* Sort Dropdown */}
            <div className="flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-[#D6E4EE] bg-white">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'name' | 'usn')}
                aria-label="Sort candidates"
                className="bg-transparent text-xs font-semibold text-[#0A2540] outline-none"
              >
                <option value="name">Name (A-Z)</option>
                <option value="usn">By USN</option>
              </select>
            </div>
          </div>
        </div>

        {/* Branch Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pt-1">
          {BRANCH_OPTIONS.map((branch) => (
            <button
              key={branch}
              type="button"
              onClick={() => {
                setSelectedBranch(branch);
                setVisibleLimit(PAGE_SIZE);
              }}
              className={`h-7 px-2.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                selectedBranch === branch
                  ? 'bg-[#1D63ED] text-white font-bold'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {branch}
            </button>
          ))}
        </div>

        {/* Semester Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide mr-1 shrink-0">
            Semester:
          </span>
          {SEMESTER_OPTIONS.map((sem) => (
            <button
              key={sem}
              type="button"
              onClick={() => {
                setSelectedSemester(sem);
                setVisibleLimit(PAGE_SIZE);
              }}
              className={`h-6 px-2.5 rounded text-[11px] font-semibold whitespace-nowrap transition-colors ${
                selectedSemester === sem
                  ? 'bg-[#0F4C81] text-white font-bold'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {sem === 'All' ? 'All Semesters' : `Sem ${sem}`}
            </button>
          ))}
        </div>
      </div>

      {/* Candidates Grid */}
      {loading ? (
        <div className="py-20 text-center text-slate-500 space-y-2">
          <Loader2 className="w-8 h-8 animate-spin mx-auto text-[#1D63ED]" />
          <div className="text-sm">Searching candidates...</div>
        </div>
      ) : filteredAndSortedStudents.length === 0 ? (
        <div className="surface-card p-14 text-center space-y-2">
          <Users className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-base font-bold text-[#0A2540]">No available candidates found</h3>
          <p className="text-xs text-slate-500">Try loosening your branch or semester filters.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleStudents.map((student) => {
              const isSelected = selectedInCreation.some((s) => s.id === student.id);
              const pendingInvite = sentInvites.find((i) => i.studentId === student.id || i.inviteeId === student.id);
              const isActing = actingStudentId === student.id;
              const skills = student.skills || [];

              return (
                <div
                  key={student.id}
                  className="surface-card p-5 flex flex-col justify-between gap-4 hover:border-[#BFDBFE] transition-all"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start gap-3.5">
                      <div className="w-10 h-10 rounded-xl bg-[#0F4C81] text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-2xs font-mono">
                        {(student.fullName || 'S').charAt(0).toUpperCase()}
                      </div>
                      <div className="space-y-0.5 min-w-0">
                        <h3 className="font-bold text-[13.5px] text-[#0A2540] truncate">
                          {student.fullName}
                        </h3>
                        <div className="text-xs font-mono text-slate-500">
                          <strong>{student.usn || 'USN not set'}</strong>
                        </div>
                        <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                          {student.branch && (
                            <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#1D63ED] text-[10.5px] font-bold font-mono">
                              {student.branch}
                            </span>
                          )}
                          {student.semester != null && (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10.5px] font-semibold font-mono">
                              Sem {student.semester}
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded bg-[#ECFDF5] text-[#15803D] text-[10px] font-bold">
                            Available
                          </span>
                        </div>
                      </div>
                    </div>

                    {skills.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {skills.slice(0, 4).map((skill) => (
                          <span
                            key={skill}
                            className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-[10.5px] font-semibold text-slate-600"
                          >
                            {skill}
                          </span>
                        ))}
                        {skills.length > 4 && (
                          <span className="text-[10px] font-semibold text-slate-400 self-center">
                            +{skills.length - 4} more
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewStudent(student)}
                      className="text-xs font-semibold text-slate-500 hover:text-[#1D63ED] transition-colors"
                    >
                      View Profile →
                    </button>

                    {!isRecruitingMode ? (
                      <button
                        type="button"
                        onClick={() => handleToggleCreationSelect(student)}
                        className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-all inline-flex items-center gap-1 ${
                          isSelected
                            ? 'bg-[#15803D] text-white border-[#15803D]'
                            : 'border-[#D6E4EE] bg-white text-[#1D63ED] hover:bg-[#EFF6FF]'
                        }`}
                      >
                        {isSelected ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Selected</span>
                          </>
                        ) : (
                          '+ Select'
                        )}
                      </button>
                    ) : pendingInvite ? (
                      <button
                        type="button"
                        onClick={() => handleCancelInvite(pendingInvite.id)}
                        className="h-8 px-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] text-xs font-semibold hover:bg-amber-100"
                      >
                        Invited (Cancel)
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isActing}
                        onClick={() => handleSendInvite(student.id)}
                        className="h-8 px-3.5 rounded-lg bg-[#0F4C81] hover:bg-[#1D63ED] text-white text-xs font-semibold transition-colors disabled:opacity-50"
                      >
                        {isActing ? 'Inviting...' : '+ Invite'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                className="h-9 px-5 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F4C81]"
              >
                Load More Candidates ({filteredAndSortedStudents.length - visibleLimit} remaining)
              </button>
            </div>
          )}
        </>
      )}

      {/* Unified Profile Sheet */}
      <ProfileViewSheet
        isOpen={Boolean(previewStudent)}
        onClose={() => setPreviewStudent(null)}
        profile={previewStudent}
      />
    </div>
  );
};
