import { useEffect, useState } from "react";
import api from "../../services/api";
import { getSessionAuthHeaders } from "../../services/authHeaders";
import "../../pages/admin/UserManagementPage.css";

interface Entry {
  acted_at: string;
  actor_id: string | null;
  action: string;
  record_type: string;
  record_id: string;
  event_key: string;
}
interface Page { entries: Entry[]; hasNext: boolean }

const actions: Record<string, string> = {
  deactivate: "Deactivated account", reactivate: "Reactivated account",
  created: "Created school", renamed: "Renamed school", activated: "Activated school",
  deactivated: "Deactivated school", legacy_backfill: "Initialized legacy school",
  authorized: "Authorized invitation", invitation_sent: "Requested setup email",
  invitation_resent: "Requested another setup email", invitation_send_failed: "Setup email request failed",
  accepted: "Accepted invitation", role_activated: "Activated School Admin role", cancelled: "Cancelled invitation",
};
const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium", timeStyle: "long",
});

export default function ActivityLogPage() {
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setFailed(false);
      setResult(null);
      try {
        const headers = await getSessionAuthHeaders("Please sign in again.");
        const response = await api.get<Page>("/api/admin/activity-log", {
          headers, params: { page }, signal: controller.signal,
        });
        if (!controller.signal.aborted) setResult(response.data);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [page, attempt]);

  return <section className="admin-users-page">
    <header className="admin-users-header"><h1>Activity Log</h1></header>
    {failed ? <div className="admin-users-message admin-users-message--error" role="alert">Activity history could not be loaded. <button className="admin-users-clear" onClick={() => setAttempt(attempt + 1)}>Retry</button></div>
      : !result ? <p className="admin-users-loading" role="status">Loading activity history...</p>
      : result.entries.length === 0 ? <p className="admin-users-empty" role="status">No activity on this page.</p>
      : <div className="admin-users-table-scroll"><table className="admin-users-table" aria-label="Activity Log">
        <thead><tr>{["Timestamp", "Actor", "Action", "Affected record"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{result.entries.map(entry => <tr key={entry.event_key}>
          <td><time dateTime={entry.acted_at}>{dateFormat.format(new Date(entry.acted_at))}</time></td>
          <td>{entry.actor_id ?? "System"}</td><td>{actions[entry.action] ?? entry.action}</td>
          <td>{entry.record_type} {entry.record_id}</td>
        </tr>)}</tbody>
      </table></div>}
    <nav aria-label="Activity log pages">
      <button className="admin-users-clear" disabled={page === 1 || !result} onClick={() => setPage(page - 1)}>Previous</button>
      <span aria-live="polite"> Page {page} </span>
      <button className="admin-users-clear" disabled={!result?.hasNext} onClick={() => setPage(page + 1)}>Next</button>
    </nav>
  </section>;
}
