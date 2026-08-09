import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';

import App from './App';
import Chronology from './routes/Chronology';
import ReleaseView from './routes/ReleaseView';
import Timeline from './timeline/Timeline';
import './styles.css';
import './timeline/timeline.css';

const router = createBrowserRouter([
  {
    path: '/',
    element: <App />,
    children: [
      // The timeline is the landing view; the release list is the table-view twin, where
      // every value in the chart is also readable as text with its citation.
      { index: true, element: <Timeline /> },
      { path: 'releases', element: <Chronology /> },
      { path: 'release/:releaseId', element: <ReleaseView /> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);
