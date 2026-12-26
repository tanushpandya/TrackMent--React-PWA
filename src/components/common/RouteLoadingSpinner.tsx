import React from 'react';
import { SkeletonDashboard } from './StateViews';

export const RouteLoadingSpinner: React.FC = () => (
  <div className="max-w-[1440px] w-full mx-auto px-4 md:px-7 py-6">
    <SkeletonDashboard />
  </div>
);
