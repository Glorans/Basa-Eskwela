import {
  getAssignedModules,
  getClassroomById,
  getStudentClassrooms,
  getStudentReadingActivities,
  isRoomArchived,
  DUE_DATE_TIME_ZONE,
  type AssignedReadingModule,
  type Classroom,
  type StudentReadingActivity,
} from "./classroomService.ts";
import { getStudentRoomTeacherNames, type RoomTeacherNames } from "./studentRoomTeachers.ts";
import { assignedReadingTarget } from "../../module5/services/assignedReadingNavigation.ts";
import {
  getAssignedReadingProgress,
  getOralReadingModule,
  type AssignedReadingProgress,
} from "../../module5/services/oralReadingService.ts";
import type { OralReadingModule } from "../../module5/types/oralReading.ts";
import { activityLanguageState } from "../../../pages/reading-activity/activityLanguage.ts";

export type StudentNotificationKind = "module" | "activity";

export type StudentNotification = {
  id: string;
  kind: StudentNotificationKind;
  assignmentId: string;
  roomId: string;
  roomName: string;
  teacherName: string | null;
  itemTitle: string;
  moduleId?: string;
  materialId?: string;
  language?: string | null;
  assignedAt: string;
  dueAt: string | null;
  title: string;
  description: string;
  actionLabel: string;
};

export type StudentNotificationTarget = {
  to: string;
  state?: Record<string, unknown>;
};

export class StudentNotificationAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StudentNotificationAccessError";
  }
}

export interface StudentNotificationsDependencies {
  getStudentClassrooms?: (studentId: string) => Promise<Classroom[]>;
  getAssignedModules?: (roomId: string) => Promise<AssignedReadingModule[]>;
  getStudentReadingActivities?: (roomId: string) => Promise<StudentReadingActivity[]>;
  getStudentRoomTeacherNames?: () => Promise<RoomTeacherNames>;
  getClassroomById?: (roomId: string) => Promise<Classroom>;
  getAssignedReadingProgress?: (roomId: string) => Promise<AssignedReadingProgress[]>;
  getOralReadingModule?: (
    moduleId: string | undefined,
    context: { materialId?: string; roomId?: string; activityAssignmentId?: string },
  ) => Promise<OralReadingModule>;
}

const READ_STORAGE_PREFIX = "basa:student-notifications:read:";
const SEEN_TOAST_STORAGE_PREFIX = "basa:student-notifications:seen:";
const memoryFallback = new Map<string, string>();

export function readNotificationStorageKey(studentId: string): string {
  return `${READ_STORAGE_PREFIX}${studentId}`;
}

function seenToastStorageKey(studentId: string): string {
  return `${SEEN_TOAST_STORAGE_PREFIX}${studentId}`;
}

function getStorageValue(key: string): string | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Fall back to process memory when localStorage is restricted.
  }
  return memoryFallback.get(key) ?? null;
}

function setStorageValue(key: string, value: string): void {
  memoryFallback.set(key, value);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Keep in-memory state even if browser storage quota/privacy blocks persistence.
  }
}

function readStoredIdSet(key: string): Set<string> {
  const raw = getStorageValue(key);
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === "string" && value.length > 0));
  } catch {
    return new Set();
  }
}

function writeStoredIdSet(key: string, ids: Set<string>): void {
  setStorageValue(key, JSON.stringify(Array.from(ids)));
}

/**
 * Browser-local read/unread tracking scoped to one authenticated student.
 * Note: browser-local read state persists across refreshes and restarts in this browser,
 * and does not synchronize across devices until an additive backend/database store is applied.
 */
export function loadReadNotificationIds(studentId: string): Set<string> {
  if (!studentId) return new Set();
  return readStoredIdSet(readNotificationStorageKey(studentId));
}

export function markNotificationIdAsRead(studentId: string, notificationId: string): Set<string> {
  if (!studentId || !notificationId) return new Set();
  const next = loadReadNotificationIds(studentId);
  next.add(notificationId);
  writeStoredIdSet(readNotificationStorageKey(studentId), next);
  return next;
}

export function markNotificationIdsAsRead(studentId: string, notificationIds: readonly string[]): Set<string> {
  if (!studentId) return new Set();
  const next = loadReadNotificationIds(studentId);
  for (const id of notificationIds) {
    if (id) next.add(id);
  }
  writeStoredIdSet(readNotificationStorageKey(studentId), next);
  return next;
}

