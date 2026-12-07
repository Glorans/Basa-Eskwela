import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createHookRuntime, findAll, loadComponentModule, textOf, tick } from "./helpers/hookRuntime.ts";
import type {
  StudentNotification,
  StudentNotificationsDependencies,
} from "../src/modules/module4/services/studentNotificationsService.ts";

const require = createRequire(import.meta.url);
const readSource = (path: string) =>
  readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

function createMemoryWindowStorage() {
  const store = new Map<string, string>();
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  return {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    },
    addEventListener: (name: string, fn: (event: unknown) => void) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(fn);
    },
    removeEventListener: (name: string, fn: (event: unknown) => void) => {
      listeners.get(name)?.delete(fn);
    },
    store,
  };
}

const ROOM_A = {
  id: "room-a",
  teacher_id: "teacher-1",
  room_name: "Grade 5 - Sampaguita",
  section: "A",
  room_code: "AAA111",
  description: null,
  created_at: "2026-10-01T00:00:00.000Z",
  archived_at: null,
};

const ROOM_ARCHIVED = {
  id: "room-arch",
  teacher_id: "teacher-1",
  room_name: "Old Room",
  section: null,
  room_code: "OLD999",
  description: null,
  created_at: "2026-09-01T00:00:00.000Z",
  archived_at: "2026-11-01T00:00:00.000Z",
};

function loadNotificationsService(windowStub?: unknown) {
  const serviceUrl = new URL("../src/modules/module4/services/studentNotificationsService.ts", import.meta.url);
  return loadComponentModule(
    serviceUrl,
    (id) => {
      if (id.includes("classroomService")) {
        return {
          getAssignedModules: async () => [],
          getClassroomById: async () => ROOM_A,
          getStudentClassrooms: async () => [],
          getStudentReadingActivities: async () => [],
          isRoomArchived: (r: { archived_at?: string | null }) => Boolean(r?.archived_at),
          DUE_DATE_TIME_ZONE: "Asia/Manila",
        };
      }
      if (id.includes("studentRoomTeachers")) {
        return { getStudentRoomTeacherNames: async () => ({}) };
      }
      if (id.includes("assignedReadingNavigation")) {
        return {
          assignedReadingTarget: (a: {
            roomId: string;
            materialId: string;
            activityAssignmentId: string;
            readAloudOnly?: boolean;
            oralReadingAttemptId?: string | null;
            comprehensionAttemptId?: string | null;
          }) => {
            if (a.readAloudOnly && a.oralReadingAttemptId) return `/dashboard/read-aloud/results/${a.oralReadingAttemptId}`;
            if (a.comprehensionAttemptId) return `/dashboard/comprehension/${a.comprehensionAttemptId}`;
            if (a.oralReadingAttemptId) return `/dashboard/read-aloud/results/${a.oralReadingAttemptId}`;
            return `/dashboard/reading-materials/${a.materialId}/read-aloud?roomId=${a.roomId}&activityAssignmentId=${a.activityAssignmentId}`;
          },
        };
      }
      if (id.includes("oralReadingService")) {
        return { getAssignedReadingProgress: async () => [], getOralReadingModule: async () => ({}) };
      }
      if (id.includes("activityLanguage")) {
        return { activityLanguageState: (lang?: string | null) => (lang ? { activityLanguage: lang } : {}) };
      }
      return require(id.endsWith("/constants/classroomOptions.ts") ? "../src/modules/module4/constants/classroomOptions.ts" : id);
    },
    { Error, URLSearchParams, ...(windowStub ? { window: windowStub } : {}) },
  );
}

