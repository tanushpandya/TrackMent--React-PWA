import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, ArrowUpRight } from 'lucide-react';
import { FluidMascot } from '../mascot/FluidMascot';

export const MentorAiFloatingMascot: React.FC = () => {
  const navigate = useNavigate();

  return (
    <button
      type="button"
      onClick={() => navigate('/mentor/ai-assistant')}
      aria-label="Open TrackMent AI Mentor Assistant"
      className="fixed bottom-5 right-5 z-40 group flex items-center gap-2.5 pl-2 pr-4 py-2 rounded-full bg-white/95 backdrop-blur-md border border-[#BFDBFE] shadow-lg hover:shadow-xl hover:border-[#1D63ED] transition-all"
    >
      <div className="w-10 h-10 rounded-full bg-[#EFF6FF] flex items-center justify-center overflow-hidden border border-[#BFDBFE]">
        <FluidMascot mood="happy" size={38} />
      </div>
      <div className="text-left">
        <div className="flex items-center gap-1 text-xs font-extrabold text-[#0A2540]">
          <Sparkles className="w-3.5 h-3.5 text-[#1D63ED]" />
          <span>Mentor AI</span>
          <ArrowUpRight className="w-3 h-3 text-slate-400 group-hover:text-[#1D63ED] transition-colors" />
        </div>
        <div className="text-[10.5px] font-medium text-slate-500">
          Grades, queries &amp; actions
        </div>
      </div>
    </button>
  );
};
