import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../theme/ThemeProvider';

interface ThemeToggleProps {
  className?: string;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ className = '' }) => {
  const { isDark, toggleTheme } = useTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={`w-8 h-8 rounded-lg border border-[#D1E2EC] dark:border-[#253B56] bg-white dark:bg-[#182B42] hover:bg-slate-50 dark:hover:bg-[#1E3550] text-[#48647D] dark:text-[#A9BDD0] flex items-center justify-center transition-colors ${className}`}
    >
      {isDark ? <Sun className="w-4 h-4 text-[#DEB05C]" /> : <Moon className="w-4 h-4 text-[#0B4D88]" />}
    </button>
  );
};
