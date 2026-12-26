import React, { useEffect, useState, Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { MobileTabs } from './MobileTabs';
import { CommandPalette } from './CommandPalette';
import { RouteLoadingSpinner } from '../common/RouteLoadingSpinner';
import { OfflineBanner } from '../common/StateViews';

const COLLAPSE_KEY = 'tm-sidebar-collapsed';

export const AppShell: React.FC = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  const toggleCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSE_KEY, String(next));
      } catch {
        // Ignore storage write restriction
      }
      return next;
    });
  };

  return (
    <div
      className="min-h-[100dvh] bg-[var(--surface-canvas)] text-[var(--text-primary)] md:grid"
      style={{
        gridTemplateColumns: sidebarCollapsed
          ? '68px minmax(0, 1fr)'
          : '240px minmax(0, 1fr)',
      }}
    >
      {/* Desktop Sticky Sidebar & Mobile Slide Drawer */}
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleCollapse}
      />

      {/* Main Content Area */}
      <div className="min-w-0 flex flex-col min-h-[100dvh]">
        <Topbar
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onOpenCommandPalette={() => setPaletteOpen(true)}
        />

        <main className="w-full max-w-[1440px] mx-auto px-4 md:px-7 py-5 md:py-7 pb-[88px] md:pb-8 flex-1">
          {!isOnline && (
            <div className="mb-4">
              <OfflineBanner online={isOnline} />
            </div>
          )}

          <Suspense fallback={<RouteLoadingSpinner />}>
            <Outlet />
          </Suspense>
        </main>

        <MobileTabs />
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
};
