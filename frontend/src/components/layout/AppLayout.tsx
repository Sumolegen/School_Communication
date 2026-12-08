import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks';
import { BottomNav } from './BottomNav';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

export const AppLayout: React.FC = () => {
  const { activeSuperAdminSchoolId } = useAuth();
  const { pathname, search, key } = useLocation();
  const mainAreaRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const [contentScrolling, setContentScrolling] = useState(false);
  const scrollTimerRef = useRef<number | null>(null);
  const ignoreNextScrollRef = useRef(false);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
    };
  }, []);

  useLayoutEffect(() => {
    const scrollContentToTop = () => {
      if (mainAreaRef.current && mainAreaRef.current.scrollTop > 0) {
        ignoreNextScrollRef.current = true;
        mainAreaRef.current.scrollTop = 0;
      }
      if (mainRef.current && mainRef.current.scrollTop > 0) {
        mainRef.current.scrollTop = 0;
      }
      setContentScrolling(false);
    };
    scrollContentToTop();
    const rafId = window.requestAnimationFrame(scrollContentToTop);
    return () => window.cancelAnimationFrame(rafId);
  }, [pathname, search, key]);

  const handleContentScroll = () => {
    if (ignoreNextScrollRef.current) {
      ignoreNextScrollRef.current = false;
      return;
    }
    setContentScrolling(true);
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      setContentScrolling(false);
      scrollTimerRef.current = null;
    }, 650);
  };

  return (
    <div className="app-shell">
      <Sidebar />
      <div
        ref={mainAreaRef}
        onScroll={handleContentScroll}
        className={contentScrolling ? 'main-area auto-hide-scroll is-scrolling' : 'main-area auto-hide-scroll'}
      >
        <TopBar />
        <main ref={mainRef} className="page-content">
          <Outlet key={activeSuperAdminSchoolId ?? 'default'} />
        </main>
      </div>
      <BottomNav />
    </div>
  );
};
