import React, { useLayoutEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { BottomNav } from './BottomNav';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

export const AppLayout: React.FC = () => {
  const { pathname, search, key } = useLocation();
  const mainAreaRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const scrollContentToTop = () => {
      if (mainAreaRef.current) {
        mainAreaRef.current.scrollTop = 0;
      }
      if (mainRef.current) {
        mainRef.current.scrollTop = 0;
      }
    };
    scrollContentToTop();
    const rafId = window.requestAnimationFrame(scrollContentToTop);
    return () => window.cancelAnimationFrame(rafId);
  }, [pathname, search, key]);

  return (
    <div className="app-shell">
      <Sidebar />
      <div ref={mainAreaRef} className="main-area">
        <TopBar />
        <main ref={mainRef} className="page-content">
          <Outlet />
        </main>
      </div>
      <BottomNav />
    </div>
  );
};