export function loadSeenToastNotificationIds(studentId: string): Set<string> {
  if (!studentId) return new Set();
  return readStoredIdSet(seenToastStorageKey(studentId));
}

export function recordSeenToastNotificationIds(studentId: string, notificationIds: readonly string[]): Set<string> {
  if (!studentId) return new Set();
  const next = loadSeenToastNotificationIds(studentId);
  for (const id of notificationIds) {
    if (id) next.add(id);
  }
  writeStoredIdSet(seenToastStorageKey(studentId), next);
  return next;
}

export function formatAssignmentDescription(
  teacherName: string | null,
  itemTitle: string,
  roomName: string,
): string {
  const cleanTeacher = teacherName?.trim();
  if (cleanTeacher) {
    return `Your teacher, ${cleanTeacher}, assigned "${itemTitle}" to ${roomName}.`;
  }
  return `Your teacher assigned "${itemTitle}" to ${roomName}.`;
}

export function formatNotificationDateTime(assignedAt: string, locale?: string): string {
  if (!assignedAt) return "";
  const date = new Date(assignedAt);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: DUE_DATE_TIME_ZONE,
  });
}

function compareAssignedAtDesc(a: StudentNotification, b: StudentNotification): number {
  const timeA = Date.parse(a.assignedAt);
  const timeB = Date.parse(b.assignedAt);
  const validA = Number.isFinite(timeA);
  const validB = Number.isFinite(timeB);
  if (validA && validB && timeA !== timeB) return timeB - timeA;
  if (validA !== validB) return validB ? 1 : -1;
  if (a.assignedAt !== b.assignedAt) return b.assignedAt.localeCompare(a.assignedAt);
  return a.id.localeCompare(b.id);
}

/**
 * Derives authorized notifications for the authenticated student directly from existing
 * classroom enrollment, module assignment (`getAssignedModules`), and reading activity
 * assignment records, enriched with enrolled-room Teacher names.
 */
export async function fetchStudentNotifications(
  studentId: string,
  deps: StudentNotificationsDependencies = {},
): Promise<StudentNotification[]> {
  if (!studentId) return [];

  const loadClassrooms = deps.getStudentClassrooms ?? getStudentClassrooms;
  const loadModules = deps.getAssignedModules ?? getAssignedModules;
  const loadActivities = deps.getStudentReadingActivities ?? getStudentReadingActivities;
  const loadTeacherNames = deps.getStudentRoomTeacherNames ?? getStudentRoomTeacherNames;

  const classrooms = await loadClassrooms(studentId);
  const activeRooms = classrooms.filter((room) => !isRoomArchived(room));
  if (activeRooms.length === 0) return [];

  const [teacherNames, roomEntries] = await Promise.all([
    loadTeacherNames().catch(() => ({} as RoomTeacherNames)),
    Promise.all(
      activeRooms.map(async (room) => {
        const [modules, activities] = await Promise.all([
          loadModules(room.id),
          loadActivities(room.id),
        ]);
        return { room, modules, activities };
      }),
    ),
  ]);

  const byId = new Map<string, StudentNotification>();

  for (const { room, modules, activities } of roomEntries) {
    const teacherName = teacherNames[room.id]?.trim() || null;

    for (const mod of modules) {
      if (mod.removed_at) continue;
      if (mod.targeting === "selected_students" && !mod.recipient_ids.includes(studentId)) {
        continue;
      }

      const id = `module:${mod.assignment_id}`;
      if (byId.has(id)) continue;

      byId.set(id, {
        id,
        kind: "module",
        assignmentId: mod.assignment_id,
        roomId: room.id,
        roomName: room.room_name,
        teacherName,
        itemTitle: mod.title,
        moduleId: mod.module_id,
        assignedAt: mod.assigned_at,
        dueAt: mod.due_at ?? null,
        title: "New Reading Module Assigned",
        description: formatAssignmentDescription(teacherName, mod.title, room.room_name),
        actionLabel: "View Reading Module",
      });
    }

    for (const activity of activities) {
      const id = `activity:${activity.assignment_id}`;
      if (byId.has(id)) continue;

      byId.set(id, {
        id,
        kind: "activity",
        assignmentId: activity.assignment_id,
        roomId: room.id,
        roomName: room.room_name,
        teacherName,
        itemTitle: activity.title,
        materialId: activity.material_id,
        language: activity.language ?? null,
        assignedAt: activity.assigned_at,
        dueAt: activity.due_at ?? null,
        title: "New Reading Activity Assigned",
        description: formatAssignmentDescription(teacherName, activity.title, room.room_name),
        actionLabel: "View Reading Activity",
      });
    }
  }

  return Array.from(byId.values()).sort(compareAssignedAtDesc);
}