test("whole-class module, selected-student module, and reading activity notifications respect eligibility and exclude archived/removed items", async () => {
  const service = loadNotificationsService();
  const deps: StudentNotificationsDependencies = {
    getStudentClassrooms: async (studentId) =>
      studentId === "student-3" ? [] : [ROOM_A, ROOM_ARCHIVED],
    getStudentRoomTeacherNames: async () => ({
      "room-a": "Rosa Mendoza",
      "room-arch": "Rosa Mendoza",
    }),
    getAssignedModules: async (roomId) => {
      if (roomId === "room-arch") {
        return [
          {
            assignment_id: "mod-arch",
            module_id: "m-arch",
            title: "Archived Story",
            difficulty: "Easy",
            assigned_at: "2026-11-29T08:00:00.000Z",
            due_at: null,
            removed_at: null,
            targeting: "whole_class",
            recipient_ids: [],
          },
        ];
      }
      return [
        {
          assignment_id: "mod-whole",
          module_id: "m-1",
          title: "Ang Alamat ng Pinya",
          difficulty: "Easy",
          assigned_at: "2026-12-01T09:00:00.000Z",
          due_at: null,
          removed_at: null,
          targeting: "whole_class",
          recipient_ids: [],
        },
        {
          assignment_id: "mod-whole",
          module_id: "m-1",
          title: "Ang Alamat ng Pinya",
          difficulty: "Easy",
          assigned_at: "2026-12-01T09:00:00.000Z",
          due_at: null,
          removed_at: null,
          targeting: "whole_class",
          recipient_ids: [],
        },
        {
          assignment_id: "mod-selected",
          module_id: "m-2",
          title: "The Brave Carabao",
          difficulty: "Medium",
          assigned_at: "2026-12-01T10:00:00.000Z",
          due_at: null,
          removed_at: null,
          targeting: "selected_students",
          recipient_ids: ["student-1"],
        },
        {
          assignment_id: "mod-removed",
          module_id: "m-3",
          title: "Removed Module",
          difficulty: "Easy",
          assigned_at: "2026-12-01T11:00:00.000Z",
          due_at: null,
          removed_at: "2026-12-01T12:00:00.000Z",
          targeting: "whole_class",
          recipient_ids: [],
        },
      ];
    },
    getStudentReadingActivities: async (roomId) => {
      if (roomId !== "room-a") return [];
      return [
        {
          assignment_id: "act-1",
          material_id: "mat-1",
          title: "Bayanihan Spirit",
          language: "en",
          assigned_at: "2026-12-01T10:30:00.000Z",
          due_at: null,
          status: "assigned",
          has_questions: true,
        },
      ];
    },
  };

  const s1: StudentNotification[] = await service.fetchStudentNotifications("student-1", deps);
  assert.equal(s1.length, 3);
  assert.deepEqual(
    [...s1.map((item) => item.id)],
    ["activity:act-1", "module:mod-selected", "module:mod-whole"],
  );
  assert.equal(s1[0].title, "New Reading Activity Assigned");
  assert.equal(
    s1[0].description,
    'Your teacher, Rosa Mendoza, assigned "Bayanihan Spirit" to Grade 5 - Sampaguita.',
  );
  assert.equal(s1[0].actionLabel, "View Reading Activity");
  assert.equal(s1[1].title, "New Reading Module Assigned");
  assert.equal(
    s1[1].description,
    'Your teacher, Rosa Mendoza, assigned "The Brave Carabao" to Grade 5 - Sampaguita.',
  );
  assert.equal(s1[1].actionLabel, "View Reading Module");

  const s2: StudentNotification[] = await service.fetchStudentNotifications("student-2", {
    ...deps,
    getStudentReadingActivities: async () => [],
  });
  assert.deepEqual(
    [...s2.map((item) => item.id)],
    ["module:mod-whole"],
  );

  const s3: StudentNotification[] = await service.fetchStudentNotifications("student-3", deps);
  assert.equal(s3.length, 0);
});

