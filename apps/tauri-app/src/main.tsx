import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import CapturePage from '@/pages/capture';
import ScreenshotPopupPage from '@/pages/screenshot-popup';
import App from './App';
import './index.css';

/** 根据窗口 URL query 参数分发根视图，实现单构建多窗口复用 */
const view = new URLSearchParams(window.location.search).get('view') ?? 'main';

const VIEW_COMPONENT_MAP: Record<string, () => React.JSX.Element> = {
  main: () => <App />,
  capture: () => <CapturePage />,
  popup: () => <ScreenshotPopupPage />,
};

const RootView = VIEW_COMPONENT_MAP[view] ?? VIEW_COMPONENT_MAP.main;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootView />
  </StrictMode>,
);
