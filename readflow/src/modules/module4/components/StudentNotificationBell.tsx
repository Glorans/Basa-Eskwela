import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Bell, BookOpen, Check, CheckCheck, ClipboardList, RefreshCw, X } from "lucide-react";
import useAuthenticatedProfile from "../../../hooks/useAuthenticatedProfile";
import { useStudentNotifications } from "../hooks/useStudentNotifications.ts";
import { formatNotificationDateTime } from "../services/studentNotificationsService.ts";
import "./StudentNotificationBell.css";

interface StudentNotificationBellProps {
  onOpen?: () => void;
}

export default function StudentNotificationBell({ onOpen }: StudentNotificationBellProps) {
  const { profile, loading: profileLoading } = useAuthenticatedProfile();
  const isStudent = !profileLoading && profile?.role === "student" && Boolean(profile?.id);
  const studentId = isStudent ? profile.id : null;

  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const {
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
  } = useStudentNotifications({
    studentId,
    enabled: isStudent,
    onNavigate: (target) => {
      setOpen(false);
      navigate(target.to, target.state ? { state: target.state } : undefined);
    },
  });

  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", handleOutside);
    return () => document.removeEventListener("pointerdown", handleOutside);
  }, [open]);

  if (!isStudent) {
    return null;
  }

  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);
  const bellLabel = unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications";

  return (
    <>
      <div
        className="student-notif"
        ref={rootRef}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            setOpen(false);
            triggerRef.current?.focus();
            event.stopPropagation();
          }
        }}
      >
        <button
          ref={triggerRef}
          type="button"
          className="student-notif-trigger"
          aria-label={bellLabel}
          title={bellLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={() => {
            if (!open) onOpen?.();
            setOpen((current) => !current);
          }}
        >
          <Bell size={20} aria-hidden="true" />
          {unreadCount > 0 && (
            <span className="student-notif-badge" aria-hidden="true">
              {badgeText}
            </span>
          )}
        </button>

        {open && (
          <section
            id={panelId}
            className="student-notif-panel"
            role="dialog"
            aria-label="Student notifications"
          >
            <header className="student-notif-panel-head">
              <div className="student-notif-panel-title-wrap">
                <h2>Notifications</h2>
                {unreadCount > 0 && (
                  <span className="student-notif-count-pill">{unreadCount} unread</span>
                )}
              </div>

              <button
                type="button"
                className="student-notif-mark-all"
                onClick={markAllAsRead}
                disabled={loading || unreadCount === 0}
              >
                <CheckCheck size={15} aria-hidden="true" />
                Mark all as read
              </button>
            </header>

            {navigationError && (
              <div className="student-notif-inline-alert" role="alert">
                <span>{navigationError}</span>
                <button
                  type="button"
                  className="student-notif-alert-close"
                  aria-label="Dismiss message"
                  onClick={clearNavigationError}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            )}

            <div className="student-notif-body">
              {loading ? (
                <div className="student-notif-state" role="status">
                  <p>Loading your notifications...</p>
                </div>
              ) : error && notifications.length === 0 ? (
                <div className="student-notif-state student-notif-state--error" role="alert">
                  <p>{error}</p>
                  <button
                    type="button"
                    className="student-notif-retry"
                    onClick={() => void refresh()}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    Retry
                  </button>
                </div>
              ) : notifications.length === 0 ? (
                <div className="student-notif-state">
                  <span className="student-notif-empty-icon" aria-hidden="true">
                    <Bell size={22} />
                  </span>
                  <p className="student-notif-empty-title">No notifications yet</p>
                  <p className="student-notif-empty-copy">
                    When your teacher assigns a reading module or reading activity, it will appear here.
                  </p>
                </div>
              ) : (
                <>
                  {error && (
                    <div className="student-notif-inline-alert" role="alert">
                      <span>Unable to refresh latest notifications.</span>
                      <button
                        type="button"
                        className="student-notif-retry-inline"
                        onClick={() => void refresh()}
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  <ul className="student-notif-list" aria-label="Assignment notifications">
                    {notifications.map((item) => {
                      const assignedTime = formatNotificationDateTime(item.assignedAt);
                      const isOpening = openingId === item.id;
                      const ItemIcon = item.kind === "module" ? BookOpen : ClipboardList;

                      return (
                        <li
                          key={item.id}
                          className={`student-notif-card${
                            item.isRead ? " student-notif-card--read" : " student-notif-card--unread"
                          }`}
                        >
                          <div className="student-notif-card-top">
                            <span
                              className={`student-notif-type student-notif-type--${item.kind}`}
                            >
                              <ItemIcon size={13} aria-hidden="true" />
                              {item.kind === "module" ? "Reading Module" : "Reading Activity"}
                            </span>

                            <span className="student-notif-status">
                              {!item.isRead && (
                                <span className="student-notif-unread-dot" aria-hidden="true" />
                              )}
                              <span>{item.isRead ? "Read" : "Unread"}</span>
                            </span>
                          </div>

                          <h3 className="student-notif-card-title">{item.title}</h3>
                          <p className="student-notif-card-desc">{item.description}</p>

                          <dl className="student-notif-meta">
                            <div>
                              <dt>Room:</dt>
                              <dd>{item.roomName}</dd>
                            </div>
                            <div>
                              <dt>Teacher:</dt>
                              <dd>{item.teacherName ?? "Classroom Teacher"}</dd>
                            </div>
                            <div>
                              <dt>Item:</dt>
                              <dd>{item.itemTitle}</dd>
                            </div>
                            {item.dueAt && (
                              <div>
                                <dt>Due:</dt>
                                <dd>{formatNotificationDateTime(item.dueAt)}</dd>
                              </div>
                            )}
                            {assignedTime && (
                              <div>
                                <dt>Assigned:</dt>
                                <dd>{assignedTime}</dd>
                              </div>
                            )}
                          </dl>

                          <div className="student-notif-actions">
                            <button
                              type="button"
                              className="student-notif-view-btn"
                              disabled={Boolean(openingId)}
                              onClick={() => void openNotification(item)}
                            >
                              {isOpening ? "Opening..." : item.actionLabel}
                            </button>

                            {!item.isRead && (
                              <button
                                type="button"
                                className="student-notif-read-btn"
                                onClick={() => markAsRead(item.id)}
                              >
                                <Check size={14} aria-hidden="true" />
                                Mark as read
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          </section>
        )}
      </div>

      {(toasts.length > 0 || (navigationError && !open)) && (
        <div
          className="student-notif-toast-region"
          aria-live="polite"
          aria-label="New assignment alerts"
        >
          {navigationError && !open && (
            <div className="student-notif-toast student-notif-toast--error" role="alert">
              <div className="student-notif-toast-head">
                <strong>Unable to open assignment</strong>
                <button
                  type="button"
                  className="student-notif-toast-close"
                  aria-label="Dismiss alert"
                  onClick={clearNavigationError}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
              <p className="student-notif-toast-desc">{navigationError}</p>
            </div>
          )}

          {toasts.map((toast) => (
            <article key={toast.id} className="student-notif-toast" role="status">
              <div className="student-notif-toast-head">
                <span className="student-notif-toast-badge">
                  {toast.kind === "module" ? "Reading Module" : "Reading Activity"}
                </span>
                <button
                  type="button"
                  className="student-notif-toast-close"
                  aria-label="Dismiss notification"
                  onClick={() => dismissToast(toast.id)}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>

              <h3 className="student-notif-toast-title">{toast.title}</h3>
              <p className="student-notif-toast-desc">{toast.description}</p>
              {toast.dueAt && <p className="student-notif-toast-desc">Due: {formatNotificationDateTime(toast.dueAt)}</p>}

              <div className="student-notif-toast-footer">
                <button
                  type="button"
                  className="student-notif-toast-action"
                  disabled={Boolean(openingId)}
                  onClick={() => void openNotification(toast)}
                >
                  {openingId === toast.id ? "Opening..." : toast.actionLabel}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