test("teacher name lookup failure uses a truthful neutral fallback without breaking notifications", async () => {
  const service = loadNotificationsService();
  const list: StudentNotification[] = await service.fetchStudentNotifications("student-1", {
    getStudentClassrooms: async () => [ROOM_A],
    getStudentRoomTeacherNames: async () => {
      throw new Error("backend unreachable");
    },
    getAssignedModules: async () => [
      {
        assignment_id: "mod-1",
        module_id: "m-1",
        title: "Story Time",
        difficulty: "Easy",
        assigned_at: "2026-12-01T09:00:00.000Z",
        due_at: null,
        removed_at: null,
        targeting: "whole_class",
        recipient_ids: [],
      },
    ],
    getStudentReadingActivities: async () => [],
  });

  assert.equal(list.length, 1);
  assert.equal(list[0].teacherName, null);
  assert.equal(list[0].description, 'Your teacher assigned "Story Time" to Grade 5 - Sampaguita.');
  assert.ok(service.formatNotificationDateTime(list[0].assignedAt).length > 0);
});

test("read/unread state persists per student in browser storage without cross-student leakage", () => {
  const fakeWindow = createMemoryWindowStorage();
  const service = loadNotificationsService(fakeWindow);
  service.markNotificationIdAsRead("student-alpha", "module:1");
  service.markNotificationIdsAsRead("student-alpha", ["activity:2", "module:3"]);
  service.markNotificationIdAsRead("student-beta", "module:99");

  assert.deepEqual([...service.loadReadNotificationIds("student-alpha")], ["module:1", "activity:2", "module:3"]);
  assert.deepEqual([...service.loadReadNotificationIds("student-beta")], ["module:99"]);
});

test("resolveNotificationTarget navigates to active assignments and blocks removed, archived, or unassigned items", async () => {
  const service = loadNotificationsService();
  const modNotification: StudentNotification = {
    id: "module:assign-1",
    kind: "module",
    assignmentId: "assign-1",
    roomId: "room-a",
    roomName: "Grade 5 - Sampaguita",
    teacherName: "Rosa Mendoza",
    itemTitle: "Alamat",
    moduleId: "mod-1",
    assignedAt: "2026-12-01T09:00:00.000Z",
    dueAt: null,
    title: "New Reading Module Assigned",
    description: 'Your teacher, Rosa Mendoza, assigned "Alamat" to Grade 5 - Sampaguita.',
    actionLabel: "View Reading Module",
  };

  const target = await service.resolveNotificationTarget(modNotification, "student-1", {
    getClassroomById: async () => ROOM_A,
    getAssignedModules: async () => [
      {
        assignment_id: "assign-1",
        module_id: "mod-1",
        title: "Alamat",
        difficulty: "Easy",
        assigned_at: "2026-12-01T09:00:00.000Z",
        due_at: null,
        removed_at: null,
        targeting: "whole_class",
        recipient_ids: [],
      },
    ],
  });
  assert.equal(target.to, "/dashboard/materials/mod-1?roomId=room-a&assignmentId=assign-1");
  assert.deepEqual(
    { ...target.state },
    {
      fromClassroom: true,
      roomId: "room-a",
      assignmentId: "assign-1",
    },
  );

  await assert.rejects(
    service.resolveNotificationTarget(modNotification, "student-1", {
      getClassroomById: async () => ROOM_ARCHIVED,
    }),
    (err: unknown) =>
      err instanceof Error &&
      err instanceof service.StudentNotificationAccessError &&
      /archived/i.test(err.message),
  );

  await assert.rejects(
    service.resolveNotificationTarget(modNotification, "student-1", {
      getClassroomById: async () => ROOM_A,
      getAssignedModules: async () => [],
    }),
    (err: unknown) =>
      err instanceof Error &&
      err instanceof service.StudentNotificationAccessError &&
      /removed or is no longer available/i.test(err.message),
  );

  const actNotification: StudentNotification = {
    id: "activity:act-1",
    kind: "activity",
    assignmentId: "act-1",
    roomId: "room-a",
    roomName: "Grade 5 - Sampaguita",
    teacherName: "Rosa Mendoza",
    itemTitle: "Bayanihan",
    materialId: "mat-1",
    language: "fil",
    assignedAt: "2026-12-01T10:00:00.000Z",
    dueAt: null,
    title: "New Reading Activity Assigned",
    description: 'Your teacher, Rosa Mendoza, assigned "Bayanihan" to Grade 5 - Sampaguita.',
    actionLabel: "View Reading Activity",
  };

  const actTarget = await service.resolveNotificationTarget(actNotification, "student-1", {
    getClassroomById: async () => ROOM_A,
    getStudentReadingActivities: async () => [
      {
        assignment_id: "act-1",
        material_id: "mat-1",
        title: "Bayanihan",
        language: "fil",
        assigned_at: "2026-12-01T10:00:00.000Z",
        due_at: null,
        status: "assigned",
        has_questions: false,
      },
    ],
    getAssignedReadingProgress: async () => [
      {
        activityAssignmentId: "act-1",
        materialId: "mat-1",
        roomId: "room-a",
        readAloudOnly: true,
        status: "Not Started",
        oralReadingAttemptId: null,
        comprehensionAttemptId: null,
      },
    ],
    getOralReadingModule: async () => ({
      id: null,
      materialId: "mat-1",
      activityAssignmentId: "act-1",
      roomId: "room-a",
      assignmentId: null,
      passageId: null,
      title: "Bayanihan",
      passageTitle: "Bayanihan",
      passage: "Magtulungan tayo.",
      passageRevision: "rev-1",
      language: "fil",
      difficulty: "",
      learningPath: "",
    }),
  });
  assert.equal(
    actTarget.to,
    "/dashboard/reading-materials/mat-1/read-aloud?roomId=room-a&activityAssignmentId=act-1",
  );
  assert.equal(actTarget.state?.activityLanguage, "fil");
  assert.ok(actTarget.state?.oralReadingModule);
});

