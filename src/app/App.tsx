import React, { useEffect } from 'react';
import { RouterProvider } from 'react-router-dom';
import { ThemeProvider } from '../theme/ThemeProvider';
import { BootstrapProvider } from '../context/BootstrapContext';
import { AuthProvider } from '../context/AuthContext';
import { TeamProvider } from '../context/TeamContext';
import { ToastProvider } from '../context/ToastContext';
import { PushNotificationsService } from '../services/pushNotifications.service';
import { router } from './router';

export const App: React.FC = () => {
  useEffect(() => {
    PushNotificationsService.initForegroundListener();
  }, []);

  return (
    <ThemeProvider>
      <BootstrapProvider>
        <AuthProvider>
          <TeamProvider>
            <ToastProvider>
              <RouterProvider router={router} />
            </ToastProvider>
          </TeamProvider>
        </AuthProvider>
      </BootstrapProvider>
    </ThemeProvider>
  );
};

export default App;
