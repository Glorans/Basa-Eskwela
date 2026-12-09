import { Archive, School, Home, BookOpen, Trophy, Award, Menu, X, ClipboardList } from "lucide-react";
import type useResponsiveSidebar from "../../hooks/useResponsiveSidebar";
import { Link, useLocation } from "react-router-dom";
import { studentReadingFromClassroom } from "../../modules/module5/services/comprehensionNavigation";
import mascot from "../../assets/mascot.png";
import SidebarLogout from "./SidebarLogout";
import "./BasaSidebar.css";

interface BasaSidebarProps {
  controller: ReturnType<typeof useResponsiveSidebar>;
  open: boolean;
  onClose: () => void;
}

const NAV_ITEMS = [
  { label: "Dashboard", to: "/dashboard", icon: Home, end: true },
  { label: "Learning Rooms", to: "/dashboard/join-classroom", icon: School },
  { label: "Reading Materials", to: "/dashboard/materials", icon: BookOpen },
  { label: "Leaderboard", to: "/dashboard/leaderboard", icon: Trophy },
  { label: "Badges", to: "/dashboard/badges", icon: Award },
  { label: "Progress & Result", to: "/dashboard/progress", icon: BookOpen },
  { label: "Assessment History", to: "/dashboard/assessment-history", icon: ClipboardList },
  // M2 F8: reassessments assigned by the Student's teacher.
  { label: "My Reassessments", to: "/dashboard/reassessments", icon: ClipboardList },
  { label: "Reading History", to: "/dashboard/reading-history", icon: BookOpen },
  { label: "Archived Rooms", to: "/dashboard/archived-learning-rooms", icon: Archive },
];

// Activity and detail routes can live outside the URL used by their sidebar section.
const sectionAliases: Record<string, string> = {
  "/dashboard/learning-rooms": "/dashboard/join-classroom",
  "/dashboard/reading-materials": "/dashboard/join-classroom",
  "/dashboard/read-aloud/results": "/dashboard/reading-history",
  "/dashboard/comprehension": "/dashboard/materials",
};

function getActiveItem(pathname: string, items: readonly { to: string; end?: boolean }[]) {
  const path = pathname.toLowerCase().replace(/\/+$/, "");
  for (let section = path; section; section = section.slice(0, section.lastIndexOf("/"))) {
    const item = items.find(item => item.to === section && (section === path || !item.end));
    if (item) return item.to;
    const alias = sectionAliases[section];
    if (alias && items.some(item => item.to === alias)) return alias;
  }
}

export default function BasaSidebar({ open, onClose, controller }: BasaSidebarProps) {
  const location = useLocation();
  const activityPath = /^\/dashboard\/(materials|reading-materials|comprehension|read-aloud\/results)(?:\/|$)/i.test(location.pathname);
  const active = activityPath && studentReadingFromClassroom(location) ? "/dashboard/join-classroom"
    : activityPath && location.state?.fromClassroom === false ? "/dashboard/materials"
    : getActiveItem(location.pathname, NAV_ITEMS);
  return (
    <>
      {open && <button type="button" tabIndex={-1} className="basa-sidebar-overlay rf-backdrop" onClick={onClose} aria-label="Close navigation" />}

      <aside id="basa-navigation" ref={controller.sidebarRef} className={`basa-sidebar rf-sidebar ${open ? "basa-sidebar--open" : ""}`}
        role={open ? "dialog" : undefined} aria-modal={open ? true : undefined} aria-label="Student navigation"
        aria-hidden={controller.mobile && !open ? true : undefined}>
        <div className="basa-sidebar-top rf-sidebar-main">
          <button type="button" className="rf-drawer-close" ref={controller.closeRef} onClick={onClose} aria-label="Close navigation"><X size={22} /></button>
          <div className="basa-sidebar-head">
            <Link className="basa-sidebar-brand" to="/dashboard" aria-label="Basa Eskwela, go to Dashboard" onClick={onClose}>
              <span className="basa-sidebar-logo-frame">
                <img className="basa-sidebar-logo" src={mascot} alt="" />
              </span>
              <span className="basa-sidebar-title rf-nav-label">Basa Eskwela</span>
            </Link>
            {/* Desktop only (CSS): collapse/expand the rail from inside the sidebar. Phones and tablets keep
                the header button, which opens the drawer. */}
            <button type="button" className="rf-rail-toggle" aria-controls="basa-navigation" aria-expanded={controller.expanded}
              aria-label={controller.toggleLabel} title={controller.toggleLabel} onClick={controller.toggle}>
              <Menu size={22} aria-hidden="true" />
            </button>
          </div>

          <nav className="basa-sidebar-nav rf-sidebar-scroll" aria-label="Student navigation">
            {NAV_ITEMS.map(({ label, to, icon: Icon }) => (
              <Link
                key={label}
                to={to}
                aria-current={active === to ? "page" : undefined}
                aria-label={label}
                title={label}
                onClick={onClose}
                className={`basa-sidebar-item${active === to ? " basa-sidebar-item--active" : ""}`}
              >
                <Icon size={18} />
                <span className="rf-nav-label">{label}</span>
              </Link>
            ))}
          </nav>
        </div>

        <SidebarLogout footerClassName="basa-sidebar-footer" buttonClassName="basa-sidebar-item" onSignedOut={onClose} />
      </aside>
    </>
  );
}