test("useStudentNotifications suppresses historical toast floods, shows toast on newly polled assignments, auto-dismisses, and prevents overlapping polls", async () => {
  const fakeWindow = createMemoryWindowStorage();
  const runtime = createHookRuntime(require("react"));
  const intervals: { fn: () => void; ms: number; cleared: boolean }[] = [];
  const timeouts: { fn: () => void; ms: number; cleared: boolean }[] = [];
  const serviceMod = loadNotificationsService(fakeWindow);

  const hookUrl = new URL("../src/modules/module4/hooks/useStudentNotifications.ts", import.meta.url);
  const hookMod = loadComponentModule(
    hookUrl,
    (id) => {
      if (id === "react") return runtime.react;
      if (id.includes("studentNotificationsService")) return serviceMod;
      return require(id.endsWith("/constants/classroomOptions.ts") ? "../src/modules/module4/constants/classroomOptions.ts" : id);
    },
    {
      window: fakeWindow,
      setInterval: (fn: () => void, ms: number) => {
        const entry = { fn, ms, cleared: false };
        intervals.push(entry);
        return entry;
      },
      clearInterval: (entry: { cleared: boolean }) => {
        if (entry) entry.cleared = true;
      },
      setTimeout: (fn: () => void, ms: number) => {
        const entry = { fn, ms, cleared: false };
        timeouts.push(entry);
        return entry;
      },
      clearTimeout: (entry: { cleared: boolean }) => {
        if (entry) entry.cleared = true;
      },
    },
  );

  let currentModules = [
    {
      assignment_id: "hist-1",
      module_id: "m-hist",
      title: "Historical Story",
      difficulty: "Easy",
      assigned_at: "2026-11-01T08:00:00.000Z",
      due_at: null,
      removed_at: null,
      targeting: "whole_class" as const,
      recipient_ids: [],
    },
  ];
  let fetchCalls = 0;
  let navigatedTo: unknown = null;

  const deps: StudentNotificationsDependencies = {
    getStudentClassrooms: async () => [ROOM_A],
    getStudentRoomTeacherNames: async () => ({ "room-a": "Rosa Mendoza" }),
    getAssignedModules: async () => {
      fetchCalls++;
      return currentModules;
    },
    getStudentReadingActivities: async () => [],
  };

  let latest: ReturnType<typeof hookMod.useStudentNotifications> | null = null;
  function Harness(props: { enabled: boolean }) {
    latest = hookMod.useStudentNotifications({
      studentId: "student-1",
      enabled: props.enabled,
      pollIntervalMs: 15_000,
      toastDurationMs: 5_000,
      deps,
      onNavigate: (target: unknown) => {
        navigatedTo = target;
      },
    });
    return null;
  }

  runtime.render(Harness, { enabled: true });
  await tick();
  runtime.render(Harness, { enabled: true });

  assert.equal(latest.notifications.length, 1);
  assert.equal(latest.unreadCount, 1);
  assert.equal(latest.toasts.length, 0);
  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].ms, 15_000);

  currentModules = [
    ...currentModules,
    {
      assignment_id: "new-2",
      module_id: "m-new",
      title: "Fresh Reading Module",
      difficulty: "Easy",
      assigned_at: "2026-12-02T05:00:00.000Z",
      due_at: null,
      removed_at: null,
      targeting: "whole_class",
      recipient_ids: [],
    },
  ];
  intervals[0].fn();
  await tick();
  runtime.render(Harness, { enabled: true });

  assert.equal(latest.notifications.length, 2);
  assert.equal(latest.unreadCount, 2);
  assert.equal(latest.toasts.length, 1);
  assert.equal(latest.toasts[0].id, "module:new-2");
  assert.equal(timeouts.at(-1)?.ms, 5_000);

  intervals[0].fn();
  await tick();
  runtime.render(Harness, { enabled: true });
  assert.equal(latest.toasts.length, 1);

  timeouts.at(-1)?.fn();
  runtime.render(Harness, { enabled: true });
  assert.equal(latest.toasts.length, 0);

  let gate!: () => void;
  deps.getAssignedModules = async () => {
    fetchCalls++;
    await new Promise<void>((resolve) => {
      gate = resolve;
    });
    return currentModules;
  };
  const beforeOverlap = fetchCalls;
  intervals[0].fn();
  intervals[0].fn();
  await tick();
  assert.equal(fetchCalls, beforeOverlap + 1);
  gate();
  await tick();

  deps.getAssignedModules = async () => currentModules;
  deps.getClassroomById = async () => ROOM_A;
  runtime.render(Harness, { enabled: true });

  await latest.openNotification(latest.notifications[0]);
  runtime.render(Harness, { enabled: true });
  assert.ok(navigatedTo);
  assert.equal(latest.unreadCount, 1);

  latest.markAllAsRead();
  runtime.render(Harness, { enabled: true });
  assert.equal(latest.unreadCount, 0);

  runtime.render(Harness, { enabled: false });
  assert.equal(intervals[0].cleared, true);
  assert.ok(serviceMod.loadSeenToastNotificationIds("student-1").has("module:new-2"));
});

