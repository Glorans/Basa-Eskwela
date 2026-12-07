import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchStudentNotifications,
  loadReadNotificationIds,
  loadSeenToastNotificationIds,
  markNotificationIdAsRead,
  markNotificationIdsAsRead,
  readNotificationStorageKey,
  recordSeenToastNotificationIds,
  resolveNotificationTarget,
  type StudentNotification,
  type StudentNotificationsDependencies,
  type StudentNotificationTarget,
} from "../services/studentNotificationsService.ts";

export const DEFAULT_NOTIFICATION_POLL_MS = 15_000;
export const DEFAULT_TOAST_DURATION_MS = 5_000;
const MAX_VISIBLE_TOASTS = 5;

export type StudentNotificationItem = StudentNotification & {
  isRead: boolean;
};

export interface UseStudentNotificationsOptions {
  studentId: string | null;
  enabled: boolean;
  pollIntervalMs?: number;
  toastDurationMs?: number;
  deps?: StudentNotificationsDependencies;
  onNavigate?: (target: StudentNotificationTarget) => void;
}

export function useStudentNotifications({
  studentId,
  enabled,
  pollIntervalMs = DEFAULT_NOTIFICATION_POLL_MS,
  toastDurationMs = DEFAULT_TOAST_DURATION_MS,
  deps,
  onNavigate,
}: UseStudentNotificationsOptions) {
  const [rawNotifications, setRawNotifications] = useState<StudentNotification[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [navigationError, setNavigationError] = useState("");
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<StudentNotificationItem[]>([]);

  const inFlightRef = useRef(false);
  const baselineEstablishedRef = useRef(false);
  const sessionEpochRef = useRef(0);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;

  const clearAllToastTimers = useCallback(() => {
    for (const timer of toastTimersRef.current.values()) {
      clearTimeout(timer);
    }
    toastTimersRef.current.clear();
  }, []);

  const dismissToast = useCallback((notificationId: string) => {
    const timer = toastTimersRef.current.get(notificationId);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(notificationId);
    }
    setToasts((current) => current.filter((item) => item.id !== notificationId));
  }, []);

  const enqueueToasts = useCallback(
    (items: StudentNotificationItem[]) => {
      if (items.length === 0) return;

      const fresh = items.slice(0, MAX_VISIBLE_TOASTS);
      setToasts((current) => {
        const existingIds = new Set(current.map((item) => item.id));
        const additions = fresh.filter((item) => !existingIds.has(item.id));
        if (additions.length === 0) return current;
        return [...additions, ...current].slice(0, MAX_VISIBLE_TOASTS);
      });

      for (const item of fresh) {
        if (toastTimersRef.current.has(item.id)) continue;
        const timer = setTimeout(() => {
          toastTimersRef.current.delete(item.id);
          setToasts((current) => current.filter((toast) => toast.id !== item.id));
        }, toastDurationMs);
        toastTimersRef.current.set(item.id, timer);
      }
    },
    [toastDurationMs],
  );

  const loadNotifications = useCallback(
    async ({ isPoll = false }: { isPoll?: boolean } = {}) => {
      if (!enabled || !studentId) return;
      if (inFlightRef.current) return;

      const epoch = sessionEpochRef.current;
      inFlightRef.current = true;

      if (!isPoll && !baselineEstablishedRef.current) {
        setLoading(true);
      }

      try {
        const fetched = await fetchStudentNotifications(studentId, depsRef.current);
        if (sessionEpochRef.current !== epoch) return;

        const currentReadIds = loadReadNotificationIds(studentId);
        setReadIds(currentReadIds);
        setRawNotifications(fetched);
        setError("");

        const fetchedIds = fetched.map((item) => item.id);
        const seenIds = loadSeenToastNotificationIds(studentId);

        if (!baselineEstablishedRef.current) {
          // Establish baseline on first load so historical assignments never trigger a toast flood.
          baselineEstablishedRef.current = true;
          recordSeenToastNotificationIds(studentId, fetchedIds);
        } else {
          const newArrivals = fetched
            .filter((item) => !seenIds.has(item.id) && !currentReadIds.has(item.id))
            .map((item) => ({ ...item, isRead: false }));

          if (newArrivals.length > 0) {
            recordSeenToastNotificationIds(
              studentId,
              newArrivals.map((item) => item.id),
            );
            enqueueToasts(newArrivals);
          }
        }
      } catch (err) {
        if (sessionEpochRef.current !== epoch) return;
        const message =
          err instanceof Error && err.message
            ? err.message
            : "Unable to load notifications right now.";
        setError(message);
      } finally {
        if (sessionEpochRef.current === epoch) {
          inFlightRef.current = false;
          setLoading(false);
        }
      }
    },
    [enabled, studentId, enqueueToasts],
  );

  // Reset state when account changes or signs out, then start polling for the authenticated student.
  useEffect(() => {
    sessionEpochRef.current += 1;
    inFlightRef.current = false;
    baselineEstablishedRef.current = false;
    clearAllToastTimers();
    setToasts([]);
    setNavigationError("");
    setOpeningId(null);

    if (!enabled || !studentId) {
      setRawNotifications([]);
      setReadIds(new Set());
      setLoading(false);
      setError("");
      return;
    }

    setRawNotifications([]);
    setError("");
    setReadIds(loadReadNotificationIds(studentId));
    void loadNotifications({ isPoll: false });

    const intervalId = setInterval(() => {
      void loadNotifications({ isPoll: true });
    }, pollIntervalMs);

    const handleStorage = (event: StorageEvent) => {
      if (event.key === readNotificationStorageKey(studentId)) {
        setReadIds(loadReadNotificationIds(studentId));
      }
    };

    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("storage", handleStorage);
    }

    return () => {
      sessionEpochRef.current += 1;
      clearInterval(intervalId);
      clearAllToastTimers();
      if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
        window.removeEventListener("storage", handleStorage);
      }
    };
  }, [enabled, studentId, pollIntervalMs, loadNotifications, clearAllToastTimers]);

  const notifications = useMemo<StudentNotificationItem[]>(
    () =>
      rawNotifications.map((item) => ({
        ...item,
        isRead: readIds.has(item.id),
      })),
    [rawNotifications, readIds],
  );

  const unreadCount = useMemo(
    () => notifications.reduce((count, item) => count + (item.isRead ? 0 : 1), 0),
    [notifications],
  );

  const markAsRead = useCallback(
    (notificationId: string) => {
      if (!studentId || !notificationId) return;
      const next = markNotificationIdAsRead(studentId, notificationId);
      setReadIds(next);
    },
    [studentId],
  );

  const markAllAsRead = useCallback(() => {
    if (!studentId || rawNotifications.length === 0) return;
    const next = markNotificationIdsAsRead(
      studentId,
      rawNotifications.map((item) => item.id),
    );
    setReadIds(next);
  }, [studentId, rawNotifications]);

  const openNotification = useCallback(
    async (notification: StudentNotification): Promise<boolean> => {
      if (!studentId || openingId) return false;
      setOpeningId(notification.id);
      setNavigationError("");

      try {
        const target = await resolveNotificationTarget(notification, studentId, depsRef.current);
        const nextRead = markNotificationIdAsRead(studentId, notification.id);
        setReadIds(nextRead);
        dismissToast(notification.id);
        onNavigateRef.current?.(target);
        return true;
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : "This assignment is no longer accessible.";
        setNavigationError(message);
        void loadNotifications({ isPoll: true });
        return false;
      } finally {
        setOpeningId(null);
      }
    },
    [studentId, openingId, dismissToast, loadNotifications],
  );

  const clearNavigationError = useCallback(() => {
    setNavigationError("");
  }, []);

  const refresh = useCallback(() => loadNotifications({ isPoll: false }), [loadNotifications]);

  return {
    notifications,
    unreadCount,
    loading,
    error,
    navigationError,
    openingId,
    toasts,
    markAsRead,
    markAllAsRead,
    dismissToast,
    openNotification,
    clearNavigationError,
    refresh,
  };
}