/**
 * Re-verifies that the assigned module or activity is still active, unarchived, and accessible
 * to this student before navigating, preventing navigation to removed/archived/unauthorized routes.
 */
export async function resolveNotificationTarget(
  notification: StudentNotification,
  studentId: string,
  deps: StudentNotificationsDependencies = {},
): Promise<StudentNotificationTarget> {
  if (!studentId) {
    throw new StudentNotificationAccessError("Your session has expired. Please sign in again.");
  }

  const loadRoom = deps.getClassroomById ?? getClassroomById;
  const loadModules = deps.getAssignedModules ?? getAssignedModules;
  const loadActivities = deps.getStudentReadingActivities ?? getStudentReadingActivities;
  const loadProgress = deps.getAssignedReadingProgress ?? getAssignedReadingProgress;
  const loadOralModule = deps.getOralReadingModule ?? getOralReadingModule;

  let room: Classroom;
  try {
    room = await loadRoom(notification.roomId);
  } catch {
    throw new StudentNotificationAccessError(
      "This learning room is no longer accessible. It may have been removed or your enrollment changed.",
    );
  }

  if (isRoomArchived(room)) {
    throw new StudentNotificationAccessError(
      "This learning room has been archived by your teacher. Open Archived Rooms to view read-only materials.",
    );
  }

  if (notification.kind === "module") {
    const modules = await loadModules(notification.roomId);
    const activeModule = modules.find(
      (item) => item.assignment_id === notification.assignmentId && !item.removed_at,
    );

    if (
      !activeModule ||
      !notification.moduleId ||
      (activeModule.targeting === "selected_students" && !activeModule.recipient_ids.includes(studentId))
    ) {
      throw new StudentNotificationAccessError(
        "This reading module assignment has been removed or is no longer available to you.",
      );
    }

    const params = new URLSearchParams({
      roomId: notification.roomId,
      assignmentId: notification.assignmentId,
    });

    return {
      to: `/dashboard/materials/${encodeURIComponent(notification.moduleId)}?${params.toString()}`,
      state: {
        fromClassroom: true,
        roomId: notification.roomId,
        assignmentId: notification.assignmentId,
      },
    };
  }

  if (!notification.materialId) {
    throw new StudentNotificationAccessError("This reading activity is no longer available.");
  }

  const [activities, progress] = await Promise.all([
    loadActivities(notification.roomId),
    loadProgress(notification.roomId),
  ]);

  const activeActivity = activities.find(
    (item) => item.assignment_id === notification.assignmentId,
  );
  const saved = progress.find(
    (item) =>
      item.activityAssignmentId === notification.assignmentId &&
      item.materialId === notification.materialId &&
      item.roomId === notification.roomId,
  );

  if (!activeActivity || !saved) {
    throw new StudentNotificationAccessError(
      "This reading activity has been removed or is no longer assigned to you.",
    );
  }

  const target = assignedReadingTarget(saved);
  let oralReadingModule: OralReadingModule | undefined;

  if (!saved.oralReadingAttemptId && !saved.comprehensionAttemptId) {
    try {
      oralReadingModule = await loadOralModule(undefined, {
        materialId: saved.materialId,
        roomId: saved.roomId,
        activityAssignmentId: saved.activityAssignmentId,
      });
    } catch (error) {
      throw new StudentNotificationAccessError(
        error instanceof Error && error.message
          ? error.message
          : "This reading activity is no longer accessible.",
      );
    }
  }

  return {
    to: target,
    state: {
      ...activityLanguageState(notification.language),
      readingActivity: saved,
      ...(oralReadingModule ? { oralReadingModule } : {}),
    },
  };
}