test("StudentNotificationBell renders badge, dropdown items, states, and is integrated beside ProfileDropdown in BasaHeader", async () => {
  const runtime = createHookRuntime(require("react"));
  const serviceMod = loadNotificationsService();
  const bellUrl = new URL("../src/modules/module4/components/StudentNotificationBell.tsx", import.meta.url);
  const notifications: Array<StudentNotification & { isRead: boolean }> = [
    {
      id: "module:mod-1",
      kind: "module",
      assignmentId: "mod-1",
      roomId: "room-a",
      roomName: "Grade 5 - Sampaguita",
      teacherName: "Rosa Mendoza",
      itemTitle: "Alamat ng Pinya",
      moduleId: "m-1",
      assignedAt: "2026-12-01T09:00:00.000Z",
      dueAt: "2026-12-15T09:00:00.000Z",
      title: "New Reading Module Assigned",
      description: 'Your teacher, Rosa Mendoza, assigned "Alamat ng Pinya" to Grade 5 - Sampaguita.',
      actionLabel: "View Reading Module",
      isRead: false,
    },
  ];
  let markedAll = false;
  let markedId = "";

  const bellMod = loadComponentModule(bellUrl, (id) => {
    if (id === "react") return { ...runtime.react, useId: () => "notif-panel-1" };
    if (id === "react/jsx-runtime") return require(id.endsWith("/constants/classroomOptions.ts") ? "../src/modules/module4/constants/classroomOptions.ts" : id);
    if (id === "react-router-dom") return { useLocation: () => ({ pathname: "/dashboard", search: "" }), useNavigate: () => () => {} };
    if (id === "lucide-react") return new Proxy({}, { get: (_t, key) => String(key) });
    if (id.includes("useAuthenticatedProfile")) return { default: () => ({ profile: { id: "student-1", role: "student" }, loading: false }) };
    if (id.includes("useStudentNotifications")) {
      return {
        useStudentNotifications: () => ({
          notifications,
          unreadCount: 1,
          loading: false,
          error: "",
          navigationError: "",
          openingId: null,
          toasts: [],
          markAsRead: (nid: string) => {
            markedId = nid;
          },
          markAllAsRead: () => {
            markedAll = true;
          },
          dismissToast: () => {},
          openNotification: async () => true,
          clearNavigationError: () => {},
          refresh: async () => {},
        }),
      };
    }
    if (id.includes("studentNotificationsService")) {
      return { formatNotificationDateTime: serviceMod.formatNotificationDateTime };
    }
    if (id.endsWith(".css")) return {};
    throw new Error(`Unexpected import ${id}`);
  }, {
    document: {
      addEventListener() {},
      removeEventListener() {},
    },
  });

  let tree = runtime.render(bellMod.default, {});
  const trigger = findAll(tree, (n) => n.props?.className === "student-notif-trigger")[0];
  assert.ok(trigger);
  assert.equal(trigger.props["aria-label"], "Notifications, 1 unread");
  const badge = findAll(tree, (n) => n.props?.className === "student-notif-badge")[0];
  assert.equal(textOf(badge), "1");

  trigger.props.onClick();
  tree = runtime.render(bellMod.default, {});
  const panelText = textOf(findAll(tree, (n) => n.props?.className === "student-notif-panel")[0]);
  assert.match(panelText, /New Reading Module Assigned/);
  assert.match(panelText, /Rosa Mendoza/);
  assert.match(panelText, /Grade 5 - Sampaguita/);
  assert.match(panelText, /Alamat ng Pinya/);
  assert.match(panelText, /Due:/);
  assert.ok(panelText.includes(serviceMod.formatNotificationDateTime(notifications[0].dueAt)));
  assert.match(panelText, /View Reading Module/);
  assert.match(panelText, /Mark as read/);
  assert.match(panelText, /Mark all as read/);

  findAll(tree, (n) => n.props?.className === "student-notif-read-btn")[0].props.onClick();
  assert.equal(markedId, "module:mod-1");
  findAll(tree, (n) => n.props?.className === "student-notif-mark-all")[0].props.onClick();
  assert.equal(markedAll, true);

  const headerSource = readSource("components/basa/BasaHeader.tsx");
  assert.ok(
    headerSource.indexOf("<StudentNotificationBell") < headerSource.indexOf("<ProfileDropdown"),
    "Notification bell sits beside ProfileDropdown in BasaHeader",
  );
  const proposedSql = readFileSync(
    new URL("../../supabase/proposed/m4_student_notifications_PROPOSED.sql", import.meta.url),
    "utf8",
  );
  assert.match(proposedSql, /PROPOSAL ONLY\. NOT APPLIED/);
  assert.match(proposedSql, /m4_student_notification_reads/);
  assert.match(proposedSql, /enable row level security/);
});

 test("read status is retained beyond 500 assignments and after a service reload", () => {
  const storage = createMemoryWindowStorage();
  const service = loadNotificationsService(storage);
  const ids = Array.from({ length: 600 }, (_, i) => `module:${i}`);
  service.markNotificationIdsAsRead("student-long-history", ids);
  const reloaded = loadNotificationsService(storage);
  assert.equal(reloaded.loadReadNotificationIds("student-long-history").size, 600);
  assert.ok(reloaded.loadReadNotificationIds("student-long-history").has(ids[0]));
 });
