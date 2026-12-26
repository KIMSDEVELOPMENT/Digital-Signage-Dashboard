import { useState, useEffect } from 'react';
import { getBranchConfig } from '../config/branchRegistry';
import socket from '../../../common/services/socket';

const SSE_URL = import.meta.env.VITE_API_URL 
  ? `${import.meta.env.VITE_API_URL}/display/stream` 
  : `${window.location.origin}/api/display/stream`;

/**
 * useDisplayPlaylist
 *
 * Encapsulates all data-fetching, playlist-building and real-time
 * update logic that powers the digital signage screens.
 *
 * @param {string} branch   - branch slug from URL params (e.g. "sscc", "kims")
 * @param {string} location - location slug from URL params (e.g. "kss", "a-block")
 *
 * @returns {{ pages, playlist, loading, error }}
 */
export const useDisplayPlaylist = (branch, location) => {
  const [pages, setPages] = useState([]);
  const [playlist, setPlaylist] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isNotFound, setIsNotFound] = useState(false);

  useEffect(() => {
    if (!branch || !location) return;

    let cancelled = false;
    let eventSource = null;
    let reconnectTimeout = null;
    let autoRefreshInterval = null;
    let listenersAttached = false;

    const config = getBranchConfig(branch);

    const fetchAndBuild = async (silent = false) => {
      try {
        if (!silent) setLoading(true);
        const { pages: builtPages, playlist: builtPlaylist } = await config.buildPages(branch, location);
        if (cancelled) return false;
        setPages((prevPages) => {
          if (silent && prevPages.length > 0 && JSON.stringify(prevPages) === JSON.stringify(builtPages)) {
            return prevPages;
          }
          return builtPages;
        });
        setPlaylist(builtPlaylist);
        setError(null);
        setIsNotFound(false);
        return true;
      } catch (err) {
        if (cancelled) return false;
        console.error('Error fetching display playlist:', err);
        const status = err.status || err.response?.status;
        const message = err.response?.data?.message || err.message || 'Unknown Network Error';
        if (!silent || status === 404) {
          setIsNotFound(status === 404);
          if (status === 404) {
            setPages([]);
            setPlaylist(null);
          }
          setError(status === 404 ? message : `Unable to load display configuration. Error: ${message}`);
        }
        return false;
      } finally {
        if (!silent && !cancelled) setLoading(false);
      }
    };

    const handleSignageRefresh = (payload) => {
      console.log('[Socket.IO] Real-time signage:refresh received — updating display screen seamlessly:', payload);
      fetchAndBuild(true);
    };

    const handleSocketConnect = () => {
      console.log('[Socket.IO] Connected/Reconnected — re-syncing display data...');
      socket.emit('join:display', { branch, location });
      fetchAndBuild(true);
    };

    const connectSSE = () => {
      try {
        if (eventSource) eventSource.close();
        eventSource = new EventSource(SSE_URL);

        eventSource.onmessage = (event) => {
          const data = event.data;
          if (data === 'update' || data === '"update"' || (typeof data === 'string' && data.includes('update'))) {
            console.log('[SSE] Real-time update received — refreshing display playlist immediately...');
            fetchAndBuild(true);
          }
        };

        eventSource.onerror = (err) => {
          console.warn('[SSE] Connection error (retrying in 5s)...', err);
          eventSource.close();
          if (reconnectTimeout) clearTimeout(reconnectTimeout);
          if (!cancelled) {
            reconnectTimeout = setTimeout(connectSSE, 5000);
          }
        };
      } catch (e) {
        console.error('[SSE] Failed to initialize EventSource:', e);
      }
    };

    // Initial fetch — only attach real-time listeners if screen is valid
    fetchAndBuild().then((ok) => {
      if (!ok || cancelled) return;

      listenersAttached = true;
      socket.emit('join:display', { branch, location });
      socket.on('signage:refresh', handleSignageRefresh);
      socket.on('connect', handleSocketConnect);

      connectSSE();

      const AUTO_REFRESH_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
      autoRefreshInterval = setInterval(() => {
        console.log('[DisplayScreen] 10-minute scheduled refresh: Re-fetching playlist for all departments...');
        fetchAndBuild(true);
      }, AUTO_REFRESH_INTERVAL_MS);
    });

    return () => {
      cancelled = true;
      if (listenersAttached) {
        socket.off('signage:refresh', handleSignageRefresh);
        socket.off('connect', handleSocketConnect);
      }
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (eventSource) eventSource.close();
      if (autoRefreshInterval) clearInterval(autoRefreshInterval);
    };
  }, [branch, location]);

  return { pages, playlist, loading, error, isNotFound };
};
