import React, { useState, useMemo } from 'react';
import {
  BarChart3,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  ArrowRight,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { MentorCommandCatalogue } from '../../utils/mentorCommandCatalogue';

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  'bar-chart': <BarChart3 className="w-3.5 h-3.5 text-[#0B4D88]" />,
  'file-text': <FileText className="w-3.5 h-3.5 text-[#0B4D88]" />,
  calendar: <Calendar className="w-3.5 h-3.5 text-[#0B4D88]" />,
  'trending-up': <TrendingUp className="w-3.5 h-3.5 text-[#0B4D88]" />,
  'check-circle': <CheckCircle2 className="w-3.5 h-3.5 text-[#328F81]" />,
};

interface MentorCommandsGuideProps {
  isOpen: boolean;
  onClose: () => void;
  onCommandSelected: (command: string) => void;
}

export const MentorCommandsGuide: React.FC<MentorCommandsGuideProps> = ({
  isOpen,
  onClose,
  onCommandSelected,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCat, setExpandedCat] = useState<string>('team_overview');

  const searchResults = useMemo(
    () => (searchQuery.trim() ? MentorCommandCatalogue.searchCommands(searchQuery) : null),
    [searchQuery]
  );

  const handleSelect = (command: string) => {
    onClose();
    onCommandSelected(command);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Mentor AI Commands Guide"
      subtitle="Browse supported queries, visualizations, exports, and approval-gated write actions."
      maxWidth={680}
    >
      <div className="space-y-4">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search commands (e.g. marks, attendance, export, schedule)..."
            className="w-full h-9 pl-9 pr-8 rounded-lg border border-[#D6E4EE] bg-slate-50 text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="max-h-[420px] overflow-y-auto space-y-2.5 pr-1">
          {searchResults ? (
            searchResults.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No commands match "{searchQuery}".
              </div>
            ) : (
              searchResults.map((ex, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSelect(ex.command)}
                  className="w-full p-3 rounded-xl border border-[#D6E4EE] bg-white hover:bg-[#F8FBFF] hover:border-[#93C5FD] text-left flex items-center justify-between gap-3 transition-colors"
                >
                  <div>
                    <div className="text-xs font-bold text-[#0A2540]">{ex.command}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{ex.description}</div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-[#1D63ED] shrink-0" />
                </button>
              ))
            )
          ) : (
            MentorCommandCatalogue.categories.map((cat) => {
              const isOpenCat = expandedCat === cat.id;
              return (
                <div
                  key={cat.id}
                  className="border border-[#D6E4EE] rounded-xl overflow-hidden bg-white"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedCat(isOpenCat ? '' : cat.id)}
                    className="w-full px-4 py-3 flex items-center justify-between bg-[#F8FAFC] hover:bg-[#EFF6FF]/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-[#0A2540]">
                      {CATEGORY_ICONS[cat.icon] || <BookOpen className="w-3.5 h-3.5 text-[#0B4D88]" />}
                      <span>{cat.title}</span>
                    </div>
                    {isOpenCat ? (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400" />
                    )}
                  </button>

                  {isOpenCat && (
                    <div className="divide-y divide-slate-100">
                      {cat.examples.map((ex, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => handleSelect(ex.command)}
                          className="w-full px-4 py-2.5 hover:bg-[#F8FBFF] text-left flex items-center justify-between gap-3 transition-colors"
                        >
                          <div>
                            <div className="text-xs font-semibold text-[#0F4C81]">{ex.command}</div>
                            <div className="text-[11px] text-slate-500">{ex.description}</div>
                          </div>
                          <span className="text-[10.5px] font-bold text-[#1D63ED] shrink-0">
                            Run →
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
};
