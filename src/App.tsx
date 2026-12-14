import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { ChatWorkspace } from './components/ChatWorkspace';
import { LandingPage } from './components/LandingPage';

type AppRoute = 'landing' | 'chat' | 'admin' | 'manager';

export interface LaunchChatOptions {
  showTrialKeyBanner?: boolean;
  trialAbuseBlocked?: boolean;
}

function getRoute(): AppRoute {
  const path = window.location.pathname;
  const hash = window.location.hash;
  if (
    path.startsWith('/manager') ||
    path.startsWith('/subadmin') ||
    hash.startsWith('#/manager') ||
    hash.startsWith('#/subadmin')
  ) {
    return 'manager';
  }
  if (path.startsWith('/admin') || hash.startsWith('#/admin')) {
    return 'admin';
  }
  if (path.startsWith('/chat') || hash.startsWith('#/chat')) {
    return 'chat';
  }
  return 'landing';
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(getRoute);
  const [pendingPrompt, setPendingPrompt] = useState<string>('');
  const [trialBannerState, setTrialBannerState] = useState<{
    show: boolean;
    trialAbuseBlocked: boolean;
  }>({ show: false, trialAbuseBlocked: false });

  useEffect(() => {
    const onRouteChange = () => setRoute(getRoute());
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);
    return () => {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('hashchange', onRouteChange);
    };
  }, []);

  const navigateToChat = useCallback((initialPrompt?: string, options?: LaunchChatOptions) => {
    if (typeof initialPrompt === 'string' && initialPrompt.trim()) {
      setPendingPrompt(initialPrompt.trim());
    }
    if (options?.showTrialKeyBanner) {
      setTrialBannerState({
        show: true,
        trialAbuseBlocked: Boolean(options.trialAbuseBlocked),
      });
    }
    if (window.location.pathname !== '/chat' || window.location.hash) {
      window.history.pushState({}, '', '/chat');
    }
    setRoute('chat');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const navigateToLanding = useCallback(() => {
    if (window.location.pathname !== '/' || window.location.hash) {
      window.history.pushState({}, '', '/');
    }
    setRoute('landing');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const consumeInitialPrompt = useCallback(() => {
    setPendingPrompt('');
  }, []);

  const dismissTrialBanner = useCallback(() => {
    setTrialBannerState({ show: false, trialAbuseBlocked: false });
  }, []);

  if (route === 'admin' || route === 'manager') {
    return (
      <AdminDashboard
        onBackToChat={() => navigateToChat()}
        initialLoginMode={route === 'manager' ? 'sub_admin' : 'super_admin'}
      />
    );
  }

  if (route === 'chat') {
    return (
      <ChatWorkspace
        onNavigateHome={navigateToLanding}
        initialPrompt={pendingPrompt}
        onConsumeInitialPrompt={consumeInitialPrompt}
        initialShowTrialBanner={trialBannerState.show}
        initialTrialAbuseBlocked={trialBannerState.trialAbuseBlocked}
        onDismissInitialTrialBanner={dismissTrialBanner}
      />
    );
  }

  return <LandingPage onLaunchChat={navigateToChat} />;
}
